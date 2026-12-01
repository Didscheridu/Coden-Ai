// Codens Morgenbrief: Jeden Morgen (Standard 07:00) arbeitet ein Agenten-Team für Kayden und schreibt einen Brief.
// Ablauf eines Briefs (≈ 2–5 Minuten): Planer → bis zu 4 Agenten gleichzeitig (Hausaufgabe in Handschrift, Lernzettel,
// Karteikarten …) + Stand der Apps → Coden schreibt den Rahmen → fertig, Push „Dein Morgenbrief ist da“.
// Ausgelöst: (1) Cron (/api/cron/tasks, auch über vercel.json), (2) POST /api/brief/tick bei offener App, (3) „Jetzt anfordern“.
// Firestore: brief_settings/{uid} (Einstellungen + letzter Lern-Studio-Schnappschuss), morning_briefs/{id}.
const express = require('express');
const crypto = require('crypto');
const db = require('./db');
const Usage = require('./usage');
const Push = require('./push');
const { generate } = require('./ai');
const { rateLimit } = require('./rateLimit');
const { wrapRouter } = require('./util');
const { askApps } = require('./apps-info');
const B = require('../shared/brief-core');

let waitUntil = () => {};
try { waitUntil = require('@vercel/functions').waitUntil; } catch (_) { /* lokal ohne Vercel */ }
const bg = (p) => { const q = p.catch((e) => console.warn('[brief]', e.message)); waitUntil(q); return q; };
const fail = (status, message) => Object.assign(new Error(message), { status });
const BUDGET_MS = Number(process.env.CODEN_BRIEF_MS) || 270_000; // eine Vercel-Funktion darf 300 s laufen
const STALE_MS = 15 * 60_000; // „läuft“ seit 15 min → gilt als abgebrochen

const setPath = (uid) => `brief_settings/${uid}`;
async function newBrief(build) {
  for (let i = 0; i < 8; i++) {
    const id = 10_000_000 + crypto.randomInt(0, 900_000_000);
    try { return await db.createDoc(`morning_briefs/${id}`, build(id)); } catch (e) { if (e.code === 'ALREADY_EXISTS') continue; throw e; }
  }
  throw fail(500, 'Konnte keine ID vergeben.');
}
const byUid = (uid) => db.runQuery('morning_briefs', { where: [['uid', '==', uid]], limit: 0 });
const parseSnap = (s) => { try { return B.cleanSnapshot(typeof s === 'string' ? JSON.parse(s) : s); } catch (_) { return B.cleanSnapshot(null); } };
const meta = (x) => ({ id: Number(x.id), date: x.date, origin: x.origin, status: x.status, title: x.title, seen: !!x.seen, at: x.created_at, doneAt: x.done_at || null, steps: x.steps || [] });

async function getSettings(uid) {
  const s = await db.getDoc(setPath(uid)).catch(() => null);
  const effective = s ? { ...s, enabled: !!(s.enabled && s.user_set) } : {};
  return { row: s, settings: B.cleanSettings(effective), snapshot: s && s.snapshot ? parseSnap(s.snapshot) : null };
}
async function saveSettings(uid, patch, user) {
  const cur = await db.getDoc(setPath(uid)).catch(() => null);
  const base = { uid, email: (user && user.email) || (cur && cur.email) || '', is_owner: !!(user ? user.isOwner : cur && cur.is_owner), ...B.DEFAULT, user_set: false, last_date: '', manual_day: '', manual_count: 0, snapshot: '', snapshot_at: null, created_at: db.nowIso() };
  const next = { ...base, ...(cur || {}), ...patch, updated_at: db.nowIso() };
  if (!next.user_set) next.enabled = false;
  delete next._id; delete next._updateTime;
  return db.setDoc(setPath(uid), next);
}

