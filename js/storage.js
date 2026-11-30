// js/storage.js – Chats & Einstellungen direkt über Firebase Firestore (+ schneller LocalStorage-Cache)
import {
  doc,
  collection,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  writeBatch,
  query,
  orderBy
} from "https://www.gstatic.com/firebasejs/10.8.1/firebase-firestore.js";
import { auth } from './auth.js';
import { db, fbAuth, OperationType, handleFirestoreError, dbState } from './firebase.js';
import { apiJson } from './backend.js';
import { mergeHandwriting, trainedCount } from './handwriting-core.js';
import { mirrorTopChatsToSw, clearOfflineUserData } from './offline-sw.js';

const LOCAL_SESSIONS_KEY = 'coden_sessions';
const LOCAL_SETTINGS_KEY = 'coden_settings';
const LOCAL_UID_KEY = 'coden_sessions_uid';
// Stand der letzten erfolgreichen Synchronisierung: { uid, sigs: {sessionId: Fingerabdruck}, user: Fingerabdruck, dirty }
// Damit wird beim Speichern nur geschrieben, was sich geändert hat (statt jedes Mal alle Chats zu lesen und neu zu schreiben),
// und Änderungen, die ohne Datenbank gemacht wurden, gehen beim nächsten Laden nicht verloren.
const LOCAL_SYNC_KEY = 'coden_sync_state';
const ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

const DEFAULT_SETTINGS = () => ({
  persona: 'Standard',
  customPersona: '',
  fontSize: 15,
  emailConfig: { provider: 'gmail', address: '', password: '' }
});

// Rein gerätelokale Einstellungen, die man nicht auf mehreren Geräten braucht -> bleiben NUR im localStorage (0 DB-Last!)
const LOCAL_ONLY_SETTING_KEYS = [
  'tourDone', 'dictationMode', 'sidebarCollapsed', 'splitRatio',
  'lastActiveView', 'audioMuted', 'panelWidth', 'scrollPos', 'codengamesPerf'
];
const LOCAL_ONLY = (s) => {
  const out = { emailPassword: s?.emailConfig?.password || '' };
  for (const k of LOCAL_ONLY_SETTING_KEYS) {
    if (s && k in s) out[k] = s[k];
  }
  return out;
};

let syncTimer = null;
let lastLoadedUid = null;
let syncingInFlight = false;
let pendingSync = false;

function safeParse(raw, fallback) {
  if (!raw) return fallback;
  try {
    const val = JSON.parse(raw);
    return val ?? fallback;
  } catch (_) {
    return fallback;
  }
}

