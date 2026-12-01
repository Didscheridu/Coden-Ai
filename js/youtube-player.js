// js/youtube-player.js – Persistenter YouTube-Miniplayer & Hintergrundwiedergabe (nur Ton) über alle Chats & Ansichten hinweg.
import { h, icon } from './apps/dom.js';
import { extractYouTubeId } from './widgets/registry.js';
import {
    buildYouTubeEmbedUrl,
    parseYouTubeMessage,
    shouldAutoHandoffVideo,
    formatYtTime,
    isYouTubeOrigin
} from './youtube-core.js';

const UI_KEY = 'coden_youtube_mini_ui';
const ui = (() => {
    try { return JSON.parse(localStorage.getItem(UI_KEY) || '{}') || {}; }
    catch (_) { return {}; }
})();
const saveUi = () => {
    try { localStorage.setItem(UI_KEY, JSON.stringify(ui)); } catch (_) {}
};

let root = null;
let els = {};
let mounted = false;
let seq = 0;

// Registrierte In-Chat-YouTube-Widgets (per iframe.contentWindow & ID nachverfolgt)
const chatEntries = new Set();
let activeChatEntry = null;

const miniState = {
    mode: 'closed', // 'closed' | 'mini' | 'background'
    vid: '',
    title: '',
    channel: '',
    watchUrl: '',
    playing: false,
    muted: false,
    currentTime: 0,
    duration: 0,
    ready: false,
    playerId: 'yt-mini-1',
    pendingPlay: false
};

function currentOrigin() {
    try {
        return typeof location !== 'undefined' && /^https?:/i.test(location.origin) ? location.origin : '';
    } catch (_) {
        return '';
    }
}

function postYtCommand(frame, func, args = []) {
    try {
        if (!frame?.contentWindow) return;
        frame.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args }), '*');
    } catch (_) {}
}

function sendListening(frame, id) {
    try {
        if (!frame?.contentWindow) return;
        frame.contentWindow.postMessage(JSON.stringify({ event: 'listening', id, channel: 'widget' }), '*');
        frame.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'addEventListener', args: ['onStateChange'] }), '*');
    } catch (_) {}
}

function btn(icName, label, onClick, cls = '') {
    return h('button', {
        type: 'button',
        class: 'yt-m-btn ' + cls,
        title: label,
        'aria-label': label,
        onclick: (e) => {
            e.stopPropagation();
            onClick(e);
        }
    }, icon(icName));
}

function updateMediaSession() {
    try {
        if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
        if (miniState.mode === 'closed' || !miniState.vid) {
            navigator.mediaSession.playbackState = 'none';
            return;
        }
        if (typeof window.MediaMetadata === 'function') {
            navigator.mediaSession.metadata = new window.MediaMetadata({
                title: miniState.title || 'YouTube-Video',
                artist: miniState.channel || 'YouTube',
                artwork: [
                    { src: `https://i.ytimg.com/vi/${miniState.vid}/hqdefault.jpg`, sizes: '480x360', type: 'image/jpeg' }
                ]
            });
        }
        navigator.mediaSession.playbackState = miniState.playing ? 'playing' : 'paused';
    } catch (_) {}
}

function bindMediaSessionHandlers() {
    try {
        if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
        navigator.mediaSession.setActionHandler('play', () => {
            if (miniState.mode !== 'closed') playMini();
        });
        navigator.mediaSession.setActionHandler('pause', () => {
            if (miniState.mode !== 'closed') pauseMini();
        });
        navigator.mediaSession.setActionHandler('stop', () => {
            closeYouTubeMiniPlayer();
        });
    } catch (_) {}
}

