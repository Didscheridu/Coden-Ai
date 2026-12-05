// js/canvas-choreographer.js – Autonome, pixelgenaue Maus-Choreografie & Vollseiten-Artboards für den Erstellen-Canvas.
// Arbeitet direkt mit den echten, geprüften Dateien des Coden-App-Agenten (CodenBundle + coden-kit)
// sowie Coden-Ultra-Ausgaben, misst die volle Seitenhöhe (scrollbare Webseiten) und fährt jedes Element
// von oben nach unten präzise mit Codens Mauszeiger ab.

const TAG_TO_KIND = {
  header: 'nav',
  nav: 'nav',
  h1: 'heading',
  h2: 'heading',
  h3: 'heading',
  p: 'text',
  ul: 'text',
  li: 'text',
  section: 'card',
  article: 'card',
  main: 'card',
  aside: 'card',
  button: 'button',
  a: 'button',
  form: 'form',
  input: 'form',
  textarea: 'form',
  select: 'form',
  img: 'image',
  figure: 'image',
  svg: 'image',
  canvas: 'image',
  footer: 'footer'
};

const STOP_WORDS = new Set([
  'eine', 'einen', 'einer', 'einem', 'eines', 'ein', 'kein', 'keine', 'keinen', 'keinem',
  'mit', 'und', 'für', 'fuer', 'der', 'die', 'das', 'dem', 'den', 'des', 'von', 'vom',
  'zum', 'zur', 'über', 'ueber', 'aus', 'bei', 'nach', 'auf', 'unter', 'als', 'wie', 'oder',
  'bau', 'baue', 'bauen', 'erstelle', 'erstellen', 'mach', 'mache', 'machen', 'programmiere',
  'gestalte', 'designe', 'bitte', 'mir', 'uns', 'ich', 'will', 'möchte', 'moechte', 'brauche',
  'webseite', 'website', 'seite', 'homepage', 'landingpage', 'webapp', 'app', 'projekt',
  'namens', 'heisst', 'heißt', 'genannt', 'soll', 'kann', 'sehr', 'ganz', 'richtig', 'echt',
  'klein', 'kleine', 'kleines', 'kleiner', 'groß', 'grosse', 'großes', 'große', 'großer',
  'modern', 'moderner', 'moderne', 'modernes', 'schön', 'schöner', 'schöne', 'schönes',
  'cool', 'cooler', 'coole', 'einfach', 'einfacher', 'einfache', 'neu', 'neuer', 'neue', 'neues',
  'interaktiv', 'interaktiver', 'interaktive', 'minimalistisch', 'minimalistischer', 'minimalistische',
  'mein', 'meine', 'meinen', 'komplett', 'komplette', 'komplettes', 'professionell', 'professionelle'
]);

export function describeCursorAction(kind = 'card', label = '') {
  const short = String(label || '').replace(/\s+/g, ' ').trim().slice(0, 26);
  switch (kind) {
    case 'plan': return 'Coden Ultra · plant Architektur …';
    case 'code': return 'Coden Ultra · schreibt Code …';
    case 'nav': return 'Coden · baut Navigation …';
    case 'heading': return short ? `Coden · tippt „${short}“` : 'Coden · tippt Überschrift …';
    case 'text': return 'Coden · tippt …';
    case 'button': return short ? `Coden · platziert „${short}“` : 'Coden · platziert Button …';
    case 'form': return 'Coden · baut Eingabefeld …';
    case 'image': return 'Coden · fügt Bild ein …';
    case 'footer': return 'Coden · baut Fußzeile …';
    case 'slide': return short ? `Coden · gestaltet „${short}“` : 'Coden · gestaltet Folie …';
    case 'page': return short ? `Coden · erstellt Seite „${short}“` : 'Coden · erstellt Unterseite …';
    case 'verify': return 'Coden · prüft doppelt …';
    case 'done': return 'Coden · fertig ✓';
    default: return 'Coden · baut Abschnitt …';
  }
}

function capWord(w = '') {
  const s = String(w || '').trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
}

function toSlug(s = '') {
  return String(s || '')
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '') || 'projekt';
}

