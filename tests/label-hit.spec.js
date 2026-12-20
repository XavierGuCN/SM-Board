import { expect, test } from '@playwright/test'
import { blank } from '../src/model.js'

test.use({ viewport: { width: 1440, height: 900 } })

async function open(page, layout, label, settings = {}) {
  const horizontal = layout === 'horizontal' || layout === 'short'
  const horizontalX = layout === 'short' ? 346 : 410
  const polyline = layout === 'polyline'
  const doc = {
    ...blank(),
    initial: 's1',
    priorityMode: 'always',
    ...settings,
    states: [[0, 0], horizontal ? [horizontalX, 0] : [polyline ? 160 : 0, 150]].map(([x, y], i) => ({
      id: 's' + (i + 1),
      code: 'S' + (i + 1),
      name: 'STATE_' + (i + 1),
      x,
      y,
      note: '',
      values: {},
    })),
    transitions: [
      {
        id: 'wire',
        from: 's1',
        to: 's2',
        label,
        style: polyline ? 'polyline' : 'straight',
        fromPort: horizontal ? 'right' : 'bottom',
        toPort: horizontal ? 'left' : 'top',
      },
    ],
  }
  await page.addInitScript((project) => {
    localStorage.setItem('stateflow.editor.project.v1', JSON.stringify(project))
  }, doc)
  await page.goto('/')
  const edge = page.locator('[data-edge=wire]')
  const line = edge.locator('.edge-line')
  const bg = edge.locator('.edge-bg')
  const box = await bg.boundingBox()
  const [x, y] = await line.evaluate((path) => {
    const p = path.getPointAtLength(18).matrixTransform(path.getScreenCTM())
    return [p.x, p.y]
  })
  return { edge, line, bg, box, selectLine: () => page.mouse.click(x, y) }
}

async function dragCenter(page, box, dx, dy) {
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy, { steps: 6 })
  await page.mouse.up()
}

for (const layout of ['vertical', 'horizontal', 'polyline']) {
  test(`${layout}: select the label in place, then select the stroke to drag the overlaid grip`, async ({
    page,
  }) => {
    const vertical = layout === 'vertical'
    const label = vertical ? '' : 'ready'
    const { edge, line, bg, box, selectLine } = await open(page, layout, label)
    const original = await line.getAttribute('d')
    const activeLabel = edge.locator('.edge-label.active')
    await edge.locator(vertical ? '.edge-priority' : '.edge-condition').click()
    await expect(activeLabel).toBeVisible()
    await expect(page.getByLabel('Transition condition', { exact: true })).toHaveValue(label)
    expect(await bg.boundingBox()).toEqual(box)
    // The exact same coordinates belong to the label first and the grip after a stroke click.
    const dx = vertical ? 65 : 0
    const dy = vertical ? 0 : 26
    await dragCenter(page, box, dx, dy)
    await expect(line).toHaveAttribute('d', original)
    await selectLine()
    await expect(activeLabel).toHaveCount(0)
    expect(await bg.boundingBox()).toEqual(box)
    await dragCenter(page, box, dx, dy)
    await expect(line).not.toHaveAttribute('d', original)
    await expect(line).toHaveAttribute('d', /L[^LC]+L/)
    await page.keyboard.press('Control+z')
    await expect(line).toHaveAttribute('d', original)
  })
}

test('One Clock plus priority leaves a short horizontal line selectable and draggable', async ({ page }) => {
  const { edge, line } = await open(page, 'short', '')
  const original = await line.getAttribute('d')
  await edge.locator('.edge-condition').click()
  await expect(edge.locator('.edge-label.active')).toBeVisible()
  const box = await line.boundingBox()
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect(page.locator('[data-editor=wire] .line-midpoint')).toBeVisible()
  await dragCenter(page, box, 0, 42)
  await expect(line).not.toHaveAttribute('d', original)
})

test('An unshaded, borderless label stays clickable outside a raised grip', async ({ page }) => {
  const { edge, line, bg, box, selectLine } = await open(page, 'horizontal', 'data_ready', {
    labelBackground: false,
    labelBorder: false,
  })
  const original = await line.getAttribute('d')
  await selectLine()
  await expect(page.locator('[data-editor=wire] .line-midpoint')).toBeVisible()
  // The padding before P1 is transparent, with the horizontal wire directly underneath.
  await page.mouse.click(box.x + 4, box.y + box.height / 2)
  await expect(edge.locator('.edge-label.active')).toBeVisible()
  await expect(page.locator('[data-editor=wire] .line-midpoint')).toBeHidden()
  expect(await bg.boundingBox()).toEqual(box)
  await dragCenter(page, box, 0, 54)
  await expect(line).toHaveAttribute('d', original)
})

test('Selecting a label with the desktop sidebar collapsed keeps its viewport and position', async ({
  page,
}) => {
  const { edge, bg } = await open(page, 'vertical', 'ready')
  await page.getByRole('button', { name: 'Collapse sidebar' }).click()
  await expect(page.getByRole('button', { name: 'Show sidebar' })).toBeVisible()
  const before = await bg.boundingBox()
  await edge.locator('.edge-condition').click()
  await expect(edge.locator('.edge-label.active')).toBeVisible()
  expect(await bg.boundingBox()).toEqual(before)
})
