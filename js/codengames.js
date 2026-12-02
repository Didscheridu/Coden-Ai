// js/codengames.js – CodenGames Frontend:
// - Vollbild-Gaming-Hub (blendet Coden AI Sidebar komplett aus)
// - Einmaliger App-Name mit dem angemeldeten Coden-AI-Account (kein zweites Login)
// - Alle 3 entpackten Spiele: Arena Zero, Leuchtfeuer, Mondfeger (mit Auto-Login & Live-Statistik-Sync)
// - CodenGames Chats (Server, Kanäle, Live-Chat mit Supabase Realtime Broadcast + DMs)
// - Freunde, Spielersuche, Profile & Bestenlisten
// - Owner-Dashboard (alle Spielerdaten, Statistiken, DB-Status Supabase/SpacetimeDB/Firebase, Moderation)
// - Kleines Pop-up in den unteren ~25% bei neuem Chat mit "Jetzt spielen"-Button
import { apiJson as rawApiJson } from './backend.js';
import { auth } from './auth.js';
import { Router } from './router.js';
import { toast } from './toast.js';
import { handleBanAction } from './owner.js';

const apiJson = (path, options) => {
    if (options && options.body != null && typeof options.body === 'object' && typeof options.body !== 'string') {
        return rawApiJson(path, { ...options, body: JSON.stringify(options.body) });
    }
    return rawApiJson(path, options);
};

const ACTIVE_SESS_KEY = 'codengames.active';
const POPUP_DISMISSED_KEY = 'codengames.popup.dismissed';
const SB_REALTIME_URL = 'https://qirskbwoulmlijffidys.supabase.co';
const SB_REALTIME_KEY = 'sb_publishable_NH0XlSfPSDTX316Pj2lOMQ__eJjp5gq';

const Core = () => window.CodenGamesCore;

const h = (tag, attrs = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k === 'style' && typeof v === 'string') el.setAttribute('style', v);
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else el.setAttribute(k, v === true ? '' : String(v));
    }
    for (const c of kids.flat()) {
        if (c != null && c !== false) el.append(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return el;
};
const ic = (name) => h('span', { class: 'material-symbols-outlined', 'aria-hidden': 'true', text: name });
const renderLoader = (label = 'Lädt …') => h('div', { class: 'cg-loader', role: 'status', 'aria-live': 'polite' },
    h('span', { class: 'cg-spinner', 'aria-hidden': 'true' }),
    h('span', { text: label })
);
function setBtnLoading(btn, loading, busyLabel = 'Lädt …') {
    if (!btn) return;
    if (loading) {
        if (!btn._cgOrigNodes) btn._cgOrigNodes = Array.from(btn.childNodes);
        btn.disabled = true;
        btn.classList.add('is-loading');
        btn.replaceChildren(h('span', { class: 'cg-spinner sm', 'aria-hidden': 'true' }), h('span', { text: busyLabel }));
    } else {
        btn.disabled = false;
        btn.classList.remove('is-loading');
        if (btn._cgOrigNodes) {
            btn.replaceChildren(...btn._cgOrigNodes);
            btn._cgOrigNodes = null;
        }
    }
}

const fmtRel = (iso) => {
    if (!iso) return '–';
    const ts = Date.parse(iso);
    if (!Number.isFinite(ts)) return '–';
    const sec = Math.max(0, Math.round((Date.now() - ts) / 1000));
    if (sec < 60) return 'gerade eben';
    if (sec < 3600) return `vor ${Math.round(sec / 60)} Min.`;
    if (sec < 86400) return `vor ${Math.round(sec / 3600)} Std.`;
    return new Date(ts).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' });
};
const fmtTime = (iso) => {
    const ts = Date.parse(iso || '');
    if (!Number.isFinite(ts)) return '';
    return new Date(ts).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
};

function gameLabel(id) {
    return Core()?.GAME_MAP?.[id]?.name || '';
}

// ---------- Lokale Spielstände aus localStorage lesen & mit Server (Supabase/Firebase) synchronisieren ----------
function safeJsonLs(k) {
    try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (_) { return null; }
}

export function readLocalGameStats(appName = '') {
    const sess = safeJsonLs('arenazero.sess');
    const who = appName || sess?.n || 'gast';
    const out = {};

    const packed = safeJsonLs('arenazero.stats.' + who) || safeJsonLs('arenazero.stats.gast');
    const pass = safeJsonLs('arenazero.pass.' + who) || safeJsonLs('arenazero.pass');
    const best = Number(localStorage.getItem('arenazero.best') || 0) || 0;
    if (packed?.s || pass || best) {
        const s = packed?.s || {};
        out.arena = {
            kills: Number(s.kills) || 0, deaths: Number(s.deaths) || 0, heads: Number(s.heads) || 0,
            games: Number(s.games) || 0, bestWave: Math.max(Number(s.bestWave) || 0, best),
            brGames: Number(s.brGames) || 0, brWins: Number(s.brWins) || 0, brTop10: Number(s.brTop10) || 0,
            online: Number(s.online) || 0, onWins: Number(s.onWins) || 0,
            shots: Number(s.shots) || 0, hits: Number(s.hits) || 0,
            bestCombo: Number(s.bestCombo) || 0, playSec: Number(s.playSec) || 0,
            xp: Number(pass?.xp) || 0, skin: String(pass?.skin || 'none')
        };
    }

    const fish = safeJsonLs('leuchtfeuer.solo');
    if (fish && typeof fish === 'object') {
        out.fish = {
            money: Number(fish.money) || 0,
            boat: String(fish.boat || 'row'),
            ownedBoats: fish.owned && typeof fish.owned === 'object' ? Object.keys(fish.owned).length : 1,
            rod: Number(fish.rod) || 0, lamp: Number(fish.lamp) || 0,
            pearls: Number(fish.pearls) || 0,
            chests: fish.chests && typeof fish.chests === 'object' ? Object.keys(fish.chests).length : 0,
            species: fish.lex && typeof fish.lex === 'object' ? Object.keys(fish.lex).length : 0,
            caught: Number(fish.st?.caught) || 0,
            earned: Number(fish.st?.earned) || 0,
            won: !!fish.won
        };
    }

    let slots = 0, kg = 0, earned = 0, money = 0, sectors = 0, launches = 0, buildings = 0, won = false;
    for (let i = 0; i < 6; i++) {
        const w = safeJsonLs('mondfeger.slot.' + i);
        if (!w || typeof w !== 'object') continue;
        slots++;
        kg += Number(w.stats?.kg) || 0;
        earned += Number(w.stats?.earned) || 0;
        money = Math.max(money, Number(w.money) || 0);
        sectors += Number(w.stats?.sectors) || 0;
        launches += Number(w.stats?.launches) || 0;
        buildings += Array.isArray(w.builds) ? w.builds.length : 0;
        if (w.won) won = true;
    }
    if (slots) {
        out.moon = {
            slots, kg: Math.round(kg * 10) / 10, earned: Math.round(earned),
            money: Math.round(money), sectors, launches, buildings, won
        };
    }

    const west = safeJsonLs('abendrot1899.save');
    if (west && typeof west === 'object') {
        const ws = west.stats || {};
        out.west = {
            money: Math.round(Number(west.money) || 0),
            honor: Math.round(Number(west.honor) || 0),
            bounty: Math.round(Number(west.bounty) || 0),
            chapter: Math.round(Number(west.chapter) || 1),
            missions: Math.round(Number(ws.missions) || 0),
            hunted: Math.round(Number(ws.hunted) || 0),
            perfectPelts: Math.round(Number(ws.perfectPelts) || 0),
            bountiesCleared: Math.round(Number(ws.bountiesCleared) || 0),
            horseBond: Math.round(Number(west.horseBond) || 1),
            regions: Array.isArray(west.discoveredRegions) ? west.discoveredRegions.length : 1,
            campLevel: Math.round(Number(west.campLevel) || 1),
            fishCaught: Math.round(Number(ws.fishCaught) || 0),
            playSec: Math.round(Number(ws.playSec) || 0),
            won: !!west.won
        };
    }
    const flight = safeJsonLs('wolkenbrecher.save');
    if (flight && typeof flight === 'object') {
        out.flight = {
            missions: Array.isArray(flight.completed) ? flight.completed.length : 0,
            kills: Math.round(Number(flight.kills) || 0),
            landings: Math.round(Number(flight.landings) || 0),
            flightSec: Math.round(Number(flight.flightSec) || 0),
            bestScore: Math.round(Number(flight.bestScore) || 0),
            totalScore: Math.round(Number(flight.totalScore) || 0),
            aircraft: String(flight.aircraft || 'f22').slice(0, 24)
        };
    }
    return out;
}

let lastSyncedStatsSig = '';
export async function syncLocalGameStats(gameId = '', appName = '', { force = false } = {}) {
    if (!auth.currentUser) return null;
    const local = readLocalGameStats(appName);
    if (!Object.keys(local).length && !gameId) return null;
    const compact = Core()?.compactStats ? Core().compactStats(local) : local;
    const sig = JSON.stringify([gameId, compact]);
    if (!force && sig === lastSyncedStatsSig) return null;
    const res = await apiJson('/games/stats', { method: 'POST', body: { game: gameId, stats: compact } });
    lastSyncedStatsSig = sig;
    return res;
}

function writeSingleAccountGameSession(appName, azToken) {
    if (!appName) return;
    const tok = azToken || ('cg_local_' + appName.toLowerCase());
    try {
        localStorage.setItem(ACTIVE_SESS_KEY, JSON.stringify({ appName, azToken: tok, ts: Date.now() }));
        localStorage.setItem('arenazero.sess', JSON.stringify({ t: tok, n: appName }));
        localStorage.setItem('arenazero.consent', JSON.stringify({ v: 1, pref: true, t: Date.now() }));
        localStorage.setItem('leuchtfeuer.name', appName);
        localStorage.setItem('mondfeger.name', appName);
        localStorage.setItem('abendrot1899.name', appName);
        localStorage.setItem('wolkenbrecher.name', appName);
    } catch (_) {}
}

// ---------- Kleines CodenGames-Pop-up im unteren ~25%-Bereich beim neuen Chat ----------
export function mountGamesWelcomePopup() {
    const main = document.querySelector('.main-content');
    if (!main || document.getElementById('codengames-popup')) return;
    if (sessionStorage.getItem(POPUP_DISMISSED_KEY) === '1') return;

    const pop = h('aside', {
        id: 'codengames-popup',
        class: 'cg-welcome-popup',
        role: 'complementary',
        'aria-label': 'CodenGames Schnellstart'
    },
        h('div', { class: 'cg-pop-thumbs', 'aria-hidden': 'true' },
            h('img', { src: '/games/thumbs/arena.webp', alt: '' }),
            h('img', { src: '/games/thumbs/fish.webp', alt: '' }),
            h('img', { src: '/games/thumbs/moon.webp', alt: '' }),
            h('img', { src: '/games/thumbs/west.webp', alt: '' }),
            h('img', { src: '/games/thumbs/flight.webp', alt: '' })
        ),
        h('div', { class: 'cg-pop-copy' },
            h('div', { class: 'cg-pop-title' },
                h('span', { text: 'CodenGames' }),
                h('span', { class: 'cg-pop-badge', text: 'Neu' })
            ),
            h('div', { class: 'cg-pop-sub', text: 'Arena Zero · Leuchtfeuer · Mondfeger · Abendrot 1899 · Wolkenbrecher' })
        ),
        h('button', {
            type: 'button',
            id: 'codengames-popup-play',
            class: 'cg-pop-play',
            onclick: () => Router.go('games')
        }, ic('sports_esports'), h('span', { text: 'Jetzt spielen' })),
        h('button', {
            type: 'button',
            class: 'cg-pop-close',
            title: 'Ausblenden',
            'aria-label': 'CodenGames-Hinweis schließen',
            onclick: () => {
                sessionStorage.setItem(POPUP_DISMISSED_KEY, '1');
                pop.classList.add('hidden');
            }
        }, ic('close'))
    );
    main.appendChild(pop);
}

// Sidebar-Badge für offene Freundschaftsanfragen / ungelesene Gaming-DMs aktualisieren
export async function refreshGamesNavBadge() {
    if (!auth.currentUser || document.hidden) return;
    try {
        const s = await apiJson('/games/summary');
        const badge = document.getElementById('games-nav-badge');
        if (!badge) return;
        const n = (s.incomingRequests || 0) + (s.unreadDms || 0);
        badge.textContent = n > 99 ? '99+' : String(n);
        badge.style.display = n > 0 ? '' : 'none';
    } catch (_) {}
}

// ---------- Vollbild CodenGames View (#/games) ----------
let st = null;
let prevSidebarCollapsed = false;

function resetState() {
    return {
        host: null,
        mounted: false,
        tab: 'games', // games | discord | friends | leaderboard | profile | owner
        loadingTab: false,
        loadingLabel: '',
        profile: null,
        azToken: '',
        isOwner: false,
        storage: null,
        spacetimedb: null,
        incomingRequests: 0,
        unreadDms: 0,
        // Aktives Spiel
        activeGame: null,
        stageEl: null,
        msgListener: null,
        // Chats (Server, Kanäle, DMs)
        servers: [],
        activeServerId: 'official_lounge',
        serverDetail: null,
        activeChannelId: 'ch_official_allgemein',
        discordMode: 'server', // server | dm
        dmConversations: [],
        activeDmPeer: null,
        messages: [],
        pollTimer: null,
        rtWs: null,
        rtBeat: null,
        rtConnected: false,
        lastPollAt: 0,
        // Freunde & Bestenliste & Owner
        friendsData: { friends: [], incoming: [], outgoing: [] },
        searchResults: [],
        searchQuery: '',
        lbGame: 'overall',
        lbScope: 'global',
        leaderboard: [],
        ownerData: null,
        ownerQuery: ''
    };
}

function closeRealtime() {
    if (!st) return;
    st.rtConnected = false;
    if (st.rtBeat) { clearInterval(st.rtBeat); st.rtBeat = null; }
    if (st.rtWs) { try { st.rtWs.close(); } catch (_) {} st.rtWs = null; }
}

function connectChannelRealtime(topicKey, onSignal) {
    closeRealtime();
    try {
        const ws = new WebSocket(SB_REALTIME_URL.replace(/^http/, 'ws') + '/realtime/v1/websocket?apikey=' + encodeURIComponent(SB_REALTIME_KEY) + '&vsn=1.0.0');
        st.rtWs = ws;
        let ref = 0;
        const topic = 'realtime:codengames-' + topicKey;
        ws.onopen = () => {
            if (st) st.rtConnected = true;
            ws.send(JSON.stringify({ topic, event: 'phx_join', payload: { config: { broadcast: { self: false } } }, ref: String(++ref) }));
            st.rtBeat = setInterval(() => {
                if (ws.readyState === 1) ws.send(JSON.stringify({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(++ref) }));
            }, 25_000);
        };
        ws.onclose = () => { if (st) st.rtConnected = false; };
        ws.onerror = () => { if (st) st.rtConnected = false; };
        ws.onmessage = (ev) => {
            try {
                const msg = JSON.parse(ev.data);
                if (msg.event === 'broadcast' && msg.payload?.event === 'new_msg') onSignal();
            } catch (_) {}
        };
    } catch (_) {}
}

function broadcastChannelPing(topicKey) {
    if (!st?.rtWs || st.rtWs.readyState !== 1) return;
    try {
        st.rtWs.send(JSON.stringify({
            topic: 'realtime:codengames-' + topicKey,
            event: 'broadcast',
            payload: { type: 'broadcast', event: 'new_msg', payload: { t: Date.now() } },
            ref: String(Date.now())
        }));
    } catch (_) {}
}

const PERF_KEY = 'codengames.perf';
const IS_IPAD = /iPad/i.test(navigator.userAgent || '') || (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1);
const IS_TOUCH_DEV = IS_IPAD || ('ontouchstart' in window) || (navigator.maxTouchPoints || 0) > 0;
const BLE_SUPPORTED = !!(navigator.bluetooth && typeof navigator.bluetooth.requestDevice === 'function');

function getPerfMode() {
    try {
        const v = localStorage.getItem(PERF_KEY);
        if (v === 'fast' || v === 'auto' || v === 'ultra') return v;
    } catch (_) {}
    return 'auto';
}
function setPerfMode(mode) {
    if (!['fast', 'auto', 'ultra'].includes(mode)) return;
    try { localStorage.setItem(PERF_KEY, mode); } catch (_) {}
    const frame = st?.stageEl?.querySelector('iframe');
    if (frame?.contentWindow) {
        try { frame.contentWindow.postMessage({ codenGames: 'perf_mode', mode }, '*'); } catch (_) {}
    }
}

function netBadgeInfo(mode, peers = 0) {
    if (mode === 'bluetooth') return { text: 'Bluetooth Direkt', cls: 'ble', icon: 'bluetooth_connected' };
    if (mode === 'lan') return { text: `LAN Direkt (${peers})`, cls: 'ok', icon: 'wifi' };
    if (mode === 'p2p') return { text: `P2P Direkt (${peers})`, cls: 'ok', icon: 'hub' };
    if (mode === 'local') return { text: 'Lokal (0 ms)', cls: 'ok', icon: 'devices' };
    if (mode === 'spacetimedb') return { text: 'SpacetimeDB Live', cls: 'stdb', icon: 'bolt' };
    if (mode === 'supabase') return { text: 'Supabase Relay', cls: '', icon: 'cloud' };
    return { text: 'Lokal/LAN bereit', cls: 'ok', icon: 'wifi' };
}

function dismissStageLoader() {
    const loader = document.getElementById('cg-stage-loader');
    if (!loader || loader.classList.contains('fade')) return;
    loader.classList.add('fade');
    setTimeout(() => { try { loader.remove(); } catch (_) {} }, 320);
}

function closeStage(skipRefresh = false) {
    if (!st) return;
    if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
    }
    if (st.stageEl) {
        st.stageEl.remove();
        st.stageEl = null;
    }
    const wasGame = st.activeGame;
    st.activeGame = null;
    document.title = 'CodenGames · Coden AI';
    if (wasGame && st.profile) {
        apiJson('/games/presence', { method: 'POST', body: { game: '' } }).catch(() => {});
        syncLocalGameStats(wasGame, st.profile.appName).then((r) => {
            if (r?.profile && st) {
                st.profile = r.profile;
                if (!skipRefresh && st.mounted && st.tab === 'games') renderMain();
            }
        }).catch(() => {});
    }
}

