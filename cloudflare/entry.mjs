import worker from './worker.mjs'
import { coordinator } from './shares.mjs'
export { ShareCoordinator } from './storage.mjs'

export default {
  ...worker,
  async scheduled(_event, env, ctx) {
    // Cleanup must keep working even when new shares are disabled.
    await coordinator(ctx).maintenance()
  },
}
