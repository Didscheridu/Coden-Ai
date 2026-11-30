/* games/coden-bridge.js – Nahtlose Brücke zwischen CodenGames (Coden AI) und Arena Zero / Leuchtfeuer / Mondfeger.
   - Übernimmt automatisch den angemeldeten CodenGames-Account (kein zweites Login nötig).
   - Sammelt live Spielstände & Statistiken aller 3 Spiele und synchronisiert sie mit CodenGames (Supabase-first, Firebase-Fallback).
   - Lässt jedes Spiel zu 100 % eigenständig und vollständig spielbar (auch wenn direkt geöffnet). */
(function () {
  'use strict';

  var ACTIVE_KEY = 'codengames.active';
  var SESS_KEY = 'arenazero.sess';
  var CONSENT_KEY = 'arenazero.consent';

  function safeGetJson(store, key) {
    try {
      var raw = store.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function safeSetJson(store, key, val) {
    try {
      store.setItem(key, JSON.stringify(val));
      return true;
    } catch (_) {
      return false;
    }
  }

  function detectGameId() {
    var p = (location.pathname || '').toLowerCase();
    if (p.indexOf('arena') !== -1) return 'arena';
    if (p.indexOf('fish') !== -1 || p.indexOf('leuchtfeuer') !== -1) return 'fish';
    if (p.indexOf('moon') !== -1 || p.indexOf('mondfeger') !== -1) return 'moon';
    var t = (document.title || '').toLowerCase();
    if (t.indexOf('arena') !== -1) return 'arena';
    if (t.indexOf('leuchtfeuer') !== -1) return 'fish';
    if (t.indexOf('mondfeger') !== -1) return 'moon';
    return 'unknown';
  }

  var GAME_ID = detectGameId();

  // 1. Auto-Login aus CodenGames übernehmen (läuft synchron VOR dem Spiel-Skript)
  var active = safeGetJson(localStorage, ACTIVE_KEY) || safeGetJson(sessionStorage, ACTIVE_KEY);
  try {
    var q = new URLSearchParams(location.search);
    var qName = q.get('cg_name');
    var qTok = q.get('cg_token');
    if (qName) {
      active = {
        appName: qName,
        azToken: qTok || (active && active.azToken) || ('cg_local_' + qName.toLowerCase()),
        ts: Date.now()
      };
      safeSetJson(localStorage, ACTIVE_KEY, active);
    }
  } catch (_) {}

  if (active && active.appName) {
    var name = String(active.appName).trim().slice(0, 14);
    var tok = String(active.azToken || '').trim() || ('cg_local_' + name.toLowerCase());
    // Speicher-Einwilligung für Arena Zero direkt aktivieren, damit Statistiken/Fortschritt lokal & online gesichert werden
    if (!safeGetJson(localStorage, CONSENT_KEY)) {
      safeSetJson(localStorage, CONSENT_KEY, { v: 1, pref: true, t: Date.now() });
    }
    // Einheitliche Sitzung für alle 3 Spiele setzen (Arena Zero, Leuchtfeuer, Mondfeger lesen 'arenazero.sess')
    safeSetJson(localStorage, SESS_KEY, { t: tok, n: name });
    try { localStorage.setItem('leuchtfeuer.name', name); } catch (_) {}
    try { localStorage.setItem('mondfeger.name', name); } catch (_) {}
  }

  // 2. Fallback-Token-Schutz: Wenn Supabase-RPC (az_resume / az_get_stats / az_get_progress / az_add_xp / az_save_stats)
  //    mit einem lokalen CodenGames-Fallback-Token ('cg_local_...') aufgerufen wird, nicht ausloggen.
  var origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = function (input, init) {
      try {
        var url = typeof input === 'string' ? input : (input && input.url) || '';
        if (url.indexOf('/rest/v1/rpc/az_') !== -1 && init && typeof init.body === 'string') {
          var body = JSON.parse(init.body);
          var token = body && body.p_token ? String(body.p_token) : '';
          if (token.indexOf('cg_local_') === 0) {
            var fn = url.split('/rest/v1/rpc/')[1].split('?')[0];
            var cur = safeGetJson(localStorage, SESS_KEY) || {};
            var resp = { ok: true, name: cur.n || (active && active.appName) || 'Spieler' };
            if (fn === 'az_get_progress') {
              var passLocal = safeGetJson(localStorage, 'arenazero.pass.' + (resp.name || 'gast')) || safeGetJson(localStorage, 'arenazero.pass') || {};
              resp = { ok: true, xp: Number(passLocal.xp) || 0, skin: passLocal.skin || 'none', cos: passLocal.cos || {} };
            } else if (fn === 'az_add_xp') {
              var add = Math.max(0, Number(body.p_xp) || 0);
              var pk = 'arenazero.pass.' + (resp.name || 'gast');
              var prev = safeGetJson(localStorage, pk) || { xp: 0, skin: 'none', cos: {} };
              prev.xp = (Number(prev.xp) || 0) + add;
              safeSetJson(localStorage, pk, prev);
              resp = { ok: true, added: add, xp: prev.xp };
            } else if (fn === 'az_get_stats') {
              var st = safeGetJson(localStorage, 'arenazero.stats.' + (resp.name || 'gast'));
              resp = { ok: true, stats: st || null };
            } else if (fn === 'az_save_stats') {
              if (body.p_stats) safeSetJson(localStorage, 'arenazero.stats.' + (resp.name || 'gast'), body.p_stats);
              resp = { ok: true };
            } else if (fn === 'az_set_skin' || fn === 'az_set_cos') {
              resp = { ok: true };
            }
            return Promise.resolve(new Response(JSON.stringify(resp), {
              status: 200,
              headers: { 'Content-Type': 'application/json' }
            }));
          }
        }
      } catch (_) {}
      return origFetch.apply(this, arguments);
    };
  }

  // 3. Spielstatistiken für alle 3 Spiele sauber auslesen und an CodenGames melden
  function collectArenaStats() {
    var sess = safeGetJson(localStorage, SESS_KEY);
    var who = (sess && sess.n) || (active && active.appName) || 'gast';
    var packed = safeGetJson(localStorage, 'arenazero.stats.' + who)
      || safeGetJson(localStorage, 'arenazero.stats.gast')
      || null;
    var s = (packed && packed.s) || {};
    var pass = safeGetJson(localStorage, 'arenazero.pass.' + who)
      || safeGetJson(localStorage, 'arenazero.pass')
      || {};
    var best = 0;
    try { best = Number(localStorage.getItem('arenazero.best') || 0) || 0; } catch (_) {}
    var xp = Number(pass.xp || 0) || 0;
    return {
      kills: Number(s.kills) || 0,
      deaths: Number(s.deaths) || 0,
      heads: Number(s.heads) || 0,
      games: Number(s.games) || 0,
      bestWave: Math.max(Number(s.bestWave) || 0, best),
      brGames: Number(s.brGames) || 0,
      brWins: Number(s.brWins) || 0,
      brTop10: Number(s.brTop10) || 0,
      online: Number(s.online) || 0,
      onWins: Number(s.onWins) || 0,
      shots: Number(s.shots) || 0,
      hits: Number(s.hits) || 0,
      gren: Number(s.gren) || 0,
      revives: Number(s.revives) || 0,
      bestCombo: Number(s.bestCombo) || 0,
      longest: Number(s.longest) || 0,
      playSec: Number(s.playSec) || 0,
      xp: xp,
      skin: String(pass.skin || 'none')
    };
  }

  function collectFishStats() {
    var sv = safeGetJson(localStorage, 'leuchtfeuer.solo');
    if (!sv || typeof sv !== 'object') return null;
    var st = sv.st || {};
    return {
      money: Number(sv.money) || 0,
      boat: String(sv.boat || 'row'),
      ownedBoats: sv.owned && typeof sv.owned === 'object' ? Object.keys(sv.owned).length : 1,
      rod: Number(sv.rod) || 0,
      lamp: Number(sv.lamp) || 0,
      pearls: Number(sv.pearls) || 0,
      chests: sv.chests && typeof sv.chests === 'object' ? Object.keys(sv.chests).length : 0,
      species: sv.lex && typeof sv.lex === 'object' ? Object.keys(sv.lex).length : 0,
      caught: Number(st.caught) || 0,
      earned: Number(st.earned) || 0,
      won: !!sv.won
    };
  }

  function collectMoonStats() {
    var totalKg = 0, totalEarned = 0, totalSectors = 0, totalLaunches = 0, maxMoney = 0, buildings = 0, slotsUsed = 0, won = false;
    for (var i = 0; i < 6; i++) {
      var w = safeGetJson(localStorage, 'mondfeger.slot.' + i);
      if (!w || typeof w !== 'object') continue;
      slotsUsed++;
      var st = w.stats || {};
      totalKg += Number(st.kg) || 0;
      totalEarned += Number(st.earned) || 0;
      totalSectors += Number(st.sectors) || 0;
      totalLaunches += Number(st.launches) || 0;
      maxMoney = Math.max(maxMoney, Number(w.money) || 0);
      buildings += Array.isArray(w.builds) ? w.builds.length : 0;
      if (w.won) won = true;
    }
    if (!slotsUsed) return null;
    return {
      slots: slotsUsed,
      kg: Math.round(totalKg * 10) / 10,
      earned: Math.round(totalEarned),
      money: Math.round(maxMoney),
      sectors: totalSectors,
      launches: totalLaunches,
      buildings: buildings,
      won: won
    };
  }

  var lastPayload = '';
  function syncStats(force) {
    if (window.parent === window) return;
    var snapshot = {};
    var a = collectArenaStats();
    if (a) snapshot.arena = a;
    var f = collectFishStats();
    if (f) snapshot.fish = f;
    var m = collectMoonStats();
    if (m) snapshot.moon = m;
    var ser = JSON.stringify(snapshot);
    if (!force && ser === lastPayload) return;
    lastPayload = ser;
    try {
      window.parent.postMessage({
        codenGames: 'stats',
        game: GAME_ID,
        stats: snapshot
      }, '*');
    } catch (_) {}
  }

  // Bei Änderungen im Parent (z. B. Profil-Refresh) reagieren
  window.addEventListener('message', function (e) {
    var d = e && e.data;
    if (!d || typeof d !== 'object') return;
    if (d.codenGames === 'ping_stats') syncStats(true);
    if (d.codenGames === 'set_session' && d.appName) {
      var n = String(d.appName).trim().slice(0, 14);
      var t = String(d.azToken || ('cg_local_' + n.toLowerCase()));
      safeSetJson(localStorage, ACTIVE_KEY, { appName: n, azToken: t, ts: Date.now() });
      safeSetJson(localStorage, SESS_KEY, { t: t, n: n });
    }
  });

  // Regelmäßig und beim Verlassen synchronisieren
  setInterval(function () { syncStats(false); }, 10000);
  window.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') syncStats(true);
  });
  window.addEventListener('beforeunload', function () { syncStats(true); });
  window.addEventListener('load', function () {
    setTimeout(function () { syncStats(true); }, 1500);
    // Wenn das Spiel in einem iframe in CodenGames läuft, beim Verlassen ebenfalls Stats senden
    var origPost = window.parent && window.parent.postMessage;
    void origPost;
  });
})();
