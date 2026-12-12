# Browser checks of the editor (headless Microsoft Edge or Chrome), standard library only.
# The app server runs inside this process on a free port; nothing is written to data/ or html/.
#
#   python tools/browser_check.py roundtrip [--sample 300 --seed 1 --batch 30 | --names "Imp;Ogre" | --feats "Dodge"]
#   python tools/browser_check.py parity [--names "Hill Giant"] [--json]
#   python tools/browser_check.py probe "return {hp: d.getElementById('out-hp').innerText};"
#   python tools/browser_check.py shot out.png --size 1400x900 "code run before the screenshot"
#
# Sections: 1. round-trip (official stat block vs. unchanged preview),
# 2. probe / screenshot (run JavaScript against the real editor), 3. server parity
# (preview vs. server record of the same state). test_all.py uses all three.
import argparse
import html
import json
import os
import random
import re
import shutil
import socketserver
import subprocess
import sys
import tempfile
import threading
import time

# ====================================================================================
# 1. Official monster round-trip check
# ====================================================================================
# Official monster round-trip check (.agents/mechanicsPlan.md item 2).
#
# An official monster loaded into the editor without any change must preview
# exactly as its printed stat block. This runner loads a sample of official
# records into the real editor (headless Microsoft Edge or Chrome), reads the
# preview, and compares AC, hp, saves, Init, CMB, CMD, melee and ranged with the
# record. Differences go to .scrape/scraped/roundtrip_report.json.
#
#
# port; nothing is written to data/ or html/. Known, accepted differences can be
# listed in tools/roundtrip_allow.json as {"Monster name": {"field": "reason"}}.
BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REPORT_FILE = os.path.join(BASE_DIR, '.scrape', 'scraped', 'roundtrip_report.json')
ALLOW_FILE = os.path.join(BASE_DIR, 'tools', 'roundtrip_allow.json')
PROBE_PATH = '/html/_roundtrip_probe.html'
FIELDS = ('ac', 'hp', 'fort', 'ref', 'will', 'init', 'cmb', 'cmd', 'melee', 'ranged')
BROWSERS = (
    r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
    r'C:\Program Files\Microsoft\Edge\Application\msedge.exe',
    r'C:\Program Files\Google\Chrome\Application\chrome.exe',
    '/usr/bin/microsoft-edge', '/usr/bin/google-chrome', '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
)

# --------------------------------------------------------------------------
# Comparison (pure functions, tested in test_all.py suite 15)
# --------------------------------------------------------------------------

_INT = re.compile(r'[+-]?\d+')


def _ints(text, n=None):
    vals = [int(v) for v in _INT.findall(str(text or '').replace('\u2013', '-').replace('\u2014', '-'))]
    return vals[:n] if n else vals


def attack_signature(text):
    # 'greatclub +14/+9 (2d8+10) or 2 slams +13 (1d8+7)' -> [('+14/+9', '2d8+10'), ('+13', '1d8+7')].
    text = str(text or '').replace('\u2013', '-').replace('\u2014', '-').replace('\u2212', '-')
    out = []
    for bonus, inner in re.findall(r'([+-]\d+(?:/[+-]\d+)*)\s*\(([^()]*(?:\([^()]*\)[^()]*)*)\)', text):
        dmg = re.search(r'\d+d\d+(?:\s*[+-]\s*\d+)?', inner)
        out.append((bonus, re.sub(r'\s+', '', dmg.group(0)) if dmg else re.sub(r'\s+', ' ', inner.strip().lower())))
    return out


def official_values(m):
    # AC, touch and flat-footed are separate fields in the records ("AC": "17", "AC_Touch": "16" ...);
    # older records may hold the whole line in AC.
    ac = _ints(m.get('AC'), 3)
    if len(ac) == 1 and m.get('AC_Touch') and m.get('AC_Flat-footed'):
        ac = ac + _ints(m.get('AC_Touch'), 1) + _ints(m.get('AC_Flat-footed'), 1)
    return {
        'ac': ac, 'hp': _ints(m.get('HP'), 1),
        'fort': _ints(m.get('Fort'), 1), 'ref': _ints(m.get('Ref'), 1), 'will': _ints(m.get('Will'), 1),
        'init': _ints(m.get('Init'), 1), 'cmb': _ints(m.get('CMB'), 1), 'cmd': _ints(m.get('CMD'), 1),
        'melee': attack_signature(m.get('Melee')), 'ranged': attack_signature(m.get('Ranged')),
    }


