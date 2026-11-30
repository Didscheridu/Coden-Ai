// server/websearch.js – Zuverlässige Multi-Quellen-Websuche (Google Search Grounding über @google/genai,
// DuckDuckGo, Bing, Google News RSS, Wikipedia REST, Wikimedia/Openverse Bilder, GitHub).
// Alle URLs sind fest oder gegen SSRF geprüft; jede Quelle hat ein eigenes Zeitlimit.
const { GoogleGenAI } = require('@google/genai');
const Tools = require('./agent-tools');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const today = () => new Intl.DateTimeFormat('de-DE', { dateStyle: 'full', timeZone: 'Europe/Berlin' }).format(new Date());
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", '#x27': "'" };
const decode = (s) => String(s || '').replace(/&(#\d+|#x[0-9a-f]+|[a-z]+\d*);/gi, (m, e) => {
  if (ENT[e.toLowerCase()] != null) return ENT[e.toLowerCase()];
  if (e[0] === '#') {
    const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return Number.isFinite(n) ? String.fromCodePoint(n) : m;
  }
  return m;
});
const strip = (s) => decode(String(s || '').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
const signalOf = (ms, outer) => (outer && AbortSignal.any ? AbortSignal.any([AbortSignal.timeout(ms), outer]) : AbortSignal.timeout(ms));

async function fetchText(url, { method = 'GET', body, headers = {}, ms = 9000, signal } = {}) {
  const r = await fetch(url, {
    method,
    body,
    redirect: 'follow',
    signal: signalOf(ms, signal),
    headers: {
      'User-Agent': UA,
      'Accept-Language': 'de-DE,de;q=0.9,en;q=0.7',
      Accept: 'text/html,application/xhtml+xml,application/json,application/rss+xml;q=0.9,*/*;q=0.8',
      ...headers
    }
  });
  if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status });
  return r.text();
}

const cleanUrl = (u) => {
  try {
    const x = new URL(u);
    return /^https?:$/.test(x.protocol) ? x.toString() : null;
  } catch (_) {
    return null;
  }
};

// ---------- 1. Google-Suche über Gemini (@google/genai + googleSearch Grounding) ----------
// Nutzt aktive Gemini-Modelle (gemini-4-hydrogen primär, gemini-3.1-flash-lite Fallback).
async function google(q, n, signal) {
  const key = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!key || process.env.CODEN_SEARCH_GOOGLE === 'off') return [];

  const envModel = (process.env.CODEN_SEARCH_MODEL || '').trim();
  const candidates = envModel
    ? [envModel, 'gemini-4-hydrogen', 'gemini-3.1-flash-lite']
    : ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
  const models = [...new Set(candidates)];

  const ai = new GoogleGenAI({
    apiKey: key,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build'
      }
    }
  });

  const prompt = `Heute ist ${today()}. Suche bei Google nach: ${q}\nAntworte auf Deutsch in höchstens 8 kurzen Zeilen nur mit den gefundenen Fakten (Datum, Uhrzeit, Gegner, Ergebnis, Zahlen, Namen, Versionen). Wenn du nichts Sicheres findest, sag das.`;

  let response = null;
  let lastErr = null;
  for (const model of models) {
    if (signal?.aborted) throw Object.assign(new Error('abgebrochen'), { name: 'AbortError' });
    try {
      response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }]
        }
      });
      if (response) break;
    } catch (e) {
      let msg = String(e?.message || '');
      for (let depth = 0; depth < 3; depth++) {
        try {
          const parsed = JSON.parse(msg);
          if (parsed?.error?.message) { msg = String(parsed.error.message); continue; }
        } catch (_) {}
        break;
      }
      const cleanErr = Object.assign(new Error(msg || 'Google-Suche fehlgeschlagen'), { status: e?.status });
      lastErr = cleanErr;
      // Bei 404/unsupported nächstes Modell probieren, sonst abbrechen
      if (e?.status === 404 || /not found|unsupported|invalid/i.test(msg)) continue;
      throw cleanErr;
    }
  }
  if (!response) {
    if (lastErr) throw lastErr;
    return [];
  }

  const c = response.candidates?.[0];
  const answer = String(response.text || (c?.content?.parts || []).map(p => p.text || '').join('') || '').trim();
  const chunks = (c?.groundingMetadata?.groundingChunks || []).map(x => x.web).filter(w => w && w.uri);
  if (!chunks.length) return [];

  // Weiterleitungs-Links (vertexaisearch…/grounding-api-redirect/…) parallel auflösen
  const real = await Promise.all(chunks.slice(0, n).map(async (w) => {
    if (!/vertexaisearch|grounding-api-redirect/i.test(w.uri)) return cleanUrl(w.uri) || w.uri;
    try {
      const h = await fetch(w.uri, {
        method: 'GET',
        redirect: 'manual',
        signal: signalOf(3500, signal),
        headers: { 'User-Agent': UA }
      });
      const loc = h.headers.get('location');
      return cleanUrl(loc) || w.uri;
    } catch (_) {
      return w.uri;
    }
  }));

  const out = [];
  const seen = new Set();
  chunks.slice(0, n).forEach((w, i) => {
    const url = real[i];
    if (!url || seen.has(url)) return;
    seen.add(url);
    let host = '';
    try { host = new URL(url).hostname.replace(/^www\./, ''); } catch (_) {}
    out.push({ title: w.title || host || url, url, snippet: '', source: 'google' });
  });
  if (answer) {
    out.unshift({
      title: `Google-Suche: ${q}`.slice(0, 120),
      url: 'https://www.google.com/search?' + new URLSearchParams({ q, hl: 'de' }),
      snippet: answer.slice(0, 1200),
      text: answer.slice(0, 2500),
      summary: true,
      source: 'google'
    });
  }
  return out;
}

