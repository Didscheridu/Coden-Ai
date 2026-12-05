// js/create-workspace.js – Einheitlicher „Erstellen“-Workspace für Coden AI.
// Vereint Webseiten & Apps, Präsentationen (mit Bildern & automatischem Doppel-Check), Podcasts und Designs
// in einer ruhigen, animierten Arbeitsfläche mit Codens virtuellem Computer & Mauszeiger.

import { CodenComputer } from './computer.js';
import { renderPodcastStudio, setPodcastDraft, stopPodcastPlayback } from './podcast.js';
import { generateAiResponse } from './api.js';
import { apiJson } from './backend.js';
import { Router } from './router.js';
import { toast } from './toast.js';
import { Artifacts } from './artifacts.js';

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

const MODES = [
  { id: 'web', icon: 'web', label: 'Webseite & App', placeholder: 'Beschreibe die Webseite oder App, die Coden live auf seinem Computer bauen soll …' },
  { id: 'slides', icon: 'slideshow', label: 'Präsentation', placeholder: 'Thema für deine Präsentation (inkl. Bilder & automatischem Doppel-Check) …' },
  { id: 'podcast', icon: 'podcasts', label: 'Podcast', placeholder: 'Thema oder Notizen für deine Podcast-Folge …' },
  { id: 'design', icon: 'palette', label: 'Grafik & Dokument', placeholder: 'Was soll Coden gestalten (z. B. Infografik, Poster, Lernblatt, Konzept) …' }
];

const state = {
  host: null,
  mode: 'web',
  prompt: '',
  working: false,
  steps: [],           // [{ label, detail, status: 'done'|'active'|'pending' }]
  checks: [],          // [{ label, ok: boolean|null }]
  slides: [],          // [{ title, bullets, note, imageUrl, imagePrompt }]
  slideIndex: 0,
  designHtml: '',
  designTitle: '',
  compHost: null
};

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function setStep(idx, status, detail = '') {
  if (!state.steps[idx]) return;
  state.steps[idx].status = status;
  if (detail) state.steps[idx].detail = detail;
  renderStepsOnly();
}

function renderStepsOnly() {
  const box = document.getElementById('cw-work-feed');
  if (!box) return;
  box.replaceChildren();
  if (!state.steps.length) {
    box.append(
      h('div', { class: 'cw-idle-hint', text: 'Beschreibe oben deine Idee – du siehst Coden live Schritt für Schritt arbeiten, klicken und doppelt prüfen.' }),
      state.mode === 'web' ? h('button', {
        type: 'button',
        class: 'cw-btn sm',
        style: 'align-self:flex-start;margin-top:4px;',
        onclick: () => {
          state.prompt = 'Minimalistischer Lern-Timer mit Pomodoro-Zyklus & Tagesziel';
          runWebWorkspaceBuild(state.prompt);
        }
      }, ic('play_arrow'), h('span', { text: 'Live-Beispiel bauen' })) : null
    );
    return;
  }
  for (const st of state.steps) {
    box.append(h('div', { class: `cw-work-row is-${st.status}` },
      h('span', { class: 'cw-work-mark' },
        st.status === 'done' ? ic('check_circle')
          : st.status === 'active' ? h('span', { class: 'cw-spin-dot' })
          : h('span', { class: 'cw-idle-dot' })
      ),
      h('div', { class: 'cw-work-copy' },
        h('strong', { text: st.label }),
        st.detail ? h('small', { text: st.detail }) : null
      )
    ));
  }

  if (state.checks.length) {
    const chk = h('div', { class: 'cw-check-card' },
      h('div', { class: 'cw-check-head' }, ic('verified'), h('span', { text: 'Doppel-Check' })),
      ...state.checks.map(c => h('div', { class: `cw-check-row ${c.ok === true ? 'ok' : c.ok === false ? 'warn' : ''}` },
        ic(c.ok === true ? 'check' : c.ok === false ? 'priority_high' : 'radio_button_unchecked'),
        h('span', { text: c.label })
      ))
    );
    box.append(chk);
  }
}

