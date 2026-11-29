// js/connector-cards.js – Spezial-Karten im Chat (<connectorcard>{json}</connectorcard>) + GitHub-Push-Fenster mit Diff-Vorschau.
// Registriert sich wie js/spotify-cards.js über window.CodenWidgets.connectorcard.
import { h, icon } from './apps/dom.js';
import { toast } from './toast.js';
import { MCP, connectItem, connectionOf, resultText } from './mcp.js';
import { GDrive, createGoogleSignInButton } from './gdrive.js';

const CAT = () => window.CodenMcpCatalog;
const CC = () => window.CodenConnectorCards;

function serviceLogo(domain, fallbackIcon = 'hub', size = 64) {
    const wrap = h('span', { class: 'cc-logo' });
    const svg = CC()?.brandSvg?.(domain);
    if (svg) {
        wrap.classList.add('has-svg');
        wrap.innerHTML = svg;
        return wrap;
    }
    const fb = icon(fallbackIcon || 'hub', 'cc-logo-ic');
    if (!domain) { wrap.append(fb); return wrap; }
    wrap.classList.add('has-img');
    const img = h('img', {
        class: 'cl-logo',
        src: `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=${size}`,
        alt: '',
        loading: 'lazy',
        referrerpolicy: 'no-referrer'
    });
    img.addEventListener('error', () => { wrap.classList.remove('has-img'); img.replaceWith(fb); });
    wrap.append(img);
    return wrap;
}

const AUTH_LABEL = {
    none: 'Sofort ohne Anmeldung',
    oauth: '1-Klick-Anmeldung (OAuth)',
    key: 'Mit Zugangsschlüssel',
    custom: 'Eigene Server-Adresse'
};

function findGithubServer(serverId) {
    const all = MCP.active();
    if (serverId) {
        const byId = all.find(s => String(s.id) === String(serverId));
        if (byId) return byId;
    }
    return all.find(s => s.catalogId === 'github' || /github/i.test(`${s.name} ${s.url}`)) || null;
}

function pickGithubTool(server, patterns) {
    const tools = Array.isArray(server?.tools) ? server.tools : [];
    for (const re of patterns) {
        const hit = tools.find(t => re.test(t.name));
        if (hit) return hit.name;
    }
    return null;
}

function splitOwnerRepo(fullName) {
    const parts = String(fullName || '').trim().split('/').filter(Boolean);
    return parts.length >= 2 ? { owner: parts[0], repo: parts[1] } : null;
}

// ---------- 1. Inline 1-Klick-Verbinden-Karte (<mcp_suggest>) ----------
function buildSuggestCardEl(d) {
    const item = CAT()?.byId?.(d.id) || {
        id: d.id,
        name: d.name || d.id,
        domain: d.domain || '',
        icon: d.icon || 'hub',
        auth: d.auth || 'oauth',
        desc: d.desc || ''
    };
    const card = h('div', { class: 'cc-card cc-suggest' });
    const stateSlot = h('div', { class: 'cc-suggest-actions' });

    const renderActions = () => {
        const conn = connectionOf(item);
        const connected = Boolean(conn && conn.enabled && conn.status !== 'needs_reauth');
        card.classList.toggle('is-connected', connected);

        if (connected) {
            const runBtn = d.prompt ? h('button', {
                type: 'button',
                class: 'cc-btn primary',
                onclick: () => document.dispatchEvent(new CustomEvent('coden:rerunPrompt', { detail: { prompt: d.prompt, connectorId: item.id } }))
            }, icon('play_arrow'), h('span', { text: 'Anfrage jetzt ausführen' })) : null;
            stateSlot.replaceChildren(
                h('span', { class: 'cc-status-ok' }, icon('check_circle'), h('span', { text: 'Verbunden' })),
                runBtn
            );
            return;
        }

        const isGdrive = item.native === 'gdrive' || item.id === 'google-drive';
        const onConnectClick = async (e) => {
            const b = e.currentTarget;
            b.disabled = true;
            const prev = [...b.childNodes];
            if (!isGdrive) b.replaceChildren(icon('progress_activity', 'cn-spin'), h('span', { text: 'Verbinde …' }));
            try {
                const res = await connectItem(item);
                if (res) {
                    renderActions();
                    return;
                }
            } catch (err) {
                toast(err?.message || 'Verbindung fehlgeschlagen', { type: 'error' });
            }
            if (b.isConnected) {
                b.disabled = false;
                if (!isGdrive) b.replaceChildren(...prev);
            }
        };

        const connectBtn = isGdrive
            ? createGoogleSignInButton('Mit Google Drive verbinden', onConnectClick)
            : h('button', {
                type: 'button',
                class: 'cc-btn primary',
                onclick: onConnectClick
            }, icon(item.auth === 'none' ? 'bolt' : 'link'), h('span', { text: item.auth === 'none' ? `${item.name} ohne Anmeldung verbinden` : `${item.name} verbinden` }));

        const libBtn = h('button', {
            type: 'button',
            class: 'cc-btn ghost',
            onclick: () => { location.hash = '#/verbindungen'; }
        }, h('span', { text: 'Alle Konnektoren' }));

        stateSlot.replaceChildren(connectBtn, libBtn);
    };

    const head = h('div', { class: 'cc-head' },
        serviceLogo(CAT()?.domainOf?.(item) || d.domain, item.icon),
        h('div', { class: 'cc-head-meta' },
            h('strong', { text: item.name }),
            h('small', { text: `${AUTH_LABEL[item.auth] || 'Konnektor'} · Empfohlen für deine Anfrage` })
        )
    );
    const body = h('p', { class: 'cc-suggest-reason', text: d.reason || item.desc || `Verbinde ${item.name}, damit Coden direkt damit arbeiten kann.` });
    card.append(head, body, stateSlot);
    renderActions();

    const unsub = MCP.onChange(() => {
        if (!card.isConnected) { unsub(); return; }
        renderActions();
    });
    return card;
}

