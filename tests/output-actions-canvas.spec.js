import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { blank } from '../src/model.js'

test.use({ viewport: { width: 1536, height: 960 } })
const project = {
  ...blank(),
  initial: 's0',
  signals: [
    { id: 'en', name: 'o_long_signal_name_for_enable', width: 1, defaultValue: '0', description: '' },
    { id: 'mask', name: 'mask', width: 8, defaultValue: '0', description: '' },
    { id: 'cnt', name: 'cnt', kind: 'counter', width: 8, defaultValue: '0', description: '' },
  ],
  visible: ['en', 'mask', 'cnt'],
  states: ['0', '0', '1', '1'].map((en, i) => ({
    id: 's' + i,
    code: 'S' + i,
    name: 'STATE_' + i,
    x: 0,
    y: i * 220,
    note: '',
    values: { en, mask: "8'h0" + en, cnt: 'Increment' },
  })),
  transitions: [1, 2, 3].map((i) => ({ id: 'e' + i, from: 's' + (i - 1), to: 's' + i, label: 'ready' })),
}

async function checkMarkers(scope) {
  for (const id of ['en', 'mask']) {
    const rows = scope.locator('.output[data-signal=' + id + ']')
    await expect(rows.locator('.output-marker')).toHaveText(['(keep)', '(keep)', '(set)', '(keep)'])
    expect(
      await rows.evaluateAll((items) =>
        items.every((el) => {
          const pos = (selector) => el.querySelector(selector).getBBox()
          const name = pos('[data-field=name]')
          const mark = pos('.output-marker')
          const chip = pos('.output-chip')
          const value = pos('[data-field=value]')
          return (
            name.x + name.width + 6 < mark.x &&
            mark.x + mark.width + 3 < chip.x &&
            chip.x < value.x &&
            value.x + value.width < chip.x + chip.width &&
            Math.abs(mark.y + mark.height / 2 - chip.y - chip.height / 2) < 2
          )
        }),
      ),
    ).toBe(true)
  }
  await expect(scope.locator('.output[data-signal=cnt] .output-marker')).toHaveCount(0)
}

test('Output markers stay separate from editable literals and do not shift state ports', async ({ page }) => {
  await page.addInitScript(
    (d) => localStorage.setItem('stateflow.editor.project.v1', JSON.stringify(d)),
    project,
  )
  await page.goto('/')
  await checkMarkers(page)
  const sizes = () =>
    page.locator('.node-base').evaluateAll((els) =>
      els.map((el) => {
        const { width, height } = el.getBBox()
        return { width, height }
      }),
    )
  const original = await sizes()
  expect(original.every((node) => node.height === 50 + 14 + 3 * 28)).toBe(true)
  const row = page.locator('[data-state=s1] .output[data-signal=en]')
  await row.locator('.output-marker').dblclick()
  const editor = page.locator('.inline-editor [contenteditable=true]')
  await expect(editor).toHaveAccessibleName('Output value')
  await expect(editor).toHaveText('0')
  await page.keyboard.insertText('1')
  await page.keyboard.press('Control+Enter')
  await expect(row.locator('[data-field=value]')).toHaveText('1')
  await expect(page.locator('.output[data-signal=en] .output-marker')).toHaveText([
    '(keep)',
    '(set)',
    '(keep)',
    '(keep)',
  ])
  expect(await sizes()).toEqual(original)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await checkMarkers(page)
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const pending = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: /SVG/ }).click()
  await page.setContent(await readFile(await (await pending).path(), 'utf8'))
  await checkMarkers(page)
})

test('The code preview and read-only viewer show the same actions and raw values', async ({ page }) => {
  await page.addInitScript(
    (d) => localStorage.setItem('stateflow.editor.project.v1', JSON.stringify(d)),
    project,
  )
  await page.goto('/')
  await page.getByRole('button', { name: 'Generate FSM code', exact: true }).click()
  await checkMarkers(page.locator('.fsm-diagram'))

  const id = 'a'.repeat(22)
  await page.route('**/s/' + id, async (route) => route.fulfill({ response: await page.request.get('/') }))
  await page.route('**/api/shares/' + id, (route) =>
    route.fulfill({ json: project, headers: { 'X-Share-Expires': String(Date.now() + 600000) } }),
  )
  await page.goto('/s/' + id)
  await expect(page.getByText('View only', { exact: true })).toBeVisible()
  await checkMarkers(page)
  await page.locator('.output-marker').first().dblclick()
  await expect(page.locator('.inline-editor')).toHaveCount(0)
})

