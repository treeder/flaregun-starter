import { html, stringifyAttribute } from 'rend'

export async function onRequestGet(c) {
  if (!c.data.user) {
    const url = new URL(c.request.url)
    const redirectPath = `${url.pathname}${url.search}`
    const location = url.search
      ? `/signin?redirect=${encodeURIComponent(redirectPath)}`
      : `/signin?redirect=${redirectPath}`
    return new Response(null, {
      status: 302,
      headers: {
        Location: location,
      },
    })
  }

  return await c.data.rend.html({
    title: 'Flags',
    main: render,
  })
}

function render(d) {
  return html`
    <script type="module">
      import '/components/flags-page.js'
    </script>

    <div class="page-container flex col aic jcc mt20">
      <flags-page user="${stringifyAttribute(d.user)}"></flags-page>
    </div>
  `
}