// ---------- 2. GitHub Spezial-Karten (Repo-Explorer, Dateien, Issues/PRs, Commit) ----------
function fmtBytes(n) {
    const v = Number(n) || 0;
    if (v < 1024) return `${v} B`;
    if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KB`;
    return `${(v / (1024 * 1024)).toFixed(1)} MB`;
}

function buildGithubFileViewer(file, onBack) {
    const copyBtn = h('button', {
        type: 'button',
        class: 'cc-btn ghost sm',
        onclick: async () => {
            try { await navigator.clipboard.writeText(file.content || ''); toast('Code kopiert', { type: 'ok' }); } catch (_) {}
        }
    }, icon('content_copy'), h('span', { text: 'Kopieren' }));
    const extLink = file.url ? h('a', { class: 'cc-btn ghost sm', href: file.url, target: '_blank', rel: 'noopener noreferrer' }, icon('open_in_new'), h('span', { text: 'GitHub' })) : null;
    const backBtn = onBack ? h('button', { type: 'button', class: 'cc-btn ghost sm', onclick: onBack }, icon('arrow_back'), h('span', { text: 'Ordner' })) : null;

    return h('div', { class: 'cc-gh-fileview' },
        h('div', { class: 'cc-gh-filebar' },
            backBtn,
            h('code', { class: 'cc-mono', text: file.path || file.name }),
            h('span', { class: 'cc-meta-num', text: fmtBytes(file.size) }),
            h('div', { class: 'cc-spacer' }),
            copyBtn,
            extLink
        ),
        h('pre', { class: 'cc-code' }, h('code', { text: file.content || '(Leere Datei)' }))
    );
}

function buildGithubFilesCard(d) {
    const card = h('div', { class: 'cc-card cc-github' });
    let curPath = d.path || '';
    let curItems = Array.isArray(d.items) ? d.items : [];
    let curFile = d.file || null;
    let loading = false;
    let errText = '';

    const bodySlot = h('div', { class: 'cc-gh-body' });
    const crumbSlot = h('div', { class: 'cc-crumbs' });

    const loadPath = async (nextPath) => {
        const srv = findGithubServer(d.serverId);
        const pair = splitOwnerRepo(d.repo);
        const toolName = pickGithubTool(srv, [/^get_file_contents$/i, /file_content/i, /get_content/i]);
        if (!srv || !pair || !toolName) {
            toast('Für Live-Navigation muss GitHub verbunden bleiben.', { type: 'warn' });
            return;
        }
        loading = true; errText = ''; draw();
        try {
            const r = await MCP.call(srv, toolName, { owner: pair.owner, repo: pair.repo, path: nextPath || '', ...(d.branch ? { branch: d.branch } : {}) });
            const txt = resultText(r);
            const built = CC()?.buildCardFromToolResult?.({
                server: srv,
                specialKind: 'github',
                tool: toolName,
                args: { owner: pair.owner, repo: pair.repo, path: nextPath || '', branch: d.branch },
                result: r,
                resultText: txt
            });
            if (built?.k === 'github-files') {
                curPath = built.path || nextPath || '';
                curItems = built.items || [];
                curFile = built.file || null;
            } else {
                curPath = nextPath || '';
                curFile = { name: nextPath.split('/').pop() || 'Datei', path: nextPath, size: txt.length, content: txt, url: '' };
                curItems = [];
            }
        } catch (e) {
            errText = e.message || 'Konnte Pfad nicht laden.';
        } finally {
            loading = false; draw();
        }
    };

    const drawCrumbs = () => {
        const parts = String(curPath || '').split('/').filter(Boolean);
        const nodes = [
            h('button', { type: 'button', class: 'cc-crumb', onclick: () => loadPath('') }, d.repo || 'Root')
        ];
        let acc = '';
        parts.forEach((p, idx) => {
            acc = acc ? `${acc}/${p}` : p;
            const target = acc;
            nodes.push(h('span', { class: 'cc-crumb-sep', text: '/' }));
            nodes.push(idx === parts.length - 1
                ? h('span', { class: 'cc-crumb cur', text: p })
                : h('button', { type: 'button', class: 'cc-crumb', onclick: () => loadPath(target) }, p));
        });
        crumbSlot.replaceChildren(...nodes);
    };

    const draw = () => {
        drawCrumbs();
        if (loading) {
            bodySlot.replaceChildren(h('div', { class: 'cc-loading' }, icon('progress_activity', 'cn-spin'), h('span', { text: 'Lade aus GitHub …' })));
            return;
        }
        if (errText) {
            bodySlot.replaceChildren(h('div', { class: 'cc-error' }, icon('error'), h('span', { text: errText })));
            return;
        }
        if (curFile) {
            const parentPath = String(curPath || '').split('/').slice(0, -1).join('/');
            bodySlot.replaceChildren(buildGithubFileViewer(curFile, curPath ? () => loadPath(parentPath) : null));
            return;
        }
        if (!curItems.length) {
            bodySlot.replaceChildren(h('div', { class: 'cc-empty', text: 'Keine Dateien in diesem Verzeichnis.' }));
            return;
        }
        const list = h('div', { class: 'cc-gh-tree' }, ...curItems.map(item => h('button', {
            type: 'button',
            class: 'cc-gh-row',
            onclick: () => loadPath(item.path)
        },
            icon(item.type === 'dir' ? 'folder' : 'description', item.type === 'dir' ? 'cc-ic-dir' : 'cc-ic-file'),
            h('span', { class: 'cc-gh-name', text: item.name }),
            h('span', { class: 'cc-meta-num', text: item.type === 'dir' ? 'Ordner' : (item.size ? fmtBytes(item.size) : '') })
        )));
        bodySlot.replaceChildren(list);
    };

    const head = h('div', { class: 'cc-head' },
        serviceLogo('github.com', 'code'),
        h('div', { class: 'cc-head-meta' },
            h('strong', { text: d.repo || 'GitHub Dateien' }),
            h('small', { text: [d.source || 'GitHub', d.branch ? `Branch ${d.branch}` : '', `${curItems.length || (curFile ? 1 : 0)} Element${(curItems.length || 1) === 1 ? '' : 'e'}`].filter(Boolean).join(' · ') })
        ),
        d.repo ? h('a', { class: 'cc-btn ghost sm', href: `https://github.com/${d.repo}`, target: '_blank', rel: 'noopener noreferrer' }, icon('open_in_new'), h('span', { text: 'Öffnen' })) : null
    );
    card.append(head, crumbSlot, bodySlot);
    draw();
    return card;
}

