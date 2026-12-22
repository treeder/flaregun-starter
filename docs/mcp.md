# Built-In Model Context Protocol (MCP) Server

Every Flaregun Starter app comes with a built-in [Model Context Protocol (MCP)](https://modelcontextprotocol.io/) endpoint at `/mcp`, allowing AI agents (Claude, ChatGPT, Antigravity, Cursor, VS Code, Windsurf, Cline, MCP Inspector) to interact with your application out of the box.

The server supports **both** authentication flows:

1. **OAuth 2.1 (Recommended for interactive MCP clients)** — one-click browser sign-in with PKCE (`S256`), RFC 9728 discovery, RFC 8707 audience binding, Client ID Metadata Documents (CIMD), and Dynamic Client Registration (DCR).
2. **Scoped API Keys (For headless agents, scripts, & static JSON configs)** — bearer keys managed in `/settings`.

---

## 1. Authentication via OAuth 2.1 (Recommended)

Point any OAuth-capable MCP client directly at your `/mcp` URL:

```text
https://your-app.example.com/mcp
```

No manual API keys or client credentials are required. The client discovers the OAuth endpoints automatically:

- **Challenge Header**: Unauthenticated requests to `/mcp` return `401 Unauthorized` with:
  ```http
  WWW-Authenticate: Bearer realm="Flaregun MCP", resource_metadata="https://your-app.example.com/.well-known/oauth-protected-resource/mcp", scope="mcp read write"
  ```
- **Protected Resource Metadata (RFC 9728)**: `GET /.well-known/oauth-protected-resource/mcp` (and `/.well-known/oauth-protected-resource`)
- **Authorization Server Metadata (RFC 8414)**: `GET /.well-known/oauth-authorization-server` (advertises `"client_id_metadata_document_supported": true`)
- **Client Onboarding**:
  - **CIMD (Preferred)**: Clients pass an `https://` metadata document URL as `client_id`. The server validates the URL (blocking private/loopback SSRF targets and redirects), verifies `client_id` match, and caches metadata in KV.
  - **Dynamic Client Registration (RFC 7591 Fallback)**: `POST /oauth/register` issues a `client_id` (and optional `client_secret` for confidential clients) stored in D1 (`oauthClients`).
- **Interactive Consent**: `GET /oauth/authorize` redirects unauthenticated users to `/signin?redirect=...` (supporting Passkeys and email magic links), then displays a Material 3 consent screen where the user reviews and approves or narrows requested scopes (`mcp`, `read`, `write`).
- **Token Exchange & Refresh Rotation**: `POST /oauth/token` enforces PKCE `S256` and RFC 8707 `resource` binding, issuing short-lived access tokens (`fg_oat_...`, 1 hour) and rotating refresh tokens (`fg_ort_...`, 30 days) hashed with SHA-256 in D1 and cached in KV.
- **Revocation**: Clients can revoke via `POST /oauth/revoke` (RFC 7009), and users can inspect or disconnect active OAuth clients anytime from **`/settings`** (`GET /v1/oauth/tokens`, `DELETE /v1/oauth/tokens/:id`).

OAuth tokens issued for `/mcp` are strictly audience-bound to `/mcp` (per RFC 8707) and only accepted via the `Authorization: Bearer <token>` header.

---

## 2. Authentication via API Keys (Alternative)

For CLI tools, CI pipelines, or clients configured via static JSON, generate a scoped API key in the web UI under **`/settings`** (**MCP & API Keys**), or create one via the REST API while signed in:

```bash
POST /v1/apiKeys
Content-Type: application/json
Cookie: session=...

{
  "apiKey": {
    "name": "Cursor Agent",
    "scopes": ["mcp", "read", "write"]
  }
}
```

Response (`201 Created`):

```json
{
  "apiKey": {
    "id": "...",
    "name": "Cursor Agent",
    "maskedKey": "fg_key_abc1...xyz9",
    "key": "fg_key_...",
    "scopes": ["mcp", "read", "write"]
  }
}
```

Pass the key using any of:

- `Authorization: Bearer <your_api_key>`
- `x-api-key: <your_api_key>`
- `?token=<your_api_key>` (on `/mcp`)

Raw keys are hashed with SHA-256 (`keyHash`) before storage in D1 and KV, so the full token is only returned once upon creation.

---

## 3. Connecting MCP Clients

### OAuth 2.1 (URL-only)

Add your server URL (`http://localhost:8787/mcp` locally or `https://your-app.workers.dev/mcp` in production) in Claude, ChatGPT, VS Code, Cursor, or MCP Inspector and complete the browser sign-in prompt.

### Streamable HTTP with API Key

```json
{
  "mcpServers": {
    "flaregun": {
      "url": "http://localhost:8787/mcp",
      "headers": {
        "Authorization": "Bearer fg_key_YOUR_API_KEY"
      }
    }
  }
}
```

---

## 4. Protocol Support

The `/mcp` endpoint ([`functions/mcp/index.js`](../functions/mcp/index.js) and [`functions/services/mcpServer.js`](../functions/services/mcpServer.js)) supports:

- **Protocol Versions**: `2026-07-28`, `2025-11-25`
- **Authorization**: OAuth 2.1 + PKCE (`S256`), RFC 9728, RFC 8414, RFC 8707, CIMD, RFC 7591 DCR, RFC 7009 revocation, and scoped API keys
- **Transports**: Stateless Streamable HTTP (`POST /mcp`), server status metadata (`GET /mcp`), and session close (`DELETE /mcp`)
- **JSON-RPC Methods**: `server/discover`, `initialize`, `ping`, `tools/list`, `tools/call`, `resources/list`, `resources/templates/list`, `resources/read`, `prompts/list`, and `prompts/get`

---

## 5. Adding Your Own Tools, Resources & Prompts

Edit [`functions/services/mcpTools.js`](../functions/services/mcpTools.js) to register tools for your app's models. Each tool entry defines its schema and `handler(c, args)` in one place:

```js
export const TOOLS = [
  {
    name: 'myCustomTool',
    title: 'My Custom Tool',
    description: 'Describe what this tool does for AI agents.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Record ID' },
      },
      required: ['id'],
    },
    async handler(c, args) {
      const item = await c.data.d1.get(MyModel, args.id)
      return {
        content: [{ type: 'text', text: JSON.stringify(item, null, 2) }],
        isError: false,
      }
    },
  },
]
```
