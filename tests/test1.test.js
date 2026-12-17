import { test, expect } from 'vitest'
import { c, baseUrl } from './helper.js'

test('test1 - /v1/users removed and /v1/users/me requires auth', async () => {
  // Unauthenticated /v1/users endpoints are removed
  const removedPost = await fetch(`${baseUrl}/v1/users`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ user: { name: 'John Wick', email: 'john@wick.com' } }),
  })
  expect(removedPost.status).toBe(404)

  const removedGet = await fetch(`${baseUrl}/v1/users/some-id`)
  expect(removedGet.status).toBe(404)

  // Authenticate and verify /v1/users/me works
  const email = `john-${Date.now()}@wick.com`
  const startRes = await fetch(`${baseUrl}/auth/email/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  })
  expect(startRes.status).toBe(200)
  const startData = await startRes.json()
  const verifyRes = await fetch(startData.link, { redirect: 'manual' })
  const setCookieHeaders = verifyRes.headers.getSetCookie?.() || [verifyRes.headers.get('set-cookie')].filter(Boolean)
  const cookieHeader = setCookieHeaders.map((sc) => sc.split(';')[0]).join('; ')

  let r = await c.api.fetch(`/v1/users/me`, {
    method: 'POST',
    headers: { Cookie: cookieHeader },
    body: { user: { name: 'John Wick' } },
  })
  expect(r.user).toBeDefined()
  expect(r.user.name).toBe('John Wick')

  r = await c.api.fetch(`/v1/users/me`, {
    headers: { Cookie: cookieHeader },
  })
  expect(r.user).toBeDefined()
  expect(r.user.name).toBe('John Wick')
  expect(r.user.email).toBe(email)
})

test('signin page renders centered layout and starter component', async () => {
  const res = await fetch(`${baseUrl}/signin`)
  expect(res.status).toBe(200)
  const html = await res.text()
  expect(html).toContain('Sign In - Flaregun')
  expect(html).toContain('<h1 class="headline-medium mb24"')
  expect(html).toContain('flex col aic jcc')
  expect(html).toContain('/components/sign-in.js')
  expect(html).toContain('<sign-in baseURL="/auth" afterLoginHref="/"></sign-in>')

  const compRes = await fetch(`${baseUrl}/components/sign-in.js`)
  expect(compRes.status).toBe(200)
  const compCode = await compRes.text()
  expect(compCode).toContain("customElements.define('sign-in', SignIn)")
  expect(compCode).toContain('md-card')
  expect(compCode).toContain('Check your email')
  expect(compCode).toContain('mark_email_unread')
  expect(compCode).toContain('Verify &amp; Sign In')
  expect(compCode).toContain('resendEmail')
  expect(compCode).toContain('resetEmailForm')
  expect(compCode).toContain('md-divider')
})

test('styles define white card on off-white background', async () => {
  const cssRes = await fetch(`${baseUrl}/css/styles.css`)
  expect(cssRes.status).toBe(200)
  const cssText = await cssRes.text()
  expect(cssText).toContain('--md-card-container-color')
  expect(cssText).toContain('md-card')

  const lightRes = await fetch(`${baseUrl}/css/light.css`)
  expect(lightRes.status).toBe(200)
  const lightText = await lightRes.text()
  expect(lightText).toContain('--md-sys-color-background: #f8f9fa')
  expect(lightText).toContain('--md-sys-color-surface: #ffffff')
  expect(lightText).toContain('--md-card-container-color: #ffffff')
  expect(lightText).toContain('--md-sys-color-success: #156f36')
  expect(lightText).toContain('--success-color: var(--md-sys-color-success)')

  const darkRes = await fetch(`${baseUrl}/css/dark.css`)
  expect(darkRes.status).toBe(200)
  const darkText = await darkRes.text()
  expect(darkText).toContain('--md-card-container-color: rgb(18 18 18)')
  expect(darkText).toContain('--md-sys-color-success: #6ee799')
  expect(darkText).toContain('--success-color: var(--md-sys-color-success)')
})

test('navbar includes vertical padding and aligned inner container gutter', async () => {
  const res = await fetch(`${baseUrl}/`)
  expect(res.status).toBe(200)
  const html = await res.text()
  expect(html).toContain('<header class="topnav">')
  expect(html).toContain('<div class="topnav-inner">')

  const cssRes = await fetch(`${baseUrl}/css/styles.css`)
  expect(cssRes.status).toBe(200)
  const cssText = await cssRes.text()
  expect(cssText).toMatch(/\.topnav\s*\{[^}]*padding-block:\s*16px;/)
  expect(cssText).toMatch(/\.topnav-inner\s*\{[^}]*padding-inline:\s*var\(--page-gutter\);/)
})
