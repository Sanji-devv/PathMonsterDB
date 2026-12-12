// Centralized state management for Pathfinder Master Sheet

// Shared loader for the static reference data (/data/*.json). Several modules
// need the same files (armor, weapons, spells...); each file is now downloaded
// and parsed once per page. Repeat visits are answered by the browser's HTTP
// cache (the server sends ETags, an unchanged file costs a 304 with no body).
window.PMDBData = window.PMDBData || (function () {
    const memo = new Map();
    function json(url) {
        if (!memo.has(url)) {
            const p = fetch(url).then(r => {
                if (!r.ok) throw new Error(url + ' -> HTTP ' + r.status);
                return r.json();
            });
            p.catch(() => memo.delete(url)); // a failed load may be retried later
            memo.set(url, p);
        }
        return memo.get(url);
    }
    // Run non-urgent work once the page is idle (big files such as spells.json).
    function whenIdle(fn, timeout) {
        if ('requestIdleCallback' in window) requestIdleCallback(() => fn(), { timeout: timeout || 2500 });
        else setTimeout(fn, 300);
    }
    return { json, whenIdle };
})();

window.CharacterState = {
    spells: [],
    inventory: {
        weapons: [],
        armor: [],
        wondrous: [],
        magicItems: []
    },
    activeFeats: [],
    activeBuffs: [],

    // Helper methods for Spells
    addSpell(spellName) {
        if (!this.spells.includes(spellName)) {
            this.spells.push(spellName);
            this.notifyUpdate();
        }
    },
    removeSpell(spellName) {
        this.spells = this.spells.filter(s => s !== spellName);
        this.notifyUpdate();
    },
    
    // Helper methods for Gear & Magic Items
    addGear(item, type) {
        if (this.inventory[type]) {
            this.inventory[type].push(item);
            this.notifyUpdate();
        }
    },

    equipMagicItem(item) {
        if (!item || !item.name) return;
        if (!Array.isArray(this.inventory.magicItems)) {
            this.inventory.magicItems = [];
        }
        // If same slot (except rings which allow 2, or slotless), replace or add
        const slot = item.slot || 'Wondrous';
        if (slot !== 'Ring' && slot !== 'Slotless') {
            this.inventory.magicItems = this.inventory.magicItems.filter(i => (i.slot || '') !== slot);
        } else if (slot === 'Ring') {
            const existingRings = this.inventory.magicItems.filter(i => i.slot === 'Ring');
            if (existingRings.length >= 2) {
                // remove the first ring
                const firstIdx = this.inventory.magicItems.findIndex(i => i.slot === 'Ring');
                if (firstIdx !== -1) this.inventory.magicItems.splice(firstIdx, 1);
            }
        }
        // Avoid exact duplicates
        this.inventory.magicItems = this.inventory.magicItems.filter(i => i.name.toLowerCase() !== item.name.toLowerCase());
        this.inventory.magicItems.push(item);
        this.notifyUpdate();
    },

    unequipMagicItem(itemName) {
        if (!Array.isArray(this.inventory.magicItems)) return;
        this.inventory.magicItems = this.inventory.magicItems.filter(i => i.name.toLowerCase() !== itemName.toLowerCase());
        this.notifyUpdate();
    },

    getMagicItemModifiers() {
        const mods = {
            ac_natural: 0,
            ac_deflection: 0,
            ac_armor: 0,
            saves_resistance: 0,
            fort_resistance: 0,
            ref_resistance: 0,
            will_resistance: 0,
            str: 0,
            dex: 0,
            con: 0,
            int: 0,
            wis: 0,
            cha: 0
        };

        if (!Array.isArray(this.inventory.magicItems)) return mods;

        this.inventory.magicItems.forEach(item => {
            if (!item || !item.modifiers) return;
            const m = item.modifiers;
            // Pathfinder 1e stacking rules: enhancement/deflection/resistance bonuses don't stack with bonuses of same type, take highest
            if (m.ac_natural) mods.ac_natural = Math.max(mods.ac_natural, m.ac_natural);
            if (m.ac_deflection) mods.ac_deflection = Math.max(mods.ac_deflection, m.ac_deflection);
            if (m.ac_armor) mods.ac_armor = Math.max(mods.ac_armor, m.ac_armor);
            if (m.saves_resistance) mods.saves_resistance = Math.max(mods.saves_resistance, m.saves_resistance);
            if (m.fort_resistance) mods.fort_resistance = Math.max(mods.fort_resistance, m.fort_resistance);
            if (m.ref_resistance) mods.ref_resistance = Math.max(mods.ref_resistance, m.ref_resistance);
            if (m.will_resistance) mods.will_resistance = Math.max(mods.will_resistance, m.will_resistance);
            if (m.str) mods.str = Math.max(mods.str, m.str);
            if (m.dex) mods.dex = Math.max(mods.dex, m.dex);
            if (m.con) mods.con = Math.max(mods.con, m.con);
            if (m.int) mods.int = Math.max(mods.int, m.int);
            if (m.wis) mods.wis = Math.max(mods.wis, m.wis);
            if (m.cha) mods.cha = Math.max(mods.cha, m.cha);
        });

        return mods;
    },

    notifyUpdate() {
        if (typeof window.updatePreview === 'function') {
            window.updatePreview();
        }
        if (typeof window.renderEquippedMagicItems === 'function') {
            window.renderEquippedMagicItems();
        }
        if (typeof window.updateGearDisplay === 'function') {
            window.updateGearDisplay();
        }
        if (typeof window.renderActiveSpells === 'function') {
            window.renderActiveSpells();
        }
    }
};

