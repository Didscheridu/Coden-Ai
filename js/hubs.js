// js/hubs.js – Zusammengefasste Hauptbereiche mit klarer Tab-Leiste oben.
// Alle bisherigen Routen (#/design, #/morgenbrief, #/humanizer, #/browser …) bleiben direkt erreichbar.
export const HUBS = {
    erstellen: { label: 'Erstellen', tabs: [
        { route: 'erstellen', label: 'Workspace', icon: 'space_dashboard' },
        { route: 'apps', label: 'Meine Apps', icon: 'apps' },
        { route: 'artefakte', label: 'Artefakte', icon: 'deployed_code' },
        { route: 'design', label: 'Design', icon: 'palette' },
        { route: 'humanizer', label: 'Humanizer', icon: 'auto_fix_high' }
    ] },
    lernen: { label: 'Lernen', tabs: [
        { route: 'lernen', label: 'Lern-Studio', icon: 'school' },
        { route: 'morgenbrief', label: 'Morgenbrief', icon: 'wb_twilight' }
    ] },
    wissen: { label: 'Wissen', tabs: [
        { route: 'projekte', label: 'Projekte', icon: 'folder_open' },
        { route: 'research', label: 'Research', icon: 'travel_explore' },
        { route: 'browser', label: 'Browser', icon: 'public' }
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
// Ruhige, klar gegliederte Tab-Leiste über der Ansicht. Nur auf der Hauptseite eines Bereichs.
export function tabBar(route, go) {
    const hub = hubOf(route); if (!hub) return null;
    const bar = document.createElement('nav');
    bar.className = 'hub-tabs';
    bar.setAttribute('aria-label', hub.label);

    const inner = document.createElement('div');
    inner.className = 'hub-tabs-inner';

    const title = document.createElement('span');
    title.className = 'hub-title';
    title.textContent = hub.label;

    const track = document.createElement('div');
    track.className = 'hub-tab-track';
    track.setAttribute('role', 'tablist');

    for (const t of hub.tabs) {
        const a = document.createElement('a');
        a.href = '#/' + t.route;
        a.className = 'hub-tab' + (t.route === route ? ' on' : '');
        a.setAttribute('role', 'tab');
        a.setAttribute('aria-selected', t.route === route ? 'true' : 'false');
        if (t.route === route) a.setAttribute('aria-current', 'page');
        const ic = document.createElement('span'); ic.className = 'material-symbols-outlined'; ic.setAttribute('aria-hidden', 'true'); ic.textContent = t.icon;
        const lb = document.createElement('span'); lb.textContent = t.label;
        a.append(ic, lb);
        a.addEventListener('click', (e) => { e.preventDefault(); go(t.route); });
        track.append(a);
    }

    inner.append(title, track);
    bar.append(inner);
    return bar;
}
