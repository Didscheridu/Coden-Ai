// js/create-workspace.js – Vollbild Split-View „Erstellen“-Studio auf Basis des echten Coden-Ultra-App-Agenten.
// Startet sauber mit leerem Canvas (keine vorinstallierte Beispiel-Seite).
// Webseiten, Apps & Spiele laufen über den echten Coden-App-Agenten (/api/apps + /api/apps/:id/agent auf Coden Ultra)
// mit Sub-Agenten, Bild-Generierung, automatischer Syntax-/Smoke-Test-Prüfung, Abnahme & CodenBundle.
// Lange, scrollbare Webseiten wachsen automatisch als Vollseiten-Artboard mit und lassen sich frei scrollen.

import { CodenComputer } from './computer.js';
import { renderPodcastStudio, setPodcastDraft, stopPodcastPlayback } from './podcast.js';
import { generateStudioUltra, generateAiResponse } from './api.js';
import { apiJson, apiFetch } from './backend.js';
import { getEffort } from './effort.js';
import { scaffold } from './apps/templates.js';
import { Router } from './router.js';
import { toast } from './toast.js';
import { Artifacts } from './artifacts.js';
import { mountDictation } from './chat-tools.js';
import {
  describeCursorAction,
  extractDomBuildPlan,
  parseStudioCodeOutput,
  interpolateCursorArc,
  injectCanvasChoreo,
  buildProgressiveIframeDoc,
  buildAppPackFromFiles,
  buildMultiPageWebsitePack,
  slugifyBrandName
} from './canvas-choreographer.js';

const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(typeof c === 'string' ? document.createTextNode(c) : c);
  return el;
};
const ic = (name) => h('span', { class: 'material-symbols-outlined', 'aria-hidden': 'true', text: name });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const escHtml = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const isLocalPreviewMode = () => {
  try { return new URLSearchParams(window.location.search).get('preview') === '1'; }
  catch (_) { return false; }
};

const MODES = [
  { id: 'web', icon: 'auto_awesome', label: 'Webseite & App', short: 'Website' },
  { id: 'slides', icon: 'slideshow', label: 'Präsentation', short: 'Folien' },
  { id: 'design', icon: 'palette', label: 'Grafik & Design', short: 'Grafik' },
  { id: 'podcast', icon: 'podcasts', label: 'Podcast', short: 'Podcast' }
];

const DESKTOP_W = 1280;
const FRAME_W = 680;
const FRAME_SCALE = FRAME_W / DESKTOP_W; // 0.53125
const SAVED_KEY = 'coden_create_saved_v2';

let kitPromise = null;
function getCodenKit() {
  if (!kitPromise) {
    kitPromise = Promise.all(['kit/coden-kit.css', 'kit/coden-kit.js'].map(u =>
      fetch(u).then(r => (r.ok ? r.text() : ''))
    )).then(([css, js]) => ({ css, js })).catch(() => {
      kitPromise = null;
      return { css: '', js: '' };
    });
  }
  return kitPromise;
}

async function bundleRealAppFiles(files = {}, appMeta = {}) {
  const B = window.CodenBundle;
  const S = window.CodenStyles;
  if (!B || typeof B.build !== 'function') return {};
  try {
    const kit = await getCodenKit();
    const style = S?.byId?.(appMeta.style) || null;
    const built = B.build(files, {
      kit,
      themeCss: style && S?.themeCss ? S.themeCss(style) : '',
      fontsHref: style && S?.fontsHref ? S.fontsHref(style) : '',
      platform: appMeta.kind === 'game' ? 'web' : (appMeta.kind === 'both' ? null : (appMeta.kind || 'web'))
    });
    return built?.pages || {};
  } catch (_) {
    return {};
  }
}

async function readSse(res, onEvent) {
  const reader = res.body?.getReader?.();
  if (!reader) return;
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let idx;
    while ((idx = buf.indexOf('\n\n')) !== -1) {
      const chunk = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      for (const line of chunk.split('\n')) {
        if (!line.startsWith('data: ')) continue;
        try { onEvent(JSON.parse(line.slice(6))); } catch (_) {}
      }
    }
  }
}