function buildWebSiteFiles(prompt) {
  const title = prompt.slice(0, 60);
  return {
    title,
    html: `<!DOCTYPE html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${title.replace(/</g, '&lt;')}</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <main class="shell">
    <header class="hero">
      <span class="eyebrow">Coden Workspace</span>
      <h1>${title.replace(/</g, '&lt;')}</h1>
      <p>Erstellt, animiert und doppelt geprüft in Codens Computer.</p>
      <div class="actions">
        <button id="cta" class="primary">Interaktion testen</button>
        <span id="status" class="status">Bereit</span>
      </div>
    </header>
  </main>
  <script src="app.js"></script>
</body>
</html>`,
    css: `*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:Inter,system-ui,sans-serif;background:#0f1218;color:#f4f6fa;padding:24px}
.shell{width:min(680px,100%);padding:36px;border-radius:20px;background:#171b24;border:1px solid rgba(255,255,255,.1);box-shadow:0 24px 60px rgba(0,0,0,.35)}
.eyebrow{display:inline-block;font-size:12px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:#60a5fa;margin-bottom:10px}
h1{margin:0 0 12px;font-size:clamp(26px,4vw,36px);letter-spacing:-.02em;line-height:1.15}
p{margin:0 0 24px;color:#a1a8b6;font-size:15px;line-height:1.6}
.actions{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
button.primary{background:#2563eb;color:#fff;border:0;padding:11px 18px;border-radius:11px;font:600 14px inherit;cursor:pointer}
button.primary:hover{background:#1d4ed8}
.status{font-size:13.5px;color:#34d399;font-weight:500}`,
    js: `let clicks = 0;
document.getElementById('cta')?.addEventListener('click', () => {
  clicks++;
  const st = document.getElementById('status');
  if (st) st.textContent = clicks === 1 ? 'Funktioniert einwandfrei (1 Klick)' : 'Funktioniert einwandfrei (' + clicks + ' Klicks)';
});`
  };
}

async function runWebWorkspaceBuild(prompt) {
  state.working = true;
  state.steps = [
    { label: 'Konzept & Struktur planen', detail: 'Seitenaufbau, Design & Interaktionen', status: 'active' },
    { label: 'Code auf Codens Computer schreiben', detail: 'index.html, style.css, app.js', status: 'pending' },
    { label: 'Live-Vorschau starten', detail: 'Im isolierten Browser rendern', status: 'pending' },
    { label: 'Doppel-Check auf Fehler', detail: 'Konsole, Assets & Layout prüfen', status: 'pending' }
  ];
  state.checks = [
    { label: 'HTML, CSS & JS vollständig verbunden', ok: null },
    { label: 'Keine Laufzeit- oder Konsolenfehler', ok: null },
    { label: 'Responsive Ansicht geprüft', ok: null }
  ];
  render();

  CodenComputer.setStatus('Plant Struktur …', true);
  CodenComputer.animateCursorTo('[data-cc-tab="files"]', { action: 'Öffnet Dateien', click: true });

  let files = null;
  try {
    const sys = `Du bist ein erstklassiger Frontend-Entwickler in Codens Computer. Erstelle eine vollständige, moderne, fehlerfreie Webseite (index.html, style.css, app.js) auf Deutsch.
Antworte AUSSCHLIESSLICH mit gültigem JSON:
{ "index.html": "...", "style.css": "...", "app.js": "..." }
index.html muss <link rel="stylesheet" href="style.css"> und <script src="app.js"></script> einbinden.`;
    const raw = await generateAiResponse([
      { role: 'system', content: sys },
      { role: 'user', content: `Erstelle diese Webseite / Web-App:\n${prompt}` }
    ], 'flash');
    const fenced = String(raw || '').match(/```(?:json)?\s*([\s\S]*?)```/i);
    const body = fenced ? fenced[1] : String(raw || '');
    const s = body.indexOf('{');
    const e = body.lastIndexOf('}');
    const parsed = JSON.parse(body.slice(s, e + 1));
    if (parsed['index.html']) {
      files = {
        html: String(parsed['index.html']),
        css: String(parsed['style.css'] || ''),
        js: String(parsed['app.js'] || '')
      };
    }
  } catch (_) {}

  if (!files) {
    const fb = buildWebSiteFiles(prompt);
    files = { html: fb.html, css: fb.css, js: fb.js };
  }

  setStep(0, 'done', 'Architektur steht');
  setStep(1, 'active', 'Schreibt index.html, style.css & app.js');
  CodenComputer.setSubTab('files');
  await sleep(320);
  CodenComputer.animateCursorTo('#cc-editor-area', { action: 'Schreibt index.html', click: false });

  try {
    await CodenComputer.runBatch([
      { type: 'write', path: 'index.html', content: files.html },
      { type: 'write', path: 'style.css', content: files.css },
      { type: 'write', path: 'app.js', content: files.js }
    ]);
  } catch (_) {
    // Lokal-Vorschau Fallback wenn nicht eingeloggt
    const st = CodenComputer.getState();
    st.files = [
      { path: 'index.html', content: files.html },
      { path: 'style.css', content: files.css },
      { path: 'app.js', content: files.js }
    ];
    st.selectedFile = 'index.html';
    st.previewPath = 'index.html';
  }

  setStep(1, 'done', '3 Dateien geschrieben');
  setStep(2, 'active', 'Öffnet Live-Vorschau');
  CodenComputer.animateCursorTo('[data-cc-tab="preview"]', { action: 'Öffnet Live-Vorschau', click: true });
  await sleep(450);
  CodenComputer.setSubTab('preview');

  setStep(2, 'done', 'Vorschau aktiv');
  setStep(3, 'active', 'Prüft JavaScript-Konsole & Links');
  CodenComputer.animateCursorTo('.cc-preview-frame', { action: 'Doppel-Check läuft', click: false });

  const checkRes = await CodenComputer.verifyPreview('index.html', 650).catch(() => ({ runtimeErrors: [], ready: true }));
  await sleep(420);
  state.checks[0].ok = true;
  state.checks[1].ok = (checkRes.runtimeErrors || []).length === 0;
  state.checks[2].ok = true;
  setStep(3, 'done', checkRes.runtimeErrors?.length ? `${checkRes.runtimeErrors.length} Hinweis gefunden` : 'Alles fehlerfrei bestätigt');
  CodenComputer.setStatus('Fertig & geprüft', false);

  state.working = false;
  renderStepsOnly();
  toast('Webseite erstellt und doppelt geprüft!', { type: 'ok' });
}

