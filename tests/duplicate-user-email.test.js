import { describe, test, expect } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { D1 } from 'flaregun/d1.js'
import { Migrations } from 'migrations'
import { baseUrl } from './helper.js'
import { User, findUserByEmail, findOrCreateUserByEmail } from '../functions/data/users.js'

function createInMemoryD1() {
  const sqlite = new DatabaseSync(':memory:')
  const queries = []
  const binding = {
    prepare(sql) {
      let boundParams = []
      const stmt = sqlite.prepare(sql)
      return {
        bind(...params) {
          boundParams = params
          return this
        },
        async first(colName) {
          queries.push({ sql, params: [...boundParams] })
          const row = stmt.get(...boundParams)
          if (!row) return null
          return colName ? row[colName] : { ...row }
        },
        async all() {
          queries.push({ sql, params: [...boundParams] })
          const rows = stmt.all(...boundParams).map((r) => ({ ...r }))
          return { results: rows }
        },
        async run() {
          const upper = sql.trim().toUpperCase()
          if (upper.startsWith('PRAGMA') || upper.startsWith('SELECT') || upper.startsWith('EXPLAIN')) {
            const rows = stmt.all(...boundParams).map((r) => ({ ...r }))
            return { results: rows }
          }
          const info = stmt.run(...boundParams)
          return { success: true, meta: info, results: [] }
        },
      }
    },
  }
  return { sqlite, queries, d1: new D1(binding, { retries: 0 }) }
}

describe('Prevent duplicate users for the same email', () => {
  test('User model declares a partial unique index on non-empty email', () => {
    expect(User.properties.email?.index).toEqual({
      unique: true,
      where: "email IS NOT NULL AND email != ''",
    })
  })

  test('partial unique index allows multiple null and empty emails while preventing duplicate non-empty emails', async () => {
    const { sqlite, queries, d1 } = createInMemoryD1()
    try {
      const migrations = new Migrations(d1, [User])
      await migrations.run()

      // Multiple users with null or empty-string emails should be allowed
      await d1.insert(User, { id: 'u-null-1', email: null, name: 'Null One' })
      await d1.insert(User, { id: 'u-null-2', email: null, name: 'Null Two' })
      await d1.insert(User, { id: 'u-empty-1', email: '', name: 'Empty One' })
      await d1.insert(User, { id: 'u-empty-2', email: '', name: 'Empty Two' })

      const allBlank = await d1.all(User)
      expect(allBlank).toHaveLength(4)

      // Non-empty email must still enforce uniqueness
      await d1.insert(User, { id: 'u-alice-1', email: 'alice@example.com', name: 'Alice' })
      await expect(
        d1.insert(User, { id: 'u-alice-2', email: 'alice@example.com', name: 'Alice Duplicate' }),
      ).rejects.toThrow(/UNIQUE/i)

      // findUserByEmail should return null for blank/missing emails and find non-empty emails
      expect(await findUserByEmail(d1, '')).toBeNull()
      expect(await findUserByEmail(d1, '   ')).toBeNull()
      expect(await findUserByEmail(d1, null)).toBeNull()

      queries.length = 0
      const found = await findUserByEmail(d1, 'Alice@Example.com')
      expect(found?.id).toBe('u-alice-1')
      expect(queries).toHaveLength(1)

      // Verify the actual query emitted by findUserByEmail hits the partial index (not a full table scan)
      const plan = sqlite.prepare(`EXPLAIN QUERY PLAN ${queries[0].sql}`).all(...queries[0].params)
      expect(plan.map((r) => r.detail).join('\n')).toContain('USING INDEX users_email_idx')
    } finally {
      sqlite.close()
    }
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

  test('findOrCreateUserByEmail recovers when UNIQUE appears only in err.cause.message', async () => {
    const winningUser = { id: 'winner-cause', email: 'cause@example.com', name: 'cause' }
    let firstLookupCalls = 0
    const mockD1 = {
      async first() {
        firstLookupCalls++
        return firstLookupCalls === 1 ? null : winningUser
      },
      async insert() {
        throw new Error('D1_ERROR', {
          cause: new Error('UNIQUE constraint failed: users.email'),
        })
      },
    }

    const result = await findOrCreateUserByEmail(mockD1, 'Cause@Example.com', { name: 'cause' })
    expect(result.created).toBe(false)
    expect(result.user).toEqual(winningUser)
  })

  test('findOrCreateUserByEmail rethrows non-UNIQUE constraint and transient DB errors', async () => {
    const nonUniqueErrors = [
      new Error('D1_ERROR: NOT NULL constraint failed: users.id'),
      new Error('D1_ERROR: CHECK constraint failed: users'),
      new Error('D1_ERROR: database is locked'),
    ]

    for (const dbErr of nonUniqueErrors) {
      let lookupCalls = 0
      const mockD1 = {
        async first() {
          lookupCalls++
          return null
        },
        async insert() {
          throw dbErr
        },
      }

      await expect(findOrCreateUserByEmail(mockD1, 'fail@example.com', { name: 'fail' })).rejects.toThrow(dbErr.message)
      expect(lookupCalls).toBe(1)
    }
  })
})
