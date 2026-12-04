// js/apps/studio-canvas.js – Interaktiver Multi-Seiten-Canvas für den App-Builder (Zoom, Pan, Karten anordnen, Referenzen, Seiten-Übersicht)
import { h, icon, copy } from './dom.js';
import { toast } from '../toast.js';
import { promptBox, modal } from './dialogs.js';

const STORAGE_PREFIX = 'coden_canvas_v1_';

function friendlyPageLabel(filename, html = '') {
    const clean = String(filename || '').replace(/^\.?\//, '');
    const titleMatch = String(html || '').match(/<title[^>]*>([^<]+)<\/title>/i);
    const title = titleMatch ? titleMatch[1].trim() : '';
    if (clean === 'index.html') return 'Startseite';
    const base = clean.replace(/\.html?$/i, '').replace(/[-_]+/g, ' ');
    if (title && title.length <= 28 && !/^neue app$/i.test(title)) return title;
    return base.charAt(0).toUpperCase() + base.slice(1);
}

// Extrahiert bis zu 6 virtuelle Ansichten/Sektionen, falls eine App als Single-Page-App nur aus index.html besteht
function detectVirtualRoutes(files) {
    const html = String(files['index.html'] || '');
    const appJs = String(files['app.js'] || '');
    const combined = html + '\n' + appJs;
    const found = [];
    const seen = new Set(['startseite', 'home', 'index']);
    const pushLabel = (raw, routeHint) => {
        const label = String(raw || '').replace(/<[^>]+>/g, '').trim();
        const key = label.toLowerCase();
        if (!label || label.length > 26 || seen.has(key)) return;
        seen.add(key);
        found.push({ label, routeHint });
    };
    for (const m of html.matchAll(/data-(?:page|tab|view|route)=["']([a-z0-9_-]{2,24})["'][^>]*>([^<]{2,26})</gi)) {
        pushLabel(m[2], m[1]);
    }
    for (const m of combined.matchAll(/href=["']#\/?([a-z0-9_-]{2,24})["'][^>]*>([^<]{2,26})</gi)) {
        pushLabel(m[2], '#' + m[1]);
    }
    for (const m of html.matchAll(/<section\b[^>]*id=["']([a-z0-9_-]{2,24})["'][^>]*>/gi)) {
        const id = m[1];
        if (/hero|footer|top|nav|modal/i.test(id)) continue;
        pushLabel(id.charAt(0).toUpperCase() + id.slice(1).replace(/[-_]+/g, ' '), '#' + id);
    }
    return found.slice(0, 5);
}

export function createPageCanvas({
    appId,
    getApp,
    getFiles,
    getBuiltBundle,
    getSnapshot,
    onEditPage,
    onCreatePage,
    onAttachReference
}) {
    const saved = (() => {
        try { return JSON.parse(localStorage.getItem(STORAGE_PREFIX + appId) || 'null'); }
        catch (_) { return null; }
    })();

    const state = {
        tool: 'select', // 'select' | 'hand'
        zoom: typeof saved?.zoom === 'number' ? Math.max(0.25, Math.min(1.5, saved.zoom)) : 0.62,
        panX: typeof saved?.panX === 'number' ? saved.panX : 42,
        panY: typeof saved?.panY === 'number' ? saved.panY : 38,
        positions: saved?.positions && typeof saved.positions === 'object' ? { ...saved.positions } : {},
        collapsed: false,
        refs: Array.isArray(saved?.refs) ? saved.refs.slice(0, 8) : [],
        undo: [],
        redo: [],
        pages: []
    };

    const persist = () => {
        try {
            localStorage.setItem(STORAGE_PREFIX + appId, JSON.stringify({
                zoom: Number(state.zoom.toFixed(3)),
                panX: Math.round(state.panX),
                panY: Math.round(state.panY),
                positions: state.positions,
                refs: state.refs
            }));
        } catch (_) {}
    };

    const pushUndo = () => {
        state.undo.push(JSON.stringify(state.positions));
        if (state.undo.length > 25) state.undo.shift();
        state.redo.length = 0;
        syncUndoBtns();
    };

    const stage = h('div', { class: 'cv-world' });
    const viewport = h('div', { class: 'cv-viewport', 'data-tool': state.tool }, stage);
    const zoomLabel = h('span', { class: 'cv-zoom-val', text: Math.round(state.zoom * 100) + '%' });
    const undoBtn = h('button', { type: 'button', class: 'cv-tbtn', title: 'Rückgängig', 'aria-label': 'Rückgängig', disabled: true }, icon('undo'));
    const redoBtn = h('button', { type: 'button', class: 'cv-tbtn', title: 'Wiederholen', 'aria-label': 'Wiederholen', disabled: true }, icon('redo'));
    const selectBtn = h('button', { type: 'button', class: 'cv-tbtn active', title: 'Auswahl (Karten verschieben)', 'aria-label': 'Auswahl' }, icon('arrow_selector_tool'));
    const handBtn = h('button', { type: 'button', class: 'cv-tbtn', title: 'Hand-Werkzeug (Canvas verschieben)', 'aria-label': 'Canvas verschieben' }, icon('pan_tool'));
    const refBadge = h('span', { class: 'cv-ref-cnt hidden' });
    const refBtn = h('button', { type: 'button', class: 'cv-tbtn wide', title: 'Design-Referenzen hinzufügen' }, icon('image'), h('span', { text: 'Referenzen' }), refBadge);
    const tidyBtn = h('button', { type: 'button', class: 'cv-tbtn wide', title: 'Karten sauber anordnen' }, icon('grid_view'), h('span', { text: 'Aufräumen' }));
    const addPageBtn = h('button', { type: 'button', class: 'cv-tbtn wide', title: 'Neue Seite mit Coden erstellen' }, icon('note_add'), h('span', { text: 'Seite +' }));
    const zoomOutBtn = h('button', { type: 'button', class: 'cv-tbtn', title: 'Verkleinern', 'aria-label': 'Verkleinern' }, icon('remove'));
    const fitBtn = h('button', { type: 'button', class: 'cv-tbtn', title: 'Alles einpassen', 'aria-label': 'Alles einpassen' }, icon('fit_screen'));
    const zoomInBtn = h('button', { type: 'button', class: 'cv-tbtn', title: 'Vergrößern', 'aria-label': 'Vergrößern' }, icon('add'));

    const dock = h('div', { class: 'cv-dock', role: 'toolbar', 'aria-label': 'Canvas-Werkzeuge' },
        selectBtn, handBtn,
        h('span', { class: 'cv-dsep' }),
        refBtn, tidyBtn, addPageBtn,
        h('span', { class: 'cv-dsep' }),
        undoBtn, redoBtn,
        h('span', { class: 'cv-dsep' }),
        zoomOutBtn, fitBtn, zoomLabel, zoomInBtn
    );

    const root = h('div', { class: 'cv-root hidden' }, viewport, dock);

    function syncUndoBtns() {
        undoBtn.disabled = !state.undo.length;
        redoBtn.disabled = !state.redo.length;
    }

    function syncRefBadge() {
        refBadge.textContent = String(state.refs.length);
        refBadge.classList.toggle('hidden', !state.refs.length);
    }
    syncRefBadge();

    function setTool(t) {
        state.tool = t;
        viewport.dataset.tool = t;
        selectBtn.classList.toggle('active', t === 'select');
        handBtn.classList.toggle('active', t === 'hand');
    }

    function applyTransform() {
        stage.style.transform = `translate(${Math.round(state.panX)}px, ${Math.round(state.panY)}px) scale(${state.zoom})`;
        zoomLabel.textContent = Math.round(state.zoom * 100) + '%';
        const gridStep = Math.max(12, Math.round(22 * state.zoom));
        viewport.style.backgroundSize = `${gridStep}px ${gridStep}px`;
        viewport.style.backgroundPosition = `${Math.round(state.panX)}px ${Math.round(state.panY)}px`;
    }

    function defaultPosFor(idx, isMobile) {
        const cardW = isMobile ? 236 : 360;
        const gapX = 28;
        const col = idx % 4;
        const row = Math.floor(idx / 4);
        const cardH = isMobile ? 420 : 280;
        return { x: col * (cardW + gapX), y: row * (cardH + 54) };
    }

    function tidyUp() {
        const app = getApp();
        const isMobile = app && !['web', 'game'].includes(app.kind);
        pushUndo();
        state.pages.forEach((p, idx) => {
            state.positions[p.key] = defaultPosFor(idx, isMobile);
        });
        persist();
        paintPositions();
        fitToView();
    }

    function fitToView() {
        const app = getApp();
        const isMobile = app && !['web', 'game'].includes(app.kind);
        const cardW = isMobile ? 236 : 360;
        const cardH = isMobile ? 410 : 265;
        const visible = state.collapsed ? state.pages.slice(0, 1) : state.pages;
        if (!visible.length) return;
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        visible.forEach((p, i) => {
            const pos = state.positions[p.key] || defaultPosFor(i, isMobile);
            minX = Math.min(minX, pos.x);
            minY = Math.min(minY, pos.y);
            maxX = Math.max(maxX, pos.x + cardW);
            maxY = Math.max(maxY, pos.y + cardH);
        });
        const vw = Math.max(320, viewport.clientWidth - 64);
        const vh = Math.max(240, viewport.clientHeight - 104);
        const contentW = Math.max(200, maxX - minX);
        const contentH = Math.max(180, maxY - minY);
        const z = Math.max(0.28, Math.min(1.05, Math.min(vw / contentW, vh / contentH)));
        state.zoom = z;
        state.panX = Math.round((viewport.clientWidth - contentW * z) / 2 - minX * z);
        state.panY = Math.max(58, Math.round((viewport.clientHeight - 64 - contentH * z) / 2 - minY * z));
        applyTransform();
        persist();
    }

    function paintPositions() {
        const app = getApp();
        const isMobile = app && !['web', 'game'].includes(app.kind);
        stage.querySelectorAll('.cv-node').forEach((el, idx) => {
            const key = el.dataset.key;
            const pos = state.positions[key] || defaultPosFor(idx, isMobile);
            el.style.left = pos.x + 'px';
            el.style.top = pos.y + 'px';
        });
    }

    function render() {
        const app = getApp();
        const files = getFiles() || {};
        const bundle = getBuiltBundle();
        if (!app || !bundle) return;

        const isMobile = !['web', 'game'].includes(app.kind);
        const snap = getSnapshot ? getSnapshot() : {};
        const htmlPages = Object.keys(bundle.pages || {});
        const items = htmlPages.map((pg, idx) => ({
            key: pg,
            page: pg,
            hash: '',
            label: idx === 0 && pg === 'index.html' ? 'Startseite' : friendlyPageLabel(pg, files[pg]),
            isEntry: idx === 0,
            html: bundle.withStore(bundle.pages[pg], snap)
        }));

        // Wenn Single-Page-App: erkannte Unteransichten als zusätzliche Karten anbieten
        if (items.length === 1) {
            const virtual = detectVirtualRoutes(files);
            virtual.forEach(v => {
                let html = items[0].html;
                if (v.routeHint && v.routeHint.startsWith('#')) {
                    const navInject = `<script>window.addEventListener('DOMContentLoaded',function(){try{location.hash=${JSON.stringify(v.routeHint)};var t=document.querySelector(${JSON.stringify('[data-page="' + v.routeHint.slice(1) + '"],[data-tab="' + v.routeHint.slice(1) + '"],a[href="' + v.routeHint + '"]')});if(t)t.click();}catch(_){}});</script>`;
                    html = html.replace('</body>', navInject + '</body>');
                }
                items.push({
                    key: 'virt:' + v.routeHint,
                    page: items[0].page,
                    hash: v.routeHint,
                    label: v.label,
                    isEntry: false,
                    isVirtual: true,
                    html
                });
            });
        }

        state.pages = items;
        stage.replaceChildren();

        // Gruppen-Kopfzeile über der ersten Karte (App-Name · Online/Entwurf · N Seiten <)
        const firstPos = state.positions[items[0]?.key] || defaultPosFor(0, isMobile);
        const groupHead = h('div', {
            class: 'cv-group-head',
            style: { left: firstPos.x + 'px', top: (firstPos.y - 36) + 'px' }
        },
            h('span', { class: 'cv-g-name', text: app.name || 'App' }),
            h('span', { class: 'cv-g-status' + (app.published ? ' live' : ''), text: app.published ? 'Online' : 'Entwurf' }),
            h('button', {
                type: 'button',
                class: 'cv-g-pages',
                title: state.collapsed ? 'Alle Seiten einblenden' : 'Seiten einklappen',
                onclick: () => { state.collapsed = !state.collapsed; render(); }
            }, h('span', { text: `${items.length} ${items.length === 1 ? 'Seite' : 'Seiten'}` }), icon(state.collapsed ? 'chevron_right' : 'chevron_left'))
        );
        stage.append(groupHead);

        const visibleItems = state.collapsed ? items.slice(0, 1) : items;
        const cardW = isMobile ? 236 : 360;
        const cardH = isMobile ? 410 : 230;
        const iframeW = isMobile ? 393 : 1280;
        const iframeH = isMobile ? 852 : 820;
        const innerScale = cardW / iframeW;

        visibleItems.forEach((item, idx) => {
            const pos = state.positions[item.key] || (state.positions[item.key] = defaultPosFor(idx, isMobile));
            const frame = h('iframe', {
                class: 'cv-iframe',
                sandbox: 'allow-scripts allow-forms',
                tabindex: '-1',
                loading: 'lazy',
                title: item.label,
                style: {
                    width: iframeW + 'px',
                    height: iframeH + 'px',
                    transform: `scale(${innerScale})`
                }
            });
            frame.srcdoc = item.html;

            const card = h('div', {
                class: 'cv-card' + (isMobile ? ' mobile' : '') + (item.isEntry ? ' is-entry' : ''),
                style: { width: cardW + 'px', height: cardH + 'px' }
            },
                h('div', { class: 'cv-frame-wrap' }, frame),
                item.isEntry ? h('span', { class: 'cv-entry-tag', text: 'Startseite' }) : null,
                h('div', { class: 'cv-card-hover' },
                    h('button', {
                        type: 'button',
                        class: 'cv-open-btn',
                        onclick: (e) => { e.stopPropagation(); onEditPage(item.page, item.hash); }
                    }, h('span', { text: 'Bearbeiten' }), icon('arrow_forward'))
                )
            );

            const titleBar = h('div', { class: 'cv-node-label' },
                h('span', { text: item.label }),
                item.isVirtual ? h('small', { text: 'Ansicht' }) : h('small', { text: item.page })
            );

            const nodeActs = h('div', { class: 'cv-node-acts' },
                app.url || app.testUrl ? h('button', {
                    type: 'button',
                    class: 'cv-act-btn',
                    title: 'Im Browser öffnen',
                    'aria-label': 'Im Browser öffnen',
                    onclick: async (e) => {
                        e.stopPropagation();
                        const baseUrl = app.published ? app.url : app.testUrl;
                        const target = baseUrl + (item.page !== 'index.html' ? item.page : '') + (item.hash || '');
                        if (await copy(target)) toast('Seiten-Link kopiert', { type: 'ok' });
                    }
                }, icon('north_east')) : null,
                h('button', {
                    type: 'button',
                    class: 'cv-act-btn primary',
                    onclick: (e) => { e.stopPropagation(); onEditPage(item.page, item.hash); }
                }, h('span', { text: 'Bearbeiten' }), icon('arrow_forward'))
            );

            const node = h('div', {
                class: 'cv-node' + (item.isEntry ? ' is-entry' : ''),
                'data-key': item.key,
                style: { left: pos.x + 'px', top: pos.y + 'px' }
            }, titleBar, card, nodeActs);

            // Karte auf dem Canvas ziehen (nur im Auswahl-Modus)
            let drag = null;
            titleBar.addEventListener('pointerdown', (e) => {
                if (state.tool !== 'select' || e.button !== 0) return;
                e.stopPropagation();
                pushUndo();
                titleBar.setPointerCapture(e.pointerId);
                const startPos = state.positions[item.key] || defaultPosFor(idx, isMobile);
                drag = { x0: e.clientX, y0: e.clientY, px: startPos.x, py: startPos.y };
                node.classList.add('dragging');
            });
            titleBar.addEventListener('pointermove', (e) => {
                if (!drag) return;
                const nx = Math.round(drag.px + (e.clientX - drag.x0) / state.zoom);
                const ny = Math.round(drag.py + (e.clientY - drag.y0) / state.zoom);
                state.positions[item.key] = { x: nx, y: ny };
                node.style.left = nx + 'px';
                node.style.top = ny + 'px';
                if (idx === 0) {
                    groupHead.style.left = nx + 'px';
                    groupHead.style.top = (ny - 36) + 'px';
                }
            });
            const endDrag = () => {
                if (!drag) return;
                drag = null;
                node.classList.remove('dragging');
                persist();
            };
            titleBar.addEventListener('pointerup', endDrag);
            titleBar.addEventListener('pointercancel', endDrag);

            stage.append(node);
        });

        applyTransform();
    }

    // Panning auf leerer Fläche oder im Hand-Modus
    let panDrag = null;
    viewport.addEventListener('pointerdown', (e) => {
        if (e.target.closest('.cv-node-acts, .cv-open-btn, .cv-g-pages')) return;
        const canPan = state.tool === 'hand' || e.button === 1 || e.target === viewport || e.target === stage;
        if (!canPan) return;
        viewport.setPointerCapture(e.pointerId);
        panDrag = { x0: e.clientX, y0: e.clientY, px: state.panX, py: state.panY };
        viewport.classList.add('panning');
    });
    viewport.addEventListener('pointermove', (e) => {
        if (!panDrag) return;
        state.panX = panDrag.px + (e.clientX - panDrag.x0);
        state.panY = panDrag.py + (e.clientY - panDrag.y0);
        applyTransform();
    });
    const endPan = () => {
        if (!panDrag) return;
        panDrag = null;
        viewport.classList.remove('panning');
        persist();
    };
    viewport.addEventListener('pointerup', endPan);
    viewport.addEventListener('pointercancel', endPan);

    // Zoom per Mausrad / Pinch
    viewport.addEventListener('wheel', (e) => {
        if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) > 0) {
            e.preventDefault();
            if (e.ctrlKey || e.metaKey) {
                const factor = e.deltaY < 0 ? 1.09 : 0.92;
                const next = Math.max(0.25, Math.min(1.5, state.zoom * factor));
                const rect = viewport.getBoundingClientRect();
                const mx = e.clientX - rect.left;
                const my = e.clientY - rect.top;
                state.panX = mx - (mx - state.panX) * (next / state.zoom);
                state.panY = my - (my - state.panY) * (next / state.zoom);
                state.zoom = next;
            } else {
                state.panX -= e.deltaX;
                state.panY -= e.deltaY;
            }
            applyTransform();
            persist();
        }
    }, { passive: false });

    // Toolbar-Aktionen
    selectBtn.addEventListener('click', () => setTool('select'));
    handBtn.addEventListener('click', () => setTool('hand'));
    tidyBtn.addEventListener('click', tidyUp);
    fitBtn.addEventListener('click', fitToView);
    zoomOutBtn.addEventListener('click', () => { state.zoom = Math.max(0.25, state.zoom - 0.1); applyTransform(); persist(); });
    zoomInBtn.addEventListener('click', () => { state.zoom = Math.min(1.5, state.zoom + 0.1); applyTransform(); persist(); });
    undoBtn.addEventListener('click', () => {
        if (!state.undo.length) return;
        state.redo.push(JSON.stringify(state.positions));
        state.positions = JSON.parse(state.undo.pop());
        syncUndoBtns(); paintPositions(); persist();
    });
    redoBtn.addEventListener('click', () => {
        if (!state.redo.length) return;
        state.undo.push(JSON.stringify(state.positions));
        state.positions = JSON.parse(state.redo.pop());
        syncUndoBtns(); paintPositions(); persist();
    });
    addPageBtn.addEventListener('click', async () => {
        const name = await promptBox('Neue Seite erstellen', {
            label: 'Wie soll die neue Seite heißen?',
            placeholder: 'z. B. Einstellungen, Preise, Profil, Kontakt …',
            ok: 'Coden bauen lassen'
        });
        if (!name) return;
        onCreatePage?.(name);
    });

    refBtn.addEventListener('click', () => {
        const fileIn = h('input', { type: 'file', accept: 'image/*', multiple: true, style: { display: 'none' } });
        const listEl = h('div', { class: 'cv-ref-grid' });
        const noteIn = h('input', { class: 'cd-input', placeholder: 'Optional: Was soll Coden an der Referenz übernehmen? (z. B. Farben, Karten-Layout)' });
        const drawRefs = () => {
            if (!state.refs.length) {
                listEl.replaceChildren(h('p', { class: 'cd-hint', text: 'Noch keine Design-Referenzen. Lade Screenshots oder Mockups hoch, an denen sich Coden orientieren soll.' }));
                return;
            }
            listEl.replaceChildren(...state.refs.map((r, i) => h('div', { class: 'cv-ref-item' },
                h('img', { src: r.dataUrl, alt: r.name }),
                h('div', { class: 'cv-ref-meta' }, h('b', { text: r.name }), r.note ? h('small', { text: r.note }) : null),
                h('button', { type: 'button', class: 'cd-x', title: 'Entfernen', onclick: () => { state.refs.splice(i, 1); persist(); syncRefBadge(); drawRefs(); } }, icon('delete')),
                h('button', { type: 'button', class: 'bl-btn sm primary', onclick: () => { m.close(); onAttachReference?.(r); } }, icon('auto_awesome'), ' Im Chat nutzen')
            )));
        };
        fileIn.addEventListener('change', async () => {
            const files = [...(fileIn.files || [])].slice(0, 4);
            for (const f of files) {
                if (f.size > 2_500_000) { toast(`${f.name} ist größer als 2,5 MB`, { type: 'warn' }); continue; }
                const dataUrl = await new Promise((res) => { const rd = new FileReader(); rd.onload = () => res(rd.result); rd.onerror = () => res(null); rd.readAsDataURL(f); });
                if (dataUrl) state.refs.unshift({ name: f.name, note: noteIn.value.trim(), dataUrl: String(dataUrl) });
            }
            state.refs = state.refs.slice(0, 8);
            persist(); syncRefBadge(); drawRefs();
        });
        const box = h('div', { class: 'cv-ref-modal' },
            fileIn,
            noteIn,
            h('div', { class: 'cd-row' },
                h('button', { type: 'button', class: 'cd-primary', onclick: () => fileIn.click() }, icon('upload'), ' Bild / Screenshot hochladen')),
            listEl
        );
        drawRefs();
        const m = modal('Design-Referenzen', box, { wide: true });
    });

    return {
        el: root,
        show(on) {
            root.classList.toggle('hidden', !on);
            if (on) {
                render();
                requestAnimationFrame(() => {
                    if (!saved?.positions) fitToView();
                });
            }
        },
        render,
        fitToView,
        setRefs(r) { state.refs = r || []; syncRefBadge(); persist(); }
    };
}
