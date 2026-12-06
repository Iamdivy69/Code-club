const CACHE = 'practice-reading-public-v1';
const PREFIX = 'practice-reading-public-';
const PATH = /^\/api\/practice\/reading\/[a-z0-9]+(?:-[a-z0-9]+)*$/;
const withdrawn = new Set();
let epoch = 0;
let writes = Promise.resolve();
function mutate(action) {
  const next = writes.then(action);
  writes = next.catch(() => {});
  return next;
}
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  await Promise.all((await caches.keys()).filter(key => key.startsWith(PREFIX) && key !== CACHE).map(key => caches.delete(key))).catch(() => {});
  await self.clients.claim();
})()));
self.addEventListener('message', event => {
  if (event.data?.type !== 'CLEAR') return;
  epoch++;
  event.waitUntil(mutate(async () => {
    await Promise.all((await caches.keys()).filter(key => key.startsWith(PREFIX)).map(key => caches.delete(key)));
  }));
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.search || !PATH.test(url.pathname) || url.pathname.split('/').pop().length > 200) return;
  const generation = epoch;
  event.respondWith((async () => {
    const request = new Request(url.href, { credentials: 'omit', cache: 'no-store' });
    let response;
    try { response = await fetch(request); } catch { /* Offline fallback below. */ }
    if (response && response.status < 500) {
      if (response.status === 404 || response.status === 403 || response.status === 410) {
        withdrawn.add(url.href);
        await mutate(async () => (await caches.open(CACHE)).delete(request)).catch(() => {});
      } else if (response.ok && response.headers.get('X-CodeClub-Public-Reading') === '1'
        && response.headers.get('Content-Type')?.includes('application/json')) {
        withdrawn.delete(url.href);
        const copy = response.clone();
        await mutate(async () => {
          if (generation === epoch) await (await caches.open(CACHE)).put(request, copy);
        }).catch(() => {});
      }
      return response;
    }
    {
      const cached = await caches.open(CACHE).then(cache => cache.match(request)).catch(() => undefined);
      if (cached && generation === epoch && !withdrawn.has(url.href)) {
        const headers = new Headers(cached.headers);
        headers.set('X-CodeClub-Offline', '1');
        return new Response(cached.body, { status: 200, headers });
      }
      if (response) return response;
      return new Response(JSON.stringify({ message: 'Connect to load this public problem for the first time.' }), {
        status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      });
    }
  })());
});
