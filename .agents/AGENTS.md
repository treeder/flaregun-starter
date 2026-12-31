# Flaregun Library Usage Rules

Guidelines and instructions for using the `flaregun` library on Cloudflare.

## Cloudflare Request Context (`c`) & `c.data`

Every HTTP request, scheduled cron event, and queue batch runs through `flaregun`'s worker router ([`src/worker.js`](../src/worker.js)) and request initialization ([`functions/_middleware.js`](../functions/_middleware.js) and [`functions/init.js`](../functions/init.js)).

### Guaranteed Properties on `c`

- `c.request`: Standard Fetch `Request` object (on HTTP requests).
- `c.env`: Cloudflare Worker environment bindings (`c.env.D1`, `c.env.KV`, `c.env.R2`, `c.env.EMAIL`, `c.env.EMAIL_FROM`, `c.env.ASSETS`, `c.env.ENV`).
- `c.ctx`: Native Cloudflare Worker `ExecutionContext`.
- `c.params`: Route parameters parsed from file-based routing (e.g. `c.params.id` for `[id]`, `c.params.catchall` array for `[[catchall]]`).
- `c.waitUntil(promise)`: Bound `ctx.waitUntil` function for scheduling background tasks that outlive the response.
- `c.passThroughOnException()`: Bound `ctx.passThroughOnException` function.
- `c.next(nextReq?, nextEnv?)`: Advances to the next middleware or route handler in the chain.
- `c.data`: Shared per-request context object, always initialized and populated before any route handler executes.
- _(In [`functions/scheduled.js`](../functions/scheduled.js), `c.controller` is provided; in [`functions/queue.js`](../functions/queue.js), `c.batch` is provided)._

### Pre-Initialized Properties on `c.data`

`initRequest(c)` and `once(init, c)` run on every request in [`functions/_middleware.js`](../functions/_middleware.js) (and [`functions/scheduled.js`](../functions/scheduled.js)), guaranteeing the following properties on `c.data`:

- `c.data.d1`: Pre-initialized `D1` database wrapper (`new D1(c.env.D1)`).
- `c.data.kv`: Pre-initialized `KV` storage wrapper (`new KV(c.env.KV)`).
- `c.data.r2`: Cloudflare R2 bucket binding (`c.env.R2`).
- `c.data.logger`: Request-scoped logger (`ConsoleLogger` in dev, `CloudflareLogger` in prod) pre-populated with `{ requestId, method, path }`.
- `c.data.errorHandler`: Pre-initialized `ErrorHandler` instance (`new ErrorHandler({ logger })`).
- `c.data.env`: Resolved environment name (`'dev'`, `'preview'`, or `'prod'`).
- `c.data.scheduler`: Pre-initialized `Scheduler` instance (`new Scheduler()`).
- `c.data.mailer`: Pre-initialized mailer (`CloudflareMailer` when `c.env.EMAIL_FROM` is set, otherwise `ConsoleMailer`).
- `c.data.rend`: Pre-initialized `Rend` HTML renderer configured with the app layout and reactive `{ user, path }` data (for HTTP requests).
- `c.data.user`: The authenticated `User` object when the request has a valid session or API key, or `undefined` when unauthenticated.
- `c.data.apiKey` / `c.data.oauthToken` / `c.data.isAgent`: Present when the request was authenticated via an API key (`Authorization: Bearer fg_key_...`, `x-api-key`, or `?token=` on `/mcp`) or an OAuth 2.1 access token (`Authorization: Bearer fg_oat_...` on `/mcp`); `undefined` otherwise.

### Critical Rule — Use `c.data` & No Defensive Existence Checks

