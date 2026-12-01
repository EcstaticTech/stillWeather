const CACHE_VERSION = 'stillweather-shell-v1';

// Static shell files to precache for instant deck-side startup
const PRECACHE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png'
];

// Live weather, lightning, radar, and embed hosts — NEVER cache in SW
const NETWORK_ONLY_HOSTS = new Set([
  'stillweather-lightning.ronlab.workers.dev',
  'data.ronlab.site',
  'api.weather.gov',
  'mesonet.agron.iastate.edu',
  'embed.windy.com'
]);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('stillweather-') && key !== CACHE_VERSION)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // 1. Live telemetry & radar tiles: strictly network-only so stale gauges never render
  if (NETWORK_ONLY_HOSTS.has(url.hostname)) {
    return;
  }

  // 2. Ignore same-origin requests outside this Service Worker's registered scope (/stillWeather/ on dev.ronlab.site)
  const scopePath = new URL(self.registration.scope).pathname;
  if (url.origin === self.location.origin && !url.pathname.startsWith(scopePath)) {
    return;
  }

  // 3. HTML navigation requests: network-first with cached index.html fallback
  // Ensures coaches get the latest UI when online, or load the shell offline so
  // the two-tier stale watchdog badge can report feed loss cleanly.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put('./index.html', copy));
          }
          return response;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  // 4. Same-origin static assets: stale-while-revalidate
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request)
          .then((response) => {
            if (response && response.status === 200 && response.type === 'basic') {
              const copy = response.clone();
              caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(() => cached);

        return cached || networkFetch;
      })
    );
  }
});
