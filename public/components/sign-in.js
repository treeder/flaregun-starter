import { html, LitElement } from 'lit'
import 'material/buttons/button.js'
import 'material/text/text-field.js'
import 'material/card/card.js'
import 'material/icon/icon.js'
import 'material/divider/divider.js'
import { api } from 'api'
import state from 'state'
import * as passkeysAuth from 'passkeys/public/js/auth.js'
import {
  extractErrorMessage,
  formatPasskeyError,
  shouldIgnoreConditionalError,
  runConditionalPasskeyProbe,
  detectPasskeyCapabilities,
} from 'passkeys/public/components/sign-in-helpers.js'
import { styles } from '/css/styles.js'
import { signInStyles } from './sign-in-styles.js'
import { signOut } from './auth-utils.js'

const { startRegistration, startAuthentication } = passkeysAuth

export class SignIn extends LitElement {
  static styles = [styles, signInStyles]

  static properties = {
    baseURL: { type: String },
    afterLoginHref: { type: String },
    user: { type: Object },
    capable: { type: Boolean },
    conditionalMediationAvailable: { type: Boolean },
    hasPasskey: { type: Boolean },
    error: { type: Object },
    success: { type: Object },
    submitting: { type: Boolean },
    passkeyBusy: { type: Boolean, state: true },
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
    this.conditionalMediationAvailable = false
    this.hasPasskey = false
    this.error = null
    this.success = null
    this.submitting = false
    this.passkeyBusy = false
    this.submittedEmail = ''
    this.resending = false
    this.resendCooldown = 0
    this.resentNotice = false
    this._cooldownTimer = null
    this._conditionalProbeStarted = false
    this._conditionalProbeActive = false
    this._conditionalProbeId = 0
    this._connected = false
  }

  connectedCallback() {
    super.connectedCallback()
    this._connected = true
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
    this._connected = false
    this.clearResendCooldown()
    const hasBusyCeremony = this.passkeyBusy && !this._conditionalProbeActive
    this._cancelConditionalProbe()
    if (hasBusyCeremony && typeof passkeysAuth.WebAuthnAbortService?.cancelCeremony === 'function') {
      passkeysAuth.WebAuthnAbortService.cancelCeremony()
    }
  }

  _emit(name, detail = {}, { cancelable = false } = {}) {
    const event = new CustomEvent(name, {
      detail,
      bubbles: true,
      composed: true,
      cancelable,
    })
    this.dispatchEvent(event)
    return event
  }

  _cancelConditionalProbe() {
    this._conditionalProbeId += 1
    this._conditionalProbeStarted = false
    if (this._conditionalProbeActive) {
      this._conditionalProbeActive = false
      if (typeof passkeysAuth.WebAuthnAbortService?.cancelCeremony === 'function') {
        passkeysAuth.WebAuthnAbortService.cancelCeremony()
      }
    }
  }

  _rearmConditionalIfEligible() {
    this._signinConditional()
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
    if (typeof window !== 'undefined' && window.PublicKeyCredential) {
      const capabilities = await detectPasskeyCapabilities(window.PublicKeyCredential)
      if (!this._connected) return
      this.capable = capabilities.capable
      this.conditionalMediationAvailable = capabilities.conditionalMediationAvailable
    } else {
      this.capable = false
      this.conditionalMediationAvailable = false
    }

    if (!this.isLoggedIn()) {
      if (this.conditionalMediationAvailable && !this._conditionalProbeStarted) {
        this.signin2(true) // Start conditional UI / autofill
      }
      return
    }

    if (!this.capable) return

    try {
      let r = await api(`${this.baseURL}/passkeys/check`, {
        method: 'POST',
        body: {},
      })
      if (this._connected && r.numPasskeys > 0) {
        this.hasPasskey = true
      }
    } catch (e) {
      console.error(e)
    }
  }

  renderError() {
    if (!this.error) return ''
    return html`
      <div class="error-banner" role="alert">
        <md-icon aria-hidden="true">error</md-icon>
        <span>${extractErrorMessage(this.error)}</span>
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
                      aria-busy="${this.resending ? 'true' : 'false'}"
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
              <md-button
                type="button"
                color="filled"
                class="w100"
                ?disabled=${this.passkeyBusy}
                aria-busy="${this.passkeyBusy ? 'true' : 'false'}"
                @click=${this.createPasskey}>
                <md-icon slot="icon" aria-hidden="true">passkey</md-icon>
                ${this.passkeyBusy ? 'Creating Passkey...' : this.hasPasskey ? 'Add another passkey' : 'Create Passkey'}
              </md-button>
              <md-button color="text" class="w100" href="${this.afterLoginHref}">
                ${this.hasPasskey ? 'Continue to dashboard' : 'Skip for now'}
              </md-button>
            </div>
          </div>
        </md-card>
      `
    }

