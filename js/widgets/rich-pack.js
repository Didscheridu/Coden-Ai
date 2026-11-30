// js/widgets/rich-pack.js – 60 interaktive Chat-Widgets: Diagramme (12), Planung (12), Schule/Wissenschaft (12), Tools (14), Sport/Alltag (10).
import { parseLines, parseKV, parseTable, fmtDe } from './registry.js';
import { h, ic, sv, widgetShell, copyText, registerWidgets } from './helpers.js';
import { compileExpr } from '../rich-elements.js';

const CHART_COLORS = ['#8b7cf6', '#3b82f6', '#22c55e', '#f59e0b', '#ec4899', '#06b6d4'];
const numVal = (s) => parseFloat(String(s || '0').replace(',', '.').replace(/[^0-9.-]/g, '')) || 0;

// ===================== 6. DIAGRAMME & DATEN (12) =====================

function buildSeriesChart(w, filled = false) {
    const rows = parseTable(w.body).map(r => ({ l: r[0], v: numVal(r[1]) })).filter(r => r.l);
    if (!rows.length) return null;
    const { box, body } = widgetShell('cw-chart', { icon: filled ? 'area_chart' : 'show_chart', title: w.attrs.title || (filled ? 'Flächendiagramm' : 'Liniendiagramm'), meta: w.attrs.unit || '' });
    const W = 520, H = 200, pad = 28;
    const lo = Math.min(0, ...rows.map(r => r.v)), hi = Math.max(...rows.map(r => r.v), lo + 1);
    const X = (i) => pad + (rows.length === 1 ? (W - 2 * pad) / 2 : i / (rows.length - 1) * (W - 2 * pad));
    const Y = (v) => H - pad - (v - lo) / (hi - lo) * (H - 2 * pad);
    const svg = sv('svg', { viewBox: `0 0 ${W} ${H}`, class: 'cw-svg-chart' });
    for (let k = 0; k <= 3; k++) {
        const y = pad + k * (H - 2 * pad) / 3;
        svg.append(sv('line', { x1: pad, x2: W - pad, y1: y, y2: y, stroke: 'currentColor', 'stroke-opacity': '0.1' }));
    }
    const pts = rows.map((r, i) => [X(i), Y(r.v)]);
    const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
    if (filled) {
        svg.append(sv('path', { d: `${d} L${pts[pts.length - 1][0].toFixed(1)} ${H - pad} L${pts[0][0].toFixed(1)} ${H - pad} Z`, fill: '#8b7cf6', 'fill-opacity': '0.18' }));
    }
    svg.append(sv('path', { d, fill: 'none', stroke: '#8b7cf6', 'stroke-width': '2.5', 'stroke-linejoin': 'round' }));
    const tip = h('div', { class: 'cw-pro-meta', text: 'Fahre über einen Punkt für Details' });
    pts.forEach(([x, y], i) => {
        const c = sv('circle', { cx: x, cy: y, r: '4.5', fill: '#8b7cf6', class: 'cw-pt-hover' });
        c.addEventListener('pointerenter', () => { tip.textContent = `${rows[i].l}: ${fmtDe(rows[i].v, 2)}${w.attrs.unit || ''}`; });
        svg.append(c);
        const t = sv('text', { x, y: H - 6, 'text-anchor': 'middle', fill: 'currentColor', 'fill-opacity': '0.6', 'font-size': '11' });
        t.textContent = rows[i].l.slice(0, 8);
        svg.append(t);
    });
    body.append(svg, tip);
    return box;
}

function buildScatterChart(w) {
    const pts = parseTable(w.body).map(r => ({ l: r[0], x: numVal(r[1]), y: numVal(r[2]) })).filter(p => p.l);
    if (!pts.length) return null;
    const { box, body } = widgetShell('cw-chart', { icon: 'scatter_plot', title: w.attrs.title || 'Streudiagramm' });
    const W = 480, H = 200, pad = 26;
    const x0 = Math.min(...pts.map(p => p.x)), x1 = Math.max(...pts.map(p => p.x), x0 + 1);
    const y0 = Math.min(...pts.map(p => p.y)), y1 = Math.max(...pts.map(p => p.y), y0 + 1);
    const svg = sv('svg', { viewBox: `0 0 ${W} ${H}`, class: 'cw-svg-chart' });
    svg.append(sv('line', { x1: pad, x2: W - pad, y1: H - pad, y2: H - pad, stroke: 'currentColor', 'stroke-opacity': '0.2' }));
    svg.append(sv('line', { x1: pad, x2: pad, y1: pad, y2: H - pad, stroke: 'currentColor', 'stroke-opacity': '0.2' }));
    pts.forEach(p => {
        const cx = pad + (p.x - x0) / (x1 - x0) * (W - 2 * pad), cy = H - pad - (p.y - y0) / (y1 - y0) * (H - 2 * pad);
        svg.append(sv('circle', { cx, cy, r: '5', fill: '#3b82f6' }));
        const t = sv('text', { x: cx + 7, y: cy + 3, fill: 'currentColor', 'font-size': '11' }); t.textContent = p.l; svg.append(t);
    });
    body.append(svg);
    return box;
}

function buildRadarChart(w) {
    const rows = parseTable(w.body).map(r => ({ l: r[0], v: Math.max(0, Math.min(100, numVal(r[1]))) })).filter(r => r.l);
    if (rows.length < 3) return null;
    const { box, body } = widgetShell('cw-chart', { icon: 'radar', title: w.attrs.title || 'Netzdiagramm' });
    const R = 76, svg = sv('svg', { viewBox: '-120 -110 240 220', class: 'cw-svg-radar' });
    for (const f of [0.33, 0.66, 1]) {
        const ring = rows.map((_, i) => { const a = -Math.PI / 2 + i * Math.PI * 2 / rows.length; return `${(R * f * Math.cos(a)).toFixed(1)},${(R * f * Math.sin(a)).toFixed(1)}`; }).join(' ');
        svg.append(sv('polygon', { points: ring, fill: 'none', stroke: 'currentColor', 'stroke-opacity': '0.15' }));
    }
    const poly = rows.map((r, i) => { const a = -Math.PI / 2 + i * Math.PI * 2 / rows.length, d = R * r.v / 100; return `${(d * Math.cos(a)).toFixed(1)},${(d * Math.sin(a)).toFixed(1)}`; }).join(' ');
    svg.append(sv('polygon', { points: poly, fill: '#8b7cf6', 'fill-opacity': '0.28', stroke: '#8b7cf6', 'stroke-width': '2' }));
    rows.forEach((r, i) => {
        const a = -Math.PI / 2 + i * Math.PI * 2 / rows.length;
        const t = sv('text', { x: (R + 18) * Math.cos(a), y: (R + 18) * Math.sin(a) + 3, 'text-anchor': 'middle', fill: 'currentColor', 'font-size': '10' });
        t.textContent = r.l.slice(0, 12); svg.append(t);
    });
    body.append(svg);
    return box;
}

function buildHeatmap(w) {
    const rows = parseTable(w.body);
    const nums = rows.flatMap(r => String(r[1] || '').split(',').map(numVal));
    const max = Math.max(1, ...nums);
    const { box, body } = widgetShell('cw-heat', { icon: 'grid_on', title: w.attrs.title || 'Heatmap' });
    const wrap = h('div', { class: 'cw-heat-rows' });
    rows.forEach(r => {
        const vals = String(r[1] || '').split(',').map(numVal);
        wrap.append(h('div', { class: 'cw-heat-row' },
            h('span', { class: 'cw-heat-lbl', text: r[0] || '' }),
            ...vals.map(v => h('span', { class: 'cw-heat-cell', style: { background: `rgba(139,124,246,${(0.12 + 0.85 * Math.max(0, v) / max).toFixed(2)})` }, text: String(v) }))
        ));
    });
    body.append(wrap);
    return box;
}

