// Service Worker: App-Dateien offline verfügbar machen. Bei Änderungen VERSION erhöhen.
const VERSION = 'arise-v73';
const SHELL = ['./', './index.html', './styles.css', './data.js', './app.js', './cloud.js', './raid.js', './mealscan.js', './guild.js', './duels.js', './finance.js', './tower.js', './review.js', './leaderboard.js', './titles.js', './design2.js', './design2.css', './icons/zenit-tower.jpg', './manifest.webmanifest', './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png', './vendor/supabase.js', './fonts/fonts.css', './fonts/orbitron-500-latin.woff2', './fonts/rajdhani-400-latin-ext.woff2', './fonts/rajdhani-400-latin.woff2', './fonts/rajdhani-500-latin-ext.woff2', './fonts/rajdhani-500-latin.woff2', './fonts/rajdhani-600-latin-ext.woff2', './fonts/rajdhani-600-latin.woff2', './fonts/rajdhani-700-latin-ext.woff2', './fonts/rajdhani-700-latin.woff2'];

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
  // Schriften und Bibliotheken liegen selbst gehostet unter ./fonts und ./vendor (keine Drittanbieter-CDNs, DSGVO)
  // App-Dateien: Netzwerk zuerst (für Updates), sonst Cache
  if (url.origin === location.origin) {
    // no-cache: kurz beim Server nachfragen (ETag), sonst würde GitHub Pages bis zu 10 Min. alte Dateien liefern
    e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { const cp = r.clone(); caches.open(VERSION).then(c => c.put(e.request, cp)); return r; })
      .catch(() => caches.match(e.request).then(r => r || caches.match('./index.html'))));
  }
});
