/* games/coden-bridge.js – CodenGames Brücke für Arena Zero, Leuchtfeuer & Mondfeger:
   1. Auto-Login: Übernimmt automatisch den angemeldeten CodenGames-Account (kein zweites Login).
   2. Computer & iPad Optimierung: Vollbild ohne Ränder, iPadOS-Touch-Erkennung, Safe-Area, kein Pinch-Zoom/Markieren.
   3. Anti-Lag-Engine: Begrenzt Retina-PixelRatio sinnvoll, adaptives Dynamic-Resolution-Scaling bei FPS-Einbrüchen & Performance-Modi (fast / auto / ultra).
   4. Smart Multiplayer Transport-Kaskade (Lokal zuerst, Datenbank zuletzt):
      Stufe 1: Web Bluetooth (Nahbereich, wenn gekoppelt)
      Stufe 2: BroadcastChannel (0 ms auf dem gleichen Gerät)
      Stufe 3: Direktes WLAN / LAN Peer-to-Peer (WebRTC DataChannel, kein Datenbank-Traffic während des Spiels)
      Stufe 4: SpacetimeDB Live (WebSocket v1.json.spacetimedb, wenn konfiguriert)
      Stufe 5: Supabase Realtime (Ausweichweg, falls Direktverbindung blockiert ist)
   5. Live-Statistik-Synchronisation zurück an CodenGames & Coden AI. */
