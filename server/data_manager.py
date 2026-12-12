import os
import json
import uuid
import time
import threading
from collections import OrderedDict
from urllib.parse import parse_qs, urlencode
from server.monster_formatter import parse_cr, format_monster_from_state

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MONSTERS_FILE = os.path.join(BASE_DIR, 'data', 'monsters.json')
CUSTOM_MONSTERS_FILE = os.path.join(BASE_DIR, 'data', 'custom_monsters.json')
FAVORITES_FILE = os.path.join(BASE_DIR, 'data', 'favorites.json')
FOLDERS_FILE = os.path.join(BASE_DIR, 'data', 'folders.json')
SPELLS_FILE = os.path.join(BASE_DIR, 'data', 'spells.json')

GLOBAL_MONSTERS = []
GLOBAL_SPELLS = []
# Rendered search responses, keyed by user + normalised query. Bounded LRU so a
# long session (every filter combination is a new key) cannot grow memory forever.
SEARCH_CACHE = OrderedDict()
SEARCH_CACHE_MAX = 400
_SEARCH_LOCK = threading.Lock()
# Per-monster values the filters need (parsed CR, 3pp flag, keys...). Keyed by
# id(monster) and validated against the monster's own fields, so edited or newly
# saved monsters are recomputed automatically. Cleared on every full reload.
_DERIVED = {}
# Signature of the last folder clean-up; the scan is skipped while nothing changed.
_FOLDERS_VERSION = 0
_FOLDER_SYNC_SIG = None
FAVORITES_CACHE = None
FOLDERS_CACHE = None
CUSTOM_MONSTERS_MTIME = 0
OFFICIAL_MONSTERS_MTIME = 0

ENV_KEYWORDS = {
    'aquatic': ['aquatic', 'water', 'ocean', 'oceans', 'sea', 'seas', 'lake', 'lakes', 'river', 'rivers', 'coast', 'coastlines', 'marine'],
    'swamp': ['swamp', 'swamps', 'marsh', 'marshes', 'bog', 'bogs', 'mire', 'fen'],
    'forest': ['forest', 'forests', 'jungle', 'jungles', 'wood', 'woods'],
    'desert': ['desert', 'deserts', 'sand', 'waste', 'badland', 'badlands'],
    'hills': ['hill', 'hills'],
    'mountains': ['mountain', 'mountains'],
    'plains': ['plain', 'plains', 'savanna', 'savannas', 'steppe', 'grassland', 'grasslands'],
    'underground': ['underground', 'cave', 'caves', 'cavern', 'caverns', 'subterranean', 'darklands'],
    'urban': ['urban', 'city', 'cities', 'town', 'towns', 'settlement', 'settlements'],
    'cold': ['cold', 'arctic', 'tundra', 'ice', 'snow', 'glacier'],
    'planar': ['plane', 'planes', 'planar', 'extraplanar', 'abyss', 'hell', 'astral', 'elysium', 'heaven', 'nirvana', 'purgatory', 'shadow plane', 'ethereal', 'elemental', 'boneyard', 'axis', 'maelstrom', 'outer'],
    'ruins': ['ruin', 'ruins']
}

def clear_cache():
    # Every write path (save, import, delete, favourite, folder change) calls
    # this, so the per-monster derived values are dropped together with the
    # rendered searches and rebuilt lazily (~15 ms for the full bestiary).
    with _SEARCH_LOCK:
        SEARCH_CACHE.clear()
        _DERIVED.clear()


def _search_cache_get(key):
    with _SEARCH_LOCK:
        body = SEARCH_CACHE.get(key)
        if body is not None:
            SEARCH_CACHE.move_to_end(key)
        return body


def _search_cache_put(key, body):
    with _SEARCH_LOCK:
        SEARCH_CACHE[key] = body
        SEARCH_CACHE.move_to_end(key)
        while len(SEARCH_CACHE) > SEARCH_CACHE_MAX:
            SEARCH_CACHE.popitem(last=False)

def check_and_reload_if_modified():
    global CUSTOM_MONSTERS_MTIME, OFFICIAL_MONSTERS_MTIME, GLOBAL_MONSTERS
    need_reload = False
    
    if not GLOBAL_MONSTERS:
        need_reload = True
    else:
        if os.path.exists(CUSTOM_MONSTERS_FILE):
            try:
                mtime = os.path.getmtime(CUSTOM_MONSTERS_FILE)
                if mtime != CUSTOM_MONSTERS_MTIME:
                    need_reload = True
            except OSError:
                pass
        if os.path.exists(MONSTERS_FILE):
            try:
                mtime = os.path.getmtime(MONSTERS_FILE)
                if mtime != OFFICIAL_MONSTERS_MTIME:
                    need_reload = True
            except OSError:
                pass
                
    if need_reload:
        load_monsters()

def _ensure_favorites_file():
    global FAVORITES_CACHE
    if not os.path.exists(FAVORITES_FILE):
        initial_favs = {}
        if os.path.exists(CUSTOM_MONSTERS_FILE):
            try:
                with open(CUSTOM_MONSTERS_FILE, 'r', encoding='utf-8') as f:
                    c_list = json.load(f)
                for cm in c_list:
                    if cm.get('IsFavorite'):
                        auth_id = str(cm.get('AuthorId', ''))
                        auth_name = str(cm.get('AuthorName', '')).lower()
                        user_key = auth_id if auth_id else (auth_name if auth_name else 'anon')
                        m_key = get_monster_key(cm)
                        if user_key not in initial_favs:
                            initial_favs[user_key] = []
                        if m_key not in initial_favs[user_key]:
                            initial_favs[user_key].append(m_key)
            except Exception:
                pass
        try:
            temp_file = FAVORITES_FILE + '.tmp'
            with open(temp_file, 'w', encoding='utf-8') as f:
                json.dump(initial_favs, f, ensure_ascii=False, indent=2)
            os.replace(temp_file, FAVORITES_FILE)
            FAVORITES_CACHE = initial_favs
        except Exception as e:
            print(f"Error initializing favorites.json: {e}")

def _load_favorites():
    global FAVORITES_CACHE
    if FAVORITES_CACHE is not None:
        return FAVORITES_CACHE
    _ensure_favorites_file()
    try:
        if os.path.exists(FAVORITES_FILE):
            with open(FAVORITES_FILE, 'r', encoding='utf-8') as f:
                FAVORITES_CACHE = json.load(f)
                if not isinstance(FAVORITES_CACHE, dict):
                    FAVORITES_CACHE = {}
        else:
            FAVORITES_CACHE = {}
    except Exception as e:
        print(f"Error loading favorites.json: {e}")
        FAVORITES_CACHE = {}
    return FAVORITES_CACHE

def _save_favorites():
    global FAVORITES_CACHE
    if FAVORITES_CACHE is None:
        return
    try:
        temp_file = FAVORITES_FILE + '.tmp'
        with open(temp_file, 'w', encoding='utf-8') as f:
            json.dump(FAVORITES_CACHE, f, ensure_ascii=False, indent=2)
        if os.path.exists(FAVORITES_FILE):
            os.replace(temp_file, FAVORITES_FILE)
        else:
            os.rename(temp_file, FAVORITES_FILE)
    except Exception as e:
        print(f"Error saving favorites.json: {e}")

