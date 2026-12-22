import {
  ACCESS_TOKEN_TTL_SECONDS,
  AUTH_CODE_TTL_SECONDS,
  DEFAULT_OAUTH_SCOPES,
  OAUTH_SCOPES,
  OAuthClient,
  OAuthToken,
  REFRESH_TOKEN_TTL_SECONDS,
  cacheOAuthToken,
  generateAccessToken,
  generateAuthCode,
  generateOAuthClientId,
  generateOAuthClientSecret,
  generateRefreshToken,
  getOAuthTokenScopes,
  revokeOAuthTokenRecord,
  sha256Hex,
  timingSafeEqual,
  verifyPkceS256,
} from '../data/oauth.js'
import { hostURL } from '../utils.js'

const BLOCKED_REDIRECT_SCHEMES = new Set(['javascript:', 'data:', 'vbscript:', 'file:', 'blob:', 'about:'])
const FORBIDDEN_CIMD_AUTH_METHODS = new Set(['client_secret_post', 'client_secret_basic', 'client_secret_jwt'])
const SUPPORTED_AUTH_METHODS = new Set(['none', 'client_secret_post', 'client_secret_basic'])
const ALLOWED_SCOPE_SET = new Set(OAUTH_SCOPES)
const CIMD_MAX_BYTES = 65536
const CIMD_MIN_TTL = 60
const CIMD_DEFAULT_TTL = 300
const CIMD_MAX_TTL = 3600

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store',
  Pragma: 'no-cache',
}

export function getOAuthOrigin(c) {
  const fromHost = hostURL(c)
  if (fromHost) return fromHost
  return new URL(c.request.url).origin
}

export function getMcpResourceUri(origin) {
  return `${origin.replace(/\/+$/, '')}/mcp`
}

export function getProtectedResourceMetadataUrl(origin) {
  return `${origin.replace(/\/+$/, '')}/.well-known/oauth-protected-resource/mcp`
}

export function getProtectedResourceMetadata(origin) {
  const cleanOrigin = origin.replace(/\/+$/, '')
  return {
    resource: `${cleanOrigin}/mcp`,
    authorization_servers: [cleanOrigin],
    scopes_supported: [...OAUTH_SCOPES],
    bearer_methods_supported: ['header'],
    resource_name: 'Flaregun MCP Server',
    resource_documentation: `${cleanOrigin}/settings`,
  }
}

export function getAuthorizationServerMetadata(origin) {
  const cleanOrigin = origin.replace(/\/+$/, '')
  return {
    issuer: cleanOrigin,
    authorization_endpoint: `${cleanOrigin}/oauth/authorize`,
    token_endpoint: `${cleanOrigin}/oauth/token`,
    registration_endpoint: `${cleanOrigin}/oauth/register`,
    revocation_endpoint: `${cleanOrigin}/oauth/revoke`,
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
    revocation_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
    code_challenge_methods_supported: ['S256'],
    scopes_supported: [...OAUTH_SCOPES],
    client_id_metadata_document_supported: true,
  }
}

