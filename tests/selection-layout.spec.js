import { expect, test } from '@playwright/test'
import { blank } from '../src/model.js'

test.use({ viewport: { width: 1500, height: 960 } })

async function open(page, grouped) {
  const doc = {
    ...blank(),
    initial: 's1',
    signals: [{ id: 'en', name: 'enable', width: 1, defaultValue: '0', description: '' }],
    visible: ['en'],
    states: [
      [50, 0],
      [-70, 210],
      [130, 480],
      [550, -100],
    ].map(([x, y], i) => ({
      id: 's' + (i + 1),
      code: 'S' + (i + 1),
      name: i === 1 ? 'STATE_WAIT_FOR_READY' : 'STATE_' + (i + 1),
      x,
      y,
      note: '',
      shape: 'rect',
      hiddenSignals: i === 1 ? [] : ['en'],
      values: {},
    })),
    transitions: [
      { id: 'one', from: 's1', to: 's2', label: 'go' },
      { id: 'many', from: 's2', to: 's3', label: 'ready\n&& valid\n&& !busy' },
    ],
    groups: grouped ? [{ id: 'flow', name: 'Flow', ids: ['s1', 's2', 's3'] }] : [],
  }
  await page.addInitScript((doc) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
  }, doc)
  await page.goto('/')
  await expect(page.locator('[data-state] .node-base')).toHaveCount(4)
}

// Use painted bounds in diagram pixels, independent of zoom, selection strokes and refitting.
function diagram(page) {
  return page.evaluate(() => {
    function box(selector) {
      const el = document.querySelector(selector)
      const { x, y, width, height } = el.getBBox()
      const { e, f } = el.parentNode.transform.baseVal.getItem(0).matrix
      const top = f + y
      return { x: e + x + width / 2, top, bottom: top + height, height }
    }
    const [a, b, c, other] = [1, 2, 3, 4].map((i) => box('[data-state=s' + i + '] .node-base'))
    return { a, b, c, other, label: box('[data-edge=many] .edge-bg') }
  })
}

function checkColumn({ a, b, c, label }, multiline) {
  expect([a.x, c.x]).toEqual([b.x, b.x])
  expect(b.height).toBeGreaterThan(a.height)
  expect(b.top - a.bottom).toBe(70)
  if (multiline) {
    expect(label.height).toBeGreaterThan(30)
    expect(label.top - b.bottom).toBe(20)
    expect(c.top - label.bottom).toBe(20)
  } else expect(c.top - b.bottom).toBe(70)
}

async function autoLayout(panel, role) {
  const action = panel.getByRole(role, { name: 'Auto layout', exact: true })
  await expect(action).toBeEnabled()
  const align = panel.getByRole('heading', { name: 'Align', exact: true })
  expect((await action.boundingBox()).y).toBeLessThan((await align.boundingBox()).y)
  await action.click()
}

test('Auto layout from the Ctrl-selection menu preserves the reference and undoes in one step', async ({
  page,
}) => {
  await open(page, false)
  const before = await diagram(page)
  const card = (i) => page.locator('[data-state=s' + i + '] .node-base')
  for (const i of [2, 1, 3]) await card(i).click({ modifiers: ['Control'] })
  await card(3).click({ button: 'right' })
  const menu = page.locator('.state-menu')
  await autoLayout(menu, 'menuitem')
  await expect(menu).toBeHidden()
  const after = await diagram(page)
  checkColumn(after, true)
  expect(after.b).toEqual(before.b)
  expect(after.other).toEqual(before.other)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  expect(await diagram(page)).toEqual(before)
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  expect(await diagram(page)).toEqual(after)
  await page.reload()
  expect(await diagram(page)).toEqual(after)
})

test('Two states can pack upwards from a bottom reference without accumulating space or undo steps', async ({
  page,
}) => {
  await open(page, false)
  const before = await diagram(page)
  const action = page.getByRole('button', { name: 'Auto layout', exact: true })
  const select = (i) => page.locator('[data-state=s' + i + '] .node-base').click({ modifiers: ['Control'] })
  await select(3)
  await expect(action).toHaveCount(0)
  await select(2)
  await action.click()
  const after = await diagram(page)
  expect(after.a).toEqual(before.a)
  expect(after.c).toEqual(before.c)
  expect(after.b.x).toBe(before.c.x)
  expect(after.label.top - after.b.bottom).toBe(20)
  expect(after.c.top - after.label.bottom).toBe(20)
  await action.click()
  expect(await diagram(page)).toEqual(after)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  expect(await diagram(page)).toEqual(before)
})

test('Group sidebar Auto layout keeps the top card and reflows when a condition grows or shrinks', async ({
  page,
}) => {
  await open(page, true)
  const before = await diagram(page)
  const group = page.locator('[data-group=flow] [data-field=name]')
  await group.click()
  await autoLayout(page.locator('.sidebar'), 'button')
  const after = await diagram(page)
  checkColumn(after, true)
  expect(after.a).toEqual(before.a)
  expect(after.other).toEqual(before.other)
  await page.locator('[data-edge=many] .edge-condition').click()
  const editor = page.locator('#edge-label')
  await editor.fill('ready\n&& valid\n&& !busy\n&& enable')
  const longer = await diagram(page)
  checkColumn(longer, true)
  expect(longer.label.height).toBeGreaterThan(after.label.height)
  await editor.fill('ready')
  const shorter = await diagram(page)
  checkColumn(shorter, false)
  expect(shorter.a).toEqual(before.a)
  expect(shorter.other).toEqual(before.other)
  await page.reload()
  await expect(group).toBeVisible()
  expect(await diagram(page)).toEqual(shorter)
})