function renderMiniUi() {
    if (!root) return;
    const isClosed = miniState.mode === 'closed' || !miniState.vid;
    root.hidden = isClosed;
    root.classList.toggle('is-bg', miniState.mode === 'background');
    root.classList.toggle('is-playing', !!miniState.playing);
    root.classList.toggle('is-muted', !!miniState.muted);

    if (isClosed) {
        updateMediaSession();
        return;
    }

    const titleText = miniState.title || 'YouTube-Video';
    const subText = miniState.channel || 'YouTube';
    if (els.title) els.title.textContent = titleText;
    if (els.sub) els.sub.textContent = subText;
    if (els.pillTitle) els.pillTitle.textContent = titleText;
    if (els.open) els.open.href = miniState.watchUrl || `https://www.youtube.com/watch?v=${miniState.vid}`;

    const timeStr = miniState.duration > 0
        ? `${formatYtTime(miniState.currentTime)} / ${formatYtTime(miniState.duration)}`
        : formatYtTime(miniState.currentTime);
    if (els.time) els.time.textContent = timeStr;
    if (els.pillTime) els.pillTime.textContent = timeStr;

    const playIc = miniState.playing ? 'pause' : 'play_arrow';
    const playLabel = miniState.playing ? 'Pausieren' : 'Abspielen';
    if (els.playIcon) els.playIcon.textContent = playIc;
    if (els.playBtn) {
        els.playBtn.title = playLabel;
        els.playBtn.setAttribute('aria-label', playLabel);
    }
    if (els.pillPlayIcon) els.pillPlayIcon.textContent = playIc;
    if (els.pillPlayBtn) {
        els.pillPlayBtn.title = playLabel;
        els.pillPlayBtn.setAttribute('aria-label', playLabel);
    }

    const muteIc = miniState.muted ? 'volume_off' : 'volume_up';
    const muteLabel = miniState.muted ? 'Ton einschalten' : 'Stummschalten';
    if (els.muteIcon) els.muteIcon.textContent = muteIc;
    if (els.muteBtn) {
        els.muteBtn.title = muteLabel;
        els.muteBtn.setAttribute('aria-label', muteLabel);
    }

    updateMediaSession();
}

function playMini() {
    miniState.pendingPlay = true;
    miniState.playing = true;
    pauseAllChatPlayers();
    postYtCommand(els.frame, 'playVideo');
    renderMiniUi();
}

function pauseMini() {
    miniState.pendingPlay = false;
    miniState.playing = false;
    postYtCommand(els.frame, 'pauseVideo');
    renderMiniUi();
}

function toggleMiniPlay() {
    if (miniState.playing) pauseMini();
    else playMini();
}

function toggleMiniMute() {
    if (miniState.muted) {
        miniState.muted = false;
        postYtCommand(els.frame, 'unMute');
    } else {
        miniState.muted = true;
        postYtCommand(els.frame, 'mute');
    }
    renderMiniUi();
}

export function setYouTubeMiniMode(mode) {
    if (mode !== 'mini' && mode !== 'background') return;
    if (!miniState.vid) return;
    miniState.mode = mode;
    renderMiniUi();
    placeSaved();
}

export function closeYouTubeMiniPlayer() {
    miniState.mode = 'closed';
    miniState.playing = false;
    miniState.pendingPlay = false;
    miniState.ready = false;
    miniState.vid = '';
    miniState.currentTime = 0;
    miniState.duration = 0;
    if (els.frame) {
        postYtCommand(els.frame, 'stopVideo');
        postYtCommand(els.frame, 'pauseVideo');
        els.frame.src = 'about:blank';
    }
    renderMiniUi();
}

function pauseAllChatPlayers(except = null) {
    for (const entry of chatEntries) {
        if (entry === except) continue;
        if (entry.state === 1 || entry.state === 3) {
            postYtCommand(entry.frame, 'pauseVideo');
            entry.state = 2;
        }
        if (activeChatEntry === entry && except === null) activeChatEntry = null;
    }
}

