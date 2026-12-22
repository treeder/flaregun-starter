import { LitElement, html, css } from 'lit'
import 'material/buttons/button.js'
import 'material/buttons/icon-button.js'
import 'material/card/card.js'
import 'material/icon/icon.js'
import 'material/divider/divider.js'
import { snack } from 'material/snackbar/snackbar.js'
import '/components/confirm-dialog.js'
import { styles } from '/css/styles.js'
import { api } from 'api'

let lastAnnouncedOAuthCopy = ''

export class OAuthAppsCard extends LitElement {
  static styles = [
    styles,
    css`
      :host {
        display: block;
        width: 100%;
      }
      .settings-section {
        display: flex;
        flex-direction: column;
        gap: 16px;
      }
      .endpoint-box {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
        padding: 12px 14px;
        border-radius: 8px;
        background: var(--md-sys-color-surface-container-highest, #ece6f0);
        color: var(--md-sys-color-on-surface, #1d1b20);
      }
      .endpoint-url {
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 0.8125rem;
        font-weight: 600;
        word-break: break-all;
      }
      .app-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 12px 16px;
        border-radius: 8px;
        background: var(--md-sys-color-surface-container, rgba(0, 0, 0, 0.04));
        border: 1px solid var(--md-sys-color-outline-variant, #e0e0e0);
        gap: 12px;
      }
      .app-info {
        display: flex;
        align-items: center;
        gap: 12px;
        min-width: 0;
      }
      .app-icon {
        width: 40px;
        height: 40px;
        border-radius: 50%;
        background: var(--md-sys-color-primary-container, #eaddff);
        color: var(--md-sys-color-on-primary-container, #21005d);
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      .badge {
        font-size: 0.6875rem;
        padding: 2px 8px;
        border-radius: 12px;
        background: var(--md-sys-color-secondary-container, #e8def8);
        color: var(--md-sys-color-on-secondary-container, #1d192b);
        font-weight: 500;
        display: inline-block;
      }
      .feedback-msg {
        padding: 10px 14px;
        border-radius: 6px;
        font-size: 0.8125rem;
        font-weight: 500;
      }
      .feedback-success {
        background: var(--md-sys-color-success-container, #d6f5df);
        color: var(--md-sys-color-on-success-container, #0b4621);
        border: 1px solid var(--md-sys-color-success-outline, #2b7f48);
      }
      .feedback-error {
        background: var(--md-sys-color-error-container, #ffdad6);
        color: var(--md-sys-color-on-error-container, #93000a);
        border: 1px solid var(--md-sys-color-error-outline, #ba1a1a);
      }
      .copy-wrap {
        display: inline-flex;
        align-items: center;
        gap: 8px;
      }
      .copy-status {
        font-size: 0.75rem;
        font-weight: 500;
        color: var(--md-sys-color-primary, #6750a4);
        opacity: 0;
        transition: opacity 0.15s ease;
      }
      .copy-status.visible {
        opacity: 1;
      }
      .copy-status.failed {
        color: var(--md-sys-color-error, #ba1a1a);
      }
      md-icon-button.error {
        --md-icon-button-icon-color: var(--error-color, var(--md-sys-color-error, #ba1a1a));
      }
    `,
  ]

  static properties = {
    tokens: { type: Array },
    loading: { type: Boolean },
    message: { type: Object },
    copyState: { type: Object },
  }

  constructor() {
    super()
    this.tokens = []
    this.loading = false
    this.message = null
    this.copyState = null
    this._copyTimer = null
  }

  connectedCallback() {
    super.connectedCallback()
    this.fetchTokens()
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    if (this._copyTimer) {
      clearTimeout(this._copyTimer)
      this._copyTimer = null
    }
  }

  get mcpEndpoint() {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:8787'
    return `${origin}/mcp`
  }

  async fetchTokens() {
    this.loading = true
    try {
      const res = await api('/v1/oauth/tokens')
      this.tokens = res?.tokens || []
    } catch (err) {
      console.error('Failed to fetch OAuth connections', err)
    } finally {
      this.loading = false
    }
  }

