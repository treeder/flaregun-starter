/**
 * We have CSS in JS files so that they can be used in web components.
 */

import { css } from 'rend'
import { landingStyles } from './landing.css.js'
import { typescaleTokens, typography } from './typography.css.js'

export async function onRequestGet(c) {
  return new Response(root({}), {
    headers: {
      'content-type': 'text/css;charset=UTF-8',
    },
  })
}

export function root(d) {
  return css`
    @import url(light.css);
    @import url(dark.css) (prefers-color-scheme: dark);

    :root {
      color-scheme: light dark;
      --md-ref-typeface-brand: 'Google Sans Flex', sans-serif;
      --md-ref-typeface-plain: 'Google Sans Flex', sans-serif;

      font-family: var(--md-ref-typeface-plain);
      line-height: 1.5;

      background: var(--md-sys-color-background);
      color: var(--md-sys-color-on-background);

      --md-card-container-color: var(--md-sys-color-surface, #ffffff);

      --page-max-width: 1200px;
      --page-gutter: clamp(16px, 3vw, 24px);

      ${typescaleTokens()}
    }

    body {
      background: var(--md-sys-color-background, #f8f9fa);
      margin: 0;
      min-height: 100vh;
      min-block-size: 100dvh;
      display: flex;
      flex-direction: column;
      font-size: var(--md-sys-typescale-body-large-font-size, 1rem);
      line-height: 1.5;
    }

    .page-main {
      flex: 1 0 auto;
      inline-size: 100%;
      padding-block-end: 48px;
    }

    .page-container {
      inline-size: 100%;
      max-inline-size: var(--page-max-width);
      margin-inline: auto;
      padding-block: 16px;
      padding-inline: var(--page-gutter);
      box-sizing: border-box;
    }

    .topnav {
      padding-block: 16px;
      padding-inline: 0;
    }

    .topnav a {
      color: var(--md-sys-color-on-background);
    }

    .nav-item {
      font-weight: 500;
      font-size: 0.875rem;
      color: var(--md-sys-color-on-surface-variant);
      padding: 6px 12px;
      border-radius: 8px;
      text-decoration: none;
      transition:
        background-color 0.15s ease,
        color 0.15s ease;
    }

    .nav-item:hover {
      background: var(--md-sys-color-surface-container-high, rgba(0, 0, 0, 0.05));
      color: var(--md-sys-color-on-surface);
    }

    .nav-item.active {
      background: var(--md-sys-color-secondary-container, #e8def8);
      color: var(--md-sys-color-on-secondary-container, #1d192b);
    }

    .site-footer {
      margin-block-start: auto;
      background: var(--md-sys-color-surface-container-low, #f1f4f9);
      color: var(--md-sys-color-on-surface);
      border-block-start: 1px solid var(--md-sys-color-outline-variant, #c2c7ce);
    }

    .site-footer-inner {
      inline-size: 100%;
      max-inline-size: var(--page-max-width);
      margin-inline: auto;
      padding-block: 48px 28px;
      padding-inline: var(--page-gutter);
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
      gap: 28px;
    }

    .site-footer-grid {
      display: grid;
      grid-template-columns: minmax(240px, 1.7fr) repeat(3, minmax(140px, 1fr));
      gap: 32px;
    }

    @media (width < 840px) {
      .site-footer-grid {
        grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
        gap: 24px;
      }

      .site-footer-brand-col {
        grid-column: 1 / -1;
      }
    }

    .site-footer-brand-col {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 12px;
      min-inline-size: 0;
    }

    .footer-brand {
      display: inline-flex;
      align-items: safe center;
      gap: 10px;
      color: var(--md-sys-color-on-surface);
      text-decoration: none;
    }

    .footer-logo {
      display: block;
      inline-size: 30px;
      block-size: 32px;
      aspect-ratio: 269 / 285;
    }

    .footer-brand-title {
      font-weight: 600;
    }

    .footer-tagline {
      margin: 0;
      max-inline-size: 38ch;
      color: var(--md-sys-color-on-surface-variant);
      line-height: 1.6;
    }

    .footer-badge {
      display: inline-flex;
      align-items: safe center;
      gap: 6px;
      margin-block-start: 4px;
      padding-block: 5px;
      padding-inline: 12px;
      border-radius: 999px;
      background: var(--md-sys-color-secondary-container, #e8def8);
      color: var(--md-sys-color-on-secondary-container, #1d192b);
      font-size: 0.75rem;
      font-weight: 500;
    }

    .footer-badge md-icon {
      font-size: 1rem;
    }

    .footer-nav {
      display: flex;
      flex-direction: column;
      gap: 12px;
      min-inline-size: 0;
    }

    .footer-heading {
      font-size: 0.75rem;
      font-weight: 600;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      color: var(--md-sys-color-on-surface);
    }

    .footer-links {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .footer-links a {
      display: inline-flex;
      align-items: safe center;
      gap: 6px;
      padding-block: 2px;
      color: var(--md-sys-color-on-surface-variant);
      text-decoration: none;
      transition: color 0.15s ease;
    }

    .footer-links a:hover,
    .footer-links a:focus-visible,
    .footer-links a[aria-current='page'] {
      color: var(--md-sys-color-primary);
    }

    .footer-links a[aria-current='page'] {
      font-weight: 500;
    }

    .footer-links code {
      font-size: 0.75rem;
      padding-block: 1px;
      padding-inline: 5px;
      border-radius: 4px;
      background: var(--md-sys-color-surface-container-high, rgba(0, 0, 0, 0.06));
      color: var(--md-sys-color-on-surface);
    }

    .site-footer-bottom {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: safe center;
      gap: 12px 24px;
      color: var(--md-sys-color-on-surface-variant);
      font-size: 0.8125rem;
    }

    .footer-copyright {
      margin: 0;
    }

    .footer-bottom-links {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-wrap: wrap;
      flex-wrap: balance;
      align-items: safe center;
      gap: 8px 16px;
    }

    .footer-bottom-links a {
      display: inline-flex;
      align-items: safe center;
      gap: 6px;
      color: var(--md-sys-color-on-surface-variant);
      text-decoration: none;
      font-weight: 500;
      transition: color 0.15s ease;
    }

    .footer-bottom-links a:hover,
    .footer-bottom-links a:focus-visible {
      color: var(--md-sys-color-primary);
    }

    .footer-bottom-links md-icon {
      font-size: 1rem;
    }

    ${landingStyles()}
    ${all(d)}
  `
}

