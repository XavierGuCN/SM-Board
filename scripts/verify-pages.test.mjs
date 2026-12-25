import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { strToU8, zipSync } from 'fflate'
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose'
import { createHandler } from '../cloudflare/worker.mjs'

const origin = 'https://sm-board.xaviergu-cn.workers.dev'
const endpoint = origin + '/__publish'
const commit = 'a'.repeat(40)
const nextCommit = 'b'.repeat(40)
const html = '<!doctype html><html><head><title>SM Board</title></head><body>release</body></html>'
const source = zipSync({ 'SM Board/README.md': strToU8('# SM Board') })
const { publicKey, privateKey } = await generateKeyPair('RS256')
const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: 'local', alg: 'RS256' }] })

function pack(text) {
  const bytes = Buffer.from(text)
  const size = Buffer.alloc(4)
  size.writeUInt32BE(bytes.length)
  return Buffer.concat([size, bytes, source])
}
const release = pack(html)
const nextRelease = pack(html.replace('release', 'updated'))

async function sign(bytes, overrides = {}, signingKey = privateKey) {
  const now = Math.floor(Date.now() / 1000)
  const digest = createHash('sha256').update(bytes).digest('hex')
  return new SignJWT({
    iss: 'https://token.actions.githubusercontent.com',
    aud: endpoint + '#sha256=' + digest,
    sub: 'repo:XavierGuCN/SM-Board:ref:refs/heads/main',
    repository_id: '1500906686',
    repository_owner_id: '82085359',
    repository: 'XavierGuCN/SM-Board',
    ref: 'refs/heads/main',
    workflow_ref: 'XavierGuCN/SM-Board/.github/workflows/pages.yml@refs/heads/main',
    event_name: 'push',
    run_number: '2',
    run_id: '42002',
    sha: nextCommit,
    workflow_sha: nextCommit,
    iat: now,
    nbf: now - 5,
    exp: now + 300,
    ...overrides,
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'local', typ: 'JWT' })
    .sign(signingKey)
}

function site() {
  let entry = { value: null, metadata: null }
  let writes = 0
  const handler = createHandler(jwks)
  const env = {
    ASSETS: { fetch: async () => new Response('static fallback') },
    RELEASES: {
      async getWithMetadata(key, type) {
        assert.equal(key, 'production')
        assert.equal(type, 'arrayBuffer')
        return structuredClone(entry)
      },
      async put(key, value, { metadata }) {
        assert.equal(key, 'production')
        assert.ok(value instanceof ArrayBuffer)
        entry = structuredClone({ value, metadata })
        writes++
      },
    },
  }
  return {
    get writes() {
      return writes
    },
    get: (path) => handler(new Request(origin + path), env),
    publish(token, body = nextRelease, url = endpoint) {
      const headers = {
        'content-type': 'application/octet-stream',
        'content-length': String(body.length),
      }
      if (token) headers.authorization = 'Bearer ' + token
      return handler(new Request(url, { method: 'POST', headers, body }), env)
    },
  }
}

async function publishFirst(app) {
  const jwt = await sign(release, { run_number: '1', run_id: '42001', sha: commit, workflow_sha: commit })
  const response = await app.publish(jwt, release)
  assert.equal(response.status, 200)
  assert.equal((await response.json()).commit, commit)
  assert.equal(app.writes, 1)
}

test('首次发布前提供静态站点，发布后首页、源码包和提交号来自同一版本', async () => {
  const app = site()
  assert.equal(await (await app.get('/')).text(), 'static fallback')
  await publishFirst(app)
  assert.equal(await (await app.get('/')).text(), html)
  assert.equal((await (await app.get('/version.json')).json()).commit, commit)
  const archive = await app.get('/SM-Board-source.zip')
  assert.equal(archive.status, 200)
  assert.deepEqual(new Uint8Array(await archive.arrayBuffer()), source)
  const update = await app.publish(await sign(nextRelease))
  assert.equal(update.status, 200)
  assert.equal((await (await app.get('/version.json')).json()).commit, nextCommit)
  assert.equal(await (await app.get('/')).text(), html.replace('release', 'updated'))
})

test('无效发布请求不能覆盖正在使用的版本', async (t) => {
  const app = site()
  await publishFirst(app)
  const foreignKey = (await generateKeyPair('RS256')).privateKey
  const valid = await sign(nextRelease)
  const past = Math.floor(Date.now() / 1000) - 600
  const attempts = [
    ['没有身份令牌', null],
    ['预览域名', valid, nextRelease, 'https://preview-sm-board.xaviergu-cn.workers.dev/__publish'],
    ['旧站地址', valid, nextRelease, 'https://sm-board.pages.dev/__publish'],
    [
      '旧站发布令牌',
      await sign(nextRelease, {
        aud:
          'https://sm-board.pages.dev/__publish#sha256=' +
          createHash('sha256').update(nextRelease).digest('hex'),
      }),
    ],
    ['其他密钥签名', await sign(nextRelease, {}, foreignKey)],
    ['其他仓库', await sign(nextRelease, { repository_id: '123' })],
    [
      '其他工作流',
      await sign(nextRelease, {
        workflow_ref: 'XavierGuCN/SM-Board/.github/workflows/other.yml@refs/heads/main',
      }),
    ],
    ['其他分支', await sign(nextRelease, { ref: 'refs/heads/dev' })],
    ['非推送事件', await sign(nextRelease, { event_name: 'pull_request' })],
    ['已过期', await sign(nextRelease, { nbf: past - 300, iat: past - 300, exp: past })],
    ['上传内容与签名摘要不同', valid, pack(html.replace('release', 'different'))],
  ]
  for (const [name, token, body, url] of attempts) {
    await t.test(name, async () => {
      const response = await app.publish(token, body, url)
      assert.ok(response.status >= 400 && response.status < 500, 'HTTP ' + response.status)
      assert.equal(app.writes, 1)
      assert.equal((await (await app.get('/version.json')).json()).commit, commit)
      assert.equal(await (await app.get('/')).text(), html)
    })
  }
})

test('重试相同发布不会重复写入，旧工作流不能覆盖当前版本', async () => {
  const app = site()
  await publishFirst(app)
  const jwt = await sign(nextRelease)
  assert.equal((await app.publish(jwt)).status, 200)
  assert.equal((await app.publish(jwt)).status, 200)
  const stale = await sign(release, { run_number: '1', run_id: '42001', sha: commit, workflow_sha: commit })
  assert.equal((await app.publish(stale, release)).status, 409)
  assert.equal(app.writes, 2)
  assert.equal((await (await app.get('/version.json')).json()).commit, nextCommit)
})

test('Older static or KV releases never mount the main draft on viewer and copy paths', async () => {
  const app = site()
  for (const kv of [false, true]) {
    if (kv) await publishFirst(app)
    for (const path of ['/s/test', '/?copy=test']) {
      const page = await app.get(path)
      assert.equal(page.status, 503)
      assert.match(page.headers.get('Cache-Control'), /no-store/)
      assert.match(page.headers.get('X-Robots-Tag'), /noindex/)
      assert.doesNotMatch(await page.text(), /<script/)
    }
  }
})
