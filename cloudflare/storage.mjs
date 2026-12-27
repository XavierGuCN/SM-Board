import { DurableObject } from 'cloudflare:workers'
import { ShareStore } from './shareStore.mjs'
import { PrivateStore } from './privateStore.mjs'
import { expirePrivateSessions, privateAccess, privateAdmin, privateSession } from './privateSession.mjs'
import { validatePrivateBundle } from './privateValidation.mjs'

// One coordinator and request budget for both buckets. The project library
// and public links never share object keys, metadata or deletion policies.
export class ShareCoordinator extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    ctx.blockConcurrencyWhile(async () => {
      this.store = new ShareStore(ctx.storage, env)
      if (env.PRIVATE_BUCKET)
        this.projects = new PrivateStore(this.store, (token) => this.privateSession({ op: 'check', token }))
    })
  }

  gate(action) {
    return this.store.gate(action)
  }

  execute(action) {
    return this.store.execute(action)
  }

  privateSession(action) {
    return privateSession(this.ctx.storage, this.store, action)
  }

  privateAccess(action) {
    return privateAccess(this.ctx.storage, this.store, action)
  }

  privateAdmin(action) {
    return privateAdmin(this.ctx.storage, this.store, action)
  }

  async privateProject(action) {
    if (!this.projects) return { status: 503 }
    const { op, id, revision, raw, owner, token } = action
    if (op !== 'create' && op !== 'update') return this.projects.execute(action)
    if (!this.projects.authorized(action)) return { status: 401 }
    // Only the authenticated Worker can send project JSON here. Run the
    // complete timeline validation and compression on the DO CPU budget.
    // Create from the active snapshot. Existing library titles change only
    // on explicit rename, validated by PrivateStore before any R2 write.
    if (typeof raw !== 'string' || 'bytes' in action || 'name' in action) return { status: 422 }
    let bundle
    try {
      bundle = validatePrivateBundle(raw)
    } catch (error) {
      return { status: error.message === 'Project exceeds 8 MB.' ? 413 : 422 }
    }
    const stream = new Response(bundle.json).body.pipeThrough(new CompressionStream('gzip'))
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer())
    const name = op === 'create' ? bundle.name : action.renameTo
    return this.projects.execute({ op, id, revision, owner, token, name, bytes })
  }

  async maintenance() {
    await this.store.maintenance()
    await this.projects?.maintenance()
    if (this.projects) expirePrivateSessions(this.ctx.storage, this.store)
  }

  metrics() {
    return { ...this.store.metrics(), privateStorage: this.projects?.usage() }
  }
}
