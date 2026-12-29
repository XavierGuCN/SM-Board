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
async function enableSync(page) {
  await button(page, 'Cloud Sync').click()
  await button(page, 'Enable sync').click()
  await expect(button(page, 'Cloud Sync')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.save-status')).toContainText('Saved to cloud')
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
    await p.keyboard.press('Escape')
    await enableSync(p)
    const [cookie] = (await ctx.cookies()).filter((c) => c.name === '__Host-smb-private')
    expect(cookie.httpOnly && cookie.secure).toBeTruthy()
    expect(cookie.expires - Date.now() / 1000).toBeGreaterThan(29 * 86400)
    expect(await p.evaluate(() => JSON.stringify(localStorage))).not.toContain(key)
    await ctx.close()
    ctx = await chromium.launchPersistentContext(profile, options)
    p = ctx.pages()[0]
    await p.goto('/')
    await expect(button(p, 'My Projects')).toBeVisible()
    await expect(button(p, 'Cloud Sync')).toHaveAttribute('aria-pressed', 'true')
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
    await signIn(p)
    await p.keyboard.press('Escape')
    await expect(button(p, 'Cloud Sync')).toHaveAttribute('aria-pressed', 'false')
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
  await page.getByRole('tab', { name: 'Working draft', exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Duplicate', exact: true }).click()
  await expect(page.getByRole('tab', { name: /V01/ })).toBeVisible()
  await button(page, 'Block guides Auto').click()
  await button(page, 'State Encoding').click()
  const panel = page.getByRole('dialog', { name: 'State Encoding' })
  await panel.getByText('One-hot', { exact: true }).first().click()
  await button(panel, 'Apply').click()
  await page.locator('.lint-summary[aria-busy=false]').click()
  await page.locator('.lint-panel .lint-ignore').first().click()
  await page.locator('.lint-summary').click()
  await signIn(page)
  await page.keyboard.press('Escape')
  await expect(page.locator('.save-dot')).toBeVisible()
  await firstSave(page)
  await expect(page.locator('.save-dot')).toHaveCount(0)
  const device = await browser.newPage({ baseURL, viewport: { width: 1360, height: 768 } })
  await device.clock.install()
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
  expect(backup.project.name).toBe('Vault α')
  expect(backup.project.encoding).toEqual({ mode: 'binary' })
  expect(backup.project.showBlocks).toBe(false)
  expect(backup.versions[0].doc.showBlocks).toBe('auto')
  expect(backup.project.lintIgnores).toBeUndefined()
  expect(backup.versions[0].doc.encoding).toEqual({ mode: 'one-hot' })
  expect(backup.versions[0].doc.lintIgnores).toHaveLength(1)
  expect(backup.versions[0].doc.name).toBe('Vault α')
  expect(backup.versions[0].doc.states).toHaveLength(fixture.states.length)
  const writes = []
  device.on('request', (r) => {
    if (r.url().includes('/api/private/projects') && r.method() !== 'GET') writes.push(r.method())
  })
  await device.locator('[title="Open Vault renamed"]').click()
  await expect(device).toHaveURL(/\?copy=/)
  await expect(device.getByRole('tab', { name: /V01/ })).toHaveAttribute('aria-selected', 'true')
  await expect(button(device, 'Block guides Auto')).toHaveAttribute('aria-pressed', 'true')
  await expect(button(device, 'Project menu')).toContainText('Vault renamed')
  expect(await device.evaluate((k) => JSON.parse(localStorage.getItem(k)).name, draft)).toBe(
    'Existing local draft',
  )
  await expect(button(device, 'Cloud Sync')).toHaveAttribute('aria-pressed', 'true')
  await expect(device.locator('.save-status')).toContainText('Saved to cloud')
  await device.clock.fastForward(1000)
  await device.locator('.lint-summary[aria-busy=false]').click()
  await expect(device.locator('.lint-tabs')).toContainText(/Ignored\s*1/)
  await device.locator('.lint-summary').click()
  await device.clock.fastForward(4000)
  expect(writes).toEqual([])
  await device.getByRole('tab', { name: 'Working draft' }).click()
  await expect(button(device, 'Project menu')).toHaveText('Vault renamed')
  await expect(device.locator('.save-status')).toContainText('Syncing…')
  await device.clock.fastForward(4000)
  await expect(device.locator('.save-status')).toContainText('Saved to cloud')
  expect(writes).toEqual(['PUT'])
  await device.reload()
  await expect(button(device, 'Project menu')).toHaveText('Vault renamed')
  await button(device, 'My Projects').click()
  await expect(button(device, 'More actions for Vault renamed')).toBeVisible()
  await device.keyboard.press('Escape')
  await rename(device, 'Device edit')
  await expect(device.locator('.save-status')).toContainText('Syncing…')
  await expect(device.locator('.save-dot')).toHaveCount(0)
  await device.clock.fastForward(4000)
  await expect(device.locator('.save-status')).toContainText('Saved to cloud')
  expect(writes).toEqual(['PUT', 'PUT'])
  await device.close()
  await button(page, 'Save to Cloud').click()
  await expect(button(page, 'Save a copy')).toBeVisible()
})
test('sync waits for the latest edit before reporting success and pauses on conflict', async ({ page }) => {
  const writes = []
  const updates = []
  const status = page.locator('.save-status')
  await page.route('**/api/private/projects/*', (route) => {
    if (route.request().method() === 'PUT') updates.push(route)
    else return route.continue()
  })
  page.on('request', (r) => {
    if (r.url().includes('/api/private/projects') && ['PUT', 'POST'].includes(r.method()))
      writes.push(r.method())
  })
  await page.goto('/')
  await signIn(page)
  await page.keyboard.press('Escape')
  await rename(page, 'Sync source')
  expect(writes).toEqual([])
  await enableSync(page)
  await rename(page, 'First edit')
  await expect(status).toHaveText('Syncing…')
  await page.reload()
  await expect(status).toHaveText('Syncing…')
  await expect.poll(() => updates.length).toBe(1)
  expect(updates[0].request().postDataJSON().project.name).toBe('First edit')
  await expect(status).toContainText('Syncing…')
  await rename(page, 'Synced change')
  await updates[0].continue()
  // Acknowledging revision 2 must not mark the newer edit as saved.
  await expect
    .poll(() => page.evaluate((k) => JSON.parse(localStorage.getItem(k))._cloud.revision, draft))
    .toBe(2)
  await expect(status).toContainText('Syncing…')
  await expect.poll(() => updates.length).toBe(2)
  expect(updates[1].request().postDataJSON().project.name).toBe('Synced change')
  await expect(status).toContainText('Syncing…')
  await updates[1].continue()
  await expect(status).toContainText('Saved to cloud')
  await expect(page.locator('.save-dot')).toHaveCount(0)
  await expect(button(page, 'Save')).not.toHaveAttribute('title', /Unsaved JSON changes/)
  await page.reload()
  await expect(button(page, 'Cloud Sync')).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'My Projects').click()
  await expect(button(page, 'More actions for Synced change')).toBeVisible()
  await page.keyboard.press('Escape')
  await rename(page, 'Do not overwrite')
  await expect.poll(() => updates.length).toBe(3)
  await updates[2].fulfill({ status: 409, json: { error: 409 } })
  await expect(button(page, 'Cloud Sync')).toHaveAttribute('aria-pressed', 'false')
  await expect(status).toHaveText('Sync paused')
  await expect(page.locator('.save-dot')).toHaveCount(0)
  await expect(button(page, 'Project menu')).toContainText('Do not overwrite')
  expect(writes).toEqual(['POST', 'PUT', 'PUT', 'PUT'])
})
test('mobile owner can sign in and reach library from menu', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await signIn(page, true)
  await expect(modal(page)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.keyboard.press('Escape')
  await button(page, 'Project menu').click()
  await page.getByRole('menuitem', { name: 'Cloud Sync' }).click()
  await button(page, 'Enable sync').click()
  const status = page.locator('.save-status')
  await expect(status).toHaveText('Saved to cloud')
  await expect(status).toBeInViewport({ ratio: 1 })
  await button(page, 'Project menu').click()
  await page.getByRole('menuitem', { name: 'My Projects', exact: true }).click()
  await button(page, 'Sign out').click()
  await expect(modal(page)).toHaveCount(0)
})

const adminOrigin = 'https://admin.example.test'
const accounts = (page) => page.getByRole('link', { name: 'Manage accounts' })

async function simulateAccess(page, baseURL) {
  // Only the identity gateway is simulated. Both local Workers verify the signed assertion.
  const admin = process.env.SM_BOARD_ADMIN_SIMULATOR
  const proof = process.env.SM_BOARD_SIMULATED_ASSERTION
  expect(new URL(admin).hostname).toBe('127.0.0.1')
  const editor = new URL(baseURL).origin
  const localize = (value) => value.replaceAll('https://sm-board.xaviergu-cn.workers.dev', editor)
  const mutations = []
  await page.route(adminOrigin + '/**', async (route) => {
    const r = route.request()
    const path = new URL(r.url()).pathname
    if (path === '/cdn-cgi/access/logout')
      return route.fulfill({ contentType: 'text/plain', body: 'Signed out' })
    if (path === '/users' && r.method() === 'POST') mutations.push(Object.keys(r.postDataJSON()).sort())
    const res = await fetch(new URL(path, admin), {
      method: r.method(),
      body: r.postData(),
      redirect: 'manual',
      headers: {
        Host: 'admin.example.test',
        'MF-Original-URL': r.url(),
        'Content-Type': r.headers()['content-type'] || 'application/json',
        'X-SM-Board': r.headers()['x-sm-board'] || '',
        Origin: r.headers().origin || '',
        'Cf-Access-Jwt-Assertion': proof,
      },
    })
    const headers = {}
    for (const name of ['content-type', 'content-security-policy', 'referrer-policy', 'location']) {
      const value = res.headers.get(name)
      if (value) headers[name] = localize(value)
    }
    // Keep the browser's actual form POST and Origin, including on the loopback test server.
    if (path === '/library') headers['referrer-policy'] = 'origin'
    const body = await res.text()
    await route.fulfill({ status: res.status, headers, body: path === '/library' ? localize(body) : body })
  })
  return mutations
}

test('Access opens the administrator library and returns to the same local draft after managing accounts', async ({
  page,
  baseURL,
}) => {
  const mutations = await simulateAccess(page, baseURL)
  const writes = []
  page.on('request', (r) => {
    if (r.url().includes('/api/private/') && r.method() !== 'GET') writes.push(new URL(r.url()).pathname)
  })
  await page.goto('/')
  await rename(page, 'Access owner')
  await page.locator('.brand').click({ clickCount: 5 })
  await button(page, 'Sign in').click({ clickCount: 5 })
  await expect(accounts(page)).toBeVisible()
  await expect(page).toHaveURL('/')
  expect(writes).toEqual(['/api/private/access'])
  const cookie = (await page.context().cookies()).find((c) => c.name === '__Host-smb-private')
  const remaining = cookie.expires - Date.now() / 1000
  expect(remaining).toBeGreaterThan(29 * 86400)
  expect(remaining).toBeLessThanOrEqual(30 * 86400)
  await page.keyboard.press('Escape')
  await firstSave(page)
  await page.reload()
  await button(page, 'My Projects').click()
  await page.locator('[title="Open Access owner"]').click()
  await expect(page).toHaveURL(/\?copy=/)
  const copyURL = page.url()
  await expect(button(page, 'Cloud Sync')).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'Cloud Sync').click()
  await expect(button(page, 'Cloud Sync')).toHaveAttribute('aria-pressed', 'false')
  await rename(page, 'Unsynced local edit')
  await expect(page.locator('.save-dot')).toHaveCount(0)
  await button(page, 'My Projects').click()
  await accounts(page).click()
  await expect(page).toHaveURL(adminOrigin + '/')
  await expect(button(page, 'Create account')).toBeEnabled()
  await page.getByRole('link', { name: 'My Projects' }).click()
  await expect(accounts(page)).toBeVisible()
  await expect(page).toHaveURL(copyURL)
  await expect(button(page, 'More actions for Access owner')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(button(page, 'Project menu')).toContainText('Unsynced local edit')
  expect(await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).name, draft)).toBe('Access owner')
  expect(mutations).toEqual([])
  expect(writes).toEqual(['/api/private/access', '/api/private/projects', '/api/private/access'])
  await button(page, 'My Projects').click()
  await button(page, 'Sign out').click()
  await expect(page).toHaveURL(adminOrigin + '/cdn-cgi/access/logout')
  expect(writes.at(-1)).toBe('/api/private/logout')
  await page.goto('/')
  await page.locator('.brand').click({ clickCount: 5 })
  await expect(button(page, 'Sign in')).toBeVisible()
})