function sanitizeId(id, idx = 0) {
  const s = String(id || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return ID_RE.test(s) ? s : `chat_${Date.now()}_${idx}`;
}

function sanitizeMessage(m) {
  if (!m || typeof m !== 'object') return null;
  let text = String(m.text ?? '');
  let displayHTML = typeof m.displayHTML === 'string' ? m.displayHTML : '';
  // Base64-Bilder nicht in Firestore ablegen (1 MB Dokument-Limit schützen)
  if (displayHTML.includes('data:image')) {
    displayHTML = displayHTML.replace(/!\[([^\]]*)\]\(data:image\/[^)]+\)/g, '📷 *Bild: $1*');
    if (displayHTML.includes('data:image')) {
      displayHTML = displayHTML.replace(/data:image\/[^"')\s>]+/g, '#bild-lokal');
    }
  }
  if (text.includes('data:image')) {
    text = text.replace(/data:image\/[^"')\s>]+/g, '[Bild]');
  }
  const out = {
    text: text.slice(0, 120000),
    isUser: !!m.isUser
  };
  if (displayHTML && displayHTML !== out.text) out.displayHTML = displayHTML.slice(0, 120000);
  // Denkprozesse kompakt halten, damit Chat-Dokumente klein bleiben
  if (m.think && typeof m.think === 'object') {
    const compactThink = {
      ...(Number.isFinite(m.think.secs) ? { secs: m.think.secs } : {}),
      ...(Array.isArray(m.think.steps) && m.think.steps.length ? { steps: m.think.steps.slice(0, 12).map(x => String(x).slice(0, 180)) } : {}),
      ...(typeof m.think.text === 'string' && m.think.text.trim() ? { text: m.think.text.slice(0, 800) } : {})
    };
    if (Object.keys(compactThink).length) out.think = compactThink;
  }
  return out;
}

function isUntouchedEmptyDefaultSession(s) {
  return s && (!Array.isArray(s.messages) || s.messages.length === 0)
    && (s.title === 'Neuer Projekt-Chat' || s.title === 'Neuer Chat' || !s.title)
    && !s.pinned && !s.projectId && !s.assistantId;
}

function sanitizeSession(s, idx = 0) {
  if (!s || typeof s !== 'object' || s.temp) return null;
  const msgs = Array.isArray(s.messages) ? s.messages.map(sanitizeMessage).filter(Boolean).slice(-1000) : [];
  return {
    id: sanitizeId(s.id, idx),
    title: String(s.title || 'Neuer Projekt-Chat').slice(0, 200),
    messages: msgs,
    pinned: !!s.pinned,
    unread: !!s.unread,
    ...(s.projectId !== undefined && s.projectId !== null ? { projectId: s.projectId } : {}),
    ...(s.assistantId ? { assistantId: String(s.assistantId).slice(0, 128) } : {}),
    ...(s.createdAt ? { createdAt: String(s.createdAt).slice(0, 64) } : {}),
    ...(s.updatedAt ? { updatedAt: String(s.updatedAt).slice(0, 64) } : {})
  };
}

function stripSecrets(settings) {
  const s = { ...(settings && typeof settings === 'object' ? settings : DEFAULT_SETTINGS()) };
  delete s.apiKey;
  // Gerätelokale UI-Felder nicht in die Cloud-Datenbank schreiben
  for (const k of LOCAL_ONLY_SETTING_KEYS) delete s[k];
  if (s.emailConfig && typeof s.emailConfig === 'object') {
    s.emailConfig = {
      provider: String(s.emailConfig.provider || 'gmail').slice(0, 32),
      address: String(s.emailConfig.address || '').slice(0, 200),
      password: ''
    };
  }
  // Firestore rule erlaubt max 40 Keys in settings – wichtige Felder wie study nie abschneiden
  const priority = ['study', 'humanizer', 'browserAllowedDomains', 'learningProfile', 'weakTopics', 'tutorMode', 'aiPrefs', 'userName', 'persona', 'customPersona', 'fontSize', 'theme', 'instructions', 'memoryOn', 'memoryItems', 'assistants', 'skills', 'webSearch', 'researchDepth', 'designBrand', 'emailConfig'];
  const keys = [...new Set([...priority.filter(k => k in s), ...Object.keys(s)])].slice(0, 40);
  const trimmed = {};
  for (const k of keys) trimmed[k] = s[k];
  return trimmed;
}

function hashStr(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36) + '.' + str.length.toString(36);
}
// Fingerabdruck eines (bereinigten) Chats inkl. Position; Zeitstempel zählen nicht mit
function sigOf(clean, idx) {
  return hashStr(JSON.stringify([idx, clean.title, clean.messages, !!clean.pinned, !!clean.unread, clean.projectId ?? null, clean.assistantId || null]));
}
function getSyncState(uid) {
  const st = safeParse(localStorage.getItem(LOCAL_SYNC_KEY), null);
  return st && st.uid === uid ? { ...st, sigs: st.sigs && typeof st.sigs === 'object' ? st.sigs : null } : null;
}
function setSyncState(st) {
  try { localStorage.setItem(LOCAL_SYNC_KEY, JSON.stringify(st)); } catch (_) {}
}
function markDirty(uid, { settings = false } = {}) {
  if (!uid) return;
  const st = getSyncState(uid) || { uid, sigs: null, user: null };
  if (!st.dirty || (settings && !st.settingsDirty)) {
    st.dirty = true;
    if (settings) st.settingsDirty = true;
    setSyncState(st);
  }
}
const dbUnavailable = () => dbState.reason === 'quota' || dbState.reason === 'denied' || dbState.reason === 'offline';

function hasRealContent(sessions) {
  return Array.isArray(sessions) && sessions.some(s => !s.temp && Array.isArray(s.messages) && s.messages.length > 0);
}

async function writeToFirestore(uid, sessions, settings) {
  if (!uid || !fbAuth.currentUser || fbAuth.currentUser.uid !== uid) return false;
  if (!fbAuth.currentUser.emailVerified) {
    // Firestore Rules verlangen eine bestätigte E-Mail-Adresse; Backend-Endpunkt als Fallback vermeiden wir hier, damit Firestore-Regeln konsistent bleiben
    return false;
  }
  const nowIso = new Date().toISOString();
  const cleanSessions = (Array.isArray(sessions) ? sessions : [])
    .filter(s => !isUntouchedEmptyDefaultSession(s))
    .map((s, idx) => sanitizeSession(s, idx))
    .filter(Boolean)
    .slice(0, 300);
  const cleanSettings = stripSecrets(settings);

  const prev = getSyncState(uid);
  const userPayload = {
    uid,
    settings: cleanSettings,
    sessionOrder: cleanSessions.map(s => s.id)
  };
  const userSig = hashStr(JSON.stringify(userPayload));
  if (!prev || prev.user !== userSig) {
    try {
      await setDoc(doc(db, 'user_data', uid), { ...userPayload, updatedAt: nowIso }, { merge: true });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `user_data/${uid}`);
    }
  }

  // Welche Chats liegen schon in user_data/{uid}/sessions? Normalerweise aus dem letzten Abgleich bekannt,
  // nur ohne bekannten Stand wird die Liste einmal gelesen.
  let known = prev?.sigs || null;
  if (!known) {
    known = {};
    try {
      const snap = await getDocs(collection(db, 'user_data', uid, 'sessions'));
      snap.forEach(d => { known[d.id] = 'unbekannt'; });
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, `user_data/${uid}/sessions`);
    }
  }

  const nextSigs = {};
  const ops = [];
  cleanSessions.forEach((s, idx) => {
    const sig = sigOf(s, idx);
    nextSigs[s.id] = sig;
    if (known[s.id] === sig) return; // unverändert: nichts schreiben
    ops.push({
      type: 'set',
      ref: doc(db, 'user_data', uid, 'sessions', s.id),
      data: {
        id: s.id,
        uid,
        title: s.title,
        messages: s.messages,
        pinned: !!s.pinned,
        unread: !!s.unread,
        ...(s.projectId !== undefined && s.projectId !== null ? { projectId: s.projectId } : {}),
        ...(s.assistantId ? { assistantId: s.assistantId } : {}),
        orderIndex: idx,
        createdAt: s.createdAt || nowIso,
        updatedAt: nowIso
      }
    });
  });
  for (const oldId of Object.keys(known)) {
    if (!(oldId in nextSigs)) {
      ops.push({ type: 'delete', ref: doc(db, 'user_data', uid, 'sessions', oldId) });
    }
  }

  // Batches à max 400 Operationen ausführen
  for (let i = 0; i < ops.length; i += 400) {
    const batch = writeBatch(db);
    for (const op of ops.slice(i, i + 400)) {
      if (op.type === 'set') batch.set(op.ref, op.data);
      else batch.delete(op.ref);
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `user_data/${uid}/sessions`);
    }
  }
  setSyncState({ uid, sigs: nextSigs, user: userSig, dirty: false, settingsDirty: false });
  return true;
}

