// js/widgets/live-widgets.js – 40 Live-Daten, Wetter, Finanzen, Suche/Medien & Karten/Reise Widgets.
import { apiJson } from '../backend.js';
import { parseLines, parseKV, parseTable, safeHttpUrl, extractYouTubeId, fmtDe } from './registry.js';
import { h, ic, sv, widgetShell, loadingRow, errorRow, liveApi, openInSplitBrowser, registerWidgets } from './helpers.js';
import { buildYouTubeEmbedUrl } from '../youtube-core.js';
import { registerChatYouTube } from '../youtube-player.js';

function miniSpark(points, positive = true) {
    const nums = (points || []).filter(v => Number.isFinite(v));
    if (nums.length < 2) return null;
    const W = 180, H = 44, pad = 3;
    const lo = Math.min(...nums), hi = Math.max(...nums), span = (hi - lo) || 1;
    const d = nums.map((v, i) => `${i ? 'L' : 'M'}${(pad + i / (nums.length - 1) * (W - 2 * pad)).toFixed(1)} ${(H - pad - (v - lo) / span * (H - 2 * pad)).toFixed(1)}`).join(' ');
    const svg = sv('svg', { viewBox: `0 0 ${W} ${H}`, class: 'cw-spark-svg' });
    svg.append(sv('path', { d, fill: 'none', stroke: positive ? '#22c55e' : '#ef4444', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
    return svg;
}

const WX_ICON = (code) => {
    if (code === 0) return 'wb_sunny';
    if (code <= 2) return 'partly_cloudy_day';
    if (code === 3) return 'cloud';
    if (code === 45 || code === 48) return 'foggy';
    if (code >= 95) return 'thunderstorm';
    if (code >= 71 && code <= 86) return 'ac_unit';
    if (code >= 51) return 'rainy';
    return 'partly_cloudy_day';
};

const cityAttr = (w) => String(w.attrs.city || w.attrs.location || w.attrs.ort || w.attrs.stadt || w.attrs.q || parseLines(w.body)[0] || 'Berlin').trim() || 'Berlin';

async function searchWithRetry(bodyObj) {
    let lastErr;
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            return await apiJson('/research/search', { method: 'POST', body: JSON.stringify(bodyObj) });
        } catch (err) {
            lastErr = err;
            if (attempt === 0) await new Promise(r => setTimeout(r, 350));
        }
    }
    throw lastErr;
}

// ===================== 1. LIVE-DATEN & WETTER (10) =====================

function buildWeather(w) {
    const city = cityAttr(w);
    const { box, body } = widgetShell('cw-wx', { icon: 'partly_cloudy_day', title: `Wetter · ${city}`, meta: 'Live' });
    const load = (force = false) => {
        body.replaceChildren(loadingRow(`Lade Wetter für ${city} …`));
        liveApi(`/weather?city=${encodeURIComponent(city)}`, { force })
            .then(d => {
                if (!box.isConnected) return;
                const c = d.current || {};
                const headRow = h('div', { class: 'cw-wx-now' },
                    h('div', { class: 'cw-wx-temp' }, ic(WX_ICON(c.code)), h('strong', { text: `${Math.round(c.temp)}°C` })),
                    h('div', { class: 'cw-wx-meta' },
                        h('b', { text: `${d.place?.name || city}${d.place?.country ? ', ' + d.place.country : ''}` }),
                        h('span', { text: `${c.label || ''} · Gefühlt ${Math.round(c.feelsLike)}°C` }),
                        h('small', { text: `Wind ${Math.round(c.wind)} km/h · Luftfeuchte ${c.humidity} % · Regen ${c.precipitation} mm` })
                    )
                );
                const days = h('div', { class: 'cw-wx-days' }, ...(d.daily || []).slice(0, 7).map(day => {
                    const dn = new Date(day.date + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'short' });
                    return h('div', { class: 'cw-wx-day' },
                        h('small', { text: dn }),
                        ic(WX_ICON(day.code)),
                        h('b', { text: `${Math.round(day.max)}°` }),
                        h('span', { text: `${Math.round(day.min)}°` }),
                        day.rainProb ? h('em', { text: `${day.rainProb}%` }) : null
                    );
                }));
                body.replaceChildren(headRow, days);
            })
            .catch(e => { if (box.isConnected) body.replaceChildren(errorRow(e?.message, () => load(true))); });
    };
    load(false);
    return box;
}

function buildWeatherHourly(w) {
    const city = cityAttr(w);
    const { box, body } = widgetShell('cw-wx', { icon: 'schedule', title: `Stündliches Wetter · ${city}`, meta: '24 Std. Live' });
    const load = (force = false) => {
        body.replaceChildren(loadingRow('Lade Stundenverlauf …'));
        liveApi(`/weather?city=${encodeURIComponent(city)}`, { force })
            .then(d => {
                if (!box.isConnected) return;
                const hrs = (d.hourly || []).slice(0, 12);
                const strip = h('div', { class: 'cw-wx-days' }, ...hrs.map(x => {
                    const rawT = String(x.time || '');
                    const hhmm = rawT.length > 5 && rawT.includes('T') ? rawT.slice(11, 16) : rawT.slice(0, 5);
                    return h('div', { class: 'cw-wx-day' },
                        h('small', { text: hhmm }),
                        ic(x.icon || WX_ICON(x.code)),
                        h('b', { text: `${Math.round(x.temp)}°` }),
                        (x.rainProb || x.pop) ? h('em', { text: `${x.rainProb ?? x.pop}%` }) : null
                    );
                }));
                body.replaceChildren(strip);
            })
            .catch(e => { if (box.isConnected) body.replaceChildren(errorRow(e?.message, () => load(true))); });
    };
    load(false);
    return box;
}

function buildAirQuality(w) {
    const city = cityAttr(w);
    const { box, body } = widgetShell('cw-aqi', { icon: 'air', title: `Luftqualität · ${city}`, meta: 'EU-AQI Live' });
    const load = (force = false) => {
        body.replaceChildren(loadingRow('Lade Luftwerte …'));
        liveApi(`/weather?city=${encodeURIComponent(city)}`, { force })
            .then(d => {
                if (!box.isConnected) return;
                const a = d.air || {};
                const aqi = Number(a.aqi ?? 25);
                const rating = aqi <= 20 ? ['Sehr gut', 'green'] : aqi <= 40 ? ['Gut', 'green'] : aqi <= 60 ? ['Mäßig', 'yellow'] : aqi <= 80 ? ['Schlecht', 'orange'] : ['Sehr schlecht', 'red'];
                body.replaceChildren(
                    h('div', { class: 'cw-big-row' },
                        h('strong', { class: `cw-tone-${rating[1]}`, text: String(Math.round(aqi)) }),
                        h('div', {}, h('b', { text: rating[0] }), h('small', { text: `Europäischer Luftqualitätsindex · ${d.place?.name || city}` }))
                    ),
                    h('div', { class: 'cw-kv-strip' },
                        h('div', {}, h('b', { text: `${fmtDe(a.pm25, 1)} µg/m³` }), h('span', { text: 'PM2.5' })),
                        h('div', {}, h('b', { text: `${fmtDe(a.pm10, 1)} µg/m³` }), h('span', { text: 'PM10' })),
                        h('div', {}, h('b', { text: `${fmtDe(a.ozone, 0)} µg/m³` }), h('span', { text: 'Ozon' })),
                        h('div', {}, h('b', { text: `${fmtDe(a.no2, 1)} µg/m³` }), h('span', { text: 'NO₂' }))
                    )
                );
            })
            .catch(e => { if (box.isConnected) body.replaceChildren(errorRow(e?.message, () => load(true))); });
    };
    load(false);
    return box;
}

