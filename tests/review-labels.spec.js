import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { blank } from '../src/model.js'
import { placeLabels } from '../src/labels.js'

test.use({ viewport: { width: 1440, height: 900 } })

async function open(page, positions, transitions) {
  const doc = {
    ...blank(),
    initial: 'a',
    priorityMode: 'off',
    labelBackground: false,
    states: positions.map(([id, x, y], i) => ({
      id,
      code: 'S' + i,
      name: 'STATE_' + i,
      x,
      y,
      values: {},
      note: '',
      shape: 'rect',
    })),
    transitions,
  }
  await page.addInitScript(
    (doc) => localStorage.setItem('stateflow.editor.project.v1', JSON.stringify(doc)),
    doc,
  )
  await page.goto('/')
  await expect(page.locator('[data-edge=first] .edge-condition')).toBeVisible()
}

test('A short transition does not move its condition below the destination in the diagram or SVG', async ({
  page,
}) => {
  await open(
    page,
    [
      ['a', 0, 0],
      ['b', -7, 78],
      ['c', -7, 198],
    ],
    [
      { id: 'first', from: 'a', to: 'b', label: 'ready && enabled' },
      { id: 'second', from: 'b', to: 'c', label: '' },
    ],
  )
  const check = async () => {
    const [above, below] = await page.evaluate(() => {
      function bounds(selector) {
        const el = document.querySelector(selector)
        const { y, height } = el.getBBox()
        const top = el.parentNode.transform.baseVal.getItem(0).matrix.f + y
        return { top, bottom: top + height }
      }
      const label = bounds('[data-edge=first] .edge-bg')
      return [
        label.top - bounds('[data-state=a] .node-base').bottom,
        bounds('[data-state=b] .node-base').top - label.bottom,
      ]
    })
    expect(above).toBeGreaterThanOrEqual(12)
    expect(below).toBeGreaterThanOrEqual(12)
  }
  await check()
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: /SVG/ }).click()
  await page.setContent(await readFile(await (await download).path(), 'utf8'))
  await check()
})

test('A later crossing stroke cannot intercept any part of a transparent condition at different zoom levels', async ({
  page,
}) => {
  await open(
    page,
    [
      ['a', -380, 0],
      ['b', 380, 0],
      ['c', 0, -180],
      ['d', 0, 180],
    ],
    [
      { id: 'first', from: 'a', to: 'b', label: 'ready && enabled', fromPort: 'right', toPort: 'left' },
      { id: 'second', from: 'c', to: 'd', label: 'wait', fromPort: 'bottom', toPort: 'top', labelRatio: 0.2 },
    ],
  )
  const text = page.locator('[data-edge=first] .edge-condition')
  for (const zoom of [0.52, 1, 1.2]) {
    await text.evaluate((el, z) => {
      const { x, y, width, height } = el.getBoundingClientRect()
      el.dispatchEvent(
        new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          ctrlKey: true,
          clientX: x + width / 2,
          clientY: y + height / 2,
          deltaY: Math.log(el.getScreenCTM().a / z) / 0.00145,
        }),
      )
    }, zoom)
    await expect.poll(() => text.evaluate((el) => el.getScreenCTM().a)).toBeCloseTo(zoom, 2)
    for (const ratio of [0.1, 0.5, 0.9]) {
      const box = await text.boundingBox()
      await page.mouse.click(box.x + ratio * box.width, box.y + box.height / 2)
      await expect(page.locator('[data-edge=first] .edge-label.active')).toBeVisible()
      await expect(page.getByLabel('Source state', { exact: true })).toHaveValue('a')
      await expect(page.getByLabel('Target state', { exact: true })).toHaveValue('b')
      await page.keyboard.press('Escape')
    }
  }
})

test('A crowded return tries other positions on its private left leg before crossing a state', () => {
  const state = (id, x, y, w, h) => ({
    id,
    x,
    y,
    w,
    h,
    top: y - h / 2,
    bottom: y + h / 2,
    left: x - w / 2,
    right: x + w / 2,
  })
  const middle = state('m', 0, 0, 340, 340)
  const nodes = [
    state('a', 0, -400, 206, 400),
    middle,
    state('b', 0, 400, 340, 400),
    state('note', -650, 0, 178, 50),
  ]
  const line = (id, from, to, x, y, labelWidth, labelHeight) => ({
    id,
    from,
    to,
    mid: { x, y },
    labelWidth,
    labelHeight,
    points: [
      { x, y: y - 210 },
      { x, y: y + 210 },
    ],
    segments: [],
    handles: [],
  })
  for (const width of [270, 306]) {
    const priority = line('priority', 'note', 'm', -358, 0, 31, 24)
    priority.global = true
    const back = line('back', 'a', 'b', -200, 0, width, 42)
    placeLabels([priority, back], nodes, [], [])
    expect(back.mid.x + width / 2).toBeLessThan(middle.left)
    expect(back.wireMid.x).toBe(-200)
    expect(back.wireMid.y).toBe(back.mid.y)
    expect(Math.abs(back.mid.y)).toBeLessThan(120)
    expect(Math.abs(back.mid.y - priority.mid.y)).toBeGreaterThanOrEqual(33)
  }
})
