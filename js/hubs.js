// js/hubs.js – Ähnliche Bereiche sind zu einem Bereich zusammengefasst. In der Seitenleiste stehen nur noch 5 Einträge;
// innerhalb eines Bereichs wechselt man oben über Tabs (die alten Adressen wie #/design oder #/morgenbrief bleiben gültig).
export const HUBS = {
    erstellen: { label: 'Erstellen', tabs: [
        { route: 'apps', label: 'Apps', icon: 'apps' },
        { route: 'design', label: 'Design', icon: 'palette' },
        { route: 'artefakte', label: 'Artefakte', icon: 'deployed_code' }
    ] },
    lernen: { label: 'Lernen', tabs: [
        { route: 'lernen', label: 'Lern-Studio', icon: 'school' },
        { route: 'morgenbrief', label: 'Morgenbrief', icon: 'wb_twilight' }
    ] },
    wissen: { label: 'Projekte', tabs: [
        { route: 'projekte', label: 'Projekte', icon: 'folder_open' },
        { route: 'research', label: 'Research', icon: 'travel_explore' }
    ] }
};
const LAST_KEY = 'coden_hub_last';

export function hubOf(route) {
    for (const [id, hub] of Object.entries(HUBS)) if (hub.tabs.some(t => t.route === route)) return { id, ...hub };
    return null;
}
export function rememberTab(route) {
    const hub = hubOf(route); if (!hub) return;
    try { const o = JSON.parse(localStorage.getItem(LAST_KEY) || '{}'); o[hub.id] = route; localStorage.setItem(LAST_KEY, JSON.stringify(o)); } catch (_) {}
}
// Zuletzt benutzter Tab eines Bereichs (Klick in der Seitenleiste führt dorthin zurück)
export function lastTab(hubId) {
    const hub = HUBS[hubId]; if (!hub) return null;
    try { const r = JSON.parse(localStorage.getItem(LAST_KEY) || '{}')[hubId]; if (hub.tabs.some(t => t.route === r)) return r; } catch (_) {}
    return hub.tabs[0].route;
}
// Tab-Leiste über der Ansicht. Nur auf der Hauptseite eines Bereichs (nicht z. B. im geöffneten App-Builder #/apps/123).
export function tabBar(route, go) {
    const hub = hubOf(route); if (!hub) return null;
    const bar = document.createElement('nav');
    bar.className = 'hub-tabs';
    bar.setAttribute('aria-label', hub.label);
    for (const t of hub.tabs) {
        const a = document.createElement('a');
        a.href = '#/' + t.route;
        a.className = 'hub-tab' + (t.route === route ? ' on' : '');
        if (t.route === route) a.setAttribute('aria-current', 'page');
        const ic = document.createElement('span'); ic.className = 'material-symbols-outlined'; ic.setAttribute('aria-hidden', 'true'); ic.textContent = t.icon;
        const lb = document.createElement('span'); lb.textContent = t.label;
        a.append(ic, lb);
        a.addEventListener('click', (e) => { e.preventDefault(); go(t.route); });
        bar.append(a);
    }
    return bar;
}
