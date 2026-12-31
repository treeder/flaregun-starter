# Design System (`DESIGN.md`)

> **Source of Truth for UI & Visual Design.**
> All pages, layouts, Lit web components, and stylesheets in this project work off this file.
>
> **Starting a new project from `flaregun-starter`?** Customize this file first to define your brand identity, color palette, typography, and component patterns, then sync the CSS tokens and branding files listed in [Customizing for a New Project](#9-customizing-for-a-new-project). Keep `DESIGN.md` updated whenever you introduce new tokens, surfaces, or reusable UI conventions.

---

## 1. Visual Direction & Principles

- **Identity (Starter Default):** Crisp, modern, developer-friendly **Material 3** aesthetic anchored by electric violet (`#6200ea` light / `#bb86fc` dark), cool neutral surfaces, and soft `oklab` atmospheric accents. _(Replace with your product's brand voice and mood when starting a new app.)_
- **Material 3 First:** Built on standard Material 3 ESM web components ([`appoxy/material`](https://github.com/appoxy/material)) with native browser import maps—zero framework lock-in and consistent interactive states out of the box.
- **Adaptive Light & Dark Mode:** Every surface, border, and text color flows through `--md-sys-color-*` tokens that adapt automatically via `color-scheme: light dark` and `@import url(dark.css) (prefers-color-scheme: dark)`.
- **Accessible by Default:** WCAG 2.2 AA contrast (`>= 4.5:1` for text, `>= 3:1` for non-text boundaries), relative `rem` typography that respects OS text scaling, `prefers-reduced-motion` guards, and `forced-colors` high-contrast fallbacks—with `rem` scaling, zero-`px` typography, `forced-colors` rules, and semantic status contrast verified by [`tests/typography-tokens.test.js`](./tests/typography-tokens.test.js).
- **Tonal Hierarchy Over Heavy Shadows:** Distinguish elevation with Material 3 surface container tiers (`lowest` -> `highest`) and crisp `outline-variant` hairlines rather than heavy drop shadows.

---

## 2. Architecture & Token Source Files

| File                                                                   | Responsibility                                                                                                                                                                                                               |
| :--------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`public/css/light.css`](./public/css/light.css)                       | Light mode Material 3 color roles & WCAG 2.2 AA semantic status tokens                                                                                                                                                       |
| [`public/css/dark.css`](./public/css/dark.css)                         | Dark mode Material 3 color roles & WCAG 2.2 AA semantic status tokens                                                                                                                                                        |
| [`functions/css/typography.css.js`](./functions/css/typography.css.js) | All 15 Material 3 typescale tokens (in `rem`) and `.display-*` / `.headline-*` / `.title-*` / `.body-*` / `.label-*` utility classes                                                                                         |
| [`functions/css/styles.css.js`](./functions/css/styles.css.js)         | Root document tokens (`--page-max-width`, `--page-gutter`, fonts), layout shell (`.topnav`, `.page-main`, `.page-container`, `.site-footer`), shared layout/spacing utilities, `.card`, and `.status-pill` / `.status-badge` |
| [`functions/css/styles.js.js`](./functions/css/styles.js.js)           | Exports `all()` from `styles.css.js` as a Lit `css` module (`/css/styles.js`) so Shadow DOM web components share typography, utilities, cards, and semantic status styles                                                    |
| [`functions/css/landing.css.js`](./functions/css/landing.css.js)       | Marketing/landing layout patterns (glassmorphic sticky topnav, atmospheric `.hero-stage`, 12-column `.bento-grid`, `.marketplace-section`, `.cta-launchpad`)                                                                 |
| [`functions/layout.js`](./functions/layout.js)                         | HTML shell, `<meta name="text-scale" content="scale" />`, light/dark `theme-color`, Google Fonts (`Google Sans Flex`, `Material Symbols Outlined`), import map, header, and footer                                           |
| [`public/manifest.webmanifest`](./public/manifest.webmanifest)         | PWA `theme_color`, `background_color`, app name, and icons                                                                                                                                                                   |

---

## 3. Color System

**Rule:** Never hardcode hex or RGB colors in pages or components. Always reference `--md-sys-color-*` CSS custom properties so light/dark mode and rebranding work automatically.

### Core Material 3 Roles

| Role                       | Token                                   | Light (`light.css`)          | Dark (`dark.css`)              | Usage                                                     |
| :------------------------- | :-------------------------------------- | :--------------------------- | :----------------------------- | :-------------------------------------------------------- |
| **Primary**                | `--md-sys-color-primary`                | `rgb(98 0 234)` (`#6200ea`)  | `rgb(187 134 252)` (`#bb86fc`) | Primary CTAs, active accents, focus/brand highlights      |
| **On Primary**             | `--md-sys-color-on-primary`             | `rgb(255 255 255)`           | `rgb(0 51 81)`                 | Text/icons on primary fills                               |
| **Primary Container**      | `--md-sys-color-primary-container`      | `rgb(204 229 255)`           | `rgb(6 75 114)`                | Tonal primary surfaces and emphasis washes                |
| **On Primary Container**   | `--md-sys-color-on-primary-container`   | `rgb(6 75 114)`              | `rgb(204 229 255)`             | Text/icons on primary containers                          |
| **Secondary**              | `--md-sys-color-secondary`              | `rgb(109 83 139)`            | `rgb(217 186 250)`             | Default links, secondary accents                          |
| **Secondary Container**    | `--md-sys-color-secondary-container`    | `rgb(239 219 255)`           | `rgb(85 59 113)`               | Active nav items, tonal pills/badges                      |
| **On Secondary Container** | `--md-sys-color-on-secondary-container` | `rgb(85 59 113)`             | `rgb(239 219 255)`             | Text/icons inside active nav and tonal badges             |
| **Tertiary**               | `--md-sys-color-tertiary`               | `rgb(0 104 122)`             | `rgb(132 210 230)`             | Complementary accent (icon badges, atmospheric washes)    |
| **Tertiary Container**     | `--md-sys-color-tertiary-container`     | `rgb(171 237 255)`           | `rgb(0 78 92)`                 | Tonal tertiary highlights                                 |
| **Error**                  | `--md-sys-color-error`                  | `rgb(186 26 26)` (`#ba1a1a`) | `rgb(255 180 171)`             | Destructive actions, validation errors                    |
| **Error Container**        | `--md-sys-color-error-container`        | `rgb(255 218 214)`           | `rgb(147 0 10)`                | Error alerts and tonal error pills                        |
| **Background**             | `--md-sys-color-background`             | `#f8f9fa`                    | `rgb(18 18 18)` (`#121212`)    | Page canvas                                               |
| **On Background**          | `--md-sys-color-on-background`          | `rgb(24 28 32)`              | `rgb(224 226 232)`             | Default body text                                         |
| **Surface**                | `--md-sys-color-surface`                | `#ffffff`                    | `rgb(18 18 18)`                | Cards (`--md-card-container-color`), primary panels       |
| **On Surface**             | `--md-sys-color-on-surface`             | `rgb(24 28 32)`              | `rgb(224 226 232)`             | High-emphasis headings and content                        |
| **On Surface Variant**     | `--md-sys-color-on-surface-variant`     | `rgb(66 71 78)`              | `rgb(194 199 206)`             | Secondary/muted copy (`.text-muted`), subtitles, metadata |
| **Outline**                | `--md-sys-color-outline`                | `rgb(114 120 126)`           | `rgb(140 145 152)`             | Interactive input borders, strong dividers                |
| **Outline Variant**        | `--md-sys-color-outline-variant`        | `rgb(194 199 206)`           | `rgb(66 71 78)`                | Subtle card borders, section hairlines, footer rules      |

### Surface Container Hierarchy

Use surface tiers to communicate nesting and elevation cleanly in both light and dark modes:

| Tier        | Token                                      | Light              | Dark            | Typical Use                                                 |
| :---------- | :----------------------------------------- | :----------------- | :-------------- | :---------------------------------------------------------- |
| **Lowest**  | `--md-sys-color-surface-container-lowest`  | `#ffffff`          | `rgb(11 15 18)` | Elevated cards inside tinted sections                       |
| **Low**     | `--md-sys-color-surface-container-low`     | `rgb(241 244 249)` | `rgb(24 28 32)` | Site footer, inset showcase panels (`.marketplace-section`) |
| **Default** | `--md-sys-color-surface-container`         | `rgb(235 238 243)` | `rgb(28 32 36)` | Code tags, secondary containers                             |
| **High**    | `--md-sys-color-surface-container-high`    | `rgb(230 232 238)` | `rgb(39 42 46)` | Hover fills, inline `<code>`, mini pills                    |
| **Highest** | `--md-sys-color-surface-container-highest` | `rgb(224 226 232)` | `rgb(49 53 57)` | Emphasized nested surfaces                                  |

### Semantic Status Tokens (WCAG 2.2 AA)

Six semantic status roles are defined in both `light.css` and `dark.css` (`success`, `warning`, `info`, `purple`, `neutral`, `error`). Each role exposes 5 tokens: `--md-sys-color-{role}`, `--md-sys-color-on-{role}`, `--md-sys-color-{role}-container`, `--md-sys-color-on-{role}-container`, and `--md-sys-color-{role}-outline`.

| Role        | Light Base / Container                | Dark Base / Container                | Shared Classes                                                            |
| :---------- | :------------------------------------ | :----------------------------------- | :------------------------------------------------------------------------ |
| **Success** | `#156f36` / `#d6f5df`                 | `#6ee799` / `#124524`                | `.status-pill.status-success`, `.status-badge.status-success`, `.success` |
| **Warning** | `#945200` / `#ffedd5`                 | `#fbbf24` / `#4d2b00`                | `.status-pill.status-warning`, `.status-badge.status-warning`             |
| **Info**    | `#00629e` / `#dceeff`                 | `#7cc8ff` / `#00446e`                | `.status-pill.status-info`, `.status-badge.status-info`                   |
| **Purple**  | `#7324c7` / `#f2e5ff`                 | `#ddb8ff` / `#531499`                | `.status-pill.status-purple`, `.status-badge.status-purple`               |
| **Neutral** | `#46464f` / `#e7e6ef`                 | `#d4d4db` / `#3a3b43`                | `.status-pill.status-neutral`, `.status-badge.status-neutral`             |
| **Error**   | `rgb(186 26 26)` / `rgb(255 218 214)` | `rgb(255 180 171)` / `rgb(147 0 10)` | `.status-pill.status-error`, `.status-badge.status-error`, `.error`       |

- Use **`.status-pill.status-*`** for tonal pills (subtle status indicators in tables, cards, and headers).
- Use **`.status-badge.status-*`** for high-emphasis solid badges.
- Any custom status token change **must** maintain `>= 4.5:1` text contrast and `>= 3:1` outline contrast in both light and dark modes (`tests/typography-tokens.test.js` verifies this automatically).

---

## 4. Typography & Scaling

### Typefaces

- **Brand & UI Sans:** `--md-ref-typeface-brand` and `--md-ref-typeface-plain` -> `'Google Sans Flex', sans-serif` (weights `400`, `500`, `700` loaded in [`functions/layout.js`](./functions/layout.js)).
- **Monospace (Code & Technical Tags):** `ui-monospace, 'Cascadia Code', 'Source Code Pro', Menlo, Consolas, monospace`.
- **Icons:** `Material Symbols Outlined` via `<md-icon>`.

### Non-Negotiable Scaling Rules

1. **OS Text Scaling:** Pages include `<meta name="text-scale" content="scale" />` and **never** declare `font-size` on `:root` or `html`.
2. **Relative Units Only:** Never use `px` for `font-size`, `line-height`, or `letter-spacing` anywhere in `functions/css/` or `public/` (enforced by [`tests/typography-tokens.test.js`](./tests/typography-tokens.test.js)). Use `rem`, `em`, `clamp()` with `rem`, or unitless `line-height` (e.g. `1.5`).
3. **Prefer Typescale Classes & Tokens:** Use the 15 Material 3 utility classes or `--md-sys-typescale-*` variables rather than inventing ad-hoc font sizes.
4. **Readable Wrapping:** Apply `text-wrap: balance` to display/section headings and `text-wrap: pretty` to body paragraphs with comfortable measure (`max-inline-size: 56ch`–`62ch`).

### Material 3 Typescale (`functions/css/typography.css.js`)

| Class / Token Scale | Size        | Line Height | Weight | Letter Spacing | Typical Use                       |
| :------------------ | :---------- | :---------- | :----- | :------------- | :-------------------------------- |
| `.display-large`    | `3.5625rem` | `4rem`      | `400`  | `-0.015625rem` | Hero display headlines            |
| `.display-medium`   | `2.8125rem` | `3.25rem`   | `400`  | `0rem`         | Secondary display headlines       |
| `.display-small`    | `2.25rem`   | `2.75rem`   | `400`  | `0rem`         | Feature stage headlines           |
| `.headline-large`   | `2rem`      | `2.5rem`    | `400`  | `0rem`         | Primary page titles               |
| `.headline-medium`  | `1.75rem`   | `2.25rem`   | `400`  | `0rem`         | Section headings                  |
| `.headline-small`   | `1.5rem`    | `2rem`      | `400`  | `0rem`         | Dialog/panel headings             |
| `.title-large`      | `1.375rem`  | `1.75rem`   | `400`  | `0rem`         | App bar & card group titles       |
| `.title-medium`     | `1rem`      | `1.5rem`    | `500`  | `0.009375rem`  | Card titles, sub-sections         |
| `.title-small`      | `0.875rem`  | `1.25rem`   | `500`  | `0.00625rem`   | Compact headers, tabs             |
| `.body-large`       | `1rem`      | `1.5rem`    | `400`  | `0.03125rem`   | Default body text (`body`)        |
| `.body-medium`      | `0.875rem`  | `1.25rem`   | `400`  | `0.015625rem`  | Secondary copy, descriptions      |
| `.body-small`       | `0.75rem`   | `1rem`      | `400`  | `0.025rem`     | Captions, helper text, timestamps |
| `.label-large`      | `0.875rem`  | `1.25rem`   | `500`  | `0.00625rem`   | Buttons, prominent nav labels     |
| `.label-medium`     | `0.75rem`   | `1rem`      | `500`  | `0.03125rem`   | Status pills, badges, chips       |
| `.label-small`      | `0.6875rem` | `1rem`      | `500`  | `0.03125rem`   | Micro metadata, kickers           |

---

## 5. Layout, Spacing & Responsive Grid

### Page Shell

- **Container Width:** `--page-max-width: 1200px` and `--page-gutter: clamp(16px, 3vw, 24px)`.
- **Consistent Alignment:** `.topnav-inner`, `.page-container`, `.landing-shell`, and `.site-footer-inner` all align to `--page-max-width` with `--page-gutter` inline padding.
- **Sticky Header (`.topnav`):** Sticky (`inset-block-start: 0; z-index: 40`), glassmorphic background (`color-mix(in oklab, var(--md-sys-color-background) 84%, transparent)` with `backdrop-filter: blur(14px)`), and subtle `outline-variant` bottom border.
- **Full-Height Flex Body:** `body` uses `min-block-size: 100dvh; display: flex; flex-direction: column`, `.page-main` uses `flex: 1 0 auto; padding-block-end: 48px`, keeping `.site-footer` pinned cleanly to the bottom on short pages.
- **Logical Properties:** Prefer CSS logical properties (`inline-size`, `block-size`, `margin-inline`, `padding-block`, `border-block-start`) for resilient layout.

### Breakpoints (Material 3 Window Size Classes)

| Breakpoint | Class / Behavior                                                                                                                              |
| :--------- | :-------------------------------------------------------------------------------------------------------------------------------------------- |
| `< 640px`  | Compact / mobile — multi-column grids (e.g. `.bento-grid`) collapse to 1 column                                                               |
| `< 840px`  | Medium / tablet — `.flexr` stacks vertically (`flex-direction: column`), `.lteMedium` shown / `.gtMedium` hidden, `.site-footer-grid` reflows |
| `< 960px`  | Expanded threshold — `.hero-grid` stacks to 1 column, `.bento-grid` shifts to 2 columns                                                       |
| `>= 960px` | Desktop — 2-column hero, 12-column bento grid (`7/5` + `4/4/4`), 4-column footer                                                              |

### Spacing Scale & Shared Utility Classes

Use the `4px` / `8px` spatial rhythm (`4`, `8`, `12`, `16`, `20`, `24`, `32`, `48`):

- **Flex & Grid:** `.flex`, `.flexr` (responsive row -> column), `.flexw` (wrap), `.grid`, `.row`, `.col`, `.jcc`, `.jcsb`, `.jcse`, `.jce`, `.aic`
- **Gap:** `.g8`, `.g12`, `.g16`, `.g20`, `.g24`, `.g32`
- **Padding:** `.p4`, `.p8`, `.p12`, `.p16`, `.p20`, `.p24`, `.pt12`, `.pt40`, `.pb40`
- **Margin:** `.mt8`–`.mt48`, `.mb8`–`.mb24`
- **Text & Sizing:** `.text-muted`, `.text-center`, `.text-end`, `.tac`, `.w100`

---

## 6. Shape, Surfaces & Elevation

### Border Radius Scale

| Radius                               | Usage                                                                                              |
| :----------------------------------- | :------------------------------------------------------------------------------------------------- |
| `4px` (`.br4`, `.rc4`)               | Inline code snippets, compact micro-controls                                                       |
| `8px` (`.br8`)                       | Nav items (`.nav-item`), mini pills (`.mini-pill`), compact buttons/inputs                         |
| `12px` (`--md-card-container-shape`) | Standard `.card` and `<md-card>` containers                                                        |
| `14px`                               | Icon badges (`.bento-icon-badge`, `44x44`)                                                         |
| `22px`–`28px`                        | Feature bento cards (`22px`), CTA launchpad (`24px`), inset sections (`26px`), hero stage (`28px`) |
| `999px` / `9999px`                   | Pills, chips, `.status-pill`, `.status-badge`, `.hero-eyebrow`, `.footer-badge`                    |
| `50%` (`.br50`)                      | Avatars and circular badges                                                                        |

### Atmospheric & Accent Surfaces

- Use `color-mix(in oklab, ...)` with `--md-sys-color-primary`, `--md-sys-color-secondary`, and `--md-sys-color-tertiary` for soft radial/linear washes (`.hero-stage`, `.bento-span-7`, `.bento-span-5`, `.cta-launchpad`) so gradients stay harmonious in both light and dark modes.
- Keep borders crisp with `1px solid` using `--md-sys-color-outline-variant` (or tinted via `color-mix`).

---

## 7. Components & Interaction Patterns

### Material 3 Web Components (`appoxy/material`)

- **Always use `appoxy/material` (`material/*`) components before building custom controls.** Never hand-roll `<button>`, `<select>`, `<input type="checkbox">`, `<input type="radio">`, custom modal `<div>` overlays, or custom toggle switches.
- See [`.agents/AGENTS.md`](./.agents/AGENTS.md#material-3-web-components-appoxymaterial) for the full import table and visit `/demo` to preview every component live.

### Lit Web Components & Shadow DOM

- Import shared styles at the top of Lit components so typography classes, spacing utilities, `.card`, and `.status-pill`/`.status-badge` work inside Shadow DOM:
  ```js
  import { LitElement, html, css } from 'lit'
  import { styles } from '/css/styles.js'

  export class MyWidget extends LitElement {
    static styles = [
      styles,
      css`
        /* component-specific styles using --md-sys-color-* and rem units */
      `,
    ]
  }
  ```

### Standard Feedback & Confirmation Patterns

- **Transient feedback:** Use `snack('Saved successfully')` from `material/snackbar/snackbar.js` (never browser `alert()`).
- **Confirmations & destructive actions:** Use [`<confirm-dialog>`](./public/components/confirm-dialog.js) / `ConfirmDialog.confirm({ headline, message, confirmText, destructive: true, icon: 'delete' })` (never browser `confirm()`).
- **Loading states:** Use `<md-loading>` or `<md-progress indeterminate>` from `material/indicators/` and disable action buttons while requests are in flight.
- **Button hierarchy:** At most one primary `color="filled"` button per section/dialog; pair with `color="tonal"`, `color="outlined"`, or `color="text"` for secondary/cancel actions.

---

## 8. Accessibility & Motion

- **Contrast:** Maintain WCAG 2.2 AA (`>= 4.5:1` for text, `>= 3:1` for UI borders and icons) in both light and dark themes.
- **Reduced Motion:** Guard hover lifts and decorative transitions with `@media (prefers-reduced-motion: no-preference)`.
- **High Contrast / Forced Colors:** Provide `@media (forced-colors: active)` fallbacks (`Canvas`, `CanvasText`, `ButtonBorder`) on custom pills, badges, and feature cards.
- **Semantic HTML & ARIA:** Use landmark elements (`<header>`, `<nav aria-label="...">`, `<main>`, `<footer>`), set `aria-current="page"` on active navigation links, and add `aria-hidden="true"` to decorative `<md-icon>` elements paired with visible text.

---

## 9. Customizing for a New Project

When starting a brand new app from `flaregun-starter`, follow this sequence so the design system stays coherent from commit one:

1. **Edit `DESIGN.md` first:** Define your product's brand identity, visual tone, color palette, typography, and domain-specific surface/component patterns.
2. **Update theme tokens:** Update [`public/css/light.css`](./public/css/light.css) and [`public/css/dark.css`](./public/css/dark.css) with your Material 3 palette and semantic status colors.
3. **Update typography (if changing fonts):** Update the Google Fonts `<link>` in [`functions/layout.js`](./functions/layout.js) and `--md-ref-typeface-brand` / `--md-ref-typeface-plain` in [`functions/css/styles.css.js`](./functions/css/styles.css.js). Keep the `rem` typescale in [`functions/css/typography.css.js`](./functions/css/typography.css.js).
4. **Update branding & PWA metadata:** Update the app name, logo, icons (`public/images/icons/`), and `theme-color` / `background_color` across [`functions/layout.js`](./functions/layout.js), [`public/manifest.webmanifest`](./public/manifest.webmanifest), and [`public/offline.html`](./public/offline.html).
5. **Verify invariants:** Run `npm test` to confirm `tests/typography-tokens.test.js` (relative `rem` scaling + WCAG 2.2 AA light/dark contrast) and all UI/component tests pass.
