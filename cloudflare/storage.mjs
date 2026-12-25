import { DurableObject } from 'cloudflare:workers'
import { ShareStore } from './shareStore.mjs'

// One coordinator owns one private bucket's global byte budget. Its SQL
// transactions never wait for R2. Concurrent uploads reserve space first.
export class ShareCoordinator extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    ctx.blockConcurrencyWhile(async () => {
      this.store = new ShareStore(ctx.storage, env)
    })
  }

  gate(action) {
    return this.store.gate(action)
  }

  execute(action) {
    return this.store.execute(action)
  }

  maintenance() {
    return this.store.maintenance()
  }

  metrics() {
    return this.store.metrics()
  }
}
