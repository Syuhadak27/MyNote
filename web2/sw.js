/* ============================================================
   Service Worker — Catatan 2.0
   Strategi:
     - Precache seluruh shell & modul saat install
     - Network-first untuk navigasi (fallback cache/offline)
     - Stale-while-revalidate untuk aset lokal
     - Cache lama Catatan Premium dibersihkan saat aktivasi
   ============================================================ */

const CACHE_NAME = 'catatan-shell-v14';

const CORE_ASSETS = [
  './',
  './index.html',
  './style.css',
  './manifest.json',
  './utils.js?v=13',
  './icons.js?v=13',
  './db.js?v=13',
  './backup.js?v=13',
  './cloud.js?v=13',
  './editor.js?v=13',
  './ui.js?v=13',
  './modals.js?v=13',
  './drawing.js?v=13',
  './audio.js?v=13',
  './app.js?v=13',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable.svg',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(CORE_ASSETS))
      .catch((err) => console.warn('SW: sebagian aset gagal di-precache', err))
  );
  // Aktifkan versi baru segera agar kode terbaru dipakai tanpa menunggu tutup tab.
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME && (
            key.startsWith('catatan-') ||
            key.startsWith('catatan-premium-')
          ))
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (!/^https?:$/.test(url.protocol)) return;

  // Navigasi: network-first, fallback ke cache lalu index offline.
  if (req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html')) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(req, { ignoreSearch: true });
          return cached || caches.match('./index.html') || caches.match('./');
        })
    );
    return;
  }

  // Aset statis: network-first saat online, fallback cache saat offline.
  // Ini mencegah kode lama terus dipakai dari cache SW setelah update.
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true })
        || caches.match(req)
        || caches.match('./index.html'))
  );
});
