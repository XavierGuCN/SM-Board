import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { blank } from '../src/model.js'
import { saveProjectJSON } from './fixtures.js'

const button = (page, name) => page.getByRole('button', { name, exact: true })
const dialog = (page) => page.getByRole('dialog', { name: 'State Encoding' })
const open = (page) => button(page, 'State Encoding').click()
const generate = (page) => button(page, 'Generate FSM code').click()
const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('stateflow.editor.project.v1')))
const draftCode = (page, code) => dialog(page).getByLabel('Custom code for ' + code, { exact: true })

async function load(page, codes = ['S15', 'S2', 'S0', 'S1'], encoding) {
  const doc = {
    ...blank('Sequencer'),
    encoding,
    states: codes.map((code, i) => ({
      code,
      id: 'id' + i,
      name: 'STEP_' + i,
      note: '',
      values: {},
      x: 0,
      y: i * 155,
      manualCode: true,
    })),
    initial: 'id1',
    transitions: [{ id: 'edge', from: 'id0', to: 'id1', label: 'ready' }],
  }
  await page.addInitScript((doc) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
  }, doc)
  await page.goto('/')
  await expect.poll(async () => (await stored(page)).projectId).toBeTruthy()
}

test('Legacy preview and migration require explicit Apply. Draft changes, display base and Cancel never edit the project', async ({
  page,
}) => {
  await load(page)
  const before = await stored(page)
  await generate(page)
  const code = page.getByRole('dialog', { name: 'Generate FSM code' })
  await expect(code.getByLabel('Changed state codes')).toContainText("S15 2'h0 → 4'hF")
  await expect(code.locator('pre')).toContainText("4'hF;")
  await button(code, 'State Encoding').click()
  const panel = dialog(page)
  const values = panel.locator('.encoding-value')
  await expect(values).toHaveText(["4'hF", "4'h2", "4'h0", "4'h1"])
  await button(panel, 'One-hot').click()
  await expect(values).toHaveText(["16'h8000", "16'h0004", "16'h0001", "16'h0002"])
  const search = panel.getByLabel('Search by ID or name')
  await search.fill('step_2')
  await expect(values).toHaveText(["16'h0001"])
  await search.fill('s15')
  await panel.getByLabel('Display base').selectOption('bin')
  await expect(values).toHaveText(["16'b1000000000000000"])
  await page.keyboard.press('Escape')
  await button(panel, 'Keep editing').click()
  await button(panel, 'Cancel').click()
  await button(panel, 'Discard changes').click()
  await expect(panel).toHaveCount(0)
  if (await code.count()) await button(code, 'Close').click()
  expect(await stored(page)).toEqual(before)
  await open(page)
  await button(panel, 'Use old codes').click()
  await expect(values).toHaveText(["2'h0", "2'h1", "2'h2", "2'h3"])
  expect(await stored(page)).toEqual(before)
  await button(panel, 'Apply').click()
  const expected = { mode: 'custom', width: 2, customByStateId: { id0: '0', id1: '1', id2: '2', id3: '3' } }
  expect(JSON.parse(await saveProjectJSON(page)).encoding).toEqual(expected)
  await button(page, 'Undo').click()
  await expect.poll(async () => (await stored(page)).encoding).toBeUndefined()
  await button(page, 'Redo').click()
  await page.reload()
  await generate(page)
  await expect(code.getByLabel('Changed state codes')).toHaveCount(0)
  expect(await code.locator('pre').textContent()).toMatch(/parameter STEP_0 + = 2'h0;/)
})

test('Custom validation, preservation across mode switches, exact generated RTL and file export', async ({
  page,
}) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await load(page, undefined, { mode: 'binary' })
  await open(page)
  const panel = dialog(page)
  await button(panel, 'Custom').click()
  const id = draftCode(page, 'S15')
  await id.fill('0x01')
  await expect(panel.locator('tr[data-error="true"]')).toHaveCount(2)
  await expect(draftCode(page, 'S1')).toHaveAttribute('aria-invalid', 'true')
  await expect(panel.getByRole('status')).toContainText('1 conflict')
  await expect(button(panel, 'Apply')).toBeDisabled()
  await id.fill("4'b10xz")
  await expect(panel.getByText(/no X or Z/)).toBeVisible()
  await id.fill('0b1_0000')
  await expect(panel.getByText(/exceeds the 4-bit/)).toBeVisible()
  const width = panel.getByLabel('Custom width')
  await width.fill('0')
  await expect(panel.getByRole('alert')).toContainText('1–1024')
  await width.fill('5')
  await button(panel, 'Binary').click()
  await button(panel, 'Custom').click()
  await expect(id).toHaveValue('0b1_0000')
  await expect(width).toHaveValue('5')
  await button(panel, 'Apply').click()
  await generate(page)
  const code = page.getByRole('dialog', { name: 'Generate FSM code' })
  const text = await code.locator('pre').textContent()
  expect(text).toMatch(/parameter STEP_0 + = 5'h10;/)
  expect(text).toContain('reg [4:0] cur_state;')
  await button(code, 'Copy code').click()
  await expect(button(code, 'Copied')).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text)
  const pending = page.waitForEvent('download')
  await button(code, 'Download .sv').click()
  expect(await readFile(await (await pending).path(), 'utf8')).toBe(text)
  await button(code, 'Close').click()
  await open(page)
  await button(panel, 'One-hot').click()
  await button(panel, 'Apply').click()
  await page.reload()
  await open(page)
  await button(panel, 'Custom').click()
  await expect(id).toHaveValue('16')
  await expect(width).toHaveValue('5')
  await button(panel, 'Close').click()
  await button(panel, 'Discard changes').click()
  expect((await stored(page)).encoding).toEqual({
    mode: 'one-hot',
    width: 5,
    customByStateId: { id0: '16', id1: '2', id2: '0', id3: '1' },
  })
})

