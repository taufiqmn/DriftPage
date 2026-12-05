/* Driftpage — offline cache. App shell is cached on install; the large vendor
   libraries are cached the first time they are actually needed, so a fresh
   install stays small. */
const VERSION = 'driftpage-v2.2.0';
const SHELL = [
  './', './index.html', './manifest.webmanifest',
  './assets/css/app.css',
  './assets/js/app.js', './assets/js/util.js', './assets/js/settings.js',
  './assets/js/store.js', './assets/js/inkcolor.js', './assets/js/brushes.js',
  './assets/js/assist.js', './assets/js/ink.js', './assets/js/editor.js',
  './assets/js/menus.js', './assets/js/menubar.js', './assets/js/drawui.js',
  './assets/js/panels.js', './assets/js/home.js', './assets/js/actions.js',
  './assets/js/ui.js', './assets/js/files.js', './assets/js/reader.js',
  './assets/js/grammar.js', './assets/js/grammar-rules.js',
  './whiteboard.html', './assets/css/whiteboard.css',
  './assets/js/wb/main.js', './assets/js/wb/geom.js', './assets/js/wb/shapes.js',
  './assets/js/wb/model.js', './assets/js/wb/scribble.js', './assets/js/wb/render.js',
  './assets/js/wb/boards.js', './assets/js/wb/buttons.js',
  './assets/icons/icon-192.png', './assets/icons/icon-512.png',
];

/* Vercel's cleanUrls redirects *.html, and browsers refuse a redirected
   response for a page navigation, so store a clean copy. */
const plain = async (res) => res.redirected
  ? new Response(await res.blob(), { status: res.status, statusText: res.statusText, headers: res.headers })
  : res;

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await Promise.allSettled(SHELL.map(async (u) => {
      const res = await fetch(new Request(u, { cache: 'reload' }));
      if (res.ok) await cache.put(u, await plain(res));
    }));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VERSION) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) {
      // refresh in the background so an update lands on the next load
      e.waitUntil(fetch(req).then(async r => r.ok && cache.put(req, await plain(r.clone()))).catch(() => {}));
      return plain(hit);
    }
    try {
      const res = await fetch(req);
      if (res.ok) cache.put(req, await plain(res.clone()));
      return res;
    } catch (err) {
      const fallback = await cache.match(url.pathname.includes('whiteboard') ? './whiteboard.html' : './index.html');
      if (req.mode === 'navigate' && fallback) return plain(fallback);
      throw err;
    }
  })());
});