function isLoopbackHostname(hostname) {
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

export function normalizeResourceUri(rawResource, origin) {
  const canonicalMcp = getMcpResourceUri(origin)
  if (!rawResource) return canonicalMcp
  try {
    const reqUrl = new URL(String(rawResource).trim())
    const expectedUrl = new URL(canonicalMcp)
    if (reqUrl.hash || reqUrl.search) return null
    if (reqUrl.origin.toLowerCase() !== expectedUrl.origin.toLowerCase()) return null
    const cleanPath = reqUrl.pathname.replace(/\/+$/, '')
    if (cleanPath === '' || cleanPath === '/mcp') {
      return canonicalMcp
    }
    return null
  } catch {
    return null
  }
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
  if (/[\x00-\x1f\x7f]/.test(clientId)) return false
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
    return null
  }

  const contentLength = Number(res.headers?.get?.('content-length') || 0)
  if (contentLength > CIMD_MAX_BYTES) {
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

export async function resolveOAuthClient(c, clientId, options = {}) {
  if (typeof clientId !== 'string' || !clientId.trim()) return null
  const trimmed = clientId.trim()
  if (trimmed.startsWith('https://')) {
    return await fetchCimdClient(c, trimmed, options)
  }
  const client = await c.data.d1.get(OAuthClient, trimmed)
  if (!client) return null
  return {
    ...client,
    isCimd: false,
  }
}

export function buildRedirectUrl(redirectUri, params = {}) {
  const url = new URL(redirectUri)
  for (const [key, val] of Object.entries(params)) {
    if (val !== undefined && val !== null && val !== '') {
      url.searchParams.set(key, String(val))
    }
  }
  return url.toString()
}

export async function validateAuthorizeRequest(c, searchParams, options = {}) {
  const origin = getOAuthOrigin(c)
  const clientId = String(searchParams.get('client_id') || '').trim()
  const redirectUri = String(searchParams.get('redirect_uri') || '').trim()
  const responseType = String(searchParams.get('response_type') || '').trim()
  const codeChallenge = String(searchParams.get('code_challenge') || '').trim()
  const codeChallengeMethod = String(searchParams.get('code_challenge_method') || '').trim()
  const state = searchParams.get('state') || ''
  const rawScope = searchParams.get('scope')
  const rawResource = searchParams.get('resource')

  if (!clientId) {
    return { fatalError: 'Missing required parameter: client_id' }
  }
  if (!redirectUri || !isValidRedirectUri(redirectUri)) {
    return { fatalError: 'Missing or invalid redirect_uri' }
  }

  const client = await resolveOAuthClient(c, clientId, options)
  if (!client) {
    return { fatalError: 'Unknown or invalid OAuth client_id' }
  }

  const registeredUris = client.data?.redirectUris || []
  if (!matchesRedirectUri(redirectUri, registeredUris)) {
    return { fatalError: 'redirect_uri does not match any registered URI for this client' }
  }

  // Once client_id and redirect_uri are verified, errors may redirect back to the client
  if (responseType !== 'code') {
    return {
      redirectError: buildRedirectUrl(redirectUri, {
        error: 'unsupported_response_type',
        error_description: 'Only response_type=code is supported',
        state,
      }),
    }
  }

  if (!codeChallenge) {
    return {
      redirectError: buildRedirectUrl(redirectUri, {
        error: 'invalid_request',
        error_description: 'PKCE code_challenge is required',
        state,
      }),
    }
  }

  if (codeChallengeMethod !== 'S256') {
    return {
      redirectError: buildRedirectUrl(redirectUri, {
        error: 'invalid_request',
        error_description: 'PKCE code_challenge_method must be S256',
        state,
      }),
    }
  }

  const resource = normalizeResourceUri(rawResource, origin)
  if (!resource) {
    return {
      redirectError: buildRedirectUrl(redirectUri, {
        error: 'invalid_target',
        error_description: `Invalid resource URI. Expected ${getMcpResourceUri(origin)}`,
        state,
      }),
    }
  }

  const clientAllowedScopes =
    Array.isArray(client.data?.scopes) && client.data.scopes.length > 0 ? client.data.scopes : null
  const scopeRequested = rawScope !== undefined && rawScope !== null && String(rawScope).trim() !== ''
  const { scopes: parsedScopes, error: scopeError } = scopeRequested
    ? parseAndValidateScopes(rawScope)
    : { scopes: clientAllowedScopes ? [...clientAllowedScopes] : [...DEFAULT_OAUTH_SCOPES], error: null }
  if (scopeError) {
    return {
      redirectError: buildRedirectUrl(redirectUri, {
        error: 'invalid_scope',
        error_description: scopeError,
        state,
      }),
    }
  }
  if (clientAllowedScopes && parsedScopes.some((s) => !clientAllowedScopes.includes(s))) {
    return {
      redirectError: buildRedirectUrl(redirectUri, {
        error: 'invalid_scope',
        error_description: `Requested scope exceeds registered client scopes (${clientAllowedScopes.join(' ')})`,
        state,
      }),
    }
  }
  const scopes = parsedScopes

  return {
    client,
    params: {
      clientId: client.id,
      clientName: client.name,
      clientUri: client.data?.clientUri || null,
      isCimd: Boolean(client.isCimd),
      redirectUri,
      codeChallenge,
      codeChallengeMethod: 'S256',
      scopes,
      resource,
      state,
    },
  }
}

export async function createAuthorizationCode(c, payload) {
  const code = generateAuthCode()
  const codeHash = await sha256Hex(code)
  await c.data.kv.putJSON(
    `oauthCode:${codeHash}`,
    {
      ...payload,
      createdAt: new Date().toISOString(),
    },
    { expirationTtl: AUTH_CODE_TTL_SECONDS },
  )
  return code
}

async function parseTokenBody(request) {
  const contentType = (request.headers.get('Content-Type') || '').toLowerCase()
  const raw = await request.text()
  if (!raw.trim()) return {}

  if (contentType.includes('application/json')) {
    try {
      const parsed = JSON.parse(raw)
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null
    } catch {
      return null
    }
  }

  const params = new URLSearchParams(raw)
  const obj = {}
  for (const [k, v] of params.entries()) {
    obj[k] = v
  }
  return obj
}

function extractClientCredentials(request, body) {
  let clientId = typeof body?.client_id === 'string' ? body.client_id.trim() : ''
  let clientSecret = typeof body?.client_secret === 'string' ? body.client_secret : ''
  let authMethod = 'none'

  const authHeader = request.headers.get('Authorization') || ''
  if (authHeader.toLowerCase().startsWith('basic ')) {
    if (clientSecret) {
      return { error: 'Multiple client authentication methods are not allowed' }
    }
    try {
      const decoded = atob(authHeader.slice(6).trim())
      const sep = decoded.indexOf(':')
      if (sep === -1) {
        return { error: 'Invalid Basic Authorization header' }
      }
      const basicId = decodeURIComponent(decoded.slice(0, sep))
      const basicSecret = decodeURIComponent(decoded.slice(sep + 1))
      if (!basicId) {
        return { error: 'Invalid Basic Authorization header' }
      }
      if (clientId && clientId !== basicId) {
        return { error: 'Conflicting client_id in Authorization header and body' }
      }
      clientId = basicId
      clientSecret = basicSecret
      authMethod = 'client_secret_basic'
    } catch {
      return { error: 'Invalid Basic Authorization header' }
    }
  } else if (clientSecret) {
    authMethod = 'client_secret_post'
  }

  return { clientId, clientSecret, authMethod }
}

async function verifyClientAuthentication(client, clientSecret, providedAuthMethod = 'none') {
  const method = client?.data?.tokenEndpointAuthMethod || 'none'
  if (providedAuthMethod !== method) {
    return false
  }
  if (method === 'none') {
    return true
  }
  if (!clientSecret || !client.clientSecretHash) {
    return false
  }
  const providedHash = await sha256Hex(clientSecret)
  return timingSafeEqual(providedHash, client.clientSecretHash)
}

function oauthError(error, description, status = 400) {
  return Response.json(
    {
      error,
      error_description: description,
    },
    { status, headers: NO_STORE_HEADERS },
  )
}

export async function handleRegisterPost(c) {
  let body
  try {
    body = await c.request.json()
  } catch {
    return oauthError('invalid_client_metadata', 'Invalid JSON body', 400)
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return oauthError('invalid_client_metadata', 'Request body must be a JSON object', 400)
  }

  const redirectUris = body.redirect_uris
  if (!Array.isArray(redirectUris) || redirectUris.length === 0 || redirectUris.length > 20) {
    return oauthError('invalid_redirect_uri', 'redirect_uris must be a non-empty array (max 20)', 400)
  }
  for (const uri of redirectUris) {
    if (!isValidRedirectUri(uri)) {
      return oauthError(
        'invalid_redirect_uri',
        `Invalid redirect_uri "${uri}". Must use https://, loopback http://, or a valid native app scheme without fragments.`,
        400,
      )
    }
  }

  const clientName =
    String(body.client_name || 'MCP Client')
      .trim()
      .slice(0, 120) || 'MCP Client'
  const tokenEndpointAuthMethod = String(body.token_endpoint_auth_method || 'none').trim()
  if (!SUPPORTED_AUTH_METHODS.has(tokenEndpointAuthMethod)) {
    return oauthError(
      'invalid_client_metadata',
      `Unsupported token_endpoint_auth_method "${tokenEndpointAuthMethod}"`,
      400,
    )
  }

  const grantTypes =
    Array.isArray(body.grant_types) && body.grant_types.length > 0
      ? [...new Set(body.grant_types.map((g) => String(g).trim()))]
      : ['authorization_code', 'refresh_token']
  const allowedGrants = new Set(['authorization_code', 'refresh_token'])
  if (grantTypes.some((g) => !allowedGrants.has(g)) || !grantTypes.includes('authorization_code')) {
    return oauthError(
      'invalid_client_metadata',
      'grant_types must include authorization_code and only supported grant types',
      400,
    )
  }

  const responseTypes =
    Array.isArray(body.response_types) && body.response_types.length > 0
      ? [...new Set(body.response_types.map((r) => String(r).trim()))]
      : ['code']
  if (responseTypes.some((r) => r !== 'code')) {
    return oauthError('invalid_client_metadata', 'Only response_types ["code"] is supported', 400)
  }

  const { scopes, error: scopeError } = parseAndValidateScopes(body.scope)
  if (scopeError) {
    return oauthError('invalid_client_metadata', scopeError, 400)
  }

  const clientUri = body.client_uri ? (isSafeHttpUrl(body.client_uri) ? body.client_uri : null) : null
  if (body.client_uri && !clientUri) {
    return oauthError('invalid_client_metadata', 'client_uri must be a valid https:// or loopback URL', 400)
  }

  const logoUri = body.logo_uri ? (isSafeHttpUrl(body.logo_uri) ? body.logo_uri : null) : null
  if (body.logo_uri && !logoUri) {
    return oauthError('invalid_client_metadata', 'logo_uri must be a valid https:// or loopback URL', 400)
  }

  const clientId = generateOAuthClientId()
  const isConfidential = tokenEndpointAuthMethod !== 'none'
  const clientSecret = isConfidential ? generateOAuthClientSecret() : null
  const clientSecretHash = clientSecret ? await sha256Hex(clientSecret) : null
  const issuedAt = Math.floor(Date.now() / 1000)

  await c.data.d1.insert(OAuthClient, {
    id: clientId,
    name: clientName,
    clientSecretHash,
    data: {
      redirectUris: [...new Set(redirectUris)],
      grantTypes,
      responseTypes,
      tokenEndpointAuthMethod,
      scopes,
      clientUri,
      logoUri,
    },
  })

  const responsePayload = {
    client_id: clientId,
    client_name: clientName,
    client_id_issued_at: issuedAt,
    redirect_uris: [...new Set(redirectUris)],
    grant_types: grantTypes,
    response_types: responseTypes,
    token_endpoint_auth_method: tokenEndpointAuthMethod,
    scope: scopes.join(' '),
    ...(clientUri ? { client_uri: clientUri } : {}),
    ...(logoUri ? { logo_uri: logoUri } : {}),
    ...(clientSecret ? { client_secret: clientSecret, client_secret_expires_at: 0 } : {}),
  }

  return Response.json(responsePayload, { status: 201, headers: NO_STORE_HEADERS })
}

export async function handleTokenPost(c) {
  const body = await parseTokenBody(c.request)
  if (!body) {
    return oauthError('invalid_request', 'Malformed token request body', 400)
  }

  const grantType = String(body.grant_type || '').trim()
  const creds = extractClientCredentials(c.request, body)
  if (creds.error) {
    return oauthError('invalid_client', creds.error, 401)
  }

  const { clientId, clientSecret } = creds
  if (!clientId) {
    return oauthError('invalid_request', 'client_id is required', 400)
  }

  const client = await resolveOAuthClient(c, clientId)
  if (!client) {
    return oauthError('invalid_client', 'Unknown or invalid client_id', 401)
  }

  if (!(await verifyClientAuthentication(client, clientSecret, creds.authMethod))) {
    return oauthError('invalid_client', 'Client authentication failed', 401)
  }

  const origin = getOAuthOrigin(c)
  const clientGrantTypes = Array.isArray(client.data?.grantTypes)
    ? client.data.grantTypes
    : ['authorization_code', 'refresh_token']
  const allowRefreshGrant = clientGrantTypes.includes('refresh_token')

  if (grantType === 'authorization_code') {
    if (!clientGrantTypes.includes('authorization_code')) {
      return oauthError('unauthorized_client', 'Client is not authorized to use authorization_code grant', 400)
    }
    const code = String(body.code || '').trim()
    const redirectUri = String(body.redirect_uri || '').trim()
    const codeVerifier = String(body.code_verifier || '').trim()
    if (!code || !redirectUri || !codeVerifier) {
      return oauthError('invalid_request', 'code, redirect_uri, and code_verifier are required', 400)
    }

    const codeHash = await sha256Hex(code)
    const codeKey = `oauthCode:${codeHash}`
    const authCodeRecord = await c.data.kv.getJSON(codeKey)
    if (!authCodeRecord) {
      return oauthError('invalid_grant', 'Authorization code is invalid or expired', 400)
    }

    // Consume authorization code immediately (single-use)
    await c.data.kv.delete(codeKey)

    if (authCodeRecord.clientId !== client.id) {
      return oauthError('invalid_grant', 'Authorization code was not issued to this client', 400)
    }
    if (authCodeRecord.redirectUri !== redirectUri) {
      return oauthError('invalid_grant', 'redirect_uri does not match authorization request', 400)
    }

    if (body.resource) {
      const normalizedRes = normalizeResourceUri(body.resource, origin)
      if (!normalizedRes || normalizedRes !== authCodeRecord.resource) {
        return oauthError('invalid_target', 'resource parameter does not match authorization request', 400)
      }
    }

    const pkceOk = await verifyPkceS256(codeVerifier, authCodeRecord.codeChallenge)
    if (!pkceOk) {
      return oauthError('invalid_grant', 'PKCE code_verifier verification failed', 400)
    }

    const accessToken = generateAccessToken()
    const refreshToken = allowRefreshGrant ? generateRefreshToken() : null
    const accessTokenHash = await sha256Hex(accessToken)
    const refreshTokenHash = refreshToken ? await sha256Hex(refreshToken) : null
    const now = Date.now()
    const expiresAt = new Date(now + ACCESS_TOKEN_TTL_SECONDS * 1000)
    const refreshExpiresAt = allowRefreshGrant ? new Date(now + REFRESH_TOKEN_TTL_SECONDS * 1000) : null

    const tokenRecord = {
      userId: authCodeRecord.userId,
      clientId: client.id,
      accessTokenHash,
      refreshTokenHash,
      expiresAt,
      refreshExpiresAt,
      data: {
        clientName: authCodeRecord.clientName || client.name,
        clientUri: authCodeRecord.clientUri || client.data?.clientUri || null,
        isCimd: Boolean(client.isCimd),
        scopes: authCodeRecord.scopes,
        resource: authCodeRecord.resource,
      },
    }

    await c.data.d1.insert(OAuthToken, tokenRecord)
    const saved = await c.data.d1.get(OAuthToken, tokenRecord.id)
    await cacheOAuthToken(c, saved)

    return Response.json(
      {
        access_token: accessToken,
        token_type: 'Bearer',
        expires_in: ACCESS_TOKEN_TTL_SECONDS,
        ...(refreshToken ? { refresh_token: refreshToken } : {}),
        scope: authCodeRecord.scopes.join(' '),
      },
      { status: 200, headers: NO_STORE_HEADERS },
    )
  }

  if (grantType === 'refresh_token') {
    if (!allowRefreshGrant) {
      return oauthError('unauthorized_client', 'Client is not authorized to use refresh_token grant', 400)
    }
    const refreshToken = String(body.refresh_token || '').trim()
    if (!refreshToken) {
      return oauthError('invalid_request', 'refresh_token is required', 400)
    }

    const refreshTokenHash = await sha256Hex(refreshToken)
    const existing = await c.data.d1.first(OAuthToken, { where: { refreshTokenHash } })
    if (!existing || existing.clientId !== client.id) {
      return oauthError('invalid_grant', 'Refresh token is invalid or revoked', 400)
    }

    if (!existing.refreshExpiresAt || new Date(existing.refreshExpiresAt).getTime() <= Date.now()) {
      await revokeOAuthTokenRecord(c, existing)
      return oauthError('invalid_grant', 'Refresh token has expired', 400)
    }

    if (body.resource) {
      const normalizedRes = normalizeResourceUri(body.resource, origin)
      if (!normalizedRes || normalizedRes !== existing.data?.resource) {
        return oauthError('invalid_target', 'resource parameter does not match original grant', 400)
      }
    }

    const originalScopes = getOAuthTokenScopes(existing)
    let nextScopes = originalScopes
    if (body.scope !== undefined && String(body.scope).trim() !== '') {
      const { scopes: requestedScopes, error: scopeError } = parseAndValidateScopes(body.scope)
      if (scopeError || requestedScopes.some((s) => !originalScopes.includes(s))) {
        return oauthError('invalid_scope', 'Requested scope exceeds original grant', 400)
      }
      nextScopes = requestedScopes
    }

    // Rotate both access_token and refresh_token atomically (OAuth 2.1 best practice)
    const newAccessToken = generateAccessToken()
    const newRefreshToken = generateRefreshToken()
    const newAccessTokenHash = await sha256Hex(newAccessToken)
    const newRefreshTokenHash = await sha256Hex(newRefreshToken)
    const now = Date.now()
    const nowIso = new Date(now).toISOString()
    const expiresAt = new Date(now + ACCESS_TOKEN_TTL_SECONDS * 1000)
    const refreshExpiresAt = new Date(now + REFRESH_TOKEN_TTL_SECONDS * 1000)
    const nextData = JSON.stringify({
      ...(existing.data || {}),
      scopes: nextScopes,
    })

    const rotateRes = await c.data.d1
      .prepare(
        'UPDATE oauthTokens SET accessTokenHash = ?, refreshTokenHash = ?, expiresAt = ?, refreshExpiresAt = ?, data = ?, updatedAt = ? WHERE id = ? AND refreshTokenHash = ?',
      )
      .bind(
        newAccessTokenHash,
        newRefreshTokenHash,
        expiresAt.toISOString(),
        refreshExpiresAt.toISOString(),
        nextData,
        nowIso,
        existing.id,
        refreshTokenHash,
      )
      .run()

    if (!rotateRes?.meta?.changes) {
      return oauthError('invalid_grant', 'Refresh token is invalid or already rotated', 400)
    }

    if (existing.accessTokenHash) {
      await c.data.kv.delete(`oauthToken:${existing.accessTokenHash}`)
    }

    const updated = await c.data.d1.get(OAuthToken, existing.id)
    await cacheOAuthToken(c, updated)

    return Response.json(
      {
        access_token: newAccessToken,
        token_type: 'Bearer',
        expires_in: ACCESS_TOKEN_TTL_SECONDS,
        refresh_token: newRefreshToken,
        scope: nextScopes.join(' '),
      },
      { status: 200, headers: NO_STORE_HEADERS },
    )
  }

  return oauthError('unsupported_grant_type', `Unsupported grant_type "${grantType}"`, 400)
}

export async function handleRevokePost(c) {
  const body = await parseTokenBody(c.request)
  if (!body) {
    return oauthError('invalid_request', 'Malformed revocation request body', 400)
  }

  const token = String(body.token || '').trim()
  if (!token) {
    return oauthError('invalid_request', 'token parameter is required', 400)
  }

  const creds = extractClientCredentials(c.request, body)
  if (creds.error) {
    return oauthError('invalid_client', creds.error, 401)
  }

  let verifiedClientId = null
  if (creds.clientId) {
    const client = await resolveOAuthClient(c, creds.clientId)
    if (!client || !(await verifyClientAuthentication(client, creds.clientSecret, creds.authMethod))) {
      return oauthError('invalid_client', 'Client authentication failed', 401)
    }
    verifiedClientId = client.id
  }

  const tokenHash = await sha256Hex(token)
  let record = await c.data.d1.first(OAuthToken, { where: { accessTokenHash: tokenHash } })
  if (!record) {
    record = await c.data.d1.first(OAuthToken, { where: { refreshTokenHash: tokenHash } })
  }

  if (record) {
    if (verifiedClientId) {
      if (record.clientId === verifiedClientId) {
        await revokeOAuthTokenRecord(c, record)
      }
    } else {
      if (!record.data?.isCimd) {
        const ownerClient = await resolveOAuthClient(c, record.clientId)
        if ((ownerClient?.data?.tokenEndpointAuthMethod || 'none') !== 'none') {
          return oauthError('invalid_client', 'Client authentication required', 401)
        }
      }
      await revokeOAuthTokenRecord(c, record)
    }
  }

  // Per RFC 7009 Section 2.2, always respond 200 OK
  return new Response(null, { status: 200, headers: NO_STORE_HEADERS })
}
