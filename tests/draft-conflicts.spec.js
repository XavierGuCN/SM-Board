import { test, expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { mainSlot, copyPrefix } from '../src/workspaceStorage.js'

test.use({ viewport: { width: 1520, height: 900 } })
const button = (p, name) => p.getByRole('button', { name, exact: true })
const read = (p) => p.evaluate((slot) => JSON.parse(localStorage.getItem(slot)), mainSlot)
async function nameProject(p, name, create = false) {
  await button(p, 'Project menu').click()
  await p.getByRole('menuitem', { name: create ? 'New project' : 'Rename' }).click()
  await p.getByLabel('Project name', { exact: true }).fill(name)
  await button(p.getByRole('dialog'), create ? 'Create' : 'Save').click()
  await expect(button(p, 'Project menu')).toHaveText(name)
}

for (const separate of [true, false]) {
  test(
    'a late save cannot roll back another tab editing ' + (separate ? 'a new project' : 'the same project'),
    async ({ page, context }) => {
      const userId = randomUUID()
      const item = { id: randomUUID(), name: 'Alpha', revision: 1 }
      await context.addInitScript(() => localStorage.setItem('smboard.private.browser.v1', 'local-fixture'))
      await context.route('**/api/private/session', (r) =>
        r.fulfill({
          json: {
            authenticated: true,
            username: 'fixture',
            userId,
            expiresAt: Date.now() + 3600000,
          },
        }),
      )
      await context.route('**/api/private/projects', (r) => r.fulfill({ json: item }))
      let held
      await context.route('**/api/private/projects/*', (r) => {
        held = r
      })
      await page.goto('/')
      await nameProject(page, 'Alpha')
      await button(page, 'Save to Cloud').click()
      await button(page.getByRole('dialog'), 'Save to Cloud').click()
      await expect.poll(async () => (await read(page))._cloud?.revision).toBe(1)
      const other = await context.newPage()
      await other.goto('/')
      await expect(button(other, 'Project menu')).toHaveText('Alpha')
      await nameProject(page, 'Alpha final')
      await button(page, 'Save to Cloud').click()
      await expect.poll(() => held?.request().method()).toBe('PUT')
      await expect.poll(async () => (await read(page)).name).toBe('Alpha final')
      await nameProject(other, 'Beta', separate)
      await button(other, 'Add state').click()
      await expect.poll(async () => (await read(other)).states.length).toBe(1)
      const before = await read(other)
      expect(before.name).toBe('Beta')
      expect(!!before._cloud).toBe(!separate)
      await held.fulfill({ json: { ...item, name: 'Alpha final', revision: 2 } })
      await expect(button(page, 'Save to Cloud')).toBeEnabled()
      await expect(page.locator('.save-status')).toContainText('Draft changed elsewhere')
      expect(await read(other)).toEqual(before)
      await other.reload()
      await expect(button(other, 'Project menu')).toHaveText('Beta')
      await expect(other.locator('svg.drawing [data-state]')).toHaveCount(1)
      const recovered = await other.evaluate(
        (prefix) =>
          Object.keys(localStorage)
            .filter((key) => key.startsWith(prefix))
            .map((key) => JSON.parse(localStorage.getItem(key))),
        copyPrefix,
      )
      expect(recovered).toHaveLength(1)
      expect(recovered[0].name).toBe('Alpha final (Recovered)')
      expect(recovered[0].projectId).not.toBe(before.projectId)
      expect(recovered[0]._cloud).toBeUndefined()
      await button(other, 'Project menu').click()
      await other.getByRole('menuitem', { name: 'Local copies' }).click()
      await other.getByRole('link', { name: 'Alpha final (Recovered)' }).click()
      await expect(button(other, 'Project menu')).toHaveText('Alpha final (Recovered)')
      expect(await read(other)).toEqual(before)
    },
  )
}

test('concurrent saves preserve both canvases and recovery storage failures leave the winner intact', async ({
  page,
  context,
}) => {
  await page.goto('/')
  await nameProject(page, 'Base')
  const other = await context.newPage()
  await other.goto('/')
  await expect(button(other, 'Project menu')).toHaveText('Base')
  await Promise.all([nameProject(page, 'Left'), nameProject(other, 'Right')])
  const names = () =>
    page.evaluate(
      ({ mainSlot, copyPrefix }) =>
        Object.keys(localStorage)
          .filter((k) => k === mainSlot || k.startsWith(copyPrefix))
          .map((k) => JSON.parse(localStorage.getItem(k)).name.replace(' (Recovered)', ''))
          .sort(),
      { mainSlot, copyPrefix },
    )
  await expect.poll(names).toEqual(['Left', 'Right'])
  const winner = await read(page)
  const older = winner.name === 'Left' ? other : page
  await expect(older.locator('.save-status')).toHaveText('Draft changed elsewhere')
  await older.evaluate((prefix) => {
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith(prefix)) throw new DOMException('Full', 'QuotaExceededError')
      return write.call(this, key, value)
    }
  }, copyPrefix)
  await nameProject(older, 'Out of space')
  await expect(older.locator('.save-status')).toHaveText('Unsaved')
  expect(await read(older)).toEqual(winner)
  expect(await names()).toEqual(['Left', 'Right'])
})
