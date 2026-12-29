import { expect, test } from '@playwright/test'
import { fixture } from './fixtures.js'
import { blank, makeState } from '../src/model.js'

const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const projectKey = 'stateflow.editor.project.v1'
const view = (dialog) =>
  dialog
    .locator('.vg-area svg:has(.node-base)')
    .evaluateAll((nodes) => nodes.map((el) => el.getAttribute('viewBox')))

async function openPair(page, base, next, theme = 'light') {
  await page.addInitScript(
    ({ base, theme, key }) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(base))
      localStorage.setItem('stateflow.theme', theme)
    },
    { base, theme, key: projectKey },
  )
  await page.goto('/')
  await button(page, 'Version history').click()
  const dialog = page.locator('.vh-dialog')
  await dialog.getByLabel('Version name', { exact: true }).fill('V01 · Baseline')
  await button(dialog, 'Save version').click()
  await expect(button(dialog, 'View version V01 · Baseline')).toBeVisible()
  await button(dialog, 'Close').click()
  await page.evaluate(
    ({ key, next }) => {
      const { projectId } = JSON.parse(localStorage.getItem(key))
      localStorage.setItem(key, JSON.stringify({ ...next, projectId }))
    },
    { key: projectKey, next },
  )
  await page.reload()
  await button(page, 'Version history').click()
  await button(dialog, 'Diagrams').click()
  await expect(dialog.locator('.vg-area')).toHaveCount(2)
  return dialog
}

function transfer() {
  const doc = blank('DMA transfer controller')
  doc.signals = [
    { id: 'request', name: 'o_req', width: 1, defaultValue: '0', description: '' },
    { id: 'busy', name: 'o_busy', width: 1, defaultValue: '0', description: '' },
  ]
  doc.visible = ['request']
  const names = ['IDLE', 'REQUEST', 'TRANSFER', 'DRAIN', 'COMPLETE', 'RETRY']
  const points = [
    [0, 0],
    [0, 1],
    [0, 2],
    [1, 2],
    [1, 1],
    [1, 0],
  ]
  for (const [i, name] of names.entries()) {
    const [x, y] = points[i]
    doc.states.push({
      ...makeState(doc, { x: x * 410, y: y * 200 }),
      id: 'n' + i,
      code: 'S' + i,
      name,
      autoName: false,
      values: { request: i === 1 ? '1' : '0', busy: i === 0 ? '0' : '1' },
    })
  }
  doc.initial = 'n0'
  doc.transitions = ['i_start', 'i_grant', 'last_beat', 'fifo_empty', 'i_retry', 'retry_ready'].map(
    (label, i) => ({ id: 'e' + i, from: 'n' + i, to: 'n' + ((i + 1) % 6), label }),
  )
  doc.transitions.push({ id: 'ok', from: 'n4', to: 'n0', label: '!i_retry', style: 'polyline' })
  return doc
}

