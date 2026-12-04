// js/apps/command-center.js – Projekt-Leitstand („Startseite“ im App-Studio):
// Agenten-Dock, „Mich einstellen“-Konfigurator, Letzte Schicht, Vorgeschlagene Aufgaben, Aktivität/Erledigt & Freigaben.
import { h, icon, timeAgo } from './dom.js';
import { Router } from '../router.js';
import { toast } from '../toast.js';
import { modal } from './dialogs.js';
import { apiJson } from '../backend.js';

const APPROVAL_KEY = 'coden_cc_approvals_v1_';

function cleanSnippet(s) {
    return String(s || '')
        .replace(/<[^>]+>[\s\S]*?<\/[^>]+>/g, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

export function deriveSuggestions(app, files = {}, messages = []) {
    const fileNames = Object.keys(files || {});
    const htmlCount = fileNames.filter(n => /\.html?$/i.test(n)).length;
    const isMobile = app && !['web', 'game'].includes(app.kind);
    const kind = app?.kind || 'web';
    const pool = [];

    if (kind === 'game') {
        pool.push(
            { icon: 'sports_esports', title: 'Verbessere Spielgefühl, Feedback & Sound-Effekte', prompt: 'Verbessere das Spielgefühl mit klarem Treffer-Feedback, flüssigen Animationen, Sound-Effekten per WebAudio und einer klaren Game-Over-/Neustart-Ansicht.' },
            { icon: 'leaderboard', title: 'Ergänze Highscore-Speicher & Schwierigkeitsstufen', prompt: 'Füge einen persistenten Highscore-Speicher in localStorage und wählbare Schwierigkeitsgrade hinzu.' },
            { icon: 'touch_app', title: 'Optimiere Touch-Steuerung für Handy & Tablet', prompt: 'Optimiere die Touch- und Tastatursteuerung so, dass das Spiel auf Handy, Tablet und Desktop perfekt reagiert.' }
        );
    } else {
        if (!app?.published) {
            pool.push({
                icon: 'rocket_launch',
                title: 'Mach die Startseite bereit für Besucher',
                prompt: 'Überprüfe die Startseite auf klare Überschrift, überzeugenden Call-to-Action, sauberes responsives Layout und verständliche leere Zustände.'
            });
        }
        if (htmlCount < 2) {
            pool.push({
                icon: 'web',
                title: 'Erstelle eine Anmelde- & Einstellungsseite',
                prompt: 'Ergänze eine eigene saubere Unterseite für Einstellungen und Profil (als verlinkte HTML-Seite), damit sie im Multi-Seiten-Canvas erscheint.'
            });
        }
        pool.push(
            {
                icon: 'auto_fix_high',
                title: isMobile ? 'Verbessere den Einstieg & die Navigation am Handy' : 'Verbessere den Weg zur ersten Aktion',
                prompt: 'Verbessere das Onboarding für neue Nutzer so, dass man in unter 10 Sekunden ohne Hürden mit der Hauptfunktion starten kann.'
            },
            {
                icon: 'palette',
                title: 'Feinschliff bei Typografie, Abständen & Kontrast',
                prompt: 'Prüfe Typografie, Abstände, Fokus-Zustände und Hell/Dunkel-Kontraste und verfeinere die visuelle Hierarchie der gesamten App.'
            },
            {
                icon: 'share',
                title: 'Teile-Link & Einladungsflow hinzufügen',
                prompt: 'Baue eine elegante Teilen-/Einladen-Funktion mit Link-Kopie-Button und klarer Rückmeldung ein.'
            },
            {
                icon: 'verified',
                title: 'Prüfe alle Interaktionen & Fehlerzustände',
                prompt: 'Prüfe sämtliche Buttons, Formulare, Speicher-Logik und Lade-/Fehlerzustände in allen Dateien und behebe jede Schwachstelle.'
            }
        );
    }
    if (messages?.length) {
        const lastAi = [...messages].reverse().find(m => m.role === 'assistant');
        const txt = cleanSnippet(lastAi?.body || '').toLowerCase();
        if (txt.includes('formular') || txt.includes('speicher')) {
            pool.unshift({
                icon: 'fact_check',
                title: 'Validierung & Bestätigungsmeldungen verfeinern',
                prompt: 'Ergänze klare Feld-Validierungen, hilfreiche Fehlermeldungen und dezente Bestätigungen nach dem Speichern.'
            });
        }
    }
    return pool;
}

export function createCommandCenter({
    appId,
    getApp,
    getFiles,
    getMessages,
    getLogs,
    getTier,
    getMode,
    onSetTierMode,
    onGoBuild,
    onRunPrompt,
    onOpenCode,
    onOpenStyle,
    onOpenKind,
    onOpenPublish,
    onOpenGithub
}) {
    const loadLocalApprovals = () => {
        try { return JSON.parse(localStorage.getItem(APPROVAL_KEY + appId) || '[]'); }
        catch (_) { return []; }
    };
    const saveLocalApprovals = (list) => {
        try { localStorage.setItem(APPROVAL_KEY + appId, JSON.stringify(list.slice(0, 20))); } catch (_) {}
    };

    const st = {
        tab: 'activity', // 'activity' | 'done'
        suggOffset: 0,
        localApprovals: loadLocalApprovals(),
        clockTimer: 0
    };

    const root = h('div', { class: 'cc-stage hidden' });
    const rightCol = h('aside', { class: 'cc-side' });
    const leftStage = h('section', { class: 'cc-desk' });
    root.append(leftStage, rightCol);

    function openEmailApprovalDraft() {
        const app = getApp();
        if (!app) return;
        const link = app.published ? app.url : app.testUrl;
        const subject = `Schau dir „${app.name}“ an – direkt testen`;
        const body = `Hallo,\n\nich habe mit Coden Studio „${app.name}“ erstellt.\nHier kannst du es direkt ausprobieren:\n${link || '(App-Link)'}\n\nIch freue mich über dein Feedback!\nViele Grüße`;

        const modalEl = document.getElementById('email-modal');
        const subIn = document.getElementById('email-subject');
        const bodyIn = document.getElementById('email-draft-output');
        const recIn = document.getElementById('email-recipient');
        if (modalEl && subIn && bodyIn) {
            if (recIn) recIn.value = recIn.value || '';
            subIn.value = subject;
            bodyIn.value = body;
            modalEl.classList.remove('hidden');
        } else {
            toast('E-Mail-Entwurf im Leitstand gespeichert.', { type: 'ok' });
        }

        const existing = st.localApprovals.find(a => a.kind === 'email' && a.status === 'pending');
        if (!existing) {
            st.localApprovals.unshift({
                id: 'mail-' + Date.now(),
                kind: 'email',
                title: `E-Mail-Entwurf für „${app.name}“ vorbereitet`,
                detail: 'Der Entwurf wartet auf deine Freigabe zum Versenden.',
                subject,
                body,
                at: new Date().toISOString(),
                status: 'pending'
            });
            saveLocalApprovals(st.localApprovals);
            render();
        }
    }

    function openConfigureShiftModal() {
        const app = getApp();
        if (!app) return;
        let tier = getTier?.() || 'pro';
        let mode = getMode?.() || 'auto';
        const goalIn = h('textarea', {
            class: 'cd-input',
            rows: 3,
            placeholder: 'Was soll Coden in dieser Schicht selbstständig erledigen? z. B. „Prüfe alle Seiten auf Fehler, verbessere das mobile Layout und mache die App veröffentlichungsreif.“',
            value: `Prüfe „${app.name}“ komplett auf Layout, Benutzerführung und Fehler und verbessere die wichtigsten Punkte.`
        });
        const tierSel = h('select', { class: 'cd-input' },
            [['pro', 'Coden Pro (Empfohlen)'], ['normal', 'Coden Thinking'], ['flash', 'Coden Flash']].map(([v, l]) =>
                h('option', { value: v, text: l, selected: v === tier })
            )
        );
        const modeSel = h('select', { class: 'cd-input' },
            [['auto', 'Auto (Main Agent + bei Bedarf Sub-Agenten)'], ['team', 'Team (Spezialisten parallel)'], ['single', 'Solo (Direkt & schnell)']].map(([v, l]) =>
                h('option', { value: v, text: l, selected: v === mode })
            )
        );

        const body = h('div', { class: 'cc-shift-modal' },
            h('p', { class: 'cd-text', text: 'Lege fest, mit welchem Modell Coden für dieses Projekt arbeitet und welchen Auftrag er direkt als Schicht starten soll.' }),
            h('label', { class: 'cd-label', text: 'Schicht-Auftrag für Coden' }),
            goalIn,
            h('div', { class: 'cc-shift-grid' },
                h('div', {}, h('label', { class: 'cd-label', text: 'Modell-Stufe' }), tierSel),
                h('div', {}, h('label', { class: 'cd-label', text: 'Arbeitsweise' }), modeSel)
            ),
            h('div', { class: 'cd-row end', style: { marginTop: '14px' } },
                h('button', {
                    type: 'button',
                    class: 'cd-btn',
                    onclick: () => {
                        m.close();
                        window.dispatchEvent(new CustomEvent('coden:settings', { detail: { tab: 'tasks' } }));
                    }
                }, icon('schedule'), ' Regelmäßig planen'),
                h('button', {
                    type: 'button',
                    class: 'cd-primary',
                    onclick: () => {
                        const prompt = goalIn.value.trim();
                        if (!prompt) { goalIn.focus(); return; }
                        tier = tierSel.value;
                        mode = modeSel.value;
                        onSetTierMode?.(tier, mode);
                        m.close();
                        onGoBuild?.();
                        onRunPrompt?.(prompt);
                    }
                }, icon('bolt'), ' Schicht jetzt starten')
            )
        );
        const m = modal(`Coden einstellen · ${app.name}`, body, { wide: true });
    }

    function openSummaryModal() {
        const app = getApp();
        const files = getFiles() || {};
        const msgs = getMessages() || [];
        const fileList = Object.keys(files);
        const aiMsgs = msgs.filter(m => m.role === 'assistant');
        const lastAi = aiMsgs[aiMsgs.length - 1];
        const summaryText = lastAi ? cleanSnippet(lastAi.body).slice(0, 420) : 'Noch keine gebaute Schicht – starte in „Erstellen“ oder über „Mich einstellen“ den ersten Auftrag.';

        const box = h('div', { class: 'cc-sum-modal' },
            h('div', { class: 'cc-sum-kpis' },
                h('div', { class: 'cc-kpi' }, h('b', { text: String(fileList.length) }), h('span', { text: 'Dateien' })),
                h('div', { class: 'cc-kpi' }, h('b', { text: String(fileList.filter(f => /\.html?$/i.test(f)).length) }), h('span', { text: 'Seiten' })),
                h('div', { class: 'cc-kpi' }, h('b', { text: String(aiMsgs.length) }), h('span', { text: 'Schichten' })),
                h('div', { class: 'cc-kpi' }, h('b', { text: app?.published ? 'Live' : 'Entwurf' }), h('span', { text: 'Status' }))
            ),
            h('h4', { text: 'Letzter Stand' }),
            h('p', { class: 'cd-text', text: summaryText || 'App wurde aktualisiert.' }),
            fileList.length ? h('div', { class: 'cc-sum-files' }, fileList.slice(0, 8).map(f => h('code', { text: f }))) : null,
            h('div', { class: 'cd-row end', style: { marginTop: '14px' } },
                h('button', { type: 'button', class: 'cd-btn', onclick: () => { m.close(); onOpenCode?.(); } }, icon('code'), ' Dateien ansehen'),
                h('button', { type: 'button', class: 'cd-primary', onclick: () => { m.close(); onGoBuild?.(); } }, icon('edit'), ' Weiterbauen')
            )
        );
        const m = modal(`Zusammenfassung · ${app?.name || 'Projekt'}`, box, { wide: true });
    }

    function openHowItWorks() {
        const m = modal('So funktioniert Coden Studio', h('div', { class: 'cc-how' },
            h('div', { class: 'cc-how-step' }, icon('auto_awesome'), h('div', {}, h('b', { text: '1. Bauen & Live-Canvas' }), h('p', { text: 'Unter „Erstellen“ baust du im Chat mit Coden. Im Multi-Seiten-Canvas siehst du alle Seiten auf einen Blick, ordnest sie frei an und öffnest jede Seite direkt zum Bearbeiten.' }))),
            h('div', { class: 'cc-how-step' }, icon('hub'), h('div', {}, h('b', { text: '2. Werkzeug-Dock & Schichten' }), h('p', { text: 'Auf der „Startseite“ hast du Zugriff auf Recherche, Browser, E-Mail-Entwürfe, Design, Zeitpläne und dein Wissens-Archiv.' }))),
            h('div', { class: 'cc-how-step' }, icon('verified_user'), h('div', {}, h('b', { text: '3. Freigaben behalten immer die Kontrolle' }), h('p', { text: 'Veröffentlichungen, E-Mail-Entwürfe oder geprüfte Änderungen warten unter „Aktivität“ auf deine Freigabe, bevor sie rausgehen.' })))
        ), { wide: true });
    }

    function computeApprovals(app, files, logs) {
        const items = [...st.localApprovals.filter(x => x.status === 'pending')];
        const errs = (logs || []).filter(l => l.level === 'error');
        if (errs.length) {
            items.push({
                id: 'sys-err',
                kind: 'error',
                title: `${errs.length} Laufzeitfehler in der Vorschau erkannt`,
                detail: String(errs[0].text || '').slice(0, 120),
                actionLabel: 'Coden beheben lassen',
                onApprove: () => {
                    const list = errs.slice(0, 6).map(e => '- ' + e.text).join('\n');
                    onGoBuild?.();
                    onRunPrompt?.(`Bitte behebe diese Fehler aus der Vorschau:\n${list}`);
                }
            });
        }
        if (app && !app.published && Object.keys(files || {}).length > 0 && (getMessages()?.length || 0) > 0) {
            items.push({
                id: 'sys-pub',
                kind: 'publish',
                title: `„${app.name}“ zur Veröffentlichung freigeben`,
                detail: 'Deine App läuft aktuell im privaten Test-Modus und wartet auf die öffentliche Freigabe.',
                actionLabel: 'Veröffentlichen',
                onApprove: () => onOpenPublish?.()
            });
        }
        return items;
    }

    function openQuickComposer() {
        const inp = h('textarea', { class: 'cd-input', rows: 3, placeholder: 'Schreibe Coden eine kurze Anweisung für dieses Projekt …' });
        const send = h('button', {
            type: 'button',
            class: 'cd-primary',
            onclick: () => {
                const t = inp.value.trim();
                if (!t) { inp.focus(); return; }
                m.close();
                onGoBuild?.();
                onRunPrompt?.(t);
            }
        }, icon('send'), ' Auftrag an Coden senden');
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send.click(); } });
        const m = modal(`Nachricht an Coden · ${getApp()?.name || ''}`, h('div', {}, inp, h('div', { class: 'cd-row end', style: { marginTop: '12px' } }, send)));
        setTimeout(() => inp.focus(), 50);
    }

    function render() {
        const app = getApp();
        const files = getFiles() || {};
        const messages = getMessages() || [];
        const logs = getLogs ? getLogs() : [];
        if (!app) return;

        const approvals = computeApprovals(app, files, logs);
        const nowStr = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date());

        // ---------- Links: Workstation-Bühne + Dock ----------
        const dockItems = [
            { id: 'research', ic: 'search', label: 'Recherche', tone: 'blue', fn: () => Router.go('research') },
            { id: 'browser', ic: 'language', label: 'Browser', tone: 'slate', fn: () => Router.go('browser') },
            { id: 'outreach', ic: 'mail', label: 'Kontakt', tone: 'sky', fn: openEmailApprovalDraft },
            { id: 'social', ic: 'favorite', label: 'Social', tone: 'rose', fn: () => Router.go('design') },
            { id: 'build', ic: 'web_asset', label: 'Erstellen', tone: 'teal', fn: () => onGoBuild?.() },
            { id: 'docs', ic: 'description', label: 'Dateien', tone: 'amber', fn: () => onOpenCode?.() },
            { id: 'image', ic: 'image', label: 'Bild', tone: 'indigo', fn: () => { onGoBuild?.(); onRunPrompt?.('Erstelle passende Illustrationen oder Visuals für diese App.'); } },
            { id: 'schedule', ic: 'checklist', label: 'Zeitplan', tone: 'zinc', fn: () => window.dispatchEvent(new CustomEvent('coden:settings', { detail: { tab: 'tasks' } })) },
            { id: 'library', ic: 'folder', label: 'Bibliothek', tone: 'blue', fn: () => Router.go('projekte') },
            { id: 'shifts', ic: 'history', label: 'Schichten', tone: 'stone', fn: () => { st.tab = 'done'; render(); rightCol.scrollIntoView({ behavior: 'smooth' }); } },
            { id: 'settings', ic: 'settings', label: 'Einstellungen', tone: 'zinc', fn: () => openConfigureShiftModal() },
            { id: 'approvals', ic: 'mark_email_unread', label: 'Freigaben', tone: 'violet', badge: approvals.length, fn: () => { st.tab = 'activity'; render(); rightCol.querySelector('.cc-feed')?.scrollIntoView({ behavior: 'smooth' }); } }
        ];

        const topOverlay = h('div', { class: 'cc-desk-top' },
            h('button', { type: 'button', class: 'cc-how-pill', onclick: openHowItWorks }, icon('auto_awesome'), h('span', { text: 'So funktioniert’s' })),
            h('span', { class: 'cc-clock', text: nowStr })
        );

        const mascotCard = h('div', { class: 'cc-agent-card' },
            h('div', { class: 'cc-agent-emblem', 'aria-hidden': 'true' },
                h('div', { class: 'cc-agent-ring' }),
                h('img', { src: './images/coden_logo.jpg', alt: '' })
            ),
            h('h2', { class: 'cc-agent-title', text: app.name || 'Dein Projekt' }),
            h('p', { class: 'cc-agent-sub', text: app.published ? 'Live · Bereit für nächste Verbesserungen' : 'Arbeitsbereich · Coden steht bereit' }),
            h('button', { type: 'button', class: 'cc-hire-btn', onclick: openConfigureShiftModal },
                icon('bolt'), h('span', { text: 'Mich einstellen' }))
        );

        const dockBar = h('div', { class: 'cc-dock-wrap' },
            h('div', { class: 'cc-dock', role: 'toolbar', 'aria-label': 'Projekt-Werkzeuge' },
                dockItems.map(d => h('button', { type: 'button', class: 'cc-dock-item', onclick: d.fn, title: d.label },
                    h('span', { class: 'cc-dock-ic tone-' + d.tone },
                        icon(d.ic),
                        d.badge ? h('em', { class: 'cc-dock-badge', text: d.badge > 9 ? '9+' : String(d.badge) }) : null),
                    h('span', { class: 'cc-dock-lbl', text: d.label })
                ))
            )
        );

        leftStage.replaceChildren(topOverlay, h('div', { class: 'cc-desk-center' }, mascotCard), dockBar);

        // ---------- Rechts: Letzte Schicht, Vorgeschlagene Aufgaben, Aktivität/Erledigt ----------
        const allSuggestions = deriveSuggestions(app, files, messages);
        const visibleSuggestions = [
            allSuggestions[st.suggOffset % allSuggestions.length],
            allSuggestions[(st.suggOffset + 1) % allSuggestions.length]
        ].filter((v, i, a) => v && a.findIndex(x => x.title === v.title) === i);

        const lastAiMsg = [...messages].reverse().find(m => m.role === 'assistant');
        const shiftWhen = lastAiMsg?.createdAt ? timeAgo(lastAiMsg.createdAt) : (app.updatedAt ? timeAgo(app.updatedAt) : 'Heute');

        const shiftHead = h('div', { class: 'cc-side-head' },
            h('small', { text: 'Letzte Schicht' }),
            h('h2', { text: shiftWhen === 'gerade eben' || /min|std/i.test(shiftWhen) ? 'Heute' : shiftWhen }),
            h('button', { type: 'button', class: 'cc-summary-btn', onclick: openSummaryModal }, h('span', { text: 'Zusammenfassung' }))
        );

        const suggSection = h('div', { class: 'cc-sugg-sec' },
            h('div', { class: 'cc-sec-label', text: 'Vorgeschlagene Aufgaben' }),
            h('div', { class: 'cc-sugg-list' }, visibleSuggestions.map((s, idx) => h('div', { class: 'cc-sugg-row' },
                icon(s.icon),
                h('span', { class: 'cc-sugg-t', text: s.title }),
                h('button', {
                    type: 'button',
                    class: 'cc-sugg-act',
                    title: 'Andere Idee vorschlagen',
                    'aria-label': 'Andere Idee vorschlagen',
                    onclick: () => { st.suggOffset = (st.suggOffset + 1 + idx) % Math.max(1, allSuggestions.length); render(); }
                }, icon('shuffle')),
                h('button', {
                    type: 'button',
                    class: 'cc-sugg-act add',
                    title: 'Direkt bauen lassen',
                    'aria-label': 'Direkt bauen lassen',
                    onclick: () => { onGoBuild?.(); onRunPrompt?.(s.prompt); }
                }, icon('add'))
            )))
        );

        const tabs = h('div', { class: 'cc-feed-tabs', role: 'tablist' },
            h('button', {
                type: 'button',
                role: 'tab',
                class: 'cc-feed-tab' + (st.tab === 'activity' ? ' on' : ''),
                'aria-selected': String(st.tab === 'activity'),
                onclick: () => { st.tab = 'activity'; render(); }
            }, h('span', { text: 'Aktivität' }), approvals.length ? h('em', { class: 'cc-tab-cnt', text: String(approvals.length) }) : null),
            h('button', {
                type: 'button',
                role: 'tab',
                class: 'cc-feed-tab' + (st.tab === 'done' ? ' on' : ''),
                'aria-selected': String(st.tab === 'done'),
                onclick: () => { st.tab = 'done'; render(); }
            }, h('span', { text: 'Erledigt' }))
        );

        const feed = h('div', { class: 'cc-feed' });
        if (st.tab === 'activity') {
            const rows = [];
            approvals.forEach(a => {
                rows.push(h('div', { class: 'cc-feed-card is-pending' },
                    h('div', { class: 'cc-fc-head' },
                        icon(a.kind === 'email' ? 'mail' : a.kind === 'error' ? 'warning' : 'rocket_launch'),
                        h('b', { text: a.title })
                    ),
                    h('p', { class: 'cc-fc-desc', text: a.detail }),
                    h('div', { class: 'cc-fc-acts' },
                        a.kind === 'email' ? h('button', {
                            type: 'button',
                            class: 'bl-btn sm primary',
                            onclick: () => {
                                const modalEl = document.getElementById('email-modal');
                                const subIn = document.getElementById('email-subject');
                                const bodyIn = document.getElementById('email-draft-output');
                                if (modalEl && subIn && bodyIn) {
                                    subIn.value = a.subject || '';
                                    bodyIn.value = a.body || '';
                                    modalEl.classList.remove('hidden');
                                }
                            }
                        }, icon('open_in_new'), ' Entwurf öffnen') : null,
                        h('button', {
                            type: 'button',
                            class: 'bl-btn sm' + (a.kind !== 'email' ? ' primary' : ''),
                            onclick: () => {
                                if (a.onApprove) return a.onApprove();
                                a.status = 'done';
                                saveLocalApprovals(st.localApprovals);
                                toast('Als erledigt markiert', { type: 'ok' });
                                render();
                            }
                        }, icon('check'), ' ' + (a.actionLabel || 'Freigeben')),
                        a.kind === 'email' ? h('button', {
                            type: 'button',
                            class: 'bl-btn sm',
                            onclick: () => {
                                st.localApprovals = st.localApprovals.filter(x => x.id !== a.id);
                                saveLocalApprovals(st.localApprovals);
                                render();
                            }
                        }, 'Verwerfen') : null
                    )
                ));
            });

            const recentAi = [...messages].filter(m => m.role === 'assistant').slice(-3).reverse();
            recentAi.forEach(m => {
                const changed = m.meta?.changed?.length || 0;
                const summary = cleanSnippet(m.body).slice(0, 150) || `${changed} Dateien aktualisiert.`;
                rows.push(h('div', { class: 'cc-feed-card' },
                    h('div', { class: 'cc-fc-head' }, icon('chat_bubble_outline'), h('b', { text: changed ? `${changed} Datei${changed > 1 ? 'en' : ''} bearbeitet` : 'Coden-Antwort' }), m.createdAt ? h('small', { text: timeAgo(m.createdAt) }) : null),
                    h('p', { class: 'cc-fc-desc', text: summary })
                ));
            });

            if (!rows.length) {
                rows.push(h('div', { class: 'cc-feed-empty' },
                    icon('inbox'),
                    h('p', { text: 'Aktuell steht nichts zur Freigabe an. Starte eine Schicht oder erstelle eine Nachricht.' })
                ));
            }
            feed.replaceChildren(...rows);
        } else {
            const doneItems = [];
            st.localApprovals.filter(x => x.status === 'done').forEach(x => {
                doneItems.push(h('div', { class: 'cc-feed-card done' },
                    h('div', { class: 'cc-fc-head' }, icon('check_circle'), h('b', { text: x.title }), x.at ? h('small', { text: timeAgo(x.at) }) : null),
                    h('p', { class: 'cc-fc-desc', text: x.detail })
                ));
            });
            if (app.published) {
                doneItems.push(h('div', { class: 'cc-feed-card done' },
                    h('div', { class: 'cc-fc-head' }, icon('public'), h('b', { text: 'App veröffentlicht' })),
                    h('p', { class: 'cc-fc-desc', text: app.url })
                ));
            }
            const fileBuilds = [...messages].filter(m => m.role === 'assistant' && m.meta?.changed?.length).reverse().slice(0, 6);
            fileBuilds.forEach(m => {
                doneItems.push(h('div', { class: 'cc-feed-card done' },
                    h('div', { class: 'cc-fc-head' }, icon('task_alt'), h('b', { text: m.meta.changed.map(c => c.path).slice(0, 3).join(', ') }), m.createdAt ? h('small', { text: timeAgo(m.createdAt) }) : null),
                    h('p', { class: 'cc-fc-desc', text: cleanSnippet(m.body).slice(0, 130) || 'Änderungen übernommen.' })
                ));
            });
            if (!doneItems.length) {
                doneItems.push(h('div', { class: 'cc-feed-empty' },
                    icon('task_alt'),
                    h('p', { text: 'Abgeschlossene Schichten, veröffentlichte Versionen und freigegebene Entwürfe erscheinen hier.' })
                ));
            }
            feed.replaceChildren(...doneItems);
        }

        const writeFab = h('button', { type: 'button', class: 'cc-write-fab', onclick: openQuickComposer },
            h('img', { src: './images/coden_logo.jpg', alt: '' }),
            h('span', { text: 'Mir schreiben' })
        );

        rightCol.replaceChildren(shiftHead, suggSection, tabs, feed, writeFab);
    }

    return {
        el: root,
        show(on) {
            root.classList.toggle('hidden', !on);
            if (on) render();
        },
        render,
        destroy() {
            clearInterval(st.clockTimer);
        }
    };
}
