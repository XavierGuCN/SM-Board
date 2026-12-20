import { expect, test } from '@playwright/test'
import { blank } from '../src/model.js'

test.use({ viewport: { width: 1500, height: 900 } })
const key = 'stateflow.editor.project.v1'
const reference = (page) => page.locator('[data-state=s4] .node-base')
const dot = (page) => page.locator('.junction:not([data-split]) .junction-dot')
const saved = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), key)

async function open(page, incoming) {
  // S4 is deliberately unrelated to either branch. It can be used as a
  // positioning reference without adding it to the state machine's logic.
  const doc = {
    ...blank(),
    initial: 's1',
    states: [
      [0, 0],
      [0, 300],
      [390, 300],
      [-330, 160],
    ].map(([x, y], i) => ({
      id: 's' + (i + 1),
      code: 'S' + (i + 1),
      name: 'STATE_' + (i + 1),
      shape: 'rect',
      x,
      y,
      note: '',
      values: {},
    })),
    transitions: ['s2', 's3'].map((peer, i) => ({
      id: 'e' + i,
      label: 'cond_' + i,
      ...(incoming
        ? { from: peer, to: 's1', fromPort: 'top', toPort: 'bottom' }
        : { from: 's1', to: peer, fromPort: 'bottom', toPort: 'top' }),
    })),
  }
  await page.addInitScript(
    ({ doc, key }) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
    },
    { doc, key },
  )
  await page.goto('/')
  await expect(dot(page)).toBeVisible()
}

async function center(locator) {
  const { x, y, width, height } = await locator.boundingBox()
  return { x: x + width / 2, y: y + height / 2 }
}

async function drag(page, source, to) {
  const start = await center(source)
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 8 })
}

// Read coordinates inside the diagram so zoom and refitting are harmless.
const position = (page) => dot(page).evaluate((c) => ({ x: c.cx.baseVal.value, y: c.cy.baseVal.value }))

for (const incoming of [false, true]) {
  const kind = incoming ? 'merge' : 'fork'
  const pin = (doc) => doc.states[0][incoming ? 'incomingJunctions' : 'junctions']?.[0]?.anchor

  test(`Shift-drag binds a ${kind} to another state without adding a transition`, async ({ page }) => {
    await open(page, incoming)
    const initial = await position(page)
    const before = await saved(page)
    await page.keyboard.down('Shift')
    await drag(page, dot(page), await center(reference(page)))
    await page.mouse.up()
    await page.keyboard.up('Shift')
    const pinned = await saved(page)
    expect(pinned.transitions).toEqual(before.transitions)
    expect(pin(pinned)?.id).toBe('s4')
    expect(await position(page)).toEqual(initial)
    const start = await center(reference(page))
    await drag(page, reference(page), { x: start.x + 48, y: start.y + 35 })
    await page.mouse.up()
    const after = await saved(page)
    const moved = await position(page)
    for (const axis of ['x', 'y']) {
      const delta = after.states[3][axis] - pinned.states[3][axis]
      expect(delta).toBeGreaterThan(10)
      expect(moved[axis] - initial[axis]).toBeCloseTo(delta)
    }
    await page.reload()
    expect(await position(page)).toEqual(moved)
    await reference(page).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Delete', exact: true }).click()
    await expect(reference(page)).toHaveCount(0)
    expect(pin(await saved(page))).toBeUndefined()
    expect(await position(page)).toEqual(moved)
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    expect(pin(await saved(page))?.id).toBe('s4')
    expect(await position(page)).toEqual(moved)
    await dot(page).dblclick()
    expect(pin(await saved(page))).toBeUndefined()
    expect(await position(page)).toEqual(initial)
  })

  test(`A ${kind} snaps to a state's ${incoming ? 'row' : 'column'} unless Alt is held`, async ({ page }) => {
    await open(page, incoming)
    const ref = await center(reference(page))
    const axis = incoming ? 'y' : 'x'
    const target = incoming ? { x: ref.x + 168, y: ref.y + 5 } : { x: ref.x + 5, y: ref.y - 70 }
    const guide = page.locator('[data-snap-reference=s4]')
    await drag(page, dot(page), target)
    await expect(guide).toBeVisible()
    await page.mouse.up()
    await expect(guide).toHaveCount(0)
    expect((await center(dot(page)))[axis]).toBeCloseTo((await center(reference(page)))[axis], 0)
    await page.keyboard.down('Alt')
    const point = await center(dot(page))
    await drag(page, dot(page), { ...point, [axis]: point[axis] + 5 })
    await expect(guide).toHaveCount(0)
    await page.mouse.up()
    await page.keyboard.up('Alt')
    expect((await center(dot(page)))[axis] - (await center(reference(page)))[axis]).toBeCloseTo(5, 0)
    expect((await saved(page)).transitions).toHaveLength(2)
  })
}

test('The inspector changes and releases a junction anchor without moving the dot or the connected states', async ({
  page,
}) => {
  await open(page, false)
  const initial = await position(page)
  await dot(page).click()
  const anchor = page.getByLabel('Junction anchor', { exact: true })
  await expect(anchor).toHaveValue('s1')
  await anchor.selectOption('s4')
  expect(await position(page)).toEqual(initial)
  const field = page.getByLabel('Junction X offset', { exact: true })
  await field.fill('43')
  await field.press('Enter')
  const moved = await position(page)
  expect(moved.x - initial.x).toBeCloseTo(43)
  await expect(anchor).toHaveValue('s4')
  await anchor.selectOption('s1')
  expect(await position(page)).toEqual(moved)
  const doc = await saved(page)
  expect(doc.states[0].junctions[0]).not.toHaveProperty('anchor')
  expect(doc.transitions).toHaveLength(2)
  await page.reload()
  expect(await position(page)).toEqual(moved)
})

test('Shift-dropping on a snapped guide binds the merge at the aligned position', async ({ page }) => {
  await open(page, true)
  const ref = await center(reference(page))
  await page.keyboard.down('Shift')
  await drag(page, dot(page), { x: ref.x + 170, y: ref.y - 4 })
  await page.mouse.up()
  await page.keyboard.up('Shift')
  expect((await center(dot(page))).y).toBeCloseTo((await center(reference(page))).y, 0)
  await dot(page).click()
  await expect(page.getByLabel('Merge junction anchor', { exact: true })).toHaveValue('s4')
  expect((await saved(page)).transitions).toHaveLength(2)
})
