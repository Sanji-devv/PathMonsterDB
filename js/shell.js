/* ==========================================================================
   PathMonsterDB — Shell UI controller  (js/shell.js)
   --------------------------------------------------------------------------
   Pure UI glue for the "Forge" shell. It never computes monster math; it only
   reads form inputs and triggers the existing engine in script.js.

   Public extension API (use from any later-loaded script):

     PMDB.addCommand({ id, label, icon, group, title, hint, primary, onClick })
         Adds a button to the top command bar. `group` is an existing
         data-group ("sheet" | "save" | "export" | "data") or a new name, in
         which case a new group is created. Groups whose element is a
         .cmd-menu (e.g. "export") place the command inside the dropdown.

     PMDB.addRailTool({ id, label, icon, title, onClick })
         Adds a button to the editor rail "Tools" area (Creator page only).

     PMDB.registerTemplate({ id, name, kind, cr, summary, effects, status,
                             apply(), remove(), isApplied() })
         Adds a card to the Template Workshop. status: "live" | "planned".
         Live templates must provide apply/remove/isApplied.

     PMDB.refresh()  Re-reads the form and repaints the summary + workshop.
   ========================================================================== */
(function () {
    'use strict';

    const $ = (sel, root) => (root || document).querySelector(sel);
    const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

    /* ---------------------------------------------------------------------
       1. Command bar dropdown menus
       --------------------------------------------------------------------- */
    function closeMenus(except) {
        $$('.cmd-menu.open').forEach(menu => {
            if (menu === except) return;
            menu.classList.remove('open');
            const toggle = $('.cmd-menu-toggle', menu);
            if (toggle) toggle.setAttribute('aria-expanded', 'false');
        });
    }

    function initMenus() {
        document.addEventListener('click', e => {
            const toggle = e.target.closest('.cmd-menu-toggle');
            if (toggle) {
                const menu = toggle.closest('.cmd-menu');
                const willOpen = !menu.classList.contains('open');
                closeMenus(menu);
                menu.classList.toggle('open', willOpen);
                toggle.setAttribute('aria-expanded', String(willOpen));
                return;
            }
            // Clicking an item runs its own listener (bound by id elsewhere), then we close.
            if (e.target.closest('.cmd-menu-list .cmd')) {
                closeMenus();
                return;
            }
            if (!e.target.closest('.cmd-menu')) closeMenus();
        });
        document.addEventListener('keydown', e => {
            if (e.key === 'Escape') closeMenus();
        });
    }

    /* ---------------------------------------------------------------------
       2. Live creature summary in the editor header (Creator page)
       --------------------------------------------------------------------- */
    const val = id => {
        const el = document.getElementById(id);
        return el ? String(el.value || '').trim() : '';
    };

    function chip(text, cls) {
        const span = document.createElement('span');
        span.className = 'meta-chip' + (cls ? ' ' + cls : '');
        span.textContent = text;
        return span;
    }

    function paintSummary() {
        const titleEl = document.getElementById('shell-creature-name');
        const metaEl = document.getElementById('shell-creature-meta');
        const eyebrowEl = document.getElementById('shell-pane-eyebrow');
        if (!titleEl || !metaEl) return;

        const name = val('in-name');
        titleEl.textContent = name || 'Unnamed creature';
        titleEl.classList.toggle('is-empty', !name);

        // Only the applied-template chip is shown here (CR / XP / type live on the statblock).
        const chips = [];
        const applied = val('in-template-applied');
        if (applied) chips.push(chip(applied + (applied.includes(',') ? ' templates' : ' template'), 'meta-template'));
        metaEl.replaceChildren(...chips);

        if (eyebrowEl) {
            const active = $('.tabs-nav .tab-btn.active .tab-label');
            eyebrowEl.textContent = active ? active.textContent.trim() : 'Editor';
        }

        const tplBtn = $('.tab-btn[data-tab="tab-templates"]');
        if (tplBtn) tplBtn.classList.toggle('has-badge', !!applied);
    }

    /* ---------------------------------------------------------------------
       3. Template Workshop
       --------------------------------------------------------------------- */
    const templates = [];

    // Engine templates come from data/template.json (js/mechanics.js). They are
    // stored as a comma-separated list in #in-template-applied, which script.js
    // reads in updatePreview() and which is saved with the creature.
    const TE = () => window.PMDBTemplates;
    const appliedList = () => (TE() ? TE().parse(val('in-template-applied')) : []);

    function toast(msg) {
        const auth = window.PathMonsterDBAuth || window.PathGMAuth;
        if (auth && typeof auth.showToast === 'function') auth.showToast(msg, 'success');
    }

    function engineTemplate(name) {
        return {
            apply() {
                const res = TE().toggle(val('in-template-applied'), name);
                writeApplied(res.value);
                toast(res.replaced.length ? `${name} replaced ${res.replaced.join(', ')}.` : `${name} template applied.`);
            },
            remove() {
                writeApplied(TE().serialize(appliedList().filter(n => n !== name)));
                toast(`${name} template removed.`);
            },
            isApplied() { return appliedList().includes(name); }
        };
    }

    function writeApplied(value) {
        const applied = document.getElementById('in-template-applied');
        if (!applied) return;
        applied.value = value;
        // The engine ignores events from inside #tab-quick-creator, so we fire
        // from a sync input that lives in the Template Workshop pane instead.
        const sync = document.getElementById('tw-sync');
        if (sync) {
            sync.value = String(Date.now());
            sync.dispatchEvent(new Event('input', { bubbles: true }));
        }
        refresh();
    }

    // Kept for API compatibility: replace the whole applied list.
    function setEngineTemplate(value) { writeApplied(value); }

    function registerTemplate(def) {
        if (!def || !def.name) return;
        const id = def.id || def.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        const existing = templates.findIndex(t => t.id === id);
        const entry = Object.assign({ status: 'planned', kind: 'simple', effects: [] }, def, { id });
        if (existing >= 0) templates[existing] = entry; else templates.push(entry);
        renderWorkshop();
    }

    let workshopFilter = 'all';

    function renderWorkshop() {
        const grid = document.getElementById('tw-grid');
        if (!grid) return;
        const list = templates.filter(t => workshopFilter === 'all' || t.kind === workshopFilter);
        grid.replaceChildren(...list.map(t => {
            const card = document.createElement('article');
            const live = t.status === 'live' && typeof t.apply === 'function';
            const applied = live && typeof t.isApplied === 'function' && t.isApplied();
            card.className = 'tw-card' + (applied ? ' is-applied' : '') + (live ? '' : ' is-planned');

            const head = document.createElement('div');
            head.className = 'tw-card-head';
            const nm = document.createElement('span');
            nm.className = 'tw-card-name';
            nm.textContent = t.name;
            const tag = document.createElement('span');
            tag.className = 'tw-tag' + (live ? ' live' : '');
            tag.textContent = live ? (t.cr || 'Live') : 'Planned';
            head.append(nm, tag);

            const sum = document.createElement('p');
            sum.className = 'tw-card-sum';
            sum.textContent = t.summary || '';

            const fx = document.createElement('div');
            fx.className = 'tw-card-fx';
            (t.effects || []).forEach(e => {
                const s = document.createElement('span');
                s.className = 'tw-fx';
                s.textContent = e;
                fx.appendChild(s);
            });

            // Warn when applying would replace a template from the same exclusive group
            let note = null;
            if (live && !applied && t.group && TE()) {
                const clash = appliedList().filter(n => { const d = TE().find(n); return d && d.group === t.group; });
                if (clash.length) {
                    note = document.createElement('p');
                    note.className = 'tw-card-note';
                    note.textContent = `Replaces ${clash.join(', ')}`;
                }
            }

            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'cmd';
            if (!live) {
                btn.disabled = true;
                btn.textContent = 'Coming soon';
            } else if (applied) {
                btn.setAttribute('data-ico', 'check');
                btn.textContent = 'Applied — remove';
                btn.addEventListener('click', () => t.remove());
            } else {
                btn.setAttribute('data-ico', 'plus');
                btn.textContent = 'Apply template';
                btn.addEventListener('click', () => t.apply());
            }

            card.append(head, sum, fx);
            if (note) card.append(note);
            card.append(btn);
            return card;
        }));

        const activeBox = document.getElementById('tw-active');
        if (activeBox) {
            const current = TE() ? appliedList() : [];
            activeBox.classList.toggle('is-on', current.length > 0);
            activeBox.replaceChildren();
            const label = document.createElement('span');
            label.className = 'tw-active-label';
            if (current.length) {
                label.textContent = current.length > 1 ? 'Stacked templates' : 'Active template';
                const chips = document.createElement('span');
                chips.className = 'tw-active-chips';
                current.forEach(name => {
                    const c = document.createElement('button');
                    c.type = 'button';
                    c.className = 'tw-applied-chip';
                    c.title = `Remove ${name}`;
                    c.textContent = name;
                    c.addEventListener('click', () => engineTemplate(name).remove());
                    chips.appendChild(c);
                });
                const rm = document.createElement('button');
                rm.type = 'button';
                rm.className = 'cmd';
                rm.setAttribute('data-ico', 'x');
                rm.textContent = 'Clear all';
                rm.addEventListener('click', () => { writeApplied(''); toast('All templates removed.'); });
                activeBox.append(label, chips, rm);
            } else {
                label.textContent = 'No template applied — the statblock shows the base creature. Templates stack (e.g. Advanced + Zombie).';
                activeBox.append(label);
            }
        }
    }

    function initWorkshop() {
        const filter = document.getElementById('tw-filter');
        if (filter) {
            filter.addEventListener('click', e => {
                const c = e.target.closest('.tw-chip');
                if (!c) return;
                workshopFilter = c.getAttribute('data-kind') || 'all';
                $$('.tw-chip', filter).forEach(x => x.classList.toggle('active', x === c));
                renderWorkshop();
            });
        }

        // Every template in data/template.json becomes a live card.
        if (TE() && TE().ready) {
            TE().ready.then(defs => {
                defs.forEach(d => registerTemplate(Object.assign({
                    id: d.id, name: d.name, kind: d.kind || 'simple', status: 'live',
                    cr: d.crLabel, summary: d.summary, effects: d.effects || [], group: d.group
                }, engineTemplate(d.name))));
                refresh();
            });
        }
    }

    /* ---------------------------------------------------------------------
       4. Extension API
       --------------------------------------------------------------------- */
    function addCommand(opts) {
        const bar = document.getElementById('cmdbar');
        if (!bar || !opts || !opts.label) return null;
        const groupName = opts.group || 'tools';
        let group = $(`.cmd-group[data-group="${groupName}"]`, bar);
        if (!group) {
            group = document.createElement('div');
            group.className = 'cmd-group';
            group.setAttribute('data-group', groupName);
            bar.appendChild(group);
        }
        const host = group.classList.contains('cmd-menu') ? ($('.cmd-menu-list', group) || group) : group;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cmd' + (opts.primary ? ' cmd-primary' : '');
        if (opts.id) btn.id = opts.id;
        if (opts.icon) btn.setAttribute('data-ico', opts.icon);
        if (opts.hint) btn.setAttribute('data-hint', opts.hint);
        if (opts.title) btn.title = opts.title;
        if (host !== group) btn.setAttribute('role', 'menuitem');
        btn.textContent = opts.label;
        if (typeof opts.onClick === 'function') btn.addEventListener('click', opts.onClick);
        host.appendChild(btn);
        return btn;
    }

    function addRailTool(opts) {
        const slot = document.getElementById('rail-tools-slot');
        if (!slot || !opts || !opts.label) return null;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'tab-btn rail-tool';
        if (opts.id) btn.id = opts.id;
        btn.setAttribute('data-ico', opts.icon || 'bolt');
        btn.title = opts.title || opts.label;
        const label = document.createElement('span');
        label.className = 'tab-label';
        label.textContent = opts.label;
        btn.appendChild(label);
        if (typeof opts.onClick === 'function') btn.addEventListener('click', opts.onClick);
        slot.appendChild(btn);
        return btn;
    }

    /* ---------------------------------------------------------------------
       5. Interface size (Settings > Interface Size)
       The whole app is scaled with CSS `zoom` on <html>, driven by the
       --ui-zoom variable (the <head> script sets it before first paint).
       Viewport units in the CSS are written as calc(Nvh / var(--ui-zoom, 1))
       so full-height layouts still fit the window at any scale.
       --------------------------------------------------------------------- */
    const UI_SCALE_KEY = 'pf_ui_scale';
    const UI_MIN = 80, UI_MAX = 160, UI_STEP = 5;
    const zoomSupported = !!(window.CSS && CSS.supports && CSS.supports('zoom', '1.1'));

    function clampScale(v) {
        const n = Math.round(Number(v) / UI_STEP) * UI_STEP;
        return Number.isFinite(n) ? Math.min(UI_MAX, Math.max(UI_MIN, n)) : 100;
    }

    function getUiScale() {
        try { return clampScale(parseFloat(localStorage.getItem(UI_SCALE_KEY)) || 100); } catch (e) { return 100; }
    }

    function applyUiZoom(scale) {
        const root = document.documentElement;
        if (!zoomSupported || scale === 100) root.style.removeProperty('--ui-zoom');
        else root.style.setProperty('--ui-zoom', String(scale / 100));
    }

    function setUiScale(value) {
        const scale = clampScale(value);
        applyUiZoom(scale);
        try {
            if (scale === 100) localStorage.removeItem(UI_SCALE_KEY);
            else localStorage.setItem(UI_SCALE_KEY, String(scale));
        } catch (e) { /* storage unavailable: still applied for this page */ }
        syncUiScaleControls(scale);
        // Layout code (preview fit, drawers) listens for resize
        window.dispatchEvent(new Event('resize'));
        return scale;
    }

    function syncUiScaleControls(scale) {
        const range = document.getElementById('setting-ui-scale');
        if (range) range.value = String(scale);
        const badge = document.getElementById('setting-ui-scale-badge');
        if (badge) badge.textContent = `${scale}%`;
        $$('.btn-ui-scale-preset').forEach(b => b.classList.toggle('active', Number(b.dataset.scale) === scale));
    }

    function initUiScale() {
        const range = document.getElementById('setting-ui-scale');
        if (range) {
            range.min = String(UI_MIN); range.max = String(UI_MAX); range.step = String(UI_STEP);
            // apply on release so the slider doesn't jump under the cursor while dragging
            range.addEventListener('input', () => syncUiScaleControls(clampScale(range.value)));
            range.addEventListener('change', () => setUiScale(range.value));
        }
        $$('.btn-ui-scale-preset').forEach(b => b.addEventListener('click', () => setUiScale(b.dataset.scale)));
        const down = document.getElementById('btn-ui-scale-down');
        const up = document.getElementById('btn-ui-scale-up');
        if (down) down.addEventListener('click', () => setUiScale(getUiScale() - UI_STEP));
        if (up) up.addEventListener('click', () => setUiScale(getUiScale() + UI_STEP));
        if (!zoomSupported) {
            const group = $('.ui-scale-group');
            if (group) group.classList.add('is-unsupported');
        }
        syncUiScaleControls(getUiScale());
    }

    /* ---------------------------------------------------------------------
       5b. UI preferences (Settings modal) — accent, density, motion,
       editor width, bestiary columns/header. Stored together in
       localStorage `pf_ui_prefs` (only non-default values) and mirrored
       as data-ui-<key> attributes on <html>; shell.css does the rest.
       --------------------------------------------------------------------- */
    const PREFS_KEY = 'pf_ui_prefs';
    const PREF_DEFAULTS = { accent: 'brass', density: 'comfortable', motion: 'full', editor: 'normal', cols: 'auto', hero: 'show' };
    const PREF_VALUES = {
        accent: ['brass', 'emerald', 'sapphire', 'crimson', 'violet', 'frost', 'ember'],
        density: ['comfortable', 'compact'],
        motion: ['full', 'reduced'],
        editor: ['narrow', 'normal', 'wide'],
        cols: ['auto', '1', '2', '3', '4'],
        hero: ['show', 'hide']
    };

    function readPrefs() {
        let stored = {};
        try { stored = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') || {}; } catch (e) { stored = {}; }
        const prefs = {};
        Object.keys(PREF_DEFAULTS).forEach(k => {
            const v = String(stored[k]);
            prefs[k] = PREF_VALUES[k].includes(v) ? v : PREF_DEFAULTS[k];
        });
        return prefs;
    }

    function applyPrefs(prefs) {
        const root = document.documentElement;
        Object.keys(PREF_DEFAULTS).forEach(k => {
            if (prefs[k] === PREF_DEFAULTS[k]) root.removeAttribute('data-ui-' + k);
            else root.setAttribute('data-ui-' + k, prefs[k]);
        });
    }

    function writePrefs(prefs) {
        const changed = {};
        Object.keys(prefs).forEach(k => { if (prefs[k] !== PREF_DEFAULTS[k]) changed[k] = prefs[k]; });
        try {
            if (Object.keys(changed).length) localStorage.setItem(PREFS_KEY, JSON.stringify(changed));
            else localStorage.removeItem(PREFS_KEY);
        } catch (e) { /* storage unavailable: applied for this page only */ }
    }

    function setPref(key, value) {
        if (!PREF_VALUES[key] || !PREF_VALUES[key].includes(String(value))) return;
        const prefs = readPrefs();
        prefs[key] = String(value);
        writePrefs(prefs);
        applyPrefs(prefs);
        syncPrefControls(prefs);
        // density / editor width change the header and panel geometry
        window.dispatchEvent(new Event('resize'));
    }

    function resetUiPrefs() {
        try { localStorage.removeItem(PREFS_KEY); } catch (e) { /* ignore */ }
        const prefs = Object.assign({}, PREF_DEFAULTS);
        applyPrefs(prefs);
        syncPrefControls(prefs);
        window.dispatchEvent(new Event('resize'));
    }

    function syncPrefControls(prefs) {
        prefs = prefs || readPrefs();
        $$('#panel-settings-modal .sx-accent').forEach(b => {
            const on = b.dataset.accent === prefs.accent;
            b.classList.toggle('active', on);
            b.setAttribute('aria-checked', String(on));
        });
        $$('#panel-settings-modal .sx-opt[data-pref]').forEach(b => {
            const on = prefs[b.dataset.pref] === b.dataset.value;
            b.classList.toggle('active', on);
            b.setAttribute('aria-pressed', String(on));
        });
        $$('#panel-settings-modal input[type="checkbox"][data-pref]').forEach(input => {
            input.checked = prefs[input.dataset.pref] === input.dataset.on;
        });
    }

    function initPrefs() {
        $$('#panel-settings-modal .sx-accent').forEach(b => b.addEventListener('click', () => setPref('accent', b.dataset.accent)));
        $$('#panel-settings-modal .sx-opt[data-pref]').forEach(b => b.addEventListener('click', () => setPref(b.dataset.pref, b.dataset.value)));
        $$('#panel-settings-modal input[type="checkbox"][data-pref]').forEach(input => {
            input.addEventListener('change', () => setPref(input.dataset.pref, input.checked ? input.dataset.on : input.dataset.off));
        });
        const prefs = readPrefs();
        applyPrefs(prefs);
        syncPrefControls(prefs);
    }

    // Settings modal: sidebar navigation + scroll highlighting, Esc to close,
    // re-sync controls each time it opens (pages open it by adding .active).
    function initSettingsModal() {
        const modal = document.getElementById('panel-settings-modal');
        const body = modal && $('.sx-body', modal);
        if (!modal || !body) return;
        const navBtns = $$('.sx-nav-btn', modal);
        const visibleSections = () => navBtns
            .map(b => document.getElementById(b.dataset.target))
            .filter(s => s && s.offsetParent !== null);

        const setActive = id => navBtns.forEach(b => b.classList.toggle('active', b.dataset.target === id));

        // A clicked section stays highlighted while the smooth scroll runs (and
        // when it is too close to the bottom to reach the top of the list).
        let pinnedUntil = 0;
        navBtns.forEach(b => b.addEventListener('click', () => {
            const sec = document.getElementById(b.dataset.target);
            if (!sec) return;
            pinnedUntil = performance.now() + 900;
            setActive(b.dataset.target);
            body.scrollTo({ top: Math.max(0, sec.offsetTop - 4), behavior: document.documentElement.getAttribute('data-ui-motion') === 'reduced' ? 'auto' : 'smooth' });
        }));

        let spyRaf = 0;
        body.addEventListener('scroll', () => {
            if (spyRaf) return;
            spyRaf = requestAnimationFrame(() => {
                spyRaf = 0;
                if (performance.now() < pinnedUntil) return;
                const secs = visibleSections();
                if (!secs.length) return;
                const atBottom = body.scrollTop + body.clientHeight >= body.scrollHeight - 4;
                let current = secs[0];
                secs.forEach(s => { if (s.offsetTop - body.scrollTop <= 60) current = s; });
                setActive((atBottom ? secs[secs.length - 1] : current).id);
            });
        }, { passive: true });

        document.addEventListener('keydown', e => {
            if (e.key === 'Escape' && modal.classList.contains('active') && typeof window.closeSettingsModal === 'function') {
                window.closeSettingsModal();
            }
        });

        if ('MutationObserver' in window) {
            let wasOpen = modal.classList.contains('active');
            new MutationObserver(() => {
                const open = modal.classList.contains('active');
                if (open && !wasOpen) {
                    syncPrefControls();
                    syncUiScaleControls(getUiScale());
                    body.scrollTop = 0;
                    setActive(navBtns.length ? navBtns[0].dataset.target : '');
                }
                wasOpen = open;
            }).observe(modal, { attributes: true, attributeFilter: ['class'] });
        }
    }

    // Media queries see the real window, not the zoomed one, so the top bar
    // compacts itself by measuring: each level is tried until everything fits.
    //   hdr-c1: hide brand subtitle, group labels, long labels
    //   hdr-c2: command buttons + sign-in become icon-only
    //   hdr-c3: hide the brand name, nav pills icon-only
    const HDR_LEVELS = ['hdr-c1', 'hdr-c2', 'hdr-c3'];
    let fitRaf = 0;
    function fitHeader() {
        const header = $('.app-header');
        const left = header && $('.header-left', header);
        const right = header && $('.header-right', header);
        if (!left || !right) return;
        header.classList.remove(...HDR_LEVELS);
        const cs = getComputedStyle(header);
        const room = () => header.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - (parseFloat(cs.columnGap) || 16);
        for (const level of HDR_LEVELS) {
            if (left.scrollWidth + right.scrollWidth <= room()) break;
            header.classList.add(level);
        }
    }
    function scheduleFitHeader() {
        if (fitRaf) return;
        fitRaf = requestAnimationFrame(() => { fitRaf = 0; fitHeader(); });
    }
    function initHeaderFit() {
        window.addEventListener('resize', scheduleFitHeader);
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(scheduleFitHeader);
        // the auth area re-renders after sign-in / sign-out
        const right = $('.app-header .header-right');
        if (right && 'MutationObserver' in window) {
            new MutationObserver(scheduleFitHeader).observe(right, { childList: true, subtree: true });
        }
        scheduleFitHeader();
    }

    // Exports (PNG / PDF) must render at 100%: drop the zoom while html2canvas
    // runs and restore it once the last capture finishes. A setter catches the
    // library even when script.js / database.js lazy-load it later.
    (function guardCaptures() {
        let inner = window.html2canvas;
        let active = 0, restoreTimer = 0, savedZoom = '';
        function wrapped(...args) {
            const root = document.documentElement;
            clearTimeout(restoreTimer);
            if (active++ === 0) {
                savedZoom = root.style.getPropertyValue('--ui-zoom');
                if (savedZoom) root.style.removeProperty('--ui-zoom');
            }
            const done = () => {
                if (--active === 0 && savedZoom) {
                    // small delay so multi-page exports don't flicker between pages
                    restoreTimer = setTimeout(() => {
                        if (active === 0) root.style.setProperty('--ui-zoom', savedZoom);
                    }, 250);
                }
            };
            let result;
            try { result = inner.apply(this, args); } catch (e) { done(); throw e; }
            return Promise.resolve(result).finally(done);
        }
        try {
            Object.defineProperty(window, 'html2canvas', {
                configurable: true,
                get() { return typeof inner === 'function' ? wrapped : inner; },
                set(v) { inner = v; }
            });
        } catch (e) { /* non-configurable: leave exports as they were */ }
    })();

    /* ---------------------------------------------------------------------
       6. Boot
       --------------------------------------------------------------------- */
    let raf = 0;
    function refresh() {
        if (raf) return;
        raf = requestAnimationFrame(() => {
            raf = 0;
            paintSummary();
            renderWorkshop();
        });
    }

    window.PMDB = Object.assign(window.PMDB || {}, {
        addCommand, addRailTool, registerTemplate, refresh,
        templates: () => templates.slice(),
        getUiScale, setUiScale,
        getUiPrefs: readPrefs, setUiPref: setPref, resetUiPrefs
    });

    document.addEventListener('DOMContentLoaded', () => {
        initUiScale();
        initPrefs();
        initSettingsModal();
        initHeaderFit();
        initMenus();
        initWorkshop();

        const panel = document.getElementById('controls-panel');
        if (panel) {
            panel.addEventListener('input', refresh);
            panel.addEventListener('change', refresh);
            panel.addEventListener('click', e => { if (e.target.closest('.tab-btn, .type-toggle-btn')) refresh(); });
        }
        // Loading a monster / JSON / new sheet sets values without firing input
        // events, but the statblock always re-renders — watch it to stay in sync.
        const paper = document.getElementById('statblock-paper');
        if (paper && 'MutationObserver' in window) {
            new MutationObserver(refresh).observe(paper, { childList: true, subtree: true, characterData: true });
        }
        refresh();
    });
})();