- **ALWAYS use the pre-initialized `c.data.*` services (`c.data.d1`, `c.data.kv`, `c.data.r2`, `c.data.env`, `c.data.mailer`) instead of accessing `c.env.D1`, `c.env.KV`, `c.env.R2`, `c.env.ENV`, or `c.env.EMAIL` directly** outside of [`functions/init.js`](../functions/init.js).
- **NEVER check whether `c`, `c.data`, `c.env`, `c.request`, `c.waitUntil`, `c.data.d1`, `c.data.kv`, `c.data.r2`, `c.data.logger`, `c.data.rend`, `c.data.scheduler`, or `c.data.mailer` exist or are functions.**
- **NEVER write defensive boilerplate** such as:
  - `if (typeof c.waitUntil === 'function') c.waitUntil(...)` or `c.waitUntil?.(...)`
  - `if (c?.data?.d1)` or `const d1 = c.data?.d1 || new D1(c.env.D1)`
  - `c.data?.logger?.error?.(...)` or `if (c && c.data && c.data.kv)`
- **ALWAYS access and invoke them directly**:
  ```js
  c.waitUntil(doBackgroundWork())
  const product = await c.data.d1.get(Product, c.params.id)
  await c.data.kv.putJSON('cacheKey', product)
  c.data.logger.log('Loaded product', { id: product.id })
  ```

---

## Local Environment Variables (`.env`)

- **Always use `.env` for local environment variables and secrets — NEVER create or use `.dev.vars`.**
- Local development (`vite dev`, `cf`, and [`cloudflare.config.ts`](../cloudflare.config.ts) via `dotenv/config`) loads variables and secrets from `.env`. `.dev.vars` is legacy Wrangler configuration and should not be used.

---

## JavaScript Style — Prefer `async` / `await`

- **Always prefer `async` / `await` over Promise chaining (`.then()`, `.catch()`, `.finally()`)** in both server-side (`functions/`, `src/`) and client-side (`public/`) JavaScript.
- Use `try` / `catch` / `finally` blocks around `await` calls for error handling and cleanup instead of `.catch()` / `.finally()` chains.
- For concurrent independent operations, use `await Promise.all([...])` (or `await Promise.allSettled([...])`) instead of chaining `.then()` callbacks.
- Avoid mixing `.then()` / `.catch()` chains inside `async` functions; extract a small `async` helper if needed (e.g., when passing work to `c.waitUntil(...)`).

```js
// Prefer:
async function loadProduct(c, id) {
  try {
    const product = await c.data.d1.get(Product, id)
    if (!product) return null
    const reviews = await c.data.d1.all(Review, { where: { productId: id } })
    return { product, reviews }
  } catch (err) {
    c.data.logger.log('Failed to load product', err)
    throw err
  }
}

// Avoid:
function loadProduct(c, id) {
  return c.data.d1
    .get(Product, id)
    .then((product) => {
      if (!product) return null
      return c.data.d1.all(Review, { where: { productId: id } }).then((reviews) => ({ product, reviews }))
    })
    .catch((err) => {
      c.data.logger.log('Failed to load product', err)
      throw err
    })
}
```

---

## D1 Database Wrapper (`flaregun/d1.js`)

The `D1` class wraps the native Cloudflare D1 Database binding to add advanced object mapping, query builders, and automated field formatting.

### Usage

- Always use `c.data.d1` in route handlers, middleware, and scheduled jobs (only instantiate with `new D1(env.D1)` in standalone scripts or isolated unit tests).
- You can enable debugging by setting `c.data.d1.debug = true`.

### Models and Table Names

- Always pass the model class (using the `models` npm library) rather than a string table name for database operations (`get`, `insert`, `update`, `delete`, `all`, `first`, `count`, and joins). String table names are supported only as a fallback when no model class exists.
  ```js
  import { User } from './data/users.js'
  // Resolves the table name from the class name ('users', or User.table if overridden) and parses fields automatically
  const user = await c.data.d1.get(User, userId)
  ```
- Using model classes ensures date strings, booleans, and JSON properties are parsed into native JavaScript types based on the model's `static properties`.
- Table names default to the pluralized `camelCase` of the model class name (e.g., `User` -> `'users'`, `ApiKey` -> `'apiKeys'`), or `static table` if explicitly set on the class.
- Prefer `camelCase` for table names and values stored in the database (e.g., `product.type = 'teddyBears'` instead of `'teddy_bears'` or `'teddy-bears'`).

