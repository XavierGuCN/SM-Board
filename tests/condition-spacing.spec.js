import { expect, test } from '@playwright/test'
import { blank } from '../src/model.js'

test.use({ viewport: { width: 1440, height: 900 } })

async function open(page, label, configure) {
  const doc = {
    ...blank(),
    verticalGap: 70,
    initial: 's1',
    states: [
      [0, 0],
      [0, 120],
      [0, 240],
      [340, 120],
    ].map(([x, y], i) => ({
      id: 's' + (i + 1),
      name: 'STATE_' + (i + 1),
      code: 'S' + (i + 1),
      shape: 'rect',
      values: {},
      note: '',
      x,
      y,
    })),
    signals: [{ id: 'data', name: 'data', width: 1, defaultValue: '0', description: '' }],
    transitions: [{ id: 't', from: 's1', to: 's2', label }],
  }
  configure?.(doc)
  await page.addInitScript((doc) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
  }, doc)
  await page.goto('/')
  await expect(page.locator('[data-edge=t] .edge-bg')).toBeAttached()
}

async function read(page) {
  return page.evaluate(() => {
    const bounds = (el) => {
      const { y, height } = el.getBBox()
      const top = el.parentNode.transform.baseVal.getItem(0).matrix.f + y
      return { top, bottom: top + height, height }
    }
    const states = [...document.querySelectorAll('[data-state] .node-base')].map(bounds)
    const [a, b, c, d] = states
    const rect = document.querySelector('[data-edge=t] .edge-bg')
    const label = rect && bounds(rect)
    return {
      states,
      gap: b.top - a.bottom,
      next: c.top - b.bottom,
      offset: d?.top - b.top,
      before: label && label.top - a.bottom,
      after: label && b.top - label.bottom,
      height: label?.height,
    }
  })
}

const button = (page, name) => page.getByRole('button', { name, exact: true }).click()
const edit = async (page, label) => {
  await page.locator('[data-edge=t] .edge-condition').click()
  await page.locator('#edge-label').fill(label)
}

test('Explicit condition lines reserve 20px on each side and move the whole row and its pinned notes', async ({
  page,
}) => {
  await open(page, 'ready', (doc) => {
    doc.texts = [
      {
        id: 'note',
        role: 'note',
        text: 'pin',
        x: 590,
        y: 120,
        anchor: { id: 's4', ax: 1, ay: 0, dx: 24, dy: 0 },
      },
    ]
  })
  const note = () => page.locator('[data-text=note]').evaluate((el) => el.transform.baseVal.getItem(0).matrix.f)
  const y = await note()
  const initial = await read(page)
  expect(initial.gap).toBe(70)
  await edit(page, 'valid\n&& ready\n&& !busy')
  const expanded = await read(page)
  expect(expanded).toMatchObject({ gap: 100, before: 20, after: 20, next: 70, offset: 0 })
  expect(await note()).toBe(y + 30)
  await page.locator('#edge-label').fill('x'.repeat(150))
  expect(await read(page)).toEqual(initial)
  await page.locator('#edge-label').fill('x'.repeat(55) + '\n&& a\n&& b\n&& c')
  const wrapped = await read(page)
  expect(wrapped.height).toBe(78)
  expect(wrapped).toMatchObject({ gap: wrapped.height + 40, before: 20, after: 20, next: 70, offset: 0 })
  await button(page, 'Back to display settings')
  const show = page.getByRole('switch', { name: 'Show conditions' })
  await show.click()
  expect((await read(page)).states).toEqual(initial.states)
  await show.click()
  expect(await read(page)).toEqual(wrapped)
  await button(page, 'Select all')
  expect(await read(page)).toMatchObject({ gap: wrapped.gap, next: 70, before: 20, after: 20, offset: 0 })
  await button(page, 'Clear all')
  await page.reload()
  expect(await read(page)).toEqual(wrapped)
  await edit(page, 'ready')
  expect(await read(page)).toEqual(initial)
})

test('Wrapping the outside S5 to S4 return condition leaves the forward gap unchanged', async ({ page }) => {
  await open(page, 'fault', (doc) => {
    doc.states.pop()
    Object.assign(doc.states[0], { code: 'S4', name: 'OFF_STATE' })
    Object.assign(doc.states[1], { code: 'S5', name: 'STANDBY' })
    Object.assign(doc.transitions[0], { from: 's2', to: 's1', fromPort: 'right', toPort: 'right' })
    doc.transitions.push({
      id: 'down',
      from: 's1',
      to: 's2',
      fromPort: 'bottom',
      toPort: 'top',
      label: 'en_in',
    })
  })
  const initial = await read(page)
  expect(initial.gap).toBe(70)
  await edit(page, 'uv_ot_fault\n&& efuse_done\n&& en_bb_assert_30us')
  const wrapped = await read(page)
  expect(wrapped).toMatchObject({ height: 60, states: initial.states })
  const box = await page.locator('[data-state=s1] .node-base').boundingBox()
  const label = await page.locator('[data-edge=t] .edge-bg').boundingBox()
  expect(label.x + label.width / 2).toBeGreaterThan(box.x + box.width)
  await button(page, 'Back to display settings')
  await page.reload()
  expect(await read(page)).toEqual(wrapped)
})