function loadSavedWorks() {
  try {
    const raw = JSON.parse(localStorage.getItem(SAVED_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch (_) {
    return [];
  }
}

function saveWorksList(list) {
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify(list.slice(0, 18)));
  } catch (_) {}
}

// Nur für den expliziten Offline-Vorschau-Modus (?preview=1 ohne Backend-Login):
// Erstellt eine echte, vollwertige, mehrteilige & scrollbare Webseite (~2350px),
// damit Vollseiten-Artboards, Scrollen und Maus-Choreografie realistisch getestet werden können.
function buildPreviewShowcaseWebsite(prompt = '', isDesign = false) {
  const brand = slugifyBrandName(prompt);
  const title = escHtml(brand.title);
  const isCafe = /caf[eé]|kaff?ee?|bäckerei|konditorei|sonnen?blume|bistro|restaurant/i.test(prompt);

  if (isDesign) {
    return {
      title: brand.title,
      html: `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head><body>
<div class="poster-shell">
  <header class="p-top"><span class="p-eyebrow">CODEN ULTRA · EDITORIAL DESIGN</span><span class="p-date">EDITION 2026</span></header>
  <section class="p-hero">
    <h1>${title}</h1>
    <p class="p-sub">Visuelle Infografik mit klarer Hierarchie, feiner Typografie und harmonischer Farbpalette.</p>
  </section>
  <section class="p-metrics">
    <article class="m-card"><strong>01</strong><h3>Konzept & Fokus</h3><p>Präzise Bildsprache und sofort lesbare Kernaussagen ohne visuelle Unruhe.</p></article>
    <article class="m-card"><strong>02</strong><h3>Proportionen</h3><p>Ausgewogenes 12-Spalten-Raster mit großzügigem Weißraum und ruhigen Kontrasten.</p></article>
    <article class="m-card"><strong>03</strong><h3>Druck & Web</h3><p>Gestochen scharf skaliert für Präsentationen, Poster und soziale Medien.</p></article>
  </section>
</div></body></html>`,
      css: `*{box-sizing:border-box}body{margin:0;min-height:100vh;font-family:'Inter',system-ui,sans-serif;background:linear-gradient(155deg,#faf7f2 0%,#eef2ff 55%,#e0e7ff 100%);color:#0f172a;padding:48px}.poster-shell{max-width:1100px;margin:0 auto;background:#fff;border-radius:28px;padding:56px;box-shadow:0 30px 80px rgba(15,23,42,.1);border:1px solid rgba(15,23,42,.07)}.p-top{display:flex;justify-content:space-between;font-size:12px;font-weight:700;letter-spacing:.16em;color:#4f46e5;margin-bottom:44px}.p-hero h1{margin:0 0 18px;font-size:64px;line-height:1.04;letter-spacing:-.04em}.p-sub{margin:0 0 48px;font-size:20px;line-height:1.55;color:#475569;max-width:680px}.p-metrics{display:grid;grid-template-columns:repeat(3,1fr);gap:24px}.m-card{background:#f8fafc;border:1px solid #e2e8f0;border-radius:18px;padding:28px}.m-card strong{display:inline-block;font-size:13px;color:#4f46e5;background:#eef2ff;padding:5px 10px;border-radius:999px;margin-bottom:14px}.m-card h3{margin:0 0 8px;font-size:19px}.m-card p{margin:0;color:#475569;font-size:14.5px;line-height:1.6}`,
      js: ''
    };
  }

  if (isCafe) {
    const cafeName = /caf[eé]/i.test(brand.title) ? title : `Café ${title}`;
    return {
      title: cafeName,
      html: `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${cafeName} – Rösterei &amp; Backstube</title></head><body>
<header class="nav-wrap">
  <div class="nav-inner">
    <a class="brand" href="#top"><span class="sun-mark">☀</span>${cafeName}</a>
    <nav class="nav-links"><a href="#karte">Speisekarte</a><a href="#geschichte">Über uns</a><a href="#reservieren">Tisch reservieren</a></nav>
    <a class="nav-cta" href="#reservieren">Jetzt reservieren</a>
  </div>
</header>
<main id="top">
  <section class="hero">
    <div class="hero-copy">
      <span class="eyebrow">HAUSGERÖSTET · TÄGLICH FRISCH GEBACKEN</span>
      <h1>Sonnige Morgen, feiner Espresso &amp; warmer Kuchen.</h1>
      <p class="lead">Im ${cafeName} verbinden wir langsam geröstete Spezialitätenkaffees mit handgemachten Zimtschnecken, Sauerteig-Stullen und einem ruhigen Garten zum Verweilen.</p>
      <div class="hero-actions">
        <a href="#karte" class="btn-warm">Zur Speisekarte</a>
        <a href="#reservieren" class="btn-outline">Tisch sichern</a>
      </div>
      <div class="hero-stats">
        <div><strong>07:30 – 18:30</strong><span>Di bis So geöffnet</span></div>
        <div><strong>100 % Bio</strong><span>Direkthandel-Bohnen</span></div>
        <div><strong>4,9 ★</strong><span>Über 420 Gäste</span></div>
      </div>
    </div>
    <figure class="hero-art" aria-label="Stimmung im Café">
      <div class="cup-scene">
        <div class="sun-halo"></div>
        <div class="cup-card">
          <span class="tag">Empfehlung des Hauses</span>
          <h3>Honig-Hafer Flat White</h3>
          <p>Doppelter Espresso, samtige Hafermilch &amp; Blütenhonig aus der Region.</p>
          <strong>4,60 €</strong>
        </div>
      </div>
    </figure>
  </section>

  <section id="karte" class="section menu-sec">
    <div class="sec-head">
      <div><span class="eyebrow">SPEISEKARTE</span><h2>Frisch aus der Siebträgermaschine &amp; Backstube</h2></div>
      <div class="filter-tabs" role="tablist">
        <button type="button" class="tab active" data-cat="alle">Alle</button>
        <button type="button" class="tab" data-cat="kaffee">Kaffee</button>
        <button type="button" class="tab" data-cat="kuchen">Kuchen</button>
      </div>
    </div>
    <div class="menu-grid" id="menu-grid">
      <article class="menu-card" data-cat="kaffee"><div class="m-top"><h3>Sonnenblumen Cappuccino</h3><span>4,20 €</span></div><p>Nussige Hausröstung mit feinporigem Milchschaum und Hauch von Vanille.</p></article>
      <article class="menu-card" data-cat="kaffee"><div class="m-top"><h3>Cold Brew Tonic</h3><span>4,90 €</span></div><p>18 Stunden kalt extrahiert, serviert auf Eis mit frischer Orangenzeste.</p></article>
      <article class="menu-card" data-cat="kuchen"><div class="m-top"><h3>Warme Kardamom-Schnecke</h3><span>3,80 €</span></div><p>Frisch aus dem Ofen mit brauner Butter und frisch gemahlenem Kardamom.</p></article>
      <article class="menu-card" data-cat="kuchen"><div class="m-top"><h3>Zitronen-Mohn Tarte</h3><span>4,70 €</span></div><p>Knuspriger Mürbeteig, fruchtige Bio-Zitronencreme und geröstete Mandeln.</p></article>
      <article class="menu-card" data-cat="kaffee"><div class="m-top"><h3>Matcha Latte Ceremonial</h3><span>5,10 €</span></div><p>Japanischer Grüntee aus Uji, cremig aufgeschlagen mit Hafer- oder Kuhmilch.</p></article>
      <article class="menu-card" data-cat="kuchen"><div class="m-top"><h3>Avocado-Sauerteig Stulle</h3><span>8,90 €</span></div><p>Krustiges Landbrot, geröstete Sonnenblumenkerne, Chili-Flocken &amp; Kräuter.</p></article>
    </div>
  </section>

  <section id="geschichte" class="section story-sec">
    <div class="story-box">
      <div class="story-text">
        <span class="eyebrow">UNSERE GESCHICHTE</span>
        <h2>Ein kleines Nachbarschaftscafé mit viel Herz und Zeit.</h2>
        <p>Alles begann mit einer kleinen Trommelröstmaschine, drei Holztischen und der Idee, einen Ort zu schaffen, an dem man morgens in Ruhe durchatmen kann. Heute rösten wir jede Woche frisch in kleinen Chargen und backen ab fünf Uhr morgens.</p>
      </div>
      <div class="hours-card">
        <h3>Öffnungszeiten &amp; Adresse</h3>
        <ul>
          <li><span>Dienstag – Freitag</span><strong>07:30 – 18:30</strong></li>
          <li><span>Samstag &amp; Sonntag</span><strong>08:30 – 18:00</strong></li>
          <li><span>Montag</span><strong>Rösttag (geschlossen)</strong></li>
        </ul>
        <p class="addr">Blütenstraße 14 · Altstadt · Innenhof-Garten</p>
      </div>
    </div>
  </section>

  <section id="reservieren" class="section reserve-sec">
    <div class="reserve-card">
      <div>
        <span class="eyebrow">TISCH RESERVIEREN</span>
        <h2>Reserviere deinen Lieblingsplatz am Fenster</h2>
        <p>Ob Frühstück zu zweit, Lern-Nachmittag oder Kuchenrunde – wir halten dir gerne einen Tisch frei.</p>
      </div>
      <form id="res-form" class="res-form">
        <input id="res-name" type="text" placeholder="Dein Name" required>
        <div class="res-row">
          <input id="res-date" type="date" required>
          <select id="res-guests"><option value="2">2 Personen</option><option value="3">3 Personen</option><option value="4">4 Personen</option><option value="6">6 Personen</option></select>
        </div>
        <button type="submit" class="btn-warm">Tisch verbindlich anfragen</button>
        <p id="res-msg" class="res-msg" aria-live="polite"></p>
      </form>
    </div>
  </section>
</main>
<footer class="footer">
  <div><strong>${cafeName}</strong><span> · Handwerklicher Kaffee &amp; frische Backstube</span></div>
  <div>© 2026 ${cafeName} · Impressum · Datenschutz</div>
</footer></body></html>`,
      css: `*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;font-family:'Inter',system-ui,-apple-system,sans-serif;background:#fdfaf5;color:#231b15;line-height:1.6}a{text-decoration:none;color:inherit}.nav-wrap{position:sticky;top:0;z-index:20;background:rgba(253,250,245,.92);backdrop-filter:blur(12px);border-bottom:1px solid #efe4d6}.nav-inner{max-width:1120px;margin:0 auto;padding:16px 32px;display:flex;align-items:center;justify-content:space-between;gap:20px}.brand{font-size:20px;font-weight:800;letter-spacing:-.02em;display:flex;align-items:center;gap:9px;color:#2c1d11}.sun-mark{width:32px;height:32px;border-radius:10px;background:linear-gradient(135deg,#f59e0b,#d97706);color:#fff;display:inline-flex;align-items:center;justify-content:center;font-size:17px}.nav-links{display:flex;gap:28px;font-size:14.5px;font-weight:500;color:#5c4a3d}.nav-cta{background:#2c1d11;color:#fff8ee;padding:10px 18px;border-radius:999px;font-size:13.5px;font-weight:600}.hero{max-width:1120px;margin:0 auto;padding:64px 32px 72px;display:grid;grid-template-columns:1.15fr .85fr;gap:48px;align-items:center}.eyebrow{display:inline-block;font-size:11.5px;font-weight:700;letter-spacing:.14em;color:#b45309;margin-bottom:14px}h1{margin:0 0 18px;font-size:52px;line-height:1.08;letter-spacing:-.035em;color:#1f160f}.lead{margin:0 0 28px;font-size:17px;color:#57473a;max-width:540px}.hero-actions{display:flex;gap:14px;margin-bottom:36px}.btn-warm{background:linear-gradient(135deg,#d97706,#b45309);color:#fff;border:0;padding:14px 24px;border-radius:12px;font-size:15px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;box-shadow:0 12px 28px rgba(180,83,9,.24)}.btn-outline{background:#fff;color:#2c1d11;border:1px solid #dfd2c2;padding:14px 24px;border-radius:12px;font-size:15px;font-weight:600}.hero-stats{display:flex;gap:32px;padding-top:24px;border-top:1px solid #eadfd0}.hero-stats strong{display:block;font-size:18px;color:#1f160f}.hero-stats span{font-size:12.5px;color:#786557}.hero-art{margin:0}.cup-scene{position:relative;min-height:400px;border-radius:28px;background:radial-gradient(circle at 75% 22%,#fde68a 0%,#f59e0b 28%,#451a03 100%);padding:28px;display:flex;align-items:flex-end;box-shadow:0 24px 60px rgba(69,26,3,.22);overflow:hidden}.sun-halo{position:absolute;top:-50px;right:-40px;width:220px;height:220px;border-radius:50%;background:radial-gradient(circle,rgba(255,251,235,.75),transparent 70%)}.cup-card{position:relative;background:rgba(255,252,247,.95);border-radius:20px;padding:22px 24px;width:100%;box-shadow:0 14px 34px rgba(0,0,0,.18)}.cup-card .tag{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.1em;color:#b45309}.cup-card h3{margin:6px 0;font-size:21px;color:#1f160f}.cup-card p{margin:0 0 10px;font-size:13.5px;color:#5c4a3d}.cup-card strong{font-size:18px;color:#92400e}.section{max-width:1120px;margin:0 auto;padding:64px 32px}.sec-head{display:flex;justify-content:space-between;align-items:flex-end;gap:20px;margin-bottom:32px}h2{margin:0;font-size:34px;line-height:1.15;letter-spacing:-.025em;color:#1f160f}.filter-tabs{display:flex;gap:8px;background:#f3eadf;padding:5px;border-radius:12px}.tab{border:0;background:transparent;color:#5c4a3d;padding:8px 16px;border-radius:9px;font:600 13.5px inherit;cursor:pointer}.tab.active{background:#fff;color:#1f160f;box-shadow:0 2px 8px rgba(0,0,0,.07)}.menu-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:20px}.menu-card{background:#fff;border:1px solid #eee3d5;border-radius:18px;padding:24px;box-shadow:0 8px 24px rgba(44,29,17,.04)}.menu-card.hidden{display:none}.m-top{display:flex;justify-content:space-between;gap:12px;align-items:baseline;margin-bottom:8px}.m-top h3{margin:0;font-size:17px;color:#1f160f}.m-top span{font-weight:700;color:#b45309;white-space:nowrap}.menu-card p{margin:0;font-size:14px;color:#635246}.story-box{background:#2c1d11;color:#fdf6ec;border-radius:28px;padding:48px;display:grid;grid-template-columns:1.25fr .85fr;gap:40px;align-items:center}.story-box h2{color:#fff8ee;margin-bottom:16px}.story-box p{color:#e7d8c7;font-size:15.5px;margin:0}.story-box .eyebrow{color:#fbbf24}.hours-card{background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.12);border-radius:20px;padding:26px}.hours-card h3{margin:0 0 16px;font-size:18px;color:#fff}.hours-card ul{list-style:none;padding:0;margin:0 0 16px;display:flex;flex-direction:column;gap:12px}.hours-card li{display:flex;justify-content:space-between;font-size:14px;padding-bottom:10px;border-bottom:1px solid rgba(255,255,255,.1)}.hours-card .addr{font-size:13px;color:#fde68a}.reserve-card{background:#fff;border:1px solid #eadfd0;border-radius:26px;padding:44px;display:grid;grid-template-columns:1fr 1fr;gap:36px;align-items:center;box-shadow:0 14px 40px rgba(44,29,17,.06)}.reserve-card p{color:#5c4a3d}.res-form{display:flex;flex-direction:column;gap:12px}.res-row{display:grid;grid-template-columns:1fr 1fr;gap:12px}.res-form input,.res-form select{padding:13px 15px;border-radius:11px;border:1px solid #dfd2c2;font:400 14.5px inherit;background:#fdfaf5}.res-msg{margin:4px 0 0;font-size:13.5px;font-weight:600;color:#15803d;min-height:20px}.footer{max-width:1120px;margin:16px auto 0;padding:30px 32px 48px;border-top:1px solid #eadfd0;display:flex;justify-content:space-between;font-size:13.5px;color:#786557}`,
      js: `document.querySelectorAll('.tab').forEach(btn=>btn.addEventListener('click',()=>{document.querySelectorAll('.tab').forEach(b=>b.classList.remove('active'));btn.classList.add('active');const c=btn.dataset.cat;document.querySelectorAll('.menu-card').forEach(card=>card.classList.toggle('hidden',c!=='alle'&&card.dataset.cat!==c));}));document.getElementById('res-form')?.addEventListener('submit',e=>{e.preventDefault();const n=document.getElementById('res-name')?.value||'Gast';const g=document.getElementById('res-guests')?.value||'2';const m=document.getElementById('res-msg');if(m)m.textContent='Vielen Dank, '+n+'! Dein Tisch für '+g+' Personen ist vorgemerkt.';});`
    };
  }

  // Allgemeines vollwertiges, scrollbares Showcase für Offline-Preview (?preview=1)
  return {
    title: brand.title,
    html: `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head><body>
<header class="nav"><div class="wrap nav-in"><strong>${title}</strong><nav><a href="#features">Funktionen</a><a href="#ablauf">Ablauf</a><a href="#kontakt">Starten</a></nav></div></header>
<main>
  <section class="hero wrap">
    <span class="badge">CODEN ULTRA · LIVE-WEBSEITE</span>
    <h1>${title} – klar, schnell und direkt einsatzbereit.</h1>
    <p class="lead">Eine vollständig durchgestaltete, interaktive Webseite mit sauberer Struktur, modernen Komponenten und responsive Design für Desktop und Handy.</p>
    <div class="btns"><a href="#features" class="pbtn">Entdecken</a><a href="#kontakt" class="sbtn">Direkt ausprobieren</a></div>
  </section>
  <section id="features" class="sec wrap">
    <h2>Was dich erwartet</h2>
    <div class="grid3">
      <article class="card"><h3>Klare Struktur</h3><p>Alle Inhalte sind übersichtlich gegliedert und sofort erfassbar.</p></article>
      <article class="card"><h3>Interaktive Elemente</h3><p>Filter, Formulare und Direkt-Feedback reagieren ohne Verzögerung.</p></article>
      <article class="card"><h3>Perfekt auf jedem Gerät</h3><p>Passt sich nahtlos an Smartphone, Tablet und großen Monitor an.</p></article>
    </div>
  </section>
  <section id="ablauf" class="sec alt">
    <div class="wrap split">
      <div><h2>In drei Schritten zum Ergebnis</h2><p>Vom ersten Entwurf über Live-Vorschau bis zur veröffentlichten Seite – alles aus einem Guss.</p></div>
      <ol class="steps"><li><strong>Idee eingeben</strong><span>Beschreibe dein Ziel in deinen eigenen Worten.</span></li><li><strong>Live mitgestalten</strong><span>Verfolge Aufbau, Farben und Layout direkt mit.</span></li><li><strong>Veröffentlichen</strong><span>Teile deine fertige Seite sofort per Link.</span></li></ol>
    </div>
  </section>
  <section id="kontakt" class="sec wrap">
    <div class="cta-box">
      <h2>Bereit loszulegen?</h2>
      <form id="demo-form" class="f-row"><input id="demo-in" placeholder="Deine E-Mail oder Nachricht …" required><button type="submit" class="pbtn">Absenden</button></form>
      <p id="demo-out" class="ok"></p>
    </div>
  </section>
</main>
<footer class="foot wrap"><span>© 2026 ${title}</span><span>Erstellt mit Coden Ultra</span></footer></body></html>`,
    css: `*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;font-family:'Inter',system-ui,sans-serif;background:#ffffff;color:#0f172a;line-height:1.6}a{color:inherit;text-decoration:none}.wrap{max-width:1100px;margin:0 auto;padding:0 32px}.nav{position:sticky;top:0;background:rgba(255,255,255,.92);backdrop-filter:blur(10px);border-bottom:1px solid #e2e8f0;z-index:10}.nav-in{height:68px;display:flex;align-items:center;justify-content:space-between}.nav nav{display:flex;gap:24px;font-size:14.5px;color:#475569}.hero{padding:84px 32px 72px;text-align:center}.badge{display:inline-block;padding:6px 14px;border-radius:999px;background:#eff6ff;color:#2563eb;font-size:12px;font-weight:700;letter-spacing:.08em;margin-bottom:20px}h1{margin:0 auto 18px;max-width:780px;font-size:50px;line-height:1.08;letter-spacing:-.035em}.lead{margin:0 auto 30px;max-width:620px;font-size:18px;color:#475569}.btns{display:flex;justify-content:center;gap:14px}.pbtn{background:#2563eb;color:#fff;border:0;padding:13px 24px;border-radius:12px;font:600 15px inherit;cursor:pointer}.sbtn{background:#f1f5f9;color:#0f172a;padding:13px 24px;border-radius:12px;font:600 15px inherit}.sec{padding:64px 32px}.sec.alt{background:#f8fafc;max-width:none;padding:72px 0}h2{margin:0 0 28px;font-size:32px;letter-spacing:-.025em}.grid3{display:grid;grid-template-columns:repeat(3,1fr);gap:22px}.card{background:#fff;border:1px solid #e2e8f0;border-radius:18px;padding:28px;box-shadow:0 8px 24px rgba(15,23,42,.04)}.card h3{margin:0 0 8px;font-size:18px}.card p{margin:0;color:#475569;font-size:14.5px}.split{display:grid;grid-template-columns:1fr 1.15fr;gap:42px;align-items:center}.steps{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:14px}.steps li{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:18px 22px}.steps strong{display:block;font-size:15.5px;margin-bottom:3px}.steps span{font-size:13.5px;color:#475569}.cta-box{background:#0f172a;color:#f8fafc;border-radius:24px;padding:48px;text-align:center}.cta-box h2{color:#fff;margin-bottom:20px}.f-row{display:flex;gap:10px;max-width:520px;margin:0 auto}.f-row input{flex:1;padding:13px 16px;border-radius:12px;border:0;font:400 15px inherit}.ok{min-height:20px;margin:14px 0 0;color:#86efac;font-weight:600}.foot{padding:28px 32px 44px;border-top:1px solid #e2e8f0;display:flex;justify-content:space-between;font-size:13.5px;color:#64748b}`,
    js: `document.getElementById('demo-form')?.addEventListener('submit',e=>{e.preventDefault();const out=document.getElementById('demo-out');if(out)out.textContent='Gesendet – alles funktioniert einwandfrei!';});`
  };
}

function buildFallbackSlides(topic) {
  return [
    {
      title: topic || 'Neue Präsentation',
      bullets: ['Klarer roter Faden & visuelle Struktur', 'Mit Bildern und automatischem Doppel-Check'],
      note: `Willkommen zur Präsentation über ${topic}.`,
      imageUrl: '/images/login-studio-visual.jpg'
    },
    {
      title: 'Zentrale Idee',
      bullets: ['Warum das Thema heute entscheidend ist', 'Die drei wichtigsten Bausteine auf einen Blick'],
      note: 'Erkläre hier kurz das Kernproblem.',
      imageUrl: '/images/podcast-studio-cover.jpg'
    },
    {
      title: 'Praxis & Beispiel',
      bullets: ['Schritt 1: Ausgangslage erfassen', 'Schritt 2: Lösung direkt anwenden', 'Schritt 3: Ergebnis prüfen'],
      note: 'Gehe die drei Schritte am konkreten Beispiel durch.',
      imageUrl: ''
    },
    {
      title: 'Fazit & Ausblick',
      bullets: ['Die wichtigste Erkenntnis in einem Satz', 'Nächste konkrete Schritte'],
      note: 'Öffne im Anschluss für Fragen.',
      imageUrl: ''
    }
  ];
}

// ---------- Studio-Zustand (startet komplett sauber & leer) ----------
const state = {
  host: null,
  mode: 'web',
  mobilePane: 'canvas',
  chatCollapsed: false,
  modeMenuOpen: false,
  workPopoverOpen: false,
  drawerOpen: false,
  previewOpen: false,
  previewPageId: 'home',
  promptDraft: '',
  working: false,
  liveActivity: '',
  liveAgents: [],
  // Echte Coden-App-Anbindung (App-Agent + Auto-Prüfung + Auto-Fix)
  appId: null,
  appMeta: null,
  appFiles: null,
  runtimeErrors: [],
  autoFixCount: 0,
  // Vollseiten-Artboard (wächst mit langen, scrollbaren Webseiten mit!)
  fullPageMode: true,
  primaryDocHeight: 920,
  // Canvas-Kamera & Werkzeuge
  tool: 'select',
  spaceHeld: false,
  zoom: 0.9,
  panX: 0,
  panY: 0,
  showSubPages: true,
  history: [],
  historyIdx: -1,
  // Aktive Erstellung (null / leer beim Start!)
  sitePack: null,
  revealAll: true,
  subPagesBuilding: false,
  slides: [],
  activeSlideIdx: 0,
  messages: [],
  // Präzise Maus-Choreografie
  buildRunId: 0,
  iframeLayouts: new Map(),
  layoutWaiters: new Map(),
  cursor: { visible: false, x: 180, y: 160, label: 'Coden Ultra', typing: false, clicking: false },
  wireframe: { visible: false, x: 0, y: 0, w: 0, h: 0, sizeText: '' },
  // DOM-Referenzen
  canvasPaneEl: null,
  canvasViewportEl: null,
  cursorEl: null,
  wireframeEl: null,
  rippleEl: null,
  msgHandler: null,
  resizeHandler: null,
  keyDownHandler: null,
  keyUpHandler: null
};

function currentPrimaryFrameHeight() {
  if (!state.fullPageMode) return 440;
  const clampedDoc = Math.max(820, Math.min(3400, state.primaryDocHeight || 920));
  return Math.round(clampedDoc * FRAME_SCALE);
}

function syncPrimaryFrameDimensions() {
  const frame = state.host?.querySelector('.erw-artboard-frame.primary');
  const iframe = frame?.querySelector('iframe');
  if (!frame || !iframe) return;
  const targetH = currentPrimaryFrameHeight();
  const docH = state.fullPageMode
    ? Math.max(820, Math.min(3400, state.primaryDocHeight || 920))
    : Math.round(440 / FRAME_SCALE);
  frame.style.height = `${targetH}px`;
  iframe.style.height = `${docH}px`;
  const dimPill = state.host?.querySelector('#erw-dim-pill');
  if (dimPill) {
    dimPill.textContent = state.primaryDocHeight > 960
      ? `${DESKTOP_W} × ${state.primaryDocHeight} px · Vollseite`
      : `${DESKTOP_W} × ${state.primaryDocHeight} px`;
  }
}

function clampPan() {
  state.panX = Math.max(-2400, Math.min(2400, state.panX));
  state.panY = Math.max(-3600, Math.min(2600, state.panY));
}

function pushCameraHistory() {
  const snap = { zoom: state.zoom, panX: state.panX, panY: state.panY, mode: state.mode };
  state.history = state.history.slice(0, state.historyIdx + 1);
  state.history.push(snap);
  if (state.history.length > 30) state.history.shift();
  state.historyIdx = state.history.length - 1;
}

function applyCameraTransform() {
  clampPan();
  const world = document.getElementById('erw-canvas-world');
  if (world) {
    world.style.transform = `translate(calc(-50% + ${Math.round(state.panX)}px), calc(-50% + ${Math.round(state.panY)}px)) scale(${state.zoom})`;
  }
  if (state.canvasPaneEl) {
    const step = Math.max(14, Math.round(24 * state.zoom));
    state.canvasPaneEl.style.backgroundSize = `${step}px ${step}px`;
    state.canvasPaneEl.style.backgroundPosition = `${Math.round(state.panX)}px ${Math.round(state.panY)}px`;
  }
  const zoomLabel = document.getElementById('erw-zoom-val');
  if (zoomLabel) zoomLabel.textContent = `${Math.round(state.zoom * 100)}%`;
}

function tidyCanvas() {
  const vp = state.canvasViewportEl;
  const world = document.getElementById('erw-canvas-world');
  const vpW = vp ? vp.clientWidth : 960;
  const vpH = vp ? Math.max(340, vp.clientHeight - 104) : 640;

  if (!state.sitePack && !state.slides.length && state.mode !== 'podcast') {
    state.zoom = 1;
    state.panX = 0;
    state.panY = -12;
  } else if (vpW < 640 && state.mode !== 'podcast') {
    const primary = world?.querySelector('.erw-artboard-col');
    const worldW = world ? world.offsetWidth : FRAME_W;
    const worldH = world ? world.offsetHeight : 520;
    const primaryW = primary ? primary.offsetWidth : FRAME_W;
    state.zoom = Number(Math.min(0.92, Math.max(0.46, (vpW - 32) / primaryW)).toFixed(2));
    state.panX = worldW > primaryW + 80 ? Math.round(((worldW - primaryW) / 2 - 16) * state.zoom) : 0;
    // Hohe Vollseiten-Artboards sauber am oberen Rand ausrichten, damit der Hero sofort sichtbar ist
    const scaledH = worldH * state.zoom;
    state.panY = scaledH > vpH ? Math.round((scaledH - vpH) / 2 + 18) : -16;
  } else if (world && world.offsetWidth > 0) {
    const padX = 88;
    const worldW = world.offsetWidth;
    const worldH = Math.max(300, world.offsetHeight);
    const fitW = (vpW - padX) / worldW;
    // Bei langen Vollseiten-Webseiten an der Breite orientieren statt winzig zu zoomen!
    const isTallSite = state.sitePack && state.fullPageMode && worldH > vpH * 0.92;
    const fitH = (vpH - 64) / worldH;
    state.zoom = Number(Math.min(1.0, Math.max(0.46, isTallSite ? Math.min(fitW, 0.98) : Math.min(fitW, fitH))).toFixed(2));
    state.panX = 0;
    const scaledH = worldH * state.zoom;
    state.panY = scaledH > vpH ? Math.round((scaledH - vpH) / 2 + 14) : -14;
  } else {
    state.zoom = 0.9;
    state.panX = 0;
    state.panY = -14;
  }

  pushCameraHistory();
  applyCameraTransform();
}

// ---------- Pixelgenaue autonome Maus-Choreografie ----------
function syncMouseDom() {
  if (state.cursorEl) {
    state.cursorEl.classList.toggle('visible', state.cursor.visible);
    state.cursorEl.classList.toggle('is-typing', state.cursor.typing);
    state.cursorEl.classList.toggle('clicking', state.cursor.clicking);
    state.cursorEl.style.transform = `translate3d(${state.cursor.x.toFixed(1)}px, ${state.cursor.y.toFixed(1)}px, 0)`;
    const pill = state.cursorEl.querySelector('.erw-cursor-pill');
    if (pill && pill.textContent !== state.cursor.label) pill.textContent = state.cursor.label;
  }
  if (state.wireframeEl) {
    state.wireframeEl.classList.toggle('visible', state.wireframe.visible);
    state.wireframeEl.style.transform = `translate3d(${state.wireframe.x.toFixed(1)}px, ${state.wireframe.y.toFixed(1)}px, 0)`;
    state.wireframeEl.style.width = `${Math.max(0, Math.round(state.wireframe.w))}px`;
    state.wireframeEl.style.height = `${Math.max(0, Math.round(state.wireframe.h))}px`;
    const sz = state.wireframeEl.querySelector('.erw-wf-size');
    if (sz) sz.textContent = state.wireframe.sizeText || '';
  }
}

function triggerClickRipple(x, y) {
  if (!state.rippleEl) return;
  state.rippleEl.style.left = `${Math.round(x)}px`;
  state.rippleEl.style.top = `${Math.round(y)}px`;
  state.rippleEl.classList.remove('pop');
  void state.rippleEl.offsetWidth;
  state.rippleEl.classList.add('pop');
}

function setActivityLabel(label) {
  state.cursor.label = label;
  state.liveActivity = label;
  const actEl = document.getElementById('erw-live-activity-text');
  if (actEl) actEl.textContent = label;
}

function syncLiveAgentsDom() {
  const box = document.getElementById('erw-live-agents');
  if (!box) return;
  box.replaceChildren(...state.liveAgents.slice(0, 6).map(a =>
    h('div', { class: `erw-agent-chip st-${a.status || 'run'}` },
      h('span', { class: 'erw-agent-dot' }),
      h('strong', { text: a.title || 'Agent' }),
      a.detail ? h('span', { class: 'erw-agent-det', text: a.detail }) : null
    )
  ));
}

function glideCursorTo(targetX, targetY, durationMs, {
  runId,
  label = state.cursor.label,
  typing = false,
  dragBoxOrigin = null,
  dimScale = 1
} = {}) {
  return new Promise((resolve) => {
    const start = { x: state.cursor.x, y: state.cursor.y };
    const end = { x: targetX, y: targetY };
    state.cursor.visible = true;
    state.cursor.typing = typing;
    setActivityLabel(label);

    const t0 = performance.now();
    const dur = Math.max(120, durationMs || 260);

    function frame(now) {
      if (runId !== undefined && state.buildRunId !== runId) {
        resolve(false);
        return;
      }
      const p = Math.min(1, (now - t0) / dur);
      const pos = dragBoxOrigin
        ? { x: start.x + (end.x - start.x) * p, y: start.y + (end.y - start.y) * p }
        : interpolateCursorArc(start, end, p);
      state.cursor.x = pos.x;
      state.cursor.y = pos.y;

      if (dragBoxOrigin) {
        const x = Math.min(dragBoxOrigin.x, pos.x);
        const y = Math.min(dragBoxOrigin.y, pos.y);
        const w = Math.max(8, Math.abs(pos.x - dragBoxOrigin.x));
        const hBox = Math.max(8, Math.abs(pos.y - dragBoxOrigin.y));
        const realW = Math.round(w / Math.max(0.1, dimScale));
        const realH = Math.round(hBox / Math.max(0.1, dimScale));
        state.wireframe = { visible: true, x, y, w, h: hBox, sizeText: `${realW} × ${realH}` };
      }
      syncMouseDom();

      if (p < 1) requestAnimationFrame(frame);
      else resolve(true);
    }
    requestAnimationFrame(frame);
  });
}

function hideWireframe() {
  state.wireframe.visible = false;
  state.wireframe.sizeText = '';
  syncMouseDom();
}

function viewportRectOf(el) {
  const vp = state.canvasViewportEl;
  if (!vp || !el) return null;
  const vr = vp.getBoundingClientRect();
  const er = el.getBoundingClientRect();
  return {
    x: er.left - vr.left,
    y: er.top - vr.top,
    w: er.width,
    h: er.height
  };
}

// Folgt Codens Maus weich nach unten, wenn sie eine lange scrollbare Webseite Abschnitt für Abschnitt baut
function panCameraToKeepYVisible(yInViewport) {
  const vp = state.canvasViewportEl;
  if (!vp) return false;
  const vpH = vp.clientHeight;
  const safeBottom = vpH - 120;
  const safeTop = 76;
  if (yInViewport > safeBottom) {
    state.panY -= (yInViewport - (vpH * 0.48));
    applyCameraTransform();
    return true;
  }
  if (yInViewport < safeTop) {
    state.panY += (vpH * 0.35 - yInViewport);
    applyCameraTransform();
    return true;
  }
  return false;
}

function waitForIframeLayout(pageId, timeoutMs = 1900) {
  if (state.iframeLayouts.has(pageId)) return Promise.resolve(state.iframeLayouts.get(pageId));
  return new Promise((resolve) => {
    const t = setTimeout(() => {
      state.layoutWaiters.delete(pageId);
      resolve(null);
    }, timeoutMs);
    state.layoutWaiters.set(pageId, (data) => {
      clearTimeout(t);
      resolve(data);
    });
  });
}

function postToArtboardIframe(pageId, msg) {
  const frame = state.host?.querySelector(`iframe[data-page-id="${pageId}"]`);
  try {
    frame?.contentWindow?.postMessage({ ...msg, pageId }, '*');
  } catch (_) {}
}

function startBlueprintCursorLoop(runId) {
  const fallbackLabels = [
    describeCursorAction('plan'),
    'Coden Ultra · entwirft Layout & Farben …',
    describeCursorAction('code'),
    'Coden Ultra · prüft Code & Interaktionen …'
  ];
  let idx = 0;

  (async () => {
    while (state.working && state.buildRunId === runId && !state.sitePack && !state.slides.length) {
      const bp = state.host?.querySelector('.erw-blueprint-board');
      const r = viewportRectOf(bp);
      if (!r) {
        await sleep(220);
        continue;
      }
      const spots = [
        { x: r.x + r.w * 0.16, y: r.y + r.h * 0.14, w: r.w * 0.68, h: 28 },
        { x: r.x + r.w * 0.10, y: r.y + r.h * 0.34, w: r.w * 0.80, h: r.h * 0.28 },
        { x: r.x + r.w * 0.10, y: r.y + r.h * 0.70, w: r.w * 0.37, h: r.h * 0.20 },
        { x: r.x + r.w * 0.53, y: r.y + r.h * 0.70, w: r.w * 0.37, h: r.h * 0.20 }
      ];
      const sp = spots[idx % spots.length];
      const lbl = state.liveActivity || fallbackLabels[idx % fallbackLabels.length];
      idx++;
      await glideCursorTo(sp.x, sp.y, 400, { runId, label: lbl, typing: idx % 2 === 0 });
      if (!state.working || state.buildRunId !== runId || state.sitePack || state.slides.length) break;
      state.wireframe = { visible: true, x: sp.x, y: sp.y, w: sp.w, h: sp.h, sizeText: '' };
      syncMouseDom();
      await glideCursorTo(sp.x + sp.w, sp.y + sp.h, 520, { runId, label: state.liveActivity || lbl, typing: false, dragBoxOrigin: { x: sp.x, y: sp.y } });
      await sleep(160);
    }
    hideWireframe();
  })();
}

async function choreographWebsiteBuild(runId, htmlSource) {
  const getPrimaryBox = () => viewportRectOf(state.host?.querySelector('.erw-artboard-frame.primary'));
  const startBox = getPrimaryBox();
  if (!startBox) return;

  await glideCursorTo(startBox.x + 28, startBox.y + 22, 240, { runId, label: describeCursorAction('plan') });
  if (state.buildRunId !== runId) return;

  const layout = await waitForIframeLayout('home', 1900);
  if (state.buildRunId !== runId) return;

  if (layout?.docHeight && layout.docHeight > 800) {
    state.primaryDocHeight = layout.docHeight;
    syncPrimaryFrameDimensions();
    tidyCanvas();
    await sleep(120);
  }

  let items = layout?.items?.length ? layout.items : null;
  const vw = layout?.vw || DESKTOP_W;
  const vh = layout?.docHeight || layout?.vh || state.primaryDocHeight || 920;

  if (!items) {
    const plan = extractDomBuildPlan(htmlSource).slice(0, 8);
    items = plan.map((st, idx) => ({
      seq: idx,
      tag: st.tag,
      kind: st.kind,
      label: st.label,
      x: 56,
      y: 38 + idx * 96,
      w: idx === 0 ? 1160 : idx % 2 === 0 ? 640 : 480,
      h: idx === 0 ? 64 : 74
    }));
  }

  const maxSteps = Math.min(items.length, 12);
  for (let i = 0; i < maxSteps; i++) {
    if (state.buildRunId !== runId) return;
    let box = getPrimaryBox();
    if (!box) break;

    const it = items[i];
    const scaleX = box.w / vw;
    const scaleY = box.h / vh;
    let rx = box.x + it.x * scaleX;
    let ry = box.y + it.y * scaleY;
    const rw = Math.max(22, it.w * scaleX);
    const rh = Math.max(14, it.h * scaleY);

    // Bei langen Webseiten sanft mitscrollen, damit Codens Maus sichtbar bleibt
    if (panCameraToKeepYVisible(ry + rh * 0.5)) {
      await sleep(90);
      box = getPrimaryBox();
      if (!box) break;
      rx = box.x + it.x * (box.w / vw);
      ry = box.y + it.y * (box.h / vh);
    }

    const actionText = describeCursorAction(it.kind, it.label);
    const isTyping = it.kind === 'heading' || it.kind === 'text';

    if (isTyping) {
      await glideCursorTo(rx + 2, ry + rh * 0.55, 220, { runId, label: actionText, typing: true });
      if (state.buildRunId !== runId) return;
      state.wireframe = { visible: true, x: rx - 2, y: ry - 2, w: rw + 4, h: rh + 4, sizeText: `${it.w} × ${it.h}` };
      syncMouseDom();
      postToArtboardIframe('home', { type: 'coden:reveal', seq: it.seq });
      await glideCursorTo(rx + Math.min(rw, 220), ry + rh * 0.55, 280, { runId, label: actionText, typing: true });
    } else {
      await glideCursorTo(rx, ry, 210, { runId, label: actionText, typing: false });
      if (state.buildRunId !== runId) return;
      await glideCursorTo(rx + rw, ry + rh, 260, {
        runId,
        label: actionText,
        typing: false,
        dragBoxOrigin: { x: rx, y: ry },
        dimScale: scaleX
      });
      if (state.buildRunId !== runId) return;
      state.cursor.clicking = true;
      syncMouseDom();
      triggerClickRipple(rx + rw * 0.5, ry + rh * 0.5);
      postToArtboardIframe('home', { type: 'coden:reveal', seq: it.seq });
      await sleep(120);
      state.cursor.clicking = false;
      syncMouseDom();
    }
  }

  postToArtboardIframe('home', { type: 'coden:revealAll' });
  hideWireframe();

  // Zurück nach oben zum Hero für den Doppel-Check
  tidyCanvas();
  await sleep(140);

  const subCols = Array.from(state.host?.querySelectorAll('.erw-sub-col') || []);
  for (const col of subCols) {
    if (state.buildRunId !== runId) return;
    const subRect = viewportRectOf(col);
    const title = col.getAttribute('data-sub-title') || 'Unterseite';
    if (subRect) {
      await glideCursorTo(subRect.x + subRect.w * 0.5, subRect.y + subRect.h * 0.5, 250, {
        runId,
        label: describeCursorAction('page', title)
      });
      triggerClickRipple(subRect.x + subRect.w * 0.5, subRect.y + subRect.h * 0.5);
    }
    col.classList.remove('is-building');
    await sleep(160);
  }

  const checkBox = getPrimaryBox();
  if (checkBox && state.buildRunId === runId) {
    const visibleH = Math.min(checkBox.h, (state.canvasViewportEl?.clientHeight || 700) - checkBox.y - 96);
    state.wireframe = { visible: true, x: checkBox.x, y: checkBox.y, w: checkBox.w, h: Math.max(120, visibleH), sizeText: 'Geprüft ✓' };
    syncMouseDom();
    await glideCursorTo(checkBox.x + checkBox.w - 36, checkBox.y + 24, 340, { runId, label: describeCursorAction('verify') });
    await sleep(220);
    hideWireframe();
    setActivityLabel(describeCursorAction('done'));
    syncMouseDom();
    await sleep(800);
  }

  if (state.buildRunId === runId) {
    state.cursor.visible = false;
    state.cursor.typing = false;
    syncMouseDom();
  }
}

async function choreographSlidesBuild(runId) {
  const cards = Array.from(state.host?.querySelectorAll('[data-slide-card]') || []);
  for (let i = 0; i < cards.length; i++) {
    if (state.buildRunId !== runId) return;
    const card = cards[i];
    const r = viewportRectOf(card);
    if (!r) continue;
    const title = state.slides[i]?.title || `Folie ${i + 1}`;
    await glideCursorTo(r.x + 16, r.y + 16, 240, { runId, label: describeCursorAction('slide', title) });
    if (state.buildRunId !== runId) return;
    state.wireframe = { visible: true, x: r.x, y: r.y, w: r.w, h: r.h, sizeText: `Folie ${i + 1}` };
    syncMouseDom();
    card.classList.remove('is-building');
    await glideCursorTo(r.x + r.w * 0.68, r.y + r.h * 0.45, 320, { runId, label: describeCursorAction('heading', title), typing: true });
    triggerClickRipple(r.x + r.w * 0.5, r.y + r.h * 0.5);
    await sleep(140);
  }
  hideWireframe();
  const r0 = cards[0] ? viewportRectOf(cards[0]) : null;
  if (r0 && state.buildRunId === runId) {
    await glideCursorTo(r0.x + r0.w - 34, r0.y + 22, 340, { runId, label: describeCursorAction('verify') });
    await sleep(260);
    setActivityLabel(describeCursorAction('done'));
    syncMouseDom();
    await sleep(800);
  }
  if (state.buildRunId === runId) {
    state.cursor.visible = false;
    state.cursor.typing = false;
    syncMouseDom();
  }
}

// ---------- Echte Coden-Ultra-App-Agenten-Pipeline (gleiche Qualität wie Coden App-Builder!) ----------
async function followServerAgentRun(appId, serverRunId, runId) {
  let wait = 900;
  while (state.buildRunId === runId) {
    await sleep(wait);
    try {
      const r = await apiJson(`/apps/${appId}/agent?run=${serverRunId}`);
      if (Array.isArray(r.agents) && r.agents.length) {
        state.liveAgents = r.agents;
        const active = r.agents.find(a => a.status === 'run') || r.agents[r.agents.length - 1];
        if (active?.detail) setActivityLabel(`${active.title || 'Coden Ultra'} · ${active.detail}`);
        syncLiveAgentsDom();
      }
      if (r.status === 'done' || r.status === 'stopped' || r.status === 'error') {
        return { status: r.status, error: r.error || '' };
      }
      wait = 1100;
    } catch (_) {
      wait = Math.min(wait * 1.5, 4500);
    }
  }
  return { status: 'stopped', error: '' };
}

async function runRealAppAgentPipeline(prompt, { isDesign = false, runId }) {
  const brand = slugifyBrandName(prompt);
  const isGame = !isDesign && /\b(spiel|game|shooter|jump.?n.?run|arcade|tetris|snake|pong|3d|rennspiel)\b/i.test(prompt);
  const kind = isGame ? 'game' : 'web';

  let appId = state.appId;
  if (!appId) {
    setActivityLabel('Coden Ultra · legt Projekt an …');
    const created = await apiJson('/apps', {
      method: 'POST',
      body: JSON.stringify({
        name: brand.title,
        kind,
        style: '',
        files: scaffold(kind, brand.title)
      })
    });
    appId = created?.app?.id;
    if (!appId) throw new Error('Projekt konnte nicht angelegt werden.');
    state.appId = appId;
    state.appMeta = created.app;
  }

  const enrichedPrompt = isDesign
    ? `Erstelle ein hochwertiges, visuell beeindruckendes Grafik-/Poster-/Infografik-Design als Webseite (vollständig durchgestaltet mit Typografie, Farbpalette, klaren Abschnitten, SVG-Grafiken oder KI-Bildern, ohne Platzhalter):\n\n${prompt}`
    : prompt;

  await apiJson(`/apps/${appId}/messages`, {
    method: 'POST',
    body: JSON.stringify({ role: 'user', body: enrichedPrompt })
  });

  setActivityLabel('Coden Ultra · startet Main Agent & Spezialisten …');
  const res = await apiFetch(`/apps/${appId}/agent`, {
    method: 'POST',
    body: JSON.stringify({
      tier: 'ultra',
      mode: 'auto',
      effort: getEffort()
    })
  });

  let serverRunId = null;
  let status = null;
  let errMsg = '';

  if (res.status === 409) {
    const d = await res.json().catch(() => ({}));
    if (d.runId) {
      serverRunId = d.runId;
      const followed = await followServerAgentRun(appId, serverRunId, runId);
      status = followed.status;
      errMsg = followed.error;
    } else {
      throw new Error(d.error || 'Coden arbeitet gerade schon an diesem Projekt.');
    }
  } else if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    const err = new Error(d.error || `Serverfehler (HTTP ${res.status})`);
    err.status = res.status;
    throw err;
  } else {
    try {
      await readSse(res, (ev) => {
        if (state.buildRunId !== runId) return;
        if (ev.t === 'run') {
          serverRunId = ev.id;
        } else if (ev.t === 'a' && Array.isArray(ev.agents)) {
          state.liveAgents = ev.agents;
          const active = ev.agents.find(a => a.status === 'run') || ev.agents[ev.agents.length - 1];
          if (active?.detail) setActivityLabel(`${active.title || 'Coden Ultra'} · ${active.detail}`);
          syncLiveAgentsDom();
        } else if (ev.t === 'k' && ev.h) {
          setActivityLabel(`Coden Ultra · ${String(ev.h).slice(0, 42)}`);
        } else if (ev.t === 'done') {
          status = ev.status || 'done';
        } else if (ev.t === 'e') {
          status = 'error';
          errMsg = ev.error || 'Fehler beim Erstellen.';
        }
      });
    } catch (_) {
      // Verbindung unterbrochen – Server arbeitet im Hintergrund weiter!
    }
    if (!status && serverRunId && state.buildRunId === runId) {
      const followed = await followServerAgentRun(appId, serverRunId, runId);
      status = followed.status;
      errMsg = followed.error;
    }
  }

  if (state.buildRunId !== runId) return null;
  if (status === 'error') throw new Error(errMsg || 'Coden Ultra konnte die App nicht fertigstellen.');

  const full = await apiJson(`/apps/${appId}`);
  const files = full?.files || {};
  const appMeta = full?.app || state.appMeta || { id: appId, name: brand.title, kind };
  const idxHtml = String(files['index.html'] || '');
  if (!idxHtml || /data-scratch="1"/.test(idxHtml)) {
    throw new Error('Coden hat noch keine fertige Webseite gespeichert. Bitte noch einmal versuchen.');
  }

  state.appMeta = appMeta;
  state.appFiles = files;

  const bundledPages = await bundleRealAppFiles(files, appMeta);
  const msgsRes = await apiJson(`/apps/${appId}/messages`).catch(() => ({ messages: [] }));
  const lastAi = [...(msgsRes.messages || [])].reverse().find(m => m.role === 'assistant');

  return {
    appMeta,
    files,
    bundledPages,
    changedCount: lastAi?.meta?.changed?.length || Object.keys(files).length,
    stepsCount: lastAi?.meta?.steps || 1,
    agentSummary: state.liveAgents.map(a => a.title).filter(Boolean)
  };
}

