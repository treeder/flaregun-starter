import { html, css, LitElement } from 'lit'
import 'material/buttons/button.js'
import 'material/text/text-field.js'
import 'material/card/card.js'
import 'material/icon/icon.js'
import 'material/divider/divider.js'
import { api } from 'api'
import state from 'state'
import { startRegistration, startAuthentication } from 'passkeys/public/js/auth.js'
import { styles } from '/css/styles.js'
import { signOut } from './auth-utils.js'

export class SignIn extends LitElement {
  static styles = [
    styles,
    css`
      :host {
        display: block;
        inline-size: 100%;
        max-inline-size: 420px;
        container-type: inline-size;
        --_success-color: var(--success-color, #1b5e20);
      }

      @media (prefers-color-scheme: dark) {
        :host {
          --_success-color: var(--success-color, #81c784);
        }
      }

      .signin-card {
        box-sizing: border-box;
        padding-block: 28px;
        padding-inline: 24px;
      }

      .divider {
        display: flex;
        align-items: center;
        text-align: center;
        margin: 8px 0;
      }

      .divider::before,
      .divider::after {
        content: '';
        flex: 1;
        border-bottom: 1px solid var(--md-sys-color-outline-variant, #ccc);
      }

      .divider:not(:empty)::before {
        margin-right: 0.75em;
      }

      .divider:not(:empty)::after {
        margin-left: 0.75em;
      }

      .error-banner {
        display: flex;
        align-items: flex-start;
        gap: 10px;
        inline-size: 100%;
        box-sizing: border-box;
        padding-block: 10px;
        padding-inline: 12px;
        border-radius: 12px;
        background: var(--md-sys-color-error-container, #ffdad6);
        color: var(--md-sys-color-on-error-container, #93000a);
        font-size: 0.875rem;
        line-height: 1.45;
        text-align: start;
      }

      .error-banner md-icon {
        font-size: 18px;
        flex-shrink: 0;
        margin-block-start: 1px;
      }

      .status-view {
        display: flex;
        flex-direction: column;
        align-items: center;
        text-align: center;
        gap: 12px;
      }

      @media (prefers-reduced-motion: no-preference) {
        .status-view {
          animation: statusFadeIn 0.24s ease-out;
        }
      }

      @keyframes statusFadeIn {
        from {
          opacity: 0;
          transform: translateY(6px);
        }
        to {
          opacity: 1;
          transform: translateY(0);
        }
      }

      .icon-badge {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        inline-size: 60px;
        block-size: 60px;
        border-radius: 18px;
        background: color-mix(in oklab, var(--md-sys-color-primary, #6200ea) 12%, var(--md-sys-color-surface, #ffffff));
        color: var(--md-sys-color-primary, #6200ea);
        border: 1px solid color-mix(in oklab, var(--md-sys-color-primary, #6200ea) 22%, transparent);
        flex-shrink: 0;
      }

      .icon-badge.tone-success {
        background: color-mix(in oklab, var(--_success-color) 13%, var(--md-sys-color-surface, #ffffff));
        color: var(--_success-color);
        border-color: color-mix(in oklab, var(--_success-color) 26%, transparent);
      }

      .icon-badge md-icon {
        font-size: 30px;
      }

      .status-title {
        margin: 2px 0 0;
        font-size: 1.35rem;
        line-height: 1.3;
        font-weight: 600;
        letter-spacing: -0.015em;
        color: var(--md-sys-color-on-surface, #181c20);
        outline: none;
      }

      .status-title:focus-visible {
        outline: 2px solid var(--md-sys-color-primary, #6200ea);
        outline-offset: 4px;
        border-radius: 6px;
      }

      .status-copy {
        margin: 0;
        font-size: 0.94rem;
        line-height: 1.55;
        color: var(--md-sys-color-on-surface-variant, #42474e);
        max-inline-size: 34ch;
        text-wrap: pretty;
      }

      .email-pill {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        max-inline-size: 100%;
        box-sizing: border-box;
        padding-block: 7px;
        padding-inline: 14px;
        border-radius: 999px;
        background: var(--md-sys-color-surface-container-low, #f1f4f9);
        border: 1px solid var(--md-sys-color-outline-variant, #c2c7ce);
        color: var(--md-sys-color-on-surface, #181c20);
        font-size: 0.9rem;
        font-weight: 500;
        overflow-wrap: anywhere;
      }

      .email-pill md-icon {
        font-size: 17px;
        color: var(--md-sys-color-primary, #6200ea);
        flex-shrink: 0;
      }

      .resent-pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding-block: 5px;
        padding-inline: 12px;
        border-radius: 999px;
        background: color-mix(in oklab, var(--_success-color) 12%, var(--md-sys-color-surface, #ffffff));
        color: var(--_success-color);
        border: 1px solid color-mix(in oklab, var(--_success-color) 24%, transparent);
        font-size: 0.82rem;
        font-weight: 500;
      }

      .resent-pill md-icon {
        font-size: 16px;
      }

      .dev-verify-box {
        display: flex;
        flex-direction: column;
        gap: 12px;
        inline-size: 100%;
        box-sizing: border-box;
        margin-block-start: 4px;
        padding: 14px;
        border-radius: 14px;
        background: color-mix(
          in oklab,
          var(--md-sys-color-primary-container, #cce5ff) 30%,
          var(--md-sys-color-surface, #ffffff)
        );
        border: 1px solid
          color-mix(in oklab, var(--md-sys-color-primary, #6200ea) 24%, var(--md-sys-color-outline-variant, #c2c7ce));
      }

      .dev-verify-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 6px 10px;
      }

      .dev-badge {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding-block: 2px;
        padding-inline: 8px;
        border-radius: 999px;
        background: var(--md-sys-color-secondary-container, #efdbff);
        color: var(--md-sys-color-on-secondary-container, #553b71);
        font-size: 0.72rem;
        font-weight: 600;
        letter-spacing: 0.02em;
        text-transform: uppercase;
      }

      .dev-badge md-icon {
        font-size: 14px;
      }

      .dev-caption {
        font-size: 0.78rem;
        color: var(--md-sys-color-on-surface-variant);
      }

      .status-divider {
        inline-size: 100%;
        margin-block: 4px 0;
      }

      .status-actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: center;
        gap: 8px;
        inline-size: 100%;
      }

      @container (max-width: 320px) {
        .status-actions {
          flex-direction: column;
        }
        .status-actions md-button {
          inline-size: 100%;
        }
      }

      .spam-tip {
        margin: 0;
        font-size: 0.8rem;
        line-height: 1.45;
        color: var(--md-sys-color-on-surface-variant);
      }

      @media (forced-colors: active) {
        .icon-badge,
        .email-pill,
        .resent-pill,
        .dev-verify-box,
        .error-banner {
          border: 1px solid CanvasText;
        }
      }
    `,
  ]

