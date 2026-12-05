// js/computer.js – Codens virtueller Computer (echtes OS-Fenster mit animierter Coden-Maus, Terminal, Code & Live-Vorschau).
// Wird sowohl vom Nutzer direkt als auch live vom autonomen Agent-Loop und Erstellen-Workspace bedient.
import { apiJson } from './backend.js';
import { toast } from './toast.js';
import { computeCubicBezierPath, describeCursorAction } from './virtual-cursor-core.js';

const Core = () => window.CodenComputerCore;

// Zustand für Codens animierten Mauszeiger im Computer-Fenster
const cursorState = {
    x: 42,
    y: 44,
    visible: false,
    label: 'Coden',
    animId: 0,
    hideTimer: 0
};

function ensureCursorElement(root) {
    let layer = root.querySelector('.cc-cursor-layer');
    if (!layer) {
        layer = document.createElement('div');
        layer.className = 'cc-cursor-layer';
        layer.setAttribute('aria-hidden', 'true');
        layer.innerHTML = `<div class="cc-cursor${cursorState.visible ? ' visible' : ''}" style="transform:translate3d(${cursorState.x}px,${cursorState.y}px,0)">
            <svg class="cc-cursor-svg" viewBox="0 0 24 24" width="20" height="20"><path d="M4.5 3.2L18.8 11.4L12.3 13.1L9.6 19.6L4.5 3.2Z" fill="#2563eb" stroke="#ffffff" stroke-width="1.6" stroke-linejoin="round"/></svg>
            <span class="cc-cursor-tag">${cursorState.label}</span>
            <span class="cc-cursor-ripple"></span>
        </div>`;
        root.appendChild(layer);
    }
    return layer.querySelector('.cc-cursor');
}

function animateVirtualCursor(target, { action = '', click = true } = {}) {
    const host = state.hostEl;
    if (!host || !host.isConnected) return;
    const root = host.querySelector('.cc-root');
    if (!root) return;
    const cur = ensureCursorElement(root);
    const rootRect = root.getBoundingClientRect();
    let toX = Math.max(36, rootRect.width * 0.52);
    let toY = Math.max(64, rootRect.height * 0.42);

    if (typeof target === 'string') {
        const el = root.querySelector(target);
        if (el) {
            const r = el.getBoundingClientRect();
            toX = Math.max(20, Math.min(rootRect.width - 36, r.left - rootRect.left + r.width * 0.5));
            toY = Math.max(20, Math.min(rootRect.height - 36, r.top - rootRect.top + r.height * 0.5));
        }
    } else if (target && Number.isFinite(target.x) && Number.isFinite(target.y)) {
        toX = target.x;
        toY = target.y;
    }

    cursorState.visible = true;
    cursorState.label = action || 'Coden';
    const tag = cur.querySelector('.cc-cursor-tag');
    if (tag) tag.textContent = cursorState.label;
    cur.classList.add('visible');

    if (cursorState.animId) cancelAnimationFrame(cursorState.animId);
    if (cursorState.hideTimer) clearTimeout(cursorState.hideTimer);

    const pts = computeCubicBezierPath({ x: cursorState.x, y: cursorState.y }, { x: toX, y: toY }, 24);
    let idx = 0;
    const step = () => {
        if (!cur.isConnected) return;
        const p = pts[idx++];
        if (!p) {
            cursorState.x = toX;
            cursorState.y = toY;
            if (click) {
                cur.classList.remove('clicking');
                void cur.offsetWidth;
                cur.classList.add('clicking');
            }
            cursorState.hideTimer = setTimeout(() => {
                if (!state.busy) {
                    cursorState.visible = false;
                    cur.classList.remove('visible');
                }
            }, 2200);
            return;
        }
        cursorState.x = p.x;
        cursorState.y = p.y;
        cur.style.transform = `translate3d(${p.x}px, ${p.y}px, 0)`;
        cursorState.animId = requestAnimationFrame(step);
    };
    cursorState.animId = requestAnimationFrame(step);
}

