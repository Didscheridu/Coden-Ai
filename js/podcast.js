// js/podcast.js – Coden Podcast Studio (OpenRouter TTS: fish-audio/s3-pro:free)
// Erstellt Lern-Podcasts und Podcasts zu jedem beliebigen Thema mit zwei Stimmen oder Solo-Moderation,
// Kapitel-Navigation, synchronem Transkript, Geschwindigkeitsregler und sauberem Fallback.

import { apiJson } from './backend.js';
import { toast } from './toast.js';
import { computePodcastTimeline, formatTimeMMSS, parseCustomScript } from './podcast-core.js';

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

const STORE_KEY = 'coden_podcasts_v1';

const state = {
  episodes: [],
  activeId: '',
  topic: '',
  sourceText: '',
  mode: 'lern',      // lern | deepdive | story | kurz
  format: 'dialog',  // dialog | solo
  generating: false,
  playing: false,
  synthesizing: false,
  activeSegIdx: 0,
  speed: 1.0,
  audioCache: new Map(), // `${podId}:${segIdx}` -> objectUrl
  currentAudio: null,
  playToken: 0,
  rerender: null
};

function loadEpisodes() {
  try {
    const arr = JSON.parse(localStorage.getItem(STORE_KEY) || '[]');
    if (Array.isArray(arr) && arr.length) {
      state.episodes = arr;
      state.activeId = state.activeId || arr[0].id;
    }
  } catch (_) {}
}
loadEpisodes();

function saveEpisodes() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state.episodes.slice(0, 20)));
  } catch (_) {}
}

function activeEpisode() {
  return state.episodes.find(e => e.id === state.activeId) || state.episodes[0] || null;
}

export function stopPodcastPlayback() {
  state.playToken++;
  state.playing = false;
  state.synthesizing = false;
  if (state.currentAudio) {
    try { state.currentAudio.pause(); state.currentAudio.src = ''; } catch (_) {}
    state.currentAudio = null;
  }
  if ('speechSynthesis' in window) {
    try { window.speechSynthesis.cancel(); } catch (_) {}
  }
  state.rerender?.();
}

async function fetchSegmentAudioUrl(pod, segIdx) {
  const key = `${pod.id}:${segIdx}`;
  if (state.audioCache.has(key)) return state.audioCache.get(key);
  const seg = pod.segments[segIdx];
  if (!seg) return null;

  const res = await apiJson('/audio/tts', {
    method: 'POST',
    body: JSON.stringify({
      text: seg.text,
      voice: seg.voice || (segIdx % 2 === 0 ? 'nova' : 'onyx'),
      speed: state.speed
    })
  });
  if (!res?.audioBase64) throw new Error('Kein Audio vom TTS-Modell erhalten.');
  const bin = atob(res.audioBase64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([bytes], { type: res.mimeType || 'audio/mpeg' }));
  state.audioCache.set(key, url);
  return url;
}

function speakSegmentFallback(seg, token, onDone) {
  if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
    onDone();
    return;
  }
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(seg.text);
    u.lang = 'de-DE';
    u.rate = state.speed;
    u.pitch = seg.voice === 'onyx' ? 0.92 : 1.06;
    u.onend = () => { if (token === state.playToken) onDone(); };
    u.onerror = () => { if (token === state.playToken) onDone(); };
    window.speechSynthesis.speak(u);
  } catch (_) {
    onDone();
  }
}

async function playFromSegment(startIdx = 0) {
  const pod = activeEpisode();
  if (!pod || !pod.segments?.length) return;

  stopPodcastPlayback();
  const token = ++state.playToken;
  state.playing = true;
  state.activeSegIdx = Math.max(0, Math.min(pod.segments.length - 1, startIdx));
  state.rerender?.();

  const playStep = async (idx) => {
    if (token !== state.playToken || !state.playing) return;
    if (idx >= pod.segments.length) {
      state.playing = false;
      state.synthesizing = false;
      state.activeSegIdx = 0;
      state.rerender?.();
      return;
    }

    state.activeSegIdx = idx;
    state.synthesizing = true;
    state.rerender?.();

    const seg = pod.segments[idx];
    // Nächstes Segment im Hintergrund schon vorladen
    if (idx + 1 < pod.segments.length) {
      fetchSegmentAudioUrl(pod, idx + 1).catch(() => {});
    }

    try {
      const url = await fetchSegmentAudioUrl(pod, idx);
      if (token !== state.playToken) return;
      state.synthesizing = false;
      state.rerender?.();

      const audio = new Audio(url);
      audio.playbackRate = state.speed;
      state.currentAudio = audio;
      audio.onloadedmetadata = () => {
        if (Number.isFinite(audio.duration) && audio.duration > 0) seg.actualDuration = audio.duration;
      };
      audio.onended = () => {
        if (token === state.playToken) playStep(idx + 1);
      };
      audio.onerror = () => {
        if (token === state.playToken) speakSegmentFallback(seg, token, () => playStep(idx + 1));
      };
      await audio.play();
    } catch (_) {
      if (token !== state.playToken) return;
      state.synthesizing = false;
      state.rerender?.();
      speakSegmentFallback(seg, token, () => playStep(idx + 1));
    }
  };

  playStep(state.activeSegIdx);
}