  async revokeToken(tokenId, clientName) {
    const dialog = this.renderRoot.querySelector('#oauthConfirmDialog')
    const confirmed = await dialog.confirm({
      headline: 'Disconnect MCP Client',
      message: `Are you sure you want to revoke access for "${clientName || 'MCP Client'}"? It will need to re-authorize via OAuth to reconnect.`,
      confirmText: 'Disconnect',
      destructive: true,
      icon: 'link_off',
    })
    if (!confirmed) return

    this.message = null
    try {
      await api(`/v1/oauth/tokens/${tokenId}`, { method: 'DELETE' })
      this.message = { type: 'success', text: 'MCP client disconnected.' }
      snack('MCP client disconnected')
      await this.fetchTokens()
    } catch (err) {
      console.error('Failed to revoke OAuth connection', err)
      this.message = { type: 'error', text: err.message || 'Failed to disconnect client' }
    }
  }

  async copyEndpoint() {
    let ok = false
    try {
      await navigator.clipboard.writeText(this.mcpEndpoint)
      ok = true
    } catch {
      ok = false
    }

    clearTimeout(this._copyTimer)
    let statusMessage = ok ? 'Copied' : 'Copy failed'
    if (statusMessage === lastAnnouncedOAuthCopy) {
      statusMessage += '\u00A0'
    }
    lastAnnouncedOAuthCopy = statusMessage
    this.copyState = { ok, failed: !ok, message: statusMessage }
    this._copyTimer = setTimeout(() => {
      this.copyState = null
      this._copyTimer = null
    }, 2000)
  }

  render() {
    return html`
      <confirm-dialog id="oauthConfirmDialog"></confirm-dialog>

      <md-card class="p24 w100" style="box-sizing: border-box;">
        <div class="settings-section">
          <div>
            <div class="title-large flex aic g8">
              <md-icon style="color: var(--md-sys-color-primary, #6750a4);">verified_user</md-icon>
              <span>Connected MCP Clients (OAuth 2.1)</span>
            </div>
            <div class="text-muted small mt4">
              Paste your MCP Server URL into OAuth-capable clients (Claude, ChatGPT, VS Code, Cursor, MCP Inspector) for
              one-click sign-in without managing API keys.
            </div>
          </div>

          <div class="endpoint-box">
            <span class="endpoint-url">${this.mcpEndpoint}</span>
            <span class="copy-wrap">
              <md-button type="button" color="outlined" size="small" @click=${this.copyEndpoint}>
                <md-icon slot="icon" aria-hidden="true">${this.copyState?.ok ? 'check' : 'content_copy'}</md-icon>
                Copy MCP URL
              </md-button>
              <span
                class="copy-status ${this.copyState ? 'visible' : ''} ${this.copyState?.failed ? 'failed' : ''}"
                role="status"
                >${this.copyState?.message || ''}</span
              >
            </span>
          </div>

          ${
            this.message
              ? html`<div class="feedback-msg feedback-${this.message.type}" role="status">${this.message.text}</div>`
              : ''
          }

          <div class="flex col g12">
            ${
              this.loading
                ? html`<div class="text-muted p16 text-center">Loading connected MCP clients...</div>`
                : this.tokens.length === 0
                  ? html`
                      <div
                        class="text-muted p16 text-center"
                        style="background: var(--md-sys-color-surface-container, rgba(0,0,0,0.02)); border-radius: 8px;">
                        No OAuth MCP clients connected yet. Add <code>${this.mcpEndpoint}</code> to your AI client to
                        connect via OAuth 2.1.
                      </div>
                    `
                  : this.tokens.map(
                      (t) => html`
                        <div class="app-item">
                          <div class="app-info">
                            <div class="app-icon">
                              <md-icon>${t.isCimd ? 'verified' : 'smart_toy'}</md-icon>
                            </div>
                            <div class="flex col g4">
                              <div style="font-weight: 500; font-size: 0.875rem;">${t.clientName}</div>
                              <div class="flex g8 aic flexw">
                                ${(t.scopes || []).map((s) => html`<span class="badge">${s}</span>`)}
                                ${
                                  t.lastUsedAt
                                    ? html`<span class="text-muted small"
                                        >Last used ${new Date(t.lastUsedAt).toLocaleDateString()}</span
                                      >`
                                    : html`<span class="text-muted small">Never used</span>`
                                }
                              </div>
                            </div>
                          </div>
                          <md-icon-button
                            class="error"
                            title="Disconnect MCP Client"
                            aria-label="Disconnect ${t.clientName || 'MCP Client'}"
                            @click=${() => this.revokeToken(t.id, t.clientName)}>
                            <md-icon>link_off</md-icon>
                          </md-icon-button>
                        </div>
                      `,
                    )
            }
          </div>
        </div>
      </md-card>
    `
  }
}

if (!customElements.get('oauth-apps-card')) {
  customElements.define('oauth-apps-card', OAuthAppsCard)
}