function buildUvIndex(w) {
    const city = cityAttr(w);
    const { box, body } = widgetShell('cw-uv', { icon: 'wb_sunny', title: `UV-Index · ${city}`, meta: 'Live' });
    const load = (force = false) => {
        body.replaceChildren(loadingRow('Lade UV-Daten …'));
        liveApi(`/weather?city=${encodeURIComponent(city)}`, { force })
            .then(d => {
                if (!box.isConnected) return;
                const uv = Number(d.air?.uv ?? d.daily?.[0]?.uvMax ?? 0);
                const lvl = uv < 3 ? ['Niedrig · Kein Schutz nötig', 'green'] : uv < 6 ? ['Mäßig · Sonnenbrille & LSF 30', 'yellow'] : uv < 8 ? ['Hoch · Schatten 11–15 Uhr & LSF 50', 'orange'] : ['Sehr hoch · Direkte Sonne meiden', 'red'];
                body.replaceChildren(
                    h('div', { class: 'cw-big-row' },
                        h('strong', { class: `cw-tone-${lvl[1]}`, text: fmtDe(uv, 1) }),
                        h('div', {}, h('b', { text: lvl[0] }), h('small', { text: `Tagesmaximum: ${fmtDe(d.daily?.[0]?.uvMax, 1)} · ${d.place?.name || city}` }))
                    ),
                    h('div', { class: 'cw-uv-bar' }, h('i', { style: { left: `${Math.min(96, Math.round(uv / 11 * 100))}%` } }))
                );
            })
            .catch(e => { if (box.isConnected) body.replaceChildren(errorRow(e?.message, () => load(true))); });
    };
    load(false);
    return box;
}

function buildSunMoon(w) {
    const city = cityAttr(w);
    const { box, body } = widgetShell('cw-sun', { icon: 'wb_twilight', title: `Sonne & Mond · ${city}`, meta: 'Heute' });
    const load = (force = false) => {
        body.replaceChildren(loadingRow('Lade Sonnenzeiten …'));
        liveApi(`/weather?city=${encodeURIComponent(city)}`, { force })
            .then(d => {
                if (!box.isConnected) return;
                const t = d.daily?.[0] || {};
                const fmtHm = (v) => { const s = String(v || ''); return !s ? '–' : (s.includes('T') ? s.slice(11, 16) : s.slice(0, 5)); };
                const rise = fmtHm(t.sunrise);
                const set = fmtHm(t.sunset);
                const synodic = 29.53059;
                const days = ((Date.now() - Date.UTC(2000, 0, 6, 18, 14)) / 86400000) % synodic;
                const phase = days < 1.8 ? 'Neumond' : days < 7.4 ? 'Zunehmende Sichel' : days < 9.2 ? 'Erstes Viertel' : days < 14.8 ? 'Zunehmender Mond' : days < 16.6 ? 'Vollmond' : days < 22.1 ? 'Abnehmender Mond' : 'Letztes Viertel';
                body.replaceChildren(h('div', { class: 'cw-kv-strip' },
                    h('div', {}, h('b', { text: rise }), h('span', { text: 'Sonnenaufgang' })),
                    h('div', {}, h('b', { text: set }), h('span', { text: 'Sonnenuntergang' })),
                    h('div', {}, h('b', { text: phase }), h('span', { text: 'Mondphase' }))
                ));
            })
            .catch(e => { if (box.isConnected) body.replaceChildren(errorRow(e?.message, () => load(true))); });
    };
    load(false);
    return box;
}

function buildTides(w) {
    const rows = parseTable(w.body);
    const { box, body } = widgetShell('cw-tides', { icon: 'waves', title: `Gezeiten · ${w.attrs.location || 'Küste'}`, meta: 'Tide' });
    body.append(h('div', { class: 'cw-row-list' }, ...(rows.length ? rows : [['Hochwasser', '06:30', '+1,8 m'], ['Niedrigwasser', '12:45', '-0,1 m']]).map(r =>
        h('div', { class: 'cw-list-item static' },
            ic(String(r[0]).toLowerCase().includes('hoch') ? 'north' : 'south'),
            h('div', { class: 'cw-li-main' }, h('strong', { text: r[0] || '' }), h('small', { text: r[1] || '' })),
            r[2] ? h('b', { class: 'cw-num', text: r[2] }) : null
        )
    )));
    return box;
}

function buildEarthquake(w) {
    const min = w.attrs.min || '4.0';
    const { box, body } = widgetShell('cw-quake', { icon: 'public', title: 'Aktuelle Erdbeben weltweit', meta: `M ≥ ${min} · USGS Live` });
    const load = (force = false) => {
        body.replaceChildren(loadingRow('Lade USGS Erdbeben-Daten …'));
        liveApi(`/earthquakes?min=${encodeURIComponent(min)}`, { force })
            .then(d => {
                if (!box.isConnected) return;
                const items = d.items || [];
                if (!items.length) { body.replaceChildren(h('p', { class: 'cw-pro-desc', text: 'Keine aktuellen Beben über dieser Stärke.' })); return; }
                body.replaceChildren(h('div', { class: 'cw-row-list' }, ...items.slice(0, 8).map(q =>
                    h('button', { type: 'button', class: 'cw-list-item', onclick: () => q.url && openInSplitBrowser(q.url) },
                        h('span', { class: `cw-mag ${q.mag >= 6 ? 'high' : q.mag >= 5 ? 'mid' : ''}`, text: `M ${fmtDe(q.mag, 1)}` }),
                        h('div', { class: 'cw-li-main' },
                            h('strong', { text: q.place || 'Unbekannt' }),
                            h('small', { text: `${q.depthKm ? `Tiefe ${fmtDe(q.depthKm, 0)} km · ` : ''}${q.time ? new Date(q.time).toLocaleString('de-DE') : ''}` })
                        )
                    )
                )));
            })
            .catch(e => { if (box.isConnected) body.replaceChildren(errorRow(e?.message, () => load(true))); });
    };
    load(false);
    return box;
}

function buildWorldClock(w) {
    const zones = String(w.attrs.zones || parseLines(w.body).join(',') || 'Europe/Berlin,America/New_York,Asia/Tokyo,Europe/London').split(',').map(s => s.trim()).filter(Boolean).slice(0, 6);
    const { box, body } = widgetShell('cw-clock', { icon: 'schedule', title: w.attrs.title || 'Weltuhr', meta: 'Echtzeit' });
    const grid = h('div', { class: 'cw-clock-grid' });
    const cells = zones.map(tz => {
        const city = tz.split('/').pop().replace(/_/g, ' ');
        const tm = h('b', { class: 'cw-num' });
        const dt = h('small');
        grid.append(h('div', { class: 'cw-clock-cell' }, h('span', { text: city }), tm, dt));
        return { tz, tm, dt };
    });
    const tick = () => {
        if (!box.isConnected) return;
        const now = new Date();
        for (const c of cells) {
            try {
                c.tm.textContent = now.toLocaleTimeString('de-DE', { timeZone: c.tz, hour: '2-digit', minute: '2-digit', second: '2-digit' });
                c.dt.textContent = now.toLocaleDateString('de-DE', { timeZone: c.tz, weekday: 'short', day: '2-digit', month: '2-digit' });
            } catch (_) { c.tm.textContent = '--:--'; }
        }
    };
    body.append(grid);
    tick();
    const iv = setInterval(() => { if (!box.isConnected) clearInterval(iv); else tick(); }, 1000);
    return box;
}

