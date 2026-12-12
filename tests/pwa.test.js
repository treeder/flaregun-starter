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

test('service worker, registration module, and offline fallback page are served', async () => {
  const swRes = await fetch(`${baseUrl}/sw.js`)
  expect(swRes.status).toBe(200)
  expect(swRes.headers.get('content-type')).toMatch(/javascript/)
  const swCode = await swRes.text()
  expect(swCode).toContain("addEventListener('install'")
  expect(swCode).toContain("addEventListener('activate'")
  expect(swCode).toContain("addEventListener('fetch'")
  expect(swCode).toContain("const OFFLINE_URL = '/offline.html'")
  expect(swCode).toContain("'/auth/'")
  expect(swCode).toContain("'/v1/'")
  expect(swCode).toContain("'/mcp/'")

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
