// js/canvas-choreographer.js – Autonome, pixelgenaue Maus-Choreografie für den Erstellen-Canvas.
// Die KI (Coden Ultra) gibt ganz normalen Code / Folien aus. Dieses Modul extrahiert das echte
// Ergebnis (JSON oder HTML-Block), misst die exakten Element-Positionen im gerenderten Artboard
// in Lesereihenfolge und lässt Codens Mauszeiger jedes Element präzise aufziehen, tippen & prüfen.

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

export function describeCursorAction(kind = 'card', label = '') {
  const short = String(label || '').replace(/\s+/g, ' ').trim().slice(0, 26);
  switch (kind) {
    case 'plan': return 'Coden Ultra · plant Layout …';
    case 'code': return 'Coden Ultra · schreibt Code …';
    case 'nav': return 'Coden · baut Navigation …';
    case 'heading': return short ? `Coden · tippt „${short}“` : 'Coden · tippt Überschrift …';
    case 'text': return 'Coden · tippt …';
    case 'button': return short ? `Coden · platziert „${short}“` : 'Coden · platziert Button …';
    case 'form': return 'Coden · baut Eingabefeld …';
    case 'image': return 'Coden · fügt Grafik ein …';
    case 'footer': return 'Coden · baut Fußzeile …';
    case 'slide': return short ? `Coden · gestaltet „${short}“` : 'Coden · gestaltet Folie …';
    case 'page': return short ? `Coden · erstellt Seite „${short}“` : 'Coden · erstellt Unterseite …';
    case 'verify': return 'Coden · prüft doppelt …';
    case 'done': return 'Coden · fertig ✓';
    default: return 'Coden · zieht Rahmen …';
  }
}

