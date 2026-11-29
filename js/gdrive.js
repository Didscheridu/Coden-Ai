// js/gdrive.js – Direkte Google-Drive-Integration (Client-seitig via Google Drive REST API v3 & Firebase Auth).
// Das Google-OAuth-Access-Token bleibt ausschließlich im Arbeitsspeicher (niemals localStorage/sessionStorage)
// und wird bei Abmeldung sofort gelöscht. Alle schreibenden/löschenden Aktionen verlangen eine ausdrückliche Bestätigung.
import { auth, onAuthStateChanged, requestGoogleDriveAccess } from './auth.js';
import { h, icon } from './apps/dom.js';
import { modal } from './apps/dialogs.js';
import { toast } from './toast.js';

const META_KEY = 'coden_gdrive_meta';
const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3';

// Token-Speicher ausschließlich im Arbeitsspeicher (kein localStorage/sessionStorage!)
let cachedAccessToken = null;
const listeners = new Set();

function notify() {
    for (const fn of listeners) {
        try { fn(); } catch (_) {}
    }
}

function readMeta() {
    try {
        const raw = localStorage.getItem(META_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || !parsed.connected) return null;
        return {
            connected: true,
            enabled: parsed.enabled !== false,
            email: typeof parsed.email === 'string' ? parsed.email : '',
            name: typeof parsed.name === 'string' ? parsed.name : ''
        };
    } catch (_) {
        return null;
    }
}

function writeMeta(meta) {
    try {
        if (!meta) localStorage.removeItem(META_KEY);
        else localStorage.setItem(META_KEY, JSON.stringify({
            connected: true,
            enabled: meta.enabled !== false,
            email: String(meta.email || ''),
            name: String(meta.name || '')
        }));
    } catch (_) {}
}

// Arbeitsspeicher-Token bei Abmeldung sofort leeren
onAuthStateChanged(auth, (user) => {
    if (!user && cachedAccessToken) {
        cachedAccessToken = null;
        notify();
    }
});

// Offizieller Google-Sign-In-Button nach Google Branding Guidelines
const GOOGLE_G_SVG = '<svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" style="display:block"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"></path><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"></path><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"></path><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"></path></svg>';

export function createGoogleSignInButton(label = 'Mit Google anmelden', onClick, { compact = false } = {}) {
    const iconWrap = h('div', { class: 'gsi-material-button-icon' });
    iconWrap.innerHTML = GOOGLE_G_SVG;
    const btn = h('button', {
        type: 'button',
        class: 'gsi-material-button' + (compact ? ' is-compact' : ''),
        onclick: onClick
    },
        h('div', { class: 'gsi-material-button-state' }),
        h('div', { class: 'gsi-material-button-content-wrapper' },
            iconWrap,
            h('span', { class: 'gsi-material-button-contents', text: label }),
            h('span', { style: 'display:none', text: label })
        )
    );
    return btn;
}

// Ausdrückliche Bestätigung vor jedem Erstellen, Ändern oder Löschen in Google Drive
function confirmDriveMutation({ title, description, fileName, details = '', confirmLabel = 'Bestätigen', danger = false }) {
    return new Promise((resolve) => {
        let settled = false;
        const finish = (ok) => {
            if (settled) return;
            settled = true;
            m.close();
            resolve(ok);
        };
        const previewBlock = details
            ? h('pre', { class: 'cc-code', style: 'margin:8px 0 0;max-height:180px;border-radius:8px' }, h('code', { text: String(details).slice(0, 1200) }))
            : null;
        const body = h('div', { class: 'cn-key' },
            h('p', { class: 'cd-text', text: description }),
            fileName ? h('div', { class: 'cn-tool' }, h('b', { text: fileName }), h('small', { text: 'Google Drive' })) : null,
            previewBlock,
            h('div', { class: 'cd-row end', style: 'margin-top:12px' },
                h('button', { type: 'button', class: 'cd-btn', text: 'Abbrechen', onclick: () => finish(false) }),
                h('button', { type: 'button', class: 'cd-primary' + (danger ? ' danger' : ''), onclick: () => finish(true) },
                    icon(danger ? 'delete' : 'check'), ' ', confirmLabel)
            )
        );
        const m = modal(title, body, { onClose: () => finish(false) });
    });
}

