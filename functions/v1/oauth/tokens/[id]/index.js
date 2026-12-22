import { OAuthToken, revokeOAuthTokenRecord } from '../../../../data/oauth.js'

export async function onRequestDelete(c) {
  if (!c.data.user) {
    return Response.json({ error: { message: 'Authentication required' } }, { status: 401 })
  }
  if (c.data.isAgent) {
    return Response.json(
      { error: { message: 'Forbidden: session authentication required to revoke OAuth connections' } },
      { status: 403 },
    )
  }

  const existing = await c.data.d1.get(OAuthToken, c.params.id)
  if (!existing) {
    return Response.json({ error: { message: 'OAuth connection not found' } }, { status: 404 })
  }
  if (existing.userId !== c.data.user.id) {
    return Response.json(
      { error: { message: 'Forbidden: you can only revoke your own OAuth connections' } },
      { status: 403 },
    )
  }

  await revokeOAuthTokenRecord(c, existing)
  return Response.json({ success: true, message: 'OAuth connection revoked' })
}
