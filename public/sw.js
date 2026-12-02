/* DominoX v3 Service Worker
 * - /api/* tidak pernah disimpan (data selalu terbaru dari server)
 * - Halaman: ambil dari internet dulu, salinan HP dipakai saat offline
 * - CSS/JS: ambil dari internet dulu (selalu versi terbaru setelah update), salinan HP hanya untuk offline
 * - Ikon/gambar: dari simpanan HP, diperbarui di latar belakang
 */
const VERSION = 'dx3-v37';
const SHELL = ['/', '/index.html', '/admin/', '/css/app.css', '/js/public.js', '/js/admin.js', '/js/api.js', '/js/ui.js', '/js/views/tournaments.js', '/js/views/series.js', '/js/views/registrants.js', '/js/views/donations.js', '/js/views/drawing.js', '/js/views/scores.js', '/js/views/knockout.js', '/js/views/media.js', '/js/flyer.js', '/js/cert.js', '/js/qr.js', '/js/ocr.js', '/js/ocr-parse.js', '/js/room.js', '/js/club-match.js', '/js/views/clubs.js', '/js/report-public.js', '/js/views/reports-admin.js', '/js/views/report.js', '/js/views/users.js', '/js/share.js', '/js/share-text.js', '/js/share-image.js', '/manifest.json', '/favicon.png', '/icons/icon-192.png', '/icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => Promise.all(SHELL.map((u) => c.add(u).catch(() => null)))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/') || url.pathname.startsWith('/files/')) return;
  if (req.mode === 'navigate') {
    const page = url.pathname.startsWith('/admin') ? '/admin/' : '/';
    e.respondWith(fetch(req).then((r) => { if (r.ok) caches.open(VERSION).then((c) => c.put(page, r.clone())); return r; })
      .catch(() => caches.match(page).then((r) => r || new Response('Offline', { status: 503 }))));
    return;
  }
  if (/\.(js|css|json)$/.test(url.pathname)) {
    e.respondWith(fetch(req).then((r) => { if (r.ok) { const cp = r.clone(); caches.open(VERSION).then((c) => c.put(req, cp)); } return r; })
      .catch(() => caches.match(req).then((r) => r || new Response('', { status: 504 }))));
    return;
  }
  e.respondWith(caches.open(VERSION).then(async (c) => {
    const hit = await c.match(req);
    const net = fetch(req).then((r) => { if (r.ok) c.put(req, r.clone()); return r; }).catch(() => null);
    return hit || (await net) || new Response('', { status: 504 });
  }));
});