function launchGame(gameId) {
    const g = Core()?.GAME_MAP?.[gameId];
    if (!g || !st?.profile) return;
    writeSingleAccountGameSession(st.profile.appName, st.azToken);
    st.activeGame = gameId;
    apiJson('/games/presence', { method: 'POST', body: { game: gameId } }).catch(() => {});

    const perf = getPerfMode();
    const qs = new URLSearchParams({ cg_name: st.profile.appName, cg_token: st.azToken || '', cg_perf: perf });
    if (st.spacetimedb?.configured && st.spacetimedb.url && st.spacetimedb.module) {
        qs.set('cg_stdb_url', st.spacetimedb.url);
        qs.set('cg_stdb_mod', st.spacetimedb.module);
    }
    const iframe = h('iframe', {
        src: `${g.url}?${qs.toString()}`,
        title: g.name,
        allow: 'fullscreen; autoplay; clipboard-write; gamepad; pointer-lock; bluetooth'
    });
    iframe.addEventListener('load', () => {
        try { iframe.focus(); iframe.contentWindow.focus(); } catch (_) {}
        // Kurze Übergangspause, damit das Spiel fertig gerendert ist (ohne Login-Aufblitzen)
        setTimeout(dismissStageLoader, 240);
    });
    // Sicherheits-Fallback, falls das Spiel schon bereit ist
    setTimeout(dismissStageLoader, 6000);

    const stageLoader = h('div', { class: 'cg-stage-loader', id: 'cg-stage-loader', role: 'status', 'aria-live': 'polite' },
        h('img', { class: 'cg-stage-loader-thumb', src: g.thumb, alt: '' }),
        h('div', { class: 'cg-stage-loader-title', text: g.name }),
        h('div', { class: 'cg-stage-loader-sub' },
            h('span', { class: 'cg-spinner sm', 'aria-hidden': 'true' }),
            h('span', { text: `${g.name} wird gestartet …` })
        )
    );

    const netPill = h('span', { class: 'cg-stage-pill ok', id: 'cg-stage-net' }, ic('wifi'), h('span', { text: 'Lokal/LAN bereit' }));
    const fpsPill = h('span', { class: 'cg-stage-pill', id: 'cg-stage-fps', text: perf === 'fast' ? '60 FPS Modus' : (perf === 'ultra' ? 'Ultra' : 'Auto FPS') });
    const perfCycle = ['auto', 'fast', 'ultra'];
    const perfLabels = { auto: 'Auto', fast: 'Flüssig', ultra: 'Ultra' };
    const perfBtn = h('button', {
        type: 'button',
        class: 'cg-stage-btn',
        title: 'Grafik- & Anti-Lag-Modus umschalten',
        onclick: () => {
            const cur = getPerfMode();
            const next = perfCycle[(perfCycle.indexOf(cur) + 1) % perfCycle.length];
            setPerfMode(next);
            perfBtn.lastChild.textContent = perfLabels[next];
            toast(`Leistungsmodus: ${perfLabels[next]}`, { type: 'info' });
        }
    }, ic('speed'), h('span', { text: perfLabels[perf] }));

    const bleBtn = BLE_SUPPORTED ? h('button', {
        type: 'button',
        class: 'cg-stage-btn',
        title: 'Nahbereich über Web Bluetooth verbinden (ohne Datenbank)',
        onclick: () => {
            try { iframe.contentWindow?.postMessage({ codenGames: 'ble_connect' }, '*'); } catch (_) {}
        }
    }, ic('bluetooth_searching'), h('span', { text: 'Bluetooth' })) : null;

    const fsBtn = document.fullscreenEnabled ? h('button', {
        type: 'button',
        class: 'cg-stage-btn',
        title: 'Vollbild umschalten',
        onclick: () => {
            if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
            else st?.stageEl?.requestFullscreen?.().catch(() => {});
        }
    }, ic('fullscreen')) : null;

    const stage = h('div', { class: 'cg-stage', id: 'cg-game-stage' },
        stageLoader,
        h('div', { class: 'cg-stage-bar' },
            netPill,
            fpsPill,
            perfBtn,
            bleBtn,
            fsBtn,
            h('button', {
                type: 'button',
                class: 'cg-stage-exit',
                onclick: () => closeStage()
            }, ic('arrow_back'), h('span', { text: 'CodenGames' }))
        ),
        iframe
    );
    st.stageEl = stage;
    document.body.appendChild(stage);
    document.title = `${g.name} · CodenGames`;
}

// ---------- UI-Render-Helfer ----------
function renderShell() {
    if (!st?.host) return;
    st.host.replaceChildren();
    const app = h('div', { class: 'cg-app' });

    if (!st.profile) {
        app.append(renderOnboarding());
        st.host.append(app);
        return;
    }

    const rail = h('nav', { class: 'cg-rail', 'aria-label': 'CodenGames Navigation' },
        h('button', {
            type: 'button',
            class: 'cg-rail-back',
            title: 'Zurück zu Coden AI',
            'aria-label': 'Zurück zu Coden AI',
            onclick: () => Router.go('chat')
        }, ic('arrow_back')),
        h('div', { class: 'cg-rail-sep' }),
        railBtn('games', 'sports_esports', 'Spiele'),
        railBtn('discord', 'forum', 'Chats', st.unreadDms),
        railBtn('friends', 'group', 'Freunde', st.incomingRequests),
        railBtn('leaderboard', 'leaderboard', 'Rangliste'),
        railBtn('profile', 'person', 'Profil'),
        st.isOwner ? railBtn('owner', 'shield_person', 'Owner', 0, 'owner-btn') : null,
        h('div', { class: 'cg-rail-spacer' }),
        h('button', {
            type: 'button',
            class: 'cg-rail-avatar',
            style: `background:${st.profile.avatarColor || '#3B82F6'}`,
            title: `${st.profile.appName} – Profil öffnen`,
            onclick: () => switchTab('profile')
        }, (st.profile.appName || 'S')[0].toUpperCase())
    );

    const main = h('div', { class: 'cg-main', id: 'cg-main' });
    app.append(rail, main);
    st.host.append(app);
    renderMain();
}

