import os
import re
import json
from html import escape as html_escape

from server.mechanics import resolve as resolve_templates, merge_tokens, merge_resist
from server.mechanics import (printed_delta, totals as feat_totals, weapon_bonus, shift_threat, threat_text,
                              step_dice, shift_crit_mult, shift_maneuver_text, option_step, option_damage,
                              power_attack_multiplier, is_natural, split_top as split_feat_names,
                              load_spec as feat_spec, Shift, baseline_from)
from server import mechanics

# ---- Record field order ----
# Field order of a monster record in data/monsters.json (and of saved custom records).
#
# The order follows a Pathfinder 1e stat block, so a record reads top to bottom like
# the printed creature: identity, defense, offense, tactics, statistics, ecology,
# special abilities, lore, then where the record came from. Fields added by later
# imports (AC_Mods, HP_Mods, SaveMods, Spells, Tactics, Description, ...) sit next to
# the stat block line they belong to instead of at the end.
#
# Used by .scrape/d20pfsrd_scraper.py (parse, merge, clean) and
# this module. Keys not listed here keep their own order after the
# listed ones, so no data is ever dropped by reordering.
MONSTER_FIELD_ORDER = (
    # identity
    'id', 'Name', 'AlternateNameForm', 'CR', 'XP', 'MR', 'MT', 'Mythic', 'UniqueMonster',
    'Race', 'Class1', 'Class1_Lvl', 'Class2', 'Class2_Lvl', 'ClassArchetypes',
    'Alignment', 'Size', 'Type', 'subtype1', 'subtype2', 'subtype3', 'subtype4', 'subtype5', 'subtype6',
    'Init', 'Senses', 'Aura',
    # defense
    'AC', 'AC_Touch', 'AC_Flat-footed', 'AC_Mods',
    'HP', 'HD', 'HP_Mods',
    'Fort', 'Ref', 'Will', 'SaveMods',
    'DefensiveAbilities', 'DR', 'Immune', 'Resist', 'SR', 'Weaknesses',
    # offense
    'Speed', 'Speed_Land', 'Base_Speed', 'Fly_Speed', 'Maneuverability', 'Climb_Speed', 'Swim_Speed',
    'Burrow_Speed', 'Speed_Special', 'Fly', 'Climb', 'Burrow', 'Swim',
    'Melee', 'Ranged', 'CombatOptions', 'Space', 'Reach', 'SpecialAttacks', 'Special Attacks',
    'SpellLikeAbilities', 'Spells', 'SpellsPrepared', 'SpellsNotes',
    # tactics
    'Tactics',
    # statistics
    'Str', 'Dex', 'Con', 'Int', 'Wis', 'Cha',
    'BaseAtk', 'CMB', 'CMD', 'Feats', 'Skills', 'RacialMods', 'Languages', 'SQ', 'Gear', 'OtherGear',
    # ecology
    'Environment', 'Organization', 'Treasure',
    # special abilities
    'Special Abilities', 'SpecialAbilitiesList', 'SpecialAbilities',
    # lore
    'Description', 'Ecology', 'Advancement', 'Footnotes',
    # source and flags
    'Source', 'URL', 'Group', 'Is3pp', 'CharacterFlag', 'CompanionFlag', 'CompanionFamiliarLink',
    'VariantParent',
    # custom records (server/monster_formatter.py, data_manager)
    'Visibility', 'AuthorId', 'AuthorName', 'IsUserCustom', 'IsFavorite', 'OriginalState',
)
_RANK = {k: n for n, k in enumerate(MONSTER_FIELD_ORDER)}


def order_monster(record):
    # Same record with its keys in MONSTER_FIELD_ORDER; unknown keys follow in their own order.
    if not isinstance(record, dict):
        return record
    known = sorted((k for k in record if k in _RANK), key=_RANK.__getitem__)
    rest = [k for k in record if k not in _RANK]
    return {k: record[k] for k in known + rest}


CR_STEPS = ['1/8', '1/6', '1/4', '1/3', '1/2'] + [str(value) for value in range(1, 31)]
CR_STEP_VALUES = {'1/8': 0.125, '1/6': 1 / 6, '1/4': 0.25, '1/3': 1 / 3, '1/2': 0.5}
CR_XP = {
    '1/8': '50', '1/6': '65', '1/4': '100', '1/3': '135', '1/2': '200',
    '1': '400', '2': '600', '3': '800', '4': '1,200', '5': '1,600',
    '6': '2,400', '7': '3,200', '8': '4,800', '9': '6,400', '10': '9,600',
    '11': '12,800', '12': '19,200', '13': '25,600', '14': '38,400', '15': '51,200',
    '16': '76,800', '17': '102,400', '18': '153,600', '19': '204,800', '20': '307,200',
    '21': '409,600', '22': '614,400', '23': '819,200', '24': '1,228,800',
    '25': '1,638,400', '26': '2,457,600', '27': '3,276,800', '28': '4,915,200',
    '29': '6,553,600', '30': '9,830,400'
}


def parse_challenge_rating(value):
    rating = str(value or '').strip()
    if rating in CR_STEP_VALUES:
        return CR_STEP_VALUES[rating]
    try:
        return float(rating)
    except (TypeError, ValueError):
        return None


def shift_challenge_rating(value, steps):
    rating = str(value or '').strip()
    index = CR_STEPS.index(rating) if rating in CR_STEPS else -1
    numeric_rating = parse_challenge_rating(rating)
    if index < 0 and numeric_rating is not None:
        index = next(
            (i for i, step in enumerate(CR_STEPS)
             if abs(parse_challenge_rating(step) - numeric_rating) < 0.005),
            -1
        )
    if index >= 0:
        return CR_STEPS[max(0, min(len(CR_STEPS) - 1, index + steps))]
    if numeric_rating is None:
        return rating
    return str(max(0.125, numeric_rating + steps))


def clean_tag_val(val):
    if not val:
        return ''
    if isinstance(val, list):
        return ', '.join([item.get('name', '') if isinstance(item, dict) else str(item) for item in val if item])
    if isinstance(val, str):
        val_s = val.strip()
        if val_s.startswith('[') and val_s.endswith(']'):
            try:
                parsed = json.loads(val_s)
                if isinstance(parsed, list):
                    return ', '.join([item.get('name', '') if isinstance(item, dict) else str(item) for item in parsed if item])
            except Exception:
                pass
        return val_s
    return str(val)

def parse_cr(cr_str):
    if cr_str is None or cr_str == '':
        return -1.0
    s = str(cr_str).strip().lower()
    if s in ('-', 'any', 'n/a', 'none', '?'):
        return -1.0
    # Remove leading "cr" prefix
    s = re.sub(r'^cr\s*', '', s)
    # Check for fraction like 1/2, 1/3, 1/4, 1/6, 1/8
    frac_match = re.search(r'(\d+)\s*/\s*(\d+)', s)
    if frac_match:
        try:
            num = float(frac_match.group(1))
            den = float(frac_match.group(2))
            if den != 0:
                return num / den
        except Exception:
            pass
    # Check for decimal or integer e.g. 0.33, 0.5, 12, 10/MR
    num_match = re.search(r'(\d+(?:\.\d+)?)', s)
    if num_match:
        try:
            return float(num_match.group(1))
        except Exception:
            pass
    return -1.0

