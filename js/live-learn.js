// js/live-learn.js – Live-Lernen mit Coden: Geteilte Tafel & gemeinsames Notizbuch mit Gemini 4 Live.
// Nutzer können Dateien hochladen oder ein Thema erklären; Coden schreibt live mit animiertem Stift ("Stift von Coden"),
// markiert wichtige Stellen, liest die aktuelle Seite und erklärt per Stimme (gemini-4-live) oder Text-Board-Modus.

import { sharedLive } from './multimodal-live-prototype.js';
import { generateAiResponse } from './api.js';
import { Storage } from './storage.js';
import { toast } from './toast.js';
import {
  BOARD_COLORS,
  createBoardPage,
  planHandwritingBlock,
  interpolatePenPosition,
  findHighlightTarget
} from './live-board-core.js';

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

const STORE_KEY = 'coden_live_learn_v1';

const state = {
  pages: [createBoardPage('Seite 1', 'grid')],
  pageIndex: 0,
  topic: '',
  sources: [],        // [{ id, name, kind, text, dataUrl }]
  transcript: [],     // [{ role: 'user'|'ai'|'system', text, ts }]
  tool: 'pen',        // 'pen' | 'marker' | 'eraser'
  penColor: '#60a5fa',
  voice: 'Aoede',
  liveActive: false,
  livePhase: 'idle',
  liveStatus: 'Bereit für Live-Lernen',
  codenBusy: false,
  readingPage: false,
  // Animierter Stift von Coden
  pen: { visible: false, x: 90, y: 90, mode: 'write', label: 'Coden', color: '#60a5fa' },
  queue: [],
  animRunning: false,
  canvasEl: null,
  ctx: null,
  penEl: null,
  scanEl: null,
  snapshotTimer: null,
  rerenderHost: null
};

function currentPage() {
  if (!state.pages.length) state.pages.push(createBoardPage('Seite 1', 'grid'));
  if (state.pageIndex >= state.pages.length) state.pageIndex = state.pages.length - 1;
  return state.pages[state.pageIndex];
}

function saveStateLight() {
  try {
    const slim = {
      topic: state.topic,
      pageIndex: state.pageIndex,
      pages: state.pages.slice(0, 12).map(p => ({
        ...p,
        blocks: (p.blocks || []).map(b => ({ ...b, progress: 1 })),
        highlights: (p.highlights || []).map(hl => ({ ...hl, progress: 1 })),
        strokes: (p.strokes || []).slice(-120)
      }))
    };
    localStorage.setItem(STORE_KEY, JSON.stringify(slim));
  } catch (_) {}
}

function loadStateLight() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    if (raw && Array.isArray(raw.pages) && raw.pages.length) {
      state.pages = raw.pages;
      state.pageIndex = Math.min(raw.pageIndex || 0, raw.pages.length - 1);
      state.topic = String(raw.topic || '');
    }
  } catch (_) {}
}
loadStateLight();

function isLightTheme() {
  return document.documentElement.dataset.theme === 'light';
}

function resolveColor(name, paper) {
  if (paper === 'board') {
    if (name === 'ink') return '#f8fafc';
    return BOARD_COLORS[name] || '#93c5fd';
  }
  if (name === 'ink') return isLightTheme() ? '#18181b' : '#eef2f6';
  return BOARD_COLORS[name] || '#60a5fa';
}

function drawPaperBackground(ctx, w, h, paper) {
  const light = isLightTheme();
  if (paper === 'board') {
    ctx.fillStyle = '#14221d';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,0.04)';
    ctx.lineWidth = 1;
    for (let y = 40; y < h; y += 36) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
    return;
  }

  ctx.fillStyle = light ? '#fcfbf7' : '#151820';
  ctx.fillRect(0, 0, w, h);

  if (paper === 'grid') {
    ctx.strokeStyle = light ? 'rgba(59, 130, 246, 0.11)' : 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 1;
    const step = 28;
    for (let x = step; x < w; x += step) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    for (let y = step; y < h; y += step) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
  } else if (paper === 'lined') {
    ctx.strokeStyle = light ? 'rgba(59, 130, 246, 0.14)' : 'rgba(148, 163, 184, 0.10)';
    ctx.lineWidth = 1;
    for (let y = 48; y < h; y += 34) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
    // Seitenrand
    ctx.strokeStyle = light ? 'rgba(239, 68, 68, 0.22)' : 'rgba(248, 113, 113, 0.20)';
    ctx.beginPath(); ctx.moveTo(42, 0); ctx.lineTo(42, h); ctx.stroke();
  }
}

