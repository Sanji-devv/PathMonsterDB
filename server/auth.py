"""
PathMonsterDB account system.

Accounts need only a username and a password. An e-mail address is optional:
it is never verified (no mail is sent) and only serves as an alternative login
name. Records in data/users.json therefore look like

    {"username": "...", "password": "<salt>$<pbkdf2_sha256_hex>"}
    {"username": "...", "password": "<salt>$<pbkdf2_sha256_hex>", "email": "..."}
"""

import os
import json
import secrets
import re
import time
import hashlib
import hmac
import threading

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(BASE_DIR, 'data')
USERS_FILE = os.path.join(DATA_DIR, 'users.json')
SESSIONS_FILE = os.path.join(DATA_DIR, 'sessions.json')

# In-memory caches for fast concurrent access
USERS_CACHE = None
SESSIONS_CACHE = None

# Serialises read-modify-write cycles on users.json / sessions.json
_LOCK = threading.RLock()

SESSION_DURATION_SECONDS = 30 * 24 * 60 * 60  # 30 days

USERNAME_MIN = 3
USERNAME_MAX = 30
PASSWORD_MIN = 6
PASSWORD_MAX = 128
EMAIL_MAX = 254

PBKDF2_ITERATIONS = 100_000
_HASH_RE = re.compile(r'^[0-9a-f]{32}\$[0-9a-f]{64}$')
_USERNAME_RE = re.compile(r'^[A-Za-z0-9_\- .]+$')
_EMAIL_RE = re.compile(r'^[^@\s]+@[^@\s]+\.[^@\s]+$')


# ==========================================
# Password hashing
# ==========================================

def hash_password(password: str, salt: str = None) -> str:
    salt = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac('sha256', password.encode('utf-8'), salt.encode('utf-8'), PBKDF2_ITERATIONS)
    return f"{salt}${digest.hex()}"


def is_password_hash(value: str) -> bool:
    return bool(_HASH_RE.match(str(value or '')))


def verify_password(password: str, stored: str) -> bool:
    stored = str(stored or '')
    if is_password_hash(stored):
        salt = stored.split('$', 1)[0]
        return hmac.compare_digest(hash_password(password, salt), stored)
    # Legacy plain-text record (migrated on next load)
    return bool(stored) and hmac.compare_digest(stored.encode('utf-8'), str(password).encode('utf-8'))


# ==========================================
# Storage
# ==========================================

