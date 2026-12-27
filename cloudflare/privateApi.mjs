import { adminUrl, verifiedAdmin } from './access.mjs'
import { coordinator, trustedHost } from './shares.mjs'

const headers = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Referrer-Policy': 'no-referrer',
}
const cookie = '__Host-smb-private'
const projectLimit = 8 * 1024 * 1024
const utf8 = new TextEncoder()
const reply = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...headers, ...extra } })
const fail = (status, retry) =>
  reply({ error: status }, status, retry ? { 'Retry-After': String(retry) } : {})
const setCookie = (value, seconds) => ({
  'Set-Cookie': cookie + '=' + value + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' + seconds,
})
async function hash(raw) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', utf8.encode(raw)))
  return Array.from(digest, (v) => v.toString(16).padStart(2, '0')).join('')
}
const secret = () =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')

const jsonType = /^application\/json(?:\s*;\s*charset=utf-8)?$/i
const formType = /^application\/x-www-form-urlencoded(?:\s*;\s*charset=utf-8)?$/i
async function body(request, max, type = jsonType) {
  if (!type.test(request.headers.get('Content-Type') || '') || request.headers.has('Content-Encoding'))
    throw 415
  if (!request.body) throw 400
  if (Number(request.headers.get('Content-Length')) > max) throw 413
  const reader = request.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let result = ''
  let used = 0
  while (true) {
    const { value, done } = await reader.read()
    if (done) return result + decoder.decode()
    used += value.byteLength
    if (used > max) {
      await reader.cancel().catch(() => {})
      throw 413
    }
    result += decoder.decode(value, { stream: true })
  }
}

async function sessionDigest(request) {
  const rawCookie = (request.headers.get('Cookie') || '')
    .split(';')
    .map((s) => s.trim())
    .find((s) => s.startsWith(cookie + '='))
    ?.slice(cookie.length + 1)
  return /^[A-Za-z0-9_-]{43}$/.test(rawCookie || '') ? await hash('session:' + rawCookie) : null
}

// The only cross-origin endpoint. No CORS, redirects to user-supplied URLs,
// bearer assertions, or reusable credentials are accepted from the form.
async function redeemAccess(request, env, ctx) {
  const admin = adminUrl(env)
  if (!admin || request.headers.get('Origin') !== admin) return fail(403)
  if (request.method !== 'POST') return fail(405)
  const mode = request.headers.get('Sec-Fetch-Mode')
  if (mode && mode !== 'navigate') return fail(403)
  const match = /^grant=([A-Za-z0-9_-]{43})$/.exec(await body(request, 128, formType))
  if (!match) return fail(400)
  const value = secret()
  const result = await coordinator(ctx).privateAccess({
    op: 'redeem',
    grant: await hash('grant:' + match[1]),
    token: await hash('session:' + value),
    previous: await sessionDigest(request),
  })
  if (result.status !== 200)
    return new Response(
      `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="color-scheme" content="light dark"><title>Sign in · SM Board</title>
      <p>This sign-in has expired. <a href="${admin}/library">Sign in again</a></p></html>`,
      {
        status: result.status,
        headers: {
          ...headers,
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
        },
      },
    )
  return new Response(null, {
    status: 303,
    headers: {
      ...headers,
      ...setCookie(value, Math.max(0, Math.floor((result.expiresAt - Date.now()) / 1000))),
      Location: '/#my-projects',
    },
  })
}

async function adminAccess(request, ctx, identity, logout) {
  if (request.method !== 'POST') return fail(405)
  const subject = await hash(JSON.stringify([identity.iss, identity.sub]))
  const accessSession = await hash(
    'access:' + (identity.identity_nonce || request.headers.get('Cf-Access-Jwt-Assertion')),
  )
  const api = coordinator(ctx)
  if (logout) {
    const { status } = await api.privateAccess({ op: 'revoke', subject, accessSession })
    return status === 200 ? reply({ ok: true }) : fail(status)
  }
  const grant = secret()
  const { status } = await api.privateAccess({
    op: 'issue',
    subject,
    accessSession,
    expiresAt: identity.exp * 1000,
    grant: await hash('grant:' + grant),
  })
  return status === 200 ? reply({ grant }) : fail(status)
}