function railBtn(id, iconName, label, badge = 0, extra = '') {
    return h('button', {
        type: 'button',
        class: `cg-rail-btn${st.tab === id ? ' active' : ''}${extra ? ' ' + extra : ''}`,
        onclick: () => switchTab(id)
    },
        ic(iconName),
        h('span', { text: label }),
        badge > 0 ? h('span', { class: 'cg-rail-badge', text: badge > 99 ? '99+' : String(badge) }) : null
    );
}

async function switchTab(tab) {
    if (!st) return;
    if (st.pollTimer) { clearInterval(st.pollTimer); st.pollTimer = null; }
    closeRealtime();
    st.tab = tab;
    const loadLabels = {
        discord: 'Chats werden geladen …',
        friends: 'Freundesliste wird geladen …',
        leaderboard: 'Bestenliste wird geladen …',
        owner: 'Owner-Dashboard wird geladen …'
    };
    st.loadingTab = !!loadLabels[tab];
    st.loadingLabel = loadLabels[tab] || '';
    renderShell();
    try {
        if (tab === 'discord') await loadDiscord();
        else if (tab === 'friends') await loadFriends();
        else if (tab === 'leaderboard') await loadLeaderboard();
        else if (tab === 'owner' && st.isOwner) await loadOwnerDashboard();
    } finally {
        if (st) {
            st.loadingTab = false;
            renderMain();
        }
    }
}

function renderOnboarding() {
    const colors = Core()?.AVATAR_COLORS || ['#3B82F6', '#3FD6B4', '#FF7A2F', '#D39A48'];
    let pickedColor = colors[1] || '#3FD6B4';
    const errEl = h('div', { class: 'cg-err' });
    const nameIn = h('input', {
        type: 'text',
        class: 'cg-input',
        maxlength: '14',
        placeholder: 'z. B. PixelFuchs',
        autocomplete: 'off',
        'aria-label': 'Dein CodenGames App-Name'
    });
    const statusIn = h('input', {
        type: 'text',
        class: 'cg-input',
        maxlength: '80',
        placeholder: 'z. B. Bereit für Arena Zero!',
        autocomplete: 'off'
    });
    const submitBtn = h('button', { type: 'submit', class: 'cg-btn pri', style: 'width:100%;min-height:44px' },
        ic('sports_esports'), h('span', { text: 'App-Name festlegen & spielen' })
    );

    const colorWrap = h('div', { class: 'cg-colors' },
        ...colors.map((c) => {
            const dot = h('button', {
                type: 'button',
                class: 'cg-color-dot' + (c === pickedColor ? ' active' : ''),
                style: `background:${c}`,
                'aria-label': `Farbe ${c}`,
                onclick: () => {
                    pickedColor = c;
                    colorWrap.querySelectorAll('.cg-color-dot').forEach(x => x.classList.remove('active'));
                    dot.classList.add('active');
                }
            });
            return dot;
        })
    );

    const form = h('form', {
        class: 'cg-onboard-card',
        onsubmit: async (e) => {
            e.preventDefault();
            errEl.textContent = '';
            const check = Core().validateAppName(nameIn.value);
            if (!check.ok) { errEl.textContent = check.error; return; }
            setBtnLoading(submitBtn, true, 'Konto wird eingerichtet …');
            try {
                const res = await apiJson('/games/me', {
                    method: 'PUT',
                    body: { appName: check.name, avatarColor: pickedColor, statusText: statusIn.value.trim() }
                });
                st.profile = res.profile;
                st.azToken = res.azToken;
                st.storage = res.storage;
                writeSingleAccountGameSession(st.profile.appName, st.azToken);
                // Eventuelle vorhandene lokale Spielstände sofort mitnehmen
                await syncLocalGameStats('', st.profile.appName).then((r) => {
                    if (r?.profile) st.profile = r.profile;
                }).catch(() => {});
                toast(`Willkommen in CodenGames, ${st.profile.appName}!`, { type: 'success' });
                renderShell();
            } catch (err) {
                errEl.textContent = err.message || 'Konnte App-Name nicht speichern.';
            } finally {
                setBtnLoading(submitBtn, false);
            }
        }
    },
        h('div', { class: 'cg-onboard-thumbs' },
            h('img', { src: '/games/thumbs/arena.webp', alt: 'Arena Zero' }),
            h('img', { src: '/games/thumbs/fish.webp', alt: 'Leuchtfeuer' }),
            h('img', { src: '/games/thumbs/moon.webp', alt: 'Mondfeger' }),
            h('img', { src: '/games/thumbs/west.webp', alt: 'Abendrot 1899' }),
            h('img', { src: '/games/thumbs/flight.webp', alt: 'Wolkenbrecher' })
        ),
        h('h1', { text: 'Willkommen bei CodenGames' }),
        h('p', {
            class: 'cg-onboard-sub',
            text: `Du spielst direkt mit deinem angemeldeten Coden-Konto (${auth.currentUser?.email || 'angemeldet'}) – kein weiteres Login nötig. Wähle nur einmalig deinen App-Namen für alle Spiele & die Community.`
        }),
        h('div', { class: 'cg-field' },
            h('label', { text: 'Dein einziger App-Name (3–14 Zeichen)' }),
            nameIn
        ),
        h('div', { class: 'cg-field' },
            h('label', { text: 'Kurzer Gaming-Status (optional)' }),
            statusIn
        ),
        h('div', { class: 'cg-field' },
            h('label', { text: 'Profilfarbe' }),
            colorWrap
        ),
        errEl,
        submitBtn,
        h('button', {
            type: 'button',
            class: 'cg-btn',
            style: 'width:100%;margin-top:8px',
            onclick: () => Router.go('chat')
        }, ic('arrow_back'), h('span', { text: 'Zurück zu Coden AI' }))
    );

    return h('div', { class: 'cg-onboard-wrap' }, form);
}

function renderMain() {
    const main = document.getElementById('cg-main');
    if (!main || !st) return;
    main.replaceChildren();
    if (st.loadingTab) {
        main.append(renderLoader(st.loadingLabel || 'Lädt …'));
        return;
    }
    if (st.tab === 'games') main.append(renderGamesView());
    else if (st.tab === 'discord') main.append(renderDiscordView());
    else if (st.tab === 'friends') main.append(renderFriendsView());
    else if (st.tab === 'leaderboard') main.append(renderLeaderboardView());
    else if (st.tab === 'profile') main.append(renderProfileView());
    else if (st.tab === 'owner' && st.isOwner) main.append(renderOwnerView());
}

// ---------- TAB 1: SPIELE ----------
function renderGamesView() {
    const p = st.profile;
    const s = p.stats || Core().emptyStats();
    const lvl = Core().computeLevel(s.arena?.xp || 0);
    const dbBadge = st.storage?.activeBackend === 'firebase'
        ? h('span', { class: 'cg-pill warn', title: st.storage.lastSupabaseError || 'Firebase Ausweich-Datenbank aktiv' }, ic('database'), 'Firebase-Fallback')
        : h('span', { class: 'cg-pill ok' }, ic('database'), 'Supabase aktiv');
    const stdbBadge = st.spacetimedb?.configured
        ? h('span', { class: 'cg-pill stdb', title: `SpacetimeDB Live: ${st.spacetimedb.url} (${st.spacetimedb.module})` }, ic('bolt'), 'SpacetimeDB Live')
        : null;

    const askCodenBtn = h('button', {
        type: 'button',
        class: 'cg-btn',
        onclick: () => {
            Router.go('chat');
            setTimeout(() => {
                document.dispatchEvent(new CustomEvent('coden:compose', {
                    detail: { text: 'Wie ist mein aktueller Spielstatus in CodenGames (Arena Zero, Leuchtfeuer, Mondfeger, Abendrot 1899 & Wolkenbrecher)?', send: true }
                }));
            }, 80);
        }
    }, ic('auto_awesome'), h('span', { text: 'Coden nach Spielstatus fragen' }));

    const hero = h('section', { class: 'cg-hero' },
        h('div', { class: 'cg-hero-left' },
            h('div', { class: 'cg-hero-avatar', style: `background:${p.avatarColor}` }, p.appName[0].toUpperCase()),
            h('div', {},
                h('div', { class: 'cg-hero-title' },
                    h('span', { text: p.appName }),
                    h('span', { class: 'cg-pill ok', text: `Level ${lvl.level}` }),
                    dbBadge,
                    stdbBadge
                ),
                h('div', { class: 'cg-hero-meta' },
                    h('span', { text: `${p.totalScore || 0} Gesamtpunkte` }),
                    h('span', { text: '·' }),
                    h('span', { class: 'cg-xp-bar' }, h('span', { class: 'cg-xp-fill', style: `width:${lvl.pct}%` })),
                    h('span', { text: `${s.arena?.xp || 0} XP` }),
                    p.statusText ? h('span', { text: `· „${p.statusText}“` }) : null
                )
            )
        ),
        h('div', { class: 'cg-hero-actions' },
            askCodenBtn,
            h('button', {
                type: 'button',
                class: 'cg-btn pri',
                onclick: () => switchTab('discord')
            }, ic('forum'), h('span', { text: 'CodenGames Chats' }))
        )
    );

    const gameStatsPills = (id) => {
        if (id === 'arena') {
            return [
                h('span', { class: 'cg-pill', text: `${s.arena.kills} Kills` }),
                h('span', { class: 'cg-pill', text: `Welle ${s.arena.bestWave}` }),
                h('span', { class: 'cg-pill', text: `${s.arena.brWins} BR-Siege` })
            ];
        }
        if (id === 'fish') {
            return [
                h('span', { class: 'cg-pill', text: `${s.fish.caught} Fische` }),
                h('span', { class: 'cg-pill', text: `${s.fish.earned} Münzen` }),
                h('span', { class: 'cg-pill', text: `${s.fish.species} Arten` })
            ];
        }
        if (id === 'west') {
            const w = s.west || { chapter: 1, money: 0, honor: 0, hunted: 0 };
            return [
                h('span', { class: 'cg-pill', text: `Kap. ${w.chapter || 1}/6` }),
                h('span', { class: 'cg-pill', text: `$${w.money || 0}` }),
                h('span', { class: 'cg-pill', text: `Ehre ${w.honor >= 0 ? '+' : ''}${w.honor || 0}` })
            ];
        }
        if (id === 'flight') {
            const fl = s.flight || { missions: 0, kills: 0, landings: 0 };
            return [
                h('span', { class: 'cg-pill', text: `${fl.missions || 0}/8 Missionen` }),
                h('span', { class: 'cg-pill', text: `${fl.kills || 0} Abschüsse` }),
                h('span', { class: 'cg-pill', text: `${fl.landings || 0} Landungen` })
            ];
        }
        return [
            h('span', { class: 'cg-pill', text: `${s.moon.kg} kg Staub` }),
            h('span', { class: 'cg-pill', text: `${s.moon.sectors} Sektoren` }),
            h('span', { class: 'cg-pill', text: `${s.moon.launches} Raketen` })
        ];
    };

    const grid = h('div', { class: 'cg-games-grid' },
        ...(Core()?.GAMES || []).map((g) => h('article', {
            class: 'cg-game-card',
            style: `--cg-accent:${g.accent}`
        },
            h('div', { class: 'cg-game-thumb-wrap' },
                h('img', { src: g.thumb, alt: g.name, loading: 'lazy' }),
                h('div', { class: 'cg-game-tags' }, ...g.tags.map(t => h('span', { class: 'cg-game-tag', text: t })))
            ),
            h('div', { class: 'cg-game-body' },
                h('h3', { text: g.name }),
                h('p', { text: g.desc }),
                h('div', { class: 'cg-game-stats-mini' }, ...gameStatsPills(g.id)),
                h('button', {
                    type: 'button',
                    class: 'cg-game-play-btn',
                    onclick: () => launchGame(g.id)
                }, ic('play_arrow'), h('span', { text: 'Jetzt spielen' }))
            )
        ))
    );

    const quickRow = h('div', { class: 'cg-grid-2' },
        h('div', { class: 'cg-card' },
            h('h3', {}, ic('forum'), 'Gaming-Community & Chats'),
            h('p', { style: 'font-size:13.5px;color:var(--text-secondary);margin-bottom:12px', text: 'Schreibe in den CodenGames Chats mit anderen Spielern, teile Koop- & Trupp-Codes für Leuchtfeuer, Mondfeger & Abendrot 1899 oder starte deinen eigenen Clan-Server.' }),
            h('button', { type: 'button', class: 'cg-btn pri sm', onclick: () => switchTab('discord') }, ic('forum'), 'Chats öffnen')
        ),
        h('div', { class: 'cg-card' },
            h('h3', {}, ic('group'), 'Freunde & Rangliste'),
            h('p', { style: 'font-size:13.5px;color:var(--text-secondary);margin-bottom:12px', text: 'Füge Freunde über ihren App-Namen hinzu, sieh wer gerade spielt und vergleiche deine Rekorde in allen vier Spielen.' }),
            h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' },
                h('button', { type: 'button', class: 'cg-btn sm', onclick: () => switchTab('friends') }, ic('person_add'), 'Freunde finden'),
                h('button', { type: 'button', class: 'cg-btn sm', onclick: () => switchTab('leaderboard') }, ic('leaderboard'), 'Bestenliste')
            )
        )
    );

    const curPerf = getPerfMode();
    const netRouteText = st.spacetimedb?.configured
        ? (BLE_SUPPORTED ? '1. Bluetooth → 2. WLAN-LAN P2P → 3. SpacetimeDB Live → 4. Supabase' : '1. WLAN-LAN P2P → 2. SpacetimeDB Live → 3. Supabase')
        : (BLE_SUPPORTED ? '1. Bluetooth → 2. WLAN-LAN P2P → 3. SpacetimeDB / Datenbank' : '1. WLAN-LAN P2P Direkt → 2. SpacetimeDB / Datenbank');
    const optBar = h('section', { class: 'cg-opt-bar', 'aria-label': 'Gerät, Leistung und Nahbereich-Verbindung' },
        h('div', { class: 'cg-opt-group' },
            h('span', { class: 'cg-pill ok' }, ic(IS_IPAD ? 'tablet_mac' : (IS_TOUCH_DEV ? 'tablet' : 'computer')), IS_IPAD ? 'iPad optimiert' : (IS_TOUCH_DEV ? 'Touch optimiert' : 'Computer optimiert')),
            h('span', { class: 'cg-opt-label' }, ic('speed'), 'Anti-Lag:'),
            h('div', { class: 'cg-seg', role: 'group', 'aria-label': 'Leistungsmodus' },
                ...[['fast', 'Flüssig (60 FPS)'], ['auto', 'Auto'], ['ultra', 'Ultra']].map(([k, lbl]) => h('button', {
                    type: 'button',
                    class: curPerf === k ? 'active' : '',
                    onclick: () => {
                        setPerfMode(k);
                        toast(`Leistungsmodus auf „${lbl}“ gesetzt.`, { type: 'info' });
                        renderMain();
                    }
                }, lbl))
            )
        ),
        h('div', { class: 'cg-opt-group' },
            h('span', { class: 'cg-opt-label', title: 'Multiplayer verbindet zuerst direkt (Bluetooth / gleiches WLAN via WebRTC P2P) und nutzt sonst SpacetimeDB Live oder Supabase' },
                ic('wifi'),
                netRouteText
            ),
            h('button', {
                type: 'button',
                class: 'cg-btn sm',
                onclick: async () => {
                    if (!BLE_SUPPORTED) {
                        toast('Web Bluetooth ist auf diesem Browser (z. B. iPad Safari) nicht verfügbar – im gleichen WLAN verbinden sich eure Geräte automatisch direkt per LAN P2P (ohne Datenbank)!', { type: 'info' });
                        return;
                    }
                    try {
                        const dev = await navigator.bluetooth.requestDevice({
                            filters: [{ services: ['c0de0001-6a6d-4e53-9f2a-c0de6a6d0001'] }],
                            optionalServices: ['c0de0001-6a6d-4e53-9f2a-c0de6a6d0001']
                        });
                        toast(`Bluetooth-Gerät gefunden: ${dev.name || 'Nahbereich-Peer'}`, { type: 'success' });
                    } catch (err) {
                        if (err?.name !== 'NotFoundError') toast(err?.message || 'Bluetooth-Suche abgebrochen – WLAN-LAN P2P & Datenbank bleiben aktiv.', { type: 'info' });
                    }
                }
            }, ic('bluetooth_searching'), 'Bluetooth prüfen')
        )
    );

    return h('div', { class: 'cg-scroll' },
        hero,
        optBar,
        h('div', { class: 'cg-section-head' },
            h('h2', {}, ic('sports_esports'), 'Spielebibliothek'),
            h('span', { class: 'cg-pill', text: `${(Core()?.GAMES || []).length} Spiele · Vollbild · Auto-Login aktiv` })
        ),
        grid,
        quickRow
    );
}

