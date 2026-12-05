const test = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const fs = require('node:fs');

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

test('live-board-core plans non-overlapping blocks, box-free highlights (incl. user strokes), and Coden self-erasing', async () => {
  const {
    createBoardPage,
    planHandwritingBlock,
    interpolatePenPosition,
    findHighlightTarget,
    computeUserStrokeBounds,
    findCodenBlocksToErase
  } = await loadEsm('js/live-board-core.js');

  const page = createBoardPage('Physik: Newton', 'grid');
  const b1 = planHandwritingBlock(page, { text: '2. Newtonsches Gesetz', kind: 'heading', color: 'blue', by: 'coden' });
  page.blocks.push(b1);
  const b2 = planHandwritingBlock(page, { text: 'F = m · a (Kraft ist Masse mal Beschleunigung)', kind: 'formula', color: 'emerald', by: 'coden' });
  page.blocks.push(b2);

  assert.ok(b2.y > b1.y + b1.height, 'Second block must sit cleanly below first block');

  const startPos = interpolatePenPosition(b2, 0);
  const endPos = interpolatePenPosition(b2, 1);
  assert.equal(endPos.visibleChars, b2.totalChars);
  assert.ok(endPos.x >= startPos.x || endPos.lineIndex > startPos.lineIndex);

  // Box-free highlight on Coden text
  const hl = findHighlightTarget(page, { targetText: 'F = m', style: 'highlight', color: 'amber' });
  assert.equal(hl.y, b2.y - 2);
  assert.equal(hl.label, undefined, 'Highlights must never include a dark label box');

  // User draws handwriting on white paper -> Coden can highlight user strokes
  page.strokes.push({
    tool: 'pen',
    color: '#18181b',
    points: [{ x: 180, y: 310 }, { x: 240, y: 325 }, { x: 310, y: 318 }]
  });
  const bounds = computeUserStrokeBounds(page);
  assert.ok(bounds && bounds.x <= 180 && bounds.width >= 130);

  const userHl = findHighlightTarget(page, { target: 'user', style: 'circle', color: 'blue' });
  assert.equal(userHl.target, 'user');
  assert.equal(userHl.x, bounds.x);
  assert.equal(userHl.label, undefined);

  // Coden erases only its own entries, leaving user strokes untouched
  const toErase = findCodenBlocksToErase(page, 'F = m');
  assert.equal(toErase.length, 1);
  assert.equal(toErase[0].id, b2.id);
  const allOwn = findCodenBlocksToErase(page, 'all');
  assert.equal(allOwn.length, 2);
  assert.equal(page.strokes.length, 1, 'User strokes must never be erased by findCodenBlocksToErase');
});

