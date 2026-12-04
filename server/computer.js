// server/computer.js – Isolierter, sicherer virtueller Computer pro Nutzer für Codens autonomen Agent-Modus.
// Sicherheit:
// - 100 % virtuelles In-Memory-Dateisystem pro Nutzer-UID (KEIN Host-Dateisystem-Zugriff).
// - KEIN child_process / exec / spawn – alle Shell-Befehle laufen über einen reinen JS-Interpreter.
// - JavaScript & Tests laufen in einem strikt isolierten Node-vm-Kontext mit Timeout, Quotas und ohne Host-Escape.
const vm = require('vm');
const crypto = require('crypto');
const express = require('express');
const { rateLimit } = require('./rateLimit');
const { evalMathExpression } = require('./sandbox');
const Core = require('../shared/computer-core');

const MAX_USERS = 120;
const MAX_FILES_PER_USER = 40;
const MAX_FILE_BYTES = 120_000;
const MAX_TOTAL_BYTES = 800_000;
const MAX_HISTORY = 80;
const MAX_LOGS = 120;
const VM_TIMEOUT_MS = 800;

// LRU-Map: uid -> Workspace
const workspaces = new Map();

function createWorkspace(uid) {
  return {
    uid,
    files: new Map(), // path -> { content: string, updatedAt: number }
    history: [],      // { id, ts, kind, title, ok, summary, logs, error, durationMs }
    lastPreview: null,
    updatedAt: Date.now()
  };
}

function getWorkspace(uid) {
  const key = String(uid || '').trim();
  if (!key) throw Object.assign(new Error('Nutzer-ID fehlt.'), { status: 401 });
  let ws = workspaces.get(key);
  if (ws) {
    // LRU-Reihenfolge auffrischen
    workspaces.delete(key);
    workspaces.set(key, ws);
    ws.updatedAt = Date.now();
    return ws;
  }
  while (workspaces.size >= MAX_USERS) {
    const oldestKey = workspaces.keys().next().value;
    if (oldestKey !== undefined) workspaces.delete(oldestKey);
    else break;
  }
  ws = createWorkspace(key);
  workspaces.set(key, ws);
  return ws;
}

function totalBytes(ws) {
  let n = 0;
  for (const f of ws.files.values()) n += Buffer.byteLength(f.content, 'utf8');
  return n;
}

function pushHistory(ws, entry) {
  ws.history.push({
    id: crypto.randomUUID ? crypto.randomUUID().slice(0, 8) : String(Date.now()),
    ts: Date.now(),
    ...entry
  });
  if (ws.history.length > MAX_HISTORY) {
    ws.history.splice(0, ws.history.length - MAX_HISTORY);
  }
}

function listFiles(ws, prefix = '') {
  const pNorm = prefix ? Core.normalizePath(prefix) : { ok: true, path: '' };
  const pfx = pNorm.ok && pNorm.path ? pNorm.path + '/' : '';
  const list = [];
  for (const [path, meta] of ws.files.entries()) {
    if (pfx && path !== pNorm.path && !path.startsWith(pfx)) continue;
    list.push({
      path,
      bytes: Buffer.byteLength(meta.content, 'utf8'),
      lines: meta.content ? meta.content.split(/\r?\n/).length : 0,
      updatedAt: meta.updatedAt
    });
  }
  list.sort((a, b) => a.path.localeCompare(b.path));
  return list;
}

function getSnapshot(ws, { includeContent = true } = {}) {
  const files = listFiles(ws).map((f) => ({
    ...f,
    ...(includeContent ? { content: ws.files.get(f.path)?.content ?? '' } : {})
  }));
  return {
    files,
    fileCount: files.length,
    totalBytes: totalBytes(ws),
    maxFiles: MAX_FILES_PER_USER,
    maxBytes: MAX_TOTAL_BYTES,
    history: ws.history.slice(-40),
    lastPreview: ws.lastPreview,
    updatedAt: ws.updatedAt
  };
}