def _atomic_write_json(path: str, data) -> None:
    temp_file = path + '.tmp'
    with open(temp_file, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(temp_file, path)


def _ensure_data_files():
    if not os.path.exists(DATA_DIR):
        os.makedirs(DATA_DIR, exist_ok=True)
    if not os.path.exists(USERS_FILE):
        try:
            _atomic_write_json(USERS_FILE, [])
        except Exception as e:
            print(f"Error initializing users.json: {e}")
    if not os.path.exists(SESSIONS_FILE):
        try:
            _atomic_write_json(SESSIONS_FILE, {})
        except Exception as e:
            print(f"Error initializing sessions.json: {e}")


def _clean_user(u) -> dict:
    """Normalise one record to the allowed schema (username, password, optional email)."""
    if not isinstance(u, dict):
        return None
    username = str(u.get("username") or u.get("name") or "").strip()
    if not username:
        return None
    rec = {
        "username": username,
        "password": str(u.get("password") or u.get("password_hash") or ""),
    }
    email = normalize_email(u.get("email"))
    if email:
        rec["email"] = email
    return rec


def _load_users():
    global USERS_CACHE
    with _LOCK:
        _ensure_data_files()
        try:
            with open(USERS_FILE, 'r', encoding='utf-8') as f:
                raw_data = json.load(f)
            if isinstance(raw_data, dict):
                raw_data = [{"username": k, "password": v} for k, v in raw_data.items()]
            if not isinstance(raw_data, list):
                raw_data = []
        except Exception as e:
            print(f"Error loading users.json: {e}")
            raw_data = []

        users = [c for c in (_clean_user(u) for u in raw_data) if c]

        # One-time migration of legacy plain-text passwords to PBKDF2 hashes
        migrated = False
        for u in users:
            if u["password"] and not is_password_hash(u["password"]):
                u["password"] = hash_password(u["password"])
                migrated = True

        USERS_CACHE = users
        if migrated:
            _save_users()
        return USERS_CACHE


def _save_users():
    if USERS_CACHE is None:
        return
    try:
        clean_users = [c for c in (_clean_user(u) for u in USERS_CACHE) if c]
        _atomic_write_json(USERS_FILE, clean_users)
    except Exception as e:
        print(f"Error saving users.json: {e}")


def _load_sessions():
    global SESSIONS_CACHE
    with _LOCK:
        _ensure_data_files()
        try:
            with open(SESSIONS_FILE, 'r', encoding='utf-8') as f:
                SESSIONS_CACHE = json.load(f)
            if not isinstance(SESSIONS_CACHE, dict):
                SESSIONS_CACHE = {}
        except Exception as e:
            print(f"Error loading sessions.json: {e}")
            SESSIONS_CACHE = {}
        return SESSIONS_CACHE


def _save_sessions():
    if SESSIONS_CACHE is None:
        return
    try:
        _atomic_write_json(SESSIONS_FILE, SESSIONS_CACHE)
    except Exception as e:
        print(f"Error saving sessions.json: {e}")


# ==========================================
# Validation & lookup
# ==========================================

def validate_username(username: str) -> bool:
    if not username or not isinstance(username, str):
        return False
    username = username.strip()
    if len(username) < USERNAME_MIN or len(username) > USERNAME_MAX:
        return False
    # Letters, digits, underscores, hyphens, dots and spaces (never '@',
    # so a login name containing '@' is always an e-mail address)
    return bool(_USERNAME_RE.match(username))


def normalize_email(email) -> str:
    return str(email or '').strip().lower()


def validate_email(email: str) -> bool:
    return bool(email) and len(email) <= EMAIL_MAX and bool(_EMAIL_RE.match(email))


def _find_user_by_username(users, username: str):
    key = str(username or '').strip().lower()
    for u in users:
        if u["username"].lower() == key:
            return u
    return None


def _find_user_by_email(users, email: str):
    key = normalize_email(email)
    if not key:
        return None
    for u in users:
        if u.get("email", "") == key:
            return u
    return None


def _public_user(u: dict) -> dict:
    return {
        "id": u["username"],
        "username": u["username"],
        "email": u.get("email", ""),
    }


# ==========================================
# Sessions
# ==========================================

def create_session(user: dict) -> str:
    with _LOCK:
        sessions = _load_sessions()
        token = secrets.token_hex(32)
        now = int(time.time())
        username = str(user.get("username") or "").strip()
        # Drop expired sessions while we are here
        for t in [t for t, s in sessions.items() if s.get("expires_at", 0) < now]:
            del sessions[t]
        sessions[token] = {
            "user_id": username,
            "username": username,
            "created_at": now,
            "expires_at": now + SESSION_DURATION_SECONDS
        }
        _save_sessions()
        return token


def get_user_by_token(token: str) -> dict:
    if not token or not isinstance(token, str):
        return None
    with _LOCK:
        sessions = _load_sessions()
        session = sessions.get(token)
        if not session:
            return None
        now = int(time.time())
        if session.get("expires_at", 0) < now:
            del sessions[token]
            _save_sessions()
            return None

        users = _load_users()
        u = _find_user_by_username(users, session.get("user_id", ""))
        if u:
            return _public_user(u)
        # Fallback to session info if the record is gone
        if session.get("username"):
            return {"id": session["username"], "username": session["username"], "email": ""}
        return None


def get_token_from_headers(headers) -> str:
    auth_header = headers.get('Authorization', '')
    if auth_header.startswith('Bearer '):
        return auth_header[7:].strip()
    if 'Cookie' in headers:
        for cookie in headers.get('Cookie', '').split(';'):
            parts = cookie.strip().split('=')
            if len(parts) == 2 and parts[0] == 'pathgm_token':
                return parts[1]
    return ''


def get_authenticated_user_from_headers(headers) -> dict:
    token = get_token_from_headers(headers)
    if token:
        return get_user_by_token(token)
    return None


# ==========================================
# Register / Login / Logout / Account
# ==========================================

def register_user(data_dict: dict) -> tuple:
    username = str(data_dict.get('username') or data_dict.get('name') or '').strip()
    password = str(data_dict.get('password', ''))
    password_confirm = data_dict.get('password_confirm')
    email = normalize_email(data_dict.get('email'))

    if not username:
        return {"status": "error", "message": "Username is required."}, 400
    if not validate_username(username):
        return {"status": "error", "message": f"Username must be {USERNAME_MIN}-{USERNAME_MAX} characters: letters, numbers, spaces, '.', '_' or '-'."}, 400
    if not password or len(password) < PASSWORD_MIN:
        return {"status": "error", "message": f"Password must be at least {PASSWORD_MIN} characters."}, 400
    if len(password) > PASSWORD_MAX:
        return {"status": "error", "message": f"Password must be at most {PASSWORD_MAX} characters."}, 400
    if password_confirm is not None and password != str(password_confirm):
        return {"status": "error", "message": "Passwords do not match."}, 400
    if email and not validate_email(email):
        return {"status": "error", "message": "Please enter a valid e-mail address or leave the field empty."}, 400

    with _LOCK:
        users = _load_users()
        if _find_user_by_username(users, username):
            return {"status": "error", "message": "Username is already taken."}, 409
        if email and _find_user_by_email(users, email):
            return {"status": "error", "message": "This e-mail address is already linked to another account."}, 409

        new_user = {"username": username, "password": hash_password(password)}
        if email:
            new_user["email"] = email
        users.append(new_user)
        _save_users()

    token = create_session(new_user)
    return {
        "status": "ok",
        "message": "Registration successful!",
        "token": token,
        "user": _public_user(new_user)
    }, 201


def login_user(data_dict: dict) -> tuple:
    identifier = str(
        data_dict.get('identifier') or data_dict.get('username') or
        data_dict.get('email') or data_dict.get('name') or ''
    ).strip()
    password = str(data_dict.get('password', ''))

    if not identifier or not password:
        return {"status": "error", "message": "Username (or e-mail) and password are required."}, 400

    with _LOCK:
        users = _load_users()
        matched_user = _find_user_by_username(users, identifier)
        if not matched_user and '@' in identifier:
            matched_user = _find_user_by_email(users, identifier)

    if not matched_user or not verify_password(password, matched_user.get("password")):
        return {"status": "error", "message": "Invalid username/e-mail or password."}, 401

    token = create_session(matched_user)
    return {
        "status": "ok",
        "message": "Login successful!",
        "token": token,
        "user": _public_user(matched_user)
    }, 200


def update_account(user: dict, data_dict: dict, current_token: str = '') -> tuple:
    """Change the optional e-mail and/or the password of the signed-in user.

    - "email": new address, or "" to remove it (omit the key to keep it).
    - "new_password" (+ "new_password_confirm"): needs "current_password".
    Changing the password signs out every other session of the account.
    """
    if not user:
        return {"status": "error", "message": "Unauthorized"}, 401

    with _LOCK:
        users = _load_users()
        rec = _find_user_by_username(users, user.get("username", ""))
        if not rec:
            return {"status": "error", "message": "Account not found."}, 404

        changed = []

        if 'email' in data_dict:
            email = normalize_email(data_dict.get('email'))
            if email and not validate_email(email):
                return {"status": "error", "message": "Please enter a valid e-mail address or leave the field empty."}, 400
            other = _find_user_by_email(users, email) if email else None
            if other is not None and other is not rec:
                return {"status": "error", "message": "This e-mail address is already linked to another account."}, 409
            if email != rec.get("email", ""):
                if email:
                    rec["email"] = email
                else:
                    rec.pop("email", None)
                changed.append("email")

        new_password = data_dict.get('new_password')
        if new_password:
            new_password = str(new_password)
            if not verify_password(str(data_dict.get('current_password', '')), rec.get("password")):
                return {"status": "error", "message": "Current password is incorrect."}, 403
            if len(new_password) < PASSWORD_MIN:
                return {"status": "error", "message": f"New password must be at least {PASSWORD_MIN} characters."}, 400
            if len(new_password) > PASSWORD_MAX:
                return {"status": "error", "message": f"New password must be at most {PASSWORD_MAX} characters."}, 400
            confirm = data_dict.get('new_password_confirm')
            if confirm is not None and str(confirm) != new_password:
                return {"status": "error", "message": "New passwords do not match."}, 400
            rec["password"] = hash_password(new_password)
            changed.append("password")

        if not changed:
            return {"status": "ok", "message": "Nothing to update.", "user": _public_user(rec)}, 200

        _save_users()

        if "password" in changed:
            sessions = _load_sessions()
            key = rec["username"].lower()
            for t in [t for t, s in sessions.items()
                      if str(s.get("user_id", "")).lower() == key and t != current_token]:
                del sessions[t]
            _save_sessions()

    return {"status": "ok", "message": "Account updated.", "changed": changed, "user": _public_user(rec)}, 200


def logout_user(token: str) -> tuple:
    if not token:
        return {"status": "ok"}, 200
    with _LOCK:
        sessions = _load_sessions()
        if token in sessions:
            del sessions[token]
            _save_sessions()
    return {"status": "ok", "message": "Logged out successfully."}, 200
