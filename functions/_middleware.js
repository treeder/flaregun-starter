import { Rend } from 'rend'
import { layout } from './layout.js'
import { init, initRequest } from './init.js'
import { once } from 'once'
import { cors } from 'flaregun/middleware/cors.js'

import { getSession } from 'passkeys/src/sessions.js'
import { extractApiKeyToken, hasApiKeyScope, resolveApiKey } from './data/apiKeys.js'
import { isOAuthAccessToken, resolveOAuthToken } from './data/oauth.js'
import { User, findOrCreateUserByEmail } from './data/users.js'
import { getOAuthOrigin } from './services/oauthServer.js'

function isAuthorizedForOAuthResource(c, reqPathname, resourceUri) {
  const cleanReq = reqPathname.replace(/\/+$/, '') || '/'
  let boundPath = '/mcp'
  if (resourceUri) {
    try {
      const parsedResource = new URL(resourceUri)
      const expectedOrigin = getOAuthOrigin(c)
      if (expectedOrigin && parsedResource.origin.toLowerCase() !== expectedOrigin.toLowerCase()) {
        return false
      }
      boundPath = parsedResource.pathname.replace(/\/+$/, '') || '/mcp'
    } catch {
      return false
    }
  }
  return cleanReq === boundPath || cleanReq.startsWith(`${boundPath}/`)
}

export async function wrap(c) {
  await initRequest(c)
  try {
    await once(init, c)

    const reqPathname = new URL(c.request.url).pathname

    // Check auth (OAuth 2.1 Bearer token or API key first, otherwise session cookie)
    const token = extractApiKeyToken(c.request)
    if (token) {
      if (isOAuthAccessToken(token)) {
        // Per OAuth 2.1 / RFC 9728 bearer_methods_supported: ["header"], only accept OAuth tokens via Authorization: Bearer
        const authHeader = c.request.headers.get('Authorization') || ''
        if (authHeader.toLowerCase().startsWith('bearer ') && authHeader.slice(7).trim() === token) {
          const oauthToken = await resolveOAuthToken(c, token)
          if (oauthToken && isAuthorizedForOAuthResource(c, reqPathname, oauthToken.data?.resource)) {
            const user = await c.data.d1.get(User, oauthToken.userId)
            if (user) {
              c.data.user = user
              c.data.oauthToken = oauthToken
              c.data.isAgent = true
              c.data.authMethod = 'oauth'
            }
          }
        }
      } else {
        const apiKey = await resolveApiKey(c, token)
        if (apiKey) {
          const user = await c.data.d1.get(User, apiKey.userId)
          if (user) {
            c.data.user = user
            c.data.apiKey = apiKey
            c.data.isAgent = true
            c.data.authMethod = 'apiKey'
          }
        }
      }
    } else {
      const sess = await getSession({ request: c.request, kv: c.data.kv })
      if (sess && sess.userId) {
        let user = await c.data.d1.get(User, sess.userId)
        let kvUser = null
        if (!user || !user.email) {
          try {
            kvUser = await c.data.kv.getJSON(`users-${sess.userId}`)
          } catch (e) {}
        }

        const rawEmail = user?.email || sess?.email || kvUser?.email || (sess.userId.includes('@') ? sess.userId : null)
        const email = rawEmail ? String(rawEmail).trim().toLowerCase() || null : null

        if (!user) {
          if (email) {
            const result = await findOrCreateUserByEmail(c.data.d1, email, { id: sess.userId })
            user = result.user
          } else {
            user = { id: sess.userId, email: null }
            try {
              const inserted = await c.data.d1.insert(User, user)
              user = inserted?.object || user
            } catch (e) {
              const existing = await c.data.d1.get(User, sess.userId)
              if (existing) {
                user = existing
              } else {
                throw e
              }
            }
          }
        } else if (!user.email && email) {
          try {
            await c.data.d1.update(User, user.id, { email })
            user.email = email
          } catch (e) {}
        }
        c.data.user = user
        c.data.authMethod = 'session'
      }
    }

    if (c.data.apiKey && reqPathname.startsWith('/v1/') && !reqPathname.startsWith('/v1/apiKeys')) {
      const isReadMethod = c.request.method === 'GET' || c.request.method === 'HEAD' || c.request.method === 'OPTIONS'
      const requiredScope = isReadMethod ? 'read' : 'write'
      if (!hasApiKeyScope(c, requiredScope)) {
        return Response.json(
          { error: { message: `Forbidden: API key lacks required "${requiredScope}" scope` } },
          { status: 403 },
        )
      }
    }

    c.data.rend = new Rend({
      layout,
      data: {
        get user() {
          return c.data.user
        },
        get path() {
          return c.url ? c.url.pathname : c.request ? new URL(c.request.url).pathname : ''
        },
      },
    })

    return await c.next()
  } catch (err) {
    return await c.data.errorHandler.handle(c, err)
  }
}

export const onRequest = [cors, wrap]
