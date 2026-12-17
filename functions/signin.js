import { html, stringifyAttribute } from 'rend'
import { escapeHtml } from './utils.js'

export async function onRequestGet(c) {
  let afterLoginHref = '/'
  if (c.request) {
    try {
      const url = new URL(c.request.url)
      const redirect = url.searchParams.get('redirect')
      if (redirect && redirect.startsWith('/') && !redirect.startsWith('//') && !redirect.startsWith('/\\')) {
        afterLoginHref = escapeHtml(redirect)
      }
    } catch (e) {}
  }

  return await c.data.rend.html({
    title: 'Sign In',
    main: render,
    afterLoginHref,
  })
}

function render(d) {
  const href = d.afterLoginHref || '/'
  return html`
    <script type="module">
      import '/components/sign-in.js'
    </script>

    <div class="page-container flex col aic jcc mt40">
      <h1 class="headline-medium mb24" style="margin-block-start: 0;">Sign In</h1>
      ${
        d.user
          ? html`<sign-in baseURL="/auth" afterLoginHref="${href}" user="${stringifyAttribute(d.user)}"></sign-in>`
          : html`<sign-in baseURL="/auth" afterLoginHref="${href}"></sign-in>`
      }
    </div>
  `
}
