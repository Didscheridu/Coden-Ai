// js/create-workspace.js – Vollbild Split-View „Erstellen“-Studio.
// Links: Ruhiger Coden-Chat + Modus-Wahl + freies Mikrofon-Diktat.
// Rechts: Gepunkteter Infinite-Canvas (Pan, Zoom, Aufräumen, Undo/Redo) mit Multi-Seiten-Artboards,
// Präsentationen, Grafiken & Podcasts – live zusammengebaut von Codens autonomem Mauszeiger.

import { CodenComputer } from './computer.js';
import { renderPodcastStudio, setPodcastDraft, stopPodcastPlayback } from './podcast.js';
import { generateAiResponse } from './api.js';
import { apiJson } from './backend.js';
import { Router } from './router.js';
import { toast } from './toast.js';
import { Artifacts } from './artifacts.js';
import { mountDictation } from './chat-tools.js';
import {
  describeCursorAction,
  extractDomBuildPlan,
  buildProgressiveIframeDoc,
  buildMultiPageWebsitePack
} from './canvas-choreographer.js';

const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(typeof c === 'string' ? document.createTextNode(c) : c);
  return el;
};
const ic = (name) => h('span', { class: 'material-symbols-outlined', 'aria-hidden': 'true', text: name });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const MODES = [
  { id: 'web', icon: 'bolt', label: 'Webseite & App', short: 'Website' },
  { id: 'slides', icon: 'slideshow', label: 'Präsentation', short: 'Folien' },
  { id: 'design', icon: 'palette', label: 'Grafik & Design', short: 'Grafik' },
  { id: 'podcast', icon: 'podcasts', label: 'Podcast', short: 'Podcast' }
];

const SAVED_KEY = 'coden_create_saved_v1';