function redrawCanvas() {
  const cv = state.canvasEl;
  const ctx = state.ctx;
  if (!cv || !ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = cv.width / dpr;
  const h = cv.height / dpr;
  const page = currentPage();

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawPaperBackground(ctx, w, h, page.paper);

  // Seitentitel oben dezent
  ctx.font = '600 12px var(--font-main, Inter, system-ui, sans-serif)';
  ctx.fillStyle = page.paper === 'board' ? 'rgba(248,250,252,0.48)' : (isLightTheme() ? 'rgba(24,24,27,0.42)' : 'rgba(226,232,240,0.4)');
  ctx.fillText(page.title + (state.topic ? ` · ${state.topic}` : ''), 18, 24);

  // 1) Markierungen von Coden (unter dem Text bei highlight)
  for (const hl of page.highlights || []) {
    const p = Math.max(0, Math.min(1, hl.progress ?? 1));
    const col = resolveColor(hl.color, page.paper);
    ctx.save();
    if (hl.style === 'highlight') {
      ctx.fillStyle = col;
      ctx.globalAlpha = 0.24;
      const rw = hl.width * p;
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(hl.x, hl.y, rw, hl.height, 6) : ctx.fillRect(hl.x, hl.y, rw, hl.height);
      ctx.fill();
    } else if (hl.style === 'underline') {
      ctx.strokeStyle = col;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(hl.x, hl.y + hl.height - 2);
      ctx.lineTo(hl.x + hl.width * p, hl.y + hl.height - 2);
      ctx.stroke();
    } else if (hl.style === 'circle') {
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(hl.x + hl.width / 2, hl.y + hl.height / 2, hl.width / 2 + 8, hl.height / 2 + 5, -0.04, 0, Math.PI * 2 * p);
      ctx.stroke();
    } else if (hl.style === 'arrow') {
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      const ax0 = Math.max(12, hl.x - 36);
      const ay = hl.y + hl.height / 2;
      const ax1 = ax0 + (hl.x - 6 - ax0) * p;
      ctx.beginPath();
      ctx.moveTo(ax0, ay);
      ctx.lineTo(ax1, ay);
      if (p > 0.85) {
        ctx.lineTo(ax1 - 7, ay - 5);
        ctx.moveTo(ax1, ay);
        ctx.lineTo(ax1 - 7, ay + 5);
      }
      ctx.stroke();
    }
    if (hl.label && p > 0.75) {
      ctx.globalAlpha = 0.95;
      ctx.fillStyle = col;
      ctx.font = '600 12px var(--font-main, Inter, system-ui, sans-serif)';
      ctx.fillText(hl.label, hl.x + hl.width + 10, hl.y + hl.height * 0.72);
    }
    ctx.restore();
  }

  // 2) Schreib-Blöcke (von Coden animiert oder getippt)
  for (const b of page.blocks || []) {
    const p = Math.max(0, Math.min(1, b.progress ?? 1));
    const visibleChars = Math.round(p * (b.totalChars || 1));
    const col = resolveColor(b.color, page.paper);

    ctx.save();
    if (b.kind === 'formula' || b.kind === 'note') {
      ctx.fillStyle = page.paper === 'board'
        ? 'rgba(255,255,255,0.06)'
        : (isLightTheme() ? 'rgba(59,130,246,0.06)' : 'rgba(96,165,250,0.08)');
      ctx.strokeStyle = col;
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = 1.25;
      const boxX = b.x - 12;
      const boxY = b.y - 6;
      const boxW = Math.min(w - boxX - 24, b.width + 20);
      const boxH = b.height + 2;
      if (ctx.roundRect) {
        ctx.beginPath(); ctx.roundRect(boxX, boxY, boxW, boxH, 10); ctx.fill(); ctx.stroke();
      } else {
        ctx.fillRect(boxX, boxY, boxW, boxH);
      }
      ctx.globalAlpha = 1;
    }

    const weight = b.kind === 'heading' ? '700' : b.kind === 'formula' ? '600' : '500';
    const fam = b.kind === 'formula'
      ? 'ui-monospace, SFMono-Regular, Menlo, monospace'
      : '"Caveat", "Segoe Print", "Bradley Hand", "Inter", system-ui, sans-serif';
    ctx.font = `${weight} ${b.fontSize}px ${fam}`;
    ctx.fillStyle = col;
    ctx.textBaseline = 'top';

    let rem = visibleChars;
    for (let li = 0; li < (b.lines || []).length; li++) {
      if (rem <= 0) break;
      const slice = b.lines[li].slice(0, rem);
      rem -= b.lines[li].length;
      ctx.fillText(slice, b.x, b.y + li * b.lineHeight);
    }
    ctx.restore();
  }

  // 3) Nutzer-Freihandstriche
  for (const st of page.strokes || []) {
    if (!st.points || st.points.length < 2) continue;
    ctx.save();
    ctx.strokeStyle = st.tool === 'eraser'
      ? (page.paper === 'board' ? '#14221d' : (isLightTheme() ? '#fcfbf7' : '#151820'))
      : st.color;
    ctx.lineWidth = st.tool === 'marker' ? 14 : st.tool === 'eraser' ? 20 : (st.width || 2.8);
    ctx.globalAlpha = st.tool === 'marker' ? 0.28 : 1;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(st.points[0].x, st.points[0].y);
    for (let i = 1; i < st.points.length; i++) {
      ctx.lineTo(st.points[i].x, st.points[i].y);
    }
    ctx.stroke();
    ctx.restore();
  }

  // Leere Tafel Einladung
  if (!page.blocks.length && !page.strokes.length) {
    ctx.save();
    ctx.fillStyle = page.paper === 'board' ? 'rgba(248,250,252,0.42)' : (isLightTheme() ? 'rgba(24,24,27,0.38)' : 'rgba(226,232,240,0.34)');
    ctx.font = '500 15px var(--font-main, Inter, system-ui, sans-serif)';
    ctx.textAlign = 'center';
    ctx.fillText('Zeichne hier selbst, lade Material hoch oder starte Live-Lernen – Coden schreibt live mit.', w / 2, h / 2 - 8);
    ctx.restore();
  }

  ctx.restore();
  syncPenOverlay();
}

function syncPenOverlay() {
  const el = state.penEl;
  const cv = state.canvasEl;
  if (!el || !cv) return;
  if (!state.pen.visible) {
    el.classList.remove('active');
    return;
  }
  const rect = cv.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const scaleX = rect.width / (cv.width / dpr || 1);
  const scaleY = rect.height / (cv.height / dpr || 1);
  el.style.transform = `translate3d(${Math.round(state.pen.x * scaleX)}px, ${Math.round(state.pen.y * scaleY)}px, 0)`;
  el.style.setProperty('--pen-color', state.pen.color || '#60a5fa');
  el.dataset.mode = state.pen.mode || 'write';
  const lbl = el.querySelector('.ll-pen-label');
  if (lbl) lbl.textContent = state.pen.label || 'Coden';
  el.classList.add('active');
}

function enqueueBoardAnimation(job) {
  state.queue.push(job);
  if (!state.animRunning) runAnimationQueue();
}

function runAnimationQueue() {
  if (!state.queue.length) {
    state.animRunning = false;
    setTimeout(() => {
      if (!state.animRunning) {
        state.pen.visible = false;
        syncPenOverlay();
      }
    }, 900);
    saveStateLight();
    return;
  }
  state.animRunning = true;
  const job = state.queue.shift();
  const page = currentPage();

  if (job.type === 'write') {
    const cvWidth = state.canvasEl ? (state.canvasEl.width / Math.min(window.devicePixelRatio || 1, 2)) : 820;
    const block = planHandwritingBlock(page, {
      text: job.text,
      kind: job.kind,
      color: job.color,
      canvasWidth: cvWidth
    });
    page.blocks.push(block);
    const durationMs = Math.min(2600, Math.max(550, block.totalChars * 26));
    const t0 = performance.now();
    state.pen.visible = true;
    state.pen.mode = 'write';
    state.pen.label = 'Coden schreibt';
    state.pen.color = resolveColor(block.color, page.paper);

    const step = (now) => {
      const p = Math.min(1, (now - t0) / durationMs);
      block.progress = p;
      const pos = interpolatePenPosition(block, p);
      state.pen.x = pos.x;
      state.pen.y = pos.y;
      redrawCanvas();
      if (p < 1) requestAnimationFrame(step);
      else runAnimationQueue();
    };
    requestAnimationFrame(step);
  } else if (job.type === 'highlight') {
    const hl = findHighlightTarget(page, job);
    page.highlights.push(hl);
    const durationMs = 680;
    const t0 = performance.now();
    state.pen.visible = true;
    state.pen.mode = 'highlight';
    state.pen.label = 'Coden markiert';
    state.pen.color = resolveColor(hl.color, page.paper);

    const step = (now) => {
      const p = Math.min(1, (now - t0) / durationMs);
      hl.progress = p;
      state.pen.x = hl.x + hl.width * p;
      state.pen.y = hl.y + hl.height * 0.5;
      redrawCanvas();
      if (p < 1) requestAnimationFrame(step);
      else runAnimationQueue();
    };
    requestAnimationFrame(step);
  } else {
    runAnimationQueue();
  }
}

function captureCanvasJpeg() {
  const cv = state.canvasEl;
  if (!cv) return '';
  try {
    return cv.toDataURL('image/jpeg', 0.78);
  } catch (_) {
    return '';
  }
}

function triggerPageScanVisual() {
  state.readingPage = true;
  if (state.scanEl) {
    state.scanEl.classList.remove('scanning');
    void state.scanEl.offsetWidth;
    state.scanEl.classList.add('scanning');
  }
  setTimeout(() => {
    state.readingPage = false;
    state.scanEl?.classList.remove('scanning');
  }, 1250);
}

function addTranscript(role, text) {
  const clean = String(text || '').trim();
  if (!clean) return;
  const last = state.transcript[state.transcript.length - 1];
  if (last && last.role === role && Date.now() - last.ts < 3500 && last.text.length < 280) {
    last.text = (last.text + ' ' + clean).trim();
    last.ts = Date.now();
  } else {
    state.transcript.push({ role, text: clean, ts: Date.now() });
    if (state.transcript.length > 40) state.transcript.shift();
  }
  updateTranscriptDom();
}

function updateTranscriptDom() {
  const box = document.getElementById('ll-transcript');
  if (!box) return;
  box.replaceChildren();
  if (!state.transcript.length) {
    box.append(h('div', { class: 'll-empty-tx', text: 'Sobald du sprichst oder ein Thema erklärst, erscheint hier das Live-Protokoll.' }));
    return;
  }
  for (const item of state.transcript) {
    box.append(h('div', { class: `ll-tx-row ${item.role}` },
      h('span', { class: 'll-tx-who', text: item.role === 'ai' ? 'Coden' : item.role === 'user' ? 'Du' : 'Tafel' }),
      h('span', { class: 'll-tx-txt', text: item.text })
    ));
  }
  box.scrollTop = box.scrollHeight;
}

function updateLiveStatusDom() {
  const pill = document.getElementById('ll-status-text');
  if (pill) pill.textContent = state.liveStatus;
  const btn = document.getElementById('ll-live-toggle');
  if (btn) {
    btn.classList.toggle('live-on', state.liveActive);
    const label = btn.querySelector('.ll-live-label');
    const icon = btn.querySelector('.material-symbols-outlined');
    if (label) label.textContent = state.liveActive ? 'Live beenden' : 'Live-Lernen starten';
    if (icon) icon.textContent = state.liveActive ? 'call_end' : 'graphic_eq';
  }
}

function buildLiveTutorSystem() {
  const name = Storage.getSettings()?.userName || 'du';
  const srcContext = state.sources.length
    ? '\nHOCHGELADENE MATERIALIEN:\n' + state.sources.map((s, i) => `(${i + 1}) ${s.name}: ${(s.text || '[Bild/Grafik]').slice(0, 2600)}`).join('\n\n')
    : '';
  const page = currentPage();
  const boardText = page.blocks.length
    ? '\nAKTUELL AUF DER TAFEL:\n' + page.blocks.map(b => b.text).join('\n')
    : '';

  return `Du bist "Coden", ein warmherziger, hochkompetenter Live-Lernbegleiter (powered by Gemini 4 Live).
Du teilst dir mit ${name} eine interaktive Tafel / ein Notizbuch.
SO ARBEITEST DU LIVE:
1. Sprich in klaren, freundlichen, gut verständlichen deutschen Sätzen (nie zu lang am Stück).
2. WÄHREND DU ERKLÄRST, nutze aktiv deine Tafel-Werkzeuge:
   - Rufe "tafel_schreiben" auf, um Überschriften (kind: "heading"), Rechenschritte ("step"), Formeln ("formula") oder Merksätze ("note") live mit deinem animierten Stift auf die Seite zu schreiben.
   - Rufe "tafel_markieren" auf, um einen wichtigen Begriff auf der Tafel hervorzuheben, zu unterstreichen oder einzukreisen.
   - Rufe "seite_lesen" auf, wenn du die Handschrift oder das aktuelle Tafelbild frisch sehen möchtest.
   - Rufe "tafel_loeschen" mit mode: "new_page" auf, wenn ihr ein neues Kapitel beginnt.
3. Stelle kurze Verständnisfragen und lobe echte Fortschritte.
${state.topic ? `AKTUELLES THEMA: ${state.topic}\n` : ''}${srcContext}${boardText}`;
}

async function toggleGeminiLiveSession() {
  if (state.liveActive || sharedLive.isSessionActive) {
    sharedLive.stopSession();
    state.liveActive = false;
    state.liveStatus = 'Live-Sitzung beendet';
    if (state.snapshotTimer) { clearInterval(state.snapshotTimer); state.snapshotTimer = null; }
    updateLiveStatusDom();
    return;
  }

  state.liveActive = true;
  state.liveStatus = 'Verbinde mit Gemini 4 Live …';
  updateLiveStatusDom();

  await sharedLive.initSession(null, null, [], {
    headless: true,
    mode: 'whiteboard',
    voice: state.voice,
    system: buildLiveTutorSystem(),
    greeting: state.topic
      ? `Hallo Coden! Wir starten jetzt Live-Lernen zum Thema „${state.topic}“. Begrüße mich kurz, schreib die Überschrift mit tafel_schreiben auf unsere Tafel und starte mit dem ersten klaren Schritt.`
      : 'Hallo Coden! Ich bin auf unserer gemeinsamen Live-Lernen-Tafel. Begrüße mich kurz auf Deutsch und frag mich, welches Thema oder welche Datei wir heute zusammen durchgehen wollen.',
    onStatus: (text, phase) => {
      state.liveStatus = text;
      state.livePhase = phase;
      updateLiveStatusDom();
    },
    onTranscript: ({ role, text }) => {
      addTranscript(role, text);
    },
    onToolCall: async (fc) => {
      const args = fc.args || {};
      if (fc.name === 'tafel_schreiben' && args.text) {
        enqueueBoardAnimation({
          type: 'write',
          text: String(args.text),
          kind: args.kind || 'body',
          color: args.color || 'blue'
        });
        addTranscript('system', `Schreibt auf Tafel: ${args.text}`);
        return { ok: true, written: true };
      }
      if (fc.name === 'tafel_markieren' && args.targetText) {
        enqueueBoardAnimation({
          type: 'highlight',
          targetText: String(args.targetText),
          style: args.style || 'highlight',
          color: args.color || 'amber',
          label: args.label || ''
        });
        addTranscript('system', `Markiert: „${args.targetText}“`);
        return { ok: true, highlighted: true };
      }
      if (fc.name === 'tafel_loeschen') {
        if (args.mode === 'new_page') {
          const nextTitle = args.title || `Seite ${state.pages.length + 1}`;
          state.pages.push(createBoardPage(nextTitle, currentPage().paper));
          state.pageIndex = state.pages.length - 1;
        } else {
          const p = currentPage();
          p.blocks = [];
          p.highlights = [];
          p.strokes = [];
        }
        redrawCanvas();
        state.rerenderHost?.();
        return { ok: true };
      }
      if (fc.name === 'seite_lesen') {
        triggerPageScanVisual();
        const img = captureCanvasJpeg();
        if (img) sharedLive.sendImage(img);
        addTranscript('system', 'Coden liest die aktuelle Seite …');
        return { ok: true, snapshotSent: !!img };
      }
      return { ok: false };
    },
    onReady: (live) => {
      state.liveStatus = 'Gemini 4 Live aktiv · Sprich einfach los';
      updateLiveStatusDom();
      // Erste Seite und ggf. hochgeladene Bilder direkt mitsenden
      const snap = captureCanvasJpeg();
      if (snap) live.sendImage(snap);
      for (const s of state.sources.filter(x => x.dataUrl)) {
        live.sendImage(s.dataUrl);
      }
      if (state.snapshotTimer) clearInterval(state.snapshotTimer);
      state.snapshotTimer = setInterval(() => {
        if (!state.liveActive || !sharedLive.isSessionActive) return;
        const img = captureCanvasJpeg();
        if (img) sharedLive.sendImage(img);
      }, 6000);
    },
    onEnd: () => {
      state.liveActive = false;
      state.livePhase = 'idle';
      state.liveStatus = 'Bereit für Live-Lernen';
      if (state.snapshotTimer) { clearInterval(state.snapshotTimer); state.snapshotTimer = null; }
      updateLiveStatusDom();
    }
  });
}

// Text-/Tafel-Erklärung mit Coden (funktioniert auch ohne Mikrofon – Coden schreibt live Schritt für Schritt an die Tafel!)
async function askCodenOnBoard(promptText) {
  const q = String(promptText || state.topic || '').trim();
  if (!q) {
    toast('Gib zuerst ein Thema oder eine Frage ein.', { type: 'info' });
    return;
  }
  state.topic = q.slice(0, 120);
  if (state.liveActive && sharedLive.isSessionActive) {
    sharedLive.sendNote(`Bitte erkläre mir jetzt auf unserer Tafel: ${q}`, true);
    addTranscript('user', q);
    return;
  }

  state.codenBusy = true;
  state.liveStatus = 'Coden schreibt an der Tafel …';
  updateLiveStatusDom();
  addTranscript('user', q);

  // Sofortiges visuelles Feedback: Coden setzt den Stift an und schreibt die Überschrift
  enqueueBoardAnimation({ type: 'write', kind: 'heading', color: 'blue', text: q });

  const srcSummary = state.sources.map(s => `${s.name}: ${(s.text || '').slice(0, 2000)}`).join('\n\n');
  const sys = `Du bist Coden auf einer geteilten Lern-Tafel. Die Überschrift steht bereits oben. Erstelle jetzt 3–5 klare, schrittweise Tafel-Einträge auf Deutsch.
Antworte AUSSCHLIESSLICH mit gültigem JSON:
{
  "spoken": "Kurze, warme Erklärung in 2–3 Sätzen",
  "actions": [
    { "type": "write", "kind": "step", "color": "ink", "text": "Schritt 1: Verständliche Erklärung" },
    { "type": "write", "kind": "formula", "color": "emerald", "text": "Kernformel oder Regel" },
    { "type": "write", "kind": "note", "color": "amber", "text": "Merksatz für die Prüfung" },
    { "type": "highlight", "targetText": "Schlüsselwort aus der Formel oder Regel", "style": "highlight", "color": "amber", "label": "Wichtig!" }
  ]
}`;

  try {
    const aiPromise = generateAiResponse([
      { role: 'system', content: sys },
      { role: 'user', content: `THEMA / FRAGE: ${q}${srcSummary ? `\n\nHOCHGELADENES MATERIAL:\n${srcSummary}` : ''}` }
    ], 'flash');
    const timeoutPromise = new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 9000));
    const raw = await Promise.race([aiPromise, timeoutPromise]);

    const fenced = String(raw || '').match(/```(?:json)?\s*([\s\S]*?)```/i);
    const body = fenced ? fenced[1] : String(raw || '');
    const start = body.indexOf('{');
    const end = body.lastIndexOf('}');
    if (start === -1 || end <= start) throw new Error('Kein JSON');
    const parsed = JSON.parse(body.slice(start, end + 1));

    if (parsed.spoken) addTranscript('ai', parsed.spoken);
    const actions = Array.isArray(parsed.actions) ? parsed.actions.slice(0, 8) : [];
    for (const act of actions) {
      if (act.type === 'highlight') {
        enqueueBoardAnimation({
          type: 'highlight',
          targetText: act.targetText || '',
          style: act.style || 'highlight',
          color: act.color || 'amber',
          label: act.label || ''
        });
      } else if (act.text && act.kind !== 'heading') {
        enqueueBoardAnimation({
          type: 'write',
          text: act.text,
          kind: act.kind || 'body',
          color: act.color || 'ink'
        });
      }
    }
  } catch (err) {
    // Themenbewusster lokaler Tafel-Aufbau, falls API nicht erreichbar / ohne Login
    const isPythagoras = /pythagoras/i.test(q);
    const stepText = isPythagoras
      ? '1. Gilt in jedem rechtwinkligen Dreieck (rechter Winkel = 90°)'
      : `1. Grundidee von „${q}“ in eigenen Worten strukturieren`;
    const formulaText = isPythagoras
      ? 'a² + b² = c²   (Kathete² + Kathete² = Hypotenuse²)'
      : 'Prinzip → Beispiel → Anwendung prüfen';
    const noteText = isPythagoras
      ? 'Merksatz: c ist immer die längste Seite gegenüber vom 90°-Winkel.'
      : 'Tipp: Zeichne direkt mit dem Stift dazu oder starte Live-Lernen per Stimme.';
    enqueueBoardAnimation({ type: 'write', kind: 'step', color: 'ink', text: stepText });
    enqueueBoardAnimation({ type: 'write', kind: 'formula', color: 'emerald', text: formulaText });
    enqueueBoardAnimation({ type: 'write', kind: 'note', color: 'amber', text: noteText });
    enqueueBoardAnimation({
      type: 'highlight',
      targetText: isPythagoras ? 'a² + b² = c²' : (q.split(' ')[0] || 'Prinzip'),
      style: 'highlight',
      color: 'amber',
      label: 'Wichtig!'
    });
    addTranscript('ai', isPythagoras
      ? 'Ich habe den Satz des Pythagoras Schritt für Schritt an die Tafel geschrieben und die Kernformel a² + b² = c² markiert. Sollen wir zusammen ein Zahlenbeispiel rechnen?'
      : `Ich habe „${q}“ schon an die Tafel geschrieben und den Fokus markiert. Du kannst direkt mitzeichnen oder per Stimme weiterfragen.`);
  } finally {
    state.codenBusy = false;
    state.liveStatus = state.liveActive ? 'Gemini 4 Live aktiv' : 'Bereit für Live-Lernen';
    updateLiveStatusDom();
  }
}

