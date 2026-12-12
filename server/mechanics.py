# Game mechanics of saved records: the server half of js/mechanics.js.
#
# One spec, two interpreters: every rule here has a twin in js/mechanics.js (editor
# preview) and both read the same data files. Change both together. Sections:
#   1. Feat effects            data/feat_effects.json   (js: window.PMDBFeatEffects)
#   2. Text numbers follow stat changes  data/umr.json text_shift, armor.json  (js: window.PMDBStatShift)
#   3. Special attack picker   data/umr.json attacks    (js: window.PMDBUmr)
#   4. Monster templates       data/template.json       (js: window.PMDBTemplates)
#
import json
import os
import re
import threading

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FEATS_FILE = os.path.join(BASE, 'data', 'feat_effects.json')
UMR_FILE = os.path.join(BASE, 'data', 'umr.json')
STATS = ('str', 'dex', 'con', 'int', 'wis', 'cha')


def _key(name):
    return re.sub(r'[^a-z0-9]', '', str(name or '').lower())


def _mod(score):
    return None if score is None else (score - 10) // 2


def split_top(text, seps=','):
    # "A (b, c), D" -> ['A (b, c)', 'D']: separators inside brackets stay
    out, depth, cur = [], 0, ''
    for ch in str(text or ''):
        if ch in '([':
            depth += 1
        elif ch in ')]':
            depth = max(0, depth - 1)
        if ch in seps and depth == 0:
            out.append(cur.strip())
            cur = ''
        else:
            cur += ch
    if cur.strip():
        out.append(cur.strip())
    return out


# =====================================================================================
# 1. Feat effects (data/feat_effects.json)
# =====================================================================================
# Automatic feat effects for saved records (data/feat_effects.json).
#
# Same rules as js/mechanics.js, for the values the server writes from an editor
# state (server/monster_formatter.py format_monster_from_state):
#  - printed values (typed saves, AC dodge / natural from the imported AC line) already
#    contain the feats of the stat block they came from, so they get only the difference
#    between the current feat line (in-feats) and in-feats-baseline;
#  - Power Attack, Deadly Aim and Combat Expertise are options: the stat block lines never
#    fold them in; switched on, they get their own line (record field CombatOptions);
#  - mythic feats (M / MF marks) add their "mythic" effect, tier = the creature's MR.

NUMERIC = ('fort', 'ref', 'will', 'ac_dodge', 'ac_natural', 'init')
_feat_cache = {'mtime': None, 'spec': None}


def load_spec():
    # data/feat_effects.json, read again only when the file changes
    try:
        mtime = os.path.getmtime(FEATS_FILE)
    except OSError:
        return {'feats': {}, 'options': {}}
    if _feat_cache['mtime'] != mtime:
        with open(FEATS_FILE, encoding='utf-8') as fh:
            spec = json.load(fh)
        spec['_by_key'] = {_key(n): fx for n, fx in spec.get('feats', {}).items()}
        _feat_cache.update(mtime=mtime, spec=spec)
    return _feat_cache['spec']


def parse_token(token, by_key):
    # "Weapon Focus (bite) B" -> ('Weapon Focus', 'bite', 'B'); * dropped
    tok = str(token or '').strip().strip(':;. ')
    tok = re.sub(r'\s*\*+\s*$', '', tok)
    mark = ''
    m = re.match(r'^([\s\S]*?[a-z0-9)\]])\s*(BMF|MF|BM|MB|B|M)$', tok)
    if m:
        tok = re.sub(r'\s*\*+\s*$', '', m.group(1).strip())
        mark = m.group(2)
    m = re.match(r'^([^(\[]+?)\s*[(\[]([\s\S]*)[)\]]\s*$', tok)
    name, param = (m.group(1).strip(), m.group(2).strip()) if m else (tok, '')
    if not mark and _key(name) not in by_key:
        m = re.match(r'^([\s\S]*?[a-z])\s*(BMF|MF|BM|MB|B|M)$', name)
        if m and _key(m.group(1)) in by_key:
            name, mark = m.group(1).strip(), m.group(2)
    return name, param, mark


def tier_value(v, tier):
    # 'tier' / 'half_tier' / number -> number
    if v == 'tier':
        return tier
    if v == 'half_tier':
        return tier // 2
    try:
        return int(v or 0)
    except (TypeError, ValueError):
        return 0


