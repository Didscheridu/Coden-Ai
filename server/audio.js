// server/audio.js – OpenRouter Audio-Dienste für Coden AI:
// - Speech-to-Text (Diktat / Mikrofon-Aufnahme) via fish-audio/transcribe-2-pro:free
// - Text-to-Speech (Vorlesen & Podcast-Stimmen) via fish-audio/s3-pro:free
// - Podcast-Studio Skript-Generator (Lern-Podcasts & beliebige Themen)
const express = require('express');
const { rateLimit } = require('./rateLimit');
const { generate } = require('./ai');
const { wrapRouter } = require('./util');

const OPENROUTER_STT_MODEL = 'fish-audio/transcribe-2-pro:free';
const OPENROUTER_TTS_MODEL = 'fish-audio/s3-pro:free';
const OPENROUTER_BASE = 'https://openrouter.ai/api/v1';

function openRouterHeaders(extra = {}) {
  const key = String(process.env.OPENROUTER_API_KEY || '').trim();
  return {
    Authorization: `Bearer ${key}`,
    'HTTP-Referer': process.env.APP_URL || 'https://coden-ai.vercel.app',
    'X-Title': 'Coden AI',
    ...extra
  };
}

function guessAudioExt(mimeType = '') {
  const m = String(mimeType || '').toLowerCase();
  if (m.includes('webm')) return { ext: 'webm', format: 'webm', mime: 'audio/webm' };
  if (m.includes('ogg')) return { ext: 'ogg', format: 'ogg', mime: 'audio/ogg' };
  if (m.includes('mp4') || m.includes('m4a')) return { ext: 'm4a', format: 'mp4', mime: 'audio/mp4' };
  if (m.includes('mpeg') || m.includes('mp3')) return { ext: 'mp3', format: 'mp3', mime: 'audio/mpeg' };
  return { ext: 'wav', format: 'wav', mime: 'audio/wav' };
}

function stripDataUrlPrefix(b64 = '') {
  const s = String(b64 || '').trim();
  const idx = s.indexOf(',');
  return s.startsWith('data:') && idx !== -1 ? s.slice(idx + 1) : s;
}

async function transcribeWithOpenRouter({ audioBase64, mimeType, language = 'de' }) {
  const key = String(process.env.OPENROUTER_API_KEY || '').trim();
  if (!key) {
    const err = new Error('OpenRouter API-Schlüssel ist auf dem Server nicht konfiguriert.');
    err.status = 503;
    err.code = 'AUDIO_NOT_CONFIGURED';
    throw err;
  }

  const cleanB64 = stripDataUrlPrefix(audioBase64);
  if (!cleanB64 || cleanB64.length < 32) {
    const err = new Error('Die Audio-Aufnahme ist leer.');
    err.status = 400;
    throw err;
  }
  const buf = Buffer.from(cleanB64, 'base64');
  if (buf.length > 12 * 1024 * 1024) {
    const err = new Error('Die Audio-Aufnahme ist zu groß (maximal 12 MB).');
    err.status = 413;
    throw err;
  }

  const info = guessAudioExt(mimeType);
  let lastError = 'Transkription fehlgeschlagen.';

  // 1) Dokumentierter OpenRouter STT-Endpunkt (/api/v1/audio/transcriptions) mit JSON + Base64 input_audio
  try {
    const r = await fetch(`${OPENROUTER_BASE}/audio/transcriptions`, {
      method: 'POST',
      headers: openRouterHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        model: OPENROUTER_STT_MODEL,
        input_audio: {
          data: cleanB64,
          format: info.format
        }
      })
    });
    const raw = await r.text();
    if (r.ok) {
      let text = raw.trim();
      try {
        const parsed = JSON.parse(raw);
        text = String(parsed.text || parsed.transcript || '').trim();
      } catch (_) {}
      if (text) return { text, model: OPENROUTER_STT_MODEL };
    } else {
      try {
        const j = JSON.parse(raw);
        lastError = j?.error?.message || j?.message || `HTTP ${r.status}`;
      } catch (_) {
        lastError = `HTTP ${r.status}`;
      }
    }
  } catch (e) {
    lastError = e?.message || lastError;
  }

  // 2) Zweiter Versuch über denselben Endpunkt (/api/v1/audio/transcriptions) als multipart/form-data
  try {
    const form = new FormData();
    form.append('model', OPENROUTER_STT_MODEL);
    form.append('response_format', 'json');
    if (language) form.append('language', String(language).slice(0, 8));
    form.append('file', new Blob([buf], { type: info.mime }), `aufnahme.${info.ext}`);

    const r = await fetch(`${OPENROUTER_BASE}/audio/transcriptions`, {
      method: 'POST',
      headers: openRouterHeaders(),
      body: form
    });
    const raw = await r.text();
    if (r.ok) {
      let text = raw.trim();
      try {
        const parsed = JSON.parse(raw);
        text = String(parsed.text || parsed.transcript || '').trim();
      } catch (_) {}
      if (text) return { text, model: OPENROUTER_STT_MODEL };
    } else {
      try {
        const j = JSON.parse(raw);
        lastError = j?.error?.message || j?.message || lastError;
      } catch (_) {
        lastError = `HTTP ${r.status}`;
      }
    }
  } catch (e) {
    lastError = e?.message || lastError;
  }

  const err = new Error(lastError || 'Spracherkennung über OpenRouter fehlgeschlagen.');
  err.status = 502;
  throw err;
}

