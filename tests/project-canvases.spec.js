import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { fixture } from './fixtures.js'

const button = (page, name) => page.getByRole('button', { name, exact: true })
const tabs = (page) => page.locator('.version-bar [role=tab]')
const tab = (page, name) => page.getByRole('tab', { name, exact: true })
const home = (page) => page.getByRole('heading', { name: 'Create your first canvas' })
const storage = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('stateflow.editor.project.v1')))
const snapshot = async (page) => {
  await button(page, 'Version history').click()
  const download = page.waitForEvent('download')
  await button(page, 'Back up history').click()
  const result = JSON.parse(await readFile(await (await download).path(), 'utf8'))
  await button(page, 'Close').click()
  return result
}
const load = async (page, project) => {
  await page.locator('input[type=file]').setInputFiles({
    buffer: Buffer.from(JSON.stringify(project)),
    mimeType: 'application/json',
    name: 'design.json',
  })
  await button(page.getByRole('dialog'), 'Import project').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}
async function menu(page, name, action) {
  await tab(page, name).click({ button: 'right' })
  await page.getByRole('menuitem', { name: action, exact: true }).click()
}
async function remove(page, name) {
  await menu(page, name, 'Delete')
  await button(page.getByRole('dialog'), 'Delete').click()
  await expect(tab(page, name)).toHaveCount(0)
}
test('First canvas can be named, starred, compared and deleted without resurrecting a draft', async ({
  page,
}) => {
  await page.goto('/')
  await expect(home(page)).toBeVisible()
  await expect(tabs(page)).toHaveCount(0)
  await page.getByLabel('Canvas name').fill('上电时序')
  await button(page, 'Add state').click()
  await expect(tab(page, '上电时序')).toHaveAttribute('aria-selected', 'true')
  await button(page, 'Manage version 上电时序').click()
  await page.getByRole('menuitem', { name: 'Rename' }).click()
  const name = page.locator('.version-bar').getByLabel('New version name')
  await name.fill('Power up')
  await name.press('Enter')
  await menu(page, 'Power up', 'Star')
  await expect(tab(page, 'Power up').locator('svg')).toHaveCount(1)
  await page.reload()
  await expect(tab(page, 'Power up').locator('svg')).toHaveCount(1)
  await menu(page, 'Power up', 'Duplicate')
  const second = tab(page, /^V02 /)
  await expect(second).toHaveAttribute('aria-selected', 'true')
  await page.locator('svg.drawing .node-base').click()
  await page.getByLabel('State name', { exact: true }).fill('NEW_STATE')
  await menu(page, 'Power up', 'Compare')
  await expect(page.getByLabel('Base version', { exact: true }).locator('option:checked')).toContainText(
    'Power up',
  )
  await expect(page.locator('.version-diff')).toContainText('NEW_STATE')
  await button(page, 'Close').click()
  const full = await snapshot(page)
  expect(full.firstCanvas).toEqual({ name: 'Power up', starred: true })
  expect(full.active).toBe(1)
  expect(full.project.states[0].name).toBe('STATE_0')
  await remove(page, 'Power up')
  await expect(second).toHaveAttribute('aria-selected', 'true')
  await page.reload()
  await expect(tabs(page)).toHaveCount(1)
  const kept = await snapshot(page)
  expect(kept.project.states).toHaveLength(0)
  expect(kept.firstCanvas).toBeNull()
  expect(kept.versions[0].doc.verticalGap).toBe(80)
  await load(page, kept)
  await expect(tabs(page)).toHaveCount(1)
  await expect(page.locator('.state-name').first()).toHaveText('NEW_STATE')
  await button(page, 'Version history').click()
  await button(page, 'Delete version').click()
  await expect(page.getByText(/permanently deletes the last canvas/)).toBeVisible()
  await button(page.getByRole('dialog', { name: 'Delete version' }), 'Delete').click()
  await expect(home(page)).toBeVisible()
  await page.reload()
  await expect(home(page)).toBeVisible()
  await expect(tabs(page)).toHaveCount(0)
  const empty = await snapshot(page)
  expect(empty.firstCanvas).toBeNull()
  expect(empty.versions).toHaveLength(0)
  await load(page, empty)
  await expect(home(page)).toBeVisible()
  await button(page, 'New canvas').click()
  await expect(page.getByLabel('Vertical gap', { exact: true })).toHaveValue('80')
  await button(page, 'Add version').click()
  await expect(tab(page, /^V03 /)).toBeVisible()
  await expect(tab(page, /^V04 /)).toHaveAttribute('aria-selected', 'true')
  await load(page, full)
  await expect(second).toHaveAttribute('aria-selected', 'true')
  await tab(page, 'Power up').click()
  await expect(page.locator('.state-name').first()).toHaveText('STATE_0')
  await remove(page, 'Power up')
  await expect(second).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('.state-name').first()).toHaveText('NEW_STATE')
})
test('Deleting a single legacy draft keeps the same project and starts the next canvas cleanly', async ({
  page,
}) => {
  await page.goto('/')
  await load(page, fixture)
  const id = (await storage(page)).projectId
  await menu(page, 'Working draft', 'Delete')
  await button(page, 'Cancel').click()
  await expect(page.locator('svg.drawing [data-state]')).toHaveCount(fixture.states.length)
  await remove(page, 'Working draft')
  await expect(home(page)).toBeVisible()
  await page.keyboard.press('Control+z')
  await expect(home(page)).toBeVisible()
  expect(await storage(page)).toMatchObject({
    name: fixture.name,
    projectId: id,
    states: [],
    signals: [],
    _firstCanvas: null,
  })
  await page.getByLabel('Canvas name').fill('Next')
  await button(page, 'Create canvas').click()
  await expect(tab(page, 'Next')).toBeVisible()
  await expect(page.locator('.empty-board')).toContainText('Add your first state')
  await page.reload()
  await expect(tab(page, 'Next')).toBeVisible()
  await button(page, 'Add state').click()
  await expect(page.locator('.state-code')).toHaveText('S0')
  expect((await storage(page)).projectId).toBe(id)
})