export function all(d) {
  return css`
    a {
      color: var(--md-sys-color-secondary);
      text-decoration: none;
    }

    .slightly-opaque {
      background-color: rgb(0 0 0 / 0.3);
    }

    .green,
    .success {
      color: var(--md-sys-color-success, var(--success-color, #156f36));
    }

    .red,
    .error {
      color: var(--error-color, var(--md-sys-color-error, #ba1a1a));
    }

    .flex {
      display: flex;
    }

    .flexr {
      display: flex;
    }

    .flexw {
      display: flex;
      flex-wrap: wrap;
    }

    .grid {
      display: grid;
    }

    /* https://m3.material.io/foundations/layout/applying-layout/window-size-classes */
    @media (width < 840px) {
      .flexr {
        flex-direction: column;
      }

      .mobOrder1 {
        order: -100;
      }

      .mobOrder2 {
        order: -50;
      }

      .mobOrder3 {
        order: -20;
      }

      .lteMedium {
        display: block;
      }

      .gtMedium {
        /* aka expanded */
        display: none;
      }
    }

    @media (width >=840px) {
      .gtMedium {
        display: block;
      }

      .lteMedium {
        display: none;
      }
    }

    .row {
      flex-direction: row;
    }

    .col {
      flex-direction: column;
    }

    .jcc {
      justify-content: center;
    }

    .jcsb {
      justify-content: space-between;
    }

    .jcse {
      justify-content: space-evenly;
    }

    .jce {
      justify-content: end;
    }

    .aic {
      align-items: center;
    }

    .rc4 {
      border-radius: 4px;
    }

    .a2 {
      text-decoration: none;
      color: white;
    }

    /* .a2:hover {
    text-decoration: underline;
  } */

    .g8 {
      gap: 8px;
    }

    .g12 {
      gap: 12px;
    }

    .g16 {
      gap: 16px;
    }

    .g20 {
      gap: 20px;
    }

    .g24 {
      gap: 24px;
    }
    .g32 {
      gap: 32px;
    }

    .p4 {
      padding: 4px;
    }
    .p8 {
      padding: 8px;
    }
    .p12 {
      padding: 12px;
    }
    .p16 {
      padding: 16px;
    }
    .p20 {
      padding: 20px;
    }
    .p24 {
      padding: 24px;
    }

    .pt12 {
      padding-top: 12px;
    }
    .pt40 {
      padding-top: 40px;
    }

    .pb40 {
      padding-bottom: 40px;
    }

    .mt8 {
      margin-top: 8px;
    }

    .mt12 {
      margin-top: 12px;
    }

    .mt16 {
      margin-top: 16px;
    }

    .mt20 {
      margin-top: 20px;
    }

    .mt24 {
      margin-top: 24px;
    }
    .mt32 {
      margin-top: 32px;
    }
    .mt48 {
      margin-top: 48px;
    }

    .mb8 {
      margin-bottom: 8px;
    }

    .mb12 {
      margin-bottom: 12px;
    }

    .mb16 {
      margin-bottom: 16px;
    }

    .mb20 {
      margin-bottom: 20px;
    }

    .mb24 {
      margin-bottom: 24px;
    }

    .tac {
      text-align: center;
    }

    .w100 {
      width: 100%;
    }

    .shadow {
      box-shadow: 0 0 3px rgba(255, 255, 255, 0.15) !important;
    }

    .bg-light {
      background-color: #151c2b !important;
    }

    .br4 {
      border-radius: 4px;
    }

    .br8 {
      border-radius: 8px;
    }
    .br50 {
      border-radius: 50%;
    }
    .wh36 {
      height: 36px;
      width: 36px;
    }

    .text-muted {
      color: var(--md-sys-color-on-surface-variant, #49454f);
    }
    .text-center {
      text-align: center;
    }
    .text-end {
      text-align: end;
    }
    .small {
      font-size: smaller;
    }

    .card {
      background-color: var(--md-card-container-color, var(--md-sys-color-surface, #ffffff));
      color: var(--md-sys-color-on-surface);
      border-radius: var(--md-card-container-shape, 12px);
      border: var(--md-card-outline-width, 1px) solid
        var(--md-card-outline-color, var(--md-sys-color-outline-variant, #cac4d0));
    }

    md-card {
      --md-card-container-color: var(--md-sys-color-surface, #ffffff);
    }

    /* Shared Semantic Status Pills & Solid Badges */
    .status-pill,
    .status-badge {
      display: inline-flex;
      align-items: center;
      gap: 0.375rem;
      padding: 0.25rem 0.75rem;
      border-radius: 9999px;
      font-size: var(--md-sys-typescale-label-medium-font-size, 0.75rem);
      line-height: var(--md-sys-typescale-label-medium-line-height, 1rem);
      font-weight: 600;
      border: 1px solid transparent;
      text-decoration: none;
    }

    .status-pill {
      background-color: var(--md-sys-color-neutral-container, #e7e6ef);
      color: var(--md-sys-color-on-neutral-container, #1b1b1f);
      border-color: var(--md-sys-color-neutral-outline, #767680);
    }

    .status-pill.status-success {
      background-color: var(--md-sys-color-success-container, #d6f5df);
      color: var(--md-sys-color-on-success-container, #0b4621);
      border-color: var(--md-sys-color-success-outline, #2b7f48);
    }

    .status-pill.status-warning {
      background-color: var(--md-sys-color-warning-container, #ffedd5);
      color: var(--md-sys-color-on-warning-container, #693800);
      border-color: var(--md-sys-color-warning-outline, #a85d00);
    }

    .status-pill.status-info {
      background-color: var(--md-sys-color-info-container, #dceeff);
      color: var(--md-sys-color-on-info-container, #00375c);
      border-color: var(--md-sys-color-info-outline, #1a73ad);
    }

    .status-pill.status-purple {
      background-color: var(--md-sys-color-purple-container, #f2e5ff);
      color: var(--md-sys-color-on-purple-container, #430080);
      border-color: var(--md-sys-color-purple-outline, #8438d6);
    }

    .status-pill.status-neutral {
      background-color: var(--md-sys-color-neutral-container, #e7e6ef);
      color: var(--md-sys-color-on-neutral-container, #1b1b1f);
      border-color: var(--md-sys-color-neutral-outline, #767680);
    }

    .status-pill.status-error {
      background-color: var(--md-sys-color-error-container, #ffdad6);
      color: var(--md-sys-color-on-error-container, #93000a);
      border-color: var(--md-sys-color-error-outline, #ba1a1a);
    }

    .status-badge {
      background-color: var(--md-sys-color-neutral, #46464f);
      color: var(--md-sys-color-on-neutral, #ffffff);
      border-color: var(--md-sys-color-neutral-outline, #767680);
    }

    .status-badge.status-success {
      background-color: var(--md-sys-color-success, #156f36);
      color: var(--md-sys-color-on-success, #ffffff);
      border-color: var(--md-sys-color-success-outline, #2b7f48);
    }

    .status-badge.status-warning {
      background-color: var(--md-sys-color-warning, #945200);
      color: var(--md-sys-color-on-warning, #ffffff);
      border-color: var(--md-sys-color-warning-outline, #a85d00);
    }

    .status-badge.status-info {
      background-color: var(--md-sys-color-info, #00629e);
      color: var(--md-sys-color-on-info, #ffffff);
      border-color: var(--md-sys-color-info-outline, #1a73ad);
    }

    .status-badge.status-purple {
      background-color: var(--md-sys-color-purple, #7324c7);
      color: var(--md-sys-color-on-purple, #ffffff);
      border-color: var(--md-sys-color-purple-outline, #8438d6);
    }

    .status-badge.status-neutral {
      background-color: var(--md-sys-color-neutral, #46464f);
      color: var(--md-sys-color-on-neutral, #ffffff);
      border-color: var(--md-sys-color-neutral-outline, #767680);
    }

    .status-badge.status-error {
      background-color: var(--md-sys-color-error, #ba1a1a);
      color: var(--md-sys-color-on-error, #ffffff);
      border-color: var(--md-sys-color-error-outline, #ba1a1a);
    }

    @media (forced-colors: active) {
      .status-pill,
      .status-pill:is(.status-success, .status-warning, .status-info, .status-purple, .status-neutral, .status-error),
      .status-badge,
      .status-badge:is(.status-success, .status-warning, .status-info, .status-purple, .status-neutral, .status-error) {
        background-color: Canvas;
        color: CanvasText;
        border-color: ButtonBorder;
      }
    }

    ${typography()}
  `
}
