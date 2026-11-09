/* BC Staffing 360 — offline shell for the Command boards.
   App shell + static assets: stale-while-revalidate. Navigations: network first, cached index.html when offline.
   Read-only board data (GET /api/tactical/...): network first, last good copy when offline. Everything else: network only. */
const VERSION = 'bc360-sw-v1';
const SHELL = `${VERSION}-shell`;
const DATA = `${VERSION}-data`;
const DATA_PATHS = [/^\/api\/auth\/me$/, /^\/api\/tactical\//, /^\/api\/stations/, /^\/api\/tenants?\/(me|settings)/];

self.addEventListener('install', (e) => { e.waitUntil(caches.open(SHELL).then(c => c.addAll(['/']).catch(() => {}))); self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('bc360-sw-') && !k.startsWith(VERSION)).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

const isStatic = (url) => url.origin === self.location.origin && /\.(js|css|woff2?|ttf|png|jpg|jpeg|svg|webp|ico|json|mjs|wasm|pdf)$/.test(url.pathname) && !url.pathname.startsWith('/api/');
const isData = (url) => url.origin === self.location.origin && DATA_PATHS.some(r => r.test(url.pathname)) && !url.pathname.includes('/ws') && !url.pathname.endsWith('.pdf');

const swr = async (req) => {
  const cache = await caches.open(SHELL);
  const hit = await cache.match(req);
  const net = fetch(req).then(r => { if (r.ok) cache.put(req, r.clone()); return r; }).catch(() => null);
  return hit || (await net) || Response.error();
};
const networkFirst = async (req, cacheName, fallbackKey) => {
  const cache = await caches.open(cacheName);
  try {
    const r = await fetch(req);
    if (r.ok && req.method === 'GET') cache.put(fallbackKey || req, r.clone());
    return r;
  } catch (err) {
    const hit = await cache.match(fallbackKey || req);
    if (hit) return hit;
    throw err;
  }
};

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (req.mode === 'navigate') { e.respondWith(networkFirst(req, SHELL, '/').catch(() => caches.match('/'))); return; }
  if (isStatic(url)) { e.respondWith(swr(req)); return; }
  if (isData(url)) {
    // strip the auth header from the cache key so the same board matches across token refreshes
    e.respondWith(networkFirst(req, DATA, new Request(url.href, { method: 'GET' })).then(r => r).catch(() => new Response(JSON.stringify({ detail: 'offline' }), { status: 503, headers: { 'Content-Type': 'application/json' } })));
  }
});

self.addEventListener('message', (e) => { if (e.data === 'SKIP_WAITING') self.skipWaiting(); });