async function flushCloudSync() {
  if (!auth.currentUser) return false;
  if (syncingInFlight) {
    pendingSync = true;
    return false;
  }
  syncingInFlight = true;
  try {
    const uid = auth.currentUser.uid;
    const rawSessions = Storage.getSessions();
    const rawSettings = Storage.getSettings();
    // Unberührte leere Standard-Chats & rein gerätelokale Einstellungen nicht in die DB schieben
    const cleanSessions = (Array.isArray(rawSessions) ? rawSessions : [])
      .filter(s => !isUntouchedEmptyDefaultSession(s))
      .map((s, idx) => sanitizeSession(s, idx))
      .filter(Boolean)
      .slice(0, 300);
    const cleanSettings = stripSecrets(rawSettings);
    const sessionOrder = cleanSessions.map(s => s.id);
    const userSig = hashStr(JSON.stringify({ uid, settings: cleanSettings, sessionOrder }));

    const prev = getSyncState(uid);
    const nextSigs = {};
    const changedSessions = [];
    cleanSessions.forEach((s, idx) => {
      const sig = sigOf(s, idx);
      nextSigs[s.id] = sig;
      if (!prev?.sigs || prev.sigs[s.id] !== sig) {
        changedSessions.push({ ...s, orderIndex: idx });
      }
    });
    const deleteIds = prev?.sigs
      ? Object.keys(prev.sigs).filter(id => !(id in nextSigs))
      : [];
    const userMetaChanged = !prev || prev.user !== userSig;

    // Wenn sich für die Cloud nichts geändert hat (z. B. nur lokale Einstellung), 0 DB-Writes!
    if (prev?.sigs && !userMetaChanged && !changedSessions.length && !deleteIds.length) {
      setSyncState({ ...prev, dirty: false, settingsDirty: false });
      return true;
    }

    markDirty(uid);
    // Delta-Sync über /api/data (schreibt nur geänderte Chats statt jedes Mal alle 300!)
    const payload = prev?.sigs
      ? {
          delta: true,
          upsertSessions: changedSessions,
          deleteIds,
          sessionOrder,
          ...(userMetaChanged ? { settings: cleanSettings } : {})
        }
      : { sessions: cleanSessions, settings: cleanSettings };

    const apiRes = await apiJson('/data', { method: 'PUT', body: JSON.stringify(payload) }).catch(() => null);
    if (apiRes?.ok) {
      setSyncState({ uid, sigs: nextSigs, user: userSig, dirty: false, settingsDirty: false });
      return true;
    }
    // Fallback: direkt über Client-Firestore, falls Server-API nicht erreichbar
    if (dbState.reason === 'denied' || dbState.reason === 'offline' || dbState.reason === 'quota') return false;
    return await writeToFirestore(uid, rawSessions, rawSettings);
  } catch (e) {
    console.error('Cloud Sync Error:', e);
    if (e?.code === 'resource-exhausted' || /quota|resource.exhausted/i.test(String(e?.message || e))) {
      Object.assign(dbState, { ok: false, reason: 'quota' });
    }
    return false;
  } finally {
    syncingInFlight = false;
    if (pendingSync) {
      pendingSync = false;
      setTimeout(() => { flushCloudSync(); }, 600);
    }
  }
}

