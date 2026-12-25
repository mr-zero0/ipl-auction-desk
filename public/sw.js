// Offline support for the installed app.
//   build files and media under /assets  -> cache first (media is refreshed in the background)
//   pages and the asset manifest         -> network first, cache as the fallback
const CACHE = 'ipl-auction-v2';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

// Only complete, successful responses can be stored: a ranged (206) audio response cannot.
function store(request, response) {
  if (response.status === 200 && response.type === 'basic') {
    const copy = response.clone();
    caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin || request.headers.has('range')) return;

  const isManifest = url.pathname === '/assets/manifest.json';
  const isMedia = url.pathname.startsWith('/assets/') && !isManifest;
  const isBuildFile = url.pathname.startsWith('/_next/static/') || /\.(svg|png|webp|avif|woff2)$/.test(url.pathname);

  if (isMedia) {
    event.respondWith(
      caches.match(request).then((hit) => {
        const fresh = fetch(request).then((response) => store(request, response));
        if (hit) {
          fresh.catch(() => {});
          return hit;
        }
        return fresh;
      }),
    );
    return;
  }
  if (isBuildFile) {
    event.respondWith(caches.match(request).then((hit) => hit || fetch(request).then((response) => store(request, response))));
    return;
  }
  event.respondWith(
    fetch(request)
      .then((response) => store(request, response))
      .catch(() => caches.match(request).then((hit) => hit || caches.match('/'))),
  );
});
