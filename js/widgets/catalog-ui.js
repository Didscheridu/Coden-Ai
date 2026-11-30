// js/widgets/catalog-ui.js – Durchsuchbarer Widget-Katalog für alle 129 Coden Chat-Elemente mit Live-Vorschau & 1-Klick-Einfügen.
import { WIDGET_CATEGORIES, WIDGET_CATALOG } from './registry.js';
import { extractWidgets, hydrateWidgets } from '../rich-elements.js';
import { h, ic } from './helpers.js';

let modalEl = null;

function simpleMd(text) {
    return String(text || '')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\n/g, '<br>');
}

export function openWidgetCatalog({ onInsert } = {}) {
    if (modalEl) modalEl.remove();
    let activeCat = 'all';
    let query = '';
    let selected = WIDGET_CATALOG.find(w => w.id === 'weather') || WIDGET_CATALOG[0];

    const overlay = h('div', {
        class: 'modal-overlay wc-overlay',
        onclick: (e) => { if (e.target === overlay) close(); }
    });

    const close = () => { overlay.remove(); modalEl = null; document.removeEventListener('keydown', onEsc); };
    const onEsc = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onEsc);

    const searchIn = h('input', {
        type: 'search',
        class: 'cd-input wc-search',
        placeholder: `Suche in ${WIDGET_CATALOG.length} Elementen (z. B. Wetter, GitHub, Krypto, QR, Kanban) …`
    });
    const catBar = h('div', { class: 'wc-cats' });
    const listEl = h('div', { class: 'wc-grid' });
    const previewHost = h('div', { class: 'wc-preview-host' });
    const previewMeta = h('div', { class: 'wc-preview-meta' });

    const renderPreview = () => {
        if (!selected) return;
        previewMeta.replaceChildren(
            h('div', {},
                h('strong', { text: selected.name }),
                h('small', { text: `<${selected.id}>${selected.live ? ' · Echte Live-Daten' : ''}` })
            ),
            h('div', { class: 'wc-prev-actions' },
                h('button', {
                    type: 'button',
                    class: 'cd-btn sm',
                    onclick: () => {
                        const prompt = `Zeig mir bitte ein Beispiel mit <${selected.id}>: ${selected.name}`;
                        if (onInsert) onInsert(prompt, false);
                        else document.dispatchEvent(new CustomEvent('coden:compose', { detail: { text: prompt, send: false } }));
                        close();
                    }
                }, ic('edit'), ' In Eingabe'),
                h('button', {
                    type: 'button',
                    class: 'cd-primary sm',
                    onclick: () => {
                        const prompt = `Nutze genau dieses interaktive Element für meine Anfrage:\n${selected.sample}`;
                        if (onInsert) onInsert(prompt, true);
                        else document.dispatchEvent(new CustomEvent('coden:compose', { detail: { text: prompt, send: true } }));
                        close();
                    }
                }, ic('send'), ' Direkt senden')
            )
        );
        previewHost.replaceChildren();
        const extracted = extractWidgets(selected.sample, { final: true });
        const stage = h('div', { class: 'wc-preview-stage' });
        stage.innerHTML = extracted.text;
        hydrateWidgets(stage, extracted.widgets, simpleMd);
        previewHost.append(stage);
    };

    const renderGrid = () => {
        const q = query.trim().toLowerCase();
        const filtered = WIDGET_CATALOG.filter(w => {
            if (activeCat !== 'all' && w.category !== activeCat) return false;
            if (!q) return true;
            return (w.name + ' ' + w.id + ' ' + w.desc).toLowerCase().includes(q);
        });
        listEl.replaceChildren(...(filtered.length ? filtered.map(w =>
            h('button', {
                type: 'button',
                class: 'wc-item' + (selected?.id === w.id ? ' active' : ''),
                onclick: () => { selected = w; renderGrid(); renderPreview(); }
            },
            ic(w.icon),
            h('div', { class: 'wc-item-copy' },
                h('strong', { text: w.name }),
                h('small', { text: w.desc })
            ),
            w.live ? h('span', { class: 'wc-live-dot', title: 'Live-Daten' }) : null
            )
        ) : [h('p', { class: 'cd-text', text: 'Kein Element gefunden.' })]));
    };

    const renderCats = () => {
        catBar.replaceChildren(...WIDGET_CATEGORIES.map(c => {
            const count = c.id === 'all' ? WIDGET_CATALOG.length : WIDGET_CATALOG.filter(w => w.category === c.id).length;
            return h('button', {
                type: 'button',
                class: 'wc-cat' + (activeCat === c.id ? ' active' : ''),
                onclick: () => { activeCat = c.id; renderCats(); renderGrid(); }
            }, ic(c.icon), h('span', { text: `${c.label} (${count})` }));
        }));
    };

    searchIn.addEventListener('input', () => { query = searchIn.value; renderGrid(); });

    const modal = h('div', { class: 'modal-content wc-modal' },
        h('div', { class: 'modal-header' },
            h('h3', { class: 'wc-head-title' }, ic('widgets'), h('span', { text: `Element-Katalog · ${WIDGET_CATALOG.length} interaktive Elemente` })),
            h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Schließen', onclick: close }, ic('close'))
        ),
        h('div', { class: 'wc-top' }, searchIn, catBar),
        h('div', { class: 'wc-split' },
            h('div', { class: 'wc-left' }, listEl),
            h('div', { class: 'wc-right' }, previewMeta, previewHost)
        )
    );

    overlay.append(modal);
    document.body.append(overlay);
    modalEl = overlay;
    renderCats();
    renderGrid();
    renderPreview();
    searchIn.focus();
}