// Änderungen, die ohne Datenbank gemacht wurden, mit dem Cloud-Stand zusammenführen.
// Mit bekanntem letzten Abgleich (st.sigs) wird genau unterschieden, wer was geändert hat;
// ohne (ältere Version) gewinnt der Chat mit mehr Nachrichten.
function mergeOffline(localSessions, remote, st) {
  const local = (Array.isArray(localSessions) ? localSessions : []).map((x, i) => sanitizeSession(x, i)).filter(Boolean);
  const base = st.sigs || null;
  const remoteById = new Map(remote.map(r => [r.id, r]));
  const out = []; const used = new Set();
  local.forEach((l, i) => {
    const r = remoteById.get(l.id);
    let pick = l;
    if (r) {
      if (base) pick = base[l.id] && base[l.id] === sigOf(l, i) ? r : l; // lokal unverändert → Cloud-Stand nehmen
      else pick = (r.messages?.length || 0) > (l.messages?.length || 0) ? r : l;
    } else if (base && base[l.id]) {
      return; // war synchron, wurde aber auf einem anderen Gerät gelöscht
    }
    out.push(pick); used.add(l.id);
  });
  remote.forEach((r) => {
    if (used.has(r.id)) return;
    if (base && base[r.id] && !local.some(l => l.id === r.id)) return; // lokal gelöscht
    out.push(r);
  });
  return out;
}

