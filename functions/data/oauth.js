import { nanoid } from 'nanoid'

export const OAUTH_SCOPES = ['mcp', 'read', 'write']
export const DEFAULT_OAUTH_SCOPES = ['mcp', 'read', 'write']

export const OAUTH_SCOPE_DESCRIPTIONS = {
  mcp: {
    label: 'Connect via MCP',
    description: 'Discover and invoke tools, resources, and prompts on the /mcp endpoint.',
  },
  read: {
    label: 'Read your data',
    description: 'View your profile, products, reviews, and orders.',
  },
  write: {
    label: 'Create & modify data',
    description: 'Create, update, or delete your products, post reviews, and place orders.',
  },
}

export const OAUTH_CLIENT_ID_PREFIX = 'fg_client_'
export const OAUTH_CLIENT_SECRET_PREFIX = 'fg_secret_'
export const OAUTH_CODE_PREFIX = 'fg_code_'
export const OAUTH_ACCESS_TOKEN_PREFIX = 'fg_oat_'
export const OAUTH_REFRESH_TOKEN_PREFIX = 'fg_ort_'

export const AUTH_CODE_TTL_SECONDS = 300
export const CONSENT_TTL_SECONDS = 600
export const ACCESS_TOKEN_TTL_SECONDS = 3600
export const REFRESH_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30

export class OAuthClient {
  static table = 'oauthClients'
  static properties = {
    id: {
      type: String,
      primaryKey: true,
    },
    name: {
      type: String,
    },
    clientSecretHash: {
      type: String,
    },
    data: {
      type: Object,
    },
    createdAt: {
      type: Date,
    },
    updatedAt: {
      type: Date,
    },
  }
}

export class OAuthToken {
  static table = 'oauthTokens'
  static properties = {
    id: {
      type: String,
      primaryKey: true,
    },
    userId: {
      type: String,
      index: true,
    },
    clientId: {
      type: String,
      index: true,
    },
    accessTokenHash: {
      type: String,
      index: { unique: true },
    },
    refreshTokenHash: {
      type: String,
      index: { unique: true },
    },
    expiresAt: {
      type: Date,
    },
    refreshExpiresAt: {
      type: Date,
    },
    lastUsedAt: {
      type: Date,
    },
    data: {
      type: Object,
    },
    createdAt: {
      type: Date,
    },
    updatedAt: {
      type: Date,
    },
  }
}

export class OAuthCode {
  static table = 'oauthCodes'
  static properties = {
    id: {
      type: String,
      primaryKey: true,
    },
    kind: {
      type: String,
      index: true,
    },
    expiresAt: {
      type: Date,
      index: true,
    },
    data: {
      type: Object,
    },
    createdAt: {
      type: Date,
    },
    updatedAt: {
      type: Date,
    },
  }
}

export function generateOAuthClientId() {
  return `${OAUTH_CLIENT_ID_PREFIX}${nanoid(24)}`
}

export function generateOAuthClientSecret() {
  return `${OAUTH_CLIENT_SECRET_PREFIX}${nanoid(32)}`
}

export function generateAuthCode() {
  return `${OAUTH_CODE_PREFIX}${nanoid(32)}`
}

export function generateAccessToken() {
  return `${OAUTH_ACCESS_TOKEN_PREFIX}${nanoid(32)}`
}

export function generateRefreshToken() {
  return `${OAUTH_REFRESH_TOKEN_PREFIX}${nanoid(32)}`
}

