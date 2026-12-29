import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { blank } from '../src/model.js'

test.use({ viewport: { width: 1440, height: 900 } })

const button = (page, name) => page.getByRole('button', { name, exact: true }).click()
const bridge = (page) => page.locator('[data-edge=e2] .edge-condition')

async function open(page, pairs, horizontal = false, prepare) {
  // Four 50px cards with a 70px vertical gap. The horizontal variant uses
  // two columns with only 74px between the cards before adding the frames.
  const states = [0, 1, 2, 3].map((i) => ({
    id: 's' + (i + 1),
    code: 'S' + (i + 1),
    name: 'STATE_' + (i + 1),
    shape: 'rect',
    note: '',
    values: {},
    x: horizontal && i > 1 ? 280 : 0,
    y: (horizontal && i > 1 ? 3 - i : i) * 120,
  }))
  const doc = {
    ...blank(),
    initial: 's1',
    priorityMode: 'always',
    states,
    groups: pairs.map((ids, i) => ({ id: 'g' + i, name: 'Group ' + (i + 1), ids })),
    signals: [{ id: 'sig', name: 'out', width: 1, defaultValue: '0', description: '' }],
    transitions: [1, 2, 3].map((i) => ({ id: 'e' + i, from: 's' + i, to: 's' + (i + 1), label: '' })),
  }
  prepare?.(doc)
  await page.addInitScript((doc) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
  }, doc)
  await page.goto('/')
  await expect(bridge(page)).toHaveText('One Clock')
}

// Work in diagram coordinates, using the painted boxes for both the canvas
// and the standalone SVG. A label includes its priority and background.
function geometry(page) {
  return page.evaluate(() => {
    const box = (el) => {
      const { x, y, width, height } = el.getBBox()
      const { e, f } = el.parentNode.transform.baseVal.getItem(0).matrix
      return { left: e + x, top: f + y, right: e + x + width, bottom: f + y + height }
    }
    const read = (selector) => box(document.querySelector(selector))
    return {
      states: [1, 2, 3, 4].map((id) => read('[data-state=s' + id + '] .node-base')),
      labels: [1, 2, 3].map((id) => read('[data-edge=e' + id + '] .edge-bg')),
      groups: [...document.querySelectorAll('[data-group]')].map((g) => box(g.querySelector('rect'))),
    }
  })
}

function centered(a, label, b, horizontal = false) {
  const before = horizontal ? label.left - a.right : label.top - a.bottom
  const after = horizontal ? b.left - label.right : b.top - label.bottom
  expect(Math.min(before, after)).toBeGreaterThanOrEqual(12)
  // Allow for the arrowhead inset on a connection ending at an ungrouped card.
  expect(Math.abs(before - after)).toBeLessThanOrEqual(3)
}

function betweenGroups({ labels, groups }, horizontal = false) {
  const [a, b] = groups
  centered(a, labels[1], b, horizontal)
  for (const [g, label] of [
    [a, labels[0]],
    [b, labels[2]],
  ]) {
    expect(label.left).toBeGreaterThan(g.left)
    expect(label.right).toBeLessThan(g.right)
    expect(label.top).toBeGreaterThan(g.top)
    expect(label.bottom).toBeLessThan(g.bottom)
  }
  return horizontal ? b.left - a.right : b.top - a.bottom
}

const pair = [
  ['s1', 's2'],
  ['s3', 's4'],
]

test('Grouping a column opens room for One Clock and exports the same geometry', async ({ page }) => {
  await open(page, [])
  const { states } = await geometry(page)
  expect(states[2].top - states[1].bottom).toBe(70)
  for (const [a, b] of pair) {
    await page.locator('[data-state=' + a + '] .node-base').click()
    await page.locator('[data-state=' + b + '] .node-base').click({ modifiers: ['Control'] })
    await page.keyboard.press('Control+g')
  }
  await expect(page.locator('[data-group]')).toHaveCount(2)
  const grouped = await geometry(page)
  betweenGroups(grouped)
  expect(grouped.states[1].top - grouped.states[0].bottom).toBe(70)
  expect(grouped.states[3].top - grouped.states[2].bottom).toBe(70)
  await button(page, 'Export')
  const pending = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: /SVG/ }).click()
  await page.setContent(await readFile(await (await pending).path(), 'utf8'))
  expect(await geometry(page)).toEqual(grouped)
})

test('A multi-line condition expands the gap and clearing it restores the original spacing', async ({
  page,
}) => {
  await open(page, pair)
  const initial = await geometry(page)
  const base = betweenGroups(initial)
  await bridge(page).click()
  const field = page.locator('#edge-label')
  await field.fill('valid\n&& ready\n&& en\n&& !busy')
  const expanded = await geometry(page)
  const gap = betweenGroups(expanded)
  expect(gap).toBeGreaterThan(base)
  expect(expanded.labels[1].bottom - expanded.labels[1].top).toBeGreaterThan(70)
  await button(page, 'Back to display settings')
  await button(page, 'Select all')
  await expect(page.locator('svg.drawing .output')).toHaveCount(4)
  expect(betweenGroups(await geometry(page))).toBe(gap)
  await page.reload()
  await expect(page.locator('svg.drawing .output')).toHaveCount(4)
  expect(betweenGroups(await geometry(page))).toBe(gap)
  await button(page, 'Clear all')
  expect(await geometry(page)).toEqual(expanded)
  await bridge(page).click()
  await field.fill('')
  await expect(bridge(page)).toHaveText('One Clock')
  expect(await geometry(page)).toEqual(initial)
})