async function synthesizeWithOpenRouter({ text, voice = '' }) {
  const key = String(process.env.OPENROUTER_API_KEY || '').trim();
  if (!key) {
    const err = new Error('OpenRouter API-Schlüssel ist auf dem Server nicht konfiguriert.');
    err.status = 503;
    err.code = 'AUDIO_NOT_CONFIGURED';
    throw err;
  }

  const cleanText = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 3800);
  if (!cleanText) {
    const err = new Error('Kein Text zum Vorlesen vorhanden.');
    err.status = 400;
    throw err;
  }

  let lastError = 'Sprachausgabe fehlgeschlagen.';

  // Dokumentierter OpenRouter TTS-Endpunkt (/api/v1/audio/speech) für fish-audio/s3-pro:free
  // Keine OpenAI-spezifischen Voice-Namen wie "alloy"/"nova" senden, da Fish Audio eigene Standard-Stimmen nutzt.
  const payload = {
    model: OPENROUTER_TTS_MODEL,
    input: cleanText,
    response_format: 'mp3'
  };
  const customVoice = String(voice || '').trim();
  if (customVoice && !['alloy', 'nova', 'onyx', 'echo', 'fable', 'shimmer'].includes(customVoice.toLowerCase())) {
    payload.voice = customVoice.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  }

  try {
    const r = await fetch(`${OPENROUTER_BASE}/audio/speech`, {
      method: 'POST',
      headers: openRouterHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    });

    if (r.ok) {
      const ct = String(r.headers.get('content-type') || 'audio/mpeg').toLowerCase();
      if (ct.includes('audio') || ct.includes('octet-stream')) {
        const arr = Buffer.from(await r.arrayBuffer());
        if (arr.length > 100) {
          return {
            audioBase64: arr.toString('base64'),
            mimeType: ct.includes('audio') ? ct.split(';')[0] : 'audio/mpeg',
            model: OPENROUTER_TTS_MODEL
          };
        }
      } else {
        const j = await r.json().catch(() => null);
        const b64 = j?.audio_base64 || j?.audio?.data || j?.data || j?.audioBase64;
        if (typeof b64 === 'string' && b64.length > 64) {
          return { audioBase64: stripDataUrlPrefix(b64), mimeType: 'audio/mpeg', model: OPENROUTER_TTS_MODEL };
        }
        const downloadUrl = j?.url || j?.audio_url || j?.audio?.url;
        if (typeof downloadUrl === 'string' && /^https:\/\//i.test(downloadUrl)) {
          const dl = await fetch(downloadUrl);
          if (dl.ok) {
            const arr = Buffer.from(await dl.arrayBuffer());
            if (arr.length > 100) {
              return { audioBase64: arr.toString('base64'), mimeType: 'audio/mpeg', model: OPENROUTER_TTS_MODEL };
            }
          }
        }
      }
    } else {
      const raw = await r.text().catch(() => '');
      try {
        const j = JSON.parse(raw);
        lastError = j?.error?.message || j?.message || `HTTP ${r.status}`;
      } catch (_) {
        lastError = `HTTP ${r.status}`;
      }
    }
  } catch (e) {
    lastError = e?.message || lastError;
  }

  const err = new Error(lastError || 'Text-to-Speech über OpenRouter nicht verfügbar.');
  err.status = 502;
  throw err;
}