def totals(feat_text, spec=None, tier=0):
    # Sums of the numeric effects of a feat line, plus the options it unlocks (js/mechanics.js totals).
    spec = spec or load_spec()
    by_key = spec.get('_by_key') or {_key(n): fx for n, fx in spec.get('feats', {}).items()}
    names = {_key(n): n for n in spec.get('feats', {})}
    tier = max(0, int(tier or 0))
    t = {k: 0 for k in NUMERIC}
    t.update(options=set(), mythic_options=set(), option_dodge=0, toughness=False, toughness_mult=1,
             finesse=False, finesse_damage=False, cmb_dex=False, multiattack=False, two_weapon=False,
             furious_focus=False, weapon=[], maneuver={}, aoo='', tier=tier)
    seen = set()
    mythic_focus = []
    for token in split_top(feat_text):
        name, param, mark = parse_token(token, by_key)
        fx = by_key.get(_key(name))
        if not fx:
            continue
        name = names.get(_key(name), name)
        once = _key(name) + '|' + (param.lower() if fx.get('per_weapon') or fx.get('skill_param') else '')
        if once in seen and not fx.get('stacks'):
            continue
        seen.add(once)
        my = (fx.get('mythic') or {}) if 'M' in mark else {}
        times = 1
        m = re.match(r'^x?\s*(\d+)$', param, re.I)
        if fx.get('stacks') and m:
            times = int(m.group(1))
        for k in NUMERIC:
            if fx.get(k):
                t[k] += fx[k] * times
            if k in my and name != 'Combat Expertise':
                t[k] += tier_value(my[k], tier)
        if fx.get('hp') == 'toughness':
            t['toughness'] = True
            if my.get('hp') == 'double':
                t['toughness_mult'] = 2
        if fx.get('finesse'):
            t['finesse'] = True
            if my.get('finesse_damage'):
                t['finesse_damage'] = True
        if fx.get('cmb_dex'):
            t['cmb_dex'] = True
        if fx.get('secondary_natural'):
            t['multiattack'] = True
        if fx.get('two_weapon'):
            t['two_weapon'] = True
        if fx.get('furious_focus'):
            t['furious_focus'] = True
        if fx.get('option'):
            t['options'].add(fx['option'])
            if my.get('damage_per_step'):
                t['mythic_options'].add(fx['option'])
            if fx['option'] == 'combat_expertise' and my.get('ac_dodge'):
                t['option_dodge'] = tier_value(my['ac_dodge'], tier)
        if fx.get('aoo'):
            t['aoo'] = 'unlimited' if my.get('aoo') == 'unlimited' or t['aoo'] == 'unlimited' else fx['aoo']
        if fx.get('maneuver'):
            mv = t['maneuver'].setdefault(fx['maneuver'], {'cmb': 0, 'cmd': 0})
            mv['cmb'] += (fx.get('cmb') or 0) + tier_value(my.get('cmb'), tier)
            mv['cmd'] += (fx.get('cmd') or 0) + tier_value(my.get('cmd'), tier)
        if fx.get('per_weapon'):
            t['weapon'].append({'name': name, 'param': param,
                                'attack': (fx.get('attack') or 0) + tier_value(my.get('attack'), tier),
                                'damage': (fx.get('damage') or 0) + tier_value(my.get('damage'), tier),
                                'threat': 1 if fx.get('threat') == 'double' else 0,
                                'dice': fx.get('dice_step') or 0, 'crit': tier_value(my.get('crit_mult'), tier)})
            if my.get('doubles'):
                mythic_focus.append((my['doubles'], param.lower()))
    # mythic Weapon Focus doubles Greater Weapon Focus for the same weapon as well
    for doubles, param in mythic_focus:
        for w in t['weapon']:
            if w['name'] == doubles and w['param'].lower() == param:
                w['attack'] *= 2
    return t


def printed_delta(current_feats, baseline_feats, spec=None, tier=0):
    # What printed values gain (or lose) from feats added (removed) since import.
    spec = spec or load_spec()
    cur, base = totals(current_feats, spec, tier), totals(baseline_feats, spec, tier)
    return {k: cur[k] - base[k] for k in ('fort', 'ref', 'will', 'ac_dodge', 'ac_natural')}


# ---- weapon matching (same as js/mechanics.js) ----
_IRREGULAR = {'hooves': 'hoof', 'feet': 'foot', 'teeth': 'tooth'}


def _singular(w):
    if w in _IRREGULAR:
        return _IRREGULAR[w]
    if w.endswith('ies'):
        return w[:-3] + 'y'
    if w.endswith('ches') or w.endswith('shes'):
        return w[:-2]
    if len(w) > 1 and w.endswith('s') and not w.endswith('ss'):
        return w[:-1]
    return w


def _words(text):
    t = re.sub(r"\+\d+|\bmwk\b|\bmasterwork\b|\bcold iron\b|\bsilver(ed)?\b|\badamantine\b|\b\d+\b", ' ',
               str(text or '').lower())
    return [_singular(w) for w in re.split(r"[^a-z']+", t) if w]


def matches_weapon(param, attack_name):
    # Does a feat parameter ("bite", "claw", "bite, claws") name this attack?
    p = str(param or '').strip()
    if not p:
        return False
    attack = set(_words(attack_name))
    groups = [_words(x) for x in re.split(r',|\band\b|\bor\b|/', p, flags=re.I)]
    return any(ws and all(w in attack for w in ws) for ws in groups)


def weapon_bonus(t, attack_name):
    b = {'attack': 0, 'damage': 0, 'threat': 0, 'dice': 0, 'crit': 0}
    for w in t.get('weapon', []):
        if matches_weapon(w['param'], attack_name):
            b['attack'] += w['attack']
            b['damage'] += w['damage']
            b['threat'] = max(b['threat'], w['threat'])
            b['dice'] += w.get('dice', 0)
            b['crit'] = max(b['crit'], w.get('crit', 0))
    return b


# ---- damage dice steps (Improved Natural Attack; PF1 size progression, js stepDice) ----
_CHAIN_A = ['1', '1d2', '1d3', '1d4', '1d6', '1d8', '2d6', '3d6', '4d6', '6d6', '8d6', '12d6']
_CHAIN_B = ['1d10', '2d8', '3d8', '4d8', '6d8', '8d8', '12d8']
_DICE_UP = {'2d4': '2d6', '1d12': '3d6', '2d10': '4d8'}
_DICE_DOWN = {'2d4': '1d6', '1d12': '1d10', '2d10': '2d8', '1d10': '1d8'}


def step_dice(dice, steps):
    d = str(dice or '').lower()
    for _ in range(abs(steps)):
        up = steps > 0
        if up and d in _DICE_UP:
            d = _DICE_UP[d]
            continue
        if not up and d in _DICE_DOWN:
            d = _DICE_DOWN[d]
            continue
        chain = _CHAIN_A if d in _CHAIN_A else _CHAIN_B if d in _CHAIN_B else None
        if not chain:
            return dice
        j = chain.index(d) + (1 if up else -1)
        if j < 0 or j >= len(chain):
            return d
        d = chain[j]
    return d


def shift_crit_mult(crit, steps):
    # "/19-20/x3 plus grab" with the critical multiplier raised (mythic Improved Critical)
    if not steps:
        return crit
    text = str(crit or '')
    m = re.search(r'/[x\u00d7](\d)', text)
    cur = int(m.group(1)) if m else 2
    nxt = max(2, min(6, cur + steps))
    if m:
        return text.replace(m.group(0), '', 1) if nxt == 2 else text.replace(m.group(0), f'/x{nxt}', 1)
    if nxt == 2:
        return text
    th = re.match(r'^/\d+[-\u2013]20', text)
    at = th.end() if th else 0
    return text[:at] + f'/x{nxt}' + text[at:]


