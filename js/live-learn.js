// js/live-learn.js – Vollbild-Lernsessions mit Coden auf reinem weißen Papier (#FFFFFF) & Gemini 4 Live.
// Beim Öffnen einer Session klappt die linke Seitenleiste komplett ein, sodass das geteilte Notizbuch
// die gesamte Webseite ausfüllt. Coden schreibt live mit animiertem Stift, markiert Stellen und liest die Seite.

import { sharedLive } from './multimodal-live-prototype.js';
import { generateAiResponse } from './api.js';
import { Storage } from './storage.js';
import { toast } from './toast.js';
import {
  BOARD_COLORS,
  WHITE_PAPER_SWATCHES,
  PAPER_TYPES,
  createBoardPage,
  planHandwritingBlock,
  interpolatePenPosition,
  findHighlightTarget,
  findCodenBlocksToErase,
  extractAutoBoardNote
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

const SESSIONS_KEY = 'coden_live_sessions_v2';

function loadSessions() {
  try {
    const raw = JSON.parse(localStorage.getItem(SESSIONS_KEY) || '[]');
    if (Array.isArray(raw)) {
      return raw.map(s => ({
        ...s,
        pages: Array.isArray(s.pages) && s.pages.length
          ? s.pages.map(p => ({ ...p, paper: PAPER_TYPES.includes(p.paper) ? p.paper : 'grid' }))
          : [createBoardPage('Seite 1', 'grid')]
      }));
    }
  } catch (_) {}
  return [];
}

function saveSessions(list) {
  try {
    const slim = list.slice(0, 24).map(s => ({
      id: s.id,
      subject: s.subject || 'Allgemein',
      subjectColor: s.subjectColor || '#2563eb',
      topic: s.topic || '',
      updatedAt: s.updatedAt || new Date().toISOString(),
      pageIndex: s.pageIndex || 0,
      sources: (s.sources || []).slice(0, 8).map(src => ({
        id: src.id, name: src.name, kind: src.kind, text: (src.text || '').slice(0, 6000), dataUrl: ''
      })),
      transcript: (s.transcript || []).slice(-30),
      pages: (s.pages || []).slice(0, 12).map(p => ({
        ...p,
        paper: PAPER_TYPES.includes(p.paper) ? p.paper : 'grid',
        blocks: (p.blocks || []).map(b => ({ ...b, progress: 1 })),
        highlights: (p.highlights || []).map(hl => ({ ...hl, progress: 1 })),
        strokes: (p.strokes || []).slice(-180)
      }))
    }));
    localStorage.setItem(SESSIONS_KEY, JSON.stringify(slim));
  } catch (_) {}
}

export function listLiveSessions() {
  return loadSessions().sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
}

export function deleteLiveSession(sessionId) {
  const next = loadSessions().filter(s => s.id !== sessionId);
  saveSessions(next);
  if (state.sessionId === sessionId) {
    state.sessionId = null;
  }
}

const state = {
  sessionId: null,
  subject: 'Allgemein',
  subjectColor: '#2563eb',
  topic: '',
  pages: [createBoardPage('Seite 1', 'grid')],
  pageIndex: 0,
  sources: [],        // [{ id, name, kind, text, dataUrl }]
  transcript: [],     // [{ role: 'user'|'ai'|'system', text, ts }]
  tool: 'pen',        // 'pen' | 'marker' | 'eraser'
  penColor: '#18181b',
  voice: 'Aoede',
  companionOpen: typeof window !== 'undefined' ? window.innerWidth >= 980 : true,
  liveActive: false,
  voiceLoopActive: false,
  voiceRecognition: null,
  livePhase: 'idle',
  liveStatus: 'Bereit',
  lastBoardAction: '',
  turnSpeechBuf: '',
  turnWroteOnBoard: false,
  turnFlushTimer: null,
  codenBusy: false,
  readingPage: false,
  // Animierter Stift von Coden
  pen: { visible: false, x: 90, y: 90, mode: 'write', label: 'Coden', color: '#1d4ed8' },
  queue: [],
  animRunning: false,
  canvasEl: null,
  ctx: null,
  penEl: null,
  scanEl: null,
  snapshotTimer: null,
  rerenderHost: null,
  onExit: null
};

export function openLiveSession({ sessionId = null, subject = 'Allgemein', subjectColor = '#2563eb', topic = '', paper = 'grid' } = {}) {
  stopLiveSessionInternal();
  state.queue = [];
  state.animRunning = false;
  state.pen.visible = false;

  const all = loadSessions();
  const existing = sessionId ? all.find(s => s.id === sessionId) : null;

  if (existing) {
    state.sessionId = existing.id;
    state.subject = existing.subject || subject;
    state.subjectColor = existing.subjectColor || subjectColor;
    state.topic = existing.topic || '';
    state.pages = existing.pages.length ? existing.pages : [createBoardPage('Seite 1', paper)];
    state.pageIndex = Math.min(existing.pageIndex || 0, state.pages.length - 1);
    state.sources = Array.isArray(existing.sources) ? existing.sources : [];
    state.transcript = Array.isArray(existing.transcript) ? existing.transcript : [];
  } else {
    const id = 'ls_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const defaultPaper = /mathe|physik|chemie|informatik/i.test(subject) ? 'grid' : 'lined';
    state.sessionId = id;
    state.subject = String(subject || 'Allgemein').slice(0, 48);
    state.subjectColor = subjectColor || '#2563eb';
    state.topic = String(topic || '').slice(0, 120);
    state.pages = [createBoardPage('Seite 1', PAPER_TYPES.includes(paper) ? paper : defaultPaper)];
    state.pageIndex = 0;
    state.sources = [];
    state.transcript = [];
    persistActiveSession();
  }

  state.companionOpen = typeof window !== 'undefined' ? window.innerWidth >= 980 : true;
  state.liveStatus = 'Bereit';
  return state.sessionId;
}

export function closeLiveSession() {
  persistActiveSession();
  stopLiveSessionInternal();
  state.sessionId = null;
}

function stopVoiceLoop() {
  state.voiceLoopActive = false;
  if (state.voiceRecognition) {
    try { state.voiceRecognition.onend = null; state.voiceRecognition.stop(); } catch (_) {}
    state.voiceRecognition = null;
  }
  try { window.speechSynthesis?.cancel(); } catch (_) {}
}

function stopLiveSessionInternal() {
  stopVoiceLoop();
  if (state.turnFlushTimer) { clearTimeout(state.turnFlushTimer); state.turnFlushTimer = null; }
  state.turnSpeechBuf = '';
  state.turnWroteOnBoard = false;
  if (state.liveActive || sharedLive.isSessionActive) {
    try { sharedLive.stopSession(); } catch (_) {}
  }
  state.liveActive = false;
  state.livePhase = 'idle';
  if (state.snapshotTimer) { clearInterval(state.snapshotTimer); state.snapshotTimer = null; }
}

function persistActiveSession() {
  if (!state.sessionId) return;
  const all = loadSessions();
  const entry = {
    id: state.sessionId,
    subject: state.subject,
    subjectColor: state.subjectColor,
    topic: state.topic,
    updatedAt: new Date().toISOString(),
    pageIndex: state.pageIndex,
    pages: state.pages,
    sources: state.sources,
    transcript: state.transcript
  };
  const idx = all.findIndex(s => s.id === state.sessionId);
  if (idx >= 0) all[idx] = entry;
  else all.unshift(entry);
  saveSessions(all);
}

function currentPage() {
  if (!state.pages.length) state.pages.push(createBoardPage('Seite 1', 'grid'));
  if (state.pageIndex >= state.pages.length) state.pageIndex = state.pages.length - 1;
  return state.pages[state.pageIndex];
}

function resolveColor(name) {
  if (typeof name === 'string' && name.startsWith('#')) return name;
  return BOARD_COLORS[name] || BOARD_COLORS.ink;
}

// IMMER reines weißes Papier (#FFFFFF) mit feinen Schulheft-Linien – egal ob Dark- oder Light-Mode
function drawPaperBackground(ctx, w, h, paper) {
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);

  if (paper === 'blank') return;

  if (paper === 'grid') {
    const step = 28;
    ctx.strokeStyle = '#e5ebf4';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = step; x < w; x += step) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, h);
    }
    for (let y = step; y < h; y += step) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(w, y + 0.5);
    }
    ctx.stroke();

    // Feiner linker Schulheft-Rand
    ctx.strokeStyle = 'rgba(225, 29, 72, 0.22)';
    ctx.beginPath();
    ctx.moveTo(42.5, 0);
    ctx.lineTo(42.5, h);
    ctx.stroke();
  } else if (paper === 'lined') {
    const step = 34;
    ctx.strokeStyle = '#dbe5f4';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let y = 52; y < h; y += step) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(w, y + 0.5);
    }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(225, 29, 72, 0.28)';
    ctx.beginPath();
    ctx.moveTo(46.5, 0);
    ctx.lineTo(46.5, h);
    ctx.stroke();
  }
}