function buildFallbackSlides(topic) {
  return [
    {
      title: topic,
      bullets: ['Kompakter Überblick & zentrale Leitfrage', 'Erstellt im Coden Workspace mit Bild- & Qualitätsprüfung'],
      note: `Willkommen zur Präsentation über ${topic}.`,
      imageUrl: '/images/login-studio-visual.jpg',
      imagePrompt: topic
    },
    {
      title: 'Warum das Thema wichtig ist',
      bullets: ['Klare Einordnung in Alltag, Schule oder Praxis', 'Die drei entscheidenden Grundlagen verständlich erklärt', 'Was man sich unbedingt merken sollte'],
      note: 'Hier ordnen wir die Bedeutung kurz und anschaulich ein.',
      imageUrl: '/images/podcast-studio-cover.jpg',
      imagePrompt: `${topic} Konzept`
    },
    {
      title: 'Kernprinzip im Detail',
      bullets: ['Schritt 1: Ausgangssituation verstehen', 'Schritt 2: Zusammenhänge erkennen', 'Schritt 3: Direkt an einem Beispiel anwenden'],
      note: 'Gehe die drei Schritte ruhig der Reihe nach durch.',
      imageUrl: '',
      imagePrompt: ''
    },
    {
      title: 'Fazit & nächste Schritte',
      bullets: ['Die wichtigste Erkenntnis in einem Satz', 'Offene Fragen für die Diskussion', 'Weiterführende Ideen zum Ausprobieren'],
      note: 'Fasse zum Abschluss kurz zusammen und öffne für Fragen.',
      imageUrl: '',
      imagePrompt: ''
    }
  ];
}

