import { test, expect } from 'vitest'
import { baseUrl } from './helper.js'
import { sha256Base64Url, verifyPkceS256 } from '../functions/data/oauth.js'
import {
  fetchCimdClient,
  isCimdClientId,
  isPrivateOrLoopbackHost,
  isValidRedirectUri,
} from '../functions/services/oauthServer.js'

async function signInTestUser(prefix = 'oauth-user') {
  const email = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`
  const startRes = await fetch(`${baseUrl}/auth/email/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  })
  expect(startRes.status).toBe(200)
  const startData = await startRes.json()

  const verifyRes = await fetch(startData.link, { redirect: 'manual' })
  expect(verifyRes.status).toBe(302)
  const setCookieHeaders = verifyRes.headers.getSetCookie?.() || [verifyRes.headers.get('set-cookie')].filter(Boolean)
  const cookie = setCookieHeaders.map((c) => c.split(';')[0]).join('; ')

  const meRes = await fetch(`${baseUrl}/v1/users/me`, {
    headers: { Cookie: cookie },
  })
  expect(meRes.status).toBe(200)
  const { user } = await meRes.json()
  return { email, cookie, user }
}

function extractConsentToken(htmlText) {
  const match = htmlText.match(/name="consent_token"\s+value="([^"]+)"/)
  return match ? match[1] : null
}

async function createPkcePair() {
  const verifier = `verifier_${Math.random().toString(36).slice(2)}_${'abcdefghijklmnopqrstuvwxyz0123456789'.slice(0, 32)}`
  const challenge = await sha256Base64Url(verifier)
  return { verifier, challenge }
}

test('RFC 9728 and RFC 8414 discovery endpoints advertise OAuth 2.1 + CIMD + DCR', async () => {
  // 1. 401 on /mcp returns WWW-Authenticate with resource_metadata
  const unauthRes = await fetch(`${baseUrl}/mcp`)
  expect(unauthRes.status).toBe(401)
  const wwwAuth = unauthRes.headers.get('www-authenticate') || ''
  expect(wwwAuth).toContain('Bearer')
  expect(wwwAuth).toContain(`resource_metadata="${baseUrl}/.well-known/oauth-protected-resource/mcp"`)
  expect(unauthRes.headers.get('access-control-expose-headers') || '').toContain('WWW-Authenticate')

  // 2. Protected Resource Metadata (both path-specific and root)
  for (const metaPath of ['/.well-known/oauth-protected-resource/mcp', '/.well-known/oauth-protected-resource']) {
    const res = await fetch(`${baseUrl}${metaPath}`)
    expect(res.status).toBe(200)
    const meta = await res.json()
    expect(meta.resource).toBe(`${baseUrl}/mcp`)
    expect(meta.authorization_servers).toEqual([baseUrl])
    expect(meta.scopes_supported).toEqual(['mcp', 'read', 'write'])
    expect(meta.bearer_methods_supported).toEqual(['header'])
  }

  // 3. Authorization Server Metadata
  const asRes = await fetch(`${baseUrl}/.well-known/oauth-authorization-server`)
  expect(asRes.status).toBe(200)
  const asMeta = await asRes.json()
  expect(asMeta.issuer).toBe(baseUrl)
  expect(asMeta.authorization_endpoint).toBe(`${baseUrl}/oauth/authorize`)
  expect(asMeta.token_endpoint).toBe(`${baseUrl}/oauth/token`)
  expect(asMeta.registration_endpoint).toBe(`${baseUrl}/oauth/register`)
  expect(asMeta.revocation_endpoint).toBe(`${baseUrl}/oauth/revoke`)
  expect(asMeta.response_types_supported).toEqual(['code'])
  expect(asMeta.grant_types_supported).toEqual(['authorization_code', 'refresh_token'])
  expect(asMeta.code_challenge_methods_supported).toEqual(['S256'])
  expect(asMeta.client_id_metadata_document_supported).toBe(true)
})

