const CACHE_PREFIX = 'flaregun-pwa-'
const CACHE_NAME = `${CACHE_PREFIX}v1`
const OFFLINE_URL = '/offline.html'

const PRECACHE_URLS = [
  OFFLINE_URL,
  '/manifest.webmanifest',
  '/images/flaregun2.png',
  '/images/icons/icon-192.png',
  '/images/icons/icon-512.png',
  '/css/light.css',
  '/css/dark.css',
]

const BYPASS_EXACT = ['/auth', '/v1', '/mcp', '/signout']
const BYPASS_PREFIXES = ['/auth/', '/v1/', '/mcp/', '/signout/', '/r2/', '/@', '/__vite', '/node_modules/']

const STALE_WHILE_REVALIDATE_PREFIXES = ['/images/']
const NETWORK_FIRST_ASSET_PREFIXES = ['/css/', '/components/', '/js/']

function shouldBypass(pathname) {
  return BYPASS_EXACT.includes(pathname) || BYPASS_PREFIXES.some((prefix) => pathname.startsWith(prefix))
}

function isStaleWhileRevalidateAsset(pathname) {
  return (
    pathname === '/manifest.webmanifest' ||
    STALE_WHILE_REVALIDATE_PREFIXES.some((prefix) => pathname.startsWith(prefix))
  )
}

function isNetworkFirstAsset(pathname) {
  return NETWORK_FIRST_ASSET_PREFIXES.some((prefix) => pathname.startsWith(prefix))
}

async function precacheCoreAssets() {
  const cache = await caches.open(CACHE_NAME)
  await cache.addAll(PRECACHE_URLS)
  await self.skipWaiting()
}

async function cleanupOldCaches() {
  const keys = await caches.keys()
  await Promise.all(
    keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map((key) => caches.delete(key)),
  )
  await self.clients.claim()
}

async function cacheIfOk(request, response) {
  if (response && response.status === 200 && response.type === 'basic') {
    try {
      const cache = await caches.open(CACHE_NAME)
      await cache.put(request, response.clone())
    } catch {
      // Ignore cache write errors so the valid network response is still returned
    }
  }
  return response
}

async function handleNavigation(request) {
  try {
    return await fetch(request)
  } catch {
    const cache = await caches.open(CACHE_NAME)
    const fallback = await cache.match(OFFLINE_URL)
    if (fallback) return fallback
    return new Response('You are offline.', {
      status: 503,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    })
  }
}

async function networkFirst(request) {
  try {
    const response = await fetch(request)
    return await cacheIfOk(request, response)
  } catch {
    const cached = await caches.match(request)
    if (cached) return cached
    return new Response('Offline', { status: 503 })
  }
}

async function staleWhileRevalidate(request, event) {
  const cached = await caches.match(request)
  const revalidate = async () => {
    try {
      const response = await fetch(request)
      return await cacheIfOk(request, response)
    } catch {
      return cached || new Response('Offline', { status: 503 })
    }
  }

  if (cached) {
    event.waitUntil(revalidate())
    return cached
  }
  return await revalidate()
}

self.addEventListener('install', (event) => {
  event.waitUntil(precacheCoreAssets())
})

self.addEventListener('activate', (event) => {
  event.waitUntil(cleanupOldCaches())
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (shouldBypass(url.pathname)) return

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request))
    return
  }

  if (isStaleWhileRevalidateAsset(url.pathname)) {
    event.respondWith(staleWhileRevalidate(request, event))
    return
  }

  if (isNetworkFirstAsset(url.pathname)) {
    event.respondWith(networkFirst(request))
  }
})
