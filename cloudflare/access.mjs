import { createRemoteJWKSet, jwtVerify } from 'jose'

let keys, lastIssuer
export function adminUrl(env) {
  const url = env.PRIVATE_ADMIN_ORIGIN
  return /^https:\/\/[a-z0-9.-]+$/.test(url || '') &&
    /^[a-z0-9-]+\.cloudflareaccess\.com$/.test(env.ACCESS_TEAM_DOMAIN || '') &&
    env.ACCESS_AUD &&
    env.ACCESS_ADMIN_EMAIL
    ? url
    : null
}

// Verify the administrator's actual Access assertion on both services.
// Trust neither the email header nor a browser session from the editor.
export async function verifiedAdmin(request, env) {
  const jwt = request.headers.get('Cf-Access-Jwt-Assertion')
  if (!adminUrl(env) || !jwt || jwt.length > 16384) return null
  const issuer = 'https://' + env.ACCESS_TEAM_DOMAIN
  if (lastIssuer !== issuer) {
    keys = createRemoteJWKSet(new URL(issuer + '/cdn-cgi/access/certs'))
    lastIssuer = issuer
  }
  try {
    const { payload } = await jwtVerify(jwt, keys, {
      issuer,
      audience: env.ACCESS_AUD,
      algorithms: ['RS256'],
      requiredClaims: ['exp', 'iat', 'sub', 'email'],
    })
    return payload.type === 'app' &&
      typeof payload.sub === 'string' &&
      !!payload.sub &&
      Number.isSafeInteger(payload.exp) &&
      typeof payload.email === 'string' &&
      payload.email.toLowerCase() === env.ACCESS_ADMIN_EMAIL.toLowerCase()
      ? payload
      : null
  } catch {
    return null
  }
}

export async function isAdmin(request, env) {
  return !!(await verifiedAdmin(request, env))
}
