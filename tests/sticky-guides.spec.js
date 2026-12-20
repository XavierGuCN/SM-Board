import { expect, test } from '@playwright/test'
import { blank } from '../src/model.js'

test.use({ viewport: { width: 1600, height: 1000 } })

const guides = (page) => page.locator('svg.drawing [data-snap-reference]')
const distance = (page) => page.locator('svg.drawing [data-snap-distance]')
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('stateflow.editor.project.v1')))
const state = (id, x, y) => ({ id, x, y, code: id, name: id, note: '', values: {} })
const global = (id, x, y) => ({ id, x, y, role: 'global', text: id, anchor: null })

async function open(page, states, texts = []) {
  await page.addInitScript(
    (doc) => {
      const key = 'stateflow.editor.project.v1'
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
    },
    { ...blank(), states, texts, initial: states[0]?.id ?? '' },
  )
  await page.goto('/')
  await expect(
    page.locator('svg.drawing .node-base, svg.drawing .text-base, svg.drawing .note-base'),
  ).toHaveCount(states.length + texts.length)
}

function box(page, id) {
  return page
    .locator(
      `svg.drawing [data-state="${id}"] .node-base, svg.drawing [data-text="${id}"] :is(.text-base,.note-base)`,
    )
    .evaluate((node) => {
      const r = node.getBoundingClientRect()
      return { ...r.toJSON(), cx: r.x + r.width / 2, cy: r.y + r.height / 2, zoom: node.getScreenCTM().a }
    })
}

async function grab(page, id = 'drag') {
  const start = await box(page, id)
  await page.mouse.move(start.cx, start.cy)
  await page.mouse.down()
  return start
}

async function measure(page, reference, orientation) {
  const vertical = orientation === 'vertical'
  const key = vertical ? 'center' : 'middle'
  await expect(guides(page)).toHaveAttribute('data-snap-reference', reference)
  await expect(guides(page)).toHaveAttribute('data-snap-orientation', orientation)
  const line = guides(page).locator(`[data-guide=${key}]`)
  await expect(line).toHaveAttribute('data-active', 'true')
  const ref = await box(page, reference)
  const drag = await box(page, 'drag')
  const gap = vertical ? drag.top - ref.bottom : drag.left - ref.right
  const ruler = await line.evaluate((el) => el.getBoundingClientRect().toJSON())
  expect(vertical ? drag.cx : drag.cy).toBeCloseTo(vertical ? ref.cx : ref.cy, 1)
  expect(vertical ? ruler.height : ruler.width).toBeCloseTo(gap, 1)
  await expect(distance(page)).toHaveText(Number((gap / ref.zoom).toFixed(2)) + ' px')
}

test('A column guide persists off center and far away, then switches references and resets on release', async ({
  page,
}) => {
  await open(page, [state('first', 0, 0), state('next', 600, 0), state('drag', 340, 280)])
  const next = await box(page, 'next')
  const start = await grab(page)
  const far = next.bottom + start.height / 2 + 285
  for (const id of ['first', 'next']) {
    const ref = await box(page, id)
    await page.mouse.move(ref.cx + 4, ref.bottom + start.height / 2 + 75, { steps: 5 })
    await measure(page, id, 'vertical')
    await page.mouse.move(ref.cx + 18, far, { steps: 5 })
    await expect(guides(page)).toHaveAttribute('data-snap-reference', id)
    await expect(guides(page).locator('[data-guide][data-active=false]')).toHaveCount(3)
    await expect(distance(page)).toHaveCount(0)
    await page.mouse.move(ref.cx + 4, far)
    await measure(page, id, 'vertical')
  }
  await page.mouse.up()
  await expect(guides(page)).toHaveCount(0)
  expect((await box(page, 'drag')).cx).toBeCloseTo(next.cx, 1)
  await grab(page)
  await page.mouse.move(next.cx + 5, far + 20)
  await expect(guides(page)).toHaveCount(0)
  await page.mouse.up()
})

