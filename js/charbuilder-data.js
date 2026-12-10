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