function buildTimezoneConvert(w) {
    const fromTz = w.attrs.from || 'Europe/Berlin';
    const toTz = w.attrs.to || 'America/New_York';
    const { box, body } = widgetShell('cw-tz', { icon: 'update', title: 'Zeitzonen-Umrechner', meta: `${fromTz.split('/').pop()} ↔ ${toTz.split('/').pop()}` });
    const tIn = h('input', { type: 'time', class: 'cd-input', value: w.attrs.time || '15:00' });
    const out = h('div', { class: 'cw-tz-out' });
    const calc = () => {
        const [hh, mm] = (tIn.value || '12:00').split(':').map(Number);
        const d = new Date(); d.setHours(hh || 0, mm || 0, 0, 0);
        try {
            const a = d.toLocaleTimeString('de-DE', { timeZone: fromTz, hour: '2-digit', minute: '2-digit' });
            const b = d.toLocaleTimeString('de-DE', { timeZone: toTz, hour: '2-digit', minute: '2-digit' });
            out.replaceChildren(h('b', { text: `${fromTz.split('/').pop()}: ${a}` }), ic('arrow_forward'), h('b', { text: `${toTz.split('/').pop()}: ${b}` }));
        } catch (_) { out.textContent = 'Zeitzone nicht unterstützt'; }
    };
    tIn.addEventListener('input', calc);
    body.append(h('div', { class: 'cw-inline-form' }, tIn, out));
    calc();
    return box;
}

function buildFlightStatus(w) {
    const kv = parseKV(w.body);
    const { box, body } = widgetShell('cw-flight', { icon: 'flight', title: `Flug ${w.attrs.code || kv.flug || 'LH400'}`, meta: w.attrs.status || kv.status || 'Planmäßig' });
    body.append(h('div', { class: 'cw-kv-strip' },
        h('div', {}, h('b', { text: w.attrs.from || kv.von || 'FRA' }), h('span', { text: `Abflug ${kv.abflug || '–'}` })),
        h('div', {}, h('b', { text: w.attrs.to || kv.nach || 'JFK' }), h('span', { text: `Ankunft ${kv.ankunft || '–'}` })),
        h('div', {}, h('b', { text: w.attrs.gate || kv.gate || '–' }), h('span', { text: 'Gate' }))
    ));
    return box;
}

// ===================== 2. FINANZEN & KRYPTO (10) =====================

function buildStock(w) {
    const sym = (w.attrs.symbol || w.attrs.ticker || parseLines(w.body)[0] || 'AAPL').toUpperCase();
    const { box, body } = widgetShell('cw-fin', { icon: 'candlestick_chart', title: sym, meta: 'Live-Kurs' });
    const load = (force = false) => {
        body.replaceChildren(loadingRow(`Lade Aktienkurs ${sym} …`));
        liveApi(`/stock?symbol=${encodeURIComponent(sym)}`, { force })
            .then(d => {
                if (!box.isConnected) return;
                const pos = (d.changePct ?? 0) >= 0;
                body.replaceChildren(
                    h('div', { class: 'cw-fin-row' },
                        h('div', {},
                            h('div', { class: 'cw-fin-price' }, h('strong', { text: `${fmtDe(d.price, 2)} ${d.currency || 'USD'}` }), h('span', { class: pos ? 'cw-pos' : 'cw-neg', text: `${pos ? '+' : ''}${fmtDe(d.changePct, 2)} %` })),
                            h('small', { text: `${d.name || sym} · ${d.exchange || ''}` })
                        ),
                        miniSpark(d.spark, pos)
                    ),
                    h('div', { class: 'cw-kv-strip' },
                        h('div', {}, h('b', { text: fmtDe(d.high, 2) }), h('span', { text: 'Tageshoch' })),
                        h('div', {}, h('b', { text: fmtDe(d.low, 2) }), h('span', { text: 'Tagestief' })),
                        h('div', {}, h('b', { text: fmtDe(d.prevClose, 2) }), h('span', { text: 'Vortag' }))
                    )
                );
            })
            .catch(e => { if (box.isConnected) body.replaceChildren(errorRow(e?.message, () => load(true))); });
    };
    load(false);
    return box;
}

function buildCrypto(w) {
    const coin = (w.attrs.coin || w.attrs.id || parseLines(w.body)[0] || 'bitcoin').toLowerCase();
    const { box, body } = widgetShell('cw-fin', { icon: 'currency_bitcoin', title: coin.toUpperCase(), meta: 'Krypto Live' });
    const load = (force = false) => {
        body.replaceChildren(loadingRow(`Lade Krypto-Kurs für ${coin} …`));
        liveApi(`/crypto?coin=${encodeURIComponent(coin)}`, { force })
            .then(d => {
                if (!box.isConnected) return;
                const pos = (d.change24h ?? 0) >= 0;
                body.replaceChildren(
                    h('div', { class: 'cw-fin-row' },
                        h('div', {},
                            h('div', { class: 'cw-fin-price' },
                                h('strong', { text: d.eur != null ? `${fmtDe(d.eur, d.eur < 1 ? 4 : 2)} €` : `$${fmtDe(d.usd, 2)}` }),
                                h('span', { class: pos ? 'cw-pos' : 'cw-neg', text: `${pos ? '+' : ''}${fmtDe(d.change24h, 2)} % (24h)` })
                            ),
                            d.name ? h('small', { text: `${d.name}${d.symbol ? ' (' + d.symbol + ')' : ''}` }) : null
                        ),
                        miniSpark(d.sparkline, pos)
                    ),
                    h('div', { class: 'cw-kv-strip' },
                        d.usd != null ? h('div', {}, h('b', { text: `$${fmtDe(d.usd, d.usd < 1 ? 4 : 2)}` }), h('span', { text: 'USD' })) : null,
                        d.marketCapEur ? h('div', {}, h('b', { text: `${fmtDe(d.marketCapEur / 1e9, 1)} Mrd. €` }), h('span', { text: 'Marktkap.' })) : null,
                        d.high24h != null ? h('div', {}, h('b', { text: `${fmtDe(d.high24h, 0)} €` }), h('span', { text: '24h Hoch' })) : null
                    )
                );
            })
            .catch(e => { if (box.isConnected) body.replaceChildren(errorRow(e?.message, () => load(true))); });
    };
    load(false);
    return box;
}