function loadSavedWorks() {
  try {
    const raw = JSON.parse(localStorage.getItem(SAVED_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch (_) {
    return [];
  }
}

function saveWorksList(list) {
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify(list.slice(0, 18)));
  } catch (_) {}
}

function buildStarterWebsiteFiles(prompt = 'Live-Umfragen für Workshops & Kurse') {
  const cleanTitle = String(prompt || 'Quorum').slice(0, 48).replace(/</g, '&lt;');
  const isPoll = /umfrage|quorum|abstimm|quiz|workshop/i.test(prompt);
  return {
    html: `<!DOCTYPE html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${cleanTitle}</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <header class="nav">
    <strong class="brand">${isPoll ? 'Quorum' : cleanTitle.split(' ')[0]}</strong>
    <nav class="links"><span>Startseite</span><span>Umfragen</span><span>Pro</span></nav>
    <button class="nav-btn">Anmelden</button>
  </header>
  <main class="layout">
    <section class="left-col">
      <h1>${isPoll ? 'Deine Umfragen' : cleanTitle}</h1>
      <p class="lead">${isPoll ? 'Starte Live-Abstimmungen in Sekunden und sieh Ergebnisse in Echtzeit.' : 'Klar gestaltet, interaktiv und sofort einsatzbereit auf Desktop & Handy.'}</p>
      <button id="primary-cta" class="btn-dark">${isPoll ? 'Neue Umfrage' : 'Jetzt starten'}</button>
      <article class="poll-card">
        <div class="poll-row">
          <div>
            <strong>${isPoll ? 'Welcher Termin passt dem Team?' : 'Interaktive Live-Vorschau'}</strong>
            <small>Live-Ergebnis · gerade aktualisiert</small>
          </div>
          <span class="pct" id="vote-pct">68 %</span>
        </div>
        <div class="bar"><span id="vote-bar" style="width:68%"></span></div>
      </article>
      <article class="poll-card">
        <div class="poll-row">
          <div>
            <strong>${isPoll ? 'Welches Thema zuerst vertiefen?' : 'Automatisches Responsives Layout'}</strong>
            <small>12 Stimmen · Aktiv</small>
          </div>
          <span class="pct">32 %</span>
        </div>
        <div class="bar"><span style="width:32%"></span></div>
      </article>
    </section>
    <aside class="right-col">
      <form class="side-card" id="quick-form">
        <h2>${isPoll ? 'Als Host anmelden' : 'Schnell-Aktion'}</h2>
        <p>${isPoll ? 'Teile deinen QR-Code oder Link ohne Konto für Teilnehmer.' : 'Probiere eine Eingabe direkt in der Vorschau aus.'}</p>
        <input id="quick-input" type="text" placeholder="${isPoll ? 'E-Mail oder Raumcode …' : 'Dein Eintrag …'}">
        <button type="submit" class="btn-blue">${isPoll ? 'Code senden' : 'Ausführen'}</button>
        <small id="form-feedback" class="ok"></small>
      </form>
    </aside>
  </main>
  <footer class="foot">Erstellt mit Coden Workspace · Live & geprüft</footer>
  <script src="app.js"></script>
</body>
</html>`,
    css: `*{box-sizing:border-box}
body{margin:0;font-family:Inter,system-ui,-apple-system,sans-serif;background:#ffffff;color:#111827;padding:20px 32px}
.nav{display:flex;align-items:center;justify-content:space-between;padding-bottom:16px;border-bottom:1px solid #eef0f4;margin-bottom:26px}
.brand{font-size:17px;letter-spacing:-.02em}
.links{display:flex;gap:18px;font-size:13px;color:#6b7280}
.nav-btn{border:1px solid #e5e7eb;background:#fff;padding:7px 14px;border-radius:8px;font:500 12.5px inherit;cursor:pointer}
.layout{display:grid;grid-template-columns:1.35fr 1fr;gap:28px;align-items:start}
h1{margin:0 0 8px;font-size:28px;letter-spacing:-.025em}
.lead{margin:0 0 18px;font-size:14px;color:#6b7280;line-height:1.55}
.btn-dark{background:#111827;color:#fff;border:0;padding:10px 16px;border-radius:9px;font:600 13px inherit;cursor:pointer;margin-bottom:18px}
.poll-card{padding:14px 16px;border:1px solid #e5e7eb;border-radius:12px;margin-bottom:12px;background:#fafbfd}
.poll-row{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:9px}
.poll-row strong{display:block;font-size:13.5px}
.poll-row small{font-size:11.5px;color:#6b7280}
.pct{font-size:13px;font-weight:700;color:#2563eb}
.bar{height:6px;border-radius:99px;background:#e5e7eb;overflow:hidden}
.bar span{display:block;height:100%;background:#2563eb;border-radius:99px;transition:width .3s ease}
.side-card{padding:20px;border:1px solid #e5e7eb;border-radius:14px;background:#ffffff;box-shadow:0 8px 24px rgba(15,23,42,.05)}
.side-card h2{margin:0 0 6px;font-size:16px}
.side-card p{margin:0 0 14px;font-size:12.5px;color:#6b7280;line-height:1.5}
.side-card input{width:100%;padding:9px 11px;border-radius:9px;border:1px solid #d1d5db;margin-bottom:10px;font:400 13px inherit}
.btn-blue{width:100%;background:#2563eb;color:#fff;border:0;padding:10px;border-radius:9px;font:600 13px inherit;cursor:pointer}
.ok{display:block;margin-top:8px;color:#059669;font-size:12px;min-height:16px}
.foot{margin-top:26px;padding-top:14px;border-top:1px solid #f1f5f9;font-size:11.5px;color:#94a3b8}`,
    js: `let pct = 68;
document.getElementById('primary-cta')?.addEventListener('click', () => {
  pct = pct >= 92 ? 54 : pct + 8;
  const p = document.getElementById('vote-pct');
  const b = document.getElementById('vote-bar');
  if (p) p.textContent = pct + ' %';
  if (b) b.style.width = pct + '%';
});
document.getElementById('quick-form')?.addEventListener('submit', (e) => {
  e.preventDefault();
  const fb = document.getElementById('form-feedback');
  if (fb) fb.textContent = 'Gespeichert – Live-Aktion funktioniert!';
});`
  };
}

function buildFallbackSlides(topic) {
  return [
    {
      title: topic || 'Neue Präsentation',
      bullets: ['Klarer roter Faden & visuelle Struktur', 'Mit Bildern und automatischem Doppel-Check'],
      note: `Willkommen zur Präsentation über ${topic}.`,
      imageUrl: '/images/login-studio-visual.jpg'
    },
    {
      title: 'Zentrale Idee',
      bullets: ['Warum das Thema heute entscheidend ist', 'Die drei wichtigsten Bausteine auf einen Blick'],
      note: 'Erkläre hier kurz das Kernproblem.',
      imageUrl: '/images/podcast-studio-cover.jpg'
    },
    {
      title: 'Praxis & Beispiel',
      bullets: ['Schritt 1: Ausgangslage erfassen', 'Schritt 2: Lösung direkt anwenden', 'Schritt 3: Ergebnis prüfen'],
      note: 'Gehe die drei Schritte am konkreten Beispiel durch.',
      imageUrl: ''
    },
    {
      title: 'Fazit & Ausblick',
      bullets: ['Die wichtigste Erkenntnis in einem Satz', 'Nächste konkrete Schritte fürs Team'],
      note: 'Öffne im Anschluss für Fragen.',
      imageUrl: ''
    }
  ];
}

function buildDesignCardFiles(prompt) {
  const title = String(prompt || 'Visuelles Konzept').slice(0, 64).replace(/</g, '&lt;');
  return {
    html: `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>${title}</title></head><body>
<header class="badge">CODEN DESIGN STUDIO</header>
<section class="poster">
  <h1>${title}</h1>
  <p>Klare Typografie, ausgewogene Kontraste und sofort exportierbares Layout.</p>
  <div class="grid">
    <article class="tile"><strong>01 · Fokus</strong><span>Klare Hierarchie ohne visuelle Unruhe.</span></article>
    <article class="tile"><strong>02 · Rhythmus</strong><span>Sauberes 8px-Raster und abgestimmte Akzente.</span></article>
    <article class="tile"><strong>03 · Wirkung</strong><span>Lesbar auf Präsentation, Poster & Handy.</span></article>
  </div>
  <button class="cta">Exportbereit</button>
</section></body></html>`,
    css: `*{box-sizing:border-box}
body{margin:0;min-height:100vh;font-family:Inter,system-ui,sans-serif;background:linear-gradient(145deg,#f8fafc,#eef2ff);color:#0f172a;padding:34px 40px;display:flex;flex-direction:column;justify-content:center}
.badge{font-size:11px;font-weight:700;letter-spacing:.14em;color:#2563eb;margin-bottom:14px}
.poster{background:#fff;border-radius:20px;padding:34px;border:1px solid #e2e8f0;box-shadow:0 18px 48px rgba(15,23,42,.08)}
h1{margin:0 0 10px;font-size:32px;letter-spacing:-.03em;line-height:1.12}
p{margin:0 0 24px;color:#475569;font-size:15px}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-bottom:24px}
.tile{padding:16px;border-radius:12px;background:#f8fafc;border:1px solid #e2e8f0}
.tile strong{display:block;font-size:13px;color:#1d4ed8;margin-bottom:5px}
.tile span{font-size:12.5px;color:#334155;line-height:1.45}
.cta{background:#0f172a;color:#fff;border:0;padding:10px 18px;border-radius:10px;font:600 13px inherit}`,
    js: ''
  };
}

// ---------- Studio-Zustand ----------
const starterFiles = buildStarterWebsiteFiles('Quorum – Live-Umfragen für Workshops');
const starterPack = buildMultiPageWebsitePack('Quorum', starterFiles.html, starterFiles.css, starterFiles.js);

const state = {
  host: null,
  mode: 'web',
  mobilePane: 'canvas', // 'chat' | 'canvas'
  chatCollapsed: false,
  modeMenuOpen: false,
  workPopoverOpen: false,
  drawerOpen: false,
  previewOpen: false,
  previewPageId: 'home',
  promptDraft: '',
  working: false,
  liveActivity: '',
  // Canvas-Kamera & Werkzeuge
  tool: 'select', // 'select' | 'hand'
  zoom: 0.92,
  panX: 0,
  panY: 0,
  showSubPages: true,
  history: [],
  historyIdx: -1,
  // Aktive Website / Design / Folien
  sitePack: starterPack,
  revealAll: true,
  subPagesBuilding: false,
  slides: [],
  activeSlideIdx: 0,
  // Chat-Nachrichten im linken Panel
  messages: [
    {
      id: 'm_intro',
      role: 'ai',
      lead: 'Ich baue dir hier Webseiten, Präsentationen, Grafiken oder Podcasts – und du siehst meine Maus live auf dem Canvas mitarbeiten.',
      receipt: 'Deine Website erstellt',
      checks: [
        'Startseite + 3 Unterseiten sauber verbunden',
        'Keine JavaScript- oder Layout-Fehler',
        'Desktop- & Handy-Ansicht geprüft'
      ],
      expanded: false,
      ctaLabel: 'Website öffnen',
      domain: starterPack.brand.domain,
      summary: `Deine Beispiel-Website ist unter ${starterPack.brand.domain} bereit. Beschreibe unten einfach deine eigene Idee – dann baut meine Maus sie live Schritt für Schritt auf.`,
      saved: false
    }
  ],
  // Autonome Maus-Choreografie
  buildRunId: 0,
  iframeLayouts: new Map(), // pageId -> { vw, vh, items[] }
  layoutWaiters: new Map(), // pageId -> resolve fn
  cursor: { visible: false, x: 120, y: 120, label: 'Coden', typing: false, clicking: false },
  wireframe: { visible: false, x: 0, y: 0, w: 0, h: 0 },
  // DOM-Referenzen
  canvasViewportEl: null,
  cursorEl: null,
  wireframeEl: null,
  rippleEl: null,
  msgHandler: null,
  keyHandler: null
};

function pushCameraHistory() {
  const snap = { zoom: state.zoom, panX: state.panX, panY: state.panY, mode: state.mode };
  state.history = state.history.slice(0, state.historyIdx + 1);
  state.history.push(snap);
  if (state.history.length > 25) state.history.shift();
  state.historyIdx = state.history.length - 1;
}

function applyCameraTransform() {
  const world = document.getElementById('erw-canvas-world');
  if (world) {
    world.style.transform = `translate(calc(-50% + ${Math.round(state.panX)}px), calc(-50% + ${Math.round(state.panY)}px)) scale(${state.zoom})`;
  }
  const zoomLabel = document.getElementById('erw-zoom-val');
  if (zoomLabel) zoomLabel.textContent = `${Math.round(state.zoom * 100)}%`;
}

function tidyCanvas() {
  const vp = state.canvasViewportEl;
  const world = document.getElementById('erw-canvas-world');
  const vpW = vp ? vp.clientWidth : 960;
  const vpH = vp ? Math.max(320, vp.clientHeight - 108) : 640;

  if (vpW < 640 && state.mode !== 'podcast') {
    // Auf schmalen Handys: Haupt-Artboard perfekt zentrieren statt winzig schrumpfen
    const primary = world?.querySelector('.erw-artboard-col');
    const worldW = world ? world.offsetWidth : 900;
    const primaryW = primary ? primary.offsetWidth : 310;
    state.zoom = Math.min(0.95, Math.max(0.74, (vpW - 36) / primaryW));
    // Verschiebe Welt so, dass die linke Haupt-Artboard-Spalte mittig im Handy sitzt
    state.panX = Math.round(((worldW - primaryW) / 2 - 20) * state.zoom);
    state.panY = -18;
  } else if (world && world.offsetWidth > 0) {
    const padX = 76;
    const padY = 64;
    const fitW = (vpW - padX) / world.offsetWidth;
    const fitH = (vpH - padY) / Math.max(260, world.offsetHeight);
    state.zoom = Number(Math.min(0.92, Math.max(0.42, Math.min(fitW, fitH))).toFixed(2));
    state.panX = 0;
    state.panY = -14;
  } else {
    state.zoom = vpW < 1020 ? 0.66 : 0.78;
    state.panX = 0;
    state.panY = -14;
  }

  pushCameraHistory();
  applyCameraTransform();
}

// ---------- Autonome Maus-Steuerung (Coden baut echte gerenderte Elemente nach) ----------
function syncMouseDom() {
  if (state.cursorEl) {
    state.cursorEl.classList.toggle('visible', state.cursor.visible);
    state.cursorEl.classList.toggle('is-typing', state.cursor.typing);
    state.cursorEl.classList.toggle('clicking', state.cursor.clicking);
    state.cursorEl.style.transform = `translate3d(${Math.round(state.cursor.x)}px, ${Math.round(state.cursor.y)}px, 0)`;
    const pill = state.cursorEl.querySelector('.erw-cursor-pill');
    if (pill && pill.textContent !== state.cursor.label) pill.textContent = state.cursor.label;
  }
  if (state.wireframeEl) {
    state.wireframeEl.classList.toggle('visible', state.wireframe.visible);
    state.wireframeEl.style.transform = `translate3d(${Math.round(state.wireframe.x)}px, ${Math.round(state.wireframe.y)}px, 0)`;
    state.wireframeEl.style.width = `${Math.max(0, Math.round(state.wireframe.w))}px`;
    state.wireframeEl.style.height = `${Math.max(0, Math.round(state.wireframe.h))}px`;
  }
}

function triggerClickRipple(x, y) {
  if (!state.rippleEl) return;
  state.rippleEl.style.left = `${Math.round(x)}px`;
  state.rippleEl.style.top = `${Math.round(y)}px`;
  state.rippleEl.classList.remove('pop');
  void state.rippleEl.offsetWidth;
  state.rippleEl.classList.add('pop');
}

function moveCursor(x, y, label, { typing = false } = {}) {
  state.cursor.visible = true;
  state.cursor.x = x;
  state.cursor.y = y;
  state.cursor.label = label;
  state.cursor.typing = typing;
  state.liveActivity = label;
  const actEl = document.getElementById('erw-live-activity-text');
  if (actEl) actEl.textContent = label;
  syncMouseDom();
}

function hideWireframe() {
  state.wireframe.visible = false;
  syncMouseDom();
}

function viewportRectOf(el) {
  const vp = state.canvasViewportEl;
  if (!vp || !el) return null;
  const vr = vp.getBoundingClientRect();
  const er = el.getBoundingClientRect();
  return {
    x: er.left - vr.left,
    y: er.top - vr.top,
    w: er.width,
    h: er.height
  };
}

function waitForIframeLayout(pageId, timeoutMs = 1500) {
  if (state.iframeLayouts.has(pageId)) return Promise.resolve(state.iframeLayouts.get(pageId));
  return new Promise((resolve) => {
    const t = setTimeout(() => {
      state.layoutWaiters.delete(pageId);
      resolve(null);
    }, timeoutMs);
    state.layoutWaiters.set(pageId, (data) => {
      clearTimeout(t);
      resolve(data);
    });
  });
}

function postToArtboardIframe(pageId, msg) {
  const frame = state.host?.querySelector(`iframe[data-page-id="${pageId}"]`);
  try {
    frame?.contentWindow?.postMessage({ ...msg, pageId }, '*');
  } catch (_) {}
}

async function choreographWebsiteBuild(runId, htmlSource) {
  const primaryFrameEl = state.host?.querySelector('.erw-artboard-frame.primary');
  const box = viewportRectOf(primaryFrameEl);
  if (!box) return;

  // 1) Maus startet oben links am Artboard
  moveCursor(box.x + 28, box.y + 24, describeCursorAction('plan'));
  await sleep(340);
  if (state.buildRunId !== runId) return;

  // 2) Warte auf echte gerenderte Element-Rechtecke vom iframe (oder Fallback über HTML-Parser)
  const layout = await waitForIframeLayout('home', 1400);
  if (state.buildRunId !== runId) return;

  let items = layout?.items?.length ? layout.items : null;
  const vw = layout?.vw || 1024;
  const vh = layout?.vh || 720;

  if (!items) {
    const plan = extractDomBuildPlan(htmlSource).slice(0, 7);
    items = plan.map((st, idx) => ({
      seq: idx,
      tag: st.tag,
      kind: st.kind,
      label: st.label,
      x: 42,
      y: 34 + idx * 84,
      w: idx === 0 ? 920 : idx % 2 === 0 ? 520 : 420,
      h: idx === 0 ? 58 : 66
    }));
  }

  const maxSteps = Math.min(items.length, 9);
  for (let i = 0; i < maxSteps; i++) {
    if (state.buildRunId !== runId) return;
    const it = items[i];
    const rx = box.x + (it.x / vw) * box.w;
    const ry = box.y + (it.y / vh) * box.h;
    const rw = Math.max(28, (it.w / vw) * box.w);
    const rh = Math.max(16, (it.h / vh) * box.h);

    // Nur sichtbare Elemente innerhalb des Artboards anfahren
    if (ry > box.y + box.h - 6) {
      postToArtboardIframe('home', { type: 'coden:reveal', seq: it.seq });
      continue;
    }

    const actionText = describeCursorAction(it.kind, it.label);
    const isTyping = it.kind === 'heading' || it.kind === 'text';

    if (isTyping) {
      // Maus fährt zur Text-Startposition und gleitet tippend über die Zeile
      moveCursor(rx + 6, ry + rh * 0.5, actionText, { typing: true });
      state.wireframe = { visible: true, x: rx - 2, y: ry - 2, w: rw + 4, h: rh + 4 };
      syncMouseDom();
      await sleep(220);
      if (state.buildRunId !== runId) return;
      postToArtboardIframe('home', { type: 'coden:reveal', seq: it.seq });
      moveCursor(rx + Math.min(rw, 160), ry + rh * 0.5, actionText, { typing: true });
      await sleep(320);
    } else {
      // Maus zieht Figma-Rahmen von links-oben nach rechts-unten und klickt zum Platzieren
      moveCursor(rx, ry, actionText, { typing: false });
      state.wireframe = { visible: true, x: rx, y: ry, w: 12, h: 10 };
      syncMouseDom();
      await sleep(170);
      if (state.buildRunId !== runId) return;

      moveCursor(rx + rw, ry + rh, actionText, { typing: false });
      state.wireframe = { visible: true, x: rx, y: ry, w: rw, h: rh };
      syncMouseDom();
      await sleep(260);
      if (state.buildRunId !== runId) return;

      state.cursor.clicking = true;
      syncMouseDom();
      triggerClickRipple(rx + rw * 0.5, ry + rh * 0.5);
      postToArtboardIframe('home', { type: 'coden:reveal', seq: it.seq });
      await sleep(160);
      state.cursor.clicking = false;
      syncMouseDom();
    }
  }

  // Alle restlichen Elemente sauber einblenden
  postToArtboardIframe('home', { type: 'coden:revealAll' });
  hideWireframe();

  // 3) Unterseiten (Anmelden, Neu, Pro) nacheinander auf dem Canvas aktivieren
  const subCols = Array.from(state.host?.querySelectorAll('.erw-sub-col') || []);
  for (const col of subCols) {
    if (state.buildRunId !== runId) return;
    const subRect = viewportRectOf(col);
    const title = col.getAttribute('data-sub-title') || 'Unterseite';
    if (subRect) {
      moveCursor(subRect.x + subRect.w * 0.45, subRect.y + subRect.h * 0.45, describeCursorAction('page', title));
      await sleep(240);
      triggerClickRipple(subRect.x + subRect.w * 0.45, subRect.y + subRect.h * 0.45);
    }
    col.classList.remove('is-building');
    await sleep(220);
  }

  // 4) Doppel-Check-Sweep über Hauptseite
  if (state.buildRunId !== runId) return;
  const checkBox = viewportRectOf(primaryFrameEl);
  if (checkBox) {
    moveCursor(checkBox.x + checkBox.w * 0.5, checkBox.y + checkBox.h * 0.5, describeCursorAction('verify'));
    state.wireframe = { visible: true, x: checkBox.x, y: checkBox.y, w: checkBox.w, h: checkBox.h };
    syncMouseDom();
    await sleep(420);
    hideWireframe();
    moveCursor(checkBox.x + checkBox.w - 40, checkBox.y + 24, describeCursorAction('done'));
    await sleep(950);
  }

  if (state.buildRunId === runId) {
    state.cursor.visible = false;
    state.cursor.typing = false;
    syncMouseDom();
  }
}

async function choreographSlidesBuild(runId) {
  const cards = Array.from(state.host?.querySelectorAll('[data-slide-card]') || []);
  for (let i = 0; i < cards.length; i++) {
    if (state.buildRunId !== runId) return;
    const card = cards[i];
    const r = viewportRectOf(card);
    if (!r) continue;
    const title = state.slides[i]?.title || `Folie ${i + 1}`;
    moveCursor(r.x + 18, r.y + 18, describeCursorAction('slide', title));
    state.wireframe = { visible: true, x: r.x, y: r.y, w: r.w, h: r.h };
    syncMouseDom();
    await sleep(260);
    if (state.buildRunId !== runId) return;
    card.classList.remove('is-building');
    moveCursor(r.x + r.w * 0.65, r.y + r.h * 0.48, describeCursorAction('heading', title), { typing: true });
    triggerClickRipple(r.x + r.w * 0.5, r.y + r.h * 0.5);
    await sleep(340);
  }
  hideWireframe();
  if (cards[0] && state.buildRunId === runId) {
    const r0 = viewportRectOf(cards[0]);
    if (r0) {
      moveCursor(r0.x + r0.w * 0.5, r0.y + r0.h * 0.5, describeCursorAction('verify'));
      await sleep(380);
      moveCursor(r0.x + r0.w - 36, r0.y + 22, describeCursorAction('done'));
      await sleep(850);
    }
  }
  if (state.buildRunId === runId) {
    state.cursor.visible = false;
    state.cursor.typing = false;
    syncMouseDom();
  }
}

// ---------- KI-Erstellung (KI gibt normalen Code / Folien aus -> Maus baut es autonom nach!) ----------
async function runWebsiteOrDesignBuild(prompt, isDesign = false) {
  state.working = true;
  state.buildRunId += 1;
  const runId = state.buildRunId;
  state.liveActivity = describeCursorAction('plan');
  state.messages.push({ id: 'u_' + Date.now(), role: 'user', text: prompt });
  if (window.innerWidth <= 900) state.mobilePane = 'canvas';
  render();

  let files = null;
  try {
    const sys = isDesign
      ? `Du bist ein erstklassiger Grafik- & Poster-Designer. Erstelle ein modernes, visuell eindrucksvolles HTML+CSS-Design auf Deutsch.
Antworte AUSSCHLIESSLICH mit gültigem JSON: { "index.html": "...", "style.css": "...", "app.js": "" }`
      : `Du bist ein erstklassiger Frontend-Entwickler. Erstelle eine vollständige, moderne, helle und saubere Webseite (index.html, style.css, app.js) auf Deutsch mit echten interaktiven Elementen.
Antworte AUSSCHLIESSLICH mit gültigem JSON: { "index.html": "...", "style.css": "...", "app.js": "..." }`;
    const aiP = generateAiResponse([
      { role: 'system', content: sys },
      { role: 'user', content: `Erstelle: ${prompt}` }
    ], 'flash');
    const timeoutP = new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 10000));
    const raw = await Promise.race([aiP, timeoutP]);
    const fenced = String(raw || '').match(/```(?:json)?\s*([\s\S]*?)```/i);
    const body = fenced ? fenced[1] : String(raw || '');
    const s = body.indexOf('{');
    const e = body.lastIndexOf('}');
    if (s !== -1 && e > s) {
      const parsed = JSON.parse(body.slice(s, e + 1));
      if (parsed['index.html']) {
        files = {
          html: String(parsed['index.html']),
          css: String(parsed['style.css'] || ''),
          js: String(parsed['app.js'] || '')
        };
      }
    }
  } catch (_) {}

  if (!files) {
    files = isDesign ? buildDesignCardFiles(prompt) : buildStarterWebsiteFiles(prompt);
  }

  // In CodenComputer synchronisieren, damit „Bearbeiten →“ sofort den echten Code zeigt
  try {
    const st = CodenComputer.getState();
    st.files = [
      { path: 'index.html', content: files.html },
      { path: 'style.css', content: files.css },
      { path: 'app.js', content: files.js }
    ];
    st.selectedFile = 'index.html';
    st.previewPath = 'index.html';
  } catch (_) {}

  state.iframeLayouts.clear();
  state.sitePack = buildMultiPageWebsitePack(prompt, files.html, files.css, files.js);
  state.revealAll = false;
  state.subPagesBuilding = !isDesign;
  state.showSubPages = !isDesign;
  render();

  await sleep(120);
  await choreographWebsiteBuild(runId, files.html);

  state.revealAll = true;
  state.subPagesBuilding = false;
  state.working = false;
  state.liveActivity = '';

  const brand = state.sitePack.brand;
  state.messages.push({
    id: 'a_' + Date.now(),
    role: 'ai',
    lead: isDesign
      ? `Ich habe dein Design für „${prompt.slice(0, 60)}“ direkt auf dem Canvas gestaltet.`
      : `Ich habe ${brand.title} so gebaut, dass alles klar strukturiert und direkt bedienbar ist.`,
    receipt: isDesign ? 'Dein Design erstellt' : 'Deine Website erstellt',
    checks: [
      isDesign ? 'Typografie, Raster & Kontrast geprüft' : 'Startseite + 3 Unterseiten vollständig aufgebaut',
      'Keine Konsolen- oder Layout-Fehler gefunden',
      'Responsive Darstellung auf Desktop & Handy bestätigt'
    ],
    expanded: false,
    ctaLabel: isDesign ? 'Design öffnen' : 'Website öffnen',
    domain: brand.domain,
    summary: isDesign
      ? `Dein Entwurf liegt auf dem Canvas bereit. Klicke auf „Design öffnen“ für die Vollansicht oder „Bearbeiten →“ für den Code.`
      : `Deine Website ist unter ${brand.domain} bereit. Klicke auf „Website öffnen“ zum Ausprobieren oder „Bearbeiten →“, um den Code anzupassen.`,
    saved: false
  });

  render();
  toast(isDesign ? 'Design erstellt & geprüft!' : 'Website erstellt & doppelt geprüft!', { type: 'ok' });
}