// ---------- TAB 2: CODENGAMES CHATS ----------
async function loadDiscord() {
    try {
        const [srvs, dms] = await Promise.all([
            apiJson('/games/servers'),
            apiJson('/games/dms')
        ]);
        st.servers = srvs.servers || [];
        st.dmConversations = dms.conversations || [];
        if (st.discordMode === 'server') {
            if (!st.servers.some(s => s.id === st.activeServerId) && st.servers.length) {
                st.activeServerId = st.servers[0].id;
            }
            if (st.activeServerId) await selectServer(st.activeServerId);
        } else if (st.activeDmPeer) {
            await selectDm(st.activeDmPeer.appName);
        } else {
            renderMain();
        }
        if (st.pollTimer) clearInterval(st.pollTimer);
        st.lastPollAt = Date.now();
        st.pollTimer = setInterval(() => {
            if (!st?.mounted || st.tab !== 'discord' || document.hidden) return;
            const interval = st.rtConnected ? 30_000 : 12_000;
            if (Date.now() - (st.lastPollAt || 0) < interval) return;
            st.lastPollAt = Date.now();
            refreshActiveChat(true);
        }, 6000);
    } catch (e) {
        toast(e.message || 'Community konnte nicht geladen werden.', { type: 'warn' });
    }
}

async function selectServer(serverId) {
    st.discordMode = 'server';
    st.activeServerId = serverId;
    const detail = await apiJson('/games/servers/' + encodeURIComponent(serverId));
    st.serverDetail = detail;
    const channels = detail.channels || [];
    if (!channels.some(c => c.id === st.activeChannelId)) {
        st.activeChannelId = channels[0]?.id || '';
    }
    if (st.activeChannelId) await selectChannel(st.activeChannelId);
    else renderMain();
}

async function selectChannel(channelId) {
    st.discordMode = 'server';
    st.activeChannelId = channelId;
    const msgBox = document.getElementById('cg-msg-list');
    if (msgBox && !st.loadingTab) msgBox.replaceChildren(renderLoader('Nachrichten werden geladen …'));
    const res = await apiJson('/games/channels/' + encodeURIComponent(channelId) + '/messages');
    st.messages = res.messages || [];
    connectChannelRealtime('ch-' + channelId, () => refreshActiveChat(true));
    if (!st.loadingTab) renderMain();
    scrollChatBottom();
}

async function selectDm(appName) {
    st.discordMode = 'dm';
    const msgBox = document.getElementById('cg-msg-list');
    if (msgBox && !st.loadingTab) msgBox.replaceChildren(renderLoader('Chat wird geladen …'));
    const res = await apiJson('/games/dms/' + encodeURIComponent(appName));
    st.activeDmPeer = res.peer;
    st.messages = res.messages || [];
    const pairTopic = 'dm-' + [st.profile.appName.toLowerCase(), appName.toLowerCase()].sort().join('_');
    connectChannelRealtime(pairTopic, () => refreshActiveChat(true));
    if (!st.loadingTab) renderMain();
    scrollChatBottom();
    refreshGamesNavBadge();
}

function buildMessageNodes() {
    if (!st.messages.length) {
        return [h('div', { style: 'margin:auto;text-align:center;color:var(--text-muted);font-size:14px;padding:24px' },
            h('p', { text: st.discordMode === 'dm' && !st.activeDmPeer ? 'Wähle links einen Chat oder klicke bei einem Freund auf „Schreiben“.' : 'Noch keine Nachrichten hier. Schreib einfach Hallo!' })
        )];
    }
    return st.messages.map((m) => h('div', { class: 'cg-msg' },
        h('div', { class: 'cg-msg-av', style: `background:${m.senderColor || '#3B82F6'}` }, (m.senderName || 'S')[0].toUpperCase()),
        h('div', { class: 'cg-msg-body' },
            h('div', { class: 'cg-msg-meta' },
                h('span', { class: 'cg-msg-name', text: m.senderName }),
                m.gameTag && gameLabel(m.gameTag) ? h('span', { class: 'cg-pill ok', text: gameLabel(m.gameTag) }) : null,
                h('span', { class: 'cg-msg-time', text: fmtTime(m.createdAt) })
            ),
            h('div', { class: 'cg-msg-text', text: m.body })
        )
    ));
}

function renderDiscordMessages() {
    const box = document.getElementById('cg-msg-list');
    if (!box) return renderMain();
    box.replaceChildren(...buildMessageNodes());
    scrollChatBottom();
}

async function refreshActiveChat(silent = false) {
    try {
        if (st.discordMode === 'server' && st.activeChannelId) {
            const res = await apiJson('/games/channels/' + encodeURIComponent(st.activeChannelId) + '/messages');
            const prevLen = st.messages.length;
            const prevLast = st.messages[prevLen - 1]?.id;
            st.messages = res.messages || [];
            if (st.messages.length !== prevLen || st.messages[st.messages.length - 1]?.id !== prevLast) {
                renderDiscordMessages();
            }
        } else if (st.discordMode === 'dm' && st.activeDmPeer) {
            const res = await apiJson('/games/dms/' + encodeURIComponent(st.activeDmPeer.appName));
            const prevLen = st.messages.length;
            const prevLast = st.messages[prevLen - 1]?.id;
            st.messages = res.messages || [];
            if (st.messages.length !== prevLen || st.messages[st.messages.length - 1]?.id !== prevLast) {
                renderDiscordMessages();
            }
        }
    } catch (e) {
        if (!silent) toast(e.message, { type: 'warn' });
    }
}

function scrollChatBottom() {
    requestAnimationFrame(() => {
        const box = document.getElementById('cg-msg-list');
        if (box) box.scrollTop = box.scrollHeight;
    });
}

function openCreateServerModal() {
    const nameIn = h('input', { type: 'text', class: 'cg-input', maxlength: '36', placeholder: 'z. B. Mond-Crew Alpha' });
    const descIn = h('input', { type: 'text', class: 'cg-input', maxlength: '140', placeholder: 'Worum geht es auf dem Server?' });
    const err = h('div', { class: 'cg-err' });
    const backdrop = h('div', { class: 'cg-modal-backdrop', onclick: (e) => { if (e.target === backdrop) backdrop.remove(); } },
        h('form', {
            class: 'cg-modal',
            onsubmit: async (e) => {
                e.preventDefault();
                err.textContent = '';
                try {
                    const r = await apiJson('/games/servers', { method: 'POST', body: { name: nameIn.value.trim(), description: descIn.value.trim() } });
                    backdrop.remove();
                    toast(`Server „${r.server.name}“ erstellt! Einladungscode: ${r.server.inviteCode}`, { type: 'success' });
                    await loadDiscord();
                    await selectServer(r.server.id);
                } catch (ex) { err.textContent = ex.message; }
            }
        },
            h('div', { class: 'cg-modal-head' },
                h('h3', { text: 'Neuen Gaming-Server erstellen' }),
                h('button', { type: 'button', class: 'cg-btn sm', onclick: () => backdrop.remove() }, ic('close'))
            ),
            h('div', { class: 'cg-field' }, h('label', { text: 'Servername' }), nameIn),
            h('div', { class: 'cg-field' }, h('label', { text: 'Beschreibung (optional)' }), descIn),
            err,
            h('button', { type: 'submit', class: 'cg-btn pri', style: 'width:100%' }, ic('add'), 'Server erstellen')
        )
    );
    document.body.appendChild(backdrop);
    nameIn.focus();
}

