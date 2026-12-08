import { getSession, setSession } from 'passkeys/src/sessions.js'
import { clearAuthCookies } from './utils.js'

async function handleSignOut(c) {
  // Invalidate session in KV
  try {
    const sess = await getSession({ request: c.request, kv: c.data.kv })
    if (sess && sess.id) {
      await setSession({ request: c.request, kv: c.data.kv }, {})
      await c.data.kv.delete(`session-${sess.id}`)
    }
  } catch (e) {
    c.data.logger.error(e)
  }

  const headers = new Headers({
    Location: '/',
  })

  clearAuthCookies(c, headers)

  return new Response(null, {
    status: 302,
    headers,
  })
}

export const onRequest = handleSignOut
export const onRequestGet = handleSignOut
export const onRequestPost = handleSignOut