# ---- combat maneuver feats: "+14 (+16 grapple)" / "27 (29 vs. grapple)" ----
def maneuver_items(t, which, main):
    out = []
    for k in sorted(t['maneuver']):
        b = t['maneuver'][k].get(which) or 0
        if b:
            v = main + b
            out.append(f'{v:+d} {k}' if which == 'cmb' else f'{v} vs. {k}')
    return out


def shift_maneuver_text(text, which, cur, base):
    # Printed CMB/CMD text: the "vs. X" numbers move by the maneuver feats added / removed since import
    out = str(text or '')
    mm = re.match(r'^\s*([+-]?\d+)', out)
    if not mm:
        return out
    main = int(mm.group(1))
    for k in list(cur['maneuver']) + [x for x in base['maneuver'] if x not in cur['maneuver']]:
        d = (cur['maneuver'].get(k) or {}).get(which, 0) - (base['maneuver'].get(k) or {}).get(which, 0)
        if not d:
            continue
        rx = rf'([+-]\d+)(\s+{re.escape(k)})\b' if which == 'cmb' else rf'(\d+)(\s+vs\.?\s+{re.escape(k)})\b'
        hit = re.search(rx, out, re.I)
        if hit:
            v = int(hit.group(1)) + d
            if v == main:
                out = re.sub(r',?\s*' + re.escape(hit.group(0)), '', out, count=1)
                out = re.sub(r'\(\s*,\s*', '(', out, count=1)
                out = re.sub(r'\s*\(\s*\)', '', out, count=1)
            else:
                out = out.replace(hit.group(0), (f'{v:+d}' if which == 'cmb' else str(v)) + hit.group(2), 1)
        elif d > 0:
            v = main + (cur['maneuver'].get(k) or {}).get(which, 0)
            item = f'{v:+d} {k}' if which == 'cmb' else f'{v} vs. {k}'
            out = re.sub(r'\)\s*$', f', {item})', out) if re.search(r'\)\s*$', out) else f'{out} ({item})'
    return out


# ---- combat options (Power Attack & co., js/mechanics.js) ----
def option_step(bab):
    return 1 + max(0, int(bab or 0)) // 4


def option_damage(t, option, step, mult):
    per = 3 if option in t.get('mythic_options', set()) else 2
    return (step * per * mult) // 2


_NATURAL = re.compile(r'\b(bite|bites|claw|claws|gore|slam|slams|sting|stings|talon|talons|tail|tail slap|wing|wings|hoof|hooves|tentacle|tentacles|pincer|pincers|rake|rakes|tongue|horn|horns|butt|swarm|touch)\b', re.I)
_SECONDARY_NATURAL = re.compile(r'\b(tail|tail slap|wing|wings|hoof|hooves|tentacle|tentacles|pincer|pincers|tail sweep)\b', re.I)
_TWO_HANDED = re.compile(r'\b(great|greatsword|greataxe|greatclub|falchion|glaive|guisarme|halberd|lance|longspear|ranseur|scythe|spear|earth breaker|bardiche|bec de corbin|heavy flail|lucerne hammer|maul|two-handed|tetsubo|nodachi|naginata|ogre hook|horsechopper|elven curve blade|fauchard|mancatcher)\b', re.I)


def is_natural(name):
    return bool(_NATURAL.search(str(name or '')))


def power_attack_multiplier(name, info):
    # Damage multiplier of the Power Attack step for one attack (js powerAttackMultiplier)
    if re.search(r'\boff-hand\b', name, re.I) or info.get('secondary'):
        return 1
    share = info.get('str_share')
    if share == 'high':
        return 3
    if share == 'low':
        return 1
    if share == 'normal':
        return 2
    if info.get('lone') and _NATURAL.search(name):
        return 3
    if info.get('secondary') or (_SECONDARY_NATURAL.search(name) and info.get('count', 1) > 1):
        return 1
    if _NATURAL.search(name):
        return 2
    if _TWO_HANDED.search(name):
        return 3
    return 2


def shift_threat(lo, steps):
    # 20 -> 19-20 -> 17-20 (Improved Critical added) and back; JS Math.round = half up
    size = 21 - lo
    if steps > 0:
        size *= 2
    elif steps < 0:
        size = max(1, int(size / 2 + 0.5))
    return 21 - size


def threat_text(lo):
    return '' if lo >= 20 else f'/{lo}-20'


# =====================================================================================
# 2. Numbers written inside stat block text follow stat changes
# =====================================================================================
# Numbers written inside stat block text follow stat changes (saved records).
#
# Same rules as js/mechanics.js (editor preview). An imported stat block carries
# its stats at import in in-stats-baseline ({"hd", "size", "str" ... "cha"}, set by
# the converters) and its feat line in in-feats-baseline. When the final numbers
# differ (ability scores, HD, size, templates, feats), the numbers typed in text
# move by the change of the value that governs them:
#   - "DC N" in special attacks / special abilities: + change of 1/2 HD + change of the
#     ability modifier of the rule (data/umr.json: rules dc_stat, picker attacks dc,
#     text_shift.dc_stats; Con becomes Cha for a creature without a Con score)
#     + 2 per Ability Focus for that ability added since import;
#   - skill bonuses: change of the skill's ability modifier, size (Stealth, Fly), skill
#     feats added or removed (data/feat_effects.json skills / skill_param; mythic +2) and
#     armor check penalty (armor / shield names at import vs. now, data/armor.json,
#     text_shift.acp_skills);
#   - SLA DCs: change of the Cha modifier.
# No baseline (new or older creatures) means no change.

ARMOR_FILE = os.path.join(BASE, 'data', 'armor.json')
_file_cache = {}


def _load(path):
    try:
        mtime = os.path.getmtime(path)
    except OSError:
        return {}
    hit = _file_cache.get(path)
    if not hit or hit[0] != mtime:
        with open(path, encoding='utf-8') as fh:
            hit = (mtime, json.load(fh))
        _file_cache[path] = hit
    return hit[1]


