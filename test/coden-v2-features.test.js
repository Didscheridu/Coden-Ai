const test = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');

const loadEsm = (rel) => import(pathToFileURL(path.resolve(__dirname, '..', rel)).href);

test('greeting-core produces personalized Second Brain greetings instead of static Guten Morgen', async () => {
  const { buildSecondBrainGreeting } = await loadEsm('js/greeting-core.js');
  const g1 = buildSecondBrainGreeting({
    name: 'Kayden',
    now: new Date('2026-12-05T08:30:00'),
    studyTasks: [{ title: 'Mathe Klausur Integrale', subject: 'Mathe', done: false }],
    seed: 0
  });
  assert.match(g1.headline, /Kayden/);
  assert.match(g1.headline, /Mathe Klausur Integrale/);
  assert.doesNotMatch(g1.headline, /^Guten Morgen/i);

  const g2 = buildSecondBrainGreeting({
    name: 'Entwickler',
    now: new Date('2026-12-05T20:15:00'),
    seed: 1
  });
  assert.doesNotMatch(g2.headline, /Entwickler/);
  assert.ok(g2.subtitle.length > 15);
});

test('live-board-core plans non-overlapping handwriting blocks and resolves highlight targets', async () => {
  const {
    createBoardPage,
    planHandwritingBlock,
    interpolatePenPosition,
    findHighlightTarget
  } = await loadEsm('js/live-board-core.js');

  const page = createBoardPage('Physik: Newton', 'grid');
  const b1 = planHandwritingBlock(page, { text: '2. Newtonsches Gesetz', kind: 'heading', color: 'blue' });
  page.blocks.push(b1);
  const b2 = planHandwritingBlock(page, { text: 'F = m · a (Kraft ist Masse mal Beschleunigung)', kind: 'formula', color: 'emerald' });
  page.blocks.push(b2);

  assert.ok(b2.y > b1.y + b1.height, 'Second block must sit cleanly below first block');

  const startPos = interpolatePenPosition(b2, 0);
  const endPos = interpolatePenPosition(b2, 1);
  assert.ok(endPos.visibleChars === b2.totalChars);
  assert.ok(endPos.x >= startPos.x || endPos.lineIndex > startPos.lineIndex);

  const hl = findHighlightTarget(page, { targetText: 'F = m', style: 'highlight', color: 'amber', label: 'Merken!' });
  assert.equal(hl.y, b2.y - 2);
  assert.equal(hl.label, 'Merken!');
});

test('podcast-core computes timeline, chapters, and parses custom scripts', async () => {
  const { computePodcastTimeline, formatTimeMMSS, parseCustomScript } = await loadEsm('js/podcast-core.js');
  const parsed = parseCustomScript('# Einführung\nMira: Willkommen zu unserem Lern-Podcast über Photosynthese.\nJonas: Heute erklären wir Lichtreaktion und Calvin-Zyklus super einfach.\n# Fazit\nMira: Damit sitzt das Thema für die Klausur.', 'Photosynthese');
  assert.equal(parsed.segments.length, 3);
  assert.equal(parsed.segments[0].speaker, 'Mira');
  assert.equal(parsed.segments[1].voice, 'onyx');

  const tl = computePodcastTimeline(parsed, 1.0);
  assert.ok(tl.totalSeconds >= 4);
  assert.equal(tl.chapters.length, 2);
  assert.equal(formatTimeMMSS(125), '2:05');
});

test('virtual-cursor-core generates smooth curved Bezier paths and German action labels', async () => {
  const { computeCubicBezierPath, describeCursorAction } = await loadEsm('js/virtual-cursor-core.js');
  const pts = computeCubicBezierPath({ x: 20, y: 30 }, { x: 420, y: 260 }, 24);
  assert.equal(pts.length, 25);
  assert.deepEqual({ x: pts[0].x, y: pts[0].y }, { x: 20, y: 30 });
  assert.deepEqual({ x: pts[24].x, y: pts[24].y }, { x: 420, y: 260 });
  assert.match(describeCursorAction('doublecheck'), /Doppel-Check/);
  assert.match(describeCursorAction('write', 'index.html'), /index\.html/);
});

test('server/audio.js and server/gemini-live.js export exact user-requested models and tools', () => {
  const audio = require('../server/audio');
  const live = require('../server/gemini-live');
  assert.equal(audio.OPENROUTER_TTS_MODEL, 'fish-audio/s3-pro:free');
  assert.equal(audio.OPENROUTER_STT_MODEL, 'fish-audio/transcribe-2-pro:free');
  assert.equal(live.LIVE_MODEL, 'gemini-4-live');

  const wbTools = live.buildToolDeclarations('whiteboard').map(t => t.name);
  assert.ok(wbTools.includes('tafel_schreiben'));
  assert.ok(wbTools.includes('tafel_markieren'));
  assert.ok(wbTools.includes('seite_lesen'));

  const pod = audio.normalizePodcastPayload({
    title: 'Quantenphysik kompakt',
    segments: [{ speaker: 'Mira', text: 'Hallo Welt!', chapter: 'Start' }]
  });
  assert.equal(pod.ttsModel, 'fish-audio/s3-pro:free');
  assert.equal(pod.segments.length, 1);
});

test('regression: OpenRouter audio strictly uses /audio/transcriptions and /audio/speech (never chat/completions)', () => {
  const fs = require('node:fs');
  const src = fs.readFileSync(path.resolve(__dirname, '../server/audio.js'), 'utf8');
  assert.match(src, /\/audio\/transcriptions/);
  assert.match(src, /\/audio\/speech/);
  assert.doesNotMatch(src, /chat\/completions/, 'fish-audio audio models must never call chat/completions');
});

test('regression: create-workspace.css never collides with think-panel .cw-stage', () => {
  const fs = require('node:fs');
  const css = fs.readFileSync(path.resolve(__dirname, '../css/create-workspace.css'), 'utf8');
  assert.doesNotMatch(css, /\.cw-stage\b/, 'create-workspace.css must use .erw-* prefix so chat think-panel stays compact');
  assert.match(css, /\.erw-stage\b/);
});

test('regression: live-board-core enforces crisp white-paper ink and white paper styles only', async () => {
  const { BOARD_COLORS, PAPER_TYPES, createBoardPage } = await loadEsm('js/live-board-core.js');
  assert.equal(BOARD_COLORS.ink, '#18181b');
  assert.deepEqual(PAPER_TYPES, ['grid', 'lined', 'blank']);
  const pg = createBoardPage('Test', 'board');
  assert.equal(pg.paper, 'grid', 'Legacy dark blackboard paper must fall back to white grid paper');
});