function buildGithubIssuesCard(d) {
    const items = Array.isArray(d.items) ? d.items : [];
    let filter = 'all';
    const card = h('div', { class: 'cc-card cc-github' });
    const listSlot = h('div', { class: 'cc-list' });
    const tabsSlot = h('div', { class: 'cc-tabs' });

    const draw = () => {
        const visible = items.filter(x => filter === 'all' || (filter === 'open' ? x.state === 'open' : x.state !== 'open'));
        tabsSlot.replaceChildren(...[
            ['all', `Alle (${items.length})`],
            ['open', `Offen (${items.filter(x => x.state === 'open').length})`],
            ['closed', `Geschlossen (${items.filter(x => x.state !== 'open').length})`]
        ].map(([id, label]) => h('button', {
            type: 'button',
            class: 'cc-tab' + (filter === id ? ' on' : ''),
            onclick: () => { filter = id; draw(); }
        }, label)));

        if (!visible.length) {
            listSlot.replaceChildren(h('div', { class: 'cc-empty', text: 'Keine Einträge für diesen Filter.' }));
            return;
        }
        listSlot.replaceChildren(...visible.map(it => {
            const stIcon = it.state === 'merged' ? 'merge' : it.state === 'closed' ? 'check_circle' : (d.isPr ? 'merge_type' : 'radio_button_checked');
            const stLabel = it.state === 'merged' ? 'Gemerged' : it.state === 'closed' ? 'Geschlossen' : 'Offen';
            const meta = [`#${it.number}`, stLabel, it.author ? `@${it.author}` : '', it.labels?.length ? it.labels.join(', ') : '', it.comments ? `${it.comments} Komm.` : ''].filter(Boolean).join(' · ');
            const tag = it.url ? 'a' : 'div';
            return h(tag, {
                class: `cc-row cc-issue st-${it.state}`,
                ...(it.url ? { href: it.url, target: '_blank', rel: 'noopener noreferrer' } : {})
            },
                icon(stIcon, 'cc-state-ic'),
                h('div', { class: 'cc-row-main' },
                    h('span', { class: 'cc-row-title', text: it.title }),
                    h('small', { class: 'cc-row-meta', text: meta })
                ),
                it.url ? icon('arrow_outward', 'cc-ext-ic') : null
            );
        }));
    };

    const head = h('div', { class: 'cc-head' },
        serviceLogo('github.com', 'code'),
        h('div', { class: 'cc-head-meta' },
            h('strong', { text: `${d.repo ? d.repo + ' · ' : ''}${d.isPr ? 'Pull Requests' : 'Issues'}` }),
            h('small', { text: `${d.source || 'GitHub'} · ${items.length} Einträge` })
        )
    );
    card.append(head, tabsSlot, listSlot);
    draw();
    return card;
}

function buildGithubRepoCard(d) {
    const card = h('div', { class: 'cc-card cc-github' });
    if (d.listMode && Array.isArray(d.repos)) {
        const head = h('div', { class: 'cc-head' },
            serviceLogo('github.com', 'code'),
            h('div', { class: 'cc-head-meta' },
                h('strong', { text: 'GitHub Repositories' }),
                h('small', { text: `${d.repos.length} Repositories gefunden` })
            )
        );
        const list = h('div', { class: 'cc-list' }, ...d.repos.map(r => h(r.url ? 'a' : 'div', {
            class: 'cc-row',
            ...(r.url ? { href: r.url, target: '_blank', rel: 'noopener noreferrer' } : {})
        },
            icon(r.private ? 'lock' : 'folder_open', 'cc-ic-dir'),
            h('div', { class: 'cc-row-main' },
                h('span', { class: 'cc-row-title', text: r.fullName }),
                h('small', { class: 'cc-row-meta', text: [r.description, r.language, `${r.stars} ★`, `Branch ${r.branch}`].filter(Boolean).join(' · ') })
            ),
            r.url ? icon('arrow_outward', 'cc-ext-ic') : null
        )));
        card.append(head, list);
        return card;
    }

    const dynamicSlot = h('div', { class: 'cc-gh-dynamic' });
    const pair = splitOwnerRepo(d.fullName);

    const openLiveTab = async (tab) => {
        const srv = findGithubServer(d.serverId);
        if (!srv || !pair) { toast('GitHub-Konnektor ist gerade nicht aktiv.', { type: 'warn' }); return; }
        const toolName = tab === 'files'
            ? pickGithubTool(srv, [/^get_file_contents$/i, /file_content/i, /get_content/i])
            : pickGithubTool(srv, [/^list_issues$/i, /issues/i]);
        if (!toolName) { toast('Passendes GitHub-Werkzeug nicht verfügbar.', { type: 'warn' }); return; }
        dynamicSlot.replaceChildren(h('div', { class: 'cc-loading' }, icon('progress_activity', 'cn-spin'), h('span', { text: tab === 'files' ? 'Lade Dateien …' : 'Lade Issues …' })));
        try {
            const args = tab === 'files'
                ? { owner: pair.owner, repo: pair.repo, path: '', ...(d.branch ? { branch: d.branch } : {}) }
                : { owner: pair.owner, repo: pair.repo, state: 'open' };
            const r = await MCP.call(srv, toolName, args);
            const built = CC()?.buildCardFromToolResult?.({ server: srv, specialKind: 'github', tool: toolName, args, result: r, resultText: resultText(r) });
            if (built?.k === 'github-files') dynamicSlot.replaceChildren(buildGithubFilesCard(built));
            else if (built?.k === 'github-issues') dynamicSlot.replaceChildren(buildGithubIssuesCard(built));
            else dynamicSlot.replaceChildren(h('div', { class: 'cc-empty', text: 'Keine Einträge gefunden.' }));
        } catch (e) {
            dynamicSlot.replaceChildren(h('div', { class: 'cc-error' }, icon('error'), h('span', { text: e.message || 'Laden fehlgeschlagen' })));
        }
    };

    const head = h('div', { class: 'cc-head' },
        serviceLogo('github.com', 'code'),
        h('div', { class: 'cc-head-meta' },
            h('strong', { text: d.fullName || 'Repository' }),
            h('small', { text: [d.private ? 'Privat' : 'Öffentlich', d.language, `Branch ${d.branch || 'main'}`].filter(Boolean).join(' · ') })
        ),
        d.url ? h('a', { class: 'cc-btn ghost sm', href: d.url, target: '_blank', rel: 'noopener noreferrer' }, icon('open_in_new'), h('span', { text: 'Auf GitHub' })) : null
    );
    const desc = d.description ? h('p', { class: 'cc-desc', text: d.description }) : null;
    const stats = h('div', { class: 'cc-metrics' },
        h('div', { class: 'cc-metric' }, h('span', { class: 'cc-metric-v', text: String(d.stars ?? 0) }), h('small', { text: 'Stars' })),
        h('div', { class: 'cc-metric' }, h('span', { class: 'cc-metric-v', text: String(d.forks ?? 0) }), h('small', { text: 'Forks' })),
        h('div', { class: 'cc-metric' }, h('span', { class: 'cc-metric-v', text: String(d.openIssues ?? 0) }), h('small', { text: 'Offene Issues' }))
    );
    const actions = pair ? h('div', { class: 'cc-actions' },
        h('button', { type: 'button', class: 'cc-btn ghost sm', onclick: () => openLiveTab('files') }, icon('folder_open'), h('span', { text: 'Dateien ansehen' })),
        h('button', { type: 'button', class: 'cc-btn ghost sm', onclick: () => openLiveTab('issues') }, icon('adjust'), h('span', { text: 'Offene Issues' }))
    ) : null;

    card.append(head, desc, stats, actions, dynamicSlot);
    return card;
}