def rules():
    # -> (dc_stats {name: stat}, skill_abilities, size_skills, skill feats {key: fx}, acp skills)
    umr = _load(UMR_FILE)
    dc = {}
    for r in (umr.get('rules') or {}).values():
        if isinstance(r, dict) and r.get('dc_stat'):
            dc[r['name'].lower()] = r['dc_stat']
    for k, a in (umr.get('attacks') or {}).items():
        if not k.startswith('_') and isinstance(a, dict) and a.get('dc'):
            dc[a['name'].lower()] = a['dc']
    ts = umr.get('text_shift') or {}
    dc.update({k.lower(): v for k, v in (ts.get('dc_stats') or {}).items()})
    acp_skills = [s.lower() for s in ts.get('acp_skills') or []]
    feats = {re.sub(r'[^a-z0-9]', '', n.lower()): fx for n, fx in (_load(FEATS_FILE).get('feats') or {}).items()
             if isinstance(fx, dict) and ('skills' in fx or 'skill_param' in fx or 'dc_param' in fx)}
    return dc, ts.get('skill_abilities') or {}, ts.get('size_skills') or {}, feats, acp_skills


def _num(v):
    s = str(v if v is not None else '').strip()
    m = re.match(r'^[+-]?\d+', s)
    return int(m.group(0)) if m else None


def parse_baseline(value):
    # in-stats-baseline text -> dict or None
    if isinstance(value, dict):
        data = value
    else:
        try:
            data = json.loads(value) if str(value or '').strip() else None
        except ValueError:
            data = None
    if not isinstance(data, dict):
        return None
    out = {'hd': _num(data.get('hd')) or 0, 'size': str(data.get('size') or ''), 'bab': _num(data.get('bab'))}
    for s in STATS:
        out[s] = _num(data.get(s))
    # armor / shield at import; older baselines have none (no armor check penalty shift)
    out['armor'] = str(data.get('armor') or '') if 'armor' in data else None
    out['shield'] = str(data.get('shield') or '') if 'shield' in data else None
    return out


def acp_of(name, shield=False):
    # Armor check penalty of an armor or shield name ("+1 mithral breastplate", "mwk heavy steel shield")
    t = re.sub(r'\+\d+', ' ', str(name or '').lower())
    if not t.strip():
        return 0
    mwk = bool(re.search(r'\b(?:mwk|masterwork)\b', t))
    t = re.sub(r'\s+', ' ', re.sub(r'\b(?:mwk|masterwork)\b', ' ', t)).strip()
    armors = _load(ARMOR_FILE)
    pool = [a for a in (armors if isinstance(armors, list) else []) if (a.get('type') == 'Shield') == bool(shield)]
    hit = next((a for a in pool if a['name'].lower() == t), None)
    if not hit:
        inside = sorted((a for a in pool if a['name'].lower() in t), key=lambda a: -len(a['name']))
        hit = inside[0] if inside else None
    if not hit:
        return 0
    acp = int(hit.get('acp') or 0)
    return acp + 1 if mwk and acp < 0 else acp


def baseline_from(basic):
    # The stats a converted record was printed with (JSON text for in-stats-baseline)
    data = {'hd': _num(basic.get('in-hd-amount')) or 0, 'size': str(basic.get('in-size') or 'Medium'),
            'bab': _num(basic.get('in-bab'))}
    for s in STATS:
        data[s] = _num(basic.get('in-' + s))
    data['armor'] = str(basic.get('in-armor-name') or '')
    data['shield'] = str(basic.get('in-shield-name') or '')
    return json.dumps(data, separators=(',', ':'))


def _feat_tokens(text):
    out, depth, cur = [], 0, ''
    for ch in str(text or ''):
        if ch in '([':
            depth += 1
        elif ch in ')]':
            depth = max(0, depth - 1)
        if ch == ',' and depth == 0:
            out.append(cur.strip())
            cur = ''
        else:
            cur += ch
    if cur.strip():
        out.append(cur.strip())
    # -> (name, param, mythic); a mythic mark (M, MF, BM, BMF) adds the feat's mythic effect
    res = []
    for t in out:
        t = re.sub(r'\s*\*+$', '', t.strip())
        mk = re.search(r'\s+(BMF|MF|BM|MB|B|M)$', t)
        if mk:
            t = t[:mk.start()]
        mythic = bool(mk and 'M' in mk.group(1))
        m = re.match(r'^([^(\[]+?)\s*[(\[](.*)[)\]]\s*$', t)
        res.append((m.group(1).strip(), m.group(2).strip(), mythic) if m else (t, '', mythic))
    return res


def skill_feat_bonus(feat_text, skill, hd, feats_spec):
    # Bonus of the feat line on one skill (ranks taken as HD for the 10-rank step)
    total = 0
    skill_l = skill.lower()
    for name, param, mythic in _feat_tokens(feat_text):
        fx = feats_spec.get(re.sub(r'[^a-z0-9]', '', name.lower()))
        if not fx:
            continue
        ten = hd >= 10
        extra = (fx.get('mythic') or {}).get('skills_extra', 0) if mythic else 0
        for sk, val in (fx.get('skills') or {}).items():
            if sk.lower() == skill_l or skill_l.startswith(sk.lower() + ' ('):
                total += (fx.get('skills_ranks10', val) if ten else val) + extra
        if fx.get('skill_param') and param and (param.lower() == skill_l or skill_l.startswith(param.lower())):
            total += fx.get('skill_param_ranks10', fx['skill_param']) if ten else fx['skill_param']
    return total


def focus_count(feat_text, name):
    key = re.sub(r'[^a-z0-9]', '', name.lower())
    n = 0
    for fname, param, _mythic in _feat_tokens(feat_text):
        if re.sub(r'[^a-z0-9]', '', fname.lower()) == 'abilityfocus':
            p = re.sub(r'[^a-z0-9]', '', param.lower())
            if p and (p == key or p.endswith(key) or key.endswith(p)):
                n += 1
    return n


