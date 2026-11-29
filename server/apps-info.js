// Apps nachsehen: Ein Helfer liest Kaydens Apps (Namen, Stand, Dateien; bei genannten Apps auch den Code) und
// beantwortet eine Frage dazu. Genutzt im Chat (<apps_info>…</apps_info>) und im Morgenbrief („Deine Apps“).
const express = require('express');
const db = require('./db');
const Usage = require('./usage');
const { generate } = require('./ai');
const { rateLimit } = require('./rateLimit');
const { wrapRouter } = require('./util');
const A = require('../shared/apps-info-core');

const fail = (status, message) => Object.assign(new Error(message), { status });
const str = (v, n) => String(v == null ? '' : v).replace(/\u0000/g, '').slice(0, n);
const iso = (d) => { try { return new Date(d).toISOString().slice(0, 16).replace('T', ' '); } catch (_) { return ''; } };
const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

// Kaydens Apps als Kontext für Coden (Code nur von Apps, nach denen gefragt wird – oder von der zuletzt bearbeiteten)
async function appsContext(uid, question, { maxCode = 14000 } = {}) {
  let apps = [];
  try { apps = await db.runQuery('apps', { where: [['memberUids', 'ARRAY_CONTAINS', uid]], orderBy: 'updated_at', desc: true, limit: 15 }); } catch (e) { return { text: `(Die Apps konnten nicht geladen werden: ${e.message})`, count: 0 }; }
  if (!apps.length) return { text: 'Kayden hat noch keine Apps im Apps-Builder.', count: 0 };
  const q = norm(question);
  const named = apps.filter(a => { const n = norm(a.name); return n.length >= 3 && (q.includes(n) || (a.slug && q.includes(norm(a.slug)))); });
  const wantsCode = named.length ? named : (/\b(app|code|datei|seite|spiel|projekt)/.test(q) ? apps.slice(0, 1) : []);
  const lines = ['## Kaydens Apps (neueste zuerst)'];
  for (const a of apps) {
    const files = Object.keys(a.files || {});
    lines.push(`- ${a.name} (${a.kind || 'web'}${a.published ? ', veröffentlicht' : ''}, Version ${a.version || 1}, zuletzt geändert ${iso(a.updated_at)}) – ${files.length} Dateien: ${files.slice(0, 12).join(', ')}${files.length > 12 ? ' …' : ''}`);
  }
  let budget = maxCode;
  for (const a of wantsCode) {
    const files = Object.entries(a.files || {}).sort(([x], [y]) => (/index\.html$|main|app\./i.test(y) ? 1 : 0) - (/index\.html$|main|app\./i.test(x) ? 1 : 0));
    lines.push(`\n## Code von „${a.name}“`);
    for (const [n, c] of files) {
      if (budget <= 400) { lines.push(`(weitere Dateien gekürzt)`); break; }
      const part = String(c).slice(0, Math.min(budget, 6000));
      budget -= part.length;
      lines.push(`### ${n}\n${part}${part.length < String(c).length ? '\n… (gekürzt)' : ''}`);
    }
  }
  return { text: lines.join('\n'), count: apps.length };
}

const SYSTEM = (name) => `Du schaust für Coden in den Apps von ${name || 'Kayden'} aus dem Apps-Builder nach. Antworte sachlich, kurz und auf Deutsch, nur auf Basis der Daten unten (Apps und ihr Code). Wenn etwas nicht in den Daten steht, sag das. Keine Rückfragen, keine Artefakte, kein Code über 25 Zeilen.`;

// Frage zu Kaydens Apps beantworten. user = { uid, email, isOwner }
async function askApps({ user, question, name = '', signal, meter, tier = 'flash' }) {
  const q = str(question, A.LIMITS.question).trim();
  if (q.length < 3) throw fail(400, 'Die Frage ist zu kurz.');
  const data = (await appsContext(user.uid, q)).text;
  const text = await generate(tier, [
    { role: 'system', content: SYSTEM(name) },
    { role: 'user', content: `${data}\n\n## Frage\n${q}` }
  ], { uid: user.uid, isOwner: user.isOwner, signal, meter, maxTokens: 1800, noTeaser: true });
  return str(text, A.LIMITS.answer).trim();
}

function appsInfoRouter(requireAuth) {
  const r = wrapRouter(express.Router());
  r.use(requireAuth);
  r.post('/ask', rateLimit('appinfo-ask', 20, 600), async (req, res) => {
    const { question, name } = req.body || {};
    const c = await Usage.check(req.user);
    if (!c.ok) return res.status(429).json({ error: c.message, code: 'limit', usage: c.view });
    const meter = new Usage.Meter(req.user, 'flash');
    try {
      const answer = await askApps({ user: req.user, question, name, meter, signal: AbortSignal.timeout(90_000) });
      res.json({ answer });
    } finally { await meter.close().catch(() => {}); }
  });
  r.use((err, req, res, next) => { if (err.status) return res.status(err.status).json({ error: err.message }); console.error('[appinfo]', err); res.status(500).json({ error: 'Die Apps konnten gerade nicht gelesen werden.' }); });
  return r;
}

module.exports = { appsInfoRouter, askApps, appsContext };