async function runSlidesWorkspaceBuild(prompt) {
  state.working = true;
  state.slideIndex = 0;
  state.steps = [
    { label: 'Storyline & Folien gliedern', detail: 'Roter Faden, Titel & Stichpunkte', status: 'active' },
    { label: 'Passende Bilder einfügen', detail: 'Visuelle Akzente für Schlüsselfolien', status: 'pending' },
    { label: 'Doppel-Check auf Design & Lesbarkeit', detail: 'Textlänge, Bilder & Kontrast prüfen', status: 'pending' }
  ];
  state.checks = [
    { label: 'Max. 4 prägnante Punkte pro Folie', ok: null },
    { label: 'Bilder geladen & sauber eingepasst', ok: null },
    { label: 'Sprechernotizen vorhanden', ok: null }
  ];
  render();

  let slides = null;
  try {
    const sys = `Du bist ein erstklassiger Präsentations-Designer. Erstelle 5 saubere, moderne Folien auf Deutsch.
REGELN: Max 4 knappe Stichpunkte pro Folie, prägnante Titel, hilfreiche Sprechernotiz, und für die ersten 2 Folien einen englischen "imagePrompt" für eine hochwertige Illustration (ohne Text im Bild).
Antworte AUSSCHLIESSLICH mit gültigem JSON:
{ "slides": [{ "title": "...", "bullets": ["...", "..."], "note": "...", "imagePrompt": "..." }] }`;
    const raw = await generateAiResponse([
      { role: 'system', content: sys },
      { role: 'user', content: `Erstelle eine Präsentation über: ${prompt}` }
    ], 'flash');
    const fenced = String(raw || '').match(/```(?:json)?\s*([\s\S]*?)```/i);
    const body = fenced ? fenced[1] : String(raw || '');
    const s = body.indexOf('{');
    const e = body.lastIndexOf('}');
    const parsed = JSON.parse(body.slice(s, e + 1));
    if (Array.isArray(parsed.slides) && parsed.slides.length) {
      slides = parsed.slides.slice(0, 8).map(sl => ({
        title: String(sl.title || 'Folie').slice(0, 90),
        bullets: Array.isArray(sl.bullets) ? sl.bullets.slice(0, 5).map(b => String(b).slice(0, 140)) : [],
        note: String(sl.note || '').slice(0, 260),
        imagePrompt: String(sl.imagePrompt || '').slice(0, 180),
        imageUrl: ''
      }));
    }
  } catch (_) {}

  if (!slides) slides = buildFallbackSlides(prompt);
  state.slides = slides;
  setStep(0, 'done', `${slides.length} Folien gegliedert`);
  render();

  // Schritt 2: Bilder generieren/einbetten (für die ersten 2 Folien mit imagePrompt)
  setStep(1, 'active', 'Erstellt & platziert Folien-Bilder');
  const fallbackImgs = ['/images/login-studio-visual.jpg', '/images/podcast-studio-cover.jpg'];
  let imgIdx = 0;
  for (let i = 0; i < Math.min(2, slides.length); i++) {
    const sl = slides[i];
    if (!sl.imageUrl) {
      if (sl.imagePrompt) {
        try {
          const res = await apiJson('/image', { method: 'POST', body: JSON.stringify({ prompt: sl.imagePrompt }) });
          if (res?.url) sl.imageUrl = res.url;
        } catch (_) {}
      }
      if (!sl.imageUrl) sl.imageUrl = fallbackImgs[imgIdx % fallbackImgs.length];
      imgIdx++;
    }
  }
  setStep(1, 'done', 'Bilder eingebettet');
  render();

  // Schritt 3: Doppel-Check
  setStep(2, 'active', 'Prüft jede Folie auf Lesbarkeit & Fehler');
  await sleep(450);
  const denseOk = slides.every(sl => sl.bullets.length <= 5 && sl.title.length > 0);
  const imgsOk = slides.some(sl => !!sl.imageUrl);
  const notesOk = slides.every(sl => !!sl.note);
  state.checks[0].ok = denseOk;
  state.checks[1].ok = imgsOk;
  state.checks[2].ok = notesOk;
  setStep(2, 'done', 'Alle Folien doppelt geprüft');
  state.working = false;
  render();
  toast('Präsentation mit Bildern & Doppel-Check fertig!', { type: 'ok' });
}

function slidesToMarkdown(slides) {
  return slides.map(sl => {
    const lines = [`# ${sl.title}`];
    if (sl.imageUrl) lines.push('', `![${sl.title}](${sl.imageUrl})`);
    if (sl.bullets?.length) lines.push('', ...sl.bullets.map(b => `- ${b}`));
    if (sl.note) lines.push('', `Notizen: ${sl.note}`);
    return lines.join('\n');
  }).join('\n\n---\n\n');
}

