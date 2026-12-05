// js/canvas-choreographer.js – Autonome Maus-Choreografie für den Erstellen-Canvas.
// Die KI gibt ganz normalen Code / Folien aus. Dieses Modul analysiert das echte Ergebnis,
// misst die realen gerenderten Elemente im Artboard und lässt Codens Mauszeiger alles live
// Schritt für Schritt aufziehen, anklicken, tippen und doppelt prüfen.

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
  img: 'image',
  figure: 'image',
  svg: 'image',
  footer: 'footer'
};

export function describeCursorAction(kind = 'card', label = '') {
  const short = String(label || '').replace(/\s+/g, ' ').trim().slice(0, 26);
  switch (kind) {
    case 'plan': return 'Coden · plant Layout …';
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
    default: return 'Coden · zieht Rahmen …';
  }
}

export function slugifyBrandName(prompt = '') {
  const words = String(prompt || '')
    .replace(/[^a-zA-Z0-9äöüÄÖÜß\s-]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(w => w.length >= 3 && !/^(eine|einen|einer|mit|und|für|der|die|das|bau|baue|erstelle|webseite|website|app|seite|bitte|über|von|zum|zur|moderner|moderne|modernes|schöner|schöne|cooler|coole|einfacher|einfache|kleiner|kleine|großer|große|neuer|neue|neues|interaktiver|interaktive|minimalistischer|minimalistische)$/i.test(w));
  const raw = (words[0] || 'Studio').slice(0, 18);
  const title = raw.charAt(0).toUpperCase() + raw.slice(1);
  const slug = raw
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '') || 'studio';
  return { title, slug, domain: `${slug}.coden.app` };
}