function buildCurrency(w) {
    const fromInit = (w.attrs.from || 'EUR').toUpperCase();
    const toInit = (w.attrs.to || 'USD').toUpperCase();
    const amtInit = parseFloat(w.attrs.amount || '100') || 100;
    const { box, body } = widgetShell('cw-cur', { icon: 'currency_exchange', title: 'Währungsrechner', meta: 'EZB Live' });
    const curList = ['EUR', 'USD', 'GBP', 'CHF', 'JPY', 'CAD', 'AUD', 'PLN', 'TRY', 'SEK', 'NOK', 'DKK'];
    const aIn = h('input', { type: 'number', class: 'cd-input cw-cur-in', value: String(amtInit), step: 'any' });
    const fSel = h('select', { class: 'cd-input' }, ...curList.map(c => h('option', { value: c, text: c, ...(c === fromInit ? { selected: true } : {}) })));
    const tSel = h('select', { class: 'cd-input' }, ...curList.map(c => h('option', { value: c, text: c, ...(c === toInit ? { selected: true } : {}) })));
    const resEl = h('div', { class: 'cw-cur-res', text: 'Lade Wechselkurs …' });
    const update = async (force = false) => {
        try {
            const d = await liveApi(`/currency?from=${fSel.value}&to=${tSel.value}&amount=${encodeURIComponent(aIn.value || 1)}`, { force });
            if (!box.isConnected) return;
            resEl.replaceChildren(
                h('strong', { text: `${fmtDe(d.converted, 2)} ${d.to}` }),
                h('small', { text: `1 ${d.from} = ${fmtDe(d.rate, 4)} ${d.to}${d.date ? ' · Stand ' + d.date : ''}` })
            );
        } catch (e) {
            if (box.isConnected) resEl.replaceChildren(errorRow(e?.message, () => update(true)));
        }
    };
    const swap = h('button', { type: 'button', class: 'cw-mini-btn', title: 'Tauschen', onclick: () => { const tmp = fSel.value; fSel.value = tSel.value; tSel.value = tmp; update(false); } }, ic('swap_horiz'));
    aIn.addEventListener('input', () => update(false)); fSel.addEventListener('change', () => update(false)); tSel.addEventListener('change', () => update(false));
    body.append(h('div', { class: 'cw-inline-form' }, aIn, fSel, swap, tSel), resEl);
    update(false);
    return box;
}

function buildPortfolio(w) {
    const rows = parseTable(w.body);
    const { box, body } = widgetShell('cw-port', { icon: 'pie_chart', title: w.attrs.title || 'Portfolio', meta: `${rows.length} Positionen` });
    body.append(h('div', { class: 'cw-row-list' }, ...rows.map(r => {
        const neg = String(r[2] || '').trim().startsWith('-');
        return h('div', { class: 'cw-list-item static' },
            h('div', { class: 'cw-li-main' }, h('strong', { text: r[0] || '' })),
            h('span', { class: 'cw-num', text: r[1] || '' }),
            r[2] ? h('span', { class: neg ? 'cw-neg' : 'cw-pos', text: r[2] }) : null
        );
    })));
    return box;
}

function buildBudget(w) {
    const rows = parseTable(w.body);
    let inc = 0, exp = 0;
    const items = rows.map(r => {
        const isInc = /einnahm|income|gehalt|\+/i.test(r[0] || '');
        const val = parseFloat(String(r[2] || r[1] || '0').replace(',', '.')) || 0;
        if (isInc) inc += val; else exp += val;
        return { isInc, label: r.length >= 3 ? r[1] : r[0], val };
    });
    const bal = inc - exp;
    const { box, body } = widgetShell('cw-budget', { icon: 'account_balance_wallet', title: w.attrs.title || 'Budget', meta: `Rest: ${fmtDe(bal, 0)} €` });
    body.append(
        h('div', { class: 'cw-kv-strip' },
            h('div', {}, h('b', { class: 'cw-pos', text: `+${fmtDe(inc, 0)} €` }), h('span', { text: 'Einnahmen' })),
            h('div', {}, h('b', { class: 'cw-neg', text: `-${fmtDe(exp, 0)} €` }), h('span', { text: 'Ausgaben' })),
            h('div', {}, h('b', { text: `${fmtDe(bal, 0)} €` }), h('span', { text: inc > 0 ? `Sparquote ${Math.round(bal / inc * 100)} %` : 'Saldo' }))
        ),
        h('div', { class: 'cw-row-list' }, ...items.map(it =>
            h('div', { class: 'cw-list-item static' },
                h('span', { class: 'cw-li-main', text: it.label }),
                h('b', { class: `cw-num ${it.isInc ? 'cw-pos' : 'cw-neg'}`, text: `${it.isInc ? '+' : '-'}${fmtDe(it.val, 2)} €` })
            )
        ))
    );
    return box;
}

function buildInvoice(w) {
    const rows = parseTable(w.body);
    const taxPct = parseFloat(w.attrs.tax || '19') || 0;
    let net = 0;
    const trs = rows.map(r => {
        const qty = parseFloat(String(r[1] || '1').replace(',', '.')) || 1;
        const unit = parseFloat(String(r[2] || '0').replace(',', '.')) || 0;
        const sum = qty * unit; net += sum;
        return h('tr', {}, h('td', { text: r[0] || '' }), h('td', { class: 'cw-num', text: fmtDe(qty, 2) }), h('td', { class: 'cw-num', text: `${fmtDe(unit, 2)} €` }), h('td', { class: 'cw-num', text: `${fmtDe(sum, 2)} €` }));
    });
    const tax = net * taxPct / 100;
    const { box, body } = widgetShell('cw-inv', { icon: 'receipt_long', title: w.attrs.title || 'Rechnung', meta: `${fmtDe(net + tax, 2)} €` });
    body.append(
        h('table', { class: 'cw-table' },
            h('thead', {}, h('tr', {}, h('th', { text: 'Position' }), h('th', { text: 'Menge' }), h('th', { text: 'Einzel' }), h('th', { text: 'Summe' }))),
            h('tbody', {}, ...trs)
        ),
        h('div', { class: 'cw-inv-tot' },
            h('span', { text: `Netto: ${fmtDe(net, 2)} € · MwSt. (${taxPct}%): ${fmtDe(tax, 2)} €` }),
            h('strong', { text: `Gesamt: ${fmtDe(net + tax, 2)} €` })
        )
    );
    return box;
}

function buildPricing(w) {
    const rows = parseTable(w.body);
    const { box, body } = widgetShell('cw-pricing', { icon: 'sell', title: w.attrs.title || 'Tarif-Vergleich' });
    body.append(h('div', { class: 'cw-price-grid' }, ...rows.map(r =>
        h('div', { class: 'cw-price-col' + (/empfohlen|featured|best/i.test(r[3] || '') ? ' featured' : '') },
            h('strong', { text: r[0] || '' }),
            h('div', { class: 'cw-price-val', text: r[1] || '' }),
            h('p', { class: 'cw-pro-desc', text: r[2] || '' })
        )
    )));
    return box;
}

function buildRoiCalc(w) {
    const { box, body } = widgetShell('cw-calc', { icon: 'calculate', title: 'ROI-Rechner', meta: 'Interaktiv' });
    const inv = h('input', { type: 'number', class: 'cd-input', value: w.attrs.invest || '1000' });
    const ret = h('input', { type: 'number', class: 'cd-input', value: w.attrs.return || '1450' });
    const out = h('div', { class: 'cw-kv-strip' });
    const calc = () => {
        const a = parseFloat(inv.value) || 0, b = parseFloat(ret.value) || 0;
        const profit = b - a, roi = a ? (profit / a * 100) : 0;
        out.replaceChildren(
            h('div', {}, h('b', { class: profit >= 0 ? 'cw-pos' : 'cw-neg', text: `${profit >= 0 ? '+' : ''}${fmtDe(profit, 2)} €` }), h('span', { text: 'Gewinn' })),
            h('div', {}, h('b', { class: roi >= 0 ? 'cw-pos' : 'cw-neg', text: `${roi >= 0 ? '+' : ''}${fmtDe(roi, 1)} %` }), h('span', { text: 'ROI' }))
        );
    };
    inv.addEventListener('input', calc); ret.addEventListener('input', calc);
    body.append(h('div', { class: 'cw-form-grid' }, h('label', {}, 'Investition (€)', inv), h('label', {}, 'Rückfluss (€)', ret)), out);
    calc();
    return box;
}