test('Invalid encoding blocks preview, copy and download and jumps to the affected row for repair', async ({
  page,
}) => {
  await load(page, ['S1', 'S01'], { mode: 'binary' })
  await generate(page)
  const code = page.getByRole('dialog', { name: 'Generate FSM code' })
  await expect(code.getByRole('alert')).toContainText('Duplicate Binary')
  await expect(button(code, 'Download .sv')).toBeDisabled()
  await expect(button(code, 'Copy code')).toBeDisabled()
  await button(code, 'State Encoding').click()
  const panel = dialog(page)
  await expect(panel.locator('tr[data-focused="true"]')).toContainText('STEP_0')
  await button(panel, 'Custom').click()
  await draftCode(page, 'S01').fill('0')
  await button(panel, 'Apply').click()
  if (!(await code.count())) await generate(page)
  await expect(button(code, 'Download .sv')).toBeEnabled()
  expect(await code.locator('pre').textContent()).toMatch(/parameter STEP_1 + = 1'h0;/)
})

test('Phone and light theme allow repairing an incomplete Custom table', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 })
  await load(page, ['S0', 'S1'], { mode: 'custom', width: 2, customByStateId: { id0: '1' } })
  await button(page, 'Show sidebar').click()
  await open(page)
  const panel = dialog(page)
  await expect(button(panel, 'Apply')).toBeDisabled()
  await expect(panel.getByText('Missing Custom code.')).toBeVisible()
  await draftCode(page, 'S1').fill('2')
  await expect(button(panel, 'Apply')).toBeInViewport()
  await button(panel, 'Apply').click()
  expect((await stored(page)).encoding.customByStateId).toEqual({ id0: '1', id1: '2' })
})

test('A08: state operations keep Custom codes by ID, remove deleted entries and leave new rows empty', async ({
  page,
}) => {
  const customByStateId = { id0: '5', id1: '3', id2: '1' }
  await load(page, ['S1', 'S2', 'S3'], { mode: 'custom', width: 3, customByStateId })
  const rows = page.locator('.state-section .nav-state')
  await rows.last().press('Alt+ArrowUp')
  await expect(rows.locator('.state-list-name')).toHaveText(['STEP_0', 'STEP_2', 'STEP_1'])
  await open(page)
  const panel = dialog(page)
  await expect(panel.locator('.encoding-value')).toHaveText(["3'h5", "3'h1", "3'h3"])
  await button(panel, 'Cancel').click()
  await rows.nth(1).click()
  await button(page, 'Delete state').click()
  const codes = async () => (await stored(page)).encoding.customByStateId
  await expect.poll(codes).toEqual({ id0: '5', id1: '3' })
  await button(page, 'Undo').click()
  await expect.poll(codes).toEqual(customByStateId)
  await button(page, 'Redo').click()
  await expect.poll(codes).toEqual({ id0: '5', id1: '3' })
  await page.locator('svg.drawing [data-state=id1] .node-base').hover()
  await page.locator('[data-source=id1][data-quick-add=bottom]').click()
  await generate(page)
  const code = page.getByRole('dialog', { name: 'Generate FSM code' })
  await expect(code.getByRole('alert')).toContainText('Missing Custom code.')
  await button(code, 'State Encoding').click()
  await expect(panel.locator('tr[data-focused="true"] input')).toHaveValue('')
  await expect(button(panel, 'Apply')).toBeDisabled()
})

test('Gray preview follows list order, survives reload and matches the downloadable Verilog', async ({
  page,
}) => {
  await load(page, ['S15', 'S2', 'S0', 'S1'], { mode: 'binary' })
  await open(page)
  const panel = dialog(page)
  await button(panel, 'Gray').click()
  const words = ["2'b00", "2'b01", "2'b11", "2'b10"]
  const preview = panel.locator('.encoding-value')
  await expect(preview).toHaveText(words)
  await panel.getByLabel('Search by ID or name').fill('step_2')
  await expect(preview).toHaveText([words[2]])
  await button(panel, 'Apply').click()
  await expect.poll(async () => (await stored(page)).encoding.mode).toBe('gray')
  await page.reload()
  await open(page)
  await expect(button(panel, 'Gray')).toHaveAttribute('aria-pressed', 'true')
  await expect(preview).toHaveText(words)
  await button(panel, 'Close').click()
  await generate(page)
  const code = page.getByRole('dialog', { name: 'Generate FSM code' })
  const text = await code.locator('pre').textContent()
  for (const [index, word] of words.entries())
    expect(text).toMatch(new RegExp('parameter STEP_' + index + ' + = ' + word + ';'))
  const download = page.waitForEvent('download')
  await button(code, 'Download .sv').click()
  expect(await readFile(await (await download).path(), 'utf8')).toBe(text)
})
