// js/ui.js
import { splitArtifacts, Artifacts, ARTIFACT_ICON, ARTIFACT_LABEL } from './artifacts.js';
import { createThinkPanel, thinkSummary } from './think-panel.js';
import { splitSuggestions } from './system-prompt.js';
import { colorize, extractWidgets, hydrateWidgets, loader } from './rich-elements.js';
import { extractYouTubeId } from './widgets/registry.js';
import { buildYouTubeEmbedUrl } from './youtube-core.js';
import { registerChatYouTube } from './youtube-player.js';

const AI_PROFILE_PIC_SRC = './images/coden_logo.jpg';

// Markdown -> HTML, danach von DOMPurify bereinigt (Schutz vor XSS)
// Formeln ($…$ und $$…$$) vor marked schützen und danach mit KaTeX zeichnen (Code bleibt unberührt)
const escHtml = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function protectMath(text) {
    const math = [];
    const out = String(text).split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/g).map((part, i) => {
        if (i % 2) return part;
        return part
            .replace(/\$\$([\s\S]+?)\$\$/g, (m, f) => { math.push({ f, d: true }); return `@@MATH${math.length - 1}@@`; })
            .replace(/\\\[([\s\S]+?)\\\]/g, (m, f) => { math.push({ f, d: true }); return `@@MATH${math.length - 1}@@`; })
            .replace(/(^|[^\\$\w])\$(?=\S)([^$\n]{1,300}?\S)\$(?!\d)/g, (m, pre, f) => { math.push({ f, d: false }); return `${pre}@@MATH${math.length - 1}@@`; })
            .replace(/\\\(([^\n]+?)\\\)/g, (m, f) => { math.push({ f, d: false }); return `@@MATH${math.length - 1}@@`; });
    }).map((part, i) => (i % 2 ? part : colorize(part))).join(''); // ==Markierung== und {{farbe:Text}} (nie in Code)
    return { out, math };
}
function renderMath(html, math) {
    if (!math.length) return html;
    return html.replace(/@@MATH(\d+)@@/g, (m, i) => {
        const x = math[+i]; if (!x) return m;
        try { if (window.katex) return window.katex.renderToString(x.f, { displayMode: x.d, throwOnError: false, output: 'html' }); } catch (_) {}
        return `<code>${escHtml(x.f)}</code>`;
    });
}
function safeMarkdown(text) {
    const { out, math } = protectMath(text);
    return renderMath(DOMPurify.sanitize(marked.parse(out), { ADD_ATTR: ['download', 'target'] }), math);
}
// Markdown für Inhalte in Quiz, Karteikarten usw.: kurz (ohne umschließendes <p>) oder als Block
function richMd(text, block = false) {
    const html = safeMarkdown(String(text || ''));
    if (block) { const d = document.createElement('div'); d.innerHTML = html; enhance(d); return d.innerHTML; }
    return html.trim().replace(/^<p>([\s\S]*?)<\/p>$/, (m, x) => (x.includes('<p>') ? m : x));
}
// Ein Markdown-Block mit allen Extras (Markierungen, Formeln, Hinweis-Kästen, <plot>, <quiz> …) – z. B. für den Merkzettel
export function renderRichBlock(text, key = '') {
    const { text: md, widgets } = extractWidgets(String(text || ''));
    const d = document.createElement('div'); d.className = 'md'; d.innerHTML = safeMarkdown(md); enhance(d);
    if (widgets.length) hydrateWidgets(d, widgets, richMd, key);
    return d;
}
// > [!TIP] … wird zu einem farbigen Hinweis-Kasten
const CALLOUT = { NOTE: ['info', 'Hinweis'], TIP: ['lightbulb', 'Tipp'], WARNING: ['warning', 'Achtung'], IMPORTANT: ['priority_high', 'Wichtig'], CAUTION: ['error', 'Vorsicht'],
    SUCCESS: ['check_circle', 'Richtig'], QUESTION: ['help', 'Frage'], EXAMPLE: ['science', 'Beispiel'], SUMMARY: ['summarize', 'Kurz gesagt'], DEFINITION: ['menu_book', 'Definition'], FORMULA: ['function', 'Formel'], KEY: ['key', 'Merke'] };
const CALLOUT_RE = new RegExp('^\\s*\\[!(' + Object.keys(CALLOUT).join('|') + ')\\]\\s*(<br>)?', 'i');
const openToolGroups = new Set();

const isValidHostname = (v) => /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(String(v || '').trim());

function extractLogoDomain(el) {
    if (!el) return '';
    const step = el.closest?.('.tool-step') || (el.classList?.contains('tool-step') ? el : null);
    const direct = el.dataset?.domain || step?.dataset?.domain;
    if (direct) return direct;
    const imgSrc = el.querySelector?.('img')?.getAttribute('src') || '';
    const m = imgSrc.match(/[?&]domain=([^&]+)/i);
    if (m) {
        try { return decodeURIComponent(m[1]); } catch (_) { return m[1]; }
    }
    const srcName = (el.dataset?.src || step?.dataset?.src || '').trim();
    if (srcName) {
        if (window.CodenConnectorCards?.brandSvg?.(srcName)) return srcName;
        const cat = window.CodenMcpCatalog?.findByQuery?.(srcName);
        const catDom = cat && window.CodenMcpCatalog?.domainOf?.(cat);
        if (catDom) return catDom;
    }
    return '';
}

