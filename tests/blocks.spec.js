import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test.use({ viewport: { width: 1440, height: 900 } })

// Legacy project in state-list order. The right-hand column has no card
// above S4, and the two cards in each row are deliberately not level.
const project = {
  name: '多列顺序流程',
  initial: 'S1',
  states: [
    ['S1', 0, 0],
    ['S2', 0, 144],
    ['S3', 0, 304],
    ['S4', 355, 148],
    ['S5', 355, 310],
  ].map(([id, x, y]) => ({ id, code: id, name: 'STEP_' + id, x, y, note: '', values: {} })),
  transitions: [],
  visible: [],
  signals: Array.from({ length: 5 }, (_, i) => ({
    id: 'out' + i,
    name: 'out' + i,
    width: 1,
    description: '',
    defaultValue: '0',
  })),
}

const state = (page, id) => page.locator(`svg.drawing [data-state="${id}"] .node-base`)
const click = (page, name) => page.getByRole('button', { name, exact: true }).click()

test.beforeEach(async ({ page }) => {
  await page.addInitScript((doc) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
  }, project)
  await page.goto('/')
  await expect(state(page, 'S5')).toBeVisible()
})

// Read in canvas units so camera panning and fit-to-view cannot fake a reflow.
async function boxes(page) {
  const states = page.locator('svg.drawing [data-state]')
  await expect(states).toHaveCount(5)
  return states.evaluateAll((nodes) =>
    Object.fromEntries(
      nodes.map((node) => {
        const { e: left, f: top } = node.transform.baseVal.getItem(0).matrix
        const { height } = node.querySelector('.node-base').getBBox()
        return [node.dataset.state, { left, top, bottom: top + height }]
      }),
    ),
  )
}

function checkRows(before, after) {
  const shift = after.S1.bottom - before.S1.bottom
  const lastRowShift =
    Math.max(after.S2.bottom, after.S4.bottom) - Math.max(before.S2.bottom, before.S4.bottom)
  expect(after.S1.top).toBe(before.S1.top)
  for (const id of ['S2', 'S4']) expect(after[id].top - before[id].top).toBe(shift)
  for (const id of ['S3', 'S5']) expect(after[id].top - before[id].top).toBe(lastRowShift)
  for (const id of Object.keys(before)) expect(after[id].left).toBe(before[id].left)
}

async function toggle(page, ...indices) {
  for (const i of indices) await page.getByRole('checkbox', { name: 'out' + i, exact: true }).click()
  return boxes(page)
}

async function editOutput(page, id, lines) {
  await state(page, id).click()
  await page.getByLabel('out0 output', { exact: true }).fill(Array(lines).fill('1').join('\n'))
  await click(page, 'Back to display settings')
  return boxes(page)
}

test('展开输出 同步下移两列，拖动右列、刷新和反复收放后不漂移', async ({ page }) => {
  const before = await boxes(page)
  const signals = [0, 1, 2, 3, 4]
  const expanded = await toggle(page, ...signals)
  expect(expanded.S1.bottom).toBeGreaterThan(before.S2.top)
  checkRows(before, expanded)
  expect(expanded.S5.top - before.S5.top).toBe(2 * (expanded.S1.bottom - before.S1.bottom))

  const r = await state(page, 'S4').boundingBox()
  const x = r.x + r.width / 2
  const y = r.y + r.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 42, y + 6, { steps: 6 })
  await page.mouse.up()
  const moved = await boxes(page)
  expect(moved.S4.left).toBeGreaterThan(expanded.S4.left)
  await page.reload()
  expect(await boxes(page)).toEqual(moved)
  const collapsed = await toggle(page, ...signals)
  checkRows(moved, collapsed)
  expect(collapsed.S5).toEqual(before.S5)
  expect(await toggle(page, ...signals)).toEqual(moved)
  expect(await toggle(page, ...signals)).toEqual(collapsed)
})

test('中间块以最下沿为准，两列轮流增高时下方两列保持原间距', async ({ page }) => {
  const before = await boxes(page)
  const one = await toggle(page, 0)
  const right = await editOutput(page, 'S4', 4)
  expect(right.S2).toEqual(one.S2)
  expect(right.S4.bottom).toBeGreaterThan(one.S4.bottom)
  checkRows(before, right)
  const shorter = await editOutput(page, 'S2', 2)
  expect(shorter.S3).toEqual(right.S3)
  expect(shorter.S5).toEqual(right.S5)
  const left = await editOutput(page, 'S2', 6)
  expect(left.S4).toEqual(right.S4)
  expect(left.S3.top).toBeGreaterThan(right.S3.top)
  checkRows(before, left)
  const both = await editOutput(page, 'S1', 2)
  checkRows(before, both)
  await click(page, 'Select all')
  checkRows(before, await boxes(page))
  await click(page, 'Clear all')
  expect(await boxes(page)).toEqual(before)
})

const guideMode = (page, mode) => page.getByRole('button', { name: 'Block guides ' + mode, exact: true })

test('Block guides default to Off, preserve layout and stay out of SVG exports', async ({ page }) => {
  const lines = page.locator('svg.drawing [data-block-divider]')
  await expect(guideMode(page, 'Off')).toHaveAttribute('aria-pressed', 'true')
  await expect(lines).toHaveCount(0)
  const before = await boxes(page)
  await guideMode(page, 'Always').click()
  await expect(lines).toHaveCount(2)
  await guideMode(page, 'Off').click()
  await expect(lines).toHaveCount(0)
  expect(await boxes(page)).toEqual(before)
  const expanded = await toggle(page, 0, 1)
  checkRows(before, expanded)
  await page.reload()
  await expect(guideMode(page, 'Off')).toHaveAttribute('aria-pressed', 'true')
  await expect(lines).toHaveCount(0)
  await guideMode(page, 'Always').click()
  await page.reload()
  await expect(guideMode(page, 'Always')).toHaveAttribute('aria-pressed', 'true')
  await expect(lines).toHaveCount(2)
  expect(await boxes(page)).toEqual(expanded)
  await click(page, 'Export')
  const pending = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: /SVG/ }).click()
  const svg = await readFile(await (await pending).path(), 'utf8')
  expect(svg).toContain('STEP_S4')
  expect(svg).not.toContain('data-block-divider')
})

test('Auto shows block guides only during a state drag and hides them on release or cancel', async ({
  page,
}) => {
  const lines = page.locator('svg.drawing [data-block-divider]')
  const start = async () => {
    const r = await state(page, 'S4').boundingBox()
    await page.mouse.move(r.x + 24, r.y + 20)
    await page.mouse.down()
    await expect(lines).toHaveCount(0)
    await page.mouse.move(r.x + 56, r.y + 20, { steps: 4 })
  }
  await start()
  await expect(lines).toHaveCount(0)
  await page.mouse.up()
  await guideMode(page, 'Auto').click()
  await page.reload()
  await expect(guideMode(page, 'Auto')).toHaveAttribute('aria-pressed', 'true')
  await expect(lines).toHaveCount(0)
  await start()
  await expect(lines).toHaveCount(2)
  await page.mouse.up()
  await expect(lines).toHaveCount(0)
  await start()
  await expect(lines).toHaveCount(2)
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await expect(lines).toHaveCount(0)
  await page.mouse.up()
  await page.keyboard.down('Space')
  await start()
  await expect(lines).toHaveCount(0)
  await page.mouse.up()
  await page.keyboard.up('Space')
})