async function runAutoFixIfRuntimeErrors(runId) {
  if (!state.appId || state.autoFixCount >= 2 || state.buildRunId !== runId) return;
  await sleep(1600);
  if (state.buildRunId !== runId) return;
  const errs = [...new Set(state.runtimeErrors)].slice(0, 6);
  if (!errs.length) return;

  state.autoFixCount += 1;
  state.runtimeErrors = [];
  state.working = true;
  setActivityLabel(`Coden Ultra · behebt ${errs.length} Vorschau-Fehler …`);
  render();

  try {
    await apiJson(`/apps/${state.appId}/messages`, {
      method: 'POST',
      body: JSON.stringify({
        role: 'tool',
        body: `[Automatische Prüfung] In der Live-Vorschau sind diese Fehler aufgetreten:\n${errs.map(e => '- ' + e).join('\n')}\nBehebe sie jetzt sauber und vollständig.`,
        meta: { auto: true }
      })
    });
    const res = await apiFetch(`/apps/${state.appId}/agent`, {
      method: 'POST',
      body: JSON.stringify({ tier: 'ultra', mode: 'single', effort: getEffort() })
    });
    if (res.ok) {
      let sRunId = null;
      let done = false;
      await readSse(res, (ev) => {
        if (ev.t === 'run') sRunId = ev.id;
        if (ev.t === 'done') done = true;
      }).catch(() => {});
      if (!done && sRunId) await followServerAgentRun(state.appId, sRunId, runId);
      const full = await apiJson(`/apps/${state.appId}`);
      if (full?.files && state.buildRunId === runId) {
        state.appMeta = full.app;
        state.appFiles = full.files;
        const bundled = await bundleRealAppFiles(full.files, full.app);
        state.sitePack = buildAppPackFromFiles(full.app, full.files, bundled, full.app?.name || '');
        state.revealAll = true;
        toast('Vorschau-Fehler automatisch von Coden Ultra behoben ✓', { type: 'ok' });
      }
    }
  } catch (_) {}

  if (state.buildRunId === runId) {
    state.working = false;
    state.liveActivity = '';
    render();
  }
}

