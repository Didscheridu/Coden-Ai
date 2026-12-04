// Service Worker von Coden:
// 1) Offline-Cache für die App-Oberfläche (Schule / instabiles WLAN)
// 2) Nutzer-getrennter Offline-Speicher für den Verlauf der letzten 5 Chats & alle Morgenbriefe
// 3) Push-Benachrichtigungen („Coden ist fertig“ / „Dein Morgenbrief ist da“)
importScripts('/shared/offline-core.js');

const SHELL_CACHE = 'coden-shell-v33'; // v33: Coden Computer, Autonomous Agent Loop & Streamlined Minimal Navigation
const DATA_CACHE = 'coden-offline-data-v2';
const NET_TIMEOUT_MS = 4500;
const SHELL_PRECACHE = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/firebase-applet-config.json',
  '/shared/offline-core.js',
  '/shared/brief-core.js',
  '/shared/computer-core.js',
  '/js/computer.js',
  '/css/computer.css',
  '/js/apps/studio-canvas.js',
  '/js/apps/command-center.js',
  '/images/coden_logo.jpg'
];

const OC = self.CodenOffline;

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await Promise.all(SHELL_PRECACHE.map((url) => cache.add(url).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => (k !== SHELL_CACHE && k !== DATA_CACHE ? caches.delete(k) : Promise.resolve())));
    await self.clients.claim();
  })());
});

function fetchWithTimeout(req, ms = NET_TIMEOUT_MS) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), ms);
  return fetch(req, { signal: ac.signal }).finally(() => clearTimeout(timer));
}

function offlineJsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Coden-Offline-Cache': '1'
    }
  });
}

async function storeTopChats(uid, data) {
  const key = OC.offlineChatCacheUrl(uid);
  if (!key || !data || typeof data !== 'object') return;
  const top5 = OC.sortAndTrimTopChats(data.sessions, OC.MAX_OFFLINE_CHATS);
  const cleanPayload = {
    exists: top5.length > 0 || !!data.exists,
    offlineCached: true,
    cachedAt: new Date().toISOString(),
    sessions: top5,
    settings: OC.stripSettingsForOffline(data.settings)
  };
  const cache = await caches.open(DATA_CACHE);
  await cache.put(key, offlineJsonResponse(cleanPayload));
}

async function storeBriefList(uid, data) {
  const key = OC.offlineBriefListCacheUrl(uid);
  if (!key || !data || typeof data !== 'object') return;
  const cache = await caches.open(DATA_CACHE);
  await cache.put(key, offlineJsonResponse({ ...data, offlineCached: true, cachedAt: new Date().toISOString() }));

  // Ältere Einzelbriefe aufräumen, damit der Speicher schlank bleibt
  const keepIds = new Set((Array.isArray(data.briefs) ? data.briefs : []).slice(0, OC.MAX_OFFLINE_BRIEFS).map(b => String(b.id)));
  const prefix = OC.offlineUserPrefix(uid) + 'brief/';
  const reqs = await cache.keys();
  await Promise.all(reqs.map((r) => {
    const p = new URL(r.url).pathname;
    if (!p.startsWith(prefix)) return Promise.resolve();
    const id = p.slice(prefix.length);
    return keepIds.has(id) ? Promise.resolve() : cache.delete(r);
  }));
}

async function storeBriefItem(uid, data) {
  const key = OC.offlineBriefItemCacheUrl(uid, data?.id);
  if (!key) return;
  const cache = await caches.open(DATA_CACHE);
  await cache.put(key, offlineJsonResponse({ ...data, offlineCached: true, cachedAt: new Date().toISOString() }));
}

async function readOfflineCache(key) {
  if (!key) return null;
  const cache = await caches.open(DATA_CACHE);
  const hit = await cache.match(key);
  if (!hit) return null;
  const headers = new Headers(hit.headers);
  headers.set('X-Coden-Offline-Cache', '1');
  return new Response(hit.body, { status: hit.status, headers });
}