def get_monster_key(m):
    if not isinstance(m, dict):
        return ""
    if m.get('IsUserCustom', False):
        m_id = m.get('id') or m.get('Id')
        if m_id:
            return f"custom:{m_id}"
        auth_id = m.get('AuthorId', '')
        auth_name = m.get('AuthorName', '').lower()
        name_lower = str(m.get('_m_name') or m.get('Name', '')).lower()
        return f"custom:{auth_id or auth_name}:{name_lower}"
    else:
        name = str(m.get('_m_name') or m.get('Name', '')).lower()
        source = str(m.get('_m_source') or m.get('Source', '')).lower()
        if source:
            return f"official:{name}:{source}"
        return f"official:{name}"

def get_user_favorites(user_id_or_username):
    favs = _load_favorites()
    if not user_id_or_username:
        user_id_or_username = 'anon'
    key = str(user_id_or_username)
    return set(favs.get(key, []))

def is_monster_favorited(m, user_fav_set):
    if not user_fav_set or not isinstance(m, dict):
        return False
    key = get_monster_key(m)
    if key in user_fav_set:
        return True
    if m.get('id'):
        if f"custom:{m['id']}" in user_fav_set or str(m['id']) in user_fav_set:
            return True
    name = str(m.get('_m_name') or m.get('Name', '')).lower()
    if not m.get('IsUserCustom', False):
        if f"official:{name}" in user_fav_set or name in user_fav_set:
            return True
        for fk in user_fav_set:
            if fk.startswith(f"official:{name}:") or fk == f"official:{name}":
                return True
    else:
        auth_id = str(m.get('AuthorId', ''))
        auth_name = str(m.get('AuthorName', '')).lower()
        if auth_id and f"custom:{auth_id}:{name}" in user_fav_set:
            return True
        if auth_name and f"custom:{auth_name}:{name}" in user_fav_set:
            return True
        for fk in user_fav_set:
            if fk.startswith(f"custom:{auth_id}:{name}") or (auth_name and fk.startswith(f"custom:{auth_name}:{name}")):
                return True
    return False

def _official_fav_names(user_fav_set):
    # Names an official monster may have to match one of these favourite keys.
    #
    # is_monster_favorited() accepts an official monster when a key equals
    # 'official:<name>' or starts with 'official:<name>:'; that is the key's rest
    # or any prefix of it ending just before a ':'. Precomputing them turns the
    # per-monster loop over all keys into one set lookup.
    names = set()
    for fk in user_fav_set:
        if isinstance(fk, str) and fk.startswith('official:'):
            rest = fk[9:]
            names.add(rest)
            pos = rest.find(':')
            while pos != -1:
                names.add(rest[:pos])
                pos = rest.find(':', pos + 1)
    return names


def _is_favorited_fast(m, user_fav_set, official_names, key):
    # Same result as is_monster_favorited(m, user_fav_set) (key = get_monster_key(m)).
    if m.get('IsUserCustom', False):
        return is_monster_favorited(m, user_fav_set)
    if key in user_fav_set:
        return True
    if m.get('id'):
        if f"custom:{m['id']}" in user_fav_set or str(m['id']) in user_fav_set:
            return True
    name = str(m.get('_m_name') or m.get('Name', '')).lower()
    return name in official_names or name in user_fav_set


def toggle_user_favorite(user_id_or_username, mon_key, monster=None):
    favs = _load_favorites()
    user_key = str(user_id_or_username) if user_id_or_username else 'anon'
    if user_key not in favs:
        favs[user_key] = []
    
    current_list = favs[user_key]
    user_set = set(current_list)

    is_fav = False
    if monster:
        is_fav = is_monster_favorited(monster, user_set)
    else:
        is_fav = mon_key in user_set

    if is_fav:
        # Remove
        keys_to_remove = {mon_key}
        if monster:
            keys_to_remove.add(get_monster_key(monster))
            if monster.get('id'):
                keys_to_remove.add(f"custom:{monster['id']}")
                keys_to_remove.add(str(monster['id']))
            name = str(monster.get('_m_name') or monster.get('Name', '')).lower()
            if not monster.get('IsUserCustom', False):
                keys_to_remove.add(f"official:{name}")
            else:
                auth_id = str(monster.get('AuthorId', ''))
                auth_name = str(monster.get('AuthorName', '')).lower()
                if auth_id: keys_to_remove.add(f"custom:{auth_id}:{name}")
                if auth_name: keys_to_remove.add(f"custom:{auth_name}:{name}")
        favs[user_key] = [k for k in current_list if k not in keys_to_remove]
        _save_favorites()
        return False
    else:
        # Add
        if mon_key not in current_list:
            favs[user_key].append(mon_key)
        _save_favorites()
        return True

def is_monster_in_folder_keys(m, folder_keys):
    if not folder_keys or not isinstance(m, dict):
        return False
    key = get_monster_key(m)
    if key in folder_keys:
        return True
    if m.get('id'):
        if f"custom:{m['id']}" in folder_keys or str(m['id']) in folder_keys:
            return True
    name = str(m.get('_m_name') or m.get('Name', '')).lower()
    if not m.get('IsUserCustom', False):
        if f"official:{name}" in folder_keys or name in folder_keys:
            return True
        for fk in folder_keys:
            if fk.startswith(f"official:{name}:") or fk == f"official:{name}":
                return True
    else:
        auth_id = str(m.get('AuthorId', ''))
        auth_name = str(m.get('AuthorName', '')).lower()
        if auth_id and f"custom:{auth_id}:{name}" in folder_keys:
            return True
        if auth_name and f"custom:{auth_name}:{name}" in folder_keys:
            return True
        for fk in folder_keys:
            if fk.startswith(f"custom:{auth_id}:{name}") or (auth_name and fk.startswith(f"custom:{auth_name}:{name}")):
                return True
    return False

def _load_folders():
    global FOLDERS_CACHE
    if FOLDERS_CACHE is not None:
        return FOLDERS_CACHE
    try:
        if os.path.exists(FOLDERS_FILE):
            with open(FOLDERS_FILE, 'r', encoding='utf-8') as f:
                FOLDERS_CACHE = json.load(f)
                if not isinstance(FOLDERS_CACHE, dict):
                    FOLDERS_CACHE = {}
        else:
            FOLDERS_CACHE = {}
    except Exception as e:
        print(f"Error loading folders.json: {e}")
        FOLDERS_CACHE = {}
    return FOLDERS_CACHE

def _save_folders():
    global FOLDERS_CACHE, _FOLDERS_VERSION
    _FOLDERS_VERSION += 1
    if FOLDERS_CACHE is None:
        return
    try:
        temp_file = FOLDERS_FILE + '.tmp'
        with open(temp_file, 'w', encoding='utf-8') as f:
            json.dump(FOLDERS_CACHE, f, ensure_ascii=False, indent=2)
        if os.path.exists(FOLDERS_FILE):
            os.replace(temp_file, FOLDERS_FILE)
        else:
            os.rename(temp_file, FOLDERS_FILE)
    except Exception as e:
        print(f"Error saving folders.json: {e}")