function buildGauge(w) {
    const val = numVal(w.attrs.value || parseLines(w.body)[0] || 75);
    const max = numVal(w.attrs.max || 100) || 100;
    const pct = Math.max(0, Math.min(1, val / max));
    const { box, body } = widgetShell('cw-gauge', { icon: 'speed', title: w.attrs.label || w.attrs.title || 'Score', meta: `${fmtDe(val, 1)}${w.attrs.unit || ''}` });
    const svg = sv('svg', { viewBox: '0 0 200 115', class: 'cw-gauge-svg' });
    svg.append(sv('path', { d: 'M 20 100 A 80 80 0 0 1 180 100', fill: 'none', stroke: 'currentColor', 'stroke-opacity': '0.14', 'stroke-width': '14', 'stroke-linecap': 'round' }));
    const len = Math.PI * 80;
    svg.append(sv('path', { d: 'M 20 100 A 80 80 0 0 1 180 100', fill: 'none', stroke: pct > 0.7 ? '#22c55e' : pct > 0.4 ? '#f59e0b' : '#ef4444', 'stroke-width': '14', 'stroke-linecap': 'round', 'stroke-dasharray': `${(len * pct).toFixed(1)} ${len.toFixed(1)}` }));
    const txt = sv('text', { x: '100', y: '92', 'text-anchor': 'middle', fill: 'currentColor', 'font-size': '22', 'font-weight': '700' });
    txt.textContent = `${fmtDe(val, 0)}${w.attrs.unit || ''}`;
    svg.append(txt);
    body.append(svg);
    return box;
}

function buildSparkline(w) {
    const rows = parseTable(w.body);
    const { box, body } = widgetShell('cw-sparks', { icon: 'ssid_chart', title: w.attrs.title || 'Trends' });
    body.append(h('div', { class: 'cw-row-list' }, ...rows.map(r => {
        const nums = String(r[1] || '').split(',').map(numVal);
        const lo = Math.min(...nums), hi = Math.max(...nums), sp = (hi - lo) || 1;
        const svg = sv('svg', { viewBox: '0 0 100 28', class: 'cw-mini-spark' });
        const d = nums.map((v, i) => `${i ? 'L' : 'M'}${(i / Math.max(1, nums.length - 1) * 96 + 2).toFixed(1)} ${(25 - (v - lo) / sp * 22).toFixed(1)}`).join(' ');
        svg.append(sv('path', { d, fill: 'none', stroke: '#8b7cf6', 'stroke-width': '2' }));
        return h('div', { class: 'cw-list-item static' }, h('strong', { class: 'cw-li-main', text: r[0] || '' }), svg, r[2] ? h('b', { class: String(r[2]).startsWith('-') ? 'cw-neg' : 'cw-pos', text: r[2] }) : null);
    })));
    return box;
}

function buildFunnel(w) {
    const rows = parseTable(w.body).map(r => ({ l: r[0], v: numVal(r[1]) })).filter(r => r.l);
    const top = Math.max(1, rows[0]?.v || 1);
    const { box, body } = widgetShell('cw-funnel', { icon: 'filter_alt', title: w.attrs.title || 'Funnel' });
    body.append(h('div', { class: 'cw-funnel-list' }, ...rows.map((r, i) => {
        const pct = Math.max(14, Math.round(r.v / top * 100));
        return h('div', { class: 'cw-funnel-row' },
            h('div', { class: 'cw-funnel-bar', style: { width: pct + '%', background: CHART_COLORS[i % CHART_COLORS.length] } },
                h('span', { text: r.l }), h('b', { text: `${fmtDe(r.v, 0)} (${Math.round(r.v / top * 100)}%)` })
            )
        );
    })));
    return box;
}

function buildTreemap(w) {
    const rows = parseTable(w.body).map(r => ({ l: r[0], v: Math.max(1, numVal(r[1])) })).filter(r => r.l);
    const sum = rows.reduce((a, b) => a + b.v, 0) || 1;
    const { box, body } = widgetShell('cw-tree-map', { icon: 'dashboard', title: w.attrs.title || 'Treemap' });
    body.append(h('div', { class: 'cw-tm-flex' }, ...rows.map((r, i) =>
        h('div', { class: 'cw-tm-tile', style: { flexGrow: String(Math.round(r.v)), background: CHART_COLORS[i % CHART_COLORS.length] + '26', borderColor: CHART_COLORS[i % CHART_COLORS.length] + '66' } },
            h('strong', { text: r.l }), h('small', { text: `${fmtDe(r.v, 1)} (${Math.round(r.v / sum * 100)}%)` })
        )
    )));
    return box;
}

function buildGantt(w) {
    const rows = parseTable(w.body).map(r => ({ l: r[0], s: numVal(r[1]), e: numVal(r[2]) })).filter(r => r.l);
    const max = Math.max(1, ...rows.map(r => r.e));
    const { box, body } = widgetShell('cw-gantt', { icon: 'view_timeline', title: w.attrs.title || 'Zeitplan' });
    body.append(h('div', { class: 'cw-gantt-list' }, ...rows.map((r, i) =>
        h('div', { class: 'cw-gantt-row' },
            h('span', { class: 'cw-gantt-l', text: r.l }),
            h('div', { class: 'cw-gantt-track' }, h('i', { style: { left: `${(r.s - 1) / max * 100}%`, width: `${Math.max(8, (r.e - r.s + 1) / max * 100)}%`, background: CHART_COLORS[i % CHART_COLORS.length] } }))
        )
    )));
    return box;
}

function buildMatrix(w, iconName = 'grid_view', defTitle = '2×2-Matrix') {
    const lines = parseLines(w.body);
    const { box, body } = widgetShell('cw-matrix', { icon: iconName, title: w.attrs.title || defTitle, meta: w.attrs.x && w.attrs.y ? `${w.attrs.x} × ${w.attrs.y}` : '' });
    body.append(h('div', { class: 'cw-quad-grid' }, ...lines.slice(0, 4).map(l => {
        const m = l.match(/^([^:]{1,40}):\s*(.+)$/);
        return h('div', { class: 'cw-quad' }, h('strong', { text: m ? m[1] : 'Feld' }), h('p', { text: m ? m[2] : l }));
    })));
    return box;
}

function buildKpiGrid(w) {
    const rows = parseTable(w.body);
    const { box, body } = widgetShell('cw-kpi', { icon: 'analytics', title: w.attrs.title || 'Kennzahlen' });
    body.append(h('div', { class: 'cw-kpi-grid' }, ...rows.map(r => {
        const down = r[3] === 'down' || String(r[2] || '').startsWith('-');
        return h('div', { class: 'cw-kpi-card' },
            h('small', { text: r[0] || '' }),
            h('strong', { class: 'cw-num', text: r[1] || '' }),
            r[2] ? h('span', { class: down ? 'cw-neg' : 'cw-pos', text: r[2] }) : null
        );
    })));
    return box;
}

// ===================== 7. PRODUKTIVITÄT & PLANUNG (12) =====================

