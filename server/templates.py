"""Template engine (server side) for PathMonsterDB.

Interprets data/template.json with the SAME rules as js/templates.js so a
saved creature record matches what the editor preview showed. Standard
library only. Keep both interpreters in step when adding a spec key.
"""
import json
import os
import re
import threading

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEMPLATE_FILE = os.path.join(BASE_DIR, 'data', 'template.json')

ABILS = ('str', 'dex', 'con', 'int', 'wis', 'cha')
SIZES = ['Fine', 'Diminutive', 'Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan', 'Colossal']
CR_STEPS = ['1/8', '1/6', '1/4', '1/3', '1/2'] + [str(v) for v in range(1, 31)]
CR_FRACTIONS = {'1/8': 0.125, '1/6': 1 / 6, '1/4': 0.25, '1/3': 1 / 3, '1/2': 0.5}

_cache = {'mtime': None, 'defs': []}
_lock = threading.Lock()


def load_templates():
    """Return template definitions, reloading when the file changes on disk."""
    try:
        mtime = os.path.getmtime(TEMPLATE_FILE)
    except OSError:
        return []
    with _lock:
        if _cache['mtime'] != mtime:
            try:
                with open(TEMPLATE_FILE, 'r', encoding='utf-8') as f:
                    data = json.load(f)
                defs = data if isinstance(data, list) else data.get('templates', [])
                _cache['defs'] = [d for d in defs if isinstance(d, dict) and d.get('name')]
            except (OSError, ValueError):
                _cache['defs'] = []
            _cache['mtime'] = mtime
        return list(_cache['defs'])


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


def _mod(score):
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
        return str(10 + hd // 2 + _mod(abilities.get(abil)))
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
    """'Advanced, Zombie' -> ['Advanced', 'Zombie'] (valid, unique, one per group)."""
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
    """Aggregate template effects. ctx keys: hd, size, cr, alignment, type, speed, abilities."""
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
    t['save_delta']['fort'] = _mod(fort_stat(t['abilities'], t['type'])) - _mod(fort_stat(base_abil, base_type))
    t['save_delta']['ref'] = _mod(t['abilities']['dex']) - _mod(base_abil['dex'])
    t['save_delta']['will'] = _mod(t['abilities']['wis']) - _mod(base_abil['wis'])
    return t


def merge_tokens(text, tokens):
    """Append tokens to a comma list, skipping case-insensitive duplicates."""
    parts = [p.strip() for p in re.split(r',(?![^\(]*\))', str(text or '')) if p.strip()]
    for tok in tokens or []:
        if not any(p.lower() == tok.lower() for p in parts):
            parts.append(tok)
    return ', '.join(parts)


def merge_resist(text, resist_map):
    """Merge {'fire': 10} into 'cold 5, fire 5' keeping the higher value per energy."""
    tokens = [p.strip() for p in str(text or '').split(',') if p.strip()]
    for energy, amount in resist_map.items():
        idx = next((i for i, v in enumerate(tokens) if re.match(rf'^{energy}\s+\d+$', v, re.I)), -1)
        if idx < 0:
            tokens.append(f'{energy} {amount}')
        elif int(re.search(r'\d+', tokens[idx]).group()) < amount:
            tokens[idx] = f'{energy} {amount}'
    return ', '.join(tokens)
