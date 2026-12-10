"""Static file serving for PathMonsterDB: what may be served, and how to send it fast.

* Only the public web folders are reachable (html, css, js, assets, and the
  reference JSON in data/). Account data (users, sessions), per-user data
  (favorites, folders) and the raw custom-monster file (it holds private
  monsters) are never served; nor are server code, docs or dot-folders.
* Every file gets an ETag from its mtime + size. The browser keeps its copy and
  revalidates; an unchanged file costs a "304 Not Modified" with no body.
* Text files are gzip-compressed once per file version and kept in memory.
"""
import email.utils
import gzip
import os
import posixpath
import threading
from collections import OrderedDict
from urllib.parse import unquote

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
    """Map a URL path to (fs_path, rel_path) or None when it must not be served."""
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
    """Compressed bytes of this exact file version, built once and cached."""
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