class Shift:
    # Context: baseline vs. final numbers of one creature.
    def __init__(self, baseline, final, feats_now='', feats_base=''):
        self.base = parse_baseline(baseline)
        self.final = final
        self.feats_now, self.feats_base = feats_now or '', feats_base or ''
        self.dc_stats, self.skill_abilities, self.size_skills, self.feat_fx, self.acp_skills = rules()

    @property
    def active(self):
        return self.base is not None

    def _ability_delta(self, stat):
        b, f = self.base, self.final.get('abilities', {})
        sb = stat if not (stat == 'con' and b.get('con') is None) else 'cha'
        sf = stat if not (stat == 'con' and f.get('con') is None) else 'cha'
        mb, mf = _mod(b.get(sb)), _mod(f.get(sf))
        if mb is None or mf is None:
            return 0, sf
        return mf - mb, sf

    def stat_for(self, name):
        key = re.sub(r'\s+', ' ', re.sub(r'\([^)]*\)', ' ', str(name or '').lower())).strip()
        if key in self.dc_stats:
            return self.dc_stats[key]
        words = key.split(' ')
        for i in range(1, len(words)):
            tail = ' '.join(words[i:])
            if tail in self.dc_stats:
                return self.dc_stats[tail]
        return ''

    def dc_delta(self, name):
        # -> (delta, reason) for a DC of the ability called `name`
        if not self.active:
            return 0, ''
        stat = self.stat_for(name)
        if not stat:
            return 0, ''
        parts, total = [], 0
        hd_d = int(self.final.get('hd') or 0) // 2 - int(self.base.get('hd') or 0) // 2
        if hd_d:
            total += hd_d
            parts.append(f'{hd_d:+d} from 1/2 HD')
        ab_d, used = self._ability_delta(stat)
        if ab_d:
            total += ab_d
            parts.append(f'{ab_d:+d} {used.capitalize()}')
        foc = 2 * (focus_count(self.feats_now, name) - focus_count(self.feats_base, name))
        if foc:
            total += foc
            parts.append(f'{foc:+d} Ability Focus')
        return total, ', '.join(parts)

    def shift_dcs(self, text, name):
        # 'DC 15' -> 'DC 17' inside one ability's text
        d, _ = self.dc_delta(name)
        if not d:
            return text
        return re.sub(r'\bDC\s*(\d+)', lambda m: f'DC {int(m.group(1)) + d}', str(text or ''))

    def shift_special_attacks(self, text):
        # each top-level entry by its own name
        out, depth, cur, seps = [], 0, '', []
        for ch in str(text or ''):
            if ch in '([':
                depth += 1
            elif ch in ')]':
                depth = max(0, depth - 1)
            if ch in ',;' and depth == 0:
                out.append(cur)
                seps.append(ch)
                cur = ''
            else:
                cur += ch
        out.append(cur)
        res = ''
        for i, tok in enumerate(out):
            head = re.split(r'\s*[(+]|\s+\d', tok.strip(), maxsplit=1)[0]
            res += self.shift_dcs(tok, head) + (seps[i] if i < len(seps) else '')
        return res

    def skill_delta(self, skill):
        if not self.active:
            return 0, ''
        name = str(skill or '').strip()
        base_name = re.sub(r'\s*\(.*$', '', name)
        parts, total = [], 0
        stat = self.skill_abilities.get(base_name) or self.skill_abilities.get(name)
        if stat:
            b, f = _mod(self.base.get(stat)), _mod(self.final.get('abilities', {}).get(stat))
            if b is not None and f is not None and f != b:
                total += f - b
                parts.append(f'{f - b:+d} {stat.capitalize()}')
        table = self.size_skills.get(base_name)
        if table:
            sd = table.get(self.final.get('size'), 0) - table.get(self.base.get('size'), 0)
            if sd:
                total += sd
                parts.append(f'{sd:+d} size')
        hd_now, hd_base = int(self.final.get('hd') or 0), int(self.base.get('hd') or 0)
        fd = skill_feat_bonus(self.feats_now, name, hd_now, self.feat_fx) - \
            skill_feat_bonus(self.feats_base, name, hd_base, self.feat_fx)
        if fd:
            total += fd
            parts.append(f'{fd:+d} feats')
        if self.base.get('armor') is not None and base_name.lower() in self.acp_skills:
            f = self.final
            ad = (acp_of(f.get('armor'), False) + acp_of(f.get('shield'), True)) - \
                (acp_of(self.base.get('armor'), False) + acp_of(self.base.get('shield'), True))
            if ad:
                total += ad
                parts.append(f'{ad:+d} armor check penalty')
        return total, ', '.join(parts)

    def shift_skill_token(self, token):
        # 'Stealth +8 (+12 in forests)' -> every signed number moves with the skill
        m = re.match(r'^\s*(.+?)\s+(?=[+-]\d)', str(token or ''))
        if not m:
            return token
        d, _ = self.skill_delta(m.group(1))
        if not d:
            return token
        head, rest = token[:m.end()], token[m.end():]
        return head + re.sub(r'([+-])(\d+)', lambda x: f'{int(x.group(1) + x.group(2)) + d:+d}', rest)

    def shift_skills(self, text):
        parts = re.split(r',(?![^(]*\))', str(text or ''))
        return ','.join(self.shift_skill_token(p) for p in parts)

    def cha_delta(self):
        if not self.active:
            return 0
        b, f = _mod(self.base.get('cha')), _mod(self.final.get('abilities', {}).get('cha'))
        return 0 if b is None or f is None else f - b

    def shift_sla(self, text):
        d = self.cha_delta()
        if not d:
            return text
        return re.sub(r'\bDC\s*(\d+)', lambda m: f'DC {int(m.group(1)) + d}', str(text or ''))


# =====================================================================================
# 3. Special attack picker formulas (data/umr.json "attacks")
# =====================================================================================
# Special attack picker formulas for saved records (data/umr.json "attacks").
#
# Same rules as js/mechanics.js (editor preview). A picked attack is stored in the editor
# state as {"rule": "<attacks key>", "params": {...}} in the hidden input
# in-special-attacks-live (a JSON list). Its line is rebuilt from the creature's
# current numbers every time, so HD, ability scores, size, BAB, natural armor and hp
# changes (templates included) move the DC and damage. Token reference: the
# "_format" entry of data/umr.json "attacks".

