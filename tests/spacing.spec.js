import { test, expect } from '@playwright/test'

test.use({ viewport: { width: 1440, height: 900 } })

// A hand-positioned column from an older project. Positions are state centers.
const centers = [-119, 91, 309, 609, 810, 1096, 1292, 1551, 1796, 2028, 2215, 2428, 2676]
const signals = Array.from({ length: 17 }, (_, i) => ({
  id: 'signal_' + (i + 1),
  name: 'signal_' + (i + 1),
  width: 1,
  description: '',
  defaultValue: '0',
}))

async function openColumn(page, count, outputs = signals) {
  const states = centers.slice(0, count).map((y, i) => ({
    id: 'step' + i,
    name: '状态' + i,
    x: 119,
    y,
    note: ['', '备注一', '第一行\n第二行'][i % 3],
    // Vary the card heights with a multiline output now that notes float outside.
    values: Object.fromEntries(
      outputs.map((s, j) => [s.id, j === 1 && i % 2 ? '0\n1' : String((i + j) % 2)]),
    ),
  }))
  const legacy = {
    name: '手动排列的状态机',
    states,
    initial: states[0].id,
    texts: [{ id: 'condition', role: 'global', text: '条件一', x: 474, y: states[0].y }],
    transitions: [
      ...states.slice(1).map((s, i) => ({ id: 't' + i, from: states[i].id, to: s.id, label: '' })),
      { id: 'global', from: 'condition', to: states[0].id, label: '' },
    ],
    signals: outputs,
    visible: outputs.slice(0, 2).map((s) => s.id),
    showNotes: true,
    hiddenNotes: [],
  }
  await page.addInitScript((doc) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
  }, legacy)
  await page.goto('/')
  await expect(page.locator('svg.drawing .output')).toHaveCount(count * 2)
  const initial = await boxes(page)
  expect(initial.map((b) => (b.top + b.bottom) / 2)).toEqual(centers.slice(0, count))
  expect(new Set(initial.map((b) => b.bottom - b.top)).size).toBeGreaterThan(1)
  expect(new Set(gaps(initial)).size).toBeGreaterThan(1)
  expect(Math.min(...gaps(initial))).toBeGreaterThan(0)
  return initial
}

// Read the actual SVG rectangles in diagram units, independent of fit-to-view and zoom.
async function boxes(page) {
  return page.locator('svg.drawing [data-state]').evaluateAll((nodes) =>
    nodes.map((node) => {
      const { e, f } = node.transform.baseVal.getItem(0).matrix
      const { width, height } = node.querySelector('.node-base').getBBox()
      return { id: node.dataset.state, left: e, top: f, width, bottom: f + height }
    }),
  )
}

const gaps = (rows) => rows.slice(1).map((box, i) => box.top - rows[i].bottom)
const button = (page, name) => page.getByRole('button', { name, exact: true }).click()
const toggle = (page, name) => page.getByRole('checkbox', { name, exact: true }).click()

async function checkColumn(page, baseline, visibleOutputs) {
  await expect(page.locator('svg.drawing .output')).toHaveCount(visibleOutputs)
  const current = await boxes(page)
  expect(current.map((b) => b.id)).toEqual(baseline.map((b) => b.id))
  expect(gaps(current)).toEqual(gaps(baseline))
  expect(Math.min(...gaps(current))).toBeGreaterThan(0)
  return current
}

