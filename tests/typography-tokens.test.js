import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { root as renderStylesRoot, all as renderStylesAll } from '../functions/css/styles.css.js'
import { baseUrl } from './helper.js'

const ROOT_DIR = join(import.meta.dirname, '..')

function walkFiles(dir, exts, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    const st = statSync(full)
    if (st.isDirectory()) {
      walkFiles(full, exts, out)
    } else if (exts.some((ext) => entry.endsWith(ext))) {
      out.push(full)
    }
  }
  return out
}

function parseColor(raw) {
  const value = raw.trim().toLowerCase()
  if (value === 'white') return [255, 255, 255]
  if (value === 'black') return [0, 0, 0]
  if (value.startsWith('#')) {
    const clean = value.slice(1)
    const hex =
      clean.length === 3
        ? clean
            .split('')
            .map((ch) => ch + ch)
            .join('')
        : clean
    return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)]
  }
  const rgbMatch = value.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/)
  if (rgbMatch) {
    return [Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3])]
  }
  throw new Error(`Unsupported color syntax in contrast test: ${raw}`)
}

function srgbToLinear(channel) {
  const c = channel / 255
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}

function relativeLuminance(color) {
  const [r, g, b] = parseColor(color)
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b)
}

function contrastRatio(fg, bg) {
  const l1 = relativeLuminance(fg)
  const l2 = relativeLuminance(bg)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

function parseCustomProperties(cssText) {
  const map = {}
  for (const match of cssText.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    map[match[1]] = match[2].trim()
  }
  return map
}

const TYPESCALES = [
  'display-large',
  'display-medium',
  'display-small',
  'headline-large',
  'headline-medium',
  'headline-small',
  'title-large',
  'title-medium',
  'title-small',
  'body-large',
  'body-medium',
  'body-small',
  'label-large',
  'label-medium',
  'label-small',
]

describe('Relative rem typography and WCAG 2.2 AA semantic status tokens', () => {
  const rootCss = renderStylesRoot({})
  const sharedCss = renderStylesAll({})
  const lightCss = readFileSync(join(ROOT_DIR, 'public/css/light.css'), 'utf8')
  const darkCss = readFileSync(join(ROOT_DIR, 'public/css/dark.css'), 'utf8')
  const lightVars = parseCustomProperties(lightCss)
  const darkVars = parseCustomProperties(darkCss)

  it('opts into OS text scaling and never hardcodes root font-size', async () => {
    const res = await fetch(`${baseUrl}/`)
    expect(res.status).toBe(200)
    const html = await res.text()
    expect(html).toContain('<meta name="text-scale" content="scale"')

    const offlineHtml = readFileSync(join(ROOT_DIR, 'public/offline.html'), 'utf8')
    expect(offlineHtml).toContain('<meta name="text-scale" content="scale"')

    const rootBlocks = [rootCss, lightCss, darkCss].flatMap((css) =>
      [...css.matchAll(/(?<![a-z0-9_-])(?::root|html)\s*\{([^}]+)\}/gi)].map((m) => m[1]),
    )
    expect(rootBlocks.length).toBeGreaterThan(0)
    for (const block of rootBlocks) {
      expect(block).not.toMatch(/(?<![a-z-])font-size\s*:/i)
    }
    expect(rootBlocks.some((block) => block.includes('color-scheme: light dark;'))).toBe(true)

    const bodyBlockMatch = rootCss.match(/body\s*\{([^}]+)\}/)
    expect(bodyBlockMatch).toBeTruthy()
    expect(bodyBlockMatch[1]).toContain('font-size: var(--md-sys-typescale-body-large-font-size, 1rem);')
    expect(bodyBlockMatch[1]).toContain('line-height: 1.5;')
  })

  it('defines all 15 MD3 typescale tokens in rem with unitless font-weights', () => {
    const rootVars = parseCustomProperties(rootCss)

    for (const scale of TYPESCALES) {
      const prefix = `--md-sys-typescale-${scale}`
      expect(rootVars[`${prefix}-font-size`], `${prefix}-font-size`).toMatch(/^-?\d*\.?\d+rem$/)
      expect(rootVars[`${prefix}-line-height`], `${prefix}-line-height`).toMatch(/^-?\d*\.?\d+rem$/)
      expect(rootVars[`${prefix}-letter-spacing`], `${prefix}-letter-spacing`).toMatch(/^-?\d*\.?\d+rem$/)
      expect(rootVars[`${prefix}-font-weight`], `${prefix}-font-weight`).toMatch(/^\d{3}$/)
    }

    // Default body-large maps to 1rem (16px at standard browser root)
    expect(rootVars['--md-sys-typescale-body-large-font-size']).toBe('1rem')
  })

  it('exposes all 15 typography utilities and semantic status pills in shared light + Shadow DOM styles', async () => {
    for (const scale of TYPESCALES) {
      expect(sharedCss).toContain(`.${scale} {`)
    }

    expect(sharedCss).toContain('.status-pill')
    expect(sharedCss).toContain('.status-badge')
    for (const role of ['success', 'warning', 'info', 'purple', 'neutral', 'error']) {
      expect(sharedCss).toContain(`.status-pill.status-${role}`)
      expect(sharedCss).toContain(`.status-badge.status-${role}`)
    }
    expect(sharedCss).toContain('@media (forced-colors: active)')

    // Also verify live /css/styles.js endpoint delivers them to Lit components
    const shadowRes = await fetch(`${baseUrl}/css/styles.js`)
    expect(shadowRes.status).toBe(200)
    const shadowText = await shadowRes.text()
    expect(shadowText).toContain('.body-large')
    expect(shadowText).toContain('.status-pill.status-success')
  })

  it('contains zero px font-size, line-height, or letter-spacing declarations in web UI stylesheets and components', () => {
    const targets = [
      ...walkFiles(join(ROOT_DIR, 'functions/css'), ['.js', '.css']),
      ...walkFiles(join(ROOT_DIR, 'public'), ['.js', '.css', '.html']),
    ]

    const violations = []
    for (const file of targets) {
      const content = readFileSync(file, 'utf8')
      const lines = content.split('\n')
      lines.forEach((line, idx) => {
        if (/(font-size|line-height|letter-spacing)\s*:\s*[^;]*\dpx\b/i.test(line)) {
          violations.push(`${relative(ROOT_DIR, file)}:${idx + 1}: ${line.trim()}`)
        }
      })
    }

    expect(violations).toEqual([])
  })

  it('defines light and dark semantic status tokens meeting WCAG 2.2 AA contrast (4.5:1 text, 3:1 boundaries)', () => {
    const roles = ['success', 'warning', 'info', 'purple', 'neutral', 'error']

    for (const [mode, vars] of [
      ['light', lightVars],
      ['dark', darkVars],
    ]) {
      const surfaces = [
        ['background', vars['--md-sys-color-background']],
        ['surface', vars['--md-sys-color-surface']],
        ['surface-container', vars['--md-sys-color-surface-container']],
      ]

      for (const role of roles) {
        const base = vars[`--md-sys-color-${role}`]
        const onBase = vars[`--md-sys-color-on-${role}`]
        const container = vars[`--md-sys-color-${role}-container`]
        const onContainer = vars[`--md-sys-color-on-${role}-container`]
        const outline = vars[`--md-sys-color-${role}-outline`]

        expect(base, `${mode} ${role}`).toBeTruthy()
        expect(onBase, `${mode} on-${role}`).toBeTruthy()
        expect(container, `${mode} ${role}-container`).toBeTruthy()
        expect(onContainer, `${mode} on-${role}-container`).toBeTruthy()
        expect(outline, `${mode} ${role}-outline`).toBeTruthy()

        // Solid badge text contrast >= 4.5:1
        expect(contrastRatio(onBase, base), `${mode} ${role} onBase/base`).toBeGreaterThanOrEqual(4.5)
        // Tonal pill text contrast >= 4.5:1
        expect(contrastRatio(onContainer, container), `${mode} ${role} onContainer/container`).toBeGreaterThanOrEqual(
          4.5,
        )
        // Base status text against primary app surfaces >= 4.5:1
        for (const [surfaceName, surfaceColor] of surfaces) {
          expect(contrastRatio(base, surfaceColor), `${mode} ${role} base/${surfaceName}`).toBeGreaterThanOrEqual(4.5)
        }
        // Non-text outline contrast >= 3:1 against container, background, and surface
        expect(contrastRatio(outline, container), `${mode} ${role} outline/container`).toBeGreaterThanOrEqual(3.0)
        expect(
          contrastRatio(outline, vars['--md-sys-color-background']),
          `${mode} ${role} outline/background`,
        ).toBeGreaterThanOrEqual(3.0)
        expect(
          contrastRatio(outline, vars['--md-sys-color-surface']),
          `${mode} ${role} outline/surface`,
        ).toBeGreaterThanOrEqual(3.0)
      }
    }
  })
})