def plain_int(value, default='0'):
    # '+7' / '+6/+1' -> '7' / '6' for number inputs of the editor (#in-bab rejects a plus sign).
    match = re.match(r'\s*([+-]?\d+)', str(value if value is not None else ''))
    return str(int(match.group(1))) if match else default


def signed_int(value):
    # '7' -> '+7', '-1' -> '-1' (stat block style); text that is not a number is kept.
    match = re.match(r'\s*([+-]?\d+)\s*$', str(value if value is not None else ''))
    if not match:
        return str(value)
    n = int(match.group(1))
    return f'+{n}' if n >= 0 else str(n)


def build_editor_state_from_monster(m):
    if not m or not isinstance(m, dict):
        return {'basic': {}, 'dynamic': {}, 'html': {}}
    
    if 'basic' in m and isinstance(m['basic'], dict) and ('in-name' in m['basic'] or 'in-cr' in m['basic']):
        return m
    if 'OriginalState' in m and isinstance(m['OriginalState'], dict) and 'basic' in m['OriginalState']:
        os_basic = m['OriginalState']['basic']
        if isinstance(os_basic, dict) and ('in-name' in os_basic or 'in-cr' in os_basic):
            return m['OriginalState']

    basic = {
        'in-name': str(m.get('Name') or m.get('name') or 'Unnamed Monster'),
        'in-cr': str(m.get('CR') or m.get('cr') or '1'),
        'in-mr': plain_int(m.get('MR'), '') if int(plain_int(m.get('MR'), '0')) > 0 else '',
        'in-xp': str(m.get('XP') or m.get('xp') or ''),
        'in-alignment': str(m.get('Alignment') or m.get('alignment') or 'N'),
        'in-size': str(m.get('Size') or m.get('size') or 'Medium'),
        'in-type': str(m.get('Type') or m.get('type') or 'Humanoid'),
        'in-aura': str(m.get('Aura') or m.get('aura') or ''),
        'in-speed': str(m.get('Speed') or m.get('speed') or '30 ft.'),
        'in-space': str(m.get('Space') or m.get('space') or '5 ft.'),
        'in-reach': str(m.get('Reach') or m.get('reach') or '5 ft.'),
        'in-str': str(m.get('Str') or m.get('str') or '10'),
        'in-dex': str(m.get('Dex') or m.get('dex') or '10'),
        'in-con': str(m.get('Con') or m.get('con') or '10'),
        'in-int': str(m.get('Int') or m.get('int') or '10'),
        'in-wis': str(m.get('Wis') or m.get('wis') or '10'),
        'in-cha': str(m.get('Cha') or m.get('cha') or '10'),
        'in-bab': plain_int(m.get('BaseAtk') or m.get('base_atk'), '1'),
        'in-cmb-extra': '0',
        'in-cmd-extra': '0',
        # printed CMB / CMD (they were lost here: a record saved without an editor state got +0 / 10)
        'in-cmb': str(m.get('CMB') or '+0'),
        'in-cmd': str(m.get('CMD') or '10'),
        'in-init-extra': '0',
        'in-fort': str(m.get('Fort') or m.get('fort') or '+0'),
        'in-ref': str(m.get('Ref') or m.get('ref') or '+0'),
        'in-will': str(m.get('Will') or m.get('will') or '+0'),
        'in-ac-armor': '0',
        'in-ac-shield': '0',
        'in-ac-natural': '0',
        'in-ac-deflection': '0',
        'in-ac-dodge': '0',
        'in-armor-name': '',
        'in-shield-name': '',
        'in-def-abilities': str(m.get('DefensiveAbilities') or m.get('def_abilities') or ''),
        'in-dr': str(m.get('DR') or m.get('dr') or ''),
        'in-immune': str(m.get('Immune') or m.get('immune') or ''),
        'in-resist': str(m.get('Resist') or m.get('resist') or ''),
        'in-weaknesses': str(m.get('Weaknesses') or m.get('weaknesses') or ''),
        'in-sr': str(m.get('SR') or m.get('sr') or ''),
        'in-special-attacks': str(m.get('SpecialAttacks') or m.get('special_attacks') or ''),
        'in-feats': clean_tag_val(m.get('Feats') or m.get('feats') or ''),
        # printed numbers of this stat block already count these feats (server/mechanics.py)
        'in-feats-baseline': clean_tag_val(m.get('Feats') or m.get('feats') or ''),
        'in-combat-options': '',
        'in-special-attacks-live': '',
        'in-skills': str(m.get('Skills') or m.get('skills') or ''),
        'in-languages': clean_tag_val(m.get('Languages') or m.get('languages') or ''),
        'in-sq': str(m.get('SQ') or m.get('sq') or ''),
        'in-gear': str(m.get('Gear') or m.get('gear') or ''),
        'in-treasure': str(m.get('Treasure') or m.get('treasure') or ''),
        'in-description': str(m.get('Description') or ''),
        'in-ecology': str(m.get('Ecology') or '') if isinstance(m.get('Ecology'), str) else '',
        'in-tactics': str(m.get('Tactics') or ''),
        'in-hp-mods': str(m.get('HP_Mods') or ''),
        'in-save-mods': str(m.get('SaveMods') or ''),
        'in-racial-mods': str(m.get('RacialMods') or ''),
        'in-spells-notes': '',
        'in-environment': str(m.get('Environment') or m.get('environment') or ''),
        'in-organization': str(m.get('Organization') or m.get('organization') or ''),
        'in-hp': str(m.get('HP') or m.get('hp') or ''),
        'in-init': str(m.get('Init') or m.get('init') or '+0'),
        'in-ac': str(m.get('AC') or m.get('ac') or ''),
    }

    hd_str = str(m.get('HD') or m.get('hd') or '')
    hd_m = re.search(r'(\d+)d(\d+)', hd_str)
    if hd_m:
        basic['in-hd-amount'] = hd_m.group(1)
        basic['in-hd-size'] = hd_m.group(2)
    else:
        basic['in-hd-amount'] = '1'
        basic['in-hd-size'] = '8'

    subtypes = []
    for i in range(1, 7):
        st = m.get(f'subtype{i}')
        if st and str(st).strip():
            subtypes.append(str(st).strip())
    if not subtypes and 'subtypes' in m and isinstance(m['subtypes'], list):
        subtypes = [str(s).strip() for s in m['subtypes'] if s]

    ac_str = (str(m.get('AC') or m.get('ac') or m.get('in-ac') or '') + ' ' + str(m.get('AC_Mods') or '')).strip()
    arm_m = re.search(r'[+\-]?(\d+)\s+armor', ac_str, re.I)
    sh_m = re.search(r'[+\-]?(\d+)\s+shield', ac_str, re.I)
    nat_m = re.search(r'[+\-]?(\d+)\s+natural', ac_str, re.I)
    def_m = re.search(r'[+\-]?(\d+)\s+deflection', ac_str, re.I)
    dog_m = re.search(r'[+\-]?(\d+)\s+dodge', ac_str, re.I)

    ac_armor_val = int(arm_m.group(1)) if arm_m else 0
    ac_shield_val = int(sh_m.group(1)) if sh_m else 0
    ac_def_val = int(def_m.group(1)) if def_m else 0
    ac_dodge_val = int(dog_m.group(1)) if dog_m else 0

    if arm_m:
        basic['in-ac-armor'] = str(ac_armor_val)
    if sh_m:
        basic['in-ac-shield'] = str(ac_shield_val)
    if def_m:
        basic['in-ac-deflection'] = str(ac_def_val)
    if dog_m:
        basic['in-ac-dodge'] = str(ac_dodge_val)

    size_ac_map = {
        'Fine': 8, 'Diminutive': 4, 'Tiny': 2, 'Small': 1, 'Medium': 0,
        'Large': -1, 'Huge': -2, 'Gargantuan': -4, 'Colossal': -8
    }
    size_val = basic['in-size'].capitalize()
    size_mod = size_ac_map.get(size_val, 0)
    dex_val = int(basic['in-dex']) if basic['in-dex'].isdigit() else 10
    dex_mod = (dex_val - 10) // 2

    def_abs_lower = basic['in-def-abilities'].lower()
    type_lower = basic['in-type'].lower()
    is_incorp = any('incorporeal' in s.lower() for s in subtypes) or bool(re.search(r'\bincorporeal\b', def_abs_lower)) or 'incorporeal' in type_lower

    if nat_m:
        basic['in-ac-natural'] = str(int(nat_m.group(1)))
    elif is_incorp:
        basic['in-ac-natural'] = '0'
        if not def_m:
            cha_val = int(basic['in-cha']) if basic['in-cha'].isdigit() else 10
            cha_mod = (cha_val - 10) // 2
            basic['in-ac-deflection'] = str(max(1, cha_mod))
    else:
        ac_num_m = re.search(r'^(\d+)', ac_str.strip())
        ac_total = int(ac_num_m.group(1)) if ac_num_m else 10
        rem_nat = max(0, ac_total - 10 - dex_mod - size_mod - ac_armor_val - ac_shield_val - ac_def_val - ac_dodge_val)
        basic['in-ac-natural'] = str(rem_nat)

    dynamic = {
        'subtypes': subtypes,
        'senses': [],
        'skills': [],
        'slas': [],
        'abilities': [],
        'special_abilities': [],
        'melee': [{'mode': 'raw', 'rawText': str(m.get('Melee') or '')}] if m.get('Melee') else [],
        'ranged': [{'mode': 'raw', 'rawText': str(m.get('Ranged') or '')}] if m.get('Ranged') else [],
        'magic_items': [],
        'spells': []
    }
    abilities = m.get('SpecialAbilitiesList')
    if isinstance(abilities, list):
        dynamic['abilities'] = [
            {'name': str(a.get('name') or ''),
             'desc': '<br><br>'.join(html_escape(p) for p in str(a.get('desc') or '').split('\n\n'))}
            for a in abilities if isinstance(a, dict)
        ]
    if m.get('Spells'):
        basic['in-spells-notes'] = str(m.get('Spells'))
    # numbers typed in this stat block's text were written for these stats (server/mechanics.py)
    basic['in-stats-baseline'] = baseline_from(basic)
    return {'basic': basic, 'dynamic': dynamic, 'html': {}}

