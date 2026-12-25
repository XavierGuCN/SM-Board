import { validateProject } from './validate-project.mjs'
import { origin } from './site.mjs'

const days = [1, 7, 30, 90]
const headers = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Referrer-Policy': 'no-referrer',
}
const json = (data, status = 200, extra = {}) =>
  Response.json(data, { status, headers: { ...headers, ...extra } })
const problem = (status, retry) =>
  json({ error: status }, status, retry ? { 'Retry-After': String(Math.max(1, Math.ceil(retry))) } : {})
const enabled = (value, fallback = true) => (value === undefined ? fallback : String(value) === 'true')
const utf8 = new TextEncoder()
const digest = async (value) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', utf8.encode(value))), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')
const random = (length) =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(length))))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')

async function rateKey(env, ip) {
  if (!env.TURNSTILE_SECRET_KEY) return digest('ip:' + ip)
  const key = await crypto.subtle.importKey(
    'raw',
    utf8.encode(env.TURNSTILE_SECRET_KEY),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const bytes = await crypto.subtle.sign('HMAC', key, utf8.encode('share-ip:' + ip))
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
}

export function coordinator(ctx) {
  return ctx.exports.ShareCoordinator.getByName('sharing-v1')
}

export function sharingEnabled(env) {
  return enabled(env.SHARING_ENABLED, false)
}

// An encoded request is never accepted. Count the streamed bytes even on
// chunked uploads, before buffering, decoding, parsing or decompressing.
async function readProject(request, max) {
  const size = request.headers.get('content-length')
  if (size !== null && (!/^\d+$/.test(size) || Number(size) > max)) return 413
  if (!request.body) return 422
  const reader = request.body.getReader()
  const data = new Uint8Array(max)
  let used = 0
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    if (used + value.byteLength > max) {
      await reader.cancel().catch(() => {})
      return 413
    }
    data.set(value, used)
    used += value.byteLength
  }
  try {
    const raw = new TextDecoder('utf-8', { fatal: true }).decode(data.subarray(0, used))
    const canonical = utf8.encode(validateProject(raw))
    return canonical.byteLength <= max ? canonical : 413
  } catch {
    return 422
  }
}

async function challenge(request, env, ip) {
  const token = request.headers.get('X-Turnstile-Token')
  if (!token || token.length > 2048 || !env.TURNSTILE_SECRET_KEY) return false
  const form = new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY, response: token, remoteip: ip })
  const result = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: form,
    redirect: 'manual',
    signal: AbortSignal.timeout(8000),
  })
  if (!result.ok) return false
  const answer = await result.json()
  const age = Date.now() - Date.parse(answer.challenge_ts)
  return (
    answer.success === true &&
    answer.hostname === new URL(request.url).hostname &&
    answer.action === 'create_share' &&
    age >= -30000 &&
    age < 300000
  )
}

function operation(path, method) {
  if (path === '/api/shares/config' && method === 'GET') return 'config'
  if (path === '/api/shares' && method === 'POST') return 'create'
  if (path.endsWith('/status')) return method === 'GET' ? 'status' : null
  return { GET: 'view', PUT: 'update', PATCH: 'renew', DELETE: 'revoke' }[method]
}

export function trustedHost(url, env) {
  const host = env.SHARE_HOSTNAME || new URL(origin).hostname
  if (url.hostname !== host) return false
  return url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(host))
}

