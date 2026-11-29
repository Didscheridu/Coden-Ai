// js/offline-sw.js – Service-Worker-Registrierung, Offline-Cache-Synchronisierung (letzte 5 Chats & Morgenbriefe) & Status-Hinweis.
import { auth } from './auth.js';

const DATA_CACHE = 'coden-offline-data-v2';
let regPromise = null;
let lastMirroredHash = '';
let offlinePillEl = null;

function offlineCore() {
  return window.CodenOffline || null;
}

export function registerOfflineSw() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return Promise.resolve(null);
  if (!regPromise) {
    regPromise = navigator.serviceWorker.register('/sw.js', { scope: '/' })
      .then(() => navigator.serviceWorker.ready)
      .catch(() => null);
  }
  return regPromise;
}

export const ensureSwReady = registerOfflineSw;

function jsonResp(payload) {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Coden-Offline-Cache': '1'
    }
  });
}

// Spiegelt die letzten 5 Chats in den SW-Cache (funktioniert über postMessage + direktes CacheStorage auch beim ersten Besuch)
export async function mirrorTopChatsToSw(uid, sessions, settings) {
  const OC = offlineCore();
  if (!uid || !OC || typeof caches === 'undefined') return;
  const top5 = OC.sortAndTrimTopChats(sessions, OC.MAX_OFFLINE_CHATS);
  const sig = uid + ':' + top5.map(s => `${s.id}@${s.messages?.length || 0}@${s.updatedAt || ''}`).join('|');
  if (sig === lastMirroredHash) return;
  lastMirroredHash = sig;

  const cleanSettings = OC.stripSettingsForOffline(settings);
  const swCtrl = navigator.serviceWorker?.controller;
  if (swCtrl) {
    try {
      swCtrl.postMessage({ type: 'CACHE_TOP_CHATS', uid, sessions: top5, settings: cleanSettings });
      return;
    } catch (_) {}
  }
  try {
    const cache = await caches.open(DATA_CACHE);
    const key = OC.offlineChatCacheUrl(uid);
    if (key) {
      await cache.put(key, jsonResp({
        exists: top5.length > 0,
        offlineCached: true,
        cachedAt: new Date().toISOString(),
        sessions: top5,
        settings: cleanSettings
      }));
    }
  } catch (_) {}
}

export async function isBriefCachedOffline(uid, id) {
  const OC = offlineCore();
  if (!uid || !OC || typeof caches === 'undefined') return false;
  const key = OC.offlineBriefItemCacheUrl(uid, id);
  if (!key) return false;
  try {
    const cache = await caches.open(DATA_CACHE);
    return !!(await cache.match(key));
  } catch (_) {
    return false;
  }
}

export async function getOfflineCacheStats(uid = auth.currentUser?.uid) {
  const OC = offlineCore();
  if (!uid || !OC || typeof caches === 'undefined') return { chats: 0, briefs: 0 };
  try {
    const cache = await caches.open(DATA_CACHE);
    const chatRes = await cache.match(OC.offlineChatCacheUrl(uid));
    let chats = 0;
    if (chatRes) {
      const data = await chatRes.json().catch(() => null);
      chats = Array.isArray(data?.sessions) ? data.sessions.length : 0;
    }
    const prefix = OC.offlineUserPrefix(uid) + 'brief/';
    const keys = await cache.keys();
    const briefs = keys.filter(k => new URL(k.url).pathname.startsWith(prefix)).length;
    return { chats, briefs };
  } catch (_) {
    return { chats: 0, briefs: 0 };
  }
}

export async function clearOfflineUserData(uid) {
  lastMirroredHash = '';
  const OC = offlineCore();
  const prefix = uid && OC ? OC.offlineUserPrefix(uid) : '/__offline/u/';
  try {
    navigator.serviceWorker?.controller?.postMessage({ type: 'CLEAR_USER_OFFLINE_CACHE', uid: uid || null });
  } catch (_) {}
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(DATA_CACHE);
      const keys = await cache.keys();
      await Promise.all(keys.map(k => (new URL(k.url).pathname.startsWith(prefix) ? cache.delete(k) : Promise.resolve())));
    } catch (_) {}
  }
}

export async function updateOfflineIndicator() {
  if (!offlinePillEl) return;
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (!offline) {
    offlinePillEl.classList.add('hidden');
    return;
  }
  const stats = await getOfflineCacheStats();
  const txtEl = offlinePillEl.querySelector('.coden-offline-text');
  if (txtEl) {
    const parts = [];
    if (stats.chats) parts.push(`${stats.chats} Chat${stats.chats === 1 ? '' : 's'}`);
    if (stats.briefs) parts.push(`${stats.briefs} Brief${stats.briefs === 1 ? '' : 'e'}`);
    txtEl.textContent = parts.length
      ? `Offline-Modus · Lokal verfügbar: ${parts.join(' · ')}`
      : 'Offline-Modus · Eingeschränkte Verbindung';
  }
  offlinePillEl.classList.remove('hidden');
}

export function mountOfflineIndicator() {
  if (typeof document === 'undefined' || offlinePillEl) return;
  offlinePillEl = document.createElement('div');
  offlinePillEl.id = 'coden-offline-pill';
  offlinePillEl.className = 'db-banner hidden';
  offlinePillEl.setAttribute('role', 'status');
  offlinePillEl.setAttribute('aria-live', 'polite');

  const dot = document.createElement('span');
  dot.className = 'material-symbols-outlined';
  dot.style.fontSize = '17px';
  dot.textContent = 'cloud_off';

  const text = document.createElement('span');
  text.className = 'coden-offline-text';
  text.textContent = 'Offline-Modus';

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'db-banner-x';
  closeBtn.setAttribute('aria-label', 'Offline-Hinweis schließen');
  closeBtn.textContent = '×';
  closeBtn.addEventListener('click', () => offlinePillEl?.classList.add('hidden'));

  offlinePillEl.append(dot, text, closeBtn);
  document.body.appendChild(offlinePillEl);

  window.addEventListener('offline', () => { updateOfflineIndicator(); });
  window.addEventListener('online', () => { updateOfflineIndicator(); });
  updateOfflineIndicator();
}
