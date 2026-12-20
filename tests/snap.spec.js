import { test, expect } from '@playwright/test'
import { seedCanvas } from './fixtures.js'

test.use({ viewport: { width: 1440, height: 900 } })

const guides = (page) => page.locator('svg.drawing [data-snap-reference]')
const distance = (page) => page.locator('svg.drawing text[data-snap-distance]')
const button = (page, name) => page.getByRole('button', { name, exact: true }).click()
const box = (page, id) =>
  page
    .locator(`svg.drawing [data-state="${id}"] .node-base`)
    .evaluate((el) => el.getBoundingClientRect().toJSON())
const anchors = (b) => ({ left: b.x, center: b.x + b.width / 2, right: b.x + b.width })

async function openProject(page, grouped = false) {
  const states = [
    { id: 'ref', name: 'WAIT_FOR_EXTERNAL_CLOCK_STABLE', x: 0, y: 0.25 },
    { id: 'drag', name: 'RUN', x: 210, y: 115 },
  ]
  if (grouped) states.push({ id: 'peer', name: 'STOP', x: 242, y: 252 })
  const doc = {
    name: '状态吸附测试',
    initial: 'ref',
    states: states.map((s) => ({ ...s, values: {}, note: '' })),
    groups: grouped ? [{ id: 'pair', name: '运行阶段', ids: ['drag', 'peer'] }] : [],
    signals: [],
    transitions: [],
    visible: [],
    showNotes: true,
    hiddenNotes: [],
  }
  await page.addInitScript((project) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(project))
  }, doc)
  await page.goto('/')
  await expect(page.locator('svg.drawing [data-state=drag]')).toBeVisible()
}

// Keep the visible vertical gap at 84 pixels, even when the canvas has been zoomed.
async function beginDrag(page, byFrame = false) {
  const ref = await box(page, 'ref')
  const start = await box(page, 'drag')
  expect(ref.width - start.width).toBeGreaterThan(50)
  const grip = byFrame ? await page.locator('[data-group] [data-field=name]').boundingBox() : start
  const x = anchors(grip).center
  const y = grip.y + grip.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  const move = (side, offset) =>
    page.mouse.move(x + anchors(ref)[side] - anchors(start)[side] + offset, y + ref.bottom + 84 - start.y, {
      steps: 5,
    })
  return { ref, start, move }
}

async function checkCleared(page) {
  await expect(guides(page)).toHaveCount(0)
  await expect(distance(page)).toHaveCount(0)
}

async function checkGuides(page, reference, moving, active) {
  const lines = guides(page).locator('line[data-guide]')
  await expect(guides(page)).toHaveAttribute('data-snap-reference', reference)
  await expect(lines).toHaveCount(3)
  const ref = await box(page, reference)
  const current = await box(page, moving)
  // Either state can be above the other. Use the inside edges, excluding both strokes.
  const top = Math.min(ref.bottom, current.bottom)
  const bottom = Math.max(ref.top, current.top)
  expect(bottom).toBeGreaterThan(top)
  for (const [key, x] of Object.entries(anchors(ref))) {
    const line = lines.and(page.locator(`[data-guide="${key}"]`))
    await expect(line).toHaveAttribute('data-active', String(active.includes(key)))
    const rect = await line.evaluate((el) => el.getBoundingClientRect().toJSON())
    expect(rect.x).toBeCloseTo(x, 1)
    expect(rect.width).toBeCloseTo(0, 1)
    expect(rect.top).toBeCloseTo(top, 1)
    expect(rect.bottom).toBeCloseTo(bottom, 1)
    if (active.includes(key)) expect(anchors(current)[key]).toBeCloseTo(x, 1)
  }

  const label = distance(page)
  await expect(label).toHaveCount(active.length ? 1 : 0)
  if (!active.length) return
  await expect(label).toBeVisible()
  const zoom = await page
    .locator('svg.drawing .node-base')
    .first()
    .evaluate((el) => el.getScreenCTM().a)
  const value = await label.getAttribute('data-snap-distance')
  expect(value).toMatch(/^\d+(?:\.\d{1,2})?$/)
  expect(Math.abs(Number(value) - (bottom - top) / zoom)).toBeLessThan(0.006)
  await expect(label).toHaveText(`${value} px`)
  const text = await label.evaluate((el) => el.getBoundingClientRect().toJSON())
  expect(text.top).toBeGreaterThanOrEqual(top)
  expect(text.bottom).toBeLessThanOrEqual(bottom)
  expect(active.some((key) => Math.abs(anchors(text).center - anchors(ref)[key]) < text.width / 2 + 12)).toBe(
    true,
  )
}

async function checkSnap(page, ref, side) {
  await checkGuides(page, 'ref', 'drag', [side])
  expect(Math.abs((await box(page, 'drag')).top - ref.bottom - 84)).toBeLessThan(2)
}