def _get_user_folder_key(user):
    if not user:
        return 'anon'
    user_id = str(user.get('id', ''))
    user_name = str(user.get('username', '')).lower()
    return user_id if user_id else (user_name if user_name else 'anon')

def _folder_sync_signature(all_folders):
    return (id(all_folders), _FOLDERS_VERSION, id(GLOBAL_MONSTERS), len(GLOBAL_MONSTERS),
            CUSTOM_MONSTERS_MTIME, OFFICIAL_MONSTERS_MTIME)


def sync_and_clean_folders(user=None):
    global _FOLDER_SYNC_SIG
    all_folders = _load_folders()
    if not all_folders or not isinstance(all_folders, dict):
        return

    check_and_reload_if_modified()
    if not GLOBAL_MONSTERS:
        load_monsters()

    # Folders and monsters unchanged since the last clean-up: nothing to fix.
    # (Every folder write goes through _save_folders, every monster write moves
    # the custom/official file mtime, so either change invalidates this.)
    if _FOLDER_SYNC_SIG == _folder_sync_signature(all_folders):
        return

    custom_monsters_by_id = {}
    for m in GLOBAL_MONSTERS:
        if m.get('IsUserCustom', False):
            m_id = str(m.get('id') or m.get('Id') or '').strip()
            if m_id:
                custom_monsters_by_id[m_id] = m
                custom_monsters_by_id[f"custom:{m_id}"] = m

    folders_changed = False
    
    for u_k, f_list in all_folders.items():
        if not isinstance(f_list, list):
            continue
        for f in f_list:
            if not isinstance(f, dict):
                continue
            raw_keys = f.get('monster_keys', [])
            if not isinstance(raw_keys, list):
                f['monster_keys'] = []
                folders_changed = True
                continue
            
            cleaned_keys = []
            seen_monsters = set()
            
            for k in raw_keys:
                if not isinstance(k, str) or not k.strip():
                    continue
                k_clean = k.strip()
                
                matched_monster = None
                
                # Check custom by ID
                clean_uuid = k_clean.replace('custom:', '').strip()
                if clean_uuid in custom_monsters_by_id:
                    matched_monster = custom_monsters_by_id[clean_uuid]
                
                # Check using is_monster_in_folder_keys or key match
                if not matched_monster:
                    for m in GLOBAL_MONSTERS:
                        if get_monster_key(m) == k_clean or is_monster_in_folder_keys(m, {k_clean}):
                            matched_monster = m
                            break
                            
                if matched_monster:
                    m_unique_id = str(matched_monster.get('id') or get_monster_key(matched_monster))
                    if m_unique_id not in seen_monsters:
                        seen_monsters.add(m_unique_id)
                        if matched_monster.get('IsUserCustom') and not k_clean.startswith('custom:'):
                            cleaned_keys.append(f"custom:{k_clean}")
                        else:
                            cleaned_keys.append(k_clean)
            
            if cleaned_keys != raw_keys:
                f['monster_keys'] = cleaned_keys
                folders_changed = True
                
    if folders_changed:
        _save_folders()
        clear_cache()
    _FOLDER_SYNC_SIG = _folder_sync_signature(all_folders)

def get_user_folders(user=None):
    sync_and_clean_folders(user)
    all_folders = _load_folders()
    user_key = _get_user_folder_key(user)
    return all_folders.get(user_key, [])

def get_folder_by_id(folder_id, user=None):
    folders = get_user_folders(user)
    for f in folders:
        if f.get('id') == folder_id:
            return f
    return None

def create_or_update_folder(data, user=None):
    all_folders = _load_folders()
    user_key = _get_user_folder_key(user)
    if user_key not in all_folders:
        all_folders[user_key] = []

    folder_id = data.get('id')
    folder_name = str(data.get('name', '')).strip()
    if not folder_name:
        folder_name = 'New Folder'

    target = None
    if folder_id:
        for f in all_folders[user_key]:
            if f.get('id') == folder_id:
                target = f
                break

    if target:
        target['name'] = folder_name
        if 'description' in data:
            target['description'] = str(data.get('description', '')).strip()
        if 'monster_keys' in data and isinstance(data['monster_keys'], list):
            target['monster_keys'] = data['monster_keys']
    else:
        new_id = folder_id or f"folder_{int(time.time())}_{uuid.uuid4().hex[:6]}"
        target = {
            "id": new_id,
            "name": folder_name,
            "description": str(data.get('description', '')).strip(),
            "created_at": int(time.time()),
            "monster_keys": data.get('monster_keys', []) if isinstance(data.get('monster_keys'), list) else []
        }
        all_folders[user_key].append(target)

    _save_folders()
    clear_cache()
    sync_and_clean_folders(user)
    return target

def delete_folder(folder_id, user=None):
    all_folders = _load_folders()
    user_key = _get_user_folder_key(user)
    if user_key in all_folders:
        initial_len = len(all_folders[user_key])
        all_folders[user_key] = [f for f in all_folders[user_key] if f.get('id') != folder_id]
        if len(all_folders[user_key]) < initial_len:
            _save_folders()
            clear_cache()
            return True
    return False

def add_monster_to_folder(folder_id, monster_key, user=None):
    sync_and_clean_folders(user)
    all_folders = _load_folders()
    user_key = _get_user_folder_key(user)
    if user_key in all_folders:
        for f in all_folders[user_key]:
            if f.get('id') == folder_id:
                keys = f.setdefault('monster_keys', [])
                clean_key = str(monster_key).strip()
                clean_uuid = clean_key.replace('custom:', '').strip()
                target_mon = None
                for m in GLOBAL_MONSTERS:
                    m_id = str(m.get('id') or m.get('Id') or '').strip()
                    if m_id and m_id == clean_uuid:
                        target_mon = m
                        break
                    if get_monster_key(m) == clean_key:
                        target_mon = m
                        break
                    if is_monster_in_folder_keys(m, {clean_key}):
                        target_mon = m
                        break
                
                already_in = False
                if target_mon:
                    already_in = is_monster_in_folder_keys(target_mon, set(keys))
                else:
                    already_in = (clean_key in keys or clean_uuid in keys)
                if not already_in:
                    keys.append(clean_key)
                    _save_folders()
                    clear_cache()
                    sync_and_clean_folders(user)
                return f
    return None