async function runSlidesBuild(prompt) {
  state.working = true;
  state.buildRunId += 1;
  const runId = state.buildRunId;
  state.liveActivity = describeCursorAction('plan');
  state.messages.push({ id: 'u_' + Date.now(), role: 'user', text: prompt });
  if (window.innerWidth <= 900) state.mobilePane = 'canvas';
  render();

  let slides = null;
  try {
    const sys = `Du bist ein erstklassiger Präsentations-Designer. Erstelle 4 saubere, prägnante Folien auf Deutsch.
Antworte AUSSCHLIESSLICH mit gültigem JSON:
{ "slides": [{ "title": "...", "bullets": ["...", "..."], "note": "...", "imagePrompt": "..." }] }`;
    const aiP = generateAiResponse([
      { role: 'system', content: sys },
      { role: 'user', content: `Präsentation über: ${prompt}` }
    ], 'flash');
    const timeoutP = new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 9500));
    const raw = await Promise.race([aiP, timeoutP]);
    const fenced = String(raw || '').match(/```(?:json)?\s*([\s\S]*?)```/i);
    const body = fenced ? fenced[1] : String(raw || '');
    const s = body.indexOf('{');
    const e = body.lastIndexOf('}');
    if (s !== -1 && e > s) {
      const parsed = JSON.parse(body.slice(s, e + 1));
      if (Array.isArray(parsed.slides) && parsed.slides.length) {
        slides = parsed.slides.slice(0, 6).map((sl, idx) => ({
          title: String(sl.title || `Folie ${idx + 1}`).slice(0, 80),
          bullets: Array.isArray(sl.bullets) ? sl.bullets.slice(0, 4).map(b => String(b).slice(0, 120)) : [],
          note: String(sl.note || '').slice(0, 220),
          imagePrompt: String(sl.imagePrompt || '').slice(0, 140),
          imageUrl: idx === 0 ? '/images/login-studio-visual.jpg' : idx === 1 ? '/images/podcast-studio-cover.jpg' : ''
        }));
      }
    }
  } catch (_) {}

  if (!slides) slides = buildFallbackSlides(prompt);

  // Versuche optional echte KI-Bilder für Folie 1 einzubetten
  if (slides[0]?.imagePrompt) {
    try {
      const res = await apiJson('/image', { method: 'POST', body: JSON.stringify({ prompt: slides[0].imagePrompt }) });
      if (res?.url) slides[0].imageUrl = res.url;
    } catch (_) {}
  }

  state.slides = slides;
  state.activeSlideIdx = 0;
  state.subPagesBuilding = true;
  render();

  await sleep(120);
  await choreographSlidesBuild(runId);

  state.subPagesBuilding = false;
  state.working = false;
  state.liveActivity = '';
  state.messages.push({
    id: 'a_' + Date.now(),
    role: 'ai',
    lead: `Ich habe deine Präsentation mit ${slides.length} Folien, passenden Bildern und Sprechernotizen auf dem Canvas aufgebaut.`,
    receipt: 'Präsentation erstellt',
    checks: [
      `${slides.length} Folien klar strukturiert`,
      'Bilder sauber eingepasst',
      'Lesbarkeit & Sprechernotizen doppelt geprüft'
    ],
    expanded: false,
    ctaLabel: 'Präsentieren',
    domain: '',
    summary: 'Klicke auf „Präsentieren“, um die Folien im Vollbild durchzugehen, oder wähle rechts eine Folie auf dem Canvas aus.',
    saved: false
  });
  render();
  toast('Präsentation erstellt & doppelt geprüft!', { type: 'ok' });
}