function buildLoanCalc(w) {
    const { box, body } = widgetShell('cw-calc', { icon: 'real_estate_agent', title: 'Kreditrechner', meta: 'Annuität' });
    const amt = h('input', { type: 'number', class: 'cd-input', value: w.attrs.amount || '20000' });
    const rate = h('input', { type: 'number', class: 'cd-input', value: w.attrs.rate || '4.5', step: '0.1' });
    const yrs = h('input', { type: 'number', class: 'cd-input', value: w.attrs.years || '5' });
    const out = h('div', { class: 'cw-kv-strip' });
    const calc = () => {
        const P = Math.max(0, parseFloat(amt.value) || 0);
        const r = (parseFloat(rate.value) || 0) / 100 / 12;
        const n = Math.max(1, Math.round((parseFloat(yrs.value) || 1) * 12));
        const monthly = r > 0 ? P * (r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1) : P / n;
        const total = monthly * n;
        out.replaceChildren(
            h('div', {}, h('b', { text: `${fmtDe(monthly, 2)} €` }), h('span', { text: 'Monatsrate' })),
            h('div', {}, h('b', { text: `${fmtDe(total - P, 0)} €` }), h('span', { text: 'Zinsen gesamt' })),
            h('div', {}, h('b', { text: `${fmtDe(total, 0)} €` }), h('span', { text: 'Gesamtbetrag' }))
        );
    };
    [amt, rate, yrs].forEach(i => i.addEventListener('input', calc));
    body.append(h('div', { class: 'cw-form-grid' }, h('label', {}, 'Betrag (€)', amt), h('label', {}, 'Zins (% p.a.)', rate), h('label', {}, 'Laufzeit (J.)', yrs)), out);
    calc();
    return box;
}

function buildCompoundCalc(w) {
    const { box, body } = widgetShell('cw-calc', { icon: 'savings', title: 'Zinseszins-Rechner', meta: 'Interaktiv' });
    const sIn = h('input', { type: 'number', class: 'cd-input', value: w.attrs.start || '1000' });
    const mIn = h('input', { type: 'number', class: 'cd-input', value: w.attrs.monthly || '150' });
    const rIn = h('input', { type: 'number', class: 'cd-input', value: w.attrs.rate || '7', step: '0.5' });
    const yIn = h('input', { type: 'number', class: 'cd-input', value: w.attrs.years || '15' });
    const out = h('div', { class: 'cw-kv-strip' });
    const sparkHost = h('div', { class: 'cw-spark-host' });
    const calc = () => {
        const start = Math.max(0, parseFloat(sIn.value) || 0);
        const monthly = Math.max(0, parseFloat(mIn.value) || 0);
        const r = (parseFloat(rIn.value) || 0) / 100 / 12;
        const yrs = Math.max(1, Math.min(60, Math.round(parseFloat(yIn.value) || 10)));
        let bal = start; const pts = [bal];
        for (let y = 1; y <= yrs; y++) {
            for (let m = 0; m < 12; m++) bal = bal * (1 + r) + monthly;
            pts.push(bal);
        }
        const paid = start + monthly * 12 * yrs;
        out.replaceChildren(
            h('div', {}, h('b', { class: 'cw-pos', text: `${fmtDe(bal, 0)} €` }), h('span', { text: 'Endkapital' })),
            h('div', {}, h('b', { text: `${fmtDe(paid, 0)} €` }), h('span', { text: 'Eingezahlt' })),
            h('div', {}, h('b', { class: 'cw-pos', text: `+${fmtDe(bal - paid, 0)} €` }), h('span', { text: 'Zinsgewinn' }))
        );
        sparkHost.replaceChildren(miniSpark(pts, true) || '');
    };
    [sIn, mIn, rIn, yIn].forEach(i => i.addEventListener('input', calc));
    body.append(h('div', { class: 'cw-form-grid' }, h('label', {}, 'Start (€)', sIn), h('label', {}, 'Monatl. (€)', mIn), h('label', {}, 'Rendite (%)', rIn), h('label', {}, 'Jahre', yIn)), out, sparkHost);
    calc();
    return box;
}

// ===================== 3. SUCHE, WEB & MEDIEN (12) =====================

function buildSearchResults(w) {
    let payload = null;
    try { if (w.body && w.body.trim().startsWith('{')) payload = JSON.parse(w.body.trim()); } catch (_) {}
    const q = payload?.q || w.attrs.q || w.attrs.query || parseLines(w.body)[0] || '';
    const { box, body } = widgetShell('cw-sr', {
        icon: 'travel_explore',
        title: q ? `Websuche · „${q}“` : 'Web-Suchergebnisse',
        meta: payload?.via || 'Live-Suche',
        actions: q ? [h('button', { type: 'button', class: 'cw-mini-btn', onclick: () => openInSplitBrowser('', q) }, ic('public'), ' Im Browser')] : []
    });

    const renderData = (d) => {
        const results = (d.results || []).filter(r => !r.summary);
        const images = d.images || [];
        const news = d.news || [];
        const parts = [];
        if (images.length) {
            parts.push(h('div', { class: 'cw-img-strip' }, ...images.slice(0, 6).map(im =>
                h('button', { type: 'button', class: 'cw-img-thumb', title: im.title || '', onclick: () => openInSplitBrowser(im.sourceUrl || im.url) },
                    h('img', { src: im.thumb || im.url, alt: im.title || '', loading: 'lazy', referrerpolicy: 'no-referrer' })
                )
            )));
        }
        if (results.length) {
            parts.push(h('div', { class: 'cw-sr-cards' }, ...results.slice(0, 6).map((r, idx) =>
                h('button', { type: 'button', class: 'cw-sr-item', onclick: () => openInSplitBrowser(r.url) },
                    h('div', { class: 'cw-sr-head' },
                        h('span', { class: 'cw-sr-n', text: String(r.n || idx + 1) }),
                        h('small', { text: r.domain || '' })
                    ),
                    h('strong', { text: r.title || r.url }),
                    r.snippet ? h('p', { text: r.snippet.slice(0, 140) }) : null
                )
            )));
        }
        if (news.length) {
            parts.push(h('div', { class: 'cw-row-list' }, ...news.slice(0, 3).map(n =>
                h('button', { type: 'button', class: 'cw-list-item', onclick: () => openInSplitBrowser(n.url) },
                    ic('newspaper'),
                    h('div', { class: 'cw-li-main' }, h('strong', { text: n.title }), h('small', { text: [n.source, n.date].filter(Boolean).join(' · ') }))
                )
            )));
        }
        body.replaceChildren(...(parts.length ? parts : [h('p', { class: 'cw-pro-desc', text: 'Keine Ergebnisse gefunden.' })]));
    };

    if (payload) { renderData(payload); return box; }
    if (!q) return null;
    const load = () => {
        body.replaceChildren(loadingRow(`Suche im Web nach „${q}“ …`));
        searchWithRetry({ q, read: false, n: 6, rich: true })
            .then(d => { if (box.isConnected) renderData(d); })
            .catch(e => { if (box.isConnected) body.replaceChildren(errorRow(e?.message, load)); });
    };
    load();
    return box;
}