export function slugifyBrandName(prompt = '') {
  const words = String(prompt || '')
    .replace(/[^a-zA-Z0-9äöüÄÖÜß\s-]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(w => w.length >= 3 && !/^(eine|einen|einer|mit|und|für|der|die|das|bau|baue|erstelle|webseite|website|app|seite|bitte|über|von|zum|zur|moderner|moderne|modernes|schöner|schöne|cooler|coole|einfacher|einfache|kleiner|kleine|großer|große|neuer|neue|neues|interaktiver|interaktive|minimalistischer|minimalistische|mein|meine|einfach|komplette|komplettes)$/i.test(w));
  const raw = (words[0] || 'Projekt').slice(0, 18);
  const title = raw.charAt(0).toUpperCase() + raw.slice(1);
  const slug = raw
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '') || 'projekt';
  return { title, slug, domain: `${slug}.coden.app` };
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
  while ((m = tagRegex.exec(body)) !== null && steps.length < 14) {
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
  // Sanftes Ease-In-Out (kubisch)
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

// Erzeugt ein eigenständiges iframe-Dokument, das exakte Element-Koordinaten in Lesereihenfolge
// an den Canvas meldet und Elemente auf Befehl der Maus Stück für Stück präzise einblendet.
export function buildProgressiveIframeDoc(html = '', css = '', js = '', { pageId = 'home', progressive = true } = {}) {
  let doc = String(html || '').trim();
  if (!doc) {
    doc = '<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"></head><body><main><h1>Vorschau</h1></main></body></html>';
  }

  const safeCss = String(css || '').replace(/<\/style>/gi, '<\\/style>');
  const safeJs = String(js || '').replace(/<\/script>/gi, '<\\/script>');

  doc = doc.replace(/<link[^>]+href=["'](?:\.\/)?style\.css["'][^>]*>/i, '');
  doc = doc.replace(/<script[^>]+src=["'](?:\.\/)?app\.js["'][^>]*><\/script>/i, '');

  const choreoCss = `<style data-coden-choreo>
${safeCss}
${progressive ? `
[data-coden-seq]{opacity:0 !important;transform:translateY(8px) scale(.988) !important;transition:opacity .32s ease, transform .34s cubic-bezier(.22,1,.36,1) !important;}
[data-coden-seq].coden-shown{opacity:1 !important;transform:none !important;}
` : ''}
</style>`;

  const choreoScript = `<script data-coden-choreo>
(function(){
  var PAGE_ID = ${JSON.stringify(String(pageId || 'home'))};
  var PROGRESSIVE = ${progressive ? 'true' : 'false'};
  var SELECTOR = 'header, nav, h1, h2, h3, p, button, form, input, textarea, article, figure, img, canvas, svg, footer, section';
  var KIND_MAP = {HEADER:'nav',NAV:'nav',H1:'heading',H2:'heading',H3:'heading',P:'text',BUTTON:'button',FORM:'form',INPUT:'form',TEXTAREA:'form',ARTICLE:'card',SECTION:'card',FIGURE:'image',IMG:'image',CANVAS:'image',SVG:'image',FOOTER:'footer'};

  function nearlySame(a, b){
    return Math.abs(a.left - b.left) < 16 && Math.abs(a.top - b.top) < 16 && Math.abs(a.width - b.width) < 28 && Math.abs(a.height - b.height) < 28;
  }

  function collect(){
    var vw = window.innerWidth || 1024;
    var vh = window.innerHeight || 720;
    var raw = Array.from(document.querySelectorAll(SELECTOR));
    var scored = [];
    for (var i = 0; i < raw.length; i++) {
      var el = raw[i];
      var r = el.getBoundingClientRect();
      if (r.width < 22 || r.height < 14) continue;
      if (r.bottom < 0 || r.top > vh - 10) continue;
      // Riesige Wrapper-Container überspringen, damit konkrete Elemente genau angefahren werden
      if ((el.tagName === 'SECTION' || el.tagName === 'FORM') && r.width > vw * 0.85 && r.height > vh * 0.65) continue;
      if (scored.some(function(prev){ return nearlySame(prev.r, r); })) continue;
      scored.push({ el: el, r: r });
    }
    // Natürliche Lesereihenfolge: von oben nach unten, dann links nach rechts
    scored.sort(function(a, b){
      if (Math.abs(a.r.top - b.r.top) > 18) return a.r.top - b.r.top;
      return a.r.left - b.r.left;
    });
    var chosen = scored.slice(0, 12);
    var items = [];
    for (var j = 0; j < chosen.length; j++) {
      var node = chosen[j].el;
      var rect = chosen[j].r;
      node.setAttribute('data-coden-seq', String(j));
      if (!PROGRESSIVE) node.classList.add('coden-shown');
      items.push({
        seq: j,
        tag: node.tagName.toLowerCase(),
        kind: KIND_MAP[node.tagName] || 'card',
        label: (node.getAttribute('placeholder') || node.getAttribute('aria-label') || node.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 32),
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        w: Math.round(rect.width),
        h: Math.round(rect.height)
      });
    }
    try {
      window.parent.postMessage({
        type: 'coden:layout',
        pageId: PAGE_ID,
        vw: vw,
        vh: vh,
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
    }
  });

  function schedule(){
    requestAnimationFrame(function(){ setTimeout(collect, 55); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', schedule);
  else schedule();
})();
</script>`;

  const appScript = safeJs ? `<script>\n${safeJs}\n</script>` : '';

  if (/<\/head>/i.test(doc)) {
    doc = doc.replace(/<\/head>/i, `${choreoCss}\n</head>`);
  } else {
    doc = `${choreoCss}\n${doc}`;
  }

  if (/<\/body>/i.test(doc)) {
    doc = doc.replace(/<\/body>/i, `${appScript}\n${choreoScript}\n</body>`);
  } else {
    doc = `${doc}\n${appScript}\n${choreoScript}`;
  }

  return doc;
}

// Verpackt die von Coden Ultra erzeugte Website (+ optionale Unterseiten, falls vorhanden oder angefordert).
export function buildMultiPageWebsitePack(prompt = '', mainHtml = '', mainCss = '', mainJs = '', {
  brandTitle = '',
  extraPages = [],
  singlePage = false
} = {}) {
  const computed = slugifyBrandName(prompt);
  const title = (brandTitle || computed.title).slice(0, 32);
  const slug = title
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '') || computed.slug;
  const brand = { title, slug, domain: `${slug}.coden.app` };

  const primary = { id: 'home', title: 'Startseite', isPrimary: true, html: mainHtml, css: mainCss, js: mainJs };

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