function openDialog({ title, message = '', inputDefault = null, confirmText = 'OK', cancelText = 'Abbrechen', danger = false }) {
    return new Promise((resolve) => {
        const backdrop = document.createElement('div');
        backdrop.className = 'cc-modal-backdrop';
        backdrop.setAttribute('role', 'dialog');
        backdrop.setAttribute('aria-modal', 'true');

        const box = document.createElement('div');
        box.className = 'cc-modal-box';

        const h3 = document.createElement('h3');
        h3.className = 'cc-modal-title';
        h3.textContent = title || 'Bestätigen';
        box.appendChild(h3);

        if (message) {
            const p = document.createElement('p');
            p.className = 'cc-modal-msg';
            p.textContent = message;
            box.appendChild(p);
        }

        let input = null;
        if (inputDefault !== null) {
            input = document.createElement('input');
            input.type = 'text';
            input.className = 'cc-modal-input';
            input.value = String(inputDefault);
            box.appendChild(input);
        }

        const actions = document.createElement('div');
        actions.className = 'cc-modal-actions';

        const finish = (val) => {
            document.removeEventListener('keydown', onKey);
            backdrop.remove();
            resolve(val);
        };

        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'cc-btn';
        cancelBtn.textContent = cancelText;
        cancelBtn.addEventListener('click', () => finish(input ? null : false));

        const okBtn = document.createElement('button');
        okBtn.type = 'button';
        okBtn.className = `cc-btn ${danger ? 'danger' : 'primary'}`;
        okBtn.textContent = confirmText;
        okBtn.addEventListener('click', () => finish(input ? input.value : true));

        const onKey = (e) => {
            if (e.key === 'Escape') { e.preventDefault(); finish(input ? null : false); }
            else if (e.key === 'Enter' && input) { e.preventDefault(); finish(input.value); }
        };
        document.addEventListener('keydown', onKey);
        backdrop.addEventListener('click', (e) => { if (e.target === backdrop) finish(input ? null : false); });

        actions.append(cancelBtn, okBtn);
        box.appendChild(actions);
        backdrop.appendChild(box);
        document.body.appendChild(backdrop);
        if (input) { input.focus(); input.select(); } else okBtn.focus();
    });
}

function showCustomConfirm(message, opts = {}) {
    return openDialog({ title: opts.title || 'Bestätigen', message, confirmText: opts.confirmText || 'Bestätigen', danger: !!opts.danger });
}

function showCustomPrompt(message, defaultValue = '', opts = {}) {
    return openDialog({ title: opts.title || 'Eingabe', message, inputDefault: defaultValue, confirmText: opts.confirmText || 'Erstellen' });
}

const h = (tag, attrs = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k === 'value') el.value = v;
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else el.setAttribute(k, v === true ? '' : String(v));
    }
    for (const c of kids.flat()) if (c != null && c !== false) el.append(typeof c === 'string' ? document.createTextNode(c) : c);
    return el;
};
const ic = (name) => h('span', { class: 'material-symbols-outlined', 'aria-hidden': 'true', text: name });

const state = {
    subTab: 'terminal', // 'terminal' | 'files' | 'preview'
    files: [],          // [{ path, content, bytes, lines, updatedAt }]
    history: [],        // [{ id, ts, kind, title, ok, summary, logs, error, durationMs }]
    selectedFile: '',
    dirtyContent: null,
    previewPath: 'index.html',
    previewLogs: [],    // [{ level, text, ts }]
    previewErrors: [],  // [string]
    plan: [],           // [{ text, status }]
    statusText: 'Bereit',
    busy: false,
    loaded: false,
    hostEl: null,
    activeIframe: null,
    activeProbeToken: '',
    cmdHistory: [],
    cmdIdx: -1
};

const listeners = new Set();
function notify() {
    if (state.hostEl && state.hostEl.isConnected) render(state.hostEl);
    for (const fn of listeners) { try { fn(state); } catch (_) {} }
}

function filesMap() {
    const map = {};
    for (const f of state.files) map[f.path] = f.content || '';
    return map;
}

function applySnapshot(snap) {
    if (!snap || typeof snap !== 'object') return;
    state.files = Array.isArray(snap.files) ? snap.files : [];
    state.history = Array.isArray(snap.history) ? snap.history : [];
    if (snap.lastPreview && state.files.some(f => f.path === snap.lastPreview)) {
        state.previewPath = snap.lastPreview;
    } else if (!state.files.some(f => f.path === state.previewPath)) {
        const firstHtml = state.files.find(f => /\.html?$/i.test(f.path));
        state.previewPath = firstHtml ? firstHtml.path : 'index.html';
    }
    if (!state.selectedFile || !state.files.some(f => f.path === state.selectedFile)) {
        state.selectedFile = state.files[0]?.path || '';
        state.dirtyContent = null;
    }
    state.loaded = true;
}

// Globale postMessage-Brücke für die isolierte Live-Vorschau (strikt über event.source + Token geprüft)
let bridgeInstalled = false;
const activeProbes = new Map(); // token -> { iframe, onMsg }
function ensureMessageBridge() {
    if (bridgeInstalled) return;
    bridgeInstalled = true;
    window.addEventListener('message', (e) => {
        const d = e.data;
        if (!d || typeof d !== 'object' || !d.__codenComputer) return;
        const entry = activeProbes.get(d.__codenComputer);
        if (!entry || entry.iframe.contentWindow !== e.source) return;
        entry.onMsg(d);
    });
}