SIZE_MOD = {'Fine': 8, 'Diminutive': 4, 'Tiny': 2, 'Small': 1, 'Medium': 0,
            'Large': -1, 'Huge': -2, 'Gargantuan': -4, 'Colossal': -8}
_umr_cache = {'mtime': None, 'attacks': {}}


def load_attacks():
    # data/umr.json "attacks", read again only when the file changes
    try:
        mtime = os.path.getmtime(UMR_FILE)
    except OSError:
        return {}
    if _umr_cache['mtime'] != mtime:
        with open(UMR_FILE, encoding='utf-8') as fh:
            data = json.load(fh)
        attacks = {k: v for k, v in (data.get('attacks') or {}).items()
                   if not k.startswith('_') and isinstance(v, dict)}
        _umr_cache.update(mtime=mtime, attacks=attacks)
    return _umr_cache['attacks']


def _signed(n):
    return f'{n:+d}'


def parse_live(value):
    # Hidden input text (or an already parsed list) -> list of {"rule", "params"}
    if isinstance(value, list):
        items = value
    else:
        try:
            items = json.loads(value) if str(value or '').strip() else []
        except ValueError:
            items = []
    out = []
    for it in items if isinstance(items, list) else []:
        if isinstance(it, dict) and it.get('rule'):
            params = it.get('params') if isinstance(it.get('params'), dict) else {}
            out.append({'rule': str(it['rule']), 'params': {str(k): str(v) for k, v in params.items()}})
    return out


def ability_focus_targets(feats_text):
    # "Ability Focus (breath weapon), Iron Will" -> ['breathweapon']
    return [_key(m) for m in re.findall(r'ability focus\s*\(([^)]*)\)', str(feats_text or ''), re.I)]


def dice_plus(dice, bonus):
    dice = str(dice or '').strip()
    if not dice:
        return _signed(bonus) if bonus else '0'
    m = re.match(r'^(\d*d\d+)\s*([+-]\s*\d+)?(.*)$', dice)
    if not m:
        return dice
    total = bonus + (int(m.group(2).replace(' ', '')) if m.group(2) else 0)
    return m.group(1) + (_signed(total) if total else '') + m.group(3)


def str_damage(str_mod, mult):
    # 1.5 x Str rounds down; a Str penalty always counts in full
    if str_mod is None:
        return 0
    if str_mod < 0:
        return str_mod
    return int(str_mod * mult)


def dc_value(stat, spec, rendered_head, ctx):
    abil = ctx.get('abilities', {})
    score = abil.get(stat)
    used = stat
    if stat == 'con' and score is None:
        used, score = 'cha', abil.get('cha')      # undead and other creatures with no Con score
    mod = _mod(score) or 0
    hd = max(0, int(ctx.get('hd') or 0))
    focus = 0
    names = {_key(spec.get('name')), _key(rendered_head)}
    for target in ability_focus_targets(ctx.get('feats', '')):
        if target and (target in names or target.endswith(_key(spec.get('name')))):
            focus += 2
    return 10 + hd // 2 + mod + focus, used, focus


