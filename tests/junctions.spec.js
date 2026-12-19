import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { blank } from '../src/model.js'

test.use({ viewport: { width: 1440, height: 900 } })
const click = (page, name) => page.getByRole('button', { name, exact: true }).click()
const dot = (page) => page.locator('svg.drawing circle.junction-dot')
const option = (page) => page.getByRole('checkbox', { name: 'Shared junction', exact: true })

async function openFork(page, { second = {}, horizontal = false, fourth = false, fromRatio, texts = [] } = {}) {
  const positions = horizontal
    ? [
        [0, 0],
        [346, 0],
        [346, 150],
      ]
    : [
        [0, 0],
        [0, 120],
        [360, 120],
      ]
  if (fourth) positions.push(horizontal ? [346, -150] : [-360, 120])
  const doc = {
    ...blank(),
    initial: 's1',
    texts,
    signals: [{ id: 'out', name: 'out', width: 1, description: '', defaultValue: '0' }],
    states: positions.map(([x, y], i) => ({
      id: 's' + (i + 1),
      code: 'S' + (i + 1),
      name: 'STATE_' + (i + 1),
      shape: 'rect',
      x,
      y,
      note: '',
      values: {},
    })),
    transitions: (second ? ['s2', 's3'] : ['s2']).map((to, i) => ({
      id: 'e' + i,
      from: 's1',
      to,
      fromPort: horizontal ? 'right' : 'bottom',
      fromRatio,
      toPort: horizontal ? 'left' : 'top',
      label: 'cond_' + i,
      ...(i === 1 && second),
    })),
  }
  await page.addInitScript((project) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(project))
  }, doc)
  await page.goto('/')
  await expect(page.locator('svg.drawing [data-state]')).toHaveCount(positions.length)
}

// Read diagram coordinates so that fitting, zooming and panning do not affect the measurements.
async function offsets(page) {
  return dot(page).evaluate((circle) => {
    const state = document.querySelector('[data-state=s1]')
    const { width, height } = state.querySelector('.node-base').getBBox()
    const { e, f } = state.transform.baseVal.getItem(0).matrix
    return { dx: circle.cx.baseVal.value - e - width / 2, dy: circle.cy.baseVal.value - f - height }
  })
}

async function checkFork(page, gap) {
  const stem = page.locator('path.junction-stem')
  await expect(stem).toHaveCount(1)
  await expect(page.locator('circle.junction-dot')).toHaveCount(1)
  const { x, y } = await page
    .locator('circle.junction-dot')
    .evaluate((el) => ({ x: el.cx.baseVal.value, y: el.cy.baseVal.value }))
  const point = (line, end = false) =>
    line.evaluate((el, end) => {
      const { x, y } = el.getPointAtLength(end ? el.getTotalLength() : 0)
      return { x, y }
    }, end)
  expect(await point(stem, true)).toEqual({ x, y })
  expect(await point(stem)).toEqual({ x, y: y - gap / 2 })
  await expect(page.locator('.edge-priority')).toHaveText(['P1', 'P2'])
  for (const i of [0, 1]) {
    const edge = page.locator(`[data-edge=e${i}]`)
    const line = edge.locator('.edge-line')
    expect(await point(line)).toEqual({ x, y })
    const state = page.locator(`[data-state=s${i + 2}]`)
    const top = await state.evaluate((el) => el.transform.baseVal.getItem(0).matrix.f)
    expect(top - y).toBe(gap)
    const labelTop = await edge
      .locator('.edge-bg')
      .evaluate((el) => el.parentNode.transform.baseVal.getItem(0).matrix.f + el.getBBox().y)
    expect(labelTop).toBeGreaterThan(y)
    await expect(edge.locator('.edge-condition')).toHaveText('cond_' + i)
  }
}

async function beginDrag(page, locator) {
  const { x, y, width, height } = await locator.boundingBox()
  const cx = x + width / 2,
    cy = y + height / 2
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  return { cx, cy }
}