BASE_DATA_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'data')
RAW_ATTACK_RE = re.compile(r'([+-]\d+(?:/[+-]?\d+)*)\s*\(\s*(\d+d\d+)(?:\s*([+-])\s*(\d+))?([^)]*)\)', re.I)


def adjust_raw_attacks(text, atk_shift, dmg_shift, fx_now, fx_base, opts=frozenset(), info=None):
    # One printed attack line ("bite +6 (1d8+4), 2 claws +5 (1d6+2/19-20)") moved by the
    # attack / damage change; each attack also by its own weapon feats (now minus import).
    # opts: combat options folded in (only for the CombatOptions line); info: what the Power
    # Attack rules need (js/script.js applyPAtoRaw): bab, is_melee, base_str_mod, rows, top_bonus.
    info = info or {}
    out, prev_end = [], 0
    pos = 0
    matches = list(RAW_ATTACK_RE.finditer(text))
    count = len(matches)
    step = option_step(info.get('bab', 0))
    is_melee = info.get('is_melee', True)
    for index, m in enumerate(matches):
        name = re.sub(r'^[\s,;]*(?:(?:or|and)\b)?\s*', '', text[prev_end:m.start()], flags=re.I).strip()
        prev_end = m.end()
        now, then = weapon_bonus(fx_now, name), weapon_bonus(fx_base, name)
        opt_atk = opt_dmg = furious = 0
        printed = int(m.group(3) + m.group(4)) if m.group(3) and m.group(4) else 0
        if is_melee and 'power_attack' in opts:
            several = bool(re.match(r'^\s*(\d+)\s', name)) and int(re.match(r'^\s*(\d+)', name).group(1)) > 1
            s_mod = info.get('base_str_mod', 0)
            share = ''
            if s_mod >= 2 and is_natural(name):
                hi = (s_mod * 3) // 2
                if printed >= hi and hi > s_mod:
                    share = 'high'
                elif printed <= s_mod // 2:
                    share = 'low'
                else:
                    share = 'normal'
            try:
                secondary = is_natural(name) and info.get('top_bonus', -99) - int(m.group(1).split('/')[0]) >= 2
            except ValueError:
                secondary = False
            mult = power_attack_multiplier(name, {'lone': count == 1 and info.get('rows', 1) <= 1 and not several,
                                                  'count': 2 if several else count, 'str_share': share,
                                                  'secondary': secondary})
            opt_atk -= step
            opt_dmg += option_damage(fx_now, 'power_attack', step, mult)
            if fx_now.get('furious_focus') and index == 0 and mult == 3 and not is_natural(name):
                furious = step
        if not is_melee and 'deadly_aim' in opts:
            opt_atk -= step
            opt_dmg += option_damage(fx_now, 'deadly_aim', step, 2)
        if is_melee and 'combat_expertise' in opts:
            opt_atk -= step
        shift = atk_shift + now['attack'] - then['attack'] + opt_atk
        bonuses = []
        for i, v in enumerate(m.group(1).split('/')):
            try:
                n = int(v) + shift + (furious if i == 0 else 0)
                bonuses.append(f'{n:+d}')
            except ValueError:
                bonuses.append(v)
        dmg = printed + dmg_shift + now['damage'] - then['damage'] + opt_dmg
        dice = m.group(2)
        if now['dice'] - then['dice']:
            dice = step_dice(dice, now['dice'] - then['dice'])
        dmg_str = dice + (f'{dmg:+d}' if dmg else '')
        crit = m.group(5) or ''
        steps = now['threat'] - then['threat']
        if steps:
            cm = re.match(r'^/(\d+)[-\u2013]20', crit)
            lo = shift_threat(int(cm.group(1)) if cm else 20, steps)
            crit = threat_text(lo) + (crit[cm.end():] if cm else crit)
        if now['crit'] - then['crit']:
            crit = shift_crit_mult(crit, now['crit'] - then['crit'])
        out.append(text[pos:m.start()] + '/'.join(bonuses) + ' (' + dmg_str + crit + ')')
        pos = m.end()
    out.append(text[pos:])
    return ''.join(out)