test('OAuth 2.1 end-to-end flow: DCR, consent, PKCE S256, MCP calls, resource isolation, refresh rotation, and revocation', async () => {
  const user1 = await signInTestUser('oauth-owner')
  const user2 = await signInTestUser('oauth-other')

  // 1. DCR rejects unsafe redirect URIs
  const badRegRes = await fetch(`${baseUrl}/oauth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_name: 'Evil Client',
      redirect_uris: ['javascript:alert(1)'],
    }),
  })
  expect(badRegRes.status).toBe(400)

  const nonLoopbackHttpReg = await fetch(`${baseUrl}/oauth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_name: 'Insecure Client',
      redirect_uris: ['http://example.com/callback'],
    }),
  })
  expect(nonLoopbackHttpReg.status).toBe(400)

  // 2. DCR succeeds for public MCP client with loopback redirect URI
  const regRes = await fetch(`${baseUrl}/oauth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_name: 'Claude Test Client',
      redirect_uris: ['http://127.0.0.1/callback'],
      token_endpoint_auth_method: 'none',
    }),
  })
  expect(regRes.status).toBe(201)
  const client = await regRes.json()
  expect(client.client_id).toMatch(/^fg_client_/)
  expect(client.client_secret).toBeUndefined()
  expect(client.token_endpoint_auth_method).toBe('none')

  // 3. Authorize validation checks (unverified redirect_uri never redirects; PKCE & resource enforced)
  const badClientAuth = await fetch(
    `${baseUrl}/oauth/authorize?response_type=code&client_id=unknown&redirect_uri=${encodeURIComponent('http://127.0.0.1/callback')}`,
    { redirect: 'manual' },
  )
  expect(badClientAuth.status).toBe(400)

  const badRedirectAuth = await fetch(
    `${baseUrl}/oauth/authorize?response_type=code&client_id=${encodeURIComponent(client.client_id)}&redirect_uri=${encodeURIComponent('https://evil.example.com/cb')}`,
    { redirect: 'manual' },
  )
  expect(badRedirectAuth.status).toBe(400)

  const missingPkceAuth = await fetch(
    `${baseUrl}/oauth/authorize?response_type=code&client_id=${encodeURIComponent(client.client_id)}&redirect_uri=${encodeURIComponent('http://127.0.0.1:45678/callback')}&state=st1`,
    { redirect: 'manual' },
  )
  expect(missingPkceAuth.status).toBe(302)
  const missingPkceLoc = new URL(missingPkceAuth.headers.get('location'))
  expect(missingPkceLoc.searchParams.get('error')).toBe('invalid_request')
  expect(missingPkceLoc.searchParams.get('state')).toBe('st1')

  const pkce = await createPkcePair()
  // Dynamic loopback port (RFC 8252 Section 7.3)
  const callbackUri = 'http://127.0.0.1:54321/callback'

  const badResourceAuth = await fetch(
    `${baseUrl}/oauth/authorize?response_type=code&client_id=${encodeURIComponent(client.client_id)}&redirect_uri=${encodeURIComponent(callbackUri)}&code_challenge=${encodeURIComponent(pkce.challenge)}&code_challenge_method=S256&resource=${encodeURIComponent('https://other.example.com/mcp')}&state=st2`,
    { redirect: 'manual' },
  )
  expect(badResourceAuth.status).toBe(302)
  expect(new URL(badResourceAuth.headers.get('location')).searchParams.get('error')).toBe('invalid_target')

  const authorizeQuery = new URLSearchParams({
    response_type: 'code',
    client_id: client.client_id,
    redirect_uri: callbackUri,
    code_challenge: pkce.challenge,
    code_challenge_method: 'S256',
    scope: 'mcp read write',
    resource: `${baseUrl}/mcp`,
    state: 'csrf-state-123',
  })

  // 4. Unauthenticated /oauth/authorize redirects to /signin?redirect=...
  const unauthAuthorize = await fetch(`${baseUrl}/oauth/authorize?${authorizeQuery}`, { redirect: 'manual' })
  expect(unauthAuthorize.status).toBe(302)
  expect(unauthAuthorize.headers.get('location')).toMatch(/^\/signin\?redirect=%2Foauth%2Fauthorize/)

  // 5. Authenticated /oauth/authorize renders consent UI with anti-clickjacking headers
  const consentRes = await fetch(`${baseUrl}/oauth/authorize?${authorizeQuery}`, {
    headers: { Cookie: user1.cookie },
    redirect: 'manual',
  })
  expect(consentRes.status).toBe(200)
  expect(consentRes.headers.get('x-frame-options')).toBe('DENY')
  expect(consentRes.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
  expect(consentRes.headers.get('cache-control')).toContain('no-store')
  const consentHtml = await consentRes.text()
  expect(consentHtml).toContain('<oauth-consent-card')
  expect(consentHtml).toContain('Claude Test Client')
  const denyConsentToken = extractConsentToken(consentHtml)
  expect(denyConsentToken).toBeTruthy()

  // 6. Denying consent returns access_denied and burns consent_token
  const denyRes = await fetch(`${baseUrl}/oauth/authorize`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Cookie: user1.cookie,
    },
    body: new URLSearchParams({
      consent_token: denyConsentToken,
      decision: 'deny',
    }),
    redirect: 'manual',
  })
  expect(denyRes.status).toBe(302)
  const denyLoc = new URL(denyRes.headers.get('location'))
  expect(denyLoc.searchParams.get('error')).toBe('access_denied')
  expect(denyLoc.searchParams.get('state')).toBe('csrf-state-123')

  const replayConsentRes = await fetch(`${baseUrl}/oauth/authorize`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Cookie: user1.cookie,
    },
    body: new URLSearchParams({
      consent_token: denyConsentToken,
      decision: 'approve',
    }),
    redirect: 'manual',
  })
  expect(replayConsentRes.status).toBe(400)

  // 7. Approve consent (granting mcp + read + write)
  const consentRes2 = await fetch(`${baseUrl}/oauth/authorize?${authorizeQuery}`, {
    headers: { Cookie: user1.cookie },
    redirect: 'manual',
  })
  const approveConsentToken = extractConsentToken(await consentRes2.text())
  expect(approveConsentToken).toBeTruthy()

  const approveRes = await fetch(`${baseUrl}/oauth/authorize`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Cookie: user1.cookie,
    },
    body: new URLSearchParams({
      consent_token: approveConsentToken,
      decision: 'approve',
    }),
    redirect: 'manual',
  })
  expect(approveRes.status).toBe(302)
  const approveLoc = new URL(approveRes.headers.get('location'))
  expect(approveLoc.origin).toBe('http://127.0.0.1:54321')
  expect(approveLoc.pathname).toBe('/callback')
  expect(approveLoc.searchParams.get('state')).toBe('csrf-state-123')
  const authCode = approveLoc.searchParams.get('code')
  expect(authCode).toMatch(/^fg_code_/)

  // 8. Token exchange with wrong PKCE verifier fails AND burns single-use code
  const wrongPkceRes = await fetch(`${baseUrl}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: authCode,
      redirect_uri: callbackUri,
      client_id: client.client_id,
      code_verifier: 'wrong_verifier_0123456789abcdefghijklmnopqrstuvwxyz',
    }),
  })
  expect(wrongPkceRes.status).toBe(400)
  expect((await wrongPkceRes.json()).error).toBe('invalid_grant')

  // Re-issue a fresh code and exchange with valid PKCE verifier
  const consentRes3 = await fetch(`${baseUrl}/oauth/authorize?${authorizeQuery}`, {
    headers: { Cookie: user1.cookie },
  })
  const approveToken3 = extractConsentToken(await consentRes3.text())
  const approveRes3 = await fetch(`${baseUrl}/oauth/authorize`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Cookie: user1.cookie,
    },
    body: new URLSearchParams({
      consent_token: approveToken3,
      decision: 'approve',
    }),
    redirect: 'manual',
  })
  const freshCode = new URL(approveRes3.headers.get('location')).searchParams.get('code')

  const tokenRes = await fetch(`${baseUrl}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: freshCode,
      redirect_uri: callbackUri,
      client_id: client.client_id,
      code_verifier: pkce.verifier,
      resource: `${baseUrl}/mcp`,
    }),
  })
  expect(tokenRes.status).toBe(200)
  expect(tokenRes.headers.get('cache-control')).toContain('no-store')
  const tokenData = await tokenRes.json()
  expect(tokenData.access_token).toMatch(/^fg_oat_/)
  expect(tokenData.refresh_token).toMatch(/^fg_ort_/)
  expect(tokenData.token_type).toBe('Bearer')
  expect(tokenData.expires_in).toBe(3600)
  expect(tokenData.scope).toBe('mcp read write')

  // 9. Access /mcp using OAuth Bearer token
  const mcpMetaRes = await fetch(`${baseUrl}/mcp`, {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  })
  expect(mcpMetaRes.status).toBe(200)
  const mcpMeta = await mcpMetaRes.json()
  expect(mcpMeta.authMethod).toBe('oauth')
  expect(mcpMeta.authenticatedAs.id).toBe(user1.user.id)

  const whoamiRes = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenData.access_token}`,
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 'oauth-whoami',
      method: 'tools/call',
      params: { name: 'whoami', arguments: {} },
    }),
  })
  expect(whoamiRes.status).toBe(200)
  const whoamiParsed = JSON.parse((await whoamiRes.json()).result.content[0].text)
  expect(whoamiParsed.authMethod).toBe('oauth')
  expect(whoamiParsed.clientId).toBe(client.client_id)
  expect(whoamiParsed.scopes).toEqual(['mcp', 'read', 'write'])

  // 10. OAuth tokens are strictly header-only (rejected in ?token=) and audience-bound to /mcp (rejected on /v1/*)
  const queryTokenRes = await fetch(`${baseUrl}/mcp?token=${encodeURIComponent(tokenData.access_token)}`)
  expect(queryTokenRes.status).toBe(401)

  const v1MeWithOAuth = await fetch(`${baseUrl}/v1/users/me`, {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  })
  expect(v1MeWithOAuth.status).toBe(401)

  // 11. Refresh token rotation invalidates previous access & refresh tokens and supports downscoping
  const refreshRes = await fetch(`${baseUrl}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: tokenData.refresh_token,
      client_id: client.client_id,
      scope: 'mcp read',
      resource: `${baseUrl}/mcp`,
    }),
  })
  expect(refreshRes.status).toBe(200)
  const rotated = await refreshRes.json()
  expect(rotated.access_token).toMatch(/^fg_oat_/)
  expect(rotated.access_token).not.toBe(tokenData.access_token)
  expect(rotated.refresh_token).not.toBe(tokenData.refresh_token)
  expect(rotated.scope).toBe('mcp read')

  // Old access token is immediately rejected
  const oldAccessRes = await fetch(`${baseUrl}/mcp`, {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  })
  expect(oldAccessRes.status).toBe(401)

  // Old refresh token cannot be replayed
  const replayRefreshRes = await fetch(`${baseUrl}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: tokenData.refresh_token,
      client_id: client.client_id,
    }),
  })
  expect(replayRefreshRes.status).toBe(400)

  // Downscoped token (mcp read) cannot escalate back to write on refresh, and cannot call write tools
  const escalateRefreshRes = await fetch(`${baseUrl}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: rotated.refresh_token,
      client_id: client.client_id,
      scope: 'mcp read write',
    }),
  })
  expect(escalateRefreshRes.status).toBe(400)
  expect((await escalateRefreshRes.json()).error).toBe('invalid_scope')

  const writeToolBlocked = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${rotated.access_token}`,
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 'blocked-write',
      method: 'tools/call',
      params: { name: 'createProduct', arguments: { name: 'Blocked by OAuth Scope' } },
    }),
  })
  const writeToolData = await writeToolBlocked.json()
  expect(writeToolData.result.isError).toBe(true)
  expect(writeToolData.result.content[0].text).toContain('write')

  // 12. Settings API (/v1/oauth/tokens) lists connected client & enforces user isolation
  const listTokensRes = await fetch(`${baseUrl}/v1/oauth/tokens`, {
    headers: { Cookie: user1.cookie },
  })
  expect(listTokensRes.status).toBe(200)
  const listTokensData = await listTokensRes.json()
  expect(listTokensData.tokens.length).toBe(1)
  expect(listTokensData.tokens[0].clientName).toBe('Claude Test Client')
  expect(listTokensData.tokens[0].accessTokenHash).toBeUndefined()
  const tokenRecordId = listTokensData.tokens[0].id

  const crossDeleteRes = await fetch(`${baseUrl}/v1/oauth/tokens/${tokenRecordId}`, {
    method: 'DELETE',
    headers: { Cookie: user2.cookie },
  })
  expect(crossDeleteRes.status).toBe(403)

  // 13. RFC 7009 revocation endpoint immediately invalidates access
  const revokeRes = await fetch(`${baseUrl}/oauth/revoke`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      token: rotated.access_token,
      client_id: client.client_id,
    }),
  })
  expect(revokeRes.status).toBe(200)

  const afterRevokeMcp = await fetch(`${baseUrl}/mcp`, {
    headers: { Authorization: `Bearer ${rotated.access_token}` },
  })
  expect(afterRevokeMcp.status).toBe(401)
})