async function dragBy(page, locator, dx, dy) {
  const { cx, cy } = await beginDrag(page, locator)
  await page.mouse.move(cx + dx, cy + dy, { steps: 6 })
  await page.mouse.up()
}

async function pullBranch(page, target, { x = 0.5, y = 0.5 } = {}) {
  const end = await page.locator(target).boundingBox()
  await beginDrag(page, dot(page))
  await page.mouse.move(end.x + x * end.width, end.y + y * end.height, { steps: 6 })
}

test('A shared source has one stem and two independent conditions, including after a gap change', async ({
  page,
}) => {
  await openFork(page)
  expect(await offsets(page)).toEqual({ dx: 0, dy: 35 })
  await checkFork(page, 70)
  const output = page.getByRole('checkbox', { name: 'out', exact: true })
  await output.click()
  await expect(page.locator('svg.drawing [data-state=s1] .output')).toHaveCount(1)
  await checkFork(page, 70)
  await output.click()
  await checkFork(page, 70)
  const field = page.getByRole('spinbutton', { name: 'Vertical gap', exact: true })
  await field.fill('100')
  await field.press('Enter')
  await checkFork(page, 100)
  await click(page, 'Transition coverage')
  await expect(page.locator('dialog tbody td')).toHaveText(['—', '✓', '✓', '', '—', '', '', '', '—'])
  await page.keyboard.press('Escape')
  await click(page, 'Export')
  const pending = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: /SVG/ }).click()
  await page.setContent(await readFile(await (await pending).path(), 'utf8'))
  await checkFork(page, 100)
  await expect(page.locator('[data-grip], .edge-flow')).toHaveCount(0)
})

test('A dragged junction follows its source, survives undo, redo and reload, then resets on double-click', async ({
  page,
}) => {
  await openFork(page)
  const initial = await offsets(page)
  await dragBy(page, dot(page), 52, 14)
  const moved = await offsets(page)
  expect(moved.dx).toBeGreaterThan(25)
  expect(moved.dy).toBeGreaterThan(initial.dy)
  await click(page, 'Undo')
  expect(await offsets(page)).toEqual(initial)
  await click(page, 'Redo')
  expect(await offsets(page)).toEqual(moved)
  await page.reload()
  expect(await offsets(page)).toEqual(moved)
  const state = page.locator('svg.drawing [data-state=s1] .node-base')
  const before = await dot(page).getAttribute('cx')
  await dragBy(page, state, -60, 0)
  await expect(dot(page)).not.toHaveAttribute('cx', before)
  expect(await offsets(page)).toEqual(moved)
  await dot(page).dblclick()
  expect(await offsets(page)).toEqual(initial)
})

test('The inspector can reset or disable a shared junction without deleting branches', async ({ page }) => {
  await openFork(page)
  await dot(page).click()
  await expect(option(page)).toBeChecked()
  await expect(page.getByLabel('Transition condition', { exact: true })).toHaveValue('cond_0')
  const x = page.getByLabel('Junction X offset', { exact: true })
  await x.fill('-40')
  await x.press('Enter')
  expect(await offsets(page)).toEqual({ dx: -40, dy: 35 })
  await click(page, 'Reset junction')
  expect(await offsets(page)).toEqual({ dx: 0, dy: 35 })
  await option(page).uncheck()
  await expect(dot(page)).toHaveCount(0)
  await expect(page.locator('svg.drawing .edge-line')).toHaveCount(2)
  await page.reload()
  await expect(page.locator('svg.drawing .edge-line')).toHaveCount(2)
  await expect(dot(page)).toHaveCount(0)
  await page.locator('[data-edge=e1] .edge-condition').click()
  await option(page).check()
  await expect(dot(page)).toHaveCount(1)
})

test('Two distinct positions on one side do not share a junction', async ({ page }) => {
  await openFork(page, { second: { fromRatio: 0.75 } })
  await expect(page.locator('svg.drawing .edge-line')).toHaveCount(2)
  await expect(dot(page)).toHaveCount(0)
  await expect(page.locator('svg.drawing .junction-stem')).toHaveCount(0)
})

