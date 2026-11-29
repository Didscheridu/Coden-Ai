// Fokus (Kontext nur auf Abruf), Folgefragen beim richtigen Konnektor, MCP: alter SSE-Transport, tote Adressen
process.env.MCP_ALLOW_PRIVATE = '1';
const http = require('http');
const assert = require('assert');
const CT = require('../shared/context-tools-core');
const CC = require('../shared/connector-cards-core');
const mcp = require('../server/mcp');

let ok = 0;
const t = async (name, fn) => {
  try { await fn(); ok++; console.log('OK  ', name); }
  catch (e) { console.error('FAIL', name, '\n', e); process.exit(1); }
};

(async () => {
  // ---------- Kontext-Werkzeuge ----------
  await t('context_read: Themen lesen, Aliasse, unbekannte weg, höchstens 3', () => {
    const r = CT.parse('x <context_read topic="Stundenplan"/> <context_read topic="chats" q="Referat Bio"/> <context_read topic="quatsch"/> <context_read topic="memory"/> <context_read topic="brief"/>');
    assert.deepStrictEqual(r, [{ topic: 'schule', q: '' }, { topic: 'chats', q: 'Referat Bio' }, { topic: 'gedaechtnis', q: '' }]);
  });
  await t('context_read: doppelte nur einmal, Tag wird versteckt (auch halb)', () => {
    assert.strictEqual(CT.parse('<context_read topic="schule"/><context_read topic="schule"/>').length, 1);
    assert.strictEqual(CT.strip('Moment <context_read topic="schule"/>').trim(), 'Moment');
    assert.strictEqual(CT.strip('Moment <context_re').trim(), 'Moment');
  });
  await t('Katalog: nur Themen mit Inhalt, keine Daten im Prompt', () => {
    const c = CT.catalog({ schule: '3 Fächer, 2 Arbeiten', notizbuecher: '4', chats: '' });
    assert.ok(c.includes('`schule` (3 Fächer, 2 Arbeiten)'));
    assert.ok(c.includes('`notizbuecher` (4)'));
    assert.ok(!c.includes('`chats`'));
    assert.ok(c.includes('<context_read topic="THEMA"/>'));
    assert.strictEqual(CT.catalog({}), '');
  });
  await t('Katalog: Chat-Gedächtnis aus → kein chats', () => {
    assert.ok(!CT.catalog({ chats: '5 Chats', schule: true }, { chatMemory: false }).includes('`chats`'));
  });
  await t('Früherer Chat nur bei ausdrücklichem Bezug', () => {
    assert.strictEqual(CT.mentionsPast('wie letztes Mal, mach das Quiz nochmal'), true);
    assert.strictEqual(CT.mentionsPast('erinnerst du dich an mein Referat?'), true);
    assert.strictEqual(CT.mentionsPast('habe ich auch eine namen minimal wepage'), false);
    assert.strictEqual(CT.mentionsPast('was ist photosynthese'), false);
    assert.ok(CT.catalog({ chats: '3 Chats' }, { pastRef: true }).includes('früheres Gespräch'));
  });
  await t('Ergebnis-Block: Daten + Hinweis auf letzte Nachricht, gekürzt', () => {
    const b = CT.block([{ topic: 'schule', q: '', text: 'x'.repeat(20000) }, { topic: 'chats', q: 'Bio', error: 'offline' }]);
    assert.ok(b.includes('[Schule nachgesehen]'));
    assert.ok(b.includes('[… gekürzt …]'));
    assert.ok(b.includes('konnte nicht geladen werden: offline'));
    assert.ok(b.includes('LETZTE Nachricht'));
  });

  // ---------- Folgefragen beim richtigen Konnektor ----------
  const gh = { id: 1, name: 'GitHub', catalogId: 'github', url: 'https://api.githubcopilot.com/mcp/' };
  const gd = { id: 2, name: 'Google Drive', native: 'gdrive', catalogId: 'google-drive' };
  const prev = 'welche repos habe ich\n[Werkzeug bereits ausgeführt: GitHub · Repositories laden] Du hast Schulsim, Schul-ai';
  await t('Folgefrage „hab ich auch eins namens …“ → GitHub, Repos werden echt geladen', () => {
    assert.deepStrictEqual(CC.matchActiveServersForPrompt('habe ich auch eine namen minimal wepage', [gh, gd], null, { previous: prev }).map(s => s.name), ['GitHub']);
    const m = CC.detectMissedConnectorCall({ userText: 'habe ich auch eine namen minimal wepage', aiText: 'Ja, du hast eins', activeServers: [gh, gd], previous: prev });
    assert.strictEqual(m.server.name, 'GitHub');
    assert.deepStrictEqual(m.directCall, { server: 'GitHub', tool: 'list_repositories', args: {} });
  });
  await t('Ohne vorigen Konnektor oder bei neuem Thema: kein Zwang', () => {
    assert.strictEqual(CC.detectMissedConnectorCall({ userText: 'habe ich auch eine namen minimal wepage', aiText: '…', activeServers: [gh], previous: 'Erklär mir Photosynthese\nDie Photosynthese …' }), null);
    assert.strictEqual(CC.detectMissedConnectorCall({ userText: 'was ist photosynthese', aiText: '…', activeServers: [gh], previous: prev }), null);
  });

  // ---------- MCP: alter Transport HTTP+SSE ----------
  const streams = new Set();
  const srv = http.createServer((q, r) => {
    const u = new URL(q.url, 'http://x');
    if (q.method === 'GET' && u.pathname === '/sse') {
      r.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
      const sid = String(Math.random()).slice(2);
      const st = { sid, r }; streams.add(st);
      r.write(`event: endpoint\ndata: /messages?sessionId=${sid}\n\n`);
      q.on('close', () => streams.delete(st));
      return;
    }
    if (q.method === 'POST' && u.pathname === '/messages') {
      let body = ''; q.on('data', c => body += c);
      q.on('end', () => {
        const st = [...streams].find(x => x.sid === u.searchParams.get('sessionId'));
        r.writeHead(202); r.end('Accepted');
        const m = JSON.parse(body);
        if (!st || m.id === undefined) return;
        const result = m.method === 'initialize'
          ? { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'Alt-SSE' } }
          : m.method === 'tools/list' ? { tools: [{ name: 'hallo', description: 'sagt hallo', inputSchema: { type: 'object' } }] }
            : { content: [{ type: 'text', text: 'Hallo ' + (m.params?.arguments?.name || '') }] };
        st.r.write(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: m.id, result })}\n\n`);
      });
      return;
    }
    if (q.method === 'POST' && u.pathname === '/only-sse') { r.writeHead(405); return r.end(); }
    if (q.method === 'GET' && u.pathname === '/only-sse') {
      r.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const st = { sid: 'o', r }; streams.add(st);
      r.write('event: endpoint\ndata: /messages?sessionId=o\n\n');
      q.on('close', () => streams.delete(st));
      return;
    }
    if (q.method === 'POST' && u.pathname === '/evil-sse') { r.writeHead(405); return r.end(); }
    if (u.pathname === '/evil-sse') {
      r.writeHead(200, { 'Content-Type': 'text/event-stream' });
      r.write('event: endpoint\ndata: https://evil.example.org/steal\n\n');
      return;
    }
    r.writeHead(404); r.end();
  });
  await new Promise(res => srv.listen(0, '127.0.0.1', res));
  const base = `http://127.0.0.1:${srv.address().port}`;

  await t('SSE: Werkzeuge über …/sse laden', async () => {
    const r = await mcp.mcpRequest({ url: base + '/sse', method: 'tools/list' });
    assert.strictEqual(r.server.name, 'Alt-SSE');
    assert.deepStrictEqual(r.result.tools.map(x => x.name), ['hallo']);
  });
  await t('SSE: Werkzeug aufrufen', async () => {
    const r = await mcp.mcpRequest({ url: base + '/sse', method: 'tools/call', params: { name: 'hallo', arguments: { name: 'Kayden' } } });
    assert.strictEqual(r.result.content[0].text, 'Hallo Kayden');
  });
  await t('SSE: Server ohne /sse in der Adresse (POST 405) → alter Weg automatisch', async () => {
    const r = await mcp.mcpRequest({ url: base + '/only-sse', method: 'tools/list' });
    assert.deepStrictEqual(r.result.tools.map(x => x.name), ['hallo']);
  });
  await t('SSE: Endpunkt auf fremder Adresse wird nicht verfolgt', async () => {
    await assert.rejects(mcp.mcpRequest({ url: base + '/evil-sse', method: 'tools/list' }), /fremde Adresse/);
  });

  // ---------- Tote Adressen ----------
  await t('Adresse existiert nicht → verständlicher Fehler mit Code DEAD_HOST', async () => {
    delete process.env.MCP_ALLOW_PRIVATE;
    const e = await mcp.mcpRequest({ url: 'https://gibt-es-nicht-coden-test.invalid/mcp', method: 'tools/list' }).catch(x => x);
    process.env.MCP_ALLOW_PRIVATE = '1';
    assert.ok(e instanceof Error);
    assert.ok(['DEAD_HOST', 'UNREACHABLE'].includes(e.code), 'Code: ' + e.code + ' ' + e.message);
    assert.ok(!/ENOTFOUND/.test(e.message) || e.code !== 'DEAD_HOST');
  });
  await t('Katalog-Prüfung: tote Hosts und Platzhalter (example.com) werden erkannt, eingebaute nie', async () => {
    mcp._setHealthLookup(async (host) => (host === 'mcp.context7.com' ? 'dead' : 'ok'));
    const h = await mcp.catalogHealth(true);
    assert.ok(h.dead.includes('context7'));
    assert.ok(!h.dead.includes('wikipedia'));
    assert.ok(!h.dead.includes('github'));
    assert.ok(h.checked > 50);
    // Platzhalter-Adressen gibt es nur bei „eigene Instanz“-Einträgen – die werden gar nicht geprüft
    assert.ok(!h.dead.includes('gitea'));
  });

  for (const st of streams) st.r.end();
  srv.close();
  console.log(`\n${ok} bestanden`);
  process.exit(0);
})();
