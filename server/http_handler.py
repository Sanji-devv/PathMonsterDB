import email.utils
import gzip
import http.server
import json
import os
import posixpath
import shutil
import threading
from collections import OrderedDict
from urllib.parse import unquote
import urllib.request
from urllib.parse import urlparse, parse_qs
from server.data_manager import (
    BASE_DIR,
    search_monsters,
    search_spells,
    get_scrape_status,
    save_monster_from_json,
    delete_monster,
    toggle_favorite,
    export_monsters_dataset,
    import_monsters_from_json,
    get_user_folders,
    create_or_update_folder,
    delete_folder,
    add_monster_to_folder,
    remove_monster_from_folder,
    get_folder_monsters
)
from server.auth import (
    register_user,
    login_user,
    logout_user,
    get_user_by_token,
    get_authenticated_user_from_headers,
    get_token_from_headers,
    update_account
)


# ---- Static files: what may be served, and how to send it fast ----
# Static file serving for PathMonsterDB: what may be served, and how to send it fast.
#
# * Only the public web folders are reachable (html, css, js, assets, and the
#   reference JSON in data/). Account data (users, sessions), per-user data
#   (favorites, folders) and the raw custom-monster file (it holds private
#   monsters) are never served; nor are server code, docs or dot-folders.
# * Every file gets an ETag from its mtime + size. The browser keeps its copy and
#   revalidates; an unchanged file costs a "304 Not Modified" with no body.
# * Text files are gzip-compressed once per file version and kept in memory.
STATIC_ROOTS = {'html', 'css', 'js', 'assets', 'data'}
PRIVATE_DATA_FILES = {
    'users.json', 'sessions.json', 'favorites.json', 'folders.json', 'custom_monsters.json',
}
COMPRESSIBLE_PREFIXES = ('text/', 'application/javascript', 'application/json', 'image/svg+xml')
GZIP_MIN_BYTES = 1024
GZIP_MAX_SOURCE_BYTES = 48 * 1024 * 1024
GZIP_CACHE_MAX_BYTES = 128 * 1024 * 1024

# Vendored libraries and images never change in place: the browser may reuse
# them for a day without asking. Everything else is revalidated on every use
# (cheap: an unchanged file is a 304), so edits show up on the next reload.
LONG_CACHE_PREFIXES = ('js/vendor/', 'assets/')
LONG_CACHE = 'public, max-age=86400'
REVALIDATE = 'no-cache'

_gz_cache = OrderedDict()
_gz_bytes = 0
_gz_lock = threading.Lock()


def resolve(base_dir, url_path):
    # Map a URL path to (fs_path, rel_path) or None when it must not be served.
    path = unquote(url_path.split('?', 1)[0].split('#', 1)[0])
    if '\x00' in path or '\\' in path:
        return None
    norm = posixpath.normpath('/' + path.lstrip('/'))
    parts = [p for p in norm.split('/') if p]
    if not parts or parts[0] not in STATIC_ROOTS:
        return None
    if any(p.startswith('.') or p == '..' for p in parts):
        return None
    if parts[0] == 'data':
        if len(parts) != 2 or not parts[1].lower().endswith('.json') or parts[1].lower() in PRIVATE_DATA_FILES:
            return None
    fs_path = os.path.join(base_dir, *parts)
    if os.path.isdir(fs_path):
        fs_path = os.path.join(fs_path, 'index.html')
        parts = parts + ['index.html']
    real_base = os.path.realpath(base_dir)
    real = os.path.realpath(fs_path)
    if os.path.commonpath([real_base, real]) != real_base or not os.path.isfile(real):
        return None
    return real, '/'.join(parts)


def cache_policy(rel_path):
    return LONG_CACHE if rel_path.startswith(LONG_CACHE_PREFIXES) else REVALIDATE


def etag_for(st):
    return f'"{st.st_mtime_ns:x}-{st.st_size:x}"'


def etag_matches(if_none_match, etag):
    if not if_none_match:
        return False
    if if_none_match.strip() == '*':
        return True
    bare = etag.strip('"')
    for tok in if_none_match.split(','):
        tok = tok.strip()
        if tok.startswith('W/'):
            tok = tok[2:]
        if tok.strip('"') == bare:
            return True
    return False


