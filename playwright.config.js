import { existsSync } from 'node:fs'
import { defineConfig } from '@playwright/test'
export default defineConfig({
  use: {
    baseURL: process.env.TEST_URL || 'http://localhost:3000',
    launchOptions: { executablePath: existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined },
  },
  testDir: './tests',
  outputDir: '../test-results',
  timeout: 45000,
  expect: { timeout: 7000 },
})
