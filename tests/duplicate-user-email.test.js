import { describe, test, expect } from 'vitest'
import { baseUrl } from './helper.js'
import { User, findOrCreateUserByEmail } from '../functions/data/users.js'

describe('Prevent duplicate users for the same email', () => {
  test('User model declares a case-insensitive unique email index', () => {
    const emailIdx = (User.indexes || []).find((idx) => idx?.unique && idx?.columns?.includes('LOWER(email)'))
    expect(emailIdx).toBeDefined()
    expect(emailIdx.name).toBe('users_email_lower_unique_idx')
  })

  test('sign-in component prevents Enter double-submit and guards in-flight emailStart requests', async () => {
    const res = await fetch(`${baseUrl}/components/sign-in.js`)
    expect(res.status).toBe(200)
    const code = await res.text()

    expect(code).not.toContain('@keyup=${this.keyUpHandler}')
    expect(code).toContain('submitting: { type: Boolean }')
    expect(code).toContain('if (this.submitting || this.success) return')
    expect(code).toContain('type="submit"')
  })

  test('concurrent /auth/email/start requests for the same email resolve to a single user record', async () => {
    const uniqueSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const lowerEmail = `race-dedupe-${uniqueSuffix}@example.com`
    const mixedEmail = `Race-Dedupe-${uniqueSuffix}@EXAMPLE.com`

    const responses = await Promise.all([
      fetch(`${baseUrl}/auth/email/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: lowerEmail }),
      }),
      fetch(`${baseUrl}/auth/email/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: mixedEmail }),
      }),
      fetch(`${baseUrl}/auth/email/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: lowerEmail }),
      }),
    ])

    const payloads = await Promise.all(
      responses.map(async (res) => {
        expect(res.status).toBe(200)
        return await res.json()
      }),
    )

    const userIds = []
    for (const payload of payloads) {
      expect(payload.link).toBeTruthy()
      const verifyRes = await fetch(payload.link, { redirect: 'manual' })
      expect(verifyRes.status).toBe(302)
      const setCookie = verifyRes.headers.get('set-cookie') || ''
      const cookieHeader = setCookie.split(';')[0]
      expect(cookieHeader).toContain('session=')

      const meRes = await fetch(`${baseUrl}/v1/users/me`, {
        headers: { Cookie: cookieHeader },
      })
      expect(meRes.status).toBe(200)
      const meData = await meRes.json()
      expect(meData.user?.email).toBe(lowerEmail)
      userIds.push(meData.user?.id)
    }

    expect(new Set(userIds).size).toBe(1)
  })

  test('findOrCreateUserByEmail recovers from UNIQUE constraint race and returns existing user', async () => {
    const winningUser = { id: 'winner-123', email: 'race@example.com', name: 'race' }
    let firstLookupCalls = 0
    const mockD1 = {
      async first() {
        firstLookupCalls++
        return firstLookupCalls === 1 ? null : winningUser
      },
      async insert() {
        throw new Error('D1_ERROR: UNIQUE constraint failed: users.email')
      },
    }

    const result = await findOrCreateUserByEmail(mockD1, 'Race@Example.com', { name: 'race' })
    expect(result.created).toBe(false)
    expect(result.user).toEqual(winningUser)
  })
})
