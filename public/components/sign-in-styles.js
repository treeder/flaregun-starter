import { css } from 'lit'

export const signInStyles = css`
  :host {
    display: block;
    inline-size: 100%;
    max-inline-size: 420px;
    container-type: inline-size;
    --_success-color: var(--md-sys-color-success, var(--success-color, #156f36));
  }

  @media (prefers-color-scheme: dark) {
    :host {
      --_success-color: var(--md-sys-color-success, var(--success-color, #6ee799));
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
    font-size: 1.125rem;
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
    font-size: 1.875rem;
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
    font-size: 1.0625rem;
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
    font-size: 1rem;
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
    font-size: 0.875rem;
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
`
