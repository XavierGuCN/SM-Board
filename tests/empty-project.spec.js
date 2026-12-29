import { test, expect } from '@playwright/test'
import { fixture } from './fixtures.js'

const storage = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('stateflow.editor.project.v1')))

async function expectInitialGlobal(page) {
  const drawing = page.locator('svg.drawing')
  const condition = drawing.locator('.global-box')
  await expect(condition).toHaveCount(1)
  const initial = drawing.locator('[data-initial=true]')
  const id = await initial.getAttribute('data-state')
  const from = await condition.getAttribute('data-text')
  await expect
    .poll(() => storage(page))
    .toMatchObject({
      initial: id,
      texts: [{ id: from, role: 'global', anchor: { id, ax: -1, ay: 0, dx: -120, dy: 0 } }],
      transitions: expect.arrayContaining([expect.objectContaining({ from, to: id })]),
    })
  // Measure the facing edges in canvas units so the check also works after auto-fit.
  const layout = await drawing.evaluate((svg) => {
    function frame(selector, base) {
      const node = svg.querySelector(selector)
      const { e: x, f: y } = node.transform.baseVal.getItem(0).matrix
      const { width, height } = node.querySelector(base).getBBox()
      return { left: x, right: x + width, centerY: y + height / 2 }
    }
    const state = frame('[data-initial=true]', '.node-base')
    const box = frame('.global-box', '.text-base')
    return { gap: state.left - box.right, offset: state.centerY - box.centerY }
  })
  expect(layout).toEqual({ gap: 120, offset: 0 })
  await expect(drawing.locator('.edge-line[stroke-dasharray][marker-end]')).toHaveCount(1)
}

test('首次打开从零画布起始页开始，新增的状态从 S0 起连续编号，刷新后保留', async ({ page }) => {
  await page.goto('/')
  const start = page.locator('.empty-board')
  await expect(start).toBeVisible()
  await expect
    .poll(() => storage(page))
    .toMatchObject({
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
  await expectInitialGlobal(page)
  await nodes.locator('.node-base').hover()
  await page.locator('[data-quick-add=bottom]').click()
  await expect(nodes.locator('.state-code')).toHaveText(['S0', 'S1'])
  await expect(nodes.locator('.state-name')).toHaveText(['STATE_0', 'STATE_1'])
  const gap = await nodes.evaluateAll(([first, second]) => {
    const top = (node) => node.transform.baseVal.getItem(0).matrix.f
    return top(second) - top(first) - first.querySelector('.node-base').getBBox().height
  })
  expect(gap).toBe(80)
  await expect.poll(async () => (await storage(page)).states.length).toBe(2)
  await page.reload()
  await expect(nodes.locator('.state-code')).toHaveText(['S0', 'S1'])
  await expectInitialGlobal(page)
  await expect(page.locator('svg.drawing [data-edge]')).toHaveCount(2)
  const { states, transitions } = await storage(page)
  expect(transitions).toContainEqual(expect.objectContaining({ from: states[0].id, to: states[1].id }))
})

test('Placing the first state on an empty canvas creates and undoes its global condition in one step', async ({
  page,
}) => {
  await page.goto('/')
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  await click('Create canvas')
  await click('Add state (S)')
  const drawing = page.locator('svg.drawing')
  const { width, height } = await drawing.boundingBox()
  await drawing.click({ position: { x: width * 0.77, y: height * 0.65 } })
  await expectInitialGlobal(page)
  const created = await storage(page)
  await click('Undo')
  await expect(page.locator('.empty-board')).toBeVisible()
  await expect
    .poll(() => storage(page))
    .toMatchObject({ initial: '', states: [], texts: [], transitions: [] })
  await click('Redo')
  await expectInitialGlobal(page)
  expect(await storage(page)).toMatchObject({ initial: created.initial, transitions: created.transitions })
})

test('Replacing the only state reconnects the existing reset without stacking duplicate boxes', async ({
  page,
}) => {
  await page.goto('/')
  await page.locator('.project-start').getByRole('button', { name: 'Add state' }).click()
  await expectInitialGlobal(page)
  const created = await storage(page)
  const tableButton = (name) => page.getByRole('button', { name, exact: true }).click()
  await tableButton('Transition table')
  await page.locator('.td-state-title .td-delete').click()
  await expect(page.locator('.td-state')).toHaveCount(0)
  await tableButton('Add state')
  await page.keyboard.press('Enter')
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click()
  await expectInitialGlobal(page)
  const replaced = await storage(page)
  expect(replaced.initial).not.toBe(created.initial)
  expect(replaced.texts[0].id).toBe(created.texts[0].id)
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
  await expect(page.locator('svg.drawing [data-text]')).toHaveCount(fixture.texts.length)
  await expect(page.locator('svg.drawing [data-edge]')).toHaveCount(fixture.transitions.length)
  await expect(page.getByRole('button', { name: 'Project menu' })).toContainText(fixture.name)
})
