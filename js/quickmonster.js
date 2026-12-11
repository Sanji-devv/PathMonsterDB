/* =============================================================================
   PathMonsterDB — Instant Creature  (js/quickmonster.js)
   -----------------------------------------------------------------------------
   Quick Build > Creature: type a name, a special creature kind and a CR
   ("Plague Rat Swarm 3", "fire elemental cr 5", "Bone Ghost 6") and get a
   finished statblock in the editor. Kinds: swarm, troop, incorporeal spirit,
   ooze, elemental, golem / construct, plant creature. The Kind select also
   carries the variant ("swarm:animal", "elemental:fire"); plain = auto from name.

   Numbers aim at the Pathfinder 1e "Monster Statistics by CR" targets
   (Bestiary, Monster Creation): Hit Dice are picked so hit points land near
   the target, natural armor / armor / deflection fill AC up to the target, and
   attack damage aims at the high average damage for the CR. The editor then
   recalculates everything from these inputs as usual.

   API: window.PMDBQuickMonster = { kinds, parseLine, build, create }
   ============================================================================= */
(function () {
    'use strict';

    const $ = id => document.getElementById(id);

    // CR -> [hp, ac, highAttack, avgDamageHigh, primaryDc, goodSave, poorSave]
    const CR_TABLE = {
        '1/2': [10, 11, 1, 4, 11, 3, 0], 1: [15, 12, 2, 7, 12, 4, 1], 2: [20, 14, 4, 10, 13, 5, 1],
        3: [30, 15, 6, 13, 14, 6, 2], 4: [40, 17, 8, 16, 15, 7, 3], 5: [55, 18, 10, 20, 15, 8, 4],
        6: [70, 19, 12, 25, 16, 9, 5], 7: [85, 20, 13, 30, 17, 10, 6], 8: [100, 21, 15, 35, 17, 11, 7],
        9: [115, 23, 17, 40, 18, 12, 8], 10: [130, 24, 18, 45, 18, 13, 9], 11: [145, 25, 19, 50, 19, 14, 10],
        12: [160, 27, 21, 55, 20, 15, 11], 13: [180, 28, 22, 60, 20, 16, 12], 14: [200, 29, 23, 65, 21, 17, 12],
        15: [220, 30, 24, 70, 22, 18, 13], 16: [240, 31, 26, 80, 22, 19, 14], 17: [270, 32, 27, 90, 23, 20, 15],
        18: [300, 33, 28, 100, 23, 20, 16], 19: [330, 34, 29, 110, 24, 21, 16], 20: [370, 36, 30, 120, 25, 22, 17]
    };
    const XP = {
        '1/2': '200', 1: '400', 2: '600', 3: '800', 4: '1,200', 5: '1,600', 6: '2,400', 7: '3,200', 8: '4,800',
        9: '6,400', 10: '9,600', 11: '12,800', 12: '19,200', 13: '25,600', 14: '38,400', 15: '51,200',
        16: '76,800', 17: '102,400', 18: '153,600', 19: '204,800', 20: '307,200'
    };
    const SIZE_MOD = { Fine: 8, Diminutive: 4, Tiny: 2, Small: 1, Medium: 0, Large: -1, Huge: -2, Gargantuan: -4, Colossal: -8 };
    const SIZE_SPACE = {
        Fine: ['1/2 ft.', '0 ft.'], Diminutive: ['1 ft.', '0 ft.'], Tiny: ['2-1/2 ft.', '0 ft.'], Small: ['5 ft.', '5 ft.'],
        Medium: ['5 ft.', '5 ft.'], Large: ['10 ft.', '10 ft.'], Huge: ['15 ft.', '15 ft.'],
        Gargantuan: ['20 ft.', '20 ft.'], Colossal: ['30 ft.', '30 ft.']
    };
    const CONSTRUCT_HP = { Small: 10, Medium: 20, Large: 30, Huge: 40, Gargantuan: 60, Colossal: 80 };
    const TYPE_RULES = {
        Vermin: { die: 8, bab: 0.75, good: ['fort'] }, Animal: { die: 8, bab: 0.75, good: ['fort', 'ref'] },
        Humanoid: { die: 8, bab: 0.75, good: ['fort'] }, Undead: { die: 8, bab: 0.75, good: ['will'] },
        Ooze: { die: 8, bab: 0.75, good: [] }, Outsider: { die: 10, bab: 1, good: [] },
        Construct: { die: 10, bab: 1, good: [] }, Plant: { die: 8, bab: 0.75, good: ['fort'] }
    };
    const DICE = ['1d3', '1d4', '1d6', '1d8', '1d10', '2d6', '2d8', '3d6', '2d10', '3d8', '4d6', '4d8', '5d8', '6d6', '6d8', '8d6', '8d8', '10d8', '12d8'];
    const avgOf = dice => { const [n, d] = dice.split('d').map(Number); return n * (d + 1) / 2; };
    const mod = score => (score === '-' || score === null || score === undefined) ? 0 : Math.floor((score - 10) / 2);
    const sign = n => (n >= 0 ? `+${n}` : String(n));
    const cap = s => s.replace(/\b[a-z]/g, c => c.toUpperCase());
    const has = (text, words) => words.some(w => new RegExp(`\\b${w}`, 'i').test(text));

    const SWARM_FLYERS = ['bat', 'bird', 'crow', 'raven', 'wasp', 'bee', 'hornet', 'locust', 'mosquito', 'gnat', 'fly', 'flies', 'moth', 'stirge'];
    const SWARM_ANIMALS = ['rat', 'bat', 'bird', 'crow', 'raven', 'snake', 'frog', 'toad', 'piranha', 'fish', 'mouse', 'mice', 'squirrel'];
    const TROOP_RACES = {
        human: ['human'], orc: ['orc'], goblin: ['goblinoid'], hobgoblin: ['goblinoid'], elf: ['elf'], dwarf: ['dwarf'],
        gnoll: ['gnoll'], kobold: ['reptilian'], halfling: ['halfling'], gnome: ['gnome']
    };
    const ELEMENTS = {
        air: { abil: [12, 17, 12, 4, 11, 11], speed: 'fly 100 ft. (perfect)', lang: 'Auran', save: 'ref', finesse: true,
            sa: ['whirlwind (DC {dc})'], sq: ['air mastery'], immune: [], weak: [] },
        earth: { abil: [16, 8, 17, 4, 11, 11], speed: '20 ft., burrow 20 ft., earth glide', lang: 'Terran', save: 'fort',
            sa: ['earth mastery'], sq: [], immune: [], weak: [] },
        fire: { abil: [12, 13, 12, 4, 11, 11], speed: '50 ft.', lang: 'Ignan', save: 'ref', finesse: true,
            sa: ['burn ({burn}, DC {dc})'], sq: [], immune: ['fire'], weak: ['vulnerability to cold'], extra: 'plus burn' },
        water: { abil: [14, 10, 13, 4, 11, 11], speed: '20 ft., swim 90 ft.', lang: 'Aquan', save: 'fort',
            sa: ['drench', 'vortex (DC {dc})'], sq: ['water mastery'], immune: [], weak: [] }
    };

    const TRAITS = {
        swarm: 'A swarm is a single creature made of many tiny ones. It has no clear front or back, cannot be flanked, tripped, grappled or bull rushed, and is not affected by spells that target a specific number of creatures (except mind-affecting effects on intelligent swarms). It takes half again as much damage (+50%) from spells and effects that affect an area. A swarm reduced to 0 hit points breaks up. Swarms of Diminutive or Fine creatures are immune to weapon damage; Tiny swarms take half damage from slashing and piercing weapons.',
        distraction: 'A creature that takes damage from the swarm is nauseated for 1 round (Fortitude negates). Spellcasting or concentrating on spells within the area of a swarm requires a concentration check (DC 20 + spell level).',
        troop: 'A troop is a group of Medium or smaller creatures that fights as one in a 20-foot square. It is not subject to critical hits, flanking or precision damage, cannot be tripped, grappled or bull rushed, and is immune to effects that target a specific number of creatures (except mind-affecting effects). It takes half again as much damage (+50%) from area effects. A troop reduced to 0 hit points breaks up and is destroyed as a fighting unit. It deals its troop damage automatically to every creature in its space at the end of its turn.',
        incorporeal: 'An incorporeal creature has no physical body. It can move through solid objects, is immune to nonmagical attacks, takes half damage from corporeal magical sources (except force effects and ghost touch weapons), and its touch attacks ignore armor and natural armor. It has no Strength score and uses Dexterity for melee attacks.',
        ooze: 'Oozes are blind and mindless. They are immune to gaze attacks, visual effects, illusions, mind-affecting effects, poison, sleep, paralysis, polymorph and stunning, and are not subject to critical hits or flanking.',
        golem: 'A golem is immune to any spell or spell-like ability that allows spell resistance. Certain spells and effects can still affect it, depending on what it is made of.',
        plant: 'Plants are immune to mind-affecting effects, paralysis, poison, polymorph, sleep and stunning, and are not subject to critical hits.'
    };

    const KINDS = {
        swarm: {
            label: 'Swarm', words: ['swarm', 'horde', 'cloud', 'plague'], variants: ['vermin', 'animal'],
            make(ctx) {
                const animal = ctx.variant === 'animal' || (!ctx.variant && has(ctx.name, SWARM_ANIMALS));
                const flyer = has(ctx.name, SWARM_FLYERS);
                return {
                    type: animal ? 'Animal' : 'Vermin', subtypes: ['swarm'], size: animal ? 'Tiny' : 'Diminutive',
                    abil: animal ? [3, 15, 12, 2, 13, 2] : [1, 14, 10, '-', 10, 2], dexAttack: true,
                    speed: flyer ? '5 ft., fly 40 ft. (good)' : (animal ? '15 ft., climb 15 ft., swim 15 ft.' : '30 ft., climb 30 ft.'),
                    space: '10 ft.', reach: '0 ft.',
                    senses: animal ? [['low-light vision', ''], ['scent', '']] : [['darkvision', '60 ft.']],
                    immune: animal ? [] : ['weapon damage', 'mind-affecting effects'],
                    sa: ['distraction (DC {dcCon})'],
                    attack: c => `swarm (${['1d6', '2d6', '3d6', '4d6', '5d6'][Math.min(4, Math.floor((c.hd - 1) / 5))]} plus distraction)`,
                    acAdjust: -2, alignment: 'N', languages: '',
                    org: 'solitary, pair, or plague (3-6 swarms)',
                    traits: [['Swarm Traits', TRAITS.swarm], ['Distraction (Ex)', TRAITS.distraction]]
                };
            }
        },
        troop: {
            label: 'Troop', words: ['troop', 'squad', 'company', 'regiment', 'warband', 'mob', 'militia', 'patrol'],
            variants: Object.keys(TROOP_RACES),
            make(ctx) {
                const race = ctx.variant || Object.keys(TROOP_RACES).find(r => has(ctx.name, [r])) || 'human';
                return {
                    type: 'Humanoid', subtypes: [...TROOP_RACES[race], 'troop'], size: 'Medium',
                    abil: [15, 12, 14, 10, 10, 8], speed: '30 ft.', space: '20 ft.', reach: '5 ft.',
                    senses: race === 'human' || race === 'halfling' ? [] : [['darkvision', '60 ft.']],
                    armor: true, defensive: ['troop traits'],
                    attack: c => `troop (${c.dice}${c.strDmg ? sign(c.strDmg) : ''})`, autoHit: true,
                    alignment: race === 'orc' || race === 'gnoll' ? 'CE' : (race === 'goblin' ? 'NE' : (race === 'hobgoblin' || race === 'kobold' ? 'LE' : 'N')),
                    languages: race === 'human' ? 'Common' : `Common, ${cap(race === 'hobgoblin' ? 'goblin' : race)}`,
                    org: 'solitary, pair, or company (3-5 troops)',
                    traits: [['Troop Traits', TRAITS.troop]]
                };
            }
        },
        incorporeal: {
            label: 'Incorporeal Spirit', words: ['ghost', 'spirit', 'shade', 'wraith', 'specter', 'spectre', 'phantom', 'haunt', 'poltergeist', 'shadow', 'wisp', 'apparition'],
            tags: ['incorporeal'],
            make() {
                return {
                    type: 'Undead', subtypes: ['incorporeal'], size: 'Medium', abil: ['-', 14, '-', 10, 12, 15],
                    dexAttack: true, deflection: true, noNatural: true, speed: 'fly 30 ft. (perfect)',
                    senses: [['darkvision', '60 ft.']], defensive: ['channel resistance +2', 'incorporeal'],
                    attack: c => `incorporeal touch ${sign(c.atk)} (${c.dice} negative energy)`, noStrDamage: true,
                    alignment: 'CE', languages: 'Common', org: 'solitary',
                    weak: c => (c.crNum >= 5 ? ['sunlight powerlessness'] : []),
                    traits: [['Incorporeal', TRAITS.incorporeal]]
                };
            }
        },
        ooze: {
            label: 'Ooze', words: ['ooze', 'slime', 'jelly', 'pudding', 'mold', 'blob', 'cube', 'sludge'],
            make(ctx) {
                const acid = Math.max(1, Math.round(ctx.crNum / 2));
                return {
                    type: 'Ooze', subtypes: [], size: 'Large', abil: [16, 1, 18, '-', 1, 1],
                    speed: '20 ft., climb 20 ft.', senses: [['blindsight', '60 ft.']],
                    immune: ['acid', 'ooze traits'], sa: ctx.crNum >= 3 ? ['grab', 'constrict ({slam})'] : [],
                    attack: c => `slam ${sign(c.atk)} (${c.dice}${sign(c.strDmg)} plus ${acid}d6 acid${ctx.crNum >= 3 ? ' and grab' : ''})`,
                    acidAvg: acid * 3.5, acAdjust: -6, alignment: 'N', languages: '', org: 'solitary',
                    sq: ['blind', 'mindless'], traits: [['Ooze Traits', TRAITS.ooze]]
                };
            }
        },
        elemental: {
            label: 'Elemental', words: ['elemental'], variants: Object.keys(ELEMENTS),
            make(ctx) {
                const el = ctx.variant || Object.keys(ELEMENTS).find(e => has(ctx.name, [e])) || 'fire';
                const E = ELEMENTS[el];
                const size = ctx.crNum < 2 ? 'Small' : ctx.crNum < 4 ? 'Medium' : ctx.crNum < 6 ? 'Large' : 'Huge';
                const burn = ctx.crNum < 2 ? '1d4' : ctx.crNum < 4 ? '1d6' : ctx.crNum < 6 ? '1d8' : '2d6';
                return {
                    element: el, type: 'Outsider', subtypes: ['elemental', el, 'extraplanar'], size, abil: E.abil.slice(),
                    dexAttack: !!E.finesse, speed: E.speed, senses: [['darkvision', '60 ft.']],
                    immune: ['elemental traits', ...E.immune], weak: () => E.weak.slice(),
                    dr: ctx.crNum >= 9 ? '10/—' : ctx.crNum >= 5 ? '5/—' : '',
                    sa: E.sa.map(s => s.replace('{burn}', burn)), sq: E.sq.slice(), good: [E.save],
                    attacks: size === 'Small' || size === 'Medium' ? 1 : 2,
                    attack: c => `${c.count > 1 ? c.count + ' ' : ''}slam${c.count > 1 ? 's' : ''} ${sign(c.atk)} (${c.dice}${sign(c.strDmg)}${E.extra ? ' ' + E.extra : ''})`,
                    alignment: 'N', languages: E.lang, org: 'solitary, pair, or gang (3-8)'
                };
            }
        },
        golem: {
            label: 'Golem / Construct', words: ['golem', 'construct', 'automaton', 'clockwork', 'animated', 'colossus', 'sentinel', 'guardian'],
            make(ctx) {
                const golem = has(ctx.name, ['golem']) || !has(ctx.name, ['clockwork', 'automaton', 'animated', 'construct']);
                const size = ctx.crNum >= 12 ? 'Huge' : ctx.crNum >= 3 ? 'Large' : 'Medium';
                const dr = ctx.crNum >= 15 ? '15/adamantine' : ctx.crNum >= 10 ? '10/adamantine' : ctx.crNum >= 5 ? '5/adamantine' : '';
                return {
                    type: 'Construct', subtypes: [], size, abil: [20, 9, '-', '-', 11, 1], speed: '30 ft.',
                    senses: [['darkvision', '60 ft.'], ['low-light vision', '']], dr,
                    immune: golem ? ['magic'] : [], sa: ctx.crNum >= 8 ? ['powerful blows (slam)'] : [], attacks: 2,
                    attack: c => `2 slams ${sign(c.atk)} (${c.dice}${sign(c.strDmg)})`, alignment: 'N', languages: '',
                    org: 'solitary or gang (2-4)',
                    traits: golem ? [['Immunity to Magic (Ex)', TRAITS.golem]] : []
                };
            }
        },
        plant: {
            label: 'Plant Creature', words: ['plant', 'treant', 'vine', 'shambler', 'fungus', 'fungal', 'mushroom', 'tree', 'thorn', 'briar', 'creeper', 'bloom', 'flytrap', 'mandragora'],
            make(ctx) {
                const fungus = has(ctx.name, ['fungus', 'fungal', 'mushroom', 'mold']);
                const size = ctx.crNum >= 8 ? 'Huge' : 'Large';
                return {
                    type: 'Plant', subtypes: [], size, abil: [19, 10, 17, fungus ? '-' : 5, 10, 9],
                    speed: '20 ft.', senses: [['low-light vision', ''], ['tremorsense', '30 ft.']],
                    immune: ['plant traits'], weak: () => (has(ctx.name, ['tree', 'treant', 'thorn', 'briar', 'vine']) ? ['vulnerability to fire'] : []),
                    sa: ctx.crNum >= 3 ? ['grab', 'constrict ({slam})'] : [], attacks: 2,
                    attack: c => `2 slams ${sign(c.atk)} (${c.dice}${sign(c.strDmg)}${ctx.crNum >= 3 ? ' plus grab' : ''})`,
                    alignment: 'N', languages: fungus ? '' : 'Sylvan (cannot speak)', org: 'solitary, pair, or grove (3-6)',
                    traits: [['Plant Traits', TRAITS.plant]]
                };
            }
        }
    };

    // ---------------------------------------------------------------------
    // Parsing "Plague Rat Swarm 3", "fire elemental cr 5", "Bone Ghost seviye 6"
    // ---------------------------------------------------------------------
    function normCr(value) {
        const v = String(value || '').trim();
        if (/^(1\/2|0\.5|½)$/.test(v)) return '1/2';
        if (/^1\/[3-8]$/.test(v)) return '1/2';
        const n = parseInt(v, 10);
        return Number.isFinite(n) && n > 0 ? String(Math.min(20, n)) : '';
    }

    function parseLine(line) {
        let text = ` ${String(line || '').replace(/[,;]/g, ' ').replace(/\s+/g, ' ')} `;
        const out = { name: '', kind: '', variant: '', cr: '' };
        const crMatch = text.match(/\b(?:cr|level|lvl|lv|seviye)\s*(1\/\d|\d{1,2})(?![\d\/])/i) || text.match(/\s(1\/\d|\d{1,2})\s*$/);
        if (crMatch) {
            out.cr = normCr(crMatch[1]);
            text = text.replace(crMatch[0], ' ');
        }
        // the kind word stays in the name ("Rat Swarm"), a pure tag word ("incorporeal") is dropped
        let best = null;
        Object.entries(KINDS).forEach(([key, k]) => {
            [...k.words, ...(k.tags || [])].forEach(w => {
                const m = text.match(new RegExp(`\\b${w}\\w*\\b`, 'i'));
                if (m && (!best || m.index < best.index)) best = { key, tag: (k.tags || []).includes(w), word: m[0], index: m.index };
            });
        });
        if (best) {
            out.kind = best.key;
            if (best.tag) text = text.replace(best.word, ' ');
        }
        const kind = KINDS[out.kind];
        if (kind && kind.variants) out.variant = kind.variants.find(v => new RegExp(`\\b${v}\\b`, 'i').test(text)) || '';
        out.name = cap(text.replace(/\s+/g, ' ').trim());
        return out;
    }

    // ---------------------------------------------------------------------
    // Build an editor state for a kind at a CR
    // ---------------------------------------------------------------------
    function bestDice(target) {
        let best = DICE[0];
        DICE.forEach(d => { if (Math.abs(avgOf(d) - target) < Math.abs(avgOf(best) - target)) best = d; });
        return best;
    }

    function build(spec) {
        const kindKey = KINDS[spec.kind] ? spec.kind : 'swarm';
        const cr = normCr(spec.cr) || '1';
        const crNum = cr === '1/2' ? 0.5 : parseInt(cr, 10);
        const [hpT, acT, atkT, dmgT, dcT] = CR_TABLE[cr];
        const name = (spec.name || '').trim() || `${KINDS[kindKey].label} (CR ${cr})`;
        const K = KINDS[kindKey].make({ name, crNum, variant: spec.variant || '' });
        const rules = TYPE_RULES[K.type];

        // Ability scores grow with CR: the fighting stat and Con/Cha
        const [s, d, c, i, w, ch] = K.abil;
        const step = 2 * Math.floor(crNum / 3);
        const abil = {
            str: s === '-' ? '-' : (kindKey === 'swarm' ? s : s + step),
            dex: d === '-' ? '-' : d + (K.dexAttack ? step : 0),
            con: c === '-' ? '-' : c + step,
            int: i, wis: w,
            cha: ch === '-' ? '-' : ch + (K.type === 'Undead' ? step : 0)
        };
        const m = { str: mod(abil.str), dex: mod(abil.dex), con: mod(abil.con), wis: mod(abil.wis), cha: mod(abil.cha) };

        // Hit Dice: closest average hit points to the CR target
        const hpMod = K.type === 'Undead' ? m.cha : (K.type === 'Construct' ? 0 : m.con);
        const flat = K.type === 'Construct' ? (CONSTRUCT_HP[K.size] || 0) : 0;
        const hpFor = hd => Math.max(1, Math.floor(hd * (rules.die + 1) / 2) + hd * hpMod + flat);
        let hd = 1;
        for (let h = 1; h <= 40; h++) if (Math.abs(hpFor(h) - hpT) < Math.abs(hpFor(hd) - hpT)) hd = h;
        // Fast-BAB kinds with low hit points per die (constructs) would overshoot the attack target:
        // fewer Hit Dice, and the missing hit points become bonus hit points.
        const atkStat0 = K.dexAttack ? m.dex : m.str;
        const autoHit = kindKey === 'swarm' || kindKey === 'troop';
        while (!autoHit && hd > 1 && Math.floor(hd * rules.bab) + atkStat0 + SIZE_MOD[K.size] > atkT + 2) hd--;
        const hpExtra = Math.max(0, hpT - hpFor(hd));

        // Armor Class: deflection (incorporeal), armor (troops) or natural armor fills up to the target
        const sizeMod = SIZE_MOD[K.size];
        const target = acT + (K.acAdjust || 0);
        const deflection = K.deflection ? Math.max(1, m.cha) : 0;
        let rest = Math.max(0, target - 10 - m.dex - sizeMod - deflection);
        let armorBonus = 0, armorName = '';
        if (K.armor) {
            const armors = [[2, 'Leather'], [4, 'Chain Shirt'], [6, 'Breastplate'], [7, 'Banded Mail'], [8, 'Half-Plate'], [9, 'Full Plate']];
            const pick = armors.filter(a => a[0] <= rest).pop() || armors[0];
            armorBonus = pick[0]; armorName = pick[1];
            const enh = Math.min(5, Math.max(0, rest - pick[0]));
            if (enh && pick[0] === 9) { armorBonus += enh; armorName = `+${enh} Full Plate`; }
            rest = 0;
        }
        const natural = K.noNatural ? 0 : rest;

        // Attacks: aim at the CR's average damage
        const bab = Math.floor(hd * rules.bab);
        const count = K.attacks || 1;
        const strDmg = K.noStrDamage || abil.str === '-' ? 0 : (count === 1 && kindKey !== 'swarm' ? Math.floor(m.str * 1.5) : m.str);
        const atkStat = K.dexAttack ? m.dex : m.str;
        const atk = bab + atkStat + sizeMod;
        const perAttack = Math.max(2, dmgT / count - (kindKey === 'swarm' ? 0 : strDmg) - (K.acidAvg || 0));
        const dice = bestDice(perAttack);
        const attackText = K.attack({ hd, atk, dice, strDmg: kindKey === 'swarm' ? 0 : strDmg, count, crNum });

        // Saves
        const good = K.good || rules.good;
        const base = save => (good.includes(save) ? 2 + Math.floor(hd / 2) : Math.floor(hd / 3));
        const fortStat = K.type === 'Undead' ? m.cha : (abil.con === '-' ? 0 : m.con);
        const saves = { fort: base('fort') + fortStat, ref: base('ref') + m.dex, will: base('will') + m.wis };

        const dc = 10 + Math.floor(hd / 2) + (K.type === 'Undead' ? m.cha : m.con);
        const fill = t => t.replace('{dc}', dc).replace('{dcCon}', 10 + Math.floor(hd / 2) + m.con)
            .replace('{slam}', `${dice}${sign(strDmg)}`);
        const [space, reach] = SIZE_SPACE[K.size];
        const weak = K.weak ? K.weak({ crNum }) : [];
        const sr = '';

        const basic = {
            stat_type: 'monster',
            'in-name': name, 'in-cr': cr, 'in-xp': XP[cr], 'in-visibility': 'public',
            'in-alignment': K.alignment, 'in-size': K.size, 'in-type': K.type,
            'in-template-select': '', 'in-template-applied': '', 'in-init-extra': '0',
            'in-str': String(abil.str), 'in-dex': String(abil.dex), 'in-con': String(abil.con),
            'in-int': String(abil.int), 'in-wis': String(abil.wis), 'in-cha': String(abil.cha),
            'in-hd-amount': String(hd), 'in-hd-size': String(rules.die), 'in-hp-extra': String(hpExtra > 5 ? hpExtra : 0),
            'in-ac-natural': String(natural), 'in-ac-deflection': String(deflection),
            'in-ac-armor': String(armorBonus), 'in-armor-name': armorName,
            'in-fort': sign(saves.fort), 'in-ref': sign(saves.ref), 'in-will': sign(saves.will),
            'in-def-abilities': (K.defensive || []).join(', '), 'in-dr': K.dr || '', 'in-sr': sr,
            'in-immune': (K.immune || []).join(', '), 'in-resist': '', 'in-weaknesses': weak.join(', '),
            'in-speed': K.speed, 'in-space': K.space || space, 'in-reach': K.reach || reach,
            'in-special-attacks': (K.sa || []).map(fill).join(', '), 'in-sq': (K.sq || []).join(', '),
            'in-bab': String(bab), 'in-feats': '', 'in-languages': K.languages || '',
            'in-gear': armorName ? armorName.toLowerCase() : '',
            'in-environment': 'any', 'in-organization': K.org || 'solitary', 'in-treasure': K.armor ? 'standard' : 'none'
        };
        return {
            basic, html: {},
            dynamic: {
                subtypes: K.subtypes.slice(),
                senses: (K.senses || []).map(([n, dist]) => ({ name: n, dist })),
                skills: [], slas: [],
                abilities: (K.traits || []).map(([n, desc]) => ({ name: n, desc })),
                melee: [{ mode: 'raw', rawText: attackText }], ranged: [], magic_items: [], spells: []
            },
            _summary: { hd, hpTarget: hpT, acTarget: acT, attack: attackText, dc: dcT }
        };
    }

    // ---------------------------------------------------------------------
    // UI
    // ---------------------------------------------------------------------
    // One select for kind and variant: "swarm" (auto from name), "swarm:animal", "elemental:fire" ...
    function renderKinds() {
        const sel = $('qc-instant-kind');
        const opts = [];
        Object.entries(KINDS).forEach(([k, v]) => {
            opts.push(new Option(v.label, k));
            (v.variants || []).forEach(x => opts.push(new Option(`${v.label}: ${cap(x)}`, `${k}:${x}`)));
        });
        sel.replaceChildren(...opts);
    }

    function syncFromLine() {
        const p = parseLine($('qc-instant-line').value);
        $('qc-instant-name').value = p.name;
        if (p.kind) $('qc-instant-kind').value = p.variant ? `${p.kind}:${p.variant}` : p.kind;
        if (p.cr) $('qc-instant-cr').value = p.cr;
        return p;
    }

    function create() {
        const status = $('qc-instant-status');
        if (typeof window.resetToBlankSheet !== 'function' || typeof window.deserializeState !== 'function') {
            status.textContent = 'The editor is not ready. Refresh the page and try again.';
            return null;
        }
        const cr = normCr($('qc-instant-cr').value);
        if (!cr) { status.textContent = 'Enter a CR from 1/2 to 20.'; return null; }
        const [kind, variant] = $('qc-instant-kind').value.split(':');
        const state = build({ name: $('qc-instant-name').value, kind, variant: variant || '', cr });
        const hasSheet = Boolean(document.getElementById('in-name')?.value.trim());
        if (hasSheet && !confirm('Creating this creature will replace the current editor sheet. Continue?')) return null;
        const summary = state._summary;
        delete state._summary;
        window.resetToBlankSheet();
        window.deserializeState(state);
        const b = state.basic;
        status.textContent = `${b['in-name']} created: CR ${b['in-cr']} ${b['in-size']} ${b['in-type'].toLowerCase()} (${state.dynamic.subtypes.join(', ') || 'no subtype'}), ${summary.hd} HD, ${summary.attack}.`;
        document.querySelector('.tab-btn[data-tab="tab-core"]')?.click();
        document.querySelector('.form-content')?.scrollTo({ top: 0, behavior: 'smooth' });
        const auth = window.PathMonsterDBAuth || window.PathGMAuth;
        if (auth && typeof auth.showToast === 'function') auth.showToast(`${b['in-name']} created. Fine-tune it in the editor.`, 'success');
        return state;
    }

    function init() {
        const kindSel = $('qc-instant-kind');
        if (!kindSel) return;
        renderKinds();
        $('qc-instant-line').addEventListener('input', syncFromLine);
        $('qc-instant-create').addEventListener('click', () => { syncFromLine(); create(); });
        ['qc-instant-line', 'qc-instant-name', 'qc-instant-cr'].forEach(id => $(id).addEventListener('keydown', e => {
            if (e.key !== 'Enter') return;
            e.preventDefault();          // keep the Quick Creature form from submitting
            if (id === 'qc-instant-line') syncFromLine();
            create();
        }));
    }

    window.PMDBQuickMonster = { kinds: KINDS, parseLine, build, create };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
