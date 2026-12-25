import { spawn } from 'node:child_process'
import { localWorker } from './share-local.mjs'

const server = await localWorker()
try {
  const url = String(await server.ready)
  const tests = spawn(
    process.execPath,
    ['node_modules/@playwright/test/cli.js', 'test', 'share(-viewer)?\\.spec\\.js$', '--workers=1'],
    {
      stdio: 'inherit',
      env: { ...process.env, TEST_URL: url, SM_BOARD_SHARE_LOCAL: '1' },
    },
  )
  process.exitCode = await new Promise((resolve, reject) =>
    tests.on('error', reject).on('exit', (code) => resolve(code ?? 1)),
  )
} finally {
  await server.dispose()
}
