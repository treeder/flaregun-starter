import vm from 'node:vm'
import { test, expect } from 'vitest'
import { baseUrl } from './helper.js'

function readPngDimensions(buffer) {
  const view = new DataView(buffer)
  // Verify PNG signature (89 50 4E 47 0D 0A 1A 0A)
  expect(view.getUint32(0)).toBe(0x89504e47)
  expect(view.getUint32(4)).toBe(0x0d0a1a0a)
  return {
    width: view.getUint32(16),
    height: view.getUint32(20),
  }
}

function createSwHarness(swCode, { fetchImpl, failCachePut = false, initialCaches = {} } = {}) {
  const listeners = new Map()
  const stores = new Map()
  let skipWaitingCalled = false
  let claimCalled = false

  for (const [name, entries] of Object.entries(initialCaches)) {
    stores.set(name, new Map(Object.entries(entries)))
  }

  function makeCache(name) {
    if (!stores.has(name)) stores.set(name, new Map())
    const map = stores.get(name)
    return {
      async addAll(urls) {
        for (const u of urls) {
          map.set(u, await fetchImpl(new URL(u, 'https://example.com').href))
        }
      },
      async put(req, res) {
        if (failCachePut) throw new DOMException('Quota exceeded', 'QuotaExceededError')
        const key = typeof req === 'string' ? req : new URL(req.url).pathname
        map.set(key, res)
      },
      async match(req) {
        const key = typeof req === 'string' ? req : new URL(req.url).pathname
        return map.get(key)
      },
    }
  }

  const caches = {
    async open(name) {
      return makeCache(name)
    },
    async keys() {
      return [...stores.keys()]
    },
    async delete(name) {
      return stores.delete(name)
    },
    async match(req) {
      const key = typeof req === 'string' ? req : new URL(req.url).pathname
      for (const map of stores.values()) {
        if (map.has(key)) return map.get(key)
      }
      return undefined
    },
  }

  const selfObj = {
    location: new URL('https://example.com/sw.js'),
    addEventListener(type, fn) {
      listeners.set(type, fn)
    },
    async skipWaiting() {
      skipWaitingCalled = true
    },
    clients: {
      async claim() {
        claimCalled = true
      },
    },
  }

  const context = vm.createContext({
    self: selfObj,
    caches,
    fetch: fetchImpl,
    Response,
    URL,
    Promise,
  })
  vm.runInContext(swCode, context)

  async function dispatchLifecycle(type) {
    const promises = []
    listeners.get(type)?.({ waitUntil: (p) => promises.push(p) })
    await Promise.all(promises)
  }

  function dispatchFetch(url, { method = 'GET', mode = 'cors' } = {}) {
    let responsePromise = null
    const background = []
    listeners.get('fetch')?.({
      request: { url, method, mode },
      respondWith: (p) => {
        responsePromise = p
      },
      waitUntil: (p) => {
        background.push(p)
      },
    })
    return {
      intercepted: responsePromise !== null,
      responsePromise,
      waitBackground: () => Promise.all(background),
    }
  }

  return {
    stores,
    dispatchLifecycle,
    dispatchFetch,
    get skipWaitingCalled() {
      return skipWaitingCalled
    },
    get claimCalled() {
      return claimCalled
    },
    precacheUrls: vm.runInContext('PRECACHE_URLS', context),
    cacheName: vm.runInContext('CACHE_NAME', context),
  }
}

function makeBasicResponse(body, status = 200, headers = {}) {
  const res = new Response(body, { status, headers })
  Object.defineProperty(res, 'type', { value: 'basic' })
  return res
}

test('HTML layout includes PWA manifest, theme-color, apple-touch-icon, and registration script', async () => {
  const res = await fetch(`${baseUrl}/`)
  expect(res.status).toBe(200)
  const html = await res.text()

  expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest" />')
  expect(html).toContain('<link rel="apple-touch-icon" href="/images/icons/apple-touch-icon.png" />')
  expect(html).toContain('<meta name="theme-color" content="#6200ea" media="(prefers-color-scheme: light)" />')
  expect(html).toContain('<meta name="theme-color" content="#121212" media="(prefers-color-scheme: dark)" />')
  expect(html).toContain("import '/js/pwa.js'")
})