function fmtTime(ts) {
    if (!ts) return '';
    try { return new Date(ts).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' }); }
    catch (_) { return ''; }
}

function fileIcon(path) {
    const p = String(path || '').toLowerCase();
    if (p.endsWith('.html') || p.endsWith('.htm')) return 'html';
    if (p.endsWith('.css')) return 'css';
    if (p.endsWith('.test.js') || p.endsWith('.spec.js')) return 'science';
    if (p.endsWith('.js') || p.endsWith('.mjs') || p.endsWith('.ts')) return 'javascript';
    if (p.endsWith('.json')) return 'data_object';
    if (p.endsWith('.md')) return 'description';
    return 'draft';
}

async function loadStarterProject() {
    state.busy = true;
    state.statusText = 'Lade Starter-Projekt …';
    notify();
    const actions = [
        {
            type: 'write',
            path: 'index.html',
            content: `<!DOCTYPE html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Coden Computer Demo</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <main class="card">
    <h1>Zähler-Test</h1>
    <p class="count" id="val">0</p>
    <div class="row">
      <button id="minus">−1</button>
      <button id="reset">Zurücksetzen</button>
      <button id="plus" class="primary">+1</button>
    </div>
  </main>
  <script src="app.js"></script>
</body>
</html>`
        },
        {
            type: 'write',
            path: 'style.css',
            content: `*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,-apple-system,sans-serif;background:#111318;color:#f3f4f6}
.card{width:min(340px,90vw);padding:24px;border-radius:14px;background:#1a1d24;border:1px solid rgba(255,255,255,.1);text-align:center}
h1{margin:0 0 8px;font-size:18px;font-weight:600}
.count{margin:10px 0 18px;font-size:44px;font-weight:700;font-variant-numeric:tabular-nums}
.row{display:flex;gap:8px;justify-content:center}
button{padding:9px 14px;border-radius:8px;border:1px solid rgba(255,255,255,.14);background:transparent;color:#e5e7eb;font:600 13px inherit;cursor:pointer}
button.primary{background:#6366f1;border-color:#6366f1;color:#fff}`
        },
        {
            type: 'write',
            path: 'app.js',
            content: `function step(value, delta) {
  return value + delta;
}
if (typeof document !== 'undefined') {
  let count = 0;
  const out = document.getElementById('val');
  const draw = () => { if (out) out.textContent = String(count); };
  document.getElementById('plus')?.addEventListener('click', () => { count = step(count, 1); draw(); });
  document.getElementById('minus')?.addEventListener('click', () => { count = step(count, -1); draw(); });
  document.getElementById('reset')?.addEventListener('click', () => { count = 0; draw(); });
}
if (typeof module !== 'undefined') module.exports = { step };`
        },
        {
            type: 'write',
            path: 'app.test.js',
            content: `const { step } = require('./app.js');

test('erhöht Zähler korrekt', () => {
  assert.strictEqual(step(0, 1), 1);
  assert.strictEqual(step(4, 3), 7);
});

test('verringert Zähler korrekt', () => {
  assert.strictEqual(step(5, -2), 3);
});`
        },
        { type: 'run', lang: 'test', file: 'app.test.js' }
    ];
    try {
        await CodenComputer.runBatch(actions);
        state.selectedFile = 'app.js';
        state.previewPath = 'index.html';
        state.subTab = 'terminal';
        toast('Starter-Projekt erstellt & getestet', { type: 'ok' });
    } catch (e) {
        toast(e.message || 'Konnte Starter-Projekt nicht laden.', { type: 'error' });
    } finally {
        state.busy = false;
        state.statusText = 'Bereit';
        notify();
    }
}

function renderPlanStrip() {
    if (!state.plan.length) return null;
    const done = state.plan.filter(s => s.status === 'done').length;
    return h('div', { class: 'cc-plan' },
        h('div', { class: 'cc-plan-head' },
            ic('checklist'),
            h('span', { class: 'cc-plan-title', text: 'Agent-Plan' }),
            h('span', { class: 'cc-plan-count', text: `${done}/${state.plan.length}` })
        ),
        h('ol', { class: 'cc-plan-list' },
            ...state.plan.map(step => h('li', { class: `cc-plan-item is-${step.status || 'pending'}` },
                h('span', { class: 'cc-plan-mark', 'aria-hidden': 'true' },
                    step.status === 'done' ? ic('check') : (step.status === 'active' ? h('span', { class: 'cc-plan-active-dot' }) : h('span', { class: 'cc-plan-idle-dot' }))
                ),
                h('span', { class: 'cc-plan-txt', text: step.text })
            ))
        )
    );
}

function renderTerminalView() {
    const wrap = h('div', { class: 'cc-term-wrap' });
    const feed = h('div', { class: 'cc-term-feed', id: 'cc-term-feed' });

    if (!state.history.length && !state.files.length) {
        feed.append(
            h('div', { class: 'cc-empty' },
                ic('terminal'),
                h('h3', { text: 'Codens Computer ist bereit' }),
                h('p', { text: 'Hier schreibt, startet und testet Coden Code, Webseiten und Skripte selbstständig – oder du tippst unten direkt Befehle ein.' }),
                h('div', { class: 'cc-empty-actions' },
                    h('button', { type: 'button', class: 'cc-btn primary', onclick: loadStarterProject }, ic('play_arrow'), h('span', { text: 'Demo-Projekt testen' })),
                    h('button', {
                        type: 'button',
                        class: 'cc-btn',
                        onclick: () => CodenComputer.exec({ kind: 'shell', command: 'help' })
                    }, ic('help_outline'), h('span', { text: 'Befehle anzeigen' }))
                )
            )
        );
    } else {
        for (const item of state.history) {
            const hasLogs = Array.isArray(item.logs) && item.logs.length > 0;
            const kindIc = item.kind === 'write' ? 'edit_document'
                : item.kind === 'delete' ? 'delete_outline'
                : item.kind === 'test' ? 'science'
                : item.kind === 'preview' ? 'web'
                : 'terminal';
            const row = h('div', { class: `cc-entry ${item.ok ? 'ok' : 'err'}` },
                h('div', { class: 'cc-entry-head' },
                    h('span', { class: 'cc-entry-ic' }, ic(kindIc)),
                    h('span', { class: 'cc-entry-title', text: item.title || 'Aktion' }),
                    item.summary ? h('span', { class: 'cc-entry-meta', text: item.summary }) : null,
                    item.ts ? h('span', { class: 'cc-entry-time', text: fmtTime(item.ts) }) : null
                ),
                hasLogs ? h('pre', { class: 'cc-entry-out', text: item.logs.join('\n') }) : null,
                item.error ? h('div', { class: 'cc-entry-err', text: item.error }) : null
            );
            feed.append(row);
        }
    }

    const input = h('input', {
        type: 'text',
        class: 'cc-cmd-input',
        id: 'cc-cmd-input',
        placeholder: 'Befehl eingeben (z. B. ls, node app.js, test, calc 2^10, help) …',
        autocomplete: 'off',
        spellcheck: 'false',
        'aria-label': 'Terminal-Befehl'
    });
    input.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowUp' && state.cmdHistory.length) {
            e.preventDefault();
            state.cmdIdx = state.cmdIdx <= 0 ? state.cmdHistory.length - 1 : state.cmdIdx - 1;
            input.value = state.cmdHistory[state.cmdIdx] || '';
        } else if (e.key === 'ArrowDown' && state.cmdHistory.length) {
            e.preventDefault();
            state.cmdIdx = state.cmdIdx >= state.cmdHistory.length - 1 ? -1 : state.cmdIdx + 1;
            input.value = state.cmdIdx === -1 ? '' : (state.cmdHistory[state.cmdIdx] || '');
        }
    });

    const form = h('form', {
        class: 'cc-cmd-form',
        onsubmit: async (e) => {
            e.preventDefault();
            const cmd = input.value.trim();
            if (!cmd || state.busy) return;
            state.cmdHistory.push(cmd);
            if (state.cmdHistory.length > 40) state.cmdHistory.shift();
            state.cmdIdx = -1;
            input.value = '';
            await CodenComputer.exec({ kind: 'shell', command: cmd });
        }
    },
        h('span', { class: 'cc-prompt', text: '$' }),
        input,
        h('button', { type: 'submit', class: 'cc-cmd-run', title: 'Befehl ausführen', 'aria-label': 'Ausführen' }, ic('arrow_forward'))
    );

    wrap.append(feed, form);
    requestAnimationFrame(() => { feed.scrollTop = feed.scrollHeight; });
    return wrap;
}