test('A long horizontal guide survives temporary Alt bypass and is cleared by Escape', async ({ page }) => {
  await open(page, [state('ref', 0, 0), state('drag', 450, 190)])
  const ref = await box(page, 'ref')
  const start = await grab(page)
  const x = ref.right + start.width / 2
  await page.mouse.move(x + 60, ref.cy - 4, { steps: 5 })
  await measure(page, 'ref', 'horizontal')
  await page.mouse.move(x + 280, ref.cy - 4, { steps: 5 })
  await measure(page, 'ref', 'horizontal')
  await page.keyboard.down('Alt')
  await expect(guides(page)).toHaveCount(0)
  expect(ref.cy - (await box(page, 'drag')).cy).toBeGreaterThan(2)
  await page.keyboard.up('Alt')
  await measure(page, 'ref', 'horizontal')
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(guides(page)).toHaveCount(0)
  expect(await box(page, 'drag')).toEqual(start)
})

test('An anchored global condition snaps to a state and keeps its adjusted pin through undo and reload', async ({
  page,
}) => {
  const anchor = { id: 'ref', ax: 1, ay: 1, dx: 190, dy: 145 }
  await open(page, [state('ref', 0, 0)], [{ ...global('drag', 405, 216.5), anchor }])
  const ref = await box(page, 'ref')
  const start = await grab(page)
  const x = ref.right + start.width / 2
  await page.mouse.move(x + 70, ref.cy + 4, { steps: 5 })
  await measure(page, 'ref', 'horizontal')
  await page.mouse.move(x + 280, ref.cy + 4, { steps: 5 })
  await measure(page, 'ref', 'horizontal')
  await page.mouse.up()
  const adjusted = (await saved(page)).texts[0].anchor
  expect(adjusted).toMatchObject({ id: 'ref', ay: 0, dy: 0 })
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  expect((await saved(page)).texts[0].anchor).toEqual(anchor)
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  await page.reload()
  expect((await saved(page)).texts[0].anchor).toEqual(adjusted)
  expect((await box(page, 'drag')).cy).toBeCloseTo((await box(page, 'ref')).cy, 1)
})

for (const kind of ['state', 'global condition']) {
  test(`A ${kind} can use a free global condition as its column reference`, async ({ page }) => {
    const ref = global('ref', 0, 0)
    if (kind === 'state') await open(page, [state('drag', 360, 220)], [ref])
    else await open(page, [], [ref, global('drag', 360, 220)])
    const target = await box(page, 'ref')
    const start = await grab(page)
    await page.mouse.move(target.cx - 4, target.bottom + start.height / 2 + 72, { steps: 4 })
    await measure(page, 'ref', 'vertical')
    await page.mouse.up()
    expect((await box(page, 'drag')).cx).toBeCloseTo(target.cx, 1)
    expect((await saved(page)).texts[0].anchor).toBeNull()
  })
}

test('Plain notes and global conditions pinned to the dragged state are not stationary references', async ({
  page,
}) => {
  const note = { ...global('caption', 0, 0), role: 'note' }
  const pin = { ...global('attached', 640, 220), anchor: { id: 'drag', ax: 1, ay: 0, dx: 65, dy: 0 } }
  await open(page, [state('drag', 360, 220)], [note, pin])
  const target = await box(page, 'caption')
  const start = await grab(page)
  await page.mouse.move(start.cx + 10, start.cy + 4)
  await expect(guides(page)).toHaveCount(0)
  await page.mouse.move(target.cx + 4, target.bottom + start.height / 2 + 70, { steps: 5 })
  await expect(guides(page)).toHaveCount(0)
  expect((await box(page, 'drag')).cx - target.cx).toBeGreaterThan(2)
  await page.mouse.up()
})

test('Moving around a distant reference switches axes without losing the guide', async ({ page }) => {
  await open(page, [state('ref', 0, 0), state('drag', 360, 220)])
  const ref = await box(page, 'ref')
  const start = await grab(page)
  const farX = ref.right + start.width / 2 + 245
  const farY = ref.bottom + start.height / 2 + 230
  await page.mouse.move(ref.cx, ref.bottom + start.height / 2 + 64)
  await measure(page, 'ref', 'vertical')
  await page.mouse.move(ref.cx, farY)
  await page.mouse.move(farX, farY)
  await expect(guides(page)).toHaveAttribute('data-snap-reference', 'ref')
  await page.mouse.move(farX, ref.cy + 3, { steps: 5 })
  await measure(page, 'ref', 'horizontal')
  await page.mouse.up()
})
