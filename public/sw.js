const CACHE = 'prompt-corner-__VERSION__';
// The 'prompt-corner' names here, in store.js and in backups are from the app's first name. Changing them would lose offline work and old backups.
const FILES = ['__FILES__'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    // Small batches: some hosts refuse hundreds of requests at once.
    for (let i = 0; i < FILES.length; i += 12)
      await c.addAll(FILES.slice(i, i + 12).map((f) => new Request(f, { cache: 'no-cache' })));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('prompt-corner-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  const key = e.request.mode === 'navigate' ? '/' : url.pathname;
  e.respondWith(caches.open(CACHE).then((c) => c.match(key)).then((hit) => hit || fetch(e.request)));
});
