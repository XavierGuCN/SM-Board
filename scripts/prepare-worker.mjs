// The legacy OIDC publisher and the fallback ASSETS binding must serve the
// exact same standalone HTML. Never copy local Worker configuration or keys.
import { copyFile, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const dir = '.cloudflare/output/v1/workers/default/'
const config = JSON.parse(await readFile(dir + 'worker.config.json', 'utf8'))
assert.equal(config.env.RELEASES.id, process.env.RELEASES_KV_ID)
assert.equal(config.env.SHARE_BUCKET.type, 'r2')
assert.equal(config.exports.ShareCoordinator.storage, 'sqlite')
assert.equal(config.env.TURNSTILE_SECRET_KEY.type, 'secret')
assert.equal(config.env.SHARE_ADMIN_TOKEN.type, 'secret')
assert.equal(config.assets.runWorkerFirst, true)
assert(config.triggers.some((t) => t.type === 'scheduled'))
for (const name of ['index.html', 'version.json', 'SM-Board-source.zip']) {
  await copyFile('dist/' + name, dir + 'assets/' + name)
}
console.log('Worker Build Output verified locally. No deployment was made.')
