// server/browser.js – Vollwertiger Coden Visual-Proxy-Browser & Research-Browser:
// Lädt echte Webseiten sicher auf dem Server (SSRF-Schutz, DNS- & Redirect-Prüfung, HTML/Produkt-Parser),
// bereitet sie visuell über einen gesicherten Visual-Proxy (inkl. Asset-Proxy & Link-Navigationsbrücke) auf
// und liefert sauberes Reader-HTML sowie GitHub-Repo-Erkennung.
const crypto = require('crypto');
const dns = require('dns');
try { dns.setDefaultResultOrder('ipv4first'); } catch (_) {}
const net = require('net');
const http = require('http');
const https = require('https');
const express = require('express');
const { rateLimit } = require('./rateLimit');
const { wrapRouter } = require('./util');
const { isPrivateIp } = require('./mcp');

const ALLOW_PRIVATE = () => process.env.BROWSER_ALLOW_PRIVATE === '1' || process.env.MCP_ALLOW_PRIVATE === '1';
const MAX_BODY = 4 * 1024 * 1024;
const MAX_ASSET = 5 * 1024 * 1024;
const TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 5;

// Kurzlebige HMAC-Signatur für Asset-/Visual-Proxy-Anfragen aus dem Sandbox-Iframe (kein Firebase-JWT in URLs)
const PROXY_SECRET = process.env.CODEN_PROXY_SECRET || crypto.randomBytes(32).toString('hex');
function createProxyToken(uid) {
  const exp = Date.now() + 20 * 60 * 1000;
  const payload = `${String(uid || 'anon')}.${exp}`;
  const sig = crypto.createHmac('sha256', PROXY_SECRET).update(payload).digest('base64url');
  return `${Buffer.from(payload, 'utf8').toString('base64url')}.${sig}`;
}
function verifyProxyToken(tok) {
  try {
    const [b64, sig] = String(tok || '').split('.');
    if (!b64 || !sig) return null;
    const payload = Buffer.from(b64, 'base64url').toString('utf8');
    const expected = crypto.createHmac('sha256', PROXY_SECRET).update(payload).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const dot = payload.lastIndexOf('.');
    const uid = payload.slice(0, dot);
    const exp = Number(payload.slice(dot + 1));
    if (!Number.isFinite(exp) || Date.now() > exp) return null;
    return { uid };
  } catch (_) {
    return null;
  }
}

const httpErr = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });

// Cloud-Metadaten (169.254.x.x, fd00:ec2::254, metadata.google.internal …) sind IMMER gesperrt.
const METADATA_HOSTS = new Set(['metadata.google.internal', 'metadata', 'metadata.azure.internal', 'instance-data', 'instance-data.ec2.internal']);
function isMetadataIp(ip) {
  const l = String(ip || '').toLowerCase().replace(/^\[|\]$/g, '');
  const v4 = l.match(/^(?:::ffff:)?(\d+)\.(\d+)\.\d+\.\d+$/);
  if (v4) return Number(v4[1]) === 169 && Number(v4[2]) === 254;
  return /^fe[89ab]/.test(l) || l === 'fd00:ec2::254';
}

function guardedLookup(hostname, opts, cb) {
  if (typeof opts === 'function') { cb = opts; opts = {}; }
  dns.lookup(hostname, { ...opts, all: true }, (err, addrs) => {
    if (err) return cb(err);
    if (addrs.some(a => isMetadataIp(a.address)) || (!ALLOW_PRIVATE() && addrs.some(a => isPrivateIp(a.address)))) {
      return cb(Object.assign(new Error('Interne oder private Adressen sind aus Sicherheitsgründen blockiert.'), { code: 'EBLOCKED' }));
    }
    if (opts.all) return cb(null, addrs);
    cb(null, addrs[0].address, addrs[0].family);
  });
}

function validateBrowserUrl(raw) {
  let u;
  try {
    const s = String(raw || '').trim();
    const withProto = /^https?:\/\//i.test(s) ? s : (/^[a-z0-9.-]+\.[a-z]{2,}/i.test(s) ? 'https://' + s : s);
    u = new URL(withProto);
  } catch (_) {
    throw httpErr(400, 'Die angegebene Webadresse ist ungültig.');
  }
  if (u.username || u.password) throw httpErr(400, 'Zugangsdaten in der URL sind nicht erlaubt.');
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw httpErr(400, 'Nur http- und https-Adressen werden unterstützt.');
  const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (METADATA_HOSTS.has(host) || (net.isIP(host) && isMetadataIp(host))) {
    throw httpErr(400, 'Interne Cloud-Adressen sind im Research-Browser blockiert.');
  }
  if (!ALLOW_PRIVATE()) {
    if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || (!host.includes('.') && !net.isIP(host))) {
      throw httpErr(400, 'Lokale oder interne Adressen sind im Research-Browser blockiert.');
    }
    if (net.isIP(host) && isPrivateIp(host)) {
      throw httpErr(400, 'Private IP-Adressen sind im Research-Browser blockiert.');
    }
  }
  return u;
}