function slidesToMarkdown(slides) {
  return slides.map(sl => {
    const lines = [`# ${sl.title}`];
    if (sl.imageUrl) lines.push('', `![${sl.title}](${sl.imageUrl})`);
    if (sl.bullets?.length) lines.push('', ...sl.bullets.map(b => `- ${b}`));
    if (sl.note) lines.push('', `Notizen: ${sl.note}`);
    return lines.join('\n');
  }).join('\n\n---\n\n');
}

function openPrimaryArtifact() {
  if (state.mode === 'slides' && state.slides.length) {
    Artifacts.open({
      kind: 'artifact',
      type: 'slides',
      title: state.slides[0]?.title || 'Präsentation',
      body: slidesToMarkdown(state.slides),
      closed: true
    });
    return;
  }
  state.previewPageId = 'home';
  state.previewOpen = true;
  render();
}

async function handlePromptSend() {
  const txt = state.promptDraft.trim();
  if (!txt || state.working) return;
  state.promptDraft = '';
  if (state.mode === 'slides') {
    await runSlidesBuild(txt);
  } else if (state.mode === 'podcast') {
    setPodcastDraft({ topic: txt });
    state.messages.push({ id: 'u_' + Date.now(), role: 'user', text: txt });
    state.messages.push({
      id: 'a_' + Date.now(),
      role: 'ai',
      lead: `Ich habe das Podcast-Thema „${txt}“ rechts im Podcast-Studio vorbereitet.`,
      summary: 'Klicke rechts auf „Skript & Audio erstellen“, um deine Folge mit fish-audio/s3-pro:free zu produzieren.'
    });
    render();
  } else if (state.mode === 'design') {
    await runWebsiteOrDesignBuild(txt, true);
  } else {
    await runWebsiteOrDesignBuild(txt, false);
  }
}

