import { test, expect } from '@playwright/test'
import { fixture, saveProjectJSON } from './fixtures.js'

const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const field = (scope, name) => scope.getByLabel(name, { exact: true })
const note = '计满后采样\nwait for ack & reload'

async function open(page) {
  const doc = structuredClone(fixture)
  doc.signals = []
  doc.visible = []
  for (const state of doc.states) state.values = {}
  await page.addInitScript((doc) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
  }, doc)
  await page.goto('/')
  await button(page, 'Output signals').click()
  return page.getByRole('dialog')
}

test('One counter is reused across states, with a synchronous reset and a commented complex branch', async ({
  page,
}) => {
  const table = await open(page)
  await button(table, 'FSM Counter').click()
  await button(table, 'Add signal').click()
  await expect(field(table, 'Bit width')).toHaveValue('16')
  await expect(field(table, 'Reset value presets').locator('option')).toHaveText(['Presets', '0', '1'])
  await field(table, 'Signal name').fill('watchdogtimer')
  await field(table, 'Reset condition').fill('reset_counter')
  await field(table, 'Reset value').fill('7')
  await button(table, 'Add signal').click()
  const presets = (i) => field(table, 'STATE_' + i + ' · watchdogtimer presets')
  await expect(presets(0)).toHaveValue('Hold')
  await expect(presets(0).locator('option')).toHaveText([
    'Presets',
    "Increment · watchdogtimer + 16'd1",
    'Reset to 7',
    'Hold',
    'Unused',
    'Complex Behav',
  ])
  await presets(0).selectOption('Increment')
  await presets(1).selectOption('Reset')
  await presets(2).selectOption('Complex Behav')
  await presets(3).selectOption('Unused')
  await expect(table.locator('.output-action')).toHaveCount(0)
  const description = field(table, 'STATE_2 · watchdogtimer behavior note')
  await description.fill(note)
  await button(table, 'Signals in rows').click()
  await expect(presets(3)).toHaveValue('Unused')
  await expect(description).toHaveValue(note)
  await button(table, 'FSM Output').click()
  await expect(description).toHaveCount(0)
  await button(table, 'Add signal').click()
  await field(table, 'Signal name').fill('o_ena')
  await expect(field(table, 'Default value presets').locator('option')).toHaveText(['Presets', '0', '1'])
  await button(table, 'Add signal').click()
  await field(table, 'STATE_1 · o_ena presets').selectOption('1')
  await field(table, 'STATE_3 · o_ena presets').selectOption('Hold')
  await field(table, 'STATE_4 · o_ena presets').selectOption('Complex Behav')
  await field(table, 'STATE_4 · o_ena behavior note').fill('Qualify enable')
  await button(table, 'All').click()
  await expect(description).toHaveValue(note)
  await button(table, 'Save changes').click()
  await expect(table).toHaveCount(0)
  await expect(page.locator('[data-state=n0] .output [data-field=value]')).toHaveText(['Increment', '0'])
  await page.reload()
  const saved = JSON.parse(await saveProjectJSON(page))
  expect(saved.signals[0]).toMatchObject({
    kind: 'counter',
    width: 16,
    defaultValue: '7',
    resetCondition: 'reset_counter',
  })
  expect(saved.states[2].outputNotes[saved.signals[0].id]).toEqual(note)
  expect(saved.states[3].values[saved.signals[0].id]).toBe('Unused')
  await page.locator('[data-state=n3] .node-base').click()
  await expect(field(page, 'watchdogtimer output presets')).toHaveValue('Unused')
  await button(page, 'Generate FSM code').click()
  const code = await table.locator('pre').textContent()
  expect(code).toContain('reg [15:0] watchdogtimer;')
  expect(code).toContain("watchdogtimer <= watchdogtimer + 16'd1;")
  expect(code).toContain('else if (reset_counter)')
  expect(code).toContain("watchdogtimer <= 16'd7;")
  expect(code).toContain("o_ena <= 1'b1;")
  expect(code).toContain('// 计满后采样')
  expect(code).toContain('// wait for ack & reload')
  expect(code).toContain('// Qualify enable')
  expect(code).not.toContain('<= Complex Behav')
  expect(code).not.toContain('Unused')
  await table.locator('.fsm-diagram [data-state=n3] .output-chip').first().click()
  await expect(table.locator('.fsm-line.active')).toHaveAttribute('data-role', 'output-hold')
  await expect(table.locator('.fsm-line.active')).toHaveAttribute('data-object', saved.signals[0].id)
  await button(table, 'Close').click()
  await button(page, 'Output signals').click()
  await button(table, 'Edit signal watchdogtimer').click()
  await button(table, 'FSM Output').click()
  await button(table, 'Apply to table').click()
  await expect(presets(3)).toHaveValue('Hold')
})