function buildGithubCommitCard(d) {
    const card = h('div', { class: 'cc-card cc-github cc-commit-ok' });
    const head = h('div', { class: 'cc-head' },
        serviceLogo('github.com', 'code'),
        h('div', { class: 'cc-head-meta' },
            h('strong', { text: d.title || 'Änderung auf GitHub übertragen' }),
            h('small', { text: [d.repo, d.branch ? `Branch ${d.branch}` : '', d.sha ? `Commit ${d.sha}` : 'Gespeichert'].filter(Boolean).join(' · ') })
        ),
        d.url ? h('a', { class: 'cc-btn primary sm', href: d.url, target: '_blank', rel: 'noopener noreferrer' }, icon('open_in_new'), h('span', { text: 'Auf GitHub ansehen' })) : null
    );
    const filesEl = Array.isArray(d.files) && d.files.length
        ? h('div', { class: 'cc-commit-files' }, ...d.files.map(f => h('code', { class: 'cc-mono', text: f })))
        : null;
    card.append(head, filesEl);
    return card;
}

// ---------- 3. Aufgaben-Karte (Linear, Jira, Todoist, Asana, ClickUp, monday) ----------
function buildTasksCardEl(d) {
    const items = (Array.isArray(d.items) ? d.items : []).map(x => ({ ...x }));
    let filter = 'all';
    const card = h('div', { class: 'cc-card cc-tasks' });
    const tabsSlot = h('div', { class: 'cc-tabs' });
    const listSlot = h('div', { class: 'cc-list' });

    const draw = () => {
        const openCount = items.filter(x => !x.done).length;
        const doneCount = items.length - openCount;
        tabsSlot.replaceChildren(...[
            ['all', `Alle (${items.length})`],
            ['open', `Offen (${openCount})`],
            ['done', `Erledigt (${doneCount})`]
        ].map(([id, label]) => h('button', {
            type: 'button',
            class: 'cc-tab' + (filter === id ? ' on' : ''),
            onclick: () => { filter = id; draw(); }
        }, label)));

        const visible = items.filter(x => filter === 'all' || (filter === 'open' ? !x.done : x.done));
        if (!visible.length) {
            listSlot.replaceChildren(h('div', { class: 'cc-empty', text: 'Keine Aufgaben in dieser Ansicht.' }));
            return;
        }
        listSlot.replaceChildren(...visible.map(it => {
            const meta = [it.id, it.status, it.priority, it.assignee, it.due ? `Fällig ${it.due}` : ''].filter(Boolean).join(' · ');
            const chk = h('button', {
                type: 'button',
                class: 'cc-task-chk' + (it.done ? ' is-done' : ''),
                title: it.done ? 'Als offen markieren' : 'Abhaken',
                'aria-label': `${it.title} umschalten`,
                onclick: (e) => { e.stopPropagation(); it.done = !it.done; it.status = it.done ? 'Erledigt' : 'Offen'; draw(); }
            }, icon(it.done ? 'check_circle' : 'radio_button_unchecked'));
            return h('div', { class: 'cc-row cc-task-row' + (it.done ? ' is-done' : '') },
                chk,
                h('div', { class: 'cc-row-main' },
                    h('span', { class: 'cc-row-title', text: it.title }),
                    h('small', { class: 'cc-row-meta', text: meta })
                ),
                it.url ? h('a', { class: 'cc-ext-link', href: it.url, target: '_blank', rel: 'noopener noreferrer', title: `In ${d.source} öffnen` }, icon('arrow_outward')) : null
            );
        }));
    };

    const head = h('div', { class: 'cc-head' },
        serviceLogo(d.domain || CAT()?.domainOf?.(CAT()?.byId?.(d.catalogId)), 'checklist'),
        h('div', { class: 'cc-head-meta' },
            h('strong', { text: `${d.source || 'Aufgaben'}` }),
            h('small', { text: `${items.length} ${items.length === 1 ? 'Aufgabe' : 'Aufgaben'} · ${items.filter(x => !x.done).length} offen` })
        )
    );
    card.append(head, tabsSlot, listSlot);
    draw();
    return card;
}

// ---------- 4. Kalender-Karte (Cal.com, Calendly, Google Calendar, Outlook, Zoom) ----------
function fmtEventTime(start, end) {
    try {
        const s = new Date(start);
        if (Number.isNaN(s.getTime())) return { date: start || '', time: '' };
        const date = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: '2-digit', month: 'short' }).format(s);
        const t1 = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' }).format(s);
        if (!end) return { date, time: t1 };
        const e = new Date(end);
        const t2 = Number.isNaN(e.getTime()) ? '' : new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' }).format(e);
        return { date, time: t2 ? `${t1} – ${t2}` : t1 };
    } catch (_) {
        return { date: String(start || ''), time: '' };
    }
}

