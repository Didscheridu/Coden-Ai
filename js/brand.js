/* js/brand.js – Coden × Aurelius.
   Beim Öffnen der Seite läuft die Split-Animation (Markup #brand-splash in index.html), danach wählt man
   Coden (Design, Code & Apps) oder Aurelius (Schule, Lernen & Texte, Gold-Schwarz).
   Klassisches Skript (kein Modul): läuft sofort nach dem Splash-Markup, also vor app.js.
   API: window.CodenBrand = { get, set, name, open, onChange } */
(function () {
    'use strict';

    var KEY = 'coden_brand';
    var BRANDS = {
        coden: {
            name: 'Coden', full: 'Coden AI', title: 'Coden AI',
            icon: './images/coden_logo.jpg', iconType: 'image/jpeg',
            placeholder: "Nachricht an Coden … ('/' für Befehle)"
        },
        aurelius: {
            name: 'Aurelius', full: 'Aurelius', title: 'Aurelius · Coden × Aurelius',
            icon: './images/aurelius-icon.svg', iconType: 'image/svg+xml',
            placeholder: "Frag Aurelius … ('/' für Befehle)"
        }
    };
    // Bereiche, die nur zu einer Marke gehören (beim Wechsel geht es dann zurück in den Chat)
    var ONLY = { coden: ['apps', 'design', 'buddy'], aurelius: ['lernen', 'humanizer', 'research', 'morgenbrief'] };
    var listeners = [];
    var root = document.documentElement;

    function read() { try { var b = localStorage.getItem(KEY); return BRANDS[b] ? b : null; } catch (_) { return null; } }
    function get() { return BRANDS[root.dataset.brand] ? root.dataset.brand : (read() || 'coden'); }

    function setText(sel, text) { document.querySelectorAll(sel).forEach(function (el) { el.textContent = text; }); }

    function apply(b) {
        var B = BRANDS[b] || BRANDS.coden;
        root.dataset.brand = b;
        // Aurelius ist immer Gold auf Schwarz; Coden behält das gewählte Hell/Dunkel
        var theme = 'dark';
        if (b !== 'aurelius') { try { theme = localStorage.getItem('coden_theme') || 'dark'; } catch (_) {} }
        root.dataset.theme = theme;
        var meta = document.getElementById('meta-theme-color');
        if (meta) meta.content = b === 'aurelius' ? '#070605' : (theme === 'light' ? '#FFFFFF' : '#1C1C1F');

        document.title = B.title;
        var icon = document.querySelector('link[rel="icon"]');
        if (icon) { icon.href = B.icon; icon.type = B.iconType; }
        var apple = document.querySelector('meta[name="apple-mobile-web-app-title"]');
        if (apple) apple.content = B.name;

        setText('[data-brand-name]', B.name);
        setText('[data-brand-full]', B.full);
        var input = document.getElementById('main-input');
        if (input && (!input.placeholder || /^(Nachricht an|Frag) (Coden|Aurelius)/.test(input.placeholder))) input.placeholder = B.placeholder;
        var plan = document.getElementById('uc-plan');
        if (plan && plan.textContent !== 'Owner') plan.textContent = B.name;
        var sw = document.getElementById('um-brand-label');
        if (sw) sw.textContent = b === 'aurelius' ? 'Zu Coden wechseln' : 'Zu Aurelius wechseln';

        listeners.forEach(function (fn) { try { fn(b); } catch (_) {} });
    }

    function routeName() { return (location.hash.replace(/^#\/?/, '').split(/[/?]/)[0] || 'chat'); }
    // Bereiche der anderen Marke sind gesperrt: zurück in den Chat
    function guardRoute() {
        var other = get() === 'aurelius' ? 'coden' : 'aurelius';
        if (ONLY[other].indexOf(routeName()) !== -1) { location.hash = '#/chat'; return true; }
        return false;
    }

    function set(b, opts) {
        if (!BRANDS[b]) return;
        var changed = get() !== b;
        try { localStorage.setItem(KEY, b); } catch (_) {}
        var run = function () {
            apply(b);
            rebrandAll();
            guardRoute();
            try { document.dispatchEvent(new CustomEvent('coden:brand', { detail: b })); } catch (_) {}
        };
        // Weicher Übergang zwischen den beiden Welten (View Transitions, sonst Überblenden per CSS)
        if (changed && !(opts && opts.instant) && !reduced && document.startViewTransition) {
            try { document.startViewTransition(run); return; } catch (_) {}
        }
        if (changed && !(opts && opts.instant) && !reduced) {
            root.classList.add('brand-fading');
            setTimeout(function () { root.classList.remove('brand-fading'); }, 700);
        }
        run();
    }

    // ---------- Texte: In Aurelius heißt alles „Aurelius“ statt „Coden“ ----------
    // Ersetzt in der Oberfläche (Menüs, Popups, Hinweise, Modellnamen, Platzhalter, Tooltips) „Coden“ durch „Aurelius“.
    // Nicht angefasst werden Chat-Inhalte, Code, Eingaben, die Auswahl selbst und Chat-Titel. Beim Wechsel zurück wird alles
    // wiederhergestellt.
    var SKIP = '#brand-splash, [data-brand-only], [data-no-brand], .answer, .user-message .content, .md, pre, code, textarea, [contenteditable="true"], script, style, .sb-chat, iframe, svg, .bf-view, .tool-step';  // Morgenbrief & Werkzeug-Schritte nennen Coden absichtlich (Schwester-KI)
    var ATTRS = ['placeholder', 'title', 'aria-label'];
    var touchedText = new Map(); // Textknoten -> Original
    var touchedAttr = new Map(); // Element -> { attr: Original }
    function brandText(str) {
        if (!str || str.indexOf('Coden') === -1 || str.indexOf('×') !== -1) return str;
        return str.replace(/\bCoden AI\b/g, 'Aurelius').replace(/\bCoden(?![.\w])/g, 'Aurelius');
    }
    function skipEl(el) { return !el || (el.closest && el.closest(SKIP)); }
    function fixText(node) {
        var v = node.nodeValue;
        if (!v || v.indexOf('Coden') === -1) return;
        if (skipEl(node.parentElement)) return;
        var nv = brandText(v);
        if (nv === v) return;
        touchedText.set(node, v);
        node.nodeValue = nv;
    }
    function fixAttrs(el) {
        for (var i = 0; i < ATTRS.length; i++) {
            var a = ATTRS[i], v = el.getAttribute && el.getAttribute(a);
            if (!v || v.indexOf('Coden') === -1) continue;
            var nv = brandText(v);
            if (nv === v) continue;
            var rec = touchedAttr.get(el) || {}; rec[a] = v; touchedAttr.set(el, rec);
            el.setAttribute(a, nv);
        }
    }
    function scan(rootNode) {
        if (!rootNode || get() !== 'aurelius') return;
        if (rootNode.nodeType === 3) { fixText(rootNode); return; }
        if (rootNode.nodeType !== 1 || skipEl(rootNode)) return;
        fixAttrs(rootNode);
        var w = document.createTreeWalker(rootNode, 5 /* ELEMENT | TEXT */, {
            acceptNode: function (n) {
                if (n.nodeType === 1) return n.matches(SKIP) ? 2 /* REJECT */ : 1;
                return n.nodeValue && n.nodeValue.indexOf('Coden') !== -1 ? 1 : 3 /* SKIP */;
            }
        });
        var n;
        while ((n = w.nextNode())) { if (n.nodeType === 3) fixText(n); else fixAttrs(n); }
    }
    function restoreAll() {
        touchedText.forEach(function (orig, node) { if (node.isConnected && node.nodeValue === brandText(orig)) node.nodeValue = orig; });
        touchedAttr.forEach(function (rec, el) { if (!el.isConnected) return; Object.keys(rec).forEach(function (a) { if (el.getAttribute(a) === brandText(rec[a])) el.setAttribute(a, rec[a]); }); });
        touchedText.clear(); touchedAttr.clear();
    }
    function rebrandAll() {
        if (get() === 'aurelius') { if (document.body) scan(document.body); }
        else restoreAll();
    }
    var observer = null;
    function startObserver() {
        if (observer || !window.MutationObserver || !document.body) return;
        observer = new MutationObserver(function (list) {
            if (get() !== 'aurelius') return;
            for (var i = 0; i < list.length; i++) {
                var m = list[i];
                if (m.type === 'childList') { for (var j = 0; j < m.addedNodes.length; j++) scan(m.addedNodes[j]); }
                else if (m.type === 'characterData') fixText(m.target);
                else if (m.type === 'attributes' && !skipEl(m.target)) fixAttrs(m.target);
            }
            // aufräumen, damit die Liste nicht wächst
            if (touchedText.size > 4000) touchedText.forEach(function (_, k) { if (!k.isConnected) touchedText.delete(k); });
        });
        observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    }

    // ---------- Splash ----------
    var splash = document.getElementById('brand-splash');
    var timers = [];
    function later(fn, ms) { timers.push(setTimeout(fn, ms)); }
    function clearTimers() { timers.forEach(clearTimeout); timers = []; }
    var reduced = false;
    try { reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) {}

    function sides() { return splash ? splash.querySelectorAll('.bs-side') : []; }
    function markLast() {
        var last = read();
        Array.prototype.forEach.call(sides(), function (s) { s.classList.toggle('is-last', !!last && s.dataset.pick === last); });
    }
    function focusDefault() {
        var last = read() || 'coden';
        var el = splash && splash.querySelector('.bs-side[data-pick="' + last + '"]');
        if (el) { try { el.focus({ preventScroll: true }); } catch (_) { el.focus(); } }
    }
    function toChoose() {
        if (!splash || splash.dataset.stage === 'choose' || splash.dataset.stage === 'leave') return;
        clearTimers();
        splash.dataset.stage = 'choose';
        focusDefault();
        // Einflug-Animationen danach entfernen, damit Hover-Effekte greifen
        later(function () { splash.classList.remove('bs-fresh'); }, 1400);
    }
    // Wohin fliegen die Emblem-Hälften? Genau auf das Logo ihrer Seite (Layout steht schon, nur abgeschnitten)
    function measureFlight() {
        try {
            var em = splash.querySelector('.bs-emblem').getBoundingClientRect();
            [['c', '.bs-coden .bs-logo'], ['a', '.bs-aurelius .bs-logo']].forEach(function (p) {
                var r = splash.querySelector(p[1]).getBoundingClientRect();
                if (!r.width || !em.width) return;
                splash.style.setProperty('--bs-' + p[0] + 'x', Math.round(r.left + r.width / 2 - (em.left + em.width / 2)) + 'px');
                splash.style.setProperty('--bs-' + p[0] + 'y', Math.round(r.top + r.height / 2 - (em.top + em.height / 2)) + 'px');
                splash.style.setProperty('--bs-' + p[0] + 's', (r.width / em.width).toFixed(3));
            });
        } catch (_) {}
    }
    function toSplit() {
        if (!splash || splash.dataset.stage !== 'intro') return;
        measureFlight();
        splash.dataset.stage = 'split';
        later(toChoose, 1250);
    }

    function pick(b) {
        if (!splash || splash.dataset.stage === 'leave' || !BRANDS[b]) return;
        clearTimers();
        var el = splash.querySelector('.bs-side[data-pick="' + b + '"]');
        splash.classList.remove('bs-fresh');
        Array.prototype.forEach.call(sides(), function (s) { s.classList.toggle('picked', s === el); });
        splash.dataset.stage = 'leave';
        set(b, { instant: true }); // der Splash deckt den Wechsel ab
        later(function () { splash.classList.add('bs-out'); }, reduced ? 0 : 520);
        later(function () { close(); }, reduced ? 200 : 1080);
    }

    function close() {
        if (!splash) return;
        clearTimers();
        splash.hidden = true;
        splash.classList.remove('bs-out', 'bs-reopen', 'bs-fresh');
        Array.prototype.forEach.call(sides(), function (s) { s.classList.remove('picked'); });
        document.body.classList.remove('bs-open');
        try { document.getElementById('main-input')?.focus({ preventScroll: true }); } catch (_) {}
    }

    // Aus der App heraus erneut öffnen (ohne Intro)
    function open() {
        if (!splash) return;
        clearTimers();
        splash.classList.remove('bs-out', 'bs-fresh');
        splash.classList.add('bs-reopen');
        splash.hidden = false;
        splash.dataset.stage = 'choose';
        document.body.classList.add('bs-open');
        markLast();
        focusDefault();
    }

    function onKey(e) {
        if (!splash || splash.hidden) return;
        var st = splash.dataset.stage;
        if (st === 'leave') return;
        var k = e.key;
        if (st === 'intro' || st === 'split') {
            if (k === 'c' || k === 'C') { e.preventDefault(); pick('coden'); return; }
            if (k === 'a' || k === 'A') { e.preventDefault(); pick('aurelius'); return; }
            toChoose(); return;
        }
        if (k === 'ArrowLeft' || k === 'ArrowUp' || k === 'ArrowRight' || k === 'ArrowDown' || k === 'Tab') splash.classList.add('bs-kb');
        if (k === 'ArrowLeft' || k === 'ArrowUp') { e.preventDefault(); splash.querySelector('.bs-coden')?.focus(); }
        else if (k === 'ArrowRight' || k === 'ArrowDown') { e.preventDefault(); splash.querySelector('.bs-aurelius')?.focus(); }
        else if (k === 'c' || k === 'C') { e.preventDefault(); pick('coden'); }
        else if (k === 'a' || k === 'A') { e.preventDefault(); pick('aurelius'); }
        else if (k === 'Escape' && splash.classList.contains('bs-reopen')) { e.preventDefault(); close(); }
    }

    function initSplash() {
        if (!splash) return;
        markLast();
        Array.prototype.forEach.call(sides(), function (s) {
            s.addEventListener('click', function () {
                if (splash.dataset.stage === 'intro') { toChoose(); return; }
                pick(s.dataset.pick);
            });
        });
        // Maus bewegt → Tastatur-Hervorhebung aus (sonst wären beide Seiten gleichzeitig „groß“)
        splash.addEventListener('pointermove', function () { splash.classList.remove('bs-kb'); }, { passive: true });
        // Klick ins Intro überspringt die Animation
        splash.addEventListener('pointerdown', function (e) {
            if (splash.dataset.stage === 'intro' && !e.target.closest('.bs-side')) toChoose();
        });
        document.addEventListener('keydown', onKey, true);
        document.body.classList.add('bs-open');
        if (reduced) { splash.dataset.stage = 'choose'; focusDefault(); return; }
        splash.classList.add('bs-fresh');
        splash.dataset.stage = 'intro';
        later(toSplit, 1500);
    }

    // Marke sofort anwenden (verhindert Aufblitzen), Splash starten
    apply(read() || 'coden');
    initSplash();

    // Nach dem Laden noch einmal anwenden: spätere Skripte setzen Titel/Theme-Farbe zurück
    function reapply() { apply(get()); rebrandAll(); startObserver(); guardRoute(); }
    window.addEventListener('hashchange', guardRoute);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', reapply);
    else reapply();
    window.addEventListener('load', reapply);

    // Menüpunkt „Zu Aurelius/Coden wechseln“ im Konto-Menü
    document.addEventListener('click', function (e) {
        var t = e.target && e.target.closest && e.target.closest('#um-brand, [data-brand-switch]');
        if (!t) return;
        e.preventDefault();
        document.getElementById('user-menu')?.classList.add('hidden');
        open();
    });

    window.CodenBrand = {
        get: get,
        set: set,
        name: function () { return BRANDS[get()].name; },
        text: function (str) { return get() === 'aurelius' ? brandText(String(str == null ? '' : str)) : str; },
        open: open,
        close: close,
        onChange: function (fn) { if (typeof fn === 'function') listeners.push(fn); }
    };
})();
