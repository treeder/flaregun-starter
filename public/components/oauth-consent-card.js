import { LitElement, html, css } from 'lit'
import 'material/card/card.js'
import 'material/buttons/button.js'
import 'material/checkbox/checkbox.js'
import 'material/icon/icon.js'
import 'material/divider/divider.js'
import { styles } from '/css/styles.js'

export class OAuthConsentCard extends LitElement {
  static styles = [
    styles,
    css`
      :host {
        display: block;
        width: 100%;
        max-width: 500px;
      }
      .consent-header {
        display: flex;
        flex-direction: column;
        align-items: center;
        text-align: center;
        gap: 10px;
      }
      .client-icon {
        width: 52px;
        height: 52px;
        border-radius: 50%;
        background: var(--md-sys-color-primary-container, #eaddff);
        color: var(--md-sys-color-on-primary-container, #21005d);
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .client-badge {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 4px 10px;
        border-radius: 999px;
        font-size: 0.75rem;
        font-weight: 500;
        background: var(--md-sys-color-secondary-container, #e8def8);
        color: var(--md-sys-color-on-secondary-container, #1d192b);
      }
      .scope-fieldset {
        border: 1px solid var(--md-sys-color-outline-variant, #e0e0e0);
        border-radius: 10px;
        padding: 12px 14px;
        margin: 0;
        background: var(--md-sys-color-surface-container, rgba(0, 0, 0, 0.02));
      }
      .scope-fieldset legend {
        font-size: 0.8125rem;
        font-weight: 600;
        padding: 0 6px;
        color: var(--md-sys-color-on-surface-variant, #49454f);
      }
      .scope-row {
        display: flex;
        align-items: flex-start;
        gap: 12px;
        padding: 10px 4px;
        min-height: 48px;
        box-sizing: border-box;
      }
      .scope-row + .scope-row {
        border-top: 1px solid var(--md-sys-color-outline-variant, #e0e0e0);
      }
      .scope-label {
        display: flex;
        flex-direction: column;
        gap: 2px;
        cursor: pointer;
        flex: 1;
      }
      .scope-title {
        font-weight: 600;
        font-size: 0.875rem;
      }
      .scope-desc {
        font-size: 0.8125rem;
        color: var(--md-sys-color-on-surface-variant, #49454f);
      }
      .meta-box {
        padding: 10px 12px;
        border-radius: 8px;
        background: var(--md-sys-color-surface-container, rgba(0, 0, 0, 0.03));
        font-size: 0.8125rem;
        display: flex;
        flex-direction: column;
        gap: 4px;
        word-break: break-all;
      }
      .actions {
        display: flex;
        gap: 12px;
        justify-content: flex-end;
        flex-wrap: wrap;
      }
    `,
  ]

  static properties = {
    request: { type: Object },
    selectedScopes: { type: Array, state: true },
    submitting: { type: Boolean, state: true },
  }

  constructor() {
    super()
    this.request = null
    this.selectedScopes = []
    this.submitting = false
  }

  willUpdate(changed) {
    if (changed.has('request')) {
      let req = this.request
      if (typeof req === 'string') {
        try {
          req = JSON.parse(req)
        } catch {
          req = null
        }
        this.request = req
      }
      if (req && Array.isArray(req.scopes)) {
        this.selectedScopes = req.scopes.map((s) => s.scope)
      }
    }
  }

  toggleScope(scope, required, checked) {
    if (required) return
    const set = new Set(this.selectedScopes)
    if (checked) {
      set.add(scope)
      if (scope === 'write' && this.request?.scopes?.some((s) => s.scope === 'read')) {
        set.add('read')
      }
    } else {
      set.delete(scope)
      if (scope === 'read') {
        set.delete('write')
      }
    }
    this.selectedScopes = [...set]
  }

