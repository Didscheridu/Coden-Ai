// js/brief.js – Codens Morgenbrief (Route #/morgenbrief).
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
import { auth } from './auth.js';
import { isBriefCachedOffline, updateOfflineIndicator } from './offline-sw.js';

const B = () => window.CodenBrief;
// Coden-Zeichen (wie in der Seitenleiste), färbt sich über currentColor
const MARK_SVG = '<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="3" y="3" width="26" height="26" rx="6" fill="none" stroke="currentColor" stroke-width="2"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M12.5 11.5L8.5 16l4 4.5M19.5 11.5l4 4.5-4 4.5M17.2 10l-2.4 12"/></svg>';
const mark = () => { const el = document.createElement('span'); el.className = 'bf-mark'; el.innerHTML = MARK_SVG; return el; };
const tz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Berlin'; } catch (_) { return 'Europe/Berlin'; } };
const STATE_ICON = { wait: 'schedule', run: 'progress_activity', done: 'check_circle', error: 'error' };

let getChats = () => [];
let tickTimer = null, pollTimer = null, clockTimer = null, prefetchRunning = false;
let state = { settings: null, briefs: [], unseen: 0, left: 4, cron: true, today: '', offlineCached: false };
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

async function prefetchOfflineBriefs(briefs) {
    if (prefetchRunning || navigator.onLine === false) return;
    const uid = auth.currentUser?.uid;
    const list = (Array.isArray(briefs) ? briefs : []).filter(b => b && b.status === 'done').slice(0, 5);
    if (!uid || !list.length) return;
    prefetchRunning = true;
    try {
        for (const b of list) {
            if (navigator.onLine === false) break;
            if (await isBriefCachedOffline(uid, b.id)) continue;
            await apiJson('/brief/' + b.id).catch(() => null);
        }
        updateOfflineIndicator();
    } finally {
        prefetchRunning = false;
    }
}

async function load() {
    const r = await apiJson('/brief');
    state = { ...state, ...r, offlineCached: !!r.offlineCached };
    badge(r.unseen || 0);
    if (!r.offlineCached) setTimeout(() => { prefetchOfflineBriefs(r.briefs); }, 400);
    return r;
}