// ---------- 2. DuckDuckGo (HTML, Lite & Instant Answer JSON) ----------
const isBlocked = (html) => /anomaly-modal|challenge-form|bots use DuckDuckGo|unusual traffic|Please complete the following challenge/i.test(html);
function ddgLink(href) {
  let link = decode(href);
  const u = link.match(/[?&]uddg=([^&]+)/);
  if (u) {
    try { link = decodeURIComponent(u[1]); } catch (_) {}
  }
  if (link.startsWith('//')) link = 'https:' + link;
  return /duckduckgo\.com\/(y\.js|l\/\?)/.test(link) ? null : cleanUrl(link);
}

async function ddg(q, n, signal) {
  try {
    const a = await Tools.ddgResults(q);
    if (a.length) return a.slice(0, n).map(x => ({ ...x, source: 'ddg' }));
  } catch (e) {
    if (signal?.aborted) throw e;
  }
  const out = [];
  try {
    const html = await fetchText('https://html.duckduckgo.com/html/', {
      method: 'POST',
      body: new URLSearchParams({ q, kl: 'de-de' }).toString(),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Referer: 'https://html.duckduckgo.com/' },
      signal
    });
    if (!isBlocked(html)) {
      const parts = html.split(/(?=<a[^>]+class="result__a")/).filter(p => /class="result__a"/.test(p));
      for (const part of parts) {
        const a = part.match(/<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
        if (!a) continue;
        const sn = part.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/(?:a|div|td)>/);
        const url = ddgLink(a[1]);
        if (url && out.length < n) out.push({ title: strip(a[2]), url, snippet: strip(sn ? sn[1] : ''), source: 'ddg' });
      }
    }
  } catch (e) {
    if (signal?.aborted) throw e;
  }
  if (out.length) return out;
  try {
    const html = await fetchText('https://lite.duckduckgo.com/lite/?' + new URLSearchParams({ q, kl: 'de-de' }), { signal });
    if (!isBlocked(html)) {
      const links = [...html.matchAll(/<a[^>]+href="([^"]+)"[^>]*class=['"]result-link['"][^>]*>([\s\S]*?)<\/a>/g)];
      const snips = [...html.matchAll(/<td[^>]*class=['"]result-snippet['"][^>]*>([\s\S]*?)<\/td>/g)].map(x => strip(x[1]));
      links.forEach((m, i) => {
        const url = ddgLink(m[1]);
        if (url && out.length < n) out.push({ title: strip(m[2]), url, snippet: snips[i] || '', source: 'ddg' });
      });
    }
  } catch (e) {
    if (signal?.aborted) throw e;
  }
  if (out.length) return out;

  // DuckDuckGo Instant Answer API Fallback (JSON, kaum Bot-Sperren)
  try {
    const j = JSON.parse(await fetchText('https://api.duckduckgo.com/?' + new URLSearchParams({ q, format: 'json', no_html: '1', skip_disambig: '1' }), { ms: 6000, signal }));
    if (j.AbstractURL && j.AbstractText) {
      out.push({ title: j.Heading || q, url: cleanUrl(j.AbstractURL), snippet: j.AbstractText, source: 'ddg-ia' });
    }
    for (const t of (j.RelatedTopics || []).slice(0, n)) {
      const item = t.FirstURL ? t : (Array.isArray(t.Topics) ? t.Topics[0] : null);
      if (item?.FirstURL && item?.Text && out.length < n) {
        const url = cleanUrl(item.FirstURL);
        if (url) out.push({ title: item.Text.split(' - ')[0].slice(0, 110), url, snippet: item.Text.slice(0, 280), source: 'ddg-ia' });
      }
    }
  } catch (_) {}
  return out.filter(x => x.url);
}

// ---------- 3. Bing ----------
function bingLink(href) {
  const h = decode(href);
  const u = h.match(/[?&]u=a1([^&]+)/);
  if (u) {
    try { return cleanUrl(Buffer.from(u[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')); } catch (_) { return null; }
  }
  return cleanUrl(h);
}
async function bing(q, n, signal) {
  const html = await fetchText('https://www.bing.com/search?' + new URLSearchParams({ q, setlang: 'de', cc: 'DE', mkt: 'de-DE' }), {
    signal,
    headers: { Cookie: 'SRCHHPGUSR=ADLT=MODERATE' }
  });
  const out = [];
  for (const block of html.split(/<li class="b_algo"/).slice(1)) {
    const a = block.match(/<h2[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!a) continue;
    const url = bingLink(a[1]);
    if (!url || /bing\.com\//.test(url)) continue;
    const p = block.match(/<p[^>]*>([\s\S]*?)<\/p>/) || block.match(/class="b_caption"[^>]*>([\s\S]*?)<\/div>/);
    out.push({ title: strip(a[2]), url, snippet: strip(p ? p[1] : '').slice(0, 400), source: 'bing' });
    if (out.length >= n) break;
  }
  return out;
}

// ---------- 4. Google News (RSS) ----------
async function news(q, n, signal) {
  const xml = await fetchText('https://news.google.com/rss/search?' + new URLSearchParams({ q, hl: 'de', gl: 'DE', ceid: 'DE:de' }), { signal, ms: 7000 });
  const out = [];
  for (const it of xml.split('<item>').slice(1)) {
    const get = (tag) => {
      const m = it.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`));
      return m ? decode(m[1].replace(/^<!\[CDATA\[|\]\]>$/g, '')).trim() : '';
    };
    const url = cleanUrl(get('link'));
    if (!url) continue;
    const date = get('pubDate');
    const src = get('source');
    let when = '';
    try {
      when = date ? new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Berlin' }).format(new Date(date)) : '';
    } catch (_) {}
    out.push({
      title: strip(get('title')),
      url,
      snippet: [src, when].filter(Boolean).join(' · '),
      publisher: src || '',
      publishedAt: when || '',
      source: 'news'
    });
    if (out.length >= n) break;
  }
  return out;
}

// ---------- 5. Wikipedia (DE + EN Fallback + Summary) ----------
async function wikipedia(q, n, signal) {
  const j = JSON.parse(await fetchText('https://de.wikipedia.org/w/api.php?' + new URLSearchParams({
    action: 'query', list: 'search', srsearch: q, format: 'json', srlimit: String(Math.min(n, 5)), utf8: '1'
  }), { signal, ms: 6500 }));
  const items = (j.query?.search || []).map(s => ({
    title: s.title,
    url: 'https://de.wikipedia.org/wiki/' + encodeURIComponent(s.title.replace(/ /g, '_')),
    snippet: strip(s.snippet),
    source: 'wikipedia'
  }));
  if (items.length) return items;
  // Englischer Fallback für Fachbegriffe / Software / internationale Themen
  try {
    const en = JSON.parse(await fetchText('https://en.wikipedia.org/w/api.php?' + new URLSearchParams({
      action: 'query', list: 'search', srsearch: q, format: 'json', srlimit: String(Math.min(n, 3)), utf8: '1'
    }), { signal, ms: 5500 }));
    return (en.query?.search || []).map(s => ({
      title: s.title,
      url: 'https://en.wikipedia.org/wiki/' + encodeURIComponent(s.title.replace(/ /g, '_')),
      snippet: strip(s.snippet),
      source: 'wikipedia'
    }));
  } catch (_) {
    return [];
  }
}

// ---------- 6. GitHub-Suche für Entwickler-Fragen ----------
async function githubRepos(q, n, signal) {
  const cleanQ = q.replace(/\b(github|repo|repository)\b/gi, '').trim() || q;
  const j = JSON.parse(await fetchText('https://api.github.com/search/repositories?' + new URLSearchParams({
    q: cleanQ, sort: 'stars', order: 'desc', per_page: String(Math.min(n, 5))
  }), { signal, ms: 6000, headers: { Accept: 'application/vnd.github+json' } }));
  return (j.items || []).map(r => ({
    title: `${r.full_name} (★ ${r.stargazers_count})`,
    url: cleanUrl(r.html_url),
    snippet: [r.description, r.language, r.homepage].filter(Boolean).join(' · ').slice(0, 300),
    source: 'github'
  })).filter(x => x.url);
}

// ---------- 7. Bildersuche (Wikimedia Commons + Wikipedia Thumbnails) ----------
const IMG_STOP = /^(aktuell|aktuelles|heute|morgen|gestern|wetter|news|nachrichten|was|ist|sind|wie|wer|wo|wann|der|die|das|ein|eine|und|oder|für|von|mit|über|in|im|am|an|auf|zu|zum|zur|202\d)$/i;
function imageKeyword(q) {
  const words = String(q || '').replace(/[^\p{L}\p{N}\s-]/gu, ' ').split(/\s+/).filter(Boolean);
  const kept = words.filter(w => w.length >= 3 && !IMG_STOP.test(w));
  return (kept.length ? kept : words).slice(0, 3).join(' ');
}

async function imageSearch(q, n = 8, signal) {
  const images = [];
  const seen = new Set();
  const wikiHeaders = { 'User-Agent': 'CodenAI/1.0 (https://coden.app; websearch)' };
  const pushImg = (item) => {
    const url = cleanUrl(item?.url);
    const thumb = cleanUrl(item?.thumb || item?.url);
    if (!url || !thumb || seen.has(thumb)) return;
    if (/\.(svg|pdf|ogg|ogv|webm|mp4|djvu|tif|tiff)(\?|$)/i.test(thumb)) return;
    seen.add(thumb);
    images.push({
      title: String(item.title || '').replace(/^File:/i, '').replace(/\.[^.]+$/, '').slice(0, 100),
      url,
      thumb,
      pageUrl: cleanUrl(item.pageUrl) || url,
      sourceUrl: cleanUrl(item.pageUrl) || url,
      source: item.source || 'Wikimedia'
    });
  };

  const kw = imageKeyword(q) || q;
  await Promise.allSettled([
    (async () => {
      const j = JSON.parse(await fetchText('https://commons.wikimedia.org/w/api.php?' + new URLSearchParams({
        action: 'query',
        generator: 'search',
        gsrsearch: `${kw} filetype:bitmap`,
        gsrnamespace: '6',
        gsrlimit: String(Math.min(n + 4, 12)),
        prop: 'imageinfo',
        iiprop: 'url',
        iiurlwidth: '480',
        format: 'json',
        origin: '*'
      }), { signal, ms: 6000, headers: wikiHeaders }));
      const pages = Object.values(j.query?.pages || {});
      for (const p of pages) {
        const info = p.imageinfo?.[0];
        if (!info) continue;
        pushImg({
          title: p.title,
          url: info.url,
          thumb: info.thumburl || info.url,
          pageUrl: info.descriptionurl || info.url,
          source: 'Wikimedia Commons'
        });
      }
    })(),
    (async () => {
      const j = JSON.parse(await fetchText('https://de.wikipedia.org/w/api.php?' + new URLSearchParams({
        action: 'query',
        generator: 'search',
        gsrsearch: kw,
        gsrlimit: '6',
        prop: 'pageimages|info',
        piprop: 'thumbnail',
        pithumbsize: '480',
        inprop: 'url',
        format: 'json'
      }), { signal, ms: 5500, headers: wikiHeaders }));
      for (const p of Object.values(j.query?.pages || {})) {
        if (!p.thumbnail?.source) continue;
        pushImg({
          title: p.title,
          url: p.thumbnail.source,
          thumb: p.thumbnail.source,
          pageUrl: p.fullurl || ('https://de.wikipedia.org/wiki/' + encodeURIComponent(p.title.replace(/ /g, '_'))),
          source: 'Wikipedia'
        });
      }
    })()
  ]);

  return images.slice(0, n);
}

// ---------- 8. Sofort-Antwort / Knowledge Box (Wikipedia REST Summary) ----------
async function instantKnowledge(q, signal) {
  try {
    const searchJson = JSON.parse(await fetchText('https://de.wikipedia.org/w/api.php?' + new URLSearchParams({
      action: 'query', list: 'search', srsearch: q, format: 'json', srlimit: '1', utf8: '1'
    }), { signal, ms: 4500 }));
    const hit = searchJson.query?.search?.[0];
    if (!hit?.title) return null;
    const sum = JSON.parse(await fetchText('https://de.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(hit.title.replace(/ /g, '_')), { signal, ms: 4500 }));
    if (!sum?.extract || sum.type === 'disambiguation') return null;
    return {
      kind: 'wiki',
      title: sum.title || hit.title,
      subtitle: sum.description || 'Wikipedia',
      text: String(sum.extract || '').slice(0, 600),
      url: sum.content_urls?.desktop?.page || ('https://de.wikipedia.org/wiki/' + encodeURIComponent(hit.title.replace(/ /g, '_'))),
      image: cleanUrl(sum.thumbnail?.source) || ''
    };
  } catch (_) {
    return null;
  }
}

const ENGINES = { google, ddg, bing, news, wikipedia, github: githubRepos };
const ORDER = ['google', 'ddg', 'bing', 'news', 'wikipedia'];
const NEWSY = /aktuell|heute|gestern|morgen|news|nachricht|neueste|spielplan|ergebnis|tabelle|spiel|liga|wahl|wetter|kurs|preis|202\d|live|termin/i;
const DEVY = /github|repo|repository|npm|react|typescript|python|library|framework|open source|sdk|api/i;

// Gratis-Suche: Quellen der Reihe nach, bis genug Treffer da sind. Rückgabe { results, via, tried }
async function freeSearch(q, n = 8, signal, onWarn, { min = 4 } = {}) {
  const all = [];
  const seen = new Set();
  const via = [];
  const tried = [];
  const want = Math.min(n, Math.max(1, min));
  const enough = () => all.length >= want || (want <= 4 && all[0]?.summary && all.length >= 3);
  let order = NEWSY.test(q) ? ORDER.slice() : ORDER.filter(e => e !== 'news').concat('news');
  if (DEVY.test(q)) order.splice(1, 0, 'github');

  for (const id of order) {
    if (enough()) break;
    tried.push(id);
    try {
      const list = await ENGINES[id](q, n, signal);
      let added = 0;
      for (const r of list || []) {
        if (!r?.url || seen.has(r.url) || all.length >= n) continue;
        seen.add(r.url);
        all.push(r);
        added++;
      }
      if (added) via.push(id);
    } catch (e) {
      if (signal?.aborted) throw e;
      onWarn?.(`${id}: ${String(e.message).slice(0, 120)}`);
    }
  }
  return { results: all, via: via.join('+') || 'none', tried };
}

// Reiche Live-Suche: Web-Ergebnisse + Bilder + News + Knowledge-Box parallel
async function richSearch(q, { n = 8, signal, onWarn, min = 5, includeImages = true, includeNews = true } = {}) {
  const t0 = Date.now();
  const [webRes, imgRes, newsRes, knowRes] = await Promise.allSettled([
    freeSearch(q, n, signal, onWarn, { min }),
    includeImages ? imageSearch(q, 8, signal) : Promise.resolve([]),
    includeNews ? news(q, 6, signal) : Promise.resolve([]),
    instantKnowledge(q, signal)
  ]);

  const web = webRes.status === 'fulfilled' ? webRes.value : { results: [], via: 'none', tried: [] };
  const images = imgRes.status === 'fulfilled' ? imgRes.value : [];
  const newsItems = newsRes.status === 'fulfilled' ? newsRes.value : [];
  const instantAnswer = knowRes.status === 'fulfilled' ? knowRes.value : null;
  const summaryItem = web.results.find(r => r.summary && r.text);

  return {
    query: q,
    summary: summaryItem?.text || '',
    results: web.results,
    images,
    news: newsItems,
    instantAnswer,
    via: web.via,
    tried: web.tried,
    timingMs: Date.now() - t0
  };
}

module.exports = {
  freeSearch,
  richSearch,
  imageSearch,
  instantKnowledge,
  ENGINES,
  _parse: { bingLink, ddgLink, strip, decode }
};