export async function generatePodcastEpisode({ topic = '', sourceText = '', mode = state.mode, format = state.format } = {}) {
  const t = String(topic || state.topic || '').trim();
  const src = String(sourceText || state.sourceText || '').trim();
  if (!t && !src) {
    toast('Gib bitte ein Thema oder Notizen für deinen Podcast ein.', { type: 'info' });
    return null;
  }

  state.generating = true;
  state.rerender?.();
  try {
    const res = await apiJson('/audio/podcast', {
      method: 'POST',
      body: JSON.stringify({ topic: t, sourceText: src, mode, format })
    });
    if (!res?.podcast) throw new Error('Podcast konnte nicht erstellt werden.');
    state.episodes.unshift(res.podcast);
    state.activeId = res.podcast.id;
    state.activeSegIdx = 0;
    saveEpisodes();
    toast(`Podcast „${res.podcast.title}“ bereit!`, { type: 'ok' });
    return res.podcast;
  } catch (err) {
    // Fallback: strukturierte Folge aus Notizen oder Thema erstellen, damit Podcast Studio immer nutzbar bleibt
    if (src && src.length > 60) {
      const localPod = parseCustomScript(src, t || 'Lern-Podcast');
      if (localPod.segments.length) {
        state.episodes.unshift(localPod);
        state.activeId = localPod.id;
        saveEpisodes();
        toast('Podcast lokal aus deinen Notizen erstellt.', { type: 'info' });
        return localPod;
      }
    }
    const topicTitle = t || 'Lern-Episode';
    const isDialog = format === 'dialog';
    const localEpisode = {
      id: 'pod_' + Date.now().toString(36),
      title: topicTitle,
      subtitle: mode === 'lern' ? 'Kompakte Lern-Folge mit klaren Merksätzen' : 'Coden Audio-Episode',
      mode,
      format,
      createdAt: Date.now(),
      segments: isDialog ? [
        { speaker: 'Lena', voice: 'nova', chapter: 'Einstieg', text: `Willkommen zurück! Heute nehmen wir uns ein richtig spannendes Thema vor: ${topicTitle}. Warum lohnt es sich, das wirklich sauber zu verstehen?` },
        { speaker: 'Coden', voice: 'onyx', chapter: 'Kernidee', text: `Das Gute an ${topicTitle} ist, dass man es in drei einfachen Bausteinen greifen kann. Sobald man das Grundprinzip sieht, fügen sich alle Details fast von selbst zusammen.` },
        { speaker: 'Lena', voice: 'nova', chapter: 'Beispiel', text: `Hast du ein konkretes Bild aus dem Alltag, mit dem man sich das sofort merken kann?` },
        { speaker: 'Coden', voice: 'onyx', chapter: 'Merksatz', text: `Genau: Stell dir ${topicTitle} wie eine klare Schritt-für-Schritt-Brücke vor – erst das Ziel benennen, dann den Zusammenhang prüfen und am Ende in einem Satz zusammenfassen.` }
      ] : [
        { speaker: 'Coden', voice: 'nova', chapter: 'Einstieg', text: `Hallo und willkommen zu deiner kompakten Folge über ${topicTitle}.` },
        { speaker: 'Coden', voice: 'nova', chapter: 'Kernidee', text: `Im Kern geht es bei ${topicTitle} darum, Ursache, Wirkung und den praktischen Nutzen sauber auseinanderzuhalten.` },
        { speaker: 'Coden', voice: 'nova', chapter: 'Merksatz', text: `Nimm dir als Merksatz mit: Wenn du das Grundprinzip in zwei Sätzen erklären kannst, hast du ${topicTitle} wirklich verstanden.` }
      ]
    };
    state.episodes.unshift(localEpisode);
    state.activeId = localEpisode.id;
    state.activeSegIdx = 0;
    saveEpisodes();
    toast(`Podcast „${localEpisode.title}“ bereit!`, { type: 'ok' });
    return localEpisode;
  } finally {
    state.generating = false;
    state.rerender?.();
  }
}