### Schema Design & the `data` JSON Column

- Include a `data: { type: Object }` JSON column on models and **prefer storing miscellaneous, optional, or primarily display-oriented fields inside `data`** instead of adding top-level table columns.
- **Keep top-level columns for fields that matter to the relational schema**: primary keys (`id`), foreign keys (`userId`, `orgId`), timestamps (`createdAt`, `updatedAt`), fields with indexes or unique constraints (`email`, `status`, `orderNumber`), join keys, or fields frequently used in SQL filtering, sorting, or aggregation.
- **Put display/metadata fields in `data`**: UI labels, descriptions, avatars/thumbnails, settings, preferences, tags, feature flags, notes, or evolving domain attributes that are mostly rendered rather than indexed.
- This keeps tables lean and avoids schema migrations when adding or changing fields, while still supporting atomic partial updates via `json_patch` (`c.data.d1.update(Model, id, { data: { subtitle: 'New' } })`) and occasional JSON path queries (`[['data.category', '=', 'books']]`).
  ```js
  export class Product {
    static properties = {
      id: { type: String, primaryKey: true },
      userId: { type: String, index: true },
      status: { type: String, index: true },
      price: { type: Number },
      data: { type: Object }, // display & flexible fields: category, tags, discount, badges, etc.
      createdAt: { type: Date },
      updatedAt: { type: Date },
    }
  }
  ```

### Database Operations

- **Get**: `await c.data.d1.get(User, id, q = {})` retrieves a single record by ID.
- **Delete**: `await c.data.d1.delete(User, id)` deletes a record by ID.
- **Insert**: `await c.data.d1.insert(User, obj)` inserts a new record.
  - Automatically generates an alphanumeric ID using `nanoid()` if `id` is omitted.
  - Automatically inserts `createdAt` and `updatedAt` timestamps.
