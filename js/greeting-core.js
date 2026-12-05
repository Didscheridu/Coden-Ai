// js/greeting-core.js – Dynamische, persönliche „Zweites Hirn“-Begrüßung für Coden AI.
// Passt Überschrift und Unterzeile kontextuell an Tageszeit, laufende Projekte, letzte Chats und Lernziele an.

function cleanFirstName(raw) {
  const s = String(raw || '').trim();
  if (!s || /^entwickler$/i.test(s) || /^gast$/i.test(s) || /^konto$/i.test(s)) return '';
  return s.split(/\s+/)[0].slice(0, 28);
}

function cleanSnippet(raw, max = 38) {
  const s = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  return s.length > max ? s.slice(0, max - 1).trimEnd() + '…' : s;
}

function pickUpcomingTask(studyTasks = [], nowMs = Date.now()) {
  if (!Array.isArray(studyTasks) || !studyTasks.length) return null;
  const open = studyTasks.filter(t => t && !t.done && (t.title || t.subject));
  if (!open.length) return null;
  open.sort((a, b) => {
    const da = a.due ? Date.parse(a.due) : Number.MAX_SAFE_INTEGER;
    const db = b.due ? Date.parse(b.due) : Number.MAX_SAFE_INTEGER;
    return da - db;
  });
  const soon = open.find(t => !t.due || Date.parse(t.due) >= nowMs - 86400000);
  return soon || open[0];
}

function pickRecentChat(sessions = []) {
  if (!Array.isArray(sessions) || !sessions.length) return null;
  const meaningful = sessions.filter(s =>
    s && s.title && !/^neuer chat$/i.test(s.title.trim()) && Array.isArray(s.messages) && s.messages.length > 0
  );
  return meaningful[0] || null;
}

export function buildSecondBrainGreeting({
  name = '',
  now = new Date(),
  sessions = [],
  studyTasks = [],
  learningGoal = '',
  weakTopics = [],
  seed = null
} = {}) {
  const first = cleanFirstName(name);
  const commaName = first ? `, ${first}` : '';
  const hour = typeof now?.getHours === 'function' ? now.getHours() : 12;
  const daySeed = seed !== null && Number.isFinite(seed)
    ? Math.abs(Math.floor(seed))
    : (now.getDate() * 7 + Math.floor(hour / 3));

  const task = pickUpcomingTask(studyTasks, now.getTime ? now.getTime() : Date.now());
  const recentChat = pickRecentChat(sessions);
  const goal = cleanSnippet(learningGoal, 42);
  const weak = Array.isArray(weakTopics) && weakTopics.length
    ? cleanSnippet(typeof weakTopics[0] === 'string' ? weakTopics[0] : weakTopics[0]?.topic || '', 34)
    : '';

  const candidates = [];

  if (task) {
    const taskTitle = cleanSnippet(task.title || task.subject, 34);
    candidates.push({
      headline: `Wollen wir bei „${taskTitle}“ weitermachen${commaName}?`,
      subtitle: task.subject
        ? `Dein nächster Punkt in ${task.subject} wartet – oder starte einfach etwas Neues.`
        : 'Dein nächster offener Punkt wartet – Coden hält alles für dich bereit.',
      contextTag: 'study'
    });
  }

  if (goal) {
    candidates.push({
      headline: `Bereit für „${goal}“${commaName}?`,
      subtitle: 'Wir können live an der Tafel üben, einen Lern-Podcast erstellen oder direkt loslegen.',
      contextTag: 'goal'
    });
  }

  if (recentChat) {
    const chatTitle = cleanSnippet(recentChat.title, 34);
    candidates.push({
      headline: `Woran möchtest du heute arbeiten${commaName}?`,
      subtitle: `Zuletzt warst du bei „${chatTitle}“ – wir können nahtlos anknüpfen oder etwas Neues bauen.`,
      contextTag: 'chat'
    });
  }

  if (weak) {
    candidates.push({
      headline: `Kurz „${weak}“ auffrischen${commaName}?`,
      subtitle: 'Im Live-Lernen erklärt dir Coden das Thema Schritt für Schritt direkt im Notizbuch.',
      contextTag: 'review'
    });
  }

  // Zeitabhängige, natürliche Zweites-Hirn-Fragen (nie bloß „Guten Morgen“)
  const timePrompts = hour >= 5 && hour < 11
    ? [
        {
          headline: `Was steht heute ganz oben auf deinem Plan${commaName}?`,
          subtitle: 'Ideen sortieren, etwas im Workspace bauen oder ein Thema gemeinsam durchdenken.'
        },
        {
          headline: `Womit starten wir heute durch${commaName}?`,
          subtitle: 'Dein zweites Hirn ist wach – frag drauflos, sprich ein oder öffne deinen Workspace.'
        }
      ]
    : hour >= 11 && hour < 17
      ? [
          {
            headline: `Woran willst du gerade weiterarbeiten${commaName}?`,
            subtitle: 'Webseiten, Präsentationen, Podcasts oder Live-Lernen – alles an einem ruhigen Ort.'
          },
          {
            headline: `Was sollen wir als Nächstes anpacken${commaName}?`,
            subtitle: 'Coden denkt mit, baut auf seinem Computer und merkt sich, was dir wichtig ist.'
          }
        ]
      : [
          {
            headline: `Willst du heute noch etwas fertigbringen${commaName}?`,
            subtitle: 'Noch schnell etwas nachschlagen, eine Aufgabe abschließen oder Ideen für morgen festhalten.'
          },
          {
            headline: `Was geht dir gerade durch den Kopf${commaName}?`,
            subtitle: 'Wir können es ruhig sortieren, auf die Tafel schreiben oder als kurzen Podcast zusammenfassen.'
          }
        ];

  const pool = candidates.length ? [...candidates, ...timePrompts] : timePrompts;
  const chosen = pool[daySeed % pool.length];

  return {
    headline: chosen.headline,
    subtitle: chosen.subtitle,
    contextTag: chosen.contextTag || 'time'
  };
}
