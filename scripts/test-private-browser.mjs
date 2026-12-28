import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { privateWorker } from './private-local.mjs'

const password = randomBytes(32).toString('base64url')
const server = await privateWorker()
try {
  const login = await server.manage({ op: 'create', username: 'engineer', password })
  if (!login.ok) throw Error('Could not seed the local administrator test')
  const tests = spawn(
    process.execPath,
    ['node_modules/@playwright/test/cli.js', 'test', 'private-projects.spec.js', '--workers=1'],
    {
      stdio: 'inherit',
      env: {
        ...process.env,
        TEST_URL: server.base,
        SM_BOARD_TEST_SIGN_IN: password,
        SM_BOARD_ADMIN_SIMULATOR: String(await server.admin.ready),
        SM_BOARD_SIMULATED_ASSERTION: await server.sign({ exp: Math.floor(Date.now() / 1000) + 30 * 86400 }),
      },
    },
  )
  process.exitCode = await new Promise((resolve, reject) =>
    tests.on('error', reject).on('exit', (code) => resolve(code ?? 1)),
  )
} finally {
  await server.dispose()
}
