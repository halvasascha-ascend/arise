// Service Worker: App-Dateien offline verfügbar machen. Bei Änderungen VERSION erhöhen.
const VERSION = 'arise-v46';
const SHELL = ['./', './index.html', './styles.css', './data.js', './app.js', './cloud.js', './raid.js', './mealscan.js', './guild.js', './duels.js', './finance.js', './tower.js', './review.js', './icons/zenit-tower.jpg', './manifest.webmanifest', './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png'];

self.addEventListener('install', e => {
  // cache:'reload' umgeht den Browser-HTTP-Cache, damit wirklich die neue Version gespeichert wird
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // Lebensmittel-Datenbank und Cloud immer live abfragen
  if (url.hostname.endsWith('openfoodfacts.org') || url.hostname.endsWith('supabase.co')) return;
  // Schriftarten & feste Bibliotheksversionen: Cache zuerst
  if (url.hostname.includes('fonts.g') || url.hostname === 'cdn.jsdelivr.net') {
    e.respondWith(caches.open(VERSION).then(async c => (await c.match(e.request)) || fetch(e.request).then(r => { c.put(e.request, r.clone()); return r; })));
    return;
  }
  // App-Dateien: Netzwerk zuerst (für Updates), sonst Cache
  if (url.origin === location.origin) {
    // no-cache: kurz beim Server nachfragen (ETag), sonst würde GitHub Pages bis zu 10 Min. alte Dateien liefern
    e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { const cp = r.clone(); caches.open(VERSION).then(c => c.put(e.request, cp)); return r; })
      .catch(() => caches.match(e.request).then(r => r || caches.match('./index.html'))));
  }
});
