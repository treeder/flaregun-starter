# Flaregun Starter Kit

This is a starter kit for running a full-stack app quickly on Cloudflare without a complex framework. Pure JavaScript and standard technology to prevent lock-in.

Super lightweight, super fast, easy to understand, no magic (well, just a little). Uses [flaregun](https://github.com/treeder/flaregun) for an awesome Cloudflare experience.

Out of the box, this includes:

- database with easy migrations
- file storage
- server side rendering
- API endpoints
- queues
- scheduler
- material 3 web components
- email and passkey authentication
- built-in MCP server (`/mcp`) and scoped API keys (`/settings`)
- Progressive Web App (PWA) manifest, sized icons, service worker, and offline fallback page

It's easy to add and remove things since it's mostly just standard JavaScript.

## Getting started

You can get up and running in seconds (literally).

### Deploy to Cloudflare

Want to deploy in seconds to see it in action?

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/treeder/flaregun-starter)

### Run locally for development

Click `Use this template` button in the top right:

<img width="182" height="124" alt="image" src="https://github.com/user-attachments/assets/cc9dfd42-8add-4e7a-9ba9-38b0107d268b" />

Then clone and run your new repo:

```sh
npm start
```

Now view the demo page at http://localhost:8787.

Try making some changes and see it update in real-time!

## Database

### Schema / migrations

