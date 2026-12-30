import { test, expect } from '@playwright/test'
import { blank } from '../src/model.js'

test.use({ viewport: { width: 1540, height: 960 } })

const dots = (page) => page.locator('.junction[data-direction=incoming] circle.junction-dot')
const card = (page, id) => page.locator(`[data-state=s${id}] .node-base`)
const leftPort = (page, id) => page.locator(`[data-port=s${id}][data-side=left]`)

async function open(page, sources = [21, 17, 19], configure) {
  const project = {
    ...blank(),
    initial: 's12',
    priorityMode: 'always',
    states: [12, 17, 19, 21].map((id, i) => ({
      id: 's' + id,
      code: 'S' + id,
      name: ['RESET_CNTR3', 'EXIT_PWM', 'TRANS_TO_PFM', 'PFM'][i],
      x: 0,
      y: i * 160,
      shape: 'rect',
      note: '',
      values: {},
    })),
    groups: [{ id: 'g5', name: 'Group 5', ids: ['s19', 's21'] }],
    transitions: sources.map((id) => ({
      id: 'e' + id,
      from: 's' + id,
      fromPort: 'left',
      to: 's12',
      toPort: 'left',
      label: 'ready_' + id,
    })),
  }
  configure?.(project)
  await page.addInitScript((doc) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
  }, project)
  await page.goto('/')
  await expect(card(page, 12)).toBeVisible()
}

// Read actual SVG geometry independently of zoom, edge order and which
// path owns the last elbow. No vertical interval may be painted twice.
async function check(page, count = 3) {
  await expect(dots(page)).toHaveCount(count - 1)
  await expect(page.locator('.junction-stem[marker-end]')).toHaveCount(1)
  await expect(page.locator('.edge-line[marker-end], .label-leader')).toHaveCount(0)
  const { states, points, branches, runs, group } = await page.evaluate(() => {
    const all = (selector) => [...document.querySelectorAll(selector)]
    const box = (node) => {
      const { x, y, width, height } = node.getBBox()
      const { e, f } = node.parentNode.transform.baseVal.getItem(0).matrix
      return { left: e + x, right: e + x + width, y: f + y + height / 2 }
    }
    const runs = all('.junction-stem, .edge-line').flatMap((path) => {
      const vertices = path
        .getAttribute('d')
        .slice(1)
        .split(' L')
        .map((p) => p.split(',').map(Number))
      return vertices.slice(1).map((end, i) => [...vertices[i], ...end])
    })
    return {
      states: [12, 17, 19, 21].map((id) => box(document.querySelector(`[data-state=s${id}] .node-base`))),
      points: all('.junction-dot')
        .map((c) => [Number(c.getAttribute('cx')), Number(c.getAttribute('cy'))])
        .sort((a, b) => a[1] - b[1]),
      branches: all('.edge-bg')
        .map(box)
        .sort((a, b) => a.y - b.y),
      runs,
      group: box(document.querySelector('[data-group=g5] rect')),
    }
  })
  const x = points[0][0]
  const rows = states.slice(1, count + 1)
  expect(points).toEqual(rows.slice(0, -1).map((state) => [x, state.y]))
  expect(branches).toHaveLength(count)
  const expected = [[x, states[0].y, states[0].left - 3, states[0].y]]
  for (const [i, { left, y }] of rows.entries()) {
    expected.push([left, y, x, y], [x, y, x, states[i].y])
    const label = branches[i]
    const before = label.left - x
    const after = (i ? group.left : left) - label.right
    expect(label.y).toBeCloseTo(y)
    expect(Math.min(before, after)).toBeGreaterThanOrEqual(19)
    expect(Math.abs(before - after)).toBeLessThan(2)
  }
  expect(runs).toHaveLength(expected.length)
  expect(runs).toEqual(expect.arrayContaining(expected))
  return { x, rows }
}

async function center(locator) {
  const { x, y, width, height } = await locator.boundingBox()
  return { x: x + width / 2, y: y + height / 2 }
}

async function drag(page, from, to) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 6 })
  await page.mouse.up()
}

test('The longest condition shifts the whole S12 return trunk clear of Group 5', async ({ page }) => {
  await open(page)
  const before = await check(page)
  await page.locator('[data-edge=e19] .edge-condition').click()
  const field = page.locator('#edge-label')
  await field.fill('pt_in_int == 0 && frc_pwm == 1 && req_valid')
  const wide = await check(page)
  expect(wide.x).toBeLessThan(before.x - 100)
  expect(wide.rows).toEqual(before.rows)
  await field.fill('ready_19')
  expect(await check(page)).toEqual(before)
})

