import { getOAuthOrigin, getProtectedResourceMetadata } from '../../services/oauthServer.js'

export async function onRequestGet(c) {
  const origin = getOAuthOrigin(c)
  return Response.json(getProtectedResourceMetadata(origin), {
    headers: {
      'Cache-Control': 'public, max-age=300',
    },
  })
}