// Reiner, DOM-unabhängiger HTML-Parser für deterministische Bau-Schritte & Unit-Tests
export function extractDomBuildPlan(htmlString = '') {
  const src = String(htmlString || '');
  const bodyMatch = src.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  const body = bodyMatch ? bodyMatch[1] : src;
  const tagRegex = /<(header|nav|h1|h2|h3|p|section|article|form|button|figure|img|footer)\b[^>]*>([\s\S]*?)<\/\1>|<img\b[^>]*>/gi;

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

// Erzeugt ein eigenständiges iframe-Dokument, das die echten gerenderten Element-Koordinaten
// an den Canvas meldet und Elemente auf Befehl der Maus Stück für Stück einblendet.
export function buildProgressiveIframeDoc(html = '', css = '', js = '', { pageId = 'home', progressive = true } = {}) {
  let doc = String(html || '').trim();
  if (!doc) {
    doc = '<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"></head><body><main><h1>Vorschau</h1></main></body></html>';
  }

  const safeCss = String(css || '').replace(/<\/style>/gi, '<\\/style>');
  const safeJs = String(js || '').replace(/<\/script>/gi, '<\\/script>');

  // Externe style.css / app.js Verweise durch Inline-Versionen ersetzen
  doc = doc.replace(/<link[^>]+href=["'](?:\.\/)?style\.css["'][^>]*>/i, '');
  doc = doc.replace(/<script[^>]+src=["'](?:\.\/)?app\.js["'][^>]*><\/script>/i, '');

  const choreoCss = `<style data-coden-choreo>
${safeCss}
${progressive ? `
[data-coden-seq]{opacity:0 !important;transform:translateY(10px) scale(.985) !important;transition:opacity .36s ease, transform .38s cubic-bezier(.22,1,.36,1) !important;}
[data-coden-seq].coden-shown{opacity:1 !important;transform:none !important;}
` : ''}
</style>`;

  const choreoScript = `<script data-coden-choreo>
(function(){
  var PAGE_ID = ${JSON.stringify(String(pageId || 'home'))};
  var PROGRESSIVE = ${progressive ? 'true' : 'false'};
  var SELECTOR = 'header, nav, h1, h2, p, button, form, section, article, figure, img, footer';
  var KIND_MAP = {HEADER:'nav',NAV:'nav',H1:'heading',H2:'heading',P:'text',BUTTON:'button',FORM:'form',SECTION:'card',ARTICLE:'card',FIGURE:'image',IMG:'image',FOOTER:'footer'};

  function collect(){
    var raw = Array.from(document.querySelectorAll(SELECTOR));
    var chosen = [];
    for (var i = 0; i < raw.length && chosen.length < 12; i++) {
      var el = raw[i];
      var r = el.getBoundingClientRect();
      if (r.width < 18 || r.height < 12) continue;
      if (el.tagName === 'SECTION' && chosen.length > 0 && r.height > window.innerHeight * 0.88) continue;
      chosen.push(el);
    }
    var items = [];
    for (var j = 0; j < chosen.length; j++) {
      var node = chosen[j];
      node.setAttribute('data-coden-seq', String(j));
      if (!PROGRESSIVE) node.classList.add('coden-shown');
      var rect = node.getBoundingClientRect();
      items.push({
        seq: j,
        tag: node.tagName.toLowerCase(),
        kind: KIND_MAP[node.tagName] || 'card',
        label: (node.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 32),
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
        vw: window.innerWidth || 960,
        vh: window.innerHeight || 620,
        items: items
      }, '*');
    } catch(_){}
  }

  window.addEventListener('message', function(ev){
    var d = ev && ev.data;
    if (!d || d.pageId && d.pageId !== PAGE_ID) return;
    if (d.type === 'coden:reveal') {
      var el = document.querySelector('[data-coden-seq="' + d.seq + '"]');
      if (el) el.classList.add('coden-shown');
    } else if (d.type === 'coden:revealAll') {
      document.querySelectorAll('[data-coden-seq]').forEach(function(n){ n.classList.add('coden-shown'); });
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function(){ setTimeout(collect, 40); });
  } else {
    setTimeout(collect, 40);
  }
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

// Baut aus der normalen Hauptseite eine kohärente 4-Seiten-Ansicht für den gepunkteten Canvas
// (Startseite + Anmelden + Neu + Pro – passend zur Referenz-Oberfläche).
export function buildMultiPageWebsitePack(prompt = '', mainHtml = '', mainCss = '', mainJs = '') {
  const brand = slugifyBrandName(prompt);
  const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const safeBrand = esc(brand.title);
  const safePrompt = esc(String(prompt || 'Deine neue Web-App').slice(0, 72));

  const subStyle = `*{box-sizing:border-box}
body{margin:0;font-family:Inter,system-ui,-apple-system,sans-serif;background:#ffffff;color:#111827;padding:24px 28px}
.top{display:flex;align-items:center;justify-content:space-between;padding-bottom:14px;border-bottom:1px solid #eef0f4;margin-bottom:24px;font-size:12px}
.top strong{font-size:14px;letter-spacing:-.02em}
.top nav{display:flex;gap:14px;color:#6b7280}
.card{max-width:380px;margin:18px auto;padding:22px;border:1px solid #e5e7eb;border-radius:14px;background:#fff;box-shadow:0 6px 24px rgba(15,23,42,.05)}
h1{margin:0 0 6px;font-size:19px;letter-spacing:-.02em}
p{margin:0 0 16px;color:#6b7280;font-size:12.5px;line-height:1.5}
label{display:block;font-size:11.5px;font-weight:600;margin:10px 0 5px;color:#374151}
input,textarea{width:100%;padding:9px 11px;border-radius:9px;border:1px solid #d1d5db;font:400 12.5px inherit}
.btn{width:100%;margin-top:14px;padding:10px 14px;border:0;border-radius:9px;background:#111827;color:#fff;font:600 12.5px inherit;cursor:pointer}
.btn.blue{background:#2563eb}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:16px}
.tier{padding:18px;border:1px solid #e5e7eb;border-radius:13px}
.tier.feat{border-color:#2563eb;background:#f8faff}
.price{font-size:22px;font-weight:700;margin:8px 0}
ul{margin:10px 0 0;padding-left:16px;color:#4b5563;font-size:12px;line-height:1.7}`;

  const loginHtml = `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>${safeBrand} · Anmelden</title></head><body>
<header class="top"><strong>${safeBrand}</strong><nav><span>Startseite</span><span>Neu</span><span>Pro</span></nav></header>
<section class="card"><h1>Anmelden</h1><p>Melde dich an, um deine Projekte in ${safeBrand} zu verwalten.</p>
<label>E-Mail-Adresse</label><input type="email" value="name@beispiel.de" readonly>
<button class="btn">Mit Konto fortfahren</button></section></body></html>`;

  const createNewHtml = `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>${safeBrand} · Neu</title></head><body>
<header class="top"><strong>${safeBrand}</strong><nav><span>Startseite</span><span>Anmelden</span><span>Pro</span></nav></header>
<section class="card"><h1>Neu erstellen</h1><p>Erstelle direkt einen neuen Eintrag für ${safePrompt}.</p>
<label>Titel</label><input type="text" value="Erster Entwurf" readonly>
<label>Beschreibung</label><textarea rows="2" readonly>Live vorbereitet mit Coden Workspace.</textarea>
<button class="btn blue">Veröffentlichen</button></section></body></html>`;

  const proHtml = `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>${safeBrand} · Pro</title></head><body>
<header class="top"><strong>${safeBrand}</strong><nav><span>Startseite</span><span>Anmelden</span><span>Neu</span></nav></header>
<main><h1>${safeBrand} Pro</h1><p>Mehr Tempo, eigene Domains und Team-Funktionen für ${safeBrand}.</p>
<div class="grid">
  <article class="tier"><strong>Starter</strong><div class="price">0 €</div><ul><li>Unbegrenzte Entwürfe</li><li>Live-Vorschau</li></ul></article>
  <article class="tier feat"><strong>Pro</strong><div class="price">12 €</div><ul><li>Eigene Domain</li><li>Live-Statistiken</li></ul><button class="btn blue">Upgraden</button></article>
</div></main></body></html>`;

  return {
    brand,
    pages: [
      { id: 'home', title: 'Startseite', isPrimary: true, html: mainHtml, css: mainCss, js: mainJs },
      { id: 'login', title: 'Anmelden', isPrimary: false, html: loginHtml, css: subStyle, js: '' },
      { id: 'new', title: 'Neu', isPrimary: false, html: createNewHtml, css: subStyle, js: '' },
      { id: 'pro', title: 'Pro', isPrimary: false, html: proHtml, css: subStyle, js: '' }
    ]
  };
}