test('creating and resetting an account confirm six-character passwords and support other letter cases', async ({
  page,
  browser,
  baseURL,
}) => {
  const mutations = await simulateAccess(page, baseURL)
  const username = 'second-user'
  const user = await browser.newPage({ baseURL })
  try {
    await page.goto(adminOrigin + '/')
    for (const create of [true, false]) {
      const label = create ? 'Create account' : 'Reset password'
      const password = (create ? 'Aa' : 'Bb') + key.slice(0, 4)
      if (create) await button(page, label).click()
      else await button(page.getByRole('row').filter({ hasText: username }), label).click()
      if (create) await page.getByLabel('Username').fill(username)
      await page.getByLabel('New password').fill(password)
      const confirm = page.getByLabel('Confirm password')
      await expect(confirm).toHaveValue('')
      await confirm.fill('wrong!')
      await button(modal(page), label).click()
      await expect(page.getByRole('alert')).toHaveText('Passwords do not match.')
      expect(mutations).toHaveLength(create ? 0 : 1)
      await confirm.fill(password.toUpperCase())
      await button(modal(page), label).click()
      await expect(page.getByText(create ? 'Account created.' : 'Password reset.')).toBeVisible()
      expect(mutations.at(-1)).toEqual(create ? ['op', 'password', 'username'] : ['id', 'op', 'password'])
      await user.goto('/')
      await user.locator('.brand').click({ clickCount: 5 })
      await user.getByLabel('Username').fill(username)
      await user.getByLabel('Password', { exact: true }).fill(password.toLowerCase())
      await button(user, 'Sign in').click()
      await expect(user.getByText('Choose Save to Cloud to store your first project here.')).toBeVisible()
      await expect(accounts(user)).toHaveCount(0)
      await button(user, 'Sign out').click()
      await expect(modal(user)).toHaveCount(0)
    }
  } finally {
    await user.close()
  }
})