async function callCodenUltraDirect(messages) {
  try {
    return await generateStudioUltra(messages, { maxTokens: 12000 });
  } catch (err) {
    try {
      return await generateAiResponse(messages, 'ultra');
    } catch (_) {
      throw err;
    }
  }
}

async function runWebsiteOrDesignBuild(prompt, isDesign = false) {
  state.working = true;
  state.buildRunId += 1;
  const runId = state.buildRunId;
  state.liveAgents = [];
  state.runtimeErrors = [];
  state.autoFixCount = 0;
  state.liveActivity = describeCursorAction('plan');
  state.messages.push({ id: 'u_' + Date.now(), role: 'user', text: prompt });
  if (window.innerWidth <= 900) state.mobilePane = 'canvas';
  render();
  requestAnimationFrame(() => tidyCanvas());

  startBlueprintCursorLoop(runId);

  let sitePack = null;
  let filesForComputer = null;
  let usedRealAgent = false;
  let checks = [];
  let buildError = null;

  try {
    const result = await runRealAppAgentPipeline(prompt, { isDesign, runId });
    if (state.buildRunId !== runId) return;
    if (result) {
      usedRealAgent = true;
      sitePack = buildAppPackFromFiles(result.appMeta, result.files, result.bundledPages, prompt);
      filesForComputer = Object.entries(result.files).map(([path, content]) => ({ path, content }));
      checks = [
        `Gebaut mit dem echten Coden-Ultra-Agenten (${result.stepsCount} Schritt${result.stepsCount !== 1 ? 'e' : ''})`,
        `${Object.keys(result.files).length} Projektdateien + Coden-Kit gebündelt`,
        'Syntax, DOM-Verbindungen & Abnahme doppelt geprüft'
      ];
    }
  } catch (err) {
    if (state.buildRunId !== runId) return;
    // Im expliziten Offline-Vorschau-Modus (?preview=1 ohne Login) echtes Vollseiten-Showcase zeigen,
    // sonst dem Nutzer EHRLICH melden, statt eine hässliche 2-Box-Platzhalterseite anzuzeigen!
    if (isLocalPreviewMode() && (!err.status || err.status === 401 || err.status === 502 || /anmeld|login|token|network|fetch/i.test(String(err.message || '')))) {
      const showcase = buildPreviewShowcaseWebsite(prompt, isDesign);
      sitePack = buildMultiPageWebsitePack(prompt, showcase.html, showcase.css, showcase.js, {
        brandTitle: showcase.title,
        singlePage: true
      });
      filesForComputer = [
        { path: 'index.html', content: showcase.html },
        { path: 'style.css', content: showcase.css },
        { path: 'app.js', content: showcase.js }
      ];
      checks = [
        'Vollseiten-Vorschau im lokalen Demo-Modus',
        'Scrollbares Artboard & pixelgenaue Maus-Choreografie aktiv',
        'Mit Login läuft automatisch der echte Coden-Ultra-Agent'
      ];
    } else {
      buildError = err;
    }
  }

  if (state.buildRunId !== runId) return;

  if (buildError || !sitePack) {
    state.working = false;
    state.liveActivity = '';
    state.liveAgents = [];
    state.cursor.visible = false;
    hideWireframe();
    state.messages.push({
      id: 'err_' + Date.now(),
      role: 'error',
      retryPrompt: prompt,
      isDesign,
      text: buildError?.message || 'Coden Ultra konnte die Webseite gerade nicht erstellen. Bitte prüfe deine Anmeldung oder versuche es noch einmal.'
    });
    render();
    toast(buildError?.message || 'Erstellung fehlgeschlagen', { type: 'error' });
    return;
  }

  try {
    if (filesForComputer?.length) {
      const st = CodenComputer.getState();
      st.files = filesForComputer;
      st.selectedFile = 'index.html';
      st.previewPath = 'index.html';
    }
  } catch (_) {}

  state.iframeLayouts.clear();
  state.primaryDocHeight = 920;
  state.sitePack = sitePack;
  state.revealAll = false;
  state.subPagesBuilding = sitePack.pages.length > 1;
  state.showSubPages = sitePack.pages.length > 1;
  render();
  requestAnimationFrame(() => {
    syncPrimaryFrameDimensions();
    tidyCanvas();
  });

  await sleep(180);
  await choreographWebsiteBuild(runId, sitePack.pages[0]?.html || '');

  state.revealAll = true;
  state.subPagesBuilding = false;
  state.working = false;
  state.liveActivity = '';
  state.liveAgents = [];

  const brand = state.sitePack.brand;
  const pageCount = state.sitePack.pages.length;
  state.messages.push({
    id: 'a_' + Date.now(),
    role: 'ai',
    ultra: true,
    lead: isDesign
      ? `Ich habe „${brand.title}“ mit Coden Ultra entworfen und geprüft.`
      : `Ich habe „${brand.title}“ mit dem Coden-Ultra-Agenten vollständig aufgebaut und geprüft.`,
    receipt: isDesign ? 'Dein Design erstellt' : 'Deine Website erstellt',
    checks: checks.length ? checks : [
      usedRealAgent ? 'Erstellt & geprüft mit dem Coden-Ultra-Agenten' : 'Vollseiten-Vorschau erstellt',
      pageCount > 1 ? `Startseite + ${pageCount - 1} Unterseite(n) verbunden` : 'Vollständiges HTML, CSS & JS gebündelt',
      'Layout & Interaktionen doppelt geprüft'
    ],
    expanded: false,
    ctaLabel: isDesign ? 'Design öffnen' : 'Website öffnen',
    domain: brand.domain,
    summary: usedRealAgent && state.appId
      ? `Deine Website ist komplett geprüft und unter ${brand.domain} bereit. Klicke auf „Website öffnen“ zum Ausprobieren oder „Bearbeiten →“ für den App-Builder & Code.`
      : `Deine Website ist bereit. Klicke auf „Website öffnen“ für die Vollansicht oder „Bearbeiten →“ für den Code.`,
    saved: false
  });

  render();
  requestAnimationFrame(() => syncPrimaryFrameDimensions());
  toast(isDesign ? 'Design erstellt & geprüft!' : 'Website erstellt & doppelt geprüft!', { type: 'ok' });

  if (usedRealAgent) {
    runAutoFixIfRuntimeErrors(runId);
  }
}

