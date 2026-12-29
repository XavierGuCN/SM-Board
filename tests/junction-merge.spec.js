import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { blank } from '../src/model.js'

test.use({ viewport: { width: 1720, height: 920 }, reducedMotion: 'no-preference' })
const click = (page, name) => page.getByRole('button', { name, exact: true }).click()
const dots = (page) => page.locator('.junction[data-direction=incoming] .junction-dot')
const card = (page, id) => page.locator(`[data-state=s${id}] .node-base`)
const port = (page, state, side) => page.locator(`[data-port=s${state}][data-side=${side}]`)

async function drag(page, start, end) {
  const a = await start.boundingBox(),
    b = await end.boundingBox()
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 6 })
  await page.mouse.up()
}

async function openMerge(page, ids = [1, 2, 3, 4]) {
  const doc = {
    ...blank(),
    verticalGap: 70,
    priorityMode: 'always',
    initial: 's1',
    states: ids.map((id) => ({
      id: 's' + id,
      code: 'S' + id,
      name: 'STATE_' + id,
      x: id === 1 ? 0 : 346 * (id - 2),
      y: id === 1 ? 0 : 120,
      shape: 'rect',
      note: '',
      values: {},
    })),
    transitions: [4, 2, 3].map((id) => ({
      id: 'e' + id,
      from: 's' + id,
      fromPort: 'top',
      to: 's1',
      toPort: 'bottom',
      label: 'from_S' + id,
    })),
  }
  await page.addInitScript((project) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(project))
  }, doc)
  await page.goto('/')
  await expect(page.locator('svg.drawing [data-state]')).toHaveCount(ids.length)
}

// Measure paths in diagram space. The last arrow ends 3px outside S1, and
// the intermediate stem runs from the dot above S3 back to the one above S2.
async function checkMerge(page, shift = 0) {
  await expect(dots(page)).toHaveCount(2)
  const { cards, stems, points, sources } = await page.evaluate(() => {
    const all = (selector) => [...document.querySelectorAll(selector)]
    const path = (line) => {
      const length = line.getTotalLength()
      const point = (d) => {
        const { x, y } = line.getPointAtLength(d)
        return [x, y]
      }
      return { start: point(0), end: point(length), length, arrow: line.hasAttribute('marker-end') }
    }
    const cards = all('[data-state]').map((g) => {
      const { e, f } = g.transform.baseVal.getItem(0).matrix
      const { width, height } = g.querySelector('.node-base').getBBox()
      return { x: e + width / 2, top: f, bottom: f + height }
    })
    const stems = all('.junction-stem[data-direction=incoming]')
      .map(path)
      .sort((a, b) => a.start[0] - b.start[0])
    const points = all('.junction-dot')
      .map((c) => [c.cx.baseVal.value, c.cy.baseVal.value])
      .sort((a, b) => a[0] - b[0])
    const sources = all('[data-edge]')
      .map((g) => {
        const label = g.querySelector('.edge-bg')
        const { e: x, f: y } = label.parentNode.transform.baseVal.getItem(0).matrix
        return {
          ...path(g.querySelector('.edge-line')),
          x,
          y,
          h: label.getBBox().height,
          condition: g.querySelector('.edge-condition').textContent,
          priority: g.querySelector('.edge-priority').textContent,
        }
      })
      .sort((a, b) => a.start[0] - b.start[0])
    return { cards, stems, points, sources }
  })
  const [s1, s2, s3] = cards
  const y = s1.bottom + 35 + shift
  expect(points).toEqual([
    [s1.x, y],
    [s3.x, y],
  ])
  expect(stems).toEqual([
    { start: points[0], end: [s1.x, s1.bottom + 3], length: 32 + shift, arrow: true },
    { start: points[1], end: points[0], length: s3.x - s2.x, arrow: false },
  ])
  expect(sources).toHaveLength(3)
  for (const [i, edge] of sources.entries()) {
    const { x, top } = cards[i + 1]
    const end = points[Math.min(i, 1)]
    expect(edge.start).toEqual([x, top])
    expect(edge.end).toEqual(end)
    expect(edge.length).toBeCloseTo(70 - shift + x - end[0])
    expect(edge.arrow).toBe(false)
    expect(edge.condition).toBe('from_S' + (i + 2))
    expect(edge.priority).toBe('P1')
    expect(edge.x).toBe(x)
    expect(edge.y - edge.h / 2).toBeGreaterThan(y)
    expect(edge.y + edge.h / 2).toBeLessThan(top)
  }
}

test('Three arrivals share one arrow into S1 with separate conditions at the sources on canvas and in SVG', async ({
  page,
}) => {
  await openMerge(page)
  await checkMerge(page)
  await click(page, 'Transition coverage')
  await expect(page.locator('td[data-to=s1]')).toHaveText(['—', '✓', '✓', '✓'])
  await page.keyboard.press('Escape')
  await click(page, 'Export')
  const pending = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: /SVG/ }).click()
  await page.setContent(await readFile(await (await pending).path(), 'utf8'))
  await checkMerge(page)
})

