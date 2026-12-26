import { test, expect, chromium } from '@playwright/test'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { seedCanvas, fixture } from './fixtures.js'

const key = process.env.SM_BOARD_TEST_SIGN_IN
test.skip(
  !key || new URL(process.env.TEST_URL || 'http://localhost').hostname !== '127.0.0.1',
  'Local private project Worker only',
)
test.use({ viewport: { width: 1440, height: 900 }, actionTimeout: 5000 })
const button = (p, name) => p.getByRole('button', { name, exact: true })
const modal = (p) => p.getByRole('dialog')
const draft = 'stateflow.editor.project.v1'
const rename = async (p, name) => {
  await button(p, 'Project menu').click()
  await p.getByRole('menuitem', { name: 'Rename' }).click()
  await p.getByLabel('Project name', { exact: true }).fill(name)
  await button(modal(p), 'Save').click()
}
async function signIn(page, narrow = false) {
  await page.locator(narrow ? '.save-status' : '.brand').click({ clickCount: 5 })
  await page.getByLabel('Username').fill('engineer')
  await page.getByLabel('Password', { exact: true }).fill(key)
  await button(page, 'Sign in').click()
  await expect(button(page, 'Sign out')).toBeEnabled()
}
async function firstSave(page) {
  await button(page, 'Save to Cloud').click()
  await button(modal(page), 'Save to Cloud').click()
  await expect(modal(page)).toHaveCount(0)
  await expect(button(page, 'Save to Cloud')).toBeEnabled()
}
test('browser relaunch keeps its own session, separate browser stays anonymous, logout revokes other tabs', async ({
  browser,
  baseURL,
}, info) => {
  const options = {
    baseURL,
    executablePath: existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined,
    viewport: { width: 1380, height: 850 },
  }
  const profile = info.outputPath('persistent-profile')
  let ctx = await chromium.launchPersistentContext(profile, options)
  try {
    let p = ctx.pages()[0]
    const calls = []
    p.on('request', (r) => {
      if (r.url().includes('/api/private/')) calls.push(r.method())
    })
    await p.goto('/')
    await expect(button(p, 'Share')).toBeVisible()
    await expect(button(p, 'My Projects')).toHaveCount(0)
    expect(calls).toEqual([])
    await signIn(p)
    const [cookie] = (await ctx.cookies()).filter((c) => c.name === '__Host-smb-private')
    expect(cookie.httpOnly && cookie.secure).toBeTruthy()
    expect(cookie.expires - Date.now() / 1000).toBeGreaterThan(29 * 86400)
    expect(await p.evaluate(() => JSON.stringify(localStorage))).not.toContain(key)
    await ctx.close()
    ctx = await chromium.launchPersistentContext(profile, options)
    p = ctx.pages()[0]
    await p.goto('/')
    await expect(button(p, 'My Projects')).toBeVisible()
    const anonymous = await browser.newPage({ baseURL })
    await anonymous.goto('/')
    await expect(button(anonymous, 'Share')).toBeVisible()
    await expect(button(anonymous, 'My Projects')).toHaveCount(0)
    await anonymous.close()
    const tab = await ctx.newPage()
    await tab.goto('/')
    await expect(button(tab, 'My Projects')).toBeVisible()
    await button(p, 'My Projects').click()
    await button(p, 'Sign out').click()
    await expect(button(tab, 'My Projects')).toHaveCount(0)
    await p.reload()
    await expect(button(p, 'Share')).toBeVisible()
    await expect(button(p, 'My Projects')).toHaveCount(0)
  } finally {
    await ctx.close()
  }
})
test('private history travels across devices, downloads cleanly, survives trash and restore', async ({
  page,
  browser,
  baseURL,
}) => {
  await seedCanvas(page)
  await page.goto('/')
  await rename(page, 'Vault α')
  await button(page, 'Add version').click()
  await expect(page.getByRole('tab', { name: /V01/ })).toBeVisible()
  await signIn(page)
  await page.keyboard.press('Escape')
  await firstSave(page)
  const device = await browser.newPage({ baseURL, viewport: { width: 1360, height: 768 } })
  await device.goto('/')
  await rename(device, 'Existing local draft')
  await signIn(device)
  await button(device, 'More actions for Vault α').click()
  await button(device, 'Rename').click()
  await device.getByLabel('Project name', { exact: true }).fill('Vault renamed')
  await button(device, 'Save name').click()
  await button(device, 'More actions for Vault renamed').click()
  await button(device, 'Duplicate').click()
  await button(device, 'More actions for Vault renamed (Copy)').click()
  await button(device, 'Move to Trash').click()
  await button(device, 'Trash').click()
  await button(device, 'Restore Vault renamed (Copy)').click()
  await button(device, 'Projects').click()
  await expect(button(device, 'More actions for Vault renamed (Copy)')).toBeEnabled()
  await button(device, 'More actions for Vault renamed').click()
  const wait = device.waitForEvent('download')
  await button(device, 'Download').click()
  const text = await readFile(await (await wait).path(), 'utf8')
  expect(text).not.toContain(key)
  expect(text).not.toContain('_cloud')
  expect(text).not.toContain('projectId')
  const backup = JSON.parse(text)
  expect(backup.versions).toHaveLength(1)
  expect(backup.versions[0].doc.states).toHaveLength(fixture.states.length)
  await device.locator('[title="Open Vault renamed"]').click()
  await expect(device).toHaveURL(/\?copy=/)
  await expect(device.getByRole('tab', { name: /V01/ })).toHaveAttribute('aria-selected', 'true')
  await expect(button(device, 'Project menu')).toContainText('Vault renamed')
  expect(await device.evaluate((k) => JSON.parse(localStorage.getItem(k)).name, draft)).toBe(
    'Existing local draft',
  )
  await expect(button(device, 'Cloud Sync')).toHaveAttribute('aria-pressed', 'false')
  await device.close()
  await button(page, 'Save to Cloud').click()
  await expect(button(page, 'Save a copy')).toBeVisible()
})
test('opt-in sync updates only bound edits and pauses on remote conflicts', async ({ page }) => {
  const writes = []
  page.on('request', (r) => {
    if (r.url().includes('/api/private/projects') && ['PUT', 'POST'].includes(r.method()))
      writes.push(r.method())
  })
  await page.goto('/')
  await signIn(page)
  await page.keyboard.press('Escape')
  await rename(page, 'Sync source')
  expect(writes).toEqual([])
  await button(page, 'Cloud Sync').click()
  await button(page, 'Enable sync').click()
  await expect(button(page, 'Cloud Sync')).toHaveAttribute('aria-pressed', 'true')
  await rename(page, 'Synced change')
  await expect.poll(() => writes).toEqual(['POST', 'PUT'])
  await expect(button(page, 'Cloud Sync')).toBeEnabled()
  await page.reload()
  await expect(button(page, 'Cloud Sync')).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'My Projects').click()
  await expect(button(page, 'More actions for Synced change')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.route('**/api/private/projects/*', (route) =>
    route.fulfill({ status: 409, json: { error: 409 } }),
  )
  await rename(page, 'Do not overwrite')
  await expect(button(page, 'Cloud Sync')).toHaveAttribute('aria-pressed', 'false')
  await expect(button(page, 'Project menu')).toContainText('Do not overwrite')
  expect(writes).toEqual(['POST', 'PUT', 'PUT'])
})
test('mobile owner can sign in and reach library from menu', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await signIn(page, true)
  await expect(modal(page)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.keyboard.press('Escape')
  await button(page, 'Project menu').click()
  await page.getByRole('menuitem', { name: 'My Projects', exact: true }).click()
  await button(page, 'Sign out').click()
  await expect(modal(page)).toHaveCount(0)
})