// ---------- Ein Brief entsteht ----------
async function runBrief({ user, briefId, snapshot, settings }) {
  const started = Date.now();
  const left = () => Math.max(5_000, BUDGET_MS - (Date.now() - started));
  const today = B.dateKey(Date.now(), settings.tz);
  const name = snapshot.name || (user.email ? user.email.split('@')[0] : 'Kayden');
  const lage = B.snapshotText(snapshot, today);
  const meters = {}; const meterFor = (tier) => (meters[tier] = meters[tier] || new Usage.Meter(user, tier));
  const ask = (tier, sys, content, ms, maxTokens = 3500) => generate(tier, [{ role: 'system', content: sys }, { role: 'user', content }], { uid: user.uid, isOwner: user.isOwner, signal: AbortSignal.timeout(Math.max(5_000, Math.min(ms, left()))), meter: meterFor(tier), maxTokens, noTeaser: true });
  let steps = [];
  const save = (patch) => db.updateDoc(`morning_briefs/${briefId}`, patch).catch((e) => console.warn('[brief] speichern', e.message));
  const mark = (k, state) => { steps = steps.map(s => (s.k === k ? { ...s, state } : s)); return save({ steps }); };

  try {
    const c = await Usage.check(user);
    if (!c.ok) throw fail(429, c.message);

    // 1) Planer
    let jobs = null;
    try { jobs = B.parsePlan(await ask('flash', B.plannerPrompt(), `## Lage\n${lage}`, 45_000, 1200)); } catch (e) { console.warn('[brief] Planer', e.message); }
    if (jobs) jobs = B.enforcePlanRules(jobs, snapshot, today);
    if (!jobs || !jobs.length) jobs = B.fallbackPlan(snapshot, today);
    let hasApps = false;
    try { hasApps = (await db.runQuery('apps', { where: [['memberUids', 'ARRAY_CONTAINS', user.uid]], limit: 1 })).length > 0; } catch (_) { /* ohne Apps */ }
    steps = B.steps(jobs, hasApps);
    await save({ steps });

    // 2) Agenten gleichzeitig (+ Stand der Apps)
    const workerMs = Math.max(20_000, Math.min(170_000, left() - 60_000)); // Platz für den Redakteur lassen
    const sections = await Promise.all(jobs.map(async (job, i) => {
      await mark('job' + i, 'run');
      try {
        const text = await ask('normal', B.workerPrompt(job), `## Lage (Lern-Studio)\n${lage}\n\n## Dein Auftrag\n${job.task}`, workerMs, 5000);
        await mark('job' + i, text.trim() ? 'done' : 'error');
        return { ...job, text };
      } catch (e) { await mark('job' + i, 'error'); console.warn('[brief] Agent', job.title, e.message); return { ...job, text: '' }; }
    }).concat(hasApps ? [(async () => {
      await mark('apps', 'run');
      try {
        const t = await askApps({ user, name, meter: meterFor('flash'), signal: AbortSignal.timeout(Math.min(80_000, left())), question: 'Gib für Kaydens Morgenbrief einen kurzen Stand zu seinen Apps: Welche wurden zuletzt bearbeitet, was ist auffällig oder unfertig, und ein konkreter Vorschlag für heute. Höchstens 5 Stichpunkte.' });
        await mark('apps', 'done'); return { apps: t };
      } catch (e) { await mark('apps', 'error'); return { apps: '' }; }
    })()] : []));
    const apps = (sections.find(s => s && 'apps' in s && !('kind' in s)) || {}).apps || '';
    const work = sections.filter(s => s && 'kind' in s);

    // 3) Coden schreibt den Rahmen
    await mark('editor', 'run');
    const done = work.filter(w => w.text).map(w => `- ${w.title} (${w.kind})`).join('\n') || '- (nichts – es lag nichts Dringendes an)';
    let frame = '';
    try { frame = await ask('flash', B.editorPrompt(name), `## Lage\n${lage}\n\n## Erledigt\n${done}${apps ? '\n- Stand der Apps nachgesehen' : ''}`, 60_000, 1500); } catch (e) { console.warn('[brief] Redakteur', e.message); }
    await mark('editor', frame ? 'done' : 'error');
    const text = B.assemble({ frame, sections: work, apps, name, today });
    const okCount = work.filter(w => w.text).length;
    await save({ status: 'done', text, done_at: db.nowIso(), title: `${B.NAME} · ${B.longDate(Date.now(), settings.tz)}` });
    await Push.notify(user.uid, { title: 'Guten Morgen ☀️ Dein Morgenbrief ist da', body: okCount ? `Coden hat heute Nacht ${okCount} ${okCount === 1 ? 'Sache' : 'Sachen'} für dich erledigt.` : 'Coden hat deinen Tag zusammengefasst.', url: '/#/morgenbrief', tag: 'brief-' + today }).catch(() => {});
    return true;
  } catch (e) {
    await save({ status: 'error', text: `Der Morgenbrief konnte nicht fertig werden: ${String(e.message || e).slice(0, 300)}`, done_at: db.nowIso() });
    return false;
  } finally {
    for (const m of Object.values(meters)) await m.close().catch(() => {});
    // nur die neuesten Briefe behalten
    byUid(user.uid).then(async (rows) => {
      const old = rows.sort((x, y) => String(y.created_at).localeCompare(String(x.created_at))).slice(B.LIMITS.briefs);
      for (const x of old) await db.deleteDoc(`morning_briefs/${x.id}`).catch(() => {});
    }).catch(() => {});
  }
}