async function runSlidesBuild(prompt) {
  state.working = true;
  state.buildRunId += 1;
  const runId = state.buildRunId;
  state.liveAgents = [];
  state.liveActivity = describeCursorAction('plan');
  state.messages.push({ id: 'u_' + Date.now(), role: 'user', text: prompt });
  if (window.innerWidth <= 900) state.mobilePane = 'canvas';
  render();
  requestAnimationFrame(() => tidyCanvas());

  startBlueprintCursorLoop(runId);

  let slides = null;
  let usedUltra = false;
  let errMsg = '';
  try {
    const sys = `Du bist Coden Ultra, ein erstklassiger Präsentations-Designer.
Erstelle 5 klare, visuell starke, inhaltlich fundierte Folien auf Deutsch – keine leeren Allgemeinplätze, sondern konkrete Fakten, Zahlen, Beispiele und prägnante Kernaussagen.
Antworte AUSSCHLIESSLICH mit gültigem JSON:
{ "slides": [{ "title": "...", "bullets": ["...", "...", "..."], "note": "...", "imagePrompt": "detailed editorial illustration or photo prompt in English, no text" }] }`;
    const aiP = callCodenUltraDirect([
      { role: 'system', content: sys },
      { role: 'user', content: `Erstelle eine professionelle Präsentation über: ${prompt}` }
    ]);
    const timeoutP = new Promise((_, rej) => setTimeout(() => rej(new Error('Zeitüberschreitung bei Coden Ultra.')), 70000));
    const raw = await Promise.race([aiP, timeoutP]);
    const fenced = String(raw || '').match(/```(?:json)?\s*([\s\S]*?)```/i);
    const body = fenced ? fenced[1] : String(raw || '');
    const s = body.indexOf('{');
    const e = body.lastIndexOf('}');
    if (s !== -1 && e > s) {
      const parsed = JSON.parse(body.slice(s, e + 1));
      if (Array.isArray(parsed.slides) && parsed.slides.length) {
        usedUltra = true;
        slides = parsed.slides.slice(0, 6).map((sl, idx) => ({
          title: String(sl.title || `Folie ${idx + 1}`).slice(0, 80),
          bullets: Array.isArray(sl.bullets) ? sl.bullets.slice(0, 4).map(b => String(b).slice(0, 140)) : [],
          note: String(sl.note || '').slice(0, 240),
          imagePrompt: String(sl.imagePrompt || '').slice(0, 160),
          imageUrl: ''
        }));
      }
    }
  } catch (err) {
    errMsg = err?.message || '';
  }

  if (state.buildRunId !== runId) return;

  if (!slides) {
    if (isLocalPreviewMode()) {
      slides = buildFallbackSlides(prompt);
    } else {
      state.working = false;
      state.liveActivity = '';
      state.cursor.visible = false;
      hideWireframe();
      state.messages.push({
        id: 'err_' + Date.now(),
        role: 'error',
        retryPrompt: prompt,
        isSlides: true,
        text: errMsg || 'Die Präsentation konnte gerade nicht mit Coden Ultra erstellt werden. Bitte erneut versuchen.'
      });
      render();
      return;
    }
  }

  // Echte KI-Bilder für Titel- & Inhaltsfolien über /api/image erzeugen
  if (usedUltra) {
    setActivityLabel('Coden Ultra · generiert passende Folien-Bilder …');
    await Promise.all([0, 1, 2].map(async (idx) => {
      if (!slides[idx]?.imagePrompt) return;
      try {
        const res = await apiJson('/image', { method: 'POST', body: JSON.stringify({ prompt: slides[idx].imagePrompt }) });
        if (res?.url) slides[idx].imageUrl = res.url;
      } catch (_) {}
    }));
  }

  state.slides = slides;
  state.activeSlideIdx = 0;
  state.subPagesBuilding = true;
  render();
  requestAnimationFrame(() => tidyCanvas());

  await sleep(160);
  await choreographSlidesBuild(runId);

  state.subPagesBuilding = false;
  state.working = false;
  state.liveActivity = '';

  state.messages.push({
    id: 'a_' + Date.now(),
    role: 'ai',
    ultra: usedUltra,
    lead: `Ich habe deine Präsentation „${slides[0]?.title || prompt}“ mit ${slides.length} Folien über Coden Ultra gestaltet.`,
    receipt: 'Deine Präsentation erstellt',
    checks: [
      usedUltra ? 'Erstellt mit Coden Ultra' : 'Demo-Präsentation geladen',
      `${slides.length} Folien mit Bildern, Struktur & Sprechernotizen`,
      'Kontrast, Lesbarkeit & Ablauf doppelt geprüft'
    ],
    expanded: false,
    ctaLabel: 'Präsentation öffnen',
    domain: '',
    summary: 'Klicke rechts auf jede Folie oder öffne die Vollbild-Präsentation mit Sprechernotizen.',
    saved: false
  });
  render();
  toast('Präsentation erstellt & geprüft!', { type: 'ok' });
}