function hydrateToolLogo(logoEl) {
    if (!logoEl) return;
    const domain = extractLogoDomain(logoEl);
    const svg = domain && window.CodenConnectorCards?.brandSvg?.(domain);
    if (svg) {
        logoEl.classList.add('has-svg');
        logoEl.classList.remove('has-img');
        logoEl.innerHTML = svg;
        return;
    }
    const img = logoEl.querySelector('img');
    if (!img) {
        if (isValidHostname(domain)) {
            const ni = document.createElement('img');
            ni.className = 'cl-logo';
            ni.src = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`;
            ni.alt = '';
            ni.loading = 'lazy';
            ni.referrerPolicy = 'no-referrer';
            const fallbackName = logoEl.dataset.fallback || 'hub';
            ni.addEventListener('error', () => {
                logoEl.classList.remove('has-img');
                const ic = document.createElement('span');
                ic.className = 'material-symbols-outlined ts-ic';
                ic.textContent = fallbackName;
                logoEl.replaceChildren(ic);
            }, { once: true });
            logoEl.classList.add('has-img');
            logoEl.replaceChildren(ni);
        }
        return;
    }
    img.classList.add('cl-logo');
    logoEl.classList.add('has-img');
    const fallbackName = logoEl.dataset.fallback || logoEl.querySelector('.ts-ic')?.textContent?.trim() || 'hub';
    logoEl.querySelectorAll('.ts-ic').forEach(el => el.remove());
    img.addEventListener('error', () => {
        logoEl.classList.remove('has-img');
        const ic = document.createElement('span');
        ic.className = 'material-symbols-outlined ts-ic';
        ic.textContent = fallbackName;
        logoEl.replaceChildren(ic);
    }, { once: true });
}

function buildCompactLogo(domain, fallbackIcon = 'hub') {
    const wrap = document.createElement('span');
    wrap.className = 'tg-logo';
    const svg = domain && window.CodenConnectorCards?.brandSvg?.(domain);
    if (svg) {
        wrap.classList.add('has-svg');
        wrap.innerHTML = svg;
        return wrap;
    }
    if (isValidHostname(domain)) {
        wrap.classList.add('has-img');
        const img = document.createElement('img');
        img.className = 'cl-logo';
        img.src = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`;
        img.alt = '';
        img.loading = 'lazy';
        img.referrerPolicy = 'no-referrer';
        img.addEventListener('error', () => {
            wrap.classList.remove('has-img');
            const ic = document.createElement('span');
            ic.className = 'material-symbols-outlined tg-ic';
            ic.textContent = fallbackIcon;
            wrap.replaceChildren(ic);
        }, { once: true });
        wrap.append(img);
        return wrap;
    }
    const ic = document.createElement('span');
    ic.className = 'material-symbols-outlined tg-ic';
    ic.textContent = fallbackIcon;
    wrap.append(ic);
    return wrap;
}

function stepMeta(step) {
    const title = step.querySelector('.ts-title b')?.textContent?.trim()
        || step.querySelector('.ts-title')?.textContent?.trim()
        || 'Werkzeug';
    const sub = step.querySelector('.ts-sub')?.textContent?.trim() || '';
    const src = (step.dataset?.src || (sub.includes('·') ? sub.split('·')[0] : '')).trim();
    const domain = extractLogoDomain(step.querySelector('.ts-logo') || step);
    const iconName = step.querySelector('.ts-ic')?.textContent?.trim()
        || step.querySelector('.ts-logo')?.dataset?.fallback
        || (step.classList.contains('skill') ? 'auto_awesome' : 'hub');
    const running = step.classList.contains('running') || step.classList.contains('waiting');
    const err = step.classList.contains('err');
    return { title, sub, src, domain, iconName, running, err };
}

function groupToolSteps(root, groupPrefix = '') {
    // Falls marked einzelne .tool-step in ein <p> gehüllt hat, sauber auspacken
    root.querySelectorAll('p').forEach(p => {
        if (p.children.length === 1 && p.firstElementChild.classList.contains('tool-step') && !p.textContent.replace(p.firstElementChild.textContent, '').trim()) {
            p.replaceWith(p.firstElementChild);
        }
    });

    const isIgnorable = (node) => {
        if (!node) return false;
        if (node.nodeType === 3) return !node.textContent.trim();
        if (node.nodeType === 1 && node.tagName === 'P') return !node.textContent.trim() && !node.children.length;
        return false;
    };

    const runs = [];
    let cur = [];
    for (const node of [...root.childNodes]) {
        if (node.nodeType === 1 && node.classList.contains('tool-step')) {
            cur.push(node);
        } else if (cur.length && isIgnorable(node)) {
            continue;
        } else {
            if (cur.length) { runs.push(cur); cur = []; }
        }
    }
    if (cur.length) runs.push(cur);

    runs.forEach((steps, idx) => {
        const groupKey = groupPrefix ? `${groupPrefix}:g${idx}` : '';
        const metas = steps.map(stepMeta);
        const anyRunning = metas.some(m => m.running);
        const errCount = metas.filter(m => m.err).length;

        const details = document.createElement('details');
        details.className = 'tool-group' + (anyRunning ? ' is-running' : '') + (errCount && errCount === steps.length ? ' is-err' : '');
        if (anyRunning || (groupKey && openToolGroups.has(groupKey))) details.open = true;
        if (groupKey) {
            details.addEventListener('toggle', () => {
                if (details.open) openToolGroups.add(groupKey);
                else openToolGroups.delete(groupKey);
            });
        }

        const summary = document.createElement('summary');
        summary.className = 'tg-summary';

        // Eindeutige Konnektor-Logos sammeln (max. 3)
        const logosBox = document.createElement('span');
        logosBox.className = 'tg-logos';
        const seenDomains = new Set();
        for (const m of metas) {
            if (m.domain && !seenDomains.has(m.domain) && seenDomains.size < 3) {
                seenDomains.add(m.domain);
                logosBox.append(buildCompactLogo(m.domain, m.iconName));
            }
        }
        if (!seenDomains.size) {
            const firstIcon = anyRunning ? 'progress_activity' : (metas[0]?.iconName || 'hub');
            const badge = buildCompactLogo('', firstIcon);
            if (anyRunning) badge.classList.add('tg-spin');
            logosBox.append(badge);
        }

        // Kompakte einzeilige Zusammenfassung (eingeklappt)
        const sources = [...new Set(metas.map(m => m.src).filter(Boolean))];
        const srcPrefix = sources.length ? (sources.length <= 2 ? sources.join(', ') : `${sources[0]} +${sources.length - 1}`) : '';
        const label = document.createElement('span');
        label.className = 'tg-label';

        const activeStep = metas.find(m => m.running);
        if (anyRunning && activeStep) {
            label.textContent = steps.length === 1
                ? (srcPrefix ? `${srcPrefix} · ${activeStep.title} läuft …` : `${activeStep.title} läuft …`)
                : (srcPrefix ? `${srcPrefix} · ${steps.length} Schritte · läuft …` : `${steps.length} Werkzeuge · läuft …`);
        } else if (steps.length === 1) {
            const m = metas[0];
            label.textContent = srcPrefix && !m.title.toLowerCase().startsWith(srcPrefix.toLowerCase())
                ? `${srcPrefix} · ${m.title}`
                : (m.sub ? `${m.title} · ${m.sub}` : m.title);
        } else {
            const countText = `${steps.length} Werkzeuge genutzt`;
            label.textContent = srcPrefix ? `${srcPrefix} · ${countText}` : countText;
        }

        summary.append(logosBox, label);
        if (errCount && !anyRunning) {
            const errNote = document.createElement('span');
            errNote.className = 'tg-err-note';
            errNote.textContent = `${errCount} Fehler`;
            summary.append(errNote);
        }

        const list = document.createElement('div');
        list.className = 'tg-list';
        steps[0].before(details);
        steps.forEach(s => list.append(s));
        details.append(summary, list);
    });
}

function enhance(root, groupPrefix = '') {
    root.querySelectorAll('blockquote').forEach(q => {
        const p = q.firstElementChild; const m = p && p.innerHTML.match(CALLOUT_RE); if (!m) return;
        const k = m[1].toUpperCase(); p.innerHTML = p.innerHTML.slice(m[0].length); if (!p.textContent.trim() && !p.children.length) p.remove();
        const head = document.createElement('div'); head.className = 'callout-head'; head.innerHTML = '<span class="material-symbols-outlined"></span><b></b>'; head.firstChild.textContent = CALLOUT[k][0]; head.lastChild.textContent = CALLOUT[k][1];
        q.classList.add('callout', 'callout-' + k.toLowerCase()); q.prepend(head);
    });
    root.querySelectorAll('.choices[data-choices]').forEach(box => {
        let list = []; try { list = JSON.parse(decodeURIComponent(box.dataset.choices)); } catch (_) {}
        box.removeAttribute('data-choices');
        list.forEach(c => { const b = document.createElement('button'); b.type = 'button'; b.className = 'choice'; b.textContent = c; b.addEventListener('click', () => { box.querySelectorAll('.choice').forEach(x => { x.disabled = true; }); b.classList.add('picked'); document.dispatchEvent(new CustomEvent('codenFollowup', { detail: c })); }); box.append(b); });
    });
    root.querySelectorAll('table').forEach(t => { if (!t.parentElement.classList.contains('table-wrap')) { const w = document.createElement('div'); w.className = 'table-wrap'; t.replaceWith(w); w.append(t); } });
    root.querySelectorAll('.ts-logo').forEach(hydrateToolLogo);
    groupToolSteps(root, groupPrefix);
}

function buildFallbackYouTubeCard(vid, title, watchUrl) {
    const box = document.createElement('div');
    box.className = 'cw-card cw-pro cw-yt cw-yt-inline';
    box.dataset.ytId = vid;
    const head = document.createElement('div');
    head.className = 'cw-pro-head';
    const ttl = document.createElement('div');
    ttl.className = 'cw-pro-title';
    const ic = document.createElement('span');
    ic.className = 'material-symbols-outlined';
    ic.setAttribute('aria-hidden', 'true');
    ic.textContent = 'smart_display';
    const strong = document.createElement('strong');
    strong.textContent = title || 'YouTube-Video';
    ttl.append(ic, strong);
    const right = document.createElement('div');
    right.className = 'cw-pro-head-r';

    const mkBtn = (iconName, label, tip) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'cw-mini-btn cw-yt-act';
        b.title = tip;
        const sp = document.createElement('span');
        sp.className = 'material-symbols-outlined';
        sp.setAttribute('aria-hidden', 'true');
        sp.textContent = iconName;
        b.append(sp, ' ' + label);
        return b;
    };
    const miniBtn = mkBtn('picture_in_picture_alt', 'Mini-Player', 'Im schwebenden Mini-Player öffnen');
    const bgBtn = mkBtn('headphones', 'Hintergrund', 'Im Hintergrund abspielen (nur Ton, kein Video auf dem Bildschirm)');

    const ext = document.createElement('a');
    ext.className = 'cw-mini-btn cw-yt-act';
    ext.href = watchUrl;
    ext.target = '_blank';
    ext.rel = 'noopener noreferrer';
    ext.textContent = 'YouTube';
    right.append(miniBtn, bgBtn, ext);
    head.append(ttl, right);
    const body = document.createElement('div');
    body.className = 'cw-pro-body';
    const wrap = document.createElement('div');
    wrap.className = 'cw-yt-wrap';
    const frame = document.createElement('iframe');
    frame.className = 'cw-yt-frame';
    const origin = typeof location !== 'undefined' && /^https?:/i.test(location.origin) ? location.origin : '';
    frame.src = buildYouTubeEmbedUrl(vid, { origin }) || `https://www.youtube-nocookie.com/embed/${vid}?rel=0&enablejsapi=1&playsinline=1`;
    frame.title = title || 'YouTube-Video';
    frame.loading = 'lazy';
    frame.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
    frame.allowFullscreen = true;
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    wrap.append(frame);
    body.append(wrap);
    box.append(head, body);

    const ctrl = registerChatYouTube(box, frame, { vid, title: title || 'YouTube-Video', channel: 'YouTube', watchUrl });
    miniBtn.addEventListener('click', () => ctrl?.sendToMini('mini'));
    bgBtn.addEventListener('click', () => ctrl?.sendToMini('background'));
    return box;
}

