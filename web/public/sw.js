// Keeps the app itself on the phone, so the teleprompter opens without internet.
// Your data never goes in this cache: the app keeps approved scripts itself and removes them when you sign out.
const CACHE = 'terry-app-2'

/** The page, its scripts and styles, and the fonts that the styles name. */
async function saveApp() {
  const cache = await caches.open(CACHE)
  const page = await fetch('/', { cache: 'no-cache' })
  if (!page.ok) throw new Error(`The page answered with ${page.status}`)
  const files = [...(await page.clone().text()).matchAll(/\/assets\/[\w.-]+/g)].map((m) => m[0])
  await cache.put('/', page)
  await cache.addAll(files)
  for (const css of files.filter((f) => f.endsWith('.css'))) {
    const text = await (await cache.match(css)).text()
    await cache.addAll([...text.matchAll(/\/assets\/[\w.-]+-latin-(?:wght|400|700)-normal[\w.-]+woff2/g)].map((m) => m[0]))
  }
}

self.addEventListener('install', (event) => event.waitUntil(saveApp().then(() => self.skipWaiting())))

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) => Promise.all(names.filter((n) => n.startsWith('terry-app-') && n !== CACHE).map((n) => caches.delete(n)))).then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/') || url.pathname === '/health') return

  if (request.mode === 'navigate') {
    // Newest version first. Without internet, or when the server is still waking up, the saved one.
    event.respondWith(
      fetch(request, { signal: AbortSignal.timeout(8000) })
        .then((response) => {
          if (!response.ok) throw new Error(response.status)
          const copy = response.clone()
          event.waitUntil(caches.open(CACHE).then((cache) => cache.put('/', copy)))
          return response
        })
        .catch(async () => (await caches.match('/')) ?? Response.error()),
    )
    return
  }
  if (!url.pathname.startsWith('/assets/')) return
  // These file names change with their content, so a saved copy is always right.
  event.respondWith(
    caches.match(request).then(
      (saved) =>
        saved ??
        fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone()
            event.waitUntil(caches.open(CACHE).then((cache) => cache.put(request, copy)))
          }
          return response
        }),
    ),
  )
})