async function handleApiData(req) {
  const uid = OC.extractUidFromJwt(req.headers.get('authorization'));
  try {
    const res = await fetchWithTimeout(req);
    if (res.ok && uid) {
      res.clone().json().then((data) => storeTopChats(uid, data)).catch(() => {});
    }
    if (res.status < 500) return res;
  } catch (_) { /* Netzwerk weg / Timeout in der Schule */ }
  const cached = await readOfflineCache(OC.offlineChatCacheUrl(uid));
  if (cached) return cached;
  return new Response(JSON.stringify({ error: 'Offline und noch keine Chats zwischengespeichert.' }), {
    status: 503,
    headers: { 'Content-Type': 'application/json; charset=utf-8' }
  });
}

async function handleApiBriefList(req) {
  const uid = OC.extractUidFromJwt(req.headers.get('authorization'));
  try {
    const res = await fetchWithTimeout(req);
    if (res.ok && uid) {
      res.clone().json().then((data) => storeBriefList(uid, data)).catch(() => {});
    }
    if (res.status < 500) return res;
  } catch (_) { /* offline */ }
  const cached = await readOfflineCache(OC.offlineBriefListCacheUrl(uid));
  if (cached) return cached;
  return new Response(JSON.stringify({ error: 'Offline und noch keine Morgenbriefe zwischengespeichert.' }), {
    status: 503,
    headers: { 'Content-Type': 'application/json; charset=utf-8' }
  });
}

async function handleApiBriefItem(req, briefId) {
  const uid = OC.extractUidFromJwt(req.headers.get('authorization'));
  try {
    const res = await fetchWithTimeout(req);
    if (res.ok && uid) {
      res.clone().json().then((data) => {
        if (data && data.status !== 'running') return storeBriefItem(uid, data);
      }).catch(() => {});
    }
    if (res.status < 500) return res;
  } catch (_) { /* offline */ }
  const cached = await readOfflineCache(OC.offlineBriefItemCacheUrl(uid, briefId));
  if (cached) return cached;
  // Fallback über die zwischengespeicherte Brief-Liste, falls dieser eine Brief noch nie geöffnet wurde
  const listRes = await readOfflineCache(OC.offlineBriefListCacheUrl(uid));
  if (listRes) {
    try {
      const listData = await listRes.json();
      const meta = (listData.briefs || []).find(b => String(b.id) === String(briefId));
      if (meta) {
        return offlineJsonResponse({
          ...meta,
          text: 'Dieser Morgenbrief wurde noch nicht vollständig auf diesem Gerät zwischengespeichert. Öffne ihn einmal bei Internetverbindung, damit er danach offline lesbar ist.',
          offlineCached: true,
          offlineMissingBody: true
        });
      }
    } catch (_) {}
  }
  return new Response(JSON.stringify({ error: 'Offline – dieser Morgenbrief ist lokal noch nicht verfügbar.' }), {
    status: 503,
    headers: { 'Content-Type': 'application/json; charset=utf-8' }
  });
}

async function handleNavigation(req) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const res = await fetchWithTimeout(req);
    if (res.ok) cache.put('/index.html', res.clone()).catch(() => {});
    return res;
  } catch (_) {
    return (await cache.match('/index.html')) || (await cache.match('/')) || new Response('Offline', { status: 503 });
  }
}