function renderFilesView() {
    const wrap = h('div', { class: 'cc-files-wrap' });

    const listBar = h('div', { class: 'cc-file-list' });
    const listHead = h('div', { class: 'cc-file-list-head' },
        h('span', { text: `Dateien (${state.files.length})` }),
        h('button', {
            type: 'button',
            class: 'cc-icon-btn',
            title: 'Neue Datei anlegen',
            'aria-label': 'Neue Datei anlegen',
            onclick: async () => {
                const name = await showCustomPrompt('Dateiname (z. B. main.js oder index.html)', 'main.js', { title: 'Neue Datei' });
                if (!name || !name.trim()) return;
                try {
                    const out = await CodenComputer.writeFile(name.trim(), '');
                    if (out?.path) { state.selectedFile = out.path; state.dirtyContent = null; }
                    notify();
                } catch (err) {
                    toast(err.message || 'Ungültiger Dateiname.', { type: 'error' });
                }
            }
        }, ic('add'))
    );
    listBar.append(listHead);

    const itemsWrap = h('div', { class: 'cc-file-items' });
    if (!state.files.length) {
        itemsWrap.append(h('div', { class: 'cc-file-none', text: 'Noch keine Dateien' }));
    } else {
        for (const f of state.files) {
            itemsWrap.append(h('button', {
                type: 'button',
                class: `cc-file-item${f.path === state.selectedFile ? ' active' : ''}`,
                onclick: () => {
                    state.selectedFile = f.path;
                    state.dirtyContent = null;
                    notify();
                }
            }, ic(fileIcon(f.path)), h('span', { class: 'cc-file-name', text: f.path })));
        }
    }
    listBar.append(itemsWrap);

    const editorPane = h('div', { class: 'cc-editor-pane' });
    const curFile = state.files.find(f => f.path === state.selectedFile);

    if (!curFile) {
        editorPane.append(
            h('div', { class: 'cc-empty' },
                ic('folder_code'),
                h('h3', { text: 'Keine Datei geöffnet' }),
                h('p', { text: 'Erstelle eine Datei oder lass Coden im Chat ein Projekt auf seinem Computer bauen.' }),
                h('button', { type: 'button', class: 'cc-btn primary', onclick: loadStarterProject }, ic('play_arrow'), h('span', { text: 'Demo-Projekt laden' }))
            )
        );
    } else {
        const val = state.dirtyContent !== null ? state.dirtyContent : (curFile.content || '');
        const isJs = /\.(?:js|mjs)$/i.test(curFile.path);
        const isHtml = /\.html?$/i.test(curFile.path);
        const isTest = /(?:\.test|\.spec)\.js$/i.test(curFile.path);

        const ta = h('textarea', {
            class: 'cc-editor-area',
            id: 'cc-editor-area',
            spellcheck: 'false',
            'aria-label': `Code bearbeiten: ${curFile.path}`,
            oninput: (e) => { state.dirtyContent = e.target.value; }
        });
        ta.value = val;

        const saveCurrent = async () => {
            if (state.dirtyContent === null) return;
            await CodenComputer.writeFile(curFile.path, state.dirtyContent);
            state.dirtyContent = null;
            toast(`Gespeichert: ${curFile.path}`, { type: 'ok' });
        };

        ta.addEventListener('keydown', (e) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
                e.preventDefault();
                saveCurrent().catch(err => toast(err.message, { type: 'error' }));
            }
        });

        const edBar = h('div', { class: 'cc-editor-bar' },
            h('span', { class: 'cc-editor-path', text: curFile.path }),
            h('div', { class: 'cc-editor-actions' },
                h('button', {
                    type: 'button',
                    class: 'cc-btn sm',
                    onclick: () => saveCurrent().catch(err => toast(err.message, { type: 'error' }))
                }, ic('save'), h('span', { text: 'Speichern' })),
                isJs ? h('button', {
                    type: 'button',
                    class: 'cc-btn sm primary',
                    onclick: async () => {
                        if (state.dirtyContent !== null) await saveCurrent();
                        state.subTab = 'terminal';
                        await CodenComputer.exec({ kind: isTest ? 'test' : 'js', file: curFile.path });
                    }
                }, ic('play_arrow'), h('span', { text: isTest ? 'Testen' : 'Ausführen' })) : null,
                isHtml ? h('button', {
                    type: 'button',
                    class: 'cc-btn sm primary',
                    onclick: async () => {
                        if (state.dirtyContent !== null) await saveCurrent();
                        state.previewPath = curFile.path;
                        state.subTab = 'preview';
                        notify();
                    }
                }, ic('visibility'), h('span', { text: 'Vorschau' })) : null,
                h('button', {
                    type: 'button',
                    class: 'cc-icon-btn danger',
                    title: 'Datei löschen',
                    'aria-label': 'Datei löschen',
                    onclick: async () => {
                        const ok = await showCustomConfirm(`Datei „${curFile.path}“ wirklich löschen?`, { title: 'Datei löschen', confirmText: 'Löschen', danger: true });
                        if (!ok) return;
                        await CodenComputer.deleteFile(curFile.path);
                    }
                }, ic('delete_outline'))
            )
        );
        editorPane.append(edBar, ta);
    }

    wrap.append(listBar, editorPane);
    return wrap;
}