  static properties = {
    baseURL: { type: String },
    afterLoginHref: { type: String },
    user: { type: Object },
    capable: { type: Boolean },
    hasPasskey: { type: Boolean },
    error: { type: Object },
    success: { type: Object },
    submitting: { type: Boolean },
    submittedEmail: { type: String, state: true },
    resending: { type: Boolean, state: true },
    resendCooldown: { type: Number, state: true },
    resentNotice: { type: Boolean, state: true },
  }

  constructor() {
    super()
    this.baseURL = ''
    this.afterLoginHref = '/'
    this.user = null
    this.capable = false
    this.hasPasskey = false
    this.error = null
    this.success = null
    this.submitting = false
    this.submittedEmail = ''
    this.resending = false
    this.resendCooldown = 0
    this.resentNotice = false
    this._cooldownTimer = null
  }

  connectedCallback() {
    super.connectedCallback()
    if (this.user) {
      let u = this.user
      if (typeof u === 'string') {
        try {
          u = JSON.parse(u)
        } catch (e) {
          u = null
        }
      }
      if (u && (u.id || u.email)) {
        state.set('user', u, { skipStorage: true })
      }
    }
    this.checkCapabilities()
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    this.clearResendCooldown()
  }

  clearResendCooldown() {
    if (this._cooldownTimer) {
      clearInterval(this._cooldownTimer)
      this._cooldownTimer = null
    }
    this.resendCooldown = 0
  }