function buildNewsFeed(w) {
    const q = w.attrs.q || w.attrs.topic || parseLines(w.body)[0] || 'Aktuelle Nachrichten';
    const { box, body } = widgetShell('cw-news', { icon: 'newspaper', title: `News · ${q}`, meta: 'Live' });
    const load = () => {
        body.replaceChildren(loadingRow(`Lade Nachrichten zu „${q}“ …`));
        searchWithRetry({ q, read: false, n: 6, rich: true })
            .then(d => {
                if (!box.isConnected) return;
                const list = (d.news && d.news.length) ? d.news : (d.results || []).filter(r => !r.summary);
                if (!list.length) { body.replaceChildren(h('p', { class: 'cw-pro-desc', text: 'Keine aktuellen Meldungen gefunden.' })); return; }
                body.replaceChildren(h('div', { class: 'cw-row-list' }, ...list.slice(0, 6).map(n =>
                    h('button', { type: 'button', class: 'cw-list-item', onclick: () => openInSplitBrowser(n.url) },
                        ic('article'),
                        h('div', { class: 'cw-li-main' }, h('strong', { text: n.title }), h('small', { text: [n.source || n.domain, n.date].filter(Boolean).join(' · ') }))
                    )
                )));
            })
            .catch(e => { if (box.isConnected) body.replaceChildren(errorRow(e?.message, load)); });
    };
    load();
    return box;
}

function buildImageGallery(w) {
    const q = w.attrs.q || '';
    const manual = parseTable(w.body).map(r => ({ url: safeHttpUrl(r[0]), title: r[1] || '' })).filter(x => x.url);
    const { box, body } = widgetShell('cw-gal', { icon: 'photo_library', title: w.attrs.title || (q ? `Bilder · ${q}` : 'Bildergalerie'), meta: 'Galerie' });
    const show = (imgs) => {
        if (!imgs.length) { body.replaceChildren(h('p', { class: 'cw-pro-desc', text: 'Keine Bilder gefunden.' })); return; }
        body.replaceChildren(h('div', { class: 'cw-img-grid' }, ...imgs.slice(0, 8).map(im =>
            h('button', { type: 'button', class: 'cw-img-card', onclick: () => openInSplitBrowser(im.sourceUrl || im.url) },
                h('img', { src: im.thumb || im.url, alt: im.title || '', loading: 'lazy', referrerpolicy: 'no-referrer' }),
                im.title ? h('span', { text: im.title.slice(0, 48) }) : null
            )
        )));
    };
    if (manual.length) { show(manual); return box; }
    if (!q) return null;
    const load = () => {
        body.replaceChildren(loadingRow('Lade Bilder …'));
        searchWithRetry({ q, read: false, n: 4, rich: true })
            .then(d => { if (box.isConnected) show(d.images || []); })
            .catch(e => { if (box.isConnected) body.replaceChildren(errorRow(e?.message, load)); });
    };
    load();
    return box;
}

function buildMediaCard(w, { icon, kindLabel, primary, sub, url }) {
    const safe = safeHttpUrl(url || w.attrs.url);
    const { box, body } = widgetShell('cw-media', {
        icon,
        title: primary || kindLabel,
        meta: sub || kindLabel,
        actions: safe ? [h('button', { type: 'button', class: 'cw-mini-btn', onclick: () => openInSplitBrowser(safe) }, ic('open_in_browser'), ' Öffnen')] : []
    });
    if (w.body && w.body.trim()) body.append(h('p', { class: 'cw-pro-desc', text: w.body.trim() }));
    return box;
}

