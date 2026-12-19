import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { origin as site } from '../cloudflare/site.mjs'

const userAgent = 'SM-Board-Publisher/1.0 (+https://github.com/XavierGuCN/SM-Board)'
const publishURL = site + '/__publish'
const env = process.env
const commit = env.GITHUB_SHA
const maxBytes = 8 * 1024 * 1024

if (
  env.GITHUB_REPOSITORY !== 'XavierGuCN/SM-Board' ||
  env.GITHUB_REF !== 'refs/heads/main' ||
  env.GITHUB_EVENT_NAME !== 'push' ||
  !/^[0-9a-f]{40}$/.test(commit || '')
) {
  throw new Error('Publishing requires a push to XavierGuCN/SM-Board main.')
}

async function releaseBundle() {
  const version = JSON.parse(await readFile('dist/version.json', 'utf8'))
  if (version.commit !== commit) throw new Error('The build does not match the checked-out commit.')
  const paths = ['dist/index.html', 'dist/SM-Board-source.zip']
  const sizes = await Promise.all(paths.map(async (file) => (await stat(file)).size))
  if (sizes[0] + sizes[1] + 4 > maxBytes || sizes.some((size) => !size)) {
    throw new Error('Invalid release size. Both assets must fit in 8 MiB.')
  }
  const [html, source] = await Promise.all(paths.map((file) => readFile(file)))
  const header = Buffer.alloc(4)
  header.writeUInt32BE(html.length)
  return Buffer.concat([header, html, source])
}

// Never log the OIDC request URL, credentials or response bodies.
async function requestJSON(label, url, options) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    const response = await fetch(url, {
      ...options,
      redirect: 'error',
      signal: AbortSignal.timeout(25000),
    }).catch(() => null)
    if (response?.ok) {
      return response.json().catch(() => {
        throw new Error(label + ' returned invalid JSON.')
      })
    }
    const status = response?.status
    if (attempt === 4 || (status && status < 500 && status !== 408 && status !== 429)) {
      throw new Error(label + ' failed (' + (status || 'network error') + ').')
    }
    await sleep(1000 * 2 ** attempt)
  }
}

async function publish(bundle) {
  if (!env.ACTIONS_ID_TOKEN_REQUEST_TOKEN || !env.ACTIONS_ID_TOKEN_REQUEST_URL) {
    throw new Error('GitHub Actions OIDC is unavailable.')
  }
  const tokenURL = new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL)
  if (tokenURL.protocol !== 'https:') throw new Error('Insecure OIDC endpoint.')
  const digest = createHash('sha256').update(bundle).digest('hex')
  tokenURL.searchParams.set('audience', publishURL + '#sha256=' + digest)
  const { value } = await requestJSON('GitHub OIDC', tokenURL, {
    headers: { Authorization: 'Bearer ' + env.ACTIONS_ID_TOKEN_REQUEST_TOKEN },
  })
  if (typeof value !== 'string' || !value) throw new Error('GitHub returned no identity token.')
  const result = await requestJSON('Cloudflare publish', publishURL, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + value,
      'Content-Type': 'application/octet-stream',
      'User-Agent': userAgent,
    },
    body: bundle,
  })
  if (result.commit !== commit) throw new Error('Cloudflare acknowledged a different commit.')
}

async function verify() {
  const deadline = Date.now() + 150000
  while (Date.now() < deadline) {
    const current = await fetch(site + '/version.json?verify=' + Date.now(), {
      headers: { 'User-Agent': userAgent },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(Math.max(1, Math.min(8000, deadline - Date.now()))),
    })
      .then((result) => (result.ok ? result.json() : null))
      .catch(() => null)
    if (current?.commit === commit) return
    await sleep(Math.min(5000, Math.max(0, deadline - Date.now())))
  }
  throw new Error('The production site did not report the new commit within 150 seconds.')
}

await publish(await releaseBundle())
console.log('Release accepted. Checking the production site.')
await verify()
console.log('Verified ' + commit + ' at ' + site)