export function openYouTubeMiniPlayer({
    vid,
    title = '',
    channel = '',
    watchUrl = '',
    startSec = 0,
    autoplay = true,
    mode = 'mini'
} = {}) {
    mountYouTubePlayer();
    const cleanVid = extractYouTubeId(vid);
    if (!cleanVid) return false;

    pauseAllChatPlayers();

    const targetMode = mode === 'background' ? 'background' : 'mini';
    const sec = Math.max(0, Math.floor(Number(startSec) || 0));
    const sameVideo = miniState.vid === cleanVid && miniState.mode !== 'closed' && els.frame?.getAttribute('src')?.includes(cleanVid);

    miniState.title = title || miniState.title || 'YouTube-Video';
    miniState.channel = channel || miniState.channel || 'YouTube';
    miniState.watchUrl = watchUrl || `https://www.youtube.com/watch?v=${cleanVid}${sec ? `&t=${sec}s` : ''}`;
    miniState.mode = targetMode;

    if (sameVideo) {
        if (sec > 0 && Math.abs((miniState.currentTime || 0) - sec) > 2) {
            postYtCommand(els.frame, 'seekTo', [sec, true]);
            miniState.currentTime = sec;
        }
        if (autoplay) playMini();
        else renderMiniUi();
        placeSaved();
        return true;
    }

    miniState.vid = cleanVid;
    miniState.currentTime = sec;
    miniState.duration = 0;
    miniState.muted = false;
    miniState.ready = false;
    miniState.playing = !!autoplay;
    miniState.pendingPlay = !!autoplay;
    miniState.playerId = `yt-mini-${++seq}`;

    const embedUrl = buildYouTubeEmbedUrl(cleanVid, {
        startSec: sec,
        autoplay: !!autoplay,
        origin: currentOrigin()
    });
    if (els.frame && embedUrl) {
        els.frame.title = miniState.title;
        els.frame.src = embedUrl;
    }

    renderMiniUi();
    placeSaved();
    return true;
}

export function registerChatYouTube(box, frame, meta = {}) {
    if (!box || !frame) return null;
    mountYouTubePlayer();

    // Ältere/nicht mehr verbundene Einträge bereinigen
    for (const e of [...chatEntries]) {
        if (!e.box?.isConnected && e.box !== box) chatEntries.delete(e);
    }

    const entry = {
        id: `yt-chat-${++seq}`,
        box,
        frame,
        vid: extractYouTubeId(meta.vid || ''),
        title: meta.title || '',
        channel: meta.channel || '',
        watchUrl: meta.watchUrl || '',
        state: -1,
        currentTime: Math.max(0, Number(meta.startSec) || 0),
        duration: 0,
        ready: false
    };
    chatEntries.add(entry);

    const poke = () => sendListening(frame, entry.id);
    frame.addEventListener('load', () => {
        poke();
        setTimeout(poke, 350);
        setTimeout(poke, 1100);
    });
    box.addEventListener('pointerenter', () => {
        if (!entry.ready) poke();
    }, { passive: true });
    setTimeout(poke, 400);

    return {
        updateMeta(next = {}) {
            if (next.vid) entry.vid = extractYouTubeId(next.vid);
            if (typeof next.title === 'string') entry.title = next.title;
            if (typeof next.channel === 'string') entry.channel = next.channel;
            if (typeof next.watchUrl === 'string') entry.watchUrl = next.watchUrl;
        },
        getState() {
            return {
                vid: entry.vid,
                title: entry.title,
                channel: entry.channel,
                watchUrl: entry.watchUrl,
                currentTime: entry.currentTime,
                state: entry.state
            };
        },
        sendToMini(mode = 'mini') {
            const vid = entry.vid || extractYouTubeId(box.dataset.ytId || '');
            if (!vid) return false;
            const sec = Math.floor(entry.currentTime || 0);
            postYtCommand(entry.frame, 'pauseVideo');
            entry.state = 2;
            if (activeChatEntry === entry) activeChatEntry = null;
            return openYouTubeMiniPlayer({
                vid,
                title: entry.title,
                channel: entry.channel,
                watchUrl: entry.watchUrl,
                startSec: sec,
                autoplay: true,
                mode
            });
        }
    };
}

