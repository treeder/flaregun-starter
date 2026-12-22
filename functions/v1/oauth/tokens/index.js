import { OAuthToken, formatOAuthToken } from '../../../data/oauth.js'

export async function onRequestGet(c) {
  if (!c.data.user) {
    return Response.json({ error: { message: 'Authentication required' } }, { status: 401 })
  }
  if (c.data.isAgent) {
    return Response.json(
      { error: { message: 'Forbidden: session authentication required to manage OAuth connections' } },
      { status: 403 },
    )
  }

  const tokens = await c.data.d1.query(OAuthToken, {
    where: { userId: c.data.user.id },
    order: [['createdAt', 'desc']],
  })

  return Response.json({
    tokens: tokens.map(formatOAuthToken),
  })
}
