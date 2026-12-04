// test/computer.test.js – Unit- & API-Tests für Codens Computer & autonomen Agent-Loop.
const path = require('path');
const http = require('http');
const root = path.join(__dirname, '..');

const Core = require(path.join(root, 'shared/computer-core'));
const Comp = require(path.join(root, 'server/computer'));

(async () => {
  const results = [];
  const chk = (name, got, want) => results.push([name, got, want]);

  // 1. Pfad-Normalisierung & Traversal-Schutz
  chk('Path: einfache Datei', Core.normalizePath('app.js').path, 'app.js');
  chk('Path: Unterordner + ./', Core.normalizePath('./src/utils/math.js').path, 'src/utils/math.js');
  chk('Path: Traversal (../) blockiert', Core.normalizePath('../secret.txt').ok, false);
  chk('Path: Traversal mitten drin blockiert', Core.normalizePath('src/../../etc/passwd').ok, false);
  chk('Path: absoluter Pfad blockiert', Core.normalizePath('/etc/passwd').ok, false);
  chk('Path: Windows-Laufwerk blockiert', Core.normalizePath('C:\\windows\\system32').ok, false);
  chk('Path: Null-Byte blockiert', Core.normalizePath('app.js\0.png').ok, false);

  // 2. Agent-Plan & Computer-Action Parser + Tag-Stripper
  const sampleMsg = `Ich starte jetzt.
<agent_plan>
- [x] Projekt anlegen
- [~] Funktion schreiben
- [ ] Tests ausführen
</agent_plan>
<computer_write path="math.js">
function add(a, b) { return a + b; }
module.exports = { add };
</computer_write>
<computer_run lang="test" file="math.test.js"/>
<computer_preview path="index.html"/>`;

  const plan = Core.parseAgentPlan(sampleMsg);
  chk('Plan: 3 Schritte erkannt', plan.length, 3);
  chk('Plan: Status done/active/pending', plan.map(p => p.status).join(','), 'done,active,pending');

  const acts = Core.parseComputerActions(sampleMsg);
  chk('Actions: 3 Aktionen in Reihenfolge', acts.map(a => a.type).join(','), 'write,run,preview');
  chk('Actions: write-Pfad & Inhalt', acts[0].path === 'math.js' && acts[0].content.includes('function add'), true);
  chk('Actions: run-Modus & Datei', `${acts[1].lang}:${acts[1].file}`, 'test:math.test.js');
  chk('Actions: preview-Pfad', acts[2].path, 'index.html');

  const stripped = Core.stripComputerTags(sampleMsg);
  chk('Strip: nur sichtbarer Fließtext bleibt', stripped, 'Ich starte jetzt.');
  chk('Strip: halber Streaming-Tag verborgen', Core.stripComputerTags('Hallo <computer_write path="a.js">code...'), 'Hallo');

  // 3. HTML-Vorschau-Bündelung (lokale CSS/JS inline + Fehlererkennung)
  const bundled = Core.bundleHtmlForPreview({
    'index.html': '<!DOCTYPE html><html><head><link rel="stylesheet" href="style.css"></head><body><h1>Hi</h1><script src="app.js"></script><script src="missing.js"></script></body></html>',
    'style.css': 'body { color: red; }',
    'app.js': 'console.log("ok");'
  }, 'index.html', 'tok1');
  chk('Bundle: ok', bundled.ok, true);
  chk('Bundle: CSS inline eingebettet', bundled.html.includes('body { color: red; }'), true);
  chk('Bundle: JS inline eingebettet', bundled.html.includes('console.log("ok");'), true);
  chk('Bundle: fehlende Datei gemeldet', bundled.missingAssets.length === 1 && bundled.missingAssets[0].includes('missing.js'), true);

  // 4. Isolierter Computer: Virtuelles FS, VM-Runner, virtuelles require, Tests & Sandbox-Härtung
  Comp._workspaces.clear();
  const ws = Comp.getWorkspace('u-unit-1');
  chk('FS: write math.js', Comp.writeFile(ws, 'math.js', 'exports.add = (a, b) => a + b;').ok, true);
  chk('FS: write math.test.js', Comp.writeFile(ws, 'math.test.js', `
    const { add } = require('./math.js');
    test('addiert positiv', () => { assert.strictEqual(add(2, 3), 5); });
    test('addiert negativ', () => { assert.strictEqual(add(-1, 1), 0); });
  `).ok, true);
  const testRun = Comp.runJs(ws, { file: 'math.test.js', mode: 'test' });
  chk('VM Test-Runner: alle Tests bestanden', testRun.ok && testRun.tests.passed === 2 && testRun.tests.failed === 0, true);

  // Fehlerhafter Test wird exakt gemeldet (Grundlage für autonomes Self-Debugging)
  Comp.writeFile(ws, 'fail.test.js', 'test("soll fehlschlagen", () => { assert.strictEqual(2 + 2, 5); });');
  const failRun = Comp.runJs(ws, { file: 'fail.test.js', mode: 'test' });
  chk('VM Test-Runner: Fehlschlag sauber erkannt', failRun.ok === false && failRun.tests.failed === 1, true);

  // Feedback-Builder erzeugt korrektur-Prompt bei Fehler
  const fb = Core.buildComputerFeedback([{ type: 'run', ...failRun }], Comp.getSnapshot(ws, { includeContent: false }));
  chk('Feedback: enthält Fehler-Hinweis zum Selbst-Fix', fb.includes('FEHLER') && fb.includes('korrigiere'), true);

  // Sicherheits-Checks: Host-Escape & Endlosschleife blockiert
  const esc1 = Comp.runJs(ws, { code: 'process.exit(1)', mode: 'js' });
  chk('Sandbox: process blockiert', esc1.ok, false);
  const esc2 = Comp.runJs(ws, { code: '({}).constructor.constructor("return process")()', mode: 'js' });
  chk('Sandbox: constructor-Escape blockiert', esc2.ok, false);
  const esc3 = Comp.runJs(ws, { code: 'require("child_process")', mode: 'js' });
  chk('Sandbox: Host-require blockiert', esc3.ok, false);
  const loopRes = Comp.runJs(ws, { code: 'while(true){}', mode: 'js' });
  chk('Sandbox: Endlosschleife bricht mit Timeout ab', loopRes.ok, false);

  // Virtuelle Shell (ohne child_process)
  chk('Shell: ls listet Dateien', Comp.runShell(ws, 'ls').logs.some(l => l.includes('math.js')), true);
  chk('Shell: calc rechnet exakt', Comp.runShell(ws, 'calc 2^10 + 24').logs[0].includes('1048'), true);
  chk('Shell: grep findet Treffer', Comp.runShell(ws, 'grep add math.js').logs[0].includes('math.js:1'), true);
  chk('Shell: echo > datei schreibt ins virtuelle FS', Comp.runShell(ws, 'echo "Hallo Welt" > note.txt').ok && Comp.readFile(ws, 'note.txt').content === 'Hallo Welt', true);

  // HTML Static Checker erkennt JS-Syntaxfehler in Inline-Scripts
  Comp.writeFile(ws, 'broken.html', '<!DOCTYPE html><html><body><script>function x( {</script></body></html>');
  const htmlChk = Comp.checkHtmlFile(ws, 'broken.html');
  chk('HTML-Check: erkennt defektes Inline-Script', htmlChk.ok === false && htmlChk.staticErrors.some(e => e.includes('JS-Syntaxfehler')), true);

  // 5. End-to-End API-Tests (/api/computer/*) inkl. Auth & Nutzer-Isolation
  const firestore = require(path.join(root, 'server/firestore'));
  firestore.enableMemoryDb();
  firestore.clearMemoryDb();
  require(path.join(root, 'server/rateLimit'))._clearRateLimits();

  const jose = await import('jose');
  const { publicKey, privateKey } = await jose.generateKeyPair('RS256');
  const jwk = { ...(await jose.exportJWK(publicKey)), kid: 'k-comp', alg: 'RS256', use: 'sig' };
  const jwksServer = http.createServer((q, r) => { r.setHeader('Content-Type', 'application/json'); r.end(JSON.stringify({ keys: [jwk] })); });
  await new Promise(r => jwksServer.listen(0, r));
  const PROJECT = 'coden-4561f';
  const signTok = (sub, email) =>
    new jose.SignJWT({ sub, email, email_verified: true })
      .setProtectedHeader({ alg: 'RS256', kid: 'k-comp' })
      .setSubject(sub).setAudience(PROJECT).setIssuer(`https://securetoken.google.com/${PROJECT}`)
      .setIssuedAt().setExpirationTime('1h').sign(privateKey);

  Object.assign(process.env, {
    CODEN_TEST_DB: 'memory',
    FIREBASE_PROJECT_ID: PROJECT,
    FIREBASE_JWKS_URL: `http://127.0.0.1:${jwksServer.address().port}/jwks`
  });

  const app = require(path.join(root, 'api/index.js'));
  const srv = await new Promise(r => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${srv.address().port}/api`;
  const call = async (p, body, tok, method) => {
    const res = await fetch(base + p, {
      method: method || (body ? 'POST' : 'GET'),
      headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
    return { s: res.status, j: await res.json().catch(() => ({})) };
  };

  try {
    const tokA = await signTok('uid-comp-a', 'a@test.de');
    const tokB = await signTok('uid-comp-b', 'b@test.de');

    chk('API: ohne Login -> 401', (await call('/computer/state')).s, 401);

    const wA = await call('/computer/file', { path: 'hello.js', content: 'console.log("hi A");' }, tokA);
    chk('API: User A schreibt Datei', wA.s === 200 && wA.j.ok === true, true);

    const bState = await call('/computer/state', null, tokB);
    chk('API: User B sieht keine Dateien von User A (Isolation)', bState.s === 200 && bState.j.fileCount === 0, true);

    const badPath = await call('/computer/file', { path: '../evil.js', content: 'x' }, tokA);
    chk('API: Traversal-Pfad -> 400', badPath.s, 400);

    const batchRes = await call('/computer/batch', {
      actions: [
        { type: 'write', path: 'sum.js', content: 'exports.sum = (a,b) => a + b;' },
        { type: 'write', path: 'sum.test.js', content: 'const { sum } = require("./sum.js"); test("sum", () => assert.strictEqual(sum(7, 8), 15));' },
        { type: 'run', lang: 'test', file: 'sum.test.js' }
      ]
    }, tokA);
    chk('API: Batch schreibt & testet erfolgreich', batchRes.s === 200 && batchRes.j.results[2].ok === true && batchRes.j.results[2].tests.passed === 1, true);

    const rst = await call('/computer/reset', {}, tokA);
    chk('API: Reset leert Workspace', rst.s === 200 && rst.j.snapshot.fileCount === 0, true);
  } finally {
    srv.close();
    jwksServer.close();
  }

  const bad = results.filter(([, g, w]) => g !== w);
  for (const [n, g, w] of results) {
    console.log(g === w ? '  ✓' : '  ✗', n, g === w ? '' : `(got ${JSON.stringify(g)}, want ${JSON.stringify(w)})`);
  }
  console.log(`\n${results.length - bad.length}/${results.length} Computer- & Agent-Tests bestanden.`);
  process.exit(bad.length ? 1 : 0);
})();
