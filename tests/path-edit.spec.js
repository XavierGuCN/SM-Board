import { test, expect } from '@playwright/test'
import { seedCanvas } from './fixtures.js'

test.use({ viewport: { width: 1440, height: 900 } })

const button = (page, name) => page.getByRole('button', { name, exact: true }).click()
const grip = (page, kind) => page.locator(`svg.drawing [data-grip="${kind}"]`)
const savedEdge = (page, id) =>
  page.evaluate((key) => {
    const doc = JSON.parse(localStorage.getItem('stateflow.editor.project.v1'))
    return doc.transitions.find((edge) => edge.id === key)
  }, id)

async function edit(page, id, style) {
  await seedCanvas(page)
  await page.goto('/')
  const line = page.locator(`svg.drawing [data-edge="${id}"] .edge-line`)
  const [x, y] = await line.evaluate((path) => {
    const p = path.getPointAtLength(16).matrixTransform(path.getScreenCTM())
    return [p.x, p.y]
  })
  await page.mouse.click(x, y)
  await button(page, style)
  return line
}

async function drag(page, handle, target) {
  const box = await handle.boundingBox()
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(target.x ?? x + target.dx, target.y ?? y + target.dy, { steps: 8 })
  await page.mouse.up()
}

test('直线两端可独立定位，拖至另一状态改接终点，支持撤销、重做和重载', async ({ page }) => {
  const line = await edit(page, 'e0', 'Straight')
  await expect(line).toHaveAttribute('d', /^M[^LCQ]+L[^LCQ]+$/)
  const original = await line.getAttribute('d')
  await page.getByLabel('Start side', { exact: true }).selectOption('left')
  await page.getByLabel('End side', { exact: true }).selectOption('right')
  await expect(line).not.toHaveAttribute('d', original)
  await expect
    .poll(() => savedEdge(page, 'e0'))
    .toMatchObject({
      style: 'straight',
      from: 'n0',
      fromPort: 'left',
      to: 'n1',
      toPort: 'right',
    })
  const previous = await line.getAttribute('d')
  const n6 = await page.locator('[data-state=n6] .node-base').boundingBox()
  await drag(page, grip(page, 'to'), { x: n6.x + n6.width * 0.7, y: n6.y + 1 })
  await expect
    .poll(() => savedEdge(page, 'e0'))
    .toMatchObject({
      from: 'n0',
      fromPort: 'left',
      to: 'n6',
      toPort: 'top',
      label: 'cond_0',
    })
  expect((await savedEdge(page, 'e0')).toRatio).toBeCloseTo(0.7, 1)
  const redirected = await line.getAttribute('d')
  expect(redirected).not.toBe(previous)
  await button(page, 'Undo')
  await expect(line).toHaveAttribute('d', previous)
  await button(page, 'Redo')
  await expect(line).toHaveAttribute('d', redirected)
  await page.reload()
  await expect(line).toHaveAttribute('d', redirected)
  await expect(page.locator('svg.drawing [data-edge]')).toHaveCount(11)
})

const segment = (page, i) => page.locator(`svg.drawing [data-edge=e0] [data-grip=segment][data-index="${i}"]`)

async function vertices(line) {
  const path = await line.getAttribute('d')
  const points = path
    .split(/[ML]/)
    .slice(1)
    .map((pair) => pair.trim().split(',').map(Number))
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i],
      [prevX, prevY] = points[i - 1]
    expect(x === prevX || y === prevY, '折线的每一段都应水平或竖直').toBe(true)
  }
  return points
}

// Grab an exposed stroke or the raised grip at its midpoint. Pixel deltas map to SVG units via the canvas zoom.
async function slide(page, line, i, dx, dy, fraction) {
  const points = await vertices(line)
  const [ax, ay] = points[i],
    [bx, by] = points[i + 1]
  const { zoom, left, top } = await line.evaluate((el) => {
    const m = el.getScreenCTM()
    return { zoom: m.a, left: m.e, top: m.f }
  })
  const x = left + (ax + (bx - ax) * fraction) * zoom
  const y = top + (ay + (by - ay) * fraction) * zoom
  await page.mouse.move(x, y)
  if (dx || dy) {
    await page.mouse.down()
    await page.mouse.move(x + dx, y + dy, { steps: 6 })
    await page.mouse.up()
  } else {
    await page.mouse.click(x, y)
  }
  return zoom
}