def remove_monster_from_folder(folder_id, monster_key, user=None):
    sync_and_clean_folders(user)
    all_folders = _load_folders()
    user_key = _get_user_folder_key(user)
    if user_key in all_folders:
        for f in all_folders[user_key]:
            if f.get('id') == folder_id:
                keys = f.setdefault('monster_keys', [])
                target_mon = None
                clean_key = str(monster_key).strip()
                clean_uuid = clean_key.replace('custom:', '').strip()
                
                # Find matching monster in GLOBAL_MONSTERS
                for m in GLOBAL_MONSTERS:
                    m_id = str(m.get('id') or m.get('Id') or '').strip()
                    if m_id and m_id == clean_uuid:
                        target_mon = m
                        break
                    if get_monster_key(m) == clean_key:
                        target_mon = m
                        break
                    if is_monster_in_folder_keys(m, {clean_key}):
                        target_mon = m
                        break
                
                keys_to_remove = {clean_key, clean_uuid, f"custom:{clean_uuid}"}
                if target_mon:
                    keys_to_remove.add(get_monster_key(target_mon))
                    m_id = str(target_mon.get('id') or target_mon.get('Id') or '').strip()
                    if m_id:
                        keys_to_remove.add(m_id)
                        keys_to_remove.add(f"custom:{m_id}")
                    m_name = str(target_mon.get('_m_name') or target_mon.get('Name', '')).lower()
                    if m_name:
                        keys_to_remove.add(m_name)
                        keys_to_remove.add(f"official:{m_name}")
                        auth_id = str(target_mon.get('AuthorId', '')).lower()
                        auth_name = str(target_mon.get('AuthorName', '')).lower()
                        if auth_id: keys_to_remove.add(f"custom:{auth_id}:{m_name}")
                        if auth_name: keys_to_remove.add(f"custom:{auth_name}:{m_name}")
                
                f['monster_keys'] = [
                    k for k in keys 
                    if k not in keys_to_remove and not (target_mon and is_monster_in_folder_keys(target_mon, {k}))
                ]
                _save_folders()
                clear_cache()
                sync_and_clean_folders(user)
                return f
    return None

def get_folder_monsters(folder_id, user=None):
    check_and_reload_if_modified()
    folder = get_folder_by_id(folder_id, user)
    if not folder:
        return []
    folder_keys = set(folder.get('monster_keys', []))
    if not folder_keys:
        return []
    result = []
    for m in GLOBAL_MONSTERS:
        if is_monster_in_folder_keys(m, folder_keys):
            result.append(dict(m))
    return result

def load_monsters():
    global GLOBAL_MONSTERS, CUSTOM_MONSTERS_MTIME, OFFICIAL_MONSTERS_MTIME
    clear_cache()
    _DERIVED.clear()
    official_list = []
    custom_list = []

    if os.path.exists(MONSTERS_FILE):
        try:
            OFFICIAL_MONSTERS_MTIME = os.path.getmtime(MONSTERS_FILE)
            with open(MONSTERS_FILE, 'r', encoding='utf-8') as f:
                official_list = json.load(f)
        except Exception as e:
            print(f"Error loading monsters.json: {e}")
            official_list = []

    custom_updated = False
    if os.path.exists(CUSTOM_MONSTERS_FILE):
        try:
            CUSTOM_MONSTERS_MTIME = os.path.getmtime(CUSTOM_MONSTERS_FILE)
            with open(CUSTOM_MONSTERS_FILE, 'r', encoding='utf-8') as f:
                custom_list = json.load(f)
            for cm in custom_list:
                if not cm.get('id'):
                    cm['id'] = str(uuid.uuid4())
                    custom_updated = True
                if 'OriginalState' in cm and isinstance(cm['OriginalState'], dict):
                    cm['OriginalState']['id'] = cm['id']
        except Exception as e:
            print(f"Error loading custom_monsters.json: {e}")
            custom_list = []
    else:
        try:
            temp_file = CUSTOM_MONSTERS_FILE + '.tmp'
            with open(temp_file, 'w', encoding='utf-8') as f:
                json.dump([], f, ensure_ascii=False)
            os.replace(temp_file, CUSTOM_MONSTERS_FILE)
            CUSTOM_MONSTERS_MTIME = os.path.getmtime(CUSTOM_MONSTERS_FILE)
        except Exception:
            pass

    GLOBAL_MONSTERS = official_list + custom_list
    for idx, m in enumerate(GLOBAL_MONSTERS):
        if m.get('IsUserCustom', False) and not m.get('id'):
            m['id'] = str(uuid.uuid4())
            custom_updated = True
        m['_m_name'] = str(m.get('Name', '')).lower()
        m['_m_cr'] = str(m.get('CR', '')).lower()
        m['_m_type'] = str(m.get('Type', '')).lower()
        m['_m_size'] = str(m.get('Size', '')).lower()
        m['_m_align'] = str(m.get('Alignment', '')).lower()
        m['_m_env'] = str(m.get('Environment', '')).lower()
        m['_m_source'] = str(m.get('Source') or ('custom' if m.get('IsUserCustom') else '')).lower()
        subtypes = [str(m.get(f'subtype{k}', '')).lower() for k in range(1, 7) if m.get(f'subtype{k}')]
        race = str(m.get('Race', '')).lower()
        alt = str(m.get('AlternateNameForm', '')).lower()
        m['_m_search_text'] = f"{m['_m_name']} {race} {' '.join(subtypes)} {alt} {m['_m_source']}".strip()
        m['_global_index'] = idx
        if 'OriginalState' in m and isinstance(m['OriginalState'], dict):
            m['OriginalState']['_global_index'] = idx
            if m.get('id'):
                m['OriginalState']['id'] = m['id']

    if custom_updated:
        save_custom_monsters()

    return GLOBAL_MONSTERS

def load_spells():
    global GLOBAL_SPELLS
    if not os.path.exists(SPELLS_FILE):
        GLOBAL_SPELLS = []
        return GLOBAL_SPELLS
    try:
        with open(SPELLS_FILE, 'r', encoding='utf-8') as f:
            GLOBAL_SPELLS = json.load(f)
            for s in GLOBAL_SPELLS:
                s['_s_name'] = str(s.get('name', '')).lower().replace('-', ' ')
    except Exception as e:
        print(f"Error loading spells.json: {e}")
        GLOBAL_SPELLS = []
    return GLOBAL_SPELLS

def save_custom_monsters():
    global CUSTOM_MONSTERS_MTIME
    try:
        custom_list = [m for m in GLOBAL_MONSTERS if m.get('IsUserCustom', False)]
        temp_file = CUSTOM_MONSTERS_FILE + '.tmp'
        with open(temp_file, 'w', encoding='utf-8') as f:
            json.dump(custom_list, f, ensure_ascii=False, indent=2)
        if os.path.exists(CUSTOM_MONSTERS_FILE):
            os.replace(temp_file, CUSTOM_MONSTERS_FILE)
        else:
            os.rename(temp_file, CUSTOM_MONSTERS_FILE)
        if os.path.exists(CUSTOM_MONSTERS_FILE):
            CUSTOM_MONSTERS_MTIME = os.path.getmtime(CUSTOM_MONSTERS_FILE)
    except Exception as e:
        print(f"Error saving custom_monsters.json: {e}")

def save_official_monsters():
    global OFFICIAL_MONSTERS_MTIME
    try:
        official_list = [m for m in GLOBAL_MONSTERS if not m.get('IsUserCustom', False)]
        temp_file = MONSTERS_FILE + '.tmp'
        with open(temp_file, 'w', encoding='utf-8') as f:
            json.dump(official_list, f, ensure_ascii=False)
        if os.path.exists(MONSTERS_FILE):
            os.replace(temp_file, MONSTERS_FILE)
        else:
            os.rename(temp_file, MONSTERS_FILE)
        if os.path.exists(MONSTERS_FILE):
            OFFICIAL_MONSTERS_MTIME = os.path.getmtime(MONSTERS_FILE)
    except Exception as e:
        print(f"Error saving monsters.json: {e}")

def save_monsters():
    save_custom_monsters()
    save_official_monsters()

