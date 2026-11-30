// js/browser-ui.js – Echter Multi-Tab Visual-Browser für Coden AI (Split-Panel & Vollbild #/browser):
// - Mehrere Tabs (+, wechseln, schließen, pro Tab eigener Verlauf Zurück/Vor/Neu laden)
// - Visuelle Proxy-Ansicht (echte Webseiten im isolierten iframe ohne X-Frame-Options-Blockade)
// - Eingebaute Coden Live-Websuche (Web, Bilder, News, Sofort-Antwort) auf der Startseite & Omnibox
// - Lesezeichenleiste (persistent), Leseansicht, Struktur-Übersicht, Links & Formulare mit Freigabe
// - GitHub-Repo-Erkennung mit 1-Klick Live-Vorschau direkt im Browser-Tab

import { apiJson } from './backend.js';
import { Storage } from './storage.js';
import { toast } from './toast.js';
import { requestInlinePermission } from './inline-permission.js';
import { domainFromUrl } from './browser-core.js';

const DOMAIN_KEY = 'coden_browser_allowed_domains';
const BOOKMARKS_KEY = 'coden_browser_bookmarks';
const HISTORY_KEY = 'coden_browser_recent_history';

const DEFAULT_BOOKMARKS = [
    { title: 'Wikipedia', url: 'https://de.wikipedia.org/wiki/Wikipedia:Hauptseite' },
    { title: 'GitHub', url: 'https://github.com/trending' },
    { title: 'Tagesschau', url: 'https://www.tagesschau.de/' },
    { title: 'MDN Web Docs', url: 'https://developer.mozilla.org/de/' },
    { title: 'Hacker News', url: 'https://news.ycombinator.com/' }
];

const QUICK_SITES = [
    { title: 'Wikipedia', url: 'https://de.wikipedia.org/wiki/Wikipedia:Hauptseite', icon: 'menu_book', sub: 'Enzyklopädie' },
    { title: 'GitHub Trending', url: 'https://github.com/trending', icon: 'code', sub: 'Open Source' },
    { title: 'Tagesschau', url: 'https://www.tagesschau.de/', icon: 'newspaper', sub: 'Nachrichten' },
    { title: 'MDN Docs', url: 'https://developer.mozilla.org/de/', icon: 'description', sub: 'Web-Doku' },
    { title: 'Hacker News', url: 'https://news.ycombinator.com/', icon: 'forum', sub: 'Tech-News' },
    { title: 'OpenStreetMap', url: 'https://www.openstreetmap.org/', icon: 'map', sub: 'Weltkarte' }
];

const h = (tag, attrs = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k === 'value') el.value = v;
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else el.setAttribute(k, v === true ? '' : String(v));
    }
    for (const c of kids.flat()) if (c != null && c !== false) el.append(typeof c === 'string' ? document.createTextNode(c) : c);
    return el;
};
const ic = (name) => h('span', { class: 'material-symbols-outlined', 'aria-hidden': 'true', text: name });

function safeHttp(url) {
    return /^https?:\/\//i.test(String(url || '').trim()) ? String(url).trim() : '';
}

