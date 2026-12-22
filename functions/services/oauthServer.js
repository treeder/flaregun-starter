import {
  ACCESS_TOKEN_TTL_SECONDS,
  AUTH_CODE_TTL_SECONDS,
  DEFAULT_OAUTH_SCOPES,
  OAUTH_SCOPES,
  OAuthClient,
  OAuthToken,
  REFRESH_TOKEN_TTL_SECONDS,
  cacheOAuthToken,
  consumeSingleUseOAuthCode,
  generateAccessToken,
  generateAuthCode,
  generateOAuthClientId,
  generateOAuthClientSecret,
  generateRefreshToken,
  getOAuthTokenScopes,
  revokeOAuthTokenRecord,
  sha256Hex,
  storeSingleUseOAuthCode,
  timingSafeEqual,
  verifyPkceS256,
} from '../data/oauth.js'
import { hostURL } from '../utils.js'
import {
  fetchCimdClient,
  isCimdClientId,
  isPrivateOrLoopbackHost,
  isSafeHttpUrl,
  isValidRedirectUri,
  matchesRedirectUri,
  parseAndValidateScopes,
} from './oauthCimd.js'

export {
  fetchCimdClient,
  isCimdClientId,
  isPrivateOrLoopbackHost,
  isSafeHttpUrl,
  isValidRedirectUri,
  matchesRedirectUri,
  parseAndValidateScopes,
}

const SUPPORTED_AUTH_METHODS = new Set(['none', 'client_secret_post', 'client_secret_basic'])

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
  await storeSingleUseOAuthCode(
    c,
    'code',
    code,
    {
      ...payload,
      createdAt: new Date().toISOString(),
    },
    AUTH_CODE_TTL_SECONDS,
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

    // Consume authorization code atomically in D1 (strictly single-use per OAuth 2.1 Section 4.1.2)
    const authCodeRecord = await consumeSingleUseOAuthCode(c, 'code', code)
    if (!authCodeRecord) {
      return oauthError('invalid_grant', 'Authorization code is invalid or expired', 400)
    }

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