export async function handleShare(request, env, ctx) {
  const url = new URL(request.url)
  if (!trustedHost(url, env)) return problem(404)
  if (request.headers.has('Origin') && request.headers.get('Origin') !== url.origin) return problem(403)
  if (request.headers.get('Sec-Fetch-Site') === 'cross-site') return problem(403)
  if (url.pathname === '/api/shares/metrics' && request.method === 'GET') {
    const key = env.SHARE_ADMIN_TOKEN
    const provided = request.headers.get('Authorization') || ''
    if (
      !key ||
      key.length < 32 ||
      provided.length > 512 ||
      (await digest(provided)) !== (await digest('Bearer ' + key))
    )
      return problem(404)
    return json(await coordinator(ctx).metrics())
  }
  if (!sharingEnabled(env)) return problem(503)
  const match = /^\/api\/shares(?:\/(config|[A-Za-z0-9_-]{22})(\/status)?)?$/.exec(url.pathname)
  if (!match || url.search || (match[1] === 'config' && match[2])) return problem(404)
  const op = operation(url.pathname, request.method)
  if (!op || (op !== 'create' && op !== 'config' && (!match[1] || match[1] === 'config'))) return problem(405)
  const create = enabled(env.SHARE_CREATE_ENABLED) && !!env.TURNSTILE_SITE_KEY && !!env.TURNSTILE_SECRET_KEY
  const update = enabled(env.SHARE_UPDATE_ENABLED)
  if (
    (op === 'view' && !enabled(env.SHARE_VIEW_ENABLED)) ||
    (op === 'create' && !create) ||
    ((op === 'update' || op === 'renew') && !update)
  )
    return problem(503)
  const limit = Number(env.MAX_PROJECT_SIZE ?? 1048576)
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 16 * 1024 ** 2) return problem(503)
  const defaultDays = Number(env.DEFAULT_EXPIRATION_DAYS ?? 30)
  // Never accept X-Forwarded-For from a client. Missing addresses share one
  // bucket rather than bypassing throttling. Only a keyed digest reaches SQL.
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown'
  const ipKey = await rateKey(env, ip)
  const stub = coordinator(ctx)
  const id = op === 'create' ? random(16) : match[1]
  const supplied = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.get('Authorization') || '')?.[1]
  const secret = op === 'create' ? random(32) : supplied
  const hash = secret && op !== 'view' ? await digest(id + ':' + secret) : null
  const revision = Number(/^"([1-9]\d{0,14})"$/.exec(request.headers.get('If-Match') || '')?.[1]) || 0
  const input = { op, id, digest: hash, revision }
  const gate = await stub.gate({ ...input, ip: ipKey })
  if (gate.status !== 200) return problem(gate.status, gate.retryAfter)
  const invalid = async (code) => {
    const report = await stub.gate({ op: 'invalid', ip: ipKey })
    return report.status === 429 ? problem(429, report.retryAfter) : problem(code)
  }
  if (op === 'config')
    return json({
      maxBytes: limit,
      defaultDays: days.includes(defaultDays) ? defaultDays : 30,
      create: create && !gate.paused,
      update,
      siteKey: create && !gate.paused ? env.TURNSTILE_SITE_KEY : null,
    })
  if (['revoke', 'update', 'renew', 'status'].includes(op) && !supplied) return invalid(403)
  if (['revoke', 'update', 'renew'].includes(op) && !revision) return invalid(428)
  if (op === 'create' || op === 'renew') {
    input.days = Number(request.headers.get('X-Share-Days') ?? defaultDays)
    if (!days.includes(input.days)) return invalid(400)
  }
  if (op === 'create' || op === 'update') {
    if (
      !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('Content-Type') || '') ||
      request.headers.has('Content-Encoding')
    )
      return invalid(415)
    if (Number(request.headers.get('content-length')) > limit) return invalid(413)
    if (op === 'create' && !(await challenge(request, env, ip))) return invalid(403)
    const data = await readProject(request, limit)
    if (typeof data === 'number') return invalid(data)
    const stream = new Response(data).body.pipeThrough(new CompressionStream('gzip'))
    input.bytes = new Uint8Array(await new Response(stream).arrayBuffer())
  }
  const result = await stub.execute(input)
  if (result.status !== 200) return problem(result.status, result.retryAfter)
  if (op === 'revoke') return json({ revoked: true })
  const { revision: version, updatedAt, expiresAt } = result
  if (op === 'view') {
    if (expiresAt <= Date.now()) return problem(410)
    return new Response(result.bytes, {
      encodeBody: 'manual',
      headers: {
        ...headers,
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Encoding': 'gzip',
        'X-Share-Expires': String(expiresAt),
      },
    })
  }
  return json({ id, revision: version, updatedAt, expiresAt, ...(op === 'create' && { token: secret }) })
}
