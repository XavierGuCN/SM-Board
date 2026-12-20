import { expect, test } from '@playwright/test'
import { blank } from '../src/model.js'

test.use({ viewport: { width: 1440, height: 900 } })

const guides = (page) => page.locator('g[data-snap-orientation=horizontal]')
const distance = (page) => page.locator('text[data-snap-orientation=horizontal]')
const rect = (locator) => locator.evaluate((el) => el.getBoundingClientRect().toJSON())
const box = (page, id) => rect(page.locator(`svg.drawing [data-state="${id}"] .node-base`))
const center = (b) => b.x + b.width / 2
const middle = (b) => b.y + b.height / 2

async function open(page, states, extra = {}) {
  const project = {
    ...blank(),
    initial: 'ref',
    // A multiline output gives the reference state extra height without changing the dragged state.
    signals: [{ id: 'out', name: 'out', width: 1, description: '', defaultValue: '0' }],
    visible: ['out'],
    states: states.map(([id, x, y, value], i) => ({
      id,
      x,
      y,
      name: id,
      code: 'S' + i,
      note: '',
      values: { out: value || '0' },
      hiddenSignals: value ? [] : ['out'],
    })),
    ...extra,
  }
  await page.addInitScript((doc) => {
    localStorage.setItem('stateflow.editor.project.v1', JSON.stringify(doc))
  }, project)
  await page.goto('/')
  await expect(page.locator('[data-state=drag] .node-base')).toBeVisible()
}

async function begin(page) {
  const start = await box(page, 'drag')
  await page.mouse.move(center(start), middle(start))
  await page.mouse.down()
  return start
}

async function checkRow(page, active) {
  await expect(guides(page)).toHaveAttribute('data-snap-reference', 'ref')
  await expect(guides(page).locator('line')).toHaveCount(3)
  const ref = await box(page, 'ref')
  const drag = await box(page, 'drag')
  const left = Math.min(ref.right, drag.right)
  const right = Math.max(ref.left, drag.left)
  expect(right).toBeGreaterThan(left)
  for (const key of ['top', 'middle', 'bottom']) {
    const line = guides(page).locator(`[data-guide="${key}"]`)
    const anchor = (b) => (key === 'middle' ? middle(b) : b[key])
    await expect(line).toHaveAttribute('data-active', String(active.includes(key)))
    const rule = await rect(line)
    expect(rule.left).toBeCloseTo(left, 1)
    expect(rule.right).toBeCloseTo(right, 1)
    expect(rule.top).toBeCloseTo(anchor(ref), 1)
    expect(rule.height).toBe(0)
    if (active.includes(key)) expect(anchor(drag)).toBeCloseTo(anchor(ref), 1)
  }
  await expect(distance(page)).toHaveCount(active.length ? 1 : 0)
  if (!active.length) return
  const badge = await rect(distance(page).locator('..'))
  expect(badge.left).toBeGreaterThanOrEqual(left)
  expect(badge.right).toBeLessThanOrEqual(right)
  const zoom = await guides(page).evaluate((el) => el.getScreenCTM().a)
  const value = Number(((right - left) / zoom).toFixed(2))
  await expect(distance(page)).toHaveText(`${value} px`)
}

test('Horizontal rulers preview the gap, then snap matching top, middle or bottom anchors', async ({
  page,
}) => {
  await open(page, [
    ['ref', 0.25, 0.25, 'One\nTwo\nThree'],
    ['drag', 360, 116],
  ])
  const ref = await box(page, 'ref')
  const start = await begin(page)
  const x = ref.right + 82 + start.width / 2
  await page.mouse.move(x, ref.top + start.height / 2 - 15, { steps: 4 })
  await checkRow(page, [])
  for (const [key, y] of [
    ['top', ref.top + start.height / 2],
    ['middle', middle(ref)],
    ['bottom', ref.bottom - start.height / 2],
  ]) {
    await page.mouse.move(x, y + 4, { steps: 3 })
    await checkRow(page, [key])
  }
  await page.mouse.up()
  await expect(guides(page)).toHaveCount(0)
  expect((await box(page, 'drag')).bottom).toBeCloseTo(ref.bottom, 1)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  expect(await box(page, 'drag')).toEqual(start)
})