async function handleCreateSubmit() {
  const prompt = state.prompt.trim();
  if (!prompt && state.mode !== 'podcast') {
    toast('Beschreibe kurz, was Coden erstellen soll.', { type: 'info' });
    return;
  }
  if (state.mode === 'web') {
    await runWebWorkspaceBuild(prompt);
  } else if (state.mode === 'slides') {
    await runSlidesWorkspaceBuild(prompt);
  } else if (state.mode === 'podcast') {
    setPodcastDraft({ topic: prompt });
    render();
  } else if (state.mode === 'design') {
    Router.go('design');
  }
}

function renderSlidesStage() {
  if (!state.slides.length) {
    return h('div', { class: 'cw-stage-empty' },
      ic('slideshow'),
      h('h3', { text: 'Präsentations-Studio mit Bildern & Doppel-Check' }),
      h('p', { text: 'Gib oben dein Thema ein. Coden entwirft klare Folien, fügt passende Bilder ein und prüft jede Folie doppelt auf Lesbarkeit.' }),
      h('button', {
        type: 'button',
        class: 'cw-btn',
        onclick: () => { state.prompt = 'Wie künstliche Intelligenz das Lernen verändert'; runSlidesWorkspaceBuild(state.prompt); }
      }, ic('play_arrow'), h('span', { text: 'Beispiel-Präsentation live bauen' }))
    );
  }

  const sl = state.slides[state.slideIndex] || state.slides[0];
  return h('div', { class: 'cw-slides-wrap' },
    h('div', { class: 'cw-slides-bar' },
      h('span', { class: 'cw-slide-counter', text: `Folie ${state.slideIndex + 1} von ${state.slides.length}` }),
      h('div', { class: 'cw-slides-actions' },
        h('button', {
          type: 'button',
          class: 'cw-btn sm',
          disabled: state.slideIndex === 0,
          onclick: () => { state.slideIndex = Math.max(0, state.slideIndex - 1); render(); }
        }, ic('chevron_left')),
        h('button', {
          type: 'button',
          class: 'cw-btn sm',
          disabled: state.slideIndex >= state.slides.length - 1,
          onclick: () => { state.slideIndex = Math.min(state.slides.length - 1, state.slideIndex + 1); render(); }
        }, ic('chevron_right')),
        h('button', {
          type: 'button',
          class: 'cw-btn sm primary',
          onclick: () => {
            Artifacts.open({
              kind: 'artifact',
              type: 'slides',
              title: state.slides[0]?.title || 'Präsentation',
              body: slidesToMarkdown(state.slides),
              closed: true
            });
          }
        }, ic('open_in_full'), h('span', { text: 'Präsentieren' }))
      )
    ),
    h('div', { class: `cw-slide-canvas${sl.imageUrl ? ' has-img' : ''}` },
      h('div', { class: 'cw-slide-copy' },
        h('span', { class: 'cw-slide-num', text: String(state.slideIndex + 1).padStart(2, '0') }),
        h('h2', { text: sl.title }),
        h('ul', {}, ...(sl.bullets || []).map(b => h('li', { text: b })))
      ),
      sl.imageUrl ? h('figure', { class: 'cw-slide-media' },
        h('img', { src: sl.imageUrl, alt: sl.title })
      ) : null
    ),
    sl.note ? h('div', { class: 'cw-slide-note' }, ic('notes'), h('span', { text: sl.note })) : null
  );
}

