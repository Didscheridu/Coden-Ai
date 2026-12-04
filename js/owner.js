// js/owner.js – Owner-Tab (#/owner): Alle Coden-Nutzer anzeigen, filtern, bannen & entbannen
import { apiJson } from './backend.js';
import { Router } from './router.js';
import { toast } from './toast.js';
import { confirmBox, promptBox } from './apps/dialogs.js';

const h = (tag, attrs = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k === 'style' && typeof v === 'string') el.setAttribute('style', v);
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
        else el.setAttribute(k, v === true ? '' : String(v));
    }
    for (const c of kids.flat()) {
        if (c != null && c !== false) el.append(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return el;
};
const ic = (name) => h('span', { class: 'material-symbols-outlined', 'aria-hidden': 'true', text: name });

function fmtRel(iso) {
    if (!iso) return '–';
    const ts = Date.parse(iso);
    if (!Number.isFinite(ts)) return '–';
    const sec = Math.max(0, Math.round((Date.now() - ts) / 1000));
    if (sec < 60) return 'gerade eben';
    if (sec < 3600) return `vor ${Math.round(sec / 60)} Min.`;
    if (sec < 86400) return `vor ${Math.round(sec / 3600)} Std.`;
    return new Date(ts).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' });
}

function fmtTokens(n) {
    const v = Number(n) || 0;
    if (!v) return '0';
    if (v >= 1_000_000) return (v / 1_000_000).toFixed(1) + ' M';
    if (v >= 1_000) return Math.round(v / 1_000) + ' k';
    return String(v);
}

export async function handleBanAction(user, onUpdated) {
    if (user.isOwner) {
        toast('Der Owner kann nicht gebannt werden.', { type: 'warn' });
        return;
    }
    if (user.banned) {
        if (!await confirmBox(`Nutzer „${user.displayName || user.email || user.uid}“ wirklich wieder entbannen?`, { ok: 'Entbannen', title: 'Nutzer entbannen' })) return;
        try {
            await apiJson(`/admin/users/${encodeURIComponent(user.uid)}/ban`, { method: 'DELETE' });
            toast(`${user.displayName || user.email || user.uid} wurde entbannt.`, { type: 'ok' });
            if (onUpdated) await onUpdated();
        } catch (e) {
            toast(e.message || 'Entbannen fehlgeschlagen.', { type: 'error' });
        }
        return;
    }
    const reason = await promptBox(`Nutzer „${user.displayName || user.email || user.uid}“ bannen?`, {
        label: 'Optionaler Grund (wird dem Nutzer angezeigt)',
        placeholder: 'Grund eingeben oder leer lassen …',
        ok: 'Bannen',
        allowEmpty: true
    });
    if (reason === null) return; // Abgebrochen
    try {
        await apiJson(`/admin/users/${encodeURIComponent(user.uid)}/ban`, {
            method: 'POST',
            body: JSON.stringify({ reason: reason.trim(), email: user.email || '' })
        });
        toast(`${user.displayName || user.email || user.uid} wurde gebannt.`, { type: 'warn' });
        if (onUpdated) await onUpdated();
    } catch (e) {
        toast(e.message || 'Bannen fehlgeschlagen.', { type: 'error' });
    }
}

let st = null;

function renderLoader(label) {
    return h('div', { class: 'cg-loader', role: 'status', 'aria-live': 'polite' },
        h('span', { class: 'cg-spinner', 'aria-hidden': 'true' }),
        h('span', { text: label })
    );
}

function render() {
    if (!st?.host) return;
    st.host.replaceChildren();
    const wrap = h('div', { class: 'own-page' });

    const head = h('div', { class: 'cg-section-head', style: 'flex-wrap:wrap;margin-bottom:18px' },
        h('h2', {}, ic('shield_person'), 'Owner-Bereich · Alle Coden-Nutzer'),
        h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' },
            h('button', {
                type: 'button', class: 'cg-btn sm',
                onclick: () => Router.go('games')
            }, ic('sports_esports'), 'CodenGames'),
            h('button', {
                type: 'button', class: 'cg-btn sm pri',
                onclick: () => loadUsers(true)
            }, ic('refresh'), 'Aktualisieren')
        )
    );
    wrap.append(head);

    if (st.loading) {
        wrap.append(renderLoader('Alle Coden-Nutzer werden geladen …'));
        st.host.append(wrap);
        return;
    }
    if (st.error) {
        wrap.append(h('div', { class: 'cg-card' },
            h('h3', {}, ic('lock'), 'Kein Zugriff'),
            h('p', { style: 'color:var(--text-secondary);font-size:14px', text: st.error })
        ));
        st.host.append(wrap);
        return;
    }

    const data = st.data || { totals: { total: 0, active24h: 0, banned: 0, inGames: 0 }, users: [] };
    const kpis = h('div', { class: 'cg-kpi-grid' },
        h('div', { class: 'cg-kpi' }, h('strong', { text: String(data.totals.total) }), h('span', { text: 'Alle Coden-Nutzer' })),
        h('div', { class: 'cg-kpi' }, h('strong', { text: String(data.totals.active24h) }), h('span', { text: 'Aktiv (24 Std.)' })),
        h('div', { class: 'cg-kpi' }, h('strong', { style: data.totals.banned ? 'color:#f87171' : '', text: String(data.totals.banned) }), h('span', { text: 'Gebannte Nutzer' })),
        h('div', { class: 'cg-kpi' }, h('strong', { text: String(data.totals.inGames) }), h('span', { text: 'In CodenGames' }))
    );

    const q = (st.query || '').toLowerCase();
    const filtered = (data.users || []).filter((u) => {
        if (st.filter === 'banned' && !u.banned) return false;
        if (st.filter === 'active' && u.banned) return false;
        if (!q) return true;
        return (u.email || '').toLowerCase().includes(q)
            || (u.displayName || '').toLowerCase().includes(q)
            || (u.gameAppName || '').toLowerCase().includes(q)
            || (u.uid || '').toLowerCase().includes(q);
    });

    const searchIn = h('input', {
        type: 'search',
        class: 'cg-input',
        style: 'max-width:340px',
        value: st.query || '',
        placeholder: 'Nutzer, E-Mail, App-Name oder UID suchen …',
        oninput: (e) => { st.query = e.target.value; render(); }
    });

    const filterRow = h('div', { style: 'display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:14px' },
        h('div', { class: 'cg-tabs', style: 'margin-bottom:0' },
            ...[['all', `Alle (${data.users.length})`], ['active', `Aktiv (${data.users.filter(u => !u.banned).length})`], ['banned', `Gebannt (${data.totals.banned})`]].map(([k, lbl]) => h('button', {
                type: 'button',
                class: 'cg-tab' + (st.filter === k ? ' active' : ''),
                onclick: () => { st.filter = k; render(); }
            }, lbl))
        ),
        searchIn
    );

    const table = h('div', { class: 'cg-table-wrap' },
        h('table', { class: 'cg-table' },
            h('thead', {}, h('tr', {},
                h('th', { text: 'Nutzer' }),
                h('th', { text: 'E-Mail' }),
                h('th', { text: 'Bereiche' }),
                h('th', { text: 'Zuletzt aktiv' }),
                h('th', { text: 'Tokens' }),
                h('th', { text: 'Status' }),
                h('th', { text: 'Aktion' })
            )),
            h('tbody', {},
                filtered.length
                    ? filtered.map((u) => h('tr', { class: u.banned ? 'own-row-banned' : '' },
                        h('td', {},
                            h('strong', { text: u.displayName || 'Nutzer' }),
                            u.gameAppName && u.gameAppName !== u.displayName ? h('div', { style: 'font-size:11.5px;color:#3fd6b4', text: `CodenGames: ${u.gameAppName}` }) : null,
                            h('div', { style: 'font-size:11px;color:var(--text-muted);font-family:monospace', text: u.uid })
                        ),
                        h('td', { style: 'color:var(--text-secondary)', text: u.email || '–' }),
                        h('td', {},
                            h('div', { style: 'display:flex;gap:4px;flex-wrap:wrap' },
                                ...(u.sources || ['Coden AI']).map(src => h('span', { class: 'cg-pill', text: src }))
                            )
                        ),
                        h('td', { text: fmtRel(u.lastSeen) }),
                        h('td', { style: 'color:var(--text-secondary)', text: fmtTokens(u.tokensTotal) }),
                        h('td', {},
                            u.isOwner
                                ? h('span', { class: 'cg-pill ok', text: 'Owner' })
                                : (u.banned
                                    ? h('div', {},
                                        h('span', { class: 'cg-pill danger', text: 'Gebannt' }),
                                        u.banReason ? h('div', { style: 'font-size:11px;color:#f87171;margin-top:3px', text: u.banReason }) : null
                                    )
                                    : h('span', { class: 'cg-pill ok', text: 'Aktiv' }))
                        ),
                        h('td', {},
                            u.isOwner
                                ? h('span', { style: 'font-size:12px;color:var(--text-muted)', text: 'Geschützt' })
                                : h('button', {
                                    type: 'button',
                                    class: 'cg-btn sm ' + (u.banned ? 'pri' : 'danger'),
                                    onclick: () => handleBanAction(u, () => loadUsers(true))
                                }, ic(u.banned ? 'lock_open' : 'block'), u.banned ? 'Entbannen' : 'Bannen')
                        )
                    ))
                    : h('tr', {}, h('td', { colspan: '7', style: 'text-align:center;color:var(--text-muted);padding:20px', text: 'Keine Nutzer gefunden.' }))
            )
        )
    );

    wrap.append(kpis, filterRow, table);
    st.host.append(wrap);
}

async function loadUsers(force = false) {
    if (!st) return;
    st.loading = true;
    st.error = '';
    render();
    try {
        st.data = await apiJson('/admin/users' + (force ? '?refresh=1' : ''));
    } catch (e) {
        st.error = e.message || 'Nur für den Owner zugänglich.';
    } finally {
        if (st) {
            st.loading = false;
            render();
        }
    }
}

export const OwnerView = {
    async mount(host) {
        st = { host, loading: true, error: '', data: null, query: '', filter: 'all' };
        document.title = 'Owner · Coden AI';
        await loadUsers(true);
    },
    unmount() {
        st = null;
        document.title = 'Coden AI';
    }
};