function renderPreviewView() {
    ensureMessageBridge();
    const wrap = h('div', { class: 'cc-prev-wrap' });
    const htmlFiles = state.files.filter(f => /\.html?$/i.test(f.path));

    if (!htmlFiles.length) {
        wrap.append(
            h('div', { class: 'cc-empty' },
                ic('web'),
                h('h3', { text: 'Keine HTML-Vorschau vorhanden' }),
                h('p', { text: 'Sobald Coden eine Webseite oder ein HTML-Tool auf dem Computer anlegt, kannst du sie hier live sehen und testen.' }),
                h('button', { type: 'button', class: 'cc-btn primary', onclick: loadStarterProject }, ic('play_arrow'), h('span', { text: 'Demo-Projekt laden' }))
            )
        );
        return wrap;
    }

    if (!htmlFiles.some(f => f.path === state.previewPath)) state.previewPath = htmlFiles[0].path;
    const token = 'cc_' + Math.random().toString(36).slice(2, 10);
    state.activeProbeToken = token;
    state.previewLogs = [];
    state.previewErrors = [];

    const bundled = Core()?.bundleHtmlForPreview(filesMap(), state.previewPath, token);

    const consoleList = h('div', { class: 'cc-console-list', id: 'cc-console-list' });
    const consoleCount = h('span', { class: 'cc-console-count', text: '0 Fehler' });

    const updateConsoleUi = () => {
        const errCnt = state.previewErrors.length;
        consoleCount.textContent = errCnt === 0 ? '0 Fehler' : `${errCnt} Fehler`;
        consoleCount.classList.toggle('has-err', errCnt > 0);
        if (!state.previewLogs.length && !state.previewErrors.length) {
            consoleList.replaceChildren(h('div', { class: 'cc-console-empty', text: 'Keine Konsolen-Ausgaben oder Fehler.' }));
            return;
        }
        const rows = [];
        for (const err of state.previewErrors) {
            rows.push(h('div', { class: 'cc-console-row err', text: `✕ ${err}` }));
        }
        for (const lg of state.previewLogs) {
            rows.push(h('div', { class: `cc-console-row ${lg.level}`, text: lg.text }));
        }
        consoleList.replaceChildren(...rows);
    };

    const iframe = document.createElement('iframe');
    iframe.className = 'cc-preview-frame';
    // Sicherheit: allow-scripts OHNE allow-same-origin verhindert jeden Zugriff auf Coden-Cookies/Storage/DOM
    iframe.setAttribute('sandbox', 'allow-scripts allow-forms allow-modals');
    iframe.setAttribute('referrerpolicy', 'no-referrer');
    iframe.title = `Live-Vorschau: ${state.previewPath}`;
    state.activeIframe = iframe;

    if (bundled?.missingAssets?.length) {
        state.previewErrors.push(...bundled.missingAssets);
    }

    activeProbes.clear();
    activeProbes.set(token, {
        iframe,
        onMsg(d) {
            if (d.kind === 'runtime-error') {
                const msg = d.payload?.line ? `${d.payload.message} (Zeile ${d.payload.line})` : (d.payload?.message || 'Laufzeitfehler');
                state.previewErrors.push(msg);
                updateConsoleUi();
            } else if (d.kind === 'console-error') {
                state.previewErrors.push(d.payload?.text || 'console.error');
                updateConsoleUi();
            } else if (d.kind === 'console') {
                state.previewLogs.push({ level: d.payload?.level || 'log', text: d.payload?.text || '' });
                if (state.previewLogs.length > 40) state.previewLogs.shift();
                updateConsoleUi();
            }
        }
    });

    iframe.srcdoc = bundled?.ok ? bundled.html : `<!DOCTYPE html><body><p style="font-family:sans-serif;padding:16px">${bundled?.error || 'Fehler'}</p></body>`;
    updateConsoleUi();

    const sel = htmlFiles.length > 1
        ? h('select', {
            class: 'cc-select',
            'aria-label': 'HTML-Datei wählen',
            onchange: (e) => { state.previewPath = e.target.value; notify(); }
        }, ...htmlFiles.map(f => h('option', { value: f.path, text: f.path, ...(f.path === state.previewPath ? { selected: true } : {}) })))
        : h('span', { class: 'cc-prev-path', text: state.previewPath });

    const bar = h('div', { class: 'cc-prev-bar' },
        sel,
        h('div', { class: 'cc-prev-actions' },
            consoleCount,
            h('button', {
                type: 'button',
                class: 'cc-icon-btn',
                title: 'Vorschau neu laden',
                'aria-label': 'Vorschau neu laden',
                onclick: () => notify()
            }, ic('refresh'))
        )
    );

    const consoleBox = h('details', { class: 'cc-console', open: state.previewErrors.length > 0 },
        h('summary', { class: 'cc-console-head' }, ic('bug_report'), h('span', { text: 'Live-Konsole' })),
        consoleList
    );

    wrap.append(bar, iframe, consoleBox);
    return wrap;
}

