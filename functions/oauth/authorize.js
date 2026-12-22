import { nanoid } from 'nanoid'
import { html } from 'rend'
import {
  CONSENT_TTL_SECONDS,
  OAUTH_SCOPE_DESCRIPTIONS,
  consumeSingleUseOAuthCode,
  storeSingleUseOAuthCode,
} from '../data/oauth.js'
import { buildRedirectUrl, createAuthorizationCode, validateAuthorizeRequest } from '../services/oauthServer.js'
import { escapeHtml } from '../utils.js'

const CONSENT_SECURITY_HEADERS = {
  'Cache-Control': 'no-store',
  Pragma: 'no-cache',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "frame-ancestors 'none'",
}

async function renderOAuthError(c, title, message, status = 400) {
  const res = await c.data.rend.html({
    title,
    errorTitle: title,
    errorMessage: message,
    main: renderErrorView,
  })
  const headers = new Headers(res.headers)
  for (const [k, v] of Object.entries(CONSENT_SECURITY_HEADERS)) {
    headers.set(k, v)
  }
  return new Response(res.body, { status, headers })
}

function renderErrorView(d) {
  return html`
    <script type="module">
      import 'material/card/card.js'
      import 'material/buttons/button.js'
      import 'material/icon/icon.js'
    </script>
    <div class="page-container flex col aic jcc mt40">
      <md-card class="p24 w100" style="max-width: 480px; box-sizing: border-box;">
        <div class="flex col g16 aic text-center">
          <md-icon style="font-size: 2.5rem; color: var(--md-sys-color-error, #ba1a1a);" aria-hidden="true"
            >error</md-icon
          >
          <h1 class="headline-small" style="margin: 0;">${escapeHtml(d.errorTitle)}</h1>
          <p class="text-muted" style="margin: 0;">${escapeHtml(d.errorMessage)}</p>
          <md-button color="outlined" href="/">Return Home</md-button>
        </div>
      </md-card>
    </div>
  `
}

function renderConsentView(d) {
  const payload = {
    consentToken: d.consentToken,
    clientName: d.params.clientName,
    clientId: d.params.clientId,
    clientUri: d.params.clientUri,
    isCimd: d.params.isCimd,
    redirectHost: d.redirectHost,
    resource: d.params.resource,
    userEmail: d.userEmail,
    userName: d.userName,
    scopes: d.scopeItems,
  }

  return html`
    <script type="module">
      import '/components/oauth-consent-card.js'
    </script>
    <div class="page-container flex col aic jcc mt40">
      <oauth-consent-card request="${escapeHtml(JSON.stringify(payload))}"></oauth-consent-card>
      <noscript>
        <form method="POST" action="/oauth/authorize" style="max-width: 480px; margin-top: 16px;">
          <input type="hidden" name="consent_token" value="${escapeHtml(d.consentToken)}" />
          <p>JavaScript is disabled. Authorize <strong>${escapeHtml(d.params.clientName)}</strong>?</p>
          <button type="submit" name="decision" value="approve">Allow Access</button>
          <button type="submit" name="decision" value="deny">Deny</button>
        </form>
      </noscript>
    </div>
  `
}

export async function onRequestGet(c) {
  const url = new URL(c.request.url)
  const validation = await validateAuthorizeRequest(c, url.searchParams)

  if (validation.fatalError) {
    return await renderOAuthError(c, 'Authorization Error', validation.fatalError, 400)
  }

  if (validation.redirectError) {
    return new Response(null, {
      status: 302,
      headers: {
        Location: validation.redirectError,
        'Cache-Control': 'no-store',
      },
    })
  }

  // Require an interactive browser session (never allow API keys or OAuth bearer tokens to approve consent)
  if (!c.data.user || c.data.isAgent) {
    const returnTo = `${url.pathname}${url.search}`
    return new Response(null, {
      status: 302,
      headers: {
        Location: `/signin?redirect=${encodeURIComponent(returnTo)}`,
        'Cache-Control': 'no-store',
      },
    })
  }

  const consentToken = nanoid(32)
  await storeSingleUseOAuthCode(
    c,
    'consent',
    consentToken,
    {
      userId: c.data.user.id,
      ...validation.params,
      createdAt: new Date().toISOString(),
    },
    CONSENT_TTL_SECONDS,
  )

  let redirectHost = validation.params.redirectUri
  try {
    const parsed = new URL(validation.params.redirectUri)
    redirectHost = parsed.host || parsed.protocol
  } catch {}

  const scopeItems = validation.params.scopes.map((scope) => ({
    scope,
    label: OAUTH_SCOPE_DESCRIPTIONS[scope]?.label || scope,
    description: OAUTH_SCOPE_DESCRIPTIONS[scope]?.description || '',
    required: scope === 'mcp',
  }))

  const res = await c.data.rend.html({
    title: 'Authorize MCP Client',
    consentToken,
    params: validation.params,
    redirectHost,
    scopeItems,
    userEmail: c.data.user.email || '',
    userName: c.data.user.name || c.data.user.email || 'Signed-in user',
    main: renderConsentView,
  })

  const headers = new Headers(res.headers)
  for (const [k, v] of Object.entries(CONSENT_SECURITY_HEADERS)) {
    headers.set(k, v)
  }
  return new Response(res.body, { status: 200, headers })
}

