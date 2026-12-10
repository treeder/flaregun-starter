import { Migrations } from 'migrations'
import { ApiKey } from './apiKeys.js'
import { Order } from './orders.js'
import { Product } from './products.js'
import { Review } from './reviews.js'
import { User } from './users.js'

export async function runMigrations(c) {
  let migrations = new Migrations(c.data.d1, [
    User,
    Product,
    Review,
    Order,
    ApiKey,
    {
      id: 'dedupe-and-unique-user-email-v1',
      up: async (db) => {
        const res = await db
          .prepare(`SELECT id, email, createdAt FROM users WHERE email IS NOT NULL AND TRIM(email) != ''`)
          .all()
        const rows = res?.results || []
        const byEmail = new Map()
        for (const row of rows) {
          const normalized = String(row.email).trim().toLowerCase()
          if (!byEmail.has(normalized)) byEmail.set(normalized, [])
          byEmail.get(normalized).push(row)
        }

        const refTables = ['products', 'reviews', 'orders', 'apiKeys']
        for (const group of byEmail.values()) {
          if (group.length <= 1) continue
          group.sort((a, b) => {
            const timeA = String(a.createdAt || '')
            const timeB = String(b.createdAt || '')
            if (timeA !== timeB) return timeA.localeCompare(timeB)
            return String(a.id || '').localeCompare(String(b.id || ''))
          })
          const [keep, ...duplicates] = group
          for (const dup of duplicates) {
            for (const table of refTables) {
              try {
                await db.prepare(`UPDATE ${table} SET userId = ? WHERE userId = ?`).bind(keep.id, dup.id).run()
              } catch {}
            }
            await db.prepare(`DELETE FROM users WHERE id = ?`).bind(dup.id).run()
          }
        }

        await db
          .prepare(
            `UPDATE users SET email = LOWER(TRIM(email)) WHERE email IS NOT NULL AND email != LOWER(TRIM(email))`,
          )
          .run()

        await db
          .prepare(
            `CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_unique_idx ON users (LOWER(email)) WHERE email IS NOT NULL AND TRIM(email) != ''`,
          )
          .run()
      },
    },
  ])
  await migrations.run()
}