test('web app manifest is valid and all declared icons exist with exact PNG dimensions', async () => {
  const res = await fetch(`${baseUrl}/manifest.webmanifest`)
  expect(res.status).toBe(200)

  const manifest = await res.json()
  expect(manifest.name).toBe('Flaregun Starter Kit')
  expect(manifest.short_name).toBe('Flaregun')
  expect(manifest.start_url).toBe('/')
  expect(manifest.display).toBe('standalone')
  expect(manifest.theme_color).toBe('#6200ea')
  expect(manifest.background_color).toBe('#f8f9fa')
  expect(Array.isArray(manifest.icons)).toBe(true)

  const purposes = new Set(manifest.icons.map((icon) => icon.purpose))
  expect(purposes.has('any')).toBe(true)
  expect(purposes.has('maskable')).toBe(true)

  for (const icon of manifest.icons) {
    const iconRes = await fetch(`${baseUrl}${icon.src}`)
    expect(iconRes.status).toBe(200)
    expect(iconRes.headers.get('content-type')).toContain('image/png')
    const [expectedW, expectedH] = icon.sizes.split('x').map(Number)
    const { width, height } = readPngDimensions(await iconRes.arrayBuffer())
    expect(width).toBe(expectedW)
    expect(height).toBe(expectedH)
  }

  const appleIconRes = await fetch(`${baseUrl}/images/icons/apple-touch-icon.png`)
  expect(appleIconRes.status).toBe(200)
  expect(appleIconRes.headers.get('content-type')).toContain('image/png')
  const appleDims = readPngDimensions(await appleIconRes.arrayBuffer())
  expect(appleDims).toEqual({ width: 180, height: 180 })
})

test('service worker assets, registration module, and offline fallback page all return HTTP 200', async () => {
  const swRes = await fetch(`${baseUrl}/sw.js`)
  expect(swRes.status).toBe(200)
  expect(swRes.headers.get('content-type')).toMatch(/javascript/)
  const swCode = await swRes.text()

  const harness = createSwHarness(swCode, { fetchImpl: async () => makeBasicResponse('ok') })
  expect(harness.precacheUrls.length).toBeGreaterThan(0)
  for (const precacheUrl of harness.precacheUrls) {
    const assetRes = await fetch(`${baseUrl}${precacheUrl}`)
    expect(assetRes.status, `PRECACHE_URLS entry ${precacheUrl} must return 200`).toBe(200)
  }

  const pwaRes = await fetch(`${baseUrl}/js/pwa.js`)
  expect(pwaRes.status).toBe(200)
  expect(pwaRes.headers.get('content-type')).toMatch(/javascript/)
  const pwaCode = await pwaRes.text()
  expect(pwaCode).toContain("navigator.serviceWorker.register('/sw.js'")

  const offlineRes = await fetch(`${baseUrl}/offline.html`)
  expect(offlineRes.status).toBe(200)
  expect(offlineRes.headers.get('content-type')).toContain('text/html')
  const offlineHtml = await offlineRes.text()
  expect(offlineHtml).toContain('offline')
  expect(offlineHtml).toContain('id="retry-btn"')
})

