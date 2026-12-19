import { test, expect } from '@playwright/test'

test.use({ viewport: { width: 1440, height: 900 } })

const straight = /^M[^LCQ]+L[^LCQ]+$/
const state = (page, id) => page.locator(`svg.drawing [data-state="${id}"]`)
const line = (page, id) => page.locator(`svg.drawing [data-edge="${id}"] .edge-line`)

async function openDiagram(page, positions, edges = []) {
  const doc = {
    name: '连接点对齐',
    initial: 'a',
    states: positions.map(([id, x, y]) => ({ id, name: id, x, y, note: '', values: {} })),
    transitions: edges.map(([from, to]) => ({ id: from + to, from, to, label: '' })),
    signals: [],
  }
  await page.addInitScript((project) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(project))
  }, doc)
  await page.goto('/')
  await expect(state(page, 'b')).toBeVisible()
}

async function center(locator) {
  const r = await locator.boundingBox()
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
}

async function drag(page, from, to) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 8 })
  await page.mouse.up()
}

for (const [axis, x, y, start, end, style, pattern] of [
  ['水平', 410, 0, 'right', 'left', 'Curve', /C/],
  ['垂直', 0, 210, 'bottom', 'top', 'Polyline', /L[^LCQ]+L/],
]) {
  test(`${axis}对齐的连接点拖线默认走直线，手选${style}后刷新仍保留`, async ({ page }) => {
    await openDiagram(page, [
      ['a', 0, 0],
      ['b', x, y],
    ])
    const port = (id, side) => state(page, id).locator(`[data-port][data-side="${side}"]`)
    await drag(page, await center(port('a', start)), await center(port('b', end)))
    const path = page.locator('svg.drawing .edge-line')
    await expect(path).toHaveAttribute('d', straight)
    const box = await path.evaluate((el) => {
      const r = el.getBBox()
      return { w: r.width, h: r.height }
    })
    expect(x ? box.h : box.w).toBeCloseTo(0)
    expect(x ? box.w : box.h).toBeGreaterThan(100)
    await page.getByRole('button', { name: style, exact: true }).click()
    await expect(path).toHaveAttribute('d', pattern)
    const changed = await path.getAttribute('d')
    await page.reload()
    await expect(path).toHaveAttribute('d', changed)
  })
}

test('移动状态使自动连线重新对齐，立即恢复直线', async ({ page }) => {
  await openDiagram(
    page,
    [
      ['a', 0, 0],
      ['b', 0, 170],
    ],
    [['a', 'b']],
  )
  const path = line(page, 'ab')
  await expect(path).toHaveAttribute('d', straight)
  const original = await path.getAttribute('d')
  const from = await center(state(page, 'b').locator('.node-base'))
  const offset = { ...from, x: from.x + 52 }
  await drag(page, from, offset)
  await expect(path).not.toHaveAttribute('d', original)
  await drag(page, offset, from)
  await expect(path).toHaveAttribute('d', original)
})

test('自动连线保留自循环，并绕开位于两端中间的状态', async ({ page }) => {
  await openDiagram(
    page,
    [
      ['a', 0, 0],
      ['b', 0, 170],
      ['c', 0, 340],
    ],
    [
      ['a', 'c'],
      ['b', 'b'],
    ],
  )
  const obstacle = await state(page, 'b').locator('.node-base').boundingBox()
  for (const id of ['ac', 'bb']) {
    const path = line(page, id)
    await expect(path).not.toHaveAttribute('d', straight)
    const crosses = await path.evaluate((el, r) => {
      const matrix = el.getScreenCTM()
      const length = el.getTotalLength()
      for (let i = 0; i <= length; i += 2) {
        const { x, y } = el.getPointAtLength(i).matrixTransform(matrix)
        if (x > r.x + 1 && x < r.x + r.width - 1 && y > r.y + 1 && y < r.y + r.height - 1) return true
      }
      return false
    }, obstacle)
    expect(crosses).toBe(false)
  }
})