function drawHighlightItem(ctx, hl) {
  const p = Math.max(0, Math.min(1, hl.progress ?? 1));
  if (p <= 0) return;

  ctx.save();
  if (hl.style === 'highlight') {
    // Leuchtender Pastell-Textmarker auf weißem Papier
    const markerFill = hl.color === 'emerald' ? 'rgba(52, 211, 153, 0.34)'
      : hl.color === 'rose' ? 'rgba(251, 113, 133, 0.30)'
      : hl.color === 'blue' ? 'rgba(96, 165, 250, 0.30)'
      : 'rgba(253, 224, 71, 0.52)';
    ctx.fillStyle = markerFill;
    const w = hl.width * p;
    const r = 6;
    ctx.beginPath();
    ctx.roundRect?.(hl.x, hl.y, w, hl.height, r) || ctx.rect(hl.x, hl.y, w, hl.height);
    ctx.fill();
  } else if (hl.style === 'underline') {
    ctx.strokeStyle = resolveColor(hl.color);
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    const y = hl.y + hl.height - 2;
    const endX = hl.x + hl.width * p;
    ctx.moveTo(hl.x, y);
    for (let x = hl.x; x <= endX; x += 14) {
      ctx.lineTo(x, y + Math.sin(x * 0.14) * 1.4);
    }
    ctx.stroke();
  } else if (hl.style === 'circle') {
    ctx.strokeStyle = resolveColor(hl.color);
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(
      hl.x + hl.width / 2,
      hl.y + hl.height / 2,
      hl.width / 2 + 8,
      hl.height / 2 + 6,
      -0.04,
      0,
      Math.PI * 2 * p
    );
    ctx.stroke();
  } else if (hl.style === 'arrow') {
    ctx.strokeStyle = resolveColor(hl.color);
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    const x1 = Math.max(16, hl.x - 34);
    const y1 = hl.y + hl.height / 2;
    const x2 = x1 + (hl.x - 6 - x1) * p;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y1);
    if (p > 0.75) {
      ctx.moveTo(x2 - 8, y1 - 5);
      ctx.lineTo(x2, y1);
      ctx.lineTo(x2 - 8, y1 + 5);
    }
    ctx.stroke();
  }

  // Saubere Markierung OHNE dunklen Textkasten – reiner Textmarker/Unterstreichung/Kreis auf weißem Papier
  ctx.restore();
}

function drawBlockItem(ctx, block) {
  const p = Math.max(0, Math.min(1, block.progress ?? 1));
  const visibleChars = Math.round(p * (block.totalChars || 1));
  if (visibleChars <= 0) return;

  ctx.save();
  if (typeof block.eraseAlpha === 'number') {
    ctx.globalAlpha = Math.max(0, Math.min(1, block.eraseAlpha));
  }
  // Dezente Karte auf weißem Papier für Formeln & Merksätze
  if (block.kind === 'formula' || block.kind === 'note') {
    ctx.fillStyle = block.kind === 'formula' ? 'rgba(4, 120, 87, 0.07)' : 'rgba(245, 158, 11, 0.11)';
    ctx.strokeStyle = block.kind === 'formula' ? 'rgba(4, 120, 87, 0.30)' : 'rgba(217, 119, 6, 0.34)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.roundRect?.(block.x - 12, block.y - 8, block.width + 20, block.height + 6, 10)
      || ctx.rect(block.x - 12, block.y - 8, block.width + 20, block.height + 6);
    ctx.fill();
    ctx.stroke();
  }

  const weight = block.kind === 'heading' ? '700' : block.kind === 'formula' ? '600' : '500';
  const family = block.kind === 'formula'
    ? '"JetBrains Mono", ui-monospace, monospace'
    : '"Kalam", "Caveat", "Inter", system-ui, sans-serif';
  ctx.font = `${weight} ${block.fontSize}px ${family}`;
  ctx.fillStyle = resolveColor(block.color);
  ctx.textBaseline = 'top';

  let rem = visibleChars;
  for (let i = 0; i < (block.lines || []).length; i++) {
    if (rem <= 0) break;
    const line = block.lines[i];
    const slice = line.slice(0, rem);
    ctx.fillText(slice, block.x, block.y + i * block.lineHeight);
    rem -= line.length;
  }

  if (block.kind === 'heading' && p > 0.35) {
    ctx.strokeStyle = 'rgba(29, 78, 216, 0.24)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    const uY = block.y + block.height - 2;
    ctx.moveTo(block.x, uY);
    ctx.lineTo(block.x + Math.min(340, block.width) * Math.min(1, p * 1.15), uY);
    ctx.stroke();
  }
  ctx.restore();
}

