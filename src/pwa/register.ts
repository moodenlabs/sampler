// PWA service worker registration (respects Vite base path for GitHub Pages).

export function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator)) return;
  // dev server: skip (vite dev has no sw.js)
  if (import.meta.env.DEV) return;

  const base = import.meta.env.BASE_URL || '/';
  const swUrl = `${base}sw.js`;

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(swUrl, { scope: base })
      .then((reg) => {
        // check for updates occasionally
        setInterval(() => {
          void reg.update().catch(() => undefined);
        }, 60 * 60 * 1000);
        reg.addEventListener('updatefound', () => {
          const worker = reg.installing;
          if (!worker) return;
          worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) {
              console.info('[pwa] 새 버전이 준비되었습니다. 새로고침하면 적용됩니다.');
            }
          });
        });
      })
      .catch((e) => console.warn('Service worker registration failed', e));
  });
}