function buildCalendarCardEl(d) {
    const items = Array.isArray(d.items) ? d.items : [];
    const card = h('div', { class: 'cc-card cc-calendar' });
    const head = h('div', { class: 'cc-head' },
        serviceLogo(d.domain || CAT()?.domainOf?.(CAT()?.byId?.(d.catalogId)), 'calendar_month'),
        h('div', { class: 'cc-head-meta' },
            h('strong', { text: d.source || 'Kalender' }),
            h('small', { text: `${items.length} ${items.length === 1 ? 'Termin' : 'Termine'}` })
        )
    );
    const list = h('div', { class: 'cc-list' }, ...items.map(ev => {
        const { date, time } = fmtEventTime(ev.start, ev.end);
        const meta = [date, ev.location && !/^https?:/i.test(ev.location) ? ev.location : '', ev.attendees?.length ? ev.attendees.join(', ') : ''].filter(Boolean).join(' · ');
        const joinUrl = ev.url || (/^https?:/i.test(ev.location || '') ? ev.location : '');
        return h('div', { class: 'cc-row cc-cal-row' },
            h('div', { class: 'cc-cal-time' },
                h('span', { class: 'cc-mono', text: time || 'Ganztägig' }),
                h('small', { text: date })
            ),
            h('div', { class: 'cc-row-main' },
                h('span', { class: 'cc-row-title', text: ev.title }),
                meta ? h('small', { class: 'cc-row-meta', text: meta }) : null
            ),
            joinUrl ? h('a', { class: 'cc-btn ghost sm', href: joinUrl, target: '_blank', rel: 'noopener noreferrer' }, icon('open_in_new'), h('span', { text: 'Öffnen' })) : null
        );
    }));
    card.append(head, list);
    return card;
}

// ---------- 5. Design-Karte (Figma, Canva, Miro, Framer, Webflow) ----------
function buildDesignCardEl(d) {
    const items = Array.isArray(d.items) ? d.items : [];
    const colors = Array.isArray(d.colors) ? d.colors : [];
    const card = h('div', { class: 'cc-card cc-design' });
    const head = h('div', { class: 'cc-head' },
        serviceLogo(d.domain || CAT()?.domainOf?.(CAT()?.byId?.(d.catalogId)), 'design_services'),
        h('div', { class: 'cc-head-meta' },
            h('strong', { text: d.title || d.source || 'Design' }),
            h('small', { text: [d.source || 'Design', `${items.length} Elemente`, colors.length ? `${colors.length} Farben` : ''].filter(Boolean).join(' · ') })
        )
    );

    const swatchBar = colors.length ? h('div', { class: 'cc-swatches' }, ...colors.map(hex => h('button', {
        type: 'button',
        class: 'cc-swatch',
        title: `${hex} kopieren`,
        onclick: async () => { try { await navigator.clipboard.writeText(hex); toast(`${hex} kopiert`, { type: 'ok' }); } catch (_) {} }
    }, h('span', { class: 'cc-swatch-dot', style: `background:${hex}` }), h('code', { class: 'cc-mono', text: hex })))) : null;

    const grid = items.length ? h('div', { class: 'cc-design-grid' }, ...items.map(it => {
        const preview = h('div', { class: 'cc-design-thumb' }, icon('design_services'));
        if (it.thumb) {
            const img = h('img', { src: it.thumb, alt: it.name, loading: 'lazy', referrerpolicy: 'no-referrer' });
            img.addEventListener('error', () => img.remove());
            preview.replaceChildren(img);
        }
        const tag = it.url ? 'a' : 'div';
        return h(tag, {
            class: 'cc-design-item',
            ...(it.url ? { href: it.url, target: '_blank', rel: 'noopener noreferrer' } : {})
        },
            preview,
            h('div', { class: 'cc-design-meta' },
                h('strong', { text: it.name }),
                h('small', { text: [it.type, it.updatedAt ? it.updatedAt.slice(0, 10) : ''].filter(Boolean).join(' · ') })
            )
        );
    })) : null;

    card.append(head, swatchBar, grid);
    return card;
}

// ---------- 6. Zahlungs-Karte (Stripe, PayPal, Square, Lemon Squeezy, Shopify) ----------
function payStatusInfo(st) {
    const s = String(st || '').toLowerCase();
    if (/paid|succeeded|complete|captured|active/.test(s)) return { cls: 'ok', icon: 'check_circle', label: 'Bezahlt' };
    if (/fail|canceled|cancelled|void|declined/.test(s)) return { cls: 'err', icon: 'cancel', label: 'Fehlgeschlagen' };
    if (/refund/.test(s)) return { cls: 'warn', icon: 'undo', label: 'Erstattet' };
    return { cls: 'warn', icon: 'schedule', label: 'Offen' };
}

function buildPaymentsCardEl(d) {
    const items = Array.isArray(d.items) ? d.items : [];
    const card = h('div', { class: 'cc-card cc-payments' });
    const head = h('div', { class: 'cc-head' },
        serviceLogo(d.domain || CAT()?.domainOf?.(CAT()?.byId?.(d.catalogId)), 'payments'),
        h('div', { class: 'cc-head-meta' },
            h('strong', { text: d.source || 'Zahlungen' }),
            h('small', { text: `${d.count || items.length} Buchungen · Gesamt ${d.totalFormatted || ''}` })
        ),
        d.totalFormatted ? h('div', { class: 'cc-pay-total', text: d.totalFormatted }) : null
    );
    const list = h('div', { class: 'cc-list' }, ...items.map(it => {
        const st = payStatusInfo(it.status);
        const tag = it.url ? 'a' : 'div';
        return h(tag, {
            class: 'cc-row cc-pay-row',
            ...(it.url ? { href: it.url, target: '_blank', rel: 'noopener noreferrer' } : {})
        },
            h('div', { class: 'cc-row-main' },
                h('span', { class: 'cc-row-title', text: it.label }),
                h('small', { class: 'cc-row-meta', text: [it.id, it.date].filter(Boolean).join(' · ') })
            ),
            h('span', { class: `cc-pay-st st-${st.cls}` }, icon(st.icon), h('span', { text: st.label })),
            h('span', { class: 'cc-pay-amt', text: it.amount })
        );
    }));
    card.append(head, list);
    return card;
}