test('Cloud Sync preserves canvas names, tab order, removal and an empty project across reopen', async ({
  page,
}) => {
  await page.goto('/')
  test.setTimeout(120000)
  await rename(page, 'Canvas lifecycle')
  await button(page, 'Add state').click()
  await signIn(page)
  await page.keyboard.press('Escape')
  await enableSync(page)
  const tab = (name) => page.getByRole('tab', { name, exact: true })
  const action = async (name, label) => {
    await tab(name).click({ button: 'right' })
    await page.getByRole('menuitem', { name: label, exact: true }).click()
  }
  const saved = async (change) => {
    // The wait starts before the gesture and includes the 3s sync debounce.
    const request = page.waitForResponse(
      (r) => r.url().includes('/api/private/projects/') && r.request().method() === 'PUT',
      { timeout: 15000 },
    )
    await change()
    expect((await request).status()).toBe(200)
    await expect(page.locator('.save-status')).toHaveText('Saved to cloud')
    await button(page, 'My Projects').click()
    await page.locator('[title="Open Canvas lifecycle"]').click()
    await expect(modal(page)).toHaveCount(0)
    await expect(button(page, 'Cloud Sync')).toHaveAttribute('aria-pressed', 'true')
  }
  await saved(async () => {
    await action(/^V01 /, 'Rename')
    const name = page.locator('.version-bar').getByLabel('New version name')
    await name.fill('Initial')
    await name.press('Enter')
  })
  await expect(tab('Initial')).toBeVisible()
  await saved(() => action('Initial', 'Duplicate'))
  const tabs = page.locator('.vb-tab')
  const second = tab(/^V02 /)
  await expect(tabs).toHaveText([/^V02 /, 'Initial'])
  await expect(second).toHaveAttribute('aria-selected', 'true')
  await saved(async () => {
    await tab('Initial').dragTo(second, { targetPosition: { x: 8, y: 12 } })
    await expect(tabs).toHaveText(['Initial', /^V02 /])
  })
  await expect(tabs).toHaveText(['Initial', /^V02 /])
  await expect(second).toHaveAttribute('aria-selected', 'true')
  await saved(async () => {
    await action('Initial', 'Delete')
    await button(modal(page), 'Delete').click()
  })
  await expect(tabs).toHaveCount(1)
  await expect(page.locator('svg.drawing [data-state]')).toHaveCount(1)
  await saved(async () => {
    await action(/^V02 /, 'Delete')
    await button(modal(page), 'Delete').click()
  })
  await expect(tabs).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Create your first canvas' })).toBeVisible()
})