function faviconUrl(urlOrDomain) {
    const d = String(urlOrDomain || '').includes('://') ? domainFromUrl(urlOrDomain) : String(urlOrDomain || '');
    return d ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(d)}&sz=32` : '';
}

export function getAllowedBrowserDomains() {
    const out = new Set();
    try {
        const local = JSON.parse(localStorage.getItem(DOMAIN_KEY) || '[]');
        if (Array.isArray(local)) local.forEach(d => d && out.add(String(d).toLowerCase()));
    } catch (_) {}
    const fromSettings = Storage.getSettings().browserAllowedDomains;
    if (Array.isArray(fromSettings)) fromSettings.forEach(d => d && out.add(String(d).toLowerCase()));
    return [...out];
}

export function isDomainAlwaysAllowed(urlOrDomain) {
    const dom = String(urlOrDomain || '').includes('://') ? domainFromUrl(urlOrDomain) : String(urlOrDomain || '').toLowerCase();
    if (!dom) return false;
    return getAllowedBrowserDomains().includes(dom);
}

export function setDomainAlwaysAllowed(urlOrDomain, allow = true) {
    const dom = String(urlOrDomain || '').includes('://') ? domainFromUrl(urlOrDomain) : String(urlOrDomain || '').toLowerCase();
    if (!dom) return [];
    const set = new Set(getAllowedBrowserDomains());
    if (allow) set.add(dom); else set.delete(dom);
    const list = [...set].slice(0, 60);
    try { localStorage.setItem(DOMAIN_KEY, JSON.stringify(list)); } catch (_) {}
    const s = Storage.getSettings();
    s.browserAllowedDomains = list;
    Storage.saveSettings(s);
    return list;
}

function loadBookmarks() {
    try {
        const raw = JSON.parse(localStorage.getItem(BOOKMARKS_KEY) || 'null');
        if (Array.isArray(raw) && raw.length) return raw;
    } catch (_) {}
    return DEFAULT_BOOKMARKS.slice();
}
function saveBookmarks(list) {
    try { localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(list.slice(0, 30))); } catch (_) {}
}

function loadRecentHistory() {
    try {
        const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
        return Array.isArray(raw) ? raw : [];
    } catch (_) { return []; }
}
function recordRecentHistory(title, url) {
    if (!safeHttp(url)) return;
    const list = loadRecentHistory().filter(x => x.url !== url);
    list.unshift({ title: String(title || domainFromUrl(url) || url).slice(0, 120), url, at: Date.now() });
    try { localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, 24))); } catch (_) {}
}

const BM_VISIBLE_KEY = 'coden_browser_bm_visible';
function loadBookmarksVisible() {
    try { return localStorage.getItem(BM_VISIBLE_KEY) !== '0'; } catch (_) { return true; }
}
function saveBookmarksVisible(v) {
    try { localStorage.setItem(BM_VISIBLE_KEY, v ? '1' : '0'); } catch (_) {}
}

let tabSeq = 1;
function makeTab(init = {}) {
    return {
        id: 't' + (tabSeq++),
        title: init.title || 'Neuer Tab',
        url: init.url || '',
        domain: init.domain || '',
        mode: init.mode || 'start', // 'start' | 'page' | 'search' | 'github_preview' | 'history'
        page: init.page || null,
        visualHtml: init.visualHtml || '',
        searchQuery: init.searchQuery || '',
        searchData: init.searchData || null,
        searchFilter: 'all', // 'all' | 'images' | 'news'
        githubRepo: init.githubRepo || '',
        githubBranch: init.githubBranch || '',
        githubBundle: null,
        previewViewport: 'desktop', // 'desktop' | 'tablet' | 'mobile'
        subTab: 'visual', // 'visual' | 'direct' | 'reader' | 'overview' | 'interact' | 'log'
        readerSize: 15,
        zoom: 1,
        history: [],
        histIdx: -1,
        loading: false,
        error: ''
    };
}

const state = {
    host: null,
    isFullscreen: false,
    tabs: [makeTab()],
    activeTabId: 't1',
    bookmarks: loadBookmarks(),
    showBookmarksBar: loadBookmarksVisible(),
    log: [],
    activeIframe: null,
    menuOpen: false,
    siteInfoOpen: false,
    findOpen: false,
    findQuery: '',
    findCount: 0,
    findIdx: 0,
    hoverUrl: '',
    loadAc: null,
    msgBound: false
};

function activeTab() {
    let t = state.tabs.find(x => x.id === state.activeTabId);
    if (!t) {
        if (!state.tabs.length) state.tabs.push(makeTab());
        t = state.tabs[0];
        state.activeTabId = t.id;
    }
    return t;
}

function normalizePage(res) {
    const p = res && typeof res === 'object' ? (res.page && typeof res.page === 'object' ? res.page : res) : null;
    if (!p || !p.url) return null;
    return {
        ...p,
        excerpt: p.excerpt || p.textExcerpt || '',
        links: (Array.isArray(p.links) ? p.links : []).map(l => ({ ...l, url: l.url || l.href || '' })).filter(l => l.url),
        forms: (Array.isArray(p.forms) ? p.forms : []).map(f => ({ ...f, inputs: f.inputs || f.fields || [] })),
        products: Array.isArray(p.products) ? p.products : []
    };
}

function logAction(kind, text, ok = true) {
    state.log.unshift({ at: Date.now(), kind, text: String(text || '').slice(0, 140), ok });
    if (state.log.length > 40) state.log.length = 40;
}

export function browserLog() { return state.log.slice(); }
export function currentBrowserPage() { return activeTab().page; }

function pushTabHistory(tab, entry) {
    if (!entry) return;
    const cur = tab.history[tab.histIdx];
    if (cur && cur.mode === entry.mode && cur.url === entry.url && cur.searchQuery === entry.searchQuery && cur.githubRepo === entry.githubRepo) {
        tab.history[tab.histIdx] = entry;
        return;
    }
    tab.history = tab.history.slice(0, tab.histIdx + 1);
    tab.history.push(entry);
    if (tab.history.length > 30) tab.history.shift();
    tab.histIdx = tab.history.length - 1;
}

function applyHistoryEntry(tab, entry) {
    if (!entry) return;
    tab.mode = entry.mode;
    tab.url = entry.url || '';
    tab.domain = entry.domain || (entry.url ? domainFromUrl(entry.url) : '');
    tab.title = entry.title || 'Neuer Tab';
    tab.page = entry.page || null;
    tab.visualHtml = entry.visualHtml || '';
    tab.searchQuery = entry.searchQuery || '';
    tab.searchData = entry.searchData || null;
    tab.githubRepo = entry.githubRepo || '';
    tab.githubBranch = entry.githubBranch || '';
    tab.githubBundle = entry.githubBundle || null;
    tab.error = '';
    tab.loading = false;
}

function updateHoverPillDom(url) {
    state.hoverUrl = String(url || '');
    const pill = state.host?.querySelector('.br-status-pill');
    if (!pill) return;
    if (state.hoverUrl) {
        pill.textContent = state.hoverUrl;
        pill.classList.add('show');
    } else {
        pill.textContent = '';
        pill.classList.remove('show');
    }
}

function updateFindCountDom() {
    const el = state.host?.querySelector('.br-find-count');
    if (el) el.textContent = state.findQuery ? `${state.findIdx}/${state.findCount}` : '';
}

function postToActiveFrame(msg) {
    try {
        state.activeIframe?.contentWindow?.postMessage(msg, '*');
    } catch (_) {}
}

function goBack(tab = activeTab()) {
    if (tab.histIdx > 0 && !tab.loading) {
        tab.histIdx--;
        applyHistoryEntry(tab, tab.history[tab.histIdx]);
        render();
    }
}

function goForward(tab = activeTab()) {
    if (tab.histIdx < tab.history.length - 1 && !tab.loading) {
        tab.histIdx++;
        applyHistoryEntry(tab, tab.history[tab.histIdx]);
        render();
    }
}

function setTabZoom(tab, nextZoom) {
    tab.zoom = Math.round(Math.max(0.5, Math.min(2, nextZoom)) * 100) / 100;
    postToActiveFrame({ type: 'coden-browser-zoom', zoom: tab.zoom });
    render();
}

function openFindBar() {
    state.menuOpen = false;
    state.siteInfoOpen = false;
    state.findOpen = true;
    render();
    setTimeout(() => {
        const inp = state.host?.querySelector('.br-find-input');
        if (inp) { inp.focus(); inp.select(); }
    }, 20);
}

function closeFindBar() {
    if (!state.findOpen) return;
    state.findOpen = false;
    state.findQuery = '';
    state.findCount = 0;
    state.findIdx = 0;
    postToActiveFrame({ type: 'coden-browser-find', query: '' });
    render();
}

function focusOmnibox() {
    const inp = state.host?.querySelector('.br-url-input');
    if (inp) { inp.focus(); inp.select(); }
}

function bindProxyBridge() {
    if (state.msgBound || typeof window === 'undefined') return;
    state.msgBound = true;
    window.addEventListener('message', (ev) => {
        if (!ev?.data || typeof ev.data !== 'object') return;
        if (state.activeIframe && ev.source && ev.source !== state.activeIframe.contentWindow) return;
        if (ev.data.type === 'coden-browser-nav' && safeHttp(ev.data.url)) {
            updateHoverPillDom('');
            openInBrowser({ url: ev.data.url, newTab: !!ev.data.newTab }).catch(() => {});
        } else if (ev.data.type === 'coden-browser-hover') {
            updateHoverPillDom(ev.data.url || '');
        } else if (ev.data.type === 'coden-browser-find-res') {
            state.findCount = Number(ev.data.count) || 0;
            state.findIdx = Number(ev.data.index) || 0;
            updateFindCountDom();
        } else if (ev.data.type === 'coden-browser-key') {
            if (ev.data.action === 'back') goBack();
            else if (ev.data.action === 'forward') goForward();
            else if (ev.data.action === 'find') openFindBar();
            else if (ev.data.action === 'omnibox') focusOmnibox();
            else if (ev.data.action === 'escape') closeFindBar();
        } else if (ev.data.type === 'coden-browser-notice' && ev.data.text) {
            toast(String(ev.data.text).slice(0, 160), { type: 'info' });
        }
    });
    document.addEventListener('click', (ev) => {
        if (!state.menuOpen && !state.siteInfoOpen) return;
        const tgt = ev.target;
        if (tgt && tgt.closest && (tgt.closest('.br-menu-wrap') || tgt.closest('.br-siteinfo-wrap'))) return;
        state.menuOpen = false;
        state.siteInfoOpen = false;
        render();
    });
    document.addEventListener('keydown', (ev) => {
        if (!state.host || !state.host.isConnected) return;
        const inBrowser = state.isFullscreen || (ev.target && ev.target.closest && ev.target.closest('.br-root'));
        if (!inBrowser) return;
        const mod = ev.ctrlKey || ev.metaKey;
        if (ev.altKey && ev.key === 'ArrowLeft') { ev.preventDefault(); goBack(); }
        else if (ev.altKey && ev.key === 'ArrowRight') { ev.preventDefault(); goForward(); }
        else if (mod && (ev.key === 'l' || ev.key === 'L')) { ev.preventDefault(); focusOmnibox(); }
        else if (mod && (ev.key === 'f' || ev.key === 'F')) { ev.preventDefault(); openFindBar(); }
        else if (ev.key === 'Escape' && (state.findOpen || state.menuOpen || state.siteInfoOpen)) {
            state.menuOpen = false;
            state.siteInfoOpen = false;
            closeFindBar();
        }
    });
}

function isUrlLike(raw) {
    const s = String(raw || '').trim();
    return /^https?:\/\//i.test(s) || (/^[^\s]+\.[a-z]{2,}(?:\/.*)?$/i.test(s) && !/\s/.test(s));
}

function addNewTab(init = {}) {
    const t = makeTab(init);
    state.tabs.push(t);
    state.activeTabId = t.id;
    render();
    return t;
}

function closeTab(id) {
    const idx = state.tabs.findIndex(t => t.id === id);
    if (idx < 0) return;
    state.tabs.splice(idx, 1);
    if (!state.tabs.length) {
        const fresh = makeTab();
        state.tabs.push(fresh);
        state.activeTabId = fresh.id;
    } else if (state.activeTabId === id) {
        state.activeTabId = state.tabs[Math.max(0, idx - 1)].id;
    }
    render();
}

export async function searchInBrowser(query, { newTab = false } = {}) {
    const q = String(query || '').trim();
    if (q.length < 2) return null;
    const tab = newTab ? addNewTab({ title: `Suche: ${q}` }) : activeTab();
    tab.mode = 'search';
    tab.searchQuery = q;
    tab.searchFilter = 'all';
    tab.title = `Suche: ${q}`;
    tab.url = '';
    tab.domain = '';
    tab.loading = true;
    tab.error = '';
    render();
    try {
        const data = await apiJson('/research/search', {
            method: 'POST',
            body: JSON.stringify({ q, read: false, n: 10, rich: true })
        });
        tab.searchData = data;
        pushTabHistory(tab, { mode: 'search', title: tab.title, searchQuery: q, searchData: data });
        logAction('search', `Gesucht: „${q}“ (${(data.results || []).length} Treffer)`);
        return data;
    } catch (err) {
        tab.error = err?.message || 'Websuche fehlgeschlagen.';
        logAction('search', `Fehler: ${tab.error}`, false);
        throw err;
    } finally {
        tab.loading = false;
        render();
    }
}

export async function openInBrowser({ url = '', site = '', query = '', newTab = false } = {}) {
    if (!url && !site && query) {
        return searchInBrowser(query, { newTab });
    }
    try { state.loadAc?.abort(); } catch (_) {}
    state.loadAc = new AbortController();
    const tab = newTab ? addNewTab({ title: domainFromUrl(url) || site || 'Lade …' }) : activeTab();
    tab.mode = 'page';
    tab.loading = true;
    tab.error = '';
    tab.visualHtml = '';
    state.hoverUrl = '';
    state.findOpen = false;
    state.findQuery = '';
    if (url) { tab.url = url; tab.domain = domainFromUrl(url); }
    render();
    try {
        const res = await apiJson('/browser/open', {
            method: 'POST',
            signal: state.loadAc.signal,
            body: JSON.stringify({ url, site, query, visual: true, includeVisual: true })
        });
        const page = normalizePage(res);
        if (!page) throw new Error('Die Seite hat keine lesbaren Inhalte geliefert.');
        tab.page = page;
        tab.url = page.url;
        tab.domain = page.domain || domainFromUrl(page.url);
        tab.title = page.title || tab.domain || page.url;
        tab.visualHtml = page.visualHtml || '';
        tab.githubRepo = page.githubRepo?.full || '';
        tab.subTab = tab.visualHtml ? 'visual' : (page.embeddable ? 'direct' : 'overview');
        pushTabHistory(tab, {
            mode: 'page',
            title: tab.title,
            url: tab.url,
            domain: tab.domain,
            page,
            visualHtml: tab.visualHtml,
            githubRepo: tab.githubRepo
        });
        recordRecentHistory(tab.title, tab.url);
        logAction('read', `Geöffnet: ${tab.title}`);
        return page;
    } catch (err) {
        if (err?.name === 'AbortError') {
            tab.error = '';
            return null;
        }
        tab.error = err?.message || 'Seite konnte nicht geladen werden.';
        logAction('read', `Fehler: ${tab.error}`, false);
        throw err;
    } finally {
        tab.loading = false;
        render();
    }
}

async function ensureVisualHtml(tab) {
    if (tab.visualHtml || !tab.page?.url) return;
    tab.loading = true;
    tab.error = '';
    render();
    try {
        const res = await apiJson('/browser/proxy', {
            method: 'POST',
            body: JSON.stringify({ url: tab.page.url })
        });
        tab.visualHtml = res?.html || '';
        if (!tab.visualHtml) tab.error = 'Visuelle Ansicht für diese Seite nicht verfügbar.';
    } catch (e) {
        tab.error = e?.message || 'Visuelle Ansicht fehlgeschlagen.';
    } finally {
        tab.loading = false;
        render();
    }
}

function buildRepoPreviewHtml(bundle) {
    const files = bundle?.files || {};
    const htmlKey = Object.keys(files).find(k => /(^|\/)index\.html?$/i.test(k))
        || Object.keys(files).find(k => /\.html?$/i.test(k));
    if (htmlKey) {
        let html = String(files[htmlKey] || '');
        const dir = htmlKey.includes('/') ? htmlKey.slice(0, htmlKey.lastIndexOf('/') + 1) : '';
        const resolvePath = (p) => {
            const clean = String(p || '').replace(/^\.\//, '').replace(/^\//, '');
            if (files[clean]) return clean;
            if (dir && files[dir + clean]) return dir + clean;
            return null;
        };
        const repoFull = String(bundle?.fullName || (typeof bundle?.repo === 'string' ? bundle.repo : bundle?.repo?.full_name) || '').trim();
        const branch = String(bundle?.branch || 'main').trim();
        // Inline lokale Stylesheets (unabhängig von Attribut-Reihenfolge)
        html = html.replace(/<link\b([^>]*)>/gi, (m, attrs) => {
            if (!/\brel\s*=\s*["']?stylesheet["']?/i.test(attrs)) return m;
            const hm = attrs.match(/\bhref\s*=\s*["']([^"']+)["']/i);
            if (!hm || /^https?:\/\//i.test(hm[1])) return m;
            const k = resolvePath(hm[1]);
            return k ? `<style>/* ${k} */\n${files[k]}</style>` : m;
        });
        // Inline lokale Skripte
        html = html.replace(/<script\b([^>]*)src=["']([^"']+)["']([^>]*)><\/script>/gi, (m, a, src, b) => {
            if (/^https?:\/\//i.test(src)) return m;
            const k = resolvePath(src);
            if (!k) return m;
            const isModule = /type=["']module["']/i.test(a + b);
            return `<script${isModule ? ' type="module"' : ''}>/* ${k} */\n${String(files[k]).replace(/<\/script>/gi, '<\\/script>')}</script>`;
        });
        if (repoFull && !/<base\b/i.test(html)) {
            const baseHref = `https://raw.githubusercontent.com/${repoFull}/${encodeURIComponent(branch)}/${dir}`;
            html = /<head\b[^>]*>/i.test(html)
                ? html.replace(/<head\b[^>]*>/i, (m) => `${m}<base href="${baseHref}">`)
                : `<base href="${baseHref}">` + html;
        }
        return html;
    }
    // Fallback: Kein index.html – ansprechende Datei- & README-Vorschau generieren
    const names = Object.keys(files);
    const readmeKey = names.find(k => /^readme/i.test(k));
    const esc = (s) => String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    return `<!doctype html><html lang="de"><head><meta charset="utf-8"><style>
      body{font-family:system-ui,-apple-system,sans-serif;background:#141418;color:#ececf1;margin:0;padding:24px;line-height:1.55}
      h1{font-size:20px;margin:0 0 8px} .sub{color:#9a9aa6;font-size:13px;margin-bottom:16px}
      pre{background:#1c1c22;border:1px solid rgba(255,255,255,.08);border-radius:10px;padding:14px;overflow:auto;font-size:12.5px}
      ul{padding-left:18px;columns:2;font-size:13px;color:#c7c7d2}
    </style></head><body>
      <h1>${esc(bundle?.repo?.full_name || 'GitHub Repository')}</h1>
      <div class="sub">${esc(bundle?.repo?.description || 'Keine statische index.html gefunden – Projektübersicht.')}</div>
      ${readmeKey ? `<pre>${esc(String(files[readmeKey]).slice(0, 12000))}</pre>` : ''}
      <h3>Enthaltene Dateien (${names.length})</h3>
      <ul>${names.slice(0, 40).map(n => `<li>${esc(n)}</li>`).join('')}</ul>
    </body></html>`;
}

