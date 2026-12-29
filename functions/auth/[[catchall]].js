import { Passkeys } from 'passkeys'
import { APIError } from 'api'
import { hostURL, domainLevels } from '../utils.js'
import { isoBase64URL } from '@simplewebauthn/server/helpers'
import { findOrCreateUserByEmail } from '../data/users.js'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function getStoredCredentialId(record) {
  if (!record || typeof record !== 'object') return null
  const raw = record.id ?? record.credentialID
  if (typeof raw === 'string' && raw) return raw
  if (raw && typeof raw === 'object') {
    try {
      const bytes = raw instanceof Uint8Array ? raw : Uint8Array.from(Object.values(raw))
      if (bytes.length > 0) {
        return isoBase64URL.fromBuffer(bytes)
      }
    } catch {}
  }
  return null
}

function matchesAuthenticatedUserId(providedUserId, authUserId) {
  if (typeof providedUserId === 'number' && Number.isFinite(providedUserId)) {
    return String(providedUserId) === authUserId
  }
  if (typeof providedUserId !== 'string' || !providedUserId) return false
  if (providedUserId === authUserId) return true
  const trimmed = isoBase64URL.trimPadding(providedUserId)
  if (trimmed && isoBase64URL.isBase64URL(trimmed)) {
    try {
      if (isoBase64URL.toUTF8String(trimmed) === authUserId) return true
    } catch {}
  }
  return false
}

function replaceJsonRequestBody(c, body) {
  const headers = new Headers(c.request.headers)
  headers.set('content-type', 'application/json')
  headers.delete('content-length')
  return {
    ...c,
    request: new Request(c.request.url, {
      method: c.request.method,
      headers,
      body: JSON.stringify(body),
    }),
  }
}

function sanitizeRedirectLocation(rawLocation, origin) {
  if (!rawLocation) return '/'
  const loc = String(rawLocation).trim()
  if (/[\x00-\x1f\x7f]/.test(loc)) return '/'
  if (loc.startsWith('/') && !loc.startsWith('//') && !loc.startsWith('/\\')) {
    return loc
  }
  try {
    const parsed = new URL(loc)
    const expectedOrigin = new URL(origin).origin
    if (parsed.origin === expectedOrigin) {
      return parsed.href
    }
  } catch {}
  return '/'
}

function assertInteractiveSession(c) {
  if (!c.data.user) {
    return Response.json({ error: { message: 'Authentication required' } }, { status: 401 })
  }
  if (c.data.isAgent) {
    return Response.json({ error: { message: 'Forbidden: session authentication required' } }, { status: 403 })
  }
  return null
}

function methodNotAllowed(allow) {
  return Response.json({ error: { message: 'Method not allowed' } }, { status: 405, headers: { Allow: allow } })
}

async function validatePasskeyVerifyRequest(c) {
  if (c.request.method !== 'POST') {
    return { error: methodNotAllowed('POST') }
  }
  let verifyBody = null
  try {
    const text = await c.request.clone().text()
    verifyBody = text ? JSON.parse(text) : null
  } catch {
    return { error: Response.json({ error: { message: 'Invalid JSON body' } }, { status: 400 }) }
  }
  if (!verifyBody || typeof verifyBody !== 'object' || Array.isArray(verifyBody)) {
    return { error: Response.json({ error: { message: 'Invalid JSON body' } }, { status: 400 }) }
  }

  const credId = verifyBody?.credential?.id
  const rawUserHandle = verifyBody?.credential?.response?.userHandle
  if (typeof credId !== 'string' || !credId.trim() || typeof rawUserHandle !== 'string' || !rawUserHandle.trim()) {
    return { error: Response.json({ error: { message: 'Unauthorized' } }, { status: 401 }) }
  }

  const cleanUserHandle = isoBase64URL.trimPadding(rawUserHandle)
  if (!cleanUserHandle || !isoBase64URL.isBase64URL(cleanUserHandle)) {
    return { error: Response.json({ error: { message: 'Unauthorized' } }, { status: 401 }) }
  }

  let decodedUserHandle = null
  try {
    decodedUserHandle = isoBase64URL.toUTF8String(cleanUserHandle)
  } catch {
    return { error: Response.json({ error: { message: 'Unauthorized' } }, { status: 401 }) }
  }
  if (!decodedUserHandle) {
    return { error: Response.json({ error: { message: 'Unauthorized' } }, { status: 401 }) }
  }

  const passkeyKey = `passkeys-${credId}`
  const directRaw = await c.data.kv.get(passkeyKey)
  if (!directRaw) {
    return { error: Response.json({ error: { message: 'Unauthorized' } }, { status: 401 }) }
  }
  let directPasskey = null
  try {
    directPasskey = JSON.parse(directRaw)
  } catch {
    return { error: Response.json({ error: { message: 'Unauthorized' } }, { status: 401 }) }
  }
  const storedId = getStoredCredentialId(directPasskey)
  if (
    !directPasskey ||
    typeof directPasskey.webAuthnUserID !== 'string' ||
    !directPasskey.webAuthnUserID ||
    directPasskey.webAuthnUserID !== decodedUserHandle ||
    !storedId ||
    storedId !== credId ||
    !directPasskey.publicKey
  ) {
    return { error: Response.json({ error: { message: 'Unauthorized' } }, { status: 401 }) }
  }

  let nextC = c
  if (cleanUserHandle !== rawUserHandle) {
    verifyBody.credential.response.userHandle = cleanUserHandle
    nextC = replaceJsonRequestBody(c, verifyBody)
  }

  return {
    c: nextC,
    verifiedOwnerId: directPasskey.webAuthnUserID,
    preloadedPasskey: { key: passkeyKey, value: directRaw },
  }
}