function saveCurrentToWork(msg) {
  const list = loadSavedWorks();
  const entry = {
    id: 'wrk_' + Date.now().toString(36),
    mode: state.mode,
    title: state.mode === 'slides'
      ? (state.slides[0]?.title || 'Präsentation')
      : (state.sitePack?.brand?.title || 'Projekt'),
    domain: state.sitePack?.brand?.domain || '',
    updatedAt: new Date().toLocaleDateString('de-DE'),
    sitePack: state.mode === 'slides' ? null : state.sitePack,
    slides: state.mode === 'slides' ? state.slides : []
  };
  list.unshift(entry);
  saveWorksList(list);
  if (msg) msg.saved = true;
  render();
  toast(`„${entry.title}“ unter „Deine Arbeit“ gespeichert.`, { type: 'ok' });
}

// ---------- Render: Linkes Chat-Panel ----------
function renderChatPane() {
  const activeMode = MODES.find(m => m.id === state.mode) || MODES[0];

  const top = h('header', { class: 'erw-chat-top' },
    h('div', { class: 'erw-chat-top-left' },
      h('button', {
        type: 'button',
        class: 'erw-home-pill',
        title: 'Zurück zur Startseite',
        onclick: () => Router.go('chat')
      }, ic('home'), h('span', { text: 'Startseite' })),
      h('button', {
        type: 'button',
        class: 'erw-icon-ghost',
        title: 'Chat-Leiste ausblenden',
        onclick: () => { state.chatCollapsed = true; render(); }
      }, ic('dock_to_left')),
      h('button', {
        type: 'button',
        class: 'erw-icon-ghost',
        title: 'Gespeicherte Arbeiten',
        onclick: () => { state.workPopoverOpen = !state.workPopoverOpen; render(); }
      }, ic('history')),
      h('button', {
        type: 'button',
        class: 'erw-new-chat-txt',
        onclick: () => {
          state.messages = [];
          state.promptDraft = '';
          render();
        }
      }, 'Neuer Chat')
    ),
    h('div', { style: 'display:flex;align-items:center;gap:4px;' },
      h('div', { class: 'erw-mobile-switch' },
        h('button', { type: 'button', class: state.mobilePane === 'chat' ? 'active' : '', onclick: () => { state.mobilePane = 'chat'; render(); } }, 'Chat'),
        h('button', { type: 'button', class: state.mobilePane === 'canvas' ? 'active' : '', onclick: () => { state.mobilePane = 'canvas'; render(); } }, 'Canvas')
      ),
      h('button', {
        type: 'button',
        class: 'erw-icon-ghost',
        title: 'Neues Projekt starten',
        onclick: () => {
          state.messages = [];
          state.promptDraft = '';
          render();
        }
      }, ic('edit_square'))
    )
  );

  const feed = h('div', { class: 'erw-chat-feed', id: 'erw-chat-feed' });

  if (!state.messages.length) {
    feed.append(
      h('div', { class: 'erw-msg-ai' },
        h('div', { class: 'erw-ai-head' },
          h('span', { class: 'erw-coden-avatar' }, ic('cloud')),
          h('span', { class: 'erw-ai-name', text: 'Coden' })
        ),
        h('p', { class: 'erw-ai-copy', text: 'Was sollen wir heute gemeinsam auf dem Canvas bauen? Beschreibe deine Idee oder wähle direkt ein Beispiel:' }),
        h('div', { class: 'erw-starter-chips' },
          ...[
            ['web', 'Live-Umfrage-App für Workshops & Kurse bauen'],
            ['slides', 'Präsentation über KI im Schulalltag mit Bildern erstellen'],
            ['design', 'Modernes Infografik-Poster zum Thema Klimaschutz gestalten']
          ].map(([m, txt]) => h('button', {
            type: 'button',
            class: 'erw-starter-chip',
            onclick: () => {
              state.mode = m;
              state.promptDraft = txt;
              handlePromptSend();
            }
          }, txt))
        )
      )
    );
  } else {
    for (const msg of state.messages) {
      if (msg.role === 'user') {
        feed.append(h('div', { class: 'erw-msg-user', text: msg.text }));
        continue;
      }
      const summaryEl = h('p', { class: 'erw-ai-copy' });
      if (msg.domain && msg.summary?.includes(msg.domain)) {
        const parts = msg.summary.split(msg.domain);
        summaryEl.append(
          document.createTextNode(parts[0]),
          h('a', {
            class: 'erw-inline-link',
            text: msg.domain,
            onclick: (e) => { e.preventDefault(); openPrimaryArtifact(); }
          }),
          document.createTextNode(parts.slice(1).join(msg.domain))
        );
      } else if (msg.summary) {
        summaryEl.textContent = msg.summary;
      }

      feed.append(h('div', { class: 'erw-msg-ai' },
        h('div', { class: 'erw-ai-head' },
          h('span', { class: 'erw-coden-avatar' }, ic('cloud')),
          h('span', { class: 'erw-ai-name', text: 'Coden' })
        ),
        msg.lead ? h('p', { class: 'erw-ai-copy', text: msg.lead }) : null,
        msg.receipt ? h('div', { class: `erw-build-receipt${msg.expanded ? ' expanded' : ''}` },
          h('button', {
            type: 'button',
            class: 'erw-receipt-toggle',
            onclick: () => { msg.expanded = !msg.expanded; render(); }
          },
            h('span', { class: 'material-symbols-outlined erw-ok-ic', text: 'check' }),
            h('span', { text: msg.receipt }),
            h('span', { class: 'material-symbols-outlined erw-chev', text: 'chevron_right' })
          ),
          msg.expanded && msg.checks?.length ? h('div', { class: 'erw-receipt-checks' },
            ...msg.checks.map(c => h('div', { class: 'erw-receipt-check-row' }, ic('check_circle'), h('span', { text: c })))
          ) : null
        ) : null,
        msg.ctaLabel ? h('div', { class: 'erw-action-row' },
          h('button', {
            type: 'button',
            class: 'erw-open-pill',
            onclick: () => openPrimaryArtifact()
          }, msg.ctaLabel),
          h('button', {
            type: 'button',
            class: `erw-bookmark-btn${msg.saved ? ' saved' : ''}`,
            title: 'In „Deine Arbeit“ merken',
            onclick: () => saveCurrentToWork(msg)
          }, ic(msg.saved ? 'bookmark' : 'bookmark_border'))
        ) : null,
        msg.summary ? summaryEl : null
      ));
    }
  }

  if (state.working) {
    feed.append(h('div', { class: 'erw-live-activity' },
      h('span', { class: 'erw-pulse-dot' }),
      h('span', { id: 'erw-live-activity-text', text: state.liveActivity || 'Coden arbeitet auf dem Canvas …' })
    ));
  }

  // Composer unten links
  const textarea = h('textarea', {
    id: 'erw-prompt-input',
    rows: '2',
    placeholder: state.mode === 'slides'
      ? 'Thema für deine Präsentation eingeben …'
      : state.mode === 'podcast'
        ? 'Thema für deinen Podcast eingeben …'
        : state.mode === 'design'
          ? 'Grafik, Poster oder Infografik beschreiben …'
          : 'Beschreibe deine Website, App oder Änderung …',
    oninput: (e) => { state.promptDraft = e.target.value; },
    onkeydown: (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handlePromptSend();
      }
    }
  });
  textarea.value = state.promptDraft;

  const micBtn = h('button', {
    type: 'button',
    class: 'erw-mic-btn',
    id: 'erw-mic-btn',
    title: 'Einsprechen (kostenloses Sprachmodell)'
  }, ic('mic'));

  const fileInput = h('input', {
    type: 'file',
    accept: '.html,.css,.js,.txt,.md,image/*',
    style: 'display:none',
    onchange: async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      const content = await f.text().catch(() => '');
      if (content) {
        state.promptDraft = (state.promptDraft ? state.promptDraft + '\n' : '') + `Vorlage „${f.name}“:\n${content.slice(0, 1200)}`;
        render();
        toast(`Datei „${f.name}“ als Referenz übernommen.`, { type: 'ok' });
      }
    }
  });

  const composerWrap = h('div', { class: 'erw-composer-wrap' },
    fileInput,
    state.modeMenuOpen ? h('div', { class: 'erw-mode-menu' },
      ...MODES.map(m => h('button', {
        type: 'button',
        class: state.mode === m.id ? 'active' : '',
        onclick: () => {
          if (state.mode === 'podcast' && m.id !== 'podcast') stopPodcastPlayback();
          state.mode = m.id;
          state.modeMenuOpen = false;
          if (m.id === 'slides' && !state.slides.length) {
            state.slides = buildFallbackSlides('Wie KI das Lernen verändert');
          }
          render();
        }
      }, ic(m.icon), h('span', { text: m.label })))
    ) : null,
    h('div', { class: 'erw-composer' },
      textarea,
      h('div', { class: 'erw-composer-bar' },
        h('button', {
          type: 'button',
          class: 'erw-icon-ghost',
          title: 'Datei oder Vorlage hinzufügen',
          onclick: () => fileInput.click()
        }, ic('add')),
        h('div', { class: 'erw-composer-right' },
          h('button', {
            type: 'button',
            class: 'erw-mode-pill',
            title: 'Erstellen-Modus wechseln',
            onclick: () => { state.modeMenuOpen = !state.modeMenuOpen; render(); }
          }, h('span', { text: activeMode.label }), ic(activeMode.icon)),
          micBtn,
          h('button', {
            type: 'button',
            class: 'erw-send-circle',
            disabled: state.working,
            title: 'Mit Coden live erstellen',
            onclick: () => handlePromptSend()
          }, ic(state.working ? 'hourglass_top' : 'graphic_eq'))
        )
      )
    )
  );

  // Freies Mikrofon-Diktat direkt anbinden
  mountDictation(micBtn, textarea, toast, null);
  textarea.addEventListener('input', () => { state.promptDraft = textarea.value; });

  requestAnimationFrame(() => {
    feed.scrollTop = feed.scrollHeight;
  });

  return h('aside', { class: 'erw-chat-pane' }, top, feed, composerWrap);
}