function enhanceYouTubeLinks(container) {
    if (!container) return;
    const rendered = new Set();
    container.querySelectorAll('.cw-yt[data-yt-id]').forEach(el => {
        if (el.dataset.ytId) rendered.add(el.dataset.ytId);
    });
    const links = [...container.querySelectorAll('a[href]')];
    for (const a of links) {
        if (a.closest('pre, code, .cw-card, .cw-yt-inline, .tool-step, .tool-group')) continue;
        const href = a.getAttribute('href') || '';
        const vid = extractYouTubeId(href);
        if (!vid || rendered.has(vid)) continue;
        rendered.add(vid);
        const linkText = (a.textContent || '').trim();
        const isBareUrl = /^https?:\/\//i.test(linkText) || extractYouTubeId(linkText) === vid;
        const title = isBareUrl ? '' : linkText.slice(0, 140);
        const watchUrl = `https://www.youtube.com/watch?v=${vid}`;
        const builder = typeof window !== 'undefined' ? window.CodenWidgets?.youtube : null;
        const card = (builder ? builder({ type: 'youtube', attrs: { id: vid, url: href, ...(title ? { title } : {}) }, body: '' }) : null)
            || buildFallbackYouTubeCard(vid, title, watchUrl);
        card.classList.add('cw-yt-inline');
        const p = a.closest('p');
        if (p && p.parentElement && p.textContent.trim() === linkText) {
            p.replaceWith(card);
        } else {
            const host = p || a.closest('li') || a;
            if (host.parentElement) host.after(card);
        }
    }
}