async function parseConsentSubmission(request) {
  const contentType = (request.headers.get('Content-Type') || '').toLowerCase()
  if (contentType.includes('application/json')) {
    try {
      const json = await request.json()
      return {
        consentToken: String(json?.consent_token || '').trim(),
        decision: String(json?.decision || '').trim(),
        scopes: Array.isArray(json?.scopes) ? json.scopes.map((s) => String(s).trim()).filter(Boolean) : null,
      }
    } catch {
      return null
    }
  }

  if (contentType.includes('multipart/form-data')) {
    try {
      const form = await request.formData()
      const scopes = form
        .getAll('scope')
        .map((s) => String(s).trim())
        .filter(Boolean)
      return {
        consentToken: String(form.get('consent_token') || '').trim(),
        decision: String(form.get('decision') || '').trim(),
        scopes: form.has('scopes_submitted') || scopes.length > 0 ? scopes : null,
      }
    } catch {
      return null
    }
  }

  const raw = await request.text()
  const params = new URLSearchParams(raw)
  const scopes = params
    .getAll('scope')
    .map((s) => String(s).trim())
    .filter(Boolean)
  return {
    consentToken: String(params.get('consent_token') || '').trim(),
    decision: String(params.get('decision') || '').trim(),
    scopes: params.has('scopes_submitted') || scopes.length > 0 ? scopes : null,
  }
}

export async function onRequestPost(c) {
  if (!c.data.user || c.data.isAgent) {
    return await renderOAuthError(
      c,
      'Sign In Required',
      'Please sign in with your account to authorize this client.',
      401,
    )
  }

  const submitted = await parseConsentSubmission(c.request)
  if (!submitted || !submitted.consentToken) {
    return await renderOAuthError(
      c,
      'Invalid Request',
      'The authorization request is missing its security token. Please restart from your MCP client.',
      400,
    )
  }

  // Consume consent token atomically in D1 (strictly single-use anti-CSRF)
  const consent = await consumeSingleUseOAuthCode(c, 'consent', submitted.consentToken)
  if (!consent) {
    return await renderOAuthError(
      c,
      'Authorization Expired',
      'This authorization request has expired or was already used. Please restart from your MCP client.',
      400,
    )
  }

  if (consent.userId !== c.data.user.id) {
    return await renderOAuthError(
      c,
      'Account Mismatch',
      'Your signed-in session changed while authorizing this request. Please restart from your MCP client.',
      403,
    )
  }

  if (submitted.decision !== 'approve') {
    const denyUrl = buildRedirectUrl(consent.redirectUri, {
      error: 'access_denied',
      error_description: 'The user denied the authorization request.',
      state: consent.state,
    })
    return new Response(null, {
      status: 302,
      headers: {
        Location: denyUrl,
        'Cache-Control': 'no-store',
      },
    })
  }

  let grantedScopes = consent.scopes
  if (submitted.scopes !== null) {
    const allowedSet = new Set(consent.scopes)
    grantedScopes = [...new Set(submitted.scopes.filter((s) => allowedSet.has(s)))]
    if (consent.scopes.includes('mcp') && !grantedScopes.includes('mcp')) {
      grantedScopes.unshift('mcp')
    }
    // Keep backend write->read implication consistent with user consent: if read was explicitly denied, do not grant write
    if (consent.scopes.includes('read') && !grantedScopes.includes('read')) {
      grantedScopes = grantedScopes.filter((s) => s !== 'write')
    }
    if (grantedScopes.length === 0) {
      const denyUrl = buildRedirectUrl(consent.redirectUri, {
        error: 'access_denied',
        error_description: 'No permissions were granted.',
        state: consent.state,
      })
      return new Response(null, {
        status: 302,
        headers: {
          Location: denyUrl,
          'Cache-Control': 'no-store',
        },
      })
    }
  }

  const code = await createAuthorizationCode(c, {
    userId: c.data.user.id,
    clientId: consent.clientId,
    clientName: consent.clientName,
    clientUri: consent.clientUri,
    isCimd: consent.isCimd,
    redirectUri: consent.redirectUri,
    codeChallenge: consent.codeChallenge,
    codeChallengeMethod: 'S256',
    scopes: grantedScopes,
    resource: consent.resource,
  })

  const approveUrl = buildRedirectUrl(consent.redirectUri, {
    code,
    state: consent.state,
  })

  return new Response(null, {
    status: 302,
    headers: {
      Location: approveUrl,
      'Cache-Control': 'no-store',
    },
  })
}
