/* ==========================================================================
   PathMonsterDB — Template Engine (browser)  (js/templates.js)
   --------------------------------------------------------------------------
   Interprets the declarative template spec in data/template.json.
   server/templates.py implements the SAME rules for saved records — keep the
   two in step when adding a new spec key.

   window.PMDBTemplates
     .ready            Promise resolved once data/template.json is loaded
     .all()            list of template definitions
     .find(name)       definition by name or id (case-insensitive)
     .parse(str)       "Advanced, Zombie" -> ['Advanced','Zombie'] (validated,
                       de-duplicated, one per exclusive group — last wins)
     .serialize(list)  ['Advanced','Zombie'] -> "Advanced, Zombie"
     .toggle(str, name) add/remove a template, returns { value, replaced }
     .resolve(str, ctx) aggregate effects for the editor (see below)
   ========================================================================== */
(function () {
    'use strict';

    const ABILS = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
    const SIZES = ['Fine', 'Diminutive', 'Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan', 'Colossal'];
    const CR_STEPS = ['1/8', '1/6', '1/4', '1/3', '1/2'].concat(Array.from({ length: 30 }, (_, i) => String(i + 1)));
    const CR_FRACTIONS = { '1/8': 0.125, '1/6': 1 / 6, '1/4': 0.25, '1/3': 1 / 3, '1/2': 0.5 };

    let defs = [];

    function parseCr(value) {
        const s = String(value || '').trim();
        if (s in CR_FRACTIONS) return CR_FRACTIONS[s];
        const n = Number(s);
        return Number.isFinite(n) ? n : NaN;
    }

    function shiftCr(value, steps) {
        const s = String(value || '').trim() || '1';
        if (!steps) return s;
        let idx = CR_STEPS.indexOf(s);
        if (idx < 0) {
            const n = parseCr(s);
            idx = CR_STEPS.findIndex(step => Number.isFinite(n) && Math.abs(parseCr(step) - n) < 0.005);
        }
        if (idx >= 0) return CR_STEPS[Math.max(0, Math.min(CR_STEPS.length - 1, idx + steps))];
        const n = parseCr(s);
        return Number.isFinite(n) ? String(Math.max(0.125, n + steps)) : s;
    }

    const mod = score => (score === null || score === undefined || isNaN(score)) ? 0 : Math.floor((score - 10) / 2);

    // First row whose max HD >= hd. Rows: [[maxHd, value], ...]
    function byHd(rows, hd) {
        if (!Array.isArray(rows)) return undefined;
        const row = rows.find(r => hd <= r[0]);
        return row ? row[1] : (rows.length ? rows[rows.length - 1][1] : undefined);
    }

    function fill(text, vars) {
        return String(text).replace(/\{(hd|halfHd|dc:(str|dex|con|int|wis|cha))\}/g, (m, key, abil) => {
            if (key === 'hd') return String(vars.hd);
            if (key === 'halfHd') return String(Math.max(1, Math.floor(vars.hd / 2)));
            return String(10 + Math.floor(vars.hd / 2) + mod(vars.abilities[abil]));
        });
    }

    function find(name) {
        const key = String(name || '').trim().toLowerCase();
        if (!key) return null;
        return defs.find(d => d.name.toLowerCase() === key || d.id === key) || null;
    }

    function parse(str) {
        const out = [];
        String(str || '').split(',').forEach(raw => {
            const d = find(raw);
            if (!d) return;
            // one template per exclusive group — the later one wins
            for (let i = out.length - 1; i >= 0; i--) {
                const o = find(out[i]);
                if (o.id === d.id || (d.group && o.group === d.group)) out.splice(i, 1);
            }
            out.push(d.name);
        });
        return out;
    }

    const serialize = list => (list || []).join(', ');

    function toggle(str, name) {
        const list = parse(str);
        const d = find(name);
        if (!d) return { value: serialize(list), replaced: [] };
        if (list.includes(d.name)) {
            return { value: serialize(list.filter(n => n !== d.name)), replaced: [] };
        }
        const replaced = d.group ? list.filter(n => find(n).group === d.group) : [];
        return { value: serialize(parse(serialize(list.concat(d.name)))), replaced };
    }

    function pushUnique(arr, items) {
        (items || []).forEach(item => {
            if (item && !arr.some(x => x.toLowerCase() === String(item).toLowerCase())) arr.push(item);
        });
    }

    /* ctx: { hd, hdSize, size, cr, alignment, type, speed, abilities:{str..cha} }
       returns aggregated effects; `active` is false when nothing applies. */
    function resolve(str, ctx) {
        ctx = ctx || {};
        const names = parse(str);
        const list = names.map(find);
        const baseAbil = {};
        ABILS.forEach(a => {
            const v = ctx.abilities ? ctx.abilities[a] : undefined;
            baseAbil[a] = (v === null || v === undefined || isNaN(v)) ? null : Number(v);
        });
        const baseSize = SIZES.includes(ctx.size) ? ctx.size : 'Medium';
        const baseType = String(ctx.type || '').trim().toLowerCase();

        const T = {
            active: list.length > 0,
            names,
            hd: Math.max(1, parseInt(ctx.hd, 10) || 1),
            hdSize: null,
            cr: String(ctx.cr || '').trim() || '1',
            size: baseSize,
            abilities: Object.assign({}, baseAbil),
            removed: [],
            natAc: 0,
            natAcMin: null,
            natAcFloor: null,
            replaceNatAc: false,
            type: baseType,
            augmented: '',
            subtypes: [],
            alignment: null,
            senses: [], immune: [], defensive: [], specialAttacks: [], sq: [], weaknesses: [], aura: [], feats: [], hpExtras: [],
            resist: {},
            dr: [],
            srCrPlus: 0,
            speedExtras: [],
            saveDelta: { fort: 0, ref: 0, will: 0 }
        };
        if (!T.active) return T;

        // 1. Hit dice (zombie-style bonus HD depend on the creature's original size)
        list.forEach(d => {
            if (d.hdBonusBySize) T.hd += d.hdBonusBySize[baseSize] || 0;
            if (d.hdSize) T.hdSize = d.hdSize;
        });

        // 2. Size
        const sizeShift = list.reduce((s, d) => s + (d.size || 0), 0);
        T.size = SIZES[Math.max(0, Math.min(SIZES.length - 1, SIZES.indexOf(baseSize) + sizeShift))];

        // 3. Ability scores: set -> add -> remove
        list.forEach(d => {
            Object.entries(d.setAbilities || {}).forEach(([a, v]) => { T.abilities[a] = v; });
            Object.entries(d.abilities || {}).forEach(([a, v]) => {
                if (T.abilities[a] === null) return;
                if (d.abilitiesMinBase && baseAbil[a] !== null && baseAbil[a] < d.abilitiesMinBase) return;
                T.abilities[a] = Math.max(1, T.abilities[a] + v); // a penalty never drops a score below 1
            });
            (d.removeAbilities || []).forEach(a => { T.abilities[a] = null; });
        });
        T.removed = ABILS.filter(a => T.abilities[a] === null && baseAbil[a] !== null);

        // 4. CR: absolute tables first, then deltas
        let cr = T.cr;
        list.forEach(d => { if (d.crSetByHd) cr = byHd(d.crSetByHd, T.hd) || cr; });
        const delta = list.reduce((s, d) => s + (typeof d.cr === 'number' ? d.cr : (d.cr && d.cr.byHd ? (byHd(d.cr.byHd, T.hd) || 0) : 0)), 0);
        T.cr = shiftCr(cr, delta);

        // 5. Type, subtypes, alignment
        list.forEach(d => {
            if (d.type) {
                if (d.augmented && d.type !== baseType && baseType) T.augmented = baseType;
                T.type = d.type;
            }
            pushUnique(T.subtypes, d.subtypes);
            if (d.alignment) {
                const cur = String(T.alignment || ctx.alignment || '').trim().toUpperCase();
                T.alignment = d.alignment.allowed.includes(cur) ? cur : d.alignment.default;
            }
        });

        // 6. Natural armor
        list.forEach(d => {
            if (d.replaceNaturalArmor) { T.replaceNatAc = true; T.natAc = 0; }
            const na = d.naturalArmor;
            if (typeof na === 'number') T.natAc += na;
            else if (na && na.bySize) T.natAc += na.bySize[T.size] || 0;
            if (typeof d.naturalArmorMin === 'number') T.natAcMin = Math.max(T.natAcMin ?? -Infinity, d.naturalArmorMin);
            // "natural armor becomes +4 unless it is already higher" (vampire spawn)
            if (typeof d.naturalArmorAtLeast === 'number') T.natAcFloor = Math.max(T.natAcFloor ?? -Infinity, d.naturalArmorAtLeast);
        });

        // 7. Text lists (with placeholders), DR, resist, SR, speed
        const vars = { hd: T.hd, abilities: T.abilities };
        list.forEach(d => {
            ['senses', 'immune', 'defensive', 'specialAttacks', 'sq', 'weaknesses', 'aura', 'feats', 'hpExtras'].forEach(k => {
                // an item may be {byHd: [[maxHd, text], ...]}: the text for the creature's HD ('' = none)
                const items = (d[k] || []).map(t => (t && typeof t === 'object' ? byHd(t.byHd, T.hd) : t)).filter(Boolean);
                pushUnique(T[k], items.map(t => fill(t, vars)));
            });
            if (d.resist) {
                const v = d.resist.byHd ? byHd(d.resist.byHd, T.hd) : d.resist.value;
                if (v) d.resist.energies.forEach(e => { T.resist[e] = Math.max(T.resist[e] || 0, v); });
            }
            const dr = typeof d.dr === 'string' ? d.dr : (d.dr && d.dr.byHd ? byHd(d.dr.byHd, T.hd) : '');
            if (dr) pushUnique(T.dr, [dr]);
            if (d.srCrPlus) T.srCrPlus = Math.max(T.srCrPlus, d.srCrPlus);
            (d.speed || []).forEach(sp => {
                const baseLand = parseInt(String(ctx.speed || '').match(/\d+/) || [30], 10) || 30;
                const feet = (sp.feet || Math.round(baseLand * (sp.multiplier || 1) / 5) * 5) + (sp.plus || 0);
                const text = `${sp.mode} ${feet} ft.${sp.maneuver ? ` (${sp.maneuver})` : ''}`;
                const already = new RegExp(`\\b${sp.mode}\\b`, 'i').test(String(ctx.speed || ''));
                if (!already && !T.speedExtras.some(x => x.startsWith(sp.mode))) T.speedExtras.push(text);
            });
        });

        // 8. Save deltas from changed ability modifiers (undead use Cha for Fortitude)
        const fortStat = (abil, type) => type === 'undead' ? abil.cha : abil.con;
        T.saveDelta.fort = mod(fortStat(T.abilities, T.type)) - mod(fortStat(baseAbil, baseType));
        T.saveDelta.ref = mod(T.abilities.dex) - mod(baseAbil.dex);
        T.saveDelta.will = mod(T.abilities.wis) - mod(baseAbil.wis);
        return T;
    }

    const api = {
        ready: null,
        all: () => defs.slice(),
        find, parse, serialize, toggle, resolve,
        shiftCr, parseCr
    };

    // 'no-cache' = always ask the server, but an unchanged file is a 304 (ETag)
    api.ready = fetch('/data/template.json', { cache: 'no-cache' })
        .then(r => r.ok ? r.json() : { templates: [] })
        .then(data => {
            defs = Array.isArray(data) ? data : (data.templates || []);
            document.dispatchEvent(new CustomEvent('pmdb:templates-ready', { detail: { templates: defs.slice() } }));
            return defs;
        })
        .catch(err => {
            console.warn('[PMDB] Could not load data/template.json', err);
            defs = [];
            return defs;
        });

    window.PMDBTemplates = api;
})();