def render(entry, ctx, attacks=None):
    # entry {"rule", "params"} -> stat block text ('' for an unknown rule)
    attacks = attacks if attacks is not None else load_attacks()
    spec = attacks.get(entry.get('rule'))
    if not spec:
        return ''
    params = {p['key']: p.get('default', '') for p in spec.get('params', [])}
    params.update({k: v for k, v in (entry.get('params') or {}).items()})
    abil = ctx.get('abilities', {})
    str_mod, dex_mod = _mod(abil.get('str')), _mod(abil.get('dex'))
    size_mod = SIZE_MOD.get(ctx.get('size'), 0)
    bab = int(ctx.get('bab') or 0)
    fmt = spec.get('format', spec.get('name', ''))

    # optional [...] parts: dropped when a parameter used inside is empty
    def optional(m):
        inner = m.group(1)
        used = re.findall(r'\{p:([a-z_]+)\}', inner)
        return '' if any(not str(params.get(k, '')).strip() for k in used) else inner
    fmt = re.sub(r'\[([^\[\]]*)\]', optional, fmt)

    head = re.split(r'\s*\(', fmt.replace('{p:effect}', str(params.get('effect', ''))), maxsplit=1)[0]
    try:
        dc_bonus = int(str(params.get('dc_bonus', '') or '0').strip() or 0)
    except ValueError:
        dc_bonus = 0

    def token(m):
        kind, arg = m.group(1), m.group(2) or ''
        if kind == 'p':
            return str(params.get(arg, '')).strip()
        if kind == 'dc':
            return str(dc_value(arg, spec, head, ctx)[0] + dc_bonus)
        if kind == 'dmg':
            pkey, _, mult = arg.partition(':')
            mult = params.get(mult, mult) if mult else '1'
            try:
                mult = float(mult)
            except ValueError:
                mult = 1.0
            return dice_plus(params.get(pkey, ''), str_damage(str_mod, mult))
        if kind == 'atk':
            return _signed(bab + (str_mod or 0) + size_mod)
        if kind == 'ratk':
            return _signed(bab + (dex_mod or 0) + size_mod)
        if kind == 'hd':
            return str(int(ctx.get('hd') or 0))
        if kind == 'swallow_ac':
            return str(10 + int(ctx.get('nat_ac') or 0) // 2)
        if kind == 'swallow_hp':
            return str(max(1, int(ctx.get('hp') or 0) // 10))
        return m.group(0)
    return re.sub(r'\{([a-z_]+)(?::([^{}]+))?\}', token, fmt).strip()


def render_all(value, ctx):
    attacks = load_attacks()
    return [t for t in (render(e, ctx, attacks) for e in parse_live(value)) if t]


def line_head(line):
    # 'trample (2d6+9, DC 20)' -> 'trample'; 'sneak attack +3d6' -> 'sneak attack'
    head = re.split(r'\s*[(+]|\s+\d', str(line or ''), maxsplit=1)[0]
    return re.sub(r'\s+', ' ', head).strip().lower()


def merge_into(special_attacks, lines):
    # Typed Special Attacks text + live lines. A typed entry with the same name as a live
    # line (an imported "trample (2d6+9, DC 20)") is replaced by the live line.
    typed = str(special_attacks or '').strip()
    if not lines:
        return typed
    heads = {line_head(l) for l in lines}
    tokens = [t for t in split_top(typed, ',;') if t]
    if any(line_head(t) in heads for t in tokens):
        kept = [t for t in tokens if line_head(t) not in heads]
        return ', '.join(kept + list(lines))
    return ', '.join(([typed] if typed else []) + list(lines))


# =====================================================================================
# 4. Monster templates (data/template.json)
# =====================================================================================
# Template engine (server side) for PathMonsterDB.
#
# Interprets data/template.json with the SAME rules as js/mechanics.js so a
# saved creature record matches what the editor preview showed. Standard
# library only. Keep both interpreters in step when adding a spec key.

TEMPLATE_FILE = os.path.join(BASE, 'data', 'template.json')

ABILS = ('str', 'dex', 'con', 'int', 'wis', 'cha')
SIZES = ['Fine', 'Diminutive', 'Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan', 'Colossal']
CR_STEPS = ['1/8', '1/6', '1/4', '1/3', '1/2'] + [str(v) for v in range(1, 31)]
CR_FRACTIONS = {'1/8': 0.125, '1/6': 1 / 6, '1/4': 0.25, '1/3': 1 / 3, '1/2': 0.5}

_tpl_cache = {'mtime': None, 'defs': []}
_tpl_lock = threading.Lock()


def load_templates():
    # Return template definitions, reloading when the file changes on disk.
    try:
        mtime = os.path.getmtime(TEMPLATE_FILE)
    except OSError:
        return []
    with _tpl_lock:
        if _tpl_cache['mtime'] != mtime:
            try:
                with open(TEMPLATE_FILE, 'r', encoding='utf-8') as f:
                    data = json.load(f)
                defs = data if isinstance(data, list) else data.get('templates', [])
                _tpl_cache['defs'] = [d for d in defs if isinstance(d, dict) and d.get('name')]
            except (OSError, ValueError):
                _tpl_cache['defs'] = []
            _tpl_cache['mtime'] = mtime
        return list(_tpl_cache['defs'])


def parse_cr(value):
    s = str(value or '').strip()
    if s in CR_FRACTIONS:
        return CR_FRACTIONS[s]
    try:
        return float(s)
    except ValueError:
        return None


def shift_cr(value, steps):
    s = str(value or '').strip() or '1'
    if not steps:
        return s
    idx = CR_STEPS.index(s) if s in CR_STEPS else -1
    n = parse_cr(s)
    if idx < 0 and n is not None:
        idx = next((i for i, step in enumerate(CR_STEPS) if abs(parse_cr(step) - n) < 0.005), -1)
    if idx >= 0:
        return CR_STEPS[max(0, min(len(CR_STEPS) - 1, idx + steps))]
    return str(max(0.125, n + steps)) if n is not None else s


def _tpl_mod(score):
    return 0 if score is None else (score - 10) // 2


def _by_hd(rows, hd):
    if not isinstance(rows, list) or not rows:
        return None
    for row in rows:
        if hd <= row[0]:
            return row[1]
    return rows[-1][1]


def _fill(text, hd, abilities):
    def repl(match):
        key, abil = match.group(1), match.group(2)
        if key == 'hd':
            return str(hd)
        if key == 'halfHd':
            return str(max(1, hd // 2))
        return str(10 + hd // 2 + _tpl_mod(abilities.get(abil)))
    return re.sub(r'\{(hd|halfHd|dc:(str|dex|con|int|wis|cha))\}', repl, str(text))


def find(name, defs=None):
    key = str(name or '').strip().lower()
    if not key:
        return None
    for d in (defs if defs is not None else load_templates()):
        if d['name'].lower() == key or str(d.get('id', '')).lower() == key:
            return d
    return None


def parse_applied(value, defs=None):
    # 'Advanced, Zombie' -> ['Advanced', 'Zombie'] (valid, unique, one per group).
    defs = defs if defs is not None else load_templates()
    out = []
    for raw in str(value or '').split(','):
        d = find(raw, defs)
        if not d:
            continue
        out = [n for n in out
               if find(n, defs)['name'] != d['name']
               and not (d.get('group') and find(n, defs).get('group') == d.get('group'))]
        out.append(d['name'])
    return out


def _push_unique(target, items):
    for item in items or []:
        if item and not any(x.lower() == str(item).lower() for x in target):
            target.append(item)


def resolve(applied, ctx):
    # Aggregate template effects. ctx keys: hd, size, cr, alignment, type, speed, abilities.
    defs = load_templates()
    names = parse_applied(applied, defs)
    tpls = [find(n, defs) for n in names]

    base_abil = {}
    for a in ABILS:
        v = (ctx.get('abilities') or {}).get(a)
        try:
            base_abil[a] = int(str(v).strip())
        except (TypeError, ValueError):
            base_abil[a] = None
    base_size = ctx.get('size') if ctx.get('size') in SIZES else 'Medium'
    base_type = str(ctx.get('type') or '').strip().lower()
    try:
        hd = max(1, int(str(ctx.get('hd') or '1').strip()))
    except ValueError:
        hd = 1

    t = {
        'active': bool(tpls), 'names': names, 'hd': hd, 'hd_size': None,
        'cr': str(ctx.get('cr') or '').strip() or '1', 'size': base_size,
        'abilities': dict(base_abil), 'removed': [], 'nat_ac': 0, 'nat_ac_min': None, 'nat_ac_floor': None, 'replace_nat_ac': False,
        'type': base_type, 'augmented': '', 'subtypes': [], 'alignment': None,
        'senses': [], 'immune': [], 'defensive': [], 'specialAttacks': [], 'sq': [],
        'weaknesses': [], 'aura': [], 'feats': [], 'hpExtras': [],
        'resist': {}, 'dr': [], 'sr_cr_plus': 0, 'speed_extras': [],
        'save_delta': {'fort': 0, 'ref': 0, 'will': 0},
    }
    if not tpls:
        return t

    for d in tpls:
        t['hd'] += (d.get('hdBonusBySize') or {}).get(base_size, 0)
        if d.get('hdSize'):
            t['hd_size'] = d['hdSize']

    shift = sum(d.get('size', 0) for d in tpls)
    t['size'] = SIZES[max(0, min(len(SIZES) - 1, SIZES.index(base_size) + shift))]

    for d in tpls:
        for a, v in (d.get('setAbilities') or {}).items():
            t['abilities'][a] = v
        for a, v in (d.get('abilities') or {}).items():
            if t['abilities'].get(a) is None:
                continue
            min_base = d.get('abilitiesMinBase')
            if min_base and base_abil.get(a) is not None and base_abil[a] < min_base:
                continue
            t['abilities'][a] = max(1, t['abilities'][a] + v)  # a penalty never drops a score below 1
        for a in d.get('removeAbilities') or []:
            t['abilities'][a] = None
    t['removed'] = [a for a in ABILS if t['abilities'][a] is None and base_abil[a] is not None]

    cr = t['cr']
    for d in tpls:
        if d.get('crSetByHd'):
            cr = _by_hd(d['crSetByHd'], t['hd']) or cr
    delta = 0
    for d in tpls:
        c = d.get('cr')
        if isinstance(c, (int, float)):
            delta += int(c)
        elif isinstance(c, dict) and c.get('byHd'):
            delta += int(_by_hd(c['byHd'], t['hd']) or 0)
    t['cr'] = shift_cr(cr, delta)

    for d in tpls:
        if d.get('type'):
            if d.get('augmented') and d['type'] != base_type and base_type:
                t['augmented'] = base_type
            t['type'] = d['type']
        _push_unique(t['subtypes'], d.get('subtypes'))
        if d.get('alignment'):
            cur = str(t['alignment'] or ctx.get('alignment') or '').strip().upper()
            t['alignment'] = cur if cur in d['alignment']['allowed'] else d['alignment']['default']

    for d in tpls:
        if d.get('replaceNaturalArmor'):
            t['replace_nat_ac'] = True
            t['nat_ac'] = 0
        na = d.get('naturalArmor')
        if isinstance(na, (int, float)):
            t['nat_ac'] += int(na)
        elif isinstance(na, dict) and na.get('bySize'):
            t['nat_ac'] += na['bySize'].get(t['size'], 0)
        if isinstance(d.get('naturalArmorMin'), (int, float)):
            cur = t['nat_ac_min']
            t['nat_ac_min'] = d['naturalArmorMin'] if cur is None else max(cur, d['naturalArmorMin'])
        if isinstance(d.get('naturalArmorAtLeast'), (int, float)):
            cur = t['nat_ac_floor']
            t['nat_ac_floor'] = d['naturalArmorAtLeast'] if cur is None else max(cur, d['naturalArmorAtLeast'])

    speed_text = str(ctx.get('speed') or '')
    land = re.search(r'\d+', speed_text)
    land = int(land.group()) if land else 30
    for d in tpls:
        for key in ('senses', 'immune', 'defensive', 'specialAttacks', 'sq', 'weaknesses', 'aura', 'feats', 'hpExtras'):
            items = [(_by_hd(x.get('byHd'), t['hd']) if isinstance(x, dict) else x) for x in d.get(key) or []]
            _push_unique(t[key], [_fill(x, t['hd'], t['abilities']) for x in items if x])
        res = d.get('resist')
        if res:
            v = _by_hd(res['byHd'], t['hd']) if res.get('byHd') else res.get('value')
            if v:
                for e in res.get('energies', []):
                    t['resist'][e] = max(t['resist'].get(e, 0), v)
        dr = d.get('dr')
        dr = dr if isinstance(dr, str) else (_by_hd(dr['byHd'], t['hd']) if isinstance(dr, dict) else '')
        if dr:
            _push_unique(t['dr'], [dr])
        if d.get('srCrPlus'):
            t['sr_cr_plus'] = max(t['sr_cr_plus'], d['srCrPlus'])
        for sp in d.get('speed') or []:
            feet = (sp.get('feet') or int(round(land * sp.get('multiplier', 1) / 5.0) * 5)) + int(sp.get('plus') or 0)
            text = f"{sp['mode']} {feet} ft." + (f" ({sp['maneuver']})" if sp.get('maneuver') else '')
            already = re.search(rf"\b{sp['mode']}\b", speed_text, re.I)
            if not already and not any(x.startswith(sp['mode']) for x in t['speed_extras']):
                t['speed_extras'].append(text)

    def fort_stat(abil, typ):
        return abil.get('cha') if typ == 'undead' else abil.get('con')
    t['save_delta']['fort'] = _tpl_mod(fort_stat(t['abilities'], t['type'])) - _tpl_mod(fort_stat(base_abil, base_type))
    t['save_delta']['ref'] = _tpl_mod(t['abilities']['dex']) - _tpl_mod(base_abil['dex'])
    t['save_delta']['will'] = _tpl_mod(t['abilities']['wis']) - _tpl_mod(base_abil['wis'])
    return t


def merge_tokens(text, tokens):
    # Append tokens to a comma list, skipping case-insensitive duplicates.
    parts = [p.strip() for p in re.split(r',(?![^\(]*\))', str(text or '')) if p.strip()]
    for tok in tokens or []:
        if not any(p.lower() == tok.lower() for p in parts):
            parts.append(tok)
    return ', '.join(parts)


def merge_resist(text, resist_map):
    # Merge {'fire': 10} into 'cold 5, fire 5' keeping the higher value per energy.
    tokens = [p.strip() for p in str(text or '').split(',') if p.strip()]
    for energy, amount in resist_map.items():
        idx = next((i for i, v in enumerate(tokens) if re.match(rf'^{energy}\s+\d+$', v, re.I)), -1)
        if idx < 0:
            tokens.append(f'{energy} {amount}')
        elif int(re.search(r'\d+', tokens[idx]).group()) < amount:
            tokens[idx] = f'{energy} {amount}'
    return ', '.join(tokens)