export async function sha256Hex(value) {
  const bytes = new TextEncoder().encode(String(value))
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

export async function sha256Base64Url(value) {
  const bytes = new TextEncoder().encode(String(value))
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  let binary = ''
  for (const b of new Uint8Array(digest)) {
    binary += String.fromCharCode(b)
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function timingSafeEqual(a, b) {
  const strA = String(a ?? '')
  const strB = String(b ?? '')
  const bytesA = new TextEncoder().encode(strA)
  const bytesB = new TextEncoder().encode(strB)
  const maxLen = Math.max(bytesA.length, bytesB.length)
  let diff = bytesA.length ^ bytesB.length
  for (let i = 0; i < maxLen; i++) {
    diff |= (bytesA[i] || 0) ^ (bytesB[i] || 0)
  }
  return diff === 0
}

const PKCE_VERIFIER_RE = /^[A-Za-z0-9._~-]{43,128}$/

export async function verifyPkceS256(codeVerifier, codeChallenge) {
  if (typeof codeVerifier !== 'string' || typeof codeChallenge !== 'string') return false
  if (!PKCE_VERIFIER_RE.test(codeVerifier) || !codeChallenge) return false
  const computed = await sha256Base64Url(codeVerifier)
  return timingSafeEqual(computed, codeChallenge)
}

export function getOAuthTokenScopes(record) {
  const scopes = record?.data?.scopes
  return Array.isArray(scopes) ? scopes : DEFAULT_OAUTH_SCOPES
}

export function isOAuthAccessToken(rawToken) {
  return typeof rawToken === 'string' && rawToken.startsWith(OAUTH_ACCESS_TOKEN_PREFIX)
}

export async function cacheOAuthToken(c, record) {
  if (!record?.accessTokenHash || !record?.expiresAt) return
  const remainingSec = Math.floor((new Date(record.expiresAt).getTime() - Date.now()) / 1000)
  if (remainingSec < 60) return
  await c.data.kv.putJSON(`oauthToken:${record.accessTokenHash}`, record, {
    expirationTtl: Math.min(remainingSec, ACCESS_TOKEN_TTL_SECONDS),
  })
}

export async function resolveOAuthToken(c, rawToken) {
  if (!isOAuthAccessToken(rawToken)) return null
  const tokenHash = await sha256Hex(rawToken)
  const cacheKey = `oauthToken:${tokenHash}`

  let record = await c.data.kv.getJSON(cacheKey)
  if (!record) {
    record = await c.data.d1.first(OAuthToken, { where: { accessTokenHash: tokenHash } })
    if (record) {
      await cacheOAuthToken(c, record)
    }
  }

  if (!record) return null

  if (!record.expiresAt || new Date(record.expiresAt).getTime() <= Date.now()) {
    return null
  }

  const lastUsed = record.lastUsedAt ? new Date(record.lastUsedAt).getTime() : 0
  if (Date.now() - lastUsed > 60_000) {
    const nowIso = new Date().toISOString()
    c.waitUntil(
      (async () => {
        try {
          const res = await c.data.d1
            .prepare('UPDATE oauthTokens SET lastUsedAt = ?, updatedAt = ? WHERE id = ? AND accessTokenHash = ?')
            .bind(nowIso, nowIso, record.id, record.accessTokenHash)
            .run()
          if (res?.meta?.changes > 0) {
            await cacheOAuthToken(c, { ...record, lastUsedAt: nowIso })
          }
        } catch (err) {
          c.data.logger.log('Failed to touch oauthToken lastUsedAt', err)
        }
      })(),
    )
  }

  return record
}

export async function storeSingleUseOAuthCode(c, kind, rawToken, payload, ttlSeconds) {
  const codeHash = await sha256Hex(rawToken)
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000)
  await c.data.d1.insert(OAuthCode, {
    id: codeHash,
    kind,
    expiresAt,
    data: payload,
  })
  c.waitUntil(
    (async () => {
      try {
        await c.data.d1.prepare('DELETE FROM oauthCodes WHERE expiresAt <= ?').bind(new Date().toISOString()).run()
      } catch (err) {
        c.data.logger.log('Failed to prune expired oauthCodes', err)
      }
    })(),
  )
}

export async function consumeSingleUseOAuthCode(c, kind, rawToken) {
  if (typeof rawToken !== 'string' || !rawToken) return null
  const codeHash = await sha256Hex(rawToken)
  const row = await c.data.d1
    .prepare('DELETE FROM oauthCodes WHERE id = ? AND kind = ? RETURNING data, expiresAt')
    .bind(codeHash, kind)
    .first()
  if (!row) return null
  if (!row.expiresAt || new Date(row.expiresAt).getTime() <= Date.now()) {
    return null
  }
  if (typeof row.data === 'string') {
    try {
      return JSON.parse(row.data)
    } catch {
      return null
    }
  }
  return row.data || null
}

export async function revokeOAuthTokenRecord(c, record) {
  if (!record) return
  if (record.accessTokenHash) {
    await c.data.kv.delete(`oauthToken:${record.accessTokenHash}`)
  }
  await c.data.d1.delete(OAuthToken, record.id)
}

export function formatOAuthToken(record) {
  return {
    id: record.id,
    clientId: record.clientId,
    clientName: record.data?.clientName || record.clientId,
    clientUri: record.data?.clientUri || null,
    isCimd: Boolean(record.data?.isCimd),
    scopes: getOAuthTokenScopes(record),
    resource: record.data?.resource || null,
    lastUsedAt: record.lastUsedAt || null,
    expiresAt: record.expiresAt || null,
    refreshExpiresAt: record.refreshExpiresAt || null,
    createdAt: record.createdAt || null,
  }
}
