import { test, expect } from '@playwright/test'
import { blank } from '../src/model.js'

test.use({ viewport: { width: 1440, height: 900 } })
const straight = /^M[^LCQ]+L[^LCQ]+$/
const button = (page, name) => page.getByRole('button', { name, exact: true })
const condition = (page) => page.locator('[data-edge=wire] .edge-condition')

async function open(page, style, horizontal = false, offset = 0, configure) {
  const doc = {
    ...blank(),
    initial: 's1',
    states: [[0, 0], horizontal ? [330, offset] : [offset, 120]].map(([x, y], i) => ({
      id: 's' + (i + 1),
      name: 'STATE_' + (i + 1),
      code: 'S' + (i + 1),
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
        label: 'ready',
        style,
        fromPort: horizontal ? 'right' : 'bottom',
        toPort: horizontal ? 'left' : 'top',
        fromRatio: 0.35,
        toRatio: 0.35,
      },
    ],
  }
  configure?.(doc)
  await page.addInitScript((project) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(project))
  }, doc)
  await page.goto('/')
  const line = page.locator('[data-edge=wire] .edge-line')
  await expect(line).toBeAttached()
  return line
}

async function grab(page, id) {
  const target = id ? '[data-state=' + id + '] .node-base' : '[data-group] [data-field=name]'
  const b = await page.locator(target).boundingBox()
  const x = b.x + b.width / 2,
    y = b.y + b.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  return (dx, dy) => page.mouse.move(x + dx, y + dy, { steps: 6 })
}

// A diagonal chord also has a different path, but isn't an orthogonal route.
async function bent(line) {
  await expect(line).toHaveAttribute('d', /L[^CL]+L/, { timeout: 1500 })
  const path = await line.getAttribute('d')
  const points = path
    .split(/[ML]/)
    .slice(1)
    .map((pair) => pair.trim().split(',').map(Number))

  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i],
      [a, b] = points[i - 1]
    expect(x === a || y === b).toBe(true)
  }
  return path
}

async function checkStyle(page, name) {
  await condition(page).click({ button: 'right', position: { x: 3, y: 8 } })
  await expect(page.getByRole('menuitemradio', { name, exact: true })).toHaveAttribute('aria-checked', 'true')
  await page.keyboard.press('Escape')
  await expect(button(page, name)).toHaveAttribute('aria-pressed', 'true')
}

test('After Reset path, moving S2 right and back previews and commits each style in one undo step', async ({
  page,
}) => {
  const line = await open(page, 'polyline')
  await condition(page).click()
  await button(page, 'Reset path').click()
  await expect(line).toHaveAttribute('d', straight)
  const original = await line.getAttribute('d')
  const move = await grab(page, 's2')
  await move(90, 0)
  const routed = await bent(line)
  await page.mouse.up()
  await expect(line).toHaveAttribute('d', routed)
  await checkStyle(page, 'Polyline')
  const back = await grab(page, 's2')
  await back(-90, 0)
  await expect(line).toHaveAttribute('d', original)
  await page.mouse.up()
  await checkStyle(page, 'Straight')
  await page.keyboard.press('Control+z')
  await expect(line).toHaveAttribute('d', routed)
  await expect(button(page, 'Polyline')).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Control+Shift+z')
  await expect(line).toHaveAttribute('d', original)
  await page.reload()
  await expect(line).toHaveAttribute('d', original)
  await checkStyle(page, 'Straight')
  for (const end of ['Start', 'End'])
    await expect(page.getByLabel(end + ' offset', { exact: true })).toHaveValue('35')
})

test('An explicit horizontal straight line can bend and straighten in one continuous source drag', async ({
  page,
}) => {
  const line = await open(page, 'straight', true)
  const original = await line.getAttribute('d')
  const move = await grab(page, 's1')
  await move(0, -78)
  await bent(line)
  await move(0, 0)
  await expect(line).toHaveAttribute('d', original)
  await move(0, 74)
  await bent(line)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(line).toHaveAttribute('d', original)
  await checkStyle(page, 'Straight')
})

test('An existing unedited polyline becomes straight when dragged into alignment', async ({ page }) => {
  const line = await open(page, 'polyline', false, 92)
  await bent(line)
  const move = await grab(page, 's2')
  await move(-92, 0)
  await expect(line).toHaveAttribute('d', straight, { timeout: 1500 })
  await page.mouse.up()
  await checkStyle(page, 'Straight')
})