SIZE_ATK = {'Fine': 8, 'Diminutive': 4, 'Tiny': 2, 'Small': 1, 'Medium': 0,
            'Large': -1, 'Huge': -2, 'Gargantuan': -4, 'Colossal': -8}
_WEAPONS = {'mtime': None, 'list': []}


def weapons_db():
    # data/weapons.json (window.allWeaponsDB in the editor), read again when it changes
    path = os.path.join(BASE_DATA_DIR, 'weapons.json')
    try:
        mtime = os.path.getmtime(path)
    except OSError:
        return []
    if _WEAPONS['mtime'] != mtime:
        with open(path, encoding='utf-8') as fh:
            data = json.load(fh)
        _WEAPONS.update(mtime=mtime, list=data if isinstance(data, list) else [])
    return _WEAPONS['list']


def calc_attack(atk, is_melee, ctx, opts=frozenset()):
    # A CALC attack row as the editor builds it (js/script.js processRow, CALC mode).
    # ctx: bab, size, str_mod, dex_mod, fx (feat totals), feat_names (lower case)
    count = str(atk.get('count', '') or '')
    wtype = str(atk.get('type', '') or '').strip()
    if not wtype or wtype == '-':
        return None
    is_mw = bool(atk.get('mw'))
    is_secondary = bool(atk.get('sec'))
    dice = str(atk.get('dice', '') or '').strip() if atk.get('dice') is not None else '1d4'
    try:
        str_mult = float(atk.get('mult', 1 if is_melee else 0))
    except (TypeError, ValueError):
        str_mult = float('nan')
    extra = str(atk.get('extra', '') or '').strip()
    is_natural_w = False
    crit_str = ''
    weapon = next((w for w in weapons_db() if str(w.get('name', '')).lower() == wtype.lower()), None)
    if weapon:
        is_natural_w = 'natural' in str(weapon.get('category') or '').lower()
        dice = weapon.get('damage') or weapon.get('dmg') or dice
        if weapon.get('str_mult') is not None:
            str_mult = weapon['str_mult']
        wc = weapon.get('crit')
        crit_str = f'/{wc}' if wc and wc not in ('x2', '20/x2') else ''
    fx = ctx['fx']
    bab, size = ctx['bab'], ctx['size']
    step = option_step(bab)
    pa_penalty = pa_bonus = furious = 0
    if is_melee and 'power_attack' in opts:
        mult = 3 if str_mult >= 1.5 else 1 if (str_mult <= 0.5 or is_secondary) else 2
        pa_bonus = option_damage(fx, 'power_attack', step, mult)
        pa_penalty = -step
        if fx.get('furious_focus') and str_mult >= 1.5:
            furious = step
    elif not is_melee and 'deadly_aim' in opts:
        pa_penalty = -step
        pa_bonus = option_damage(fx, 'deadly_aim', step, 2)
    if is_melee and 'combat_expertise' in opts:
        pa_penalty -= step
    feat_atk = 1 if is_mw else 0
    feat_dmg = 0
    wfx = weapon_bonus(fx, wtype)
    feat_atk += wfx['attack']
    feat_dmg += wfx['damage']
    if wfx['dice'] and dice:
        dice = step_dice(dice, wfx['dice'])
    for f in ctx['feat_names']:
        if 'weapon training' in f:
            mt = re.search(r'\+(\d+)', f)
            if mt:
                feat_atk += int(mt.group(1))
                feat_dmg += int(mt.group(1))
    enh = re.search(r'\+(\d+)', wtype)
    if enh:
        val = int(enh.group(1))
        if not is_mw or val > 1:
            feat_atk = feat_atk - (1 if is_mw else 0) + val
        feat_dmg += val
    str_mod, dex_mod = ctx['str_mod'], ctx['dex_mod']
    atk_mod = str_mod if is_melee else dex_mod
    dmg_stat = str_mod
    if is_melee:
        if fx.get('finesse') or size in ('Fine', 'Diminutive', 'Tiny'):
            wt, wcat = str((weapon or {}).get('type') or ''), str((weapon or {}).get('category') or '')
            special = (weapon or {}).get('special')
            eligible = bool(weapon) and ('Light' in wt or 'Light' in wcat or 'Natural' in wcat or
                                         (isinstance(special, str) and 'finesse' in special.lower()))
            if eligible:
                atk_mod = max(str_mod, dex_mod)
                if dex_mod > str_mod and fx.get('finesse_damage'):
                    dmg_stat = dex_mod
            elif not weapon:
                atk_mod = max(str_mod, dex_mod)
                if dex_mod > str_mod:
                    dmg_stat = dex_mod
    else:
        if weapon:
            wn = str(weapon.get('name', '')).lower()
            if 'crossbow' in wn or 'firearm' in wn:
                dmg_stat = 0
            elif 'bow' in wn:
                if 'composite' not in wn:
                    dmg_stat = min(0, str_mod)
                else:
                    cm = re.search(r'\+\s*(\d+)', wn)
                    dmg_stat = min(int(cm.group(1)) if cm else 0, str_mod)
        else:
            dmg_stat = min(0, str_mod)
    sec_pen = 0
    if is_secondary:
        if is_natural_w:
            sec_pen = -2 if fx.get('multiattack') else -5
        else:
            cat = str((weapon or {}).get('category') or '')
            special = (weapon or {}).get('special')
            light = bool(weapon) and ('Light' in cat or (isinstance(special, str) and 'finesse' in special.lower()))
            if fx.get('two_weapon'):
                sec_pen = -2 if light else -4
            else:
                sec_pen = -4 if light else -8
    size_atk = SIZE_ATK.get(size, 0)
    total = bab + atk_mod + size_atk + sec_pen + pa_penalty + feat_atk + furious
    iters = [total]
    if not is_secondary and not is_natural_w and bab > 5:
        for i in range(1, (bab - 1) // 5 + 1):
            iters.append(bab - i * 5 + atk_mod + size_atk + sec_pen + pa_penalty + feat_atk)
    atk_txt = '/'.join(f'{v:+d}' for v in iters)
    dmg_txt = ''
    if dice:
        mult_val = 0 if str_mult != str_mult else str_mult
        bonus = int((dmg_stat * mult_val) // 1) + pa_bonus + feat_dmg
        if wfx['threat']:
            cm = re.match(r'^/(\d+)-20', crit_str)
            crit_str = threat_text(shift_threat(int(cm.group(1)) if cm else 20, 1)) + (crit_str[cm.end():] if cm else crit_str)
        if wfx['crit']:
            crit_str = shift_crit_mult(crit_str, wfx['crit'])
        dmg_txt = dice + (f'{bonus:+d}' if bonus else '') + crit_str
        if extra:
            dmg_txt += ' ' + extra
    name = wtype
    try:
        if count and int(count) > 1:
            name = f'{count} {wtype}' if wtype.endswith('s') else f'{count} {wtype}s'
    except ValueError:
        pass
    return f"{name} {atk_txt}" + (f" ({dmg_txt})" if dmg_txt else '')


def format_monster_from_state(state):
    if not isinstance(state, dict) or 'basic' not in state or not isinstance(state['basic'], dict) or ('in-name' not in state['basic'] and 'in-cr' not in state['basic']):
        state = build_editor_state_from_monster(state.get('basic', state) if isinstance(state, dict) else state)

    basic = state.get('basic', {})
    dynamic = state.get('dynamic', {})
    
    def get_val(basic_key, state_key, default=''):
        if basic_key in basic:
            v = basic[basic_key]
            return v if v is not None else default
        if state_key in basic:
            v = basic[state_key]
            return v if v is not None else default
        if state_key in state:
            v = state[state_key]
            return v if v is not None else default
        return default

    name = get_val('in-name', 'Name', 'Unnamed Monster') or 'Unnamed Monster'
    cr = get_val('in-cr', 'CR', '1') or '1'
    # mythic rank ("CR 10/MR 4"); mythic feats use it as their tier
    mr_val = plain_int(get_val('in-mr', 'MR', ''), '')
    mr_val = mr_val if mr_val and int(mr_val) > 0 else ''
    mr_tier = int(mr_val) if mr_val else 0
    xp = get_val('in-xp', 'XP', '')
    alignment = get_val('in-alignment', 'Alignment', 'N') or 'N'
    size = get_val('in-size', 'Size', 'Medium') or 'Medium'
    mtype = get_val('in-type', 'Type', 'Magical Beast') or 'Magical Beast'
    
    hd_amount = basic.get('in-hd-amount') or '1'
    hd_size = basic.get('in-hd-size') or '8'
    raw_hp = get_val('in-hp', 'HP', '')
    if raw_hp:
        # Extract leading numeric HP e.g. "49 (7d12+21)" -> "49"
        m_hp = re.match(r'^(\d+)', str(raw_hp).strip())
        hp_val = m_hp.group(1) if m_hp else str(raw_hp).split('(')[0].strip()
    else:
        hp_val = ''
    
    hd_str = f"{hd_amount}d{hd_size}"
    
    fort = get_val('in-fort', 'Fort', '+0') or '+0'
    ref = get_val('in-ref', 'Ref', '+0') or '+0'
    will = get_val('in-will', 'Will', '+0') or '+0'
    
    def ability_val(basic_key, state_key):
        # an editor field that is empty or "-" means no score (undead Con, mindless Int), like the preview
        if basic_key in basic:
            v = str(basic.get(basic_key) if basic.get(basic_key) is not None else '').strip()
            return v if re.fullmatch(r'[+-]?\d+', v) else '-'
        return get_val(basic_key, state_key, '10') or '10'

    str_val = ability_val('in-str', 'Str')
    dex_val = ability_val('in-dex', 'Dex')
    con_val = ability_val('in-con', 'Con')
    int_val = ability_val('in-int', 'Int')
    wis_val = ability_val('in-wis', 'Wis')
    cha_val = ability_val('in-cha', 'Cha')
    base_size, base_str, base_dex = size, str_val, dex_val
    
    senses_list = dynamic.get('senses', [])
    senses_parts = []
    for s in senses_list:
        if isinstance(s, dict):
            n = str(s.get('name', '') or '').strip()
            d = str(s.get('dist', '') or '').strip()
            if n:
                senses_parts.append(f"{n} {d}".strip())
    if senses_parts:
        senses_str = ", ".join(senses_parts)
    else:
        senses_str = get_val('in-senses', 'Senses', '')
    
    skills_list = dynamic.get('skills', [])
    skills_parts = []
    for sk in skills_list:
        if isinstance(sk, dict):
            n = str(sk.get('name', '') or '').strip()
            m_val = sk.get('mod', '')
            if m_val is not None and m_val != '':
                m_str = str(m_val).strip()
                if not m_str.startswith('+') and not m_str.startswith('-'):
                    try:
                        int_m = int(m_str)
                        m_str = f"+{int_m}" if int_m >= 0 else str(int_m)
                    except ValueError:
                        pass
            else:
                m_str = ''
            if n:
                skills_parts.append(f"{n} {m_str}".strip())
    if skills_parts:
        skills_str = ", ".join(skills_parts)
    else:
        skills_str = get_val('in-skills', 'Skills', '')
    
    def join_attacks(parts, joins):
        # rows imported after " or " are alternative full attacks (join "or"), the rest are ", "
        return ''.join((('' if i == 0 else (' or ' if joins[i] == 'or' else ', ')) + p) for i, p in enumerate(parts))

    # Attack rows (raw printed lines and CALC rows) become text after the templates below
    # (js/script.js renderAttacks): stat block lines and the CombatOptions line.
    melee_rows = [a for a in (dynamic.get('melee') or []) if isinstance(a, dict)]
    ranged_rows = [a for a in (dynamic.get('ranged') or []) if isinstance(a, dict)]
    melee_str = get_val('in-melee', 'Melee', '')
    ranged_str = get_val('in-ranged', 'Ranged', '')
    
    abilities_list = dynamic.get('abilities', [])
    sa_parts = []
    for ab in abilities_list:
        if isinstance(ab, dict):
            aname = str(ab.get('name', '') or '').strip()
            adesc = str(ab.get('desc', '') or '').strip()
            clean_desc = re.sub('<[^<]+?>', '', adesc).strip()
            if aname:
                sa_parts.append((aname, clean_desc))
    if sa_parts:
        sa_str = "\n".join(f"{n} {d}".strip() for n, d in sa_parts)
    elif 'abilities' in dynamic:
        sa_str = ''
    else:
        sa_str = state.get('Special Abilities', '')

    slas_list = dynamic.get('slas', [])
    sla_parts = []
    cl_val = basic.get('in-sla-cl') or ''
    
    for sla in slas_list:
        if isinstance(sla, dict):
            freq = str(sla.get('freq', '') or '').strip()
            spells = sla.get('spells', '')
            if isinstance(spells, list):
                spells_str = ", ".join([s.get('name') if isinstance(s, dict) else str(s) for s in spells if s])
            else:
                spells_str = str(spells or '').strip()
            if spells_str.startswith('[object Object]'):
                spells_str = ''
            if freq or spells_str:
                sla_parts.append(f"{freq}—{spells_str}" if (freq and spells_str) else (freq or spells_str))
                
    if cl_val and not any('CL' in p for p in sla_parts[:2]):
        sla_parts.insert(0, f"({cl_val})")
        
    if sla_parts:
        sla_str = "\n".join(sla_parts)
    elif 'slas' in dynamic:
        sla_str = ''
    else:
        sla_str = state.get('SpellLikeAbilities', '')

    spells_prepared_parts = []
    spells_raw = basic.get('in-spells-data') or dynamic.get('spells')
    if spells_raw:
        try:
            spells_dict = json.loads(spells_raw) if isinstance(spells_raw, str) else spells_raw
            if isinstance(spells_dict, dict):
                for lvl in sorted(spells_dict.keys(), key=lambda x: int(x) if str(x).isdigit() else 999, reverse=True):
                    lvl_obj = spells_dict[lvl]
                    if isinstance(lvl_obj, dict) and lvl_obj.get('spells'):
                        sp_list = lvl_obj['spells']
                        sp_names = [s.get('name') if isinstance(s, dict) else str(s) for s in sp_list if s]
                        if sp_names:
                            lvl_str = "0 (at will)" if str(lvl) == "0" else f"{lvl}th"
                            spells_prepared_parts.append(f"{lvl_str}—{', '.join(sp_names)}")
        except Exception:
            pass
    if not spells_prepared_parts and basic.get('in-spells'):
        spells_prepared_parts.append(str(basic.get('in-spells')))
    spells_prepared_str = "\n".join(spells_prepared_parts) if spells_prepared_parts else state.get('SpellsPrepared', '')
    
    def safe_int(val, default=0):
        try:
            if val is None:
                return default
            s = str(val).strip()
            if not s or s == '-':
                return default
            return int(s)
        except Exception:
            return default

    # ---- Templates (data/template.json, same rules as js/mechanics.js) ----
    special_attacks = str(get_val('in-special-attacks', 'SpecialAttacks', '') or '').strip()
    dr_value = str(get_val('in-dr', 'DR', '') or '').strip()
    resist_value = str(get_val('in-resist', 'Resist', '') or '').strip()
    sr_value = str(get_val('in-sr', 'SR', '') or '').strip()
    speed_value = get_val('in-speed', 'Speed', '30 ft.') or '30 ft.'
    aura_value = clean_tag_val(get_val('in-aura', 'Aura', ''))
    sq_value = clean_tag_val(get_val('in-sq', 'SQ', ''))
    immune_value = clean_tag_val(get_val('in-immune', 'Immune', ''))
    def_abs_value = clean_tag_val(get_val('in-def-abilities', 'DefensiveAbilities', ''))
    weaknesses_value = clean_tag_val(get_val('in-weaknesses', 'Weaknesses', ''))
    feats_value = clean_tag_val(get_val('in-feats', 'Feats', ''))
    template_subtypes = []
    template_attacks = []
    # Feats added / removed since import (data/feat_effects.json): the typed saves and AC
    # components already count the feats of the baseline line.
    feat_delta = printed_delta(feats_value, basic.get('in-feats-baseline', ''), None, mr_tier)
    if feat_delta['fort']:
        fort = f"{safe_int(fort) + feat_delta['fort']:+d}"
    if feat_delta['ref']:
        ref = f"{safe_int(ref) + feat_delta['ref']:+d}"
    if feat_delta['will']:
        will = f"{safe_int(will) + feat_delta['will']:+d}"

    tpl = resolve_templates(basic.get('in-template-applied', ''), {
        'hd': hd_amount, 'size': size, 'cr': cr, 'alignment': alignment, 'type': mtype,
        'speed': speed_value,
        'abilities': {'str': str_val, 'dex': dex_val, 'con': con_val,
                      'int': int_val, 'wis': wis_val, 'cha': cha_val},
    })
    ac_natural_replaced = False
    template_nat_ac = 0
    if tpl['active']:
        cr = tpl['cr']
        xp = CR_XP.get(str(cr), xp)
        if tpl['alignment']:
            alignment = tpl['alignment']
        mtype = tpl['type'].title() if tpl['type'] else mtype
        size = tpl['size']
        abil = tpl['abilities']
        str_val, dex_val, con_val, int_val, wis_val, cha_val = [
            '-' if abil[a] is None else str(abil[a]) for a in ('str', 'dex', 'con', 'int', 'wis', 'cha')
        ]
        hd_amount = str(tpl['hd'])
        hd_size = str(tpl['hd_size'] or hd_size)
        hd_str = f"{hd_amount}d{hd_size}"
        ac_natural_replaced = tpl['replace_nat_ac']
        template_nat_ac = tpl['nat_ac']

        fort = f"{safe_int(fort) + tpl['save_delta']['fort']:+d}"
        ref = f"{safe_int(ref) + tpl['save_delta']['ref']:+d}"
        will = f"{safe_int(will) + tpl['save_delta']['will']:+d}"

        sense_parts = [s.strip() for s in str(senses_str or '').split(',') if s.strip()]
        for sense in tpl['senses']:
            key = re.split(r'\s+\d', sense)[0].strip().lower()
            if not any(p.lower().startswith(key) for p in sense_parts):
                sense_parts.append(sense)
        senses_str = ', '.join(sense_parts)

        # added after the picked attacks, as the preview does
        for attack in tpl['specialAttacks']:
            key = re.sub(r'\d+/day', '', attack.split('(')[0], flags=re.I).strip().lower()
            if key not in special_attacks.lower():
                template_attacks.append(attack)

        if tpl['resist']:
            resist_value = merge_resist(resist_value, tpl['resist'])
        dr_value = merge_tokens(dr_value, tpl['dr'])
        if tpl['sr_cr_plus']:
            sr_match = re.fullmatch(r'\+?(\d+)', sr_value)
            template_sr = int(parse_challenge_rating(cr) or 0) + tpl['sr_cr_plus']
            if not sr_match or int(sr_match.group(1)) < template_sr:
                sr_value = str(template_sr)

        if tpl['speed_extras']:
            speed_value = ', '.join([speed_value] + tpl['speed_extras'])
        aura_value = merge_tokens(aura_value, tpl['aura'])
        sq_value = merge_tokens(sq_value, tpl['sq'])
        immune_value = merge_tokens(immune_value, tpl['immune'])
        def_abs_value = merge_tokens(def_abs_value, tpl['defensive'])
        weaknesses_value = merge_tokens(weaknesses_value, tpl['weaknesses'])
        feats_value = merge_tokens(feats_value, tpl['feats'])
        template_subtypes = ([f"augmented {tpl['augmented']}"] if tpl['augmented'] else []) + tpl['subtypes']

        # HP follows the editor preview: average die + per-HD bonus (Cha for undead, else Con) + Toughness
        hd_n, die = tpl['hd'], safe_int(hd_size, 8)
        hp_stat = abil['cha'] if tpl['type'] == 'undead' else abil['con']
        per_hd = 0 if hp_stat is None else (hp_stat - 10) // 2
        toughness = max(3, hd_n) if re.search(r'\btoughness\b', feats_value, re.I) else 0
        bonus = hd_n * per_hd + toughness + safe_int(basic.get('in-hp-extra'), 0)
        hp_val = str(max(1, int(hd_n * (die / 2 + 0.5)) + bonus))
        hd_str = f"{hd_n}d{die}" + (f"{bonus:+d}" if bonus else '')

    base_natural = 0 if ac_natural_replaced else safe_int(basic.get('in-ac-natural'))
    ac_natural = base_natural + template_nat_ac + feat_delta['ac_natural']
    nat_min = tpl['nat_ac_min'] if tpl['active'] else None
    if nat_min is not None and base_natural >= nat_min:
        ac_natural = max(nat_min, ac_natural)
    nat_floor = tpl.get('nat_ac_floor') if tpl['active'] else None
    if nat_floor is not None:
        ac_natural = max(nat_floor, ac_natural)
    ac_armor = safe_int(basic.get('in-ac-armor'))
    ac_shield = safe_int(basic.get('in-ac-shield'))
    ac_deflection = safe_int(basic.get('in-ac-deflection'))
    ac_dodge = safe_int(basic.get('in-ac-dodge')) + feat_delta['ac_dodge']
    dex_mod = (safe_int(dex_val, 10) - 10) // 2
    
    size_ac_map = {
        'Fine': 8, 'Diminutive': 4, 'Tiny': 2, 'Small': 1, 'Medium': 0,
        'Large': -1, 'Huge': -2, 'Gargantuan': -4, 'Colossal': -8
    }
    size_ac = size_ac_map.get(size, 0)
    
    total_ac = 10 + dex_mod + size_ac + ac_natural + ac_armor + ac_shield + ac_deflection + ac_dodge
    touch_ac = 10 + dex_mod + size_ac + ac_deflection + ac_dodge
    ff_ac = 10 + size_ac + ac_natural + ac_armor + ac_shield + ac_deflection + (dex_mod if dex_mod < 0 else 0)

    # Fallback to existing AC values if not calculated or if raw AC was provided
    if total_ac == 10 and (state.get('AC') or basic.get('AC') or basic.get('in-ac')):
        try:
            ac_raw_cand = state.get('AC') or basic.get('AC') or basic.get('in-ac')
            ac_str = str(ac_raw_cand).split(',')[0].strip()
            lead_num = re.search(r'^(\d+)', ac_str)
            if lead_num:
                total_ac = int(lead_num.group(1))
            if state.get('AC_Touch') or basic.get('AC_Touch'):
                touch_ac = safe_int(state.get('AC_Touch') or basic.get('AC_Touch'), touch_ac)
            if state.get('AC_Flat-footed') or basic.get('AC_Flat-footed'):
                ff_ac = safe_int(state.get('AC_Flat-footed') or basic.get('AC_Flat-footed'), ff_ac)
        except Exception:
            pass

    if not hp_val and hd_amount:
        try:
            hp_val = str(int(hd_amount) * (int(hd_size) // 2 + 1))
        except Exception:
            pass

    # Numbers typed in text follow the stat changes since import (server/mechanics.py)
    final_abilities = {k: (None if str(v).strip() in ('', '-') else safe_int(v, 10)) for k, v in
                       zip(mechanics.STATS, (str_val, dex_val, con_val, int_val, wis_val, cha_val))}
    shift = Shift(basic.get('in-stats-baseline', ''),
                  {'hd': safe_int(hd_amount, 1), 'size': size, 'abilities': final_abilities,
                   'armor': get_val('in-armor-name', '', ''), 'shield': get_val('in-shield-name', '', '')},
                  feats_value, basic.get('in-feats-baseline', ''))
    if shift.active:
        special_attacks = shift.shift_special_attacks(special_attacks)
        skills_str = shift.shift_skills(skills_str)
        sla_str = shift.shift_sla(sla_str)
        if sa_parts:
            sa_str = "\n".join(f"{n} {shift.shift_dcs(d, n)}".strip() for n, d in sa_parts)

    # Special attacks added through the picker (data/umr.json, server/mechanics.py): rebuilt from
    # the final numbers (templates included), same as the editor preview.
    live_lines = mechanics.render_all(basic.get('in-special-attacks-live', ''), {
        'hd': safe_int(hd_amount, 1),
        'abilities': final_abilities,
        'size': size,
        'bab': safe_int(get_val('in-bab', 'BaseAtk', '0'), 0),
        'nat_ac': ac_natural,
        'hp': safe_int(re.match(r'\s*(\d*)', str(hp_val)).group(1), 0),
        'feats': feats_value,
    })
    special_attacks = mechanics.merge_into(special_attacks, live_lines)
    if template_attacks:
        special_attacks = '; '.join(filter(None, [special_attacks] + template_attacks))

    # Printed attack lines change only by what differs now (js/script.js applyPAtoRaw): BAB
    # since import, template Str/Dex/size, weapon feats added or removed. CALC rows are built
    # from the final numbers. Power Attack & co. never touch these lines: switched on, they
    # get the CombatOptions line ("Power Attack: greatclub +12/+7 (2d8+16)").
    def _m(v):
        return 0 if str(v).strip() in ('', '-') else (safe_int(v, 10) - 10) // 2
    base_bab = shift.base.get('bab') if shift.active and shift.base.get('bab') is not None else None
    cur_bab = safe_int(get_val('in-bab', 'BaseAtk', '0'), 0)
    bab_diff = 0 if base_bab is None else cur_bab - base_bab
    size_delta = size_ac_map.get(size, 0) - size_ac_map.get(base_size, 0)
    str_delta = _m(str_val) - _m(base_str)
    dex_delta = _m(dex_val) - _m(base_dex)
    fx_now = feat_totals(feats_value, None, mr_tier)
    fx_base = feat_totals(basic.get('in-feats-baseline', ''), None, mr_tier)
    calc_ctx = {'bab': cur_bab, 'size': size, 'str_mod': _m(str_val), 'dex_mod': _m(dex_val), 'fx': fx_now,
                'feat_names': [f.lower() for f in split_feat_names(feats_value)]}

    def attack_line(rows, is_melee, opts):
        raws = [str(a.get('rawText', '') or '').strip() for a in rows if a.get('mode') == 'raw' or 'rawText' in a]
        bonuses = [int(x.group(1).split('/')[0]) for t in raws for x in RAW_ATTACK_RE.finditer(t)
                   if re.match(r'^[+-]?\d+$', x.group(1).split('/')[0])]
        info = {'bab': cur_bab, 'is_melee': is_melee, 'base_str_mod': _m(base_str), 'rows': len(rows),
                'top_bonus': max(bonuses) if bonuses else -99}
        parts, joins = [], []
        for atk in rows:
            if atk.get('mode') == 'raw' or 'rawText' in atk:
                txt = str(atk.get('rawText', '') or '').strip()
                if not txt:
                    continue
                txt = adjust_raw_attacks(txt, bab_diff + (str_delta if is_melee else dex_delta) + size_delta,
                                         str_delta if is_melee else 0, fx_now, fx_base, opts, info)
            else:
                txt = calc_attack(atk, is_melee, calc_ctx, opts)
                if not txt:
                    continue
            parts.append(txt)
            joins.append(atk.get('join', ''))
        return join_attacks(parts, joins) if parts else ''

    if melee_rows:
        melee_str = attack_line(melee_rows, True, frozenset())
    if ranged_rows:
        ranged_str = attack_line(ranged_rows, False, frozenset())
    chosen = {o.strip() for o in str(basic.get('in-combat-options', '') or '').split(',') if o.strip()}
    active_opts = chosen & fx_now['options']
    melee_opts = frozenset(o for o in active_opts if o != 'deadly_aim')
    ranged_opts = frozenset(o for o in active_opts if o == 'deadly_aim')
    option_lines = []
    if melee_opts and melee_rows:
        line = attack_line(melee_rows, True, melee_opts)
        if line:
            option_lines.append((melee_opts, line))
    if ranged_opts and ranged_rows:
        line = attack_line(ranged_rows, False, ranged_opts)
        if line:
            option_lines.append((ranged_opts, line))

    subtypes_raw = dynamic.get('subtypes', [])
    if isinstance(subtypes_raw, list):
        st1 = subtypes_raw[0] if len(subtypes_raw) > 0 else ''
        st2 = subtypes_raw[1] if len(subtypes_raw) > 1 else ''
    elif isinstance(subtypes_raw, str):
        st1 = subtypes_raw
        st2 = ''
    else:
        st1 = ''
        st2 = ''
    for template_subtype in template_subtypes:
        existing = [s.strip().lower() for s in f'{st1},{st2}'.split(',') if s.strip()]
        if template_subtype.lower() in existing:
            continue
        if not st1:
            st1 = template_subtype
        elif not st2:
            st2 = template_subtype
        else:
            st2 = f'{st2}, {template_subtype}'

    gear_raw = get_val('in-gear', 'Gear', '')
    armor_val = get_val('in-armor-name', '', '')
    shield_val = get_val('in-shield-name', '', '')
    magic_items_val = [mi.get('name', mi) if isinstance(mi, dict) else str(mi) for mi in dynamic.get('magic_items', [])]

    all_gear_items = []
    seen_gear = set()

    if gear_raw:
        for item in [p.strip() for p in gear_raw.split(',') if p.strip()]:
            if item.lower() not in seen_gear:
                seen_gear.add(item.lower())
                all_gear_items.append(item)

    for extra in [armor_val, shield_val] + magic_items_val:
        if extra and extra.strip() and extra.strip().lower() not in seen_gear:
            seen_gear.add(extra.strip().lower())
            all_gear_items.append(extra.strip())

    gear_final = ', '.join(all_gear_items)

    # Combat maneuver feats added / removed since import (js feateffects shiftManeuverText); a
    # new creature has no baseline, so its CMB/CMD get every maneuver item
    cmb_text = shift_maneuver_text(get_val('in-cmb', 'CMB', '+0') or '+0', 'cmb', fx_now, fx_base)
    cmd_text = shift_maneuver_text(get_val('in-cmd', 'CMD', '10') or '10', 'cmd', fx_now, fx_base)
    # Switched-on combat options: "Power Attack: greatclub +12/+7 (2d8+16)"; Combat Expertise
    # adds the AC and CMD it gives (step + 2 mythic dodge)
    opt_labels = feat_spec().get('options', {})
    combat_parts = []
    for opts, line in option_lines:
        label = ', '.join((opt_labels.get(o) or {}).get('label', o) for o in sorted(opts, key=['power_attack', 'combat_expertise', 'deadly_aim'].index))
        if 'combat_expertise' in opts:
            dodge = option_step(cur_bab) + (fx_now.get('option_dodge') or 0)
            cmd_lead = re.match(r'\s*(\d+)', cmd_text)
            line += f'; AC {total_ac + dodge}, touch {touch_ac + dodge}, flat-footed {ff_ac}'
            if cmd_lead:
                line += f'; CMD {int(cmd_lead.group(1)) + dodge}'
        combat_parts.append(f'{label}: {line}')
    combat_options_text = '; '.join(combat_parts)

    rec = {
        "Name": name,
        "CR": str(cr),
        "XP": str(xp),
        "MR": mr_val,
        "Alignment": alignment,
        "Size": size,
        "Type": mtype,
        "subtype1": st1,
        "subtype2": st2,
        "Init": get_val('in-init', 'Init', '+0') or '+0',
        "Senses": senses_str,
        "Aura": aura_value,
        "AC": str(total_ac),
        "AC_Touch": str(touch_ac),
        "AC_Flat-footed": str(ff_ac),
        "HP": str(hp_val),
        "HD": hd_str,
        "Fort": fort,
        "Ref": ref,
        "Will": will,
        "Speed": speed_value,
        "Melee": melee_str,
        "Ranged": ranged_str,
        "CombatOptions": combat_options_text,
        "Space": get_val('in-space', 'Space', '5 ft.') or '5 ft.',
        "Reach": get_val('in-reach', 'Reach', '5 ft.') or '5 ft.',
        "SpecialAttacks": clean_tag_val(special_attacks),
        "DefensiveAbilities": def_abs_value,
        "Weaknesses": weaknesses_value,
        "Organization": get_val('in-organization', 'Organization', ''),
        "Str": str(str_val),
        "Dex": str(dex_val),
        "Con": str(con_val),
        "Int": str(int_val),
        "Wis": str(wis_val),
        "Cha": str(cha_val),
        "BaseAtk": signed_int(get_val('in-bab', 'BaseAtk', '0') or '0'),
        "CMB": cmb_text,
        "CMD": cmd_text,
        "Feats": feats_value,
        "Skills": skills_str,
        "Languages": clean_tag_val(get_val('in-languages', 'Languages', '')),
        "SQ": sq_value,
        "DR": dr_value,
        "Immune": immune_value,
        "Resist": clean_tag_val(resist_value),
        "SR": sr_value,
        "Environment": get_val('in-environment', 'Environment', ''),
        "Treasure": get_val('in-treasure', 'Treasure', ''),
        "Gear": gear_final,
        "Class1": get_val('Class1', 'Class1', ''),
        "Class1_Lvl": get_val('Class1_Lvl', 'Class1_Lvl', ''),
        "Visibility": str(get_val('in-visibility', 'Visibility', 'public')).lower() if str(get_val('in-visibility', 'Visibility', 'public')).lower() in ('public', 'private') else 'public',
        "AuthorId": get_val('AuthorId', 'AuthorId', '') or get_val('author_id', 'author_id', ''),
        "AuthorName": get_val('AuthorName', 'AuthorName', '') or get_val('author_name', 'author_name', '') or get_val('in-author', 'in-author', ''),
        "IsFavorite": state.get('IsFavorite', False) if not isinstance(state.get('IsFavorite'), str) else state.get('IsFavorite').lower() == 'true',
        "IsUserCustom": True,
        "CharacterFlag": "1" if (basic.get('stat_type') == 'npc' or str(state.get('CharacterFlag', '')) == '1') else "0",
        "SpellLikeAbilities": sla_str,
        "SpellsPrepared": spells_prepared_str,
        "SpellsNotes": str(get_val('in-spells-notes', 'SpellsNotes', '') or ''),
        "Description": str(get_val('in-description', 'Description', '') or ''),
        "Ecology": str(get_val('in-ecology', 'Ecology', '') or '') if not isinstance(get_val('in-ecology', 'Ecology', ''), list) else '',
        "Tactics": str(get_val('in-tactics', 'Tactics', '') or ''),
        "HP_Mods": str(get_val('in-hp-mods', 'HP_Mods', '') or ''),
        "SaveMods": str(get_val('in-save-mods', 'SaveMods', '') or ''),
        "RacialMods": str(get_val('in-racial-mods', 'RacialMods', '') or ''),
        "Special Abilities": sa_str,
        "OriginalState": state,
        "_m_name": name.lower(),
        "_m_cr": str(cr).lower(),
        "_m_type": mtype.lower(),
        "_m_size": size.lower(),
        "_m_align": alignment.lower(),
        "_m_env": get_val('in-environment', 'Environment', '').lower(),
        "_m_source": "custom",
        "_m_search_text": f"{name.lower()} {st1.lower()} {st2.lower()} custom".strip()
    }
    m_id = state.get('id') or state.get('Id') or state.get('_id') or (basic.get('id') if isinstance(basic, dict) else None)
    if m_id:
        rec['id'] = str(m_id)
        if isinstance(rec.get('OriginalState'), dict):
            rec['OriginalState']['id'] = str(m_id)
    if mr_val:
        rec['Mythic'] = '1'
    else:
        rec.pop('MR', None)
    if not combat_options_text:
        rec.pop('CombatOptions', None)
    return order_monster(rec)
