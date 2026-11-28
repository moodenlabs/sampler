/* SAMPLER service worker — offline app shell caching. */
const VERSION = 'sampler-v1.0.1';
const APP_SHELL = `${VERSION}-shell`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(APP_SHELL)
      .then((cache) =>
        // precache the shell; hashed build assets are cached at runtime
        cache.addAll(['./', './manifest.webmanifest', './favicon.svg']).catch(() => undefined),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== APP_SHELL).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // never touch cross-origin

  // navigations: network-first, fall back to cached shell (offline SPA)
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(APP_SHELL).then((c) => c.put('./', copy)).catch(() => undefined);
          return res;
        })
        .catch(() =>
          caches.match('./').then((hit) => hit || new Response('<h1>Offline</h1>', { headers: { 'Content-Type': 'text/html' } })),
        ),
    );
    return;
  }

  // build assets (hashed filenames): cache-first
  const isAsset = /\/assets\/.+\.[a-f0-9]{8,}\./.test(url.pathname) || /\.(png|svg|webmanifest|js|css|woff2?)$/.test(url.pathname);
  if (isAsset) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(APP_SHELL).then((c) => c.put(req, copy)).catch(() => undefined);
            }
            return res;
          }),
      ),
    );
    return;
  }

  // everything else same-origin: stale-while-revalidate
  event.respondWith(
    caches.match(req).then((hit) => {
      const network = fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(APP_SHELL).then((c) => c.put(req, copy)).catch(() => undefined);
          }
          return res;
        })
        .catch(() => hit);
      return hit || network;
    }),
  );
});
