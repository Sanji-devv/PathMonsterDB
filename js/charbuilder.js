/* PathMonsterDB - Quick Character Builder (Pathfinder 1e)
   Race + class levels -> NPC statblock in the editor.
   Text data: data/pf_races.json, data/pf_classes.json (tools/export_character_data.php)
   Rules:     js/charbuilder-data.js (window.PMDBCharacterRules) */
(function () {
    'use strict';

    const RULES = window.PMDBCharacterRules;
    const STATS = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
    const STAT_NAMES = { str: 'Str', dex: 'Dex', con: 'Con', int: 'Int', wis: 'Wis', cha: 'Cha' };
    const SKILLS = {
        'Acrobatics': 'dex', 'Appraise': 'int', 'Bluff': 'cha', 'Climb': 'str', 'Craft': 'int', 'Diplomacy': 'cha',
        'Disable Device': 'dex', 'Disguise': 'cha', 'Escape Artist': 'dex', 'Fly': 'dex', 'Handle Animal': 'cha',
        'Heal': 'wis', 'Intimidate': 'cha', 'Knowledge (arcana)': 'int', 'Knowledge (dungeoneering)': 'int',
        'Knowledge (engineering)': 'int', 'Knowledge (geography)': 'int', 'Knowledge (history)': 'int',
        'Knowledge (local)': 'int', 'Knowledge (nature)': 'int', 'Knowledge (nobility)': 'int', 'Knowledge (planes)': 'int',
        'Knowledge (religion)': 'int', 'Linguistics': 'int', 'Perception': 'wis', 'Perform': 'cha', 'Profession': 'wis',
        'Ride': 'dex', 'Sense Motive': 'wis', 'Sleight of Hand': 'dex', 'Spellcraft': 'int', 'Stealth': 'dex',
        'Survival': 'wis', 'Swim': 'str', 'Use Magic Device': 'cha'
    };
    const UNTRAINED_ONLY_WITH_RANKS = /^(Disable Device|Handle Animal|Knowledge|Linguistics|Profession|Sleight of Hand|Spellcraft|Use Magic Device)/;
    const SIZE = {
        Small: { atk: 1, stealth: 4, fly: 2, space: '5 ft.', reach: '5 ft.' },
        Medium: { atk: 0, stealth: 0, fly: 0, space: '5 ft.', reach: '5 ft.' },
        Large: { atk: -1, stealth: -4, fly: -2, space: '10 ft.', reach: '10 ft.' }
    };
    const XP_BY_CR = {
        '1/3': 135, '1/2': 200, 1: 400, 2: 600, 3: 800, 4: 1200, 5: 1600, 6: 2400, 7: 3200, 8: 4800, 9: 6400, 10: 9600,
        11: 12800, 12: 19200, 13: 25600, 14: 38400, 15: 51200, 16: 76800, 17: 102400, 18: 153600, 19: 204800, 20: 307200,
        21: 409600, 22: 614400, 23: 819200, 24: 1228800, 25: 1638400, 26: 2457600, 27: 3276800, 28: 4915200, 29: 6553600, 30: 9830400
    };
    const CATEGORY_LABELS = { core: 'Core Classes', base: 'Base Classes', hybrid: 'Hybrid Classes', occult: 'Occult Classes',
        alternate: 'Alternate Classes', unchained: 'Unchained Classes', npc: 'NPC Classes' };
    const NPC_CLASSES = new Set(['adept', 'aristocrat', 'commoner', 'expert', 'warrior_npc']);
    const PARTIAL_CASTERS = new Set(['paladin', 'ranger', 'antipaladin', 'bloodrager']); // caster level = class level - 3
    // Ability priorities used when an array is applied (first class decides).
    const PRIORITY = {
        str: ['barbarian', 'fighter', 'cavalier', 'samurai', 'warrior_npc', 'bloodrager', 'brawler', 'unchained_barbarian', 'slayer', 'shifter', 'commoner', 'unchained_monk'],
        dex: ['swashbuckler', 'gunslinger', 'rogue', 'unchained_rogue', 'ninja', 'ranger', 'vigilante'],
        int: ['wizard', 'arcanist', 'witch', 'alchemist', 'investigator', 'magus', 'psychic', 'occultist', 'expert'],
        wis: ['cleric', 'druid', 'monk', 'inquisitor', 'hunter', 'shaman', 'warpriest', 'spiritualist', 'adept', 'vampire_hunter', 'omdura'],
        cha: ['sorcerer', 'bard', 'oracle', 'summoner', 'unchained_summoner', 'skald', 'mesmerist', 'medium', 'paladin', 'antipaladin', 'aristocrat'],
        con: ['kineticist']
    };
    const SECONDARY = { paladin: 'str', antipaladin: 'str', magus: 'str', inquisitor: 'str', warpriest: 'str', swashbuckler: 'cha',
        ranger: 'wis', monk: 'dex', unchained_monk: 'dex', kineticist: 'dex', bloodrager: 'con', ninja: 'cha', hunter: 'dex', slayer: 'dex' };
    const DEFENSIVE = /^(evasion|improved evasion|uncanny dodge|improved uncanny dodge|trap sense|danger sense|bravery|divine grace|divine health|aura of courage|aura of resolve|aura of faith|aura of righteousness|still mind|purity of body|diamond body|diamond soul|slippery mind|charmed life|nimble|defensive instinct|unholy resilience|resist nature's lure|poison resistance|poison immunity|indomitable will|blood sanctuary|elemental defense|unshakable|ac bonus|armor training|armor mastery|damage reduction|improved damage reduction|immunity to|timeless body|venom immunity|mettle)/i;
    const OFFENSIVE = /^(sneak attack|smite|rage|bloodrage|greater rage|mighty rage|channel|flurry|stunning fist|studied strike|studied target|challenge|fervor|sacred weapon|favored enemy|bardic performance|inspired rage|raging song|kinetic blast|knockout|bomb|weapon training|weapon mastery|swashbuckler weapon|unarmed strike|ki strike|brawler's strike|brawler's flurry|hunter's bond|quarry|improved quarry|master strike|death attack|touch of corruption|lay on hands|spell combat|spellstrike|bane|judgment|awesome blow|style strike|panache|deeds|swashbuckler finesse|cruelty|elemental overflow|metakinesis|supercharge|hypnotic stare|painful stare|smite good|smite evil|true judgment|slayer's advance|gather power|sacred weapon)/i;

    let races = [];
    let classes = [];
    const classByKey = new Map();
    const raceByKey = new Map();
    const state = {
        classRows: [{ key: 'fighter', level: 1 }],
        abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
        levelUps: [],
        skills: new Set(),
        alternates: new Set()
    };

    const $ = id => document.getElementById(id);
    const mod = score => Math.floor((score - 10) / 2);
    const fmt = n => (n >= 0 ? `+${n}` : `${n}`);
    const ordinal = n => {
        const s = ['th', 'st', 'nd', 'rd'];
        const v = n % 100;
        return n + (s[(v - 20) % 10] || s[v] || s[0]);
    };
    const esc = text => String(text ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const norm = text => String(text || '').toLowerCase().replace(/[’']/g, "'").replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9' -]+/g, ' ').replace(/\s+/g, ' ').trim();

    /* ----------------------------------------------------------------------
       Data access
       ---------------------------------------------------------------------- */
    function classSpecials(key) {
        const data = classByKey.get(key);
        const own = data && data.specials && Object.keys(data.specials).length ? data.specials : null;
        let specials = own || RULES.SPECIALS[key];
        if (!specials && RULES.SPECIALS_FROM[key]) {
            const base = classByKey.get(RULES.SPECIALS_FROM[key]);
            specials = base ? base.specials : RULES.SPECIALS[RULES.SPECIALS_FROM[key]];
        }
        specials = specials || {};
        const rewrite = RULES.SPECIALS_REWRITE[key];
        if (!rewrite) return specials;
        const out = {};
        Object.keys(specials).forEach(lvl => { out[lvl] = specials[lvl].replace(rewrite[0], rewrite[1]); });
        return out;
    }

    function classSpellTable(key) {
        const data = classByKey.get(key);
        if (data && data.spells && Object.keys(data.spells).length) return { levels: data.spell_levels, table: data.spells };
        if (RULES.SPELLS[key]) return RULES.SPELLS[key];
        const from = RULES.SPELLS_FROM[key] && classByKey.get(RULES.SPELLS_FROM[key]);
        if (from && Object.keys(from.spells || {}).length) return { levels: from.spell_levels, table: from.spells };
        return null;
    }

    /* ----------------------------------------------------------------------
       Race resolution: standard traits minus the ones alternates replace.
       ---------------------------------------------------------------------- */
    function replacedBy(alternate, traitName) {
        const replaces = norm(alternate.replaces);
        const name = norm(traitName);
        if (!replaces || !name) return false;
        const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return new RegExp(`(^|[^a-z])${escaped}([^a-z]|$)`).test(replaces);
    }

    // Simple, conservative reading of an alternate trait's numbers.
    function alternateEffects(alt) {
        const text = alt.text || '';
        const fx = {};
        const skillMatch = text.match(/\+(\d+) racial bonus on ([A-Z][A-Za-z ,()]+?) (?:skill )?checks?(?:\.|$| and on)/);
        if (skillMatch) {
            const names = skillMatch[2].replace(/ skill$/, '').split(/,\s*(?:and\s+)?|\s+and\s+/).map(s => s.trim()).filter(Boolean);
            if (names.length && names.every(name => SKILLS[name] !== undefined)) {
                fx.skills = {};
                names.forEach(name => { fx.skills[name] = parseInt(skillMatch[1], 10); });
            }
        }
        const resist = [...text.matchAll(/\b(acid|cold|electricity|fire|sonic) resistance (\d+)/gi)].map(m => `${m[1].toLowerCase()} ${m[2]}`);
        if (resist.length) fx.resist = resist;
        const nat = text.match(/\+(\d+) natural armor bonus/i);
        if (nat) fx.nat = parseInt(nat[1], 10);
        const dv = text.match(/darkvision (?:to a range of |up to )?(\d+) (?:feet|ft)/i);
        if (dv) fx.sense = [['darkvision', `${dv[1]} ft.`]];
        fx.sq = alt.name.toLowerCase();
        return fx;
    }

    function resolveRace() {
        const race = raceByKey.get($('cb-race').value) || races[0];
        const rules = RULES.RACES[race.key] || {};
        const alternates = (race.alternates || []).filter((alt, i) => state.alternates.has(i));
        const isReplaced = name => alternates.some(alt => replacedBy(alt, name));

        const effects = [];
        Object.keys(rules.fx || {}).forEach(traitName => {
            if (!isReplaced(traitName)) effects.push({ source: traitName, ...rules.fx[traitName] });
        });
        alternates.forEach(alt => effects.push({ source: alt.name, ...alternateEffects(alt) }));
        (rules.melee || []).forEach(attack => effects.push({ source: 'natural attacks', melee: [attack] }));

        const abilities = { ...(rules.a || {}) };
        const choice = $('cb-race-choice').value;
        if (rules.opts) {
            const opt = rules.opts[parseInt(choice, 10)] || rules.opts[0];
            Object.entries(opt.a).forEach(([k, v]) => { abilities[k] = (abilities[k] || 0) + v; });
        } else if (rules.pick && STATS.includes(choice)) {
            abilities[choice] = (abilities[choice] || 0) + rules.pick.amount;
        }
        return { race, rules, effects, abilities, isReplaced };
    }

    /* ----------------------------------------------------------------------
       Full character computation
       ---------------------------------------------------------------------- */
    function compute() {
        const raceInfo = resolveRace();
        const { race, rules, effects } = raceInfo;
        const rows = state.classRows.filter(row => classByKey.has(row.key) && row.level > 0);
        const totalLevel = rows.reduce((sum, row) => sum + row.level, 0) || 1;
        const fx = key => effects.filter(e => e[key] !== undefined);

        // Ability scores
        const scores = {};
        const levelUps = resolvedLevelUps(totalLevel);
        STATS.forEach(stat => {
            const ups = levelUps.filter(s => s === stat).length;
            scores[stat] = (state.abilities[stat] || 10) + (raceInfo.abilities[stat] || 0) + ups;
        });
        const mods = {};
        STATS.forEach(stat => { mods[stat] = mod(scores[stat]); });

        // BAB and saves (each class's own table, added together)
        let bab = 0;
        const baseSaves = { fort: 0, ref: 0, will: 0 };
        rows.forEach(row => {
            const cls = classByKey.get(row.key);
            const lvl = Math.min(row.level, 20);
            bab += cls.bab === 'full' ? lvl : (cls.bab === 'half' ? Math.floor(lvl / 2) : Math.floor(lvl * 3 / 4));
            ['fort', 'ref', 'will'].forEach(save => { baseSaves[save] += cls.saves[save][lvl - 1] || 0; });
        });
        const racialSave = fx('saves').reduce((sum, e) => sum + e.saves, 0);
        const saves = {
            fort: baseSaves.fort + mods.con + racialSave,
            ref: baseSaves.ref + mods.dex + racialSave,
            will: baseSaves.will + mods.wis + racialSave
        };
        const saveNotes = fx('saveNote').map(e => e.saveNote)
            .concat(fx('saveNoteHd').map(e => `+${totalLevel} ${e.saveNoteHd}`));

        // Favored classes
        const multiFavored = fx('multiFavored').length > 0;
        const favored = new Set([$('cb-favored').value]);
        if (multiFavored && $('cb-favored2').value) favored.add($('cb-favored2').value);
        const fcbType = $('cb-fcb').value;
        const favoredLevels = rows.filter(row => favored.has(row.key)).reduce((sum, row) => sum + row.level, 0);

        // Hit points: the first listed class is the 1st-level class.
        const method = $('cb-hp-method').value;
        const dice = [];
        rows.forEach(row => { for (let i = 0; i < row.level; i++) dice.push(classByKey.get(row.key).hit_die); });
        let hpDice = 0;
        dice.forEach((die, i) => {
            if (i === 0 || method === 'max') hpDice += die;
            else if (method === 'pc') hpDice += die / 2 + 1;
            else hpDice += die / 2 + 0.5;
        });
        hpDice = Math.floor(hpDice);
        const conPerLevel = (rules.t === 'Construct') ? 0 : mods.con;
        const fcbHp = fcbType === 'hp' ? favoredLevels : 0;
        const hp = Math.max(totalLevel, hpDice + conPerLevel * totalLevel + fcbHp);
        const diceBySize = new Map();
        dice.forEach(die => diceBySize.set(die, (diceBySize.get(die) || 0) + 1));
        const diceText = [...diceBySize.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]).map(([size, count]) => `${count}d${size}`).join('+');
        const mainDie = [...diceBySize.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];

        // Skill ranks
        const intMod = mods.int;
        let skillPoints = 0;
        rows.forEach(row => {
            const cls = classByKey.get(row.key);
            skillPoints += Math.max(1, cls.skill_ranks + intMod) * row.level;
        });
        skillPoints += fx('rank').reduce((sum, e) => sum + e.rank * totalLevel, 0);
        if (fcbType === 'skill') skillPoints += favoredLevels;
        const classSkills = new Set();
        rows.forEach(row => classByKey.get(row.key).class_skills.forEach(s => classSkills.add(s)));
        fx('classSkills').forEach(e => e.classSkills.forEach(s => classSkills.add(s)));

        const size = rules.sz || 'Medium';
        const sizeData = SIZE[size] || SIZE.Medium;
        const racialSkills = {};
        fx('skills').forEach(e => Object.entries(e.skills).forEach(([name, bonus]) => {
            racialSkills[name] = (racialSkills[name] || 0) + bonus;
        }));
        const chosen = Object.keys(SKILLS).filter(name => state.skills.has(name));
        let pointsLeft = skillPoints;
        const skillTotals = [];
        Object.keys(SKILLS).forEach(name => {
            let ranks = 0;
            if (chosen.includes(name)) {
                ranks = Math.max(0, Math.min(totalLevel, pointsLeft));
                pointsLeft -= ranks;
            }
            const racial = racialSkills[name] || 0;
            if (!ranks && !racial) return;
            if (!ranks && UNTRAINED_ONLY_WITH_RANKS.test(name)) return;
            let total = ranks + mods[SKILLS[name]] + racial + (ranks && classSkills.has(name) ? 3 : 0);
            if (name === 'Stealth') total += sizeData.stealth;
            if (name === 'Fly') total += sizeData.fly;
            skillTotals.push({ name, ranks, total, classSkill: classSkills.has(name) });
        });

        // Feats
        const feats = Math.floor((totalLevel + 1) / 2);
        const racialFeats = fx('feat').map(e => e.feat);

        // Class features, oldest first; numbered progressions keep their latest value.
        const featureMap = new Map();
        let bonusFeats = 0;
        let classDr = 0;
        rows.forEach(row => {
            const specials = classSpecials(row.key);
            for (let lvl = 1; lvl <= Math.min(row.level, 20); lvl++) {
                splitFeatures(specials[lvl]).forEach(feature => {
                    const lower = feature.toLowerCase();
                    if (/^bonus feats?$/.test(lower)) { bonusFeats++; return; }
                    const drMatch = lower.match(/^damage reduction (\d+)\/—/);
                    if (drMatch) classDr = Math.max(classDr, parseInt(drMatch[1], 10));
                    const key = `${row.key}:${featureKey(feature)}`;
                    const entry = featureMap.get(key) || { text: feature, count: 0, numbered: /\d/.test(feature) };
                    entry.count++;
                    entry.text = feature;
                    featureMap.set(key, entry);
                });
            }
        });
        const features = [...featureMap.values()].map(entry => {
            let text = lowerFeature(entry.text);
            if (!entry.numbered && entry.count > 1 && !/^deeds$/i.test(text)) text = `${pluralize(text)} (${entry.count})`;
            return text;
        });
        const defensive = [];
        const offensive = [];
        const qualities = [];
        features.forEach(text => {
            if (/^damage reduction/.test(text)) return;
            if (DEFENSIVE.test(text)) defensive.push(text);
            else if (OFFENSIVE.test(text)) offensive.push(text);
            else qualities.push(text);
        });

        // Spellcasting
        const casters = [];
        rows.forEach(row => {
            const cls = classByKey.get(row.key);
            const tableInfo = classSpellTable(row.key);
            if (!tableInfo || !cls.casting_stat || cls.casting_stat === 'none') return;
            const lvl = Math.min(row.level, 20);
            const rowData = tableInfo.table[lvl] || tableInfo.table[String(lvl)];
            if (!rowData) return;
            const stat = cls.casting_stat;
            const statMod = mods[stat];
            const slots = [];
            rowData.forEach((value, i) => {
                const label = tableInfo.levels[i] || String(i);
                const spellLevel = label === '0' ? 0 : parseInt(label, 10);
                if (!value || value === '—' || value === '-') return;
                const match = String(value).match(/^(\d+)(\+1)?$/);
                if (!match) return;
                let count = parseInt(match[1], 10);
                if (spellLevel > 0 && statMod >= spellLevel) count += Math.floor((statMod - spellLevel) / 4) + 1;
                if (count === 0 && !match[2]) return;
                slots.push({ level: spellLevel, count, domain: Boolean(match[2]) });
            });
            if (!slots.length) return;
            const cl = PARTIAL_CASTERS.has(row.key) ? Math.max(1, lvl - 3) : lvl;
            const spontaneous = /spontaneous/i.test(cls.spellcasting) && !/prepared/i.test(cls.spellcasting);
            casters.push({ key: row.key, name: cls.name, level: lvl, cl, stat, statMod, slots, spontaneous,
                label: /alchemy/i.test(cls.spellcasting) ? 'Extracts Prepared' : (spontaneous ? 'Spells Known' : 'Spells Prepared') });
        });

        // Race-derived defenses
        const resist = mergeResistances(fx('resist').flatMap(e => e.resist));
        const immune = [...new Set(fx('immune').flatMap(e => e.immune))];
        const sense = [];
        fx('sense').forEach(e => e.sense.forEach(([name, dist]) => {
            const existing = sense.find(s => s.name === name);
            if (!existing) sense.push({ name, dist });
            else if (parseInt(dist, 10) > parseInt(existing.dist, 10)) existing.dist = dist;
        }));
        const srBase = fx('sr').reduce((max, e) => Math.max(max, e.sr), 0);
        const nat = fx('nat').reduce((sum, e) => sum + e.nat, 0);
        const dodge = fx('dodge').reduce((sum, e) => sum + e.dodge, 0);
        const slaStatOk = e => !e.slaStat || scores[e.slaStat] >= 11;
        const slas = fx('sla').filter(slaStatOk).flatMap(e => e.sla.map(([freq, spells]) => ({ freq, spells })));
        const drs = fx('dr').map(e => e.dr);
        if (classDr) drs.push(`${classDr}/—`);

        // Melee
        const attackStat = $('cb-weapon-finesse').checked ? mods.dex : mods.str;
        const attackBase = bab + attackStat + sizeData.atk;
        const iteratives = [attackBase];
        for (let extra = bab - 5; extra >= 1 && iteratives.length < 4; extra -= 5) iteratives.push(attackBase - (bab - extra));
        const strDamage = $('cb-weapon-twohand').checked ? Math.floor(mods.str * 1.5) : mods.str;
        const weapon = $('cb-weapon').value.trim();
        const damageDice = $('cb-weapon-dmg').value.trim() || '1d4';
        const crit = $('cb-weapon-crit').value.trim();
        const naturals = fx('melee').flatMap(e => e.melee);
        const meleeParts = [];
        if (weapon) {
            meleeParts.push(`${weapon} ${iteratives.map(fmt).join('/')} (${damageDice}${strDamage ? fmt(strDamage) : ''}${crit && crit !== '20' && crit !== '×2' ? `/${crit}` : ''})`);
        }
        naturals.forEach(attack => {
            const m = attack.match(/^(.*?)\s*\((\d+d\d+)\)$/);
            if (!m) return;
            const secondary = Boolean(weapon);
            const atk = attackBase - (secondary ? 5 : 0);
            const dmgMod = secondary ? Math.floor(mods.str / 2) : mods.str;
            meleeParts.push(`${m[1]} ${fmt(atk)} (${m[2]}${dmgMod ? fmt(dmgMod) : ''})`);
        });

        // Challenge rating
        const npcOnly = rows.length > 0 && rows.every(row => NPC_CLASSES.has(row.key));
        let crValue = totalLevel - (npcOnly ? 2 : 1) + ($('cb-power').value === 'heroic' ? 1 : 0);
        let cr;
        if (crValue >= 1) cr = String(crValue);
        else cr = crValue === 0 ? '1/2' : '1/3';
        const xp = XP_BY_CR[cr] || '';

        // Racial favored class option text
        const fcbOptions = (race.favored_class_options || []).filter(opt => favored.has(classKeyFromName(opt.class)));

        return {
            race, rules, raceInfo, rows, totalLevel, scores, mods, bab, baseSaves, saves, saveNotes, hp, hpDice, diceText, mainDie,
            skillPoints, pointsLeft, classSkills, skillTotals, racialSkills, feats, bonusFeats, racialFeats, features, defensive,
            offensive, qualities, casters, resist, immune, sense, srBase, nat, dodge, slas, drs, meleeParts, cr, xp, size, sizeData,
            multiFavored, fcbOptions, favoredLevels, fcbType, effects,
            raceDefensive: effects.filter(e => e.def).map(e => e.def),
            raceOffensive: effects.filter(e => e.sa).map(e => e.sa)
        };
    }

    // Ability increases at every 4th level; ones the user has not picked follow the first class.
    function resolvedLevelUps(totalLevel) {
        const auto = primaryStats(state.classRows[0]?.key)[0];
        return Array.from({ length: Math.floor(totalLevel / 4) }, (_, i) => state.levelUps[i] || auto);
    }

    function lowerFeature(text) {
        return text.split(" ").map(word => (/^(?:[IVX]+|AC|DR|SR|CMB|CMD)$/.test(word) ? word : word.toLowerCase())).join(" ");
    }

    function splitFeatures(text) {
        if (!text) return [];
        const parts = [];
        let depth = 0;
        let current = '';
        for (const ch of String(text)) {
            if (ch === '(') depth++;
            if (ch === ')') depth = Math.max(0, depth - 1);
            if (ch === ',' && depth === 0) { parts.push(current); current = ''; continue; }
            current += ch;
        }
        parts.push(current);
        return parts.map(p => p.trim()).filter(p => p && p !== '—' && p !== '-');
    }

    function featureKey(text) {
        return text.toLowerCase()
            .replace(/\(.*?\)/g, '')
            .replace(/[+−–-]?\d+d\d+/g, '')
            .replace(/\d+\/(day|—|-)/g, '')
            .replace(/[+−–-]?\d+(st|nd|rd|th)?/g, '')
            .replace(/\b(i{1,3}|iv|v|vi{0,3}|ix)\b$/g, '')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function pluralize(text) {
        if (/s$/.test(text)) return text;
        if (/y$/.test(text)) return text.replace(/y$/, 'ies');
        return `${text}s`;
    }

    function mergeResistances(list) {
        const best = new Map();
        list.forEach(item => {
            const m = String(item).match(/^([a-z]+) (\d+)$/i);
            if (!m) return;
            best.set(m[1].toLowerCase(), Math.max(best.get(m[1].toLowerCase()) || 0, parseInt(m[2], 10)));
        });
        return [...best.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([type, value]) => `${type} ${value}`);
    }

    function classKeyFromName(name) {
        const n = String(name || '').toLowerCase().trim();
        const found = classes.find(c => c.name.toLowerCase() === n);
        return found ? found.key : '';
    }

    /* ----------------------------------------------------------------------
       Rendering
       ---------------------------------------------------------------------- */
    function renderRaceSelect() {
        const select = $('cb-race');
        const groups = new Map();
        races.forEach(race => {
            if (!groups.has(race.category)) groups.set(race.category, []);
            groups.get(race.category).push(race);
        });
        select.innerHTML = [...groups.entries()].map(([category, list]) =>
            `<optgroup label="${esc(category)}">${list.sort((a, b) => a.name.localeCompare(b.name))
                .map(r => `<option value="${esc(r.key)}">${esc(r.name)}</option>`).join('')}</optgroup>`).join('');
        select.value = 'human';
    }

    function renderRaceChoice() {
        const race = raceByKey.get($('cb-race').value);
        const rules = (race && RULES.RACES[race.key]) || {};
        const wrap = $('cb-race-choice-wrap');
        const select = $('cb-race-choice');
        const previous = select.value;
        if (rules.opts) {
            $('cb-race-choice-label').textContent = 'Racial Variant';
            select.innerHTML = rules.opts.map((opt, i) => `<option value="${i}">${esc(opt.label)}</option>`).join('');
            wrap.style.display = '';
        } else if (rules.pick) {
            const from = rules.pick.from === 'any' ? STATS : rules.pick.from;
            $('cb-race-choice-label').textContent = `Racial +${rules.pick.amount} Bonus`;
            select.innerHTML = from.map(stat => `<option value="${stat}">+${rules.pick.amount} ${STAT_NAMES[stat]}</option>`).join('');
            const primary = primaryStats(state.classRows[0]?.key)[0];
            select.value = [...select.options].some(o => o.value === previous) ? previous : (from.includes(primary) ? primary : from[0]);
            wrap.style.display = '';
            return;
        } else {
            select.innerHTML = '';
            wrap.style.display = 'none';
        }
        if ([...select.options].some(o => o.value === previous)) select.value = previous;
    }

    function renderAlternates() {
        const race = raceByKey.get($('cb-race').value);
        const list = $('cb-alt-list');
        const alternates = (race && race.alternates) || [];
        $('cb-alt-wrap').style.display = alternates.length ? '' : 'none';
        list.innerHTML = alternates.map((alt, i) => `
            <label class="cb-alt-item" title="${esc(alt.text)}">
                <input type="checkbox" data-alt="${i}" ${state.alternates.has(i) ? 'checked' : ''}>
                <span><strong>${esc(alt.name)}</strong>${alt.replaces ? ` <em>replaces ${esc(alt.replaces)}</em>` : ''}
                <small>${esc(alt.text.length > 220 ? `${alt.text.slice(0, 220)}…` : alt.text)}</small></span>
            </label>`).join('');
        $('cb-alt-count').textContent = state.alternates.size ? `(${state.alternates.size} selected)` : `(${alternates.length})`;
    }

    function renderRaceCard(result) {
        const { race, rules, raceInfo } = result;
        const abil = Object.entries(raceInfo.abilities).filter(([, v]) => v).map(([k, v]) => `${fmt(v)} ${STAT_NAMES[k]}`).join(', ') || '—';
        const type = `${rules.t || 'Humanoid'}${rules.st && rules.st.length ? ` (${rules.st.join(', ')})` : ''}`;
        const facts = [
            ['Ability Modifiers', abil], ['Size / Type', `${rules.sz || 'Medium'} ${type}`], ['Speed', rules.sp || '30 ft.'],
            ['Languages', rules.lang || 'Common'],
            ['Senses', result.sense.map(s => `${s.name}${s.dist ? ` ${s.dist}` : ''}`).join(', ') || '—'],
            ['Resistances', result.resist.join(', ') || '—']
        ];
        if (result.immune.length) facts.push(['Immunities', result.immune.join(', ')]);
        if (result.srBase) facts.push(['Spell Resistance', `${result.srBase} + level = ${result.srBase + result.totalLevel}`]);
        if (result.nat) facts.push(['Natural Armor', fmt(result.nat)]);
        if (result.slas.length) facts.push(['Spell-Like Abilities', result.slas.map(s => `${s.freq}—${s.spells}`).join('; ')]);
        const traits = (race.traits || []).filter(t => !/^(Ability Score|Size|Type|Base Speed|Speed|Languages)/i.test(t.name));
        $('cb-race-card').innerHTML = `
            <dl class="cb-facts">${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
            ${traits.length ? `<ul class="cb-trait-list">${traits.map(t => `
                <li class="${raceInfo.isReplaced(t.name) ? 'cb-replaced' : ''}" title="${esc(t.text)}">
                    <strong>${esc(t.name)}</strong> ${esc(t.text.length > 180 ? `${t.text.slice(0, 180)}…` : t.text)}
                </li>`).join('')}</ul>` : ''}`;
    }

    function classOptionsHtml(selected) {
        const groups = new Map();
        classes.forEach(cls => {
            const label = CATEGORY_LABELS[cls.category] || cls.category;
            if (!groups.has(label)) groups.set(label, []);
            groups.get(label).push(cls);
        });
        return [...groups.entries()].map(([label, list]) => `<optgroup label="${esc(label)}">${list
            .map(c => `<option value="${esc(c.key)}" ${c.key === selected ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</optgroup>`).join('');
    }

    function renderClassRows() {
        $('cb-class-rows').innerHTML = state.classRows.map((row, i) => `
            <div class="cb-class-row" data-row="${i}">
                <select class="cb-class-select" aria-label="Class ${i + 1}">${classOptionsHtml(row.key)}</select>
                <input type="number" class="cb-class-level" min="1" max="20" value="${row.level}" aria-label="Class ${i + 1} level">
                <button type="button" class="cb-remove-class" ${state.classRows.length === 1 ? 'disabled' : ''} aria-label="Remove class">✕</button>
            </div>`).join('');
        renderFavoredOptions();
    }

    function renderFavoredOptions() {
        const keys = [...new Set(state.classRows.map(r => r.key))];
        const build = (select, fallback) => {
            const previous = select.options.length ? select.value : null;
            select.innerHTML = keys.map(k => `<option value="${esc(k)}">${esc(classByKey.get(k)?.name || k)}</option>`).join('') +
                '<option value="">Another class</option>';
            select.value = previous !== null && (keys.includes(previous) || previous === '') ? previous : fallback;
        };
        build($('cb-favored'), keys[0]);
        build($('cb-favored2'), keys[1] || '');
    }

    function renderAbilityTable(result) {
        const table = $('cb-ability-table');
        if (!table.dataset.built) {
            table.innerHTML = `<div class="cb-ability-head"><span></span><span>Base</span><span>Race</span><span>Level</span><span>Total</span></div>` +
                STATS.map(stat => `
                <div class="cb-ability-row" data-stat="${stat}">
                    <span class="cb-ability-name">${STAT_NAMES[stat]}</span>
                    <input type="number" min="3" max="25" value="${state.abilities[stat]}" data-ability="${stat}" aria-label="${STAT_NAMES[stat]} base score">
                    <span class="cb-ability-race"></span><span class="cb-ability-lvl"></span><span class="cb-ability-total"></span>
                </div>`).join('');
            table.dataset.built = '1';
        }
        STATS.forEach(stat => {
            const row = table.querySelector(`[data-stat="${stat}"]`);
            const racial = result.raceInfo.abilities[stat] || 0;
            const ups = resolvedLevelUps(result.totalLevel).filter(s => s === stat).length;
            row.querySelector('.cb-ability-race').textContent = racial ? fmt(racial) : '—';
            row.querySelector('.cb-ability-lvl').textContent = ups ? `+${ups}` : '—';
            row.querySelector('.cb-ability-total').textContent = `${result.scores[stat]} (${fmt(result.mods[stat])})`;
        });

        const cost = STATS.reduce((sum, stat) => {
            const value = state.abilities[stat];
            return sum + (RULES.POINT_COST[value] !== undefined ? RULES.POINT_COST[value] : NaN);
        }, 0);
        $('cb-point-buy').textContent = Number.isNaN(cost)
            ? 'Point buy: outside the 7–18 point-buy range.'
            : `Point buy cost: ${cost} (Low fantasy 10, Standard 15, High fantasy 20, Epic 25).`;

        const count = Math.floor(result.totalLevel / 4);
        const wrap = $('cb-levelups');
        const levelUps = resolvedLevelUps(result.totalLevel);
        wrap.innerHTML = count ? `<span class="cb-levelups-label">Ability increases (levels ${Array.from({ length: count }, (_, i) => (i + 1) * 4).join(', ')})</span>` +
            Array.from({ length: count }, (_, i) => `
                <select data-levelup="${i}" aria-label="Ability increase at level ${(i + 1) * 4}">
                    ${STATS.map(stat => `<option value="${stat}" ${levelUps[i] === stat ? 'selected' : ''}>Lv ${(i + 1) * 4}: +1 ${STAT_NAMES[stat]}</option>`).join('')}
                </select>`).join('') : '';
    }

    function renderSkills(result) {
        const grid = $('cb-skill-grid');
        const totals = new Map(result.skillTotals.map(s => [s.name, s]));
        grid.innerHTML = Object.keys(SKILLS).map(name => {
            const isClass = result.classSkills.has(name);
            const total = totals.get(name);
            return `<label class="cb-skill ${isClass ? 'cb-class-skill' : ''}">
                <input type="checkbox" data-skill="${esc(name)}" ${state.skills.has(name) ? 'checked' : ''}>
                <span>${esc(name)}${isClass ? ' <em>class</em>' : ''}</span>
                <b>${total ? fmt(total.total) : ''}</b>
            </label>`;
        }).join('');
        const used = result.skillPoints - Math.max(0, result.pointsLeft);
        $('cb-skill-budget').innerHTML = `Skill ranks: <strong>${used} / ${result.skillPoints}</strong> used` +
            (result.pointsLeft < 0 ? ' — not enough ranks for every ticked skill (the last ones get fewer).' : '');
    }

    function renderSummary(result) {
        const classLine = result.rows.map(r => `${classByKey.get(r.key).name} ${r.level}`).join(' / ') || '—';
        const saveLine = `Fort ${fmt(result.saves.fort)}, Ref ${fmt(result.saves.ref)}, Will ${fmt(result.saves.will)}` +
            (result.saveNotes.length ? `; ${result.saveNotes.join(', ')}` : '');
        const lines = [
            ['Character', `${result.race.name} ${classLine} (character level ${result.totalLevel})`],
            ['CR / XP', `${result.cr} / ${result.xp ? result.xp.toLocaleString('en-US') : '—'}`],
            ['Hit Points', `${result.hp} (${result.diceText}${fmtBonus(result.hp - result.hpDice)})`],
            ['BAB', `${fmt(result.bab)}`],
            ['Saves', saveLine],
            ['Melee', result.meleeParts.join(', ') || '—'],
            ['Feats', `${result.feats} general${result.bonusFeats ? ` + ${result.bonusFeats} class bonus` : ''}${result.racialFeats.length ? ` + ${result.racialFeats.join(', ')}` : ''}`],
            ['Skill Ranks', `${result.skillPoints} total`],
            ['Defensive', [...result.raceDefensive, ...result.defensive].join(', ') || '—'],
            ['Offensive', [...result.raceOffensive, ...result.offensive].join(', ') || '—'],
            ['Other Features', result.qualities.join(', ') || '—']
        ];
        if (result.drs.length) lines.push(['DR', result.drs.join(', ')]);
        if (result.totalLevel > 20) lines.push(['Note', 'Character level above 20 goes beyond the core rules (epic levels are not official in Pathfinder 1e).']);
        const spellHtml = result.casters.map(c => `
            <div class="cb-spells"><strong>${esc(c.name)} ${esc(c.label)}</strong> (CL ${ordinal(c.cl)}, ${STAT_NAMES[c.stat]} ${fmt(c.statMod)})
            <span>${c.slots.slice().reverse().map(s => `${s.level === 0 ? '0' : ordinal(s.level)}: ${s.count}${s.domain ? '+1' : ''}`).join(' · ')}</span></div>`).join('');
        const fcb = result.fcbOptions.map(opt => `<div class="cb-fcb-note"><strong>${esc(opt.class)} racial favored class option:</strong> ${esc(opt.bonus)}</div>`).join('');
        $('cb-summary').innerHTML = `<dl class="cb-facts">${lines.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>${spellHtml}${fcb}`;
    }

    const fmtBonus = n => (n ? (n > 0 ? `+${n}` : `${n}`) : '');

    function primaryStats(classKey) {
        const primary = Object.keys(PRIORITY).find(stat => PRIORITY[stat].includes(classKey)) || 'str';
        const secondary = SECONDARY[classKey] || (primary === 'str' || primary === 'dex' ? 'con' : 'dex');
        const rest = ['con', 'dex', 'str', 'wis', 'int', 'cha'].filter(s => s !== primary && s !== secondary);
        return [primary, secondary === primary ? rest.shift() : secondary, ...rest];
    }

    function applyArray(kind) {
        if (kind === 'reset') {
            STATS.forEach(stat => { state.abilities[stat] = 10; });
        } else {
            const values = RULES.ARRAYS[kind].values;
            primaryStats(state.classRows[0]?.key).forEach((stat, i) => { state.abilities[stat] = values[i]; });
        }
        const choice = $("cb-race-choice");
        const primary = primaryStats(state.classRows[0]?.key)[0];
        if (kind !== "reset" && [...choice.options].some(o => o.value === primary)) choice.value = primary;
        STATS.forEach(stat => {
            const input = document.querySelector(`[data-ability="${stat}"]`);
            if (input) input.value = state.abilities[stat];
        });
        update();
    }

    function update() {
        if (!races.length || !classes.length) return;
        state.classRows = [...document.querySelectorAll('.cb-class-row')].map(row => ({
            key: row.querySelector('.cb-class-select').value,
            level: Math.max(1, Math.min(20, parseInt(row.querySelector('.cb-class-level').value, 10) || 1))
        }));
        const result = compute();
        $('cb-favored2-wrap').style.display = result.multiFavored ? '' : 'none';
        renderRaceCard(result);
        renderAbilityTable(result);
        renderSkills(result);
        renderSummary(result);
        return result;
    }

    /* ----------------------------------------------------------------------
       Hand-off to the editor
       ---------------------------------------------------------------------- */
    function buildEditorState(result) {
        const name = $('cb-name').value.trim() || 'New Character';
        const gender = $('cb-gender').value.trim();
        const classText = result.rows.map(r => `${classByKey.get(r.key).name.toLowerCase()} ${r.level}`).join('/');
        const typeFull = [gender, result.race.name.toLowerCase(), classText].filter(Boolean).join(' ');
        const rules = result.rules;
        const unique = list => [...new Set(list.filter(Boolean))];
        const sq = unique([...result.effects.filter(e => e.sq).map(e => e.sq), ...result.qualities]);
        const defensive = unique([...result.raceDefensive, ...result.defensive]);
        const offensive = unique([...result.raceOffensive, ...result.offensive]);
        const languages = rules.lang || 'Common';
        const hdAmount = result.totalLevel;
        // The editor computes floor(sum of average dice) + Con mod x HD + extra; store the difference.
        const editorAverage = Math.floor(result.diceText.split('+').reduce((sum, part) => {
            const [count, size] = part.split('d').map(Number);
            return sum + count * (size / 2 + 0.5);
        }, 0));
        const conPart = rules.t === 'Construct' ? 0 : result.mods.con * hdAmount;
        const hpExtra = result.hp - editorAverage - conPart;
        const caster = result.casters.slice().sort((a, b) => b.level - a.level)[0];

        const basic = {
            stat_type: 'npc',
            'in-name': name,
            'in-cr': result.cr,
            'in-xp': String(result.xp || ''),
            'in-visibility': 'public',
            'in-alignment': $('cb-alignment').value,
            'in-size': result.size,
            'in-type': rules.t || 'Humanoid',
            'in-type-full': typeFull,
            'in-template-select': '',
            'in-template-applied': '',
            'in-init-extra': '0',
            'in-str': String(result.scores.str),
            'in-dex': String(result.scores.dex),
            'in-con': String(result.scores.con),
            'in-int': String(result.scores.int),
            'in-wis': String(result.scores.wis),
            'in-cha': String(result.scores.cha),
            'in-hd-amount': String(hdAmount),
            'in-hd-size': String(result.mainDie),
            'in-hd-dice': result.diceText,
            'in-hp-extra': String(hpExtra),
            'in-ac-natural': String(result.nat),
            'in-ac-dodge': String(result.dodge),
            'in-fort': fmt(result.saves.fort),
            'in-ref': fmt(result.saves.ref),
            'in-will': fmt(result.saves.will) + (result.saveNotes.length ? `; ${result.saveNotes.join(', ')}` : ''),
            'in-speed': rules.sp || '30 ft.',
            'in-space': result.sizeData.space,
            'in-reach': rules.reach || result.sizeData.reach,
            'in-bab': String(result.bab),
            'in-feats': result.racialFeats.map(f => f.replace(/\s*\(bonus\)$/i, '')).filter(f => !/^bonus feat/i.test(f)).join(', '),
            'in-languages': languages,
            'in-resist': result.resist.join(', '),
            'in-immune': result.immune.join(', '),
            'in-sr': result.srBase ? String(result.srBase + result.totalLevel) : '',
            'in-dr': result.drs.join(', '),
            'in-def-abilities': defensive.join(', '),
            'in-weaknesses': unique(result.effects.filter(e => e.weak).map(e => e.weak)).join(', '),
            'in-special-attacks': offensive.join(', '),
            'in-sq': sq.join(', '),
            'in-skills': '',
            'in-sla-cl': result.slas.length ? `CL ${ordinal(result.totalLevel)}` : '',
            'in-environment': 'any',
            'in-organization': 'solitary',
            'in-treasure': $('cb-power').value === 'heroic' ? 'PC gear' : 'NPC gear'
        };
        if (caster) {
            basic['in-spell-class'] = `${caster.name} ${caster.label}`;
            basic['in-spell-cl'] = String(caster.cl);
            basic['in-spell-stat'] = caster.stat;
        }
        return {
            basic,
            html: {},
            dynamic: {
                subtypes: rules.st || [],
                senses: result.sense.map(s => ({ name: s.name, dist: s.dist })),
                skills: result.skillTotals.map(s => ({ name: s.name, mod: s.total })),
                slas: result.slas.map(s => ({ freq: s.freq, spells: s.spells })),
                abilities: [],
                melee: result.meleeParts.length ? [{ mode: 'raw', rawText: result.meleeParts.join(', ') }] : [],
                ranged: [],
                magic_items: [],
                spells: caster ? caster.slots.map(s => ({
                    level: s.level,
                    slots: caster.spontaneous && s.level > 0 ? `${s.count}/day` : '',
                    spells: []
                })) : []
            }
        };
    }

    function createCharacter(event) {
        event.preventDefault();
        const status = $('cb-status');
        if (typeof window.resetToBlankSheet !== 'function' || typeof window.deserializeState !== 'function') {
            status.textContent = 'The editor is not ready. Refresh the page and try again.';
            return;
        }
        const result = update();
        if (!result) return;
        const hasSheet = Boolean(document.getElementById('in-name')?.value.trim());
        if (hasSheet && !confirm('Creating this character will replace the current editor sheet. Continue?')) return;

        const editorState = buildEditorState(result);
        window.resetToBlankSheet();
        window.deserializeState(editorState);
        status.textContent = `${editorState.basic['in-name']} created: ${editorState.basic['in-type-full']}.`;
        document.querySelector('.tab-btn[data-tab="tab-core"]')?.click();
        document.querySelector('.form-content')?.scrollTo({ top: 0, behavior: 'smooth' });
        const auth = window.PathMonsterDBAuth || window.PathGMAuth;
        if (auth && typeof auth.showToast === 'function') {
            auth.showToast(`${editorState.basic['in-name']} created. Pick feats, gear and spells in the editor.`, 'success');
        }
    }

    /* ----------------------------------------------------------------------
       Instant Character: name + race + class + level -> rolled character
       ---------------------------------------------------------------------- */
    const WEAPONS = {
        // [weapon, damage (Medium), critical, finesse, two-handed]
        barbarian: ['greataxe', '1d12', '×3', false, true], unchained_barbarian: ['greataxe', '1d12', '×3', false, true],
        bloodrager: ['greatsword', '2d6', '19-20', false, true], fighter: ['longsword', '1d8', '19-20', false, false],
        samurai: ['katana', '1d8', '18-20', false, false], cavalier: ['lance', '1d8', '×3', false, true],
        paladin: ['longsword', '1d8', '19-20', false, false], antipaladin: ['greatsword', '2d6', '19-20', false, true],
        ranger: ['longsword', '1d8', '19-20', false, false], slayer: ['short sword', '1d6', '19-20', true, false],
        rogue: ['short sword', '1d6', '19-20', true, false], unchained_rogue: ['rapier', '1d6', '18-20', true, false],
        ninja: ['wakizashi', '1d6', '18-20', true, false], swashbuckler: ['rapier', '1d6', '18-20', true, false],
        bard: ['rapier', '1d6', '18-20', true, false], skald: ['battleaxe', '1d8', '×3', false, false],
        cleric: ['heavy mace', '1d8', '20', false, false], warpriest: ['longsword', '1d8', '19-20', false, false],
        inquisitor: ['longspear', '1d8', '×3', false, true], druid: ['scimitar', '1d6', '18-20', false, false],
        hunter: ['spear', '1d8', '×3', false, true], shifter: ['claw', '1d6', '20', false, false],
        monk: ['unarmed strike', '1d6', '20', false, false], unchained_monk: ['unarmed strike', '1d6', '20', false, false],
        brawler: ['unarmed strike', '1d6', '20', false, false], magus: ['scimitar', '1d6', '18-20', false, false],
        gunslinger: ['dagger', '1d4', '19-20', true, false], investigator: ['sword cane', '1d6', '20', true, false],
        alchemist: ['dagger', '1d4', '19-20', false, false], vigilante: ['rapier', '1d6', '18-20', true, false],
        warrior_npc: ['longsword', '1d8', '19-20', false, false], commoner: ['club', '1d6', '20', false, false],
        expert: ['short sword', '1d6', '19-20', false, false], aristocrat: ['rapier', '1d6', '18-20', true, false],
        adept: ['quarterstaff', '1d6', '20', false, true], kineticist: ['dagger', '1d4', '19-20', false, false]
    };
    const DEFAULT_WEAPON = ['quarterstaff', '1d6', '20', false, true];
    const ALL_ALIGNMENTS = ['LG', 'NG', 'CG', 'LN', 'N', 'CN', 'LE', 'NE', 'CE'];
    const ALIGNMENT_RULES = {
        paladin: ['LG'], antipaladin: ['CE'], samurai: ['LG', 'LN', 'LE'],
        monk: ['LG', 'LN', 'LE'], unchained_monk: ['LG', 'LN', 'LE'],
        barbarian: ['NG', 'CG', 'N', 'CN', 'NE', 'CE'], unchained_barbarian: ['NG', 'CG', 'N', 'CN', 'NE', 'CE'],
        bloodrager: ['NG', 'CG', 'N', 'CN', 'NE', 'CE'], skald: ['NG', 'CG', 'N', 'CN', 'NE', 'CE'],
        druid: ['NG', 'LN', 'N', 'CN', 'NE'], hunter: ['NG', 'LN', 'N', 'CN', 'NE'], shifter: ['NG', 'LN', 'N', 'CN', 'NE'],
        cavalier: ['LG', 'NG', 'LN', 'N', 'LE'], bard: ['NG', 'CG', 'N', 'CN', 'NE', 'CE']
    };
    // Lower number = picked first for ranks when the budget is short.
    const SKILL_TASTE = { 'Perception': 0, 'Stealth': 1, 'Acrobatics': 2, 'Sense Motive': 2, 'Intimidate': 2, 'Diplomacy': 3,
        'Spellcraft': 2, 'Knowledge (arcana)': 3, 'Knowledge (religion)': 3, 'Knowledge (nature)': 3, 'Use Magic Device': 3,
        'Disable Device': 3, 'Survival': 3, 'Climb': 4, 'Swim': 5, 'Ride': 4, 'Heal': 4, 'Bluff': 4, 'Handle Animal': 5,
        'Escape Artist': 5, 'Sleight of Hand': 5, 'Fly': 5, 'Linguistics': 6, 'Craft': 8, 'Profession': 8, 'Perform': 6 };
    const NAME_PARTS = {
        start: ['Ro', 'Ka', 'Ve', 'Mor', 'Al', 'Ser', 'Tha', 'Bri', 'El', 'Dra', 'Is', 'Gor', 'Lia', 'Ash', 'Ny', 'Cor', 'Fen', 'Ul', 'Ze', 'Ma'],
        middle: ['', '', 've', 'ra', 'li', 'do', 'mi', 'ne', 'ta', 'ri', 'sa'],
        end: ['sta', 'ric', 'dan', 'wyn', 'mir', 'gar', 'lia', 'ros', 'nis', 'ven', 'thas', 'ra', 'dor', 'el', 'ka', 'rin']
    };

    const pick = list => list[Math.floor(Math.random() * list.length)];
    const rollAbility = () => {
        const dice = Array.from({ length: 4 }, () => 1 + Math.floor(Math.random() * 6)).sort((a, b) => a - b);
        return dice[1] + dice[2] + dice[3];
    };
    // 4d6 drop lowest; a set with no score above 13 or a total modifier of 0 or less is rerolled (Core Rulebook).
    function rollScores() {
        let scores;
        do {
            scores = Array.from({ length: 6 }, rollAbility).sort((a, b) => b - a);
        } while (scores[0] <= 13 || scores.reduce((sum, s) => sum + mod(s), 0) <= 0);
        return scores;
    }
    function randomName() {
        const name = pick(NAME_PARTS.start) + pick(NAME_PARTS.middle) + pick(NAME_PARTS.end);
        return name.charAt(0).toUpperCase() + name.slice(1);
    }
    const loose = text => String(text || '').toLowerCase().replace(/[_\-]+/g, ' ').replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();

    // "Rovesta human fighter 10", "10. level elf wizard Mira", "half-orc barbarian lvl 5 Grom"
    function parseInstantLine(line) {
        let text = ` ${loose(line).replace(/[,;.]/g, ' ')} `;
        const out = { name: '', race: '', cls: '', level: 0 };
        const lvl = text.match(/\b(?:level|lvl|lv|seviye)\s*(\d{1,2})\b|\b(\d{1,2})(?:st|nd|rd|th)?\s*(?:level|lvl|lv|seviye)?\b/);
        if (lvl) {
            out.level = Math.max(1, Math.min(20, parseInt(lvl[1] || lvl[2], 10)));
            text = text.replace(lvl[0], ' ');
        }
        const findIn = (list, extra) => {
            const candidates = list.map(item => ({ key: item.key, words: [loose(item.name), loose(item.key), ...(extra[item.key] || [])] }));
            let best = null;
            candidates.forEach(c => c.words.forEach(w => {
                if (w && text.includes(` ${w} `) && (!best || w.length > best.word.length)) best = { key: c.key, word: w };
            }));
            if (best) text = text.replace(` ${best.word} `, ' ');
            return best ? best.key : '';
        };
        out.cls = findIn(classes, { warrior_npc: ['warrior'], unchained_rogue: ['urogue'], unchained_monk: ['umonk'] });
        out.race = findIn(races, { half_elf: ['halfelf'], half_orc: ['halforc'], 'drow_(common)': ['drow', 'dark elf'] });
        const rest = text.replace(/\b(?:a|an|the|level|lvl|class|race|named|called)\b/g, ' ').replace(/\s+/g, ' ').trim();
        out.name = rest ? rest.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ') : '';
        return out;
    }

    function syncInstantFromLine() {
        const parsed = parseInstantLine($('cb-instant-line').value);
        if (parsed.name) $('cb-instant-name').value = parsed.name;
        if (parsed.race) $('cb-instant-race').value = parsed.race;
        if (parsed.cls) $('cb-instant-class').value = parsed.cls;
        if (parsed.level) $('cb-instant-level').value = parsed.level;
        return parsed;
    }

    function renderInstantSelects() {
        const raceSelect = $('cb-instant-race');
        raceSelect.innerHTML = '<option value="">Random race</option>' + $('cb-race').innerHTML;
        raceSelect.value = 'human';
        $('cb-instant-class').innerHTML = '<option value="">Random class</option>' + classOptionsHtml('fighter');
        $('cb-instant-class').value = 'fighter';
    }

    // Fill the whole builder for name / race / class / level with rolled scores, then optionally open the editor.
    function instantCharacter(openEditor) {
        if (!races.length || !classes.length) return;
        if ($('cb-instant-line').value.trim()) syncInstantFromLine();
        const raceKey = $('cb-instant-race').value || pick(races.filter(r => r.category === races[0].category)).key;
        const classKey = $('cb-instant-class').value || pick(classes.filter(c => c.category === 'core')).key;
        const level = Math.max(1, Math.min(20, parseInt($('cb-instant-level').value, 10) || 1));
        const name = $('cb-instant-name').value.trim() || randomName();

        $('cb-name').value = name;
        $('cb-gender').value = pick(['Male', 'Female']);
        $('cb-alignment').value = pick(ALIGNMENT_RULES[classKey] || ALL_ALIGNMENTS);
        $('cb-race').value = raceKey;
        state.alternates.clear();
        renderRaceChoice();
        renderAlternates();
        state.classRows = [{ key: classKey, level }];
        state.levelUps = [];
        renderClassRows();

        const rolled = rollScores();
        primaryStats(classKey).forEach((stat, i) => { state.abilities[stat] = rolled[i]; });
        STATS.forEach(stat => {
            const input = document.querySelector(`[data-ability="${stat}"]`);
            if (input) input.value = state.abilities[stat];
        });
        const choice = $('cb-race-choice');
        const primary = primaryStats(classKey)[0];
        if ([...choice.options].some(o => o.value === primary)) choice.value = primary;

        const [weapon, dmg, crit, finesse, twoHand] = WEAPONS[classKey] || DEFAULT_WEAPON;
        $('cb-weapon').value = weapon;
        $('cb-weapon-dmg').value = dmg;
        $('cb-weapon-crit').value = crit;
        $('cb-weapon-finesse').checked = finesse;
        $('cb-weapon-twohand').checked = twoHand;

        // Skills: as many class skills as the ranks allow, maxed, best first.
        state.skills.clear();
        let result = compute();
        const slots = Math.floor(result.skillPoints / result.totalLevel);
        const ranked = [...result.classSkills].filter(s => SKILLS[s])
            .map(s => ({ s, score: (SKILL_TASTE[s] ?? 5) - result.mods[SKILLS[s]] + Math.random() }))
            .sort((a, b) => a.score - b.score);
        ranked.slice(0, slots).forEach(({ s }) => state.skills.add(s));

        result = update();
        const scores = STATS.map(s => `${STAT_NAMES[s]} ${result.scores[s]}`).join(', ');
        const label = `${name}: ${result.race.name} ${classByKey.get(classKey).name} ${level} (${scores})`;
        if (openEditor) {
            createCharacter({ preventDefault() {} });
            $('cb-instant-status').textContent = `${label}.`;
        } else {
            $('cb-instant-status').textContent = `${label}. Adjust anything below, then press Create Character.`;
        }
    }

    /* ----------------------------------------------------------------------
       Wiring
       ---------------------------------------------------------------------- */
    function setMode(mode) {
        document.querySelectorAll('[data-qb-mode]').forEach(btn => {
            const active = btn.dataset.qbMode === mode;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-selected', active ? 'true' : 'false');
        });
        const creature = $('quick-creature-form');
        const character = $('quick-character-form');
        if (creature) creature.style.display = mode === 'creature' ? '' : 'none';
        if (character) character.style.display = mode === 'character' ? '' : 'none';
        try { localStorage.setItem('pmdb_quick_build_mode', mode); } catch (e) { /* private mode */ }
    }

    function wire() {
        const form = $('quick-character-form');
        form.addEventListener('submit', createCharacter);
        form.addEventListener('input', event => {
            const target = event.target;
            if (target.dataset.ability) {
                state.abilities[target.dataset.ability] = parseInt(target.value, 10) || 10;
            }
            if (target.classList.contains('cb-class-level') || target.dataset.ability || target.id === 'cb-weapon' ||
                target.id === 'cb-weapon-dmg' || target.id === 'cb-weapon-crit' || target.id === 'cb-name') {
                update();
            }
        });
        form.addEventListener('change', event => {
            const target = event.target;
            if (target.id === 'cb-race') {
                state.alternates.clear();
                renderRaceChoice();
                renderAlternates();
            } else if (target.dataset.alt !== undefined) {
                const i = parseInt(target.dataset.alt, 10);
                if (target.checked) state.alternates.add(i); else state.alternates.delete(i);
                $('cb-alt-count').textContent = `(${state.alternates.size} selected)`;
            } else if (target.dataset.skill) {
                if (target.checked) state.skills.add(target.dataset.skill); else state.skills.delete(target.dataset.skill);
            } else if (target.dataset.levelup !== undefined) {
                state.levelUps[parseInt(target.dataset.levelup, 10)] = target.value;
            } else if (target.classList.contains('cb-class-select')) {
                update();
                renderFavoredOptions();
            }
            update();
        });
        $('cb-add-class').addEventListener('click', () => {
            update();
            const used = new Set(state.classRows.map(r => r.key));
            const next = classes.find(c => !used.has(c.key) && c.category !== 'npc');
            state.classRows.push({ key: next ? next.key : 'fighter', level: 1 });
            renderClassRows();
            update();
        });
        $('cb-class-rows').addEventListener('click', event => {
            const button = event.target.closest('.cb-remove-class');
            if (!button) return;
            update();
            const index = parseInt(button.closest('.cb-class-row').dataset.row, 10);
            state.classRows.splice(index, 1);
            renderClassRows();
            update();
        });
        document.querySelectorAll('[data-cb-array]').forEach(btn => btn.addEventListener('click', () => applyArray(btn.dataset.cbArray)));
        document.querySelectorAll('[data-qb-mode]').forEach(btn => btn.addEventListener('click', () => setMode(btn.dataset.qbMode)));

        $('cb-instant-create').addEventListener('click', () => instantCharacter(true));
        $('cb-instant-fill').addEventListener('click', () => instantCharacter(false));
        $('cb-instant-line').addEventListener('input', () => { if (races.length) syncInstantFromLine(); });
        $('cb-instant-line').addEventListener('keydown', event => {
            if (event.key !== 'Enter') return;
            event.preventDefault();          // Enter rolls the character instead of submitting the long form
            instantCharacter(true);
        });
        ['cb-instant-name', 'cb-instant-level'].forEach(id => $(id).addEventListener('keydown', event => {
            if (event.key === 'Enter') { event.preventDefault(); instantCharacter(true); }
        }));
    }

    function init() {
        if (!$('quick-character-form') || !RULES) return;
        wire();
        let savedMode = 'creature';
        try { savedMode = localStorage.getItem('pmdb_quick_build_mode') || 'creature'; } catch (e) { /* private mode */ }
        setMode(savedMode === 'character' ? 'character' : 'creature');

        Promise.all([
            fetch('/data/pf_races.json', { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }),
            fetch('/data/pf_classes.json', { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
        ]).then(([raceData, classData]) => {
            races = raceData;
            classes = classData;
            races.forEach(r => raceByKey.set(r.key, r));
            classes.forEach(c => classByKey.set(c.key, c));
            $('cb-loading').remove();
            renderRaceSelect();
            renderRaceChoice();
            renderAlternates();
            renderClassRows();
            renderInstantSelects();
            update();
        }).catch(err => {
            console.warn('[PMDB] Character builder data failed to load', err);
            $('cb-loading').textContent = 'Could not load race and class data (data/pf_races.json, data/pf_classes.json).';
        });
    }

    window.PMDBCharacterBuilder = {
        compute: () => (races.length ? compute() : null), buildEditorState,
        parseInstantLine, rollScores, instantCharacter
    };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
