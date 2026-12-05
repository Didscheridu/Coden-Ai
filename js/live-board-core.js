// js/live-board-core.js – Reine Logik für die geteilte Live-Lernen-Seite auf reinem weißem Papier.
// Berechnet Layout, Zeilenumbrüche, Schreib-Animationen für Codens Stift, sauberes Markieren
// (sowohl eigener Text als auch Handschrift des Nutzers – OHNE Kasten) und Ausradieren eigener Einträge.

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
    highlights: [],  // { id, targetText, target, style, color, x, y, width, height, progress }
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

// Berechnet die Bounding-Box der neuesten zusammenhängenden Nutzer-Striche (z. B. handschriftliche Formel/Skizze)
export function computeUserStrokeBounds(page, lastN = 6) {
  const strokes = (Array.isArray(page?.strokes) ? page.strokes : []).filter(s => s && s.tool !== 'eraser' && Array.isArray(s.points) && s.points.length >= 2);
  if (!strokes.length) return null;
  const slice = strokes.slice(-Math.max(1, lastN));
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const st of slice) {
    for (const pt of st.points) {
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
    }
  }
  if (!Number.isFinite(minX)) return null;
  return {
    x: Math.max(12, minX - 10),
    y: Math.max(12, minY - 8),
    width: Math.max(54, maxX - minX + 20),
    height: Math.max(28, maxY - minY + 16)
  };
}

// Findet eigene Coden-Einträge zum Ausradieren (lässt Nutzer-Handschrift komplett unberührt)
export function findCodenBlocksToErase(page, targetText = 'last') {
  const blocks = (Array.isArray(page?.blocks) ? page.blocks : []).filter(b => b && b.by !== 'user');
  if (!blocks.length) return [];
  const needle = String(targetText || 'last').trim().toLowerCase();
  if (needle === 'all' || needle === 'all_coden' || needle === 'alles') {
    return blocks.slice();
  }
  if (needle === 'last' || needle === 'letzte' || needle === 'letztes' || !needle) {
    return [blocks[blocks.length - 1]];
  }
  const matched = blocks.filter(b =>
    String(b.text || '').toLowerCase().includes(needle) ||
    (b.lines || []).some(l => l.toLowerCase().includes(needle))
  );
  return matched.length ? [matched[matched.length - 1]] : [blocks[blocks.length - 1]];
}