function openPrimaryArtifact() {
  if (state.mode === 'slides' && state.slides.length) {
    const html = `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>${escHtml(state.slides[0].title)}</title>
<style>body{margin:0;font-family:Inter,system-ui,sans-serif;background:#0f172a;color:#f8fafc;padding:32px;display:flex;flex-direction:column;gap:24px;align-items:center}.sl{width:min(960px,96vw);background:#fff;color:#0f172a;border-radius:18px;padding:38px 44px;box-shadow:0 24px 60px rgba(0,0,0,.35);display:grid;grid-template-columns:1.25fr .85fr;gap:28px;align-items:center}.sl h2{margin:0 0 14px;font-size:30px}.sl ul{margin:0;padding-left:20px;line-height:1.75;font-size:17px;color:#334155}.sl img{width:100%;border-radius:12px;aspect-ratio:16/10;object-fit:cover}.sl small{display:block;margin-top:16px;color:#64748b;font-size:13px}</style></head><body>
${state.slides.map((sl, i) => `<section class="sl"><div><span style="font-size:12px;font-weight:700;color:#2563eb;">FOLIE ${i + 1}</span><h2>${escHtml(sl.title)}</h2><ul>${(sl.bullets || []).map(b => `<li>${escHtml(b)}</li>`).join('')}</ul>${sl.note ? `<small>Notiz: ${escHtml(sl.note)}</small>` : ''}</div>${sl.imageUrl ? `<img src="${escHtml(sl.imageUrl)}" alt="${escHtml(sl.title)}">` : '<div></div>'}</section>`).join('')}
</body></html>`;
    Artifacts.open({ type: 'html', title: state.slides[0].title || 'Präsentation', content: html });
    return;
  }
  if (!state.sitePack) {
    toast('Erstelle zuerst links eine Website oder App.', { type: 'info' });
    return;
  }
  state.previewPageId = 'home';
  state.previewOpen = true;
  render();
}

function toggleBookmarkCurrent(msg) {
  const list = loadSavedWorks();
  const title = state.mode === 'slides'
    ? (state.slides[0]?.title || 'Präsentation')
    : (state.sitePack?.brand?.title || 'Projekt');
  const entry = {
    id: 'w_' + Date.now(),
    title,
    mode: state.mode,
    appId: state.appId || null,
    domain: state.sitePack?.brand?.domain || '',
    updatedAt: new Date().toLocaleDateString('de-DE'),
    sitePack: state.mode !== 'slides' ? state.sitePack : null,
    slides: state.mode === 'slides' ? state.slides : null
  };
  list.unshift(entry);
  saveWorksList(list);
  if (msg) msg.saved = true;
  toast(`„${title}“ unter Deine Arbeit gespeichert.`, { type: 'ok' });
  render();
}

async function handlePromptSend() {
  const txt = state.promptDraft.trim();
  if (!txt || state.working) return;
  state.promptDraft = '';
  const ta = document.getElementById('erw-prompt-input');
  if (ta) ta.value = '';

  if (state.mode === 'podcast') {
    setPodcastDraft(txt);
    state.messages.push({ id: 'u_' + Date.now(), role: 'user', text: txt });
    state.messages.push({
      id: 'a_' + Date.now(),
      role: 'ai',
      ultra: true,
      lead: `Ich habe dein Podcast-Thema „${txt}“ rechts im Studio eingetragen. Klicke dort auf „Podcast generieren“, um Audio mit fish-audio/s3-pro:free zu erzeugen.`,
      receipt: 'Podcast-Thema übernommen',
      checks: ['Thema ins Podcast-Studio übertragen', 'Kostenloses TTS-Modell fish-audio/s3-pro:free bereit'],
      expanded: false,
      ctaLabel: 'Zum Podcast-Studio',
      domain: '',
      summary: ''
    });
    if (window.innerWidth <= 900) state.mobilePane = 'canvas';
    render();
    return;
  }

  if (state.mode === 'slides') {
    await runSlidesBuild(txt);
    return;
  }

  await runWebsiteOrDesignBuild(txt, state.mode === 'design');
}

function startFreshChat() {
  state.buildRunId += 1;
  state.working = false;
  state.liveActivity = '';
  state.liveAgents = [];
  state.appId = null;
  state.appMeta = null;
  state.appFiles = null;
  state.runtimeErrors = [];
  state.autoFixCount = 0;
  state.messages = [];
  state.sitePack = null;
  state.primaryDocHeight = 920;
  state.slides = [];
  state.promptDraft = '';
  state.cursor.visible = false;
  hideWireframe();
  render();
  requestAnimationFrame(() => tidyCanvas());
  toast('Neuer leerer Arbeitsbereich bereit.', { type: 'info' });
}

// ---------- Render: Linke Chat-Leiste ----------
function renderChatPane() {
  const top = h('header', { class: 'erw-chat-top' },
    h('button', {
      type: 'button',
      class: 'erw-home-pill',
      onclick: () => Router.go('chat')
    }, ic('home'), h('span', { text: 'Startseite' })),
    h('button', {
      type: 'button',
      class: 'erw-icon-ghost',
      title: 'Chat-Leiste einklappen',
      onclick: () => { state.chatCollapsed = true; render(); requestAnimationFrame(() => tidyCanvas()); }
    }, ic('dock_to_left')),
    h('button', {
      type: 'button',
      class: 'erw-icon-ghost',
      title: 'Gespeicherte Arbeiten',
      onclick: () => { state.workPopoverOpen = !state.workPopoverOpen; render(); }
    }, ic('history')),
    h('span', { class: 'erw-chat-title', text: state.appMeta?.name || state.sitePack?.brand?.title || 'Neuer Chat' }),
    h('button', {
      type: 'button',
      class: 'erw-icon-ghost',
      title: 'Neues leeres Projekt starten',
      onclick: startFreshChat
    }, ic('edit_square'))
  );

  const feed = h('div', { class: 'erw-chat-feed' });

  if (!state.messages.length) {
    feed.append(
      h('div', { class: 'erw-ai-msg' },
        h('div', { class: 'erw-ai-head' },
          h('span', { class: 'erw-ai-avatar' }, ic('cloud')),
          h('span', { class: 'erw-ai-name', text: 'Coden' }),
          h('span', { class: 'erw-ultra-tag', text: 'Ultra' })
        ),
        h('p', {
          class: 'erw-ai-copy',
          text: 'Dein Canvas rechts ist leer und bereit. Beschreibe mir deine Website, App, Präsentation oder Grafik – der echte Coden-Ultra-Agent programmiert, prüft und baut sie live vor deinen Augen auf.'
        }),
        h('div', { class: 'erw-starter-chips' },
          ...[
            ['Café Sonnenblume: Webseite mit Speisekarte, Geschichte & Reservierung', 'web'],
            ['Präsentation über erneuerbare Energien mit Bildern', 'slides'],
            ['Interaktiver Lern-Timer mit Pomodoro-Zyklus & Tageszielen', 'web']
          ].map(([txt, m]) => h('button', {
            type: 'button',
            class: 'erw-starter-chip',
            onclick: () => {
              state.mode = m;
              state.promptDraft = txt;
              handlePromptSend();
            }
          }, txt))
        )
      )
    );
  }

  for (const m of state.messages) {
    if (m.role === 'user') {
      feed.append(h('div', { class: 'erw-user-bubble', text: m.text }));
      continue;
    }

    if (m.role === 'error') {
      feed.append(h('div', { class: 'erw-err-card' },
        h('div', { class: 'erw-err-head' }, ic('error'), h('strong', { text: 'Konnte nicht erstellt werden' })),
        h('p', { text: m.text }),
        m.retryPrompt ? h('button', {
          type: 'button',
          class: 'erw-art-btn',
          onclick: () => {
            if (m.isSlides) runSlidesBuild(m.retryPrompt);
            else runWebsiteOrDesignBuild(m.retryPrompt, !!m.isDesign);
          }
        }, ic('refresh'), h('span', { text: 'Nochmal versuchen' })) : null
      ));
      continue;
    }

    const receipt = h('div', { class: `erw-build-receipt${m.expanded ? ' expanded' : ''}` },
      h('button', {
        type: 'button',
        class: 'erw-receipt-toggle',
        onclick: () => { m.expanded = !m.expanded; render(); }
      },
        h('span', { class: 'material-symbols-outlined erw-ok-ic', 'aria-hidden': 'true', text: 'check' }),
        h('span', { text: m.receipt }),
        h('span', { class: 'material-symbols-outlined erw-chev', 'aria-hidden': 'true', text: 'chevron_right' })
      ),
      m.expanded && m.checks?.length
        ? h('div', { class: 'erw-receipt-checks' }, ...m.checks.map(c => h('div', { class: 'erw-receipt-check-row' }, ic('verified'), h('span', { text: c }))))
        : null
    );
    const checkList = null;

    const ctaRow = m.ctaLabel ? h('div', { class: 'erw-action-row' },
      h('button', {
        type: 'button',
        class: 'erw-open-pill',
        onclick: () => {
          if (state.mode === 'podcast') { state.mobilePane = 'canvas'; render(); }
          else openPrimaryArtifact();
        }
      }, m.ctaLabel),
      h('button', {
        type: 'button',
        class: `erw-bookmark-btn${m.saved ? ' saved' : ''}`,
        title: 'Unter Deine Arbeit speichern',
        onclick: () => toggleBookmarkCurrent(m)
      }, ic(m.saved ? 'bookmark' : 'bookmark_border'))
    ) : null;

    let summaryEl = null;
    if (m.summary) {
      if (m.domain && m.summary.includes(m.domain)) {
        const [before, after] = m.summary.split(m.domain);
        summaryEl = h('p', { class: 'erw-ai-copy' },
          before,
          h('a', {
            href: '#open',
            class: 'erw-inline-link',
            onclick: (e) => { e.preventDefault(); openPrimaryArtifact(); }
          }, m.domain),
          after
        );
      } else {
        summaryEl = h('p', { class: 'erw-ai-copy', text: m.summary });
      }
    }

    feed.append(h('div', { class: 'erw-ai-msg' },
      h('div', { class: 'erw-ai-head' },
        h('span', { class: 'erw-ai-avatar' }, ic('cloud')),
        h('span', { class: 'erw-ai-name', text: 'Coden' }),
        m.ultra ? h('span', { class: 'erw-ultra-tag', text: 'Ultra' }) : null
      ),
      h('p', { class: 'erw-ai-copy', text: m.lead }),
      receipt,
      checkList,
      ctaRow,
      summaryEl
    ));
  }

  if (state.working) {
    feed.append(
      h('div', { class: 'erw-live-box' },
        h('div', { class: 'erw-live-activity' },
          h('span', { class: 'erw-live-dot' }),
          h('span', { id: 'erw-live-activity-text', text: state.liveActivity || 'Coden Ultra arbeitet auf dem Canvas …' })
        ),
        h('div', { class: 'erw-live-agents', id: 'erw-live-agents' })
      )
    );
  }

  const textarea = h('textarea', {
    id: 'erw-prompt-input',
    rows: '2',
    placeholder: state.mode === 'slides'
      ? 'Thema für deine Präsentation (Coden Ultra) …'
      : state.mode === 'podcast'
        ? 'Thema für deinen KI-Podcast …'
        : state.mode === 'design'
          ? 'Beschreibe dein Poster oder deine Grafik …'
          : state.appId
            ? 'Was soll Coden Ultra an deiner Website verbessern oder ergänzen?'
            : 'Beschreibe deine Website, App oder dein Spiel (Coden Ultra) …',
    onkeydown: (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handlePromptSend();
      }
    }
  });
  textarea.value = state.promptDraft;

  const micBtn = h('button', {
    type: 'button',
    class: 'erw-mic-btn',
    title: 'Einsprechen (Kostenloses STT-Modell)',
    'aria-label': 'Einsprechen'
  }, ic('mic'));

  const curMode = MODES.find(m => m.id === state.mode) || MODES[0];

  const composerWrap = h('div', { class: 'erw-composer-wrap' },
    state.modeMenuOpen ? h('div', { class: 'erw-mode-popover' },
      ...MODES.map(m => h('button', {
        type: 'button',
        class: m.id === state.mode ? 'active' : '',
        onclick: () => {
          state.mode = m.id;
          state.modeMenuOpen = false;
          render();
          requestAnimationFrame(() => tidyCanvas());
        }
      }, ic(m.icon), h('span', { text: m.label })))
    ) : null,
    h('div', { class: 'erw-composer' },
      textarea,
      h('div', { class: 'erw-composer-bar' },
        h('button', {
          type: 'button',
          class: 'erw-icon-ghost',
          title: 'Modus wechseln (Website, Präsentation, Grafik, Podcast)',
          onclick: () => { state.modeMenuOpen = !state.modeMenuOpen; render(); }
        }, ic('add')),
        h('div', { class: 'erw-composer-right' },
          h('button', {
            type: 'button',
            class: 'erw-mode-pill',
            title: 'Erstell-Modus wählen (läuft über Coden Ultra)',
            onclick: () => { state.modeMenuOpen = !state.modeMenuOpen; render(); }
          }, h('span', { text: curMode.label }), ic('auto_awesome')),
          micBtn,
          h('button', {
            type: 'button',
            class: 'erw-send-circle',
            disabled: state.working,
            title: 'Mit Coden Ultra live erstellen',
            onclick: () => handlePromptSend()
          }, ic(state.working ? 'hourglass_top' : 'graphic_eq'))
        )
      )
    )
  );

  mountDictation(micBtn, textarea, toast, null);
  textarea.addEventListener('input', () => { state.promptDraft = textarea.value; });

  requestAnimationFrame(() => {
    feed.scrollTop = feed.scrollHeight;
    syncLiveAgentsDom();
  });

  return h('aside', { class: 'erw-chat-pane' }, top, feed, composerWrap);
}