def preview_values(p):
    return {
        'ac': _ints(p.get('ac'), 3), 'hp': _ints(p.get('hp'), 1),
        'fort': _ints(p.get('fort'), 1), 'ref': _ints(p.get('ref'), 1), 'will': _ints(p.get('will'), 1),
        'init': _ints(p.get('init'), 1), 'cmb': _ints(p.get('cmb'), 1), 'cmd': _ints(p.get('cmd'), 1),
        'melee': attack_signature(p.get('melee')), 'ranged': attack_signature(p.get('ranged')),
    }


def compare(record, preview, allow=None):
    # Returns {field: {'official': ..., 'preview': ...}} for every field that differs.
    # A field the record leaves empty is not compared.
    off, pre = official_values(record), preview_values(preview)
    allow = allow or {}
    diffs = {}
    for f in FIELDS:
        if not off[f] or f in allow:
            continue
        got = pre[f][:len(off[f])] if f == 'ac' else pre[f]   # a record may give the AC total only
        if off[f] != got:
            diffs[f] = {'official': off[f], 'preview': got}
    return diffs


# --------------------------------------------------------------------------
# Browser run
# --------------------------------------------------------------------------

PROBE_HTML = """<!DOCTYPE html><html><body>
<iframe id="f" src="index.html" style="width:1300px;height:900px"></iframe>
<pre id="out">pending</pre>
<script>
const ids = (location.hash.match(/i=([\\d,]+)/) || [, ''])[1].split(',').filter(Boolean).map(Number);
const wait = ms => new Promise(r => setTimeout(r, ms));
document.getElementById('f').onload = async () => {
  const w = document.getElementById('f').contentWindow, d = w.document, res = [];
  try {
    for (let t = 0; t < 100 && typeof w.deserializeState !== 'function'; t++) await wait(100);
    const all = await (await fetch('/data/monsters.json')).json();
    const txt = id => (d.getElementById(id) ? d.getElementById(id).innerText : '').replace(/\\s+/g, ' ').trim();
    for (const i of ids) {
      const m = all[i];
      try {
        w.resetToBlankSheet();
        w.deserializeState(JSON.parse(JSON.stringify(m)));
        await wait(250);
        w.updatePreview();
        await wait(50);
        res.push({ i, name: m.Name, ac: txt('out-ac'), hp: txt('out-hp'), fort: txt('out-fort'), ref: txt('out-ref'),
          will: txt('out-will'), init: txt('out-init'), cmb: txt('out-cmb'), cmd: txt('out-cmd'),
          melee: txt('out-melee'), ranged: txt('out-ranged') });
      } catch (e) { res.push({ i, name: m && m.Name, error: String(e) }); }
    }
  } catch (e) { res.push({ error: String(e) }); }
  document.getElementById('out').textContent = 'ROUNDTRIP' + JSON.stringify(res) + 'END';
};
</script></body></html>"""


def find_browser(explicit=''):
    for path in ([explicit] if explicit else []) + list(BROWSERS):
        if path and os.path.exists(path):
            return path
    for name in ('msedge', 'microsoft-edge', 'google-chrome', 'chromium', 'chrome'):
        found = shutil.which(name)
        if found:
            return found
    return ''


