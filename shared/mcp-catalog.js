// shared/mcp-catalog.js – 200-Konnektoren-Bibliothek mit automatischem Intent-Matching & Spezial-Karten-Zuordnung.
// Läuft im Browser (window.CodenMcpCatalog) und in Node (require('../shared/mcp-catalog')).
// auth: 'oauth' = Anmeldefenster (Discovery/DCR/Coden-App), 'key' = Zugangsschlüssel, 'none' = offen ohne Login, 'custom' = eigene Instanz-/Workspace-URL.
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api; else root.CodenMcpCatalog = api;
})(typeof self !== 'undefined' ? self : this, function () {

const CATEGORIES = [
    { id: 'all', label: 'Alle' },
    { id: 'dev', label: 'Entwicklung' },
    { id: 'prod', label: 'Produktivität' },
    { id: 'comm', label: 'Kommunikation' },
    { id: 'data', label: 'Daten & Cloud' },
    { id: 'design', label: 'Design & Medien' },
    { id: 'web', label: 'Web & Finanzen' },
    { id: 'ai', label: 'KI & Forschung' },
    { id: 'edu', label: 'Schule & Lernen' },
    { id: 'ops', label: 'DevOps & Sicherheit' },
    { id: 'biz', label: 'CRM & E-Commerce' }
];

// Bestehende 40 Haupt-Konnektoren mit offiziellen Remote-MCP-Endpunkten (volle Abwärtskompatibilität!)
const CORE_LIBRARY = [
    // Entwicklung & Code
    { id: 'github', name: 'GitHub', cat: 'dev', icon: 'code', auth: 'oauth', app: true, scope: 'repo read:org read:user', url: 'https://api.githubcopilot.com/mcp/', domain: 'github.com', special: 'github', keywords: 'github git repo repository code commit push pull request pr issue branch readme dateien quellcode', desc: 'Repositories, Dateien, Issues, Pull Requests und Pushes direkt steuern.', info: 'Per OAuth-App (Client-ID) oder mit persönlichem GitHub-Token verbindbar.', link: 'https://github.com/settings/personal-access-tokens' },
    { id: 'gitlab', name: 'GitLab', cat: 'dev', icon: 'merge_type', auth: 'oauth', url: 'https://gitlab.com/api/v4/mcp', domain: 'gitlab.com', special: 'github', keywords: 'gitlab merge request mr pipeline repo git issue ci cd', desc: 'Merge Requests, Pipelines, Issues und Projekte in GitLab verwalten.', info: 'Anmeldung über GitLab OAuth 2.1.', link: 'https://docs.gitlab.com/user/gitlab_duo/model_context_protocol/' },
    { id: 'linear', name: 'Linear', cat: 'dev', icon: 'linear_scale', auth: 'oauth', url: 'https://mcp.linear.app/mcp', domain: 'linear.app', special: 'tasks', keywords: 'linear ticket issue sprint zyklus roadmap aufgabe bug task', desc: 'Tickets, Zyklen, Roadmaps und Projektstatus in Linear lesen und aktualisieren.', info: 'Offizielle OAuth-2.1-Anmeldung mit automatischer App-Registrierung.', link: 'https://linear.app/docs/mcp' },
    { id: 'sentry', name: 'Sentry', cat: 'dev', icon: 'bug_report', auth: 'oauth', url: 'https://mcp.sentry.dev/mcp', domain: 'sentry.io', keywords: 'sentry fehler bug error stacktrace crash exception monitoring logs', desc: 'Fehlerberichte, Stacktraces und Performance-Daten aus Projekten analysieren.', info: 'Anmeldung direkt über dein Sentry-Konto.', link: 'https://docs.sentry.io/product/sentry-mcp/' },
    { id: 'vercel', name: 'Vercel', cat: 'dev', icon: 'change_history', auth: 'oauth', url: 'https://mcp.vercel.com', domain: 'vercel.com', keywords: 'vercel deployment deploy build logs domain hosting preview', desc: 'Deployments, Build-Logs, Domains und Projekte auf Vercel prüfen.', info: 'Eigene Vercel-OAuth-App (Client-ID) oder Vercel Access-Token eintragen.', link: 'https://vercel.com/account/tokens' },
    { id: 'netlify', name: 'Netlify', cat: 'dev', icon: 'deployed_code', auth: 'oauth', url: 'https://netlify-mcp.netlify.app/mcp', domain: 'netlify.com', keywords: 'netlify deploy hosting webseite build env', desc: 'Webseiten deployen, Builds verwalten und Umgebungsvariablen steuern.', info: 'Anmeldung über Netlify OAuth.', link: 'https://docs.netlify.com/build/build-with-ai/overview/' },
    { id: 'context7', name: 'Context7', cat: 'dev', icon: 'library_books', auth: 'none', url: 'https://mcp.context7.com/mcp', domain: 'context7.com', keywords: 'context7 docs dokumentation bibliothek library api referenz', desc: 'Aktuelle Dokumentation und Code-Beispiele zu Bibliotheken abrufen.', info: 'Direkt ohne Anmeldung nutzbar (optional mit API-Schlüssel).', link: 'https://context7.com/dashboard' },
    { id: 'deepwiki', name: 'DeepWiki', cat: 'dev', icon: 'menu_book', auth: 'none', url: 'https://mcp.deepwiki.com/mcp', domain: 'deepwiki.com', keywords: 'deepwiki wiki open source repo architektur erklaerung doku', desc: 'Fragen zu öffentlichen GitHub-Projekten beantworten und Dokus lesen.', info: 'Direkt ohne Anmeldung nutzbar.', link: 'https://docs.devin.ai/work-with-devin/deepwiki-mcp' },
    { id: 'semgrep', name: 'Semgrep', cat: 'ops', icon: 'security', auth: 'oauth', url: 'https://mcp.semgrep.ai/mcp', domain: 'semgrep.dev', keywords: 'semgrep sicherheit security scan schwachstelle code audit', desc: 'Code auf Sicherheitslücken und bekannte Schwachstellen prüfen.', info: 'Anmeldung über dein Semgrep-Konto oder API-Schlüssel.', link: 'https://semgrep.dev/docs/' },
    { id: 'circleci', name: 'CircleCI', cat: 'ops', icon: 'autorenew', auth: 'oauth', app: true, url: 'https://mcp.circleci.com/mcp', domain: 'circleci.com', keywords: 'circleci pipeline ci cd build test workflow', desc: 'CI/CD-Pipelines einsehen, fehlgeschlagene Tests analysieren und Builds starten.', info: 'CircleCI Personal API Token oder eigene OAuth Client-ID.', link: 'https://app.circleci.com/settings/user/tokens' },

    // Produktivität & Doku
    { id: 'google-drive', name: 'Google Drive', cat: 'prod', icon: 'add_to_drive', auth: 'oauth', native: 'gdrive', url: 'https://www.googleapis.com/drive/v3', domain: 'drive.google.com', special: 'gdrive', keywords: 'google drive gdrive datei ordner dokument google docs sheets slides cloud speicher pdf suchen lesen erstellen', desc: 'Dateien, Ordner, Google Docs und Tabellen direkt in deinem Google Drive durchsuchen, lesen und erstellen.', info: 'Direkte Google-Anmeldung im Browser mit Drive-Freigabe.', link: 'https://drive.google.com' },
    { id: 'notion', name: 'Notion', cat: 'prod', icon: 'article', auth: 'oauth', url: 'https://mcp.notion.com/mcp', domain: 'notion.so', keywords: 'notion seite notiz datenbank wiki docs wissensbasis', desc: 'Seiten, Datenbanken und Wissensbasen in Notion durchsuchen und bearbeiten.', info: 'Offizielle Notion-OAuth-Verbindung per Anmeldefenster.', link: 'https://developers.notion.com/docs/mcp' },
    { id: 'atlassian', name: 'Atlassian (Jira & Confluence)', cat: 'prod', icon: 'task_alt', auth: 'oauth', url: 'https://mcp.atlassian.com/v1/mcp', domain: 'atlassian.com', special: 'tasks', keywords: 'atlassian jira confluence ticket vorgang sprint wiki board', desc: 'Jira-Vorgänge und Confluence-Seiten suchen, erstellen und kommentieren.', info: 'Anmeldung mit deinem Atlassian-Konto.', link: 'https://support.atlassian.com/rovo/docs/getting-started-with-the-atlassian-remote-mcp-server/' },
    { id: 'asana', name: 'Asana', cat: 'prod', icon: 'checklist', auth: 'oauth', app: true, url: 'https://mcp.asana.com/v2/mcp', domain: 'asana.com', special: 'tasks', keywords: 'asana aufgabe task projekt deadline team', desc: 'Aufgaben, Projekte, Fälligkeiten und Team-Kommentare in Asana verwalten.', info: 'Eigene Asana OAuth-App (Client-ID) oder Personal Access Token.', link: 'https://app.asana.com/0/my-apps' },
    { id: 'monday', name: 'monday.com', cat: 'prod', icon: 'view_kanban', auth: 'oauth', url: 'https://mcp.monday.com/mcp', domain: 'monday.com', special: 'tasks', keywords: 'monday board item projekt status kanban aufgabe', desc: 'Boards, Items und Workflows in monday.com lesen und aktualisieren.', info: 'Anmeldung über monday.com OAuth.', link: 'https://developer.monday.com/' },
    { id: 'todoist', name: 'Todoist', cat: 'prod', icon: 'check_circle', auth: 'oauth', url: 'https://ai.todoist.net/mcp', domain: 'todoist.com', special: 'tasks', keywords: 'todoist todo aufgabe liste erinnerung erledigen abhaken hausaufgabe', desc: 'Aufgaben planen, Listen organisieren und Erinnerungen abhaken.', info: 'Anmeldung über dein Todoist-Konto.', link: 'https://todoist.com' },
    { id: 'clickup', name: 'ClickUp', cat: 'prod', icon: 'view_timeline', auth: 'oauth', url: 'https://mcp.clickup.com/mcp', domain: 'clickup.com', special: 'tasks', keywords: 'clickup space liste aufgabe task zeit projekt', desc: 'Spaces, Listen, Aufgaben und Zeiterfassung in ClickUp ansteuern.', info: 'OAuth-Anmeldung über ClickUp.', link: 'https://developer.clickup.com/' },
    { id: 'zapier', name: 'Zapier', cat: 'prod', icon: 'bolt', auth: 'oauth', url: 'https://mcp.zapier.com/api/mcp/mcp', domain: 'zapier.com', keywords: 'zapier automatisierung zap workflow trigger aktion', desc: 'Tausende Apps über deine freigegebenen Zapier-Aktionen automatisieren.', info: 'OAuth-Login über mcp.zapier.com.', link: 'https://zapier.com/mcp' },
    { id: 'make', name: 'Make', cat: 'prod', icon: 'account_tree', auth: 'key', url: 'https://mcp.make.com/mcp', domain: 'make.com', keywords: 'make integromat szenario automatisierung workflow', desc: 'Make-Szenarien als Werkzeuge ausführen und Automatisierungen auslösen.', info: 'MCP-Token aus deinem Make-Profil.', link: 'https://www.make.com/en/help/ai-tools/make-mcp-server' },

    // Kommunikation & Kalender
    { id: 'slack', name: 'Slack', cat: 'comm', icon: 'forum', auth: 'oauth', app: true, url: 'https://mcp.slack.com/mcp', domain: 'slack.com', keywords: 'slack kanal channel nachricht chat team dm posten', desc: 'Kanäle lesen, Nachrichten suchen und Updates in Slack posten.', info: 'OAuth über eigene Slack-App (Client-ID) oder Bot-Token.', link: 'https://api.slack.com/apps' },
    { id: 'intercom', name: 'Intercom', cat: 'biz', icon: 'support_agent', auth: 'oauth', app: true, url: 'https://mcp.intercom.com/mcp', domain: 'intercom.com', keywords: 'intercom support kundenanfrage ticket hilfe chat', desc: 'Kundenanfragen, Kontakte und Hilfeartikel in Intercom durchsuchen.', info: 'Intercom Access-Token oder eigene OAuth Client-ID.', link: 'https://developers.intercom.com/' },
    { id: 'hubspot', name: 'HubSpot', cat: 'biz', icon: 'handshake', auth: 'oauth', app: true, url: 'https://mcp.hubspot.com', domain: 'hubspot.com', keywords: 'hubspot crm kontakt deal kunde unternehmen vertrieb', desc: 'Kontakte, Deals, Unternehmen und Notizen im HubSpot CRM abrufen.', info: 'Eigene HubSpot-App (Client-ID) oder Private-App-Token.', link: 'https://developers.hubspot.com/' },
    { id: 'box', name: 'Box', cat: 'prod', icon: 'inventory_2', auth: 'oauth', app: true, url: 'https://mcp.box.com/', domain: 'box.com', keywords: 'box datei ordner dokument cloud speicher', desc: 'Dokumente, Ordner und freigegebene Dateien in Box suchen und lesen.', info: 'Eigene Box OAuth-App (Client-ID) oder Developer-Token.', link: 'https://developer.box.com/' },
    { id: 'calcom', name: 'Cal.com', cat: 'comm', icon: 'calendar_month', auth: 'key', url: 'https://mcp.cal.com/mcp', domain: 'cal.com', special: 'calendar', keywords: 'cal calcom termin kalender buchung meeting verfuegbarkeit uhrzeit', desc: 'Termine, Verfügbarkeiten und Buchungen über Cal.com verwalten.', info: 'API-Schlüssel aus deinen Cal.com-Einstellungen.', link: 'https://app.cal.com/settings/developer/api-keys' },
    { id: 'calendly', name: 'Calendly', cat: 'comm', icon: 'event', auth: 'oauth', url: 'https://mcp.calendly.com/', domain: 'calendly.com', special: 'calendar', keywords: 'calendly termin kalender meeting link buchung event', desc: 'Meeting-Links, gebuchte Termine und Event-Typen einsehen.', info: 'OAuth-Anmeldung mit Calendly.', link: 'https://developer.calendly.com/' },

    // Daten & Cloud
    { id: 'supabase', name: 'Supabase', cat: 'data', icon: 'database', auth: 'oauth', url: 'https://mcp.supabase.com/mcp', domain: 'supabase.com', keywords: 'supabase postgres datenbank sql tabelle auth edge function', desc: 'Datenbanken, Tabellen, Edge Functions und SQL-Abfragen steuern.', info: 'Offizielle OAuth-2.1-Anmeldung über Supabase.', link: 'https://supabase.com/docs/guides/getting-started/mcp' },
    { id: 'neon', name: 'Neon Postgres', cat: 'data', icon: 'storage', auth: 'oauth', url: 'https://mcp.neon.tech/mcp', domain: 'neon.tech', keywords: 'neon postgres postgresql sql branch schema datenbank', desc: 'Postgres-Branches anlegen, Schemas prüfen und SQL ausführen.', info: 'OAuth-Login über dein Neon-Konto.', link: 'https://neon.tech/docs/ai/neon-mcp-server' },
    { id: 'cloudflare', name: 'Cloudflare Docs', cat: 'data', icon: 'cloud', auth: 'none', url: 'https://docs.mcp.cloudflare.com/mcp', domain: 'cloudflare.com', keywords: 'cloudflare workers pages r2 d1 dns dokumentation', desc: 'Cloudflare-Dokumentation zu Workers, R2, D1 und Pages durchsuchen.', info: 'Direkt ohne Anmeldung nutzbar.', link: 'https://developers.cloudflare.com/' },
    { id: 'prisma', name: 'Prisma Postgres', cat: 'data', icon: 'table_chart', auth: 'oauth', url: 'https://mcp.prisma.io/mcp', domain: 'prisma.io', keywords: 'prisma orm postgres schema migration backup datenbank', desc: 'Prisma-Datenbanken erstellen, verwalten und Backups prüfen.', info: 'Anmeldung über Prisma OAuth.', link: 'https://www.prisma.io/docs/postgres/integrations/mcp-server' },
    { id: 'posthog', name: 'PostHog', cat: 'data', icon: 'insights', auth: 'oauth', url: 'https://mcp.posthog.com/mcp', domain: 'posthog.com', keywords: 'posthog analytics feature flag insight funnel metrik', desc: 'Produktanalysen, Feature-Flags, Fehler und Insights in PostHog lesen.', info: 'OAuth-Anmeldung bei PostHog.', link: 'https://posthog.com/docs/model-context-protocol' },
    { id: 'grafana', name: 'Grafana', cat: 'ops', icon: 'monitoring', auth: 'key', url: 'https://mcp.grafana.com/mcp', domain: 'grafana.com', keywords: 'grafana dashboard metrik logs alarm prometheus monitoring', desc: 'Dashboards, Metriken, Logs und Alarme aus Grafana abrufen.', info: 'Service-Account-Token von Grafana.', link: 'https://grafana.com/docs/grafana/latest/administration/service-accounts/' },
    { id: 'huggingface', name: 'Hugging Face', cat: 'ai', icon: 'psychology', auth: 'none', url: 'https://huggingface.co/mcp', domain: 'huggingface.co', keywords: 'huggingface hf ki modell dataset paper space transformers', desc: 'KI-Modelle, Datasets, Papers und Spaces auf Hugging Face suchen.', info: 'Direkt ohne Anmeldung nutzbar.', link: 'https://huggingface.co/settings/tokens' },

    // Design & Medien
    { id: 'figma', name: 'Figma', cat: 'design', icon: 'design_services', auth: 'oauth', url: 'https://mcp.figma.com/mcp', domain: 'figma.com', special: 'design', keywords: 'figma design frame komponente ui ux farbe token mockup layout', desc: 'Figma-Designs, Frames, Variablen und Komponenten für Code auslesen.', info: 'Persönlicher Figma-Token (PAT) oder eigene OAuth Client-ID.', link: 'https://www.figma.com/developers/api#access-tokens' },
    { id: 'canva', name: 'Canva', cat: 'design', icon: 'palette', auth: 'oauth', url: 'https://mcp.canva.com/mcp', domain: 'canva.com', special: 'design', keywords: 'canva vorlage grafik poster praesentation design social media', desc: 'Canva-Vorlagen suchen, Designs erstellen und Inhalte exportieren.', info: 'Eigene Canva Connect-App (Client-ID + Callback-URL) oder Token.', link: 'https://www.canva.com/developers/' },
    { id: 'miro', name: 'Miro', cat: 'design', icon: 'dashboard_customize', auth: 'oauth', url: 'https://mcp.miro.com/', domain: 'miro.com', special: 'design', keywords: 'miro whiteboard diagramm mindmap sticky note board', desc: 'Whiteboards, Diagramme, Notizen und Karten auf Miro-Boards bearbeiten.', info: 'OAuth-Anmeldung über Miro.', link: 'https://developers.miro.com/' },
    { id: 'webflow', name: 'Webflow', cat: 'design', icon: 'web', auth: 'oauth', url: 'https://mcp.webflow.com/mcp', domain: 'webflow.com', special: 'design', keywords: 'webflow cms webseite seite komponente landingpage', desc: 'CMS-Einträge, Seiten und Komponenten in Webflow verwalten.', info: 'Anmeldung über Webflow OAuth.', link: 'https://developers.webflow.com/' },

    // Web, Suche & Finanzen
    { id: 'stripe', name: 'Stripe', cat: 'web', icon: 'payments', auth: 'oauth', url: 'https://mcp.stripe.com', domain: 'stripe.com', special: 'payments', keywords: 'stripe zahlung rechnung invoice kunde abo subscription umsatz payment', desc: 'Produkte, Zahlungen, Kunden, Rechnungen und Abos in Stripe einsehen.', info: 'Offizielle Stripe-OAuth-Anmeldung.', link: 'https://docs.stripe.com/mcp' },
    { id: 'paypal', name: 'PayPal', cat: 'web', icon: 'account_balance_wallet', auth: 'oauth', url: 'https://mcp.paypal.com/mcp', domain: 'paypal.com', special: 'payments', keywords: 'paypal zahlung rechnung bestellung transaktion geld ueberweisung', desc: 'Rechnungen, Bestellungen, Zahlungslinks und Transaktionen verwalten.', info: 'OAuth-Anmeldung über PayPal.', link: 'https://mcp.paypal.com/' },
    { id: 'square', name: 'Square', cat: 'web', icon: 'point_of_sale', auth: 'oauth', app: true, url: 'https://mcp.squareup.com/sse', domain: 'squareup.com', special: 'payments', keywords: 'square kasse katalog bestellung zahlung pos rechnung', desc: 'Kataloge, Bestellungen und Zahlungen über Square steuern.', info: 'Eigene Square OAuth Client-ID oder Access-Token.', link: 'https://developer.squareup.com/docs/mcp' },
    { id: 'firecrawl', name: 'Firecrawl', cat: 'web', icon: 'travel_explore', auth: 'key', url: 'https://mcp.firecrawl.dev/mcp', domain: 'firecrawl.dev', keywords: 'firecrawl crawl scrape webseite markdown extrahieren', desc: 'Webseiten sauber auslesen, crawlen und als Markdown für Coden laden.', info: 'API-Schlüssel von firecrawl.dev.', link: 'https://www.firecrawl.dev/app/api-keys' },
    { id: 'exa', name: 'Exa Search', cat: 'web', icon: 'search', auth: 'none', url: 'https://mcp.exa.ai/mcp', domain: 'exa.ai', keywords: 'exa suche recherche web echtzeit quellen', desc: 'Präzise Echtzeit-Websuche und Recherche für aktuelle Informationen.', info: 'Direkt ohne Anmeldung nutzbar.', link: 'https://dashboard.exa.ai/api-keys' }
];

// Kompakte Definition der weiteren 160 kuratierten Konnektoren (gesamt exakt 200 Konnektoren!)
// Format: [id, name, cat, icon, auth, url, domain, desc, keywords, link?, special?]
// auth: 'oauth' | 'key' | 'none' | 'custom' (custom = eigene Instanz-/Workspace-URL im Verbindungsfenster)
const EXTENDED_ROWS = [
    // --- Entwicklung (dev) ---
    ['bitbucket', 'Bitbucket', 'dev', 'code', 'oauth', 'https://mcp.atlassian.com/v1/mcp', 'bitbucket.org', 'Repositories, Pull Requests und Pipelines in Bitbucket steuern.', 'bitbucket git repo pr pipeline code', 'https://bitbucket.org', 'github'],
    ['gitea', 'Gitea', 'dev', 'code', 'custom', 'https://gitea.example.com/mcp', 'gitea.com', 'Selbstgehostete Gitea-Repositories, Issues und Branches verwalten.', 'gitea git repo issue selfhosted', 'https://docs.gitea.com', 'github'],
    ['forgejo', 'Forgejo', 'dev', 'code', 'custom', 'https://forgejo.example.com/mcp', 'forgejo.org', 'Open-Source-Git-Server Forgejo mit Issues und PRs verbinden.', 'forgejo git repo pr', 'https://forgejo.org', 'github'],
    ['codeberg', 'Codeberg', 'dev', 'code', 'custom', 'https://codeberg.org/mcp', 'codeberg.org', 'Freie Git-Projekte und Issues auf Codeberg lesen und pflegen.', 'codeberg git repo open source', 'https://codeberg.org', 'github'],
    ['azure-devops', 'Azure DevOps', 'dev', 'terminal', 'custom', 'https://dev.azure.com/ORG/_apis/mcp', 'dev.azure.com', 'Azure Repos, Boards, Work Items und Build-Pipelines anbinden.', 'azure devops repo board ticket pipeline', 'https://learn.microsoft.com/azure/devops', 'tasks'],
    ['render', 'Render', 'dev', 'cloud_upload', 'oauth', 'https://mcp.render.com/mcp', 'render.com', 'Web-Services, Cronjobs, Postgres und Logs auf Render prüfen.', 'render hosting deploy logs service', 'https://render.com/docs/mcp-server'],
    ['railway', 'Railway', 'dev', 'train', 'key', 'https://mcp.railway.com/mcp', 'railway.com', 'Deployments, Dienste, Variablen und Logs in Railway steuern.', 'railway deploy hosting container logs', 'https://docs.railway.com'],
    ['flyio', 'Fly.io', 'dev', 'flight_takeoff', 'custom', 'https://api.machines.dev/mcp', 'fly.io', 'Globale Fly-Machines, Volumes und App-Deployments verwalten.', 'flyio fly machines deploy hosting', 'https://fly.io/docs'],
    ['heroku', 'Heroku', 'dev', 'cloud_done', 'key', 'https://mcp.heroku.com/mcp', 'heroku.com', 'Dynos, Add-ons, Releases und Logs deiner Heroku-Apps prüfen.', 'heroku dyno deploy logs', 'https://devcenter.heroku.com'],
    ['replit', 'Replit', 'dev', 'code_blocks', 'custom', 'https://replit.com/mcp', 'replit.com', 'Repls, Projekte und Cloud-Deployments in Replit einsehen.', 'replit code ide projekt', 'https://docs.replit.com'],
    ['codesandbox', 'CodeSandbox', 'dev', 'deployed_code', 'custom', 'https://codesandbox.io/mcp', 'codesandbox.io', 'Sandboxes, Devboxes und Live-Vorschauen direkt abrufen.', 'codesandbox sandbox preview code', 'https://codesandbox.io/docs'],
    ['stackblitz', 'StackBlitz', 'dev', 'bolt', 'custom', 'https://stackblitz.com/mcp', 'stackblitz.com', 'WebContainer-Projekte und Live-Code-Demos verwalten.', 'stackblitz webcontainer code', 'https://developer.stackblitz.com'],
    ['npm-registry', 'npm Registry', 'dev', 'package_2', 'none', 'https://registry.npmjs.org', 'npmjs.com', 'npm-Pakete, Versionen, Abhängigkeiten und Downloads prüfen.', 'npm package paket node javascript version', 'https://docs.npmjs.com'],
    ['pypi', 'PyPI', 'dev', 'package_2', 'custom', 'https://pypi.org/mcp', 'pypi.org', 'Python-Pakete, Releases und Metadaten auf PyPI nachschlagen.', 'pypi python pip paket modul', 'https://pypi.org'],
    ['docker-hub', 'Docker Hub', 'dev', 'view_in_ar', 'key', 'https://mcp.docker.com/mcp', 'hub.docker.com', 'Container-Images, Tags, Sicherheitsberichte und Repos prüfen.', 'docker container image tag hub', 'https://docs.docker.com/ai/mcp-catalog-and-toolkit/'],
    ['postman', 'Postman', 'dev', 'api', 'key', 'https://mcp.postman.com/mcp', 'postman.com', 'API-Collections, Umgebungen, Requests und Tests ausführen.', 'postman api collection rest request test', 'https://learning.postman.com'],
    ['swaggerhub', 'SwaggerHub', 'dev', 'schema', 'custom', 'https://api.swaggerhub.com/mcp', 'swagger.io', 'OpenAPI-Spezifikationen und REST-Schnittstellen durchsuchen.', 'swagger openapi api spec rest', 'https://swagger.io'],
    ['apollo-graphql', 'Apollo GraphQL', 'dev', 'hub', 'custom', 'https://mcp.apollographql.com/mcp', 'apollographql.com', 'GraphQL-Schemas, Supergraphs und Abfragen inspizieren.', 'apollo graphql schema query', 'https://www.apollographql.com/docs'],
    ['storybook', 'Storybook', 'dev', 'auto_stories', 'custom', 'https://storybook.example.com/mcp', 'storybook.js.org', 'UI-Komponenten, Stories und Design-Varianten nachschlagen.', 'storybook ui komponente docs', 'https://storybook.js.org/docs'],
    ['playwright-mcp', 'Playwright Cloud', 'dev', 'smart_toy', 'custom', 'https://playwright.example.com/mcp', 'playwright.dev', 'Browser-Automatisierung und End-to-End-Tests steuern.', 'playwright browser e2e test automation', 'https://playwright.dev'],
    ['browserbase', 'Browserbase', 'dev', 'public', 'key', 'https://mcp.browserbase.com/mcp', 'browserbase.com', 'Headless-Cloud-Browser für Web-Automatisierung und Tests nutzen.', 'browserbase headless browser automation', 'https://docs.browserbase.com'],
    ['e2b', 'E2B Sandbox', 'dev', 'terminal', 'key', 'https://mcp.e2b.dev/mcp', 'e2b.dev', 'Sichere Cloud-Code-Sandboxen für Python, Node und Shell starten.', 'e2b sandbox code ausfuehren python shell', 'https://e2b.dev/docs'],
    ['cursor-docs', 'Learn Microsoft Docs', 'dev', 'menu_book', 'none', 'https://learn.microsoft.com/api/mcp', 'learn.microsoft.com', 'Offizielle Microsoft-, Azure-, TypeScript- und .NET-Doku durchsuchen.', 'microsoft learn docs azure dotnet typescript csharp', 'https://learn.microsoft.com'],
    ['aws-docs', 'AWS Knowledge', 'dev', 'cloud', 'none', 'https://knowledge-mcp.global.api.aws', 'aws.amazon.com', 'AWS-Dokumentation, Architektur-Guides und Best Practices abrufen.', 'aws amazon cloud lambda s3 ec2 doku', 'https://docs.aws.amazon.com'],
    ['nextjs-docs', 'Next.js & React Docs', 'dev', 'integration_instructions', 'none', 'https://gitmcp.io/vercel/next.js', 'nextjs.org', 'App-Router, Server Actions und React-Patterns direkt prüfen.', 'nextjs react router frontend doku', 'https://nextjs.org/docs'],
    ['svelte-docs', 'Svelte Docs', 'dev', 'code', 'none', 'https://mcp.svelte.dev/mcp', 'svelte.dev', 'Svelte 5 Runes, SvelteKit-Routing und offizielle Guides nachschlagen.', 'svelte sveltekit runes frontend framework doku', 'https://svelte.dev/docs'],
    ['astro-docs', 'Astro Docs', 'dev', 'rocket_launch', 'none', 'https://mcp.docs.astro.build/mcp', 'astro.build', 'Astro-Islands, Content Collections und SSG-Guides abrufen.', 'astro framework static site frontend doku', 'https://docs.astro.build'],
    ['expo', 'Expo', 'dev', 'smartphone', 'oauth', 'https://mcp.expo.dev/mcp', 'expo.dev', 'React-Native-Builds, EAS-Updates und App-Konfiguration steuern.', 'expo react native ios android app build', 'https://docs.expo.dev'],
    ['unity-cloud', 'Unity Cloud', 'dev', 'sports_esports', 'custom', 'https://cloud.unity.com/mcp', 'unity.com', 'Unity-Builds, Assets und Spielprojekte einsehen.', 'unity game spiel 3d build asset', 'https://docs.unity.com'],
    ['godot-docs', 'Godot Engine', 'dev', 'sports_esports', 'custom', 'https://docs.godotengine.org/mcp', 'godotengine.org', 'GDScript-Referenz, Nodes und Godot-Szenen nachschlagen.', 'godot gdscript spiel game engine', 'https://docs.godotengine.org'],
    ['jetbrains-space', 'JetBrains Space', 'dev', 'developer_board', 'custom', 'https://space.example.com/mcp', 'jetbrains.com', 'Code-Reviews, Issues und Automations in JetBrains Space.', 'jetbrains space ide code review', 'https://www.jetbrains.com/space/'],
    ['sourcegraph', 'Sourcegraph', 'dev', 'manage_search', 'custom', 'https://sourcegraph.com/.api/mcp', 'sourcegraph.com', 'Semantische Code-Suche über große Codebasen und Repos.', 'sourcegraph code suche symbol repo', 'https://sourcegraph.com/docs'],

    // --- Produktivität (prod) ---
    ['google-docs', 'Google Docs', 'prod', 'description', 'custom', 'https://docs.mcp.example.com/mcp', 'docs.google.com', 'Dokumente lesen, entwerfen, strukturieren und kommentieren.', 'google docs text dokument schreiben aufsatz', 'https://developers.google.com/docs'],
    ['google-sheets', 'Google Sheets', 'prod', 'table_view', 'custom', 'https://sheets.mcp.example.com/mcp', 'sheets.google.com', 'Tabellenkalkulationen auslesen, Formeln prüfen und Zeilen ergänzen.', 'google sheets tabelle excel kalkulation zellen', 'https://developers.google.com/sheets'],
    ['google-slides', 'Google Slides', 'prod', 'slideshow', 'custom', 'https://slides.mcp.example.com/mcp', 'slides.google.com', 'Präsentationsfolien erstellen, gliedern und Inhalte aktualisieren.', 'google slides praesentation folien referat', 'https://developers.google.com/slides'],
    ['microsoft-365', 'Microsoft 365', 'prod', 'work', 'custom', 'https://graph.microsoft.com/mcp', 'office.com', 'Word, Excel, PowerPoint und OneDrive-Dateien im Blick behalten.', 'microsoft office word excel powerpoint onedrive', 'https://learn.microsoft.com/graph'],
    ['onedrive', 'OneDrive', 'prod', 'cloud_queue', 'custom', 'https://onedrive.mcp.example.com/mcp', 'onedrive.live.com', 'Ordner, Schuldateien und Dokumente in OneDrive durchsuchen.', 'onedrive datei cloud microsoft', 'https://learn.microsoft.com/onedrive'],
    ['dropbox', 'Dropbox', 'prod', 'folder_shared', 'custom', 'https://mcp.dropbox.com/mcp', 'dropbox.com', 'Dateien, Freigaben und Paper-Notizen in Dropbox verwalten.', 'dropbox datei ordner speicher teilen', 'https://www.dropbox.com/developers'],
    ['obsidian', 'Obsidian', 'prod', 'hub', 'custom', 'https://obsidian.example.com/mcp', 'obsidian.md', 'Markdown-Vault, Backlinks und persönliche Notizen durchsuchen.', 'obsidian notizen markdown vault zettelkasten', 'https://obsidian.md'],
    ['coda', 'Coda', 'prod', 'article', 'key', 'https://coda.io/apis/mcp/v1', 'coda.io', 'Coda-Docs, Tabellen, Formeln und Projekt-Hubs bearbeiten.', 'coda doc tabelle wiki notiz', 'https://coda.io/developers'],
    ['airtable', 'Airtable', 'prod', 'grid_on', 'oauth', 'https://mcp.airtable.com/mcp', 'airtable.com', 'Bases, Tabellen, Ansichten und Datensätze in Airtable abfragen.', 'airtable base tabelle datenbank rekord', 'https://airtable.com/developers'],
    ['trello', 'Trello', 'prod', 'view_kanban', 'key', 'https://mcp.trello.com/mcp', 'trello.com', 'Kanban-Boards, Listen und Karten in Trello organisieren.', 'trello kanban board karte liste aufgabe', 'https://developer.atlassian.com/cloud/trello/', 'tasks'],
    ['basecamp', 'Basecamp', 'prod', 'camping', 'custom', 'https://basecamp.example.com/mcp', 'basecamp.com', 'Projekt-To-dos, Zeitpläne und Team-Check-ins in Basecamp.', 'basecamp projekt todo liste team', 'https://github.com/basecamp/bc3-api', 'tasks'],
    ['wrike', 'Wrike', 'prod', 'assignment', 'custom', 'https://www.wrike.com/mcp', 'wrike.com', 'Projektpläne, Aufgaben und Abhängigkeiten in Wrike pflegen.', 'wrike projekt aufgabe zeitplan', 'https://developers.wrike.com', 'tasks'],
    ['smartsheet', 'Smartsheet', 'prod', 'table_chart', 'custom', 'https://api.smartsheet.com/mcp', 'smartsheet.com', 'Projekt-Sheets, Meilensteine und Berichte aktualisieren.', 'smartsheet sheet projekt tabelle', 'https://developers.smartsheet.com', 'tasks'],
    ['shortcut', 'Shortcut', 'prod', 'bolt', 'key', 'https://mcp.shortcut.com/mcp', 'shortcut.com', 'Stories, Epics und Sprints in Shortcut verwalten.', 'shortcut story epic sprint ticket', 'https://developer.shortcut.com', 'tasks'],
    ['height', 'Height', 'prod', 'checklist', 'custom', 'https://api.height.app/mcp', 'height.app', 'Aufgaben, Listen und Produkt-Roadmaps in Height steuern.', 'height task aufgabe liste roadmap', 'https://height.app', 'tasks'],
    ['ticktick', 'TickTick', 'prod', 'check_box', 'custom', 'https://api.ticktick.com/mcp', 'ticktick.com', 'To-dos, Gewohnheiten und Lern-Erinnerungen in TickTick.', 'ticktick todo aufgabe erinnerung habit', 'https://developer.ticktick.com', 'tasks'],
    ['things', 'Things', 'prod', 'done_all', 'custom', 'https://things.example.com/mcp', 'culturedcode.com', 'Tagesaufgaben, Projekte und Checklisten in Things pflegen.', 'things todo aufgabe checklisten', 'https://culturedcode.com/things/', 'tasks'],
    ['evernote', 'Evernote', 'prod', 'note_alt', 'custom', 'https://evernote.example.com/mcp', 'evernote.com', 'Notizbücher, Web-Clips und Mitschriften durchsuchen.', 'evernote notiz notizbuch mitschrift', 'https://dev.evernote.com'],
    ['onenote', 'Microsoft OneNote', 'prod', 'menu_book', 'custom', 'https://onenote.mcp.example.com/mcp', 'onenote.com', 'Schul-Notizbücher, Abschnitte und Seiten aus OneNote lesen.', 'onenote notizbuch heft schule seite', 'https://learn.microsoft.com/graph/onenote-concept-overview'],
    ['craft', 'Craft Docs', 'prod', 'edit_note', 'custom', 'https://craft.do/mcp', 'craft.do', 'Schöne Dokumente, Tagesnotizen und strukturierte Seiten in Craft.', 'craft docs notiz dokument', 'https://www.craft.do'],
    ['roam', 'Roam Research', 'prod', 'account_tree', 'custom', 'https://roamresearch.com/mcp', 'roamresearch.com', 'Vernetzte Notizen und Daily Notes in Roam durchsuchen.', 'roam notizen graph wissen', 'https://roamresearch.com'],
    ['logseq', 'Logseq', 'prod', 'schema', 'custom', 'https://logseq.example.com/mcp', 'logseq.com', 'Lokale Outliner-Notizen und Wissensgraphen abfragen.', 'logseq notizen outliner wissen', 'https://logseq.com'],
    ['n8n', 'n8n', 'prod', 'hub', 'custom', 'https://n8n.example.com/mcp', 'n8n.io', 'Eigene n8n-Workflows und Automatisierungen direkt auslösen.', 'n8n workflow automation trigger', 'https://docs.n8n.io'],
    ['ifttt', 'IFTTT', 'prod', 'sync_alt', 'custom', 'https://ifttt.com/mcp', 'ifttt.com', 'Applets und Smart-Home-/App-Trigger über IFTTT ausführen.', 'ifttt applet automation trigger', 'https://ifttt.com/developers'],
    ['pipedream', 'Pipedream', 'prod', 'polyline', 'oauth', 'https://remote.mcp.pipedream.net', 'pipedream.com', 'Über 2.000 APIs und Workflows über Pipedream-MCP ansteuern.', 'pipedream workflow api automation', 'https://pipedream.com/docs'],
    ['raycast', 'Raycast', 'prod', 'keyboard_command_key', 'custom', 'https://raycast.example.com/mcp', 'raycast.com', 'Snippets, Quicklinks und Produktivitäts-Aktionen anbinden.', 'raycast snippet shortcut aktion', 'https://developers.raycast.com'],
    ['toggl', 'Toggl Track', 'prod', 'timer', 'key', 'https://mcp.toggl.com/mcp', 'toggl.com', 'Arbeits- und Lernzeiten erfassen und Zeitberichte auswerten.', 'toggl zeit zeiterfassung timer bericht', 'https://developers.track.toggl.com'],
    ['clockify', 'Clockify', 'prod', 'schedule', 'custom', 'https://api.clockify.me/mcp', 'clockify.me', 'Stundenzettel, Projekte und Zeiteinträge in Clockify prüfen.', 'clockify zeit stunden projekt timer', 'https://docs.clockify.me'],
    ['docusign', 'DocuSign', 'prod', 'draw', 'oauth', 'https://mcp.docusign.com/mcp', 'docusign.com', 'Verträge, Umschläge und Signatur-Status in DocuSign einsehen.', 'docusign vertrag unterschrift signatur dokument', 'https://developers.docusign.com'],

    // --- Kommunikation & Kalender (comm) ---
    ['google-calendar', 'Google Kalender', 'comm', 'calendar_month', 'custom', 'https://calendar.mcp.example.com/mcp', 'calendar.google.com', 'Termine prüfen, freie Zeiten finden und Events erstellen.', 'google kalender calendar termin event meeting uhrzeit morgen heute', 'https://developers.google.com/calendar', 'calendar'],
    ['outlook-calendar', 'Outlook Kalender', 'comm', 'event_available', 'custom', 'https://outlook.mcp.example.com/mcp', 'outlook.com', 'Microsoft-Kalender, Einladungen und Raum-Buchungen steuern.', 'outlook kalender termin meeting microsoft', 'https://learn.microsoft.com/graph/outlook-calendar-concept-overview', 'calendar'],
    ['gmail', 'Gmail', 'comm', 'mail', 'custom', 'https://gmail.mcp.example.com/mcp', 'mail.google.com', 'E-Mails suchen, zusammenfassen und Entwürfe in Gmail vorbereiten.', 'gmail email mail posteingang nachricht antworten', 'https://developers.google.com/gmail'],
    ['outlook-mail', 'Outlook Mail', 'comm', 'mark_email_read', 'custom', 'https://outlook-mail.mcp.example.com/mcp', 'outlook.live.com', 'Posteingang lesen, sortieren und Antworten entwerfen.', 'outlook mail email posteingang microsoft', 'https://learn.microsoft.com/graph/outlook-mail-concept-overview'],
    ['discord', 'Discord', 'comm', 'headset_mic', 'custom', 'https://discord.mcp.example.com/mcp', 'discord.com', 'Server-Kanäle lesen, Nachrichten suchen und Ankündigungen senden.', 'discord server kanal chat nachricht bot', 'https://discord.com/developers/docs'],
    ['microsoft-teams', 'Microsoft Teams', 'comm', 'groups', 'custom', 'https://teams.mcp.example.com/mcp', 'teams.microsoft.com', 'Team-Chats, Kanäle und Meeting-Zusammenfassungen abrufen.', 'teams microsoft chat kanal meeting klasse', 'https://learn.microsoft.com/microsoftteams'],
    ['telegram', 'Telegram', 'comm', 'send', 'custom', 'https://telegram.mcp.example.com/mcp', 'telegram.org', 'Telegram-Chats, Bot-Benachrichtigungen und Kanäle steuern.', 'telegram chat nachricht bot kanal', 'https://core.telegram.org/bots/api'],
    ['whatsapp-business', 'WhatsApp Business', 'comm', 'chat', 'custom', 'https://whatsapp.mcp.example.com/mcp', 'whatsapp.com', 'Kunden-Nachrichten und Vorlagen über WhatsApp Business verwalten.', 'whatsapp nachricht chat kunde', 'https://developers.facebook.com/docs/whatsapp'],
    ['zoom', 'Zoom', 'comm', 'videocam', 'oauth', 'https://mcp.zoom.us/mcp', 'zoom.us', 'Meetings planen, Aufzeichnungen und Transkripte abrufen.', 'zoom meeting video call termin transkript', 'https://developers.zoom.us', 'calendar'],
    ['google-meet', 'Google Meet', 'comm', 'video_call', 'custom', 'https://meet.mcp.example.com/mcp', 'meet.google.com', 'Meeting-Links, Teilnehmer und Besprechungsnotizen einsehen.', 'google meet videokonferenz call link', 'https://developers.google.com/meet', 'calendar'],
    ['webex', 'Cisco Webex', 'comm', 'duo', 'custom', 'https://webexapis.com/mcp', 'webex.com', 'Webex-Räume, Nachrichten und geplante Meetings verwalten.', 'webex meeting chat raum', 'https://developer.webex.com', 'calendar'],
    ['resend', 'Resend', 'comm', 'forward_to_inbox', 'key', 'https://mcp.resend.com/mcp', 'resend.com', 'Transaktions-E-Mails senden, Zustellstatus und Domains prüfen.', 'resend email senden mail api', 'https://resend.com/docs'],
    ['sendgrid', 'SendGrid', 'comm', 'outgoing_mail', 'key', 'https://mcp.sendgrid.com/mcp', 'sendgrid.com', 'E-Mail-Vorlagen, Versandstatistiken und Listen verwalten.', 'sendgrid email mail newsletter versand', 'https://docs.sendgrid.com'],
    ['postmark', 'Postmark', 'comm', 'mail_outline', 'custom', 'https://api.postmarkapp.com/mcp', 'postmarkapp.com', 'Schnelle Transaktions-Mails und Bounce-Logs überprüfen.', 'postmark email mail bounce', 'https://postmarkapp.com/developer'],
    ['twilio', 'Twilio', 'comm', 'sms', 'key', 'https://mcp.twilio.com/mcp', 'twilio.com', 'SMS, Sprachanrufe und Verifizierungs-Codes über Twilio steuern.', 'twilio sms telefon anruf nachricht', 'https://www.twilio.com/docs'],
    ['mattermost', 'Mattermost', 'comm', 'forum', 'custom', 'https://mattermost.example.com/mcp', 'mattermost.com', 'Selbstgehostete Team-Kanäle und Threads in Mattermost.', 'mattermost team chat kanal', 'https://developers.mattermost.com'],
    ['matrix', 'Matrix / Element', 'comm', 'chat_bubble', 'custom', 'https://matrix.example.com/mcp', 'element.io', 'Verschlüsselte Matrix-Räume und Nachrichten einbinden.', 'matrix element chat raum', 'https://matrix.org/docs'],
    ['loom', 'Loom', 'comm', 'video_library', 'custom', 'https://loom.com/mcp', 'loom.com', 'Bildschirm-Videos, Transkripte und Zusammenfassungen abrufen.', 'loom video aufnahme transkript erklaerung', 'https://dev.loom.com'],
    ['cron-calendar', 'Notion Calendar', 'comm', 'calendar_today', 'custom', 'https://calendar.notion.so/mcp', 'notion.so', 'Tagesplan, Zeitblöcke und Meetings in Notion Calendar prüfen.', 'notion calendar cron termin zeitblock', 'https://www.notion.so/product/calendar', 'calendar'],
    ['savvical', 'SavvyCal', 'comm', 'event_note', 'custom', 'https://api.savvycal.com/mcp', 'savvycal.com', 'Buchungslinks und Terminvorschläge über SavvyCal steuern.', 'savvycal termin kalender buchung', 'https://developers.savvycal.com', 'calendar'],

    // --- Daten & Cloud (data) ---
    ['firebase', 'Firebase', 'data', 'local_fire_department', 'custom', 'https://firebase.mcp.example.com/mcp', 'firebase.google.com', 'Firestore-Dokumente, Auth-Nutzer und Hosting-Deploys prüfen.', 'firebase firestore auth datenbank cloud', 'https://firebase.google.com/docs'],
    ['mongodb', 'MongoDB Atlas', 'data', 'database', 'key', 'https://mcp.mongodb.com/mcp', 'mongodb.com', 'Collections, Aggregationen und Indizes in MongoDB abfragen.', 'mongodb nosql datenbank collection dokument', 'https://www.mongodb.com/docs/mcp-server/'],
    ['planetscale', 'PlanetScale', 'data', 'storage', 'custom', 'https://api.planetscale.com/mcp', 'planetscale.com', 'Serverless MySQL-Branches, Schemas und Abfragen verwalten.', 'planetscale mysql datenbank sql branch', 'https://planetscale.com/docs'],
    ['turso', 'Turso (libSQL)', 'data', 'dns', 'key', 'https://mcp.turso.tech/mcp', 'turso.tech', 'Edge-SQLite-Datenbanken erstellen, abfragen und replizieren.', 'turso sqlite libsql sql datenbank', 'https://docs.turso.tech'],
    ['upstash', 'Upstash Redis', 'data', 'memory', 'key', 'https://mcp.upstash.com/mcp', 'upstash.com', 'Serverless Redis-Caches, Queues und Rate-Limits prüfen.', 'upstash redis cache queue kv', 'https://upstash.com/docs'],
    ['redis-cloud', 'Redis Cloud', 'data', 'bolt', 'custom', 'https://redis.mcp.example.com/mcp', 'redis.io', 'Key-Value-Speicher, Streams und Vektor-Indizes abfragen.', 'redis cache memory datenbank', 'https://redis.io/docs'],
    ['snowflake', 'Snowflake', 'data', 'ac_unit', 'custom', 'https://snowflake.example.com/mcp', 'snowflake.com', 'Data-Warehouse-Abfragen, Tabellen und Cortex-Analysen ausführen.', 'snowflake warehouse sql analytics daten', 'https://docs.snowflake.com'],
    ['bigquery', 'Google BigQuery', 'data', 'query_stats', 'custom', 'https://bigquery.mcp.example.com/mcp', 'cloud.google.com', 'Große Datasets und SQL-Analysen in BigQuery abfragen.', 'bigquery google cloud sql analytics daten', 'https://cloud.google.com/bigquery/docs'],
    ['databricks', 'Databricks', 'data', 'hub', 'custom', 'https://databricks.example.com/mcp', 'databricks.com', 'Lakehouse-Notebooks, SQL-Warehouses und Jobs steuern.', 'databricks spark sql lakehouse notebook', 'https://docs.databricks.com'],
    ['clickhouse', 'ClickHouse', 'data', 'speed', 'custom', 'https://clickhouse.example.com/mcp', 'clickhouse.com', 'Schnelle analytische SQL-Abfragen auf ClickHouse-Clustern.', 'clickhouse analytics sql olap daten', 'https://clickhouse.com/docs'],
    ['convex', 'Convex', 'data', 'sync', 'key', 'https://mcp.convex.dev/mcp', 'convex.dev', 'Echtzeit-Tabellen, Funktionen und Logs in Convex inspizieren.', 'convex realtime datenbank backend', 'https://docs.convex.dev'],
    ['appwrite', 'Appwrite', 'data', 'layers', 'custom', 'https://cloud.appwrite.io/mcp', 'appwrite.io', 'Datenbanken, Storage-Buckets und Functions in Appwrite.', 'appwrite backend datenbank auth storage', 'https://appwrite.io/docs'],
    ['pocketbase', 'PocketBase', 'data', 'inventory', 'custom', 'https://pocketbase.example.com/mcp', 'pocketbase.io', 'Eigene PocketBase-Collections und Nutzerdaten abfragen.', 'pocketbase sqlite backend collection', 'https://pocketbase.io/docs'],
    ['elasticsearch', 'Elasticsearch', 'data', 'manage_search', 'custom', 'https://elastic.example.com/mcp', 'elastic.co', 'Volltext-Indizes, Logs und Suchabfragen in Elastic ausführen.', 'elasticsearch elastic suche logs index', 'https://www.elastic.co/docs'],
    ['algolia', 'Algolia', 'data', 'search', 'key', 'https://mcp.algolia.com/mcp', 'algolia.com', 'Suchindizes, Rankings und Such-Analysen in Algolia pflegen.', 'algolia suche index ranking', 'https://www.algolia.com/doc/'],
    ['pinecone', 'Pinecone', 'data', 'scatter_plot', 'key', 'https://mcp.pinecone.io/mcp', 'pinecone.io', 'Vektor-Datenbanken und semantische Embeddings durchsuchen.', 'pinecone vektor embeddings rag datenbank', 'https://docs.pinecone.io'],
    ['qdrant', 'Qdrant', 'data', 'grain', 'custom', 'https://qdrant.example.com/mcp', 'qdrant.tech', 'Vektor-Collections und Ähnlichkeitssuche in Qdrant steuern.', 'qdrant vektor suche embeddings', 'https://qdrant.tech/documentation/'],
    ['weaviate', 'Weaviate', 'data', 'hub', 'custom', 'https://weaviate.example.com/mcp', 'weaviate.io', 'Hybride Vektor- und Objektsuche in Weaviate ausführen.', 'weaviate vektor suche rag', 'https://weaviate.io/developers/weaviate'],
    ['mixpanel', 'Mixpanel', 'data', 'bar_chart', 'oauth', 'https://mcp.mixpanel.com/mcp', 'mixpanel.com', 'Nutzer-Funnels, Retention und Event-Analysen abfragen.', 'mixpanel analytics funnel retention events', 'https://docs.mixpanel.com'],
    ['amplitude', 'Amplitude', 'data', 'show_chart', 'oauth', 'https://mcp.amplitude.com/mcp', 'amplitude.com', 'Produkt-Charts, Kohorten und Experimente auswerten.', 'amplitude analytics kohorte chart', 'https://amplitude.com/docs'],
    ['google-analytics', 'Google Analytics', 'data', 'analytics', 'custom', 'https://ga.mcp.example.com/mcp', 'analytics.google.com', 'Besucherzahlen, Seitenaufrufe und Conversions aus GA4 lesen.', 'google analytics ga4 traffic besucher statistik', 'https://developers.google.com/analytics'],
    ['plausible', 'Plausible Analytics', 'data', 'trending_up', 'custom', 'https://plausible.io/mcp', 'plausible.io', 'Datenschutzfreundliche Webseiten-Statistiken abrufen.', 'plausible analytics statistik besucher', 'https://plausible.io/docs'],
    ['cloudflare-workers', 'Cloudflare Workers', 'data', 'cloud_sync', 'oauth', 'https://bindings.mcp.cloudflare.com/mcp', 'cloudflare.com', 'Workers, KV-Stores, R2-Buckets und D1-Datenbanken verwalten.', 'cloudflare workers r2 d1 kv deploy', 'https://developers.cloudflare.com/agents/model-context-protocol/'],
    ['digitalocean', 'DigitalOcean', 'data', 'cloud', 'key', 'https://mcp.digitalocean.com/mcp', 'digitalocean.com', 'Droplets, App Platform, Volumes und Datenbanken steuern.', 'digitalocean droplet server cloud', 'https://docs.digitalocean.com'],
    ['aws-s3', 'AWS S3 & Cloud', 'data', 'folder_zip', 'custom', 'https://aws.mcp.example.com/mcp', 'aws.amazon.com', 'S3-Buckets, Objekte und CloudWatch-Logs inspizieren.', 'aws s3 bucket cloudwatch storage', 'https://docs.aws.amazon.com'],

    // --- Design & Medien (design) ---
    ['framer', 'Framer', 'design', 'web_asset', 'oauth', 'https://mcp.framer.com/mcp', 'framer.com', 'Framer-Webseiten, CMS-Sammlungen und Komponenten bearbeiten.', 'framer webseite design cms layout', 'https://www.framer.com/developers/', 'design'],
    ['penpot', 'Penpot', 'design', 'draw', 'custom', 'https://design.penpot.app/mcp', 'penpot.app', 'Open-Source-UI-Designs, Boards und Design-Tokens auslesen.', 'penpot design ui open source token', 'https://help.penpot.app', 'design'],
    ['sketch', 'Sketch', 'design', 'brush', 'custom', 'https://sketch.example.com/mcp', 'sketch.com', 'Artboards, Symbole und Stile aus Sketch-Dokumenten lesen.', 'sketch design artboard ui mac', 'https://developer.sketch.com', 'design'],
    ['adobe-cc', 'Adobe Creative Cloud', 'design', 'photo_library', 'custom', 'https://adobe.mcp.example.com/mcp', 'adobe.com', 'Bibliotheken, Farben, Assets und Creative-Cloud-Dateien nutzen.', 'adobe photoshop illustrator xd assets design', 'https://developer.adobe.com', 'design'],
    ['storybook-chromatic', 'Chromatic', 'design', 'compare', 'custom', 'https://chromatic.com/mcp', 'chromatic.com', 'Visuelle UI-Diffs und Komponenten-Snapshots prüfen.', 'chromatic visual diff ui review', 'https://www.chromatic.com/docs', 'design'],
    ['dribbble', 'Dribbble', 'design', 'palette', 'custom', 'https://dribbble.com/mcp', 'dribbble.com', 'Design-Inspirationen, Shots und Farbpaletten durchsuchen.', 'dribbble design inspiration ui shots', 'https://developer.dribbble.com', 'design'],
    ['unsplash', 'Unsplash', 'design', 'photo_camera', 'key', 'https://mcp.unsplash.com/mcp', 'unsplash.com', 'Lizenzfreie hochauflösende Fotos und Kollektionen finden.', 'unsplash foto bild stock fotografie', 'https://unsplash.com/developers', 'design'],
    ['pexels', 'Pexels', 'design', 'image', 'custom', 'https://api.pexels.com/mcp', 'pexels.com', 'Kostenlose Stock-Fotos und kurze Hintergrund-Videos suchen.', 'pexels foto video stock medien', 'https://www.pexels.com/api/', 'design'],
    ['cloudinary', 'Cloudinary', 'design', 'perm_media', 'key', 'https://mcp.cloudinary.com/mcp', 'cloudinary.com', 'Bilder & Videos transformieren, optimieren und verwalten.', 'cloudinary bild video media upload cdn', 'https://cloudinary.com/documentation', 'design'],
    ['mux', 'Mux Video', 'design', 'movie', 'key', 'https://mcp.mux.com/mcp', 'mux.com', 'Video-Streams, Assets und Wiedergabe-Statistiken steuern.', 'mux video stream playback', 'https://docs.mux.com', 'design'],
    ['youtube', 'YouTube', 'design', 'smart_display', 'custom', 'https://youtube.mcp.example.com/mcp', 'youtube.com', 'Videos suchen, Transkripte lesen und Kanal-Infos auswerten.', 'youtube video transkript kanal erklaervideo', 'https://developers.google.com/youtube'],
    ['vimeo', 'Vimeo', 'design', 'video_file', 'custom', 'https://api.vimeo.com/mcp', 'vimeo.com', 'Vimeo-Videos, Alben und Untertitel durchsuchen.', 'vimeo video media untertitel', 'https://developer.vimeo.com'],
    ['elevenlabs', 'ElevenLabs', 'design', 'record_voice_over', 'key', 'https://mcp.elevenlabs.io/mcp', 'elevenlabs.io', 'Natürliche Sprachausgabe, Stimmen und Audio-Clips erzeugen.', 'elevenlabs stimme audio tts vorlesen', 'https://elevenlabs.io/docs'],
    ['blender-mcp', 'Blender', 'design', 'view_in_ar', 'custom', 'https://blender.example.com/mcp', 'blender.org', '3D-Szenen, Objekte, Materialien und Renders in Blender steuern.', 'blender 3d modell szene render', 'https://docs.blender.org', 'design'],
    ['spline', 'Spline 3D', 'design', '3d_rotation', 'custom', 'https://spline.design/mcp', 'spline.design', 'Interaktive Web-3D-Szenen und Exporte verwalten.', 'spline 3d web design', 'https://docs.spline.design', 'design'],
    ['excalidraw', 'Excalidraw', 'design', 'gesture', 'custom', 'https://excalidraw.example.com/mcp', 'excalidraw.com', 'Handgezeichnete Skizzen, Architektur-Diagramme und Flows erstellen.', 'excalidraw skizze diagramm whiteboard', 'https://docs.excalidraw.com', 'design'],
    ['lucidchart', 'Lucidchart', 'design', 'account_tree', 'custom', 'https://api.lucid.co/mcp', 'lucid.co', 'Flussdiagramme, Organigramme und UML-Diagramme auslesen.', 'lucidchart diagramm uml flowchart', 'https://developer.lucid.co', 'design'],
    ['whimsical', 'Whimsical', 'design', 'schema', 'custom', 'https://whimsical.com/mcp', 'whimsical.com', 'Wireframes, Mindmaps und Flowcharts in Whimsical erstellen.', 'whimsical wireframe mindmap flowchart', 'https://whimsical.com', 'design'],
    ['gamma', 'Gamma', 'design', 'slideshow', 'custom', 'https://gamma.app/mcp', 'gamma.app', 'Moderne Präsentationen, Decks und Web-Karten aus Text bauen.', 'gamma praesentation folien deck referat', 'https://gamma.app', 'design'],
    ['pitch', 'Pitch', 'design', 'present_to_all', 'custom', 'https://pitch.com/mcp', 'pitch.com', 'Team-Präsentationen, Folien und Vorlagen verwalten.', 'pitch praesentation folien deck', 'https://pitch.com', 'design'],

    // --- Web & Finanzen (web) ---
    ['brave-search', 'Brave Search', 'web', 'travel_explore', 'key', 'https://mcp.search.brave.com/mcp', 'search.brave.com', 'Unabhängige Echtzeit-Websuche und Nachrichtenabfrage.', 'brave suche web news recherche', 'https://api.search.brave.com'],
    ['tavily', 'Tavily', 'web', 'manage_search', 'key', 'https://mcp.tavily.com/mcp', 'tavily.com', 'KI-optimierte Recherche, Faktenprüfung und Quellen-Extraktion.', 'tavily recherche suche fakten quellen', 'https://docs.tavily.com'],
    ['perplexity-mcp', 'Perplexity Sonar', 'web', 'explore', 'key', 'https://mcp.perplexity.ai/mcp', 'perplexity.ai', 'Tiefgehende Web-Antworten mit geprüften Quellenangaben.', 'perplexity sonar suche recherche quellen', 'https://docs.perplexity.ai'],
    ['apify', 'Apify', 'web', 'pest_control', 'oauth', 'https://mcp.apify.com', 'apify.com', 'Tausende Web-Scraper und Daten-Extraktoren direkt starten.', 'apify scraper web daten extrahieren', 'https://docs.apify.com/platform/integrations/mcp'],
    ['jina-reader', 'Jina Reader', 'web', 'article', 'none', 'https://mcp.jina.ai/sse', 'jina.ai', 'Webseiten und PDFs blitzschnell als sauberes Markdown lesen.', 'jina reader markdown webseite lesen', 'https://jina.ai/reader'],
    ['lemonsqueezy', 'Lemon Squeezy', 'web', 'payments', 'key', 'https://mcp.lemonsqueezy.com/mcp', 'lemonsqueezy.com', 'Digitale Produkte, Bestellungen, Lizenzen und Abos prüfen.', 'lemonsqueezy zahlung abo lizenz umsatz', 'https://docs.lemonsqueezy.com', 'payments'],
    ['paddle', 'Paddle', 'web', 'credit_card', 'key', 'https://mcp.paddle.com/mcp', 'paddle.com', 'SaaS-Abrechnungen, Rechnungen, Steuern und Abos steuern.', 'paddle zahlung rechnung abo saas', 'https://developer.paddle.com', 'payments'],
    ['wise', 'Wise', 'web', 'currency_exchange', 'custom', 'https://api.wise.com/mcp', 'wise.com', 'Wechselkurse, Kontostände und internationale Überweisungen prüfen.', 'wise geld waehrung wechselkurs konto', 'https://docs.wise.com', 'payments'],
    ['plaid', 'Plaid', 'web', 'account_balance', 'custom', 'https://mcp.plaid.com/mcp', 'plaid.com', 'Bankkonten, Transaktionen und Ausgaben-Übersichten analysieren.', 'plaid bank konto transaktion finanzen', 'https://plaid.com/docs', 'payments'],
    ['xero', 'Xero', 'web', 'receipt_long', 'oauth', 'https://mcp.xero.com/mcp', 'xero.com', 'Buchhaltung, offene Rechnungen und Konten in Xero prüfen.', 'xero buchhaltung rechnung finanzen', 'https://developer.xero.com', 'payments'],
    ['quickbooks', 'QuickBooks', 'web', 'calculate', 'oauth', 'https://mcp.quickbooks.intuit.com/mcp', 'quickbooks.intuit.com', 'Rechnungen, Ausgaben und Gewinn-Verlust-Übersichten lesen.', 'quickbooks buchhaltung rechnung steuer', 'https://developer.intuit.com', 'payments'],
    ['lexoffice', 'Lexware Office', 'web', 'receipt', 'custom', 'https://api.lexoffice.io/mcp', 'lexoffice.de', 'Deutsche Rechnungen, Belege und Kontakte in Lexware Office.', 'lexoffice lexware rechnung beleg buchhaltung', 'https://developers.lexoffice.io', 'payments'],
    ['sevdesk', 'sevDesk', 'web', 'request_quote', 'custom', 'https://my.sevdesk.de/mcp', 'sevdesk.de', 'Rechnungen, Angebote und Belege aus sevDesk auswerten.', 'sevdesk rechnung angebot beleg', 'https://api.sevdesk.de', 'payments'],
    ['coingecko', 'CoinGecko', 'web', 'currency_bitcoin', 'none', 'https://mcp.api.coingecko.com/mcp', 'coingecko.com', 'Aktuelle Krypto-Kurse, Marktdaten und Trends live abrufen.', 'coingecko krypto bitcoin ethereum kurs markt', 'https://docs.coingecko.com', 'payments'],
    ['alpha-vantage', 'Alpha Vantage', 'web', 'candlestick_chart', 'key', 'https://mcp.alphavantage.co/mcp', 'alphavantage.co', 'Aktienkurse, ETFs, Kennzahlen und Finanz-Zeitreihen abfragen.', 'alphavantage aktie boerse kurs etf finanzen', 'https://www.alphavantage.co/documentation/', 'payments'],
    ['openweather', 'OpenWeather', 'web', 'partly_cloudy_day', 'key', 'https://mcp.openweathermap.org/mcp', 'openweathermap.org', 'Aktuelles Wetter, Vorhersagen und Luftqualität weltweit abrufen.', 'wetter temperatur regen vorhersage klima', 'https://openweathermap.org/api'],
    ['google-maps-mcp', 'Google Maps & Orte', 'web', 'map', 'custom', 'https://maps.mcp.example.com/mcp', 'maps.google.com', 'Orte, Routen, Fahrzeiten und Bewertungen in der Nähe suchen.', 'maps karte route ort weg wegbeschreibung', 'https://developers.google.com/maps'],
    ['openstreetmap', 'OpenStreetMap', 'web', 'explore', 'custom', 'https://osm.mcp.example.com/mcp', 'openstreetmap.org', 'Freie Geodaten, Adressen und Points of Interest abfragen.', 'openstreetmap osm karte geodaten adresse', 'https://wiki.openstreetmap.org'],
    ['deutsche-bahn', 'Bahn & ÖPNV', 'web', 'train', 'custom', 'https://bahn.mcp.example.com/mcp', 'bahn.de', 'Zugverbindungen, Abfahrtszeiten und Verspätungen prüfen.', 'bahn zug db fahrplan verbindung verspaetung oepnv', 'https://developers.deutschebahn.com'],
    ['flightradar', 'Flugstatus & Reisen', 'web', 'flight', 'custom', 'https://flights.mcp.example.com/mcp', 'flightradar24.com', 'Flugzeiten, Routen und Flughafen-Status abrufen.', 'flug flugzeug reise abflug ankunft', 'https://www.flightradar24.com'],

    // --- KI & Forschung (ai) ---
    ['arxiv', 'arXiv Papers', 'ai', 'science', 'none', 'https://export.arxiv.org/api/query', 'arxiv.org', 'Wissenschaftliche Preprints aus Informatik, Mathe und Physik suchen.', 'arxiv paper studie forschung physik informatik mathe', 'https://info.arxiv.org/help/api/'],
    ['semantic-scholar', 'Semantic Scholar', 'ai', 'school', 'none', 'https://api.semanticscholar.org/graph/v1', 'semanticscholar.org', 'Fachartikel, Zitationen und Zusammenfassungen recherchieren.', 'semantic scholar paper zitat literatur forschung', 'https://api.semanticscholar.org'],
    ['pubmed', 'PubMed', 'ai', 'biotech', 'none', 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils', 'pubmed.ncbi.nlm.nih.gov', 'Medizinische und biologische Fachliteratur sicher recherchieren.', 'pubmed medizin biologie studie paper', 'https://pubmed.ncbi.nlm.nih.gov'],
    ['crossref', 'Crossref DOI', 'ai', 'menu_book', 'none', 'https://api.crossref.org/works', 'crossref.org', 'DOIs auflösen und saubere Quellenangaben für Referate erstellen.', 'crossref doi quelle zitat literaturverzeichnis', 'https://www.crossref.org/documentation/'],
    ['zotero', 'Zotero', 'ai', 'bookmarks', 'custom', 'https://api.zotero.org/mcp', 'zotero.org', 'Eigene Literaturdatenbank, PDFs und Zitationsstile durchsuchen.', 'zotero literatur quelle zitat pdf bibliothek', 'https://www.zotero.org/support/dev/web_api/v3/start'],
    ['kaggle', 'Kaggle', 'ai', 'dataset', 'custom', 'https://www.kaggle.com/mcp', 'kaggle.com', 'Datasets, Notebooks und Data-Science-Wettbewerbe durchsuchen.', 'kaggle dataset ki daten notebook', 'https://www.kaggle.com/docs/api'],
    ['replicate', 'Replicate', 'ai', 'auto_awesome', 'key', 'https://mcp.replicate.com/mcp', 'replicate.com', 'Open-Source-KI-Modelle für Bild, Audio und Video ausführen.', 'replicate ki modell bild video audio', 'https://replicate.com/docs'],
    ['wandb', 'Weights & Biases', 'ai', 'monitoring', 'key', 'https://mcp.wandb.ai/mcp', 'wandb.ai', 'ML-Trainingsläufe, Metriken und Modell-Artefakte auswerten.', 'wandb ml training experiment metrik', 'https://docs.wandb.ai'],
    ['langfuse', 'Langfuse', 'ai', 'troubleshoot', 'key', 'https://mcp.langfuse.com/mcp', 'langfuse.com', 'LLM-Traces, Prompts und Bewertungen analysieren.', 'langfuse llm trace prompt eval', 'https://langfuse.com/docs'],
    ['langsmith', 'LangSmith', 'ai', 'science', 'key', 'https://mcp.smith.langchain.com/mcp', 'smith.langchain.com', 'Agent-Traces, Test-Datasets und Prompt-Versionen prüfen.', 'langsmith langchain trace prompt', 'https://docs.smith.langchain.com'],
    ['openai-docs', 'OpenAI Docs', 'ai', 'auto_awesome', 'none', 'https://developers.openai.com/mcp', 'openai.com', 'API-Referenzen, Modelle und Guides von OpenAI nachschlagen.', 'openai gpt api doku', 'https://platform.openai.com/docs'],
    ['anthropic-docs', 'Anthropic Docs', 'ai', 'psychology', 'none', 'https://docs.claude.com/mcp', 'anthropic.com', 'Claude-API, MCP-Standard und Prompt-Engineering nachschlagen.', 'anthropic claude mcp doku', 'https://docs.anthropic.com'],
    ['modal', 'Modal', 'ai', 'memory', 'custom', 'https://modal.com/mcp', 'modal.com', 'Serverless-GPU-Jobs, Endpunkte und Logs in Modal prüfen.', 'modal gpu python cloud ki', 'https://modal.com/docs'],
    ['groq-cloud', 'GroqCloud', 'ai', 'speed', 'custom', 'https://console.groq.com/mcp', 'groq.com', 'Verfügbare LPU-Modelle und API-Kontingente bei Groq prüfen.', 'groq modell api ki', 'https://console.groq.com/docs'],
    ['wolfram-alpha', 'Wolfram|Alpha', 'ai', 'functions', 'key', 'https://mcp.wolframalpha.com/mcp', 'wolframalpha.com', 'Symbolische Mathematik, Integrale, Physik und exakte Formeln berechnen.', 'wolfram alpha mathe formel integral physik chemie', 'https://products.wolframalpha.com/api'],

    // --- Schule & Lernen (edu) ---
    ['wikipedia', 'Wikipedia', 'edu', 'menu_book', 'none', 'https://de.wikipedia.org/api/rest_v1', 'wikipedia.org', 'Enzyklopädie-Artikel, Zusammenfassungen und Fakten nachschlagen.', 'wikipedia lexikon artikel fakten referat schule', 'https://www.mediawiki.org/wiki/API:Main_page'],
    ['wikimedia-commons', 'Wikimedia Commons', 'edu', 'photo_library', 'custom', 'https://commons.wikimedia.org/mcp', 'commons.wikimedia.org', 'Freie Bilder, Karten und historische Grafiken für Referate finden.', 'wikimedia bild karte referat geschichte', 'https://commons.wikimedia.org'],
    ['google-classroom', 'Google Classroom', 'edu', 'school', 'custom', 'https://classroom.mcp.example.com/mcp', 'classroom.google.com', 'Kurse, Hausaufgaben, Abgabetermine und Materialien einsehen.', 'google classroom schule hausaufgabe kurs abgabe lehrer', 'https://developers.google.com/classroom', 'tasks'],
    ['moodle', 'Moodle', 'edu', 'cast_for_education', 'custom', 'https://moodle.schule.de/mcp', 'moodle.org', 'Schulkurse, Arbeitsblätter und Aufgaben aus deinem Moodle lesen.', 'moodle schule kurs aufgabe arbeitsblatt abgabe', 'https://docs.moodle.org', 'tasks'],
    ['canvas-lms', 'Canvas LMS', 'edu', 'school', 'custom', 'https://canvas.example.edu/mcp', 'instructure.com', 'Kurse, Abgaben, Noten und Kalender aus Canvas LMS abrufen.', 'canvas lms kurs abgabe note schule uni', 'https://canvas.instructure.com/doc/api/', 'tasks'],
    ['iserv', 'IServ', 'edu', 'domain', 'custom', 'https://iserv.schule.de/mcp', 'iserv.de', 'Aufgaben, Dateien und Schul-Termine über deinen IServ-Server.', 'iserv schule aufgabe stundenplan mail', 'https://iserv.de', 'tasks'],
    ['webuntis', 'WebUntis', 'edu', 'calendar_view_week', 'custom', 'https://webuntis.example.de/mcp', 'untis.at', 'Stundenplan, Vertretungsplan und Klassenarbeiten aus WebUntis.', 'webuntis untis stundenplan vertretung schule', 'https://www.untis.at', 'calendar'],
    ['anki', 'AnkiConnect', 'edu', 'style', 'custom', 'https://anki.example.com/mcp', 'apps.ankiweb.net', 'Anki-Stapel durchsuchen und neue Lern-Karteikarten direkt erstellen.', 'anki karteikarten lernen vokabeln stapel', 'https://apps.ankiweb.net'],
    ['quizlet', 'Quizlet', 'edu', 'quiz', 'custom', 'https://quizlet.com/mcp', 'quizlet.com', 'Lernsets, Vokabellisten und Übungsfragen importieren.', 'quizlet vokabeln lernset karteikarten quiz', 'https://quizlet.com'],
    ['khan-academy', 'Khan Academy', 'edu', 'school', 'custom', 'https://khanacademy.org/mcp', 'khanacademy.org', 'Lernpfade und Übungen für Mathe, Physik, Chemie und Geschichte.', 'khan academy lernen mathe physik erklaerung', 'https://www.khanacademy.org'],
    ['open-library', 'Open Library', 'edu', 'local_library', 'none', 'https://openlibrary.org/search.json', 'openlibrary.org', 'Bücher, Autoren, ISBNs und Inhaltsangaben recherchieren.', 'open library buch isbn autor literatur deutsch', 'https://openlibrary.org/developers/api'],
    ['duolingo', 'Duolingo', 'edu', 'translate', 'custom', 'https://duolingo.com/mcp', 'duolingo.com', 'Sprachfortschritt, Vokabeln und tägliche Serien im Blick behalten.', 'duolingo sprache englisch franzoesisch spanisch vokabeln', 'https://www.duolingo.com'],
    ['deepl', 'DeepL', 'edu', 'g_translate', 'key', 'https://mcp.deepl.com/mcp', 'deepl.com', 'Präzise Übersetzungen, Glossare und Stil-Verbesserungen.', 'deepl uebersetzen englisch franzoesisch text sprache', 'https://developers.deepl.com'],
    ['languagetool', 'LanguageTool', 'edu', 'spellcheck', 'custom', 'https://api.languagetool.org/mcp', 'languagetool.org', 'Rechtschreibung, Grammatik und Ausdruck für Aufsätze prüfen.', 'languagetool rechtschreibung grammatik korrektur aufsatz', 'https://languagetool.org/dev'],
    ['geogebra', 'GeoGebra', 'edu', 'functions', 'custom', 'https://geogebra.org/mcp', 'geogebra.org', 'Geometrie-Konstruktionen, Graphen und Mathe-Arbeitsblätter.', 'geogebra mathe geometrie graph funktion', 'https://www.geogebra.org'],

    // --- DevOps & Sicherheit (ops) ---
    ['datadog', 'Datadog', 'ops', 'monitoring', 'oauth', 'https://mcp.datadoghq.com/mcp', 'datadoghq.com', 'Metriken, APM-Traces, Logs und Monitore in Datadog prüfen.', 'datadog monitoring logs metrics apm alarm', 'https://docs.datadoghq.com'],
    ['pagerduty', 'PagerDuty', 'ops', 'notifications_active', 'oauth', 'https://mcp.pagerduty.com/mcp', 'pagerduty.com', 'Incidents, Bereitschaftspläne und Eskalationen steuern.', 'pagerduty incident oncall alarm bereichtschaft', 'https://developer.pagerduty.com'],
    ['opsgenie', 'Opsgenie', 'ops', 'warning', 'custom', 'https://api.opsgenie.com/mcp', 'atlassian.com', 'Alarme, On-Call-Pläne und Vorfälle verwalten.', 'opsgenie alarm incident oncall', 'https://docs.opsgenie.com'],
    ['newrelic', 'New Relic', 'ops', 'speed', 'key', 'https://mcp.newrelic.com/mcp', 'newrelic.com', 'NRQL-Abfragen, Performance-Metriken und Fehler prüfen.', 'newrelic monitoring nrql performance', 'https://docs.newrelic.com'],
    ['honeycomb', 'Honeycomb', 'ops', 'hive', 'oauth', 'https://mcp.honeycomb.io/mcp', 'honeycomb.io', 'Verteilte Traces und Observability-Events untersuchen.', 'honeycomb trace observability logs', 'https://docs.honeycomb.io'],
    ['betterstack', 'Better Stack', 'ops', 'health_and_safety', 'key', 'https://mcp.betterstack.com/mcp', 'betterstack.com', 'Uptime-Checks, Statusseiten und Log-Streams einsehen.', 'betterstack uptime statusseite logs', 'https://betterstack.com/docs'],
    ['snyk', 'Snyk', 'ops', 'shield', 'oauth', 'https://mcp.snyk.io/mcp', 'snyk.io', 'Abhängigkeiten, Container und Code auf CVEs scannen.', 'snyk security cve schwachstelle paket', 'https://docs.snyk.io'],
    ['sonarqube', 'SonarQube', 'ops', 'verified', 'custom', 'https://sonarqube.example.com/mcp', 'sonarsource.com', 'Code-Qualität, Testabdeckung und Code-Smells prüfen.', 'sonarqube code qualitaet coverage bugs', 'https://docs.sonarsource.com'],
    ['hashicorp-terraform', 'Terraform / HCP', 'ops', 'architecture', 'key', 'https://mcp.terraform.io/mcp', 'terraform.io', 'Provider-Module, Workspaces und Infrastructure-as-Code prüfen.', 'terraform iac cloud infrastruktur module', 'https://developer.hashicorp.com/terraform'],
    ['kubernetes', 'Kubernetes', 'ops', 'hub', 'custom', 'https://k8s.example.com/mcp', 'kubernetes.io', 'Pods, Deployments, Events und Cluster-Logs inspizieren.', 'kubernetes k8s pod cluster container logs', 'https://kubernetes.io/docs'],
    ['github-actions', 'GitHub Actions', 'ops', 'play_circle', 'oauth', 'https://api.githubcopilot.com/mcp/', 'github.com', 'Workflow-Läufe, fehlgeschlagene Jobs und Artefakte analysieren.', 'github actions workflow ci cd build', 'https://docs.github.com/actions', 'github'],
    ['buildkite', 'Buildkite', 'ops', 'build_circle', 'oauth', 'https://mcp.buildkite.com/mcp', 'buildkite.com', 'CI-Pipelines, Builds und Test-Analytics abrufen.', 'buildkite ci build pipeline test', 'https://buildkite.com/docs'],
    ['launchdarkly', 'LaunchDarkly', 'ops', 'flag', 'oauth', 'https://mcp.launchdarkly.com/mcp', 'launchdarkly.com', 'Feature-Flags, Rollouts und Zielgruppen steuern.', 'launchdarkly feature flag rollout', 'https://docs.launchdarkly.com'],
    ['1password', '1Password Connect', 'ops', 'key', 'custom', 'https://1password.example.com/mcp', '1password.com', 'Tresor-Metadaten und freigegebene Entwickler-Secrets verwalten.', '1password tresor passwort secret', 'https://developer.1password.com'],
    ['tailscale', 'Tailscale', 'ops', 'vpn_lock', 'custom', 'https://api.tailscale.com/mcp', 'tailscale.com', 'Tailnet-Geräte, ACLs und DNS-Einträge einsehen.', 'tailscale vpn netzwerk geraete', 'https://tailscale.com/kb'],
    ['ngrok', 'ngrok', 'ops', 'lan', 'custom', 'https://api.ngrok.com/mcp', 'ngrok.com', 'Aktive Tunnel, Endpunkte und Webhook-Traffic prüfen.', 'ngrok tunnel webhook port', 'https://ngrok.com/docs'],
    ['statuspage', 'Atlassian Statuspage', 'ops', 'monitor_heart', 'custom', 'https://api.statuspage.io/mcp', 'statuspage.io', 'Systemstatus und Wartungsmeldungen veröffentlichen.', 'statuspage status wartung ausfall', 'https://developer.statuspage.io'],
    ['auth0', 'Auth0', 'ops', 'lock', 'oauth', 'https://mcp.auth0.com/mcp', 'auth0.com', 'Auth0-Apps, Regeln, Logs und Nutzer-Konfiguration prüfen.', 'auth0 login auth oauth nutzer', 'https://auth0.com/docs'],
    ['clerk', 'Clerk', 'ops', 'badge', 'key', 'https://mcp.clerk.com/mcp', 'clerk.com', 'Nutzerkonten, Organisationen und Sessions in Clerk prüfen.', 'clerk auth login user session', 'https://clerk.com/docs'],
    ['workos', 'WorkOS', 'ops', 'admin_panel_settings', 'key', 'https://mcp.workos.com/mcp', 'workos.com', 'Enterprise-SSO, Directory-Sync und Audit-Logs steuern.', 'workos sso auth enterprise', 'https://workos.com/docs'],

    // --- CRM & E-Commerce (biz) ---
    ['salesforce', 'Salesforce', 'biz', 'cloud_circle', 'oauth', 'https://mcp.salesforce.com/mcp', 'salesforce.com', 'Leads, Accounts, Opportunities und Berichte im CRM abfragen.', 'salesforce crm lead kunde deal vertrieb', 'https://developer.salesforce.com'],
    ['pipedrive', 'Pipedrive', 'biz', 'filter_alt', 'key', 'https://mcp.pipedrive.com/mcp', 'pipedrive.com', 'Sales-Pipelines, Deals und Aktivitäten in Pipedrive pflegen.', 'pipedrive crm deal pipeline vertrieb', 'https://developers.pipedrive.com'],
    ['attio', 'Attio', 'biz', 'contacts', 'oauth', 'https://mcp.attio.com/mcp', 'attio.com', 'Moderne CRM-Objekte, Kontakte und Listen durchsuchen.', 'attio crm kontakt liste kunde', 'https://docs.attio.com'],
    ['zendesk', 'Zendesk', 'biz', 'support', 'oauth', 'https://mcp.zendesk.com/mcp', 'zendesk.com', 'Support-Tickets lesen, kategorisieren und Antworten entwerfen.', 'zendesk support ticket kunde hilfe', 'https://developer.zendesk.com', 'tasks'],
    ['freshdesk', 'Freshdesk', 'biz', 'headset_mic', 'custom', 'https://freshdesk.example.com/mcp', 'freshdesk.com', 'Kundenanfragen, Wissensdatenbank und SLA-Status prüfen.', 'freshdesk support ticket hilfe', 'https://developers.freshdesk.com', 'tasks'],
    ['helpscout', 'Help Scout', 'biz', 'mark_chat_read', 'custom', 'https://api.helpscout.net/mcp', 'helpscout.com', 'Shared-Inbox-Gespräche und Hilfe-Artikel verwalten.', 'helpscout support inbox mail', 'https://developer.helpscout.com'],
    ['shopify', 'Shopify', 'biz', 'storefront', 'oauth', 'https://mcp.shopify.com/mcp', 'shopify.com', 'Produkte, Bestellungen, Lagerbestände und Kunden im Shop prüfen.', 'shopify shop produkt bestellung lager umsatz ecommerce', 'https://shopify.dev/docs/apps/build/storefront-mcp', 'payments'],
    ['woocommerce', 'WooCommerce', 'biz', 'shopping_cart', 'custom', 'https://shop.example.com/wp-json/mcp', 'woocommerce.com', 'WordPress-Shop-Bestellungen, Artikel und Gutscheine verwalten.', 'woocommerce shop wordpress bestellung produkt', 'https://woocommerce.github.io/woocommerce-rest-api-docs/', 'payments'],
    ['gumroad', 'Gumroad', 'biz', 'sell', 'custom', 'https://api.gumroad.com/mcp', 'gumroad.com', 'Verkäufe, digitale Produkte und Abonnenten in Gumroad prüfen.', 'gumroad verkauf produkt umsatz', 'https://app.gumroad.com/api', 'payments'],
    ['mailchimp', 'Mailchimp', 'biz', 'campaign', 'oauth', 'https://mcp.mailchimp.com/mcp', 'mailchimp.com', 'Newsletter-Kampagnen, Zielgruppen und Öffnungsraten auswerten.', 'mailchimp newsletter kampagne email marketing', 'https://mailchimp.com/developer/'],
    ['klaviyo', 'Klaviyo', 'biz', 'mark_email_unread', 'key', 'https://mcp.klaviyo.com/mcp', 'klaviyo.com', 'E-Commerce-Flows, Segmente und Kampagnen-Metriken lesen.', 'klaviyo email marketing kampagne segment', 'https://developers.klaviyo.com'],
    ['beehiiv', 'beehiiv', 'biz', 'newspaper', 'custom', 'https://api.beehiiv.com/mcp', 'beehiiv.com', 'Newsletter-Ausgaben, Abonnenten und Wachstum analysieren.', 'beehiiv newsletter artikel abonnenten', 'https://developers.beehiiv.com'],
    ['convertkit', 'Kit (ConvertKit)', 'biz', 'mail', 'custom', 'https://api.kit.com/mcp', 'kit.com', 'Creator-Newsletter, Tags und Sequenzen verwalten.', 'kit convertkit newsletter creator', 'https://developers.kit.com'],
    ['buffer', 'Buffer', 'biz', 'share', 'custom', 'https://api.bufferapp.com/mcp', 'buffer.com', 'Social-Media-Beiträge planen und Warteschlangen prüfen.', 'buffer social media post planen', 'https://buffer.com'],
    ['typeform', 'Typeform', 'biz', 'quiz', 'oauth', 'https://mcp.typeform.com/mcp', 'typeform.com', 'Umfragen, Formulare und eingegangene Antworten auswerten.', 'typeform umfrage formular antworten', 'https://www.typeform.com/developers/'],
    ['tally', 'Tally Forms', 'biz', 'ballot', 'key', 'https://mcp.tally.so/mcp', 'tally.so', 'Formulare erstellen und Einreichungen aus Tally abrufen.', 'tally formular umfrage antworten', 'https://tally.so/help/developer-resources'],
    ['wordpress', 'WordPress', 'biz', 'web', 'custom', 'https://blog.example.com/wp-json/mcp', 'wordpress.org', 'Blog-Beiträge, Seiten, Entwürfe und Medien in WordPress pflegen.', 'wordpress blog beitrag seite cms', 'https://developer.wordpress.org/rest-api/'],
    ['ghost', 'Ghost CMS', 'biz', 'article', 'custom', 'https://ghost.example.com/mcp', 'ghost.org', 'Artikel entwerfen, veröffentlichen und Mitglieder verwalten.', 'ghost blog newsletter artikel cms', 'https://ghost.org/docs/'],
    ['sanity', 'Sanity CMS', 'biz', 'edit_document', 'oauth', 'https://mcp.sanity.io', 'sanity.io', 'Strukturierte Inhalte per GROQ abfragen und bearbeiten.', 'sanity cms groq inhalt dokument', 'https://www.sanity.io/docs'],
    ['contentful', 'Contentful', 'biz', 'view_module', 'key', 'https://mcp.contentful.com/mcp', 'contentful.com', 'Content-Typen, Einträge und Medien in Contentful verwalten.', 'contentful cms eintrag content', 'https://www.contentful.com/developers/docs/'],
    ['strapi', 'Strapi', 'biz', 'dns', 'custom', 'https://strapi.example.com/mcp', 'strapi.io', 'Headless-CMS-Collections und Einträge in Strapi steuern.', 'strapi cms headless api', 'https://docs.strapi.io'],
    ['ahrefs', 'Ahrefs', 'biz', 'trending_up', 'key', 'https://api.ahrefs.com/mcp/mcp', 'ahrefs.com', 'SEO-Keywords, Backlinks und Suchvolumen recherchieren.', 'ahrefs seo keyword backlink ranking', 'https://docs.ahrefs.com'],
    ['semrush', 'Semrush', 'biz', 'query_stats', 'key', 'https://mcp.semrush.com/mcp', 'semrush.com', 'Domain-Analysen, Keywords und Wettbewerbsdaten abrufen.', 'semrush seo keyword domain marketing', 'https://developer.semrush.com'],
    ['google-search-console', 'Google Search Console', 'biz', 'search', 'custom', 'https://gsc.mcp.example.com/mcp', 'search.google.com', 'Suchanfragen, Klicks, Impressionen und Indexierung prüfen.', 'google search console seo klicks index', 'https://developers.google.com/webmaster-tools'],
    ['meta-ads', 'Meta Ads', 'biz', 'campaign', 'custom', 'https://meta-ads.mcp.example.com/mcp', 'facebook.com', 'Kampagnen-Performance, Reichweite und Anzeigen-Berichte lesen.', 'meta facebook instagram ads werbung kampagne', 'https://developers.facebook.com/docs/marketing-apis'],
    ['google-ads', 'Google Ads', 'biz', 'ads_click', 'custom', 'https://google-ads.mcp.example.com/mcp', 'ads.google.com', 'Anzeigengruppen, Klickkosten und Conversions auswerten.', 'google ads werbung kampagne cpc', 'https://developers.google.com/google-ads/api'],
    ['linkedin', 'LinkedIn', 'biz', 'work_outline', 'custom', 'https://linkedin.mcp.example.com/mcp', 'linkedin.com', 'Beiträge entwerfen, Unternehmensseiten und Analysen prüfen.', 'linkedin profil post netzwerk karriere', 'https://learn.microsoft.com/linkedin'],
    ['x-twitter', 'X (Twitter)', 'biz', 'tag', 'custom', 'https://x.mcp.example.com/mcp', 'x.com', 'Beiträge recherchieren, Trends verfolgen und Threads entwerfen.', 'twitter x tweet thread trend post', 'https://developer.x.com'],
    ['reddit', 'Reddit', 'web', 'forum', 'custom', 'https://reddit.mcp.example.com/mcp', 'reddit.com', 'Subreddits, Diskussionen und Community-Feedback durchsuchen.', 'reddit subreddit diskussion thread community', 'https://www.reddit.com/dev/api/'],
    ['hackernews', 'Hacker News', 'web', 'newspaper', 'none', 'https://hn.algolia.com/api/v1', 'news.ycombinator.com', 'Tech-News, Diskussionen und Top-Stories auf Hacker News lesen.', 'hackernews hn tech news startup', 'https://hn.algolia.com/api'],
    ['producthunt', 'Product Hunt', 'web', 'rocket_launch', 'custom', 'https://api.producthunt.com/mcp', 'producthunt.com', 'Neue Tech-Produkte, Launches und Trends entdecken.', 'producthunt launch produkt startup tech', 'https://api.producthunt.com/v2/docs'],
    ['github-gist', 'GitHub Gist', 'dev', 'code', 'oauth', 'https://api.githubcopilot.com/mcp/', 'gist.github.com', 'Code-Schnipsel und Gists erstellen, teilen und durchsuchen.', 'gist github snippet code schnipsel', 'https://gist.github.com', 'github'],
    ['cloudflare-radar', 'Cloudflare Radar', 'web', 'radar', 'oauth', 'https://radar.mcp.cloudflare.com/mcp', 'radar.cloudflare.com', 'Globale Internet-Trends, Traffic-Daten und Ausfälle einsehen.', 'cloudflare radar internet traffic ausfall', 'https://radar.cloudflare.com'],
    ['cloudflare-browser', 'Cloudflare Browser', 'web', 'language', 'oauth', 'https://browser.mcp.cloudflare.com/mcp', 'cloudflare.com', 'Webseiten serverseitig rendern, Screenshots und Text holen.', 'cloudflare browser screenshot render web', 'https://developers.cloudflare.com/browser-rendering/'],
    ['mapbox', 'Mapbox', 'web', 'pin_drop', 'key', 'https://mcp.mapbox.com/mcp', 'mapbox.com', 'Geocoding, Isochronen, Routen und Kartendaten abfragen.', 'mapbox karte route geocoding navigation', 'https://docs.mapbox.com'],
    ['twilio-segment', 'Segment CDP', 'data', 'hub', 'custom', 'https://api.segmentapis.com/mcp', 'segment.com', 'Tracking-Pläne, Quellen und Kundenevents einsehen.', 'segment cdp tracking events analytics', 'https://segment.com/docs'],
    ['amplitude-exp', 'Statsig', 'data', 'science', 'key', 'https://mcp.statsig.com/mcp', 'statsig.com', 'A/B-Tests, Feature-Gates und Experiment-Ergebnisse prüfen.', 'statsig ab test experiment feature gate', 'https://docs.statsig.com'],
    ['retool', 'Retool', 'dev', 'dashboard', 'custom', 'https://retool.example.com/mcp', 'retool.com', 'Interne Workflows und Admin-Abfragen über Retool starten.', 'retool admin dashboard workflow', 'https://docs.retool.com'],
    ['nango', 'Nango', 'dev', 'link', 'custom', 'https://api.nango.dev/mcp', 'nango.dev', 'Einheitliche OAuth- und API-Synchronisationen steuern.', 'nango oauth sync integration api', 'https://docs.nango.dev'],
    ['composio', 'Composio', 'prod', 'extension', 'key', 'https://mcp.composio.dev/mcp', 'composio.dev', 'Hunderte App-Aktionen über einen einzigen Composio-Endpunkt.', 'composio tools apps integration', 'https://docs.composio.dev']
];

function buildExtendedItem(row) {
    const [id, name, cat, icon, auth, url, domain, desc, keywords, link, special] = row;
    const infoMap = {
        none: 'Direkt ohne Anmeldung nutzbar.',
        oauth: `Anmeldung über ${name} OAuth (oder Zugangsschlüssel).`,
        key: `Mit API-Schlüssel / Zugangsschlüssel aus deinem ${name}-Konto verbindbar.`,
        custom: `Verbinde deine eigene ${name}-MCP-Server-Adresse (URL + optionaler Schlüssel).`
    };
    return {
        id,
        name,
        cat,
        icon,
        auth,
        url,
        domain,
        desc,
        keywords: keywords || '',
        info: infoMap[auth] || infoMap.key,
        link: link || `https://${domain}`,
        ...(special ? { special } : {})
    };
}

const LIBRARY = [
    ...CORE_LIBRARY,
    ...EXTENDED_ROWS.map(buildExtendedItem)
];

// Domain für das Logo (Favicon); sonst die letzten zwei Teile der Server-Adresse
const DOMAIN = {
    github: 'github.com', todoist: 'todoist.com', semgrep: 'semgrep.dev', netlify: 'netlify.com',
    sentry: 'sentry.io', deepwiki: 'deepwiki.com', cloudflare: 'cloudflare.com', notion: 'notion.so'
};
function domainOf(item) {
    if (!item) return '';
    if (item.domain) return item.domain;
    if (DOMAIN[item.id]) return DOMAIN[item.id];
    try { return new URL(item.url).hostname.split('.').slice(-2).join('.'); } catch (_) { return ''; }
}

const byId = (id) => LIBRARY.find((x) => x.id === String(id || '').toLowerCase()) || null;

// Spezial-Karten-Typ für einen Katalog-Eintrag oder verbundenen Server ermitteln
function specialKindOf(itemOrServer) {
    if (!itemOrServer) return null;
    if (itemOrServer.special) return itemOrServer.special;
    const cat = itemOrServer.catalogId ? byId(itemOrServer.catalogId) : null;
    if (cat?.special) return cat.special;
    const text = `${itemOrServer.id || ''} ${itemOrServer.catalogId || ''} ${itemOrServer.name || ''} ${itemOrServer.url || ''}`.toLowerCase();
    if (/google-?drive|drive\.google\.com|googleapis\.com\/drive|\bgdrive\b/.test(text)) return 'gdrive';
    if (/github|gitlab|bitbucket|gitea|forgejo|codeberg/.test(text)) return 'github';
    if (/linear|jira|atlassian|todoist|asana|clickup|monday|trello|shortcut|basecamp|ticktick|zendesk|classroom|moodle|iserv/.test(text)) return 'tasks';
    if (/cal\.com|calcom|calendly|calendar|kalender|zoom|meet|webuntis|savvycal/.test(text)) return 'calendar';
    if (/figma|canva|miro|webflow|framer|penpot|sketch|dribbble|excalidraw|blender|cloudinary/.test(text)) return 'design';
    if (/stripe|paypal|square|lemonsqueezy|paddle|wise|plaid|xero|quickbooks|lexoffice|sevdesk|shopify|woocommerce|coingecko|alphavantage/.test(text)) return 'payments';
    return null;
}

// Aliase für natürliche Sprache & Kurznamen
const ALIASES = {
    gh: 'github',
    git: 'github',
    repo: 'github',
    jira: 'atlassian',
    confluence: 'atlassian',
    gcal: 'google-calendar',
    kalender: 'google-calendar',
    cal: 'calcom',
    gdrive: 'google-drive',
    gdocs: 'google-docs',
    gsheets: 'google-sheets',
    gslides: 'google-slides',
    hf: 'huggingface',
    k8s: 'kubernetes',
    hn: 'hackernews',
    wp: 'wordpress',
    m365: 'microsoft-365',
    office: 'microsoft-365',
    teams: 'microsoft-teams',
    mail: 'gmail',
    email: 'gmail',
    wiki: 'wikipedia',
    untis: 'webuntis',
    classroom: 'google-classroom'
};

function normText(s) {
    return String(s || '')
        .toLowerCase()
        .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}

function findByQuery(q) {
    const raw = String(q || '').trim().toLowerCase();
    if (!raw) return null;
    const direct = byId(raw) || (ALIASES[raw] ? byId(ALIASES[raw]) : null);
    if (direct) return direct;
    const cleaned = normText(raw).replace(/\b(konnektor|connector|mcp|server|api|tool|tools|integration)\b/g, '').replace(/\s+/g, ' ').trim();
    if (cleaned && cleaned !== raw) {
        const cleanedDirect = byId(cleaned) || (ALIASES[cleaned] ? byId(ALIASES[cleaned]) : null);
        if (cleanedDirect) return cleanedDirect;
    }
    const target = cleaned || normText(raw);
    const n = target.replace(/\s+/g, '');
    if (!n) return null;
    return LIBRARY.find(x => normText(x.id).replace(/\s+/g, '') === n || normText(x.name).replace(/\s+/g, '') === n)
        || LIBRARY.find(x => {
            const nameN = normText(x.name);
            return nameN && (nameN.includes(target) || (target.length >= 4 && target.includes(nameN)));
        })
        || null;
}

// Bewertet eine Chat-Nachricht gegen alle ~200 Konnektoren für automatische Erkennung (ohne "nutze Konnektor X")
const STOPWORDS = new Set([
    'der', 'die', 'das', 'ein', 'eine', 'einen', 'einem', 'einer', 'und', 'oder', 'fuer', 'mit', 'von', 'auf', 'aus',
    'in', 'im', 'am', 'an', 'zu', 'zum', 'zur', 'bei', 'ist', 'sind', 'war', 'kann', 'kannst', 'bitte', 'mal', 'mir',
    'mich', 'mein', 'meine', 'meinen', 'meinem', 'dein', 'uns', 'ich', 'du', 'wir', 'sie', 'es', 'was', 'wie', 'wo',
    'wann', 'warum', 'ueber', 'nach', 'vor', 'als', 'auch', 'noch', 'schon', 'hier', 'dort', 'dies', 'diese', 'dieses',
    'mach', 'mache', 'zeig', 'zeige', 'guck', 'schau', 'hilfe', 'hilf', 'the', 'and', 'for', 'with', 'from', 'that', 'this', 'can', 'you'
]);

function matchPrompt(userText, { limit = 6, excludeIds = [] } = {}) {
    const raw = String(userText || '');
    const norm = normText(raw);
    if (!norm) return [];
    const tokens = norm.split(/\s+/).filter(t => t.length >= 2 && !STOPWORDS.has(t));
    if (!tokens.length) return [];
    const excluded = new Set((excludeIds || []).map(x => String(x || '').toLowerCase()));
    const scored = [];

    for (const item of LIBRARY) {
        if (excluded.has(item.id)) continue;
        let score = 0;
        const nameNorm = normText(item.name);
        const idNorm = normText(item.id);
        const kwNorm = normText(item.keywords || '');
        const kwTokens = new Set(kwNorm.split(/\s+/).filter(Boolean));
        const descNorm = normText(item.desc || '');

        // Direkte Namens- oder ID-Erwähnung (sehr starkes Signal)
        if (nameNorm.length >= 3 && new RegExp(`(?:^|\\s)${nameNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\s|$)`).test(norm)) {
            score += 40;
        } else if (idNorm.length >= 3 && new RegExp(`(?:^|\\s)${idNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\s|$)`).test(norm)) {
            score += 36;
        }
        // URL-Domain im Text (z. B. "https://github.com/..." oder "figma.com/...")
        const dom = domainOf(item);
        if (dom && raw.toLowerCase().includes(dom.toLowerCase())) {
            score += 45;
        }

        // Alias-Treffer
        for (const tok of tokens) {
            if (ALIASES[tok] === item.id) score += 26;
            if (kwTokens.has(tok)) {
                score += tok.length >= 5 ? 11 : 8;
            } else if (tok.length >= 4) {
                for (const kw of kwTokens) {
                    if (kw.length >= 4 && (kw.startsWith(tok) || tok.startsWith(kw))) {
                        score += 5;
                        break;
                    }
                }
            }
            if (tok.length >= 5 && descNorm.includes(tok)) score += 3;
        }

        if (score >= 11) {
            // Bevorzuge offizielle Remote-Konnektoren und Spezial-Karten leicht bei Gleichstand
            if (item.auth !== 'custom') score += 2;
            if (item.special) score += 2;
            scored.push({ item, score });
        }
    }

    scored.sort((a, b) => (b.score - a.score) || a.item.name.localeCompare(b.item.name));
    return scored.slice(0, Math.max(1, limit)).map(x => x.item);
}

// Umgebungsvariable für die Coden-App eines Dienstes
const envName = (id) => 'MCP_OAUTH_' + String(id).toUpperCase().replace(/[^A-Z0-9]/g, '_');
// Gehört die Adresse zum Katalog-Eintrag? (akzeptiert sowohl String-URLs als auch Objekte mit .url)
function sameServer(itemOrUrlA, itemOrUrlB) {
    try {
        const uA = typeof itemOrUrlA === 'string' ? itemOrUrlA : itemOrUrlA?.url;
        const uB = typeof itemOrUrlB === 'string' ? itemOrUrlB : itemOrUrlB?.url;
        if (!uA || !uB) return false;
        const a = new URL(uA), b = new URL(uB);
        return a.origin === b.origin && b.pathname.replace(/\/+$/, '') === a.pathname.replace(/\/+$/, '');
    } catch (_) { return false; }
}

return {
    CATEGORIES,
    LIBRARY,
    byId,
    envName,
    sameServer,
    domainOf,
    specialKindOf,
    findByQuery,
    matchPrompt
};
});