    const busy = this.submitting || this.passkeyBusy

    return html`
      <md-card class="signin-card w100">
        <form id="signin-form" class="w100" @submit=${this.emailStart}>
          <div class="flex col g16">
            ${err}
            <md-text-field
              label="Email"
              name="email"
              type="email"
              inputmode="email"
              id="email"
              required
              autocapitalize="none"
              autocorrect="off"
              spellcheck="false"
              enterkeyhint="go"
              ?disabled=${busy}
              autocomplete="${this.conditionalMediationAvailable ? 'email webauthn' : 'email'}"></md-text-field>
            <md-button type="submit" ?disabled=${busy} aria-busy="${this.submitting ? 'true' : 'false'}" class="mt8">
              ${this.submitting ? 'Sending link...' : 'Continue'}
            </md-button>
            ${
              this.capable
                ? html`
                    <div class="divider text-muted small">OR</div>
                    <md-button
                      type="button"
                      color="outlined"
                      ?disabled=${busy}
                      aria-busy="${this.passkeyBusy ? 'true' : 'false'}"
                      @click=${this.signin}>
                      ${this.passkeyBusy ? 'Signing in...' : 'Sign in with Passkey'}
                    </md-button>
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
    if (this.passkeyBusy) return
    this.error = null
    let emailF = this.renderRoot.getElementById('email')
    if (!emailF || !emailF.reportValidity()) {
      return
    }
    let email = String(emailF.value ?? '')
      .trim()
      .toLowerCase()
    if (!email) {
      return
    }
    this.submitting = true
    try {
      this._emit('email-start', { email, isResend: false })
      let r = await api(`${this.baseURL}/email/start`, {
        method: 'POST',
        body: { email: email, afterLoginHref: this.afterLoginHref },
      })
      if (!this._connected) return
      this._cancelConditionalProbe()
      this.submittedEmail = email
      this.resentNotice = false
      this.success = { ...r, kind: 'email' }
      this._emit('email-sent', { email, isResend: false, response: r })
      await this.updateComplete
      this.renderRoot.querySelector('.status-title')?.focus()
    } catch (err) {
      if (!this._connected) return
      const message = extractErrorMessage(err, 'Failed to send sign-in link. Please try again.')
      console.error(err)
      this.error = { message, cause: err }
      this._emit('auth-error', { action: 'email', error: err, message })
    } finally {
      this.submitting = false
    }
    if (!this.success) {
      this._rearmConditionalIfEligible()
    }
  }

  async resendEmail() {
    if (this.resending || this.resendCooldown > 0 || !this.submittedEmail) return
    const email = this.submittedEmail
    this.error = null
    this.resending = true
    this.resentNotice = false
    try {
      this._emit('email-start', { email, isResend: true })
      let r = await api(`${this.baseURL}/email/start`, {
        method: 'POST',
        body: { email, afterLoginHref: this.afterLoginHref },
      })
      if (!this._connected || this.submittedEmail !== email) return
      this.success = { ...r, kind: 'email' }
      this.resentNotice = true
      this.startResendCooldown(15)
      this._emit('email-sent', { email, isResend: true, response: r })
    } catch (err) {
      if (!this._connected || this.submittedEmail !== email) return
      const message = extractErrorMessage(err, 'Unable to resend the sign-in link. Please try again.')
      console.error(err)
      this.error = { message, cause: err }
      this._emit('auth-error', { action: 'email', error: err, message })
    } finally {
      this.resending = false
    }
  }

  async resetEmailForm() {
    if (this.resending) return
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
    this._rearmConditionalIfEligible()
  }

  async signin() {
    return this.signin2(false)
  }

  async _verifyPasskeyCredential(cred, { conditionalUI = false } = {}) {
    const r = await api(`${this.baseURL}/passkeys/verify`, {
      method: 'POST',
      body: {
        credential: cred,
      },
    })
    if (!this._connected) return false
    if (!r?.verified) {
      const message = 'Passkey verification failed. Please try again or sign in with email instead.'
      this.error = { message }
      this._emit('auth-error', { action: 'passkey', error: r, message, conditionalUI })
      return false
    }
    this.success = {
      kind: 'passkey-signin',
      icon: 'check_circle',
      title: 'Signed in',
      message: 'You signed in with a passkey. Redirecting you now...',
    }
    const ev = this._emit('passkey-verified', { response: r, conditionalUI }, { cancelable: true })
    if (!ev.defaultPrevented) {
      window.location.href = this.afterLoginHref || '/'
    }
    return true
  }

  async signin2(conditionalUI = false) {
    if (conditionalUI) {
      return this._signinConditional()
    }
    if (this.passkeyBusy || this.submitting) {
      return
    }
    this._cancelConditionalProbe()
    this.error = null
    this.passkeyBusy = true
    let verified = false
    try {
      const challenge = await api(`${this.baseURL}/passkeys/start`, {
        method: 'POST',
        body: {},
      })
      if (!this._connected) return

      const cred = await startAuthentication({
        optionsJSON: challenge,
        useBrowserAutofill: false,
        verifyBrowserAutofillInput: false,
      })
      if (!this._connected) return

      verified = await this._verifyPasskeyCredential(cred, { conditionalUI: false })
    } catch (e) {
      if (!this._connected) return
      const message = formatPasskeyError(e)
      this.error = { message, cause: e }
      this._emit('auth-error', { action: 'passkey', error: e, message, conditionalUI: false })
    } finally {
      this.passkeyBusy = false
    }
    if (!verified) {
      this._rearmConditionalIfEligible()
    }
  }

  async _signinConditional() {
    if (
      !this._connected ||
      !this.conditionalMediationAvailable ||
      this.success ||
      this.isLoggedIn() ||
      this.passkeyBusy ||
      this.submitting ||
      this._conditionalProbeActive
    ) {
      return
    }
    this._conditionalProbeStarted = true
    const probeId = ++this._conditionalProbeId
    const isStale = () => !this._connected || this.success || this.isLoggedIn() || probeId !== this._conditionalProbeId

    this._conditionalProbeActive = true
    let probeResult
    try {
      probeResult = await runConditionalPasskeyProbe({
        getChallenge: () =>
          api(`${this.baseURL}/passkeys/start`, {
            method: 'POST',
            body: {},
          }),
        authenticate: (challenge) =>
          startAuthentication({
            optionsJSON: challenge,
            useBrowserAutofill: true,
            verifyBrowserAutofillInput: false,
          }),
        shouldAbort: isStale,
      })
    } finally {
      if (probeId === this._conditionalProbeId) {
        this._conditionalProbeActive = false
      }
    }

    if (probeResult.status !== 'credential' || !probeResult.credential || isStale()) {
      if (probeResult.status === 'error' && !shouldIgnoreConditionalError(probeResult.error)) {
        console.error(probeResult.error)
      }
      return
    }
    if (this.passkeyBusy || this.submitting) {
      return
    }

    this.error = null
    this.passkeyBusy = true
    let verified = false
    try {
      verified = await this._verifyPasskeyCredential(probeResult.credential, { conditionalUI: true })
    } catch (e) {
      if (!this._connected) return
      const message = formatPasskeyError(e)
      console.error(e)
      this.error = { message, cause: e }
      this._emit('auth-error', { action: 'passkey', error: e, message, conditionalUI: true })
    } finally {
      this.passkeyBusy = false
    }
    if (!verified) {
      this._rearmConditionalIfEligible()
    }
  }

  async createPasskey() {
    if (this.passkeyBusy) {
      return
    }
    this.error = null
    this.passkeyBusy = true
    try {
      const regOptions = await api(`${this.baseURL}/passkeys/new`, {
        method: 'POST',
        body: {},
      })
      if (!this._connected) return
      const userId = regOptions.user.id

      const attResp = await startRegistration({
        optionsJSON: regOptions,
      })
      if (!this._connected) return

      const r = await api(`${this.baseURL}/passkeys/create`, {
        method: 'POST',
        body: {
          credential: attResp,
          userId: userId,
        },
      })
      if (!this._connected) return
      if (!r?.verified) {
        const message = 'Passkey verification failed. Please try again.'
        this.error = { message }
        this._emit('auth-error', { action: 'create-passkey', error: r, message })
      } else {
        this.success = {
          kind: 'passkey-created',
          icon: 'passkey',
          title: 'Passkey created',
          message: 'Next time you can sign in instantly with your passkey.',
          continueHref: this.afterLoginHref || '/',
          continueLabel: 'Continue to dashboard',
        }
        this._emit('passkey-created', { response: r, userId })
        await this.updateComplete
        this.renderRoot.querySelector('.status-title')?.focus()
      }
    } catch (err) {
      if (!this._connected) return
      const message =
        err?.name === 'AbortError' || err?.name === 'NotAllowedError'
          ? 'Passkey creation was canceled or timed out. Please try again.'
          : extractErrorMessage(err, 'Failed to create passkey. Please try again.')
      console.error(err)
      this.error = { message, cause: err }
      this._emit('auth-error', { action: 'create-passkey', error: err, message })
    } finally {
      this.passkeyBusy = false
    }
  }
}

if (!customElements.get('sign-in')) {
  customElements.define('sign-in', SignIn)
}