test('左中右参考线仅跨越状态间隙，吸附时标注净距，释放后保留位置并支持撤销', async ({ page }) => {
  await openProject(page)
  const { ref, start, move } = await beginDrag(page)
  for (const side of ['left', 'center', 'right']) {
    await move(side, side === 'center' ? -4 : 4)
    await checkSnap(page, ref, side)
  }
  await page.mouse.up()
  await checkCleared(page)
  expect(anchors(await box(page, 'drag')).right).toBeCloseTo(anchors(ref).right, 1)
  expect(await box(page, 'ref')).toEqual(ref)
  await button(page, 'Undo')
  expect(await box(page, 'drag')).toEqual(start)
  await button(page, 'Redo')
  await page.reload()
  expect(anchors(await box(page, 'drag')).right).toBeCloseTo(anchors(await box(page, 'ref')).right, 1)
})

test('缩小后按屏幕距离吸附并显示画布净距，脱离吸附后隐藏距离且自由落下', async ({ page }) => {
  await openProject(page)
  for (let i = 0; i < 4; i++) await button(page, 'Zoom out')
  const { ref, move } = await beginDrag(page)
  await move('center', 5)
  await checkSnap(page, ref, 'center')
  await move('center', 18)
  await checkGuides(page, 'ref', 'drag', [])
  const free = await box(page, 'drag')
  expect(Math.abs(anchors(free).center - anchors(ref).center - 18)).toBeLessThan(2)
  await page.mouse.up()
  await checkCleared(page)
  expect(await box(page, 'drag')).toEqual(free)
})

test('拖动分组标题吸附到组外状态时，整组平移且保持组内横纵间距', async ({ page }) => {
  await openProject(page, true)
  const peer = await box(page, 'peer')
  const { ref, start, move } = await beginDrag(page, true)
  await move('left', -4)
  await checkSnap(page, ref, 'left')
  await page.mouse.up()
  await checkCleared(page)
  const end = await box(page, 'drag')
  const other = await box(page, 'peer')
  expect(end.x).toBeCloseTo(ref.x, 1)
  expect(other.x - end.x).toBeCloseTo(peer.x - start.x, 1)
  expect(other.y - end.y).toBeCloseTo(peer.y - start.y, 1)
  await button(page, 'Undo')
  expect(await box(page, 'drag')).toEqual(start)
  expect(await box(page, 'peer')).toEqual(peer)
})

test('同宽状态向上或向下吸附时只显示一个净距，Alt 释放吸附，Esc 取消拖动', async ({ page }) => {
  await seedCanvas(page)
  await page.goto('/')
  const start = await box(page, 'n1')
  const x = anchors(start).center,
    y = start.y + start.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 5, y - 22, { steps: 4 })
  const all = ['left', 'center', 'right']
  await checkGuides(page, 'n0', 'n1', all)
  await page.mouse.move(x + 5, y + 22, { steps: 5 })
  await checkGuides(page, 'n2', 'n1', all)
  expect(anchors(await box(page, 'n1')).center).toBeCloseTo(x, 1)
  await page.keyboard.down('Alt')
  await checkCleared(page)
  expect(anchors(await box(page, 'n1')).center - x).toBeGreaterThan(3)
  await page.keyboard.up('Alt')
  await checkGuides(page, 'n2', 'n1', all)
  expect(anchors(await box(page, 'n1')).center).toBeCloseTo(x, 1)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await checkCleared(page)
  expect(await box(page, 'n1')).toEqual(start)
})

test('狭窄间隙中居中吸附时转移条件让开距离标注，松开后恢复', async ({ page }) => {
  await seedCanvas(page)
  await page.goto('/')
  await page.locator('[data-state=n0]').click()
  await page.getByLabel('State name', { exact: true }).fill('WAITING_FOR_INPUT_SIGNAL')
  await button(page, 'Back to display settings')
  const start = await box(page, 'n1')
  const target = await box(page, 'n0')
  const x = anchors(start).center,
    y = start.y + start.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(anchors(target).center + 4, target.bottom + start.height / 2 + 40, { steps: 6 })
  await checkGuides(page, 'n0', 'n1', ['center'])
  const condition = page.locator('[data-edge=e0] .edge-bg')
  const badge = await distance(page).evaluate((el) => el.parentNode.getBoundingClientRect().toJSON())
  const temp = await condition.evaluate((el) => el.getBoundingClientRect().toJSON())
  expect(temp.left > badge.right || temp.right < badge.left).toBe(true)
  await page.mouse.up()
  await checkCleared(page)
  const after = await condition.evaluate((el) => el.getBoundingClientRect().toJSON())
  expect(anchors(after).center).toBeCloseTo(anchors(target).center, 1)
})