// Global Monster to Form State Converter
window.buildEditorStateFromMonster = function(m) {
    if (!m) return null;
    const state = {
        basic: {
            'in-name': m.Name || m.name || 'Unknown Creature',
            'in-cr': m.CR || m.cr || '1',
            'in-mr': parseInt(m.MR, 10) > 0 ? String(parseInt(m.MR, 10)) : '',
            'in-xp': m.XP || m.xp || '400',
            'in-alignment': 'N',
            'in-size': 'Medium',
            'in-type': 'Humanoid',
            'in-type-full': '',
            'in-aura': m.Aura || m.aura || '',
            'in-speed': m.Speed || m.speed || '30 ft.',
            'in-space': '5 ft.',
            'in-reach': '5 ft.',
            'in-str': m.Str !== undefined ? String(m.Str) : '10',
            'in-dex': m.Dex !== undefined ? String(m.Dex) : '10',
            'in-con': m.Con !== undefined ? String(m.Con) : '10',
            'in-int': m.Int !== undefined ? String(m.Int) : '10',
            'in-wis': m.Wis !== undefined ? String(m.Wis) : '10',
            'in-cha': m.Cha !== undefined ? String(m.Cha) : '10',
            'in-bab': '1',
            'in-cmb-extra': '0',
            'in-cmd-extra': '0',
            'in-init-extra': '0',
            'in-hd-amount': '1',
            'in-hd-dice': '',
            'in-hd-size': '8',
            'in-fort': '+0',
            'in-ref': '+0',
            'in-will': '+0',
            'in-ac-armor': '0',
            'in-ac-shield': '0',
            'in-ac-natural': '0',
            'in-ac-deflection': '0',
            'in-ac-dodge': '0',
            'in-armor-name': '',
            'in-shield-name': '',
            'in-def-abilities': m.DefensiveAbilities || m.def_abilities || '',
            'in-dr': m.DR || m.dr || '',
            'in-immune': m.Immune || m.immune || '',
            'in-resist': m.Resist || m.resist || '',
            'in-weaknesses': m.Weaknesses || m.weaknesses || '',
            'in-sr': m.SR || m.sr || '',
            'in-special-attacks': m.SpecialAttacks || m.special_attacks || '',
            'in-feats': m.Feats || m.feats || '',
            // printed numbers of this stat block already count these feats (js/mechanics.js)
            'in-feats-baseline': m.Feats || m.feats || '',
            'in-combat-options': '',
            'in-special-attacks-live': '',
            'in-skills': m.Skills || m.skills || '',
            'in-languages': m.Languages || m.languages || '',
            'in-sq': m.SQ || m.sq || '',
            'in-gear': '',
            'in-environment': m.Environment || m.environment || '',
            'in-organization': m.Organization || m.organization || '',
            'in-treasure': m.Treasure || m.treasure || '',
            'in-sla-cl': '',
            'in-spell-class': '',
            'in-spell-cl': '1'
        },
        html: {},
        dynamic: {
            subtypes: [],
            senses: [],
            skills: [],
            slas: [],
            abilities: [],
            melee: [],
            ranged: [],
            magic_items: [],
            spells: []
        }
    };

    const validTypes = [
        "Aberration", "Animal", "Construct", "Dragon", "Fey", "Humanoid",
        "Magical Beast", "Monstrous Humanoid", "Ooze", "Outsider", "Plant", "Undead", "Vermin"
    ];

    // 1. Creature Type
    if (m.Type || m.type) {
        const rawType = String(m.Type || m.type).trim().toLowerCase();
        const matchedType = validTypes.find(t => t.toLowerCase() === rawType);
        if (matchedType) {
            state.basic['in-type'] = matchedType;
        } else {
            state.basic['in-type'] = rawType.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
        }
    } else {
        const nLower = (m.Name || m.name || '').toLowerCase();
        if (/undead|lich|ghost|wight|vampire|skeleton|zombie|mummy|wraith|spectre|ghoul/i.test(nLower)) {
            state.basic['in-type'] = 'Undead';
        } else if (/dragon|wyrm|drake|wyvern/i.test(nLower)) {
            state.basic['in-type'] = 'Dragon';
        } else if (/construct|golem|clockwork|robot|automaton|animated/i.test(nLower)) {
            state.basic['in-type'] = 'Construct';
        } else if (/elemental|demon|devil|angel|archon|azata|daemon|oni|div/i.test(nLower)) {
            state.basic['in-type'] = 'Outsider';
        } else if (/plant|treant|fungus|shambler|vine/i.test(nLower)) {
            state.basic['in-type'] = 'Plant';
        } else if (/ooze|pudding|jelly|slime|cube/i.test(nLower)) {
            state.basic['in-type'] = 'Ooze';
        } else if (/beast|hydra|chimera|basilisk|manticore|griffon|pegasus/i.test(nLower)) {
            state.basic['in-type'] = 'Magical Beast';
        } else {
            state.basic['in-type'] = 'Humanoid';
        }
    }

    // 2. Alignment
    const validAligns = ["LG", "NG", "CG", "LN", "N", "CN", "LE", "NE", "CE"];
    if ((m.Alignment || m.alignment) && validAligns.includes(String(m.Alignment || m.alignment).trim().toUpperCase())) {
        state.basic['in-alignment'] = String(m.Alignment || m.alignment).trim().toUpperCase();
    } else {
        state.basic['in-alignment'] = 'N';
    }

    // 3. Size
    const validSizes = ["Fine", "Diminutive", "Tiny", "Small", "Medium", "Large", "Huge", "Gargantuan", "Colossal"];
    if (m.Size || m.size) {
        const rawSize = String(m.Size || m.size).trim().toLowerCase();
        const matchedSize = validSizes.find(s => s.toLowerCase() === rawSize);
        if (matchedSize) state.basic['in-size'] = matchedSize;
    } else {
        const nLower = (m.Name || m.name || '').toLowerCase();
        if (nLower.includes('giant') || nLower.includes('large')) state.basic['in-size'] = 'Large';
        else if (nLower.includes('huge')) state.basic['in-size'] = 'Huge';
        else if (nLower.includes('gargantuan')) state.basic['in-size'] = 'Gargantuan';
        else if (nLower.includes('colossal')) state.basic['in-size'] = 'Colossal';
        else if (nLower.includes('small')) state.basic['in-size'] = 'Small';
        else if (nLower.includes('tiny')) state.basic['in-size'] = 'Tiny';
        else state.basic['in-size'] = 'Medium';
    }

    // 4. Space & Reach
    if (m.Space || m.space) state.basic['in-space'] = String(m.Space || m.space).includes('ft') ? String(m.Space || m.space) : (m.Space || m.space) + ' ft.';
    if (m.Reach || m.reach) state.basic['in-reach'] = String(m.Reach || m.reach).includes('ft') ? String(m.Reach || m.reach) : (m.Reach || m.reach) + ' ft.';

    // 5. Subtypes
    for (let i = 1; i <= 6; i++) {
        if (m[`subtype${i}`]) state.dynamic.subtypes.push(m[`subtype${i}`]);
    }

    // 6. Senses
    if (m.Senses || m.senses) {
        let parts = String(m.Senses || m.senses).split(/,(?![^\(]*\))/);
        parts.forEach(part => {
            part = part.trim();
            if (!part) return;
            const match = part.match(/^(.*?)(\d+.*)?$/);
            if (match) {
                state.dynamic.senses.push({
                    name: match[1].trim(),
                    dist: match[2] ? match[2].trim() : ''
                });
            } else {
                state.dynamic.senses.push({ name: part, dist: '' });
            }
        });
    }

    // 7. Armor & Shield Gear Resolution
    const armorBonusMap = {
        'Padded': 1, 'Leather': 2, 'Studded Leather': 3, 'Chain Shirt': 4, 'Mithral Chain Shirt': 4,
        'Hide': 4, 'Scale Mail': 5, 'Chainmail': 6, 'Breastplate': 6, 'Mithral Breastplate': 6,
        'Splint Mail': 7, 'Banded Mail': 7, 'Half-Plate': 8, 'Full Plate': 9, 'Mithral Full Plate': 9
    };
    const shieldBonusMap = {
        'Buckler': 1, 'Light Wooden Shield': 1, 'Light Steel Shield': 1,
        'Heavy Wooden Shield': 2, 'Heavy Steel Shield': 2, 'Tower Shield': 4
    };

    const allGearStr = [m.Gear, m.Treasure, m.OtherGear].filter(Boolean).join(' ');
    state.basic['in-gear'] = allGearStr;

    if (allGearStr) {
        const gearLower = allGearStr.toLowerCase();
        if (gearLower.includes('mithral full plate')) state.basic['in-armor-name'] = 'Mithral Full Plate';
        else if (gearLower.includes('full plate')) state.basic['in-armor-name'] = 'Full Plate';
        else if (gearLower.includes('mithral breastplate')) state.basic['in-armor-name'] = 'Mithral Breastplate';
        else if (gearLower.includes('breastplate')) state.basic['in-armor-name'] = 'Breastplate';
        else if (gearLower.includes('mithral chain shirt')) state.basic['in-armor-name'] = 'Mithral Chain Shirt';
        else if (gearLower.includes('chain shirt')) state.basic['in-armor-name'] = 'Chain Shirt';
        else if (gearLower.includes('chainmail')) state.basic['in-armor-name'] = 'Chainmail';
        else if (gearLower.includes('half-plate') || gearLower.includes('half plate')) state.basic['in-armor-name'] = 'Half-Plate';
        else if (gearLower.includes('splint mail')) state.basic['in-armor-name'] = 'Splint Mail';
        else if (gearLower.includes('banded mail')) state.basic['in-armor-name'] = 'Banded Mail';
        else if (gearLower.includes('scale mail')) state.basic['in-armor-name'] = 'Scale Mail';
        else if (gearLower.includes('studded leather')) state.basic['in-armor-name'] = 'Studded Leather';
        else if (gearLower.includes('hide')) state.basic['in-armor-name'] = 'Hide';
        else if (gearLower.includes('leather')) state.basic['in-armor-name'] = 'Leather';
        else if (gearLower.includes('padded')) state.basic['in-armor-name'] = 'Padded';

        if (gearLower.includes('tower shield')) state.basic['in-shield-name'] = 'Tower Shield';
        else if (gearLower.includes('buckler')) state.basic['in-shield-name'] = 'Buckler';
        else if (gearLower.includes('heavy steel shield')) state.basic['in-shield-name'] = 'Heavy Steel Shield';
        else if (gearLower.includes('heavy wooden shield')) state.basic['in-shield-name'] = 'Heavy Wooden Shield';
        else if (gearLower.includes('heavy shield')) state.basic['in-shield-name'] = 'Heavy Steel Shield';
        else if (gearLower.includes('light steel shield')) state.basic['in-shield-name'] = 'Light Steel Shield';
        else if (gearLower.includes('light wooden shield')) state.basic['in-shield-name'] = 'Light Wooden Shield';
        else if (gearLower.includes('light shield')) state.basic['in-shield-name'] = 'Light Steel Shield';

        if (state.basic['in-armor-name'] || state.basic['in-shield-name']) {
            const parts = allGearStr.split(/[,;]\s*/).map(s => s.trim()).filter(Boolean);
            const armLow = (state.basic['in-armor-name'] || '').toLowerCase();
            const shLow = (state.basic['in-shield-name'] || '').toLowerCase();
            state.basic['in-gear'] = parts.filter(p => {
                const pLow = p.toLowerCase();
                if (armLow && (pLow === armLow || pLow.includes(armLow) || armLow.includes(pLow))) return false;
                if (shLow && (pLow === shLow || pLow.includes(shLow) || shLow.includes(pLow))) return false;
                return true;
            }).join(', ');
        }
    }

    let acArmorBonus = 0;
    let acShieldBonus = 0;
    if (state.basic['in-armor-name'] && armorBonusMap[state.basic['in-armor-name']]) {
        acArmorBonus = armorBonusMap[state.basic['in-armor-name']];
        state.basic['in-ac-armor'] = acArmorBonus.toString();
    }
    if (state.basic['in-shield-name'] && shieldBonusMap[state.basic['in-shield-name']]) {
        acShieldBonus = shieldBonusMap[state.basic['in-shield-name']];
        state.basic['in-ac-shield'] = acShieldBonus.toString();
    }

    // 8. AC Breakdown & Natural Armor Back-Calculation
    const acStr = String(m.AC || m.ac || m['in-ac'] || '') + ' ' + String(m.AC_Mods || '');
    const armMatch = acStr.match(/[+\-]?(\d+)\s+armor/i);
    const shMatch = acStr.match(/[+\-]?(\d+)\s+shield/i);
    const natMatch = acStr.match(/[+\-]?(\d+)\s+natural/i);
    const defMatch = acStr.match(/[+\-]?(\d+)\s+deflection/i);
    const dogMatch = acStr.match(/[+\-]?(\d+)\s+dodge/i);

    if (armMatch) {
        acArmorBonus = parseInt(armMatch[1]) || 0;
        state.basic['in-ac-armor'] = acArmorBonus.toString();
    }
    if (shMatch) {
        acShieldBonus = parseInt(shMatch[1]) || 0;
        state.basic['in-ac-shield'] = acShieldBonus.toString();
    }

    let acDefBonus = 0;
    if (defMatch) {
        acDefBonus = parseInt(defMatch[1]) || 0;
        state.basic['in-ac-deflection'] = acDefBonus.toString();
    }

    let acDodgeBonus = 0;
    if (dogMatch) {
        acDodgeBonus = parseInt(dogMatch[1]) || 0;
        state.basic['in-ac-dodge'] = acDodgeBonus.toString();
    }

    let acTotal = parseInt(m.AC || m.ac) || 10;
    let dexMod = Math.floor(((parseInt(m.Dex || m.dex) || 10) - 10) / 2);
    let sizeMod = 0;
    let sz = state.basic['in-size'].toLowerCase();
    if (sz === 'small') sizeMod = 1;
    if (sz === 'tiny') sizeMod = 2;
    if (sz === 'diminutive') sizeMod = 4;
    if (sz === 'fine') sizeMod = 8;
    if (sz === 'large') sizeMod = -1;
    if (sz === 'huge') sizeMod = -2;
    if (sz === 'gargantuan') sizeMod = -4;
    if (sz === 'colossal') sizeMod = -8;

    const defAbsLower = String(m.DefensiveAbilities || m.def_abilities || state.basic['in-def-abilities'] || '').toLowerCase();
    const typeLower = String(m.Type || m.type || state.basic['in-type'] || '').toLowerCase();
    const isCreatureIncorporeal = state.dynamic.subtypes.map(s => String(s).toLowerCase()).includes('incorporeal') ||
        /\bincorporeal\b/.test(defAbsLower) ||
        typeLower.includes('incorporeal');

    if (natMatch) {
        state.basic['in-ac-natural'] = (parseInt(natMatch[1]) || 0).toString();
    } else if (isCreatureIncorporeal) {
        state.basic['in-ac-natural'] = '0';
        if (!defMatch) {
            const chaVal = parseInt(m.Cha || m.cha || state.basic['in-cha']) || 10;
            const chaMod = Math.floor((chaVal - 10) / 2);
            const incorpDef = Math.max(1, chaMod);
            state.basic['in-ac-deflection'] = incorpDef.toString();
        }
    } else {
        let calculatedNatArmor = Math.max(0, acTotal - 10 - dexMod - sizeMod - acArmorBonus - acShieldBonus - acDefBonus - acDodgeBonus);
        state.basic['in-ac-natural'] = calculatedNatArmor.toString();
    }

    // 9. HD & HP
    let hdAmount = 1;
    if (m.HD || m.hd) {
        const hdStr = String(m.HD || m.hd);
        const allDiceMatches = [...hdStr.matchAll(/(\d+)d(\d+)/gi)];
        if (allDiceMatches.length > 0) {
            let totalDiceCount = 0;
            let primaryDieSize = allDiceMatches[0][2];
            allDiceMatches.forEach(match => {
                totalDiceCount += parseInt(match[1]) || 0;
            });
            hdAmount = totalDiceCount || 1;
            state.basic['in-hd-amount'] = hdAmount.toString();
            state.basic['in-hd-size'] = primaryDieSize || '8';
        }
    } else if (m.HP || m.hp) {
        let hpVal = parseInt(m.HP || m.hp) || 20;
        hdAmount = Math.max(1, Math.round(hpVal / 4.5));
        state.basic['in-hd-amount'] = hdAmount.toString();
        state.basic['in-hd-size'] = '8';
    }

    // 10. Saves
    const formatS = (val) => {
        if (val === undefined || val === null || val === '') return '+0';
        const s = String(val).trim();
        if (s.startsWith('+') || s.startsWith('-')) return s;
        return (parseFloat(s) >= 0 ? "+" : "") + s;
    };
    state.basic['in-fort'] = formatS(m.Fort || m.fort);
    state.basic['in-ref'] = formatS(m.Ref || m.ref);
    state.basic['in-will'] = formatS(m.Will || m.will);

    // 11. Melee & Ranged
    // One row per attack; a row that follows " or " is an alternative full attack
    // (join: 'or'), so "greatclub ... or 2 slams ..." keeps its meaning in the preview.
    function splitAttacks(str) {
        if (!str) return [];
        const parts = String(str).split(/(,(?![^\(\)]*\))|\s+or\s+(?![^\(\)]*\)))/g);
        const out = [];
        let join = '';
        parts.forEach((p, i) => {
            if (i % 2 === 1) { if (p && !/^,/.test(p)) join = 'or'; return; }
            const text = (p || '').trim();
            if (!text) return;
            out.push(join === 'or' && out.length ? { mode: 'raw', rawText: text, join: 'or' } : { mode: 'raw', rawText: text });
            join = '';
        });
        return out;
    }

    if ((m.Melee || m.melee) && String(m.Melee || m.melee).trim()) {
        splitAttacks(m.Melee || m.melee).forEach(atk => state.dynamic.melee.push(atk));
    }
    if ((m.Ranged || m.ranged) && String(m.Ranged || m.ranged).trim()) {
        splitAttacks(m.Ranged || m.ranged).forEach(atk => state.dynamic.ranged.push(atk));
    }

    // 12. Special Abilities
    if (m.dynamic && m.dynamic.abilities && Array.isArray(m.dynamic.abilities) && m.dynamic.abilities.length > 0) {
        m.dynamic.abilities.forEach(ab => {
            state.dynamic.abilities.push({ name: ab.name || 'Special Ability', desc: ab.desc || ab.name || '' });
        });
    } else if (m['Special Abilities'] || m.SpecialAbilities || m.special_abilities) {
        let lines = String(m['Special Abilities'] || m.SpecialAbilities || m.special_abilities).split('\n');
        let currentName = '';
        let currentDesc = [];

        lines.forEach(line => {
            line = line.trim();
            if (!line) return;
            const match = line.match(/^([A-Za-z0-9\s\-\'\’]+?\s*\((?:Su|Ex|Sp)\))\s*(.*)/i);
            if (match) {
                if (currentName) {
                    state.dynamic.abilities.push({ name: currentName, desc: currentDesc.join('<br><br>') });
                }
                currentName = match[1].trim();
                currentDesc = [];
                const remainingDesc = match[2].trim();
                if (remainingDesc) currentDesc.push(remainingDesc);
            } else {
                if (!currentName) currentName = "Special Ability";
                currentDesc.push(line);
            }
        });
        if (currentName) {
            state.dynamic.abilities.push({ name: currentName, desc: currentDesc.join('<br><br>') });
        }
    } else if (m.SpecialAttacks || m.special_attacks) {
        let sas = [];
        let current = '';
        let depth = 0;
        const saStr = String(m.SpecialAttacks || m.special_attacks);
        for (let i = 0; i < saStr.length; i++) {
            let c = saStr[i];
            if (c === '(') depth++;
            if (c === ')') depth--;
            if (c === ',' && depth === 0) {
                sas.push(current.trim());
                current = '';
            } else {
                current += c;
            }
        }
        if (current) sas.push(current.trim());

        sas.forEach(sa => {
            sa = sa.trim();
            if (!sa) return;
            const saName = sa.charAt(0).toUpperCase() + sa.slice(1);
            state.dynamic.abilities.push({ name: saName, desc: saName });
        });
    }

    // 13. Spell-Like Abilities & Spells
    if (m.SpellLikeAbilities || m.spell_like_abilities) {
        let lines = String(m.SpellLikeAbilities || m.spell_like_abilities).split('\n');
        const reHeader = /^(?:Spell-Like|Spells Prepared|Spells Known|\(?CL\s+)/i;
        const reFreq = /^((?:\d+\/(?:day|week|month|year)|at\s*will|constant|\d+(?:st|nd|rd|th)\s*\([^)]*\)|\d+(?:st|nd|rd|th)|\d+\s*\(at\s*will\)))\s*[\—\–\-\ufffd\:]\s*(.*)$/i;

        lines.forEach(line => {
            line = line.trim();
            if (!line) return;

            const clMatch = line.match(/\((CL\s+[^\)]+)\)/i);
            if (clMatch && !state.basic['in-sla-cl']) {
                state.basic['in-sla-cl'] = clMatch[1];
            }

            if (reHeader.test(line)) {
                state.dynamic.slas.push({ freq: '', spells: line });
            } else {
                const freqMatch = line.match(reFreq);
                if (freqMatch) {
                    state.dynamic.slas.push({ freq: freqMatch[1].trim(), spells: freqMatch[2].trim() });
                } else {
                    const dashMatch = line.match(/[\—\–\ufffd]/);
                    if (dashMatch) {
                        state.dynamic.slas.push({
                            freq: line.substring(0, dashMatch.index).trim(),
                            spells: line.substring(dashMatch.index + 1).trim()
                        });
                    } else {
                        state.dynamic.slas.push({ freq: '', spells: line });
                    }
                }
            }
        });
    }

    // 14. Auto-Calculate BAB
    let typeValStr = state.basic['in-type'] || 'Humanoid';
    const typeBabMap = {
        "Aberration": 0.75, "Animal": 0.75, "Construct": 1.0,
        "Dragon": 1.0, "Fey": 0.5, "Humanoid": 0.75,
        "Magical Beast": 1.0, "Monstrous Humanoid": 1.0,
        "Ooze": 0.75, "Outsider": 1.0, "Plant": 0.75,
        "Undead": 0.75, "Vermin": 0.75
    };
    let babMult = typeBabMap[typeValStr] || 0.75;
    let calculatedBab = Math.max(1, Math.floor(hdAmount * babMult));
    // #in-bab is a number input: "+7" would be rejected there and read as 0, so store a plain integer.
    const writtenBab = parseInt(String(m.BaseAtk || m.BaseAttack || '').replace(/\s+/g, ''), 10);
    state.basic['in-bab'] = Number.isFinite(writtenBab) ? String(writtenBab) : calculatedBab.toString();

    // 15. Skills
    if (m.Skills || m.skills) {
        let skillParts = String(m.Skills || m.skills).split(/,(?![^\(]*\))/);
        skillParts.forEach(s => {
            let match = s.trim().match(/^(.*?)\s+([+-]\d+)$/);
            if (match) {
                state.dynamic.skills.push({ name: match[1].trim(), mod: parseInt(match[2]) });
            } else {
                state.dynamic.skills.push({ name: s.trim(), mod: 0 });
            }
        });
    }

    // 16. Monster vs NPC Flag
    const nameMatch = (m.Name || m.name || '').match(/^(.*?)\s*\(([^)]+)\)$/);
    const parsedCleanName = nameMatch ? nameMatch[1].trim() : (m.Name || m.name || 'Unknown Creature');
    const parsedRaceClass = nameMatch ? nameMatch[2].trim() : '';

    const isNpc = m.CharacterFlag === "1" || m.CharacterFlag === 1 ||
        (m.URL && m.URL.includes('/npc-s/')) ||
        Boolean(m.Class1) || Boolean(m.Class) || Boolean(parsedRaceClass) ||
        /cleric|wizard|fighter|rogue|paladin|ranger|bard|druid|sorcerer|monk|necromancer|alchemist|inquisitor|magus|cavalier|gunslinger|witch|oracle|summoner|aristocrat|adept|expert|warrior/i.test(m.Name || m.name || '');

    if (isNpc) {
        state.basic.stat_type = 'npc';
        const cls = m.Class1 || m.Class || '';
        const lvl = m.Class1_Lvl || '';
        if (cls) {
            state.basic['in-type-full'] = lvl ? `${cls} ${lvl}` : cls;
        } else if (parsedRaceClass) {
            state.basic['in-type-full'] = parsedRaceClass;
        } else {
            state.basic['in-type-full'] = m.Race || 'Humanoid';
        }
        if (nameMatch) {
            state.basic['in-name'] = parsedCleanName;
        }
    } else {
        state.basic.stat_type = 'monster';
        state.basic['in-type-full'] = '';
    }

    // 17. Magic Items
    if (m.OriginalState && m.OriginalState.dynamic && Array.isArray(m.OriginalState.dynamic.magic_items)) {
        state.dynamic.magic_items = m.OriginalState.dynamic.magic_items;
    } else if (allGearStr) {
        state.dynamic.magic_items = [];
        const gearParts = allGearStr.split(/[,;]\s*/);
        gearParts.forEach(part => {
            const pLower = part.trim().toLowerCase();
            if (pLower.includes('amulet of natural armor') || pLower.includes('ring of protection') || pLower.includes('cloak of resistance') || pLower.includes('belt of ') || pLower.includes('headband of ') || pLower.includes('bracers of armor') || pLower.includes('boots of speed') || pLower.includes('ring of invisibility') || pLower.includes('eyes of the eagle') || pLower.includes('goggles of night') || pLower.includes('gauntlets of ogre power')) {
                let matched = null;
                if (window.allMagicItemsDB) {
                    matched = window.allMagicItemsDB.find(mi => pLower.includes(mi.name.toLowerCase()));
                }
                if (matched) {
                    state.dynamic.magic_items.push(matched);
                } else {
                    state.dynamic.magic_items.push({ name: part.trim(), slot: 'Wondrous', description: part.trim() });
                }
            }
        });
    }

    // 18. Spells and Spellcasting Data
    const rawSpells = (m.OriginalState && m.OriginalState.basic && m.OriginalState.basic['in-spells-data']) ||
        (m.OriginalState && m.OriginalState.dynamic && m.OriginalState.dynamic.spells) ||
        (m.OriginalState && m.OriginalState.basic && m.OriginalState.basic['in-spells']);

    if (rawSpells) {
        state.basic['in-spell-class'] = m.OriginalState?.basic?.['in-spell-class'] || '';
        state.basic['in-spell-cl'] = m.OriginalState?.basic?.['in-spell-cl'] || '1';
        state.basic['in-spell-stat'] = m.OriginalState?.basic?.['in-spell-stat'] || 'int';
        state.basic['in-spell-conc'] = m.OriginalState?.basic?.['in-spell-conc'] || '';
        try {
            let parsed = typeof rawSpells === 'string' ? JSON.parse(rawSpells) : rawSpells;
            if (typeof parsed === 'string') {
                try { parsed = JSON.parse(parsed); } catch(e) {}
            }
            const normalized = {};
            if (Array.isArray(parsed)) {
                parsed.forEach(item => {
                    if (!item) return;
                    const lvl = item.level !== undefined ? item.level : 0;
                    let spellArr = [];
                    if (Array.isArray(item.spells)) {
                        spellArr = item.spells;
                    } else if (typeof item.list === 'string' && item.list.trim()) {
                        spellArr = item.list.split(',').map(s => s.trim()).filter(Boolean);
                    } else if (typeof item.spells === 'string' && item.spells.trim()) {
                        spellArr = item.spells.split(',').map(s => s.trim()).filter(Boolean);
                    }
                    normalized[lvl] = {
                        slots: item.slots || item.per_day || item.frequency || '',
                        spells: spellArr
                    };
                });
                state.dynamic.spells = normalized;
                state.basic['in-spells-data'] = JSON.stringify(normalized);
            } else if (typeof parsed === 'object' && parsed !== null) {
                Object.keys(parsed).forEach(lvlKey => {
                    const item = parsed[lvlKey];
                    if (!item) return;
                    let spellArr = [];
                    if (Array.isArray(item.spells)) {
                        spellArr = item.spells;
                    } else if (typeof item.list === 'string' && item.list.trim()) {
                        spellArr = item.list.split(',').map(s => s.trim()).filter(Boolean);
                    } else if (typeof item.spells === 'string' && item.spells.trim()) {
                        spellArr = item.spells.split(',').map(s => s.trim()).filter(Boolean);
                    } else if (Array.isArray(item)) {
                        spellArr = item;
                    }
                    normalized[lvlKey] = {
                        slots: item.slots || item.per_day || item.frequency || '',
                        spells: spellArr
                    };
                });
                state.dynamic.spells = normalized;
                state.basic['in-spells-data'] = JSON.stringify(normalized);
            }
        } catch (e) {
            state.dynamic.spells = m.OriginalState?.dynamic?.spells || {};
        }
    }

    window.applyMonsterExtras(state, m);
    return state;
};

