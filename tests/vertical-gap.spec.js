import { test, expect } from '@playwright/test'
import { seedCanvas } from './fixtures.js'

test.use({ viewport: { width: 1440, height: 900 } })
const field = (page) => page.getByRole('spinbutton', { name: 'Vertical gap', exact: true })
const click = (page, name) => page.getByRole('button', { name, exact: true }).click()
const cards = (page) => page.locator('svg.drawing [data-state]')
const state = (id, x, y) => ({ id, name: id, x, y, note: '', values: {} })

async function openProject(page, states, texts = []) {
  await page.addInitScript(
    (doc) => {
      const key = 'stateflow.editor.project.v1'
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
    },
    { name: '按块调整间距', states, texts, initial: states[0].id, signals: [], transitions: [] },
  )
  await page.goto('/')
  await expect(cards(page)).toHaveCount(states.length)
}

// Read frame edges in diagram pixels, independently of zoom and viewport.
async function frames(page) {
  return page.locator('svg.drawing [data-state], svg.drawing [data-text]').evaluateAll((items) =>
    Object.fromEntries(
      items.map((item) => {
        const { e: left, f: top } = item.transform.baseVal.getItem(0).matrix
        const { height } = item.querySelector('.node-base,.note-base,.text-base').getBBox()
        return [item.dataset.state || item.dataset.text, { left, top, bottom: top + height }]
      }),
    ),
  )
}

test('多列状态按状态框边缘预留 70 px，展开信号保持同一间距', async ({ page }) => {
  await seedCanvas(page)
  await page.goto('/')
  await expect(field(page)).toHaveValue('70')
  const checkSpacing = async () => {
    const { n0, n1, n2, n7, n6, n3 } = await frames(page)
    expect([n1.top - n0.bottom, n2.top - n1.bottom, n6.top - n7.bottom, n3.top - n6.bottom]).toEqual([
      70, 70, 70, 70,
    ])
  }
  await checkSpacing()
  await click(page, 'Select all')
  await expect(page.locator('svg.drawing [data-state=n0] .output')).toHaveCount(8)
  await checkSpacing()
})

test('旧项目保留手排间距，一键调整按块移动多列与锚定文本，支持撤销和重做', async ({ page }) => {
  await openProject(
    page,
    [state('A', 0, 0), state('B', 0, 140), state('C', 0, 355), state('D', 370, 148), state('E', 370, 362)],
    [
      {
        id: 'caption',
        role: 'note',
        x: 640,
        y: 148,
        text: '锚定',
        anchor: { id: 'D', ax: 1, ay: 0, dx: 50, dy: 0 },
      },
      { id: 'free', role: 'note', x: 640, y: 362, text: '自由', anchor: null },
    ],
  )
  const before = await frames(page)
  await expect(field(page)).toHaveValue('70')
  expect(before.B.top - before.A.bottom).toBe(90)
  expect(before.C.top - before.D.bottom).toBe(157)
  // Even if the default value didn't change, "apply" must respace existing rows.
  await click(page, 'Apply')
  const after = await frames(page)
  expect(after.A).toEqual(before.A)
  expect(after.B.top - after.A.bottom).toBe(70)
  expect(after.C.top - after.D.bottom).toBe(70)
  expect(after.D.top - after.B.top).toBe(8)
  expect(after.E.top - after.C.top).toBe(7)
  for (const id in before) expect(after[id].left).toBe(before[id].left)
  expect(after.caption.top - before.caption.top).toBe(after.D.top - before.D.top)
  expect(after.free).toEqual(before.free)
  await click(page, 'Undo')
  expect(await frames(page)).toEqual(before)
  await click(page, 'Redo')
  expect(await frames(page)).toEqual(after)
})

test('向下快速添加默认间距为 70 px，自定义数值刷新后用于向上快速添加和纵向布局', async ({ page }) => {
  await openProject(page, [{ ...state('A', 0, 0), shape: 'rounded', note: '等待启动' }])
  const add = async (side, count) => {
    await page.locator('svg.drawing [data-state=A] .node-base').hover()
    await page.locator(`[data-source=A][data-quick-add="${side}"]`).click()
    await expect(cards(page)).toHaveCount(count)
  }
  const gaps = async () => {
    const rows = Object.values(await frames(page)).sort((a, b) => a.top - b.top)
    return rows.slice(1).map((row, i) => row.top - rows[i].bottom)
  }
  await add('bottom', 2)
  await expect(cards(page).first()).toHaveAttribute('data-shape', 'rounded')
  await expect(cards(page).last()).toHaveAttribute('data-shape', 'rect')
  expect(await gaps()).toEqual([70])
  await click(page, 'Back to display settings')
  await field(page).fill('116')
  await field(page).press('Enter')
  expect(await gaps()).toEqual([116])
  await click(page, 'Undo')
  await expect(field(page)).toHaveValue('70')
  expect(await gaps()).toEqual([70])
  await click(page, 'Redo')
  await expect(field(page)).toHaveValue('116')
  await page.reload()
  await expect(field(page)).toHaveValue('116')
  expect(await gaps()).toEqual([116])
  await add('top', 3)
  expect(await gaps()).toEqual([116, 116])
  await click(page, 'Vertical layout')
  expect(await gaps()).toEqual([116, 116])
})