async function start({ user, origin, snapshot, settings }) {
  const today = B.dateKey(Date.now(), settings.tz);
  const row = await newBrief((id) => ({ id, uid: user.uid, date: today, origin, status: 'running', title: `${B.NAME} · ${B.longDate(Date.now(), settings.tz)}`, text: '', seen: false, steps: [{ k: 'plan', label: 'Planer: Lage sichten', state: 'run' }], created_at: db.nowIso(), done_at: null }));
  const p = runBrief({ user, briefId: row.id, snapshot, settings });
  return { row, done: p };
}

// Läuft für diesen Nutzer schon einer? (alte „hängende“ zählen nicht)
async function running(uid) {
  const rows = await byUid(uid);
  return rows.find(x => x.status === 'running' && Date.now() - new Date(x.created_at).getTime() < STALE_MS) || null;
}

// Den heutigen Brief beanspruchen (nur einmal, auch wenn Cron und App gleichzeitig kommen)
async function claimToday(uid, now = Date.now()) {
  const s = await db.getDoc(setPath(uid)).catch(() => null);
  if (!s || !s.user_set) return null;
  const settings = B.cleanSettings(s);
  if (!B.isDue(settings, now, s.last_date)) return null;
  try {
    const took = await db.updateDoc(setPath(uid), { last_date: B.dateKey(now, settings.tz) }, { updateTime: s._updateTime });
    return took ? { row: s, settings } : null;
  } catch (_) { return null; }
}

// Cron: alle fälligen Briefe (wenige pro Aufruf, weil eine Funktion höchstens 300 s läuft)
async function dispatchDue({ limit = 4 } = {}) {
  const rows = await db.runQuery('brief_settings', { where: [['enabled', '==', true]], limit: 0 }).catch(() => []);
  const due = rows.filter(r => r.user_set && B.isDue(r, Date.now(), r.last_date)).slice(0, limit);
  const runs = [];
  for (const r of due) {
    const got = await claimToday(r.uid);
    if (!got) continue;
    const user = { uid: r.uid, email: r.email || '', isOwner: !!r.is_owner };
    const { done } = await start({ user, origin: 'auto', snapshot: parseSnap(r.snapshot), settings: got.settings });
    runs.push(done);
  }
  await Promise.all(runs);
  return runs.length;
}