_3PP_SOURCE_MARKERS = ('3pp', 'tome of horrors', 'tohc', 'frog god', 'necromancer games', 'kobold press',
                       'rite publishing', 'super genius', 'rogue genius', 'dreamscarred', 'open design')


def _derive(m):
    # Lower-cased / parsed fields the filters use, memoised per monster.
    #
    # Invalidated by clear_cache(), which every write path already calls to keep
    # SEARCH_CACHE correct. The stored object reference guards against id() reuse.
    hit = _DERIVED.get(id(m))
    if hit is not None and hit[0] is m:
        return hit[1]

    m_source = str(m.get('_m_source') or m.get('Source') or '').lower()
    m_name_raw = str(m.get('Name') or '').lower()
    m_name = str(m.get('_m_name') or m.get('Name') or '').lower()
    m_cr = str(m.get('_m_cr') or m.get('CR') or '').lower()
    m_type = str(m.get('_m_type') or m.get('Type') or '').lower()
    m_align = str(m.get('_m_align') or m.get('Alignment') or '').lower()
    align_clean = m_align.replace('/', ' ').replace('or', ' ')
    d = {
        'source': m_source,
        'name_raw': m_name_raw,
        'name': m_name,
        'cr': m_cr,
        'cr_val': parse_cr(m_cr),
        'type': m_type,
        'main_type': m_type.split('(')[0].strip(),
        'size': str(m.get('_m_size') or m.get('Size') or '').lower(),
        'align': m_align,
        'align_tokens': [a.strip() for a in align_clean.split() if a.strip()],
        'env': str(m.get('_m_env') or m.get('Environment') or '').lower(),
        'search_text': m.get('_m_search_text', f"{m_name} {m_source}"),
        'is_3pp': (str(m.get('Is3pp', '0')) == '1' or any(k in m_source for k in _3PP_SOURCE_MARKERS)
                   or '[3pp]' in m_name_raw or '(3pp)' in m_name_raw),
        'is_npc': str(m.get('CharacterFlag', '0')) == '1',
        'key': get_monster_key(m),
        'sort_name': str(m.get('Name') or '').lower(),
    }
    _DERIVED[id(m)] = (m, d)
    return d


def _public_copy(m, i, is_fav, key, strip_internal=False):
    if strip_internal:
        m_copy = {k: v for k, v in m.items() if not k.startswith('_m_')}
    else:
        m_copy = dict(m)
    m_copy['IsFavorite'] = is_fav
    m_copy['_global_index'] = i
    m_copy['monster_key'] = key
    return m_copy


def get_filtered_monsters(query_string, user=None):
    # Full filtered + sorted list as independent copies (used by exports).
    rows, user_favs = _filter_monsters(query_string, user)
    return [_public_copy(m, i, _resolve_fav(m, fav, user_favs), d['key']) for i, m, fav, d in rows]


def _filter_monsters(query_string, user=None):
    # Filter + sort without copying: returns (index, monster, is_fav, derived) tuples.
    check_and_reload_if_modified()
    params = parse_qs(query_string)
    user_id = str(user.get('id', '')) if user else ''
    user_name = str(user.get('username', '')).lower() if user else ''
    user_fav_key = user_id if user_id else (user_name if user_name else 'anon')
    user_favs = get_user_favorites(user_fav_key)

    name = params.get('name', [''])[0].lower().strip()
    cr_raw = params.get('cr', [''])[0].lower().strip()
    mtype_raw = params.get('type', [''])[0].lower().strip()
    size_raw = params.get('size', [''])[0].lower().strip()
    alignment_raw = params.get('alignment', [''])[0].lower().strip()
    environment_raw = params.get('environment', [''])[0].lower().strip()
    category_raw = params.get('category', ['all'])[0].lower().strip()
    folder_id = params.get('folder', [''])[0].strip()

    # Support comma-separated multi-values (OR logic per field)
    cr_list         = [v.strip() for v in cr_raw.split(',') if v.strip() and v.strip() not in ('any', '')]
    mtype_list      = [v.strip() for v in mtype_raw.split(',') if v.strip() and v.strip() not in ('any', '')]
    size_list       = [v.strip() for v in size_raw.split(',') if v.strip() and v.strip() not in ('any', '')]
    alignment_list  = [v.strip() for v in alignment_raw.split(',') if v.strip() and v.strip() not in ('any', '')]
    environment_list= [v.strip() for v in environment_raw.split(',') if v.strip() and v.strip() not in ('any', '')]
    category_list   = [v.strip() for v in category_raw.split(',') if v.strip() and v.strip() not in ('all', '', 'any')]

    folder_keys = set()
    if folder_id:
        target_folder = get_folder_by_id(folder_id, user)
        if target_folder:
            folder_keys = set(target_folder.get('monster_keys', []))

    fav_needed = 'favorites' in category_list
    fav_names = _official_fav_names(user_favs) if (fav_needed and user_favs) else set()
    cr_targets = [(c, parse_cr(c)) for c in cr_list]
    name_tokens = [t for t in name.split() if t] if name else []

    filtered = []
    for i, m in enumerate(GLOBAL_MONSTERS):
        is_custom = m.get('IsUserCustom', False)
        dv = _derive(m)
        is_npc = dv['is_npc']
        m_vis = str(m.get('Visibility', 'public')).lower()
        m_auth_id = str(m.get('AuthorId', ''))
        m_auth_name = str(m.get('AuthorName', '')).lower()

        if user_id:
            is_own = bool(m_auth_id == user_id or (not m_auth_id and m_auth_name == user_name))
        else:
            is_own = bool(not m_auth_id and (not m_auth_name or m_auth_name in ('anon', 'anonymous')))

        # Privacy rule: Private custom monsters are ONLY visible to their author!
        if is_custom and m_vis == 'private' and not is_own:
            continue

        # Folder filter: only include monsters in the chosen folder
        if folder_id:
            if not is_monster_in_folder_keys(m, folder_keys):
                continue

        # The favourite check is the costliest per-monster test; resolve it now
        # only when the favourites category filters on it, else later per page.
        if not user_favs:
            is_fav = False
        elif fav_needed:
            is_fav = _is_favorited_fast(m, user_favs, fav_names, dv['key'])
        else:
            is_fav = None

        m_name_raw = dv['name_raw']
        m_is_3pp = dv['is_3pp']

        # Category filter (multi OR)
        if category_list:
            def _cat_match(cat):
                if cat == 'favorites':
                    return is_fav
                elif cat == 'custom':
                    return is_custom
                elif cat == 'my_monsters':
                    return is_custom and is_own
                elif cat == 'my_private':
                    return is_custom and is_own and m_vis == 'private'
                elif cat == 'public_custom':
                    return is_custom and m_vis != 'private'
                elif cat == 'official_monster':
                    return not is_custom and not is_npc and not m_is_3pp
                elif cat == 'official_npc':
                    return not is_custom and is_npc and not m_is_3pp
                elif cat == 'unique_monster':
                    return str(m.get('UniqueMonster', '0')) in ('1', 'true', 'True') or m.get('UniqueMonster') is True
                elif cat == 'mythic_monster':
                    mr_val = m.get('MR')
                    has_mr = mr_val not in (None, '', '0', 0, 'None')
                    return str(m.get('Mythic', '0')) in ('1', 'true', 'True') or has_mr or 'mythic' in m_name_raw
                elif cat == '3pp_monster':
                    return not is_custom and m_is_3pp
                return True
            if not any(_cat_match(c) for c in category_list):
                continue

        m_cr = dv['cr']
        m_type = dv['type']
        m_size = dv['size']
        m_align = dv['align']
        m_env = dv['env']

        # Name / Keyword filter (tokenized)
        if name_tokens:
            search_text = dv['search_text']
            if not all(tok in search_text for tok in name_tokens):
                continue

        # CR filter (multi OR)
        if cr_targets:
            m_cr_val2 = dv['cr_val']
            def _cr_ok(target):
                cr_val_str, t_cr = target
                if t_cr >= 0 and m_cr_val2 >= 0:
                    return abs(t_cr - m_cr_val2) <= 0.02
                return cr_val_str == m_cr or cr_val_str in m_cr
            if not any(_cr_ok(c) for c in cr_targets):
                continue

        # Creature Type filter – multi OR (strictly isolate Humanoid vs Monstrous Humanoid)
        if mtype_list:
            main_type = dv['main_type']
            def _type_ok(mt):
                if mt == 'humanoid':
                    return main_type == 'humanoid'
                elif mt == 'monstrous humanoid':
                    return main_type == 'monstrous humanoid'
                else:
                    return main_type == mt or mt in m_type
            if not any(_type_ok(mt) for mt in mtype_list):
                continue

        # Size filter (multi OR)
        if size_list:
            if not any(s == m_size or s in m_size for s in size_list):
                continue

        # Alignment filter (multi OR)
        if alignment_list:
            align_tokens = dv['align_tokens']
            def _align_ok(al):
                return al in align_tokens or al == m_align or m_align == 'any alignment'
            if not any(_align_ok(al) for al in alignment_list):
                continue

        # Environment filter – multi OR (smart synonym expansion)
        if environment_list:
            def _env_ok(env):
                env_keys = ENV_KEYWORDS.get(env, [env])
                return any(k in m_env for k in env_keys)
            if not any(_env_ok(env) for env in environment_list):
                continue


        filtered.append((i, m, is_fav, dv))

    # Same orderings as before; the CR keys use the raw CR field like the
    # original copies did (parse_cr(x['CR'])), memoised per call.
    sort_by = params.get('sort', ['default'])[0].lower()
    if sort_by in ('cr_desc', 'cr_asc'):
        raw_cr = {}
        def _raw_cr(row):
            v = raw_cr.get(row[0])
            if v is None:
                v = raw_cr[row[0]] = parse_cr(row[1].get('CR', ''))
            return v
    if sort_by == 'default' or sort_by == 'name_asc':
        filtered.sort(key=lambda r: r[3]['sort_name'])
    elif sort_by == 'newest':
        filtered.reverse()
    elif sort_by == 'cr_desc':
        filtered.sort(key=_raw_cr, reverse=True)
    elif sort_by == 'cr_asc':
        filtered.sort(key=lambda r: (_raw_cr(r) if _raw_cr(r) >= 0 else 9999))
    elif sort_by == 'name_desc':
        filtered.sort(key=lambda r: r[3]['sort_name'], reverse=True)

    return filtered, user_favs


