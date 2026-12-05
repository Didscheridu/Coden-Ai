// js/viewport-lock.js – Misst den exakten Bildschirm/Viewport (inkl. Handy-Tastatur) und hält die Seite stabil.
// Verhindert ungewolltes Wegschieben, Gummiband-Scrollen und Elemente außerhalb des Bildschirms.

let installed = false;

export function syncViewportMetrics() {
  const vv = window.visualViewport;
  const width = Math.round(vv ? vv.width : window.innerWidth);
  const height = Math.round(vv ? vv.height : window.innerHeight);
  const root = document.documentElement;
  root.style.setProperty('--app-w', `${width}px`);
  root.style.setProperty('--app-h', `${height}px`);
  root.dataset.device = width <= 768 ? 'mobile' : width <= 1100 ? 'tablet' : 'desktop';

  if (window.scrollX !== 0 || window.scrollY !== 0) {
    window.scrollTo(0, 0);
  }
}

export function installViewportLock() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  syncViewportMetrics();

  let raf = 0;
  const schedule = () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      syncViewportMetrics();
    });
  };

  window.addEventListener('resize', schedule, { passive: true });
  window.addEventListener('orientationchange', () => setTimeout(schedule, 80), { passive: true });
  window.addEventListener('scroll', () => {
    if (window.scrollX !== 0 || window.scrollY !== 0) window.scrollTo(0, 0);
  }, { passive: true });

  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', schedule, { passive: true });
    window.visualViewport.addEventListener('scroll', schedule, { passive: true });
  }
}

if (typeof window !== 'undefined') {
  installViewportLock();
}
