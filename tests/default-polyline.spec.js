import { test, expect } from '@playwright/test'

test.use({ viewport: { width: 1440, height: 900 } })

const node = (page, id) => page.locator(`svg.drawing [data-state="${id}"]`)
const straight = /^M[^LCQ]+L[^LCQ]+$/

async function openDiagram(page, positions, connected = true) {
  const doc = {
    name: '自动折线',
    initial: 'a',
    states: positions.map(([id, x, y]) => ({ id, name: id, x, y, note: '', values: {} })),
    transitions: connected ? [{ id: 'ab', from: 'a', to: 'b', label: 'go' }] : [],
    signals: [],
  }
  await page.addInitScript((project) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(project))
  }, doc)
  await page.goto('/')
  await expect(node(page, 'b')).toBeVisible()
  return page.locator('svg.drawing .edge-line')
}

async function center(locator) {
  const r = await locator.boundingBox()
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
}

async function drag(page, a, b) {
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move(b.x, b.y, { steps: 8 })
  await page.mouse.up()
}

// Use the actual rendered path in screen coordinates, independent of zoom and choice of lane.
async function orthogonalSegments(line) {
  await expect(line).toHaveAttribute('d', /^M[\d.,\s-]+(?:L[\d.,\s-]+){2,}$/)
  const points = await line.evaluate((el) => {
    const matrix = el.getScreenCTM()
    return el
      .getAttribute('d')
      .split(/[ML]/)
      .slice(1)
      .map((pair) => {
        const [x, y] = pair
          .trim()
          .split(/[,\s]+/)
          .map(Number)
        const p = new DOMPoint(x, y).matrixTransform(matrix)
        return { x: p.x, y: p.y }
      })
  })
  return points.slice(1).map((b, i) => {
    const a = points[i]
    const dx = Math.abs(b.x - a.x)
    const dy = Math.abs(b.y - a.y)
    expect(Math.min(dx, dy), `第 ${i + 1} 段应水平或竖直`).toBeCloseTo(0)
    return { a, b, length: Math.max(dx, dy), horizontal: dx > dy }
  })
}

test('错列状态默认使用可拖动的直角折线，撤销并重新载入后仍可自动拉直', async ({ page }) => {
  const line = await openDiagram(page, [
    ['a', 0, 0],
    ['b', 130, 230],
  ])
  const segments = await orthogonalSegments(line)
  const original = await line.getAttribute('d')
  const { a, b, horizontal } = segments.sort((s, t) => t.length - s.length)[0]
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  const axis = horizontal ? 'y' : 'x'
  const drop = { ...mid, [axis]: mid[axis] + 20 }
  await drag(page, mid, drop)
  await expect(line).not.toHaveAttribute('d', original)
  const edited = await orthogonalSegments(line)
  expect(edited.some((s) => s.horizontal === horizontal && Math.abs(s.a[axis] - drop[axis]) < 1)).toBe(true)

  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(line).toHaveAttribute('d', original)
  await page.reload()
  await expect(line).toHaveAttribute('d', original)
  const source = await center(node(page, 'a').locator('.node-base'))
  const target = await center(node(page, 'b').locator('.node-base'))
  await drag(page, target, { ...target, x: source.x })
  await expect(line).toHaveAttribute('d', straight)
  expect(await line.evaluate((el) => el.getBBox().width)).toBeCloseTo(0)
})

test('手动连接点错开时走折线，对齐后拉直，明确选择的曲线不受影响', async ({ page }) => {
  const line = await openDiagram(
    page,
    [
      ['a', 0, 0],
      ['b', 0, 210],
    ],
    false,
  )
  const port = (id, side) => center(node(page, id).locator(`[data-port][data-side="${side}"]`))
  await drag(page, await port('a', 'bottom'), await port('b', 'top'))
  await expect(line).toHaveAttribute('d', straight)

  const start = page.getByLabel('Start offset', { exact: true })
  const end = page.getByLabel('End offset', { exact: true })
  await end.press('Home')
  await orthogonalSegments(line)
  await start.press('Home')
  await expect(line).toHaveAttribute('d', straight)
  await page.getByRole('button', { name: 'Curve', exact: true }).click()
  await start.press('End')
  await expect(line).toHaveAttribute('d', /C/)
  await end.press('End')
  await expect(line).toHaveAttribute('d', /C/)
  await page.reload()
  await expect(line).toHaveAttribute('d', /C/)
})

test('跨行自动折线绕开中间状态', async ({ page }) => {
  const line = await openDiagram(page, [
    ['a', 0, 0],
    ['c', 45, 170],
    ['b', 90, 340],
  ])
  const r = await node(page, 'c').locator('.node-base').boundingBox()
  for (const { a, b } of await orthogonalSegments(line)) {
    const crosses =
      Math.max(a.x, b.x) > r.x + 1 &&
      Math.min(a.x, b.x) < r.x + r.width - 1 &&
      Math.max(a.y, b.y) > r.y + 1 &&
      Math.min(a.y, b.y) < r.y + r.height - 1
    expect(crosses, '自动折线不应穿过状态 c').toBe(false)
  }
})