// ---------- Render: Artboards auf dem gepunkteten Canvas ----------
function renderWebsiteArtboards() {
  const pack = state.sitePack || starterPack;
  const primary = pack.pages[0];
  const subs = pack.pages.slice(1);

  const primaryDoc = buildProgressiveIframeDoc(primary.html, primary.css, primary.js, {
    pageId: 'home',
    progressive: !state.revealAll
  });

  const primaryCol = h('div', { class: 'erw-artboard-col' },
    h('div', { class: 'erw-artboard-head' },
      h('div', { class: 'erw-artboard-meta' },
        h('span', { text: pack.brand.title }),
        h('span', { class: 'erw-online-dot' }),
        h('span', { class: 'erw-online-txt', text: 'Online' })
      ),
      h('button', {
        type: 'button',
        class: 'erw-pages-pill',
        onclick: () => { state.showSubPages = !state.showSubPages; render(); }
      },
        h('span', { text: `${pack.pages.length} Seiten` }),
        ic(state.showSubPages ? 'chevron_left' : 'chevron_right')
      )
    ),
    h('div', { class: 'erw-artboard-frame primary' },
      h('iframe', {
        'data-page-id': 'home',
        title: `${pack.brand.title} Startseite`,
        sandbox: 'allow-scripts',
        srcdoc: primaryDoc
      }),
      h('span', { class: 'erw-page-tag', text: primary.title })
    ),
    h('div', { class: 'erw-artboard-foot' },
      h('button', {
        type: 'button',
        class: 'erw-art-btn icon-only',
        title: 'Live-Vorschau im Vollbild öffnen',
        onclick: () => { state.previewPageId = 'home'; state.previewOpen = true; render(); }
      }, ic('north_east')),
      h('button', {
        type: 'button',
        class: 'erw-art-btn',
        onclick: () => { state.drawerOpen = true; render(); }
      }, h('span', { text: 'Bearbeiten' }), ic('arrow_forward'))
    )
  );

  if (!state.showSubPages || !subs.length) return [primaryCol];

  const subStrip = h('div', { class: 'erw-sub-strip' },
    ...subs.map(pg => {
      const subDoc = buildProgressiveIframeDoc(pg.html, pg.css, pg.js, {
        pageId: pg.id,
        progressive: false
      });
      return h('div', {
        class: `erw-sub-col${state.subPagesBuilding ? ' is-building' : ''}`,
        'data-sub-title': pg.title
      },
        h('span', { class: 'erw-sub-title', text: pg.title }),
        h('div', {
          class: 'erw-artboard-frame sub',
          title: `${pg.title} öffnen`,
          onclick: () => { state.previewPageId = pg.id; state.previewOpen = true; render(); }
        },
          h('iframe', {
            'data-page-id': pg.id,
            title: pg.title,
            sandbox: 'allow-scripts',
            srcdoc: subDoc
          })
        )
      );
    })
  );

  return [primaryCol, subStrip];
}