- **Update**: `await c.data.d1.update(User, id, obj)` updates a record by ID.
  - Supports partial updates: pass only the columns/fields you want to modify without fetching the record first.
  - Automatically updates the `updatedAt` field to the current timestamp.
  - **JSON Merge Patch (`json_patch`)**: Object properties inside the update payload are merged atomically in SQLite using `json_patch(COALESCE(field, '{}'), ?)` ([RFC 7396](https://datatracker.ietf.org/doc/html/rfc7396)). You can update or add nested JSON fields without fetching the object and merging manually (and set a key to `null` to remove it):
    ```js
    // Merges into existing `data` JSON without overwriting sibling/nested keys
    await c.data.d1.update(User, userId, {
      data: { settings: { theme: 'light' }, tempFlag: null },
    })
    ```
- **Count**: `await c.data.d1.count(User, q = {})` returns the count of matching rows.
- **First**: `await c.data.d1.first(User, q = {})` retrieves the first matching record.
- **All**: `await c.data.d1.all(User, q = {})` (or `c.data.d1.query(User, q = {})`) retrieves all matching records.

### Advanced Querying (`c.data.d1.all(User, q)` / `c.data.d1.query(User, q)`)

The `all` / `query` methods accept a query options object `q` with the following parameters:

- `where`: Filters the query.
  - **Equality Object**: `{ email: 'user@example.com', status: 'active' }` (creates `WHERE email = ? AND status = ?`).
  - **Operator Array**: `[['createdAt', '>', date], ['orgId', '=', orgId]]`.
  - **OR Conditions**: `[[['status', '=', 'pending'], 'or', ['status', '=', 'failed']]]`.
  - **JSON Path Querying**: Query nested JSON properties using dot notation: `[['data.role', '=', 'admin']]` (compiles to SQL `json_extract(data, '$.role')`).
- `order`: Specifies ordering. Accepts a single order `['createdAt', 'desc']`, multiple orders `[['lastName', 'asc'], ['firstName', 'asc']]`, an object `{ lastName: 'asc', firstName: 'asc' }`, or a string `'createdAt desc'`. Supports JSON paths and table prefixes.
- `limit`: Maximum number of records to return, e.g., `100`.
- `offset`: Query offset.
- `columns`: Array of specific columns to retrieve.
- `join`: Join query configuration using model classes (e.g., `join: [User]` or `join: [{ type: 'INNER', table: User, on: ['userId', '=', 'id'] }]`).

---

## KV Wrapper (`flaregun/kv.js`)

A wrapper around the Cloudflare KV binding that simplifies reading and writing JSON objects.

- **Usage**: Always use `c.data.kv` in route handlers, middleware, and scheduled jobs (only instantiate with `new KV(env.KV)` in standalone scripts or isolated unit tests).
- **JSON Storage**:
  - Store objects: `await c.data.kv.putJSON(key, { foo: 'bar' })`.
  - Retrieve objects: `const data = await c.data.kv.getJSON(key)`. (Automatically returns `null` or parsed JSON).
- **Standard Operations**: Use `get`, `put`, `delete`, and `list` for standard string values, or `scope(prefix)` for namespaced KV storage.

---

## Logger (`flaregun/logger.js`)

`CloudflareLogger` formats logging messages and includes request metadata.

- **Contextual Logger**: Use `c.data.logger.with(key, value)` to clone the logger and add metadata fields:
  ```js
  const logger = c.data.logger.with('userId', user.id)
  logger.log('User signed in')
  ```
- **Logging Behavior**:
  - Calling `logger.log(...)` behaves like `console.log`.
  - If the last argument is an object, it is serialized under a `data` field in the log.
  - If the last argument is an `Error` object, it is logged with `level: 'error'` and includes the full error message, stack trace, status, and cause.

---

## Error Handler (`flaregun/errors.js`)

Formats errors for Cloudflare Logs, responds with clean JSON errors, and handles webhook alerting.

- **Integration**: Pre-initialized at `c.data.errorHandler` and invoked in the root middleware try-catch block:
  ```js
  try {
    return await c.next()
  } catch (err) {
    return await c.data.errorHandler.handle(c, err)
  }
  ```
- **Alert Webhooks**: Configured via `options.postTo`.
- **Deduplication**: Automatically suppresses duplicate error reports for 2 days by checking and recording occurrences in `c.env.KV` (if bound).

---

## Scheduler (`flaregun/scheduler.js`)

Triggers scheduled functions at custom intervals using a single Cloudflare minute cron trigger.

- **Setup**: Add event listeners for `'minute'`, `'5minutes'`, `'15minutes'`, `'hour'`, or `'day'`:
  ```js
  const scheduler = new Scheduler()
  scheduler.addEventListener('hour', myHourlyJob)
  // Daily tasks default to hour 0 (midnight UTC), or specify target hour (0-23):
  scheduler.addEventListener('day', myDailyJob, { hour: 2 }) // runs at 2:00 AM
  ```
- **Execution**: Trigger the scheduler inside the worker `scheduled` handler:
  ```js
  export async function scheduled(c) {
    await c.data.scheduler.run(c, c.controller)
  }
  ```

---

## Design System (`DESIGN.md`)

[`DESIGN.md`](../DESIGN.md) at the repository root is the **single source of truth** for visual design, theme tokens, typography, layout, surfaces, component patterns, and accessibility.

### Critical Rule — Always Work Off `DESIGN.md`

- **Read [`DESIGN.md`](../DESIGN.md) before creating or modifying any UI, page, layout, web component, or stylesheet.**
- **For new projects started from `flaregun-starter`:** Define or customize the app's visual identity, palette, typography, and patterns in [`DESIGN.md`](../DESIGN.md) **first**, then sync those choices into [`public/css/light.css`](../public/css/light.css), [`public/css/dark.css`](../public/css/dark.css), [`functions/css/styles.css.js`](../functions/css/styles.css.js), [`functions/layout.js`](../functions/layout.js), [`public/manifest.webmanifest`](../public/manifest.webmanifest), and [`public/offline.html`](../public/offline.html).
- **Keep `DESIGN.md` in sync:** Whenever you add or change theme tokens, surface patterns, typography scales, or shared UI conventions, update [`DESIGN.md`](../DESIGN.md) in the same change so it never drifts from the implementation.
- **Follow the design invariants enforced by [`DESIGN.md`](../DESIGN.md) and [`tests/typography-tokens.test.js`](../tests/typography-tokens.test.js):**
  - Never hardcode hex/RGB colors in pages or components — use `--md-sys-color-*` tokens so light/dark mode and rebranding work automatically.
  - Never use `px` for `font-size`, `line-height`, or `letter-spacing`, and never set `font-size` on `:root` or `html` — use `rem` and the Material 3 typescale tokens/classes in [`functions/css/typography.css.js`](../functions/css/typography.css.js).
  - Maintain WCAG 2.2 AA contrast (`>= 4.5:1` for text, `>= 3:1` for non-text boundaries) in both light and dark modes, respect `prefers-reduced-motion`, and support `forced-colors`.
  - Import `{ styles } from '/css/styles.js'` inside Lit components so Shadow DOM shares typography, layout utilities, `.card`, and `.status-pill` / `.status-badge` styles.

---

## Material 3 Web Components (`appoxy/material`)

The starter app uses standard Material 3 ESM web components via [appoxy/material](https://github.com/appoxy/material) mapped to `material/` in the import map.

### Critical Rule for AI

- **Always use Material components from [https://github.com/appoxy/material/](https://github.com/appoxy/material/) if they are available before making our own.** Only build custom UI controls or components if a suitable component does not exist in `appoxy/material`.
- **NEVER hand-roll custom UI controls** using standard HTML tags (`<button>`, `<select>`, `<input type="checkbox">`, `<input type="radio">`, custom modal `<div>`s, custom alerts, or custom switch toggle divs) when building or modifying user interfaces.
- **ALWAYS use Material 3 components** via `import 'material/...'`.
- **References**:
  - GitHub repository: [https://github.com/appoxy/material/](https://github.com/appoxy/material/)
  - Demo reference: [https://appoxy.github.io/material/demo/](https://appoxy.github.io/material/demo/) and `/demo` in the local app.

### Components Reference & Imports

| Component              | HTML Tag                                | Import Path                                                             | Common Attributes / Slots                                                                               |
| :--------------------- | :-------------------------------------- | :---------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------ |
| **Buttons**            | `<md-button>`                           | `material/buttons/button.js`                                            | `color="filled                                                                                          | outlined                                        | tonal      | elevated                                                 | text"`, `size="extra-small | small                                         | medium | large"`, `shape="square"`, `<md-icon slot="icon">` |
| **Button Groups**      | `<md-button-group>`                     | `material/buttons/button-group.js`                                      | `connected`, `checkmark`                                                                                |
| **Split Buttons**      | `<md-split-button>`                     | `material/buttons/split-button.js`                                      | `color="filled                                                                                          | outlined"`, slot `menu`with`<md-menu-item>`     |
| **FAB**                | `<md-fab>`                              | `material/buttons/fab.js`                                               | `variant="primary                                                                                       | secondary"`, `extended`, `lowered`, slot `icon` |
| **Icon Buttons**       | `<md-icon-button>`                      | `material/buttons/icon-button.js`                                       | `color="tonal                                                                                           | filled"`, contains `<md-icon>`                  |
| **Icons**              | `<md-icon>`                             | `material/icon/icon.js`                                                 | Text content is Material Symbol ligature, e.g. `<md-icon>check</md-icon>`                               |
| **Text Fields**        | `<md-text-field>`                       | `material/text/text-field.js`                                           | `label`, `value`, `color="outlined                                                                      | filled"`, `type="text                           | email      | password                                                 | number                     | textarea"`, `error`, `error-text`, `required` |
| **Dropdown Select**    | `<md-select>`                           | `material/select/select.js`<br>`material/select/select-option.js`       | Contains `<md-select-option value="...">` with `<div slot="headline">`                                  |
| **Switches**           | `<md-switch>`                           | `material/switch/switch.js`                                             | `selected`, `icons`, `value`                                                                            |
| **Checkboxes**         | `<md-checkbox>`                         | `material/checkbox/checkbox.js`                                         | `checked`, `indeterminate`                                                                              |
| **Radio Buttons**      | `<md-radio>`                            | `material/radio/radio.js`                                               | `name`, `value`, `checked`                                                                              |
| **Sliders**            | `<md-slider>`                           | `material/slider/slider.js`                                             | `labeled`, `ticks`, `min`, `max`, `step`, `value`, `range`, `value-start`, `value-end`                  |
| **Tabs**               | `<md-tabs>`<br>`<md-tab>`               | `material/tabs/tabs.js`<br>`material/tabs/tab.js`                       | `@change`, `<md-tab type="primary                                                                       | secondary">`with`<md-icon slot="icon">`         |
| **Cards**              | `<md-card>`                             | `material/card/card.js`                                                 | `type="outlined                                                                                         | filled                                          | elevated"` |
| **Chips**              | `<md-chip-set>`<br>`<md-chip>`          | `material/chips/chip-set.js`<br>`material/chips/chip.js`                | `type="assist                                                                                           | filter                                          | input      | suggestion"`, `label`, `selected`, `avatar`, slot `icon` |
| **Badges**             | `<md-badge>`                            | `material/badge/badge.js`                                               | `value="3"`, or empty for status dot                                                                    |
| **Tooltips**           | `<md-tooltip>`                          | `material/tooltip/tooltip.js`                                           | `text="..."` (plain), or `type="rich"` with slots `headline`, `text`, `actions`                         |
| **Dialogs**            | `<md-dialog>`                           | `material/dialog/dialog.js`                                             | Slots: `headline`, `content` (form with `method="dialog"`), `actions`. Call `.show()` and `.close()`    |
| **Snackbars**          | `snack()`<br>`<md-snackbar>`            | `material/snackbar/snackbar.js`                                         | `snack('Message', { action: { label: 'Undo', onClick }, showCloseIcon: true })`                         |
| **Loading & Progress** | `<md-loading>`<br>`<md-progress>`       | `material/indicators/loading.js`<br>`material/indicators/progress.js`   | `<md-loading contained size="...">`, `<md-progress type="circular                                       | linear" indeterminate shape="wavy">`            |
| **Lists**              | `<md-list>`<br>`<md-list-item>`         | `material/list/list.js`<br>`material/list/list-item.js`                 | `headline`, `supporting-text`, slot `start`, slot `end`                                                 |
| **Search**             | `<md-search>`                           | `material/search/search.js`                                             | `@input`, `placeholder`                                                                                 |
| **Carousels**          | `<md-carousel>`<br>`<md-carousel-item>` | `material/carousel/carousel.js`<br>`material/carousel/carousel-item.js` | `layout="multi-browse"`, `indicators`, `loop`, contains `<md-carousel-item interactive headline="...">` |
| **Dividers**           | `<md-divider>`                          | `material/divider/divider.js`                                           | Clean Material surface divider line                                                                     |

---

## Built-In MCP Endpoint (`/mcp`) & OAuth 2.1

- Every app started from `flaregun-starter` exposes a Model Context Protocol (MCP) server at [`functions/mcp/index.js`](../functions/mcp/index.js) backed by [`functions/services/mcpServer.js`](../functions/services/mcpServer.js), OAuth 2.1 (`/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`, `/oauth/*`) in [`functions/services/oauthServer.js`](../functions/services/oauthServer.js) and [`functions/data/oauth.js`](../functions/data/oauth.js), and API keys in [`functions/data/apiKeys.js`](../functions/data/apiKeys.js).
- When adding new domain models or features, register corresponding MCP tools, resources, or prompts in [`functions/services/mcpTools.js`](../functions/services/mcpTools.js) and enforce write scopes (`hasApiKeyScope(c, 'write')`, which enforces scopes for both OAuth tokens and API keys) and per-user ownership checks on mutating tools.