// ---------- 7. Spezial-GitHub-Push-Bestätigungsfenster mit Diff-Vorschau ----------
export function requestGithubPushPermission({ hostEl, server, toolName, args, preview }) {
    return new Promise((resolve) => {
        const chatContainer = document.getElementById('chat-container');
        const host = (hostEl && hostEl.isConnected)
            ? hostEl
            : chatContainer?.querySelector('.message-row.streaming .inline-perm-slot')
                || chatContainer?.querySelector('.message-row:last-child .inline-perm-slot')
                || chatContainer;
        if (!host) return resolve({ choice: false, args });

        const card = h('div', { class: 'inline-perm-card cc-gh-push-card', role: 'region', 'aria-label': 'GitHub-Änderung bestätigen' });
        const head = h('div', { class: 'ip-head' },
            serviceLogo('github.com', 'code'),
            h('div', { class: 'ip-titles' },
                h('div', { class: 'ip-title', text: preview.kind === 'pr' ? 'Pull Request auf GitHub erstellen?' : preview.kind === 'delete' ? 'Datei auf GitHub löschen?' : 'Änderungen auf GitHub pushen?' }),
                h('div', { class: 'ip-sub', text: `${preview.repo} · Branch ${preview.branch}${preview.baseBranch ? ` → ${preview.baseBranch}` : ''} · ${toolName}` })
            )
        );

        const msgInput = h('input', {
            type: 'text',
            class: 'cc-gh-msg-input',
            value: preview.message || '',
            placeholder: preview.kind === 'pr' ? 'Pull-Request-Titel …' : 'Commit-Nachricht …',
            'aria-label': preview.kind === 'pr' ? 'Pull-Request-Titel' : 'Commit-Nachricht'
        });

        const msgBlock = h('div', { class: 'cc-gh-msg-wrap' },
            h('label', { class: 'cc-gh-label', text: preview.kind === 'pr' ? 'Titel' : 'Commit-Nachricht' }),
            msgInput
        );

        // Datei-Tabs + Diff-Vorschau
        let activeFileIdx = 0;
        const files = Array.isArray(preview.files) ? preview.files : [];
        const fileTabs = h('div', { class: 'cc-tabs cc-gh-ftabs' });
        const diffBox = h('div', { class: 'cc-diff-box' });

        const drawDiff = () => {
            if (!files.length) {
                if (preview.body) {
                    diffBox.replaceChildren(h('pre', { class: 'cc-code' }, h('code', { text: preview.body.slice(0, 3000) })));
                } else {
                    diffBox.replaceChildren(h('div', { class: 'cc-empty', text: 'Keine Datei-Änderungen im Aufruf.' }));
                }
                return;
            }
            fileTabs.replaceChildren(...files.map((f, i) => h('button', {
                type: 'button',
                class: 'cc-tab' + (i === activeFileIdx ? ' on' : ''),
                onclick: () => { activeFileIdx = i; drawDiff(); }
            },
                h('span', { class: 'cc-mono', text: f.path }),
                h('span', { class: 'cc-diff-counts', text: ` +${f.diff.added} -${f.diff.removed}` })
            )));

            const cur = files[activeFileIdx] || files[0];
            const rows = (cur.diff?.lines || []).map(ln => h('div', {
                class: 'cc-diff-line ' + (ln.t === '+' ? 'add' : ln.t === '-' ? 'del' : 'ctx')
            },
                h('span', { class: 'cc-diff-ln', text: String(ln.n) }),
                h('span', { class: 'cc-diff-sig', text: ln.t }),
                h('span', { class: 'cc-diff-txt', text: ln.text || ' ' })
            ));
            if (cur.diff?.truncated) {
                rows.push(h('div', { class: 'cc-diff-more', text: '… weitere Zeilen gekürzt' }));
            }
            diffBox.replaceChildren(h('div', { class: 'cc-diff-code' }, ...rows));
        };
        drawDiff();

        // Fußzeile: Abbrechen · Immer erlauben · Jetzt pushen
        const denyBtn = h('button', { type: 'button', class: 'ip-btn ip-btn-ghost', text: 'Abbrechen' });
        const allowBtn = h('button', { type: 'button', class: 'ip-btn ip-btn-primary' }, icon('publish'), h('span', { text: preview.actionLabel || 'Jetzt pushen' }));

        const alwaysWrap = h('div', { class: 'ip-always-wrap' });
        const splitBtn = h('button', { type: 'button', class: 'ip-btn ip-btn-outline ip-split-btn', 'aria-haspopup': 'menu', 'aria-expanded': 'false' },
            h('span', { text: 'Immer erlauben' }), icon('expand_more'));
        const alwaysMenu = h('div', { class: 'ip-always-menu hidden', role: 'menu' },
            h('button', { type: 'button', class: 'ip-always-item', role: 'menuitem', onclick: (e) => { e.stopPropagation(); finish('always-tool'); } }, icon('build'), h('span', { text: `Dieses Werkzeug (${toolName})` })),
            h('button', { type: 'button', class: 'ip-always-item', role: 'menuitem', onclick: (e) => { e.stopPropagation(); finish('always-server'); } }, icon('hub'), h('span', { text: `Server „${server?.name || 'GitHub'}“ komplett` }))
        );
        splitBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const open = alwaysMenu.classList.toggle('hidden') === false;
            splitBtn.setAttribute('aria-expanded', String(open));
        });
        alwaysWrap.append(splitBtn, alwaysMenu);

        const foot = h('div', { class: 'ip-foot' }, denyBtn, h('div', { class: 'ip-foot-right' }, alwaysWrap, allowBtn));
        card.append(head, h('div', { class: 'ip-body' }, msgBlock, files.length ? fileTabs : null, diffBox), foot);
        host.append(card);
        if (chatContainer && host.closest('#chat-container')) chatContainer.scrollTop = chatContainer.scrollHeight;

        let done = false;
        const onDoc = (e) => { if (!alwaysWrap.contains(e.target)) alwaysMenu.classList.add('hidden'); };
        const onKey = (e) => { if (e.key === 'Escape' && !done) { e.stopPropagation(); finish(false); } };
        document.addEventListener('click', onDoc);
        document.addEventListener('keydown', onKey);

        function finish(choice) {
            if (done) return;
            done = true;
            document.removeEventListener('click', onDoc);
            document.removeEventListener('keydown', onKey);

            const editedArgs = { ...(args || {}) };
            const editedMsg = msgInput.value.trim();
            if (choice && editedMsg && preview.messageField) {
                editedArgs[preview.messageField] = editedMsg;
            }
            card.classList.add('settled', choice ? 'allowed' : 'denied');
            const settled = h('div', { class: 'ip-settled' },
                icon(choice ? 'check_circle' : 'cancel'),
                h('strong', { text: choice ? `${preview.actionLabel || 'Push'} freigegeben` : 'Push abgebrochen' }),
                h('span', { class: 'ip-settled-target', text: `· ${preview.repo} (${preview.branch})` })
            );
            card.replaceChildren(settled);
            resolve({ choice, decision: choice, args: editedArgs });
        }

        denyBtn.addEventListener('click', () => finish(false));
        allowBtn.addEventListener('click', () => finish('once'));
        setTimeout(() => allowBtn.focus(), 10);
    });
}