def _resolve_fav(m, fav, user_favs):
    return is_monster_favorited(m, user_favs) if fav is None else fav

def search_monsters(query_string, user=None):
    global GLOBAL_MONSTERS

    check_and_reload_if_modified()

    params = parse_qs(query_string)
    # Strip timestamp / cache-busting parameters for reliable search caching
    cache_params = {k: v for k, v in sorted(params.items()) if k not in ('_t', 'timestamp', '_')}
    user_id = str(user.get('id', '')) if user else ''
    user_name = str(user.get('username', '')).lower() if user else ''
    user_fav_key = user_id if user_id else (user_name if user_name else 'anon')
    cache_key = f"{user_fav_key}:{urlencode(cache_params, doseq=True)}"

    cached = _search_cache_get(cache_key)
    if cached is not None:
        return cached

    filtered, user_favs = _filter_monsters(query_string, user=user)

    try:
        page = max(1, int(params.get('page', ['1'])[0]))
    except (ValueError, TypeError):
        page = 1
        
    try:
        per_page = max(1, min(200, int(params.get('per_page', ['50'])[0])))
    except (ValueError, TypeError):
        per_page = 50

    total_count = len(filtered)
    start = (page - 1) * per_page
    end = start + per_page
    # Only the requested page is copied; internal _m_* search fields are not sent
    # (the browser never reads them, and they were ~15% of every response).
    page_data = [_public_copy(m, i, _resolve_fav(m, fav, user_favs), d['key'], strip_internal=True)
                 for i, m, fav, d in filtered[start:end]]

    response = {
        "total_count": total_count,
        "page": page,
        "per_page": per_page,
        "data": page_data
    }

    body = json.dumps(response).encode('utf-8')
    _search_cache_put(cache_key, body)
    return body

