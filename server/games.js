// server/games.js – CodenGames Backend-API:
// - Einmaliger App-Name (nutzt direkt den angemeldeten Coden-Account, kein zweites Login)
// - Spielstatistiken (Arena Zero, Leuchtfeuer, Mondfeger) & KI-Abfrage für Coden
// - Freunde, Freundschaftsanfragen, Spielerprofile & Bestenlisten
// - CodenGames Discord (Server, Kanäle, Live-Chat, Direktnachrichten)
// - Owner-Dashboard (alle Spielerdaten, Statistiken, Datenbank-Status, Moderation)
// Primäre Datenbank: Supabase (server/games-store.js), Ausweich-Datenbank: Firebase Firestore.
const crypto = require('crypto');
const express = require('express');
const db = require('./db');
const store = require('./games-store');
const spacetime = require('./spacetimedb');
const Core = require('../shared/games-core');
const { rateLimit } = require('./rateLimit');
const { wrapRouter } = require('./util');

const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const CHANNEL_RE = (v) => String(v || '').toLowerCase().trim().replace(/[^a-z0-9äöüß-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28);
const bad = (res, status, error) => res.status(status).json({ error });
const isOnline = (lastSeen) => {
  if (!lastSeen) return false;
  const ts = Date.parse(lastSeen);
  return Number.isFinite(ts) && (Date.now() - ts) < 150_000;
};
const randId = (prefix) => `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
const randInvite = () => crypto.randomBytes(5).toString('hex').slice(0, 8);

function publicProfile(p) {
  if (!p) return null;
  const ov = store.getPresenceOverlay ? store.getPresenceOverlay(p.uid) : null;
  const lastSeen = ov && String(ov.lastSeen) > String(p.lastSeen || '') ? ov.lastSeen : p.lastSeen;
  const currentGame = ov && ov.currentGame !== undefined ? ov.currentGame : (p.currentGame || '');
  const lvl = Core.computeLevel(p.stats?.arena?.xp || 0);
  return {
    appName: p.appName,
    bio: p.bio || '',
    avatarColor: p.avatarColor || '#3B82F6',
    statusText: p.statusText || '',
    currentGame,
    online: isOnline(lastSeen),
    lastSeen,
    createdAt: p.createdAt,
    level: lvl.level,
    totalScore: Core.totalScoreOf(p.stats),
    stats: Core.normalizeStats(p.stats)
  };
}

function gamesRouter({ requireAuth, requireOwner }) {
  const r = wrapRouter(express.Router());
  r.use(requireAuth);

  async function loadMyProfile(req, touchPresence = true) {
    const p = await store.getProfileByUid(req.user.uid);
    if (p && touchPresence) {
      // Live-Online-Status immer sofort im RAM merken (0 DB-Writes);
      // erst nach 5 Minuten einmalig in Supabase/Firestore persistieren -> ~90 % weniger DB-Schreibzugriffe!
      const ov = store.touchPresenceMemory(req.user.uid);
      const lastDb = Math.max(p.lastSeen ? Date.parse(p.lastSeen) : 0, ov?.dbAt || 0);
      if (!lastDb || Date.now() - lastDb > 300_000) {
        p.lastSeen = db.nowIso();
        p.updatedAt = p.lastSeen;
        store.touchPresenceMemory(req.user.uid, undefined, true);
        store.saveProfile(p).catch(() => {});
      }
    }
    return p;
  }

  async function needProfile(req, res, next) {
    const p = await loadMyProfile(req, true);
    if (!p) return bad(res, 409, 'Bitte wähle zuerst deinen CodenGames App-Namen.');
    req.gameProfile = p;
    next();
  }

  // ---------- Status & Zusammenfassung ----------
  r.get('/summary', async (req, res) => {
    const p = await loadMyProfile(req, false);
    if (!p) {
      return res.json({
        hasProfile: false,
        appName: null,
        incomingRequests: 0,
        unreadDms: 0,
        storage: store.getStorageStatus()
      });
    }
    const [frs, dms] = await Promise.all([
      store.listFriendshipsForUser(req.user.uid).catch(() => []),
      store.listDmsForUser(req.user.uid).catch(() => [])
    ]);
    const incomingRequests = frs.filter(f => f.addresseeUid === req.user.uid && f.status === 'pending').length;
    const unreadDms = dms.filter(m => m.recipientUid === req.user.uid && !m.readAt).length;
    res.json({
      hasProfile: true,
      appName: p.appName,
      incomingRequests,
      unreadDms,
      storage: store.getStorageStatus()
    });
  });

  r.get('/transport-config', (req, res) => {
    res.json({
      spacetimedb: spacetime.getPublicConfig(),
      supabase: { url: store.DEFAULT_SB_URL }
    });
  });

  // ---------- Eigenes Profil & automatisches Single-Account-Login ----------
  r.get('/me', async (req, res) => {
    let p = await loadMyProfile(req, true);
    if (!p) {
      return res.json({
        profile: null,
        azToken: null,
        isOwner: !!req.user.isOwner,
        spacetimedb: spacetime.getPublicConfig(),
        storage: store.getStorageStatus()
      });
    }
    // Arena-Zero-Sitzung automatisch im Hintergrund aktuell halten (kein separates Login!)
    let azToken = p.azToken;
    if (!azToken || azToken.startsWith('cg_local_')) {
      const synced = await store.syncArenaSession(req.user.uid, p.appName, azToken).catch(() => null);
      if (synced && synced.token && synced.token !== azToken) {
        azToken = synced.token;
        p.azToken = azToken;
        p.updatedAt = db.nowIso();
        await store.saveProfile(p).catch(() => {});
      }
    }
    const [frs, dms] = await Promise.all([
      store.listFriendshipsForUser(req.user.uid).catch(() => []),
      store.listDmsForUser(req.user.uid).catch(() => [])
    ]);
    res.json({
      profile: publicProfile(p),
      azToken: azToken || `cg_local_${p.appName.toLowerCase()}`,
      isOwner: !!req.user.isOwner,
      incomingRequests: frs.filter(f => f.addresseeUid === req.user.uid && f.status === 'pending').length,
      unreadDms: dms.filter(m => m.recipientUid === req.user.uid && !m.readAt).length,
      spacetimedb: spacetime.getPublicConfig(),
      storage: store.getStorageStatus()
    });
  });

  r.put('/me', rateLimit('games-profile', 15, 300), async (req, res) => {
    const existing = await store.getProfileByUid(req.user.uid);
    const rawName = req.body?.appName !== undefined ? req.body.appName : existing?.appName;
    const check = Core.validateAppName(rawName);
    if (!check.ok) return bad(res, 400, check.error);

    const bio = String(req.body?.bio !== undefined ? req.body.bio : (existing?.bio || '')).trim().slice(0, 180);
    const statusText = String(req.body?.statusText !== undefined ? req.body.statusText : (existing?.statusText || '')).trim().slice(0, 80);
    const avatarColor = COLOR_RE.test(req.body?.avatarColor || '')
      ? req.body.avatarColor
      : (existing?.avatarColor || Core.AVATAR_COLORS[0]);

    const nameChanged = !existing || existing.appNameLower !== check.lower;
    if (nameChanged) {
      const taken = await store.getProfileByAppName(check.name);
      if (taken && taken.uid !== req.user.uid) {
        return bad(res, 409, 'Dieser App-Name ist schon vergeben. Wähle bitte einen anderen.');
      }
      // Auch gegen bestehende Arena-Zero-Konten auf Supabase prüfen
      const azCheck = await store.checkArenaNameAvailable(check.name);
      if (azCheck.checked && !azCheck.available) {
        // Prüfen, ob es bereits unser eigenes deterministisches Konto ist
        const tryOwn = await store.syncArenaSession(req.user.uid, check.name, existing?.azToken || '');
        if (!tryOwn.synced) {
          return bad(res, 409, 'Dieser App-Name ist in Arena Zero bereits vergeben.');
        }
      }
    }

    const synced = await store.syncArenaSession(req.user.uid, check.name, nameChanged ? '' : (existing?.azToken || ''));
    const now = db.nowIso();
    let mergedStats = existing?.stats ? Core.normalizeStats(existing.stats) : Core.emptyStats();
    if (synced.token && !synced.token.startsWith('cg_local_')) {
      const remoteArena = await store.pullArenaRemoteStats(synced.token).catch(() => null);
      if (remoteArena) {
        mergedStats = Core.mergeStats(mergedStats, { arena: remoteArena, updatedAt: now });
      }
    }

    const nextProfile = {
      uid: req.user.uid,
      email: req.user.email || existing?.email || '',
      appName: check.name,
      appNameLower: check.lower,
      bio,
      avatarColor,
      statusText,
      currentGame: existing?.currentGame || '',
      azToken: synced.token || existing?.azToken || `cg_local_${check.lower}`,
      stats: mergedStats,
      createdAt: existing?.createdAt || now,
      lastSeen: now,
      updatedAt: now
    };

    try {
      const saved = await store.saveProfile(nextProfile);
      await store.ensureOfficialServer().catch(() => {});
      res.json({
        profile: publicProfile(saved),
        azToken: saved.azToken,
        isOwner: !!req.user.isOwner,
        storage: store.getStorageStatus()
      });
    } catch (e) {
      if (e?.isConflict) return bad(res, 409, 'Dieser App-Name ist schon vergeben.');
      throw e;
    }
  });

  // ---------- Präsenz & Statistiken ----------
  r.post('/presence', needProfile, rateLimit('games-presence', 60, 60), async (req, res) => {
    const rawGame = String(req.body?.game || '').trim().toLowerCase();
    const game = Core.GAME_MAP[rawGame] ? rawGame : '';
    const p = req.gameProfile;
    const prevOv = store.getPresenceOverlay(req.user.uid);
    const prevGame = prevOv ? prevOv.currentGame : (p.currentGame || '');
    // Präsenz sofort im RAM aktualisieren (sofort sichtbar für Freunde & Chats ohne DB-Last)
    store.touchPresenceMemory(req.user.uid, game);
    const shouldWriteDb = (game !== prevGame) && (!!game || !prevOv?.dbAt || (Date.now() - prevOv.dbAt) > 60_000);
    if (shouldWriteDb) {
      p.currentGame = game;
      p.lastSeen = db.nowIso();
      p.updatedAt = p.lastSeen;
      if (game) p.stats = Core.mergeStats(p.stats, { lastGame: game, updatedAt: p.lastSeen });
      await store.saveProfile(p);
    }
    res.json({ ok: true, currentGame: game });
  });

  r.post('/stats', needProfile, rateLimit('games-stats', 45, 60), async (req, res) => {
    const p = req.gameProfile;
    const body = req.body || {};
    const game = Core.GAME_MAP[body.game] ? body.game : '';
    const incoming = body.stats && typeof body.stats === 'object' ? body.stats : body;
    const now = db.nowIso();

    const beforeSig = Core.statsSignature(p.stats);
    let nextStats = Core.mergeStats(p.stats, {
      ...incoming,
      lastGame: game || incoming.lastGame || p.stats?.lastGame || '',
      updatedAt: now
    });

    // Arena-Zero-Serverdaten nur abrufen, wenn tatsächlich Arena Zero oder ein Vollabgleich läuft
    if ((game === 'arena' || !game) && p.azToken && !p.azToken.startsWith('cg_local_')) {
      const remoteArena = await store.pullArenaRemoteStats(p.azToken).catch(() => null);
      if (remoteArena) {
        nextStats = Core.mergeStats(nextStats, { arena: remoteArena, updatedAt: now });
      }
    }

    const afterSig = Core.statsSignature(nextStats);
    const gameChanged = !!(game && p.currentGame !== game);
    if (beforeSig === afterSig && !gameChanged) {
      // Nichts Wesentliches geändert -> 0 Datenbank-Schreibzugriffe!
      store.touchPresenceMemory(req.user.uid, game || undefined);
      return res.json({ ok: true, unchanged: true, stats: p.stats, profile: publicProfile(p), storage: store.getStorageStatus() });
    }

    p.stats = nextStats;
    p.lastSeen = now;
    p.updatedAt = now;
    if (game) p.currentGame = game;
    const saved = await store.saveProfile(p);
    res.json({ ok: true, stats: saved.stats, profile: publicProfile(saved), storage: store.getStorageStatus() });
  });

  // ---------- KI-Kontext für Fragen an Coden über den Spielstatus ----------
  r.get('/ai-context', async (req, res) => {
    const p = await loadMyProfile(req, false);
    const storage = store.getStorageStatus();
    if (!p) {
      return res.json({
        hasProfile: false,
        text: Core.formatStatsForAI(null, { storageBackend: storage.activeBackend }),
        storage
      });
    }
    // Live Arena-Zero-Stats nachziehen falls verbunden
    if (p.azToken && !p.azToken.startsWith('cg_local_')) {
      const remoteArena = await store.pullArenaRemoteStats(p.azToken).catch(() => null);
      if (remoteArena) {
        p.stats = Core.mergeStats(p.stats, { arena: remoteArena, updatedAt: db.nowIso() });
        store.saveProfile(p).catch(() => {});
      }
    }
    const [allProfiles, frs, servers] = await Promise.all([
      store.listAllProfiles().catch(() => [p]),
      store.listFriendshipsForUser(req.user.uid).catch(() => []),
      store.listAllServers().catch(() => [])
    ]);
    const byUid = new Map(allProfiles.map(x => [x.uid, x]));
    const friends = frs
      .filter(f => f.status === 'accepted')
      .map(f => byUid.get(f.requesterUid === req.user.uid ? f.addresseeUid : f.requesterUid))
      .filter(Boolean)
      .map(publicProfile);
    const lb = Core.sortLeaderboard(allProfiles.map(publicProfile), 'overall');
    const myRank = lb.find(x => x.appName.toLowerCase() === p.appNameLower)?.rank || null;
    const myServers = servers.filter(s => s.isOfficial || s.memberUids.includes(req.user.uid));
    const text = Core.formatStatsForAI(publicProfile(p), {
      friends,
      rank: myRank,
      totalPlayers: allProfiles.length,
      servers: myServers,
      storageBackend: storage.activeBackend
    });
    res.json({
      hasProfile: true,
      profile: publicProfile(p),
      rank: myRank,
      totalPlayers: allProfiles.length,
      friendsCount: friends.length,
      onlineFriends: friends.filter(f => f.online).length,
      text,
      storage
    });
  });

  // ---------- Spielersuche, Profile & Bestenliste ----------
  r.get('/players/search', needProfile, rateLimit('games-search', 40, 60), async (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const [all, frs] = await Promise.all([
      store.listAllProfiles(),
      store.listFriendshipsForUser(req.user.uid)
    ]);
    const relMap = new Map();
    for (const f of frs) {
      const peer = f.requesterUid === req.user.uid ? f.addresseeUid : f.requesterUid;
      relMap.set(peer, f.status === 'accepted' ? 'friend' : (f.requesterUid === req.user.uid ? 'outgoing' : 'incoming'));
    }
    const filtered = all
      .filter(p => !q || p.appNameLower.includes(q) || p.bio.toLowerCase().includes(q))
      .slice(0, 30)
      .map(p => ({
        ...publicProfile(p),
        relation: p.uid === req.user.uid ? 'self' : (relMap.get(p.uid) || 'none')
      }));
    res.json({ players: filtered });
  });

  r.get('/players/:appName', needProfile, async (req, res) => {
    const p = await store.getProfileByAppName(req.params.appName);
    if (!p) return bad(res, 404, 'Spieler nicht gefunden.');
    let relation = 'none';
    if (p.uid === req.user.uid) relation = 'self';
    else {
      const f = await store.getFriendship(req.user.uid, p.uid);
      if (f) relation = f.status === 'accepted' ? 'friend' : (f.requesterUid === req.user.uid ? 'outgoing' : 'incoming');
    }
    res.json({ player: { ...publicProfile(p), relation } });
  });

  r.get('/leaderboard', needProfile, async (req, res) => {
    const game = ['overall', 'arena', 'fish', 'moon', 'west', 'flight'].includes(req.query.game) ? req.query.game : 'overall';
    const scope = req.query.scope === 'friends' ? 'friends' : 'global';
    const [all, frs] = await Promise.all([
      store.listAllProfiles(),
      scope === 'friends' ? store.listFriendshipsForUser(req.user.uid) : Promise.resolve([])
    ]);
    let pool = all;
    if (scope === 'friends') {
      const allowed = new Set([req.user.uid]);
      for (const f of frs) {
        if (f.status === 'accepted') {
          allowed.add(f.requesterUid);
          allowed.add(f.addresseeUid);
        }
      }
      pool = all.filter(p => allowed.has(p.uid));
    }
    const rows = Core.sortLeaderboard(pool.map(publicProfile), game).slice(0, 50);
    res.json({ game, scope, leaderboard: rows, storage: store.getStorageStatus() });
  });

  // ---------- Freunde ----------
  r.get('/friends', needProfile, async (req, res) => {
    const [frs, allProfiles] = await Promise.all([
      store.listFriendshipsForUser(req.user.uid),
      store.listAllProfiles()
    ]);
    const byUid = new Map(allProfiles.map(p => [p.uid, p]));
    const friends = [];
    const incoming = [];
    const outgoing = [];
    for (const f of frs) {
      const peerUid = f.requesterUid === req.user.uid ? f.addresseeUid : f.requesterUid;
      const peer = byUid.get(peerUid);
      if (!peer) continue;
      const item = { ...publicProfile(peer), since: f.updatedAt || f.createdAt };
      if (f.status === 'accepted') friends.push(item);
      else if (f.addresseeUid === req.user.uid) incoming.push(item);
      else outgoing.push(item);
    }
    friends.sort((a, b) => Number(b.online) - Number(a.online) || a.appName.localeCompare(b.appName));
    res.json({ friends, incoming, outgoing });
  });

  r.post('/friends/request', needProfile, rateLimit('games-fr-req', 25, 300), async (req, res) => {
    const target = await store.getProfileByAppName(req.body?.appName);
    if (!target) return bad(res, 404, 'Diesen App-Namen gibt es in CodenGames nicht.');
    if (target.uid === req.user.uid) return bad(res, 400, 'Du kannst dir nicht selbst eine Anfrage schicken.');

    const existing = await store.getFriendship(req.user.uid, target.uid);
    const now = db.nowIso();
    if (existing) {
      if (existing.status === 'accepted') return res.json({ ok: true, status: 'accepted' });
      // Falls der andere schon angefragt hat → direkt annehmen!
      if (existing.addresseeUid === req.user.uid) {
        await store.saveFriendship({ ...existing, status: 'accepted', updatedAt: now });
        return res.json({ ok: true, status: 'accepted' });
      }
      return res.json({ ok: true, status: 'pending' });
    }
    await store.saveFriendship({
      id: store.pairKeyOf(req.user.uid, target.uid),
      requesterUid: req.user.uid,
      addresseeUid: target.uid,
      status: 'pending',
      createdAt: now,
      updatedAt: now
    });
    res.json({ ok: true, status: 'pending' });
  });

  r.post('/friends/respond', needProfile, rateLimit('games-fr-resp', 30, 300), async (req, res) => {
    const target = await store.getProfileByAppName(req.body?.appName);
    if (!target) return bad(res, 404, 'Spieler nicht gefunden.');
    const accept = req.body?.accept === true;
    const existing = await store.getFriendship(req.user.uid, target.uid);
    if (!existing || existing.status !== 'pending' || existing.addresseeUid !== req.user.uid) {
      return bad(res, 404, 'Keine offene Freundschaftsanfrage gefunden.');
    }
    if (!accept) {
      await store.deleteFriendship(req.user.uid, target.uid);
      return res.json({ ok: true, status: 'declined' });
    }
    await store.saveFriendship({ ...existing, status: 'accepted', updatedAt: db.nowIso() });
    res.json({ ok: true, status: 'accepted' });
  });

  r.delete('/friends/:appName', needProfile, async (req, res) => {
    const target = await store.getProfileByAppName(req.params.appName);
    if (!target) return bad(res, 404, 'Spieler nicht gefunden.');
    await store.deleteFriendship(req.user.uid, target.uid);
    res.json({ ok: true });
  });

  // ---------- CodenGames Discord (Server, Kanäle, Nachrichten) ----------
  r.get('/servers', needProfile, async (req, res) => {
    await store.ensureOfficialServer();
    const all = await store.listAllServers();
    const mine = all.filter(s => s.isOfficial || s.memberUids.includes(req.user.uid) || s.ownerUid === req.user.uid);
    res.json({
      servers: mine.map(s => ({
        id: s.id,
        name: s.name,
        icon: s.icon,
        color: s.color,
        description: s.description,
        isOfficial: s.isOfficial,
        isOwner: s.ownerUid === req.user.uid,
        inviteCode: s.inviteCode,
        memberCount: s.isOfficial ? null : s.memberUids.length
      }))
    });
  });

  r.post('/servers', needProfile, rateLimit('games-srv-create', 10, 600), async (req, res) => {
    const name = String(req.body?.name || '').trim().slice(0, 36);
    if (name.length < 2) return bad(res, 400, 'Servername: mindestens 2 Zeichen.');
    const description = String(req.body?.description || '').trim().slice(0, 140);
    const color = COLOR_RE.test(req.body?.color || '') ? req.body.color : '#3B82F6';
    const icon = /^[a-z0-9_]{2,32}$/.test(req.body?.icon || '') ? req.body.icon : 'sports_esports';
    const now = db.nowIso();
    const id = randId('srv');
    const inviteCode = randInvite();
    const srv = await store.saveServer({
      id, name, icon, color, description,
      ownerUid: req.user.uid,
      inviteCode,
      isOfficial: false,
      memberUids: [req.user.uid],
      createdAt: now
    });
    const ch = await store.saveChannel({
      id: randId('ch'),
      serverId: id,
      name: 'allgemein',
      topic: `Willkommen auf ${name}!`,
      kind: 'text',
      createdAt: now
    });
    res.json({ server: { ...srv, isOwner: true }, defaultChannel: ch });
  });

  r.post('/servers/join', needProfile, rateLimit('games-srv-join', 20, 300), async (req, res) => {
    await store.ensureOfficialServer();
    const code = String(req.body?.code || '').trim().toLowerCase();
    if (!code) return bad(res, 400, 'Bitte gib einen Einladungscode ein.');
    const srv = await store.getServerByInvite(code);
    if (!srv) return bad(res, 404, 'Einladungscode nicht gefunden.');
    if (!srv.isOfficial && !srv.memberUids.includes(req.user.uid)) {
      srv.memberUids = [...srv.memberUids, req.user.uid];
      await store.saveServer(srv);
    }
    res.json({ server: { ...srv, isOwner: srv.ownerUid === req.user.uid } });
  });

  r.get('/servers/:id', needProfile, async (req, res) => {
    if (req.params.id === store.OFFICIAL_SERVER_ID) await store.ensureOfficialServer();
    const srv = await store.getServerById(req.params.id);
    if (!srv) return bad(res, 404, 'Server nicht gefunden.');
    if (!srv.isOfficial && !srv.memberUids.includes(req.user.uid) && srv.ownerUid !== req.user.uid && !req.user.isOwner) {
      return bad(res, 403, 'Du bist kein Mitglied dieses Servers.');
    }
    const [channels, allProfiles] = await Promise.all([
      store.listChannels(srv.id),
      store.listAllProfiles()
    ]);
    const members = (srv.isOfficial ? allProfiles : allProfiles.filter(p => srv.memberUids.includes(p.uid)))
      .map(p => ({
        ...publicProfile(p),
        isServerOwner: p.uid === srv.ownerUid
      }))
      .sort((a, b) => Number(b.online) - Number(a.online) || a.appName.localeCompare(b.appName));
    res.json({
      server: {
        id: srv.id,
        name: srv.name,
        icon: srv.icon,
        color: srv.color,
        description: srv.description,
        isOfficial: srv.isOfficial,
        isOwner: srv.ownerUid === req.user.uid,
        inviteCode: srv.inviteCode
      },
      channels,
      members
    });
  });

  r.post('/servers/:id/channels', needProfile, rateLimit('games-ch-create', 15, 300), async (req, res) => {
    const srv = await store.getServerById(req.params.id);
    if (!srv) return bad(res, 404, 'Server nicht gefunden.');
    if (srv.ownerUid !== req.user.uid && !req.user.isOwner) {
      return bad(res, 403, 'Nur der Server-Besitzer darf neue Kanäle anlegen.');
    }
    const name = CHANNEL_RE(req.body?.name);
    if (name.length < 2) return bad(res, 400, 'Kanalname: mindestens 2 Zeichen.');
    const topic = String(req.body?.topic || '').trim().slice(0, 140);
    const existing = await store.listChannels(srv.id);
    if (existing.length >= 20) return bad(res, 400, 'Höchstens 20 Kanäle pro Server.');
    if (existing.some(c => c.name === name)) return bad(res, 409, 'Diesen Kanal gibt es schon.');
    const ch = await store.saveChannel({
      id: randId('ch'),
      serverId: srv.id,
      name,
      topic,
      kind: 'text',
      createdAt: db.nowIso()
    });
    res.json({ channel: ch });
  });

  r.get('/channels/:channelId/messages', needProfile, async (req, res) => {
    if (req.params.channelId.startsWith('ch_official_')) await store.ensureOfficialServer();
    const ch = await store.getChannelById(req.params.channelId);
    if (!ch) return bad(res, 404, 'Kanal nicht gefunden.');
    const srv = await store.getServerById(ch.serverId);
    if (!srv || (!srv.isOfficial && !srv.memberUids.includes(req.user.uid) && srv.ownerUid !== req.user.uid && !req.user.isOwner)) {
      return bad(res, 403, 'Kein Zugriff auf diesen Kanal.');
    }
    const msgs = await store.listMessages(ch.id, { limit: 80 });
    res.json({
      channel: ch,
      messages: msgs.map(m => ({
        id: m.id,
        channelId: m.channelId,
        senderName: m.senderName,
        senderColor: m.senderColor,
        me: m.senderUid === req.user.uid,
        body: m.body,
        gameTag: m.gameTag,
        createdAt: m.createdAt
      }))
    });
  });

  r.post('/channels/:channelId/messages', needProfile, rateLimit('games-msg', 35, 60), async (req, res) => {
    if (req.params.channelId.startsWith('ch_official_')) await store.ensureOfficialServer();
    const ch = await store.getChannelById(req.params.channelId);
    if (!ch) return bad(res, 404, 'Kanal nicht gefunden.');
    const srv = await store.getServerById(ch.serverId);
    if (!srv || (!srv.isOfficial && !srv.memberUids.includes(req.user.uid) && srv.ownerUid !== req.user.uid && !req.user.isOwner)) {
      return bad(res, 403, 'Kein Zugriff auf diesen Kanal.');
    }
    const body = String(req.body?.body || '').trim().slice(0, 1200);
    if (!body) return bad(res, 400, 'Nachricht darf nicht leer sein.');
    const gameTag = Core.GAME_MAP[req.body?.gameTag] ? req.body.gameTag : '';
    const saved = await store.createMessage({
      id: randId('msg'),
      channelId: ch.id,
      serverId: srv.id,
      senderUid: req.user.uid,
      senderName: req.gameProfile.appName,
      senderColor: req.gameProfile.avatarColor,
      body,
      gameTag,
      createdAt: db.nowIso()
    });
    res.json({
      message: {
        id: saved.id,
        channelId: saved.channelId,
        senderName: saved.senderName,
        senderColor: saved.senderColor,
        me: true,
        body: saved.body,
        gameTag: saved.gameTag,
        createdAt: saved.createdAt
      }
    });
  });

  // ---------- Direktnachrichten (DMs zwischen Spielern/Freunden) ----------
  r.get('/dms', needProfile, async (req, res) => {
    const [dms, allProfiles] = await Promise.all([
      store.listDmsForUser(req.user.uid),
      store.listAllProfiles()
    ]);
    const byUid = new Map(allProfiles.map(p => [p.uid, p]));
    const threads = new Map();
    for (const m of dms) {
      const peerUid = m.senderUid === req.user.uid ? m.recipientUid : m.senderUid;
      const peer = byUid.get(peerUid);
      if (!peer) continue;
      if (!threads.has(peerUid)) {
        threads.set(peerUid, {
          peer: publicProfile(peer),
          lastBody: m.body.slice(0, 80),
          lastAt: m.createdAt,
          unread: 0
        });
      }
      if (m.recipientUid === req.user.uid && !m.readAt) {
        threads.get(peerUid).unread++;
      }
    }
    res.json({ conversations: [...threads.values()] });
  });

  r.get('/dms/:appName', needProfile, async (req, res) => {
    const peer = await store.getProfileByAppName(req.params.appName);
    if (!peer) return bad(res, 404, 'Spieler nicht gefunden.');
    const msgs = await store.listDmsForPair(req.user.uid, peer.uid, 80);
    store.markDmsRead(req.user.uid, peer.uid).catch(() => {});
    res.json({
      peer: publicProfile(peer),
      messages: msgs.map(m => ({
        id: m.id,
        senderName: m.senderName,
        me: m.senderUid === req.user.uid,
        body: m.body,
        createdAt: m.createdAt
      }))
    });
  });

  r.post('/dms/:appName', needProfile, rateLimit('games-dm', 35, 60), async (req, res) => {
    const peer = await store.getProfileByAppName(req.params.appName);
    if (!peer) return bad(res, 404, 'Spieler nicht gefunden.');
    if (peer.uid === req.user.uid) return bad(res, 400, 'Du kannst dir nicht selbst schreiben.');
    const body = String(req.body?.body || '').trim().slice(0, 1200);
    if (!body) return bad(res, 400, 'Nachricht darf nicht leer sein.');
    const saved = await store.createDm({
      id: randId('dm'),
      senderUid: req.user.uid,
      recipientUid: peer.uid,
      senderName: req.gameProfile.appName,
      body,
      createdAt: db.nowIso()
    });
    res.json({
      message: {
        id: saved.id,
        senderName: saved.senderName,
        me: true,
        body: saved.body,
        createdAt: saved.createdAt
      }
    });
  });

  // ---------- OWNER-DASHBOARD: Alle Spielerdaten, Statistiken, DB-Status & Moderation ----------
  r.get('/admin/overview', requireOwner, async (req, res) => {
    await store.ensureOfficialServer().catch(() => {});
    const [profiles, friendships, servers, recentMessages] = await Promise.all([
      store.listAllProfiles(),
      store.listAllFriendships().catch(() => []),
      store.listAllServers().catch(() => []),
      store.listRecentMessagesGlobal(50).catch(() => [])
    ]);
    const friendCounts = new Map();
    for (const f of friendships) {
      if (f.status !== 'accepted') continue;
      friendCounts.set(f.requesterUid, (friendCounts.get(f.requesterUid) || 0) + 1);
      friendCounts.set(f.addresseeUid, (friendCounts.get(f.addresseeUid) || 0) + 1);
    }
    const players = profiles.map(p => ({
      uid: p.uid,
      email: p.email,
      appName: p.appName,
      bio: p.bio,
      avatarColor: p.avatarColor,
      statusText: p.statusText,
      currentGame: p.currentGame,
      online: isOnline(p.lastSeen),
      createdAt: p.createdAt,
      lastSeen: p.lastSeen,
      updatedAt: p.updatedAt,
      hasArenaSync: !!p.azToken && !p.azToken.startsWith('cg_local_'),
      friendsCount: friendCounts.get(p.uid) || 0,
      level: Core.computeLevel(p.stats?.arena?.xp || 0).level,
      totalScore: Core.totalScoreOf(p.stats),
      stats: Core.normalizeStats(p.stats)
    }));
    res.json({
      totals: {
        players: players.length,
        online: players.filter(p => p.online).length,
        friendships: friendships.filter(f => f.status === 'accepted').length,
        pendingRequests: friendships.filter(f => f.status === 'pending').length,
        servers: servers.length,
        recentMessages: recentMessages.length
      },
      storage: store.getStorageStatus(),
      supabaseSql: store.getSupabaseSql(),
      spacetimedbModule: spacetime.getModuleSource(),
      players,
      servers: servers.map(s => ({
        id: s.id,
        name: s.name,
        isOfficial: s.isOfficial,
        ownerUid: s.ownerUid,
        inviteCode: s.inviteCode,
        memberCount: s.isOfficial ? players.length : s.memberUids.length,
        createdAt: s.createdAt
      })),
      recentMessages: recentMessages.map(m => ({
        id: m.id,
        channelId: m.channelId,
        serverId: m.serverId,
        senderUid: m.senderUid,
        senderName: m.senderName,
        body: m.body,
        gameTag: m.gameTag,
        createdAt: m.createdAt
      }))
    });
  });

  r.get('/admin/player/:uid', requireOwner, async (req, res) => {
    const p = await store.getProfileByUid(req.params.uid);
    if (!p) return bad(res, 404, 'Spieler nicht gefunden.');
    const [frs, dms, msgs, allProfiles] = await Promise.all([
      store.listFriendshipsForUser(p.uid).catch(() => []),
      store.listDmsForUser(p.uid).catch(() => []),
      store.listRecentMessagesGlobal(100).catch(() => []),
      store.listAllProfiles().catch(() => [])
    ]);
    const byUid = new Map(allProfiles.map(x => [x.uid, x]));
    const friends = frs.map(f => {
      const peerUid = f.requesterUid === p.uid ? f.addresseeUid : f.requesterUid;
      const peer = byUid.get(peerUid);
      return {
        uid: peerUid,
        appName: peer?.appName || peerUid,
        status: f.status,
        since: f.updatedAt || f.createdAt
      };
    });
    const playerMessages = msgs.filter(m => m.senderUid === p.uid).slice(0, 30);
    res.json({
      player: {
        uid: p.uid,
        email: p.email,
        appName: p.appName,
        bio: p.bio,
        avatarColor: p.avatarColor,
        statusText: p.statusText,
        currentGame: p.currentGame,
        online: isOnline(p.lastSeen),
        createdAt: p.createdAt,
        lastSeen: p.lastSeen,
        updatedAt: p.updatedAt,
        hasArenaSync: !!p.azToken && !p.azToken.startsWith('cg_local_'),
        level: Core.computeLevel(p.stats?.arena?.xp || 0).level,
        totalScore: Core.totalScoreOf(p.stats),
        stats: Core.normalizeStats(p.stats)
      },
      friends,
      dmCount: dms.length,
      recentMessages: playerMessages
    });
  });

  r.post('/admin/probe-supabase', requireOwner, async (req, res) => {
    const status = await store.probeSupabase();
    res.json({ storage: status });
  });

  r.post('/admin/probe-spacetimedb', requireOwner, async (req, res) => {
    const stdb = await spacetime.probe();
    res.json({ spacetimedb: stdb, storage: store.getStorageStatus() });
  });

  r.delete('/admin/messages/:id', requireOwner, async (req, res) => {
    await store.deleteMessage(req.params.id);
    res.json({ ok: true });
  });

  return r;
}

module.exports = { gamesRouter };
