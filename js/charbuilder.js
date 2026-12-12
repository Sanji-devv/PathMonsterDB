// Quick Build of the editor: rules data of the character builder (section 1), the character
// builder and Instant Character (section 2), Instant Creature (section 3).

// ======================================================================================
// 1. Character builder rules (races, classes)
// ======================================================================================
/* PathMonsterDB - Character Builder rules (Pathfinder 1e)
   ---------------------------------------------------------------------------
   Descriptive race/class text comes from data/pf_races.json and
   data/pf_classes.json (exported from the Valiant Shade enums by
   tools/export_character_data.php). This file holds the rules the builder
   applies, curated by hand from the official race and class entries:

   RACES[key]
     a      racial ability modifiers            { dex: 2, int: 2, cha: -2 }
     pick   free racial bonus to choose          { amount: 2, from: [...] }
     opts   mutually exclusive ability packages  [{ label, a }]
     sz, t, st, sp, lang   size, type, subtypes, speed line, languages
     melee  natural attacks that do not belong to a single named trait
     fx     effects keyed by the racial trait that grants them. An alternate
            racial trait that "replaces" that trait removes its effects.

   Effect keys: sense [[name, range]], resist [...], immune [...],
   skills {Skill: bonus}, sla [[frequency, spells]], slaStat (needs 11+),
   nat, dodge, saves (all saves), saveNote, saveNoteHd, def, weak, sr (base
   + character level), dr, melee [...], sa, sq, feat, rank (skill ranks per
   level), classSkills [...], multiFavored.
   --------------------------------------------------------------------------- */
