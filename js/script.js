document.addEventListener('DOMContentLoaded', () => {
    // -------------------------
    // 1. DATA & CONSTANTS
    // -------------------------
    const basicFields = [
        'name', 'xp', 'type-full', 'alignment',
        'fort', 'ref', 'will', 'def-abilities',
        'speed', 'melee', 'ranged',
        'feats', 'languages',
        'environment', 'organization', 'treasure',
        'dr', 'immune', 'resist', 'weaknesses', 'sr'
    ];

    // "7d10+9d10+6d8" -> [{count: 16, size: 10}, {count: 6, size: 8}], or null when the
    // text is empty, malformed, or no longer adds up to the sheet's Hit Dice amount.
    function parseMixedHitDice(text, expectedHd) {
        const groups = String(text || '').split('+').map(part => part.trim()).filter(Boolean);
        if (!groups.length) return null;
        const bySize = new Map();
        for (const group of groups) {
            const match = group.match(/^(\d+)d(\d+)$/i);
            if (!match) return null;
            const size = parseInt(match[2], 10);
            bySize.set(size, (bySize.get(size) || 0) + parseInt(match[1], 10));
        }
        const dice = [...bySize.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])
            .map(([size, count]) => ({ count, size }));
        const total = dice.reduce((sum, group) => sum + group.count, 0);
        return total === expectedHd ? dice : null;
    }

    const creatureTypes = {
        "Aberration": { "hit_die": 8, "bab": "Medium", "good_saves": ["Will"] },
        "Animal": { "hit_die": 8, "bab": "Medium", "good_saves": ["Fortitude", "Reflex"] },
        "Construct": { "hit_die": 10, "bab": "Fast", "good_saves": [] },
        "Dragon": { "hit_die": 12, "bab": "Fast", "good_saves": ["Fortitude", "Reflex", "Will"] },
        "Fey": { "hit_die": 6, "bab": "Slow", "good_saves": ["Reflex", "Will"] },
        "Humanoid": { "hit_die": 8, "bab": "Medium", "good_saves": ["Varies"] },
        "Magical Beast": { "hit_die": 10, "bab": "Fast", "good_saves": ["Fortitude", "Reflex"] },
        "Monstrous Humanoid": { "hit_die": 10, "bab": "Fast", "good_saves": ["Reflex", "Will"] },
        "Ooze": { "hit_die": 8, "bab": "Medium", "good_saves": [] },
        "Outsider": { "hit_die": 10, "bab": "Fast", "good_saves": ["Varies"] },
        "Plant": { "hit_die": 8, "bab": "Medium", "good_saves": ["Fortitude"] },
        "Undead": { "hit_die": 8, "bab": "Medium", "good_saves": ["Will"] },
        "Vermin": { "hit_die": 8, "bab": "Medium", "good_saves": ["Fortitude"] },
    };
    window.creatureTypes = creatureTypes;

    const templatesData = {
        'Advanced': { str: 4, dex: 4, con: 4, int: 4, wis: 4, cha: 4, natAc: 2, cr: 1, size: 0 },
        'Giant': { str: 4, dex: -2, con: 4, int: 0, wis: 0, cha: 0, natAc: 3, cr: 1, size: 1 },
        'Fiendish': { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0, natAc: 0, cr: 1, size: 0 },
        'Celestial': { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0, natAc: 0, cr: 1, size: 0 },
        'Young': { str: -4, dex: 4, con: -4, int: 0, wis: 0, cha: 0, natAc: -2, cr: -1, size: -1 },
        'Skeleton': { str: 0, dex: 2, con: 0, int: 0, wis: 10, cha: 10, natAc: 2, cr: 0, size: 0 },
        'Zombie': { str: 2, dex: -2, con: 0, int: 0, wis: 10, cha: 10, natAc: 2, cr: 0, size: 0 }
    };
    window.templatesData = templatesData;
    // Templates are defined in data/template.json and interpreted by js/mechanics.js.
    const isSupportedTemplate = name => !!(name && window.PMDBTemplates && window.PMDBTemplates.find(name));
    let quickBuildTemplate = '';

    const crToXp = {
        "1/8": "50", "1/6": "65", "1/4": "100", "1/3": "135", "1/2": "200",
        "1": "400", "2": "600", "3": "800", "4": "1,200", "5": "1,600",
        "6": "2,400", "7": "3,200", "8": "4,800", "9": "6,400", "10": "9,600",
        "11": "12,800", "12": "19,200", "13": "25,600", "14": "38,400", "15": "51,200",
        "16": "76,800", "17": "102,400", "18": "153,600", "19": "204,800", "20": "307,200",
        "21": "409,600", "22": "614,400", "23": "819,200", "24": "1,228,800", "25": "1,638,400",
        "26": "2,457,600", "27": "3,276,800", "28": "4,915,200", "29": "6,553,600", "30": "9,830,400"
    };
    const challengeRatingSteps = [
        '1/8', '1/6', '1/4', '1/3', '1/2',
        ...Array.from({ length: 30 }, (_, index) => String(index + 1))
    ];

    function parseChallengeRating(value) {
        const rating = String(value || '').trim();
        const fractionValues = { '1/8': 0.125, '1/6': 1 / 6, '1/4': 0.25, '1/3': 1 / 3, '1/2': 0.5 };
        if (Object.prototype.hasOwnProperty.call(fractionValues, rating)) return fractionValues[rating];
        const parsed = Number(rating);
        return Number.isFinite(parsed) ? parsed : NaN;
    }

    function shiftChallengeRating(value, steps) {
        const rating = String(value || '').trim();
        let index = challengeRatingSteps.indexOf(rating);
        if (index < 0) {
            const numericRating = parseChallengeRating(rating);
            index = challengeRatingSteps.findIndex(step => {
                const stepValue = parseChallengeRating(step);
                return Number.isFinite(numericRating) && Math.abs(stepValue - numericRating) < 0.005;
            });
        }
        if (index >= 0) {
            return challengeRatingSteps[Math.max(0, Math.min(challengeRatingSteps.length - 1, index + steps))];
        }
        const numericRating = parseChallengeRating(rating);
        return Number.isFinite(numericRating) ? String(Math.max(0.125, numericRating + steps)) : rating;
    }

    const sizeMods = {
        'Fine': { ac_atk: 8, cmb_cmd: -8 },
        'Diminutive': { ac_atk: 4, cmb_cmd: -4 },
        'Tiny': { ac_atk: 2, cmb_cmd: -2 },
        'Small': { ac_atk: 1, cmb_cmd: -1 },
        'Medium': { ac_atk: 0, cmb_cmd: 0 },
        'Large': { ac_atk: -1, cmb_cmd: 1 },
        'Huge': { ac_atk: -2, cmb_cmd: 2 },
        'Gargantuan': { ac_atk: -4, cmb_cmd: 4 },
        'Colossal': { ac_atk: -8, cmb_cmd: 8 }
    };

    function debounce(func, wait) {
        let timeout;
        return function (...args) {
            clearTimeout(timeout);
            timeout = setTimeout(() => func.apply(this, args), wait);
        };
    }

    function sanitizeText(text) {
        if (typeof text !== 'string') return text;
        return text
            // Fix UTF-8 misread as Latin-1 (Mojibake)
            .replace(/â\x80\x99/g, "'") // Right single quote (â€™)
            .replace(/â\x80\x98/g, "'") // Left single quote (â€˜)
            .replace(/â\x80\x9C/g, '"') // Left double quote (â€œ)
            .replace(/â\x80\x9D/g, '"') // Right double quote (â€?)
            .replace(/â\x80\x93/g, '–') // En dash (â€“)
            .replace(/â\x80\x94/g, '—') // Em dash (â€”)

            // Literal fallback (in case the editor saved them as actual Euro characters)
            .replace(/â€™/g, "'")
            .replace(/â€œ/g, '"')
            .replace(/â€\?/g, '"')
            .replace(/â€“/g, '–')
            .replace(/â€”/g, '—')
            .replace(/â€˜/g, "'")

            // Clean up any remaining â followed by unprintable characters
            .replace(/â[\x80-\x9F]+/g, '-')

            // Specific string replacements
            .replace(/(\w)âs/g, "$1's")
            .replace(/sâ /g, "s' ")
            .replace(/(\w)â(\w)/g, "$1'$2")
            .replace(/â(\d)/g, '-$1')
            .replace(/(\d)â(\d)/g, '$1–$2')

            // Final fallback
            .replace(/â/g, "-");
    }

    function calculateModifier(score) {
        if (!score || isNaN(score)) return 0;
        return Math.floor((parseInt(score) - 10) / 2);
    }

    function formatMod(mod) {
        return mod >= 0 ? `+${mod}` : `${mod}`;
    }

    function checkVisibility(field, isWrap = false) {
        const val = document.getElementById(`out-${field}`) ? document.getElementById(`out-${field}`).textContent.trim() : '';
        const wrap = document.getElementById(`wrap-${field}`);
        if (wrap) {
            wrap.style.display = val === '' ? 'none' : (isWrap ? 'block' : 'block'); // Default block but pf-property-line handles it
        }
    }

    // ----------------------------------------------------
    // GENERIC FEAT DESCRIPTION RESOLVER
    // Generic resolution for parameterized feats (Weapon Focus, etc.)
    // ----------------------------------------------------
    window.getFeatDescription = function(featName, explicitDesc) {
        const rawName = (featName || '').trim();
        if (!rawName) return explicitDesc || "Description not available.";

        const cleanName = rawName.toLowerCase();

        // Parameterized Weapon & Focus Feats:
        // Weapon Focus grants a +1 attack bonus with the selected weapon, regardless of its type.
        if (/^weapon\s+focus(\s*\(|\s*-|\s*$)/i.test(cleanName)) {
            return "+1 attack roll to weapon. You gain a +1 bonus on all attack rolls you make using the selected weapon.";
        }
        if (/^greater\s+weapon\s+focus(\s*\(|\s*-|\s*$)/i.test(cleanName)) {
            return "+1 attack roll to weapon (+2 total with Weapon Focus). You gain an additional +1 bonus on all attack rolls with the selected weapon.";
        }
        if (/^weapon\s+specialization(\s*\(|\s*-|\s*$)/i.test(cleanName)) {
            return "+2 damage to weapon. You gain a +2 bonus on all damage rolls made with the selected weapon.";
        }
        if (/^greater\s+weapon\s+specialization(\s*\(|\s*-|\s*$)/i.test(cleanName)) {
            return "+2 damage to weapon (+4 total with Weapon Specialization). You gain an additional +2 bonus on all damage rolls made with the selected weapon.";
        }
        if (/^improved\s+critical(\s*\(|\s*-|\s*$)/i.test(cleanName)) {
            return "Doubles the threat range of the selected weapon.";
        }
        if (/^ability\s+focus(\s*\(|\s*-|\s*$)/i.test(cleanName)) {
            return "+2 bonus to the DC for all saving throws against the special attack on which the creature focuses.";
        }
        if (/^skill\s+focus(\s*\(|\s*-|\s*$)/i.test(cleanName)) {
            return "+3 bonus on checks with the selected skill (+6 with 10 or more ranks in that skill).";
        }
        if (/^spell\s+focus(\s*\(|\s*-|\s*$)/i.test(cleanName)) {
            return "+1 bonus to the DC for all saving throws against spells from the selected school of magic.";
        }
        if (/^greater\s+spell\s+focus(\s*\(|\s*-|\s*$)/i.test(cleanName)) {
            return "+1 bonus to the DC for all saving throws against spells from the selected school of magic (+2 total with Spell Focus).";
        }

        // If an explicit non-placeholder description was supplied, return it
        if (explicitDesc && !explicitDesc.includes('Description not available') && !explicitDesc.includes('No description provided')) {
            return explicitDesc;
        }

        // Search in Feats Database (exact match first)
        const db = window.allFeatsDB || [];
        let match = db.find(d => d && d.name && d.name.toLowerCase() === cleanName);
        if (match && match.description) return match.description;

        // Stripped parentheses fallback (e.g. "Dodge (Mythic)" -> "Dodge")
        const baseName = cleanName.replace(/\s*\([^)]*\)\s*/g, '').replace(/\s*-[^-]*$/g, '').trim();
        if (baseName && baseName !== cleanName) {
            match = db.find(d => d && d.name && d.name.toLowerCase() === baseName);
            if (match && match.description) return match.description;
        }

        return explicitDesc || "Description not available.";
    };

    // -------------------------
    // 2. MAIN UPDATE FUNCTION
    // -------------------------
    // Free-text parts of a stat block: appearance, ecology prose, tactics, hp and
    // save notes, racial modifiers and additional spellcasting. The bestiary
    // import (tools/d20pfsrd_scraper.py) fills them; they can also be typed by
    // hand. An empty field leaves nothing on the sheet.
    function escapeHtml(text) {
        return String(text == null ? '' : text)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
    function fieldValue(id) {
        const el = document.getElementById(id);
        return el ? String(el.value || '').trim() : '';
    }
    function labelledLine(line, labels) {
        const safe = escapeHtml(line);
        const m = line.match(labels);
        if (m) return `<span class="pf-label">${escapeHtml(m[1])}</span>${escapeHtml(line.slice(m[1].length))}`;
        return safe;
    }
    function renderLoreFields() {
        const hpMods = fieldValue('in-hp-mods');
        const outHpMods = document.getElementById('out-hp-mods');
        if (outHpMods) outHpMods.textContent = hpMods ? `; ${hpMods}` : '';

        const saveMods = fieldValue('in-save-mods');
        const outSaveMods = document.getElementById('out-save-mods');
        if (outSaveMods) outSaveMods.textContent = saveMods ? `; ${saveMods}` : '';

        const racial = fieldValue('in-racial-mods');
        const outRacial = document.getElementById('out-racial-mods');
        const wrapSkills = document.getElementById('wrap-skills');
        if (outRacial) {
            const hasSkills = !!(document.getElementById('out-skills') || {}).textContent;
            outRacial.innerHTML = racial
                ? `${hasSkills ? '; ' : ''}<span class="pf-label">Racial Modifiers</span> ${escapeHtml(racial)}`
                : '';
            if (racial && wrapSkills) wrapSkills.style.display = 'block';
        }

        const desc = fieldValue('in-description');
        const wrapDesc = document.getElementById('wrap-description');
        const outDesc = document.getElementById('out-description');
        if (outDesc) outDesc.innerHTML = desc.split(/\n\s*\n/).map(escapeHtml).join('<br>');
        if (wrapDesc) wrapDesc.style.display = desc ? 'block' : 'none';

        const tactics = fieldValue('in-tactics');
        const wrapTactics = document.getElementById('wrap-tactics');
        const outTactics = document.getElementById('out-tactics');
        if (outTactics) {
            const tacticLabel = /^(Before Combat|During Combat|Morale|Base Statistics)\b/;
            outTactics.innerHTML = tactics.split('\n').map(l => l.trim()).filter(Boolean)
                .map(l => `<div class="pf-property-line">${labelledLine(l, tacticLabel)}</div>`).join('');
        }
        if (wrapTactics) wrapTactics.style.display = tactics ? 'block' : 'none';

        const notes = fieldValue('in-spells-notes');
        const outNotes = document.getElementById('out-spells-notes');
        if (outNotes) {
            const header = /^((?:[A-Za-z'()\-]+ ){0,4}(?:Spell-Like Abilities|Spells Known|Spells Prepared|Extracts Prepared|Psychic Magic|Spells|Domains?|Bloodline|Opposition Schools|Patron|Mystery|Spirit|School|Curse)|(?:at will|constant|\d+\/\w+|\d+(?:st|nd|rd|th)(?: \([^)]*\))?|0(?: \([^)]*\))?)(?=\u2014))/i;
            outNotes.innerHTML = notes.split('\n').map(l => l.trim()).filter(Boolean)
                .map(l => `<div>${labelledLine(l, header)}</div>`).join('');
            outNotes.style.display = notes ? 'block' : 'none';
        }

        const lore = fieldValue('in-ecology');
        const outLore = document.getElementById('out-ecology-text');
        if (outLore) {
            outLore.innerHTML = lore.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean)
                .map(p => `<p>${escapeHtml(p)}</p>`).join('');
        }
        const wrapEcology = document.getElementById('wrap-ecology');
        if (wrapEcology && lore) wrapEcology.style.display = 'block';
        ['environment', 'organization', 'treasure'].forEach(f => {
            const wrap = document.getElementById(`wrap-${f}`);
            if (wrap) wrap.style.display = fieldValue(`in-${f}`) ? '' : 'none';
        });
    }

    // Feat effects panel under the feat list: what each recognised feat does to the numbers.
    // Feats of the imported feat line are already counted in its printed numbers.
    function renderFeatEffects(FX, cur, base) {
        const box = document.getElementById('feat-effects');
        if (!box) return;
        const rows = FX && cur ? FX.describe(cur) : [];
        if (!rows.length) { box.hidden = true; box.innerHTML = ''; return; }
        const esc = window.PMDBLib ? window.PMDBLib.escapeHtml : (t => String(t));
        const baseNames = new Set(base ? FX.describe(base).map(r => r.name.toLowerCase() + (r.mythic ? '|m' : '')) : []);
        const needsTier = cur.tier === 0 && rows.some(r => r.mythic);
        box.innerHTML = '<div class="feat-effects-head"><span class="feat-effects-title">Feat effects</span>'
            + `<span class="feat-effects-count">${rows.length} recognised</span></div>`
            + (needsTier ? '<div class="feat-effects-warn" role="note">Mythic feats use the mythic rank: set MR on the Core tab.</div>' : '')
            + '<ul class="feat-effects-list">' + rows.map(r => {
                const known = baseNames.has(r.name.toLowerCase() + (r.mythic ? '|m' : ''));
                const tags = (r.mythic ? '<span class="feat-effect-tag tag-mythic" title="Mythic version">M</span>' : '')
                    + (known ? '<span class="feat-effect-tag tag-base" title="Part of the imported feat line: the printed numbers already count it">in print</span>' : '');
                return `<li class="feat-effect feat-effect-${r.kind}"><span class="feat-effect-name">${esc(r.name)}</span>${tags}`
                    + `<span class="feat-effect-text">${esc(r.text || 'no number change')}</span></li>`;
            }).join('') + '</ul>';
        box.hidden = false;
    }

    function updatePreview() {
        // FEAT SYSTEM: STATE MANAGEMENT
        let featsRaw = document.getElementById('in-feats') ? document.getElementById('in-feats').value : '';

        // If the hidden input differs from our tracked state, it means it was loaded externally (e.g. database.js)
        if (featsRaw !== window.lastFeatsRaw) {
            let currentFeats = [];
            let val = (featsRaw || '').trim();
            if (val.startsWith('[') && val.endsWith(']')) {
                try {
                    currentFeats = JSON.parse(val);
                } catch (e) {
                    currentFeats = [];
                }
            } else if (val) {
                currentFeats = val.split(',').map(s => s.trim().replace(/^["'\[\]]+|["'\[\]]+$/g, '')).filter(Boolean);
            }
            window.activeFeats = (Array.isArray(currentFeats) ? currentFeats : []).map(f => (typeof f === 'object' && f !== null ? (f.name || '') : String(f || ''))).map(s => s.trim().replace(/^["'\[\]]+|["'\[\]]+$/g, '')).filter(Boolean);
            window.lastFeatsRaw = featsRaw;
            if (typeof window.renderFeatTags === 'function') window.renderFeatTags();
        }

        // Process feats safely from the Source of Truth (window.activeFeats or in-feats fallback)
        let featList = (Array.isArray(window.activeFeats) && window.activeFeats.length > 0)
            ? window.activeFeats
            : (featsRaw ? featsRaw.split(',').map(s => s.trim().replace(/^["'\[\]]+|["'\[\]]+$/g, '')).filter(Boolean) : []);

        let currentFeats = featList.map(f => {
            if (typeof f === 'object' && f !== null) {
                return { name: f.name || '', description: f.description || '' };
            }
            return { name: String(f || ''), description: '' };
        }).filter(f => f.name);
        const featNames = currentFeats.map(f => (window.PMDBLib
            ? (() => { const t = window.PMDBLib.parseFeatToken(f.name); return t.name + (t.param ? ' ' + t.param : ''); })()
            : f.name).toLowerCase());
        // Template layer (data/template.json via js/mechanics.js). `tpl` is null when no template applies.
        const appliedTemplateInput = document.getElementById('in-template-applied');
        const tplBaseAbilities = {};
        ['str', 'dex', 'con', 'int', 'wis', 'cha'].forEach(stat => {
            tplBaseAbilities[stat] = parseInt(document.getElementById(`in-${stat}`)?.value, 10);
        });
        const tplResolved = window.PMDBTemplates
            ? window.PMDBTemplates.resolve(appliedTemplateInput ? appliedTemplateInput.value : '', {
                hd: document.getElementById('in-hd-amount')?.value,
                size: document.getElementById('in-size')?.value,
                cr: document.getElementById('in-cr')?.value,
                alignment: document.getElementById('in-alignment')?.value,
                type: document.getElementById('in-type')?.value,
                speed: document.getElementById('in-speed')?.value,
                abilities: tplBaseAbilities
            })
            : null;
        const tpl = tplResolved && tplResolved.active ? tplResolved : null;
        window.activeTemplateEffects = tpl;
        window.activeTemplates = tpl ? tpl.names.slice() : [];
        const appliedTemplate = tpl ? tpl.names.join(', ') : '';
        const templateHd = tpl ? tpl.hd : (parseInt(document.getElementById('in-hd-amount')?.value, 10) || 1);

        // Template-granted feats (e.g. skeleton Improved Initiative, zombie Toughness)
        if (tpl) {
            tpl.feats.forEach(feat => {
                if (!featNames.includes(feat.toLowerCase())) {
                    currentFeats.push({ name: feat, description: '' });
                    featNames.push(feat.toLowerCase());
                }
            });
        }

        // Feat effects (data/feat_effects.json, js/mechanics.js). Printed values (saves, AC
        // dodge/natural, RAW attacks) get current minus baseline; built values get the full effect.
        const FX = window.PMDBFeatEffects;
        const featFx = FX ? FX.totals(currentFeats.map(f => f.name)) : null;
        const baseFx = FX ? FX.totals(document.getElementById('in-feats-baseline')?.value || '') : null;
        const featDelta = FX ? FX.delta(featFx, baseFx) : { fort: 0, ref: 0, will: 0, ac_dodge: 0, ac_natural: 0 };
        window.activeFeatFx = featFx ? { cur: featFx, base: baseFx } : null;
        if (FX) FX.syncOptionControls(featFx);
        renderFeatEffects(FX, featFx, baseFx);
        const combatOptions = FX && featFx ? FX.activeOptions(featFx) : new Set();

        updateQuickTemplateControls();

        // Magic Items Modifiers (Pathfinder 1e Stacking Rules)
        const itemMods = (window.CharacterState && typeof window.CharacterState.getMagicItemModifiers === 'function')
            ? window.CharacterState.getMagicItemModifiers()
            : { ac_natural: 0, ac_deflection: 0, ac_armor: 0, saves_resistance: 0, fort_resistance: 0, ref_resistance: 0, will_resistance: 0, str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 };

        // Basic Text Fields
        basicFields.forEach(field => {
            const input = document.getElementById(`in-${field}`);
            const output = document.getElementById(`out-${field}`);
            if (input && output) {
                if (field === 'feats') {
                    // Custom rendering for feats
                    if (currentFeats.length > 0) {
                        output.innerHTML = currentFeats.map(f => {
                            let featName = (f.name || '').trim();
                            let lookupName = featName;
                            let marks = '';
                            if (window.PMDBLib) {
                                // "Weapon Finesse B" / "Improved Critical (bite) M*": markers become superscripts,
                                // the description comes from the library entry the name links to.
                                const t = window.PMDBLib.parseFeatToken(featName);
                                marks = window.PMDBLib.markHtml(t);
                                featName = t.name + (t.param ? ' ' + t.param : '');
                                lookupName = (t.feat ? t.feat.name : t.name) + (t.param ? ' ' + t.param : '');
                            }
                            const rawDesc = window.getFeatDescription(lookupName, f.description);
                            const safeName = featName.replace(/'/g, "\\'").replace(/"/g, '&quot;');
                            const desc = rawDesc.replace(/'/g, "\\'").replace(/"/g, '&quot;');
                            return `<a href="#" onclick="if(window.showInfoModal) window.showInfoModal('${safeName}', '${desc}', 'Feat'); return false;" class="pf-feat" style="color: inherit; text-decoration: underline dotted;" title="${sanitizeText(featName)}">${sanitizeText(featName)}</a>${marks}`;
                        }).join(', ');
                    } else {
                        output.innerHTML = '';
                    }
                    const wrapFeats = document.getElementById('wrap-feats');
                    if (wrapFeats) {
                        wrapFeats.style.display = currentFeats.length > 0 ? 'block' : 'none';
                    }
                } else {
                    let text = sanitizeText(input.value);
                    if (field === 'alignment' && tpl && tpl.alignment) {
                        text = tpl.alignment;
                    } else if (field === 'fort') {
                        let baseVal = parseInt(text) || 0;
                        baseVal += featDelta.fort;
                        baseVal += (itemMods.saves_resistance || itemMods.fort_resistance || 0);
                        if (tpl) baseVal += tpl.saveDelta.fort;
                        text = formatMod(baseVal);
                    } else if (field === 'ref') {
                        let baseVal = parseInt(text) || 0;
                        baseVal += featDelta.ref;
                        baseVal += (itemMods.saves_resistance || itemMods.ref_resistance || 0);
                        if (tpl) baseVal += tpl.saveDelta.ref;
                        text = formatMod(baseVal);
                    } else if (field === 'will') {
                        let baseVal = parseInt(text) || 0;
                        baseVal += featDelta.will;
                        baseVal += (itemMods.saves_resistance || itemMods.will_resistance || 0);
                        if (tpl) baseVal += tpl.saveDelta.will;
                        // Conditional save modifiers ("+3; +2 vs. enchantments") follow the Will save.
                        const saveNote = (text.match(/;\s*(.+)$/) || [])[1];
                        text = formatMod(baseVal) + (saveNote ? `; ${saveNote}` : '');
                    }
                    output.textContent = text;
                }
            }
        });

        // Template movement modes (e.g. half-dragon wings, ghost flight)
        if (tpl && tpl.speedExtras.length) {
            const outSpeedEl = document.getElementById('out-speed');
            if (outSpeedEl) outSpeedEl.textContent = [outSpeedEl.textContent.trim(), ...tpl.speedExtras].filter(Boolean).join(', ');
        }

        // CR update
        const crInput = document.getElementById('in-cr');
        const outCr = document.getElementById('out-cr');
        let finalCr = 1;
        if (crInput && outCr) {
            let baseCrStr = crInput.value.trim() || '1';
            const effectiveCr = tpl ? tpl.cr : baseCrStr;
            finalCr = parseChallengeRating(effectiveCr);
            if (Number.isFinite(finalCr)) {
                outCr.textContent = effectiveCr;
            } else {
                outCr.textContent = baseCrStr;
            }
        }
        // Mythic rank: "CR 10/MR 4" like the books
        const mrVal = parseInt(document.getElementById('in-mr')?.value, 10) || 0;
        const outMr = document.getElementById('out-mr');
        const wrapMr = document.getElementById('wrap-mr');
        if (outMr && wrapMr) { outMr.textContent = mrVal > 0 ? String(mrVal) : ''; wrapMr.hidden = mrVal <= 0; }
        const outXp = document.getElementById('out-xp');
        const templateXp = outCr ? crToXp[outCr.textContent.trim()] : '';
        if (appliedTemplate && outXp && templateXp) outXp.textContent = templateXp;

        // Stats & Modifiers
        let mods = {};
        const finalScores = {};   // null = no score ("-"); used by live special attacks and DCs
        ['str', 'dex', 'con', 'int', 'wis', 'cha'].forEach(stat => {
            const input = document.getElementById(`in-${stat}`);
            const outScore = document.getElementById(`out-${stat}`);
            const outMod = document.getElementById(`out-${stat}-mod`);
            if (input && outScore && outMod) {
                let score = parseInt(input.value);
                if (tpl) score = tpl.abilities[stat] === null ? NaN : tpl.abilities[stat];
                if (!isNaN(score)) {
                    score += (itemMods[stat] || 0);
                    const mod = calculateModifier(score);
                    mods[stat] = mod;
                    finalScores[stat] = score;
                    outScore.textContent = score;
                    outMod.textContent = `(${formatMod(mod)})`;
                } else {
                    finalScores[stat] = null;
                    outScore.textContent = (tpl && tpl.removed.includes(stat)) ? "—" : "-";
                    outMod.textContent = "";
                    mods[stat] = 0;
                }
            }
        });

        const sizeOpts = ['Fine', 'Diminutive', 'Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan', 'Colossal'];
        let baseSizeVal = document.getElementById('in-size').value;
        const size = (tpl && sizeOpts.includes(baseSizeVal)) ? tpl.size : baseSizeVal;
        const sizeData = sizeMods[size] || { ac_atk: 0, cmb_cmd: 0 };
        const outSize = document.getElementById('out-size');
        if (outSize) {
            outSize.textContent = size;
        }

        // Numbers typed in text (DCs, skills, SLA DCs) follow the stat changes since import (js/mechanics.js)
        const shiftCtx = window.PMDBStatShift
            ? window.PMDBStatShift.context({ hd: templateHd, size, abilities: finalScores,
                armor: document.getElementById('in-armor-name')?.value || '', shield: document.getElementById('in-shield-name')?.value || '' },
                currentFeats.map(f => f.name),
                document.getElementById('in-feats-baseline')?.value || '', document.getElementById('in-stats-baseline')?.value || '')
            : null;
        window.activeStatShift = shiftCtx && shiftCtx.active ? shiftCtx : null;
        const typedHtml = text => (window.activeStatShift ? window.activeStatShift.specialAttacksHtml(text, sanitizeText) : sanitizeText(text));

        // Subtypes
        const typeVal = document.getElementById('in-type') ? document.getElementById('in-type').value : '';
        const subtypeSelects = document.querySelectorAll('.subtype-select');
        let subtypes = [];
        subtypeSelects.forEach(s => {
            if (s.value && s.value !== '-') subtypes.push(s.value);
        });
        const displayedSubtypes = [...subtypes];
        if (tpl) {
            tpl.subtypes.forEach(templateSubtype => {
                if (!displayedSubtypes.some(subtype => subtype.toLowerCase() === templateSubtype.toLowerCase())) {
                    displayedSubtypes.push(templateSubtype);
                }
            });
            if (tpl.augmented) displayedSubtypes.unshift(`augmented ${tpl.augmented}`);
        }
        const outType = document.getElementById('out-type');
        if (outType) {
            const displayedType = tpl ? tpl.type : typeVal.toLowerCase();
            if (displayedSubtypes.length > 0) {
                outType.textContent = `${displayedType} (${displayedSubtypes.join(', ')})`;
            } else {
                outType.textContent = displayedType;
            }
        }

        // Initiative
        const extraInit = parseInt(document.getElementById('in-init-extra').value) || 0;
        let totalInit = mods['dex'] + extraInit;

        totalInit += featFx ? featFx.init : 0;

        const outInit = document.getElementById('out-init');
        if (outInit) outInit.textContent = formatMod(totalInit);

        // Senses
        const senseItems = document.querySelectorAll('.sense-item');
        let sensesArr = [];
        senseItems.forEach(item => {
            const senseName = item.querySelector('.sense-name').value.trim();
            const senseDist = item.querySelector('.sense-dist').value.trim();
            if (senseName && senseName !== '-') {
                sensesArr.push(senseName + (senseDist ? ` ${senseDist}` : ''));
            }
        });
        if (tpl) {
            tpl.senses.forEach(sense => {
                const senseKey = sense.split(/\s+\d/)[0].trim().toLowerCase();
                if (!sensesArr.some(existing => existing.toLowerCase().startsWith(senseKey))) sensesArr.push(sense);
            });
        }
        const outSenses = document.getElementById('out-senses');
        if (outSenses) outSenses.textContent = sensesArr.length > 0 ? sensesArr.join(', ') : '';

        // Hit Points (Auto Calc)
        const hdAmt = templateHd;
        const hdSize = (tpl && tpl.hdSize) ? tpl.hdSize : (parseInt(document.getElementById('in-hd-size').value) || 8);

        const creatureType = tpl ? tpl.type : (document.getElementById('in-type') ? document.getElementById('in-type').value.toLowerCase() : '');
        const hpModStat = (creatureType.includes('undead')) ? mods['cha'] : mods['con'];

        let hpBonus = hdAmt * hpModStat;
        if (featFx && featFx.toughness) {
            hpBonus += Math.max(3, hdAmt) * (featFx.toughnessMult || 1);   // mythic Toughness doubles it
        }

        if (creatureType === 'construct') {
            const constructHpBonus = {
                'Fine': 0, 'Diminutive': 0, 'Tiny': 0, 'Small': 10,
                'Medium': 20, 'Large': 30, 'Huge': 40, 'Gargantuan': 60, 'Colossal': 80
            };
            hpBonus += constructHpBonus[size] || 0;
        }

        // Average HP per die = (size / 2) + 0.5
        const extraHp = parseInt(document.getElementById('in-hp-extra') ? document.getElementById('in-hp-extra').value : 0) || 0;
        const totalHpBonus = hpBonus + extraHp;
        // Characters with several classes keep their mixed Hit Dice ("7d10+6d8") in in-hd-dice;
        // it is used only while it still adds up to the HD amount and no template changes the dice.
        const mixedDice = tpl ? null : parseMixedHitDice(document.getElementById('in-hd-dice')?.value, hdAmt);
        const avgDiceHp = mixedDice
            ? mixedDice.reduce((sum, group) => sum + group.count * ((group.size / 2) + 0.5), 0)
            : hdAmt * ((hdSize / 2) + 0.5);
        const diceLabel = mixedDice ? mixedDice.map(group => `${group.count}d${group.size}`).join('+') : `${hdAmt}d${hdSize}`;
        const avgHp = Math.max(1, Math.floor(avgDiceHp) + totalHpBonus);
        const outHp = document.getElementById('out-hp');
        if (outHp) {
            let bonusStr = totalHpBonus > 0 ? `+${totalHpBonus}` : (totalHpBonus < 0 ? `${totalHpBonus}` : '');
            const hpExtrasStr = tpl && tpl.hpExtras.length ? `; ${tpl.hpExtras.join(', ')}` : '';
            outHp.textContent = `${avgHp} (${diceLabel}${bonusStr})${hpExtrasStr}`;
        }

        // Armor Class (Auto Calc)
        const inAcArmorEl = document.getElementById('in-ac-armor');
        let acArmor = inAcArmorEl ? (parseInt(inAcArmorEl.value) || 0) : (itemMods.ac_armor || 0);
        let acShield = parseInt(document.getElementById('in-ac-shield').value) || 0;
        const baseNatAc = (tpl && tpl.replaceNatAc) ? 0 : (parseInt(document.getElementById('in-ac-natural').value) || 0);
        let acNat = baseNatAc + (tpl ? tpl.natAc : 0);
        if (tpl && tpl.natAcMin !== null && baseNatAc >= tpl.natAcMin) acNat = Math.max(tpl.natAcMin, acNat);
        if (tpl && tpl.natAcFloor !== null && tpl.natAcFloor !== undefined) acNat = Math.max(tpl.natAcFloor, acNat);
        acNat += (itemMods.ac_natural || 0) + featDelta.ac_natural;
        let acDef = (parseInt(document.getElementById('in-ac-deflection').value) || 0) + (itemMods.ac_deflection || 0);
        let acDodge = parseInt(document.getElementById('in-ac-dodge').value) || 0;

        acDodge += featDelta.ac_dodge;
        // Combat Expertise (switched on) never changes the AC line: its dodge bonus (step, +2
        // mythic) is shown on its own option line under the attacks (renderAttacks).
        const ceDodge = combatOptions.has('combat_expertise')
            ? FX.optionStep(parseInt(document.getElementById('in-bab').value, 10) || 0) + (featFx.optionDodge || 0) : 0;

        const defAbsText = document.getElementById('in-def-abilities') ? document.getElementById('in-def-abilities').value.toLowerCase() : '';
        const isIncorporeal = subtypes.concat(tpl ? tpl.subtypes : []).map(s => s.toLowerCase()).includes('incorporeal') || /\bincorporeal\b/.test(defAbsText);

        if (isIncorporeal) {
            const chaBonus = Math.max(1, mods['cha'] || 0);
            if (acDef < chaBonus) acDef = chaBonus;
        }

        let maxDex = 99;
        const maxDexAttr = document.getElementById('in-ac-armor').getAttribute('data-max-dex');
        if (maxDexAttr !== null && maxDexAttr !== '') {
            maxDex = parseInt(maxDexAttr);
        }
        let effectiveDexMod = mods['dex'];
        if (effectiveDexMod > maxDex) effectiveDexMod = maxDex;

        const totalAc = 10 + acArmor + acShield + effectiveDexMod + sizeData.ac_atk + acNat + acDef + acDodge;
        const touchAc = 10 + effectiveDexMod + sizeData.ac_atk + acDef + acDodge;
        const flatAc = 10 + acArmor + acShield + sizeData.ac_atk + acNat + acDef + (mods['dex'] < 0 ? mods['dex'] : 0);

        const outAc = document.getElementById('out-ac');
        if (outAc) {
            let details = [];
            if (acArmor) details.push(`${formatMod(acArmor)} armor`);
            if (acShield) details.push(`${formatMod(acShield)} shield`);
            if (mods['dex']) details.push(`${formatMod(mods['dex'])} Dex`);
            if (sizeData.ac_atk) details.push(`${formatMod(sizeData.ac_atk)} size`);
            if (acNat) details.push(`${formatMod(acNat)} natural`);
            if (acDef) details.push(`${formatMod(acDef)} deflection`);
            if (acDodge) details.push(`${formatMod(acDodge)} dodge`);

            outAc.innerHTML = `${totalAc}, touch ${touchAc}, flat-footed ${flatAc}${details.length > 0 ? ` (${details.join(', ')})` : ''}`;
        }
        window.activeCeDefense = ceDodge ? { dodge: ceDodge, ac: totalAc + ceDodge, touch: touchAc + ceDodge, flat: flatAc } : null;

        // CMB & CMD
        const bab = parseInt(document.getElementById('in-bab').value) || 0;
        const outBabEl = document.getElementById('out-bab');
        if (outBabEl) outBabEl.textContent = formatMod(bab);

        const cmbExtra = parseInt(document.getElementById('in-cmb-extra') ? document.getElementById('in-cmb-extra').value : 0) || 0;
        const cmdExtra = parseInt(document.getElementById('in-cmd-extra') ? document.getElementById('in-cmd-extra').value : 0) || 0;

        let cmbStrMod = mods['str'];
        if (['Fine', 'Diminutive', 'Tiny'].includes(size) || (featFx && featFx.cmbDex)) {
            cmbStrMod = Math.max(mods['str'], mods['dex']);
        }

        const calculatedCmb = bab + cmbStrMod + sizeData.cmb_cmd + cmbExtra;
        const calculatedCmd = 10 + bab + mods['str'] + mods['dex'] + sizeData.cmb_cmd + acDodge + acDef + cmdExtra;

        const inCmbEl = document.getElementById('in-cmb');
        const inCmdEl = document.getElementById('in-cmd');
        const outCmbEl = document.getElementById('out-cmb');
        const outCmdEl = document.getElementById('out-cmd');

        let displayCmb = formatMod(calculatedCmb);
        let displayCmd = String(calculatedCmd);

        if (inCmbEl) {
            if (inCmbEl.dataset.custom === 'true') {
                displayCmb = inCmbEl.value.trim() || formatMod(calculatedCmb);
            } else {
                inCmbEl.value = formatMod(calculatedCmb);
            }
        }
        if (inCmdEl) {
            if (inCmdEl.dataset.custom === 'true') {
                displayCmd = inCmdEl.value.trim() || String(calculatedCmd);
            } else {
                inCmdEl.value = String(calculatedCmd);
            }
        }

        // Combat maneuver feats (Improved / Greater Grapple ...): "+14 (+16 grapple)", "27 (29 vs. grapple)".
        // Built values get the items; printed (imported) text moves by the feats added / removed since import.
        if (FX && featFx) {
            const custom = el => el && el.dataset.custom === 'true';
            if (custom(inCmbEl)) displayCmb = FX.shiftManeuverText(displayCmb, 'cmb', featFx, baseFx);
            else {
                const items = FX.maneuverItems(featFx, 'cmb', calculatedCmb);
                if (items.length) displayCmb += ` (${items.join(', ')})`;
            }
            if (custom(inCmdEl)) displayCmd = FX.shiftManeuverText(displayCmd, 'cmd', featFx, baseFx);
            else {
                const items = FX.maneuverItems(featFx, 'cmd', calculatedCmd);
                if (items.length) displayCmd += ` (${items.join(', ')})`;
            }
            if (window.activeCeDefense) window.activeCeDefense.cmd = parseInt(displayCmd, 10) + window.activeCeDefense.dodge;
        }
        if (outCmbEl) outCmbEl.textContent = displayCmb;
        if (outCmdEl) outCmdEl.textContent = displayCmd;

        // Rich Text Fields (Special Attacks)
        const inSA = document.getElementById('in-special-attacks');
        const outSA = document.getElementById('out-special-attacks');
        if (inSA && outSA) {
            // Picked special attacks (js/mechanics.js): rebuilt from the final numbers on every preview
            const umrCtx = {
                hd: templateHd, abilities: finalScores, size, bab, natAc: acNat, hp: avgHp,
                feats: currentFeats.map(f => f.name)
            };
            window.PMDBUmrContext = () => umrCtx;
            const liveSA = window.PMDBUmr ? window.PMDBUmr.renderAll(umrCtx) : [];
            if (window.PMDBUmr) window.PMDBUmr.refreshRowOutputs(umrCtx);
            const typedSA = inSA.value.trim();
            if (liveSA.length) {
                // mergeInto puts the live lines last: typed part first, then one link per live line
                const lines = liveSA.map(l => l.text);
                const merged = window.PMDBUmr.mergeInto(typedSA, lines);
                const typedPart = merged.slice(0, merged.length - lines.join(', ').length).replace(/,\s*$/, '');
                const links = liveSA.map(l => {
                    const nm = escapeHtml(l.text.split(/\s*[(+]/)[0]).replace(/'/g, "\\'");
                    return `<a href="#" class="pf-live-sa" title="${escapeHtml(l.how || 'Calculated from the current stats')}" onclick="if(window.showInfoModal) window.showInfoModal('${nm}', '', 'Special Attack'); return false;">${escapeHtml(l.text)}</a>`;
                });
                outSA.innerHTML = (typedPart ? [typedHtml(typedPart)] : []).concat(links).join(', ');
            } else {
                outSA.innerHTML = typedHtml(typedSA);
            }
            if (tpl) {
                const existingSA = inSA.value.toLowerCase();
                tpl.specialAttacks.forEach(attack => {
                    // "Smite evil 1/day (...)" -> "smite evil": skip if the user already wrote it
                    const key = attack.split('(')[0].replace(/\d+\/day/i, '').trim().toLowerCase();
                    if (!existingSA.includes(key)) outSA.innerHTML += `${outSA.innerHTML ? '; ' : ''}${sanitizeText(attack)}`;
                });
            }
        }

        // Skills
        const skillItems = document.querySelectorAll('.skill-item');
        let skillsArr = [];
        skillItems.forEach(item => {
            const nameEl = item.querySelector('.skill-name');
            const modEl = item.querySelector('.skill-mod');
            const skillName = nameEl ? nameEl.value : '';
            const skillMod = modEl ? parseInt(modEl.value) : NaN;
            if (skillName && skillName !== '-' && !isNaN(skillMod)) {
                skillsArr.push(`${skillName} ${formatMod(skillMod)}`);
            }
        });
        if (skillsArr.length === 0) {
            const inSkillsEl = document.getElementById('in-skills');
            if (inSkillsEl && inSkillsEl.value.trim()) {
                skillsArr = inSkillsEl.value.split(',').map(s => s.trim()).filter(Boolean);
            }
        }
        skillsArr.sort((a, b) => a.localeCompare(b));
        const outSkills = document.getElementById('out-skills');
        const wrapSkills = document.getElementById('wrap-skills');
        if (outSkills && wrapSkills) {
            if (window.activeStatShift && skillsArr.length) {
                outSkills.innerHTML = skillsArr.map(s => window.activeStatShift.skillHtml(s)).join(', ');
            } else {
                outSkills.textContent = skillsArr.length > 0 ? skillsArr.join(', ') : '';
            }
            wrapSkills.style.display = skillsArr.length > 0 ? 'block' : 'none';
        }

        // Combined Defensive Extras
        let defAbs = document.getElementById('in-def-abilities')?.value.trim() || '';
        let dr = document.getElementById('in-dr')?.value.trim() || '';
        let immune = document.getElementById('in-immune')?.value.trim() || '';
        let resist = document.getElementById('in-resist')?.value.trim() || '';
        let weaknesses = document.getElementById('in-weaknesses')?.value.trim() || '';
        let sr = document.getElementById('in-sr')?.value.trim() || '';

        let immunitiesToAdd = [];
        const lowerType = creatureType;
        if (lowerType.includes('undead') && !immune.toLowerCase().includes('undead traits')) immunitiesToAdd.push('undead traits');
        if (lowerType.includes('construct') && !immune.toLowerCase().includes('construct traits')) immunitiesToAdd.push('construct traits');
        if (subtypes.map(s => s.toLowerCase()).includes('swarm') && !immune.toLowerCase().includes('swarm traits')) immunitiesToAdd.push('swarm traits');

        if (tpl) {
            tpl.immune.forEach(immunity => {
                if (!immune.toLowerCase().includes(immunity.toLowerCase())) immunitiesToAdd.push(immunity);
            });
        }

        if (immunitiesToAdd.length > 0) {
            if (immune && !immune.endsWith(',')) immune += ', ';
            immune += immunitiesToAdd.join(', ');
        }

        // Merge "<list>" text with template tokens, skipping ones already present
        const mergeTokens = (text, tokens) => {
            const parts = text ? text.split(/,(?![^\(]*\))/).map(value => value.trim()).filter(Boolean) : [];
            (tokens || []).forEach(token => {
                if (!parts.some(part => part.toLowerCase() === token.toLowerCase())) parts.push(token);
            });
            return parts.join(', ');
        };

        if (tpl && Object.keys(tpl.resist).length > 0) {
            // Energy resistance: keep the higher value per energy type
            const resistances = resist ? resist.split(',').map(value => value.trim()).filter(Boolean) : [];
            Object.entries(tpl.resist).forEach(([energy, amount]) => {
                const existingIndex = resistances.findIndex(value => new RegExp(`^${energy}\\s+\\d+$`, 'i').test(value));
                if (existingIndex < 0) {
                    resistances.push(`${energy} ${amount}`);
                } else if (parseInt(resistances[existingIndex].match(/\d+/)[0], 10) < amount) {
                    resistances[existingIndex] = `${energy} ${amount}`;
                }
            });
            resist = resistances.join(', ');
        }

        if (tpl) {
            if (tpl.srCrPlus) {
                const srVal = Math.floor(finalCr) + tpl.srCrPlus;
                const existingSr = sr.match(/^\+?(\d+)$/);
                if (srVal > 0 && (!existingSr || parseInt(existingSr[1], 10) < srVal)) sr = String(srVal);
            }
            dr = mergeTokens(dr, tpl.dr);
            defAbs = mergeTokens(defAbs, tpl.defensive);
            weaknesses = mergeTokens(weaknesses, tpl.weaknesses);
        }

        const isInc = subtypes.concat(tpl ? tpl.subtypes : []).map(s => s.toLowerCase()).includes('incorporeal') || defAbs.toLowerCase().includes('incorporeal');
        if (isInc && !defAbs.toLowerCase().includes('incorporeal')) {
            if (defAbs && !defAbs.endsWith(',')) defAbs += ', ';
            defAbs += 'incorporeal';
        }

        // Format defensive tokens as interactive modal links
        const formatDefTokens = (text, category) => {
            if (!text) return '';
            const tokens = String(text).split(/,(?![^\(]*\))/).map(t => t.trim()).filter(Boolean);
            return tokens.map(tok => {
                const safeName = tok.replace(/'/g, "\\'").replace(/"/g, '&quot;');
                return `<a href="#" onclick="if(window.showInfoModal) window.showInfoModal('${safeName}', '', '${category}'); return false;" style="color: inherit; text-decoration: underline dotted;">${tok}</a>`;
            }).join(', ');
        };

        let defExtras = [];
        if (defAbs) defExtras.push(`<span class="pf-label">Defensive Abilities</span> ${formatDefTokens(defAbs, 'Defensive')}`);
        if (dr) defExtras.push(`<span class="pf-label">DR</span> ${sanitizeText(dr)}`);
        if (immune) defExtras.push(`<span class="pf-label">Immune</span> ${formatDefTokens(immune, 'Immunity')}`);
        if (resist) defExtras.push(`<span class="pf-label">Resist</span> ${formatDefTokens(resist, 'Resistance')}`);
        if (weaknesses) defExtras.push(`<span class="pf-label">Weaknesses</span> ${formatDefTokens(weaknesses, 'Weakness')}`);
        if (sr) defExtras.push(`<span class="pf-label">SR</span> ${sanitizeText(sr)}`);

        const wrapDefExtras = document.getElementById('wrap-def-extras');
        const outDefExtras = document.getElementById('out-def-extras');
        if (wrapDefExtras && outDefExtras) {
            outDefExtras.innerHTML = defExtras.join('; ');
            wrapDefExtras.style.display = defExtras.length > 0 ? 'block' : 'none';
        }

        // Format Aura
        const inAura = document.getElementById('in-aura');
        const outAura = document.getElementById('out-aura');
        const wrapAura = document.getElementById('wrap-aura');
        const auraVal = mergeTokens(inAura ? inAura.value.trim() : '', tpl ? tpl.aura : []);
        if (outAura) {
            if (auraVal) {
                const auraTokens = auraVal.split(/,(?![^\(]*\))/).map(t => t.trim()).filter(Boolean);
                outAura.innerHTML = auraTokens.map(tok => {
                    const safeName = tok.replace(/'/g, "\\'").replace(/"/g, '&quot;');
                    return `<a href="#" onclick="if(window.showInfoModal) window.showInfoModal('${safeName}', '', 'Aura'); return false;" style="color: inherit; text-decoration: underline dotted;">${sanitizeText(tok)}</a>`;
                }).join(', ');
            } else {
                outAura.innerHTML = '';
            }
        }
        if (wrapAura) {
            wrapAura.style.display = auraVal ? 'block' : 'none';
        }

        // Format Special Qualities (SQ)
        const inSQ = document.getElementById('in-sq');
        const outSQ = document.getElementById('out-sq');
        const wrapSQ = document.getElementById('wrap-sq');
        const sqVal = mergeTokens(inSQ ? inSQ.value.trim() : '', tpl ? tpl.sq : []);
        if (outSQ) {
            if (sqVal) {
                const sqTokens = sqVal.split(/,(?![^\(]*\))/).map(t => t.trim()).filter(Boolean);
                outSQ.innerHTML = sqTokens.map(tok => {
                    const safeName = tok.replace(/'/g, "\\'").replace(/"/g, '&quot;');
                    return `<a href="#" onclick="if(window.showInfoModal) window.showInfoModal('${safeName}', '', 'Special Quality'); return false;" style="color: inherit; text-decoration: underline dotted;">${sanitizeText(tok)}</a>`;
                }).join(', ');
            } else {
                outSQ.innerHTML = '';
            }
        }
        if (wrapSQ) {
            wrapSQ.style.display = sqVal ? 'block' : 'none';
        }

        // Hide/Show Wrappers
        const hides = ['aura', 'melee', 'ranged', 'special-attacks', 'feats', 'languages', 'sq'];
        hides.forEach(h => checkVisibility(h, true));

        // SLA Hide/Show
        const wrapSlas = document.getElementById('wrap-slas');
        const outSlasList = document.getElementById('out-slas-list');
        const inSlaCl = document.getElementById('in-sla-cl');
        const outSlaCl = document.getElementById('out-sla-cl');
        if (outSlaCl && inSlaCl) {
            let clText = inSlaCl.value.trim();
            if (!clText && outSlasList && outSlasList.children.length > 0) {
                const hdAmt = parseInt(document.getElementById('in-hd-amount').value) || 1;
                let suffix = 'th';
                if (hdAmt % 10 === 1 && hdAmt % 100 !== 11) suffix = 'st';
                else if (hdAmt % 10 === 2 && hdAmt % 100 !== 12) suffix = 'nd';
                else if (hdAmt % 10 === 3 && hdAmt % 100 !== 13) suffix = 'rd';
                clText = `CL ${hdAmt}${suffix}`;
                inSlaCl.placeholder = `Auto: ${clText}`;
            } else {
                inSlaCl.placeholder = "Caster Level (e.g. CL 8th)";
            }
            outSlaCl.textContent = clText ? `(${clText})` : '';
        }
        if (wrapSlas && outSlasList) {
            wrapSlas.style.display = outSlasList.children.length === 0 ? 'none' : 'block';
        }

        // Ecology Hide/Show
        const inEnv = document.getElementById('in-environment');
        const inOrg = document.getElementById('in-organization');
        const inTrs = document.getElementById('in-treasure');

        const env = inEnv ? inEnv.value.trim() : '';
        const org = inOrg ? inOrg.value.trim() : '';
        const trs = inTrs ? inTrs.value.trim() : '';

        const ecologyTitle = document.getElementById('wrap-ecology');
        if (ecologyTitle) {
            ecologyTitle.style.display = (!env && !org && !trs) ? 'none' : 'block';
        }

        const reachEl = document.getElementById('in-reach');
        const spaceEl = document.getElementById('in-space');
        const reach = reachEl ? reachEl.value.trim() : '';
        const space = spaceEl ? spaceEl.value.trim() : '';
        const wrapSpaceReach = document.getElementById('wrap-space-reach');
        const outSpaceReach = document.getElementById('out-space-reach');

        if (wrapSpaceReach && outSpaceReach) {
            let str = [];
            if (space) str.push(`<span class="pf-label">Space</span> ${space}`);
            if (reach) str.push(`<span class="pf-label">Reach</span> ${reach}`);
            outSpaceReach.innerHTML = str.join('; ');
            wrapSpaceReach.style.display = str.length > 0 ? 'block' : 'none';
        }

        if (typeof renderSlas === 'function') renderSlas();
        if (typeof renderAttacks === 'function') renderAttacks();
        if (typeof renderAbilities === 'function') renderAbilities();
        if (typeof renderSpellsPreview === 'function') renderSpellsPreview();
        if (typeof updateGearDisplay === 'function') updateGearDisplay();
        renderLoreFields();
        if (typeof updateStatBadges === 'function') updateStatBadges();
        if (window.PMDBCrCheck) window.PMDBCrCheck.refresh();

        if (typeof window.applyMechanics === 'function') window.applyMechanics();
        if (typeof paginateStatblock === 'function') paginateStatblock();

        autoSave();
    }

    window.updatePreview = updatePreview;

    const templateSelect = document.getElementById('in-template-select');
    const appliedTemplateInput = document.getElementById('in-template-applied');
    const applyTemplateButton = document.getElementById('btn-apply-template');
    const clearTemplateButton = document.getElementById('btn-clear-template');
    function updateQuickTemplateControls() {
        if (applyTemplateButton && templateSelect) {
            applyTemplateButton.disabled = !isSupportedTemplate(templateSelect.value) ||
                templateSelect.value === quickBuildTemplate;
            applyTemplateButton.textContent = quickBuildTemplate ? 'Replace Quick Template' : 'Add to Quick Creature';
        }
        if (clearTemplateButton) clearTemplateButton.disabled = !quickBuildTemplate;
    }

    if (applyTemplateButton && templateSelect && appliedTemplateInput) {
        applyTemplateButton.addEventListener('click', () => {
            if (!isSupportedTemplate(templateSelect.value)) return;
            quickBuildTemplate = templateSelect.value;
            updateQuickTemplateControls();
        });
    }
    if (clearTemplateButton && templateSelect) {
        clearTemplateButton.addEventListener('click', () => {
            quickBuildTemplate = '';
            templateSelect.value = '';
            updateQuickTemplateControls();
        });
    }
    if (templateSelect) templateSelect.addEventListener('change', updateQuickTemplateControls);

    // Once data/template.json is loaded: fill the Quick Build dropdown and re-render
    // (a saved/draft creature may already carry templates in #in-template-applied).
    if (window.PMDBTemplates && window.PMDBTemplates.ready) {
        window.PMDBTemplates.ready.then(templates => {
            if (templateSelect) {
                const current = templateSelect.value;
                templateSelect.replaceChildren(new Option('Choose a template...', ''));
                const kinds = { simple: 'Simple templates', acquired: 'Acquired templates', inherited: 'Inherited templates' };
                Object.entries(kinds).forEach(([kind, label]) => {
                    const group = document.createElement('optgroup');
                    group.label = label;
                    templates.filter(t => (t.kind || 'simple') === kind)
                        .forEach(t => group.appendChild(new Option(`${t.name} (${t.crLabel || 'CR ±'})`, t.name)));
                    if (group.children.length) templateSelect.appendChild(group);
                });
                templateSelect.value = isSupportedTemplate(current) ? current : '';
            }
            updateQuickTemplateControls();
            updatePreview();
        });
    }

    // -------------------------
    // 3. EVENT LISTENERS
    // -------------------------
    function attachGlobalListeners() {
        // Event delegation on the whole controls panel ensures instant reactive updates
        // for ALL inputs, textareas, selects, and dynamically added children with zero latency!
        const controlsPanel = document.getElementById('controls-panel') || document.querySelector('.controls-panel') || document.body;

        controlsPanel.addEventListener('input', e => {
            if (e.target.closest('#tab-quick-creator')) return;
            updatePreview();
        });

        controlsPanel.addEventListener('change', e => {
            if (e.target.closest('#tab-quick-creator')) return;
            updatePreview();
        });

        document.querySelectorAll('input, textarea, select').forEach(el => {
            if (el.closest('#tab-quick-creator')) return;
            el.addEventListener('input', updatePreview);
            el.addEventListener('change', updatePreview);
        });

        document.querySelectorAll('.rich-text-editor').forEach(el => {
            el.addEventListener('input', updatePreview);
        });

        // Stepper adjusters for HP, CMB, CMD
        document.addEventListener('click', (e) => {
            const hpAdjust = e.target.closest('.btn-hp-adjust');
            if (hpAdjust) {
                const step = parseInt(hpAdjust.dataset.step) || 0;
                const inHpExtra = document.getElementById('in-hp-extra');
                if (inHpExtra) {
                    const current = parseInt(inHpExtra.value) || 0;
                    inHpExtra.value = current + step;
                    updatePreview();
                }
                return;
            }

            const hpReset = e.target.closest('.btn-hp-reset');
            if (hpReset) {
                const inHpExtra = document.getElementById('in-hp-extra');
                if (inHpExtra) {
                    inHpExtra.value = 0;
                    updatePreview();
                }
                return;
            }

            const cmbAdjust = e.target.closest('.btn-cmb-adjust');
            if (cmbAdjust) {
                const step = parseInt(cmbAdjust.dataset.step) || 0;
                const inCmbExtra = document.getElementById('in-cmb-extra');
                const inCmb = document.getElementById('in-cmb');
                if (inCmb) delete inCmb.dataset.custom;
                if (inCmbExtra) {
                    const current = parseInt(inCmbExtra.value) || 0;
                    inCmbExtra.value = current + step;
                }
                updatePreview();
                return;
            }

            const cmbReset = e.target.closest('.btn-cmb-reset');
            if (cmbReset) {
                const inCmbExtra = document.getElementById('in-cmb-extra');
                const inCmb = document.getElementById('in-cmb');
                if (inCmb) delete inCmb.dataset.custom;
                if (inCmbExtra) inCmbExtra.value = 0;
                updatePreview();
                return;
            }

            const cmdAdjust = e.target.closest('.btn-cmd-adjust');
            if (cmdAdjust) {
                const step = parseInt(cmdAdjust.dataset.step) || 0;
                const inCmdExtra = document.getElementById('in-cmd-extra');
                const inCmd = document.getElementById('in-cmd');
                if (inCmd) delete inCmd.dataset.custom;
                if (inCmdExtra) {
                    const current = parseInt(inCmdExtra.value) || 0;
                    inCmdExtra.value = current + step;
                }
                updatePreview();
                return;
            }

            const cmdReset = e.target.closest('.btn-cmd-reset');
            if (cmdReset) {
                const inCmdExtra = document.getElementById('in-cmd-extra');
                const inCmd = document.getElementById('in-cmd');
                if (inCmd) delete inCmd.dataset.custom;
                if (inCmdExtra) inCmdExtra.value = 0;
                updatePreview();
                return;
            }
        });

        // Listen for direct typing in CMB / CMD to enable custom override
        const inCmbEl = document.getElementById('in-cmb');
        if (inCmbEl) {
            inCmbEl.addEventListener('input', () => {
                inCmbEl.dataset.custom = 'true';
                updatePreview();
            });
        }
        const inCmdEl = document.getElementById('in-cmd');
        if (inCmdEl) {
            inCmdEl.addEventListener('input', () => {
                inCmdEl.dataset.custom = 'true';
                updatePreview();
            });
        }
    }

    attachGlobalListeners();

    // Type Toggle
    const radios = document.querySelectorAll('input[name="stat_type"]');
    const monsterInputs = document.getElementById('monster-inputs');
    const npcInputs = document.getElementById('npc-inputs');
    const wrapMonsterType = document.getElementById('wrap-monster-type');
    const wrapNpcType = document.getElementById('wrap-npc-type');

    function handleToggle() {
        const checkedRadio = document.querySelector('input[name="stat_type"]:checked');
        const type = checkedRadio ? checkedRadio.value : 'monster';
        const btnMonster = document.getElementById('btn-type-monster');
        const btnNpc = document.getElementById('btn-type-npc');
        if (btnMonster && btnNpc) {
            btnMonster.classList.toggle('active', type === 'monster');
            btnNpc.classList.toggle('active', type === 'npc');
        }
        // NPCs keep their creature type: a Pathfinder NPC statblock shows the
        // "Male tiefling fighter 7" line above the "CN Medium outsider (native)" line.
        if (monsterInputs) monsterInputs.style.display = 'block';
        if (wrapMonsterType) wrapMonsterType.style.display = 'block';
        if (npcInputs) npcInputs.style.display = type === 'monster' ? 'none' : 'block';
        if (wrapNpcType) wrapNpcType.style.display = type === 'monster' ? 'none' : 'block';
        updatePreview();
    }
    radios.forEach(r => r.addEventListener('change', handleToggle));

    // Editing the Hit Dice by hand drops the mixed multiclass dice the character builder stored.
    ['in-hd-amount', 'in-hd-size'].forEach(id => {
        document.getElementById(id)?.addEventListener('input', () => {
            const mixed = document.getElementById('in-hd-dice');
            if (mixed) mixed.value = '';
        });
    });

    // Rich Text Buttons
    document.querySelectorAll('.btn-rt').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            const cmd = btn.getAttribute('data-command');
            document.execCommand(cmd, false, null);
            updatePreview();
        });
    });

    // -------------------------
    // 4. DYNAMIC LISTS
    // -------------------------
    function createDynamicItem(containerId, htmlContent, onRemove) {
        const container = document.getElementById(containerId);
        if (!container) return null;
        const div = document.createElement('div');
        div.className = 'dynamic-item-row';
        div.style.display = 'flex';
        div.style.gap = '10px';
        div.style.marginBottom = '5px';
        div.style.alignItems = 'flex-start';
        div.innerHTML = htmlContent + `<button class="btn-remove-dynamic" style="background:linear-gradient(45deg, #ef4444, #f87171); color:white; border:none; border-radius:4px; padding:6px 12px; cursor:pointer; height:36px; font-weight:bold; box-shadow:0 2px 5px rgba(0,0,0,0.2); transition:all 0.2s;">✕</button>`;

        div.querySelector('.btn-remove-dynamic').addEventListener('click', () => {
            div.remove();
            if (onRemove) onRemove();
            updatePreview();
        });

        div.querySelectorAll('input, select').forEach(el => {
            el.addEventListener('input', updatePreview);
            el.addEventListener('change', updatePreview);
        });

        div.querySelectorAll('.rich-text-editor').forEach(el => {
            el.addEventListener('input', updatePreview);
        });

        container.appendChild(div);
        updatePreview();
        return div;
    }

    // Subtypes
    const commonSubtypes = ['-', 'air', 'aquatic', 'chaotic', 'cold', 'earth', 'evil', 'extraplanar', 'fire', 'goblinoid', 'good', 'incorporeal', 'lawful', 'native', 'shapechanger', 'water'];
    const subtypeOptions = commonSubtypes.map(s => `<option value="${s}">${s}</option>`).join('');
    document.getElementById('btn-add-subtype')?.addEventListener('click', () => {
        createDynamicItem('subtypes-container', `<select class="subtype-select" style="flex: 1; padding: 6px; border-radius: 4px; background: rgba(0,0,0,0.3); color: white; border: 1px solid rgba(255,255,255,0.1); appearance: none;">${subtypeOptions}</select>`);
    });

    // Senses
    const senseOptions = ['-', 'blindsight', 'blindsense', 'darkvision', 'low-light vision', 'scent', 'tremorsense', 'truesight'];
    const senseOptionsHtml = senseOptions.map(o => `<option value="${o}">`).join('');

    document.getElementById('btn-add-sense')?.addEventListener('click', () => {
        createDynamicItem('senses-container', `
            <div class="sense-item" style="display:flex; flex:1; gap:10px;">
                <input type="text" list="senses-list" class="sense-name" placeholder="Sense" style="flex: 2; padding: 6px; border-radius: 4px; background: rgba(0,0,0,0.3); color: white; border: 1px solid rgba(255,255,255,0.1);">
                <datalist id="senses-list">${senseOptionsHtml}</datalist>
                <input type="text" class="sense-dist" placeholder="Dist (e.g. 60 ft.)" style="flex: 1; padding: 6px; border-radius: 4px; background: rgba(0,0,0,0.3); color: white; border: 1px solid rgba(255,255,255,0.1);">
            </div>
        `);
    });

    // Skills
    const commonSkills = ['-', 'Acrobatics', 'Appraise', 'Bluff', 'Climb', 'Craft', 'Diplomacy', 'Disable Device', 'Disguise', 'Escape Artist', 'Fly', 'Handle Animal', 'Heal', 'Intimidate', 'Knowledge (arcana)', 'Knowledge (dungeoneering)', 'Knowledge (engineering)', 'Knowledge (geography)', 'Knowledge (history)', 'Knowledge (local)', 'Knowledge (nature)', 'Knowledge (nobility)', 'Knowledge (planes)', 'Knowledge (religion)', 'Linguistics', 'Perception', 'Perform', 'Profession', 'Ride', 'Sense Motive', 'Sleight of Hand', 'Spellcraft', 'Stealth', 'Survival', 'Swim', 'Use Magic Device'];
    const skillOptionsHtml = commonSkills.map(s => `<option value="${s}">`).join('');
    document.getElementById('btn-add-skill')?.addEventListener('click', () => {
        createDynamicItem('skills-container', `
            <div class="skill-item" style="display:flex; flex:1; gap:10px;">
                <input type="text" list="skill-list" class="skill-name" placeholder="Skill" style="flex: 2; padding: 6px; border-radius: 4px; background: rgba(0,0,0,0.3); color: white; border: 1px solid rgba(255,255,255,0.1);">
                <datalist id="skill-list">${skillOptionsHtml}</datalist>
                <input type="number" class="skill-mod" value="0" style="width: 60px; padding: 6px; border-radius: 4px; background: rgba(0,0,0,0.3); color: white; border: 1px solid rgba(255,255,255,0.1); text-align: center;">
            </div>
        `);
    });

    // SLAs
    function renderSlas() {
        try {
            const list = document.getElementById('out-slas-list');
            if (!list) return;
            list.innerHTML = '';

            const items = document.querySelectorAll('.sla-item');
            // DC context for spells without a written DC: the creature's own offset, else its Cha modifier
            const slaCtx = { offset: null, chaMod: 0 };
            if (window.PMDBLib) {
                const lines = [];
                items.forEach(item => {
                    const f = item.querySelector('.sla-freq'), s = item.querySelector('.sla-spells');
                    lines.push((s && s.value) || '');
                    if (f && f.value && /[—–-]/.test(f.value)) lines.push(f.value.split(/[—–-]/).slice(1).join('-'));
                });
                slaCtx.offset = window.PMDBLib.slaDcOffset(lines);
                // written DCs follow the Cha change since import (js/mechanics.js)
                slaCtx.chaShift = window.activeStatShift ? window.activeStatShift.chaDelta() : 0;
                if (slaCtx.offset !== null) slaCtx.offset += slaCtx.chaShift;
                // final Charisma as shown on the sheet (templates and items included), else the entered score
                const chaScore = parseInt(document.getElementById('out-cha')?.textContent, 10);
                slaCtx.chaMod = calculateModifier(!isNaN(chaScore) ? chaScore : (parseInt(document.getElementById('in-cha')?.value, 10) || 10));
            }
            items.forEach(item => {
                const freqInput = item.querySelector('.sla-freq');
                const spellsInput = item.querySelector('.sla-spells');

                if (!freqInput && !spellsInput) return;

                let freq = freqInput ? (freqInput.value || '').trim() : '';
                let spells = spellsInput ? (spellsInput.value || '').trim() : '';

                if (!freq && !spells) return;

                // Auto-split if freq contains a dash/colon and spells is empty
                if (!spells && freq) {
                    const dashMatch = freq.match(/[\—\–\-\ufffd]/);
                    if (dashMatch) {
                        const actualFreq = freq.substring(0, dashMatch.index).trim();
                        const actualSpells = freq.substring(dashMatch.index + 1).trim();
                        freq = actualFreq;
                        spells = actualSpells;
                    }
                }

                // Clean any replacement characters
                freq = freq.replace(/\ufffd/g, '').replace(/\[object Object\]/g, '').trim();
                spells = spells.replace(/\ufffd/g, '').replace(/\[object Object\]/g, '').replace(/^,\s*|,\s*$/g, '').trim();

                if (!freq && !spells) return;

                const div = document.createElement('div');

                // Check if this row is a Header (e.g. Kitsune Spell-Like Abilities (CL 1st; concentration +4))
                const isHeader = !freq && (/(?:Spell-Like|Spells Known|Spells Prepared|Bloodline|Domains|Prohibited)/i.test(spells) || /^\(?CL\s+/i.test(spells));

                if (isHeader) {
                    div.className = 'pf-property-line';
                    div.style.marginTop = '6px';
                    div.style.marginBottom = '2px';

                    const mCl = spells.match(/^(.*?)\s*(\(CL\s+[^)]+\))$/i);
                    if (mCl) {
                        div.innerHTML = `<span class="pf-label" style="font-size: 1.02rem;">${mCl[1]}</span> <span style="font-style: normal; font-weight: normal; color: var(--sb-text);">${mCl[2]}</span>`;
                    } else {
                        div.innerHTML = `<span class="pf-label" style="font-size: 1.02rem;">${spells}</span>`;
                    }
                } else {
                    div.className = 'pf-property-line special-ability';
                    let html = '';
                    if (freq) html += `<span class="pf-label">${freq}</span>—`;

                    if (spells && window.PMDBLib) {
                        // Every spell links to data/spells.json. A written DC is never changed; a spell
                        // the official stat blocks always give a save gets a calculated DC when none is written.
                        const lib = window.PMDBLib;
                        const esc = lib.escapeHtml;
                        html += lib.slaEntries(spells).map(e => {
                            let note = e.note ? ' ' + esc(e.note) : '';
                            if (note && slaCtx.chaShift) {
                                note = note.replace(/\bDC\s*(\d+)/gi, (m, n) => `<span class="pf-auto-dc" title="was DC ${n}; ${slaCtx.chaShift > 0 ? '+' : ''}${slaCtx.chaShift} Cha">DC ${parseInt(n, 10) + slaCtx.chaShift}</span>`);
                            }
                            if (!e.spell) {
                                // not a spell: a class power (touch of evil ...) or a library rule (summon)
                                const hit = lib.findAbility(e.name);
                                return hit ? `<i><a href="#" class="pf-spell pf-power" data-pm-ability="${esc(e.name)}" title="${esc(hit.kind)}">${esc(e.name)}</a></i>${note}` : `<i>${esc(e.name)}</i>${note}`;
                            }
                            const writtenRaw = (e.note.match(/\bDC\s*(\d+)/i) || [])[1];
                            const written = writtenRaw ? String(parseInt(writtenRaw, 10) + (slaCtx.chaShift || 0)) : writtenRaw;
                            let dcAttr = written ? `${written} (as written)` : '';
                            let auto = '';
                            const lvl = lib.slaLevel(e.spell);
                            if (!e.note && lvl !== null && lib.spellSave(e.spell) === true) {
                                const off = slaCtx.offset !== null ? slaCtx.offset : slaCtx.chaMod;
                                const dc = 10 + lvl + off;
                                const how = slaCtx.offset !== null
                                    ? `10 + spell level ${lvl} + ${off} (the offset of this creature's other DCs)`
                                    : `10 + spell level ${lvl} + Cha modifier ${off}`;
                                dcAttr = `${dc}: ${how}`;
                                auto = ` <span class="pf-auto-dc" title="Calculated: ${esc(how)}">(DC ${dc})</span>`;
                            }
                            return `<i><a href="#" class="pf-spell" data-pm-spell="${esc(e.spell.name)}" data-pm-dc="${esc(dcAttr)}">${esc(e.name)}</a></i>${note}${auto}`;
                        }).join(', ');
                    } else if (spells) {
                        html += spells.split(',').map(s => s.trim()).filter(Boolean).map(tok => `<i>${tok}</i>`).join(', ');
                    }
                    div.innerHTML = html;
                }

                list.appendChild(div);
            });

            // Force wrap-slas display update immediately
            const wrapSlas = document.getElementById('wrap-slas');
            if (wrapSlas) {
                wrapSlas.style.display = list.children.length === 0 ? 'none' : 'block';
            }
        } catch (err) {
            console.error('Error in renderSlas:', err);
        }
    }
    document.getElementById('btn-add-sla')?.addEventListener('click', () => {
        createDynamicItem('slas-container', `
            <div class="sla-item" style="display: flex; flex-direction: column; gap: 5px; flex: 1;">
                <input type="text" class="sla-freq" placeholder="Freq (e.g. At will)" style="padding: 6px; border-radius: 4px; background: rgba(0,0,0,0.3); color: white; border: 1px solid rgba(255,255,255,0.1);">
                <input type="text" class="sla-spells" placeholder="Spells (e.g. detect magic, invisibility)" style="padding: 6px; border-radius: 4px; background: rgba(0,0,0,0.3); color: white; border: 1px solid rgba(255,255,255,0.1);">
            </div>
        `, renderSlas);
        document.querySelectorAll('.sla-item input').forEach(el => el.addEventListener('input', renderSlas));
    });


    // Reference Databases Loading for Interactive Tooltips & Modals.
    // Each file arrives separately; the statblock is redrawn once per burst
    // instead of once per file (it used to re-render 7+ times at startup).
    function refreshPreviewSoon() {
        if (refreshPreviewSoon.queued) return;
        refreshPreviewSoon.queued = true;
        setTimeout(() => {
            refreshPreviewSoon.queued = false;
            if (typeof updatePreview === 'function') updatePreview();
        }, 40);
    }
    // auras, immunities, resistances, weaknesses: one file (data/defenses.json), one request
    PMDBData.json('/data/defenses.json').then(d => {
        window.allAurasDB = d.auras || [];
        window.allImmunitiesDB = d.immunities || [];
        window.allResistancesDB = d.resistances || [];
        window.allWeaknessesDB = d.weaknesses || [];
        refreshPreviewSoon();
    }).catch(e => console.warn('Could not load defenses.json:', e));
    PMDBData.json('/data/special_abilities.json').then(d => { window.allSpecialAbilitiesDB = d; refreshPreviewSoon(); }).catch(e => console.warn('Could not load special_abilities.json:', e));
    // spell_saves.json (which spells take a save DC) and class_features.json for PMDBLib (js/state.js)
    if (window.PMDBLib) window.PMDBLib.load(refreshPreviewSoon);
    // data/cr_table.json for the CR check badges (PMDBCrCheck, js/mechanics.js)
    if (window.PMDBCrCheck) window.PMDBCrCheck.load(refreshPreviewSoon);
    // data/umr.json text_shift rules for numbers inside text (js/mechanics.js)
    if (window.PMDBStatShift) window.PMDBStatShift.load(refreshPreviewSoon);
    // data/umr.json special attack picker (js/mechanics.js)
    if (window.PMDBUmr) {
        window.PMDBUmr.load(refreshPreviewSoon);
        window.PMDBUmr.bind(refreshPreviewSoon);
    }
    // data/feat_effects.json (js/mechanics.js) and the Power Attack / Deadly Aim / Combat Expertise switches
    if (window.PMDBFeatEffects) {
        window.PMDBFeatEffects.load(refreshPreviewSoon);
        window.PMDBFeatEffects.bindOptionControls(() => { renderAttacks(); updatePreview(); });
    }

    // =========================================================
    // ATTACK SYSTEM
    // Pure Raw text field mode for Melee & Ranged attacks
    // =========================================================

    function buildMeleeRowHtml(mode) {
        return `
            <input type="hidden" class="atk-mode" value="raw">
            <textarea class="atk-raw" rows="2"
                placeholder="e.g. mwk rapier +12 (1d6+5/18-20 plus 5 precision) or 2 claws +9 (1d4+4), bite +9 (1d6+4)"
                style="flex:1; padding:8px 10px; border-radius:8px; background:rgba(0,0,0,0.35);
                       color:#f0e6d0; border:1px solid rgba(255,200,100,0.3); resize:vertical; overflow-y:auto;
                       font-family:inherit; font-size:0.98rem; min-height:56px; line-height:1.45;
                       box-shadow:inset 0 2px 6px rgba(0,0,0,0.3); transition:border-color 0.2s;"
                onfocus="this.style.borderColor='rgba(255,200,100,0.6)'"
                onblur="this.style.borderColor='rgba(255,200,100,0.3)'"></textarea>
        `;
    }

    function buildRangedRowHtml(mode) {
        return `
            <input type="hidden" class="atk-mode" value="raw">
            <textarea class="atk-raw" rows="2"
                placeholder="e.g. mwk composite longbow +11 (1d8+3/x3) or 4 javelins +8 (1d6+2)"
                style="flex:1; padding:8px 10px; border-radius:8px; background:rgba(0,0,0,0.35);
                       color:#f0e6d0; border:1px solid rgba(100,200,255,0.3); resize:vertical; overflow-y:auto;
                       font-family:inherit; font-size:0.98rem; min-height:56px; line-height:1.45;
                       box-shadow:inset 0 2px 6px rgba(0,0,0,0.3); transition:border-color 0.2s;"
                onfocus="this.style.borderColor='rgba(100,200,255,0.6)'"
                onblur="this.style.borderColor='rgba(100,200,255,0.3)'"></textarea>
        `;
    }

    function addAttackRow(containerId, mode, buildFn) {
        const container = document.getElementById(containerId);
        if (!container) return null;

        function attachListeners(div) {
            // Remove button
            const removeBtn = div.querySelector('.btn-remove-dynamic');
            if (removeBtn) {
                removeBtn.addEventListener('click', () => {
                    div.remove();
                    renderAttacks();
                    updatePreview();
                });
            }

            // All inputs/selects/textareas
            div.querySelectorAll('input, select, textarea').forEach(el => {
                el.addEventListener('input', () => { renderAttacks(); updatePreview(); });
                el.addEventListener('change', () => { renderAttacks(); updatePreview(); });
            });

            // Auto-resize textarea
            div.querySelectorAll('textarea').forEach(ta => {
                ta.addEventListener('input', () => {
                    ta.style.height = 'auto';
                    ta.style.height = ta.scrollHeight + 'px';
                });
            });
        }

        const div = document.createElement('div');
        div.className = 'dynamic-item-row attack-dynamic-row';
        div.style.cssText = 'display:flex; gap:8px; margin-bottom:8px; align-items:flex-start; width:100%; box-sizing:border-box;';
        div.innerHTML = buildFn(mode) +
            `<button type="button" class="btn-remove-dynamic" title="Remove attack"
                style="background:linear-gradient(45deg,#ef4444,#f87171);color:white;border:none;
                       border-radius:6px;padding:0;width:38px;height:38px;cursor:pointer;font-weight:bold;
                       box-shadow:0 2px 5px rgba(0,0,0,0.2);transition:all 0.2s;flex-shrink:0;display:flex;align-items:center;justify-content:center;">✕</button>`;

        attachListeners(div);
        container.appendChild(div);
        return div;
    }

    // Melee & Ranged Attacks — render
    function renderAttacks() {
        const bab = parseInt(document.getElementById('in-bab').value) || 0;
        const baseSize = document.getElementById('in-size').value;
        const baseStrScore = parseInt(document.getElementById('in-str').value);
        const baseDexScore = parseInt(document.getElementById('in-dex').value);
        const modOf = score => isNaN(score) ? 0 : Math.floor((score - 10) / 2);

        // Templates (Advanced, Giant, Vampire...) change Str/Dex and size; CALC rows use the
        // templated values directly, RAW rows get the difference added to their numbers.
        const tplFx = window.activeTemplateEffects;
        const size = tplFx ? tplFx.size : baseSize;
        const sizeData = sizeMods[size] || { ac_atk: 0, cmb_cmd: 0 };
        const strScore = tplFx ? (tplFx.abilities.str === null ? NaN : tplFx.abilities.str) : baseStrScore;
        const dexScore = tplFx ? (tplFx.abilities.dex === null ? NaN : tplFx.abilities.dex) : baseDexScore;
        const strMod = modOf(strScore);
        const dexMod = modOf(dexScore);
        const rawSizeAtkDelta = sizeData.ac_atk - ((sizeMods[baseSize] || { ac_atk: 0 }).ac_atk);
        const rawStrDelta = strMod - modOf(baseStrScore);
        const rawDexDelta = dexMod - modOf(baseDexScore);

        // RAW attack lines are printed numbers: they keep everything the stat block already
        // counts and change only by what differs now (BAB, template Str/Dex/size, weapon feats
        // added or removed since import). Each attack is matched by its own name, so Weapon
        // Focus (bite) changes the bite and nothing else. opts: the combat options to fold in
        // (empty for the stat block line, the switched-on ones for the option line).
        function applyPAtoRaw(text, rawEl, babVal, isMelee, opts) {
            if (!text) return text;

            const baseBab = parseInt(rawEl.getAttribute('data-base-bab'), 10);
            const babDiff = isNaN(baseBab) ? 0 : babVal - baseBab;
            const FX = window.PMDBFeatEffects;
            const cur = window.activeFeatFx ? window.activeFeatFx.cur : null;
            const base = window.activeFeatFx ? window.activeFeatFx.base : null;
            const none = { attack: 0, damage: 0, threat: 0 };
            const options = opts || new Set();
            const step = FX ? FX.optionStep(babVal) : 0;
            const powerAttack = isMelee && options.has('power_attack');
            const deadlyAim = !isMelee && options.has('deadly_aim');
            const expertise = isMelee && options.has('combat_expertise');
            const tplAtkDelta = (isMelee ? rawStrDelta : rawDexDelta) + rawSizeAtkDelta;
            const tplDmgDelta = isMelee ? rawStrDelta : 0;

            const attackRe = /([+-]\d+(?:\/[+-]?\d+)*)\s*\(\s*(\d+d\d+)(?:\s*([+-])\s*(\d+))?([^\)]*)\)/gi;
            const count = (text.match(attackRe) || []).length;
            // secondary natural attacks print -5 (-2 with Multiattack) below the primary ones (all rows of the list)
            const listEl = rawEl.closest('#melee-container, #ranged-container');
            const listText = listEl ? [...listEl.querySelectorAll('.atk-raw')].map(el => el.value).join(', ') : text;
            const topBonus = Math.max(...[...listText.matchAll(attackRe)].map(m => parseInt(m[1], 10)).filter(n => !isNaN(n)), -99);
            let index = 0;
            let prevEnd = 0;

            return text.replace(attackRe, (match, atkStr, diceStr, sign, dmgVal, critStr, offset) => {
                // the attack's name: text since the previous attack, without "," / "or" / "and"
                const name = text.slice(prevEnd, offset).replace(/^[\s,;]*(?:(?:or|and)\b)?\s*/i, '').trim();
                prevEnd = offset + match.length;
                const first = index === 0;
                index++;

                const now = FX && cur ? FX.weaponBonus(cur, name) : none;
                const then = FX && base ? FX.weaponBonus(base, name) : none;
                let optAtk = 0;
                let optDmg = 0;
                let furiousRefund = 0;
                if (powerAttack) {
                    // a lone natural attack (Str x1.5): the only attack of the only melee row, no "2 claws"
                    const rows = document.querySelectorAll('#melee-container .dynamic-item-row').length;
                    const several = /^\s*(\d+)\s/.test(name) && parseInt(name, 10) > 1;
                    // printed damage shows how much Str the attack adds: 1.5x Str -> x3, 0.5x Str -> x1
                    const s = modOf(baseStrScore);
                    const printedDmg = sign && dmgVal ? parseInt(sign + dmgVal, 10) : 0;
                    let strShare = '';
                    if (s >= 2 && FX.isNatural(name)) {
                        if (printedDmg >= Math.floor(s * 1.5) && Math.floor(s * 1.5) > s) strShare = 'high';
                        else if (printedDmg <= Math.floor(s / 2)) strShare = 'low';
                        else strShare = 'normal';
                    }
                    const secondary = FX.isNatural(name) && topBonus - parseInt(atkStr, 10) >= 2;
                    const mult = FX.powerAttackMultiplier(name, { lone: count === 1 && rows <= 1 && !several, count: several ? 2 : count, strShare, secondary });
                    optAtk -= step;
                    optDmg += FX.optionDamage(cur, 'power_attack', step, mult);
                    // Furious Focus: no Power Attack penalty on the first attack with a two-handed weapon
                    if (cur.furiousFocus && first && mult === 3 && !FX.isNatural(name)) furiousRefund = step;
                }
                if (deadlyAim) { optAtk -= step; optDmg += FX.optionDamage(cur, 'deadly_aim', step, 2); }
                if (expertise) optAtk -= step;

                const atkShift = babDiff + tplAtkDelta + (now.attack - then.attack) + optAtk;
                const newAtkStr = atkStr.split('/').map((v, i) => {
                    const val = parseInt(v, 10);
                    if (isNaN(val)) return v;
                    const newVal = val + atkShift + (i === 0 ? furiousRefund : 0);
                    return (newVal >= 0 ? '+' : '') + newVal;
                }).join('/');

                const newDmgVal = (sign && dmgVal ? parseInt(sign + dmgVal, 10) : 0)
                    + optDmg + (now.damage - then.damage) + tplDmgDelta;
                // Improved Natural Attack added / removed since import: dice one step up / down
                let newDmgStr = (now.dice - then.dice) && FX ? FX.stepDice(diceStr, now.dice - then.dice) : diceStr;
                if (newDmgVal !== 0) newDmgStr += (newDmgVal > 0 ? '+' : '') + newDmgVal;

                // Improved Critical added (+1) or removed (-1) since import doubles / halves the threat range
                let finalCrit = critStr || '';
                const threatSteps = now.threat - then.threat;
                if (threatSteps && FX) {
                    const m = finalCrit.match(/^\/(\d+)[-\u2013]20/);
                    const lo = FX.shiftThreat(m ? parseInt(m[1], 10) : 20, threatSteps);
                    finalCrit = FX.threatText(lo) + (m ? finalCrit.slice(m[0].length) : finalCrit);
                }
                // mythic Improved Critical: critical multiplier +1
                if ((now.crit - then.crit) && FX) finalCrit = FX.shiftCritMult(finalCrit, now.crit - then.crit);

                return newAtkStr + ' (' + newDmgStr + finalCrit + ')';
            });
        }

        function processRow(item, isMelee, opts) {
            const mode = item.querySelector('.atk-mode') ? item.querySelector('.atk-mode').value : 'calc';
            const featList = window.activeFeats ? window.activeFeats.map(f => (typeof f === 'object' && f !== null ? (f.name || '') : String(f || '')).toLowerCase()) : [];

            if (mode === 'raw') {
                const rawEl = item.querySelector('.atk-raw');
                if (rawEl && rawEl.value.trim()) {
                    let rawText = sanitizeText(rawEl.value.trim());
                    rawText = applyPAtoRaw(rawText, rawEl, bab, isMelee, opts);
                    return rawText;
                }
                return null;
            }
            // CALC mode
            const count = item.querySelector('.atk-count') ? item.querySelector('.atk-count').value : '';
            const type = item.querySelector('.atk-type') ? item.querySelector('.atk-type').value : '';
            if (!type || type === '-') return null;
            const isMw = item.querySelector('.atk-mw') ? item.querySelector('.atk-mw').checked : false;

            // Defaults (if weapon is not in DB or is Ranged)
            let isSecondary = item.querySelector('.atk-sec') ? item.querySelector('.atk-sec').checked : false;
            let dice = item.querySelector('.atk-dice') ? item.querySelector('.atk-dice').value.trim() : '1d4';
            let strMult = item.querySelector('.atk-str-mult') ? parseFloat(item.querySelector('.atk-str-mult').value) : 1;
            let extra = item.querySelector('.atk-extra') ? item.querySelector('.atk-extra').value.trim() : '';
            let isNatural = false;
            let critStr = '';

            // Identify Weapon in DB
            const weaponObj = window.allWeaponsDB ? window.allWeaponsDB.find(w => w.name.toLowerCase() === type.toLowerCase()) : null;
            if (weaponObj) {
                isNatural = weaponObj.category ? weaponObj.category.toLowerCase().includes('natural') : false;
                dice = weaponObj.damage || weaponObj.dmg || dice;
                if (weaponObj.str_mult !== undefined) strMult = weaponObj.str_mult;
                critStr = weaponObj.crit && weaponObj.crit !== 'x2' && weaponObj.crit !== '20/x2' ? `/${weaponObj.crit}` : '';
            }

            // Combat options (Power Attack / Deadly Aim / Combat Expertise) only while switched on
            const FX = window.PMDBFeatEffects;
            const cur = window.activeFeatFx ? window.activeFeatFx.cur : null;
            const options = opts || new Set();
            const step = FX ? FX.optionStep(bab) : 0;
            let paPenalty = 0;
            let paBonus = 0;
            let furiousRefund = 0;

            if (isMelee && options.has('power_attack')) {
                const mult = strMult >= 1.5 ? 3 : (strMult <= 0.5 || isSecondary) ? 1 : 2;
                paBonus = FX.optionDamage(cur, 'power_attack', step, mult);
                paPenalty = -step;
                // Furious Focus: no penalty on the first attack with a two-handed weapon
                if (cur.furiousFocus && strMult >= 1.5) furiousRefund = step;
            } else if (!isMelee && options.has('deadly_aim')) {
                paPenalty = -step;
                paBonus = FX.optionDamage(cur, 'deadly_aim', step, 2);
            }
            if (isMelee && options.has('combat_expertise')) paPenalty -= step;

            // Weapon Focus / Specialization (only for the weapon the feat names) / Masterwork
            let featAtkBonus = isMw ? 1 : 0;
            let featDmgBonus = 0;
            const weaponFx = FX && cur ? FX.weaponBonus(cur, type) : { attack: 0, damage: 0, threat: 0, dice: 0, crit: 0 };
            featAtkBonus += weaponFx.attack;
            featDmgBonus += weaponFx.damage;
            // Improved Natural Attack: dice one step larger
            if (weaponFx.dice && dice) dice = FX.stepDice(dice, weaponFx.dice);

            // Weapon Training parser: "weapon training (blades) +2" or "weapon training +1"
            featList.forEach(f => {
                if (f.includes('weapon training')) {
                    let match = f.match(/\+(\d+)/);
                    if (match) {
                        let val = parseInt(match[1]);
                        featAtkBonus += val;
                        featDmgBonus += val;
                    }
                }
            });

            // Enhancement bonus from name (e.g. "+1 Longsword")
            let matchEnh = type.match(/\+(\d+)/);
            if (matchEnh) {
                let val = parseInt(matchEnh[1]);
                if (!isMw || val > 1) { // Enhancement overrides MW bonus, does not stack
                    featAtkBonus = featAtkBonus - (isMw ? 1 : 0) + val;
                }
                featDmgBonus += val;
            }

            let atkMod = isMelee ? strMod : dexMod;
            let dmgStatMod = strMod;
            if (isMelee) {
                if ((cur && cur.finesse) || ['Fine', 'Diminutive', 'Tiny'].includes(size)) {
                    const isFinesseEligible = weaponObj && (
                        (weaponObj.type && weaponObj.type.includes('Light')) ||
                        (weaponObj.category && weaponObj.category.includes('Light')) ||
                        (weaponObj.category && weaponObj.category.includes('Natural')) ||
                        (weaponObj.special && typeof weaponObj.special === 'string' && weaponObj.special.toLowerCase().includes('finesse'))
                    );
                    if (isFinesseEligible) {
                        atkMod = Math.max(strMod, dexMod);
                        // mythic Weapon Finesse: Dex on damage as well
                        if (dexMod > strMod && cur && cur.finesseDamage) {
                            dmgStatMod = dexMod;
                        }
                    } else if (!weaponObj) {
                        atkMod = Math.max(strMod, dexMod);
                        if (dexMod > strMod) dmgStatMod = dexMod;
                    }
                }
            } else {
                // Ranged logic
                if (weaponObj) {
                    const wName = weaponObj.name.toLowerCase();
                    if (wName.includes('crossbow') || wName.includes('firearm')) {
                        dmgStatMod = 0; // Crossbows/Firearms ignore STR bonus and penalty
                    } else if (wName.includes('bow')) {
                        if (!wName.includes('composite')) {
                            dmgStatMod = Math.min(0, strMod); // Bows take STR penalty but NO STR bonus
                        } else {
                            // Composite bows have a rating, e.g. "Composite (+2) Longbow"
                            let compMatch = wName.match(/\+\s*(\d+)/);
                            let rating = compMatch ? parseInt(compMatch[1]) : 0;
                            // Take penalty if negative, or up to rating if positive
                            dmgStatMod = Math.min(rating, strMod);
                        }
                    }
                } else {
                    // Fallback for unknown ranged weapons
                    dmgStatMod = Math.min(0, strMod);
                }
            }

            let secPenalty = 0;
            if (isSecondary) {
                if (isNatural) {
                    secPenalty = cur && cur.multiattack ? -2 : -5;
                } else {
                    let isLight = weaponObj && (weaponObj.category.includes('Light') || weaponObj.special.toLowerCase().includes('finesse'));
                    if (cur && cur.twoWeapon) {
                        secPenalty = isLight ? -2 : -4;
                    } else {
                        secPenalty = isLight ? -4 : -8;
                    }
                }
            }

            const total = bab + atkMod + sizeData.ac_atk + secPenalty + paPenalty + featAtkBonus + furiousRefund;

            // Generate iterative attacks
            let iteratives = [total];
            if (!isSecondary && !isNatural && bab > 5) {
                for (let i = 1; i <= Math.floor((bab - 1) / 5); i++) {
                    let iterTotal = bab - (i * 5) + atkMod + sizeData.ac_atk + secPenalty + paPenalty + featAtkBonus;
                    iteratives.push(iterTotal);
                }
            }
            let atkStrArr = iteratives.map(v => formatMod(v));
            let finalAtkBonus = atkStrArr.join('/');

            let dmgStr = '';
            if (dice) {
                const bonus = Math.floor(dmgStatMod * strMult) + paBonus + featDmgBonus;

                // Improved Critical for this weapon doubles its threat range
                if (weaponFx.threat && FX) {
                    const m = critStr.match(/^\/(\d+)-20/);
                    critStr = FX.threatText(FX.shiftThreat(m ? parseInt(m[1], 10) : 20, 1)) + (m ? critStr.slice(m[0].length) : critStr);
                }
                if (weaponFx.crit && FX) critStr = FX.shiftCritMult(critStr, weaponFx.crit);

                dmgStr = dice + (bonus !== 0 ? (bonus > 0 ? '+' : '') + bonus : '') + critStr;
                if (extra) dmgStr += ' ' + extra;
            }
            let nameStr = type;
            if (count && parseInt(count) > 1) {
                nameStr = type.endsWith('s') ? `${count} ${type}` : `${count} ${type}s`;
            }
            return `${nameStr} ${finalAtkBonus}${dmgStr ? ' (' + dmgStr + ')' : ''}`;
        }



        // Stat block lines never fold in Power Attack / Deadly Aim / Combat Expertise; while one is
        // switched on, its own line follows ("Power Attack: greatclub +12/+7 (2d8+16)"), and
        // Combat Expertise adds the AC and CMD it gives. server/monster_formatter.py writes the
        // same lines into the record's CombatOptions field.
        const FXo = window.PMDBFeatEffects;
        const curFx = window.activeFeatFx ? window.activeFeatFx.cur : null;
        const activeOpts = FXo && curFx ? FXo.activeOptions(curFx) : new Set();
        const meleeOpts = new Set([...activeOpts].filter(o => o !== 'deadly_aim'));
        const rangedOpts = new Set([...activeOpts].filter(o => o === 'deadly_aim'));

        // rows imported after " or " are alternative full attacks (row.dataset.join, js/state.js)
        const joinRows = arr => arr.map((r, i) => (i ? (r.join === 'or' ? ' or ' : ', ') : '') + r.text).join('');
        const collect = (sel, isMelee, opts) => {
            const arr = [];
            document.querySelectorAll(sel + ' .dynamic-item-row').forEach(item => {
                const r = processRow(item, isMelee, opts);
                if (r) arr.push({ text: r, join: item.dataset.join || '' });
            });
            return arr;
        };
        const showOptionLine = (kind, opts, arr) => {
            const wrap = document.getElementById(`wrap-${kind}-options`);
            const out = document.getElementById(`out-${kind}-options`);
            const label = document.getElementById(`out-${kind}-options-label`);
            if (!wrap || !out || !label) return;
            if (!opts.size || !arr.length) { wrap.hidden = true; out.textContent = ''; label.textContent = ''; return; }
            let text = joinRows(arr);
            const ce = window.activeCeDefense;
            if (opts.has('combat_expertise') && ce) {
                text += `; AC ${ce.ac}, touch ${ce.touch}, flat-footed ${ce.flat}` + (Number.isFinite(ce.cmd) ? `; CMD ${ce.cmd}` : '');
            }
            const ORDER = ['power_attack', 'combat_expertise', 'deadly_aim'];   // same order as the server
            label.textContent = [...opts].sort((x, y) => ORDER.indexOf(x) - ORDER.indexOf(y)).map(FXo.optionLabel).join(', ');
            out.innerHTML = text;
            wrap.hidden = false;
        };

        // Melee
        const meleeArr = collect('#melee-container', true, new Set());
        const outMelee = document.getElementById('out-melee');
        const wrapMelee = document.getElementById('wrap-melee');
        if (outMelee && wrapMelee) {
            outMelee.innerHTML = joinRows(meleeArr);
            wrapMelee.style.display = meleeArr.length > 0 ? 'block' : 'none';
        }
        showOptionLine('melee', meleeOpts, meleeOpts.size ? collect('#melee-container', true, meleeOpts) : []);

        // Ranged
        const rangedArr = collect('#ranged-container', false, new Set());
        const outRanged = document.getElementById('out-ranged');
        const wrapRanged = document.getElementById('wrap-ranged');
        if (outRanged && wrapRanged) {
            outRanged.innerHTML = joinRows(rangedArr);
            wrapRanged.style.display = rangedArr.length > 0 ? 'block' : 'none';
        }
        showOptionLine('ranged', rangedOpts, rangedOpts.size ? collect('#ranged-container', false, rangedOpts) : []);
    }

    document.getElementById('btn-add-melee')?.addEventListener('click', () => {
        addAttackRow('melee-container', 'raw', buildMeleeRowHtml);
        renderAttacks();
        updatePreview();
    });

    document.getElementById('btn-add-ranged')?.addEventListener('click', () => {
        addAttackRow('ranged-container', 'raw', buildRangedRowHtml);
        renderAttacks();
        updatePreview();
    });

    // Special Abilities (Rich Text)
    function renderAbilities() {
        const outAbilitiesList = document.getElementById('out-special-abilities-list');
        const wrapSpecialAbilities = document.getElementById('wrap-special-abilities');
        outAbilitiesList.innerHTML = '';
        let hasAbilities = false;
        document.querySelectorAll('.sa-item').forEach(card => {
            const name = sanitizeText(card.querySelector('.sa-name').value);
            const desc = sanitizeText(card.querySelector('.sa-desc').innerHTML);
            if (name || desc) {
                const div = document.createElement('div');
                div.className = 'special-ability pf-property-line';
                const shownDesc = window.activeStatShift ? window.activeStatShift.dcsHtml(desc, card.querySelector('.sa-name').value, false) : desc;
                div.innerHTML = `<span class="pf-label">${name}</span> ${shownDesc}`;
                outAbilitiesList.appendChild(div);
                hasAbilities = true;
            }
        });
        if (wrapSpecialAbilities) {
            wrapSpecialAbilities.style.display = hasAbilities ? 'block' : 'none';
        }
    }
    document.getElementById('btn-add-ability')?.addEventListener('click', () => {
        createDynamicItem('special-abilities-container', `
            <div class="sa-item" style="display: flex; flex-direction: column; gap: 5px; flex: 1; border: 1px solid rgba(255,255,255,0.1); padding: 10px; border-radius: 6px; background: rgba(0,0,0,0.2);">
                <input type="text" class="sa-name" placeholder="Ability Name (e.g. Breath Weapon (Su))" style="padding: 6px; border-radius: 4px; background: rgba(0,0,0,0.3); color: white; border: 1px solid rgba(255,255,255,0.1); font-weight: bold;">
                <div class="sa-desc rich-text-editor" contenteditable="true" style="min-height: 40px; padding: 6px; border-radius: 4px; background: rgba(0,0,0,0.3); color: white; border: 1px solid rgba(255,255,255,0.1);"></div>
            </div>
        `, renderAbilities);
        document.querySelectorAll('.sa-item input, .sa-item .rich-text-editor').forEach(el => {
            el.addEventListener('input', () => {
                renderAbilities();
                updatePreview();
            });
        });
    });


    // -------------------------
    // 5. SAVE / LOAD / EXPORT
    // -------------------------
    let currentEditingIndex = null;
    let currentEditingMonsterId = null;
    let originalLoadedName = '';

    function updateSaveButtonLabels() {
        const btnSave = document.getElementById('btn-save-database');
        const mobBtnSave = document.getElementById('mob-btn-save-database');
        const inNameEl = document.getElementById('in-name');
        const currentName = inNameEl ? inNameEl.value.trim() : '';

        let text = 'Save';
        let title = 'Save creature to database';

        if (currentEditingMonsterId && originalLoadedName) {
            if (currentName && currentName.toLowerCase() !== originalLoadedName.toLowerCase()) {
                text = 'Save';
                title = `Save changes (Original was: "${originalLoadedName}")`;
            } else {
                text = 'Update';
                title = `Update "${originalLoadedName}" in database`;
            }
        }
        if (btnSave) {
            btnSave.textContent = text;
            btnSave.title = title;
        }
        if (mobBtnSave) {
            mobBtnSave.textContent = text;
        }
    }
    window.updateSaveButtonLabels = updateSaveButtonLabels;

    function serializeState(saveAsNew = false) {
        let state = { basic: {}, html: {}, dynamic: {} };
        if (!saveAsNew) {
            if (currentEditingIndex !== null && currentEditingIndex !== undefined) {
                state._global_index = currentEditingIndex;
            }
            if (currentEditingMonsterId) {
                state.id = currentEditingMonsterId;
            }
        } else {
            state.save_as_new = true;
        }
        // Basic inputs
        document.querySelectorAll('input[id^="in-"], select[id^="in-"], textarea[id^="in-"]').forEach(el => {
            if (el.type === 'radio') {
                if (el.checked) state.basic[el.name] = el.value;
            } else {
                state.basic[el.id] = el.value;
            }
        });
        const checkedStatType = document.querySelector('input[name="stat_type"]:checked');
        if (checkedStatType) {
            state.basic['stat_type'] = checkedStatType.value;
        }
        // Rich text
        document.querySelectorAll('.rich-text-editor[id^="in-"]').forEach(el => {
            state.html[el.id] = el.innerHTML;
        });

        // Capture calculated values for top-level database exports
        const outHpEl = document.getElementById('out-hp');
        if (outHpEl) state.basic['in-hp'] = outHpEl.textContent.trim();
        const outInitEl = document.getElementById('out-init');
        if (outInitEl) state.basic['in-init'] = outInitEl.textContent.trim();
        const outCrEl = document.getElementById('out-cr');
        if (outCrEl && outCrEl.textContent.trim() && !document.getElementById('in-template-applied')?.value) {
            state.basic['in-cr'] = outCrEl.textContent.trim();
        }
        const outAcEl = document.getElementById('out-ac');
        if (outAcEl && outAcEl.textContent.trim()) state.basic['in-ac'] = outAcEl.textContent.trim();
        // Dynamic lists
        state.dynamic.subtypes = Array.from(document.querySelectorAll('.subtype-select')).map(el => el.value);
        state.dynamic.senses = Array.from(document.querySelectorAll('.sense-item')).map(el => ({
            name: el.querySelector('.sense-name').value,
            dist: el.querySelector('.sense-dist').value
        }));
        state.dynamic.skills = Array.from(document.querySelectorAll('.skill-item')).map(el => ({
            name: el.querySelector('.skill-name').value,
            mod: el.querySelector('.skill-mod').value
        }));
        state.dynamic.slas = Array.from(document.querySelectorAll('.sla-item')).map(el => ({
            freq: el.querySelector('.sla-freq').value,
            spells: el.querySelector('.sla-spells').value
        }));
        state.dynamic.melee = Array.from(document.querySelectorAll('#melee-container .dynamic-item-row')).map(el => {
            const mode = el.querySelector('.atk-mode') ? el.querySelector('.atk-mode').value : 'calc';
            if (mode === 'raw') {
                const item = { mode: 'raw', rawText: el.querySelector('.atk-raw') ? el.querySelector('.atk-raw').value : '' };
                if (el.dataset.join === 'or') item.join = 'or';
                return item;
            }
            return {
                mode: 'calc',
                count: el.querySelector('.atk-count') ? el.querySelector('.atk-count').value : '',
                type: el.querySelector('.atk-type') ? el.querySelector('.atk-type').value : '',
                sec: el.querySelector('.atk-sec') ? el.querySelector('.atk-sec').checked : false,
                dice: el.querySelector('.atk-dice') ? el.querySelector('.atk-dice').value : '',
                mult: el.querySelector('.atk-str-mult') ? el.querySelector('.atk-str-mult').value : '1',
                extra: el.querySelector('.atk-extra') ? el.querySelector('.atk-extra').value : ''
            };
        });
        state.dynamic.ranged = Array.from(document.querySelectorAll('#ranged-container .dynamic-item-row')).map(el => {
            const mode = el.querySelector('.atk-mode') ? el.querySelector('.atk-mode').value : 'calc';
            if (mode === 'raw') {
                const item = { mode: 'raw', rawText: el.querySelector('.atk-raw') ? el.querySelector('.atk-raw').value : '' };
                if (el.dataset.join === 'or') item.join = 'or';
                return item;
            }
            return {
                mode: 'calc',
                count: el.querySelector('.atk-count') ? el.querySelector('.atk-count').value : '',
                type: el.querySelector('.atk-type') ? el.querySelector('.atk-type').value : '',
                sec: el.querySelector('.atk-sec') ? el.querySelector('.atk-sec').checked : false,
                dice: el.querySelector('.atk-dice') ? el.querySelector('.atk-dice').value : '',
                mult: el.querySelector('.atk-str-mult') ? el.querySelector('.atk-str-mult').value : '0',
                extra: el.querySelector('.atk-extra') ? el.querySelector('.atk-extra').value : ''
            };
        });
        const specialAbilitiesList = Array.from(document.querySelectorAll('.sa-item')).map(el => ({
            name: el.querySelector('.sa-name').value,
            desc: el.querySelector('.sa-desc').innerHTML
        }));
        state.dynamic.abilities = specialAbilitiesList;
        state.dynamic.special_abilities = specialAbilitiesList;
        state.dynamic.magic_items = (window.CharacterState && Array.isArray(window.CharacterState.inventory.magicItems))
            ? window.CharacterState.inventory.magicItems
            : [];
        state.dynamic.spells = (window.CharacterState && Array.isArray(window.CharacterState.spells))
            ? window.CharacterState.spells
            : [];
        return JSON.stringify(state);
    }

    function cleanStatblockSpellsText(raw) {
        if (!raw || typeof raw !== 'string' || !raw.trim()) return '';

        let text = raw.replace(/(\d+)[\u2014\ufffd—–\-](st|nd|rd|th)/gi, '$1$2');
        text = text.replace(/\ufffd/g, '—').replace(/\r\n/g, '\n').replace(/\r/g, '\n');

        let copyrightIdx = text.indexOf('Section 15: Copyright Notice');
        if (copyrightIdx !== -1) text = text.substring(0, copyrightIdx);
        let copyrightIdx2 = text.indexOf('spell-like abilities .');
        if (copyrightIdx2 !== -1) text = text.substring(0, copyrightIdx2);

        let rawLines = text.split('\n').map(l => l.trim()).filter(Boolean);

        const NO_COMMA_WORDS = new Set(['maximized', 'quickened', 'empowered', 'extended', 'silent', 'still', 'heightened', 'enlarged', 'widened', 'grave', 'touch', 'ranged', 'bloodline', 'domains', 'prohibited', 'schools', 'domain', 'spell']);

        let resultLines = [];
        let currLine = '';
        let currType = null;

        const reHeader = /(?:Spell-Like Abilities|Spell-like Abilities|Spell-Like Ability|Spells Prepared|Spells Known|Spell-Like)/i;
        const reFreq = /^(?:\d+\/(?:day|week|month|year)|at\s*will|constant|\d+(?:st|nd|rd|th)?\s*\([^)]*\)|\d+(?:st|nd|rd|th)?$|\d+\s*\(at\s*will\))/i;
        const reFooter = /^(?:Bloodline|Domains|Prohibited Schools|Opposition Schools|\*|\D+power$)/i;

        for (let token of rawLines) {
            if ([',', '—', '-', '–', ':'].includes(token)) {
                if (currLine) {
                    if (['—', '-', '–'].includes(token) && !currLine.endsWith('—')) currLine += '—';
                    else if (token === ',' && !currLine.endsWith(',')) currLine += ',';
                }
                continue;
            }

            if (currType === 'header' || (currLine && (currLine.includes('(CL') || currLine.startsWith('CL')) && !currLine.endsWith(')'))) {
                if (token.startsWith('concentration') || /^\+?\d+\)?$/.test(token) || token.startsWith('(') || token.endsWith(';')) {
                    currLine += ' ' + token;
                    continue;
                }
            }

            if (reHeader.test(token) || /^\(?CL\s+/i.test(token)) {
                if (currLine) {
                    if ((currLine.split('(').length - 1) > (currLine.split(')').length - 1)) currLine += ')';
                    resultLines.push(currLine);
                }
                currLine = token;
                currType = 'header';
                continue;
            }

            if (reFreq.test(token)) {
                if (currLine) {
                    if ((currLine.split('(').length - 1) > (currLine.split(')').length - 1)) currLine += ')';
                    resultLines.push(currLine);
                }
                currLine = token;
                currType = 'freq';
                continue;
            }

            if (reFooter.test(token)) {
                if (currLine) {
                    if ((currLine.split('(').length - 1) > (currLine.split(')').length - 1)) currLine += ')';
                    resultLines.push(currLine);
                }
                currLine = token;
                currType = 'footer';
                continue;
            }

            if (currLine) {
                let words = currLine.split(/\s+/);
                let lastWord = (words[words.length - 1] || '').toLowerCase().replace(/[(),]/g, '');
                if (currLine.endsWith('—') || currLine.endsWith('-')) {
                    currLine += token;
                } else if (token.startsWith('—') || token.startsWith('-')) {
                    currLine += '—' + token.replace(/^[—\s\-]+/, '');
                } else if (currLine.endsWith(',') || currLine.endsWith('(')) {
                    currLine += ' ' + token;
                } else if (token.startsWith(',') || token.startsWith('(')) {
                    currLine += (token.startsWith(',') ? '' : ' ') + token;
                } else {
                    if (currType === 'freq' && !currLine.includes('—')) {
                        currLine += '—' + token;
                    } else if (NO_COMMA_WORDS.has(lastWord) || currType === 'footer' || currType === 'header') {
                        currLine += ' ' + token;
                    } else {
                        currLine += ', ' + token;
                    }
                }
            } else {
                currLine = token;
            }
        }

        if (currLine) {
            if ((currLine.split('(').length - 1) > (currLine.split(')').length - 1)) currLine += ')';
            resultLines.push(currLine);
        }

        let cleaned = [];
        for (let line of resultLines) {
            let l = line.replace(/\s+/g, ' ').trim();
            l = l.replace(/\s*,\s*/g, ', ');
            l = l.replace(/—\s*/g, '—');
            l = l.replace(/—\s*,/g, '—');
            l = l.replace(/\(\s+/g, '(');
            l = l.replace(/\s+\)/g, ')');

            let mDash = l.match(/^((?:\d+\/(?:day|week|month|year)|at\s*will|constant|\d+(?:st|nd|rd|th)\s*\([^)]*\)|\d+(?:st|nd|rd|th)|\d+\s*\(at\s*will\)))\s*—?\s*(.*)$/i);
            if (mDash) {
                let freqPart = mDash[1].trim();
                let restPart = mDash[2].trim();
                if (restPart) l = `${freqPart}—${restPart}`;
                else l = freqPart;
            }
            cleaned.push(l);
        }
        return cleaned.join('\n');
    }

    function consolidateSlaItems(rawItems) {
        if (!Array.isArray(rawItems) || rawItems.length === 0) return [];

        let rawTextParts = [];
        rawItems.forEach(item => {
            let f = typeof item === 'string' ? item : (item.freq || '');
            let s = typeof item === 'object' && item !== null ? (item.spells || '') : '';
            if (typeof s !== 'string') {
                if (Array.isArray(s)) s = s.map(x => typeof x === 'object' ? (x.name || x.spell || Object.values(x).join(' ')) : String(x)).join(', ');
                else s = String(s || '');
            }
            if (f && s) rawTextParts.push(`${f}—${s}`);
            else if (f) rawTextParts.push(f);
            else if (s) rawTextParts.push(s);
        });

        let rawText = rawTextParts.join('\n');
        if (!rawText.trim()) return [];

        let cleanedText = cleanStatblockSpellsText(rawText);

        let consolidated = [];
        cleanedText.split('\n').forEach(line => {
            line = line.trim();
            if (!line) return;

            let dashIdx = line.indexOf('—');
            if (dashIdx !== -1) {
                let freq = line.substring(0, dashIdx).trim();
                let spells = line.substring(dashIdx + 1).trim();
                consolidated.push({ freq: freq, spells: spells });
            } else {
                consolidated.push({ freq: '', spells: line });
            }
        });

        return consolidated;
    }

    function deserializeState(jsonStr) {
        try {
            let state = typeof jsonStr === 'string' ? JSON.parse(jsonStr) : jsonStr;
            if (!state) return;
            if (Array.isArray(state) && state.length > 0) {
                state = state[0];
            } else if (state && state.data && Array.isArray(state.data) && state.data.length > 0) {
                state = state.data[0];
            }
            if (state && state.OriginalState && typeof state.OriginalState === 'object') {
                const innerIndex = state._global_index;
                const innerId = state.id || state.Id;
                state = state.OriginalState;
                if (innerIndex !== undefined && state._global_index === undefined) state._global_index = innerIndex;
                if (innerId && !state.id) state.id = innerId;
            }
            if (!state) return;

            // If raw monster format or state.basic is not an editor form state, convert using buildEditorStateFromMonster
            const isRealFormState = state.basic && typeof state.basic === 'object' && ('in-name' in state.basic || 'in-cr' in state.basic);
            if (!isRealFormState && (state.Name || state.name || state.CR || state.cr || state.HP || state.hp || state.Str || state.str || (state.basic && (state.basic.Name || state.basic.name)))) {
                if (typeof window.buildEditorStateFromMonster === 'function') {
                    const rawData = (!isRealFormState && state.basic && (state.basic.Name || state.basic.name)) ? state.basic : state;
                    const converted = window.buildEditorStateFromMonster(rawData);
                    if (state._global_index !== undefined) converted._global_index = state._global_index;
                    if (state.id || state.Id) converted.id = state.id || state.Id;
                    state = converted;
                }
            }
            if (!state) return;

            if (state._global_index !== undefined) {
                currentEditingIndex = state._global_index;
            }
            if (state.id || state.Id || state._id) {
                currentEditingMonsterId = state.id || state.Id || state._id;
            }

            // 1. Basic Fields
            if (state.basic) {
                // If armor or shield is specified, sanitize in-gear so it's not duplicated
                if (state.basic['in-armor-name'] && state.basic['in-gear']) {
                    const armStr = state.basic['in-armor-name'].toLowerCase().trim();
                    const gearParts = state.basic['in-gear'].split(/[,;]\s*/).map(s => s.trim()).filter(Boolean);
                    state.basic['in-gear'] = gearParts.filter(p => {
                        const pLow = p.toLowerCase();
                        return pLow !== armStr && !pLow.includes(armStr) && !armStr.includes(pLow);
                    }).join(', ');
                }
                if (state.basic['in-shield-name'] && state.basic['in-gear']) {
                    const shStr = state.basic['in-shield-name'].toLowerCase().trim();
                    const gearParts = state.basic['in-gear'].split(/[,;]\s*/).map(s => s.trim()).filter(Boolean);
                    state.basic['in-gear'] = gearParts.filter(p => {
                        const pLow = p.toLowerCase();
                        return pLow !== shStr && !pLow.includes(shStr) && !shStr.includes(pLow);
                    }).join(', ');
                }

                // The BAB the printed attack lines were written for: the stat baseline's (BAB changes
                // made before saving stay applied after a reload), else the loaded BAB.
                var printedBab = (state.basic['in-bab'] || 0);
                try {
                    const sb = state.basic['in-stats-baseline'] ? JSON.parse(state.basic['in-stats-baseline']) : null;
                    if (sb && sb.bab !== undefined && sb.bab !== null && !isNaN(parseInt(sb.bab, 10))) printedBab = parseInt(sb.bab, 10);
                } catch (e) { /* malformed baseline: keep the loaded BAB */ }
                // Older saves have no feat baseline / combat options: never keep the previous monster's values
                ['in-feats-baseline', 'in-stats-baseline', 'in-combat-options', 'in-special-attacks-live', 'in-mr'].forEach(id => {
                    const el = document.getElementById(id);
                    if (el && !(id in state.basic)) el.value = '';
                });
                for (let id in state.basic) {
                    const el = document.getElementById(id) || document.querySelector(`input[name="${id}"][value="${state.basic[id]}"]`);
                    if (el && el.type === 'number') {
                        // Number inputs reject signed text such as "+7" (it would be read as 0):
                        // keep the leading integer of older saves / imports ("+7", "+6/+1").
                        const num = String(state.basic[id] == null ? '' : state.basic[id]).trim().match(/^([+-]?\d+)/);
                        if (num) state.basic[id] = String(parseInt(num[1], 10));
                    }
                    if (el) {
                        if (el.type === 'radio') {
                            el.checked = true;
                        } else {
                            el.value = state.basic[id];
                        }
                    }
                }

                const isNpcMonster = (state.basic && state.basic.stat_type === 'npc') ||
                    state.CharacterFlag === "1" || state.CharacterFlag === 1 ||
                    (state.basic && (state.basic.Class1 || state.basic['in-type-full']));
                const targetRadioId = isNpcMonster ? 'type-npc' : 'type-monster';
                const targetRadio = document.getElementById(targetRadioId);
                if (targetRadio) targetRadio.checked = true;

                const inCmb = document.getElementById('in-cmb');
                if (inCmb && state.basic['in-cmb'] !== undefined) {
                    inCmb.dataset.custom = 'true';
                }
                const inCmd = document.getElementById('in-cmd');
                if (inCmd && state.basic['in-cmd'] !== undefined) {
                    inCmd.dataset.custom = 'true';
                }
            }

            // 2. HTML Fields
            if (state.html) {
                for (let id in state.html) {
                    const el = document.getElementById(id);
                    if (el) el.innerHTML = state.html[id];
                }
            }

            // 3. Clear dynamic containers safely
            ['subtypes-container', 'senses-container', 'skills-container', 'slas-container', 'melee-container', 'ranged-container', 'special-abilities-container', 'spells-container'].forEach(cid => {
                const el = document.getElementById(cid);
                if (el) el.innerHTML = '';
            });

            // 4. Restore Dynamic Items
            state.dynamic = state.dynamic || {};

            // Subtypes
            if (state.dynamic.subtypes && Array.isArray(state.dynamic.subtypes)) {
                const btnSubtype = document.getElementById('btn-add-subtype');
                state.dynamic.subtypes.forEach(val => {
                    if (btnSubtype) btnSubtype.click();
                    const selects = document.querySelectorAll('.subtype-select');
                    if (selects.length > 0) {
                        const select = selects[selects.length - 1];
                        // Racial subtypes (elf, dwarf, reptilian...) are not in the short default list.
                        if (val && ![...select.options].some(opt => opt.value === val)) {
                            select.add(new Option(val, val));
                        }
                        select.value = val;
                    }
                });
            }

            // Senses
            if (state.dynamic.senses && Array.isArray(state.dynamic.senses)) {
                const btnSense = document.getElementById('btn-add-sense');
                state.dynamic.senses.forEach(val => {
                    if (btnSense) btnSense.click();
                    const items = document.querySelectorAll('.sense-item');
                    if (items.length > 0) {
                        const last = items[items.length - 1];
                        if (last) {
                            const nameIn = last.querySelector('.sense-name');
                            const distIn = last.querySelector('.sense-dist');
                            if (nameIn) nameIn.value = val.name || '';
                            if (distIn) distIn.value = val.dist || '';
                        }
                    }
                });
            }

            // Skills
            if (state.dynamic.skills && Array.isArray(state.dynamic.skills)) {
                const btnSkill = document.getElementById('btn-add-skill');
                if (btnSkill) {
                    state.dynamic.skills.forEach(val => {
                        btnSkill.click();
                        const items = document.querySelectorAll('.skill-item');
                        if (items.length > 0) {
                            const last = items[items.length - 1];
                            if (last) {
                                const nameIn = last.querySelector('.skill-name');
                                const modIn = last.querySelector('.skill-mod');
                                if (nameIn) nameIn.value = val.name || '';
                                if (modIn) modIn.value = val.mod !== undefined ? val.mod : 0;
                            }
                        }
                    });
                }
                const inSkills = document.getElementById('in-skills');
                if (inSkills && (!state.basic || !state.basic['in-skills']) && state.dynamic.skills.length > 0) {
                    inSkills.value = state.dynamic.skills.map(s => `${s.name} ${s.mod >= 0 ? '+' : ''}${s.mod}`).join(', ');
                }
            }

            // Spell-Like Abilities (SLAs)
            if (state.dynamic.slas && Array.isArray(state.dynamic.slas)) {
                const btnSla = document.getElementById('btn-add-sla');
                if (btnSla) {
                    const consolidated = consolidateSlaItems(state.dynamic.slas);
                    consolidated.forEach(val => {
                        btnSla.click();
                        const items = document.querySelectorAll('.sla-item');
                        if (items.length > 0) {
                            const last = items[items.length - 1];
                            if (last) {
                                let freqStr = typeof val === 'string' ? val : (val.freq || '');
                                let spellsStr = typeof val === 'object' && val !== null ? val.spells : '';

                                if (typeof spellsStr !== 'string') {
                                    if (Array.isArray(spellsStr)) {
                                        spellsStr = spellsStr.map(s => (typeof s === 'object' && s !== null ? (s.name || s.spell || s.rawText || Object.values(s).join(' ')) : String(s))).filter(Boolean).join(', ');
                                    } else if (spellsStr && typeof spellsStr === 'object') {
                                        spellsStr = spellsStr.name || spellsStr.spell || Object.values(spellsStr).join(' ');
                                    } else {
                                        spellsStr = '';
                                    }
                                }

                                if (!spellsStr && freqStr) {
                                    const dashMatch = freqStr.match(/[\—\–\-\ufffd\:]/);
                                    if (dashMatch) {
                                        freqStr = freqStr.substring(0, dashMatch.index).trim();
                                        spellsStr = freqStr.substring(dashMatch.index + 1).trim();
                                    }
                                }

                                freqStr = freqStr.replace(/\ufffd/g, '').replace(/\[object Object\]/g, '').trim();
                                spellsStr = spellsStr.replace(/\ufffd/g, '').replace(/\[object Object\]/g, '').replace(/^,\s*|,\s*$/g, '').trim();

                                const freqIn = last.querySelector('.sla-freq');
                                const spellsIn = last.querySelector('.sla-spells');
                                if (freqIn) freqIn.value = freqStr;
                                if (spellsIn) spellsIn.value = spellsStr;
                            }
                        }
                    });
                }
            }

            // Melee Attacks
            let meleeItems = (state.dynamic && Array.isArray(state.dynamic.melee) && state.dynamic.melee.length > 0)
                ? state.dynamic.melee
                : (state.basic && state.basic['in-melee'] ? [state.basic['in-melee']] : (state.Melee ? [state.Melee] : []));

            if (meleeItems && meleeItems.length > 0) {
                meleeItems.forEach(val => {
                    let mode = 'raw';
                    let rawText = '';
                    if (typeof val === 'string') {
                        mode = 'raw';
                        rawText = val;
                    } else if (typeof val === 'object' && val !== null) {
                        if (val.mode === 'calc') {
                            mode = 'calc';
                        } else {
                            mode = 'raw';
                            rawText = val.rawText || val.rawStr || val.raw || (val.dmg !== undefined ? (val.type ? `${val.type} (${val.dmg})` : val.dmg) : (val.name ? `${val.name} ${val.bonus || ''} (${val.dmg || ''})`.trim() : ''));
                        }
                    }

                    const row = addAttackRow('melee-container', mode, buildMeleeRowHtml);
                    if (!row) return;
                    if (val && val.join === 'or') row.dataset.join = 'or';
                    if (mode === 'raw') {
                        const ta = row.querySelector('.atk-raw');
                        if (ta) {
                            ta.value = rawText.trim();
                            ta.setAttribute('data-base-bab', printedBab);
                            setTimeout(() => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; }, 0);
                        }
                    } else {
                        if (row.querySelector('.atk-count')) row.querySelector('.atk-count').value = val.count || '';
                        if (row.querySelector('.atk-type')) row.querySelector('.atk-type').value = val.type || '';
                        if (row.querySelector('.atk-sec')) row.querySelector('.atk-sec').checked = val.sec || false;
                        if (row.querySelector('.atk-dice')) row.querySelector('.atk-dice').value = val.dice || '';
                        if (row.querySelector('.atk-str-mult')) row.querySelector('.atk-str-mult').value = val.mult || '1';
                        if (row.querySelector('.atk-extra')) row.querySelector('.atk-extra').value = val.extra || '';
                    }
                });
            }

            // Ranged Attacks
            let rangedItems = (state.dynamic && Array.isArray(state.dynamic.ranged) && state.dynamic.ranged.length > 0)
                ? state.dynamic.ranged
                : (state.basic && state.basic['in-ranged'] ? [state.basic['in-ranged']] : (state.Ranged ? [state.Ranged] : []));

            if (rangedItems && rangedItems.length > 0) {
                rangedItems.forEach(val => {
                    let mode = 'raw';
                    let rawText = '';
                    if (typeof val === 'string') {
                        mode = 'raw';
                        rawText = val;
                    } else if (typeof val === 'object' && val !== null) {
                        if (val.mode === 'calc') {
                            mode = 'calc';
                        } else {
                            mode = 'raw';
                            rawText = val.rawText || val.rawStr || val.raw || (val.dmg !== undefined ? (val.type ? `${val.type} (${val.dmg})` : val.dmg) : (val.name ? `${val.name} ${val.bonus || ''} (${val.dmg || ''})`.trim() : ''));
                        }
                    }

                    const row = addAttackRow('ranged-container', mode, buildRangedRowHtml);
                    if (!row) return;
                    if (val && val.join === 'or') row.dataset.join = 'or';
                    if (mode === 'raw') {
                        const ta = row.querySelector('.atk-raw');
                        if (ta) {
                            ta.value = rawText.trim();
                            ta.setAttribute('data-base-bab', printedBab);
                            setTimeout(() => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; }, 0);
                        }
                    } else {
                        if (row.querySelector('.atk-count')) row.querySelector('.atk-count').value = val.count || '';
                        if (row.querySelector('.atk-type')) row.querySelector('.atk-type').value = val.type || '';
                        if (row.querySelector('.atk-sec')) row.querySelector('.atk-sec').checked = val.sec || false;
                        if (row.querySelector('.atk-dice')) row.querySelector('.atk-dice').value = val.dice || '';
                        if (row.querySelector('.atk-str-mult')) row.querySelector('.atk-str-mult').value = val.mult || '0';
                        if (row.querySelector('.atk-extra')) row.querySelector('.atk-extra').value = val.extra || '';
                    }
                });
            }

            // Special Abilities (Supports dynamic.special_abilities, dynamic.abilities, and top-level arrays)
            const rawSaList = (state.dynamic && Array.isArray(state.dynamic.special_abilities))
                ? state.dynamic.special_abilities
                : ((state.dynamic && Array.isArray(state.dynamic.abilities))
                    ? state.dynamic.abilities
                    : (Array.isArray(state.special_abilities)
                        ? state.special_abilities
                        : (Array.isArray(state.SpecialAbilities) ? state.SpecialAbilities : [])));

            if (rawSaList && rawSaList.length > 0) {
                const btnAbility = document.getElementById('btn-add-ability');
                if (btnAbility) {
                    rawSaList.forEach(val => {
                        if (!val) return;
                        btnAbility.click();
                        const items = document.querySelectorAll('.sa-item');
                        if (items.length > 0) {
                            const last = items[items.length - 1];
                            if (last) {
                                const nameIn = last.querySelector('.sa-name');
                                const descIn = last.querySelector('.sa-desc');
                                if (nameIn) nameIn.value = val.name || val.title || '';
                                if (descIn) descIn.innerHTML = val.desc || val.description || val.text || '';
                            }
                        }
                    });
                }
            }

            // Magic Items (Supports dynamic.magic_items and top-level magic_items)
            const rawMagicItems = (state.dynamic && Array.isArray(state.dynamic.magic_items))
                ? state.dynamic.magic_items
                : (Array.isArray(state.magic_items) ? state.magic_items : []);

            if (rawMagicItems && rawMagicItems.length > 0 && window.CharacterState) {
                window.CharacterState.inventory.magicItems = rawMagicItems;
                if (typeof window.renderEquippedMagicItems === 'function') {
                    window.renderEquippedMagicItems();
                }
            }

            // Spells Database Deserialization (Universal Normalizer)
            const spellsDataRaw = (state.basic && state.basic['in-spells-data']) || state.dynamic.spells || (state.basic && state.basic['in-spells']);
            window.activeSpells = {};
            if (spellsDataRaw) {
                try {
                    let parsed = typeof spellsDataRaw === 'string' ? JSON.parse(spellsDataRaw) : spellsDataRaw;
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
                        window.activeSpells = normalized;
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
                        window.activeSpells = normalized;
                    }
                } catch(e) {
                    console.warn('Error parsing spells data:', e);
                }
            }

            const inSpellsData = document.getElementById('in-spells-data');
            if (inSpellsData) inSpellsData.value = JSON.stringify(window.activeSpells);
            const inSpells = document.getElementById('in-spells');
            if (inSpells) inSpells.value = JSON.stringify(window.activeSpells);

            const spellsContainer = document.getElementById('spells-container') || document.getElementById('spell-levels-container');
            if (spellsContainer) {
                spellsContainer.innerHTML = '';
                Object.keys(window.activeSpells).map(Number).sort((a, b) => b - a).forEach(lvl => {
                    if (typeof buildSpellLevelUI === 'function') {
                        buildSpellLevelUI(lvl, window.activeSpells[lvl]);
                    }
                });
            }
            if (typeof renderSpellsPreview === 'function') {
                renderSpellsPreview();
            }

            // 5. Monster vs NPC View Toggle
            handleToggle();

            // 6. Armor / Shield AC metadata
            const armorEl = document.getElementById('in-armor-name');
            if (armorEl) {
                armorEl.dataset.prevValue = armorEl.value || '';
                if (armorEl.value) {
                    const parsed = (typeof parseArmorInfo === 'function') ? parseArmorInfo(armorEl.value, 'Armor') : null;
                    if (parsed) {
                        document.getElementById('in-ac-armor')?.setAttribute('data-max-dex', parsed.maxDex);
                        document.getElementById('in-ac-armor')?.setAttribute('data-acp', parsed.acp);
                    } else if (window.allArmorsDB) {
                        const item = window.allArmorsDB.find(a => a.name.toLowerCase() === armorEl.value.toLowerCase());
                        if (item) {
                            document.getElementById('in-ac-armor')?.setAttribute('data-max-dex', item.max_dex);
                            document.getElementById('in-ac-armor')?.setAttribute('data-acp', item.acp);
                        }
                    }
                }
            }
            const shieldEl = document.getElementById('in-shield-name');
            if (shieldEl) {
                shieldEl.dataset.prevValue = shieldEl.value || '';
                if (shieldEl.value) {
                    const parsed = (typeof parseArmorInfo === 'function') ? parseArmorInfo(shieldEl.value, 'Shield') : null;
                    if (parsed) {
                        document.getElementById('in-ac-shield')?.setAttribute('data-acp', parsed.acp);
                    } else if (window.allArmorsDB) {
                        const item = window.allArmorsDB.find(a => a.name.toLowerCase() === shieldEl.value.toLowerCase());
                        if (item) {
                            document.getElementById('in-ac-shield')?.setAttribute('data-acp', item.acp);
                        }
                    }
                }
            }

            // 7. Render Sections
            if (typeof renderSlas === 'function') renderSlas();
            if (typeof renderAttacks === 'function') {
                renderAttacks();
                setTimeout(() => { renderAttacks(); updatePreview(); }, 0);
            }

            // Sync Interactive Feats Tag Array
            const syncArray = (arrName, inputId) => {
                const el = document.getElementById(inputId);
                if (el && el.value) {
                    let val = el.value.trim();
                    if (val.startsWith('[') && val.endsWith(']')) {
                        try {
                            const parsed = JSON.parse(val);
                            if (Array.isArray(parsed)) {
                                window[arrName] = parsed.map(item => (typeof item === 'object' && item !== null ? (item.name || '') : String(item || ''))).map(s => s.trim()).filter(Boolean);
                                return;
                            }
                        } catch (e) { }
                    }
                    window[arrName] = val.split(',').map(s => s.trim().replace(/^["'\[\]]+|["'\[\]]+$/g, '')).filter(Boolean);
                } else {
                    window[arrName] = [];
                }
            };
            syncArray('activeFeats', 'in-feats');
            if (typeof window.renderFeatTags === 'function') window.renderFeatTags();

            if (typeof renderAbilities === 'function') renderAbilities();
            if (typeof renderSpellsPreview === 'function') renderSpellsPreview();
            if (typeof updateStatBadges === 'function') updateStatBadges();
            if (typeof updateGearDisplay === 'function') updateGearDisplay();

            // 8. Capture Original Loaded Name & Update Button Labels
            originalLoadedName = (document.getElementById('in-name')?.value || '').trim();
            updateSaveButtonLabels();

            // 9. Trigger Full Paper Update
            if (templateSelect) templateSelect.value = quickBuildTemplate;
            updateQuickTemplateControls();
            updatePreview();
        } catch (e) {
            console.error("Error loading state", e);
        }
    }
    window.deserializeState = deserializeState;
    window.updatePreview = updatePreview;
    window.handleToggle = handleToggle;
    window.serializeState = serializeState;

    let autoSaveTimeout = null;
    function autoSave() {
        clearTimeout(autoSaveTimeout);
        autoSaveTimeout = setTimeout(() => {
            try {
                const dataStr = serializeState();
                localStorage.setItem('pf_monster_creator_current_draft', dataStr);
            } catch (e) { }
        }, 400);
    }

    let editorHasUserChanges = false;

    // Reset sheet to clean default state with default theme
    function resetToBlankSheet() {
        editorHasUserChanges = false;
        quickBuildTemplate = '';
        currentEditingIndex = null;
        currentEditingMonsterId = null;
        originalLoadedName = '';
        updateSaveButtonLabels();

        // Reset Basic Inputs to Clean Default
        const defaultValues = {
            'in-name': '',
            'in-cr': '1',
            'in-mr': '',
            'in-xp': '400',
            'in-template-select': '',
            'in-template-applied': '',
            'in-visibility': 'public',
            'in-alignment': 'N',
            'in-size': 'Medium',
            'in-type': 'Humanoid',
            'in-type-full': '',
            'in-init-extra': '0',
            'in-aura': '',
            'in-str': '10',
            'in-dex': '10',
            'in-con': '10',
            'in-int': '10',
            'in-wis': '10',
            'in-cha': '10',
            'in-armor-name': '',
            'in-ac-armor': '0',
            'in-shield-name': '',
            'in-ac-shield': '0',
            'in-ac-natural': '0',
            'in-ac-deflection': '0',
            'in-ac-dodge': '0',
            'in-hd-amount': '1',
            'in-hd-dice': '',
            'in-hd-size': '8',
            'in-hp-extra': '0',
            'in-fort': '+0',
            'in-ref': '+0',
            'in-will': '+0',
            'in-def-abilities': '',
            'in-dr': '',
            'in-immune': '',
            'in-resist': '',
            'in-weaknesses': '',
            'in-sr': '',
            'in-speed': '30 ft.',
            'in-space': '5 ft.',
            'in-reach': '5 ft.',
            'in-special-attacks': '',
            'in-sla-cl': '',
            'in-bab': '1',
            'in-cmb': '+0',
            'in-cmb-extra': '0',
            'in-cmd': '10',
            'in-cmd-extra': '0',
            'in-feats': '',
            'in-feats-baseline': '',
            'in-combat-options': '',
            'in-special-attacks-live': '',
            'in-stats-baseline': '',
            'in-skills': '',
            'in-languages': '',
            'in-sq': '',
            'in-gear': '',
            'in-spell-class': '',
            'in-spell-cl': '1',
            'in-spell-stat': 'int',
            'in-spell-conc': '',
            'in-spells-data': '',
            'in-spells': '',
            'in-environment': '',
            'in-organization': '',
            'in-treasure': '',
            'in-hp-mods': '',
            'in-save-mods': '',
            'in-racial-mods': '',
            'in-spells-notes': '',
            'in-tactics': '',
            'in-description': '',
            'in-ecology': ''
        };

        for (let id in defaultValues) {
            const el = document.getElementById(id);
            if (el) {
                el.value = defaultValues[id];
            }
        }

        // Clear custom CMB/CMD flags
        const inCmb = document.getElementById('in-cmb');
        if (inCmb) delete inCmb.dataset.custom;
        const inCmd = document.getElementById('in-cmd');
        if (inCmd) delete inCmd.dataset.custom;

        // Stat type segmented toggle: reset to monster
        const typeMonsterRadio = document.getElementById('type-monster');
        if (typeMonsterRadio) typeMonsterRadio.checked = true;
        const btnMonster = document.getElementById('btn-type-monster');
        const btnNpc = document.getElementById('btn-type-npc');
        if (btnMonster) btnMonster.classList.add('active');
        if (btnNpc) btnNpc.classList.remove('active');
        const monsterInputs = document.getElementById('monster-inputs');
        const npcInputs = document.getElementById('npc-inputs');
        if (monsterInputs) monsterInputs.style.display = 'block';
        if (npcInputs) npcInputs.style.display = 'none';

        // Clear dynamic containers
        ['subtypes-container', 'senses-container', 'skills-container', 'slas-container', 'melee-container', 'ranged-container', 'special-abilities-container', 'spells-container', 'spell-levels-container', 'selected-feats-container'].forEach(cid => {
            const el = document.getElementById(cid);
            if (el) el.innerHTML = '';
        });

        // Reset CharacterState & Feats
        if (window.CharacterState) {
            window.CharacterState.spells = [];
            window.CharacterState.inventory = { weapons: [], armor: [], wondrous: [], magicItems: [] };
            window.CharacterState.activeFeats = [];
            window.CharacterState.activeBuffs = [];
        }
        window.activeFeats = [];
        window.activeAura = [];
        window.activeSQ = [];
        window.lastFeatsRaw = '';

        // Reset Author UI
        updateAuthorUI();

        // Clear LocalStorage Drafts
        localStorage.removeItem('pf_monster_creator_current_draft');
        localStorage.removeItem('pf_monster_creator_save');
        const quickCreatorStatus = document.getElementById('quick-creator-status');
        if (quickCreatorStatus) quickCreatorStatus.textContent = '';
        updateQuickTemplateControls();

        // Preserve and apply the user's saved/active theme
        const activeTheme = (localStorage.getItem('pf_creator_theme') && localStorage.getItem('pf_creator_theme') !== 'theme-default') ? localStorage.getItem('pf_creator_theme') : 'theme-parchment';
        const themeSelector = document.getElementById('theme-selector');
        const mobThemeSelect = document.getElementById('mobile-theme-selector');
        const paper = document.getElementById('statblock-paper');
        if (themeSelector) themeSelector.value = activeTheme;
        if (mobThemeSelect) mobThemeSelect.value = activeTheme;
        if (paper) paper.className = `statblock-paper ${activeTheme}`;
        document.body.classList.forEach(cls => {
            if (cls.startsWith('theme-')) document.body.classList.remove(cls);
        });
        document.body.classList.add(activeTheme);
        document.documentElement.className = activeTheme;
        localStorage.setItem('pf_creator_theme', activeTheme);
        document.cookie = `pf_creator_theme=${activeTheme}; path=/; max-age=31536000; SameSite=Lax`;

        handleToggle();
        updatePreview();
    }
    window.resetToBlankSheet = resetToBlankSheet;

    const quickCreatureForm = document.getElementById('quick-creature-form');
    const quickCreatorStatus = document.getElementById('quick-creator-status');
    const quickCrInput = document.getElementById('quick-cr');
    const quickXpInput = document.getElementById('quick-xp');
    const quickTypeInput = document.getElementById('quick-type');
    const quickHdSizeInput = document.getElementById('quick-hd-size');

    if (quickCrInput && quickXpInput) {
        quickCrInput.addEventListener('input', () => {
            const estimatedXp = crToXp[quickCrInput.value.trim()];
            if (estimatedXp) quickXpInput.value = estimatedXp;
        });
    }
    if (quickTypeInput && quickHdSizeInput) {
        quickTypeInput.addEventListener('change', () => {
            const hitDie = creatureTypes[quickTypeInput.value]?.hit_die;
            if (hitDie) quickHdSizeInput.value = String(hitDie);
        });
    }

    if (quickCreatureForm) {
        quickCreatureForm.addEventListener('submit', event => {
            event.preventDefault();
            if (!quickCreatureForm.reportValidity()) return;

            if (typeof window.resetToBlankSheet !== 'function' || typeof window.deserializeState !== 'function') {
                const message = 'Quick creature creation is unavailable. Refresh the page and try again.';
                console.error(message);
                if (quickCreatorStatus) quickCreatorStatus.textContent = message;
                return;
            }

            const name = document.getElementById('quick-name').value.trim();
            const challengeRating = document.getElementById('quick-cr').value.trim();
            const xp = document.getElementById('quick-xp').value.trim();
            const alignment = document.getElementById('quick-alignment').value.trim() || 'N';
            const size = document.getElementById('quick-size').value;
            const type = document.getElementById('quick-type').value;
            const hd = parseInt(document.getElementById('quick-hd').value, 10);
            const hdSize = document.getElementById('quick-hd-size').value;
            const subtypeValues = document.getElementById('quick-subtypes').value
                .split(',').map(value => value.trim()).filter(Boolean);
            const chosenTemplate = isSupportedTemplate(quickBuildTemplate) ? quickBuildTemplate : '';
            const hasExistingSheet = Boolean(
                editorHasUserChanges || document.getElementById('in-name')?.value.trim() ||
                currentEditingMonsterId || currentEditingIndex !== null
            );

            if (hasExistingSheet && !confirm('Creating this creature will replace the current editor sheet. Continue?')) {
                return;
            }

            const abilityScores = {
                str: document.getElementById('quick-str').value,
                dex: document.getElementById('quick-dex').value,
                con: document.getElementById('quick-con').value,
                int: document.getElementById('quick-int').value,
                wis: document.getElementById('quick-wis').value,
                cha: document.getElementById('quick-cha').value
            };
            const typeData = creatureTypes[type] || creatureTypes.Humanoid;
            const babMultiplier = typeData.bab === 'Fast' ? 1 : (typeData.bab === 'Slow' ? 0.5 : 0.75);
            const baseAttack = Math.floor(hd * babMultiplier);
            const modifier = score => Math.floor((parseInt(score, 10) - 10) / 2);
            const saveBonus = (save, score) => {
                const isGoodSave = typeData.good_saves.includes(save);
                const base = isGoodSave ? 2 + Math.floor(hd / 2) : Math.floor(hd / 3);
                const total = base + modifier(score);
                return `${total >= 0 ? '+' : ''}${total}`;
            };
            const sizeMeasures = {
                Fine: ['0 ft.', '0 ft.'], Diminutive: ['1 ft.', '0 ft.'], Tiny: ['2.5 ft.', '5 ft.'],
                Small: ['5 ft.', '5 ft.'], Medium: ['5 ft.', '5 ft.'], Large: ['10 ft.', '10 ft.'],
                Huge: ['15 ft.', '15 ft.'], Gargantuan: ['20 ft.', '20 ft.'], Colossal: ['30 ft.', '30 ft.']
            };
            const [space, reach] = sizeMeasures[size] || sizeMeasures.Medium;
            const meleeAttack = document.getElementById('quick-melee').value.trim();

            const creatureState = {
                basic: {
                    stat_type: 'monster',
                    'in-name': name,
                    'in-cr': challengeRating,
                    'in-xp': xp,
                    'in-visibility': 'public',
                    'in-alignment': alignment,
                    'in-size': size,
                    'in-type': type,
                    'in-template-select': chosenTemplate,
                    'in-template-applied': chosenTemplate,
                    'in-init-extra': '0',
                    'in-str': abilityScores.str,
                    'in-dex': abilityScores.dex,
                    'in-con': abilityScores.con,
                    'in-int': abilityScores.int,
                    'in-wis': abilityScores.wis,
                    'in-cha': abilityScores.cha,
                    'in-hd-amount': String(hd),
                    'in-hd-size': hdSize,
                    'in-hp-extra': '0',
                    'in-ac-natural': document.getElementById('quick-natural-armor').value,
                    'in-fort': saveBonus('Fortitude', abilityScores.con),
                    'in-ref': saveBonus('Reflex', abilityScores.dex),
                    'in-will': saveBonus('Will', abilityScores.wis),
                    'in-speed': document.getElementById('quick-speed').value.trim() || '30 ft.',
                    'in-space': space,
                    'in-reach': reach,
                    'in-bab': String(baseAttack),
                    'in-feats': '',
                    'in-feats-baseline': '',
                    'in-combat-options': '',
                    'in-special-attacks-live': '',
                    'in-stats-baseline': '',
                    'in-languages': '',
                    'in-environment': '',
                    'in-organization': ''
                },
                html: {},
                dynamic: {
                    subtypes: subtypeValues,
                    senses: [],
                    skills: [],
                    slas: [],
                    abilities: [],
                    melee: meleeAttack ? [{ mode: 'raw', rawText: meleeAttack }] : [],
                    ranged: [],
                    magic_items: [],
                    spells: []
                }
            };

            window.resetToBlankSheet();
            quickBuildTemplate = chosenTemplate;
            if (templateSelect) templateSelect.value = chosenTemplate;
            window.deserializeState(creatureState);

            if (quickCreatorStatus) {
                quickCreatorStatus.textContent = `${name} created from the average creature baseline.`;
            }
            const coreTab = document.querySelector('.tab-btn[data-tab="tab-core"]');
            if (coreTab) coreTab.click();
            const formContent = document.querySelector('.form-content');
            if (formContent) formContent.scrollTo({ top: 0, behavior: 'smooth' });

            const auth = window.PathMonsterDBAuth || window.PathGMAuth;
            if (auth && typeof auth.showToast === 'function') {
                auth.showToast(`${name} created. Continue editing its statblock.`, 'success');
            }
        });
    }

    // Attach autoSave draft to form inputs
    const editorFormContainer = document.getElementById('controls-panel') || document.querySelector('.controls-panel') || document.body;
    editorFormContainer.addEventListener('input', e => {
        if (e.target.closest('#tab-quick-creator')) return;
        editorHasUserChanges = true;
        autoSave();
    });
    editorFormContainer.addEventListener('change', e => {
        if (e.target.closest('#tab-quick-creator')) return;
        editorHasUserChanges = true;
        autoSave();
    });

    // Load on start (used for receiving monsters from Database page or restoring active draft)
    const urlParams = new URLSearchParams(window.location.search);
    const isExplicitNew = urlParams.get('new') === '1' || urlParams.get('new') === 'true' || localStorage.getItem('pf_monster_creator_new');
    if (isExplicitNew) {
        localStorage.removeItem('pf_monster_creator_new');
        try {
            window.history.replaceState({}, document.title, window.location.pathname);
        } catch (e) { }
        resetToBlankSheet();
    } else {
        const saved = localStorage.getItem('pf_monster_creator_save') || sessionStorage.getItem('pf_monster_creator_save');
        const activeDraft = localStorage.getItem('pf_monster_creator_current_draft');
        if (saved) {
            deserializeState(saved);
            editorHasUserChanges = true;
            localStorage.removeItem('pf_monster_creator_save');
            sessionStorage.removeItem('pf_monster_creator_save');
            localStorage.setItem('pf_monster_creator_current_draft', saved);
        } else if (activeDraft) {
            try {
                const draftObj = JSON.parse(activeDraft);
                // If previous draft was legacy sample Orchid Giant Mantis, discard and start clean
                if (draftObj && draftObj.basic && draftObj.basic['in-name'] === 'Orchid Giant Mantis') {
                    localStorage.removeItem('pf_monster_creator_current_draft');
                    resetToBlankSheet();
                } else {
                    deserializeState(activeDraft);
                    editorHasUserChanges = true;
                }
            } catch (e) {
                resetToBlankSheet();
            }
        } else {
            resetToBlankSheet();
        }
    }

    // New Sheet
    const btnNewSheet = document.getElementById('btn-new-sheet');
    if (btnNewSheet) {
        btnNewSheet.addEventListener('click', () => {
            if (confirm("Are you sure you want to clear all data and start a new sheet? Unsaved changes will be lost.")) {
                resetToBlankSheet();
            }
        });
    }

    // JSON Export (Active Single Creature Sheet JSON download)
    const btnSaveJson = document.getElementById('btn-save-json');
    const mobBtnSaveJson = document.getElementById('mob-btn-save-json');

    function executeSaveJson() {
        try {
            const stateStr = serializeState();
            const stateObj = JSON.parse(stateStr);
            const prettyJson = JSON.stringify(stateObj, null, 2);
            const blob = new Blob([prettyJson], { type: 'application/json;charset=utf-8' });
            const rawName = document.getElementById('in-name')?.value?.trim() || 'Monster';
            const safeName = rawName.replace(/[/\\?%*:|"<>]/g, '_') || 'Monster';

            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.style.display = 'none';
            a.href = url;
            a.download = `${safeName}.json`;
            document.body.appendChild(a);
            a.click();
            setTimeout(() => {
                if (a.parentNode) a.parentNode.removeChild(a);
                URL.revokeObjectURL(url);
            }, 2000);

            const auth = window.PathMonsterDBAuth || window.PathGMAuth;
            if (auth && typeof auth.showToast === 'function') {
                auth.showToast(`📥 Creature "${rawName}" exported as JSON!`, 'success');
            }
        } catch (err) {
            console.error('Error exporting JSON:', err);
            alert('JSON export error: ' + err.message);
        }
    }

    window.executeSaveJson = executeSaveJson;
    if (btnSaveJson) btnSaveJson.addEventListener('click', executeSaveJson);
    if (mobBtnSaveJson) mobBtnSaveJson.addEventListener('click', executeSaveJson);

    // JSON Import (Single Creature Sheet loader)
    const fileLoadBtn = document.getElementById('btn-load-json');
    const mobFileLoadBtn = document.getElementById('mob-btn-load-json');
    const fileLoadInput = document.getElementById('file-load-json');

    const triggerFileSelect = () => {
        if (fileLoadInput) {
            fileLoadInput.value = '';
            fileLoadInput.click();
        }
    };

    window.triggerFileSelect = triggerFileSelect;
    if (fileLoadBtn) fileLoadBtn.addEventListener('click', triggerFileSelect);
    if (mobFileLoadBtn) mobFileLoadBtn.addEventListener('click', triggerFileSelect);

    if (fileLoadInput) fileLoadInput.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (re) => {
            try {
                deserializeState(re.target.result);
                const auth = window.PathMonsterDBAuth || window.PathGMAuth;
                const loadedName = document.getElementById('in-name')?.value || 'Monster';
                if (auth && typeof auth.showToast === 'function') {
                    auth.showToast(`✅ Creature "${loadedName}" loaded into editor!`, 'success');
                }
            } catch (err) {
                console.error('Failed to import JSON file:', err);
                alert('Failed to load JSON file: ' + err.message);
            }
            fileLoadInput.value = '';
        };
        reader.readAsText(file);
    });

    // Drag & Drop JSON Import
    document.body.addEventListener('dragover', (e) => {
        e.preventDefault();
        document.body.style.opacity = '0.75';
    });
    document.body.addEventListener('dragleave', (e) => {
        e.preventDefault();
        document.body.style.opacity = '1';
    });
    document.body.addEventListener('drop', (e) => {
        e.preventDefault();
        document.body.style.opacity = '1';
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            const file = e.dataTransfer.files[0];
            if (file.name.endsWith('.json')) {
                const reader = new FileReader();
                reader.onload = (re) => {
                    try {
                        deserializeState(re.target.result);
                        const auth = window.PathMonsterDBAuth || window.PathGMAuth;
                        const loadedName = document.getElementById('in-name')?.value || 'Monster';
                        if (auth && typeof auth.showToast === 'function') {
                            auth.showToast(`✅ Creature "${loadedName}" loaded into editor!`, 'success');
                        }
                    } catch (err) {
                        console.error('Failed to import JSON file:', err);
                        alert('Failed to load JSON file: ' + err.message);
                    }
                };
                reader.readAsText(file);
            } else {
                alert("Please upload a valid JSON monster file.");
            }
        }
    });

    // Author & Visibility Sync
    function updateAuthorUI() {
        const auth = window.PathMonsterDBAuth || window.PathGMAuth;
        const user = (auth && typeof auth.getUser === 'function') ? auth.getUser() : null;
        const inAuthor = document.getElementById('in-author');
        if (inAuthor) {
            if (user) {
                inAuthor.value = user.username || user.name || 'User';
            } else {
                inAuthor.value = 'Not Logged In (Anonymous)';
            }
        }
    }
    window.addEventListener('pathgm:auth', updateAuthorUI);
    setTimeout(updateAuthorUI, 200);

    const inVisEl = document.getElementById('in-visibility');
    if (inVisEl) {
        inVisEl.addEventListener('change', () => {
            const auth = window.PathMonsterDBAuth || window.PathGMAuth;
            const isAuth = auth && typeof auth.isAuthenticated === 'function' && auth.isAuthenticated();
            if (inVisEl.value === 'private' && !isAuth) {
                if (auth && typeof auth.showToast === 'function') {
                    auth.showToast('🔒 Private monsters can only be saved to an authenticated account. Please log in first.', 'warning');
                }
                if (auth && typeof auth.openModal === 'function') {
                    auth.openModal('login');
                }
            }
        });
    }

    // Save to Database (monsters.json via API)
    function saveMonsterToDB(forceSaveAsNew = false) {
        const auth = window.PathMonsterDBAuth || window.PathGMAuth;
        const isAuth = auth && typeof auth.isAuthenticated === 'function' && auth.isAuthenticated();
        const inVis = document.getElementById('in-visibility');
        const visValue = inVis ? inVis.value : 'public';

        if (visValue === 'private' && !isAuth) {
            if (confirm('🔒 You must be signed in to save a Private monster. Would you like to sign in or create an account now?\n\n(Click Cancel to save as Public)')) {
                if (auth && typeof auth.openModal === 'function') {
                    auth.openModal('login');
                }
                return;
            } else {
                if (inVis) inVis.value = 'public';
            }
        }

        const monsterName = (document.getElementById('in-name')?.value || '').trim() || 'Unnamed Monster';
        let isSavingNew = forceSaveAsNew;

        // If user loaded an existing creature and modified its name, prompt whether to create new or overwrite
        if (!isSavingNew && currentEditingMonsterId && originalLoadedName && monsterName.toLowerCase() !== originalLoadedName.toLowerCase()) {
            const choice = confirm(`You changed the creature name from "${originalLoadedName}" to "${monsterName}".\n\n• Click [OK] to save "${monsterName}" as a BRAND NEW creature entry.\n• Click [Cancel] to rename and update the existing "${originalLoadedName}".`);
            if (choice) {
                isSavingNew = true;
            }
        }

        const dataStr = serializeState(isSavingNew);
        const stateObj = JSON.parse(dataStr);
        if (isSavingNew) {
            stateObj.save_as_new = true;
            delete stateObj.id;
            delete stateObj._global_index;
        }

        const headers = (auth && typeof auth.getAuthHeaders === 'function')
            ? auth.getAuthHeaders()
            : { 'Content-Type': 'application/json' };

        fetch('/api/save', {
            method: 'POST',
            headers: headers,
            body: JSON.stringify(stateObj)
        })
            .then(r => r.json())
            .then(res => {
                if (res.status === 'ok') {
                    if (res.global_index !== undefined) {
                        currentEditingIndex = res.global_index;
                    }
                    if (res.id) {
                        currentEditingMonsterId = res.id;
                    }
                    originalLoadedName = monsterName;
                    updateSaveButtonLabels();

                    const freshState = serializeState();
                    localStorage.setItem('pf_monster_creator_current_draft', freshState);

                    const user = (auth && auth.getUser()) || null;
                    const authorName = res.author || (user ? (user.username || user.name) : 'Anonymous');
                    const isPriv = (res.visibility === 'private' || visValue === 'private');
                    const visBadge = isPriv ? '🔒 Private' : '🌐 Public';
                    const customCountInfo = res.total_custom ? ` (Total Custom: ${res.total_custom})` : '';
                    const actionType = (isSavingNew || res.is_new) ? 'created as a NEW creature' : 'updated';
                    const msg = `✅ "${monsterName}" ${actionType} successfully!${customCountInfo}\n[${visBadge} | Creator: ${authorName}]`;

                    if (auth && typeof auth.showToast === 'function') {
                        auth.showToast(`✅ "${monsterName}" ${actionType}!${customCountInfo}`, 'success');
                    } else {
                        alert(msg);
                    }
                } else {
                    alert('Failed to save: ' + (res.message || res.error || 'Unknown error'));
                }
            })
            .catch(err => alert('Failed to save: ' + err.message));
    }
    window.saveMonsterToDB = saveMonsterToDB;

    const btnSaveDatabase = document.getElementById('btn-save-database');
    if (btnSaveDatabase) {
        btnSaveDatabase.addEventListener('click', () => saveMonsterToDB(false));
    }
    const btnSaveAsNew = document.getElementById('btn-save-as-new');
    if (btnSaveAsNew) {
        btnSaveAsNew.addEventListener('click', () => saveMonsterToDB(true));
    }

    const inNameInput = document.getElementById('in-name');
    if (inNameInput) {
        inNameInput.addEventListener('input', updateSaveButtonLabels);
    }

    // Auto-Calculate XP from CR & Validation
    const inCr = document.getElementById('in-cr');
    if (inCr) {
        inCr.addEventListener('input', (e) => {
            // Validation
            let val = parseFloat(inCr.value);
            if (val < 0) {
                inCr.value = '0';
            }

            const xp = crToXp[inCr.value.trim()];
            if (xp) {
                document.getElementById('in-xp').value = xp;
            } else {
                // If it's a fractional CR like 1/2, it might be in crToXp
                const floatVal = parseFloat(inCr.value);
                if (floatVal > 30) inCr.value = '30'; // soft cap
            }
            updatePreview();
        });
    }

    // -------------------------------------------------------------------
    // PNG / PDF & A4 STATBLOCK PAGINATION ENGINE
    // -------------------------------------------------------------------
    const btnExportPng = document.getElementById('btn-export-png');
    const btnExportPdf = document.getElementById('btn-export-pdf');
    const statblockPaper = document.getElementById('statblock-paper');

    // Theme Application (Controlled via Settings Modal & Persistence)
    const mobThemeSelect = document.getElementById('mobile-theme-selector');
    function applyStatblockTheme(theme) {
        if (!theme || theme === 'theme-default') theme = 'theme-parchment';
        if (statblockPaper) statblockPaper.className = `statblock-paper ${theme}`;
        document.querySelectorAll('.statblock-page').forEach(page => {
            page.className = `statblock-page ${theme}`;
        });
        document.body.classList.forEach(cls => {
            if (cls.startsWith('theme-')) document.body.classList.remove(cls);
        });
        document.body.classList.add(theme);
        document.documentElement.className = theme;
        const settingThemeSelect = document.getElementById('setting-panel-theme');
        if (settingThemeSelect && settingThemeSelect.value !== theme) settingThemeSelect.value = theme;
        if (mobThemeSelect && mobThemeSelect.value !== theme) mobThemeSelect.value = theme;
        localStorage.setItem('pf_creator_theme', theme);
        document.cookie = `pf_creator_theme=${theme}; path=/; max-age=31536000; SameSite=Lax`;
        if (typeof paginateStatblock === 'function') paginateStatblock();
    }
    window.applyStatblockTheme = applyStatblockTheme;

    let savedTheme = localStorage.getItem('pf_creator_theme') || 'theme-parchment';
    applyStatblockTheme(savedTheme);

    if (mobThemeSelect) {
        mobThemeSelect.addEventListener('change', (e) => {
            applyStatblockTheme(e.target.value);
        });
    }

    const getThemeBgColor = () => {
        return getComputedStyle(document.body).getPropertyValue('--sb-bg').trim() || '#fdf6e2';
    };

    // Unified Statblock Architecture
    function paginateStatblock() {
        // Natural single-page statblock layout
    }
    window.paginateStatblock = paginateStatblock;

    function getJsPdfConstructor() {
        if (window.jspdf && typeof window.jspdf.jsPDF === 'function') {
            return window.jspdf.jsPDF;
        }
        if (typeof window.jsPDF === 'function') {
            return window.jsPDF;
        }
        if (window.jspdf && typeof window.jspdf.default === 'function') {
            return window.jspdf.default;
        }
        return null;
    }

    async function ensureLibrariesLoaded() {
        if (typeof html2canvas !== 'function') {
            await new Promise((resolve) => {
                const s = document.createElement('script');
                s.src = '../js/vendor/html2canvas.min.js';
                s.onload = () => resolve(true);
                s.onerror = () => {
                    const cdn = document.createElement('script');
                    cdn.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';
                    cdn.onload = () => resolve(true);
                    cdn.onerror = () => resolve(false);
                    document.head.appendChild(cdn);
                };
                document.head.appendChild(s);
            });
        }
        if (!getJsPdfConstructor()) {
            await new Promise((resolve) => {
                const s = document.createElement('script');
                s.src = '../js/vendor/jspdf.umd.min.js';
                s.onload = () => resolve(true);
                s.onerror = () => {
                    const cdn = document.createElement('script');
                    cdn.src = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
                    cdn.onload = () => resolve(true);
                    cdn.onerror = () => resolve(false);
                    document.head.appendChild(cdn);
                };
                document.head.appendChild(s);
            });
        }
    }

    async function captureStatblockElement(paper) {
        await ensureLibrariesLoaded();
        const html2c = window.html2canvas || (typeof html2canvas === 'function' ? html2canvas : null);
        if (!html2c) {
            throw new Error('html2canvas library could not be loaded. Please refresh the page and try again.');
        }

        const origTransform = paper.style.transform;
        const previewPanel = document.getElementById('preview-panel');
        const origPanelDisplay = previewPanel ? previewPanel.style.display : '';

        try {
            paper.style.transform = 'none';
            if (previewPanel && window.getComputedStyle(previewPanel).display === 'none') {
                previewPanel.style.display = 'block';
            }

            const canvas = await html2c(paper, {
                scale: 2,
                useCORS: true,
                allowTaint: true,
                logging: false,
                backgroundColor: null,
                scrollX: 0,
                scrollY: 0
            });
            return canvas;
        } finally {
            paper.style.transform = origTransform;
            if (previewPanel) {
                previewPanel.style.display = origPanelDisplay;
            }
        }
    }

    function downloadBlob(blob, filename) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.style.display = 'none';
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
            if (a.parentNode) a.parentNode.removeChild(a);
            URL.revokeObjectURL(url);
        }, 3000);
    }

    let isExporting = false;

    async function executeExportPng() {
        if (isExporting) return;
        isExporting = true;

        const rawName = document.getElementById('in-name')?.value?.trim() || 'Monster';
        const safeName = rawName.replace(/[/\\?%*:|"<>]/g, '_') || 'Monster';
        const paper = document.getElementById('statblock-paper');
        if (!paper) {
            alert('No statblock found to export.');
            isExporting = false;
            return;
        }

        const auth = window.PathMonsterDBAuth || window.PathGMAuth;
        if (auth && typeof auth.showToast === 'function') {
            auth.showToast(`⏳ Generating PNG export for "${rawName}"...`, 'info');
        }

        try {
            const canvas = await captureStatblockElement(paper);
            if (canvas.toBlob) {
                canvas.toBlob((blob) => {
                    if (blob) {
                        downloadBlob(blob, `${safeName}.png`);
                    } else {
                        const dataUrl = canvas.toDataURL('image/png');
                        const link = document.createElement('a');
                        link.download = `${safeName}.png`;
                        link.href = dataUrl;
                        document.body.appendChild(link);
                        link.click();
                        setTimeout(() => { if (link.parentNode) link.parentNode.removeChild(link); }, 1000);
                    }
                }, 'image/png');
            } else {
                const dataUrl = canvas.toDataURL('image/png');
                const link = document.createElement('a');
                link.download = `${safeName}.png`;
                link.href = dataUrl;
                document.body.appendChild(link);
                link.click();
                setTimeout(() => { if (link.parentNode) link.parentNode.removeChild(link); }, 1000);
            }

            if (auth && typeof auth.showToast === 'function') {
                auth.showToast(`🖼️ Successfully exported PNG!`, 'success');
            }
        } catch (err) {
            console.error('PNG Export Error:', err);
            alert('PNG export error: ' + (err.message || err));
        } finally {
            setTimeout(() => { isExporting = false; }, 1500);
        }
    }

    async function executeExportPdf() {
        if (isExporting) return;
        isExporting = true;

        const rawName = document.getElementById('in-name')?.value?.trim() || 'Monster';
        const safeName = rawName.replace(/[/\\?%*:|"<>]/g, '_') || 'Monster';
        const paper = document.getElementById('statblock-paper');
        if (!paper) {
            alert('No statblock found to export.');
            isExporting = false;
            return;
        }

        const auth = window.PathMonsterDBAuth || window.PathGMAuth;
        if (auth && typeof auth.showToast === 'function') {
            auth.showToast(`⏳ Generating PDF document for "${rawName}"...`, 'info');
        }

        try {
            await ensureLibrariesLoaded();
            const jsPdfConstructor = getJsPdfConstructor();
            if (!jsPdfConstructor) {
                alert('jsPDF library could not be loaded. Please try again.');
                return;
            }

            const canvas = await captureStatblockElement(paper);
            const imgData = canvas.toDataURL('image/png');
            const pdf = new jsPdfConstructor({
                orientation: 'portrait',
                unit: 'mm',
                format: 'a4',
                compress: true
            });

            const pdfWidth = 210;
            const pdfPageHeight = 297;
            const imgWidth = canvas.width;
            const imgHeight = canvas.height;
            const renderedHeight = (imgHeight * pdfWidth) / imgWidth;

            let heightLeft = renderedHeight;
            let position = 0;

            pdf.addImage(imgData, 'PNG', 0, position, pdfWidth, renderedHeight, undefined, 'FAST');
            heightLeft -= pdfPageHeight;

            while (heightLeft > 0) {
                position = heightLeft - renderedHeight;
                pdf.addPage('a4', 'portrait');
                pdf.addImage(imgData, 'PNG', 0, position, pdfWidth, renderedHeight, undefined, 'FAST');
                heightLeft -= pdfPageHeight;
            }

            pdf.save(`${safeName}.pdf`);

            if (auth && typeof auth.showToast === 'function') {
                auth.showToast(`📄 Successfully exported PDF!`, 'success');
            }
        } catch (err) {
            console.error('PDF Export Error:', err);
            alert('PDF export error: ' + (err.message || err));
        } finally {
            setTimeout(() => { isExporting = false; }, 1500);
        }
    }

    window.executeExportPng = executeExportPng;
    window.executeExportPdf = executeExportPdf;

    if (btnExportPng) btnExportPng.addEventListener('click', executeExportPng);
    if (btnExportPdf) btnExportPdf.addEventListener('click', executeExportPdf);

    // -------------------------------------------------------------------
    // FEAT UI AND AUTOCOMPLETE LOGIC
    // -------------------------------------------------------------------
    // Fast Levenshtein distance calculation for typo tolerance
    function computeLevenshtein(s1, s2) {
        const m = s1.length;
        const n = s2.length;
        if (m === 0) return n;
        if (n === 0) return m;
        if (Math.abs(m - n) > 6) return 99;

        const d = [];
        for (let i = 0; i <= m; i++) d[i] = [i];
        for (let j = 0; j <= n; j++) d[0][j] = j;

        for (let i = 1; i <= m; i++) {
            const c1 = s1.charCodeAt(i - 1);
            for (let j = 1; j <= n; j++) {
                const c2 = s2.charCodeAt(j - 1);
                const cost = c1 === c2 ? 0 : 1;
                d[i][j] = Math.min(
                    d[i - 1][j] + 1,
                    d[i][j - 1] + 1,
                    d[i - 1][j - 1] + cost
                );
            }
        }
        return d[m][n];
    }

    // Subsequence check
    function isSubsequence(pattern, str) {
        let pIdx = 0;
        let sIdx = 0;
        while (pIdx < pattern.length && sIdx < str.length) {
            if (pattern[pIdx] === str[sIdx]) pIdx++;
            sIdx++;
        }
        return pIdx === pattern.length;
    }

    // Generic Autocomplete and Editable Tags System with Intelligent Ranking & Closest Match
    function setupTagSystem(config) {
        if (!Array.isArray(window[config.activeArray])) {
            window[config.activeArray] = [];
        }
        let db = [];

        if (config.dbUrl) {
            PMDBData.json(config.dbUrl).then(d => {
                db = Array.isArray(d) ? d : [];
                if (config.activeArray === 'activeFeats') {
                    window.allFeatsDB = db;
                } else if (config.activeArray === 'activeAura') {
                    window.allAurasDB = db;
                } else if (config.activeArray === 'activeDef' || config.activeArray === 'activeSQ') {
                    window.allSpecialAbilitiesDB = db;
                } else if (config.activeArray === 'activeImmune') {
                    window.allImmunitiesDB = db;
                } else if (config.activeArray === 'activeResist') {
                    window.allResistancesDB = db;
                } else if (config.activeArray === 'activeWeakness') {
                    window.allWeaknessesDB = db;
                }
                refreshPreviewSoon();
            }).catch(e => console.error(e));
        }

        const searchInput = document.getElementById(config.searchInputId);
        const listEl = document.getElementById(config.listId);
        const containerEl = document.getElementById(config.containerId);
        const hiddenInput = document.getElementById(config.hiddenInputId);

        // If hidden input has values and activeArray is empty, populate activeArray
        if (hiddenInput && hiddenInput.value && window[config.activeArray].length === 0) {
            let val = hiddenInput.value.trim();
            if (val.startsWith('[') && val.endsWith(']')) {
                try {
                    const parsed = JSON.parse(val);
                    if (Array.isArray(parsed)) {
                        window[config.activeArray] = parsed.map(item => (typeof item === 'object' && item !== null ? (item.name || '') : String(item || ''))).map(s => s.trim().replace(/^["'\[\]]+|["'\[\]]+$/g, '')).filter(Boolean);
                    }
                } catch (e) { }
            }
            if (window[config.activeArray].length === 0) {
                window[config.activeArray] = val.split(',').map(s => s.trim().replace(/^["'\[\]]+|["'\[\]]+$/g, '')).filter(Boolean);
            }
        }

        function render() {
            if (!containerEl) return;
            containerEl.innerHTML = '';
            (window[config.activeArray] || []).filter(Boolean).forEach((item, index) => {
                const tag = document.createElement('div');
                tag.className = 'tag-item';
                tag.style.display = 'inline-flex';
                tag.style.alignItems = 'center';
                tag.style.background = config.bgColor || '#444';
                tag.style.color = '#fff';
                tag.style.padding = '2px 8px';
                tag.style.borderRadius = '12px';
                tag.style.fontSize = '0.85rem';
                tag.style.border = '1px solid #555';

                const itemName = (item && typeof item === 'object' ? item.name : item) || '';

                tag.innerHTML = `<span class="editable-tag-text" style="outline:none; min-width:20px; cursor:pointer;" title="Click to view details">${itemName}</span><span class="remove-tag" style="margin-left:6px; cursor:pointer; font-weight:bold; color:#ff6666;">&times;</span>`;

                const span = tag.querySelector('.editable-tag-text');
                span.addEventListener('click', function (e) {
                    if (e.target !== this) return;
                    const explicit = (item && typeof item === 'object' && item.description) ? item.description : null;
                    const desc = window.getFeatDescription ? window.getFeatDescription(itemName, explicit) : (explicit || "Description not available.");
                    if (window.showInfoModal) window.showInfoModal(itemName, desc, 'Feat');
                });

                tag.querySelector('.remove-tag').addEventListener('click', () => {
                    window[config.activeArray].splice(index, 1);
                    render();
                    sync();
                });
                containerEl.appendChild(tag);
            });
        }

        if (config.renderFunc) {
            window[config.renderFunc] = render;
        }

        function sync() {
            if (!hiddenInput) return;
            hiddenInput.value = (window[config.activeArray] || []).filter(Boolean).map(i => (i && typeof i === 'object' ? i.name : i) || '').join(', ');
            window.lastFeatsRaw = hiddenInput.value;
            updatePreview();
        }

        render();

        // Intelligent closest-match ranking engine with Smart Acronyms & Focus Feats
        const FEAT_SHORTCUTS = {
            'wf': 'weapon focus',
            'gwf': 'greater weapon focus',
            'ws': 'weapon specialization',
            'gws': 'greater weapon specialization',
            'pa': 'power attack',
            'ii': 'improved initiative',
            'imp init': 'improved initiative',
            'tg': 'toughness',
            'twf': 'two-weapon fighting',
            'itwf': 'improved two-weapon fighting',
            'gtwf': 'greater two-weapon fighting',
            'pbs': 'point-blank shot',
            'ps': 'precise shot',
            'ips': 'improved precise shot',
            'sf': 'spell focus',
            'gsf': 'greater spell focus',
            'skf': 'skill focus',
            'ic': 'improved critical',
            'dstr': 'dazzling display',
            'cleave': 'cleave',
            'gcleave': 'great cleave',
            'dodge': 'dodge',
            'mob': 'mobility',
            'spring': 'spring attack',
            'combat ref': 'combat reflexes',
            'vital': 'vital strike',
            'ivital': 'improved vital strike',
            'gvital': 'greater vital strike',
            'iron will': 'iron will',
            'light ref': 'lightning reflexes',
            'great fort': 'great fortitude'
        };

        function getActiveCreatureAttacks() {
            const list = [];
            document.querySelectorAll('.atk-type').forEach(el => {
                const val = (el.value || '').trim();
                if (val && !list.includes(val)) list.push(val);
            });
            return list;
        }

        function getRankedMatches(filterText, maxResults = 50) {
            let rawQ = (filterText || '').trim();
            if (!rawQ) {
                return db.slice(0, maxResults);
            }

            let q = rawQ.toLowerCase();
            if (FEAT_SHORTCUTS[q]) {
                q = FEAT_SHORTCUTS[q];
            }

            const qTokens = q.split(/\s+/).filter(Boolean);
            const scored = [];
            const addedNames = new Set();

            // Check if user is searching for Weapon Focus, Weapon Specialization, Improved Critical, etc.
            const isWeaponFocus = q.includes('weapon focus') || q === 'wf' || q === 'gwf';
            const isCrit = q.includes('improved critical') || q === 'ic';
            const isWeaponSpec = q.includes('weapon specialization') || q === 'ws' || q === 'gws';

            if (isWeaponFocus || isCrit || isWeaponSpec) {
                const attacks = getActiveCreatureAttacks();
                attacks.forEach((atk, aIdx) => {
                    let featPrefix = 'Weapon Focus';
                    let featDesc = `+1 attack roll to weapon (${atk}). You gain a +1 bonus on all attack rolls you make using the selected weapon.`;
                    if (isCrit) {
                        featPrefix = 'Improved Critical';
                        featDesc = `Doubles the threat range of the selected weapon (${atk}).`;
                    } else if (isWeaponSpec) {
                        featPrefix = 'Weapon Specialization';
                        featDesc = `+2 damage to weapon (${atk}). You gain a +2 bonus on all damage rolls made with the selected weapon.`;
                    }
                    const customFocusName = `${featPrefix} (${atk.charAt(0).toUpperCase() + atk.slice(1)})`;
                    const customObj = {
                        name: customFocusName,
                        description: featDesc
                    };
                    scored.push({ item: customObj, score: -100 + aIdx, name: customFocusName });
                    addedNames.add(customFocusName.toLowerCase());
                });
            }

            for (let i = 0; i < db.length; i++) {
                const item = db[i];
                const name = (typeof item === 'object' && item !== null ? (item.name || '') : String(item || '')).trim();
                if (!name || addedNames.has(name.toLowerCase())) continue;
                const nameLower = name.toLowerCase();

                let score = -1;

                // 1. Exact match
                if (nameLower === q) {
                    score = 0;
                }
                // 2. Starts with query (Prefix match)
                else if (nameLower.startsWith(q)) {
                    score = 10 + (name.length - q.length) * 0.05;
                }
                // 3. Word starts with query (e.g. "att" -> "Power Attack", "rap" -> "Weapon Focus (Rapier)")
                else if (nameLower.includes(' ' + q) || nameLower.includes('(' + q) || nameLower.includes('-' + q)) {
                    score = 25 + nameLower.indexOf(q) * 0.1 + (name.length - q.length) * 0.05;
                }
                // 4. Multi-token word prefix match (e.g. "wep foc" -> "Weapon Focus", "imp init" -> "Improved Initiative")
                else if (qTokens.length > 1 && qTokens.every(tok => nameLower.includes(tok))) {
                    const allWordStarts = qTokens.every(tok => {
                        const idx = nameLower.indexOf(tok);
                        return idx === 0 || nameLower[idx - 1] === ' ' || nameLower[idx - 1] === '(' || nameLower[idx - 1] === '-';
                    });
                    score = allWordStarts ? 35 + (name.length - q.length) * 0.05 : 55 + (name.length - q.length) * 0.05;
                }
                // 5. General Substring match
                else if (nameLower.includes(q)) {
                    score = 60 + nameLower.indexOf(q) + (name.length - q.length) * 0.1;
                }
                // 6. Subsequence match (e.g. "pwrattk" -> "Power Attack")
                else if (q.length >= 3 && isSubsequence(q, nameLower)) {
                    score = 90 + (name.length - q.length) * 0.2;
                }
                // 7. Fuzzy typo matching (Levenshtein distance)
                else if (q.length >= 3) {
                    const dist = computeLevenshtein(q, nameLower);
                    const maxAllowedDist = Math.min(4, Math.max(1, Math.floor(q.length * 0.4)));
                    if (dist <= maxAllowedDist) {
                        score = 110 + dist * 10 + (name.length - q.length) * 0.05;
                    } else {
                        const words = nameLower.split(/[\s,()\-]+/).filter(Boolean);
                        let bestWordDist = 99;
                        for (const w of words) {
                            if (Math.abs(w.length - q.length) <= 3) {
                                const wDist = computeLevenshtein(q, w);
                                if (wDist < bestWordDist) bestWordDist = wDist;
                            }
                        }
                        if (bestWordDist <= Math.min(3, Math.max(1, Math.floor(q.length * 0.35)))) {
                            score = 130 + bestWordDist * 10;
                        }
                    }
                }

                if (score >= 0) {
                    scored.push({ item, score, name });
                }
            }

            scored.sort((a, b) => {
                if (a.score !== b.score) return a.score - b.score;
                return a.name.localeCompare(b.name);
            });

            return scored.slice(0, maxResults).map(s => s.item);
        }

        function addTagItem(itemObjOrName) {
            if (!itemObjOrName) return;
            const matchName = (typeof itemObjOrName === 'object' && itemObjOrName !== null ? itemObjOrName.name : String(itemObjOrName)).trim();
            if (!matchName) return;

            // Prevent duplicates
            const exists = (window[config.activeArray] || []).some(x => {
                const xName = (typeof x === 'object' && x !== null ? x.name : String(x || '')).trim().toLowerCase();
                return xName === matchName.toLowerCase();
            });

            if (!exists) {
                const explicit = (typeof itemObjOrName === 'object' && itemObjOrName !== null) ? itemObjOrName.description : null;
                const desc = window.getFeatDescription ? window.getFeatDescription(matchName, explicit) : (explicit || "Custom feat.");
                const fullItem = (typeof itemObjOrName === 'object' && itemObjOrName !== null)
                    ? { ...itemObjOrName, description: desc }
                    : { name: matchName, description: desc };

                window[config.activeArray].push(fullItem);
                sync();
                render();
            }

            if (searchInput) {
                searchInput.value = '';
            }
            if (listEl) {
                listEl.style.display = 'none';
                listEl.innerHTML = '';
            }
        }

        if (searchInput && listEl) {
            let focusIdx = -1;

            function updateHighlight(items) {
                for (let i = 0; i < items.length; i++) {
                    if (i === focusIdx) {
                        items[i].style.background = 'rgba(96, 165, 250, 0.25)';
                        items[i].style.borderLeft = '3px solid var(--primary, #f2ca50)';
                        const nameEl = items[i].querySelector('.feat-opt-name');
                        if (nameEl) nameEl.style.color = 'var(--primary, #f2ca50)';
                    } else {
                        items[i].style.background = 'transparent';
                        items[i].style.borderLeft = '3px solid transparent';
                        const nameEl = items[i].querySelector('.feat-opt-name');
                        if (nameEl) nameEl.style.color = '#f8fafc';
                    }
                }
            }

            function renderList(filter = '') {
                listEl.innerHTML = '';
                const matches = getRankedMatches(filter, 40);

                if (matches.length > 0) {
                    listEl.style.display = 'block';
                    focusIdx = 0; // Automatically highlight the top/closest match!

                    matches.forEach((m, idx) => {
                        const li = document.createElement('li');
                        li.className = 'autocomplete-item';
                        li.style.padding = '6px 10px';
                        li.style.cursor = 'pointer';
                        li.style.borderBottom = '1px solid rgba(255, 255, 255, 0.05)';
                        li.style.display = 'flex';
                        li.style.flexDirection = 'column';
                        li.style.gap = '2px';
                        li.style.transition = 'background 0.12s ease';

                        const matchName = typeof m === 'object' ? (m.name || '') : String(m);
                        const matchDesc = (typeof m === 'object' && m.description) ? m.description : '';

                        const nameSpan = document.createElement('span');
                        nameSpan.className = 'feat-opt-name';
                        nameSpan.style.fontWeight = '600';
                        nameSpan.style.fontSize = '12px';
                        nameSpan.style.color = idx === 0 ? 'var(--primary, #f2ca50)' : '#f8fafc';
                        nameSpan.textContent = matchName;
                        li.appendChild(nameSpan);

                        if (matchDesc) {
                            const descSpan = document.createElement('span');
                            descSpan.style.fontSize = '11px';
                            descSpan.style.color = 'var(--text-muted, #94a3b8)';
                            descSpan.style.overflow = 'hidden';
                            descSpan.style.textOverflow = 'ellipsis';
                            descSpan.style.whiteSpace = 'nowrap';
                            descSpan.textContent = matchDesc.length > 70 ? matchDesc.substring(0, 70) + '...' : matchDesc;
                            li.appendChild(descSpan);
                        }

                        if (idx === 0) {
                            li.style.background = 'rgba(96, 165, 250, 0.25)';
                            li.style.borderLeft = '3px solid var(--primary, #f2ca50)';
                        } else {
                            li.style.borderLeft = '3px solid transparent';
                        }

                        li.addEventListener('mouseover', () => {
                            focusIdx = idx;
                            const items = listEl.getElementsByTagName('li');
                            updateHighlight(items);
                        });

                        li.addEventListener('mousedown', (e) => {
                            e.preventDefault();
                            addTagItem(m);
                        });

                        listEl.appendChild(li);
                    });
                } else {
                    listEl.style.display = 'none';
                    focusIdx = -1;
                }
            }

            searchInput.addEventListener('focus', () => renderList(searchInput.value));
            searchInput.addEventListener('input', () => renderList(searchInput.value));
            searchInput.addEventListener('blur', () => {
                setTimeout(() => {
                    listEl.style.display = 'none';
                }, 200);
            });

            searchInput.addEventListener('keydown', (e) => {
                const items = listEl.getElementsByTagName('li');
                if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    if (items.length > 0) {
                        focusIdx++;
                        if (focusIdx >= items.length) focusIdx = 0;
                        updateHighlight(items);
                        items[focusIdx]?.scrollIntoView({ block: 'nearest' });
                    }
                } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    if (items.length > 0) {
                        focusIdx--;
                        if (focusIdx < 0) focusIdx = items.length - 1;
                        updateHighlight(items);
                        items[focusIdx]?.scrollIntoView({ block: 'nearest' });
                    }
                } else if (e.key === 'Enter' || e.key === 'Tab') {
                    if (listEl.style.display !== 'none' && items.length > 0) {
                        e.preventDefault();
                        const chosenIdx = (focusIdx >= 0 && focusIdx < items.length) ? focusIdx : 0;
                        items[chosenIdx]?.dispatchEvent(new MouseEvent('mousedown'));
                    } else if (searchInput.value.trim() !== '') {
                        e.preventDefault();
                        const raw = searchInput.value.trim();
                        // If multiple feats were pasted (comma-separated)
                        if (raw.includes(',')) {
                            const parts = raw.split(',').map(s => s.trim()).filter(Boolean);
                            parts.forEach(p => {
                                const closeMatches = getRankedMatches(p, 1);
                                if (closeMatches.length > 0) {
                                    addTagItem(closeMatches[0]);
                                } else {
                                    addTagItem({ name: p, description: "Custom ability. No description provided." });
                                }
                            });
                        } else {
                            // Find closest match in DB
                            const closeMatches = getRankedMatches(raw, 1);
                            if (closeMatches.length > 0) {
                                addTagItem(closeMatches[0]);
                            } else {
                                addTagItem({ name: raw, description: "Custom ability. No description provided." });
                            }
                        }
                    }
                } else if (e.key === 'Escape') {
                    listEl.style.display = 'none';
                    focusIdx = -1;
                }
            });
        }
    }

    setupTagSystem({
        activeArray: 'activeFeats',
        dbUrl: '/data/feats.json',
        searchInputId: 'in-feat-search',
        listId: 'feat-autocomplete-list',
        containerId: 'selected-feats-container',
        hiddenInputId: 'in-feats',
        renderFunc: 'renderFeatTags',
        bgColor: '#444'
    });


    // ==========================================


    // ==========================================
    // SPELLS UI & STATBLOCK ENGINE
    // ==========================================
    window.allSpellsDB = [];
    // spells.json is 2.8 MB: fetched once (shared with spells.js) after first paint.
    const loadSpellsDatabase = () => {
        PMDBData.json('/data/spells.json')
            .then(data => {
                window.allSpellsDB = Array.isArray(data) ? data : [];
                if (typeof renderSpellsPreview === 'function') renderSpellsPreview();
                if (typeof renderSlas === 'function') renderSlas();   // spell-like abilities link once spells are known
            })
            .catch(err => console.warn('Could not load spells.json:', err));
    };
    PMDBData.whenIdle(loadSpellsDatabase);

    window.activeSpells = window.activeSpells || {};
    const getHiddenSpellsInput = () => document.getElementById('in-spells-data') || document.getElementById('in-spells');
    const getSpellsContainer = () => document.getElementById('spells-container') || document.getElementById('spell-levels-container');
    const btnAddSpellLevel = document.getElementById('btn-add-spell-level');
    const selectNewSpellLevel = document.getElementById('select-new-spell-level');

    function saveSpellsState() {
        const hiddenIn = getHiddenSpellsInput();
        if (hiddenIn) {
            hiddenIn.value = JSON.stringify(window.activeSpells);
        }
        const inSpells = document.getElementById('in-spells');
        if (inSpells) {
            inSpells.value = JSON.stringify(window.activeSpells);
        }
        renderSpellsPreview();
        if (typeof autoSave === 'function') autoSave();
    }

    function renderSpellsPreview() {
        const wrapSpells = document.getElementById('wrap-spells');
        const outList = document.getElementById('out-spells-list');
        const inClassEl = document.getElementById('in-spell-class');
        const inClass = inClassEl ? inClassEl.value.trim() : '';
        const inCL = document.getElementById('in-spell-cl') ? document.getElementById('in-spell-cl').value : '1';
        const inStat = document.getElementById('in-spell-stat') ? document.getElementById('in-spell-stat').value : 'int';
        const inConc = document.getElementById('in-spell-conc') ? document.getElementById('in-spell-conc').value.trim() : '';

        const outSpellClass = document.getElementById('out-spell-class');
        if (outSpellClass) {
            outSpellClass.textContent = inClass || 'Spells Prepared';
        }

        const outSpellCl = document.getElementById('out-spell-cl');
        if (outSpellCl) {
            const clNum = parseInt(inCL) || 1;
            let suffix = 'th';
            if (clNum % 10 === 1 && clNum % 100 !== 11) suffix = 'st';
            else if (clNum % 10 === 2 && clNum % 100 !== 12) suffix = 'nd';
            else if (clNum % 10 === 3 && clNum % 100 !== 13) suffix = 'rd';
            outSpellCl.textContent = `${clNum}${suffix}`;
        }

        const statScore = parseInt(document.getElementById(`in-${inStat}`) ? document.getElementById(`in-${inStat}`).value : 10) || 10;
        const statMod = calculateModifier(statScore);

        let concMod;
        if (inConc && inConc !== '0' && inConc !== '+0') {
            const s = inConc.trim();
            concMod = (s.startsWith('+') || s.startsWith('-')) ? s : (parseInt(s) >= 0 ? `+${s}` : s);
        } else {
            const autoConc = (parseInt(inCL) || 1) + statMod;
            concMod = formatMod(autoConc);
        }

        const outSpellConc = document.getElementById('out-spell-conc');
        if (outSpellConc) outSpellConc.textContent = concMod;

        if (!outList) return;
        outList.innerHTML = '';
        let hasSpells = false;

        const levels = Object.keys(window.activeSpells || {}).map(Number).sort((a, b) => b - a);

        levels.forEach(lvl => {
            const data = window.activeSpells[lvl];
            if (!data || !Array.isArray(data.spells) || data.spells.length === 0) return;
            hasSpells = true;

            const div = document.createElement('div');
            div.className = 'pf-property-line';
            div.style.marginBottom = '2px';

            let lvlText;
            if (lvl === 0) {
                lvlText = '0 (at will)';
            } else {
                let suffix = 'th';
                if (lvl === 1) suffix = 'st';
                else if (lvl === 2) suffix = 'nd';
                else if (lvl === 3) suffix = 'rd';
                lvlText = `${lvl}${suffix}`;
            }

            let slotsText = '';
            if (data.slots && lvl !== 0) {
                slotsText = ` (${data.slots})`;
            }

            const dc = 10 + lvl + statMod;

            const spellLinks = data.spells.map(s => {
                let sName = typeof s === 'object' && s !== null ? (s.name || s.spell || '') : String(s);
                let sExtra = '';
                const match = sName.match(/^(.*?)\s*(\(.*?\))$/);
                if (match) {
                    sName = match[1].trim();
                    sExtra = ' ' + match[2].trim();
                }

                const lib = window.PMDBLib;
                const dbSpell = lib ? lib.findSpell(sName)
                    : (window.allSpellsDB || []).find(x => x && x.name && x.name.toLowerCase() === sName.toLowerCase());
                // DC only for spells that allow a save (spell_saves.json, read from the official stat
                // blocks); a DC written in the note is kept as written.
                const hasSave = lib && dbSpell ? lib.spellSave(dbSpell) === true : false;
                const dcText = (hasSave && !/\bDC\b/i.test(sExtra)) ? ` <span class="pf-auto-dc" title="Calculated: 10 + spell level ${lvl} + ability modifier ${statMod}">(DC ${dc})</span>` : '';
                const esc = lib ? lib.escapeHtml : (t => String(t));
                if (!dbSpell || !lib) return `<i>${esc(sName)}</i>${esc(sExtra)}`;
                return `<i><a href="#" class="pf-spell" data-pm-spell="${esc(dbSpell.name)}" data-pm-dc="${hasSave ? dc : ''}">${esc(sName)}</a></i>${dcText}${esc(sExtra)}`;
            });

            div.innerHTML = `<span class="pf-label">${lvlText}${slotsText}</span>—${spellLinks.join(', ')}`;
            outList.appendChild(div);
        });

        if (wrapSpells) {
            wrapSpells.style.display = (hasSpells || inClass) ? 'block' : 'none';
        }
    }

    function buildSpellLevelUI(lvl, data) {
        const container = getSpellsContainer();
        if (!container) return;

        // Check if level card already exists
        const existingRow = container.querySelector(`.spell-level-card[data-level="${lvl}"]`);
        if (existingRow) {
            existingRow.remove();
        }

        const div = document.createElement('div');
        div.className = 'spell-level-card dynamic-item-row';
        div.setAttribute('data-level', lvl);
        div.style.background = 'rgba(255, 255, 255, 0.03)';
        div.style.border = '1px solid rgba(255, 255, 255, 0.1)';
        div.style.borderRadius = '6px';
        div.style.padding = '10px';
        div.style.marginBottom = '10px';

        let lvlLabel = lvl === '0' || lvl === 0 ? 'Cantrips / Level 0' : `Level ${lvl}`;
        const slotsVal = data.slots || data.per_day || data.frequency || '';

        div.innerHTML = `
            <div class="spell-level-header">
                <div class="spell-level-info">
                    <span class="tag-badge spell-level-tag">${lvlLabel}</span>
                    <input type="text" class="spell-slots" placeholder="Slots (e.g. 4/day)" value="${slotsVal}">
                </div>
                <button type="button" class="btn-remove-level btn-remove-row" title="Delete this spell level">✕</button>
            </div>
            <div class="spell-tags-container selected-tags-container" style="min-height: 24px; margin-bottom: 8px;"></div>
            <div style="position: relative;">
                <input type="text" class="spell-search" placeholder="Search from 2,900+ spells to add... ▼" autocomplete="off">
                <ul class="spell-autocomplete autocomplete-list" style="display: none;"></ul>
            </div>
        `;

        container.appendChild(div);

        const slotsInput = div.querySelector('.spell-slots');
        slotsInput.addEventListener('input', (e) => {
            if (window.activeSpells[lvl]) {
                window.activeSpells[lvl].slots = e.target.value;
                saveSpellsState();
            }
        });

        div.querySelector('.btn-remove-level').addEventListener('click', () => {
            delete window.activeSpells[lvl];
            div.remove();
            saveSpellsState();
        });

        const tagsContainer = div.querySelector('.spell-tags-container');
        const searchInput = div.querySelector('.spell-search');
        const autocomplete = div.querySelector('.spell-autocomplete');

        function renderTags() {
            tagsContainer.innerHTML = '';
            if (!window.activeSpells[lvl]) return;
            if (!Array.isArray(window.activeSpells[lvl].spells)) {
                if (typeof window.activeSpells[lvl].list === 'string' && window.activeSpells[lvl].list.trim()) {
                    window.activeSpells[lvl].spells = window.activeSpells[lvl].list.split(',').map(s => s.trim()).filter(Boolean);
                } else {
                    window.activeSpells[lvl].spells = [];
                }
            }

            window.activeSpells[lvl].spells.forEach((spell, idx) => {
                const sName = typeof spell === 'object' && spell !== null ? (spell.name || spell.spell || '') : String(spell);
                const tag = document.createElement('div');
                tag.className = 'tag-badge';
                tag.style.background = 'rgba(59, 130, 246, 0.2)';
                tag.style.borderColor = 'rgba(59, 130, 246, 0.4)';
                tag.style.color = '#93c5fd';

                tag.innerHTML = `
                    <span class="spell-name-span" style="cursor: pointer;" title="Click for details">${sName}</span>
                    <span class="btn-tag-remove" style="cursor: pointer; font-weight: bold; margin-left: 4px;">&times;</span>
                `;

                tag.querySelector('.spell-name-span').addEventListener('click', () => {
                    const dbSpell = (window.allSpellsDB || []).find(x => x && x.name && x.name.toLowerCase() === sName.toLowerCase());
                    const desc = dbSpell ? (dbSpell.description || dbSpell.short_description || '') : 'Description not available.';
                    if (window.showInfoModal) {
                        window.showInfoModal(sName, desc, 'Spell');
                    }
                });

                tag.querySelector('.btn-tag-remove').addEventListener('click', (e) => {
                    e.stopPropagation();
                    window.activeSpells[lvl].spells.splice(idx, 1);
                    renderTags();
                    saveSpellsState();
                });

                tagsContainer.appendChild(tag);
            });
        }

        searchInput.addEventListener('input', function () {
            const val = this.value.trim().toLowerCase();
            autocomplete.innerHTML = '';
            if (!val) {
                autocomplete.style.display = 'none';
                return;
            }

            const matches = (window.allSpellsDB || []).filter(s => s && s.name && s.name.toLowerCase().includes(val)).slice(0, 30);

            const customLi = document.createElement('li');
            customLi.className = 'autocomplete-item';
            customLi.style.color = 'var(--primary)';
            customLi.style.fontWeight = 'bold';
            customLi.textContent = `+ Add "${this.value.trim()}" (Custom Spell)`;
            customLi.addEventListener('mousedown', (evt) => {
                evt.preventDefault();
                const customVal = searchInput.value.trim();
                if (customVal) {
                    if (!window.activeSpells[lvl]) window.activeSpells[lvl] = { slots: '', spells: [] };
                    window.activeSpells[lvl].spells.push(customVal);
                    searchInput.value = '';
                    autocomplete.style.display = 'none';
                    renderTags();
                    saveSpellsState();
                }
            });
            autocomplete.appendChild(customLi);

            matches.forEach(m => {
                const li = document.createElement('li');
                li.className = 'autocomplete-item';
                li.innerHTML = `<span><strong>${m.name}</strong> <small style="color: var(--text-muted);">(${m.school || 'Spell'})</small></span>`;
                li.addEventListener('mousedown', (evt) => {
                    evt.preventDefault();
                    if (!window.activeSpells[lvl]) window.activeSpells[lvl] = { slots: '', spells: [] };
                    window.activeSpells[lvl].spells.push(m.name);
                    searchInput.value = '';
                    autocomplete.style.display = 'none';
                    renderTags();
                    saveSpellsState();
                });
                autocomplete.appendChild(li);
            });

            autocomplete.style.display = 'block';
        });

        searchInput.addEventListener('blur', () => {
            setTimeout(() => {
                if (autocomplete) autocomplete.style.display = 'none';
            }, 200);
        });

        renderTags();
    }

    window.buildSpellLevelUI = buildSpellLevelUI;
    window.renderSpellsPreview = renderSpellsPreview;

    if (btnAddSpellLevel) {
        btnAddSpellLevel.addEventListener('click', () => {
            let selectedLvl = selectNewSpellLevel ? selectNewSpellLevel.value : null;
            if (selectedLvl === null) {
                const promptLvl = prompt("Enter Spell Level (0-9):", "1");
                if (promptLvl !== null) selectedLvl = promptLvl.trim();
            }
            const parsed = parseInt(selectedLvl);
            if (!isNaN(parsed) && parsed >= 0 && parsed <= 9) {
                if (!window.activeSpells[parsed]) {
                    window.activeSpells[parsed] = { slots: '', spells: [] };
                    buildSpellLevelUI(parsed, window.activeSpells[parsed]);
                    saveSpellsState();
                } else {
                    alert(`Spell level ${parsed} is already added in the editor!`);
                }
            }
        });
    }

    // Attach listeners to spell metadata inputs
    ['in-spell-class', 'in-spell-cl', 'in-spell-stat', 'in-spell-conc'].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener('input', () => {
                saveSpellsState();
            });
            el.addEventListener('change', () => {
                saveSpellsState();
            });
        }
    });

    // Auto-restore spells on load
    setTimeout(() => {
        const hiddenIn = getHiddenSpellsInput();
        if (hiddenIn && hiddenIn.value) {
            try {
                const parsed = JSON.parse(hiddenIn.value);
                if (typeof parsed === 'object' && parsed !== null) {
                    window.activeSpells = parsed;
                    const container = getSpellsContainer();
                    if (container) container.innerHTML = '';
                    Object.keys(window.activeSpells).map(Number).sort((a, b) => b - a).forEach(lvl => {
                        buildSpellLevelUI(lvl, window.activeSpells[lvl]);
                    });
                }
            } catch (e) {
                console.warn('Could not parse hidden spells input:', e);
            }
        }
        renderSpellsPreview();
    }, 250);

    // -------------------------------------------------------------------
    // Interactive Skill Calculator Modal
    // -------------------------------------------------------------------
    const btnSkillCalc = document.getElementById('btn-open-skill-calculator');
    const PF_SKILLS = [
        { name: 'Acrobatics', stat: 'dex', trainedOnly: false },
        { name: 'Appraise', stat: 'int', trainedOnly: false },
        { name: 'Bluff', stat: 'cha', trainedOnly: false },
        { name: 'Climb', stat: 'str', trainedOnly: false },
        { name: 'Craft (Alchemy)', stat: 'int', trainedOnly: false },
        { name: 'Craft (Armor)', stat: 'int', trainedOnly: false },
        { name: 'Craft (Weapons)', stat: 'int', trainedOnly: false },
        { name: 'Diplomacy', stat: 'cha', trainedOnly: false },
        { name: 'Disable Device', stat: 'dex', trainedOnly: true },
        { name: 'Disguise', stat: 'cha', trainedOnly: false },
        { name: 'Escape Artist', stat: 'dex', trainedOnly: false },
        { name: 'Fly', stat: 'dex', trainedOnly: false },
        { name: 'Handle Animal', stat: 'cha', trainedOnly: true },
        { name: 'Heal', stat: 'wis', trainedOnly: false },
        { name: 'Intimidate', stat: 'cha', trainedOnly: false },
        { name: 'Knowledge (arcana)', stat: 'int', trainedOnly: true },
        { name: 'Knowledge (dungeoneering)', stat: 'int', trainedOnly: true },
        { name: 'Knowledge (engineering)', stat: 'int', trainedOnly: true },
        { name: 'Knowledge (geography)', stat: 'int', trainedOnly: true },
        { name: 'Knowledge (history)', stat: 'int', trainedOnly: true },
        { name: 'Knowledge (local)', stat: 'int', trainedOnly: true },
        { name: 'Knowledge (nature)', stat: 'int', trainedOnly: true },
        { name: 'Knowledge (nobility)', stat: 'int', trainedOnly: true },
        { name: 'Knowledge (planes)', stat: 'int', trainedOnly: true },
        { name: 'Knowledge (religion)', stat: 'int', trainedOnly: true },
        { name: 'Linguistics', stat: 'int', trainedOnly: true },
        { name: 'Perception', stat: 'wis', trainedOnly: false },
        { name: 'Perform (Act)', stat: 'cha', trainedOnly: false },
        { name: 'Perform (Sing)', stat: 'cha', trainedOnly: false },
        { name: 'Profession', stat: 'wis', trainedOnly: true },
        { name: 'Ride', stat: 'dex', trainedOnly: false },
        { name: 'Sense Motive', stat: 'wis', trainedOnly: false },
        { name: 'Sleight of Hand', stat: 'dex', trainedOnly: true },
        { name: 'Spellcraft', stat: 'int', trainedOnly: true },
        { name: 'Stealth', stat: 'dex', trainedOnly: false },
        { name: 'Survival', stat: 'wis', trainedOnly: false },
        { name: 'Swim', stat: 'str', trainedOnly: false },
        { name: 'Use Magic Device', stat: 'cha', trainedOnly: true }
    ];

    if (btnSkillCalc) {
        btnSkillCalc.addEventListener('click', () => {
            let modal = document.getElementById('skill-calculator-modal');
            if (!modal) {
                const modalHtml = `
                <div id="skill-calculator-modal" class="settings-modal-overlay" style="z-index: 9999;">
                    <div class="settings-modal-card" style="max-width: 680px; max-height: calc(85vh / var(--ui-zoom, 1)); display: flex; flex-direction: column; overflow: hidden;">
                        <div class="settings-modal-header" style="flex-shrink: 0;">
                            <div class="settings-modal-title">
                                <h3>🧮 Pathfinder 1e Skill Calculator</h3>
                            </div>
                            <button type="button" id="btn-close-skill-calc" class="settings-modal-close" title="Close">&times;</button>
                        </div>
                        <div class="skill-calc-search-row">
                            <input type="text" id="skill-calc-search" placeholder="Search skills (e.g. Perception, Stealth)...">
                            <button type="button" id="btn-skill-calc-clear-all" class="btn-hdr btn-hdr-subtle">Clear All</button>
                        </div>
                        <div id="skill-calc-body" class="skill-calc-body"></div>
                        <div class="settings-modal-footer">
                            <span id="skill-calc-ranks-summary" class="skill-calc-ranks-summary">Total Ranks: 0</span>
                            <div style="display: flex; gap: 8px;">
                                <button type="button" id="btn-cancel-skill-calc" class="btn-settings-reset">Cancel</button>
                                <button type="button" id="btn-apply-skill-calc" class="btn-settings-apply">✓ Apply to Sheet</button>
                            </div>
                        </div>
                    </div>
                </div>
                `;
                document.body.insertAdjacentHTML('beforeend', modalHtml);
                modal = document.getElementById('skill-calculator-modal');

                const closeCalc = () => modal.classList.remove('active');
                document.getElementById('btn-close-skill-calc').addEventListener('click', closeCalc);
                document.getElementById('btn-cancel-skill-calc').addEventListener('click', closeCalc);
                modal.addEventListener('click', (e) => { if (e.target === modal) closeCalc(); });

                document.getElementById('skill-calc-search').addEventListener('input', (e) => {
                    const q = e.target.value.toLowerCase().trim();
                    modal.querySelectorAll('.skill-calc-row').forEach(row => {
                        const sName = row.dataset.skillName.toLowerCase();
                        row.style.display = (!q || sName.includes(q)) ? 'grid' : 'none';
                    });
                });

                document.getElementById('btn-skill-calc-clear-all').addEventListener('click', () => {
                    modal.querySelectorAll('.skill-calc-ranks').forEach(inp => inp.value = '0');
                    modal.querySelectorAll('.skill-calc-class-chk').forEach(chk => chk.checked = false);
                    modal.querySelectorAll('.skill-calc-misc').forEach(inp => inp.value = '0');
                    modal.querySelectorAll('.skill-calc-row').forEach(updateRowTotal);
                    updateSummary();
                });

                document.getElementById('btn-apply-skill-calc').addEventListener('click', () => {
                    const resultTokens = [];
                    modal.querySelectorAll('.skill-calc-row').forEach(row => {
                        const sName = row.dataset.skillName;
                        const ranks = parseInt(row.querySelector('.skill-calc-ranks').value) || 0;
                        const misc = parseInt(row.querySelector('.skill-calc-misc').value) || 0;
                        const total = parseInt(row.querySelector('.skill-calc-total').dataset.totalMod) || 0;
                        if (ranks > 0 || misc !== 0) {
                            const modStr = total >= 0 ? `+${total}` : `${total}`;
                            resultTokens.push(`${sName} ${modStr}`);
                        }
                    });
                    const inSkills = document.getElementById('in-skills');
                    if (inSkills) {
                        inSkills.value = resultTokens.join(', ');
                        inSkills.dispatchEvent(new Event('input'));
                        inSkills.dispatchEvent(new Event('change'));
                    }
                    updatePreview();
                    if (typeof autoSave === 'function') autoSave();
                    closeCalc();
                });
            }

            const currentStats = {
                str: Math.floor(((parseInt(document.getElementById('in-str')?.value) || 10) - 10) / 2),
                dex: Math.floor(((parseInt(document.getElementById('in-dex')?.value) || 10) - 10) / 2),
                con: Math.floor(((parseInt(document.getElementById('in-con')?.value) || 10) - 10) / 2),
                int: Math.floor(((parseInt(document.getElementById('in-int')?.value) || 10) - 10) / 2),
                wis: Math.floor(((parseInt(document.getElementById('in-wis')?.value) || 10) - 10) / 2),
                cha: Math.floor(((parseInt(document.getElementById('in-cha')?.value) || 10) - 10) / 2)
            };

            const inSkillsVal = (document.getElementById('in-skills')?.value || '').trim();
            const parsedExisting = {};
            if (inSkillsVal) {
                inSkillsVal.split(/,(?![^\(]*\))/).forEach(tok => {
                    const m = tok.trim().match(/^(.*?)\s+([+-]?\d+)$/);
                    if (m) {
                        parsedExisting[m[1].trim().toLowerCase()] = parseInt(m[2]);
                    }
                });
            }

            const calcBody = document.getElementById('skill-calc-body');
            let rowsHtml = `
            <div class="skill-calc-header-row">
                <span class="skill-calc-th-name">Skill Name (Stat)</span>
                <span class="skill-calc-th-ranks">Ranks</span>
                <span class="skill-calc-th-class" title="Class skill bonus: +3 if ranks >= 1">Class (+3)</span>
                <span class="skill-calc-th-misc">Misc ±</span>
                <span class="skill-calc-th-total">Total Mod</span>
            </div>
            `;

            PF_SKILLS.forEach(sk => {
                const statMod = currentStats[sk.stat] || 0;
                let existingTotal = parsedExisting[sk.name.toLowerCase()];
                let initRanks = 0;
                let initClass = false;
                let initMisc = 0;

                if (existingTotal !== undefined) {
                    const diff = existingTotal - statMod;
                    if (diff >= 4) {
                        initClass = true;
                        initRanks = diff - 3;
                    } else if (diff > 0) {
                        initRanks = diff;
                    } else if (diff < 0) {
                        initMisc = diff;
                    }
                }

                rowsHtml += `
                <div class="skill-calc-row" data-skill-name="${sk.name}" data-stat="${sk.stat}" data-stat-mod="${statMod}">
                    <div class="skill-calc-name-col">
                        <strong class="skill-calc-name-text">${sk.name}</strong>
                        <small class="skill-calc-stat-text">(${sk.stat.toUpperCase()} ${statMod >= 0 ? '+' + statMod : statMod})</small>
                    </div>
                    <div class="skill-calc-ranks-col">
                        <input type="number" class="skill-calc-ranks" min="0" max="99" value="${initRanks}">
                    </div>
                    <div class="skill-calc-class-col">
                        <input type="checkbox" class="skill-calc-class-chk" ${initClass ? 'checked' : ''}>
                    </div>
                    <div class="skill-calc-misc-col">
                        <input type="number" class="skill-calc-misc" value="${initMisc}">
                    </div>
                    <div class="skill-calc-total-col">
                        <span class="skill-calc-total">+0</span>
                    </div>
                </div>
                `;
            });

            calcBody.innerHTML = rowsHtml;

            function updateRowTotal(row) {
                const statMod = parseInt(row.dataset.statMod) || 0;
                const ranks = parseInt(row.querySelector('.skill-calc-ranks').value) || 0;
                const isClass = row.querySelector('.skill-calc-class-chk').checked;
                const misc = parseInt(row.querySelector('.skill-calc-misc').value) || 0;

                const classBonus = (isClass && ranks >= 1) ? 3 : 0;
                const total = statMod + ranks + classBonus + misc;

                const totalSpan = row.querySelector('.skill-calc-total');
                totalSpan.dataset.totalMod = total;
                totalSpan.textContent = total >= 0 ? `+${total}` : `${total}`;

                if (ranks > 0 || misc !== 0) {
                    row.style.background = 'rgba(59, 130, 246, 0.1)';
                    totalSpan.style.color = '#34d399';
                } else {
                    row.style.background = 'transparent';
                    totalSpan.style.color = '#94a3b8';
                }
            }

            function updateSummary() {
                let totalRanks = 0;
                calcBody.querySelectorAll('.skill-calc-ranks').forEach(inp => {
                    totalRanks += parseInt(inp.value) || 0;
                });
                const summaryEl = document.getElementById('skill-calc-ranks-summary');
                if (summaryEl) summaryEl.textContent = `Total Skill Ranks: ${totalRanks}`;
            }

            calcBody.querySelectorAll('.skill-calc-row').forEach(row => {
                row.querySelector('.skill-calc-ranks').addEventListener('input', () => { updateRowTotal(row); updateSummary(); });
                row.querySelector('.skill-calc-class-chk').addEventListener('change', () => { updateRowTotal(row); updateSummary(); });
                row.querySelector('.skill-calc-misc').addEventListener('input', () => { updateRowTotal(row); updateSummary(); });
                updateRowTotal(row);
            });
            updateSummary();

            document.getElementById('skill-calc-search').value = '';
            modal.classList.add('active');
        });
    }
    // -------------------------------------------------------------------
    function scaleWeaponDamage(diceStr, size) {
        if (!diceStr || size === 'Medium' || !size) return diceStr;
        const sizeSteps = { 'Fine': -4, 'Diminutive': -3, 'Tiny': -2, 'Small': -1, 'Medium': 0, 'Large': 1, 'Huge': 2, 'Gargantuan': 3, 'Colossal': 4 };
        const stepDiff = (sizeSteps[size] || 0);
        if (stepDiff === 0) return diceStr;
        const diceProgression = ["1", "1d2", "1d3", "1d4", "1d6", "1d8", "1d10", "2d6", "2d8", "3d6", "3d8", "4d6", "4d8", "6d6", "6d8", "8d6"];
        let match = diceStr.match(/^(\d+d\d+|\d+)(.*)$/i);
        if (!match) return diceStr;
        let currentDice = match[1].toLowerCase();
        let suffix = match[2] || '';
        let idx = diceProgression.indexOf(currentDice);
        if (idx === -1) {
            if (currentDice === '2d4') {
                if (stepDiff < 0) currentDice = '1d6';
                else if (stepDiff > 0) currentDice = '2d6';
                idx = diceProgression.indexOf(currentDice);
            } else if (currentDice === '1d12') {
                if (stepDiff < 0) currentDice = '1d10';
                else if (stepDiff > 0) currentDice = '3d6';
                idx = diceProgression.indexOf(currentDice);
            } else {
                return diceStr;
            }
        }
        let newIdx = idx + stepDiff;
        newIdx = Math.max(0, Math.min(diceProgression.length - 1, newIdx));
        return diceProgression[newIdx] + suffix;
    }

    document.addEventListener('change', function (e) {
        if (e.target && e.target.classList.contains('atk-type')) {
            const row = e.target.closest('.atk-row') || e.target.closest('.dynamic-item-row') || e.target.parentElement.parentElement;
            if (!row) return;
            const val = (e.target.value || '').toLowerCase().trim();
            const weapon = window.allWeaponsDB ? window.allWeaponsDB.find(w => w.name.toLowerCase() === val) : null;
            if (weapon) {
                let size = document.getElementById('in-size')?.value || 'Medium';
                let weaponDmg = weapon.damage || weapon.dmg || '1d6';
                let scaledDice = scaleWeaponDamage(weaponDmg, size);
                let finalDiceStr = scaledDice;
                if (weapon.crit && weapon.crit !== '20/x2' && weapon.crit !== 'x2') {
                    finalDiceStr += `/${weapon.crit.split('/')[0]}`;
                }
                const diceInput = row.querySelector('.atk-dice');
                if (diceInput) {
                    diceInput.value = finalDiceStr;
                }
                const multInput = row.querySelector('.atk-str-mult');
                if (multInput) {
                    if (weapon.str_mult !== undefined) {
                        multInput.value = weapon.str_mult.toString();
                    } else if (weapon.type === 'Two-Handed') {
                        multInput.value = '1.5';
                    }
                }

                // Check finesse
                const isLight = weapon.type === 'Light';
                const hasFinesse = weapon.special && typeof weapon.special === 'string' && weapon.special.toLowerCase().includes('finesse');
                if (isLight || hasFinesse) {
                    if (window.activeFeats && !window.activeFeats.some(f => String(f).toLowerCase().includes('weapon finesse'))) {
                        window.activeFeats.push('Weapon Finesse');
                        if (window.renderFeatTags) window.renderFeatTags();
                    }
                }
                renderAttacks();
                updatePreview();
            }
        }
    });

    // -------------------------------------------------------------------
    // ARMOR & SHIELD AUTOCOMPLETE
    // -------------------------------------------------------------------
    window.allArmorsDB = window.allArmorsDB || [];
    PMDBData.json('/data/armor.json')
        .then(data => {
            window.allArmorsDB = data;

            let armorList = document.getElementById('armor-list');
            if (!armorList) {
                armorList = document.createElement('datalist');
                armorList.id = 'armor-list';
                document.body.appendChild(armorList);
            }
            armorList.innerHTML = data.filter(a => a.type !== 'Shield').map(a => `<option value="${a.name}">`).join('');

            let shieldList = document.getElementById('shield-list');
            if (!shieldList) {
                shieldList = document.createElement('datalist');
                shieldList.id = 'shield-list';
                document.body.appendChild(shieldList);
            }
            shieldList.innerHTML = data.filter(a => a.type === 'Shield').map(a => `<option value="${a.name}">`).join('');
        })
        .catch(err => console.error('Could not load armor.json:', err));

    // Also build weapon datalist for melee/ranged attack rows
    window.allWeaponsDB = window.allWeaponsDB || [];
    PMDBData.json('/data/weapons.json')
        .then(data => {
            window.allWeaponsDB = data;

            let meleeList = document.getElementById('melee-weapons-list');
            if (!meleeList) { meleeList = document.createElement('datalist'); meleeList.id = 'melee-weapons-list'; document.body.appendChild(meleeList); }
            meleeList.innerHTML = data.filter(w => w.type !== 'Ranged').map(w => `<option value="${w.name}">`).join('');

            let rangedList = document.getElementById('ranged-weapons-list');
            if (!rangedList) { rangedList = document.createElement('datalist'); rangedList.id = 'ranged-weapons-list'; document.body.appendChild(rangedList); }
            rangedList.innerHTML = data.filter(w => w.type === 'Ranged').map(w => `<option value="${w.name}">`).join('');
        })
        .catch(err => console.error('Could not load weapons.json:', err));

    function parseArmorInfo(rawVal, expectedType = 'Armor') {
        if (!rawVal || typeof rawVal !== 'string') return null;
        let str = rawVal.trim();
        if (!str) return null;

        let enhancement = 0;
        const leadPlus = str.match(/^\+(\d+)\s+/);
        const trailPlus = str.match(/\s+\+(\d+)$/);
        if (leadPlus) {
            enhancement = parseInt(leadPlus[1]) || 0;
            str = str.replace(/^\+\d+\s+/, '').trim();
        } else if (trailPlus) {
            enhancement = parseInt(trailPlus[1]) || 0;
            str = str.replace(/\s+\+\d+$/, '').trim();
        }

        const armors = window.allArmorsDB || [];
        const lowerClean = str.toLowerCase();

        let match = armors.find(a => {
            if (expectedType === 'Shield' && a.type !== 'Shield') return false;
            if (expectedType === 'Armor' && a.type === 'Shield') return false;
            return a.name.toLowerCase() === lowerClean;
        });

        if (!match) {
            match = armors.find(a => {
                if (expectedType === 'Shield' && a.type !== 'Shield') return false;
                if (expectedType === 'Armor' && a.type === 'Shield') return false;
                const aName = a.name.toLowerCase();
                return lowerClean.includes(aName) || aName.includes(lowerClean);
            });
        }

        if (!match) {
            match = armors.find(a => a.name.toLowerCase() === lowerClean || lowerClean.includes(a.name.toLowerCase()));
        }

        if (match) {
            const baseBonus = match.ac_bonus !== undefined ? match.ac_bonus : (match.bonus || 0);
            return {
                item: match,
                bonus: baseBonus + enhancement,
                maxDex: match.max_dex !== undefined ? match.max_dex : 99,
                acp: match.acp !== undefined ? match.acp : 0,
                type: match.type || 'Armor'
            };
        }
        return null;
    }
    window.parseArmorInfo = parseArmorInfo;

    function removeGearItem(nameToRemove) {
        if (!nameToRemove || typeof nameToRemove !== 'string') return;
        const inGear = document.getElementById('in-gear');
        if (!inGear || !inGear.value) return;

        const targetLower = nameToRemove.toLowerCase().trim();
        if (!targetLower) return;

        const parts = inGear.value.split(/[,;]\s*/).map(s => s.trim()).filter(Boolean);
        const filtered = parts.filter(p => {
            const pLower = p.toLowerCase().replace(/^\+\d+\s+/, '').replace(/\s+\+\d+$/, '').trim();
            const tLower = targetLower.replace(/^\+\d+\s+/, '').replace(/\s+\+\d+$/, '').trim();
            if (pLower === tLower) return false;
            if (p.toLowerCase() === targetLower) return false;
            if (p.toLowerCase().includes(targetLower) || targetLower.includes(p.toLowerCase())) return false;
            return true;
        });

        if (filtered.length !== parts.length) {
            inGear.value = filtered.join(', ');
        }
    }
    window.removeGearItem = removeGearItem;

    function removeArmorMagicItems() {
        if (window.CharacterState && Array.isArray(window.CharacterState.inventory.magicItems)) {
            const armorMagic = window.CharacterState.inventory.magicItems.filter(i => 
                i && (
                    i.slot === 'Armor' ||
                    i.slot === 'Wrists' ||
                    (i.modifiers && i.modifiers.ac_armor) ||
                    (i.name || '').toLowerCase().includes('bracers of armor')
                )
            );
            armorMagic.forEach(i => {
                if (i.name) removeGearItem(i.name);
            });
            window.CharacterState.inventory.magicItems = window.CharacterState.inventory.magicItems.filter(i => !armorMagic.includes(i));
            if (typeof window.renderEquippedMagicItems === 'function') {
                window.renderEquippedMagicItems();
            }
            if (typeof window.syncQuickSelects === 'function') {
                window.syncQuickSelects();
            }
        }
    }
    window.removeArmorMagicItems = removeArmorMagicItems;

    function handleArmorShieldChange(e) {
        if (!e || !e.target) return;
        const id = e.target.id;
        if (id !== 'in-armor-name' && id !== 'in-shield-name') return;

        const rawVal = (e.target.value || '').trim();
        const isArmor = id === 'in-armor-name';
        const acInput = document.getElementById(isArmor ? 'in-ac-armor' : 'in-ac-shield');

        if (!rawVal) {
            if (acInput) {
                acInput.value = '0';
                if (isArmor) {
                    acInput.removeAttribute('data-max-dex');
                    acInput.removeAttribute('data-acp');
                } else {
                    acInput.removeAttribute('data-acp');
                }
            }
            if (isArmor) {
                if (window.CharacterState && window.CharacterState.inventory) {
                    window.CharacterState.inventory.armor = [];
                }
                if (typeof removeArmorMagicItems === 'function') {
                    removeArmorMagicItems();
                }
            }

            const prevName = e.target.dataset.prevValue || '';
            if (prevName) {
                removeGearItem(prevName);
            }
            e.target.dataset.prevValue = '';

            if (typeof updateGearDisplay === 'function') updateGearDisplay();
            if (typeof updatePreview === 'function') updatePreview();
            return;
        }

        const parsed = parseArmorInfo(rawVal, isArmor ? 'Armor' : 'Shield');
        if (parsed) {
            if (acInput) {
                acInput.value = parsed.bonus;
                if (isArmor) {
                    acInput.setAttribute('data-max-dex', parsed.maxDex);
                    acInput.setAttribute('data-acp', parsed.acp);
                } else {
                    acInput.setAttribute('data-acp', parsed.acp);
                }
            }
            if (isArmor && window.CharacterState && window.CharacterState.inventory) {
                window.CharacterState.inventory.armor = [parsed.item];
            }

            const prevName = e.target.dataset.prevValue || '';
            if (prevName && prevName.toLowerCase() !== rawVal.toLowerCase()) {
                removeGearItem(prevName);
            }
            removeGearItem(parsed.item.name);
            removeGearItem(rawVal);
            e.target.dataset.prevValue = rawVal;

            if (typeof updateGearDisplay === 'function') updateGearDisplay();
            if (typeof updatePreview === 'function') updatePreview();
        } else {
            e.target.dataset.prevValue = rawVal;
            if (typeof updateGearDisplay === 'function') updateGearDisplay();
            if (typeof updatePreview === 'function') updatePreview();
        }
    }

    const armorInputEl = document.getElementById('in-armor-name');
    if (armorInputEl) {
        armorInputEl.addEventListener('input', handleArmorShieldChange);
        armorInputEl.addEventListener('change', handleArmorShieldChange);
        armorInputEl.addEventListener('focus', (e) => { e.target.dataset.prevValue = e.target.value; });
    }
    const shieldInputEl = document.getElementById('in-shield-name');
    if (shieldInputEl) {
        shieldInputEl.addEventListener('input', handleArmorShieldChange);
        shieldInputEl.addEventListener('change', handleArmorShieldChange);
        shieldInputEl.addEventListener('focus', (e) => { e.target.dataset.prevValue = e.target.value; });
    }

    const acArmorInputEl = document.getElementById('in-ac-armor');
    if (acArmorInputEl) {
        const handleAcArmorChange = (e) => {
            const val = parseInt(e.target.value);
            if (isNaN(val) || val === 0 || (e.target.value && e.target.value.trim() === '0') || e.target.value === '') {
                removeArmorMagicItems();
                const armorNameEl = document.getElementById('in-armor-name');
                if (armorNameEl && armorNameEl.value) {
                    const anLower = armorNameEl.value.toLowerCase();
                    if (anLower.includes('bracers of armor')) {
                        armorNameEl.value = '';
                        armorNameEl.dataset.prevValue = '';
                    }
                }
                if (typeof updateGearDisplay === 'function') updateGearDisplay();
                if (typeof updatePreview === 'function') updatePreview();
            }
        };
        acArmorInputEl.addEventListener('input', handleAcArmorChange);
        acArmorInputEl.addEventListener('change', handleAcArmorChange);
    }

    const inGearFieldEl = document.getElementById('in-gear');
    if (inGearFieldEl) {
        const syncMagicItemsFromGear = () => {
            const val = inGearFieldEl.value.toLowerCase();
            if (window.CharacterState && Array.isArray(window.CharacterState.inventory.magicItems)) {
                const removedItems = window.CharacterState.inventory.magicItems.filter(item => {
                    if (!item || !item.name) return false;
                    const nameLower = item.name.toLowerCase();
                    if ((item.slot === 'Armor' || (item.modifiers && item.modifiers.ac_armor) || nameLower.includes('bracers of armor')) && !val.includes(nameLower)) {
                        return true;
                    }
                    return false;
                });
                if (removedItems.length > 0) {
                    window.CharacterState.inventory.magicItems = window.CharacterState.inventory.magicItems.filter(i => !removedItems.includes(i));
                    const armorNameEl = document.getElementById('in-armor-name');
                    if (armorNameEl && removedItems.some(r => r.name.toLowerCase() === armorNameEl.value.toLowerCase())) {
                        armorNameEl.value = '';
                        armorNameEl.dataset.prevValue = '';
                        const inAcArmorEl = document.getElementById('in-ac-armor');
                        if (inAcArmorEl) inAcArmorEl.value = '0';
                    }
                    if (typeof window.renderEquippedMagicItems === 'function') window.renderEquippedMagicItems();
                    if (typeof window.syncQuickSelects === 'function') window.syncQuickSelects();
                    if (typeof updateGearDisplay === 'function') updateGearDisplay();
                    if (typeof updatePreview === 'function') updatePreview();
                }
            }
        };
        inGearFieldEl.addEventListener('input', syncMagicItemsFromGear);
        inGearFieldEl.addEventListener('change', syncMagicItemsFromGear);
    }

    // Add Gear Event Listeners
    function updateGearDisplay() {
        const armorName = document.getElementById('in-armor-name')?.value.trim() || '';
        const shieldName = document.getElementById('in-shield-name')?.value.trim() || '';
        const rawGear = document.getElementById('in-gear')?.value.trim() || '';

        const magicItems = (window.CharacterState && Array.isArray(window.CharacterState.inventory.magicItems))
            ? window.CharacterState.inventory.magicItems
            : [];

        const gearArr = [];
        const seen = new Set();

        const addGearItem = (name, desc = '', type = '', isMagic = false) => {
            if (!name || typeof name !== 'string') return;
            const cleanName = name.trim();
            if (!cleanName) return;
            const norm = cleanName.toLowerCase();
            if (seen.has(norm)) return;
            seen.add(norm);

            const safeName = cleanName.replace(/'/g, "\\'").replace(/"/g, '&quot;');
            const safeDesc = (desc || '').replace(/'/g, "\\'").replace(/"/g, '&quot;');
            const safeType = (type || 'Gear').replace(/'/g, "\\'").replace(/"/g, '&quot;');

            if (isMagic) {
                gearArr.push(`<a href="#" class="interactive-gear" onclick="if(window.showInfoModal) window.showInfoModal('${safeName}', '${safeDesc}', '${safeType}'); return false;" style="color: #60a5fa; text-decoration: underline dotted;" title="${type || 'Magic Item'}">${cleanName}</a>`);
            } else {
                gearArr.push(`<a href="#" class="interactive-gear" onclick="if(window.showInfoModal) window.showInfoModal('${safeName}', '${safeDesc}', '${safeType}'); return false;" style="color: inherit; text-decoration: underline dotted;">${cleanName}</a>`);
            }
        };

        // 1. Process Raw Gear Input (from Equipped Gear / Inventory field)
        if (rawGear) {
            const parts = rawGear.split(/[,;]\s*/).map(s => s.trim()).filter(Boolean);
            parts.forEach(part => {
                const pLower = part.toLowerCase();

                // Check if part matches equipped armor or shield
                if (armorName && (pLower === armorName.toLowerCase() || pLower.includes(armorName.toLowerCase()))) {
                    addGearItem(armorName, '', 'Armor', false);
                    return;
                }
                if (shieldName && (pLower === shieldName.toLowerCase() || pLower.includes(shieldName.toLowerCase()))) {
                    addGearItem(shieldName, '', 'Shield', false);
                    return;
                }

                // Check if part matches an equipped magic item
                const eqMagic = magicItems.find(mi => mi && mi.name && mi.name.toLowerCase() === pLower);
                if (eqMagic) {
                    addGearItem(eqMagic.name, eqMagic.description || '', eqMagic.slot || 'Magic Item', true);
                    return;
                }

                // Check if part exists in allMagicItemsDB
                const dbMagic = (window.allMagicItemsDB || []).find(mi => mi && mi.name && pLower.includes(mi.name.toLowerCase()));
                if (dbMagic) {
                    addGearItem(part, dbMagic.description || '', dbMagic.slot || 'Magic Item', true);
                    return;
                }

                // Check if part exists in allArmorsDB
                const dbArmor = (window.allArmorsDB || []).find(a => a && a.name && pLower.includes(a.name.toLowerCase()));
                if (dbArmor) {
                    // If armorName is empty, do not re-add this as equipped body armor if it was deleted
                    if (dbArmor.type !== 'Shield' && !armorName) {
                        return;
                    }
                    if (dbArmor.type === 'Shield' && !shieldName) {
                        return;
                    }
                    addGearItem(part, '', dbArmor.type || 'Armor', false);
                    return;
                }

                // Check if part exists in allWeaponsDB
                const dbWeapon = (window.allWeaponsDB || []).find(w => w && w.name && pLower.includes(w.name.toLowerCase()));
                if (dbWeapon) {
                    addGearItem(part, '', dbWeapon.type || 'Weapon', false);
                    return;
                }

                // Custom / generic gear
                addGearItem(part, '', 'Gear', false);
            });
        }

        // 2. Add Equipped Armor if not already present
        if (armorName) {
            addGearItem(armorName, '', 'Armor', false);
        }

        // 3. Add Equipped Shield if not already present
        if (shieldName) {
            addGearItem(shieldName, '', 'Shield', false);
        }

        // 4. Add Equipped Magic Items if not already present
        magicItems.forEach(item => {
            if (!item || !item.name) return;
            addGearItem(item.name, item.description || 'Magic item description not available.', item.slot || 'Magic Item', true);
        });

        // 5. Update Statblock Output Element & Wrapper
        const wrapGear = document.getElementById('wrap-gear');
        const outGear = document.getElementById('out-gear');
        if (wrapGear && outGear) {
            if (gearArr.length > 0) {
                outGear.innerHTML = gearArr.join(', ');
                wrapGear.style.display = 'block';
            } else {
                outGear.innerHTML = '';
                wrapGear.style.display = 'none';
            }
        }
    }
    window.updateGearDisplay = updateGearDisplay;

    document.getElementById('in-gear')?.addEventListener('input', updateGearDisplay);
    document.getElementById('in-gear')?.addEventListener('change', updateGearDisplay);

    // Also attach it to updatePreview so it runs on load
    function updateStatBadges() {
        const stats = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
        stats.forEach(st => {
            const input = document.getElementById(`in-${st}`);
            const badge = document.getElementById(`mod-badge-${st}`);
            if (input && badge) {
                const score = parseInt(input.value);
                if (!isNaN(score)) {
                    const mod = Math.floor((score - 10) / 2);
                    const text = mod >= 0 ? `+${mod}` : `${mod}`;
                    badge.textContent = text;
                    badge.className = 'stat-mod-val ' + (mod > 0 ? 'positive' : (mod < 0 ? 'negative' : ''));
                } else {
                    badge.textContent = '-';
                    badge.className = 'stat-mod-val';
                }
            }
        });
    }

    // Zoom Controls Logic
    let currentZoom = 100;
    const zoomPaper = document.getElementById('statblock-paper');
    const zoomIndicator = document.getElementById('zoom-indicator');
    const btnZoomIn = document.getElementById('btn-zoom-in');
    const btnZoomOut = document.getElementById('btn-zoom-out');
    const btnZoomReset = document.getElementById('btn-zoom-reset');

    function applyZoom(zoom) {
        currentZoom = Math.min(180, Math.max(50, zoom));
        if (zoomPaper) {
            zoomPaper.style.transformOrigin = 'top center';
            zoomPaper.style.transform = `scale(${currentZoom / 100})`;
        }
        if (zoomIndicator) {
            zoomIndicator.textContent = `${currentZoom}%`;
        }
    }

    if (btnZoomIn) btnZoomIn.addEventListener('click', () => applyZoom(currentZoom + 10));
    if (btnZoomOut) btnZoomOut.addEventListener('click', () => applyZoom(currentZoom - 10));
    if (btnZoomReset) btnZoomReset.addEventListener('click', () => applyZoom(100));

    // Ensure gear and stat badges are initialized
    updateStatBadges();
    updateGearDisplay();

    // =========================================================================
    // APPEARANCE & DISPLAY SETTINGS MODAL CONTROLLER
    // =========================================================================
    const settingsModal = document.getElementById('panel-settings-modal');
    const btnOpenSettings = document.getElementById('btn-open-settings');
    const btnCloseSettings = document.getElementById('btn-close-settings');
    const btnApplySettings = document.getElementById('btn-apply-panel-settings');
    const btnResetSettings = document.getElementById('btn-reset-panel-settings');

    const settingThemeSelect = document.getElementById('setting-panel-theme');
    const settingFontSelect = document.getElementById('setting-panel-font');
    const settingSizeInput = document.getElementById('setting-panel-size');
    const settingSizeBadge = document.getElementById('setting-font-size-badge');
    const settingScaleInput = document.getElementById('setting-panel-scale');
    const settingScaleBadge = document.getElementById('setting-scale-badge');
    const settingPreviewSample = document.getElementById('setting-preview-sample');
    const swatchContainer = document.getElementById('theme-swatch-container');

    const btnUiModeDark = document.getElementById('btn-ui-mode-dark');
    const btnUiModeLight = document.getElementById('btn-ui-mode-light');

    // UI Theme (Dark vs Light)
    function applyAppUiTheme(theme) {
        const isLight = (theme === 'ui-light');
        document.body.classList.toggle('ui-light', isLight);
        localStorage.setItem('pf_app_ui_theme', isLight ? 'ui-light' : 'ui-dark');
        if (btnUiModeDark) btnUiModeDark.classList.toggle('active', !isLight);
        if (btnUiModeLight) btnUiModeLight.classList.toggle('active', isLight);
    }

    const savedUiTheme = localStorage.getItem('pf_app_ui_theme') || 'ui-dark';
    applyAppUiTheme(savedUiTheme);

    if (btnUiModeDark) {
        btnUiModeDark.addEventListener('click', () => applyAppUiTheme('ui-dark'));
    }
    if (btnUiModeLight) {
        btnUiModeLight.addEventListener('click', () => applyAppUiTheme('ui-light'));
    }

    // Theme metadata for filters and visual swatches
    const THEMES_METADATA = [
        { id: 'theme-parchment', name: 'Classic Parchment', type: 'light', bg: '#f4ebd9', fg: '#2b1d0c', accent: '#8b0000' },
        { id: 'theme-classic', name: 'Classic Vellum', type: 'light', bg: '#faf6eb', fg: '#1c1917', accent: '#78350f' },
        { id: 'theme-scroll', name: 'Ancient Scroll', type: 'light', bg: '#ede0c8', fg: '#38220f', accent: '#9a3412' },
        { id: 'theme-clean-slate', name: 'Clean Slate', type: 'light', bg: '#ffffff', fg: '#0f172a', accent: '#2563eb' },
        { id: 'theme-tome', name: "Wizard's Tome", type: 'light', bg: '#f5efe6', fg: '#292524', accent: '#d97706' },
        { id: 'theme-astral-silver', name: 'Astral Silver', type: 'light', bg: '#f0f4f9', fg: '#0f172a', accent: '#1d4ed8' },
        { id: 'theme-elven-grove', name: 'Elven Grove', type: 'light', bg: '#f4f8f3', fg: '#142918', accent: '#15803d' },
        { id: 'theme-sunken-pearl', name: 'Sunken Pearl', type: 'light', bg: '#f0fdfa', fg: '#042f2e', accent: '#0f766e' },
        { id: 'theme-mythic-rose', name: 'Mythic Rose', type: 'light', bg: '#fff1f2', fg: '#4c0519', accent: '#be123c' },
        { id: 'theme-modern-dark', name: 'Modern Dark', type: 'dark', bg: '#0f172a', fg: '#f8fafc', accent: '#38bdf8' },
        { id: 'theme-obsidian', name: 'Obsidian Amber', type: 'dark', bg: '#18181b', fg: '#fafafa', accent: '#eab308' },
        { id: 'theme-golden-hour', name: 'Golden Hour', type: 'dark', bg: '#161922', fg: '#fef08a', accent: '#f59e0b' },
        { id: 'theme-midnight', name: 'Midnight Arcana', type: 'dark', bg: '#020617', fg: '#e2e8f0', accent: '#818cf8' },
        { id: 'theme-crimson', name: 'Crimson Blood', type: 'dark', bg: '#1c0707', fg: '#fecaca', accent: '#ef4444' },
        { id: 'theme-infernal', name: 'Infernal Abyss', type: 'dark', bg: '#180a0a', fg: '#fed7aa', accent: '#f97316' },
        { id: 'theme-emerald', name: 'Emerald Forest', type: 'dark', bg: '#051a0f', fg: '#d1fae5', accent: '#10b981' },
        { id: 'theme-cyberpunk', name: 'Cyber Neon', type: 'dark', bg: '#060813', fg: '#00f0ff', accent: '#ff007f' },
        { id: 'theme-royal', name: 'Royal Purple', type: 'dark', bg: '#150a21', fg: '#fae8ff', accent: '#d946ef' },
        { id: 'theme-abyssal', name: 'Abyssal Void', type: 'dark', bg: '#080808', fg: '#f5d0d0', accent: '#dc2626' },
        { id: 'theme-celestial', name: 'Celestial Gold', type: 'dark', bg: '#17120a', fg: '#fef08a', accent: '#eab308' },
        { id: 'theme-draconic', name: 'Draconic Scale', type: 'dark', bg: '#140c0c', fg: '#fed7aa', accent: '#dc2626' },
        { id: 'theme-underdark', name: 'Underdark Cavern', type: 'dark', bg: '#0f0f12', fg: '#e2e8f0', accent: '#a855f7' },
        { id: 'theme-frostburn', name: 'Frostburn Glacier', type: 'dark', bg: '#06151f', fg: '#e0f2fe', accent: '#38bdf8' },
        { id: 'theme-shadowfell', name: 'Shadowfell Mist', type: 'dark', bg: '#121316', fg: '#cbd5e1', accent: '#64748b' },
        { id: 'theme-solar', name: 'Solar Radiance', type: 'dark', bg: '#1c1507', fg: '#fef9c3', accent: '#f59e0b' },
        { id: 'theme-runic', name: 'Runic Stone', type: 'dark', bg: '#1c1917', fg: '#e7e5e4', accent: '#06b6d4' },
        { id: 'theme-leviathan', name: 'Leviathan Trench', type: 'dark', bg: '#03111b', fg: '#ecfeff', accent: '#06b6d4' },
        { id: 'theme-blood-moon', name: 'Blood Moon', type: 'dark', bg: '#140206', fg: '#ffe4e6', accent: '#e11d48' },
        { id: 'theme-spectral', name: 'Spectral Necropolis', type: 'dark', bg: '#04120e', fg: '#d1fae5', accent: '#10b981' },
        { id: 'theme-molten-forge', name: 'Molten Forge', type: 'dark', bg: '#160803', fg: '#ffedd5', accent: '#f97316' },
        { id: 'theme-tempest', name: 'Tempest Storm', type: 'dark', bg: '#080d1a', fg: '#e0e7ff', accent: '#6366f1' },
        { id: 'theme-eldritch-void', name: 'Eldritch Void', type: 'dark', bg: '#0d0417', fg: '#f5d0fe', accent: '#c026d3' },
        { id: 'theme-toxic-hive', name: 'Toxic Hive', type: 'dark', bg: '#0e1404', fg: '#ecfccb', accent: '#84cc16' }
    ];

    function renderThemeSwatches(filter = 'all') {
        if (!swatchContainer) return;
        swatchContainer.innerHTML = '';
        const currentTheme = settingThemeSelect ? settingThemeSelect.value : (localStorage.getItem('pf_creator_theme') || 'theme-parchment');

        const filtered = THEMES_METADATA.filter(t => filter === 'all' || t.type === filter);
        filtered.forEach(t => {
            const item = document.createElement('div');
            item.className = 'theme-swatch-item' + (t.id === currentTheme ? ' active' : '');
            item.dataset.theme = t.id;
            item.innerHTML = `
                <div class="theme-swatch-dots">
                    <span class="theme-dot" style="background: ${t.bg};" title="Background"></span>
                    <span class="theme-dot" style="background: ${t.accent};" title="Accent"></span>
                </div>
                <span>${t.name}</span>
            `;
            item.addEventListener('click', () => {
                if (settingThemeSelect) {
                    settingThemeSelect.value = t.id;
                    settingThemeSelect.dispatchEvent(new Event('change'));
                }
            });
            swatchContainer.appendChild(item);
        });
    }

    // Filter pill buttons
    document.querySelectorAll('.btn-theme-filter').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.btn-theme-filter').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            renderThemeSwatches(btn.dataset.filter);
        });
    });

    // Live Sample Preview updater
    function updateSamplePreview() {
        if (!settingPreviewSample) return;
        const font = settingFontSelect ? settingFontSelect.value : "'Inter', sans-serif";
        const size = settingSizeInput ? settingSizeInput.value : "14";
        const themeId = settingThemeSelect ? settingThemeSelect.value : (localStorage.getItem('pf_creator_theme') || 'theme-parchment');

        settingPreviewSample.style.fontFamily = font;
        settingPreviewSample.style.fontSize = `${size}px`;

        const tMeta = THEMES_METADATA.find(t => t.id === themeId);
        if (tMeta) {
            settingPreviewSample.style.background = tMeta.bg;
            settingPreviewSample.style.color = tMeta.fg;
            settingPreviewSample.style.borderColor = tMeta.accent;
        }

        if (settingSizeBadge) settingSizeBadge.textContent = `${size} px`;
        if (settingScaleBadge && settingScaleInput) settingScaleBadge.textContent = `${settingScaleInput.value}%`;

        // Update active swatch highlight
        document.querySelectorAll('.theme-swatch-item').forEach(el => {
            el.classList.toggle('active', el.dataset.theme === themeId);
        });
    }

    if (settingThemeSelect) {
        settingThemeSelect.addEventListener('change', () => {
            updateSamplePreview();
            const chosenTheme = settingThemeSelect.value;
            applyStatblockTheme(chosenTheme);
        });
    }

    if (settingFontSelect) {
        settingFontSelect.addEventListener('change', () => {
            updateSamplePreview();
            const font = settingFontSelect.value;
            if (statblockPaper) statblockPaper.style.fontFamily = font;
            localStorage.setItem('pf_creator_font', font);
        });
    }

    if (settingSizeInput) {
        settingSizeInput.addEventListener('input', () => {
            updateSamplePreview();
            const size = settingSizeInput.value;
            if (statblockPaper) {
                statblockPaper.style.fontSize = `${size}px`;
                statblockPaper.style.setProperty('--sb-base-font-size', `${size}px`);
                if (typeof paginateStatblock === 'function') paginateStatblock();
            }
            localStorage.setItem('pf_creator_font_size', size);
            document.querySelectorAll('.btn-size-preset').forEach(b => {
                b.classList.toggle('active', parseFloat(b.dataset.size) === parseFloat(size));
            });
        });
    }

    // Size preset buttons
    document.querySelectorAll('.btn-size-preset').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.btn-size-preset').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            const size = btn.dataset.size;
            if (settingSizeInput) {
                settingSizeInput.value = size;
                settingSizeInput.dispatchEvent(new Event('input'));
            }
        });
    });

    if (settingScaleInput) {
        settingScaleInput.addEventListener('input', () => {
            updateSamplePreview();
            const scale = settingScaleInput.value;
            applyZoom(parseInt(scale));
            localStorage.setItem('pf_creator_scale', scale);
        });
    }

    // Open & Close Modal
    function openSettingsModal() {
        const modal = settingsModal || document.getElementById('panel-settings-modal');
        if (!modal) return;
        const currentTheme = localStorage.getItem('pf_creator_theme') || 'theme-parchment';
        const currentFont = localStorage.getItem('pf_creator_font') || "'Inter', sans-serif";
        const currentSize = localStorage.getItem('pf_creator_font_size') || "14";
        const currentScale = localStorage.getItem('pf_creator_scale') || "100";

        const sTheme = settingThemeSelect || document.getElementById('setting-panel-theme');
        const sFont = settingFontSelect || document.getElementById('setting-panel-font');
        const sSize = settingSizeInput || document.getElementById('setting-panel-size');
        const sScale = settingScaleInput || document.getElementById('setting-panel-scale');

        if (sTheme) sTheme.value = currentTheme;
        if (sFont) sFont.value = currentFont;
        if (sSize) sSize.value = currentSize;
        if (sScale) sScale.value = currentScale;

        renderThemeSwatches('all');
        updateSamplePreview();
        modal.classList.add('active');
    }
    window.openSettingsModal = openSettingsModal;

    function closeSettingsModal() {
        const modal = settingsModal || document.getElementById('panel-settings-modal');
        if (modal) modal.classList.remove('active');
    }
    window.closeSettingsModal = closeSettingsModal;

    const allSettingsBtns = [
        document.getElementById('btn-settings-panel'),
        document.getElementById('btn-open-settings'),
        document.getElementById('mob-btn-settings')
    ].filter(Boolean);

    allSettingsBtns.forEach(btn => {
        btn.addEventListener('click', openSettingsModal);
    });

    if (btnCloseSettings) btnCloseSettings.addEventListener('click', closeSettingsModal);
    if (settingsModal) {
        settingsModal.addEventListener('click', (e) => {
            if (e.target === settingsModal) closeSettingsModal();
        });
    }

    if (btnApplySettings) {
        btnApplySettings.addEventListener('click', () => {
            closeSettingsModal();
            if (window.PathMonsterDBAuth && typeof window.PathMonsterDBAuth.showToast === 'function') {
                window.PathMonsterDBAuth.showToast('Display settings applied!', 'success');
            }
        });
    }

    if (btnResetSettings) {
        btnResetSettings.addEventListener('click', () => {
            if (confirm('Reset all appearance and font settings to default?')) {
                applyAppUiTheme('ui-dark');
                applyStatblockTheme('theme-parchment');
                if (settingFontSelect) settingFontSelect.value = "'Inter', sans-serif";
                if (settingSizeInput) settingSizeInput.value = '14';
                if (settingScaleInput) settingScaleInput.value = '100';

                localStorage.removeItem('pf_app_ui_theme');
                localStorage.removeItem('pf_creator_theme');
                localStorage.removeItem('pf_creator_font');
                localStorage.removeItem('pf_creator_font_size');
                localStorage.removeItem('pf_creator_scale');

                if (statblockPaper) {
                    statblockPaper.style.fontFamily = "'Inter', sans-serif";
                    statblockPaper.style.fontSize = "14px";
                    statblockPaper.style.setProperty('--sb-base-font-size', '14px');
                }
                applyZoom(100);
                if (window.PMDB && typeof window.PMDB.setUiScale === 'function') window.PMDB.setUiScale(100);
                if (window.PMDB && typeof window.PMDB.resetUiPrefs === 'function') window.PMDB.resetUiPrefs();
                updateSamplePreview();
                renderThemeSwatches('all');
            }
        });
    }

    // Restore saved font & size on page load
    try {
        const savedFont = localStorage.getItem('pf_creator_font');
        if (savedFont && statblockPaper) statblockPaper.style.fontFamily = savedFont;
        const savedSize = localStorage.getItem('pf_creator_font_size');
        if (savedSize && statblockPaper) {
            statblockPaper.style.fontSize = `${savedSize}px`;
            statblockPaper.style.setProperty('--sb-base-font-size', `${savedSize}px`);
        }
        const savedScale = localStorage.getItem('pf_creator_scale');
        if (savedScale) applyZoom(parseInt(savedScale));
    } catch (e) { }
});
