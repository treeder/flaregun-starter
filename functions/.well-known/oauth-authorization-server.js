import { getAuthorizationServerMetadata, getOAuthOrigin } from '../services/oauthServer.js'

export async function onRequestGet(c) {
  const origin = getOAuthOrigin(c)
  return Response.json(getAuthorizationServerMetadata(origin), {
    headers: {
      'Cache-Control': 'public, max-age=300',
    },
  })
}