export function handoffYouTubeOnLeaveChat() {
    // Suche das aktiv laufende Chat-Video (falls vorhanden)
    let candidate = activeChatEntry;
    if (!candidate || !candidate.box?.isConnected || !shouldAutoHandoffVideo(candidate)) {
        candidate = null;
        for (const e of chatEntries) {
            if (e.box?.isConnected && shouldAutoHandoffVideo(e)) {
                candidate = e;
                break;
            }
        }
    }
    if (!candidate) return false;

    const vid = candidate.vid || extractYouTubeId(candidate.box?.dataset?.ytId || '');
    if (!vid) return false;

    const startSec = Math.floor(candidate.currentTime || 0);
    postYtCommand(candidate.frame, 'pauseVideo');
    candidate.state = 2;
    activeChatEntry = null;

    const keepBg = miniState.mode === 'background';
    return openYouTubeMiniPlayer({
        vid,
        title: candidate.title,
        channel: candidate.channel,
        watchUrl: candidate.watchUrl,
        startSec,
        autoplay: true,
        mode: keepBg ? 'background' : 'mini'
    });
}

function handleYouTubeMessage(ev) {
    if (!isYouTubeOrigin(ev.origin)) return;
    const msg = parseYouTubeMessage(ev.data);
    if (!msg) return;

    // 1. Nachricht vom persistenten Mini-Player?
    if (els.frame && (ev.source === els.frame.contentWindow || (msg.id && msg.id === miniState.playerId))) {
        miniState.ready = true;
        if (msg.videoTitle && !miniState.title) miniState.title = msg.videoTitle;
        if (msg.author && !miniState.channel) miniState.channel = msg.author;
        if (msg.currentTime !== null) miniState.currentTime = msg.currentTime;
        if (msg.duration !== null && msg.duration > 0) miniState.duration = msg.duration;
        if (msg.muted !== null) miniState.muted = msg.muted;
        if (msg.playerState !== null) {
            miniState.playing = msg.playerState === 1 || msg.playerState === 3;
            if (msg.playerState === 1 || msg.playerState === 2 || msg.playerState === 0) {
                miniState.pendingPlay = false;
            }
        }
        if (msg.event === 'onReady' && miniState.pendingPlay && miniState.mode !== 'closed') {
            postYtCommand(els.frame, 'playVideo');
        }
        renderMiniUi();
        return;
    }

    // 2. Nachricht von einem Chat-YouTube-Iframe?
    let entry = null;
    for (const e of chatEntries) {
        if (ev.source === e.frame?.contentWindow || (msg.id && msg.id === e.id)) {
            entry = e;
            break;
        }
    }
    if (!entry) return;

    entry.ready = true;
    if (msg.videoId && !entry.vid) entry.vid = msg.videoId;
    if (msg.videoTitle && !entry.title) entry.title = msg.videoTitle;
    if (msg.author && !entry.channel) entry.channel = msg.author;
    if (msg.currentTime !== null) entry.currentTime = msg.currentTime;
    if (msg.duration !== null && msg.duration > 0) entry.duration = msg.duration;

    if (msg.playerState !== null) {
        entry.state = msg.playerState;
        if (msg.playerState === 1) {
            activeChatEntry = entry;
            pauseAllChatPlayers(entry);
            // Laufenden Mini-Player pausieren, damit niemals doppelter Ton entsteht
            if (miniState.mode !== 'closed' && miniState.playing) {
                pauseMini();
            }
        } else if ((msg.playerState === 2 || msg.playerState === 0) && activeChatEntry === entry) {
            // Behalten, aber state ist 2/0 -> shouldAutoHandoffVideo wird false
        }
    }
}