async function handleShellAsset(req, url) {
  const cache = await caches.open(SHELL_CACHE);
  const isOwnCode = url.origin === self.location.origin && (
    url.pathname === '/firebase-applet-config.json'
    || /\.(?:js|css)$/i.test(url.pathname)
    || url.pathname.startsWith('/shared/')
  );
  if (isOwnCode) {
    try {
      const res = await fetchWithTimeout(req, 2500);
      if (res.ok) cache.put(req, res.clone()).catch(() => {});
      return res;
    } catch (_) {
      return (await cache.match(req)) || new Response(url.pathname.endsWith('.json') ? '{}' : '', {
        status: 503,
        headers: url.pathname.endsWith('.json') ? { 'Content-Type': 'application/json' } : {}
      });
    }
  }
  const cached = await cache.match(req);
  const netP = fetch(req).then((res) => {
    if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone()).catch(() => {});
    return res;
  }).catch(() => null);
  if (cached) {
    netP.catch(() => {});
    return cached;
  }
  return (await netP) || new Response('', { status: 504 });
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (_) { return; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  if (url.origin === self.location.origin) {
    if (url.pathname === '/sw.js') return;
    if (url.pathname === '/api/data') { e.respondWith(handleApiData(req)); return; }
    if (url.pathname === '/api/brief') { e.respondWith(handleApiBriefList(req)); return; }
    const briefMatch = url.pathname.match(/^\/api\/brief\/(\d+)$/);
    if (briefMatch) { e.respondWith(handleApiBriefItem(req, briefMatch[1])); return; }
    if (req.mode === 'navigate') { e.respondWith(handleNavigation(req)); return; }
  }

  if (OC.isShellAssetRequest(req.url, self.location.origin)) {
    e.respondWith(handleShellAsset(req, url));
  }
});

self.addEventListener('message', (e) => {
  const msg = e.data;
  if (!msg || typeof msg !== 'object') return;
  const reply = (payload) => { if (e.ports && e.ports[0]) e.ports[0].postMessage(payload); };

  if (msg.type === 'CACHE_TOP_CHATS' && msg.uid) {
    e.waitUntil(storeTopChats(msg.uid, { exists: true, sessions: msg.sessions, settings: msg.settings }).then(() => reply({ ok: true })).catch(() => reply({ ok: false })));
  } else if (msg.type === 'CACHE_BRIEF_ITEM' && msg.uid && msg.brief) {
    e.waitUntil(storeBriefItem(msg.uid, msg.brief).then(() => reply({ ok: true })).catch(() => reply({ ok: false })));
  } else if (msg.type === 'CLEAR_USER_OFFLINE_CACHE') {
    e.waitUntil((async () => {
      const cache = await caches.open(DATA_CACHE);
      const prefix = msg.uid ? OC.offlineUserPrefix(msg.uid) : '/__offline/u/';
      if (!prefix) return;
      const reqs = await cache.keys();
      await Promise.all(reqs.map(r => (new URL(r.url).pathname.startsWith(prefix) ? cache.delete(r) : Promise.resolve())));
      reply({ ok: true });
    })());
  } else if (msg.type === 'GET_OFFLINE_STATUS' && msg.uid) {
    e.waitUntil((async () => {
      const cache = await caches.open(DATA_CACHE);
      const chatRes = await cache.match(OC.offlineChatCacheUrl(msg.uid));
      let chats = 0;
      if (chatRes) {
        try { chats = (await chatRes.json()).sessions?.length || 0; } catch (_) {}
      }
      const prefix = OC.offlineUserPrefix(msg.uid) + 'brief/';
      const keys = await cache.keys();
      const briefs = keys.filter(k => new URL(k.url).pathname.startsWith(prefix)).length;
      reply({ chats, briefs });
    })());
  }
});

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // Schaut der Nutzer gerade auf Coden, sieht er das Ergebnis schon – keine doppelte Meldung
    if (wins.some((w) => w.visibilityState === 'visible' && w.focused)) return;
    await self.registration.showNotification(d.title || 'Coden', {
      body: d.body || 'Deine Aufgabe ist fertig.', icon: '/images/coden_logo.jpg', badge: '/images/coden_logo.jpg',
      tag: d.tag || 'coden', renotify: true, data: { url: d.url || '/' }
    });
  })());
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/', self.location.origin).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const w = wins.find((x) => new URL(x.url).origin === self.location.origin);
    if (w) { await w.focus(); try { await w.navigate(url); } catch (_) { /* andere Seite offen */ } return; }
    await self.clients.openWindow(url);
  })());
});
