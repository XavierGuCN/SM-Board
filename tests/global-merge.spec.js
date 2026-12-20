import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { blank } from '../src/model.js'

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' })
const dots = (page) => page.locator('.junction[data-target=s1] .junction-dot')
const click = (page, name) => page.getByRole('button', { name, exact: true }).click()

async function open(page, { fixed = false, count = 3 } = {}) {
  const texts = [0, 145, 290].map((y, i) => ({
    id: 'g' + i,
    text: 'fault_' + i,
    // Global boxes saved by early versions have no role.
    ...(i && { role: 'global' }),
    sourceIds: ['s' + (i + 2)],
    anchor: null,
    x: 470,
    y,
  }))
  const doc = {
    ...blank(),
    priorityMode: 'always',
    initial: 's1',
    states: [1, 2, 3, 4].map((i) => ({
      id: 's' + i,
      code: 'S' + i,
      name: 'STATE_' + i,
      x: 0,
      y: 145 * (i - 1),
      note: '',
      values: {},
    })),
    texts,
    transitions: texts.slice(0, count).map(({ id }, i) => ({
      id: 'e' + i,
      from: id,
      to: 's1',
      label: '',
      ...(fixed && { style: 'polyline', fromPort: 'left', toPort: 'right', toRatio: 0.5 }),
    })),
  }
  await page.addInitScript((doc) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
  }, doc)
  await page.goto('/')
  await expect(page.locator('.global-box')).toHaveCount(3)
}

async function checkMerge(page) {
  await expect(dots(page)).toHaveCount(2)
  await expect(page.locator('.junction-stem[stroke-dasharray]')).toHaveCount(2)
  await expect(page.locator('.junction-stem[marker-end]')).toHaveCount(1)
  await expect(page.locator('.edge-line[stroke-dasharray]:not([marker-end])')).toHaveCount(3)
  await expect(page.locator('.edge-priority')).toHaveText(['G1', 'G2', 'G3'])
  const geometry = await page.evaluate(() => {
    const all = (selector) => [...document.querySelectorAll(selector)]
    const dots = all('.junction-dot').map((c) => [c.cx.baseVal.value, c.cy.baseVal.value])
    const ends = (line) =>
      [0, line.getTotalLength()].map((distance) => {
        const { x, y } = line.getPointAtLength(distance)
        return [x, y]
      })
    const starts = all('.global-box').map((box) => {
      const { e, f } = box.transform.baseVal.getItem(0).matrix
      return [e, f + box.querySelector('.text-base').getBBox().height / 2]
    })
    const tap = ends(document.querySelector('.junction-stem:not([marker-end])'))
    const branches = all('[data-edge]').map((g) => {
      const label = g.querySelector('.edge-label').transform.baseVal.getItem(0).matrix
      return { path: ends(g.querySelector('.edge-line')), label: [label.e, label.f] }
    })
    return { dots, tap, branches, starts }
  })
  const [root, split] = geometry.dots
  expect(geometry.tap).toEqual([split, root])
  for (const [i, branch] of geometry.branches.entries()) {
    const [[x, y], end] = branch.path
    expect([x, y]).toEqual(geometry.starts[i])
    expect(end).toEqual(i ? split : root)
    expect(branch.label[0]).toBeGreaterThan(root[0])
    expect(branch.label[0]).toBeLessThan(x)
    expect(branch.label[1]).toBe(y)
  }
}

test('Automatic global arrivals share a dashed stem and a second tap in the diagram and SVG', async ({
  page,
}) => {
  await open(page)
  await checkMerge(page)
  await click(page, 'Export')
  const pending = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: /SVG/ }).click()
  await page.setContent(await readFile(await (await pending).path(), 'utf8'))
  await checkMerge(page)
})

test('Only the applicable global branch and its route to the target carry flow', async ({ page }) => {
  await open(page)
  await checkMerge(page)
  const paths = (selector) =>
    page.locator(selector).evaluateAll((lines) => lines.map((line) => line.getAttribute('d')).sort())
  for (const i of [0, 1, 2]) {
    await page.locator(`[data-state=s${i + 2}] .node-base`).click()
    const stems = i ? '.junction-stem' : '.junction-stem[marker-end]'
    expect(await paths('.edge-flow')).toEqual(await paths(`[data-edge=e${i}] .edge-line, ${stems}`))
  }
})

test('Global merges respect explicit port offsets and can be disabled and restored', async ({ page }) => {
  await open(page, { fixed: true })
  await checkMerge(page)
  await page.locator('[data-edge=e2] .edge-priority').click()
  const offset = page.getByLabel('End offset', { exact: true })
  await offset.fill('75')
  await expect(dots(page)).toHaveCount(1)
  await expect(page.locator('[data-edge=e2] .edge-line[marker-end]')).toHaveCount(1)
  await offset.fill('50')
  await checkMerge(page)
  await page.getByRole('checkbox', { name: 'Merge junction', exact: true }).uncheck()
  await expect(dots(page)).toHaveCount(0)
  await expect(page.locator('.edge-line[marker-end]')).toHaveCount(3)
  await click(page, 'Undo')
  await checkMerge(page)
})

test('Dragging a merge dot onto a global condition adds it as a source and keeps the state as target', async ({
  page,
}) => {
  await open(page, { count: 2 })
  await expect(dots(page)).toHaveCount(1)
  const a = await dots(page).boundingBox()
  const b = await page.locator('[data-text=g2] .text-base').boundingBox()
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 })
  await expect(page.locator('.mode-tip')).toContainText('G3')
  const preview = await page.locator('.branch-preview').getAttribute('d')
  await page.mouse.up()
  await checkMerge(page)
  await expect(page.locator('.edge-line').last()).toHaveAttribute('d', preview)
  await expect(page.getByLabel('Target state', { exact: true })).toHaveValue('s1')
  await expect(page.getByLabel('End side', { exact: true })).toHaveValue('right')
  await click(page, 'Undo')
  await expect(dots(page)).toHaveCount(1)
  await expect(page.locator('.edge-priority')).toHaveText(['G1', 'G2'])
})
