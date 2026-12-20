import { test, expect } from '@playwright/test'
import { blank } from '../src/model.js'

test.use({ viewport: { width: 1440, height: 900 } })

const key = 'stateflow.editor.project.v1'

async function openPair(page, horizontal, forward) {
  const doc = {
    ...blank(),
    initial: 's5',
    priorityMode: 'always',
    states: ['STATE_WAKEUP_NP', 'STATE_WAKEUP_POS'].map((name, i) => ({
      id: 's' + (5 + i),
      code: 'S' + (5 + i),
      name,
      x: horizontal ? 540 * i : 0,
      y: horizontal ? 0 : 130 * i,
      note: '',
      values: {},
    })),
    groups: [{ id: 'group3', name: 'Group 3', ids: ['s5', 's6'] }],
    transitions: [{ id: 'forward', from: 's5', to: 's6', label: "i_cmp_vth_pos_deb == 1'b0", ...forward }],
  }
  await page.addInitScript(
    ({ key, doc }) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
    },
    { key, doc },
  )
  await page.goto('/')
}

async function drawReturn(page, side) {
  const port = async (id) => {
    const el = page.locator(`[data-port="${id}"][data-side="${side}"]`)
    const { x, y, width, height } = await el.boundingBox()
    return { x: x + width / 2, y: y + height / 2 }
  }
  const from = await port('s6')
  const to = await port('s5')
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 8 })
  await page.mouse.up()
  await expect(page.locator('svg.drawing .edge-line')).toHaveCount(2)
  const edges = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).transitions, key)
  expect(edges[1]).toMatchObject({ from: 's6', to: 's5', fromPort: side, toPort: side })
}

for (const [name, side, forward] of [
  ['vertical automatic', 'left', {}],
  ['horizontal automatic', 'top', {}],
  ['straight with automatic ports', 'left', { style: 'straight' }],
  ['fixed start and automatic end', 'right', { fromPort: 'bottom', toPort: 'auto' }],
  ['two fixed ports', 'left', { fromPort: 'bottom', toPort: 'top' }],
]) {
  test(`An outside return preserves the forward line (${name})`, async ({ page }) => {
    const horizontal = side === 'top'
    await openPair(page, horizontal, forward)
    const line = page.locator('svg.drawing [data-edge=forward] .edge-line')
    await expect(line).toHaveAttribute('d', /^M[^LC]+L[^LC]+$/)
    const original = await line.getAttribute('d')
    const box = await line.evaluate((el) => {
      const { width, height } = el.getBBox()
      return { width, height }
    })
    expect(horizontal ? box.height : box.width).toBeCloseTo(0)
    await drawReturn(page, side)
    // The old connection can still be straight, yet slide off both center ports.
    expect(await line.getAttribute('d')).toBe(original)
    await page.reload()
    await expect(line).toHaveAttribute('d', original)
  })
}

test('Opposing automatic wires use distinct lanes and can be rerouted outside', async ({ page }) => {
  await openPair(page, false, {})
  const line = page.locator('svg.drawing [data-edge=forward] .edge-line')
  const original = await line.getAttribute('d')
  await page.getByRole('button', { name: 'Add transition (T)' }).click()
  await page.locator('[data-state=s6] .node-base').click()
  await page.locator('[data-state=s5] .node-base').click()
  const lines = page.locator('svg.drawing .edge-line')
  await expect(lines).toHaveCount(2)
  const [forward, back] = await lines.evaluateAll((paths) =>
    paths.map((p) => p.getPointAtLength(p.getTotalLength() / 2).x),
  )
  expect(Math.abs(forward - back)).toBeGreaterThan(1)
  await expect(line).toHaveAttribute('d', original)

  await page.getByLabel('Routing', { exact: true }).selectOption('left')
  await expect(line).toHaveAttribute('d', original)
})
