import { test, expect } from '@playwright/test'
import { fixture } from './fixtures.js'

test.use({ viewport: { width: 1440, height: 900 } })

async function openCanvas(
  page,
  positions = [
    [0, 0],
    [850, 440],
    [320, 150],
    [320, 440],
  ],
  transitions = [],
) {
  const states = positions.map(([x, y], i) => ({
    ...fixture.states[i],
    x,
    y,
    name: i === 2 ? 'STATE_WAIT_FOR_READY' : fixture.states[i].name,
    shape: i === 2 ? 'rounded' : 'rect',
  }))
  await page.addInitScript(
    (doc) => {
      const key = 'stateflow.editor.project.v1'
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
    },
    { ...fixture, states, transitions, texts: [] },
  )
  await page.goto('/')
  await expect(page.locator('[data-state]')).toHaveCount(states.length)
}

async function toggle(page, ...ids) {
  for (const id of ids) await page.locator(`[data-state="${id}"]`).click({ modifiers: ['Control'] })
}

function boxes(page) {
  return page.locator('[data-state]').evaluateAll((nodes) =>
    Object.fromEntries(
      nodes.map((node) => {
        const { e: left, f: top } = node.transform.baseVal.getItem(0).matrix
        const { width, height } = node.querySelector('.node-base').getBBox()
        return [
          node.dataset.state,
          {
            left,
            center: left + width / 2,
            right: left + width,
            top,
            middle: top + height / 2,
            bottom: top + height,
          },
        ]
      }),
    ),
  )
}

for (const action of ['left', 'center', 'right', 'top', 'middle', 'bottom']) {
  test(`Ctrl 多选不同尺寸的状态，以先点选的状态为基准 Align ${action}`, async ({ page }) => {
    await openCanvas(page)
    const before = await boxes(page)
    await toggle(page, 'n2', 'n1', 'n0')
    await expect(page.locator('.node.active')).toHaveCount(3)
    await page.getByRole('button', { name: 'Align ' + action, exact: true }).click()
    const after = await boxes(page)
    expect(after.n2).toEqual(before.n2)
    expect(after.n3).toEqual(before.n3)
    for (const id of ['n0', 'n1']) expect(after[id][action]).toBeCloseTo(before.n2[action])
    // Column alignment puts n1 directly on the unselected n3 unless it slides out of the way.
    if (['left', 'center', 'right'].includes(action)) {
      expect(after.n1.bottom <= after.n3.top || after.n1.top >= after.n3.bottom).toBe(true)
    }
  })
}

test('同一行转为一列时基准不动，其他状态保持次序并为航点预留空间', async ({ page }) => {
  await openCanvas(
    page,
    [
      [0, 0],
      [850, 0],
      [320, 0],
    ],
    ['n1', 'n2'].map((to) => ({ id: 'e' + to, from: 'n0', fromPort: 'bottom', to, label: '' })),
  )
  const before = await boxes(page)
  await toggle(page, 'n1', 'n2', 'n0')
  await page.getByRole('button', { name: 'Align center', exact: true }).click()
  const after = await boxes(page)
  expect(after.n1).toEqual(before.n1)
  expect(after.n0.center).toBe(after.n1.center)
  expect(after.n2.center).toBe(after.n1.center)
  expect(after.n2.top - after.n0.bottom).toBeGreaterThan(fixture.verticalGap)
  expect(after.n2.bottom).toBeLessThan(after.n1.top)
})

test('Ctrl 取消第一个状态后，按点选顺序使用下一个基准', async ({ page }) => {
  await openCanvas(page)
  const before = await boxes(page)
  await toggle(page, 'n2', 'n1', 'n0', 'n2')
  await expect(page.locator('.node.active')).toHaveCount(2)
  await page.getByRole('button', { name: 'Align left', exact: true }).click()
  const after = await boxes(page)
  expect(after.n1).toEqual(before.n1)
  expect(after.n2).toEqual(before.n2)
  expect(after.n0.left).toBe(before.n1.left)
})

test('Ctrl 多选后等距分布仍固定两端，允许中间的基准状态移动', async ({ page }) => {
  await openCanvas(page)
  const before = await boxes(page)
  await toggle(page, 'n2', 'n1', 'n0')
  await page.getByRole('button', { name: 'Distribute horizontally', exact: true }).click()
  const after = await boxes(page)
  expect(after.n0).toEqual(before.n0)
  expect(after.n1).toEqual(before.n1)
  expect(after.n2.center).not.toBe(before.n2.center)
  expect(after.n2.left - after.n0.right).toBeCloseTo(after.n1.left - after.n2.right)
})