test('Flow from each source only follows the shared segments on its way to S1', async ({ page }) => {
  await openMerge(page)
  const paths = (selector) =>
    page.locator(selector).evaluateAll((els) => els.map((e) => e.getAttribute('d')).sort())
  for (const id of [2, 3, 4]) {
    await card(page, id).click()
    const stems = id === 2 ? '.junction-stem[marker-end]' : '.junction-stem'
    const expected = await paths(`[data-edge=e${id}] .edge-line, ${stems}`)
    expect(expected).toHaveLength(id === 2 ? 2 : 3)
    expect(await paths('.edge-flow')).toEqual(expected)
  }
  await card(page, 1).click()
  await expect(page.locator('.edge-flow')).toHaveCount(0)
})

test('Moving the merge follows undo, redo, reload and a double-click reset', async ({ page }) => {
  await openMerge(page)
  await checkMerge(page)
  const root = page.locator('.junction[data-direction=incoming]:not([data-split]) .junction-dot')
  const box = await root.boundingBox()
  const zoom = await root.evaluate((el) => el.getScreenCTM().d)
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x, y + 12 * zoom, { steps: 6 })
  await page.mouse.up()
  await checkMerge(page, 12)
  await click(page, 'Undo')
  await checkMerge(page)
  await click(page, 'Redo')
  await page.reload()
  await checkMerge(page, 12)
  await root.dblclick()
  await checkMerge(page)
})

test('Moving the end port or choosing a curve takes just that arrival out of the merge', async ({ page }) => {
  await openMerge(page)
  await page.locator('[data-edge=e4] .edge-condition').click()
  const offset = page.getByLabel('End offset', { exact: true })
  await offset.fill('75')
  await expect(dots(page)).toHaveCount(1)
  await expect(page.locator('.edge-line[marker-end]')).toHaveCount(1)
  await offset.fill('50')
  await checkMerge(page)
  await click(page, 'Curve')
  await expect(dots(page)).toHaveCount(1)
  await expect(page.locator('[data-edge=e4] .edge-line[marker-end]')).toHaveAttribute('d', /C/)
  await click(page, 'Auto')
  await checkMerge(page)
})

test('The inspector adjusts, resets and disables just the merge without removing any transitions', async ({
  page,
}) => {
  await openMerge(page)
  await page.locator('[data-edge=e3] .edge-condition').click()
  const merge = page.getByRole('checkbox', { name: 'Merge junction', exact: true })
  await expect(merge).toBeChecked()
  const y = page.getByLabel('Merge junction Y offset', { exact: true })
  await y.fill('42')
  await y.press('Enter')
  await checkMerge(page, 7)
  await click(page, 'Reset merge')
  await checkMerge(page)
  await merge.uncheck()
  await expect(dots(page)).toHaveCount(0)
  await expect(page.locator('.edge-line[marker-end]')).toHaveCount(3)
  await page.reload()
  await expect(page.locator('.edge-line[marker-end]')).toHaveCount(3)
  await page.locator('[data-edge=e2] .edge-condition').click()
  await expect(merge).not.toBeChecked()
  await merge.check()
  await checkMerge(page)
})

test('Dragging a secondary merge dot to S5 adds S5 as a source and keeps S1 as the destination', async ({
  page,
}) => {
  await openMerge(page, [1, 2, 3, 4, 5])
  await checkMerge(page)
  const point = await page.locator('.junction[data-direction=incoming][data-split] .junction-dot').boundingBox()
  const source = await card(page, 5).boundingBox()
  await page.mouse.move(point.x + point.width / 2, point.y + point.height / 2)
  await page.mouse.down()
  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2, { steps: 8 })
  await expect(page.locator('.mode-tip')).toContainText('S5 → S1 · P1')
  const preview = await page.locator('.branch-preview').getAttribute('d')
  await page.mouse.up()
  await expect(dots(page)).toHaveCount(3)
  await expect(page.locator('.edge-line').last()).toHaveAttribute('d', preview)
  await expect(page.locator('.junction-stem[marker-end]')).toHaveCount(1)
  await expect(page.getByLabel('Source state', { exact: true })).toHaveValue('s5')
  await expect(page.getByLabel('Target state', { exact: true })).toHaveValue('s1')
  await expect(page.getByLabel('End side', { exact: true })).toHaveValue('bottom')
  await click(page, 'Undo')
  await checkMerge(page)
})