function buildKanban(w) {
    const cols = new Map([['Offen', []], ['In Arbeit', []], ['Erledigt', []]]);
    for (const r of parseTable(w.body)) {
        const col = r.length >= 2 ? r[0] : 'Offen';
        const txt = r.length >= 2 ? r[1] : r[0];
        if (!cols.has(col)) cols.set(col, []);
        cols.get(col).push(txt);
    }
    const { box, body } = widgetShell('cw-kanban', { icon: 'view_kanban', title: w.attrs.title || 'Kanban-Board', meta: 'Klicke zum Verschieben' });
    const keys = [...cols.keys()];
    const draw = () => {
        body.replaceChildren(h('div', { class: 'cw-kb-cols' }, ...keys.map((k, ci) =>
            h('div', { class: 'cw-kb-col' },
                h('div', { class: 'cw-kb-chead' }, h('strong', { text: k }), h('small', { text: String(cols.get(k).length) })),
                ...cols.get(k).map((item, ii) =>
                    h('button', {
                        type: 'button',
                        class: 'cw-kb-item',
                        title: 'Klicken zum Weiterbewegen',
                        onclick: () => {
                            cols.get(k).splice(ii, 1);
                            const nextKey = keys[(ci + 1) % keys.length];
                            cols.get(nextKey).push(item);
                            draw();
                        }
                    }, item)
                )
            )
        )));
    };
    draw();
    return box;
}

function buildChecklist(w) {
    const items = parseLines(w.body).map(l => {
        const checked = /^[-*]?\s*\[[xX]\]/.test(l);
        return { text: l.replace(/^[-*]?\s*\[[ xX]\]\s*/, '').replace(/^[-*]\s*/, ''), done: checked };
    });
    const { box, body } = widgetShell('cw-check', { icon: 'checklist', title: w.attrs.title || 'Checkliste', meta: '' });
    const metaEl = box.querySelector('.cw-pro-meta');
    const prog = h('div', { class: 'cw-mini-bar' }, h('i'));
    const sync = () => {
        const d = items.filter(x => x.done).length;
        if (metaEl) metaEl.textContent = `${d} / ${items.length} erledigt`;
        prog.firstChild.style.width = `${items.length ? Math.round(d / items.length * 100) : 0}%`;
    };
    const list = h('div', { class: 'cw-check-list' });
    items.forEach(it => {
        const cb = h('input', { type: 'checkbox', ...(it.done ? { checked: true } : {}) });
        const row = h('label', { class: 'cw-check-row' + (it.done ? ' done' : '') }, cb, h('span', { text: it.text }));
        cb.addEventListener('change', () => { it.done = cb.checked; row.classList.toggle('done', it.done); sync(); });
        list.append(row);
    });
    body.append(prog, list);
    sync();
    return box;
}

function buildTimeline(w, iconName = 'timeline', defTitle = 'Zeitleiste') {
    const rows = parseTable(w.body);
    const { box, body } = widgetShell('cw-tl', { icon: iconName, title: w.attrs.title || defTitle });
    body.append(h('div', { class: 'cw-tl-list' }, ...rows.map(r =>
        h('div', { class: 'cw-tl-item' }, h('b', { class: 'cw-tl-date', text: r[0] || '' }), h('div', { class: 'cw-tl-txt', text: r.slice(1).join(' · ') }))
    )));
    return box;
}

function buildRoadmap(w) {
    const rows = parseTable(w.body);
    const { box, body } = widgetShell('cw-road', { icon: 'alt_route', title: w.attrs.title || 'Roadmap' });
    body.append(h('div', { class: 'cw-price-grid' }, ...rows.map(r =>
        h('div', { class: 'cw-price-col' }, h('strong', { text: r[0] || '' }), h('p', { class: 'cw-pro-desc', text: r[1] || '' }))
    )));
    return box;
}

