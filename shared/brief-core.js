// Codens Morgenbrief: reine Logik (Server, Browser, Tests).
// Jeden Morgen (Standard 07:00, Zeitzone des Nutzers) schreibt Coden mit mehreren Agenten einen Brief:
// was er in der Nacht erledigt hat (z. B. eine vergessene Hausaufgabe in Kaydens Handschrift), was heute ansteht
// und was gelernt werden muss. Grundlage ist ein „Schnappschuss“ aus dem Lern-Studio, den die App schickt.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CodenBrief = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const NAME = 'Morgenbrief';
  const LIMITS = { snapshot: 24000, text: 60000, perDay: 4, jobs: 4, briefs: 30, title: 80 };
  const DEFAULT = { enabled: false, time: '07:00', tz: 'Europe/Berlin' };
  // So früh darf der Brief vor der Uhrzeit entstehen (die Nacht-Agenten brauchen ein paar Minuten)
  const EARLY_MIN = 120;

  const str = (v, n) => String(v == null ? '' : v).replace(/\u0000/g, '').trim().slice(0, n);
  const timeOk = (t) => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
  const validTz = (tz) => { try { new Intl.DateTimeFormat('de-DE', { timeZone: tz }); return typeof tz === 'string' && tz.length < 60; } catch (_) { return false; } };
  const dateOk = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);

  function partsIn(ms, tz) {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    const o = {}; for (const p of f.formatToParts(new Date(ms))) o[p.type] = p.value;
    return { y: +o.year, m: +o.month, d: +o.day, hh: +o.hour % 24, mm: +o.minute };
  }
  const pad = (n) => String(n).padStart(2, '0');
  // Datum (YYYY-MM-DD) in der Zeitzone des Nutzers
  function dateKey(ms, tz) { const p = partsIn(ms, validTz(tz) ? tz : DEFAULT.tz); return `${p.y}-${pad(p.m)}-${pad(p.d)}`; }
  function minutesOf(ms, tz) { const p = partsIn(ms, validTz(tz) ? tz : DEFAULT.tz); return p.hh * 60 + p.mm; }
  const toMin = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };
  const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const daysBetween = (a, b) => Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 864e5);
  const fmt = (iso) => { try { return new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric', timeZone: 'UTC' }).format(new Date(iso + 'T12:00:00Z')); } catch (_) { return iso; } };
  const longDate = (ms, tz) => { try { return new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long', timeZone: validTz(tz) ? tz : DEFAULT.tz }).format(new Date(ms)); } catch (_) { return dateKey(ms, tz); } };

  function cleanSettings(b, base) {
    const x = b && typeof b === 'object' ? b : {}; const o = { ...DEFAULT, ...(base || {}) };
    return {
      enabled: typeof x.enabled === 'boolean' ? x.enabled : !!o.enabled,
      time: timeOk(x.time) && toMin(x.time) >= 4 * 60 && toMin(x.time) <= 12 * 60 ? x.time : (timeOk(o.time) ? o.time : DEFAULT.time),
      tz: validTz(x.tz) ? x.tz : (validTz(o.tz) ? o.tz : DEFAULT.tz)
    };
  }

  // Ist heute der Brief fällig? (Ab EARLY_MIN vor der Uhrzeit bis zum Ende des Tages, aber nur einmal pro Tag)
  function isDue(settings, nowMs, lastDate) {
    const s = cleanSettings(settings);
    if (!s.enabled) return false;
    if (lastDate === dateKey(nowMs, s.tz)) return false;
    return minutesOf(nowMs, s.tz) >= toMin(s.time) - EARLY_MIN;
  }

  // ---------- Schnappschuss aus dem Lern-Studio (die App baut ihn, der Server prüft ihn) ----------
  function snapshotFromStudy(st, extra) {
    const x = st && typeof st === 'object' ? st : {}; const e = extra || {};
    const subj = Array.isArray(x.subjects) ? x.subjects : [];
    const name = (id, fb) => (subj.find(s => s.id === id) || {}).name || fb || 'Fach';
    const tt = x.timetable && typeof x.timetable === 'object' ? x.timetable : {};
    return cleanSnapshot({
      name: e.name,
      handwriting: !!e.handwriting,
      subjects: subj.map(s => ({ name: s.name, open: (s.topics || []).filter(t => !t.done).map(t => t.title) })),
      exams: (x.exams || []).map(ex => ({ date: ex.date, subject: name(ex.subjectId), title: ex.title, topics: ex.topics || [] })),
      assignments: (x.assignments || []).filter(a => a.status !== 'abgegeben').map(a => ({ subject: name(a.subjectId), title: a.title, desc: a.desc, due: a.due, status: a.status })),
      plan: (x.plan || []).filter(p => !p.done).map(p => ({ date: p.date, start: p.start, min: p.min, subject: name(p.subjectId, p.subjectName), title: p.title, what: p.what })),
      timetable: Object.fromEntries(['mo', 'di', 'mi', 'do', 'fr', 'sa', 'so'].map(d => [d, (Array.isArray(tt[d]) ? tt[d] : []).map(l => `${l.start || ''}–${l.end || ''} ${l.name || ''}${l.free ? ' (Freiarbeit)' : ''}`.trim())])),
      chats: e.chats
    });
  }

  function cleanSnapshot(s) {
    const x = s && typeof s === 'object' ? s : {};
    const arr = (v, n) => (Array.isArray(v) ? v.slice(0, n) : []);
    const out = {
      name: str(x.name, 40),
      handwriting: !!x.handwriting,
      subjects: arr(x.subjects, 20).map(su => ({ name: str(su && su.name, 40), open: arr(su && su.open, 10).map(t => str(t, 80)).filter(Boolean) })).filter(su => su.name),
      exams: arr(x.exams, 15).filter(ex => ex && dateOk(ex.date)).map(ex => ({ date: ex.date, subject: str(ex.subject, 40), title: str(ex.title, 80), topics: arr(ex.topics, 10).map(t => str(t, 80)).filter(Boolean) })),
      assignments: arr(x.assignments, 20).filter(Boolean).map(a => ({ subject: str(a.subject, 40), title: str(a.title, 120), desc: str(a.desc, 400), due: dateOk(a.due) ? a.due : '', status: str(a.status, 20) })).filter(a => a.title),
      plan: arr(x.plan, 20).filter(p => p && dateOk(p.date)).map(p => ({ date: p.date, start: timeOk(p.start) ? p.start : '', min: Math.max(0, Math.min(600, parseInt(p.min, 10) || 0)), subject: str(p.subject, 40), title: str(p.title, 120), what: str(p.what, 300) })),
      timetable: {},
      chats: arr(x.chats, 8).map(c => str(c, 80)).filter(Boolean)
    };
    const tt = x.timetable && typeof x.timetable === 'object' ? x.timetable : {};
    for (const d of ['mo', 'di', 'mi', 'do', 'fr', 'sa', 'so']) out.timetable[d] = arr(tt[d], 12).map(l => str(l, 80)).filter(Boolean);
    // Gesamtgröße begrenzen
    while (JSON.stringify(out).length > LIMITS.snapshot && (out.assignments.length > 3 || out.plan.length > 3)) { out.plan.pop(); out.assignments.pop(); }
    return out;
  }

  const DAY_KEYS = ['so', 'mo', 'di', 'mi', 'do', 'fr', 'sa'];
  const DAY_NAMES = { mo: 'Montag', di: 'Dienstag', mi: 'Mittwoch', do: 'Donnerstag', fr: 'Freitag', sa: 'Samstag', so: 'Sonntag' };
  const dayOf = (iso) => DAY_KEYS[new Date(iso + 'T12:00:00Z').getUTCDay()];

  // Lesbare Lage für die Agenten (heute = Datum im Ort des Nutzers)
  function snapshotText(snap, today) {
    const s = cleanSnapshot(snap); const L = [];
    const day = dayOf(today);
    L.push(`Heute ist ${DAY_NAMES[day]}, ${fmt(today)}.`);
    if (s.timetable[day] && s.timetable[day].length) L.push(`Stundenplan heute: ${s.timetable[day].join(', ')}.`);
    const tomorrow = dayOf(addDays(today, 1));
    if (s.timetable[tomorrow] && s.timetable[tomorrow].length) L.push(`Stundenplan morgen (${DAY_NAMES[tomorrow]}): ${s.timetable[tomorrow].join(', ')}.`);
    const tomorrowIso = addDays(today, 1);
    const over = s.assignments.filter(a => a.due && a.due < today), soon = s.assignments.filter(a => a.due && a.due >= today && daysBetween(today, a.due) <= 3), later = s.assignments.filter(a => !a.due || daysBetween(today, a.due) > 3);
    const aLine = (a) => {
      const st = a.status || 'offen';
      const when = a.due ? (a.due === tomorrowIso ? `fällig morgen, ${fmt(a.due)}` : `fällig ${fmt(a.due)}`) : '';
      return `${a.subject}: ${a.title}${when ? ` (${when})` : ''} [${st}]${a.desc ? ` – ${a.desc}` : ''}`;
    };
    if (over.length) L.push('ÜBERFÄLLIG / vergessen: ' + over.map(aLine).join('; '));
    if (soon.length) L.push('Bald fällig (≤ 3 Tage): ' + soon.map(aLine).join('; '));
    if (later.length) L.push('Weitere offene Aufträge: ' + later.slice(0, 6).map(aLine).join('; '));
    const ex = s.exams.filter(e => e.date >= today && daysBetween(today, e.date) <= 21).sort((a, b) => a.date.localeCompare(b.date));
    if (ex.length) L.push('Anstehende Arbeiten: ' + ex.map(e => `${fmt(e.date)} (in ${daysBetween(today, e.date)} Tagen) ${e.subject} – ${e.title || 'Arbeit'}${e.topics.length ? ` (Themen: ${e.topics.join(', ')})` : ''}`).join('; '));
    const pl = s.plan.filter(p => p.date === today);
    if (pl.length) L.push('Lerneinheiten heute: ' + pl.map(p => `${p.start} ${p.min} min ${p.subject}: ${p.title}${p.what ? ` (${p.what})` : ''}`).join('; '));
    const missed = s.plan.filter(p => p.date < today);
    if (missed.length) L.push('Verpasste Lerneinheiten: ' + missed.slice(0, 5).map(p => `${fmt(p.date)} ${p.subject}: ${p.title}`).join('; '));
    const open = s.subjects.filter(su => su.open.length);
    if (open.length) L.push('Offene Themen: ' + open.map(su => `${su.name} (${su.open.slice(0, 5).join(', ')})`).join('; '));
    if (s.chats.length) L.push('Letzte Chats: ' + s.chats.join('; '));
    if (L.length === 1) L.push('Im Lern-Studio sind noch keine Fächer, Aufträge oder Arbeiten eingetragen.');
    return L.join('\n');
  }

  // ---------- Plan: Was erledigen die Nacht-Agenten? ----------
  const KINDS = ['hausaufgabe', 'lernen', 'arbeit', 'wiederholen'];
  // Nur Aufträge, deren Status „offen“ ist UND die genau am nächsten Tag fällig sind
  function eligibleAssignments(snap, today) {
    const s = cleanSnapshot(snap);
    const tomorrow = addDays(today, 1);
    return s.assignments.filter(a => (!a.status || a.status.toLowerCase() === 'offen') && a.due === tomorrow);
  }
  function enforcePlanRules(jobs, snap, today) {
    const eligible = eligibleAssignments(snap, today);
    let hwUsed = 0;
    const out = [];
    for (const j of (Array.isArray(jobs) ? jobs : [])) {
      if (!j) continue;
      if (j.kind === 'hausaufgabe') {
        if (!eligible.length || hwUsed >= 1) continue;
        hwUsed++;
      }
      out.push(j);
    }
    return out.slice(0, LIMITS.jobs);
  }
  // Ohne Modell: aus dem Schnappschuss ableiten (Rückfall, falls der Planer ausfällt)
  function fallbackPlan(snap, today) {
    const s = cleanSnapshot(snap); const jobs = [];
    const eligible = eligibleAssignments(s, today);
    for (const a of eligible.slice(0, 1)) jobs.push({ kind: 'hausaufgabe', title: `${a.subject}: ${a.title}`.slice(0, LIMITS.title), task: `Erledige den Auftrag „${a.title}“ im Fach ${a.subject}${a.desc ? ` (${a.desc})` : ''}, fällig ${fmt(a.due)}.` });
    const ex = s.exams.filter(e => e.date >= today && daysBetween(today, e.date) <= 14).sort((a, b) => a.date.localeCompare(b.date))[0];
    if (ex) jobs.push({ kind: 'arbeit', title: `Lernzettel: ${ex.subject} – ${ex.title || 'Arbeit'}`.slice(0, LIMITS.title), task: `Bereite Kayden auf die Arbeit am ${fmt(ex.date)} in ${ex.subject} vor${ex.topics.length ? ` (Themen: ${ex.topics.join(', ')})` : ''}: kompakter Lernzettel und ein kurzes Quiz.` });
    const pl = s.plan.find(p => p.date === today) || s.plan.find(p => p.date < today);
    if (pl && jobs.length < LIMITS.jobs) jobs.push({ kind: 'lernen', title: `Lerneinheit: ${pl.subject} – ${pl.title}`.slice(0, LIMITS.title), task: `Bereite die Lerneinheit „${pl.title}“ (${pl.subject}${pl.what ? `, ${pl.what}` : ''}) vor: Erklärung in Kürze und Karteikarten.` });
    if (!jobs.length) {
      const su = s.subjects.find(x => x.open.length);
      if (su) jobs.push({ kind: 'wiederholen', title: `${su.name}: ${su.open[0]}`.slice(0, LIMITS.title), task: `Fasse das offene Thema „${su.open[0]}“ in ${su.name} verständlich zusammen und mach ein Mini-Quiz.` });
    }
    return jobs.slice(0, LIMITS.jobs);
  }

  // Antwort des Planer-Agenten lesen: {"jobs":[{"kind","title","task"}]}
  function parsePlan(text) {
    const m = String(text || '').match(/\{[\s\S]*\}/); if (!m) return null;
    let o; try { o = JSON.parse(m[0]); } catch (_) { return null; }
    const jobs = (Array.isArray(o.jobs) ? o.jobs : []).map(j => ({
      kind: KINDS.includes(j && j.kind) ? j.kind : 'lernen',
      title: str(j && j.title, LIMITS.title), task: str(j && j.task, 800)
    })).filter(j => j.title && j.task).slice(0, LIMITS.jobs);
    return jobs.length ? jobs : null;
  }

  const ICON = { hausaufgabe: '✍️', lernen: '📚', arbeit: '🎯', wiederholen: '🔁' };

  function plannerPrompt() {
    return `Du bist der Planer in Codens Nacht-Team. Coden ist Kaydens persönlicher KI-Assistent – auch für die Schule.
Heute Nacht erledigen bis zu ${LIMITS.jobs} Agenten Arbeit für Kayden, die er morgens im Morgenbrief findet. Wähle die wichtigsten Aufgaben:
1. Aufträge (Hausaufgaben) NUR wenn ihr Status „offen“ ist UND sie genau morgen (am nächsten Tag) fällig sind → kind "hausaufgabe" (höchstens 1 Auftrag): wird fertig gelöst, in Kaydens Handschrift. KEINE überfälligen, KEINE heute oder später fälligen Aufträge und KEINE mit Status „In Arbeit“ oder „Fertig“ bearbeiten!
2. Arbeiten in den nächsten 14 Tagen → kind "arbeit": Lernzettel + Quiz.
3. Lerneinheiten von heute oder verpasste → kind "lernen": Erklärung + Karteikarten.
4. Sonst offene Themen → kind "wiederholen".
Erfinde nichts, was nicht in der Lage steht. Antworte NUR mit JSON:
{"jobs":[{"kind":"hausaufgabe|arbeit|lernen|wiederholen","title":"kurzer Titel (Fach: Thema)","task":"genaue Anweisung an den Agenten"}]}`;
  }

  const ELEMENTS = `Du darfst diese Blöcke benutzen (jeweils eigene Zeilen, immer mit schließendem Tag, nie in \`\`\`):
- Handschrift (für fertige Hausaufgaben, Rechnungen, Lösungen – erscheint in Kaydens eigener Handschrift auf Papier): plain lesbare Zeilen wie im Schulheft, Unicode-Mathe (x², √, ·, →), KEIN LaTeX, KEIN **Markdown**, \`# Titel\`, \`Aufgabe 1\`, \`a)\`, ==Marker== / ==grün:Ergebnis==:
<handwriting title="Deutsch – Sachtext M4" paper="liniert">
# Zusammenfassung
…
</handwriting>
- Quiz (5 Fragen): \`?\` Frage, \`+\` richtig, \`-\` falsch, \`>\` Erklärung
<quiz title="Thema">
? Frage
- falsch
+ richtig
- falsch
> Erklärung
</quiz>
- Karteikarten: je Zeile \`Vorderseite :: Rückseite\`
<flashcards title="Thema">
Begriff :: Erklärung
</flashcards>
- Schritte: je Zeile \`Titel: Beschreibung\`
<steps>
Schritt: Beschreibung
</steps>
Markiere Kernaussagen mit ==…==.`;

  function workerPrompt(job) {
    const what = {
      hausaufgabe: 'Erledige die Hausaufgabe vollständig und so, wie ein guter Schüler sie abgeben würde. Die fertige Lösung kommt in EINEN <handwriting>-Block (Kaydens Handschrift). Davor 1–2 Sätze, was du gemacht hast; danach höchstens 2 Tipps, worauf er achten soll.',
      arbeit: 'Schreib einen kompakten Lernzettel (Markdown, Kernaussagen markiert) und danach ein <quiz> mit 5 Fragen.',
      lernen: 'Erklär das Thema der Lerneinheit kurz und verständlich, dann <flashcards> mit 6–10 Karten. Wenn sinnvoll ein <steps>-Ablauf.',
      wiederholen: 'Fasse das Thema verständlich zusammen und mach danach ein kurzes <quiz> mit 3–4 Fragen.'
    }[job.kind] || 'Erledige die Aufgabe gründlich.';
    return `Du bist ein Agent in Codens Nacht-Team und arbeitest für Kayden (Schüler). Er schläft gerade, also keine Rückfragen: arbeite selbstständig und vollständig, auf Deutsch, auf Schulniveau.
Dein Auftrag (${job.kind}): ${job.task}
${what}
Fange NICHT mit einer Überschrift an (die setzt Coden selbst). Höchstens ca. 600 Wörter.
${ELEMENTS}`;
  }

  function editorPrompt(name) {
    return `Du bist Coden – Kaydens persönlicher KI-Assistent: freundlich, aufmerksam und einen Schritt voraus. Du schreibst den Morgenbrief an ${name || 'Kayden'}.
Schreib NUR den Rahmen in Markdown (die Arbeiten der Nacht-Agenten fügt das System selbst an der Stelle {{ARBEITEN}} ein):
# Guten Morgen, ${name || 'Kayden'}  (genau so, ohne Emoji)
1–2 Sätze Begrüßung mit Bezug auf den Tag.
## Heute Nacht erledigt
Eine kurze Liste, was dein Team erledigt hat (nur das, was in „Erledigt“ steht; nichts erfinden).
## Dein Tag
Was heute ansteht: Stundenplan grob, Abgaben, Lerneinheiten, wie viele Tage bis zu Arbeiten – als kurze Liste, wichtigstes zuerst, Dringendes mit ==rot:…== markieren.
{{ARBEITEN}}
## Zum Schluss
Ein einziger ruhiger, motivierender Satz (kein langes Zitat).
Insgesamt kurz (höchstens 220 Wörter). Erfinde keine Termine.`;
  }

  // Brief zusammensetzen: Rahmen des Redakteurs + Arbeiten der Agenten (+ Stand der Apps)
  function assemble({ frame, sections, apps, coden, name, today }) {
    apps = apps || coden; // „coden“: alter Name aus der Aurelius-Zeit
    const work = (sections || []).filter(s => s && s.text).map(s => `## ${ICON[s.kind] || '•'} ${s.title}\n\n${String(s.text).trim()}`);
    if (apps) work.push(`## 🧩 Deine Apps\n\n${String(apps).trim()}`);
    const workText = work.join('\n\n---\n\n');
    let f = String(frame || '').trim();
    if (!f) f = `# Guten Morgen, ${name || 'Kayden'}\n\nHier ist dein Morgenbrief für ${fmt(today)}.\n\n{{ARBEITEN}}`;
    if (f.includes('{{ARBEITEN}}')) f = f.replace('{{ARBEITEN}}', workText ? `---\n\n${workText}\n\n---` : '');
    else if (workText) { const i = f.search(/\n## Zum Schluss/); f = i >= 0 ? `${f.slice(0, i)}\n\n---\n\n${workText}\n\n---\n${f.slice(i)}` : `${f}\n\n---\n\n${workText}`; }
    return f.replace(/\n{4,}/g, '\n\n\n').slice(0, LIMITS.text);
  }

  // Fortschritt für die Anzeige: [{ k, label, state: 'wait'|'run'|'done'|'error' }]
  function steps(jobs, withApps) {
    return [
      { k: 'plan', label: 'Planer: Lage sichten', state: 'done' },
      ...(jobs || []).map((j, i) => ({ k: 'job' + i, label: `${ICON[j.kind] || '•'} ${j.title}`, state: 'wait' })),
      ...(withApps ? [{ k: 'apps', label: '🧩 Deine Apps checken: Was tut sich?', state: 'wait' }] : []),
      { k: 'editor', label: '✒️ Coden schreibt den Brief', state: 'wait' }
    ];
  }

  // Brief für die Anzeige in Abschnitte zerlegen (zum Ein- und Ausklappen).
  // Ergebnis: { head: Text vor dem ersten ##, sections: [{ title, kind, icon, label, body, open, tags, preview }], closing }
  const KIND_OF = [
    [/^✍️?\s*/, 'hausaufgabe', 'edit_note', 'Hausaufgabe · in deiner Handschrift'],
    [/^🎯\s*/, 'arbeit', 'target', 'Arbeit vorbereiten'],
    [/^📚\s*/, 'lernen', 'menu_book', 'Lerneinheit'],
    [/^🔁\s*/, 'wiederholen', 'replay', 'Wiederholen'],
    [/^🧩\s*/, 'apps', 'apps', 'Stand deiner Apps'],
    [/^💬\s*/, 'apps', 'apps', 'Stand deiner Apps'], // ältere Briefe („Aus Coden“)
    [/^•\s*/, 'arbeit', 'task_alt', 'Erledigt']
  ];
  function splitSections(text) {
    const src = String(text || '').replace(/\r/g, '');
    // Nur ## außerhalb von Blöcken (<handwriting>, <quiz> …, ```) zählen
    const lines = src.split('\n'); const parts = []; let cur = { title: null, lines: [] }; let inBlock = null; let fence = false;
    for (const ln of lines) {
      if (/^```/.test(ln.trim())) fence = !fence;
      const open = !fence && ln.match(/^<(handwriting|quiz|flashcards|steps|tabs|stats|proscons|bars|plot|pie|lernplan)\b/i);
      if (open && !new RegExp(`</${open[1]}>`, 'i').test(ln)) inBlock = open[1].toLowerCase();
      else if (inBlock && new RegExp(`</${inBlock}>`, 'i').test(ln)) inBlock = null;
      const h = !inBlock && !fence && ln.match(/^##\s+(.+?)\s*$/);
      if (h) { parts.push(cur); cur = { title: h[1], lines: [] }; continue; }
      if (!inBlock && !fence && /^\s*(---|\*\*\*|___)\s*$/.test(ln)) continue; // Trennlinien übernimmt die Gestaltung
      cur.lines.push(ln);
    }
    parts.push(cur);
    const head = parts[0].lines.join('\n').trim();
    const sections = []; let closing = '';
    for (const p of parts.slice(1)) {
      const body = p.lines.join('\n').trim();
      let title = p.title, kind = 'info', icon = 'article', label = '';
      if (/^zum schluss/i.test(title)) { closing = body; continue; }
      const hit = KIND_OF.find(([re]) => re.test(title));
      if (hit) { title = title.replace(hit[0], ''); [, kind, icon, label] = hit; }
      else if (/^heute nacht/i.test(title)) { kind = 'nacht'; icon = 'bedtime'; label = 'Was dein Team erledigt hat'; }
      else if (/^(dein tag|heute)/i.test(title)) { kind = 'tag'; icon = 'today'; label = 'Was heute ansteht'; }
      const tags = [];
      if (/<handwriting\b/i.test(body)) tags.push('Handschrift');
      if (/<quiz\b/i.test(body)) tags.push('Quiz');
      if (/<flashcards\b/i.test(body)) tags.push('Karteikarten');
      if (/<steps\b/i.test(body)) tags.push('Schritte');
      const plain = body.replace(/<(\w+)[^>]*>[\s\S]*?<\/\1>/g, ' ').replace(/[#*_=>`|-]+/g, ' ').replace(/\s+/g, ' ').trim();
      const preview = plain.length > 140 ? plain.slice(0, 137).replace(/\s+\S*$/, '') + ' …' : plain;
      sections.push({ title: title.trim(), kind, icon, label, body, open: kind === 'nacht' || kind === 'tag', tags, preview });
    }
    return { head, sections, closing };
  }

  return { splitSections, NAME, LIMITS, DEFAULT, EARLY_MIN, cleanSettings, isDue, dateKey, minutesOf, longDate, snapshotFromStudy, cleanSnapshot, snapshotText, eligibleAssignments, enforcePlanRules, fallbackPlan, parsePlan, plannerPrompt, workerPrompt, editorPrompt, assemble, steps, addDays };
});