test('Moving an endpoint into line respects a blocking state and only straightens a clear run', async ({
  page,
}) => {
  const line = await open(page, 'polyline', false, 90, (doc) => {
    doc.states[1].y = 340
    doc.states.push({ ...doc.states[0], id: 's3', code: 'S3', name: 'STATE_3', y: 170 })
  })
  const move = await grab(page, 's2')
  await move(-90, 0)
  const detour = await bent(line)
  await page.mouse.up()
  await expect(line).toHaveAttribute('d', detour)
  await checkStyle(page, 'Polyline')
})

test('Dragging to align a branch preserves the shared stem and junction', async ({ page }) => {
  const line = await open(page, 'polyline', false, 82, (doc) => {
    doc.states.push({ ...doc.states[1], id: 's3', code: 'S3', name: 'STATE_3', x: 380 })
    doc.transitions.push({ ...doc.transitions[0], id: 'branch', to: 's3', label: 'wait' })
  })
  const dot = page.locator('.junction-dot')
  // The second tap serves S2 until it lines up with the root fork.
  await expect(dot).toHaveCount(2)
  const move = await grab(page, 's2')
  await move(-82, 0)
  await expect(line).toHaveAttribute('d', straight)
  await expect(dot).toHaveCount(1)
  await page.mouse.up()
  await expect(dot).toHaveCount(1)
  await checkStyle(page, 'Polyline')
})

test('A state move keeps manual detours and curve controls intact', async ({ page }) => {
  const tracks = { first: 'v', offsets: [-5, 150, 5] }
  const controls = [
    { x: -75, y: 40 },
    { x: -110, y: -40 },
  ]
  const line = await open(page, 'polyline', false, 70, (doc) => {
    doc.transitions[0].tracks = tracks
    doc.transitions.push({
      ...doc.transitions[0],
      id: 'arc',
      style: 'curve',
      tracks: undefined,
      controls,
      label: 'other',
    })
  })
  const arc = page.locator('[data-edge=arc] .edge-line')
  const move = await grab(page, 's2')
  await move(-70, 0)
  const detour = await bent(line)
  await expect(arc).toHaveAttribute('d', /C/)
  await page.mouse.up()
  await expect(line).toHaveAttribute('d', detour)
  await expect
    .poll(() =>
      page.evaluate(() => {
        const project = JSON.parse(localStorage.getItem('stateflow.editor.project.v1'))
        return [project.states[1].x, project.transitions[0].tracks, project.transitions[1].controls]
      }),
    )
    .toEqual([0, tracks, controls])
})

test('Moving both endpoints together keeps an intentionally bent polyline', async ({ page }) => {
  const line = await open(page, 'polyline', false, 0, (doc) => {
    doc.groups = [{ id: 'pair', name: 'Pair', ids: ['s1', 's2'] }]
  })
  const original = await bent(line)
  const move = await grab(page)
  await move(85, 16)
  const translated = await bent(line)
  expect(translated).not.toBe(original)
  await page.mouse.up()
  await expect(line).toHaveAttribute('d', translated)
  await checkStyle(page, 'Polyline')
})

test('Drag alignment follows the actual ports even when state centers differ', async ({ page }) => {
  const line = await open(page, 'polyline', false, 0, (doc) => {
    Object.assign(doc.transitions[0], { fromRatio: 0.75, toRatio: 0.25 })
  })
  const move = await grab(page, 's2')
  // 206px-wide states with attachment points one half-width apart.
  await move(103, 0)
  await expect(line).toHaveAttribute('d', straight)
  await page.mouse.up()
  await checkStyle(page, 'Straight')
  const back = await grab(page, 's2')
  await back(-103, 0)
  const route = await bent(line)
  await page.mouse.up()
  await expect(line).toHaveAttribute('d', route)
  await checkStyle(page, 'Polyline')
})

test('Parallel lines with automatic ports keep separate lanes through a state drag', async ({ page }) => {
  const line = await open(page, 'straight', false, 0, (doc) => {
    doc.transitions = ['wire', 'other'].map((id) => ({
      id,
      from: 's1',
      to: 's2',
      style: 'straight',
      label: '',
    }))
  })
  const second = page.locator('[data-edge=other] .edge-line')
  const move = await grab(page, 's2')
  await move(65, 0)
  const firstPath = await bent(line)
  const secondPath = await bent(second)
  expect(firstPath).not.toBe(secondPath)
  await page.mouse.up()
  await expect(line).toHaveAttribute('d', firstPath)
  await expect(second).toHaveAttribute('d', secondPath)
})