test('Mark Changes emphasizes set without changing keep, literal colors or project data', async ({
  page,
}) => {
  const doc = structuredClone(project)
  doc.transitions.push({ id: 'return', from: 's3', to: 's0', label: 'restart' })
  doc.states[0].values.cnt = '1'
  doc.states[2].values.cnt = 'Unused'
  await page.addInitScript((d) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(d))
  }, doc)
  await page.goto('/')
  const button = (name) => page.getByRole('button', { name, exact: true })
  const outputs = page.locator('.signal-section')
  await expect(outputs.getByRole('heading', { name: 'Output signals' })).toBeVisible()
  const setting = outputs.getByRole('switch', { name: 'Mark Changes', exact: true })
  const projectData = () => page.evaluate(() => localStorage.getItem('stateflow.editor.project.v1'))
  const colors = (scope) =>
    scope.locator('.output').evaluateAll((rows) =>
      rows.map((row) => ({
        chip: getComputedStyle(row.querySelector('.output-chip')).fill,
        text: getComputedStyle(row.querySelector('[data-field=value]')).fill,
      })),
    )
  async function check(scope, on, baseline) {
    await expect(scope.locator('.output')).toHaveCount(12)
    expect(await colors(scope)).toEqual(Array(12).fill(baseline))
    for (const id of ['en', 'mask']) {
      const markers = scope.locator('.output[data-signal=' + id + '] .output-marker')
      await expect(markers).toHaveText(['(set)', '(keep)', '(set)', '(keep)'])
      const weights = await markers.evaluateAll((els) => els.map((el) => el.getAttribute('font-weight')))
      expect(weights).toEqual(on ? ['700', null, '700', null] : Array(4).fill(null))
    }
    await expect(scope.locator('.output[data-signal=cnt] .output-marker')).toHaveCount(0)
  }
  await expect(setting).toHaveAttribute('aria-checked', 'false')
  await expect(page.locator('.output')).toHaveCount(12)
  const light = (await colors(page))[0]
  await check(page, false, light)
  await button('Output signals').click()
  const table = page.getByRole('dialog')
  await expect(table.locator('.output-action mark')).toHaveCount(0)
  const levels = await table
    .locator('[data-signal-id=en] textarea')
    .evaluateAll((els) => els.map((el) => getComputedStyle(el).fontWeight))
  expect(new Set(levels).size).toBe(1)
  await button('Cancel').click()
  const original = await projectData()
  await setting.click()
  await check(page, true, light)
  await setting.click()
  await check(page, false, light)
  await button('Dark theme').click()
  const dark = (await colors(page))[0]
  expect(dark).not.toEqual(light)
  await check(page, false, dark)
  await setting.click()
  await check(page, true, dark)
  await expect(button('Undo')).toBeDisabled()
  expect(await projectData()).toEqual(original)
  await page.reload()
  await expect(setting).toHaveAttribute('aria-checked', 'true')
  await check(page, true, dark)
  await button('Output signals').click()
  await expect(table.locator('.output-action mark').filter({ hasText: '(set)' })).toHaveCount(4)
  await expect(table.locator('.output-action').filter({ hasText: '(keep)' })).toHaveCount(4)
  await expect(table.locator('.output-action mark').filter({ hasText: '(keep)' })).toHaveCount(0)
  await table.locator('[data-state-id=s1][data-signal-id=en] textarea').fill('1')
  await expect(table.locator('[data-state-id=s1][data-signal-id=en] mark')).toHaveText('(set)')
  const next = table.locator('[data-state-id=s2][data-signal-id=en] .output-action')
  await expect(next).toHaveText('(keep)')
  await expect(next.locator('mark')).toHaveCount(0)
  await button('Cancel').click()
  await button('Discard changes').click()
  await button('Generate FSM code').click()
  await check(table.locator('.fsm-diagram'), true, dark)
  await button('Close').click()
  await button('Export').click()
  const pending = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: /SVG/ }).click()
  const svg = await readFile(await (await pending).path(), 'utf8')
  await setting.click()
  await check(page, false, dark)
  await page.setContent(svg)
  await check(page, true, dark)
})

test('Mark Changes emphasizes counter Reset and both kinds of Complex Behav only', async ({ page }) => {
  const doc = structuredClone(project)
  doc.states.forEach((state, i) => {
    state.values.cnt = ['Increment', 'Reset', 'Complex Behav', 'Unused'][i]
    state.values.mask = ['Hold', 'Complex Behav', 'Reset', 'data + 1'][i]
  })
  await page.addInitScript((d) => localStorage.setItem('stateflow.editor.project.v1', JSON.stringify(d)), doc)
  await page.goto('/')
  const setting = page.locator('.signal-section').getByRole('switch', { name: 'Mark Changes' })
  const chips = page.locator('.output-chip')
  const backgrounds = () => chips.evaluateAll((els) => els.map((el) => getComputedStyle(el).fill))
  await expect(chips).toHaveCount(12)
  const before = await backgrounds()
  const boldValues = page.locator('.output [data-field=value][font-weight="700"]')
  await expect(boldValues).toHaveCount(0)
  await setting.click()
  await expect(boldValues).toHaveText(['Complex Behav', 'Reset', 'Complex Behav'])
  await expect(page.locator('[data-signal=mask] [data-field=value][font-weight="700"]')).toHaveText(
    'Complex Behav',
  )
  expect(await backgrounds()).toEqual(before)

  await page.getByRole('button', { name: 'Output signals', exact: true }).click()
  const table = page.getByRole('dialog')
  const bold = (selector) =>
    table.locator(selector).evaluateAll((els) => els.map((el) => getComputedStyle(el).fontWeight === '700'))
  for (const orientation of ['Signals in columns', 'Signals in rows']) {
    await table.getByRole('button', { name: orientation }).click()
    expect(await bold('[data-signal-id=cnt] .sm-value textarea')).toEqual([false, true, true, false])
    expect(await bold('[data-signal-id=mask] .sm-value textarea')).toEqual([false, true, false, false])
    expect(await bold('[data-signal-id=en] .sm-value textarea')).toEqual(Array(4).fill(false))
    expect(await bold('.sm-behavior-note')).toEqual([false, false])
  }
  await table.getByRole('button', { name: 'Cancel' }).click()
  await page.locator('[data-state=s1] .node-base').click()
  const output = (name) => page.getByLabel(name + ' output', { exact: true })
  await expect(output('cnt')).toHaveCSS('font-weight', '700')
  await expect(output('mask')).toHaveCSS('font-weight', '700')
  await expect(output('o_long_signal_name_for_enable')).not.toHaveCSS('font-weight', '700')
  await page.getByLabel('cnt output presets').selectOption('Hold')
  await expect(output('cnt')).not.toHaveCSS('font-weight', '700')
})
