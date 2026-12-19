import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { seedCanvas } from './fixtures.js'

test.use({ viewport: { width: 1440, height: 900 } })
const card = (page, id) => page.locator(`svg.drawing [data-state="${id}"] .node-base`)
const arrows = (page) => page.locator('svg.drawing [data-quick-add]')
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('stateflow.editor.project.v1')))
const button = (page, name) => page.getByRole('button', { name, exact: true })

async function expectSides(page, id, expected) {
  await card(page, id).hover()
  await expect(arrows(page)).toHaveCount(expected.length)
  for (const side of expected) {
    await expect(page.locator(`[data-source="${id}"][data-quick-add="${side}"]`)).toBeVisible()
  }
}

async function add(page, id, side) {
  await card(page, id).hover()
  const arrow = page.locator(`[data-source="${id}"][data-quick-add="${side}"]`)
  await expect(arrow).toBeVisible()
  const { x, y, width, height } = await arrow.boundingBox()
  // Travel across the existing port and through the gap like a real mouse.
  await page.mouse.move(x + width / 2, y + height / 2, { steps: 12 })
  await expect(arrow).toBeVisible()
  await page.mouse.click(x + width / 2, y + height / 2)
}

for (const [side, name] of Object.entries({ top: '上', right: '右', bottom: '下', left: '左' })) {
  test(`悬停后点击向${name}箭头，在对应方向新增下一状态和转移`, async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem(
        'stateflow.editor.project.v1',
        JSON.stringify({
          name: '单状态项目',
          initial: 'start',
          transitions: [],
          states: [{ id: 'start', code: 'S0', name: 'IDLE', x: 0, y: 0, note: '', values: { en: '0' } }],
          signals: [{ id: 'en', name: 'enable', width: 1, description: '', defaultValue: '1' }],
        }),
      )
    })
    await page.goto('/')
    await expectSides(page, 'start', ['top', 'right', 'bottom', 'left'])
    await add(page, 'start', side)
    await expect(page.locator('svg.drawing [data-state]')).toHaveCount(2)
    await expect(page.locator('svg.drawing [data-edge]')).toHaveCount(1)
    const { states, transitions, initial } = await saved(page)
    const next = states[1]
    expect(initial).toBe('start')
    expect(next).toMatchObject({ code: 'S1', shape: 'rect', values: { en: '1' } })
    expect(transitions).toMatchObject([{ from: 'start', to: next.id }])
    const a = await card(page, 'start').boundingBox()
    const b = await card(page, next.id).boundingBox()
    const gap = {
      top: a.y - b.y - b.height,
      right: b.x - a.x - a.width,
      bottom: b.y - a.y - a.height,
      left: a.x - b.x - b.width,
    }
    expect(gap[side]).toBeGreaterThan(0)
    const opposite = { top: 'bottom', right: 'left', bottom: 'top', left: 'right' }
    const except = (occupied) => Object.keys(opposite).filter((port) => port !== occupied)
    await expectSides(page, 'start', except(side))
    await expectSides(page, next.id, except(opposite[side]))
  })
}

test('自环两端和全局跳转的偏移连接点占用对应方向，手动连线端口仍保留', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'stateflow.editor.project.v1',
      JSON.stringify({
        name: '占用四个方向',
        initial: 'start',
        states: [
          { id: 'start', name: 'IDLE', x: 0, y: 0, note: '', values: {} },
          { id: 'next', name: 'RUN', x: 440, y: 0, note: '', values: {} },
        ],
        signals: [],
        texts: [{ id: 'reset', role: 'global', x: 0, y: -220, text: 'reset' }],
        transitions: [
          { id: 'global', from: 'reset', to: 'start', label: '', toPort: 'top', toRatio: 0.2 },
          { id: 'go', from: 'start', to: 'next', label: 'go' },
          {
            id: 'loop',
            from: 'start',
            to: 'start',
            label: 'hold',
            fromPort: 'left',
            fromRatio: 0.3,
            toPort: 'bottom',
            toRatio: 0.8,
          },
        ],
      }),
    )
  })
  await page.goto('/')
  await expectSides(page, 'next', ['top', 'right', 'bottom'])
  await expectSides(page, 'start', [])
  await expect(page.locator('[data-port=start]')).toHaveCount(4)
  await page.locator('[data-edge=go] .edge-condition').click()
  await button(page, 'Delete transition').click()
  await expectSides(page, 'start', ['right'])
  await expectSides(page, 'next', ['top', 'right', 'bottom', 'left'])
  await button(page, 'Undo').click()
  await expectSides(page, 'next', ['top', 'right', 'bottom'])
  await expectSides(page, 'start', [])
})