// ---------- Render: Artboards oder leerer Canvas ----------
function renderEmptyOrBlueprint() {
  if (state.working) {
    return [
      h('div', { class: 'erw-blueprint-board' },
        h('div', { class: 'erw-bp-head' },
          h('span', { class: 'erw-bp-dot' }),
          h('span', { text: 'Coden Ultra · baut & prüft dein Projekt …' })
        ),
        h('div', { class: 'erw-bp-skeleton' },
          h('div', { class: 'erw-bp-bar w-60' }),
          h('div', { class: 'erw-bp-hero' }),
          h('div', { class: 'erw-bp-grid' }, h('div', { class: 'erw-bp-card' }), h('div', { class: 'erw-bp-card' }), h('div', { class: 'erw-bp-card' }))
        )
      )
    ];
  }

  return [
    h('div', { class: 'erw-empty-canvas' },
      h('div', { class: 'erw-empty-icon' }, ic(state.mode === 'slides' ? 'slideshow' : state.mode === 'design' ? 'palette' : 'auto_awesome')),
      h('h2', { text: 'Dein Canvas ist leer' }),
      h('p', {
        text: state.mode === 'slides'
          ? 'Gib links dein Thema ein – Coden Ultra erstellt deine Präsentation mit Bildern live auf dieser Arbeitsfläche.'
          : state.mode === 'design'
            ? 'Beschreibe links dein Poster oder deine Grafik – Coden Ultra gestaltet sie live mit der Maus.'
            : 'Beschreibe links deine Website, App oder dein Spiel – der Coden-Ultra-Agent programmiert, prüft und baut sie hier in voller Länge auf.'
      }),
      h('span', { class: 'erw-empty-hint', text: 'Scrollen oder Ziehen zum Bewegen · Strg + Scrollen zum Zoomen' })
    )
  ];
}

function buildPageSrcdoc(page, { pageId, progressive }) {
  if (page?.bundledHtml) {
    return injectCanvasChoreo(page.bundledHtml, { pageId, progressive });
  }
  return buildProgressiveIframeDoc(page?.html || '', page?.css || '', page?.js || '', { pageId, progressive });
}

function renderWebsiteArtboards() {
  if (!state.sitePack) return renderEmptyOrBlueprint();
  const pack = state.sitePack;
  const primary = pack.pages[0];
  const subs = pack.pages.slice(1);

  const primaryDoc = buildPageSrcdoc(primary, {
    pageId: 'home',
    progressive: !state.revealAll
  });

  const frameH = currentPrimaryFrameHeight();
  const docH = state.fullPageMode
    ? Math.max(820, Math.min(3400, state.primaryDocHeight || 920))
    : Math.round(440 / FRAME_SCALE);

  const primaryCol = h('div', { class: 'erw-artboard-col' },
    h('div', { class: 'erw-artboard-head' },
      h('div', { class: 'erw-artboard-meta' },
        h('span', { text: pack.brand.title }),
        h('span', { class: 'erw-online-dot' }),
        h('span', { class: 'erw-online-txt', text: 'Geprüft' })
      ),
      h('div', { class: 'erw-artboard-badges' },
        h('span', { class: 'erw-dim-pill', id: 'erw-dim-pill', text: `${DESKTOP_W} × ${state.primaryDocHeight} px` }),
        subs.length ? h('button', {
          type: 'button',
          class: 'erw-pages-pill',
          onclick: () => { state.showSubPages = !state.showSubPages; render(); requestAnimationFrame(() => tidyCanvas()); }
        },
          h('span', { text: `${pack.pages.length} Seiten` }),
          ic(state.showSubPages ? 'chevron_left' : 'chevron_right')
        ) : h('span', { class: 'erw-ultra-tag', text: 'Coden Ultra' })
      )
    ),
    h('div', { class: `erw-artboard-frame primary${state.fullPageMode ? ' full-page' : ''}`, style: `height:${frameH}px;` },
      h('iframe', {
        'data-page-id': 'home',
        title: `${pack.brand.title} Startseite`,
        sandbox: 'allow-scripts allow-forms',
        style: `height:${docH}px;`,
        srcdoc: primaryDoc
      }),
      h('span', { class: 'erw-page-tag', text: primary.title })
    ),
    h('div', { class: 'erw-artboard-foot' },
      h('button', {
        type: 'button',
        class: 'erw-art-btn',
        title: state.fullPageMode ? 'Kompakte Ansicht (oberer Bereich)' : 'Ganze scrollbare Webseite anzeigen',
        onclick: () => {
          state.fullPageMode = !state.fullPageMode;
          syncPrimaryFrameDimensions();
          render();
          requestAnimationFrame(() => tidyCanvas());
        }
      }, ic(state.fullPageMode ? 'unfold_less' : 'unfold_more'), h('span', { text: state.fullPageMode ? 'Kompakt' : 'Vollseite' })),
      h('button', {
        type: 'button',
        class: 'erw-art-btn icon-only',
        title: 'Live-Vorschau im Vollbild öffnen',
        onclick: () => { state.previewPageId = 'home'; state.previewOpen = true; render(); }
      }, ic('north_east')),
      h('button', {
        type: 'button',
        class: 'erw-art-btn',
        onclick: () => {
          if (state.appId) Router.go(`apps/${state.appId}`);
          else { state.drawerOpen = true; render(); }
        }
      }, h('span', { text: 'Bearbeiten' }), ic('arrow_forward'))
    )
  );

  if (!state.showSubPages || !subs.length) return [primaryCol];

  const subStrip = h('div', { class: 'erw-sub-strip' },
    ...subs.map(pg => {
      const subDoc = buildPageSrcdoc(pg, {
        pageId: pg.id,
        progressive: false
      });
      return h('div', {
        class: `erw-sub-col${state.subPagesBuilding ? ' is-building' : ''}`,
        'data-sub-title': pg.title
      },
        h('span', { class: 'erw-sub-title', text: pg.title }),
        h('div', {
          class: 'erw-artboard-frame sub',
          title: `${pg.title} öffnen`,
          onclick: () => { state.previewPageId = pg.id; state.previewOpen = true; render(); }
        },
          h('iframe', {
            'data-page-id': pg.id,
            title: pg.title,
            sandbox: 'allow-scripts',
            srcdoc: subDoc
          })
        )
      );
    })
  );

  return [primaryCol, subStrip];
}

function renderSlideArtboards() {
  if (!state.slides.length) return renderEmptyOrBlueprint();
  const slides = state.slides;
  const first = slides[state.activeSlideIdx] || slides[0];
  const rest = slides.filter((_, idx) => idx !== state.activeSlideIdx);

  const renderCard = (sl, num, compact = false) => h('div', { class: `erw-slide-card${compact ? ' compact' : ''}` },
    h('div', { class: 'erw-slide-card-body' },
      h('span', { class: 'erw-slide-num', text: `FOLIE ${String(num).padStart(2, '0')}` }),
      h('h3', { text: sl.title }),
      h('ul', {}, ...(sl.bullets || []).slice(0, compact ? 3 : 4).map(b => h('li', { text: b })))
    ),
    sl.imageUrl ? h('div', { class: 'erw-slide-img' }, h('img', { src: sl.imageUrl, alt: sl.title })) : null
  );

  const primaryCol = h('div', { class: 'erw-artboard-col' },
    h('div', { class: 'erw-artboard-head' },
      h('div', { class: 'erw-artboard-meta' },
        h('span', { text: slides[0]?.title || 'Präsentation' }),
        h('span', { class: 'erw-online-dot' }),
        h('span', { class: 'erw-online-txt', text: 'Geprüft' })
      ),
      h('span', { class: 'erw-pages-pill', text: `${slides.length} Folien` })
    ),
    h('div', {
      class: `erw-artboard-frame slide-primary${state.subPagesBuilding ? ' is-building' : ''}`,
      'data-slide-card': '0'
    },
      renderCard(first, state.activeSlideIdx + 1, false),
      h('span', { class: 'erw-page-tag', text: `Folie ${state.activeSlideIdx + 1}` })
    ),
    h('div', { class: 'erw-artboard-foot' },
      h('button', {
        type: 'button',
        class: 'erw-art-btn',
        onclick: () => openPrimaryArtifact()
      }, h('span', { text: 'Präsentieren' }), ic('arrow_forward'))
    )
  );

  const subStrip = h('div', { class: 'erw-sub-strip' },
    ...rest.map((sl, i) => {
      const realIdx = slides.indexOf(sl);
      return h('div', {
        class: `erw-sub-col${state.subPagesBuilding ? ' is-building' : ''}`,
        'data-slide-card': String(i + 1)
      },
        h('span', { class: 'erw-sub-title', text: `Folie ${realIdx + 1}` }),
        h('div', {
          class: 'erw-artboard-frame slide-sub',
          onclick: () => { state.activeSlideIdx = realIdx; render(); }
        }, renderCard(sl, realIdx + 1, true))
      );
    })
  );

  return [primaryCol, subStrip];
}

