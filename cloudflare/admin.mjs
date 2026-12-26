import { isAdmin, adminUrl } from './access.mjs'
import { adminPage } from './adminPage.mjs'
import { origin } from './site.mjs'

const headers = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'Referrer-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy':
    "default-src 'none'; connect-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
}
const fail = (status) => Response.json({ error: 'Administrator access unavailable.' }, { status, headers })

// A single-use ticket crosses origins in a top-level form POST. The Access
// assertion, editor cookie and ticket never enter a URL or browser storage.
function openLibrary(grant) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(grant)) return fail(503)
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta name="color-scheme" content="light dark"><title>My Projects · SM Board</title>
    <form method="post" action="${origin}/api/private/access">
      <input type="hidden" name="grant" value="${grant}">
      <button type="submit">Open My Projects</button>
    </form><script>document.forms[0].submit()</script></html>`,
    {
      headers: {
        ...headers,
        'Content-Type': 'text/html; charset=utf-8',
        'Referrer-Policy': 'origin',
        'Content-Security-Policy':
          "default-src 'none'; script-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action " +
          origin,
      },
    },
  )
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const path = url.pathname
    if (url.origin !== adminUrl(env) || url.search || !['/', '/users', '/library', '/logout'].includes(path))
      return fail(404)
    if (!(await isAdmin(request, env))) return fail(403)
    const { method } = request
    if (path === '/' && method === 'GET')
      return new Response(adminPage, { headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } })
    const users = path === '/users'
    const library = path === '/library'
    if (
      users
        ? !['GET', 'POST'].includes(method)
        : !((library && method === 'GET') || (path === '/logout' && method === 'POST'))
    )
      return fail(405)
    if (
      (users && request.headers.get('X-SM-Board') !== '1') ||
      (method === 'POST' && request.headers.get('Origin') !== url.origin) ||
      (!library &&
        request.headers.has('Sec-Fetch-Site') &&
        request.headers.get('Sec-Fetch-Site') !== 'same-origin')
    )
      return fail(403)
    try {
      // The editor verifies the exact same assertion again. No Access cookies
      // or browser-supplied owner identifiers are forwarded.
      const result = await env.BOARD.fetch(origin + '/api/private/admin' + path, {
        method: users ? method : 'POST',
        redirect: 'manual',
        headers: {
          'X-SM-Board': '1',
          'Cf-Access-Jwt-Assertion': request.headers.get('Cf-Access-Jwt-Assertion'),
          'Content-Type': request.headers.get('Content-Type') || 'application/json',
        },
        body: users && method === 'POST' ? request.body : null,
      })
      if (!users) {
        if (!result.ok) return fail(result.status)
        if (library) return openLibrary((await result.json()).grant)
        return new Response(null, {
          status: 303,
          headers: { ...headers, Location: '/cdn-cgi/access/logout' },
        })
      }
      return new Response(result.body, {
        status: result.status,
        headers: { ...headers, 'Content-Type': 'application/json' },
      })
    } catch {
      return fail(503)
    }
  },
}