test('Confidential OAuth client (client_secret_basic) and Settings token revocation work', async () => {
  const user = await signInTestUser('oauth-conf')
  const regRes = await fetch(`${baseUrl}/oauth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_name: 'Confidential MCP Client',
      redirect_uris: ['https://client.example.com/callback'],
      token_endpoint_auth_method: 'client_secret_basic',
    }),
  })
  expect(regRes.status).toBe(201)
  const client = await regRes.json()
  expect(client.client_secret).toMatch(/^fg_secret_/)

  const pkce = await createPkcePair()
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: client.client_id,
    redirect_uri: 'https://client.example.com/callback',
    code_challenge: pkce.challenge,
    code_challenge_method: 'S256',
    scope: 'mcp read',
  })

  const consentRes = await fetch(`${baseUrl}/oauth/authorize?${query}`, {
    headers: { Cookie: user.cookie },
  })
  const consentToken = extractConsentToken(await consentRes.text())
  const approveRes = await fetch(`${baseUrl}/oauth/authorize`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Cookie: user.cookie,
    },
    body: new URLSearchParams({ consent_token: consentToken, decision: 'approve' }),
    redirect: 'manual',
  })
  const code = new URL(approveRes.headers.get('location')).searchParams.get('code')

  // Missing client_secret is rejected with 401 invalid_client
  const noSecretRes = await fetch(`${baseUrl}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: 'https://client.example.com/callback',
      client_id: client.client_id,
      code_verifier: pkce.verifier,
    }),
  })
  expect(noSecretRes.status).toBe(401)
  expect((await noSecretRes.json()).error).toBe('invalid_client')

  // client_secret_post is rejected for a client registered with client_secret_basic
  const wrongAuthMethodRes = await fetch(`${baseUrl}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: 'https://client.example.com/callback',
      client_id: client.client_id,
      client_secret: client.client_secret,
      code_verifier: pkce.verifier,
    }),
  })
  expect(wrongAuthMethodRes.status).toBe(401)
  expect((await wrongAuthMethodRes.json()).error).toBe('invalid_client')

  // Malformed colon-less Basic header is rejected with 401
  const badBasicRes = await fetch(`${baseUrl}/oauth/token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Basic ${Buffer.from('no-colon-payload').toString('base64')}`,
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: 'https://client.example.com/callback',
      code_verifier: pkce.verifier,
    }),
  })
  expect(badBasicRes.status).toBe(401)

  // Valid Basic auth succeeds (code was not consumed because client auth failed first)
  const basicAuth = Buffer.from(
    `${encodeURIComponent(client.client_id)}:${encodeURIComponent(client.client_secret)}`,
  ).toString('base64')

  // Dual auth (Basic + body client_secret) is rejected with 401
  const dualAuthRes = await fetch(`${baseUrl}/oauth/token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Basic ${basicAuth}`,
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: 'https://client.example.com/callback',
      client_secret: client.client_secret,
      code_verifier: pkce.verifier,
    }),
  })
  expect(dualAuthRes.status).toBe(401)

  const tokenRes = await fetch(`${baseUrl}/oauth/token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Basic ${basicAuth}`,
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: 'https://client.example.com/callback',
      code_verifier: pkce.verifier,
    }),
  })
  expect(tokenRes.status).toBe(200)
  const tokenData = await tokenRes.json()

  // Unauthenticated /oauth/revoke omitting client_id cannot revoke a confidential client's token
  const unauthRevokeRes = await fetch(`${baseUrl}/oauth/revoke`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token: tokenData.access_token }),
  })
  expect(unauthRevokeRes.status).toBe(401)
  expect((await unauthRevokeRes.json()).error).toBe('invalid_client')

  // Token is still valid after rejected unauthenticated revocation
  const stillValidRes = await fetch(`${baseUrl}/mcp`, {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  })
  expect(stillValidRes.status).toBe(200)

  // Empty Authorization: Bearer + ?token= bypass is rejected
  const emptyBearerBypass = await fetch(`${baseUrl}/mcp?token=${encodeURIComponent(tokenData.access_token)}`, {
    headers: { Authorization: 'Bearer ' },
  })
  expect(emptyBearerBypass.status).toBe(401)

  // Revoke from Settings API (/v1/oauth/tokens/:id)
  const listRes = await fetch(`${baseUrl}/v1/oauth/tokens`, { headers: { Cookie: user.cookie } })
  const { tokens } = await listRes.json()
  expect(tokens.length).toBe(1)

  const delRes = await fetch(`${baseUrl}/v1/oauth/tokens/${tokens[0].id}`, {
    method: 'DELETE',
    headers: { Cookie: user.cookie },
  })
  expect(delRes.status).toBe(200)

  const afterDelMcp = await fetch(`${baseUrl}/mcp`, {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  })
  expect(afterDelMcp.status).toBe(401)
})

test('MCP read scope enforcement and client grant_types/scopes restrictions', async () => {
  const user = await signInTestUser('oauth-scopes')

  // Register client limited to authorization_code only (no refresh_token) and scopes "mcp read"
  const regRes = await fetch(`${baseUrl}/oauth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_name: 'Restricted Read Client',
      redirect_uris: ['http://127.0.0.1/restricted-cb'],
      grant_types: ['authorization_code'],
      scope: 'mcp read',
    }),
  })
  expect(regRes.status).toBe(201)
  const client = await regRes.json()

  const pkce = await createPkcePair()

  // Requesting write scope outside registered client scopes fails with invalid_scope
  const overScopeRes = await fetch(
    `${baseUrl}/oauth/authorize?${new URLSearchParams({
      response_type: 'code',
      client_id: client.client_id,
      redirect_uri: 'http://127.0.0.1/restricted-cb',
      code_challenge: pkce.challenge,
      code_challenge_method: 'S256',
      scope: 'mcp read write',
    })}`,
    { headers: { Cookie: user.cookie }, redirect: 'manual' },
  )
  expect(overScopeRes.status).toBe(302)
  expect(new URL(overScopeRes.headers.get('location')).searchParams.get('error')).toBe('invalid_scope')

  // Authorize with default client scopes, then user unchecks "read" on consent screen (even if "write" is submitted, server strips write when read is denied)
  const consentRes = await fetch(
    `${baseUrl}/oauth/authorize?${new URLSearchParams({
      response_type: 'code',
      client_id: client.client_id,
      redirect_uri: 'http://127.0.0.1/restricted-cb',
      code_challenge: pkce.challenge,
      code_challenge_method: 'S256',
    })}`,
    { headers: { Cookie: user.cookie } },
  )
  expect(consentRes.status).toBe(200)
  const consentToken = extractConsentToken(await consentRes.text())

  const approveParams = new URLSearchParams({
    consent_token: consentToken,
    decision: 'approve',
    scopes_submitted: '1',
    scope: 'mcp',
  })
  approveParams.append('scope', 'write')
  const approveRes = await fetch(`${baseUrl}/oauth/authorize`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: user.cookie },
    body: approveParams,
    redirect: 'manual',
  })
  const code = new URL(approveRes.headers.get('location')).searchParams.get('code')

  const tokenRes = await fetch(`${baseUrl}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: 'http://127.0.0.1/restricted-cb',
      client_id: client.client_id,
      code_verifier: pkce.verifier,
    }),
  })
  expect(tokenRes.status).toBe(200)
  const tokenData = await tokenRes.json()
  expect(tokenData.scope).toBe('mcp')
  // Client was registered without refresh_token grant, so no refresh_token is issued
  expect(tokenData.refresh_token).toBeUndefined()

  // Attempting refresh_token grant fails with unauthorized_client
  const refreshBlocked = await fetch(`${baseUrl}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: 'fg_ort_fake',
      client_id: client.client_id,
    }),
  })
  expect(refreshBlocked.status).toBe(400)
  expect((await refreshBlocked.json()).error).toBe('unauthorized_client')

  // mcp-only token (no read scope) is blocked on read tools, resources/read, and prompts/get
  const whoamiBlocked = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenData.access_token}` },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 'ro-1',
      method: 'tools/call',
      params: { name: 'whoami', arguments: {} },
    }),
  })
  const whoamiBody = await whoamiBlocked.json()
  expect(whoamiBody.result.isError).toBe(true)
  expect(whoamiBody.result.content[0].text).toContain('read')

  const resourceBlocked = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenData.access_token}` },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 'ro-2',
      method: 'resources/read',
      params: { uri: 'flaregun://user/me' },
    }),
  })
  expect(resourceBlocked.status).toBe(403)
  expect(resourceBlocked.headers.get('www-authenticate')).toContain('insufficient_scope')
  expect(resourceBlocked.headers.get('www-authenticate')).toContain('scope="read"')
  expect((await resourceBlocked.json()).error.code).toBe(-32003)

  const promptBlocked = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenData.access_token}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 'ro-3', method: 'prompts/get', params: { name: 'summarizeCatalog' } }),
  })
  expect(promptBlocked.status).toBe(403)
  expect((await promptBlocked.json()).error.code).toBe(-32003)

  // Full-scope client: verify read-denied strips write AND explicit "mcp write" token never implies "read"
  const fullRegRes = await fetch(`${baseUrl}/oauth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_name: 'Full Scope Client',
      redirect_uris: ['http://127.0.0.1/full-cb'],
      scope: 'mcp read write',
    }),
  })
  expect(fullRegRes.status).toBe(201)
  const fullClient = await fullRegRes.json()

  // (a) Request mcp read write, submit mcp + write (denying read) -> authorize.js strips write
  const pkceA = await createPkcePair()
  const fullConsentRes = await fetch(
    `${baseUrl}/oauth/authorize?${new URLSearchParams({
      response_type: 'code',
      client_id: fullClient.client_id,
      redirect_uri: 'http://127.0.0.1/full-cb',
      code_challenge: pkceA.challenge,
      code_challenge_method: 'S256',
      scope: 'mcp read write',
    })}`,
    { headers: { Cookie: user.cookie } },
  )
  const fullConsentToken = extractConsentToken(await fullConsentRes.text())
  const denyReadParams = new URLSearchParams({
    consent_token: fullConsentToken,
    decision: 'approve',
    scopes_submitted: '1',
    scope: 'mcp',
  })
  denyReadParams.append('scope', 'write')
  const denyReadApprove = await fetch(`${baseUrl}/oauth/authorize`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: user.cookie },
    body: denyReadParams,
    redirect: 'manual',
  })
  const denyReadCode = new URL(denyReadApprove.headers.get('location')).searchParams.get('code')
  const denyReadTokRes = await fetch(`${baseUrl}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: denyReadCode,
      redirect_uri: 'http://127.0.0.1/full-cb',
      client_id: fullClient.client_id,
      code_verifier: pkceA.verifier,
    }),
  })
  expect(denyReadTokRes.status).toBe(200)
  expect((await denyReadTokRes.json()).scope).toBe('mcp')

  // (b) Request scope="mcp write" directly (omitting read) -> token cannot read user data
  const pkceB = await createPkcePair()
  const writeOnlyConsentRes = await fetch(
    `${baseUrl}/oauth/authorize?${new URLSearchParams({
      response_type: 'code',
      client_id: fullClient.client_id,
      redirect_uri: 'http://127.0.0.1/full-cb',
      code_challenge: pkceB.challenge,
      code_challenge_method: 'S256',
      scope: 'mcp write',
    })}`,
    { headers: { Cookie: user.cookie } },
  )
  const writeOnlyConsentToken = extractConsentToken(await writeOnlyConsentRes.text())
  const writeOnlyApprove = await fetch(`${baseUrl}/oauth/authorize`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: user.cookie },
    body: new URLSearchParams({ consent_token: writeOnlyConsentToken, decision: 'approve' }),
    redirect: 'manual',
  })
  const writeOnlyCode = new URL(writeOnlyApprove.headers.get('location')).searchParams.get('code')
  const writeOnlyTokRes = await fetch(`${baseUrl}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: writeOnlyCode,
      redirect_uri: 'http://127.0.0.1/full-cb',
      client_id: fullClient.client_id,
      code_verifier: pkceB.verifier,
    }),
  })
  expect(writeOnlyTokRes.status).toBe(200)
  const writeOnlyTok = await writeOnlyTokRes.json()
  expect(writeOnlyTok.scope).toBe('mcp write')

  const writeOnlyReadBlocked = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${writeOnlyTok.access_token}` },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 'wo-read',
      method: 'resources/read',
      params: { uri: 'flaregun://user/me' },
    }),
  })
  expect(writeOnlyReadBlocked.status).toBe(403)
  expect((await writeOnlyReadBlocked.json()).error.code).toBe(-32003)
})