test('Snapping to the right at reduced zoom fits a narrow gap and respects Alt and Escape', async ({
  page,
}) => {
  await open(page, [
    ['ref', 0, 0],
    ['drag', -360, 100],
  ])
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Zoom out' }).click()
  const ref = await box(page, 'ref')
  const start = await begin(page)
  await page.mouse.move(ref.left - 26 - start.width / 2, middle(ref) - 5, { steps: 5 })
  await checkRow(page, ['top', 'middle', 'bottom'])
  await page.keyboard.down('Alt')
  await expect(guides(page)).toHaveCount(0)
  expect(ref.top - (await box(page, 'drag')).top).toBeGreaterThan(3)
  await page.keyboard.up('Alt')
  await checkRow(page, ['top', 'middle', 'bottom'])
  await page.keyboard.press('Escape')
  await page.mouse.up()
  expect(await box(page, 'drag')).toEqual(start)
})

test('A group can snap to a row and a column together without changing its internal spacing', async ({
  page,
}) => {
  await open(
    page,
    [
      ['ref', 0, 0],
      ['above', 290, -128],
      ['drag', 350, 100],
      ['peer', 365, 240],
    ],
    {
      groups: [{ id: 'pair', name: 'Pair', ids: ['drag', 'peer'] }],
    },
  )
  const ref = await box(page, 'ref')
  const above = await box(page, 'above')
  const peer = await box(page, 'peer')
  const start = await box(page, 'drag')
  const title = await rect(page.locator('[data-group] [data-field=name]'))
  await page.mouse.move(center(title), middle(title))
  await page.mouse.down()
  await page.mouse.move(
    center(title) + center(above) - center(start) - 4,
    middle(title) + middle(ref) - middle(start) + 4,
    { steps: 5 },
  )
  await checkRow(page, ['top', 'middle', 'bottom'])
  await expect(page.locator('g[data-snap-orientation=vertical]')).toHaveAttribute(
    'data-snap-reference',
    'above',
  )
  await expect(page.locator('text[data-snap-distance]')).toHaveCount(2)
  await page.mouse.up()
  const end = await box(page, 'drag')
  const other = await box(page, 'peer')
  expect(end.left).toBeCloseTo(above.left, 1)
  expect(end.top).toBeCloseTo(ref.top, 1)
  expect(other.x - end.x).toBeCloseTo(peer.x - start.x, 1)
  expect(other.y - end.y).toBeCloseTo(peer.y - start.y, 1)
})

test('A row snap cannot pull the moving state into another card', async ({ page }) => {
  await open(page, [
    ['ref', 0, 0],
    ['above', 290, -47],
    ['drag', 350, 100],
  ])
  const ref = await box(page, 'ref')
  const above = await box(page, 'above')
  await begin(page)
  await page.mouse.move(center(above) + 15, middle(ref) + 6, { steps: 4 })
  await expect(distance(page)).toHaveCount(0)
  const end = await box(page, 'drag')
  expect(end.top).toBeGreaterThan(above.bottom)
  expect(end.top - ref.top).toBeGreaterThan(4)
  await page.mouse.up()
  expect(await box(page, 'above')).toEqual(above)
})

test('A condition moves clear of a horizontal measurement only while dragging', async ({ page }) => {
  await open(
    page,
    [
      ['ref', 0, 0, 'One\nTwo\nThree'],
      ['drag', 350, 100],
    ],
    {
      transitions: [{ id: 'e', from: 'ref', to: 'drag', fromPort: 'right', toPort: 'left', label: 'ok' }],
    },
  )
  const ref = await box(page, 'ref')
  const start = await begin(page)
  await page.mouse.move(ref.right + 116 + start.width / 2, middle(ref) + 3, { steps: 4 })
  await checkRow(page, ['middle'])
  const condition = page.locator('[data-edge=e] .edge-bg')
  const badge = await rect(distance(page).locator('..'))
  const temporary = await rect(condition)
  expect(temporary.bottom < badge.top || temporary.top > badge.bottom).toBe(true)
  await page.mouse.up()
  expect(middle(await rect(condition))).toBeCloseTo(middle(ref), 1)
})