function writeFile(ws, rawPath, content, { record = true } = {}) {
  const norm = Core.normalizePath(rawPath);
  if (!norm.ok) return { ok: false, path: String(rawPath || ''), error: norm.error };
  const text = String(content ?? '');
  const bytes = Buffer.byteLength(text, 'utf8');
  if (bytes > MAX_FILE_BYTES) {
    return { ok: false, path: norm.path, error: `Datei zu groß (max. ${Math.round(MAX_FILE_BYTES / 1000)} KB).` };
  }
  const existing = ws.files.get(norm.path);
  if (!existing && ws.files.size >= MAX_FILES_PER_USER) {
    return { ok: false, path: norm.path, error: `Dateilimit erreicht (max. ${MAX_FILES_PER_USER} Dateien).` };
  }
  const nextTotal = totalBytes(ws) - (existing ? Buffer.byteLength(existing.content, 'utf8') : 0) + bytes;
  if (nextTotal > MAX_TOTAL_BYTES) {
    return { ok: false, path: norm.path, error: `Speicherlimit erreicht (max. ${Math.round(MAX_TOTAL_BYTES / 1000)} KB).` };
  }
  const now = Date.now();
  ws.files.set(norm.path, { content: text, updatedAt: now });
  ws.updatedAt = now;
  const lines = text ? text.split(/\r?\n/).length : 0;
  if (record) {
    pushHistory(ws, {
      kind: 'write',
      title: `${existing ? 'Aktualisiert' : 'Erstellt'}: ${norm.path}`,
      ok: true,
      summary: `${lines} Zeilen · ${bytes} B`
    });
  }
  return { ok: true, path: norm.path, bytes, lines, created: !existing };
}

function readFile(ws, rawPath) {
  const norm = Core.normalizePath(rawPath);
  if (!norm.ok) return { ok: false, path: String(rawPath || ''), error: norm.error };
  const f = ws.files.get(norm.path);
  if (!f) return { ok: false, path: norm.path, error: `Datei „${norm.path}“ existiert nicht.` };
  return {
    ok: true,
    path: norm.path,
    content: f.content,
    bytes: Buffer.byteLength(f.content, 'utf8'),
    lines: f.content ? f.content.split(/\r?\n/).length : 0
  };
}

function deleteFile(ws, rawPath, { record = true } = {}) {
  const norm = Core.normalizePath(rawPath);
  if (!norm.ok) return { ok: false, path: String(rawPath || ''), error: norm.error };
  if (!ws.files.has(norm.path)) return { ok: false, path: norm.path, error: `Datei „${norm.path}“ existiert nicht.` };
  ws.files.delete(norm.path);
  ws.updatedAt = Date.now();
  if (record) {
    pushHistory(ws, { kind: 'delete', title: `Gelöscht: ${norm.path}`, ok: true, summary: 'Entfernt' });
  }
  return { ok: true, path: norm.path };
}

function resetWorkspace(ws) {
  ws.files.clear();
  ws.history = [];
  ws.lastPreview = null;
  ws.updatedAt = Date.now();
  return getSnapshot(ws);
}

// Tiefenvergleich für die integrierte assert-Bibliothek
function deepEqualVal(a, b) {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqualVal(a[i], b[i])) return false;
    return true;
  }
  if (typeof a === 'object') {
    const ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    return ka.every(k => Object.prototype.hasOwnProperty.call(b, k) && deepEqualVal(a[k], b[k]));
  }
  return false;
}

function formatVal(v) {
  if (typeof v === 'string') return v;
  if (v instanceof Error) return `${v.name}: ${v.message}`;
  try { return JSON.stringify(v); } catch (_) { return String(v); }
}

