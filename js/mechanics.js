// Game mechanics of the editor, one section per rule set. Sections 1-6 are self-contained
// IIFEs / functions with their own global (js/script.js calls them); sections 7-8 wire their
// editor fields on DOMContentLoaded, after js/ui.js (keep this file after ui.js in index.html).
// The server twin is server/mechanics.py (same data files, same rules): change both together.
// Loaded by html/index.html only (the Bestiary does not need it).

// ======================================================================================
// 1. Feat effects (data/feat_effects.json): window.PMDBFeatEffects
// ======================================================================================
// Automatic feat effects for the editor preview (data/feat_effects.json).
//
// Two ways a feat changes a number:
//  - printed values (typed saves, AC dodge / natural from the imported AC line, RAW
//    attack lines) already contain the feats of the stat block they came from, so they
//    get only the difference between the current feats and #in-feats-baseline;
//  - values the editor builds itself (Init, hp, CMB/CMD, CALC attack rows) get the
//    full effect of the current feats.
// Power Attack, Deadly Aim and Combat Expertise are options: they never change the stat
// block lines; while switched on (#in-combat-options, check boxes in the Offense tab) the
// preview adds a separate line per option ("Power Attack: greatclub +12/+7 (2d8+16)").
// Mythic feats (M / MF marks) add their "mythic" effect; tier = #in-mr.
// server/mechanics.py applies the same spec to saved records.
window.PMDBFeatEffects = window.PMDBFeatEffects || (function () {
    'use strict';

    let spec = { feats: {}, options: {} };
    let specByKey = new Map();

    const featKey = name => String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const SECONDARY_NATURAL = /\b(tail|tail slap|wing|wings|hoof|hooves|tentacle|tentacles|pincer|pincers|tail sweep)\b/i;
    const NATURAL = /\b(bite|bites|claw|claws|gore|slam|slams|sting|stings|talon|talons|tail|tail slap|wing|wings|hoof|hooves|tentacle|tentacles|pincer|pincers|rake|rakes|tongue|horn|horns|butt|swarm|touch)\b/i;
    const TWO_HANDED = /\b(great|greatsword|greataxe|greatclub|falchion|glaive|guisarme|halberd|lance|longspear|ranseur|scythe|spear|earth breaker|bardiche|bec de corbin|heavy flail|lucerne hammer|maul|two-handed|tetsubo|nodachi|naginata|ogre hook|horsechopper|elven curve blade|fauchard|mancatcher)\b/i;

    function load(onReady) {
        if (!window.PMDBData) return;
        PMDBData.json('/data/feat_effects.json').then(d => {
            spec = d && d.feats ? d : spec;
            specByKey = new Map(Object.keys(spec.feats).map(n => [featKey(n), { name: n, fx: spec.feats[n] }]));
            if (onReady) onReady();
        }).catch(e => console.warn('Could not load feat_effects.json:', e));
    }

    // "Weapon Focus (bite) B, Iron Will" -> [{ name: 'Weapon Focus', param: 'bite', fx }]
    function parse(featText) {
        const lib = window.PMDBLib;
        const raw = Array.isArray(featText) ? featText : (lib ? lib.splitTop(featText, ',') : String(featText || '').split(','));
        const out = [];
        raw.forEach(tok => {
            const text = typeof tok === 'object' && tok !== null ? (tok.name || '') : String(tok || '');
            if (!text.trim()) return;
            let name = text.trim(), param = '', mark = '';
            if (lib) {
                const t = lib.parseFeatToken(text);
                name = t.feat ? t.feat.name : t.name;
                param = (t.param || '').replace(/^[([]|[)\]]$/g, '').trim();
                mark = t.mark || '';
            } else {
                const mm = name.match(/\s+(BMF|MF|BM|MB|B|M)$/);
                if (mm) { mark = mm[1]; name = name.slice(0, mm.index).trim(); }
                const m = name.match(/^([^(]+?)\s*\(([^)]*)\)/);
                if (m) { name = m[1].trim(); param = m[2].trim(); }
            }
            const hit = specByKey.get(featKey(name));
            if (hit) name = hit.name;
            out.push({ name, param, mark, mythic: /M/.test(mark), fx: hit ? hit.fx : null });
        });
        return out;
    }

    // The creature's mythic tier (MR field); 0 for non-mythic creatures.
    function currentTier() {
        const el = document.getElementById('in-mr');
        return Math.max(0, parseInt(el ? el.value : '', 10) || 0);
    }

    // 'tier' / 'half_tier' / number -> number
    function tierValue(v, tier) {
        if (v === 'tier') return tier;
        if (v === 'half_tier') return Math.floor(tier / 2);
        return Number(v) || 0;
    }

    // Sums of the numeric effects; a feat counts once unless the spec says it stacks.
    // tier: mythic tier (default: the MR field). t.applied lists every recognised feat with
    // what it does, for the editor's feat effects panel.
    function totals(featText, tier) {
        if (tier === undefined || tier === null) tier = currentTier();
        const t = { fort: 0, ref: 0, will: 0, ac_dodge: 0, ac_natural: 0, init: 0, toughness: false, toughnessMult: 1,
            finesse: false, finesseDamage: false, cmbDex: false, multiattack: false, twoWeapon: false, furiousFocus: false,
            options: new Set(), mythicOptions: new Set(), optionDodge: 0, weapon: [], maneuver: {}, aoo: '', tier, applied: [] };
        const seen = new Set();
        const mythicFocus = [];
        parse(featText).forEach(f => {
            if (!f.fx) return;
            const once = featKey(f.name) + '|' + (f.fx.per_weapon || f.fx.skill_param ? f.param.toLowerCase() : '');
            if (seen.has(once) && !f.fx.stacks) return;    // a feat line may list a template feat again
            seen.add(once);
            const fx = f.fx;
            const my = f.mythic && fx.mythic ? fx.mythic : {};
            // a stacking feat taken several times: "Improved Natural Armor (x4)"
            const times = fx.stacks && /^x?\s*(\d+)$/i.test(f.param) ? parseInt(f.param.replace(/\D/g, ''), 10) : 1;
            ['fort', 'ref', 'will', 'ac_dodge', 'ac_natural', 'init'].forEach(k => {
                if (fx[k]) t[k] += fx[k] * times;
                if (my[k] !== undefined && f.name !== 'Combat Expertise') t[k] += tierValue(my[k], tier);
            });
            if (fx.hp === 'toughness') { t.toughness = true; if (my.hp === 'double') t.toughnessMult = 2; }
            if (fx.finesse) { t.finesse = true; if (my.finesse_damage) t.finesseDamage = true; }
            if (fx.cmb_dex) t.cmbDex = true;
            if (fx.secondary_natural) t.multiattack = true;
            if (fx.two_weapon) t.twoWeapon = true;
            if (fx.furious_focus) t.furiousFocus = true;
            if (fx.option) {
                t.options.add(fx.option);
                if (my.damage_per_step) t.mythicOptions.add(fx.option);
                if (fx.option === 'combat_expertise' && my.ac_dodge) t.optionDodge = tierValue(my.ac_dodge, tier);
            }
            if (fx.aoo) t.aoo = my.aoo === 'unlimited' ? 'unlimited' : (t.aoo === 'unlimited' ? t.aoo : fx.aoo);
            if (fx.maneuver) {
                const m = t.maneuver[fx.maneuver] || (t.maneuver[fx.maneuver] = { cmb: 0, cmd: 0 });
                m.cmb += (fx.cmb || 0) + tierValue(my.cmb, tier);
                m.cmd += (fx.cmd || 0) + tierValue(my.cmd, tier);
            }
            if (fx.per_weapon) {
                const w = { name: f.name, param: f.param, attack: (fx.attack || 0) + tierValue(my.attack, tier),
                    damage: (fx.damage || 0) + tierValue(my.damage, tier), threat: fx.threat === 'double' ? 1 : 0,
                    dice: fx.dice_step || 0, crit: tierValue(my.crit_mult, tier) };
                if (my.doubles) mythicFocus.push({ doubles: my.doubles, param: f.param });
                t.weapon.push(w);
            }
            t.applied.push({ name: f.name, param: f.param, mythic: f.mythic, fx, my });
        });
        // Mythic Weapon Focus doubles Greater Weapon Focus for the same weapon as well
        mythicFocus.forEach(mf => t.weapon.forEach(w => {
            if (w.name === mf.doubles && w.param.toLowerCase() === mf.param.toLowerCase()) w.attack *= 2;
        }));
        return t;
    }

    // current minus baseline for the printed values
    function delta(cur, base) {
        const d = {};
        ['fort', 'ref', 'will', 'ac_dodge', 'ac_natural'].forEach(k => { d[k] = (cur[k] || 0) - (base[k] || 0); });
        return d;
    }

    // ---- weapon matching ----
    const IRREGULAR = { hooves: 'hoof', feet: 'foot', teeth: 'tooth' };
    const singular = w => IRREGULAR[w] || (/ies$/.test(w) ? w.slice(0, -3) + 'y'
        : /(?:ches|shes)$/.test(w) ? w.slice(0, -2)
        : /[^s]s$/.test(w) ? w.slice(0, -1) : w);
    const words = text => String(text || '').toLowerCase()
        .replace(/\+\d+|\bmwk\b|\bmasterwork\b|\bcold iron\b|\bsilver(ed)?\b|\badamantine\b|\b\d+\b/g, ' ')
        .split(/[^a-z']+/).filter(Boolean).map(singular);

    // Does a feat parameter ("bite", "claw", "longsword", "bite, claws") name this attack?
    function matchesWeapon(param, attackName) {
        const p = String(param || '').trim();
        if (!p) return false;
        const attack = new Set(words(attackName));
        return p.split(/,|\band\b|\bor\b|\//i).map(x => words(x)).filter(ws => ws.length)
            .some(ws => ws.every(w => attack.has(w)));
    }

    // Attack / damage / threat steps the weapon feats give to one named attack.
    function weaponBonus(t, attackName) {
        const b = { attack: 0, damage: 0, threat: 0, dice: 0, crit: 0 };
        t.weapon.forEach(w => {
            if (!matchesWeapon(w.param, attackName)) return;
            b.attack += w.attack; b.damage += w.damage; b.threat = Math.max(b.threat, w.threat);
            b.dice += w.dice; b.crit = Math.max(b.crit, w.crit);
        });
        return b;
    }

    // ---- damage dice steps (Improved Natural Attack; PF1 size progression) ----
    const CHAIN_A = ['1', '1d2', '1d3', '1d4', '1d6', '1d8', '2d6', '3d6', '4d6', '6d6', '8d6', '12d6'];
    const CHAIN_B = ['1d10', '2d8', '3d8', '4d8', '6d8', '8d8', '12d8'];
    const DICE_UP = { '2d4': '2d6', '1d12': '3d6', '2d10': '4d8' };
    const DICE_DOWN = { '2d4': '1d6', '1d12': '1d10', '2d10': '2d8', '1d10': '1d8' };
    function stepDice(dice, steps) {
        let d = String(dice || '').toLowerCase();
        for (let i = 0; i < Math.abs(steps); i++) {
            const up = steps > 0;
            if (up && DICE_UP[d]) { d = DICE_UP[d]; continue; }
            if (!up && DICE_DOWN[d]) { d = DICE_DOWN[d]; continue; }
            let chain = CHAIN_A.includes(d) ? CHAIN_A : CHAIN_B.includes(d) ? CHAIN_B : null;
            if (!chain) return dice;    // not on the table: leave as written
            const j = chain.indexOf(d) + (up ? 1 : -1);
            if (j < 0 || j >= chain.length) return d;
            d = chain[j];
        }
        return d;
    }

    // "/19-20/x3 plus grab" with the critical multiplier raised (mythic Improved Critical) by steps
    function shiftCritMult(crit, steps) {
        if (!steps) return crit;
        const text = String(crit || '');
        const m = text.match(/\/[x\u00d7](\d)/);
        const cur = m ? parseInt(m[1], 10) : 2;
        const next = Math.max(2, Math.min(6, cur + steps));
        if (m) return next === 2 ? text.replace(m[0], '') : text.replace(m[0], '/x' + next);
        if (next === 2) return text;
        const th = text.match(/^\/\d+[-\u2013]20/);
        const at = th ? th[0].length : 0;
        return text.slice(0, at) + '/x' + next + text.slice(at);
    }

    // ---- combat maneuver feats: "+14 (+16 grapple)" / "27 (29 vs. grapple)" ----
    function maneuverItems(t, which, main) {
        return Object.keys(t.maneuver).sort().filter(k => t.maneuver[k][which]).map(k => {
            const v = main + t.maneuver[k][which];
            return which === 'cmb' ? `${v >= 0 ? '+' : ''}${v} ${k}` : `${v} vs. ${k}`;
        });
    }

    // Printed CMB/CMD text: shift the "vs. X" numbers by the maneuver feats added / removed since import.
    function shiftManeuverText(text, which, cur, base) {
        let out = String(text || '');
        const mainM = out.match(/^\s*([+-]?\d+)/);
        if (!mainM) return out;
        const main = parseInt(mainM[1], 10);
        const keys = new Set([...Object.keys(cur.maneuver), ...Object.keys(base.maneuver)]);
        keys.forEach(k => {
            const d = ((cur.maneuver[k] || {})[which] || 0) - ((base.maneuver[k] || {})[which] || 0);
            if (!d) return;
            const re = which === 'cmb' ? new RegExp(`([+-]\\d+)(\\s+${k})\\b`, 'i') : new RegExp(`(\\d+)(\\s+vs\\.?\\s+${k})\\b`, 'i');
            const hit = out.match(re);
            if (hit) {
                const v = parseInt(hit[1], 10) + d;
                if (v === main) {
                    out = out.replace(new RegExp(`,?\\s*${hit[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`), '').replace(/\(\s*,\s*/, '(').replace(/\s*\(\s*\)/, '');
                } else {
                    out = out.replace(hit[0], (which === 'cmb' && v >= 0 ? '+' : '') + v + hit[2]);
                }
            } else if (d > 0) {
                const v = main + ((cur.maneuver[k] || {})[which] || 0);
                const item = which === 'cmb' ? `${v >= 0 ? '+' : ''}${v} ${k}` : `${v} vs. ${k}`;
                out = /\)\s*$/.test(out) ? out.replace(/\)\s*$/, `, ${item})`) : `${out} (${item})`;
            }
        });
        return out;
    }

    // "/19-20" style threat text after doubling (+1 step) or halving (-1 step) the range.
    function shiftThreat(lo, steps) {
        let size = 21 - lo;                               // 20 -> 1, 19-20 -> 2, 18-20 -> 3
        if (steps > 0) size *= 2;
        else if (steps < 0) size = Math.max(1, Math.round(size / 2));
        return 21 - size;
    }

    function threatText(lo) {
        return lo >= 20 ? '' : `/${lo}-20`;
    }

    // ---- combat options (Power Attack & co.) ----
    function optionStep(bab) {
        return 1 + Math.floor(Math.max(0, bab) / 4);
    }

    // Power Attack / Deadly Aim damage for one attack: 2 per step (3 mythic) times mult / 2,
    // mult 2 = normal, 3 = two-handed or 1.5x Str, 1 = off-hand or secondary.
    function optionDamage(t, option, step, mult) {
        const per = t && t.mythicOptions && t.mythicOptions.has(option) ? 3 : 2;
        return Math.floor(step * per * mult / 2);
    }

    function activeOptions(t) {
        const input = document.getElementById('in-combat-options');
        const on = new Set(String(input ? input.value : '').split(',').map(s => s.trim()).filter(Boolean));
        return new Set([...on].filter(o => t.options.has(o)));
    }

    // Damage multiplier of the Power Attack step for one attack.
    function powerAttackMultiplier(name, info) {
        if (/\boff-hand\b/i.test(name) || info.secondary) return 1;
        // natural attacks: the printed damage tells how much Str they add (script.js strShare)
        if (info.strShare === 'high') return 3;
        if (info.strShare === 'low') return 1;
        if (info.strShare === 'normal') return 2;
        if (info.lone && NATURAL.test(name)) return 3;
        if (info.secondary || (SECONDARY_NATURAL.test(name) && info.count > 1)) return 1;
        if (NATURAL.test(name)) return 2;    // primary natural attacks with company
        if (TWO_HANDED.test(name)) return 3;
        return 2;
    }

    // One short line per recognised feat for the editor's feat effects panel:
    // [{ name, text, mythic, kind }] where kind is 'option', 'note' or 'number'.
    const sign = n => (n >= 0 ? '+' : '') + n;
    const MANEUVER_NAMES = { bull_rush: 'bull rush', dirty_trick: 'dirty trick' };
    function describe(t) {
        if (!t) return [];
        const tier = t.tier || 0;
        return t.applied.map(a => {
            const fx = a.fx, my = a.my || {}, parts = [];
            const label = a.name + (a.param ? ` (${a.param})` : '');
            const tv = v => tierValue(v, tier);
            [['fort', 'Fort'], ['ref', 'Ref'], ['will', 'Will'], ['init', 'Init']].forEach(([k, n]) => {
                const v = (fx[k] || 0) + (my[k] !== undefined ? tv(my[k]) : 0);
                if (v) parts.push(`${n} ${sign(v)}`);
            });
            const dodge = fx.option ? 0 : (fx.ac_dodge || 0) + (my.ac_dodge !== undefined ? tv(my.ac_dodge) : 0);
            if (dodge) parts.push(`dodge AC ${sign(dodge)}`);
            if (fx.ac_natural) parts.push(`natural armor ${sign(fx.ac_natural)}`);
            if (fx.hp === 'toughness') parts.push(my.hp === 'double' ? 'hp +2 per HD (min +6)' : 'hp +1 per HD (min +3)');
            if (fx.finesse) parts.push(my.finesse_damage ? 'Dex to attack and damage' : 'Dex to attack');
            if (fx.cmb_dex) parts.push('Dex to CMB');
            if (fx.skill_param) parts.push(`${a.param || 'chosen skill'} +${fx.skill_param} (+${fx.skill_param_ranks10} with 10 ranks)`);
            if (fx.skills) parts.push(Object.keys(fx.skills).join(', ') + ` ${sign(Object.values(fx.skills)[0] + (my.skills_extra || 0))}`);
            if (fx.per_weapon) {
                const w = [];
                const atk = (fx.attack || 0) + tv(my.attack || 0);
                if (atk) w.push(`attack ${sign(atk)}`);
                const dmg = (fx.damage || 0) + tv(my.damage || 0);
                if (dmg) w.push(`damage ${sign(dmg)}`);
                if (fx.threat === 'double') w.push('threat range x2');
                if (fx.dice_step) w.push('damage dice one step up');
                if (my.crit_mult) w.push(`crit multiplier +${tv(my.crit_mult)}`);
                if (my.doubles) w.push(`doubles ${my.doubles}`);
                parts.push(w.join(', ') + (a.param ? '' : ' (pick a weapon)'));
            }
            if (fx.maneuver) {
                const m = MANEUVER_NAMES[fx.maneuver] || fx.maneuver;
                const cmb = (fx.cmb || 0) + tv(my.cmb || 0), cmd = (fx.cmd || 0) + tv(my.cmd || 0);
                parts.push(`${m}: CMB ${sign(cmb)}` + (cmd ? `, CMD ${sign(cmd)}` : ''));
            }
            if (fx.aoo) parts.push(my.aoo === 'unlimited' ? 'unlimited attacks of opportunity' : 'extra attacks of opportunity (Dex modifier)');
            if (fx.secondary_natural) parts.push('secondary natural attacks -2 instead of -5');
            if (fx.two_weapon) parts.push('lighter two-weapon penalties');
            let kind = parts.length ? 'number' : 'note';
            if (fx.option) {
                kind = 'option';
                parts.push(fx.option === 'combat_expertise'
                    ? `option: attack penalty for dodge AC${my.ac_dodge ? ` (+${tv(my.ac_dodge)} more)` : ''}`
                    : `option: attack penalty for damage${my.damage_per_step ? ' (x1.5 damage)' : ''}`);
            }
            const note = (a.mythic && my.note) || (!parts.length && fx.note) || '';
            if (note) parts.push(note);
            return { name: label, mythic: !!a.mythic, kind, text: parts.filter(Boolean).join('; ') };
        });
    }

    // Check boxes in the Offense tab: shown only for options whose feat the creature has.
    function syncOptionControls(t) {
        const box = document.getElementById('combat-options');
        const input = document.getElementById('in-combat-options');
        if (!box || !input) return;
        const on = new Set(String(input.value).split(',').map(s => s.trim()).filter(Boolean));
        let shown = 0;
        box.querySelectorAll('input[data-option]').forEach(cb => {
            const key = cb.getAttribute('data-option');
            const has = t.options.has(key);
            cb.closest('label').hidden = !has;
            cb.checked = has && on.has(key);
            if (has) shown++;
            // live numbers of the option at the current base attack bonus
            const lab = cb.closest('label');
            let det = lab.querySelector('.combat-option-detail');
            if (!det) { det = document.createElement('span'); det.className = 'combat-option-detail'; lab.appendChild(det); }
            const step = optionStep(parseInt((document.getElementById('in-bab') || {}).value, 10) || 0);
            det.textContent = key === 'combat_expertise'
                ? `-${step} attack, +${step + (t.optionDodge || 0)} AC`
                : `-${step} attack, +${optionDamage(t, key, step, 2)} damage`;
        });
        box.hidden = shown === 0;
    }

    function bindOptionControls(onChange) {
        const box = document.getElementById('combat-options');
        const input = document.getElementById('in-combat-options');
        if (!box || !input || box.dataset.bound) return;
        box.dataset.bound = '1';
        // Capture phase: the hidden input must change before the page-wide input listeners
        // redraw the preview (syncOptionControls would otherwise reset the box).
        const record = ev => {
            const cb = ev.target.closest('input[data-option]');
            if (!cb) return null;
            const on = new Set(String(input.value).split(',').map(s => s.trim()).filter(Boolean));
            if (cb.checked) on.add(cb.getAttribute('data-option')); else on.delete(cb.getAttribute('data-option'));
            const value = [...on].join(',');
            const changed = value !== input.value;
            input.value = value;
            return changed;
        };
        box.addEventListener('input', record, true);
        box.addEventListener('change', ev => { if (record(ev) !== null && onChange) onChange(); }, true);
    }

    function optionLabel(key) {
        return (spec.options[key] && spec.options[key].label) || key;
    }

    return {
        load, parse, totals, delta, matchesWeapon, weaponBonus, shiftThreat, threatText, stepDice, shiftCritMult,
        maneuverItems, shiftManeuverText, currentTier, tierValue, optionDamage,
        optionStep, activeOptions, powerAttackMultiplier, syncOptionControls, bindOptionControls, optionLabel, describe,
        isNatural: name => NATURAL.test(name), isSecondaryNatural: name => SECONDARY_NATURAL.test(name),
        get spec() { return spec; }
    };
})();

// ======================================================================================
// 2. Numbers in text follow stat changes: window.PMDBStatShift
// ======================================================================================
// Numbers written inside stat block text follow stat changes (editor preview).
//
// Same rules as server/mechanics.py. An imported stat block keeps its stats at import in
// #in-stats-baseline ({hd, size, str ... cha}) and its feats in #in-feats-baseline. When the
// final numbers differ (ability scores, HD, size, templates, magic items, feats), numbers
// typed in text move by the change of the value that governs them:
//   - "DC N" in special attacks / special abilities: change of 1/2 HD + change of the rule's
//     ability modifier (data/umr.json rules dc_stat, picker attacks dc, text_shift.dc_stats;
//     Con becomes Cha without a Con score) + 2 per Ability Focus for it added since import;
//   - skill bonuses: change of the skill's ability modifier, size (Stealth, Fly), skill
//     feats added or removed (data/feat_effects.json skills / skill_param; mythic +2) and
//     armor check penalty (armor / shield names at import vs. now, data/armor.json,
//     text_shift.acp_skills);
//   - SLA DCs: change of the Cha modifier.
// Changed numbers are shown dotted (.pf-auto-dc) with "was N" in the tooltip.
window.PMDBStatShift = window.PMDBStatShift || (function () {
    'use strict';

    const STATS = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
    let dcStats = {}, skillAbilities = {}, sizeSkills = {}, featFx = {}, acpSkills = [], armorList = [];
    const fkey = n => String(n || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const mod = s => (s === null || s === undefined || isNaN(s)) ? null : Math.floor((s - 10) / 2);
    const signed = n => (n >= 0 ? '+' : '') + n;
    const esc = t => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const num = v => { const m = String(v == null ? '' : v).trim().match(/^[+-]?\d+/); return m ? parseInt(m[0], 10) : null; };

    function load(cb) {
        if (!window.PMDBData) return;
        Promise.all([PMDBData.json('/data/umr.json'), PMDBData.json('/data/feat_effects.json'),
            PMDBData.json('/data/armor.json').catch(() => [])]).then(([u, f, arm]) => {
            armorList = Array.isArray(arm) ? arm : [];
            const dc = {};
            Object.values((u && u.rules) || {}).forEach(r => { if (r && r.dc_stat) dc[r.name.toLowerCase()] = r.dc_stat; });
            Object.entries((u && u.attacks) || {}).forEach(([k, a]) => { if (!k.startsWith('_') && a && a.dc) dc[a.name.toLowerCase()] = a.dc; });
            const ts = (u && u.text_shift) || {};
            Object.entries(ts.dc_stats || {}).forEach(([k, v]) => { dc[k.toLowerCase()] = v; });
            dcStats = dc;
            skillAbilities = ts.skill_abilities || {};
            sizeSkills = ts.size_skills || {};
            acpSkills = (ts.acp_skills || []).map(s => s.toLowerCase());
            featFx = {};
            Object.entries((f && f.feats) || {}).forEach(([n, fx]) => {
                if (fx && (fx.skills || fx.skill_param || fx.dc_param)) featFx[fkey(n)] = fx;
            });
            if (cb) cb();
        }).catch(e => console.warn('Could not load text shift rules:', e));
    }

    function parseBaseline(value) {
        let d = value;
        if (typeof d === 'string') { try { d = d.trim() ? JSON.parse(d) : null; } catch (e) { d = null; } }
        if (!d || typeof d !== 'object') return null;
        const out = { hd: num(d.hd) || 0, size: String(d.size || ''), bab: num(d.bab) };
        STATS.forEach(s => { out[s] = num(d[s]); });
        // armor / shield at import; older baselines have none (no armor check penalty shift)
        out.armor = 'armor' in d ? String(d.armor || '') : null;
        out.shield = 'shield' in d ? String(d.shield || '') : null;
        return out;
    }

    // Armor check penalty of an armor or shield name ("+1 mithral breastplate", "mwk heavy steel shield")
    function acpOf(name, shield) {
        let t = String(name || '').toLowerCase().replace(/\+\d+/g, ' ');
        if (!t.trim()) return 0;
        const mwk = /\b(?:mwk|masterwork)\b/.test(t);
        t = t.replace(/\b(?:mwk|masterwork)\b/g, ' ').replace(/\s+/g, ' ').trim();
        const pool = armorList.filter(a => (a.type === 'Shield') === !!shield);
        let hit = pool.find(a => a.name.toLowerCase() === t);
        if (!hit) hit = pool.filter(a => t.includes(a.name.toLowerCase())).sort((a, b) => b.name.length - a.name.length)[0];
        if (!hit) return 0;
        const acp = parseInt(hit.acp, 10) || 0;
        return mwk && acp < 0 ? acp + 1 : acp;
    }

    // The stats a converted record was printed with (text for #in-stats-baseline)
    function baselineFrom(basic) {
        const d = { hd: num(basic['in-hd-amount']) || 0, size: String(basic['in-size'] || 'Medium'), bab: num(basic['in-bab']) };
        STATS.forEach(s => { d[s] = num(basic['in-' + s]); });
        d.armor = String(basic['in-armor-name'] || '');
        d.shield = String(basic['in-shield-name'] || '');
        return JSON.stringify(d);
    }

    function featTokens(text) {
        const raw = Array.isArray(text) ? text.join(', ') : String(text || '');
        const out = [];
        let depth = 0, cur = '';
        for (const ch of raw) {
            if (ch === '(' || ch === '[') depth++;
            else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
            if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
        }
        if (cur.trim()) out.push(cur.trim());
        // -> [name, param, mythic]; a mythic mark (M, MF, BM, BMF) adds the feat's mythic effect
        return out.map(t => {
            t = t.trim().replace(/\s*\*+$/, '');
            const mk = t.match(/\s+(BMF|MF|BM|MB|B|M)$/);
            if (mk) t = t.slice(0, mk.index);
            const mythic = !!(mk && /M/.test(mk[1]));
            const m = t.match(/^([^(\[]+?)\s*[(\[](.*)[)\]]\s*$/);
            return m ? [m[1].trim(), m[2].trim(), mythic] : [t, '', mythic];
        });
    }

    function skillFeatBonus(feats, skill, hd) {
        let total = 0;
        const sk = skill.toLowerCase();
        featTokens(feats).forEach(([name, param, mythic]) => {
            const fx = featFx[fkey(name)];
            if (!fx) return;
            const ten = hd >= 10;
            const extra = mythic && fx.mythic && fx.mythic.skills_extra ? fx.mythic.skills_extra : 0;
            Object.entries(fx.skills || {}).forEach(([s, v]) => {
                if (s.toLowerCase() === sk || sk.startsWith(s.toLowerCase() + ' (')) total += (ten && fx.skills_ranks10 !== undefined ? fx.skills_ranks10 : v) + extra;
            });
            if (fx.skill_param && param && (param.toLowerCase() === sk || sk.startsWith(param.toLowerCase()))) {
                total += ten && fx.skill_param_ranks10 !== undefined ? fx.skill_param_ranks10 : fx.skill_param;
            }
        });
        return total;
    }

    function focusCount(feats, name) {
        const k = fkey(name);
        let n = 0;
        featTokens(feats).forEach(([fname, param]) => {
            if (fkey(fname) !== 'abilityfocus') return;
            const p = fkey(param);
            if (p && (p === k || p.endsWith(k) || k.endsWith(p))) n++;
        });
        return n;
    }

    // final = {hd, size, abilities: {str..cha: score|null}, armor, shield}; feats as text or list
    function context(final, featsNow, featsBase, baselineText) {
        const base = parseBaseline(baselineText);
        const ctx = { active: !!base, base, final };

        function abilityDelta(stat) {
            const fa = final.abilities || {};
            const sb = stat === 'con' && base.con === null ? 'cha' : stat;
            const sf = stat === 'con' && (fa.con === null || fa.con === undefined) ? 'cha' : stat;
            const mb = mod(base[sb]), mf = mod(fa[sf]);
            return (mb === null || mf === null) ? [0, sf] : [mf - mb, sf];
        }

        ctx.statFor = name => {
            const key = String(name || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
            if (key in dcStats) return dcStats[key];
            const words = key.split(' ');
            for (let i = 1; i < words.length; i++) {
                const tail = words.slice(i).join(' ');
                if (tail in dcStats) return dcStats[tail];
            }
            return '';
        };

        ctx.dcDelta = name => {
            if (!base) return [0, ''];
            const stat = ctx.statFor(name);
            if (!stat) return [0, ''];
            const parts = [];
            let total = 0;
            const hdD = Math.floor((parseInt(final.hd, 10) || 0) / 2) - Math.floor((base.hd || 0) / 2);
            if (hdD) { total += hdD; parts.push(`${signed(hdD)} from 1/2 HD`); }
            const [abD, used] = abilityDelta(stat);
            if (abD) { total += abD; parts.push(`${signed(abD)} ${used.charAt(0).toUpperCase() + used.slice(1)}`); }
            const foc = 2 * (focusCount(featsNow, name) - focusCount(featsBase, name));
            if (foc) { total += foc; parts.push(`${signed(foc)} Ability Focus`); }
            return [total, parts.join(', ')];
        };

        // HTML of one ability's text with its DCs moved (input: plain text or HTML)
        ctx.dcsHtml = (html, name, escapeInput) => {
            const src = escapeInput ? esc(html) : String(html || '');
            const [d, why] = ctx.dcDelta(name);
            if (!d) return src;
            return src.replace(/\bDC\s*(\d+)/g, (m, n) => `<span class="pf-auto-dc" title="was DC ${n}; ${esc(why)}">DC ${parseInt(n, 10) + d}</span>`);
        };

        // Special attacks text: each top-level entry by its own name -> HTML
        ctx.specialAttacksHtml = (text, sanitize) => {
            const src = String(text || '');
            const toks = [], seps = [];
            let depth = 0, cur = '';
            for (const ch of src) {
                if (ch === '(' || ch === '[') depth++;
                else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
                if ((ch === ',' || ch === ';') && depth === 0) { toks.push(cur); seps.push(ch); cur = ''; } else cur += ch;
            }
            toks.push(cur);
            return toks.map((t, i) => {
                const head = t.trim().split(/\s*[(+]|\s+\d/)[0];
                const clean = sanitize ? sanitize(t) : esc(t);
                return ctx.dcsHtml(clean, head, false) + (i < seps.length ? seps[i] : '');
            }).join('');
        };

        ctx.skillDelta = skill => {
            if (!base) return [0, ''];
            const name = String(skill || '').trim();
            const baseName = name.replace(/\s*\(.*$/, '');
            const parts = [];
            let total = 0;
            const stat = skillAbilities[baseName] || skillAbilities[name];
            if (stat) {
                const b = mod(base[stat]), f = mod((final.abilities || {})[stat]);
                if (b !== null && f !== null && f !== b) { total += f - b; parts.push(`${signed(f - b)} ${stat.charAt(0).toUpperCase() + stat.slice(1)}`); }
            }
            const table = sizeSkills[baseName];
            if (table) {
                const sd = (table[final.size] || 0) - (table[base.size] || 0);
                if (sd) { total += sd; parts.push(`${signed(sd)} size`); }
            }
            const fd = skillFeatBonus(featsNow, name, parseInt(final.hd, 10) || 0) - skillFeatBonus(featsBase, name, base.hd || 0);
            if (fd) { total += fd; parts.push(`${signed(fd)} feats`); }
            if (base.armor !== null && acpSkills.includes(baseName.toLowerCase())) {
                const ad = (acpOf(final.armor, false) + acpOf(final.shield, true)) - (acpOf(base.armor, false) + acpOf(base.shield, true));
                if (ad) { total += ad; parts.push(`${signed(ad)} armor check penalty`); }
            }
            return [total, parts.join(', ')];
        };

        // 'Stealth +8 (+12 in forests)' -> HTML with every signed number moved
        ctx.skillHtml = token => {
            const t = String(token || '');
            const m = t.match(/^\s*(.+?)\s+(?=[+-]\d)/);
            if (!m) return esc(t);
            const [d, why] = ctx.skillDelta(m[1]);
            if (!d) return esc(t);
            return esc(t.slice(0, m[0].length)) + esc(t.slice(m[0].length)).replace(/([+-])(\d+)/g, (x, sg, n) =>
                `<span class="pf-auto-dc" title="was ${sg}${n}; ${esc(why)}">${signed(parseInt(sg + n, 10) + d)}</span>`);
        };

        ctx.chaDelta = () => {
            if (!base) return 0;
            const b = mod(base.cha), f = mod((final.abilities || {}).cha);
            return (b === null || f === null) ? 0 : f - b;
        };
        return ctx;
    }

    return { load, context, baselineFrom, parseBaseline, acpOf };
})();

// ======================================================================================
// 3. Special attack picker (data/umr.json "attacks"): window.PMDBUmr
// ======================================================================================
// Special attack picker with live formulas (data/umr.json "attacks").
//
// The Offense tab gets an "Add special attack" row. A picked attack is stored as
// {rule, params} in the hidden #in-special-attacks-live (JSON list) and its stat block
// line is rebuilt from the creature's current numbers on every preview (HD, ability
// scores, size, BAB, natural armor, hp, Ability Focus), templates included.
// server/mechanics.py renders the same lines for saved records; token reference: the
// "_format" entry of data/umr.json "attacks".
window.PMDBUmr = window.PMDBUmr || (function () {
    'use strict';

    const STATS = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
    const SIZE_MOD = { Fine: 8, Diminutive: 4, Tiny: 2, Small: 1, Medium: 0, Large: -1, Huge: -2, Gargantuan: -4, Colossal: -8 };
    let attacks = {};
    let ready = false;
    let onChange = null;

    const key = t => String(t || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const mod = s => (s === null || s === undefined || isNaN(s)) ? null : Math.floor((s - 10) / 2);
    const signed = n => (n >= 0 ? '+' : '') + n;
    const esc = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    function load(cb) {
        if (!window.PMDBData) return;
        PMDBData.json('/data/umr.json').then(d => {
            attacks = {};
            Object.entries((d && d.attacks) || {}).forEach(([k, v]) => {
                if (!k.startsWith('_') && v && typeof v === 'object') attacks[k] = v;
            });
            ready = true;
            fillSelect();
            renderRows();
            if (cb) cb();
        }).catch(e => console.warn('Could not load umr.json:', e));
    }

    function parseLive(value) {
        let items = value;
        if (!Array.isArray(items)) {
            try { items = String(value || '').trim() ? JSON.parse(value) : []; } catch (e) { items = []; }
        }
        return (Array.isArray(items) ? items : []).filter(it => it && typeof it === 'object' && it.rule)
            .map(it => ({ rule: String(it.rule), params: Object.assign({}, it.params && typeof it.params === 'object' ? it.params : {}) }));
    }

    function abilityFocusTargets(feats) {
        const text = Array.isArray(feats) ? feats.join(', ') : String(feats || '');
        const out = [];
        text.replace(/ability focus\s*\(([^)]*)\)/gi, (m, p) => { out.push(key(p)); return m; });
        return out;
    }

    function dicePlus(dice, bonus) {
        dice = String(dice || '').trim();
        if (!dice) return bonus ? signed(bonus) : '0';
        const m = dice.match(/^(\d*d\d+)\s*([+-]\s*\d+)?([\s\S]*)$/);
        if (!m) return dice;
        const total = bonus + (m[2] ? parseInt(m[2].replace(/\s/g, ''), 10) : 0);
        return m[1] + (total ? signed(total) : '') + m[3];
    }

    // 1.5 x Str rounds down; a Str penalty always counts in full
    function strDamage(strMod, mult) {
        if (strMod === null) return 0;
        if (strMod < 0) return strMod;
        return Math.trunc(strMod * mult);
    }

    function dcInfo(stat, spec, head, ctx) {
        const abil = ctx.abilities || {};
        let used = stat;
        let score = abil[stat];
        if (stat === 'con' && (score === null || score === undefined || isNaN(score))) { used = 'cha'; score = abil.cha; }
        const m = mod(score) || 0;
        const hd = Math.max(0, parseInt(ctx.hd, 10) || 0);
        const names = new Set([key(spec.name), key(head)]);
        let focus = 0;
        abilityFocusTargets(ctx.feats).forEach(t => {
            if (t && (names.has(t) || t.endsWith(key(spec.name)))) focus += 2;
        });
        return { dc: 10 + Math.floor(hd / 2) + m + focus, used, mod: m, half: Math.floor(hd / 2), focus };
    }

    // entry {rule, params} -> { text, how } ('' text for an unknown rule)
    function render(entry, ctx) {
        const spec = attacks[entry.rule];
        if (!spec) return { text: '', how: '' };
        const params = {};
        (spec.params || []).forEach(p => { params[p.key] = p.default || ''; });
        Object.assign(params, entry.params || {});
        const abil = ctx.abilities || {};
        const strMod = mod(abil.str), dexMod = mod(abil.dex);
        const sizeMod = SIZE_MOD[ctx.size] || 0;
        const bab = parseInt(ctx.bab, 10) || 0;
        let fmt = spec.format || spec.name || '';
        fmt = fmt.replace(/\[([^\[\]]*)\]/g, (m, inner) => {
            const used = [...inner.matchAll(/\{p:([a-z_]+)\}/g)].map(x => x[1]);
            return used.some(k => !String(params[k] || '').trim()) ? '' : inner;
        });
        const head = fmt.replace('{p:effect}', String(params.effect || '')).split(/\s*\(/)[0];
        const dcBonus = parseInt(String(params.dc_bonus || '0').trim(), 10) || 0;
        const how = [];
        const text = fmt.replace(/\{([a-z_]+)(?::([^{}]+))?\}/g, (m, kind, arg) => {
            arg = arg || '';
            if (kind === 'p') return String(params[arg] || '').trim();
            if (kind === 'dc') {
                const d = dcInfo(arg, spec, head, ctx);
                how.push(`DC 10 + ${d.half} (1/2 HD) ${signed(d.mod)} ${d.used.charAt(0).toUpperCase() + d.used.slice(1)}` +
                    (d.focus ? ` +${d.focus} Ability Focus` : '') + (dcBonus ? ` ${signed(dcBonus)} bonus` : ''));
                return String(d.dc + dcBonus);
            }
            if (kind === 'dmg') {
                const parts = arg.split(':');
                let mult = parts[1] ? (params[parts[1]] !== undefined ? params[parts[1]] : parts[1]) : '1';
                mult = parseFloat(mult);
                if (isNaN(mult)) mult = 1;
                const bonus = strDamage(strMod, mult);
                how.push(`damage ${params[parts[0]] || ''} ${signed(bonus)} (${mult} x Str)`);
                return dicePlus(params[parts[0]], bonus);
            }
            if (kind === 'atk') return signed(bab + (strMod || 0) + sizeMod);
            if (kind === 'ratk') return signed(bab + (dexMod || 0) + sizeMod);
            if (kind === 'hd') return String(parseInt(ctx.hd, 10) || 0);
            if (kind === 'swallow_ac') return String(10 + Math.floor((parseInt(ctx.natAc, 10) || 0) / 2));
            if (kind === 'swallow_hp') return String(Math.max(1, Math.floor((parseInt(ctx.hp, 10) || 0) / 10)));
            return m;
        }).trim();
        return { text, how: how.join('; ') };
    }

    function lineHead(line) {
        return String(line || '').split(/\s*[(+]|\s+\d/)[0].replace(/\s+/g, ' ').trim().toLowerCase();
    }

    function splitTop(text) {
        const out = [];
        let depth = 0, cur = '';
        for (const ch of String(text || '')) {
            if (ch === '(' || ch === '[') depth++;
            else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
            if ((ch === ',' || ch === ';') && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
        }
        if (cur.trim()) out.push(cur.trim());
        return out.filter(Boolean);
    }

    // Typed text + live lines; a typed entry with the same name is replaced (server/mechanics.py merge_into)
    function mergeInto(typed, lines) {
        typed = String(typed || '').trim();
        if (!lines.length) return typed;
        const heads = new Set(lines.map(lineHead));
        const tokens = splitTop(typed);
        if (tokens.some(t => heads.has(lineHead(t)))) {
            return tokens.filter(t => !heads.has(lineHead(t))).concat(lines).join(', ');
        }
        return (typed ? [typed] : []).concat(lines).join(', ');
    }

    function renderAll(ctx) {
        const input = document.getElementById('in-special-attacks-live');
        return parseLive(input ? input.value : '').map(e => Object.assign({ rule: e.rule }, render(e, ctx))).filter(r => r.text);
    }

    // ---------------------------------------------------------------- editor UI
    function store(list) {
        const input = document.getElementById('in-special-attacks-live');
        if (input) input.value = list.length ? JSON.stringify(list) : '';
        renderRows();
        if (onChange) onChange();
    }

    function fillSelect() {
        const sel = document.getElementById('live-sa-select');
        if (!sel) return;
        const opts = Object.entries(attacks).sort((a, b) => a[1].name.localeCompare(b[1].name))
            .map(([k, v]) => `<option value="${esc(k)}">${esc(v.name)}</option>`).join('');
        sel.innerHTML = `<option value="">Add special attack...</option>${opts}`;
    }

    // Dice of the creature's own attack (first one whose name matches) for the default value
    function creatureAttackDice(names) {
        const rows = document.querySelectorAll('#melee-container .dynamic-item-row');
        const found = [];
        rows.forEach(row => {
            const raw = row.querySelector('.atk-raw');
            const mode = row.querySelector('.atk-mode');
            if (raw && (!mode || mode.value === 'raw')) {
                String(raw.value || '').split(/,(?![^(]*\))|\band\b/).forEach(part => {
                    const m = part.match(/^\s*(?:\d+\s+)?([a-z][a-z ]*?)\s*[+-]\d+(?:\/[+-]\d+)*\s*(?:touch\s*)?\((\d+d\d+)/i);
                    if (m) found.push({ name: m[1].toLowerCase(), dice: m[2] });
                });
            } else {
                const t = row.querySelector('.atk-type'), d = row.querySelector('.atk-dice');
                if (t && d && d.value) found.push({ name: String(t.value || '').toLowerCase(), dice: (d.value.match(/\d+d\d+/) || [''])[0] });
            }
        });
        for (const n of names || []) {
            const hit = found.find(f => f.dice && (f.name === n || f.name === n + 's' || f.name.endsWith(' ' + n) || f.name.endsWith(' ' + n + 's')));
            if (hit) return hit.dice;
        }
        return '';
    }

    function addAttack(rule) {
        const spec = attacks[rule];
        if (!spec) return;
        const input = document.getElementById('in-special-attacks-live');
        const list = parseLive(input ? input.value : '');
        const params = {};
        (spec.params || []).forEach(p => {
            const own = p.dice && p.from ? creatureAttackDice(p.from) : '';
            params[p.key] = own || p.default || '';
        });
        list.push({ rule, params });
        store(list);
    }

    function renderRows() {
        const box = document.getElementById('live-sa-list');
        const input = document.getElementById('in-special-attacks-live');
        if (!box) return;
        const list = parseLive(input ? input.value : '');
        const ctx = window.PMDBUmrContext ? window.PMDBUmrContext() : {};
        box.dataset.value = input ? input.value : '';   // what the rows show (see refreshRowOutputs)
        box.innerHTML = list.map((e, i) => {
            const spec = attacks[e.rule];
            if (!spec) return `<div class="live-sa-row" data-index="${i}"><span class="live-sa-name">${esc(e.rule)}</span><span class="live-sa-out">unknown rule</span><button type="button" class="live-sa-remove" data-ico="x" title="Remove" aria-label="Remove"></button></div>`;
            const fields = (spec.params || []).map(p => {
                const val = e.params[p.key] !== undefined ? e.params[p.key] : (p.default || '');
                if (p.options) {
                    return `<label class="live-sa-field"><span>${esc(p.label)}</span><select data-param="${esc(p.key)}">${p.options.map(o => `<option value="${esc(o)}"${String(o) === String(val) ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
                }
                return `<label class="live-sa-field"><span>${esc(p.label)}</span><input type="text" data-param="${esc(p.key)}" value="${esc(val)}"></label>`;
            });
            if (spec.dc) {
                fields.push(`<label class="live-sa-field live-sa-field-num"><span>DC +</span><input type="number" data-param="dc_bonus" value="${esc(e.params.dc_bonus || '0')}"></label>`);
            }
            const out = ready ? render(e, ctx) : { text: '', how: '' };
            return `<div class="live-sa-row" data-index="${i}">
                <div class="live-sa-top"><span class="live-sa-name">${esc(spec.name)}</span>
                <span class="live-sa-out" title="${esc(out.how)}">${esc(out.text)}</span>
                <button type="button" class="live-sa-remove" data-ico="x" title="Remove ${esc(spec.name)}" aria-label="Remove ${esc(spec.name)}"></button></div>
                ${fields.length ? `<div class="live-sa-fields">${fields.join('')}</div>` : ''}
            </div>`;
        }).join('');
    }

    // Refresh only the calculated text of each row (called from updatePreview; inputs keep focus)
    function refreshRowOutputs(ctx) {
        const box = document.getElementById('live-sa-list');
        const input = document.getElementById('in-special-attacks-live');
        if (!box || !ready) return;
        // the stored list was replaced (a creature was loaded or reset): draw the rows again
        if ((box.dataset.value || '') !== (input ? input.value : '')) { renderRows(); return; }
        const list = parseLive(input ? input.value : '');
        box.querySelectorAll('.live-sa-row').forEach(row => {
            const e = list[parseInt(row.dataset.index, 10)];
            const out = row.querySelector('.live-sa-out');
            if (!e || !out || !attacks[e.rule]) return;
            const r = render(e, ctx);
            out.textContent = r.text;
            out.title = r.how;
        });
    }

    function bind(changed) {
        onChange = changed;
        const sel = document.getElementById('live-sa-select');
        const box = document.getElementById('live-sa-list');
        if (sel) {
            sel.addEventListener('change', () => {
                if (sel.value) addAttack(sel.value);
                sel.value = '';
            });
        }
        if (!box) return;
        box.addEventListener('click', ev => {
            const btn = ev.target.closest('.live-sa-remove');
            if (!btn) return;
            const idx = parseInt(btn.closest('.live-sa-row').dataset.index, 10);
            const input = document.getElementById('in-special-attacks-live');
            const list = parseLive(input ? input.value : '');
            list.splice(idx, 1);
            store(list);
        });
        const edit = ev => {
            const field = ev.target.closest('[data-param]');
            if (!field) return;
            const idx = parseInt(field.closest('.live-sa-row').dataset.index, 10);
            const input = document.getElementById('in-special-attacks-live');
            const list = parseLive(input ? input.value : '');
            if (!list[idx]) return;
            list[idx].params[field.dataset.param] = field.value;
            if (input) input.value = JSON.stringify(list);
            box.dataset.value = input ? input.value : '';   // same rows, keep the field focused
            if (onChange) onChange();
        };
        box.addEventListener('input', edit);
        box.addEventListener('change', edit);
    }

    return { load, bind, render, renderAll, mergeInto, parseLive, renderRows, refreshRowOutputs, lineHead, isReady: () => ready, attacks: () => attacks, STATS };
})();

// ======================================================================================
// 4. CR check (data/cr_table.json): window.PMDBCrCheck
// ======================================================================================
// CR check: compares the preview with "Monster Statistics by CR" (data/cr_table.json) and
// fills the CR Check rail tab (#tab-cr-check): hp, AC, best attack, average damage of the
// best full attack, best save DC and saves, each with its recommended range and marked
// low / ok / high for the creature's final CR (templates included), plus a reference table
// of the ranges of every CR (#cr-ref). The rail button gets a dot when a stat is off.
// Editor only: nothing is added to the stat block or its exports.
window.PMDBCrCheck = window.PMDBCrCheck || (function () {
    'use strict';

    let table = null;
    const signed = n => (n >= 0 ? '+' : '') + n;
    const esc = t => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

    function load(cb) {
        if (!window.PMDBData) return;
        PMDBData.json('/data/cr_table.json').then(d => {
            table = d && d.by_cr ? d.by_cr : null;
            if (cb) cb();
        }).catch(e => console.warn('Could not load cr_table.json:', e));
    }

    function crKey(cr) {
        const v = String(cr || '').trim();
        if (v === '1/2') return '1/2';
        const n = parseInt(v, 10);
        return /^\d+$/.test(v) && n >= 1 && n <= 30 ? String(n) : '';
    }

    // "2 claws +5 (1d6+3/19-20 plus grab)" -> average damage of one full attack line part
    function attackPart(part) {
        const m = part.match(/^\s*(?:(\d+)\s+)?(.+?)\s+([+-]\d+(?:\/[+-]\d+)*)\s*(?:touch\s*)?\(([^)]*)\)/i);
        if (!m) return null;
        const count = parseInt(m[1] || '1', 10);
        const bonuses = m[3].split('/').map(b => parseInt(b, 10));
        const dm = m[4].match(/(\d+)d(\d+)\s*([+-]\s*\d+)?/);
        let avg = 0;
        if (dm) avg = parseInt(dm[1], 10) * (parseInt(dm[2], 10) + 1) / 2 + (dm[3] ? parseInt(dm[3].replace(/\s/g, ''), 10) : 0);
        else if (/^\s*\d+\s*$/.test(m[4])) avg = parseInt(m[4], 10);
        return { best: Math.max(...bonuses), damage: Math.max(0, avg) * count * bonuses.length };
    }

    // Attack line -> {best attack bonus, average damage of the best "or" option}
    function attackLine(text) {
        let best = null, damage = 0;
        String(text || '').split(/\s+or\s+/i).forEach(option => {
            let dmg = 0;
            option.split(/,(?![^(]*\))|\band\b/).forEach(part => {
                const a = attackPart(part);
                if (!a) return;
                best = best === null ? a.best : Math.max(best, a.best);
                dmg += a.damage;
            });
            damage = Math.max(damage, dmg);
        });
        return { best, damage: Math.round(damage) };
    }

    function grade(value, low, high) {
        if (value === null || value === undefined || isNaN(value)) return 'none';
        if (value < low) return 'low';
        if (value > high) return 'high';
        return 'ok';
    }

    // Recommended range of each stat for one row of the table; grading and the
    // CR Check tab (current CR and the reference table of every CR) all read it
    function ranges(t) {
        return {
            hp: { min: Math.floor(t.hp * 0.85), max: Math.ceil(t.hp * 1.15), note: `target ${t.hp} (about 85-115%)` },
            ac: { min: t.ac - 2, max: t.ac + 2, note: `target ${t.ac} (+/-2)` },
            attack: { min: t.attack_low, max: t.attack_high + 1, signed: true, note: `high ${signed(t.attack_high)}, low ${signed(t.attack_low)}` },
            damage: { min: Math.floor(t.damage_low * 0.85), max: Math.ceil(t.damage_high * 1.15), note: `average of the best full attack; high ${t.damage_high}, low ${t.damage_low}` },
            dc: { min: t.dc_secondary, max: t.dc_primary + 1, note: `primary ${t.dc_primary}, secondary ${t.dc_secondary}` },
            saves: { min: t.save_poor - 2, max: t.save_good + 2, signed: true, note: `good ${signed(t.save_good)}, poor ${signed(t.save_poor)}` }
        };
    }

    const rangeText = (r, short) => r.signed ? `${signed(r.min)}${short ? '..' : ' to '}${signed(r.max)}` : `${r.min}-${r.max}`;

    // values: {cr, hp, ac, melee, ranged, fort, ref, will, dcText} -> list of badges
    function evaluate(v) {
        const key = crKey(v.cr);
        if (!table || !key || !table[key]) return { cr: key, badges: [] };
        const r = ranges(table[key]);
        const out = [];
        const push = (id, label, value, shown, g) => out.push({ id, label, value, shown, grade: g,
            range: rangeText(r[id]), target: r[id].note });
        const hp = parseInt(v.hp, 10);
        push('hp', 'HP', hp, undefined, grade(hp, r.hp.min, r.hp.max));
        const ac = parseInt(v.ac, 10);
        push('ac', 'AC', ac, undefined, grade(ac, r.ac.min, r.ac.max));
        const melee = attackLine(v.melee), ranged = attackLine(v.ranged);
        const bestAtk = [melee.best, ranged.best].filter(x => x !== null);
        const atk = bestAtk.length ? Math.max(...bestAtk) : null;
        push('attack', 'Attack', atk, atk === null ? '-' : signed(atk), grade(atk, r.attack.min, r.attack.max));
        const dmg = Math.max(melee.damage, ranged.damage) || null;
        push('damage', 'Damage', dmg, dmg === null ? '-' : String(dmg), grade(dmg, r.damage.min, r.damage.max));
        const dcs = [...String(v.dcText || '').matchAll(/\bDC\s*(\d+)/gi)].map(m => parseInt(m[1], 10));
        const dc = dcs.length ? Math.max(...dcs) : null;
        push('dc', 'DC', dc, dc === null ? '-' : String(dc), grade(dc, r.dc.min, r.dc.max));
        const saves = ['fort', 'ref', 'will'].map(s => parseInt(v[s], 10)).filter(n => !isNaN(n));
        let sg = 'none';
        if (saves.length) {
            const hi = Math.max(...saves), lo = Math.min(...saves);
            sg = hi > r.saves.max ? 'high' : (lo < r.saves.min ? 'low' : 'ok');
        }
        push('saves', 'Saves', saves.length ? saves.join('/') : null, saves.length ? saves.map(signed).join(' / ') : '-', sg);
        return { cr: key, badges: out };
    }

    const WORD = { low: 'below', high: 'above', ok: 'on target', none: 'not found' };
    const COLS = [['hp', 'HP'], ['ac', 'AC'], ['attack', 'Attack'], ['damage', 'Damage'], ['dc', 'DC'], ['saves', 'Saves']];

    // Reference table: the recommended range of every stat for every CR (built once per load)
    function renderReference() {
        const box = document.getElementById('cr-ref');
        if (!box || !table || box.dataset.built) return;
        // "1/2" first: integer-like keys always come first in Object.keys
        const keys = Object.keys(table).filter(crKey).sort((a, b) => (a === '1/2' ? 0.5 : +a) - (b === '1/2' ? 0.5 : +b));
        box.innerHTML = `<table class="cr-table cr-ref-table"><thead><tr><th>CR</th>${COLS.map(c => `<th>${c[1]}</th>`).join('')}</tr></thead><tbody>` +
            keys.map(k => {
                const r = ranges(table[k]);
                return `<tr data-cr="${esc(k)}"><th>${esc(k)}</th>${COLS.map(c => `<td title="${esc(r[c[0]].note)}">${esc(rangeText(r[c[0]], true))}</td>`).join('')}</tr>`;
            }).join('') + '</tbody></table>';
        box.dataset.built = '1';
        // Hidden tabs have no layout: scroll to the current CR once the tab is shown
        const rail = document.querySelector('.tab-btn[data-tab="tab-cr-check"]');
        if (rail) rail.addEventListener('click', () => setTimeout(refresh, 0));
    }

    function render(values) {
        const box = document.getElementById('cr-check');
        if (!box) return null;
        const res = evaluate(values);
        renderReference();
        const empty = document.getElementById('cr-check-empty');
        const ref = document.getElementById('cr-ref');
        if (ref) {
            ref.querySelectorAll('tr[data-cr]').forEach(tr => tr.classList.toggle('cr-current', tr.dataset.cr === res.cr));
            // Keep the current CR row in view when the CR changes (only the table scrolls)
            const cur = ref.querySelector('tr.cr-current');
            if (cur && ref.offsetParent && ref.dataset.cr !== res.cr) {
                ref.scrollTop = Math.max(0, cur.offsetTop - 3 * cur.offsetHeight);
                ref.dataset.cr = res.cr;
            }
        }
        const rail = document.querySelector('.tab-btn[data-tab="tab-cr-check"]');
        const off = res.badges.filter(b => b.grade === 'low' || b.grade === 'high').length;
        if (rail) {
            rail.classList.toggle('has-badge', off > 0);
            rail.title = off ? `CR check: ${off} stat${off > 1 ? 's' : ''} outside the recommended range` : 'Compare the creature with the recommended stats for its CR';
        }
        if (!res.badges.length) {
            box.hidden = true;
            box.innerHTML = '';
            if (empty) empty.hidden = false;
            return res;
        }
        box.hidden = false;
        if (empty) empty.hidden = true;
        box.innerHTML = `<div class="cr-check-title" title="Monster Statistics by CR (Bestiary)">CR ${esc(res.cr)}</div>` +
            `<table class="cr-table"><thead><tr><th>Stat</th><th>Creature</th><th>Recommended</th><th>Result</th></tr></thead><tbody>` +
            res.badges.map(b => {
                const shown = b.shown !== undefined ? b.shown : (b.value === null || isNaN(b.value) ? '-' : String(b.value));
                return `<tr data-check="${b.id}" title="${esc(b.target)}"><th>${esc(b.label)}</th><td>${esc(shown)}</td>` +
                    `<td>${esc(b.range)}</td><td><span class="cr-badge cr-${b.grade}">${WORD[b.grade]}</span></td></tr>`;
            }).join('') + '</tbody></table>';
        return res;
    }

    // Reads the rendered preview
    function fromPreview() {
        const txt = id => { const el = document.getElementById(id); return el ? el.textContent.replace(/\s+/g, ' ').trim() : ''; };
        return {
            cr: txt('out-cr'), hp: txt('out-hp'), ac: txt('out-ac'), melee: txt('out-melee'), ranged: txt('out-ranged'),
            fort: txt('out-fort'), ref: txt('out-ref'), will: txt('out-will'),
            dcText: [txt('out-special-attacks'), txt('out-special-abilities-list'), txt('out-slas-list'), txt('out-aura')].join(' ')
        };
    }

    function refresh() { return render(fromPreview()); }

    return { load, evaluate, render, refresh, attackLine, crKey, ranges, table: () => table };
})();

// ======================================================================================
// 5. Monster templates (data/template.json): window.PMDBTemplates
// ======================================================================================
/* ==========================================================================
   PathMonsterDB â€” Template Engine (browser)  (js/mechanics.js)
   --------------------------------------------------------------------------
   Interprets the declarative template spec in data/template.json.
   server/mechanics.py implements the SAME rules for saved records â€” keep the
   two in step when adding a new spec key.

   window.PMDBTemplates
     .ready            Promise resolved once data/template.json is loaded
     .all()            list of template definitions
     .find(name)       definition by name or id (case-insensitive)
     .parse(str)       "Advanced, Zombie" -> ['Advanced','Zombie'] (validated,
                       de-duplicated, one per exclusive group â€” last wins)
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
            // one template per exclusive group â€” the later one wins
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

// ======================================================================================
// 6. Character spells in the preview: window.applyMechanics
// ======================================================================================
window.applyMechanics = function() {
    // 1. Spells Integration (from CharacterState if any)
    const wrapSpells = document.getElementById('wrap-spells');
    const outSpellsList = document.getElementById('out-spells-list');

    if (window.CharacterState && Array.isArray(window.CharacterState.spells) && window.CharacterState.spells.length > 0) {
        if (wrapSpells) wrapSpells.style.display = 'block';
        
        const spellClassEl = document.getElementById('in-spell-class');
        const currentClass = spellClassEl ? spellClassEl.value.toLowerCase().trim() : '';

        const spellsByLevel = {};
        window.CharacterState.spells.forEach(spell => {
            if (!spell) return;
            let spellObj = spell;
            if (typeof spell === 'string') {
                spellObj = { name: spell, spell_level: '0', description: '' };
            }
            const spellLevelStr = String(spellObj.spell_level || '0');
            
            let levelNum = null;
            if (currentClass) {
                const classRegex = new RegExp(`(?:${currentClass}|sorcerer/wizard|cleric/oracle)[^\\d]*(\\d+)`, 'i');
                const classMatch = spellLevelStr.match(classRegex);
                if (classMatch) {
                    levelNum = parseInt(classMatch[1]);
                }
            }
            if (levelNum === null) {
                const match = spellLevelStr.match(/\d+/);
                levelNum = match ? parseInt(match[0]) : 0;
            }
            
            if (!spellsByLevel[levelNum]) spellsByLevel[levelNum] = [];
            spellsByLevel[levelNum].push(spellObj);
        });

        if (outSpellsList) {
            let html = '';
            // Pathfinder standard: descending order by spell level (highest first)
            Object.keys(spellsByLevel).map(Number).sort((a, b) => b - a).forEach(lvl => {
                const spells = spellsByLevel[lvl].map(s => {
                    const safeName = String(s.name || '').replace(/'/g, "\\'");
                    const safeDesc = String(s.description || s.short_description || 'Description not available.').replace(/"/g, '&quot;').replace(/'/g, "\\'").replace(/\n/g, '<br>');
                    const titleStr = [s.school, s.spell_level].filter(Boolean).join(', ');
                    return `<i><a href="#" onclick="if(window.showInfoModal) window.showInfoModal('${safeName}', '${safeDesc}', 'Spell'); return false;" style="color: inherit; text-decoration: underline dotted;" title="${titleStr}">${s.name || ''}</a></i>`;
                }).join(', ');
                
                let label = '0 (at will)';
                if (lvl === 1) label = '1st';
                else if (lvl === 2) label = '2nd';
                else if (lvl === 3) label = '3rd';
                else if (lvl > 3) label = `${lvl}th`;
                
                html += `<div class="pf-property-line special-ability">
                            <span class="pf-label">${label}</span>â€”${spells}
                         </div>`;
            });
            outSpellsList.innerHTML = html;
        }
    }
};

// ======================================================================================
// 7. Spell list of the editor (autocomplete, data/spells.json)
// ======================================================================================
document.addEventListener('DOMContentLoaded', () => {
    let allSpells = [];
    const searchInput = document.getElementById('in-spell-search');
    const autocompleteList = document.getElementById('spell-autocomplete');
    const activeSpellsContainer = document.getElementById('active-spells-container');

    if (!searchInput || !autocompleteList) return;

    // Spells (2.8 MB) are only needed for the autocomplete: load them once the page is idle
    PMDBData.whenIdle(() => PMDBData.json('/data/spells.json')
        .then(data => {
            allSpells = data;
            window.allSpellsDB = data;
        })
        .catch(err => console.error("Error loading spells:", err)));

    searchInput.addEventListener('input', (e) => {
        const val = (e.target.value || '').toLowerCase().trim();
        autocompleteList.innerHTML = '';
        if (!val) {
            autocompleteList.style.display = 'none';
            return;
        }

        const matches = allSpells.filter(s => s && s.name && s.name.toLowerCase().includes(val)).slice(0, 15);
        
        if (matches.length > 0) {
            autocompleteList.style.display = 'block';
            matches.forEach(spell => {
                const li = document.createElement('li');
                li.style.padding = '8px';
                li.style.cursor = 'pointer';
                li.style.borderBottom = '1px solid #444';
                li.innerHTML = `<strong>${spell.name}</strong> <small style="color:#aaa;">(${spell.school || ''})</small>`;
                
                li.addEventListener('mousedown', (evt) => {
                    evt.preventDefault();
                    addSpellToState(spell);
                    searchInput.value = '';
                    autocompleteList.style.display = 'none';
                });
                autocompleteList.appendChild(li);
            });
        } else {
            autocompleteList.style.display = 'none';
        }
    });

    searchInput.addEventListener('blur', () => {
        setTimeout(() => { if (autocompleteList) autocompleteList.style.display = 'none'; }, 150);
    });

    function addSpellToState(spell) {
        if (!window.CharacterState) return;
        if (!Array.isArray(window.CharacterState.spells)) window.CharacterState.spells = [];
        const existing = window.CharacterState.spells.find(s => (typeof s === 'object' ? s.name : s) === spell.name);
        if (!existing) {
            window.CharacterState.spells.push(spell);
            renderActiveSpells();
            window.CharacterState.notifyUpdate();
        }
    }

    function renderActiveSpells() {
        if (!activeSpellsContainer || !window.CharacterState) return;
        activeSpellsContainer.innerHTML = '';
        (window.CharacterState.spells || []).forEach(spell => {
            if (!spell) return;
            const spellName = typeof spell === 'object' ? (spell.name || '') : String(spell);
            const spellDesc = typeof spell === 'object' ? (spell.description || 'Description not available.') : 'Description not available.';
            
            const tag = document.createElement('div');
            tag.className = 'spell-tag';
            tag.style.background = '#2b4d6b';
            tag.style.border = '1px solid #4db8ff';
            tag.style.borderRadius = '4px';
            tag.style.padding = '4px 8px';
            tag.style.display = 'flex';
            tag.style.alignItems = 'center';
            tag.style.gap = '5px';
            tag.style.cursor = 'pointer';

            const nameSpan = document.createElement('span');
            nameSpan.textContent = spellName;
            nameSpan.title = "Click for details";
            
            // Pop up the Info Modal
            nameSpan.addEventListener('click', () => {
                if (window.showInfoModal) {
                    window.showInfoModal(spellName, spellDesc, "Spell");
                }
            });

            const removeBtn = document.createElement('span');
            removeBtn.innerHTML = '&times;';
            removeBtn.style.color = '#ff6b6b';
            removeBtn.style.fontWeight = 'bold';
            removeBtn.style.padding = '0 2px';
            removeBtn.title = "Remove";
            removeBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                window.CharacterState.spells = window.CharacterState.spells.filter(s => (typeof s === 'object' ? s.name : s) !== spellName);
                renderActiveSpells();
                window.CharacterState.notifyUpdate();
            });

            tag.appendChild(nameSpan);
            tag.appendChild(removeBtn);
            activeSpellsContainer.appendChild(tag);
        });
    }

    window.renderActiveSpells = renderActiveSpells;
});

// ======================================================================================
// 8. Gear: armor, weapons and magic items of the editor
// ======================================================================================
document.addEventListener('DOMContentLoaded', () => {
    let allArmor = [];
    let allWeapons = [];
    let allMagicItems = [];
    
    // Ensure all inventory datalists exist in the DOM
    ['armor-list', 'shield-list', 'weapon-list', 'melee-weapons-list', 'ranged-weapons-list', 'magic-items-list'].forEach(id => {
        if (!document.getElementById(id)) {
            const dl = document.createElement('datalist');
            dl.id = id;
            document.body.appendChild(dl);
        }
    });

    const armorList = document.getElementById('armor-list');
    const shieldList = document.getElementById('shield-list');
    const weaponList = document.getElementById('weapon-list');
    const meleeList = document.getElementById('melee-weapons-list');
    const rangedList = document.getElementById('ranged-weapons-list');
    const magicItemsList = document.getElementById('magic-items-list');

    // 1. Fetch Armor
    PMDBData.json('/data/armor.json')
        .then(data => {
            allArmor = data;
            window.allArmorsDB = data;
            if (armorList) armorList.innerHTML = '';
            if (shieldList) shieldList.innerHTML = '';
            data.forEach(item => {
                const opt = document.createElement('option');
                opt.value = item.name;
                
                if (item.type === 'Shield') {
                    if (shieldList) shieldList.appendChild(opt);
                } else {
                    if (armorList) armorList.appendChild(opt);
                }
            });
        })
        .catch(err => console.error("Error loading armor.json", err));

    // 2. Fetch Weapons
    PMDBData.json('/data/weapons.json')
        .then(data => {
            allWeapons = data;
            window.allWeaponsDB = data;
            if (weaponList) weaponList.innerHTML = '';
            if (meleeList) meleeList.innerHTML = '';
            if (rangedList) rangedList.innerHTML = '';
            data.forEach(item => {
                const opt = document.createElement('option');
                opt.value = item.name;
                if (weaponList) weaponList.appendChild(opt.cloneNode(true));
                
                if (item.type === 'Ranged') {
                    if (rangedList) rangedList.appendChild(opt.cloneNode(true));
                } else {
                    if (meleeList) meleeList.appendChild(opt.cloneNode(true));
                }
            });
        })
        .catch(err => console.error("Error loading weapons.json", err));

    // 3. Fetch Magic Items
    PMDBData.json('/data/magic_items.json')
        .then(data => {
            allMagicItems = data;
            window.allMagicItemsDB = data;
            if (magicItemsList) magicItemsList.innerHTML = '';
            data.forEach(item => {
                const opt = document.createElement('option');
                opt.value = item.name;
                if (item.slot) {
                    opt.label = `[${item.slot}] ${item.description ? item.description.substring(0, 50) + '...' : ''}`;
                }
                if (magicItemsList) magicItemsList.appendChild(opt);
            });
        })
        .catch(err => console.error("Error loading magic_items.json", err));

    // Handle Armor Auto-fill
    const inArmorName = document.getElementById('in-armor-name');
    const inAcArmor = document.getElementById('in-ac-armor');
    if (inArmorName && inAcArmor) {
        const handleArmorAutoFill = (e) => {
            const rawVal = (e.target.value || '').trim();
            if (!rawVal) {
                inAcArmor.value = '0';
                inAcArmor.removeAttribute('data-max-dex');
                inAcArmor.removeAttribute('data-acp');
                if (window.CharacterState && window.CharacterState.inventory) {
                    window.CharacterState.inventory.armor = [];
                    if (typeof window.removeArmorMagicItems === 'function') {
                        window.removeArmorMagicItems();
                    }
                    window.CharacterState.notifyUpdate();
                }
                return;
            }
            const val = rawVal.toLowerCase();
            const match = allArmor.find(a => (a.name.toLowerCase() === val || val.includes(a.name.toLowerCase())) && a.type !== 'Shield');
            if (match) {
                let enhancement = 0;
                const m = rawVal.match(/\+(\d+)/);
                if (m) enhancement = parseInt(m[1]) || 0;
                const bonus = (match.ac_bonus !== undefined ? match.ac_bonus : (match.bonus || 0)) + enhancement;
                inAcArmor.value = bonus;
                inAcArmor.setAttribute('data-max-dex', match.max_dex !== undefined ? match.max_dex : 99);
                inAcArmor.setAttribute('data-acp', match.acp !== undefined ? match.acp : 0);
                if (window.CharacterState) {
                    window.CharacterState.inventory.armor = [match];
                    window.CharacterState.notifyUpdate();
                }
            }
        };
        inArmorName.addEventListener('change', handleArmorAutoFill);
        inArmorName.addEventListener('input', handleArmorAutoFill);
    }

    const inShieldName = document.getElementById('in-shield-name');
    const inAcShield = document.getElementById('in-ac-shield');
    if (inShieldName && inAcShield) {
        const handleShieldAutoFill = (e) => {
            const rawVal = (e.target.value || '').trim();
            if (!rawVal) {
                inAcShield.value = '0';
                inAcShield.removeAttribute('data-acp');
                if (window.CharacterState && typeof window.CharacterState.notifyUpdate === 'function') {
                    window.CharacterState.notifyUpdate();
                }
                return;
            }
            const val = rawVal.toLowerCase();
            const match = allArmor.find(a => (a.name.toLowerCase() === val || val.includes(a.name.toLowerCase())) && a.type === 'Shield');
            if (match) {
                let enhancement = 0;
                const m = rawVal.match(/\+(\d+)/);
                if (m) enhancement = parseInt(m[1]) || 0;
                const bonus = (match.ac_bonus !== undefined ? match.ac_bonus : (match.bonus || 0)) + enhancement;
                inAcShield.value = bonus;
                inAcShield.setAttribute('data-acp', match.acp !== undefined ? match.acp : 0);
                if (window.CharacterState && typeof window.CharacterState.addGear === 'function') {
                    window.CharacterState.addGear(match, 'armor');
                }
            }
        };
        inShieldName.addEventListener('change', handleShieldAutoFill);
        inShieldName.addEventListener('input', handleShieldAutoFill);
    }

    // ----------------------------------------------------
    // MAGIC ITEMS & EQUIPMENT MANAGEMENT
    // ----------------------------------------------------
    const inMagicSearch = document.getElementById('in-magic-item-search');
    const btnAddMagic = document.getElementById('btn-add-magic-item');
    const equippedContainer = document.getElementById('equipped-magic-items-container');

    function equipItemByName(itemName) {
        if (!itemName) return;
        const cleanName = itemName.trim();
        if (!cleanName) return;

        let itemObj = (window.allMagicItemsDB || []).find(i => i.name.toLowerCase() === cleanName.toLowerCase());
        
        if (!itemObj) {
            // Dynamic/Custom item parser if not in DB
            let slot = 'Wondrous';
            let modifiers = {};
            const lower = cleanName.toLowerCase();
            
            if (lower.includes('amulet of natural armor')) {
                slot = 'Neck';
                const m = lower.match(/\+(\d+)/);
                if (m) modifiers.ac_natural = parseInt(m[1]);
            } else if (lower.includes('ring of protection')) {
                slot = 'Ring';
                const m = lower.match(/\+(\d+)/);
                if (m) modifiers.ac_deflection = parseInt(m[1]);
            } else if (lower.includes('cloak of resistance')) {
                slot = 'Shoulders';
                const m = lower.match(/\+(\d+)/);
                if (m) modifiers.saves_resistance = parseInt(m[1]);
            } else if (lower.includes('belt of giant strength')) {
                slot = 'Belt';
                const m = lower.match(/\+(\d+)/);
                if (m) modifiers.str = parseInt(m[1]);
            } else if (lower.includes('belt of incredible dexterity')) {
                slot = 'Belt';
                const m = lower.match(/\+(\d+)/);
                if (m) modifiers.dex = parseInt(m[1]);
            } else if (lower.includes('belt of mighty constitution')) {
                slot = 'Belt';
                const m = lower.match(/\+(\d+)/);
                if (m) modifiers.con = parseInt(m[1]);
            } else if (lower.includes('headband of vast intelligence')) {
                slot = 'Headband';
                const m = lower.match(/\+(\d+)/);
                if (m) modifiers.int = parseInt(m[1]);
            } else if (lower.includes('headband of inspired wisdom')) {
                slot = 'Headband';
                const m = lower.match(/\+(\d+)/);
                if (m) modifiers.wis = parseInt(m[1]);
            } else if (lower.includes('headband of alluring charisma')) {
                slot = 'Headband';
                const m = lower.match(/\+(\d+)/);
                if (m) modifiers.cha = parseInt(m[1]);
            } else if (lower.includes('belt of physical perfection')) {
                slot = 'Belt';
                const m = lower.match(/\+(\d+)/);
                if (m) {
                    const val = parseInt(m[1]);
                    modifiers.str = val;
                    modifiers.dex = val;
                    modifiers.con = val;
                }
            } else if (lower.includes('belt of physical might')) {
                slot = 'Belt';
                const m = lower.match(/\+(\d+)/);
                if (m) {
                    const val = parseInt(m[1]);
                    modifiers.str = val;
                    modifiers.con = val;
                }
            } else if (lower.includes('headband of mental superiority')) {
                slot = 'Headband';
                const m = lower.match(/\+(\d+)/);
                if (m) {
                    const val = parseInt(m[1]);
                    modifiers.int = val;
                    modifiers.wis = val;
                    modifiers.cha = val;
                }
            } else if (lower.includes('headband of mental prowess')) {
                slot = 'Headband';
                const m = lower.match(/\+(\d+)/);
                if (m) {
                    const val = parseInt(m[1]);
                    modifiers.int = val;
                    modifiers.wis = val;
                }
            } else if (lower.includes('bracers of armor')) {
                slot = 'Wrists';
                const m = lower.match(/\+(\d+)/);
                if (m) modifiers.ac_armor = parseInt(m[1]);
            }

            itemObj = {
                name: cleanName,
                slot: slot,
                modifiers: modifiers,
                description: `Magic item: ${cleanName}`
            };
        }

        if (window.CharacterState && typeof window.CharacterState.equipMagicItem === 'function') {
            window.CharacterState.equipMagicItem(itemObj);
        }

        if (itemObj && itemObj.modifiers && itemObj.modifiers.ac_armor) {
            if (inAcArmor) inAcArmor.value = itemObj.modifiers.ac_armor;
        }

        // Sync quick dropdowns if applicable
        syncQuickSelects();
    }

    function renderEquippedMagicItems() {
        if (!equippedContainer) return;
        equippedContainer.innerHTML = '';

        const magicItems = (window.CharacterState && Array.isArray(window.CharacterState.inventory.magicItems))
            ? window.CharacterState.inventory.magicItems
            : [];

        if (magicItems.length === 0) {
            equippedContainer.innerHTML = `<div style="font-size: 0.85rem; color: var(--text-muted); font-style: italic; padding: 4px;">No magic items currently equipped.</div>`;
            return;
        }

        magicItems.forEach(item => {
            const row = document.createElement('div');
            row.style.display = 'flex';
            row.style.alignItems = 'center';
            row.style.justifyContent = 'space-between';
            row.style.gap = '8px';
            row.style.padding = '6px 10px';
            row.style.background = 'rgba(30, 41, 59, 0.7)';
            row.style.border = '1px solid rgba(99, 102, 241, 0.3)';
            row.style.borderRadius = '6px';

            // Left side info
            const leftDiv = document.createElement('div');
            leftDiv.style.display = 'flex';
            leftDiv.style.alignItems = 'center';
            leftDiv.style.gap = '8px';
            leftDiv.style.flex = '1';

            const slotBadge = document.createElement('span');
            slotBadge.style.fontSize = '0.75rem';
            slotBadge.style.padding = '2px 6px';
            slotBadge.style.borderRadius = '4px';
            slotBadge.style.background = '#312e81';
            slotBadge.style.color = '#c7d2fe';
            slotBadge.style.fontWeight = 'bold';
            slotBadge.textContent = item.slot || 'Wondrous';

            const nameSpan = document.createElement('span');
            nameSpan.style.fontWeight = '600';
            nameSpan.style.fontSize = '0.9rem';
            nameSpan.style.color = '#f8fafc';
            nameSpan.textContent = item.name;

            // Modifiers badge
            let modDetails = [];
            if (item.modifiers) {
                if (item.modifiers.ac_natural) modDetails.push(`+${item.modifiers.ac_natural} Nat AC`);
                if (item.modifiers.ac_deflection) modDetails.push(`+${item.modifiers.ac_deflection} Deflection`);
                if (item.modifiers.saves_resistance) modDetails.push(`+${item.modifiers.saves_resistance} Saves`);
                if (item.modifiers.str) modDetails.push(`+${item.modifiers.str} Str`);
                if (item.modifiers.dex) modDetails.push(`+${item.modifiers.dex} Dex`);
                if (item.modifiers.con) modDetails.push(`+${item.modifiers.con} Con`);
                if (item.modifiers.int) modDetails.push(`+${item.modifiers.int} Int`);
                if (item.modifiers.wis) modDetails.push(`+${item.modifiers.wis} Wis`);
                if (item.modifiers.cha) modDetails.push(`+${item.modifiers.cha} Cha`);
                if (item.modifiers.ac_armor) modDetails.push(`+${item.modifiers.ac_armor} Armor AC`);
            }

            leftDiv.appendChild(slotBadge);
            leftDiv.appendChild(nameSpan);

            if (modDetails.length > 0) {
                const modSpan = document.createElement('span');
                modSpan.style.fontSize = '0.75rem';
                modSpan.style.color = '#86efac';
                modSpan.style.background = 'rgba(22, 101, 52, 0.4)';
                modSpan.style.padding = '2px 6px';
                modSpan.style.borderRadius = '4px';
                modSpan.textContent = modDetails.join(', ');
                leftDiv.appendChild(modSpan);
            }

            // Right side buttons
            const rightDiv = document.createElement('div');
            rightDiv.style.display = 'flex';
            rightDiv.style.alignItems = 'center';
            rightDiv.style.gap = '6px';

            const infoBtn = document.createElement('button');
            infoBtn.type = 'button';
            infoBtn.title = 'View Item Details';
            infoBtn.style.background = 'transparent';
            infoBtn.style.border = 'none';
            infoBtn.style.color = '#38bdf8';
            infoBtn.style.cursor = 'pointer';
            infoBtn.style.fontSize = '0.95rem';
            infoBtn.innerHTML = 'â„¹ï¸';
            infoBtn.addEventListener('click', () => {
                if (window.showInfoModal) {
                    window.showInfoModal(item.name, item.description || 'Magic item description not available.', item.slot || 'Magic Item');
                }
            });

            const removeBtn = document.createElement('button');
            removeBtn.type = 'button';
            removeBtn.title = 'Unequip Item';
            removeBtn.style.background = '#ef4444';
            removeBtn.style.color = 'white';
            removeBtn.style.border = 'none';
            removeBtn.style.borderRadius = '4px';
            removeBtn.style.cursor = 'pointer';
            removeBtn.style.padding = '2px 7px';
            removeBtn.style.fontWeight = 'bold';
            removeBtn.innerHTML = '&times;';
            removeBtn.addEventListener('click', () => {
                if (window.CharacterState && typeof window.CharacterState.unequipMagicItem === 'function') {
                    window.CharacterState.unequipMagicItem(item.name);
                    syncQuickSelects();
                }
            });

            rightDiv.appendChild(infoBtn);
            rightDiv.appendChild(removeBtn);

            row.appendChild(leftDiv);
            row.appendChild(rightDiv);
            equippedContainer.appendChild(row);
        });
    }

    window.renderEquippedMagicItems = renderEquippedMagicItems;

    function syncQuickSelects() {
        const magicItems = (window.CharacterState && Array.isArray(window.CharacterState.inventory.magicItems))
            ? window.CharacterState.inventory.magicItems
            : [];

        const neckItem = magicItems.find(i => i.slot === 'Neck' || i.name.toLowerCase().includes('amulet of natural armor'));
        const ringItem = magicItems.find(i => i.slot === 'Ring' || i.name.toLowerCase().includes('ring of protection'));
        const cloakItem = magicItems.find(i => i.slot === 'Shoulders' || i.name.toLowerCase().includes('cloak of resistance'));
        const beltItem = magicItems.find(i => i.slot === 'Belt' || i.name.toLowerCase().includes('belt of '));
        const headbandItem = magicItems.find(i => i.slot === 'Headband' || i.name.toLowerCase().includes('headband of '));
        const wristsItem = magicItems.find(i => i.slot === 'Wrists' || i.name.toLowerCase().includes('bracers of armor'));

        const setVal = (id, item) => {
            const el = document.getElementById(id);
            if (el) el.value = item ? item.name : '';
        };

        setVal('select-quick-amulet', neckItem);
        setVal('select-quick-ring1', ringItem);
        setVal('select-quick-cloak', cloakItem);
        setVal('select-quick-belt', beltItem);
        setVal('select-quick-headband', headbandItem);
        setVal('select-quick-wrists', wristsItem);
    }
    window.syncQuickSelects = syncQuickSelects;

    // Attach Event Listeners to Quick Select Dropdowns
    const quickSelectIds = [
        'select-quick-amulet',
        'select-quick-ring1',
        'select-quick-cloak',
        'select-quick-belt',
        'select-quick-headband',
        'select-quick-wrists'
    ];

    quickSelectIds.forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener('change', (e) => {
                const val = e.target.value;
                if (val) {
                    equipItemByName(val);
                } else {
                    // Unequip items matching this dropdown category
                    if (window.CharacterState && Array.isArray(window.CharacterState.inventory.magicItems)) {
                        let slotToRemove = '';
                        if (id === 'select-quick-amulet') slotToRemove = 'Neck';
                        else if (id === 'select-quick-ring1') slotToRemove = 'Ring';
                        else if (id === 'select-quick-cloak') slotToRemove = 'Shoulders';
                        else if (id === 'select-quick-belt') slotToRemove = 'Belt';
                        else if (id === 'select-quick-headband') slotToRemove = 'Headband';
                        if (id === 'select-quick-wrists') {
                            window.CharacterState.inventory.magicItems = window.CharacterState.inventory.magicItems.filter(i => 
                                (i.slot || '') !== 'Wrists' && (i.slot || '') !== 'Armor' && !(i.modifiers && i.modifiers.ac_armor) && !(i.name || '').toLowerCase().includes('bracers of armor')
                            );
                            if (inAcArmor) inAcArmor.value = '0';
                            const inArmor = document.getElementById('in-armor-name');
                            if (inArmor && inArmor.value.toLowerCase().includes('bracers of armor')) {
                                inArmor.value = '';
                                inArmor.dataset.prevValue = '';
                            }
                            if (typeof window.removeGearItem === 'function') {
                                window.removeGearItem('Bracers of Armor');
                            }
                            window.CharacterState.notifyUpdate();
                            syncQuickSelects();
                            return;
                        }

                        if (slotToRemove) {
                            window.CharacterState.inventory.magicItems = window.CharacterState.inventory.magicItems.filter(i => (i.slot || '') !== slotToRemove);
                            window.CharacterState.notifyUpdate();
                            syncQuickSelects();
                        }
                    }
                }
            });
        }
    });

    if (btnAddMagic && inMagicSearch) {
        btnAddMagic.addEventListener('click', () => {
            const val = inMagicSearch.value;
            if (val) {
                equipItemByName(val);
                inMagicSearch.value = '';
            }
        });

        inMagicSearch.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                btnAddMagic.click();
            }
        });
    }

    // Initial render & global exports
    window.renderEquippedMagicItems = renderEquippedMagicItems;
    window.equipMagicItemByName = equipItemByName;
    renderEquippedMagicItems();
});
