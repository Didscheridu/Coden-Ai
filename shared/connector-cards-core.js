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
    const clean = raw.replace(/^(github|gitlab|linear|jira|atlassian|todoist|asana|clickup|cal|calendly|figma|canva|stripe|paypal|square|mcp)[_.:-]+/i, '');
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
        : (rawData && typeof rawData === 'object' ? (rawData.items || rawData.tree || rawData.entries || rawData.files || null) : null);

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

    if (Array.isArray(items) && items.length && (items[0]?.full_name || items[0]?.stargazers_count != null || /repo/i.test(tLow))) {
        return {
            k: 'github-repo',
            source: server?.name || 'GitHub',
            serverId: server?.id || '',
            listMode: true,
            repos: items.slice(0, 15).map(r => ({
                fullName: r.full_name || r.name || '',
                description: String(r.description || '').slice(0, 180),
                language: r.language || '',
                branch: r.default_branch || 'main',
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

function buildCardFromToolResult({ server, catalogItem, specialKind, tool, args, result, resultText }) {
    if (result?.isError) return null;
    const kind = specialKind || catalogItem?.special || null;
    if (!kind) return null;
    const rawData = result?.structured || safeJsonExtract(resultText);
    if (!rawData) return null;
    if (kind === 'github') return buildGithubCard(tool, args, rawData, server);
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
    buildSuggestCard
};
});