function drawUserStrokes(ctx, strokes) {
  for (const st of strokes || []) {
    if (!st.points || st.points.length < 2) continue;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (st.tool === 'eraser') {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 20;
    } else if (st.tool === 'marker') {
      ctx.strokeStyle = st.color || '#facc15';
      ctx.globalAlpha = 0.34;
      ctx.lineWidth = st.width || 16;
    } else {
      ctx.strokeStyle = st.color || '#18181b';
      ctx.lineWidth = st.width || 2.6;
    }
    ctx.beginPath();
    ctx.moveTo(st.points[0].x, st.points[0].y);
    for (let i = 1; i < st.points.length; i++) {
      const prev = st.points[i - 1];
      const pt = st.points[i];
      ctx.quadraticCurveTo(prev.x, prev.y, (prev.x + pt.x) / 2, (prev.y + pt.y) / 2);
    }
    ctx.stroke();
    ctx.restore();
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

  // Einheitliche Skalierung, damit auf Desktop geschriebene Notizen + Markierungen auch auf Handys (390px) exakt passen
  let maxContentRight = 0;
  for (const blk of page.blocks || []) {
    const right = (blk.x || 0) + (blk.width || 0) + 22;
    if (right > maxContentRight) maxContentRight = right;
  }
  if (maxContentRight > w - 12 && w > 220) {
    const sheetScale = Math.max(0.36, (w - 16) / maxContentRight);
    ctx.scale(sheetScale, sheetScale);
  }

  for (const hl of page.highlights || []) drawHighlightItem(ctx, hl);
  for (const blk of page.blocks || []) drawBlockItem(ctx, blk);
  drawUserStrokes(ctx, page.strokes);
  ctx.restore();
}

function updatePenOverlay() {
  const el = state.penEl;
  if (!el) return;
  if (!state.pen.visible) {
    el.classList.remove('active');
    return;
  }
  el.classList.add('active');
  el.classList.toggle('is-highlight', state.pen.mode === 'highlight');
  el.classList.toggle('is-eraser', state.pen.mode === 'eraser');
  el.style.transform = `translate3d(${Math.round(state.pen.x)}px, ${Math.round(state.pen.y)}px, 0)`;
  el.style.setProperty('--pen-color', state.pen.color || '#1d4ed8');
  const lbl = el.querySelector('.ll-pen-label');
  if (lbl) lbl.textContent = state.pen.label || 'Coden';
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
  }, 1500);
}

function animateBlockWrite(block) {
  return new Promise((resolve) => {
    const duration = Math.min(2400, Math.max(600, block.totalChars * 26));
    const t0 = performance.now();
    state.pen.visible = true;
    state.pen.mode = 'write';
    state.pen.color = resolveColor(block.color);
    state.pen.label = 'Coden schreibt …';

    function frame(now) {
      const p = Math.min(1, (now - t0) / duration);
      block.progress = p;
      const pos = interpolatePenPosition(block, p);
      state.pen.x = pos.x;
      state.pen.y = pos.y;
      redrawCanvas();
      updatePenOverlay();
      if (p < 1) {
        requestAnimationFrame(frame);
      } else {
        resolve();
      }
    }
    requestAnimationFrame(frame);
  });
}

function animateHighlightDraw(hl) {
  return new Promise((resolve) => {
    const duration = 560;
    const t0 = performance.now();
    state.pen.visible = true;
    state.pen.mode = 'highlight';
    state.pen.color = '#d97706';
    state.pen.label = 'Coden markiert …';

    function frame(now) {
      const p = Math.min(1, (now - t0) / duration);
      hl.progress = p;
      state.pen.x = hl.x + hl.width * p;
      state.pen.y = hl.y + hl.height * 0.55;
      redrawCanvas();
      updatePenOverlay();
      if (p < 1) {
        requestAnimationFrame(frame);
      } else {
        resolve();
      }
    }
    requestAnimationFrame(frame);
  });
}

function animateBlockErase(block) {
  return new Promise((resolve) => {
    const duration = 560;
    const t0 = performance.now();
    state.pen.visible = true;
    state.pen.mode = 'eraser';
    state.pen.color = '#f472b6';
    state.pen.label = 'Coden radiert …';

    function frame(now) {
      const p = Math.min(1, (now - t0) / duration);
      block.eraseAlpha = Math.max(0, 1 - p);
      // Sanfte Zickzack-Radierbewegung über Codens eigenen Block
      const sweepX = block.x + (block.width * 0.72) * (0.5 + 0.5 * Math.sin(p * Math.PI * 3 - Math.PI / 2));
      const sweepY = block.y + block.height * (0.25 + 0.55 * p);
      state.pen.x = sweepX;
      state.pen.y = sweepY;
      redrawCanvas();
      updatePenOverlay();
      if (p < 1) {
        requestAnimationFrame(frame);
      } else {
        resolve();
      }
    }
    requestAnimationFrame(frame);
  });
}

async function drainAnimationQueue() {
  if (state.animRunning) return;
  state.animRunning = true;
  updateVoiceStageDom();
  while (state.queue.length) {
    const job = state.queue.shift();
    const page = currentPage();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const canvasW = state.canvasEl ? (state.canvasEl.width / dpr) : 920;
    const canvasH = state.canvasEl ? (state.canvasEl.height / dpr) : 640;

    if (job.type === 'write') {
      const block = planHandwritingBlock(page, {
        text: job.text,
        kind: job.kind,
        color: job.color,
        by: 'coden',
        canvasWidth: canvasW
      });
      if (block.y + block.height > canvasH - 36) {
        const nextIdx = state.pages.length + 1;
        state.pages.push(createBoardPage(`Seite ${nextIdx}`, page.paper));
        state.pageIndex = state.pages.length - 1;
        const fresh = currentPage();
        const freshBlock = planHandwritingBlock(fresh, {
          text: job.text, kind: job.kind, color: job.color, by: 'coden', canvasWidth: canvasW
        });
        fresh.blocks.push(freshBlock);
        state.rerenderHost?.();
        await animateBlockWrite(freshBlock);
      } else {
        page.blocks.push(block);
        await animateBlockWrite(block);
      }
      persistActiveSession();
      updateVoiceStageDom();
    } else if (job.type === 'highlight') {
      const hl = findHighlightTarget(page, {
        ...job,
        canvasWidth: canvasW,
        canvasHeight: canvasH
      });
      page.highlights.push(hl);
      await animateHighlightDraw(hl);
      persistActiveSession();
      updateVoiceStageDom();
    } else if (job.type === 'erase') {
      const targets = findCodenBlocksToErase(page, job.targetText || 'last');
      for (const blk of targets) {
        await animateBlockErase(blk);
        page.blocks = page.blocks.filter(b => b.id !== blk.id);
        // Zugehörige Markierungen über dem radierten Block ebenfalls aufräumen
        page.highlights = (page.highlights || []).filter(hl => {
          if (hl.target === 'user') return true;
          const overlapsY = hl.y >= blk.y - 12 && hl.y <= blk.y + blk.height + 12;
          return !overlapsY;
        });
        redrawCanvas();
      }
      persistActiveSession();
      updateVoiceStageDom();
    }
  }
  state.animRunning = false;
  updateVoiceStageDom();
  setTimeout(() => {
    if (!state.animRunning && !state.queue.length) {
      state.pen.visible = false;
      updatePenOverlay();
    }
  }, 1100);
}

function enqueueBoardAnimation(job) {
  state.queue.push(job);
  drainAnimationQueue();
}

function captureCanvasJpeg() {
  if (!state.canvasEl) return null;
  try {
    return state.canvasEl.toDataURL('image/jpeg', 0.78);
  } catch (_) {
    return null;
  }
}

