import { describe, it, expect } from 'vitest'
import { isoBase64URL, isoCBOR, isoUint8Array } from '@simplewebauthn/server/helpers'
import {
  detectPasskeyCapabilities,
  runConditionalPasskeyProbe,
  extractErrorMessage,
  formatPasskeyError,
} from 'passkeys/public/components/sign-in-helpers.js'
import { baseUrl } from './helper.js'

function encodeDerInteger(bytes) {
  let start = 0
  while (start < bytes.length - 1 && bytes[start] === 0) {
    start++
  }
  let slice = bytes.slice(start)
  if (slice[0] & 0x80) {
    const padded = new Uint8Array(slice.length + 1)
    padded[0] = 0
    padded.set(slice, 1)
    slice = padded
  }
  const out = new Uint8Array(2 + slice.length)
  out[0] = 0x02
  out[1] = slice.length
  out.set(slice, 2)
  return out
}

function p1363ToDer(sig) {
  const raw = new Uint8Array(sig)
  const half = raw.length / 2
  const rDer = encodeDerInteger(raw.slice(0, half))
  const sDer = encodeDerInteger(raw.slice(half))
  const bodyLen = rDer.length + sDer.length
  const der = new Uint8Array(2 + bodyLen)
  der[0] = 0x30
  der[1] = bodyLen
  der.set(rDer, 2)
  der.set(sDer, 2 + rDer.length)
  return der
}

async function createVirtualAuthenticator(overrideCredentialIdBytes = null) {
  const keyPair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const jwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey)
  const x = isoBase64URL.toBuffer(jwk.x)
  const y = isoBase64URL.toBuffer(jwk.y)
  const credentialIdBytes = overrideCredentialIdBytes || crypto.getRandomValues(new Uint8Array(16))
  const credentialId = isoBase64URL.fromBuffer(credentialIdBytes)
  const cosePublicKey = isoCBOR.encode(
    new Map([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, x],
      [-3, y],
    ]),
  )

  return {
    credentialId,
    credentialIdBytes,
    async buildRegistrationCredential(challenge, rpId = 'localhost', origin = baseUrl, counter = 1) {
      const rpIdHash = new Uint8Array(await crypto.subtle.digest('SHA-256', isoUint8Array.fromUTF8String(rpId)))
      const flags = new Uint8Array([0x45])
      const signCount = new Uint8Array([
        (counter >>> 24) & 0xff,
        (counter >>> 16) & 0xff,
        (counter >>> 8) & 0xff,
        counter & 0xff,
      ])
      const aaguid = new Uint8Array(16)
      const credIdLen = new Uint8Array([(credentialIdBytes.length >>> 8) & 0xff, credentialIdBytes.length & 0xff])
      const authData = isoUint8Array.concat([
        rpIdHash,
        flags,
        signCount,
        aaguid,
        credIdLen,
        credentialIdBytes,
        cosePublicKey,
      ])
      const attestationObject = isoCBOR.encode(
        new Map([
          ['fmt', 'none'],
          ['attStmt', new Map()],
          ['authData', authData],
        ]),
      )
      const clientDataBytes = isoUint8Array.fromUTF8String(
        JSON.stringify({
          type: 'webauthn.create',
          challenge,
          origin,
          crossOrigin: false,
        }),
      )
      return {
        id: credentialId,
        rawId: credentialId,
        type: 'public-key',
        response: {
          clientDataJSON: isoBase64URL.fromBuffer(clientDataBytes),
          attestationObject: isoBase64URL.fromBuffer(attestationObject),
          transports: ['internal'],
        },
        authenticatorAttachment: 'platform',
        clientExtensionResults: {},
      }
    },
    async buildAuthenticationCredential(challenge, userHandleUtf8, counter = 2, rpId = 'localhost', origin = baseUrl) {
      const rpIdHash = new Uint8Array(await crypto.subtle.digest('SHA-256', isoUint8Array.fromUTF8String(rpId)))
      const flags = new Uint8Array([0x05])
      const signCount = new Uint8Array([
        (counter >>> 24) & 0xff,
        (counter >>> 16) & 0xff,
        (counter >>> 8) & 0xff,
        counter & 0xff,
      ])
      const authData = isoUint8Array.concat([rpIdHash, flags, signCount])
      const clientDataBytes = isoUint8Array.fromUTF8String(
        JSON.stringify({
          type: 'webauthn.get',
          challenge,
          origin,
          crossOrigin: false,
        }),
      )
      const clientDataHash = new Uint8Array(await crypto.subtle.digest('SHA-256', clientDataBytes))
      const signatureBase = isoUint8Array.concat([authData, clientDataHash])
      const p1363Sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keyPair.privateKey, signatureBase)
      const derSig = p1363ToDer(p1363Sig)
      return {
        id: credentialId,
        rawId: credentialId,
        type: 'public-key',
        response: {
          clientDataJSON: isoBase64URL.fromBuffer(clientDataBytes),
          authenticatorData: isoBase64URL.fromBuffer(authData),
          signature: isoBase64URL.fromBuffer(derSig),
          userHandle: isoBase64URL.fromUTF8String(userHandleUtf8),
        },
        authenticatorAttachment: 'platform',
        clientExtensionResults: {},
      }
    },
  }
}