def save_monster_from_json(raw_json_str, user=None):
    global GLOBAL_MONSTERS
    check_and_reload_if_modified()
    if isinstance(raw_json_str, bytes):
        raw_json_str = raw_json_str.decode('utf-8')
    data = json.loads(raw_json_str)
    
    if 'basic' in data and isinstance(data['basic'], dict) and ('in-name' in data['basic'] or 'in-cr' in data['basic']):
        state = data
    elif 'OriginalState' in data and isinstance(data['OriginalState'], dict) and 'basic' in data['OriginalState'] and ('in-name' in data['OriginalState']['basic'] or 'in-cr' in data['OriginalState']['basic']):
        state = data['OriginalState']
    else:
        from server.monster_formatter import build_editor_state_from_monster
        state = build_editor_state_from_monster(data)

    save_as_new = bool(data.get('save_as_new') or state.get('save_as_new'))
    target_id = None if save_as_new else (state.get('id') or data.get('id') or (data.get('OriginalState', {}).get('id') if isinstance(data.get('OriginalState'), dict) else None))
        
    monster_rec = format_monster_from_state(state)

    if user:
        monster_rec['AuthorId'] = user.get('id')
        monster_rec['AuthorName'] = user.get('username') or user.get('name', '')
        if 'OriginalState' in monster_rec and isinstance(monster_rec['OriginalState'], dict):
            monster_rec['OriginalState']['AuthorId'] = user.get('id')
            monster_rec['OriginalState']['AuthorName'] = user.get('username') or user.get('name', '')
    elif monster_rec.get('Visibility') == 'private':
        # Unauthenticated users saving private -> default to public
        monster_rec['Visibility'] = 'public'
        if 'OriginalState' in monster_rec and isinstance(monster_rec['OriginalState'], dict):
            monster_rec['OriginalState']['Visibility'] = 'public'
    
    updated_idx = None
    existing_monster = None

    if not save_as_new:
        # 1. Match by persistent unique ID
        if target_id:
            for idx, m in enumerate(GLOBAL_MONSTERS):
                if m.get('IsUserCustom', False) and str(m.get('id', '')) == str(target_id):
                    existing_monster = m
                    updated_idx = idx
                    break

        # 2. Match by exact Name + Author only if no ID was provided
        if updated_idx is None and not target_id:
            name_lower = monster_rec['_m_name']
            user_id = str(user.get('id', '')) if user else ''
            user_name = str(user.get('username', '')).lower() if user else ''
            for idx, m in enumerate(GLOBAL_MONSTERS):
                if m.get('IsUserCustom', False) and m.get('_m_name') == name_lower:
                    m_auth_id = str(m.get('AuthorId', ''))
                    m_auth_name = str(m.get('AuthorName', '')).lower()
                    if (user_id and m_auth_id == user_id) or (user_name and m_auth_name == user_name) or (not m_auth_id and not user_id):
                        existing_monster = m
                        updated_idx = idx
                        break

    # Determine persistent ID and ownership
    if existing_monster and not save_as_new:
        m_auth_id = str(existing_monster.get('AuthorId', '')).lower()
        m_auth_name = str(existing_monster.get('AuthorName', '')).lower()
        if m_auth_id or m_auth_name:
            user_id = str(user.get('id', '')).lower() if user else ''
            user_name = str(user.get('username', '')).lower() if user else ''
            is_own = bool(user and (
                (user_id and user_id == m_auth_id) or
                (user_name and user_name == m_auth_name) or
                (user_id and user_id == m_auth_name) or
                (user_name and user_name == m_auth_id)
            ))
            if not is_own:
                # User is modifying another user's monster -> Fork as new monster for current user
                save_as_new = True
                existing_monster = None
                updated_idx = None
                target_id = None

    if existing_monster and not save_as_new:
        final_id = existing_monster.get('id') or target_id or str(uuid.uuid4())
    else:
        final_id = str(uuid.uuid4())

    monster_rec['id'] = final_id
    if 'OriginalState' in monster_rec and isinstance(monster_rec['OriginalState'], dict):
        monster_rec['OriginalState']['id'] = final_id

    if updated_idx is not None:
        monster_rec['_global_index'] = updated_idx
        if 'OriginalState' in monster_rec and isinstance(monster_rec['OriginalState'], dict):
            monster_rec['OriginalState']['_global_index'] = updated_idx
        GLOBAL_MONSTERS[updated_idx] = monster_rec
    else:
        new_idx = len(GLOBAL_MONSTERS)
        monster_rec['_global_index'] = new_idx
        if 'OriginalState' in monster_rec and isinstance(monster_rec['OriginalState'], dict):
            monster_rec['OriginalState']['_global_index'] = new_idx
        GLOBAL_MONSTERS.append(monster_rec)
        updated_idx = new_idx
        
    save_custom_monsters()
    clear_cache()
    
    total_custom = len([m for m in GLOBAL_MONSTERS if m.get('IsUserCustom', False)])
    return json.dumps({
        "status": "ok",
        "global_index": updated_idx,
        "id": final_id,
        "is_new": (existing_monster is None or save_as_new),
        "total_custom": total_custom,
        "visibility": monster_rec.get('Visibility', 'public'),
        "author": monster_rec.get('AuthorName', '')
    }).encode('utf-8')

def delete_monster(idx_or_id, user=None):
    global GLOBAL_MONSTERS
    check_and_reload_if_modified()
    
    target_idx = None
    target_mon = None
    
    # 1. Try finding by UUID / ID string
    if isinstance(idx_or_id, str):
        for i, mon in enumerate(GLOBAL_MONSTERS):
            if str(mon.get('id', '')) == str(idx_or_id) or str(mon.get('Id', '')) == str(idx_or_id):
                target_idx = i
                target_mon = mon
                break
                
    # 2. Try finding by integer index
    if target_idx is None:
        try:
            num_idx = int(idx_or_id)
            if 0 <= num_idx < len(GLOBAL_MONSTERS):
                target_idx = num_idx
                target_mon = GLOBAL_MONSTERS[num_idx]
        except (ValueError, TypeError):
            pass

    if target_idx is None or target_mon is None:
        return json.dumps({"status": "error", "error": "Monster not found"}).encode('utf-8'), 404

    if not target_mon.get('IsUserCustom', False):
        return json.dumps({"status": "error", "error": "Cannot delete official monsters"}).encode('utf-8'), 400

    m_auth_id = str(target_mon.get('AuthorId', '')).lower()
    m_auth_name = str(target_mon.get('AuthorName', '')).lower()
    
    if m_auth_id or m_auth_name:
        user_id = str(user.get('id', '')).lower() if user else ''
        user_name = str(user.get('username', '')).lower() if user else ''
        is_author = bool(user and (
            (user_id and user_id == m_auth_id) or
            (user_name and user_name == m_auth_name) or
            (user_id and user_id == m_auth_name) or
            (user_name and user_name == m_auth_id)
        ))
        if not is_author:
            return json.dumps({
                "status": "error",
                "error": "You do not have permission to delete this custom monster (Unauthorized)."
            }).encode('utf-8'), 403

    m_key = get_monster_key(target_mon)
    m_id = str(target_mon.get('id', ''))
    m_name = str(target_mon.get('Name', '')).lower()
    keys_to_clean = {m_key, m_name}
    if m_id:
        keys_to_clean.add(m_id)
        keys_to_clean.add(f"custom:{m_id}")

    GLOBAL_MONSTERS.pop(target_idx)
    for i, mon in enumerate(GLOBAL_MONSTERS):
        mon['_global_index'] = i
        if 'OriginalState' in mon and isinstance(mon['OriginalState'], dict):
            mon['OriginalState']['_global_index'] = i

    # Clean up references in folders
    all_folders = _load_folders()
    folders_changed = False
    for u_key, f_list in all_folders.items():
        if isinstance(f_list, list):
            for f in f_list:
                if isinstance(f, dict) and 'monster_keys' in f:
                    old_len = len(f['monster_keys'])
                    f['monster_keys'] = [
                        k for k in f['monster_keys'] 
                        if k not in keys_to_clean and not is_monster_in_folder_keys(target_mon, {k})
                    ]
                    if len(f['monster_keys']) != old_len:
                        folders_changed = True
    if folders_changed:
        _save_folders()

    # Clean up references in favorites
    all_favs = _load_favorites()
    favs_changed = False
    for u_key, fav_list in all_favs.items():
        if isinstance(fav_list, list):
            old_len = len(fav_list)
            all_favs[u_key] = [k for k in fav_list if k not in keys_to_clean]
            if len(all_favs[u_key]) != old_len:
                favs_changed = True
    if favs_changed:
        _save_favorites()

    save_custom_monsters()
    clear_cache()
    sync_and_clean_folders()
    return json.dumps({"status": "ok"}).encode('utf-8'), 200

