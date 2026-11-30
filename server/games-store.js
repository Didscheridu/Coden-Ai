// server/games-store.js – CodenGames Datenspeicher:
// Hauptdatenbank: Supabase (PostgREST + Arena Zero RPCs mit dem im Spiele-Bundle hinterlegten Projekt-Key).
// Ausweich-Datenbank: Firebase Firestore (server/db.js), automatisch aktiv falls Supabase-Tabellen noch fehlen oder Supabase nicht erreichbar ist.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const db = require('./db');
const Core = require('../shared/games-core');
const spacetime = require('./spacetimedb');

const DEFAULT_SB_URL = 'https://qirskbwoulmlijffidys.supabase.co';
const DEFAULT_SB_KEY = 'sb_publishable_NH0XlSfPSDTX316Pj2lOMQ__eJjp5gq';
const SB_TIMEOUT_MS = 4500;
const FALLBACK_COOLDOWN_MS = 30_000;

let testOverride = null; // { url, key, fetchImpl, disableAutoSkip }
let sbState = {
  activeBackend: 'supabase',
  tablesReady: null, // null = ungeprüft, true = ok, false = Fallback auf Firebase aktiv
  lastError: '',
  lastCheckedAt: 0,
  cooldownUntil: 0
};

function sbConfig() {
  if (testOverride) {
    return {
      url: String(testOverride.url || '').replace(/\/$/, ''),
      key: String(testOverride.key || ''),
      fetchImpl: testOverride.fetchImpl || globalThis.fetch,
      enabled: !!testOverride.url && !!testOverride.key
    };
  }
  // In automatischen In-Memory-Tests ohne Test-Supabase-Server direkt auf Firebase-Memory-Store laufen (kein echtes Netz)
  if (db.isMemoryDb() && !process.env.CODENGAMES_SUPABASE_TEST_URL) {
    return { url: DEFAULT_SB_URL, key: DEFAULT_SB_KEY, fetchImpl: globalThis.fetch, enabled: false, testMemory: true };
  }
  const url = String(process.env.CODENGAMES_SUPABASE_URL || process.env.SUPABASE_URL || DEFAULT_SB_URL).trim().replace(/\/$/, '');
  const key = String(process.env.CODENGAMES_SUPABASE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || DEFAULT_SB_KEY).trim();
  return { url, key, fetchImpl: globalThis.fetch, enabled: /^https?:\/\//i.test(url) && !!key };
}

function configureSupabase(opts) {
  testOverride = opts ? { ...opts } : null;
  resetStoreState();
}

function resetStoreState() {
  sbState = {
    activeBackend: 'supabase',
    tablesReady: null,
    lastError: '',
    lastCheckedAt: 0,
    cooldownUntil: 0
  };
}

function getStorageStatus() {
  const cfg = sbConfig();
  const stdb = spacetime.getStatus();
  return {
    primary: 'supabase',
    liveDb: 'spacetimedb',
    fallback: 'firebase',
    supabaseUrl: cfg.url,
    supabaseConfigured: !!cfg.url && !!cfg.key,
    activeBackend: sbState.activeBackend,
    fallbackActive: sbState.activeBackend === 'firebase',
    supabaseTablesReady: sbState.tablesReady,
    lastSupabaseError: sbState.lastError || null,
    lastCheckedAt: sbState.lastCheckedAt ? new Date(sbState.lastCheckedAt).toISOString() : null,
    spacetimedb: stdb
  };
}

function getSupabaseSql() {
  try {
    return fs.readFileSync(path.join(__dirname, '..', 'db', 'codengames-supabase.sql'), 'utf8');
  } catch (_) {
    return '';
  }
}

function shouldTrySupabase() {
  const cfg = sbConfig();
  if (!cfg.enabled) {
    sbState.activeBackend = 'firebase';
    if (cfg.testMemory) sbState.lastError = 'Test-Memory-Modus (Firebase-Ausweichspeicher)';
    return false;
  }
  if (sbState.cooldownUntil && Date.now() < sbState.cooldownUntil) {
    return false;
  }
  return true;
}

function markSupabaseOk() {
  sbState.activeBackend = 'supabase';
  sbState.tablesReady = true;
  sbState.lastError = '';
  sbState.lastCheckedAt = Date.now();
  sbState.cooldownUntil = 0;
}

function markSupabaseFallback(errMsg) {
  sbState.activeBackend = 'firebase';
  sbState.tablesReady = false;
  sbState.lastError = String(errMsg || 'Supabase nicht erreichbar').slice(0, 240);
  sbState.lastCheckedAt = Date.now();
  sbState.cooldownUntil = Date.now() + FALLBACK_COOLDOWN_MS;
}

function sbHeaders(cfg, extra = {}) {
  const h = {
    apikey: cfg.key,
    'Content-Type': 'application/json',
    ...extra
  };
  // Bei klassischen JWT-Keys (eyJ...) zusätzlich Authorization-Header setzen
  if (/^eyJ/i.test(cfg.key)) h.Authorization = `Bearer ${cfg.key}`;
  return h;
}

async function sbRequest(method, table, { query = '', body = undefined, prefer = '' } = {}) {
  const cfg = sbConfig();
  const url = `${cfg.url}/rest/v1/${table}${query ? '?' + query : ''}`;
  const headers = sbHeaders(cfg, prefer ? { Prefer: prefer } : {});
  const res = await cfg.fetchImpl(url, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(SB_TIMEOUT_MS)
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch (_) { json = null; }
  if (!res.ok) {
    const code = json?.code || '';
    const msg = json?.message || json?.error || json?.hint || `HTTP ${res.status}`;
    const err = new Error(`Supabase ${table}: ${msg}`);
    err.status = res.status;
    err.pgCode = code;
    // Eindeutigkeitskonflikt (23505) ist ein echter Daten-Konflikt, kein Verbindungs-/Tabellenfehler!
    if (res.status === 409 || code === '23505') {
      err.isConflict = true;
      markSupabaseOk();
      throw err;
    }
    throw err;
  }
  markSupabaseOk();
  return json;
}

// Hilfsfunktion: Erst Supabase versuchen, bei Infrastruktur-/Tabellenfehler automatisch auf Firebase Firestore ausweichen.
async function withFallback(sbFn, fbFn) {
  if (shouldTrySupabase()) {
    try {
      return await sbFn();
    } catch (e) {
      if (e && e.isConflict) throw e;
      markSupabaseFallback(e?.message || String(e));
    }
  }
  return fbFn();
}

// ---------- Arena Zero Supabase RPC-Brücke (bestehende RPCs auf dem Supabase-Projekt) ----------
// Ein einziger Coden-Account → automatisches Arena-Zero-Konto ohne separates Login.
function deriveArenaPassword(uid) {
  const secret = process.env.CODENGAMES_SECRET || process.env.BYOK_ENC_KEY || 'codengames-single-account-v1-salt';
  return 'CG_' + crypto.createHmac('sha256', secret).update(String(uid)).digest('base64url').slice(0, 22);
}

async function azRpc(fn, args) {
  const cfg = sbConfig();
  if (!cfg.enabled) return null;
  try {
    const res = await cfg.fetchImpl(`${cfg.url}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: sbHeaders(cfg),
      body: JSON.stringify(args || {}),
      signal: AbortSignal.timeout(SB_TIMEOUT_MS)
    });
    if (!res.ok) return null;
    return await res.json();
  } catch (_) {
    return null;
  }
}

async function checkArenaNameAvailable(appName) {
  const r = await azRpc('az_check_name', { p_name: appName });
  if (!r || typeof r !== 'object') return { checked: false, available: true };
  if (r.ok === false || r.taken === true || r.available === false) return { checked: true, available: false };
  return { checked: true, available: true };
}

async function syncArenaSession(uid, appName, existingToken = '') {
  const fallbackToken = `cg_local_${String(appName).toLowerCase()}`;
  const cfg = sbConfig();
  if (!cfg.enabled) return { token: existingToken || fallbackToken, synced: false };

  // 1. Bestehendes Token prüfen
  if (existingToken && !existingToken.startsWith('cg_local_')) {
    const res = await azRpc('az_resume', { p_token: existingToken });
    if (res && res.ok && String(res.name || '').toLowerCase() === String(appName).toLowerCase()) {
      return { token: existingToken, synced: true };
    }
  }
  const pass = deriveArenaPassword(uid);
  // 2. Login versuchen (falls schon registriert)
  const loginRes = await azRpc('az_login', { p_name: appName, p_pass: pass });
  if (loginRes && loginRes.ok && loginRes.token) {
    return { token: loginRes.token, synced: true };
  }
  // 3. Neu registrieren
  const regRes = await azRpc('az_register', { p_name: appName, p_pass: pass });
  if (regRes && regRes.ok && regRes.token) {
    return { token: regRes.token, synced: true };
  }
  return { token: existingToken || fallbackToken, synced: false, err: regRes?.err || loginRes?.err || '' };
}

async function pullArenaRemoteStats(azToken) {
  if (!azToken || azToken.startsWith('cg_local_')) return null;
  const [prog, st] = await Promise.all([
    azRpc('az_get_progress', { p_token: azToken }),
    azRpc('az_get_stats', { p_token: azToken })
  ]);
  const out = {};
  if (prog && prog.ok) {
    out.xp = Number(prog.xp) || 0;
    if (prog.skin) out.skin = String(prog.skin);
  }
  if (st && st.ok && st.stats && st.stats.s) {
    Object.assign(out, st.stats.s);
  }
  return Object.keys(out).length ? out : null;
}

// ---------- Normalisierer zwischen Supabase-Rows und Firestore-Docs ----------
function rowToProfile(r) {
  if (!r) return null;
  const stats = typeof r.stats === 'string' ? (() => { try { return JSON.parse(r.stats); } catch (_) { return {}; } })() : (r.stats || {});
  return {
    uid: String(r.uid),
    email: String(r.email || ''),
    appName: String(r.app_name || r.appName || ''),
    appNameLower: String(r.app_name_lower || r.appNameLower || (r.app_name || r.appName || '')).toLowerCase(),
    bio: String(r.bio || ''),
    avatarColor: String(r.avatar_color || r.avatarColor || '#3B82F6'),
    statusText: String(r.status_text || r.statusText || ''),
    currentGame: String(r.current_game || r.currentGame || ''),
    azToken: String(r.az_token || r.azToken || ''),
    stats: Core.normalizeStats(stats),
    createdAt: r.created_at || r.createdAt || db.nowIso(),
    lastSeen: r.last_seen || r.lastSeen || db.nowIso(),
    updatedAt: r.updated_at || r.updatedAt || db.nowIso()
  };
}

function profileToSbRow(p) {
  return {
    uid: p.uid,
    email: p.email || '',
    app_name: p.appName,
    app_name_lower: p.appName.toLowerCase(),
    bio: p.bio || '',
    avatar_color: p.avatarColor || '#3B82F6',
    status_text: p.statusText || '',
    current_game: p.currentGame || '',
    az_token: p.azToken || '',
    az_pass_enc: '',
    stats: Core.normalizeStats(p.stats),
    created_at: p.createdAt || db.nowIso(),
    last_seen: p.lastSeen || db.nowIso(),
    updated_at: p.updatedAt || db.nowIso()
  };
}

function rowToServer(r) {
  if (!r) return null;
  const members = Array.isArray(r.member_uids || r.memberUids) ? (r.member_uids || r.memberUids) : [];
  return {
    id: String(r.id),
    name: String(r.name || 'Server'),
    icon: String(r.icon || 'sports_esports'),
    color: String(r.color || '#3B82F6'),
    description: String(r.description || ''),
    ownerUid: String(r.owner_uid || r.ownerUid || ''),
    inviteCode: String(r.invite_code || r.inviteCode || ''),
    isOfficial: !!(r.is_official ?? r.isOfficial),
    memberUids: [...new Set(members.map(String))],
    createdAt: r.created_at || r.createdAt || db.nowIso()
  };
}

function rowToChannel(r) {
  if (!r) return null;
  return {
    id: String(r.id),
    serverId: String(r.server_id || r.serverId || ''),
    name: String(r.name || 'allgemein'),
    topic: String(r.topic || ''),
    kind: String(r.kind || 'text'),
    createdAt: r.created_at || r.createdAt || db.nowIso()
  };
}

function rowToMessage(r) {
  if (!r) return null;
  return {
    id: String(r.id),
    channelId: String(r.channel_id || r.channelId || ''),
    serverId: String(r.server_id || r.serverId || ''),
    senderUid: String(r.sender_uid || r.senderUid || ''),
    senderName: String(r.sender_name || r.senderName || 'Spieler'),
    senderColor: String(r.sender_color || r.senderColor || '#3B82F6'),
    body: String(r.body || ''),
    gameTag: String(r.game_tag || r.gameTag || ''),
    createdAt: r.created_at || r.createdAt || db.nowIso()
  };
}

function rowToDm(r) {
  if (!r) return null;
  return {
    id: String(r.id),
    pairKey: String(r.pair_key || r.pairKey || ''),
    senderUid: String(r.sender_uid || r.senderUid || ''),
    recipientUid: String(r.recipient_uid || r.recipientUid || ''),
    senderName: String(r.sender_name || r.senderName || 'Spieler'),
    body: String(r.body || ''),
    createdAt: r.created_at || r.createdAt || db.nowIso(),
    readAt: r.read_at || r.readAt || null
  };
}

function rowToFriendship(r) {
  if (!r) return null;
  return {
    id: String(r.id),
    requesterUid: String(r.requester_uid || r.requesterUid || ''),
    addresseeUid: String(r.addressee_uid || r.addresseeUid || ''),
    status: r.status === 'accepted' ? 'accepted' : 'pending',
    createdAt: r.created_at || r.createdAt || db.nowIso(),
    updatedAt: r.updated_at || r.updatedAt || db.nowIso()
  };
}

// ---------- Profile ----------
async function getProfileByUid(uid) {
  return withFallback(
    async () => {
      const rows = await sbRequest('GET', 'cg_profiles', { query: `uid=eq.${encodeURIComponent(uid)}&limit=1` });
      return rows && rows[0] ? rowToProfile(rows[0]) : null;
    },
    async () => rowToProfile(await db.getDoc(`cg_profiles/${uid}`, { preferAdmin: true }))
  );
}

async function getProfileByAppName(appName) {
  const lower = String(appName || '').trim().toLowerCase();
  if (!lower) return null;
  return withFallback(
    async () => {
      const rows = await sbRequest('GET', 'cg_profiles', { query: `app_name_lower=eq.${encodeURIComponent(lower)}&limit=1` });
      return rows && rows[0] ? rowToProfile(rows[0]) : null;
    },
    async () => {
      const all = await db.listDocs('cg_profiles', { limit: 500, preferAdmin: true }).catch(() => []);
      const hit = all.find(d => String(d.app_name_lower || d.appNameLower || '').toLowerCase() === lower);
      return rowToProfile(hit || null);
    }
  );
}

async function listAllProfiles() {
  return withFallback(
    async () => {
      const rows = await sbRequest('GET', 'cg_profiles', { query: 'order=last_seen.desc&limit=500' });
      return (rows || []).map(rowToProfile);
    },
    async () => {
      const docs = await db.listDocs('cg_profiles', { limit: 500, preferAdmin: true }).catch(() => []);
      return docs.map(rowToProfile).sort((a, b) => String(b.lastSeen).localeCompare(String(a.lastSeen)));
    }
  );
}

async function saveProfile(profile) {
  const row = profileToSbRow(profile);
  const saved = await withFallback(
    async () => {
      const rows = await sbRequest('POST', 'cg_profiles', {
        query: 'on_conflict=uid',
        body: row,
        prefer: 'resolution=merge-duplicates,return=representation'
      });
      return rowToProfile((rows && rows[0]) || row);
    },
    async () => {
      await db.setDoc(`cg_profiles/${profile.uid}`, row, { preferAdmin: true });
      return rowToProfile(row);
    }
  );
  if (spacetime.isConfigured()) {
    spacetime.syncProfile(saved).catch(() => {});
  }
  return saved;
}

// ---------- Freundschaften ----------
function pairKeyOf(a, b) {
  return [String(a), String(b)].sort().join('__');
}

async function getFriendship(uidA, uidB) {
  const id = pairKeyOf(uidA, uidB);
  return withFallback(
    async () => {
      const rows = await sbRequest('GET', 'cg_friendships', { query: `id=eq.${encodeURIComponent(id)}&limit=1` });
      return rows && rows[0] ? rowToFriendship(rows[0]) : null;
    },
    async () => rowToFriendship(await db.getDoc(`cg_friendships/${id}`, { preferAdmin: true }))
  );
}

async function listFriendshipsForUser(uid) {
  return withFallback(
    async () => {
      const u = encodeURIComponent(uid);
      const rows = await sbRequest('GET', 'cg_friendships', { query: `or=(requester_uid.eq.${u},addressee_uid.eq.${u})&limit=300` });
      return (rows || []).map(rowToFriendship);
    },
    async () => {
      const docs = await db.listDocs('cg_friendships', { limit: 500, preferAdmin: true }).catch(() => []);
      return docs
        .map(rowToFriendship)
        .filter(f => f && (f.requesterUid === uid || f.addresseeUid === uid));
    }
  );
}

async function listAllFriendships() {
  return withFallback(
    async () => {
      const rows = await sbRequest('GET', 'cg_friendships', { query: 'limit=1000' });
      return (rows || []).map(rowToFriendship);
    },
    async () => {
      const docs = await db.listDocs('cg_friendships', { limit: 1000, preferAdmin: true }).catch(() => []);
      return docs.map(rowToFriendship);
    }
  );
}

async function saveFriendship(f) {
  const row = {
    id: f.id || pairKeyOf(f.requesterUid, f.addresseeUid),
    requester_uid: f.requesterUid,
    addressee_uid: f.addresseeUid,
    status: f.status,
    created_at: f.createdAt || db.nowIso(),
    updated_at: f.updatedAt || db.nowIso()
  };
  return withFallback(
    async () => {
      const rows = await sbRequest('POST', 'cg_friendships', {
        query: 'on_conflict=id',
        body: row,
        prefer: 'resolution=merge-duplicates,return=representation'
      });
      return rowToFriendship((rows && rows[0]) || row);
    },
    async () => {
      await db.setDoc(`cg_friendships/${row.id}`, { ...row, participants: [f.requesterUid, f.addresseeUid] }, { preferAdmin: true });
      return rowToFriendship(row);
    }
  );
}

async function deleteFriendship(uidA, uidB) {
  const id = pairKeyOf(uidA, uidB);
  return withFallback(
    async () => {
      await sbRequest('DELETE', 'cg_friendships', { query: `id=eq.${encodeURIComponent(id)}` });
      return true;
    },
    async () => {
      await db.deleteDoc(`cg_friendships/${id}`, { preferAdmin: true }).catch(() => {});
      return true;
    }
  );
}

// ---------- Community Discord (Server, Kanäle, Nachrichten) ----------
const OFFICIAL_SERVER_ID = 'official_lounge';
const OFFICIAL_CHANNELS = [
  { id: 'ch_official_allgemein', name: 'allgemein', topic: 'Willkommen in der CodenGames Community! Tausch dich mit anderen Spielern aus.' },
  { id: 'ch_official_arena', name: 'arena-zero', topic: 'Taktiken, Highscores, Battle Royale & Online-Lobbys für Arena Zero.' },
  { id: 'ch_official_fish', name: 'leuchtfeuer', topic: 'Fangberichte, seltene Fische, Boote & Koop-Touren in Leuchtfeuer.' },
  { id: 'ch_official_moon', name: 'mondfeger', topic: 'Roboter-Setups, Mondsektoren & Crew-Missionen in Mondfeger.' },
  { id: 'ch_official_lfg', name: 'mitspieler-suche', topic: 'Poste deinen Raum-Code und finde sofort Mitspieler!' }
];

async function ensureOfficialServer() {
  const existing = await getServerById(OFFICIAL_SERVER_ID);
  if (existing) {
    const chs = await listChannels(OFFICIAL_SERVER_ID);
    if (chs.length >= OFFICIAL_CHANNELS.length) return existing;
    const have = new Set(chs.map(c => c.id));
    for (const c of OFFICIAL_CHANNELS) {
      if (!have.has(c.id)) {
        await saveChannel({ id: c.id, serverId: OFFICIAL_SERVER_ID, name: c.name, topic: c.topic, kind: 'text', createdAt: db.nowIso() });
      }
    }
    return existing;
  }
  const now = db.nowIso();
  const srv = await saveServer({
    id: OFFICIAL_SERVER_ID,
    name: 'CodenGames Lounge',
    icon: 'sports_esports',
    color: '#3FD6B4',
    description: 'Offizieller CodenGames Community-Server für Arena Zero, Leuchtfeuer & Mondfeger.',
    ownerUid: 'system',
    inviteCode: 'codengames',
    isOfficial: true,
    memberUids: [],
    createdAt: now
  });
  for (const c of OFFICIAL_CHANNELS) {
    await saveChannel({ id: c.id, serverId: OFFICIAL_SERVER_ID, name: c.name, topic: c.topic, kind: 'text', createdAt: now });
  }
  return srv;
}

async function listAllServers() {
  return withFallback(
    async () => {
      const rows = await sbRequest('GET', 'cg_servers', { query: 'order=created_at.asc&limit=200' });
      return (rows || []).map(rowToServer);
    },
    async () => {
      const docs = await db.listDocs('cg_servers', { limit: 200, preferAdmin: true }).catch(() => []);
      return docs.map(rowToServer).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    }
  );
}

async function getServerById(id) {
  return withFallback(
    async () => {
      const rows = await sbRequest('GET', 'cg_servers', { query: `id=eq.${encodeURIComponent(id)}&limit=1` });
      return rows && rows[0] ? rowToServer(rows[0]) : null;
    },
    async () => rowToServer(await db.getDoc(`cg_servers/${id}`, { preferAdmin: true }))
  );
}

async function getServerByInvite(code) {
  const clean = String(code || '').trim().toLowerCase();
  if (!clean) return null;
  return withFallback(
    async () => {
      const rows = await sbRequest('GET', 'cg_servers', { query: `invite_code=eq.${encodeURIComponent(clean)}&limit=1` });
      return rows && rows[0] ? rowToServer(rows[0]) : null;
    },
    async () => {
      const all = await listAllServers();
      return all.find(s => s.inviteCode.toLowerCase() === clean) || null;
    }
  );
}

async function saveServer(srv) {
  const row = {
    id: srv.id,
    name: srv.name,
    icon: srv.icon || 'sports_esports',
    color: srv.color || '#3B82F6',
    description: srv.description || '',
    owner_uid: srv.ownerUid,
    invite_code: srv.inviteCode,
    is_official: !!srv.isOfficial,
    member_uids: Array.isArray(srv.memberUids) ? [...new Set(srv.memberUids)] : [],
    created_at: srv.createdAt || db.nowIso()
  };
  return withFallback(
    async () => {
      const rows = await sbRequest('POST', 'cg_servers', {
        query: 'on_conflict=id',
        body: row,
        prefer: 'resolution=merge-duplicates,return=representation'
      });
      return rowToServer((rows && rows[0]) || row);
    },
    async () => {
      await db.setDoc(`cg_servers/${row.id}`, row, { preferAdmin: true });
      return rowToServer(row);
    }
  );
}

async function listChannels(serverId) {
  return withFallback(
    async () => {
      const rows = await sbRequest('GET', 'cg_channels', { query: `server_id=eq.${encodeURIComponent(serverId)}&order=created_at.asc&limit=50` });
      return (rows || []).map(rowToChannel);
    },
    async () => {
      const docs = await db.listDocs('cg_channels', { limit: 300, preferAdmin: true }).catch(() => []);
      return docs
        .map(rowToChannel)
        .filter(c => c && c.serverId === serverId)
        .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    }
  );
}

async function getChannelById(channelId) {
  return withFallback(
    async () => {
      const rows = await sbRequest('GET', 'cg_channels', { query: `id=eq.${encodeURIComponent(channelId)}&limit=1` });
      return rows && rows[0] ? rowToChannel(rows[0]) : null;
    },
    async () => rowToChannel(await db.getDoc(`cg_channels/${channelId}`, { preferAdmin: true }))
  );
}

async function saveChannel(ch) {
  const row = {
    id: ch.id,
    server_id: ch.serverId,
    name: ch.name,
    topic: ch.topic || '',
    kind: ch.kind || 'text',
    created_at: ch.createdAt || db.nowIso()
  };
  return withFallback(
    async () => {
      const rows = await sbRequest('POST', 'cg_channels', {
        query: 'on_conflict=id',
        body: row,
        prefer: 'resolution=merge-duplicates,return=representation'
      });
      return rowToChannel((rows && rows[0]) || row);
    },
    async () => {
      await db.setDoc(`cg_channels/${row.id}`, row, { preferAdmin: true });
      return rowToChannel(row);
    }
  );
}

async function listMessages(channelId, { limit = 80 } = {}) {
  return withFallback(
    async () => {
      const rows = await sbRequest('GET', 'cg_messages', {
        query: `channel_id=eq.${encodeURIComponent(channelId)}&order=created_at.desc&limit=${limit}`
      });
      return (rows || []).map(rowToMessage).reverse();
    },
    async () => {
      const docs = await db.listDocs('cg_messages', { limit: 500, preferAdmin: true }).catch(() => []);
      return docs
        .map(rowToMessage)
        .filter(m => m && m.channelId === channelId)
        .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
        .slice(-limit);
    }
  );
}

async function listRecentMessagesGlobal(limit = 60) {
  return withFallback(
    async () => {
      const rows = await sbRequest('GET', 'cg_messages', { query: `order=created_at.desc&limit=${limit}` });
      return (rows || []).map(rowToMessage);
    },
    async () => {
      const docs = await db.listDocs('cg_messages', { limit: 400, preferAdmin: true }).catch(() => []);
      return docs
        .map(rowToMessage)
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
        .slice(0, limit);
    }
  );
}

async function createMessage(msg) {
  const row = {
    id: msg.id,
    channel_id: msg.channelId,
    server_id: msg.serverId,
    sender_uid: msg.senderUid,
    sender_name: msg.senderName,
    sender_color: msg.senderColor || '#3B82F6',
    body: msg.body,
    game_tag: msg.gameTag || '',
    created_at: msg.createdAt || db.nowIso()
  };
  const saved = await withFallback(
    async () => {
      const rows = await sbRequest('POST', 'cg_messages', {
        body: row,
        prefer: 'return=representation'
      });
      return rowToMessage((rows && rows[0]) || row);
    },
    async () => {
      await db.setDoc(`cg_messages/${row.id}`, row, { preferAdmin: true });
      return rowToMessage(row);
    }
  );
  if (spacetime.isConfigured()) {
    spacetime.syncMessage(saved).catch(() => {});
  }
  return saved;
}

async function deleteMessage(id) {
  return withFallback(
    async () => {
      await sbRequest('DELETE', 'cg_messages', { query: `id=eq.${encodeURIComponent(id)}` });
      return true;
    },
    async () => {
      await db.deleteDoc(`cg_messages/${id}`, { preferAdmin: true }).catch(() => {});
      return true;
    }
  );
}

// ---------- Direktnachrichten (DMs) ----------
async function listDmsForPair(uidA, uidB, limit = 80) {
  const pk = pairKeyOf(uidA, uidB);
  return withFallback(
    async () => {
      const rows = await sbRequest('GET', 'cg_dms', {
        query: `pair_key=eq.${encodeURIComponent(pk)}&order=created_at.desc&limit=${limit}`
      });
      return (rows || []).map(rowToDm).reverse();
    },
    async () => {
      const docs = await db.listDocs('cg_dms', { limit: 500, preferAdmin: true }).catch(() => []);
      return docs
        .map(rowToDm)
        .filter(m => m && m.pairKey === pk)
        .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
        .slice(-limit);
    }
  );
}

async function listDmsForUser(uid) {
  return withFallback(
    async () => {
      const u = encodeURIComponent(uid);
      const rows = await sbRequest('GET', 'cg_dms', {
        query: `or=(sender_uid.eq.${u},recipient_uid.eq.${u})&order=created_at.desc&limit=300`
      });
      return (rows || []).map(rowToDm);
    },
    async () => {
      const docs = await db.listDocs('cg_dms', { limit: 500, preferAdmin: true }).catch(() => []);
      return docs
        .map(rowToDm)
        .filter(m => m && (m.senderUid === uid || m.recipientUid === uid))
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    }
  );
}

async function createDm(dm) {
  const row = {
    id: dm.id,
    pair_key: pairKeyOf(dm.senderUid, dm.recipientUid),
    sender_uid: dm.senderUid,
    recipient_uid: dm.recipientUid,
    sender_name: dm.senderName,
    body: dm.body,
    created_at: dm.createdAt || db.nowIso(),
    read_at: null
  };
  return withFallback(
    async () => {
      const rows = await sbRequest('POST', 'cg_dms', {
        body: row,
        prefer: 'return=representation'
      });
      return rowToDm((rows && rows[0]) || row);
    },
    async () => {
      await db.setDoc(`cg_dms/${row.id}`, row, { preferAdmin: true });
      return rowToDm(row);
    }
  );
}

async function markDmsRead(recipientUid, senderUid) {
  const pk = pairKeyOf(recipientUid, senderUid);
  const now = db.nowIso();
  return withFallback(
    async () => {
      await sbRequest('PATCH', 'cg_dms', {
        query: `pair_key=eq.${encodeURIComponent(pk)}&recipient_uid=eq.${encodeURIComponent(recipientUid)}&read_at=is.null`,
        body: { read_at: now }
      });
      return true;
    },
    async () => {
      const docs = await db.listDocs('cg_dms', { limit: 500, preferAdmin: true }).catch(() => []);
      for (const d of docs) {
        if ((d.pair_key || d.pairKey) === pk && (d.recipient_uid || d.recipientUid) === recipientUid && !d.read_at && !d.readAt) {
          await db.setDoc(`cg_dms/${d.id}`, { ...d, read_at: now }, { preferAdmin: true }).catch(() => {});
        }
      }
      return true;
    }
  );
}

// Manuelle Supabase-Prüfung (für Owner-Dashboard)
async function probeSupabase() {
  sbState.cooldownUntil = 0;
  const cfg = sbConfig();
  if (!cfg.enabled) {
    return getStorageStatus();
  }
  try {
    await sbRequest('GET', 'cg_profiles', { query: 'select=uid&limit=1' });
  } catch (e) {
    markSupabaseFallback(e?.message || String(e));
  }
  return getStorageStatus();
}

module.exports = {
  DEFAULT_SB_URL,
  DEFAULT_SB_KEY,
  OFFICIAL_SERVER_ID,
  OFFICIAL_CHANNELS,
  configureSupabase,
  resetStoreState,
  getStorageStatus,
  getSupabaseSql,
  probeSupabase,
  pairKeyOf,
  checkArenaNameAvailable,
  syncArenaSession,
  pullArenaRemoteStats,
  getProfileByUid,
  getProfileByAppName,
  listAllProfiles,
  saveProfile,
  getFriendship,
  listFriendshipsForUser,
  listAllFriendships,
  saveFriendship,
  deleteFriendship,
  ensureOfficialServer,
  listAllServers,
  getServerById,
  getServerByInvite,
  saveServer,
  listChannels,
  getChannelById,
  saveChannel,
  listMessages,
  listRecentMessagesGlobal,
  createMessage,
  deleteMessage,
  listDmsForPair,
  listDmsForUser,
  createDm,
  markDmsRead
};