def last_modified(st):
    return email.utils.formatdate(st.st_mtime, usegmt=True)


def is_compressible(content_type):
    return content_type.startswith(COMPRESSIBLE_PREFIXES)


def accepts_gzip(accept_encoding):
    if not accept_encoding:
        return False
    for part in accept_encoding.lower().split(','):
        bits = [b.strip() for b in part.split(';')]
        if bits[0] in ('gzip', '*'):
            q = 1.0
            for b in bits[1:]:
                if b.startswith('q='):
                    try:
                        q = float(b[2:])
                    except ValueError:
                        q = 0.0
            if q > 0:
                return True
    return False


def gzip_bytes(data, level=6):
    return gzip.compress(data, compresslevel=level, mtime=0)


def gzipped_file(fs_path, st):
    # Compressed bytes of this exact file version, built once and cached.
    global _gz_bytes
    key = (fs_path, st.st_mtime_ns, st.st_size)
    with _gz_lock:
        hit = _gz_cache.get(key)
        if hit is not None:
            _gz_cache.move_to_end(key)
            return hit
    with open(fs_path, 'rb') as f:
        raw = f.read()
    data = gzip_bytes(raw)
    with _gz_lock:
        # drop older versions of the same file, then the least recently used
        for old in [k for k in _gz_cache if k[0] == fs_path and k != key]:
            _gz_bytes -= len(_gz_cache.pop(old))
        if key not in _gz_cache:
            _gz_cache[key] = data
            _gz_bytes += len(data)
        while _gz_bytes > GZIP_CACHE_MAX_BYTES and len(_gz_cache) > 1:
            _, dropped = _gz_cache.popitem(last=False)
            _gz_bytes -= len(dropped)
    return data