test('CIMD validation, SSRF mitigation, caching, and PKCE helper checks', async () => {
  // SSRF / private host protections (including trailing dots and extended IPv6 ranges)
  expect(isPrivateOrLoopbackHost('localhost')).toBe(true)
  expect(isPrivateOrLoopbackHost('localhost.')).toBe(true)
  expect(isPrivateOrLoopbackHost('127.0.0.1')).toBe(true)
  expect(isPrivateOrLoopbackHost('169.254.169.254')).toBe(true)
  expect(isPrivateOrLoopbackHost('10.0.0.5')).toBe(true)
  expect(isPrivateOrLoopbackHost('192.168.1.10')).toBe(true)
  expect(isPrivateOrLoopbackHost('[::1]')).toBe(true)
  expect(isPrivateOrLoopbackHost('[::7f00:1]')).toBe(true)
  expect(isPrivateOrLoopbackHost('[64:ff9b::1]')).toBe(true)
  expect(isPrivateOrLoopbackHost('[ff02::1]')).toBe(true)
  expect(isPrivateOrLoopbackHost('[fec0::1]')).toBe(true)
  expect(isPrivateOrLoopbackHost('service.internal')).toBe(true)
  expect(isPrivateOrLoopbackHost('metadata.google.internal.')).toBe(true)
  expect(isPrivateOrLoopbackHost('claude.ai')).toBe(false)

  // Redirect URI validation edge cases
  expect(isValidRedirectUri(' https://client.example.com/cb')).toBe(false)
  expect(isValidRedirectUri('https://client.example.com/cb#')).toBe(false)
  expect(isValidRedirectUri('https://user:pass@client.example.com/cb')).toBe(false)
  expect(isValidRedirectUri('http://evil@127.0.0.1:1234/cb')).toBe(false)
  expect(isValidRedirectUri('https://client.example.com/cb')).toBe(true)

  // CIMD URL format validation (including uppercase hostnames)
  expect(isCimdClientId('https://client.example.com/.well-known/oauth-client.json')).toBe(true)
  expect(isCimdClientId('https://client.example.com/.well-known/oauth-client.json#')).toBe(false)
  expect(isCimdClientId('https://Client.Example.com/.well-known/oauth-client.json')).toBe(true)
  expect(isCimdClientId('https://Client.Example.com/a/../b.json')).toBe(false)
  expect(isCimdClientId('http://client.example.com/oauth.json')).toBe(false)
  expect(isCimdClientId('https://client.example.com/')).toBe(false)
  expect(isCimdClientId('https://127.0.0.1/oauth.json')).toBe(false)
  expect(isCimdClientId('https://client.example.com/a/../b.json')).toBe(false)
  expect(isCimdClientId('https://user:pass@client.example.com/oauth.json')).toBe(false)

  // Mock KV + logger for deterministic CIMD fetch tests
  const kvStore = new Map()
  const mockC = {
    data: {
      kv: {
        async getJSON(k) {
          return kvStore.has(k) ? kvStore.get(k) : null
        },
        async putJSON(k, v) {
          kvStore.set(k, v)
        },
      },
      logger: { log() {} },
    },
  }

  const cimdUrl = 'https://mcp-client.example.com/oauth/client-metadata.json'

  // Rejects redirect (302)
  const redirectRes = await fetchCimdClient(mockC, cimdUrl, {
    fetchFn: async () => new Response(null, { status: 302, headers: { Location: 'http://169.254.169.254/latest' } }),
  })
  expect(redirectRes).toBeNull()

  // Rejects mismatched client_id inside document
  const mismatchRes = await fetchCimdClient(mockC, cimdUrl, {
    fetchFn: async () =>
      Response.json({
        client_id: 'https://other.example.com/oauth/client-metadata.json',
        client_name: 'Spoofed',
        redirect_uris: ['https://mcp-client.example.com/callback'],
      }),
  })
  expect(mismatchRes).toBeNull()

  // Rejects oversized streaming body without Content-Length
  let canceled = false
  const oversizedStream = new ReadableStream({
    pull(controller) {
      controller.enqueue(new Uint8Array(20_000).fill(97))
    },
    cancel() {
      canceled = true
    },
  })
  const oversizedRes = await fetchCimdClient(mockC, cimdUrl, {
    fetchFn: async () => new Response(oversizedStream, { status: 200 }),
  })
  expect(oversizedRes).toBeNull()
  expect(canceled).toBe(true)

  // Accepts valid CIMD document and caches in KV
  let fetchCount = 0
  const validFetch = async () => {
    fetchCount += 1
    return new Response(
      JSON.stringify({
        client_id: cimdUrl,
        client_name: 'Verified CIMD Agent',
        client_uri: 'https://mcp-client.example.com',
        redirect_uris: ['https://mcp-client.example.com/callback'],
        token_endpoint_auth_method: 'none',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=600' } },
    )
  }

  const first = await fetchCimdClient(mockC, cimdUrl, { fetchFn: validFetch })
  expect(first).toBeTruthy()
  expect(first.isCimd).toBe(true)
  expect(first.name).toBe('Verified CIMD Agent')
  expect(fetchCount).toBe(1)

  const second = await fetchCimdClient(mockC, cimdUrl, { fetchFn: validFetch })
  expect(second.name).toBe('Verified CIMD Agent')
  expect(fetchCount).toBe(1) // served from KV cache

  // PKCE S256 verification helper
  const pkce = await createPkcePair()
  expect(await verifyPkceS256(pkce.verifier, pkce.challenge)).toBe(true)
  expect(await verifyPkceS256('short', pkce.challenge)).toBe(false)
})

test('Settings UI serves oauth-apps-card and oauth-consent-card with Material 3 controls', async () => {
  const settingsJs = await (await fetch(`${baseUrl}/components/settings-page.js`)).text()
  expect(settingsJs).toContain("import '/components/oauth-apps-card.js'")
  expect(settingsJs).toContain('<oauth-apps-card></oauth-apps-card>')

  const appsCardJs = await (await fetch(`${baseUrl}/components/oauth-apps-card.js`)).text()
  expect(appsCardJs).toContain("customElements.define('oauth-apps-card', OAuthAppsCard)")
  expect(appsCardJs).toContain('<md-card')
  expect(appsCardJs).toContain('<md-button')

  const consentCardJs = await (await fetch(`${baseUrl}/components/oauth-consent-card.js`)).text()
  expect(consentCardJs).toContain("customElements.define('oauth-consent-card', OAuthConsentCard)")
  expect(consentCardJs).toContain('<md-checkbox')
  expect(consentCardJs).toContain('<md-button')
  expect(consentCardJs).toContain('<fieldset')
  expect(consentCardJs).toContain('<legend>')
})
