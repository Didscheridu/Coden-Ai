// js/websearch.js – Websuche im normalen Chat: Coden entscheidet selbst, wann er sucht.
// Das Modell antwortet mit <web_search>Suchanfrage</web_search>, app.js holt Live-Treffer (Web, Bilder, News, Deep-Read)
// über /api/research/search, zeigt eine reichhaltige Such-Karte im Chat und schickt nummerierte Belege zurück.
import { Storage } from './storage.js';
import { apiJson } from './backend.js';
import * as Menu from './menu.js';

const R = () => window.CodenResearch;
const today = () => new Intl.DateTimeFormat('de-DE', { dateStyle: 'full' }).format(new Date());

export const WebSearch = {
    enabled: () => Storage.getSettings().webSearch !== false,
    set(on) { const s = Storage.getSettings(); s.webSearch = !!on; Storage.saveSettings(s); this.sync(); },
    sync() { const b = document.getElementById('ct-web'); if (b) Menu.setChecked(b, this.enabled()); },
    mount() {
        const b = document.getElementById('ct-web'); if (!b) return;
        b.addEventListener('click', () => this.set(!this.enabled()));
        this.sync();
    },
    prompt() {
        if (!this.enabled()) return '';
        return `\nWEBSUCHE: Du hast eine starke Live-Websuche (Web, News, Bilder, Deep-Read). Heute ist ${today()}.\n` +
            'Braucht die Frage aktuelle oder genaue Fakten, die sich ändern können (Nachrichten, Sport, Preise, neue Versionen, wer gerade ein Amt hat, Termine, Öffnungszeiten, Produkte, Ereignisse), oder bist du dir nicht sicher, dann antworte NUR mit <web_search>kurze Suchanfrage</web_search> (2 bis 6 Wörter, ohne weiteren Text). ' +
            'Du bekommst nummerierte Ergebnisse (inklusive gelesener Seiteninhalte) und antwortest danach mit Belegen wie [1]. Hinweis: Für Live-Wetter, YouTube-Videos, Aktien/Krypto/Währungen oder GitHub-Repos kannst du direkt die Live-Widgets (<weather>, <youtube q="..."/>, <stock>, <crypto>, <currency>, <github_repo>, <github_preview>) verwenden. Für Allgemeinwissen, Mathe, Code oder Plaudern suchst du NICHT.\n';
    },
    requested: (t) => R().requestedSearch(t),
    strip: (t) => R().stripSearch(t),
    async search(q, opts = {}) {
        return apiJson('/research/search', {
            method: 'POST',
            body: JSON.stringify({ q, read: opts.read !== false, n: opts.n || 8, rich: true })
        });
    },
    block: (q, sources) => R().searchBlock(q, sources),
    cite: (t, sources) => R().citeChips(t, sources),
    lines: (sources) => R().sourceLines(sources),
    cardBlock(q, data) {
        const payload = {
            q,
            via: data?.via || 'live',
            results: (data?.results || []).filter(r => !r.summary).slice(0, 6).map(r => ({
                n: r.n,
                title: r.title,
                url: r.url,
                domain: r.domain || '',
                snippet: (r.snippet || '').slice(0, 180)
            })),
            images: (data?.images || []).slice(0, 6),
            news: (data?.news || []).slice(0, 3)
        };
        if (!payload.results.length && !payload.images.length && !payload.news.length) return '';
        return `\n<search_results q="${String(q || '').replace(/"/g, '')}">\n${JSON.stringify(payload)}\n</search_results>\n`;
    }
};