test('linked scopes keep the same view, hidden output values and editor history', async ({ page }) => {
  await page.setViewportSize({ width: 1520, height: 950 })
  const a = transfer(),
    b = structuredClone(a)
  b.states[0].note = 'Wait for a new request'
  b.states[1].values.busy = '0'
  b.states[2].values.request = '1'
  b.states[3].tint = '#a2ccbd'
  b.states[4].x += 35
  b.transitions[1].label = 'i_grant && i_ready'
  b.transitions[3].note = 'Finish after the last beat'
  b.transitions[5].label = 'retry_count < 3'
  const dialog = await openPair(page, a, b)
  const count = await dialog.locator('.vh-tabs > button span').innerText()
  const read = () => page.evaluate((key) => localStorage.getItem(key), projectKey)
  const draft = await read()
  const panes = dialog.locator('.vg-area')
  const initial = await view(dialog)
  expect(initial).toHaveLength(2)
  expect(initial[0]).toBe(initial[1])
  const bounds = await dialog.boundingBox(),
    area = await panes.first().boundingBox()
  expect(bounds.width).toBeGreaterThan(1480)
  expect(area.width).toBeGreaterThan(700)
  expect(area.height).toBeGreaterThan(620)
  await expect(panes.locator('[data-diff-id=n4]')).toHaveCount(2)
  const capture = async (name) => {
    const dir = process.env.SM_BOARD_SCREENSHOTS
    if (dir) await page.screenshot({ path: dir + '/' + name + '.png' })
  }
  await capture('diagrams-all')
  await button(dialog, 'Behavior only').click()
  await expect(dialog.locator('.vg-count')).toHaveText('1 / 4')
  await expect(dialog.locator('.vg-change')).toContainText(/o_busy\s*1 → 0/)
  await expect(panes.locator('[data-signal=busy]')).toHaveCount(0)
  await expect(panes.locator('[data-diff-id=n4]')).toHaveCount(0)
  await expect(panes.locator('[data-state=n4]')).toHaveCount(2)
  expect(await view(dialog)).toEqual(initial)
  await capture('diagrams-behavior')
  await button(dialog, 'Next change').click()
  await expect(dialog.locator('.vg-change')).toContainText('o_req')
  await expect(panes.locator('[data-diff-type=output][data-focused]')).toHaveCount(2)
  await button(dialog, 'Zoom preview in').click()
  const zoomed = await view(dialog)
  expect(zoomed[0]).not.toEqual(initial[0])
  await button(dialog, 'All changes').click()
  await expect(dialog.locator('.vg-change')).toContainText('o_req')
  await expect(dialog.locator('.vg-count')).toContainText('/ ' + count)
  expect(await view(dialog)).toEqual(zoomed)
  await button(dialog, 'Behavior only').click()
  expect(await view(dialog)).toEqual(zoomed)
  await button(dialog, 'Previous change').click()
  await dialog.locator('.vg-change').click()
  await expect(panes.locator('[data-diff-id=n1][data-focused]')).toHaveCount(2)
  await button(dialog, 'Show version list').click()
  await expect(dialog.locator('.vh-timeline')).toBeVisible()
  await button(dialog, 'Hide version list').click()
  await dialog.locator('.vh-tabs > button').first().click()
  await expect(dialog.locator('.vh-summary')).toBeVisible()
  await expect(dialog.locator('.vh-tabs > button span')).toHaveText(count)
  await page.keyboard.press('Escape')
  await expect(dialog).not.toBeVisible()
  expect(await read()).toEqual(draft)
  await expect(page.locator('svg.drawing [data-diff-id]')).toHaveCount(0)
  await expect(button(page, 'Undo')).toBeDisabled()
})

test('phone layout keeps both snapshots when no behavior changed; empty comparisons retain the original message', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const b = structuredClone(fixture)
  b.states[0].x += 80
  const dialog = await openPair(page, fixture, b, 'dark')
  const panes = dialog.locator('.vg-area')
  const first = await panes.first().boundingBox(),
    second = await panes.last().boundingBox()
  expect(second.y).toBeGreaterThan(first.y + first.height)
  expect(second.height).toBeGreaterThan(130)
  expect(second.x).toEqual(first.x)
  await button(dialog, 'Zoom preview in').click()
  const zoomed = await view(dialog)
  await button(dialog, 'Behavior only').click()
  await expect(dialog.getByText('No behavioral changes')).toBeVisible()
  expect(await view(dialog)).toEqual(zoomed)
  await expect(panes.locator('[data-state=n0]')).toHaveCount(2)
  await expect(panes.locator('[data-diff-id]')).toHaveCount(0)
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await button(dialog, 'All changes').click()
  await expect(panes.locator('[data-diff-id=n0]')).toHaveCount(2)
  await button(dialog, 'Show version list').click()
  await button(dialog, 'Save version').click()
  await expect(dialog.locator('.vg-empty')).toContainText('No changes.')
})

