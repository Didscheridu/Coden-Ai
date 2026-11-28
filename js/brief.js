// js/brief.js – Aurelius' Morgenbrief (Route #/morgenbrief, nur in Aurelius).
// Jeden Morgen um 07:00 liegt hier ein Brief: was das Nacht-Team erledigt hat (z. B. eine vergessene Hausaufgabe in
// Kaydens Handschrift), was heute ansteht und was gelernt werden muss. „Jetzt anfordern“ startet einen neuen (≈ 2–5 Min.).
// Die App schickt dafür regelmäßig den Lern-Studio-Stand an den Server (Schnappschuss). Logik: shared/brief-core.js.
import { apiJson } from './backend.js';
import { toast } from './toast.js';
import { h, icon, timeAgo } from './apps/dom.js';
import { UI } from './ui.js';
import { StudyStore } from './study-store.js';
import { Storage } from './storage.js';
import { confirmBox } from './apps/dialogs.js';

const B = () => window.CodenBrief;
const tz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Berlin'; } catch (_) { return 'Europe/Berlin'; } };
const STATE_ICON = { wait: 'schedule', run: 'progress_activity', done: 'check_circle', error: 'error' };

let getChats = () => [];
let tickTimer = null, pollTimer = null, clockTimer = null;
let state = { settings: null, briefs: [], unseen: 0, left: 4, cron: true, today: '' };
let view = { host: null, openId: null, text: '' };

function snapshot() {
    try {
        const st = StudyStore.get();
        const name = Storage.getSettings().userName || '';
        return B().snapshotFromStudy(st, { name, handwriting: !!StudyStore.handwritingContext(), chats: getChats() });
    } catch (_) { return null; }
}

function badge(n) {
    state.unseen = n;
    const el = document.getElementById('brief-nav-badge');
    if (el) { el.textContent = n > 9 ? '9+' : String(n); el.style.display = n ? 'flex' : 'none'; }
}

async function load() {
    const r = await apiJson('/brief');
    state = { ...state, ...r };
    badge(r.unseen || 0);
    return r;
}

// ---------- Hintergrund: Schnappschuss schicken, heutigen Brief anstoßen ----------
async function tick() {
    if (document.hidden) return;
    try {
        const snap = snapshot();
        const r = await apiJson('/brief/tick', { method: 'POST', body: JSON.stringify(snap ? { snapshot: snap, tz: tz() } : {}) });
        if (r.started) {
            if (document.documentElement.dataset.brand === 'aurelius') toast('Aurelius schreibt deinen Morgenbrief … ☀️', { type: 'info', ms: 6000, action: { label: 'Ansehen', run: () => { location.hash = '#/morgenbrief'; } } });
            if (view.host) refresh(r.id);
        }
        await load();
    } catch (_) { /* offline: später nochmal */ }
}

export const Brief = {
    start({ chats } = {}) {
        if (typeof chats === 'function') getChats = chats;
        if (tickTimer) return;
        setTimeout(tick, 2500);
        tickTimer = setInterval(tick, 10 * 60_000);
        document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
    },
    stop() { clearInterval(tickTimer); tickTimer = null; },
    unseen: () => state.unseen
};

// ---------- Ansicht ----------
const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function headerEl() {
    const s = state.settings || { enabled: true, time: '07:00' };
    const sw = h('input', { type: 'checkbox', class: 'bf-switch-in', checked: !!s.enabled, 'aria-label': 'Jeden Morgen einen Morgenbrief' });
    const time = h('input', { type: 'time', class: 'bf-time', value: s.time, min: '04:00', max: '12:00', step: '900', 'aria-label': 'Uhrzeit' });
    const saveSet = async () => {
        try { const r = await apiJson('/brief/settings', { method: 'PUT', body: JSON.stringify({ enabled: sw.checked, time: time.value || '07:00', tz: tz() }) }); state.settings = r.settings; toast(r.settings.enabled ? `Morgenbrief jeden Tag um ${r.settings.time} Uhr` : 'Morgenbrief pausiert', { type: 'ok' }); }
        catch (e) { toast(e.message, { type: 'error' }); }
    };
    sw.addEventListener('change', saveSet); time.addEventListener('change', saveSet);
    const now = h('button', { type: 'button', class: 'bf-now', onclick: requestNow }, icon('auto_awesome'), h('span', { text: 'Jetzt einen anfordern' }));
    if (state.left <= 0) { now.disabled = true; now.title = 'Für heute sind alle Morgenbriefe auf Anfrage verbraucht.'; }
    return h('header', { class: 'bf-head' },
        h('div', { class: 'bf-crest' }, h('img', { src: 'images/aurelius-logo.svg', alt: '' })),
        h('div', { class: 'bf-intro' },
            h('div', { class: 'bf-kicker', text: 'Aurelius · Morgenbrief' }),
            h('h1', { text: 'Dein Morgenbrief' }),
            h('p', { text: 'Jeden Morgen schreibt dir Aurelius, was sein Team in der Nacht für dich erledigt hat – vergessene Hausaufgaben in deiner Handschrift, Lernzettel für Arbeiten – und was heute ansteht.' })),
        h('div', { class: 'bf-controls' },
            h('label', { class: 'bf-switch' }, sw, h('span', { class: 'bf-track' }, h('i')), h('span', { text: 'Jeden Morgen um' })), time,
            now,
            h('small', { class: 'bf-left', text: state.left > 0 ? `Heute noch ${state.left}× auf Anfrage` : 'Heute keine weiteren auf Anfrage' })));
}