test('拖动折线中段只沿垂直于该段的方向移动，点击不增点，可撤销和重置', async ({ page }) => {
  const line = await edit(page, 'e0', 'Polyline')
  await expect(grip(page, 'insert')).toHaveCount(0)
  await expect(grip(page, 'bend')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Add bend' })).toHaveCount(0)
  const original = await line.getAttribute('d')
  const before = await vertices(line)
  expect(before).toHaveLength(6)
  await expect(segment(page, 2)).toHaveCount(1)
  await slide(page, line, 2, 0, 0, 0.5)
  await expect(line).toHaveAttribute('d', original)
  const z = await slide(page, line, 2, 52, 10, 0.5)
  const right = await vertices(line)
  expect(right).toHaveLength(before.length)
  for (const [i, [x, y]] of before.entries()) {
    const delta = i === 2 || i === 3 ? 52 / z : 0
    expect(Math.abs(right[i][0] - x - delta)).toBeLessThan(1)
    expect(right[i][1]).toBeCloseTo(y)
  }
  const moved = await line.getAttribute('d')
  await slide(page, line, 1, 15, -10, 0.25)
  const up = await vertices(line)
  expect(up).toHaveLength(before.length)
  for (const [i, [x, y]] of right.entries()) {
    const delta = i === 1 || i === 2 ? -10 / z : 0
    expect(up[i][0]).toBeCloseTo(x)
    expect(Math.abs(up[i][1] - y - delta)).toBeLessThan(1)
  }
  const edited = await line.getAttribute('d')
  await button(page, 'Undo')
  await expect(line).toHaveAttribute('d', moved)
  await button(page, 'Redo')
  await expect(line).toHaveAttribute('d', edited)
  await button(page, 'Reset path')
  expect(await vertices(line)).toEqual([before[0], before.at(-1)])
  await expect(page.getByRole('button', { name: 'Straight', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await button(page, 'Undo')
  await expect(line).toHaveAttribute('d', edited)
  await page.reload()
  await expect(line).toHaveAttribute('d', edited)
})

test('拖动折线首段时保持两个连接点不动并自动补齐直角线段', async ({ page }) => {
  const line = await edit(page, 'e0', 'Polyline')
  const before = await vertices(line)
  const z = await slide(page, line, 0, -36, 0, 0.6)
  const after = await vertices(line)
  expect(after[0]).toEqual(before[0])
  expect(after.at(-1)).toEqual(before.at(-1))
  const target = before[0][0] - 36 / z
  expect(
    after.some(
      ([x, y], i) => i > 0 && Math.abs(x - target) < 1 && after[i - 1][0] === x && after[i - 1][1] !== y,
    ),
  ).toBe(true)
  expect(await savedEdge(page, 'e0')).toMatchObject({ from: 'n0', to: 'n1', label: 'cond_0' })
})

test('曲率滑块和贝塞尔控制点均可改变曲线，刷新后保留手动调整', async ({ page }) => {
  const line = await edit(page, 'e7', 'Curve')
  const controls = grip(page, 'control')
  const slider = page.getByRole('slider', { name: 'Curvature', exact: true })
  await expect(line).toHaveAttribute('d', /C/)
  await expect(controls).toHaveCount(2)
  const initial = await line.getAttribute('d')
  await slider.press('PageUp')
  await expect(line).not.toHaveAttribute('d', initial)
  const curvature = Number(await slider.inputValue())
  await expect.poll(() => savedEdge(page, 'e7')).toMatchObject({ style: 'curve', curvature })
  const adjusted = await line.getAttribute('d')
  await drag(page, controls.first(), { dx: 34, dy: -18 })
  await expect(line).not.toHaveAttribute('d', adjusted)
  await expect.poll(async () => (await savedEdge(page, 'e7')).controls?.length).toBe(2)
  const modified = await line.getAttribute('d')
  await page.reload()
  await expect(line).toHaveAttribute('d', modified)
})

test('点选线段后可拖动覆盖标签的控制点，贴齐合并后还能再次拉出绕行', async ({ page }) => {
  const line = await edit(page, 'e0', 'Polyline')
  const before = await vertices(line)
  await page.mouse.click(395, 180)
  await expect(grip(page, 'from')).toHaveCount(0)
  await slide(page, line, 0, 0, 0, 0.6)
  const zoom = await line.evaluate((el) => el.getScreenCTM().a)
  await slide(page, line, 2, (before[0][0] - before[2][0]) * zoom, 0, 0.5)
  await expect(line).toHaveAttribute('d', /^M[^LCQ]+L[^LCQ]+$/)
  const flat = await vertices(line)
  expect(flat).toEqual([before[0], before.at(-1)])
  await expect(page.getByRole('button', { name: 'Straight', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await slide(page, line, 0, -68, 0, 0.5)
  const detour = await vertices(line)
  expect(detour).toHaveLength(6)
  expect(detour[0]).toEqual(flat[0])
  expect(detour.at(-1)).toEqual(flat.at(-1))
  const edited = await line.getAttribute('d')
  await button(page, 'Reverse direction')
  const reversed = await vertices(line)
  expect(reversed[0][1]).toBeGreaterThan(reversed.at(-1)[1])
  await button(page, 'Reverse direction')
  await expect(line).toHaveAttribute('d', edited)
})

test('缩小画布后末段中部仍可拖动，终点圆点不会接管线段拖动', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const line = await edit(page, 'e0', 'Polyline')
  const before = await vertices(line)
  const z = await slide(page, line, before.length - 2, -48, 0, 0.5)
  const after = await vertices(line)
  expect(after[0]).toEqual(before[0])
  expect(after.at(-1)).toEqual(before.at(-1))
  const target = before.at(-1)[0] - 48 / z
  expect(
    after.some(
      ([x, y], i) => i > 0 && Math.abs(x - target) < 1 && after[i - 1][0] === x && after[i - 1][1] !== y,
    ),
  ).toBe(true)
  await expect.poll(() => savedEdge(page, 'e0')).toMatchObject({ from: 'n0', to: 'n1', label: 'cond_0' })
})

test('同一端口的自循环保持直角，拖动外侧线段后仍可保存并反向还原路径', async () => {
  const { edgePath } = await import('../src/paths.js')
  const { segmentPatch, reverseTracks, trackPath } = await import('../src/segments.js')
  const node = { x: 0, y: 0, w: 206, h: 155, left: -103, right: 103, top: -77.5, bottom: 77.5 }
  const auto = { start: { x: 41, y: -77.5 }, end: { x: -41, y: -80.5 } }
  for (const side of ['top', 'bottom', 'left', 'right']) {
    const line = { from: 'n', to: 'n', style: 'polyline', fromPort: side, toPort: side }
    const path = edgePath(line, node, node, auto)
    const patch = segmentPatch({ ...line, ...path }, 3, -23, 17, 1)
    const next = edgePath({ ...line, ...JSON.parse(JSON.stringify(patch)) }, node, node, auto)
    expect(next.start).toEqual(path.start)
    expect(next.end).toEqual(path.end)
    expect(next.path).not.toBe(path.path)
    for (const { points } of [path, next]) {
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1],
          b = points[i]
        expect(a.x === b.x || a.y === b.y).toBe(true)
      }
    }
    const reversed = trackPath(next.end, next.start, reverseTracks(patch.tracks)).reverse()
    expect(reversed).toHaveLength(next.points.length)
    reversed.forEach((p, i) => {
      expect(p.x).toBeCloseTo(next.points[i].x)
      expect(p.y).toBeCloseTo(next.points[i].y)
    })
  }
})
