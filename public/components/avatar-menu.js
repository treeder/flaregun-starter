import { LitElement, html, css } from 'lit'
import 'material/menu/menu.js'
import 'material/menu/menu-item.js'
import 'material/divider/divider.js'
import 'material/icon/icon.js'
import 'material/buttons/button.js'
import { api } from 'api'
import state from 'state'
import { signOut } from './auth-utils.js'
import { styles } from '/css/styles.js'

export class AvatarMenu extends LitElement {
  static styles = [
    styles,
    css`
      :host {
        display: inline-block;
        position: relative;
      }
      .avatar-btn {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 38px;
        height: 38px;
        border-radius: 50%;
        border: 2px solid var(--md-sys-color-outline-variant, #ccc);
        background: var(--md-sys-color-primary-container, #eaddff);
        color: var(--md-sys-color-on-primary-container, #21005d);
        cursor: pointer;
        padding: 0;
        overflow: hidden;
        font-weight: 600;
        font-size: 0.9375rem;
        transition:
          box-shadow 0.2s,
          border-color 0.2s,
          transform 0.1s;
      }
      .avatar-btn:hover {
        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.15);
        border-color: var(--md-sys-color-primary, #6750a4);
      }
      .avatar-btn:active {
        transform: scale(0.96);
      }
      .avatar-img {
        width: 100%;
        height: 100%;
        object-fit: cover;
      }
      .menu-header {
        padding: 12px 16px;
        min-width: 200px;
        box-sizing: border-box;
      }
      .menu-name {
        font-weight: 600;
        font-size: 0.875rem;
        color: var(--md-sys-color-on-surface, #1c1b1f);
      }
      .menu-email {
        font-size: 0.75rem;
        color: var(--md-sys-color-on-surface-variant, #49454f);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        margin-top: 2px;
      }
      a.menu-link {
        text-decoration: none;
        color: inherit;
        display: block;
      }
      md-menu-item {
        cursor: pointer;
      }
    `,
  ]

  static properties = {
    user: { type: Object },
  }

  constructor() {
    super()
    this.user = {}
    this.onUserChange = (e) => {
      this.user = e.detail.value || {}
      this.requestUpdate()
    }
  }

  async connectedCallback() {
    super.connectedCallback()
    state.addEventListener('user', this.onUserChange)
    const initialUser = this.parseUser(this.user)
    if (initialUser && (initialUser.id || initialUser.email)) {
      state.set('user', initialUser, { skipStorage: true })
    } else if (!this.isLoggedIn() && /(?:^|;\s*)session=/.test(document.cookie)) {
      try {
        const res = await api('/v1/users/me')
        if (res?.user) {
          this.user = res.user
          state.set('user', res.user, { skipStorage: true })
          this.requestUpdate()
        }
      } catch (e) {}
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    state.removeEventListener('user', this.onUserChange)
  }

  isLoggedIn() {
    const user = this.getUser()
    return !!(user.id || user.email)
  }

  parseUser(u) {
    if (typeof u === 'string') {
      try {
        return JSON.parse(u)
      } catch (e) {
        return {}
      }
    }
    return u || {}
  }

  getUser() {
    const u = this.parseUser(this.user)
    if (u && (u.id || u.email)) {
      return u
    }
    return state.get('user') || {}
  }

  toggleMenu(e) {
    e?.stopPropagation()
    const menu = this.renderRoot.querySelector('#avatar-menu')
    if (menu) {
      menu.open = !menu.open
    }
  }

  async handleSignOut(e) {
    e?.preventDefault()
    state.delete('user')
    signOut()
  }

  render() {
    if (!this.isLoggedIn()) {
      return html`
        <a href="/signin" class="menu-link">
          <md-button color="outlined">Sign In</md-button>
        </a>
      `
    }

    const user = this.getUser()
    const imageUrl = user.image || user.avatarUrl || user.data?.image || user.data?.avatarUrl
    const initial = (user.name || user.email || 'U').charAt(0).toUpperCase()

    return html`
      <div style="position: relative; display: inline-block;">
        <button
          id="avatar-anchor"
          class="avatar-btn"
          @click=${this.toggleMenu}
          aria-label="User account menu"
          aria-haspopup="true">
          ${
            imageUrl
              ? html`<img src="${imageUrl}" class="avatar-img" alt="${user.name || 'User Avatar'}" />`
              : html`<span>${initial}</span>`
          }
        </button>

        <md-menu id="avatar-menu" anchor="avatar-anchor" anchor-corner="end-end" menu-corner="start-end">
          <div class="menu-header">
            <div class="menu-name">${user.name || 'Account'}</div>
            <div class="menu-email">${user.email || ''}</div>
          </div>
          <md-divider></md-divider>
          <a href="/orders" class="menu-link">
            <md-menu-item>
              <md-icon slot="start">receipt_long</md-icon>
              <div slot="headline">My Orders</div>
            </md-menu-item>
          </a>
          <a href="/settings" class="menu-link">
            <md-menu-item>
              <md-icon slot="start">settings</md-icon>
              <div slot="headline">Settings</div>
            </md-menu-item>
          </a>
          <md-divider></md-divider>
          <a href="/signout" class="menu-link" @click=${this.handleSignOut}>
            <md-menu-item>
              <md-icon slot="start">logout</md-icon>
              <div slot="headline">Sign out</div>
            </md-menu-item>
          </a>
        </md-menu>
      </div>
    `
  }
}

customElements.define('avatar-menu', AvatarMenu)