  startResendCooldown(seconds = 15) {
    this.clearResendCooldown()
    this.resendCooldown = seconds
    this._cooldownTimer = setInterval(() => {
      if (this.resendCooldown <= 1) {
        this.clearResendCooldown()
      } else {
        this.resendCooldown -= 1
      }
    }, 1000)
  }

  async checkCapabilities() {
    if (window.PublicKeyCredential) {
      this.capable = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
    }
    if (!this.capable) return

    if (!this.isLoggedIn()) {
      this.signin2(true) // Start conditional UI / autofill
    } else {
      try {
        let r = await api(`${this.baseURL}/passkeys/check`, {
          method: 'POST',
          body: {},
        })
        if (r.numPasskeys > 0) {
          this.hasPasskey = true
        }
      } catch (e) {
        console.error(e)
      }
    }
  }

  renderError() {
    if (!this.error) return ''
    return html`
      <div class="error-banner" role="alert">
        <md-icon aria-hidden="true">error</md-icon>
        <span>${this.error.message}</span>
      </div>
    `
  }

  renderEmailSent() {
    const email = this.submittedEmail
    return html`
      <md-card class="signin-card w100">
        <div class="status-view">
          ${this.renderError()}
          <div class="icon-badge" aria-hidden="true">
            <md-icon>mark_email_unread</md-icon>
          </div>

          <h2 class="status-title" tabindex="-1">Check your email</h2>

          <div role="status" aria-live="polite" aria-atomic="false" class="flex col aic g12 w100">
            <p class="status-copy">
              ${email ? 'We sent a one-time sign-in link to' : this.success.message || 'Check your email to continue.'}
            </p>
            ${
              email
                ? html`
                    <div class="email-pill">
                      <md-icon aria-hidden="true">mail</md-icon>
                      <span>${email}</span>
                    </div>
                  `
                : ''
            }
            <p class="status-copy">Open the link in your email to finish signing in. It expires in 1 hour.</p>
            ${
              this.resentNotice
                ? html`
                    <div class="resent-pill">
                      <md-icon aria-hidden="true">check_circle</md-icon>
                      <span>New sign-in link sent</span>
                    </div>
                  `
                : ''
            }
          </div>
          ${
            this.success.link
              ? html`
                  <div class="dev-verify-box">
                    <div class="dev-verify-header">
                      <span class="dev-badge">
                        <md-icon aria-hidden="true">terminal</md-icon>
                        Local dev
                      </span>
                      <span class="dev-caption">Email delivery is simulated locally</span>
                    </div>
                    <md-button class="w100" color="filled" href="${this.success.link}">
                      <md-icon slot="icon" aria-hidden="true">verified_user</md-icon>
                      Verify &amp; Sign In
                    </md-button>
                  </div>
                `
              : ''
          }

          <md-divider class="status-divider"></md-divider>

          <div class="status-actions">
            ${
              email
                ? html`
                    <md-button
                      type="button"
                      color="tonal"
                      ?disabled=${this.resending || this.resendCooldown > 0}
                      @click=${this.resendEmail}>
                      <md-icon slot="icon" aria-hidden="true">refresh</md-icon>
                      ${
                        this.resending
                          ? 'Sending...'
                          : this.resendCooldown > 0
                            ? `Resend in ${this.resendCooldown}s`
                            : 'Resend link'
                      }
                    </md-button>
                  `
                : ''
            }
            <md-button type="button" color="text" ?disabled=${this.resending} @click=${this.resetEmailForm}>
              <md-icon slot="icon" aria-hidden="true">arrow_back</md-icon>
              Different email
            </md-button>
          </div>

          <p class="spam-tip">Didn't receive it? Check your spam or junk folder.</p>
        </div>
      </md-card>
    `
  }

