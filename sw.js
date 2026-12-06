// Retire the previous Docsify worker for returning readers.
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    await caches.delete('docsify');
    await self.clients.claim();
    await self.registration.unregister();
  })());
});