async function handleFileUpload(files, rerender) {
  for (const file of Array.from(files || []).slice(0, 5)) {
    const id = 'src_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    if (file.type.startsWith('image/')) {
      const dataUrl = await new Promise((res) => {
        const r = new FileReader();
        r.onload = () => res(String(r.result || ''));
        r.readAsDataURL(file);
      });
      state.sources.push({ id, name: file.name, kind: 'image', dataUrl, text: '' });
      if (state.liveActive && sharedLive.isSessionActive) {
        sharedLive.sendImage(dataUrl);
        sharedLive.sendNote(`Ich habe ein Bild hochgeladen (${file.name}). Schau es dir bitte an.`, true);
      }
      toast(`Bild „${file.name}“ geladen.`, { type: 'ok' });
    } else {
      const text = await file.text().catch(() => '');
      state.sources.push({ id, name: file.name, kind: 'text', text: text.slice(0, 12000), dataUrl: '' });
      if (state.liveActive && sharedLive.isSessionActive && text) {
        sharedLive.sendNote(`Hochgeladene Datei „${file.name}“:\n${text.slice(0, 3500)}`, false);
      }
      toast(`Datei „${file.name}“ hinzugefügt.`, { type: 'ok' });
    }
  }
  rerender();
}

function attachCanvasPointerEvents(cv) {
  let drawing = false;
  let activeStroke = null;

  const posOf = (ev) => {
    const rect = cv.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const scaleX = (cv.width / dpr) / (rect.width || 1);
    const scaleY = (cv.height / dpr) / (rect.height || 1);
    return {
      x: (ev.clientX - rect.left) * scaleX,
      y: (ev.clientY - rect.top) * scaleY
    };
  };

  cv.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0 && ev.pointerType === 'mouse') return;
    cv.setPointerCapture?.(ev.pointerId);
    drawing = true;
    const pt = posOf(ev);
    activeStroke = {
      tool: state.tool,
      color: state.penColor,
      width: state.tool === 'marker' ? 14 : 2.8,
      points: [pt]
    };
    currentPage().strokes.push(activeStroke);
    redrawCanvas();
  });

  cv.addEventListener('pointermove', (ev) => {
    if (!drawing || !activeStroke) return;
    activeStroke.points.push(posOf(ev));
    redrawCanvas();
  });

  const finish = () => {
    if (!drawing) return;
    drawing = false;
    activeStroke = null;
    saveStateLight();
  };
  cv.addEventListener('pointerup', finish);
  cv.addEventListener('pointercancel', finish);
}

