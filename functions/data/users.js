// Define your models as classes with a static properties attribute:
export class User {
  static table = 'users'
  static properties = {
    id: {
      type: String,
      primaryKey: true,
    },
    createdAt: {
      type: Date,
    },
    updatedAt: {
      type: Date,
    },
    name: {
      type: String,
    },
    email: {
      type: String,
    },
    age: {
      type: Number,
    },
    image: {
      type: String,
    },
    data: {
      type: Object,
    },
  }
  static indexes = [
    {
      name: 'users_email_lower_unique_idx',
      columns: ['LOWER(email)'],
      unique: true,
      where: "email IS NOT NULL AND TRIM(email) != ''",
    },
  ]
}

export async function findUserByEmail(d1, email) {
  const normalized = String(email || '')
    .trim()
    .toLowerCase()
  if (!normalized) return null

  const direct = await d1.first(User, { where: { email: normalized } })
  if (direct) return direct

  const canPrepare = typeof d1.prepare === 'function' && (!('db' in d1) || typeof d1.db?.prepare === 'function')
  if (canPrepare) {
    const row = await d1.prepare(`SELECT * FROM ${User.table} WHERE LOWER(email) = ? LIMIT 1`).bind(normalized).first()
    if (row) {
      if (typeof d1.parseResults === 'function') {
        d1.parseResults(User, { model: User }, [row])
      }
      return row
    }
  }
  return null
}

function isUniqueConstraintError(err) {
  const msg = String(err?.message || err?.cause?.message || '').toUpperCase()
  return msg.includes('UNIQUE') || msg.includes('CONSTRAINT')
}

export async function findOrCreateUserByEmail(d1, email, defaults = {}) {
  const normalized = String(email || '')
    .trim()
    .toLowerCase()
  if (!normalized) return { user: null, created: false }

  const existing = await findUserByEmail(d1, normalized)
  if (existing) {
    return { user: existing, created: false }
  }

  try {
    const inserted = await d1.insert(User, {
      ...defaults,
      email: normalized,
    })
    const createdUser = inserted?.object || inserted
    return { user: createdUser, created: true }
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      const winner = await findUserByEmail(d1, normalized)
      if (winner) {
        return { user: winner, created: false }
      }
    }
    throw err
  }
}
