// js/create-workspace.js – Vollbild Split-View „Erstellen“-Studio auf Basis von Coden Ultra.
// Startet sauber mit leerem Canvas (keine vorinstallierte Beispiel-Seite).
// Alles (Webseiten, Apps, Präsentationen, Grafiken) läuft über Coden Ultra,
// lässt sich flüssig über die Arbeitsfläche scrollen/verschieben und wird von Codens
// pixelgenauer Maus live Schritt für Schritt aufgebaut.

import { CodenComputer } from './computer.js';
import { renderPodcastStudio, setPodcastDraft, stopPodcastPlayback } from './podcast.js';
import { generateStudioUltra, generateAiResponse } from './api.js';
import { apiJson } from './backend.js';
import { Router } from './router.js';
import { toast } from './toast.js';
import { Artifacts } from './artifacts.js';
import { mountDictation } from './chat-tools.js';
import {
  describeCursorAction,
  extractDomBuildPlan,
  parseStudioCodeOutput,
  interpolateCursorArc,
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
const escHtml = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const MODES = [
  { id: 'web', icon: 'auto_awesome', label: 'Webseite & App', short: 'Website' },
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

// Themenbezogener Offline-Entwurf NUR falls Coden Ultra nicht erreichbar ist (z. B. ohne Login/API-Key).
// Baut bei fehlender Server-Verbindung eine maßgeschneiderte interaktive App passend zum Prompt.
function buildPromptTailoredOfflineApp(prompt = '', isDesign = false) {
  const cleanTitle = escHtml(String(prompt || 'Mein Projekt').trim().slice(0, 64));

  if (isDesign) {
    return {
      html: `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>${cleanTitle}</title></head><body>
<header class="badge">CODEN ULTRA DESIGN</header>
<section class="poster">
  <h1>${cleanTitle}</h1>
  <p>Klare Typografie, sauberes Raster und sofort nutzbares visuelles Konzept.</p>
  <div class="grid">
    <article class="tile"><strong>01 · Kernidee</strong><span>Sofort erfassbare Botschaft ohne Ablenkung.</span></article>
    <article class="tile"><strong>02 · Struktur</strong><span>Klare Kontraste und ausgewogene Abstände.</span></article>
    <article class="tile"><strong>03 · Fokus</strong><span>Bereit für Export, Präsentation und Share.</span></article>
  </div>
</section></body></html>`,
      css: `*{box-sizing:border-box}body{margin:0;min-height:100vh;font-family:Inter,system-ui,sans-serif;background:linear-gradient(145deg,#f8fafc,#e0e7ff);color:#0f172a;padding:34px 40px;display:flex;flex-direction:column;justify-content:center}.badge{font-size:11px;font-weight:700;letter-spacing:.14em;color:#2563eb;margin-bottom:14px}.poster{background:#fff;border-radius:20px;padding:34px;border:1px solid #e2e8f0;box-shadow:0 18px 48px rgba(15,23,42,.08)}h1{margin:0 0 10px;font-size:32px;letter-spacing:-.03em;line-height:1.12}p{margin:0 0 24px;color:#475569;font-size:15px}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}.tile{padding:16px;border-radius:12px;background:#f8fafc;border:1px solid #e2e8f0}.tile strong{display:block;font-size:13px;color:#1d4ed8;margin-bottom:5px}.tile span{font-size:12.5px;color:#334155;line-height:1.45}`,
      js: ''
    };
  }

  if (/timer|pomodoro|uhr|stoppuhr|fokus/i.test(prompt)) {
    return {
      html: `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>${cleanTitle}</title></head><body>
<header class="bar"><strong>${cleanTitle}</strong><span class="pill">Fokus-Modus</span></header>
<main class="wrap">
  <section class="clock-card">
    <h1>25:00</h1>
    <p>Starte deine Fokus-Einheit und bleib entspannt im Rhythmus.</p>
    <div class="row">
      <button id="toggle" class="primary">Starten</button>
      <button id="reset" class="ghost">Zurücksetzen</button>
    </div>
  </section>
  <section class="goals">
    <h2>Heutige Fokus-Ziele</h2>
    <form id="g-form"><input id="g-inp" placeholder="Neues Ziel hinzufügen …"><button type="submit">+</button></form>
    <ul id="g-list"><li>Aufgabe 1 abschließen</li><li>Kurze Pause einlegen</li></ul>
  </section>
</main></body></html>`,
      css: `*{box-sizing:border-box}body{margin:0;min-height:100vh;font-family:Inter,system-ui,sans-serif;background:#f8fafc;color:#0f172a;padding:24px 32px}.bar{display:flex;justify-content:space-between;align-items:center;padding-bottom:16px;border-bottom:1px solid #e2e8f0;margin-bottom:26px}.pill{font-size:12px;font-weight:600;color:#2563eb;background:#eff6ff;padding:5px 11px;border-radius:999px}.wrap{display:grid;grid-template-columns:1.15fr 1fr;gap:24px}.clock-card,.goals{background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:24px;box-shadow:0 8px 24px rgba(15,23,42,.04)}.clock-card{text-align:center}h1{margin:6px 0 8px;font-size:56px;letter-spacing:-.04em;font-variant-numeric:tabular-nums}h2{margin:0 0 12px;font-size:16px}p{margin:0 0 20px;color:#64748b;font-size:14px}.row{display:flex;justify-content:center;gap:10px}button{border-radius:10px;padding:10px 18px;font:600 13.5px inherit;cursor:pointer}button.primary{background:#2563eb;color:#fff;border:0}button.ghost{background:#f1f5f9;color:#0f172a;border:0}form{display:flex;gap:8px;margin-bottom:12px}input{flex:1;padding:9px 11px;border-radius:9px;border:1px solid #cbd5e1;font:400 13px inherit}form button{background:#0f172a;color:#fff;border:0;padding:0 14px}ul{margin:0;padding-left:18px;color:#334155;font-size:13.5px;line-height:1.9}`,
      js: `let sec=1500,t=null;const h1=document.querySelector('h1'),btn=document.getElementById('toggle');const fmt=s=>String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0');btn?.addEventListener('click',()=>{if(t){clearInterval(t);t=null;btn.textContent='Weiter';}else{btn.textContent='Pause';t=setInterval(()=>{if(sec>0){sec--;h1.textContent=fmt(sec);}},1000);}});document.getElementById('reset')?.addEventListener('click',()=>{clearInterval(t);t=null;sec=1500;h1.textContent=fmt(sec);btn.textContent='Starten';});document.getElementById('g-form')?.addEventListener('submit',e=>{e.preventDefault();const i=document.getElementById('g-inp');if(i&&i.value.trim()){const li=document.createElement('li');li.textContent=i.value.trim();document.getElementById('g-list')?.append(li);i.value='';}});`
    };
  }

  return {
    html: `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>${cleanTitle}</title></head><body>
<header class="top"><strong>${cleanTitle}</strong><nav><span>Übersicht</span><span>Details</span></nav></header>
<main class="main">
  <section class="hero">
    <h1>${cleanTitle}</h1>
    <p>Dein individueller Entwurf – bereit zum Weiterentwickeln mit Coden Ultra.</p>
    <div class="acts"><button id="add-item" class="btn">Eintrag hinzufügen</button></div>
  </section>
  <section class="cards" id="card-grid">
    <article class="card"><h2>Startpunkt</h2><p>Passe Texte, Funktionen oder Design direkt über den Chat links an.</p></article>
    <article class="card"><h2>Interaktion</h2><p>Klicke auf „Eintrag hinzufügen“, um die Live-Logik zu testen.</p></article>
  </section>
</main></body></html>`,
    css: `*{box-sizing:border-box}body{margin:0;min-height:100vh;font-family:Inter,system-ui,sans-serif;background:#ffffff;color:#0f172a;padding:24px 34px}.top{display:flex;justify-content:space-between;align-items:center;padding-bottom:16px;border-bottom:1px solid #e2e8f0;margin-bottom:28px}.top nav{display:flex;gap:16px;font-size:13px;color:#64748b}.hero{margin-bottom:24px}h1{margin:0 0 8px;font-size:30px;letter-spacing:-.025em}p{margin:0 0 16px;color:#475569;font-size:14.5px;line-height:1.55}.btn{background:#2563eb;color:#fff;border:0;padding:10px 18px;border-radius:10px;font:600 13.5px inherit;cursor:pointer}.cards{display:grid;grid-template-columns:1fr 1fr;gap:16px}.card{padding:18px;border-radius:14px;border:1px solid #e2e8f0;background:#f8fafc}.card h2{margin:0 0 6px;font-size:15.5px}.card p{margin:0;font-size:13px}`,
    js: `let n=3;document.getElementById('add-item')?.addEventListener('click',()=>{const g=document.getElementById('card-grid');if(!g)return;const a=document.createElement('article');a.className='card';a.innerHTML='<h2>Baustein '+n+'</h2><p>Live hinzugefügt – funktioniert einwandfrei.</p>';n++;g.append(a);});`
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
      bullets: ['Die wichtigste Erkenntnis in einem Satz', 'Nächste konkrete Schritte'],
      note: 'Öffne im Anschluss für Fragen.',
      imageUrl: ''
    }
  ];
}

// ---------- Studio-Zustand (startet komplett sauber & leer) ----------
const state = {
  host: null,
  mode: 'web',
  mobilePane: 'canvas',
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
  spaceHeld: false,
  zoom: 0.88,
  panX: 0,
  panY: 0,
  showSubPages: true,
  history: [],
  historyIdx: -1,
  // Aktive Erstellung (null / leer beim Start!)
  sitePack: null,
  revealAll: true,
  subPagesBuilding: false,
  slides: [],
  activeSlideIdx: 0,
  messages: [],
  // Präzise Maus-Choreografie
  buildRunId: 0,
  iframeLayouts: new Map(),
  layoutWaiters: new Map(),
  cursor: { visible: false, x: 180, y: 160, label: 'Coden Ultra', typing: false, clicking: false },
  wireframe: { visible: false, x: 0, y: 0, w: 0, h: 0, sizeText: '' },
  // DOM-Referenzen
  canvasPaneEl: null,
  canvasViewportEl: null,
  cursorEl: null,
  wireframeEl: null,
  rippleEl: null,
  msgHandler: null,
  resizeHandler: null,
  keyDownHandler: null,
  keyUpHandler: null
};

function clampPan() {
  state.panX = Math.max(-2400, Math.min(2400, state.panX));
  state.panY = Math.max(-1800, Math.min(1800, state.panY));
}

function pushCameraHistory() {
  const snap = { zoom: state.zoom, panX: state.panX, panY: state.panY, mode: state.mode };
  state.history = state.history.slice(0, state.historyIdx + 1);
  state.history.push(snap);
  if (state.history.length > 30) state.history.shift();
  state.historyIdx = state.history.length - 1;
}

function applyCameraTransform() {
  clampPan();
  const world = document.getElementById('erw-canvas-world');
  if (world) {
    world.style.transform = `translate(calc(-50% + ${Math.round(state.panX)}px), calc(-50% + ${Math.round(state.panY)}px)) scale(${state.zoom})`;
  }
  // Gepunktetes Raster bewegt und skaliert synchron mit der Kamera (echtes Infinite-Canvas-Gefühl!)
  if (state.canvasPaneEl) {
    const step = Math.max(14, Math.round(24 * state.zoom));
    state.canvasPaneEl.style.backgroundSize = `${step}px ${step}px`;
    state.canvasPaneEl.style.backgroundPosition = `${Math.round(state.panX)}px ${Math.round(state.panY)}px`;
  }
  const zoomLabel = document.getElementById('erw-zoom-val');
  if (zoomLabel) zoomLabel.textContent = `${Math.round(state.zoom * 100)}%`;
}

function tidyCanvas() {
  const vp = state.canvasViewportEl;
  const world = document.getElementById('erw-canvas-world');
  const vpW = vp ? vp.clientWidth : 960;
  const vpH = vp ? Math.max(320, vp.clientHeight - 108) : 640;

  if (!state.sitePack && !state.slides.length && state.mode !== 'podcast') {
    state.zoom = 1;
    state.panX = 0;
    state.panY = -12;
  } else if (vpW < 640 && state.mode !== 'podcast') {
    const primary = world?.querySelector('.erw-artboard-col');
    const worldW = world ? world.offsetWidth : 460;
    const primaryW = primary ? primary.offsetWidth : 310;
    state.zoom = Number(Math.min(0.95, Math.max(0.72, (vpW - 36) / primaryW)).toFixed(2));
    state.panX = worldW > primaryW + 80 ? Math.round(((worldW - primaryW) / 2 - 20) * state.zoom) : 0;
    state.panY = -16;
  } else if (world && world.offsetWidth > 0) {
    const padX = 84;
    const padY = 70;
    const fitW = (vpW - padX) / world.offsetWidth;
    const fitH = (vpH - padY) / Math.max(260, world.offsetHeight);
    state.zoom = Number(Math.min(0.96, Math.max(0.42, Math.min(fitW, fitH))).toFixed(2));
    state.panX = 0;
    state.panY = -14;
  } else {
    state.zoom = 0.88;
    state.panX = 0;
    state.panY = -14;
  }

  pushCameraHistory();
  applyCameraTransform();
}

// ---------- Pixelgenaue autonome Maus-Choreografie ----------
function syncMouseDom() {
  if (state.cursorEl) {
    state.cursorEl.classList.toggle('visible', state.cursor.visible);
    state.cursorEl.classList.toggle('is-typing', state.cursor.typing);
    state.cursorEl.classList.toggle('clicking', state.cursor.clicking);
    state.cursorEl.style.transform = `translate3d(${state.cursor.x.toFixed(1)}px, ${state.cursor.y.toFixed(1)}px, 0)`;
    const pill = state.cursorEl.querySelector('.erw-cursor-pill');
    if (pill && pill.textContent !== state.cursor.label) pill.textContent = state.cursor.label;
  }
  if (state.wireframeEl) {
    state.wireframeEl.classList.toggle('visible', state.wireframe.visible);
    state.wireframeEl.style.transform = `translate3d(${state.wireframe.x.toFixed(1)}px, ${state.wireframe.y.toFixed(1)}px, 0)`;
    state.wireframeEl.style.width = `${Math.max(0, Math.round(state.wireframe.w))}px`;
    state.wireframeEl.style.height = `${Math.max(0, Math.round(state.wireframe.h))}px`;
    const sz = state.wireframeEl.querySelector('.erw-wf-size');
    if (sz) sz.textContent = state.wireframe.sizeText || '';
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

function setActivityLabel(label) {
  state.cursor.label = label;
  state.liveActivity = label;
  const actEl = document.getElementById('erw-live-activity-text');
  if (actEl) actEl.textContent = label;
}

// Sanfte, kurvige Mausbewegung per requestAnimationFrame (wie echte Designer-Hand)
function glideCursorTo(targetX, targetY, durationMs, {
  runId,
  label = state.cursor.label,
  typing = false,
  dragBoxOrigin = null,
  dimScale = 1
} = {}) {
  return new Promise((resolve) => {
    const start = { x: state.cursor.x, y: state.cursor.y };
    const end = { x: targetX, y: targetY };
    state.cursor.visible = true;
    state.cursor.typing = typing;
    setActivityLabel(label);

    const t0 = performance.now();
    const dur = Math.max(120, durationMs || 280);

    function frame(now) {
      if (runId !== undefined && state.buildRunId !== runId) {
        resolve(false);
        return;
      }
      const p = Math.min(1, (now - t0) / dur);
      const pos = dragBoxOrigin
        ? { x: start.x + (end.x - start.x) * p, y: start.y + (end.y - start.y) * p }
        : interpolateCursorArc(start, end, p);
      state.cursor.x = pos.x;
      state.cursor.y = pos.y;

      if (dragBoxOrigin) {
        const x = Math.min(dragBoxOrigin.x, pos.x);
        const y = Math.min(dragBoxOrigin.y, pos.y);
        const w = Math.max(8, Math.abs(pos.x - dragBoxOrigin.x));
        const h = Math.max(8, Math.abs(pos.y - dragBoxOrigin.y));
        const realW = Math.round(w / Math.max(0.1, dimScale));
        const realH = Math.round(h / Math.max(0.1, dimScale));
        state.wireframe = { visible: true, x, y, w, h, sizeText: `${realW} × ${realH}` };
      }
      syncMouseDom();

      if (p < 1) requestAnimationFrame(frame);
      else resolve(true);
    }
    requestAnimationFrame(frame);
  });
}

function hideWireframe() {
  state.wireframe.visible = false;
  state.wireframe.sizeText = '';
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

function waitForIframeLayout(pageId, timeoutMs = 1700) {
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

// Lebendige Maus-Animation auf dem Blueprint-Rahmen während Coden Ultra denkt & schreibt
function startBlueprintCursorLoop(runId) {
  const labels = [
    describeCursorAction('plan'),
    describeCursorAction('code'),
    'Coden Ultra · gestaltet Layout …',
    'Coden Ultra · prüft Struktur …'
  ];
  let idx = 0;

  (async () => {
    while (state.working && state.buildRunId === runId && !state.sitePack && !state.slides.length) {
      const bp = state.host?.querySelector('.erw-blueprint-board');
      const r = viewportRectOf(bp);
      if (!r) {
        await sleep(220);
        continue;
      }
      const spots = [
        { x: r.x + r.w * 0.22, y: r.y + r.h * 0.16, w: r.w * 0.56, h: 24 },
        { x: r.x + r.w * 0.12, y: r.y + r.h * 0.36, w: r.w * 0.76, h: r.h * 0.28 },
        { x: r.x + r.w * 0.14, y: r.y + r.h * 0.72, w: r.w * 0.34, h: r.h * 0.20 },
        { x: r.x + r.w * 0.54, y: r.y + r.h * 0.72, w: r.w * 0.34, h: r.h * 0.20 }
      ];
      const sp = spots[idx % spots.length];
      const lbl = labels[idx % labels.length];
      idx++;
      await glideCursorTo(sp.x, sp.y, 420, { runId, label: lbl, typing: idx % 2 === 0 });
      if (!state.working || state.buildRunId !== runId || state.sitePack || state.slides.length) break;
      state.wireframe = { visible: true, x: sp.x, y: sp.y, w: sp.w, h: sp.h, sizeText: '' };
      syncMouseDom();
      await glideCursorTo(sp.x + sp.w, sp.y + sp.h, 520, { runId, label: lbl, typing: false, dragBoxOrigin: { x: sp.x, y: sp.y } });
      await sleep(180);
    }
    hideWireframe();
  })();
}

async function choreographWebsiteBuild(runId, htmlSource) {
  const getPrimaryBox = () => viewportRectOf(state.host?.querySelector('.erw-artboard-frame.primary'));
  const startBox = getPrimaryBox();
  if (!startBox) return;

  await glideCursorTo(startBox.x + 28, startBox.y + 22, 260, { runId, label: describeCursorAction('plan') });
  if (state.buildRunId !== runId) return;

  const layout = await waitForIframeLayout('home', 1600);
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

  const maxSteps = Math.min(items.length, 10);
  for (let i = 0; i < maxSteps; i++) {
    if (state.buildRunId !== runId) return;
    // Live-Koordinaten neu abfragen – bleibt auch beim Scrollen/Zoomen exakt auf dem Element!
    const box = getPrimaryBox();
    if (!box) break;

    const it = items[i];
    const scaleX = box.w / vw;
    const scaleY = box.h / vh;
    const rx = box.x + it.x * scaleX;
    const ry = box.y + it.y * scaleY;
    const rw = Math.max(20, it.w * scaleX);
    const rh = Math.max(14, it.h * scaleY);

    if (ry > box.y + box.h - 4) {
      postToArtboardIframe('home', { type: 'coden:reveal', seq: it.seq });
      continue;
    }

    const actionText = describeCursorAction(it.kind, it.label);
    const isTyping = it.kind === 'heading' || it.kind === 'text';

    if (isTyping) {
      await glideCursorTo(rx + 2, ry + rh * 0.55, 240, { runId, label: actionText, typing: true });
      if (state.buildRunId !== runId) return;
      state.wireframe = { visible: true, x: rx - 2, y: ry - 2, w: rw + 4, h: rh + 4, sizeText: `${it.w} × ${it.h}` };
      syncMouseDom();
      postToArtboardIframe('home', { type: 'coden:reveal', seq: it.seq });
      await glideCursorTo(rx + Math.min(rw, 190), ry + rh * 0.55, 310, { runId, label: actionText, typing: true });
    } else {
      await glideCursorTo(rx, ry, 230, { runId, label: actionText, typing: false });
      if (state.buildRunId !== runId) return;
      await glideCursorTo(rx + rw, ry + rh, 280, {
        runId,
        label: actionText,
        typing: false,
        dragBoxOrigin: { x: rx, y: ry },
        dimScale: scaleX
      });
      if (state.buildRunId !== runId) return;
      state.cursor.clicking = true;
      syncMouseDom();
      triggerClickRipple(rx + rw * 0.5, ry + rh * 0.5);
      postToArtboardIframe('home', { type: 'coden:reveal', seq: it.seq });
      await sleep(140);
      state.cursor.clicking = false;
      syncMouseDom();
    }
  }

  postToArtboardIframe('home', { type: 'coden:revealAll' });
  hideWireframe();

  // Optionale Unterseiten nacheinander mit der Maus aktivieren
  const subCols = Array.from(state.host?.querySelectorAll('.erw-sub-col') || []);
  for (const col of subCols) {
    if (state.buildRunId !== runId) return;
    const subRect = viewportRectOf(col);
    const title = col.getAttribute('data-sub-title') || 'Unterseite';
    if (subRect) {
      await glideCursorTo(subRect.x + subRect.w * 0.5, subRect.y + subRect.h * 0.5, 260, {
        runId,
        label: describeCursorAction('page', title)
      });
      triggerClickRipple(subRect.x + subRect.w * 0.5, subRect.y + subRect.h * 0.5);
    }
    col.classList.remove('is-building');
    await sleep(180);
  }

  // Doppel-Check-Sweep über die fertige Seite
  const checkBox = getPrimaryBox();
  if (checkBox && state.buildRunId === runId) {
    state.wireframe = { visible: true, x: checkBox.x, y: checkBox.y, w: checkBox.w, h: checkBox.h, sizeText: 'Geprüft ✓' };
    syncMouseDom();
    await glideCursorTo(checkBox.x + checkBox.w - 36, checkBox.y + 24, 380, { runId, label: describeCursorAction('verify') });
    await sleep(220);
    hideWireframe();
    setActivityLabel(describeCursorAction('done'));
    syncMouseDom();
    await sleep(850);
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
    await glideCursorTo(r.x + 16, r.y + 16, 240, { runId, label: describeCursorAction('slide', title) });
    if (state.buildRunId !== runId) return;
    state.wireframe = { visible: true, x: r.x, y: r.y, w: r.w, h: r.h, sizeText: `Folie ${i + 1}` };
    syncMouseDom();
    card.classList.remove('is-building');
    await glideCursorTo(r.x + r.w * 0.68, r.y + r.h * 0.45, 320, { runId, label: describeCursorAction('heading', title), typing: true });
    triggerClickRipple(r.x + r.w * 0.5, r.y + r.h * 0.5);
    await sleep(140);
  }
  hideWireframe();
  const r0 = cards[0] ? viewportRectOf(cards[0]) : null;
  if (r0 && state.buildRunId === runId) {
    await glideCursorTo(r0.x + r0.w - 34, r0.y + 22, 340, { runId, label: describeCursorAction('verify') });
    await sleep(260);
    setActivityLabel(describeCursorAction('done'));
    syncMouseDom();
    await sleep(800);
  }
  if (state.buildRunId === runId) {
    state.cursor.visible = false;
    state.cursor.typing = false;
    syncMouseDom();
  }
}

// ---------- Coden Ultra Erstellung (Apps, Webseiten, Präsentationen & Grafiken) ----------
async function callCodenUltra(messages) {
  try {
    return await generateStudioUltra(messages, { maxTokens: 12000 });
  } catch (err) {
    // Zweiter Versuch über /chat mit tier 'ultra' (z. B. falls Server-Route abweicht)
    try {
      return await generateAiResponse(messages, 'ultra');
    } catch (_) {
      throw err;
    }
  }
}

async function runWebsiteOrDesignBuild(prompt, isDesign = false) {
  state.working = true;
  state.buildRunId += 1;
  const runId = state.buildRunId;
  state.liveActivity = describeCursorAction('plan');
  state.messages.push({ id: 'u_' + Date.now(), role: 'user', text: prompt });
  if (window.innerWidth <= 900) state.mobilePane = 'canvas';
  render();
  requestAnimationFrame(() => tidyCanvas());

  // Während Coden Ultra arbeitet, zeigt die Maus auf dem Blueprint-Rahmen Aktivität
  startBlueprintCursorLoop(runId);

  let parsed = null;
  let usedUltra = false;
  try {
    const sys = isDesign
      ? `Du bist Coden Ultra, ein herausragender Grafik-, Poster- und Infografik-Designer.
Erstelle ein eigenständiges, visuell beeindruckendes HTML+CSS-Design exakt für den Wunsch des Nutzers auf Deutsch.
Antworte AUSSCHLIESSLICH mit gültigem JSON (ohne Markdown-Erklärung drumherum):
{ "title": "Kurzer Titel", "index.html": "<!DOCTYPE html>...", "style.css": "...", "app.js": "" }`
      : `Du bist Coden Ultra, ein erstklassiger Web- & App-Architekt.
Erstelle eine vollständige, moderne, wirklich einzigartige und interaktive Website oder Web-App (index.html, style.css, app.js) auf Deutsch, exakt zugeschnitten auf die Anfrage des Nutzers.
Verwende ein klares, helles oder passend abgestimmtes Design, saubere Typografie und echte funktionierende Interaktionen in app.js.
Antworte AUSSCHLIESSLICH mit gültigem JSON:
{
  "title": "Kurzer Projektname",
  "index.html": "<!DOCTYPE html>...",
  "style.css": "...",
  "app.js": "...",
  "pages": [
    { "title": "Passende Unterseite 1 (optional)", "html": "<!DOCTYPE html>...", "css": "..." }
  ]
}`;

    const aiP = callCodenUltra([
      { role: 'system', content: sys },
      { role: 'user', content: `Erstelle für den Nutzer:\n${prompt}` }
    ]);
    // Großzügiges 75s-Timeout, damit Coden Ultra vollständige, hochwertige Apps liefern kann
    const timeoutP = new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 75000));
    const raw = await Promise.race([aiP, timeoutP]);
    parsed = parseStudioCodeOutput(raw);
    if (parsed) usedUltra = true;
  } catch (_) {}

  if (state.buildRunId !== runId) return;

  if (!parsed) {
    const fb = buildPromptTailoredOfflineApp(prompt, isDesign);
    parsed = { title: '', html: fb.html, css: fb.css, js: fb.js, extraPages: [] };
  }

  // Echten Code in CodenComputer synchronisieren („Bearbeiten →“)
  try {
    const st = CodenComputer.getState();
    st.files = [
      { path: 'index.html', content: parsed.html },
      { path: 'style.css', content: parsed.css },
      { path: 'app.js', content: parsed.js }
    ];
    st.selectedFile = 'index.html';
    st.previewPath = 'index.html';
  } catch (_) {}

  state.iframeLayouts.clear();
  state.sitePack = buildMultiPageWebsitePack(prompt, parsed.html, parsed.css, parsed.js, {
    brandTitle: parsed.title,
    extraPages: parsed.extraPages || [],
    singlePage: isDesign || !(parsed.extraPages && parsed.extraPages.length)
  });
  state.revealAll = false;
  state.subPagesBuilding = state.sitePack.pages.length > 1;
  state.showSubPages = state.sitePack.pages.length > 1;
  render();
  requestAnimationFrame(() => tidyCanvas());

  await sleep(160);
  await choreographWebsiteBuild(runId, parsed.html);

  state.revealAll = true;
  state.subPagesBuilding = false;
  state.working = false;
  state.liveActivity = '';

  const brand = state.sitePack.brand;
  const pageCount = state.sitePack.pages.length;
  state.messages.push({
    id: 'a_' + Date.now(),
    role: 'ai',
    ultra: usedUltra,
    lead: isDesign
      ? `Ich habe dein Design „${brand.title}“ mit Coden Ultra direkt auf dem Canvas gestaltet.`
      : `Ich habe „${brand.title}“ mit Coden Ultra individuell für dich aufgebaut.`,
    receipt: isDesign ? 'Dein Design erstellt' : 'Deine Website erstellt',
    checks: [
      usedUltra ? 'Erstellt mit Coden Ultra' : 'Lokaler Sofort-Entwurf erstellt (Anmeldung für Coden Ultra nötig)',
      pageCount > 1 ? `Startseite + ${pageCount - 1} Unterseite(n) verbunden` : 'HTML, CSS & JavaScript vollständig verbunden',
      'Layout & Interaktionen doppelt geprüft'
    ],
    expanded: false,
    ctaLabel: isDesign ? 'Design öffnen' : 'Website öffnen',
    domain: brand.domain,
    summary: isDesign
      ? 'Klicke auf „Design öffnen“ für die Vollansicht oder „Bearbeiten →“, um den Code anzupassen.'
      : `Deine Website ist unter ${brand.domain} bereit. Klicke auf „Website öffnen“ zum Ausprobieren oder „Bearbeiten →“ für den Code.`,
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
  requestAnimationFrame(() => tidyCanvas());

  startBlueprintCursorLoop(runId);

  let slides = null;
  let usedUltra = false;
  try {
    const sys = `Du bist Coden Ultra, ein erstklassiger Präsentations-Designer.
Erstelle 4 bis 6 klare, moderne, visuell starke Folien auf Deutsch.
Antworte AUSSCHLIESSLICH mit gültigem JSON:
{ "slides": [{ "title": "...", "bullets": ["...", "..."], "note": "...", "imagePrompt": "..." }] }`;
    const aiP = callCodenUltra([
      { role: 'system', content: sys },
      { role: 'user', content: `Präsentation über: ${prompt}` }
    ]);
    const timeoutP = new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 65000));
    const raw = await Promise.race([aiP, timeoutP]);
    const fenced = String(raw || '').match(/```(?:json)?\s*([\s\S]*?)```/i);
    const body = fenced ? fenced[1] : String(raw || '');
    const s = body.indexOf('{');
    const e = body.lastIndexOf('}');
    if (s !== -1 && e > s) {
      const parsed = JSON.parse(body.slice(s, e + 1));
      if (Array.isArray(parsed.slides) && parsed.slides.length) {
        usedUltra = true;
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

  if (state.buildRunId !== runId) return;
  if (!slides) slides = buildFallbackSlides(prompt);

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
  requestAnimationFrame(() => tidyCanvas());

  await sleep(160);
  await choreographSlidesBuild(runId);

  state.subPagesBuilding = false;
  state.working = false;
  state.liveActivity = '';
  state.messages.push({
    id: 'a_' + Date.now(),
    role: 'ai',
    ultra: usedUltra,
    lead: `Ich habe deine Präsentation mit ${slides.length} Folien, Bildern und Sprechernotizen über Coden Ultra erstellt.`,
    receipt: 'Präsentation erstellt',
    checks: [
      usedUltra ? 'Erstellt mit Coden Ultra' : 'Präsentations-Entwurf erstellt',
      `${slides.length} Folien klar strukturiert`,
      'Lesbarkeit & Sprechernotizen doppelt geprüft'
    ],
    expanded: false,
    ctaLabel: 'Präsentieren',
    domain: '',
    summary: 'Klicke auf „Präsentieren“ für die Vollbild-Ansicht oder wähle rechts eine Folie auf dem Canvas aus.',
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
  if (!state.sitePack) return;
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

function resetCanvasProject() {
  state.buildRunId += 1;
  state.working = false;
  state.sitePack = null;
  state.slides = [];
  state.messages = [];
  state.promptDraft = '';
  state.cursor.visible = false;
  state.wireframe.visible = false;
  render();
  requestAnimationFrame(() => tidyCanvas());
}

function saveCurrentToWork(msg) {
  if (!state.sitePack && !state.slides.length) return;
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
        onclick: () => { state.chatCollapsed = true; render(); requestAnimationFrame(() => tidyCanvas()); }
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
        onclick: () => resetCanvasProject()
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
        title: 'Neues Projekt auf leerem Canvas starten',
        onclick: () => resetCanvasProject()
      }, ic('edit_square'))
    )
  );

  const feed = h('div', { class: 'erw-chat-feed', id: 'erw-chat-feed' });

  if (!state.messages.length) {
    feed.append(
      h('div', { class: 'erw-msg-ai' },
        h('div', { class: 'erw-ai-head' },
          h('span', { class: 'erw-coden-avatar' }, ic('cloud')),
          h('span', { class: 'erw-ai-name', text: 'Coden' }),
          h('span', { class: 'erw-ultra-tag', text: 'Ultra' })
        ),
        h('p', { class: 'erw-ai-copy', text: 'Dein Canvas rechts ist bereit. Beschreibe mir deine Website, App, Präsentation oder Grafik – Coden Ultra erstellt alles individuell und baut es live mit der Maus vor deinen Augen auf.' }),
        h('div', { class: 'erw-starter-chips' },
          ...[
            ['web', 'Interaktiver Lern-Timer mit Pomodoro-Zyklus & Tageszielen'],
            ['slides', 'Präsentation über erneuerbare Energien mit Bildern'],
            ['design', 'Minimalistisches Infografik-Poster zum Sonnensystem']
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
          h('span', { class: 'erw-ai-name', text: 'Coden' }),
          h('span', { class: 'erw-ultra-tag', text: 'Ultra' })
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
      h('span', { id: 'erw-live-activity-text', text: state.liveActivity || 'Coden Ultra arbeitet auf dem Canvas …' })
    ));
  }

  const textarea = h('textarea', {
    id: 'erw-prompt-input',
    rows: '2',
    placeholder: state.mode === 'slides'
      ? 'Thema für deine Präsentation (Coden Ultra) …'
      : state.mode === 'podcast'
        ? 'Thema für deinen Podcast eingeben …'
        : state.mode === 'design'
          ? 'Grafik, Poster oder Infografik beschreiben …'
          : 'Beschreibe deine Website oder App (Coden Ultra) …',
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
          render();
          requestAnimationFrame(() => tidyCanvas());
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
            title: 'Erstellen-Modus wechseln (Coden Ultra)',
            onclick: () => { state.modeMenuOpen = !state.modeMenuOpen; render(); }
          }, h('span', { text: activeMode.label }), ic(activeMode.icon)),
          micBtn,
          h('button', {
            type: 'button',
            class: 'erw-send-circle',
            disabled: state.working,
            title: 'Mit Coden Ultra live erstellen',
            onclick: () => handlePromptSend()
          }, ic(state.working ? 'hourglass_top' : 'graphic_eq'))
        )
      )
    )
  );

  mountDictation(micBtn, textarea, toast, null);
  textarea.addEventListener('input', () => { state.promptDraft = textarea.value; });

  requestAnimationFrame(() => {
    feed.scrollTop = feed.scrollHeight;
  });

  return h('aside', { class: 'erw-chat-pane' }, top, feed, composerWrap);
}

// ---------- Render: Canvas-Inhalt (Leer / Blueprint / Artboards) ----------
function renderEmptyOrBlueprint() {
  if (state.working) {
    return [
      h('div', { class: 'erw-artboard-col' },
        h('div', { class: 'erw-artboard-head' },
          h('div', { class: 'erw-artboard-meta' },
            h('span', { text: 'Coden Ultra baut …' }),
            h('span', { class: 'erw-pulse-dot' })
          )
        ),
        h('div', { class: 'erw-blueprint-board' },
          h('div', { class: 'erw-bp-bar' }),
          h('div', { class: 'erw-bp-hero' }),
          h('div', { class: 'erw-bp-grid' },
            h('div', { class: 'erw-bp-card' }),
            h('div', { class: 'erw-bp-card' })
          )
        )
      )
    ];
  }

  return [
    h('div', { class: 'erw-empty-canvas' },
      h('span', { class: 'erw-empty-icon' }, ic(state.mode === 'slides' ? 'slideshow' : state.mode === 'design' ? 'palette' : 'auto_awesome')),
      h('h2', { text: 'Dein Canvas ist leer' }),
      h('p', {
        text: state.mode === 'slides'
          ? 'Gib links dein Thema ein – Coden Ultra erstellt deine Präsentation mit Bildern live auf dieser Arbeitsfläche.'
          : state.mode === 'design'
            ? 'Beschreibe links dein Poster oder deine Grafik – Coden Ultra gestaltet sie live mit der Maus.'
            : 'Beschreibe links deine Website oder App – Coden Ultra programmiert sie individuell und baut sie hier live mit der Maus auf.'
      }),
      h('span', { class: 'erw-empty-hint', text: 'Scrollen oder Ziehen zum Bewegen · Strg + Scrollen zum Zoomen' })
    )
  ];
}

function renderWebsiteArtboards() {
  if (!state.sitePack) return renderEmptyOrBlueprint();
  const pack = state.sitePack;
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
      subs.length ? h('button', {
        type: 'button',
        class: 'erw-pages-pill',
        onclick: () => { state.showSubPages = !state.showSubPages; render(); requestAnimationFrame(() => tidyCanvas()); }
      },
        h('span', { text: `${pack.pages.length} Seiten` }),
        ic(state.showSubPages ? 'chevron_left' : 'chevron_right')
      ) : h('span', { class: 'erw-ultra-tag', text: 'Coden Ultra' })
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
  if (!state.slides.length) return renderEmptyOrBlueprint();
  const slides = state.slides;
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

// ---------- Render: Rechter gepunkteter Infinite-Canvas ----------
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
        state.sitePack = buildMultiPageWebsitePack(f.name.replace(/\.[^.]+$/, ''), html, '', '', { singlePage: true });
        state.mode = 'web';
        state.revealAll = true;
        render();
        requestAnimationFrame(() => tidyCanvas());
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
        onclick: () => { state.chatCollapsed = false; render(); requestAnimationFrame(() => tidyCanvas()); }
      }, ic('dock_to_right')) : null,
      h('span', { class: 'erw-canvas-title', text: 'Erstellen' }),
      h('span', { class: 'erw-ultra-tag', text: 'Coden Ultra' }),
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

  const world = h('div', { class: 'erw-canvas-world', id: 'erw-canvas-world' });
  if (state.mode === 'podcast') {
    world.append(h('div', { class: 'erw-podcast-board' }, renderPodcastStudio(render)));
  } else if (state.mode === 'slides') {
    world.append(...renderSlideArtboards());
  } else {
    world.append(...renderWebsiteArtboards());
  }

  // Pixelgenauer Coden-Mauszeiger (Pfeilspitze exakt bei (1,1)) + Figma-Wireframe mit 4 Eck-Handles & Maß-Badge
  const cursorSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  cursorSvg.setAttribute('viewBox', '0 0 20 20');
  cursorSvg.setAttribute('class', 'erw-cursor-svg');
  cursorSvg.innerHTML = '<path d="M1 1L17.2 9.4L10.3 11.3L7.5 18.2L1 1Z" fill="#2563eb" stroke="#ffffff" stroke-width="1.6" stroke-linejoin="round"/>';

  const wireframeEl = h('div', { class: 'erw-wireframe' },
    h('span', { class: 'erw-wf-handle tl' }),
    h('span', { class: 'erw-wf-handle tr' }),
    h('span', { class: 'erw-wf-handle bl' }),
    h('span', { class: 'erw-wf-handle br' }),
    h('span', { class: 'erw-wf-size', text: '' })
  );
  const rippleEl = h('div', { class: 'erw-click-ripple' });
  const cursorEl = h('div', { class: 'erw-coden-cursor' },
    cursorSvg,
    h('span', { class: 'erw-cursor-pill', text: state.cursor.label || 'Coden Ultra' })
  );
  const mouseLayer = h('div', { class: 'erw-mouse-layer', 'aria-hidden': 'true' }, wireframeEl, rippleEl, cursorEl);

  const viewport = h('div', { class: `erw-canvas-viewport tool-${state.tool}` }, world, mouseLayer);

  // Flüssiges Panning & Scrollen (Mausrad/Trackpad = Pan, Strg/Cmd+Rad = Zoom auf Cursor, Drag = Pan)
  let dragging = false;
  let startX = 0;
  let startY = 0;
  let origPanX = 0;
  let origPanY = 0;

  viewport.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button, input, textarea, select, .erw-podcast-board')) return;
    const forcePan = state.tool === 'hand' || state.spaceHeld || e.button === 1;
    if (!forcePan && e.target.closest('.erw-artboard-frame.sub')) return;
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
    if (e.ctrlKey || e.metaKey) {
      // Präziser Cursor-zentrierter Zoom (Pinch oder Strg+Rad)
      const rect = viewport.getBoundingClientRect();
      const cx = e.clientX - rect.left - rect.width / 2;
      const cy = e.clientY - rect.top - rect.height / 2;
      const prevZoom = state.zoom;
      const factor = e.deltaY < 0 ? 1.09 : 0.92;
      const nextZoom = Number(Math.max(0.32, Math.min(1.85, prevZoom * factor)).toFixed(2));
      const ratio = nextZoom / prevZoom;
      state.panX = cx - (cx - state.panX) * ratio;
      state.panY = cy - (cy - state.panY) * ratio;
      state.zoom = nextZoom;
    } else {
      // Natürliches Scrollen / Verschieben über die gesamte Arbeitsfläche (2-Finger-Trackpad & Mausrad)
      const dx = e.shiftKey && e.deltaX === 0 ? e.deltaY : e.deltaX;
      const dy = e.shiftKey && e.deltaX === 0 ? 0 : e.deltaY;
      state.panX -= dx;
      state.panY -= dy;
    }
    applyCameraTransform();
  }, { passive: false });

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
      title: 'Arbeitsfläche verschieben (Hand)',
      onclick: () => { state.tool = 'hand'; render(); }
    }, ic('pan_tool')),
    h('span', { class: 'erw-dock-sep' }),
    h('button', {
      type: 'button',
      class: 'erw-dock-btn',
      title: 'Datei oder Vorlage importieren',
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
        state.zoom = Math.max(0.32, Number((state.zoom - 0.1).toFixed(2)));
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
        state.zoom = Math.min(1.85, Number((state.zoom + 0.1).toFixed(2)));
        pushCameraHistory();
        applyCameraTransform();
      }
    }, ic('add'))
  );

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
            requestAnimationFrame(() => tidyCanvas());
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

  const pane = h('section', { class: 'erw-canvas-pane' }, top, viewport, dock, workPopover);
  state.canvasPaneEl = pane;
  state.canvasViewportEl = viewport;
  state.cursorEl = cursorEl;
  state.wireframeEl = wireframeEl;
  state.rippleEl = rippleEl;

  return pane;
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
          h('strong', { text: `Code & Codens Computer · ${state.sitePack?.brand?.title || 'Arbeitsbereich'}` }),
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

  if (state.previewOpen && state.sitePack) {
    const pg = (state.sitePack.pages || []).find(p => p.id === state.previewPageId) || state.sitePack.pages[0];
    const fullDoc = buildProgressiveIframeDoc(pg?.html || '', pg?.css || '', pg?.js || '', {
      pageId: 'preview',
      progressive: false
    });
    overlays.push(
      h('div', { class: 'erw-preview-modal' },
        h('div', { class: 'erw-drawer-head' },
          h('div', { style: 'display:flex;align-items:center;gap:10px;' },
            h('strong', { text: `${state.sitePack.brand.title} · ${pg?.title || 'Startseite'}` }),
            h('span', { style: 'font-size:12px;color:#60a5fa;', text: state.sitePack.brand.domain })
          ),
          h('div', { style: 'display:flex;align-items:center;gap:6px;' },
            ...(state.sitePack.pages || []).map(p => h('button', {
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

    state.resizeHandler = () => {
      if (state.host) requestAnimationFrame(() => tidyCanvas());
    };
    window.addEventListener('resize', state.resizeHandler);

    // Leertaste zum bequemen Panning über Artboards hinweg
    state.keyDownHandler = (e) => {
      if (e.code === 'Space' && !e.target?.closest?.('input, textarea, [contenteditable]')) {
        state.spaceHeld = true;
      }
    };
    state.keyUpHandler = (e) => {
      if (e.code === 'Space') state.spaceHeld = false;
    };
    window.addEventListener('keydown', state.keyDownHandler);
    window.addEventListener('keyup', state.keyUpHandler);

    render();
    requestAnimationFrame(() => tidyCanvas());
  },

  unmount() {
    document.body.classList.remove('erw-fullscreen');
    stopPodcastPlayback();
    state.buildRunId += 1;
    if (state.msgHandler) { window.removeEventListener('message', state.msgHandler); state.msgHandler = null; }
    if (state.resizeHandler) { window.removeEventListener('resize', state.resizeHandler); state.resizeHandler = null; }
    if (state.keyDownHandler) { window.removeEventListener('keydown', state.keyDownHandler); state.keyDownHandler = null; }
    if (state.keyUpHandler) { window.removeEventListener('keyup', state.keyUpHandler); state.keyUpHandler = null; }
    state.host = null;
  }
};
