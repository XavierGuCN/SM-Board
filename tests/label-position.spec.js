import { expect, test } from '@playwright/test'
import { blank } from '../src/model.js'
import { encode } from '../src/segments.js'

test.use({ viewport: { width: 1440, height: 900 } })

async function open(page, layout) {
  const horizontal = layout === 'horizontal'
  const fork = layout === 'fork'
  const positions = [[0, 0], horizontal ? [710, 0] : [layout === 'polyline' ? 310 : 0, 420]]
  if (fork) positions.push([370, 420])
  const doc = {
    ...blank(),
    initial: 's1',
    states: positions.map(([x, y], i) => ({
      id: 's' + (i + 1),
      code: 'S' + (i + 1),
      name: 'STATE_' + (i + 1),
      x,
      y,
      note: '',
      values: {},
    })),
    transitions: positions.slice(1).map((_, i) => ({
      id: 'e' + i,
      from: 's1',
      to: 's' + (i + 2),
      fromPort: horizontal ? 'right' : 'bottom',
      toPort: horizontal ? 'left' : 'top',
      label: i ? 'skip' : 'ready',
      ...(!fork && { style: ['polyline', 'curve'].includes(layout) ? layout : 'straight' }),
      // The cubic's parameter midpoint differs from the half-length point.
      ...(layout === 'curve' && {
        controls: [
          { x: 245, y: 105 },
          { x: 0, y: -60 },
        ],
      }),
    })),
  }
  await page.addInitScript((project) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(project))
  }, doc)
  await page.goto('/')
  const edge = page.locator('svg.drawing [data-edge=e0]')
  await expect(edge.locator('.edge-condition')).toHaveText('ready')
  return edge
}

const saved = (page, index = 0) =>
  page.evaluate((i) => JSON.parse(localStorage.getItem('stateflow.editor.project.v1')).transitions[i], index)

// Measure the SVG itself so the tests are independent of routing and projection code.
function point(edge, ratio, offset = 0) {
  return edge.locator('.edge-line').evaluate(
    (path, { ratio, offset }) => {
      const m = path.getScreenCTM()
      const p = path.getPointAtLength(path.getTotalLength() * ratio + offset / m.a).matrixTransform(m)
      return { x: p.x, y: p.y }
    },
    { ratio, offset },
  )
}

