import { expect, test } from '@playwright/test'
import { blank } from '../src/model.js'

test.use({ viewport: { width: 1500, height: 960 } })

async function open(page, { shift = 0, offset, pinned, broken, manual } = {}) {
  const doc = {
    ...blank(),
    initial: 's0',
    verticalGap: 80,
    priorityMode: 'always',
    states: [
      ['SHUTDOWN', 0, 0],
      ['POWERUP', 0, broken ? 130 : 170 - shift],
      ['RESET_CNTR8', -608, 170 - shift],
      ['LOAD_FUSE', 0, 300 - shift],
      ['FAULT', -608, 480 - shift],
    ].map(([name, x, y], i) => ({
      id: 's' + i,
      code: 'S' + i,
      name,
      x,
      y,
      shape: 'rect',
      note: '',
      values: {},
    })),
    groups: [{ id: 'fault', name: 'Fault Flow', ids: ['s2', 's4'] }],
    transitions: [
      { id: 'start', from: 's0', to: 's1', label: "porb == 1'b1" },
      { id: 'return', from: 's2', to: 's1', fromPort: 'top', toPort: 'top', label: '' },
      { id: 'fault', from: 's1', to: 's2', fromPort: 'left', toPort: 'right', label: 'fault\n&& !ready' },
      { id: 'load', from: 's1', to: 's3', fromPort: 'bottom', toPort: 'top', label: 'ready' },
    ],
  }
  if (manual) {
    doc.groups[0].name = 'Fault recovery and shutdown'
    Object.assign(doc.transitions[1], { style: 'polyline', tracks: { first: 'v', offsets: [] } })
  }
  if (offset) {
    const anchor = pinned ? { id: 's2', ax: 1, ay: -1, dx: 505, dy: -offset } : undefined
    doc.states[1].incomingJunctions = [{ side: 'top', ratio: 0.5, dx: 0, dy: -offset, anchor }]
  }
  await page.addInitScript((project) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(project))
  }, doc)
  await page.goto('/')
  await expect(page.locator('[data-group=fault]')).toHaveCount(1)
}

// Measure the drawn states and the shared stem in canvas pixels, independent of zoom.
async function layout(page) {
  const dot = page.locator('svg.drawing .junction[data-direction=incoming] .junction-dot')
  await expect(dot).toHaveCount(1)
  return dot.evaluate((el) => {
    const state = (i) => {
      const node = document.querySelector('[data-state=s' + i + ']')
      const { f: y } = node.transform.baseVal.getItem(0).matrix
      const box = node.querySelector('.node-base').getBBox()
      return { top: y + box.y, bottom: y + box.y + box.height }
    }
    const [start, power, reset, load, fault] = [0, 1, 2, 3, 4].map(state)
    return {
      reference: start.top,
      power: power.top,
      reset: reset.top,
      fault: fault.top,
      stem: power.top - el.cy.baseVal.value,
      loadGap: load.top - power.bottom,
    }
  })
}

async function arrange(page, ids) {
  await page.keyboard.press('Escape')
  for (const i of ids) {
    await page.locator('[data-state=s' + i + '] .node-base').click({ modifiers: ['Control'] })
  }
  await page.getByRole('button', { name: 'Auto layout', exact: true }).click()
}

async function returnRoute(page) {
  return page.locator('[data-edge=return] .edge-line').evaluate((line) => {
    const dot = document.querySelector('.junction-dot')
    const frame = document.querySelector('[data-group=fault]')
    const top = frame.transform.baseVal.getItem(0).matrix.f
    const title = frame.querySelector('[data-field=name]').getBBox()
    return {
      points: line
        .getAttribute('d')
        .match(/-?[\d.]+/g)
        .map(Number),
      x: dot.cx.baseVal.value,
      y: dot.cy.baseVal.value,
      top,
      titleBottom: top + title.y + title.height,
    }
  })
}

function checkReturn({ points, x, y, top, titleBottom }) {
  const [sourceX, sourceY] = points
  expect(points).toEqual([sourceX, sourceY, sourceX, y, x, y])
  expect(y - top).toBe(42)
  expect(y - titleBottom).toBeGreaterThan(4)
}