export async function openGithubPreviewInBrowser(repo, branch = '', { newTab = false } = {}) {
    const clean = String(repo || '').trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/, '').replace(/\/+$/, '');
    const parts = clean.split('/').filter(Boolean);
    if (parts.length < 2) { toast('Bitte gültiges GitHub-Repo angeben (z. B. owner/repo).', { type: 'error' }); return null; }
    const full = `${parts[0]}/${parts[1]}`;
    const tab = newTab ? addNewTab({ title: `Live: ${full}` }) : activeTab();
    tab.mode = 'github_preview';
    tab.githubRepo = full;
    tab.githubBranch = branch || '';
    tab.title = `Live: ${full}`;
    tab.url = `https://github.com/${full}`;
    tab.domain = 'github.com';
    tab.loading = true;
    tab.error = '';
    render();
    try {
        let ghHeaders = {};
        try {
            const gh = JSON.parse(localStorage.getItem('coden_github') || 'null');
            if (gh?.token) ghHeaders = { 'x-github-token': gh.token };
        } catch (_) {}
        const qs = new URLSearchParams({ kind: 'bundle', repo: full, ...(branch ? { branch } : {}) });
        const bundle = await apiJson(`/live/github?${qs.toString()}`, { headers: ghHeaders });
        tab.githubBundle = bundle;
        tab.githubBranch = bundle.branch || branch || 'main';
        pushTabHistory(tab, {
            mode: 'github_preview',
            title: tab.title,
            url: tab.url,
            domain: 'github.com',
            githubRepo: full,
            githubBranch: tab.githubBranch,
            githubBundle: bundle
        });
        logAction('github', `GitHub Live-Vorschau: ${full}`);
        return bundle;
    } catch (err) {
        tab.error = err?.message || 'GitHub Live-Vorschau konnte nicht geladen werden.';
        logAction('github', `Fehler: ${tab.error}`, false);
        throw err;
    } finally {
        tab.loading = false;
        render();
    }
}

export async function performBrowserAction({ url, action = 'click', target = '', value = '', formData = {}, hostEl = null, askIfNeeded = true } = {}) {
    const tab = activeTab();
    const targetUrl = url || tab.page?.url || '';
    const domain = domainFromUrl(targetUrl);

    if (askIfNeeded && !isDomainAlwaysAllowed(domain)) {
        const perm = await requestInlinePermission({
            hostEl,
            kind: 'browser',
            icon: 'public',
            domain,
            title: `Aktion auf „${domain || 'Webseite'}“ ausführen?`,
            subtitle: action === 'click' ? 'Link im Coden Browser öffnen' : 'Such- oder Formularaktion absenden',
            toolName: `browser_${action}`,
            args: {
                url: targetUrl,
                ...(target ? { Ziel: target } : {}),
                ...(value ? { Eingabe: value } : {}),
                ...(formData && Object.keys(formData).length ? formData : {})
            },
            confirmLabel: 'Einmal erlauben',
            cancelLabel: 'Ablehnen'
        });
        if (!perm) {
            logAction(action, `Abgelehnt: ${action}${target ? ' → ' + target : ''}`, false);
            render();
            return { denied: true };
        }
        if (perm === 'always-domain') setDomainAlwaysAllowed(domain, true);
    }

    tab.loading = true;
    tab.error = '';
    render();
    try {
        const res = await apiJson('/browser/action', {
            method: 'POST',
            body: JSON.stringify({ url: targetUrl, action, target, value, formData, visual: true, includeVisual: true })
        });
        const page = normalizePage(res);
        if (page) {
            tab.mode = 'page';
            tab.page = page;
            tab.url = page.url;
            tab.domain = page.domain || domainFromUrl(page.url);
            tab.title = page.title || tab.domain || page.url;
            tab.visualHtml = page.visualHtml || '';
            tab.githubRepo = page.githubRepo?.full || '';
            tab.subTab = tab.visualHtml ? 'visual' : (page.embeddable ? 'direct' : 'overview');
            pushTabHistory(tab, { mode: 'page', title: tab.title, url: tab.url, domain: tab.domain, page, visualHtml: tab.visualHtml, githubRepo: tab.githubRepo });
            recordRecentHistory(tab.title, tab.url);
        }
        const what = action === 'click' ? 'Geklickt' : action === 'search' ? 'Gesucht' : 'Abgeschickt';
        logAction(action, `${what}: ${value || target || ''} → ${page?.title || page?.domain || 'fertig'}`);
        return { ...res, page };
    } catch (err) {
        tab.error = err?.message || 'Browser-Aktion fehlgeschlagen.';
        logAction(action, `Fehler: ${tab.error}`, false);
        throw err;
    } finally {
        tab.loading = false;
        render();
    }
}

// ---------- Rendering ----------