test('two hidden entry points, separate Access administrator and regular user session', async ({ page }) => {
  // Simulate only the identity gateway. Use the real admin Worker and Cloudflare Access JWT verification.
  const admin = process.env.SM_BOARD_ADMIN_SIMULATOR
  const proof = process.env.SM_BOARD_SIMULATED_ASSERTION
  expect(new URL(admin).hostname).toBe('127.0.0.1')
  const logins = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/private/login')) logins.push(r.method())
  })
  await page.route('https://admin.example.test/**', async (route) => {
    const r = route.request()
    const res = await fetch(new URL(new URL(r.url()).pathname, admin), {
      method: r.method(),
      body: r.postData(),
      headers: {
        Host: 'admin.example.test',
        'MF-Original-URL': r.url(),
        'Content-Type': 'application/json',
        'X-SM-Board': r.headers()['x-sm-board'] || '',
        Origin: 'https://admin.example.test',
        'Cf-Access-Jwt-Assertion': proof,
      },
    })
    await route.fulfill({
      status: res.status,
      headers: { 'Content-Type': res.headers.get('content-type') },
      body: await res.text(),
    })
  })
  await page.goto('/')
  await page.locator('.brand').click({ clickCount: 5 })
  await button(page, 'Sign in').click({ clickCount: 5 })
  await expect(page).toHaveURL('https://admin.example.test/')
  await expect(button(page, 'Create account')).toBeEnabled()
  expect(logins).toHaveLength(0)
  await button(page, 'Create account').click()
  await page.getByLabel('Username').fill('second-user')
  await page.getByLabel('New password').fill(key)
  await button(modal(page), 'Create account').click()
  await expect(page.getByText('Account created.')).toBeVisible()
  await page.goto('/')
  await page.locator('.brand').click({ clickCount: 5 })
  await page.getByLabel('Username').fill('second-user')
  await page.getByLabel('Password', { exact: true }).fill(key)
  await button(page, 'Sign in').click()
  await expect(page.getByText('Choose Save to Cloud to store your first project here.')).toBeVisible()
  await button(page, 'Sign out').click()
})
