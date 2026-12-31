// Keeps the app's own files so it opens instantly and survives a flaky
// connection. Game data always comes from the network.
const CACHE = 'shell-v1'

self.addEventListener('install', (event) => {
  self.skipWaiting()
  event.waitUntil((async () => {
    const page = await fetch('/')
    const files = (await page.clone().text()).match(/\/assets\/[^"]+/g) ?? []
    const cache = await caches.open(CACHE)
    await cache.put('/', page)
    await cache.addAll(files)
  })())
})
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api')) return

  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then((response) => {
      if (response.ok) {
        const copy = response.clone()
        event.waitUntil(caches.open(CACHE).then((cache) => cache.put('/', copy)))
      }
      return response
    }).catch(async () => (await caches.match('/')) ?? Response.error()))
  } else if (url.pathname.startsWith('/assets/')) {
    // File names contain a content hash, so a cached copy is never stale.
    event.respondWith(caches.match(request).then((hit) => hit ?? fetch(request).then((response) => {
      if (response.ok) {
        const copy = response.clone()
        event.waitUntil(caches.open(CACHE).then((cache) => cache.put(request, copy)))
      }
      return response
    })))
  }
})