test('Drawing to the port or onto a merge adds a source, and removing siblings restores the original arrow', async ({
  page,
}) => {
  await openMerge(page)
  for (const id of [4, 3]) {
    await page.locator('[data-edge=e' + id + '] .edge-condition').click()
    await click(page, 'Delete transition')
  }
  await expect(dots(page)).toHaveCount(0)
  await expect(page.locator('[data-edge=e2] .edge-line[marker-end]')).toHaveCount(1)
  await drag(page, port(page, 3, 'top'), port(page, 1, 'bottom'))
  await expect(dots(page)).toHaveCount(1)
  await drag(page, port(page, 4, 'top'), dots(page).first())
  await expect(dots(page)).toHaveCount(2)
  await expect(page.getByLabel('Source state', { exact: true })).toHaveValue('s4')
  await expect(page.getByLabel('Target state', { exact: true })).toHaveValue('s1')
  await expect(page.locator('.junction-stem[marker-end]')).toHaveCount(1)
  await click(page, 'Vertical layout')
  await expect(dots(page)).toHaveCount(2)
  const row = await Promise.all([2, 3, 4].map((id) => card(page, id).boundingBox()))
  expect(row[1].y).toBeCloseTo(row[0].y)
  expect(row[2].y).toBeCloseTo(row[0].y)
})

test('Connecting S12 to S15 shows only the true T on the existing S13 return', async ({ page }) => {
  // A previous merge on this port was saved above the current S12 row.
  const states = [12, 13, 15].map((id) => ({
    id: 's' + id,
    code: 'S' + id,
    name: 'STATE_' + id,
    x: id === 15 ? 0 : 500,
    y: id === 15 ? 0 : id === 12 ? 180 : 310,
    note: '',
    values: {},
  }))
  states[2].incomingJunctions = [{ side: 'bottom', ratio: 0.5, dx: 0, dy: 125 }]
  const edge = { id: 'e13', from: 's13', fromPort: 'left', to: 's15', toPort: 'bottom', label: '' }
  await page.addInitScript(
    (doc) => {
      const key = 'stateflow.editor.project.v1'
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
    },
    { ...blank(), initial: 's12', states, transitions: [edge] },
  )
  await page.goto('/')
  const original = page.locator('[data-edge=e13] .edge-line')
  await expect(original).toBeVisible()
  await expect(dots(page)).toHaveCount(0)
  const left = (id) =>
    page.locator(`[data-state=s${id}]`).evaluate((node) => node.transform.baseVal.getItem(0).matrix.e)
  const x12 = await left(12)
  const x13 = await left(13)
  await drag(page, port(page, 12, 'left'), port(page, 15, 'bottom'))
  await expect(page.locator('.edge-line')).toHaveCount(2)
  const check = async () => {
    await expect(dots(page)).toHaveCount(1)
    await expect(dots(page)).toHaveAttribute('cx', '0')
    await expect(dots(page)).toHaveAttribute('cy', '180')
    await expect(page.locator('.junction-stem[marker-end]')).toHaveAttribute('d', 'M0,180 L0,28')
    await expect(original).toHaveAttribute('d', `M${x13},310 L0,310 L0,180`)
    await expect(page.locator('[data-edge]:not([data-edge=e13]) .edge-line')).toHaveAttribute(
      'd',
      `M${x12},180 L0,180`,
    )
  }
  await check()
  await click(page, 'Undo')
  await expect(dots(page)).toHaveCount(0)
  await click(page, 'Redo')
  await check()
  await page.reload()
  await check()
})

test('Right-clicking a shared return line retains the active branch and only edits the chosen transition', async ({
  page,
}) => {
  await openMerge(page)
  async function openSharedLine() {
    // The horizontal SVG path has zero bounding-box height. Hit its painted midpoint.
    const [x, y] = await page.locator('path[data-junction][data-run=h]').evaluate((line) => {
      const p = line.getPointAtLength(line.getTotalLength() / 2).matrixTransform(line.getScreenCTM())
      return [p.x, p.y]
    })
    await page.mouse.click(x, y, { button: 'right' })
  }
  const menu = page.getByRole('menu', { name: 'Transition', exact: true })
  const branch = menu.getByRole('combobox', { name: 'Transition on shared line' })
  await page.locator('[data-edge=e3] .edge-condition').click()
  await openSharedLine()
  await expect(branch).toHaveValue('e3')
  await expect(branch.locator('option')).toHaveCount(2)
  await branch.selectOption('e4')
  await expect(page.locator('[data-edge=e4]')).toHaveClass(/active/)
  await menu.getByRole('menuitemradio', { name: 'Curve' }).click()
  await expect(page.locator('[data-edge=e4] .edge-line')).toHaveAttribute('d', /C/)
  await expect(page.locator('[data-edge=e3] .edge-line')).not.toHaveAttribute('d', /C/)
  await page.keyboard.press('Control+z')
  await openSharedLine()
  await branch.selectOption('e3')
  await menu.getByRole('menuitem', { name: 'Delete' }).click()
  await expect(page.locator('[data-edge=e3]')).toHaveCount(0)
  await expect(page.locator('[data-edge]')).toHaveCount(2)
  await page.keyboard.press('Control+z')
  await checkMerge(page)
})
