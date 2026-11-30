// server/users.js – Globale Nutzerübersicht & Bann-System für den Owner-Tab
// - Führt alle Coden-Nutzer aus coden_users, user_data, profiles (Buddy), usage_limits & CodenGames (cg_profiles) zusammen
// - Schont die Datenbank durch 12h-Write-Throttle für coden_users & 30s-RAM-Cache für Sperrprüfungen
const db = require('./db');
const gamesStore = require('./games-store');

const TOUCH_TTL_MS = 12 * 3600_000;
const BAN_CACHE_TTL_MS = 30_000;
const LIST_CACHE_TTL_MS = 15_000;

const touchedUsers = new Map(); // uid -> { at, email }
const banCache = new Map();     // uid -> { ban, exp }
let listCache = null;           // { data, exp }

function resetCaches() {
  touchedUsers.clear();
  banCache.clear();
  listCache = null;
}

function adminEmail() {
  return (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
}

// Schreibt pro Nutzer höchstens 1× alle 12 Std. (oder bei neuer E-Mail) einen winzigen Registry-Eintrag
function touchUser(user) {
  if (!user || !user.uid) return Promise.resolve(false);
  const uid = String(user.uid);
  const email = user.email ? String(user.email).trim().toLowerCase().slice(0, 200) : '';
  const prev = touchedUsers.get(uid);
  const now = Date.now();
  if (prev && (now - prev.at) < TOUCH_TTL_MS && prev.email === email) {
    return Promise.resolve(false);
  }
  touchedUsers.set(uid, { at: now, email });
  if (touchedUsers.size > 2000) {
    const oldest = touchedUsers.keys().next().value;
    if (oldest) touchedUsers.delete(oldest);
  }
  const nowIso = db.nowIso();
  const payload = {
    uid,
    email,
    emailVerified: !!user.emailVerified,
    lastSeen: nowIso,
    updatedAt: nowIso
  };
  return db.setDoc(`coden_users/${uid}`, payload, { preferAdmin: true })
    .then(() => { listCache = null; return true; })
    .catch(() => false);
}

async function getBanInfo(uid) {
  if (!uid) return null;
  const key = String(uid);
  const hit = banCache.get(key);
  if (hit && Date.now() < hit.exp) return hit.ban;
  try {
    const doc = await db.getDoc(`banned_users/${key}`, { preferAdmin: true });
    const ban = doc && doc.banned !== false
      ? {
          uid: key,
          email: String(doc.email || ''),
          reason: String(doc.reason || ''),
          bannedAt: doc.bannedAt || doc.createdAt || null,
          bannedBy: String(doc.bannedBy || '')
        }
      : null;
    if (banCache.size > 2000) banCache.clear();
    banCache.set(key, { ban, exp: Date.now() + BAN_CACHE_TTL_MS });
    return ban;
  } catch (_) {
    // Bei temporärem DB-Fehler nicht fälschlich aussperren
    return hit ? hit.ban : null;
  }
}

async function banUser(targetUid, { reason = '', email = '', bannedBy = '' } = {}) {
  const uid = String(targetUid || '').trim();
  if (!uid) throw Object.assign(new Error('Nutzer-UID fehlt.'), { status: 400 });
  const cleanEmail = String(email || '').trim().toLowerCase().slice(0, 200);
  if (cleanEmail && adminEmail() && cleanEmail === adminEmail()) {
    throw Object.assign(new Error('Der Owner kann nicht gebannt werden.'), { status: 400 });
  }
  // Auch prüfen, ob die Ziel-UID laut Registry die Owner-Mail besitzt
  const reg = await db.getDoc(`coden_users/${uid}`, { preferAdmin: true }).catch(() => null);
  const resolvedEmail = cleanEmail || String(reg?.email || '').toLowerCase();
  if (resolvedEmail && adminEmail() && resolvedEmail === adminEmail()) {
    throw Object.assign(new Error('Der Owner kann nicht gebannt werden.'), { status: 400 });
  }
  const nowIso = db.nowIso();
  const doc = {
    uid,
    email: resolvedEmail,
    banned: true,
    reason: String(reason || '').trim().slice(0, 240),
    bannedAt: nowIso,
    bannedBy: String(bannedBy || '').slice(0, 200)
  };
  await db.setDoc(`banned_users/${uid}`, doc, { preferAdmin: true });
  banCache.set(uid, {
    ban: { uid, email: doc.email, reason: doc.reason, bannedAt: doc.bannedAt, bannedBy: doc.bannedBy },
    exp: Date.now() + BAN_CACHE_TTL_MS
  });
  listCache = null;
  return doc;
}

async function unbanUser(targetUid) {
  const uid = String(targetUid || '').trim();
  if (!uid) throw Object.assign(new Error('Nutzer-UID fehlt.'), { status: 400 });
  await db.deleteDoc(`banned_users/${uid}`, { preferAdmin: true }).catch(() => {});
  banCache.set(uid, { ban: null, exp: Date.now() + BAN_CACHE_TTL_MS });
  listCache = null;
  return { ok: true, uid };
}

async function listAllUsers({ force = false } = {}) {
  if (!force && listCache && Date.now() < listCache.exp) {
    return listCache.data;
  }
  const [regDocs, userDataDocs, buddyProfiles, usageDocs, banDocs, gameProfiles] = await Promise.all([
    db.listDocs('coden_users', { limit: 500, preferAdmin: true }).catch(() => []),
    db.listDocs('user_data', { limit: 500, preferAdmin: true }).catch(() => []),
    db.listDocs('profiles', { limit: 500, preferAdmin: true }).catch(() => []),
    db.listDocs('usage_limits', { limit: 500, preferAdmin: true }).catch(() => []),
    db.listDocs('banned_users', { limit: 500, preferAdmin: true }).catch(() => []),
    gamesStore.listAllProfiles().catch(() => [])
  ]);

  const byUid = new Map();
  const ensure = (uid) => {
    const id = String(uid || '').trim();
    if (!id) return null;
    let u = byUid.get(id);
    if (!u) {
      u = {
        uid: id,
        email: '',
        displayName: '',
        buddyHandle: '',
        gameAppName: '',
        sources: new Set(),
        lastSeen: '',
        createdAt: '',
        tokensTotal: 0,
        banned: false,
        banReason: '',
        bannedAt: null,
        isOwner: false
      };
      byUid.set(id, u);
    }
    return u;
  };
  const pickNewer = (a, b) => (!a ? (b || '') : (!b ? a : (String(b) > String(a) ? b : a)));
  const pickOlder = (a, b) => (!a ? (b || '') : (!b ? a : (String(b) < String(a) ? b : a)));

  for (const d of regDocs) {
    const u = ensure(d.uid || d._id);
    if (!u) continue;
    if (d.email) u.email = String(d.email).toLowerCase();
    u.lastSeen = pickNewer(u.lastSeen, d.lastSeen || d.updatedAt);
    u.createdAt = pickOlder(u.createdAt, d.createdAt || d.lastSeen);
    u.sources.add('Coden AI');
  }

  for (const d of userDataDocs) {
    const u = ensure(d.uid || d._id);
    if (!u) continue;
    const st = d.settings && typeof d.settings === 'object' ? d.settings : {};
    if (st.userName && !u.displayName) u.displayName = String(st.userName).slice(0, 80);
    if (st.emailConfig?.address && !u.email) u.email = String(st.emailConfig.address).toLowerCase();
    u.lastSeen = pickNewer(u.lastSeen, d.updatedAt);
    u.sources.add('Coden AI');
  }

  for (const d of buddyProfiles) {
    const u = ensure(d.uid || d._id);
    if (!u) continue;
    if (d.display_name && !u.displayName) u.displayName = String(d.display_name).slice(0, 80);
    if (d.handle) u.buddyHandle = String(d.handle);
    u.lastSeen = pickNewer(u.lastSeen, d.last_seen);
    u.createdAt = pickOlder(u.createdAt, d.created_at);
    u.sources.add('Code Buddy');
  }

  for (const d of usageDocs) {
    const u = ensure(d.uid || d._id);
    if (!u) continue;
    if (d.email && !u.email) u.email = String(d.email).toLowerCase();
    u.tokensTotal = Math.max(u.tokensTotal, Math.round(Number(d.total) || 0));
    u.lastSeen = pickNewer(u.lastSeen, d.updated_at);
    u.sources.add('Coden AI');
  }

  for (const p of gameProfiles) {
    const u = ensure(p.uid);
    if (!u) continue;
    if (p.email && !u.email) u.email = String(p.email).toLowerCase();
    if (p.appName) u.gameAppName = p.appName;
    u.lastSeen = pickNewer(u.lastSeen, p.lastSeen || p.updatedAt);
    u.createdAt = pickOlder(u.createdAt, p.createdAt);
    u.sources.add('CodenGames');
  }

  for (const b of banDocs) {
    if (b.banned === false) continue;
    const u = ensure(b.uid || b._id);
    if (!u) continue;
    if (b.email && !u.email) u.email = String(b.email).toLowerCase();
    u.banned = true;
    u.banReason = String(b.reason || '');
    u.bannedAt = b.bannedAt || b.createdAt || null;
  }

  const adm = adminEmail();
  const dayAgo = Date.now() - 24 * 3600_000;
  const users = Array.from(byUid.values()).map((u) => {
    const isOwner = !!adm && !!u.email && u.email.toLowerCase() === adm;
    return {
      uid: u.uid,
      email: u.email,
      displayName: u.displayName || u.gameAppName || (u.email ? u.email.split('@')[0] : u.uid.slice(0, 12)),
      buddyHandle: u.buddyHandle,
      gameAppName: u.gameAppName,
      sources: Array.from(u.sources),
      lastSeen: u.lastSeen || null,
      createdAt: u.createdAt || null,
      tokensTotal: u.tokensTotal,
      banned: isOwner ? false : u.banned,
      banReason: isOwner ? '' : u.banReason,
      bannedAt: isOwner ? null : u.bannedAt,
      isOwner
    };
  }).sort((a, b) => Number(b.banned) - Number(a.banned) || String(b.lastSeen || '').localeCompare(String(a.lastSeen || '')));

  const data = {
    totals: {
      total: users.length,
      active24h: users.filter(u => u.lastSeen && Date.parse(u.lastSeen) >= dayAgo).length,
      banned: users.filter(u => u.banned).length,
      inGames: users.filter(u => !!u.gameAppName).length
    },
    users
  };
  listCache = { data, exp: Date.now() + LIST_CACHE_TTL_MS };
  return data;
}

module.exports = {
  touchUser,
  getBanInfo,
  banUser,
  unbanUser,
  listAllUsers,
  resetCaches
};