// ---------- Verschieben (Desktop-Karte & Audio-Pill) ----------
function makeDraggable(handle, isPill = false) {
    let sx, sy, ox, oy, moved = false, ptrId = null;
    handle.addEventListener('pointerdown', (e) => {
        if (!isPill && (e.target.closest('button, a, input') || window.innerWidth < 640)) return;
        if (isPill && (e.target.closest('button, a') || window.innerWidth < 640)) return;
        if (e.button !== 0) return;
        const r = root.getBoundingClientRect();
        sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top; moved = false; ptrId = e.pointerId;
    });
    handle.addEventListener('pointermove', (e) => {
        if (ptrId !== e.pointerId) return;
        const dx = e.clientX - sx, dy = e.clientY - sy;
        if (!moved && Math.hypot(dx, dy) < 6) return;
        if (!moved) {
            moved = true;
            try { handle.setPointerCapture(ptrId); } catch (_) {}
            root.classList.add('dragging');
        }
        place(ox + dx, oy + dy);
    });
    const end = (e) => {
        if (ptrId !== e.pointerId) return;
        ptrId = null;
        root.classList.remove('dragging');
        if (moved) {
            const r = root.getBoundingClientRect();
            ui.pos = { x: r.left / window.innerWidth, y: r.top / window.innerHeight };
            saveUi();
        }
    };
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
}

function place(x, y) {
    if (!root || root.hidden) return;
    const r = root.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const nx = Math.max(8, Math.min(window.innerWidth - r.width - 8, x));
    const ny = Math.max(8, Math.min(window.innerHeight - r.height - 8, y));
    root.style.left = nx + 'px';
    root.style.top = ny + 'px';
    root.style.right = 'auto';
    root.style.bottom = 'auto';
}

function placeSaved() {
    if (!root || root.hidden) return;
    if (!ui.pos || window.innerWidth < 640) {
        root.style.left = '';
        root.style.top = '';
        root.style.right = '';
        root.style.bottom = '';
        // Falls Spotify-Miniplayer sichtbar ist und keine eigene Position gespeichert wurde: leicht nach links versetzen
        const sp = document.getElementById('sp-mini');
        if (window.innerWidth >= 640 && sp && !sp.hidden && miniState.mode === 'mini') {
            root.style.right = '356px';
        }
        return;
    }
    requestAnimationFrame(() => place(ui.pos.x * window.innerWidth, ui.pos.y * window.innerHeight));
}

