import { test, expect } from '@playwright/test'
import fs from 'node:fs/promises'
import { fixture, seedCanvas } from './fixtures.js'

test.use({ viewport: { width: 1440, height: 900 } })
const button = (page, name) => page.getByRole('button', { name, exact: true }).click()
const ids = fixture.states.map((s) => s.id)
const codes = fixture.states.map((s) => s.code)
const names = fixture.states.map((s) => s.name)
const sidebarNames = (page) => page.locator('.state-section .nav-state .state-list-name')
const sidebar = (page) => page.locator('.state-section .nav-state .code')
const order = (page) => page.locator('.order-entry .order-code')
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('stateflow.editor.project.v1')))
const positions = (page) =>
  page
    .locator('.node')
    .evaluateAll((nodes) =>
      Object.fromEntries(nodes.map((n) => [n.dataset.state, n.getAttribute('transform')])),
    )
const column = (page) =>
  page.locator('.node').evaluateAll((nodes) =>
    nodes
      .map((n) => [n.dataset.state, n.transform.baseVal.getItem(0).matrix.f])
      .sort((a, b) => a[1] - b[1])
      .map(([id]) => id),
  )
test.beforeEach(async ({ page }) => {
  await seedCanvas(page)
  await page.goto('/')
  await expect(sidebar(page)).toHaveText(codes)
})
test('状态顺序弹窗支持拖动、上移、还原、取消和应用。可按新顺序纵向排列并撤销', async ({ page }) => {
  const original = await positions(page)
  await button(page, 'State order')
  const rows = page.locator('.order-entry')
  await rows.nth(3).dragTo(rows.first())
  const orderNames = page.locator('.order-entry .order-name')
  await expect(order(page)).toHaveText(codes)
  await expect(orderNames).toHaveText(['STATE_3', 'STATE_0', 'STATE_1', 'STATE_2', ...names.slice(4)])
  await button(page, 'Reset')
  await expect(order(page)).toHaveText(codes)
  await expect(orderNames).toHaveText(names)
  await button(page, 'Move S1 up')
  await button(page, 'Cancel')
  await expect(sidebar(page)).toHaveText(codes)
  await expect(sidebarNames(page)).toHaveText(names)
  await button(page, 'Reorder states')
  await button(page, 'Move S2 up')
  await page.getByRole('checkbox', { name: 'Arrange vertically in this order' }).click()
  await button(page, 'Apply order')
  const sorted = ['STATE_0', 'STATE_2', 'STATE_1', ...names.slice(3)]
  await expect(sidebar(page)).toHaveText(codes)
  await expect(sidebarNames(page)).toHaveText(sorted)
  expect(await column(page)).toEqual(['n0', 'n2', 'n1', ...ids.slice(3)])
  await button(page, 'Undo')
  expect(await positions(page)).toEqual(original)
  await expect(sidebar(page)).toHaveText(codes)
  await expect(sidebarNames(page)).toHaveText(names)
  await button(page, 'Redo')
  await page.reload()
  await expect(sidebar(page)).toHaveText(codes)
  await expect(sidebarNames(page)).toHaveText(sorted)
  expect(await column(page)).toEqual(['n0', 'n2', 'n1', ...ids.slice(3)])
})
test('侧栏拖动后按新顺序编号，保留位置、初始状态、转移和输出，支持撤销和 CSV 导出', async ({ page }) => {
  const initial = await saved(page)
  const original = await positions(page)
  const rows = page.locator('.state-section .nav-state')
  await rows.last().scrollIntoViewIfNeeded()
  await rows.first().dragTo(rows.nth(2))
  const sorted = ['STATE_1', 'STATE_2', 'STATE_0', ...names.slice(3)]
  const sortedIds = ['n1', 'n2', 'n0', ...ids.slice(3)]
  await expect(sidebarNames(page)).toHaveText(sorted)
  await expect(sidebar(page)).toHaveText(codes)
  expect(await positions(page)).toEqual(original)
  const updated = await saved(page)
  expect(updated.initial).toBe('n0')
  expect(updated.transitions).toEqual(initial.transitions)
  expect(updated.states).toEqual(
    sortedIds.map((id, i) => ({ ...initial.states.find((s) => s.id === id), code: codes[i] })),
  )
  const canvasCode = (id) => page.locator('[data-state="' + id + '"] .state-code')
  for (const [i, id] of sortedIds.entries()) await expect(canvasCode(id)).toHaveText(codes[i])
  await button(page, 'Undo')
  await expect(sidebarNames(page)).toHaveText(names)
  await expect(canvasCode('n0')).toHaveText('S0')
  expect((await saved(page)).states).toEqual(initial.states)
  await button(page, 'Redo')
  await expect(sidebarNames(page)).toHaveText(sorted)
  await page.reload()
  await expect(sidebarNames(page)).toHaveText(sorted)
  await expect(sidebar(page)).toHaveText(codes)
  await expect(canvasCode('n0')).toHaveText('S2')
  await button(page, 'Export')
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: /CSV/ }).click(),
  ])
  const lines = (await fs.readFile(await file.path(), 'utf8')).trim().split(/\r?\n/)
  expect(lines.slice(1).map((line) => line.split('"')[1])).toEqual(codes)
  expect(lines.slice(1).map((line) => line.split('"')[3])).toEqual(sorted)
  await button(page, 'Vertical layout')
  expect(await column(page)).toEqual(sortedIds)
})
test('状态属性可以指定位置，信号表同步显示新顺序', async ({ page }) => {
  await page.locator('[data-state=n2]').click()
  const field = page.getByRole('combobox', { name: 'State order', exact: true })
  await field.selectOption({ label: '1' })
  await expect(field).toHaveValue('0')
  await expect(page.getByLabel('State ID', { exact: true })).toHaveValue('0')
  await expect(page.locator('[data-state=n2] .state-code')).toHaveText('S0')
  await button(page, 'Output signals')
  await expect(page.locator('.sm-state')).toHaveText(codes)
  await expect(page.locator('.sm-state-name')).toHaveText(['STATE_2', 'STATE_0', 'STATE_1', ...names.slice(3)])
  await expect(page.getByRole('textbox', { name: 'STATE_2 · sig_2', exact: true })).toHaveValue("8'hA0")
})

test('State search disables drag, accessible reorder shortcuts and Alt+arrows together', async ({ page }) => {
  const before = await saved(page)
  await button(page, 'Search states')
  const filter = page.locator('.state-search')
  await filter.fill('STATE_3')
  const row = page.locator('.state-section .nav-state').filter({ hasText: 'STATE_3' })
  await expect(sidebarNames(page)).toHaveText(['STATE_3'])
  await expect(row).not.toHaveAttribute('data-order-id')
  await expect(row).not.toHaveAttribute('aria-keyshortcuts')
  await expect(row).not.toHaveAttribute('title', /Drag|Alt/)
  for (const key of ['Alt+ArrowUp', 'Alt+ArrowDown']) {
    await row.press(key)
    expect(await saved(page)).toEqual(before)
  }
  await filter.clear()
  await expect(row).toHaveAttribute('data-order-id', 'n3')
  await expect(row).toHaveAttribute('aria-keyshortcuts', 'Alt+ArrowUp Alt+ArrowDown')
  await row.press('Alt+ArrowUp')
  await expect(sidebarNames(page).nth(2)).toHaveText('STATE_3')
  await expect.poll(async () => (await saved(page)).states[2].id).toBe('n3')
})
