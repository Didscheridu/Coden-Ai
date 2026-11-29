// shared/offline-core.js – Gemeinsame Offline- & Service-Worker-Helfer (SW, Browser & Node-Tests).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CodenOffline = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const MAX_OFFLINE_CHATS = 5;
  const MAX_OFFLINE_BRIEFS = 15;
  const UID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

  function decodeBase64Url(str) {
    const clean = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
    const pad = '='.repeat((4 - (clean.length % 4)) % 4);
    const b64 = clean + pad;
    if (typeof atob === 'function') {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new TextDecoder().decode(bytes);
    }
    return Buffer.from(b64, 'base64').toString('utf8');
  }

  // Nutzt ausschließlich die UID aus dem JWT-Payload als lokalen Cache-Partitionsschlüssel
  function extractUidFromJwt(authHeader) {
    const raw = String(authHeader || '').trim();
    const token = raw.replace(/^Bearer\s+/i, '').trim();
    const parts = token.split('.');
    if (parts.length !== 3 || !parts[1]) return null;
    try {
      const payload = JSON.parse(decodeBase64Url(parts[1]));
      const uid = String(payload?.user_id || payload?.sub || '').trim();
      return UID_RE.test(uid) ? uid : null;
    } catch (_) {
      return null;
    }
  }

  function sanitizeOfflineMessage(m) {
    if (!m || typeof m !== 'object') return null;
    let text = String(m.text ?? '');
    let displayHTML = typeof m.displayHTML === 'string' ? m.displayHTML : '';
    if (displayHTML.includes('data:image')) {
      displayHTML = displayHTML.replace(/!\[([^\]]*)\]\(data:image\/[^)]+\)/g, '📷 *Bild: $1*');
      displayHTML = displayHTML.replace(/data:image\/[^"')\s>]+/g, '#bild-lokal');
    }
    if (text.includes('data:image')) {
      text = text.replace(/data:image\/[^"')\s>]+/g, '[Bild]');
    }
    const out = { text: text.slice(0, 120000), isUser: !!m.isUser };
    if (displayHTML && displayHTML !== out.text) out.displayHTML = displayHTML.slice(0, 120000);
    if (m.think && typeof m.think === 'object') {
      out.think = {
        ...(Number.isFinite(m.think.secs) ? { secs: m.think.secs } : {}),
        ...(Array.isArray(m.think.steps) ? { steps: m.think.steps.slice(0, 40).map(x => String(x).slice(0, 300)) } : {}),
        ...(typeof m.think.text === 'string' && m.think.text.trim() ? { text: m.think.text.slice(0, 3000) } : {})
      };
    }
    return out;
  }

  function tsOf(s) {
    const t = Date.parse(s?.updatedAt || s?.createdAt || 0);
    return Number.isFinite(t) ? t : 0;
  }

  function sortAndTrimTopChats(sessions, limit = MAX_OFFLINE_CHATS) {
    const list = (Array.isArray(sessions) ? sessions : []).filter(s => s && typeof s === 'object' && !s.temp);
    const ranked = list
      .map((s, idx) => ({ s, idx, ts: tsOf(s) }))
      .sort((a, b) => (b.ts - a.ts) || (a.idx - b.idx))
      .slice(0, Math.max(1, limit));

    return ranked.map(({ s }, idx) => ({
      id: String(s.id || `chat_${idx}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128),
      title: String(s.title || 'Neuer Projekt-Chat').slice(0, 200),
      messages: (Array.isArray(s.messages) ? s.messages.map(sanitizeOfflineMessage).filter(Boolean).slice(-200) : []),
      pinned: !!s.pinned,
      unread: !!s.unread,
      ...(s.projectId !== undefined && s.projectId !== null ? { projectId: s.projectId } : {}),
      ...(s.assistantId ? { assistantId: String(s.assistantId).slice(0, 128) } : {}),
      ...(s.createdAt ? { createdAt: String(s.createdAt).slice(0, 64) } : {}),
      ...(s.updatedAt ? { updatedAt: String(s.updatedAt).slice(0, 64) } : {})
    }));
  }

  function stripSettingsForOffline(settings) {
    if (!settings || typeof settings !== 'object') return {};
    const copy = { ...settings };
    delete copy.apiKey;
    if (copy.emailConfig && typeof copy.emailConfig === 'object') {
      copy.emailConfig = {
        provider: String(copy.emailConfig.provider || 'gmail').slice(0, 32),
        address: String(copy.emailConfig.address || '').slice(0, 200),
        password: ''
      };
    }
    return copy;
  }

  function mergeOfflineChatsWithLocal(localSessions, cachedSessions) {
    const local = Array.isArray(localSessions) ? localSessions.filter(s => s && !s.temp) : [];
    const cached = Array.isArray(cachedSessions) ? cachedSessions.filter(s => s && !s.temp) : [];
    if (!local.length) return cached;
    if (!cached.length) return local;
    const byId = new Map(local.map(s => [String(s.id), s]));
    for (const c of cached) {
      const id = String(c.id);
      const ex = byId.get(id);
      if (!ex) {
        byId.set(id, c);
      } else if (tsOf(c) > tsOf(ex) || ((c.messages?.length || 0) > (ex.messages?.length || 0) && tsOf(c) === tsOf(ex))) {
        byId.set(id, c);
      }
    }
    const merged = Array.from(byId.values());
    merged.sort((a, b) => tsOf(b) - tsOf(a));
    return merged;
  }

  function offlineUserPrefix(uid) {
    return UID_RE.test(String(uid || '')) ? `/__offline/u/${uid}/` : null;
  }

  function offlineChatCacheUrl(uid) {
    const p = offlineUserPrefix(uid);
    return p ? `${p}chats-top5` : null;
  }

  function offlineBriefListCacheUrl(uid) {
    const p = offlineUserPrefix(uid);
    return p ? `${p}brief-list` : null;
  }

  function offlineBriefItemCacheUrl(uid, id) {
    const p = offlineUserPrefix(uid);
    const num = parseInt(id, 10);
    return p && Number.isFinite(num) && num > 0 ? `${p}brief/${num}` : null;
  }

  function isShellAssetRequest(urlStr, selfOrigin) {
    let u;
    try { u = new URL(urlStr, selfOrigin); } catch (_) { return false; }
    if (u.origin === selfOrigin) {
      const p = u.pathname;
      if (p === '/sw.js' || p.startsWith('/api/') || p.startsWith('/__offline/')) return false;
      if (p === '/' || p === '/index.html' || p === '/manifest.webmanifest') return true;
      return /^\/(css|js|shared|images|kit)\//.test(p);
    }
    return u.origin === 'https://www.gstatic.com' && u.pathname.startsWith('/firebasejs/');
  }

  return {
    MAX_OFFLINE_CHATS,
    MAX_OFFLINE_BRIEFS,
    extractUidFromJwt,
    sortAndTrimTopChats,
    stripSettingsForOffline,
    mergeOfflineChatsWithLocal,
    offlineUserPrefix,
    offlineChatCacheUrl,
    offlineBriefListCacheUrl,
    offlineBriefItemCacheUrl,
    isShellAssetRequest
  };
});