function extractJsonObject(raw = '') {
  const s = String(raw || '').trim();
  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1].trim() : s;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('Ungültiges Podcast-Format.');
  return JSON.parse(body.slice(start, end + 1));
}

function normalizePodcastPayload(parsed, fallbackTopic = 'Lern-Podcast') {
  const title = String(parsed?.title || fallbackTopic).trim().slice(0, 120);
  const subtitle = String(parsed?.subtitle || 'Erstellt mit Coden Podcast Studio').trim().slice(0, 180);
  const summary = String(parsed?.summary || '').trim().slice(0, 400);
  const rawSegs = Array.isArray(parsed?.segments) ? parsed.segments : [];
  const segments = rawSegs
    .filter(s => s && typeof s.text === 'string' && s.text.trim())
    .slice(0, 24)
    .map((s, idx) => {
      const sp = String(s.speaker || (idx % 2 === 0 ? 'Mira' : 'Jonas')).trim().slice(0, 32);
      const voice = String(s.voice || (idx % 2 === 0 ? 'nova' : 'onyx')).trim().slice(0, 24);
      return {
        id: `seg_${idx + 1}`,
        speaker: sp,
        voice,
        chapter: String(s.chapter || '').trim().slice(0, 80),
        text: String(s.text).replace(/\s+/g, ' ').trim().slice(0, 900)
      };
    });
  if (!segments.length) throw new Error('Podcast enthält keine Abschnitte.');
  const chapters = [];
  segments.forEach((seg, idx) => {
    if (seg.chapter && !chapters.some(c => c.title === seg.chapter)) {
      chapters.push({ title: seg.chapter, segmentIndex: idx });
    }
  });
  if (!chapters.length) chapters.push({ title: 'Einstieg', segmentIndex: 0 });
  return {
    id: 'pod_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    title,
    subtitle,
    summary,
    chapters,
    segments,
    ttsModel: OPENROUTER_TTS_MODEL,
    createdAt: new Date().toISOString()
  };
}

