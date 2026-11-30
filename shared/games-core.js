// shared/games-core.js – Gemeinsame Logik für CodenGames (Frontend & Backend):
// Spielekatalog, App-Name-Validierung, Statistik-Normalisierung, Level-Berechnung,
// Bestenlisten und KI-Kontext-Formatierung für Fragen an Coden über den Spielstatus.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CodenGamesCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const GAMES = [
    {
      id: 'arena',
      name: 'Arena Zero',
      tagline: 'Taktischer 3D-Arena-Shooter',
      desc: 'Wellen, Online-Modi, Battle Royale, tägliche Aufgaben, XP-Pass und Skins – direkt im Browser.',
      thumb: '/games/thumbs/arena.webp',
      url: '/games/arena.html',
      accent: '#3fd6b4',
      tags: ['3D Shooter', 'Battle Royale', 'Online-Modi'],
      icon: 'gps_fixed'
    },
    {
      id: 'fish',
      name: 'Leuchtfeuer',
      tagline: 'Entspannte Bootstour & Koop-Angeln',
      desc: 'Mit dem Boot hinausfahren, seltene Fische angeln, am Leuchtturm verkaufen und Boote aufrüsten – allein oder im Koop.',
      thumb: '/games/thumbs/fish.webp',
      url: '/games/fish.html',
      accent: '#d39a48',
      tags: ['3D Abenteuer', 'Koop-Modus', 'Upgrades'],
      icon: 'sailing'
    },
    {
      id: 'moon',
      name: 'Mondfeger',
      tagline: 'Mond-Reinigung & Roboter-Crew',
      desc: 'Feg den Mond sauber – erst mit der Zahnbürste, dann mit Robotern und Raketen. Allein oder mit Crew.',
      thumb: '/games/thumbs/moon.webp',
      url: '/games/moon.html',
      accent: '#ff7a2f',
      tags: ['3D Simulation', 'Crew-Koop', 'Automatisierung'],
      icon: 'rocket_launch'
    }
  ];

  const GAME_MAP = Object.fromEntries(GAMES.map(g => [g.id, g]));

  // Identisch zu Arena Zeros Namensregel, damit EIN einziger App-Name für alle 3 Spiele + Community gilt
  const APP_NAME_RE = /^[A-Za-z0-9ÄÖÜäöüß_.-]{3,14}$/;
  const RESERVED_NAMES = new Set(['admin', 'owner', 'system', 'coden', 'support', 'moderator', 'gast', 'guest', 'bot']);
  const AVATAR_COLORS = ['#3B82F6', '#3FD6B4', '#FF7A2F', '#D39A48', '#A855F7', '#EC4899', '#10B981', '#EF4444'];

  function validateAppName(raw) {
    const name = String(raw || '').trim();
    if (!APP_NAME_RE.test(name)) {
      return { ok: false, error: 'App-Name: 3 bis 14 Zeichen (Buchstaben, Zahlen, _ . -).' };
    }
    if (RESERVED_NAMES.has(name.toLowerCase())) {
      return { ok: false, error: 'Dieser App-Name ist reserviert.' };
    }
    return { ok: true, name, lower: name.toLowerCase() };
  }

  const num = (v, min = 0, max = 1e12) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return min;
    return Math.max(min, Math.min(max, n));
  };

  function emptyStats() {
    return {
      arena: {
        kills: 0, deaths: 0, heads: 0, games: 0, bestWave: 0,
        brGames: 0, brWins: 0, brTop10: 0, online: 0, onWins: 0,
        shots: 0, hits: 0, gren: 0, revives: 0, bestCombo: 0,
        longest: 0, playSec: 0, xp: 0, skin: 'none'
      },
      fish: {
        money: 0, boat: 'row', ownedBoats: 1, rod: 0, lamp: 0,
        pearls: 0, chests: 0, species: 0, caught: 0, earned: 0, won: false
      },
      moon: {
        slots: 0, kg: 0, earned: 0, money: 0, sectors: 0,
        launches: 0, buildings: 0, won: false
      },
      lastGame: '',
      updatedAt: ''
    };
  }

  function normalizeStats(raw) {
    const base = emptyStats();
    if (!raw || typeof raw !== 'object') return base;
    const a = raw.arena && typeof raw.arena === 'object' ? raw.arena : {};
    for (const k of Object.keys(base.arena)) {
      if (k === 'skin') base.arena.skin = String(a.skin || 'none').slice(0, 32);
      else base.arena[k] = Math.round(num(a[k], 0, 1e9));
    }
    const f = raw.fish && typeof raw.fish === 'object' ? raw.fish : {};
    base.fish = {
      money: Math.round(num(f.money, 0, 1e9)),
      boat: String(f.boat || 'row').slice(0, 32),
      ownedBoats: Math.round(num(f.ownedBoats, 1, 50)),
      rod: Math.round(num(f.rod, 0, 50)),
      lamp: Math.round(num(f.lamp, 0, 50)),
      pearls: Math.round(num(f.pearls, 0, 1e7)),
      chests: Math.round(num(f.chests, 0, 1e5)),
      species: Math.round(num(f.species, 0, 500)),
      caught: Math.round(num(f.caught, 0, 1e8)),
      earned: Math.round(num(f.earned, 0, 1e10)),
      won: !!f.won
    };
    const m = raw.moon && typeof raw.moon === 'object' ? raw.moon : {};
    base.moon = {
      slots: Math.round(num(m.slots, 0, 20)),
      kg: Math.round(num(m.kg, 0, 1e9) * 10) / 10,
      earned: Math.round(num(m.earned, 0, 1e10)),
      money: Math.round(num(m.money, 0, 1e10)),
      sectors: Math.round(num(m.sectors, 0, 1e6)),
      launches: Math.round(num(m.launches, 0, 1e6)),
      buildings: Math.round(num(m.buildings, 0, 1e5)),
      won: !!m.won
    };
    base.lastGame = GAME_MAP[raw.lastGame] ? raw.lastGame : '';
    base.updatedAt = typeof raw.updatedAt === 'string' ? raw.updatedAt.slice(0, 40) : '';
    return base;
  }

  function mergeStats(prevRaw, nextRaw) {
    const p = normalizeStats(prevRaw);
    const n = normalizeStats(nextRaw);
    const out = emptyStats();
    // Arena Zero: Werte wachsen monoton (Fortschritt geht nie verloren)
    for (const k of Object.keys(out.arena)) {
      if (k === 'skin') out.arena.skin = n.arena.skin !== 'none' ? n.arena.skin : p.arena.skin;
      else out.arena[k] = Math.max(p.arena[k], n.arena[k]);
    }
    // Leuchtfeuer: Geld/Boot aktuell, Lebenszeit-Werte monoton
    const hasFish = nextRaw && nextRaw.fish && typeof nextRaw.fish === 'object';
    out.fish = {
      money: hasFish ? n.fish.money : p.fish.money,
      boat: hasFish && n.fish.boat ? n.fish.boat : p.fish.boat,
      ownedBoats: Math.max(p.fish.ownedBoats, n.fish.ownedBoats),
      rod: Math.max(p.fish.rod, n.fish.rod),
      lamp: Math.max(p.fish.lamp, n.fish.lamp),
      pearls: hasFish ? Math.max(p.fish.pearls, n.fish.pearls) : p.fish.pearls,
      chests: Math.max(p.fish.chests, n.fish.chests),
      species: Math.max(p.fish.species, n.fish.species),
      caught: Math.max(p.fish.caught, n.fish.caught),
      earned: Math.max(p.fish.earned, n.fish.earned),
      won: p.fish.won || n.fish.won
    };
    // Mondfeger
    const hasMoon = nextRaw && nextRaw.moon && typeof nextRaw.moon === 'object';
    out.moon = {
      slots: Math.max(p.moon.slots, n.moon.slots),
      kg: Math.max(p.moon.kg, n.moon.kg),
      earned: Math.max(p.moon.earned, n.moon.earned),
      money: hasMoon ? n.moon.money : p.moon.money,
      sectors: Math.max(p.moon.sectors, n.moon.sectors),
      launches: Math.max(p.moon.launches, n.moon.launches),
      buildings: Math.max(p.moon.buildings, n.moon.buildings),
      won: p.moon.won || n.moon.won
    };
    out.lastGame = n.lastGame || p.lastGame;
    out.updatedAt = n.updatedAt || p.updatedAt || new Date().toISOString();
    return out;
  }

  // Arena Zero XP → Level (250 XP pro Level als klare Kurve)
  function computeLevel(xp) {
    const cleanXp = Math.max(0, Math.round(Number(xp) || 0));
    const perLevel = 250;
    const level = Math.floor(cleanXp / perLevel) + 1;
    const into = cleanXp % perLevel;
    return { level, xp: cleanXp, into, needed: perLevel, pct: Math.round((into / perLevel) * 100) };
  }

  function totalScoreOf(statsRaw) {
    const s = normalizeStats(statsRaw);
    return Math.round(
      s.arena.xp + s.arena.kills * 10 + s.arena.bestWave * 50 + s.arena.brWins * 200
      + s.fish.caught * 15 + s.fish.earned * 0.5 + s.fish.species * 40
      + s.moon.kg * 2 + s.moon.sectors * 80 + s.moon.launches * 150
    );
  }

  function sortLeaderboard(players, game = 'overall') {
    const list = (players || []).map((p) => {
      const s = normalizeStats(p.stats);
      const lvl = computeLevel(s.arena.xp);
      let primaryValue = 0;
      let primaryLabel = '';
      let secondary = '';
      if (game === 'arena') {
        primaryValue = s.arena.xp || s.arena.kills * 10;
        primaryLabel = `Lvl ${lvl.level} (${s.arena.xp} XP)`;
        secondary = `${s.arena.kills} Kills · Welle ${s.arena.bestWave} · ${s.arena.brWins} BR-Siege`;
      } else if (game === 'fish') {
        primaryValue = s.fish.caught * 10 + s.fish.earned;
        primaryLabel = `${s.fish.caught} Fische`;
        secondary = `${s.fish.earned} Münzen · ${s.fish.species} Arten · ${s.fish.pearls} Perlen`;
      } else if (game === 'moon') {
        primaryValue = Math.round(s.moon.kg) + s.moon.sectors * 100;
        primaryLabel = `${s.moon.kg} kg Staub`;
        secondary = `${s.moon.sectors} Sektoren · ${s.moon.launches} Raketen · ${s.moon.buildings} Bauten`;
      } else {
        primaryValue = totalScoreOf(s);
        primaryLabel = `${primaryValue} Punkte`;
        secondary = `Arena Lvl ${lvl.level} · ${s.fish.caught} Fische · ${s.moon.kg} kg Staub`;
      }
      return {
        appName: p.appName,
        avatarColor: p.avatarColor || '#3B82F6',
        online: !!p.online,
        currentGame: p.currentGame || '',
        primaryValue,
        primaryLabel,
        secondary,
        stats: s
      };
    });
    list.sort((a, b) => b.primaryValue - a.primaryValue || String(a.appName).localeCompare(String(b.appName)));
    return list.map((row, idx) => ({ rank: idx + 1, ...row }));
  }

  // Erkennt, wenn der Nutzer im Coden-Chat nach CodenGames oder seinem Spielstatus fragt
  const GAMES_INTENT_RE = /\b(codengames|coden\s*games|spielstatus|spielstand|spielstände|spielstatistik|gaming[\s-]?status|arena\s*zero|leuchtfeuer|mondfeger|highscore|bestenliste|meine\s+(?:spiele|kills|xp|fische|stats|punkte|welle)|wie\s+(?:gut|weit)\s+bin\s+ich\s+(?:in|bei)\s+(?:arena|leuchtfeuer|mondfeger|codengames))\b/i;
  function mentionsGames(text) {
    return GAMES_INTENT_RE.test(String(text || '').slice(0, 2000));
  }

  // Kompakte, präzise Zusammenfassung für Coden AI (<context_read topic="codengames"/>)
  function formatStatsForAI(profile, { friends = [], rank = null, totalPlayers = 0, servers = [], storageBackend = 'supabase' } = {}) {
    if (!profile) {
      return 'Der Nutzer hat in CodenGames noch keinen App-Namen gewählt. Er kann CodenGames links in der Seitenleiste oder über das CodenGames-Pop-up auf der Startseite öffnen, sich einmalig einen App-Namen geben und sofort Arena Zero, Leuchtfeuer und Mondfeger spielen.';
    }
    const s = normalizeStats(profile.stats);
    const lvl = computeLevel(s.arena.xp);
    const kd = s.arena.deaths > 0 ? (s.arena.kills / s.arena.deaths).toFixed(2) : String(s.arena.kills);
    const acc = s.arena.shots > 0 ? Math.round((s.arena.hits / s.arena.shots) * 100) + ' %' : '–';
    const playMin = Math.round(s.arena.playSec / 60);
    const onlineFriends = (friends || []).filter(f => f.online);

    const lines = [
      `Spieler-App-Name: ${profile.appName}`,
      profile.statusText ? `Status: ${profile.statusText}` : '',
      profile.currentGame && GAME_MAP[profile.currentGame] ? `Gerade aktiv in: ${GAME_MAP[profile.currentGame].name}` : '',
      s.lastGame && GAME_MAP[s.lastGame] ? `Zuletzt gespielt: ${GAME_MAP[s.lastGame].name}` : '',
      rank ? `Gesamtrang in CodenGames: Platz #${rank} von ${totalPlayers} (${totalScoreOf(s)} Gesamtpunkte)` : `Gesamtpunkte: ${totalScoreOf(s)}`,
      `Datenbank: ${storageBackend === 'supabase' ? 'Supabase (aktiv)' : 'Firebase (Ausweich-Datenbank)'}`,
      '',
      'Arena Zero:',
      `- Level ${lvl.level} (${s.arena.xp} XP, Fortschritt ${lvl.pct} %, Skin: ${s.arena.skin})`,
      `- ${s.arena.kills} Kills, ${s.arena.deaths} Tode (K/D: ${kd}), ${s.arena.heads} Kopfschüsse, Trefferquote: ${acc}`,
      `- ${s.arena.games} Spiele gesamt, Beste Welle: ${s.arena.bestWave}, Beste Combo: ${s.arena.bestCombo}, Spielzeit: ${playMin} Min.`,
      `- Battle Royale: ${s.arena.brGames} Runden, ${s.arena.brWins} Siege, ${s.arena.brTop10}x Top 10`,
      `- Online-Matches: ${s.arena.online} gespielt, ${s.arena.onWins} Siege`,
      '',
      'Leuchtfeuer:',
      `- Aktuelles Boot: ${s.fish.boat} (${s.fish.ownedBoats} Boote im Besitz), Angel-Stufe: ${s.fish.rod}, Lampe: ${s.fish.lamp}`,
      `- Gefangene Fische: ${s.fish.caught}, Entdeckte Arten: ${s.fish.species}, Aktuelles Geld: ${s.fish.money}, Gesamt verdient: ${s.fish.earned}`,
      `- Perlen: ${s.fish.pearls}, Truhen: ${s.fish.chests}, Leuchtturm abgeschlossen: ${s.fish.won ? 'Ja' : 'Noch offen'}`,
      '',
      'Mondfeger:',
      `- Spielstände: ${s.moon.slots}, Gesammelter Mondstaub: ${s.moon.kg} kg, Gesäuberte Sektoren: ${s.moon.sectors}`,
      `- Geld: ${s.moon.money} (Gesamt verdient: ${s.moon.earned}), Raketenstarts: ${s.moon.launches}, Gebäude/Roboter: ${s.moon.buildings}, Abgeschlossen: ${s.moon.won ? 'Ja' : 'Noch offen'}`,
      '',
      `Community & Freunde: ${(friends || []).length} Freunde (${onlineFriends.length} gerade online${onlineFriends.length ? ': ' + onlineFriends.map(f => f.appName + (f.currentGame && GAME_MAP[f.currentGame] ? ' in ' + GAME_MAP[f.currentGame].name : '')).join(', ') : ''}), ${(servers || []).length} Gaming-Server.`
    ].filter((l) => l !== '');

    return lines.join('\n');
  }

  // Kompakte Datenbank-Darstellung: speichert nur geänderte, geräteübergreifend relevante Werte
  // (Nullwerte, Standardwerte & rein lokale Kleinzähler bleiben weg -> ~60-80 % kleinere DB-Dokumente).
  const LOCAL_ONLY_ARENA_FIELDS = new Set(['gren', 'revives', 'longest']);
  function compactStats(raw) {
    const s = normalizeStats(raw);
    const out = {};
    const arena = {};
    for (const [k, v] of Object.entries(s.arena)) {
      if (LOCAL_ONLY_ARENA_FIELDS.has(k)) continue;
      if (k === 'skin') { if (v && v !== 'none') arena.skin = v; }
      else if (v > 0) arena[k] = v;
    }
    if (Object.keys(arena).length) out.arena = arena;

    const fish = {};
    for (const [k, v] of Object.entries(s.fish)) {
      if (k === 'boat') { if (v && v !== 'row') fish.boat = v; }
      else if (k === 'ownedBoats') { if (v > 1) fish.ownedBoats = v; }
      else if (typeof v === 'boolean') { if (v) fish[k] = true; }
      else if (v > 0) fish[k] = v;
    }
    if (Object.keys(fish).length) out.fish = fish;

    const moon = {};
    for (const [k, v] of Object.entries(s.moon)) {
      if (typeof v === 'boolean') { if (v) moon[k] = true; }
      else if (v > 0) moon[k] = v;
    }
    if (Object.keys(moon).length) out.moon = moon;

    if (s.lastGame) out.lastGame = s.lastGame;
    return out;
  }

  function statsSignature(raw) {
    return JSON.stringify(compactStats(raw));
  }

  return {
    GAMES,
    GAME_MAP,
    APP_NAME_RE,
    AVATAR_COLORS,
    validateAppName,
    emptyStats,
    normalizeStats,
    compactStats,
    statsSignature,
    mergeStats,
    computeLevel,
    totalScoreOf,
    sortLeaderboard,
    mentionsGames,
    formatStatsForAI
  };
});