def toggle_favorite(idx, user=None):
    global GLOBAL_MONSTERS
    check_and_reload_if_modified()
    
    target_mon = None
    if isinstance(idx, int):
        if 0 <= idx < len(GLOBAL_MONSTERS):
            target_mon = GLOBAL_MONSTERS[idx]
    elif isinstance(idx, str):
        try:
            num_idx = int(idx)
            if 0 <= num_idx < len(GLOBAL_MONSTERS):
                target_mon = GLOBAL_MONSTERS[num_idx]
        except ValueError:
            pass
        if target_mon is None:
            for mon in GLOBAL_MONSTERS:
                if mon.get('id') == idx or get_monster_key(mon) == idx:
                    target_mon = mon
                    break

    if not target_mon:
        return json.dumps({"error": "Monster not found"}).encode('utf-8'), 404

    user_id = str(user.get('id', '')) if user else ''
    user_name = str(user.get('username', '')).lower() if user else ''
    user_fav_key = user_id if user_id else (user_name if user_name else 'anon')

    mon_key = get_monster_key(target_mon)
    new_fav_state = toggle_user_favorite(user_fav_key, mon_key, monster=target_mon)
    clear_cache()
    response = {
        "status": "success",
        "is_favorite": new_fav_state,
        "monster_key": mon_key
    }
    return json.dumps(response).encode('utf-8'), 200

def search_spells(query_string):
    global GLOBAL_SPELLS
    if not GLOBAL_SPELLS:
        load_spells()
    if not GLOBAL_SPELLS:
        return None, 404
    
    params = parse_qs(query_string)
    name_query = params.get('name', [''])[0].lower().replace('-', ' ')
        
    exact_match = [s for s in GLOBAL_SPELLS if name_query == s.get('_s_name', '')]
    filtered = exact_match if exact_match else [s for s in GLOBAL_SPELLS if name_query in s.get('_s_name', '')]
    filtered = filtered[:50]
    
    return json.dumps(filtered).encode('utf-8'), 200

def get_scrape_status():
    status_file = os.path.join(BASE_DIR, 'data', 'scrape_status.json')
    if os.path.exists(status_file):
        with open(status_file, 'r', encoding='utf-8') as f:
            data = f.read()
    else:
        data = json.dumps({"status": "idle", "percentage": 0})
    return data.encode('utf-8')

def export_monsters_dataset(scope='all', user=None, query_string=''):
    global GLOBAL_MONSTERS
    check_and_reload_if_modified()
    user_id = str(user.get('id', '')) if user else ''
    user_name = str(user.get('username', '')).lower() if user else ''

    result_list = []

    if scope == 'filtered' and query_string:
        try:
            filtered_monsters = get_filtered_monsters(query_string, user=user)
            for m in filtered_monsters:
                clean_m = {k: v for k, v in m.items() if not k.startswith('_m_')}
                result_list.append(clean_m)
        except Exception as e:
            print(f"Error in export_monsters_dataset filtered search: {e}")
            result_list = []
    else:
        for idx, m in enumerate(GLOBAL_MONSTERS):
            is_custom = m.get('IsUserCustom', False)
            m_vis = str(m.get('Visibility', 'public')).lower()
            m_auth_id = str(m.get('AuthorId', ''))
            m_auth_name = str(m.get('AuthorName', '')).lower()
            
            if user_id:
                is_own = bool(m_auth_id == user_id or (not m_auth_id and m_auth_name == user_name))
            else:
                is_own = bool(not m_auth_id and (not m_auth_name or m_auth_name in ('anon', 'anonymous')))

            # Privacy rule: exclude private custom monsters unless author
            if is_custom and m_vis == 'private' and not is_own:
                continue

            if scope == 'custom' and not is_custom:
                continue

            clean_m = {k: v for k, v in m.items() if not k.startswith('_m_')}
            result_list.append(clean_m)

    export_payload = {
        "version": "1.0",
        "app": "PathMonsterDB",
        "scope": scope,
        "total_count": len(result_list),
        "exported_at": time.strftime('%Y-%m-%d %H:%M:%S'),
        "data": result_list
    }
    return json.dumps(export_payload, ensure_ascii=False, indent=2).encode('utf-8')

def import_monsters_from_json(raw_json_str, user=None):
    global GLOBAL_MONSTERS
    check_and_reload_if_modified()

    if isinstance(raw_json_str, bytes):
        raw_json_str = raw_json_str.decode('utf-8', errors='ignore')

    try:
        parsed = json.loads(raw_json_str)
    except Exception as e:
        return json.dumps({"status": "error", "error": f"Invalid JSON format: {str(e)}"}).encode('utf-8'), 400

    items_to_import = []
    if isinstance(parsed, list):
        items_to_import = parsed
    elif isinstance(parsed, dict):
        if 'data' in parsed and isinstance(parsed['data'], list):
            items_to_import = parsed['data']
        elif 'monsters' in parsed and isinstance(parsed['monsters'], list):
            items_to_import = parsed['monsters']
        else:
            items_to_import = [parsed]

    if not items_to_import:
        return json.dumps({"status": "error", "error": "No monster records found in JSON."}).encode('utf-8'), 400

    imported_count = 0
    errors = []

    user_id = user.get('id') if user else None
    user_name = (user.get('username') or user.get('name')) if user else None

    for item_idx, raw_item in enumerate(items_to_import):
        try:
            if not isinstance(raw_item, dict):
                continue

            if 'basic' in raw_item and isinstance(raw_item['basic'], dict) and ('in-name' in raw_item['basic'] or 'in-cr' in raw_item['basic']):
                state = raw_item
            elif 'OriginalState' in raw_item and isinstance(raw_item['OriginalState'], dict) and 'basic' in raw_item['OriginalState'] and ('in-name' in raw_item['OriginalState']['basic'] or 'in-cr' in raw_item['OriginalState']['basic']):
                state = raw_item['OriginalState']
            else:
                from server.monster_formatter import build_editor_state_from_monster
                state = build_editor_state_from_monster(raw_item)

            monster_rec = format_monster_from_state(state)
            monster_rec['IsUserCustom'] = True

            if user:
                monster_rec['AuthorId'] = user_id
                monster_rec['AuthorName'] = user_name
                if 'OriginalState' in monster_rec and isinstance(monster_rec['OriginalState'], dict):
                    monster_rec['OriginalState']['AuthorId'] = user_id
                    monster_rec['OriginalState']['AuthorName'] = user_name
            else:
                if monster_rec.get('Visibility') == 'private':
                    monster_rec['Visibility'] = 'public'
                    if 'OriginalState' in monster_rec and isinstance(monster_rec['OriginalState'], dict):
                        monster_rec['OriginalState']['Visibility'] = 'public'

            # Assign fresh UUID for imported record
            m_id = str(uuid.uuid4())
            monster_rec['id'] = m_id
            if 'OriginalState' in monster_rec and isinstance(monster_rec['OriginalState'], dict):
                monster_rec['OriginalState']['id'] = m_id

            new_idx = len(GLOBAL_MONSTERS)
            monster_rec['_global_index'] = new_idx
            if 'OriginalState' in monster_rec and isinstance(monster_rec['OriginalState'], dict):
                monster_rec['OriginalState']['_global_index'] = new_idx

            GLOBAL_MONSTERS.append(monster_rec)
            imported_count += 1
        except Exception as item_err:
            errors.append(f"Item #{item_idx + 1}: {str(item_err)}")

    if imported_count > 0:
        save_custom_monsters()
        clear_cache()

    response = {
        "status": "ok" if imported_count > 0 else "error",
        "imported_count": imported_count,
        "total_monsters": len(GLOBAL_MONSTERS),
        "errors": errors if errors else None
    }
    return json.dumps(response, ensure_ascii=False).encode('utf-8'), (200 if imported_count > 0 else 400)