function audioRouter(requireAuth) {
  const r = express.Router();
  wrapRouter(r);

  r.get('/status', requireAuth, (req, res) => {
    res.json({
      configured: !!String(process.env.OPENROUTER_API_KEY || '').trim(),
      sttModel: OPENROUTER_STT_MODEL,
      ttsModel: OPENROUTER_TTS_MODEL
    });
  });

  r.post('/transcribe', requireAuth, rateLimit('audio_stt', 25, 300), async (req, res) => {
    const { audioBase64, mimeType, language } = req.body || {};
    if (!audioBase64) return res.status(400).json({ error: 'Keine Audio-Aufnahme übermittelt.' });
    try {
      const out = await transcribeWithOpenRouter({ audioBase64, mimeType, language });
      res.json(out);
    } catch (e) {
      res.status(e.status || 502).json({ error: e.message, code: e.code || 'STT_ERROR', model: OPENROUTER_STT_MODEL });
    }
  });

  r.post('/tts', requireAuth, rateLimit('audio_tts', 45, 300), async (req, res) => {
    const { text, voice, speed } = req.body || {};
    if (!text || !String(text).trim()) return res.status(400).json({ error: 'Text fehlt.' });
    try {
      const out = await synthesizeWithOpenRouter({ text, voice, speed });
      res.json(out);
    } catch (e) {
      res.status(e.status || 502).json({ error: e.message, code: e.code || 'TTS_ERROR', model: OPENROUTER_TTS_MODEL });
    }
  });

  r.post('/podcast', requireAuth, rateLimit('audio_podcast', 10, 600), async (req, res) => {
    const topic = String(req.body?.topic || '').trim().slice(0, 300);
    const sourceText = String(req.body?.sourceText || '').trim().slice(0, 12000);
    const mode = ['lern', 'deepdive', 'story', 'kurz'].includes(req.body?.mode) ? req.body.mode : 'lern';
    const format = req.body?.format === 'solo' ? 'solo' : 'dialog';
    if (!topic && !sourceText) {
      return res.status(400).json({ error: 'Bitte gib ein Thema oder Lernmaterial für den Podcast an.' });
    }

    const segCount = mode === 'kurz' ? '6 bis 8' : mode === 'deepdive' ? '12 bis 15' : '8 bis 11';
    const hostDesc = format === 'solo'
      ? 'Ein einzelner sympathischer Moderator namens „Coden“ (voice: "nova").'
      : 'Zwei natürliche, kluge Moderatoren: „Mira“ (voice: "nova", neugierig, strukturiert) und „Jonas“ (voice: "onyx", anschaulich, bringt Beispiele und Aha-Momente).';

    const sys = `Du bist ein preisgekrönter deutscher Podcast-Autor (Stil: Deutschlandfunk Nova / Quarks / NotebookLM Audio Overview).
Schreibe ein lebendiges, flüssig sprechbares Podcast-Skript auf Deutsch.
REGELN:
- Keine Regieanweisungen in Klammern, keine Sternchen, kein Markdown im Sprechtext.
- Natürliche, kurze bis mittellange Sätze, die sich beim Vorlesen großartig anhören.
- ${hostDesc}
- Umfang: ${segCount} abwechslungsreiche Redebeiträge mit 3–4 sinnvollen Kapiteln.
- Antworte AUSSCHLIESSLICH mit gültigem JSON in diesem Schema:
{
  "title": "Packender Episodentitel",
  "subtitle": "Kurzer Untertitel (max. 12 Wörter)",
  "summary": "2 knappe Sätze, was man in dieser Folge lernt",
  "segments": [
    { "speaker": "Mira", "voice": "nova", "chapter": "Kapitelname", "text": "Gesprochener Absatz (2–4 Sätze)." }
  ]
}`;

    const userPrompt = [
      topic ? `THEMA: ${topic}` : '',
      `STIL: ${mode === 'lern' ? 'Lern-Podcast mit Merksätzen, Eselsbrücken und kurzen Rückfragen' : mode === 'deepdive' ? 'Tiefgehende Analyse mit klaren Vergleichen' : mode === 'story' ? 'Spannendes Storytelling mit rotem Faden' : 'Kompakte 2-Minuten-Zusammenfassung'}`,
      sourceText ? `\nMATERIAL / NOTIZEN:\n${sourceText}` : ''
    ].filter(Boolean).join('\n');

    try {
      const raw = await generate('flash', [
        { role: 'system', content: sys },
        { role: 'user', content: userPrompt }
      ], { isOwner: req.user?.isOwner, uid: req.user?.uid, maxTokens: 3200 });
      const parsed = extractJsonObject(raw);
      const podcast = normalizePodcastPayload(parsed, topic || 'Coden Podcast');
      res.json({ podcast, ttsModel: OPENROUTER_TTS_MODEL });
    } catch (e) {
      res.status(e.status || 502).json({ error: e.message || 'Podcast-Skript konnte nicht erstellt werden.' });
    }
  });

  return r;
}

module.exports = {
  audioRouter,
  OPENROUTER_STT_MODEL,
  OPENROUTER_TTS_MODEL,
  normalizePodcastPayload
};
