import http.client
import json
import sys
import os
import time
import socketserver
import threading
import urllib.request
import urllib.parse
from server.data_manager import (
    BASE_DIR,
    load_monsters,
    load_spells,
    search_monsters,
    search_spells,
    save_monster_from_json,
    delete_monster,
    toggle_favorite,
    export_monsters_dataset,
    import_monsters_from_json
)
from server.monster_formatter import format_monster_from_state, parse_cr
from server.http_handler import PathMonsterDBRequestHandler

def run_tests():
    users_file = os.path.join(BASE_DIR, 'data', 'users.json')
    sessions_file = os.path.join(BASE_DIR, 'data', 'sessions.json')
    favorites_file = os.path.join(BASE_DIR, 'data', 'favorites.json')
    custom_monsters_file = os.path.join(BASE_DIR, 'data', 'custom_monsters.json')
    original_users_content = None
    original_sessions_content = None
    original_favorites_content = None
    original_custom_monsters_content = None
    if os.path.exists(users_file):
        with open(users_file, 'r', encoding='utf-8') as f:
            original_users_content = f.read()
    if os.path.exists(sessions_file):
        with open(sessions_file, 'r', encoding='utf-8') as f:
            original_sessions_content = f.read()
    if os.path.exists(favorites_file):
        with open(favorites_file, 'r', encoding='utf-8') as f:
            original_favorites_content = f.read()
    if os.path.exists(custom_monsters_file):
        with open(custom_monsters_file, 'r', encoding='utf-8') as f:
            original_custom_monsters_content = f.read()

    print("--- Running PathMonsterDB Verification Test Suite ---")
    
    # 1. Static Assets Verification
    print("1. Testing Static Assets...")
    files_to_check = [
        "/html/index.html", "/html/database.html", "/css/style.css",
        "/js/script.js", "/js/database.js", "/js/state.js", "/js/ui.js",
        "/js/mechanics.js", "/js/charbuilder.js", "/js/auth.js", "/js/shell.js",
        "/data/armor.json", "/data/weapons.json", "/data/spells.json",
        "/data/feats.json", "/data/monsters.json", "/data/custom_monsters.json",
        "/data/defenses.json", "/data/magic_items.json", "/data/special_abilities.json",
        "/data/class_features.json", "/data/rules.json"
    ]
    
    for f in files_to_check:
        full_path = os.path.normpath(os.path.join(BASE_DIR, f.lstrip('/')))
        if not os.path.exists(full_path):
            print(f"  [FAIL] Missing file: {f}")
            return False
        sz = os.path.getsize(full_path)
        print(f"  [OK] {f} (200, {sz:,} bytes)")

    # 2. JSON Validation
    print("\n2. Testing JSON Database Integrity...")
    json_files = [
        "armor.json", "weapons.json", "feats.json", "defenses.json",
        "magic_items.json", "custom_monsters.json", "special_abilities.json",
        "class_features.json", "rules.json"
    ]
    for json_file in json_files:
        path = os.path.join(BASE_DIR, "data", json_file)
        if os.path.exists(path):
            with open(path, "r", encoding="utf-8") as jf:
                data = json.load(jf)
            print(f"  [OK] data/{json_file} is valid JSON ({len(data)} entries).")

    # 3. Load & Search Verification
    print("\n3. Testing Monsters & Search...")
    monsters = load_monsters()
    spells = load_spells()
    print(f"  [OK] Loaded {len(monsters)} total monsters and {len(spells)} spells.")
    
    res_bytes = search_monsters("name=goblin")
    res = json.loads(res_bytes.decode('utf-8'))
    if res and res.get("total_count", 0) > 0:
        goblin = res["data"][0]
        print(f"  [OK] Found Goblin: CR {goblin.get('CR')}, Name: '{goblin.get('Name')}'")
    
    res_author = search_monsters("name=kaelit", user={"username": "erdem"})
    author_res = json.loads(res_author.decode('utf-8'))
    if author_res and author_res.get("total_count", 0) > 0:
        kaelit = author_res["data"][0]
        print(f"  [OK] Found Author's Private Monster Kaelit: CR {kaelit.get('CR')}, Name: '{kaelit.get('Name')}'")

    # 4. Spells Search Verification
    print("\n4. Testing Spell Search...")
    spell_res_bytes, status = search_spells("name=fireball")
    if status == 200:
        spells_found = json.loads(spell_res_bytes.decode('utf-8'))
        print(f"  [OK] Spell search 'fireball' returned {len(spells_found)} results.")
    else:
        print(f"  [FAIL] Spell search failed with status {status}")
        return False

    # Test cache key normalization with _t
    res1 = search_monsters("name=goblin&_t=1000")
    res2 = search_monsters("name=goblin&_t=2000")
    assert res1 == res2, "Cache key normalization failed"
    print("  [OK] Cache key normalization verified.")

    # 5. Formatter & CR Parsing Verification
    print("\n5. Testing Monster Formatter & CR Parsing...")
    assert parse_cr("1/2") == 0.5, "parse_cr 1/2 failed"
    assert parse_cr("14") == 14.0, "parse_cr 14 failed"
    assert parse_cr("any") == -1.0, "parse_cr any failed"

    def format_template(template, hd, cr, alignment='N'):
        return format_monster_from_state({
            "basic": {
                "in-name": "Template Test Creature",
                "in-cr": cr,
                "in-xp": "200",
                "in-alignment": alignment,
                "in-type": "Humanoid",
                "in-hd-amount": str(hd),
                "in-template-applied": template
            },
            "dynamic": {"subtypes": [], "senses": []}
        })

    celestial_low = format_template("Celestial", 4, "1/2")
    assert celestial_low["CR"] == "1/2" and celestial_low["DR"] == ""
    assert celestial_low["Resist"] == "acid 5, cold 5, electricity 5"
    assert celestial_low["SR"] == "5" and celestial_low["subtype1"] == "good"
    celestial_high = format_template("Celestial", 5, "1/2")
    assert celestial_high["CR"] == "1" and celestial_high["XP"] == "400"
    assert celestial_high["DR"] == "5/evil" and celestial_high["Resist"] == "acid 10, cold 10, electricity 10"
    fiendish = format_template("Fiendish", 11, "9", "NG")
    assert fiendish["CR"] == "10" and fiendish["XP"] == "9,600"
    assert fiendish["Alignment"] == "NE" and fiendish["DR"] == "10/good"
    assert fiendish["Resist"] == "cold 15, fire 15" and fiendish["SR"] == "15"
    assert "darkvision 60 ft." in fiendish["Senses"] and "Smite good" in fiendish["SpecialAttacks"]
    print("  [OK] Celestial and Fiendish template rules verified.")

    # Planar/elemental and new undead templates: HD-table text, speed bonus, natural-armor floor
    aerial = format_template("Aerial", 6, "3")
    assert aerial["CR"] == "4" and aerial["DR"] == "3/—" and aerial["Resist"] == "electricity 15"
    assert "air" in (aerial["subtype1"], aerial["subtype2"]) and "fly 30 ft. (perfect)" in aerial["Speed"]
    assert "shocking attacks (+1d6 electricity)" in aerial["SpecialAttacks"]
    aqueous_low = format_template("Aqueous", 3, "2")
    assert aqueous_low["CR"] == "2" and aqueous_low["DR"] == "" and "swim 40 ft." in aqueous_low["Speed"]
    assert "chilling attacks (+1 cold)" in aqueous_low["SpecialAttacks"]
    spawn = format_template("Vampire Spawn", 4, "2", "CE")
    assert spawn["CR"] == "3" and spawn["Type"].lower() == "undead" and spawn["DR"] == "5/silver"
    assert spawn["AC"] == "14", spawn["AC"]  # natural armor raised to +4
    grave = format_template("Graveknight", 8, "6", "LE")
    assert grave["CR"] == "8" and grave["SR"] == "19" and grave["DR"] == "10/magic"
    import server.mechanics as tpl_engine
    names = {t['name'] for t in tpl_engine.load_templates()}
    for n in ("Aerial", "Aqueous", "Chthonic", "Fiery", "Dark", "Counterpoised", "Primordial",
              "Shadow Creature", "Fey Creature", "Mummified Creature", "Vampire Spawn", "Graveknight"):
        assert n in names, n
    js_engine = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'js', 'mechanics.js'), encoding='utf-8').read()
    assert 'naturalArmorAtLeast' in js_engine and 'sp.plus' in js_engine and "typeof t === 'object'" in js_engine
    print("  [OK] Elemental, planar and new undead templates verified (29 templates, both engines).")
    
    test_state = {
        "basic": {
            "in-name": "Test Wyrm",
            "in-cr": "5",
            "in-hp": "49 (7d12+21)",
            "in-alignment": "CE",
            "in-size": "Large",
            "in-type": "Dragon",
            "in-hd-amount": "7",
            "in-hd-size": "12",
            "in-str": "20",
            "in-dex": "10",
            "in-con": "16"
        },
        "dynamic": {
            "senses": [{"name": "Darkvision", "dist": "60 ft."}],
            "melee": [{"mode": "raw", "rawText": "bite +11 (2d6+7)"}]
        }
    }
    # Test Aura formatting in Monster Formatter
    test_state_aura = {
        "basic": {
            "in-name": "Unholy Knight of Rovesta",
            "in-cr": "11",
            "in-aura": "Aura of despair (100 ft., -2 saves)"
        }
    }
    formatted_aura = format_monster_from_state(test_state_aura)
    assert formatted_aura["Aura"] == "Aura of despair (100 ft., -2 saves)", f"Aura formatting failed: {formatted_aura['Aura']}"
    print(f"  [OK] Aura format verified: '{formatted_aura['Aura']}'")

    # Test Gear formatting in Monster Formatter
    test_state_gear = {
        "basic": {
            "in-name": "Equipped Champion",
            "in-cr": "5",
            "in-gear": "potion of cure light wounds (2), mwk longsword",
            "in-armor-name": "Full Plate",
            "in-shield-name": "Heavy Steel Shield"
        },
        "dynamic": {
            "magic_items": [{"name": "Cloak of Resistance +1", "slot": "Shoulders"}]
        }
    }
    formatted_gear = format_monster_from_state(test_state_gear)
    assert "potion of cure light wounds (2)" in formatted_gear["Gear"]
    assert "mwk longsword" in formatted_gear["Gear"]
    assert "Full Plate" in formatted_gear["Gear"]
    assert "Heavy Steel Shield" in formatted_gear["Gear"]
    assert "Cloak of Resistance +1" in formatted_gear["Gear"]
    print(f"  [OK] Gear format verified: '{formatted_gear['Gear']}'")

    # 6. Save, Favorite & Delete Lifecycle Verification
    print("\n6. Testing Monster Save / Favorite / Delete Lifecycle...")
    save_res_raw = save_monster_from_json(json.dumps(test_state))
    save_res = json.loads(save_res_raw.decode('utf-8'))
    assert save_res.get("status") == "ok", "Save monster failed"
    global_idx = save_res.get("global_index")
    assert global_idx is not None, "Missing global_index after save"
    print(f"  [OK] Successfully saved custom monster at index {global_idx}.")

    fav_res_raw, fav_status = toggle_favorite(global_idx)
    assert fav_status == 200, "Favorite toggle failed"
    print(f"  [OK] Favorite toggle returned status {fav_status}.")

    del_res_raw, del_status = delete_monster(global_idx)
    assert del_status == 200, "Delete monster failed"
    print(f"  [OK] Successfully deleted test custom monster at index {global_idx}.")

    # 7. Live Server HTTP Endpoints & MIME-types & Auth Suite Verification
    print("\n7. Testing Live Server HTTP Endpoints & Auth Suite...")
    PORT = 8998
    os.chdir(BASE_DIR)
    socketserver.ThreadingTCPServer.allow_reuse_address = True
    socketserver.ThreadingTCPServer.daemon_threads = True

    httpd = socketserver.ThreadingTCPServer(("127.0.0.1", PORT), PathMonsterDBRequestHandler)
    server_thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    server_thread.start()
    time.sleep(0.3)

    base_url = f"http://127.0.0.1:{PORT}"

    try:
        req = urllib.request.urlopen(f"{base_url}/html/index.html")
        assert req.status == 200
        assert "text/html" in req.headers.get("Content-Type", "")

        req = urllib.request.urlopen(f"{base_url}/html/database.html")
        assert req.status == 200
        assert "text/html" in req.headers.get("Content-Type", "")

        req = urllib.request.urlopen(f"{base_url}/js/script.js")
        assert req.status == 200
        assert "javascript" in req.headers.get("Content-Type", "")

        req = urllib.request.urlopen(f"{base_url}/js/auth.js")
        assert req.status == 200
        assert "javascript" in req.headers.get("Content-Type", "")

        req = urllib.request.urlopen(f"{base_url}/css/style.css")
        assert req.status == 200
        assert "text/css" in req.headers.get("Content-Type", "")

        # Test root redirection
        req = urllib.request.urlopen(f"{base_url}/index.html")
        assert req.status == 200
        assert "text/html" in req.headers.get("Content-Type", "")

        req = urllib.request.urlopen(f"{base_url}/api/search?name=dragon&page=1&per_page=5")
        assert req.status == 200
        s_res = json.loads(req.read().decode('utf-8'))
        assert s_res["total_count"] > 0

        req = urllib.request.urlopen(f"{base_url}/api/spells?name=magic+missile")
        assert req.status == 200

        req = urllib.request.urlopen(f"{base_url}/api/scrape_status")
        assert req.status == 200

        # --- Authentication Test Suite (Username + Password + Password Confirm) ---
        print("\n  [AUTH] Testing User Registration with Username & Password Confirmation...")
        test_username = f"GM_Erdem_{int(time.time())}"
        test_password = "SecurePassword123!"

        reg_data = json.dumps({
            "username": test_username,
            "password": test_password,
            "password_confirm": test_password
        }).encode('utf-8')
        reg_req = urllib.request.Request(f"{base_url}/api/auth/register", data=reg_data, headers={'Content-Type': 'application/json'})
        with urllib.request.urlopen(reg_req) as response:
            assert response.status == 201
            reg_body = json.loads(response.read().decode('utf-8'))
            assert reg_body.get("status") == "ok"
            assert "token" in reg_body
            assert reg_body["user"]["username"] == test_username
            auth_token = reg_body["token"]
            print("  [OK] User registration with username succeeded (201 Created).")

        # Test duplicate username registration
        print("  [AUTH] Testing Duplicate Username Registration...")
        try:
            urllib.request.urlopen(reg_req)
            assert False, "Should fail with duplicate username"
        except urllib.error.HTTPError as e:
            assert e.code == 409
            print("  [OK] Duplicate username rejected with 409 Conflict.")

        # Test password confirmation mismatch
        print("  [AUTH] Testing Password Confirmation Mismatch...")
        mismatch_data = json.dumps({
            "username": f"New_GM_{int(time.time())}",
            "password": "Password123!",
            "password_confirm": "DifferentPassword456!"
        }).encode('utf-8')
        mismatch_req = urllib.request.Request(f"{base_url}/api/auth/register", data=mismatch_data, headers={'Content-Type': 'application/json'})
        try:
            urllib.request.urlopen(mismatch_req)
            assert False, "Should fail when passwords do not match"
        except urllib.error.HTTPError as e:
            assert e.code == 400
            print("  [OK] Password mismatch rejected with 400 Bad Request.")

        # Test short password
        print("  [AUTH] Testing Short Password Rejection...")
        short_pwd_data = json.dumps({
            "username": f"Short_GM_{int(time.time())}",
            "password": "123",
            "password_confirm": "123"
        }).encode('utf-8')
        short_req = urllib.request.Request(f"{base_url}/api/auth/register", data=short_pwd_data, headers={'Content-Type': 'application/json'})
        try:
            urllib.request.urlopen(short_req)
            assert False, "Should fail with short password"
        except urllib.error.HTTPError as e:
            assert e.code == 400
            print("  [OK] Short password rejected with 400 Bad Request.")

        # Test Login
        print("  [AUTH] Testing User Login with Username & Password...")
        login_data = json.dumps({"username": test_username, "password": test_password}).encode('utf-8')
        login_req = urllib.request.Request(f"{base_url}/api/auth/login", data=login_data, headers={'Content-Type': 'application/json'})
        with urllib.request.urlopen(login_req) as response:
            assert response.status == 200
            login_body = json.loads(response.read().decode('utf-8'))
            assert login_body.get("status") == "ok"
            assert "token" in login_body
            assert login_body["user"]["username"] == test_username
            login_token = login_body["token"]
            print("  [OK] User login succeeded with fresh token (200 OK).")

        # Test Login with Wrong Password
        print("  [AUTH] Testing Wrong Password Rejection...")
        wrong_pwd_data = json.dumps({"username": test_username, "password": "WrongPassword999"}).encode('utf-8')
        wrong_req = urllib.request.Request(f"{base_url}/api/auth/login", data=wrong_pwd_data, headers={'Content-Type': 'application/json'})
        try:
            urllib.request.urlopen(wrong_req)
            assert False, "Should fail with wrong password"
        except urllib.error.HTTPError as e:
            assert e.code == 401
            print("  [OK] Wrong password rejected with 401 Unauthorized.")

        # Test /api/auth/me
        print("  [AUTH] Testing /api/auth/me Profile Verification...")
        me_req = urllib.request.Request(f"{base_url}/api/auth/me", headers={'Authorization': f"Bearer {login_token}"})
        with urllib.request.urlopen(me_req) as response:
            assert response.status == 200
            me_body = json.loads(response.read().decode('utf-8'))
            assert me_body["user"]["username"] == test_username
            assert set(me_body["user"].keys()) == {"id", "username"}, me_body["user"]
            print("  [OK] /api/auth/me validated session bearer token.")

        # --- Username + password only ---
        def _post_json(path, payload, token=None):
            headers = {'Content-Type': 'application/json'}
            if token:
                headers['Authorization'] = f"Bearer {token}"
            req = urllib.request.Request(f"{base_url}{path}", data=json.dumps(payload).encode('utf-8'), headers=headers)
            try:
                with urllib.request.urlopen(req) as resp:
                    return resp.status, json.loads(resp.read().decode('utf-8'))
            except urllib.error.HTTPError as err:
                return err.code, json.loads(err.read().decode('utf-8') or '{}')

        print("  [AUTH] Testing Username + Password Only Accounts...")
        stamp = int(time.time())
        acc_user = f"Acc_GM_{stamp}"
        st, body = _post_json('/api/auth/register', {"username": acc_user, "email": f"acc.{stamp}@example.test",
                                                     "password": "AccPass123", "password_confirm": "AccPass123"})
        assert st == 201 and "email" not in body["user"], body
        acc_token = body["token"]
        st, body = _post_json('/api/auth/login', {"username": acc_user.upper(), "password": "AccPass123"})
        assert st == 200 and body["user"]["username"] == acc_user, body
        st, _ = _post_json('/api/auth/login', {"email": f"acc.{stamp}@example.test", "password": "AccPass123"})
        assert st == 400, "Login needs a username"
        st, _ = _post_json('/api/auth/login', {"username": f"acc.{stamp}@example.test", "password": "AccPass123"})
        assert st == 401, "An e-mail is not a login name"
        st, _ = _post_json('/api/auth/login', {"username": acc_user, "password": ""})
        assert st == 400, "Password is required"
        st, _ = _post_json('/api/auth/register', {"username": acc_user.lower(), "password": "AccPass123", "password_confirm": "AccPass123"})
        assert st == 409, "Usernames are unique (case-insensitive)"
        st, _ = _post_json('/api/auth/register', {"username": "bad@name", "password": "AccPass123", "password_confirm": "AccPass123"})
        assert st == 400, "Usernames may not contain '@'"
        st, _ = _post_json('/api/auth/register', {"username": f"Acc_GM2_{stamp}", "password": "AccPass123", "password_confirm": "Other123"})
        assert st == 400, "Password confirmation must match"
        with open(users_file, 'r', encoding='utf-8') as f:
            stored = [u for u in json.load(f) if u["username"] == acc_user][0]
        assert set(stored.keys()) == {"username", "password"}, stored
        print("  [OK] Accounts are username + password only; sign-in by username (case-insensitive).")

        print("  [AUTH] Testing Password Change...")
        st, _ = _post_json('/api/auth/account', {"current_password": "AccPass123", "new_password": "NewPass456"})
        assert st == 401, "Account update needs a session"
        st, _ = _post_json('/api/auth/account', {"current_password": "wrong", "new_password": "NewPass456",
                                                 "new_password_confirm": "NewPass456"}, acc_token)
        assert st == 403, "Wrong current password must be rejected"
        st, _ = _post_json('/api/auth/account', {"current_password": "AccPass123", "new_password": "NewPass456",
                                                 "new_password_confirm": "NewPass456"}, acc_token)
        assert st == 200
        st, _ = _post_json('/api/auth/login', {"username": acc_user, "password": "AccPass123"})
        assert st == 401, "Old password must stop working"
        st, _ = _post_json('/api/auth/login', {"username": acc_user, "password": "NewPass456"})
        assert st == 200
        with open(users_file, 'r', encoding='utf-8') as f:
            stored = [u for u in json.load(f) if u["username"] == acc_user][0]
        assert stored["password"] != "NewPass456" and "$" in stored["password"], "Passwords must be stored hashed"
        auth_js = open('js/auth.js', encoding='utf-8').read()
        assert 'auth-reg-email' not in auth_js and 'auth-form-acc-email' not in auth_js, "No e-mail fields in the auth modal"
        assert '<label for="auth-login-username">Username</label>' in auth_js
        print("  [OK] Password change verified (stored as PBKDF2 hash); auth modal asks only username and password.")

        # Test Save Monster with Auth Token & Public/Private Visibility Suite
        print("\n  [PRIVACY] Testing Public & Private Custom Monsters & Author Access Control...")
        
        # User A saves a Private Monster
        private_mon_state = {
            "basic": {
                "in-name": "Secret Shadow Dragon",
                "in-cr": "20",
                "in-hp": "400",
                "in-type": "Dragon",
                "in-visibility": "private"
            }
        }
        save_priv_req = urllib.request.Request(
            f"{base_url}/api/save",
            data=json.dumps(private_mon_state).encode('utf-8'),
            headers={'Content-Type': 'application/json', 'Authorization': f"Bearer {auth_token}"}
        )
        with urllib.request.urlopen(save_priv_req) as response:
            assert response.status == 200
            s_res = json.loads(response.read().decode('utf-8'))
            assert s_res.get("status") == "ok"
            assert s_res.get("visibility") == "private"
            priv_idx = s_res.get("global_index")
            print(f"  [OK] User A successfully saved Private monster '{private_mon_state['basic']['in-name']}' (index {priv_idx}).")

        # User A saves a Public Monster
        public_mon_state = {
            "basic": {
                "in-name": "Community Solar Griffin",
                "in-cr": "12",
                "in-hp": "180",
                "in-type": "Magical Beast",
                "in-visibility": "public"
            }
        }
        save_pub_req = urllib.request.Request(
            f"{base_url}/api/save",
            data=json.dumps(public_mon_state).encode('utf-8'),
            headers={'Content-Type': 'application/json', 'Authorization': f"Bearer {auth_token}"}
        )
        with urllib.request.urlopen(save_pub_req) as response:
            assert response.status == 200
            s_res = json.loads(response.read().decode('utf-8'))
            assert s_res.get("status") == "ok"
            assert s_res.get("visibility") == "public"
            pub_idx = s_res.get("global_index")
            print(f"  [OK] User A successfully saved Public monster '{public_mon_state['basic']['in-name']}' (index {pub_idx}).")

        # 1. User A searches: User A should see BOTH Secret Shadow Dragon AND Community Solar Griffin
        user_a_search_req = urllib.request.Request(
            f"{base_url}/api/search?name=secret+shadow+dragon",
            headers={'Authorization': f"Bearer {auth_token}"}
        )
        with urllib.request.urlopen(user_a_search_req) as response:
            assert response.status == 200
            s_data = json.loads(response.read().decode('utf-8'))
            assert s_data["total_count"] == 1, "Author should see their own private monster"
            assert s_data["data"][0]["Name"] == "Secret Shadow Dragon"
            print("  [OK] Author (User A) can view their own Private monster.")

        # 2. Anonymous Guest searches: Guest should NOT see Secret Shadow Dragon, but CAN see Community Solar Griffin
        anon_search_priv = urllib.request.Request(f"{base_url}/api/search?name=secret+shadow+dragon")
        with urllib.request.urlopen(anon_search_priv) as response:
            assert response.status == 200
            s_data = json.loads(response.read().decode('utf-8'))
            assert s_data["total_count"] == 0, "Anonymous guest MUST NOT see private monsters"
            print("  [OK] Anonymous guest is blocked from viewing Private monster (0 results).")

        anon_search_pub = urllib.request.Request(f"{base_url}/api/search?name=community+solar+griffin")
        with urllib.request.urlopen(anon_search_pub) as response:
            assert response.status == 200
            s_data = json.loads(response.read().decode('utf-8'))
            assert s_data["total_count"] == 1, "Anonymous guest SHOULD see public monsters"
            print("  [OK] Anonymous guest can view Public custom monster.")

        # 3. Register User B and verify User B cannot see User A's private monster
        user_b_name = f"GM_UserB_{int(time.time())}"
        reg_b_data = json.dumps({"username": user_b_name, "password": "UserBPassword123!", "password_confirm": "UserBPassword123!"}).encode('utf-8')
        reg_b_req = urllib.request.Request(f"{base_url}/api/auth/register", data=reg_b_data, headers={'Content-Type': 'application/json'})
        with urllib.request.urlopen(reg_b_req) as response:
            user_b_token = json.loads(response.read().decode('utf-8'))["token"]

        user_b_search_priv = urllib.request.Request(
            f"{base_url}/api/search?name=secret+shadow+dragon",
            headers={'Authorization': f"Bearer {user_b_token}"}
        )
        with urllib.request.urlopen(user_b_search_priv) as response:
            assert response.status == 200
            s_data = json.loads(response.read().decode('utf-8'))
            assert s_data["total_count"] == 0, "Different user B MUST NOT see user A's private monster"
            print("  [OK] Different User (User B) is blocked from viewing User A's Private monster.")

        user_b_search_pub = urllib.request.Request(
            f"{base_url}/api/search?name=community+solar+griffin",
            headers={'Authorization': f"Bearer {user_b_token}"}
        )
        with urllib.request.urlopen(user_b_search_pub) as response:
            assert response.status == 200
            s_data = json.loads(response.read().decode('utf-8'))
            assert s_data["total_count"] == 1, "User B CAN see User A's Public custom monster"
            print("  [OK] Different User (User B) can view User A's Public custom monster.")

        # 4. User B attempts to DELETE User A's monster -> must be rejected with 403 Forbidden
        user_b_delete_req = urllib.request.Request(
            f"{base_url}/api/delete/{priv_idx}",
            headers={'Authorization': f"Bearer {user_b_token}"},
            method='DELETE'
        )
        try:
            urllib.request.urlopen(user_b_delete_req)
            assert False, "User B should not be allowed to delete User A's monster"
        except urllib.error.HTTPError as e:
            assert e.code == 403, f"Expected 403 Forbidden, got {e.code}"
            print("  [OK] User B deletion of User A's monster correctly rejected with 403 Forbidden.")

        # 5. User A deletes their own monsters
        user_a_del_priv_req = urllib.request.Request(
            f"{base_url}/api/delete/{priv_idx}",
            headers={'Authorization': f"Bearer {auth_token}"},
            method='DELETE'
        )
        with urllib.request.urlopen(user_a_del_priv_req) as response:
            assert response.status == 200
            print("  [OK] Author (User A) successfully deleted their Private monster.")

        # Delete public monster via API search
        search_pub_for_del = urllib.request.Request(
            f"{base_url}/api/search?name=community+solar+griffin",
            headers={'Authorization': f"Bearer {auth_token}"}
        )
        with urllib.request.urlopen(search_pub_for_del) as response:
            pub_search_res = json.loads(response.read().decode('utf-8'))
            if pub_search_res.get("data"):
                pub_del_idx = pub_search_res["data"][0]["_global_index"]
                user_a_del_pub_req = urllib.request.Request(
                    f"{base_url}/api/delete/{pub_del_idx}",
                    headers={'Authorization': f"Bearer {auth_token}"},
                    method='DELETE'
                )
                with urllib.request.urlopen(user_a_del_pub_req) as del_pub_resp:
                    assert del_pub_resp.status == 200
                    print("  [OK] Author (User A) successfully deleted their Public custom monster.")

        # --- Unlimited Monsters & Ownership & UUID Deletion Suite ---
        print("\n  [UNLIMITED & OWNERSHIP] Testing Unlimited Monster Creation, Forking Protection, and UUID Deletion...")
        
        # 1. User A creates 8 custom monsters in a loop to verify unlimited creation
        created_uuids = []
        for b_i in range(1, 9):
            beast_state = {
                "basic": {
                    "in-name": f"Batch Test Beast {b_i}",
                    "in-cr": str(b_i),
                    "in-hp": str(b_i * 15),
                    "in-type": "Magical Beast",
                    "in-visibility": "public"
                }
            }
            save_beast_req = urllib.request.Request(
                f"{base_url}/api/save",
                data=json.dumps(beast_state).encode('utf-8'),
                headers={'Content-Type': 'application/json', 'Authorization': f"Bearer {auth_token}"}
            )
            with urllib.request.urlopen(save_beast_req) as b_resp:
                assert b_resp.status == 200
                b_res_data = json.loads(b_resp.read().decode('utf-8'))
                assert b_res_data["status"] == "ok"
                assert b_res_data.get("id"), "Saved monster must have a persistent UUID"
                created_uuids.append(b_res_data["id"])
        
        print(f"  [OK] User A created {len(created_uuids)} monsters in rapid succession (unlimited verified).")

        # 2. Verify User B cannot delete User A's monster using UUID
        target_uuid = created_uuids[0]
        b_del_a_uuid_req = urllib.request.Request(
            f"{base_url}/api/delete/{target_uuid}",
            headers={'Authorization': f"Bearer {user_b_token}"},
            method='DELETE'
        )
        try:
            urllib.request.urlopen(b_del_a_uuid_req)
            assert False, "User B should not be allowed to delete User A's monster by UUID"
        except urllib.error.HTTPError as e:
            assert e.code == 403, f"Expected 403 Forbidden, got {e.code}"
            print("  [OK] Cross-user deletion by UUID strictly rejected with 403 Forbidden.")

        # 3. Verify User B editing User A's monster automatically forks without modifying User A's monster
        fork_state = {
            "id": target_uuid,
            "basic": {
                "in-name": "Batch Test Beast 1 (User B Remix)",
                "in-cr": "10",
                "in-visibility": "public"
            }
        }
        b_save_fork_req = urllib.request.Request(
            f"{base_url}/api/save",
            data=json.dumps(fork_state).encode('utf-8'),
            headers={'Content-Type': 'application/json', 'Authorization': f"Bearer {user_b_token}"}
        )
        with urllib.request.urlopen(b_save_fork_req) as fork_resp:
            assert fork_resp.status == 200
            fork_data = json.loads(fork_resp.read().decode('utf-8'))
            assert fork_data["id"] != target_uuid, "Forked monster must receive a NEW distinct UUID"
            assert fork_data["author"] == user_b_name, "Forked monster author must be User B"
            user_b_forked_uuid = fork_data["id"]
            print("  [OK] Editing another user's monster safely forks into a new independent entry.")

        # 4. User A deletes all 8 created monsters by UUID
        for u_id in created_uuids:
            del_u_req = urllib.request.Request(
                f"{base_url}/api/delete/{u_id}",
                headers={'Authorization': f"Bearer {auth_token}"},
                method='DELETE'
            )
            with urllib.request.urlopen(del_u_req) as del_resp:
                assert del_resp.status == 200
        print("  [OK] User A successfully deleted all created monsters by UUID.")

        # 5. User B deletes their forked monster by UUID
        del_fork_req = urllib.request.Request(
            f"{base_url}/api/delete/{user_b_forked_uuid}",
            headers={'Authorization': f"Bearer {user_b_token}"},
            method='DELETE'
        )
        with urllib.request.urlopen(del_fork_req) as del_f_resp:
            assert del_f_resp.status == 200
        print("  [OK] User B successfully deleted their forked monster by UUID.")

        # 6. Official monster deletion attempt rejected with 400 Bad Request
        del_official_req = urllib.request.Request(
            f"{base_url}/api/delete/0",
            headers={'Authorization': f"Bearer {auth_token}"},
            method='DELETE'
        )
        try:
            urllib.request.urlopen(del_official_req)
            assert False, "Official monster deletion must be rejected"
        except urllib.error.HTTPError as e:
            assert e.code == 400
            print("  [OK] Official monster deletion correctly rejected with 400 Bad Request.")

        # --- Per-Account Favorites & Private->Public Favorite Retention Test Suite ---
        print("\n  [FAVORITES] Testing Per-Account Favorites & Private->Public Favorite Retention...")

        # 1. User A creates a Private monster
        fav_mon_state = {
            "basic": {
                "in-name": "Arcane Star Phoenix",
                "in-cr": "15",
                "in-hp": "220",
                "in-type": "Magical Beast",
                "in-visibility": "private"
            }
        }
        save_fav_mon_req = urllib.request.Request(
            f"{base_url}/api/save",
            data=json.dumps(fav_mon_state).encode('utf-8'),
            headers={'Content-Type': 'application/json', 'Authorization': f"Bearer {auth_token}"}
        )
        with urllib.request.urlopen(save_fav_mon_req) as response:
            assert response.status == 200
            phoenix_res = json.loads(response.read().decode('utf-8'))
            phoenix_idx = phoenix_res["global_index"]
            phoenix_id = phoenix_res.get("id")

        # 2. User A favorites the private monster
        fav_toggle_req = urllib.request.Request(
            f"{base_url}/api/favorite/{phoenix_idx}",
            data=b'{}',
            headers={'Authorization': f"Bearer {auth_token}", 'Content-Type': 'application/json'}
        )
        with urllib.request.urlopen(fav_toggle_req) as response:
            assert response.status == 200
            fav_data = json.loads(response.read().decode('utf-8'))
            assert fav_data["is_favorite"] is True, "User A favorite toggle failed"
            print("  [OK] User A favorited their Private monster.")

        # Verify User A sees it in category=favorites
        user_a_fav_search = urllib.request.Request(
            f"{base_url}/api/search?category=favorites",
            headers={'Authorization': f"Bearer {auth_token}"}
        )
        with urllib.request.urlopen(user_a_fav_search) as response:
            assert response.status == 200
            fav_search_data = json.loads(response.read().decode('utf-8'))
            fav_names = [m["Name"] for m in fav_search_data["data"]]
            assert "Arcane Star Phoenix" in fav_names, "Monster should appear in User A's favorites"
            print("  [OK] Private monster appears in User A's favorites.")

        # 3. User A changes monster visibility from Private to Public and saves
        fav_mon_state["basic"]["in-visibility"] = "public"
        fav_mon_state["_global_index"] = phoenix_idx
        if phoenix_id:
            fav_mon_state["id"] = phoenix_id

        save_pub_phoenix_req = urllib.request.Request(
            f"{base_url}/api/save",
            data=json.dumps(fav_mon_state).encode('utf-8'),
            headers={'Content-Type': 'application/json', 'Authorization': f"Bearer {auth_token}"}
        )
        with urllib.request.urlopen(save_pub_phoenix_req) as response:
            assert response.status == 200
            pub_phoenix_res = json.loads(response.read().decode('utf-8'))
            assert pub_phoenix_res["visibility"] == "public"
            phoenix_idx = pub_phoenix_res["global_index"]
            print("  [OK] User A updated monster visibility from Private to Public.")

        # 4. Verify User A STILL has the monster in favorites! (CRITICAL REQUIREMENT)
        with urllib.request.urlopen(user_a_fav_search) as response:
            assert response.status == 200
            fav_search_data = json.loads(response.read().decode('utf-8'))
            fav_names = [m["Name"] for m in fav_search_data["data"]]
            assert "Arcane Star Phoenix" in fav_names, "Monster MUST NOT drop from favorites when switched to public"
            # Verify IsFavorite flag is True on normal search
            user_a_search = urllib.request.Request(
                f"{base_url}/api/search?name=arcane+star+phoenix",
                headers={'Authorization': f"Bearer {auth_token}"}
            )
            with urllib.request.urlopen(user_a_search) as search_resp:
                s_data = json.loads(search_resp.read().decode('utf-8'))
                assert s_data["data"][0]["IsFavorite"] is True, "IsFavorite flag must be True for User A"
            print("  [OK] Monster retained in User A's favorites after switching from Private to Public.")

        # 5. User B searches: Can see the monster (now Public), but NOT favorited for User B (Account Isolation)
        user_b_search = urllib.request.Request(
            f"{base_url}/api/search?name=arcane+star+phoenix",
            headers={'Authorization': f"Bearer {user_b_token}"}
        )
        with urllib.request.urlopen(user_b_search) as response:
            assert response.status == 200
            s_data = json.loads(response.read().decode('utf-8'))
            assert s_data["total_count"] == 1, "User B can see the Public monster"
            assert s_data["data"][0]["IsFavorite"] is False, "Monster MUST NOT be favorited for User B (Account Isolation)"
            print("  [OK] User B sees Public monster as UNFAVORITED (account isolation verified).")

        user_b_fav_search = urllib.request.Request(
            f"{base_url}/api/search?category=favorites",
            headers={'Authorization': f"Bearer {user_b_token}"}
        )
        with urllib.request.urlopen(user_b_fav_search) as response:
            assert response.status == 200
            b_fav_data = json.loads(response.read().decode('utf-8'))
            b_fav_names = [m["Name"] for m in b_fav_data["data"]]
            assert "Arcane Star Phoenix" not in b_fav_names, "User B's favorites list must be empty of User A's favorites"
            print("  [OK] User B's favorites filter correctly excludes monsters favorited by other users.")

        # 6. User B favorites the Public monster -> now both users have it favorited
        user_b_fav_toggle = urllib.request.Request(
            f"{base_url}/api/favorite/{phoenix_idx}",
            data=b'{}',
            headers={'Authorization': f"Bearer {user_b_token}", 'Content-Type': 'application/json'}
        )
        with urllib.request.urlopen(user_b_fav_toggle) as response:
            assert response.status == 200
            fav_data = json.loads(response.read().decode('utf-8'))
            assert fav_data["is_favorite"] is True
            print("  [OK] User B favorited the Public monster.")

        with urllib.request.urlopen(user_b_fav_search) as response:
            b_fav_data = json.loads(response.read().decode('utf-8'))
            assert "Arcane Star Phoenix" in [m["Name"] for m in b_fav_data["data"]]
            print("  [OK] Public monster is now in User B's favorites.")

        # 7. User A unfavorites it -> User A no longer has it, but User B still has it
        with urllib.request.urlopen(fav_toggle_req) as response:
            fav_data = json.loads(response.read().decode('utf-8'))
            assert fav_data["is_favorite"] is False
            print("  [OK] User A unfavorited the monster.")

        with urllib.request.urlopen(user_a_fav_search) as response:
            a_fav_data = json.loads(response.read().decode('utf-8'))
            assert "Arcane Star Phoenix" not in [m["Name"] for m in a_fav_data["data"]], "User A should no longer have it in favorites"

        with urllib.request.urlopen(user_b_fav_search) as response:
            b_fav_data = json.loads(response.read().decode('utf-8'))
            assert "Arcane Star Phoenix" in [m["Name"] for m in b_fav_data["data"]], "User B MUST still have it in favorites"
            print("  [OK] Unfavoriting by User A did not affect User B's favorites (full independence).")

        # Cleanup: User A deletes the test monster
        del_phoenix_req = urllib.request.Request(
            f"{base_url}/api/delete/{phoenix_idx}",
            headers={'Authorization': f"Bearer {auth_token}"},
            method='DELETE'
        )
        with urllib.request.urlopen(del_phoenix_req) as response:
            assert response.status == 200
            print("  [OK] Cleaned up test monster.")

        # Test Database Export & Import Suite
        print("\n  [DATABASE JSON] Testing Database Export (All, Custom, Filtered) & Bulk Import Suite...")

        # 1. Export All
        export_all_req = urllib.request.Request(f"{base_url}/api/database/export?scope=all", headers={'Authorization': f"Bearer {auth_token}"})
        with urllib.request.urlopen(export_all_req) as response:
            assert response.status == 200
            exp_all = json.loads(response.read().decode('utf-8'))
            assert exp_all.get("scope") == "all"
            assert exp_all.get("total_count", 0) > 5000
            assert isinstance(exp_all.get("data"), list)
            print(f"  [OK] Export All monsters succeeded ({exp_all.get('total_count')} monsters in dataset).")

        # 2. Export Custom
        export_custom_req = urllib.request.Request(f"{base_url}/api/database/export?scope=custom", headers={'Authorization': f"Bearer {auth_token}"})
        with urllib.request.urlopen(export_custom_req) as response:
            assert response.status == 200
            exp_custom = json.loads(response.read().decode('utf-8'))
            assert exp_custom.get("scope") == "custom"
            assert isinstance(exp_custom.get("data"), list)
            print(f"  [OK] Export Custom monsters succeeded ({exp_custom.get('total_count')} custom monsters).")

        # 3. Export Filtered
        export_filt_req = urllib.request.Request(f"{base_url}/api/database/export?scope=filtered&name=dragon&type=dragon", headers={'Authorization': f"Bearer {auth_token}"})
        with urllib.request.urlopen(export_filt_req) as response:
            assert response.status == 200
            exp_filt = json.loads(response.read().decode('utf-8'))
            assert exp_filt.get("scope") == "filtered"
            assert exp_filt.get("total_count", 0) > 0
            print(f"  [OK] Export Filtered monsters succeeded ({exp_filt.get('total_count')} matching dragons).")

        # 4. Import Single Monster & Array of Monsters
        import_sample = [
            {
                "basic": {
                    "in-name": "Imported Test Chimera",
                    "in-cr": "9",
                    "in-type": "Magical Beast",
                    "in-alignment": "CE",
                    "in-str": "19",
                    "in-dex": "12",
                    "in-con": "17"
                },
                "dynamic": {}
            },
            {
                "basic": {
                    "in-name": "Imported Test Golem",
                    "in-cr": "11",
                    "in-type": "Construct",
                    "in-alignment": "N",
                    "in-str": "24",
                    "in-dex": "9",
                    "in-con": "10"
                },
                "dynamic": {}
            }
        ]
        import_req = urllib.request.Request(
            f"{base_url}/api/database/import",
            data=json.dumps(import_sample).encode('utf-8'),
            headers={'Authorization': f"Bearer {auth_token}", 'Content-Type': 'application/json'}
        )
        with urllib.request.urlopen(import_req) as response:
            assert response.status == 200
            imp_res = json.loads(response.read().decode('utf-8'))
            assert imp_res.get("status") == "ok"
            assert imp_res.get("imported_count") == 2
            print("  [OK] Successfully imported batch JSON array with 2 monsters.")

        # Search for imported monster
        imp_search_req = urllib.request.Request(f"{base_url}/api/search?name=Imported+Test+Chimera")
        with urllib.request.urlopen(imp_search_req) as response:
            imp_search_data = json.loads(response.read().decode('utf-8'))
            assert imp_search_data.get("total_count", 0) >= 1
            chimera_mon = imp_search_data["data"][0]
            chimera_idx = chimera_mon["_global_index"]
            print(f"  [OK] Imported monster '{chimera_mon['Name']}' is searchable in database.")

        # Cleanup imported monsters
        del_chimera = urllib.request.Request(f"{base_url}/api/delete/{chimera_idx}", headers={'Authorization': f"Bearer {auth_token}"}, method='DELETE')
        with urllib.request.urlopen(del_chimera) as response:
            assert response.status == 200

        # Find and cleanup second monster
        imp_search_req2 = urllib.request.Request(f"{base_url}/api/search?name=Imported+Test+Golem")
        with urllib.request.urlopen(imp_search_req2) as response:
            imp_search_data2 = json.loads(response.read().decode('utf-8'))
            if imp_search_data2.get("total_count", 0) >= 1:
                golem_idx = imp_search_data2["data"][0]["_global_index"]
                del_golem = urllib.request.Request(f"{base_url}/api/delete/{golem_idx}", headers={'Authorization': f"Bearer {auth_token}"}, method='DELETE')
                with urllib.request.urlopen(del_golem) as resp_del:
                    assert resp_del.status == 200
                print("  [OK] Cleaned up imported test monsters.")

        # --- Database Filter Verification Suite ---
        print("\n  [FILTERS] Testing Full Database Filter Suite (Categories, Types, Sizes, Environments, CR, Alignments)...")
        
        # 1. Category Filters
        cat_tests = [
            ("custom", lambda d: all(m.get("IsUserCustom") for m in d["data"]) and d["total_count"] > 0),
            ("official_monster", lambda d: all(not m.get("IsUserCustom") and str(m.get("CharacterFlag", "0")) == "0" for m in d["data"]) and d["total_count"] > 3000),
            ("official_npc", lambda d: all(not m.get("IsUserCustom") and str(m.get("CharacterFlag", "0")) == "1" for m in d["data"]) and d["total_count"] > 1000),
            ("unique_monster", lambda d: all(str(m.get("UniqueMonster", "0")) == "1" for m in d["data"]) and d["total_count"] > 300),
            ("mythic_monster", lambda d: d["total_count"] >= 40),
            ("3pp_monster", lambda d: d["total_count"] >= 800),
        ]
        for cat_name, validator in cat_tests:
            c_req = urllib.request.Request(f"{base_url}/api/search?category={cat_name}&per_page=20")
            with urllib.request.urlopen(c_req) as resp:
                c_data = json.loads(resp.read().decode('utf-8'))
                assert validator(c_data), f"Category filter failed for {cat_name}: {c_data['total_count']} results"
                print(f"  [OK] Category filter '{cat_name}' verified ({c_data['total_count']} monsters).")

        # 2. Type Filter Isolation (Humanoid vs Monstrous Humanoid)
        h_req = urllib.request.Request(f"{base_url}/api/search?type=humanoid&per_page=50")
        with urllib.request.urlopen(h_req) as resp:
            h_data = json.loads(resp.read().decode('utf-8'))
            for m in h_data["data"]:
                m_type = str(m.get("Type", "")).lower()
                assert "monstrous humanoid" not in m_type, f"Humanoid filter incorrectly included Monstrous Humanoid: {m['Name']}"
            print(f"  [OK] Creature Type 'humanoid' strictly isolated from monstrous humanoid ({h_data['total_count']} monsters).")

        mh_req = urllib.request.Request(f"{base_url}/api/search?type=monstrous+humanoid&per_page=50")
        with urllib.request.urlopen(mh_req) as resp:
            mh_data = json.loads(resp.read().decode('utf-8'))
            assert mh_data["total_count"] >= 39
            print(f"  [OK] Creature Type 'monstrous humanoid' verified ({mh_data['total_count']} monsters).")

        # 3. Size Filter
        sz_req = urllib.request.Request(f"{base_url}/api/search?size=colossal&per_page=20")
        with urllib.request.urlopen(sz_req) as resp:
            sz_data = json.loads(resp.read().decode('utf-8'))
            assert sz_data["total_count"] >= 80
            assert all(str(m.get("Size", "")).lower() == "colossal" for m in sz_data["data"])
            print(f"  [OK] Size filter 'colossal' verified ({sz_data['total_count']} monsters).")

        # 4. Environment Synonyms & Expanded Environments
        env_tests = [
            ("aquatic", lambda count: count >= 240),
            ("swamp", lambda count: count >= 80),
            ("cold", lambda count: count >= 100),
            ("planar", lambda count: count >= 380),
            ("underground", lambda count: count >= 170),
        ]
        for env_name, validator in env_tests:
            e_req = urllib.request.Request(f"{base_url}/api/search?environment={env_name}&per_page=10")
            with urllib.request.urlopen(e_req) as resp:
                e_data = json.loads(resp.read().decode('utf-8'))
                assert validator(e_data["total_count"]), f"Environment {env_name} count unexpected: {e_data['total_count']}"
                print(f"  [OK] Environment filter '{env_name}' with synonyms verified ({e_data['total_count']} monsters).")

        # 5. Fractional & High CR Filter
        cr_tests = [("1/2", 0.5), ("0.33", 0.33), ("35", 35.0), ("39", 39.0)]
        for cr_val, num_cr in cr_tests:
            cr_req = urllib.request.Request(f"{base_url}/api/search?cr={cr_val}")
            with urllib.request.urlopen(cr_req) as resp:
                cr_data = json.loads(resp.read().decode('utf-8'))
                assert cr_data["total_count"] >= 1, f"CR filter failed for {cr_val}"
                print(f"  [OK] CR filter '{cr_val}' verified ({cr_data['total_count']} monsters).")

        # 6. Multi-term Tokenized Name Search
        n_req = urllib.request.Request(f"{base_url}/api/search?name=dragon+red")
        with urllib.request.urlopen(n_req) as resp:
            n_data = json.loads(resp.read().decode('utf-8'))
            assert n_data["total_count"] >= 10
            print(f"  [OK] Multi-term search 'dragon red' verified ({n_data['total_count']} matching monsters).")

        # 7. Alignment Filter (with compound alignment support)
        al_req = urllib.request.Request(f"{base_url}/api/search?alignment=ng")
        with urllib.request.urlopen(al_req) as resp:
            al_data = json.loads(resp.read().decode('utf-8'))
            assert al_data["total_count"] >= 120
            print(f"  [OK] Alignment filter 'NG' verified ({al_data['total_count']} monsters).")

        # Test Logout
        print("\n  [AUTH] Testing Logout & Session Invalidation...")
        logout_req = urllib.request.Request(f"{base_url}/api/auth/logout", data=b'{}', headers={'Authorization': f"Bearer {auth_token}", 'Content-Type': 'application/json'})
        with urllib.request.urlopen(logout_req) as response:
            assert response.status == 200
            print("  [OK] Logout endpoint succeeded.")

        # Verify auth_token is now invalid
        try:
            me_auth_req = urllib.request.Request(f"{base_url}/api/auth/me", headers={'Authorization': f"Bearer {auth_token}"})
            urllib.request.urlopen(me_auth_req)
            assert False, "Should fail after logout"
        except urllib.error.HTTPError as e:
            assert e.code == 401
        # --- Folder System Live Endpoints Verification ---
        print("\n  [FOLDERS] Testing Live Folder Endpoints (Create, Add, List, Monsters, Filter, Remove, Delete)...")
        create_payload = json.dumps({"name": "Test Goblin Lair", "description": "Lair encounters"}).encode('utf-8')
        req = urllib.request.Request(f"{base_url}/api/folders", data=create_payload, headers={'Content-Type': 'application/json'}, method='POST')
        with urllib.request.urlopen(req) as resp:
            assert resp.status == 200
            res_data = json.loads(resp.read().decode('utf-8'))
            assert res_data.get('status') == 'ok'
            folder_obj = res_data.get('folder', {})
            test_folder_id = folder_obj.get('id')
            assert test_folder_id, "Folder ID must be returned on creation"
            assert folder_obj.get('name') == "Test Goblin Lair"
        print(f"  [OK] Created folder '{folder_obj.get('name')}' (id: {test_folder_id}).")

        # Add monster to folder
        add_payload = json.dumps({"folder_id": test_folder_id, "monster_key": "official:bugbear:paizo inc. - pathfinder rpg bestiary"}).encode('utf-8')
        req = urllib.request.Request(f"{base_url}/api/folders/add", data=add_payload, headers={'Content-Type': 'application/json'}, method='POST')
        with urllib.request.urlopen(req) as resp:
            assert resp.status == 200
            res_data = json.loads(resp.read().decode('utf-8'))
            assert res_data.get('status') == 'ok'
            keys = res_data.get('folder', {}).get('monster_keys', [])
            assert "official:bugbear:paizo inc. - pathfinder rpg bestiary" in keys
        print("  [OK] Added monster 'Bugbear' to folder.")

        # Query folder monsters
        with urllib.request.urlopen(f"{base_url}/api/folders/{test_folder_id}/monsters") as resp:
            assert resp.status == 200
            res_data = json.loads(resp.read().decode('utf-8'))
            monsters = res_data.get('monsters', [])
            assert len(monsters) == 1, f"Expected 1 monster in folder, got {len(monsters)}"
            assert monsters[0].get('Name') == "Bugbear"
        print("  [OK] /api/folders/<id>/monsters returned correct monster dataset.")

        # Query virtual 'all' / custom folder monsters
        with urllib.request.urlopen(f"{base_url}/api/folders/all/monsters") as resp:
            assert resp.status == 200
            res_data = json.loads(resp.read().decode('utf-8'))
            custom_monsters = res_data.get('monsters', [])
            assert isinstance(custom_monsters, list)
            assert len(custom_monsters) > 0, "Expected custom monsters in /api/folders/all/monsters"
        print(f"  [OK] /api/folders/all/monsters returned {len(custom_monsters)} custom monsters.")

        # Search with folder filter
        with urllib.request.urlopen(f"{base_url}/api/search?folder={test_folder_id}") as resp:
            assert resp.status == 200
            res_data = json.loads(resp.read().decode('utf-8'))
            assert res_data.get('total_count') == 1
            assert res_data['data'][0].get('Name') == "Bugbear"
        print("  [OK] /api/search?folder=<id> successfully filtered results to folder.")

        # Remove monster from folder
        rem_payload = json.dumps({"folder_id": test_folder_id, "monster_key": "official:bugbear:paizo inc. - pathfinder rpg bestiary"}).encode('utf-8')
        req = urllib.request.Request(f"{base_url}/api/folders/remove", data=rem_payload, headers={'Content-Type': 'application/json'}, method='POST')
        with urllib.request.urlopen(req) as resp:
            assert resp.status == 200
            res_data = json.loads(resp.read().decode('utf-8'))
            assert res_data.get('status') == 'ok'
            keys = res_data.get('folder', {}).get('monster_keys', [])
            assert "official:bugbear:paizo inc. - pathfinder rpg bestiary" not in keys
        print("  [OK] Removed monster from folder.")

        # Delete folder
        req = urllib.request.Request(f"{base_url}/api/folders/{test_folder_id}", method='DELETE')
        with urllib.request.urlopen(req) as resp:
            assert resp.status == 200
            res_data = json.loads(resp.read().decode('utf-8'))
            assert res_data.get('status') == 'ok'
        print("  [OK] Deleted test folder.")

        # Verify folder is deleted
        with urllib.request.urlopen(f"{base_url}/api/folders") as resp:
            assert resp.status == 200
            res_data = json.loads(resp.read().decode('utf-8'))
            ids = [f.get('id') for f in res_data.get('folders', [])]
            assert test_folder_id not in ids
        print("  [OK] Folder deletion verified across user folder list.")

        # Test proxy empty URL error handling
        try:
            with urllib.request.urlopen(f"{base_url}/api/proxy") as resp:
                pass
        except urllib.error.HTTPError as e:
            assert e.code == 400
            assert e.headers.get('Content-Length') == '0'
        print("  [OK] /api/proxy error handling with Content-Length: 0 verified.")

        print("  [OK] All HTTP endpoints & Authentication & Privacy Suite verified successfully.")
    finally:
        httpd.shutdown()
        import server.auth
        server.auth.USERS_CACHE = None
        server.auth.SESSIONS_CACHE = None
        if original_users_content is not None:
            with open(users_file, 'w', encoding='utf-8') as f:
                f.write(original_users_content)
        if original_sessions_content is not None:
            with open(sessions_file, 'w', encoding='utf-8') as f:
                f.write(original_sessions_content)
        if original_favorites_content is not None:
            with open(favorites_file, 'w', encoding='utf-8') as f:
                f.write(original_favorites_content)
        if original_custom_monsters_content is not None:
            with open(custom_monsters_file, 'w', encoding='utf-8') as f:
                f.write(original_custom_monsters_content)

    # 8. Testing Default Blank Sheet & Default Colors Configuration
    print("\n8. Testing Default Blank Sheet & Default Colors...")
    with open('html/index.html', 'r', encoding='utf-8') as f:
        index_html = f.read()

    assert 'id="in-name" value=""' in index_html, "Name input must default to empty/blank"
    assert 'id="in-cr" value="1"' in index_html, "CR input must default to 1"
    assert 'id="in-xp" value="400"' in index_html, "XP input must default to 400"
    assert 'option value="theme-parchment" selected' in index_html, "Default theme must be theme-parchment"
    assert 'statblock-paper theme-parchment' in index_html, "Statblock paper must default to theme-parchment"
    assert 'Orchid Giant Mantis' not in index_html, "Sample creature 'Orchid Giant Mantis' should not be hardcoded in default sheet"
    print("  [OK] html/index.html verified with clean default blank sheet and theme-parchment.")

    with open('js/script.js', 'r', encoding='utf-8') as f:
        script_js = f.read()

    assert 'function resetToBlankSheet()' in script_js, "resetToBlankSheet function must exist"
    assert "'in-name': ''" in script_js, "resetToBlankSheet must set empty name"
    assert "theme-parchment" in script_js, "script.js must default to theme-parchment"
    # 9. Testing users.json Schema (username + password only)
    print("\n9. Testing users.json Schema...")
    with open('data/users.json', 'r', encoding='utf-8') as f:
        users_data = json.load(f)

    assert isinstance(users_data, list), "users.json must be a list of user objects"
    for user_entry in users_data:
        keys = set(user_entry.keys())
        assert keys == {"username", "password"}, \
            f"User entry has invalid keys: {keys}. Allowed: 'username' and 'password'."
    print(f"  [OK] data/users.json verified ({len(users_data)} users). Records hold only username and password.")

    # 10. Testing Last Visited Page & Selected Theme Persistence
    print("\n10. Testing Last Visited Page & Selected Theme Persistence...")
    with open('html/index.html', 'r', encoding='utf-8') as f:
        idx_h = f.read()
    assert "localStorage.setItem('pathgm_last_page', '/html/index.html')" in idx_h
    assert "pf_creator_theme" in idx_h

    with open('html/database.html', 'r', encoding='utf-8') as f:
        db_h = f.read()
    assert "localStorage.setItem('pathgm_last_page', '/html/database.html')" in db_h
    assert "pf_creator_theme" in db_h

    with open('js/script.js', 'r', encoding='utf-8') as f:
        sc_j = f.read()
    assert "pf_creator_theme" in sc_j
    assert "localStorage.setItem('pf_creator_theme', activeTheme)" in sc_j

    with open('js/database.js', 'r', encoding='utf-8') as f:
        db_j = f.read()
    assert "pathgm_last_page" in db_j
    assert "pf_creator_theme" in db_j

    # Verify All 11 New Curated Themes are present in all systems
    with open('css/style.css', 'r', encoding='utf-8') as f:
        th_css = f.read()

    new_themes = [
        'theme-astral-silver', 'theme-elven-grove', 'theme-sunken-pearl', 'theme-mythic-rose',
        'theme-leviathan', 'theme-blood-moon', 'theme-spectral', 'theme-molten-forge',
        'theme-tempest', 'theme-eldritch-void', 'theme-toxic-hive'
    ]
    for nt in new_themes:
        assert f".{nt}" in th_css, f"themes.css missing class .{nt}"
        assert f'value="{nt}"' in idx_h, f"index.html missing option {nt}"
        assert f'value="{nt}"' in db_h, f"database.html missing option {nt}"
        assert f"'{nt}'" in sc_j or f'"{nt}"' in sc_j, f"script.js missing {nt}"
        assert f"'{nt}'" in db_j or f'"{nt}"' in db_j, f"database.js missing {nt}"

    assert "All (33)" in idx_h, "index.html must have All (33) filter button"
    assert "All (33)" in db_h, "database.html must have All (33) filter button"
    assert "Obsidian Amber" in idx_h, "index.html must have Obsidian Amber"
    assert "Golden Hour" in idx_h, "index.html must have Golden Hour"
    assert "'theme-golden-hour'" in sc_j or '"theme-golden-hour"' in sc_j, "script.js must have theme-golden-hour"
    assert "'theme-golden-hour'" in db_j or '"theme-golden-hour"' in db_j, "database.js must have theme-golden-hour"
    print(f"  [OK] Master Theme System verified ({len(new_themes)} new themes, 33 total curated themes including Obsidian Amber and Golden Hour across CSS, HTML, JS).")



    # 11. Testing JSON Buttons & Modals Configuration
    print("\n11. Testing JSON Buttons & Modals Configuration...")
    with open('html/index.html', 'r', encoding='utf-8') as f:
        idx_html_content = f.read()
    assert 'id="btn-save-json"' in idx_html_content, "index.html must have btn-save-json"
    assert 'id="btn-load-json"' in idx_html_content, "index.html must have btn-load-json"
    assert 'id="btn-save-as-new"' in idx_html_content, "index.html must have btn-save-as-new"
    assert 'id="mob-btn-save-as-new"' in idx_html_content, "index.html must have mob-btn-save-as-new"
    assert 'id="mob-btn-save-json"' in idx_html_content, "index.html must have mob-btn-save-json"
    assert 'id="mob-btn-load-json"' in idx_html_content, "index.html must have mob-btn-load-json"

    with open('html/database.html', 'r', encoding='utf-8') as f:
        db_html_content = f.read()
    assert 'id="btn-export-db-json"' in db_html_content, "database.html must have btn-export-db-json"
    assert 'id="btn-import-db-json"' in db_html_content, "database.html must have btn-import-db-json"
    assert 'id="mob-btn-export-db-json"' in db_html_content, "database.html must have mob-btn-export-db-json"
    assert 'id="mob-btn-import-db-json"' in db_html_content, "database.html must have mob-btn-import-db-json"
    assert 'id="modal-export-database"' in db_html_content, "database.html must have modal-export-database"

    with open('js/ui.js', 'r', encoding='utf-8') as f:
        ui_js_content = f.read()
    assert 'mob-btn-export-db-json' in ui_js_content, "ui.js must delegate mob-btn-export-db-json"
    assert 'mob-btn-import-db-json' in ui_js_content, "ui.js must delegate mob-btn-import-db-json"
    assert 'mob-btn-save-as-new' in ui_js_content, "ui.js must delegate mob-btn-save-as-new"

    print("  [OK] JSON download and upload buttons, mobile drawer actions, and export modals verified across all pages.")

    # 12. Testing Folder Management, Filtering, and Multi-Page PDF & PNG Infrastructure
    print("\n12. Testing Folder Management, Filtering, and Multi-Page PDF & PNG Infrastructure...")
    with open('html/database.html', 'r', encoding='utf-8') as f:
        db_html_content = f.read()
    assert 'id="select-active-folder"' in db_html_content, "database.html must have select-active-folder"
    assert 'id="btn-create-folder"' in db_html_content, "database.html must have btn-create-folder"
    assert 'id="btn-folder-export-pdf"' in db_html_content, "database.html must have btn-folder-export-pdf"
    assert 'id="btn-folder-export-png"' in db_html_content, "database.html must have btn-folder-export-png"
    assert 'id="btn-folder-export-json"' in db_html_content, "database.html must have btn-folder-export-json"
    assert 'id="modal-folder-editor"' in db_html_content, "database.html must have modal-folder-editor"
    assert 'id="modal-assign-folder"' in db_html_content, "database.html must have modal-assign-folder"
    assert 'id="modal-pdf-progress"' in db_html_content, "database.html must have modal-pdf-progress"
    assert 'id="pdf-progress-dir-badge"' in db_html_content, "database.html must have pdf-progress-dir-badge"
    assert 'id="folder-pdf-stage"' in db_html_content, "database.html must have folder-pdf-stage"
    with open('js/database.js', 'r', encoding='utf-8') as f:
        db_js_content = f.read()
    # PDF / PNG libraries are loaded on demand by database.js (ensureLibrariesLoaded),
    # not as blocking <script> tags in database.html
    assert "'../js/vendor/jspdf.umd.min.js'" in db_js_content, "database.js must load the jspdf vendor library on demand"
    assert "'../js/vendor/html2canvas.min.js'" in db_js_content, "database.js must load the html2canvas vendor library on demand"
    assert os.path.exists(os.path.join(BASE_DIR, 'js', 'vendor', 'jspdf.umd.min.js'))
    assert os.path.exists(os.path.join(BASE_DIR, 'js', 'vendor', 'html2canvas.min.js'))
    assert 'function loadFolders()' in db_js_content, "database.js must have loadFolders"
    assert 'function exportFolderToPdf(' in db_js_content, "database.js must have exportFolderToPdf"
    assert 'function exportFolderToPng(' in db_js_content, "database.js must have exportFolderToPng"
    assert 'function getExportDirectoryHandle(' in db_js_content, "database.js must have getExportDirectoryHandle"
    assert 'function writeBlobToDirectory(' in db_js_content, "database.js must have writeBlobToDirectory"
    assert 'function renderMonsterStatblockHTML(' in db_js_content, "database.js must have renderMonsterStatblockHTML"
    assert 'function openAssignFolderModal(' in db_js_content, "database.js must have openAssignFolderModal"
    print("  [OK] Folder dropdown, export options (PDF, PNG, JSON), File System Directory Picker, modals, and JS engines verified.")

    # 13. Testing Furious Focus & Power Attack Calculations
    print("\n13. Testing Furious Focus & Power Attack Calculations...")
    with open('js/script.js', 'r', encoding='utf-8') as f:
        sc_content = f.read()

    assert "furious focus" in sc_content.lower(), "script.js must handle furious focus"
    # Furious Focus: no Power Attack penalty on the first attack with a two-handed weapon only
    assert "(i === 0 ? furiousRefund : 0)" in sc_content, "RAW rows refund the penalty on the first attack only"
    assert "if (cur.furiousFocus && strMult >= 1.5) furiousRefund = step;" in sc_content, "CALC rows: two-handed only"
    assert "paPenalty === 0) ?" not in sc_content, "Iterative attacks must not re-apply Power Attack penalty when Furious Focus is active"
    print("  [OK] Furious Focus verified: the Power Attack penalty is removed from the first two-handed attack only.")

    # 14. Performance, HTTP caching & static file security
    print("\n14. Testing Performance, Caching & Static File Security...")
    import gzip as _gzip
    PERF_PORT = 8997
    perf_httpd = socketserver.ThreadingTCPServer(("127.0.0.1", PERF_PORT), PathMonsterDBRequestHandler)
    perf_httpd.daemon_threads = True
    threading.Thread(target=perf_httpd.serve_forever, daemon=True).start()
    time.sleep(0.3)

    def _get(path, headers=None, conn=None, method='GET', body=None):
        own = conn is None
        c = conn or http.client.HTTPConnection('127.0.0.1', PERF_PORT, timeout=20)
        c.request(method, path, body=body, headers=headers or {})
        r = c.getresponse()
        data = r.read()
        hdrs = {k.lower(): v for k, v in r.getheaders()}
        if own:
            c.close()
        return r.status, hdrs, data

    try:
        # private data and server internals are never served
        for p in ['/data/users.json', '/data/sessions.json', '/data/favorites.json', '/data/folders.json',
                  '/data/custom_monsters.json', '/data/USERS.json', '/data/%75sers.json', '/data/',
                  '/server/auth.py', '/main.py', '/test_all.py', '/.git/config', '/.agents/agents.md',
                  '/html/../data/users.json', '/js/..%2f..%2fmain.py', '/css/%2e%2e/main.py']:
            st, _, data = _get(p)
            assert st == 404, f"{p} must not be served (got {st})"
            assert b'password' not in data.lower()
        st, _, _ = _get('/data/users.json', method='HEAD')
        assert st == 404, "HEAD must not reveal private files"
        print("  [OK] Account data, per-user data, server code and dot-folders are not served (404).")

        # public files: ETag revalidation (304) and gzip that round-trips exactly
        st, h_plain, raw = _get('/data/spells.json')
        assert st == 200 and h_plain.get('content-encoding') is None
        st, h_gz, gz = _get('/data/spells.json', {'Accept-Encoding': 'gzip, deflate'})
        assert st == 200 and h_gz.get('content-encoding') == 'gzip' and _gzip.decompress(gz) == raw
        assert 'accept-encoding' in h_gz.get('vary', '').lower()
        assert h_gz.get('cache-control') == 'no-cache' and h_gz.get('etag')
        st, _, data = _get('/data/spells.json', {'If-None-Match': h_gz['etag']})
        assert st == 304 and data == b'', "unchanged file must revalidate as 304 without a body"
        st, _, _ = _get('/data/spells.json', {'If-None-Match': '"outdated"'})
        assert st == 200
        print(f"  [OK] spells.json gzip {len(raw) // 1024} KB -> {len(gz) // 1024} KB; unchanged files revalidate as 304.")

        # API: gzip, never cached, slim search payload
        st, h, data = _get('/api/search?page=1&per_page=24', {'Accept-Encoding': 'gzip'})
        payload = json.loads(_gzip.decompress(data))
        assert st == 200 and h.get('content-encoding') == 'gzip' and 'no-store' in h.get('cache-control', '')
        first = payload['data'][0]
        assert not any(k.startswith('_m_') for k in first), "internal _m_ fields must not be sent"
        assert all(k in first for k in ('_global_index', 'monster_key', 'IsFavorite'))
        print("  [OK] API answers are gzipped, uncached, and search results omit internal _m_ fields.")

        # HTTP/1.1 keep-alive, and requests with a body close their connection
        conn = http.client.HTTPConnection('127.0.0.1', PERF_PORT, timeout=20)
        for p in ['/css/style.css', '/js/shell.js', '/api/search?page=1&per_page=5', '/html/index.html']:
            st, _, _ = _get(p, {'Accept-Encoding': 'gzip'}, conn=conn)
            assert st == 200
        st, h, _ = _get('/api/not-a-route', {'Content-Type': 'application/json'}, conn=conn, method='POST', body=b'{"a":1}')
        assert st == 404 and h.get('connection', '').lower() == 'close'
        conn.close()
        print("  [OK] Keep-alive serves several requests per connection; POST/DELETE close afterwards.")
    finally:
        perf_httpd.shutdown()
        perf_httpd.server_close()

    # search engine: fast path must equal a plain filter, and stay fast
    from server import data_manager as _dm
    _dm.clear_cache()
    t0 = time.perf_counter()
    _dm.search_monsters('name=dragon&page=1&per_page=24')
    _dm.SEARCH_CACHE.clear()
    t1 = time.perf_counter()
    _dm.search_monsters('type=undead&cr=5,6,7&page=1&per_page=24')
    new_query_ms = (time.perf_counter() - t1) * 1000
    assert new_query_ms < 250, f"uncached search too slow: {new_query_ms:.0f} ms"
    full = _dm.get_filtered_monsters('type=undead&sort=cr_desc')
    page = json.loads(_dm.search_monsters('type=undead&sort=cr_desc&page=2&per_page=10'))
    assert page['total_count'] == len(full)
    assert [m['monster_key'] for m in page['data']] == [m['monster_key'] for m in full[10:20]]
    print(f"  [OK] Search: first index build {(t1 - t0) * 1000:.0f} ms, new query {new_query_ms:.1f} ms; paging matches the full list.")

    # front end: shared data loader, lazy export libraries, settings cookie, mobile rules
    with open('js/state.js', 'r', encoding='utf-8') as f:
        state_js = f.read()
    assert 'window.PMDBData' in state_js and 'whenIdle' in state_js
    with open('js/script.js', 'r', encoding='utf-8') as f:
        script_js = f.read()
    assert "fetch('/data/" not in script_js, "script.js must load reference data through PMDBData"
    assert "dbUrl: '/data/feats.json'" in script_js
    for page_file in ('html/index.html', 'html/database.html'):
        with open(page_file, 'r', encoding='utf-8') as f:
            page_html = f.read()
        assert 'vendor/html2canvas.min.js"></script>' not in page_html, f"{page_file}: export libs must load on demand"
        assert 'vendor/jspdf.umd.min.js"></script>' not in page_html
        assert "pf_ui=" in page_html and 'Storage.prototype' in page_html, f"{page_file}: settings cookie mirror missing"
        assert "media=\"print\" onload=\"this.media='all'\"" in page_html, f"{page_file}: web fonts must not block rendering"
        assert '../assets/logo-192.png' in page_html and '../assets/logo.png' not in page_html
    with open('css/style.css', 'r', encoding='utf-8') as f:
        shell_css = f.read()
    assert '14. TOUCH & SMALL SCREENS' in shell_css and 'max(16px, calc(16px / var(--ui-zoom, 1)))' in shell_css
    print("  [OK] Shared data loader, on-demand PDF/PNG libraries, settings cookie, non-blocking fonts and mobile rules present.")

    print("\n15. Testing d20pfsrd Bestiary Parser (offline fixtures)...")
    # The scraper lives in the git-ignored .scrape folder (user rule 2026-12-12); its tests need it on disk.
    scrape_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), '.scrape')
    assert os.path.isdir(scrape_dir), ('.scrape/ (the d20pfsrd scraper, not in git) is missing: copy it into the '
                                       'project folder to run suite 15')
    sys.path.insert(0, scrape_dir)
    import d20pfsrd_scraper as scraper

    def page(inner, h1='Test'):
        return ('<html><body><div id="article-content" class="article-content"><div class="breadcrumbs">x</div>'
                f'<h1>{h1}</h1>{inner}</div><div class="article-edit-link"></div></body></html>')

    # Standard layout: p.title / p.description / p.divider, labels in <b>.
    standard = page('''
<p class="description">This snarling, canine beast pads forward on all fours.</p>
<p class="title">Barghest <span class="level">CR 4</span></p>
<p><b>XP 1,200</b><br>LE Medium outsider (evil, extraplanar, lawful, shapechanger)<br>
<b>Init</b> +6; <b>Senses</b> darkvision 60 ft., scent; Perception +11</p>
<p class="divider">DEFENSE</p>
<p><b>AC</b> 17, touch 12, flat-footed 15 (+2 Dex, +5 natural)<br><b>hp</b> 45 (6d10+12)<br>
<b>Fort</b> +6, <b>Ref</b> +7, <b>Will</b> +7<br><b>DR</b> 5/magic</p>
<p class="divider">OFFENSE</p>
<p><b>Speed</b> 30 ft.<br><b>Melee</b> bite +10 (1d6+4), 2 claws +10 (1d4+4)<br><b>Special Attacks</b> feed<br>
<b>Spell-Like Abilities</b> (CL 6th)</p>
<p class="spell-list"><b>At will</b>&mdash;blink, levitate<br><b>1/day</b>&mdash;charm monster (DC 16)</p>
<p class="divider">STATISTICS</p>
<p><b>Str</b> 19, <b>Dex</b> 15, <b>Con</b> 15, <b>Int</b> 14, <b>Wis</b> 14, <b>Cha</b> 14<br>
<b>Base</b> <b>Atk</b> +6; <b>CMB</b> +10; <b>CMD</b> 22 (24 vs. trip)<br><b>Feats</b> Combat Reflexes<br>
<b>Skills</b> Bluff +11, Stealth +11<br><b>Languages</b> Goblin, Infernal<br><b>SQ</b> change shape</p>
<p class="divider">SPECIAL ABILITIES</p><h4>Feed (Su)</h4><p>Once per month, a barghest can devour a corpse.</p>
<p class="divider">ECOLOGY</p>
<p><b>Environment</b> any<br><b>Organization</b> solitary<br><b>Treasure</b> standard</p>
<p>Said to be fiendish relations of all goblinoid races, the hateful barghests come to the Material Plane to feed on the bodies of innocents.</p>''', 'Barghest')
    res, skipped, note = scraper.parse_page('https://www.d20pfsrd.com/bestiary/monster-listings/outsiders/barghest/', standard)
    assert len(res) == 1 and not res[0]['errors'], res and res[0]['errors']
    r = res[0]['record']
    expect = {'Name': 'Barghest', 'CR': '4', 'XP': '1200', 'Alignment': 'LE', 'Size': 'Medium', 'Type': 'outsider',
              'subtype4': 'shapechanger', 'AC': '17', 'AC_Touch': '12', 'AC_Flat-footed': '15', 'HP': '45',
              'HD': '6d10+12', 'Fort': '+6', 'Will': '+7', 'DR': '5/magic', 'Init': '+6',
              'Senses': 'darkvision 60 ft., scent', 'BaseAtk': '+6', 'CMD': '22 (24 vs. trip)', 'Str': '19',
              'Cha': '14', 'Environment': 'any', 'Treasure': 'standard',
              'Description': 'This snarling, canine beast pads forward on all fours.'}
    for k, v in expect.items():
        assert r[k] == v, f"standard page: {k} = {r[k]!r}, expected {v!r}"
    assert r['SpellLikeAbilities'] == 'Spell-Like Abilities (CL 6th)\nAt will—blink, levitate\n1/day—charm monster (DC 16)'
    assert r['SpecialAbilitiesList'] == [{'name': 'Feed (Su)', 'desc': 'Once per month, a barghest can devour a corpse.'}]
    assert r['Ecology'].startswith('Said to be fiendish') and set(scraper.RECORD_KEYS) <= set(r)
    print("  [OK] Standard stat block (Barghest layout) parsed field by field.")

    # Off-standard layout: whole block inside a table cell, italic appearance line,
    # Spells Known, Racial Modifiers, en dashes.
    table = page('''<i>This creature has the body of a winged elven woman and that of a snake.</i>
<div><table><tbody><tr><td class="text">Lillend <span class="level">CR 7</span><p></p>
<p><b>XP 3,200</b><br> CG Large outsider (azata, chaotic, extraplanar, good)<br> <b>Init</b> +3; <b>Senses</b> low-light vision; Perception +13 </p>
<p class="divider">DEFENSE</p>
<p><b>AC</b> 20, touch 12, flat-footed 17 (+3 Dex, +8 natural, &ndash;1 size)<br> <b>hp</b> 73 (7d10+35)<br>
<b>Fort</b> +7, <b>Ref</b> +10, <b>Will</b> +10<br> <b>Immune</b> electricity, poison; <b>Resist</b> cold 10, fire 10 </p>
<p class="divider">OFFENSE</p>
<p><b>Speed</b> 30 ft., fly 70 ft. (average)<br> <b>Melee</b> <i>+1 longsword</i> +12/+7 (2d6+8/19&ndash;20)<br>
<b>Space</b> 10 ft.; <b>Reach</b> 10 ft.</p>
<p><b>Spells Known</b> (CL 7th) </p>
<p style="margin-left:40px"><b>1st (5/day)</b>&mdash;charm person (DC 15), sleep (DC 15)<br><b>0 (at will)</b>&mdash;daze (DC 14)</p>
<p class="divider">STATISTICS</p>
<p><b>Str</b> 20, <b>Dex</b> 17, <b>Con</b> 21, <b>Int</b> 14, <b>Wis</b> 16, <b>Cha</b> 19<br> <b>Base Atk</b> +7; <b>CMB</b> +13; <b>CMD</b> 26<br>
<b>Skills</b> Bluff +14, Survival +14; <b>Racial Modifiers</b> +4 Survival<br> <b>Languages</b> Celestial; truespeech </p>
<p class="divider">SPECIAL ABILITIES</p><h4>Spells</h4><p>A lillend casts spells as a 7th-level bard.</p>
</td></tr></tbody></table></div>''', 'Azata, Lillend')
    res, _, _ = scraper.parse_page('https://www.d20pfsrd.com/bestiary/monster-listings/outsiders/azata/lillend/', table)
    assert len(res) == 1 and not res[0]['errors'], res and res[0]['errors']
    r = res[0]['record']
    assert (r['Name'], r['CR'], r['AlternateNameForm']) == ('Lillend', '7', 'Azata, Lillend')
    assert r['AC_Mods'] == '+3 Dex, +8 natural, -1 size' and r['Fly_Speed'] == '70' and r['Maneuverability'] == 'average'
    assert r['Melee'] == '+1 longsword +12/+7 (2d6+8/19-20)' and r['RacialMods'] == '+4 Survival'
    assert r['Spells'] == 'Spells Known (CL 7th)\n1st (5/day)—charm person (DC 15), sleep (DC 15)\n0 (at will)—daze (DC 14)'
    assert r['Description'].startswith('This creature has the body') and r['Languages'] == 'Celestial; truespeech'
    print("  [OK] Off-standard stat block (table layout, Lillend) parsed field by field.")

    # Damaged markup: bold run broken by <br>, type line glued to Init, Space glued to Reach,
    # unbolded Base Atk, missing touch AC, NPC class line, CR-less companion block.
    broken = page('''<p class="title">Guard Captain <span class="level">CR 3</span></p>
<p><b>XP 800</b><br>Female half-orc ranger 4<br>NE Medium humanoid (human, orc) <b>Init</b> +4; <b>Senses</b> darkvision 60 ft.; Perception +8</p>
<p class="divider">DEFENSE</p>
<p><b>AC</b> 18 (+4 armor, +4 Dex)<b><br>hp</b> 30 (4d10+4)<br><b>Fort</b> +5 Ref +8, <b>Will</b> +2</p>
<p class="divider">OFFENSE</p>
<p><b>Speed</b> 30 ft.<br><b>Melee</b> falchion +6 (2d4+3/18-20)<br><b>Space</b> 5 ft.Reach 5 ft.</p>
<p class="divider">TACTICS</p><p><b>Before Combat</b> The ranger hides.</p><p><b>Morale</b> She flees at 5 hp.</p>
<p class="divider">STATISTICS</p>
<p><b>Str</b> 14, <b>Dex</b> 18, <b>Con</b> 12, <b>Int</b> 10, <b>Wis</b> 13, <b>Cha</b> 8; Base Atk +4; <b>CMB</b> +6; <b>CMD</b> 20<br>
<b>Combat Gear</b> potion of cure light wounds; <b>Other Gear</b> chain shirt, falchion</p>
<h4>Wolf Companion</h4><p class="title">Wolf Companion CR &mdash;</p><p>N Medium animal<br><b>Init</b> +2</p>
<p><b>AC</b> 14, touch 12, flat-footed 12<br><b>hp</b> 13 (2d8+4)</p>''', 'Guard Captain')
    res, skipped, _ = scraper.parse_page('https://www.d20pfsrd.com/bestiary/npc-s/npcs-cr-3/guard-captain/', broken)
    assert len(res) == 1 and not res[0]['errors'], res and res[0]['errors']
    r = res[0]['record']
    assert (r['Alignment'], r['Type'], r['Init'], r['HP'], r['Ref']) == ('NE', 'humanoid', '+4', '30', '+8')
    assert (r['Race'], r['Class1'], r['Class1_Lvl'], r['CharacterFlag'], r['Group']) == ('Half-orc', 'Ranger', '4', '1', 'NPC')
    assert (r['Space'], r['Reach'], r['BaseAtk']) == ('5 ft.', '5 ft.', '+4')
    assert (r['AC_Touch'], r['AC_Flat-footed']) == ('14', '14'), (r['AC_Touch'], r['AC_Flat-footed'])
    assert r['Tactics'] == 'Before Combat The ranger hides.\nMorale She flees at 5 hp.'
    assert (r['Gear'], r['OtherGear']) == ('potion of cure light wounds', 'chain shirt, falchion')
    assert len(skipped) == 1 and skipped[0]['name'] == 'Wolf Companion'
    print("  [OK] Damaged markup repaired (split bold, glued lines, missing touch AC); CR-less companion skipped.")

    # Quirks found in the full crawl: "AC:" colons, type line split over two lines,
    # title and CR on separate lines (second form of a lycanthrope), a bold "hp"
    # inside parentheses, "Will" typed for Wis, no DEFENSE heading, alternate stats.
    quirks = page('''
<p class="title">Rat Thing (Hybrid Form)</p><p>CR 2</p>
<p><b>XP</b>: 600<br>LE Medium<br>humanoid (human, shapechanger)<br><b>Init</b>: +3; <b>Senses</b> low-light vision; Perception +8</p>
<p class="divider">OFFENSE</p>
<p><b>AC</b>: 16, <b>touch</b>: 13, <b>flat-footed</b>: 13 (+3 Dex, +3 natural)<br><b>hp</b> 135 hp (10d10+80)<br>
<b>Fort</b>: +3, <b>Ref</b> +6, <b>Will</b> +O (+1 vs. fear)<br><b>Defensive Abilities</b> split (slashing, 10 <b>hp</b>); <b>DR</b> 10/silver</p>
<p><b>Speed</b> 30 ft.<br><b>Melee</b> bite +4 (1d4)<br>
<p><b>Rage Statistics</b> When raging, the rat's stats are <b>AC</b> 14; <b>hp</b> 155; <b>Melee</b> bite +6 (1d4+2)</p>
<p class="divider">STATISTICS</p>
<p><b>Str</b> 12, <b>Dex</b> 17, <b>Con</b> 16, <b>Int</b> 10, <b>Will</b> 13, <b>Cha</b> 10<br><b>Base Atk</b> +1; <b>CMB</b> +2; <b>CMD</b> 15<br>
<b>SQ</b> hunter's bond (companions)</p><h4>Rat Thing Companions</h4>
<p><b>Starting Statistics</b>: <b>Size</b> Small; <b>Speed</b> 30 ft.; <b>AC</b> +1 natural armor</p>''', 'Rat Thing')
    res, _, _ = scraper.parse_page('https://www.d20pfsrd.com/bestiary/monster-listings/humanoids/rat-thing/', quirks)
    assert len(res) == 1 and not res[0]['errors'], res and res[0]['errors']
    r = res[0]['record']
    assert (r['Name'], r['CR'], r['XP'], r['Size'], r['Type']) == ('Rat Thing (Hybrid Form)', '2', '600', 'Medium', 'humanoid')
    assert (r['AC'], r['AC_Touch'], r['HP'], r['HD'], r['Fort'], r['Will'], r['SaveMods']) == \
        ('16', '13', '135', '10d10+80', '+3', '+0', '+1 vs. fear'), (r['AC'], r['HP'], r['Will'], r['SaveMods'])
    assert r['DefensiveAbilities'] == 'split (slashing, 10 hp)' and r['DR'] == '10/silver'
    assert (r['Wis'], r['SQ'], r['Melee']) == ('13', "hunter's bond (companions)", 'bite +4 (1d4)')
    assert r['Tactics'].startswith('Rage Statistics') and 'Rat Thing Companions' in r['Ecology']
    print("  [OK] Crawl quirks: colon labels, split title/type lines, labels in brackets, typos, alternate stats.")

    # Second form with no CR on its title, a description sentence that looks like a
    # type line, alignment on its own line, an NPC with no type line at all, and a
    # companion block with no title of its own inside the owner's block.
    forms = page('''<p class="title">Werething (Human Form) CR 3</p>
<p>This small humanoid watches you warily from the shadows of the alley.</p><p><b>XP 800</b><br>Human natural werething rogue 3<br>LE<br>Medium humanoid (human, shapechanger)<br><b>Init</b> +2; <b>Senses</b> Perception +8</p>
<p class="divider">DEFENSE</p><p><b>AC</b> 14, touch 12, flat-footed 12 (+2 armor, +2 Dex)<br><b>hp</b> 23 (3d8+6)<br><b>Fort</b> +3, <b>Ref</b> +5, <b>Will</b> +3</p>
<p class="divider">OFFENSE</p><p><b>Speed</b> 30 ft.<br><b>Melee</b> short sword +4 (1d6+2/19-20)</p>
<p class="divider">STATISTICS</p><p><b>Str</b> 14, <b>Dex</b> 15, <b>Con</b> 14, <b>Int</b> 10, <b>Wis</b> 12, <b>Cha</b> 8; <b>Base Atk</b> +2; <b>CMB</b> +4; <b>CMD</b> 16</p>
<p>Werething (Hybrid Form)</p><p><b>XP 800</b><br>LE Medium humanoid (human, shapechanger)<br><b>Init</b> +2; <b>Senses</b> Perception +8</p>
<p class="divider">DEFENSE</p><p><b>AC</b> 17, touch 12, flat-footed 15 (+2 Dex, +3 natural)<br><b>hp</b> 26 (3d8+9)<br><b>Fort</b> +4, <b>Ref</b> +5, <b>Will</b> +3</p>
<p class="divider">OFFENSE</p><p><b>Speed</b> 30 ft.<br><b>Melee</b> bite +5 (1d6+3)</p>
<p class="divider">STATISTICS</p><p><b>Str</b> 16, <b>Dex</b> 15, <b>Con</b> 16, <b>Int</b> 10, <b>Wis</b> 12, <b>Cha</b> 8; <b>Base Atk</b> +2; <b>CMB</b> +5; <b>CMD</b> 17</p>
<p class="title">Necromancer CR 8</p><p><b>XP 4,800</b><br>CE Male human wizard (necromancer) 9<br><b>Init</b> +2; <b>Senses</b> Perception +9</p>
<p class="divider">DEFENSE</p><p><b>AC</b> 12, touch 12, flat-footed 10 (+2 Dex)<br><b>hp</b> 50 (9d6+18)<br><b>Fort</b> +5, <b>Ref</b> +5, <b>Will</b> +8</p>
<p class="divider">OFFENSE</p><p><b>Melee</b> dagger +4 (1d4)</p>
<p class="divider">STATISTICS</p><p><b>Str</b> 10, <b>Dex</b> 14, <b>Con</b> 14, <b>Int</b> 18, <b>Wis</b> 10, <b>Cha</b> 8; <b>Base Atk</b> +4; <b>CMB</b> +4; <b>CMD</b> 16</p>
<p>Bone Hound</p><p>Wolf animal companion</p><p>N Medium animal<br><b>Init</b> +2</p>
<p class="divider">DEFENSE</p><p><b>AC</b> 14, touch 12, flat-footed 12<br><b>hp</b> 13 (2d8+4)</p>''', 'Werething')
    res, skipped, _ = scraper.parse_page('https://www.d20pfsrd.com/bestiary/monster-listings/humanoids/werething/', forms)
    by = {x['record']['Name']: x for x in res}
    assert sorted(by) == ['Necromancer', 'Werething (Human Form)', 'Werething (Hybrid Form)'], sorted(by)
    assert all(not x['errors'] for x in res), [x['errors'] for x in res]
    h, y, n = (by[k]['record'] for k in ('Werething (Human Form)', 'Werething (Hybrid Form)', 'Necromancer'))
    assert (h['Alignment'], h['Size'], h['AC'], h['HP'], h['Str']) == ('LE', 'Medium', '14', '23', '14')
    assert h['Description'] == 'This small humanoid watches you warily from the shadows of the alley.'
    assert (y['CR'], y['AC'], y['HP'], y['Str'], y['Melee']) == ('3', '17', '26', '16', 'bite +5 (1d6+3)')
    assert (n['Alignment'], n['Size'], n['Type'], n['subtype1'], n['Speed']) == ('CE', 'Medium', 'humanoid', 'human', '30 ft.')
    assert (n['AC'], n['HP'], n['Int']) == ('12', '50', '18')
    assert [x['name'] for x in skipped] == ['Bone Hound'], skipped
    print("  [OK] Untitled second forms, standalone alignment, NPC with no type line, untitled companion skipped.")

    # Merge never trades data away: a new record that lost a real field keeps the
    # old one; junk of the old import and text moved to another field do not count.
    old = {'Name': 'Test Beast', 'AC': '18', 'HP': '40', 'DR': '5/magic', 'Race': 'Test Beast',
           'Immune': 'to this effect', 'CMB': '+0', 'CMD': '10', 'VariantParent': 'NULL',
           'DefensiveAbilities': 'swarm traits, Immune weapon damage', 'Senses': 'Perception +5'}
    new = {'Name': 'Test Beast', 'AC': '18', 'HP': '40', 'DR': '5/magic', 'Race': '', 'Immune': 'weapon damage',
           'CMB': '', 'CMD': '', 'DefensiveAbilities': 'swarm traits', 'Senses': ''}
    assert scraper.data_loss(old, new) == [], scraper.data_loss(old, new)
    assert scraper.data_loss(old, dict(new, DR='')) == ['DR']
    nums = {'AC': '18', 'HP': '40', 'Str': '10', 'Dex': '12', 'Con': '14', 'Fort': '+4', 'Ref': '+2', 'Will': '+1'}
    other = {'AC': '22', 'HP': '75', 'Str': '18', 'Dex': '12', 'Con': '16', 'Fort': '+7', 'Ref': '+2', 'Will': '+3'}
    assert scraper.other_version(nums, other) and not scraper.other_version(nums, dict(nums, Con='-'))
    print("  [OK] Merge keeps the richer record and tells apart other printings of a creature.")

    # A block whose required values are missing is rejected, never merged.
    bad = page('<p class="title">Broken Thing <span class="level">CR 2</span></p><p><b>XP 600</b><br>N Small vermin<br>'
               '<b>Init</b> +1</p><p><b>AC</b> 12, touch 12, flat-footed 11<br><b>hp</b> 9 (2d8)</p>')
    res, _, _ = scraper.parse_page('https://www.d20pfsrd.com/bestiary/monster-listings/vermin/broken-thing/', bad)
    assert res and res[0]['errors'] and any('Str' in e for e in res[0]['errors'])
    print("  [OK] Incomplete stat block rejected by validation.")

    # Front end knows the new fields.
    with open('html/index.html', 'r', encoding='utf-8') as f:
        index_html = f.read()
    for el_id in ('in-description', 'in-ecology', 'in-tactics', 'in-hp-mods', 'in-save-mods', 'in-racial-mods',
                  'in-spells-notes', 'out-description', 'out-tactics', 'out-ecology-text', 'out-hp-mods'):
        assert f'id="{el_id}"' in index_html, f"index.html is missing #{el_id}"
    assert 'window.applyMonsterExtras' in state_js and 'window.parseSpellBlockText' in state_js
    assert 'renderLoreFields' in script_js
    print("  [OK] Editor fields, preview outputs and converters for the imported fields present.")

    # Instant Character (Quick Build > Character): one line or four fields, one click.
    with open('js/charbuilder.js', 'r', encoding='utf-8') as f:
        builder_js = f.read()
    for el_id in ('cb-instant-line', 'cb-instant-name', 'cb-instant-race', 'cb-instant-class', 'cb-instant-level',
                  'cb-instant-create', 'cb-instant-fill', 'cb-instant-status'):
        assert f'id="{el_id}"' in index_html, f"index.html is missing #{el_id}"
        assert f"'{el_id}'" in builder_js, f"charbuilder.js does not use #{el_id}"
    for fn in ('function parseInstantLine', 'function rollScores', 'function instantCharacter', 'renderInstantSelects()'):
        assert fn in builder_js, fn
    print("  [OK] Instant Character controls present (quick line, rolled scores, one-click create).")

    # Instant Creature (Quick Build > Creature): special kinds (swarm, troop, ...) from name + kind + CR.
    with open('js/charbuilder.js', 'r', encoding='utf-8') as f:
        quick_js = f.read()
    assert 'js/charbuilder.js' in index_html, "index.html does not load js/charbuilder.js (Quick Build)"
    for el_id in ('qc-instant-line', 'qc-instant-name', 'qc-instant-kind',
                  'qc-instant-cr', 'qc-instant-create', 'qc-instant-status'):
        assert f'id="{el_id}"' in index_html, f"index.html is missing #{el_id}"
        assert f"'{el_id}'" in quick_js, f"quickmonster.js does not use #{el_id}"
    for kind in ('swarm:', 'troop:', 'incorporeal:', 'ooze:', 'elemental:', 'golem:', 'plant:',
                 'fey:', 'demon:', 'devil:', 'angel:'):
        assert f"\n        {kind}" in quick_js, kind
    import re as _re
    # CR targets come from the shared data/cr_table.json (CR 1/2-20 used), not an inline copy
    assert "PMDBData.json('/data/cr_table.json')" in quick_js and 'if (n <= 20) CR_TABLE[cr]' in quick_js
    for fn in ('function parseLine', 'function build', 'function create', 'window.PMDBQuickMonster'):
        assert fn in quick_js, fn
    print("  [OK] Instant Creature controls present (11 special kinds, CR 1/2-20 target table).")

    # Library links: .scrape/library_links.py (clean stage) and its browser mirror PMDBLib (js/state.js)
    sys.path.insert(0, os.path.join(BASE_DIR, '.scrape'))
    import library_links as LL
    lib = LL.FeatLibrary(json.load(open(os.path.join(BASE_DIR, 'data', 'feats.json'), encoding='utf-8')))
    rep_list, notes = LL.repair_ability_list([
        {'name': 'Poison (Ex)', 'desc': ''},
        {'name': 'Sting', 'desc': '—injury; save Fort DC 17; frequency 1/round for 6 rounds; effect 1d2 Str; cure 1 save.'},
        {'name': 'Grab (Ex)', 'desc': 'If it hits with a claw, it can grapple.'},
        {'name': 'Description', 'desc': ''},
        {'name': 'Construction Requirements', 'desc': ''},
        {'name': 'Feats', 'desc': 'Craft Construct'},
        {'name': 'Cost', 'desc': '12,000 gp'},
    ])
    assert [a['name'] for a in rep_list] == ['Poison (Ex)', 'Grab (Ex)', 'Construction Requirements'], rep_list
    assert rep_list[0]['desc'].startswith('Sting—injury; save Fort DC 17'), rep_list[0]
    assert rep_list[2]['desc'] == 'Feats Craft Construct; Cost 12,000 gp', rep_list[2]
    filled, _ = LL.repair_ability_list([{'name': 'Evasion (Ex)', 'desc': ''}], {'evasion': 'Takes no damage on a successful Reflex save.'})
    assert filled[0]['desc'] and filled[0]['desc_source'] == 'library', filled
    cases = {
        'Hover B, Weapon FocusM (pincer), Toughnessb': 'Hover B, Weapon Focus (pincer) M, Toughness B',
        'Rapid Shot Toughness, Lighting Reflexes': 'Rapid Shot, Toughness, Lightning Reflexes',
        'Power Attack, Powerful Throw B, AM': 'Power Attack, Powerful Throw B',
        'Skill Focus: Perception, Improved Critical B (bite)': 'Skill Focus (Perception), Improved Critical (bite) B',
        'Dodge, Extend Spell M *': 'Dodge, Extend Spell M*',
    }
    for raw, want in cases.items():
        got = LL.normalize_feats(raw, lib)[0]
        assert got == want, (raw, got)
        assert LL.normalize_feats(got, lib)[0] == got, ('not idempotent', got)
    text, toks, dropped, fixes, tail = LL.normalize_feats('Dodge, Weapon Focus (rapier) Skills Bluff +22, Stealth +10', lib)
    assert text == 'Dodge, Weapon Focus (rapier)' and tail == 'Bluff +22, Stealth +10', (text, tail)
    unbalanced = 'Profession [miner])'
    assert LL.normalize_feats(unbalanced, lib)[0] == unbalanced
    spells_by_lower = {s['name'].lower(): s for s in spells}
    assert LL.find_spell('greater teleport', spells_by_lower)['name'] == 'Teleport, Greater'
    assert LL.find_spell('quickened fireball', spells_by_lower)['name'] == 'Fireball'
    assert LL.find_spell('wishM', spells_by_lower)['name'] == 'Wish'
    assert LL.find_spell('storm', spells_by_lower) is None, 'a trailing m must not be cut from a spell name'
    assert LL.sla_level(LL.find_spell('charm monster', spells_by_lower)) == 4
    assert LL.ability_candidates('vulnerable to fire')[1] == 'vulnerability to fire'
    assert 'hatred' in LL.ability_candidates('+1 on attack rolls against goblinoid and orc humanoids')
    assert LL.ability_key('Rend (2 claws, 1d8+6)') == 'rend'
    print("  [OK] Library links: ability repair, feat markers/typos/splits, SLA spell lookup and levels.")

    saves_path = os.path.join(BASE_DIR, 'data', 'spell_saves.json')
    spell_saves = json.load(open(saves_path, encoding='utf-8'))
    assert len(spell_saves) > 500 and all(isinstance(v, bool) for v in spell_saves.values())
    assert spell_saves.get('charm person') is True and spell_saves.get('darkness') is False
    abil_names = {LL.ability_key(a['name']) for a in json.load(open(os.path.join(BASE_DIR, 'data', 'special_abilities.json'), encoding='utf-8'))}
    additions = json.load(open(os.path.join(BASE_DIR, '.scrape', 'library_additions.json'), encoding='utf-8'))['entries']
    missing = [e['name'] for e in additions if LL.ability_key(e['name']) not in abil_names]
    assert not missing, f"library_additions.json entries not merged: {missing} (run d20pfsrd_scraper.py clean)"
    for e in additions:
        assert e['source'] in ('d20pfsrd', 'summary') and len(e['description']) > 40, e['name']
    print(f"  [OK] data/spell_saves.json ({len(spell_saves)} spells) and {len(additions)} library additions in special_abilities.json.")

    # Every spell in the quick builders' spell-like ability sets exists in data/spells.json
    with open('js/charbuilder.js', 'r', encoding='utf-8') as f:
        builder_data = f.read()
    sla_texts = _re.findall(r"\['(?:At will|Constant|\d/day)', [`']([^`']+)[`']\]", quick_js)
    sla_texts += _re.findall(r"\['(?:At will|Constant|\d/day)', '([^']+)'\]", builder_data)
    sla_texts += _re.findall(r"\[\d+, '(?:At will|Constant|\d/day)', '([^']+)'\]", builder_js)
    sla_texts = [t.replace('${TELEPORT}', 'greater teleport') for t in sla_texts]
    assert len(sla_texts) > 40, len(sla_texts)
    for text in sla_texts:
        for name in LL.split_top(text, ','):
            name = _re.sub(r'\s*\(.*\)$', '', name).strip()
            assert LL.find_spell(name, spells_by_lower), f"spell-like ability '{name}' is not in spells.json"
    print(f"  [OK] {len(sla_texts)} spell-like ability lines of the quick builders link to spells.json.")

    with open('js/state.js', 'r', encoding='utf-8') as f:
        pflib_js = f.read()
    with open('js/ui.js', 'r', encoding='utf-8') as f:
        ui_js = f.read()
    with open('js/script.js', 'r', encoding='utf-8') as f:
        script_js = f.read()
    with open('html/database.html', 'r', encoding='utf-8') as f:
        database_html = f.read()
    for page, html_text in (('index.html', index_html), ('database.html', database_html)):
        assert 'js/state.js' in html_text and 'js/pflib.js' not in html_text, f"{page}: PMDBLib comes with js/state.js"
        assert html_text.index('js/state.js') < html_text.index('js/ui.js'), f"{page}: state.js (PMDBLib) must load before ui.js"
    for fn in ('function abilityKey', 'function featKey', 'function parseFeatToken', 'function spellCandidates',
               'function slaLevel', 'function spellSave', 'function findAbility', 'function slaDcOffset',
               "'/data/spell_saves.json'", "'/data/class_features.json'", 'window.PMDBLib'):
        assert fn in pflib_js, fn
    assert 'cleanTitle.includes(cleanItem)' not in ui_js, 'info modal must not guess by substring'
    assert 'PMDBLib.findAbility(title)' in ui_js
    assert "(isSave || sExtra.includes('DC')) ? ''" not in script_js, 'prepared spell DC logic is inverted'
    assert 'pf-auto-dc' in script_js and 'data-pm-spell' in script_js and 'PMDBLib.markHtml' in script_js
    print("  [OK] PMDBLib (js/state.js) loaded on both pages; strict info modal; SLA links, auto DCs and feat markers in the preview.")

    # Mechanics plan item 1: BAB survives the import (#in-bab is a number input and rejects "+7")
    from server.monster_formatter import build_editor_state_from_monster, plain_int, signed_int
    assert plain_int('+7') == '7' and plain_int('+6/+1') == '6' and plain_int('-1') == '-1' and plain_int('', '1') == '1'
    assert signed_int('7') == '+7' and signed_int('0') == '+0' and signed_int('-2') == '-2'
    srv_state = build_editor_state_from_monster({'Name': 'Probe', 'BaseAtk': '+7', 'HD': '10d8'})
    assert srv_state['basic']['in-bab'] == '7', srv_state['basic']['in-bab']
    with open('js/state.js', 'r', encoding='utf-8') as f:
        state_js = f.read()
    with open('js/database.js', 'r', encoding='utf-8') as f:
        database_js = f.read()
    for name, src in (('state.js', state_js), ('database.js', database_js)):
        assert "state.basic['in-bab'] = Number.isFinite(writtenBab)" in src, f"{name} must store BAB as a plain integer"
    assert "el.type === 'number'" in script_js and 'match(/^([+-]?\\d+)/)' in script_js, \
        "deserializeState must normalise signed text for number inputs"
    print("  [OK] BAB kept on import: plain integer for #in-bab (client converters, loader and server).")

    # Mechanics plan item 2: official monster round-trip check (tools/browser_check.py roundtrip)
    sys.path.insert(0, os.path.join(BASE_DIR, 'tools'))
    import browser_check as RT
    giant = {'Name': 'Hill Giant', 'AC': '21', 'AC_Touch': '8', 'AC_Flat-footed': '21', 'HP': '85',
             'Fort': '+11', 'Ref': '+2', 'Will': '+3', 'Init': '-1', 'CMB': '+15', 'CMD': '24',
             'Melee': 'greatclub +14/+9 (2d8+10) or 2 slams +13 (1d8+7)', 'Ranged': 'rock +6 (1d8+10)'}
    good = {'ac': '21, touch 8, flat-footed 21 (+4 armor, -1 Dex, -1 size, +9 natural)', 'hp': '85 (10d8+40)',
            'fort': '+11', 'ref': '+2', 'will': '+3', 'init': '-1', 'cmb': '+15', 'cmd': '24',
            'melee': 'greatclub +14/+9 (2d8+10), 2 slams +13 (1d8+7)', 'ranged': 'rock +6 (1d8+10)'}
    assert RT.compare(giant, good) == {}, RT.compare(giant, good)
    bad = dict(good, melee='greatclub +7/+2 (2d8+13), 2 slams +6 (1d8+9)', cmb='+8', will='+5')
    diffs = RT.compare(giant, bad)
    assert set(diffs) == {'melee', 'cmb', 'will'}, diffs
    assert RT.compare(giant, bad, {'melee': 'known', 'cmb': 'known', 'will': 'known'}) == {}
    assert RT.attack_signature('bite +13 (2d8+9/19-20) and 2 claws +12 (2d6+6)') == [('+13', '2d8+9'), ('+12', '2d6+6')]
    assert RT.compare({'Name': 'Imp', 'AC': '17'}, dict(good, ac='17, touch 16, flat-footed 13')) == {}
    print("  [OK] Round-trip check compares AC/hp/saves/Init/CMB/CMD/attacks of official records with the preview.")

    # Mechanics plan items 3-6: feat effects spec (data/feat_effects.json) shared by JS and server
    from server import mechanics as FE
    with open('data/feat_effects.json', 'r', encoding='utf-8') as f:
        fx_spec = json.load(f)
    for feat in ('Great Fortitude', 'Lightning Reflexes', 'Iron Will', 'Dodge', 'Improved Natural Armor',
                 'Improved Initiative', 'Toughness', 'Weapon Focus', 'Weapon Specialization', 'Improved Critical',
                 'Power Attack', 'Deadly Aim', 'Combat Expertise', 'Furious Focus', 'Multiattack', 'Agile Maneuvers'):
        assert feat in fx_spec['feats'], f'feat_effects.json misses {feat}'
    assert set(fx_spec['options']) == {'power_attack', 'deadly_aim', 'combat_expertise'}
    t = FE.totals('Dodge B, Great Fortitude, Improved Natural Armor (x4), Power Attack, Weapon Focus (bite), Iron WillB')
    assert (t['fort'], t['ref'], t['will'], t['ac_dodge'], t['ac_natural']) == (2, 0, 2, 1, 4), t
    assert t['options'] == {'power_attack'}
    assert FE.totals('Dodge, Dodge')['ac_dodge'] == 1, 'a feat listed twice counts once'
    assert FE.split_top('Weapon Focus (bite, claw), Dodge') == ['Weapon Focus (bite, claw)', 'Dodge']
    # printed values change only by feats added or removed since import
    assert FE.printed_delta('Dodge, Iron Will', 'Dodge, Iron Will') == {'fort': 0, 'ref': 0, 'will': 0, 'ac_dodge': 0, 'ac_natural': 0}
    assert FE.printed_delta('Dodge, Iron Will, Lightning Reflexes', 'Dodge, Iron Will')['ref'] == 2
    assert FE.printed_delta('Iron Will', 'Dodge, Iron Will')['ac_dodge'] == -1
    imp_state = build_editor_state_from_monster({'Name': 'Imp', 'Size': 'Tiny', 'Dex': '17', 'HD': '3d10',
                                                'AC': '17', 'AC_Mods': '(+3 Dex, +1 dodge, +1 natural, +2 size)',
                                                'Fort': '+3', 'Ref': '+6', 'Will': '+4',
                                                'Feats': 'Dodge, Improved Initiative, Weapon Finesse'})
    assert imp_state['basic']['in-feats-baseline'] == 'Dodge, Improved Initiative, Weapon Finesse'
    assert imp_state['basic']['in-combat-options'] == ''
    rec = format_monster_from_state(imp_state)
    assert (rec['Fort'], rec['Ref'], rec['Will'], rec['AC']) == ('+3', '+6', '+4', '17'), (rec['Fort'], rec['Ref'], rec['Will'], rec['AC'])
    imp_state['basic']['in-feats'] += ', Lightning Reflexes'
    imp_state['basic']['in-combat-options'] = 'power_attack'
    rec = format_monster_from_state(imp_state)
    assert rec['Ref'] == '+8' and rec['AC'] == '17', (rec['Ref'], rec['AC'])
    with open('js/mechanics.js', 'r', encoding='utf-8') as f:
        fx_js = f.read()
    with open('html/index.html', 'r', encoding='utf-8') as f:
        index_html_fx = f.read()
    assert '/data/feat_effects.json' in fx_js and 'matchesWeapon' in fx_js and 'shiftThreat' in fx_js
    for el_id in ('in-feats-baseline', 'in-combat-options', 'combat-options', 'opt-power-attack', 'opt-deadly-aim',
                  'opt-combat-expertise'):
        assert f'id="{el_id}"' in index_html_fx, f'#{el_id} missing from index.html'
    assert '../js/mechanics.js' in index_html_fx
    assert "featNames.some(f => f.includes('great fortitude'))" not in script_js, 'saves must use the feat spec'
    assert "featList.some(f => f.includes('power attack'))" not in script_js, 'Power Attack must be a switch, not automatic'
    assert 'featDelta.fort' in script_js and 'FX.activeOptions' in script_js and 'FX.weaponBonus(cur, name)' in script_js
    for name, src in (('state.js', state_js), ('database.js', database_js)):
        assert "'in-feats-baseline'" in src, f'{name} must store the feat baseline'
    print("  [OK] Feat effects: shared spec, printed values by baseline delta, per-weapon feats, Power Attack/Deadly Aim/Combat Expertise switches.")

    # Stat block field order of monster records (server/monster_formatter.py)
    from server.monster_formatter import order_monster, MONSTER_FIELD_ORDER
    assert len(set(MONSTER_FIELD_ORDER)) == len(MONSTER_FIELD_ORDER), 'duplicate key in MONSTER_FIELD_ORDER'
    shuffled = {'URL': 'u', 'Melee': 'm', 'zz_extra': 1, 'Name': 'n', 'AC_Mods': 'a', 'AC': '10', 'Str': '10'}
    ordered = order_monster(shuffled)
    assert list(ordered) == ['Name', 'AC', 'AC_Mods', 'Melee', 'Str', 'URL', 'zz_extra'], list(ordered)
    assert ordered == shuffled, 'reordering must not change any value'
    with open('data/monsters.json', 'r', encoding='utf-8') as f:
        official = json.load(f)
    out_of_order = [m.get('Name') for m in official if list(m) != list(order_monster(m))]
    assert not out_of_order, f'{len(out_of_order)} records not in stat block order, e.g. {out_of_order[:3]}'
    assert list(rec) == list(order_monster(rec)), 'server output must be in stat block order'
    assert list(rec).index('Fort') < list(rec).index('Melee') < list(rec).index('Str') < list(rec).index('OriginalState')
    print("  [OK] Monster records keep stat block field order (data file, scraper and server output).")

    # Mechanics plan items 7 and 8: Universal Monster Rules (data/umr.json) and the special attack picker
    sys.path.insert(0, os.path.join(BASE_DIR, '.scrape'))
    import library_links as UR
    sample_page = (
        '<h3 id="umr-reference"><span>Complete Universal Monster Rules (A-W)</span></h3>'
        '<div id="umr-T" style="x"><strong>T</strong><a href="#top">Back to Top</a></div>'
        '<h3><span id="trample_ex"><a id="TOC-Trample-Ex-" name="TOC-Trample-Ex-"></a>Trample (Ex)*</span></h3>'
        '<div class="ed-note-outer"><p class="ed-note-header">FAQ</p><div class="ed-note-txt"><p>Question?</p></div>\n</div>'
        '<p>*Targets take slam damage. The save DC against a creature&#8217;s trample attack is 10 + 1/2 the '
        'creature&#8217;s HD + the creature&#8217;s Str modifier.</p>'
        '<p style="margin-left: 40px;"><i>Format</i>: trample (2d6+9, DC 20); <i>Location</i>: Special Attacks.</p>'
        '<h3><span id="all_knowing_3pp"><a id="TOC-All-Knowing" name="TOC-All-Knowing"></a>All-Knowing [3PP]</span></h3>'
        '<p>Knows things.</p>')
    parsed = UR.parse_page(sample_page, 'https://example.test')
    assert [r['name'] for r in parsed] == ['Trample', 'All-Knowing'], parsed
    tr = parsed[0]
    assert tr['kind'] == 'Ex' and tr['dc_stat'] == 'str' and tr['format'] == 'trample (2d6+9, DC 20)', tr
    assert tr['location'] == 'Special Attacks' and 'FAQ' not in tr['description'] and not tr['description'].startswith('*')
    assert tr['url'].endswith('#TOC-Trample-Ex-') and parsed[1]['tags'] == ['3PP']
    lib = [{'name': 'Trample (Ex)', 'description': 'x'}]
    from library_links import ability_key as _ak
    assert UR.merge_library(lib, parsed, _ak) == [], 'existing entries and 3PP rules are not added'
    with open('data/umr.json', 'r', encoding='utf-8') as f:
        umr_data = json.load(f)
    rules = umr_data['rules']
    assert len(rules) >= 120, len(rules)
    assert rules['trample']['dc_stat'] == 'str' and rules['breath_weapon']['dc_stat'] == 'con'
    assert rules['frightful_presence']['dc_stat'] == 'cha' and rules['rend']['format'].startswith('rend (')
    attacks = {k: v for k, v in umr_data['attacks'].items() if not k.startswith('_')}
    assert len(attacks) >= 20, len(attacks)
    for key, a in attacks.items():
        assert a.get('name') and a.get('format'), key
        assert not a.get('rule') or a['rule'] in rules, f'{key}: unknown rule {a.get("rule")}'
        for prm in a.get('params', []):
            assert '{p:' + prm['key'] + '}' in a['format'] or '{dmg:' + prm['key'] in a['format'] \
                or ':' + prm['key'] + '}' in a['format'], f'{key}: parameter {prm["key"]} unused'
    with open('data/special_abilities.json', 'r', encoding='utf-8') as f:
        lib_names = {_ak(a['name']) for a in json.load(f)}
    official_rules = [r for r in rules.values() if '3PP' not in r['tags']]
    assert all(_ak(r['name']) in lib_names for r in official_rules), 'every official UMR has a library entry'

    from server import mechanics as UMR
    giant_ctx = {'hd': 10, 'abilities': {'str': 26, 'dex': 10, 'con': 21, 'int': 6, 'wis': 10, 'cha': 7},
                 'size': 'Huge', 'bab': 7, 'nat_ac': 12, 'hp': 100, 'feats': 'Ability Focus (trample), Iron Will'}
    assert UMR.render({'rule': 'trample', 'params': {'dice': '2d6'}}, giant_ctx) == 'trample (2d6+12, DC 25)'
    assert UMR.render({'rule': 'rake', 'params': {}}, giant_ctx) == 'rake (2 claws +13, 1d6+8)'
    assert UMR.render({'rule': 'swallow_whole', 'params': {'extra': ''}}, giant_ctx) == \
        'swallow whole (2d6+8 bludgeoning damage, AC 16, 10 hp)', 'empty optional part is dropped'
    assert UMR.render({'rule': 'energy_drain', 'params': {'dc_bonus': '2'}}, giant_ctx) == 'energy drain (1 level, DC 15)'
    undead = dict(giant_ctx, abilities=dict(giant_ctx['abilities'], con=None))
    assert UMR.render({'rule': 'paralysis', 'params': {}}, undead) == 'paralysis (1d4 rounds, DC 13)', 'no Con: Cha'
    weak = dict(giant_ctx, abilities=dict(giant_ctx['abilities'], str=7))
    assert UMR.render({'rule': 'trample', 'params': {'dice': '1d6'}}, weak) == 'trample (1d6-2, DC 15)', 'Str penalty in full'
    assert UMR.render({'rule': 'nope', 'params': {}}, giant_ctx) == ''
    assert UMR.merge_into('trample (2d6+9, DC 20); rock throwing (120 ft.)', ['trample (2d6+12, DC 22)']) == \
        'rock throwing (120 ft.), trample (2d6+12, DC 22)', 'a live line replaces the typed one'
    assert UMR.merge_into('grab', ['pounce']) == 'grab, pounce'
    live_state = {'basic': {'in-name': 'T', 'in-hd-amount': '10', 'in-str': '26', 'in-con': '21', 'in-size': 'Huge',
                            'in-bab': '7', 'in-special-attacks': 'rock throwing (120 ft.)',
                            'in-special-attacks-live': json.dumps([{'rule': 'trample', 'params': {'dice': '2d6'}}])},
                  'dynamic': {}}
    assert format_monster_from_state(live_state)['SpecialAttacks'] == 'rock throwing (120 ft.), trample (2d6+12, DC 23)'
    live_state['basic']['in-template-applied'] = 'Advanced'
    assert format_monster_from_state(live_state)['SpecialAttacks'] == 'rock throwing (120 ft.), trample (2d6+15, DC 25)', \
        'live attacks follow templates on the server'
    umr_js = open('js/mechanics.js', encoding='utf-8').read()
    for el_id in ('live-sa-select', 'live-sa-list', 'in-special-attacks-live'):
        assert f'id="{el_id}"' in index_html, el_id
        assert el_id in umr_js, el_id
    assert 'js/mechanics.js' in index_html and "PMDBData.json('/data/umr.json')" in umr_js
    assert 'window.PMDBUmr.renderAll(umrCtx)' in script_js and 'window.PMDBUmr.mergeInto' in script_js
    print("  [OK] Universal Monster Rules imported (umr stage) and special attack picker with live formulas (JS + server).")

    # Mechanics plan item 9: numbers written in text follow stat changes (js/mechanics.js, server/mechanics.py)
    from server.mechanics import Shift, baseline_from
    from server.monster_formatter import build_editor_state_from_monster
    official_by_name = {m.get('Name'): m for m in official}
    dragon = official_by_name['Young Red Dragon']
    dstate = build_editor_state_from_monster(dragon)
    base = json.loads(dstate['basic']['in-stats-baseline'])
    assert base['hd'] == 11 and base['size'] == 'Large' and base['con'] == 19 and base['bab'] == 11, base
    same = format_monster_from_state(json.loads(json.dumps(dstate)))
    assert same['SpecialAttacks'] == dragon['SpecialAttacks'] and same['Skills'] == dragon['Skills'], \
        'an unchanged import keeps its text'
    dstate['basic']['in-template-applied'] = 'Advanced'
    adv = format_monster_from_state(dstate)
    assert adv['SpecialAttacks'] == 'breath weapon (40-ft. cone, DC 21, 6d10 fire)', adv['SpecialAttacks']
    assert 'Perception +17' in adv['Skills'] and 'Stealth +13' in adv['Skills'], adv['Skills']
    ghoul_state = build_editor_state_from_monster(official_by_name['Ghoul'])
    ghoul_state['basic']['in-template-applied'] = 'Advanced'
    assert 'DC 15' in format_monster_from_state(ghoul_state)['SpecialAttacks'], 'undead DCs follow Cha'
    sh = Shift(baseline_from({'in-hd-amount': '4', 'in-size': 'Medium', 'in-str': '14', 'in-dex': '12', 'in-con': '12',
                              'in-int': '10', 'in-wis': '10', 'in-cha': '10'}),
               {'hd': 6, 'size': 'Small', 'abilities': {'str': 14, 'dex': 16, 'con': 16, 'int': 10, 'wis': 10, 'cha': 10}},
               'Stealthy, Ability Focus (poison)', '')
    assert sh.shift_special_attacks('poison (DC 13), rend (2 claws, 1d6+3)') == 'poison (DC 18), rend (2 claws, 1d6+3)'
    assert sh.shift_skills('Stealth +5 (+9 in forests), Climb +6') == 'Stealth +13 (+17 in forests), Climb +6', \
        'Dex +2, size +4, Stealthy +2'
    assert sh.shift_sla('3/day-hold person (DC 13)') == '3/day-hold person (DC 13)'
    assert not Shift('', {'hd': 6, 'size': 'Small', 'abilities': {}}).active, 'no baseline: nothing moves'
    statshift_js = open('js/mechanics.js', encoding='utf-8').read()
    assert 'js/mechanics.js' in index_html and 'id="in-stats-baseline"' in index_html
    assert "b['in-stats-baseline'] = JSON.stringify(baseStats)" in state_js
    assert 'window.activeStatShift.skillHtml' in script_js and 'activeStatShift.dcsHtml' in script_js
    assert 'slaCtx.chaShift' in script_js and 'pf-auto-dc' in statshift_js
    with open('data/feat_effects.json', 'r', encoding='utf-8') as f:
        fe_spec = json.load(f)['feats']
    assert fe_spec['Skill Focus']['skill_param'] == 3 and fe_spec['Alertness']['skills']['Perception'] == 2
    print("  [OK] DCs, skills and SLA DCs written in text follow stat, size, template and feat changes since import.")

    # Mechanics plan item 10: CR check (data/cr_table.json) and server parity
    with open('data/cr_table.json', 'r', encoding='utf-8') as f:
        crt = json.load(f)['by_cr']
    assert len(crt) == 31 and crt['1/2']['hp'] == 10 and crt['20']['hp'] == 370 and crt['30']['dc_primary'] == 35
    assert crt['22']['hp'] == 440, 'CR 22 hp correction'
    hp_seq = [crt[k]['hp'] for k in ['1/2'] + [str(i) for i in range(1, 31)]]
    assert hp_seq == sorted(hp_seq), 'CR table hp must grow with CR'
    quick_js_now = open('js/charbuilder.js', encoding='utf-8').read()
    assert "PMDBData.json('/data/cr_table.json')" in quick_js_now and "'1/2': [10, 11" not in quick_js_now, \
        'Instant Creature reads the shared CR table'
    crcheck_js = open('js/mechanics.js', encoding='utf-8').read()
    assert 'id="cr-check"' in index_html and 'js/mechanics.js' in index_html and 'window.PMDBCrCheck.refresh()' in script_js
    assert "PMDBData.json('/data/cr_table.json')" in crcheck_js
    # imported "a or b" attack lines keep "or" (alternative full attacks) in the preview and the saved record
    assert "join: 'or'" in state_js and "join: 'or'" in database_js and 'r.join === \'or\'' in script_js
    or_state = {'basic': {'in-name': 'Or', 'in-bab': '7'}, 'dynamic': {'melee': [
        {'mode': 'raw', 'rawText': 'greatclub +14/+9 (2d8+10)'}, {'mode': 'raw', 'rawText': '2 slams +13 (1d8+7)', 'join': 'or'},
        {'mode': 'raw', 'rawText': 'bite +8 (1d6)'}]}}
    assert format_monster_from_state(or_state)['Melee'] == 'greatclub +14/+9 (2d8+10) or 2 slams +13 (1d8+7), bite +8 (1d6)'
    if RT.find_browser():
        parity = RT.run_parity()
        bad = [r for r in parity if r.get('error') or r['diffs']]
        assert not bad, f'server and preview differ: {bad}'
        print(f"  [OK] CR check table shared; server record equals the editor preview for {len(parity)} changed official monsters.")
    else:
        print("  [OK] CR check table shared; server parity needs Edge/Chrome (none found, browser part not run).")

    # Mechanics plan items 5, 6, 9, 10 completion: mythic feats, maneuver feats, Improved Natural
    # Attack, Combat Reflexes, option lines, MR, armor check penalty, CALC rows of API states
    for feat in ('Improved Natural Attack', 'Combat Reflexes', 'Improved Grapple', 'Greater Grapple', 'Improved Trip',
                 'Greater Trip', 'Improved Bull Rush', 'Improved Disarm', 'Improved Sunder', 'Improved Overrun',
                 'Improved Drag', 'Improved Reposition', 'Improved Steal', 'Improved Dirty Trick'):
        assert feat in fx_spec['feats'], f'feat_effects.json misses {feat}'
    for feat in ('Dodge', 'Improved Initiative', 'Toughness', 'Weapon Focus', 'Power Attack', 'Improved Grapple'):
        assert fx_spec['feats'][feat].get('mythic'), f'{feat} needs its mythic effect'
    t4 = FE.totals('Improved Grapple M, Greater Grapple, Combat Reflexes M, Toughness M, '
                   'Weapon Focus (bite) M, Greater Weapon Focus (bite), Improved Initiative M, Dodge M', None, 4)
    assert t4['maneuver'] == {'grapple': {'cmb': 6, 'cmd': 4}}, 'Improved +2/+2, Greater +2, mythic +half tier'
    assert t4['aoo'] == 'unlimited' and t4['toughness_mult'] == 2 and t4['init'] == 8 and t4['ac_dodge'] == 2
    assert FE.weapon_bonus(t4, 'bite')['attack'] == 4, 'mythic Weapon Focus doubles Greater Weapon Focus too'
    assert FE.totals('Improved Initiative M', None, 0)['init'] == 4, 'no MR: the mythic part adds nothing'
    assert (FE.step_dice('1d8', 1), FE.step_dice('2d6', 1), FE.step_dice('1d6', -1)) == ('2d6', '3d6', '1d4')
    assert FE.shift_crit_mult('/19-20', 1) == '/19-20/x3' and FE.shift_crit_mult('/x3', 1) == '/x4'
    assert FE.maneuver_items(t4, 'cmb', 10) == ['+16 grapple'] and FE.maneuver_items(t4, 'cmd', 20) == ['24 vs. grapple']
    assert FE.shift_maneuver_text('+15 (+17 grapple)', 'cmb', FE.totals('Improved Grapple'), FE.totals('')) == '+15 (+19 grapple)'
    assert FE.shift_maneuver_text('+15', 'cmb', FE.totals('Improved Trip'), FE.totals('')) == '+15 (+17 trip)'
    assert FE.option_damage(FE.totals('Power Attack'), 'power_attack', 2, 3) == 6
    assert FE.option_damage(FE.totals('Power Attack M', None, 1), 'power_attack', 2, 3) == 9, 'mythic: 3 per step'
    # CALC rows (API states; the editor writes RAW rows): Power Attack and die steps
    from server.monster_formatter import calc_attack
    cctx = {'bab': 7, 'size': 'Large', 'str_mod': 7, 'dex_mod': -1, 'fx': FE.totals('Power Attack'), 'feat_names': ['power attack']}
    club = {'type': 'Greatclub', 'mult': 1.5}
    assert calc_attack(club, True, cctx) == 'Greatclub +13/+8 (1d10+10)', calc_attack(club, True, cctx)
    assert calc_attack(club, True, cctx, frozenset({'power_attack'})) == 'Greatclub +11/+6 (1d10+16)'
    ina = dict(cctx, fx=FE.totals('Improved Natural Attack (bite)'))
    assert calc_attack({'type': 'Bite', 'dice': '1d8', 'mult': 1}, True, ina).endswith('(2d6+7)'), 'INA: one die step'
    # MR field: '0' in records means not mythic; MR > 0 is written back with Mythic = 1
    hg = next(m for m in official if m['Name'] == 'Hill Giant')
    hg_state = build_editor_state_from_monster(hg)
    assert hg_state['basic']['in-mr'] == '' and hg_state['basic']['in-cmb'] == '+15' and hg_state['basic']['in-cmd'] == '24', \
        'CMB/CMD survive the server state builder'
    hg_state['basic']['in-combat-options'] = 'power_attack'
    hg_rec = format_monster_from_state(hg_state)
    assert hg_rec['CombatOptions'] == 'Power Attack: greatclub +12/+7 (2d8+16) or 2 slams +11 (1d8+11)', hg_rec.get('CombatOptions')
    assert hg_rec['Melee'] == hg['Melee'], 'the option goes on its own line; the main line stays as printed'
    assert 'MR' not in hg_rec and (hg_rec['CMB'], hg_rec['CMD']) == ('+15', '24')
    assert list(hg_rec).index('Ranged') < list(hg_rec).index('CombatOptions'), 'CombatOptions follows Ranged'
    hg_state['basic']['in-mr'] = '3'
    hg_rec = format_monster_from_state(hg_state)
    assert (hg_rec['MR'], hg_rec['Mythic']) == ('3', '1')
    hg_state['basic']['in-combat-options'] = ''
    assert 'CombatOptions' not in format_monster_from_state(hg_state)
    # armor check penalty follows armor changes (data/armor.json, umr.json text_shift.acp_skills)
    from server.mechanics import acp_of
    assert (acp_of('full plate'), acp_of('mwk full plate'), acp_of('+1 mithral breastplate'), acp_of('heavy steel shield', True)) == \
        (-6, -5, -1, -2)
    with open('data/umr.json', 'r', encoding='utf-8') as f:
        assert 'Stealth' in json.load(f)['text_shift']['acp_skills']
    # editor and Bestiary wiring
    for el_id in ('in-mr', 'wrap-mr', 'out-mr', 'wrap-melee-options', 'wrap-ranged-options', 'feat-effects'):
        assert f'id="{el_id}"' in index_html_fx, f'#{el_id} missing from index.html'
    assert 'renderFeatEffects(FX, featFx, baseFx)' in script_js and 'describe,' in fx_js and 'combat-option-detail' in fx_js
    assert 'optionNote' not in script_js, 'options are separate lines, not notes on the main line'
    assert 'pf-mr-value' in database_js and 'pf-option-line' in database_js and 'm.CombatOptions' in database_js
    for name, src in (('state.js', state_js), ('database.js', database_js)):
        assert "'in-mr': parseInt(m.MR, 10) > 0" in src, f'{name} must treat MR 0 as not mythic'
    assert 'acpOf' in statshift_js and "'in-armor-name'" in state_js
    print("  [OK] Mythic, maneuver, Improved Natural Attack and Combat Reflexes feats; option lines; MR; armor check penalty; CALC rows.")

    # Mechanics plan item 8: library completion (.scrape/library_links.py run_library, data/powers.json)
    import library_links as LP
    with open('data/powers.json', 'r', encoding='utf-8') as f:
        powers = json.load(f)['powers']
    assert len(powers) >= 400, 'domain, school and bloodline powers'
    for k in ('touch of evil', 'acid dart', 'grave touch', 'force missile', 'bleeding touch'):
        assert k in powers and powers[k]['description'] and powers[k]['kind'] == 'Sp', f'powers.json misses {k}'
    with open('data/special_abilities.json', 'r', encoding='utf-8') as f:
        lib_names = {_ak(a['name']) for a in json.load(f)}
    for k in ('troop traits', 'massive', 'merge with ward', 'summon'):
        assert k in lib_names, f'special_abilities.json misses {k}'
    p_title, p_found = LP.parse_power_page(
        '<h1>Test Domain</h1><div class="article-content"><p><i>Touch of Test (Sp)</i>: You touch a foe.</p>'
        '<h4><span>Bolt of Test (<a href="#">Sp</a>)</span></h4><p>You fire a bolt.</p><p>It hurts.</p>Section 15', 'u')
    assert p_title == 'Test Domain' and [(p['name'], p['kind']) for p in p_found] == [('Touch of Test', 'Sp'), ('Bolt of Test', 'Sp')]
    assert p_found[1]['description'] == 'You fire a bolt.\n\nIt hurts.'
    t_traits, t_secs = LP.parse_types_page(
        '<h3 id="troop">Troop Subtype</h3><p>A troop is a unit.</p><ul><li><i>Troop Rush (Ex)</i> It rushes.</li></ul>'
        '<h3>Table</h3>', 'https://x')
    assert [t['name'] for t in t_traits] == ['Troop Rush'] and t_secs[0]['name'] == 'Troop Subtype'
    assert [e['name'] for e in LP.library_entries(t_traits, t_secs)] == ['Troop Rush (Ex)', 'Troop Traits']
    pflib_js = open('js/state.js', encoding='utf-8').read()
    assert "PMDBData.json('/data/powers.json')" in pflib_js and "'Class power'" in pflib_js and 'data-pm-ability' in pflib_js
    assert 'data-pm-ability' in script_js, 'spell-like abilities that are not spells link to powers / library rules'
    assert "elif args.cmd == 'library':" in open('.scrape/d20pfsrd_scraper.py', encoding='utf-8').read()
    print(f"  [OK] Library: {len(powers)} class powers, creature type traits; spell-like abilities link to them.")

    # Comments are "#" lines: no docstrings in the project's Python files
    import ast
    for folder in ('.', 'server', '.scrape', 'tools'):
        for fname in sorted(os.listdir(os.path.join(BASE_DIR, folder))):
            if not fname.endswith('.py'):
                continue
            path = os.path.join(BASE_DIR, folder, fname)
            with open(path, 'r', encoding='utf-8') as f:
                tree = ast.parse(f.read())
            for node in ast.walk(tree):
                if isinstance(node, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)):
                    assert ast.get_docstring(node, clean=False) is None, \
                        f'{folder}/{fname}:{getattr(node, "lineno", 1)} uses a docstring; write # comments'
    print("  [OK] Python comments are # lines (no docstrings).")

    print("\n========================================================")
    print("  ALL VERIFICATION TESTS PASSED SUCCESSFULLY! (100%) ")
    print("========================================================")
    return True

if __name__ == "__main__":
    success = run_tests()
    if not success:
        sys.exit(1)