// ---------- 7b. Google Drive Spezial-Karte (Explorer, Live-Suche & Inline-Vorschau) ----------
function gdriveFileMeta(mimeType) {
    const m = String(mimeType || '').toLowerCase();
    if (m === 'application/vnd.google-apps.folder') return { icon: 'folder', cls: 'cc-gd-ic-folder', label: 'Ordner' };
    if (m === 'application/vnd.google-apps.document') return { icon: 'description', cls: 'cc-gd-ic-doc', label: 'Google Doc' };
    if (m === 'application/vnd.google-apps.spreadsheet') return { icon: 'table_chart', cls: 'cc-gd-ic-sheet', label: 'Google Tabelle' };
    if (m === 'application/vnd.google-apps.presentation') return { icon: 'slideshow', cls: 'cc-gd-ic-slide', label: 'Präsentation' };
    if (m.includes('pdf')) return { icon: 'picture_as_pdf', cls: 'cc-gd-ic-pdf', label: 'PDF' };
    if (m.startsWith('image/')) return { icon: 'image', cls: 'cc-gd-ic-img', label: 'Bild' };
    if (m.startsWith('text/') || /json|javascript|markdown|csv/.test(m)) return { icon: 'article', cls: 'cc-gd-ic-text', label: 'Text' };
    return { icon: 'draft', cls: 'cc-gd-ic-other', label: 'Datei' };
}

function fmtShortDate(iso) {
    if (!iso) return '';
    try {
        const dt = new Date(iso);
        if (Number.isNaN(dt.getTime())) return '';
        return new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: 'short', year: 'numeric' }).format(dt);
    } catch (_) { return ''; }
}