test('A new lowest source turns the old elbow into a T and deleting the source removes that T', async ({
  page,
}) => {
  await open(page, [19, 17])
  const before = await check(page, 2)
  await drag(page, await center(leftPort(page, 21)), await center(leftPort(page, 12)))
  await check(page)
  await page.getByRole('button', { name: 'Delete transition', exact: true }).click()
  expect(await check(page, 2)).toEqual(before)
})

test('Either T or the intervening run moves the whole trunk, while moving S19 moves its tap', async ({
  page,
}) => {
  await open(page)
  const before = await check(page)
  for (const part of ['first', 'second', 'line', 'end']) {
    const a = await center(dots(page).first())
    const b = await center(dots(page).last())
    const start = {
      first: a,
      second: b,
      line: { x: a.x, y: (a.y + b.y) / 2 },
      end: { x: b.x, y: (b.y + (await center(card(page, 21))).y) / 2 },
    }[part]
    await drag(page, start, { x: start.x - 48, y: start.y + 8 })
    const moved = await check(page)
    expect(moved.x).toBeLessThan(before.x - 20)
    expect(moved.rows).toEqual(before.rows)
    if (part === 'end') {
      // A drag repositions the shared line without changing selection.
      // A click on this last leg selects the only transition that uses it.
      await page.locator('[data-edge=e21] .segment-target.v .segment-hit').click()
      await expect(page.locator('[data-edge=e21]')).toHaveClass(/active/)
    }
    await dots(page).last().dblclick()
    expect(await check(page)).toEqual(before)
  }
  const source = await center(card(page, 19))
  await drag(page, source, { x: source.x, y: source.y + 36 })
  const after = await check(page)
  expect(after.rows[1].y).toBeGreaterThan(before.rows[1].y + 15)
  expect(after.x).toBe(before.x)
})

test('Drawing the three connections from scratch and adding the last one via the T agree', async ({
  page,
}) => {
  await open(page, [])
  for (const id of [17, 19, 21]) {
    await drag(page, await center(leftPort(page, id)), await center(leftPort(page, 12)))
  }
  const before = await check(page)
  await page.getByRole('button', { name: 'Delete transition', exact: true }).click()
  await check(page, 2)
  await drag(page, await center(dots(page).first()), await center(leftPort(page, 21)))
  expect(await check(page)).toEqual(before)
})

test('Moving the first return before connecting S19 and S21 preserves one straight trunk', async ({
  page,
}) => {
  await open(page, [])
  const connect = async (id) => drag(page, await center(leftPort(page, id)), await center(leftPort(page, 12)))
  await connect(17)
  const leg = page.locator('.edge-line').first()
  const run = await center(page.locator('.edge.active .segment-target.v .segment-hit').first())
  await drag(page, run, { x: run.x - 180, y: run.y })
  const originalX = await leg.evaluate((line) => line.getBBox().x)
  await connect(19)
  expect((await check(page, 2)).x).toBeCloseTo(originalX)
  await connect(21)
  expect((await check(page)).x).toBeCloseTo(originalX)
  await page.reload()
  await expect(card(page, 12)).toBeVisible()
  const junction = await center(dots(page).first())
  await drag(page, junction, { x: junction.x - 44, y: junction.y + 12 })
  const movedX = (await check(page)).x
  expect(movedX).toBeLessThan(originalX - 20)
  await dots(page).last().dblclick()
  const automaticX = (await check(page)).x
  expect(automaticX).toBeGreaterThan(originalX + 10)
  await page.keyboard.press('Control+z')
  expect((await check(page)).x).toBeCloseTo(movedX)
  await page.keyboard.press('Control+Shift+z')
  expect((await check(page)).x).toBeCloseTo(automaticX)
})

test('Reopening an older drawing keeps the saved T and removes the 18px step above S17', async ({ page }) => {
  await open(page, [17, 19, 21], (doc) => {
    doc.states[0].incomingJunctions = [{ side: 'left', ratio: 0.5, dx: -198, dy: 160 }]
    Object.assign(doc.transitions[0], { style: 'polyline', tracks: { first: 'h', offsets: [-178.5] } })
  })
  const targetLeft = await card(page, 12).evaluate(
    (el) => el.parentNode.transform.baseVal.getItem(0).matrix.e + el.getBBox().x,
  )
  const saved = await check(page)
  expect(saved.x).toBe(targetLeft - 198)
  await dots(page).first().dblclick()
  expect((await check(page)).x).toBeGreaterThan(saved.x + 10)
  await page.keyboard.press('Control+z')
  expect(await check(page)).toEqual(saved)
})