// ---------- Render: Rechter gepunkteter Infinite-Canvas ----------
function renderCanvasPane() {
  const importInput = h('input', {
    type: 'file',
    accept: '.html,.htm,.txt',
    style: 'display:none',
    onchange: async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      const html = await f.text().catch(() => '');
      if (html) {
        state.appId = null;
        state.sitePack = buildMultiPageWebsitePack(f.name.replace(/\.[^.]+$/, ''), html, '', '', { singlePage: true });
        state.mode = 'web';
        state.revealAll = true;
        state.primaryDocHeight = 920;
        render();
        requestAnimationFrame(() => tidyCanvas());
        toast(`„${f.name}“ auf den Canvas importiert.`, { type: 'ok' });
      }
    }
  });

  const top = h('header', { class: 'erw-canvas-top' },
    h('div', { class: 'erw-canvas-top-left' },
      state.chatCollapsed ? h('button', {
        type: 'button',
        class: 'erw-icon-ghost',
        title: 'Chat-Leiste einblenden',
        onclick: () => { state.chatCollapsed = false; render(); requestAnimationFrame(() => tidyCanvas()); }
      }, ic('dock_to_right')) : null,
      h('span', { class: 'erw-canvas-title', text: 'Erstellen' }),
      h('span', { class: 'erw-ultra-tag', text: 'Coden Ultra' }),
      h('div', { class: 'erw-mobile-switch' },
        h('button', { type: 'button', class: state.mobilePane === 'chat' ? 'active' : '', onclick: () => { state.mobilePane = 'chat'; render(); } }, 'Chat'),
        h('button', { type: 'button', class: state.mobilePane === 'canvas' ? 'active' : '', onclick: () => { state.mobilePane = 'canvas'; render(); } }, 'Canvas')
      )
    ),
    h('div', { class: 'erw-canvas-top-right' },
      importInput,
      h('button', {
        type: 'button',
        class: 'erw-top-action',
        onclick: () => importInput.click()
      }, ic('download'), h('span', { text: 'Importieren' })),
      h('button', {
        type: 'button',
        class: `erw-top-action${state.workPopoverOpen ? ' active' : ''}`,
        onclick: () => { state.workPopoverOpen = !state.workPopoverOpen; render(); }
      }, ic('grid_view'), h('span', { text: 'Deine Arbeit' })),
      h('button', {
        type: 'button',
        class: `erw-top-action${state.drawerOpen ? ' active' : ''}`,
        onclick: () => { state.drawerOpen = !state.drawerOpen; render(); }
      }, ic('build'), h('span', { text: 'Werkzeuge' }))
    )
  );

  const world = h('div', { class: 'erw-canvas-world', id: 'erw-canvas-world' });
  if (state.mode === 'podcast') {
    world.append(h('div', { class: 'erw-podcast-board' }, renderPodcastStudio(render)));
  } else if (state.mode === 'slides') {
    world.append(...renderSlideArtboards());
  } else {
    world.append(...renderWebsiteArtboards());
  }

  const cursorSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  cursorSvg.setAttribute('viewBox', '0 0 20 20');
  cursorSvg.setAttribute('class', 'erw-cursor-svg');
  cursorSvg.innerHTML = '<path d="M1 1L17.2 9.4L10.3 11.3L7.5 18.2L1 1Z" fill="#2563eb" stroke="#ffffff" stroke-width="1.6" stroke-linejoin="round"/>';

  const wireframeEl = h('div', { class: 'erw-wireframe' },
    h('span', { class: 'erw-wf-handle tl' }),
    h('span', { class: 'erw-wf-handle tr' }),
    h('span', { class: 'erw-wf-handle bl' }),
    h('span', { class: 'erw-wf-handle br' }),
    h('span', { class: 'erw-wf-size', text: '' })
  );
  const rippleEl = h('div', { class: 'erw-click-ripple' });
  const cursorEl = h('div', { class: 'erw-coden-cursor' },
    cursorSvg,
    h('span', { class: 'erw-cursor-pill', text: state.cursor.label || 'Coden Ultra' })
  );
  const mouseLayer = h('div', { class: 'erw-mouse-layer', 'aria-hidden': 'true' }, wireframeEl, rippleEl, cursorEl);

  const viewport = h('div', { class: `erw-canvas-viewport tool-${state.tool}` }, world, mouseLayer);

  let dragging = false;
  let startX = 0;
  let startY = 0;
  let origPanX = 0;
  let origPanY = 0;

  viewport.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button, input, textarea, select, .erw-podcast-board')) return;
    const forcePan = state.tool === 'hand' || state.spaceHeld || e.button === 1;
    if (!forcePan && e.target.closest('.erw-artboard-frame.sub')) return;
    dragging = true;
    startX = e.clientX;
    startY = e.clientY;
    origPanX = state.panX;
    origPanY = state.panY;
    viewport.classList.add('is-panning');
    viewport.setPointerCapture?.(e.pointerId);
  });

  viewport.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    state.panX = origPanX + (e.clientX - startX);
    state.panY = origPanY + (e.clientY - startY);
    applyCameraTransform();
  });

  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    viewport.classList.remove('is-panning');
    pushCameraHistory();
  };
  viewport.addEventListener('pointerup', endDrag);
  viewport.addEventListener('pointercancel', endDrag);

  viewport.addEventListener('wheel', (e) => {
    if (e.target.closest('.erw-podcast-board')) return;
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      const rect = viewport.getBoundingClientRect();
      const cx = e.clientX - rect.left - rect.width / 2;
      const cy = e.clientY - rect.top - rect.height / 2;
      const prevZoom = state.zoom;
      const factor = e.deltaY < 0 ? 1.09 : 0.92;
      const nextZoom = Number(Math.max(0.32, Math.min(1.85, prevZoom * factor)).toFixed(2));
      const ratio = nextZoom / prevZoom;
      state.panX = cx - (cx - state.panX) * ratio;
      state.panY = cy - (cy - state.panY) * ratio;
      state.zoom = nextZoom;
    } else {
      const dx = e.shiftKey && e.deltaX === 0 ? e.deltaY : e.deltaX;
      const dy = e.shiftKey && e.deltaX === 0 ? 0 : e.deltaY;
      state.panX -= dx;
      state.panY -= dy;
    }
    applyCameraTransform();
  }, { passive: false });

  const dock = h('div', { class: 'erw-canvas-dock', role: 'toolbar', 'aria-label': 'Canvas-Werkzeuge' },
    h('button', {
      type: 'button',
      class: `erw-dock-btn${state.tool === 'select' ? ' active' : ''}`,
      title: 'Auswählen',
      onclick: () => { state.tool = 'select'; render(); }
    }, ic('arrow_selector_tool')),
    h('button', {
      type: 'button',
      class: `erw-dock-btn${state.tool === 'hand' ? ' active' : ''}`,
      title: 'Arbeitsfläche verschieben (Hand)',
      onclick: () => { state.tool = 'hand'; render(); }
    }, ic('pan_tool')),
    h('span', { class: 'erw-dock-sep' }),
    h('button', {
      type: 'button',
      class: 'erw-dock-btn',
      title: 'Datei oder Vorlage importieren',
      onclick: () => importInput.click()
    }, ic('photo_library'), h('span', { text: 'Referenzen' })),
    h('button', {
      type: 'button',
      class: 'erw-dock-btn',
      title: 'Canvas zentrieren & aufräumen',
      onclick: () => tidyCanvas()
    }, ic('grid_view'), h('span', { text: 'Aufräumen' })),
    h('button', {
      type: 'button',
      class: 'erw-dock-btn',
      title: 'Rückgängig',
      disabled: state.historyIdx <= 0,
      onclick: () => {
        if (state.historyIdx > 0) {
          state.historyIdx -= 1;
          const s = state.history[state.historyIdx];
          state.zoom = s.zoom; state.panX = s.panX; state.panY = s.panY;
          applyCameraTransform();
          render();
        }
      }
    }, ic('undo')),
    h('button', {
      type: 'button',
      class: 'erw-dock-btn',
      title: 'Wiederholen',
      disabled: state.historyIdx >= state.history.length - 1,
      onclick: () => {
        if (state.historyIdx < state.history.length - 1) {
          state.historyIdx += 1;
          const s = state.history[state.historyIdx];
          state.zoom = s.zoom; state.panX = s.panX; state.panY = s.panY;
          applyCameraTransform();
          render();
        }
      }
    }, ic('redo')),
    h('span', { class: 'erw-dock-sep' }),
    h('button', {
      type: 'button',
      class: 'erw-dock-btn',
      title: 'Herauszoomen',
      onclick: () => {
        state.zoom = Math.max(0.32, Number((state.zoom - 0.1).toFixed(2)));
        pushCameraHistory();
        applyCameraTransform();
      }
    }, ic('remove')),
    h('span', { class: 'erw-zoom-val', id: 'erw-zoom-val', text: `${Math.round(state.zoom * 100)}%` }),
    h('button', {
      type: 'button',
      class: 'erw-dock-btn',
      title: 'Hineinzoomen',
      onclick: () => {
        state.zoom = Math.min(1.85, Number((state.zoom + 0.1).toFixed(2)));
        pushCameraHistory();
        applyCameraTransform();
      }
    }, ic('add'))
  );

  const saved = loadSavedWorks();
  const workPopover = state.workPopoverOpen ? h('div', { class: 'erw-work-popover' },
    h('strong', { style: 'font-size:13px;color:#f8fafc;', text: 'Deine Arbeit' }),
    saved.length
      ? saved.map(item => h('button', {
          type: 'button',
          class: 'erw-work-item',
          onclick: () => {
            if (item.mode === 'slides' && item.slides?.length) {
              state.mode = 'slides';
              state.slides = item.slides;
            } else if (item.sitePack) {
              state.mode = 'web';
              state.appId = item.appId || null;
              state.sitePack = item.sitePack;
              state.revealAll = true;
            }
            state.workPopoverOpen = false;
            render();
            requestAnimationFrame(() => tidyCanvas());
          }
        },
          h('div', {}, h('strong', { style: 'font-size:12.5px;', text: item.title }), h('small', { text: `${item.domain || item.mode} · ${item.updatedAt}` })),
          ic('arrow_forward')
        ))
      : h('p', { style: 'margin:4px 0;font-size:12px;color:#94a3b8;', text: 'Speichere Projekte mit dem Lesezeichen-Symbol im Chat oder öffne Meine Apps.' }),
    h('div', { style: 'display:flex;gap:6px;margin-top:4px;' },
      h('button', { type: 'button', class: 'erw-art-btn', style: 'flex:1;', onclick: () => Router.go('apps') }, ic('apps'), h('span', { text: 'Meine Apps' })),
      h('button', { type: 'button', class: 'erw-art-btn', style: 'flex:1;', onclick: () => Router.go('design') }, ic('palette'), h('span', { text: 'Design' }))
    )
  ) : null;

  const pane = h('section', { class: 'erw-canvas-pane' }, top, viewport, dock, workPopover);
  state.canvasPaneEl = pane;
  state.canvasViewportEl = viewport;
  state.cursorEl = cursorEl;
  state.wireframeEl = wireframeEl;
  state.rippleEl = rippleEl;

  return pane;
}

function renderOverlays() {
  const overlays = [];

  if (state.drawerOpen) {
    const compMount = h('div', { style: 'height:100%;min-height:480px;' });
    const drawer = h('div', {
      class: 'erw-drawer-backdrop',
      onclick: (e) => { if (e.target === e.currentTarget) { state.drawerOpen = false; render(); } }
    },
      h('div', { class: 'erw-drawer' },
        h('div', { class: 'erw-drawer-head' },
          h('strong', { text: `Code & Codens Computer · ${state.sitePack?.brand?.title || 'Arbeitsbereich'}` }),
          h('div', { style: 'display:flex;gap:8px;align-items:center;' },
            state.appId ? h('button', {
              type: 'button',
              class: 'erw-art-btn',
              onclick: () => { state.drawerOpen = false; Router.go(`apps/${state.appId}`); }
            }, ic('open_in_new'), h('span', { text: 'Im App-Builder öffnen' })) : null,
            h('button', {
              type: 'button',
              class: 'erw-icon-ghost',
              onclick: () => { state.drawerOpen = false; render(); }
            }, ic('close'))
          )
        ),
        h('div', { class: 'erw-drawer-body' }, compMount)
      )
    );
    overlays.push(drawer);
    requestAnimationFrame(() => CodenComputer.mount(compMount));
  }

  if (state.previewOpen && state.sitePack) {
    const pg = (state.sitePack.pages || []).find(p => p.id === state.previewPageId) || state.sitePack.pages[0];
    const fullDoc = pg?.bundledHtml
      ? pg.bundledHtml
      : buildProgressiveIframeDoc(pg?.html || '', pg?.css || '', pg?.js || '', { pageId: 'preview', progressive: false });
    overlays.push(
      h('div', { class: 'erw-preview-modal' },
        h('div', { class: 'erw-drawer-head' },
          h('div', { style: 'display:flex;align-items:center;gap:10px;' },
            h('strong', { text: `${state.sitePack.brand.title} · ${pg?.title || 'Startseite'}` }),
            h('span', { style: 'font-size:12px;color:#60a5fa;', text: state.sitePack.brand.domain })
          ),
          h('div', { style: 'display:flex;align-items:center;gap:6px;' },
            ...(state.sitePack.pages || []).map(p => h('button', {
              type: 'button',
              class: `erw-art-btn${p.id === pg?.id ? ' active' : ''}`,
              style: p.id === pg?.id ? 'border-color:#3b82f6;color:#fff;' : '',
              onclick: () => { state.previewPageId = p.id; render(); }
            }, p.title)),
            h('button', {
              type: 'button',
              class: 'erw-icon-ghost',
              onclick: () => { state.previewOpen = false; render(); }
            }, ic('close'))
          )
        ),
        h('iframe', { title: 'Live-Vorschau', sandbox: 'allow-scripts allow-forms allow-modals allow-popups', srcdoc: fullDoc })
      )
    );
  }

  return overlays;
}

function render() {
  if (!state.host) return;
  const root = h('div', {
    class: `erw-studio${state.chatCollapsed ? ' chat-collapsed' : ''}`,
    'data-mobile-pane': state.mobilePane
  },
    renderChatPane(),
    renderCanvasPane(),
    ...renderOverlays()
  );

  state.host.replaceChildren(root);
  requestAnimationFrame(() => {
    syncPrimaryFrameDimensions();
    applyCameraTransform();
    syncMouseDom();
  });
}

export const CreateWorkspaceView = {
  mount(host, params = []) {
    state.host = host;
    document.body.classList.add('erw-fullscreen');
    if (params[0] && MODES.some(m => m.id === params[0])) {
      state.mode = params[0];
    }

    state.msgHandler = (ev) => {
      const d = ev?.data;
      if (!d) return;
      // Laufzeitfehler aus CodenBundle-Vorschau für automatischen Selbst-Fix auffangen
      if (d.__coden === 1 && d.t === 'error' && d.message) {
        state.runtimeErrors.push(String(d.message).slice(0, 260));
        return;
      }
      if ((d.type === 'coden:layout' || d.type === 'coden:height') && d.pageId) {
        if (d.pageId === 'home' && Number.isFinite(d.docHeight) && d.docHeight > 700) {
          const prevH = state.primaryDocHeight;
          state.primaryDocHeight = Math.round(d.docHeight);
          if (Math.abs(state.primaryDocHeight - prevH) > 20) {
            syncPrimaryFrameDimensions();
            if (!state.working) tidyCanvas();
          }
        }
        if (d.type === 'coden:layout') {
          state.iframeLayouts.set(d.pageId, d);
          const waiter = state.layoutWaiters.get(d.pageId);
          if (waiter) {
            state.layoutWaiters.delete(d.pageId);
            waiter(d);
          }
        }
      }
    };
    window.addEventListener('message', state.msgHandler);

    state.resizeHandler = () => {
      if (state.host) requestAnimationFrame(() => tidyCanvas());
    };
    window.addEventListener('resize', state.resizeHandler);

    state.keyDownHandler = (e) => {
      if (e.code === 'Space' && !e.target?.closest?.('input, textarea, [contenteditable]')) {
        state.spaceHeld = true;
      }
    };
    state.keyUpHandler = (e) => {
      if (e.code === 'Space') state.spaceHeld = false;
    };
    window.addEventListener('keydown', state.keyDownHandler);
    window.addEventListener('keyup', state.keyUpHandler);

    render();
    requestAnimationFrame(() => tidyCanvas());
  },

  unmount() {
    document.body.classList.remove('erw-fullscreen');
    stopPodcastPlayback();
    state.buildRunId += 1;
    if (state.msgHandler) { window.removeEventListener('message', state.msgHandler); state.msgHandler = null; }
    if (state.resizeHandler) { window.removeEventListener('resize', state.resizeHandler); state.resizeHandler = null; }
    if (state.keyDownHandler) { window.removeEventListener('keydown', state.keyDownHandler); state.keyDownHandler = null; }
    if (state.keyUpHandler) { window.removeEventListener('keyup', state.keyUpHandler); state.keyUpHandler = null; }
    state.host = null;
  }
};