function buildGdriveCardEl(d) {
    const card = h('div', { class: 'cc-card cc-gdrive' });
    let mode = d.mode || (d.file ? 'file' : 'list');
    let curItems = Array.isArray(d.items) ? d.items : [];
    let curFile = d.file || null;
    let curAction = d.action || '';
    let curQuery = d.query || '';
    let prevList = curItems.length ? { items: curItems, query: curQuery } : null;
    let loading = false;
    let errText = '';
    let needsReauth = false;

    const headSub = h('small');
    const bodySlot = h('div', { class: 'cc-gd-body' });

    const searchIn = h('input', {
        type: 'search',
        class: 'cc-gd-search-in',
        value: curQuery,
        placeholder: 'In Google Drive suchen …',
        'aria-label': 'In Google Drive suchen'
    });

    const runDrive = async (toolName, args, saveHistory = false) => {
        if (saveHistory && mode === 'list') prevList = { items: curItems, query: curQuery };
        loading = true; errText = ''; needsReauth = false; draw();
        try {
            const res = await GDrive.callTool(toolName, args);
            const built = CC()?.buildCardFromToolResult?.({
                server: GDrive.asServer() || { name: 'Google Drive' },
                specialKind: 'gdrive',
                tool: toolName,
                args,
                result: res,
                resultText: resultText(res)
            });
            if (built?.k === 'gdrive-files') {
                mode = built.mode || 'list';
                curItems = built.items || [];
                curFile = built.file || null;
                curAction = built.action || '';
                if (toolName === 'drive_search_files') curQuery = args.query || '';
                else if (toolName === 'drive_list_files') curQuery = '';
            }
        } catch (e) {
            errText = e?.message || 'Google Drive konnte nicht geladen werden.';
            needsReauth = e?.code === 'NEEDS_REAUTH';
        } finally {
            loading = false; draw();
        }
    };

    const searchForm = h('form', {
        class: 'cc-gd-search',
        onsubmit: (e) => {
            e.preventDefault();
            const q = searchIn.value.trim();
            if (q) runDrive('drive_search_files', { query: q, pageSize: 20 });
            else runDrive('drive_list_files', { pageSize: 20 });
        }
    },
        icon('search', 'cc-gd-search-ic'),
        searchIn,
        h('button', { type: 'submit', class: 'cc-btn ghost sm', text: 'Suchen' })
    );

    const draw = () => {
        if (mode === 'action' && curFile) {
            const actionText = curAction === 'created' ? 'In Google Drive erstellt' : curAction === 'updated' ? 'In Google Drive aktualisiert' : 'In den Papierkorb verschoben';
            headSub.textContent = `Google Drive · ${actionText}`;
        } else if (mode === 'file' && curFile) {
            const info = gdriveFileMeta(curFile.mimeType);
            headSub.textContent = [info.label, curFile.size ? fmtBytes(curFile.size) : '', fmtShortDate(curFile.modifiedTime)].filter(Boolean).join(' · ');
        } else {
            headSub.textContent = [curQuery ? `Suche „${curQuery}“` : 'Meine Ablage', `${curItems.length} ${curItems.length === 1 ? 'Eintrag' : 'Einträge'}`].join(' · ');
        }

        if (loading) {
            bodySlot.replaceChildren(h('div', { class: 'cc-loading' }, icon('progress_activity', 'cn-spin'), h('span', { text: 'Lade aus Google Drive …' })));
            return;
        }
        if (errText) {
            bodySlot.replaceChildren(
                h('div', { class: 'cc-error' }, icon('error'), h('span', { text: errText })),
                needsReauth ? h('div', { class: 'cc-actions' }, createGoogleSignInButton('Mit Google anmelden', async () => {
                    try {
                        await GDrive.connect();
                        runDrive(curQuery ? 'drive_search_files' : 'drive_list_files', curQuery ? { query: curQuery } : { pageSize: 20 });
                    } catch (e) {
                        if (!/geschlossen|abgebrochen/i.test(e?.message || '')) toast(e.message, { type: 'error' });
                    }
                })) : null
            );
            return;
        }
        if (mode === 'action' && curFile) {
            const label = curAction === 'created' ? 'Datei erstellt' : curAction === 'updated' ? 'Datei aktualisiert' : 'In den Papierkorb verschoben';
            bodySlot.replaceChildren(
                h('div', { class: 'cc-commit-ok' }, icon(curAction === 'deleted' ? 'delete' : 'check_circle'), h('span', { text: `${label}: ${curFile.name}` })),
                curFile.webViewLink && curAction !== 'deleted' ? h('div', { class: 'cc-actions' },
                    h('a', { class: 'cc-btn primary sm', href: curFile.webViewLink, target: '_blank', rel: 'noopener noreferrer' }, icon('open_in_new'), h('span', { text: 'In Google Drive öffnen' }))
                ) : null
            );
            return;
        }
        if (mode === 'file' && curFile) {
            const backBtn = prevList ? h('button', {
                type: 'button',
                class: 'cc-btn ghost sm',
                onclick: () => { mode = 'list'; curItems = prevList.items; curQuery = prevList.query; curFile = null; draw(); }
            }, icon('arrow_back'), h('span', { text: 'Zurück' })) : null;
            const copyBtn = curFile.content ? h('button', {
                type: 'button',
                class: 'cc-btn ghost sm',
                onclick: async () => { try { await navigator.clipboard.writeText(curFile.content); toast('Text kopiert', { type: 'ok' }); } catch (_) {} }
            }, icon('content_copy'), h('span', { text: 'Kopieren' })) : null;
            const openBtn = curFile.webViewLink ? h('a', {
                class: 'cc-btn ghost sm',
                href: curFile.webViewLink,
                target: '_blank',
                rel: 'noopener noreferrer'
            }, icon('open_in_new'), h('span', { text: 'In Drive' })) : null;

            bodySlot.replaceChildren(
                h('div', { class: 'cc-gh-filebar' },
                    backBtn,
                    h('span', { class: 'cc-row-title', text: curFile.name }),
                    h('div', { class: 'cc-spacer' }),
                    copyBtn,
                    openBtn
                ),
                curFile.isBinary
                    ? h('p', { class: 'cc-empty', text: curFile.note || 'Diese Datei ist eine Binärdatei. Öffne sie direkt in Google Drive.' })
                    : h('pre', { class: 'cc-code' }, h('code', { text: curFile.content || '(Leere Datei)' }))
            );
            return;
        }
        if (!curItems.length) {
            bodySlot.replaceChildren(h('p', { class: 'cc-empty', text: curQuery ? `Keine Google-Drive-Dateien für „${curQuery}“ gefunden.` : 'Keine Dateien in dieser Ansicht.' }));
            return;
        }

        const list = h('div', { class: 'cc-list' }, ...curItems.map(it => {
            const info = gdriveFileMeta(it.mimeType);
            const isFolder = it.mimeType === 'application/vnd.google-apps.folder';
            const meta = [info.label, it.size ? fmtBytes(it.size) : '', fmtShortDate(it.modifiedTime), it.owner].filter(Boolean).join(' · ');
            return h('div', { class: 'cc-row cc-gd-row' },
                h('button', {
                    type: 'button',
                    class: 'cc-gd-item-btn',
                    onclick: () => isFolder
                        ? runDrive('drive_list_files', { folderId: it.id, pageSize: 25 }, true)
                        : runDrive('drive_read_file', { fileId: it.id }, true)
                },
                    icon(info.icon, `cc-gd-ic ${info.cls}`),
                    h('div', { class: 'cc-row-main' },
                        h('span', { class: 'cc-row-title', text: it.name }),
                        h('small', { class: 'cc-row-meta', text: meta })
                    )
                ),
                it.webViewLink ? h('a', {
                    class: 'cc-ext-ic',
                    href: it.webViewLink,
                    target: '_blank',
                    rel: 'noopener noreferrer',
                    title: 'In Google Drive öffnen',
                    'aria-label': `${it.name} in Google Drive öffnen`
                }, icon('arrow_outward')) : null
            );
        }));
        bodySlot.replaceChildren(list);
    };

    const head = h('div', { class: 'cc-head' },
        serviceLogo('drive.google.com', 'add_to_drive'),
        h('div', { class: 'cc-head-meta' },
            h('strong', { text: d.mode === 'file' && d.file?.name ? d.file.name : (d.source || 'Google Drive') }),
            headSub
        ),
        h('a', { class: 'cc-btn ghost sm', href: 'https://drive.google.com', target: '_blank', rel: 'noopener noreferrer' }, icon('open_in_new'), h('span', { text: 'Drive' }))
    );

    card.append(head, mode === 'list' ? searchForm : null, bodySlot);
    draw();
    return card;
}

// ---------- 8. Widget-Dispatcher (<connectorcard>) ----------
export function buildConnectorCard(w) {
    const d = CC()?.parseCard?.(w.body);
    if (!d) return null;
    switch (d.k) {
        case 'suggest': return buildSuggestCardEl(d);
        case 'github-repo': return buildGithubRepoCard(d);
        case 'github-files': return buildGithubFilesCard(d);
        case 'github-issues': return buildGithubIssuesCard(d);
        case 'github-commit': return buildGithubCommitCard(d);
        case 'gdrive-files': return buildGdriveCardEl(d);
        case 'tasks-list': return buildTasksCardEl(d);
        case 'calendar-events': return buildCalendarCardEl(d);
        case 'design-showcase': return buildDesignCardEl(d);
        case 'payments-ledger': return buildPaymentsCardEl(d);
        default: return null;
    }
}

export function registerConnectorCards() {
    window.CodenWidgets = window.CodenWidgets || {};
    window.CodenWidgets.connectorcard = buildConnectorCard;
}