test('纵向手动布局在切换全部、部分、单个状态的输出和备注时保持各自的边缘间距', async ({ page }) => {
  const n = centers.length
  const initial = await openColumn(page, n)
  await button(page, 'Select all')
  const expanded = await checkColumn(page, initial, n * signals.length)
  expect(expanded[0].bottom - expanded[0].top).toBeGreaterThan(initial[0].bottom - initial[0].top)
  await button(page, 'Clear all')
  await checkColumn(page, initial, 0)

  const subset = ['signal_1', 'signal_2', 'signal_6', 'signal_14', 'signal_16']
  for (const [i, name] of subset.entries()) {
    await toggle(page, name)
    await checkColumn(page, initial, (i + 1) * n)
  }
  const notes = page.getByRole('switch', { name: 'Show notes' })
  // Only on-screen notes have controls. Fit all rows before counting them.
  await button(page, 'Fit to view')
  const markers = page.locator('[data-comment-state]')
  await expect(markers).toHaveCount(8)
  await notes.click()
  await expect(markers).toHaveCount(0)
  await checkColumn(page, initial, n * subset.length)
  await notes.click()
  await expect(markers).toHaveCount(8)
  await checkColumn(page, initial, n * subset.length)

  await page.locator('.nav-state .code').filter({ hasText: /^S7$/ }).click()
  await button(page, 'Toggle signal_1 for this state')
  await checkColumn(page, initial, n * subset.length - 1)
  await button(page, 'Toggle signal_17 for this state')
  await checkColumn(page, initial, n * subset.length)
  const seventhNote = page.locator('[data-comment-state=step7]')
  await expect(seventhNote).toBeVisible()
  await button(page, 'Toggle note')
  await expect(seventhNote).toHaveCount(0)
  await button(page, 'Fit to view')
  await expect(markers).toHaveCount(7)
  const mixed = await checkColumn(page, initial, n * subset.length)
  await page.reload()
  expect(await checkColumn(page, initial, n * subset.length)).toEqual(mixed)
  await expect(page.locator('svg.drawing text', { hasText: 'signal_17' })).toHaveCount(1)
  await button(page, 'Show note for S7')
  await checkColumn(page, initial, n * subset.length)
  await button(page, 'Select all')
  expect(await checkColumn(page, initial, n * signals.length)).toEqual(expanded)
  await button(page, 'Clear all')
  await checkColumn(page, initial, 0)
  await toggle(page, 'signal_1')
  await checkColumn(page, initial, n)
  await toggle(page, 'signal_2')
  expect(await checkColumn(page, initial, 2 * n)).toEqual(initial)
})

test('手动拖动中间状态后展开全部输出，再收起时精确恢复拖动后的布局', async ({ page }) => {
  const initial = await openColumn(page, 3)
  const box = await page.locator('svg.drawing [data-state=step1] .node-base').boundingBox()
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x, y - 25, { steps: 8 })
  await page.mouse.up()
  const moved = await boxes(page)
  expect(moved[0]).toEqual(initial[0])
  expect(moved[2]).toEqual(initial[2])
  expect(gaps(moved)[0]).toBeLessThan(gaps(initial)[0])
  expect(gaps(moved)[1]).toBeGreaterThan(gaps(initial)[1])
  await button(page, 'Select all')
  await checkColumn(page, moved, signals.length * 3)
  await page.reload()
  await checkColumn(page, moved, signals.length * 3)
  await button(page, 'Clear all')
  await checkColumn(page, moved, 0)
  await toggle(page, 'signal_1')
  await checkColumn(page, moved, 3)
  await toggle(page, 'signal_2')
  expect(await checkColumn(page, moved, 6)).toEqual(moved)
})

test('纵向布局后展开和收起信号保留间距、全局条件对齐和缩放', async ({ page }) => {
  const outputs = signals.slice(0, 8)
  await openColumn(page, 12, outputs)
  await expect(page.locator('[data-state]')).toHaveCount(12)
  const firstSignal = page.locator('[data-state] .output title').filter({ hasText: /^signal_1 =/ })
  await button(page, 'Vertical layout')
  await expect(firstSignal).toHaveText(Array.from({ length: 12 }, (_, i) => 'signal_1 = ' + (i % 2)))
  const initial = await boxes(page)
  expect(gaps(initial)).toEqual(Array(11).fill(70))
  const zoom = await page.locator('.readout').textContent()
  const center = (selector) =>
    page
      .locator(selector)
      .evaluate(
        (el) => el.transform.baseVal.getItem(0).matrix.f + el.querySelector('rect').getBBox().height / 2,
      )
  const aligned = async () =>
    expect(await center('[data-text=condition]')).toEqual(await center('[data-state=step0]'))
  await aligned()
  await button(page, 'Select all')
  await checkColumn(page, initial, 12 * outputs.length)
  await aligned()
  await expect(page.locator('.readout')).toHaveText(zoom)
  await button(page, 'Clear all')
  await checkColumn(page, initial, 0)
  await aligned()
  await expect(page.locator('.readout')).toHaveText(zoom)
})