test('Drawing a second edge from the bottom port creates the fork and undo restores one direct edge', async ({
  page,
}) => {
  await openFork(page, { second: null })
  const port = (state, side) => page.locator(`[data-port=${state}][data-side=${side}]`)
  const bottom = port('s1', 'bottom')
  const start = await bottom.boundingBox()
  const end = await port('s3', 'top').boundingBox()
  const original = await page.locator('[data-edge=e0] .edge-line').getAttribute('d')
  await dragBy(page, bottom, end.x - start.x, end.y - start.y)
  await expect(dot(page)).toHaveCount(1)
  await expect(page.locator('svg.drawing .edge-line')).toHaveCount(2)
  await click(page, 'Undo')
  await expect(dot(page)).toHaveCount(0)
  await expect(page.locator('svg.drawing .edge-line')).toHaveAttribute('d', original)
})

async function cards(page) {
  return page.locator('svg.drawing [data-state]').evaluateAll((groups) =>
    Object.fromEntries(
      groups.map((group) => {
        const { width, height } = group.querySelector('.node-base').getBBox()
        const { e: left, f: top } = group.transform.baseVal.getItem(0).matrix
        return [
          group.dataset.state,
          { x: left + width / 2, y: top + height / 2, left, right: left + width, top, bottom: top + height },
        ]
      }),
    ),
  )
}

test('Vertical layout keeps the first target directly below the source and its sibling to the right', async ({
  page,
}) => {
  await openFork(page)
  await click(page, 'Vertical layout')
  await checkFork(page, 70)
  const { s1, s2, s3 } = await cards(page)
  expect(s2.x).toBe(s1.x)
  expect(s2.top - s1.bottom).toBe(105)
  expect(s3.top).toBe(s2.top)
  expect(s3.left).toBeGreaterThan(s2.right)
})

test('A right-side fork splits halfway across the horizontal gutter without moving any state', async ({
  page,
}) => {
  await openFork(page, { horizontal: true })
  const { s1, s2, s3 } = await cards(page)
  expect([s1.x, s2.x, s3.x]).toEqual([0, 346, 346])
  expect(s2.left - s1.right).toBe(140)
  await expect(dot(page)).toHaveCount(1)
  const point = await dot(page).evaluate((el) => ({ x: el.cx.baseVal.value, y: el.cy.baseVal.value }))
  expect(point).toEqual({ x: s1.right + 70, y: s1.y })
  // A wide condition for the short straight leg must not sit on the downward leg.
  const label = await page.locator('[data-edge=e0] .edge-bg').boundingBox()
  const joint = await dot(page).boundingBox()
  expect(label.y + label.height).toBeLessThan(joint.y)
  const paths = await page.locator('svg.drawing .edge-line').evaluateAll((lines) =>
    lines.map((line) => {
      const from = line.getPointAtLength(0)
      const to = line.getPointAtLength(line.getTotalLength())
      return { from: { x: from.x, y: from.y }, endY: to.y }
    }),
  )
  expect(paths).toEqual([
    { from: point, endY: s2.y },
    { from: point, endY: s3.y },
  ])
})

test('An automatically aligned exit can share a port with a dragged polyline, without forcing curves through the dot', async ({
  page,
}) => {
  await openFork(page, { second: { style: 'polyline' } })
  await page.locator('[data-edge=e0] .edge-condition').click()
  await page.getByLabel('Start side', { exact: true }).selectOption('auto')
  await checkFork(page, 70)
  await click(page, 'Curve')
  await expect(dot(page)).toHaveCount(0)
  await click(page, 'Straight')
  await expect(dot(page)).toHaveCount(0)
  await click(page, 'Auto')
  await checkFork(page, 70)
})

