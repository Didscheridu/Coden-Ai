// test/codengames.test.js – Vollständige Tests für CodenGames:
// 1) Sauber entpackte Spiele (Arena Zero, Leuchtfeuer, Mondfeger) & Bridge
// 2) Core-Logik & Coden AI Spielstatus-Kontext (<context_read topic="codengames"/>)
// 3) Backend-API: Single-Account App-Name, Stats, Freunde, Bestenliste, CodenGames-Discord, DMs, Owner-Dashboard
// 4) Supabase als Hauptdatenbank + automatisches Ausweichen auf Firebase Firestore bei Ausfall/fehlenden Tabellen
const fs = require('fs');
const http = require('http');
const path = require('path');
const vm = require('vm');
const { setup, root } = require('./helpers');
const Core = require('../shared/games-core');
const CT = require('../shared/context-tools-core');
const store = require('../server/games-store');

// Kleiner lokaler PostgREST + RPC Mock-Server, um echten Supabase-Traffic + Fallback zu prüfen
function createMockSupabase() {
  const tables = {
    cg_profiles: new Map(),
    cg_friendships: new Map(),
    cg_servers: new Map(),
    cg_channels: new Map(),
    cg_messages: new Map(),
    cg_dms: new Map()
  };
  let failMode = null; // null | 'missing_table' | '503'
  let hits = 0;

  const pkOf = (t) => (t === 'cg_profiles' ? 'uid' : 'id');
  const parseFilter = (url) => {
    const out = [];
    for (const [k, v] of url.searchParams.entries()) {
      if (['order', 'limit', 'select', 'on_conflict'].includes(k)) continue;
      if (k === 'or') out.push({ or: v });
      else if (v.startsWith('eq.')) out.push({ k, op: 'eq', val: v.slice(3) });
      else if (v === 'is.null') out.push({ k, op: 'null' });
    }
    return out;
  };
  const matchRow = (row, filters) => filters.every((f) => {
    if (f.or) {
      const inner = f.or.replace(/^\(|\)$/g, '').split(',');
      return inner.some((part) => {
        const m = part.match(/^([^.]+)\.eq\.(.+)$/);
        return m ? String(row[m[1]]) === m[2] : false;
      });
    }
    if (f.op === 'eq') return String(row[f.k]) === f.val;
    if (f.op === 'null') return row[f.k] == null;
    return true;
  });

  const server = http.createServer((req, res) => {
    hits++;
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const u = new URL(req.url, 'http://127.0.0.1');
      const json = (code, data) => {
        res.writeHead(code, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(data));
      };
      if (u.pathname.startsWith('/rest/v1/rpc/')) {
        const fn = u.pathname.slice('/rest/v1/rpc/'.length);
        const body = raw ? JSON.parse(raw) : {};
        if (fn === 'az_check_name') return json(200, { ok: true, available: true });
        if (fn === 'az_register' || fn === 'az_login') return json(200, { ok: true, name: body.p_name, token: 'sb_live_tok_' + body.p_name });
        if (fn === 'az_resume') return json(200, { ok: true, name: String(body.p_token || '').replace(/^sb_live_tok_/, '') });
        if (fn === 'az_get_progress') return json(200, { ok: true, xp: 620, skin: 'pumpkin' });
        if (fn === 'az_get_stats') return json(200, { ok: true, stats: { s: { kills: 42, bestWave: 9 } } });
        return json(200, { ok: true });
      }
      if (failMode === 'missing_table') return json(404, { code: 'PGRST205', message: 'Could not find table in schema cache' });
      if (failMode === '503') return json(503, { message: 'Service Unavailable' });

      const m = u.pathname.match(/^\/rest\/v1\/([a-z0-9_]+)$/);
      if (!m || !tables[m[1]]) return json(404, { code: 'PGRST205', message: 'Unknown table' });
      const tbl = m[1];
      const map = tables[tbl];
      const filters = parseFilter(u);

      if (req.method === 'GET') {
        const rows = [...map.values()].filter(r => matchRow(r, filters));
        return json(200, rows);
      }
      if (req.method === 'POST') {
        const row = raw ? JSON.parse(raw) : {};
        const key = String(row[pkOf(tbl)]);
        map.set(key, { ...row });
        return json(201, [row]);
      }
      if (req.method === 'PATCH') {
        const patch = raw ? JSON.parse(raw) : {};
        const updated = [];
        for (const [k, r] of map.entries()) {
          if (matchRow(r, filters)) {
            const next = { ...r, ...patch };
            map.set(k, next);
            updated.push(next);
          }
        }
        return json(200, updated);
      }
      if (req.method === 'DELETE') {
        for (const [k, r] of map.entries()) {
          if (matchRow(r, filters)) map.delete(k);
        }
        return json(200, []);
      }
      return json(405, { error: 'method not allowed' });
    });
  });

  return {
    server,
    tables,
    setFailMode: (m) => { failMode = m; },
    getHits: () => hits,
    resetHits: () => { hits = 0; }
  };
}