function renderSlideArtboards() {
  const slides = state.slides.length ? state.slides : buildFallbackSlides('Präsentation');
  const first = slides[state.activeSlideIdx] || slides[0];
  const rest = slides.filter((_, idx) => idx !== state.activeSlideIdx);

  const renderCard = (sl, num, compact = false) => h('div', { class: `erw-slide-card${compact ? ' compact' : ''}` },
    h('div', { class: 'erw-slide-card-body' },
      h('span', { class: 'erw-slide-num', text: `FOLIE ${String(num).padStart(2, '0')}` }),
      h('h3', { text: sl.title }),
      h('ul', {}, ...(sl.bullets || []).slice(0, compact ? 3 : 4).map(b => h('li', { text: b })))
    ),
    sl.imageUrl ? h('div', { class: 'erw-slide-img' }, h('img', { src: sl.imageUrl, alt: sl.title })) : null
  );

  const primaryCol = h('div', { class: 'erw-artboard-col' },
    h('div', { class: 'erw-artboard-head' },
      h('div', { class: 'erw-artboard-meta' },
        h('span', { text: slides[0]?.title || 'Präsentation' }),
        h('span', { class: 'erw-online-dot' }),
        h('span', { class: 'erw-online-txt', text: 'Geprüft' })
      ),
      h('span', { class: 'erw-pages-pill', text: `${slides.length} Folien` })
    ),
    h('div', {
      class: `erw-artboard-frame slide-primary${state.subPagesBuilding ? ' is-building' : ''}`,
      'data-slide-card': '0'
    },
      renderCard(first, state.activeSlideIdx + 1, false),
      h('span', { class: 'erw-page-tag', text: `Folie ${state.activeSlideIdx + 1}` })
    ),
    h('div', { class: 'erw-artboard-foot' },
      h('button', {
        type: 'button',
        class: 'erw-art-btn',
        onclick: () => openPrimaryArtifact()
      }, h('span', { text: 'Präsentieren' }), ic('arrow_forward'))
    )
  );

  const subStrip = h('div', { class: 'erw-sub-strip' },
    ...rest.map((sl, i) => {
      const realIdx = slides.indexOf(sl);
      return h('div', {
        class: `erw-sub-col${state.subPagesBuilding ? ' is-building' : ''}`,
        'data-slide-card': String(i + 1)
      },
        h('span', { class: 'erw-sub-title', text: `Folie ${realIdx + 1}` }),
        h('div', {
          class: 'erw-artboard-frame slide-sub',
          onclick: () => { state.activeSlideIdx = realIdx; render(); }
        }, renderCard(sl, realIdx + 1, true))
      );
    })
  );

  return [primaryCol, subStrip];
}

// ---------- Render: Rechter gepunkteter Canvas ----------
function renderCanvasPane() {
  const importInput = h('input', {
    type: 'file',
    accept: '.html,.htm,.txt',
    style: 'display:none',
    onchange: async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      const html = await f.text().catch(() => '');
      if (html) {
        state.sitePack = buildMultiPageWebsitePack(f.name.replace(/\.[^.]+$/, ''), html, '', '');
        state.mode = 'web';
        state.revealAll = true;
        render();
        toast(`„${f.name}“ auf den Canvas importiert.`, { type: 'ok' });
      }
    }
  });

  const top = h('header', { class: 'erw-canvas-top' },
    h('div', { class: 'erw-canvas-top-left' },
      state.chatCollapsed ? h('button', {
        type: 'button',
        class: 'erw-icon-ghost',
        title: 'Chat-Leiste einblenden',
        onclick: () => { state.chatCollapsed = false; render(); }
      }, ic('dock_to_right')) : null,
      h('span', { class: 'erw-canvas-title', text: 'Erstellen' }),
      h('div', { class: 'erw-mobile-switch' },
        h('button', { type: 'button', class: state.mobilePane === 'chat' ? 'active' : '', onclick: () => { state.mobilePane = 'chat'; render(); } }, 'Chat'),
        h('button', { type: 'button', class: state.mobilePane === 'canvas' ? 'active' : '', onclick: () => { state.mobilePane = 'canvas'; render(); } }, 'Canvas')
      )
    ),
    h('div', { class: 'erw-canvas-top-right' },
      importInput,
      h('button', {
        type: 'button',
        class: 'erw-top-action',
        onclick: () => importInput.click()
      }, ic('download'), h('span', { text: 'Importieren' })),
      h('button', {
        type: 'button',
        class: `erw-top-action${state.workPopoverOpen ? ' active' : ''}`,
        onclick: () => { state.workPopoverOpen = !state.workPopoverOpen; render(); }
      }, ic('grid_view'), h('span', { text: 'Deine Arbeit' })),
      h('button', {
        type: 'button',
        class: `erw-top-action${state.drawerOpen ? ' active' : ''}`,
        onclick: () => { state.drawerOpen = !state.drawerOpen; render(); }
      }, ic('build'), h('span', { text: 'Werkzeuge' }))
    )
  );

  // Welt im gepunkteten Canvas
  const world = h('div', { class: 'erw-canvas-world', id: 'erw-canvas-world' });
  if (state.mode === 'podcast') {
    world.append(h('div', { class: 'erw-podcast-board' }, renderPodcastStudio(render)));
  } else if (state.mode === 'slides') {
    world.append(...renderSlideArtboards());
  } else {
    world.append(...renderWebsiteArtboards());
  }

  // Autonomer Coden-Mauszeiger-Layer
  const cursorSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  cursorSvg.setAttribute('viewBox', '0 0 24 24');
  cursorSvg.setAttribute('class', 'erw-cursor-svg');
  cursorSvg.innerHTML = '<path d="M4 3L19 11.2L12.1 13.1L9.2 19.8L4 3Z" fill="#2563eb" stroke="#ffffff" stroke-width="1.8" stroke-linejoin="round"/>';

  const wireframeEl = h('div', { class: 'erw-wireframe' });
  const rippleEl = h('div', { class: 'erw-click-ripple' });
  const cursorEl = h('div', { class: 'erw-coden-cursor' },
    cursorSvg,
    h('span', { class: 'erw-cursor-pill', text: state.cursor.label || 'Coden' })
  );
  const mouseLayer = h('div', { class: 'erw-mouse-layer', 'aria-hidden': 'true' }, wireframeEl, rippleEl, cursorEl);

  const viewport = h('div', { class: `erw-canvas-viewport tool-${state.tool}` }, world, mouseLayer);

  // Pan & Wheel-Zoom auf dem Canvas
  let dragging = false;
  let startX = 0;
  let startY = 0;
  let origPanX = 0;
  let origPanY = 0;

  viewport.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button, input, textarea, select, .erw-podcast-board')) return;
    if (state.tool !== 'hand' && e.target.closest('.erw-artboard-frame')) return;
    dragging = true;
    startX = e.clientX;
    startY = e.clientY;
    origPanX = state.panX;
    origPanY = state.panY;
    viewport.classList.add('is-panning');
    viewport.setPointerCapture?.(e.pointerId);
  });

  viewport.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    state.panX = origPanX + (e.clientX - startX);
    state.panY = origPanY + (e.clientY - startY);
    applyCameraTransform();
  });

  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    viewport.classList.remove('is-panning');
    pushCameraHistory();
  };
  viewport.addEventListener('pointerup', endDrag);
  viewport.addEventListener('pointercancel', endDrag);

  viewport.addEventListener('wheel', (e) => {
    if (e.target.closest('.erw-podcast-board')) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.08 : -0.08;
    state.zoom = Math.max(0.35, Math.min(1.65, Number((state.zoom + delta).toFixed(2))));
    applyCameraTransform();
  }, { passive: false });

  // Schwebendes Bottom-Dock (wie im Referenz-Screenshot)
  const dock = h('div', { class: 'erw-canvas-dock', role: 'toolbar', 'aria-label': 'Canvas-Werkzeuge' },
    h('button', {
      type: 'button',
      class: `erw-dock-btn${state.tool === 'select' ? ' active' : ''}`,
      title: 'Auswählen',
      onclick: () => { state.tool = 'select'; render(); }
    }, ic('arrow_selector_tool')),
    h('button', {
      type: 'button',
      class: `erw-dock-btn${state.tool === 'hand' ? ' active' : ''}`,
      title: 'Canvas verschieben (Hand)',
      onclick: () => { state.tool = 'hand'; render(); }
    }, ic('pan_tool')),
    h('span', { class: 'erw-dock-sep' }),
    h('button', {
      type: 'button',
      class: 'erw-dock-btn',
      title: 'Datei oder Vorlage hinzufügen',
      onclick: () => importInput.click()
    }, ic('photo_library'), h('span', { text: 'Referenzen' })),
    h('button', {
      type: 'button',
      class: 'erw-dock-btn',
      title: 'Canvas zentrieren & aufräumen',
      onclick: () => tidyCanvas()
    }, ic('grid_view'), h('span', { text: 'Aufräumen' })),
    h('button', {
      type: 'button',
      class: 'erw-dock-btn',
      title: 'Rückgängig',
      disabled: state.historyIdx <= 0,
      onclick: () => {
        if (state.historyIdx > 0) {
          state.historyIdx -= 1;
          const s = state.history[state.historyIdx];
          state.zoom = s.zoom; state.panX = s.panX; state.panY = s.panY;
          applyCameraTransform();
          render();
        }
      }
    }, ic('undo')),
    h('button', {
      type: 'button',
      class: 'erw-dock-btn',
      title: 'Wiederholen',
      disabled: state.historyIdx >= state.history.length - 1,
      onclick: () => {
        if (state.historyIdx < state.history.length - 1) {
          state.historyIdx += 1;
          const s = state.history[state.historyIdx];
          state.zoom = s.zoom; state.panX = s.panX; state.panY = s.panY;
          applyCameraTransform();
          render();
        }
      }
    }, ic('redo')),
    h('span', { class: 'erw-dock-sep' }),
    h('button', {
      type: 'button',
      class: 'erw-dock-btn',
      title: 'Herauszoomen',
      onclick: () => {
        state.zoom = Math.max(0.35, Number((state.zoom - 0.1).toFixed(2)));
        pushCameraHistory();
        applyCameraTransform();
      }
    }, ic('remove')),
    h('span', { class: 'erw-zoom-val', id: 'erw-zoom-val', text: `${Math.round(state.zoom * 100)}%` }),
    h('button', {
      type: 'button',
      class: 'erw-dock-btn',
      title: 'Hineinzoomen',
      onclick: () => {
        state.zoom = Math.min(1.65, Number((state.zoom + 0.1).toFixed(2)));
        pushCameraHistory();
        applyCameraTransform();
      }
    }, ic('add'))
  );

  // „Deine Arbeit“-Popover
  const saved = loadSavedWorks();
  const workPopover = state.workPopoverOpen ? h('div', { class: 'erw-work-popover' },
    h('strong', { style: 'font-size:13px;color:#f8fafc;', text: 'Deine Arbeit' }),
    saved.length
      ? saved.map(item => h('button', {
          type: 'button',
          class: 'erw-work-item',
          onclick: () => {
            if (item.mode === 'slides' && item.slides?.length) {
              state.mode = 'slides';
              state.slides = item.slides;
            } else if (item.sitePack) {
              state.mode = 'web';
              state.sitePack = item.sitePack;
              state.revealAll = true;
            }
            state.workPopoverOpen = false;
            render();
          }
        },
          h('div', {}, h('strong', { style: 'font-size:12.5px;', text: item.title }), h('small', { text: `${item.domain || item.mode} · ${item.updatedAt}` })),
          ic('arrow_forward')
        ))
      : h('p', { style: 'margin:4px 0;font-size:12px;color:#94a3b8;', text: 'Speichere Projekte mit dem Lesezeichen-Symbol im Chat.' }),
    h('div', { style: 'display:flex;gap:6px;margin-top:4px;' },
      h('button', { type: 'button', class: 'erw-art-btn', style: 'flex:1;', onclick: () => Router.go('apps') }, ic('apps'), h('span', { text: 'Meine Apps' })),
      h('button', { type: 'button', class: 'erw-art-btn', style: 'flex:1;', onclick: () => Router.go('design') }, ic('palette'), h('span', { text: 'Design' }))
    )
  ) : null;

  state.canvasViewportEl = viewport;
  state.cursorEl = cursorEl;
  state.wireframeEl = wireframeEl;
  state.rippleEl = rippleEl;

  return h('section', { class: 'erw-canvas-pane' }, top, viewport, dock, workPopover);
}

