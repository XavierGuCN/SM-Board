import { test, expect } from '@playwright/test'

test.use({ viewport: { width: 1440, height: 900 } })

const drawing = (page) => page.locator('svg.drawing')
const state = (page, id) => drawing(page).locator(`[data-state="${id}"]`)
const button = (page, name) => page.getByRole('button', { name, exact: true })

// Read the SVG transform in the same screen coordinates as mouse events.
const view = (page) =>
  drawing(page)
    .locator(':scope > g')
    .evaluate((world) => {
      const { a, e, f } = world.getScreenCTM()
      return { x: e, y: f, zoom: a }
    })

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(state(page, 'idle')).toBeVisible()
})

test('普通滚轮上下滚动，Shift 横向滚动，Ctrl 以鼠标位置为中心缩放', async ({ page }) => {
  const box = await drawing(page).boundingBox()
  const x = Math.round(box.x + box.width * 0.31)
  const y = Math.round(box.y + box.height * 0.42)
  await page.mouse.move(x, y)
  const start = await view(page)
  await page.mouse.wheel(0, 100)
  await expect.poll(async () => (await view(page)).y).toBeLessThan(start.y)
  const down = await view(page)
  expect(down.x).toBeCloseTo(start.x)
  expect(down.zoom).toBe(start.zoom)
  await page.mouse.wheel(0, -100)
  await expect.poll(async () => (await view(page)).y).toBeCloseTo(start.y)

  await page.keyboard.down('Shift')
  await page.mouse.wheel(0, 80)
  await expect.poll(async () => (await view(page)).x).toBeLessThan(start.x)
  await page.keyboard.up('Shift')
  const shifted = await view(page)
  expect(shifted.y).toBeCloseTo(start.y)
  expect(shifted.zoom).toBe(start.zoom)

  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -120)
  await expect.poll(async () => (await view(page)).zoom).toBeGreaterThan(shifted.zoom)
  await page.keyboard.up('Control')
  const zoomed = await view(page)
  expect((x - zoomed.x) / zoomed.zoom).toBeCloseTo((x - shifted.x) / shifted.zoom)
  expect((y - zoomed.y) / zoomed.zoom).toBeCloseTo((y - shifted.y) / shifted.zoom)
})

test('选择工具直接框选，Shift 点击追加，双击空白处仍可新建状态', async ({ page }) => {
  await expect(page.getByRole('button', { name: /多选/ })).toHaveCount(0)
  await page.keyboard.press('m')
  await expect(button(page, '选择 (V)')).toHaveAttribute('aria-pressed', 'true')
  const start = await view(page)
  const idle = await state(page, 'idle').boundingBox()
  const check = await state(page, 'check').boundingBox()
  await page.mouse.move(idle.x - 18, idle.y - 16)
  await page.mouse.down()
  await page.mouse.move(check.x + check.width + 18, check.y + check.height + 16, { steps: 6 })
  await page.mouse.up()
  const selected = drawing(page).locator('.node.active .state-code')
  await expect(selected).toHaveText(['S0', 'S1'])
  expect(await view(page)).toEqual(start)
  await state(page, 'run').click({ modifiers: ['Shift'] })
  await expect(selected).toHaveText(['S0', 'S1', 'S2'])
  await expect(button(page, '完成')).toHaveCount(0)
  await expect(button(page, '分组')).toBeEnabled()

  for (let i = 0; i < 3; i++) await page.keyboard.press('-')
  const { width, height } = await drawing(page).boundingBox()
  await drawing(page).dblclick({ position: { x: width * 0.7, y: height * 0.9 } })
  await expect(drawing(page).locator('.node')).toHaveCount(9)
  await expect(page.getByLabel('状态编号', { exact: true })).toHaveValue('S8')
})

test('空格拖动、中键拖动和手形工具都平移画布，不改变状态位置', async ({ page }) => {
  const check = state(page, 'check')
  const initial = await check.getAttribute('transform')
  async function pan(mouseButton, dx, dy) {
    const before = await view(page)
    const box = await check.boundingBox()
    const x = Math.round(box.x + box.width / 2)
    const y = Math.round(box.y + box.height / 2)
    await page.mouse.move(x, y)
    await page.mouse.down({ button: mouseButton })
    await page.mouse.move(x + dx, y + dy, { steps: 5 })
    await page.mouse.up({ button: mouseButton })
    const after = await view(page)
    expect(after.x - before.x).toBeCloseTo(dx)
    expect(after.y - before.y).toBeCloseTo(dy)
    expect(after.zoom).toBe(before.zoom)
    await expect(check).toHaveAttribute('transform', initial)
    await expect(drawing(page).locator('.node.active')).toHaveCount(0)
  }
  await page.keyboard.down('Space')
  await pan('left', 44, -26)
  await page.keyboard.up('Space')
  await pan('middle', -50, 32)
  await button(page, '平移 (H)').click()
  await pan('left', 19, 27)
})