function noteBoardActivity(label) {
  const clean = String(label || '').trim();
  if (!clean) return;
  state.lastBoardAction = clean;
  updateVoiceStageDom();
}

function flushLiveTurnAutoWrite() {
  if (state.turnFlushTimer) {
    clearTimeout(state.turnFlushTimer);
    state.turnFlushTimer = null;
  }
  const spoken = String(state.turnSpeechBuf || '').trim();
  state.turnSpeechBuf = '';
  if (!spoken || state.turnWroteOnBoard) return;

  const page = currentPage();
  const auto = extractAutoBoardNote(spoken, page.blocks || []);
  if (auto && auto.text) {
    state.turnWroteOnBoard = true;
    enqueueBoardAnimation({
      type: 'write',
      text: auto.text,
      kind: auto.kind || 'step',
      color: auto.color || 'blue'
    });
    noteBoardActivity('Coden schreibt aufs Blatt …');
  }
}

// Audio-First Begleiter: Keine Wort-für-Wort-Sprechblasen – man hört Coden einfach sprechen
// und sieht eine ruhige Audio-Welle + den Live-Status auf dem weißen Blatt.
function updateVoiceStageDom() {
  const stage = document.getElementById('ll-voice-stage');
  if (!stage) return;

  const phase = state.animRunning
    ? 'writing'
    : state.liveActive
      ? (state.livePhase === 'speaking' ? 'speaking' : state.livePhase === 'connecting' ? 'connecting' : 'listening')
      : state.codenBusy ? 'writing' : 'idle';

  const orb = stage.querySelector('.ll-voice-orb');
  if (orb) orb.className = `ll-voice-orb is-${phase}`;

  const titleEl = stage.querySelector('.ll-voice-title');
  if (titleEl) {
    titleEl.textContent =
      phase === 'writing' ? 'Coden schreibt aufs Blatt …'
      : phase === 'speaking' ? 'Coden spricht …'
      : phase === 'listening' ? (state.liveStatus === 'Du sprichst …' ? 'Du sprichst …' : 'Höre dir zu …')
      : phase === 'connecting' ? 'Verbinde mit Gemini Live …'
      : 'Bereit zum Live-Lernen';
  }

  const subEl = stage.querySelector('.ll-voice-sub');
  if (subEl) {
    if (state.lastBoardAction) {
      subEl.textContent = state.lastBoardAction;
    } else if (state.liveActive) {
      subEl.textContent = 'Du hörst Coden direkt – alle Schritte landen live auf dem Blatt.';
    } else {
      subEl.textContent = 'Tippe auf den Kreis oder starte „Live sprechen“, um direkt loszulegen.';
    }
  }

  const page = currentPage();
  const metaEl = stage.querySelector('.ll-sheet-meta');
  if (metaEl) {
    const n = (page.blocks || []).length;
    const s = (page.strokes || []).length;
    metaEl.textContent = n || s
      ? `${page.title || `Seite ${state.pageIndex + 1}`} · ${n} ${n === 1 ? 'Eintrag' : 'Einträge'}${s ? ` · ${s} Skizzen` : ''}`
      : `${page.title || `Seite ${state.pageIndex + 1}`} · Weißes Blatt bereit`;
  }
}

function updateLiveStatusDom() {
  const badge = document.getElementById('ll-live-status');
  if (badge) {
    badge.textContent = state.liveStatus;
    badge.className = `ll-status-pill${state.liveActive ? ' is-live' : state.codenBusy ? ' is-busy' : ''}`;
  }
  const btn = document.getElementById('ll-live-toggle');
  if (btn) {
    btn.classList.toggle('live-on', state.liveActive);
    const lbl = btn.querySelector('.ll-live-label');
    if (lbl) lbl.textContent = state.liveActive ? 'Live beenden' : 'Live sprechen';
    const ico = btn.querySelector('.material-symbols-outlined');
    if (ico) ico.textContent = state.liveActive ? 'call_end' : 'graphic_eq';
  }
  updateVoiceStageDom();
}

function buildLiveTutorSystem() {
  const name = Storage.getSettings()?.userName || 'du';
  const srcContext = state.sources.length
    ? '\nHOCHGELADENE MATERIALIEN:\n' + state.sources.map((s, i) => `(${i + 1}) ${s.name}: ${(s.text || '[Bild/Grafik]').slice(0, 2600)}`).join('\n\n')
    : '';
  const page = currentPage();
  const boardText = page.blocks.length
    ? '\nAKTUELL AUF DEM BLATT:\n' + page.blocks.map(b => b.text).join('\n')
    : '';

  return `Du bist "Coden", ein warmherziger, kompetenter Live-Lernbegleiter (Gemini Live).
Ihr seid in einer Vollbild-Lernsession im Fach "${state.subject}" und teilt euch ein weißes Notizbuchblatt.
GOLDENE REGELN FÜR LIVE-LERNEN:
1. Sprich in klaren, freundlichen, gut verständlichen deutschen Sätzen – der Nutzer hört deine Stimme direkt.
2. PFLICHT BEIM AUFSCHREIBEN: Immer wenn du sagst „Jetzt schreibe ich …“, „Ich notiere …“ oder einen neuen Schritt, eine Formel oder einen Merksatz erklärst, MUSST du SOFORT im selben Zug das Werkzeug "tafel_schreiben" aufrufen! Sage NIEMALS, dass du etwas schreibst, ohne "tafel_schreiben" wirklich auszuführen!
3. Nutze deine Blatt-Werkzeuge aktiv während du sprichst:
   - "tafel_schreiben": schreibt Überschriften (heading), Schritte (step), Formeln (formula) oder Merksätze (note) live mit deinem Stift.
   - "tafel_markieren": markiert sauber OHNE Kasten sowohl deinen Text (target: "text") als auch die Handschrift/Skizze des Nutzers (target: "user" oder xPercent/yPercent).
   - "tafel_radieren": radiert deine eigenen Einträge wieder aus (targetText: "last", "all" oder Suchwort), ohne die Handschrift des Nutzers anzufassen.
   - "seite_lesen": liest das aktuelle Blatt frisch ein.
   - "tafel_loeschen": legt mit mode: "new_page" eine neue weiße Seite an.
4. Stelle kurze Verständnisfragen und geh auf ${name}s Tempo ein.
${state.topic ? `THEMA DER SESSION: ${state.topic}\n` : ''}${srcContext}${boardText}`;
}