test('Incoming and outgoing conditions stay outside a single group', async ({ page }) => {
  await open(page, [['s2', 's3']])
  const { states, groups, labels } = await geometry(page)
  centered(states[0], labels[0], groups[0])
  centered(groups[0], labels[2], states[3])
})

test('Side-by-side groups reserve the actual width of the transition label', async ({ page }) => {
  await open(page, pair, true)
  const base = betweenGroups(await geometry(page), true)
  await bridge(page).click()
  await page.locator('#edge-label').fill('valid && ready && !busy')
  expect(betweenGroups(await geometry(page), true)).toBeGreaterThan(base)
})

for (const horizontal of [false, true]) {
  test(`A ${horizontal ? 'horizontal' : 'vertical'} fork leaves both conditions between the frames`, async ({
    page,
  }) => {
    await open(page, pair, horizontal, (doc) => {
      const offset = horizontal ? { x: 280, y: 240 } : { x: 370, y: 240 }
      doc.states.push({ ...doc.states[2], id: 's5', name: 'STATE_5', code: 'S5', ...offset })
      doc.groups[1] = { ...doc.groups[1], ids: ['s3', 's4', 's5'] }
      const ports = horizontal ? { fromPort: 'right', toPort: 'left' } : { fromPort: 'bottom', toPort: 'top' }
      Object.assign(doc.transitions[1], ports)
      doc.transitions.push({ id: 'e4', from: 's2', to: 's5', label: 'request\n&& ready', ...ports })
    })
    const layout = await geometry(page)
    betweenGroups(layout, horizontal)
    const label = await page.locator('[data-edge=e4] .edge-bg').evaluate((rect) => {
      const { width, height } = rect.getBBox()
      const { e, f } = rect.parentNode.transform.baseVal.getItem(0).matrix
      return { left: e - width / 2, right: e + width / 2, top: f - height / 2, bottom: f + height / 2 }
    })
    centered(layout.groups[0], label, layout.groups[1], horizontal)
    await expect(page.locator('.junction-dot')).toHaveCount(1)
    await expect(page.locator('[data-edge=e2] .label-leader, [data-edge=e4] .label-leader')).toHaveCount(0)
  })
}

test('Global labels follow the port inside a group and keep the exterior gap outside it', async ({
  page,
}) => {
  // Both boxes are pinned to the same state. One lives in the open area
  // between group members, while the other sits above the group title.
  const doc = {
    ...blank(),
    initial: 's0',
    priorityMode: 'always',
    states: [0, 1].map((i) => ({
      id: 's' + i,
      name: 'STATE_' + i,
      code: 'S' + i,
      x: 0,
      y: i * 460,
      values: {},
      note: '',
    })),
    groups: [{ id: 'group', name: 'Group', ids: ['s0', 's1'] }],
    texts: [
      {
        id: 'out',
        role: 'global',
        x: 0,
        y: -210,
        text: 'reset',
        anchor: { id: 's0', ax: 0, ay: -1, dx: 0, dy: -160 },
      },
      { id: 'in', role: 'global', x: 0, y: 130, text: '', anchor: { id: 's0', ax: 0, ay: 1, dx: 0, dy: 80 } },
      { id: 'free', role: 'global', x: 0, y: 330, text: 'error' },
    ],
    transitions: [
      { id: 'g1', from: 'out', to: 's0', label: '', fromPort: 'bottom', toPort: 'top' },
      { id: 'g2', from: 'in', to: 's0', label: '', fromPort: 'top', toPort: 'bottom' },
      { id: 'g3', from: 'free', to: 's1', label: '', fromPort: 'bottom', toPort: 'top' },
    ],
  }
  await page.addInitScript(
    (data) => localStorage.setItem('stateflow.editor.project.v1', JSON.stringify(data)),
    doc,
  )
  await page.goto('/')
  const check = async () => {
    const bounds = (selector) => page.locator(selector).first().boundingBox()
    await expect(page.locator('[data-edge=g2] .edge-priority')).toHaveText('G2')
    await expect(page.locator('[data-edge=g2] .edge-condition')).toHaveText('One Clock')
    for (const [id, above, below] of [
      ['g1', '[data-text=out] .text-base', '[data-group=group] rect'],
      ['g2', '[data-state=s0] .node-base', '[data-text=in] .text-base'],
      ['g3', '[data-text=free] .text-base', '[data-state=s1] .node-base'],
    ]) {
      const a = await bounds(above)
      const b = await bounds(below)
      const label = await bounds('[data-edge=' + id + '] .edge-bg')
      expect(label.x + label.width / 2).toBeCloseTo(b.x + b.width / 2, 1)
      expect(label.y + label.height / 2).toBeCloseTo((a.y + a.height + b.y) / 2, 1)
    }
    await expect(page.locator('.label-leader')).toHaveCount(0)
  }
  await check()
  await button(page, 'Export')
  const pending = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: /SVG/ }).click()
  await page.setContent(await readFile(await (await pending).path(), 'utf8'))
  await check()
})