function openJoinServerModal() {
    const codeIn = h('input', { type: 'text', class: 'cg-input', maxlength: '24', placeholder: 'Einladungscode eingeben' });
    const err = h('div', { class: 'cg-err' });
    const backdrop = h('div', { class: 'cg-modal-backdrop', onclick: (e) => { if (e.target === backdrop) backdrop.remove(); } },
        h('form', {
            class: 'cg-modal',
            onsubmit: async (e) => {
                e.preventDefault();
                err.textContent = '';
                try {
                    const r = await apiJson('/games/servers/join', { method: 'POST', body: { code: codeIn.value.trim() } });
                    backdrop.remove();
                    toast(`Server „${r.server.name}“ beigetreten!`, { type: 'success' });
                    await loadDiscord();
                    await selectServer(r.server.id);
                } catch (ex) { err.textContent = ex.message; }
            }
        },
            h('div', { class: 'cg-modal-head' },
                h('h3', { text: 'Gaming-Server beitreten' }),
                h('button', { type: 'button', class: 'cg-btn sm', onclick: () => backdrop.remove() }, ic('close'))
            ),
            h('div', { class: 'cg-field' }, h('label', { text: 'Einladungscode' }), codeIn),
            err,
            h('button', { type: 'submit', class: 'cg-btn pri', style: 'width:100%' }, ic('login'), 'Beitreten')
        )
    );
    document.body.appendChild(backdrop);
    codeIn.focus();
}

function renderDiscordView() {
    const srv = st.serverDetail?.server;
    const channels = st.serverDetail?.channels || [];
    const members = st.serverDetail?.members || [];
    const activeCh = channels.find(c => c.id === st.activeChannelId);

    // 1. Server-Leiste
    const strip = h('aside', { class: 'cg-srv-strip', 'aria-label': 'CodenGames Server' },
        h('button', {
            type: 'button',
            class: 'cg-srv-dot' + (st.discordMode === 'dm' ? ' active' : ''),
            title: 'Direktnachrichten (DMs)',
            style: 'background:#3B82F6;color:#fff',
            onclick: () => { st.discordMode = 'dm'; renderMain(); }
        }, ic('mail')),
        h('div', { class: 'cg-rail-sep' }),
        ...st.servers.map((s) => h('button', {
            type: 'button',
            class: 'cg-srv-dot' + (st.discordMode === 'server' && st.activeServerId === s.id ? ' active' : ''),
            style: `background:${s.color || '#3B82F6'};color:#0e1517`,
            title: s.name,
            onclick: () => selectServer(s.id)
        }, s.isOfficial ? ic('sports_esports') : s.name.slice(0, 2).toUpperCase())),
        h('button', {
            type: 'button',
            class: 'cg-srv-dot',
            title: 'Neuen Gaming-Server erstellen',
            onclick: openCreateServerModal
        }, ic('add')),
        h('button', {
            type: 'button',
            class: 'cg-srv-dot',
            title: 'Per Einladungscode beitreten',
            onclick: openJoinServerModal
        }, ic('link'))
    );

    // 2. Kanäle oder DM-Liste
    let chCol;
    if (st.discordMode === 'dm') {
        chCol = h('aside', { class: 'cg-ch-col' },
            h('div', { class: 'cg-ch-head' }, h('h3', { text: 'Direktnachrichten' })),
            h('div', { class: 'cg-ch-list' },
                st.dmConversations.length
                    ? st.dmConversations.map((c) => h('button', {
                        type: 'button',
                        class: 'cg-ch-item' + (st.activeDmPeer?.appName === c.peer.appName ? ' active' : ''),
                        onclick: () => selectDm(c.peer.appName)
                    },
                        h('span', { class: 'cg-dot' + (c.peer.online ? ' on' : '') }),
                        h('span', { text: c.peer.appName, style: 'flex:1;overflow:hidden;text-overflow:ellipsis' }),
                        c.unread ? h('span', { class: 'cg-pill warn', text: String(c.unread) }) : null
                    ))
                    : h('div', { style: 'padding:12px;font-size:12.5px;color:var(--text-muted)', text: 'Noch keine Direktnachrichten. Klicke rechts auf einen Spieler oder bei „Freunde“ auf Schreiben.' })
            )
        );
    } else {
        const addChBtn = srv?.isOwner || st.isOwner ? h('button', {
            type: 'button',
            class: 'cg-btn sm',
            title: 'Neuen Kanal anlegen',
            onclick: async () => {
                const name = prompt('Name für den neuen Kanal (z. B. turnier):');
                if (!name || !name.trim()) return;
                try {
                    const r = await apiJson(`/games/servers/${encodeURIComponent(srv.id)}/channels`, { method: 'POST', body: { name: name.trim() } });
                    await selectServer(srv.id);
                    await selectChannel(r.channel.id);
                } catch (ex) { toast(ex.message, { type: 'warn' }); }
            }
        }, ic('add')) : null;

        chCol = h('aside', { class: 'cg-ch-col' },
            h('div', { class: 'cg-ch-head' },
                h('h3', { text: srv?.name || 'CodenGames Lounge' }),
                addChBtn
            ),
            srv?.inviteCode ? h('div', { style: 'padding:8px 10px;border-bottom:1px solid var(--border-color);display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:11.5px;color:var(--text-muted)' },
                h('span', { text: `Code: ${srv.inviteCode}` }),
                h('button', {
                    type: 'button',
                    class: 'cg-btn sm',
                    onclick: async () => {
                        try { await navigator.clipboard.writeText(srv.inviteCode); toast('Einladungscode kopiert!', { type: 'success' }); } catch (_) {}
                    }
                }, ic('content_copy'))
            ) : null,
            h('div', { class: 'cg-ch-list' },
                ...channels.map((c) => h('button', {
                    type: 'button',
                    class: 'cg-ch-item' + (c.id === st.activeChannelId ? ' active' : ''),
                    onclick: () => selectChannel(c.id)
                }, ic('tag'), h('span', { text: c.name })))
            )
        );
    }

    // 3. Chat-Bereich
    const chatDisabled = (st.discordMode === 'dm' && !st.activeDmPeer) || (st.discordMode === 'server' && !st.serverDetail);
    const msgInput = h('input', {
        type: 'text',
        class: 'cg-input',
        maxlength: '1200',
        placeholder: st.discordMode === 'dm'
            ? (st.activeDmPeer ? `Nachricht an ${st.activeDmPeer.appName} …` : 'Wähle zuerst einen Gesprächspartner …')
            : (st.serverDetail ? `Nachricht in #${activeCh?.name || 'allgemein'} schreiben …` : 'Kanäle werden geladen …'),
        disabled: chatDisabled
    });
    const tagSel = h('select', { 'aria-label': 'Spiel-Tag' },
        h('option', { value: '', text: 'Kein Spiel-Tag' }),
        h('option', { value: 'arena', text: 'Arena Zero' }),
        h('option', { value: 'fish', text: 'Leuchtfeuer' }),
        h('option', { value: 'moon', text: 'Mondfeger' }),
        h('option', { value: 'west', text: 'Abendrot 1899' }),
        h('option', { value: 'flight', text: 'Wolkenbrecher' })
    );

    const chatForm = h('form', {
        class: 'cg-chat-form',
        onsubmit: async (e) => {
            e.preventDefault();
            const body = msgInput.value.trim();
            if (!body) return;
            msgInput.value = '';
            try {
                if (st.discordMode === 'dm' && st.activeDmPeer) {
                    const r = await apiJson('/games/dms/' + encodeURIComponent(st.activeDmPeer.appName), { method: 'POST', body: { body } });
                    st.messages.push(r.message);
                    const pairTopic = 'dm-' + [st.profile.appName.toLowerCase(), st.activeDmPeer.appName.toLowerCase()].sort().join('_');
                    broadcastChannelPing(pairTopic);
                } else if (st.activeChannelId) {
                    const r = await apiJson('/games/channels/' + encodeURIComponent(st.activeChannelId) + '/messages', {
                        method: 'POST',
                        body: { body, gameTag: tagSel.value }
                    });
                    st.messages.push(r.message);
                    broadcastChannelPing('ch-' + st.activeChannelId);
                }
                renderDiscordMessages();
                msgInput.focus();
            } catch (ex) {
                msgInput.value = body;
                toast(ex.message || 'Nachricht konnte nicht gesendet werden.', { type: 'warn' });
            }
        }
    },
        st.discordMode === 'server' ? tagSel : null,
        msgInput,
        h('button', { type: 'submit', class: 'cg-btn pri', disabled: chatDisabled }, ic('send'))
    );

    const msgList = h('div', { class: 'cg-msg-list', id: 'cg-msg-list' }, ...buildMessageNodes());

    const chatCol = h('section', { class: 'cg-chat-col' },
        h('header', { class: 'cg-chat-head' },
            h('div', {},
                h('div', { class: 'cg-chat-head-title' },
                    ic(st.discordMode === 'dm' ? 'mail' : 'tag'),
                    h('span', { text: st.discordMode === 'dm' ? (st.activeDmPeer ? st.activeDmPeer.appName : 'Direktnachrichten') : (activeCh?.name || 'allgemein') })
                ),
                h('div', { class: 'cg-chat-head-topic', text: st.discordMode === 'dm' ? (st.activeDmPeer?.statusText || 'Privater Chat') : (activeCh?.topic || srv?.description || '') })
            ),
            h('button', { type: 'button', class: 'cg-btn sm', onclick: () => refreshActiveChat(false) }, ic('refresh'), 'Aktualisieren')
        ),
        msgList,
        chatForm
    );

    // 4. Mitglieder-Spalte
    const membersCol = h('aside', { class: 'cg-members-col' },
        h('div', { style: 'font-size:11.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:var(--text-muted);padding:4px 6px' },
            `Spieler (${members.length})`
        ),
        ...members.map((m) => h('div', {
            class: 'cg-member-row',
            title: m.appName === st.profile.appName ? 'Du' : `Direktnachricht an ${m.appName}`,
            onclick: () => { if (m.appName !== st.profile.appName) selectDm(m.appName); }
        },
            h('span', { class: 'cg-dot' + (m.online ? ' on' : '') }),
            h('div', { style: 'min-width:0;flex:1' },
                h('div', { style: 'font-size:13px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis', text: m.appName }),
                h('div', { style: 'font-size:11px;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis', text: m.currentGame ? `Spielt ${gameLabel(m.currentGame)}` : (m.online ? 'Online' : fmtRel(m.lastSeen)) })
            )
        ))
    );

    return h('div', { class: 'cg-discord' }, strip, chCol, chatCol, membersCol);
}

// ---------- TAB 3: FREUNDE ----------
async function loadFriends() {
    try {
        const [f, s] = await Promise.all([
            apiJson('/games/friends'),
            apiJson('/games/players/search?q=' + encodeURIComponent(st.searchQuery || ''))
        ]);
        st.friendsData = f;
        st.searchResults = s.players || [];
        st.incomingRequests = (f.incoming || []).length;
        renderMain();
        refreshGamesNavBadge();
    } catch (e) {
        toast(e.message || 'Freundesliste konnte nicht geladen werden.', { type: 'warn' });
    }
}

