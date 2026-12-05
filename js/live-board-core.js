// js/live-board-core.js – Reine Logik für die geteilte Live-Lernen-Seite auf reinem weißem Papier.
// Berechnet Layout, Zeilenumbrüche, Schreib-Animationen für Codens Stift und Markierungs-Koordinaten.
// Alle Schreibfarben sind kontraststark für weißes Papier (#FFFFFF) ausgelegt – unabhängig vom App-Theme.

export const PAPER_TYPES = ['grid', 'lined', 'blank'];

export const BOARD_COLORS = {
  ink: '#18181b',
  inkLight: '#18181b',
  blue: '#1d4ed8',
  emerald: '#047857',
  amber: '#b45309',
  rose: '#be123c'
};

export const WHITE_PAPER_SWATCHES = [
  { hex: '#18181b', label: 'Schwarz' },
  { hex: '#1d4ed8', label: 'Blau' },
  { hex: '#047857', label: 'Grün' },
  { hex: '#b45309', label: 'Ocker' },
  { hex: '#be123c', label: 'Rot' }
];

export function createBoardPage(title = 'Seite 1', paper = 'grid') {
  const safePaper = PAPER_TYPES.includes(paper) ? paper : 'grid';
  return {
    id: 'pg_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    title: String(title || 'Seite 1').slice(0, 80),
    paper: safePaper,
    blocks: [],      // { id, kind, text, lines, x, y, width, height, fontSize, lineHeight, color, progress, by }
    highlights: [],  // { id, targetText, style, color, label, x, y, width, height, progress }
    strokes: [],     // Nutzer-Freihandstriche: { color, width, tool, points: [{x,y}] }
    attachments: []  // Hochgeladene Dateien/Bilder als Referenz
  };
}

export function wrapTextToLines(text, maxChars = 48) {
  const clean = String(text || '').replace(/\r\n?/g, '\n').trim();
  if (!clean) return [];
  const limit = Math.max(16, Number(maxChars) || 48);
  const out = [];
  for (const para of clean.split('\n')) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (!words.length) continue;
    let line = '';
    for (const w of words) {
      if (!line) {
        line = w;
      } else if (line.length + 1 + w.length <= limit) {
        line += ' ' + w;
      } else {
        out.push(line);
        line = w;
      }
    }
    if (line) out.push(line);
  }
  return out;
}

export function nextBlockY(page, paddingTop = 58) {
  if (!page || !Array.isArray(page.blocks) || !page.blocks.length) return paddingTop;
  let maxBottom = paddingTop;
  for (const b of page.blocks) {
    const bottom = (b.y || 0) + (b.height || 34) + 20;
    if (bottom > maxBottom) maxBottom = bottom;
  }
  return maxBottom;
}

export function planHandwritingBlock(page, {
  text = '',
  kind = 'body',
  color = 'ink',
  by = 'coden',
  canvasWidth = 860
} = {}) {
  const safeKind = ['heading', 'step', 'formula', 'note', 'body'].includes(kind) ? kind : 'body';
  const fontSize = safeKind === 'heading' ? 24 : safeKind === 'formula' ? 20 : safeKind === 'note' ? 16 : 18;
  const lineHeight = Math.round(fontSize * 1.5);
  const marginX = safeKind === 'step' ? 68 : safeKind === 'note' ? 64 : 54;
  const usableWidth = Math.max(240, canvasWidth - marginX * 2);
  const avgCharPx = fontSize * 0.56;
  const maxChars = Math.max(20, Math.floor(usableWidth / avgCharPx));

  const prefix = safeKind === 'step' ? '→ ' : safeKind === 'note' ? '★ ' : '';
  const lines = wrapTextToLines(prefix + String(text || '').trim(), maxChars);
  const y = nextBlockY(page);
  const height = Math.max(lineHeight, lines.length * lineHeight + (safeKind === 'formula' || safeKind === 'note' ? 18 : 6));
  const totalChars = lines.reduce((sum, l) => sum + l.length, 0);

  return {
    id: 'blk_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    kind: safeKind,
    text: String(text || '').trim(),
    lines,
    x: marginX,
    y,
    width: usableWidth,
    height,
    fontSize,
    lineHeight,
    color: BOARD_COLORS[color] ? color : (safeKind === 'heading' ? 'blue' : safeKind === 'formula' ? 'emerald' : safeKind === 'note' ? 'amber' : 'ink'),
    totalChars: Math.max(1, totalChars),
    progress: 0,
    by
  };
}