function buildYouTube(w) {
    const rawTarget = w.attrs.id || w.attrs.v || w.attrs.url || w.attrs.src || parseLines(w.body)[0] || '';
    const directId = extractYouTubeId(rawTarget);
    const q = String(w.attrs.q || w.attrs.query || w.attrs.search || (!directId && !safeHttpUrl(rawTarget) ? rawTarget : '')).trim();
    const startSec = Math.max(0, parseInt(w.attrs.start || w.attrs.t || '0', 10) || 0);
    if (!directId && !q) return null;

    const initialTitle = w.attrs.title || (q ? `YouTube · ${q}` : 'YouTube-Video');
    const initialSub = [w.attrs.channel, w.attrs.duration].filter(Boolean).join(' · ') || 'YouTube';
    const { box, head, body } = widgetShell('cw-yt', { icon: 'smart_display', title: initialTitle, meta: initialSub });

    const titleEl = head.querySelector('.cw-pro-title strong');
    const metaEl = head.querySelector('.cw-pro-meta');
    const headRight = head.querySelector('.cw-pro-head-r');
    let activeCtrl = null;

    const updateActions = (watchUrl, ctrl = null) => {
        if (!headRight) return;
        headRight.querySelectorAll('.cw-yt-act').forEach(el => el.remove());
        if (ctrl) {
            const miniBtn = h('button', {
                type: 'button',
                class: 'cw-mini-btn cw-yt-act',
                title: 'Im schwebenden Mini-Player öffnen',
                onclick: () => ctrl.sendToMini('mini')
            }, ic('picture_in_picture_alt'), ' Mini-Player');
            const bgBtn = h('button', {
                type: 'button',
                class: 'cw-mini-btn cw-yt-act',
                title: 'Im Hintergrund abspielen (nur Ton, kein Video auf dem Bildschirm)',
                onclick: () => ctrl.sendToMini('background')
            }, ic('headphones'), ' Hintergrund');
            headRight.append(miniBtn, bgBtn);
        }
        if (!watchUrl) return;
        const ext = h('a', { class: 'cw-mini-btn cw-yt-act', href: watchUrl, target: '_blank', rel: 'noopener noreferrer' }, ic('open_in_new'), ' YouTube');
        const br = h('button', { type: 'button', class: 'cw-mini-btn cw-yt-act', onclick: () => openInSplitBrowser(watchUrl) }, ic('open_in_browser'), ' Browser');
        headRight.append(ext, br);
    };

    const noteText = (() => {
        const b = String(w.body || '').trim();
        if (!b || b === rawTarget || extractYouTubeId(b)) return '';
        return b;
    })();

    const renderPlayer = (video, list = []) => {
        if (!video || !extractYouTubeId(video.id)) return;
        const vid = extractYouTubeId(video.id);
        const watchUrl = `https://www.youtube.com/watch?v=${vid}${startSec ? `&t=${startSec}s` : ''}`;
        const origin = typeof location !== 'undefined' && /^https?:/i.test(location.origin) ? location.origin : '';
        const embedUrl = buildYouTubeEmbedUrl(vid, { startSec, origin }) || `https://www.youtube-nocookie.com/embed/${vid}?rel=0&enablejsapi=1&playsinline=1${startSec ? `&start=${startSec}` : ''}`;

        box.dataset.ytId = vid;
        const displayTitle = video.title || w.attrs.title || 'YouTube-Video';
        const displayChannel = video.channel || w.attrs.channel || '';
        const displaySub = [displayChannel, video.duration || w.attrs.duration].filter(Boolean).join(' · ') || 'YouTube';
        if (titleEl) titleEl.textContent = displayTitle;
        if (metaEl) metaEl.textContent = displaySub;

        const frame = h('iframe', {
            class: 'cw-yt-frame',
            src: embedUrl,
            title: displayTitle,
            loading: 'lazy',
            allow: 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share',
            allowfullscreen: true,
            referrerpolicy: 'strict-origin-when-cross-origin'
        });
        const wrap = h('div', { class: 'cw-yt-wrap' }, frame);

        const nodes = [wrap];
        if (noteText) nodes.push(h('p', { class: 'cw-pro-desc', text: noteText }));

        if (list.length > 1) {
            const picks = h('div', { class: 'cw-yt-picks' }, ...list.slice(0, 4).map(item =>
                h('button', {
                    type: 'button',
                    class: 'cw-yt-pick' + (item.id === vid ? ' active' : ''),
                    onclick: () => renderPlayer(item, list)
                },
                    item.thumb ? h('img', { src: item.thumb, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : null,
                    h('span', { class: 'cw-yt-pick-copy' },
                        h('b', { text: item.title || 'Video' }),
                        item.channel || item.duration ? h('small', { text: [item.channel, item.duration].filter(Boolean).join(' · ') }) : null
                    )
                )
            ));
            nodes.push(picks);
        }

        body.replaceChildren(...nodes);
        activeCtrl = registerChatYouTube(box, frame, {
            vid,
            title: displayTitle,
            channel: displayChannel || 'YouTube',
            watchUrl,
            startSec
        });
        updateActions(watchUrl, activeCtrl);
    };

    if (directId) {
        renderPlayer({ id: directId, title: w.attrs.title || '', channel: w.attrs.channel || '', duration: w.attrs.duration || '' });
        if (!w.attrs.title) {
            liveApi(`/youtube?id=${encodeURIComponent(directId)}`)
                .then(d => {
                    if (!box.isConnected || !d?.video) return;
                    if (d.video.title && titleEl) titleEl.textContent = d.video.title;
                    const sub = [d.video.channel || w.attrs.channel, w.attrs.duration].filter(Boolean).join(' · ');
                    if (sub && metaEl) metaEl.textContent = sub;
                    activeCtrl?.updateMeta({
                        title: d.video.title || '',
                        channel: d.video.channel || w.attrs.channel || ''
                    });
                })
                .catch(() => {});
        }
        return box;
    }

    const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
    updateActions(searchUrl);
    const load = (force = false) => {
        body.replaceChildren(loadingRow(`Suche YouTube-Video zu „${q}“ …`));
        liveApi(`/youtube?q=${encodeURIComponent(q)}`, { force })
            .then(d => {
                if (!box.isConnected) return;
                const list = Array.isArray(d?.videos) && d.videos.length ? d.videos : (d?.video ? [d.video] : []);
                if (!list.length) {
                    body.replaceChildren(errorRow('Kein passendes YouTube-Video gefunden.', () => load(true)));
                    return;
                }
                renderPlayer(list[0], list);
            })
            .catch(e => {
                if (!box.isConnected) return;
                body.replaceChildren(errorRow(e?.message || 'YouTube-Video konnte nicht geladen werden.', () => load(true)));
            });
    };
    load(false);
    return box;
}

function buildVideoCard(w) {
    if (extractYouTubeId(w.attrs.id || w.attrs.v || w.attrs.url || w.attrs.src || w.body) || ((w.attrs.q || w.attrs.query) && !safeHttpUrl(w.attrs.url))) {
        const yt = buildYouTube(w);
        if (yt) return yt;
    }
    return buildMediaCard(w, { icon: 'smart_display', kindLabel: 'Video', primary: w.attrs.title || 'Video', sub: [w.attrs.channel, w.attrs.duration].filter(Boolean).join(' · ') });
}
const buildPodcastCard = (w) => buildMediaCard(w, { icon: 'podcasts', kindLabel: 'Podcast', primary: w.attrs.title || 'Episode', sub: [w.attrs.show, w.attrs.duration].filter(Boolean).join(' · ') });
const buildMusicTrack = (w) => buildMediaCard(w, { icon: 'album', kindLabel: 'Song', primary: w.attrs.title || 'Titel', sub: [w.attrs.artist, w.attrs.album, w.attrs.duration, w.attrs.year].filter(Boolean).join(' · ') });
const buildBookCard = (w) => buildMediaCard(w, { icon: 'menu_book', kindLabel: 'Buch', primary: w.attrs.title || 'Buch', sub: [w.attrs.author, w.attrs.year, w.attrs.rating ? `★ ${w.attrs.rating}` : '', w.attrs.pages ? `${w.attrs.pages} S.` : ''].filter(Boolean).join(' · ') });
const buildMovieCard = (w) => buildMediaCard(w, { icon: 'movie', kindLabel: 'Film / Serie', primary: w.attrs.title || 'Film', sub: [w.attrs.year, w.attrs.rating ? `★ ${w.attrs.rating}` : '', w.attrs.runtime, w.attrs.genre].filter(Boolean).join(' · ') });
const buildProductCard = (w) => buildMediaCard(w, { icon: 'shopping_bag', kindLabel: 'Produkt', primary: w.attrs.title || 'Produkt', sub: [w.attrs.price, w.attrs.rating ? `★ ${w.attrs.rating}` : '', w.attrs.store].filter(Boolean).join(' · ') });
const buildLinkCard = (w) => buildMediaCard(w, { icon: 'link', kindLabel: 'Link', primary: w.attrs.title || w.attrs.url || 'Webseite', sub: w.attrs.url ? (() => { try { return new URL(w.attrs.url).hostname.replace(/^www\./, ''); } catch (_) { return ''; } })() : '' });

function buildPriceCompare(w) {
    const rows = parseTable(w.body);
    const { box, body } = widgetShell('cw-pcomp', { icon: 'compare_arrows', title: w.attrs.title || 'Preisvergleich', meta: `${rows.length} Angebote` });
    body.append(h('div', { class: 'cw-row-list' }, ...rows.map((r, idx) => {
        const u = safeHttpUrl(r[3]);
        return h(u ? 'button' : 'div', { type: u ? 'button' : null, class: 'cw-list-item' + (u ? '' : ' static'), ...(u ? { onclick: () => openInSplitBrowser(u) } : {}) },
            h('div', { class: 'cw-li-main' }, h('strong', { text: r[0] || '' }), r[2] ? h('small', { text: r[2] }) : null),
            h('b', { class: `cw-num ${idx === 0 ? 'cw-pos' : ''}`, text: r[1] || '' })
        );
    })));
    return box;
}

function buildSocialPost(w) {
    const { box, body } = widgetShell('cw-social', {
        icon: 'forum',
        title: w.attrs.author || 'Beitrag',
        meta: [w.attrs.handle, w.attrs.platform].filter(Boolean).join(' · ')
    });
    body.append(
        h('p', { class: 'cw-pro-desc', text: w.body.trim() }),
        h('div', { class: 'cw-pro-meta', text: [w.attrs.likes ? `♥ ${w.attrs.likes}` : '', w.attrs.reposts ? `↻ ${w.attrs.reposts}` : ''].filter(Boolean).join(' · ') })
    );
    return box;
}

// ===================== 4. KARTEN, REISEN & ORTE (8) =====================

function buildMapCard(w) {
    const lat = parseFloat(w.attrs.lat || '52.52');
    const lon = parseFloat(w.attrs.lon || '13.405');
    const label = w.attrs.label || w.attrs.city || `${lat.toFixed(3)}, ${lon.toFixed(3)}`;
    const d = 0.04;
    const osm = `https://www.openstreetmap.org/export/embed.html?bbox=${lon - d},${lat - d},${lon + d},${lat + d}&layer=mapnik&marker=${lat},${lon}`;
    const full = `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=13/${lat}/${lon}`;
    const { box, body } = widgetShell('cw-map', {
        icon: 'map',
        title: `Karte · ${label}`,
        meta: `${lat.toFixed(3)}, ${lon.toFixed(3)}`,
        actions: [h('a', { class: 'cw-mini-btn', href: full, target: '_blank', rel: 'noopener noreferrer' }, ic('open_in_new'), ' OSM')]
    });
    body.append(h('iframe', { class: 'cw-map-frame', src: osm, title: label, loading: 'lazy', referrerpolicy: 'no-referrer' }));
    return box;
}

function buildRouteCard(w) {
    const stops = parseLines(w.body);
    const { box, body } = widgetShell('cw-route', {
        icon: 'directions',
        title: `${w.attrs.from || 'Start'} → ${w.attrs.to || 'Ziel'}`,
        meta: [w.attrs.distance, w.attrs.duration, w.attrs.mode].filter(Boolean).join(' · ')
    });
    if (stops.length) {
        body.append(h('ol', { class: 'cw-mini-ol' }, ...stops.map(s => h('li', { text: s }))));
    }
    return box;
}

const buildPlaceCard = (w) => buildMediaCard(w, { icon: 'location_on', kindLabel: 'Ort', primary: w.attrs.name || 'Ort', sub: [w.attrs.category, w.attrs.rating ? `★ ${w.attrs.rating}` : '', w.attrs.hours].filter(Boolean).join(' · ') });
const buildHotelCard = (w) => buildMediaCard(w, { icon: 'hotel', kindLabel: 'Unterkunft', primary: w.attrs.name || 'Hotel', sub: [w.attrs.price, w.attrs.rating ? `★ ${w.attrs.rating}` : '', w.attrs.location].filter(Boolean).join(' · ') });

function buildItinerary(w) {
    const rows = parseTable(w.body);
    const { box, body } = widgetShell('cw-itin', { icon: 'luggage', title: w.attrs.title || 'Reiseplan', meta: `${rows.length} Stationen` });
    body.append(h('div', { class: 'cw-row-list' }, ...rows.map(r =>
        h('div', { class: 'cw-list-item static' },
            h('span', { class: 'cw-sha', text: [r[0], r[1]].filter(Boolean).join(' ') }),
            h('div', { class: 'cw-li-main' }, h('strong', { text: r[2] || r[1] || r[0] || '' }))
        )
    )));
    return box;
}

function buildPackingList(w) {
    const items = parseLines(w.body).map(l => l.replace(/^[-*]\s*(\[[ xX]\]\s*)?/, ''));
    const done = new Set();
    const { box, body } = widgetShell('cw-check', { icon: 'backpack', title: w.attrs.title || 'Packliste', meta: `0 / ${items.length}` });
    const countEl = box.querySelector('.cw-pro-meta');
    const list = h('div', { class: 'cw-check-list' });
    items.forEach((it, idx) => {
        const cb = h('input', { type: 'checkbox' });
        const row = h('label', { class: 'cw-check-row' }, cb, h('span', { text: it }));
        cb.addEventListener('change', () => {
            if (cb.checked) done.add(idx); else done.delete(idx);
            row.classList.toggle('done', cb.checked);
            if (countEl) countEl.textContent = `${done.size} / ${items.length}`;
        });
        list.append(row);
    });
    body.append(list);
    return box;
}

function buildDistanceCalc(w) {
    const km = parseFloat(w.attrs.km || '500') || 500;
    const { box, body } = widgetShell('cw-dist', { icon: 'straighten', title: `${w.attrs.from || 'A'} ↔ ${w.attrs.to || 'B'}`, meta: `${fmtDe(km, 0)} km` });
    body.append(h('div', { class: 'cw-kv-strip' },
        h('div', {}, h('b', { text: `${fmtDe(km, 0)} km` }), h('span', { text: 'Entfernung' })),
        h('div', {}, h('b', { text: `${fmtDe(km / 100, 1)} h` }), h('span', { text: 'Auto (~100 km/h)' })),
        h('div', {}, h('b', { text: `${fmtDe(km / 800 + 0.5, 1)} h` }), h('span', { text: 'Flug (ca.)' }))
    ));
    return box;
}

function buildCountryCard(w) {
    const name = w.attrs.country || w.attrs.name || parseLines(w.body)[0] || 'Germany';
    const { box, body } = widgetShell('cw-country', { icon: 'flag', title: name, meta: 'Länder-Info Live' });
    const load = (force = false) => {
        body.replaceChildren(loadingRow(`Lade Daten zu ${name} …`));
        liveApi(`/country?name=${encodeURIComponent(name)}`, { force })
            .then(c => {
                if (!box.isConnected) return;
                body.replaceChildren(
                    h('div', { class: 'cw-prof-top' },
                        c.flag ? h('img', { class: 'cw-flag-img', src: c.flag, alt: '', referrerpolicy: 'no-referrer' }) : null,
                        h('div', {},
                            h('strong', { text: c.name }),
                            h('small', { text: [c.region, c.subregion].filter(Boolean).join(' · ') })
                        )
                    ),
                    h('div', { class: 'cw-kv-strip' },
                        h('div', {}, h('b', { text: c.capital || '–' }), h('span', { text: 'Hauptstadt' })),
                        h('div', {}, h('b', { text: fmtDe(c.population, 0) }), h('span', { text: 'Einwohner' })),
                        h('div', {}, h('b', { text: `${fmtDe(c.area, 0)} km²` }), h('span', { text: 'Fläche' })),
                        h('div', {}, h('b', { text: (c.currencies || []).join(', ') || '–' }), h('span', { text: 'Währung' }))
                    ),
                    c.languages?.length ? h('div', { class: 'cw-pro-meta', text: `Sprachen: ${c.languages.join(', ')}` }) : null
                );
            })
            .catch(e => { if (box.isConnected) body.replaceChildren(errorRow(e?.message, () => load(true))); });
    };
    load(false);
    return box;
}

registerWidgets({
    weather: buildWeather,
    weather_hourly: buildWeatherHourly,
    air_quality: buildAirQuality,
    uv_index: buildUvIndex,
    sun_moon: buildSunMoon,
    tides: buildTides,
    earthquake: buildEarthquake,
    world_clock: buildWorldClock,
    timezone_convert: buildTimezoneConvert,
    flight_status: buildFlightStatus,
    stock: buildStock,
    crypto: buildCrypto,
    currency: buildCurrency,
    portfolio: buildPortfolio,
    budget: buildBudget,
    invoice: buildInvoice,
    pricing: buildPricing,
    roi_calc: buildRoiCalc,
    loan_calc: buildLoanCalc,
    compound_calc: buildCompoundCalc,
    search_results: buildSearchResults,
    news_feed: buildNewsFeed,
    image_gallery: buildImageGallery,
    youtube: buildYouTube,
    video_card: buildVideoCard,
    podcast_card: buildPodcastCard,
    music_track: buildMusicTrack,
    book_card: buildBookCard,
    movie_card: buildMovieCard,
    product_card: buildProductCard,
    price_compare: buildPriceCompare,
    link_card: buildLinkCard,
    social_post: buildSocialPost,
    map_card: buildMapCard,
    route_card: buildRouteCard,
    place_card: buildPlaceCard,
    itinerary: buildItinerary,
    packing_list: buildPackingList,
    hotel_card: buildHotelCard,
    distance_calc: buildDistanceCalc,
    country_card: buildCountryCard
});

export {};