function renderFriendsView() {
    const { friends = [], incoming = [], outgoing = [] } = st.friendsData || {};
    const searchIn = h('input', {
        type: 'search',
        class: 'cg-input',
        value: st.searchQuery || '',
        placeholder: 'Spieler nach App-Name suchen …'
    });
    const searchForm = h('form', {
        style: 'display:flex;gap:8px;margin-bottom:14px',
        onsubmit: async (e) => {
            e.preventDefault();
            st.searchQuery = searchIn.value.trim();
            await loadFriends();
        }
    }, searchIn, h('button', { type: 'submit', class: 'cg-btn pri' }, ic('search'), 'Suchen'));

    const relButton = (pl) => {
        if (pl.relation === 'self') return h('span', { class: 'cg-pill', text: 'Du' });
        if (pl.relation === 'friend') {
            return h('button', {
                type: 'button', class: 'cg-btn sm pri',
                onclick: async () => { await switchTab('discord'); await selectDm(pl.appName); }
            }, ic('chat'), 'Schreiben');
        }
        if (pl.relation === 'outgoing') return h('span', { class: 'cg-pill warn', text: 'Angefragt' });
        if (pl.relation === 'incoming') {
            return h('button', {
                type: 'button', class: 'cg-btn sm pri',
                onclick: async () => {
                    await apiJson('/games/friends/respond', { method: 'POST', body: { appName: pl.appName, accept: true } });
                    toast(`${pl.appName} ist jetzt dein Freund!`, { type: 'success' });
                    await loadFriends();
                }
            }, ic('check'), 'Annehmen');
        }
        return h('button', {
            type: 'button', class: 'cg-btn sm',
            onclick: async () => {
                try {
                    const r = await apiJson('/games/friends/request', { method: 'POST', body: { appName: pl.appName } });
                    toast(r.status === 'accepted' ? `${pl.appName} ist jetzt dein Freund!` : `Anfrage an ${pl.appName} gesendet!`, { type: 'success' });
                    await loadFriends();
                } catch (ex) { toast(ex.message, { type: 'warn' }); }
            }
        }, ic('person_add'), 'Hinzufügen');
    };

    const incomingCard = incoming.length ? h('div', { class: 'cg-card', style: 'margin-bottom:16px' },
        h('h3', {}, ic('mark_email_unread'), `Offene Freundschaftsanfragen (${incoming.length})`),
        h('div', { class: 'cg-list' }, ...incoming.map((p) => h('div', { class: 'cg-row-card' },
            h('div', { class: 'cg-row-left' },
                h('div', { class: 'cg-msg-av', style: `background:${p.avatarColor}` }, p.appName[0].toUpperCase()),
                h('div', { class: 'cg-row-copy' },
                    h('strong', { text: p.appName }),
                    h('small', { text: `Level ${p.level} · ${p.totalScore} Punkte` })
                )
            ),
            h('div', { style: 'display:flex;gap:6px' },
                h('button', {
                    type: 'button', class: 'cg-btn sm pri',
                    onclick: async () => {
                        await apiJson('/games/friends/respond', { method: 'POST', body: { appName: p.appName, accept: true } });
                        toast(`${p.appName} angenommen!`, { type: 'success' });
                        await loadFriends();
                    }
                }, ic('check'), 'Annehmen'),
                h('button', {
                    type: 'button', class: 'cg-btn sm danger',
                    onclick: async () => {
                        await apiJson('/games/friends/respond', { method: 'POST', body: { appName: p.appName, accept: false } });
                        await loadFriends();
                    }
                }, ic('close'))
            )
        )))
    ) : null;

    const friendsCard = h('div', { class: 'cg-card' },
        h('h3', {}, ic('group'), `Deine Freunde (${friends.length})`),
        friends.length
            ? h('div', { class: 'cg-list' }, ...friends.map((f) => h('div', { class: 'cg-row-card' },
                h('div', { class: 'cg-row-left' },
                    h('div', { class: 'cg-msg-av', style: `background:${f.avatarColor}` }, f.appName[0].toUpperCase()),
                    h('div', { class: 'cg-row-copy' },
                        h('strong', { text: f.appName }),
                        h('small', { text: (f.currentGame ? `Spielt ${gameLabel(f.currentGame)}` : (f.online ? 'Online' : `Zuletzt ${fmtRel(f.lastSeen)}`)) + ` · Arena Lvl ${f.level} · ${f.stats.fish.caught} Fische · ${f.stats.moon.kg} kg Staub` })
                    )
                ),
                h('div', { style: 'display:flex;gap:6px;flex-shrink:0' },
                    h('button', {
                        type: 'button', class: 'cg-btn sm pri',
                        onclick: async () => { await switchTab('discord'); await selectDm(f.appName); }
                    }, ic('chat'), 'Schreiben'),
                    h('button', {
                        type: 'button', class: 'cg-btn sm danger',
                        title: 'Freund entfernen',
                        onclick: async () => {
                            await apiJson('/games/friends/' + encodeURIComponent(f.appName), { method: 'DELETE' });
                            toast(`${f.appName} entfernt.`, { type: 'info' });
                            await loadFriends();
                        }
                    }, ic('person_remove'))
                )
            )))
            : h('p', { style: 'font-size:13.5px;color:var(--text-secondary)', text: 'Noch keine Freunde hinzugefügt. Suche rechts nach App-Namen anderer CodenGames-Spieler!' }),
        outgoing.length ? h('div', { style: 'margin-top:12px;font-size:12px;color:var(--text-muted)', text: `Gesendete Anfragen: ${outgoing.map(x => x.appName).join(', ')}` }) : null
    );

    const searchCard = h('div', { class: 'cg-card' },
        h('h3', {}, ic('person_search'), 'Community-Spieler finden'),
        searchForm,
        h('div', { class: 'cg-list' },
            st.searchResults.length
                ? st.searchResults.map((pl) => h('div', { class: 'cg-row-card' },
                    h('div', { class: 'cg-row-left' },
                        h('div', { class: 'cg-msg-av', style: `background:${pl.avatarColor}` }, pl.appName[0].toUpperCase()),
                        h('div', { class: 'cg-row-copy' },
                            h('strong', { text: pl.appName }),
                            h('small', { text: pl.statusText || `Level ${pl.level} · ${pl.totalScore} Punkte` })
                        )
                    ),
                    relButton(pl)
                ))
                : h('p', { style: 'font-size:13px;color:var(--text-muted)', text: 'Keine Spieler gefunden.' })
        )
    );

    return h('div', { class: 'cg-scroll' },
        h('div', { class: 'cg-section-head' }, h('h2', {}, ic('group'), 'Freunde & Gaming-Community')),
        incomingCard,
        h('div', { class: 'cg-grid-2' }, friendsCard, searchCard)
    );
}

// ---------- TAB 4: BESTENLISTE ----------
async function loadLeaderboard() {
    if (!st) return;
    st.loadingTab = true;
    st.loadingLabel = 'Bestenliste wird geladen …';
    renderMain();
    try {
        const res = await apiJson(`/games/leaderboard?game=${encodeURIComponent(st.lbGame)}&scope=${encodeURIComponent(st.lbScope)}`);
        st.leaderboard = res.leaderboard || [];
    } catch (e) {
        toast(e.message || 'Bestenliste konnte nicht geladen werden.', { type: 'warn' });
    } finally {
        if (st) {
            st.loadingTab = false;
            renderMain();
        }
    }
}

function renderLeaderboardView() {
    const games = [['overall', 'Gesamt'], ['arena', 'Arena Zero'], ['fish', 'Leuchtfeuer'], ['moon', 'Mondfeger'], ['west', 'Abendrot 1899'], ['flight', 'Wolkenbrecher']];
    return h('div', { class: 'cg-scroll' },
        h('div', { class: 'cg-section-head' },
            h('h2', {}, ic('leaderboard'), 'Bestenliste'),
            h('div', { style: 'display:flex;gap:6px' },
                h('button', {
                    type: 'button', class: 'cg-tab' + (st.lbScope === 'global' ? ' active' : ''),
                    onclick: () => { st.lbScope = 'global'; loadLeaderboard(); }
                }, 'Global'),
                h('button', {
                    type: 'button', class: 'cg-tab' + (st.lbScope === 'friends' ? ' active' : ''),
                    onclick: () => { st.lbScope = 'friends'; loadLeaderboard(); }
                }, 'Freunde')
            )
        ),
        h('div', { class: 'cg-tabs' }, ...games.map(([k, lbl]) => h('button', {
            type: 'button', class: 'cg-tab' + (st.lbGame === k ? ' active' : ''),
            onclick: () => { st.lbGame = k; loadLeaderboard(); }
        }, lbl))),
        h('div', { class: 'cg-table-wrap' },
            h('table', { class: 'cg-table' },
                h('thead', {}, h('tr', {},
                    h('th', { text: '#' }),
                    h('th', { text: 'Spieler' }),
                    h('th', { text: 'Wertung' }),
                    h('th', { text: 'Details' })
                )),
                h('tbody', {},
                    st.leaderboard.length
                        ? st.leaderboard.map((r) => h('tr', {},
                            h('td', { style: 'font-weight:800', text: r.rank <= 3 ? ['🥇', '🥈', '🥉'][r.rank - 1] : `#${r.rank}` }),
                            h('td', {},
                                h('div', { style: 'display:flex;align-items:center;gap:8px' },
                                    h('span', { class: 'cg-dot' + (r.online ? ' on' : '') }),
                                    h('strong', { text: r.appName })
                                )
                            ),
                            h('td', { style: 'font-weight:700;color:#3fd6b4', text: r.primaryLabel }),
                            h('td', { style: 'color:var(--text-secondary)', text: r.secondary })
                        ))
                        : h('tr', {}, h('td', { colspan: '4', style: 'text-align:center;color:var(--text-muted);padding:20px', text: 'Noch keine Einträge in dieser Bestenliste.' }))
                )
            )
        )
    );
}