export function interpolatePenPosition(block, progress = 0) {
  const p = Math.max(0, Math.min(1, Number(progress) || 0));
  if (!block || !Array.isArray(block.lines) || !block.lines.length) {
    return { x: 60, y: 60, visibleChars: 0, lineIndex: 0 };
  }
  const targetChars = Math.round(p * block.totalChars);
  let rem = targetChars;
  let lineIndex = 0;
  let col = 0;
  for (let i = 0; i < block.lines.length; i++) {
    const len = block.lines[i].length;
    if (rem <= len || i === block.lines.length - 1) {
      lineIndex = i;
      col = Math.min(len, rem);
      break;
    }
    rem -= len;
  }
  const charPx = block.fontSize * 0.55;
  const jitterY = Math.sin(targetChars * 1.4) * 1.6;
  const x = block.x + col * charPx + 4;
  const y = block.y + lineIndex * block.lineHeight + block.fontSize * 0.72 + jitterY;
  return { x, y, visibleChars: targetChars, lineIndex };
}

export function findHighlightTarget(page, { targetText = '', style = 'highlight', color = 'amber', label = '' } = {}) {
  const needle = String(targetText || '').trim().toLowerCase();
  const safeStyle = ['highlight', 'underline', 'circle', 'arrow'].includes(style) ? style : 'highlight';
  const safeColor = BOARD_COLORS[color] ? color : 'amber';
  const blocks = Array.isArray(page?.blocks) ? page.blocks : [];

  let matchedBlock = null;
  let matchedLineIdx = 0;
  let matchStartCol = 0;
  let matchLen = needle.length;

  if (needle && blocks.length) {
    for (let bi = blocks.length - 1; bi >= 0; bi--) {
      const b = blocks[bi];
      for (let li = 0; li < (b.lines || []).length; li++) {
        const pos = b.lines[li].toLowerCase().indexOf(needle);
        if (pos !== -1) {
          matchedBlock = b;
          matchedLineIdx = li;
          matchStartCol = pos;
          break;
        }
      }
      if (matchedBlock) break;
    }
  }
  if (!matchedBlock && blocks.length) {
    matchedBlock = blocks[blocks.length - 1];
    matchedLineIdx = 0;
    matchStartCol = 0;
    matchLen = Math.min(28, (matchedBlock.lines?.[0] || '').length || 14);
  }

  if (!matchedBlock) {
    return {
      id: 'hl_' + Date.now().toString(36),
      targetText: String(targetText || ''),
      style: safeStyle,
      color: safeColor,
      label: String(label || '').slice(0, 42),
      x: 56,
      y: 72,
      width: 220,
      height: 28,
      progress: 0
    };
  }

  const charPx = matchedBlock.fontSize * 0.56;
  const x = matchedBlock.x + matchStartCol * charPx - 4;
  const y = matchedBlock.y + matchedLineIdx * matchedBlock.lineHeight - 2;
  const width = Math.max(64, Math.min(matchedBlock.width, matchLen * charPx + 12));
  const height = matchedBlock.fontSize + 10;

  return {
    id: 'hl_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
    targetText: String(targetText || ''),
    style: safeStyle,
    color: safeColor,
    label: String(label || '').slice(0, 42),
    x,
    y,
    width,
    height,
    progress: 0
  };
}