test('State sidebar presets edit the same output and preserve a deliberately blank value', async ({
  page,
}) => {
  const table = await open(page)
  await button(table, 'Add signal').click()
  await field(table, 'Signal name').fill('o_enable')
  await button(table, 'Add signal').click()
  await button(table, 'Save changes').click()
  await page.locator('[data-state=n1] .node-base').click()
  const preset = field(page, 'o_enable output presets')
  await expect(preset.locator('option')).toHaveText(['Presets', '0', '1', 'Hold', 'Complex Behav'])
  await preset.selectOption('Complex Behav')
  await field(page, 'o_enable behavior note').fill(note)
  await button(page, 'Manage').click()
  await expect(field(table, 'STATE_1 · o_enable behavior note')).toHaveValue(note)
  await button(table, 'Save changes').click()
  await preset.selectOption('1')
  const value = field(page, 'o_enable output')
  await value.fill('')
  await value.blur()
  await expect(value).toHaveValue('')
  const json = JSON.parse(await saveProjectJSON(page))
  expect(json.states[1].outputNotes).toBeUndefined()
  expect(json.states[1].values[json.signals[0].id]).toBe('')
})

test('Keep and set hints update from draft predecessors without changing the editable value', async ({
  page,
}) => {
  const table = await open(page)
  await button(table, 'Add signal').click()
  await field(table, 'Signal name').fill('o_en')
  await button(table, 'Add signal').click()
  const value = (i) => field(table, 'STATE_' + i + ' · o_en')
  const hint = (i) => table.locator('td[data-state-id=n' + i + '] .output-action')
  await expect(field(table, 'STATE_1 · o_en presets').locator('option')).toHaveText([
    'Presets',
    '0',
    '1',
    'Hold',
    'Complex Behav',
  ])
  await expect(hint(1)).toHaveText('(keep)')
  const prefix = await hint(1).boundingBox()
  await page.mouse.click(prefix.x + prefix.width / 2, prefix.y + prefix.height / 2)
  await expect(value(1)).toBeFocused()
  await value(1).fill("1'b1")
  await expect(hint(1)).toHaveText('(set)')
  await expect(hint(2)).toHaveText('(set)')
  await value(2).fill('1')
  await expect(hint(2)).toHaveText('(keep)')
  await button(table, 'Signals in rows').click()
  await expect(value(1)).toHaveValue("1'b1")
  await expect(hint(2)).toHaveText('(keep)')
  for (const raw of ['Hold', 'Complex Behav', '0 +\n  offset', 'X', 'Z', '']) {
    await value(1).fill(raw)
    await expect(hint(1)).toHaveCount(0)
    await expect(value(1)).toHaveValue(raw)
  }
  await value(1).fill('1')
  await button(table, 'Save changes').click()
  await button(page, 'Fit to view').click()
  await page.locator('[data-state=n2] .node-base').click()
  const side = field(page, 'o_en output')
  await expect(page.locator('.output-entry .output-action')).toHaveText('(keep)')
  await expect(side).toHaveValue('1')
  await side.fill('0')
  await expect(page.locator('.output-entry .output-action')).toHaveText('(set)')
  const json = JSON.parse(await saveProjectJSON(page))
  expect(json.states[2].values[json.signals[0].id]).toBe('0')
})