export const Storage = {
  getSessions: () => {
    const cachedUid = localStorage.getItem(LOCAL_UID_KEY);
    const activeUid = auth.currentUser?.uid || null;
    if (activeUid && cachedUid && cachedUid !== activeUid) {
      // Anderer Nutzer eingeloggt: alten lokalen Cache nicht vermischen
      return [];
    }
    const parsed = safeParse(localStorage.getItem(LOCAL_SESSIONS_KEY), []);
    return Array.isArray(parsed) ? parsed : [];
  },

  saveSessions: (sessions) => {
    const clean = (Array.isArray(sessions) ? sessions : []).filter(s => s && !s.temp);
    if (auth.currentUser?.uid) localStorage.setItem(LOCAL_UID_KEY, auth.currentUser.uid);
    try {
      localStorage.setItem(LOCAL_SESSIONS_KEY, JSON.stringify(clean));
    } catch (e) {
      // Falls localStorage wegen alter Bilder voll ist, bereinigte Version speichern
      const stripped = clean.map((s, i) => sanitizeSession(s, i)).filter(Boolean);
      try { localStorage.setItem(LOCAL_SESSIONS_KEY, JSON.stringify(stripped)); } catch (_) {}
    }
    markDirty(auth.currentUser?.uid);
    mirrorTopChatsToSw(auth.currentUser?.uid, clean, Storage.getSettings());
    Storage.syncToCloud();
  },

  createNewSession: () => {
    const now = new Date().toISOString();
    return {
      id: String(Date.now()), // ältere Chats können noch „au_…“-Ids haben (aus der Aurelius-Zeit) – die bleiben ganz normal sichtbar
      title: 'Neuer Projekt-Chat',
      messages: [],
      createdAt: now,
      updatedAt: now
    };
  },

  getSettings: () => {
    const parsed = safeParse(localStorage.getItem(LOCAL_SETTINGS_KEY), null);
    return parsed && typeof parsed === 'object' ? { ...DEFAULT_SETTINGS(), ...parsed } : DEFAULT_SETTINGS();
  },

  saveSettings: (settings) => {
    if (auth.currentUser?.uid) localStorage.setItem(LOCAL_UID_KEY, auth.currentUser.uid);
    localStorage.setItem(LOCAL_SETTINGS_KEY, JSON.stringify(settings));
    markDirty(auth.currentUser?.uid, { settings: true });
    mirrorTopChatsToSw(auth.currentUser?.uid, Storage.getSessions(), settings);
    Storage.syncToCloud();
  },

  deleteSessionFromCloud: async (sessionId) => {
    const uid = auth.currentUser?.uid;
    if (!uid || !fbAuth.currentUser || fbAuth.currentUser.uid !== uid) return;
    if (!fbAuth.currentUser.emailVerified) return;
    const cleanId = sanitizeId(sessionId);
    try {
      await deleteDoc(doc(db, 'user_data', uid, 'sessions', cleanId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `user_data/${uid}/sessions/${cleanId}`);
    }
  },

  clearLocalUserCache: () => {
    clearTimeout(syncTimer);
    lastLoadedUid = null;
    localStorage.removeItem(LOCAL_SESSIONS_KEY);
    localStorage.removeItem(LOCAL_UID_KEY);
    localStorage.removeItem(LOCAL_SYNC_KEY);
    clearOfflineUserData();
  },

  syncToCloud: () => {
    if (!auth.currentUser) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => { flushCloudSync(); }, 4000);
  },

  syncNow: () => {
    if (!auth.currentUser) return Promise.resolve(false);
    clearTimeout(syncTimer);
    return flushCloudSync();
  },

  loadFromCloud: async () => {
    const user = auth.currentUser;
    if (!user) return false;
    const uid = user.uid;
    const cachedUid = localStorage.getItem(LOCAL_UID_KEY);
    const sameOrLegacyLocal = !cachedUid || cachedUid === uid;
    const localSessions = sameOrLegacyLocal ? safeParse(localStorage.getItem(LOCAL_SESSIONS_KEY), []) : [];
    const localOnlySaved = LOCAL_ONLY(Storage.getSettings());
    const localPw = localOnlySaved.emailPassword;

    let remoteSessions = [];
    let remoteSettings = null;
    let remoteFound = false;
    let apiOfflineCached = false;
    let loadFailed = false;

    // Primär über /api/data laden (einheitliche Quelle für alle Geräte/Apps + SW-Offline-Fallback)
    try {
      const apiData = await apiJson('/data');
      if (apiData?.exists) {
        remoteFound = true;
        if (apiData.offlineCached) apiOfflineCached = true;
        if (Array.isArray(apiData.sessions)) remoteSessions = apiData.sessions;
        if (apiData.settings && typeof apiData.settings === 'object') remoteSettings = apiData.settings;
      }
    } catch (_) {}

    // Fallback über Client-Firestore, falls /api/data noch nichts hat und Netz da ist
    if ((!remoteFound || (!hasRealContent(remoteSessions) && !apiOfflineCached)) && dbState.reason !== 'quota' && dbState.reason !== 'offline') {
      try {
        const userSnap = await getDoc(doc(db, 'user_data', uid));
        const userDoc = userSnap.exists() ? userSnap.data() : null;
        if (userDoc) {
          remoteFound = true;
          if (!remoteSettings && userDoc.settings && typeof userDoc.settings === 'object') {
            remoteSettings = userDoc.settings;
          }
        }

        const sessionsRef = collection(db, 'user_data', uid, 'sessions');
        let sessSnap;
        try {
          sessSnap = await getDocs(query(sessionsRef, orderBy('orderIndex', 'asc')));
        } catch (_) {
          sessSnap = await getDocs(sessionsRef);
        }

        const byId = new Map();
        sessSnap.forEach((d) => {
          const val = d.data();
          if (val && typeof val === 'object') {
            byId.set(val.id || d.id, { ...val, id: String(val.id || d.id) });
          }
        });

        if (byId.size > 0) {
          remoteFound = true;
          const order = Array.isArray(userDoc?.sessionOrder) ? userDoc.sessionOrder.map(String) : [];
          const fsSessions = [];
          if (order.length) {
            for (const id of order) {
              if (byId.has(id)) {
                fsSessions.push(byId.get(id));
                byId.delete(id);
              }
            }
          }
          const rest = Array.from(byId.values()).sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));
          fsSessions.push(...rest);
          if (fsSessions.length > remoteSessions.length) remoteSessions = fsSessions;
        } else if (Array.isArray(userDoc?.sessions) && userDoc.sessions.length > remoteSessions.length) {
          remoteFound = true;
          remoteSessions = userDoc.sessions;
        }
      } catch (error) {
        if (error?.code === 'permission-denied') {
          handleFirestoreError(error, OperationType.GET, `user_data/${uid}`);
        }
        if (error?.code === 'resource-exhausted' || /quota|resource.exhausted/i.test(String(error?.message || error))) {
          Object.assign(dbState, { ok: false, reason: 'quota' });
        } else if (!remoteFound) {
          loadFailed = true;
        }
        console.error('Firestore Load Error:', error);
      }
    }

    if (loadFailed && !remoteFound) return false;

    const syncStBefore = sameOrLegacyLocal ? getSyncState(uid) : null;
    const localSettings = sameOrLegacyLocal ? Storage.getSettings() : DEFAULT_SETTINGS();

    localStorage.setItem(LOCAL_UID_KEY, uid);

    // Wenn lokal echte Chats existieren, die Cloud aber leer ist, diese einmalig in Firebase sichern statt zu überschreiben!
    if (!hasRealContent(remoteSessions) && hasRealContent(localSessions)) {
      remoteSessions = localSessions.filter(s => !s.temp);
      if (fbAuth.currentUser?.emailVerified) {
        writeToFirestore(uid, remoteSessions, remoteSettings || localSettings).catch(() => {});
      }
      remoteFound = true;
    }

    if (remoteFound && remoteSessions.length > 0) {
      let normalized = remoteSessions.map((s, idx) => sanitizeSession(s, idx)).filter(Boolean);
      if (apiOfflineCached) {
        // Offline-Cache liefert nur die letzten 5 Chats: vorhandene ältere lokale Chats behalten
        const merged = window.CodenOffline?.mergeOfflineChatsWithLocal
          ? window.CodenOffline.mergeOfflineChatsWithLocal(localSessions, normalized)
          : (localSessions.length ? localSessions : normalized);
        localStorage.setItem(LOCAL_SESSIONS_KEY, JSON.stringify(merged));
      } else {
        const remoteSigs = {}; normalized.forEach((x, i) => { remoteSigs[x.id] = sigOf(x, i); });
        const merged = syncStBefore?.dirty ? mergeOffline(localSessions, normalized, syncStBefore) : null;
        // Basis für spätere Abgleiche: das, was jetzt wirklich in der Cloud liegt
        setSyncState({ uid, sigs: remoteSigs, user: syncStBefore?.user || null, dirty: !!(merged || syncStBefore?.settingsDirty), settingsDirty: !!syncStBefore?.settingsDirty });
        if (merged) normalized = merged;
        localStorage.setItem(LOCAL_SESSIONS_KEY, JSON.stringify(normalized));
        mirrorTopChatsToSw(uid, normalized, remoteSettings || localSettings);
        if (merged) setTimeout(() => { flushCloudSync(); }, 500);
      }
    } else if (cachedUid && cachedUid !== uid) {
      localStorage.setItem(LOCAL_SESSIONS_KEY, JSON.stringify([]));
    }

    if (remoteSettings) {
      let mergedSettings;
      let needPushSettings = false;
      if (syncStBefore?.settingsDirty) {
        // Lokale Änderungen wurden noch nicht synchronisiert → nicht mit altem Cloud-Stand überschreiben!
        mergedSettings = { ...DEFAULT_SETTINGS(), ...remoteSettings, ...localSettings };
        if (localSettings.study || remoteSettings.study) {
          const locStudy = localSettings.study || {};
          const remStudy = remoteSettings.study || {};
          mergedSettings.study = { ...remStudy, ...locStudy };
          if (locStudy.handwriting || remStudy.handwriting) {
            mergedSettings.study.handwriting = mergeHandwriting(locStudy.handwriting, remStudy.handwriting);
          }
        }
        needPushSettings = true;
      } else {
        mergedSettings = { ...DEFAULT_SETTINGS(), ...remoteSettings };
        const locHw = localSettings?.study?.handwriting;
        const remHw = remoteSettings?.study?.handwriting;
        const locTrained = (locHw?.profiles || []).reduce((n, p) => n + trainedCount(p), 0);
        if (sameOrLegacyLocal && locTrained > 0) {
          const combinedHw = mergeHandwriting(locHw, remHw);
          const remTrained = (remHw?.profiles || []).reduce((n, p) => n + trainedCount(p), 0);
          if (JSON.stringify(combinedHw) !== JSON.stringify(remHw) || remTrained < locTrained) {
            mergedSettings.study = { ...(mergedSettings.study || {}), handwriting: combinedHw };
            needPushSettings = true;
          }
        }
      }
      if (mergedSettings.emailConfig) mergedSettings.emailConfig.password = localPw;
      for (const k of LOCAL_ONLY_SETTING_KEYS) {
        if (k in localOnlySaved) mergedSettings[k] = localOnlySaved[k];
      }
      localStorage.setItem(LOCAL_SETTINGS_KEY, JSON.stringify(mergedSettings));
      if (needPushSettings) setTimeout(() => { flushCloudSync(); }, 400);
    } else if (sameOrLegacyLocal && syncStBefore?.settingsDirty) {
      setTimeout(() => { flushCloudSync(); }, 400);
    }

    lastLoadedUid = uid;
    return remoteFound;
  },

  lastLoadedUid: () => lastLoadedUid
};

if (typeof window !== 'undefined') {
  const flushPending = () => {
    const uid = auth.currentUser?.uid;
    const st = uid ? getSyncState(uid) : null;
    if (st && (st.dirty || st.settingsDirty)) Storage.syncNow();
  };
  window.addEventListener('pagehide', flushPending);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushPending(); });
}
