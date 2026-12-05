// js/think-panel.js – Lebendige, transparente Live-Aktivitätsanzeige für Coden.
// Während Coden arbeitet:
// - Animierte Aktivitäts-Balken + dynamisches Phasen-Icon + gut lesbare Live-Überschrift + Echtzeit-Timer + Modell-Tag
// - Sichtbare Live-Schrittliste (erledigte Schritte mit grünem Haken + Dauer, aktiver Schritt hervorgehoben)
// - Live-Vorschau der aktuellen Gedanken / Suchbegriffe / Werkzeug-Details
// - Nach Abschluss: klappt automatisch zu einer ruhigen, kompakten Einzeiler-Zusammenfassung ein.
import { canAskNotify, askNotify } from './runs.js';

const fmt = (s) => (s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`);
const QUIET = /^(Anfrage läuft|Modell antwortet langsam|Anderes Modell|Neuer Versuch|Anbieter überlastet)/;

function inferIcon(text = '', explicit = '') {
    if (explicit) return explicit;
    const t = String(text || '').toLowerCase();
    if (/computer|terminal|befehl|shell|ausführ/.test(t)) return 'terminal';
    if (/test|bestanden|fehlgeschlagen|prüft vorschau/.test(t)) return 'science';
    if (/plan|schritt|agent/.test(t)) return 'checklist';
    if (/datei|schreib|erstellt|bearbeit/.test(t)) return 'edit_document';
    if (/websuche|sucht im web|suche nach|quelle|internet/.test(t)) return 'language';
    if (/browser|webseite|seite öffnen/.test(t)) return 'public';
    if (/sandbox|rechn|prüf|korrigier|verifiz/.test(t)) return 'verified';
    if (/konnektor|github|mcp|werkzeug/.test(t)) return 'hub';
    if (/notizbuch|lernheft/.test(t)) return 'auto_stories';
    if (/research|bericht/.test(t)) return 'travel_explore';
    if (/dokument|pdf|seite/.test(t)) return 'description';
    if (/spotify|musik|song/.test(t)) return 'music_note';
    if (/bild|grafik|zeichn/.test(t)) return 'palette';
    if (/app|code|skript/.test(t)) return 'code';
    if (/skill|auto-router|modell|wählt/.test(t)) return 'auto_awesome';
    if (/kontext|projekt|gedächtnis/.test(t)) return 'manage_search';
    if (/schreib|formulier|antwort/.test(t)) return 'edit_note';
    return 'psychology';
}

function createOrbLoader() {
    const orb = document.createElement('span');
    orb.className = 'cw-orb';
    orb.setAttribute('aria-hidden', 'true');
    orb.innerHTML = '<span class="cw-orb-ring"></span><span class="cw-orb-arc"></span><svg class="cw-orb-star" viewBox="0 0 24 24" width="15" height="15"><path fill="currentColor" d="M12 2L14.4 9.6L22 12L14.4 14.4L12 22L9.6 14.4L2 12L9.6 9.6Z"/></svg>';
    return orb;
}

export function createThinkPanel({ label = 'Coden analysiert deine Anfrage …', startedAt = Date.now(), hint = true } = {}) {
    const el = document.createElement('details');
    el.className = 'think-panel live cw-stage';
    el.open = true;

    const sum = document.createElement('summary');
    sum.className = 'cw-stage-head';

    const statusBadge = document.createElement('span');
    statusBadge.className = 'cw-status-badge';
    const orb = createOrbLoader();
    const doneIc = document.createElement('span');
    doneIc.className = 'material-symbols-outlined cw-done-ic';
    doneIc.setAttribute('aria-hidden', 'true');
    doneIc.textContent = 'check_circle';
    statusBadge.append(orb, doneIc);

    const phaseIc = document.createElement('span');
    phaseIc.className = 'material-symbols-outlined cw-phase-ic';
    phaseIc.setAttribute('aria-hidden', 'true');
    phaseIc.textContent = inferIcon(label);

    const head = document.createElement('span');
    head.className = 'think-head';
    head.textContent = label;

    const meta = document.createElement('span');
    meta.className = 'cw-stage-meta';

    const model = document.createElement('span');
    model.className = 'think-model';
    model.hidden = true;

    const time = document.createElement('span');
    time.className = 'think-time';

    const chev = document.createElement('span');
    chev.className = 'material-symbols-outlined think-chev';
    chev.setAttribute('aria-hidden', 'true');
    chev.textContent = 'expand_more';

    meta.append(model, time, chev);
    sum.append(statusBadge, phaseIc, head, meta);

    // Leuchtende Aurora-Energie-Linie (nur sichtbar solange live)
    const shimmer = document.createElement('div');
    shimmer.className = 'cw-shimmer';
    shimmer.setAttribute('aria-hidden', 'true');

    // Live-Bereich: während Coden arbeitet sofort sichtbar (ohne Aufklappen)
    const liveFeed = document.createElement('div');
    liveFeed.className = 'cw-live-feed';

    const liveSteps = document.createElement('ol');
    liveSteps.className = 'cw-live-steps';

    const livePlan = document.createElement('div');
    livePlan.className = 'cw-plan-strip';
    livePlan.hidden = true;

    const openCompBtn = document.createElement('button');
    openCompBtn.type = 'button';
    openCompBtn.className = 'cw-open-comp';
    openCompBtn.hidden = true;
    openCompBtn.innerHTML = '<span class="material-symbols-outlined" aria-hidden="true">terminal</span><span>Codens Computer öffnen</span>';
    openCompBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        document.dispatchEvent(new CustomEvent('coden:openComputer', { detail: { subTab: openCompBtn.dataset.subTab || '' } }));
    });

    const liveThought = document.createElement('div');
    liveThought.className = 'think-live cw-live-thought';
    liveThought.hidden = true;

    const wave = document.createElement('div');
    wave.className = 'cw-wave-lines';
    wave.setAttribute('aria-hidden', 'true');
    wave.innerHTML = '<span style="--w:88%"></span><span style="--w:68%"></span><span style="--w:42%"></span>';

    liveFeed.append(liveSteps, livePlan, liveThought, openCompBtn, wave);

    // Vollständige Historie (sichtbar wenn Nutzer nach Abschluss aufklappt)
    const steps = document.createElement('ol');
    steps.className = 'think-steps';
    const body = document.createElement('div');
    body.className = 'think-body';
    const note = document.createElement('div');
    note.className = 'think-note';
    note.hidden = true;

    el.append(shimmer, sum, liveFeed, steps, body, note);

    const parsedStart = typeof startedAt === 'number' ? startedAt : Date.parse(startedAt);
    const t0 = Number.isFinite(parsedStart) ? parsedStart : Date.now();

    // Schritt-Verlauf als strukturierte Objekte: { label, icon, detail, startedAt, durationSec }
    const seen = [];
    const seenMeta = new Map();
    const notes = new Map();
    let cur = '';
    let curIcon = inferIcon(label);
    let curDetail = '';
    let curStartedAt = t0;
    let lastText = '';
    let ended = false;
    let finalSecs = null;
    let timer = null;

    const secs = () => (finalSecs !== null ? finalSecs : Math.max(0, Math.round((Date.now() - t0) / 1000)));

    function startTimer() {
        if (timer) return;
        const tick = () => {
            if (ended) return;
            const s = secs();
            time.textContent = s >= 1 ? fmt(s) : 'jetzt';
            if (hint && s >= 8 && note.hidden) showNote();
        };
        tick();
        timer = setInterval(tick, 1000);
    }
    startTimer();

    function showNote() {
        note.hidden = false;
        note.replaceChildren();
        const t = document.createElement('span');
        t.textContent = 'Coden arbeitet auf dem Server weiter – du kannst den Chat wechseln oder die Seite schließen.';
        note.append(Object.assign(document.createElement('span'), { className: 'material-symbols-outlined', textContent: 'cloud_sync' }), t);
        if (canAskNotify()) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'think-notify';
            b.innerHTML = '<span class="material-symbols-outlined">notifications</span>Benachrichtigen';
            b.addEventListener('click', async (e) => {
                e.preventDefault();
                e.stopPropagation();
                const ok = await askNotify();
                b.replaceWith(Object.assign(document.createElement('small'), { textContent: ok ? 'Benachrichtigung aktiv.' : 'Benachrichtigungen sind blockiert.' }));
            });
            note.append(b);
        }
    }

    function buildSummaryText() {
        const entries = [...notes.entries()].filter(([, v]) => v && v.trim());
        if (entries.length > 1) {
            return entries.map(([k, v]) => (k ? `${k}:\n${v}` : v)).join('\n\n').slice(-3000);
        }
        if (entries.length === 1) return entries[0][1].slice(-3000);
        return lastText.slice(-3000);
    }

    function pushDone(stepTitle, opts = {}) {
        if (!stepTitle || QUIET.test(stepTitle)) return;
        const dur = Math.max(0, Math.round((Date.now() - (opts.startedAt || curStartedAt)) / 1000));
        if (!seen.includes(stepTitle)) {
            seen.push(stepTitle);
        }
        seenMeta.set(stepTitle, {
            icon: opts.icon || seenMeta.get(stepTitle)?.icon || inferIcon(stepTitle),
            detail: opts.detail ?? seenMeta.get(stepTitle)?.detail ?? '',
            duration: opts.duration ?? (dur >= 1 ? fmt(dur) : '')
        });
    }

    function makeStepRow(text, { active = false, icon = '', detail = '', duration = '' } = {}) {
        const li = document.createElement('li');
        li.className = active ? 'cw-step now' : 'cw-step done';

        const marker = document.createElement('span');
        marker.className = 'cw-step-marker';
        marker.setAttribute('aria-hidden', 'true');
        if (active) {
            const dot = document.createElement('span');
            dot.className = 'cw-live-dot';
            marker.append(dot);
        } else {
            const ic = document.createElement('span');
            ic.className = 'material-symbols-outlined';
            ic.textContent = 'check';
            marker.append(ic);
        }

        const icSpan = document.createElement('span');
        icSpan.className = 'material-symbols-outlined cw-step-ic';
        icSpan.setAttribute('aria-hidden', 'true');
        icSpan.textContent = icon || inferIcon(text);

        const copy = document.createElement('span');
        copy.className = 'cw-step-copy';
        const titleEl = document.createElement('span');
        titleEl.className = 'cw-step-title';
        titleEl.textContent = text;
        copy.append(titleEl);
        if (detail) {
            const detEl = document.createElement('span');
            detEl.className = 'cw-step-detail';
            detEl.textContent = detail;
            copy.append(detEl);
        }

        li.append(marker, icSpan, copy);
        if (duration && !active) {
            const durEl = document.createElement('span');
            durEl.className = 'cw-step-dur';
            durEl.textContent = duration;
            li.append(durEl);
        }
        return li;
    }

    function drawSteps() {
        // 1) Vollständige Schrittliste für aufgeklappte Ansicht
        const fullRows = seen.map(s => {
            const m = seenMeta.get(s) || {};
            return makeStepRow(s, { active: false, icon: m.icon, detail: m.detail, duration: m.duration });
        });
        if (cur && !ended) {
            fullRows.push(makeStepRow(cur, { active: true, icon: curIcon, detail: curDetail }));
        }
        steps.replaceChildren(...fullRows);
        el.classList.toggle('has-steps', fullRows.length > 0);

        // 2) Live-Feed (nur während live): zeigt die letzten 3 erledigten + den aktiven Schritt direkt sichtbar
        if (!ended) {
            const visibleDone = seen.slice(-3).map(s => {
                const m = seenMeta.get(s) || {};
                return makeStepRow(s, { active: false, icon: m.icon, detail: m.detail, duration: m.duration });
            });
            const activeLabel = cur || head.textContent || label;
            visibleDone.push(makeStepRow(activeLabel, { active: true, icon: curIcon, detail: curDetail }));
            liveSteps.replaceChildren(...visibleDone);
        }
    }

    drawSteps();

    function applyThink(k) {
        if (!k) return;
        // Falls Coden nach einem kurzen Textblock ein Werkzeug nutzt, Live-Anzeige nahtlos wieder aktivieren
        if (ended && k.live) {
            ended = false;
            finalSecs = null;
            el.classList.add('live');
            el.open = true;
            liveFeed.hidden = false;
            startTimer();
        }
        if (ended) return;

        if (Array.isArray(k.steps)) {
            k.steps.forEach(s => pushDone(s, { duration: '' }));
        }
        if (k.h) {
            if (k.h !== cur && cur && !QUIET.test(cur)) {
                pushDone(cur, { icon: curIcon, detail: k.prevDetail ?? curDetail, startedAt: curStartedAt });
            }
            if (k.h !== cur) {
                cur = k.h;
                curStartedAt = Date.now();
            }
            curIcon = inferIcon(k.h, k.icon);
            curDetail = typeof k.detail === 'string' ? k.detail.trim() : '';
            head.textContent = k.h;
            phaseIc.textContent = curIcon;
        } else if (typeof k.detail === 'string') {
            curDetail = k.detail.trim();
        }

        const val = typeof k.v === 'string' ? k.v.trim() : '';
        if (val) {
            lastText = val;
            if (!QUIET.test(cur)) notes.set(cur || 'Überlege', val);
        }
        body.textContent = val;
        el.classList.toggle('has-body', !!val);

        const snip = val.replace(/\s+/g, ' ').trim();
        if (snip) {
            liveThought.hidden = false;
            liveThought.textContent = snip.length > 220 ? '… ' + snip.slice(-220) : snip;
        } else {
            liveThought.hidden = true;
        }
        drawSteps();
    }

    return {
        el,
        think: applyThink,
        step(info) {
            if (!info) return;
            applyThink({
                h: info.title || info.h || '',
                detail: info.detail || '',
                icon: info.icon || '',
                v: info.v || '',
                live: info.live !== false
            });
        },
        plan(items) {
            const list = Array.isArray(items) ? items.slice(0, 6) : [];
            if (!list.length) { livePlan.hidden = true; return; }
            livePlan.hidden = false;
            livePlan.replaceChildren(...list.map(item => {
                const row = document.createElement('div');
                const st = item.status || 'pending';
                row.className = `cw-plan-row ${st}`;
                const mark = document.createElement('span');
                mark.className = 'material-symbols-outlined';
                mark.setAttribute('aria-hidden', 'true');
                mark.textContent = st === 'done' ? 'check_circle' : (st === 'active' ? 'radio_button_checked' : 'radio_button_unchecked');
                const txt = document.createElement('span');
                txt.textContent = item.text || '';
                row.append(mark, txt);
                return row;
            }));
        },
        showComputer(subTab = '') {
            openCompBtn.hidden = false;
            openCompBtn.dataset.subTab = subTab;
        },
        model(name) {
            if (!name) return;
            model.textContent = name;
            model.hidden = false;
        },
        // Antwort fertig: ruhige, kompakte Einzeiler-Zusammenfassung (aufklappbar mit Schritten & Gedanken)
        done() {
            if (ended) {
                const txt = buildSummaryText();
                return { secs: finalSecs ?? 0, steps: seen.slice(), ...(txt ? { text: txt } : {}) };
            }
            finalSecs = Math.max(0, Math.round((Date.now() - t0) / 1000));
            ended = true;
            if (timer) { clearInterval(timer); timer = null; }
            if (cur && !QUIET.test(cur)) {
                pushDone(cur, { icon: curIcon, detail: curDetail, startedAt: curStartedAt });
            }
            const s = finalSecs;
            const txt = buildSummaryText();
            el.classList.remove('live');
            el.open = false;
            note.hidden = true;
            liveFeed.hidden = true;
            body.textContent = txt;
            el.classList.toggle('has-body', !!txt);

            const stepCount = seen.length;
            const timeStr = s >= 1 ? fmt(s) : '';
            if (stepCount >= 2) {
                head.textContent = `Erledigt · ${stepCount} Arbeitsschritte${timeStr ? ' · ' + timeStr : ''}`;
            } else if (s >= 2) {
                head.textContent = `Bearbeitet in ${fmt(s)}`;
            } else if (s >= 1) {
                head.textContent = 'Bearbeitet in 1 s';
            } else if (stepCount === 1) {
                head.textContent = seen[0];
            } else {
                head.textContent = 'Direkt bearbeitet';
            }
            time.textContent = '';
            drawSteps();
            return { secs: s, steps: seen.slice(), ...(txt ? { text: txt } : {}) };
        },
        remove() {
            if (timer) { clearInterval(timer); timer = null; }
            el.remove();
        }
    };
}

// Gespeicherte Denk-Info einer fertigen Antwort (beim Neuladen des Chats)
export function thinkSummary(info) {
    if (!info || !(info.secs >= 1 || info.steps?.length || info.text)) return null;
    const p = createThinkPanel({ hint: false, startedAt: Date.now() - (info.secs || 0) * 1000 });
    p.think({ steps: info.steps || [], v: info.text || '' });
    p.done();
    return p.el;
}
