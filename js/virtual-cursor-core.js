// js/virtual-cursor-core.js – Organische Kurvenbahnen & Aktions-Texte für Codens animierte Maus im Computer-Fenster.

export function easeInOutCubic(t) {
  const x = Math.max(0, Math.min(1, Number(t) || 0));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function computeCubicBezierPath(from, to, steps = 20) {
  const x0 = Number(from?.x) || 0;
  const y0 = Number(from?.y) || 0;
  const x3 = Number(to?.x) || 0;
  const y3 = Number(to?.y) || 0;
  const n = Math.max(2, Math.min(60, Math.floor(steps) || 20));

  const dx = x3 - x0;
  const dy = y3 - y0;
  const dist = Math.hypot(dx, dy);
  const arc = Math.min(48, Math.max(8, dist * 0.14));
  const dir = dy >= 0 ? -1 : 1;

  const x1 = x0 + dx * 0.32;
  const y1 = y0 + dy * 0.25 + arc * dir;
  const x2 = x0 + dx * 0.72;
  const y2 = y0 + dy * 0.8 + arc * 0.45 * dir;

  const points = [];
  for (let i = 0; i <= n; i++) {
    const u = easeInOutCubic(i / n);
    const inv = 1 - u;
    const x = inv * inv * inv * x0
      + 3 * inv * inv * u * x1
      + 3 * inv * u * u * x2
      + u * u * u * x3;
    const y = inv * inv * inv * y0
      + 3 * inv * inv * u * y1
      + 3 * inv * u * u * y2
      + u * u * u * y3;
    points.push({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, t: u });
  }
  return points;
}

const ACTION_VERBS = {
  write: (target) => (target ? `Schreibt ${target}` : 'Schreibt Datei'),
  preview: (target) => (target ? `Prüft Vorschau: ${target}` : 'Prüft Live-Vorschau'),
  test: (target) => (target ? `Testet ${target}` : 'Führt Tests aus'),
  shell: (target) => (target ? `Führt aus: ${target}` : 'Arbeitet im Terminal'),
  slides: () => 'Gestaltet Folien & prüft Bilder',
  doublecheck: () => 'Doppel-Check auf Fehler & Layout',
  click: (target) => (target ? `Öffnet ${target}` : 'Klickt Element')
};

export function describeCursorAction(kind = 'click', target = '') {
  const fn = ACTION_VERBS[kind] || ACTION_VERBS.click;
  return fn(String(target || '').trim().slice(0, 34));
}