(function () {
    'use strict';

    const DV60 = { sense: [['darkvision', '60 ft.']] };
    const DV120 = { sense: [['darkvision', '120 ft.']] };
    const LLV = { sense: [['low-light vision', '']] };
    const KEEN = { skills: { Perception: 2 } };
    const WF = { sq: 'weapon familiarity' };
    const LS = { weak: 'light sensitivity' };
    const ELF_IMM = { immune: ['sleep'], saveNote: '+2 vs. enchantments' };
    const DEF_TRAINING = { def: 'defensive training (+4 dodge vs. giants)' };
    const NATIVE = { t: 'Outsider', st: ['native'] };

    const RACES = {
        human: { pick: { amount: 2, from: 'any' }, sz: 'Medium', t: 'Humanoid', st: ['human'], sp: '30 ft.', lang: 'Common',
            fx: { 'Bonus Feat': { feat: 'bonus feat (human)' }, 'Skilled': { rank: 1 } } },
        elf: { a: { dex: 2, int: 2, con: -2 }, sz: 'Medium', t: 'Humanoid', st: ['elf'], sp: '30 ft.', lang: 'Common, Elven',
            fx: { 'Low-Light Vision': LLV, 'Elven Immunities': ELF_IMM, 'Keen Senses': KEEN, 'Elven Magic': { sq: 'elven magic' }, 'Weapon Familiarity': WF } },
        dwarf: { a: { con: 2, wis: 2, cha: -2 }, sz: 'Medium', t: 'Humanoid', st: ['dwarf'], sp: '20 ft.', lang: 'Common, Dwarven',
            fx: { 'Darkvision': DV60, 'Defensive Training': DEF_TRAINING,
                'Hardy': { saveNote: '+2 vs. poison, spells, and spell-like abilities' },
                'Stability': { sq: 'stability (+4 CMD vs. bull rush and trip)' }, 'Greed': { sq: 'greed' },
                'Stonecunning': { sq: 'stonecunning' }, 'Hatred': { sa: '+1 on attack rolls against goblinoid and orc humanoids' },
                'Weapon Familiarity': WF, 'Base Speed': { sq: 'slow and steady' } } },
        gnome: { a: { con: 2, cha: 2, str: -2 }, sz: 'Small', t: 'Humanoid', st: ['gnome'], sp: '20 ft.', lang: 'Common, Gnome, Sylvan',
            fx: { 'Low-Light Vision': LLV, 'Defensive Training': DEF_TRAINING, 'Illusion Resistance': { saveNote: '+2 vs. illusions' },
                'Keen Senses': KEEN, 'Obsessive': { skills: { Craft: 2 } },
                'Gnome Magic': { sla: [['1/day', 'dancing lights, ghost sound, prestidigitation, speak with animals']], slaStat: 'cha', sq: 'gnome magic' },
                'Hatred': { sa: '+1 on attack rolls against goblinoid and reptilian humanoids' }, 'Weapon Familiarity': WF } },
        half_elf: { pick: { amount: 2, from: 'any' }, sz: 'Medium', t: 'Humanoid', st: ['elf', 'human'], sp: '30 ft.', lang: 'Common, Elven',
            fx: { 'Low-Light Vision': LLV, 'Elven Immunities': ELF_IMM, 'Adaptability': { feat: 'Skill Focus (bonus)' },
                'Keen Senses': KEEN, 'Elf Blood': { sq: 'elf blood' }, 'Multitalented': { multiFavored: true } } },
        half_orc: { pick: { amount: 2, from: 'any' }, sz: 'Medium', t: 'Humanoid', st: ['human', 'orc'], sp: '30 ft.', lang: 'Common, Orc',
            fx: { 'Darkvision': DV60, 'Intimidating': { skills: { Intimidate: 2 } }, 'Orc Ferocity': { def: 'orc ferocity' },
                'Weapon Familiarity': WF, 'Orc Blood': { sq: 'orc blood' } } },
        halfling: { a: { dex: 2, cha: 2, str: -2 }, sz: 'Small', t: 'Humanoid', st: ['halfling'], sp: '20 ft.', lang: 'Common, Halfling',
            fx: { 'Fearless': { saveNote: '+2 vs. fear' }, 'Halfling Luck': { saves: 1 }, 'Sure-Footed': { skills: { Acrobatics: 2, Climb: 2 } },
                'Keen Senses': KEEN, 'Weapon Familiarity': WF } },

        aasimar: { a: { wis: 2, cha: 2 }, sz: 'Medium', ...NATIVE, sp: '30 ft.', lang: 'Common, Celestial',
            fx: { 'Celestial Resistance': { resist: ['acid 5', 'cold 5', 'electricity 5'] }, 'Skilled': { skills: { Diplomacy: 2, Perception: 2 } },
                'Spell-Like Ability': { sla: [['1/day', 'daylight']] }, 'Darkvision': DV60 } },
        android: { a: { dex: 2, int: 2, cha: -2 }, sz: 'Medium', t: 'Humanoid', st: ['android'], sp: '30 ft.', lang: 'Common',
            fx: { 'Alert': KEEN, 'Emotionless': { skills: { 'Sense Motive': -4 } },
                'Exceptional Senses': { sense: [['darkvision', '60 ft.'], ['low-light vision', '']] },
                'Constructed': { saveNote: '+4 vs. mind-affecting effects, paralysis, poison, and stun', sq: 'constructed' },
                'Nanite Surge': { sq: 'nanite surge' } } },
        aquatic_elf: { a: { dex: 2, int: 2, con: -2 }, sz: 'Medium', t: 'Humanoid', st: ['aquatic', 'elf'], sp: '30 ft., swim 30 ft.', lang: 'Common, Elven, Aquan',
            fx: { 'Low-Light Vision': LLV, 'Elven Immunities': ELF_IMM, 'Keen Senses': KEEN, 'Amphibious': { sq: 'amphibious' }, 'Swim': { skills: { Swim: 8 } } } },
        astomoi: { a: { int: 2, wis: 2, con: -2 }, sz: 'Medium', t: 'Humanoid', st: ['astomoi'], sp: '30 ft.', lang: 'Common (cannot speak); telepathy 100 ft.',
            fx: { 'Scent': { sense: [['scent', '']] }, 'Telepathic Senses': { sense: [['telepathic senses', '60 ft.']], sq: 'blind beyond 60 ft.' },
                'Sensitive Breath': { weak: 'sensitive breath (–2 vs. disease and inhaled poison)' }, 'Mouthless': { sq: 'mouthless' } } },
        caligni: { a: { dex: 2, con: 2, int: -2 }, sz: 'Medium', t: 'Humanoid', st: ['caligni'], sp: '30 ft.', lang: 'Undercommon',
            fx: { 'See in Darkness': { sense: [['see in darkness', '']] }, 'Light Sensitivity': LS, 'Death Throes': { sa: 'death throes' } } },
        catfolk: { a: { dex: 2, cha: 2, wis: -2 }, sz: 'Medium', t: 'Humanoid', st: ['catfolk'], sp: '30 ft.', lang: 'Common, Catfolk',
            fx: { "Cat's Luck": { def: "cat's luck" }, 'Natural Hunter': { skills: { Perception: 2, Stealth: 2, Survival: 2 } },
                'Sprinter': { sq: 'sprinter' }, 'Low-Light Vision': LLV } },
        changeling: { a: { wis: 2, cha: 2, con: -2 }, sz: 'Medium', t: 'Humanoid', st: ['changeling'], sp: '30 ft.', lang: 'Common',
            fx: { 'Natural Armor': { nat: 1 }, 'Claws': { melee: ['2 claws (1d4)'] }, 'Darkvision': DV60 } },
        deep_one_hybrid: { a: { con: 2, wis: 2, dex: -2 }, sz: 'Medium', t: 'Humanoid', st: ['deep one', 'human'], sp: '20 ft., swim 30 ft.', lang: 'Aklo, Common',
            fx: { 'Speed': { skills: { Swim: 8 } }, 'Natural Armor': { nat: 1 } } },
        dhampir: { a: { dex: 2, cha: 2, con: -2 }, sz: 'Medium', t: 'Humanoid', st: ['dhampir'], sp: '30 ft.', lang: 'Common',
            fx: { 'Undead Resistance': { saveNote: '+2 vs. disease and mind-affecting effects' }, 'Resist Level Drain': { def: 'resist level drain' },
                'Manipulative': { skills: { Bluff: 2, Perception: 2 } }, 'Spell-Like Abilities': { sla: [['3/day', 'detect undead']] },
                'Darkvision': DV60, 'Low-light vision': LLV, 'Light Sensitivity': LS, 'Negative Energy Affinity': { def: 'negative energy affinity' } } },
        drider: { a: { str: 2, dex: 2, con: 4, wis: 2 }, sz: 'Large', reach: '5 ft.', t: 'Aberration', st: [], sp: '40 ft., climb 20 ft.', lang: 'Common, Undercommon',
            fx: { 'Greater Spell Resistance': { sr: 11 }, 'Natural Armor': { nat: 2 }, 'Hard to Trip': { sq: 'hard to trip (+4 CMD vs. trip)' },
                'Climb': { skills: { Climb: 8 } }, 'Darkvision': DV60 } },
        'drow_(common)': { a: { dex: 2, cha: 2, con: -2 }, sz: 'Medium', t: 'Humanoid', st: ['elf'], sp: '30 ft.', lang: 'Elven, Undercommon',
            fx: { 'Weapon Familiarity': WF, 'Immunities': ELF_IMM, 'Spell Resistance': { sr: 6 }, 'Keen Senses': KEEN,
                'Spell-Like Abilities': { sla: [['1/day', 'dancing lights, darkness, faerie fire']] }, 'Poison Use': { sq: 'poison use' },
                'Superior Darkvision': DV120, 'Light Blindness': { weak: 'light blindness' } } },
        'drow_(noble)': { a: { dex: 2, cha: 2, con: -2 }, pick: { amount: 2, from: ['int', 'wis'] }, sz: 'Medium', t: 'Humanoid', st: ['elf'], sp: '30 ft.', lang: 'Elven, Undercommon',
            fx: { 'Weapon Familiarity': WF, 'Immunities': ELF_IMM, 'Spell Resistance': { sr: 11 }, 'Keen Senses': KEEN,
                'Spell-Like Abilities': { sla: [['Constant', 'detect magic'], ['1/day', 'dancing lights, deeper darkness, faerie fire, feather fall, levitate']] },
                'Poison Use': { sq: 'poison use' }, 'Superior Darkvision': DV120, 'Light Blindness': { weak: 'light blindness' } } },
        duergar: { a: { con: 2, wis: 2, cha: -4 }, sz: 'Medium', t: 'Humanoid', st: ['dwarf'], sp: '20 ft.', lang: 'Common, Dwarven, Undercommon',
            fx: { 'Duergar Immunities': { immune: ['paralysis', 'phantasms', 'poison'], saveNote: '+2 vs. spells and spell-like abilities' },
                'Stability': { sq: 'stability (+4 CMD vs. bull rush and trip)' },
                'Enlarge Person': { sla: [['1/day', 'enlarge person (self only)']] }, 'Invisibility': { sla: [['1/day', 'invisibility (self only)']] },
                'Superior Darkvision': DV120, 'Light Sensitivity': LS } },
        fetchling: { a: { dex: 2, cha: 2, wis: -2 }, sz: 'Medium', ...NATIVE, sp: '30 ft.', lang: 'Common',
            fx: { 'Shadow Blending': { def: 'shadow blending' }, 'Shadowy Resistance': { resist: ['cold 5', 'electricity 5'] },
                'Skilled': { skills: { 'Knowledge (planes)': 2, Stealth: 2 } }, 'Spell-Like Abilities': { sla: [['1/day', 'disguise self']] },
                'Darkvision': DV60, 'Low-Light Vision': LLV } },
        ganzi: { a: { con: 2, cha: 2, int: -2 }, sz: 'Medium', ...NATIVE, sp: '30 ft.', lang: 'Common, Protean',
            fx: { 'Senses': DV60, 'Maelstrom Resistance': { resist: ['acid 5', 'electricity 5', 'sonic 5'], saveNote: '+2 vs. polymorph' },
                'Skilled': { skills: { 'Sense Motive': 2, Survival: 2 } }, 'Ganzi Oddity': { sq: 'ganzi oddity' } } },
        gargoyle: { a: { str: 2, con: 4, int: -2, wis: -2, cha: -2 }, sz: 'Medium', t: 'Monstrous Humanoid', st: [], sp: '30 ft., fly 50 ft. (average)', lang: 'Common, Terran',
            melee: ['bite (1d4)', '2 claws (1d4)', 'gore (1d4)'],
            fx: { 'Damage Reduction': { dr: '10/magic' }, 'Natural Armor': { nat: 2 }, 'Improved Natural Armor': { nat: 3 },
                'Racial Skill Bonus': { skills: { Stealth: 2 } }, 'Darkvision': DV60 } },
        gathlain: { a: { dex: 2, cha: 2, con: -2 }, sz: 'Small', t: 'Fey', st: [], sp: '30 ft., fly 40 ft. (poor)', lang: 'Common, Sylvan',
            fx: { 'Low-Light Vision': LLV } },
        ghoran: { a: { con: 2, cha: 2, int: -2 }, sz: 'Medium', t: 'Plant', st: [], sp: '30 ft.', lang: 'Common, Sylvan',
            fx: { 'Low-Light Vision': LLV, 'Plant Resilience': { saveNote: '+2 vs. mind-affecting effects, paralysis, poison, polymorph, sleep, and stun' },
                'Photosynthesis': { sq: 'photosynthesis, past memories' } } },
        gillmen: { a: { con: 2, cha: 2, wis: -2 }, sz: 'Medium', t: 'Humanoid', st: ['aquatic'], sp: '30 ft., swim 30 ft.', lang: 'Common, Aboleth',
            fx: { 'Base Speed': { skills: { Swim: 8 } }, 'Enchantment Resistance': { saveNote: '+2 vs. non-aboleth enchantments' },
                'Water Dependent': { weak: 'water dependent' }, 'Amphibious': { sq: 'amphibious' } } },
        gnoll: { a: { str: 2, con: 2 }, sz: 'Medium', t: 'Humanoid', st: ['gnoll'], sp: '30 ft.', lang: 'Gnoll',
            fx: { 'Natural Armor': { nat: 1 }, 'Darkvision': DV60 } },
        goblin: { a: { dex: 4, str: -2, cha: -2 }, sz: 'Small', t: 'Humanoid', st: ['goblinoid'], sp: '30 ft.', lang: 'Goblin',
            fx: { 'Skilled': { skills: { Ride: 4, Stealth: 4 } }, 'Darkvision': DV60 } },
        grippli: { a: { dex: 2, wis: 2, str: -2 }, sz: 'Small', t: 'Humanoid', st: ['grippli'], sp: '30 ft., climb 20 ft.', lang: 'Common, Grippli',
            fx: { 'Base Speed': { skills: { Climb: 8 } }, 'Camouflage': { sq: 'camouflage' }, 'Swamp Stride': { sq: 'swamp stride' },
                'Weapon Familiarity': WF, 'Darkvision': DV60 } },
        hobgoblin: { a: { dex: 2, con: 2 }, sz: 'Medium', t: 'Humanoid', st: ['goblinoid'], sp: '30 ft.', lang: 'Common, Goblin',
            fx: { 'Sneaky': { skills: { Stealth: 4 } }, 'Darkvision': DV60 } },
        ifrit: { a: { dex: 2, cha: 2, wis: -2 }, sz: 'Medium', ...NATIVE, sp: '30 ft.', lang: 'Common, Ignan',
            fx: { 'Energy Resistance': { resist: ['fire 5'] }, 'Spell-Like Ability': { sla: [['1/day', 'burning hands']] },
                'Fire Affinity': { sq: 'fire affinity' }, 'Darkvision': DV60 } },
        kasatha: { a: { dex: 2, wis: 2 }, sz: 'Medium', t: 'Humanoid', st: ['kasatha'], sp: '30 ft.', lang: 'Common, Kasatha',
            fx: { 'Defensive Training, Greater': { dodge: 2 }, 'Desert Runner': { sq: 'desert runner' },
                'Stalker': { classSkills: ['Perception', 'Stealth'] }, 'Jumper': { sq: 'jumper' }, 'Desert Stride': { sq: 'desert stride' },
                'Multi-Armed': { sq: 'multi-armed (4 arms)' } } },
        kitsune: { a: { dex: 2, cha: 2, str: -2 }, sz: 'Medium', t: 'Humanoid', st: ['kitsune', 'shapechanger'], sp: '30 ft.', lang: 'Common, Sylvan',
            fx: { 'Agile': { skills: { Acrobatics: 2 } }, 'Change Shape': { sq: 'change shape' },
                'Kitsune Magic': { sla: [['3/day', 'dancing lights']], slaStat: 'cha' }, 'Natural Weapons': { melee: ['bite (1d4)'] },
                'Low-Light Vision': LLV } },
        kobold: { a: { dex: 2, str: -4, con: -2 }, sz: 'Small', t: 'Humanoid', st: ['reptilian'], sp: '30 ft.', lang: 'Draconic',
            fx: { 'Armor': { nat: 1 }, 'Crafty': { skills: { Craft: 2, Perception: 2, Profession: 2 }, classSkills: ['Craft', 'Stealth'] },
                'Darkvision': DV60, 'Light Sensitivity': LS } },
        kuru: { a: { dex: 2, con: 2, int: -2 }, sz: 'Medium', t: 'Humanoid', st: ['kuru'], sp: '30 ft.', lang: 'Kuru',
            fx: { 'Bite Attack': { melee: ['bite (1d6)'] }, 'Blood Courage': { def: 'blood courage' },
                'Cannibalistic Vitality': { sq: 'cannibalistic vitality' }, 'Low-Light Vision': LLV, 'Light Sensitivity': LS } },
        lashunta: { a: { int: 2 }, opts: [{ label: 'Male (+2 Str, –2 Wis)', a: { str: 2, wis: -2 } }, { label: 'Female (+2 Cha, –2 Con)', a: { cha: 2, con: -2 } }],
            sz: 'Medium', t: 'Humanoid', st: ['lashunta'], sp: '30 ft.', lang: 'Elven, Lashunta',
            fx: { 'Knowledgeable': { sq: 'knowledgeable (+2 one Knowledge skill)' },
                'Lashunta Magic': { sla: [['At will', 'daze, mage hand'], ['1/day', 'detect thoughts']], slaStat: 'int' },
                'Limited Telepathy': { sq: 'limited telepathy 30 ft.' } } },
        lizardfolk: { a: { str: 2, con: 2 }, sz: 'Medium', t: 'Humanoid', st: ['reptilian'], sp: '30 ft., swim 30 ft.', lang: 'Draconic',
            melee: ['bite (1d3)', '2 claws (1d4)'],
            fx: { 'Natural Armor': { nat: 1 }, 'Swim': { skills: { Swim: 8 } } } },
        merfolk: { a: { dex: 2, con: 2, cha: 2 }, sz: 'Medium', t: 'Humanoid', st: ['aquatic'], sp: '5 ft., swim 50 ft.', lang: 'Common, Aquan',
            fx: { 'Base Speed': { skills: { Swim: 8 } }, 'Armor': { nat: 2 }, 'Legless': { def: 'legless (cannot be tripped)' },
                'Low-Light Vision': LLV, 'Amphibious': { sq: 'amphibious' } } },
        monkey_goblin: { a: { dex: 4, wis: -2, cha: -2 }, sz: 'Small', t: 'Humanoid', st: ['goblinoid'], sp: '20 ft., climb 30 ft.', lang: 'Goblin',
            fx: { 'Natural Climber': { skills: { Climb: 8 } }, 'Fearless': { saveNote: '+2 vs. fear' },
                'Acrobatic': { skills: { Acrobatics: 2, Stealth: 2 } }, 'Low-Light Vision': LLV, 'Prehensile Tail': { sq: 'prehensile tail' } } },
        munavri: { a: { str: -2, dex: 4, con: 2, int: 2, wis: 2, cha: 2 }, sz: 'Medium', t: 'Humanoid', st: ['munavri'], sp: '30 ft.', lang: 'Munavri, Undercommon',
            fx: { 'Senses': DV120 } },
        nagaji: { a: { str: 2, cha: 2, int: -2 }, sz: 'Medium', t: 'Humanoid', st: ['reptilian'], sp: '30 ft.', lang: 'Common, Draconic',
            fx: { 'Armored Scales': { nat: 1 }, 'Low-Light Vision': LLV, 'Resistant': { saveNote: '+2 vs. mind-affecting effects and poison' },
                "Serpent's Sense": { skills: { Perception: 2 }, sq: "serpent's sense" } } },
        'orang-pendak': { a: { str: 2, wis: 2, int: -2 }, sz: 'Small', t: 'Humanoid', st: ['orang-pendak'], sp: '30 ft.', lang: 'Sasquatch', fx: {} },
        orc: { a: { str: 4, int: -2, wis: -2, cha: -2 }, sz: 'Medium', t: 'Humanoid', st: ['orc'], sp: '30 ft.', lang: 'Common, Orc',
            fx: { 'Ferocity': { def: 'ferocity' }, 'Weapon Familiarity': WF, 'Darkvision': DV60, 'Light Sensitivity': LS } },
        oread: { a: { str: 2, wis: 2, cha: -2 }, sz: 'Medium', ...NATIVE, sp: '20 ft.', lang: 'Common, Terran',
            fx: { 'Energy Resistance': { resist: ['acid 5'] }, 'Spell-Like Ability': { sla: [['1/day', 'magic stone']] },
                'Darkvision': DV60, 'Earth Affinity': { sq: 'earth affinity' } } },
        ratfolk: { a: { dex: 2, int: 2, str: -2 }, sz: 'Small', t: 'Humanoid', st: ['ratfolk'], sp: '20 ft.', lang: 'Common',
            fx: { 'Tinker': { skills: { Craft: 2, Perception: 2, 'Use Magic Device': 2 } }, 'Rodent Empathy': { sq: 'rodent empathy' },
                'Swarming': { sq: 'swarming' }, 'Darkvision': DV60 } },
        reptoid: { a: { str: 2, cha: 2, dex: -2 }, sz: 'Medium', t: 'Humanoid', st: ['reptilian', 'shapechanger'], sp: '30 ft.', lang: 'Common, Reptoid',
            fx: { 'Low-Light Vision': LLV, 'Scales': { nat: 1 }, 'Cold-Blooded': { saveNote: '+2 vs. mind-affecting effects and poison' },
                'Natural Weapons': { melee: ['bite (1d3)', '2 claws (1d3)'] }, 'Change Shape': { sq: 'change shape' },
                'Mental Potency': { sq: 'mental potency' } } },
        samsaran: { a: { int: 2, wis: 2, con: -2 }, sz: 'Medium', t: 'Humanoid', st: ['samsaran'], sp: '30 ft.', lang: 'Common, Samsaran',
            fx: { 'Lifebound': { saveNote: '+2 vs. death effects and negative energy' }, 'Shards of the Past': { sq: 'shards of the past' },
                'Low-Light Vision': LLV, 'Samsaran Magic': { sla: [['1/day', 'comprehend languages, deathwatch, stabilize']], slaStat: 'cha' } } },
        shabti: { a: { con: 2, cha: 2 }, sz: 'Medium', ...NATIVE, sp: '30 ft.', lang: 'Common',
            fx: { 'Darkvision': DV60, 'Immortal': { sq: 'immortal' }, 'Immune to Undeath': { def: 'immune to undeath' },
                'Resist Level Drain': { def: 'resist level drain' },
                'Past Life Knowledge': { classSkills: ['Knowledge (arcana)', 'Knowledge (dungeoneering)', 'Knowledge (engineering)', 'Knowledge (geography)', 'Knowledge (history)', 'Knowledge (local)', 'Knowledge (nature)', 'Knowledge (nobility)', 'Knowledge (planes)', 'Knowledge (religion)'] },
                'Shattered Soul': { sq: 'shattered soul' }, 'Spell-Like Ability': { sla: [['1/day', 'suggestion']] } } },
        skinwalker: { a: { wis: 2, int: -2 }, sz: 'Medium', t: 'Humanoid', st: ['shapechanger', 'skinwalker'], sp: '30 ft.', lang: 'Common',
            fx: { 'Animal-Minded': { skills: { 'Handle Animal': 2 } }, 'Change Shape': { sq: 'change shape (bestial form: +2 Str, Dex, or Con)' },
                'Spell-Like Ability': { sla: [['1/day', 'speak with animals']], slaStat: 'wis' }, 'Low-Light Vision': LLV } },
        strix: { a: { dex: 2, cha: -2 }, sz: 'Medium', t: 'Humanoid', st: ['strix'], sp: '30 ft., fly 60 ft. (average)', lang: 'Strix',
            fx: { 'Nocturnal': { sq: 'nocturnal' }, 'Suspicious': { saveNote: '+2 vs. illusions' },
                'Hatred': { sa: '+1 on attack rolls against humans' }, 'Darkvision': DV60, 'Low-Light Vision': LLV } },
        suli: { a: { str: 2, cha: 2, int: -2 }, sz: 'Medium', ...NATIVE, sp: '30 ft.', lang: 'Common, Aquan',
            fx: { 'Energy Resistance': { resist: ['acid 5', 'cold 5', 'electricity 5', 'fire 5'] },
                'Negotiator': { skills: { Diplomacy: 2, 'Sense Motive': 2 } }, 'Elemental Assault': { sa: 'elemental assault' }, 'Low-Light Vision': LLV } },
        svirfneblin: { a: { dex: 2, wis: 2, str: -2, cha: -4 }, sz: 'Small', t: 'Humanoid', st: ['gnome'], sp: '20 ft.', lang: 'Gnome, Undercommon',
            fx: { 'Defensive Training': { dodge: 2 }, 'Fortunate': { saves: 2 }, 'Spell Resistance': { sr: 11 },
                'Skills': { skills: { Stealth: 2, Craft: 2, Perception: 2 } }, 'Stonecunning': { sq: 'stonecunning' },
                'Svirfneblin Magic': { sla: [['Constant', 'nondetection'], ['1/day', 'blindness/deafness, blur, disguise self']] },
                'Hatred': { sa: '+1 on attack rolls against dwarf and reptilian humanoids' }, 'Darkvision': DV120, 'Low-Light Vision': LLV } },
        sylph: { a: { dex: 2, int: 2, con: -2 }, sz: 'Medium', ...NATIVE, sp: '30 ft.', lang: 'Common, Auran',
            fx: { 'Energy Resistance': { resist: ['electricity 5'] }, 'Spell-Like Ability': { sla: [['1/day', 'feather fall']] },
                'Darkvision': DV60, 'Air Affinity': { sq: 'air affinity' } } },
        syrinx: { a: { wis: 2, dex: -2 }, sz: 'Medium', t: 'Humanoid', st: ['syrinx'], sp: '30 ft., fly 60 ft. (average)', lang: 'Syrinx',
            fx: { 'Pride': { saveNote: '+2 vs. mind-affecting effects' }, 'Nocturnal': { sq: 'nocturnal' },
                'Speak with Avians': { sq: 'speak with avians' }, 'Low-Light Vision': LLV, 'Darkvision': DV60 } },
        tengu: { a: { dex: 2, wis: 2, con: -2 }, sz: 'Medium', t: 'Humanoid', st: ['tengu'], sp: '30 ft.', lang: 'Common, Tengu',
            fx: { 'Sneaky': { skills: { Perception: 2, Stealth: 2 } }, 'Gifted Linguist': { skills: { Linguistics: 4 } },
                'Swordtrained': { sq: 'swordtrained' }, 'Natural Weapons': { melee: ['bite (1d3)'] }, 'Senses': LLV } },
        tiefling: { a: { dex: 2, int: 2, cha: -2 }, sz: 'Medium', ...NATIVE, sp: '30 ft.', lang: 'Common, Abyssal or Infernal',
            fx: { 'Fiendish Resistance': { resist: ['cold 5', 'electricity 5', 'fire 5'] }, 'Skilled': { skills: { Bluff: 2, Stealth: 2 } },
                'Spell-like ability': { sla: [['1/day', 'darkness']] }, 'Darkvision': DV60, 'Fiendish Sorcery': { sq: 'fiendish sorcery' } } },
        triaxian: { a: { con: 2, wis: 2, str: -2 }, sz: 'Medium', t: 'Humanoid', st: ['triaxian'], sp: '30 ft.', lang: 'Triaxian',
            fx: { 'Low-Light Vision': LLV, 'Keen Senses': KEEN } },
        trox: { a: { str: 8, dex: -2, int: -2, wis: -2, cha: -2 }, sz: 'Large', t: 'Monstrous Humanoid', st: [], sp: '30 ft., burrow 20 ft.', lang: 'Trox',
            fx: { 'Special Attacks': { sa: 'frenzy (1/day)' }, 'Darkvision': DV60, 'Grabbing appendages': { feat: 'Improved Grapple (bonus)', sq: 'grabbing appendages' } } },
        undine: { a: { dex: 2, wis: 2, str: -2 }, sz: 'Medium', ...NATIVE, sp: '30 ft., swim 30 ft.', lang: 'Common, Aquan',
            fx: { 'Base Speed': { skills: { Swim: 8 } }, 'Energy Resistance': { resist: ['cold 5'] },
                'Spell-Like Ability': { sla: [['1/day', 'hydraulic push']] }, 'Water Affinity': { sq: 'water affinity' }, 'Darkvision': DV60 } },
        vanara: { a: { dex: 2, wis: 2, cha: -2 }, sz: 'Medium', t: 'Humanoid', st: ['vanara'], sp: '30 ft., climb 20 ft.', lang: 'Common, Vanaran',
            fx: { 'Speed': { skills: { Climb: 8 } }, 'Nimble': { skills: { Acrobatics: 2, Stealth: 2 } }, 'Low-Light Vision': LLV,
                'Prehensile Tail': { sq: 'prehensile tail' } } },
        vishkanya: { a: { dex: 2, cha: 2, wis: -2 }, sz: 'Medium', t: 'Humanoid', st: ['vishkanya'], sp: '30 ft.', lang: 'Common, Vishkanya',
            fx: { 'Poison Resistance': { saveNoteHd: 'vs. poison' }, 'Keen Senses': KEEN, 'Limber': { skills: { 'Escape Artist': 2, Stealth: 2 } },
                'Low-Light Vision': LLV, 'Poison Use': { sq: 'poison use' }, 'Toxic': { sa: 'toxic' }, 'Weapon Familiarity': WF } },
        wayang: { a: { dex: 2, int: 2, wis: -2 }, sz: 'Small', t: 'Humanoid', st: ['wayang'], sp: '20 ft.', lang: 'Common, Wayang',
            fx: { 'Shadow Resistance': { saveNote: '+2 vs. shadow spells' }, 'Lurker': { skills: { Perception: 2, Stealth: 2 } },
                'Shadow Magic': { sla: [['1/day', 'ghost sound, pass without trace, ventriloquism']], slaStat: 'cha' },
                'Darkvision': DV60, 'Light and Dark': { sq: 'light and dark' } } },
        wyrwood: { a: { dex: 2, int: 2, cha: -2 }, sz: 'Small', t: 'Construct', st: [], sp: '30 ft.', lang: 'Common',
            fx: { 'Darkvision': DV60, 'Low-Light Vision': LLV } },
        wyvaran: { a: { dex: 2, wis: 2, int: -2 }, sz: 'Medium', t: 'Dragon', st: [], sp: '30 ft., fly 30 ft. (clumsy)', lang: 'Common, Draconic',
            fx: { 'Type': { immune: ['paralysis', 'sleep'] }, 'Natural Attacks': { melee: ['tail slap (1d6)'] }, 'Darkvision': DV60, 'Low-Light Vision': LLV } }
    };

    /* ---------------------------------------------------------------------
       Class tables the Valiant Shade enum does not fill in (level -> text).
       Built from the official class tables; progressions are generated.
       --------------------------------------------------------------------- */
    function table(build) {
        const out = {};
        for (let lvl = 1; lvl <= 20; lvl++) {
            const parts = build(lvl).filter(Boolean);
            if (parts.length) out[lvl] = parts.join(', ');
        }
        return out;
    }
    const every = (lvl, start, step) => lvl >= start && (lvl - start) % step === 0;
    const at = (lvl, map) => map[lvl] || '';
    const sneak = (lvl, start, step) => every(lvl, start, step) ? `sneak attack +${(lvl - start) / step + 1}d6` : '';

    const SPECIALS = {
        swashbuckler: table(l => [
            l === 1 && 'Deeds, panache, swashbuckler finesse',
            every(l, 2, 4) && `charmed life ${3 + (l - 2) / 4}/day`,
            every(l, 3, 4) && `deeds, nimble +${(l + 1) / 4}`,
            every(l, 4, 4) && 'bonus feat',
            every(l, 5, 4) && `swashbuckler weapon training +${(l - 1) / 4}`,
            l === 20 && 'swashbuckler weapon mastery'
        ]),
        brawler: table(l => [
            l === 1 && "Brawler's cunning, martial flexibility, martial training, unarmed strike 1d6",
            l === 2 && "brawler's flurry",
            every(l, 2, 3) && 'bonus feat',
            every(l, 3, 4) && `maneuver training ${(l + 1) / 4}`,
            at(l, { 4: 'AC bonus +1', 9: 'AC bonus +2', 13: 'AC bonus +3', 18: 'AC bonus +4' }),
            at(l, { 4: 'knockout 1/day', 10: 'knockout 2/day', 16: 'knockout 3/day' }),
            at(l, { 4: 'unarmed strike 1d8', 8: 'unarmed strike 1d10', 12: 'unarmed strike 2d6', 16: 'unarmed strike 2d8', 20: 'unarmed strike 2d10' }),
            at(l, { 5: "brawler's strike (magic), close weapon mastery", 9: "brawler's strike (cold iron/silver)", 12: "brawler's strike (alignment)", 17: "brawler's strike (adamantine)" }),
            at(l, { 6: 'martial flexibility (swift)', 10: 'martial flexibility (free)', 12: 'martial flexibility (immediate)' }),
            at(l, { 8: "brawler's flurry (Improved Two-Weapon Fighting)", 15: "brawler's flurry (Greater Two-Weapon Fighting)" }),
            at(l, { 16: 'awesome blow', 20: 'improved awesome blow' })
        ]),
        slayer: table(l => [
            l === 1 && 'Studied target +1, track',
            every(l, 2, 2) && 'slayer talent',
            sneak(l, 3, 3),
            at(l, { 5: 'studied target +2', 10: 'studied target +3, advanced talents', 15: 'studied target +4', 20: 'studied target +5, master slayer' }),
            at(l, { 7: 'stalker', 8: 'swift tracker', 13: "slayer's advance 1/day", 14: 'quarry', 17: "slayer's advance 2/day", 19: 'improved quarry' })
        ]),
        investigator: table(l => [
            l === 1 && 'Alchemy, inspiration, trapfinding',
            at(l, { 2: 'poison lore, poison resistance +2', 5: 'poison resistance +4', 8: 'poison resistance +6', 11: 'poison immunity' }),
            every(l, 3, 2) && 'investigator talent',
            l === 3 && 'keen recollection',
            every(l, 3, 3) && `trap sense +${l / 3}`,
            l === 4 && 'studied combat',
            every(l, 4, 2) && `studied strike +${(l - 2) / 2}d6`,
            l === 9 && 'swift alchemy',
            l === 20 && 'true inspiration'
        ]),
        bloodrager: table(l => [
            l === 1 && 'Bloodline power, bloodrage, fast movement',
            at(l, { 2: 'uncanny dodge', 3: 'blood sanctuary', 4: 'blood casting, bloodline power, eschew materials', 5: 'improved uncanny dodge',
                8: 'bloodline power', 11: 'greater bloodrage', 12: 'bloodline power', 14: 'indomitable will', 16: 'bloodline power', 17: 'tireless bloodrage', 20: 'bloodline power, mighty bloodrage' }),
            every(l, 6, 3) && 'bloodline feat',
            every(l, 7, 3) && l <= 16 && 'bloodline spell',
            every(l, 7, 3) && `damage reduction ${(l - 4) / 3}/—`
        ]),
        hunter: table(l => [
            l === 1 && 'Animal companion, animal focus, nature training, orisons, wild empathy',
            l === 2 && 'precise companion, track',
            every(l, 3, 3) && 'teamwork feat',
            l === 3 && "hunter tactics",
            at(l, { 4: 'improved empathic link', 5: 'woodland stride', 8: 'second animal focus', 10: 'raise animal companion',
                13: 'speak with master', 16: 'greater empathic link', 17: 'one with the wild', 20: 'master hunter' })
        ]),
        shaman: table(l => [
            l === 1 && 'Orisons, spirit, spirit animal, spirit magic',
            [2, 4, 8, 10, 12, 16, 18].includes(l) && 'hex',
            at(l, { 4: 'wandering spirit', 6: 'wandering hex', 8: 'greater spirit ability', 12: 'wandering spirit (greater)',
                14: 'wandering hex', 16: 'true spirit ability', 20: 'manifestation, wandering spirit (true)' })
        ]),
        skald: table(l => [
            l === 1 && 'Bardic knowledge, cantrips, inspired rage, raging song, scribe scroll',
            every(l, 2, 5) && 'versatile performance',
            l === 2 && 'well-versed',
            every(l, 3, 3) && 'rage power',
            at(l, { 3: 'song of marching', 4: 'uncanny dodge', 6: 'song of strength', 8: 'improved uncanny dodge', 10: 'dirge of doom',
                14: 'song of the fallen', 20: 'master skald' }),
            every(l, 5, 6) && `spell kenning ${(l + 1) / 6}/day`,
            every(l, 7, 6) && `lore master ${(l - 1) / 6}/day`,
            every(l, 9, 5) && `damage reduction ${(l - 4) / 5}/—`
        ]),
        warpriest: table(l => [
            l === 1 && 'Aura, blessings, focus weapon, orisons, sacred weapon',
            every(l, 2, 3) && `fervor ${(l + 1) / 3}d6`,
            every(l, 3, 3) && l <= 18 && 'bonus feat',
            every(l, 4, 4) && `sacred weapon +${l / 4}`,
            l === 4 && 'channel energy',
            every(l, 7, 3) && `sacred armor +${(l - 4) / 3}`,
            l === 10 && 'major blessing',
            l === 20 && 'aspect of war'
        ]),
        arcanist: table(l => [
            l === 1 && 'Arcane reservoir, arcanist exploit, cantrips, consume spells',
            every(l, 3, 2) && 'arcanist exploit',
            l === 11 && 'greater exploits',
            l === 20 && 'magical supremacy'
        ]),
        psychic: table(l => [
            l === 1 && 'Cantrips, discipline power, knacks, phrenic amplification, phrenic pool, psychic discipline',
            every(l, 3, 4) && 'phrenic amplification',
            at(l, { 2: 'detect thoughts', 5: 'discipline power, telepathic bond', 9: 'telepathy', 11: 'major amplifications',
                13: 'discipline power', 17: 'remade self' })
        ]),
        kineticist: table(l => [
            l === 1 && 'Burn, elemental focus, gather power, infusion, kinetic blast',
            l === 2 && 'elemental defense',
            [3, 5, 9, 11, 13, 17, 19].includes(l) && 'infusion',
            every(l, 3, 3) && `elemental overflow +${l / 3}`,
            every(l, 2, 2) && 'utility wild talent',
            every(l, 5, 3) && 'infusion specialization',
            at(l, { 5: 'metakinesis (empower)', 6: 'internal buffer', 7: 'expanded element', 9: 'metakinesis (maximize)',
                11: 'supercharge', 13: 'metakinesis (quicken)', 15: 'expanded element', 17: 'metakinesis (twice)', 20: 'omnikinesis' })
        ]),
        antipaladin: table(l => [
            l === 1 && 'Aura of evil, detect good',
            every(l, 1, 3) && `smite good ${(l + 2) / 3}/day`,
            l === 2 && 'touch of corruption, unholy resilience',
            every(l, 3, 3) && 'cruelty',
            at(l, { 3: 'aura of cowardice, plague bringer', 4: 'channel negative energy', 5: 'fiendish boon', 8: 'aura of despair',
                11: 'aura of vengeance', 14: 'aura of sin', 17: 'aura of depravity', 20: 'unholy champion' })
        ]),
        ninja: table(l => [
            l === 1 && 'Poison use',
            every(l, 1, 2) && `sneak attack +${(l + 1) / 2}d6`,
            every(l, 2, 2) && 'ninja trick',
            l === 2 && 'ki pool',
            every(l, 3, 3) && `no trace +${l / 3}`,
            at(l, { 4: 'uncanny dodge', 6: 'light steps', 8: 'improved uncanny dodge', 10: 'master tricks', 20: 'hidden master' })
        ]),
        samurai: table(l => [
            l === 1 && 'Mount, order, resolve',
            every(l, 1, 3) && `challenge ${(l + 2) / 3}/day`,
            at(l, { 2: 'order ability, weapon expertise', 3: 'mounted archer', 5: 'banner', 6: 'bonus feat', 8: 'honorable stand',
                9: 'demanding challenge', 11: 'greater resolve', 12: 'bonus feat', 14: 'greater banner', 15: 'order ability',
                17: 'true resolve', 18: 'bonus feat', 20: 'last stand' })
        ]),
        unchained_rogue: table(l => [
            l === 1 && 'Trapfinding',
            [1, 3, 11, 19].includes(l) && 'finesse training',
            every(l, 1, 2) && `sneak attack +${(l + 1) / 2}d6`,
            every(l, 2, 2) && 'rogue talent',
            l === 2 && 'evasion',
            every(l, 3, 3) && `danger sense +${l / 3}`,
            every(l, 5, 5) && "rogue's edge",
            at(l, { 4: 'debilitating injury, uncanny dodge', 8: 'improved uncanny dodge', 10: 'advanced talents', 20: 'master strike' })
        ]),
        unchained_monk: table(l => [
            l === 1 && 'AC bonus, flurry of blows, stunning fist, unarmed strike 1d6',
            [1, 2, 6, 10, 14, 18].includes(l) && 'bonus feat',
            l === 2 && 'evasion',
            l === 3 && 'fast movement, ki pool, ki strike (magic)',
            every(l, 4, 2) && 'ki power',
            every(l, 5, 4) && 'style strike',
            at(l, { 4: 'unarmed strike 1d8', 8: 'unarmed strike 1d10', 12: 'unarmed strike 2d6', 16: 'unarmed strike 2d8', 20: 'unarmed strike 2d10' }),
            at(l, { 7: 'ki strike (cold iron/silver)', 9: 'improved evasion', 10: 'ki strike (lawful)', 11: 'flurry of blows (extra attack)',
                16: 'ki strike (adamantine)', 17: 'timeless body', 20: 'perfect self' })
        ]),
        vigilante: table(l => [
            l === 1 && 'Dual identity, seamless guise, vigilante specialization',
            every(l, 1, 2) && 'social talent',
            every(l, 2, 2) && 'vigilante talent',
            at(l, { 2: 'unshakable', 5: 'startling appearance', 11: 'frightening appearance', 17: 'stunning appearance', 20: 'vengeance strike' })
        ]),
        shifter: table(l => [
            l === 1 && 'Shifter aspect, shifter claws, wild empathy',
            at(l, { 2: 'defensive instinct, track', 3: 'woodland stride', 4: 'wild shape', 5: 'shifter aspect', 9: 'chimeric aspect',
                10: 'shifter aspect', 14: 'greater chimeric aspect', 15: 'shifter aspect', 20: 'final aspect, shifter aspect' })
        ]),
        mesmerist: table(l => [
            l === 1 && 'Consummate liar, hypnotic stare, knacks, mesmerist tricks, painful stare',
            l === 2 && 'towering ego',
            every(l, 3, 4) && 'bold stare',
            l === 3 && 'touch treatment',
            l === 20 && 'rule minds'
        ]),
        occultist: table(l => [
            l === 1 && 'Focus powers, implements, knacks, mental focus',
            l === 2 && 'magic item skill, object reading',
            every(l, 3, 4) && 'focus power',
            every(l, 2, 4) && l > 2 && 'implement',
            l === 4 && 'shift focus',
            l === 20 && 'implement mastery'
        ]),
        spiritualist: table(l => [
            l === 1 && 'Bonded manifestation, knacks, phantom, shared consciousness',
            l === 2 && 'etheric tether',
            l === 20 && 'empowered consciousness'
        ]),
        medium: table(l => [
            l === 1 && 'Knacks, seance boon, shared seance, spirit, spirit bonus, spirit surge'
        ]),
        adept: { 2: 'Summon familiar' }
    };

    // Classes that share an official table with another class.
    const SPECIALS_FROM = { unchained_summoner: 'summoner', unchained_barbarian: 'barbarian' };
    const SPECIALS_REWRITE = { unchained_barbarian: [/trap sense/gi, 'danger sense'] };

    /* Spells per day, for classes the enum leaves blank. Rows are indexed by
       class level; columns follow the class's spell_levels list. */
    function rows(lines) {
        const out = {};
        lines.forEach((line, i) => { out[i + 1] = line.split(' ').map(v => (v === '-' ? '—' : v)); });
        return out;
    }
    const ARCANIST = rows([
        '- 2', '- 3', '- 4', '- 4 2', '- 4 3', '- 4 4 2', '- 4 4 3', '- 4 4 4 2', '- 4 4 4 3', '- 4 4 4 4 2',
        '- 4 4 4 4 3', '- 4 4 4 4 4 2', '- 4 4 4 4 4 3', '- 4 4 4 4 4 4 2', '- 4 4 4 4 4 4 3', '- 4 4 4 4 4 4 4 2',
        '- 4 4 4 4 4 4 4 3', '- 4 4 4 4 4 4 4 4 2', '- 4 4 4 4 4 4 4 4 3', '- 4 4 4 4 4 4 4 4 4'
    ]);
    const ADEPT = rows([
        '3 1', '3 1', '3 2', '3 2 0', '3 2 1', '3 2 1', '3 3 2', '3 3 2 0', '3 3 2 1', '3 3 2 1',
        '3 3 3 2', '3 3 3 2 0', '3 3 3 2 1', '3 3 3 2 1', '3 3 3 3 2', '3 3 3 3 2 0', '3 3 3 3 2 1', '3 3 3 3 2 1', '3 3 3 3 3 2', '3 3 3 3 3 2'
    ]);
    const SPELLS = {
        arcanist: { levels: ['0', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th'], table: ARCANIST },
        adept: { levels: ['0', '1st', '2nd', '3rd', '4th', '5th'], table: ADEPT }
    };
    // Same official spells-per-day table as an existing class.
    const SPELLS_FROM = {
        psychic: 'sorcerer', shaman: 'cleric', warpriest: 'magus', investigator: 'alchemist',
        hunter: 'bard', skald: 'bard', mesmerist: 'bard', occultist: 'bard', spiritualist: 'bard',
        antipaladin: 'paladin', unchained_summoner: 'summoner'
    };

    // Average-array presets (Core Rulebook / GameMastery Guide).
    const ARRAYS = {
        elite: { label: 'Elite array (15, 14, 13, 12, 10, 8)', values: [15, 14, 13, 12, 10, 8] },
        basic: { label: 'Basic NPC array (13, 12, 11, 10, 9, 8)', values: [13, 12, 11, 10, 9, 8] },
        heroic: { label: 'Heroic NPC array (15, 14, 13, 12, 10, 8)', values: [15, 14, 13, 12, 10, 8] }
    };
    const POINT_COST = { 7: -4, 8: -2, 9: -1, 10: 0, 11: 1, 12: 2, 13: 3, 14: 5, 15: 7, 16: 10, 17: 13, 18: 17 };

    window.PMDBCharacterRules = { RACES, SPECIALS, SPECIALS_FROM, SPECIALS_REWRITE, SPELLS, SPELLS_FROM, ARRAYS, POINT_COST };
})();

// ======================================================================================
// 2. Character builder and Instant Character: window.PMDBCharacterBuilder
// ======================================================================================
/* PathMonsterDB - Quick Character Builder (Pathfinder 1e)
   Race + class levels -> NPC statblock in the editor.
   Text data: data/pf_races.json, data/pf_classes.json (tools/export_character_data.php)
   Rules:     js/charbuilder.js section 1 (window.PMDBCharacterRules) */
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
    // Class spell-like abilities: [from class level, frequency, spells]
    const CLASS_SLAS = {
        paladin: [[1, 'At will', 'detect evil']],
        antipaladin: [[1, 'At will', 'detect good']]
    };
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
        // Class spell-like abilities from the class tables (each spell is in data/spells.json)
        rows.forEach(row => (CLASS_SLAS[row.key] || []).forEach(([minLevel, freq, spells]) => {
            if (row.level >= minLevel && !slas.some(x => x.spells === spells)) slas.push({ freq, spells });
        }));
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
            'in-mr': '',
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

        // Race and class texts (~800 KB): through the shared PMDBData loader (HTTP cache + ETag,
        // one download per page), fetched only when Quick Build is opened (nothing else uses them).
        let started = false;
        const loadData = () => {
            if (started) return;
            started = true;
            Promise.all([PMDBData.json('/data/pf_races.json'), PMDBData.json('/data/pf_classes.json')]).then(done, failed);
        };
        const tab = document.querySelector('.tab-btn[data-tab="tab-quick-creator"]');
        if (tab) tab.addEventListener('click', loadData, { once: true });
        // also when the Character side is used before the tab button (Workshop, restored tab)
        $('quick-character-form').addEventListener('focusin', loadData, { once: true });
        if (document.getElementById('tab-quick-creator')?.classList.contains('active')) loadData();

        function done([raceData, classData]) {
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
        }
        function failed(err) {
            console.warn('[PMDB] Character builder data failed to load', err);
            $('cb-loading').textContent = 'Could not load race and class data (data/pf_races.json, data/pf_classes.json).';
        }
    }

    window.PMDBCharacterBuilder = {
        compute: () => (races.length ? compute() : null), buildEditorState,
        parseInstantLine, rollScores, instantCharacter
    };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();

// ======================================================================================
// 3. Instant Creature: window.PMDBQuickMonster
// ======================================================================================
/* =============================================================================
   PathMonsterDB — Instant Creature  (js/charbuilder.js)
   -----------------------------------------------------------------------------
   Quick Build > Creature: type a name, a special creature kind and a CR
   ("Plague Rat Swarm 3", "fire elemental cr 5", "Bone Ghost 6") and get a
   finished statblock in the editor. Kinds: swarm, troop, incorporeal spirit,
   ooze, elemental, golem / construct, plant creature, fey, demon, devil, angel
   (the last four come with a small spell-like ability set that grows with CR). The Kind select also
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
    // Monster Statistics by CR, shared with the CR check (data/cr_table.json, js/mechanics.js):
    // cr -> [hp, AC, high attack, high average damage, primary DC, good save, poor save]
    const CR_TABLE = {};
    const crTableReady = (window.PMDBData ? PMDBData.json('/data/cr_table.json') : Promise.reject(new Error('no loader')))
        .then(d => {
            Object.entries((d && d.by_cr) || {}).forEach(([cr, t]) => {
                const n = cr === '1/2' ? 0.5 : parseInt(cr, 10);
                if (n <= 20) CR_TABLE[cr] = [t.hp, t.ac, t.attack_high, t.damage_high, t.dc_primary, t.save_good, t.save_poor];
            });
        })
        .catch(e => console.warn('Could not load cr_table.json:', e));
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
        Construct: { die: 10, bab: 1, good: [] }, Plant: { die: 8, bab: 0.75, good: ['fort'] },
        Fey: { die: 6, bab: 0.5, good: ['ref', 'will'] }
    };

    // Spell-like ability sets by kind: the highest tier whose CR is reached applies.
    // Every spell is in data/spells.json (test_all.py checks it). DCs are not written here:
    // the editor adds them from the spell level and the creature's Charisma (js/state.js).
    const TELEPORT = 'greater teleport (self plus 50 lbs. of objects only)';
    const SLA_SETS = {
        fey: [
            [0, [['At will', 'dancing lights, ghost sound'], ['1/day', 'charm person, sleep']]],
            [4, [['At will', 'dancing lights, ghost sound, invisibility (self only)'], ['3/day', 'charm person, entangle'],
                ['1/day', 'deep slumber, suggestion']]],
            [8, [['At will', 'dimension door, invisibility (self only), major image'], ['3/day', 'charm monster, confusion'],
                ['1/day', 'mislead, tree stride']]]
        ],
        demon: [
            [0, [['At will', 'darkness, detect good'], ['1/day', 'cause fear']]],
            [5, [['At will', `darkness, dispel magic, see invisibility, ${TELEPORT}`], ['1/day', 'fear']]],
            [10, [['At will', `darkness, dispel magic, ${TELEPORT}, telekinesis`], ['3/day', 'fear, unholy blight']]]
        ],
        devil: [
            [0, [['At will', 'detect good, detect magic, invisibility (self only)'], ['1/day', 'suggestion']]],
            [5, [['At will', `${TELEPORT}, major image`], ['3/day', 'hold person, suggestion']]],
            [10, [['At will', `dispel magic, ${TELEPORT}, major image`], ['3/day', 'fireball, hold person, wall of fire'],
                ['1/day', 'charm monster']]]
        ],
        angel: [
            [0, [['Constant', 'protection from evil'], ['At will', 'detect evil, light'], ['1/day', 'bless, cure light wounds']]],
            [5, [['Constant', 'protection from evil'], ['At will', 'aid, continual flame, detect evil'],
                ['3/day', 'cure serious wounds, remove disease'], ['1/day', 'holy smite']]],
            [10, [['Constant', 'protection from evil'], ['At will', `continual flame, detect evil, dispel magic, ${TELEPORT}`],
                ['3/day', 'cure serious wounds, holy smite, remove curse'], ['1/day', 'blade barrier, heal']]]
        ]
    };
    const slaSet = (kind, crNum) => {
        const tiers = SLA_SETS[kind] || [];
        const hit = tiers.filter(([min]) => crNum >= min).pop();
        return hit ? hit[1].map(([freq, spells]) => ({ freq, spells })) : [];
    };
    const outsiderDr = (crNum, what) => (crNum >= 10 ? `10/${what}` : crNum >= 5 ? `5/${what}` : '');
    const outsiderSize = crNum => (crNum >= 10 ? 'Large' : 'Medium');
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
        troop: 'A troop is a group of Medium or smaller creatures that fights as a single creature in a 20-foot square, with one pool of hit points, one Armor Class and one set of saving throws. It attacks with its troop attack, dealing the listed damage automatically instead of making attack rolls. Reduced to 0 hit points, the troop breaks up. See the troop subtype rules (Bestiary 6) for its full list of traits.',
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
        fey: {
            label: 'Fey', words: ['fey', 'sprite', 'pixie', 'nymph', 'dryad', 'satyr', 'faerie', 'fairy', 'nixie', 'gremlin', 'redcap', 'korred'],
            make(ctx) {
                return {
                    type: 'Fey', subtypes: [], size: ctx.crNum >= 8 ? 'Medium' : 'Small', abil: [8, 17, 12, 12, 13, 16],
                    dexAttack: true, speed: '30 ft.', senses: [['low-light vision', '']],
                    dr: outsiderDr(ctx.crNum, 'cold iron'), good: ['ref', 'will'], slas: slaSet('fey', ctx.crNum),
                    attack: c => `dagger ${sign(c.atk)} (${c.dice}${c.strDmg ? sign(c.strDmg) : ''}/19-20)`,
                    alignment: 'CN', languages: 'Common, Sylvan', org: 'solitary, pair, or band (3-6)'
                };
            }
        },
        demon: {
            label: 'Demon', words: ['demon', 'abyssal', 'babau', 'vrock', 'hezrou', 'glabrezu', 'nalfeshnee', 'marilith', 'balor', 'quasit', 'dretch'],
            make(ctx) {
                return {
                    type: 'Outsider', subtypes: ['chaotic', 'demon', 'evil', 'extraplanar'], size: outsiderSize(ctx.crNum),
                    abil: [17, 13, 16, 8, 12, 13], speed: '30 ft.', senses: [['darkvision', '60 ft.']],
                    immune: ['electricity', 'poison'], resist: 'acid 10, cold 10, fire 10', dr: outsiderDr(ctx.crNum, 'cold iron or good'),
                    sr: ctx.crNum >= 5, good: ['fort', 'will'], attacks: 2, slas: slaSet('demon', ctx.crNum),
                    attack: c => `2 claws ${sign(c.atk)} (${c.dice}${sign(c.strDmg)})`,
                    alignment: 'CE', languages: 'Abyssal, Celestial, Draconic; telepathy 100 ft.', org: 'solitary, pair, or gang (3-6)'
                };
            }
        },
        devil: {
            label: 'Devil', words: ['devil', 'barbazu', 'erinyes', 'osyluth', 'cornugon', 'gelugon', 'hamatula'],
            make(ctx) {
                return {
                    type: 'Outsider', subtypes: ['devil', 'evil', 'extraplanar', 'lawful'], size: outsiderSize(ctx.crNum),
                    abil: [16, 15, 14, 12, 13, 14], speed: '30 ft.', senses: [['darkvision', '60 ft.'], ['see in darkness', '']],
                    immune: ['fire', 'poison'], resist: 'acid 10, cold 10', dr: outsiderDr(ctx.crNum, 'good'),
                    sr: ctx.crNum >= 5, good: ['fort', 'will'], attacks: 2, slas: slaSet('devil', ctx.crNum),
                    attack: c => `2 claws ${sign(c.atk)} (${c.dice}${sign(c.strDmg)})`,
                    alignment: 'LE', languages: 'Celestial, Draconic, Infernal; telepathy 100 ft.', org: 'solitary, pair, or team (3-5)'
                };
            }
        },
        angel: {
            label: 'Angel', words: ['angel', 'deva', 'planetar', 'solar', 'cassisian'],
            make(ctx) {
                return {
                    type: 'Outsider', subtypes: ['angel', 'extraplanar', 'good'], size: outsiderSize(ctx.crNum),
                    abil: [15, 15, 14, 14, 17, 16], speed: '30 ft., fly 60 ft. (good)', senses: [['darkvision', '60 ft.'], ['low-light vision', '']],
                    immune: ['acid', 'cold', 'petrification'], resist: 'electricity 10, fire 10', dr: outsiderDr(ctx.crNum, 'evil'),
                    sr: ctx.crNum >= 5, good: ['fort', 'will'], attacks: 2, slas: slaSet('angel', ctx.crNum),
                    attack: c => `2 slams ${sign(c.atk)} (${c.dice}${sign(c.strDmg)})`,
                    alignment: 'NG', languages: 'Celestial, Draconic, Infernal; truespeech', org: 'solitary, pair, or squad (3-6)'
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
            // Charisma drives undead hit points and spell-like ability DCs, so it grows with CR there
            cha: ch === '-' ? '-' : ch + (K.type === 'Undead' || (K.slas && K.slas.length) ? step : 0)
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
        const sr = K.sr ? String(Math.floor(crNum) + 11) : '';

        const basic = {
            stat_type: 'monster',
            'in-name': name, 'in-cr': cr, 'in-mr': '', 'in-xp': XP[cr], 'in-visibility': 'public',
            'in-alignment': K.alignment, 'in-size': K.size, 'in-type': K.type,
            'in-template-select': '', 'in-template-applied': '', 'in-init-extra': '0',
            'in-str': String(abil.str), 'in-dex': String(abil.dex), 'in-con': String(abil.con),
            'in-int': String(abil.int), 'in-wis': String(abil.wis), 'in-cha': String(abil.cha),
            'in-hd-amount': String(hd), 'in-hd-size': String(rules.die), 'in-hp-extra': String(hpExtra > 5 ? hpExtra : 0),
            'in-ac-natural': String(natural), 'in-ac-deflection': String(deflection),
            'in-ac-armor': String(armorBonus), 'in-armor-name': armorName,
            'in-fort': sign(saves.fort), 'in-ref': sign(saves.ref), 'in-will': sign(saves.will),
            'in-def-abilities': (K.defensive || []).join(', '), 'in-dr': K.dr || '', 'in-sr': sr,
            'in-immune': (K.immune || []).join(', '), 'in-resist': K.resist || '', 'in-weaknesses': weak.join(', '),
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
                skills: [], slas: (K.slas || []).slice(),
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
        if (!CR_TABLE[cr]) {
            // data/cr_table.json still loading: create as soon as it is there
            status.textContent = 'Loading the CR table...';
            crTableReady.then(() => { if (CR_TABLE[cr]) create(); else status.textContent = 'The CR table could not be loaded.'; });
            return null;
        }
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

    window.PMDBQuickMonster = { kinds: KINDS, slaSets: SLA_SETS, parseLine, build, create, ready: crTableReady, crTable: CR_TABLE };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