// Isolierte JavaScript- & Test-Ausführung in Node-vm mit virtuellem FS & virtuellem require('./...')
function runJs(ws, { code = '', file = '', mode = 'js' } = {}) {
  let source = String(code || '');
  let filename = 'script.js';
  if (file) {
    const rd = readFile(ws, file);
    if (!rd.ok) return { ok: false, lang: mode, file, error: rd.error, logs: [], durationMs: 0 };
    source = rd.content;
    filename = rd.path;
  }
  if (!source.trim()) {
    return { ok: false, lang: mode, file: filename, error: 'Kein JavaScript-Code zum Ausführen angegeben.', logs: [], durationMs: 0 };
  }
  if (Buffer.byteLength(source, 'utf8') > MAX_FILE_BYTES) {
    return { ok: false, lang: mode, file: filename, error: 'Code zu groß für die Sandbox.', logs: [], durationMs: 0 };
  }

  // Host-Escape-Muster früh blockieren (Defense in Depth zusätzlich zu vm codeGeneration: { strings: false })
  if (/\b(process|child_process|globalThis|__proto__|prototype\s*\.constructor)\b/.test(source)
      || /\.constructor\s*\.\s*constructor\b/.test(source)) {
    return {
      ok: false,
      lang: mode,
      file: filename,
      error: 'Zugriff auf Host-Umgebung (process/globalThis/constructor) ist in der Sandbox nicht erlaubt.',
      logs: [],
      durationMs: 0
    };
  }

  const logs = [];
  const pushLog = (prefix, args) => {
    if (logs.length >= MAX_LOGS) return;
    const msg = args.map(formatVal).join(' ').slice(0, 700);
    logs.push(prefix ? `${prefix} ${msg}` : msg);
  };

  const testCases = [];
  const testResults = { passed: 0, failed: 0, cases: [] };
  const assertObj = Object.freeze({
    ok(val, msg) { if (!val) throw new Error(msg || `Erwartet truthy, erhalten: ${formatVal(val)}`); },
    equal(a, b, msg) { if (a != b) throw new Error(msg || `Erwartet ${formatVal(b)}, erhalten ${formatVal(a)}`); },
    strictEqual(a, b, msg) { if (!Object.is(a, b)) throw new Error(msg || `Erwartet ${formatVal(b)}, erhalten ${formatVal(a)}`); },
    notStrictEqual(a, b, msg) { if (Object.is(a, b)) throw new Error(msg || `Unerwartete Gleichheit: ${formatVal(a)}`); },
    deepEqual(a, b, msg) { if (!deepEqualVal(a, b)) throw new Error(msg || `Erwartet ${formatVal(b)}, erhalten ${formatVal(a)}`); },
    deepStrictEqual(a, b, msg) { if (!deepEqualVal(a, b)) throw new Error(msg || `Erwartet ${formatVal(b)}, erhalten ${formatVal(a)}`); },
    match(str, re, msg) { if (!(re instanceof RegExp) || !re.test(String(str))) throw new Error(msg || `„${str}“ passt nicht zu ${re}`); },
    throws(fn, msg) {
      let threw = false;
      try { fn(); } catch (_) { threw = true; }
      if (!threw) throw new Error(msg || 'Erwartete Ausnahme wurde nicht geworfen.');
    }
  });

  // Virtuelles FS (arbeitet ausschließlich auf ws.files!)
  const vfs = Object.freeze({
    readFileSync(p) {
      const r = readFile(ws, String(p || ''));
      if (!r.ok) throw new Error(r.error);
      return r.content;
    },
    writeFileSync(p, data) {
      const r = writeFile(ws, String(p || ''), String(data ?? ''), { record: false });
      if (!r.ok) throw new Error(r.error);
    },
    existsSync(p) {
      const n = Core.normalizePath(String(p || ''));
      return n.ok && ws.files.has(n.path);
    },
    readdirSync(p = '') {
      return listFiles(ws, String(p || '')).map(f => f.path);
    },
    unlinkSync(p) {
      const r = deleteFile(ws, String(p || ''), { record: false });
      if (!r.ok) throw new Error(r.error);
    }
  });

  const moduleCache = new Map();
  const loadingStack = new Set();

  function resolveRelativeModule(fromFile, spec) {
    const raw = String(spec || '').trim();
    if (raw === 'assert' || raw === 'node:assert') return { builtin: assertObj };
    if (raw === 'fs' || raw === 'node:fs') return { builtin: vfs };
    if (!raw.startsWith('./') && !raw.startsWith('../')) {
      throw new Error(`Externes Modul „${raw}“ ist in Codens Sandbox nicht verfügbar. Nutze relative Dateien (./...) oder assert/fs.`);
    }
    const baseParts = fromFile.includes('/') ? fromFile.split('/').slice(0, -1) : [];
    for (const part of raw.split('/')) {
      if (!part || part === '.') continue;
      if (part === '..') {
        if (!baseParts.length) throw new Error(`Pfad außerhalb des Arbeitsbereichs: ${raw}`);
        baseParts.pop();
      } else {
        baseParts.push(part);
      }
    }
    const base = baseParts.join('/');
    const candidates = [base, `${base}.js`, `${base}.json`, `${base}/index.js`];
    for (const c of candidates) {
      const norm = Core.normalizePath(c);
      if (norm.ok && ws.files.has(norm.path)) return { path: norm.path };
    }
    throw new Error(`Virtuelles Modul nicht gefunden: ${raw}`);
  }

  function makeSandbox(currentFile) {
    const modObj = { exports: {} };
    const sandbox = Object.create(null);
    Object.assign(sandbox, {
      Math, Number, String, Boolean, Array, Object, JSON, Map, Set, Date, RegExp, Error, TypeError, RangeError, SyntaxError,
      Promise, URL, URLSearchParams, TextEncoder, TextDecoder,
      parseInt, parseFloat, isNaN, isFinite, encodeURIComponent, decodeURIComponent, Infinity, NaN, undefined,
      module: modObj,
      exports: modObj.exports,
      assert: assertObj,
      fs: vfs,
      test(name, fn) {
        if (typeof fn === 'function') testCases.push({ name: String(name || 'Test'), fn });
      },
      it(name, fn) {
        if (typeof fn === 'function') testCases.push({ name: String(name || 'Test'), fn });
      },
      describe(suiteName, fn) {
        if (typeof fn === 'function') {
          const before = testCases.length;
          fn();
          for (let i = before; i < testCases.length; i++) {
            testCases[i].name = `${suiteName} › ${testCases[i].name}`;
          }
        }
      },
      require(spec) {
        const res = resolveRelativeModule(currentFile, spec);
        if (res.builtin) return res.builtin;
        if (moduleCache.has(res.path)) return moduleCache.get(res.path);
        if (loadingStack.has(res.path)) throw new Error(`Zirkulärer Import: ${res.path}`);
        const content = ws.files.get(res.path).content;
        if (res.path.endsWith('.json')) {
          const parsed = JSON.parse(content);
          moduleCache.set(res.path, parsed);
          return parsed;
        }
        loadingStack.add(res.path);
        try {
          const sub = makeSandbox(res.path);
          const subCtx = vm.createContext(sub.sandbox, { codeGeneration: { strings: false, wasm: false } });
          const subScript = new vm.Script(content, { filename: res.path });
          subScript.runInContext(subCtx, { timeout: VM_TIMEOUT_MS, displayErrors: true });
          const exp = sub.modObj.exports;
          moduleCache.set(res.path, exp);
          return exp;
        } finally {
          loadingStack.delete(res.path);
        }
      },
      console: Object.freeze({
        log: (...a) => pushLog('', a),
        info: (...a) => pushLog('', a),
        warn: (...a) => pushLog('[warn]', a),
        error: (...a) => pushLog('[error]', a),
        assert: (cond, ...a) => { if (!cond) pushLog('[assert-fail]', a.length ? a : ['Assertion failed']); }
      })
    });
    return { sandbox, modObj };
  }

  const t0 = Date.now();
  try {
    // Leichtes ESM-to-CJS-Shimming für export function / export const
    const transformed = source
      .replace(/^\s*export\s+default\s+/gm, 'module.exports = ')
      .replace(/^\s*export\s+(?=(?:async\s+)?function\s+|class\s+|const\s+|let\s+|var\s+)/gm, '');

    const { sandbox } = makeSandbox(filename);
    const ctx = vm.createContext(sandbox, { codeGeneration: { strings: false, wasm: false } });
    const script = new vm.Script(transformed, { filename });
    const ret = script.runInContext(ctx, { timeout: VM_TIMEOUT_MS, displayErrors: true });

    // Registrierte test()/it()-Fälle ausführen
    for (const tc of testCases) {
      const tcStart = Date.now();
      try {
        tc.fn();
        testResults.passed++;
        testResults.cases.push({ name: tc.name, ok: true, durationMs: Date.now() - tcStart });
        pushLog('✓', [tc.name]);
      } catch (err) {
        testResults.failed++;
        const msg = String(err?.message || err).slice(0, 300);
        testResults.cases.push({ name: tc.name, ok: false, error: msg, durationMs: Date.now() - tcStart });
        pushLog('✗', [`${tc.name}: ${msg}`]);
      }
    }

    const durationMs = Date.now() - t0;
    const allTestsOk = testResults.failed === 0;
    let outVal;
    if (ret !== undefined && typeof ret !== 'function') {
      outVal = formatVal(ret).slice(0, 600);
    }
    const result = {
      ok: allTestsOk,
      lang: mode,
      file: file || undefined,
      logs,
      result: outVal,
      tests: testCases.length ? testResults : undefined,
      error: allTestsOk ? undefined : `${testResults.failed} von ${testCases.length} Tests fehlgeschlagen.`,
      durationMs
    };
    pushHistory(ws, {
      kind: mode === 'test' || testCases.length ? 'test' : 'run',
      title: file ? `${mode === 'test' ? 'Test' : 'Ausgeführt'}: ${file}` : `${mode === 'test' ? 'Tests' : 'JavaScript'} ausgeführt`,
      ok: result.ok,
      summary: testCases.length ? `${testResults.passed}/${testCases.length} bestanden · ${durationMs} ms` : `${durationMs} ms`,
      logs: logs.slice(0, 20),
      error: result.error,
      durationMs
    });
    return result;
  } catch (e) {
    const durationMs = Date.now() - t0;
    const errMsg = String(e?.message || e).slice(0, 500);
    pushHistory(ws, {
      kind: mode === 'test' ? 'test' : 'run',
      title: file ? `Fehler in ${file}` : 'Ausführungsfehler',
      ok: false,
      summary: `${durationMs} ms`,
      logs: logs.slice(0, 20),
      error: errMsg,
      durationMs
    });
    return { ok: false, lang: mode, file: file || undefined, logs, error: errMsg, durationMs };
  }
}

