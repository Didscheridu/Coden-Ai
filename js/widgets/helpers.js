// js/widgets/helpers.js – DOM-, Live-API- und Registrierungs-Helfer für alle Coden Chat-Widgets.
import { apiJson } from '../backend.js';
import { toast } from '../toast.js';

export const h = (tag, attrs = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k === 'value') el.value = v;
        else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else el.setAttribute(k, v === true ? '' : String(v));
    }
    for (const c of kids.flat()) if (c != null && c !== false) el.append(typeof c === 'string' ? document.createTextNode(c) : c);
    return el;
};

export const ic = (name) => h('span', { class: 'material-symbols-outlined', 'aria-hidden': 'true', text: name });

export const SVGNS = 'http://www.w3.org/2000/svg';
export const sv = (tag, attrs = {}) => {
    const e = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v != null) e.setAttribute(k, String(v));
    return e;
};

export function widgetShell(cls, { icon = 'widgets', title = '', meta = '', actions = [] } = {}) {
    const box = h('div', { class: `cw-card cw-pro ${cls}` });
    const head = h('div', { class: 'cw-pro-head' },
        h('div', { class: 'cw-pro-title' }, ic(icon), h('strong', { text: title })),
        h('div', { class: 'cw-pro-head-r' },
            meta ? h('span', { class: 'cw-pro-meta', text: meta }) : null,
            ...actions
        )
    );
    const body = h('div', { class: 'cw-pro-body' });
    box.append(head, body);
    return { box, head, body };
}

export function loadingRow(label = 'Lade Live-Daten …') {
    return h('div', { class: 'cw-pro-load' }, ic('progress_activity'), h('span', { text: label }));
}

export function errorRow(msg = 'Daten konnten nicht geladen werden.') {
    return h('div', { class: 'cw-pro-err' }, ic('error_outline'), h('span', { text: msg }));
}

const liveCache = new Map();
export async function liveApi(path, { ghAuth = false, ttlMs = 180_000 } = {}) {
    const key = (ghAuth ? 'gh:' : '') + path;
    const hit = liveCache.get(key);
    if (hit && Date.now() - hit.at < ttlMs) return hit.data;
    const headers = {};
    if (ghAuth) {
        try {
            const gh = JSON.parse(localStorage.getItem('coden_github') || 'null');
            if (gh?.token) headers['x-github-token'] = gh.token;
        } catch (_) {}
    }
    const data = await apiJson('/live' + path, { headers });
    liveCache.set(key, { at: Date.now(), data });
    if (liveCache.size > 160) liveCache.delete(liveCache.keys().next().value);
    return data;
}

export function openInSplitBrowser(url, query = '') {
    document.dispatchEvent(new CustomEvent('coden:openBrowser', { detail: { url, query } }));
}

export function openGithubPreview(repo, branch = '') {
    document.dispatchEvent(new CustomEvent('coden:openGithubPreview', { detail: { repo, branch } }));
}

export async function copyText(str, label = 'Kopiert') {
    try {
        await navigator.clipboard.writeText(String(str || ''));
        toast(label, { type: 'ok' });
    } catch (_) {
        toast('Kopieren fehlgeschlagen', { type: 'error' });
    }
}

export function relTime(iso) {
    const t = Date.parse(iso);
    if (!Number.isFinite(t)) return String(iso || '');
    const diff = Math.round((Date.now() - t) / 1000);
    if (diff < 60) return 'gerade eben';
    if (diff < 3600) return `vor ${Math.round(diff / 60)} Min.`;
    if (diff < 86400) return `vor ${Math.round(diff / 3600)} Std.`;
    if (diff < 86400 * 30) return `vor ${Math.round(diff / 86400)} Tg.`;
    return new Date(t).toLocaleDateString('de-DE');
}

export function registerWidgets(builders) {
    if (typeof window === 'undefined') return;
    window.CodenWidgets = Object.assign(window.CodenWidgets || {}, builders);
}