function render(host) {
    state.hostEl = host;
    const root = h('div', { class: 'cc-root' });

    const osTitle = state.subTab === 'files' && state.selectedFile
        ? `coden@computer — ${state.selectedFile}`
        : state.subTab === 'preview'
            ? `coden@computer — Vorschau (${state.previewPath})`
            : 'coden@computer — Workspace';

    const osBar = h('div', { class: 'cc-os-bar' },
        h('div', { class: 'cc-os-dots', 'aria-hidden': 'true' },
            h('span', { class: 'd-r' }),
            h('span', { class: 'd-y' }),
            h('span', { class: 'd-g' })
        ),
        h('span', { class: 'cc-os-title', text: osTitle }),
        h('span', { class: 'cc-os-badge', text: state.busy ? 'Coden aktiv' : 'Desktop' })
    );

    const nav = h('div', { class: 'cc-top' },
        h('div', { class: 'cc-seg', role: 'tablist', 'aria-label': 'Computer-Ansicht' },
            h('button', { type: 'button', role: 'tab', 'data-cc-tab': 'terminal', 'aria-selected': String(state.subTab === 'terminal'), class: state.subTab === 'terminal' ? 'active' : '', onclick: () => { state.subTab = 'terminal'; notify(); } }, ic('terminal'), h('span', { text: 'Terminal' })),
            h('button', { type: 'button', role: 'tab', 'data-cc-tab': 'files', 'aria-selected': String(state.subTab === 'files'), class: state.subTab === 'files' ? 'active' : '', onclick: () => { state.subTab = 'files'; notify(); } }, ic('folder_open'), h('span', { text: state.files.length ? `Dateien (${state.files.length})` : 'Dateien' })),
            h('button', { type: 'button', role: 'tab', 'data-cc-tab': 'preview', 'aria-selected': String(state.subTab === 'preview'), class: state.subTab === 'preview' ? 'active' : '', onclick: () => { state.subTab = 'preview'; notify(); } }, ic('web'), h('span', { text: 'Vorschau' }))
        ),
        h('div', { class: 'cc-top-right' },
            h('span', { class: `cc-status${state.busy ? ' busy' : ''}`, text: state.statusText }),
            (state.files.length || state.history.length) ? h('button', {
                type: 'button',
                class: 'cc-icon-btn',
                title: 'Computer zurücksetzen',
                'aria-label': 'Computer zurücksetzen',
                onclick: async () => {
                    const ok = await showCustomConfirm('Alle Dateien und Ausgaben auf Codens Computer löschen?', { title: 'Computer zurücksetzen', confirmText: 'Zurücksetzen', danger: true });
                    if (!ok) return;
                    await CodenComputer.reset();
                }
            }, ic('restart_alt')) : null
        )
    );

    const planEl = renderPlanStrip();
    const body = h('div', { class: 'cc-body' });
    if (state.subTab === 'files') body.append(renderFilesView());
    else if (state.subTab === 'preview') body.append(renderPreviewView());
    else body.append(renderTerminalView());

    root.append(osBar, nav, ...(planEl ? [planEl] : []), body);
    ensureCursorElement(root);
    host.replaceChildren(root);
}

