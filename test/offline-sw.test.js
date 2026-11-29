// Service Worker & Offline-Cache Tests (letzte 5 Chats, Morgenbriefe, Nutzer-Isolation, Shell-Assets)
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const OC = require(path.join(ROOT, 'shared/offline-core.js'));

function makeJwt(payload) {
  const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${h}.${p}.sig`;
}

function makeFakeCaches() {
  const stores = new Map();
  const normUrl = (req) => new URL(typeof req === 'string' ? req : req.url, 'https://coden.test').href;
  const getStore = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    return stores.get(name);
  };
  return {
    _stores: stores,
    async open(name) {
      const m = getStore(name);
      return {
        async put(req, res) { m.set(normUrl(req), res.clone()); },
        async match(req) { const hit = m.get(normUrl(req)); return hit ? hit.clone() : undefined; },
        async delete(req) { return m.delete(normUrl(req)); },
        async keys() { return Array.from(m.keys()).map(u => new Request(u)); },
        async add(req) { m.set(normUrl(req), new Response('ok', { status: 200 })); }
      };
    },
    async keys() { return Array.from(stores.keys()); },
    async delete(name) { return stores.delete(name); }
  };
}

function bootSw(fetchImpl) {
  const listeners = new Map();
  const caches = makeFakeCaches();
  const selfObj = {
    location: new URL('https://coden.test/sw.js'),
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    skipWaiting: async () => {},
    clients: { claim: async () => {}, matchAll: async () => [], openWindow: async () => {} },
    registration: { showNotification: async () => {} }
  };

  const ctx = vm.createContext({
    self: selfObj,
    caches,
    fetch: fetchImpl,
    Request,
    Response,
    Headers,
    URL,
    AbortController,
    TextDecoder,
    atob: (b) => Buffer.from(b, 'base64').toString('binary'),
    setTimeout,
    clearTimeout,
    console,
    importScripts(src) {
      const rel = src.replace(/^\//, '');
      const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      vm.runInContext(code, ctx, { filename: rel });
    }
  });

  const swCode = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  vm.runInContext(swCode, ctx, { filename: 'sw.js' });

  async function dispatchFetch(req) {
    const fns = listeners.get('fetch') || [];
    let promise = null;
    const ev = {
      request: req,
      respondWith(p) { promise = p; }
    };
    for (const fn of fns) fn(ev);
    if (!promise) return null;
    return await promise;
  }

  async function dispatchMessage(data) {
    const fns = listeners.get('message') || [];
    const waits = [];
    let replyData = null;
    const ev = {
      data,
      ports: [{ postMessage(p) { replyData = p; } }],
      waitUntil(p) { waits.push(p); }
    };
    for (const fn of fns) fn(ev);
    await Promise.all(waits);
    return replyData == null ? replyData : JSON.parse(JSON.stringify(replyData));
  }

  return { caches, dispatchFetch, dispatchMessage };
}

(async () => {
  // 1. shared/offline-core.js Unit-Tests
  const annaJwt = makeJwt({ user_id: 'uid-anna-1' });
  const benJwt = makeJwt({ sub: 'uid-ben-2' });
  assert.strictEqual(OC.extractUidFromJwt(`Bearer ${annaJwt}`), 'uid-anna-1');
  assert.strictEqual(OC.extractUidFromJwt(benJwt), 'uid-ben-2');
  assert.strictEqual(OC.extractUidFromJwt('Bearer invalid'), null);
  assert.strictEqual(OC.extractUidFromJwt(`Bearer ${makeJwt({ user_id: '../evil' })}`), null);

  const sessions = Array.from({ length: 8 }, (_, i) => ({
    id: `c${i + 1}`,
    title: `Chat ${i + 1}`,
    updatedAt: `2026-11-${String(10 + i).padStart(2, '0')}T10:00:00Z`,
    messages: [{ text: `Hallo ![img](data:image/png;base64,AAAA) ${i}`, isUser: true, displayHTML: '<img src="data:image/png;base64,AAAA">' }]
  }));
  sessions.push({ id: 'temp1', title: 'Inkognito', temp: true, updatedAt: '2026-12-01T10:00:00Z', messages: [{ text: 'geheim', isUser: true }] });

  const top5 = OC.sortAndTrimTopChats(sessions, 5);
  assert.deepStrictEqual(top5.map(s => s.id), ['c8', 'c7', 'c6', 'c5', 'c4'], 'Nur die 5 neuesten Nicht-Temp-Chats behalten');
  assert(!JSON.stringify(top5).includes('data:image/'), 'Inline-data:image URLs im Offline-Cache entfernen');

  const cleanSettings = OC.stripSettingsForOffline({
    userName: 'Anna',
    apiKey: 'AIza-secret',
    emailConfig: { provider: 'gmail', address: 'anna@example.de', password: 'secret-app-password' }
  });
  assert.strictEqual(cleanSettings.apiKey, undefined, 'apiKey darf nicht offline gespeichert werden');
  assert.strictEqual(cleanSettings.emailConfig.password, '', 'E-Mail-Passwort muss geleert werden');
  assert.strictEqual(cleanSettings.emailConfig.address, 'anna@example.de');

  const merged = OC.mergeOfflineChatsWithLocal(
    [{ id: 'c1', title: 'Alt', updatedAt: '2026-11-01T00:00:00Z', messages: [{ text: 'a', isUser: true }] }],
    [{ id: 'c8', title: 'Neu', updatedAt: '2026-11-18T00:00:00Z', messages: [{ text: 'b', isUser: true }] }]
  );
  assert.deepStrictEqual(merged.map(s => s.id), ['c8', 'c1'], 'Bestehende ältere Lokal-Chats bleiben bei Merge erhalten');

  assert.strictEqual(OC.isShellAssetRequest('https://coden.test/js/brief.js', 'https://coden.test'), true);
  assert.strictEqual(OC.isShellAssetRequest('https://coden.test/api/data', 'https://coden.test'), false);
  assert.strictEqual(OC.isShellAssetRequest('https://coden.test/sw.js', 'https://coden.test'), false);
  assert.strictEqual(OC.isShellAssetRequest('https://www.gstatic.com/firebasejs/10.8.1/firebase-auth.js', 'https://coden.test'), true);

  // 2. Service Worker Sandbox: Online-Caching + Offline-Fallback + Nutzer-Isolation
  let online = true;
  const sw = bootSw(async (req) => {
    if (!online) throw new Error('Network unreachable');
    const url = new URL(req.url);
    if (url.pathname === '/api/data') {
      return new Response(JSON.stringify({
        exists: true,
        sessions,
        settings: { userName: 'Anna', apiKey: 'SUPER_SECRET', emailConfig: { provider: 'gmail', address: 'a@b.de', password: 'pw' } }
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.pathname === '/api/brief') {
      return new Response(JSON.stringify({
        settings: { enabled: true, time: '07:00' },
        briefs: [
          { id: 101, date: '2026-11-29', status: 'done', seen: false, origin: 'auto', doneAt: '2026-11-29T06:00:00Z' },
          { id: 102, date: '2026-11-28', status: 'done', seen: true, origin: 'auto', doneAt: '2026-11-28T06:00:00Z' }
        ],
        unseen: 1,
        left: 4
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.pathname === '/api/brief/101') {
      return new Response(JSON.stringify({
        id: 101,
        date: '2026-11-29',
        status: 'done',
        text: '# Guten Morgen, Anna\n\nMathe-Übung liegt bereit.'
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.pathname === '/api/brief/103') {
      return new Response(JSON.stringify({ id: 103, date: '2026-11-29', status: 'running', text: '' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response('not found', { status: 404 });
  });

  // Online-Abrufe füllen den Cache
  const onlineDataRes = await sw.dispatchFetch(new Request('https://coden.test/api/data', { headers: { Authorization: `Bearer ${annaJwt}` } }));
  assert.strictEqual(onlineDataRes.status, 200);
  const onlineBriefList = await sw.dispatchFetch(new Request('https://coden.test/api/brief', { headers: { Authorization: `Bearer ${annaJwt}` } }));
  assert.strictEqual(onlineBriefList.status, 200);
  const onlineBrief101 = await sw.dispatchFetch(new Request('https://coden.test/api/brief/101', { headers: { Authorization: `Bearer ${annaJwt}` } }));
  assert.strictEqual(onlineBrief101.status, 200);
  const onlineBriefRunning = await sw.dispatchFetch(new Request('https://coden.test/api/brief/103', { headers: { Authorization: `Bearer ${annaJwt}` } }));
  assert.strictEqual(onlineBriefRunning.status, 200);

  // Kurz warten, bis asynchrone clone().json()-Writes abgeschlossen sind
  await new Promise(r => setTimeout(r, 40));

  // Offline schalten (Schul-WLAN bricht weg)
  online = false;

  const offlineDataRes = await sw.dispatchFetch(new Request('https://coden.test/api/data', { headers: { Authorization: `Bearer ${annaJwt}` } }));
  assert.strictEqual(offlineDataRes.status, 200);
  assert.strictEqual(offlineDataRes.headers.get('X-Coden-Offline-Cache'), '1');
  const offlineData = await offlineDataRes.json();
  assert.strictEqual(offlineData.offlineCached, true);
  assert.deepStrictEqual(offlineData.sessions.map(s => s.id), ['c8', 'c7', 'c6', 'c5', 'c4']);
  assert.strictEqual(offlineData.settings.apiKey, undefined);
  assert.strictEqual(offlineData.settings.emailConfig.password, '');

  // Cross-User Isolation: Ben darf Annas Cache NICHT erhalten
  const benDataRes = await sw.dispatchFetch(new Request('https://coden.test/api/data', { headers: { Authorization: `Bearer ${benJwt}` } }));
  assert.strictEqual(benDataRes.status, 503);

  // Offline Morgenbriefe lesen
  const offlineBriefListRes = await sw.dispatchFetch(new Request('https://coden.test/api/brief', { headers: { Authorization: `Bearer ${annaJwt}` } }));
  assert.strictEqual(offlineBriefListRes.status, 200);
  assert.strictEqual(offlineBriefListRes.headers.get('X-Coden-Offline-Cache'), '1');
  const offlineBriefList = await offlineBriefListRes.json();
  assert.strictEqual(offlineBriefList.briefs.length, 2);

  const offlineBrief101Res = await sw.dispatchFetch(new Request('https://coden.test/api/brief/101', { headers: { Authorization: `Bearer ${annaJwt}` } }));
  assert.strictEqual(offlineBrief101Res.status, 200);
  const offlineBrief101 = await offlineBrief101Res.json();
  assert(offlineBrief101.text.includes('Mathe-Übung'));

  // Nie geöffneter Brief 102 nutzt Listen-Fallback mit freundlichem Hinweis
  const offlineBrief102Res = await sw.dispatchFetch(new Request('https://coden.test/api/brief/102', { headers: { Authorization: `Bearer ${annaJwt}` } }));
  assert.strictEqual(offlineBrief102Res.status, 200);
  const offlineBrief102 = await offlineBrief102Res.json();
  assert.strictEqual(offlineBrief102.offlineMissingBody, true);

  // Laufender Brief 103 wurde nicht als fertiger Brief zwischengespeichert
  const offlineBrief103Res = await sw.dispatchFetch(new Request('https://coden.test/api/brief/103', { headers: { Authorization: `Bearer ${annaJwt}` } }));
  assert.strictEqual(offlineBrief103Res.status, 503);

  // Status + Cache-Löschung nur für Anna (Ben bleibt isoliert, erst Ben füllen)
  const benPushReply = await sw.dispatchMessage({ type: 'CACHE_TOP_CHATS', uid: 'uid-ben-2', sessions: [{ id: 'b1', title: 'Bens Chat', updatedAt: '2026-11-29T07:00:00Z', messages: [] }] });
  assert.deepStrictEqual(benPushReply, { ok: true });

  const statusAnna = await sw.dispatchMessage({ type: 'GET_OFFLINE_STATUS', uid: 'uid-anna-1' });
  assert.deepStrictEqual(statusAnna, { chats: 5, briefs: 1 });

  await sw.dispatchMessage({ type: 'CLEAR_USER_OFFLINE_CACHE', uid: 'uid-anna-1' });
  const statusAnnaAfter = await sw.dispatchMessage({ type: 'GET_OFFLINE_STATUS', uid: 'uid-anna-1' });
  const statusBenAfter = await sw.dispatchMessage({ type: 'GET_OFFLINE_STATUS', uid: 'uid-ben-2' });
  assert.deepStrictEqual(statusAnnaAfter, { chats: 0, briefs: 0 });
  assert.deepStrictEqual(statusBenAfter, { chats: 1, briefs: 0 });

  // 3. Statische Integrationsverträge prüfen
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert(html.includes('<script src="shared/offline-core.js"></script>'), 'index.html muss shared/offline-core.js laden');
  assert(!/<script[^>]+src=["']https?:\/\//i.test(html), 'index.html darf keine CDN-<script>-Tags enthalten');

  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8'));
  assert.strictEqual(manifest.id, '/');

  const appJs = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  assert(appJs.includes('registerOfflineSw'), 'js/app.js muss Service Worker registrieren');
  assert(appJs.includes('if (appInitialized)'), 'js/app.js darf laufende App offline nicht durch Boot-Overlay blockieren');

  const storageJs = fs.readFileSync(path.join(ROOT, 'js/storage.js'), 'utf8');
  assert(storageJs.includes('mirrorTopChatsToSw') && storageJs.includes('mergeOfflineChatsWithLocal'), 'js/storage.js muss Top-5-Chats mit SW spiegeln/zusammenführen');

  const briefJs = fs.readFileSync(path.join(ROOT, 'js/brief.js'), 'utf8');
  assert(briefJs.includes('prefetchOfflineBriefs') && briefJs.includes('isBriefCachedOffline'), 'js/brief.js muss Morgenbriefe vorab lokal zwischenspeichern');

  console.log('✓ Service-Worker & Offline-Cache (Top-5 Chats, Morgenbriefe, Isolation, Shell) bestanden');
})();
