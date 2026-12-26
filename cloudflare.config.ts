import { bindings, defineConfig, exports, triggers } from 'cf/config'
import * as admin from './cloudflare/admin.mjs' with { type: 'cf-worker' }
import * as entrypoint from './cloudflare/entry.mjs' with { type: 'cf-worker' }

// Public settings only. Bind secrets using Cloudflare, never inline their values.
export default defineConfig(() => {
  const access = {
    PRIVATE_ADMIN_ORIGIN: bindings.text(process.env.PRIVATE_ADMIN_ORIGIN || ''),
    ACCESS_TEAM_DOMAIN: bindings.text(process.env.ACCESS_TEAM_DOMAIN || ''),
    ACCESS_AUD: bindings.text(process.env.ACCESS_AUD || ''),
    ACCESS_ADMIN_EMAIL: bindings.secret(),
  }
  if (process.env.SM_BOARD_BUILD_ADMIN === 'true') {
    return {
      worker: {
        name: 'sm-board-admin',
        workersDev: true,
        previewUrls: false,
        observability: {
          redactQueryString: true,
          logs: { enabled: false, invocationLogs: false },
          traces: { enabled: false },
        },
        compatibilityDate: '2026-12-17',
        entrypoint: admin,
        assets: { runWorkerFirst: true },
        env: { ...access, BOARD: bindings.worker({ worker: 'sm-board' }) },
      },
    }
  }
  const kv = process.env.RELEASES_KV_ID
  if (!kv || !/^[a-f\d]{32}$/i.test(kv))
    throw Error('Supply the existing RELEASES_KV_ID before building the Worker.')
  const personal = process.env.PRIVATE_ENABLED === 'true'
  if (
    personal &&
    (process.env.PRIVATE_BUCKET_NAME || 'sm-board-projects') ===
      (process.env.SHARE_BUCKET_NAME || 'sm-board-shares')
  )
    throw Error('The library and public sharing must use different buckets.')
  const sharing = process.env.SHARING_ENABLED === 'true'
  if (sharing && !process.env.TURNSTILE_SITE_KEY) throw Error('TURNSTILE_SITE_KEY is required')
  const settings = [
    'SHARE_WORKER_NAME',
    'PRIVATE_STORAGE_BYTES',
    'MAX_PROJECT_SIZE',
    'DEFAULT_EXPIRATION_DAYS',
    'CREATE_PER_IP_HOUR',
    'UPDATE_PER_SHARE_MINUTE',
    'VIEW_PER_IP_MINUTE',
    'INVALID_PER_IP_MINUTE',
    'MAX_SHARE_REQUESTS_PER_HOUR',
    'MAX_NEW_SHARES_PER_DAY',
    'WARN_STORAGE_BYTES',
    'MAX_STORAGE_BYTES',
    'EMERGENCY_STORAGE_BYTES',
    'R2_A_MONTH',
    'R2_B_MONTH',
    'WORKER_REQUESTS_DAY',
    'WORKER_CPU_P99_US',
    'DO_REQUESTS_DAY',
    'DO_ROWS_READ_DAY',
    'DO_ROWS_WRITTEN_DAY',
    'DO_DURATION_GBS_DAY',
    'DO_STORAGE_BYTES',
    'USAGE_WARNING_PERCENT',
    'USAGE_LIMIT_PERCENT',
    'USAGE_EMERGENCY_PERCENT',
  ]
  return {
    worker: {
      name: 'sm-board',
      workersDev: true,
      previewUrls: false,
      observability: {
        redactQueryString: true,
        logs: { enabled: false, invocationLogs: false },
        traces: { enabled: false },
      },
      compatibilityDate: '2026-12-17',
      entrypoint,
      assets: { runWorkerFirst: true },
      triggers: [triggers.scheduled({ schedule: '*/10 * * * *' })],
      exports: { ShareCoordinator: exports.durableObject({ storage: 'sqlite' }) },
      env: {
        ASSETS: bindings.assets(),
        RELEASES: bindings.kv({ id: kv }),
        SHARE_BUCKET: bindings.r2({ name: process.env.SHARE_BUCKET_NAME || 'sm-board-shares' }),
        PRIVATE_ENABLED: bindings.text(String(personal)),
        ...(personal && {
          PRIVATE_BUCKET: bindings.r2({ name: process.env.PRIVATE_BUCKET_NAME || 'sm-board-projects' }),
          ...access,
        }),
        SHARING_ENABLED: bindings.text(String(sharing)),
        SHARE_CREATE_ENABLED: bindings.text(process.env.SHARE_CREATE_ENABLED ?? 'true'),
        SHARE_UPDATE_ENABLED: bindings.text(process.env.SHARE_UPDATE_ENABLED ?? 'true'),
        SHARE_VIEW_ENABLED: bindings.text(process.env.SHARE_VIEW_ENABLED ?? 'true'),
        TURNSTILE_SITE_KEY: bindings.text(process.env.TURNSTILE_SITE_KEY || ''),
        TURNSTILE_SECRET_KEY: bindings.secret(),
        SHARE_ADMIN_TOKEN: bindings.secret(),
        ...(process.env.SHARE_ALERT_WEBHOOK_ENABLED === 'true' && {
          SHARE_ALERT_WEBHOOK: bindings.secret(),
        }),
        ...(process.env.SHARE_ACCOUNT_ID && {
          SHARE_ACCOUNT_ID: bindings.text(process.env.SHARE_ACCOUNT_ID),
          SHARE_ANALYTICS_TOKEN: bindings.secret(),
        }),
        ...Object.fromEntries(
          settings
            .filter((name) => process.env[name])
            .map((name) => [name, bindings.text(process.env[name]!)]),
        ),
      },
    },
  }
})