// ---------- TAB 5: PROFIL & SPIELSTATUS ----------
function renderProfileView() {
    const p = st.profile;
    const s = p.stats || Core().emptyStats();
    const lvl = Core().computeLevel(s.arena.xp);
    const colors = Core()?.AVATAR_COLORS || [];
    let picked = p.avatarColor || '#3B82F6';
    const bioIn = h('input', { type: 'text', class: 'cg-input', maxlength: '180', value: p.bio || '', placeholder: 'Kurze Bio über dich …' });
    const statusIn = h('input', { type: 'text', class: 'cg-input', maxlength: '80', value: p.statusText || '', placeholder: 'Dein Gaming-Status …' });
    const colorWrap = h('div', { class: 'cg-colors' },
        ...colors.map((c) => {
            const dot = h('button', {
                type: 'button',
                class: 'cg-color-dot' + (c === picked ? ' active' : ''),
                style: `background:${c}`,
                onclick: () => {
                    picked = c;
                    colorWrap.querySelectorAll('.cg-color-dot').forEach(x => x.classList.remove('active'));
                    dot.classList.add('active');
                }
            });
            return dot;
        })
    );

    const form = h('form', {
        class: 'cg-card',
        style: 'margin-bottom:18px',
        onsubmit: async (e) => {
            e.preventDefault();
            try {
                const r = await apiJson('/games/me', { method: 'PUT', body: { appName: p.appName, bio: bioIn.value.trim(), statusText: statusIn.value.trim(), avatarColor: picked } });
                st.profile = r.profile;
                toast('Profil gespeichert!', { type: 'success' });
                renderShell();
            } catch (ex) { toast(ex.message, { type: 'warn' }); }
        }
    },
        h('h3', {}, ic('badge'), `Profil: ${p.appName}`),
        h('div', { class: 'cg-grid-2' },
            h('div', { class: 'cg-field' }, h('label', { text: 'Gaming-Status' }), statusIn),
            h('div', { class: 'cg-field' }, h('label', { text: 'Bio' }), bioIn)
        ),
        h('div', { class: 'cg-field' }, h('label', { text: 'Avatar-Farbe' }), colorWrap),
        h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' },
            h('button', { type: 'submit', class: 'cg-btn pri' }, ic('save'), 'Profil speichern'),
            h('button', {
                type: 'button', class: 'cg-btn',
                onclick: async () => {
                    try {
                        const r = await syncLocalGameStats('', p.appName);
                        if (r?.profile) st.profile = r.profile;
                        toast('Alle lokalen Spielstände synchronisiert!', { type: 'success' });
                        renderMain();
                    } catch (ex) { toast(ex.message, { type: 'warn' }); }
                }
            }, ic('sync'), 'Spielstände jetzt synchronisieren')
        )
    );

    return h('div', { class: 'cg-scroll' },
        h('div', { class: 'cg-section-head' }, h('h2', {}, ic('person'), 'Mein Gaming-Profil & Spielstatus')),
        form,
        h('div', { class: 'cg-grid-2' },
            h('div', { class: 'cg-card' },
                h('h3', {}, ic('gps_fixed'), 'Arena Zero'),
                h('p', { style: 'font-size:13.5px;color:var(--text-secondary);line-height:1.7', text: `Level ${lvl.level} (${s.arena.xp} XP) · Kills: ${s.arena.kills} · Tode: ${s.arena.deaths} · Kopfschüsse: ${s.arena.heads} · Beste Welle: ${s.arena.bestWave} · BR-Siege: ${s.arena.brWins} (${s.arena.brGames} Runden) · Online-Siege: ${s.arena.onWins}` })
            ),
            h('div', { class: 'cg-card' },
                h('h3', {}, ic('sailing'), 'Leuchtfeuer'),
                h('p', { style: 'font-size:13.5px;color:var(--text-secondary);line-height:1.7', text: `Boot: ${s.fish.boat} (${s.fish.ownedBoats} Boote) · Gefangene Fische: ${s.fish.caught} · Arten: ${s.fish.species} · Geld: ${s.fish.money} (Gesamt: ${s.fish.earned}) · Perlen: ${s.fish.pearls} · Truhen: ${s.fish.chests}` })
            ),
            h('div', { class: 'cg-card' },
                h('h3', {}, ic('rocket_launch'), 'Mondfeger'),
                h('p', { style: 'font-size:13.5px;color:var(--text-secondary);line-height:1.7', text: `Spielstände: ${s.moon.slots} · Mondstaub: ${s.moon.kg} kg · Gesäuberte Sektoren: ${s.moon.sectors} · Raketenstarts: ${s.moon.launches} · Bauten: ${s.moon.buildings} · Verdient: ${s.moon.earned}` })
            ),
            h('div', { class: 'cg-card' },
                h('h3', {}, ic('explore'), 'Abendrot 1899'),
                h('p', { style: 'font-size:13.5px;color:var(--text-secondary);line-height:1.7', text: `Kapitel ${s.west?.chapter || 1}/6 · Missionen: ${s.west?.missions || 0} · Geld: $${s.west?.money || 0} · Ehre: ${(s.west?.honor || 0) >= 0 ? '+' : ''}${s.west?.honor || 0} · Jagd: ${s.west?.hunted || 0} (${s.west?.perfectPelts || 0}★) · Pferdebindung: ${s.west?.horseBond || 1}/4 · Staaten: ${s.west?.regions || 1}/5` })
            ),
            h('div', { class: 'cg-card' },
                h('h3', {}, ic('flight'), 'Wolkenbrecher'),
                h('p', { style: 'font-size:13.5px;color:var(--text-secondary);line-height:1.7', text: `Missionen: ${s.flight?.missions || 0}/8 · Abschüsse: ${s.flight?.kills || 0} · Landungen: ${s.flight?.landings || 0} · Bestleistung: ${s.flight?.bestScore || 0} Pkt · Flugzeit: ${Math.round((s.flight?.flightSec || 0) / 60)} Min.` })
            )
        )
    );
}

// ---------- TAB 6: OWNER-DASHBOARD (NUR FÜR OWNER) ----------
async function loadOwnerDashboard() {
    try {
        const [ov, allUsers] = await Promise.all([
            apiJson('/games/admin/overview'),
            apiJson('/admin/users?refresh=1').catch(() => null)
        ]);
        st.ownerData = ov;
        st.allCodenUsers = allUsers;
        st.storage = ov.storage;
        renderMain();
    } catch (e) {
        toast(e.message || 'Owner-Daten konnten nicht geladen werden.', { type: 'warn' });
    }
}

async function inspectPlayerModal(uid) {
    try {
        const d = await apiJson('/games/admin/player/' + encodeURIComponent(uid));
        const p = d.player;
        const backdrop = h('div', { class: 'cg-modal-backdrop', onclick: (e) => { if (e.target === backdrop) backdrop.remove(); } },
            h('div', { class: 'cg-modal' },
                h('div', { class: 'cg-modal-head' },
                    h('h3', { text: `Spielerdaten: ${p.appName}` }),
                    h('button', { type: 'button', class: 'cg-btn sm', onclick: () => backdrop.remove() }, ic('close'))
                ),
                h('div', { style: 'font-size:13px;color:var(--text-secondary);line-height:1.6;margin-bottom:12px' },
                    h('div', { text: `E-Mail: ${p.email || '–'}` }),
                    h('div', { text: `UID: ${p.uid}` }),
                    h('div', { text: `Status: ${p.online ? 'Online' : 'Offline'} · Zuletzt aktiv: ${fmtRel(p.lastSeen)} · Erstellt: ${fmtRel(p.createdAt)}` }),
                    h('div', { text: `Arena-Supabase-Sync: ${p.hasArenaSync ? 'Aktiv' : 'Lokal-Fallback'} · Freunde: ${(d.friends || []).length} · DMs: ${d.dmCount || 0}` })
                ),
                h('strong', { style: 'font-size:12.5px', text: 'Freunde:' }),
                h('div', { style: 'font-size:12.5px;color:var(--text-secondary);margin-bottom:10px', text: (d.friends || []).length ? d.friends.map(f => `${f.appName} (${f.status})`).join(', ') : 'Keine' }),
                h('strong', { style: 'font-size:12.5px', text: 'Komplette Spielstatistiken (JSON):' }),
                h('pre', { class: 'cg-code-box', text: JSON.stringify(p.stats, null, 2) }),
                h('div', { style: 'margin-top:12px;display:flex;justify-content:flex-end;gap:8px' },
                    h('button', {
                        type: 'button', class: 'cg-btn sm pri',
                        onclick: async () => {
                            try { await navigator.clipboard.writeText(JSON.stringify(d, null, 2)); toast('Spielerdaten kopiert!', { type: 'success' }); } catch (_) {}
                        }
                    }, ic('content_copy'), 'JSON kopieren')
                )
            )
        );
        document.body.appendChild(backdrop);
    } catch (e) {
        toast(e.message, { type: 'warn' });
    }
}