test('Dragging a manually positioned junction onto S4 extends S1 with P3 in one undo step', async ({
  page,
}) => {
  await openFork(page, { fourth: true, fromRatio: 0.35 })
  await dragBy(page, dot(page), 18, 10)
  const stem = page.locator('path.junction-stem')
  const original = await stem.getAttribute('d')
  const priorities = page.locator('svg.drawing .edge-priority')
  await pullBranch(page, '[data-state=s4] .node-base', { x: 0.25, y: 0 })
  const preview = page.locator('svg.drawing .branch-preview')
  await expect(preview).toBeVisible()
  await expect(page.locator('.mode-tip')).toContainText('S1 → S4 · P3')
  await expect(priorities).toHaveText(['P1', 'P2'])
  await expect(stem).toHaveAttribute('d', original)
  const path = await preview.getAttribute('d')
  await page.mouse.up()
  await expect(preview).toHaveCount(0)
  await expect(priorities).toHaveText(['P1', 'P2', 'P3'])
  await expect(page.locator('svg.drawing .edge-line').last()).toHaveAttribute('d', path)
  await expect(stem).toHaveAttribute('d', original)
  await expect(option(page)).toBeChecked()
  const field = (name) => page.getByLabel(name, { exact: true })
  await expect(field('Source state')).toHaveValue('s1')
  await expect(field('Target state')).toHaveValue('s4')
  await expect(field('Start side')).toHaveValue('bottom')
  await expect(field('Start offset')).toHaveValue('35')
  await expect(field('End side')).toHaveValue('top')
  await expect(field('End offset')).toHaveValue('25')
  await expect(field('Transition condition')).toHaveValue('')
  await expect(field('Transition condition')).toBeFocused()
  await click(page, 'Undo')
  await expect(priorities).toHaveText(['P1', 'P2'])
  await expect(stem).toHaveAttribute('d', original)
  await click(page, 'Redo')
  await page.reload()
  await expect(priorities).toHaveText(['P1', 'P2', 'P3'])
  await expect(stem).toHaveAttribute('d', original)
  const joint = await dot(page).evaluate((el) => [el.cx.baseVal.value, el.cy.baseVal.value])
  const starts = await page.locator('svg.drawing .edge-line').evaluateAll((lines) =>
    lines.map((line) => {
      const p = line.getPointAtLength(0)
      return [p.x, p.y]
    }),
  )
  expect(starts).toEqual([joint, joint, joint])
  await click(page, 'Transition coverage')
  await expect(page.locator('tr[data-from=s1] td')).toHaveText(['—', '✓', '✓', '✓'])
  await expect(page.locator('td[data-to=s4]')).toHaveText(['✓', '', '', '—'])
})

test('Add transition accepts a right-side junction as the source and a state body as the target', async ({
  page,
}) => {
  await openFork(page, { fourth: true, horizontal: true })
  await click(page, 'Add transition (T)')
  await dot(page).click()
  await page.locator('[data-state=s4]').click()
  await expect(page.locator('svg.drawing .edge-priority')).toHaveText(['P1', 'P2', 'P3'])
  await expect(option(page)).toBeChecked()
  await expect(page.getByLabel('Start side', { exact: true })).toHaveValue('right')
  await expect(page.getByLabel('End side', { exact: true })).toHaveValue('auto')
  await expect(page.getByRole('button', { name: 'Select (V)', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
})

test('Cancelling a branch or releasing on text, a global condition or the source leaves the junction intact', async ({
  page,
}) => {
  await openFork(page, {
    fourth: true,
    texts: [
      { id: 'g', role: 'global', text: 'condition', x: 360, y: 0, anchor: null },
      { id: 'n', role: 'note', text: 'note', x: -360, y: 0, anchor: null },
    ],
  })
  await pullBranch(page, '[data-state=s4] .node-base')
  await expect(page.locator('.branch-preview')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.branch-preview, .mode-tip')).toHaveCount(0)
  await page.mouse.up()
  for (const target of ['[data-text=g]', '[data-text=n]', '[data-state=s1] .node-base']) {
    await pullBranch(page, target)
    await expect(page.locator('.branch-preview')).toHaveCount(0)
    await page.mouse.up()
    await expect(page.locator('svg.drawing .edge-line')).toHaveCount(2)
    expect(await offsets(page)).toEqual({ dx: 0, dy: 35 })
  }
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled()
})
