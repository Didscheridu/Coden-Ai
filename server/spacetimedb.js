// server/spacetimedb.js – SpacetimeDB (https://spacetimedb.com/) Client für CodenGames
// Offizielle v1 HTTP-API:
// - GET  /v1/database/:module/identity       (Health / Probe)
// - POST /v1/database/:module/sql            (SQL-Abfragen)
// - POST /v1/database/:module/call/:reducer  (Reducer-Aufrufe für Profile, Stats & Chats)
// - Live-Übertragung im Browser läuft über wss://<host>/v1/database/:module/subscribe (v1.json.spacetimedb)
const fs = require('fs');
const path = require('path');

const DEFAULT_STDB_URL = 'https://maincloud.spacetimedb.com';
const STDB_TIMEOUT_MS = 4000;
const COOLDOWN_MS = 30_000;

let testOverride = null;
let state = {
  ready: null, // null = ungeprüft, true = erreichbar, false = nicht erreichbar
  identity: '',
  lastError: '',
  lastCheckedAt: 0,
  cooldownUntil: 0
};

function config() {
  if (testOverride) {
    return {
      url: String(testOverride.url || '').replace(/\/$/, ''),
      module: String(testOverride.module || '').trim(),
      token: String(testOverride.token || '').trim(),
      fetchImpl: testOverride.fetchImpl || globalThis.fetch,
      enabled: !!testOverride.url && !!testOverride.module
    };
  }
  const url = String(process.env.SPACETIMEDB_URL || DEFAULT_STDB_URL).trim().replace(/\/$/, '');
  const moduleName = String(process.env.SPACETIMEDB_MODULE || '').trim();
  const token = String(process.env.SPACETIMEDB_TOKEN || '').trim();
  return {
    url,
    module: moduleName,
    token,
    fetchImpl: globalThis.fetch,
    enabled: /^https?:\/\//i.test(url) && !!moduleName
  };
}

function configure(opts) {
  testOverride = opts ? { ...opts } : null;
  resetState();
}

function resetState() {
  state = { ready: null, identity: '', lastError: '', lastCheckedAt: 0, cooldownUntil: 0 };
}

function isConfigured() {
  return config().enabled;
}

function getPublicConfig() {
  const cfg = config();
  return {
    configured: cfg.enabled,
    url: cfg.url,
    module: cfg.module || null
  };
}

function getStatus() {
  const cfg = config();
  return {
    configured: cfg.enabled,
    url: cfg.url,
    module: cfg.module || null,
    ready: state.ready,
    identity: state.identity || null,
    lastError: state.lastError || null,
    lastCheckedAt: state.lastCheckedAt ? new Date(state.lastCheckedAt).toISOString() : null
  };
}

function getModuleSource() {
  try {
    return fs.readFileSync(path.join(__dirname, '..', 'db', 'spacetimedb', 'src', 'index.ts'), 'utf8');
  } catch (_) {
    return '';
  }
}

function headersOf(cfg, contentType) {
  const h = {};
  if (contentType) h['Content-Type'] = contentType;
  if (cfg.token) h.Authorization = `Bearer ${cfg.token}`;
  return h;
}

function markOk(identity = '') {
  state.ready = true;
  if (identity) state.identity = String(identity).trim().slice(0, 96);
  state.lastError = '';
  state.lastCheckedAt = Date.now();
  state.cooldownUntil = 0;
}

function markErr(msg) {
  state.ready = false;
  state.lastError = String(msg || 'SpacetimeDB nicht erreichbar').slice(0, 220);
  state.lastCheckedAt = Date.now();
  state.cooldownUntil = Date.now() + COOLDOWN_MS;
}

async function probe() {
  state.cooldownUntil = 0;
  const cfg = config();
  if (!cfg.enabled) {
    state.ready = null;
    state.lastError = 'SPACETIMEDB_MODULE ist noch nicht gesetzt.';
    return getStatus();
  }
  try {
    const res = await cfg.fetchImpl(`${cfg.url}/v1/database/${encodeURIComponent(cfg.module)}/identity`, {
      method: 'GET',
      headers: headersOf(cfg),
      signal: AbortSignal.timeout(STDB_TIMEOUT_MS)
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 120)}`);
    markOk(text);
  } catch (e) {
    markErr(e?.message || String(e));
  }
  return getStatus();
}

async function callReducer(reducer, args) {
  const cfg = config();
  if (!cfg.enabled) return { ok: false, skipped: true };
  if (state.cooldownUntil && Date.now() < state.cooldownUntil) return { ok: false, skipped: true };
  try {
    const res = await cfg.fetchImpl(`${cfg.url}/v1/database/${encodeURIComponent(cfg.module)}/call/${encodeURIComponent(reducer)}`, {
      method: 'POST',
      headers: headersOf(cfg, 'application/json'),
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(STDB_TIMEOUT_MS)
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Reducer ${reducer} HTTP ${res.status}: ${text.slice(0, 120)}`);
    }
    markOk();
    return { ok: true };
  } catch (e) {
    markErr(e?.message || String(e));
    return { ok: false, error: state.lastError };
  }
}

async function querySql(sql) {
  const cfg = config();
  if (!cfg.enabled) return null;
  if (state.cooldownUntil && Date.now() < state.cooldownUntil) return null;
  try {
    const res = await cfg.fetchImpl(`${cfg.url}/v1/database/${encodeURIComponent(cfg.module)}/sql`, {
      method: 'POST',
      headers: headersOf(cfg, 'text/plain'),
      body: String(sql),
      signal: AbortSignal.timeout(STDB_TIMEOUT_MS)
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`SQL HTTP ${res.status}: ${text.slice(0, 120)}`);
    markOk();
    try { return JSON.parse(text); } catch (_) { return null; }
  } catch (e) {
    markErr(e?.message || String(e));
    return null;
  }
}

const Core = require('../shared/games-core');

// Bequeme Sync-Helfer für CodenGames (laufen parallel / nicht blockierend zu Supabase & Firebase)
function syncProfile(p) {
  if (!isConfigured() || !p) return Promise.resolve({ ok: false, skipped: true });
  return callReducer('upsert_profile', [
    String(p.uid || ''),
    String(p.appName || ''),
    String(p.avatarColor || '#3B82F6'),
    String(p.statusText || ''),
    String(p.currentGame || ''),
    JSON.stringify(Core.compactStats(p.stats || {})),
    String(p.updatedAt || new Date().toISOString())
  ]);
}

function syncStats(uid, stats, currentGame = '') {
  if (!isConfigured() || !uid) return Promise.resolve({ ok: false, skipped: true });
  return callReducer('save_stats', [
    String(uid),
    JSON.stringify(Core.compactStats(stats || {})),
    String(currentGame || ''),
    new Date().toISOString()
  ]);
}

function syncMessage(m) {
  if (!isConfigured() || !m) return Promise.resolve({ ok: false, skipped: true });
  return callReducer('post_message', [
    String(m.id || ''),
    String(m.channelId || ''),
    String(m.senderName || 'Spieler'),
    String(m.senderColor || '#3B82F6'),
    String(m.body || ''),
    String(m.gameTag || ''),
    String(m.createdAt || new Date().toISOString())
  ]);
}

module.exports = {
  DEFAULT_STDB_URL,
  configure,
  resetState,
  isConfigured,
  getPublicConfig,
  getStatus,
  getModuleSource,
  probe,
  callReducer,
  querySql,
  syncProfile,
  syncStats,
  syncMessage
};
