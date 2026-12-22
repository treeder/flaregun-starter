import { DEFAULT_OAUTH_SCOPES, OAUTH_SCOPES, sha256Hex } from '../data/oauth.js'

const BLOCKED_REDIRECT_SCHEMES = new Set(['javascript:', 'data:', 'vbscript:', 'file:', 'blob:', 'about:'])
const FORBIDDEN_CIMD_AUTH_METHODS = new Set(['client_secret_post', 'client_secret_basic', 'client_secret_jwt'])
const ALLOWED_SCOPE_SET = new Set(OAUTH_SCOPES)
const CIMD_MAX_BYTES = 65536
const CIMD_MIN_TTL = 60
const CIMD_DEFAULT_TTL = 300
const CIMD_MAX_TTL = 3600

export function isLoopbackHostname(hostname) {
  const h = String(hostname || '').toLowerCase()
  return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h === '::1'
}

export function isPrivateOrLoopbackHost(hostname) {
  const raw = String(hostname || '')
    .trim()
    .toLowerCase()
  if (!raw) return true
  const unbracketed = raw.startsWith('[') && raw.endsWith(']') ? raw.slice(1, -1) : raw
  const h = unbracketed.replace(/\.+$/, '')
  if (!h) return true

  if (
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h === '::1' ||
    h === '::' ||
    h === '0.0.0.0'
  ) {
    return true
  }

  // IPv6 private, link-local, site-local, multicast, NAT64, or IPv4-mapped/compatible ranges
  if (h.includes(':')) {
    if (
      h.startsWith('fc') ||
      h.startsWith('fd') ||
      h.startsWith('fe8') ||
      h.startsWith('fe9') ||
      h.startsWith('fea') ||
      h.startsWith('feb') ||
      h.startsWith('fec') ||
      h.startsWith('fed') ||
      h.startsWith('fee') ||
      h.startsWith('fef') ||
      h.startsWith('ff') ||
      h.startsWith('64:ff9b:') ||
      h.startsWith('::ffff:') ||
      /^::[0-9a-f]{1,4}:[0-9a-f]{1,4}$/.test(h) ||
      /^::\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)
    ) {
      return true
    }
    return false
  }

  // Single integer / hex / octal IPv4 obfuscation
  if (/^(?:0x[0-9a-f]+|0[0-7]+|\d+)$/i.test(h)) {
    return true
  }

  const ipv4Match = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])]
    if (a === 0 || a === 10 || a === 127) return true
    if (a === 169 && b === 254) return true
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 192 && b === 168) return true
    if (a === 100 && b >= 64 && b <= 127) return true
    if (a >= 224) return true
  }

  return false
}

export function isSafeHttpUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim() || rawUrl.length > 2048) return false
  try {
    const parsed = new URL(rawUrl)
    return parsed.protocol === 'https:' || (parsed.protocol === 'http:' && isLoopbackHostname(parsed.hostname))
  } catch {
    return false
  }
}

export function isValidRedirectUri(uri) {
  if (typeof uri !== 'string' || !uri || uri !== uri.trim() || uri.length > 2048) return false
  if (/[\x00-\x1f\x7f]/.test(uri) || uri.includes('#')) return false
  try {
    const parsed = new URL(uri)
    if (parsed.hash || parsed.username || parsed.password) return false
    if (BLOCKED_REDIRECT_SCHEMES.has(parsed.protocol)) return false
    if (parsed.protocol === 'https:') {
      return Boolean(parsed.hostname)
    }
    if (parsed.protocol === 'http:') {
      return isLoopbackHostname(parsed.hostname)
    }
    // Custom URI schemes for native desktop apps (RFC 8252), e.g. cursor://, vscode://
    return /^[a-z][a-z0-9+.-]*:$/.test(parsed.protocol)
  } catch {
    return false
  }
}

export function matchesRedirectUri(requestedUri, registeredUris) {
  if (!requestedUri || !Array.isArray(registeredUris) || registeredUris.length === 0) return false
  if (registeredUris.includes(requestedUri)) return true

  // RFC 8252 Section 7.3: loopback redirect URIs may use any ephemeral port
  try {
    const reqUrl = new URL(requestedUri)
    if (
      reqUrl.protocol !== 'http:' ||
      !isLoopbackHostname(reqUrl.hostname) ||
      reqUrl.hash ||
      reqUrl.username ||
      reqUrl.password
    ) {
      return false
    }
    for (const candidate of registeredUris) {
      try {
        const regUrl = new URL(candidate)
        if (
          regUrl.protocol === 'http:' &&
          regUrl.hostname.toLowerCase() === reqUrl.hostname.toLowerCase() &&
          regUrl.pathname === reqUrl.pathname &&
          regUrl.search === reqUrl.search &&
          !regUrl.hash
        ) {
          return true
        }
      } catch {}
    }
  } catch {}
  return false
}

export function parseAndValidateScopes(rawScope) {
  if (rawScope === undefined || rawScope === null || String(rawScope).trim() === '') {
    return { scopes: [...DEFAULT_OAUTH_SCOPES], error: null }
  }
  const parts = String(rawScope).trim().split(/\s+/).filter(Boolean)
  const unique = [...new Set(parts)]
  const invalid = unique.filter((s) => !ALLOWED_SCOPE_SET.has(s))
  if (invalid.length > 0 || unique.length === 0) {
    return {
      scopes: null,
      error: `Unsupported scope(s): ${invalid.join(', ')}. Supported scopes: ${OAUTH_SCOPES.join(' ')}`,
    }
  }
  return { scopes: unique, error: null }
}

