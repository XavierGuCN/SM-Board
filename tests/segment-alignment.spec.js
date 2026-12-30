import { expect, test } from '@playwright/test'
import { blank } from '../src/model.js'

test.use({ viewport: { width: 1440, height: 900 } })

// Two independent return paths. Their outer legs are separated by an
// entire row (or column), so neither endpoint can provide this alignment.
async function open(page, vertical) {
  const side = vertical ? 'right' : 'bottom'
  const doc = {
    ...blank(),
    initial: 's1',
    states: [1, 3, 4, 5].map((id, i) => ({
      id: 's' + id,
      code: 'S' + id,
      name: 'STATE_' + id,
      x: vertical ? 0 : i * 292,
      y: vertical ? i * 144 : 0,
      note: '',
      values: {},
    })),
    transitions: ['moving', 'reference'].map((id, i) => ({
      id,
      from: i ? 's5' : 's3',
      to: i ? 's4' : 's1',
      label: i ? 'done' : 'fault',
      fromPort: side,
      toPort: side,
      style: 'polyline',
      tracks: { first: vertical ? 'h' : 'v', offsets: [i ? 160 : 100] },
    })),
  }
  await page.addInitScript((doc) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
  }, doc)
  await page.goto('/')
  await page.locator('[data-edge=moving] [data-grip=segment][data-index="0"]').click()
}

async function center(locator) {
  const { x, y, width, height } = await locator.boundingBox()
  return { x: x + width / 2, y: y + height / 2 }
}

for (const orientation of ['vertical', 'horizontal']) {
  test(`Snap a ${orientation} return segment to another transition across a gap`, async ({ page }) => {
    const vertical = orientation === 'vertical'
    const axis = vertical ? 'x' : 'y'
    await open(page, vertical)
    if (!vertical) await page.getByRole('button', { name: 'Zoom out' }).click()
    const middle = '[data-grip=segment][data-index="1"]'
    const moving = page.locator('[data-edge=moving] ' + middle)
    const reference = page.locator('[data-edge=reference] ' + middle)
    const guide = page.locator(`[data-snap-orientation=${orientation}][data-snap-reference=reference]`)
    const start = await center(page.locator('[data-editor=moving] ' + middle))
    const target = await center(reference)
    const offset = async () => (await center(moving))[axis] - target[axis]
    const move = (delta) =>
      page.mouse.move(vertical ? target.x + delta : start.x, vertical ? start.y : target.y + delta, {
        steps: 4,
      })
    const line = page.locator('[data-edge=moving] .edge-line')
    const initial = await line.getAttribute('d')
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    await move(-11)
    await expect(guide.locator('[data-guide=segment]')).toHaveAttribute('data-active', 'false')
    expect(await offset()).toBeLessThan(-9)
    await move(-3)
    await expect(guide.locator('[data-guide=segment]')).toHaveAttribute('data-active', 'true')
    expect(await offset()).toBeCloseTo(0, 2)
    await move(20)
    await expect(guide).toHaveCount(0)
    expect(await offset()).toBeGreaterThan(18)
    await move(3)
    await expect(guide).toHaveCount(1)
    await page.keyboard.down('Alt')
    await expect(guide).toHaveCount(0)
    expect(await offset()).toBeGreaterThan(1)
    await page.keyboard.up('Alt')
    await expect(guide).toHaveCount(1)
    await page.mouse.up()
    await expect(guide).toHaveCount(0)
    expect(await offset()).toBeCloseTo(0, 2)
    expect(await center(reference)).toEqual(target)
    const aligned = await line.getAttribute('d')
    await page.keyboard.press('Control+z')
    await expect(line).toHaveAttribute('d', initial)
    await page.keyboard.press('Control+Shift+z')
    await page.reload()
    await expect(line).toHaveAttribute('d', aligned)
  })
}