const customRenderer = new marked.Renderer();

customRenderer.code = function(tokenOrCode, language) {
    let codeText = ''; let lang = '';
    if (typeof tokenOrCode === 'object' && tokenOrCode !== null) { codeText = tokenOrCode.text || ''; lang = tokenOrCode.lang || ''; } 
    else { codeText = tokenOrCode || ''; lang = language || ''; }
    
    codeText = String(codeText);
    const validLanguage = hljs.getLanguage(lang) ? lang : 'plaintext';
    const highlightedCode = hljs.highlight(codeText, { language: validLanguage }).value;
    const langLabel = lang ? lang.charAt(0).toUpperCase() + lang.slice(1) : 'Code';
    const encodedCode = encodeURIComponent(codeText);

    return `<div class="code-block-wrapper"><div class="code-header"><span class="lang">${langLabel}</span><button class="copy-code-btn" data-code="${encodedCode}"><span class="material-symbols-outlined">content_copy</span> Kopieren</button></div><pre><code class="hljs ${validLanguage}">${highlightedCode}</code></pre></div>`;
};

marked.setOptions({ renderer: customRenderer, breaks: true, gfm: true });

// ---------- Mitscrollen beim Schreiben (wie bei ChatGPT/Claude) ----------
// Ist man ganz unten, läuft der Chat beim Schreiben mit. Scrollt man selbst nach oben, bleibt die Ansicht stehen,
// bis man wieder ganz unten ist. Entschieden wird an der Scroll-Richtung des Nutzers, nicht an einem festen Abstand,
// damit große Stücke (Codeblock, Karte) das Mitlaufen nicht abreißen lassen und ein kleiner Wisch nach oben reicht.
export const Follow = (() => {
    let on = true, lastTop = 0, bound = null;
    const el = () => document.getElementById('chat-container');
    const dist = (c) => c.scrollHeight - c.scrollTop - c.clientHeight;
    function bind() {
        const c = el(); if (!c || bound === c) return c; bound = c; lastTop = c.scrollTop;
        c.addEventListener('scroll', () => {
            const top = c.scrollTop;
            if (dist(c) < 32) on = true;            // wieder ganz unten -> mitlaufen
            else if (top < lastTop - 1) on = false; // nach oben gescrollt -> stehen lassen
            lastTop = top;
        }, { passive: true });
        c.addEventListener('wheel', (e) => { if (e.deltaY < 0 && c.scrollTop > 0) on = false; }, { passive: true });
        c.addEventListener('keydown', (e) => { if (['PageUp', 'ArrowUp', 'Home'].includes(e.key)) on = false; });
        return c;
    }
    return {
        get on() { bind(); return on; },
        // Neue eigene Nachricht oder Chat geöffnet: wieder unten andocken
        reset() { const c = bind(); on = true; if (c) lastTop = c.scrollTop; },
        // Nur ans Ende springen, wenn der Nutzer unten ist
        pin() { const c = bind(); if (!c || !on) return; c.scrollTop = c.scrollHeight; lastTop = c.scrollTop; }
    };
})();