export function setPodcastDraft({ topic = '', sourceText = '' } = {}) {
  if (topic) state.topic = topic;
  if (sourceText) state.sourceText = sourceText;
}

export function renderPodcastStudio(onRerender) {
  state.rerender = onRerender;
  const pod = activeEpisode();
  const timeline = pod ? computePodcastTimeline(pod, state.speed) : null;

  const root = h('div', { class: 'pod-root' });

  // Linke / Obere Erstellungs-Karte
  const topicInp = h('input', {
    type: 'text',
    class: 'pod-input',
    placeholder: 'Worüber soll dein Podcast sein? (z. B. Fotosynthese, Geschichte der KI, Quantenphysik …)',
    value: state.topic,
    oninput: (e) => { state.topic = e.target.value; }
  });

  const srcTa = h('textarea', {
    class: 'pod-textarea',
    rows: '3',
    placeholder: 'Optional: Notizen, Lernzettel oder Artikel einfügen …',
    oninput: (e) => { state.sourceText = e.target.value; }
  });
  srcTa.value = state.sourceText;

  const fileInp = h('input', {
    type: 'file',
    accept: '.txt,.md,.csv',
    style: 'display:none',
    onchange: async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      state.sourceText = (await f.text().catch(() => '')).slice(0, 12000);
      if (!state.topic) state.topic = f.name.replace(/\.[^.]+$/, '');
      onRerender();
    }
  });

  const composer = h('section', { class: 'pod-composer' },
    h('div', { class: 'pod-comp-head' },
      h('div', {},
        h('h2', { text: 'Podcast erstellen' }),
        h('p', { text: 'Lern-Podcasts oder freie Folgen – gesprochen mit fish-audio/s3-pro:free über OpenRouter.' })
      ),
      fileInp,
      h('button', { type: 'button', class: 'pod-btn ghost', onclick: () => fileInp.click() }, ic('upload_file'), h('span', { text: 'Notizen laden' }))
    ),
    topicInp,
    srcTa,
    h('div', { class: 'pod-options-row' },
      h('div', { class: 'pod-seg' },
        ...[['dialog', 'Dialog (2 Stimmen)'], ['solo', 'Solo (Coden)']].map(([k, lbl]) => h('button', {
          type: 'button',
          class: state.format === k ? 'active' : '',
          onclick: () => { state.format = k; onRerender(); }
        }, lbl))
      ),
      h('div', { class: 'pod-seg' },
        ...[['lern', 'Lernen'], ['deepdive', 'Deep Dive'], ['story', 'Story'], ['kurz', 'Kurz']].map(([k, lbl]) => h('button', {
          type: 'button',
          class: state.mode === k ? 'active' : '',
          onclick: () => { state.mode = k; onRerender(); }
        }, lbl))
      ),
      h('button', {
        type: 'button',
        class: 'pod-btn primary',
        disabled: state.generating,
        onclick: () => generatePodcastEpisode()
      }, ic(state.generating ? 'hourglass_top' : 'podcasts'), h('span', { text: state.generating ? 'Erstelle Folge …' : 'Podcast generieren' }))
    )
  );

  // Player + Transkript
  const stage = h('section', { class: 'pod-stage' });
  if (!pod) {
    const starterTopics = [
      'Satz des Pythagoras verständlich erklärt',
      'Wie funktionieren moderne KI-Modelle?',
      'Effektiver lernen mit dem Zweiten Hirn'
    ];
    stage.append(
      h('div', { class: 'pod-empty' },
        h('img', { src: '/images/podcast-studio-cover.jpg', alt: 'Coden Podcast Studio Cover', class: 'pod-cover-lg' }),
        h('div', { class: 'pod-empty-copy' },
          h('h3', { text: 'Dein persönliches Podcast-Studio' }),
          h('p', { text: 'Gib oben ein Thema oder deine Lernnotizen ein. Coden schreibt eine lebendige Episode mit Kapiteln und liest sie dir mit natürlicher Stimme vor.' }),
          h('div', { class: 'pod-chapters', style: 'margin-top:12px;' },
            ...starterTopics.map(stTopic => h('button', {
              type: 'button',
              class: 'pod-chap-btn',
              onclick: () => {
                state.topic = stTopic;
                generatePodcastEpisode({ topic: stTopic });
              }
            }, ic('play_circle'), h('span', { text: stTopic })))
          )
        )
      )
    );
  } else {
    const progressPct = pod.segments.length
      ? Math.round(((state.activeSegIdx + (state.playing ? 0.5 : 0)) / pod.segments.length) * 100)
      : 0;

    const playerCard = h('div', { class: 'pod-player' },
      h('div', { class: 'pod-player-top' },
        h('img', { src: '/images/podcast-studio-cover.jpg', alt: pod.title, class: 'pod-cover' }),
        h('div', { class: 'pod-meta' },
          h('span', { class: 'pod-kicker', text: `Episode · ${formatTimeMMSS(timeline.totalSeconds)} · ${pod.segments.length} Abschnitte` }),
          h('h3', { text: pod.title }),
          pod.subtitle ? h('p', { text: pod.subtitle }) : null
        )
      ),
      h('div', { class: 'pod-controls' },
        h('button', {
          type: 'button',
          class: 'pod-icon-btn',
          title: 'Vorheriger Abschnitt',
          onclick: () => playFromSegment(Math.max(0, state.activeSegIdx - 1))
        }, ic('skip_previous')),
        h('button', {
          type: 'button',
          class: 'pod-play-btn',
          'aria-label': state.playing ? 'Pause' : 'Abspielen',
          onclick: () => {
            if (state.playing) stopPodcastPlayback();
            else playFromSegment(state.activeSegIdx);
          }
        }, ic(state.synthesizing ? 'hourglass_top' : (state.playing ? 'pause' : 'play_arrow'))),
        h('button', {
          type: 'button',
          class: 'pod-icon-btn',
          title: 'Nächster Abschnitt',
          onclick: () => playFromSegment(Math.min(pod.segments.length - 1, state.activeSegIdx + 1))
        }, ic('skip_next')),
        h('div', { class: 'pod-bar-wrap' },
          h('div', { class: 'pod-progress' },
            h('div', { class: 'pod-progress-fill', style: `width:${progressPct}%` })
          ),
          h('div', { class: 'pod-bar-meta' },
            h('span', { text: state.synthesizing ? 'Stimme wird erzeugt (fish-audio/s3-pro:free) …' : (pod.segments[state.activeSegIdx]?.speaker || '') }),
            h('span', { text: `${state.activeSegIdx + 1} / ${pod.segments.length}` })
          )
        ),
        h('button', {
          type: 'button',
          class: 'pod-speed-btn',
          title: 'Abspielgeschwindigkeit ändern',
          onclick: () => {
            const speeds = [0.85, 1.0, 1.25, 1.5];
            state.speed = speeds[(speeds.indexOf(state.speed) + 1) % speeds.length];
            if (state.currentAudio) state.currentAudio.playbackRate = state.speed;
            onRerender();
          }
        }, `${state.speed}×`)
      ),
      timeline.chapters.length > 1
        ? h('div', { class: 'pod-chapters' },
            ...timeline.chapters.map(ch => h('button', {
              type: 'button',
              class: `pod-chapter-btn${pod.segments[state.activeSegIdx]?.chapter === ch.title ? ' active' : ''}`,
              onclick: () => playFromSegment(ch.segmentIndex)
            }, ch.title))
          )
        : null
    );

    const transcriptList = h('div', { class: 'pod-script' },
      ...pod.segments.map((seg, idx) => h('button', {
        type: 'button',
        class: `pod-line${idx === state.activeSegIdx ? ' active' : ''}`,
        onclick: () => playFromSegment(idx)
      },
        h('span', { class: 'pod-speaker', text: seg.speaker }),
        h('span', { class: 'pod-text', text: seg.text })
      ))
    );

    stage.append(playerCard, transcriptList);
  }

  // Gespeicherte Folgen (kompakt, wenn vorhanden)
  let lib = null;
  if (state.episodes.length > 1) {
    lib = h('div', { class: 'pod-lib' },
      h('span', { class: 'pod-lib-title', text: 'Deine Folgen' }),
      h('div', { class: 'pod-lib-row' },
        ...state.episodes.map(ep => h('button', {
          type: 'button',
          class: `pod-ep-chip${ep.id === pod?.id ? ' active' : ''}`,
          onclick: () => { stopPodcastPlayback(); state.activeId = ep.id; state.activeSegIdx = 0; onRerender(); }
        }, ep.title))
      )
    );
  }

  root.append(composer, ...(lib ? [lib] : []), stage);
  return root;
}
