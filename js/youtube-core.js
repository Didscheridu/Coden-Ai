// js/youtube-core.js – Reine Hilfsfunktionen für YouTube-Embeds, postMessage-API & Mini-Player-Handoff.
// Bewusst ohne DOM-Abhängigkeiten, damit Node-Unit-Tests dieses Modul direkt laden können.
import { extractYouTubeId } from './widgets/registry.js';

export const YOUTUBE_EMBED_ORIGINS = [
    'https://www.youtube-nocookie.com',
    'https://www.youtube.com',
    'https://m.youtube.com'
];

export function isYouTubeOrigin(origin) {
    return YOUTUBE_EMBED_ORIGINS.includes(String(origin || '').trim());
}

export function buildYouTubeEmbedUrl(target, { startSec = 0, autoplay = false, origin = '' } = {}) {
    const vid = extractYouTubeId(target);
    if (!vid) return '';
    const params = new URLSearchParams();
    params.set('rel', '0');
    params.set('enablejsapi', '1');
    params.set('playsinline', '1');
    const sec = Math.max(0, Math.floor(Number(startSec) || 0));
    if (sec > 0) params.set('start', String(sec));
    if (autoplay) params.set('autoplay', '1');
    const cleanOrigin = String(origin || '').trim();
    if (/^https?:\/\/[^/\s]+$/i.test(cleanOrigin)) params.set('origin', cleanOrigin);
    return `https://www.youtube-nocookie.com/embed/${vid}?${params.toString()}`;
}

export function parseYouTubeMessage(raw) {
    let data = raw;
    if (typeof raw === 'string') {
        const s = raw.trim();
        if (!s.startsWith('{')) return null;
        try { data = JSON.parse(s); } catch (_) { return null; }
    }
    if (!data || typeof data !== 'object') return null;

    const event = typeof data.event === 'string' ? data.event : '';
    const id = data.id != null ? String(data.id) : '';
    const info = data.info && typeof data.info === 'object' ? data.info : null;

    let playerState = null;
    if (event === 'onStateChange' && typeof data.info === 'number') {
        playerState = data.info;
    } else if (info && typeof info.playerState === 'number') {
        playerState = info.playerState;
    }

    const currentTime = info && typeof info.currentTime === 'number' && Number.isFinite(info.currentTime)
        ? Math.max(0, info.currentTime)
        : null;
    const duration = info && typeof info.duration === 'number' && Number.isFinite(info.duration)
        ? Math.max(0, info.duration)
        : null;
    const muted = info && typeof info.muted === 'boolean' ? info.muted : null;
    const videoData = info && info.videoData && typeof info.videoData === 'object' ? info.videoData : null;

    return {
        event,
        id,
        playerState,
        currentTime,
        duration,
        muted,
        videoId: videoData && typeof videoData.video_id === 'string' ? extractYouTubeId(videoData.video_id) : '',
        videoTitle: videoData && typeof videoData.title === 'string' ? videoData.title : '',
        author: videoData && typeof videoData.author === 'string' ? videoData.author : ''
    };
}

export function shouldAutoHandoffVideo(entry) {
    if (!entry || !extractYouTubeId(entry.vid)) return false;
    // 1 = playing, 3 = buffering
    return entry.state === 1 || entry.state === 3;
}

export function formatYtTime(seconds) {
    const total = Math.max(0, Math.floor(Number(seconds) || 0));
    const hrs = Math.floor(total / 3600);
    const mins = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${mins}:${pad(secs)}`;
}