async function center(locator) {
  const box = await locator.boundingBox()
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

async function checkCenter(edge, target, tolerance = 1.6) {
  const actual = await center(edge.locator('.edge-bg'))
  expect(Math.hypot(target.x - actual.x, target.y - actual.y)).toBeLessThan(tolerance)
}

async function checkPosition(edge, ratio) {
  await checkCenter(edge, await point(edge, ratio))
}

async function moveLabelTo(page, edge, target) {
  const start = await center(edge.locator('.edge-condition'))
  const box = await center(edge.locator('.edge-bg'))
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  // Retain the initial grab offset even when a priority precedes the text.
  await page.mouse.move(start.x + target.x - box.x, start.y + target.y - box.y, { steps: 7 })
}

async function moveLabel(page, edge, ratio) {
  await moveLabelTo(page, edge, await point(edge, ratio))
}

for (const layout of ['vertical', 'horizontal', 'polyline', 'curve', 'fork']) {
  test(`Drag a condition along a ${layout} path and snap back to automatic placement`, async ({ page }) => {
    const edge = await open(page, layout)
    const line = edge.locator('.edge-line')
    const before = await line.getAttribute('d')
    if (layout === 'polyline') expect(before).toMatch(/L.*L.*L/)
    if (layout === 'curve') expect(before).toContain('C')
    if (layout === 'fork') await expect(page.locator('.junction-stem')).toHaveCount(1)
    if (layout === 'horizontal') {
      for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Zoom out' }).click()
    }
    const auto = await center(edge.locator('.edge-bg'))
    await moveLabel(page, edge, 0.2)
    await checkPosition(edge, 0.2)
    await page.mouse.up()
    await checkPosition(edge, 0.2)
    expect((await saved(page)).labelRatio).toBeCloseTo(0.2, 2)
    const axis = layout === 'horizontal' || layout === 'polyline' ? 'x' : 'y'
    await moveLabelTo(page, edge, { ...auto, [axis]: auto[axis] + 5 })
    const hint = page.locator('svg [data-label-position][data-snapped=true]')
    await expect(hint).toHaveText('Center')
    await checkCenter(edge, auto, 0.5)
    await page.mouse.up()
    await expect(hint).toHaveCount(0)
    await checkCenter(edge, auto, 0.5)
    expect(await saved(page)).not.toHaveProperty('labelRatio')
    await expect(line).toHaveAttribute('d', before)
    await expect(edge.locator('.edge-condition')).toHaveText('ready')
  })
}

test('Moving text is one undoable edit and Escape cancels only the current drag', async ({ page }) => {
  const edge = await open(page, 'vertical')
  const initial = await saved(page)
  const auto = await center(edge.locator('.edge-bg'))
  await moveLabel(page, edge, 0.75)
  await page.mouse.up()
  const moved = await saved(page)
  expect(moved.labelRatio).toBeCloseTo(0.75, 2)
  expect(moved).toEqual({ ...initial, labelRatio: moved.labelRatio })
  await page.keyboard.press('Control+z')
  await checkCenter(edge, auto, 0.5)
  await page.keyboard.press('Control+Shift+z')
  await checkPosition(edge, 0.75)
  await moveLabel(page, edge, 0.25)
  await checkPosition(edge, 0.25)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await checkPosition(edge, 0.75)
  await page.reload()
  await checkPosition(edge, 0.75)
  await edge.locator('.edge-condition').dblclick()
  const editor = page.locator('.inline-editor [contenteditable=true]')
  await expect(editor).toBeFocused()
  await expect(editor).toHaveText('ready')
  await page.keyboard.insertText('valid')
  await page.keyboard.press('Control+Enter')
  await expect(edge.locator('.edge-condition')).toHaveText('valid')
  await checkPosition(edge, 0.75)
})

test('Alt bypasses snapping, and Reset restores automatic placement without resetting the line', async ({
  page,
}) => {
  const edge = await open(page, 'vertical')
  const before = await saved(page)
  const line = edge.locator('.edge-line')
  const shape = await line.getAttribute('d')
  const auto = await center(edge.locator('.edge-bg'))
  // Move beyond the 4px drag threshold but stay inside the 7px snap zone.
  await moveLabelTo(page, edge, { ...auto, y: auto.y + 6 })
  const hint = page.locator('svg [data-label-position]')
  await expect(hint).toHaveAttribute('data-snapped', 'true')
  await page.keyboard.down('Alt')
  await expect(hint).toHaveAttribute('data-snapped', 'false')
  await page.mouse.up()
  await page.keyboard.up('Alt')
  expect((await saved(page)).labelRatio).toBeGreaterThan(0.505)
  await page.getByRole('button', { name: 'Reset label position' }).click()
  expect(await saved(page)).toEqual(before)
  await checkCenter(edge, auto, 0.5)
  await expect(line).toHaveAttribute('d', shape)
  await moveLabelTo(page, edge, { ...auto, y: auto.y - 5 })
  await page.mouse.up()
  expect(await saved(page)).toEqual(before)
})

test('The saved fraction follows state movement, rerouting and a direction reversal', async ({ page }) => {
  const edge = await open(page, 'vertical')
  await moveLabel(page, edge, 0.3)
  await page.mouse.up()
  const ratio = (await saved(page)).labelRatio
  const target = await center(page.locator('[data-state=s2] .node-base'))
  await page.mouse.move(target.x, target.y)
  await page.mouse.down()
  await page.mouse.move(target.x + 168, target.y + 50, { steps: 5 })
  await page.mouse.up()
  await expect(edge.locator('.edge-line')).toHaveAttribute('d', /L.*L.*L/)
  await checkPosition(edge, ratio)
  await edge.locator('.edge-condition').click()
  await page.getByRole('button', { name: 'Curve', exact: true }).click()
  await checkPosition(edge, ratio)
  await page.getByRole('button', { name: 'Reverse direction' }).click()
  await checkPosition(edge, 1 - ratio)
})

for (const horizontal of [false, true]) {
  test(`A ${horizontal ? 'horizontal' : 'vertical'} return label centers in the gap between unequal states`, async ({
    page,
  }) => {
    const side = horizontal ? 'top' : 'right'
    const doc = {
      ...blank(),
      initial: 's1',
      priorityMode: 'always',
      signals: [{ id: 'signal', name: 'out', width: 1, defaultValue: '0', description: '' }],
      visible: ['signal'],
      states: ['STATE_MOSOFF', 'STATE_GET_NEW_MASK'].map((name, i) => ({
        id: 's' + (i + 1),
        code: 'S' + (13 + i),
        name,
        x: horizontal ? i * 500 : 0,
        y: horizontal ? 0 : i * 180,
        note: '',
        values: {},
        hiddenSignals: i === 0 ? [] : ['signal'],
      })),
      groups: horizontal ? [] : [{ id: 'g1', name: 'Group 1', ids: ['s1', 's2'] }],
      transitions: [
        {
          id: 'forward',
          from: 's1',
          to: 's2',
          fromPort: horizontal ? 'right' : 'bottom',
          toPort: horizontal ? 'left' : 'top',
          label: '',
        },
        {
          id: 'back',
          from: 's2',
          to: 's1',
          fromPort: side,
          toPort: side,
          label: '',
          style: 'polyline',
          tracks: horizontal ? { first: 'v', offsets: [-110] } : { first: 'h', offsets: [140] },
        },
      ],
    }
    await page.addInitScript((doc) => {
      const key = 'stateflow.editor.project.v1'
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
    }, doc)
    await page.goto('/')
    const axis = horizontal ? 'x' : 'y'
    const back = page.locator('[data-edge=back]')
    // Exclude the wider hover and selection strokes after moving a state.
    const stateCorner = (id) =>
      page.locator('[data-state=' + id + '] .node-base').evaluate((el, far) => {
        const { x, y, width, height } = el.getBBox()
        const corner = far ? new DOMPoint(x + width, y + height) : new DOMPoint(x, y)
        const point = corner.matrixTransform(el.getScreenCTM())
        return { x: point.x, y: point.y }
      }, id === 's1')
    const checkAuto = async () => {
      const a = await stateCorner('s1')
      const b = await stateCorner('s2')
      const middle = (a[axis] + b[axis]) / 2
      for (const id of ['forward', 'back']) {
        const label = await center(page.locator('[data-edge=' + id + '] .edge-bg'))
        expect(label[axis]).toBeCloseTo(middle, 1)
      }
      return middle
    }
    const middle = await checkAuto()
    const auto = await center(back.locator('.edge-bg'))
    const hint = page.locator('svg [data-label-position]')
    // Both the long run and the whole wire have different midpoints
    // from the gap. The old half-length location must no longer attract.
    expect(Math.abs((await point(back, 0.5))[axis] - middle)).toBeGreaterThan(12)
    const manual = await point(back, 0.5, 4)
    await moveLabelTo(page, back, manual)
    await expect(hint).toHaveAttribute('data-snapped', 'false')
    await page.mouse.up()
    await checkCenter(back, manual)
    expect((await saved(page, 1)).labelRatio).toBeGreaterThan(0.5)
    await moveLabelTo(page, back, { ...auto, [axis]: middle + 4 })
    await expect(hint).toHaveAttribute('data-snapped', 'true')
    await expect(hint).toHaveText('Center')
    await checkAuto()
    await page.mouse.up()
    expect(await saved(page, 1)).not.toHaveProperty('labelRatio')
    await page.keyboard.press('Control+z')
    await checkCenter(back, manual)
    await page.keyboard.press('Control+Shift+z')
    await checkAuto()
    const state = await center(page.locator('[data-state=s2] .node-base'))
    await page.mouse.move(state.x, state.y)
    await page.mouse.down()
    await page.mouse.move(state.x + (horizontal ? 80 : 0), state.y + (horizontal ? 0 : 80), { steps: 5 })
    await page.mouse.up()
    expect(await checkAuto()).toBeCloseTo(middle + 40, 0)
    await page.reload()
    await checkAuto()
  })
}

// The extra turn after the central segment makes the path midpoint land
// at its far end. Only the segment's own center should act as a magnet.
for (const [stacked, offset] of [
  [true, 0],
  [false, 0],
  [true, -300],
  [false, -160],
]) {
  test(`A central ${stacked ? 'horizontal' : 'vertical'} segment has one snap point and two free ends (offset ${offset})`, async ({
    page,
  }) => {
    const path = stacked
      ? [
          [0, 25],
          [0, 180],
          [180, 180],
          [180, 285],
          [offset, 285],
          [offset, 332],
        ]
      : [
          [103, 0],
          [320, 0],
          [320, 180],
          [480, 180],
          [480, offset],
          [534, offset],
        ]
    const doc = {
      ...blank(),
      initial: 's1',
      states: [0, 1].map((i) => ({
        id: 's' + (i + 1),
        code: 'S' + (i + 1),
        name: 'STATE_' + (i + 1),
        x: i * (stacked ? offset : 640),
        y: i * (stacked ? 360 : offset),
        note: '',
        values: {},
      })),
      transitions: [
        {
          id: 'wire',
          from: 's1',
          to: 's2',
          label: 'ready',
          style: 'polyline',
          fromPort: stacked ? 'bottom' : 'right',
          toPort: stacked ? 'top' : 'left',
          tracks: encode(path.map(([x, y]) => ({ x, y }))),
        },
      ],
    }
    await page.addInitScript(
      (doc) => localStorage.setItem('stateflow.editor.project.v1', JSON.stringify(doc)),
      doc,
    )
    await page.goto('/')
    const edge = page.locator('[data-edge=wire]')
    const hint = page.locator('svg [data-label-position]')
    const onBar = (distance) =>
      edge.locator('.edge-line').evaluate(
        (el, [x, y]) => {
          const p = new DOMPoint(x, y).matrixTransform(el.getScreenCTM())
          return { x: p.x, y: p.y }
        },
        stacked ? [distance, 180] : [320, distance],
      )
    const middle = await onBar(90)
    await checkCenter(edge, middle, 0.5)
    for (const distance of [40, 140]) {
      const target = await onBar(distance)
      await moveLabelTo(page, edge, target)
      await expect(hint).toHaveAttribute('data-snapped', 'false')
      await page.mouse.up()
      await checkCenter(edge, target)
    }
    await moveLabelTo(page, edge, await onBar(94))
    await expect(hint).toHaveText('Center')
    await checkCenter(edge, middle, 0.5)
    await page.mouse.up()
    expect(await saved(page)).not.toHaveProperty('labelRatio')
    await checkCenter(edge, middle, 0.5)
  })
}