// "Cleric Spells Prepared (CL 5th; concentration +8)\n3rd—x, y\n..." -> the
// editor's spell model for the first spell list; everything else (domains,
// bloodline, a second list) comes back as notes.
window.parseSpellBlockText = function (text) {
    const lines = String(text || '').split('\n').map(l => l.trim()).filter(Boolean);
    const result = { header: '', cl: '', conc: '', stat: '', levels: {}, notes: [] };
    if (!lines.length) return result;
    const levelRe = /^(\d)(?:st|nd|rd|th)?\s*(?:\(([^)]*)\))?\s*\u2014\s*(.*)$/i;
    const splitSpells = (list) => {
        const out = [];
        let depth = 0, cur = '';
        for (const ch of list) {
            if (ch === '(') depth++;
            if (ch === ')') depth = Math.max(0, depth - 1);
            if (ch === ',' && depth === 0) { if (cur.trim()) out.push(cur.trim()); cur = ''; } else cur += ch;
        }
        if (cur.trim()) out.push(cur.trim().replace(/\.$/, ''));
        return out;
    };
    let i = 0;
    const head = lines[0];
    if (!levelRe.test(head)) {
        const hm = head.match(/^(.*?)\s*(?:\((.*)\))?\s*$/);
        result.header = (hm ? hm[1] : head).trim();
        const inner = hm && hm[2] ? hm[2] : '';
        const cl = inner.match(/CL\s*(\d+)/i);
        const conc = inner.match(/concentration\s*([+-]\d+)/i);
        result.cl = cl ? cl[1] : '';
        result.conc = conc ? conc[1] : '';
        i = 1;
    }
    let inFirst = true;
    for (; i < lines.length; i++) {
        const line = lines[i];
        const lm = inFirst ? line.match(levelRe) : null;
        if (lm) {
            const lvl = parseInt(lm[1], 10);
            const slots = (lm[2] || '').trim();
            result.levels[lvl] = {
                slots: lvl === 0 || /^at will$/i.test(slots) ? '' : slots,
                spells: splitSpells(lm[3])
            };
            continue;
        }
        if (Object.keys(result.levels).length && /\((?:CL|caster level)/i.test(line)) inFirst = false;
        result.notes.push(line);
    }
    const cls = result.header.toLowerCase();
    if (/wizard|witch|magus|alchemist|arcanist|investigator|psychic|occultist/.test(cls)) result.stat = 'int';
    else if (/cleric|druid|ranger|inquisitor|shaman|warpriest|hunter|medium|spiritualist/.test(cls)) result.stat = 'wis';
    else result.stat = 'cha';
    return result;
};

