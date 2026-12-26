import { isAdmin, adminUrl } from './access.mjs'
import { adminPage } from './adminPage.mjs'
import { origin } from './site.mjs'

const headers = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy':
    "default-src 'none'; connect-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
}
const fail = (status) => Response.json({ error: 'Administrator access unavailable.' }, { status, headers })

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (url.origin !== adminUrl(env) || url.search || !['/', '/users'].includes(url.pathname))
      return fail(404)
    if (!(await isAdmin(request, env))) return fail(403)
    const { method } = request
    if (url.pathname === '/' && method === 'GET')
      return new Response(adminPage, { headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } })
    if (url.pathname !== '/users' || !['GET', 'POST'].includes(method)) return fail(405)
    if (
      request.headers.get('X-SM-Board') !== '1' ||
      (method === 'POST' && request.headers.get('Origin') !== url.origin) ||
      (request.headers.has('Sec-Fetch-Site') && request.headers.get('Sec-Fetch-Site') !== 'same-origin')
    )
      return fail(403)
    try {
      // Only forward the verified assertion and this request's body. The editor
      // API independently checks the token and never receives Access cookies.
      const result = await env.BOARD.fetch(origin + '/api/private/admin/users', {
        method,
        redirect: 'manual',
        headers: {
          'X-SM-Board': '1',
          'Cf-Access-Jwt-Assertion': request.headers.get('Cf-Access-Jwt-Assertion'),
          'Content-Type': request.headers.get('Content-Type') || 'application/json',
        },
        body: method === 'POST' ? request.body : null,
      })
      return new Response(result.body, {
        status: result.status,
        headers: { ...headers, 'Content-Type': 'application/json' },
      })
    } catch {
      return fail(503)
    }
  },
}
