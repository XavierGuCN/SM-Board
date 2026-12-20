import { test, expect } from '@playwright/test'
import { blank } from '../src/model.js'

test.use({ viewport: { width: 1440, height: 900 } })

const node = (page, id) => page.locator(`svg.drawing :is([data-state="${id}"],[data-text="${id}"])`)
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('stateflow.editor.project.v1')))
const toggle = (page, id) => node(page, id).click({ modifiers: ['Control'] })

// Use canvas units, as a reload fits the diagram to its new bounds.
const bounds = (page, id) =>
  node(page, id).evaluate((el) => {
    const { e: left, f: top } = el.transform.baseVal.getItem(0).matrix
    const { width, height } = el.querySelector('.node-base, .text-base').getBBox()
    return { left, top, right: left + width, bottom: top + height }
  })

test.beforeEach(async ({ page }) => {
  const doc = {
    ...blank(),
    initial: 's1',
    states: [1, 2].map((i) => ({
      id: 's' + i,
      code: 'S' + i,
      name: 'STATE_' + i,
      x: 0,
      y: (i - 1) * 350,
      note: '',
      values: {},
    })),
    texts: [
      { id: 'reset', role: 'global', x: 380, y: 140, text: '!rst_n', sourceIds: ['s2'] },
      { id: 'fault', role: 'global', x: 700, y: 380, text: 'error', anchor: null },
    ],
    transitions: [
      { id: 'a', from: 'reset', to: 's1', label: '' },
      { id: 'b', from: 'fault', to: 's2', label: '' },
    ],
  }
  await page.addInitScript((project) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(project))
  }, doc)
  await page.goto('/')
  await expect(node(page, 'reset')).toBeVisible()
})

for (const [reference, moving, side] of [
  ['reset', 's1', 'right'],
  ['s1', 'reset', 'top'],
]) {
  test(`Align ${side} to ${reference} preserves the anchor and first selection across undo`, async ({
    page,
  }) => {
    const target = await bounds(page, reference)
    const start = await bounds(page, moving)
    expect(start[side]).not.toBe(target[side])
    await toggle(page, reference)
    await toggle(page, moving)
    await expect(node(page, reference)).toHaveAttribute('data-reference', 'true')
    await page.getByRole('button', { name: 'Align ' + side, exact: true }).click()
    const end = await bounds(page, moving)
    expect(end[side]).toBeCloseTo(target[side])
    expect(await bounds(page, reference)).toEqual(target)
    expect((await saved(page)).texts[0]).toMatchObject({ anchor: { id: 's1' }, sourceIds: ['s2'] })
    await page.keyboard.press('Control+z')
    expect(await bounds(page, moving)).toEqual(start)
    await expect(node(page, reference)).toHaveAttribute('data-reference', 'true')
    await page.keyboard.press('Control+Shift+z')
    expect(await bounds(page, moving)).toEqual(end)
    await page.reload()
    expect(await bounds(page, moving)).toEqual(end)
    expect(await bounds(page, reference)).toEqual(target)
  })
}

test('Global boxes support context alignment without changing free mode or Shift source editing', async ({
  page,
}) => {
  await toggle(page, 'reset')
  await toggle(page, 'fault')
  const target = await bounds(page, 'reset')
  await node(page, 'fault').click({ button: 'right' })
  await expect(page.getByRole('menuitem', { name: 'Change shape' })).toHaveCount(0)
  await page.getByRole('menuitem', { name: 'Align left' }).click()
  expect(await bounds(page, 'reset')).toEqual(target)
  expect((await bounds(page, 'fault')).left).toBeCloseTo(target.left)
  expect((await saved(page)).texts[1].anchor).toBeNull()
  await toggle(page, 'fault')
  await expect(page.locator('.global-box.active')).toHaveCount(1)
  await node(page, 's2').click({ modifiers: ['Shift'] })
  await expect(node(page, 'reset').locator('.condition-sources')).toHaveText('From no states')
})

test('Deleting a mixed selection removes only its boxes and connected edges in one step', async ({ page }) => {
  await toggle(page, 's1')
  await toggle(page, 'reset')
  const before = await saved(page)
  await page.keyboard.press('Delete')
  await expect(node(page, 'reset')).toHaveCount(0)
  await expect(node(page, 's1')).toHaveCount(0)
  expect((await saved(page)).transitions.map((e) => e.id)).toEqual(['b'])
  await page.keyboard.press('Control+z')
  expect(await saved(page)).toEqual(before)
})

test('Distribution includes both kinds of boxes and preserves the two outside edges', async ({ page }) => {
  for (const id of ['s1', 'reset', 'fault']) await toggle(page, id)
  const first = await bounds(page, 's1')
  const last = await bounds(page, 'fault')
  await page.getByRole('button', { name: 'Distribute horizontally', exact: true }).click()
  const middle = await bounds(page, 'reset')
  expect(middle.left - first.right).toBeCloseTo(last.left - middle.right)
  expect(await bounds(page, 's1')).toEqual(first)
  expect(await bounds(page, 'fault')).toEqual(last)
})

test('Marquee selection moves a state and its global box once when dragged by the global', async ({ page }) => {
  const state = await node(page, 's1').boundingBox()
  const box = await node(page, 'reset').boundingBox()
  const initial = await bounds(page, 's1')
  const relative = await bounds(page, 'reset')
  await page.mouse.move(state.x - 15, state.y - 15)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width + 15, box.y + box.height + 15, { steps: 4 })
  await page.mouse.up()
  await expect(page.locator('.node.active, .global-box.active')).toHaveCount(2)
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 54, y + 30, { steps: 4 })
  const preview = await bounds(page, 'reset')
  await page.mouse.up()
  const moved = await bounds(page, 's1')
  expect(await bounds(page, 'reset')).toEqual(preview)
  for (const side of ['left', 'top']) {
    expect(moved[side]).toBeGreaterThan(initial[side])
    expect(preview[side] - relative[side]).toBeCloseTo(moved[side] - initial[side])
  }
})