// Erkennt echte Projektnamen aus deutschen Prompts (z. B. „namens Sonnenblume“, „Café Luna“, „„Morgenrot““),
// statt Füllwörter wie „kein“ oder „kleines“ als Titel zu nehmen.
export function slugifyBrandName(prompt = '') {
  const text = String(prompt || '').trim();

  // 1) Explizite Namensnennung: „namens X“, „heißt X“, „genannt X“, „„X““, „"X"“
  const namedMatch =
    text.match(/(?:namens|heißt|heisst|genannt|titel)\s+[„"']?([a-zA-Z0-9äöüÄÖÜß][a-zA-Z0-9äöüÄÖÜß\s&-]{1,28}?)[„"']?(?:[.,!?\n]|$|\s+(?:mit|und|für|wo|das|die|der)\b)/i) ||
    text.match(/[„"]([^„"]{2,28})[“"]/);

  let rawTitle = '';
  if (namedMatch && namedMatch[1]) {
    rawTitle = namedMatch[1].trim().split(/\s+/).slice(0, 3).map(capWord).join(' ');
  } else {
    const words = text
      .replace(/[^a-zA-Z0-9äöüÄÖÜß\s-]/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(w => w.length >= 3 && !STOP_WORDS.has(w.toLowerCase()));
    rawTitle = words.slice(0, 2).map(capWord).join(' ') || 'Projekt';
  }

  const title = rawTitle.slice(0, 28).trim() || 'Projekt';
  const slug = toSlug(title).slice(0, 22) || 'projekt';
  return { title, slug, domain: `${slug}.coden.app` };
}

export function extractHtmlTitle(html = '') {
  const m = String(html || '').match(/<title[^>]*>([^<]{2,48})<\/title>/i);
  if (!m) return '';
  const clean = m[1].replace(/\s+/g, ' ').trim();
  if (/^(neue app|vorschau|dokument|document|index|app|projekt)$/i.test(clean)) return '';
  return clean.slice(0, 36);
}

// Parst Coden-Ultra-Ausgaben flexibel: JSON ({ "index.html", "style.css", "app.js" } oder { html, css, js })
// ODER rohe ```html``` / ```css``` / ```js``` Codeblöcke – damit echte Ultra-Ergebnisse nie verworfen werden.
export function parseStudioCodeOutput(raw = '') {
  const txt = String(raw || '').trim();
  if (!txt) return null;

  // 1) JSON versuchen (direkt oder innerhalb ```json```)
  const jsonFences = [...txt.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)].map(m => m[1]);
  const candidates = [...jsonFences, txt];
  for (const cand of candidates) {
    const s = cand.indexOf('{');
    const e = cand.lastIndexOf('}');
    if (s === -1 || e <= s) continue;
    try {
      const parsed = JSON.parse(cand.slice(s, e + 1));
      const html = parsed['index.html'] || parsed.html || '';
      if (typeof html === 'string' && html.trim().length > 20) {
        const extraPages = Array.isArray(parsed.pages)
          ? parsed.pages
              .filter(p => p && typeof p.html === 'string' && p.html.trim().length > 20)
              .slice(0, 4)
              .map((p, i) => ({
                id: String(p.id || `sub_${i + 1}`),
                title: String(p.title || `Seite ${i + 2}`).slice(0, 28),
                html: String(p.html),
                css: String(p.css || parsed['style.css'] || parsed.css || ''),
                js: String(p.js || '')
              }))
          : [];
        return {
          title: typeof parsed.title === 'string' ? parsed.title.trim().slice(0, 48) : '',
          html: html.trim(),
          css: String(parsed['style.css'] || parsed.css || ''),
          js: String(parsed['app.js'] || parsed.js || ''),
          extraPages
        };
      }
    } catch (_) {}
  }

  // 2) Fallback: direkter ```html``` Block (+ optionale ```css``` / ```js``` Blöcke)
  const htmlBlock = txt.match(/```html\s*([\s\S]*?)```/i);
  if (htmlBlock && htmlBlock[1].trim().length > 20) {
    const cssBlock = txt.match(/```css\s*([\s\S]*?)```/i);
    const jsBlock = txt.match(/```(?:js|javascript)\s*([\s\S]*?)```/i);
    return {
      title: '',
      html: htmlBlock[1].trim(),
      css: cssBlock ? cssBlock[1].trim() : '',
      js: jsBlock ? jsBlock[1].trim() : '',
      extraPages: []
    };
  }

  // 3) Reines HTML-Dokument ohne Markdown-Fences
  if (/<(?:!doctype\s+html|html|body|main|section)\b/i.test(txt)) {
    return { title: '', html: txt, css: '', js: '', extraPages: [] };
  }

  return null;
}

// Reiner, DOM-unabhängiger HTML-Parser für deterministische Bau-Schritte & Unit-Tests
export function extractDomBuildPlan(htmlString = '') {
  const src = String(htmlString || '');
  const bodyMatch = src.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  const body = bodyMatch ? bodyMatch[1] : src;
  const tagRegex = /<(header|nav|h1|h2|h3|p|section|article|form|button|figure|img|canvas|footer)\b[^>]*>([\s\S]*?)<\/\1>|<img\b[^>]*>/gi;

  const steps = [];
  let m;
  while ((m = tagRegex.exec(body)) !== null && steps.length < 16) {
    const tag = (m[1] || 'img').toLowerCase();
    const innerText = String(m[2] || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const kind = TAG_TO_KIND[tag] || 'card';
    const isTyping = kind === 'heading' || kind === 'text';
    const drawBox = kind === 'card' || kind === 'nav' || kind === 'form' || kind === 'button' || kind === 'image' || kind === 'footer';
    steps.push({
      seq: steps.length,
      tag,
      kind,
      label: innerText.slice(0, 36),
      action: describeCursorAction(kind, innerText),
      isTyping,
      drawBox
    });
  }

  if (!steps.length) {
    steps.push(
      { seq: 0, tag: 'header', kind: 'nav', label: 'Kopfbereich', action: describeCursorAction('nav'), isTyping: false, drawBox: true },
      { seq: 1, tag: 'h1', kind: 'heading', label: 'Überschrift', action: describeCursorAction('heading'), isTyping: true, drawBox: false },
      { seq: 2, tag: 'section', kind: 'card', label: 'Inhalt', action: describeCursorAction('card'), isTyping: false, drawBox: true },
      { seq: 3, tag: 'button', kind: 'button', label: 'Aktion', action: describeCursorAction('button'), isTyping: false, drawBox: true }
    );
  }
  return steps;
}

// Berechnet eine sanfte quadratische Bézier-Kurve für realistische, präzise Mausbewegungen
export function interpolateCursorArc(from, to, t) {
  const u = Math.max(0, Math.min(1, Number(t) || 0));
  const e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy);
  const lift = Math.min(34, dist * 0.14);
  const cx = (from.x + to.x) / 2 + (dy >= 0 ? -lift * 0.4 : lift * 0.4);
  const cy = (from.y + to.y) / 2 - lift;
  const inv = 1 - e;
  return {
    x: inv * inv * from.x + 2 * inv * e * cx + e * e * to.x,
    y: inv * inv * from.y + 2 * inv * e * cy + e * e * to.y
  };
}

// Injiziert Vollseiten-Höhenmessung + progressive Maus-Choreografie in EIN BEREITS GEBÜNDELTES HTML-Dokument
// (z. B. direkt aus window.CodenBundle.build mit coden-kit.css, coden-kit.js, Fonts, Modulen & Bildern).
export function injectCanvasChoreo(fullHtml = '', { pageId = 'home', progressive = true } = {}) {
  let doc = String(fullHtml || '').trim();
  if (!doc) {
    doc = '<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"></head><body><main><h1>Vorschau</h1></main></body></html>';
  }

  const choreoCss = `<style data-coden-choreo>
html, body { scrollbar-width: none; }
html::-webkit-scrollbar, body::-webkit-scrollbar { display: none; }
${progressive ? `
[data-coden-seq]{opacity:0 !important;transform:translateY(10px) scale(.988) !important;transition:opacity .34s ease, transform .36s cubic-bezier(.22,1,.36,1) !important;}
[data-coden-seq].coden-shown{opacity:1 !important;transform:none !important;}
` : ''}
</style>`;

  const choreoScript = `<script data-coden-choreo>
(function(){
  var PAGE_ID = ${JSON.stringify(String(pageId || 'home'))};
  var PROGRESSIVE = ${progressive ? 'true' : 'false'};
  var SELECTOR = 'header, nav, h1, h2, h3, p, button, form, article, figure, img, canvas, footer, section';
  var KIND_MAP = {HEADER:'nav',NAV:'nav',H1:'heading',H2:'heading',H3:'heading',P:'text',BUTTON:'button',FORM:'form',ARTICLE:'card',SECTION:'card',FIGURE:'image',IMG:'image',CANVAS:'image',FOOTER:'footer'};

  function nearlySame(a, b){
    return Math.abs(a.left - b.left) < 18 && Math.abs(a.top - b.top) < 18 && Math.abs(a.width - b.width) < 34 && Math.abs(a.height - b.height) < 34;
  }

  function measureDocHeight(){
    var body = document.body;
    var root = document.documentElement;
    var h = Math.max(
      body ? body.scrollHeight : 0,
      root ? root.scrollHeight : 0,
      body ? body.offsetHeight : 0,
      780
    );
    return Math.max(780, Math.min(3800, Math.round(h)));
  }

  var collected = false;

  function collect(resizeOnly){
    var vw = window.innerWidth || 1280;
    var docHeight = measureDocHeight();
    var items = [];

    if (!resizeOnly || !collected) {
      collected = true;
      var raw = Array.from(document.querySelectorAll(SELECTOR));
      var scored = [];
      for (var i = 0; i < raw.length; i++) {
        var el = raw[i];
        var r = el.getBoundingClientRect();
        var absTop = r.top + (window.scrollY || 0);
        if (r.width < 24 || r.height < 16) continue;
        if (absTop > docHeight - 8 || absTop + r.height < 0) continue;
        // Riesige Gesamt-Container überspringen, damit konkrete Bausteine gezielt angefahren werden
        if ((el.tagName === 'SECTION' || el.tagName === 'FORM') && r.width > vw * 0.88 && r.height > 540) continue;
        var box = { left: r.left, top: absTop, width: r.width, height: r.height };
        if (scored.some(function(prev){ return nearlySame(prev.r, box); })) continue;
        scored.push({ el: el, r: box });
      }
      // Natürliche Lesereihenfolge über die gesamte scrollbare Seite
      scored.sort(function(a, b){
        if (Math.abs(a.r.top - b.r.top) > 22) return a.r.top - b.r.top;
        return a.r.left - b.r.left;
      });
      var chosen = scored.slice(0, 15);
      for (var j = 0; j < chosen.length; j++) {
        var node = chosen[j].el;
        var rect = chosen[j].r;
        node.setAttribute('data-coden-seq', String(j));
        if (!PROGRESSIVE) node.classList.add('coden-shown');
        items.push({
          seq: j,
          tag: node.tagName.toLowerCase(),
          kind: KIND_MAP[node.tagName] || 'card',
          label: (node.getAttribute('placeholder') || node.getAttribute('aria-label') || node.getAttribute('alt') || node.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 32),
          x: Math.round(rect.left),
          y: Math.round(rect.top),
          w: Math.round(rect.width),
          h: Math.round(rect.height)
        });
      }
    }

    try {
      window.parent.postMessage({
        type: resizeOnly ? 'coden:height' : 'coden:layout',
        pageId: PAGE_ID,
        vw: vw,
        vh: docHeight,
        docHeight: docHeight,
        items: items
      }, '*');
    } catch(_){}
  }

  window.addEventListener('message', function(ev){
    var d = ev && ev.data;
    if (!d || (d.pageId && d.pageId !== PAGE_ID)) return;
    if (d.type === 'coden:reveal') {
      var el = document.querySelector('[data-coden-seq="' + d.seq + '"]');
      if (el) el.classList.add('coden-shown');
    } else if (d.type === 'coden:revealAll') {
      document.querySelectorAll('[data-coden-seq]').forEach(function(n){ n.classList.add('coden-shown'); });
      setTimeout(function(){ collect(true); }, 120);
    }
  });

  function schedule(){
    requestAnimationFrame(function(){ setTimeout(function(){ collect(false); }, 65); });
    window.addEventListener('load', function(){ setTimeout(function(){ collect(true); }, 180); });
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function(){ setTimeout(function(){ collect(true); }, 120); }).catch(function(){});
    }
    if (typeof ResizeObserver !== 'undefined' && document.body) {
      var lastH = 0;
      var ro = new ResizeObserver(function(){
        var h = measureDocHeight();
        if (Math.abs(h - lastH) > 24) { lastH = h; collect(true); }
      });
      ro.observe(document.body);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', schedule);
  else schedule();
})();
</script>`;

  if (/<\/head>/i.test(doc)) {
    doc = doc.replace(/<\/head>/i, `${choreoCss}\n</head>`);
  } else {
    doc = `${choreoCss}\n${doc}`;
  }

  if (/<\/body>/i.test(doc)) {
    doc = doc.replace(/<\/body>(?![\s\S]*<\/body>)/i, `${choreoScript}\n</body>`);
  } else {
    doc = `${doc}\n${choreoScript}`;
  }

  return doc;
}

// Erzeugt ein eigenständiges iframe-Dokument aus separaten html/css/js-Strings
export function buildProgressiveIframeDoc(html = '', css = '', js = '', { pageId = 'home', progressive = true } = {}) {
  let doc = String(html || '').trim();
  if (!doc) {
    doc = '<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"></head><body><main><h1>Vorschau</h1></main></body></html>';
  }

  const safeCss = String(css || '').replace(/<\/style>/gi, '<\\/style>');
  const safeJs = String(js || '').replace(/<\/script>/gi, '<\\/script>');

  doc = doc.replace(/<link[^>]+href=["'](?:\.\/)?style\.css["'][^>]*>/i, '');
  doc = doc.replace(/<script[^>]+src=["'](?:\.\/)?app\.js["'][^>]*><\/script>/i, '');

  if (safeCss) {
    const styleTag = `<style>\n${safeCss}\n</style>`;
    doc = /<\/head>/i.test(doc) ? doc.replace(/<\/head>/i, `${styleTag}\n</head>`) : `${styleTag}\n${doc}`;
  }
  if (safeJs) {
    const appScript = `<script>\n${safeJs}\n</script>`;
    doc = /<\/body>/i.test(doc) ? doc.replace(/<\/body>(?![\s\S]*<\/body>)/i, `${appScript}\n</body>`) : `${doc}\n${appScript}`;
  }

  return injectCanvasChoreo(doc, { pageId, progressive });
}

// Verpackt echte App-Dateien + gebündelte Seiten aus window.CodenBundle.build in ein Canvas-SitePack
export function buildAppPackFromFiles(appMeta = {}, files = {}, bundledPages = {}, prompt = '') {
  const htmlKeys = Object.keys(files || {})
    .filter(k => /\.html?$/i.test(k))
    .sort((a, b) => (a === 'index.html' ? -1 : b === 'index.html' ? 1 : a.localeCompare(b)));

  const entryKey = htmlKeys.includes('index.html') ? 'index.html' : (htmlKeys[0] || 'index.html');
  const entryHtml = String(files[entryKey] || '');
  const computed = slugifyBrandName(prompt || appMeta.name || '');
  const detectedTitle = extractHtmlTitle(entryHtml) || String(appMeta.name || '').trim() || computed.title;
  const slug = String(appMeta.slug || toSlug(detectedTitle) || computed.slug);
  const domain = appMeta.url
    ? String(appMeta.url).replace(/^https?:\/\//, '')
    : `${slug}.coden.app`;

  const pages = (htmlKeys.length ? htmlKeys : ['index.html']).slice(0, 5).map((fileKey, idx) => {
    const rawHtml = String(files[fileKey] || '');
    const bundled = String((bundledPages && bundledPages[fileKey]) || '');
    const pageTitle = idx === 0
      ? 'Startseite'
      : (extractHtmlTitle(rawHtml) || capWord(fileKey.replace(/\.html?$/i, '').replace(/[-_]+/g, ' ')));
    return {
      id: idx === 0 ? 'home' : fileKey.replace(/[^a-z0-9_-]/gi, '_'),
      file: fileKey,
      title: pageTitle.slice(0, 26),
      isPrimary: idx === 0,
      bundledHtml: bundled,
      html: rawHtml,
      css: String(files['style.css'] || ''),
      js: String(files['app.js'] || files['game.js'] || '')
    };
  });

  return {
    appId: appMeta.id || null,
    testUrl: appMeta.testUrl || '',
    publicUrl: appMeta.url || '',
    brand: { title: detectedTitle.slice(0, 32), slug, domain },
    pages
  };
}

// Verpackt einzelne erzeugte Website (+ optionale Unterseiten) in ein Canvas-SitePack
export function buildMultiPageWebsitePack(prompt = '', mainHtml = '', mainCss = '', mainJs = '', {
  brandTitle = '',
  extraPages = [],
  singlePage = false
} = {}) {
  const computed = slugifyBrandName(prompt);
  const title = (brandTitle || extractHtmlTitle(mainHtml) || computed.title).slice(0, 32);
  const slug = toSlug(title) || computed.slug;
  const brand = { title, slug, domain: `${slug}.coden.app` };

  const primary = { id: 'home', file: 'index.html', title: 'Startseite', isPrimary: true, html: mainHtml, css: mainCss, js: mainJs };

  if (singlePage) {
    return { brand, pages: [primary] };
  }

  if (Array.isArray(extraPages) && extraPages.length) {
    return {
      brand,
      pages: [
        primary,
        ...extraPages.slice(0, 3).map((p, i) => ({
          id: p.id || `page_${i + 2}`,
          file: `${p.id || `seite-${i + 2}`}.html`,
          title: p.title || `Seite ${i + 2}`,
          isPrimary: false,
          html: p.html,
          css: p.css || '',
          js: p.js || ''
        }))
      ]
    };
  }

  return { brand, pages: [primary] };
}