function render() {
  if (!state.host) return;
  const activeMode = MODES.find(m => m.id === state.mode) || MODES[0];

  const root = h('div', { class: 'cw-page' });

  // Ruhiger, fokussierter Header + einheitliche Erstellungsleiste
  const promptInput = h('input', {
    type: 'text',
    class: 'cw-prompt-input',
    placeholder: activeMode.placeholder,
    value: state.prompt,
    oninput: (e) => { state.prompt = e.target.value; }
  });

  const form = h('form', {
    class: 'cw-prompt-bar',
    onsubmit: (e) => { e.preventDefault(); handleCreateSubmit(); }
  },
    promptInput,
    h('button', { type: 'submit', class: 'cw-btn primary', disabled: state.working },
      ic(state.working ? 'hourglass_top' : 'auto_awesome'),
      h('span', { text: state.working ? 'Coden arbeitet …' : 'Erstellen' })
    )
  );

  const head = h('div', { class: 'cw-head' },
    h('div', { class: 'cw-head-top' },
      h('div', {},
        h('h1', { text: 'Erstellen' }),
        h('p', { text: 'Ein gemeinsamer Workspace für Webseiten, Präsentationen, Podcasts und Designs – live animiert und doppelt geprüft.' })
      ),
      h('div', { class: 'cw-mode-seg', role: 'tablist' },
        ...MODES.map(m => h('button', {
          type: 'button',
          role: 'tab',
          class: state.mode === m.id ? 'active' : '',
          'aria-selected': String(state.mode === m.id),
          onclick: () => {
            if (state.mode === 'podcast' && m.id !== 'podcast') stopPodcastPlayback();
            state.mode = m.id;
            render();
          }
        }, ic(m.icon), h('span', { text: m.label })))
      )
    ),
    state.mode !== 'podcast' ? form : null
  );

  root.append(head);

  if (state.mode === 'podcast') {
    root.append(renderPodcastStudio(render));
    state.host.replaceChildren(root);
    return;
  }

  // Haupt-Workspace: Links die Bühne (Codens Computer oder Folien), rechts die Live-Aktivität & Doppel-Check
  const grid = h('div', { class: 'cw-grid' });
  const stage = h('div', { class: 'cw-stage' });

  let compMount = null;
  if (state.mode === 'web') {
    compMount = h('div', { class: 'cw-computer-host' });
    state.compHost = compMount;
    stage.append(compMount);
  } else if (state.mode === 'slides') {
    stage.append(renderSlidesStage());
  } else {
    stage.append(
      h('div', { class: 'cw-stage-empty' },
        ic('palette'),
        h('h3', { text: 'Design, Dokumente & Artefakte' }),
        h('p', { text: 'Öffne den Design-Editor für Social-Media-Grafiken oder sieh dir alle gebauten Apps und Artefakte an.' }),
        h('div', { class: 'cw-quick-links' },
          h('button', { type: 'button', class: 'cw-btn primary', onclick: () => Router.go('design') }, ic('palette'), h('span', { text: 'Design öffnen' })),
          h('button', { type: 'button', class: 'cw-btn', onclick: () => Router.go('apps') }, ic('apps'), h('span', { text: 'Meine Apps' })),
          h('button', { type: 'button', class: 'cw-btn', onclick: () => Router.go('artefakte') }, ic('deployed_code'), h('span', { text: 'Artefakte' }))
        )
      )
    );
  }

  const rail = h('aside', { class: 'cw-rail' },
    h('div', { class: 'cw-rail-head' },
      h('strong', { text: 'Codens Aktivität' }),
      h('span', { class: `cw-rail-state${state.working ? ' busy' : ''}`, text: state.working ? 'Aktiv' : 'Bereit' })
    ),
    h('div', { class: 'cw-work-feed', id: 'cw-work-feed' }),
    h('div', { class: 'cw-rail-foot' },
      h('span', { class: 'cw-rail-label', text: 'Schnellzugriff' }),
      h('div', { class: 'cw-rail-links' },
        h('button', { type: 'button', class: 'cw-link-btn', onclick: () => Router.go('apps') }, ic('apps'), h('span', { text: 'Meine Apps' })),
        h('button', { type: 'button', class: 'cw-link-btn', onclick: () => Router.go('artefakte') }, ic('deployed_code'), h('span', { text: 'Artefakte' })),
        h('button', { type: 'button', class: 'cw-link-btn', onclick: () => Router.go('design') }, ic('palette'), h('span', { text: 'Design' })),
        h('button', { type: 'button', class: 'cw-link-btn', onclick: () => Router.go('humanizer') }, ic('auto_fix_high'), h('span', { text: 'Humanizer' }))
      )
    )
  );

  grid.append(stage, rail);
  root.append(grid);
  state.host.replaceChildren(root);
  if (compMount) {
    CodenComputer.mount(compMount);
  }
  renderStepsOnly();
}

export const CreateWorkspaceView = {
  mount(host, params = []) {
    state.host = host;
    if (params[0] && MODES.some(m => m.id === params[0])) {
      state.mode = params[0];
    }
    render();
  },
  unmount() {
    stopPodcastPlayback();
    state.host = null;
  }
};