function buildCalendarView(w) {
    const ym = String(w.attrs.month || new Date().toISOString().slice(0, 7)).split('-').map(Number);
    const year = ym[0] || new Date().getFullYear(), month = (ym[1] || (new Date().getMonth() + 1)) - 1;
    const events = new Map();
    parseTable(w.body).forEach(r => { const d = parseInt(r[0], 10); if (d) events.set(d, (events.get(d) || []).concat(r[1] || '')); });
    const first = new Date(year, month, 1), daysIn = new Date(year, month + 1, 0).getDate();
    const offset = (first.getDay() + 6) % 7;
    const { box, body } = widgetShell('cw-cal', { icon: 'calendar_month', title: first.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' }), meta: `${events.size} Termine` });
    const grid = h('div', { class: 'cw-cal-grid' }, ...['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map(d => h('b', { class: 'cw-cal-hd', text: d })));
    for (let i = 0; i < offset; i++) grid.append(h('span', { class: 'cw-cal-empty' }));
    for (let d = 1; d <= daysIn; d++) {
        const ev = events.get(d);
        grid.append(h('div', { class: 'cw-cal-day' + (ev ? ' has-ev' : ''), title: ev ? ev.join(', ') : '' }, String(d)));
    }
    const list = events.size ? h('div', { class: 'cw-row-list' }, ...[...events.entries()].map(([d, evs]) => h('div', { class: 'cw-list-item static' }, h('span', { class: 'cw-sha', text: `${d}.` }), h('span', { text: evs.join(' · ') })))) : null;
    body.append(grid, list);
    return box;
}

const buildAgenda = (w) => buildTimeline(w, 'today', w.attrs.title || 'Tages-Agenda');

function buildOkr(w) {
    const rows = parseTable(w.body);
    const { box, body } = widgetShell('cw-okr', { icon: 'track_changes', title: w.attrs.title || 'OKR-Tracker' });
    body.append(h('div', { class: 'cw-okr-list' }, ...rows.map(r => {
        const pct = Math.max(0, Math.min(100, numVal(r[1])));
        return h('div', { class: 'cw-okr-row' },
            h('div', { class: 'cw-okr-head' }, h('span', { text: r[0] || '' }), h('b', { class: 'cw-num', text: `${pct} %` })),
            h('div', { class: 'cw-mini-bar' }, h('i', { style: { width: pct + '%' } }))
        );
    })));
    return box;
}

function buildDecisionMatrix(w) {
    const rows = parseTable(w.body);
    if (rows.length < 2) return null;
    const head = rows[0], opts = head.slice(2);
    const scores = opts.map(() => 0);
    const { box, body } = widgetShell('cw-dm', { icon: 'fact_check', title: w.attrs.title || 'Entscheidungsmatrix' });
    const tbody = h('tbody');
    rows.slice(1).forEach(r => {
        const wt = numVal(r[1]) || 1;
        tbody.append(h('tr', {}, h('td', { text: r[0] }), h('td', { class: 'cw-num', text: String(wt) }), ...opts.map((_, idx) => {
            const v = numVal(r[idx + 2]); scores[idx] += v * wt;
            return h('td', { class: 'cw-num', text: String(v) });
        })));
    });
    const best = Math.max(...scores);
    tbody.append(h('tr', { class: 'cw-tot-row' }, h('td', { text: 'Gesamt' }), h('td', {}), ...scores.map(s => h('td', { class: `cw-num ${s === best ? 'cw-pos' : ''}`, text: fmtDe(s, 0) }))));
    body.append(h('table', { class: 'cw-table' }, h('thead', {}, h('tr', {}, ...head.map(c => h('th', { text: c })))), tbody));
    return box;
}

const buildSwot = (w) => buildMatrix(w, 'hub', w.attrs.title || 'SWOT-Analyse');
const buildEisenhower = (w) => buildMatrix(w, 'priority_high', w.attrs.title || 'Eisenhower-Matrix');

function buildMeetingNotes(w) {
    const lines = parseLines(w.body);
    const { box, body } = widgetShell('cw-meet', { icon: 'groups', title: w.attrs.title || 'Meeting-Notizen', meta: w.attrs.date || '' });
    body.append(h('ul', { class: 'cw-mini-ul' }, ...lines.map(l => h('li', { text: l }))));
    return box;
}

function buildChangelog(w) {
    const rows = parseTable(w.body);
    const { box, body } = widgetShell('cw-chg', { icon: 'history', title: `Changelog ${w.attrs.version || ''}`.trim() });
    body.append(h('div', { class: 'cw-row-list' }, ...rows.map(r => {
        const kind = (r[0] || 'Info').toLowerCase();
        const dot = kind.includes('neu') || kind.includes('add') ? 'green' : kind.includes('fix') ? 'red' : 'purple';
        return h('div', { class: 'cw-list-item static' }, h('i', { class: `cw-status-dot ${dot}` }), h('b', { text: r[0] || '' }), h('span', { text: r[1] || '' }));
    })));
    return box;
}

// ===================== 8. SCHULE, WISSENSCHAFT & MATHE (12) =====================

const ELEMENTS_DB = {
    H: [1, 'Wasserstoff', 1.008, 'Nichtmetall'], He: [2, 'Helium', 4.003, 'Edelgas'], C: [6, 'Kohlenstoff', 12.011, 'Nichtmetall'],
    N: [7, 'Stickstoff', 14.007, 'Nichtmetall'], O: [8, 'Sauerstoff', 15.999, 'Nichtmetall'], Na: [11, 'Natrium', 22.99, 'Alkalimetall'],
    Mg: [12, 'Magnesium', 24.305, 'Erdalkalimetall'], Al: [13, 'Aluminium', 26.982, 'Metall'], Si: [14, 'Silicium', 28.085, 'Halbmetall'],
    Cl: [17, 'Chlor', 35.45, 'Halogen'], Fe: [26, 'Eisen', 55.845, 'Übergangsmetall'], Cu: [29, 'Kupfer', 63.546, 'Übergangsmetall'],
    Ag: [47, 'Silber', 107.87, 'Übergangsmetall'], Au: [79, 'Gold', 196.97, 'Übergangsmetall'], U: [92, 'Uran', 238.03, 'Actinoid']
};
function buildPeriodicElement(w) {
    const sym = (w.attrs.symbol || parseLines(w.body)[0] || 'Au').trim();
    const key = Object.keys(ELEMENTS_DB).find(k => k.toLowerCase() === sym.toLowerCase());
    const info = key ? ELEMENTS_DB[key] : [w.attrs.number || '?', w.attrs.name || sym, w.attrs.mass || '–', w.attrs.group || 'Element'];
    const { box, body } = widgetShell('cw-elem', { icon: 'science', title: `${info[1]} (${key || sym})`, meta: info[3] });
    body.append(h('div', { class: 'cw-elem-wrap' },
        h('div', { class: 'cw-elem-tile' }, h('small', { text: String(info[0]) }), h('strong', { text: key || sym }), h('span', { text: String(info[2]) })),
        h('div', { class: 'cw-kv-strip' },
            h('div', {}, h('b', { text: String(info[0]) }), h('span', { text: 'Ordnungszahl' })),
            h('div', {}, h('b', { text: `${info[2]} u` }), h('span', { text: 'Atommasse' })),
            h('div', {}, h('b', { text: info[3] }), h('span', { text: 'Gruppe' }))
        )
    ));
    return box;
}

function buildMolecule(w) {
    const { box, body } = widgetShell('cw-mol', { icon: 'biotech', title: `${w.attrs.name || 'Molekül'} (${w.attrs.formula || ''})`, meta: [w.attrs.mass, w.attrs.geometry].filter(Boolean).join(' · ') });
    if (w.body) body.append(h('p', { class: 'cw-pro-desc', text: w.body.trim() }));
    return box;
}

function buildFormulaCard(w) {
    const rows = parseTable(w.body);
    const { box, body } = widgetShell('cw-formula', { icon: 'functions', title: w.attrs.title || 'Formel' });
    if (w.attrs.formula) body.append(h('div', { class: 'cw-formula-big', text: w.attrs.formula }));
    if (rows.length) body.append(h('div', { class: 'cw-row-list' }, ...rows.map(r => h('div', { class: 'cw-list-item static' }, h('code', { class: 'cw-sha', text: r[0] || '' }), h('span', { text: r[1] || '' })))));
    return box;
}

const UNITS = {
    length: { m: 1, km: 1000, cm: 0.01, mm: 0.001, mi: 1609.344, ft: 0.3048, in: 0.0254 },
    weight: { kg: 1, g: 0.001, mg: 0.000001, t: 1000, lb: 0.453592, oz: 0.0283495 },
    speed: { 'km/h': 1 / 3.6, 'm/s': 1, mph: 0.44704, kn: 0.514444 },
    data: { B: 1, KB: 1024, MB: 1048576, GB: 1073741824, TB: 1099511627776 }
};
function buildUnitConvert(w) {
    const cat = UNITS[w.attrs.category] ? w.attrs.category : 'length';
    const map = UNITS[cat];
    const keys = Object.keys(map);
    const { box, body } = widgetShell('cw-unit', { icon: 'swap_horiz', title: 'Einheiten-Umrechner', meta: cat });
    const vIn = h('input', { type: 'number', class: 'cd-input cw-cur-in', value: w.attrs.value || '1', step: 'any' });
    const fSel = h('select', { class: 'cd-input' }, ...keys.map(k => h('option', { value: k, text: k, ...(k === w.attrs.from ? { selected: true } : {}) })));
    const tSel = h('select', { class: 'cd-input' }, ...keys.map(k => h('option', { value: k, text: k, ...(k === (w.attrs.to || keys[1]) ? { selected: true } : {}) })));
    const res = h('div', { class: 'cw-cur-res' });
    const calc = () => {
        const v = (parseFloat(vIn.value) || 0) * map[fSel.value] / map[tSel.value];
        res.replaceChildren(h('strong', { text: `${fmtDe(v, 4)} ${tSel.value}` }));
    };
    [vIn, fSel, tSel].forEach(el => el.addEventListener('input', calc));
    body.append(h('div', { class: 'cw-inline-form' }, vIn, fSel, ic('arrow_forward'), tSel), res);
    calc();
    return box;
}

function buildEquationSteps(w) {
    const rows = parseTable(w.body);
    const { box, body } = widgetShell('cw-eq', { icon: 'calculate', title: w.attrs.title || 'Rechenweg' });
    body.append(h('div', { class: 'cw-row-list' }, ...rows.map(r =>
        h('div', { class: 'cw-list-item static' }, h('code', { class: 'cw-eq-expr', text: r[0] || '' }), r[1] ? h('span', { class: 'cw-eq-op', text: `| ${r[1]}` }) : null)
    )));
    return box;
}

function buildTruthTable(w) {
    const rows = parseTable(w.body);
    if (!rows.length) return null;
    const { box, body } = widgetShell('cw-tt', { icon: 'table_chart', title: w.attrs.title || 'Wahrheitstabelle' });
    body.append(h('table', { class: 'cw-table cw-center' },
        h('thead', {}, h('tr', {}, ...rows[0].map(c => h('th', { text: c })))),
        h('tbody', {}, ...rows.slice(1).map(r => h('tr', {}, ...r.map(c => h('td', { class: c === '1' || /true|w/i.test(c) ? 'cw-pos' : 'cw-neg', text: c })))))
    ));
    return box;
}

function buildGrammarCard(w) {
    const { box, body } = widgetShell('cw-gram', { icon: 'translate', title: w.attrs.title || 'Grammatik', meta: w.attrs.rule || '' });
    body.append(h('ul', { class: 'cw-mini-ul' }, ...parseLines(w.body).map(l => h('li', { text: l }))));
    return box;
}

function buildVocabTrainer(w) {
    const pairs = parseLines(w.body).map(l => l.split(/\s*(?:::|->|→|\|)\s*/)).filter(p => p.length >= 2);
    if (!pairs.length) return null;
    let idx = 0, ok = 0;
    const { box, body } = widgetShell('cw-vocab', { icon: 'spellcheck', title: w.attrs.title || 'Vokabeltrainer', meta: `1 / ${pairs.length}` });
    const meta = box.querySelector('.cw-pro-meta');
    const qEl = h('strong', { class: 'cw-vocab-q' });
    const inp = h('input', { type: 'text', class: 'cd-input', placeholder: 'Übersetzung eingeben …' });
    const fb = h('div', { class: 'cw-pro-meta' });
    const show = () => {
        qEl.textContent = pairs[idx][0]; inp.value = ''; fb.textContent = `Richtig bisher: ${ok}`;
        if (meta) meta.textContent = `${idx + 1} / ${pairs.length}`;
    };
    const check = () => {
        const right = inp.value.trim().toLowerCase() === pairs[idx][1].trim().toLowerCase();
        if (right) ok++;
        fb.textContent = right ? 'Richtig!' : `Lösung: ${pairs[idx][1]}`;
        fb.className = right ? 'cw-pos' : 'cw-neg';
        setTimeout(() => { idx = (idx + 1) % pairs.length; show(); }, 950);
    };
    body.append(qEl, h('form', { class: 'cw-inline-form', onsubmit: (e) => { e.preventDefault(); check(); } }, inp, h('button', { type: 'submit', class: 'cw-mini-btn primary' }, 'Prüfen')), fb);
    show();
    return box;
}

function buildConceptMap(w) {
    const rows = parseTable(w.body);
    const { box, body } = widgetShell('cw-cmap', { icon: 'account_tree', title: w.attrs.center || w.attrs.title || 'Begriffsnetz' });
    body.append(h('div', { class: 'cw-cmap-center', text: w.attrs.center || 'Thema' }), h('div', { class: 'cw-quad-grid' }, ...rows.map(r => h('div', { class: 'cw-quad' }, h('strong', { text: r[0] || '' }), h('p', { text: r[1] || '' })))));
    return box;
}

const buildTimelineHistory = (w) => buildTimeline(w, 'history_edu', w.attrs.title || 'Geschichts-Zeitstrahl');

function buildCitationCard(w) {
    const a = w.attrs.author || 'Autor', y = w.attrs.year || 'o. J.', t = w.attrs.title || 'Titel', p = w.attrs.publisher || '', u = w.attrs.url || '';
    const apa = `${a} (${y}). ${t}.${p ? ' ' + p + '.' : ''}${u ? ' ' + u : ''}`;
    const bib = `@misc{cite${y},\n  author = {${a}},\n  title = {${t}},\n  year = {${y}}${u ? `,\n  url = {${u}}` : ''}\n}`;
    const { box, body } = widgetShell('cw-cite', {
        icon: 'format_quote',
        title: 'Zitier-Vorlage',
        actions: [
            h('button', { type: 'button', class: 'cw-mini-btn', onclick: () => copyText(apa, 'APA kopiert') }, ic('content_copy'), ' APA'),
            h('button', { type: 'button', class: 'cw-mini-btn', onclick: () => copyText(bib, 'BibTeX kopiert') }, ic('code'), ' BibTeX')
        ]
    });
    body.append(h('p', { class: 'cw-pro-desc', text: apa }));
    return box;
}

function buildRubric(w) {
    const rows = parseTable(w.body);
    const { box, body } = widgetShell('cw-rubric', { icon: 'grading', title: w.attrs.title || 'Bewertungsraster' });
    body.append(h('table', { class: 'cw-table' },
        h('thead', {}, h('tr', {}, h('th', { text: 'Kriterium' }), h('th', { text: 'Punkte' }), h('th', { text: 'Beschreibung' }))),
        h('tbody', {}, ...rows.map(r => h('tr', {}, h('td', { text: r[0] || '' }), h('td', { class: 'cw-num', text: r[1] || '' }), h('td', { text: r[2] || '' }))))
    ));
    return box;
}

// ===================== 9. INTERAKTIVE TOOLS & GENERATOREN (14) =====================

function safeEvalMath(expr) {
    const clean = String(expr || '').trim();
    if (!clean) return '';
    // Reiner rekursiver Formel-Parser aus rich-elements.js (kein eval, kein Function)
    const val = compileExpr(clean)(0);
    return Number.isFinite(val) ? fmtDe(val, 6) : 'Fehler';
}

function buildCalculator(w) {
    const { box, body } = widgetShell('cw-calc-tool', { icon: 'calculate', title: 'Taschenrechner' });
    const disp = h('input', { type: 'text', class: 'cd-input cw-calc-disp', value: w.attrs.expr || '' });
    const out = h('div', { class: 'cw-calc-out' });
    const evalNow = () => { try { out.textContent = disp.value.trim() ? '= ' + safeEvalMath(disp.value) : ''; } catch (_) { out.textContent = '…'; } };
    const keys = ['7', '8', '9', '/', '4', '5', '6', '*', '1', '2', '3', '-', '0', '.', 'C', '+', '(', ')', '⌫', '='];
    const pad = h('div', { class: 'cw-calc-pad' }, ...keys.map(k =>
        h('button', {
            type: 'button',
            class: 'cw-calc-key' + (k === '=' ? ' eq' : ''),
            onclick: () => {
                if (k === 'C') disp.value = '';
                else if (k === '⌫') disp.value = disp.value.slice(0, -1);
                else if (k === '=') { try { disp.value = String(safeEvalMath(disp.value)).replace(/\./g, '').replace(',', '.'); } catch (_) {} }
                else disp.value += k;
                evalNow();
            }
        }, k)
    ));
    disp.addEventListener('input', evalNow);
    body.append(disp, out, pad);
    evalNow();
    return box;
}

function buildTimer(w, { defaultMin = 5, title = 'Timer', iconName = 'timer' } = {}) {
    const total = Math.max(10, Math.round((parseFloat(w.attrs.minutes || w.attrs.focus || defaultMin) || defaultMin) * 60));
    let left = total, iv = null;
    const { box, body } = widgetShell('cw-timer', { icon: iconName, title: w.attrs.label || w.attrs.title || title });
    const readout = h('div', { class: 'cw-timer-big cw-num' });
    const fmt = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    const draw = () => { readout.textContent = fmt(left); };
    const startBtn = h('button', {
        type: 'button', class: 'cw-mini-btn primary',
        onclick: () => {
            if (iv) { clearInterval(iv); iv = null; startBtn.textContent = 'Start'; return; }
            startBtn.textContent = 'Pause';
            iv = setInterval(() => {
                if (!box.isConnected) { clearInterval(iv); iv = null; return; }
                if (left > 0) { left--; draw(); } else { clearInterval(iv); iv = null; startBtn.textContent = 'Fertig'; }
            }, 1000);
        }
    }, 'Start');
    const resetBtn = h('button', { type: 'button', class: 'cw-mini-btn', onclick: () => { clearInterval(iv); iv = null; left = total; startBtn.textContent = 'Start'; draw(); } }, 'Reset');
    body.append(readout, h('div', { class: 'cw-pro-actions' }, startBtn, resetBtn));
    draw();
    return box;
}

function buildStopwatch(w) {
    let ms = 0, iv = null, laps = [];
    const { box, body } = widgetShell('cw-timer', { icon: 'av_timer', title: w.attrs.title || 'Stoppuhr' });
    const readout = h('div', { class: 'cw-timer-big cw-num', text: '00:00.0' });
    const lapList = h('div', { class: 'cw-pro-meta' });
    const fmt = (m) => `${String(Math.floor(m / 60000)).padStart(2, '0')}:${String(Math.floor((m % 60000) / 1000)).padStart(2, '0')}.${Math.floor((m % 1000) / 100)}`;
    const btn = h('button', {
        type: 'button', class: 'cw-mini-btn primary',
        onclick: () => {
            if (iv) { clearInterval(iv); iv = null; btn.textContent = 'Start'; return; }
            const t0 = Date.now() - ms; btn.textContent = 'Stopp';
            iv = setInterval(() => { if (!box.isConnected) { clearInterval(iv); return; } ms = Date.now() - t0; readout.textContent = fmt(ms); }, 100);
        }
    }, 'Start');
    const lapBtn = h('button', { type: 'button', class: 'cw-mini-btn', onclick: () => { laps.push(fmt(ms)); lapList.textContent = 'Runden: ' + laps.slice(-4).join(' · '); } }, 'Runde');
    const resBtn = h('button', { type: 'button', class: 'cw-mini-btn', onclick: () => { clearInterval(iv); iv = null; ms = 0; laps = []; readout.textContent = '00:00.0'; lapList.textContent = ''; btn.textContent = 'Start'; } }, 'Reset');
    body.append(readout, h('div', { class: 'cw-pro-actions' }, btn, lapBtn, resBtn), lapList);
    return box;
}

const buildPomodoro = (w) => buildTimer(w, { defaultMin: 25, title: `Pomodoro (${w.attrs.focus || 25}/${w.attrs.break || 5})`, iconName: 'self_improvement' });

function buildCountdown(w) {
    const target = Date.parse(w.attrs.date || '2027-01-01T00:00:00') || (Date.now() + 86400000 * 7);
    const { box, body } = widgetShell('cw-cd', { icon: 'hourglass_top', title: w.attrs.title || 'Countdown' });
    const strip = h('div', { class: 'cw-kv-strip' });
    const tick = () => {
        const diff = Math.max(0, Math.floor((target - Date.now()) / 1000));
        const d = Math.floor(diff / 86400), hr = Math.floor((diff % 86400) / 3600), m = Math.floor((diff % 3600) / 60), s = diff % 60;
        strip.replaceChildren(
            h('div', {}, h('b', { text: String(d) }), h('span', { text: 'Tage' })),
            h('div', {}, h('b', { text: String(hr) }), h('span', { text: 'Std.' })),
            h('div', {}, h('b', { text: String(m) }), h('span', { text: 'Min.' })),
            h('div', {}, h('b', { text: String(s) }), h('span', { text: 'Sek.' }))
        );
    };
    body.append(strip);
    tick();
    const iv = setInterval(() => { if (!box.isConnected) clearInterval(iv); else tick(); }, 1000);
    return box;
}

function buildColorPalette(w) {
    const rows = parseTable(w.body);
    const { box, body } = widgetShell('cw-pal', { icon: 'palette', title: w.attrs.title || 'Farbpalette', meta: 'Klick zum Kopieren' });
    body.append(h('div', { class: 'cw-pal-grid' }, ...rows.map(r => {
        const hex = (r[0] || '#8b7cf6').trim();
        return h('button', { type: 'button', class: 'cw-swatch', onclick: () => copyText(hex, `${hex} kopiert`) },
            h('span', { class: 'cw-sw-box', style: { background: hex } }),
            h('code', { text: hex }),
            r[1] ? h('small', { text: r[1] }) : null
        );
    })));
    return box;
}

function buildGradientMaker(w) {
    const { box, body } = widgetShell('cw-grad', { icon: 'gradient', title: 'CSS-Verlauf' });
    const c1 = h('input', { type: 'color', value: w.attrs.from || '#8b7cf6' });
    const c2 = h('input', { type: 'color', value: w.attrs.to || '#3b82f6' });
    const ang = h('input', { type: 'range', min: '0', max: '360', value: w.attrs.angle || '135' });
    const prev = h('div', { class: 'cw-grad-prev' });
    const cssCode = h('code', { class: 'cw-grad-code' });
    const upd = () => {
        const css = `linear-gradient(${ang.value}deg, ${c1.value}, ${c2.value})`;
        prev.style.background = css; cssCode.textContent = `background: ${css};`;
    };
    [c1, c2, ang].forEach(el => el.addEventListener('input', upd));
    body.append(prev, h('div', { class: 'cw-inline-form' }, c1, c2, ang, h('button', { type: 'button', class: 'cw-mini-btn', onclick: () => copyText(cssCode.textContent, 'CSS kopiert') }, ic('content_copy'), ' CSS')), cssCode);
    upd();
    return box;
}

function buildRegexTester(w) {
    const { box, body } = widgetShell('cw-regex', { icon: 'regular_expression', title: 'Regex-Tester' });
    const pat = h('input', { type: 'text', class: 'cd-input', value: w.attrs.pattern || '\\b[A-Z][a-z]+\\b' });
    const flg = h('input', { type: 'text', class: 'cd-input cw-flg-in', value: w.attrs.flags || 'g' });
    const txt = h('textarea', { class: 'cd-input', rows: 2, value: w.body.trim() || 'Coden AI testet Reguläre Ausdrücke live.' });
    const out = h('div', { class: 'cw-regex-out' });
    const run = () => {
        try {
            const re = new RegExp(pat.value, flg.value.replace(/[^gimsuy]/g, '') || 'g');
            const matches = [...txt.value.matchAll(re.global ? re : new RegExp(re.source, re.flags + 'g'))].map(m => m[0]);
            out.textContent = matches.length ? `${matches.length} Treffer: ${matches.slice(0, 12).join(' · ')}` : 'Keine Treffer';
        } catch (e) { out.textContent = 'Syntaxfehler: ' + e.message; }
    };
    [pat, flg, txt].forEach(el => el.addEventListener('input', run));
    body.append(h('div', { class: 'cw-inline-form' }, pat, flg), txt, out);
    run();
    return box;
}

function buildJsonViewer(w) {
    const { box, body } = widgetShell('cw-json', {
        icon: 'data_object',
        title: w.attrs.title || 'JSON-Viewer',
        actions: [h('button', { type: 'button', class: 'cw-mini-btn', onclick: () => copyText(pretty, 'JSON kopiert') }, ic('content_copy'), ' Kopieren')]
    });
    let pretty = w.body.trim();
    try { pretty = JSON.stringify(JSON.parse(pretty), null, 2); } catch (_) {}
    body.append(h('pre', { class: 'cw-code-pre' }, h('code', { text: pretty })));
    return box;
}

function buildJwtDecoder(w) {
    const tok = (w.attrs.token || w.body || '').trim();
    const { box, body } = widgetShell('cw-jwt', { icon: 'key', title: 'JWT-Decoder', meta: 'Lokal im Browser' });
    const dec = (seg) => { try { return JSON.stringify(JSON.parse(atob(seg.replace(/-/g, '+').replace(/_/g, '/'))), null, 2); } catch (_) { return '(ungültig)'; } };
    const parts = tok.split('.');
    body.append(
        h('small', { text: 'Header' }), h('pre', { class: 'cw-code-pre' }, h('code', { text: dec(parts[0] || '') })),
        h('small', { text: 'Payload' }), h('pre', { class: 'cw-code-pre' }, h('code', { text: dec(parts[1] || '') }))
    );
    return box;
}

function buildCronViewer(w) {
    const expr = (w.attrs.expr || parseLines(w.body)[0] || '0 7 * * 1-5').trim();
    const p = expr.split(/\s+/);
    const desc = p.length === 5 ? `Minute ${p[0]} · Stunde ${p[1]} · Tag ${p[2]} · Monat ${p[3]} · Wochentag ${p[4]}` : 'Erwartet 5 Cron-Felder (Min Std Tag Mon WTag)';
    const { box, body } = widgetShell('cw-cron', { icon: 'schedule_send', title: 'Cron-Ausdruck', meta: expr });
    body.append(h('code', { class: 'cw-formula-big', text: expr }), h('p', { class: 'cw-pro-desc', text: desc }));
    return box;
}

function buildQrCard(w) {
    const val = (w.attrs.value || w.attrs.url || parseLines(w.body)[0] || 'https://github.com').trim();
    const { box, body } = widgetShell('cw-qr', { icon: 'qr_code_2', title: w.attrs.label || 'QR-Code', meta: val.slice(0, 32) });
    const imgWrap = h('div', { class: 'cw-qr-wrap' });
    const renderQr = () => {
        if (typeof window.qrcode === 'function') {
            const qr = window.qrcode(0, 'M'); qr.addData(val); qr.make();
            const doc = new DOMParser().parseFromString(qr.createSvgTag(4, 2), 'image/svg+xml');
            const svgEl = doc.documentElement;
            if (svgEl && svgEl.nodeName.toLowerCase() === 'svg') {
                imgWrap.replaceChildren(document.importNode(svgEl, true));
            }
        } else {
            imgWrap.replaceChildren(h('code', { text: val }));
        }
    };
    if (typeof window.qrcode === 'function') {
        renderQr();
    } else {
        let s = document.querySelector('script[data-qr]');
        if (!s) {
            s = document.createElement('script');
            s.src = 'js/vendor/qrcode.js';
            s.dataset.qr = '1';
            document.head.append(s);
        }
        s.addEventListener('load', renderQr, { once: true });
        s.addEventListener('error', () => { imgWrap.replaceChildren(h('code', { text: val })); }, { once: true });
    }
    body.append(imgWrap, h('div', { class: 'cw-pro-actions' }, h('button', { type: 'button', class: 'cw-mini-btn', onclick: () => copyText(val, 'Inhalt kopiert') }, ic('content_copy'), ' Wert kopieren')));
    return box;
}

function buildPasswordGen(w) {
    const lenInit = Math.max(8, Math.min(48, parseInt(w.attrs.length || '18', 10) || 18));
    const { box, body } = widgetShell('cw-pw', { icon: 'password', title: 'Passwort-Generator', meta: 'Web Crypto' });
    const out = h('code', { class: 'cw-pw-out' });
    const lenIn = h('input', { type: 'range', min: '10', max: '36', value: String(lenInit) });
    const gen = () => {
        const chars = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%&*_-+=';
        const n = parseInt(lenIn.value, 10) || 18;
        const arr = new Uint32Array(n); crypto.getRandomValues(arr);
        out.textContent = Array.from(arr, x => chars[x % chars.length]).join('');
    };
    lenIn.addEventListener('input', gen);
    body.append(out, h('div', { class: 'cw-inline-form' }, lenIn, h('button', { type: 'button', class: 'cw-mini-btn', onclick: gen }, ic('refresh'), ' Neu'), h('button', { type: 'button', class: 'cw-mini-btn primary', onclick: () => copyText(out.textContent, 'Passwort kopiert') }, ic('content_copy'), ' Kopieren')));
    gen();
    return box;
}

function buildDiffText(w) {
    const raw = String(w.body || '').split(/\n\+\+\+[^\n]*\n/);
    const a = (raw[0] || '').replace(/^---[^\n]*\n?/, '').split('\n');
    const b = (raw[1] || '').split('\n');
    const { box, body } = widgetShell('cw-diff', { icon: 'compare', title: w.attrs.title || 'Text-Vergleich' });
    const lines = h('div', { class: 'cw-diff-lines' });
    const setB = new Set(b), setA = new Set(a);
    a.forEach(l => { if (l && !setB.has(l)) lines.append(h('div', { class: 'cw-dl del', text: '- ' + l })); });
    b.forEach(l => { if (l) lines.append(h('div', { class: setA.has(l) ? 'cw-dl' : 'cw-dl add', text: (setA.has(l) ? '  ' : '+ ') + l })); });
    body.append(lines);
    return box;
}

// ===================== 10. LIFESTYLE, SPORT & GESUNDHEIT (10) =====================

function buildRecipe(w) {
    const parts = String(w.body || '').split(/\n---+\n/);
    const ings = parseLines(parts[0] || '');
    const steps = parseLines(parts[1] || '');
    let base = Math.max(1, parseInt(w.attrs.servings || '2', 10) || 2), cur = base;
    const { box, body } = widgetShell('cw-recipe', { icon: 'restaurant', title: w.attrs.title || 'Rezept', meta: w.attrs.time || '' });
    const ul = h('ul', { class: 'cw-mini-ul' });
    const lbl = h('strong', { text: `${cur} Portionen` });
    const drawIngs = () => {
        lbl.textContent = `${cur} Portionen`;
        ul.replaceChildren(...ings.map(line => h('li', { text: line.replace(/^(\d+(?:[.,]\d+)?)/, (_, n) => fmtDe(parseFloat(n.replace(',', '.')) * cur / base, 1)) })));
    };
    const bar = h('div', { class: 'cw-inline-form' },
        h('button', { type: 'button', class: 'cw-mini-btn', onclick: () => { cur = Math.max(1, cur - 1); drawIngs(); } }, '−'),
        lbl,
        h('button', { type: 'button', class: 'cw-mini-btn', onclick: () => { cur = Math.min(20, cur + 1); drawIngs(); } }, '+')
    );
    body.append(bar, ul, steps.length ? h('ol', { class: 'cw-mini-ol' }, ...steps.map(s => h('li', { text: s }))) : null);
    drawIngs();
    return box;
}

function buildNutrition(w) {
    const kcal = numVal(w.attrs.kcal || 400), p = numVal(w.attrs.protein || 20), c = numVal(w.attrs.carbs || 50), f = numVal(w.attrs.fat || 12);
    const { box, body } = widgetShell('cw-nutr', { icon: 'nutrition', title: w.attrs.title || 'Nährwerte', meta: `${kcal} kcal` });
    body.append(h('div', { class: 'cw-kv-strip' },
        h('div', {}, h('b', { text: `${kcal}` }), h('span', { text: 'kcal' })),
        h('div', {}, h('b', { text: `${p} g` }), h('span', { text: 'Protein' })),
        h('div', {}, h('b', { text: `${c} g` }), h('span', { text: 'Kohlenhydrate' })),
        h('div', {}, h('b', { text: `${f} g` }), h('span', { text: 'Fett' }))
    ));
    return box;
}

function buildWorkout(w) {
    const rows = parseTable(w.body);
    const { box, body } = widgetShell('cw-wo', { icon: 'fitness_center', title: w.attrs.title || 'Workout', meta: `${rows.length} Übungen` });
    const list = h('div', { class: 'cw-check-list' });
    rows.forEach(r => {
        const cb = h('input', { type: 'checkbox' });
        const row = h('label', { class: 'cw-check-row' }, cb, h('span', { text: r[0] || '' }), r[1] ? h('small', { text: r[1] }) : null);
        cb.addEventListener('change', () => row.classList.toggle('done', cb.checked));
        list.append(row);
    });
    body.append(list);
    return box;
}

function buildScoreboard(w) {
    let hs = parseInt(w.attrs.hscore || '0', 10) || 0, as = parseInt(w.attrs.ascore || '0', 10) || 0;
    const { box, body } = widgetShell('cw-score', { icon: 'scoreboard', title: `${w.attrs.home || 'Heim'} vs. ${w.attrs.away || 'Gast'}`, meta: w.attrs.status || 'Live' });
    const hEl = h('strong', { class: 'cw-score-n', text: String(hs) });
    const aEl = h('strong', { class: 'cw-score-n', text: String(as) });
    body.append(h('div', { class: 'cw-score-row' },
        h('div', { class: 'cw-score-side' }, h('span', { text: w.attrs.home || 'Heim' }), hEl, h('button', { type: 'button', class: 'cw-mini-btn', onclick: () => { hEl.textContent = String(++hs); } }, '+1')),
        h('b', { text: ':' }),
        h('div', { class: 'cw-score-side' }, h('span', { text: w.attrs.away || 'Gast' }), aEl, h('button', { type: 'button', class: 'cw-mini-btn', onclick: () => { aEl.textContent = String(++as); } }, '+1'))
    ));
    return box;
}

function buildLeagueTable(w) {
    const rows = parseTable(w.body);
    const { box, body } = widgetShell('cw-league', { icon: 'leaderboard', title: w.attrs.title || 'Tabelle' });
    body.append(h('table', { class: 'cw-table' },
        h('thead', {}, h('tr', {}, h('th', { text: '#' }), h('th', { text: 'Team' }), h('th', { text: 'Sp' }), h('th', { text: 'Diff' }), h('th', { text: 'Pkt' }))),
        h('tbody', {}, ...rows.map(r => h('tr', {}, ...r.slice(0, 5).map((c, i) => h('td', { class: i !== 1 ? 'cw-num' : '', text: c })))))
    ));
    return box;
}

function buildMatchCard(w) {
    const { box, body } = widgetShell('cw-match', { icon: 'sports_soccer', title: w.attrs.competition || 'Spiel', meta: w.attrs.status || '' });
    body.append(h('div', { class: 'cw-score-row' }, h('strong', { text: w.attrs.home || 'Heim' }), h('span', { class: 'cw-score-n', text: w.attrs.score || '– : –' }), h('strong', { text: w.attrs.away || 'Gast' })));
    return box;
}

function buildBmiCalc(w) {
    const { box, body } = widgetShell('cw-calc', { icon: 'monitor_weight', title: 'BMI-Rechner', meta: 'Interaktiv' });
    const hIn = h('input', { type: 'number', class: 'cd-input', value: w.attrs.height || '178' });
    const wIn = h('input', { type: 'number', class: 'cd-input', value: w.attrs.weight || '72' });
    const out = h('div', { class: 'cw-cur-res' });
    const calc = () => {
        const m = (parseFloat(hIn.value) || 175) / 100, kg = parseFloat(wIn.value) || 70;
        const bmi = kg / (m * m);
        const cat = bmi < 18.5 ? 'Untergewicht' : bmi < 25 ? 'Normalgewicht' : bmi < 30 ? 'Übergewicht' : 'Adipositas';
        out.replaceChildren(h('strong', { text: `BMI ${fmtDe(bmi, 1)}` }), h('small', { text: cat }));
    };
    [hIn, wIn].forEach(i => i.addEventListener('input', calc));
    body.append(h('div', { class: 'cw-form-grid' }, h('label', {}, 'Größe (cm)', hIn), h('label', {}, 'Gewicht (kg)', wIn)), out);
    calc();
    return box;
}

function buildWaterTracker(w) {
    const goal = Math.max(1, parseInt(w.attrs.goal || '8', 10) || 8);
    let cur = Math.max(0, parseInt(w.attrs.current || '3', 10) || 0);
    const { box, body } = widgetShell('cw-water', { icon: 'water_drop', title: 'Wasser-Tracker', meta: `${cur} / ${goal} Gläser` });
    const meta = box.querySelector('.cw-pro-meta');
    const dots = h('div', { class: 'cw-water-dots' });
    const draw = () => {
        if (meta) meta.textContent = `${cur} / ${goal} Gläser (${cur * 250} ml)`;
        dots.replaceChildren(...Array.from({ length: goal }, (_, i) => h('button', { type: 'button', class: 'cw-w-cup' + (i < cur ? ' full' : ''), onclick: () => { cur = i + 1 === cur ? i : i + 1; draw(); } }, ic('water_drop'))));
    };
    body.append(dots);
    draw();
    return box;
}

function buildHabitGrid(w) {
    const habits = parseLines(w.body);
    const days = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
    const { box, body } = widgetShell('cw-habit', { icon: 'event_available', title: w.attrs.title || 'Gewohnheiten' });
    const tbl = h('table', { class: 'cw-table cw-center' },
        h('thead', {}, h('tr', {}, h('th', { text: 'Habit' }), ...days.map(d => h('th', { text: d })))),
        h('tbody', {}, ...habits.map(hb => h('tr', {}, h('td', { style: { textAlign: 'left' }, text: hb }), ...days.map(() => {
            const b = h('button', { type: 'button', class: 'cw-hab-dot', onclick: () => b.classList.toggle('on') });
            return h('td', {}, b);
        }))))
    );
    body.append(tbl);
    return box;
}

function buildPoll(w) {
    const opts = parseLines(w.body).map(l => ({ label: l.replace(/^[-*]\s*/, ''), votes: 0 }));
    if (!opts.length) return null;
    const { box, body } = widgetShell('cw-poll', { icon: 'poll', title: w.attrs.question || w.attrs.title || 'Umfrage', meta: '0 Stimmen' });
    const meta = box.querySelector('.cw-pro-meta');
    const draw = () => {
        const tot = opts.reduce((a, b) => a + b.votes, 0);
        if (meta) meta.textContent = `${tot} Stimme${tot === 1 ? '' : 'n'}`;
        body.replaceChildren(h('div', { class: 'cw-poll-list' }, ...opts.map(o => {
            const pct = tot ? Math.round(o.votes / tot * 100) : 0;
            return h('button', { type: 'button', class: 'cw-poll-opt', onclick: () => { o.votes++; draw(); } },
                h('i', { class: 'cw-poll-fill', style: { width: pct + '%' } }),
                h('span', { text: o.label }),
                h('b', { class: 'cw-num', text: `${pct} %` })
            );
        })));
    };
    draw();
    return box;
}

registerWidgets({
    line_chart: (w) => buildSeriesChart(w, false),
    area_chart: (w) => buildSeriesChart(w, true),
    scatter_chart: buildScatterChart,
    radar_chart: buildRadarChart,
    heatmap: buildHeatmap,
    gauge: buildGauge,
    sparkline: buildSparkline,
    funnel: buildFunnel,
    treemap: buildTreemap,
    gantt: buildGantt,
    matrix: (w) => buildMatrix(w),
    kpi_grid: buildKpiGrid,
    kanban: buildKanban,
    checklist: buildChecklist,
    timeline: (w) => buildTimeline(w),
    roadmap: buildRoadmap,
    calendar_view: buildCalendarView,
    agenda: buildAgenda,
    okr: buildOkr,
    decision_matrix: buildDecisionMatrix,
    swot: buildSwot,
    eisenhower: buildEisenhower,
    meeting_notes: buildMeetingNotes,
    changelog: buildChangelog,
    periodic_element: buildPeriodicElement,
    molecule: buildMolecule,
    formula_card: buildFormulaCard,
    unit_convert: buildUnitConvert,
    equation_steps: buildEquationSteps,
    truth_table: buildTruthTable,
    grammar_card: buildGrammarCard,
    vocab_trainer: buildVocabTrainer,
    concept_map: buildConceptMap,
    timeline_history: buildTimelineHistory,
    citation_card: buildCitationCard,
    rubric: buildRubric,
    calculator: buildCalculator,
    timer: (w) => buildTimer(w),
    stopwatch: buildStopwatch,
    pomodoro: buildPomodoro,
    countdown: buildCountdown,
    color_palette: buildColorPalette,
    gradient_maker: buildGradientMaker,
    regex_tester: buildRegexTester,
    json_viewer: buildJsonViewer,
    jwt_decoder: buildJwtDecoder,
    cron_viewer: buildCronViewer,
    qr_card: buildQrCard,
    password_gen: buildPasswordGen,
    diff_text: buildDiffText,
    recipe: buildRecipe,
    nutrition: buildNutrition,
    workout: buildWorkout,
    scoreboard: buildScoreboard,
    league_table: buildLeagueTable,
    match_card: buildMatchCard,
    bmi_calc: buildBmiCalc,
    water_tracker: buildWaterTracker,
    habit_grid: buildHabitGrid,
    poll: buildPoll
});

export {};
