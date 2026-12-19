import { test, expect } from '@playwright/test'

test('首次打开从空白画布开始，新增的状态从 S1 起连续编号，刷新后保留', async ({ page }) => {
  await page.goto('/')
  const start = page.locator('.empty-board')
  await expect(start).toBeVisible()
  const storage = () => page.evaluate(() => JSON.parse(localStorage.getItem('stateflow.editor.project.v1')))
  await expect.poll(storage).toMatchObject({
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
  await expect(nodes.locator('.state-code')).toHaveText(['S1'])
  await nodes.locator('.node-base').hover()
  await page.locator('[data-quick-add=bottom]').click()
  await expect(nodes.locator('.state-code')).toHaveText(['S1', 'S2'])
  await expect(nodes.locator('.state-name')).toHaveText(['STATE_1', 'STATE_2'])
  await expect.poll(async () => (await storage()).states.length).toBe(2)
  await page.reload()
  await expect(nodes.locator('.state-code')).toHaveText(['S1', 'S2'])
  await expect(page.locator('svg.drawing [data-edge]')).toHaveCount(1)
})