test('已有下方状态时按列表顺序插入且不重叠，一步撤销和重做并刷新', async ({ page }) => {
  await seedCanvas(page)
  await page.goto('/')
  // Keep STATE_2 below STATE_1 but free STATE_1's bottom port for insertion.
  await page.locator('[data-edge=e1] .edge-condition').click()
  await button(page, 'Delete transition').click()
  await expectSides(page, 'n1', ['left', 'right', 'bottom'])
  const before = await saved(page)
  await add(page, 'n1', 'bottom')
  await expect(page.locator('svg.drawing [data-state]')).toHaveCount(before.states.length + 1)
  const after = await saved(page)
  const next = after.states[after.states.findIndex((s) => s.id === 'n1') + 1]
  const identities = (states) => states.map(({ id, code }) => [id, code])
  expect(after.states.filter((s) => s.id !== next.id).map((s) => s.id)).toEqual(before.states.map((s) => s.id))
  expect(next.code).toBe('S2')
  expect(after.states.map((s) => s.code)).toEqual(after.states.map((_, i) => 'S' + i))
  expect(new Set(after.states.map((s) => s.code)).size).toBe(after.states.length)
  expect(after.transitions).toContainEqual(expect.objectContaining({ from: 'n1', to: next.id }))
  expect(after.transitions.filter((t) => t.to !== next.id)).toEqual(before.transitions)
  const b = await card(page, next.id).boundingBox()
  for (const s of before.states) {
    const a = await card(page, s.id).boundingBox()
    expect(
      a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y,
    ).toBeTruthy()
  }
  await button(page, 'Undo').click()
  await expect(card(page, next.id)).toHaveCount(0)
  expect((await saved(page)).transitions).toEqual(before.transitions)
  await button(page, 'Redo').click()
  await expect(card(page, next.id)).toHaveCount(1)
  await page.reload()
  await expect(card(page, next.id)).toHaveCount(1)
  const restored = await saved(page)
  expect(identities(restored.states)).toEqual(identities(after.states))
  expect(restored.transitions).toEqual(after.transitions)
})

test('快速添加箭头仅在选择工具悬停状态时显示，不参与 SVG 导出', async ({ page }) => {
  await seedCanvas(page)
  await page.goto('/')
  const source = card(page, 'n1')
  await expectSides(page, 'n1', ['left', 'right'])
  await page.locator('[data-text=global0]').hover()
  await expect(arrows(page)).toHaveCount(0)
  for (const tool of ['Pan (H)', 'Add transition (T)', 'Add state (S)']) {
    await button(page, tool).click()
    await source.hover()
    await expect(arrows(page)).toHaveCount(0)
  }
  await button(page, 'Select (V)').click()
  await expectSides(page, 'n1', ['left', 'right'])
  await button(page, 'Export').press('Enter')
  const pending = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: /SVG/ }).press('Enter')
  const svg = await readFile(await (await pending).path(), 'utf8')
  expect(svg).toContain('STATE_1')
  expect(svg).not.toContain('data-quick-add')
})

test('初始状态只保留属性，画布和导出的图片都不自动画入口箭头', async ({ page }) => {
  await seedCanvas(page)
  await page.goto('/')
  const marker = page.locator('svg.drawing path[marker-end]:not(.edge-line)')
  await expect(card(page, 'n0')).toBeVisible()
  await expect(marker).toHaveCount(0)
  await card(page, 'n2').click()
  await page.getByRole('checkbox', { name: 'Initial state' }).click()
  await expect(page.locator('[data-state="n2"]')).toHaveAttribute('data-initial', 'true')
  await expect(marker).toHaveCount(0)
  await button(page, 'Export').click()
  const pending = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: /SVG/ }).click()
  const svg = await readFile(await (await pending).path(), 'utf8')
  const entries = await page.evaluate(
    (raw) =>
      new DOMParser().parseFromString(raw, 'image/svg+xml').querySelectorAll('path[marker-end]:not(.edge-line)')
        .length,
    svg,
  )
  expect(entries).toBe(0)
  expect(svg).toContain('global_cond')
})