async function invoke(request, env, ctx) {
  const url = new URL(request.url)
  if (!trustedHost(url, env) || url.search || env.PRIVATE_ENABLED !== 'true') return fail(404)
  if (url.pathname === '/api/private/access') {
    if (!env.PRIVATE_BUCKET) return fail(503)
    return redeemAccess(request, env, ctx)
  }
  // Require an explicit same-origin request, including for login and logout.
  // No credentialed CORS or form navigation is supported on these routes.
  const site = request.headers.get('Sec-Fetch-Site')
  const origin = request.headers.get('Origin')
  if (
    request.headers.get('X-SM-Board') !== '1' ||
    (site && site !== 'same-origin') ||
    (origin && origin !== url.origin)
  )
    return fail(403)
  if (!env.PRIVATE_BUCKET) return fail(503)
  if (url.pathname.startsWith('/api/private/admin/')) {
    const identity = await verifiedAdmin(request, env)
    if (!identity) return fail(403)
    if (url.pathname === '/api/private/admin/library' || url.pathname === '/api/private/admin/logout')
      return adminAccess(request, ctx, identity, url.pathname.endsWith('/logout'))
    if (url.pathname !== '/api/private/admin/users') return fail(404)
    if (!['GET', 'POST'].includes(request.method)) return fail(405)
    const input = request.method === 'POST' ? JSON.parse(await body(request, 2048)) : { op: 'list' }
    if (!input || !['list', 'create', 'disable', 'enable', 'reset'].includes(input.op)) return fail(400)
    if (!['list', 'create'].includes(input.op) && !/^[0-9a-f-]{36}$/.test(input.id || '')) return fail(400)
    const { status, ...result } = await coordinator(ctx).privateAdmin(input)
    return reply(result, status)
  }
  const match = /^\/api\/private\/(session|login|logout|projects)(?:\/([a-f0-9-]{36}))?$/.exec(url.pathname)
  if (!match || (match[2] && match[1] !== 'projects')) return fail(404)
  const [, path, id] = match
  const method = request.method
  const token = await sessionDigest(request)
  const api = coordinator(ctx)
  const admin = adminUrl(env)
  if (path === 'login' && method === 'POST') {
    const credentials = JSON.parse(await body(request, 2048))
    const rateKey = await hash('private-ip:' + (request.headers.get('CF-Connecting-IP') || 'unknown'))
    const value = secret()
    const { status, retryAfter, ...details } = await api.privateSession({
      op: 'login',
      username: credentials?.username,
      password: credentials?.password,
      previous: token,
      token: await hash('session:' + value),
      rateKey,
    })
    if (status !== 200) return fail(status, retryAfter)
    return reply(
      { authenticated: true, ...details, adminUrl: admin },
      200,
      setCookie(value, Math.floor((details.expiresAt - Date.now()) / 1000)),
    )
  }
  const { status: authStatus, ...session } = token
    ? await api.privateSession({ op: 'check', token })
    : { status: 401 }
  if (path === 'session' && method === 'GET')
    return reply({ authenticated: authStatus === 200, ...session, adminUrl: admin })
  if (authStatus !== 200 || request.headers.get('X-SM-User') !== session.userId) return fail(401)
  if (path === 'logout' && method === 'POST') {
    await api.privateSession({ op: 'logout', token, userId: session.userId })
    return reply({ ok: true }, 200, setCookie('', 0))
  }
  if (path !== 'projects') return fail(405)
  const revision = Number(/^"([1-9][0-9]{0,14})"$/.exec(request.headers.get('If-Match'))?.[1]) || undefined
  if (id && !revision && (method !== 'GET' || request.headers.has('If-Match'))) return fail(428)
  const action = { id, revision, owner: session.userId, token }
  if (method === 'GET') action.op = id ? 'read' : 'list'
  else if (id && method === 'PATCH') {
    const change = JSON.parse(await body(request, 2048))
    if (!['rename', 'trash', 'restore'].includes(change?.op)) return fail(400)
    action.op = change.op
    if (change.op === 'rename') action.name = change.name
  } else if ((!id && method === 'POST') || (id && method === 'PUT')) {
    if (id && request.headers.has('X-SM-Rename')) {
      try {
        action.renameTo = decodeURIComponent(request.headers.get('X-SM-Rename'))
      } catch {
        return fail(400)
      }
    }
    action.raw = await body(request, projectLimit)
    action.op = id ? 'update' : 'create'
  } else return fail(405)
  const { status, bytes, retryAfter, ...result } = await api.privateProject(action)
  if (status !== 200) return fail(status, retryAfter)
  if (action.op === 'read')
    return new Response(bytes, {
      encodeBody: 'manual',
      headers: { ...headers, 'Content-Encoding': 'gzip', ETag: '"' + result.revision + '"' },
    })
  return reply(result)
}
export async function handlePrivate(request, env, ctx) {
  try {
    return await invoke(request, env, ctx)
  } catch (error) {
    if (error === 400 || error === 413 || error === 415) return fail(error)
    if (error instanceof SyntaxError) return fail(400)
    return fail(503)
  }
}
