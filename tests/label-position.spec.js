import { expect, test } from '@playwright/test'
import { blank } from '../src/model.js'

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

const saved = (page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('stateflow.editor.project.v1')).transitions[0])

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

async function checkPosition(edge, ratio, tolerance = 1.6) {
  const target = await point(edge, ratio)
  const actual = await center(edge.locator('.edge-bg'))
  expect(Math.hypot(target.x - actual.x, target.y - actual.y)).toBeLessThan(tolerance)
}

async function moveLabel(page, edge, ratio, offset = 0) {
  const start = await center(edge.locator('.edge-condition'))
  const box = await center(edge.locator('.edge-bg'))
  const target = await point(edge, ratio, offset)
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  // Retain the initial grab offset even when a priority precedes the text.
  await page.mouse.move(start.x + target.x - box.x, start.y + target.y - box.y, { steps: 7 })
}

for (const layout of ['vertical', 'horizontal', 'polyline', 'curve', 'fork']) {
  test(`Drag a condition along a ${layout} path and snap back to its midpoint`, async ({ page }) => {
    const edge = await open(page, layout)
    const line = edge.locator('.edge-line')
    const before = await line.getAttribute('d')
    if (layout === 'polyline') expect(before).toMatch(/L.*L.*L/)
    if (layout === 'curve') expect(before).toContain('C')
    if (layout === 'fork') await expect(page.locator('.junction-stem')).toHaveCount(1)
    if (layout === 'horizontal') {
      for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Zoom out' }).click()
    }
    await moveLabel(page, edge, 0.2)
    await checkPosition(edge, 0.2)
    await page.mouse.up()
    await checkPosition(edge, 0.2)
    expect((await saved(page)).labelRatio).toBeCloseTo(0.2, 2)
    await moveLabel(page, edge, 0.5, layout === 'vertical' ? -5 : 5)
    const hint = page.locator('svg [data-label-position][data-snapped=true]')
    await expect(hint).toHaveText('50%')
    await page.mouse.up()
    await expect(hint).toHaveCount(0)
    await checkPosition(edge, 0.5, 0.5)
    await expect(line).toHaveAttribute('d', before)
    await expect(edge.locator('.edge-condition')).toHaveText('ready')
  })
}

test('Moving text is one undoable edit and Escape cancels only the current drag', async ({ page }) => {
  const edge = await open(page, 'vertical')
  const initial = await saved(page)
  await moveLabel(page, edge, 0.75)
  await page.mouse.up()
  const moved = await saved(page)
  expect(moved.labelRatio).toBeCloseTo(0.75, 2)
  expect(moved).toEqual({ ...initial, labelRatio: moved.labelRatio })
  await page.keyboard.press('Control+z')
  await checkPosition(edge, 0.5)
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
  // Start 1.5px past the path midpoint because the arrow is inset. Move
  // beyond the 4px drag threshold but stay inside the 7px snap zone.
  await moveLabel(page, edge, 0.5, 6)
  const hint = page.locator('svg [data-label-position]')
  await expect(hint).toHaveAttribute('data-snapped', 'true')
  await page.keyboard.down('Alt')
  await expect(hint).toHaveAttribute('data-snapped', 'false')
  await page.mouse.up()
  await page.keyboard.up('Alt')
  expect((await saved(page)).labelRatio).toBeGreaterThan(0.505)
  await page.getByRole('button', { name: 'Reset label position' }).click()
  expect(await saved(page)).toEqual(before)
  await checkPosition(edge, 0.5)
  await expect(line).toHaveAttribute('d', shape)
  await moveLabel(page, edge, 0.5, -5)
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
    const taller = horizontal ? 1 : 0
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
        hiddenSignals: i === taller ? [] : ['signal'],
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
    await page.addInitScript(
      (doc) => localStorage.setItem('stateflow.editor.project.v1', JSON.stringify(doc)),
      doc,
    )
    await page.goto('/')
    const axis = horizontal ? 'x' : 'y'
    const a = await page.locator('[data-state=s1] .node-base').boundingBox()
    const b = await page.locator('[data-state=s2] .node-base').boundingBox()
    const middle = (a[axis] + a[horizontal ? 'width' : 'height'] + b[axis]) / 2
    const back = page.locator('[data-edge=back]')
    // Neither the path-length midpoint nor the center of the long segment
    // needs to coincide with the center of the clear space between states.
    expect(Math.abs((await point(back, 0.5))[axis] - middle)).toBeGreaterThan(5)
    const checkAuto = async () => {
      for (const id of ['forward', 'back']) {
        const label = await center(page.locator('[data-edge=' + id + '] .edge-bg'))
        expect(label[axis]).toBeCloseTo(middle, 1)
      }
    }
    await checkAuto()
    await moveLabel(page, back, 0.6)
    await page.mouse.up()
    await checkPosition(back, 0.6)
    await moveLabel(page, back, 0.5, 4)
    await expect(page.locator('svg [data-label-position][data-snapped=true]')).toHaveText('50%')
    await page.mouse.up()
    await checkPosition(back, 0.5)
    await page.getByRole('button', { name: 'Reset label position' }).click()
    await checkAuto()
  })
}
