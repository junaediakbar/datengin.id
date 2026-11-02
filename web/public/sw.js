// Offline shell for the check-in scanner (EVT-02). App files are cached as they load;
// navigations fall back to the cached index.html when the venue has no signal.
// API calls are never cached: the scanner keeps its own queue in localStorage.
const CACHE = 'datengin-shell-v1'

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/index.html', '/icon.svg'])))
  self.skipWaiting()
})

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))))
  self.clients.claim()
})

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/v1/')) return
  if (e.request.mode === 'navigate') {
    if (!url.pathname.startsWith('/checkin/')) return // guest views are server-rendered; never serve them from the SPA shell
    e.respondWith(
      fetch(e.request)
        .then((r) => {
          const copy = r.clone()
          caches.open(CACHE).then((c) => c.put('/index.html', copy))
          return r
        })
        .catch(() => caches.match('/index.html')),
    )
    return
  }
  if (url.pathname.startsWith('/assets/')) {
    e.respondWith(
      caches.match(e.request).then(
        (hit) =>
          hit ||
          fetch(e.request).then((r) => {
            const copy = r.clone()
            caches.open(CACHE).then((c) => c.put(e.request, copy))
            return r
          }),
      ),
    )
  }
})