function fetchRaw(u, { method = 'GET', headers = {}, body = null, timeout = TIMEOUT_MS, maxBody = MAX_BODY, binary = false } = {}) {
  return new Promise((resolve, reject) => {
    const lib = u.protocol === 'http:' ? http : https;
    const isWikimedia = /(?:^|\.)(?:wikipedia|wikimedia|wiktionary|wikiquote|wikibooks|wikisource|wikinews|wikiversity|wikidata)\.org$/i.test(u.hostname);
    const defaultUa = isWikimedia
      ? 'CodenBrowser/1.0 (https://coden.app; educational-browser)'
      : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
    const req = lib.request(u, {
      method,
      headers: {
        'User-Agent': defaultUa,
        Accept: binary ? '*/*' : 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'de-DE,de;q=0.9,en;q=0.7',
        ...headers,
        ...(body ? { 'Content-Length': Buffer.byteLength(body) } : {})
      },
      lookup: guardedLookup,
      timeout
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return resolve({ redirect: res.headers.location, status: res.statusCode, headers: res.headers, text: '', buffer: Buffer.alloc(0) });
      }
      const chunks = [];
      let size = 0;
      res.on('data', (c) => {
        size += c.length;
        if (size > maxBody) { req.destroy(httpErr(502, 'Die Webseite oder Datei ist zu groß zum Laden.')); return; }
        chunks.push(c);
      });
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        let text = '';
        if (!binary) {
          const ct = String(res.headers['content-type'] || '').toLowerCase();
          const latin = /charset\s*=\s*(?:iso-8859-1|latin1|windows-1252)/i.test(ct);
          text = buf.toString(latin ? 'latin1' : 'utf8');
        }
        resolve({ status: res.statusCode, headers: res.headers, buffer: buf, text });
      });
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(httpErr(504, 'Die Webseite antwortet nicht (Zeitüberschreitung).')));
    req.on('error', (e) => reject(e.status ? e : e.code === 'EBLOCKED' ? httpErr(400, e.message) : httpErr(502, 'Verbindung fehlgeschlagen: ' + (e.code || e.message))));
    if (body) req.write(body);
    req.end();
  });
}