// Fields of a bestiary record that the basic converter does not cover:
// appearance, ecology prose, tactics, hp / save notes, racial modifiers,
// structured special abilities and the spell list. Shared by the Creator
// (this file) and the Bestiary exports (js/database.js).
window.applyMonsterExtras = function (state, m) {
    if (!state || !m) return state;
    const b = state.basic;
    const esc = (t) => String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    b['in-description'] = m.Description || b['in-description'] || '';
    b['in-ecology'] = m.Ecology && typeof m.Ecology === 'string' ? m.Ecology : (b['in-ecology'] || '');
    b['in-tactics'] = m.Tactics || b['in-tactics'] || '';
    b['in-hp-mods'] = m.HP_Mods || b['in-hp-mods'] || '';
    b['in-save-mods'] = m.SaveMods || b['in-save-mods'] || '';
    b['in-racial-mods'] = m.RacialMods || b['in-racial-mods'] || '';
    if (m.Gear || m.OtherGear) {
        // Armor and shield already have their own fields; keep them out of the gear list.
        const worn = [b['in-armor-name'], b['in-shield-name']].filter(Boolean).map(x => x.toLowerCase());
        b['in-gear'] = [m.Gear, m.OtherGear].filter(Boolean).join(', ')
            .split(/,(?![^(]*\))/).map(x => x.trim()).filter(Boolean)
            .filter(x => !worn.some(w => x.toLowerCase().includes(w)))
            .join(', ');
    } else if (m.Source !== undefined && !m.IsUserCustom) {
        b['in-gear'] = '';
    }

    if (Array.isArray(m.SpecialAbilitiesList) && m.SpecialAbilitiesList.length) {
        state.dynamic.abilities = m.SpecialAbilitiesList.map(ab => ({
            name: ab.name || '',
            desc: String(ab.desc || '').split(/\n\s*\n/).map(esc).join('<br><br>')
        }));
    }

    if (m.Spells && !(m.OriginalState && m.OriginalState.basic && m.OriginalState.basic['in-spells-data'])) {
        const parsed = window.parseSpellBlockText(m.Spells);
        if (Object.keys(parsed.levels).length) {
            b['in-spell-class'] = parsed.header || 'Spells Known';
            b['in-spell-cl'] = parsed.cl || '1';
            b['in-spell-conc'] = parsed.conc || '';
            b['in-spell-stat'] = parsed.stat;
            state.dynamic.spells = parsed.levels;
            b['in-spells-data'] = JSON.stringify(parsed.levels);
            b['in-spells-notes'] = parsed.notes.join('\n');
        } else {
            b['in-spells-notes'] = String(m.Spells);
        }
    }
    // Numbers typed in this stat block's text were written for these stats (js/mechanics.js,
    // server/stat_shift.py baseline_from): HD, size, BAB, ability scores, armor and shield at import.
    const numOf = v => { const x = String(v == null ? '' : v).trim().match(/^[+-]?\d+/); return x ? parseInt(x[0], 10) : null; };
    const baseStats = { hd: numOf(b['in-hd-amount']) || 0, size: String(b['in-size'] || 'Medium'), bab: numOf(b['in-bab']) };
    ['str', 'dex', 'con', 'int', 'wis', 'cha'].forEach(s => { baseStats[s] = numOf(b['in-' + s]); });
    baseStats.armor = String(b['in-armor-name'] || '');     // armor check penalty at import
    baseStats.shield = String(b['in-shield-name'] || '');
    b['in-stats-baseline'] = JSON.stringify(baseStats);
    return state;
};

