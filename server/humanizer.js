// server/humanizer.js – Kostenlose Humanizer- & Stil-API (Pollinations Free Text API + LanguageTool Public API + optionaler Custom-Provider + Coden-Fallback)
const express = require('express');
const dns = require('dns');
const { rateLimit } = require('./rateLimit');
const { wrapRouter } = require('./util');
const { generate } = require('./ai');

try { dns.setDefaultResultOrder('ipv4first'); } catch (_) {}

const POLLINATIONS_URL = 'https://text.pollinations.ai/';
const LANGUAGETOOL_URL = 'https://api.languagetool.org/v2/check';

const PROTECTED_PATTERNS = [
  /```[\s\S]*?```/g,
  /<(artifact|handwriting|notebook_write|plot|pie|bars|quiz|flashcards|steps|stats|proscons|tabs|mermaid|chart)\b[^>]*>[\s\S]*?<\/\1>/gi,
  /\$\$[\s\S]*?\$\$/g,
  /`[^`\n]+`/g,
  /\$[^$\n]+\$/g
];

function protectSegments(text) {
  const tokens = [];
  let out = String(text || '');
  for (const re of PROTECTED_PATTERNS) {
    out = out.replace(re, (m) => {
      const key = `@@HZKEEP${tokens.length}@@`;
      tokens.push(m);
      return key;
    });
  }
  return { text: out, tokens };
}

function restoreSegments(text, tokens = []) {
  let out = String(text || '');
  for (let i = 0; i < tokens.length; i++) {
    out = out.replace(new RegExp(`@@HZKEEP${i}@@`, 'g'), () => tokens[i]);
  }
  return out;
}

function deAiPolish(raw) {
  let t = String(raw || '').replace(/\r\n?/g, '\n');
  t = t.replace(/^\s*(?:Hier ist(?: die| der| dein| deine)?[^:\n]{0,60}:|Gerne[!.,]?|Natürlich[!.,]?|Sehr gerne[!.,]?|Klar[!.,]?|Here is[^:\n]{0,60}:)\s*\n+/i, '');
  t = t.replace(/^```(?:markdown|md|text)?\s*\n([\s\S]*?)\n```\s*$/i, '$1');
  t = t
    .replace(/\bZusammenfassend lässt sich sagen,\s*dass\s+/gi, '')
    .replace(/\bAbschließend lässt sich festhalten,\s*dass\s+/gi, '')
    .replace(/\bEs ist wichtig zu beachten,\s*dass\s+/gi, 'Wichtig ist: ')
    .replace(/\bEs gilt zu beachten,\s*dass\s+/gi, 'Zu beachten ist: ')
    .replace(/\bDarüber hinaus\b/g, 'Außerdem')
    .replace(/\bdarüber hinaus\b/g, 'außerdem')
    .replace(/\bDes Weiteren\b/g, 'Außerdem')
    .replace(/\bdes Weiteren\b/g, 'außerdem')
    .replace(/\bNichtsdestotrotz\b/g, 'Trotzdem')
    .replace(/\bnichtsdestotrotz\b/g, 'trotzdem')
    .replace(/\bInfolgedessen\b/g, 'Deshalb')
    .replace(/\binfolgedessen\b/g, 'deshalb')
    .replace(/\bIt is important to note that\s+/gi, 'Note that ')
    .replace(/\bIn conclusion,\s+/gi, '')
    .replace(/\bFurthermore,\s+/g, 'Also, ')
    .replace(/\bMoreover,\s+/g, 'Besides, ');

  t = t.replace(/(\S)\s*—\s*(\S)/g, '$1, $2');
  t = t.replace(/\s*—\s*/g, ', ');
  t = t.replace(/([a-zäöüß.,!?])\s+–\s+([a-zäöüß])/g, '$1, $2');
  t = t.replace(/(^|\n|[.!?]\s+)([a-zäöü])/g, (_, pre, ch) => pre + ch.toUpperCase());
  return t.replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

function buildSystemPrompt({ strength = 'balanced', keepTerms = true, shortSentences = true, duTone = true } = {}) {
  const s = ['gentle', 'balanced', 'strong'].includes(strength) ? strength : 'balanced';
  const level = s === 'gentle'
    ? 'Stufe 1 (Behutsam): Entferne KI-Floskeln, Gedankenstriche als Füllsel, unnötiges Passiv und steife Übergänge. Behalte Satzbau und Absatzstruktur weitgehend bei.'
    : s === 'strong'
      ? 'Stufe 3 (Stark & locker): Formuliere den Text frei, lebendig und direkt in natürlicher, menschlicher Alltagssprache um. Teile lange Sätze auf und variiere den Rhythmus.'
      : 'Stufe 2 (Ausgewogen): Formuliere den Text natürlich, aktiv und flüssig um. Ersetze steife KI-Wendungen und Schachtelsätze durch klare menschliche Sprache.';

  return [
    'Du bist ein präziser Text-Redakteur (Humanizer).',
    'Deine Aufgabe: Schreibe den gegebenen Text so um, dass er echt, flüssig und menschlich klingt – ohne typische KI-Muster.',
    level,
    'Regeln:',
    '1. Gib AUSSCHLIESSLICH den fertigen Text zurück. Keine Einleitung, keine Kommentare, kein Schlusswort.',
    '2. Behalte die Sprache des Ausgangstexts exakt bei (Deutsch bleibt Deutsch, Englisch bleibt Englisch).',
    '3. Verändere keine Fakten, Namen, Jahreszahlen oder Zahlenwerte.',
    '4. Lass Platzhalter wie @@HZKEEP0@@ exakt unverändert.',
    keepTerms
      ? '5. Behalte wichtige Fachbegriffe korrekt bei, erkläre drumherum aber verständlich.'
      : '5. Ersetze unnötig hochgestochene Fremdwörter durch normale Alltagswörter.',
    shortSentences
      ? '6. Löse lange Schachtelsätze in kurze, aktive Sätze auf.'
      : '6. Variiere die Satzlänge natürlich.',
    duTone
      ? '7. Falls der Text Leser direkt anspricht, nutze einen freundlichen, natürlichen Ton.'
      : '7. Behalte die sachliche Perspektive des Ausgangstexts exakt bei.',
    '8. Verwende KEINE langen Gedankenstriche (—), keine Floskeln („Es ist wichtig zu beachten“, „Zusammenfassend lässt sich sagen“, „Darüber hinaus“, „Des Weiteren“, „Nichtsdestotrotz“, „maßgeblich“, „vielschichtig“, „unabdingbar“) und keine starren „**Begriff:** Erklärung“-Muster.'
  ].join('\n');
}

function isSafeExternalHttpsUrl(raw) {
  try {
    const u = new URL(String(raw || '').trim());
    if (u.protocol !== 'https:') return false;
    const h = u.hostname.toLowerCase();
    if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return false;
    if (/^(?:127\.|10\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.|0\.|\[?::1\]?|\[?fe80:|\[?fc|\[?fd)/i.test(h)) return false;
    return true;
  } catch (_) {
    return false;
  }
}

async function fetchWithTimeout(url, opts = {}, ms = 14000) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ac.signal });
  } finally {
    clearTimeout(timer);
  }
}

// 1. Kostenlose LanguageTool Public API (https://api.languagetool.org/v2/check) – ohne API-Key
async function checkWithLanguageTool(text, language = 'auto') {
  const clean = String(text || '').trim();
  if (!clean) return { language: '', matches: [] };
  const body = new URLSearchParams({
    text: clean.slice(0, 15000),
    language: /^[a-z]{2}(?:-[A-Z]{2})?$|^auto$/.test(String(language || 'auto')) ? String(language || 'auto') : 'auto',
    level: 'picky'
  });
  const res = await fetchWithTimeout(LANGUAGETOOL_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Accept': 'application/json',
      'User-Agent': 'CodenHumanizer/1.0'
    },
    body
  }, 10000);
  if (!res.ok) throw new Error(`LanguageTool HTTP ${res.status}`);
  const data = await res.json();
  const matches = Array.isArray(data?.matches) ? data.matches.map(m => ({
    offset: Number(m.offset) || 0,
    length: Number(m.length) || 0,
    message: String(m.message || ''),
    shortMessage: String(m.shortMessage || ''),
    category: String(m.rule?.category?.name || 'Stil'),
    categoryId: String(m.rule?.category?.id || ''),
    ruleId: String(m.rule?.id || ''),
    issueType: String(m.rule?.issueType || ''),
    context: String(m.context?.text || ''),
    replacements: Array.isArray(m.replacements) ? m.replacements.slice(0, 3).map(r => String(r.value || '')).filter(Boolean) : []
  })) : [];
  return {
    language: data?.language?.detectedLanguage?.name || data?.language?.name || '',
    languageCode: data?.language?.detectedLanguage?.code || data?.language?.code || '',
    matches
  };
}

function applySafeLanguageToolFixes(text, matches = []) {
  if (!matches.length) return { text, applied: 0 };
  const safeTypes = new Set(['misspelling', 'typographical', 'grammar', 'style', 'duplication', 'whitespace', 'punctuation']);
  // Von hinten nach vorne anwenden, damit Offsets stabil bleiben; niemals @@HZKEEP@@-Tokens anfassen
  const sorted = [...matches]
    .filter(m => m.replacements.length > 0 && m.length > 0 && safeTypes.has(m.issueType))
    .sort((a, b) => b.offset - a.offset);

  let out = String(text || '');
  let lastStart = Infinity;
  let applied = 0;
  for (const m of sorted) {
    const start = m.offset;
    const end = m.offset + m.length;
    if (end > lastStart || end > out.length || start < 0) continue;
    const orig = out.slice(start, end);
    if (orig.includes('@@HZKEEP') || m.replacements[0].includes('@@HZKEEP')) continue;
    // Keine radikal langen Textersetzungen durch Spellchecker
    if (m.replacements[0].length > Math.max(orig.length * 2 + 12, 48)) continue;
    out = out.slice(0, start) + m.replacements[0] + out.slice(end);
    lastStart = start;
    applied++;
  }
  return { text: out, applied };
}

// 2. Optionaler eigener Humanizer-API-Endpunkt über Server-ENV (z. B. ToHuman / Rephrasy Free Tier)
async function tryCustomHumanizerApi(safeText, opts) {
  const url = String(process.env.HUMANIZER_API_URL || '').trim();
  const key = String(process.env.HUMANIZER_API_KEY || '').trim();
  if (!url || !isSafeExternalHttpsUrl(url)) return null;
  const headers = { 'Content-Type': 'application/json', 'Accept': 'application/json' };
  if (key) headers.Authorization = `Bearer ${key}`;
  const res = await fetchWithTimeout(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      text: safeText,
      strength: opts.strength || 'balanced',
      tone: opts.duTone ? 'casual' : 'standard'
    })
  }, 15000);
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  const out = data?.humanized || data?.humanized_text || data?.output || data?.result || data?.text || '';
  if (typeof out === 'string' && out.trim().length > 10) {
    return { text: out.trim(), provider: 'Externe Humanizer-API' };
  }
  return null;
}

// 3. Kostenlose Pollinations Text API (https://text.pollinations.ai/) – kein API-Key erforderlich
async function tryPollinationsHumanize(safeText, opts) {
  const headers = { 'Content-Type': 'application/json', 'Accept': 'text/plain, application/json' };
  const key = String(process.env.POLLINATIONS_API_KEY || '').trim();
  if (key) headers.Authorization = `Bearer ${key}`;
  const res = await fetchWithTimeout(POLLINATIONS_URL, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      messages: [
        { role: 'system', content: buildSystemPrompt(opts) },
        { role: 'user', content: `Formuliere diesen Text natürlich und menschlich um:\n\n${safeText}` }
      ],
      model: 'openai',
      private: true
    })
  }, 16000);
  if (!res.ok) return null;
  const raw = (await res.text()).trim();
  if (!raw || /Free limit reached|enter\.pollinations\.ai/i.test(raw)) return null;
  return { text: raw, provider: 'Pollinations Free API' };
}

// 4. Fallback über Coden-KI (damit der Humanizer auch bei externem Rate-Limit immer klappt)
async function tryCodenAiHumanize(safeText, opts) {
  const out = await generate([
    { role: 'system', content: buildSystemPrompt(opts) },
    { role: 'user', content: `Formuliere diesen Text natürlich und menschlich um:\n\n${safeText}` }
  ], 'flash');
  const txt = String(out?.text || out || '').trim();
  if (!txt) return null;
  return { text: txt, provider: 'Coden AI' };
}

async function runFreeHumanizer({ text, strength = 'balanced', keepTerms = true, shortSentences = true, duTone = true, language = 'auto', useLanguageTool = true } = {}) {
  const { text: safeInput, tokens } = protectSegments(String(text || '').trim());
  const opts = { strength, keepTerms, shortSentences, duTone };

  let result = null;
  try { result = await tryCustomHumanizerApi(safeInput, opts); } catch (_) {}
  if (!result) {
    try { result = await tryPollinationsHumanize(safeInput, opts); } catch (_) {}
  }
  if (!result) {
    try { result = await tryCodenAiHumanize(safeInput, opts); } catch (_) {}
  }

  let candidate = result ? result.text : safeInput;
  let provider = result ? result.provider : 'Stil-Glättung';
  candidate = deAiPolish(candidate);

  let ltSummary = null;
  if (useLanguageTool) {
    try {
      const lt = await checkWithLanguageTool(candidate, language);
      const fixed = applySafeLanguageToolFixes(candidate, lt.matches);
      candidate = fixed.text;
      ltSummary = {
        language: lt.language,
        checked: true,
        issuesFound: lt.matches.length,
        applied: fixed.applied,
        suggestions: lt.matches.slice(0, 8).map(m => ({
          category: m.category,
          message: m.shortMessage || m.message,
          replacements: m.replacements
        }))
      };
      if (fixed.applied > 0 || lt.matches.length >= 0) {
        provider = result ? `${provider} + LanguageTool` : 'LanguageTool Free API';
      }
    } catch (_) {
      ltSummary = { checked: false, issuesFound: 0, applied: 0, suggestions: [] };
    }
  }

  const finalText = restoreSegments(candidate, tokens);
  return {
    text: finalText,
    provider,
    languageTool: ltSummary
  };
}

function humanizerRouter(requireAuth) {
  const r = wrapRouter(express.Router());
  r.use(requireAuth);

  r.post('/humanize', rateLimit('humanizer', 30, 60), async (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!text) return res.status(400).json({ error: 'Bitte gib zuerst einen Text ein.' });
    if (text.length > 20000) return res.status(400).json({ error: 'Der Text ist zu lang (maximal 20.000 Zeichen).' });

    try {
      const out = await runFreeHumanizer({
        text,
        strength: ['gentle', 'balanced', 'strong'].includes(body.strength) ? body.strength : 'balanced',
        keepTerms: body.keepTerms !== false,
        shortSentences: body.shortSentences !== false,
        duTone: body.duTone !== false,
        language: typeof body.language === 'string' ? body.language : 'auto',
        useLanguageTool: body.useLanguageTool !== false
      });
      res.json({ ok: true, ...out });
    } catch (e) {
      res.status(502).json({ error: e?.message || 'Humanizer-API derzeit nicht erreichbar.' });
    }
  });

  r.post('/check', rateLimit('humanizer-check', 20, 60), async (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!text) return res.status(400).json({ error: 'Bitte gib zuerst einen Text ein.' });
    if (text.length > 15000) return res.status(400).json({ error: 'Der Text ist zu lang (maximal 15.000 Zeichen).' });

    try {
      const { text: safeInput } = protectSegments(text);
      const lt = await checkWithLanguageTool(safeInput, typeof body.language === 'string' ? body.language : 'auto');
      res.json({
        ok: true,
        provider: 'LanguageTool Free API',
        language: lt.language,
        matches: lt.matches.slice(0, 25)
      });
    } catch (e) {
      res.status(502).json({ error: e?.message || 'LanguageTool-Prüfung fehlgeschlagen.' });
    }
  });

  return r;
}

module.exports = {
  humanizerRouter,
  runFreeHumanizer,
  checkWithLanguageTool,
  applySafeLanguageToolFixes,
  deAiPolish
};
