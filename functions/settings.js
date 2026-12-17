import { html, stringifyAttribute } from 'rend'

export async function onRequestGet(c) {
  if (!c.data.user) {
    return new Response(null, {
      status: 302,
      headers: {
        Location: '/signin?redirect=/settings',
      },
    })
  }

  return await c.data.rend.html({
    title: 'Settings',
    main: render,
  })
}

function render(d) {
  return html`
    <script type="module">
      import '/components/settings-page.js'
    </script>

    <div class="page-container flex col aic jcc mt20">
      <settings-page user="${stringifyAttribute(d.user)}"></settings-page>
    </div>
  `
}