export const UI = {
    chatContainer: document.getElementById('chat-container'),
    welcomeScreen: document.getElementById('welcome-screen'),

    init: () => {
        UI.chatContainer.addEventListener('click', async (e) => {
            const card = e.target.closest('.artifact-card');
            if (card && card._item) { Artifacts.open(card._item); return; }
            const copyBtn = e.target.closest('.copy-code-btn');
            if (copyBtn) {
                const rawCode = decodeURIComponent(copyBtn.getAttribute('data-code'));
                try {
                    await navigator.clipboard.writeText(rawCode);
                    const originalHTML = copyBtn.innerHTML;
                    copyBtn.innerHTML = `<span class="material-symbols-outlined">check</span> Kopiert!`;
                    copyBtn.classList.add('done');
                    setTimeout(() => { copyBtn.innerHTML = originalHTML; copyBtn.classList.remove('done'); }, 2000);
                } catch (err) { console.error('Fehler beim Kopieren:', err); }
            }
        });
    },

    // Die Helper-Funktion für Code-Highlighting
    applyPostRendering: (content) => {
        content.querySelectorAll('pre code').forEach((block) => {
            hljs.highlightElement(block);
        });
        content.querySelectorAll('img').forEach((img) => {
            if (img.classList.contains('cl-logo') || img.closest('.cw-card, .cc-card, .cc-logo, .ts-logo, .tg-logo, .tool-step, .tool-group')) return; // Konnektor- & Karten-Logos nicht wie Fotos stylen
            img.style.maxWidth = '100%';
            img.style.borderRadius = '8px';
            img.style.marginTop = '12px';
            img.style.border = '1px solid rgba(255,255,255,0.05)';
        });
    },

    // Baut den Inhalt einer KI-Nachricht: Markdown-Abschnitte und Artefakt-Karten
    // Bilder im Chat: passen immer komplett auf den Bildschirm, mit Herunterladen / Öffnen
    _imageTools: (img) => {
        if (img.classList.contains('cl-logo') || img.closest('.img-card, .cw-card, .cc-card, .cc-logo, .ts-logo, .tg-logo, .tool-step, .tool-group')) return;
        const card = document.createElement('figure'); card.className = 'img-card';
        const bar = document.createElement('div'); bar.className = 'img-bar';
        const src = () => img.currentSrc || img.src;
        if (/\/api\/public\/img\//.test(img.getAttribute('src') || '')) {
            const badge = document.createElement('span');
            badge.className = 'img-ai-badge';
            badge.title = 'Dieses Bild wurde mit künstlicher Intelligenz erstellt (Art. 50 EU AI Act).';
            badge.textContent = 'KI-generiert';
            bar.append(badge);
        }
        const mk = (icon, label, fn) => { const b = document.createElement('button'); b.type = 'button'; b.title = label; b.className = 'img-btn'; b.innerHTML = '<span class="material-symbols-outlined"></span><span></span>'; b.children[0].textContent = icon; b.children[1].textContent = label; b.addEventListener('click', fn); return b; };
        bar.append(
            mk('download', 'Herunterladen', async (e) => {
                const btn = e.currentTarget; btn.disabled = true;
                try {
                    const blob = await (await fetch(src())).blob();
                    const ext = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' })[blob.type] || 'png';
                    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'coden-bild-' + Date.now().toString(36) + '.' + ext; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
                } catch (_) { window.open(src(), '_blank', 'noopener'); }
                btn.disabled = false;
            }),
            mk('open_in_new', 'Öffnen', () => window.open(src(), '_blank', 'noopener')),
            mk('content_copy', 'Link kopieren', async (e) => { try { await navigator.clipboard.writeText(src()); const l = e.currentTarget.children[1]; const o = l.textContent; l.textContent = 'Kopiert ✓'; setTimeout(() => { l.textContent = o; }, 1500); } catch (_) {} })
        );
        img.replaceWith(card); card.append(img, bar);
        img.loading = 'lazy'; img.addEventListener('click', () => window.open(src(), '_blank', 'noopener'));
    },

    renderRich: (content, text, msgKey, { final = true } = {}) => {
        const frag = document.createDocumentFragment(); let n = 0, tn = 0; const items = [];
        for (const seg of splitArtifacts(splitSuggestions(text).text)) {
            if (seg.kind === 'text') {
                if (!seg.text.trim()) continue;
                // Interaktive Blöcke (<quiz>, <flashcards>, <steps> …) erst herausnehmen, dann Markdown, dann die Elemente einsetzen
                const { text: md, widgets } = extractWidgets(seg.text, { final });
                const d = document.createElement('div'); d.className = 'md'; d.innerHTML = safeMarkdown(md); enhance(d, msgKey ? `${msgKey}:s${tn}` : '');
                if (widgets.length) hydrateWidgets(d, widgets, richMd, msgKey + ':t' + (tn++));
                frag.appendChild(d);
            } else {
                const item = { ...seg, key: msgKey + ':' + (n++) }; items.push(item);
                const ver = Artifacts.register(item);
                const card = document.createElement('button'); card.type = 'button'; card.className = 'artifact-card' + (item.closed ? '' : ' writing'); card._item = item;
                const ic = document.createElement('span'); ic.className = 'material-symbols-outlined ac-icon'; ic.textContent = ARTIFACT_ICON[item.type] || 'code';
                const tx = document.createElement('span'); tx.className = 'ac-text';
                const t = document.createElement('b'); t.textContent = item.title;
                const sub = document.createElement('small'); sub.textContent = (item.closed ? (item.type === 'code' ? (item.language || 'Code') : (ARTIFACT_LABEL[item.type] || 'Artefakt')) + (ver > 1 ? ' · Version ' + ver : '') + ' · zum Öffnen klicken' : 'Coden schreibt …');
                tx.append(t, sub); card.append(ic, tx);
                frag.appendChild(card);
            }
        }
        content.replaceChildren(frag);
        if (final) enhanceYouTubeLinks(content);
        content.querySelectorAll('.md img:not(.cl-logo)').forEach(UI._imageTools);
        content.querySelectorAll('pre code:not(.hljs)').forEach(b => { try { hljs.highlightElement(b); } catch (_) {} });
        return items;
    },

    _setChatMode: (active) => {
        const main = document.querySelector('.main-content');
        const ws = document.getElementById('welcome-screen');
        const extra = document.getElementById('welcome-extra');
        main?.classList.toggle('has-chat', !!active);
        if (active) {
            if (ws) { ws.classList.add('hidden'); ws.style.display = 'none'; }
            if (extra) extra.classList.add('hidden');
        } else {
            if (ws) { ws.style.display = ''; ws.classList.remove('hidden'); }
            if (extra) extra.classList.remove('hidden');
        }
    },

    _newRow: (isUser) => {
        const chatContainer = document.getElementById('chat-container');
        UI._setChatMode(true);
        const loadingIndicator = document.getElementById('coden-loading-row'); if (loadingIndicator) { clearInterval(loadingIndicator._timer); loadingIndicator.remove(); }
        const row = document.createElement('div'); row.className = `message-row ${isUser ? 'user-message' : 'ai-message'}`;
        const avatar = document.createElement('div'); avatar.className = 'avatar';
        if (!isUser) { const img = document.createElement('img'); img.src = AI_PROFILE_PIC_SRC; img.alt = ''; img.onerror = () => { img.style.display = 'none'; }; avatar.appendChild(img); }
        else {
            const photo = localStorage.getItem('coden_user_photo');
            if (photo && /^(data:image\/|https:)/.test(photo)) { const img = document.createElement('img'); img.src = photo; img.alt = ''; avatar.appendChild(img); }
            else { avatar.classList.add('user-default'); avatar.innerHTML = '<span class="material-symbols-outlined">person</span>'; }
        }
        const content = document.createElement('div'); content.className = 'content';
        row.append(avatar, content); chatContainer.appendChild(row);
        return { row, content, chatContainer };
    },

    _msgCounter: 0,
    busySessions: new Set(),

    appendMessage: (text, isUser, animate = false, extra = {}) => {
        const { content, row } = UI._newRow(isUser);
        if (extra.failed) row.dataset.failed = '1';
        if (isUser) { content.innerHTML = safeMarkdown(text); enhanceYouTubeLinks(content); }
        else {
            const think = thinkSummary(extra.think); const answer = document.createElement('div'); answer.className = 'answer';
            if (think) content.append(think); content.append(answer);
            UI.renderRich(answer, text, 'm' + (++UI._msgCounter));
            if (extra.last && !extra.failed) UI.addSuggestions(row, text);
        }
        UI.scrollToBottom(true);
        return row;
    },

    // Vorschläge für die nächste Frage (wie bei Perplexity): nur unter der letzten Antwort
    addSuggestions: (row, text) => {
        document.querySelectorAll('.followups').forEach(f => f.remove());
        const { items } = splitSuggestions(text); if (!items.length) return;
        const box = document.createElement('div'); box.className = 'followups';
        items.forEach(q => { const b = document.createElement('button'); b.type = 'button'; b.className = 'followup'; b.innerHTML = '<span class="material-symbols-outlined">subdirectory_arrow_right</span><span></span>'; b.lastChild.textContent = q; b.addEventListener('click', () => document.dispatchEvent(new CustomEvent('codenFollowup', { detail: q }))); box.append(b); });
        row.querySelector('.content')?.append(box);
    },

    // Live-Streaming: glättet stoßweise SSE-Chunks per requestAnimationFrame zu einem flüssigen 60fps-Textfluss.
    // Oben die Denk-Anzeige (bleibt nach der Antwort als "Hat 12 s nachgedacht" stehen), darunter die Antwort.
    createStreamingMessage: ({ startedAt } = {}) => {
        const { row, content, chatContainer } = UI._newRow(false);
        const key = 'm' + (++UI._msgCounter);
        row.classList.add('streaming');
        const panel = createThinkPanel({ startedAt }); const answer = document.createElement('div'); answer.className = 'answer';
        const permSlot = document.createElement('div'); permSlot.className = 'inline-perm-slot';
        content.replaceChildren(panel.el, answer, permSlot);
        let target = '', shownLen = 0, raf = 0, lastFrame = 0, started = false, info = null; const opened = new Set();
        // Wächst die Nachricht (Text, Denk-Anzeige, Karten, Bilder), läuft der Chat nur mit, wenn man unten ist
        const grow = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { if (row.isConnected) Follow.pin(); }) : null;
        grow?.observe(content);
        // Neues Artefakt im Text? -> Fenster sofort öffnen und live mitschreiben lassen (wie bei Claude); auf dem Handy nur die Karte
        const autoOpen = (items) => { const it = items[items.length - 1]; if (!it || opened.has(it.key) || window.innerWidth < 900 || !row.isConnected) return; opened.add(it.key); Artifacts.open(it); };
        const nextSliceEnd = (cur, goal, dtMs) => {
            const backlog = goal - cur;
            if (backlog <= 0) return goal;
            // Adaptive Geschwindigkeit: ruhig bei kleinem Puffer, zieht bei großen Bursts nahtlos an
            const stepBase = Math.max(1.5, dtMs / 16.67);
            const chars = Math.max(2, Math.round(stepBase * (2.5 + backlog * 0.14)));
            let next = Math.min(goal, cur + chars);
            // Surrogate-Pairs nicht teilen
            if (next < goal && target.charCodeAt(next - 1) >= 0xD800 && target.charCodeAt(next - 1) <= 0xDBFF) next++;
            // Bei normalem Text möglichst bis zum nächsten Wortende/Leerzeichen gehen (max +5 Zeichen)
            if (next < goal) {
                for (let k = 0; k < 5 && next + k < goal; k++) {
                    const ch = target.charCodeAt(next + k);
                    if (ch === 32 || ch === 10) { next = next + k + 1; break; }
                }
            }
            return Math.min(goal, next);
        };
        const paint = (ts) => {
            raf = 0;
            const dt = lastFrame ? Math.min(64, ts - lastFrame) : 16.67;
            lastFrame = ts;
            if (shownLen > target.length) shownLen = target.length;
            const nextLen = nextSliceEnd(shownLen, target.length, dt);
            if (nextLen !== shownLen || !answer.childNodes.length) {
                shownLen = nextLen;
                autoOpen(UI.renderRich(answer, target.slice(0, shownLen), key, { final: false }));
                Follow.pin();
            }
            if (shownLen < target.length) {
                raf = requestAnimationFrame(paint);
            } else {
                lastFrame = 0;
            }
        };
        const hasProse = (t) => {
            const stripped = String(t || '')
                .replace(/<details\s+class="tool-step[\s\S]*?<\/details>/gi, '')
                .replace(/<div\s+class="tool-step[\s\S]*?<\/div>/gi, '')
                .replace(/<spotifycard\b[\s\S]*?<\/spotifycard>/gi, '')
                .replace(/<ccard\b[\s\S]*?<\/ccard>/gi, '')
                .trim();
            return stripped.length > 0;
        };
        const end = (minSecs = 2) => { if (!info) { info = panel.done(); if (!(info.secs >= minSecs || info.steps.length || info.text)) panel.remove(); } return info; };
        return {
            row, permSlot, attached: () => row.isConnected,
            think: (k) => { if (k?.live) info = null; panel.think(k); },
            step: (s) => { if (s?.live !== false) info = null; panel.step(s); },
            plan: (items) => panel.plan?.(items),
            showComputer: (subTab) => panel.showComputer?.(subTab),
            model: (n) => panel.model(n),
            update(text) {
                target = text;
                if (text.length < shownLen) shownLen = text.length;
                if (!started && text.trim()) {
                    started = true;
                    if (hasProse(text)) end();
                } else if (started && !info && hasProse(text)) {
                    end();
                }
                if (started && !raf) { lastFrame = 0; raf = requestAnimationFrame(paint); }
            },
            finish(text) {
                cancelAnimationFrame(raf); raf = 0; lastFrame = 0;
                target = text; shownLen = text.length;
                row.classList.remove('streaming');
                const i = end();
                if (!text.trim()) { row.remove(); return i; }
                UI.renderRich(answer, text, key);
                UI.addSuggestions(row, text);
                Follow.pin();
                setTimeout(() => grow?.disconnect(), 1500); // Bilder/Karten laden noch kurz nach
                return i;
            },
            fail(msg, actions = []) {
                cancelAnimationFrame(raf); raf = 0; lastFrame = 0; row.classList.remove('streaming'); row.dataset.failed = '1';
                const i = end(1);
                const note = document.createElement('div'); note.className = 'stream-error';
                const tx = document.createElement('div'); tx.textContent = msg; note.appendChild(tx);
                if (Array.isArray(actions) && actions.length) {
                    const bar = document.createElement('div'); bar.className = 'stream-error-actions';
                    actions.forEach(a => {
                        const b = document.createElement('button'); b.type = 'button'; b.className = 'stream-error-btn';
                        b.textContent = a.label;
                        b.addEventListener('click', (e) => { e.stopPropagation(); a.run?.(); });
                        bar.appendChild(b);
                    });
                    note.appendChild(bar);
                }
                answer.appendChild(note);
                return i;
            },
            info: () => info,
            remove() { cancelAnimationFrame(raf); raf = 0; grow?.disconnect(); panel.remove(); row.remove(); }
        };
    },

    // Lade-Anzeige, bevor der Stream startet: lebendiger Orbital-Spark-Loader + Aurora-Welle
    showLoading: (show, modelNameDisplay = 'Coden bereitet deine Antwort vor …') => {
        const chatContainer = document.getElementById('chat-container');
        if (!chatContainer) return;
        const existing = document.getElementById('coden-loading-row');
        if (!show) { if (existing) { clearInterval(existing._timer); existing.remove(); } return; }
        UI._setChatMode(true);
        if (existing) {
            const label = existing.querySelector('.loading-text');
            if (label && label.textContent !== modelNameDisplay) label.textContent = modelNameDisplay;
            if (Follow.on) UI.scrollToBottom();
            return;
        }
        const row = document.createElement('div');
        row.id = 'coden-loading-row';
        row.className = 'loading-row cw-boot-card';

        const shimmer = document.createElement('div');
        shimmer.className = 'cw-shimmer';
        shimmer.setAttribute('aria-hidden', 'true');

        const head = document.createElement('div');
        head.className = 'cw-boot-head';

        const orb = document.createElement('span');
        orb.className = 'cw-orb';
        orb.setAttribute('aria-hidden', 'true');
        orb.innerHTML = '<span class="cw-orb-ring"></span><span class="cw-orb-arc"></span><svg class="cw-orb-star" viewBox="0 0 24 24" width="16" height="16"><path fill="currentColor" d="M12 2L14.4 9.6L22 12L14.4 14.4L12 22L9.6 14.4L2 12L9.6 9.6Z"/></svg>';

        const tx = document.createElement('div');
        tx.className = 'loading-info';
        const label = document.createElement('span');
        label.className = 'loading-text';
        label.textContent = modelNameDisplay;
        const sub = document.createElement('small');
        sub.className = 'loading-sub';
        tx.append(label, sub);

        const timerEl = document.createElement('span');
        timerEl.className = 'think-time';

        head.append(orb, tx, timerEl);

        const wave = document.createElement('div');
        wave.className = 'cw-wave-lines';
        wave.setAttribute('aria-hidden', 'true');
        wave.innerHTML = '<span style="--w:90%"></span><span style="--w:72%"></span><span style="--w:46%"></span>';

        row.append(shimmer, head, wave);

        const PHASES = [
            'Liest deine Nachricht',
            'Prüft Projekt & Kontext',
            'Wählt das passende Modell',
            'Startet die Antwortgenerierung',
            'Formuliert Struktur & Details'
        ];
        const t0 = Date.now();
        const tick = () => {
            const s = Math.round((Date.now() - t0) / 1000);
            sub.textContent = PHASES[Math.min(PHASES.length - 1, Math.floor(s / 2))] + ' …';
            timerEl.textContent = s >= 1 ? `${s} s` : 'jetzt';
        };
        tick();
        row._timer = setInterval(() => { if (!row.isConnected) return clearInterval(row._timer); tick(); }, 1000);
        chatContainer.appendChild(row);
        UI.scrollToBottom(true);
    },

    scrollToBottom: (instant) => {
        Follow.reset();
        UI.chatContainer.scrollTo({ top: UI.chatContainer.scrollHeight, behavior: instant ? 'auto' : 'smooth' });
    },

    renderSidebar: (sessions, activeSessionId) => {
        document.getElementById('sb-ctx-menu')?.remove();
        sessions = sessions.filter(s => !s.temp); // temporäre Chats tauchen nicht im Verlauf auf
        const list = document.querySelector('.sidebar-scroll-area');
        if (!list) return;
        const collapsed = (() => { try { return JSON.parse(localStorage.getItem('coden_sb_collapsed') || '{}'); } catch (_) { return {}; } })();
        const openRowMenu = (sess, btn) => {
            const existing = document.getElementById('sb-ctx-menu');
            const same = existing && existing.dataset.sid === sess.id;
            existing?.remove();
            if (same) return;
            const menu = document.createElement('div');
            menu.id = 'sb-ctx-menu';
            menu.className = 'sb-ctx-menu';
            menu.dataset.sid = sess.id;
            menu.setAttribute('role', 'menu');
            const mk = (ic, label, cls, fn) => {
                const b = document.createElement('button');
                b.type = 'button';
                b.className = 'sb-ctx-item' + (cls ? ' ' + cls : '');
                b.setAttribute('role', 'menuitem');
                b.innerHTML = '<span class="material-symbols-outlined"></span><span></span>';
                b.firstChild.textContent = ic;
                b.lastChild.textContent = label;
                b.addEventListener('click', (e) => { e.stopPropagation(); menu.remove(); fn(); });
                return b;
            };
            menu.append(
                mk(sess.pinned ? 'keep_off' : 'keep', sess.pinned ? 'Lösen' : 'Anheften', '', () => document.dispatchEvent(new CustomEvent('togglePinSession', { detail: sess.id }))),
                Object.assign(document.createElement('div'), { className: 'cm-sep' }),
                mk('delete', 'Chat löschen', 'danger', () => document.dispatchEvent(new CustomEvent('deleteChatSession', { detail: sess.id })))
            );
            document.body.append(menu);
            const r = btn.getBoundingClientRect();
            const vw = window.innerWidth, vh = window.innerHeight, pad = 8, gap = 4;
            menu.style.maxWidth = Math.max(160, vw - pad * 2) + 'px';
            menu.style.maxHeight = Math.max(80, vh - pad * 2) + 'px';
            menu.style.overflowY = 'auto';
            const mw = menu.offsetWidth || 168, mh = menu.offsetHeight || 86;
            const left = Math.max(pad, Math.min(r.right - mw, vw - mw - pad));
            const top = r.bottom + gap + mh > vh - pad ? Math.max(pad, r.top - mh - gap) : r.bottom + gap;
            menu.style.left = Math.round(left) + 'px';
            menu.style.top = Math.round(top) + 'px';
        };
        if (!UI._sbCtxBound) {
            UI._sbCtxBound = true;
            document.addEventListener('click', (e) => { if (!e.target.closest('#sb-ctx-menu, .sb-more-btn')) document.getElementById('sb-ctx-menu')?.remove(); });
            document.addEventListener('keydown', (e) => { if (e.key === 'Escape') document.getElementById('sb-ctx-menu')?.remove(); });
            list.addEventListener('scroll', () => document.getElementById('sb-ctx-menu')?.remove(), { passive: true });
        }
        const section = (key, label, items) => {
            const wrap = document.createElement('div'); wrap.className = 'sb-section' + (collapsed[key] ? ' closed' : '');
            const head = document.createElement('button'); head.className = 'sb-head'; head.type = 'button';
            head.append(document.createTextNode(label), Object.assign(document.createElement('span'), { className: 'material-symbols-outlined', textContent: 'expand_more' }));
            head.addEventListener('click', () => { wrap.classList.toggle('closed'); collapsed[key] = wrap.classList.contains('closed'); try { localStorage.setItem('coden_sb_collapsed', JSON.stringify(collapsed)); } catch (_) {} });
            const body = document.createElement('div'); body.className = 'sb-body';
            items.forEach(sess => {
                const busy = UI.busySessions?.has(sess.id);
                const row = document.createElement('div'); row.className = 'sb-chat' + (sess.id === activeSessionId ? ' active' : '') + (sess.unread ? ' unread' : '') + (busy ? ' busy' : '');
                const ic = Object.assign(document.createElement('span'), { className: 'material-symbols-outlined' + (busy ? ' sb-spin' : ''), textContent: busy ? 'progress_activity' : sess.pinned ? 'keep' : 'chat_bubble' });
                const title = document.createElement('span'); title.className = 'session-title'; title.textContent = sess.title; // Titel stammen von der KI: nur textContent
                const act = document.createElement('span'); act.className = 'sb-actions';
                const more = Object.assign(document.createElement('button'), { className: 'sb-act sb-more-btn', title: 'Chat-Aktionen', type: 'button' });
                more.setAttribute('aria-label', 'Chat-Aktionen');
                more.innerHTML = '<span class="material-symbols-outlined">more_horiz</span>';
                more.addEventListener('click', (e) => { e.stopPropagation(); openRowMenu(sess, more); });
                act.append(more); row.append(ic, title, act);
                row.addEventListener('click', () => document.dispatchEvent(new CustomEvent('loadChatSession', { detail: sess.id })));
                body.appendChild(row);
            });
            wrap.append(head, body); return wrap;
        };
        const pinned = sessions.filter(s => s.pinned), recent = sessions.filter(s => !s.pinned);
        list.replaceChildren(...[pinned.length ? section('pinned', 'Angepinnt', pinned) : null, section('recent', 'Letzte Elemente', recent)].filter(Boolean));
        document.dispatchEvent(new CustomEvent('sessionsRendered', { detail: sessions }));
    },

    resetUI: () => {
        document.dispatchEvent(new CustomEvent('coden:beforeChatReset'));
        Artifacts.reset();
        const messages = UI.chatContainer.querySelectorAll('.message-row');
        messages.forEach(msg => msg.remove());
        const loadingIndicator = document.getElementById('coden-loading-row');
        if (loadingIndicator) { clearInterval(loadingIndicator._timer); loadingIndicator.remove(); }
        UI._setChatMode(false);
    }
};

UI.init();