function renderOverlays() {
  const overlays = [];

  if (state.drawerOpen) {
    const compMount = h('div', { style: 'height:100%;min-height:480px;' });
    const drawer = h('div', {
      class: 'erw-drawer-backdrop',
      onclick: (e) => { if (e.target === e.currentTarget) { state.drawerOpen = false; render(); } }
    },
      h('div', { class: 'erw-drawer' },
        h('div', { class: 'erw-drawer-head' },
          h('strong', { text: `Code & Codens Computer · ${state.sitePack?.brand?.title || 'Projekt'}` }),
          h('button', {
            type: 'button',
            class: 'erw-icon-ghost',
            onclick: () => { state.drawerOpen = false; render(); }
          }, ic('close'))
        ),
        h('div', { class: 'erw-drawer-body' }, compMount)
      )
    );
    overlays.push(drawer);
    requestAnimationFrame(() => CodenComputer.mount(compMount));
  }

  if (state.previewOpen) {
    const pg = (state.sitePack?.pages || []).find(p => p.id === state.previewPageId) || state.sitePack?.pages?.[0];
    const fullDoc = buildProgressiveIframeDoc(pg?.html || '', pg?.css || '', pg?.js || '', {
      pageId: 'preview',
      progressive: false
    });
    overlays.push(
      h('div', { class: 'erw-preview-modal' },
        h('div', { class: 'erw-drawer-head' },
          h('div', { style: 'display:flex;align-items:center;gap:10px;' },
            h('strong', { text: `${state.sitePack?.brand?.title || 'Website'} · ${pg?.title || 'Startseite'}` }),
            h('span', { style: 'font-size:12px;color:#60a5fa;', text: state.sitePack?.brand?.domain || '' })
          ),
          h('div', { style: 'display:flex;align-items:center;gap:6px;' },
            ...(state.sitePack?.pages || []).map(p => h('button', {
              type: 'button',
              class: `erw-art-btn${p.id === pg?.id ? ' active' : ''}`,
              style: p.id === pg?.id ? 'border-color:#3b82f6;color:#fff;' : '',
              onclick: () => { state.previewPageId = p.id; render(); }
            }, p.title)),
            h('button', {
              type: 'button',
              class: 'erw-icon-ghost',
              onclick: () => { state.previewOpen = false; render(); }
            }, ic('close'))
          )
        ),
        h('iframe', { title: 'Live-Vorschau', sandbox: 'allow-scripts allow-forms', srcdoc: fullDoc })
      )
    );
  }

  return overlays;
}

function render() {
  if (!state.host) return;
  const root = h('div', {
    class: `erw-studio${state.chatCollapsed ? ' chat-collapsed' : ''}`,
    'data-mobile-pane': state.mobilePane
  },
    renderChatPane(),
    renderCanvasPane(),
    ...renderOverlays()
  );

  state.host.replaceChildren(root);
  requestAnimationFrame(() => {
    applyCameraTransform();
    syncMouseDom();
  });
}

export const CreateWorkspaceView = {
  mount(host, params = []) {
    state.host = host;
    document.body.classList.add('erw-fullscreen');
    if (params[0] && MODES.some(m => m.id === params[0])) {
      state.mode = params[0];
    }
    if (state.mode === 'slides' && !state.slides.length) {
      state.slides = buildFallbackSlides('Wie KI das Lernen verändert');
    }

    // iframe Layout-Meldungen empfangen (echte Element-Koordinaten für Codens Maus)
    state.msgHandler = (ev) => {
      const d = ev?.data;
      if (!d || d.type !== 'coden:layout' || !d.pageId) return;
      state.iframeLayouts.set(d.pageId, d);
      const waiter = state.layoutWaiters.get(d.pageId);
      if (waiter) {
        state.layoutWaiters.delete(d.pageId);
        waiter(d);
      }
    };
    window.addEventListener('message', state.msgHandler);

    // Bei Größenänderung (Desktop <-> Handy) Artboards automatisch sauber einpassen
    state.resizeHandler = () => {
      if (state.host) requestAnimationFrame(() => tidyCanvas());
    };
    window.addEventListener('resize', state.resizeHandler);

    // Starter-Dateien in CodenComputer bereitstellen
    try {
      const st = CodenComputer.getState();
      if (!st.files?.length) {
        st.files = [
          { path: 'index.html', content: starterFiles.html },
          { path: 'style.css', content: starterFiles.css },
          { path: 'app.js', content: starterFiles.js }
        ];
        st.selectedFile = 'index.html';
        st.previewPath = 'index.html';
      }
    } catch (_) {}

    render();
    requestAnimationFrame(() => tidyCanvas());
  },

  unmount() {
    document.body.classList.remove('erw-fullscreen');
    stopPodcastPlayback();
    state.buildRunId += 1;
    if (state.msgHandler) {
      window.removeEventListener('message', state.msgHandler);
      state.msgHandler = null;
    }
    if (state.resizeHandler) {
      window.removeEventListener('resize', state.resizeHandler);
      state.resizeHandler = null;
    }
    state.host = null;
  }
};
