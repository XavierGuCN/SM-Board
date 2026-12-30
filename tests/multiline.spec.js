import { test, expect } from '@playwright/test'
import { saveProjectJSON, seedCanvas } from './fixtures.js'
import { readFile } from 'node:fs/promises'

test.use({ viewport: { width: 1440, height: 900 } })

const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const field = (scope, name) => scope.getByRole('textbox', { name, exact: true })
const firstState = (page) => page.locator('svg.drawing [data-state=n0]')
const condition = '[data-edge=e0] .edge-condition'
const outputs = '[data-state=n0] .output'
const compact = (s) => s.replace(/\s/g, '')

// Use Enter itself as well as pasted text, so a field which blurs or submits
// the form on Enter cannot pass by accepting a programmatic multiline value.
async function enterLines(page, editor, first, rest) {
  await editor.fill(first)
  await editor.press('End')
  await editor.press('Enter')
  await expect(editor).toBeFocused()
  await page.keyboard.insertText(rest)
  const text = first + '\n' + rest
  await expect(editor).toHaveValue(text)
  await editor.blur()
  return text
}

async function download(page, format) {
  await button(page, 'Export').click()
  const pending = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: format }).click()
  return readFile(await (await pending).path(), 'utf8')
}

// Inspect painted text only. A full value in a tooltip or aria-label does
// not help someone reading the graph, either in the editor or in an export.
async function checkDiagram(page, selector, value) {
  const screen = page.locator('svg.drawing ' + selector)
  const visible = await screen.evaluateAll((nodes) =>
    nodes
      .map((n) =>
        n.matches('text,tspan')
          ? n.textContent
          : [...n.querySelectorAll('text')].map((t) => t.textContent).join(''),
      )
      .join(''),
  )
  expect(compact(visible)).toContain(compact(value))
  expect(visible).not.toMatch(/…|\.\.\./)
  const svg = await download(page, /SVG/)
  const exported = await page.evaluate((markup) => {
    const doc = new DOMParser().parseFromString(markup, 'image/svg+xml')
    return [...doc.querySelectorAll('text')].map((n) => n.textContent).join('')
  }, svg)
  expect(compact(exported)).toContain(compact(value))
}

test.beforeEach(async ({ page }) => {
  await seedCanvas(page)
  await page.goto('/')
  await expect(firstState(page)).toBeVisible()
})

test('长转移条件只在手动换行处分行，刷新与导出时显示完整内容', async ({ page }) => {
  const label = page.locator('svg.drawing ' + condition)
  const bg = page.locator('svg.drawing [data-edge=e0] .edge-bg')
  const height = () => bg.evaluate((el) => el.getBBox().height)
  const initialHeight = await height()
  await label.first().click()
  const value = await enterLines(
    page,
    field(page, 'Transition condition'),
    'request_valid && (count < limit) && condition_alpha && condition_beta && !blocked',
    '  && 等待完成 && condition_gamma',
  )
  await page.reload()
  await expect(label.first()).toBeVisible()
  expect(await height()).toBe(initialHeight + 18)
  expect(await bg.evaluate((el) => el.getBBox().width)).toBeGreaterThan(500)
  await expect(label.locator('> tspan[y]')).toHaveCount(2)
  await checkDiagram(page, condition, value)
  const doc = JSON.parse(await saveProjectJSON(page))
  expect(doc.transitions.find((t) => t.id === 'e0').label).toBe(value)
})

test('侧栏和信号表可双向编辑多行输出，保留缩进、空行、引号和长值', async ({ page }) => {
  await firstState(page).click()
  const side = field(page, 'sig_0 output')
  const before = await firstState(page)
    .locator('.node-base')
    .evaluate((el) => el.getBBox().height)
  const input = await enterLines(page, side, 'request_valid', '  && permit')
  await button(page, 'Output signals').click()
  const dialog = page.getByRole('dialog')
  const cell = field(dialog, 'STATE_0 · sig_0')
  await expect(cell).toHaveValue(input)
  const value = await enterLines(
    page,
    cell,
    'select_mode("safe", 1)',
    '\n  very_long_value_to_check_automatic_line_wrapping && !blocked',
  )
  await button(dialog, 'Save changes').click()
  await expect(side).toHaveValue(value)
  await page.reload()
  await expect(firstState(page)).toBeVisible()
  expect(
    await firstState(page)
      .locator('.node-base')
      .evaluate((el) => el.getBBox().height),
  ).toBeGreaterThan(before)
  await checkDiagram(page, outputs, value)
  const doc = JSON.parse(await saveProjectJSON(page))
  expect(doc.states.find((s) => s.id === 'n0').values.sig_0).toBe(value)
  const csv = await download(page, /CSV/)
  expect(csv.replace(/\r\n/g, '\n')).toContain('"' + value.replace(/"/g, '""') + '"')
})

test('新增信号的多行默认值不提前提交，已有状态、侧栏和项目均保留原文', async ({ page }) => {
  await button(page, 'Output signals').click()
  const dialog = page.getByRole('dialog')
  await button(dialog, 'Add signal').click()
  await field(dialog, 'Signal name').fill('permit_out')
  const value = await enterLines(page, field(dialog, 'Default value'), '  permit', '  && sig_7  ')
  await button(dialog, 'Add signal').click()
  for (const name of ['STATE_0', 'STATE_1'])
    await expect(field(dialog, name + ' · permit_out')).toHaveValue(value)
  await button(dialog, 'Save changes').click()
  await page.reload()
  await firstState(page).click()
  await expect(field(page, 'permit_out output')).toHaveValue(value)
  const doc = JSON.parse(await saveProjectJSON(page))
  const signal = doc.signals.find((s) => s.name === 'permit_out')
  expect(signal.defaultValue).toBe(value)
  for (const state of doc.states) expect(state.values[signal.id]).toBe(value)
})