// Statische Prüfung einer HTML-Datei (Syntax aller Inline-Scripts + fehlende lokale Assets + Grundstruktur)
function checkHtmlFile(ws, rawPath = 'index.html') {
  const rd = readFile(ws, rawPath);
  if (!rd.ok) return { ok: false, path: rawPath, staticErrors: [rd.error], warnings: [] };
  const html = rd.content;
  const staticErrors = [];
  const warnings = [];

  // 1) Inline <script> Blöcke syntaktisch in Node-vm prüfen
  const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let m, idx = 0;
  while ((m = scriptRe.exec(html))) {
    idx++;
    const attrs = m[1] || '';
    const body = (m[2] || '').trim();
    if (!body || /\bsrc\s*=/i.test(attrs)) continue;
    if (/type\s*=\s*["']application\/(?:json|ld\+json)["']/i.test(attrs)) {
      try { JSON.parse(body); } catch (e) { staticErrors.push(`JSON-Script #${idx}: ${e.message}`); }
      continue;
    }
    try {
      const cleaned = body.replace(/^\s*export\s+(default\s+)?/gm, '').replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?/gm, '');
      new vm.Script(cleaned, { filename: `${rd.path}#script${idx}.js` });
    } catch (e) {
      staticErrors.push(`JS-Syntaxfehler in <script #${idx}>: ${e.message}`);
    }
  }

  // 2) Prüfen ob lokale verlinkte CSS/JS-Dateien im virtuellen Arbeitsbereich vorhanden sind
  const filesObj = Object.fromEntries([...ws.files.entries()].map(([k, v]) => [k, v.content]));
  const bundled = Core.bundleHtmlForPreview(filesObj, rd.path);
  if (!bundled.ok) staticErrors.push(bundled.error);
  for (const miss of (bundled.missingAssets || [])) staticErrors.push(miss);

  // 3) Grobe Strukturhinweise
  if (!/<[a-z][\s\S]*>/i.test(html)) staticErrors.push('Datei enthält kein erkennbares HTML-Markup.');
  if (/<script\b/i.test(html) && !/<\/script>/i.test(html)) staticErrors.push('Nicht geschlossenes <script>-Tag erkannt.');

  ws.lastPreview = rd.path;
  pushHistory(ws, {
    kind: 'preview',
    title: `Vorschau geprüft: ${rd.path}`,
    ok: staticErrors.length === 0,
    summary: staticErrors.length ? `${staticErrors.length} Problem(e)` : 'Struktur & Skripte OK',
    error: staticErrors[0]
  });

  return { ok: staticErrors.length === 0, path: rd.path, staticErrors, warnings };
}