  submitDecision(decision) {
    if (this.submitting) return
    this.submitting = true
    const form = this.renderRoot.querySelector('#oauth-consent-form')
    const decisionInput = this.renderRoot.querySelector('#oauth-decision-input')
    if (decisionInput) {
      decisionInput.value = decision
    }
    if (form) {
      form.submit()
    }
  }

  render() {
    const req = this.request
    if (!req) return html``

    return html`
      <md-card class="p24 w100" style="box-sizing: border-box;">
        <form
          id="oauth-consent-form"
          method="POST"
          action="/oauth/authorize"
          aria-labelledby="oauth-consent-heading"
          class="flex col g16"
          @submit=${(e) => {
            e.preventDefault()
            this.submitDecision('approve')
          }}>
          <input type="hidden" name="consent_token" value="${req.consentToken}" />
          <input type="hidden" id="oauth-decision-input" name="decision" value="approve" />
          <input type="hidden" name="scopes_submitted" value="1" />
          ${this.selectedScopes.map((scope) => html`<input type="hidden" name="scope" value="${scope}" />`)}

          <div class="consent-header">
            <div class="client-icon" aria-hidden="true">
              <md-icon>smart_toy</md-icon>
            </div>
            <h1 id="oauth-consent-heading" class="headline-small" style="margin: 0;">Authorize ${req.clientName}</h1>
            <div class="client-badge">
              <md-icon style="font-size: 1rem;" aria-hidden="true">${req.isCimd ? 'verified' : 'apps'}</md-icon>
              <span>${req.isCimd ? 'Verified via Client Metadata URL' : 'Registered MCP Client'}</span>
            </div>
            <p class="text-muted small" style="margin: 0;">
              <strong>${req.clientName}</strong> wants to connect to your Flaregun account via MCP.
            </p>
          </div>

          <div class="meta-box">
            <div><strong>Signed in as:</strong> ${req.userEmail || req.userName}</div>
            <div><strong>MCP Endpoint:</strong> <code>${req.resource}</code></div>
            <div><strong>Redirect target:</strong> <code>${req.redirectHost}</code></div>
          </div>

          <fieldset class="scope-fieldset">
            <legend>Requested permissions</legend>
            ${req.scopes.map((item) => {
              const id = `scope-checkbox-${item.scope}`
              const checked = this.selectedScopes.includes(item.scope)
              return html`
                <div class="scope-row">
                  <md-checkbox
                    id="${id}"
                    ?checked=${checked}
                    ?disabled=${item.required || this.submitting}
                    @change=${(e) => this.toggleScope(item.scope, item.required, Boolean(e.target.checked))}></md-checkbox>
                  <label class="scope-label" for="${id}">
                    <span class="scope-title">
                      ${item.label}
                      <code>(${item.scope})</code>
                      ${item.required ? html`<span class="text-muted small"> · Required</span>` : ''}
                    </span>
                    ${item.description ? html`<span class="scope-desc">${item.description}</span>` : ''}
                  </label>
                </div>
              `
            })}
          </fieldset>

          <md-divider></md-divider>

          <div class="actions">
            <md-button
              type="button"
              color="outlined"
              ?disabled=${this.submitting}
              @click=${() => this.submitDecision('deny')}>
              Deny
            </md-button>
            <md-button
              type="button"
              color="filled"
              ?disabled=${this.submitting}
              aria-busy="${this.submitting ? 'true' : 'false'}"
              @click=${() => this.submitDecision('approve')}>
              <md-icon slot="icon" aria-hidden="true">check</md-icon>
              ${this.submitting ? 'Authorizing...' : 'Allow Access'}
            </md-button>
          </div>

          <p class="text-muted small text-center" style="margin: 0;">
            You can revoke this client at any time from <a href="/settings">Account Settings</a>.
          </p>
        </form>
      </md-card>
    `
  }
}

if (!customElements.get('oauth-consent-card')) {
  customElements.define('oauth-consent-card', OAuthConsentCard)
}