function escapeDriveQuery(str) {
    return String(str || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").trim();
}

async function driveFetch(url, options = {}) {
    if (!cachedAccessToken) {
        const err = new Error('Google Drive ist verbunden, aber die Browser-Sitzung muss kurz erneut freigegeben werden. Klicke auf „Mit Google anmelden“.');
        err.code = 'NEEDS_REAUTH';
        throw err;
    }
    const headers = {
        Authorization: `Bearer ${cachedAccessToken}`,
        ...(options.headers || {})
    };
    const res = await fetch(url, { ...options, headers });
    if (res.status === 401) {
        cachedAccessToken = null;
        notify();
        const err = new Error('Google-Drive-Sitzung abgelaufen. Bitte klicke auf „Mit Google anmelden“, um Drive erneut zu verbinden.');
        err.code = 'NEEDS_REAUTH';
        throw err;
    }
    if (!res.ok) {
        let msg = `Google Drive Fehler (${res.status})`;
        try {
            const j = await res.json();
            if (j?.error?.message) msg = j.error.message;
            const reasons = (Array.isArray(j?.error?.errors) ? j.error.errors.map(x => x?.reason).join(' ') : '')
                + ' '
                + (Array.isArray(j?.error?.details) ? j.error.details.map(x => x?.reason).join(' ') : '');
            if (res.status === 403 && (/SERVICE_DISABLED|accessNotConfigured/i.test(reasons) || /has not been used in project|API is disabled/i.test(msg))) {
                const projMatch = msg.match(/project\s+(\d+)/i);
                const link = projMatch
                    ? `https://console.cloud.google.com/apis/api/drive.googleapis.com/overview?project=${projMatch[1]}`
                    : 'https://console.cloud.google.com/apis/library/drive.googleapis.com';
                const err = new Error(`Die Google Drive API ist in deinem Google Cloud-Projekt noch nicht aktiviert. Aktiviere sie hier in einem Klick und versuche es danach erneut: ${link}`);
                err.code = 'DRIVE_API_DISABLED';
                throw err;
            }
            if (res.status === 403 && /insufficient|scope|permission/i.test(msg)) {
                cachedAccessToken = null;
                notify();
                const err = new Error('Für diese Aktion fehlen Drive-Berechtigungen. Bitte melde dich erneut mit Google an.');
                err.code = 'NEEDS_REAUTH';
                throw err;
            }
        } catch (parseErr) {
            if (parseErr?.code === 'NEEDS_REAUTH' || parseErr?.code === 'DRIVE_API_DISABLED') throw parseErr;
        }
        throw new Error(msg);
    }
    return res;
}

function normalizeFile(f) {
    if (!f || typeof f !== 'object') return null;
    return {
        id: String(f.id || ''),
        name: String(f.name || 'Unbenannt'),
        mimeType: String(f.mimeType || 'application/octet-stream'),
        size: Number(f.size) || 0,
        modifiedTime: String(f.modifiedTime || ''),
        webViewLink: String(f.webViewLink || ''),
        parents: Array.isArray(f.parents) ? f.parents : [],
        owner: Array.isArray(f.owners) && f.owners[0] ? (f.owners[0].displayName || f.owners[0].emailAddress || '') : ''
    };
}

function buildMultipartBody(metadata, content, contentType = 'text/plain; charset=UTF-8') {
    const boundary = 'coden_gdrive_' + Math.random().toString(36).slice(2, 12);
    const body = [
        `--${boundary}`,
        'Content-Type: application/json; charset=UTF-8',
        '',
        JSON.stringify(metadata),
        `--${boundary}`,
        `Content-Type: ${contentType}`,
        '',
        String(content ?? ''),
        `--${boundary}--`
    ].join('\r\n');
    return { boundary, body };
}

export const GDRIVE_TOOLS = [
    {
        name: 'drive_list_files',
        description: 'Listet Dateien und Ordner in Google Drive auf (optional in einem bestimmten Ordner).',
        inputSchema: {
            type: 'object',
            properties: {
                folderId: { type: 'string', description: 'Optionale Ordner-ID (leer für Start/alle Dateien)' },
                pageSize: { type: 'number', description: 'Anzahl Ergebnisse (Standard 20, max 50)' },
                mimeType: { type: 'string', description: 'Optionaler MIME-Type-Filter (z. B. application/vnd.google-apps.folder)' }
            }
        }
    },
    {
        name: 'drive_search_files',
        description: 'Sucht nach Dateien, Google Docs, Tabellen oder PDFs in Google Drive per Name oder Inhalt.',
        inputSchema: {
            type: 'object',
            required: ['query'],
            properties: {
                query: { type: 'string', description: 'Suchbegriff für Dateiname oder Volltext' },
                mimeType: { type: 'string', description: 'Optionaler MIME-Type-Filter' },
                pageSize: { type: 'number', description: 'Anzahl Ergebnisse (Standard 20, max 50)' }
            }
        }
    },
    {
        name: 'drive_read_file',
        description: 'Liest den Textinhalt einer Datei oder eines Google Docs / Sheets / Slides aus Google Drive.',
        inputSchema: {
            type: 'object',
            required: ['fileId'],
            properties: {
                fileId: { type: 'string', description: 'Die Google-Drive-Datei-ID' },
                maxChars: { type: 'number', description: 'Maximale Zeichenanzahl (Standard 12000)' }
            }
        }
    },
    {
        name: 'drive_create_file',
        description: 'Erstellt eine neue Text-, Markdown- oder Google-Docs-Datei in Google Drive (erfordert Nutzer-Bestätigung).',
        inputSchema: {
            type: 'object',
            required: ['name', 'content'],
            properties: {
                name: { type: 'string', description: 'Dateiname (z. B. Zusammenfassung.md oder Referat)' },
                content: { type: 'string', description: 'Textinhalt der Datei' },
                asGoogleDoc: { type: 'boolean', description: 'true um als Google Doc anzulegen, sonst Textdatei' },
                folderId: { type: 'string', description: 'Optionale Ziel-Ordner-ID' }
            }
        }
    },
    {
        name: 'drive_update_file',
        description: 'Aktualisiert Namen oder Textinhalt einer bestehenden Datei in Google Drive (erfordert Nutzer-Bestätigung).',
        inputSchema: {
            type: 'object',
            required: ['fileId'],
            properties: {
                fileId: { type: 'string', description: 'ID der zu ändernden Datei' },
                name: { type: 'string', description: 'Optionaler neuer Dateiname' },
                content: { type: 'string', description: 'Optionaler neuer Textinhalt' }
            }
        }
    },
    {
        name: 'drive_delete_file',
        description: 'Verschiebt eine Datei in Google Drive in den Papierkorb (erfordert ausdrückliche Nutzer-Bestätigung).',
        inputSchema: {
            type: 'object',
            required: ['fileId'],
            properties: {
                fileId: { type: 'string', description: 'ID der zu löschenden Datei' }
            }
        }
    }
];

function toolReply(data) {
    return {
        isError: false,
        structured: data,
        content: [{ type: 'text', text: JSON.stringify(data, null, 2) }]
    };
}

export const GDrive = {
    onChange(fn) {
        listeners.add(fn);
        return () => listeners.delete(fn);
    },

    isConnected() {
        return Boolean(readMeta()?.connected);
    },

    hasToken() {
        return Boolean(cachedAccessToken);
    },

    meta() {
        return readMeta();
    },

    tools() {
        return GDRIVE_TOOLS;
    },

    asServer() {
        const meta = readMeta();
        if (!meta) return null;
        return {
            id: 'native-google-drive',
            catalogId: 'google-drive',
            name: 'Google Drive',
            url: DRIVE_API,
            authType: 'oauth',
            native: 'gdrive',
            isCloud: false,
            enabled: meta.enabled !== false,
            status: cachedAccessToken ? 'connected' : 'needs_reauth',
            accountEmail: meta.email || '',
            tools: GDRIVE_TOOLS
        };
    },

    async connect() {
        const res = await requestGoogleDriveAccess();
        cachedAccessToken = res.accessToken;
        writeMeta({
            connected: true,
            enabled: true,
            email: res.email || '',
            name: res.displayName || ''
        });
        notify();
        toast(`Google Drive verbunden${res.email ? ` (${res.email})` : ''}`, { type: 'ok' });
        return GDrive.asServer();
    },

    disconnect() {
        cachedAccessToken = null;
        writeMeta(null);
        notify();
    },

    setEnabled(enabled) {
        const meta = readMeta();
        if (!meta) return;
        writeMeta({ ...meta, enabled: Boolean(enabled) });
        notify();
    },

    async callTool(toolName, args = {}) {
        const a = (args && typeof args === 'object') ? args : {};
        const name = String(toolName || '').trim().toLowerCase();

        if (name === 'drive_list_files' || name === 'list_files') {
            const pageSize = Math.min(50, Math.max(1, Number(a.pageSize) || 20));
            const clauses = ['trashed = false'];
            if (a.folderId) clauses.push(`'${escapeDriveQuery(a.folderId)}' in parents`);
            if (a.mimeType) clauses.push(`mimeType = '${escapeDriveQuery(a.mimeType)}'`);
            const params = new URLSearchParams({
                q: clauses.join(' and '),
                pageSize: String(pageSize),
                orderBy: 'folder,modifiedTime desc',
                fields: 'files(id,name,mimeType,size,modifiedTime,webViewLink,parents,owners(displayName,emailAddress))'
            });
            const res = await driveFetch(`${DRIVE_API}/files?${params}`);
            const json = await res.json();
            const files = (Array.isArray(json.files) ? json.files : []).map(normalizeFile).filter(Boolean);
            return toolReply({ folderId: a.folderId || '', count: files.length, files });
        }

        if (name === 'drive_search_files' || name === 'search_files') {
            const qRaw = String(a.query || a.q || '').trim();
            if (!qRaw) throw new Error('Bitte gib einen Suchbegriff für Google Drive an.');
            const safeQ = escapeDriveQuery(qRaw);
            const pageSize = Math.min(50, Math.max(1, Number(a.pageSize) || 20));
            const clauses = ['trashed = false', `(name contains '${safeQ}' or fullText contains '${safeQ}')`];
            if (a.mimeType) clauses.push(`mimeType = '${escapeDriveQuery(a.mimeType)}'`);
            const params = new URLSearchParams({
                q: clauses.join(' and '),
                pageSize: String(pageSize),
                orderBy: 'modifiedTime desc',
                fields: 'files(id,name,mimeType,size,modifiedTime,webViewLink,parents,owners(displayName,emailAddress))'
            });
            const res = await driveFetch(`${DRIVE_API}/files?${params}`);
            const json = await res.json();
            const files = (Array.isArray(json.files) ? json.files : []).map(normalizeFile).filter(Boolean);
            return toolReply({ query: qRaw, count: files.length, files });
        }

        if (name === 'drive_read_file' || name === 'read_file' || name === 'get_file') {
            const fileId = String(a.fileId || a.id || '').trim();
            if (!fileId) throw new Error('Es wurde keine Google-Drive-Datei-ID angegeben.');
            const maxChars = Math.min(20000, Math.max(500, Number(a.maxChars) || 12000));
            const metaRes = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,size,modifiedTime,webViewLink,owners(displayName,emailAddress)`);
            const meta = normalizeFile(await metaRes.json());
            const mt = meta.mimeType;

            let content = '';
            let isBinary = false;
            let note = '';

            if (mt === 'application/vnd.google-apps.document') {
                const exp = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}/export?mimeType=text/plain`);
                content = await exp.text();
            } else if (mt === 'application/vnd.google-apps.spreadsheet') {
                const exp = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}/export?mimeType=text/csv`);
                content = await exp.text();
            } else if (mt === 'application/vnd.google-apps.presentation') {
                const exp = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}/export?mimeType=text/plain`);
                content = await exp.text();
            } else if (mt === 'application/vnd.google-apps.folder') {
                return GDrive.callTool('drive_list_files', { folderId: fileId, pageSize: 30 });
            } else if (/^text\/|json|xml|javascript|typescript|markdown|csv|yaml|x-sh|x-python/i.test(mt)) {
                const dl = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`);
                content = await dl.text();
            } else {
                isBinary = true;
                note = `Binärdatei (${mt}) – direkter Textexport nicht verfügbar. Öffne sie über den Google-Drive-Link.`;
            }

            const truncated = content.length > maxChars;
            return toolReply({
                file: {
                    ...meta,
                    content: content.slice(0, maxChars),
                    truncated,
                    isBinary,
                    note
                }
            });
        }

        if (name === 'drive_create_file' || name === 'create_file') {
            const fileName = String(a.name || '').trim();
            if (!fileName) throw new Error('Bitte gib einen Dateinamen an.');
            const content = String(a.content ?? '');
            const asDoc = Boolean(a.asGoogleDoc);
            const ok = await confirmDriveMutation({
                title: 'Neue Datei in Google Drive erstellen?',
                description: `Coden möchte folgende ${asDoc ? 'Google-Docs-Datei' : 'Datei'} in deinem Google Drive anlegen:`,
                fileName,
                details: content,
                confirmLabel: 'Datei erstellen'
            });
            if (!ok) {
                return { isError: true, content: [{ type: 'text', text: 'Erstellen vom Nutzer abgebrochen.' }] };
            }
            const metadata = {
                name: fileName,
                ...(asDoc ? { mimeType: 'application/vnd.google-apps.document' } : {}),
                ...(a.folderId ? { parents: [String(a.folderId)] } : {})
            };
            const { boundary, body } = buildMultipartBody(metadata, content, 'text/plain; charset=UTF-8');
            const res = await driveFetch(`${DRIVE_UPLOAD}/files?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime,webViewLink`, {
                method: 'POST',
                headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
                body
            });
            const created = normalizeFile(await res.json());
            toast(`„${created.name}“ in Google Drive erstellt`, { type: 'ok' });
            return toolReply({ action: 'created', file: created });
        }

        if (name === 'drive_update_file' || name === 'update_file') {
            const fileId = String(a.fileId || a.id || '').trim();
            if (!fileId) throw new Error('Es wurde keine Datei-ID angegeben.');
            const curRes = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,webViewLink`);
            const current = normalizeFile(await curRes.json());
            const nextName = a.name ? String(a.name).trim() : current.name;
            const hasContent = typeof a.content === 'string';

            const ok = await confirmDriveMutation({
                title: 'Google-Drive-Datei aktualisieren?',
                description: `Coden möchte diese Datei in deinem Google Drive ${hasContent ? 'überschreiben' : 'umbenennen'}:`,
                fileName: nextName !== current.name ? `${current.name} → ${nextName}` : current.name,
                details: hasContent ? a.content : '',
                confirmLabel: 'Änderungen speichern'
            });
            if (!ok) {
                return { isError: true, content: [{ type: 'text', text: 'Aktualisieren vom Nutzer abgebrochen.' }] };
            }

            let res;
            if (hasContent) {
                const metadata = nextName !== current.name ? { name: nextName } : {};
                const { boundary, body } = buildMultipartBody(metadata, a.content, 'text/plain; charset=UTF-8');
                res = await driveFetch(`${DRIVE_UPLOAD}/files/${encodeURIComponent(fileId)}?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime,webViewLink`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
                    body
                });
            } else {
                res = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,size,modifiedTime,webViewLink`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json; charset=UTF-8' },
                    body: JSON.stringify({ name: nextName })
                });
            }
            const updated = normalizeFile(await res.json());
            toast(`„${updated.name}“ in Google Drive aktualisiert`, { type: 'ok' });
            return toolReply({ action: 'updated', file: updated });
        }

        if (name === 'drive_delete_file' || name === 'delete_file') {
            const fileId = String(a.fileId || a.id || '').trim();
            if (!fileId) throw new Error('Es wurde keine Datei-ID angegeben.');
            const curRes = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,webViewLink`);
            const current = normalizeFile(await curRes.json());

            const ok = await confirmDriveMutation({
                title: 'Datei in den Papierkorb verschieben?',
                description: 'Coden möchte diese Datei in deinem Google Drive in den Papierkorb verschieben:',
                fileName: current.name,
                confirmLabel: 'In den Papierkorb',
                danger: true
            });
            if (!ok) {
                return { isError: true, content: [{ type: 'text', text: 'Löschen vom Nutzer abgebrochen.' }] };
            }

            await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json; charset=UTF-8' },
                body: JSON.stringify({ trashed: true })
            });
            toast(`„${current.name}“ in den Papierkorb verschoben`, { type: 'ok' });
            return toolReply({ action: 'deleted', file: current });
        }

        throw new Error(`Unbekanntes Google-Drive-Werkzeug: ${toolName}`);
    }
};