function listEl() {
    const items = state.briefs || [];
    if (!items.length) return h('aside', { class: 'bf-list empty' }, h('p', { text: 'Noch keine Morgenbriefe.' }));
    return h('aside', { class: 'bf-list', 'aria-label': 'Frühere Morgenbriefe' }, ...items.map(b => h('button', {
        type: 'button', class: 'bf-item' + (b.id === view.openId ? ' on' : '') + (b.status === 'done' && !b.seen ? ' new' : '') + ' ' + b.status,
        onclick: () => open(b.id)
    }, h('span', { class: 'bf-dot' }), h('span', { class: 'bf-item-t' }, h('b', { text: dayLabel(b) }), h('small', { text: b.status === 'running' ? 'wird geschrieben …' : b.status === 'error' ? 'nicht fertig geworden' : (b.origin === 'manual' ? 'auf Anfrage · ' : '') + timeAgo(b.doneAt || b.at) })))));
}
function dayLabel(b) {
    try { return new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(b.date + 'T12:00:00Z')); } catch (_) { return b.date; }
}

function render() {
    if (!view.host) return;
    const paper = h('article', { class: 'bf-paper', id: 'bf-paper' });
    view.host.replaceChildren(h('div', { class: 'bf-view' }, headerEl(), h('div', { class: 'bf-body' }, listEl(), paper)));
    const cur = (state.briefs || []).find(b => b.id === view.openId);
    if (!cur) return paper.append(emptyEl());
    if (cur.status === 'running') return paper.append(progressEl(cur));
    const ans = h('div', { class: 'answer bf-letter' });
    paper.append(ans);
    try { UI.renderRich(ans, view.text || '', 'bf' + cur.id); } catch (_) { ans.textContent = view.text; }
    paper.append(h('div', { class: 'bf-foot' },
        h('span', { text: cur.origin === 'manual' ? 'Auf Anfrage geschrieben' : 'Heute Nacht geschrieben' }),
        h('button', { type: 'button', class: 'bf-del', onclick: () => remove(cur.id) }, icon('delete'), h('span', { text: 'Löschen' }))));
}

function emptyEl() {
    const s = state.settings || { time: '07:00', enabled: true };
    return h('div', { class: 'bf-empty' },
        h('img', { src: 'images/aurelius-logo.svg', alt: '' }),
        h('h2', { text: 'Noch kein Brief für heute' }),
        h('p', { text: s.enabled ? `Morgen früh um ${s.time} Uhr liegt hier dein Morgenbrief. Oder fordere jetzt einen an – das dauert etwa 2–5 Minuten.` : 'Der tägliche Morgenbrief ist pausiert. Du kannst trotzdem jederzeit einen anfordern.' }),
        h('p', { class: 'bf-hint', text: 'Tipp: Je mehr im Lern-Studio steht (Fächer, Aufträge, Arbeiten, Lernplan), desto mehr kann Aurelius in der Nacht für dich erledigen.' }));
}