function renderOwnerView() {
    const od = st.ownerData;
    if (!od) {
        return renderLoader('Owner-Übersicht wird geladen …');
    }
    const q = (st.ownerQuery || '').toLowerCase();
    const filtered = (od.players || []).filter(p => !q || p.appName.toLowerCase().includes(q) || (p.email || '').toLowerCase().includes(q) || p.uid.toLowerCase().includes(q));
    const searchIn = h('input', {
        type: 'search',
        class: 'cg-input',
        style: 'max-width:320px',
        value: st.ownerQuery || '',
        placeholder: 'Spieler, E-Mail oder UID filtern …',
        oninput: (e) => { st.ownerQuery = e.target.value; renderMain(); }
    });

    const isSb = od.storage?.activeBackend === 'supabase';
    const sbProbeBtn = h('button', {
        type: 'button', class: 'cg-btn sm',
        onclick: async () => {
            setBtnLoading(sbProbeBtn, true, 'Prüfe …');
            try {
                const r = await apiJson('/games/admin/probe-supabase', { method: 'POST' });
                st.storage = r.storage;
                await loadOwnerDashboard();
                toast(r.storage.activeBackend === 'supabase' ? 'Supabase verbunden!' : 'Fallback auf Firebase aktiv.', { type: 'info' });
            } finally {
                setBtnLoading(sbProbeBtn, false);
            }
        }
    }, ic('refresh'), 'Supabase prüfen');

    const dbCard = h('div', { class: 'cg-card', style: 'margin-bottom:14px' },
        h('div', { style: 'display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px' },
            h('div', {},
                h('h3', { style: 'margin-bottom:4px' }, ic('database'), 'Datenbank-Status (Primär: Supabase · Ausweich: Firebase)'),
                h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;align-items:center;font-size:12.5px;color:var(--text-secondary)' },
                    h('span', { class: 'cg-pill ' + (isSb ? 'ok' : 'warn'), text: isSb ? 'Supabase aktiv' : 'Firebase-Ausweich aktiv' }),
                    h('span', { text: od.storage?.supabaseUrl || '' }),
                    od.storage?.lastSupabaseError ? h('span', { style: 'color:#f59e0b', text: `Hinweis: ${od.storage.lastSupabaseError}` }) : null
                )
            ),
            h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' },
                sbProbeBtn,
                od.supabaseSql ? h('button', {
                    type: 'button', class: 'cg-btn sm pri',
                    onclick: async () => {
                        try { await navigator.clipboard.writeText(od.supabaseSql); toast('Supabase-SQL kopiert! Im Supabase SQL-Editor ausführen.', { type: 'success' }); } catch (_) {}
                    }
                }, ic('content_copy'), 'Supabase SQL kopieren') : null
            )
        ),
        !isSb && od.supabaseSql ? h('details', { style: 'margin-top:10px' },
            h('summary', { style: 'cursor:pointer;font-size:12.5px;color:#3fd6b4', text: 'SQL-Setup für Supabase-Tabellen anzeigen (db/codengames-supabase.sql)' }),
            h('pre', { class: 'cg-code-box', text: od.supabaseSql })
        ) : null
    );

    const stdb = od.storage?.spacetimedb || st.spacetimedb || {};
    const stdbActive = !!stdb.configured && stdb.ready !== false;
    const stdbProbeBtn = h('button', {
        type: 'button', class: 'cg-btn sm',
        onclick: async () => {
            setBtnLoading(stdbProbeBtn, true, 'Prüfe …');
            try {
                const r = await apiJson('/games/admin/probe-spacetimedb', { method: 'POST' });
                st.storage = r.storage;
                st.spacetimedb = { configured: !!r.spacetimedb?.configured, url: r.spacetimedb?.url, module: r.spacetimedb?.module };
                await loadOwnerDashboard();
                toast(r.spacetimedb?.ready ? 'SpacetimeDB Live verbunden!' : (r.spacetimedb?.lastError || 'SpacetimeDB noch nicht konfiguriert.'), { type: r.spacetimedb?.ready ? 'success' : 'info' });
            } finally {
                setBtnLoading(stdbProbeBtn, false);
            }
        }
    }, ic('bolt'), 'SpacetimeDB prüfen');

    const stdbCard = h('div', { class: 'cg-card', style: 'margin-bottom:18px' },
        h('div', { style: 'display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px' },
            h('div', {},
                h('h3', { style: 'margin-bottom:4px' }, ic('bolt'), 'SpacetimeDB Live-Datenbank (Spiele & Live-Übertragung)'),
                h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;align-items:center;font-size:12.5px;color:var(--text-secondary)' },
                    h('span', {
                        class: 'cg-pill ' + (stdbActive ? 'stdb' : 'warn'),
                        text: stdb.configured ? (stdb.ready === false ? 'SpacetimeDB nicht erreichbar' : 'SpacetimeDB Live aktiv') : 'SpacetimeDB bereit (Modul-Env fehlt)'
                    }),
                    h('span', { text: `${stdb.url || 'https://maincloud.spacetimedb.com'}${stdb.module ? ' / ' + stdb.module : ''}` }),
                    stdb.lastError ? h('span', { style: 'color:#f59e0b', text: `Hinweis: ${stdb.lastError}` }) : null
                )
            ),
            h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' },
                stdbProbeBtn,
                od.spacetimedbModule ? h('button', {
                    type: 'button', class: 'cg-btn sm pri',
                    onclick: async () => {
                        try { await navigator.clipboard.writeText(od.spacetimedbModule); toast('SpacetimeDB-Modulcode kopiert! (db/spacetimedb/src/index.ts)', { type: 'success' }); } catch (_) {}
                    }
                }, ic('content_copy'), 'Modul-Code kopieren') : null
            )
        ),
        od.spacetimedbModule ? h('details', { style: 'margin-top:10px' },
            h('summary', { style: 'cursor:pointer;font-size:12.5px;color:#c084fc', text: 'SpacetimeDB Setup-Anleitung & Modul (db/spacetimedb/src/index.ts) anzeigen' }),
            h('p', { style: 'font-size:12.5px;color:var(--text-secondary);margin-top:8px;line-height:1.5', text: '1. spacetime login  2. spacetime publish --project-path db/spacetimedb codengames  3. In Vercel SPACETIMEDB_URL=https://maincloud.spacetimedb.com und SPACETIMEDB_MODULE=codengames setzen.' }),
            h('pre', { class: 'cg-code-box', text: od.spacetimedbModule })
        ) : null
    );

    const kpis = h('div', { class: 'cg-kpi-grid' },
        h('div', { class: 'cg-kpi' }, h('strong', { text: String(od.totals.players) }), h('span', { text: 'Registrierte Spieler' })),
        h('div', { class: 'cg-kpi' }, h('strong', { text: String(od.totals.online) }), h('span', { text: 'Gerade online' })),
        h('div', { class: 'cg-kpi' }, h('strong', { text: String(od.totals.friendships) }), h('span', { text: 'Freundschaften' })),
        h('div', { class: 'cg-kpi' }, h('strong', { text: String(od.totals.servers) }), h('span', { text: 'Gaming-Server' })),
        h('div', { class: 'cg-kpi' }, h('strong', { text: String(od.totals.recentMessages) }), h('span', { text: 'Letzte Nachrichten' }))
    );

    const playersTable = h('div', { class: 'cg-table-wrap', style: 'margin-bottom:22px' },
        h('table', { class: 'cg-table' },
            h('thead', {}, h('tr', {},
                h('th', { text: 'App-Name' }),
                h('th', { text: 'E-Mail' }),
                h('th', { text: 'Status' }),
                h('th', { text: 'Arena Zero' }),
                h('th', { text: 'Leuchtfeuer' }),
                h('th', { text: 'Mondfeger' }),
                h('th', { text: 'Abendrot 1899' }),
                h('th', { text: 'Freunde' }),
                h('th', { text: 'Aktion' })
            )),
            h('tbody', {},
                filtered.length
                    ? filtered.map((p) => h('tr', {},
                        h('td', {}, h('strong', { text: p.appName })),
                        h('td', { style: 'color:var(--text-secondary)', text: p.email || '–' }),
                        h('td', { text: p.currentGame ? `Spielt ${gameLabel(p.currentGame)}` : (p.online ? 'Online' : fmtRel(p.lastSeen)) }),
                        h('td', { text: `Lvl ${p.level} · ${p.stats.arena.kills} K · W${p.stats.arena.bestWave}` }),
                        h('td', { text: `${p.stats.fish.caught} Fische · ${p.stats.fish.earned} M` }),
                        h('td', { text: `${p.stats.moon.kg} kg · ${p.stats.moon.sectors} Sek.` }),
                        h('td', { text: `Kap. ${p.stats.west?.chapter || 1} · $${p.stats.west?.money || 0} · E${p.stats.west?.honor || 0}` }),
                        h('td', { text: String(p.friendsCount || 0) }),
                        h('td', {}, h('button', { type: 'button', class: 'cg-btn sm', onclick: () => inspectPlayerModal(p.uid) }, ic('visibility'), 'Details'))
                    ))
                    : h('tr', {}, h('td', { colspan: '9', style: 'text-align:center;color:var(--text-muted);padding:18px', text: 'Keine Spieler gefunden.' }))
            )
        )
    );

    const modCard = h('div', { class: 'cg-card' },
        h('h3', {}, ic('forum'), 'Letzte Community-Nachrichten (Moderation)'),
        h('div', { class: 'cg-list' },
            (od.recentMessages || []).length
                ? od.recentMessages.slice(0, 20).map((m) => h('div', { class: 'cg-row-card' },
                    h('div', { class: 'cg-row-copy', style: 'flex:1' },
                        h('strong', { text: `${m.senderName} · ${fmtRel(m.createdAt)}` }),
                        h('small', { text: m.body })
                    ),
                    h('button', {
                        type: 'button', class: 'cg-btn sm danger',
                        title: 'Nachricht löschen',
                        onclick: async () => {
                            await apiJson('/games/admin/messages/' + encodeURIComponent(m.id), { method: 'DELETE' });
                            toast('Nachricht gelöscht.', { type: 'info' });
                            await loadOwnerDashboard();
                        }
                    }, ic('delete'))
                ))
                : h('p', { style: 'font-size:13px;color:var(--text-muted)', text: 'Noch keine Community-Nachrichten.' })
        )
    );

    const codenUsers = st.allCodenUsers?.users || [];
    const filteredCodenUsers = codenUsers.filter(u => !q || (u.displayName || '').toLowerCase().includes(q) || (u.email || '').toLowerCase().includes(q) || (u.gameAppName || '').toLowerCase().includes(q) || (u.uid || '').toLowerCase().includes(q));
    const codenUsersTable = h('div', { class: 'cg-table-wrap', style: 'margin-bottom:22px' },
        h('table', { class: 'cg-table' },
            h('thead', {}, h('tr', {},
                h('th', { text: 'Coden-Nutzer' }),
                h('th', { text: 'E-Mail' }),
                h('th', { text: 'Bereiche' }),
                h('th', { text: 'Zuletzt aktiv' }),
                h('th', { text: 'Status' }),
                h('th', { text: 'Bannen' })
            )),
            h('tbody', {},
                filteredCodenUsers.length
                    ? filteredCodenUsers.map((u) => h('tr', { class: u.banned ? 'own-row-banned' : '' },
                        h('td', {},
                            h('strong', { text: u.displayName || 'Nutzer' }),
                            u.gameAppName && u.gameAppName !== u.displayName ? h('div', { style: 'font-size:11px;color:#3fd6b4', text: `Games: ${u.gameAppName}` }) : null
                        ),
                        h('td', { style: 'color:var(--text-secondary)', text: u.email || '–' }),
                        h('td', { style: 'font-size:12px;color:var(--text-secondary)', text: (u.sources || ['Coden AI']).join(' · ') }),
                        h('td', { text: fmtRel(u.lastSeen) }),
                        h('td', {},
                            u.isOwner
                                ? h('span', { class: 'cg-pill ok', text: 'Owner' })
                                : (u.banned
                                    ? h('span', { class: 'cg-pill danger', title: u.banReason || '', text: u.banReason ? `Gebannt: ${u.banReason}` : 'Gebannt' })
                                    : h('span', { class: 'cg-pill ok', text: 'Aktiv' }))
                        ),
                        h('td', {},
                            u.isOwner
                                ? h('span', { style: 'font-size:12px;color:var(--text-muted)', text: 'Geschützt' })
                                : h('button', {
                                    type: 'button',
                                    class: 'cg-btn sm ' + (u.banned ? 'pri' : 'danger'),
                                    onclick: () => handleBanAction(u, () => loadOwnerDashboard())
                                }, ic(u.banned ? 'lock_open' : 'block'), u.banned ? 'Entbannen' : 'Bannen')
                        )
                    ))
                    : h('tr', {}, h('td', { colspan: '6', style: 'text-align:center;color:var(--text-muted);padding:18px', text: 'Keine Coden-Nutzer gefunden.' }))
            )
        )
    );

    return h('div', { class: 'cg-scroll' },
        h('div', { class: 'cg-section-head' },
            h('h2', {}, ic('shield_person'), 'Owner-Dashboard · Alle Coden-Nutzer & Spielerdaten'),
            h('button', { type: 'button', class: 'cg-btn sm', onclick: () => loadOwnerDashboard() }, ic('refresh'), 'Neu laden')
        ),
        kpis,
        dbCard,
        stdbCard,
        h('div', { class: 'cg-section-head' },
            h('h2', {}, ic('manage_accounts'), `Alle Coden-Nutzer (${filteredCodenUsers.length})`),
            searchIn
        ),
        codenUsersTable,
        h('div', { class: 'cg-section-head' },
            h('h2', { text: `CodenGames Spielerliste (${filtered.length})` })
        ),
        playersTable,
        modCard
    );
}

// ---------- Router-View ----------
export const GamesView = {
    async mount(host) {
        st = resetState();
        st.host = host;
        st.mounted = true;

        // Coden AI Sidebar komplett ausblenden (und vorherigen Zustand merken)
        const sb = document.getElementById('main-sidebar');
        prevSidebarCollapsed = sb ? sb.classList.contains('collapsed') : false;
        if (sb) sb.classList.add('collapsed');
        document.getElementById('open-sidebar-btn')?.classList.add('hidden');
        document.title = 'CodenGames · Coden AI';

        // PostMessage-Listener für alle 3 Spiele (Zurück-Button, Live-Statistik-Sync, FPS, Ready & Transport-Modus)
        st.msgListener = (e) => {
            const d = e && e.data;
            if (!d || typeof d !== 'object') return;
            if (d.az === 'back' || d.lf === 'back' || d.mf === 'back' || d.ab === 'back') {
                closeStage();
                return;
            }
            if (d.codenGames === 'ready') {
                setTimeout(dismissStageLoader, 160);
                return;
            }
            if (d.codenGames === 'account_hint') {
                toast(`Du spielst automatisch mit deinem CodenGames-Konto (${d.appName || st?.profile?.appName || ''}).`, { type: 'info' });
                return;
            }
            if (d.codenGames === 'fps') {
                const el = document.getElementById('cg-stage-fps');
                if (el && Number.isFinite(d.fps)) {
                    el.textContent = `${d.fps} FPS${d.scale && d.scale < 0.99 ? ' · Auto-Scale' : ''}`;
                }
                return;
            }
            if (d.codenGames === 'net_mode') {
                const el = document.getElementById('cg-stage-net');
                if (el) {
                    const info = netBadgeInfo(d.mode, d.peers || 0);
                    el.className = 'cg-stage-pill' + (info.cls ? ' ' + info.cls : '');
                    el.replaceChildren(ic(info.icon), h('span', { text: info.text }));
                }
                return;
            }
            if (d.codenGames === 'ble_result') {
                toast(d.ok ? `Bluetooth verbunden: ${d.name}` : (d.error || 'Bluetooth nicht verbunden – WLAN-LAN P2P aktiv.'), { type: d.ok ? 'success' : 'info' });
                return;
            }
            if (d.codenGames === 'stats' && d.stats && st?.profile) {
                apiJson('/games/stats', { method: 'POST', body: { game: d.game || st.activeGame || '', stats: d.stats } })
                    .then((r) => { if (r?.profile && st) st.profile = r.profile; })
                    .catch(() => {});
            }
        };
        window.addEventListener('message', st.msgListener);

        host.replaceChildren(h('div', { class: 'cg-app' }, renderLoader('CodenGames wird geladen …')));

        const me = await apiJson('/games/me');
        if (!st?.mounted) return;
        st.profile = me.profile;
        st.azToken = me.azToken || '';
        st.isOwner = !!me.isOwner;
        st.storage = me.storage;
        st.spacetimedb = me.spacetimedb || me.storage?.spacetimedb || null;
        st.incomingRequests = me.incomingRequests || 0;
        st.unreadDms = me.unreadDms || 0;

        if (st.profile) {
            writeSingleAccountGameSession(st.profile.appName, st.azToken);
            // Eventuelle lokale Spielstände sofort im Hintergrund synchronisieren
            syncLocalGameStats('', st.profile.appName).then((r) => {
                if (r?.profile && st?.mounted) {
                    st.profile = r.profile;
                    if (st.tab === 'games') renderMain();
                }
            }).catch(() => {});
        }
        renderShell();
    },

    unmount() {
        if (st) {
            st.mounted = false;
            closeStage(true);
            closeRealtime();
            if (st.pollTimer) { clearInterval(st.pollTimer); st.pollTimer = null; }
            if (st.msgListener) { window.removeEventListener('message', st.msgListener); st.msgListener = null; }
            st = null;
        }
        document.title = 'Coden AI';
        // Coden AI Sidebar wieder sauber herstellen (auf Desktop)
        const sb = document.getElementById('main-sidebar');
        const openBtn = document.getElementById('open-sidebar-btn');
        if (sb && window.innerWidth > 768) {
            sb.classList.toggle('collapsed', prevSidebarCollapsed);
            openBtn?.classList.toggle('hidden', !prevSidebarCollapsed);
        } else if (openBtn) {
            openBtn.classList.remove('hidden');
        }
    }
};