for (const shift of [0, 40]) {
  test('Keep adjacent states aligned with ' + shift + 'px of automatic row clearance', async ({ page }) => {
    await open(page, { shift })
    const before = await layout(page)
    expect(before).toMatchObject({ power: before.reset, stem: 40, loadGap: 80 })
    for (const pair of [
      [0, 1],
      [1, 3],
    ]) {
      await arrange(page, pair)
      expect(await layout(page)).toEqual(before)
      await page.getByRole('button', { name: 'Auto layout', exact: true }).click()
      expect(await layout(page)).toEqual(before)
    }
    await page.reload()
    expect(await layout(page)).toEqual(before)
  })
}

test('Auto layout lifts the frame instead of adding bends to the return', async ({ page }) => {
  await open(page, { offset: 60 })
  const before = await layout(page)
  const original = await returnRoute(page)
  expect(before.stem).toBe(60)
  await arrange(page, [1, 3])
  expect(await layout(page)).toEqual(before)
  await arrange(page, [0, 1])
  const after = { ...before, stem: 40 }
  expect(await layout(page)).toEqual(after)
  const route = await returnRoute(page)
  checkReturn(route)
  expect(route.top).toBeLessThan(original.top)
  const action = page.getByRole('button', { name: 'Auto layout', exact: true })
  await action.click()
  expect(await returnRoute(page)).toEqual(route)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  expect(await layout(page)).toEqual(before)
  expect(await returnRoute(page)).toEqual(original)
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  await arrange(page, [1, 3])
  await page.reload()
  expect(await layout(page)).toEqual(after)
  expect(await returnRoute(page)).toEqual(route)
})

test('A manually aligned return expands the title area only while the wire needs it', async ({ page }) => {
  await open(page, { offset: 70, manual: true })
  const before = await layout(page)
  const original = await returnRoute(page)
  expect(original.top).toBeGreaterThan(original.y)
  await page.locator('[data-edge=return] .edge-condition').click()
  const y = page.getByLabel('Merge junction Y offset', { exact: true })
  // Align the wire with the original top border.
  await y.fill(String(original.top - before.reset))
  await y.press('Enter')
  checkReturn(await returnRoute(page))
  expect(await layout(page)).toEqual({ ...before, stem: before.reset - original.top })
  await y.fill('-70')
  await y.press('Enter')
  expect(await returnRoute(page)).toEqual(original)
})

test('Auto layout preserves explicitly anchored junctions', async ({ page }) => {
  await open(page, { offset: 60, pinned: true })
  const before = await layout(page)
  expect(before.stem).toBe(60)
  await arrange(page, [0, 1])
  expect(await layout(page)).toEqual(before)
})

test('A peer frame follows the incoming dot before release and returns on cancel', async ({ page }) => {
  await open(page, { offset: 70 })
  const original = await returnRoute(page)
  const dot = page.locator('svg.drawing .junction-dot')
  const box = await dot.boundingBox()
  const zoom = await dot.evaluate((el) => el.getScreenCTM().d)
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  async function drag() {
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x, y + 28 * zoom, { steps: 6 })
    const route = await returnRoute(page)
    checkReturn(route)
    expect(Math.abs(route.y - original.top)).toBeLessThanOrEqual(1)
    return route
  }
  await drag()
  await page.keyboard.press('Escape')
  await page.mouse.up()
  expect(await returnRoute(page)).toEqual(original)
  const preview = await drag()
  await page.mouse.up()
  expect(await returnRoute(page)).toEqual(preview)
})

test('A previously displaced return row recovers without moving the reference', async ({ page }) => {
  await open(page, { broken: true, offset: 60 })
  const before = await layout(page)
  expect(before.reset - before.power).toBe(40)
  await arrange(page, [0, 1])
  expect(await layout(page)).toEqual({
    ...before,
    stem: 40,
    reset: before.power,
    loadGap: 80,
    fault: before.fault - 40,
  })
})
