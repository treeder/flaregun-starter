import { test, expect } from 'vitest'
import { D1 } from 'flaregun/d1.js'
import { baseUrl } from './helper.js'
import { Product, SAMPLE_PRODUCTS, seedProducts } from '../functions/data/products.js'
import { User } from '../functions/data/users.js'

test('landing page renders redesigned hero, interactive showcase, bento grid, and launchpad CTA', async () => {
  const res = await fetch(`${baseUrl}/`)
  expect(res.status).toBe(200)
  const html = await res.text()

  expect(html).toContain('class="topnav-inner"')
  expect(html).toContain('class="hero-stage"')
  expect(html).toContain('<landing-showcase></landing-showcase>')
  expect(html).toContain('<cli-copy-bar')
  expect(html).toContain('class="bento-grid"')
  expect(html).toContain('D1 SQL Models, Joins &amp; Atomic JSON Merge Patch')
  expect(html).toContain('MCP Endpoint Built-In')
  expect(html).toContain('class="marketplace-section"')
  expect(html).toContain('class="cta-launchpad"')
})

test('landing-showcase component uses Material 3 tabs, real code examples, and lossless code tokenization', async () => {
  const res = await fetch(`${baseUrl}/components/landing-showcase.js`)
  expect(res.status).toBe(200)
  const code = await res.text()

  expect(code).toContain("customElements.define('landing-showcase', LandingShowcase)")
  expect(code).toContain("customElements.define('cli-copy-bar', CliCopyBar)")
  expect(code).toContain("import 'material/tabs/tabs.js'")
  expect(code).toContain("import 'material/tabs/tab.js'")
  expect(code).toContain("import 'material/buttons/icon-button.js'")
  expect(code).toContain("import 'material/tooltip/tooltip.js'")
  expect(code).toContain("import { snack } from 'material/snackbar/snackbar.js'")
  expect(code).toContain('disconnectedCallback()')
  expect(code).toContain('functions/v1/products/[id]/index.js')
  expect(code).toContain('functions/data/products.js')
  expect(code).toContain('Models &amp; Joins')
  expect(code).toContain('createdAt: { type: Date }')
  expect(code).toContain('updatedAt: { type: Date }')
  expect(code).toContain('c.data.d1.all(Product,')
  expect(code).toContain("join: [{ type: 'LEFT', table: User, as: 'seller' }]")
  expect(code).not.toContain('MCP Agent')
  expect(code).not.toContain('POST /mcp')
  expect(code).toContain('role="region"')
  expect(code).toContain('tabindex="0"')

  // Verify the showcased D1 query compiles valid SQL with JSON path filters and auto-inferred LEFT JOIN
  let capturedSql = ''
  let capturedBinds = []
  const d1 = new D1({
    prepare(sql) {
      capturedSql = sql
      return {
        bind(...args) {
          capturedBinds = args
          return { all: async () => ({ results: [] }) }
        },
      }
    },
  })
  await d1.all(Product, {
    where: { 'data.category': 'electronics', 'data.inStock': true },
    join: [{ type: 'LEFT', table: User, as: 'seller' }],
    order: ['createdAt', 'desc'],
  })
  expect(capturedSql).toContain('LEFT JOIN users ON products.userId = users.id')
  expect(capturedSql).toContain("json_extract(products.data, '$.category') = ?")
  expect(capturedSql).toContain("json_extract(products.data, '$.inStock') = ?")
  expect(capturedSql).toMatch(/ORDER BY products\.createdAt desc/i)
  expect(capturedBinds).toEqual(['electronics', 1])
})

test('landing page styles are served in /css/styles.css and excluded from shadow-DOM /css/styles.js', async () => {
  const cssRes = await fetch(`${baseUrl}/css/styles.css`)
  expect(cssRes.status).toBe(200)
  const cssText = await cssRes.text()

  expect(cssText).toContain('.hero-stage')
  expect(cssText).toContain('.bento-grid')
  expect(cssText).toContain('.topnav-inner')
  expect(cssText).toContain('color-scheme: light dark')
  expect(cssText).toContain('--page-max-width: 1200px;')
  expect(cssText).toContain('--page-gutter:')

  // Verify topnav, landing shell, footer, and shared page containers all use the same max-width, gutter, and border-box model
  for (const selector of ['.topnav-inner', '.landing-shell', '.site-footer-inner', '.page-container']) {
    const escaped = selector.replace('.', '\\.')
    const match = cssText.match(new RegExp(`${escaped}\\s*\\{([^}]+)\\}`))
    expect(match, `expected CSS rule for ${selector}`).toBeTruthy()
    const body = match[1]
    expect(body).toContain('max-inline-size: var(--page-max-width)')
    expect(body).toContain('padding-inline: var(--page-gutter)')
    expect(body).toContain('box-sizing: border-box')
  }

  // Ensure outer .topnav does not re-introduce horizontal padding via .p16
  const homeHtml = await (await fetch(`${baseUrl}/`)).text()
  expect(homeHtml).toContain('<header class="topnav">')
  expect(homeHtml).not.toContain('class="topnav p16"')

  for (const route of ['/products', '/demo', '/orders', '/signin']) {
    const pageHtml = await (await fetch(`${baseUrl}${route}`)).text()
    expect(pageHtml, `expected ${route} to use .page-container`).toContain('class="page-container')
  }

  const shadowCssRes = await fetch(`${baseUrl}/css/styles.js`)
  expect(shadowCssRes.status).toBe(200)
  const shadowCssText = await shadowCssRes.text()
  expect(shadowCssText).not.toContain('.hero-stage')
  expect(shadowCssText).not.toContain('.bento-grid')
})

test('seedProducts backfills official sample products when only legacy null-userId rows exist', async () => {
  const inserted = []
  const fakeContext = {
    data: {
      d1: {
        query: async () => [{ id: 'legacy-1', name: 'test', userId: null, status: 'active', price: 3, data: {} }],
        insert: async (_model, item) => {
          inserted.push(item)
          return { ...item, id: `seed-${inserted.length}` }
        },
        prepare: () => ({ run: async () => ({}) }),
        update: async () => ({}),
      },
      logger: {
        error: () => {},
      },
    },
  }

  await seedProducts(fakeContext)
  expect(inserted.length).toBe(SAMPLE_PRODUCTS.length)
  expect(inserted.map((p) => p.name)).toEqual(SAMPLE_PRODUCTS.map((p) => p.name))
})