test('canvas-choreographer parses Coden Ultra outputs, interpolates cursor arcs, and builds clean website packs', async () => {
  const {
    extractDomBuildPlan,
    buildProgressiveIframeDoc,
    buildMultiPageWebsitePack,
    parseStudioCodeOutput,
    interpolateCursorArc,
    describeCursorAction
  } = await loadEsm('js/canvas-choreographer.js');

  const html = '<!DOCTYPE html><html><body><header>Fokus</header><h1>Dein Lern-Timer</h1><p>Bleib im Rhythmus</p><button>Starten</button></body></html>';
  const plan = extractDomBuildPlan(html);
  assert.ok(plan.length >= 4);
  assert.equal(plan[0].kind, 'nav');
  assert.equal(plan[1].kind, 'heading');
  assert.equal(plan[1].isTyping, true);
  assert.match(plan[1].action, /tippt/);
  assert.equal(plan[3].kind, 'button');
  assert.match(describeCursorAction('verify'), /prüft doppelt/);

  const parsedJson = parseStudioCodeOutput(
    '```json\n{"title":"Lern-Timer","index.html":"<!DOCTYPE html><html><body><h1>25:00</h1></body></html>","style.css":"body{margin:0}","app.js":"console.log(1)","pages":[{"id":"stats","title":"Statistik","html":"<!DOCTYPE html><html><body><h1>Statistik</h1></body></html>"}]}\n```'
  );
  assert.equal(parsedJson.title, 'Lern-Timer');
  assert.match(parsedJson.html, /25:00/);
  assert.equal(parsedJson.extraPages.length, 1);
  assert.equal(parsedJson.extraPages[0].title, 'Statistik');

  const parsedFence = parseStudioCodeOutput(
    'Hier ist dein Code:\n```html\n<!DOCTYPE html><html><body><main><h1>Hallo</h1></main></body></html>\n```\n```css\nbody{background:#fff}\n```'
  );
  assert.match(parsedFence.html, /Hallo/);
  assert.match(parsedFence.css, /#fff/);

  const p0 = interpolateCursorArc({ x: 10, y: 20 }, { x: 310, y: 220 }, 0);
  const pMid = interpolateCursorArc({ x: 10, y: 20 }, { x: 310, y: 220 }, 0.5);
  const p1 = interpolateCursorArc({ x: 10, y: 20 }, { x: 310, y: 220 }, 1);
  assert.deepEqual(p0, { x: 10, y: 20 });
  assert.deepEqual(p1, { x: 310, y: 220 });
  assert.ok(pMid.y < 120, 'Midpoint should curve slightly upward for natural cursor arc');

  const doc = buildProgressiveIframeDoc(html, 'body{color:#111}', 'console.log(1)', { pageId: 'home', progressive: true });
  assert.match(doc, /data-coden-choreo/);
  assert.match(doc, /coden:layout/);
  assert.match(doc, /coden:reveal/);

  // Without extraPages, buildMultiPageWebsitePack produces only the real generated primary page (no hardcoded Quorum subpages)
  const singlePack = buildMultiPageWebsitePack('Interaktiver Lern-Timer', html, 'body{}', '');
  assert.equal(singlePack.pages.length, 1);
  assert.equal(singlePack.pages[0].title, 'Startseite');

  // With extraPages from Coden Ultra, subpages are included cleanly
  const multiPack = buildMultiPageWebsitePack('Interaktiver Lern-Timer', html, 'body{}', '', {
    brandTitle: 'Lern-Timer',
    extraPages: parsedJson.extraPages
  });
  assert.equal(multiPack.pages.length, 2);
  assert.equal(multiPack.pages[1].title, 'Statistik');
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

test('server/audio.js and server/gemini-live.js export free STT/TTS models and full whiteboard tools incl. tafel_radieren', () => {
  const audio = require('../server/audio');
  const live = require('../server/gemini-live');
  assert.equal(audio.OPENROUTER_TTS_MODEL, 'fish-audio/s3-pro:free');
  assert.equal(audio.OPENROUTER_STT_MODEL, 'fish-audio/transcribe-2-pro:free');
  assert.equal(audio.GROQ_FREE_STT_MODEL, 'whisper-large-v3-turbo');
  assert.equal(live.LIVE_MODEL, 'gemini-4-live');

  const wbTools = live.buildToolDeclarations('whiteboard');
  const wbNames = wbTools.map(t => t.name);
  assert.ok(wbNames.includes('tafel_schreiben'));
  assert.ok(wbNames.includes('tafel_markieren'));
  assert.ok(wbNames.includes('tafel_radieren'));
  assert.ok(wbNames.includes('seite_lesen'));

  const markTool = wbTools.find(t => t.name === 'tafel_markieren');
  assert.equal(markTool.parameters.properties.label, undefined, 'tafel_markieren must not define a label box property');

  const pod = audio.normalizePodcastPayload({
    title: 'Quantenphysik kompakt',
    segments: [{ speaker: 'Mira', text: 'Hallo Welt!', chapter: 'Start' }]
  });
  assert.equal(pod.ttsModel, 'fish-audio/s3-pro:free');
  assert.equal(pod.segments.length, 1);
});

test('regression: OpenRouter audio strictly uses /audio/transcriptions and /audio/speech (never chat/completions)', () => {
  const src = fs.readFileSync(path.resolve(__dirname, '../server/audio.js'), 'utf8');
  assert.match(src, /\/audio\/transcriptions/);
  assert.match(src, /\/audio\/speech/);
  assert.doesNotMatch(src, /chat\/completions/, 'fish-audio audio models must never call chat/completions');
});

test('regression: create-workspace.css uses isolated .erw-* classes without colliding with .cw-stage', () => {
  const css = fs.readFileSync(path.resolve(__dirname, '../css/create-workspace.css'), 'utf8');
  assert.doesNotMatch(css, /\.cw-stage\b/, 'create-workspace.css must use .erw-* prefix so chat think-panel stays compact');
  assert.match(css, /\.erw-studio\b/);
  assert.match(css, /\.erw-canvas-pane\b/);
  assert.match(css, /\.erw-coden-cursor\b/);
  assert.match(css, /\.erw-empty-canvas\b/);
  assert.match(css, /\.erw-wf-handle\b/);
});

test('regression: Erstellen starts empty without Quorum/stub and routes creations through real Coden Ultra App-Agent', () => {
  const ws = fs.readFileSync(path.resolve(__dirname, '../js/create-workspace.js'), 'utf8');
  assert.doesNotMatch(ws, /\bQuorum\b/i, 'Quorum demo website must be completely removed from create-workspace.js');
  assert.doesNotMatch(ws, /Deine Umfragen/i, 'Old Quorum poll preview copy must be removed');
  assert.doesNotMatch(ws, /Dein individueller Entwurf/i, 'Old low-quality stub fallback must be completely removed');
  assert.doesNotMatch(ws, /Startpunkt/i, 'Old two-card stub must be completely removed');
  assert.match(ws, /\/apps\/\$\{appId\}\/agent|\/apps/, 'create-workspace.js must call real Coden App-Agent endpoints');
  assert.match(ws, /tier:\s*['"]ultra['"]/, 'create-workspace.js must run App-Agent on Coden Ultra');
  assert.match(ws, /CodenBundle/, 'create-workspace.js must bundle outputs via CodenBundle');
  assert.match(ws, /erw-empty-canvas/, 'create-workspace.js must render an empty canvas invitation by default');

  const apiIdx = fs.readFileSync(path.resolve(__dirname, '../api/index.js'), 'utf8');
  assert.match(apiIdx, /api\.post\(['"]\/studio\/generate['"]/, 'api/index.js must expose POST /studio/generate');
  assert.match(apiIdx, /generate\(['"]ultra['"]/, '/studio/generate must execute on Coden Ultra');

  const appsSrv = fs.readFileSync(path.resolve(__dirname, '../server/apps.js'), 'utf8');
  assert.match(appsSrv, /tier\s*!==\s*['"]ultra['"]/, 'server/apps.js must unlock Coden Ultra for app creation');
  assert.match(appsSrv, /:\s*['"]ultra['"]\)/, 'server/apps.js must default to Coden Ultra');
});

test('canvas-choreographer extracts German brand names cleanly, injects tall docHeight telemetry, and packs real Coden App files', async () => {
  const {
    slugifyBrandName,
    extractHtmlTitle,
    injectCanvasChoreo,
    buildAppPackFromFiles
  } = await loadEsm('js/canvas-choreographer.js');

  assert.equal(
    slugifyBrandName('baue eine webseite über kein kleines kaffe namens sonenblume').title,
    'Sonenblume',
    'Must extract explicit German "namens X" brand name instead of filler words like "Kein"'
  );
  assert.equal(slugifyBrandName('Erstelle eine Webseite namens Nordlicht Studio').title, 'Nordlicht Studio');
  assert.equal(extractHtmlTitle('<html><head><title>Café Sonnenblume – Rösterei</title></head><body></body></html>'), 'Café Sonnenblume – Rösterei');

  const bundled = '<!DOCTYPE html><html><head><title>Café Sonnenblume</title></head><body><header>Menü</header><main><h1>Willkommen</h1></main></body></html>';
  const injected = injectCanvasChoreo(bundled, { pageId: 'home', progressive: true });
  assert.match(injected, /coden:height/);
  assert.match(injected, /coden:layout/);
  assert.match(injected, /data-coden-choreo/);

  const pack = buildAppPackFromFiles(
    { id: 'app_1', title: 'Café Sonnenblume' },
    {
      'index.html': bundled,
      'menu.html': '<!DOCTYPE html><html><head><title>Speisekarte</title></head><body><h1>Speisekarte</h1></body></html>',
      'style.css': 'body{margin:0}'
    },
    {
      'index.html': bundled,
      'menu.html': '<!DOCTYPE html><html><head><title>Speisekarte</title></head><body><h1>Speisekarte</h1></body></html>'
    },
    'baue eine webseite über kein kleines kaffe namens sonenblume'
  );
  assert.equal(pack.brand.title, 'Café Sonnenblume');
  assert.equal(pack.pages.length, 2);
  assert.equal(pack.pages[0].title, 'Startseite');
  assert.equal(pack.pages[1].title, 'Speisekarte');
});

test('live-board-core extractAutoBoardNote guarantees writing on sheet when Coden announces writing verbally', async () => {
  const { extractAutoBoardNote } = await loadEsm('js/live-board-core.js');

  const n1 = extractAutoBoardNote('Alles klar! Jetzt schreibe ich dir den zweiten Schritt auf: Hauptteil mit sprachlichen Mitteln und Aufbau analysieren. Was denkst du dazu?');
  assert.ok(n1, 'Must extract note when Coden announces writing');
  assert.match(n1.text, /Hauptteil mit sprachlichen Mitteln/);
  assert.doesNotMatch(n1.text, /Was denkst du/i);

  const n2 = extractAutoBoardNote('Ich notiere dir die Formel aufs Blatt: a² + b² = c²');
  assert.ok(n2);
  assert.equal(n2.kind, 'formula');
  assert.equal(n2.color, 'emerald');
  assert.match(n2.text, /a² \+ b² = c²/);

  const n3 = extractAutoBoardNote('Merksatz: Der Schluss rundet die Analyse mit einer eigenen Deutung ab.');
  assert.ok(n3);
  assert.equal(n3.kind, 'note');
  assert.equal(n3.color, 'amber');

  // Plain conversational turn without write announcement must return null
  assert.equal(extractAutoBoardNote('Genau, das hast du super erkannt! Wie geht es dir beim nächsten Abschnitt?'), null);

  // Duplicate already on board must return null
  assert.equal(
    extractAutoBoardNote('Ich notiere dir die Formel aufs Blatt: a² + b² = c²', [{ text: 'a² + b² = c²' }]),
    null
  );
});

test('regression: Live-Lernen is audio-first (no word-by-word transcript boxes) and scales full-viewport edge-to-edge', () => {
  const llJs = fs.readFileSync(path.resolve(__dirname, '../js/live-learn.js'), 'utf8');
  assert.match(llJs, /ll-voice-stage/, 'Live-Lernen must render the audio-first voice orb stage');
  assert.match(llJs, /extractAutoBoardNote/, 'Live-Lernen must use extractAutoBoardNote as write safety net');
  assert.match(llJs, /onTurnComplete/, 'Live-Lernen must hook onTurnComplete for auto-write flush');
  assert.doesNotMatch(llJs, /ll-transcript-list/, 'Live-Lernen must not render spoken transcript chat boxes');
  assert.doesNotMatch(llJs, /class:\s*`ll-msg/, 'Live-Lernen must not render per-utterance ll-msg cards');

  const llCss = fs.readFileSync(path.resolve(__dirname, '../css/live-learn.css'), 'utf8');
  assert.match(llCss, /\.ll-fs-shell\s*\{[\s\S]*position:\s*fixed;[\s\S]*inset:\s*0;[\s\S]*width:\s*100vw;/, '.ll-fs-shell must span 100vw edge-to-edge');
  assert.match(llCss, /\.ll-voice-orb\b/, 'live-learn.css must style the audio-first voice orb');

  const vlCss = fs.readFileSync(path.resolve(__dirname, '../css/viewport-lock.css'), 'utf8');
  assert.match(vlCss, /body\.ll-fullscreen\s+#spotify-mini-player/, 'Fullscreen Live-Lernen must hide floating Spotify mini-player');
});

test('regression: live-board-core enforces crisp white-paper ink and white paper styles only', async () => {
  const { BOARD_COLORS, PAPER_TYPES, createBoardPage } = await loadEsm('js/live-board-core.js');
  assert.equal(BOARD_COLORS.ink, '#18181b');
  assert.deepEqual(PAPER_TYPES, ['grid', 'lined', 'blank']);
  const pg = createBoardPage('Test', 'board');
  assert.equal(pg.paper, 'grid', 'Legacy dark blackboard paper must fall back to white grid paper');
});