function buildDom() {
    els.title = h('div', { class: 'yt-mini-title', text: 'YouTube-Video' });
    els.sub = h('div', { class: 'yt-mini-sub', text: 'YouTube' });

    const bgBtn = btn('headphones', 'Hintergrundwiedergabe (Video ausblenden, Ton läuft weiter)', () => setYouTubeMiniMode('background'));
    els.open = h('a', {
        class: 'yt-m-btn',
        href: 'https://www.youtube.com',
        target: '_blank',
        rel: 'noopener noreferrer',
        title: 'Auf YouTube öffnen',
        'aria-label': 'Auf YouTube öffnen'
    }, icon('open_in_new'));
    const closeBtn = btn('close', 'Mini-Player schließen', () => closeYouTubeMiniPlayer(), 'yt-m-close');

    const head = h('div', { class: 'yt-mini-head' },
        h('span', { class: 'yt-mini-badge', 'aria-hidden': 'true' }, icon('smart_display')),
        h('div', { class: 'yt-mini-meta' }, els.title, els.sub),
        h('div', { class: 'yt-mini-head-acts' }, bgBtn, els.open, closeBtn)
    );

    els.frame = h('iframe', {
        class: 'yt-mini-frame',
        src: 'about:blank',
        title: 'YouTube Mini-Player',
        allow: 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share',
        allowfullscreen: true,
        referrerpolicy: 'strict-origin-when-cross-origin'
    });
    els.frame.addEventListener('load', () => {
        if (!miniState.vid || miniState.mode === 'closed') return;
        const poke = () => sendListening(els.frame, miniState.playerId);
        poke();
        setTimeout(poke, 350);
        setTimeout(poke, 1100);
    });

    const stage = h('div', { class: 'yt-mini-stage' }, els.frame);

    els.playIcon = icon('pause');
    els.playBtn = h('button', {
        type: 'button',
        class: 'yt-m-btn yt-m-play',
        title: 'Pausieren',
        'aria-label': 'Pausieren',
        onclick: (e) => { e.stopPropagation(); toggleMiniPlay(); }
    }, els.playIcon);

    els.muteIcon = icon('volume_up');
    els.muteBtn = h('button', {
        type: 'button',
        class: 'yt-m-btn',
        title: 'Stummschalten',
        'aria-label': 'Stummschalten',
        onclick: (e) => { e.stopPropagation(); toggleMiniMute(); }
    }, els.muteIcon);

    els.time = h('span', { class: 'yt-mini-time', text: '0:00' });

    const bgTextBtn = h('button', {
        type: 'button',
        class: 'yt-mini-mode-btn',
        title: 'Video vom Bildschirm ausblenden, Ton läuft weiter',
        onclick: (e) => { e.stopPropagation(); setYouTubeMiniMode('background'); }
    }, icon('headphones'), h('span', { text: 'Nur Ton' }));

    const foot = h('div', { class: 'yt-mini-foot' },
        h('div', { class: 'yt-mini-ctrl-l' }, els.playBtn, els.muteBtn, els.time),
        bgTextBtn
    );

    const card = h('div', { class: 'yt-mini-card' }, head, stage, foot);

    // Ultrakompakte Hintergrund-Audio-Pill (Video ist komplett unsichtbar vom Bildschirm weg)
    els.eq = h('div', { class: 'yt-eq', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'));
    els.pillTitle = h('span', { class: 'yt-bg-title', text: 'YouTube' });
    els.pillTime = h('span', { class: 'yt-bg-time', text: '0:00' });

    els.pillPlayIcon = icon('pause');
    els.pillPlayBtn = h('button', {
        type: 'button',
        class: 'yt-m-btn yt-bg-btn',
        title: 'Pausieren',
        'aria-label': 'Pausieren',
        onclick: (e) => { e.stopPropagation(); toggleMiniPlay(); }
    }, els.pillPlayIcon);

    const showVideoBtn = btn('picture_in_picture_alt', 'Video wieder einblenden (Mini-Player)', () => setYouTubeMiniMode('mini'), 'yt-bg-btn');
    const pillCloseBtn = btn('close', 'Hintergrundwiedergabe schließen', () => closeYouTubeMiniPlayer(), 'yt-bg-btn yt-m-close');

    const pill = h('div', { class: 'yt-bg-pill' },
        h('span', { class: 'yt-bg-ic', 'aria-hidden': 'true' }, icon('headphones'), els.eq),
        h('div', { class: 'yt-bg-copy' }, els.pillTitle, els.pillTime),
        h('div', { class: 'yt-bg-acts' }, els.pillPlayBtn, showVideoBtn, pillCloseBtn)
    );

    root = h('div', {
        id: 'yt-mini',
        class: 'yt-mini',
        role: 'region',
        'aria-label': 'YouTube Mini-Player'
    }, card, pill);
    root.hidden = true;
    document.body.appendChild(root);

    makeDraggable(head, false);
    makeDraggable(pill, true);
}

export function mountYouTubePlayer() {
    if (mounted) return;
    mounted = true;
    buildDom();
    bindMediaSessionHandlers();

    window.addEventListener('message', handleYouTubeMessage);
    // Wenn Fokus direkt in ein Chat-Iframe wandert, Handshake sicherstellen
    window.addEventListener('blur', () => {
        const active = document.activeElement;
        for (const e of chatEntries) {
            if (e.frame === active && !e.ready) sendListening(e.frame, e.id);
        }
    });
    document.addEventListener('coden:viewChanged', (e) => {
        const prev = e?.detail?.prevView;
        const next = e?.detail?.view;
        if (prev === 'chat' && next && next !== 'chat') {
            handoffYouTubeOnLeaveChat();
        }
    });
    document.addEventListener('coden:beforeChatReset', () => {
        handoffYouTubeOnLeaveChat();
    });
    window.addEventListener('resize', () => placeSaved());

    window.CodenYouTubePlayer = {
        registerChatYouTube,
        openMiniPlayer: openYouTubeMiniPlayer,
        closeMiniPlayer: closeYouTubeMiniPlayer,
        setMode: setYouTubeMiniMode,
        handoffOnLeaveChat: handoffYouTubeOnLeaveChat
    };
}
