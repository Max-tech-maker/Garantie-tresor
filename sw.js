// Service Worker: macht die App offline nutzbar.
// Bei jeder neuen Version VERSION erhöhen, dann lädt das iPhone die neuen Dateien.
const VERSION = 'v1.0.1';
const SHELL = `shell-${VERSION}`;
const VENDOR = 'vendor-v1';
const SHELL_FILES = [
  './', 'index.html', 'css/app.css', 'manifest.webmanifest',
  'js/app.js', 'js/db.js', 'js/dates.js', 'js/deadlines.js', 'js/parser.js', 'js/ics.js',
  'js/letters.js', 'js/letterpdf.js', 'js/ocr.js', 'js/validate.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(SHELL).then(c => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key !== SHELL && key !== VENDOR) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Bibliotheken (Texterkennung, PDF): einmal laden, dann aus dem Cache
  if (url.pathname.includes('/vendor/')) {
    event.respondWith(caches.open(VENDOR).then(async c => {
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) c.put(req, res.clone());
      return res;
    }));
    return;
  }
  // App-Dateien: zuerst Netz (für Updates), bei Offline aus dem Cache
  event.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res.ok) {
        const c = await caches.open(SHELL);
        c.put(req, res.clone());
      }
      return res;
    } catch {
      const hit = await caches.match(req, { ignoreSearch: true });
      if (hit) return hit;
      if (req.mode === 'navigate') return caches.match('index.html');
      throw new Error('offline');
    }
  })());
});
