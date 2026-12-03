// Service Worker: Offline-Cache, damit CleverGoon auch ohne Netz startet
const CACHE = 'clevergoon-v106';
const ASSETS = [
  './', './index.html', './css/style.css', './js/app.js', './js/db.js', './js/logic.js', './js/config.js', './js/compat.js', './js/news.js', './js/chat.js', './js/media.js', './css/chat.css', './js/hub.js', './css/hub.css', './js/giphy.js', './js/video.js', './js/review.js', './js/review-card.js', './js/discover.js', './js/hublens.js',
  './manifest.webmanifest', './icons/logo.png', './icons/favicon.png', './icons/favicon-32.png', './icons/favicon-16.png', './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Netzwerk zuerst (Updates kommen sofort an), Cache als Rückfall für offline
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('./index.html'))),
  );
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
