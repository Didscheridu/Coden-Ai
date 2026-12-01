// Morgenbrief (shared/brief-core.js, server/brief.js) und Apps nachsehen (shared/apps-info-core.js, server/apps-info.js)
const { setup } = require('./helpers');
(async () => {
  process.env.GROQ_API_KEY = 'test'; process.env.OPENROUTER_API_KEY = 'test'; delete process.env.GOOGLE_API_KEY;
  const B = require('../shared/brief-core');
  const A = require('../shared/apps-info-core');
  const realFetch = global.fetch;
  const seen = { planner: 0, workers: [], editor: [], apps: [] };
  let plannerBroken = false;
  const json = (text) => new Response(JSON.stringify({ choices: [{ message: { content: text }, finish_reason: 'stop' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  global.fetch = async (url, o = {}) => {
    const u = String(url); if (u.startsWith('http://127.0.0.1')) return realFetch(url, o);
    const body = JSON.parse(o.body || '{}'); const sys = body.messages?.[0]?.content || ''; const usr = body.messages?.[1]?.content || '';
    if (/Du bist der Planer/.test(sys)) { seen.planner++; await new Promise(r => setTimeout(r, 400)); return json(plannerBroken ? 'kein json' : '{"jobs":[{"kind":"hausaufgabe","title":"Deutsch: Sachtext M4","task":"Fasse den Sachtext M4 zusammen."},{"kind":"arbeit","title":"Mathe: Parabeln","task":"Lernzettel Parabeln."}]}'); }
    if (/Nacht-Team und arbeitest/.test(sys)) { seen.workers.push(usr); return json(/hausaufgabe/.test(sys) ? 'Hier ist deine Zusammenfassung.\n<handwriting title="M4" paper="liniert">\n# M4\nDiessira erzählt …\n</handwriting>' : 'Lernzettel …\n<quiz title="Parabeln">\n? Was ist ein Scheitel?\n+ Tiefster Punkt\n- Nullstelle\n</quiz>'); }
    if (/Du schreibst den Morgenbrief/.test(sys)) { seen.editor.push(usr); return json('# Guten Morgen, Anna\n\nEin ruhiger Start.\n\n## Heute Nacht erledigt\n- Deutsch\n\n## Dein Tag\n- Abgabe Deutsch\n\n{{ARBEITEN}}\n\n## Zum Schluss\nEins nach dem anderen.'); }
    if (/Du schaust für Coden in den Apps/.test(sys)) { seen.apps.push(usr); return json('Wetter-App: zuletzt geändert, index.html enthält den Titel „Wetter“.'); }
    return json('?');
  };
  const { call, chk, finish, token, db } = await setup();
  const Push = require('../server/push'); const pushes = []; Push._setSender(async (sub, b) => { pushes.push(JSON.parse(b)); });
  const anna = await token({ sub: 'uid-anna', email: 'anna@x.de', email_verified: true });
  const ben = await token({ sub: 'uid-ben', email: 'ben@x.de', email_verified: true });
  const G = (p, t) => call(p, null, t); const P = (p, b, t) => call(p, b || {}, t, 'POST'); const U = (p, b, t) => call(p, b, t, 'PUT'); const D = (p, t) => call(p, null, t, 'DELETE');
  const waitFor = async (fn, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await new Promise(r => setTimeout(r, 60)); } return null; };

  // ---------- Logik ----------
  const at = (iso) => new Date(iso).getTime();
  chk('dateKey: Berliner Datum (23:30 UTC = nächster Tag)', B.dateKey(at('2026-11-28T23:30:00Z'), 'Europe/Berlin'), '2026-11-29');
  chk('isDue: Standard ist aus; vor 05:00 nein, ab 05:00 wenn eingeschaltet ja', [B.isDue({ time: '07:00' }, at('2026-11-29T04:00:00Z'), ''), B.isDue({ enabled: true, time: '07:00' }, at('2026-11-29T03:59:00Z'), ''), B.isDue({ enabled: true, time: '07:00' }, at('2026-11-29T04:00:00Z'), '')], [false, false, true]);
  chk('isDue: heute schon geschrieben / ausgeschaltet → nein', [B.isDue({ enabled: true }, at('2026-11-29T07:00:00Z'), '2026-11-29'), B.isDue({ enabled: false }, at('2026-11-29T07:00:00Z'), '')], [false, false]);
  chk('isDue: Sommerzeit (UTC+2) richtig', [B.isDue({ enabled: true, time: '07:00' }, at('2026-07-01T02:59:00Z'), ''), B.isDue({ enabled: true, time: '07:00' }, at('2026-07-01T03:00:00Z'), '')], [false, true]);
  chk('cleanSettings: Unsinn → Standard (aus), zu spät abgelehnt', [B.cleanSettings({ time: '25:00', tz: 'Mars/Base' }), B.cleanSettings({ time: '15:00' }).time], [{ enabled: false, time: '07:00', tz: 'Europe/Berlin' }, '07:00']);
  const st = {
    subjects: [{ id: 'd', name: 'Deutsch', topics: [{ title: 'Sachtexte', done: false }, { title: 'Lyrik', done: true }] }, { id: 'm', name: 'Mathe', topics: [] }],
    exams: [{ subjectId: 'm', date: '2026-12-04', title: 'Parabeln', topics: ['Scheitelform'] }],
    assignments: [{ subjectId: 'd', title: 'Sachtext M4 zusammenfassen', due: '2026-11-27', status: 'offen' }, { subjectId: 'm', title: 'Erledigt', due: '2026-11-20', status: 'abgegeben' }],
    plan: [{ date: '2026-11-29', start: '16:00', min: 30, subjectId: 'm', title: 'Scheitelform üben', done: false }],
    timetable: { mo: [{ start: '08:00', end: '09:30', name: 'Mathe' }] }
  };
  const snap = B.snapshotFromStudy(st, { name: 'Anna', handwriting: true, chats: ['Lernzettel Photosynthese'] });
  chk('Schnappschuss: Abgegebenes fehlt, erledigte Themen fehlen', [snap.assignments.length, snap.subjects[0].open, snap.exams[0].subject, snap.plan[0].subject], [1, ['Sachtexte'], 'Mathe', 'Mathe']);
  const lage = B.snapshotText(snap, '2026-11-29');
  chk('Lage: überfällig, Arbeit mit Tagen, Lerneinheit heute, Montag-Stundenplan morgen', [/ÜBERFÄLLIG.*Sachtext M4/.test(lage), /in 5 Tagen\) Mathe – Parabeln/.test(lage), /Lerneinheiten heute: 16:00 30 min Mathe/.test(lage), /Stundenplan morgen \(Montag\): 08:00–09:30 Mathe/.test(lage)], [true, true, true, true]);
  const fb = B.fallbackPlan(snap, '2026-11-29');
  chk('Rückfall-Plan: überfälliger Auftrag wird NICHT erledigt (nur Arbeit & Lerneinheit)', fb.map(j => j.kind), ['arbeit', 'lernen']);
  const snapRule = B.cleanSnapshot({
    subjects: [{ name: 'Deutsch', open: [] }],
    assignments: [
      { subject: 'Deutsch', title: 'Überfällig', due: '2026-11-28', status: 'offen' },
      { subject: 'Mathe', title: 'Heute', due: '2026-11-29', status: 'offen' },
      { subject: 'Bio', title: 'In Arbeit morgen', due: '2026-11-30', status: 'arbeit' },
      { subject: 'Chemie', title: 'Fertig morgen', due: '2026-11-30', status: 'fertig' },
      { subject: 'Physik', title: 'Übermorgen', due: '2026-12-01', status: 'offen' },
      { subject: 'Englisch', title: 'Morgen offen 1', due: '2026-11-30', status: 'offen' },
      { subject: 'Kunst', title: 'Morgen offen 2', due: '2026-11-30', status: 'offen' }
    ]
  });
  const fbRule = B.fallbackPlan(snapRule, '2026-11-29');
  chk('Auftragsregel: nur status=offen UND fällig morgen (höchstens 1 Auftrag)', [B.eligibleAssignments(snapRule, '2026-11-29').map(a => a.title), fbRule.map(j => [j.kind, j.title])], [['Morgen offen 1', 'Morgen offen 2'], [['hausaufgabe', 'Englisch: Morgen offen 1']]]);
  chk('enforcePlanRules: blockt Hausaufgabe wenn nichts passt & kappt bei 1', [
    B.enforcePlanRules([{ kind: 'hausaufgabe', title: 'X', task: 'Y' }, { kind: 'arbeit', title: 'A', task: 'B' }], snap, '2026-11-29').map(j => j.kind),
    B.enforcePlanRules([{ kind: 'hausaufgabe', title: '1', task: 'a' }, { kind: 'hausaufgabe', title: '2', task: 'b' }], snapRule, '2026-11-29').map(j => j.title)
  ], [['arbeit'], ['1']]);
  chk('parsePlan: kaputt → null, unbekannte Art → lernen, max. 4', [B.parsePlan('nix'), B.parsePlan('{"jobs":[{"kind":"x","title":"A","task":"B"}]}')[0].kind, B.parsePlan(JSON.stringify({ jobs: Array(9).fill({ kind: 'lernen', title: 'a', task: 'b' }) })).length], [null, 'lernen', 4]);
  const doc = B.assemble({ frame: '# Hallo\n\n{{ARBEITEN}}\n\n## Zum Schluss\nx', sections: [{ kind: 'hausaufgabe', title: 'Deutsch', text: 'Lösung' }, { kind: 'lernen', title: 'Leer', text: '' }], apps: 'Apps ok', today: '2026-11-29' });
  chk('assemble: Arbeiten an der Stelle, leere weg, Apps-Abschnitt', [/## ✍️ Deutsch\n\nLösung/.test(doc), doc.includes('Leer'), doc.includes('## 🧩 Deine Apps'), doc.indexOf('Deine Apps') < doc.indexOf('Zum Schluss')], [true, false, true, true]);
  chk('assemble: ohne Platzhalter vor „Zum Schluss“', B.assemble({ frame: '# Hi\n\n## Zum Schluss\nx', sections: [{ kind: 'arbeit', title: 'T', text: 'A' }] }).replace(/\s+/g, ' ').includes('## 🎯 T A --- ## Zum Schluss'), true);

  const SP = B.splitSections('# Guten Morgen\n\nHallo.\n\n## Heute Nacht erledigt\n- a\n\n## Dein Tag\n- b\n\n---\n\n## ✍️ Deutsch: M4\n\nText.\n<handwriting title="x">\n## bleibt drin\n</handwriting>\n\n## 🎯 Mathe\n\nLernzettel\n<quiz title="q">\n? a\n+ b\n</quiz>\n\n## 💬 Aus Coden\nok\n\n## Zum Schluss\nRuhe.');
  chk('splitSections: Kopf, Arten, offen nur Überblick, Tags, ## im Block bleibt, Schlusswort', [SP.head, SP.sections.map(x => x.kind), SP.sections.map(x => x.open), SP.sections[2].tags, /## bleibt drin/.test(SP.sections[2].body), SP.sections[2].title, SP.sections[3].tags, SP.closing], ['# Guten Morgen\n\nHallo.', ['nacht', 'tag', 'hausaufgabe', 'arbeit', 'apps'], [true, true, false, false, false], ['Handschrift'], true, 'Deutsch: M4', ['Quiz'], 'Ruhe.']);
  chk('Apps nachsehen: Frage lesen, zu kurz → null, halbe Tags verstecken', [A.requested('ok <apps_info>Was steht in meiner Wetter-App?</apps_info>'), A.requested('<apps_info>ab</apps_info>'), A.strip('Moment <apps_info>Was'), A.strip('Text <apps_in')], [{ question: 'Was steht in meiner Wetter-App?' }, null, 'Moment ', 'Text ']);
  chk('Apps nachsehen: Prompt nennt das Werkzeug', /<apps_info>/.test(A.prompt()), true);

  // ---------- Apps nachsehen über die API ----------
  await db.setDoc('apps/501', { id: 501, name: 'Wetter-App', kind: 'web', owner: 'uid-anna', memberUids: ['uid-anna'], version: 3, updated_at: new Date().toISOString(), files: { 'index.html': '<title>Wetter</title>', 'app.js': 'fetch(api)' } });
  chk('Apps nachsehen: ohne Login 401', (await P('/appinfo/ask', { question: 'Hallo du' })).s, 401);
  const a1 = await P('/appinfo/ask', { question: 'Was steht in meiner Wetter-App?' }, anna);
  chk('Apps nachsehen: Antwort + Helfer sieht App-Liste und Code der genannten App (nur ein Modellaufruf)', [a1.s, a1.j.answer.startsWith('Wetter-App'), /Wetter-App \(web, Version 3/.test(seen.apps[0]), /### index\.html\n<title>Wetter<\/title>/.test(seen.apps[0]), seen.apps.length], [200, true, true, true, 1]);
  const bq = await P('/appinfo/ask', { question: 'Was steht in meiner Wetter-App?' }, ben);
  chk('Apps nachsehen: Ben sieht Annas Apps nie', [bq.s, /keine Apps/.test(seen.apps[1] || ''), /Version 3|<title>/.test(seen.apps[1] || '')], [200, true, false]);
  chk('Apps nachsehen: zu kurze Frage → 400', (await P('/appinfo/ask', { question: 'a' }, anna)).s, 400);

  // ---------- Morgenbrief über die API ----------
  const apiToday = B.dateKey(Date.now(), 'Europe/Berlin');
  const apiSnap = { ...snap, assignments: [{ subject: 'Deutsch', title: 'Sachtext M4 zusammenfassen', desc: '', due: B.addDays(apiToday, 1), status: 'offen' }] };
  chk('Brief: ohne Login 401', (await G('/brief')).s, 401);
  const g0 = (await G('/brief', anna)).j;
  chk('Brief: anfangs leer, Standard aus (07:00)', [g0.briefs, g0.settings, g0.left, g0.due], [[], { enabled: false, time: '07:00', tz: 'Europe/Berlin' }, 4, false]);
  const Brief = require('../server/brief');
  // Ohne Einschalten startet weder Tick noch Cron (auch bei altem Datensatz ohne user_set)
  await db.setDoc('brief_settings/uid-ben', { uid: 'uid-ben', enabled: true, time: '04:00', tz: 'Europe/Berlin', last_date: '' });
  const benLegacy = (await G('/brief', ben)).j;
  const tOffAnna = await P('/brief/tick', { snapshot: apiSnap }, anna);
  const tLegacyBen = await P('/brief/tick', { snapshot: apiSnap }, ben);
  const cronOff = await Brief.dispatchDue();
  chk('Opt-in-Pflicht: Ohne Einschalten kein automatischer Brief (Tick & Cron)', [benLegacy.settings.enabled, tOffAnna.j.started, tLegacyBen.j.started, cronOff], [false, false, false, 0]);
  chk('Brief: Einstellungen speichern', (await U('/brief/settings', { enabled: true, time: '06:30', tz: 'Europe/Berlin' }, anna)).j.settings.time, '06:30');
  chk('Brief: Schnappschuss ohne Inhalt → 400, mit → ok', [(await U('/brief/snapshot', {}, anna)).s, (await U('/brief/snapshot', { snapshot: apiSnap }, anna)).j.ok], [400, true]);
  const now1 = await P('/brief/now', { snapshot: apiSnap }, anna);
  chk('Jetzt anfordern: 202 und läuft', [now1.s, now1.j.brief.status], [202, 'running']);
  chk('Jetzt anfordern: zweiter parallel → 409', (await P('/brief/now', { snapshot: apiSnap }, anna)).s, 409);
  const done1 = await waitFor(async () => { const x = (await G('/brief/' + now1.j.id, anna)).j; return x.status !== 'running' ? x : null; });
  chk('Brief fertig: Rahmen + Handschrift-Hausaufgabe + Quiz + Apps-Abschnitt', [done1?.status, /^# Guten Morgen, Anna/.test(done1?.text || ''), /<handwriting title="M4"/.test(done1?.text || ''), /<quiz title="Parabeln">/.test(done1?.text || ''), /## 🧩 Deine Apps/.test(done1?.text || '')], ['done', true, true, true, true]);
  chk('Brief: Schritte alle erledigt (Planer, 2 Agenten, Apps, Redakteur)', (done1?.steps || []).map(s => s.state), ['done', 'done', 'done', 'done', 'done']);
  chk('Brief: Agenten bekamen die Lage, der Redakteur die Liste', [/fällig morgen/.test(seen.workers[0]), /Deutsch: Sachtext M4 \(hausaufgabe\)/.test(seen.editor[0])], [true, true]);
  chk('Brief: Push „Dein Morgenbrief ist da“', pushes.length === 0 || /Morgenbrief ist da/.test(pushes[pushes.length - 1].title), true);
  const list1 = (await G('/brief', anna)).j;
  chk('Brief: ungelesen, 3 Anfragen übrig, gelesen markieren', [list1.unseen, list1.left, (await P(`/brief/${now1.j.id}/seen`, {}, anna)).j.ok, (await G('/brief', anna)).j.unseen], [1, 3, true, 0]);
  chk('Brief: Ben sieht ihn nicht', [(await G('/brief/' + now1.j.id, ben)).s, (await G('/brief', ben)).j.briefs.length, (await D('/brief/' + now1.j.id, ben)).s], [404, 0, 404]);

  // Planer schlägt Hausaufgabe vor, obwohl keine offen + morgen fällig → serverseitig herausgefiltert
  seen.workers = [];
  const nowNoHw = await P('/brief/now', { snapshot: snap }, anna);
  const doneNoHw = await waitFor(async () => { const x = (await G('/brief/' + nowNoHw.j.id, anna)).j; return x.status !== 'running' ? x : null; });
  chk('API: unzulässige Hausaufgabe des Planers wird gefiltert', [doneNoHw?.status, /<handwriting/.test(doneNoHw?.text || ''), /<quiz/.test(doneNoHw?.text || '')], ['done', false, true]);

  // Planer fällt aus → Rückfall-Plan aus dem Schnappschuss
  plannerBroken = true; seen.workers = [];
  const now2 = await P('/brief/now', { snapshot: apiSnap }, anna);
  const done2 = await waitFor(async () => { const x = (await G('/brief/' + now2.j.id, anna)).j; return x.status !== 'running' ? x : null; });
  chk('Planer kaputt: Rückfall-Plan aus dem Schnappschuss', [done2?.status, seen.workers.length], ['done', B.fallbackPlan(apiSnap, apiToday).length]);
  plannerBroken = false;

  // Tick: nur einmal pro Tag, nur wenn eingeschaltet & fällig
  await U('/brief/settings', { enabled: true, time: '04:00', tz: 'Europe/Berlin' }, anna); // 04:00 − 2 h → immer fällig (außer 00–02 Uhr)
  const due = B.isDue({ enabled: true, time: '04:00' }, Date.now(), '');
  const t1 = await P('/brief/tick', { snapshot: snap }, anna);
  const t2 = await P('/brief/tick', { snapshot: snap }, anna);
  chk('Tick: einmal starten, zweites Mal nicht', [t1.j.started, t2.j.started], [due, false]);
  if (t1.j.started) await waitFor(async () => (await G('/brief/' + t1.j.id, anna)).j.status !== 'running');

  // Cron: Ben hat eingeschaltet, ist fällig → Brief entsteht ohne App
  await U('/brief/settings', { enabled: true, time: '04:00' }, ben);
  const ran = await Brief.dispatchDue();
  const benBriefs = (await G('/brief', ben)).j.briefs;
  chk('Cron: fällige Nutzer bekommen ihren Brief (einmal)', [ran >= (due ? 1 : 0), benBriefs.length === (due ? 1 : 0), await Brief.dispatchDue()], [true, true, 0]);

  chk('Brief löschen', [(await D('/brief/' + now2.j.id, anna)).j.ok, (await G('/brief/' + now2.j.id, anna)).s], [true, 404]);
  // Limit auf Anfrage
  await db.updateDoc('brief_settings/uid-anna', { manual_count: 4 });
  chk('Anfrage-Limit pro Tag', (await P('/brief/now', { snapshot: snap }, anna)).s, 429);

  global.fetch = realFetch;
  await finish();
})();
