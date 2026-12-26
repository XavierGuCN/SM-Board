import { createRemoteJWKSet, jwtVerify } from 'jose'
import { origin } from './site.mjs'
import { handlePrivate } from './privateApi.mjs'
import { handleShare } from './shares.mjs'

const issuer = 'https://token.actions.githubusercontent.com'
const endpoint = origin + '/__publish'
const repository = 'XavierGuCN/SM-Board'
const ref = 'refs/heads/main'
const releaseKey = 'production'
const maxBytes = 8 * 1024 * 1024
const response = (status) => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } })

async function verifyPublisher(request, jwks) {
  const bearer = request.headers.get('Authorization')
  if (!bearer?.startsWith('Bearer ') || bearer.length > 16384) return null
  const { payload } = await jwtVerify(bearer.slice(7), jwks, {
    issuer,
    algorithms: ['RS256'],
    requiredClaims: ['exp', 'iat', 'aud', 'nbf'],
    maxTokenAge: '10m',
    clockTolerance: 5,
  })
  if (
    payload.repository !== repository ||
    payload.repository_id !== '1500906686' ||
    payload.repository_owner_id !== '82085359' ||
    payload.event_name !== 'push' ||
    payload.ref !== ref ||
    payload.workflow_ref !== repository + '/.github/workflows/pages.yml@' + ref ||
    (payload.job_workflow_ref && payload.job_workflow_ref !== payload.workflow_ref) ||
    payload.workflow_sha !== payload.sha ||
    !/^[0-9a-f]{40}$/.test(payload.sha) ||
    !Number.isSafeInteger(Number(payload.run_number)) ||
    Number(payload.run_number) < 1
  )
    return null
  return payload
}

async function publish(request, releases, jwks) {
  let token
  try {
    token = await verifyPublisher(request, jwks)
  } catch (err) {
    if (err instanceof TypeError || err.code === 'ERR_JWKS_TIMEOUT') return response(503)
    return response(401)
  }
  if (!token) return response(403)
  if (request.headers.get('Content-Type') !== 'application/octet-stream') return response(415)
  const length = Number(request.headers.get('Content-Length'))
  if (!Number.isSafeInteger(length) || length < 12 || length > maxBytes) return response(413)
  // GitHub signs the intended audience, including a digest specific to this build.
  const bundle = await request.arrayBuffer()
  if (bundle.byteLength !== length) return response(400)
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bundle))
  const hex = Array.from(digest, (v) => v.toString(16).padStart(2, '0')).join('')
  if (token.aud !== endpoint + '#sha256=' + hex) return response(403)

  const data = new DataView(bundle)
  const split = 4 + data.getUint32(0)
  if (split <= 4 || split + 4 > length || data.getUint32(split) !== 0x504b0304) return response(400)
  const prefix = new TextDecoder().decode(new Uint8Array(bundle, 4, Math.min(2048, split - 4)))
  if (!prefix.toLowerCase().startsWith('<!doctype html>') || !prefix.includes('<title>SM Board'))
    return response(400)

  const { metadata: previous } = await releases.getWithMetadata(releaseKey, 'arrayBuffer')
  const run = Number(token.run_number)
  if (previous && previous.run > run) return response(409)
  if (previous?.run === run && previous.commit !== token.sha) return response(409)
  if (previous?.commit !== token.sha || previous.run !== run) {
    // One KV write atomically replaces the HTML, source archive and revision.
    await releases.put(releaseKey, bundle, { metadata: { commit: token.sha, run } })
  }
  return Response.json({ commit: token.sha }, { headers: { 'Cache-Control': 'no-store' } })
}

const paths = new Set(['/', '/index.html', '/version.json', '/SM-Board-source.zip'])
async function serve(request, env, path) {
  const entry = await env.RELEASES.getWithMetadata(releaseKey, 'arrayBuffer')
  if (!entry.value || !entry.metadata?.commit) return env.ASSETS.fetch(request)
  const {
    value,
    metadata: { commit },
  } = entry
  const split = new DataView(value).getUint32(0) + 4
  const headers = new Headers({
    'Cache-Control': 'no-cache',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    ETag: '"' + commit + '"',
  })
  if (request.headers.get('If-None-Match') === headers.get('ETag'))
    return new Response(null, { status: 304, headers })
  let body
  if (path === '/version.json') {
    headers.set('Content-Type', 'application/json')
    body = JSON.stringify({ commit }) + '\n'
  } else if (path === '/SM-Board-source.zip') {
    headers.set('Content-Type', 'application/zip')
    headers.set('Content-Disposition', 'attachment; filename="SM-Board-source.zip"')
    body = new Uint8Array(value, split)
  } else {
    headers.set('Content-Type', 'text/html; charset=utf-8')
    body = new Uint8Array(value, 4, split - 4)
  }
  return new Response(request.method === 'HEAD' ? null : body, { headers })
}

export function createHandler(jwks) {
  return async (request, env, ctx) => {
    const url = new URL(request.url)
    if (url.pathname.startsWith('/api/private/')) return handlePrivate(request, env, ctx)
    if (url.pathname === '/api/shares' || url.pathname.startsWith('/api/shares/')) {
      try {
        return await handleShare(request, env, ctx)
      } catch {
        return response(503)
      }
    }
    if (url.pathname === '/__publish') {
      if (url.origin !== origin || request.method !== 'POST') return response(404)
      try {
        return await publish(request, env.RELEASES, jwks)
      } catch {
        return response(503)
      }
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') return response(405)
    const copy = (url.pathname === '/' || url.pathname === '/index.html') && url.searchParams.has('copy')
    if (url.pathname.startsWith('/s/') || copy) {
      // Only the application shell is public. Never put project data into
      // the release KV, a rendered HTML response, or an HTTP cache.
      const root = new Request(new URL('/', url))
      let shell
      try {
        shell = await serve(root, env, '/')
      } catch {
        shell = await env.ASSETS.fetch(root)
      }
      // An old release can still be cached by KV during rollout or returned
      // by ASSETS during an outage. It would mount the main draft on these URLs.
      const bytes = await shell.arrayBuffer()
      const prefix = new TextDecoder().decode(bytes.slice(0, 2048))
      const ready = shell.ok && prefix.includes('name="sm-board-viewer" content="v1"')
      const body = ready ? bytes : 'SM Board is temporarily unavailable. Please reload in a minute.'
      const result = new Response(request.method === 'HEAD' ? null : body, {
        status: ready ? 200 : 503,
        headers: ready
          ? { 'Content-Type': 'text/html; charset=utf-8' }
          : { 'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': '60' },
      })
      result.headers.set('X-Content-Type-Options', 'nosniff')
      result.headers.set('Cache-Control', 'private, no-store')
      result.headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive')
      result.headers.set('Referrer-Policy', 'no-referrer')
      if (copy) result.headers.set('Content-Security-Policy', "frame-ancestors 'none'; base-uri 'none'")
      else
        result.headers.set(
          'Content-Security-Policy',
          "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        )
      return result
    }
    if (!paths.has(url.pathname)) return response(404)
    let page
    try {
      page = await serve(request, env, url.pathname)
    } catch {
      page = await env.ASSETS.fetch(request)
    }
    if (url.pathname !== '/' && url.pathname !== '/index.html') return page
    const result = new Response(page.body, page)
    result.headers.set('Content-Security-Policy', "frame-ancestors 'none'; base-uri 'none'")
    result.headers.set('Referrer-Policy', 'no-referrer')
    return result
  }
}

export default { fetch: createHandler(createRemoteJWKSet(new URL(issuer + '/.well-known/jwks'))) }
