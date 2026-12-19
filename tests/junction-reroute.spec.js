import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { blank } from '../src/model.js'

test.use({ viewport: { width: 1720, height: 920 } })
const click = (page, name) => page.getByRole('button', { name, exact: true }).click()

async function openReturn(page) {
  const doc = blank()
  doc.priorityMode = 'always'
  doc.initial = 's1'
  doc.states = [
    [692, 0],
    [692, 120],
    [692, 276],
    [346, 276],
    [346, 396],
    [0, 396],
  ].map(([x, y], i) => ({
    id: 's' + (i + 1),
    code: 'S' + (i + 1),
    name: 'STATE_' + (i + 1),
    shape: 'rect',
    note: '',
    values: {},
    x,
    y,
  }))
  doc.states[0].incomingJunctions = [{ side: 'left', ratio: 0.5, dx: -459, dy: 0 }]
  doc.transitions = [
    { id: 'e45', from: 's4', to: 's5', fromPort: 'bottom', toPort: 'top', label: '' },
    { id: 'e56', from: 's5', to: 's6', fromPort: 'left', toPort: 'right', label: '' },
    // This unrelated line crosses the moved leg near the P1 label.
    {
      id: 'e34',
      from: 's3',
      to: 's4',
      fromPort: 'top',
      fromRatio: 0.08,
      toPort: 'top',
      label: '',
      style: 'polyline',
      tracks: { first: 'v', offsets: [-70] },
    },
    { id: 'e41', from: 's4', to: 's1', fromPort: 'left', toPort: 'left', label: '' },
    {
      id: 'e61',
      from: 's6',
      to: 's1',
      fromPort: 'top',
      toPort: 'left',
      label: '',
    },
  ]
  await page.addInitScript((project) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(project))
  }, doc)
  await page.goto('/')
}

// Measure actual painted paths, including during a pointer drag. Each private
// leg must stop at the T. Retracing the stem would increase its length.
async function checkReturn(page, moved) {
  await expect(page.locator('.junction-dot')).toHaveCount(1)
  await expect(page.locator('.junction-stem')).toHaveCount(1)
  const { dot, stem, s4, s6 } = await page.evaluate(() => {
    const circle = document.querySelector('.junction-dot')
    function inspect(selector) {
      const path = document.querySelector(selector)
      const length = path.getTotalLength()
      const point = (d) => {
        const { x, y } = path.getPointAtLength(d)
        return [x, y]
      }
      return {
        start: point(0),
        end: point(length),
        length,
        corner: point(113 + 276),
        shaft: point(length - 90),
        arrow: path.hasAttribute('marker-end'),
      }
    }
    return {
      dot: [circle.cx.baseVal.value, circle.cy.baseVal.value],
      stem: inspect('.junction-stem'),
      s4: inspect('[data-edge=e41] .edge-line'),
      s6: inspect('[data-edge=e61] .edge-line'),
    }
  })
  const [x, y] = dot
  expect(y).toBe(0)
  expect(Math.abs(x - (moved ? 510 : 130))).toBeLessThan(2)
  expect(stem.start).toEqual(dot)
  expect(stem.end).toEqual([586, 0])
  expect(stem.arrow).toBe(true)
  expect(stem.length).toBeCloseTo(586 - x)
  expect(s4.start).toEqual([243, 276])
  expect(s4.corner).toEqual([130, 0])
  expect(s4.length).toBeCloseTo(113 + 276 + x - 130)
  expect(s6.start).toEqual([0, 371])
  expect(s6.length).toBeCloseTo(371 + x)
  if (moved) {
    expect(s6.shaft[0]).toBeCloseTo(x)
    expect(s6.shaft[1]).toBeCloseTo(90)
    const clearance = await page.locator('[data-edge=e61] .edge-bg').evaluate((label) => {
      const line = document.querySelector('[data-edge=e34] .edge-line')
      const { f } = label.parentNode.transform.baseVal.getItem(0).matrix
      return Math.abs(f - line.getBBox().y) - label.getBBox().height / 2
    })
    expect(clearance).toBeGreaterThanOrEqual(8)
  }
  for (const leg of [s4, s6]) {
    expect(leg.end).toEqual(dot)
    expect(leg.arrow).toBe(false)
  }
  await expect(page.locator('[data-edge=e41] .edge-priority')).toHaveText('P2')
  await expect(page.locator('[data-edge=e61] .edge-priority')).toHaveText('P1')
}

test('Dragging the S6 return across the merge moves the dot to the new T and leaves the S4 bend intact', async ({
  page,
}) => {
  await openReturn(page)
  await checkReturn(page, false)
  const [a, b] = await page.locator('[data-edge=e61] .edge-line').evaluate((line) =>
    [0, 510].map((x) => {
      const p = new DOMPoint(x, 90).matrixTransform(line.getScreenCTM())
      return [p.x, p.y]
    }),
  )
  await page.mouse.move(...a)
  await page.mouse.down()
  await page.mouse.move(...b, { steps: 10 })
  await checkReturn(page, true)
  await page.mouse.up()
  await checkReturn(page, true)
  await click(page, 'Undo')
  await checkReturn(page, false)
  await click(page, 'Redo')
  await checkReturn(page, true)
  await page.reload()
  await checkReturn(page, true)
  await page.locator('[data-edge=e61] .edge-priority').click()
  await expect(page.getByLabel('Source state', { exact: true })).toHaveValue('s6')
  await page.keyboard.press('Escape')
  await click(page, 'Export')
  const pending = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: /SVG/ }).click()
  await page.setContent(await readFile(await (await pending).path(), 'utf8'))
  await checkReturn(page, true)
})

test('A second drag slides on the same stem in either direction, without leaving a short jog', async ({
  page,
}) => {
  await openReturn(page)
  const leg = page.locator('[data-edge=e61] .edge-line')
  const offset = page.getByLabel('Merge junction X offset', { exact: true })
  const dot = page.locator('.junction-dot')
  const drag = async (from, to) => {
    const [start, end] = await leg.evaluate(
      (line, xs) =>
        xs.map((x) => {
          const p = new DOMPoint(x, 90).matrixTransform(line.getScreenCTM())
          return [p.x, p.y]
        }),
      [from, to],
    )
    await page.mouse.move(...start)
    await page.mouse.down()
    await page.mouse.move(...end, { steps: 6 })
    await page.mouse.up()
    const x = Number(await dot.getAttribute('cx'))
    expect(Math.abs(x - Math.max(130, to))).toBeLessThan(2)
    expect(Number(await offset.inputValue())).toBeCloseTo(x - 589, 2)
    return x
  }
  const first = await drag(0, 510)
  const second = await drag(first, 410)
  expect((await leg.getAttribute('d')).split(' L')).toHaveLength(4)
  await cardFlow(page)
  await drag(second, 55)
  expect((await leg.getAttribute('d')).split(' L')).toHaveLength(5)
  await click(page, 'Reset path')
  await checkReturn(page, false)
})

async function cardFlow(page) {
  await page.locator('[data-state=s6] .node-base').click()
  const paths = (selector) =>
    page.locator(selector).evaluateAll((els) => els.map((el) => el.getAttribute('d')).sort())
  expect(await paths('.edge-flow')).toEqual(await paths('[data-edge=e61] .edge-line, .junction-stem'))
}