function renderStartPage(tab) {
    const qInput = h('input', {
        type: 'search',
        class: 'br-start-input',
        placeholder: 'Im Web suchen oder Adresse eingeben (z. B. github.com/owner/repo, Wetter Berlin) …',
        value: ''
    });
    const form = h('form', {
        class: 'br-ntp-search',
        onsubmit: (e) => {
            e.preventDefault();
            const raw = qInput.value.trim();
            if (!raw) return;
            if (isUrlLike(raw)) openInBrowser({ url: /^https?:\/\//i.test(raw) ? raw : 'https://' + raw }).catch(() => {});
            else searchInBrowser(raw).catch(() => {});
        }
    },
    ic('search'),
    qInput
    );

    const recent = loadRecentHistory().slice(0, 6);
    const wrap = h('div', { class: 'br-startpage br-ntp' },
        h('div', { class: 'br-ntp-hero' },
            h('h2', { class: 'br-ntp-logo', text: 'Coden' }),
            form
        ),
        h('div', { class: 'br-ntp-shortcuts' },
            ...QUICK_SITES.map(s =>
                h('button', {
                    type: 'button',
                    class: 'br-ntp-tile',
                    title: s.url,
                    onclick: () => openInBrowser({ url: s.url }).catch(() => {})
                },
                h('span', { class: 'br-ntp-icon' },
                    h('img', { src: faviconUrl(s.url), alt: '', referrerpolicy: 'no-referrer' })
                ),
                h('span', { class: 'br-ntp-label', text: s.title })
                )
            )
        ),
        recent.length ? h('div', { class: 'br-start-section' },
            h('h4', { class: 'br-sec-h', text: 'Zuletzt besucht' }),
            h('div', { class: 'br-recent-list' },
                ...recent.map(r =>
                    h('button', {
                        type: 'button',
                        class: 'br-recent-row',
                        onclick: () => openInBrowser({ url: r.url }).catch(() => {})
                    },
                    h('img', { class: 'br-fav', src: faviconUrl(r.url), alt: '', referrerpolicy: 'no-referrer' }),
                    h('span', { class: 'br-recent-title', text: r.title }),
                    h('small', { text: domainFromUrl(r.url) })
                    )
                )
            )
        ) : null
    );
    return wrap;
}

function renderHistoryPane() {
    const recent = loadRecentHistory();
    const wrap = h('div', { class: 'br-pane br-history-pane' },
        h('div', { class: 'br-history-head' },
            h('h3', { text: 'Verlauf' }),
            recent.length ? h('button', {
                type: 'button',
                class: 'cd-btn sm',
                onclick: () => {
                    try { localStorage.removeItem(HISTORY_KEY); } catch (_) {}
                    toast('Browserverlauf gelöscht.', { type: 'info' });
                    render();
                }
            }, ic('delete_sweep'), ' Verlauf löschen') : null
        )
    );
    if (!recent.length) {
        wrap.append(h('p', { class: 'cd-text', text: 'Noch keine besuchten Webseiten im Verlauf.' }));
        return wrap;
    }
    const list = h('div', { class: 'br-recent-list' });
    for (const r of recent) {
        const timeStr = r.at ? new Date(r.at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : '';
        list.append(h('button', {
            type: 'button',
            class: 'br-recent-row',
            onclick: () => openInBrowser({ url: r.url }).catch(() => {})
        },
        h('img', { class: 'br-fav', src: faviconUrl(r.url), alt: '', referrerpolicy: 'no-referrer' }),
        h('span', { class: 'br-recent-title', text: r.title }),
        h('small', { text: [domainFromUrl(r.url), timeStr].filter(Boolean).join(' · ') })
        ));
    }
    wrap.append(list);
    return wrap;
}

function renderSearchResultsPane(tab) {
    const data = tab.searchData || {};
    const results = Array.isArray(data.results) ? data.results : [];
    const images = Array.isArray(data.images) ? data.images : [];
    const news = Array.isArray(data.news) ? data.news : [];
    const instant = data.instantAnswer || null;
    const summary = data.summary || '';

    const filterBar = h('div', { class: 'br-sr-tabs' },
        ...[['all', `Alle (${results.length})`], ['images', `Bilder (${images.length})`], ['news', `News (${news.length})`]].map(([id, lbl]) =>
            h('button', {
                type: 'button',
                class: tab.searchFilter === id ? 'active' : '',
                onclick: () => { tab.searchFilter = id; render(); }
            }, lbl)
        ),
        h('span', { class: 'br-sr-meta', text: `${data.via ? 'Quelle: ' + data.via : ''}${data.timingMs ? ' · ' + data.timingMs + ' ms' : ''}` })
    );

    const wrap = h('div', { class: 'br-pane br-search-pane' }, filterBar);

    if (tab.searchFilter === 'images') {
        if (!images.length) {
            wrap.append(h('p', { class: 'cd-text', text: 'Keine Bilder zu dieser Suche gefunden.' }));
            return wrap;
        }
        const grid = h('div', { class: 'br-img-grid' });
        for (const im of images) {
            const card = h('button', {
                type: 'button',
                class: 'br-img-card',
                title: im.title || '',
                onclick: () => openInBrowser({ url: im.sourceUrl || im.url }).catch(() => {})
            },
            h('img', { src: im.thumb || im.url, alt: im.title || '', loading: 'lazy', referrerpolicy: 'no-referrer' }),
            h('span', { text: (im.title || im.domain || '').slice(0, 60) })
            );
            grid.append(card);
        }
        wrap.append(grid);
        return wrap;
    }

    if (tab.searchFilter === 'news') {
        if (!news.length) {
            wrap.append(h('p', { class: 'cd-text', text: 'Keine aktuellen Nachrichten gefunden.' }));
            return wrap;
        }
        const list = h('div', { class: 'br-sr-list' });
        for (const n of news) {
            list.append(
                h('div', { class: 'br-sr-card' },
                    h('div', { class: 'br-sr-top' },
                        h('span', { class: 'br-sr-domain', text: [n.source || n.domain, n.date].filter(Boolean).join(' · ') }),
                        h('button', { type: 'button', class: 'br-sr-newtab', title: 'In neuem Tab öffnen', onclick: () => openInBrowser({ url: n.url, newTab: true }).catch(() => {}) }, ic('tab'))
                    ),
                    h('button', { type: 'button', class: 'br-sr-title', text: n.title, onclick: () => openInBrowser({ url: n.url }).catch(() => {}) }),
                    n.snippet ? h('p', { class: 'br-sr-snip', text: n.snippet }) : null
                )
            );
        }
        wrap.append(list);
        return wrap;
    }

    // Tab: Alle
    if (instant?.text || summary) {
        const kb = h('div', { class: 'br-knowledge-box' },
            h('div', { class: 'br-kb-head' },
                ic('manage_search'),
                h('strong', { text: instant?.title || `Antwort zu „${tab.searchQuery}“` }),
                instant?.source ? h('small', { text: instant.source }) : null
            ),
            h('div', { class: 'br-kb-body' },
                instant?.image ? h('img', { class: 'br-kb-img', src: instant.image, alt: '', referrerpolicy: 'no-referrer' }) : null,
                h('p', { text: (instant?.text || summary).slice(0, 650) })
            ),
            instant?.url ? h('button', {
                type: 'button',
                class: 'cd-btn sm',
                onclick: () => openInBrowser({ url: instant.url }).catch(() => {})
            }, ic('open_in_browser'), ' Vollständig lesen') : null
        );
        wrap.append(kb);
    }

    if (images.length) {
        const strip = h('div', { class: 'br-img-strip' },
            ...images.slice(0, 6).map(im =>
                h('button', {
                    type: 'button',
                    class: 'br-img-thumb',
                    title: im.title || '',
                    onclick: () => openInBrowser({ url: im.sourceUrl || im.url }).catch(() => {})
                }, h('img', { src: im.thumb || im.url, alt: im.title || '', loading: 'lazy', referrerpolicy: 'no-referrer' }))
            )
        );
        wrap.append(strip);
    }

    const list = h('div', { class: 'br-sr-list' });
    const webItems = results.filter(r => !r.summary);
    if (!webItems.length) {
        wrap.append(h('p', { class: 'cd-text', text: 'Keine Web-Ergebnisse gefunden. Versuche andere Suchbegriffe.' }));
    } else {
        for (const r of webItems) {
            const dom = r.domain || domainFromUrl(r.url);
            list.append(
                h('div', { class: 'br-sr-card' },
                    h('div', { class: 'br-sr-top' },
                        h('img', { class: 'br-fav', src: faviconUrl(r.url), alt: '', referrerpolicy: 'no-referrer' }),
                        h('span', { class: 'br-sr-domain', text: [dom, r.date].filter(Boolean).join(' · ') }),
                        h('button', {
                            type: 'button',
                            class: 'br-sr-newtab',
                            title: 'In neuem Tab öffnen',
                            onclick: () => openInBrowser({ url: r.url, newTab: true }).catch(() => {})
                        }, ic('add_box'))
                    ),
                    h('button', {
                        type: 'button',
                        class: 'br-sr-title',
                        text: r.title || dom || r.url,
                        onclick: () => openInBrowser({ url: r.url }).catch(() => {})
                    }),
                    r.snippet ? h('p', { class: 'br-sr-snip', text: r.snippet }) : null
                )
            );
        }
        wrap.append(list);
    }

    if (news.length) {
        wrap.append(h('h4', { class: 'br-sec-h', text: 'Aktuelle News' }));
        const nList = h('div', { class: 'br-news-strip' });
        for (const n of news.slice(0, 4)) {
            nList.append(
                h('button', {
                    type: 'button',
                    class: 'br-news-mini',
                    onclick: () => openInBrowser({ url: n.url }).catch(() => {})
                },
                h('strong', { text: n.title }),
                h('small', { text: [n.source || n.domain, n.date].filter(Boolean).join(' · ') })
                )
            );
        }
        wrap.append(nList);
    }
    return wrap;
}

function renderGithubPreviewPane(tab) {
    const bundle = tab.githubBundle;
    if (!bundle) return h('div', { class: 'br-loading' }, ic('progress_activity'), h('span', { text: 'Lade GitHub Live-Vorschau …' }));

    const html = buildRepoPreviewHtml(bundle);
    const frame = h('iframe', {
        class: `br-gh-frame vp-${tab.previewViewport}`,
        title: `Live-Vorschau: ${tab.githubRepo}`,
        sandbox: 'allow-scripts allow-forms allow-modals',
        referrerpolicy: 'no-referrer'
    });
    frame.srcdoc = html;

    const bar = h('div', { class: 'br-gh-bar' },
        h('div', { class: 'br-gh-info' },
            ic('code'),
            h('strong', { text: tab.githubRepo }),
            h('small', { text: `${tab.githubBranch} · ${Object.keys(bundle.files || {}).length} Dateien` })
        ),
        h('div', { class: 'br-gh-vp' },
            ...[['desktop', 'computer', 'Desktop'], ['tablet', 'tablet', 'Tablet'], ['mobile', 'smartphone', 'Mobil']].map(([id, iconName, ttl]) =>
                h('button', {
                    type: 'button',
                    class: 'br-nav-btn' + (tab.previewViewport === id ? ' active' : ''),
                    title: ttl,
                    onclick: () => { tab.previewViewport = id; render(); }
                }, ic(iconName))
            )
        ),
        h('div', { class: 'br-gh-actions' },
            h('button', {
                type: 'button',
                class: 'cd-btn sm',
                onclick: () => openInBrowser({ url: `https://github.com/${tab.githubRepo}` }).catch(() => {})
            }, ic('public'), ' Repo-Seite'),
            h('button', {
                type: 'button',
                class: 'cd-primary sm',
                onclick: () => document.dispatchEvent(new CustomEvent('coden:compose', {
                    detail: { text: `Analysiere das GitHub-Repo ${tab.githubRepo} mit <github_repo repo="${tab.githubRepo}"/> und <github_tree repo="${tab.githubRepo}"/> und erkläre mir die Architektur.`, send: true }
                }))
            }, ic('chat'), ' Im Chat analysieren')
        )
    );

    return h('div', { class: 'br-gh-stage' }, bar, h('div', { class: 'br-gh-frame-wrap' }, frame));
}

function renderVisualPane(tab) {
    const page = tab.page;
    const wrap = h('div', { class: 'br-pane br-visual-wrap' });
    if (tab.visualHtml) {
        const frame = h('iframe', {
            class: 'br-visual-frame',
            title: page.title || page.domain || 'Webseite',
            sandbox: 'allow-scripts allow-forms',
            referrerpolicy: 'no-referrer'
        });
        const origin = (typeof window !== 'undefined' && window.location?.origin) ? window.location.origin : '';
        frame.srcdoc = origin
            ? String(tab.visualHtml).replace(/(["'(,\s])\/api\/browser\/asset\?/g, `$1${origin}/api/browser/asset?`)
            : tab.visualHtml;
        if (tab.zoom && tab.zoom !== 1) {
            frame.addEventListener('load', () => {
                try { frame.contentWindow?.postMessage({ type: 'coden-browser-zoom', zoom: tab.zoom }, '*'); } catch (_) {}
            }, { once: true });
        }
        state.activeIframe = frame;
        wrap.append(frame);
    } else {
        state.activeIframe = null;
        wrap.append(h('div', { class: 'br-live-blocked' },
            ic('public'),
            h('p', { text: 'Die visuelle Proxy-Ansicht wurde noch nicht geladen.' }),
            h('div', { class: 'br-live-actions' },
                h('button', { type: 'button', class: 'cd-primary sm', onclick: () => ensureVisualHtml(tab) }, ic('visibility'), ' Visuell laden'),
                h('button', { type: 'button', class: 'cd-btn sm', onclick: () => { tab.subTab = 'reader'; render(); } }, ic('article'), ' Leseansicht')
            )
        ));
    }
    return wrap;
}

function renderDirectPane(tab) {
    const page = tab.page;
    const wrap = h('div', { class: 'br-pane br-live' });
    if (page.embeddable) {
        wrap.append(
            h('iframe', {
                class: 'br-live-frame',
                src: page.url,
                title: page.title || page.domain || 'Webseite',
                sandbox: 'allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox',
                referrerpolicy: 'no-referrer',
                loading: 'lazy'
            })
        );
    } else {
        wrap.append(h('div', { class: 'br-live-blocked' },
            ic('shield'),
            h('p', { text: `${page.domain || 'Diese Seite'} blockiert direkte Einbettung. Nutze stattdessen die Visuell-Ansicht über den Coden-Proxy!` }),
            h('div', { class: 'br-live-actions' },
                h('button', { type: 'button', class: 'cd-primary sm', onclick: () => { tab.subTab = 'visual'; if (!tab.visualHtml) ensureVisualHtml(tab); else render(); } }, ic('visibility'), ' Visuell-Ansicht'),
                h('a', { class: 'cd-btn sm', href: page.url, target: '_blank', rel: 'noopener noreferrer' }, ic('open_in_new'), ' Extern öffnen')
            )
        ));
    }
    return wrap;
}

function renderReaderPane(tab) {
    const page = tab.page;
    const wrap = h('div', { class: 'br-pane br-reader' });
    const controls = h('div', { class: 'br-reader-bar' },
        h('small', { text: `${page.domain || ''}${page.title ? ' · Leseansicht' : ''}` }),
        h('div', { class: 'br-reader-sz' },
            h('button', { type: 'button', class: 'cd-btn sm', onclick: () => { tab.readerSize = Math.max(12, tab.readerSize - 1); render(); } }, 'A-'),
            h('button', { type: 'button', class: 'cd-btn sm', onclick: () => { tab.readerSize = Math.min(22, tab.readerSize + 1); render(); } }, 'A+')
        )
    );
    const article = h('article', { class: 'br-reader-art' });
    article.style.fontSize = tab.readerSize + 'px';
    article.append(h('h2', { text: page.title || page.domain }));
    if (page.description) article.append(h('p', { class: 'br-reader-lead', text: page.description }));
    if (page.ogImage && safeHttp(page.ogImage)) {
        article.append(h('img', { class: 'br-reader-img', src: page.ogImage, alt: '', referrerpolicy: 'no-referrer' }));
    }
    const paras = String(page.excerpt || '').split(/\n{2,}|(?<=[.!?])\s+(?=[A-ZÄÖÜ])/).filter(Boolean);
    if (paras.length) {
        const chunked = [];
        let buf = '';
        for (const p of paras) {
            buf += (buf ? ' ' : '') + p;
            if (buf.length > 260) { chunked.push(buf); buf = ''; }
        }
        if (buf) chunked.push(buf);
        chunked.forEach(c => article.append(h('p', { text: c })));
    } else {
        article.append(h('p', { text: '(Kein Lesetext erkannt)' }));
    }
    wrap.append(controls, article);
    return wrap;
}

function renderOverviewPane(page) {
    const wrap = h('div', { class: 'br-pane' });
    wrap.append(
        h('div', { class: 'br-meta-card' },
            h('div', { class: 'br-meta-title' },
                h('strong', { text: page.title || page.domain || 'Webseite' }),
                h('small', { text: page.url })
            ),
            page.description ? h('p', { class: 'br-meta-desc', text: page.description }) : null
        ),
        page.fallbackNote ? h('p', { class: 'br-note', text: page.fallbackNote }) : null
    );

    if (Array.isArray(page.products) && page.products.length) {
        wrap.append(h('h4', { class: 'br-sec-h', text: `Gefundene Produkte / Treffer (${page.products.length})` }));
        const list = h('div', { class: 'br-products' });
        for (const p of page.products.slice(0, 12)) {
            list.append(
                h('div', { class: 'br-prod-card' },
                    h('div', { class: 'br-prod-info' },
                        h('strong', { text: p.title }),
                        h('div', { class: 'br-prod-meta' },
                            p.price ? h('span', { class: 'br-price', text: p.price }) : null,
                            p.rating ? h('span', { class: 'br-rating', text: p.rating }) : null
                        )
                    ),
                    h('div', { class: 'br-prod-actions' },
                        p.url ? h('button', {
                            type: 'button',
                            class: 'cd-btn sm',
                            onclick: () => openInBrowser({ url: p.url }).catch(e => toast(e.message, { type: 'error' }))
                        }, ic('open_in_browser'), ' Öffnen') : null,
                        h('button', {
                            type: 'button',
                            class: 'cd-btn sm',
                            onclick: () => document.dispatchEvent(new CustomEvent('coden:compose', {
                                detail: { text: `Bitte fasse dieses Ergebnis zusammen und bewerte es: ${p.title}${p.price ? ' (' + p.price + ')' : ''}${p.url ? ' – ' + p.url : ''}`, send: false }
                            }))
                        }, ic('chat'), ' Fragen')
                    )
                )
            );
        }
        wrap.append(list);
    }

    if (page.excerpt) {
        wrap.append(
            h('h4', { class: 'br-sec-h', text: 'Seiteninhalt' }),
            h('div', { class: 'br-excerpt', text: page.excerpt.slice(0, 2600) })
        );
    }
    return wrap;
}

function renderInteractPane(page) {
    const wrap = h('div', { class: 'br-pane' });
    if (Array.isArray(page.forms) && page.forms.length) {
        wrap.append(h('h4', { class: 'br-sec-h', text: 'Suchfelder & Formulare (mit Bestätigung)' }));
        page.forms.forEach((f) => {
            const firstField = (f.inputs || [])[0];
            const valIn = h('input', {
                class: 'cd-input',
                placeholder: firstField?.placeholder || firstField?.name || 'Eingabe …'
            });
            const formEl = h('form', {
                class: 'br-form-card',
                onsubmit: async (e) => {
                    e.preventDefault();
                    const v = valIn.value.trim();
                    if (!v) return;
                    const formData = {};
                    if (firstField?.name) formData[firstField.name] = v;
                    try {
                        await performBrowserAction({ url: page.url, action: 'submit', target: f.id, value: v, formData });
                    } catch (err) { toast(err.message, { type: 'error' }); }
                }
            },
            h('div', { class: 'br-form-head' }, h('code', { text: f.id }), h('small', { text: `${f.method} · ${f.action}` })),
            h('div', { class: 'br-form-row' }, valIn, h('button', { type: 'submit', class: 'cd-primary sm' }, 'Ausführen')));
            wrap.append(formEl);
        });
    }

    if (Array.isArray(page.links) && page.links.length) {
        wrap.append(h('h4', { class: 'br-sec-h', text: `Links auf dieser Seite (${page.links.length})` }));
        const links = h('div', { class: 'br-links-list' });
        page.links.forEach((l) => {
            links.append(
                h('button', {
                    type: 'button',
                    class: 'br-link-row',
                    onclick: async () => {
                        try { await performBrowserAction({ url: page.url, action: 'click', target: l.url }); }
                        catch (err) { toast(err.message, { type: 'error' }); }
                    }
                }, h('code', { text: l.id }), h('span', { class: 'br-link-txt', text: l.text }), ic('arrow_forward'))
            );
        });
        wrap.append(links);
    }

    if (!page.forms?.length && !page.links?.length) {
        wrap.append(h('p', { class: 'cd-text', text: 'Keine Formulare oder Links auf dieser Seite erkannt.' }));
    }
    return wrap;
}

function renderLogPane() {
    const wrap = h('div', { class: 'br-pane' });
    wrap.append(h('h4', { class: 'br-sec-h', text: 'Aktionsprotokoll' }));
    if (!state.log.length) {
        wrap.append(h('p', { class: 'cd-text', text: 'Noch keine Aktionen. Webseiten-Lesen läuft automatisch, Formulare fragen vorher.' }));
        return wrap;
    }
    const list = h('div', { class: 'br-log' });
    for (const e of state.log) {
        const t = new Date(e.at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
        list.append(h('div', { class: 'br-log-row' + (e.ok ? '' : ' bad') },
            ic(e.ok ? (e.kind === 'search' ? 'search' : e.kind === 'github' ? 'code' : 'visibility') : 'block'),
            h('span', { class: 'br-log-txt', text: e.text }),
            h('small', { text: t })
        ));
    }
    wrap.append(list);
    return wrap;
}

function buildOmniboxSuggestions(query) {
    const q = String(query || '').trim();
    const ql = q.toLowerCase();
    const items = [];
    const seen = new Set();
    const pushItem = (item) => {
        const key = (item.url || item.query || '').toLowerCase();
        if (!key || seen.has(key)) return;
        seen.add(key);
        items.push(item);
    };

    if (q) {
        if (isUrlLike(q)) {
            const target = /^https?:\/\//i.test(q) ? q : 'https://' + q;
            pushItem({ kind: 'url', title: target, sub: 'Webseite öffnen', url: target, icon: 'public' });
        }
        pushItem({ kind: 'search', title: q, sub: 'Im Web suchen', query: q, icon: 'search' });
    }

    for (const bm of state.bookmarks) {
        if (!ql || bm.title.toLowerCase().includes(ql) || bm.url.toLowerCase().includes(ql)) {
            pushItem({ kind: 'bookmark', title: bm.title, sub: bm.url, url: bm.url, icon: 'star' });
        }
    }
    for (const r of loadRecentHistory()) {
        if (!ql || (r.title || '').toLowerCase().includes(ql) || (r.url || '').toLowerCase().includes(ql)) {
            pushItem({ kind: 'history', title: r.title || domainFromUrl(r.url), sub: r.url, url: r.url, icon: 'history' });
        }
    }
    for (const s of QUICK_SITES) {
        if (!ql || s.title.toLowerCase().includes(ql) || s.url.toLowerCase().includes(ql)) {
            pushItem({ kind: 'quick', title: s.title, sub: s.url, url: s.url, icon: 'public' });
        }
    }
    return items.slice(0, 7);
}

function render() {
    if (!state.host) return;
    bindProxyBridge();
    state.activeIframe = null;

    const tab = activeTab();
    const page = tab.mode === 'page' ? tab.page : null;
    const domain = tab.domain || (tab.url ? domainFromUrl(tab.url) : '');
    const domainAllowed = domain && isDomainAlwaysAllowed(domain);
    const isBookmarked = tab.url && state.bookmarks.some(b => b.url === tab.url);

    // 1. Chrome Tab-Leiste (mit Mittelklick-Schließen, Doppelklick-Neuer-Tab, Lade-Spinner & nahtlosem aktivem Tab)
    const tabListEl = h('div', {
        class: 'br-tabstrip-list',
        ondblclick: (e) => {
            if (e.target === tabListEl) addNewTab();
        }
    },
    ...state.tabs.map((t, idx) => {
        const isAct = t.id === tab.id;
        const nextAct = state.tabs[idx + 1]?.id === tab.id;
        const fav = t.url ? faviconUrl(t.url) : '';
        const tabIcon = t.loading
            ? h('span', { class: 'material-symbols-outlined br-spin', 'aria-hidden': 'true', text: 'progress_activity' })
            : fav
                ? h('img', { class: 'br-tab-fav', src: fav, alt: '', referrerpolicy: 'no-referrer' })
                : ic(t.mode === 'search' ? 'search' : t.mode === 'github_preview' ? 'code' : t.mode === 'history' ? 'history' : 'public');

        return h('div', {
            class: 'br-tab' + (isAct ? ' active' : '') + (nextAct ? ' before-active' : ''),
            role: 'tab',
            'aria-selected': String(isAct),
            title: t.url ? `${t.title || domainFromUrl(t.url)}\n${t.url}` : (t.title || 'Neuer Tab'),
            onclick: () => {
                if (state.activeTabId !== t.id) {
                    state.activeTabId = t.id;
                    state.menuOpen = false;
                    state.siteInfoOpen = false;
                    render();
                }
            },
            onauxclick: (e) => {
                if (e.button === 1) {
                    e.preventDefault();
                    e.stopPropagation();
                    closeTab(t.id);
                }
            }
        },
        tabIcon,
        h('span', { class: 'br-tab-title', text: t.title || 'Neuer Tab' }),
        h('button', {
            type: 'button',
            class: 'br-tab-x',
            title: 'Tab schließen (Mittelklick)',
            onclick: (e) => { e.stopPropagation(); closeTab(t.id); }
        }, ic('close'))
        );
    }),
    h('button', {
        type: 'button',
        class: 'br-tab-add',
        title: 'Neuer Tab',
        'aria-label': 'Neuer Tab',
        onclick: () => addNewTab()
    }, ic('add'))
    );

    const tabStrip = h('div', { class: 'br-tabstrip' },
        tabListEl,
        h('button', {
            type: 'button',
            class: 'br-tab-mode-btn',
            title: state.isFullscreen ? 'Im Split-Panel neben dem Chat öffnen' : 'Browser im Vollbild öffnen',
            onclick: () => {
                if (state.isFullscreen) {
                    location.hash = '#/chat';
                    setTimeout(() => document.dispatchEvent(new CustomEvent('coden:openBrowser', { detail: {} })), 60);
                } else {
                    location.hash = '#/browser';
                }
            }
        }, ic(state.isFullscreen ? 'splitscreen' : 'open_in_full'), h('span', { text: state.isFullscreen ? 'Split' : 'Vollbild' }))
    );

    // 2. Chrome-Adress- & Navigationsleiste (Omnibox + Site-Info + Autocomplete + Zoom + Stern + Chrome ⋮ Menü)
    const urlInput = h('input', {
        class: 'br-url-input',
        type: 'text',
        autocomplete: 'off',
        spellcheck: 'false',
        placeholder: 'In Google/Web suchen oder Webadresse eingeben',
        value: tab.mode === 'search' ? tab.searchQuery : (tab.mode === 'history' ? 'chrome://history' : (tab.url || ''))
    });

    const acBox = h('div', { class: 'br-omni-ac hidden', role: 'listbox' });
    let acItems = [];
    let acIdx = -1;

    const closeAc = () => {
        acItems = [];
        acIdx = -1;
        acBox.classList.add('hidden');
        acBox.replaceChildren();
    };

    const pickAcItem = (item) => {
        closeAc();
        state.menuOpen = false;
        state.siteInfoOpen = false;
        urlInput.blur();
        if (item.url) openInBrowser({ url: item.url }).catch(() => {});
        else if (item.query) searchInBrowser(item.query).catch(() => {});
    };

    const renderAc = () => {
        acItems = buildOmniboxSuggestions(urlInput.value);
        if (!acItems.length) { closeAc(); return; }
        acIdx = -1;
        acBox.replaceChildren(...acItems.map((it, i) => {
            const fav = it.url && it.kind !== 'url' ? faviconUrl(it.url) : '';
            return h('button', {
                type: 'button',
                class: 'br-omni-ac-row',
                role: 'option',
                'data-idx': String(i),
                onmousedown: (e) => { e.preventDefault(); pickAcItem(it); }
            },
            fav
                ? h('img', { class: 'br-fav', src: fav, alt: '', referrerpolicy: 'no-referrer' })
                : ic(it.icon || 'public'),
            h('span', { class: 'br-omni-ac-title', text: it.title }),
            h('span', { class: 'br-omni-ac-sub', text: it.sub || '' })
            );
        }));
        acBox.classList.remove('hidden');
    };

    urlInput.addEventListener('focus', () => {
        urlInput.select();
        renderAc();
    });
    urlInput.addEventListener('input', () => renderAc());
    urlInput.addEventListener('blur', () => setTimeout(closeAc, 130));
    urlInput.addEventListener('keydown', (e) => {
        if (acBox.classList.contains('hidden')) return;
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            acIdx = (acIdx + 1) % acItems.length;
            acBox.querySelectorAll('.br-omni-ac-row').forEach((r, idx) => r.classList.toggle('active', idx === acIdx));
            const cur = acItems[acIdx];
            if (cur) urlInput.value = cur.url || cur.query || urlInput.value;
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            acIdx = (acIdx - 1 + acItems.length) % acItems.length;
            acBox.querySelectorAll('.br-omni-ac-row').forEach((r, idx) => r.classList.toggle('active', idx === acIdx));
            const cur = acItems[acIdx];
            if (cur) urlInput.value = cur.url || cur.query || urlInput.value;
        } else if (e.key === 'Escape') {
            closeAc();
            urlInput.blur();
        } else if (e.key === 'Enter' && acIdx >= 0 && acItems[acIdx]) {
            e.preventDefault();
            pickAcItem(acItems[acIdx]);
        }
    });

    const isHttps = /^https:\/\//i.test(tab.url || '');
    const siteInfoPop = state.siteInfoOpen ? h('div', { class: 'br-siteinfo-pop', role: 'dialog', 'aria-label': 'Seiteninformationen' },
        h('div', { class: 'br-si-head' },
            ic(tab.url ? (isHttps ? 'lock' : 'warning') : 'search'),
            h('div', {},
                h('strong', { text: tab.url ? (isHttps ? 'Verbindung ist sicher' : 'Nicht über HTTPS') : 'Coden Browser' }),
                h('small', { text: domain || 'Lokale Ansicht' })
            )
        ),
        domain ? h('button', {
            type: 'button',
            class: 'br-menu-item',
            onclick: () => {
                state.siteInfoOpen = false;
                setDomainAlwaysAllowed(domain, !domainAllowed);
                toast(!domainAllowed ? `${domain} dauerhaft für Aktionen erlaubt.` : `Freigabe für ${domain} entfernt.`, { type: 'ok' });
                render();
            }
        }, ic(domainAllowed ? 'verified_user' : 'shield'), h('span', { text: domainAllowed ? 'Domain-Freigabe: Aktiv' : 'Domain-Freigabe: Nachfragen' })) : null,
        tab.url ? h('a', {
            class: 'br-menu-item',
            href: tab.url,
            target: '_blank',
            rel: 'noopener noreferrer',
            onclick: () => { state.siteInfoOpen = false; }
        }, ic('open_in_new'), h('span', { text: 'Original-URL extern öffnen' })) : null
    ) : null;

    const zoomPct = Math.round((tab.zoom || 1) * 100);
    const omniboxWrap = h('div', { class: 'br-omnibox-wrap' },
        h('div', { class: 'br-omnibox' },
            h('div', { class: 'br-siteinfo-wrap' },
                h('button', {
                    type: 'button',
                    class: 'br-lock-btn' + (isHttps ? ' https' : '') + (state.siteInfoOpen ? ' active' : ''),
                    title: tab.url ? (isHttps ? 'Seiteninformationen (HTTPS)' : 'Seiteninformationen') : 'Suche',
                    onclick: (e) => {
                        e.stopPropagation();
                        state.menuOpen = false;
                        state.siteInfoOpen = !state.siteInfoOpen;
                        render();
                    }
                }, ic(tab.url ? (isHttps ? 'tune' : 'info') : 'search')),
                siteInfoPop
            ),
            urlInput,
            zoomPct !== 100 ? h('button', {
                type: 'button',
                class: 'br-zoom-pill',
                title: 'Zoom zurücksetzen (100 %)',
                onclick: () => setTabZoom(tab, 1)
            }, `${zoomPct}%`) : null,
            tab.url ? h('button', {
                type: 'button',
                class: 'br-omni-btn' + (isBookmarked ? ' starred' : ''),
                title: isBookmarked ? 'Lesezeichen entfernen' : 'Diesen Tab zu Lesezeichen hinzufügen',
                onclick: () => {
                    if (isBookmarked) {
                        state.bookmarks = state.bookmarks.filter(b => b.url !== tab.url);
                        toast('Lesezeichen entfernt', { type: 'info' });
                    } else {
                        state.bookmarks.push({ title: (tab.title || domain || tab.url).slice(0, 40), url: tab.url });
                        toast('Lesezeichen gespeichert', { type: 'ok' });
                    }
                    saveBookmarks(state.bookmarks);
                    render();
                }
            }, ic(isBookmarked ? 'star' : 'star_outline')) : null
        ),
        acBox
    );

    const viewModes = [
        ['visual', 'visibility', 'Chrome-Ansicht (Proxy)'],
        ['direct', 'web_asset', 'Direkt-Frame (Original)'],
        ['reader', 'article', 'Leseansicht'],
        ['overview', 'view_list', 'Text-Übersicht'],
        ['interact', 'touch_app', 'Links & Formulare'],
        ['log', 'receipt_long', 'Aktionsprotokoll']
    ];

    const menuPop = state.menuOpen ? h('div', { class: 'br-menu-pop', role: 'menu' },
        h('div', { class: 'br-menu-sec' },
            h('button', {
                type: 'button',
                class: 'br-menu-item',
                onclick: () => { state.menuOpen = false; addNewTab(); }
            }, ic('add_box'), h('span', { text: 'Neuer Tab' })),
            h('button', {
                type: 'button',
                class: 'br-menu-item' + (tab.mode === 'history' ? ' active' : ''),
                onclick: () => {
                    state.menuOpen = false;
                    tab.mode = 'history';
                    tab.title = 'Verlauf';
                    tab.error = '';
                    render();
                }
            }, ic('history'), h('span', { text: 'Verlauf' })),
            h('button', {
                type: 'button',
                class: 'br-menu-item',
                onclick: () => {
                    state.showBookmarksBar = !state.showBookmarksBar;
                    saveBookmarksVisible(state.showBookmarksBar);
                    state.menuOpen = false;
                    render();
                }
            }, ic('bookmarks'), h('span', { text: 'Lesezeichenleiste anzeigen' }), state.showBookmarksBar ? ic('check') : null)
        ),
        h('div', { class: 'br-menu-sec' },
            h('div', { class: 'br-menu-zoom' },
                h('span', { class: 'br-menu-zoom-lbl', text: 'Zoom' }),
                h('div', { class: 'br-menu-zoom-ctl' },
                    h('button', { type: 'button', title: 'Verkleinern', onclick: () => setTabZoom(tab, (tab.zoom || 1) - 0.1) }, ic('remove')),
                    h('span', { class: 'br-menu-zoom-val', text: `${zoomPct}%` }),
                    h('button', { type: 'button', title: 'Vergrößern', onclick: () => setTabZoom(tab, (tab.zoom || 1) + 0.1) }, ic('add'))
                )
            ),
            h('button', {
                type: 'button',
                class: 'br-menu-item',
                onclick: () => openFindBar()
            }, ic('find_in_page'), h('span', { text: 'Auf Seite suchen' }), h('small', { class: 'br-menu-kbd', text: 'Strg+F' }))
        ),
        page ? h('div', { class: 'br-menu-sec' },
            h('div', { class: 'br-menu-lbl', text: 'Seitenansicht' }),
            ...viewModes.map(([id, iconName, lbl]) =>
                h('button', {
                    type: 'button',
                    class: 'br-menu-item' + (tab.subTab === id ? ' active' : ''),
                    onclick: () => {
                        state.menuOpen = false;
                        tab.subTab = id;
                        if (id === 'visual' && !tab.visualHtml) ensureVisualHtml(tab);
                        else render();
                    }
                }, ic(iconName), h('span', { text: lbl }), tab.subTab === id ? ic('check') : null)
            )
        ) : null,
        h('div', { class: 'br-menu-sec' },
            page ? h('button', {
                type: 'button',
                class: 'br-menu-item',
                onclick: () => {
                    state.menuOpen = false;
                    render();
                    document.dispatchEvent(new CustomEvent('coden:compose', {
                        detail: {
                            text: `Fasse bitte diese Webseite aus dem Coden Browser zusammen (${page.url}):\nTitel: ${page.title}\n\n${(page.excerpt || '').slice(0, 1500)}`,
                            send: true
                        }
                    }));
                }
            }, ic('summarize'), h('span', { text: 'Seite im Chat zusammenfassen' })) : null,
            tab.url ? h('a', {
                class: 'br-menu-item',
                href: tab.url,
                target: '_blank',
                rel: 'noopener noreferrer',
                onclick: () => { state.menuOpen = false; }
            }, ic('open_in_new'), h('span', { text: 'Im externen Tab öffnen' })) : null
        )
    ) : null;

    const addressForm = h('form', {
        class: 'br-nav-bar',
        onsubmit: (e) => {
            e.preventDefault();
            closeAc();
            const raw = urlInput.value.trim();
            if (!raw) return;
            state.menuOpen = false;
            state.siteInfoOpen = false;
            if (/^chrome:\/\/history/i.test(raw)) {
                tab.mode = 'history';
                tab.title = 'Verlauf';
                tab.error = '';
                render();
                return;
            }
            if (isUrlLike(raw)) {
                openInBrowser({ url: /^https?:\/\//i.test(raw) ? raw : 'https://' + raw }).catch(() => {});
            } else {
                searchInBrowser(raw).catch(() => {});
            }
        }
    },
    h('button', {
        type: 'button',
        class: 'br-nav-btn',
        disabled: tab.histIdx <= 0 || tab.loading,
        title: 'Zurück (Alt+←)',
        onclick: () => goBack(tab)
    }, ic('arrow_back')),
    h('button', {
        type: 'button',
        class: 'br-nav-btn',
        disabled: tab.histIdx >= tab.history.length - 1 || tab.loading,
        title: 'Vorwärts (Alt+→)',
        onclick: () => goForward(tab)
    }, ic('arrow_forward')),
    h('button', {
        type: 'button',
        class: 'br-nav-btn',
        disabled: !tab.loading && tab.mode === 'start',
        title: tab.loading ? 'Laden abbrechen' : 'Neu laden',
        onclick: () => {
            if (tab.loading) {
                try { state.loadAc?.abort(); } catch (_) {}
                tab.loading = false;
                render();
                return;
            }
            if (tab.mode === 'search' && tab.searchQuery) searchInBrowser(tab.searchQuery).catch(() => {});
            else if (tab.mode === 'github_preview' && tab.githubRepo) openGithubPreviewInBrowser(tab.githubRepo, tab.githubBranch).catch(() => {});
            else if (tab.url) openInBrowser({ url: tab.url }).catch(() => {});
        }
    }, ic(tab.loading ? 'close' : 'refresh')),
    h('button', {
        type: 'button',
        class: 'br-nav-btn',
        title: 'Startseite (Neuer Tab)',
        onclick: () => {
            tab.mode = 'start'; tab.url = ''; tab.domain = ''; tab.title = 'Neuer Tab'; tab.error = ''; render();
        }
    }, ic('home')),
    omniboxWrap,
    page ? h('button', {
        type: 'button',
        class: 'br-nav-btn',
        title: 'Aktuelle Seite im Chat zusammenfassen',
        onclick: () => document.dispatchEvent(new CustomEvent('coden:compose', {
            detail: {
                text: `Fasse bitte diese Webseite aus dem Coden Browser zusammen (${page.url}):\nTitel: ${page.title}\n\n${(page.excerpt || '').slice(0, 1500)}`,
                send: true
            }
        }))
    }, ic('summarize')) : null,
    h('div', { class: 'br-menu-wrap' },
        h('button', {
            type: 'button',
            class: 'br-nav-btn' + (state.menuOpen ? ' active' : ''),
            title: 'Anpassen und einstellen',
            'aria-expanded': String(state.menuOpen),
            onclick: (e) => {
                e.stopPropagation();
                state.siteInfoOpen = false;
                state.menuOpen = !state.menuOpen;
                render();
            }
        }, ic('more_vert')),
        menuPop
    )
    );

    // 2b. Dünne blaue Chrome-Ladeleiste
    const loadBar = tab.loading ? h('div', { class: 'br-load-bar', 'aria-hidden': 'true' }, h('span')) : null;

    // 3. Lesezeichenleiste (ein-/ausblendbar wie in Chrome, Rechtsklick entfernt Lesezeichen)
    const bmBar = state.showBookmarksBar ? h('div', { class: 'br-bm-bar' },
        ...state.bookmarks.map(bm =>
            h('button', {
                type: 'button',
                class: 'br-bm-item',
                title: `${bm.title}\n${bm.url}\n(Rechtsklick zum Entfernen)`,
                onclick: () => openInBrowser({ url: bm.url }).catch(() => {}),
                onauxclick: (e) => {
                    if (e.button === 1) {
                        e.preventDefault();
                        openInBrowser({ url: bm.url, newTab: true }).catch(() => {});
                    }
                },
                oncontextmenu: (e) => {
                    e.preventDefault();
                    state.bookmarks = state.bookmarks.filter(b => b.url !== bm.url);
                    saveBookmarks(state.bookmarks);
                    toast(`Lesezeichen „${bm.title}“ entfernt`, { type: 'info' });
                    render();
                }
            },
            h('img', { class: 'br-fav', src: faviconUrl(bm.url), alt: '', referrerpolicy: 'no-referrer' }),
            h('span', { text: bm.title })
            )
        )
    ) : null;

    // 3b. Schwebende Chrome Find-in-Page-Leiste (Strg+F)
    const findBar = state.findOpen ? (() => {
        const inp = h('input', {
            class: 'br-find-input',
            type: 'text',
            placeholder: 'Auf Seite suchen …',
            value: state.findQuery,
            oninput: (e) => {
                state.findQuery = e.target.value;
                postToActiveFrame({ type: 'coden-browser-find', query: state.findQuery, dir: 0 });
                updateFindCountDom();
            },
            onkeydown: (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    postToActiveFrame({ type: 'coden-browser-find', query: state.findQuery, dir: e.shiftKey ? -1 : 1 });
                } else if (e.key === 'Escape') {
                    e.preventDefault();
                    closeFindBar();
                }
            }
        });
        return h('div', { class: 'br-findbar', role: 'search', 'aria-label': 'Auf Seite suchen' },
            inp,
            h('span', { class: 'br-find-count', text: state.findQuery ? `${state.findIdx}/${state.findCount}` : '' }),
            h('button', { type: 'button', class: 'br-find-btn', title: 'Vorheriger Treffer', onclick: () => postToActiveFrame({ type: 'coden-browser-find', query: state.findQuery, dir: -1 }) }, ic('keyboard_arrow_up')),
            h('button', { type: 'button', class: 'br-find-btn', title: 'Nächster Treffer', onclick: () => postToActiveFrame({ type: 'coden-browser-find', query: state.findQuery, dir: 1 }) }, ic('keyboard_arrow_down')),
            h('button', { type: 'button', class: 'br-find-btn', title: 'Schließen (Esc)', onclick: () => closeFindBar() }, ic('close'))
        );
    })() : null;

    // 4. GitHub-Repo-Erkennungs-Banner
    const ghBanner = (tab.mode === 'page' && tab.githubRepo) ? h('div', { class: 'br-gh-detect' },
        h('div', { class: 'br-gh-detect-l' },
            ic('code'),
            h('strong', { text: `GitHub-Repository erkannt: ${tab.githubRepo}` })
        ),
        h('div', { class: 'br-gh-detect-r' },
            h('button', {
                type: 'button',
                class: 'cd-primary sm',
                onclick: () => openGithubPreviewInBrowser(tab.githubRepo).catch(e => toast(e.message, { type: 'error' }))
            }, ic('play_arrow'), ' Live-Vorschau starten'),
            h('button', {
                type: 'button',
                class: 'cd-btn sm',
                onclick: () => document.dispatchEvent(new CustomEvent('coden:compose', {
                    detail: { text: `Zeig mir eine vollständige Übersicht von ${tab.githubRepo} mit <github_repo repo="${tab.githubRepo}"/> und <github_preview repo="${tab.githubRepo}"/>.`, send: true }
                }))
            }, ic('chat'), ' Im Chat öffnen')
        )
    ) : null;

    // 5. Schlanke Rückkehr-Leiste nur wenn ein Nebenmodus aktiv ist
    const isAltMode = page && tab.subTab !== 'visual' && tab.subTab !== 'direct';
    const toolbar = isAltMode ? h('div', { class: 'br-alt-bar' },
        h('span', { class: 'br-alt-label', text: `Ansicht: ${viewModes.find(m => m[0] === tab.subTab)?.[2] || tab.subTab}` }),
        h('button', {
            type: 'button',
            class: 'cd-primary sm',
            onclick: () => {
                tab.subTab = 'visual';
                if (!tab.visualHtml) ensureVisualHtml(tab);
                else render();
            }
        }, ic('visibility'), ' Zurück zur Chrome-Ansicht')
    ) : null;

    // 6. Hauptbereich + Chrome-Status-Vorschau links unten
    const body = h('div', { class: 'br-body' });
    if (tab.loading) {
        body.append(h('div', { class: 'br-loading' }, ic('progress_activity'), h('span', { text: tab.mode === 'search' ? `Suche nach „${tab.searchQuery}“ …` : 'Lade Seite …' })));
    } else if (tab.error) {
        body.append(h('div', { class: 'br-error' },
            ic('error'),
            h('p', { text: tab.error }),
            h('div', { class: 'br-live-actions' },
                tab.url ? h('button', { type: 'button', class: 'cd-primary sm', onclick: () => openInBrowser({ url: tab.url }).catch(() => {}) }, ic('refresh'), ' Erneut versuchen') : null,
                tab.url ? h('a', { class: 'cd-btn sm', href: tab.url, target: '_blank', rel: 'noopener noreferrer' }, ic('open_in_new'), ' Extern öffnen') : null
            )
        ));
    } else if (tab.mode === 'start') {
        body.append(renderStartPage(tab));
    } else if (tab.mode === 'history') {
        body.append(renderHistoryPane());
    } else if (tab.mode === 'search') {
        body.append(renderSearchResultsPane(tab));
    } else if (tab.mode === 'github_preview') {
        body.append(renderGithubPreviewPane(tab));
    } else if (!page) {
        body.append(renderStartPage(tab));
    } else if (tab.subTab === 'visual') {
        body.append(renderVisualPane(tab));
    } else if (tab.subTab === 'direct') {
        body.append(renderDirectPane(tab));
    } else if (tab.subTab === 'reader') {
        body.append(renderReaderPane(tab));
    } else if (tab.subTab === 'interact') {
        body.append(renderInteractPane(page));
    } else if (tab.subTab === 'log') {
        body.append(renderLogPane());
    } else {
        body.append(renderOverviewPane(page));
    }

    const statusPill = h('div', { class: 'br-status-pill' + (state.hoverUrl ? ' show' : ''), text: state.hoverUrl || '' });

    state.host.replaceChildren(
        h('div', { class: 'br-root' + (state.isFullscreen ? ' br-fullscreen' : '') },
            tabStrip, addressForm, loadBar, bmBar, findBar, ghBanner, toolbar, body, statusPill
        )
    );
}

export function mountBrowserPane(host) {
    state.host = host;
    state.isFullscreen = false;
    render();
}

export function mountFullscreenBrowser(host, params = []) {
    state.host = host;
    state.isFullscreen = true;
    render();
    if (params && params.length) {
        const joined = params.join('/');
        if (isUrlLike(joined)) openInBrowser({ url: /^https?:\/\//i.test(joined) ? joined : 'https://' + joined }).catch(() => {});
        else if (joined.length >= 2) searchInBrowser(joined).catch(() => {});
    }
}

export const BrowserView = {
    mount(host, params) {
        mountFullscreenBrowser(host, params);
    },
    unmount() {
        if (state.isFullscreen) {
            state.host = null;
            state.isFullscreen = false;
            state.activeIframe = null;
        }
    }
};