  renderGenericSuccess() {
    const title = this.success.title || 'Success'
    const icon = this.success.icon || 'check_circle'
    const continueHref = this.success.continueHref
    const continueLabel = this.success.continueLabel || 'Continue to dashboard'
    return html`
      <md-card class="signin-card w100">
        <div class="status-view" role="status" aria-live="polite">
          <div class="icon-badge tone-success" aria-hidden="true">
            <md-icon>${icon}</md-icon>
          </div>
          <h2 class="status-title" tabindex="-1">${title}</h2>
          <p class="status-copy">${this.success.message}</p>
          ${
            this.success.link
              ? html`
                  <md-button class="w100 mt8" color="filled" href="${this.success.link}">Click to verify</md-button>
                `
              : ''
          }
          ${
            continueHref
              ? html`
                  <md-button class="w100 mt8" color="filled" href="${continueHref}">
                    <md-icon slot="icon" aria-hidden="true">arrow_forward</md-icon>
                    ${continueLabel}
                  </md-button>
                `
              : ''
          }
        </div>
      </md-card>
    `
  }

  render() {
    const err = this.renderError()

    if (this.success) {
      if (this.success.kind === 'email' || (!this.success.kind && this.submittedEmail)) {
        return this.renderEmailSent()
      }
      return this.renderGenericSuccess()
    }

    if (this.isLoggedIn()) {
      if (!this.capable) {
        return html`
          <md-card class="signin-card w100">
            <div class="status-view">
              ${err}
              <div class="icon-badge tone-success" aria-hidden="true">
                <md-icon>check_circle</md-icon>
              </div>
              <h2 class="status-title">You're signed in</h2>
              <p class="status-copy">Your session is active and ready to go.</p>
              <md-button class="w100 mt8" color="filled" href="${this.afterLoginHref}">
                <md-icon slot="icon" aria-hidden="true">arrow_forward</md-icon>
                Continue to dashboard
              </md-button>
            </div>
          </md-card>
        `
      }

      return html`
        <md-card class="signin-card w100">
          <div class="status-view">
            ${err}
            <div class="icon-badge" aria-hidden="true">
              <md-icon>passkey</md-icon>
            </div>
            <h2 class="status-title">${this.hasPasskey ? 'Passkey ready' : 'Add a passkey'}</h2>
            <p class="status-copy">
              ${
                this.hasPasskey
                  ? 'You already have a passkey set up. You can add another device or continue to your dashboard.'
                  : 'Sign in faster and more securely next time using Touch ID, Face ID, or your device PIN.'
              }
            </p>
            <div class="flex col g8 w100 mt8">
              <md-button type="button" color="filled" class="w100" @click=${this.createPasskey}>
                <md-icon slot="icon" aria-hidden="true">passkey</md-icon>
                ${this.hasPasskey ? 'Add another passkey' : 'Create Passkey'}
              </md-button>
              <md-button color="text" class="w100" href="${this.afterLoginHref}">
                ${this.hasPasskey ? 'Continue to dashboard' : 'Skip for now'}
              </md-button>
            </div>
          </div>
        </md-card>
      `
    }

    return html`
      <md-card class="signin-card w100">
        <form id="signin-form" class="w100" @submit=${this.emailStart}>
          <div class="flex col g16">
            ${err}
            <md-text-field
              label="Email"
              name="email"
              type="email"
              id="email"
              required
              autocapitalize="none"
              autocorrect="off"
              spellcheck="false"
              enterkeyhint="go"
              ?disabled=${this.submitting}
              autocomplete="${this.capable ? 'webauthn' : 'email'}"></md-text-field>
            <md-button type="submit" ?disabled=${this.submitting} class="mt8">
              ${this.submitting ? 'Sending link...' : 'Continue'}
            </md-button>
            ${
              this.capable
                ? html`
                    <div class="divider text-muted small">OR</div>
                    <md-button type="button" color="outlined" @click=${this.signin}>Sign in with Passkey</md-button>
                  `
                : ''
            }
          </div>
        </form>
      </md-card>
    `
  }

  isLoggedIn() {
    let u = this.user
    if (typeof u === 'string') {
      try {
        u = JSON.parse(u)
      } catch (e) {
        u = null
      }
    }
    let user = u && (u.id || u.email) ? u : state.get('user')
    if (typeof user === 'string') {
      try {
        user = JSON.parse(user)
      } catch (e) {
        user = null
      }
    }
    return !!(user && (user.id || user.email))
  }

  signOut() {
    state.delete('user')
    signOut()
  }