test('service worker handles lifecycle, bypasses dynamic routes, falls back offline, and tolerates cache failures', async () => {
  const swCode = await (await fetch(`${baseUrl}/sw.js`)).text()
  let networkOnline = true

  const harness = createSwHarness(swCode, {
    initialCaches: {
      'flaregun-pwa-v0': { '/stale.css': makeBasicResponse('old') },
      'other-app-cache': { '/keep': makeBasicResponse('keep') },
    },
    fetchImpl: async (req) => {
      if (!networkOnline) throw new TypeError('Failed to fetch')
      const url = typeof req === 'string' ? req : req.url
      const pathname = new URL(url).pathname
      if (pathname === '/offline.html') return makeBasicResponse('<html>offline fallback</html>')
      if (pathname === '/css/partial.css') return makeBasicResponse('partial', 206)
      return makeBasicResponse(`live:${pathname}`)
    },
  })

  // Install precaches all declared shell assets and calls skipWaiting
  await harness.dispatchLifecycle('install')
  expect(harness.skipWaitingCalled).toBe(true)
  expect(harness.stores.get(harness.cacheName)?.has('/offline.html')).toBe(true)

  // Activate deletes outdated flaregun-pwa-* caches while preserving unrelated caches
  await harness.dispatchLifecycle('activate')
  expect(harness.claimCalled).toBe(true)
  expect(harness.stores.has('flaregun-pwa-v0')).toBe(false)
  expect(harness.stores.has('other-app-cache')).toBe(true)

  // Dynamic/auth/API/dev routes, non-GET methods, and cross-origin requests are bypassed
  const bypassedUrls = [
    'https://example.com/auth',
    'https://example.com/auth/email/start',
    'https://example.com/v1',
    'https://example.com/v1/products',
    'https://example.com/mcp',
    'https://example.com/mcp/sse',
    'https://example.com/signout',
    'https://example.com/signout/all',
    'https://example.com/r2/avatars/1.png',
    'https://example.com/@vite/client',
    'https://cdn.jsdelivr.net/npm/lit@3/index.js',
  ]
  for (const url of bypassedUrls) {
    expect(harness.dispatchFetch(url).intercepted, `Expected ${url} to bypass SW`).toBe(false)
  }
  expect(harness.dispatchFetch('https://example.com/css/light.css', { method: 'POST' }).intercepted).toBe(false)

  // Navigation online returns live HTML without caching it; offline falls back to /offline.html
  const navOnline = harness.dispatchFetch('https://example.com/products', { mode: 'navigate' })
  expect(navOnline.intercepted).toBe(true)
  expect(await (await navOnline.responsePromise).text()).toBe('live:/products')
  expect(harness.stores.get(harness.cacheName)?.has('/products')).toBe(false)

  networkOnline = false
  const navOffline = harness.dispatchFetch('https://example.com/orders', { mode: 'navigate' })
  expect(navOffline.intercepted).toBe(true)
  expect(await (await navOffline.responsePromise).text()).toBe('<html>offline fallback</html>')

  // 206 Partial Content is returned directly without attempting cache.put()
  networkOnline = true
  const partial = harness.dispatchFetch('https://example.com/css/partial.css')
  const partialRes = await partial.responsePromise
  expect(partialRes.status).toBe(206)
  expect(harness.stores.get(harness.cacheName)?.has('/css/partial.css')).toBe(false)

  // Cache write errors (e.g. QuotaExceededError) do not discard valid 200 network responses
  const failingCacheHarness = createSwHarness(swCode, {
    failCachePut: true,
    fetchImpl: async () => makeBasicResponse('fresh-css', 200),
  })
  const cssFetch = failingCacheHarness.dispatchFetch('https://example.com/css/styles.css')
  const cssRes = await cssFetch.responsePromise
  expect(cssRes.status).toBe(200)
  expect(await cssRes.text()).toBe('fresh-css')

  // networkFirst serves cached CSS/JS when offline, and returns 503 when uncached offline
  const cachedCssFetch = harness.dispatchFetch('https://example.com/css/app.css')
  expect(await (await cachedCssFetch.responsePromise).text()).toBe('live:/css/app.css')

  networkOnline = false
  const offlineCssHit = harness.dispatchFetch('https://example.com/css/app.css')
  const offlineCssHitRes = await offlineCssHit.responsePromise
  expect(offlineCssHitRes.status).toBe(200)
  expect(await offlineCssHitRes.text()).toBe('live:/css/app.css')

  const offlineCssMiss = harness.dispatchFetch('https://example.com/css/uncached.css')
  const offlineCssMissRes = await offlineCssMiss.responsePromise
  expect(offlineCssMissRes.status).toBe(503)

  // staleWhileRevalidate serves cached image immediately and updates cache in background
  networkOnline = true
  let iconVersion = 'icon-v1'
  const swrHarness = createSwHarness(swCode, {
    initialCaches: {
      [harness.cacheName]: { '/images/logo.png': makeBasicResponse(iconVersion) },
    },
    fetchImpl: async () => makeBasicResponse(iconVersion),
  })
  iconVersion = 'icon-v2'
  const swrFetch = swrHarness.dispatchFetch('https://example.com/images/logo.png')
  expect(swrFetch.intercepted).toBe(true)
  expect(await (await swrFetch.responsePromise).text()).toBe('icon-v1')
  await swrFetch.waitBackground()
  const updatedCached = swrHarness.stores.get(harness.cacheName)?.get('/images/logo.png')
  expect(await updatedCached.text()).toBe('icon-v2')
})