test('Auto layout counts only the condition between the states, in either direction', async ({ page }) => {
  await open(page, 'go\n&& ready\n&& valid', (doc) => {
    doc.verticalGap = 80
    doc.states = doc.states.slice(0, 3).map((state, i) => ({ ...state, y: i * 130 }))
    doc.transitions.push({
      id: 'back',
      from: 's2',
      to: 's1',
      route: 'left',
      label: 'stop\n|| fault\n|| timeout\n|| abort',
    })
  })
  expect(await read(page)).toMatchObject({ gap: 100, before: 20, after: 20 })
  for (const id of ['s1', 's2'])
    await page.locator(`[data-state=${id}] .node-base`).click({ modifiers: ['Control'] })
  await button(page, 'Auto layout')
  expect(await read(page)).toMatchObject({ gap: 100, before: 20, after: 20 })
  await edit(page, 'go')
  expect((await read(page)).gap).toBe(80)
  await page.locator('[data-edge=back] .edge-condition').click()
  const routing = page.getByLabel('Routing', { exact: true })
  await routing.selectOption('vertical')
  expect((await read(page)).gap).toBe(118)
  await routing.selectOption('right')
  expect((await read(page)).gap).toBe(80)
})

test('The automatic crossbar between staggered rows keeps both margins equal', async ({ page }) => {
  await open(page, 'a\nb\nc', (doc) => {
    doc.states[1].x = 72
  })
  expect(await read(page)).toMatchObject({ gap: 100, before: 20, after: 20 })
})

test('A horizontal state move and quick add preserve the underlying manual gap', async ({ page }) => {
  await open(page, 'a\nb\nc\nd')
  const state = page.locator('[data-state=s3] .node-base')
  const { x, y, width, height } = await state.boundingBox()
  await page.mouse.move(x + width / 2, y + height / 2)
  await page.mouse.down()
  await page.mouse.move(x + width / 2 + 40, y + height / 2, { steps: 5 })
  await page.mouse.up()
  expect(await read(page)).toMatchObject({ gap: 118, next: 70 })
  await state.hover()
  await page.locator('[data-source=s3][data-quick-add=bottom]').click()
  await expect(page.locator('[data-state]')).toHaveCount(5)
  await page.reload()
  const expanded = await read(page)
  expect(expanded.gap).toBe(118)
  expect(expanded.states[3].top - expanded.states[2].bottom).toBe(70)
  await edit(page, 'ready')
  const shrunk = await read(page)
  expect(shrunk).toMatchObject({ gap: 70, next: 70 })
  expect(shrunk.states[3].top - shrunk.states[2].bottom).toBe(70)
})

test('A fork reserves the tallest branch plus its shared stem, without stacking branch heights', async ({
  page,
}) => {
  await open(page, 'a\nb\nc', (doc) => {
    const ports = { fromPort: 'bottom', toPort: 'top' }
    Object.assign(doc.transitions[0], ports)
    doc.transitions.push({ id: 'other', from: 's1', to: 's4', label: 'a\nb', ...ports })
  })
  const { gap, before, after, offset, next } = await read(page)
  expect(gap).toBe(135)
  expect(offset).toBe(0)
  expect(before).toBeGreaterThanOrEqual(35 + 18)
  expect(after).toBeGreaterThanOrEqual(18)
  expect(next).toBe(70)
})

test('Manual whitespace remains a lower bound for conditions inside a group', async ({ page }) => {
  await open(page, 'ready', (doc) => {
    doc.states.slice(1).forEach((s) => (s.y += 40))
    doc.groups = [{ id: 'group', name: 'Group 1', ids: ['s1', 's2', 's3'] }]
  })
  await edit(page, 'one\ntwo')
  expect((await read(page)).gap).toBe(110)
  await page.locator('#edge-label').fill('one\ntwo\nthree\nfour')
  expect(await read(page)).toMatchObject({ gap: 118, before: 20, after: 20 })
  await page.locator('#edge-label').fill('')
  expect((await read(page)).gap).toBe(110)
})

test('Applying a new gap while a tall label is visible updates the baseline', async ({ page }) => {
  await open(page, 'a\nb\nc')
  expect((await read(page)).gap).toBe(100)
  const gap = page.getByRole('spinbutton', { name: 'Vertical gap', exact: true })
  await gap.fill('100')
  await gap.press('Enter')
  await edit(page, 'ready')
  expect(await read(page)).toMatchObject({ gap: 100, next: 100 })
  await button(page, 'Back to display settings')
  await gap.fill('52')
  await gap.press('Enter')
  expect(await read(page)).toMatchObject({ gap: 52, next: 52 })
  await edit(page, 'valid\n&& ready')
  expect(await read(page)).toMatchObject({ gap: 82, before: 20, after: 20, next: 52 })
  await page.locator('#edge-label').fill('ready')
  expect(await read(page)).toMatchObject({ gap: 52, next: 52 })
})
