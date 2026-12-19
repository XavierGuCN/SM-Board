import { expect, test } from '@playwright/test'
import { blank } from '../src/model.js'

test.use({ viewport: { width: 1440, height: 900 } })
const button = (page, name) => page.getByRole('button', { name, exact: true })
const straight = /^M[^LCQ]+L[^LCQ]+$/

async function open(page, positions, transition) {
  const doc = {
    ...blank(),
    initial: 's0',
    states: positions.map(([x, y], i) => ({
      id: 's' + i,
      code: 'S' + i,
      name: 'STATE_' + i,
      x,
      y,
      note: '',
      values: {},
    })),
    transitions: [{ id: 'wire', from: 's0', to: 's1', label: 'ready', ...transition }],
  }
  await page.addInitScript((project) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(project))
  }, doc)
  await page.goto('/')
  const edge = page.locator('[data-edge=wire]')
  await edge.locator('.edge-condition').click()
  return edge
}

// A label click selects its text. Use the exposed stroke to raise the midpoint.
async function selectLine(page, line) {
  const [x, y] = await line.evaluate((path) => {
    const p = path.getPointAtLength(16).matrixTransform(path.getScreenCTM())
    return [p.x, p.y]
  })
  await page.mouse.click(x, y)
}

for (const vertical of [true, false]) {
  test(`${vertical ? 'Vertical' : 'Horizontal'} straight wire can be bent, reset, and bent again from its midpoint`, async ({
    page,
  }) => {
    const ports = {
      fromPort: vertical ? 'bottom' : 'right',
      toPort: vertical ? 'top' : 'left',
      fromRatio: 0.35,
      toRatio: 0.35,
    }
    const edge = await open(page, [[0, 0], vertical ? [0, 120] : [380, 0]], { style: 'straight', ...ports })
    const line = edge.locator('.edge-line')
    await expect(line).toHaveAttribute('d', straight)
    const direct = await line.getAttribute('d')
    async function bend(offset) {
      await expect(button(page, 'Straight')).toHaveAttribute('aria-pressed', 'true')
      await selectLine(page, line)
      const segment = edge.locator('[data-grip=segment]')
      await expect(segment).toHaveCount(1)
      const grip = page.locator('[data-editor=wire] .line-midpoint')
      await expect(grip).toBeVisible()
      const box = await grip.boundingBox()
      const x = box.x + box.width / 2,
        y = box.y + box.height / 2
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x + (vertical ? offset : 0), y + (vertical ? 0 : offset), { steps: 6 })
      await page.mouse.up()
      await expect(button(page, 'Polyline')).toHaveAttribute('aria-pressed', 'true')
      await expect(line).toHaveAttribute('d', /L[^LC]+L/)
      return line.getAttribute('d')
    }
    const manual = await bend(85)
    if (vertical) {
      await edge.locator('.edge-condition').click({ button: 'right', position: { x: 3, y: 8 } })
      const reset = page.getByRole('menuitemradio', { name: 'Polyline', exact: true })
      await expect(reset).toHaveAttribute('aria-checked', 'true')
      await reset.click()
    } else await button(page, 'Reset path').click()
    await expect(line).toHaveAttribute('d', direct)
    await expect(button(page, 'Straight')).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('Control+z')
    await expect(line).toHaveAttribute('d', manual)
    await page.keyboard.press('Control+Shift+z')
    await expect(line).toHaveAttribute('d', direct)
    expect(await bend(-75)).not.toBe(manual)
    await page.keyboard.press('Control+z')
    await expect(line).toHaveAttribute('d', direct)
    await page.reload()
    await expect(line).toHaveAttribute('d', direct)
    await expect(edge.locator('.edge-condition')).toHaveText('ready')
    await edge.locator('.edge-condition').click()
    await expect(button(page, 'Straight')).toHaveAttribute('aria-pressed', 'true')
    for (const end of ['Start', 'End'])
      await expect(page.getByLabel(end + ' offset', { exact: true })).toHaveValue('35')
  })
}

test('Reset must not draw a direct segment through an intervening state', async ({ page }) => {
  const edge = await open(
    page,
    [
      [0, 0],
      [0, 340],
      [0, 170],
    ],
    {
      style: 'polyline',
      fromPort: 'bottom',
      toPort: 'top',
      tracks: { first: 'v', offsets: [-54, 190, 54] },
    },
  )
  const line = edge.locator('.edge-line')
  const before = await line.getAttribute('d')
  await button(page, 'Reset path').click()
  await expect(line).not.toHaveAttribute('d', before)
  await expect(line).not.toHaveAttribute('d', straight)
  const blocker = await page.locator('[data-state=s2] .node-base').boundingBox()
  const crosses = await line.evaluate((path, b) => {
    const matrix = path.getScreenCTM()
    const length = path.getTotalLength()
    for (let i = 0; i < length; i += 2) {
      const { x, y } = path.getPointAtLength(i).matrixTransform(matrix)
      if (x > b.x && x < b.x + b.width && y > b.y && y < b.y + b.height) return true
    }
    return false
  }, blocker)
  expect(crosses).toBe(false)
})

test('Reset of the initial polyline uses projected ports, not the two state centers', async ({ page }) => {
  // 206px rectangles at different X positions can still have aligned connection points.
  const edge = await open(
    page,
    [
      [0, 0],
      [103, 145],
    ],
    { style: 'polyline', fromPort: 'bottom', fromRatio: 0.75, toPort: 'top', toRatio: 0.25 },
  )
  const line = edge.locator('.edge-line')
  await expect(line).not.toHaveAttribute('d', straight)
  await expect(button(page, 'Reset path')).toBeEnabled()
  await button(page, 'Polyline').click()
  await expect(line).toHaveAttribute('d', straight)
  await expect(button(page, 'Straight')).toHaveAttribute('aria-pressed', 'true')
  await selectLine(page, line)
  await expect(page.locator('[data-editor=wire] .line-midpoint')).toBeVisible()
})
