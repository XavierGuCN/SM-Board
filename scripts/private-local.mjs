// Temporary Access issuer for offline tests only. The real verifier checks
// the audience, signature, timestamps, issuer and email on BOTH Workers.
import { SignJWT, generateKeyPair, exportJWK } from 'jose'
import { Miniflare, convertV4MiniflareOptions } from 'miniflare'
import { localWorker } from './share-local.mjs'

export async function privateWorker(config = {}) {
  const adminOrigin = 'https://admin.example.test'
  const domain = 'issuer.cloudflareaccess.com'
  const issuer = 'https://' + domain
  const access = {
    PRIVATE_ADMIN_ORIGIN: adminOrigin,
    ACCESS_TEAM_DOMAIN: domain,
    ACCESS_ADMIN_EMAIL: 'admin@example.test',
    ACCESS_AUD: 'private-app',
  }
  const { publicKey, privateKey } = await generateKeyPair('RS256')
  const jwk = { ...(await exportJWK(publicKey)), kid: 'test', alg: 'RS256' }
  const sign = (overrides = {}) =>
    new SignJWT({
      iss: issuer,
      sub: 'owner',
      email: access.ACCESS_ADMIN_EMAIL,
      aud: access.ACCESS_AUD,
      type: 'app',
      exp: Math.floor(Date.now() / 1000) + 600,
      ...overrides,
    })
      .setIssuedAt()
      .setProtectedHeader({ alg: 'RS256', kid: 'test' })
      .sign(privateKey)
  const proof = await sign()
  const certs = async (req) =>
    req.url === issuer + '/cdn-cgi/access/certs'
      ? Response.json({ keys: [jwk] })
      : new Response(null, { status: 403 })
  const worker = await localWorker({ ...access, PRIVATE_ENABLED: 'true', ...config }, 0, certs)
  const base = String(await worker.ready)
  const admin = new Miniflare(
    convertV4MiniflareOptions({
      host: '127.0.0.1',
      port: 0,
      cf: false,
      modules: true,
      scriptPath: '.edge/admin/worker.js',
      compatibilityDate: '2026-12-17',
      bindings: access,
      outboundService: certs,
      serviceBindings: {
        BOARD: async (req) => {
          const res = await fetch(new URL(new URL(req.url).pathname, base), {
            method: req.method,
            headers: req.headers,
            body: req.method === 'POST' ? await req.text() : undefined,
          })
          return new Response(await res.text(), { status: res.status, headers: res.headers })
        },
      },
    }),
  )
  const dispatch = (path, method = 'GET', body, assertion = proof) =>
    admin.dispatchFetch(adminOrigin + path, {
      method,
      headers: {
        'X-SM-Board': '1',
        'Content-Type': 'application/json',
        'Cf-Access-Jwt-Assertion': assertion,
        Origin: adminOrigin,
      },
      body,
    })
  const manage = (action, assertion = proof) =>
    dispatch('/users', action ? 'POST' : 'GET', action ? JSON.stringify(action) : undefined, assertion)
  const dispose = () => Promise.all([worker.dispose(), admin.dispose()])
  return { worker, admin, sign, proof, base, manage, dispatch, dispose }
}
