import { test, expect } from '@playwright/test'
import { fixture } from './fixtures.js'

test('首次打开从零画布起始页开始，新增的状态从 S0 起连续编号，刷新后保留', async ({ page }) => {
  await page.goto('/')
  const start = page.locator('.empty-board')
  await expect(start).toBeVisible()
  const storage = () => page.evaluate(() => JSON.parse(localStorage.getItem('stateflow.editor.project.v1')))
  await expect.poll(storage).toMatchObject({
    verticalGap: 80,
    states: [],
    signals: [],
    texts: [],
    transitions: [],
    groups: [],
    visible: [],
    initial: '',
  })
  const menu = page.getByRole('button', { name: 'Project menu' })
  await menu.click()
  await expect(page.getByRole('menuitem', { name: 'New project' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: /Load|Example/ })).toHaveCount(0)
  await menu.click()
  await start.getByRole('button', { name: 'Add state' }).click()
  const nodes = page.locator('svg.drawing [data-state]')
  await expect(nodes.locator('.state-code')).toHaveText(['S0'])
  await expect(nodes.locator('.state-name')).toHaveText(['STATE_0'])
  await expect(nodes).toHaveAttribute('data-initial', 'true')
  await nodes.locator('.node-base').hover()
  await page.locator('[data-quick-add=bottom]').click()
  await expect(nodes.locator('.state-code')).toHaveText(['S0', 'S1'])
  await expect(nodes.locator('.state-name')).toHaveText(['STATE_0', 'STATE_1'])
  const gap = await nodes.evaluateAll(([first, second]) => {
    const top = (node) => node.transform.baseVal.getItem(0).matrix.f
    return top(second) - top(first) - first.querySelector('.node-base').getBBox().height
  })
  expect(gap).toBe(80)
  await expect.poll(async () => (await storage()).states.length).toBe(2)
  await page.reload()
  await expect(nodes.locator('.state-code')).toHaveText(['S0', 'S1'])
  await expect(page.locator('svg.drawing [data-edge]')).toHaveCount(1)
})

test('The start screen offers JSON import below Add state and allows retry after cancellation', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.addInitScript(() => {
    delete window.showOpenFilePicker
    delete window.showSaveFilePicker
  })
  await page.goto('/')
  const start = page.locator('.empty-board')
  const add = start.getByRole('button', { name: 'Add state' })
  const open = start.getByRole('button', { name: /Import project/i })
  await expect(start.getByText('or', { exact: true })).toBeVisible()
  await expect(open).toBeInViewport({ ratio: 1 })
  const upper = await page.locator('.start-actions').boundingBox()
  const lower = await open.boundingBox()
  expect(lower.y).toBeGreaterThan(upper.y + upper.height)
  expect(lower.x + lower.width / 2).toBeCloseTo(upper.x + upper.width / 2, 0)

  const dialog = page.getByRole('dialog')
  async function pickFile() {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), open.click()])
    await chooser.setFiles({
      name: 'design.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(fixture)),
    })
    await expect(dialog).toContainText(fixture.name)
  }
  await pickFile()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await add.click({ trial: true })
  await pickFile()
  await dialog.getByRole('button', { name: 'Import project' }).click()
  await expect(start).toBeHidden()
  await expect(page.locator('svg.drawing [data-state]')).toHaveCount(fixture.states.length)
  await expect(page.getByRole('button', { name: 'Project menu' })).toContainText(fixture.name)
})
