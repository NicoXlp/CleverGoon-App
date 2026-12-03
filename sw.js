// Service Worker: Offline-Cache, damit CleverGoon auch ohne Netz startet
const CACHE = 'clevergoon-v113';
const ASSETS = [
  './', './index.html', './css/style.css', './js/app.js', './js/db.js', './js/logic.js', './js/config.js', './js/compat.js', './js/news.js', './js/chat.js', './js/media.js', './css/chat.css', './js/hub.js', './css/hub.css', './js/giphy.js', './js/video.js', './js/review.js', './js/review-card.js', './js/discover.js', './js/hublens.js',
  './manifest.webmanifest', './icons/logo.png', './icons/favicon.png', './icons/favicon-32.png', './icons/favicon-16.png', './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  // frisch vom Server holen (nicht aus dem Browser-Zwischenspeicher), damit alle Dateien zur selben Version gehören
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Schneller Start:
// - Die Startseite kommt vom Server (Updates kommen an), aber höchstens 3 Sekunden warten, sonst aus dem Speicher.
// - Alle anderen App-Dateien sofort aus dem Speicher dieser Version (jede neue Version bringt ihren eigenen Speicher mit,
//   dadurch passen die Dateien immer zusammen). Was nicht im Speicher ist, kommt vom Server und wird gemerkt.
const NAV_WAIT = 3000;
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      const net = fetch(req, { cache: 'no-cache' }).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('./index.html', copy)); }
        return res;
      });
      const cached = await caches.match('./index.html', { cacheName: CACHE }) || await caches.match('./index.html');
      if (!cached) return net.catch(() => new Response('Offline', { status: 503 }));
      const timeout = new Promise((r) => setTimeout(() => r(null), NAV_WAIT));
      return (await Promise.race([net.catch(() => null), timeout])) || cached;
    })());
    return;
  }
  e.respondWith((async () => {
    const hit = await caches.match(req, { cacheName: CACHE, ignoreSearch: true });
    if (hit) return hit;
    try {
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    } catch {
      return (await caches.match(req, { ignoreSearch: true })) || Response.error();
    }
  })());
});

// Push vom Dienst (push-worker/): Mitteilung zeigen
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: 'CleverGoon', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'CleverGoon', {
    body: d.body || '',
    tag: d.tag || undefined,
    icon: 'icons/icon-192.png',
    badge: 'icons/icon-192.png',
    data: { tab: d.tab || 'buddies' },
  }));
});

// Antippen der Mitteilung: App öffnen bzw. nach vorne holen
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const tab = e.notification.data?.tab || '';
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (all[0]) { await all[0].focus().catch(() => {}); all[0].postMessage({ type: 'open', tab }); return; }
    await self.clients.openWindow(new URL(tab ? `./?open=${encodeURIComponent(tab)}` : './', self.registration.scope).href);
  })());
});