export function findHighlightTarget(page, {
  targetText = '',
  target = 'text',
  style = 'highlight',
  color = 'amber',
  xPercent = null,
  yPercent = null,
  widthPercent = null,
  heightPercent = null,
  canvasWidth = 860,
  canvasHeight = 640
} = {}) {
  const needle = String(targetText || '').trim().toLowerCase();
  const safeStyle = ['highlight', 'underline', 'circle', 'arrow'].includes(style) ? style : 'highlight';
  const safeColor = BOARD_COLORS[color] ? color : 'amber';
  const blocks = Array.isArray(page?.blocks) ? page.blocks : [];

  // 1) Explizite Koordinaten (z. B. nachdem Coden die Seite gelesen hat und Nutzer-Handschrift markiert)
  if (
    xPercent !== null && xPercent !== undefined && xPercent !== '' &&
    yPercent !== null && yPercent !== undefined && yPercent !== '' &&
    Number.isFinite(Number(xPercent)) && Number.isFinite(Number(yPercent))
  ) {
    const xp = Math.max(2, Math.min(92, Number(xPercent)));
    const yp = Math.max(2, Math.min(92, Number(yPercent)));
    const wp = Math.max(6, Math.min(70, Number(widthPercent) || 24));
    const hp = Math.max(4, Math.min(35, Number(heightPercent) || 8));
    return {
      id: 'hl_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      targetText: String(targetText || ''),
      target: 'user',
      style: safeStyle,
      color: safeColor,
      x: Math.round((xp / 100) * canvasWidth),
      y: Math.round((yp / 100) * canvasHeight),
      width: Math.round((wp / 100) * canvasWidth),
      height: Math.round((hp / 100) * canvasHeight),
      progress: 0
    };
  }

  // 2) Nutzer-Handschrift / Zeichnung direkt markieren
  if (target === 'user') {
    const userBox = computeUserStrokeBounds(page);
    if (userBox) {
      return {
        id: 'hl_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
        targetText: String(targetText || ''),
        target: 'user',
        style: safeStyle,
        color: safeColor,
        ...userBox,
        progress: 0
      };
    }
  }

  // 3) Text-Treffer in Codens Blöcken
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

  // Falls kein Coden-Text passt, aber Nutzer selbst gezeichnet hat -> Nutzer-Striche markieren!
  if (!matchedBlock) {
    const userBox = computeUserStrokeBounds(page);
    if (userBox) {
      return {
        id: 'hl_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
        targetText: String(targetText || ''),
        target: 'user',
        style: safeStyle,
        color: safeColor,
        ...userBox,
        progress: 0
      };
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
      target: 'text',
      style: safeStyle,
      color: safeColor,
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
    target: 'text',
    style: safeStyle,
    color: safeColor,
    x,
    y,
    width,
    height,
    progress: 0
  };
}

// Sicherheitsnetz für Live-Lernen: Erkennt, wenn Coden laut ankündigt etwas aufzuschreiben
// (z. B. "Jetzt schreibe ich dir auf: ..." oder "Ich notiere als Merksatz: ..."), falls das
// Modell dabei keinen tafel_schreiben-Tool-Aufruf ausgelöst hat, und extrahiert einen klaren Eintrag.
const WRITE_INTENT_RE = /\b(schreib(?:e|en)?(?:\s+(?:ich|wir))?|notier(?:e|en)?|halt(?:e|en)?\s+.*fest|trag(?:e|en)?\s+.*ein|aufs\s+blatt|auf\s+die\s+tafel|aufschreib(?:e|en)?|merksatz|formel\s*:|schritt\s+\d+\s*:)/i;
const LEAD_IN_STRIP_RE = /^(?:(?:alles\s+klar|genau|super|perfekt|okay|ok|gut|prima|wunderbar|also|so|dann|jetzt|nun|hier)[\s,!.:–-]*)+/i;
const ANNOUNCE_PREFIX_RE = /^[^:.!?]{0,90}\b(?:schreib(?:e|en)?|notier(?:e|en)?|halt(?:e|en)?|trag(?:e|en)?|aufschreib(?:e|en)?|blatt|tafel)\b[^:.!?]{0,45}[:–-]\s*/i;
const INLINE_ANNOUNCE_RE = /^(?:ich\s+|wir\s+)?(?:schreib(?:e|en)?|notier(?:e|en)?|halte|tragen|trage)\s+(?:dir\s+|uns\s+|jetzt\s+|mal\s+|eben\s+|gleich\s+|das\s+|hier\s+|kurz\s+)*(?:(?:auf(?:\s+das\s+blatt|\s+die\s+tafel)?|aufs\s+blatt|fest|ein|hin)\s*)?(?:[:,–-]\s*)?/i;

export function extractAutoBoardNote(spokenText, existingBlocks = []) {
  const raw = String(spokenText || '').replace(/\s+/g, ' ').trim();
  if (raw.length < 12) return null;
  if (!WRITE_INTENT_RE.test(raw)) return null;

  // 1) Bevorzuge den Inhalt nach einem Doppelpunkt / Gedankenstrich nach der Schreib-Ankündigung
  let candidate = '';
  const sentences = raw.split(/(?<=[.!?])\s+/).map(s => s.trim()).filter(Boolean);
  const triggerIdx = sentences.findIndex(s => WRITE_INTENT_RE.test(s));
  const focus = triggerIdx >= 0 ? sentences.slice(triggerIdx).join(' ') : raw;

  const afterColon = focus.replace(ANNOUNCE_PREFIX_RE, '').trim();
  if (afterColon && afterColon !== focus && afterColon.length >= 6) {
    candidate = afterColon;
  } else {
    // 2) Falls nach der Ankündigung ein eigener Folgesatz kommt, nimm diesen
    if (triggerIdx >= 0 && sentences[triggerIdx + 1] && sentences[triggerIdx + 1].length >= 8) {
      candidate = sentences[triggerIdx + 1];
    } else {
      candidate = focus.replace(LEAD_IN_STRIP_RE, '').replace(INLINE_ANNOUNCE_RE, '').trim();
    }
  }

  // Rückfragen am Ende entfernen (z. B. "Was meinst du dazu?" / "Verstehst du das?")
  candidate = candidate
    .replace(/\s+(?:was\s+(?:denkst|meinst|glaubst)\s+du|verstehst\s+du|alles\s+klar|hast\s+du\s+fragen|wollen\s+wir)[^.!?]*\??\s*$/i, '')
    .replace(/^["„»'–\-:\s]+|["“«'\s]+$/g, '')
    .trim();

  // Reine Meta-Floskel ohne echten Lerninhalt ignorieren
  const looksFormula = /[=²³√∫∑]|(?:\b[a-z]\s*[+\-*/=]\s*[a-z0-9])/i.test(candidate);
  if (candidate.length < (looksFormula ? 4 : 6)) return null;
  if (/^(?:was|etwas|das|es|mal|kurz|hier|jetzt|gleich|aufs\s+blatt|auf\s+die\s+tafel)[.!?]*$/i.test(candidate)) {
    return null;
  }

  // Max. 160 Zeichen sauber kürzen
  if (candidate.length > 160) {
    const cut = candidate.slice(0, 157);
    const lastSpace = cut.lastIndexOf(' ');
    candidate = (lastSpace > 90 ? cut.slice(0, lastSpace) : cut).trim() + ' …';
  }

  // Duplikate vermeiden (Mathe-Symbole erhalten!)
  const norm = candidate.toLowerCase().replace(/[^a-z0-9äöüß=+\-*/²³√]+/g, '');
  if (!norm || norm.length < 3) return null;
  for (const blk of existingBlocks || []) {
    const prevNorm = String(blk?.text || '').toLowerCase().replace(/[^a-z0-9äöüß=+\-*/²³√]+/g, '');
    if (prevNorm && (prevNorm === norm || prevNorm.includes(norm) || norm.includes(prevNorm))) {
      return null;
    }
  }

  let kind = 'step';
  let color = 'blue';
  if (looksFormula) {
    kind = 'formula';
    color = 'emerald';
  } else if (/\b(merksatz|wichtig|merke|regel|achtung)\b/i.test(raw)) {
    kind = 'note';
    color = 'amber';
  } else if (/\b(überschrift|titel|thema)\b/i.test(raw) && candidate.length <= 56) {
    kind = 'heading';
    color = 'blue';
  }

  return { text: candidate, kind, color };
}