class PathMonsterDBRequestHandler(http.server.SimpleHTTPRequestHandler):
    # HTTP/1.1 keeps the browser's connections open between requests (a page
    # load is ~30 requests). Every response therefore carries Content-Length,
    # and requests with a body (POST/DELETE) close their connection afterwards
    # so an unread body can never be mistaken for the next request.
    protocol_version = "HTTP/1.1"
    disable_nagle_algorithm = True
    timeout = 30  # idle keep-alive connections are released after 30 s

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=BASE_DIR, **kwargs)
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        '.js': 'application/javascript',
        '.mjs': 'application/javascript',
        '.css': 'text/css',
        '.json': 'application/json',
        '.svg': 'image/svg+xml',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.webp': 'image/webp',
        '.html': 'text/html; charset=utf-8',
    }

    def address_string(self):
        # Avoid slow reverse DNS lookup on Windows
        return str(self.client_address[0])

    def parse_request(self):
        # one handler instance serves several requests on a kept-alive connection
        self._cache_control = None
        return super().parse_request()

    def end_headers(self):
        # API answers are never cached (they depend on the signed-in user and on
        # live data); static files set their own policy (ETag revalidation).
        policy = getattr(self, '_cache_control', None)
        if policy:
            self.send_header('Cache-Control', policy)
        else:
            self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
            self.send_header('Pragma', 'no-cache')
            self.send_header('Expires', '0')
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type, Authorization')
        if self.close_connection and self.request_version == 'HTTP/1.1':
            self.send_header('Connection', 'close')
        super().end_headers()

    def _send_bytes(self, body, status_code=200, content_type='application/json; charset=utf-8', headers=None):
        # Send a complete response; text bodies over 1 KB are gzipped when the client accepts it.
        if isinstance(body, str):
            body = body.encode('utf-8')
        body = body or b''
        compressed = False
        if (len(body) >= GZIP_MIN_BYTES and is_compressible(content_type)
                and accepts_gzip(self.headers.get('Accept-Encoding', ''))):
            body = gzip_bytes(body, level=5)
            compressed = True
        self.send_response(status_code)
        self.send_header('Content-Type', content_type)
        if compressed:
            self.send_header('Content-Encoding', 'gzip')
        if is_compressible(content_type):
            self.send_header('Vary', 'Accept-Encoding')
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(body)
        self.wfile.flush()

    def _send_not_found(self):
        self._send_bytes(b'404 Not Found', 404, 'text/plain; charset=utf-8')

    def _serve_static(self, url_path):
        target = resolve(BASE_DIR, url_path)
        if not target:
            self._send_not_found()
            return
        fs_path, rel_path = target
        try:
            st = os.stat(fs_path)
        except OSError:
            self._send_not_found()
            return
        etag = etag_for(st)
        self._cache_control = cache_policy(rel_path)
        ctype = self.guess_type(fs_path)
        compressible = is_compressible(ctype)
        common = {'ETag': etag, 'Last-Modified': last_modified(st)}
        if compressible:
            common['Vary'] = 'Accept-Encoding'

        if etag_matches(self.headers.get('If-None-Match'), etag):
            self.send_response(304)
            for k, v in common.items():
                self.send_header(k, v)
            self.end_headers()
            return

        use_gzip = (compressible and GZIP_MIN_BYTES <= st.st_size <= GZIP_MAX_SOURCE_BYTES
                    and accepts_gzip(self.headers.get('Accept-Encoding', '')))
        if use_gzip:
            data = gzipped_file(fs_path, st)
            self.send_response(200)
            self.send_header('Content-Type', ctype)
            self.send_header('Content-Encoding', 'gzip')
            for k, v in common.items():
                self.send_header(k, v)
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            if self.command != 'HEAD':
                self.wfile.write(data)
            return

        with open(fs_path, 'rb') as f:
            self.send_response(200)
            self.send_header('Content-Type', ctype)
            for k, v in common.items():
                self.send_header(k, v)
            self.send_header('Content-Length', str(st.st_size))
            self.end_headers()
            if self.command != 'HEAD':
                shutil.copyfileobj(f, self.wfile)

    def do_HEAD(self):
        try:
            self._serve_static(urlparse(self.path).path)
        except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError):
            self.close_connection = True

    def do_OPTIONS(self):
        self.send_response(200)
        self.send_header('Content-Length', '0')
        self.end_headers()

    def _send_redirect(self, location, status_code=302):
        self.send_response(status_code)
        self.send_header('Location', location)
        self.send_header('Content-Length', '0')
        self.end_headers()

    def _send_json(self, data, status_code=200):
        if isinstance(data, (dict, list)):
            body = json.dumps(data, ensure_ascii=False).encode('utf-8')
        elif isinstance(data, str):
            body = data.encode('utf-8')
        else:
            body = data
        self._send_bytes(body, status_code)

    def do_GET(self):
        try:
            parsed_url = urlparse(self.path)
            if parsed_url.path in ('', '/'):
                cookie_header = self.headers.get('Cookie', '')
                last_page = '/html/index.html'
                if 'pathgm_last_page=' in cookie_header:
                    for c in cookie_header.split(';'):
                        parts = c.strip().split('=')
                        if len(parts) == 2 and parts[0] == 'pathgm_last_page':
                            val = parts[1].strip()
                            if val in ('/html/index.html', '/html/database.html', 'index.html', 'database.html'):
                                last_page = val if val.startswith('/html/') else f'/html/{val}'
                                break
                self._send_redirect(last_page)
                return
            elif parsed_url.path == '/index.html':
                self._send_redirect('/html/index.html')
                return
            elif parsed_url.path == '/database.html':
                self._send_redirect('/html/database.html')
                return
            elif parsed_url.path in ('/style.css', '/themes.css', '/css/themes.css', '/css/shell.css'):
                # themes.css and shell.css are sections of css/style.css now
                self._send_redirect('/css/style.css')
                return
            elif parsed_url.path.startswith('/html/data/'):
                self._send_redirect(parsed_url.path.replace('/html/data/', '/data/'))
                return
            elif parsed_url.path in ('/script.js', '/database.js'):
                self._send_redirect(f'/js{parsed_url.path}')
                return
            elif parsed_url.path == '/api/search':
                self._handle_search(parsed_url.query)
            elif parsed_url.path == '/api/spells':
                self._handle_spells(parsed_url.query)
            elif parsed_url.path == '/api/proxy':
                self._handle_proxy(parsed_url.query)
            elif parsed_url.path == '/api/scrape_status':
                self._handle_scrape_status()
            elif parsed_url.path == '/api/auth/me':
                self._handle_auth_me()
            elif parsed_url.path in ('/api/database/export', '/api/export/database', '/api/export'):
                self._handle_database_export(parsed_url.query)
            elif parsed_url.path == '/api/folders':
                self._handle_get_folders()
            elif parsed_url.path.startswith('/api/folders/') and parsed_url.path.endswith('/monsters'):
                self._handle_get_folder_monsters(parsed_url.path)
            else:
                self._serve_static(parsed_url.path)
        except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError):
            self.close_connection = True

    def _handle_scrape_status(self):
        self._send_bytes(get_scrape_status())

    def _handle_auth_me(self):
        user = get_authenticated_user_from_headers(self.headers)
        if user:
            self._send_json({"status": "ok", "user": user}, 200)
        else:
            self._send_json({"status": "error", "message": "Unauthorized"}, 401)

    def _handle_proxy(self, query):
        qs = parse_qs(query)
        target_url = qs.get('url', [''])[0]
        if not target_url:
            self._send_bytes(b'', 400, 'text/plain; charset=utf-8')
            return
            
        try:
            req = urllib.request.Request(target_url, headers={'User-Agent': 'Mozilla/5.0'})
            with urllib.request.urlopen(req, timeout=10) as response:
                html = response.read().decode('utf-8', errors='ignore')
            self._send_bytes(html.encode('utf-8'), 200, 'text/html; charset=utf-8')
        except Exception as e:
            self._send_bytes(str(e).encode('utf-8'), 500, 'text/plain; charset=utf-8')

    def do_POST(self):
        self.close_connection = True
        try:
            parsed_url = urlparse(self.path)
            if parsed_url.path == '/api/auth/register':
                self._handle_auth_register()
            elif parsed_url.path == '/api/auth/login':
                self._handle_auth_login()
            elif parsed_url.path == '/api/auth/logout':
                self._handle_auth_logout()
            elif parsed_url.path == '/api/auth/account':
                self._handle_auth_account()
            elif parsed_url.path.startswith('/api/favorite/'):
                user = get_authenticated_user_from_headers(self.headers)
                length = int(self.headers.get('Content-Length', 0))
                if length > 0:
                    self.rfile.read(length)
                idx_str = parsed_url.path.rstrip('/').split('/')[-1]
                try:
                    idx = int(idx_str)
                    body, status_code = toggle_favorite(idx, user=user)
                except ValueError:
                    body, status_code = toggle_favorite(idx_str, user=user)
                self._send_bytes(body, status_code)
            elif parsed_url.path == '/api/save':
                self._handle_save()
            elif parsed_url.path in ('/api/database/import', '/api/import'):
                self._handle_database_import()
            elif parsed_url.path == '/api/folders':
                self._handle_save_folder()
            elif parsed_url.path == '/api/folders/add':
                self._handle_add_to_folder()
            elif parsed_url.path == '/api/folders/remove':
                self._handle_remove_from_folder()
            else:
                self.send_error(404)
        except ValueError:
            self.send_error(400, "Invalid index")
        except Exception as e:
            import traceback
            traceback.print_exc()
            self.send_error(500, str(e))

    def _handle_auth_register(self):
        length = int(self.headers.get('Content-Length', 0))
        raw = self.rfile.read(length).decode('utf-8') if length > 0 else "{}"
        try:
            data = json.loads(raw)
        except Exception:
            self._send_json({"status": "error", "message": "Invalid JSON"}, 400)
            return
        res, status_code = register_user(data)
        self._send_json(res, status_code)

    def _handle_auth_login(self):
        length = int(self.headers.get('Content-Length', 0))
        raw = self.rfile.read(length).decode('utf-8') if length > 0 else "{}"
        try:
            data = json.loads(raw)
        except Exception:
            self._send_json({"status": "error", "message": "Invalid JSON"}, 400)
            return
        res, status_code = login_user(data)
        self._send_json(res, status_code)

    def _handle_auth_account(self):
        length = int(self.headers.get('Content-Length', 0))
        raw = self.rfile.read(length).decode('utf-8') if length > 0 else "{}"
        user = get_authenticated_user_from_headers(self.headers)
        if not user:
            self._send_json({"status": "error", "message": "Unauthorized"}, 401)
            return
        try:
            data = json.loads(raw)
            if not isinstance(data, dict):
                raise ValueError
        except Exception:
            self._send_json({"status": "error", "message": "Invalid JSON"}, 400)
            return
        res, status_code = update_account(user, data, get_token_from_headers(self.headers))
        self._send_json(res, status_code)

    def _handle_auth_logout(self):
        auth_header = self.headers.get('Authorization', '')
        token = auth_header[7:].strip() if auth_header.startswith('Bearer ') else ''
        if not token:
            length = int(self.headers.get('Content-Length', 0))
            if length > 0:
                raw = self.rfile.read(length).decode('utf-8')
                try:
                    data = json.loads(raw)
                    token = data.get('token', '')
                except Exception:
                    pass
        res, status_code = logout_user(token)
        self._send_json(res, status_code)

    def do_DELETE(self):
        self.close_connection = True
        try:
            user = get_authenticated_user_from_headers(self.headers)
            length = int(self.headers.get('Content-Length', 0))
            if length > 0:
                self.rfile.read(length)
            parsed_url = urlparse(self.path)
            if parsed_url.path.startswith('/api/delete/'):
                target_str = parsed_url.path.rstrip('/').split('/')[-1]
                try:
                    target_arg = int(target_str)
                except ValueError:
                    target_arg = target_str
                body, status_code = delete_monster(target_arg, user=user)
                self._send_bytes(body, status_code)
            elif parsed_url.path.startswith('/api/folders/'):
                self._handle_delete_folder(parsed_url.path)
            else:
                self.send_error(404)
        except Exception as e:
            self.send_error(500, str(e))

    def _handle_search(self, query_string):
        user = get_authenticated_user_from_headers(self.headers)
        self._send_bytes(search_monsters(query_string, user=user))

    def _handle_save(self):
        try:
            user = get_authenticated_user_from_headers(self.headers)
            length = int(self.headers.get('Content-Length', 0))
            raw = self.rfile.read(length)
            body = save_monster_from_json(raw, user=user)
            self._send_bytes(body)
        except Exception as e:
            print("Error saving monster:", e)
            self.send_error(500, str(e))

    def _handle_spells(self, query_string):
        try:
            body, status_code = search_spells(query_string)
            if status_code != 200:
                self.send_error(status_code, "Spells data not found")
                return
            self._send_bytes(body)
        except Exception as e:
            print(f"Error handling spell search: {e}")
            self._send_json({"status": "error", "message": str(e)}, 500)
    def _handle_database_export(self, query_string):
        try:
            user = get_authenticated_user_from_headers(self.headers)
            qs = parse_qs(query_string)
            scope = qs.get('scope', ['all'])[0]
            body = export_monsters_dataset(scope=scope, user=user, query_string=query_string)
            self._send_bytes(body, headers={'Content-Disposition': f'attachment; filename="pathmonsterdb_{scope}_monsters.json"'})
        except Exception as e:
            print(f"Error handling database export: {e}")
            self.send_error(500, str(e))

    def _handle_database_import(self):
        try:
            user = get_authenticated_user_from_headers(self.headers)
            length = int(self.headers.get('Content-Length', 0))
            raw = self.rfile.read(length)
            body, status_code = import_monsters_from_json(raw, user=user)
            self._send_bytes(body, status_code)
        except Exception as e:
            print(f"Error handling database import: {e}")
            self.send_error(500, str(e))

    def _handle_get_folders(self):
        try:
            user = get_authenticated_user_from_headers(self.headers)
            folders = get_user_folders(user)
            from server import data_manager
            data_manager.check_and_reload_if_modified()
            user_id = str(user.get('id', '')) if user else ''
            user_name = str(user.get('username', '')).lower() if user else ''
            custom_count = 0
            for m in data_manager.GLOBAL_MONSTERS:
                if m.get('IsUserCustom', False):
                    m_vis = str(m.get('Visibility', 'public')).lower()
                    m_auth_id = str(m.get('AuthorId', ''))
                    m_auth_name = str(m.get('AuthorName', '')).lower()
                    if user_id:
                        is_own = bool(m_auth_id == user_id or (not m_auth_id and m_auth_name == user_name))
                    else:
                        is_own = bool(not m_auth_id and (not m_auth_name or m_auth_name in ('anon', 'anonymous')))
                    if m_vis == 'private' and not is_own:
                        continue
                    custom_count += 1
            self._send_json({"status": "ok", "folders": folders, "total_custom": custom_count}, 200)
        except Exception as e:
            self._send_json({"status": "error", "message": str(e)}, 500)

    def _handle_get_folder_monsters(self, path):
        try:
            user = get_authenticated_user_from_headers(self.headers)
            parts = path.strip('/').split('/')
            if len(parts) >= 3:
                import urllib.parse
                folder_id = urllib.parse.unquote(parts[2])
                if folder_id in ('all', 'custom', 'all_custom'):
                    from server.data_manager import export_monsters_dataset
                    data = json.loads(export_monsters_dataset(scope='custom', user=user))
                    monsters = data.get('data', [])
                else:
                    monsters = get_folder_monsters(folder_id, user)
                self._send_json({"status": "ok", "monsters": monsters}, 200)
            else:
                self._send_json({"status": "error", "message": "Invalid folder path"}, 400)
        except Exception as e:
            self._send_json({"status": "error", "message": str(e)}, 500)

    def _handle_save_folder(self):
        try:
            user = get_authenticated_user_from_headers(self.headers)
            length = int(self.headers.get('Content-Length', 0))
            raw = self.rfile.read(length).decode('utf-8') if length > 0 else "{}"
            data = json.loads(raw)
            folder = create_or_update_folder(data, user)
            self._send_json({"status": "ok", "folder": folder}, 200)
        except json.JSONDecodeError:
            self._send_json({"status": "error", "message": "Invalid JSON"}, 400)
        except Exception as e:
            self._send_json({"status": "error", "message": str(e)}, 500)

    def _handle_add_to_folder(self):
        try:
            user = get_authenticated_user_from_headers(self.headers)
            length = int(self.headers.get('Content-Length', 0))
            raw = self.rfile.read(length).decode('utf-8') if length > 0 else "{}"
            data = json.loads(raw)
            folder_id = data.get('folder_id')
            monster_key = data.get('monster_key')
            if not folder_id or not monster_key:
                self._send_json({"status": "error", "message": "folder_id and monster_key are required"}, 400)
                return
            folder = add_monster_to_folder(folder_id, monster_key, user)
            if folder:
                self._send_json({"status": "ok", "folder": folder}, 200)
            else:
                self._send_json({"status": "error", "message": "Folder not found"}, 404)
        except Exception as e:
            self._send_json({"status": "error", "message": str(e)}, 500)

    def _handle_remove_from_folder(self):
        try:
            user = get_authenticated_user_from_headers(self.headers)
            length = int(self.headers.get('Content-Length', 0))
            raw = self.rfile.read(length).decode('utf-8') if length > 0 else "{}"
            data = json.loads(raw)
            folder_id = data.get('folder_id')
            monster_key = data.get('monster_key')
            if not folder_id or not monster_key:
                self._send_json({"status": "error", "message": "folder_id and monster_key are required"}, 400)
                return
            folder = remove_monster_from_folder(folder_id, monster_key, user)
            if folder:
                self._send_json({"status": "ok", "folder": folder}, 200)
            else:
                self._send_json({"status": "error", "message": "Folder not found"}, 404)
        except Exception as e:
            self._send_json({"status": "error", "message": str(e)}, 500)

    def _handle_delete_folder(self, path):
        try:
            user = get_authenticated_user_from_headers(self.headers)
            import urllib.parse
            folder_id = urllib.parse.unquote(path.rstrip('/').split('/')[-1])
            success = delete_folder(folder_id, user)
            if success:
                self._send_json({"status": "ok"}, 200)
            else:
                self._send_json({"status": "error", "message": "Folder not found"}, 404)
        except Exception as e:
            self._send_json({"status": "error", "message": str(e)}, 500)

    def log_request(self, code='-', size='-'):
        pass

    def log_message(self, format, *args):
        pass

# Backward compatibility alias
PATHGMRequestHandler = PathMonsterDBRequestHandler