function extractCookieHeader(res) {
  const setCookies = res.headers.getSetCookie?.() || [res.headers.get('set-cookie')].filter(Boolean)
  return setCookies.map((sc) => sc.split(';')[0]).join('; ')
}

async function signInTestUser(email) {
  const startRes = await fetch(`${baseUrl}/auth/email/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  })
  expect(startRes.status).toBe(200)
  const { link } = await startRes.json()
  const verifyRes = await fetch(link, { redirect: 'manual' })
  expect(verifyRes.status).toBe(302)
  const cookie = extractCookieHeader(verifyRes)
  const meRes = await fetch(`${baseUrl}/v1/users/me`, { headers: { Cookie: cookie } })
  expect(meRes.status).toBe(200)
  const { user } = await meRes.json()
  return { cookie, user }
}

describe('Passkey User Binding, Credential Ownership, and Collision Protection', () => {
  it('binds omitted userId on registration, prevents credential ID overwrite, and rejects spoofed userHandle on verify', async () => {
    const ts = Date.now()
    const { cookie: alphaCookie, user: alphaUser } = await signInTestUser(`alpha-pk-${ts}@example.com`)
    const { cookie: betaCookie, user: betaUser } = await signInTestUser(`beta-pk-${ts}@example.com`)

    // 1. Register passkey for Alpha omitting userId -> must bind to Alpha
    const alphaNewRes = await fetch(`${baseUrl}/auth/passkeys/new`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: alphaCookie },
      body: '{}',
    })
    expect(alphaNewRes.status).toBe(200)
    const alphaOpts = await alphaNewRes.json()

    const alphaAuth = await createVirtualAuthenticator()
    const alphaCreateRes = await fetch(`${baseUrl}/auth/passkeys/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: alphaCookie },
      body: JSON.stringify({
        credential: await alphaAuth.buildRegistrationCredential(alphaOpts.challenge, alphaOpts.rp.id),
      }),
    })
    expect(alphaCreateRes.status).toBe(200)
    expect(await alphaCreateRes.json()).toEqual({ verified: true })

    // 2. Beta cannot overwrite Alpha's credential ID (409)
    const betaNewRes = await fetch(`${baseUrl}/auth/passkeys/new`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: betaCookie },
      body: '{}',
    })
    expect(betaNewRes.status).toBe(200)
    const betaOpts = await betaNewRes.json()

    const forgedCollisionAuth = await createVirtualAuthenticator(alphaAuth.credentialIdBytes)
    const collisionRes = await fetch(`${baseUrl}/auth/passkeys/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: betaCookie },
      body: JSON.stringify({
        userId: betaOpts.user.id,
        credential: await forgedCollisionAuth.buildRegistrationCredential(betaOpts.challenge, betaOpts.rp.id),
      }),
    })
    expect(collisionRes.status).toBe(409)

    // 3. Spoofed userHandle on /auth/passkeys/verify (Alpha credential claiming Beta userHandle) fails with 401
    const startRes = await fetch(`${baseUrl}/auth/passkeys/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    })
    expect(startRes.status).toBe(200)
    const startCookie = extractCookieHeader(startRes)
    const startOpts = await startRes.json()

    const spoofVerifyRes = await fetch(`${baseUrl}/auth/passkeys/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: startCookie },
      body: JSON.stringify({
        credential: await alphaAuth.buildAuthenticationCredential(startOpts.challenge, betaUser.id, 3, startOpts.rpId),
      }),
    })
    expect(spoofVerifyRes.status).toBe(401)

    const meAfterSpoof = await fetch(`${baseUrl}/v1/users/me`, { headers: { Cookie: startCookie } })
    expect(meAfterSpoof.status).toBe(401)

    // 4. Legitimate passkey verify with Alpha's userHandle succeeds and authenticates as Alpha
    const legitVerifyRes = await fetch(`${baseUrl}/auth/passkeys/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: startCookie },
      body: JSON.stringify({
        credential: await alphaAuth.buildAuthenticationCredential(startOpts.challenge, alphaUser.id, 4, startOpts.rpId),
      }),
    })
    expect(legitVerifyRes.status).toBe(200)
    expect(await legitVerifyRes.json()).toEqual({ verified: true })

    const signedInCookie = extractCookieHeader(legitVerifyRes)
    const signedInMe = await fetch(`${baseUrl}/v1/users/me`, { headers: { Cookie: signedInCookie } })
    expect(signedInMe.status).toBe(200)
    expect((await signedInMe.json()).user.id).toBe(alphaUser.id)

    // 5. Validation & normalization edge cases on /auth/passkeys/create and /auth/passkeys/verify
    const getCreate = await fetch(`${baseUrl}/auth/passkeys/create`, { headers: { Cookie: alphaCookie } })
    expect(getCreate.status).toBe(405)
    expect(getCreate.headers.get('allow')).toBe('POST')

    const getVerify = await fetch(`${baseUrl}/auth/passkeys/verify`)
    expect(getVerify.status).toBe(405)
    expect(getVerify.headers.get('allow')).toBe('POST')

    const badJsonCreate = await fetch(`${baseUrl}/auth/passkeys/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: alphaCookie },
      body: '{invalid',
    })
    expect(badJsonCreate.status).toBe(400)

    const arrayCreate = await fetch(`${baseUrl}/auth/passkeys/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: alphaCookie },
      body: '[]',
    })
    expect(arrayCreate.status).toBe(400)

    const emptyUserIdCreate = await fetch(`${baseUrl}/auth/passkeys/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: alphaCookie },
      body: JSON.stringify({ userId: '', credential: {} }),
    })
    expect(emptyUserIdCreate.status).toBe(403)

    // Plain UTF-8 userId on /auth/passkeys/create succeeds
    const alphaNew2Res = await fetch(`${baseUrl}/auth/passkeys/new`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: alphaCookie },
      body: '{}',
    })
    expect(alphaNew2Res.status).toBe(200)
    const alphaOpts2 = await alphaNew2Res.json()
    const alphaAuth2 = await createVirtualAuthenticator()
    const plainUserCreateRes = await fetch(`${baseUrl}/auth/passkeys/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: alphaCookie },
      body: JSON.stringify({
        userId: alphaUser.id,
        credential: await alphaAuth2.buildRegistrationCredential(alphaOpts2.challenge, alphaOpts2.rp.id),
      }),
    })
    expect(plainUserCreateRes.status).toBe(200)
    expect(await plainUserCreateRes.json()).toEqual({ verified: true })

    const badJsonVerify = await fetch(`${baseUrl}/auth/passkeys/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid',
    })
    expect(badJsonVerify.status).toBe(400)

    const arrayVerify = await fetch(`${baseUrl}/auth/passkeys/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '[]',
    })
    expect(arrayVerify.status).toBe(400)

    const missingHandleVerify = await fetch(`${baseUrl}/auth/passkeys/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: { id: alphaAuth.credentialId, response: {} } }),
    })
    expect(missingHandleVerify.status).toBe(401)

    const badB64Verify = await fetch(`${baseUrl}/auth/passkeys/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        credential: { id: alphaAuth.credentialId, response: { userHandle: 'not valid base64url!!!' } },
      }),
    })
    expect(badB64Verify.status).toBe(401)

    // Padded base64url userHandle normalization succeeds on /auth/passkeys/verify
    const startRes2 = await fetch(`${baseUrl}/auth/passkeys/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    })
    expect(startRes2.status).toBe(200)
    const startCookie2 = extractCookieHeader(startRes2)
    const startOpts2 = await startRes2.json()

    const paddedCred = await alphaAuth2.buildAuthenticationCredential(
      startOpts2.challenge,
      alphaUser.id,
      2,
      startOpts2.rpId,
    )
    const rawHandle = paddedCred.response.userHandle
    const padLen = (4 - (rawHandle.length % 4)) % 4
    paddedCred.response.userHandle = rawHandle + '='.repeat(padLen || 4)

    const paddedVerifyRes = await fetch(`${baseUrl}/auth/passkeys/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: startCookie2 },
      body: JSON.stringify({ credential: paddedCred }),
    })
    expect(paddedVerifyRes.status).toBe(200)
    expect(await paddedVerifyRes.json()).toEqual({ verified: true })
  })

  it('serves hardened sign-in component using passkeys helpers, conditional autofill guards, busy states, and events', async () => {
    const [compRes, stylesRes] = await Promise.all([
      fetch(`${baseUrl}/components/sign-in.js`),
      fetch(`${baseUrl}/components/sign-in-styles.js`),
    ])
    expect(compRes.status).toBe(200)
    expect(stylesRes.status).toBe(200)

    const [compCode, stylesCode] = await Promise.all([compRes.text(), stylesRes.text()])
    expect(stylesCode).toContain('export const signInStyles = css`')
    expect(compCode).toContain("import { signInStyles } from './sign-in-styles.js'")
    expect(compCode).toContain("from 'passkeys/public/components/sign-in-helpers.js'")
    expect(compCode).toContain('detectPasskeyCapabilities')
    expect(compCode).toContain('runConditionalPasskeyProbe')
    expect(compCode).toContain('extractErrorMessage')
    expect(compCode).toContain('formatPasskeyError')
    expect(compCode).toContain("autocomplete=\"${this.conditionalMediationAvailable ? 'email webauthn' : 'email'}\"")
    expect(compCode).toContain('inputmode="email"')
    expect(compCode).toContain('this._cancelConditionalProbe()')
    expect(compCode).toContain('this._rearmConditionalIfEligible()')
    expect(compCode).toContain('this._verifyPasskeyCredential(')
    expect(compCode).toContain('this.passkeyBusy')
    expect(compCode).toContain('this._conditionalProbeActive')
    expect(compCode).toContain("this._emit('passkey-verified'")
    expect(compCode).toContain("this._emit('passkey-created'")
    expect(compCode).toContain("this._emit('auth-error'")
    expect(compCode).not.toContain("e.message?.includes('autofill')")
    expect(compCode).not.toContain('throw error')
  })

  it('exercises passkeys sign-in helpers behaviorally (capabilities, conditional probe, and error formatting)', async () => {
    // Modern capability detection + fallback when getClientCapabilities throws
    const modern = await detectPasskeyCapabilities({
      getClientCapabilities: async () => ({
        userVerifyingPlatformAuthenticator: true,
        conditionalGet: false,
      }),
      isUserVerifyingPlatformAuthenticatorAvailable: async () => false,
      isConditionalMediationAvailable: async () => true,
    })
    expect(modern).toEqual({ capable: true, conditionalMediationAvailable: false })

    const fallback = await detectPasskeyCapabilities({
      getClientCapabilities: async () => {
        throw new Error('unsupported')
      },
      isUserVerifyingPlatformAuthenticatorAvailable: async () => false,
      isConditionalMediationAvailable: async () => true,
    })
    expect(fallback).toEqual({ capable: false, conditionalMediationAvailable: true })

    // Conditional probe absorbs background errors, respects stale aborts, and hands off credentials
    const ignored = await runConditionalPasskeyProbe({
      getChallenge: async () => ({ challenge: 'c1' }),
      authenticate: async () => {
        const err = new Error('aborted')
        err.name = 'AbortError'
        throw err
      },
    })
    expect(ignored.status).toBe('ignored')
    expect(ignored.credential).toBeNull()

    let authCalled = false
    const stale = await runConditionalPasskeyProbe({
      getChallenge: async () => ({ challenge: 'c2' }),
      authenticate: async () => {
        authCalled = true
        return { id: 'cred' }
      },
      shouldAbort: () => true,
    })
    expect(stale).toEqual({ status: 'aborted', credential: null })
    expect(authCalled).toBe(false)

    const resolved = await runConditionalPasskeyProbe({
      getChallenge: async () => ({ challenge: 'c3' }),
      authenticate: async (challenge) => ({ id: 'cred-3', challenge: challenge.challenge }),
    })
    expect(resolved).toEqual({ status: 'credential', credential: { id: 'cred-3', challenge: 'c3' } })

    // Nested API error extraction and friendly passkey cancel messaging
    expect(extractErrorMessage({ data: { error: { message: 'Rate limited' } } })).toBe('Rate limited')
    expect(extractErrorMessage({ error: { message: 'Invalid email' } })).toBe('Invalid email')
    expect(formatPasskeyError({ name: 'NotAllowedError', message: 'raw DOMException' }).toLowerCase()).toContain(
      'canceled or timed out',
    )
    expect(formatPasskeyError({ data: { error: { message: 'Challenge expired' } } })).toBe('Challenge expired')
  })

  it('enforces allowed HTTP methods with Allow headers across all /auth/* routes', async () => {
    const cases = [
      { path: '/auth/email/start', method: 'GET', allow: 'POST' },
      { path: '/auth/email/verify', method: 'POST', allow: 'GET' },
      { path: '/auth/email/verify', method: 'HEAD', allow: 'GET' },
      { path: '/auth/passkeys/new', method: 'GET', allow: 'POST' },
      { path: '/auth/passkeys/start', method: 'GET', allow: 'POST' },
      { path: '/auth/passkeys/create', method: 'GET', allow: 'POST' },
      { path: '/auth/passkeys/verify', method: 'GET', allow: 'POST' },
      { path: '/auth/passkeys/list', method: 'POST', allow: 'GET' },
      { path: '/auth/passkeys/check', method: 'DELETE', allow: 'GET, POST' },
      { path: '/auth/passkeys/delete', method: 'GET', allow: 'POST, DELETE' },
      { path: '/auth/passkeys/remove', method: 'GET', allow: 'POST, DELETE' },
    ]

    for (const { path, method, allow } of cases) {
      const res = await fetch(`${baseUrl}${path}`, { method, redirect: 'manual' })
      expect(res.status, `${method} ${path}`).toBe(405)
      expect(res.headers.get('allow'), `${method} ${path} Allow`).toBe(allow)
      expect(res.headers.get('set-cookie'), `${method} ${path} Set-Cookie`).toBeNull()
      if (method !== 'HEAD') {
        expect(await res.json(), `${method} ${path} body`).toEqual({ error: { message: 'Method not allowed' } })
      }
    }

    // Scanners sending HEAD or POST to a valid magic-link URL must get 405 without consuming the one-time token
    const startRes = await fetch(`${baseUrl}/auth/email/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: `method-guard-${Date.now()}@example.com` }),
    })
    expect(startRes.status).toBe(200)
    const { link } = await startRes.json()

    const headVerify = await fetch(link, { method: 'HEAD', redirect: 'manual' })
    expect(headVerify.status).toBe(405)
    expect(headVerify.headers.get('allow')).toBe('GET')

    const postVerify = await fetch(link, { method: 'POST', redirect: 'manual' })
    expect(postVerify.status).toBe(405)
    expect(postVerify.headers.get('allow')).toBe('GET')

    const getVerify = await fetch(link, { method: 'GET', redirect: 'manual' })
    expect(getVerify.status).toBe(302)

    // Authenticated GET on /auth/passkeys/new must also be rejected with 405 before writing a challenge
    const cookie = extractCookieHeader(getVerify)
    const authedGetNew = await fetch(`${baseUrl}/auth/passkeys/new`, {
      method: 'GET',
      headers: { Cookie: cookie },
    })
    expect(authedGetNew.status).toBe(405)
    expect(authedGetNew.headers.get('allow')).toBe('POST')
  })
})
