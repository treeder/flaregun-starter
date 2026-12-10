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
      index: {
        unique: true,
        where: "email IS NOT NULL AND email != ''",
      },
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
}

export async function findUserByEmail(d1, email) {
  const normalized = String(email || '')
    .trim()
    .toLowerCase()
  if (!normalized) return null

  return (
    (await d1.first(User, {
      where: [
        ['email', '=', normalized],
        ['email', 'IS NOT NULL'],
        ['email', '!=', ''],
      ],
    })) || null
  )
}

function isUniqueConstraintError(err) {
  const msg = [err?.message, err?.cause?.message, err?.code].filter(Boolean).join(' ').toUpperCase()
  return msg.includes('UNIQUE')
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
      const winner = (await findUserByEmail(d1, normalized)) || (defaults.id ? await d1.get(User, defaults.id) : null)
      if (winner) {
        return { user: winner, created: false }
      }
    }
    throw err
  }
}