export const CodenComputer = {
    mount(host, { subTab } = {}) {
        if (subTab && ['terminal', 'files', 'preview'].includes(subTab)) state.subTab = subTab;
        render(host);
        if (!state.loaded) {
            CodenComputer.refresh().catch(() => {});
        }
    },

    animateCursorTo(target, opts = {}) {
        animateVirtualCursor(target, opts);
    },

    setSubTab(subTab) {
        if (['terminal', 'files', 'preview'].includes(subTab)) {
            state.subTab = subTab;
            notify();
            requestAnimationFrame(() => animateVirtualCursor(`[data-cc-tab="${subTab}"]`, { action: describeCursorAction('click', subTab), click: true }));
        }
    },

    setPlan(items) {
        state.plan = Array.isArray(items) ? items.slice(0, 8) : [];
        notify();
    },

    setStatus(text, busy = false) {
        state.statusText = text || 'Bereit';
        state.busy = !!busy;
        notify();
    },

    getState: () => state,

    async refresh() {
        try {
            const snap = await apiJson('/computer/state');
            applySnapshot(snap);
            notify();
            return snap;
        } catch (_) {
            state.loaded = true;
            notify();
            return null;
        }
    },

    async writeFile(path, content) {
        animateVirtualCursor('#cc-editor-area', { action: describeCursorAction('write', path), click: false });
        const res = await apiJson('/computer/file', { method: 'POST', body: JSON.stringify({ path, content }) });
        if (res?.snapshot) applySnapshot(res.snapshot);
        notify();
        return res;
    },

    async deleteFile(path) {
        const res = await apiJson('/computer/file', { method: 'DELETE', body: JSON.stringify({ path }) });
        if (res?.snapshot) applySnapshot(res.snapshot);
        notify();
        return res;
    },

    async exec({ kind = 'shell', command = '', code = '', file = '' } = {}) {
        state.busy = true;
        state.statusText = kind === 'test' ? 'Führt Tests aus …' : 'Arbeitet …';
        notify();
        animateVirtualCursor('#cc-cmd-input', { action: describeCursorAction(kind === 'test' ? 'test' : 'shell', command || file), click: true });
        try {
            const res = await apiJson('/computer/exec', { method: 'POST', body: JSON.stringify({ kind, command, code, file }) });
            if (res?.snapshot) applySnapshot(res.snapshot);
            return res?.result;
        } catch (e) {
            toast(e.message || 'Befehl fehlgeschlagen.', { type: 'error' });
            return { ok: false, error: e.message };
        } finally {
            state.busy = false;
            state.statusText = 'Bereit';
            notify();
        }
    },

    async runBatch(actions) {
        state.busy = true;
        state.statusText = 'Coden arbeitet …';
        notify();
        animateVirtualCursor('[data-cc-tab="files"]', { action: describeCursorAction('write', actions?.[0]?.path || 'Projekt'), click: true });
        try {
            const res = await apiJson('/computer/batch', { method: 'POST', body: JSON.stringify({ actions }) });
            if (res?.snapshot) applySnapshot(res.snapshot);
            return res;
        } finally {
            state.busy = false;
            state.statusText = 'Bereit';
            notify();
        }
    },

    // Echter isolierter Browser-Laufzeittest für eine HTML-Datei (prüft echte JS-Laufzeitfehler & Konsole!)
    async verifyPreview(path = 'index.html', timeoutMs = 600) {
        ensureMessageBridge();
        const core = Core();
        if (!core) return { runtimeErrors: [], consoleLogs: [], ready: false };
        const token = 'cc_verify_' + Math.random().toString(36).slice(2, 10);
        const bundled = core.bundleHtmlForPreview(filesMap(), path, token);
        if (!bundled.ok) return { runtimeErrors: [bundled.error], consoleLogs: [], ready: false };

        const runtimeErrors = [...(bundled.missingAssets || [])];
        const consoleLogs = [];
        let ready = false;

        const iframe = document.createElement('iframe');
        iframe.setAttribute('sandbox', 'allow-scripts');
        iframe.setAttribute('referrerpolicy', 'no-referrer');
        iframe.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:960px;height:640px;opacity:0;pointer-events:none;';

        return new Promise((resolve) => {
            let done = false;
            const finish = () => {
                if (done) return;
                done = true;
                activeProbes.delete(token);
                iframe.remove();
                resolve({ runtimeErrors, consoleLogs, ready });
            };
            activeProbes.set(token, {
                iframe,
                onMsg(d) {
                    if (d.kind === 'runtime-error') {
                        runtimeErrors.push(d.payload?.line ? `${d.payload.message} (Zeile ${d.payload.line})` : (d.payload?.message || 'Laufzeitfehler'));
                    } else if (d.kind === 'console-error') {
                        runtimeErrors.push(d.payload?.text || 'console.error');
                    } else if (d.kind === 'console') {
                        consoleLogs.push(String(d.payload?.text || '').slice(0, 300));
                    } else if (d.kind === 'ready') {
                        ready = true;
                        setTimeout(finish, 180);
                    }
                }
            });
            document.body.appendChild(iframe);
            iframe.srcdoc = bundled.html;
            setTimeout(finish, timeoutMs);
        });
    },

    async reset() {
        const res = await apiJson('/computer/reset', { method: 'POST' });
        if (res?.snapshot) applySnapshot(res.snapshot);
        state.plan = [];
        state.previewLogs = [];
        state.previewErrors = [];
        state.dirtyContent = null;
        notify();
        toast('Computer zurückgesetzt', { type: 'info' });
    },

    onChange(fn) {
        listeners.add(fn);
        return () => listeners.delete(fn);
    }
};
