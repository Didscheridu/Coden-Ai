'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const catalog = require('../shared/mcp-catalog');
const cards = require('../shared/connector-cards-core');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

async function run() {
  // 1. Katalog >= 200 eindeutige Konnektoren, saubere Kategorien, gültige HTTPS-URLs
  assert.ok(catalog.LIBRARY.length >= 200, `Erwartet >= 200 Konnektoren, gefunden: ${catalog.LIBRARY.length}`);
  const catIds = new Set(catalog.CATEGORIES.map(c => c.id));
  const seenIds = new Set();
  for (const item of catalog.LIBRARY) {
    assert.ok(item.id && typeof item.id === 'string', 'Jeder Konnektor braucht eine ID');
    assert.ok(!seenIds.has(item.id), `Doppelte Konnektor-ID: ${item.id}`);
    seenIds.add(item.id);
    assert.ok(item.name && item.desc, `Fehlender Name/Beschreibung bei ${item.id}`);
    assert.ok(catIds.has(item.cat) && item.cat !== 'all', `Ungültige Kategorie ${item.cat} bei ${item.id}`);
    assert.ok(/^https:\/\/[^/]+/i.test(item.url), `Ungültige HTTPS-URL bei ${item.id}: ${item.url}`);
    assert.ok(['oauth', 'key', 'none', 'custom'].includes(item.auth), `Ungültiger Auth-Typ ${item.auth} bei ${item.id}`);
  }

  // Kern-Konnektoren müssen exakt erhalten sein
  for (const coreId of ['github', 'notion', 'linear', 'figma', 'stripe', 'supabase', 'vercel', 'atlassian', 'todoist', 'calcom', 'canva']) {
    assert.ok(catalog.byId(coreId), `Kern-Konnektor ${coreId} fehlt`);
  }

  // 2. Automatische Intent-Erkennung aus normaler Alltagssprache
  const ghMatches = catalog.matchPrompt('Guck dir mal mein GitHub Repo an und schau nach offenen Pull Requests');
  assert.ok(ghMatches.some(m => m.id === 'github'), 'GitHub muss bei Repo/PR-Anfrage erkannt werden');

  const taskMatches = catalog.matchPrompt('Erstell mir ein neues Ticket im Sprint auf Linear');
  assert.ok(taskMatches.some(m => m.id === 'linear'), 'Linear muss bei Sprint/Ticket-Anfrage erkannt werden');

  const payMatches = catalog.matchPrompt('Zeig mir meine letzten Stripe Rechnungen und Umsätze');
  assert.ok(payMatches.some(m => m.id === 'stripe'), 'Stripe muss bei Rechnungen/Umsätzen erkannt werden');

  const designMatches = catalog.matchPrompt('Prüf mein Figma Design und die Komponenten');
  assert.ok(designMatches.some(m => m.id === 'figma'), 'Figma muss bei Design/Komponenten erkannt werden');

  const calMatches = catalog.matchPrompt('Mach einen Termin über Cal.com für morgen frei');
  assert.ok(calMatches.some(m => m.id === 'calcom'), 'Cal.com muss bei Termin-Anfrage erkannt werden');

  // ExcludeIds respektiert bereits verbundene Konnektoren
  const filteredMatches = catalog.matchPrompt('Guck dir mein GitHub Repo an', { excludeIds: ['github'] });
  assert.ok(!filteredMatches.some(m => m.id === 'github'), 'Verbundene Konnektoren dürfen nicht erneut vorgeschlagen werden');

  // Alias-Auflösung via findByQuery
  assert.strictEqual(catalog.findByQuery('gh')?.id, 'github');
  assert.strictEqual(catalog.findByQuery('jira')?.id, 'atlassian');
  assert.strictEqual(catalog.findByQuery('cal')?.id, 'calcom');
  assert.strictEqual(catalog.findByQuery('Stripe')?.id, 'stripe');

  // specialKindOf für Spezial-Karten-Kategorien
  assert.strictEqual(catalog.specialKindOf(catalog.byId('github')), 'github');
  assert.strictEqual(catalog.specialKindOf(catalog.byId('linear')), 'tasks');
  assert.strictEqual(catalog.specialKindOf(catalog.byId('atlassian')), 'tasks');
  assert.strictEqual(catalog.specialKindOf(catalog.byId('todoist')), 'tasks');
  assert.strictEqual(catalog.specialKindOf(catalog.byId('calcom')), 'calendar');
  assert.strictEqual(catalog.specialKindOf(catalog.byId('figma')), 'design');
  assert.strictEqual(catalog.specialKindOf(catalog.byId('canva')), 'design');
  assert.strictEqual(catalog.specialKindOf(catalog.byId('stripe')), 'payments');

  // 3. Tag-Parser (<mcp_inspect/>, <mcp_suggest/>, hideConnectorTags)
  const ins = cards.parseInspect('Ich prüfe kurz die Werkzeuge. <mcp_inspect server="GitHub" query="push"/>');
  assert.deepStrictEqual(ins, { server: 'GitHub', query: 'push' });

  const sugs = cards.parseSuggests('Dafür brauchst du GitHub und Figma.\n<mcp_suggest id="github" reason="Repo ansehen"/>\n<mcp_suggest id="figma" reason="Design prüfen"/>');
  assert.strictEqual(sugs.length, 2);
  assert.strictEqual(sugs[0].id, 'github');
  assert.strictEqual(sugs[1].id, 'figma');

  const hidden = cards.hideConnectorTags('Hallo <mcp_inspect server="GitHub"/> Welt <mcp_suggest id="stripe" reason="x"/>');
  assert.strictEqual(hidden.replace(/\s+/g, ' ').trim(), 'Hallo Welt');

  // 4. Diff & GitHub Push Preview
  const diff = cards.computeLineDiff('const a = 1;\nconst b = 2;', 'const a = 1;\nconst b = 3;\nconst c = 4;');
  assert.strictEqual(diff.added, 2);
  assert.strictEqual(diff.removed, 1);

  const ghPush = cards.buildGithubWritePreview({
    server: { name: 'GitHub', catalogId: 'github' },
    catalogItem: catalog.byId('github'),
    tool: 'push_files',
    args: {
      owner: 'kayden',
      repo: 'coden-ai',
      branch: 'main',
      message: 'feat: konnektoren verbessert',
      files: [{ path: 'README.md', content: '# Coden AI\nNeu' }]
    }
  });
  assert.ok(ghPush, 'GitHub push_files muss Push-Vorschau erzeugen');
  assert.strictEqual(ghPush.repo, 'kayden/coden-ai');
  assert.strictEqual(ghPush.branch, 'main');
  assert.strictEqual(ghPush.files.length, 1);
  assert.strictEqual(ghPush.files[0].path, 'README.md');

  // 5. Spezial-Karten aus Tool-Ergebnissen
  const ghRepoCard = cards.buildCardFromToolResult({
    server: { name: 'GitHub', catalogId: 'github' },
    catalogItem: catalog.byId('github'),
    specialKind: 'github',
    tool: 'get_repository',
    args: { owner: 'kayden', repo: 'coden-ai' },
    resultText: JSON.stringify({
      full_name: 'kayden/coden-ai',
      description: 'KI-Assistent für Schule & Code',
      stargazers_count: 42,
      forks_count: 5,
      open_issues_count: 3,
      default_branch: 'main',
      language: 'JavaScript',
      html_url: 'https://github.com/kayden/coden-ai'
    })
  });
  assert.strictEqual(ghRepoCard?.k, 'github-repo');
  assert.strictEqual(ghRepoCard.fullName, 'kayden/coden-ai');

  const ghFilesCard = cards.buildCardFromToolResult({
    server: { name: 'GitHub', catalogId: 'github' },
    catalogItem: catalog.byId('github'),
    specialKind: 'github',
    tool: 'get_file_contents',
    args: { owner: 'kayden', repo: 'coden-ai', path: 'js' },
    resultText: JSON.stringify([
      { name: 'app.js', path: 'js/app.js', type: 'file', size: 12000 },
      { name: 'apps', path: 'js/apps', type: 'dir' }
    ])
  });
  assert.strictEqual(ghFilesCard?.k, 'github-files');
  assert.strictEqual(ghFilesCard.items[0].type, 'dir', 'Ordner sollen vor Dateien sortiert sein');

  const tasksCard = cards.buildCardFromToolResult({
    server: { name: 'Linear', catalogId: 'linear' },
    catalogItem: catalog.byId('linear'),
    specialKind: 'tasks',
    tool: 'list_issues',
    args: {},
    resultText: JSON.stringify([
      { identifier: 'COD-12', title: 'Konnektoren bauen', state: { name: 'In Progress' }, priority: 'High' },
      { identifier: 'COD-13', title: 'Tests schreiben', state: { name: 'Done' }, priority: 'Medium' }
    ])
  });
  assert.strictEqual(tasksCard?.k, 'tasks-list');
  assert.strictEqual(tasksCard.items.length, 2);

  const calCard = cards.buildCardFromToolResult({
    server: { name: 'Cal.com', catalogId: 'calcom' },
    catalogItem: catalog.byId('calcom'),
    specialKind: 'calendar',
    tool: 'list_bookings',
    args: {},
    resultText: JSON.stringify([
      { title: 'Mathe-Nachhilfe', startTime: '2026-12-01T15:00:00Z', endTime: '2026-12-01T16:00:00Z', meetingUrl: 'https://cal.com/meet/1' }
    ])
  });
  assert.strictEqual(calCard?.k, 'calendar-events');
  assert.strictEqual(calCard.items.length, 1);

  const figmaCard = cards.buildCardFromToolResult({
    server: { name: 'Figma', catalogId: 'figma' },
    catalogItem: catalog.byId('figma'),
    specialKind: 'design',
    tool: 'get_figma_file',
    args: {},
    resultText: JSON.stringify({
      name: 'Coden UI Kit',
      thumbnailUrl: 'https://figma.com/thumb.png',
      palette: ['#8B7CF6', '#1C1C1F'],
      frames: [{ name: 'Chat View', type: 'FRAME' }]
    })
  });
  assert.strictEqual(figmaCard?.k, 'design-showcase');
  assert.ok(figmaCard.colors.includes('#8B7CF6'), 'Hex-Farben sollen aus Figma-Daten extrahiert werden');

  const stripeCard = cards.buildCardFromToolResult({
    server: { name: 'Stripe', catalogId: 'stripe' },
    catalogItem: catalog.byId('stripe'),
    specialKind: 'payments',
    tool: 'list_charges',
    args: {},
    resultText: JSON.stringify({
      data: [
        { id: 'ch_1', amount: 1999, currency: 'eur', status: 'succeeded', description: 'Pro Abo' },
        { id: 'ch_2', amount: 4900, currency: 'eur', status: 'paid', description: 'Team Lizenz' }
      ]
    })
  });
  assert.strictEqual(stripeCard?.k, 'payments-ledger');
  assert.strictEqual(stripeCard.items.length, 2);
  assert.ok(stripeCard.totalFormatted.includes('68'), 'Summe muss korrekt berechnet sein');

  // Round-trip cardBlock -> parseCard -> cardsToText
  const sugCard = cards.buildSuggestCard(catalog.byId('github'), 'Für dein Repo', 'Schau dir mein Repo an');
  const block = cards.cardBlock(sugCard);
  const body = block.match(/<connectorcard>([\s\S]*?)<\/connectorcard>/)?.[1];
  assert.strictEqual(cards.parseCard(body).id, 'github');
  assert.ok(cards.cardsToText(block).includes('GitHub'));

  // 6. Verdrahtungs-Verträge (static checks)
  const indexHtml = read('index.html');
  assert.ok(indexHtml.includes('shared/connector-cards-core.js'), 'index.html muss shared/connector-cards-core.js laden');

  const richJs = read('js/rich-elements.js');
  assert.ok(richJs.includes("'connectorcard'"), 'js/rich-elements.js muss connectorcard in WIDGETS enthalten');

  const mcpJs = read('js/mcp.js');
  assert.ok(mcpJs.includes('async inspectTools(') && mcpJs.includes('resolveTool(') && mcpJs.includes('askCustomInstance('), 'js/mcp.js muss inspectTools, resolveTool & askCustomInstance enthalten');

  const appJs = read('js/app.js');
  assert.ok(appJs.includes('registerConnectorCards()'), 'js/app.js muss registerConnectorCards() aufrufen');
  assert.ok(appJs.includes('requestGithubPushPermission'), 'js/app.js muss requestGithubPushPermission nutzen');
  assert.ok(appJs.includes('MCP.prompt(text'), 'js/app.js muss userText an MCP.prompt(text) übergeben');

  const serverMcp = read('server/mcp.js');
  assert.ok(/MAX_CONNS\s*=\s*100/.test(serverMcp), 'server/mcp.js muss MAX_CONNS = 100 setzen');

  // 7. Sichtbare Konnektor-Logos & eingeklappte rahmenlose Werkzeug-Nutzungen
  assert.ok(typeof cards.brandSvg === 'function', 'connector-cards-core muss brandSvg exportieren');
  assert.ok(cards.brandSvg('github.com')?.includes('<svg'), 'GitHub braucht scharfes Inline-SVG');
  assert.ok(cards.brandSvg('figma.com')?.includes('<svg'), 'Figma braucht scharfes Inline-SVG');
  assert.ok(cards.brandSvg('stripe.com')?.includes('<svg'), 'Stripe braucht scharfes Inline-SVG');

  const uiJs = read('js/ui.js');
  assert.ok(uiJs.includes('.cc-logo, .ts-logo') && uiJs.includes('groupToolSteps('), 'js/ui.js muss Konnektor-Logos vor _imageTools schützen und tool-steps in .tool-group einklappen');
  assert.ok(uiJs.includes('hydrateToolLogo'), 'js/ui.js muss Tool-Logos sicher ohne inline onerror hydratisieren');

  const connCss = read('css/connectors.css');
  assert.ok(connCss.includes('details.tool-group') && connCss.includes('.cc-logo.has-svg'), 'css/connectors.css muss rahmenlose .tool-group und .has-svg Logo-Styles enthalten');
  assert.ok(connCss.includes('.gsi-material-button') && connCss.includes('.cn-tile-foot') && connCss.includes('.cc-gd-search'), 'css/connectors.css muss Google-Sign-In-Button, neues Karten-Layout und Drive-Styles enthalten');

  // 8. Google Drive Integration & Ohne-Anmeldung-Konnektoren
  const gdriveItem = catalog.byId('google-drive');
  assert.ok(gdriveItem, 'google-drive muss im Katalog existieren');
  assert.strictEqual(gdriveItem.native, 'gdrive', 'google-drive muss nativer Connector sein');
  assert.strictEqual(catalog.specialKindOf(gdriveItem), 'gdrive', 'google-drive braucht specialKind gdrive');
  assert.ok(cards.brandSvg('drive.google.com')?.includes('#00AC47'), 'Google Drive braucht 4-farbiges Drive-SVG');

  const noLoginCount = catalog.LIBRARY.filter(x => x.auth === 'none').length;
  assert.ok(noLoginCount >= 20, `Erwartet >= 20 Konnektoren ohne Anmeldung, gefunden: ${noLoginCount}`);

  const gdriveListCard = cards.buildCardFromToolResult({
    server: { name: 'Google Drive', catalogId: 'google-drive' },
    catalogItem: gdriveItem,
    specialKind: 'gdrive',
    tool: 'drive_list_files',
    args: {},
    resultText: JSON.stringify({
      files: [
        { id: 'f1', name: 'Biologie Referat', mimeType: 'application/vnd.google-apps.document', modifiedTime: '2026-11-28T12:00:00Z', webViewLink: 'https://docs.google.com/document/d/f1' },
        { id: 'f2', name: 'Schule', mimeType: 'application/vnd.google-apps.folder' }
      ]
    })
  });
  assert.strictEqual(gdriveListCard?.k, 'gdrive-files');
  assert.strictEqual(gdriveListCard.mode, 'list');
  assert.strictEqual(gdriveListCard.items.length, 2);

  const gdriveReadCard = cards.buildCardFromToolResult({
    server: { name: 'Google Drive', catalogId: 'google-drive' },
    catalogItem: gdriveItem,
    specialKind: 'gdrive',
    tool: 'drive_read_file',
    args: { fileId: 'f1' },
    resultText: JSON.stringify({
      file: { id: 'f1', name: 'Biologie Referat', mimeType: 'application/vnd.google-apps.document', content: 'Photosynthese Erklärung' }
    })
  });
  assert.strictEqual(gdriveReadCard?.k, 'gdrive-files');
  assert.strictEqual(gdriveReadCard.mode, 'file');
  assert.strictEqual(gdriveReadCard.file.name, 'Biologie Referat');

  const gdriveJs = read('js/gdrive.js');
  const authJs = read('js/auth.js');
  assert.ok(authJs.includes('https://www.googleapis.com/auth/drive.readonly') && authJs.includes('https://www.googleapis.com/auth/drive.file'), 'js/auth.js muss Drive-Scopes anfordern');
  assert.ok(!/localStorage\.setItem\([^)]*AccessToken|sessionStorage\.setItem\([^)]*AccessToken/i.test(gdriveJs), 'Access-Token darf niemals in localStorage/sessionStorage gespeichert werden');
  assert.ok(gdriveJs.includes('confirmDriveMutation(') && gdriveJs.includes('gsi-material-button'), 'js/gdrive.js muss Bestätigungsdialog vor Mutationen und offiziellen Google-Button enthalten');
  assert.ok(gdriveJs.includes('DRIVE_API_DISABLED'), 'js/gdrive.js muss deaktivierte Google Drive API sauber erkennen');
  assert.ok(mcpJs.includes('tryConnectWithoutLogin') && mcpJs.includes('Ohne Anmeldung testen'), 'js/mcp.js muss Verbinden ohne Anmeldung unterstützen');

  // 9. Zuverlässige Konnektor-Ausführung (Argument-Normalisierung, GitHub-Repo-Bridge, Push-Freigabe & Auth-Reload-Guard)
  const normGh = cards.normalizeMcpToolArgs({
    name: 'get_file_contents',
    inputSchema: {
      type: 'object',
      required: ['owner', 'repo', 'path'],
      properties: {
        owner: { type: 'string' },
        repo: { type: 'string' },
        path: { type: 'string' },
        perPage: { type: 'integer' },
        includeHidden: { type: 'boolean' }
      }
    }
  }, { repo: 'Didscheridu/Coden-AI', file_path: '/README.md', limit: '25', includeHidden: 'true', branch: null }, { isGithub: true });
  assert.strictEqual(normGh.args.owner, 'Didscheridu');
  assert.strictEqual(normGh.args.repo, 'Coden-AI');
  assert.strictEqual(normGh.args.path, 'README.md');
  assert.strictEqual(normGh.args.perPage, 25);
  assert.strictEqual(normGh.args.includeHidden, true);
  assert.strictEqual('branch' in normGh.args, false, 'null-Felder müssen entfernt werden');
  assert.deepStrictEqual(normGh.missingRequired, []);

  const normMissing = cards.normalizeMcpToolArgs({
    name: 'search_repositories',
    inputSchema: { type: 'object', required: ['query'], properties: { query: { type: 'string' } } }
  }, {}, { isGithub: true });
  assert.deepStrictEqual(normMissing.missingRequired, ['query']);

  assert.strictEqual(cards.isGithubListReposAlias('list_repositories'), true);
  assert.strictEqual(cards.isGithubListReposAlias('get_user_repos'), true);
  assert.strictEqual(cards.isGithubListReposAlias('get_file_contents'), false);

  const ghBridgeCard = cards.buildCardFromToolResult({
    server: { name: 'GitHub', catalogId: 'github' },
    catalogItem: catalog.byId('github'),
    specialKind: 'github',
    tool: 'list_repositories',
    args: {},
    resultText: JSON.stringify({
      repos: [{ fullName: 'Didscheridu/Coden-AI', branch: 'main', language: 'JavaScript', stars: 7, url: 'https://github.com/Didscheridu/Coden-AI' }]
    })
  });
  assert.strictEqual(ghBridgeCard?.k, 'github-repo');
  assert.strictEqual(ghBridgeCard.listMode, true);
  assert.strictEqual(ghBridgeCard.repos[0].fullName, 'Didscheridu/Coden-AI');
  assert.strictEqual(ghBridgeCard.repos[0].stars, 7);

  // Auth-Reload-Guard (kein Login-Flash beim Neuladen) & Push-Entscheidung & Konnektoren-Route
  assert.ok(authJs.includes('let authInitialized = false') && authJs.includes('else if (authInitialized)'), 'js/auth.js darf erst nach Firebase-Initialisierung onAuthStateChanged an späte Listener ausliefern');
  assert.ok(appJs.includes('let authEventSeq = 0') && appJs.includes('ghRes?.choice ?? ghRes?.decision') && appJs.includes('!MCP.isLoaded()'), 'js/app.js muss Auth-Sequenz, Push-Entscheidung und MCP-Sync-Wait enthalten');
  const connCardsJs = read('js/connector-cards.js');
  assert.ok(connCardsJs.includes('#/verbindungen') && !connCardsJs.includes('#/konnektoren'), 'js/connector-cards.js muss auf #/verbindungen verlinken');
  assert.ok(connCardsJs.includes('resolve({ choice, decision: choice, args: editedArgs })'), 'requestGithubPushPermission muss choice und decision auflösen');

  // 10. Built-in Live-Konnektoren (kein ENOTFOUND), Tool-Berechtigungen (Immer/Fragen/Sperren), Klickbare Detail-Ansicht & SW v4
  const builtin = require('../server/mcp-builtin');
  for (const id of ['wikipedia', 'arxiv', 'hackernews', 'open-library', 'npm-registry', 'crossref', 'pubmed', 'semantic-scholar']) {
    const catItem = catalog.byId(id);
    assert.ok(catItem && catItem.auth === 'none', `Katalog-Eintrag ${id} muss auth=none haben`);
    const b = builtin.findBuiltin({ catalogId: id, url: catItem.url });
    assert.ok(b && Array.isArray(b.tools) && b.tools.length >= 1, `Built-in ${id} braucht mindestens ein Werkzeug`);
    assert.ok(builtin.findBuiltin({ url: catItem.url })?.id === id, `Built-in ${id} muss über seine Katalog-URL aufgelöst werden`);
  }
  assert.strictEqual(catalog.byId('nextjs-docs')?.url, 'https://gitmcp.io/vercel/next.js');
  assert.strictEqual(catalog.byId('anthropic-docs')?.url, 'https://docs.claude.com/mcp');
  assert.strictEqual(catalog.byId('semgrep')?.auth, 'oauth', 'Semgrep verlangt Auth und gehört nicht unter Ohne Anmeldung');
  assert.strictEqual(catalog.byId('cloudflare-radar')?.auth, 'oauth', 'Cloudflare Radar verlangt Auth und gehört nicht unter Ohne Anmeldung');

  assert.ok(serverMcp.includes('TOOL_BLOCKED') && serverMcp.includes('blockedTools:') && serverMcp.includes('builtinTools'), 'server/mcp.js muss Built-ins und serverseitige Tool-Sperren erzwingen');
  assert.ok(mcpJs.includes('setToolPolicy:') && mcpJs.includes('isToolBlocked:') && mcpJs.includes('openConnectorDetail') && mcpJs.includes('cn-pol-seg'), 'js/mcp.js muss klickbare Konnektor-Details und 3-Stufen-Berechtigungen enthalten');
  assert.ok(appJs.includes('META_INSPECT_RE') && appJs.includes('MCP.isToolBlocked('), 'js/app.js muss inspect_server abfangen und gesperrte Werkzeuge blockieren');
  assert.ok(connCss.includes('.cn-detail') && connCss.includes('.cn-pol-seg') && connCss.includes('.cn-row.is-clickable'), 'css/connectors.css muss Styles für klickbare Konnektoren und Detail-Modal enthalten');
  const swJs = read('sw.js');
  assert.ok(Number((swJs.match(/coden-shell-v(\d+)/) || [])[1]) >= 5 && swJs.includes('isOwnCode'), 'sw.js muss mindestens auf coden-shell-v5 stehen und eigene JS/CSS-Dateien network-first laden');

  // 11. Anti-Halluzinations-Guard, History-Bereinigung, sameServer & robuste Logo-Auflösung
  const ghCatalog = catalog.byId('github');
  assert.strictEqual(catalog.sameServer({ url: 'https://api.githubcopilot.com/mcp/' }, ghCatalog), true, 'sameServer muss zwei Objekte vergleichen können');
  assert.strictEqual(catalog.sameServer(ghCatalog, 'https://api.githubcopilot.com/mcp'), true, 'sameServer muss Objekt + URL-String vergleichen können');
  assert.strictEqual(catalog.findByQuery('GitHub Konnektor')?.id, 'github', 'findByQuery muss „GitHub Konnektor“ auf github auflösen');
  assert.ok(cards.brandSvg('api.githubcopilot.com')?.includes('<svg'), 'api.githubcopilot.com muss GitHub-SVG auflösen');
  assert.ok(cards.brandSvg('GitHub Konnektor')?.includes('<svg'), '„GitHub Konnektor“ muss GitHub-SVG auflösen');
  assert.ok(cards.brandSvg('Google Drive')?.includes('#00AC47'), '„Google Drive“ muss Drive-SVG auflösen');
  assert.ok(cards.brandSvg('wikipedia.org')?.includes('<svg'), 'Wikipedia braucht Inline-SVG');
  assert.ok(cards.brandSvg('news.ycombinator.com')?.includes('<svg'), 'Hacker News braucht Inline-SVG');

  const fakeHtml = '<details class="tool-step" data-src="GitHub Konnektor"><summary><span class="material-symbols-outlined">code</span><b>GitHub API-Aufruf</b></summary>fake</details>\n\nDer GitHub-Konnektor ist aktiv.';
  const stripped = cards.stripFakeToolMarkup(fakeHtml);
  assert.strictEqual(stripped.hadFakeToolStep, true);
  assert.strictEqual(stripped.text, 'Der GitHub-Konnektor ist aktiv.');

  const histCleaned = cards.cleanHistoryToolMarkup('<details class="tool-step" data-src="GitHub" data-domain="github.com"><summary><b>Repositories laden</b></summary>json</details>\n\nHier sind deine Repos.\n\n<browser url="https://github.com/kayden" title="GitHub Repos">foo</browser>');
  assert.ok(!histCleaned.includes('<details') && !histCleaned.includes('<browser'), 'History darf kein rohes tool-step oder browser HTML an das Modell schicken');
  assert.ok(!/Werkzeug bereits ausgeführt/.test(histCleaned) && histCleaned.includes('Hier sind deine Repos.'), 'History darf keine nachahmbaren „[Werkzeug …]“-Zeilen mehr enthalten');
  // Nur als Text behauptete Aufrufe (Modell ahmt alte Verlaufs-Marker nach) werden erkannt und entfernt
  const fakeText = cards.stripFakeToolMarkup('Ich versuche den Push erneut.\n\n[Werkzeug bereits ausgeführt: GitHub · Get file contents]\n\n[Werkzeug bereits ausgeführt: GitHub · Push files]\n\nEs hat geklappt!');
  assert.strictEqual(fakeText.hadFakeToolStep, true);
  assert.strictEqual(fakeText.text, 'Ich versuche den Push erneut.\n\nEs hat geklappt!');
  assert.deepStrictEqual(fakeText.claimed, ['Werkzeug bereits ausgeführt: GitHub · Get file contents', 'Werkzeug bereits ausgeführt: GitHub · Push files']);
  assert.strictEqual(cards.stripFakeToolMarkup('Siehe [Tools](https://x.de) und [Werkzeugkasten](a)').hadFakeToolStep, false, 'normale Links bleiben');
  assert.strictEqual(cards.cleanHistoryToolMarkup('A\n[Werkzeug bereits ausgeführt: GitHub · Push files]\nB'), 'A\n\nB'.replace('\n\n', '\n\n'), 'alte gespeicherte Marker fliegen aus dem Verlauf');
  // „versuch es nochmal“ ohne Konnektor-Namen: behaupteter Aufruf nennt GitHub → echter Aufruf wird erzwungen
  const ghOnly = [{ id: 'c1', name: 'GitHub', catalogId: 'github', url: 'https://api.githubcopilot.com/mcp/', enabled: true }, { id: 'c2', name: 'Google Drive', native: 'gdrive', catalogId: 'google-drive' }];
  const forced = cards.detectMissedConnectorCall({ userText: 'ok versuche es nochmal', aiText: fakeText.text, hadFakeToolStep: true, claimed: fakeText.claimed, activeServers: ghOnly, catalog });
  assert.strictEqual(forced?.server?.name, 'GitHub');
  assert.strictEqual(forced.reason, 'fake_tool_step');

  const activeGh = [{ id: 'c1', name: 'GitHub', catalogId: 'github', url: 'https://api.githubcopilot.com/mcp/', enabled: true }];
  const fakeBr = cards.stripFakeConnectorBrowser('Text\n<browser url="https://github.com/kayden" title="GitHub Repositories">Coden-AI-App</browser>\n<browser url="https://amazon.de/dp/123" title="Maus">Preis</browser>', activeGh, catalog);
  assert.strictEqual(fakeBr.hadFakeBrowser, true);
  assert.strictEqual(fakeBr.matchedServer?.name, 'GitHub');
  assert.ok(!fakeBr.text.includes('github.com/kayden') && fakeBr.text.includes('amazon.de/dp/123'), 'Nur Konnektor-Fake-Browser entfernen, echte Web-Vorschau behalten');

  const missedGh = cards.detectMissedConnectorCall({
    userText: 'ok welche repso habe ich in meine github',
    aiText: 'Der GitHub-Konnektor ist aktiv. Über die echte API habe ich deine Repositories abgerufen.',
    hadFakeToolStep: true,
    hadFakeBrowser: true,
    fakeBrowserServer: activeGh[0],
    activeServers: activeGh,
    catalog
  });
  assert.ok(missedGh?.shouldForce, 'Verpasster GitHub-Aufruf muss erkannt werden');
  assert.deepStrictEqual(missedGh.directCall, { server: 'GitHub', tool: 'list_repositories', args: {} });

  const noFalsePositive = cards.detectMissedConnectorCall({
    userText: 'Was ist GitHub eigentlich?',
    aiText: 'GitHub ist eine Plattform für Git-Repositories.',
    hadFakeToolStep: false,
    hadFakeBrowser: false,
    activeServers: activeGh,
    catalog
  });
  assert.strictEqual(noFalsePositive, null, 'Allgemeine Erklärfrage darf keinen Zwangs-Aufruf auslösen');

  // Vorab-Erkennung (nur aus der Frage, noch ohne Antwort): entscheidet, ob Coden den Text bis zum echten Aufruf zurückhält
  const pre = (userText) => cards.detectMissedConnectorCall({ userText, aiText: '', activeServers: activeGh, catalog });
  assert.ok(pre('zeig mir meine github repos')?.shouldForce, 'Daten-Frage an aktiven Konnektor: Antwort zurückhalten, bis der Aufruf kommt');
  assert.strictEqual(pre('Was ist GitHub eigentlich?'), null, 'Erklärfrage: ganz normal live mitschreiben');
  assert.strictEqual(pre('schreib mir ein gedicht über den herbst'), null, 'Frage ohne Konnektor-Bezug: live mitschreiben');
  assert.ok(appJs.includes('expectsConnector(round)') && appJs.includes('TOOL_TAG_RE'), 'js/app.js muss den Text in Werkzeug-Runden zurückhalten statt ihn aufblitzen zu lassen');

  assert.ok(appJs.includes('cleanHistoryToolMarkup') && appJs.includes('detectMissedConnectorCall') && appJs.includes('usedConnector'), 'js/app.js muss History-Cleanup und Anti-Halluzinations-Guard verdrahten');
  assert.ok(uiJs.includes('window.CodenMcpCatalog?.findByQuery?.(srcName)'), 'js/ui.js muss Logo-Fallback über srcName unterstützen');

  console.log(`connectors-overhaul.test.js OK (${catalog.LIBRARY.length} Konnektoren, ${noLoginCount} ohne Anmeldung, 8 Built-ins, Google Drive, Spezial-Karten, Tool-Berechtigungen, Anti-Halluzination & Logo-Guard geprüft)`);
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