function resizeCanvasToStage(cv, stage) {
  if (!cv || !stage) return;
  const rect = stage.getBoundingClientRect();
  const w = Math.max(320, Math.floor(rect.width));
  const h = Math.max(360, Math.floor(rect.height));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  cv.width = Math.floor(w * dpr);
  cv.height = Math.floor(h * dpr);
  cv.style.width = `${w}px`;
  cv.style.height = `${h}px`;
  state.ctx = cv.getContext('2d');
  redrawCanvas();
}

export function renderLiveLearnTab(onRerender) {
  state.rerenderHost = onRerender;
  const page = currentPage();
  const root = h('div', { class: 'll-root' });

  // 1) Kompakte Aktionsleiste oben
  const fileInput = h('input', {
    type: 'file',
    multiple: true,
    accept: 'image/*,.txt,.md,.csv,.json,.pdf',
    style: 'display:none',
    onchange: (e) => { handleFileUpload(e.target.files, onRerender); e.target.value = ''; }
  });

  const topicInput = h('input', {
    type: 'text',
    class: 'll-topic-input',
    placeholder: 'Thema erklären oder Frage an Coden auf der Tafel …',
    value: state.topic,
    oninput: (e) => { state.topic = e.target.value; }
  });

  const topicForm = h('form', {
    class: 'll-topic-form',
    onsubmit: (e) => { e.preventDefault(); askCodenOnBoard(topicInput.value); }
  },
    topicInput,
    h('button', { type: 'submit', class: 'll-btn', title: 'Coden schreibt die Erklärung live an die Tafel' },
      ic('draw'), h('span', { text: 'An die Tafel' })
    )
  );

  const voiceSel = h('select', {
    class: 'll-select',
    'aria-label': 'Stimme für Gemini 4 Live',
    onchange: (e) => { state.voice = e.target.value; }
  }, ...[
    ['Aoede', 'Aoede'],
    ['Kore', 'Kore'],
    ['Puck', 'Puck'],
    ['Charon', 'Charon'],
    ['Fenrir', 'Fenrir']
  ].map(([v, l]) => h('option', { value: v, text: l, ...(state.voice === v ? { selected: true } : {}) })));

  const liveBtn = h('button', {
    type: 'button',
    id: 'll-live-toggle',
    class: `ll-btn primary${state.liveActive ? ' live-on' : ''}`,
    onclick: () => toggleGeminiLiveSession()
  }, ic(state.liveActive ? 'call_end' : 'graphic_eq'), h('span', { class: 'll-live-label', text: state.liveActive ? 'Live beenden' : 'Live-Lernen starten' }));

  const topBar = h('div', { class: 'll-topbar' },
    topicForm,
    h('div', { class: 'll-top-actions' },
      fileInput,
      h('button', { type: 'button', class: 'll-btn', onclick: () => fileInput.click(), title: 'Datei, Foto oder Notizen hochladen' },
        ic('upload_file'), h('span', { text: 'Datei' })
      ),
      voiceSel,
      liveBtn
    )
  );

  // 2) Hauptbereich: Tafel + ruhige Seitenleiste
  const body = h('div', { class: 'll-body' });

  // Tafel-Bereich
  const boardCol = h('div', { class: 'll-board-col' });

  const toolbar = h('div', { class: 'll-toolbar' },
    h('div', { class: 'll-tool-group' },
      ...[
        ['pen', 'edit', 'Stift'],
        ['marker', 'ink_highlighter', 'Marker'],
        ['eraser', 'ink_eraser', 'Radierer']
      ].map(([id, icon, title]) => h('button', {
        type: 'button',
        class: `ll-tool-btn${state.tool === id ? ' active' : ''}`,
        title,
        onclick: () => { state.tool = id; onRerender(); }
      }, ic(icon))),
      h('div', { class: 'll-colors' },
        ...['#60a5fa', '#34d399', '#fbbf24', '#fb7185', '#e5e7eb'].map(col => h('button', {
          type: 'button',
          class: `ll-swatch${state.penColor === col ? ' active' : ''}`,
          style: `--sw:${col}`,
          'aria-label': `Farbe ${col}`,
          onclick: () => { state.penColor = col; if (state.tool === 'eraser') state.tool = 'pen'; onRerender(); }
        }))
      )
    ),
    h('div', { class: 'll-tool-group' },
      ...[
        ['grid', 'Karo'],
        ['lined', 'Liniert'],
        ['board', 'Tafel'],
        ['blank', 'Blanko']
      ].map(([p, lbl]) => h('button', {
        type: 'button',
        class: `ll-paper-btn${page.paper === p ? ' active' : ''}`,
        onclick: () => { page.paper = p; redrawCanvas(); saveStateLight(); onRerender(); }
      }, lbl))
    ),
    h('div', { class: 'll-tool-group' },
      h('button', {
        type: 'button',
        class: 'll-tool-btn',
        title: 'Coden liest deine aktuelle Seite',
        onclick: () => {
          triggerPageScanVisual();
          const img = captureCanvasJpeg();
          if (state.liveActive && sharedLive.isSessionActive && img) {
            sharedLive.sendImage(img);
            sharedLive.sendNote('Bitte lies meine aktuelle Tafel-Seite und gib mir kurz Feedback.', true);
            addTranscript('system', 'Seite an Gemini 4 Live gesendet.');
          } else {
            toast('Tafel-Seite gescannt. Starte Live-Lernen, damit Coden sie direkt kommentiert.', { type: 'info' });
          }
        }
      }, ic('visibility'), h('span', { class: 'll-tool-lbl', text: 'Seite lesen' })),
      h('button', {
        type: 'button',
        class: 'll-tool-btn',
        title: 'Neue Seite anlegen',
        onclick: () => {
          state.pages.push(createBoardPage(`Seite ${state.pages.length + 1}`, page.paper));
          state.pageIndex = state.pages.length - 1;
          saveStateLight();
          onRerender();
        }
      }, ic('note_add')),
      h('button', {
        type: 'button',
        class: 'll-tool-btn',
        title: 'Aktuelle Seite leeren',
        onclick: () => {
          page.blocks = [];
          page.highlights = [];
          page.strokes = [];
          redrawCanvas();
          saveStateLight();
        }
      }, ic('delete_sweep'))
    )
  );

  const stage = h('div', { class: 'll-stage' });
  const canvas = h('canvas', { class: 'll-canvas', 'aria-label': 'Geteiltes Live-Lernen Notizbuch' });
  const penEl = h('div', { class: 'll-coden-pen', 'aria-hidden': 'true' },
    h('span', { class: 'll-pen-dot' }),
    h('span', { class: 'll-pen-label', text: 'Coden' })
  );
  const scanEl = h('div', { class: 'll-scan-line', 'aria-hidden': 'true' });

  state.canvasEl = canvas;
  state.penEl = penEl;
  state.scanEl = scanEl;
  attachCanvasPointerEvents(canvas);
  stage.append(canvas, penEl, scanEl);

  // Seiten-Leiste unten (nur wenn > 1 Seite)
  const pageStrip = h('div', { class: 'll-pages-bar' },
    h('div', { class: 'll-pages-list' },
      ...state.pages.map((p, idx) => h('button', {
        type: 'button',
        class: `ll-page-tab${idx === state.pageIndex ? ' active' : ''}`,
        onclick: () => { state.pageIndex = idx; redrawCanvas(); onRerender(); }
      }, p.title))
    ),
    h('span', { class: 'll-live-pill-note', id: 'll-status-text', text: state.liveStatus })
  );

  boardCol.append(toolbar, stage, pageStrip);

  // Rechte Begleitspalte: Material + Live-Protokoll + Podcast-Handover
  const sideCol = h('aside', { class: 'll-side' },
    h('div', { class: 'll-side-head' },
      h('strong', { text: 'Live-Begleitung' }),
      h('span', { class: 'll-model-tag', text: 'Gemini 4 Live' })
    ),
    state.sources.length
      ? h('div', { class: 'll-sources' },
          ...state.sources.map(s => h('div', { class: 'll-source-chip' },
            ic(s.kind === 'image' ? 'image' : 'description'),
            h('span', { text: s.name }),
            h('button', {
              type: 'button',
              'aria-label': 'Entfernen',
              onclick: () => { state.sources = state.sources.filter(x => x.id !== s.id); onRerender(); }
            }, ic('close'))
          ))
        )
      : null,
    h('div', { class: 'll-transcript', id: 'll-transcript' }),
    h('div', { class: 'll-side-foot' },
      h('button', {
        type: 'button',
        class: 'll-btn full',
        onclick: () => {
          const text = [state.topic, ...currentPage().blocks.map(b => b.text), ...state.sources.map(s => s.text)].filter(Boolean).join('\n\n');
          document.dispatchEvent(new CustomEvent('coden:openPodcast', { detail: { topic: state.topic || page.title, sourceText: text } }));
        }
      }, ic('podcasts'), h('span', { text: 'Daraus Lern-Podcast erstellen' }))
    )
  );

  body.append(boardCol, sideCol);
  root.append(topBar, body);

  requestAnimationFrame(() => {
    resizeCanvasToStage(canvas, stage);
    updateTranscriptDom();
    const ro = new ResizeObserver(() => resizeCanvasToStage(canvas, stage));
    ro.observe(stage);
  });

  return root;
}