Define [models](https://github.com/treeder/models) as classes in the [data](./functions/data) folder (table names default to the pluralized `camelCase` of the class name, e.g. `User` -> `'users'`, `Product` -> `'products'`), then add the class to [migrations.js](./functions/data/migrations.js) to automatically keep your database schema up to date.

### Using the database

Pass your model class (e.g. `User`, `Product`) to `c.data.d1` methods — fields like dates, booleans, and JSON objects are parsed automatically:

```js
import { User } from './data/users.js'

let user = {
  name: 'John Wick',
  email: 'x@y.com',
  data: { role: 'admin', settings: { theme: 'dark', notifications: true } },
}
await c.data.d1.insert(User, user)

// partial updates — only pass the fields you want to change (no need to fetch first)
await c.data.d1.update(User, user.id, { name: 'Jim Bean' })

// JSON fields are merged atomically in SQLite via `json_patch` (RFC 7396),
// so you can update nested properties without fetching and merging manually
// (and set a key to `null` to delete it):
await c.data.d1.update(User, user.id, {
  data: { settings: { theme: 'light' } },
})

// get object
user = await c.data.d1.get(User, user.id)

// querying (`all`, or `query` alias)
let users = await c.data.d1.all(User, {
  where: { email: 'x@y.com' },
})
```

See the [D1 docs](https://github.com/treeder/flaregun/blob/main/README.md#d1-sqlite-database) in flaregun for more complex examples.

## Design & Layout

- See [DESIGN.md](./DESIGN.md) for the app's design system (Material 3 color tokens, light/dark themes, `rem` typography scale, layout shell, components, and accessibility rules). When starting a new project from this template, customize `DESIGN.md` first and sync the theme tokens.
- Edit [layout.js](./functions/layout.js) to update the page shell, header, navigation, and footer of your app.

## Progressive Web App (PWA)

Installable PWA support is configured out of the box with standard web platform files:

- [public/manifest.webmanifest](./public/manifest.webmanifest) — Web App Manifest (`standalone` display, theme/background colors, shortcuts, and `any`/`maskable` PNG icons in [public/images/icons](./public/images/icons)).
- [public/sw.js](./public/sw.js) — lightweight service worker that precaches shell assets, serves [public/offline.html](./public/offline.html) when offline, caches static assets, and bypasses dynamic API/auth endpoints (`/auth/`, `/v1/`, `/mcp`, `/signout`, `/r2/`).
- [public/js/pwa.js](./public/js/pwa.js) — registers `/sw.js` from [functions/layout.js](./functions/layout.js).

When branding your own app, replace the icons in `public/images/icons/` and update the app name and colors in `public/manifest.webmanifest`, `functions/layout.js`, and `public/offline.html`.

## Routes

This uses file based routing from [Cloudflare Pages Functions](https://developers.cloudflare.com/pages/functions/routing/), but runs on Workers because Pages Functions are deprecated.

To add a new route, just add a new file to the functions directory and that will be your route. For instance, if you add a file called `hello.js`, it will be available at
`/hello`.

For UI endpoints:

```js
import { html } from 'rend'

export async function onRequestGet(c) {
  return await c.data.rend.html({
    main: render,
  })
}

function render(d) {
  return html` <div>Hello world!</div> `
}
```

For API endpoints:

```js
export async function onRequestGet(c) {
  return Response.json({
    hello: 'world',
  })
}
```

## Scheduler

The [scheduled.js](functions/scheduled.js) file will run every minute by default (after your first deployment).

To disable scheduling, delete the scheduled.js file and remove the triggers from cloudflare.config.ts.

NOTE: There are some small gotchas here:

- This won't run any middleware, so you'll have to do any initialization you need in the scheduled function.
- To import something like a class or function in scheduled.js, it must also be used elsewhere in your app.

That's about it, otherwise, should work as is!

## Queues

The [queue.js](functions/queue.js) file will run whenever you post a message to the queue.

To post a message:

```js
await c.env.QUEUE.send({ message: 'Hello, world!' })
```

Your queue.js handler will get the message shortly.

To delay the message:

```js
await c.env.QUEUE.send({ message: 'Hello, world!' }, { delaySeconds: 60 })
```

That will delay the message for 60 seconds.

## Email & Authentication

Email magic-link verification and transactional messages use **Cloudflare Email Service** (`bindings.sendEmail()` on `c.env.EMAIL`) wrapped by `CloudflareMailer` in [functions/services/mailer.js](functions/services/mailer.js) whenever the `EMAIL_FROM` environment variable is set (e.g. `EMAIL_FROM="My App <noreply@updates.example.com>"`).

- **When `EMAIL_FROM` is not set**: `c.data.mailer` falls back to `ConsoleMailer` and logs emails to the console.
- **When `EMAIL_FROM` is set**: `c.data.mailer` uses `CloudflareMailer` to send emails via `c.env.EMAIL`.
- **Local development (`npm start`)**: `/auth/email/start` includes a convenience verification link in `dev` mode so you can sign in immediately on `localhost`, while `preview` and `prod` never expose verification links in API responses.

Set `EMAIL_FROM` via Worker secrets (`npx cf workers secrets update EMAIL_FROM --text "My App <noreply@example.com>"`), Cloudflare Workers Builds environment variables, or `.env` / `.dev.vars` locally.

## MCP Server (AI Agent Ready)

Every app comes with a built-in [Model Context Protocol (MCP)](https://modelcontextprotocol.io/) endpoint at `/mcp` (supporting Streamable HTTP) plus SHA-256 hashed API key management in `/settings` (`/v1/apiKeys`).

Add or customize your app's MCP tools, resources, and prompts in [functions/services/mcpTools.js](functions/services/mcpTools.js). See [docs/mcp.md](docs/mcp.md) for client configuration and examples.

## Testing

This is configured to do some basic API testing with [testkit](https://github.com/treeder/testkit). See [tests/tests.js](tests/tests.js) for more details. Run tests with `npm run testkit` and you can add that to your CI.

## Deploying

Just one command or setup auto deploy and you're live!

### Manual deploy

To deploy to production:

```sh
npm run deploy
```

To create or update a preview for your current branch:

```sh
npm run preview
```

Previews give each branch an isolated, production-like environment with its own URL, variables, and preview-safe bindings configured for previews (`ctx.isPreview`) in `cloudflare.config.ts`.

### Auto deploy

Connect your Git repository in the Cloudflare Dashboard with [Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/):

- Production branch (`main`): deploys automatically on push with production settings.
- Other branches and pull requests: automatically build and deploy to isolated [Worker Previews](https://developers.cloudflare.com/workers/previews/).

Set build command to:

```sh
npm run build
```

Set deploy command to:

```sh
npm run deploy
```