test('Standalone JSON retains the active canvas without reviving deleted tabs', async ({ page }) => {
  await page.addInitScript(() => {
    delete window.showSaveFilePicker
  })
  const file = async () => {
    const download = page.waitForEvent('download')
    await page.keyboard.press('Control+s')
    return JSON.parse(await readFile(await (await download).path(), 'utf8'))
  }
  await page.goto('/')
  await page.getByLabel('Canvas name').fill('Control')
  await button(page, 'Add state').click()
  const first = await file()
  expect(first.canvas).toEqual({ name: 'Control', starred: false })
  await load(page, first)
  await expect(tab(page, 'Control')).toBeVisible()
  await menu(page, 'Control', 'Duplicate')
  await expect(tab(page, /^V02 /)).toHaveAttribute('aria-selected', 'true')
  await remove(page, 'Control')
  const remaining = await file()
  expect(remaining.canvas.name).toMatch(/^V02 /)
  await load(page, remaining)
  await expect(tabs(page)).toHaveCount(1)
  await expect(tab(page, /^V02 /)).toBeVisible()
  await expect(page.locator('.state-code')).toHaveText('S0')
  await remove(page, /^V02 /)
  const empty = await file()
  expect(empty.canvas).toBeNull()
  await load(page, empty)
  await expect(home(page)).toBeVisible()
  await expect(tabs(page)).toHaveCount(0)
})

test('Plus creates empty consecutive canvases and dragging changes only the tab order', async ({ page }) => {
  await page.goto('/')
  const today = await page.evaluate(() => {
    const d = new Date()
    return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
  })
  const names = [1, 2, 3, 4].map((n) => 'V0' + n + ' ' + today)
  const [a, b, c, d] = names
  const plus = () => button(page, 'Add version').click()
  const selected = (name) => expect(tab(page, name)).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByLabel('Canvas name')).toHaveValue(a)
  await button(page, 'Add state').click()
  await selected(a)
  const projectId = (await storage(page)).projectId
  await plus()
  await selected(b)
  await expect(page.locator('.empty-board')).toBeVisible()
  expect(await storage(page)).toMatchObject({
    projectId,
    states: [],
    signals: [],
    transitions: [],
    texts: [],
    groups: [],
    initial: '',
  })
  await menu(page, a, 'Duplicate')
  await selected(c)
  await expect(page.locator('.state-code')).toHaveText('S0')
  await expect(tabs(page)).toHaveText([c, b, a])
  await tab(page, a).dragTo(tab(page, c), { targetPosition: { x: 5, y: 10 } })
  await expect(tabs(page)).toHaveText([a, c, b])
  await selected(c)
  await page.reload()
  await expect(tabs(page)).toHaveText([a, c, b])
  await selected(c)
  await tab(page, b).click()
  await expect(page.locator('.empty-board')).toBeVisible()
  await plus()
  await expect(tabs(page)).toHaveText([d, a, c, b])
  await selected(d)
  await tab(page, c).click()
  const history = await snapshot(page)
  expect(history.tabOrder).toEqual([3, 0, 2, 1])
  await load(page, history)
  await expect(tabs(page)).toHaveText([d, a, c, b])
  await selected(c)
  await expect(page.locator('.state-code')).toHaveText('S0')
  await remove(page, c)
  await selected(b)
  await expect(page.locator('.empty-board')).toBeVisible()
  await tab(page, a).click()
  await expect(page.locator('.state-code')).toHaveText('S0')
})