// ---------- Schnittstelle für die App ----------
function briefRouter(requireAuth) {
  const r = wrapRouter(express.Router());
  r.use(requireAuth);
  const id = (req) => { const n = parseInt(req.params.id, 10); if (!Number.isFinite(n)) throw fail(400, 'Ungültig.'); return n; };
  const mine = async (req) => { const x = await db.getDoc(`morning_briefs/${id(req)}`); if (!x || x.uid !== req.user.uid) throw fail(404, 'Diesen Morgenbrief gibt es nicht (mehr).'); return x; };
  const snapIn = (body) => (body && body.snapshot ? B.cleanSnapshot(body.snapshot) : null);

  r.get('/', async (req, res) => {
    const [{ settings, row }, rows] = await Promise.all([getSettings(req.user.uid), byUid(req.user.uid)]);
    rows.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    const today = B.dateKey(Date.now(), settings.tz);
    res.json({
      settings, lastDate: (row && row.last_date) || '', today,
      due: B.isDue(settings, Date.now(), row && row.last_date),
      left: Math.max(0, B.LIMITS.perDay - (row && row.manual_day === today ? row.manual_count || 0 : 0)),
      briefs: rows.slice(0, B.LIMITS.briefs).map(meta), unseen: rows.filter(x => x.status === 'done' && !x.seen).length,
      cron: !!process.env.CRON_SECRET
    });
  });
  r.get('/:id', async (req, res) => { const x = await mine(req); res.json({ ...meta(x), text: x.text || '' }); });
  r.post('/:id/seen', async (req, res) => { const x = await mine(req); if (!x.seen) await db.updateDoc(`morning_briefs/${x.id}`, { seen: true }); res.json({ ok: true }); });
  r.delete('/:id', async (req, res) => { const x = await mine(req); await db.deleteDoc(`morning_briefs/${x.id}`); res.json({ ok: true }); });

  r.put('/settings', rateLimit('brief-set', 30, 60), async (req, res) => {
    const { settings } = await getSettings(req.user.uid);
    const next = B.cleanSettings(req.body, settings);
    await saveSettings(req.user.uid, { ...next, user_set: true }, req.user);
    res.json({ settings: next });
  });

  // Die App schickt den aktuellen Lern-Studio-Stand (für den Brief in der Nacht)
  r.put('/snapshot', rateLimit('brief-snap', 30, 600), async (req, res) => {
    const s = snapIn(req.body); if (!s) throw fail(400, 'Kein Schnappschuss.');
    await saveSettings(req.user.uid, { snapshot: JSON.stringify(s), snapshot_at: db.nowIso() }, req.user);
    res.json({ ok: true });
  });

  // Jetzt einen anfordern (≈ 2–5 Minuten)
  r.post('/now', rateLimit('brief-now', 6, 3600), async (req, res) => {
    const { row, settings } = await getSettings(req.user.uid);
    const today = B.dateKey(Date.now(), settings.tz);
    const used = row && row.manual_day === today ? row.manual_count || 0 : 0;
    if (used >= B.LIMITS.perDay && !req.user.isOwner) throw fail(429, `Heute gehen höchstens ${B.LIMITS.perDay} Morgenbriefe auf Anfrage. Morgen früh kommt wieder einer von selbst.`);
    if (await running(req.user.uid)) throw fail(409, 'Coden schreibt gerade schon einen Morgenbrief.');
    const c = await Usage.check(req.user); if (!c.ok) return res.status(429).json({ error: c.message, code: 'limit', usage: c.view });
    const snapshot = snapIn(req.body) || (row && row.snapshot ? parseSnap(row.snapshot) : B.cleanSnapshot(null));
    await saveSettings(req.user.uid, { manual_day: today, manual_count: used + 1, snapshot: JSON.stringify(snapshot), snapshot_at: db.nowIso() }, req.user);
    const { row: brief, done } = await start({ user: req.user, origin: 'manual', snapshot, settings });
    bg(done);
    res.status(202).json({ id: Number(brief.id), brief: meta(brief) });
  });

  // App offen: Ist der heutige Brief fällig und noch nicht da? Dann jetzt schreiben (falls der Cron nicht lief)
  r.post('/tick', rateLimit('brief-tick', 20, 600), async (req, res) => {
    const s = snapIn(req.body);
    if (s) await saveSettings(req.user.uid, { snapshot: JSON.stringify(s), snapshot_at: db.nowIso() }, req.user);
    else if (!(await db.getDoc(setPath(req.user.uid)).catch(() => null))) await saveSettings(req.user.uid, {}, req.user);
    const got = await claimToday(req.user.uid);
    if (!got) return res.json({ started: false });
    const snapshot = s || parseSnap(got.row.snapshot);
    const { row: brief, done } = await start({ user: req.user, origin: 'auto', snapshot, settings: got.settings });
    bg(done);
    res.json({ started: true, id: Number(brief.id) });
  });

  r.use((err, req, res, next) => { if (err.status) return res.status(err.status).json({ error: err.message }); console.error('[brief]', err); res.status(500).json({ error: 'Serverfehler.' }); });
  return r;
}

module.exports = { briefRouter, dispatchDue, runBrief, claimToday };
