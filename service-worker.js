const cacheName = '__BUILD_CACHE__'
const files = __APP_FILES__
self.addEventListener('install', event => {
  event.waitUntil(caches.open('easy-lite-cad:' + self.registration.scope + ':' + cacheName)
    .then(cache => cache.addAll(files)))
})
self.addEventListener('activate', event => {
  const prefix = 'easy-lite-cad:' + self.registration.scope + ':'
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith(prefix) && key !== prefix + cacheName).map(key => caches.delete(key))
  )).then(() => self.clients.claim()))
})
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return
  const scope = self.registration.scope
  if (!event.request.url.startsWith(scope)) return
  const key = event.request.mode === 'navigate' ? new URL('index.html', scope).href : event.request.url
  event.respondWith(caches.open('easy-lite-cad:' + scope + ':' + cacheName)
    .then(cache => cache.match(key)).then(response => response ?? fetch(event.request)))
})