export async function onRequest(c) {
  let p = c.params.catchall
  const origin = hostURL(c)
  const isPasskeyVerify = p[0] === 'passkeys' && p[1] === 'verify'
  let verifiedOwnerId = null
  let preloadedPasskey = null

  const kvWrapper = {
    get: async (key, options) => {
      if (preloadedPasskey && options === undefined && key === preloadedPasskey.key) {
        const cached = preloadedPasskey.value
        preloadedPasskey = null
        return cached
      }
      return c.data.kv.get(key, options)
    },
    put: async (key, value, options) => {
      if (isPasskeyVerify && typeof key === 'string' && key.startsWith('session-')) {
        if (!verifiedOwnerId) {
          throw new APIError('Unauthorized', { status: 401 })
        }
        let sessionRecord = null
        try {
          sessionRecord =
            typeof value === 'string'
              ? JSON.parse(value)
              : value && typeof value === 'object' && !Array.isArray(value)
                ? { ...value }
                : null
        } catch {
          throw new APIError('Invalid session payload', { status: 400 })
        }
        if (!sessionRecord || typeof sessionRecord !== 'object' || Array.isArray(sessionRecord)) {
          throw new APIError('Invalid session payload', { status: 400 })
        }
        sessionRecord.userId = verifiedOwnerId
        value = JSON.stringify(sessionRecord)
      }
      if (
        !isPasskeyVerify &&
        p[0] === 'passkeys' &&
        p[1] === 'create' &&
        typeof key === 'string' &&
        key.startsWith('passkeys-')
      ) {
        const existingPasskey = await c.data.kv.get(key)
        if (existingPasskey) {
          throw new APIError('Passkey credential already registered', { status: 409 })
        }
      }
      return c.data.kv.put(key, value, options)
    },
    delete: async (key) => c.data.kv.delete(key),
    list: async (options) => c.data.kv.list(options),
  }

  let passkeys = new Passkeys({
    appName: 'Flaregun',
    baseURL: `${origin}/auth`,
    domainLevels: domainLevels(c),
    kv: kvWrapper,
    mailer: c.data.mailer,
    logger: c.data.logger,
    emailStart: async ({ email }) => {
      const normalized = (email || '').toLowerCase().trim()
      const { user } = await findOrCreateUserByEmail(c.data.d1, normalized, {
        name: normalized.split('@')[0],
      })
      return { userId: user.id }
    },
  })

  if (p[0] == 'email') {
    if (p[1] == 'start') {
      if (c.request.method !== 'POST') {
        return methodNotAllowed('POST')
      }

      let body = null
      try {
        body = await c.request.clone().json()
      } catch {
        return Response.json({ error: { message: 'Invalid JSON body' } }, { status: 400 })
      }

      const email = String(body?.email || '')
        .trim()
        .toLowerCase()
      if (!email || !EMAIL_RE.test(email)) {
        return Response.json({ error: { message: 'A valid email address is required' } }, { status: 400 })
      }

      const res = await passkeys.emailStart(c)
      if (c.data.env === 'dev' && res.ok && c.data.mailer.lastUrl) {
        const data = await res.json()
        return Response.json({
          ...data,
          link: c.data.mailer.lastUrl,
        })
      }
      return res
    }
    if (p[1] == 'verify') {
      if (c.request.method !== 'GET') {
        return methodNotAllowed('GET')
      }
      const token = new URL(c.request.url).searchParams.get('token')
      if (!token) {
        return Response.json({ error: { message: 'Verification token is required' } }, { status: 400 })
      }

      const res = await passkeys.emailVerify(c)
      if (res.status === 302) {
        await c.data.kv.delete(`email-token-${token}`)
        const safeLocation = sanitizeRedirectLocation(res.headers.get('Location'), origin)
        const headers = new Headers(res.headers)
        headers.set('Location', safeLocation)
        return new Response('Email Verified', {
          status: 302,
          headers,
        })
      }
      return res
    }
  } else if (p[0] == 'passkeys') {
    if (p[1] == 'new') {
      if (c.request.method !== 'POST') {
        return methodNotAllowed('POST')
      }
      const authErr = assertInteractiveSession(c)
      if (authErr) return authErr
      return await passkeys.new(c)
    }
    if (p[1] == 'start') {
      if (c.request.method !== 'POST') {
        return methodNotAllowed('POST')
      }
      return await passkeys.start(c)
    }
    if (p[1] == 'create') {
      if (c.request.method !== 'POST') {
        return methodNotAllowed('POST')
      }
      const authErr = assertInteractiveSession(c)
      if (authErr) return authErr
      let body = null
      try {
        const text = await c.request.clone().text()
        body = text ? JSON.parse(text) : null
      } catch {
        return Response.json({ error: { message: 'Invalid JSON body' } }, { status: 400 })
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return Response.json({ error: { message: 'Invalid JSON body' } }, { status: 400 })
      }
      const authUserId = String(c.data.user.id)
      if (body.userId !== undefined && body.userId !== null && !matchesAuthenticatedUserId(body.userId, authUserId)) {
        return Response.json({ error: { message: 'Forbidden: user mismatch' } }, { status: 403 })
      }
      if (!body.credential || typeof body.credential !== 'object' || Array.isArray(body.credential)) {
        return Response.json({ error: { message: 'Invalid credential' } }, { status: 400 })
      }

      body.userId = isoBase64URL.fromUTF8String(authUserId)
      c = replaceJsonRequestBody(c, body)
      try {
        return await passkeys.create(c)
      } catch (err) {
        if (typeof err?.status === 'number' && err.status >= 400 && err.status < 500) {
          return Response.json({ error: { message: err.message } }, { status: err.status })
        }
        if (typeof err?.status === 'number' && err.status >= 500) {
          throw err
        }
        c.data.logger.log('Passkey registration failed', err)
        return Response.json({ error: { message: 'Passkey verification failed' } }, { status: 400 })
      }
    }
    if (p[1] == 'verify') {
      const validated = await validatePasskeyVerifyRequest(c)
      if (validated.error) return validated.error
      c = validated.c
      verifiedOwnerId = validated.verifiedOwnerId
      preloadedPasskey = validated.preloadedPasskey
      return await passkeys.verify(c)
    }
    if (p[1] == 'check') {
      if (c.request.method !== 'GET' && c.request.method !== 'POST') {
        return methodNotAllowed('GET, POST')
      }
      const authErr = assertInteractiveSession(c)
      if (authErr) return authErr
      return await passkeys.check(c)
    }
    if (p[1] == 'list') {
      if (c.request.method !== 'GET') {
        return methodNotAllowed('GET')
      }
      const authErr = assertInteractiveSession(c)
      if (authErr) return authErr
      return await passkeys.list(c)
    }
    if (p[1] == 'delete' || p[1] == 'remove') {
      if (c.request.method !== 'POST' && c.request.method !== 'DELETE') {
        return methodNotAllowed('POST, DELETE')
      }
      const authErr = assertInteractiveSession(c)
      if (authErr) return authErr
      return await passkeys.delete(c)
    }
  }

  return Response.json({ error: { message: 'Not found' } }, { status: 404 })
}