// ---------- Hintergrund: Schnappschuss schicken, heutigen Brief anstoßen ----------
async function tick() {
    if (document.hidden) return;
    try {
        const snap = snapshot();
        const r = await apiJson('/brief/tick', { method: 'POST', body: JSON.stringify(snap ? { snapshot: snap, tz: tz() } : {}) });
        if (r.started) {
            toast('Coden schreibt deinen Morgenbrief … ☀️', { type: 'info', ms: 6000, action: { label: 'Ansehen', run: () => { location.hash = '#/morgenbrief'; } } });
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
    const s = state.settings || { enabled: false, time: '07:00' };
    const sw = h('input', { type: 'checkbox', class: 'bf-switch-in', checked: !!s.enabled, 'aria-label': 'Morgenbrief einschalten' });
    const time = h('input', { type: 'time', class: 'bf-time', value: s.time, min: '04:00', max: '12:00', step: '900', 'aria-label': 'Uhrzeit' });
    const saveSet = async () => {
        try { const r = await apiJson('/brief/settings', { method: 'PUT', body: JSON.stringify({ enabled: sw.checked, time: time.value || '07:00', tz: tz() }) }); state.settings = r.settings; render(); toast(r.settings.enabled ? `Morgenbrief eingeschaltet · jeden Tag um ${r.settings.time} Uhr` : 'Morgenbrief ausgeschaltet', { type: 'ok' }); }
        catch (e) { toast(e.message, { type: 'error' }); }
    };
    sw.addEventListener('change', saveSet); time.addEventListener('change', saveSet);
    const isOffline = !!(state.offlineCached || navigator.onLine === false);
    if (isOffline) { sw.disabled = true; time.disabled = true; }
    const now = h('button', { type: 'button', class: 'bf-now', onclick: requestNow }, icon('auto_awesome'), h('span', { text: 'Jetzt einen anfordern' }));
    if (state.left <= 0 || isOffline) { now.disabled = true; now.title = isOffline ? 'Nur mit Internetverbindung verfügbar.' : 'Für heute sind alle Morgenbriefe auf Anfrage verbraucht.'; }
    return h('header', { class: 'bf-head' },
        h('div', { class: 'bf-crest' }, mark()),
        h('div', { class: 'bf-intro' },
            h('div', { class: 'bf-kicker', text: 'Coden · Morgenbrief' }),
            h('h1', { text: 'Dein Morgenbrief' }),
            h('p', { text: 'Jeden Morgen schreibt dir Coden, was sein Team in der Nacht für dich erledigt hat – vergessene Hausaufgaben in deiner Handschrift, Lernzettel für Arbeiten – und was heute ansteht.' })),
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
    const isOffline = !!(state.offlineCached || navigator.onLine === false);
    const offlineBar = isOffline
        ? h('div', { class: 'bf-offline-bar' }, icon('cloud_off'), h('span', { text: 'Offline-Ansicht · Lokal zwischengespeicherte Morgenbriefe werden angezeigt' }))
        : null;
    const paper = h('article', { class: 'bf-paper', id: 'bf-paper' });
    view.host.replaceChildren(h('div', { class: 'bf-view' }, headerEl(), offlineBar, h('div', { class: 'bf-body' }, listEl(), paper)));
    const cur = (state.briefs || []).find(b => b.id === view.openId);
    if (!cur) return paper.append(emptyEl());
    if (cur.status === 'running') return paper.append(progressEl(cur));
    paper.append(letterEl(cur));
    paper.append(h('div', { class: 'bf-foot' },
        h('span', { text: cur.origin === 'manual' ? 'Auf Anfrage geschrieben' : 'Heute Nacht geschrieben' }),
        !isOffline ? h('button', { type: 'button', class: 'bf-del', onclick: () => remove(cur.id) }, icon('delete'), h('span', { text: 'Löschen' })) : null));
}

// ---------- Der Brief, gegliedert: Kopf, Überblick, ausklappbare Abschnitte, Schlusswort ----------
const openState = new Map(); // `${briefId}:${index}` → offen?
const rich = (el, text, key) => { try { UI.renderRich(el, text || '', key); } catch (_) { el.textContent = text || ''; } return el; };

// Ein- und Ausklappen mit weicher Höhen-Animation (statt hartem Springen)
function smoothToggle(det, body, force) {
    const willOpen = typeof force === 'boolean' ? force : !det.open;
    if (willOpen === det.open) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || !body.animate) { det.open = willOpen; return; }
    det._anim?.cancel();
    if (willOpen) {
        det.open = true;
        const end = body.scrollHeight;
        det._anim = body.animate([{ height: '0px', opacity: 0 }, { height: end + 'px', opacity: 1 }], { duration: 420, easing: 'cubic-bezier(.22, 1, .36, 1)' });
    } else {
        const start = body.scrollHeight;
        det._anim = body.animate([{ height: start + 'px', opacity: 1 }, { height: '0px', opacity: 0 }], { duration: 320, easing: 'cubic-bezier(.65, 0, .35, 1)' });
        det._anim.onfinish = () => { det.open = false; };
    }
}

function sectionEl(sec, i, briefId) {
    const key = `${briefId}:${i}`;
    const isOpen = openState.has(key) ? openState.get(key) : sec.open;
    const body = h('div', { class: 'bf-sec-body' });
    body.append(rich(h('div', { class: 'answer bf-letter-md' }), sec.body, `bf${briefId}s${i}`));
    const summary = h('summary', { class: 'bf-sec-sum' },
        h('span', { class: 'bf-sec-ic' }, icon(sec.icon)),
        h('span', { class: 'bf-sec-t' },
            sec.label ? h('small', { text: sec.label }) : null,
            h('b', { text: sec.title }),
            sec.preview ? h('em', { text: sec.preview }) : null),
        sec.tags.length ? h('span', { class: 'bf-tags' }, ...sec.tags.map(t => h('span', { text: t }))) : null,
        h('span', { class: 'bf-chev' }, icon('expand_more')));
    const det = h('details', { class: `bf-sec k-${sec.kind}` }, summary, body);
    det.open = isOpen;
    summary.addEventListener('click', (e) => { e.preventDefault(); const next = !det.open; openState.set(key, next); smoothToggle(det, body, next); syncAllBtn(); });
    return det;
}

let allBtn = null;
function syncAllBtn() {
    if (!allBtn) return;
    const secs = [...document.querySelectorAll('.bf-sec')];
    const anyClosed = secs.some(d => !d.open);
    allBtn.querySelector('span:last-child').textContent = anyClosed ? 'Alle aufklappen' : 'Alle zuklappen';
    allBtn.querySelector('.material-symbols-outlined').textContent = anyClosed ? 'unfold_more' : 'unfold_less';
}

function letterEl(cur) {
    const P = B().splitSections ? B().splitSections(view.text || '') : { head: view.text || '', sections: [], closing: '' };
    const overview = P.sections.filter(x => x.kind === 'nacht' || x.kind === 'tag');
    const work = P.sections.filter(x => !(x.kind === 'nacht' || x.kind === 'tag'));
    const idx = (x) => P.sections.indexOf(x);
    const count = work.filter(x => x.kind !== 'apps').length;
    const tagCount = (t) => work.filter(x => x.tags.includes(t)).length;
    allBtn = h('button', { type: 'button', class: 'bf-all', onclick: () => {
        const secs = [...document.querySelectorAll('.bf-sec')]; const open = secs.some(d => !d.open);
        secs.forEach((d, i) => { smoothToggle(d, d.querySelector('.bf-sec-body'), open); }); P.sections.forEach((_, i) => openState.set(`${cur.id}:${i}`, open));
        setTimeout(syncAllBtn, 340);
    } }, icon('unfold_more'), h('span', { text: 'Alle aufklappen' }));
    const pills = [
        count ? h('span', { class: 'bf-pill' }, icon('task_alt'), h('span', { text: `${count} ${count === 1 ? 'Arbeit' : 'Arbeiten'} erledigt` })) : null,
        tagCount('Handschrift') ? h('span', { class: 'bf-pill' }, icon('stylus_note'), h('span', { text: `${tagCount('Handschrift')}× Handschrift` })) : null,
        tagCount('Quiz') ? h('span', { class: 'bf-pill' }, icon('quiz'), h('span', { text: `${tagCount('Quiz')}× Quiz` })) : null,
        tagCount('Karteikarten') ? h('span', { class: 'bf-pill' }, icon('style'), h('span', { text: 'Karteikarten' })) : null,
        work.some(x => x.kind === 'apps') ? h('span', { class: 'bf-pill' }, icon('apps'), h('span', { text: 'Stand deiner Apps' })) : null
    ].filter(Boolean);
    const el = h('div', { class: 'bf-letter' },
        rich(h('div', { class: 'answer bf-lhead' }), P.head, `bf${cur.id}h`),
        h('div', { class: 'bf-glance' }, h('div', { class: 'bf-pills' }, ...pills), P.sections.length ? allBtn : null),
        overview.length ? h('div', { class: 'bf-group' }, ...overview.map(x => sectionEl(x, idx(x), cur.id))) : null,
        work.length ? h('div', { class: 'bf-group-label', text: `Arbeiten der Nacht · ${work.length}` }) : null,
        work.length ? h('div', { class: 'bf-group bf-work' }, ...work.map(x => sectionEl(x, idx(x), cur.id))) : null,
        P.closing ? h('blockquote', { class: 'bf-closing' }, h('span', { class: 'bf-closing-mark', text: '„' }), rich(h('div', { class: 'answer' }), P.closing, `bf${cur.id}c`)) : null);
    requestAnimationFrame(syncAllBtn);
    return el;
}

function emptyEl() {
    const s = state.settings || { time: '07:00', enabled: false };
    return h('div', { class: 'bf-empty' },
        mark(),
        h('h2', { text: 'Noch kein Brief für heute' }),
        h('p', { text: s.enabled ? `Morgen früh um ${s.time} Uhr liegt hier dein Morgenbrief. Oder fordere jetzt einen an – das dauert etwa 2–5 Minuten.` : 'Der automatische Morgenbrief ist ausgeschaltet. Schalte ihn oben ein, um jeden Morgen einen Brief zu erhalten – oder fordere einmalig einen an.' }),
        h('p', { class: 'bf-hint', text: 'Tipp: Je mehr im Lern-Studio steht (Fächer, Aufträge, Arbeiten, Lernplan), desto mehr kann Coden in der Nacht für dich erledigen.' }));
}

function progressEl(b) {
    const started = new Date(b.at).getTime();
    const clock = h('span', { class: 'bf-clock', text: fmtTime((Date.now() - started) / 1000) });
    clearInterval(clockTimer); clockTimer = setInterval(() => { if (!clock.isConnected) return clearInterval(clockTimer); clock.textContent = fmtTime((Date.now() - started) / 1000); }, 1000);
    const steps = (b.steps && b.steps.length ? b.steps : [{ k: 'plan', label: 'Planer: Lage sichten', state: 'run' }]);
    return h('div', { class: 'bf-progress' },
        h('div', { class: 'bf-orb' }, mark()),
        h('h2', { text: 'Coden schreibt deinen Morgenbrief …' }),
        h('p', {}, 'Mehrere Agenten arbeiten gleichzeitig. Das dauert etwa 2–5 Minuten – du kannst die Seite ruhig verlassen. ', clock),
        h('ol', { class: 'bf-steps' }, ...steps.map((s, i) => h('li', { class: 'bf-step ' + s.state, style: { animationDelay: (i * 60) + 'ms' } }, icon(STATE_ICON[s.state] || 'schedule'), h('span', { text: s.label })))));
}

async function open(id) {
    view.openId = id; clearTimeout(pollTimer);
    const meta = (state.briefs || []).find(b => b.id === id);
    if (meta && meta.status !== 'running') {
        try {
            const full = await apiJson('/brief/' + id);
            view.text = full.text;
            if (full.offlineCached) state.offlineCached = true;
            if (!full.offlineCached && !meta.seen && meta.status === 'done') {
                apiJson(`/brief/${id}/seen`, { method: 'POST', body: '{}' }).catch(() => {});
                meta.seen = true;
                badge(Math.max(0, state.unseen - 1));
            }
        } catch (e) { view.text = 'Konnte nicht geladen werden: ' + e.message; }
    }
    render();
    if (meta && meta.status === 'running' && navigator.onLine !== false) poll(id);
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
        toast('Coden macht sich an die Arbeit – in etwa 2–5 Minuten ist dein Brief fertig.', { type: 'ok', ms: 6000 });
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
        host.replaceChildren(h('div', { class: 'bf-view bf-loading' }, h('div', { class: 'bf-orb' }, mark()), h('p', { text: 'Lade deine Morgenbriefe …' })));
        refresh();
    },
    unmount() { view.host = null; clearTimeout(pollTimer); clearInterval(clockTimer); }
};