def start_server(page=None):
    # page: HTML served at PROBE_PATH (default: the round-trip probe)
    sys.path.insert(0, BASE_DIR)
    os.chdir(BASE_DIR)
    from server.http_handler import PathMonsterDBRequestHandler

    class Handler(PathMonsterDBRequestHandler):
        def do_GET(self):
            if self.path.split('#')[0].split('?')[0] == PROBE_PATH:
                body = (page or PROBE_HTML).encode('utf-8')
                self.send_response(200)
                self.send_header('Content-Type', 'text/html; charset=utf-8')
                self.send_header('Content-Length', str(len(body)))
                self.send_header('Cache-Control', 'no-store')
                self.end_headers()
                self.wfile.write(body)
                return
            super().do_GET()

        def log_message(self, *args):
            pass

    class Server(socketserver.ThreadingTCPServer):
        daemon_threads = True
        allow_reuse_address = False

    httpd = Server(('127.0.0.1', 0), Handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, httpd.server_address[1]


def run_batch(browser, port, indices, profile_dir):
    url = f'http://127.0.0.1:{port}{PROBE_PATH}#i=' + ','.join(map(str, indices))
    budget = 15000 + 900 * len(indices)
    cmd = [browser, '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
           f'--user-data-dir={profile_dir}', f'--virtual-time-budget={budget}', '--dump-dom', url]
    proc = subprocess.run(cmd, capture_output=True, timeout=60 + 3 * len(indices))
    out = proc.stdout.decode('utf-8', 'replace')
    m = re.search(r'ROUNDTRIP(.*?)END', out, re.S)
    if not m:
        raise RuntimeError('the browser returned no result (is the editor loading?)')
    return json.loads(html.unescape(m.group(1)))


def pick(monsters, args):
    idx = list(range(len(monsters)))
    if args.names:
        wanted = {n.strip().lower() for n in args.names.split(';') if n.strip()}
        return [i for i in idx if str(monsters[i].get('Name', '')).lower() in wanted]
    if args.feats:
        feats = [f.strip().lower() for f in args.feats.split(';') if f.strip()]
        idx = [i for i in idx if any(f in str(monsters[i].get('Feats') or '').lower() for f in feats)]
    idx = [i for i in idx if monsters[i].get('Melee') or monsters[i].get('Ranged') or monsters[i].get('AC')]
    if args.sample and len(idx) > args.sample:
        idx = sorted(random.Random(args.seed).sample(idx, args.sample))
    return idx


def roundtrip_main(argv=None):
    ap = argparse.ArgumentParser(description='Compare official stat blocks with the editor preview.')
    ap.add_argument('--sample', type=int, default=300, help='random official monsters to check (0 = all)')
    ap.add_argument('--seed', type=int, default=1)
    ap.add_argument('--names', default='', help='exact names separated by ";"')
    ap.add_argument('--feats', default='', help='only monsters with one of these feats (";" separated)')
    ap.add_argument('--batch', type=int, default=30, help='monsters per browser run')
    ap.add_argument('--browser', default='', help='path to msedge / chrome')
    ap.add_argument('--report', default=REPORT_FILE)
    args = ap.parse_args(argv)

    browser = find_browser(args.browser)
    if not browser:
        print('No Edge/Chrome found: pass --browser PATH.')
        return 2
    with open(os.path.join(BASE_DIR, 'data', 'monsters.json'), encoding='utf-8') as f:
        monsters = json.load(f)
    allow = {}
    if os.path.exists(ALLOW_FILE):
        with open(ALLOW_FILE, encoding='utf-8') as f:
            allow = {k.lower(): v for k, v in json.load(f).items() if not k.startswith('_')}
    indices = pick(monsters, args)
    if not indices:
        print('No monster matches the selection.')
        return 2

    httpd, port = start_server()
    profile = tempfile.mkdtemp(prefix='pmdb-roundtrip-')
    results, errors = [], []
    started = time.time()
    def check(chunk):
        # A batch that hangs or fails is split in halves until the single monster
        # that breaks the editor is found; that one is reported as an error.
        try:
            results.extend(run_batch(browser, port, chunk, profile))
        except (RuntimeError, subprocess.TimeoutExpired, ValueError) as e:
            if len(chunk) == 1:
                errors.append({'i': chunk[0], 'name': monsters[chunk[0]].get('Name'),
                               'error': 'timed out: the editor hangs on this record'
                               if isinstance(e, subprocess.TimeoutExpired) else str(e)})
            else:
                half = len(chunk) // 2
                check(chunk[:half])
                check(chunk[half:])

    try:
        for b in range(0, len(indices), args.batch):
            check(indices[b:b + args.batch])
            print(f'  {min(b + args.batch, len(indices))}/{len(indices)} checked', flush=True)
    finally:
        httpd.shutdown()
        shutil.rmtree(profile, ignore_errors=True)

    field_counts = {f: 0 for f in FIELDS}
    mismatched = []
    for r in results:
        if 'i' not in r or r.get('error'):
            errors.append(r)
            continue
        m = monsters[r['i']]
        diffs = compare(m, r, allow.get(str(m.get('Name', '')).lower()))
        if diffs:
            for f in diffs:
                field_counts[f] += 1
            mismatched.append({'name': m.get('Name'), 'source': m.get('Source'), 'feats': m.get('Feats'),
                               'diffs': diffs})
    checked = len(results) - sum(1 for r in results if r.get('error') or 'i' not in r)
    report = {
        'checked': checked, 'exact': checked - len(mismatched), 'mismatched': len(mismatched),
        'mismatch_by_field': field_counts, 'errors': errors, 'seconds': round(time.time() - started, 1),
        'monsters': mismatched,
    }
    os.makedirs(os.path.dirname(args.report), exist_ok=True)
    tmp = args.report + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(report, f, ensure_ascii=False, indent=1)
    os.replace(tmp, args.report)
    print(f"Checked {checked}: {report['exact']} exact, {len(mismatched)} with differences, {len(errors)} errors.")
    print('Differences by field: ' + ', '.join(f'{k} {v}' for k, v in field_counts.items() if v))
    print(f'Report: {args.report}')
    return 0



# ====================================================================================
# 2. Probe and screenshot
# ====================================================================================
# Run a piece of JavaScript against the real editor (html/index.html) and return its
# JSON answer, or take a screenshot. Uses the in-process server of section 1.
#
#   result = run_probe("return { hp: d.getElementById('out-hp').innerText };")
#
# The code is the body of `async (w, d, wait) => { ... }`: w = editor window, d = its
# document, wait(ms) = sleep. It runs after the editor scripts and reference data are
# loaded. Used by test_all.py (server parity) and by hand while developing.
#
#   screenshot(code, 'shot.png', 1400, 900)   # PNG of the editor after running the code
# Headless windows are never narrower than about 500 px.
PAGE = """<!DOCTYPE html><html><body>
<iframe id="f" src="index.html" style="width:1300px;height:900px"></iframe>
<pre id="out">pending</pre>
<script>
const wait = ms => new Promise(r => setTimeout(r, ms));
document.getElementById('f').onload = async () => {
  const w = document.getElementById('f').contentWindow, d = w.document;
  let res;
  try {
    for (let t = 0; t < 100 && typeof w.deserializeState !== 'function'; t++) await wait(100);
    for (let t = 0; t < 50 && !(w.PMDBUmr && w.PMDBUmr.isReady()); t++) await wait(100);
    await wait(300);
    res = await (async (w, d, wait) => { __CODE__ })(w, d, wait);
  } catch (e) { res = { error: String(e && e.stack || e) }; }
  document.getElementById('out').textContent = 'PROBE' + JSON.stringify(res) + 'END';
};
</script></body></html>"""


def run_probe(code, budget_ms=30000, browser=''):
    browser = find_browser(browser)
    if not browser:
        raise RuntimeError('no Edge/Chrome found for the headless probe')
    page = PAGE.replace('__CODE__', code)
    httpd, port = start_server(page)
    try:
        with tempfile.TemporaryDirectory(prefix='pmdb-probe-') as profile:
            url = f'http://127.0.0.1:{port}{PROBE_PATH}'
            cmd = [browser, '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
                   f'--user-data-dir={profile}', f'--virtual-time-budget={budget_ms}', '--dump-dom', url]
            proc = subprocess.run(cmd, capture_output=True, timeout=120 + budget_ms // 1000)
    finally:
        httpd.shutdown()
        httpd.server_close()
    out = proc.stdout.decode('utf-8', 'replace')
    m = re.search(r'PROBE(.*?)END', out, re.S)
    if not m:
        raise RuntimeError('the browser returned no result (is the editor loading?)')
    return json.loads(html.unescape(m.group(1)))


SHOT_PAGE = """<!DOCTYPE html><html><head><style>html,body{margin:0;height:100%;overflow:hidden}
iframe{border:0;width:100vw;height:100vh;display:block}</style></head><body>
<iframe id="f" src="__SRC__"></iframe>
<script>
const wait = ms => new Promise(r => setTimeout(r, ms));
document.getElementById('f').onload = async () => {
  const w = document.getElementById('f').contentWindow, d = w.document;
  try {
    for (let t = 0; t < 100 && typeof w.deserializeState !== 'function' && !w.PMDBData; t++) await wait(100);
    await wait(400);
    await (async (w, d, wait) => { __CODE__ })(w, d, wait);
  } catch (e) { d.body.insertAdjacentHTML('afterbegin', '<pre style="color:red">' + String(e && e.stack || e) + '</pre>'); }
};
</script></body></html>"""


def screenshot(code, path, width=1400, height=900, page='index.html', budget_ms=15000, browser=''):
    # PNG of a page (html/index.html by default) after running `code` in it, like run_probe
    browser = find_browser(browser)
    if not browser:
        raise RuntimeError('no Edge/Chrome found for the headless screenshot')
    httpd, port = start_server(SHOT_PAGE.replace('__SRC__', page).replace('__CODE__', code))
    try:
        with tempfile.TemporaryDirectory(prefix='pmdb-shot-') as profile:
            url = f'http://127.0.0.1:{port}{PROBE_PATH}'
            cmd = [browser, '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
                   '--hide-scrollbars', f'--user-data-dir={profile}', f'--virtual-time-budget={budget_ms}',
                   f'--window-size={width},{height}', f'--screenshot={os.path.abspath(path)}', url]
            subprocess.run(cmd, capture_output=True, timeout=120 + budget_ms // 1000)
    finally:
        httpd.shutdown()
        httpd.server_close()
    return os.path.exists(path)


def probe_main(argv):
    # probe "code"  |  shot out.png [--size 1400x900] "code"
    if argv[:1] == ['shot']:
        out, size, rest = argv[1], '1400x900', argv[2:]
        if rest[:1] == ['--size']:
            size, rest = rest[1], rest[2:]
        sw, sh = (int(x) for x in size.split('x'))
        print(screenshot(rest[0] if rest else '', out, sw, sh))
        return 0
    code = argv[1] if len(argv) > 1 else "return {title: d.title};"
    print(json.dumps(run_probe(code), indent=1, ensure_ascii=False))
    return 0


# ====================================================================================
# 3. Server parity check
# ====================================================================================
# The record the server writes for a saved editor state (server/monster_formatter.py
# format_monster_from_state) must show the same numbers as the editor preview of that
# state. For each fixture an official monster is loaded into the real editor, changed
# (template, added feat, picked special attack), and the preview values plus
# serializeState() are read. The state is then
# formatted in Python and every field is compared. Exit code 1 when a field differs.
# test_all.py runs the default fixtures.
# name, changes made in the editor before saving; optional: id (label when a monster is used
# twice), options (#in-combat-options), mr, armor (#in-armor-name), state (a hand-made editor
# state instead of an official monster)
FIXTURES = [
    {'name': 'Hill Giant', 'template': 'Advanced', 'feats_add': 'Iron Will',
     'live': [{'rule': 'trample', 'params': {'dice': '2d6'}}]},
    {'name': 'Young Red Dragon', 'template': 'Giant', 'feats_add': 'Ability Focus (breath weapon)', 'live': []},
    {'name': 'Ghoul', 'template': 'Advanced', 'feats_add': '', 'live': [{'rule': 'web', 'params': {}}]},
    {'name': 'Imp', 'template': '', 'feats_add': 'Lightning Reflexes', 'feats_remove': 'Dodge', 'live': []},
    {'name': 'Bulette', 'template': 'Fiendish', 'feats_add': '', 'live': [{'rule': 'pounce', 'params': {}}]},
    {'name': 'Ogre', 'template': 'Skeleton', 'feats_add': 'Weapon Focus (greatclub)', 'bab_add': 2, 'live': []},
    {'name': 'Goblin', 'template': 'Young', 'feats_add': 'Improved Critical (short sword)', 'live': []},
    {'name': 'Hill Giant', 'id': 'Hill Giant + Power Attack', 'template': '', 'feats_add': '', 'live': [],
     'options': 'power_attack'},
    {'name': 'Adaro', 'template': '', 'feats_add': 'Combat Expertise', 'live': [], 'options': 'deadly_aim,combat_expertise'},
    {'name': 'Boojum Snark', 'template': '', 'feats_add': 'Improved Grapple M, Dodge M, Alertness M, Weapon Focus (bite) M',
     'live': [], 'mr': 5},
    {'name': 'Bulette', 'id': 'Bulette + Improved Natural Attack', 'template': '',
     'feats_add': 'Improved Natural Attack (bite), Improved Critical (bite) M, Power Attack', 'live': [], 'mr': 2,
     'options': 'power_attack'},
    {'name': 'Hobgoblin', 'template': '', 'feats_add': 'Stealthy', 'live': [], 'armor': 'Full Plate'},
]

PARITY_PROBE = r"""
const fixtures = __FIXTURES__;
const all = await (await fetch('/data/monsters.json')).json();
const txt = id => (d.getElementById(id) ? d.getElementById(id).textContent : '').replace(/\s+/g, ' ').trim();
const out = [];
for (const fx of fixtures) {
  const label = fx.id || fx.name;
  const m = fx.state || all.find(x => x.Name === fx.name);
  if (!m) { out.push({ name: label, error: 'not found' }); continue; }
  w.resetToBlankSheet();
  w.deserializeState(JSON.parse(JSON.stringify(m)));
  await wait(300);
  if (fx.mr) d.getElementById('in-mr').value = String(fx.mr);
  if (fx.armor !== undefined) d.getElementById('in-armor-name').value = fx.armor;
  if (fx.options !== undefined) d.getElementById('in-combat-options').value = fx.options;
  if (fx.template) d.getElementById('in-template-applied').value = fx.template;
  const feats = d.getElementById('in-feats');
  let list = (feats.value || '').split(/,(?![^(]*\))/).map(s => s.trim()).filter(Boolean);
  if (fx.feats_remove) list = list.filter(f => f.toLowerCase() !== fx.feats_remove.toLowerCase());
  if (fx.feats_add) list.push(fx.feats_add);
  feats.value = list.join(', ');
  d.getElementById('in-special-attacks-live').value = fx.live.length ? JSON.stringify(fx.live) : '';
  if (fx.bab_add) d.getElementById('in-bab').value = String((parseInt(d.getElementById('in-bab').value, 10) || 0) + fx.bab_add);
  w.updatePreview(); await wait(150); w.updatePreview(); await wait(80);
  const optLine = k => d.getElementById(`wrap-${k}-options`) && !d.getElementById(`wrap-${k}-options`).hidden
    ? txt(`out-${k}-options-label`) + ': ' + txt(`out-${k}-options`) : '';
  out.push({
    name: label,
    preview: {
      options: [optLine('melee'), optLine('ranged')].filter(Boolean).join('; '), mr: txt('out-mr'), ac: txt('out-ac'), hp: txt('out-hp'), fort: txt('out-fort'), ref: txt('out-ref'), will: txt('out-will'),
      init: txt('out-init'), cmb: txt('out-cmb'), cmd: txt('out-cmd'), melee: txt('out-melee'), ranged: txt('out-ranged'),
      sa: txt('out-special-attacks'), skills: txt('out-skills'), cr: txt('out-cr'), str: txt('out-str'), con: txt('out-con'),
      size: txt('out-size') },
    state: JSON.parse(w.serializeState())
  });
}
return out;
"""


def _lead_int(text):
    m = re.search(r'[+-]?\d+', str(text or ''))
    return int(m.group(0)) if m else None


def _skills(text):
    return sorted(p.strip() for p in re.split(r',(?![^(]*\))', str(text or '')) if p.strip())


def parity_compare(preview, rec):
    # -> {field: (preview, server)} for every difference
    diffs = {}
    ac = [int(x) for x in re.findall(r'\d+', preview['ac'].split('(')[0])[:3]]
    srv_ac = [_lead_int(rec.get('AC')), _lead_int(rec.get('AC_Touch')), _lead_int(rec.get('AC_Flat-footed'))]
    if ac != srv_ac:
        diffs['ac'] = (ac, srv_ac)
    pairs = [('hp', 'HP'), ('fort', 'Fort'), ('ref', 'Ref'), ('will', 'Will'), ('init', 'Init'),
             ('cmb', 'CMB'), ('cmd', 'CMD'), ('str', 'Str'), ('con', 'Con')]
    for pk, rk in pairs:
        a, b = _lead_int(preview[pk]), _lead_int(rec.get(rk))
        if a != b:
            diffs[pk] = (preview[pk], rec.get(rk))
    for pk, rk in (('melee', 'Melee'), ('ranged', 'Ranged'), ('sa', 'SpecialAttacks'), ('cr', 'CR'), ('size', 'Size'),
                   ('options', 'CombatOptions'), ('mr', 'MR'), ('cmb', 'CMB'), ('cmd', 'CMD')):
        a = re.sub(r'\s+', ' ', str(preview[pk] or '')).strip()
        b = re.sub(r'\s+', ' ', str(rec.get(rk) or '')).strip()
        if a != b:
            diffs[pk] = (a, b)
    if _skills(preview['skills']) != _skills(rec.get('Skills')):
        diffs['skills'] = (preview['skills'], rec.get('Skills'))
    return diffs


def run_parity(fixtures=None):
    sys.path.insert(0, BASE_DIR)
    from server.monster_formatter import format_monster_from_state
    fixtures = fixtures or FIXTURES
    results = run_probe(PARITY_PROBE.replace('__FIXTURES__', json.dumps(fixtures)), budget_ms=20000 + 4000 * len(fixtures))
    if isinstance(results, dict) and results.get('error'):
        raise RuntimeError(results['error'])
    report = []
    for r in results:
        if r.get('error'):
            report.append({'name': r.get('name'), 'error': r['error']})
            continue
        rec = format_monster_from_state(r['state'])
        report.append({'name': r['name'], 'diffs': parity_compare(r['preview'], rec)})
    return report


def parity_main(argv=None):
    ap = argparse.ArgumentParser(description='Compare the editor preview with the server-formatted record.')
    ap.add_argument('--names', default='', help='only these fixtures, ";"-separated')
    ap.add_argument('--json', action='store_true')
    args = ap.parse_args(argv)
    fixtures = FIXTURES
    if args.names:
        wanted = {n.strip().lower() for n in args.names.split(';') if n.strip()}
        fixtures = [f for f in FIXTURES if f['name'].lower() in wanted]
    report = run_parity(fixtures)
    if args.json:
        print(json.dumps(report, indent=1, ensure_ascii=False))
    bad = 0
    for r in report:
        if r.get('error') or r['diffs']:
            bad += 1
            print(f"{r['name']}: {r.get('error') or ''}")
            for k, (a, b) in (r.get('diffs') or {}).items():
                print(f'  {k}: preview {a!r} | server {b!r}')
        else:
            print(f"{r['name']}: same")
    return 1 if bad else 0



def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    cmd = argv[0] if argv else ''
    if cmd == 'roundtrip':
        return roundtrip_main(argv[1:])
    if cmd == 'parity':
        return parity_main(argv[1:])
    if cmd in ('probe', 'shot'):
        return probe_main(argv)
    print('usage: python tools/browser_check.py roundtrip|parity|probe|shot ...')
    return 2


if __name__ == '__main__':
    sys.exit(main())