async function fetchWithRedirects(rawUrl, opts = {}) {
  let cur = validateBrowserUrl(rawUrl);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await fetchRaw(cur, hop === 0 ? opts : { method: 'GET', timeout: opts.timeout, maxBody: opts.maxBody, binary: opts.binary });
    if (res.redirect) {
      if (hop === MAX_REDIRECTS) throw httpErr(502, 'Zu viele Weiterleitungen.');
      cur = validateBrowserUrl(new URL(res.redirect, cur).toString());
      continue;
    }
    return { ...res, finalUrl: cur.toString() };
  }
  throw httpErr(502, 'Zu viele Weiterleitungen.');
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ', euro: '€', auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß', ndash: '–', mdash: '—' };
function decodeEntities(s) {
  return String(s || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => { try { return String.fromCodePoint(parseInt(h, 16)); } catch (_) { return ''; } })
    .replace(/&#(\d+);/g, (_, d) => { try { return String.fromCodePoint(parseInt(d, 10)); } catch (_) { return ''; } })
    .replace(/&([a-zA-Z0-9#]+);/g, (m, k) => (Object.prototype.hasOwnProperty.call(ENT, k) ? ENT[k] : m));
}
const stripTags = (html) => decodeEntities(String(html || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const attrOf = (attrs, name) => {
  const m = String(attrs || '').match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return decodeEntities(m ? (m[1] ?? m[2] ?? m[3] ?? '') : '').trim();
};

function safeResolveHref(href, baseUrl) {
  const raw = String(href || '').trim();
  if (!raw || raw.startsWith('#') || /^(?:javascript|data|vbscript|mailto|tel):/i.test(raw)) return '';
  try {
    const u = new URL(raw, baseUrl);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    return u.toString();
  } catch (_) {
    return '';
  }
}

function detectGithubRepo(urlStr) {
  try {
    const u = new URL(urlStr);
    if (!/^(?:www\.)?github\.com$/i.test(u.hostname)) return null;
    const segs = u.pathname.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
    if (segs.length < 2) return null;
    const blocked = new Set(['features', 'marketplace', 'explore', 'topics', 'trending', 'collections', 'events', 'sponsors', 'settings', 'notifications', 'search', 'login', 'signup', 'about', 'pricing', 'orgs']);
    if (blocked.has(segs[0].toLowerCase())) return null;
    if (!/^[\w.-]+$/.test(segs[0]) || !/^[\w.-]+$/.test(segs[1])) return null;
    return { owner: segs[0], repo: segs[1].replace(/\.git$/i, ''), fullName: `${segs[0]}/${segs[1].replace(/\.git$/i, '')}` };
  } catch (_) {
    return null;
  }
}

function extractProducts(html, baseUrl) {
  const products = [];
  const seen = new Set();
  const push = (p) => {
    const title = String(p.title || '').replace(/\s+/g, ' ').trim().slice(0, 180);
    if (!title || title.length < 3) return;
    const url = p.url ? safeResolveHref(p.url, baseUrl) : '';
    const key = title.toLowerCase() + '|' + url;
    if (seen.has(key)) return;
    seen.add(key);
    products.push({
      title,
      price: String(p.price || '').replace(/\s+/g, ' ').trim().slice(0, 40),
      rating: String(p.rating || '').replace(/\s+/g, ' ').trim().slice(0, 40),
      url: url || baseUrl,
      image: p.image ? safeResolveHref(p.image, baseUrl) : ''
    });
  };

  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const parsed = JSON.parse(m[1].trim());
      const list = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.itemListElement) ? parsed.itemListElement.map(x => x.item || x) : [parsed]);
      for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        const type = String(item['@type'] || '').toLowerCase();
        if (type.includes('product') || item.offers) {
          const offer = Array.isArray(item.offers) ? item.offers[0] : item.offers;
          const priceVal = offer?.price != null ? `${offer.price}${offer.priceCurrency === 'EUR' ? ' €' : offer.priceCurrency ? ' ' + offer.priceCurrency : ''}` : '';
          const img = Array.isArray(item.image) ? item.image[0] : (item.image?.url || item.image || '');
          const rating = item.aggregateRating?.ratingValue ? `${item.aggregateRating.ratingValue} ★` : '';
          push({ title: item.name, price: priceVal, rating, url: item.url, image: typeof img === 'string' ? img : '' });
        }
      }
    } catch (_) {}
  }

  const cards = html.split(/data-component-type=["']s-search-result["']/i);
  if (cards.length > 1) {
    for (let i = 1; i < Math.min(cards.length, 15); i++) {
      const chunk = cards[i].slice(0, 14_000);
      const titleMatch = chunk.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
      const linkMatch = chunk.match(/<a\b[^>]*href=["']([^"']*\/dp\/[^"']+|[^"']+)["'][^>]*>/i);
      const priceMatch = chunk.match(/class=["'][^"']*a-offscreen[^"']*["'][^>]*>([^<]+)</i)
        || chunk.match(/class=["'][^"']*a-price-whole[^"']*["'][^>]*>([^<]+)<[\s\S]{0,200}?a-price-fraction[^>]*>([^<]+)</i);
      const price = priceMatch ? (priceMatch[2] ? `${priceMatch[1]},${priceMatch[2]} €` : stripTags(priceMatch[1])) : '';
      const rateMatch = chunk.match(/([0-9],[0-9]|[0-9]\.[0-9])\s*(?:von 5 Sternen|out of 5 stars)/i);
      const imgMatch = chunk.match(/<img\b[^>]*class=["'][^"']*s-image[^"']*["'][^>]*src=["']([^"']+)["']/i);
      push({
        title: titleMatch ? stripTags(titleMatch[1]) : '',
        price,
        rating: rateMatch ? `${rateMatch[1]} ★` : '',
        url: linkMatch ? decodeEntities(linkMatch[1]) : '',
        image: imgMatch ? decodeEntities(imgMatch[1]) : ''
      });
    }
  }

  if (!products.length && /duckduckgo\.com/i.test(baseUrl)) {
    for (const m of html.matchAll(/<a[^>]*class=["'][^"']*result__a[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
      let href = decodeEntities(m[1]);
      const uddg = href.match(/[?&]uddg=([^&]+)/);
      if (uddg) { try { href = decodeURIComponent(uddg[1]); } catch (_) {} }
      push({ title: stripTags(m[2]), price: '', rating: '', url: href });
      if (products.length >= 8) break;
    }
  }

  return products.slice(0, 12);
}

function isEmbeddable(headers = {}) {
  const xfo = String(headers['x-frame-options'] || '').toLowerCase();
  if (xfo.includes('deny') || xfo.includes('sameorigin')) return false;
  const csp = String(headers['content-security-policy'] || '').toLowerCase();
  const fa = csp.match(/frame-ancestors([^;]*)/);
  if (fa && !/(^|\s)\*(\s|$)/.test(fa[1])) return false;
  return true;
}

// ---------- Visual-Proxy HTML & CSS Rewriter ----------
function assetProxyUrl(raw, baseUrl, pt, appOrigin = '') {
  const resolved = safeResolveHref(raw, baseUrl);
  if (!resolved) return '';
  const origin = String(appOrigin || '').replace(/\/+$/, '');
  return `${origin}/api/browser/asset?url=${encodeURIComponent(resolved)}&pt=${encodeURIComponent(pt)}`;
}

function rewriteCssUrls(cssText, cssBaseUrl, pt, appOrigin = '') {
  return String(cssText || '')
    .replace(/@import\s+(?:url\(\s*)?['"]?([^'")\s]+)['"]?\s*\)?/gi, (m, ref) => {
      if (/^(?:data:|#)/i.test(ref)) return m;
      const p = assetProxyUrl(ref, cssBaseUrl, pt, appOrigin);
      return p ? `@import url("${p}")` : '';
    })
    .replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (m, _q, ref) => {
      const trimmed = String(ref || '').trim();
      if (!trimmed || /^(?:data:|#|blob:)/i.test(trimmed)) return m;
      const p = assetProxyUrl(trimmed, cssBaseUrl, pt, appOrigin);
      return p ? `url("${p}")` : m;
    });
}

function rewriteSrcset(srcset, baseUrl, pt, appOrigin = '') {
  return String(srcset || '').split(',').map(part => {
    const segs = part.trim().split(/\s+/);
    if (!segs[0]) return part;
    const p = assetProxyUrl(segs[0], baseUrl, pt, appOrigin);
    return p ? [p, ...segs.slice(1)].join(' ') : part;
  }).join(', ');
}

function rewriteHtmlForVisualProxy(rawHtml, finalUrl, pt, appOrigin = '') {
  let html = String(rawHtml || '');
  // Lazy-loaded Bilder/Styles aus <noscript> vor dem Skript-Strip retten (wie Chrome mit aktiviertem Media-Rendering)
  html = html.replace(/<noscript\b[^>]*>([\s\S]*?)<\/noscript>/gi, (m, inner) => {
    return /<(?:img|link|style|picture|source)\b/i.test(inner) ? inner : '';
  });
  // Skripte, CSP/Refresh-Meta-Tags, Iframes und Inline-Event-Handler entfernen (sicheres visuelles Rendering)
  html = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<script\b[^>]*\/?>/gi, '')
    .replace(/<meta\b[^>]*http-equiv\s*=\s*["']?(?:content-security-policy|x-frame-options|refresh)["']?[^>]*>/gi, '')
    .replace(/<base\b[^>]*>/gi, '')
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '')
    .replace(/\b(href|action)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1="#"');

  // CSS-Links umschreiben (inkl. async media="print" onload="this.media='all'" & preload as="style")
  html = html.replace(/<link\b([^>]*)>/gi, (m, attrs) => {
    const rel = attrOf(attrs, 'rel').toLowerCase();
    const asAttr = attrOf(attrs, 'as').toLowerCase();
    const href = attrOf(attrs, 'href');
    if (!href) return m;
    const isStyle = rel.includes('stylesheet') || (rel.includes('preload') && asAttr === 'style');
    const isMediaOrIcon = rel.includes('icon') || (rel.includes('preload') && (asAttr === 'image' || asAttr === 'font'));
    if (isStyle || isMediaOrIcon) {
      const p = assetProxyUrl(href, finalUrl, pt, appOrigin);
      if (!p) return '';
      let next = attrs
        .replace(/\bhref\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i, `href="${p}"`)
        .replace(/\b(?:integrity|crossorigin|nonce)\s*(?:=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?/gi, '')
        .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
      if (isStyle) {
        if (rel.includes('preload')) next = next.replace(/\brel\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i, 'rel="stylesheet"');
        if (/\bmedia\s*=\s*["']?print["']?/i.test(next)) next = next.replace(/\bmedia\s*=\s*["']?print["']?/i, 'media="all"');
      }
      return `<link${next}>`;
    }
    if (rel.includes('preload') || rel.includes('modulepreload')) return '';
    return m;
  });

  // Übrige Inline-Event-Handler entfernen
  html = html.replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  // Inline <style>-Blöcke umschreiben
  html = html.replace(/<style\b([^>]*)>([\s\S]*?)<\/style>/gi, (m, attrs, body) => {
    const cleanAttrs = attrs.replace(/\bnonce\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
    return `<style${cleanAttrs}>${rewriteCssUrls(body, finalUrl, pt, appOrigin)}</style>`;
  });

  // <img src / data-src / srcset>, <source>, <video poster>, SVG <image>
  html = html.replace(/<(img|source|video|image|input)\b([^>]*)>/gi, (m, tag, attrs) => {
    const tl = tag.toLowerCase();
    if (tl === 'input' && attrOf(attrs, 'type').toLowerCase() !== 'image') return m;
    const typeAttr = attrOf(attrs, 'type').toLowerCase();
    const isMediaStream = tl === 'video' || (tl === 'source' && (/^(?:video|audio)\//i.test(typeAttr) || /\.(?:mp4|webm|mov|m4v|mp3|ogg|wav)(?:\?|#|$)/i.test(attrOf(attrs, 'src'))));
    let next = attrs;
    const rawSrc = attrOf(attrs, 'src') || attrOf(attrs, 'data-src') || attrOf(attrs, 'data-lazy-src') || attrOf(attrs, 'data-original');
    if (rawSrc && !/^(?:data:|blob:)/i.test(rawSrc)) {
      const p = isMediaStream ? safeResolveHref(rawSrc, finalUrl) : assetProxyUrl(rawSrc, finalUrl, pt, appOrigin);
      if (p) {
        if (/\bsrc\s*=/i.test(next)) next = next.replace(/\bsrc\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i, `src="${p}"`);
        else next += ` src="${p}"`;
      }
    }
    const rawPoster = tl === 'video' ? attrOf(attrs, 'poster') : '';
    if (rawPoster && !/^(?:data:|blob:)/i.test(rawPoster)) {
      const p = assetProxyUrl(rawPoster, finalUrl, pt, appOrigin);
      if (p) next = next.replace(/\bposter\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i, `poster="${p}"`);
    }
    const rawHref = tl === 'image' ? (attrOf(attrs, 'href') || attrOf(attrs, 'xlink:href')) : '';
    if (rawHref && !/^(?:data:|#)/i.test(rawHref)) {
      const p = assetProxyUrl(rawHref, finalUrl, pt, appOrigin);
      if (p) {
        next = next.replace(/\b(?:xlink:)?href\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i, `href="${p}"`);
      }
    }
    const rawSrcset = attrOf(attrs, 'srcset') || attrOf(attrs, 'data-srcset');
    if (rawSrcset && !isMediaStream) {
      const rw = rewriteSrcset(rawSrcset, finalUrl, pt, appOrigin);
      if (/\bsrcset\s*=/i.test(next)) next = next.replace(/\bsrcset\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i, `srcset="${rw}"`);
      else next += ` srcset="${rw}"`;
    }
    if (tl === 'img') {
      next = next.replace(/\bloading\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i, 'loading="eager"');
      if (!/\bloading\s*=/i.test(next)) next += ' loading="eager"';
    }
    return `<${tag}${next}>`;
  });

  // Inline style="...url(...)..." umschreiben & SSR-Animations-Wrapper (style="opacity:0") sichtbar schalten
  html = html.replace(/\bstyle\s*=\s*(["'])([\s\S]*?)\1/gi, (m, q, val) => {
    let next = val;
    if (/^\s*(?:transform\s*:[^;]+;\s*)?opacity\s*:\s*0(?:\s*;)?\s*(?:transform\s*:[^;]+;?)?\s*(?:transition\s*:[^;]+;?)?\s*$/i.test(next)) {
      next = next.replace(/opacity\s*:\s*0\b/i, 'opacity:1');
    }
    if (/url\(/i.test(next)) {
      const decoded = next.replace(/&quot;|&#34;/gi, '"').replace(/&#39;|&#x27;|&apos;/gi, "'");
      next = rewriteCssUrls(decoded, finalUrl, pt, appOrigin).replace(new RegExp(q, 'g'), q === '"' ? "'" : '"');
    }
    return next === val ? m : `style=${q}${next}${q}`;
  });

  // Links absolut auflösen
  html = html.replace(/<a\b([^>]*)>/gi, (m, attrs) => {
    const href = attrOf(attrs, 'href');
    if (!href || href.startsWith('#')) return m;
    const resolved = safeResolveHref(href, finalUrl);
    if (!resolved) return m;
    return `<a${attrs.replace(/\bhref\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i, `href="${resolved.replace(/"/g, '&quot;')}"`)}>`;
  });

  // Formulare absolut auflösen
  html = html.replace(/<form\b([^>]*)>/gi, (m, attrs) => {
    const act = attrOf(attrs, 'action') || finalUrl;
    const resolved = safeResolveHref(act, finalUrl) || finalUrl;
    if (/\baction\s*=/i.test(attrs)) {
      return `<form${attrs.replace(/\baction\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i, `action="${resolved.replace(/"/g, '&quot;')}"`)}>`;
    }
    return `<form action="${resolved.replace(/"/g, '&quot;')}"${attrs}>`;
  });

  const bridge = `<style id="__coden_proxy_base">html{scroll-behavior:smooth;}body{overflow-x:hidden;overflow-y:auto!important;}img{max-width:100%;height:auto;}[hidden]{display:none!important;}mark[data-coden-find]{background:#fde047!important;color:#111!important;padding:0 1px;border-radius:2px;}mark[data-coden-find="active"]{background:#f97316!important;color:#fff!important;outline:2px solid #f97316;}</style>` +
    `<script>(function(){
      var BASE=${JSON.stringify(finalUrl)};
      function post(m){try{window.parent.postMessage(m,'*');}catch(_){}}
      function nav(u,newTab){if(!u||!/^https?:\\/\\//i.test(u))return;post({type:'coden-browser-nav',url:u,newTab:!!newTab});}
      function resolveLink(el){
        if(!el||!el.closest)return null;
        var a=el.closest('a[href],[data-href],[data-url]');
        if(!a)return null;
        var raw=a.getAttribute('href')||a.getAttribute('data-href')||a.getAttribute('data-url')||'';
        if(!raw)return null;
        return {el:a,raw:raw.trim()};
      }
      document.addEventListener('click',function(e){
        var hit=resolveLink(e.target);
        if(!hit)return;
        if(hit.raw.charAt(0)==='#'){
          var id=hit.raw.slice(1);
          if(id){var tgt=document.getElementById(id)||document.querySelector('[name="'+id.replace(/"/g,'')+'"]');if(tgt){e.preventDefault();tgt.scrollIntoView({behavior:'smooth'});}}
          return;
        }
        e.preventDefault();
        var wantNew=!!(e.ctrlKey||e.metaKey||e.shiftKey||e.button===1||(hit.el.getAttribute('target')||'').toLowerCase()==='_blank');
        try{nav(new URL(hit.raw,BASE).toString(),wantNew);}catch(_){}
      },true);
      document.addEventListener('auxclick',function(e){
        if(e.button!==1)return;
        var hit=resolveLink(e.target);
        if(!hit||hit.raw.charAt(0)==='#')return;
        e.preventDefault();
        try{nav(new URL(hit.raw,BASE).toString(),true);}catch(_){}
      },true);
      var lastHover='';
      document.addEventListener('mouseover',function(e){
        var hit=resolveLink(e.target);
        var next='';
        if(hit&&hit.raw.charAt(0)!=='#'){try{next=new URL(hit.raw,BASE).toString();}catch(_){}}
        if(next!==lastHover){lastHover=next;post({type:'coden-browser-hover',url:next});}
      },true);
      document.addEventListener('mouseout',function(e){
        if(!e.relatedTarget&&lastHover){lastHover='';post({type:'coden-browser-hover',url:''});}
      },true);
      document.addEventListener('submit',function(e){
        var f=e.target;if(!f||f.tagName!=='FORM')return;
        e.preventDefault();
        var method=(f.getAttribute('method')||'GET').toUpperCase();
        if(method!=='GET'){post({type:'coden-browser-notice',text:'POST-Formulare (z. B. Logins) werden im Proxy nicht abgeschickt. Nutze „Extern öffnen“.'});return;}
        try{
          var u=new URL(f.getAttribute('action')||BASE,BASE);
          var fd=new FormData(f);
          fd.forEach(function(v,k){if(typeof v==='string')u.searchParams.set(k,v);});
          nav(u.toString(),false);
        }catch(_){}
      },true);
      document.addEventListener('keydown',function(e){
        var mod=e.ctrlKey||e.metaKey;
        if(e.altKey&&e.key==='ArrowLeft'){e.preventDefault();post({type:'coden-browser-key',action:'back'});}
        else if(e.altKey&&e.key==='ArrowRight'){e.preventDefault();post({type:'coden-browser-key',action:'forward'});}
        else if(mod&&(e.key==='f'||e.key==='F')){e.preventDefault();post({type:'coden-browser-key',action:'find'});}
        else if(mod&&(e.key==='l'||e.key==='L')){e.preventDefault();post({type:'coden-browser-key',action:'omnibox'});}
        else if(e.key==='Escape'){post({type:'coden-browser-key',action:'escape'});}
      });
      var findMarks=[],findIdx=-1,lastFindQ='';
      function clearFind(){
        for(var i=0;i<findMarks.length;i++){
          var m=findMarks[i];
          if(m.parentNode){m.parentNode.replaceChild(document.createTextNode(m.textContent||''),m);}
        }
        findMarks=[];findIdx=-1;lastFindQ='';
      }
      function runFind(q,dir){
        q=String(q||'').trim();
        if(!q){clearFind();post({type:'coden-browser-find-res',count:0,index:0});return;}
        if(q.toLowerCase()!==lastFindQ.toLowerCase()){
          clearFind();lastFindQ=q;
          var lower=q.toLowerCase();
          var tw=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT,null);
          var nodes=[],n;
          while((n=tw.nextNode())){
            if(!n.nodeValue||!n.parentElement)continue;
            var tag=n.parentElement.tagName;
            if(tag==='SCRIPT'||tag==='STYLE'||tag==='NOSCRIPT')continue;
            if(n.nodeValue.toLowerCase().indexOf(lower)!==-1)nodes.push(n);
          }
          for(var i=0;i<nodes.length&&findMarks.length<120;i++){
            var node=nodes[i],txt=node.nodeValue,tl=txt.toLowerCase(),frag=document.createDocumentFragment(),pos=0,at;
            while((at=tl.indexOf(lower,pos))!==-1&&findMarks.length<120){
              if(at>pos)frag.appendChild(document.createTextNode(txt.slice(pos,at)));
              var mk=document.createElement('mark');mk.setAttribute('data-coden-find','1');mk.textContent=txt.slice(at,at+q.length);
              frag.appendChild(mk);findMarks.push(mk);pos=at+q.length;
            }
            if(pos<txt.length)frag.appendChild(document.createTextNode(txt.slice(pos)));
            if(node.parentNode)node.parentNode.replaceChild(frag,node);
          }
          findIdx=findMarks.length?0:-1;
        } else if(findMarks.length){
          findIdx=(findIdx+(dir<0?-1:1)+findMarks.length)%findMarks.length;
        }
        for(var j=0;j<findMarks.length;j++){findMarks[j].setAttribute('data-coden-find',j===findIdx?'active':'1');}
        if(findIdx>=0&&findMarks[findIdx]){try{findMarks[findIdx].scrollIntoView({behavior:'smooth',block:'center'});}catch(_){}}
        post({type:'coden-browser-find-res',count:findMarks.length,index:findIdx>=0?findIdx+1:0});
      }
      window.addEventListener('message',function(ev){
        if(!ev||!ev.data||typeof ev.data!=='object')return;
        if(ev.data.type==='coden-browser-find'){runFind(ev.data.query,ev.data.dir||1);}
        else if(ev.data.type==='coden-browser-zoom'){
          var z=Number(ev.data.zoom)||1;
          document.documentElement.style.zoom=String(Math.max(0.5,Math.min(2,z)));
        }
      });
    })();</script>`;

  if (/<head\b[^>]*>/i.test(html)) {
    html = html.replace(/<head\b[^>]*>/i, (m) => `${m}<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`);
  } else {
    html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>${html}</body></html>`;
  }
  if (/<\/body>/i.test(html)) html = html.replace(/<\/body>/i, `${bridge}</body>`);
  else html += bridge;

  return html;
}

function parseHtmlPage(rawHtml, finalUrl, status = 200, headers = {}) {
  const html = String(rawHtml || '');
  const u = new URL(finalUrl);
  const domain = u.hostname.replace(/^www\./i, '');

  const meta = {};
  for (const m of html.matchAll(/<meta\b([^>]+)>/gi)) {
    const key = (attrOf(m[1], 'property') || attrOf(m[1], 'name')).toLowerCase();
    const val = attrOf(m[1], 'content');
    if (key && val) meta[key] = val;
  }

  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = (meta['og:title'] || (titleMatch ? stripTags(titleMatch[1]) : '') || domain).slice(0, 180);
  const description = (meta['og:description'] || meta.description || '').slice(0, 400);
  const ogImage = safeResolveHref(meta['og:image'] || meta['twitter:image'] || '', finalUrl);

  const headings = [];
  for (const m of html.matchAll(/<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1>/gi)) {
    const t = stripTags(m[2]);
    if (t && t.length >= 2 && !headings.includes(t)) headings.push(t.slice(0, 140));
    if (headings.length >= 12) break;
  }

  const cleanedBody = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ');

  const links = [];
  const seenHref = new Set();
  for (const m of cleanedBody.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const href = safeResolveHref(attrOf(m[1], 'href'), finalUrl);
    const text = stripTags(m[2]).slice(0, 110);
    if (!href || !text || text.length < 2 || seenHref.has(href)) continue;
    seenHref.add(href);
    links.push({ id: `link_${links.length + 1}`, text, url: href, href });
    if (links.length >= 24) break;
  }

  const forms = [];
  for (const fm of cleanedBody.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)) {
    const action = safeResolveHref(attrOf(fm[1], 'action') || finalUrl, finalUrl) || finalUrl;
    const method = (attrOf(fm[1], 'method') || 'GET').toUpperCase();
    const fields = [];
    for (const im of fm[2].matchAll(/<(input|textarea|select)\b([^>]*)>/gi)) {
      const name = attrOf(im[2], 'name');
      const type = (attrOf(im[2], 'type') || im[1]).toLowerCase();
      if (!name || type === 'hidden' || type === 'submit') continue;
      fields.push({
        selectorId: `form_${forms.length + 1}_${fields.length + 1}`,
        name,
        type,
        placeholder: attrOf(im[2], 'placeholder') || attrOf(im[2], 'aria-label') || name
      });
      if (fields.length >= 6) break;
    }
    if (fields.length) forms.push({ id: `form_${forms.length + 1}`, action, method, inputs: fields, fields });
    if (forms.length >= 5) break;
  }

  const paraMatches = [...cleanedBody.matchAll(/<(p|li|article|td|blockquote|h2|h3)\b[^>]*>([\s\S]*?)<\/\1>/gi)]
    .map(m => ({ tag: m[1].toLowerCase(), text: stripTags(m[2]) }))
    .filter(x => x.text.length >= (x.tag.startsWith('h') ? 4 : 28));
  const visibleText = stripTags(cleanedBody);
  const textExcerpt = (paraMatches.length ? paraMatches.slice(0, 22).map(x => x.text).join('\n\n') : visibleText).slice(0, 6000);
  const products = extractProducts(html, finalUrl);
  const blocked = status === 403 || status === 429 || status === 503
    || (visibleText.length < 2400 && /\b(?:robot check|are you a robot|verify you are human|checking your browser|cf-browser-verification|just a moment|bitte bestätigen sie, dass sie kein roboter)\b/i.test(visibleText));

  return {
    url: finalUrl,
    finalUrl,
    domain,
    status,
    title,
    description,
    ogImage,
    headings,
    excerpt: textExcerpt,
    textExcerpt,
    products,
    links,
    forms,
    interactiveCount: links.length + forms.length,
    blocked,
    embeddable: !blocked && isEmbeddable(headers),
    githubRepo: detectGithubRepo(finalUrl),
    fetchedAt: new Date().toISOString(),
    favicon: `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`
  };
}

function buildSearchUrl(query, site = '') {
  const q = String(query || '').trim();
  const s = String(site || '').trim().toLowerCase();
  if (s.includes('amazon')) return `https://www.amazon.de/s?k=${encodeURIComponent(q)}`;
  if (s.includes('wikipedia')) return `https://de.wikipedia.org/w/index.php?search=${encodeURIComponent(q)}`;
  if (s.includes('ebay')) return `https://www.ebay.de/sch/i.html?_nkw=${encodeURIComponent(q)}`;
  if (s.includes('github')) return `https://github.com/search?q=${encodeURIComponent(q)}`;
  if (/^https?:\/\//i.test(q)) return q;
  return `https://html.duckduckgo.com/html/?q=${encodeURIComponent(s ? `site:${s} ${q}` : q)}`;
}

async function openTarget({ url, query, site, uid = null, includeVisual = false, appOrigin = '' }) {
  const targetUrl = url ? String(url).trim() : buildSearchUrl(query, site);
  const rawRes = await fetchWithRedirects(targetUrl);
  const page = parseHtmlPage(rawRes.text, rawRes.finalUrl, rawRes.status, rawRes.headers);
  const pt = createProxyToken(uid);

  if (page.blocked && (query || page.domain.includes('amazon'))) {
    const qText = query || new URL(page.finalUrl).searchParams.get('k') || page.title;
    const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(`site:${page.domain} ${qText}`)}`;
    try {
      const fbRes = await fetchWithRedirects(ddgUrl);
      const fbPage = parseHtmlPage(fbRes.text, fbRes.finalUrl, fbRes.status);
      if (fbPage.products.length || fbPage.links.length) {
        page.products = fbPage.products.length ? fbPage.products : fbPage.links.slice(0, 8).map(l => ({ title: l.text, price: '', rating: '', url: l.href, image: '' }));
        page.links = fbPage.links.slice(0, 12);
        page.textExcerpt = fbPage.textExcerpt || page.textExcerpt;
        page.excerpt = page.textExcerpt;
        page.embeddable = false;
        page.fallbackNote = `${page.domain} blockiert automatisches Laden – Treffer wurden über die Web-Suche geladen. „Extern öffnen“ zeigt die Live-Shopseite.`;
        page.blocked = false;
      }
    } catch (_) {}
  }

  page.proxyToken = pt;
  if (includeVisual && !page.blocked) {
    const ct = String(rawRes.headers['content-type'] || '').toLowerCase();
    if (!ct || ct.includes('html') || ct.includes('xml')) {
      page.visualHtml = rewriteHtmlForVisualProxy(rawRes.text, rawRes.finalUrl, pt, appOrigin);
    }
  }
  return page;
}

const ALLOWED_ASSET_CT = /^(?:text\/css|image\/|font\/|application\/font|application\/vnd\.ms-fontobject|application\/x-font)/i;

function reqOrigin(req) {
  try {
    const host = req.get('host');
    if (!host) return '';
    const proto = String(req.get('x-forwarded-proto') || req.protocol || 'http').split(',')[0].trim();
    return `${proto}://${host}`;
  } catch (_) {
    return '';
  }
}

function browserRouter(requireAuth) {
  const r = wrapRouter(express.Router());

  const guard = (fn) => async (req, res) => {
    try { await fn(req, res); }
    catch (e) { res.status(e.status || 502).json({ error: e.message || 'Webseite konnte nicht geladen werden.' }); }
  };

  // Asset-Proxy für gerenderte Visual-Proxy-Seiten (authentifiziert per kurzlebigem HMAC-Token oder Bearer-Header)
  r.get('/asset', async (req, res, next) => {
    const pt = verifyProxyToken(req.query?.pt);
    if (pt) { req.user = { uid: pt.uid }; return next(); }
    return requireAuth(req, res, next);
  }, rateLimit('browser-asset', 450, 60), async (req, res) => {
    try {
      const target = String(req.query?.url || '').trim();
      if (!target) return res.status(400).end();
      const raw = await fetchWithRedirects(target, { binary: true, maxBody: MAX_ASSET, timeout: 10_000 });
      const ct = String(raw.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      if (ct && !ALLOWED_ASSET_CT.test(ct) && !/\.(css|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf)(\?|#|$)/i.test(raw.finalUrl)) {
        return res.status(415).end();
      }
      res.set('Cache-Control', 'public, max-age=300');
      res.set('Access-Control-Allow-Origin', '*');
      res.set('Cross-Origin-Resource-Policy', 'cross-origin');
      res.set('X-Content-Type-Options', 'nosniff');
      res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
      if (ct.includes('css') || /\.css(\?|#|$)/i.test(raw.finalUrl)) {
        const pt = String(req.query?.pt || createProxyToken(req.user?.uid));
        const rewritten = rewriteCssUrls(raw.buffer.toString('utf8'), raw.finalUrl, pt, reqOrigin(req));
        res.type('text/css; charset=utf-8').send(rewritten);
        return;
      }
      res.type(ct || 'application/octet-stream').send(raw.buffer);
    } catch (e) {
      res.status(e.status || 502).end();
    }
  });

  // Alle weiteren Routen verlangen reguläres Login
  r.use(requireAuth);

  r.post('/open', rateLimit('browser-open', 50, 60), guard(async (req, res) => {
    const { url, query, site, visual, includeVisual } = req.body || {};
    if (!url && !query) throw httpErr(400, 'Bitte gib eine Webadresse oder einen Suchbegriff ein.');
    const wantVisual = visual !== false && includeVisual !== false;
    const page = await openTarget({ url, query, site, uid: req.user?.uid, includeVisual: wantVisual, appOrigin: reqOrigin(req) });
    res.json({ ok: true, page });
  }));

  r.post('/proxy', rateLimit('browser-proxy', 50, 60), guard(async (req, res) => {
    const { url } = req.body || {};
    if (!url) throw httpErr(400, 'Webadresse fehlt.');
    const rawRes = await fetchWithRedirects(url);
    const pt = createProxyToken(req.user?.uid);
    const ct = String(rawRes.headers['content-type'] || '').toLowerCase();
    const html = (!ct || ct.includes('html') || ct.includes('xml'))
      ? rewriteHtmlForVisualProxy(rawRes.text, rawRes.finalUrl, pt, reqOrigin(req))
      : `<!doctype html><html><body style="font:14px/1.6 ui-monospace,monospace;padding:20px;white-space:pre-wrap;background:#fff;color:#111;">${String(rawRes.text || '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))}</body></html>`;
    res.json({ ok: true, finalUrl: rawRes.finalUrl, status: rawRes.status, html, proxyToken: pt });
  }));

  r.post('/action', rateLimit('browser-action', 30, 60), guard(async (req, res) => {
    const { url, action, target, value, formData, visual, includeVisual } = req.body || {};
    const wantVisual = visual !== false && includeVisual !== false;
    if (!url) throw httpErr(400, 'Aktuelle URL fehlt.');
    const cur = validateBrowserUrl(url);
    const act = String(action || '').toLowerCase();
    if (!['click', 'type', 'fill', 'submit', 'search'].includes(act)) {
      throw httpErr(400, 'Unbekannte Browser-Aktion.');
    }

    if (act === 'click') {
      const nextUrl = target ? safeResolveHref(target, cur.toString()) : cur.toString();
      if (!nextUrl) throw httpErr(400, 'Ungültiges Link-Ziel.');
      const page = await openTarget({ url: nextUrl, uid: req.user?.uid, includeVisual: wantVisual, appOrigin: reqOrigin(req) });
      return res.json({ ok: true, action: act, page });
    }

    if (act === 'search') {
      const page = await openTarget({ query: value || '', site: cur.hostname, uid: req.user?.uid, includeVisual: wantVisual, appOrigin: reqOrigin(req) });
      return res.json({ ok: true, action: act, page });
    }

    let targetUrl;
    const formRef = String(target || '').match(/^form[_-](\d{1,2})$/i);
    if (formRef) {
      const curRes = await fetchWithRedirects(cur.toString());
      const curPage = parseHtmlPage(curRes.text, curRes.finalUrl, curRes.status, curRes.headers);
      const form = curPage.forms.find(f => f.id === `form_${formRef[1]}`);
      if (!form) throw httpErr(404, 'Dieses Formular gibt es auf der Seite nicht (mehr).');
      if (form.method !== 'GET') throw httpErr(400, 'Formulare, die Daten absenden (POST, z. B. Anmeldungen), schickt Coden aus Sicherheitsgründen nicht ab. Öffne die Seite dafür extern.');
      targetUrl = validateBrowserUrl(form.action);
      if (!formData || typeof formData !== 'object' || !Object.keys(formData).length) {
        const first = form.inputs[0];
        if (first && value != null) targetUrl.searchParams.set(first.name, String(value).slice(0, 300));
      }
    } else {
      targetUrl = target ? validateBrowserUrl(safeResolveHref(target, cur.toString()) || cur.toString()) : new URL(cur.toString());
    }
    if (formData && typeof formData === 'object' && !Array.isArray(formData)) {
      for (const [k, v] of Object.entries(formData).slice(0, 12)) {
        if (typeof k === 'string' && k) targetUrl.searchParams.set(k, String(v ?? '').slice(0, 300));
      }
    } else if (value != null && !formRef) {
      const qKey = targetUrl.hostname.includes('amazon') ? 'k' : 'q';
      targetUrl.searchParams.set(qKey, String(value).slice(0, 300));
    }
    const page = await openTarget({ url: targetUrl.toString(), uid: req.user?.uid, includeVisual: wantVisual, appOrigin: reqOrigin(req) });
    res.json({ ok: true, action: act, page });
  }));

  return r;
}

module.exports = {
  browserRouter,
  isMetadataIp,
  isEmbeddable,
  validateBrowserUrl,
  parseHtmlPage,
  buildSearchUrl,
  openTarget,
  rewriteHtmlForVisualProxy,
  createProxyToken,
  verifyProxyToken,
  detectGithubRepo
};
