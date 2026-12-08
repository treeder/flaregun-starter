import { describe, it, expect } from 'vitest'
import { onRequestGet, onRequestPost } from '../functions/signout.js'
import { getCookieDomainCandidates, clearClientCookies, signOut } from '../public/components/auth-utils.js'

describe('Preview URL Cookie Clearing', () => {
  describe('auth-utils getCookieDomainCandidates', () => {
    it('generates preview subdomain and parent domain candidates for workers.dev', () => {
      const candidates = getCookieDomainCandidates('feature-branch.orgname.workers.dev')
      expect(candidates).toEqual([
        'feature-branch.orgname.workers.dev',
        '.feature-branch.orgname.workers.dev',
        'orgname.workers.dev',
        '.orgname.workers.dev',
      ])
      // PSL suffix workers.dev must NOT be included
      expect(candidates).not.toContain('workers.dev')
      expect(candidates).not.toContain('.workers.dev')
    })

    it('handles nested preview subdomains correctly', () => {
      const candidates = getCookieDomainCandidates('v2.feature.orgname.workers.dev')
      expect(candidates).toContain('v2.feature.orgname.workers.dev')
      expect(candidates).toContain('feature.orgname.workers.dev')
      expect(candidates).toContain('orgname.workers.dev')
      expect(candidates).not.toContain('workers.dev')
    })

    it('returns empty array for localhost and IP addresses', () => {
      expect(getCookieDomainCandidates('localhost')).toEqual([])
      expect(getCookieDomainCandidates('localhost:8787')).toEqual([])
      expect(getCookieDomainCandidates('127.0.0.1')).toEqual([])
      expect(getCookieDomainCandidates('192.168.1.5:8787')).toEqual([])
      expect(getCookieDomainCandidates('10.0.0.1')).toEqual([])
      expect(getCookieDomainCandidates('[::1]:8787')).toEqual([])
      expect(getCookieDomainCandidates(null)).toEqual([])
      expect(getCookieDomainCandidates(undefined)).toEqual([])
    })
  })

  describe('clearClientCookies and signOut', () => {
    it('sets expired cookies for all candidate domains and host', () => {
      const setCookies = []
      // Mock window and document
      const originalWindow = globalThis.window
      const originalDocument = globalThis.document

      globalThis.window = {
        location: {
          hostname: 'my-preview.orgname.workers.dev',
          href: '',
        },
      }
      globalThis.document = {
        get cookie() {
          return 'session=abc; other_cookie=xyz'
        },
        set cookie(val) {
          setCookies.push(val)
        },
      }

      try {
        clearClientCookies()
        // Should have set cookies for session
        expect(setCookies.length).toBeGreaterThan(0)
        expect(setCookies.some((c) => c.startsWith('session=;') && c.includes('orgname.workers.dev'))).toBe(true)
        expect(setCookies.some((c) => c.startsWith('session=;') && c.includes('my-preview.orgname.workers.dev'))).toBe(
          true,
        )
        // Should NOT clear unrelated cookies
        expect(setCookies.some((c) => c.startsWith('other_cookie=;'))).toBe(false)

        // Test signOut redirects to /signout
        signOut()
        expect(globalThis.window.location.href).toBe('/signout')
      } finally {
        globalThis.window = originalWindow
        globalThis.document = originalDocument
      }
    })
  })

  describe('functions/signout.js endpoint', () => {
    function createSignOutContext(request) {
      const store = new Map([['session-secret123', JSON.stringify({ id: 'secret123', userId: 'u1' })]])
      let putCalls = 0
      const kv = {
        store,
        get putCalls() {
          return putCalls
        },
        async get(key) {
          return store.has(key) ? store.get(key) : null
        },
        async put(key, value) {
          putCalls++
          store.set(key, value)
        },
        async delete(key) {
          store.delete(key)
        },
      }
      return {
        request,
        data: {
          kv,
          logger: { log() {}, error() {} },
        },
      }
    }

    it('clears preview url cookies, parent workers.dev cookies, and KV session on GET', async () => {
      const c = createSignOutContext(
        new Request('https://my-preview.orgname.workers.dev/signout', {
          headers: {
            host: 'my-preview.orgname.workers.dev',
            cookie: 'session=secret123',
          },
        }),
      )

      const res = await onRequestGet(c)
      expect(res.status).toBe(302)
      expect(res.headers.get('Location')).toBe('/')
      expect(c.data.kv.store.has('session-secret123')).toBe(false)
      expect(c.data.kv.putCalls).toBe(0)

      const setCookies = res.headers.getSetCookie?.() || []
      expect(setCookies.length).toBeGreaterThan(0)

      // Must include deletion for parent domain .orgname.workers.dev and orgname.workers.dev
      expect(setCookies.some((c) => c.includes('Domain=orgname.workers.dev'))).toBe(true)
      expect(setCookies.some((c) => c.includes('Domain=.orgname.workers.dev'))).toBe(true)

      // Must include deletion for preview subdomain
      expect(setCookies.some((c) => c.includes('Domain=my-preview.orgname.workers.dev'))).toBe(true)

      // Must include host-only deletion
      expect(setCookies.some((c) => c.startsWith('session=;') && !c.includes('Domain='))).toBe(true)

      // Must clear all target cookies
      for (const name of ['session']) {
        expect(setCookies.some((c) => c.startsWith(`${name}=;`))).toBe(true)
      }
    })

    it('handles POST requests identically to GET', async () => {
      const c = createSignOutContext(
        new Request('https://my-preview.orgname.workers.dev/signout', {
          method: 'POST',
          headers: {
            host: 'my-preview.orgname.workers.dev',
          },
        }),
      )

      const res = await onRequestPost(c)
      expect(res.status).toBe(302)
      expect(res.headers.get('Location')).toBe('/')
      const setCookies = res.headers.getSetCookie?.() || []
      expect(setCookies.some((c) => c.includes('Domain=orgname.workers.dev'))).toBe(true)
    })
  })
})