function speakLiveReply(text) {
  return new Promise((resolve) => {
    const clean = String(text || '').replace(/[*#`_]+/g, '').trim();
    if (!clean || !('speechSynthesis' in window)) { resolve(); return; }
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(clean);
      u.lang = 'de-DE';
      u.rate = 1.03;
      const voices = window.speechSynthesis.getVoices?.() || [];
      const deVoice = voices.find(v => /de[-_]/i.test(v.lang));
      if (deVoice) u.voice = deVoice;
      u.onend = () => resolve();
      u.onerror = () => resolve();
      window.speechSynthesis.speak(u);
    } catch (_) {
      resolve();
    }
  });
}

function startHandsFreeVoiceLoop() {
  state.liveActive = true;
  state.voiceLoopActive = true;
  state.livePhase = 'listening';
  state.liveStatus = 'Live-Sprachmodus aktiv – sprich einfach los';
  updateLiveStatusDom();

  const intro = state.topic
    ? `Hallo! Ich bin live im Fach ${state.subject} für „${state.topic}“ dabei. Sprich einfach los oder zeichne aufs Blatt.`
    : `Hallo! Ich bin live im Fach ${state.subject} dabei. Erzähl mir einfach dein Thema oder schreib etwas aufs Blatt.`;
  noteBoardActivity('Sprachmodus bereit – sprich einfach los.');

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    state.liveStatus = 'Live aktiv (Eingabe im Begleiter)';
    updateLiveStatusDom();
    speakLiveReply(intro);
    return;
  }

  const listen = () => {
    if (!state.voiceLoopActive) return;
    try {
      const rec = new SR();
      rec.lang = 'de-DE';
      rec.continuous = false;
      rec.interimResults = false;
      state.voiceRecognition = rec;
      state.liveStatus = 'Höre zu …';
      updateLiveStatusDom();

      rec.onresult = async (ev) => {
        const spoken = Array.from(ev.results || []).map(r => r[0]?.transcript || '').join(' ').trim();
        if (!spoken || !state.voiceLoopActive) return;
        try { rec.stop(); } catch (_) {}
        state.liveStatus = 'Coden arbeitet am Blatt …';
        updateLiveStatusDom();
        const reply = await askCodenOnBoard(spoken, { skipLiveForward: true });
        if (reply && state.voiceLoopActive) {
          state.liveStatus = 'Coden spricht …';
          updateLiveStatusDom();
          await speakLiveReply(reply);
        }
        if (state.voiceLoopActive) setTimeout(listen, 280);
      };

      rec.onerror = (ev) => {
        if (!state.voiceLoopActive) return;
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
          state.liveStatus = 'Live aktiv (Mikrofon im Browser freigeben oder tippen)';
          updateLiveStatusDom();
          return;
        }
        setTimeout(listen, 700);
      };

      rec.onend = () => {
        if (state.voiceLoopActive && !state.codenBusy) {
          setTimeout(listen, 420);
        }
      };

      rec.start();
    } catch (_) {
      state.liveStatus = 'Live aktiv (Eingabe im Begleiter)';
      updateLiveStatusDom();
    }
  };

  speakLiveReply(intro).then(() => {
    if (state.voiceLoopActive) listen();
  });
}

async function toggleGeminiLiveSession() {
  if (state.liveActive || state.voiceLoopActive || sharedLive.isSessionActive) {
    stopLiveSessionInternal();
    state.liveStatus = 'Beendet';
    updateLiveStatusDom();
    return;
  }

  state.liveActive = true;
  state.liveStatus = 'Verbinde mit Gemini Live …';
  updateLiveStatusDom();

  await sharedLive.initSession(null, null, [], {
    headless: true,
    mode: 'whiteboard',
    voice: state.voice,
    system: buildLiveTutorSystem(),
    greeting: state.topic
      ? `Hallo Coden! Wir starten unsere Lernsession im Fach ${state.subject} zum Thema „${state.topic}“. Begrüße mich kurz, schreib die Überschrift mit tafel_schreiben auf unser Blatt und erkläre den ersten Schritt.`
      : `Hallo Coden! Wir sind in unserer Lernsession für ${state.subject}. Begrüße mich kurz auf Deutsch und frag mich, welches Thema oder Arbeitsblatt wir heute angehen wollen.`,
    onStatus: (text, phase) => {
      state.liveStatus = text;
      state.livePhase = phase;
      updateLiveStatusDom();
    },
    // Audio-first: Gesprochene Wörter werden NICHT als Textboxen angezeigt, sondern im Hintergrund
    // nur geprüft, damit angekündigtes Schreiben garantiert auf dem Blatt landet!
    onTranscript: ({ role, text }) => {
      const clean = String(text || '').trim();
      if (!clean) return;
      if (role === 'user') {
        flushLiveTurnAutoWrite();
        state.turnWroteOnBoard = false;
        state.turnSpeechBuf = '';
        state.livePhase = 'listening';
        state.liveStatus = 'Du sprichst …';
        updateLiveStatusDom();
        return;
      }
      if (role === 'ai') {
        state.livePhase = 'speaking';
        state.turnSpeechBuf = (state.turnSpeechBuf ? state.turnSpeechBuf + ' ' : '') + clean;
        if (state.turnFlushTimer) clearTimeout(state.turnFlushTimer);
        state.turnFlushTimer = setTimeout(flushLiveTurnAutoWrite, 1850);
        updateVoiceStageDom();
      }
    },
    onTurnComplete: () => {
      flushLiveTurnAutoWrite();
      state.turnWroteOnBoard = false;
      updateVoiceStageDom();
    },
    onFallbackVoice: () => {
      startHandsFreeVoiceLoop();
    },
    onToolCall: async (fc) => {
      const args = fc.args || {};
      if (fc.name === 'tafel_schreiben' && args.text) {
        state.turnWroteOnBoard = true;
        state.turnSpeechBuf = '';
        if (state.turnFlushTimer) { clearTimeout(state.turnFlushTimer); state.turnFlushTimer = null; }
        enqueueBoardAnimation({
          type: 'write',
          text: String(args.text),
          kind: args.kind || 'body',
          color: args.color || 'ink'
        });
        noteBoardActivity('Coden schreibt aufs Blatt …');
        return { ok: true, written: true };
      }
      if (fc.name === 'tafel_markieren') {
        enqueueBoardAnimation({
          type: 'highlight',
          targetText: String(args.targetText || ''),
          target: args.target || (args.xPercent != null ? 'user' : 'text'),
          style: args.style || 'highlight',
          color: args.color || 'amber',
          xPercent: args.xPercent ?? null,
          yPercent: args.yPercent ?? null,
          widthPercent: args.widthPercent ?? null,
          heightPercent: args.heightPercent ?? null
        });
        noteBoardActivity(args.target === 'user' ? 'Coden markiert deine Stelle …' : 'Coden hebt das Wichtigste hervor …');
        return { ok: true, highlighted: true };
      }
      if (fc.name === 'tafel_radieren') {
        const who = String(args.targetText || 'last');
        enqueueBoardAnimation({ type: 'erase', targetText: who });
        noteBoardActivity('Coden radiert eigenen Eintrag aus …');
        return { ok: true, erased: true };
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
        persistActiveSession();
        state.rerenderHost?.();
        return { ok: true };
      }
      if (fc.name === 'seite_lesen') {
        triggerPageScanVisual();
        const img = captureCanvasJpeg();
        if (img) sharedLive.sendImage(img);
        noteBoardActivity('Coden liest deine Seite …');
        return { ok: true, snapshotSent: !!img };
      }
      return { ok: false };
    },
    onReady: (live) => {
      state.liveStatus = 'Gemini Live aktiv';
      updateLiveStatusDom();
      const snap = captureCanvasJpeg();
      if (snap) live.sendImage(snap);
      for (const s of state.sources.filter(x => x.dataUrl)) live.sendImage(s.dataUrl);
      if (state.snapshotTimer) clearInterval(state.snapshotTimer);
      state.snapshotTimer = setInterval(() => {
        if (!state.liveActive || !sharedLive.isSessionActive) return;
        const img = captureCanvasJpeg();
        if (img) sharedLive.sendImage(img);
      }, 6000);
    },
    onEnd: () => {
      if (state.voiceLoopActive) return;
      state.liveActive = false;
      state.livePhase = 'idle';
      state.liveStatus = 'Bereit';
      if (state.snapshotTimer) { clearInterval(state.snapshotTimer); state.snapshotTimer = null; }
      updateLiveStatusDom();
    }
  });
}