// ======================================================================================
// Library links (window.PMDBLib): spells, feats, special abilities, class powers; used by both pages
// ======================================================================================
// Library links for stat blocks: spell-like abilities -> data/spells.json,
// feats -> data/feats.json, ability names -> the special ability libraries.
// The name rules mirror .scrape/library_links.py (the clean stage of the
// bestiary scraper), so a name the data clean-up links is linked here too.
// Lookups are strict: a name either resolves through these rules or is
// reported as having no library entry; there is no substring guessing.
window.PMDBLib = window.PMDBLib || (function () {
    'use strict';

    // ---------------- keys ----------------
    function featKey(name) {
        return String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    }

    function abilityKey(name) {
        let n = String(name || '').toLowerCase().replace(/['’]/g, '');
        n = n.replace(/\([^)]*\)/g, ' ').replace(/\[[^\]]*\]/g, ' ');
        n = n.replace(/^[^a-z0-9]+/, '');
        n = n.replace(/\s[+-]?\d[\s\S]*$/, '');
        n = n.replace(/[^a-z0-9]+/g, ' ');
        return n.replace(/\s+/g, ' ').trim();
    }

    function splitTop(text, seps) {
        seps = seps || ',;';
        const out = [];
        let depth = 0, cur = '';
        for (const ch of String(text || '')) {
            if (ch === '(' || ch === '[') depth++;
            else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
            if (seps.includes(ch) && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
        }
        out.push(cur);
        return out.map(s => s.trim());
    }

    function escapeHtml(t) {
        return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    // ---------------- data ----------------
    const extra = { classFeatures: null, spellSaves: null, powers: null };
    let spellIndex = null, spellIndexSrc = null;
    let featIndex = null, featIndexSrc = null;

    function load(onReady) {
        if (!window.PMDBData) return;
        PMDBData.json('/data/spell_saves.json').then(d => { extra.spellSaves = d || {}; if (onReady) onReady(); })
            .catch(e => console.warn('Could not load spell_saves.json:', e));
        PMDBData.json('/data/class_features.json').then(d => { extra.classFeatures = d || {}; })
            .catch(e => console.warn('Could not load class_features.json:', e));
        // class powers used as spell-like abilities (touch of evil, acid dart ...), .scrape/library_links.py library stage
        PMDBData.json('/data/powers.json').then(d => {
            extra.powers = Object.values((d && d.powers) || {}).map(p => ({
                name: p.name + (p.kind ? ` (${p.kind})` : ''),
                description: p.description + (p.source ? `\n\nSource: ${p.source}` : '')
            }));
        }).catch(e => console.warn('Could not load powers.json:', e));
    }

    function spells() {
        const db = window.allSpellsDB || [];
        if (spellIndexSrc !== db || !spellIndex) {
            spellIndex = new Map();
            db.forEach(s => { if (s && s.name && !spellIndex.has(s.name.toLowerCase())) spellIndex.set(s.name.toLowerCase(), s); });
            spellIndexSrc = db;
        }
        return spellIndex;
    }

    function feats() {
        const db = window.allFeatsDB || [];
        if (featIndexSrc !== db || !featIndex) {
            featIndex = new Map();
            db.forEach(f => { if (f && f.name && !featIndex.has(featKey(f.name))) featIndex.set(featKey(f.name), f); });
            featIndexSrc = db;
        }
        return featIndex;
    }

    // ---------------- feats ----------------
    const LINK_ALIASES = { heavyarmorproficiency: 'Armor Proficiency, Heavy' };
    const TYPOS = { 'lighting reflexes': 'Lightning Reflexes', 'imp critical': 'Improved Critical',
        'imp initiative': 'Improved Initiative', 'imp. critical': 'Improved Critical', 'imp. initiative': 'Improved Initiative' };
    const MARK_TITLES = {
        B: 'Bonus feat', M: 'Mythic feat', MF: 'Mythic feat', BM: 'Bonus mythic feat', MB: 'Bonus mythic feat', BMF: 'Bonus mythic feat'
    };

    function findFeat(name) {
        const idx = feats();
        const k = featKey(name);
        if (idx.has(k)) return idx.get(k);
        if (LINK_ALIASES[k]) return idx.get(featKey(LINK_ALIASES[k])) || null;
        const m = k.match(/^(light|medium|heavy)armorproficiency$/);
        if (m) return idx.get(featKey('Armor Proficiency, ' + m[1])) || null;
        return null;
    }

    // "Weapon Finesse B", "Improved Critical (bite) M*", "Weapon FocusM (pincer)", "ToughnessB"
    // -> { name, param, mark, star, feat }
    function parseFeatToken(raw) {
        let tok = String(raw || '').trim().replace(/^[\s:;.]+|[\s:;.]+$/g, '');
        let star = '', mark = '';
        let m = tok.match(/\s*(\*+)\s*$/);
        if (m) { star = m[1]; tok = tok.slice(0, m.index).trim(); }
        m = tok.match(/^([\s\S]*?[a-z0-9)\]])\s*(BMF|MF|BM|MB|B|M)$/);
        if (m) {
            tok = m[1].trim(); mark = m[2];
            const m2 = tok.match(/\s*(\*+)\s*$/);
            if (m2) { star = star || m2[1]; tok = tok.slice(0, m2.index).trim(); }
        }
        m = tok.match(/^([^([]+?)\s*([([][\s\S]*[)\]])?\s*$/);
        let name = m ? m[1].trim() : tok;
        const param = m && m[2] ? m[2].trim() : '';
        if (!mark && !findFeat(name)) {
            m = name.match(/^([\s\S]*?[a-z])\s*(BMF|MF|BM|MB|B|M)$/);
            if (m && findFeat(m[1])) { name = m[1].trim(); mark = m[2]; }
        }
        const typo = TYPOS[name.toLowerCase()];
        if (typo) name = typo;
        return { name, param, mark, star, feat: findFeat(name) };
    }

    // Feat line as HTML: names stay as written, B/M markers become superscripts.
    function featsHtml(text) {
        return splitTop(text, ',').filter(Boolean).map(tok => {
            const t = parseFeatToken(tok);
            return escapeHtml(t.name + (t.param ? ' ' + t.param : '')) + markHtml(t);
        }).join(', ');
    }

    function markHtml(t) {
        const parts = [];
        if (t.mark) parts.push(`<sup class="pf-feat-mark" title="${MARK_TITLES[t.mark] || ''}">${t.mark}</sup>`);
        if (t.star) parts.push(`<sup class="pf-feat-mark">${escapeHtml(t.star)}</sup>`);
        return parts.join('');
    }

    // ---------------- spells ----------------
    const METAMAGIC = ['quickened', 'empowered', 'maximized', 'extended', 'heightened', 'still', 'silent', 'widened',
        'enlarged', 'persistent', 'reach', 'selective', 'intensified', 'dazing', 'bouncing'];
    const GRADES = ['greater', 'lesser', 'mass', 'communal', 'major', 'minor', 'improved', 'supreme'];
    const SLA_LIST_ORDER = ['sorcerer/wizard', 'cleric/oracle', 'druid', 'bard'];

    function spellCandidates(name) {
        const raw = String(name || '').replace(/\s+/g, ' ').trim().replace(/^[\s,;.*]+|[\s,;.*]+$/g, '');
        const m = raw.match(/^([\s\S]*?[a-z])(?:M|F|MF|DF|FM)$/) || raw.match(/^([\s\S]+?)\s+(?:M|F|MF|DF|FM|m|f|mf|df)$/);
        let n = raw.toLowerCase();
        const out = [n];
        if (m) { n = m[1].trim().toLowerCase(); out.push(n); }
        for (const meta of METAMAGIC) {
            if (n.startsWith(meta + ' ')) { n = n.slice(meta.length + 1); out.push(n); break; }
        }
        const g = GRADES.join('|');
        let mm = n.match(new RegExp('^(' + g + ')\\s+(.+)$'));
        if (mm) out.push(`${mm[2]}, ${mm[1]}`);
        mm = n.match(new RegExp('^(.+?),?\\s+(' + g + ')$'));
        if (mm) out.push(`${mm[1]}, ${mm[2]}`);
        return [...new Set(out)];
    }

    function findSpell(name) {
        const idx = spells();
        for (const c of spellCandidates(name)) if (idx.has(c)) return idx.get(c);
        return null;
    }

    function slaLevel(spell) {
        const levels = {};
        String((spell && spell.spell_level) || '').split(',').forEach(part => {
            const m = part.match(/^\s*(.+?)\s+(\d)\s*$/);
            if (m && !(m[1].trim().toLowerCase() in levels)) levels[m[1].trim().toLowerCase()] = parseInt(m[2], 10);
        });
        for (const cls of SLA_LIST_ORDER) if (cls in levels) return levels[cls];
        const vals = Object.values(levels);
        return vals.length ? Math.min(...vals) : null;
    }

    // true: the official stat blocks give this spell a save DC; false: they never do; null: unknown.
    function spellSave(spell) {
        if (!spell || !extra.spellSaves) return null;
        const v = extra.spellSaves[spell.name.toLowerCase()];
        return v === true ? true : (v === false ? false : null);
    }

    // "dimension door, charm monster (DC 17), greater teleport (self plus 50 lbs. of objects only)"
    function slaEntries(text) {
        return splitTop(text, ',').filter(Boolean).map(tok => {
            const m = tok.match(/^([^([]+?)\s*((?:\([\s\S]*\)|\[[\s\S]*\])\s*)?$/);
            const name = m ? m[1].trim() : tok.trim();
            const note = m && m[2] ? m[2].trim() : '';
            return { text: tok, name, note, spell: findSpell(name) };
        });
    }

    // The creature's own DC offset (DC - 10 - spell level), read from the DCs its SLAs already list.
    function slaDcOffset(lines) {
        const counts = new Map();
        lines.forEach(line => slaEntries(line).forEach(e => {
            const m = e.note.match(/\bDC\s*(\d+)/i);
            const lvl = e.spell ? slaLevel(e.spell) : null;
            if (m && lvl !== null) {
                const off = parseInt(m[1], 10) - 10 - lvl;
                counts.set(off, (counts.get(off) || 0) + 1);
            }
        }));
        let best = null, bestN = 0;
        counts.forEach((n, off) => { if (n > bestN) { best = off; bestN = n; } });
        return best;
    }

    // ---------------- abilities ----------------
    const ABILITY_ALIASES = [
        [/^vulnerable to (.+)$/, 'vulnerability to $1'],
        [/^vulnerability to (.+)$/, 'vulnerable to $1'],
        [/^channel (?:positive|negative) energy$/, 'channel energy'],
        [/^dr$/, 'damage reduction'],
        [/^sr$/, 'spell resistance'],
        [/^\d* ?on attack rolls against .+$/, 'hatred'],
        [/^(.+) effects$/, '$1'],
        [/^(.+)ies$/, '$1y'],
        [/^(.+[^s])s$/, '$1'],
    ];

    function abilityCandidates(name) {
        const key = abilityKey(name);
        const out = key ? [key] : [];
        ABILITY_ALIASES.forEach(([re, rep]) => { if (key && re.test(key)) out.push(key.replace(re, rep)); });
        return [...new Set(out.filter(Boolean))];
    }

    // The creature's own Special Abilities (editor rows), name -> description HTML.
    function ownAbilities() {
        const out = new Map();
        document.querySelectorAll('.sa-item').forEach(item => {
            const n = item.querySelector('.sa-name');
            const d = item.querySelector('.sa-desc');
            const name = n ? (n.value || n.textContent || '') : '';
            const desc = d ? (d.innerHTML || d.value || '').trim() : '';
            if (name && desc) abilityCandidates(name).forEach(k => { if (!out.has(k)) out.set(k, { name, html: desc }); });
        });
        return out;
    }

    function abilityLists() {
        const lists = [
            ['Special ability', window.allSpecialAbilitiesDB], ['Aura', window.allAurasDB],
            ['Immunity', window.allImmunitiesDB], ['Resistance', window.allResistancesDB],
            ['Weakness', window.allWeaknessesDB],
        ];
        const cf = extra.classFeatures;
        if (cf && typeof cf === 'object') {
            lists.push(['Class feature', Object.keys(cf).map(k => ({ name: k, description: cf[k] }))]);
        }
        if (extra.powers) lists.push(['Class power', extra.powers]);
        lists.push(['Feat', window.allFeatsDB]);
        return lists;
    }

    // Strict lookup: { name, html, kind } or null. The creature's own text wins.
    function findAbility(name) {
        const cands = abilityCandidates(name);
        if (!cands.length) return null;
        const own = ownAbilities();
        for (const c of cands) if (own.has(c)) return { name: own.get(c).name, html: own.get(c).html, kind: 'This creature' };
        for (const [kind, list] of abilityLists()) {
            if (!Array.isArray(list)) continue;
            for (const c of cands) {
                const hit = list.find(x => x && x.name && (abilityKey(x.name) === c || abilityKey(x.name) === 'aura of ' + c));
                const desc = hit && (hit.description || hit.desc || hit.short_description);
                if (desc) {
                    return { name: hit.name, kind, html: escapeHtml(desc).replace(/\n/g, '<br>') };
                }
            }
        }
        return null;
    }

    // ---------------- spell modal (delegated click) ----------------
    function spellModalHtml(spell, dcInfo) {
        const rows = [];
        if (spell.school) rows.push(`<strong>School:</strong> ${escapeHtml(spell.school)}`);
        if (spell.spell_level) rows.push(`<strong>Level:</strong> ${escapeHtml(spell.spell_level)}`);
        const lvl = slaLevel(spell);
        if (lvl !== null) rows.push(`<strong>Spell-like ability level:</strong> ${lvl}`);
        if (dcInfo) rows.push(`<strong>Save DC:</strong> ${escapeHtml(dcInfo)}`);
        const desc = spell.description || spell.short_description || '';
        return rows.join('<br>') + (desc ? `<br><br>${escapeHtml(desc).replace(/\n/g, '<br>')}` : '');
    }

    document.addEventListener('click', ev => {
        const a = ev.target.closest && ev.target.closest('[data-pm-spell]');
        if (!a || !window.showInfoModal) return;
        ev.preventDefault();
        const spell = findSpell(a.getAttribute('data-pm-spell'));
        if (spell) window.showInfoModal(spell.name, spellModalHtml(spell, a.getAttribute('data-pm-dc') || ''), 'Spell');
    });

    // abilities and class powers in text (spell-like abilities that are not spells): info modal
    document.addEventListener('click', ev => {
        const a = ev.target.closest && ev.target.closest('[data-pm-ability]');
        if (!a || !window.showInfoModal) return;
        ev.preventDefault();
        const hit = findAbility(a.getAttribute('data-pm-ability'));
        if (hit) window.showInfoModal(hit.name, hit.html, hit.kind);
    });

    return {
        featKey, abilityKey, splitTop, escapeHtml, load,
        findFeat, parseFeatToken, featsHtml, markHtml,
        spellCandidates, findSpell, slaLevel, spellSave, slaEntries, slaDcOffset,
        abilityCandidates, findAbility,
    };
})();