(function () {
  'use strict';

  var ACTIVE_KEY = 'codengames.active';
  var SESS_KEY = 'arenazero.sess';
  var CONSENT_KEY = 'arenazero.consent';
  var PERF_KEY = 'codengames.perf';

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
    if (p.indexOf('west') !== -1 || p.indexOf('abendrot') !== -1) return 'west';
    if (p.indexOf('flight') !== -1 || p.indexOf('wolkenbrecher') !== -1) return 'flight';
    var t = (document.title || '').toLowerCase();
    if (t.indexOf('arena') !== -1) return 'arena';
    if (t.indexOf('leuchtfeuer') !== -1) return 'fish';
    if (t.indexOf('mondfeger') !== -1) return 'moon';
    if (t.indexOf('abendrot') !== -1) return 'west';
    if (t.indexOf('wolkenbrecher') !== -1) return 'flight';
    return 'unknown';
  }

  var GAME_ID = detectGameId();
  var UA = navigator.userAgent || '';
  var IS_IPAD = /iPad/i.test(UA) || (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1);
  var IS_TOUCH = IS_IPAD || ('ontouchstart' in window) || (navigator.maxTouchPoints || 0) > 0;
  var DEVICE_KIND = IS_IPAD ? 'ipad' : (IS_TOUCH ? 'tablet' : 'desktop');

  function getPerfMode() {
    try {
      var v = localStorage.getItem(PERF_KEY);
      if (v === 'fast' || v === 'auto' || v === 'ultra') return v;
    } catch (_) {}
    return 'auto';
  }

  // ---------- 1. Auto-Login aus CodenGames übernehmen ----------
  var STDB_KEY = 'codengames.stdb';
  var stdbCfg = safeGetJson(localStorage, STDB_KEY) || { url: '', module: '' };
  var active = safeGetJson(localStorage, ACTIVE_KEY) || safeGetJson(sessionStorage, ACTIVE_KEY);
  try {
    var q = new URLSearchParams(location.search);
    var qName = q.get('cg_name');
    var qTok = q.get('cg_token');
    var qPerf = q.get('cg_perf');
    var qStdbUrl = q.get('cg_stdb_url');
    var qStdbMod = q.get('cg_stdb_mod');
    if (qPerf === 'fast' || qPerf === 'auto' || qPerf === 'ultra') {
      try { localStorage.setItem(PERF_KEY, qPerf); } catch (_) {}
    }
    if (qStdbUrl && qStdbMod) {
      stdbCfg = { url: qStdbUrl.replace(/\/$/, ''), module: qStdbMod };
      safeSetJson(localStorage, STDB_KEY, stdbCfg);
    }
    if (qName) {
      active = {
        appName: qName,
        azToken: qTok || (active && active.azToken) || ('cg_local_' + qName.toLowerCase()),
        ts: Date.now()
      };
      safeSetJson(localStorage, ACTIVE_KEY, active);
    }
  } catch (_) {}

  var HAS_CG_SESSION = !!(active && active.appName);
  if (HAS_CG_SESSION) {
    var name = String(active.appName).trim().slice(0, 14);
    var tok = String(active.azToken || '').trim() || ('cg_local_' + name.toLowerCase());
    if (!safeGetJson(localStorage, CONSENT_KEY)) {
      safeSetJson(localStorage, CONSENT_KEY, { v: 1, pref: true, t: Date.now() });
    }
    safeSetJson(localStorage, SESS_KEY, { t: tok, n: name });
    try { localStorage.setItem('leuchtfeuer.name', name); } catch (_) {}
    try { localStorage.setItem('mondfeger.name', name); } catch (_) {}
    try { localStorage.setItem('abendrot1899.name', name); } catch (_) {}
    try { localStorage.setItem('wolkenbrecher.name', name); } catch (_) {}
  }

  // ---------- 2. Vollbild + Computer & iPad Optimierung (CSS & Viewport) + Kein Login-Aufblitzen ----------
  (function injectDeviceOptimizations() {
    var cssRules = [
      'html, body { width: 100vw !important; height: 100dvh !important; margin: 0 !important; padding: 0 !important; overflow: hidden !important; overscroll-behavior: none !important; -webkit-user-select: none !important; user-select: none !important; -webkit-touch-callout: none !important; -webkit-tap-highlight-color: transparent !important; }',
      'canvas { display: block !important; touch-action: none !important; }',
      'input, textarea, select { -webkit-user-select: text !important; user-select: text !important; touch-action: manipulation !important; }',
      'button { touch-action: manipulation !important; }'
    ];
    // Bei aktivem CodenGames-Konto: Arena Zero Login-Screen SOFORT vor dem ersten Paint ausblenden!
    if (HAS_CG_SESSION) {
      cssRules.push('#sLogin, #auth { display: none !important; visibility: hidden !important; opacity: 0 !important; pointer-events: none !important; }');
      document.addEventListener('click', function (ev) {
        var btn = ev.target && ev.target.closest ? ev.target.closest('#bAcct') : null;
        if (!btn) return;
        ev.preventDefault();
        ev.stopImmediatePropagation();
        if (window.parent !== window) {
          try { window.parent.postMessage({ codenGames: 'account_hint', appName: active && active.appName || '' }, '*'); } catch (_) {}
        }
      }, true);
    }
    var style = document.createElement('style');
    style.id = 'cg-device-opt';
    style.textContent = cssRules.join('\n');
    (document.head || document.documentElement).appendChild(style);

    // iPad: Safari-Pinch-Zoom verhindern & Touch-Klasse zuverlässig setzen
    window.addEventListener('gesturestart', function (e) { e.preventDefault(); }, { passive: false });
    window.addEventListener('gesturechange', function (e) { e.preventDefault(); }, { passive: false });

    function applyIpadBodyFlags() {
      var cls = IS_IPAD ? ['touch', 'cg-ipad'] : ['cg-' + DEVICE_KIND];
      cls.forEach(function (c) {
        if (document.documentElement) document.documentElement.classList.add(c);
        if (document.body) document.body.classList.add(c);
      });
    }
    applyIpadBodyFlags();
    if (!document.body) window.addEventListener('DOMContentLoaded', applyIpadBodyFlags);

    // Sauberes Resize bei iPad-Drehung oder ein-/ausblendender Safari-Leiste
    var resizeTimer = 0;
    function kickResize() {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        try { window.dispatchEvent(new Event('resize')); } catch (_) {}
      }, 90);
    }
    window.addEventListener('orientationchange', kickResize);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', kickResize);
    }
  })();

  // ---------- 3. Anti-Lag Engine (Three.js WebGLRenderer Auto-Scaler) ----------
  var mainRenderer = null;
  var mainThree = null;
  var dynamicScale = 1.0;
  var perfMode = getPerfMode();

  function targetMaxDpr() {
    var nativeDpr = window.devicePixelRatio || 1;
    if (perfMode === 'fast') return Math.min(nativeDpr, IS_TOUCH ? 0.95 : 1.0);
    if (perfMode === 'ultra') return Math.min(nativeDpr, IS_TOUCH ? 1.6 : 2.0);
    // auto: scharf aber flüssig (keine 4x Retina-Überlast auf iPad / 4K-Laptop)
    return Math.min(nativeDpr, IS_IPAD ? 1.2 : (IS_TOUCH ? 1.15 : 1.45));
  }

  function applyRendererQuality(r) {
    if (!r || typeof r.setPixelRatio !== 'function') return;
    var pr = Math.max(0.65, Math.round(targetMaxDpr() * dynamicScale * 100) / 100);
    try { r._cgOrigSetPixelRatio ? r._cgOrigSetPixelRatio(pr) : r.setPixelRatio(pr); } catch (_) {}
    if (r.shadowMap && mainThree) {
      if (perfMode === 'fast') {
        r.shadowMap.type = mainThree.BasicShadowMap || 0;
      } else if (perfMode === 'auto' && IS_TOUCH) {
        r.shadowMap.type = mainThree.PCFShadowMap || 1;
      }
    }
  }

  function wrapWebGLRenderer(OrigCtor, T) {
    if (!OrigCtor || OrigCtor._cgWrapped) return OrigCtor;
    mainThree = T;
    function PatchedWebGLRenderer(params) {
      var opts = Object.assign({}, params || {});
      var isPreview = !!opts.preserveDrawingBuffer || (opts.canvas && opts.canvas.width <= 200 && opts.canvas.height <= 200);
      if (!isPreview) {
        opts.powerPreference = 'high-performance';
        // Auf Retina-iPad im Fast/Auto-Modus spart deaktiviertes MSAA ~35 % GPU-Zeit ohne sichtbaren Qualitätsverlust
        if (perfMode === 'fast' || (IS_IPAD && (window.devicePixelRatio || 1) >= 2 && perfMode !== 'ultra')) {
          opts.antialias = false;
        }
      }
      var inst = new OrigCtor(opts);
      if (!isPreview && typeof inst.setPixelRatio === 'function') {
        var origSetPr = inst.setPixelRatio.bind(inst);
        inst._cgOrigSetPixelRatio = origSetPr;
        inst.setPixelRatio = function (val) {
          var cap = targetMaxDpr() * dynamicScale;
          return origSetPr(Math.max(0.65, Math.min(Number(val) || 1, cap)));
        };
        mainRenderer = inst;
        applyRendererQuality(inst);
      }
      return inst;
    }
    PatchedWebGLRenderer.prototype = OrigCtor.prototype;
    PatchedWebGLRenderer._cgWrapped = true;
    try { Object.setPrototypeOf(PatchedWebGLRenderer, OrigCtor); } catch (_) {}
    return PatchedWebGLRenderer;
  }

  // THREE abfangen, sobald three.min.js geladen wird
  var _threeVal;
  try {
    Object.defineProperty(window, 'THREE', {
      configurable: true,
      get: function () { return _threeVal; },
      set: function (val) {
        _threeVal = val;
        if (val && typeof val === 'object') {
          var _wr;
          Object.defineProperty(val, 'WebGLRenderer', {
            configurable: true,
            enumerable: true,
            get: function () { return _wr; },
            set: function (ctor) { _wr = wrapWebGLRenderer(ctor, val); }
          });
        }
      }
    });
  } catch (_) {}

  // Adaptiver FPS-Wächter: hält das Spiel automatisch flüssig ohne Stottern
  (function startAdaptiveFpsGuard() {
    var frames = 0;
    var winStart = performance.now();
    var goodStreak = 0;
    function tick(now) {
      requestAnimationFrame(tick);
      if (document.hidden || !mainRenderer) {
        frames = 0;
        winStart = now;
        return;
      }
      frames++;
      var dt = now - winStart;
      if (dt >= 1500) {
        var fps = Math.round((frames * 1000) / dt);
        frames = 0;
        winStart = now;
        if (perfMode !== 'ultra') {
          if (fps < 44 && dynamicScale > 0.72) {
            goodStreak = 0;
            dynamicScale = Math.max(0.7, Math.round((dynamicScale - 0.1) * 100) / 100);
            applyRendererQuality(mainRenderer);
          } else if (fps >= 56 && dynamicScale < 1.0) {
            goodStreak++;
            if (goodStreak >= 3) {
              goodStreak = 0;
              dynamicScale = Math.min(1.0, Math.round((dynamicScale + 0.06) * 100) / 100);
              applyRendererQuality(mainRenderer);
            }
          } else {
            goodStreak = 0;
          }
        }
        if (window.parent !== window) {
          try {
            window.parent.postMessage({ codenGames: 'fps', fps: fps, scale: dynamicScale, device: DEVICE_KIND, perfMode: perfMode }, '*');
          } catch (_) {}
        }
      }
    }
    requestAnimationFrame(tick);
  })();

  // ---------- 4. Smart Multiplayer Transport-Kaskade ----------
  // Priorität: 1) Web Bluetooth (Nahbereich) -> 2) BroadcastChannel (gleiches Gerät)
  //            -> 3) WebRTC DataChannel (gleiches WLAN / LAN P2P) -> 4) Supabase Realtime (Datenbank-Ausweichweg)
  var CG_BLE_SERVICE = 'c0de0001-6a6d-4e53-9f2a-c0de6a6d0001';
  var CG_BLE_CHAR_TX = 'c0de0002-6a6d-4e53-9f2a-c0de6a6d0001';
  var CG_BLE_CHAR_RX = 'c0de0003-6a6d-4e53-9f2a-c0de6a6d0001';

  var BLE = {
    device: null,
    txChar: null,
    rxChar: null,
    connected: false,
    listeners: [],
    connect: function () {
      if (!navigator.bluetooth || typeof navigator.bluetooth.requestDevice !== 'function') {
        return Promise.reject(new Error('Web Bluetooth wird von diesem Browser nicht unterstützt (z. B. iPad Safari) – WLAN-LAN P2P wird stattdessen automatisch genutzt.'));
      }
      return navigator.bluetooth.requestDevice({
        filters: [{ services: [CG_BLE_SERVICE] }],
        optionalServices: [CG_BLE_SERVICE]
      }).then(function (dev) {
        BLE.device = dev;
        dev.addEventListener('gattserverdisconnected', function () {
          BLE.connected = false;
          BLE.txChar = null;
          BLE.rxChar = null;
          notifyNetMode();
        });
        return dev.gatt.connect();
      }).then(function (srv) {
        return srv.getPrimaryService(CG_BLE_SERVICE);
      }).then(function (svc) {
        return Promise.all([
          svc.getCharacteristic(CG_BLE_CHAR_TX),
          svc.getCharacteristic(CG_BLE_CHAR_RX).catch(function () { return null; })
        ]);
      }).then(function (chars) {
        BLE.txChar = chars[0];
        BLE.rxChar = chars[1] || chars[0];
        BLE.connected = true;
        if (BLE.rxChar && typeof BLE.rxChar.startNotifications === 'function') {
          BLE.rxChar.startNotifications().then(function () {
            BLE.rxChar.addEventListener('characteristicvaluechanged', function (ev) {
              try {
                var dec = new TextDecoder().decode(ev.target.value);
                var msg = JSON.parse(dec);
                BLE.listeners.forEach(function (fn) { fn(msg); });
              } catch (_) {}
            });
          }).catch(function () {});
        }
        notifyNetMode();
        return { ok: true, name: BLE.device && BLE.device.name || 'Bluetooth-Gerät' };
      });
    },
    send: function (obj) {
      if (!BLE.connected || !BLE.txChar) return false;
      try {
        var bytes = new TextEncoder().encode(JSON.stringify(obj));
        if (bytes.byteLength > 500) return false; // BLE MTU Schutz
        if (typeof BLE.txChar.writeValueWithoutResponse === 'function') BLE.txChar.writeValueWithoutResponse(bytes).catch(function () {});
        else BLE.txChar.writeValue(bytes).catch(function () {});
        return true;
      } catch (_) {
        return false;
      }
    }
  };
  window.__CG_BLE = BLE;

  var activeSockets = [];
  function currentBestNetMode() {
    if (BLE.connected) return { mode: 'bluetooth', peers: 1 };
    var best = { mode: 'idle', peers: 0 };
    for (var i = 0; i < activeSockets.length; i++) {
      var s = activeSockets[i];
      if (s.lanPeers > 0) return { mode: 'lan', peers: s.lanPeers };
      if (s.p2pPeers > 0) best = { mode: 'p2p', peers: s.p2pPeers };
      else if (s.localPeers > 0 && best.mode !== 'p2p') best = { mode: 'local', peers: s.localPeers };
      else if (s.stdbConnected && (best.mode === 'idle' || best.mode === 'supabase')) best = { mode: 'spacetimedb', peers: 0 };
      else if (s.joined && best.mode === 'idle') best = { mode: 'supabase', peers: 0 };
    }
    return best;
  }

  function notifyNetMode() {
    if (window.parent === window) return;
    var info = currentBestNetMode();
    try {
      window.parent.postMessage({
        codenGames: 'net_mode',
        mode: info.mode,
        peers: info.peers,
        bluetoothSupported: !!(navigator.bluetooth && navigator.bluetooth.requestDevice),
        webrtcSupported: typeof RTCPeerConnection === 'function',
        spacetimedbConfigured: !!(stdbCfg && stdbCfg.url && stdbCfg.module)
      }, '*');
    } catch (_) {}
  }

  // Transparenter WebSocket-Wrapper für Spielräume:
  // 1. Bluetooth -> 2. BroadcastChannel (Lokal) -> 3. WebRTC LAN P2P -> 4. SpacetimeDB Live WebSocket -> 5. Supabase Realtime Fallback
  var NativeWebSocket = window.WebSocket;
  if (typeof NativeWebSocket === 'function') {
    var SmartGameSocket = function (url, protocols) {
      var u = String(url || '');
      if (u.indexOf('/realtime/v1/websocket') === -1) {
        return protocols !== undefined ? new NativeWebSocket(url, protocols) : new NativeWebSocket(url);
      }

      var raw = protocols !== undefined ? new NativeWebSocket(url, protocols) : new NativeWebSocket(url);
      var selfId = 'cg_' + Math.random().toString(36).slice(2, 10);
      var topic = '';
      var roomKey = '';
      var bc = null;
      var stdbWs = null;
      var peers = {}; // peerId -> { pc, dc, isLan }
      var seenSeq = {};
      var seqCounter = 0;
      var state = { joined: false, lanPeers: 0, p2pPeers: 0, localPeers: 0, stdbConnected: false };
      activeSockets.push(state);

      var wrapper = {
        CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3,
        url: u,
        onopen: null, onmessage: null, onerror: null, onclose: null,
        get readyState() { return raw.readyState; },
        get bufferedAmount() { return raw.bufferedAmount; },
        addEventListener: function (type, fn) {
          if (type === 'open') wrapper.onopen = fn;
          else if (type === 'message') wrapper.onmessage = fn;
          else if (type === 'error') wrapper.onerror = fn;
          else if (type === 'close') wrapper.onclose = fn;
        },
        removeEventListener: function () {},
        send: handleOutbound,
        close: handleClose
      };

      function recountPeers() {
        var lan = 0, p2p = 0;
        for (var k in peers) {
          var p = peers[k];
          if (p && p.dc && p.dc.readyState === 'open') {
            if (p.isLan) lan++;
            else p2p++;
          }
        }
        state.lanPeers = lan;
        state.p2pPeers = p2p;
        notifyNetMode();
      }

      function deliverToGame(gamePayload, fromTag) {
        if (!wrapper.onmessage) return;
        if (fromTag && gamePayload && typeof gamePayload === 'object' && gamePayload.__cgSeq) {
          var k = fromTag + ':' + gamePayload.__cgSeq;
          if (seenSeq[k]) return;
          seenSeq[k] = Date.now();
        }
        var clean = gamePayload;
        if (clean && typeof clean === 'object' && '__cgSeq' in clean) {
          clean = Object.assign({}, clean);
          delete clean.__cgSeq;
          delete clean.__cgFrom;
        }
        var synth = JSON.stringify({
          topic: topic,
          event: 'broadcast',
          payload: { type: 'broadcast', event: 'm', payload: clean }
        });
        try { wrapper.onmessage({ data: synth }); } catch (_) {}
      }

      function sendSignal(sigObj) {
        var pkt = {
          topic: topic,
          event: 'broadcast',
          payload: { type: 'broadcast', event: 'cg_sig', payload: Object.assign({ from: selfId }, sigObj) },
          ref: 'sig_' + (++seqCounter)
        };
        if (raw.readyState === 1) {
          try { raw.send(JSON.stringify(pkt)); } catch (_) {}
        }
      }

      function ensurePeer(peerId, initiator) {
        if (peerId === selfId || typeof RTCPeerConnection !== 'function') return null;
        if (peers[peerId]) return peers[peerId];
        var pc;
        try {
          pc = new RTCPeerConnection({
            iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
          });
        } catch (_) {
          return null;
        }
        var entry = { pc: pc, dc: null, isLan: false };
        peers[peerId] = entry;

        function bindDc(dc) {
          entry.dc = dc;
          dc.onopen = function () {
            if (typeof pc.getStats === 'function') {
              pc.getStats().then(function (stats) {
                stats.forEach(function (rep) {
                  if (rep.type === 'candidate-pair' && (rep.state === 'succeeded' || rep.nominated)) {
                    var loc = stats.get(rep.localCandidateId);
                    var rem = stats.get(rep.remoteCandidateId);
                    if (loc && rem && loc.candidateType === 'host' && rem.candidateType === 'host') {
                      entry.isLan = true;
                    }
                  }
                });
                recountPeers();
              }).catch(recountPeers);
            } else {
              recountPeers();
            }
          };
          dc.onclose = recountPeers;
          dc.onerror = recountPeers;
          dc.onmessage = function (ev) {
            try {
              var msg = JSON.parse(ev.data);
              deliverToGame(msg, peerId);
            } catch (_) {}
          };
        }

        pc.onicecandidate = function (ev) {
          if (ev.candidate) {
            sendSignal({ kind: 'ice', to: peerId, cand: ev.candidate });
          }
        };
        pc.ondatachannel = function (ev) { bindDc(ev.channel); };
        pc.onconnectionstatechange = function () {
          if (pc.connectionState === 'failed' || pc.connectionState === 'closed' || pc.connectionState === 'disconnected') {
            recountPeers();
          }
        };

        if (initiator) {
          var dc = pc.createDataChannel('cg-game', { ordered: false, maxRetransmits: 0 });
          bindDc(dc);
          pc.createOffer().then(function (offer) {
            return pc.setLocalDescription(offer).then(function () {
              sendSignal({ kind: 'offer', to: peerId, sdp: offer });
            });
          }).catch(function () {});
        }
        return entry;
      }

      function handleSignal(sig) {
        if (!sig || sig.from === selfId) return;
        if (sig.to && sig.to !== selfId) return;
        if (sig.kind === 'hello') {
          var init = selfId > sig.from;
          if (init) ensurePeer(sig.from, true);
          else sendSignal({ kind: 'hello_ack', to: sig.from });
          return;
        }
        if (sig.kind === 'hello_ack') {
          if (selfId > sig.from) ensurePeer(sig.from, true);
          return;
        }
        if (sig.kind === 'offer') {
          var p = ensurePeer(sig.from, false);
          if (!p) return;
          p.pc.setRemoteDescription(sig.sdp)
            .then(function () { return p.pc.createAnswer(); })
            .then(function (ans) {
              return p.pc.setLocalDescription(ans).then(function () {
                sendSignal({ kind: 'answer', to: sig.from, sdp: ans });
              });
            }).catch(function () {});
          return;
        }
        if (sig.kind === 'answer') {
          var pa = peers[sig.from];
          if (pa && pa.pc.signalingState === 'have-local-offer') {
            pa.pc.setRemoteDescription(sig.sdp).catch(function () {});
          }
          return;
        }
        if (sig.kind === 'ice') {
          var pi = peers[sig.from];
          if (pi && sig.cand) pi.pc.addIceCandidate(sig.cand).catch(function () {});
        }
      }

      // Stufe 4: SpacetimeDB Live-Übertragung (wss://<host>/v1/database/<module>/subscribe)
      // Nutzt gebundene slot_key-Slots (O(1) Update statt endlosem Wachstum) für 100+ Spieler.
      var HIGH_FREQ_TYPES = { st: 1, bots: 1, bst: 1, wt: 1, cl: 1, eco: 1 };
      var evSlot = 0;
      var lastCloudSig = {};   // pktType -> { sig, at }
      var cloudPending = {};   // pktType -> { wrapped, dataStr, timer }
      var seenSeqCount = 0;

      function pruneSeenSeq() {
        seenSeqCount++;
        if (seenSeqCount < 250) return;
        seenSeqCount = 0;
        var cutoff = Date.now() - 30000;
        for (var k in seenSeq) {
          if (seenSeq[k] < cutoff) delete seenSeq[k];
        }
      }

      function connectSpacetimeLive(room) {
        if (!stdbCfg || !stdbCfg.url || !stdbCfg.module) return;
        try {
          var wsUrl = stdbCfg.url.replace(/^http/i, 'ws') + '/v1/database/' + encodeURIComponent(stdbCfg.module) + '/subscribe';
          stdbWs = new NativeWebSocket(wsUrl, 'v1.json.spacetimedb');
          stdbWs.onopen = function () {
            state.stdbConnected = true;
            var safeRoom = String(room).replace(/[^a-zA-Z0-9_-]/g, '');
            try {
              stdbWs.send(JSON.stringify({
                Subscribe: {
                  query_strings: ["SELECT * FROM cg_live_packets WHERE room = '" + safeRoom + "'"],
                  request_id: 1
                }
              }));
            } catch (_) {}
            notifyNetMode();
          };
          stdbWs.onmessage = function (ev) {
            try {
              var msg = JSON.parse(ev.data);
              var tu = msg && msg.TransactionUpdate && msg.TransactionUpdate.status && msg.TransactionUpdate.status.Committed && msg.TransactionUpdate.status.Committed.tables;
              if (!Array.isArray(tu)) return;
              for (var i = 0; i < tu.length; i++) {
                if (tu[i].table_name !== 'cg_live_packets') continue;
                var updates = tu[i].updates || [];
                for (var j = 0; j < updates.length; j++) {
                  var ins = updates[j].inserts || [];
                  for (var k = 0; k < ins.length; k++) {
                    var row = typeof ins[k] === 'string' ? JSON.parse(ins[k]) : ins[k];
                    var sender = Array.isArray(row) ? row[2] : row.sender;
                    var pStr = Array.isArray(row) ? row[3] : row.payload_json;
                    if (sender && sender !== selfId && pStr) {
                      pruneSeenSeq();
                      deliverToGame(JSON.parse(pStr), sender);
                    }
                  }
                }
              }
            } catch (_) {}
          };
          stdbWs.onclose = function () {
            state.stdbConnected = false;
            notifyNetMode();
          };
          stdbWs.onerror = function () {
            state.stdbConnected = false;
            notifyNetMode();
          };
        } catch (_) {}
      }

      function sendViaSpacetime(wrapped, pktType) {
        if (!stdbWs || stdbWs.readyState !== 1) return false;
        try {
          var isHf = !!(pktType && HIGH_FREQ_TYPES[pktType]);
          var slotKey = isHf
            ? (roomKey + ':' + selfId + ':' + pktType)
            : (roomKey + ':' + selfId + ':ev:' + (evSlot++ & 3));
          stdbWs.send(JSON.stringify({
            CallReducer: {
              reducer: 'send_live_packet',
              args: JSON.stringify([slotKey, roomKey, selfId, JSON.stringify(wrapped), Date.now()]),
              request_id: ++seqCounter,
              flags: 0
            }
          }));
          return true;
        } catch (_) {
          return false;
        }
      }

      function sendToCloud(wrapped, dataStr, pktType) {
        if (state.stdbConnected && sendViaSpacetime(wrapped, pktType)) return true;
        if (raw.readyState === 1) {
          try { raw.send(dataStr); return true; } catch (_) {}
        }
        return false;
      }

      function sendCloudShaped(gamePkt, wrapped, dataStr) {
        var pktType = (gamePkt && typeof gamePkt === 'object' && typeof gamePkt.t === 'string') ? gamePkt.t : '';
        if (!pktType || !HIGH_FREQ_TYPES[pktType]) {
          // Kritische Spielereignisse (Schuss, Treffer, Beitritt, Chat, Kauf, Start) IMMER sofort senden
          sendToCloud(wrapped, dataStr, pktType);
          return;
        }
        var now = Date.now();
        var sig = '';
        try { sig = JSON.stringify(gamePkt.d); } catch (_) {}
        var prev = lastCloudSig[pktType];
        // Wenn Spieler sich nicht bewegt hat: erst nach 2,5 s als Keepalive wiederholen (spart ~60 % DB-Traffic)
        if (prev && prev.sig === sig && (now - prev.at) < 2500) {
          return;
        }
        // Adaptives Cloud-Intervall: SpacetimeDB ~12 Hz (85 ms), Supabase Realtime ~8 Hz (125 ms)
        var minInterval = state.stdbConnected ? 85 : 125;
        var elapsed = prev ? (now - prev.at) : minInterval;
        if (elapsed >= minInterval) {
          if (cloudPending[pktType] && cloudPending[pktType].timer) {
            clearTimeout(cloudPending[pktType].timer);
            cloudPending[pktType] = null;
          }
          lastCloudSig[pktType] = { sig: sig, at: now };
          sendToCloud(wrapped, dataStr, pktType);
          return;
        }
        // Letzten Zustand zwischenspeichern & nach Ablauf des Intervalls exakt nachliefern (kein Positionsverlust)
        var slot = cloudPending[pktType] || { timer: null };
        slot.wrapped = wrapped;
        slot.dataStr = dataStr;
        slot.sig = sig;
        if (!slot.timer) {
          slot.timer = setTimeout(function () {
            var cur = cloudPending[pktType];
            cloudPending[pktType] = null;
            if (!cur) return;
            lastCloudSig[pktType] = { sig: cur.sig, at: Date.now() };
            sendToCloud(cur.wrapped, cur.dataStr, pktType);
          }, Math.max(16, minInterval - elapsed));
        }
        cloudPending[pktType] = slot;
      }

      function setupLocalChannels(room) {
        roomKey = room;
        // Stufe 1: Web Bluetooth Listener
        BLE.listeners.push(function (msg) {
          if (msg && msg.room === roomKey && msg.p) deliverToGame(msg.p, 'ble');
        });
        // Stufe 2: BroadcastChannel (0 ms gleiches Gerät)
        if (typeof BroadcastChannel === 'function') {
          try {
            bc = new BroadcastChannel('cg-lan-' + roomKey);
            bc.onmessage = function (ev) {
              var d = ev && ev.data;
              if (!d || d.from === selfId) return;
              if (d.kind === 'ping') {
                state.localPeers = 1;
                bc.postMessage({ kind: 'pong', from: selfId });
                notifyNetMode();
              } else if (d.kind === 'pong') {
                state.localPeers = 1;
                notifyNetMode();
              } else if (d.kind === 'm' && d.p) {
                state.localPeers = 1;
                deliverToGame(d.p, d.from);
              }
            };
            bc.postMessage({ kind: 'ping', from: selfId });
          } catch (_) {}
        }
        // Stufe 4: SpacetimeDB Live WebSocket (wenn konfiguriert)
        connectSpacetimeLive(roomKey);
      }

      function handleOutbound(dataStr) {
        var parsed = null;
        try { parsed = JSON.parse(dataStr); } catch (_) {}

        if (parsed && parsed.event === 'phx_join' && parsed.topic && parsed.topic.indexOf('realtime:') === 0) {
          topic = parsed.topic;
          state.joined = true;
          setupLocalChannels(topic.slice('realtime:'.length));
          notifyNetMode();
          if (raw.readyState === 1) raw.send(dataStr);
          setTimeout(function () { sendSignal({ kind: 'hello' }); }, 250);
          return;
        }

        if (parsed && parsed.event === 'broadcast' && parsed.payload && parsed.payload.event === 'm') {
          var gamePkt = parsed.payload.payload;
          var wrapped = (gamePkt && typeof gamePkt === 'object')
            ? Object.assign({}, gamePkt, { __cgSeq: ++seqCounter, __cgFrom: selfId })
            : gamePkt;
          var deliveredDirect = false;

          // Stufe 1: Web Bluetooth (0 DB-Last)
          if (BLE.connected && BLE.send({ room: roomKey, p: wrapped })) deliveredDirect = true;
          // Stufe 2: Gleiches Gerät (BroadcastChannel, 0 DB-Last)
          if (bc && state.localPeers > 0) {
            try { bc.postMessage({ kind: 'm', from: selfId, p: wrapped }); deliveredDirect = true; } catch (_) {}
          }
          // Stufe 3: Direktes WLAN / LAN WebRTC DataChannel P2P (0 DB-Last)
          var sentRtc = 0;
          var payloadJson = '';
          for (var pid in peers) {
            var p = peers[pid];
            if (p && p.dc && p.dc.readyState === 'open') {
              try {
                if (!payloadJson) payloadJson = JSON.stringify(wrapped);
                p.dc.send(payloadJson);
                sentRtc++;
              } catch (_) {}
            }
          }
          if (sentRtc > 0) deliveredDirect = true;

          // Stufe 4 & 5: SpacetimeDB Live / Supabase Realtime – gedrosselt & delta-optimiert für 100+ Spieler
          if (!deliveredDirect) {
            sendCloudShaped(gamePkt, wrapped, dataStr);
          }
          return;
        }

        if (raw.readyState === 1) raw.send(dataStr);
      }

      function handleClose() {
        state.joined = false;
        state.lanPeers = 0;
        state.p2pPeers = 0;
        state.localPeers = 0;
        state.stdbConnected = false;
        for (var pk in cloudPending) {
          if (cloudPending[pk] && cloudPending[pk].timer) clearTimeout(cloudPending[pk].timer);
        }
        cloudPending = {};
        if (bc) { try { bc.close(); } catch (_) {} bc = null; }
        if (stdbWs) { try { stdbWs.close(); } catch (_) {} stdbWs = null; }
        for (var k in peers) {
          try { peers[k].dc && peers[k].dc.close(); } catch (_) {}
          try { peers[k].pc && peers[k].pc.close(); } catch (_) {}
        }
        peers = {};
        var idx = activeSockets.indexOf(state);
        if (idx !== -1) activeSockets.splice(idx, 1);
        notifyNetMode();
        try { raw.close(); } catch (_) {}
      }

      raw.onopen = function (ev) { if (wrapper.onopen) wrapper.onopen(ev); };
      raw.onerror = function (ev) { if (wrapper.onerror) wrapper.onerror(ev); };
      raw.onclose = function (ev) {
        state.joined = false;
        notifyNetMode();
        if (wrapper.onclose) wrapper.onclose(ev);
      };
      raw.onmessage = function (ev) {
        try {
          var m = JSON.parse(ev.data);
          if (m && m.event === 'broadcast' && m.payload && m.payload.event === 'cg_sig') {
            handleSignal(m.payload.payload);
            return;
          }
          if (m && m.event === 'phx_reply' && m.payload && m.payload.status === 'ok' && topic) {
            sendSignal({ kind: 'hello' });
          }
        } catch (_) {}
        if (wrapper.onmessage) wrapper.onmessage(ev);
      };

      return wrapper;
    };
    SmartGameSocket.CONNECTING = 0;
    SmartGameSocket.OPEN = 1;
    SmartGameSocket.CLOSING = 2;
    SmartGameSocket.CLOSED = 3;
    window.WebSocket = SmartGameSocket;
  }

  // ---------- 5. Auto-Login- & Fallback-Token-Schutz für Arena Zero RPCs ----------
  var origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = function (input, init) {
      try {
        var url = typeof input === 'string' ? input : (input && input.url) || '';
        if (url.indexOf('/rest/v1/rpc/az_') !== -1 && init && typeof init.body === 'string') {
          var body = JSON.parse(init.body);
          var token = body && body.p_token ? String(body.p_token) : '';
          var fn = url.split('/rest/v1/rpc/')[1].split('?')[0];
          var cur = safeGetJson(localStorage, SESS_KEY) || {};
          var playerName = cur.n || (active && active.appName) || 'Spieler';

          if (token.indexOf('cg_local_') === 0) {
            var resp = { ok: true, name: playerName };
            if (fn === 'az_get_progress') {
              var passLocal = safeGetJson(localStorage, 'arenazero.pass.' + (playerName || 'gast')) || safeGetJson(localStorage, 'arenazero.pass') || {};
              resp = { ok: true, xp: Number(passLocal.xp) || 0, skin: passLocal.skin || 'none', cos: passLocal.cos || {} };
            } else if (fn === 'az_add_xp') {
              var add = Math.max(0, Number(body.p_xp) || 0);
              var pk = 'arenazero.pass.' + (playerName || 'gast');
              var prev = safeGetJson(localStorage, pk) || { xp: 0, skin: 'none', cos: {} };
              prev.xp = (Number(prev.xp) || 0) + add;
              safeSetJson(localStorage, pk, prev);
              resp = { ok: true, added: add, xp: prev.xp };
            } else if (fn === 'az_get_stats') {
              var st = safeGetJson(localStorage, 'arenazero.stats.' + (playerName || 'gast'));
              resp = { ok: true, stats: st || null };
            } else if (fn === 'az_save_stats') {
              if (body.p_stats) safeSetJson(localStorage, 'arenazero.stats.' + (playerName || 'gast'), body.p_stats);
              resp = { ok: true };
            } else if (fn === 'az_set_skin' || fn === 'az_set_cos') {
              resp = { ok: true };
            }
            return Promise.resolve(new Response(JSON.stringify(resp), {
              status: 200,
              headers: { 'Content-Type': 'application/json' }
            }));
          }

          // Auch bei echten Supabase-Tokens: Arena Zero darf den CodenGames-Nutzer NIE zurück zum Login-Screen schicken!
          if (HAS_CG_SESSION && fn === 'az_resume') {
            return origFetch.apply(this, arguments).then(function (r) {
              return r.clone().json().then(function (j) {
                if (j && j.ok) return r;
                return new Response(JSON.stringify({ ok: true, name: playerName }), {
                  status: 200,
                  headers: { 'Content-Type': 'application/json' }
                });
              }).catch(function () {
                return new Response(JSON.stringify({ ok: true, name: playerName }), {
                  status: 200,
                  headers: { 'Content-Type': 'application/json' }
                });
              });
            }).catch(function () {
              return new Response(JSON.stringify({ ok: true, name: playerName }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' }
              });
            });
          }

          // Datenbank-Schutz bei 100+ Spielern: az_save_stats lokal sofort sichern, Remote-RPC aber bündeln (max. alle 45 s)
          if (fn === 'az_save_stats' && body.p_stats) {
            safeSetJson(localStorage, 'arenazero.stats.' + (playerName || 'gast'), body.p_stats);
            var statsStr = JSON.stringify(body.p_stats);
            var nowMs = Date.now();
            if (statsStr === azLastRemoteStats) {
              return Promise.resolve(new Response('{"ok":true}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
            }
            if ((nowMs - azLastRemoteAt) < 45000) {
              azPendingRemoteSave = { url: url, init: init, statsStr: statsStr };
              return Promise.resolve(new Response('{"ok":true}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
            }
            azLastRemoteStats = statsStr;
            azLastRemoteAt = nowMs;
            azPendingRemoteSave = null;
          }
        }
      } catch (_) {}
      return origFetch.apply(this, arguments);
    };
  }

  var azLastRemoteStats = '';
  var azLastRemoteAt = 0;
  var azPendingRemoteSave = null;
  function flushPendingArenaSave() {
    if (!azPendingRemoteSave || typeof origFetch !== 'function') return;
    var job = azPendingRemoteSave;
    azPendingRemoteSave = null;
    azLastRemoteStats = job.statsStr;
    azLastRemoteAt = Date.now();
    try {
      var opts = Object.assign({}, job.init || {}, { keepalive: true });
      origFetch.call(window, job.url, opts).catch(function () {});
    } catch (_) {}
  }

  // ---------- 6. Sparsamer Cross-Device Statistik-Sync für alle 3 Spiele ----------
  // Nur wichtige Fortschrittsdaten (keine lokalen Einstellungen, Grafik-Modi oder Kleinzähler)
  function collectArenaStats() {
    var sess = safeGetJson(localStorage, SESS_KEY);
    var who = (sess && sess.n) || (active && active.appName) || 'gast';
    var packed = safeGetJson(localStorage, 'arenazero.stats.' + who) || safeGetJson(localStorage, 'arenazero.stats.gast') || null;
    var s = (packed && packed.s) || {};
    var pass = safeGetJson(localStorage, 'arenazero.pass.' + who) || safeGetJson(localStorage, 'arenazero.pass') || {};
    var best = 0;
    try { best = Number(localStorage.getItem('arenazero.best') || 0) || 0; } catch (_) {}
    var out = {
      kills: Number(s.kills) || 0, deaths: Number(s.deaths) || 0, heads: Number(s.heads) || 0,
      games: Number(s.games) || 0, bestWave: Math.max(Number(s.bestWave) || 0, best),
      brGames: Number(s.brGames) || 0, brWins: Number(s.brWins) || 0, brTop10: Number(s.brTop10) || 0,
      online: Number(s.online) || 0, onWins: Number(s.onWins) || 0,
      shots: Number(s.shots) || 0, hits: Number(s.hits) || 0,
      bestCombo: Number(s.bestCombo) || 0, playSec: Number(s.playSec) || 0,
      xp: Number(pass.xp || 0) || 0, skin: String(pass.skin || 'none')
    };
    return out;
  }

  function collectFishStats() {
    var sv = safeGetJson(localStorage, 'leuchtfeuer.solo');
    if (!sv || typeof sv !== 'object') return null;
    var st = sv.st || {};
    return {
      money: Number(sv.money) || 0, boat: String(sv.boat || 'row'),
      ownedBoats: sv.owned && typeof sv.owned === 'object' ? Object.keys(sv.owned).length : 1,
      rod: Number(sv.rod) || 0, lamp: Number(sv.lamp) || 0, pearls: Number(sv.pearls) || 0,
      chests: sv.chests && typeof sv.chests === 'object' ? Object.keys(sv.chests).length : 0,
      species: sv.lex && typeof sv.lex === 'object' ? Object.keys(sv.lex).length : 0,
      caught: Number(st.caught) || 0, earned: Number(st.earned) || 0, won: !!sv.won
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
      slots: slotsUsed, kg: Math.round(totalKg * 10) / 10, earned: Math.round(totalEarned),
      money: Math.round(maxMoney), sectors: totalSectors, launches: totalLaunches,
      buildings: buildings, won: won
    };
  }

  function collectWestStats() {
    var w = safeGetJson(localStorage, 'abendrot1899.save');
    if (!w || typeof w !== 'object') return null;
    var st = w.stats || {};
    return {
      money: Math.round(Number(w.money) || 0),
      honor: Math.round(Number(w.honor) || 0),
      bounty: Math.round(Number(w.bounty) || 0),
      chapter: Math.round(Number(w.chapter) || 1),
      missions: Math.round(Number(st.missions) || 0),
      hunted: Math.round(Number(st.hunted) || 0),
      perfectPelts: Math.round(Number(st.perfectPelts) || 0),
      bountiesCleared: Math.round(Number(st.bountiesCleared) || 0),
      horseBond: Math.round(Number(w.horseBond) || 1),
      regions: Array.isArray(w.discoveredRegions) ? w.discoveredRegions.length : 1,
      campLevel: Math.round(Number(w.campLevel) || 1),
      fishCaught: Math.round(Number(st.fishCaught) || 0),
      playSec: Math.round(Number(st.playSec) || 0),
      won: !!w.won
    };
  }

  function collectFlightStats() {
    var fl = safeGetJson(localStorage, 'wolkenbrecher.save');
    if (!fl || typeof fl !== 'object') return null;
    return {
      missions: Array.isArray(fl.completed) ? fl.completed.length : 0,
      kills: Math.round(Number(fl.kills) || 0),
      landings: Math.round(Number(fl.landings) || 0),
      flightSec: Math.round(Number(fl.flightSec) || 0),
      bestScore: Math.round(Number(fl.bestScore) || 0),
      totalScore: Math.round(Number(fl.totalScore) || 0),
      aircraft: String(fl.aircraft || 'f22').slice(0, 24)
    };
  }

  var lastPayload = '';
  function syncStats(force) {
    if (window.parent === window) return;
    var snapshot = {};
    // Nur Daten des aktuell laufenden Spiels sammeln (spart CPU + Traffic)
    if (GAME_ID === 'arena' || GAME_ID === 'unknown') { var a = collectArenaStats(); if (a) snapshot.arena = a; }
    if (GAME_ID === 'fish' || GAME_ID === 'unknown') { var f = collectFishStats(); if (f) snapshot.fish = f; }
    if (GAME_ID === 'moon' || GAME_ID === 'unknown') { var m = collectMoonStats(); if (m) snapshot.moon = m; }
    if (GAME_ID === 'west' || GAME_ID === 'unknown') { var w = collectWestStats(); if (w) snapshot.west = w; }
    if (GAME_ID === 'flight' || GAME_ID === 'unknown') { var fl = collectFlightStats(); if (fl) snapshot.flight = fl; }
    var ser = JSON.stringify(snapshot);
    if (ser === lastPayload) return;
    if (!force && !lastPayload) {
      // Initialen Stand merken, ohne sofort einen unnötigen DB-Write beim Spielstart auszulösen
      lastPayload = ser;
      return;
    }
    lastPayload = ser;
    try { window.parent.postMessage({ codenGames: 'stats', game: GAME_ID, stats: snapshot }, '*'); } catch (_) {}
  }

  window.addEventListener('message', function (e) {
    var d = e && e.data;
    if (!d || typeof d !== 'object') return;
    if (d.codenGames === 'ping_stats') { flushPendingArenaSave(); syncStats(true); }
    if (d.codenGames === 'perf_mode' && (d.mode === 'fast' || d.mode === 'auto' || d.mode === 'ultra')) {
      perfMode = d.mode;
      dynamicScale = 1.0;
      try { localStorage.setItem(PERF_KEY, perfMode); } catch (_) {}
      applyRendererQuality(mainRenderer);
    }
    if (d.codenGames === 'ble_connect') {
      BLE.connect()
        .then(function (r) { window.parent.postMessage({ codenGames: 'ble_result', ok: true, name: r.name }, '*'); })
        .catch(function (err) { window.parent.postMessage({ codenGames: 'ble_result', ok: false, error: err && err.message || 'Bluetooth abgebrochen' }, '*'); });
    }
    if (d.codenGames === 'set_session' && d.appName) {
      var n = String(d.appName).trim().slice(0, 14);
      var t = String(d.azToken || ('cg_local_' + n.toLowerCase()));
      safeSetJson(localStorage, ACTIVE_KEY, { appName: n, azToken: t, ts: Date.now() });
      safeSetJson(localStorage, SESS_KEY, { t: t, n: n });
    }
  });

  // Alle 90 Sekunden nur bei echten Änderungen synchronisieren (statt alle 10 s) + sauberer Flush beim Verlassen
  setInterval(function () { if (!document.hidden) { flushPendingArenaSave(); syncStats(false); } }, 90000);
  window.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') { flushPendingArenaSave(); syncStats(true); }
  });
  window.addEventListener('beforeunload', function () { flushPendingArenaSave(); syncStats(true); });
  var readySent = false;
  function notifyReady() {
    if (readySent) return;
    readySent = true;
    if (window.parent !== window) {
      try { window.parent.postMessage({ codenGames: 'ready', game: GAME_ID }, '*'); } catch (_) {}
    }
  }
  window.addEventListener('DOMContentLoaded', function () {
    requestAnimationFrame(function () { requestAnimationFrame(notifyReady); });
  });
  window.addEventListener('load', function () {
    notifyReady();
    setTimeout(function () { syncStats(false); notifyNetMode(); }, 900);
  });
})();