  async emailStart(e) {
    e?.preventDefault?.()
    if (this.submitting || this.success) return
    this.error = null
    let emailF = this.renderRoot.getElementById('email')
    if (!emailF || !emailF.reportValidity()) {
      return
    }
    this.submitting = true
    try {
      let email = emailF.value.trim().toLowerCase()
      let r = await api(`${this.baseURL}/email/start`, {
        method: 'POST',
        body: { email: email, afterLoginHref: this.afterLoginHref },
      })
      this.submittedEmail = email
      this.resentNotice = false
      this.success = { ...r, kind: 'email' }
      await this.updateComplete
      this.renderRoot.querySelector('.status-title')?.focus()
    } catch (e) {
      console.error(e)
      this.error = e
    } finally {
      this.submitting = false
    }
  }

  async resendEmail() {
    if (this.resending || this.resendCooldown > 0 || !this.submittedEmail) return
    this.error = null
    this.resending = true
    this.resentNotice = false
    try {
      let r = await api(`${this.baseURL}/email/start`, {
        method: 'POST',
        body: { email: this.submittedEmail, afterLoginHref: this.afterLoginHref },
      })
      if (!this.isConnected) return
      this.success = { ...r, kind: 'email' }
      this.resentNotice = true
      this.startResendCooldown(15)
    } catch (e) {
      console.error(e)
      this.error = e
    } finally {
      this.resending = false
    }
  }

  async resetEmailForm() {
    this.clearResendCooldown()
    this.success = null
    this.error = null
    this.resentNotice = false
    await this.updateComplete
    let emailF = this.renderRoot.getElementById('email')
    if (emailF) {
      if (this.submittedEmail) {
        emailF.value = this.submittedEmail
      }
      await emailF.updateComplete
      emailF.focus()
    }
  }

  async signin() {
    this.signin2(false)
  }

  async signin2(conditionalUI = false) {
    this.error = null
    let challenge
    try {
      challenge = await api(`${this.baseURL}/passkeys/start`, {
        method: 'POST',
        body: {},
      })

      let cred
      try {
        cred = await startAuthentication({
          optionsJSON: challenge,
          useBrowserAutofill: conditionalUI,
          verifyBrowserAutofillInput: false,
        })
      } catch (e) {
        if (conditionalUI && e.name === 'AbortError') {
          return
        }
        throw e
      }

      let r = await api(`${this.baseURL}/passkeys/verify`, {
        method: 'POST',
        body: {
          credential: cred,
        },
      })
      if (!r.verified) {
        this.error = { message: 'Not verified' }
      } else {
        this.success = {
          kind: 'passkey-signin',
          icon: 'check_circle',
          title: 'Signed in',
          message: 'You signed in with a passkey. Redirecting you now...',
        }
        window.location.href = this.afterLoginHref || '/'
      }
    } catch (e) {
      console.error(e)
      if (!(e.message?.includes('autofill') || e.message?.includes('autocomplete'))) {
        this.error = e
      }
    }
  }

  async createPasskey() {
    this.error = null
    let regOptions
    try {
      regOptions = await api(`${this.baseURL}/passkeys/new`, {
        method: 'POST',
        body: {},
      })
    } catch (e) {
      console.error(e)
      this.error = e
      return
    }
    let userId = regOptions.user.id

    let attResp = null
    try {
      attResp = await startRegistration({
        optionsJSON: regOptions,
      })
    } catch (error) {
      console.error(error)
      this.error = error
      throw error
    }

    try {
      let r = await api(`${this.baseURL}/passkeys/create`, {
        method: 'POST',
        body: {
          credential: attResp,
          userId: userId,
        },
      })
      if (!r.verified) {
        this.error = { message: 'Not verified' }
      } else {
        this.success = {
          kind: 'passkey-created',
          icon: 'passkey',
          title: 'Passkey created',
          message: 'Next time you can sign in instantly with your passkey.',
          continueHref: this.afterLoginHref || '/',
          continueLabel: 'Continue to dashboard',
        }
        await this.updateComplete
        this.renderRoot.querySelector('.status-title')?.focus()
      }
    } catch (e) {
      console.error(e)
      this.error = e
    }
  }
}

customElements.define('sign-in', SignIn)