async function askCodenOnBoard(promptText, opts = {}) {
  const q = String(promptText || state.topic || '').trim();
  if (!q) {
    toast('Gib kurz ein Thema oder eine Frage ein.', { type: 'info' });
    return '';
  }
  if (!state.topic) {
    state.topic = q.slice(0, 120);
    persistActiveSession();
  }
  if (!opts.skipLiveForward && state.liveActive && sharedLive.isSessionActive) {
    sharedLive.sendNote(`Bitte erkläre mir jetzt auf unserem Blatt und rufe sofort tafel_schreiben auf: ${q}`, true);
    noteBoardActivity('Frage an Gemini Live gesendet …');
    return '';
  }

  state.codenBusy = true;
  state.liveStatus = 'Coden arbeitet am Blatt …';
  noteBoardActivity(`Schreibt zu „${q.slice(0, 48)}“ …`);
  updateLiveStatusDom();

  const wantsErase = /\b(radier|wegradier|lösch.*dein|entfern.*dein|wegmachen)\b/i.test(q);
  const wantsMarkUser = /\b(markier|unterstreich|kreis).*(meine|mein|handschrift|zeichnung|skizze|geschrieben|notiz)\b/i.test(q);

  if (wantsErase) {
    const allOwn = /\b(alles|alle)\b/i.test(q);
    enqueueBoardAnimation({ type: 'erase', targetText: allOwn ? 'all' : 'last' });
    const spoken = allOwn
      ? 'Erledigt – ich habe meine eigenen Einträge sauber ausradiert. Deine Notizen sind geblieben.'
      : 'Ich habe meinen letzten Eintrag sauber ausradiert. Deine eigene Handschrift bleibt unberührt.';
    noteBoardActivity('Eigener Eintrag ausradiert.');
    state.codenBusy = false;
    state.liveStatus = state.liveActive ? 'Live aktiv' : 'Bereit';
    updateLiveStatusDom();
    return spoken;
  }

  if (wantsMarkUser) {
    const style = /kreis/i.test(q) ? 'circle' : /unterstreich/i.test(q) ? 'underline' : 'highlight';
    enqueueBoardAnimation({ type: 'highlight', target: 'user', style, color: 'amber', targetText: '' });
    const spoken = 'Ich habe deine Stelle auf dem Blatt sauber hervorgehoben.';
    noteBoardActivity('Deine Handschrift hervorgehoben.');
    state.codenBusy = false;
    state.liveStatus = state.liveActive ? 'Live aktiv' : 'Bereit';
    updateLiveStatusDom();
    return spoken;
  }

  enqueueBoardAnimation({ type: 'write', kind: 'heading', color: 'blue', text: q });

  const page = currentPage();
  const hasUserStrokes = (page.strokes || []).some(s => s.tool !== 'eraser' && (s.points?.length || 0) >= 2);
  const srcSummary = state.sources.map(s => `${s.name}: ${(s.text || '').slice(0, 2000)}`).join('\n\n');
  const sys = `Du bist Coden auf einem geteilten weißen Notizbuchblatt im Fach ${state.subject}. Die Überschrift steht bereits oben. Erstelle jetzt 3–5 klare, schrittweise Notizbuch-Einträge auf Deutsch.
Du darfst auch "highlight" (target: "text" oder "user" für Nutzer-Handschrift, OHNE label-Kasten) und "erase" (targetText: "last" oder Suchwort für deine eigenen Einträge) nutzen.
Antworte AUSSCHLIESSLICH mit gültigem JSON:
{
  "spoken": "Kurze, warme Erklärung in 2–3 Sätzen",
  "actions": [
    { "type": "write", "kind": "step", "color": "ink", "text": "Schritt 1: Verständliche Erklärung" },
    { "type": "write", "kind": "formula", "color": "emerald", "text": "Kernformel oder Regel" },
    { "type": "write", "kind": "note", "color": "amber", "text": "Merksatz für die Prüfung" },
    { "type": "highlight", "target": "text", "targetText": "Schlüsselwort aus der Formel oder Regel", "style": "highlight", "color": "amber" }
  ]
}`;

  let spokenOut = '';
  try {
    const aiPromise = generateAiResponse([
      { role: 'system', content: sys },
      { role: 'user', content: `FACH: ${state.subject}\nTHEMA / FRAGE: ${q}${hasUserStrokes ? '\nHINWEIS: Der Nutzer hat bereits selbst etwas auf das Blatt geschrieben/gezeichnet.' : ''}${srcSummary ? `\n\nMATERIAL:\n${srcSummary}` : ''}` }
    ], 'flash');
    const timeoutPromise = new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 9000));
    const raw = await Promise.race([aiPromise, timeoutPromise]);

    const fenced = String(raw || '').match(/```(?:json)?\s*([\s\S]*?)```/i);
    const body = fenced ? fenced[1] : String(raw || '');
    const start = body.indexOf('{');
    const end = body.lastIndexOf('}');
    if (start === -1 || end <= start) throw new Error('Kein JSON');
    const parsed = JSON.parse(body.slice(start, end + 1));

    if (parsed.spoken) {
      spokenOut = String(parsed.spoken);
    }
    const actions = Array.isArray(parsed.actions) ? parsed.actions.slice(0, 8) : [];
    for (const act of actions) {
      if (act.type === 'erase') {
        enqueueBoardAnimation({ type: 'erase', targetText: act.targetText || 'last' });
      } else if (act.type === 'highlight') {
        enqueueBoardAnimation({
          type: 'highlight',
          target: act.target || 'text',
          targetText: act.targetText || '',
          style: act.style || 'highlight',
          color: act.color || 'amber',
          xPercent: act.xPercent ?? null,
          yPercent: act.yPercent ?? null,
          widthPercent: act.widthPercent ?? null,
          heightPercent: act.heightPercent ?? null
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
    noteBoardActivity('Auf dem Blatt notiert.');
  } catch (_) {
    const isPythagoras = /pythagoras/i.test(q);
    const stepText = isPythagoras
      ? '1. Gilt in jedem rechtwinkligen Dreieck (rechter Winkel = 90°)'
      : `1. Grundidee von „${q}“ im Fach ${state.subject} klar festhalten`;
    const formulaText = isPythagoras
      ? 'a² + b² = c²   (Kathete² + Kathete² = Hypotenuse²)'
      : 'Prinzip → Beispiel → Anwendung prüfen';
    const noteText = isPythagoras
      ? 'Merksatz: c ist immer die längste Seite gegenüber vom 90°-Winkel.'
      : 'Schreibe oder zeichne direkt dazu – oder starte Live sprechen.';
    enqueueBoardAnimation({ type: 'write', kind: 'step', color: 'ink', text: stepText });
    enqueueBoardAnimation({ type: 'write', kind: 'formula', color: 'emerald', text: formulaText });
    enqueueBoardAnimation({ type: 'write', kind: 'note', color: 'amber', text: noteText });
    enqueueBoardAnimation({
      type: 'highlight',
      target: 'text',
      targetText: isPythagoras ? 'a² + b² = c²' : (q.split(' ')[0] || 'Prinzip'),
      style: 'highlight',
      color: 'amber'
    });
    if (hasUserStrokes) {
      enqueueBoardAnimation({ type: 'highlight', target: 'user', style: 'circle', color: 'blue' });
    }
    spokenOut = isPythagoras
      ? 'Ich habe den Satz des Pythagoras auf dein Blatt geschrieben und a² + b² = c² markiert. Wollen wir zusammen ein Rechenbeispiel machen?'
      : `Ich habe „${q}“ übersichtlich auf dein Blatt geschrieben und das Wichtigste markiert.`;
    noteBoardActivity('Auf dem Blatt notiert.');
  } finally {
    state.codenBusy = false;
    state.liveStatus = state.liveActive ? 'Live aktiv' : 'Bereit';
    updateLiveStatusDom();
  }
  return spokenOut;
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
  persistActiveSession();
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
      color: state.tool === 'marker' ? '#facc15' : state.penColor,
      width: state.tool === 'marker' ? 16 : 2.6,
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
    persistActiveSession();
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
  redrawCanvas();
}

export function renderLiveSessionFullscreen(onRerender, onExit) {
  state.rerenderHost = onRerender;
  state.onExit = onExit;
  const page = currentPage();

  const fileInput = h('input', {
    type: 'file',
    accept: 'image/*,.txt,.md,.csv,.json,.pdf',
    multiple: true,
    style: 'display:none',
    onchange: (e) => handleFileUpload(e.target.files, onRerender)
  });

  const titleInput = h('input', {
    type: 'text',
    class: 'll-fs-title-input',
    placeholder: 'Session-Thema benennen …',
    value: state.topic,
    'aria-label': 'Session-Thema',
    oninput: (e) => {
      state.topic = e.target.value.slice(0, 120);
      persistActiveSession();
    }
  });

  // 1) Eine einzige schlanke Vollbild-Kopfzeile (52px)
  const topBar = h('header', { class: 'll-fs-bar' },
    h('div', { class: 'll-fs-left' },
      h('button', {
        type: 'button',
        class: 'll-fs-back',
        title: 'Session schließen und zurück zu Lernen',
        onclick: () => {
          closeLiveSession();
          onExit?.();
        }
      }, ic('arrow_back'), h('span', { text: 'Zurück' })),
      h('span', { class: 'll-fs-subject-dot', style: `--sub:${state.subjectColor}` }),
      h('span', { class: 'll-fs-subject', text: state.subject }),
      h('span', { class: 'll-fs-sep', text: '/' }),
      titleInput
    ),
    h('div', { class: 'll-fs-tools' },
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
      h('span', { class: 'll-fs-divider' }),
      h('div', { class: 'll-colors' },
        ...WHITE_PAPER_SWATCHES.map(sw => h('button', {
          type: 'button',
          class: `ll-swatch${state.penColor === sw.hex ? ' active' : ''}`,
          style: `--sw:${sw.hex}`,
          title: sw.label,
          'aria-label': `Farbe ${sw.label}`,
          onclick: () => { state.penColor = sw.hex; if (state.tool === 'eraser') state.tool = 'pen'; onRerender(); }
        }))
      ),
      h('span', { class: 'll-fs-divider' }),
      h('div', { class: 'll-paper-seg' },
        ...[['grid', 'Karo'], ['lined', 'Liniert'], ['blank', 'Blanko']].map(([p, lbl]) => h('button', {
          type: 'button',
          class: `ll-paper-btn${page.paper === p ? ' active' : ''}`,
          onclick: () => { page.paper = p; redrawCanvas(); persistActiveSession(); onRerender(); }
        }, lbl))
      ),
      h('span', { class: 'll-fs-divider' }),
      h('button', {
        type: 'button',
        class: 'll-tool-btn',
        title: 'Coden liest deine Seite',
        onclick: () => {
          triggerPageScanVisual();
          const img = captureCanvasJpeg();
          if (state.liveActive && sharedLive.isSessionActive && img) {
            sharedLive.sendImage(img);
            sharedLive.sendNote('Bitte lies meine aktuelle Seite und gib mir kurz Feedback.', true);
            noteBoardActivity('Seite an Gemini Live gesendet …');
          } else {
            toast('Seite gescannt. Starte „Live sprechen“, damit Coden sie direkt kommentiert.', { type: 'info' });
          }
        }
      }, ic('visibility')),
      h('button', {
        type: 'button',
        class: 'll-tool-btn',
        title: 'Aktuelle Seite leeren',
        onclick: () => {
          page.blocks = [];
          page.highlights = [];
          page.strokes = [];
          redrawCanvas();
          persistActiveSession();
        }
      }, ic('delete_sweep'))
    ),
    h('div', { class: 'll-fs-right' },
      fileInput,
      h('button', {
        type: 'button',
        class: 'll-btn',
        title: 'Arbeitsblatt, Foto oder Notiz hochladen',
        onclick: () => fileInput.click()
      }, ic('upload_file'), h('span', { class: 'll-btn-txt', text: 'Datei' })),
      h('button', {
        type: 'button',
        id: 'll-live-toggle',
        class: `ll-btn primary${state.liveActive ? ' live-on' : ''}`,
        onclick: () => toggleGeminiLiveSession()
      }, ic(state.liveActive ? 'call_end' : 'graphic_eq'), h('span', { class: 'll-live-label', text: state.liveActive ? 'Live beenden' : 'Live sprechen' })),
      h('button', {
        type: 'button',
        class: `ll-tool-btn${state.companionOpen ? ' active' : ''}`,
        title: state.companionOpen ? 'Coden-Begleitung ausblenden (100% Blatt)' : 'Coden-Begleitung einblenden',
        'aria-label': 'Begleitung umschalten',
        onclick: () => { state.companionOpen = !state.companionOpen; onRerender(); }
      }, ic('dock_to_left'))
    )
  );

  // 2) Schreibtisch + reines weißes Papier-Blatt (Canvas)
  const stage = h('div', { class: 'll-paper-sheet' });
  const canvas = h('canvas', { class: 'll-canvas', 'aria-label': 'Weißes Notizbuchblatt' });
  const penEl = h('div', { class: 'll-coden-pen', 'aria-hidden': 'true' },
    h('span', { class: 'll-pen-dot' }),
    h('span', { class: 'll-pen-label', text: 'Coden' })
  );
  const scanEl = h('div', { class: 'll-scan-line', 'aria-hidden': 'true' });
  stage.append(canvas, penEl, scanEl);

  const pageStrip = h('div', { class: 'll-page-dock' },
    h('div', { class: 'll-page-tabs' },
      ...state.pages.map((p, idx) => h('button', {
        type: 'button',
        class: `ll-page-tab${idx === state.pageIndex ? ' active' : ''}`,
        onclick: () => { state.pageIndex = idx; persistActiveSession(); onRerender(); }
      }, p.title || `Seite ${idx + 1}`)),
      h('button', {
        type: 'button',
        class: 'll-page-add',
        title: 'Neue weiße Seite hinzufügen',
        onclick: () => {
          state.pages.push(createBoardPage(`Seite ${state.pages.length + 1}`, page.paper));
          state.pageIndex = state.pages.length - 1;
          persistActiveSession();
          onRerender();
        }
      }, ic('add'), h('span', { text: 'Seite' }))
    ),
    h('span', { id: 'll-live-status', class: `ll-status-pill${state.liveActive ? ' is-live' : ''}`, text: state.liveStatus })
  );

  const desk = h('div', { class: 'll-desk' }, stage, pageStrip);

  // 3) Einklappbare rechte Coden-Begleitung
  const promptInput = h('input', {
    type: 'text',
    class: 'll-ask-input',
    placeholder: `Thema in ${state.subject} erklären oder Frage …`,
    'aria-label': 'Thema oder Frage für Coden'
  });

  const askForm = h('form', {
    class: 'll-ask-form',
    onsubmit: (e) => {
      e.preventDefault();
      const val = promptInput.value.trim();
      if (!val) return;
      promptInput.value = '';
      askCodenOnBoard(val);
    }
  },
    promptInput,
    h('button', { type: 'submit', class: 'll-btn primary sm', title: 'Coden schreibt es live aufs Blatt' },
      ic('draw'), h('span', { text: 'Aufs Blatt' })
    )
  );

  const voiceSel = h('select', {
    class: 'll-voice-select',
    title: 'Stimme von Coden (Gemini 4 Live)',
    onchange: (e) => { state.voice = e.target.value; }
  },
    ...['Aoede', 'Kore', 'Puck', 'Charon', 'Fenrir'].map(v => h('option', { value: v, selected: state.voice === v, text: `Stimme: ${v}` }))
  );

  const sourcesBox = h('div', { class: 'll-sources' },
    state.sources.length
      ? h('div', { class: 'll-src-chips' },
          ...state.sources.map(s => h('span', { class: 'll-src-chip' },
            ic(s.kind === 'image' ? 'image' : 'description'),
            h('span', { text: s.name }),
            h('button', {
              type: 'button',
              'aria-label': 'Entfernen',
              onclick: () => { state.sources = state.sources.filter(x => x.id !== s.id); persistActiveSession(); onRerender(); }
            }, '×')
          ))
        )
      : null
  );

  const voiceStage = h('div', { class: 'll-voice-stage', id: 'll-voice-stage' },
    h('button', {
      type: 'button',
      class: 'll-voice-orb is-idle',
      title: 'Tippen zum Starten oder Beenden von Live sprechen',
      'aria-label': 'Live sprechen umschalten',
      onclick: () => toggleGeminiLiveSession()
    },
      h('span', { class: 'll-orb-ring', 'aria-hidden': 'true' }),
      h('span', { class: 'll-orb-bars', 'aria-hidden': 'true' },
        h('i'), h('i'), h('i'), h('i'), h('i')
      )
    ),
    h('strong', { class: 'll-voice-title', text: 'Bereit zum Live-Lernen' }),
    h('p', { class: 'll-voice-sub', text: 'Tippe auf den Kreis oder starte „Live sprechen“, um direkt loszulegen.' }),
    h('div', { class: 'll-sheet-meta', text: `${page.title || 'Seite 1'} · Weißes Blatt bereit` }),
    h('div', { class: 'll-quick-actions' },
      h('button', {
        type: 'button',
        class: 'll-quick-btn',
        onclick: () => {
          triggerPageScanVisual();
          const img = captureCanvasJpeg();
          if (state.liveActive && sharedLive.isSessionActive && img) {
            sharedLive.sendImage(img);
            sharedLive.sendNote('Bitte lies meine aktuelle Seite und erkläre mir den nächsten Schritt.', true);
            noteBoardActivity('Coden prüft deine Seite …');
          } else {
            toast('Starte „Live sprechen“, damit Coden deine Seite direkt vorliest und prüft.', { type: 'info' });
          }
        }
      }, ic('visibility'), h('span', { text: 'Seite prüfen' })),
      h('button', {
        type: 'button',
        class: 'll-quick-btn',
        onclick: () => {
          enqueueBoardAnimation({ type: 'erase', targetText: 'last' });
          noteBoardActivity('Letzten Coden-Eintrag ausradiert.');
        }
      }, ic('ink_eraser'), h('span', { text: 'Letztes radieren' })),
      h('button', {
        type: 'button',
        class: 'll-quick-btn',
        onclick: () => {
          state.pages.push(createBoardPage(`Seite ${state.pages.length + 1}`, page.paper));
          state.pageIndex = state.pages.length - 1;
          persistActiveSession();
          onRerender();
        }
      }, ic('note_add'), h('span', { text: 'Neues Blatt' }))
    )
  );

  const companion = h('aside', { class: `ll-companion${state.companionOpen ? ' is-open' : ''}` },
    h('div', { class: 'll-companion-head' },
      h('strong', { text: 'Coden Begleitung' }),
      voiceSel
    ),
    askForm,
    sourcesBox,
    voiceStage,
    h('div', { class: 'll-companion-foot' },
      h('button', {
        type: 'button',
        class: 'll-btn subtle',
        onclick: () => {
          const allText = state.pages.flatMap(p => (p.blocks || []).map(b => b.text)).join('\n');
          closeLiveSession();
          document.dispatchEvent(new CustomEvent('coden:openPodcast', {
            detail: { topic: state.topic || state.subject, sourceText: allText || state.sources.map(s => s.text).join('\n') }
          }));
        }
      }, ic('podcasts'), h('span', { text: 'Als Lern-Podcast speichern' }))
    )
  );

  const body = h('div', { class: `ll-fs-body${state.companionOpen ? ' with-companion' : ''}` }, desk, companion);
  const shell = h('div', { class: 'll-fs-shell' }, topBar, body);

  state.canvasEl = canvas;
  state.ctx = canvas.getContext('2d');
  state.penEl = penEl;
  state.scanEl = scanEl;
  attachCanvasPointerEvents(canvas);

  requestAnimationFrame(() => {
    resizeCanvasToStage(canvas, stage);
    updateVoiceStageDom();
    updateLiveStatusDom();
    updatePenOverlay();
  });

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => {
      if (!canvas.isConnected) { ro.disconnect(); return; }
      resizeCanvasToStage(canvas, stage);
    });
    ro.observe(stage);
  }

  return shell;
}

// Kompatibilitäts-Export falls ältere Stellen renderLiveLearnTab importieren
export function renderLiveLearnTab(onRerender) {
  if (!state.sessionId) openLiveSession({ subject: 'Allgemein' });
  return renderLiveSessionFullscreen(onRerender, () => {});
}