test('added and removed objects stay on their own side, swap works, empty graphs remain usable', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  const b = transfer()
  const dialog = await openPair(page, blank(b.name), b)
  await button(dialog, 'Behavior only').click()
  const panes = dialog.locator('.vg-area')
  await expect(panes.first().getByText('Empty diagram')).toBeVisible()
  await expect(panes.last().locator('[data-diff-type=state][data-diff-kind=added]')).toHaveCount(6)
  await button(dialog, 'Swap versions').click()
  await expect(panes.first().locator('[data-diff-type=state][data-diff-kind=removed]')).toHaveCount(6)
  await expect(panes.last().getByText('Empty diagram')).toBeVisible()
  await button(dialog, 'Close').click()
  await button(page, 'Version history').click()
  await button(dialog, 'Diagrams').click()
  await expect(panes.first().getByText('Empty diagram')).toBeVisible()
})

test('large snapshots with dynamic sources preserve marker isolation, zoom and direction', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  const a = blank('Sequence')
  const total = 104
  for (let i = 0; i < total; i++) {
    a.states.push({
      ...makeState(a, { x: (i % 8) * 360, y: Math.floor(i / 8) * 180 }),
      id: 'n' + i,
      code: 'S' + i,
      name: 'STATE_' + i,
    })
    if (i % 8 !== 0) a.transitions.push({ id: 'e' + i, from: 'n' + (i - 1), to: 'n' + i, label: 'req_' + i })
  }
  a.initial = 'n0'
  a.texts = [{ id: 'global', role: 'global', sourceMode: 'following', text: 'i_fault', x: -350, y: 0 }]
  a.transitions.push({ id: 'guard', from: 'global', to: 'n0', label: '' })
  const b = structuredClone(a)
  b.states.unshift(b.states.splice(5, 1)[0])
  b.states.forEach((s) => (s.x += 15))
  const dialog = await openPair(page, a, b, 'dark')
  await button(dialog, 'Behavior only').click()
  await expect(dialog.locator('.vg-change')).toContainText(/Effective sources\s*104 → 103\s*Removed S5/)
  await dialog.locator('.vg-change').click()
  await expect(dialog.locator('[data-focused][data-diff-id=global]')).toHaveCount(2)
  await button(dialog, 'Swap versions').click()
  await button(dialog, 'Behavior only').click()
  await expect(dialog.locator('.vg-change')).toContainText(/103 → 104\s*Added S5/)
  const [first, last] = await view(dialog)
  expect(first).toBe(last)
})

test('comparison and nested Escape preserve the selected state, lint split and draft viewport', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  const a = transfer()
  await page.addInitScript(({ a, key }) => localStorage.setItem(key, JSON.stringify(a)), { a, key: projectKey })
  await page.goto('/')
  await button(page, 'Version history').click()
  const dialog = page.locator('.vh-dialog')
  await button(dialog, 'Save version').click()
  await expect(dialog.locator('.vh-identical')).toBeVisible()
  await button(dialog, 'Close').click()
  await page.locator('svg.drawing [data-state=n1] .node-base').click()
  const name = page.getByLabel('State name', { exact: true })
  await name.fill('ISSUE')
  await page.locator('.lint-summary').click()
  const split = page.getByRole('separator', { name: 'Resize FSM Lint' })
  await split.press('ArrowUp')
  const splitValue = await split.getAttribute('aria-valuenow')
  await button(page, 'Zoom in').click()
  const drawing = page.locator('svg.drawing > g').first()
  const transform = await drawing.getAttribute('transform')
  const tab = page.locator('.vb-active [role=tab]')
  const active = await tab.getAttribute('aria-label')
  await button(page, 'Version history').click()
  await button(dialog, 'Diagrams').click()
  await button(dialog, 'Behavior only').click()
  await expect(dialog.getByText('No behavioral changes')).toBeVisible()
  await button(dialog, 'Restore this version').click()
  await expect(button(dialog, 'Restore')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(button(dialog, 'Restore')).toHaveCount(0)
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).not.toBeVisible()
  await expect(split).toHaveAttribute('aria-valuenow', splitValue)
  await expect(drawing).toHaveAttribute('transform', transform)
  await expect(tab).toHaveAttribute('aria-label', active)
  await expect(name).toHaveValue('ISSUE')
  await button(page, 'Undo').click()
  await expect(page.locator('svg.drawing [data-state=n1] .state-name')).toHaveText('REQUEST')
})