export function isCimdClientId(clientId) {
  if (typeof clientId !== 'string' || !clientId.startsWith('https://') || clientId.length > 2048) {
    return false
  }
  if (/[\x00-\x1f\x7f]/.test(clientId) || clientId.includes('#')) return false
  try {
    const parsed = new URL(clientId)
    if (parsed.protocol !== 'https:') return false
    if (parsed.username || parsed.password || parsed.hash) return false
    if (!parsed.pathname || parsed.pathname === '/') return false
    const rawPath = clientId.replace(/^https:\/\/[^/?#]*/i, '').split(/[?#]/)[0]
    if (/(?:^|\/)\.\.?(?:\/|$)/.test(rawPath)) return false
    if (isPrivateOrLoopbackHost(parsed.hostname)) return false
    return true
  } catch {
    return false
  }
}

function parseCacheControlTtl(headerValue) {
  if (!headerValue) return CIMD_DEFAULT_TTL
  const lower = String(headerValue).toLowerCase()
  if (lower.includes('no-store')) return 0
  const maxAgeMatch = lower.match(/max-age=(\d+)/)
  if (!maxAgeMatch) return CIMD_DEFAULT_TTL
  const seconds = Number(maxAgeMatch[1])
  if (!Number.isFinite(seconds) || seconds <= 0) return 0
  return Math.min(Math.max(Math.floor(seconds), CIMD_MIN_TTL), CIMD_MAX_TTL)
}

export async function fetchCimdClient(c, clientId, { fetchFn = fetch } = {}) {
  if (!isCimdClientId(clientId)) return null

  const cacheKey = `oauthCimd:${await sha256Hex(clientId)}`
  const cached = await c.data.kv.getJSON(cacheKey)
  if (cached && cached.id === clientId) {
    return cached
  }

  let res
  try {
    res = await fetchFn(clientId, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Flaregun-MCP-OAuth/1.0',
      },
      signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(5000) : undefined,
    })
  } catch (err) {
    c.data.logger.log('Failed to fetch CIMD document', { clientId, error: err?.message })
    return null
  }

  if (!res || res.status !== 200) {
    try {
      await res?.body?.cancel?.()
    } catch {}
    return null
  }

  const contentLength = Number(res.headers?.get?.('content-length') || 0)
  if (contentLength > CIMD_MAX_BYTES) {
    try {
      await res.body?.cancel?.()
    } catch {}
    return null
  }

  let rawText
  try {
    if (res.body?.getReader) {
      const reader = res.body.getReader()
      const chunks = []
      let totalBytes = 0
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        totalBytes += value.byteLength
        if (totalBytes > CIMD_MAX_BYTES) {
          await reader.cancel()
          return null
        }
        chunks.push(value)
      }
      const merged = new Uint8Array(totalBytes)
      let offset = 0
      for (const chunk of chunks) {
        merged.set(chunk, offset)
        offset += chunk.byteLength
      }
      rawText = new TextDecoder().decode(merged)
    } else {
      rawText = await res.text()
    }
  } catch {
    return null
  }
  if (!rawText || rawText.length > CIMD_MAX_BYTES) {
    return null
  }

  let doc
  try {
    doc = JSON.parse(rawText)
  } catch {
    return null
  }

  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return null
  if (doc.client_id !== clientId) return null
  if (!Array.isArray(doc.redirect_uris) || doc.redirect_uris.length === 0) return null
  if (!doc.redirect_uris.every(isValidRedirectUri)) return null

  const authMethod = doc.token_endpoint_auth_method || 'none'
  if (FORBIDDEN_CIMD_AUTH_METHODS.has(authMethod) || authMethod !== 'none') {
    return null
  }

  if (
    doc.grant_types !== undefined &&
    (!Array.isArray(doc.grant_types) || !doc.grant_types.includes('authorization_code'))
  ) {
    return null
  }
  if (
    doc.response_types !== undefined &&
    (!Array.isArray(doc.response_types) || !doc.response_types.includes('code'))
  ) {
    return null
  }

  let cimdScopes = null
  if (doc.scope !== undefined && String(doc.scope).trim() !== '') {
    const parsedScopes = parseAndValidateScopes(doc.scope)
    if (parsedScopes.error) return null
    cimdScopes = parsedScopes.scopes
  }

  const clientUrl = new URL(clientId)
  const client = {
    id: clientId,
    name:
      String(doc.client_name || clientUrl.hostname)
        .trim()
        .slice(0, 120) || clientUrl.hostname,
    isCimd: true,
    clientSecretHash: null,
    data: {
      redirectUris: doc.redirect_uris,
      grantTypes: Array.isArray(doc.grant_types) ? doc.grant_types : ['authorization_code', 'refresh_token'],
      responseTypes: Array.isArray(doc.response_types) ? doc.response_types : ['code'],
      tokenEndpointAuthMethod: 'none',
      ...(cimdScopes ? { scopes: cimdScopes } : {}),
      clientUri: isSafeHttpUrl(doc.client_uri) ? doc.client_uri : clientUrl.origin,
      logoUri: isSafeHttpUrl(doc.logo_uri) ? doc.logo_uri : null,
      cimdHost: clientUrl.hostname,
    },
  }

  const ttl = parseCacheControlTtl(res.headers?.get?.('cache-control'))
  if (ttl >= CIMD_MIN_TTL) {
    await c.data.kv.putJSON(cacheKey, client, { expirationTtl: ttl })
  }

  return client
}