function progressEl(b) {
    const started = new Date(b.at).getTime();
    const clock = h('span', { class: 'bf-clock', text: fmtTime((Date.now() - started) / 1000) });
    clearInterval(clockTimer); clockTimer = setInterval(() => { if (!clock.isConnected) return clearInterval(clockTimer); clock.textContent = fmtTime((Date.now() - started) / 1000); }, 1000);
    const steps = (b.steps && b.steps.length ? b.steps : [{ k: 'plan', label: 'Planer: Lage sichten', state: 'run' }]);
    return h('div', { class: 'bf-progress' },
        h('div', { class: 'bf-orb' }, h('img', { src: 'images/aurelius-logo.svg', alt: '' })),
        h('h2', { text: 'Aurelius schreibt deinen Morgenbrief …' }),
        h('p', {}, 'Mehrere Agenten arbeiten gleichzeitig. Das dauert etwa 2–5 Minuten – du kannst die Seite ruhig verlassen. ', clock),
        h('ol', { class: 'bf-steps' }, ...steps.map((s, i) => h('li', { class: 'bf-step ' + s.state, style: { animationDelay: (i * 60) + 'ms' } }, icon(STATE_ICON[s.state] || 'schedule'), h('span', { text: s.label })))));
}

async function open(id) {
    view.openId = id; clearTimeout(pollTimer);
    const meta = (state.briefs || []).find(b => b.id === id);
    if (meta && meta.status !== 'running') {
        try { const full = await apiJson('/brief/' + id); view.text = full.text; if (!meta.seen && meta.status === 'done') { apiJson(`/brief/${id}/seen`, { method: 'POST', body: '{}' }).catch(() => {}); meta.seen = true; badge(Math.max(0, state.unseen - 1)); } }
        catch (e) { view.text = 'Konnte nicht geladen werden: ' + e.message; }
    }
    render();
    if (meta && meta.status === 'running') poll(id);
}

function poll(id) {
    clearTimeout(pollTimer);
    pollTimer = setTimeout(async () => {
        if (!view.host || view.openId !== id) return;
        try {
            const full = await apiJson('/brief/' + id);
            const i = state.briefs.findIndex(b => b.id === id);
            if (i >= 0) state.briefs[i] = { ...state.briefs[i], ...full };
            if (full.status === 'running') {
                const list = document.querySelector('.bf-steps');
                if (list) list.replaceWith(progressEl(full).querySelector('.bf-steps')); else render();
                return poll(id);
            }
            view.text = full.text;
            if (full.status === 'done') { toast('Dein Morgenbrief ist fertig ☀️', { type: 'ok' }); apiJson(`/brief/${id}/seen`, { method: 'POST', body: '{}' }).catch(() => {}); }
            await load().catch(() => {});
            render();
        } catch (_) { poll(id); }
    }, 4000);
}

async function refresh(openId) {
    try { await load(); } catch (e) { if (view.host) view.host.replaceChildren(h('div', { class: 'bf-view' }, h('p', { class: 'bf-err', text: 'Der Morgenbrief ist gerade nicht erreichbar: ' + e.message }))); return; }
    const first = openId || view.openId || (state.briefs[0] && state.briefs[0].id) || null;
    if (first) return open(first);
    view.openId = null; render();
}

async function requestNow() {
    const btn = document.querySelector('.bf-now'); if (btn) btn.disabled = true;
    try {
        const r = await apiJson('/brief/now', { method: 'POST', body: JSON.stringify({ snapshot: snapshot() }) });
        toast('Aurelius macht sich an die Arbeit – in etwa 2–5 Minuten ist dein Brief fertig.', { type: 'ok', ms: 6000 });
        await refresh(r.id);
    } catch (e) { toast(e.message, { type: e.status === 409 ? 'info' : 'error', ms: 6000 }); if (btn) btn.disabled = false; }
}

async function remove(id) {
    if (!(await confirmBox('Diesen Morgenbrief löschen?', { ok: 'Löschen', title: 'Morgenbrief löschen' }))) return;
    try { await apiJson('/brief/' + id, { method: 'DELETE' }); view.openId = null; await refresh(); } catch (e) { toast(e.message, { type: 'error' }); }
}

export const BriefView = {
    mount(host) {
        view.host = host;
        host.replaceChildren(h('div', { class: 'bf-view bf-loading' }, h('div', { class: 'bf-orb' }, h('img', { src: 'images/aurelius-logo.svg', alt: '' })), h('p', { text: 'Lade deine Morgenbriefe …' })));
        refresh();
    },
    unmount() { view.host = null; clearTimeout(pollTimer); clearInterval(clockTimer); }
};