(async () => {
  const { token, call, chk, finish } = await setup();

  // ---------- 1. Entpackte Spiele & Assets prüfen ----------
  for (const rel of [
    'games/coden-bridge.js', 'games/flight-physics.js', 'games/vendor/three.min.js', 'games/vendor/GLTFLoader.js', 'games/vendor/SkeletonUtils.js',
    'games/thumbs/arena.webp', 'games/thumbs/fish.webp', 'games/thumbs/moon.webp', 'games/thumbs/west.webp', 'games/thumbs/flight.webp',
    'games/assets/west/horse.glb', 'games/assets/west/cowboy.glb', 'games/assets/west/cowgirl.glb', 'games/assets/west/char_anims.glb', 'games/assets/west/saloon.glb',
    'games/assets/west/revolver.glb', 'games/assets/west/ferry.glb', 'games/assets/west/bell_tower.glb', 'games/assets/west/stable.glb',
    'games/assets/west/dog.glb', 'games/assets/west/snake.glb', 'games/assets/west/mill.glb',
    'games/assets/flight/jet-f22.glb', 'games/assets/flight/jet-f16.glb', 'games/assets/flight/plane-widebody.glb', 'games/assets/flight/plane-jet.glb', 'games/assets/flight/plane-prop.glb'
  ]) {
    const p = path.join(root, rel);
    chk(`Asset vorhanden: ${rel}`, fs.existsSync(p) && fs.statSync(p).size > 500, true);
  }
  for (const g of ['arena', 'fish', 'moon', 'west', 'flight']) {
    const html = fs.readFileSync(path.join(root, `games/${g}.html`), 'utf8');
    const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)].filter(m => m[1].trim().length > 0);
    let parsedOk = scripts.length > 0;
    try { scripts.forEach((m, i) => new vm.Script(m[1], { filename: `${g}#${i}` })); } catch (_) { parsedOk = false; }
    const needsSupa = g !== 'flight';
    chk(`Spiel ${g}.html: valide JS-Syntax & Bridge + Three.js`, parsedOk && html.includes('./coden-bridge.js') && html.includes('./vendor/three.min.js') && (!needsSupa || html.includes('qirskbwoulmlijffidys.supabase.co')), true);
  }

  // ---------- 2. Core & Kontext-Werkzeug für Coden AI ----------
  chk('App-Name gültig', Core.validateAppName('Pixel_Fuchs99').ok, true);
  chk('App-Name zu kurz abgelehnt', Core.validateAppName('ab').ok, false);
  chk('App-Name reserviert abgelehnt', Core.validateAppName('Admin').ok, false);
  const merged = Core.mergeStats({ arena: { kills: 15, bestWave: 6 } }, { arena: { kills: 10, bestWave: 8, xp: 520 }, fish: { caught: 7, earned: 120 }, west: { chapter: 3, money: 240, honor: 45, hunted: 6, perfectPelts: 2 }, flight: { missions: 4, kills: 9, landings: 6, bestScore: 1450 } });
  chk('Stats-Merge behält Maximum (kills)', merged.arena.kills, 15);
  chk('Stats-Merge übernimmt neuen Rekord (bestWave)', merged.arena.bestWave, 8);
  chk('Stats-Merge übernimmt Abendrot 1899 Werte', merged.west.chapter === 3 && merged.west.honor === 45 && merged.west.perfectPelts === 2, true);
  chk('Stats-Merge übernimmt Wolkenbrecher Werte', merged.flight.missions === 4 && merged.flight.kills === 9 && merged.flight.landings === 6, true);
  chk('Level-Berechnung aus XP', Core.computeLevel(520).level, 3);
  chk('Spielstatus-Erkennung (mentionsGames)', Core.mentionsGames('Wie ist mein Spielstatus in Arena Zero?') && Core.mentionsGames('Wie weit bin ich in Abendrot 1899?') && Core.mentionsGames('Wie gut bin ich in Wolkenbrecher?'), true);
  chk('context_read erkennt codengames & deutsche Aliase', CT.parse('<context_read topic="spielstatus"/> <context_read topic="leuchtfeuer"/> <context_read topic="abendrot"/> <context_read topic="wolkenbrecher"/>').map(x => x.topic), ['codengames']);
  chk('context_read Katalog enthält gamesRef Hinweis', CT.catalog({ codengames: true }, { gamesRef: true }).includes('<context_read topic="codengames"/>'), true);

  // ---------- 3. Frontend-Einbindung prüfen ----------
  const idxHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const cgCss = fs.readFileSync(path.join(root, 'css/codengames.css'), 'utf8');
  const layoutJs = fs.readFileSync(path.join(root, 'js/layout.js'), 'utf8');
  chk('index.html hat CodenGames Sidebar-Tab, CSS & Core-Script', idxHtml.includes('id="open-games-btn"') && idxHtml.includes('css/codengames.css') && idxHtml.includes('shared/games-core.js'), true);
  chk('layout.js registriert games-Route & Pop-up', layoutJs.includes("Router.register('games', GamesView)") && layoutJs.includes('mountGamesWelcomePopup()'), true);
  chk('CSS blendet Sidebar aus & füllt 100% Bildschirm auf jeder Größe', cgCss.includes('body[data-view="games"] #main-sidebar') && cgCss.includes('max-width: none !important') && cgCss.includes('width: 100vw !important') && cgCss.includes('.cg-welcome-popup'), true);
  const bridgeJs = fs.readFileSync(path.join(root, 'games/coden-bridge.js'), 'utf8');
  chk('Bridge hat iPad-Optimierung, Anti-Lag WebGL-Scaler & Bluetooth/LAN-WebRTC Kaskade',
    bridgeJs.includes('IS_IPAD') && bridgeJs.includes('wrapWebGLRenderer') && bridgeJs.includes('navigator.bluetooth') && bridgeJs.includes('RTCPeerConnection') && bridgeJs.includes('BroadcastChannel'),
    true);

  // ---------- 4. Backend-API (Firebase-Ausweichmodus im Memory-Test) ----------
  const T = {
    anna: await token({ sub: 'uid_anna', email: 'anna@test.de', email_verified: true }),
    ben: await token({ sub: 'uid_ben', email: 'ben@test.de', email_verified: true }),
    owner: await token({ sub: 'uid_owner', email: 'admin@test.de', email_verified: true })
  };

  chk('Ohne Login -> 401', (await call('/games/me')).s, 401);
  chk('Neuer Nutzer hat noch kein Profil', (await call('/games/me', null, T.anna)).j.profile, null);

  // Einmaliger App-Name (kein separates Login!)
  const pAnna = await call('/games/me', { appName: 'AnnaStar', bio: 'Arena-Fan', avatarColor: '#3FD6B4', statusText: 'Online!' }, T.anna, 'PUT');
  chk('Anna setzt einmaligen App-Namen', pAnna.s === 200 && pAnna.j.profile.appName === 'AnnaStar' && !!pAnna.j.azToken, true);

  const dup = await call('/games/me', { appName: 'annastar' }, T.ben, 'PUT');
  chk('Doppelter App-Name (case-insensitive) -> 409', dup.s, 409);

  const pBen = await call('/games/me', { appName: 'BenMoon', avatarColor: '#FF7A2F' }, T.ben, 'PUT');
  chk('Ben setzt eigenen App-Namen', pBen.s === 200 && pBen.j.profile.appName === 'BenMoon', true);

  // Spielstatistiken speichern + Coden AI Spielstatus-Kontext abfragen
  const stRes = await call('/games/stats', {
    game: 'arena',
    stats: {
      arena: { kills: 33, deaths: 11, bestWave: 12, brWins: 2, xp: 800 },
      fish: { caught: 14, earned: 450, species: 5 },
      moon: { slots: 1, kg: 125.5, sectors: 4, launches: 2 },
      west: { chapter: 3, money: 320, honor: 40, missions: 2, hunted: 5, perfectPelts: 2, regions: 3 },
      flight: { missions: 3, kills: 7, landings: 5, bestScore: 1200, flightSec: 420 }
    }
  }, T.anna, 'POST');
  chk('Stats gespeichert (Arena, Leuchtfeuer, Mondfeger, Abendrot 1899, Wolkenbrecher)', stRes.s === 200 && stRes.j.stats.arena.kills === 33 && stRes.j.stats.fish.caught === 14 && stRes.j.stats.moon.kg === 125.5 && stRes.j.stats.west.chapter === 3 && stRes.j.stats.flight.missions === 3, true);

  const aiCtx = await call('/games/ai-context', null, T.anna);
  chk('KI-Spielstatus-Kontext enthält alle 5 Spiele & App-Name', aiCtx.s === 200 && aiCtx.j.text.includes('AnnaStar') && aiCtx.j.text.includes('33 Kills') && aiCtx.j.text.includes('14') && aiCtx.j.text.includes('125.5 kg') && aiCtx.j.text.includes('Abendrot 1899') && aiCtx.j.text.includes('Wolkenbrecher'), true);

  // Freunde & Freundschaftsanfragen
  const reqFr = await call('/games/friends/request', { appName: 'BenMoon' }, T.anna, 'POST');
  chk('Anna sendet Freundschaftsanfrage an Ben', reqFr.s === 200 && reqFr.j.status === 'pending', true);
  const benFr = await call('/games/friends', null, T.ben);
  chk('Ben sieht eingehende Anfrage', benFr.j.incoming.length === 1 && benFr.j.incoming[0].appName === 'AnnaStar', true);
  const accFr = await call('/games/friends/respond', { appName: 'AnnaStar', accept: true }, T.ben, 'POST');
  chk('Ben nimmt Anfrage an', accFr.s === 200 && accFr.j.status === 'accepted', true);
  const annaFr = await call('/games/friends', null, T.anna);
  chk('Beide sind jetzt Freunde', annaFr.j.friends.length === 1 && annaFr.j.friends[0].appName === 'BenMoon', true);

  // Bestenliste
  const lb = await call('/games/leaderboard?game=overall&scope=global', null, T.anna);
  chk('Bestenliste sortiert Anna auf Platz 1', lb.s === 200 && lb.j.leaderboard[0].appName === 'AnnaStar', true);
  const lbWest = await call('/games/leaderboard?game=west&scope=global', null, T.anna);
  chk('Bestenliste Abendrot 1899 funktioniert', lbWest.s === 200 && lbWest.j.game === 'west' && lbWest.j.leaderboard[0].appName === 'AnnaStar', true);
  const lbFlight = await call('/games/leaderboard?game=flight&scope=global', null, T.anna);
  chk('Bestenliste Wolkenbrecher funktioniert', lbFlight.s === 200 && lbFlight.j.game === 'flight' && lbFlight.j.leaderboard[0].appName === 'AnnaStar', true);

  // CodenGames Discord: Offizielle Lounge, Kanäle, Nachrichten, eigener Server & DMs
  const srvs = await call('/games/servers', null, T.anna);
  chk('Offizielle CodenGames Lounge automatisch vorhanden', srvs.s === 200 && srvs.j.servers.some(s => s.id === 'official_lounge'), true);

  const lounge = await call('/games/servers/official_lounge', null, T.anna);
  chk('Lounge hat 5 Standard-Kanäle', lounge.s === 200 && lounge.j.channels.length >= 5, true);

  const postMsg = await call('/games/channels/ch_official_arena/messages', { body: 'Wer hat Lust auf Battle Royale? Code: AB123', gameTag: 'arena' }, T.anna, 'POST');
  chk('Nachricht in #arena-zero gesendet', postMsg.s === 200 && postMsg.j.message.senderName === 'AnnaStar', true);
  const readMsg = await call('/games/channels/ch_official_arena/messages', null, T.ben);
  chk('Ben liest Annas Discord-Nachricht', readMsg.s === 200 && readMsg.j.messages.some(m => m.body.includes('AB123')), true);

  const newSrv = await call('/games/servers', { name: 'Mond-Crew', description: 'Für Mondfeger-Koop' }, T.anna, 'POST');
  chk('Anna erstellt eigenen Gaming-Server', newSrv.s === 200 && !!newSrv.j.server.inviteCode, true);
  const joinSrv = await call('/games/servers/join', { code: newSrv.j.server.inviteCode }, T.ben, 'POST');
  chk('Ben tritt per Einladungscode bei', joinSrv.s === 200 && joinSrv.j.server.id === newSrv.j.server.id, true);

  const dmSend = await call('/games/dms/BenMoon', { body: 'Hey Ben, komm Leuchtfeuer!' }, T.anna, 'POST');
  chk('Direktnachricht gesendet', dmSend.s === 200, true);
  const benSum = await call('/games/summary', null, T.ben);
  chk('Ben hat 1 ungelesene DM im Badge', benSum.j.unreadDms, 1);
  const dmRead = await call('/games/dms/AnnaStar', null, T.ben);
  chk('Ben liest DM von Anna', dmRead.s === 200 && dmRead.j.messages.length === 1, true);

  // Owner-Dashboard: Nur Owner darf alle Spielerdaten einsehen!
  chk('Normaler Nutzer bekommt 403 im Owner-Dashboard', (await call('/games/admin/overview', null, T.anna)).s, 403);
  const ov = await call('/games/admin/overview', null, T.owner);
  chk('Owner sieht alle Spielerdaten inkl. E-Mails & Stats', ov.s === 200 && ov.j.totals.players === 2 && ov.j.players.some(p => p.email === 'anna@test.de' && p.stats.arena.kills === 33), true);
  const detail = await call('/games/admin/player/uid_anna', null, T.owner);
  chk('Owner sieht Detail-Inspektor für Anna', detail.s === 200 && detail.j.player.appName === 'AnnaStar' && detail.j.friends.length === 1, true);
  const modDel = await call('/games/admin/messages/' + postMsg.j.message.id, null, T.owner, 'DELETE');
  chk('Owner kann Community-Nachricht moderieren/löschen', modDel.s === 200, true);

  // ---------- 5. Supabase-Primary + automatischer Firebase-Fallback ----------
  const mockSb = createMockSupabase();
  await new Promise(r => mockSb.server.listen(0, '127.0.0.1', r));
  const sbPort = mockSb.server.address().port;
  store.configureSupabase({ url: `http://127.0.0.1:${sbPort}`, key: 'sb_publishable_test' });

  const ownerProfile = await call('/games/me', { appName: 'OwnerBoss' }, T.owner, 'PUT');
  chk('Supabase-Primary: Profil landet primär in Supabase + Arena RPC Token',
    ownerProfile.s === 200 && ownerProfile.j.storage.activeBackend === 'supabase' && ownerProfile.j.storage.fallbackActive === false && ownerProfile.j.azToken === 'sb_live_tok_OwnerBoss' && mockSb.tables.cg_profiles.has('uid_owner'),
    true);

  const sbStats = await call('/games/me', null, T.owner);
  chk('Supabase-Primary: Remote Arena-Zero XP/Kills automatisch eingemischt',
    sbStats.s === 200 && sbStats.j.profile.stats.arena.xp >= 620 && sbStats.j.profile.stats.arena.kills >= 42,
    true);

  // Jetzt Supabase-Tabellen-Fehler simulieren -> muss automatisch auf Firebase ausweichen!
  mockSb.setFailMode('missing_table');
  const fbFallback = await call('/games/me', null, T.anna);
  chk('Supabase-Ausfall -> automatisches Fallback auf Firebase Firestore',
    fbFallback.s === 200 && fbFallback.j.profile.appName === 'AnnaStar' && fbFallback.j.storage.activeBackend === 'firebase' && fbFallback.j.storage.fallbackActive === true,
    true);

  // Supabase erholt sich -> Probe schaltet sauber zurück auf Supabase!
  mockSb.setFailMode(null);
  const probe = await call('/games/admin/probe-supabase', {}, T.owner, 'POST');
  chk('Supabase-Recovery: Probe schaltet wieder auf Supabase aktiv',
    probe.s === 200 && probe.j.storage.activeBackend === 'supabase' && probe.j.storage.fallbackActive === false,
    true);

  store.configureSupabase(null);
  mockSb.server.close();

  // ---------- 6. SpacetimeDB (https://spacetimedb.com/) + Login-Flash-Fix + Chats-Umbenennung + Lade-Animationen ----------
  const spacetime = require('../server/spacetimedb');
  const stdbCalls = [];
  const mockStdb = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      stdbCalls.push({ method: req.method, url: req.url, body: raw });
      if (req.method === 'GET' && req.url === '/v1/database/codengames/identity') {
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        return res.end('c20055aa99887766');
      }
      if (req.method === 'POST' && req.url.startsWith('/v1/database/codengames/call/')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end('{}');
      }
      if (req.method === 'POST' && req.url === '/v1/database/codengames/sql') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end('[]');
      }
      res.writeHead(404); res.end('not found');
    });
  });
  await new Promise(r => mockStdb.listen(0, '127.0.0.1', r));
  const stdbPort = mockStdb.address().port;
  spacetime.configure({ url: `http://127.0.0.1:${stdbPort}`, module: 'codengames' });

  const tCfg = await call('/games/transport-config', null, T.anna);
  chk('Transport-Config liefert SpacetimeDB Live Konfiguration',
    tCfg.s === 200 && tCfg.j.spacetimedb.configured === true && tCfg.j.spacetimedb.module === 'codengames', true);

  const stProbe = await call('/games/admin/probe-spacetimedb', {}, T.owner, 'POST');
  chk('Owner SpacetimeDB-Probe verbindet über /v1/database/:mod/identity',
    stProbe.s === 200 && stProbe.j.spacetimedb.ready === true && stProbe.j.spacetimedb.identity === 'c20055aa99887766', true);

  await call('/games/me', { appName: 'AnnaStar', statusText: 'Live über SpacetimeDB!' }, T.anna, 'PUT');
  await call('/games/channels/ch_official_arena/messages', { body: 'SpacetimeDB Live Test!', gameTag: 'arena' }, T.anna, 'POST');
  await new Promise(r => setTimeout(r, 80));
  chk('SpacetimeDB spiegelt Profil- & Chat-Updates via Reducer-Aufruf',
    stdbCalls.some(c => c.url === '/v1/database/codengames/call/upsert_profile') &&
    stdbCalls.some(c => c.url === '/v1/database/codengames/call/post_message'), true);

  const ovStdb = await call('/games/admin/overview', null, T.owner);
  chk('Owner-Dashboard enthält SpacetimeDB Modul-Quellcode & Status',
    ovStdb.s === 200 && ovStdb.j.spacetimedbModule.includes('cg_live_packets') && ovStdb.j.storage.spacetimedb.ready === true, true);

  spacetime.configure(null);
  mockStdb.close();

  const stdbModSrc = fs.readFileSync(path.join(root, 'db/spacetimedb/src/index.ts'), 'utf8');
  chk('SpacetimeDB TypeScript-Modul definiert Tabellen & Live-Reducer',
    stdbModSrc.includes('cg_profiles') && stdbModSrc.includes('cg_live_packets') && stdbModSrc.includes('send_live_packet'), true);

  const bridgeSrc = fs.readFileSync(path.join(root, 'games/coden-bridge.js'), 'utf8');
  chk('Arena Zero Login-Flash-Schutz: #sLogin sofort ausgeblendet + az_resume & #bAcct abgesichert',
    bridgeSrc.includes('#sLogin, #auth { display: none !important') &&
    bridgeSrc.includes('az_resume') &&
    bridgeSrc.includes('#bAcct') &&
    bridgeSrc.includes('v1.json.spacetimedb'), true);

  const uiJs = fs.readFileSync(path.join(root, 'js/codengames.js'), 'utf8');
  const uiCss = fs.readFileSync(path.join(root, 'css/codengames.css'), 'utf8');
  chk('UI-Umbenennung: Discord -> Chats (kein sichtbares "CodenGames Discord" mehr)',
    uiJs.includes("railBtn('discord', 'forum', 'Chats'") &&
    uiJs.includes('CodenGames Chats') &&
    !uiJs.includes('CodenGames Discord') &&
    !uiJs.includes('Gaming-Discord'), true);
  chk('Lade-Animationen vorhanden (.cg-loader, .cg-spinner, #cg-stage-loader)',
    uiJs.includes('renderLoader(') && uiJs.includes('cg-stage-loader') &&
    uiCss.includes('.cg-loader') && uiCss.includes('.cg-spinner') && uiCss.includes('@keyframes cg-spin'), true);

  // ---------- 7. 100-Spieler-Optimierung & minimale Datenbank-Speicherung (CodenGames + Coden AI) ----------
  const fullStats = Core.normalizeStats({ arena: { kills: 20, bestWave: 9, xp: 400, gren: 7, revives: 3, longest: 90 }, fish: { caught: 5 } });
  const compacted = Core.compactStats(fullStats);
  chk('compactStats spart >60 % Speicher & lässt lokale Kleinzähler (gren/revives/longest) & Nullwerte weg',
    JSON.stringify(compacted).length < JSON.stringify(fullStats).length * 0.4 &&
    compacted.arena.gren === undefined && compacted.arena.revives === undefined && compacted.arena.kills === 20 &&
    compacted.moon === undefined, true);
  const restored = Core.normalizeStats(compacted);
  chk('normalizeStats stellt aus compactStats alle Features sauber wieder her',
    restored.arena.kills === 20 && restored.arena.bestWave === 9 && restored.fish.caught === 5 && restored.moon.kg === 0, true);

  // Unveränderte Stats -> 0 DB-Writes (unchanged: true)
  const sameStats = await call('/games/stats', {
    game: 'arena',
    stats: { arena: { kills: 33, deaths: 11, bestWave: 12, brWins: 2, xp: 800 } }
  }, T.anna, 'POST');
  chk('Unveränderte Spielstatistiken lösen keinen DB-Write aus (unchanged: true)',
    sameStats.s === 200 && sameStats.j.unchanged === true, true);

  // 100-Spieler-Burst-Test gegen Mock-Supabase: Cache muss >90 % der DB-Reads abfangen!
  const burstSb = createMockSupabase();
  await new Promise(r => burstSb.server.listen(0, '127.0.0.1', r));
  store.configureSupabase({ url: `http://127.0.0.1:${burstSb.server.address().port}`, key: 'sb_publishable_burst' });
  await call('/games/me', { appName: 'BurstHero' }, T.owner, 'PUT');
  await call('/games/servers', null, T.owner); // Initialisiert offizielle Lounge einmalig
  burstSb.resetHits();
  // 25 parallele Leaderboard- + 25 parallele Chat-Abfragen (= 50 Requests) dürfen dank TTL-Cache nur <= 3 DB-Hits erzeugen!
  await Promise.all([
    ...Array.from({ length: 25 }, () => call('/games/leaderboard?game=overall&scope=global', null, T.owner)),
    ...Array.from({ length: 25 }, () => call('/games/channels/ch_official_allgemein/messages', null, T.owner))
  ]);
  const burstHits = burstSb.getHits();
  chk('100-Spieler-Cache: 50 parallele Abfragen verursachen <= 4 DB-Hits (tatsächlich: ' + burstHits + ')',
    burstHits <= 4, true);
  // Schreib-Invalidierung prüfen: neue Nachricht muss sofort sichtbar sein!
  await call('/games/channels/ch_official_allgemein/messages', { body: 'Sofort sichtbar nach Cache-Bust!' }, T.owner, 'POST');
  const afterPost = await call('/games/channels/ch_official_allgemein/messages', null, T.owner);
  chk('Cache-Invalidierung: neue Chat-Nachricht sofort sichtbar',
    afterPost.s === 200 && afterPost.j.messages.some(m => m.body.includes('Cache-Bust')), true);
  store.configureSupabase(null);
  burstSb.server.close();

  // SpacetimeDB Bounded-Slot & Bridge Cloud-Shaping prüfen
  chk('SpacetimeDB Modul nutzt gebundene O(1) slot_key Updates (kein unbegrenztes autoInc-Wachstum)',
    stdbModSrc.includes('slot_key: t.string().primaryKey()') && !stdbModSrc.includes('autoInc'), true);
  chk('Bridge drosselt Cloud-Positions-Pakete (sendCloudShaped), Arena-RPCs & 90s-Stats-Sync',
    bridgeSrc.includes('sendCloudShaped') && bridgeSrc.includes('HIGH_FREQ_TYPES') &&
    bridgeSrc.includes('azPendingRemoteSave') && bridgeSrc.includes('90000'), true);

  // Coden AI Delta-Sync & gerätelokale Einstellungen (PUT /api/data)
  const fullPut = await call('/data', {
    sessions: [
      { id: 'c1', title: 'Mathe', messages: [{ text: '2+2?', isUser: true }] },
      { id: 'c2', title: 'Physik', messages: [{ text: 'F=m*a', isUser: true }] }
    ],
    settings: { userName: 'Anna', fontSize: 16, tourDone: true, dictationMode: 'fast', sidebarCollapsed: true, codengamesPerf: 'fast' }
  }, T.anna, 'PUT');
  chk('Coden AI /api/data: Initial-Sync speichert 2 Chats', fullPut.s === 200 && fullPut.j.written === 2, true);
  const unchangedPut = await call('/data', {
    sessions: [
      { id: 'c1', title: 'Mathe', messages: [{ text: '2+2?', isUser: true }] },
      { id: 'c2', title: 'Physik', messages: [{ text: 'F=m*a', isUser: true }] }
    ],
    settings: { userName: 'Anna', fontSize: 16 }
  }, T.anna, 'PUT');
  chk('Coden AI /api/data: Unveränderte Chats verursachen 0 Firestore-Writes', unchangedPut.s === 200 && unchangedPut.j.written === 0, true);
  const deltaPut = await call('/data', {
    delta: true,
    upsertSessions: [{ id: 'c1', title: 'Mathe', messages: [{ text: '2+2?', isUser: true }, { text: '4', isUser: false }], orderIndex: 0 }],
    deleteIds: [],
    sessionOrder: ['c1', 'c2']
  }, T.anna, 'PUT');
  chk('Coden AI /api/data Delta-Sync: Schreibt nur 1 geänderten Chat', deltaPut.s === 200 && deltaPut.j.delta === true && deltaPut.j.written === 1, true);
  const readData = await call('/data', null, T.anna);
  chk('Coden AI /api/data: Beide Chats erhalten & gerätelokale Settings nicht in DB',
    readData.s === 200 && readData.j.sessions.length === 2 &&
    readData.j.sessions.find(s => s.id === 'c1').messages.length === 2 &&
    readData.j.settings.userName === 'Anna' &&
    readData.j.settings.tourDone === undefined &&
    readData.j.settings.sidebarCollapsed === undefined &&
    readData.j.settings.dictationMode === undefined, true);

  // ---------- 8. Owner-Tab: Alle Coden-Nutzer sehen & Bannen / Entbannen ----------
  // Alle drei Nutzer über /me registrieren
  await call('/me', null, T.anna);
  await call('/me', null, T.ben);
  await call('/me', null, T.owner);

  chk('Normaler Nutzer bekommt 403 bei /api/admin/users', (await call('/admin/users', null, T.anna)).s, 403);
  const allUsers = await call('/admin/users?refresh=1', null, T.owner);
  chk('Owner sieht alle Coden-Nutzer inkl. Anna, Ben & Owner',
    allUsers.s === 200 && allUsers.j.totals.total >= 3 &&
    allUsers.j.users.some(u => u.uid === 'uid_anna' && u.email === 'anna@test.de') &&
    allUsers.j.users.some(u => u.uid === 'uid_ben' && u.email === 'ben@test.de'), true);

  chk('Owner kann sich nicht selbst bannen (400)', (await call('/admin/users/uid_owner/ban', { reason: 'test' }, T.owner, 'POST')).s, 400);
  const banRes = await call('/admin/users/uid_ben/ban', { reason: 'Spam im Chat', email: 'ben@test.de' }, T.owner, 'POST');
  chk('Owner bannt Nutzer Ben erfolgreich', banRes.s === 200 && banRes.j.ok === true, true);

  // Gebannter Nutzer wird überall sofort mit 403 + banned:true blockiert (Coden AI & CodenGames)
  const benMe = await call('/me', null, T.ben);
  const benGames = await call('/games/me', null, T.ben);
  chk('Gebannter Nutzer wird auf /api/me & /api/games/me sofort mit 403 gesperrt',
    benMe.s === 403 && benMe.j.banned === true && benMe.j.error.includes('Spam im Chat') &&
    benGames.s === 403 && benGames.j.banned === true, true);

  const afterBanList = await call('/admin/users?refresh=1', null, T.owner);
  chk('Owner-Nutzerliste zeigt Ben als gebannt mit Grund',
    afterBanList.s === 200 && afterBanList.j.totals.banned === 1 &&
    afterBanList.j.users.some(u => u.uid === 'uid_ben' && u.banned === true && u.banReason === 'Spam im Chat'), true);

  // Entbannen stellt Zugriff sofort wieder her
  const unbanRes = await call('/admin/users/uid_ben/ban', null, T.owner, 'DELETE');
  chk('Owner entbannt Ben erfolgreich', unbanRes.s === 200 && unbanRes.j.ok === true, true);
  const benBack = await call('/me', null, T.ben);
  chk('Entbannter Nutzer kann Coden sofort wieder nutzen (200)', benBack.s === 200, true);

  // Frontend-Verdrahtung des Owner-Tabs prüfen
  const ownIdxHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const ownLayJs = fs.readFileSync(path.join(root, 'js/layout.js'), 'utf8');
  chk('Owner-Tab (#/owner) in Sidebar & Layout registriert + nur für Owner sichtbar',
    ownIdxHtml.includes('id="open-owner-btn"') && ownIdxHtml.includes('sb-owner-only') &&
    ownLayJs.includes("Router.register('owner', OwnerView)") &&
    fs.existsSync(path.join(root, 'js/owner.js')), true);

  await finish();
})();

