import { test, expect } from '@playwright/test'

test.use({ viewport: { width: 1440, height: 900 } })
const button = (page, name) => page.getByRole('button', { name, exact: true }).click()
const state = (page, id) => page.locator('[data-state="' + id + '"]')
const selected = (page) => page.locator('.node.active')
async function move(page, locator, dx, dy) {
  const { x, y, width, height } = await locator.boundingBox()
  await page.mouse.move(x + width / 2, y + height / 2)
  await page.mouse.down()
  await page.mouse.move(x + width / 2 + dx, y + height / 2 + dy, { steps: 6 })
  await page.mouse.up()
}
async function frames(page) {
  return page.locator('.node').evaluateAll((nodes) =>
    Object.fromEntries(
      nodes.map((n) => {
        const m = n.transform.baseVal.getItem(0).matrix
        const r = n.querySelector('.node-base').getBBox()
        return [n.dataset.state, { x: m.e, y: m.f, w: r.width, h: r.height }]
      }),
    ),
  )
}
async function pick(page, ids) {
  await state(page, ids[0]).click()
  for (const id of ids.slice(1)) await state(page, id).click({ modifiers: ['Shift'] })
  await expect(selected(page)).toHaveCount(ids.length)
}
test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(state(page, 'idle')).toBeVisible()
})

test('多选竖排状态后对齐并按外框等距分布，展开信号时保持间距', async ({ page }) => {
  await move(page, state(page, 'check'), 53, 29)
  await pick(page, ['idle', 'check', 'run'])
  const old = await frames(page)
  expect(old.idle.x).not.toBe(old.check.x)
  await button(page, '左对齐')
  await button(page, '垂直等距')
  const { idle, check, run, pause } = await frames(page)
  expect(idle.x).toBe(check.x)
  expect(check.x).toBe(run.x)
  expect(pause).toEqual(old.pause)
  const gap = run.y - check.y - check.h
  expect(gap).toBeCloseTo(check.y - idle.y - idle.h)
  await button(page, '返回显示设置')
  await button(page, '全选')
  const after = await frames(page)
  expect(after.run.y - after.check.y - after.check.h).toBeCloseTo(gap)
  expect(after.check.y - after.idle.y - after.idle.h).toBeCloseTo(gap)
})
test('拖框选择、水平等距与对齐、分组命名、整体移动、取消分组和撤销', async ({ page }) => {
  await move(page, state(page, 'idle'), -27, 16)
  const left = await state(page, 'lock').boundingBox(),
    right = await state(page, 'stop').boundingBox()
  await page.mouse.move(left.x - 16, left.y - 12)
  await page.mouse.down()
  await page.mouse.move(right.x + right.width + 12, right.y + right.height + 18, { steps: 5 })
  await page.mouse.up()
  await expect(selected(page)).toHaveCount(3)
  await button(page, '顶部对齐')
  await button(page, '水平等距')
  const initial = await frames(page)
  expect(initial.lock.y).toBe(initial.idle.y)
  expect(initial.stop.y).toBe(initial.idle.y)
  expect(initial.idle.x - initial.lock.x - initial.lock.w).toBeCloseTo(
    initial.stop.x - initial.idle.x - initial.idle.w,
  )
  await button(page, '分组')
  const title = page.getByLabel('分组名称', { exact: true })
  await title.fill('启动阶段')
  await title.blur()
  const group = page.locator('[data-group]')
  await expect(group).toContainText('启动阶段')
  await page.reload()
  await expect(group).toContainText('启动阶段')
  await move(page, state(page, 'idle'), 30, 24)
  const moved = await frames(page)
  const offset = [moved.lock.x - initial.lock.x, moved.lock.y - initial.lock.y]
  expect(offset[0]).toBeGreaterThan(10)
  for (const id of ['idle', 'stop'])
    expect([moved[id].x - initial[id].x, moved[id].y - initial[id].y]).toEqual(offset)
  expect(moved.check).toEqual(initial.check)
  await state(page, 'idle').click()
  await expect(title).toHaveValue('启动阶段')
  await button(page, '取消分组')
  await expect(group).toHaveCount(0)
  expect(await frames(page)).toEqual(moved)
  await button(page, '撤销')
  await expect(group).toContainText('启动阶段')
  await button(page, '撤销')
  expect(await frames(page)).toEqual(initial)
})
test('分组快捷键、单独编辑组员和删除状态后清理分组', async ({ page }) => {
  await pick(page, ['check', 'run'])
  await page.keyboard.press('Control+g')
  const groups = page.locator('[data-group]')
  await expect(groups).toHaveCount(1)
  await page.keyboard.press('Control+Shift+g')
  await expect(groups).toHaveCount(0)
  await page.keyboard.press('Control+g')
  await state(page, 'check').dblclick()
  await expect(page.getByLabel('状态名称', { exact: true })).toHaveValue('CHECK')
  await button(page, '删除状态')
  await expect(groups).toHaveCount(0)
  await expect(state(page, 'run')).toBeVisible()
  await page.reload()
  await expect(page.locator('.node')).toHaveCount(7)
  await page.keyboard.press('Control+a')
  await expect(selected(page)).toHaveCount(7)
})
