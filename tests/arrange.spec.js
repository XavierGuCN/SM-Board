import { test, expect } from '@playwright/test'
import { seedCanvas } from './fixtures.js'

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
  await seedCanvas(page)
  await page.goto('/')
  await expect(state(page, 'n0')).toBeVisible()
})

test('多选竖排状态后对齐并按外框等距分布，展开信号时保持间距', async ({ page }) => {
  await move(page, state(page, 'n1'), 53, 29)
  await pick(page, ['n0', 'n1', 'n2'])
  const old = await frames(page)
  expect(old.n0.x).not.toBe(old.n1.x)
  await button(page, 'Align left')
  await button(page, 'Distribute vertically')
  const { n0, n1, n2, n4 } = await frames(page)
  expect(n0.x).toBe(n1.x)
  expect(n1.x).toBe(n2.x)
  expect(n4).toEqual(old.n4)
  const gap = n2.y - n1.y - n1.h
  expect(gap).toBeCloseTo(n1.y - n0.y - n0.h)
  await button(page, 'Back to display settings')
  await button(page, 'Select all')
  const after = await frames(page)
  expect(after.n2.y - after.n1.y - after.n1.h).toBeCloseTo(gap)
  expect(after.n1.y - after.n0.y - after.n0.h).toBeCloseTo(gap)
})
test('拖框选择、水平等距与对齐、分组命名、整体移动、取消分组和撤销', async ({ page }) => {
  await move(page, state(page, 'n6'), -27, 16)
  const left = await state(page, 'n1').boundingBox(),
    right = await state(page, 'n5').boundingBox()
  await page.mouse.move(left.x - 16, left.y - 12)
  await page.mouse.down()
  await page.mouse.move(right.x + right.width + 12, right.y + right.height + 18, { steps: 5 })
  await page.mouse.up()
  await expect(selected(page)).toHaveCount(3)
  await button(page, 'Align top')
  await button(page, 'Distribute horizontally')
  const initial = await frames(page)
  expect(initial.n1.y).toBe(initial.n6.y)
  expect(initial.n5.y).toBe(initial.n6.y)
  expect(initial.n6.x - initial.n1.x - initial.n1.w).toBeCloseTo(initial.n5.x - initial.n6.x - initial.n6.w)
  await button(page, 'Group')
  const title = page.getByLabel('Group name', { exact: true })
  await title.fill('中间分组')
  await title.blur()
  const group = page.locator('[data-group]')
  await expect(group).toContainText('中间分组')
  // Grouping reserves extra space for incoming conditions above the header.
  const grouped = await frames(page)
  expect(grouped.n1.y).toBeGreaterThan(initial.n1.y)
  await page.reload()
  await expect(group).toContainText('中间分组')
  expect(await frames(page)).toEqual(grouped)
  const heading = group.locator('[data-field=name]')
  await move(page, heading, 30, 24)
  const moved = await frames(page)
  const offset = [moved.n1.x - grouped.n1.x, moved.n1.y - grouped.n1.y]
  expect(offset[0]).toBeGreaterThan(10)
  for (const id of ['n6', 'n5'])
    expect([moved[id].x - grouped[id].x, moved[id].y - grouped[id].y]).toEqual(offset)
  expect(moved.n0).toEqual(initial.n0)
  await heading.click()
  await expect(title).toHaveValue('中间分组')
  await button(page, 'Ungroup')
  await expect(group).toHaveCount(0)
  expect(await frames(page)).toEqual(moved)
  await button(page, 'Undo')
  await expect(group).toContainText('中间分组')
  expect(await frames(page)).toEqual(moved)
  await button(page, 'Undo')
  expect(await frames(page)).toEqual(grouped)
})
test('Frame gaps and borders select the group, but states and labels inside remain independent', async ({
  page,
}) => {
  await pick(page, ['n1', 'n2'])
  await page.keyboard.press('Control+g')
  const group = page.locator('[data-group]')
  const label = page.locator('[data-edge=e1] .edge-condition')
  const name = page.getByLabel('State name', { exact: true })
  await state(page, 'n1').locator('.state-name').click()
  await expect(name).toHaveValue('STATE_1')
  await expect(selected(page)).toHaveCount(1)
  await expect(group).not.toHaveClass(/active/)

  const frame = await group.boundingBox()
  const condition = await label.boundingBox()
  const y = condition.y + condition.height / 2
  await page.mouse.click(frame.x + frame.width * 0.2, y)
  await expect(group).toHaveClass(/active/)
  await expect(selected(page)).toHaveCount(2)
  await label.click()
  await expect(page.locator('#edge-label')).toHaveValue('cond_1')
  await expect(selected(page)).toHaveCount(0)

  await page.mouse.click(frame.x, y)
  await expect(group).toHaveClass(/active/)
  await state(page, 'n2').locator('.node-base').click()
  await expect(name).toHaveValue('STATE_2')
  await expect(selected(page)).toHaveCount(1)
  await state(page, 'n6').click({ modifiers: ['Control'] })
  await expect(selected(page)).toHaveCount(2)
  await expect(state(page, 'n1')).not.toHaveClass(/active/)
  await expect(state(page, 'n2')).toHaveAttribute('data-reference', 'true')
})

test('Dragging a state inside an active frame moves only that state and retains membership', async ({
  page,
}) => {
  await pick(page, ['n1', 'n2'])
  await page.keyboard.press('Control+g')
  const group = page.locator('[data-group]')
  await group.locator('[data-field=name]').click()
  const original = await frames(page)
  await move(page, state(page, 'n1'), 41, 0)
  const moved = await frames(page)
  expect(moved.n1.x - original.n1.x).toBeGreaterThan(30)
  expect(moved.n2).toEqual(original.n2)
  await expect(selected(page)).toHaveCount(1)
  await expect(state(page, 'n1')).toHaveClass(/active/)
  await group.locator('[data-field=name]').click()
  await expect(selected(page)).toHaveCount(2)
  await button(page, 'Undo')
  expect(await frames(page)).toEqual(original)
})
test('分组快捷键、单独编辑组员和删除状态后清理分组', async ({ page }) => {
  await pick(page, ['n1', 'n2'])
  await page.keyboard.press('Control+g')
  const groups = page.locator('[data-group]')
  await expect(groups).toHaveCount(1)
  await page.keyboard.press('Control+Shift+g')
  await expect(groups).toHaveCount(0)
  await page.keyboard.press('Control+g')
  await state(page, 'n1').locator('.state-name').dblclick()
  await expect(page.locator('.inline-editor [contenteditable=true]')).toHaveText('STATE_1')
  await page.keyboard.press('Escape')
  await expect(page.getByLabel('State name', { exact: true })).toHaveValue('STATE_1')
  await button(page, 'Delete state')
  await expect(groups).toHaveCount(0)
  await expect(state(page, 'n2')).toBeVisible()
  await page.reload()
  await expect(page.locator('.node')).toHaveCount(7)
  await page.keyboard.press('Control+a')
  await expect(selected(page)).toHaveCount(7)
})
