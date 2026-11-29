// shared/connector-cards-core.js – Reine Logik für Konnektor-Tags (<mcp_inspect>, <mcp_suggest>, <connectorcard>),
// Spezial-Karten-Adapter (GitHub, Aufgaben, Kalender, Design, Zahlungen), GitHub-Diff-Generator und Tool-Zusammenfassungen.
// Läuft im Browser (window.CodenConnectorCards) und in Node-Tests.
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.CodenConnectorCards = api;
})(typeof self !== 'undefined' ? self : this, function () {

const decodeEnt = (s) => String(s || '')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

const readAttr = (attrs, key) => {
    const m = String(attrs || '').match(new RegExp(`(?:^|\\s)${key}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s/>]+))`, 'i'));
    return m ? decodeEnt(m[1] ?? m[2] ?? m[3] ?? '').trim() : '';
};

// ---------- 1. Meta-Tool <mcp_inspect .../> & Empfehlung <mcp_suggest .../> ----------
const INSPECT_RE = /<mcp_inspect\b([^>]*?)(?:\/>|>([\s\S]*?)<\/mcp_inspect>)/i;
const SUGGEST_RE = /<mcp_suggest\b([^>]*?)(?:\/>|>([\s\S]*?)<\/mcp_suggest>)/gi;

function parseInspect(text) {
    const m = String(text || '').match(INSPECT_RE);
    if (!m) return null;
    const server = readAttr(m[1], 'server') || readAttr(m[1], 'name') || readAttr(m[1], 'id');
    const query = readAttr(m[1], 'query') || readAttr(m[1], 'filter') || String(m[2] || '').trim();
    if (!server && !query) return null;
    return { server, query };
}

function parseSuggests(text) {
    const out = [];
    const seen = new Set();
    for (const m of String(text || '').matchAll(SUGGEST_RE)) {
        const id = readAttr(m[1], 'id') || readAttr(m[1], 'server') || readAttr(m[1], 'connector');
        const reason = readAttr(m[1], 'reason') || readAttr(m[1], 'why') || String(m[2] || '').trim();
        const key = id.toLowerCase();
        if (!key || seen.has(key)) continue;
        seen.add(key);
        out.push({ id, reason });
    }
    return out;
}

function hideConnectorTags(text) {
    return String(text || '')
        .replace(/<mcp_inspect\b[\s\S]*?(?:\/>|<\/mcp_inspect>)/gi, '')
        .replace(/<mcp_inspect\b[^>]*$/i, '')
        .replace(/<mcp_suggest\b[\s\S]*?(?:\/>|<\/mcp_suggest>)/gi, '')
        .replace(/<mcp_suggest\b[^>]*$/i, '');
}

// ---------- 2. <connectorcard>{json}</connectorcard> serialisieren & lesen ----------
function cardBlock(data) {
    if (!data || typeof data !== 'object') return '';
    const json = JSON.stringify(data).replace(/<\//g, '<\\/');
    return `\n\n<connectorcard>${json}</connectorcard>\n\n`;
}

function parseCard(body) {
    try {
        const j = JSON.parse(String(body || '').trim());
        return j && typeof j === 'object' && j.k ? j : null;
    } catch (_) {
        return null;
    }
}

function cardsToText(text) {
    return String(text || '').replace(/<connectorcard>([\s\S]*?)<\/connectorcard>/gi, (_, inner) => {
        const d = parseCard(inner);
        if (!d) return '';
        if (d.k === 'suggest') return `[Konnektor-Empfehlung: ${d.name || d.id}${d.reason ? ' – ' + d.reason : ''}]`;
        if (d.k === 'github-repo') return `[GitHub Repo: ${d.fullName || d.name || ''}${d.stars != null ? ` (${d.stars}★)` : ''}]`;
        if (d.k === 'github-files') return `[GitHub Dateien: ${d.repo || ''} ${d.path || '/'} (${(d.items || []).length} Einträge)]`;
        if (d.k === 'github-issues') return `[GitHub ${d.isPr ? 'Pull Requests' : 'Issues'}: ${(d.items || []).length} Einträge]`;
        if (d.k === 'github-commit') return `[GitHub Aktion abgeschlossen: ${d.title || d.repo || ''}]`;
        if (d.k === 'tasks-list') return `[${d.source || 'Aufgaben'}: ${(d.items || []).length} Einträge]`;
        if (d.k === 'calendar-events') return `[${d.source || 'Kalender'}: ${(d.items || []).length} Termine]`;
        if (d.k === 'design-showcase') return `[${d.source || 'Design'}: ${d.title || (d.items || []).length + ' Elemente'}]`;
        if (d.k === 'payments-ledger') return `[${d.source || 'Zahlungen'}: ${(d.items || []).length} Einträge]`;
        if (d.k === 'gdrive-files') return `[Google Drive: ${d.file?.name || ((d.items || []).length + ' Dateien')}]`;
        return `[Konnektor-Karte: ${d.title || d.source || ''}]`;
    });
}

// ---------- 3. Lesbare Werkzeug-Titel & Kurz-Zusammenfassungen (Claude-Stil) ----------
const VERB_MAP = [
    [/^(get|read|fetch|show|view|retrieve)_?/i, 'Abrufen'],
    [/^(list|ls|browse)_?/i, 'Auflisten'],
    [/^(search|find|query|lookup)_?/i, 'Suchen'],
    [/^(create|add|new|insert|post|open)_?/i, 'Erstellen'],
    [/^(update|edit|patch|modify|set|change)_?/i, 'Aktualisieren'],
    [/^(push|commit|merge)_?/i, 'Pushen'],
    [/^(delete|remove|archive|close)_?/i, 'Entfernen'],
    [/^(send|notify|reply)_?/i, 'Senden']
];

function humanToolLabel(toolName) {
    const raw = String(toolName || '').trim();
    if (!raw) return 'Werkzeug';
    const clean = raw.replace(/^(github|gitlab|linear|jira|atlassian|todoist|asana|clickup|cal|calendly|figma|canva|stripe|paypal|square|drive|gdrive|mcp)[_.:-]+/i, '');
    const nice = clean.replace(/[_.-]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!nice) return raw;
    return nice.charAt(0).toUpperCase() + nice.slice(1);
}

function summarizeToolResult(toolName, resultText, isError) {
    if (isError) return 'Fehler bei der Ausführung';
    const parsed = safeJsonExtract(resultText);
    if (Array.isArray(parsed)) {
        return `${parsed.length} ${parsed.length === 1 ? 'Eintrag' : 'Einträge'} geladen`;
    }
    if (parsed && typeof parsed === 'object') {
        for (const k of ['items', 'results', 'issues', 'tasks', 'events', 'data', 'files', 'entries', 'nodes', 'repositories', 'bookings', 'charges', 'invoices', 'components']) {
            if (Array.isArray(parsed[k])) {
                const n = parsed[k].length;
                return `${n} ${n === 1 ? 'Eintrag' : 'Einträge'} geladen`;
            }
        }
        if (parsed.full_name || parsed.fullName) return String(parsed.full_name || parsed.fullName);
        if (parsed.title || parsed.name) return String(parsed.title || parsed.name).slice(0, 60);
        if (parsed.html_url || parsed.url) return 'Erfolgreich ausgeführt';
    }
    const lines = String(resultText || '').split('\n').filter(l => l.trim()).length;
    if (lines > 1) return `${lines} Zeilen empfangen`;
    for (const [re, label] of VERB_MAP) {
        if (re.test(String(toolName || ''))) return `${label} abgeschlossen`;
    }
    return 'Fertig';
}

// ---------- 4. Sicheres JSON-Auslesen aus MCP-Antworten ----------
function safeJsonExtract(text) {
    const raw = String(text || '').trim();
    if (!raw) return null;
    try { return JSON.parse(raw); } catch (_) {}
    const fence = raw.match(/```(?:json)?\s*\n([\s\S]*?)\n```/i);
    if (fence) {
        try { return JSON.parse(fence[1].trim()); } catch (_) {}
    }
    const startObj = raw.indexOf('{');
    const startArr = raw.indexOf('[');
    const start = startObj < 0 ? startArr : (startArr < 0 ? startObj : Math.min(startObj, startArr));
    if (start >= 0) {
        const end = raw[start] === '[' ? raw.lastIndexOf(']') : raw.lastIndexOf('}');
        if (end > start) {
            try { return JSON.parse(raw.slice(start, end + 1)); } catch (_) {}
        }
    }
    return null;
}

const safeHttps = (u) => {
    const s = String(u || '').trim();
    return /^https?:\/\//i.test(s) ? s : '';
};

// ---------- 5. GitHub Push / Write Detector & Zeilen-Diff-Generator ----------
const GH_WRITE_RE = /(push_files|create_or_update_file|update_file|create_file|delete_file|create_pull_request|merge_pull_request|create_branch|create_issue|update_issue|add_issue_comment|create_issue_comment|create_repository)/i;

function computeLineDiff(oldText, newText, maxLines = 120) {
    const oldStr = typeof oldText === 'string' ? oldText : '';
    const newStr = typeof newText === 'string' ? newText : '';
    const a = oldStr ? oldStr.replace(/\r\n/g, '\n').split('\n') : [];
    const b = newStr ? newStr.replace(/\r\n/g, '\n').split('\n') : [];
    const lines = [];
    if (!a.length) {
        for (let i = 0; i < Math.min(b.length, maxLines); i++) {
            lines.push({ t: '+', n: i + 1, text: b[i] });
        }
        return { lines, added: b.length, removed: 0, truncated: b.length > maxLines };
    }
    if (!b.length) {
        for (let i = 0; i < Math.min(a.length, maxLines); i++) {
            lines.push({ t: '-', n: i + 1, text: a[i] });
        }
        return { lines, added: 0, removed: a.length, truncated: a.length > maxLines };
    }
    // Kompakter zeilenbasierter Diff (Prefix/Suffix + Änderungsblock)
    let start = 0;
    while (start < a.length && start < b.length && a[start] === b[start]) start++;
    let endA = a.length - 1, endB = b.length - 1;
    while (endA >= start && endB >= start && a[endA] === b[endB]) { endA--; endB--; }

    const ctxStart = Math.max(0, start - 2);
    for (let i = ctxStart; i < start && lines.length < maxLines; i++) {
        lines.push({ t: ' ', n: i + 1, text: a[i] });
    }
    let removed = 0, added = 0;
    for (let i = start; i <= endA; i++) {
        removed++;
        if (lines.length < maxLines) lines.push({ t: '-', n: i + 1, text: a[i] });
    }
    for (let i = start; i <= endB; i++) {
        added++;
        if (lines.length < maxLines) lines.push({ t: '+', n: i + 1, text: b[i] });
    }
    const ctxEnd = Math.min(b.length, endB + 3);
    for (let i = endB + 1; i < ctxEnd && lines.length < maxLines; i++) {
        lines.push({ t: ' ', n: i + 1, text: b[i] });
    }
    return { lines, added, removed, truncated: (removed + added) > maxLines };
}

function buildGithubWritePreview({ server, catalogItem, tool, args }) {
    const isGh = (catalogItem?.special === 'github')
        || /github|gitlab|bitbucket/i.test(`${server?.catalogId || ''} ${server?.name || ''} ${server?.url || ''}`);
    if (!isGh || !GH_WRITE_RE.test(String(tool || ''))) return null;

    const a = (args && typeof args === 'object') ? args : {};
    const owner = a.owner || a.org || a.username || '';
    const repoName = a.repo || a.repository || a.name || '';
    const repo = repoName.includes('/') ? repoName : (owner && repoName ? `${owner}/${repoName}` : (repoName || owner || 'GitHub Repository'));
    const branch = a.branch || a.head || a.base || a.ref || 'main';
    const isPr = /pull_request/i.test(tool);
    const isIssue = /issue/i.test(tool) && !isPr;
    const isDelete = /delete/i.test(tool);

    const files = [];
    if (Array.isArray(a.files)) {
        for (const f of a.files.slice(0, 20)) {
            if (!f || typeof f !== 'object') continue;
            const p = String(f.path || f.filename || f.name || 'datei');
            const content = typeof f.content === 'string' ? f.content : '';
            const oldContent = typeof f.oldContent === 'string' ? f.oldContent : '';
            files.push({
                path: p,
                action: isDelete ? 'delete' : (oldContent ? 'modify' : 'write'),
                diff: computeLineDiff(oldContent, isDelete ? '' : content, 80)
            });
        }
    } else if (a.path || a.filename) {
        const content = typeof a.content === 'string' ? a.content : '';
        const oldContent = typeof a.oldContent === 'string' ? a.oldContent : '';
        files.push({
            path: String(a.path || a.filename),
            action: isDelete ? 'delete' : (a.sha ? 'modify' : 'write'),
            diff: computeLineDiff(oldContent, isDelete ? '' : content, 100)
        });
    }

    const messageField = 'message' in a ? 'message' : ('commit_message' in a ? 'commit_message' : (isPr || isIssue ? 'title' : 'message'));
    const defaultMsg = a.message || a.commit_message || a.title || (isDelete ? `Datei löschen: ${files[0]?.path || ''}` : `Update über Coden`);

    return {
        repo,
        branch,
        tool,
        kind: isPr ? 'pr' : isIssue ? 'issue' : isDelete ? 'delete' : 'push',
        actionLabel: isPr ? 'Pull Request erstellen' : isIssue ? 'Issue senden' : isDelete ? 'Datei löschen' : 'Jetzt pushen',
        messageField,
        message: String(defaultMsg),
        body: typeof a.body === 'string' ? a.body : '',
        baseBranch: a.base || '',
        files
    };
}

// ---------- 6. Spezial-Karten-Adapter aus echten MCP-Ergebnissen ----------
function buildGithubCard(tool, args, rawData, server) {
    const a = args || {};
    const repoFull = (a.owner && a.repo) ? `${a.owner}/${a.repo}` : (a.repo || a.repository || '');
    const branch = a.branch || a.ref || '';
    const tLow = String(tool || '').toLowerCase();

    // Commit / Push / PR erstellt
    if (GH_WRITE_RE.test(tLow) && rawData && typeof rawData === 'object') {
        const commitObj = rawData.commit || rawData;
        const url = safeHttps(rawData.html_url || rawData.url || commitObj?.html_url || rawData.content?.html_url);
        const sha = String(commitObj?.sha || rawData.sha || '').slice(0, 7);
        const files = Array.isArray(a.files) ? a.files.map(f => f.path).filter(Boolean) : (a.path ? [a.path] : []);
        return {
            k: 'github-commit',
            source: server?.name || 'GitHub',
            repo: repoFull || rawData.full_name || '',
            branch: branch || rawData.head?.ref || 'main',
            title: a.message || a.title || commitObj?.message || humanToolLabel(tool),
            sha,
            files: files.slice(0, 12),
            url
        };
    }

    const items = Array.isArray(rawData) ? rawData
        : (rawData && typeof rawData === 'object' ? (rawData.items || rawData.repos || rawData.repositories || rawData.tree || rawData.entries || rawData.files || null) : null);

    // Datei-Inhalt (get_file_contents liefert Objekt mit content/name/path)
    if (rawData && typeof rawData === 'object' && !Array.isArray(rawData) && (typeof rawData.content === 'string' || rawData.type === 'file')) {
        let decoded = rawData.content || '';
        if (rawData.encoding === 'base64' && decoded) {
            try {
                const clean = decoded.replace(/\s+/g, '');
                decoded = typeof atob === 'function' ? atob(clean) : Buffer.from(clean, 'base64').toString('utf8');
            } catch (_) {}
        }
        return {
            k: 'github-files',
            source: server?.name || 'GitHub',
            serverId: server?.id || '',
            repo: repoFull || '',
            branch: branch || 'main',
            path: rawData.path || a.path || rawData.name || '',
            file: {
                name: rawData.name || String(a.path || '').split('/').pop() || 'Datei',
                path: rawData.path || a.path || '',
                size: Number(rawData.size) || decoded.length,
                content: String(decoded).slice(0, 12000),
                url: safeHttps(rawData.html_url)
            },
            items: []
        };
    }

    // Datei-/Ordner-Liste
    if (Array.isArray(items) && items.length && (items[0]?.type === 'file' || items[0]?.type === 'dir' || items[0]?.type === 'blob' || items[0]?.type === 'tree' || /content|tree|file/i.test(tLow))) {
        const mapped = items.slice(0, 60).map(f => ({
            name: String(f.name || f.path || '').split('/').pop() || String(f.path || ''),
            path: String(f.path || f.name || ''),
            type: (f.type === 'dir' || f.type === 'tree') ? 'dir' : 'file',
            size: Number(f.size) || 0,
            url: safeHttps(f.html_url)
        })).sort((x, y) => (x.type === y.type ? x.name.localeCompare(y.name) : x.type === 'dir' ? -1 : 1));
        return {
            k: 'github-files',
            source: server?.name || 'GitHub',
            serverId: server?.id || '',
            repo: repoFull || '',
            branch: branch || 'main',
            path: a.path || '',
            items: mapped
        };
    }

    // Issues oder Pull Requests
    if (Array.isArray(items) && items.length && (items[0]?.number != null || /issue|pull|pr/i.test(tLow)) && (items[0]?.title != null)) {
        const isPr = /pull|pr/i.test(tLow) || items.some(x => x.pull_request || x.head || x.merged_at);
        return {
            k: 'github-issues',
            source: server?.name || 'GitHub',
            repo: repoFull || '',
            isPr,
            items: items.slice(0, 20).map(x => ({
                number: x.number,
                title: String(x.title || '').slice(0, 160),
                state: x.merged_at || x.merged ? 'merged' : String(x.state || 'open').toLowerCase(),
                author: x.user?.login || x.author?.login || x.author || '',
                labels: (Array.isArray(x.labels) ? x.labels.map(l => typeof l === 'string' ? l : l.name).filter(Boolean) : []).slice(0, 3),
                comments: Number(x.comments) || 0,
                updatedAt: x.updated_at || x.created_at || '',
                url: safeHttps(x.html_url || x.url)
            }))
        };
    }

    // Einzelnes Repo oder Repo-Liste
    if (rawData && typeof rawData === 'object' && !Array.isArray(rawData) && (rawData.full_name || rawData.stargazers_count != null || rawData.default_branch)) {
        return {
            k: 'github-repo',
            source: server?.name || 'GitHub',
            serverId: server?.id || '',
            fullName: rawData.full_name || repoFull || rawData.name || '',
            description: String(rawData.description || '').slice(0, 260),
            language: rawData.language || '',
            branch: rawData.default_branch || 'main',
            stars: Number(rawData.stargazers_count ?? rawData.stars ?? 0),
            forks: Number(rawData.forks_count ?? rawData.forks ?? 0),
            openIssues: Number(rawData.open_issues_count ?? rawData.openIssues ?? 0),
            private: !!rawData.private,
            updatedAt: rawData.updated_at || '',
            url: safeHttps(rawData.html_url || rawData.url)
        };
    }

    if (Array.isArray(items) && items.length && (items[0]?.full_name || items[0]?.fullName || items[0]?.stargazers_count != null || /repo/i.test(tLow))) {
        return {
            k: 'github-repo',
            source: server?.name || 'GitHub',
            serverId: server?.id || '',
            listMode: true,
            repos: items.slice(0, 15).map(r => ({
                fullName: r.full_name || r.fullName || r.name || '',
                description: String(r.description || '').slice(0, 180),
                language: r.language || '',
                branch: r.default_branch || r.branch || 'main',
                stars: Number(r.stargazers_count ?? r.stars ?? 0),
                private: !!r.private,
                url: safeHttps(r.html_url || r.url)
            }))
        };
    }
    return null;
}

function buildTasksCard(rawData, server, catalogItem) {
    const arr = Array.isArray(rawData) ? rawData
        : (rawData && typeof rawData === 'object'
            ? (rawData.issues || rawData.tasks || rawData.items || rawData.nodes || rawData.data || rawData.results || (rawData.title || rawData.summary || rawData.content ? [rawData] : null))
            : null);
    if (!Array.isArray(arr) || !arr.length) return null;
    const mapped = arr.slice(0, 25).map((x, idx) => {
        if (!x || typeof x !== 'object') return null;
        const f = x.fields && typeof x.fields === 'object' ? x.fields : x;
        const title = f.summary || f.title || f.content || f.name || '';
        if (!title) return null;
        const stateRaw = typeof f.state === 'object' ? f.state?.name : (typeof f.status === 'object' ? f.status?.name : (f.state || f.status || ''));
        const done = Boolean(f.is_completed || f.completed || f.done || /done|closed|complete|erledigt|resolved/i.test(String(stateRaw)));
        const prioRaw = typeof f.priority === 'object' ? f.priority?.name : f.priorityLabel || f.priority || '';
        const assignee = typeof f.assignee === 'object' ? (f.assignee?.displayName || f.assignee?.name || '') : (f.assignee || '');
        const due = typeof f.due === 'object' ? (f.due?.string || f.due?.date || '') : (f.dueDate || f.due_date || f.duedate || '');
        return {
            id: String(x.identifier || x.key || x.id || idx + 1),
            title: String(title).slice(0, 180),
            status: String(stateRaw || (done ? 'Erledigt' : 'Offen')).slice(0, 40),
            done,
            priority: String(prioRaw || '').slice(0, 24),
            assignee: String(assignee || '').slice(0, 40),
            due: String(due || '').slice(0, 32),
            url: safeHttps(x.url || x.html_url || x.permalink)
        };
    }).filter(Boolean);
    if (!mapped.length) return null;
    return {
        k: 'tasks-list',
        source: server?.name || catalogItem?.name || 'Aufgaben',
        catalogId: server?.catalogId || catalogItem?.id || '',
        domain: catalogItem?.domain || '',
        items: mapped
    };
}

function buildCalendarCard(rawData, server, catalogItem) {
    const arr = Array.isArray(rawData) ? rawData
        : (rawData && typeof rawData === 'object'
            ? (rawData.events || rawData.bookings || rawData.collection || rawData.items || rawData.data || rawData.slots || (rawData.start || rawData.startTime || rawData.start_time ? [rawData] : null))
            : null);
    if (!Array.isArray(arr) || !arr.length) return null;
    const mapped = arr.slice(0, 20).map((e, idx) => {
        if (!e || typeof e !== 'object') return null;
        const start = e.start?.dateTime || e.start?.date || e.startTime || e.start_time || e.start || '';
        const end = e.end?.dateTime || e.end?.date || e.endTime || e.end_time || e.end || '';
        const title = e.summary || e.title || e.name || e.eventType?.title || (start ? 'Termin' : '');
        if (!title && !start) return null;
        const loc = e.location || e.meetingUrl || e.meeting_url || e.hangoutLink || e.join_url || '';
        const attendees = Array.isArray(e.attendees) ? e.attendees.map(a => a.name || a.email || a).filter(Boolean).slice(0, 4) : [];
        return {
            id: String(e.id || e.uid || idx + 1),
            title: String(title).slice(0, 160),
            start: String(start).slice(0, 40),
            end: String(end).slice(0, 40),
            status: String(e.status || 'confirmed').slice(0, 24),
            location: String(loc).slice(0, 200),
            attendees,
            url: safeHttps(e.htmlLink || e.url || e.meetingUrl || e.join_url)
        };
    }).filter(Boolean);
    if (!mapped.length) return null;
    return {
        k: 'calendar-events',
        source: server?.name || catalogItem?.name || 'Kalender',
        catalogId: server?.catalogId || catalogItem?.id || '',
        domain: catalogItem?.domain || '',
        items: mapped
    };
}

function extractHexColors(obj, found = new Set()) {
    if (!obj || found.size >= 10) return found;
    if (typeof obj === 'string') {
        for (const m of obj.matchAll(/#([0-9a-fA-F]{6})\b/g)) {
            if (found.size < 10) found.add('#' + m[1].toUpperCase());
        }
        return found;
    }
    if (Array.isArray(obj)) {
        for (const x of obj.slice(0, 40)) extractHexColors(x, found);
    } else if (typeof obj === 'object') {
        if (typeof obj.r === 'number' && typeof obj.g === 'number' && typeof obj.b === 'number' && obj.r <= 1 && obj.g <= 1 && obj.b <= 1) {
            const hex = '#' + [obj.r, obj.g, obj.b].map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
            found.add(hex);
        }
        for (const v of Object.values(obj).slice(0, 30)) extractHexColors(v, found);
    }
    return found;
}

function buildDesignCard(rawData, server, catalogItem) {
    if (!rawData || typeof rawData !== 'object') return null;
    const arr = Array.isArray(rawData) ? rawData
        : (rawData.designs || rawData.files || rawData.nodes || rawData.components || rawData.items || rawData.frames || rawData.data || null);
    const colors = [...extractHexColors(rawData)];
    const items = [];
    if (Array.isArray(arr)) {
        for (const x of arr.slice(0, 12)) {
            if (!x || typeof x !== 'object') continue;
            items.push({
                name: String(x.name || x.title || x.id || 'Element').slice(0, 120),
                type: String(x.type || x.kind || 'Design').slice(0, 32),
                thumb: safeHttps(x.thumbnail_url || x.thumbnailUrl || x.thumbnail?.url || x.imageUrl || x.preview_url),
                url: safeHttps(x.url || x.edit_url || x.urls?.edit_url || x.urls?.view_url || x.html_url),
                updatedAt: String(x.lastModified || x.updated_at || '').slice(0, 32)
            });
        }
    } else if (rawData.name || rawData.title || rawData.document) {
        const doc = rawData.document || rawData;
        const children = Array.isArray(doc.children) ? doc.children.slice(0, 8) : [];
        items.push({
            name: String(rawData.name || rawData.title || 'Design-Datei').slice(0, 120),
            type: String(rawData.type || 'Datei').slice(0, 32),
            thumb: safeHttps(rawData.thumbnailUrl || rawData.thumbnail_url),
            url: safeHttps(rawData.url || rawData.edit_url),
            updatedAt: String(rawData.lastModified || '').slice(0, 32)
        });
        for (const c of children) {
            if (c?.name) items.push({ name: String(c.name).slice(0, 100), type: String(c.type || 'Frame').slice(0, 28), thumb: '', url: '' });
        }
    }
    if (!items.length && !colors.length) return null;
    return {
        k: 'design-showcase',
        source: server?.name || catalogItem?.name || 'Design',
        catalogId: server?.catalogId || catalogItem?.id || '',
        domain: catalogItem?.domain || '',
        title: String(rawData.name || rawData.title || `${server?.name || 'Design'} Übersicht`).slice(0, 140),
        colors,
        items
    };
}

function formatMoney(amount, currency = 'EUR', minorUnit = true) {
    const num = Number(amount);
    if (!Number.isFinite(num)) return String(amount || '');
    const val = minorUnit ? num / 100 : num;
    const cur = String(currency || 'EUR').toUpperCase();
    try {
        return new Intl.NumberFormat('de-DE', { style: 'currency', currency: cur }).format(val);
    } catch (_) {
        return `${val.toFixed(2)} ${cur}`;
    }
}

function buildPaymentsCard(rawData, server, catalogItem) {
    const arr = Array.isArray(rawData) ? rawData
        : (rawData && typeof rawData === 'object'
            ? (rawData.data || rawData.invoices || rawData.charges || rawData.payments || rawData.orders || rawData.items || rawData.transactions
                || (rawData.amount != null || rawData.amount_due != null || rawData.total != null ? [rawData] : null))
            : null);
    if (!Array.isArray(arr) || !arr.length) return null;
    let totalMinor = 0;
    let mainCurrency = 'EUR';
    const mapped = arr.slice(0, 20).map((x, idx) => {
        if (!x || typeof x !== 'object') return null;
        const minor = x.amount_paid ?? x.amount_due ?? x.amount ?? x.unit_amount ?? x.total_money?.amount;
        const major = x.total ?? x.value ?? x.amount?.value;
        const cur = String(x.currency || x.total_money?.currency || x.amount?.currency_code || 'EUR').toUpperCase();
        mainCurrency = cur;
        let displayAmt = '';
        if (minor != null && Number.isFinite(Number(minor))) {
            totalMinor += Number(minor);
            displayAmt = formatMoney(minor, cur, true);
        } else if (major != null && Number.isFinite(Number(major))) {
            totalMinor += Math.round(Number(major) * 100);
            displayAmt = formatMoney(major, cur, false);
        } else {
            return null;
        }
        const statusRaw = String(x.status || (x.paid ? 'paid' : 'open')).toLowerCase();
        const label = x.customer_name || x.customer_email || x.description || x.name || x.number || x.id || `Posten ${idx + 1}`;
        const created = typeof x.created === 'number' ? new Date(x.created * 1000).toISOString().slice(0, 10) : String(x.created_at || x.create_time || '').slice(0, 10);
        return {
            id: String(x.number || x.id || idx + 1).slice(0, 32),
            label: String(label).slice(0, 120),
            amount: displayAmt,
            status: statusRaw,
            date: created,
            url: safeHttps(x.hosted_invoice_url || x.receipt_url || x.url)
        };
    }).filter(Boolean);
    if (!mapped.length) return null;
    return {
        k: 'payments-ledger',
        source: server?.name || catalogItem?.name || 'Zahlungen',
        catalogId: server?.catalogId || catalogItem?.id || '',
        domain: catalogItem?.domain || '',
        totalFormatted: formatMoney(totalMinor, mainCurrency, true),
        count: mapped.length,
        items: mapped
    };
}

function buildGdriveCard(tool, args, rawData, server) {
    if (!rawData || typeof rawData !== 'object') return null;
    const a = args || {};
    const tLow = String(tool || '').toLowerCase();

    if (rawData.action && rawData.file) {
        const f = rawData.file;
        return {
            k: 'gdrive-files',
            source: server?.name || 'Google Drive',
            mode: 'action',
            action: String(rawData.action),
            file: {
                id: String(f.id || ''),
                name: String(f.name || 'Datei'),
                mimeType: String(f.mimeType || ''),
                size: Number(f.size) || 0,
                modifiedTime: String(f.modifiedTime || ''),
                webViewLink: safeHttps(f.webViewLink)
            },
            items: []
        };
    }

    const singleFile = rawData.file && typeof rawData.file === 'object'
        ? rawData.file
        : ((!Array.isArray(rawData) && rawData.id && (typeof rawData.content === 'string' || rawData.isBinary || /read_file/i.test(tLow))) ? rawData : null);
    if (singleFile) {
        return {
            k: 'gdrive-files',
            source: server?.name || 'Google Drive',
            mode: 'file',
            file: {
                id: String(singleFile.id || ''),
                name: String(singleFile.name || 'Datei'),
                mimeType: String(singleFile.mimeType || ''),
                size: Number(singleFile.size) || 0,
                modifiedTime: String(singleFile.modifiedTime || ''),
                webViewLink: safeHttps(singleFile.webViewLink),
                content: typeof singleFile.content === 'string' ? singleFile.content.slice(0, 12000) : '',
                truncated: Boolean(singleFile.truncated),
                isBinary: Boolean(singleFile.isBinary),
                note: String(singleFile.note || '')
            },
            items: []
        };
    }

    const arr = Array.isArray(rawData) ? rawData : (Array.isArray(rawData.files) ? rawData.files : (Array.isArray(rawData.items) ? rawData.items : null));
    if (Array.isArray(arr)) {
        const mapped = arr.slice(0, 50).map(f => ({
            id: String(f.id || ''),
            name: String(f.name || 'Unbenannt'),
            mimeType: String(f.mimeType || ''),
            size: Number(f.size) || 0,
            modifiedTime: String(f.modifiedTime || ''),
            webViewLink: safeHttps(f.webViewLink),
            owner: String(f.owner || '')
        }));
        return {
            k: 'gdrive-files',
            source: server?.name || 'Google Drive',
            mode: 'list',
            query: String(rawData.query || a.query || ''),
            folderId: String(rawData.folderId || a.folderId || ''),
            items: mapped
        };
    }
    return null;
}

function buildCardFromToolResult({ server, catalogItem, specialKind, tool, args, result, resultText }) {
    if (result?.isError) return null;
    const kind = specialKind || catalogItem?.special || null;
    if (!kind) return null;
    const rawData = result?.structured || safeJsonExtract(resultText);
    if (!rawData) return null;
    if (kind === 'github') return buildGithubCard(tool, args, rawData, server);
    if (kind === 'gdrive') return buildGdriveCard(tool, args, rawData, server);
    if (kind === 'tasks') return buildTasksCard(rawData, server, catalogItem);
    if (kind === 'calendar') return buildCalendarCard(rawData, server, catalogItem);
    if (kind === 'design') return buildDesignCard(rawData, server, catalogItem);
    if (kind === 'payments') return buildPaymentsCard(rawData, server, catalogItem);
    return null;
}

function buildSuggestCard(catalogItem, reason, originalPrompt = '') {
    if (!catalogItem) return null;
    return {
        k: 'suggest',
        id: catalogItem.id,
        name: catalogItem.name,
        domain: catalogItem.domain || '',
        icon: catalogItem.icon || 'hub',
        auth: catalogItem.auth || 'oauth',
        desc: catalogItem.desc || '',
        reason: String(reason || catalogItem.desc || '').slice(0, 240),
        prompt: String(originalPrompt || '').slice(0, 600)
    };
}

// ---------- 6. Scharfe Inline-Marken-SVGs für häufige Konnektoren (kein weißes Favicon-Kästchen) ----------
const BRAND_SVGS = {
    github: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2C6.475 2 2 6.475 2 12c0 4.425 2.862 8.162 6.838 9.488.5.087.687-.213.687-.476 0-.237-.013-1.024-.013-1.862-2.512.463-3.162-.612-3.362-1.175-.113-.288-.6-1.175-1.025-1.413-.35-.187-.85-.65-.013-.662.788-.013 1.35.725 1.538 1.025.9 1.512 2.337 1.087 2.912.825.088-.65.35-1.087.638-1.337-2.225-.25-4.55-1.113-4.55-4.938 0-1.088.387-1.987 1.025-2.687-.1-.25-.45-1.275.1-2.65 0 0 .837-.263 2.75 1.024a9.28 9.28 0 0 1 2.5-.337c.85 0 1.7.112 2.5.337 1.912-1.3 2.75-1.024 2.75-1.024.55 1.375.2 2.4.1 2.65.637.7 1.025 1.587 1.025 2.687 0 3.838-2.338 4.688-4.563 4.938.363.312.675.912.675 1.85 0 1.337-.012 2.412-.012 2.75 0 .262.187.575.687.475A10.013 10.013 0 0 0 22 12c0-5.525-4.475-10-10-10Z"/></svg>',
    linear: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#5E6AD2" d="M2.27 13.73a9.97 9.97 0 0 0 8 8l-8-8Zm-.24-2.55 10.79 10.79c.45-.04.9-.12 1.33-.23L2.26 9.85c-.11.43-.19.88-.23 1.33Zm.85-3.17 13.11 13.11c.36-.15.72-.32 1.06-.52L3.4 6.95c-.2.34-.37.7-.52 1.06Zm1.42-2.42L18.41 19.7A10 10 0 0 0 4.3 5.59Z"/></svg>',
    figma: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#F24E1E" d="M8.5 3h3.5v6H8.5a3 3 0 1 1 0-6Z"/><path fill="#FF7262" d="M12 3h3.5a3 3 0 1 1 0 6H12V3Z"/><path fill="#A259FF" d="M8.5 9H12v6H8.5a3 3 0 1 1 0-6Z"/><path fill="#1ABCFE" d="M15.5 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6Z"/><path fill="#0ACF83" d="M8.5 15H12v3a3 3 0 1 1-3.5-3Z"/></svg>',
    canva: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#00C4CC"/><path fill="#fff" d="M15.6 14.3c-.4.7-1.5 2.1-3.4 2.1-2.1 0-3.7-1.6-3.7-4.1 0-2.8 1.9-4.7 4.2-4.7 1.3 0 2.3.7 2.3 1.7 0 .7-.5 1.2-1.1 1.2-.5 0-.8-.3-.9-.7-.1-.5-.4-.7-.9-.7-1.1 0-1.9 1.2-1.9 3 0 1.6.8 2.6 2 2.6 1 0 1.7-.7 2.2-1.4.2-.3.6-.4.9-.2.4.2.5.7.3 1.2Z"/></svg>',
    stripe: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="2" width="20" height="20" rx="5" fill="#635BFF"/><path fill="#fff" d="M11.3 9.7c0-.7.6-1 1.5-1 1.3 0 2.9.4 4.1 1.1V6.1c-1.4-.5-2.7-.8-4.1-.8-3.4 0-5.6 1.8-5.6 4.7 0 4.5 6.2 3.8 6.2 5.7 0 .8-.7 1.1-1.7 1.1-1.5 0-3.3-.6-4.7-1.4v3.8c1.6.7 3.2 1 4.7 1 3.5 0 5.9-1.7 5.9-4.7 0-4.9-6.3-4-6.3-5.8Z"/></svg>',
    notion: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4.8 4.2 15.6 3c1-.1 1.4.1 2 .5l2.2 1.6c.4.3.5.5.5.9v13.2c0 .9-.3 1.4-1.3 1.5l-12.5.8c-.8.1-1.2-.1-1.7-.6l-1.9-2.4c-.4-.5-.6-.9-.6-1.5V5.5c0-.7.4-1.2 1.5-1.3Zm1.6 2.8v11.6l11.6-.7V6.3L6.4 7Zm2.2 2h2l3.4 5.2V9h1.8v8.2h-1.8l-3.6-5.4v5.4H8.6V9Z"/></svg>',
    slack: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#E01E5A" d="M6.2 14.7a1.8 1.8 0 1 1-1.8-1.8h1.8v1.8Zm.9 0a1.8 1.8 0 0 1 3.6 0v4.5a1.8 1.8 0 1 1-3.6 0v-4.5Z"/><path fill="#36C5F0" d="M9.3 6.2a1.8 1.8 0 1 1 1.8-1.8v1.8H9.3Zm0 .9a1.8 1.8 0 0 1 0 3.6H4.8a1.8 1.8 0 1 1 0-3.6h4.5Z"/><path fill="#2EB67D" d="M17.8 9.3a1.8 1.8 0 1 1 1.8 1.8h-1.8V9.3Zm-.9 0a1.8 1.8 0 0 1-3.6 0V4.8a1.8 1.8 0 1 1 3.6 0v4.5Z"/><path fill="#ECB22E" d="M14.7 17.8a1.8 1.8 0 1 1-1.8 1.8v-1.8h1.8Zm0-.9a1.8 1.8 0 0 1 0-3.6h4.5a1.8 1.8 0 1 1 0 3.6h-4.5Z"/></svg>',
    atlassian: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#2684FF" d="M8.6 11.4c-.3-.4-.9-.4-1.1.1L3.2 20c-.2.5.1 1 .6 1h6.2c.3 0 .6-.2.7-.5 1.3-2.7.5-6.6-2.1-9.1Zm3.8-8.1c-1.5 2.4-1.6 5.5-.4 8.2l4.4 9c.1.3.4.5.7.5h6.1c.5 0 .9-.5.6-1l-10-16.7c-.3-.5-1.1-.5-1.4 0Z"/></svg>',
    todoist: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="2" width="20" height="20" rx="5" fill="#E44332"/><path fill="#fff" d="M6 9.3 9.7 11.5 18 6.7v2.1L9.7 13.6 6 11.4V9.3Zm0 4.1 3.7 2.2 8.3-4.8v2.1l-8.3 4.8L6 15.5v-2.1Z"/></svg>',
    calcom: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="2" width="20" height="20" rx="5" fill="currentColor"/><path fill="var(--bg-surface, #161616)" d="M9.6 15.6c-2.2 0-3.7-1.5-3.7-3.6s1.5-3.6 3.7-3.6c1.5 0 2.7.7 3.2 1.9l-1.5.7c-.3-.6-.9-1-1.7-1-1.2 0-2 .8-2 2s.8 2 2 2c.8 0 1.4-.4 1.7-1l1.5.7c-.5 1.2-1.7 1.9-3.2 1.9Zm5.5-.1c-1.1 0-1.9-.6-1.9-1.6 0-1 .8-1.5 2.1-1.6l1.3-.1v-.2c0-.6-.4-.9-1-.9-.5 0-.9.2-1.1.6l-1.2-.6c.4-.9 1.2-1.4 2.4-1.4 1.5 0 2.4.8 2.4 2.2v3.5h-1.4v-.6c-.4.5-1 .7-1.6.7Zm.4-1.2c.6 0 1.1-.4 1.1-1v-.2l-.9.1c-.6.1-.9.2-.9.6 0 .3.3.5.7.5Z"/></svg>',
    vercel: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 4 21 20H3L12 4Z"/></svg>',
    supabase: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#3ECF8E" d="M13.5 20.8c-.6.7-1.8.3-1.8-.6V13h7.9c1.1 0 1.7 1.3 1 2.1l-7.1 5.7Z"/><path fill="#24B47E" d="M10.5 3.2c.6-.7 1.8-.3 1.8.6V11H4.4c-1.1 0-1.7-1.3-1-2.1l7.1-5.7Z"/></svg>',
    discord: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#5865F2" d="M19.3 5.4A16.4 16.4 0 0 0 15.2 4l-.5 1a15.2 15.2 0 0 0-5.4 0L8.8 4a16.4 16.4 0 0 0-4.1 1.4C2.1 9.3 1.4 13.1 1.7 16.8a16.5 16.5 0 0 0 5 2.5l1.1-1.8c-.6-.2-1.2-.5-1.7-.9l.4-.3c3.3 1.5 6.9 1.5 10.2 0l.4.3c-.5.4-1.1.7-1.7.9l1.1 1.8a16.5 16.5 0 0 0 5-2.5c.4-4.3-.7-8.1-2.2-11.4ZM8.7 14.5c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2Zm6.6 0c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2Z"/></svg>',
    spotify: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#1DB954"/><path fill="none" stroke="#111" stroke-width="1.8" stroke-linecap="round" d="M7.3 9.7c3.3-.9 6.9-.6 9.6.8M8 12.8c2.6-.7 5.5-.5 7.7.7M8.8 15.7c2-.5 4.2-.3 6 .5"/></svg>',
    gitlab: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#FC6D26" d="m21.6 13.4-1-3.1-2-6.1a.5.5 0 0 0-.9 0l-2 6.1H8.3l-2-6.1a.5.5 0 0 0-.9 0l-2 6.1-1 3.1a1 1 0 0 0 .4 1.1L12 21l9.2-6.5a1 1 0 0 0 .4-1.1Z"/></svg>',
    gdrive: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#0066DA" d="M4.6 19.3 7.8 14h13.4l-3.2 5.3H4.6Z"/><path fill="#00AC47" d="M8.8 4.7 2 16.5l2.6 2.8 6.8-11.8-2.6-2.8Z"/><path fill="#EA4335" d="M18 19.3 21.2 14h-6.4l3.2 5.3Z"/><path fill="#00832D" d="M4.6 19.3 7.8 14 5.2 11.2 2 16.5l2.6 2.8Z"/><path fill="#2684FC" d="M14.8 14H7.8l-3.2 5.3h13.4L14.8 14Z"/><path fill="#FFBA00" d="M15.2 4.7H8.8l6 10.4 3.2-5.3-2.8-5.1Z"/></svg>',
    google: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.9h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.4Z"/><path fill="#34A853" d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.9-1.8-5.7-4.2H3v2.6A10 10 0 0 0 12 22Z"/><path fill="#FBBC05" d="M6.3 13.9A6 6 0 0 1 6 12c0-.7.1-1.3.3-1.9V7.5H3A10 10 0 0 0 2 12c0 1.6.4 3.1 1 4.5l3.3-2.6Z"/><path fill="#EA4335" d="M12 5.9c1.5 0 2.8.5 3.8 1.5l2.9-2.9A9.9 9.9 0 0 0 12 2 10 10 0 0 0 3 7.5l3.3 2.6C7.1 7.7 9.4 5.9 12 5.9Z"/></svg>',
    wikipedia: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3.2 6h3.2l.4 1.1-.8.2 2.4 7 2-4.6-1-2.4-.8-.2L9 6h3.2l.3 1.1-.8.2 1.2 2.9 1.3-2.9-.8-.2L13.7 6h3l.3 1.1-.8.2 2.2 6.8 2.2-6.8-.9-.2L20 6h2.8l-.3 1.1-.8.2-3.5 10.7h-1.1l-2.3-6.6-2.4 6.6h-1.1L7.8 7.3 7 7.1 6.7 6Z"/></svg>',
    hackernews: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="2" width="20" height="20" rx="4" fill="#FF6600"/><path fill="#fff" d="M7.3 6.5h2.2l2.5 5 2.5-5h2.2l-3.7 7v4h-2v-4l-3.7-7Z"/></svg>',
    npm: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="6" width="20" height="12" rx="2.5" fill="#CB3837"/><path fill="#fff" d="M5.5 9h3.8v6H7.9v-4.5H6.9V15H5.5V9Zm4.8 0h3.8v4.5h-1.9V15h-1.9V9Zm1.9 1.5v1.5h.6v-1.5h-.6Zm2.9-1.5H19v6h-1.4v-4.5h-.9V15h-1.1v-4.5h-.9V15h-1.6V9Z"/></svg>',
    arxiv: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="2" width="20" height="20" rx="5" fill="#B31B1B"/><path fill="#fff" d="m7.2 6.6 4.8 5.2 4.8-5.2 1.4 1.4-4.8 5 4.8 5-1.4 1.4-4.8-5-4.8 5-1.4-1.4 4.8-5-4.8-5 1.4-1.4Z"/></svg>'
};

const BRAND_RULES = [
    [/github(?:copilot)?\.com|\bgithub\b/i, 'github'],
    [/linear\.app|\blinear\b/i, 'linear'],
    [/figma\.com|\bfigma\b/i, 'figma'],
    [/canva\.com|\bcanva\b/i, 'canva'],
    [/stripe\.com|\bstripe\b/i, 'stripe'],
    [/notion\.(so|site|com)|\bnotion\b/i, 'notion'],
    [/slack\.com|\bslack\b/i, 'slack'],
    [/atlassian\.(com|net)|\bjira\b|\bconfluence\b|\batlassian\b/i, 'atlassian'],
    [/todoist\.com|\btodoist\b/i, 'todoist'],
    [/^cal\.com$|\bcal\.com\b|^calcom$/i, 'calcom'],
    [/vercel\.com|\bvercel\b/i, 'vercel'],
    [/supabase\.(com|io)|\bsupabase\b/i, 'supabase'],
    [/discord\.(com|gg)|\bdiscord\b/i, 'discord'],
    [/spotify\.com|\bspotify\b/i, 'spotify'],
    [/gitlab\.com|\bgitlab\b/i, 'gitlab'],
    [/drive\.google\.com|google[\s_-]*drive|\bgdrive\b/i, 'gdrive'],
    [/(calendar|docs|mail|sheets)\.google\.com|gmail\.com|^google$/i, 'google'],
    [/wikipedia\.org|\bwikipedia\b/i, 'wikipedia'],
    [/ycombinator\.com|hacker[\s_-]*news|\bhackernews\b/i, 'hackernews'],
    [/npmjs\.(com|org)|\bnpm\b/i, 'npm'],
    [/arxiv\.org|\barxiv\b/i, 'arxiv']
];

function brandSvg(domainOrId) {
    const raw = String(domainOrId || '').trim().toLowerCase();
    if (!raw) return null;
    for (const [re, key] of BRAND_RULES) {
        if (re.test(raw)) return BRAND_SVGS[key] || null;
    }
    return null;
}

// ---------- 7. Schutz vor gefälschten Werkzeug-Schritten & Halluzinationen ----------
const FAKE_TOOL_DETAILS_RE = /<details\b[^>]*class\s*=\s*["'][^"']*\btool-(?:step|group)\b[^>]*>[\s\S]*?(?:<\/details>|$)/gi;
const FAKE_TOOL_DIV_RE = /<div\b[^>]*class\s*=\s*["'][^"']*\btool-step\b[^>]*>[\s\S]*?(?:<\/div>\s*<\/div>|<\/div>|$)/gi;

// Nur als Text behauptete Werkzeug-Aufrufe, z. B. „[Werkzeug bereits ausgeführt: GitHub · Push files]“,
// „[Tool: …]“, „[MCP-Aufruf: …]“ – schwache Modelle schreiben so etwas statt eines echten <mcp_call>.
const FAKE_TOOL_TEXT_RE = /^[ \t>*_-]*\[(?:werkzeug|tool|tools|mcp|aufruf|tool[ -]?call|function[ -]?call|konnektor)\b[^\]\n]{0,240}\][ \t*_]*$/gim;
const FAKE_TOOL_TEXT_OPEN_RE = /\n?[ \t>*_-]*\[(?:werkzeug|tool|mcp|aufruf|konnektor)\b[^\]\n]{0,240}$/i;

function stripFakeToolMarkup(text) {
    const raw = String(text || '');
    let hadFakeToolStep = false;
    const claimed = [];
    const cleaned = raw
        .replace(FAKE_TOOL_DETAILS_RE, () => { hadFakeToolStep = true; return ''; })
        .replace(FAKE_TOOL_DIV_RE, () => { hadFakeToolStep = true; return ''; })
        .replace(/<(?:details|div)\b[^>]*class\s*=\s*["'][^"']*\btool-(?:step|group)\b[^>]*$/i, () => { hadFakeToolStep = true; return ''; })
        .replace(FAKE_TOOL_TEXT_RE, (m) => { hadFakeToolStep = true; claimed.push(m.replace(/^[^[]*\[|\][^\]]*$/g, '').trim()); return ''; })
        .replace(FAKE_TOOL_TEXT_OPEN_RE, (m) => { hadFakeToolStep = true; return ''; });
    return { text: cleaned.replace(/\n{3,}/g, '\n\n').trim(), hadFakeToolStep, claimed };
}

function cleanHistoryToolMarkup(text) {
    let s = String(text || '');
    s = s.replace(/<details\b[^>]*class\s*=\s*["'][^"']*\btool-(?:step|group)\b[^>]*>([\s\S]*?)<\/details>/gi, (m, inner) => {
        const srcM = m.match(/data-src\s*=\s*["']([^"']+)["']/i);
        const titleM = inner.match(/<b[^>]*>([^<]+)<\/b>/i);
        // Früher stand hier „[Werkzeug bereits ausgeführt: …]“ – schwache Modelle haben das nachgeahmt und Werkzeug-Aufrufe
        // nur noch als Text behauptet, statt sie wirklich aufzurufen. Deshalb verschwindet der Schritt im Verlauf ganz.
        return '';
    });
    // Alte, schon so gespeicherte Marker ebenfalls entfernen
    s = s.replace(FAKE_TOOL_TEXT_RE, '');
    s = s.replace(/<div\b[^>]*class\s*=\s*["'][^"']*\btool-step\b[^>]*>[\s\S]*?<\/div>\s*(?:<\/div>)?/gi, '');
    s = s.replace(/<browser\b([^>]*)>[\s\S]*?<\/browser>/gi, (_, attrs) => {
        const title = readAttr(attrs, 'title') || readAttr(attrs, 'domain') || readAttr(attrs, 'url');
        return title ? `[Webseiten-Vorschau: ${title}]` : '';
    });
    return s.replace(/\n{3,}/g, '\n\n').trim();
}

function serverDomainsFor(server, catalog) {
    const out = new Set();
    const catItem = (server?.catalogId && catalog?.byId?.(server.catalogId))
        || (server && catalog?.LIBRARY?.find(x => catalog.sameServer?.(server, x)))
        || (server?.name && catalog?.findByQuery?.(server.name))
        || null;
    const d1 = catItem && catalog?.domainOf?.(catItem);
    const d2 = server && catalog?.domainOf?.(server);
    if (d1) out.add(String(d1).toLowerCase().replace(/^www\./, ''));
    if (d2) out.add(String(d2).toLowerCase().replace(/^www\./, ''));
    if (server?.catalogId === 'github' || /github/i.test(`${server?.name || ''} ${server?.url || ''}`)) {
        out.add('github.com');
    }
    if (server?.native === 'gdrive' || server?.catalogId === 'google-drive' || /drive/i.test(String(server?.name || ''))) {
        out.add('drive.google.com');
    }
    return [...out];
}

function stripFakeConnectorBrowser(text, activeServers = [], catalog = null) {
    const raw = String(text || '');
    if (!/<browser\b/i.test(raw) || !Array.isArray(activeServers) || !activeServers.length) {
        return { text: raw, hadFakeBrowser: false, matchedServer: null };
    }
    let hadFakeBrowser = false;
    let matchedServer = null;
    const cleaned = raw.replace(/<browser\b([^>]*)>[\s\S]*?<\/browser>/gi, (m, attrs) => {
        const url = readAttr(attrs, 'url').toLowerCase();
        const dom = readAttr(attrs, 'domain').toLowerCase().replace(/^www\./, '');
        const title = readAttr(attrs, 'title').toLowerCase();
        for (const srv of activeServers) {
            const doms = serverDomainsFor(srv, catalog);
            const srvName = String(srv.name || '').toLowerCase();
            if (doms.some(d => (dom && (dom === d || dom.endsWith('.' + d))) || (url && url.includes(d)))
                || (srvName.length >= 4 && title.includes(srvName))) {
                hadFakeBrowser = true;
                if (!matchedServer) matchedServer = srv;
                return '';
            }
        }
        return m;
    });
    return { text: cleaned.replace(/\n{3,}/g, '\n\n').trim(), hadFakeBrowser, matchedServer };
}

// Ist die Nachricht eine Folgefrage zum vorigen Thema („und hab ich auch eins namens X?“, „gibt es noch …“)?
const FOLLOW_UP_RE = /^\s*(und|auch|aber|oder|noch|ok|okay|achso|ach so|dann|gibt es|gibts|hab(?:e)? ich|hast du|ist|sind|welche|wie viele|wieviele|was ist mit|und was|zeig|nochmal|mehr)\b|\b(auch|noch|namens|heißt|heisst|genannt|davon|dazu|darin|darauf|dort|dem|das da|die da)\b/i;
function isFollowUp(text) {
    const t = String(text || '').trim();
    return t.length > 0 && t.length <= 160 && FOLLOW_UP_RE.test(t);
}
// Welcher Konnektor war im vorigen Wortwechsel im Spiel? (Werkzeug-Schritt, Spezial-Karte oder Name im Text)
function serverFromPrevious(previousText, activeServers = []) {
    const p = String(previousText || '');
    if (!p.trim() || !activeServers.length) return null;
    const low = p.toLowerCase();
    let best = null, bestScore = 0;
    for (const srv of activeServers) {
        const name = String(srv.name || '').toLowerCase();
        let sc = 0;
        if (name.length >= 3) {
            if (new RegExp(`<mcp_call[^>]*server\\s*=\\s*["']?${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(p)) sc += 60;
            if (low.includes(`data-src="${name}"`) || low.includes(`ausgeführt: ${name}`) || low.includes(`· ${name}`)) sc += 40;
            if (low.includes(name)) sc += 10;
        }
        const isGh = srv.catalogId === 'github' || /github/i.test(`${srv.name || ''} ${srv.url || ''}`);
        if (isGh && /\b(repo|repos|repositor(y|ies)|github)\b/i.test(p)) sc += 25;
        const isGd = srv.native === 'gdrive' || srv.catalogId === 'google-drive';
        if (isGd && /\b(google\s*drive|drive)\b/i.test(p)) sc += 25;
        if (sc > bestScore) { bestScore = sc; best = srv; }
    }
    return bestScore >= 25 ? best : null;
}

function matchActiveServersForPrompt(userText, activeServers = [], catalog = null, { previous = '' } = {}) {
    if (!Array.isArray(activeServers) || !activeServers.length) return [];
    const raw = String(userText || '').toLowerCase();
    const norm = raw.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
    const hits = new Map();
    const bump = (srv, pts) => {
        if (!srv) return;
        const key = String(srv.id || srv.name);
        const cur = hits.get(key) || { server: srv, score: 0 };
        cur.score += pts;
        hits.set(key, cur);
    };

    for (const srv of activeServers) {
        const nameLow = String(srv.name || '').toLowerCase();
        const idLow = String(srv.catalogId || '').toLowerCase();
        if (nameLow.length >= 3 && raw.includes(nameLow)) bump(srv, 50);
        if (idLow.length >= 3 && raw.includes(idLow)) bump(srv, 45);
        const isGh = srv.catalogId === 'github' || /github/i.test(`${srv.name || ''} ${srv.url || ''}`);
        if (isGh && /\b(github|git\s*hub|repo|repos|repso|repository|repositories|pull\s*request|commits?|branches?|issues?)\b/i.test(norm)) {
            bump(srv, 40);
        }
        const isGd = srv.native === 'gdrive' || srv.catalogId === 'google-drive' || /google\s*drive/i.test(String(srv.name || ''));
        if (isGd && /\b(google\s*drive|gdrive|drive)\b/i.test(norm)) {
            bump(srv, 40);
        }
    }

    if (catalog?.matchPrompt) {
        const catMatches = catalog.matchPrompt(userText, { limit: 6 });
        for (let i = 0; i < catMatches.length; i++) {
            const cm = catMatches[i];
            const srv = activeServers.find(s =>
                s.catalogId === cm.id
                || catalog.sameServer?.(s, cm)
                || String(s.name || '').toLowerCase() === String(cm.name || '').toLowerCase()
            );
            if (srv) bump(srv, Math.max(15, 35 - i * 4));
        }
    }

    // Folgefrage ohne eigenen Treffer → beim Konnektor der vorigen Frage bleiben
    if (!hits.size && previous && isFollowUp(userText)) {
        const prevSrv = serverFromPrevious(previous, activeServers);
        if (prevSrv) bump(prevSrv, 30);
    }

    return [...hits.values()].sort((a, b) => b.score - a.score).map(x => x.server);
}

function detectMissedConnectorCall({ userText, aiText, hadFakeToolStep = false, hadFakeBrowser = false, fakeBrowserServer = null, activeServers = [], catalog = null, previous = '', claimed = [] }) {
    if (!Array.isArray(activeServers) || !activeServers.length) return null;
    const matched = matchActiveServersForPrompt(userText, activeServers, catalog, { previous });
    const followUp = !!previous && isFollowUp(userText) && matched.length > 0 && matched[0] === serverFromPrevious(previous, activeServers);
    // Behauptete Aufrufe („[Werkzeug …: GitHub · Push files]“) nennen oft den Konnektor – sonst: vorheriger Turn / einziger aktiver
    const fromClaim = hadFakeToolStep && claimed.length ? matchActiveServersForPrompt(claimed.join(' '), activeServers, catalog)[0] : null;
    const fallback = hadFakeToolStep ? (fromClaim || serverFromPrevious(previous, activeServers) || (activeServers.length === 1 ? activeServers[0] : null)) : null;
    const primary = fakeBrowserServer || matched[0] || fallback || null;
    if (!primary) return null;

    const u = String(userText || '').toLowerCase();
    const a = String(aiText || '').toLowerCase();
    const isGeneralExplain = /^\s*(was ist|erkl[äa]r|wie funktioniert|definition|unterschied zwischen|vergleich)\b/i.test(u)
        && !/\b(mein|meine|meinen|meinem|habe ich|zeig|liste|suche?|such|lies|öffne|schau|guck|hol|lade|prüf)\b/i.test(u);

    const hasActionOrPersonalIntent = /\b(mein|meine|meinen|meinem|ich habe|habe ich|zeig|zeige|liste|auflisten|welche|alle|letzte|aktuell|suche?|finde?|lies|lese|öffne|schau|guck|prüf|erstell|push|commit|schreib|aktualisier|lösch|hol|lade|über|aus)\b/i.test(u);
    const claimsApiAccess = /\b(über die (?:echte )?api|konnektor ist aktiv|habe ich (?:deine|die) .*(?:abgerufen|geladen|gefunden)|aus deinem .*(?:abgerufen|geladen))\b/i.test(a);
    const isGh = primary.catalogId === 'github' || /github/i.test(`${primary.name || ''} ${primary.url || ''}`);
    const isGd = primary.native === 'gdrive' || primary.catalogId === 'google-drive' || /google\s*drive/i.test(String(primary.name || ''));

    // Nur auslösen, wenn der Nutzer wirklich Daten/Aktionen will ODER das Modell Halluzinations-Spuren zeigt
    if (!hadFakeToolStep && !hadFakeBrowser && !claimsApiAccess) {
        if (isGeneralExplain || (!hasActionOrPersonalIntent && !followUp)) return null;
    }

    // Deterministische sichere Lese-Direktaufrufe für die häufigsten Alltagsfragen
    let directCall = null;
    if (isGh && (/\b(repo|repos|repso|repository|repositories|projekte?)\b/i.test(u) || followUp)
        && /\b(mein|meine|meinen|meinem|habe ich|hab ich|welche|alle|zeig|liste|auflisten|namens|heißt|heisst|gibt es)\b/i.test(u)
        && !/\b(erstell|neu|delete|lösch|push|commit|branch|issue|pull\s*request|datei|file|code\s+in|readme)\b/i.test(u)) {
        directCall = { server: primary.name, tool: 'list_repositories', args: {} };
    } else if (isGd && /\b(datei|dateien|ordner|dokument|dokumente|files?|drive)\b/i.test(u)
        && /\b(mein|meine|meinen|meinem|habe ich|welche|alle|zeig|liste|auflisten)\b/i.test(u)
        && !/\b(erstell|neu|lösch|delete|änder|bearbeit|aktualisier|schreib)\b/i.test(u)) {
        directCall = { server: primary.name, tool: 'drive_list_files', args: {} };
    }

    return {
        shouldForce: true,
        server: primary,
        directCall,
        reason: hadFakeToolStep ? 'fake_tool_step' : (hadFakeBrowser ? 'fake_browser' : (claimsApiAccess ? 'claimed_api' : 'missed_active_connector'))
    };
}

// ---------- 8. MCP Argument-Normalisierung, Typ-Korrektur & Pflichtfeld-Prüfung ----------
const ARG_ALIAS_MAP = {
    query: ['q', 'search', 'term', 'keyword', 'search_query', 'searchQuery'],
    q: ['query', 'search', 'term', 'keyword'],
    perPage: ['per_page', 'pageSize', 'page_size', 'limit', 'max_results', 'maxResults', 'count'],
    per_page: ['perPage', 'pageSize', 'page_size', 'limit', 'max_results', 'maxResults', 'count'],
    pageSize: ['page_size', 'perPage', 'per_page', 'limit', 'max_results', 'count'],
    limit: ['perPage', 'per_page', 'pageSize', 'page_size', 'max_results', 'maxResults', 'count'],
    path: ['file_path', 'filepath', 'filePath', 'filename', 'file_name'],
    fileId: ['file_id', 'id', 'documentId', 'document_id'],
    folderId: ['folder_id', 'parentId', 'parent_id'],
    owner: ['org', 'organization', 'username', 'user', 'namespace'],
    repo: ['repository', 'repo_name', 'repoName', 'project'],
    branch: ['ref', 'head'],
    ref: ['branch']
};

function isGithubListReposAlias(toolName) {
    return /^(list|get|fetch|show|my)_(user_|my_|all_|own_)?(repo|repos|repositories)$/i.test(String(toolName || '').trim());
}

function normalizeMcpToolArgs(toolObj, rawArgs, { isGithub = false } = {}) {
    let base = rawArgs;
    if (typeof base === 'string') {
        try { base = JSON.parse(base); } catch (_) { base = {}; }
    }
    const args = (base && typeof base === 'object' && !Array.isArray(base)) ? { ...base } : {};

    // null / undefined entfernen (strenge MCP-Server lehnen null bei optionalen Feldern ab)
    for (const k of Object.keys(args)) {
        if (args[k] === null || args[k] === undefined) delete args[k];
    }

    const schema = toolObj?.inputSchema || null;
    const props = (schema && typeof schema.properties === 'object' && schema.properties) ? schema.properties : null;
    const required = Array.isArray(schema?.required) ? schema.required : [];

    // GitHub owner/repo automatisch auftrennen (z. B. { repo: "owner/name" } -> { owner: "owner", repo: "name" })
    if (props && props.owner && props.repo) {
        const combined = typeof args.repo === 'string' && args.repo.includes('/')
            ? args.repo
            : (typeof args.repository === 'string' && args.repository.includes('/')
                ? args.repository
                : (typeof args.full_name === 'string' && args.full_name.includes('/') ? args.full_name : ''));
        if (combined) {
            const parts = combined.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').split('/').filter(Boolean);
            if (parts.length >= 2) {
                if (!args.owner) args.owner = parts[0];
                args.repo = parts[1];
                if ('repository' in args && !props.repository) delete args.repository;
                if ('full_name' in args && !props.full_name) delete args.full_name;
            }
        }
    }

    if (props) {
        // Alias-Mapping nur auf echte Schema-Felder anwenden
        for (const target of Object.keys(props)) {
            const hasVal = args[target] !== undefined && !(typeof args[target] === 'string' && !args[target].trim());
            if (hasVal) continue;
            const aliases = ARG_ALIAS_MAP[target];
            if (!aliases) continue;
            for (const alias of aliases) {
                if (args[alias] !== undefined && !(typeof args[alias] === 'string' && !args[alias].trim())) {
                    args[target] = args[alias];
                    if (!(alias in props)) delete args[alias];
                    break;
                }
            }
        }

        // Typ-Koerzierung passend zum JSON-Schema (z. B. "20" -> 20, "true" -> true)
        for (const [k, def] of Object.entries(props)) {
            if (!(k in args)) continue;
            const val = args[k];
            const t = Array.isArray(def?.type) ? def.type.find(x => x !== 'null') : def?.type;
            if ((t === 'number' || t === 'integer') && typeof val === 'string' && val.trim() !== '') {
                const n = Number(val.trim());
                if (Number.isFinite(n)) args[k] = t === 'integer' ? Math.trunc(n) : n;
            } else if (t === 'boolean' && typeof val === 'string') {
                const low = val.trim().toLowerCase();
                if (low === 'true' || low === '1' || low === 'yes') args[k] = true;
                else if (low === 'false' || low === '0' || low === 'no') args[k] = false;
            } else if (t === 'string' && (typeof val === 'number' || typeof val === 'boolean')) {
                args[k] = String(val);
            } else if (t === 'array' && !Array.isArray(val)) {
                if (typeof val === 'string') {
                    args[k] = val.trim() ? [val.trim()] : [];
                } else if (val !== undefined) {
                    args[k] = [val];
                }
            }
        }
    }

    // GitHub-Pfade ohne führenden Slash normalisieren ("/README.md" -> "README.md", "/" -> "")
    if (isGithub && typeof args.path === 'string') {
        args.path = args.path.trim().replace(/^\/+/, '');
    }

    const missingRequired = [];
    for (const rk of required) {
        const v = args[rk];
        const propType = props?.[rk]?.type;
        if (v === undefined || v === null || (typeof v === 'string' && !v.trim() && propType === 'string')) {
            missingRequired.push(rk);
        }
    }

    let schemaSignature = '';
    if (toolObj?.name) {
        const reqSet = new Set(required);
        const entries = Object.entries(props || {}).sort(([a], [b]) => (reqSet.has(a) === reqSet.has(b) ? 0 : reqSet.has(a) ? -1 : 1));
        schemaSignature = `${toolObj.name}(${entries.slice(0, 14).map(([k, v]) => `${k}${reqSet.has(k) ? '*' : ''}:${v?.type || 'any'}`).join(', ')})`;
    }

    return { args, missingRequired, schemaSignature };
}

return {
    parseInspect,
    parseSuggests,
    hideConnectorTags,
    cardBlock,
    parseCard,
    cardsToText,
    humanToolLabel,
    summarizeToolResult,
    computeLineDiff,
    buildGithubWritePreview,
    buildCardFromToolResult,
    buildSuggestCard,
    brandSvg,
    stripFakeToolMarkup,
    cleanHistoryToolMarkup,
    stripFakeConnectorBrowser,
    matchActiveServersForPrompt,
    detectMissedConnectorCall,
    isFollowUp,
    serverFromPrevious,
    normalizeMcpToolArgs,
    isGithubListReposAlias
};
});
