import { expect, test } from '@playwright/test'
import { blank } from '../src/model.js'

test.use({ viewport: { width: 1440, height: 900 } })

async function open(page, tracks) {
  const doc = {
    ...blank(),
    initial: 's14',
    signals: [{ id: 'out', name: 'en_mos', width: 1, defaultValue: '0', description: '' }],
    visible: ['out'],
    states: ['STATE_GET_NEW_MASK', 'STATE_15'].map((name, i) => ({
      id: 's' + (14 + i),
      code: 'S' + (14 + i),
      name,
      x: i * 460,
      y: i * 300,
      values: {},
      note: '',
    })),
    transitions: [
      {
        id: 'wire',
        from: 's14',
        to: 's15',
        label: 'ready',
        fromPort: 'bottom',
        toPort: 'left',
        toRatio: 0.7,
        style: tracks ? 'polyline' : undefined,
        tracks,
      },
    ],
  }
  await page.addInitScript((doc) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
  }, doc)
  await page.goto('/')
  const line = page.locator('svg.drawing [data-edge=wire] .edge-line')
  const [x, y] = await line.evaluate((path) => {
    const p = path.getPointAtLength(105).matrixTransform(path.getScreenCTM())
    return [p.x, p.y]
  })
  await page.mouse.click(x, y)
  await expect(page.locator('[data-editor=wire]')).toBeVisible()
  return line
}

const points = (line) =>
  line.evaluate((el) =>
    el
      .getAttribute('d')
      .split(/[ML]/)
      .slice(1)
      .map((pair) => pair.split(',').map(Number)),
  )

async function center(locator) {
  const { x, y, width, height } = await locator.boundingBox()
  return { x: x + width / 2, y: y + height / 2 }
}

for (const vertical of [true, false]) {
  const endpoint = vertical ? 'bottom source' : 'offset left target'
  test(`A polyline leg snaps to the ${endpoint} port and cleans up the jog`, async ({ page }) => {
    // The manual path leaves the source (or enters the target) sideways.
    // There is no parallel stub for the moving leg to snap to.
    const line = await open(page, vertical ? { first: 'h', offsets: [-225] } : { first: 'v', offsets: [90] })
    if (!vertical) {
      for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Zoom out' }).click()
    }
    const original = await points(line)
    expect(original).toHaveLength(4)
    const start = original[0],
      end = original.at(-1)
    const aligned = [start, [start[0], end[1]], end]
    const grip = page.locator('[data-editor=wire] [data-grip=segment][data-index="1"]')
    const port = await center(page.locator(vertical ? '[data-grip=from]' : '[data-grip=to]'))
    const handle = await center(grip)
    const move = (offset) =>
      page.mouse.move(vertical ? port.x + offset : handle.x, vertical ? handle.y : port.y + offset, {
        steps: 4,
      })
    await page.mouse.move(handle.x, handle.y)
    await page.mouse.down()
    await move(-5)
    expect(await points(line)).toEqual(aligned)
    const marker = page.locator('[data-snapped-port]')
    await expect(marker).toHaveAttribute('data-snapped-port', vertical ? 'from' : 'to')
    await move(18)
    await expect(marker).toHaveCount(0)
    const free = await points(line)
    expect(free).toHaveLength(4)
    const axis = vertical ? 0 : 1
    const zoom = await line.evaluate((el) => el.getScreenCTM().a)
    expect((free[1][axis] - (vertical ? start : end)[axis]) * zoom).toBeCloseTo(18, 0)
    await move(5)
    expect(await points(line)).toEqual(aligned)
    await page.keyboard.down('Alt')
    await expect(marker).toHaveCount(0)
    expect(await points(line)).toHaveLength(4)
    await page.keyboard.up('Alt')
    expect(await points(line)).toEqual(aligned)
    await page.mouse.up()
    await expect(marker).toHaveCount(0)
    expect(await points(line)).toEqual(aligned)
    await page.keyboard.press('Control+z')
    expect(await points(line)).toEqual(original)
    await page.keyboard.press('Control+Shift+z')
    await page.reload()
    expect(await points(line)).toEqual(aligned)
  })
}

test('Pulling a leg away and snapping back in one drag keeps automatic routing', async ({ page }) => {
  const line = await open(page)
  const original = await points(line)
  const { x, y } = await center(page.locator('[data-editor=wire] [data-grip=segment][data-index="0"]'))
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 36, y, { steps: 5 })
  expect(await points(line)).not.toEqual(original)
  await page.mouse.move(x + 5, y, { steps: 5 })
  await page.mouse.up()
  expect(await points(line)).toEqual(original)
  const edge = await page.evaluate(
    () => JSON.parse(localStorage.getItem('stateflow.editor.project.v1')).transitions[0],
  )
  expect(edge).not.toHaveProperty('tracks')
  expect(edge).not.toHaveProperty('style')
})