// Tokenisiert eine einfache Shell-Zeile mit Anführungszeichen
function tokenizeShell(line) {
  const out = [];
  let cur = '', quote = '';
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === quote) quote = '';
      else cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (cur) { out.push(cur); cur = ''; }
    } else {
      cur += ch;
    }
  }
  if (cur) out.push(cur);
  return out;
}

// Reiner virtueller Shell-Interpreter (KEIN child_process, 100 % isoliert)
function runShell(ws, rawCmd) {
  const cmdLine = String(rawCmd || '').trim();
  const t0 = Date.now();
  if (!cmdLine) return { ok: false, lang: 'shell', command: '', logs: [], error: 'Leerer Befehl.', durationMs: 0 };

  // Einfache Ausgabeumleitung: echo "Hallo" > datei.txt
  const redirMatch = cmdLine.match(/^echo\s+([\s\S]+?)\s*(>>?)\s*([^\s]+)$/i);
  if (redirMatch) {
    const text = redirMatch[1].trim().replace(/^["']|["']$/g, '');
    const append = redirMatch[2] === '>>';
    const target = redirMatch[3];
    const prev = append ? readFile(ws, target) : null;
    const nextText = append && prev?.ok ? `${prev.content}\n${text}` : text;
    const wr = writeFile(ws, target, nextText);
    return {
      ok: wr.ok,
      lang: 'shell',
      command: cmdLine,
      logs: wr.ok ? [`Geschrieben: ${wr.path} (${wr.bytes} B)`] : [],
      error: wr.error,
      durationMs: Date.now() - t0
    };
  }

  const parts = tokenizeShell(cmdLine);
  const cmd = (parts[0] || '').toLowerCase();
  const args = parts.slice(1);
  const finish = (ok, logs, error) => {
    const durationMs = Date.now() - t0;
    pushHistory(ws, {
      kind: 'shell',
      title: `$ ${cmdLine.slice(0, 90)}`,
      ok,
      summary: ok ? (logs[0]?.slice(0, 80) || 'OK') : (error || 'Fehler').slice(0, 80),
      logs: logs.slice(0, 20),
      error,
      durationMs
    });
    return { ok, lang: 'shell', command: cmdLine, logs, ...(error ? { error } : {}), durationMs };
  };

  if (cmd === 'help') {
    return finish(true, [
      'Verfügbare Befehle auf Codens Computer:',
      '  ls [ordner]       – Dateien anzeigen',
      '  tree              – Verzeichnisbaum anzeigen',
      '  cat <datei>       – Dateiinhalt ausgeben',
      '  head/tail <datei> – Anfang / Ende einer Datei',
      '  wc <datei>        – Zeilen, Wörter und Bytes zählen',
      '  grep <text> [f]   – In Dateien suchen',
      '  touch <datei>     – Leere Datei anlegen',
      '  cp/mv <a> <b>     – Datei kopieren / umbenennen',
      '  rm <datei>        – Datei löschen',
      '  node <datei>      – JavaScript-Datei in der Sandbox ausführen',
      '  test [datei]      – Tests ausführen (alle *.test.js oder einzelne Datei)',
      '  check [datei]     – HTML/JS-Datei statisch prüfen',
      '  calc <ausdruck>   – Exakt rechnen (z. B. calc 2^10 + 144)',
      '  echo <text> [> f] – Text ausgeben oder in Datei schreiben',
      '  clear             – Terminal-Verlauf leeren'
    ]);
  }
  if (cmd === 'pwd') return finish(true, ['/workspace']);
  if (cmd === 'clear') {
    ws.history = [];
    return { ok: true, lang: 'shell', command: cmdLine, logs: ['Terminal geleert.'], durationMs: Date.now() - t0 };
  }
  if (cmd === 'ls' || cmd === 'll' || cmd === 'dir') {
    const fl = listFiles(ws, args[0] || '');
    if (!fl.length) return finish(true, ['(Arbeitsbereich ist leer)']);
    return finish(true, fl.map(f => `${f.path.padEnd(28)} ${String(f.lines).padStart(4)} Z.  ${String(f.bytes).padStart(6)} B`));
  }
  if (cmd === 'tree') {
    const fl = listFiles(ws);
    if (!fl.length) return finish(true, ['/workspace (leer)']);
    return finish(true, ['/workspace', ...fl.map((f, i) => `${i === fl.length - 1 ? '└── ' : '├── '}${f.path} (${f.bytes} B)`)]);
  }
  if (cmd === 'cat' || cmd === 'head' || cmd === 'tail') {
    if (!args[0]) return finish(false, [], `Nutzung: ${cmd} <datei>`);
    const rd = readFile(ws, args[0]);
    if (!rd.ok) return finish(false, [], rd.error);
    const lines = rd.content.split(/\r?\n/);
    const slice = cmd === 'head' ? lines.slice(0, 20) : cmd === 'tail' ? lines.slice(-20) : lines.slice(0, 120);
    return finish(true, slice);
  }
  if (cmd === 'wc') {
    if (!args[0]) return finish(false, [], 'Nutzung: wc <datei>');
    const rd = readFile(ws, args[0]);
    if (!rd.ok) return finish(false, [], rd.error);
    const words = rd.content.trim() ? rd.content.trim().split(/\s+/).length : 0;
    return finish(true, [`${rd.lines} Zeilen · ${words} Wörter · ${rd.bytes} Bytes (${rd.path})`]);
  }
  if (cmd === 'touch') {
    if (!args[0]) return finish(false, [], 'Nutzung: touch <datei>');
    const existing = readFile(ws, args[0]);
    if (existing.ok) return finish(true, [`Unverändert: ${existing.path}`]);
    const wr = writeFile(ws, args[0], '', { record: false });
    return wr.ok ? finish(true, [`Erstellt: ${wr.path}`]) : finish(false, [], wr.error);
  }
  if (cmd === 'mkdir') {
    return finish(true, [`Ordner „${args[0] || ''}“ wird automatisch beim Schreiben einer Datei angelegt.`]);
  }
  if (cmd === 'rm' || cmd === 'del') {
    if (!args[0]) return finish(false, [], 'Nutzung: rm <datei>');
    const dl = deleteFile(ws, args[0], { record: false });
    return dl.ok ? finish(true, [`Gelöscht: ${dl.path}`]) : finish(false, [], dl.error);
  }
  if (cmd === 'cp' || cmd === 'mv') {
    if (!args[0] || !args[1]) return finish(false, [], `Nutzung: ${cmd} <quelle> <ziel>`);
    const rd = readFile(ws, args[0]);
    if (!rd.ok) return finish(false, [], rd.error);
    const wr = writeFile(ws, args[1], rd.content, { record: false });
    if (!wr.ok) return finish(false, [], wr.error);
    if (cmd === 'mv' && wr.path !== rd.path) deleteFile(ws, rd.path, { record: false });
    return finish(true, [`${cmd === 'mv' ? 'Verschoben' : 'Kopiert'}: ${rd.path} → ${wr.path}`]);
  }
  if (cmd === 'grep') {
    const needle = args[0];
    if (!needle) return finish(false, [], 'Nutzung: grep <suchbegriff> [datei]');
    const targetFiles = args[1] ? [args[1]] : listFiles(ws).map(f => f.path);
    const hits = [];
    for (const p of targetFiles) {
      const rd = readFile(ws, p);
      if (!rd.ok) continue;
      rd.content.split(/\r?\n/).forEach((ln, idx) => {
        if (ln.toLowerCase().includes(needle.toLowerCase()) && hits.length < 40) {
          hits.push(`${rd.path}:${idx + 1}: ${ln.trim().slice(0, 140)}`);
        }
      });
    }
    return finish(true, hits.length ? hits : [`Keine Treffer für „${needle}“.`]);
  }
  if (cmd === 'find') {
    const pat = (args[0] || '').toLowerCase();
    const fl = listFiles(ws).map(f => f.path).filter(p => !pat || p.toLowerCase().includes(pat));
    return finish(true, fl.length ? fl : ['Keine passenden Dateien gefunden.']);
  }
  if (cmd === 'echo') return finish(true, [args.join(' ')]);
  if (cmd === 'calc') {
    const expr = args.join(' ');
    const r = evalMathExpression(expr);
    return r.ok ? finish(true, [`${expr} = ${r.value}`]) : finish(false, [], r.error);
  }
  if (cmd === 'node' || cmd === 'js') {
    if (!args[0]) return finish(false, [], 'Nutzung: node <datei.js>');
    return runJs(ws, { file: args[0], mode: 'js' });
  }
  if (cmd === 'test') {
    if (args[0]) return runJs(ws, { file: args[0], mode: 'test' });
    const testFiles = listFiles(ws).map(f => f.path).filter(p => /(?:^|\/)(?:test|spec)|(?:\.test|\.spec)\.js$/i.test(p));
    if (!testFiles.length) return finish(false, [], 'Keine Testdateien (*.test.js) im Arbeitsbereich gefunden.');
    const allLogs = [];
    let passed = 0, failed = 0;
    for (const tf of testFiles) {
      const r = runJs(ws, { file: tf, mode: 'test' });
      allLogs.push(`— ${tf} (${r.ok ? 'OK' : 'FEHLER'})`);
      allLogs.push(...(r.logs || []));
      if (r.error && !r.tests) allLogs.push(`  Fehler: ${r.error}`);
      if (r.tests) { passed += r.tests.passed; failed += r.tests.failed; }
      else if (!r.ok) failed++;
      else passed++;
    }
    return {
      ok: failed === 0,
      lang: 'test',
      command: cmdLine,
      logs: allLogs,
      tests: { passed, failed },
      ...(failed ? { error: `${failed} Test(s) fehlgeschlagen.` } : {}),
      durationMs: Date.now() - t0
    };
  }
  if (cmd === 'check') {
    const target = args[0] || listFiles(ws).find(f => /\.html?$/i.test(f.path))?.path || 'index.html';
    const chk = checkHtmlFile(ws, target);
    return {
      ok: chk.ok,
      lang: 'check',
      command: cmdLine,
      logs: chk.ok ? [`${chk.path}: HTML & Skripte fehlerfrei.`] : chk.staticErrors,
      ...(chk.ok ? {} : { error: chk.staticErrors.join(' | ') }),
      durationMs: Date.now() - t0
    };
  }

  return finish(false, [], `Unbekannter Befehl „${cmd}“. Tippe „help“ für alle verfügbaren Befehle.`);
}

// Führt eine geordnete Liste von Agent-Aktionen auf dem virtuellen Computer des Nutzers aus
function executeBatch(ws, actions) {
  const list = Array.isArray(actions) ? actions.slice(0, Core.MAX_ACTIONS_PER_TURN) : [];
  const results = [];
  for (const act of list) {
    if (!act || typeof act !== 'object') continue;
    const type = String(act.type || '').toLowerCase();
    if (type === 'write') {
      results.push({ type: 'write', ...writeFile(ws, act.path, act.content) });
    } else if (type === 'read') {
      results.push({ type: 'read', ...readFile(ws, act.path) });
    } else if (type === 'delete') {
      results.push({ type: 'delete', ...deleteFile(ws, act.path) });
    } else if (type === 'list') {
      results.push({ type: 'list', ok: true, files: listFiles(ws, act.path || '') });
    } else if (type === 'preview') {
      const chk = checkHtmlFile(ws, act.path || 'index.html');
      results.push({ type: 'preview', ...chk });
    } else if (type === 'run') {
      const lang = String(act.lang || 'shell').toLowerCase();
      if (lang === 'shell') {
        results.push({ type: 'run', ...runShell(ws, act.command || act.code || '') });
      } else if (lang === 'check') {
        const chk = checkHtmlFile(ws, act.file || act.command || 'index.html');
        results.push({ type: 'run', lang: 'check', ok: chk.ok, logs: chk.ok ? [`${chk.path}: OK`] : chk.staticErrors, error: chk.ok ? undefined : chk.staticErrors.join(' | ') });
      } else {
        results.push({ type: 'run', ...runJs(ws, { code: act.code || '', file: act.file || '', mode: lang === 'test' ? 'test' : 'js' }) });
      }
    }
  }
  return { results, snapshot: getSnapshot(ws) };
}

function computerRouter(requireAuth) {
  const r = express.Router();
  r.use(requireAuth, rateLimit('computer', 90, 60));

  r.get('/state', (req, res) => {
    const ws = getWorkspace(req.user.uid);
    res.json(getSnapshot(ws));
  });

  r.post('/file', (req, res) => {
    const ws = getWorkspace(req.user.uid);
    const { path, content } = req.body || {};
    const out = writeFile(ws, path, content);
    if (!out.ok) return res.status(400).json({ error: out.error });
    res.json({ ...out, snapshot: getSnapshot(ws) });
  });

  r.delete('/file', (req, res) => {
    const ws = getWorkspace(req.user.uid);
    const path = req.body?.path || req.query?.path || '';
    const out = deleteFile(ws, path);
    if (!out.ok) return res.status(400).json({ error: out.error });
    res.json({ ...out, snapshot: getSnapshot(ws) });
  });

  r.post('/exec', (req, res) => {
    const ws = getWorkspace(req.user.uid);
    const { kind = 'shell', command = '', code = '', file = '' } = req.body || {};
    const k = String(kind).toLowerCase();
    let result;
    if (k === 'js' || k === 'test') result = runJs(ws, { code, file, mode: k });
    else if (k === 'check') result = checkHtmlFile(ws, file || command || 'index.html');
    else result = runShell(ws, command || code);
    res.json({ result, snapshot: getSnapshot(ws) });
  });

  r.post('/batch', (req, res) => {
    const ws = getWorkspace(req.user.uid);
    const actions = Array.isArray(req.body?.actions) ? req.body.actions : [];
    if (!actions.length) return res.status(400).json({ error: 'Keine Aktionen übergeben.' });
    res.json(executeBatch(ws, actions));
  });

  r.post('/reset', (req, res) => {
    const ws = getWorkspace(req.user.uid);
    res.json({ ok: true, snapshot: resetWorkspace(ws) });
  });

  return r;
}

module.exports = {
  computerRouter,
  getWorkspace,
  getSnapshot,
  writeFile,
  readFile,
  deleteFile,
  resetWorkspace,
  runJs,
  runShell,
  checkHtmlFile,
  executeBatch,
  _workspaces: workspaces
};
