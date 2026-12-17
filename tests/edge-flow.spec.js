import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { example } from '../src/model.js'

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' })

const state = (page, id) => page.locator(`svg.drawing [data-state="${id}"] .node-base`)
const edge = (page, id) => page.locator(`svg.drawing [data-edge="${id}"]`)
const project = (page) => page.evaluate(() => localStorage.getItem('stateflow.editor.project.v1'))

async function expectFlows(page, ids) {
  await expect(page.locator('svg.drawing path.edge-flow')).toHaveCount(ids.length)
  for (const id of ids) {
    const line = edge(page, id).locator('.edge-line')
    const flow = edge(page, id).locator('path.edge-flow')
    await expect(flow).toHaveAttribute('d', await line.getAttribute('d'))
    await expect(flow).toHaveCSS('pointer-events', 'none')
  }
}

test('仅显示所选状态的直接出线，多选合并、切换和取消均不修改项目', async ({ page }) => {
  await page.goto('/')
  await expect(state(page, 'run')).toBeVisible()
  await expect.poll(() => project(page)).not.toBeNull()
  const before = await project(page)
  await expectFlows(page, [])
  await state(page, 'run').click()
  await expectFlows(page, ['e3', 'e4', 'e5'])
  await state(page, 'pause').click({ modifiers: ['Shift'] })
  await expectFlows(page, ['e3', 'e4', 'e5', 'e6', 'e7'])
  // FAULT also receives a global transition and two ordinary transitions.
  await state(page, 'fault').click()
  await expectFlows(page, ['e10'])
  await page.keyboard.press('Escape')
  await expectFlows(page, [])
  expect(await project(page)).toBe(before)
})

test('红点沿直线、折线、曲线和自循环从起点向终点移动，选中连线后消失', async ({ page }) => {
  const doc = {
    ...example,
    transitions: [
      { id: 'turn', from: 'run', to: 'fault', route: 'vertical', style: 'polyline', label: 'error' },
      { id: 'arc', from: 'run', to: 'slow', style: 'curve', label: 'stop' },
      { id: 'line', from: 'run', to: 'pause', style: 'straight', label: 'pause' },
      { id: 'loop', from: 'run', to: 'run', route: 'below', label: 'wait' },
    ],
  }
  await page.addInitScript(
    (item) => localStorage.setItem('stateflow.editor.project.v1', JSON.stringify(item)),
    doc,
  )
  await page.goto('/')
  await state(page, 'run').click()
  await expectFlows(page, ['line', 'turn', 'arc', 'loop'])
  await expect(edge(page, 'arc').locator('.edge-flow')).toHaveAttribute('d', /C/)
  await expect(edge(page, 'turn').locator('.edge-flow')).toHaveAttribute('d', /L.+L/)
  // Sample two phases of the same iteration, avoiding wall-clock and loop-boundary races.
  const moving = await page.locator('svg.drawing path.edge-flow').evaluateAll((paths) =>
    paths.map((path) => {
      const animation = path.getAnimations()[0]
      if (!animation || animation.playState !== 'running') return false
      const { delay, duration, iterations } = animation.effect.getTiming()
      animation.pause()
      const offset = (phase) => {
        animation.currentTime = delay + phase * duration
        return parseFloat(getComputedStyle(path).strokeDashoffset)
      }
      return iterations === Infinity && offset(0.25) > offset(0.5)
    }),
  )
  expect(moving).toEqual([true, true, true, true])
  await edge(page, 'line').locator('.edge-condition').click()
  await expectFlows(page, [])
  await expect(page.getByLabel('转移条件', { exact: true })).toHaveValue('pause')
})

test('拖动已选状态时红点沿实时更新的出线路径移动，松开后继续显示', async ({ page }) => {
  await page.goto('/')
  const source = state(page, 'run')
  await source.click()
  await expectFlows(page, ['e3', 'e4', 'e5'])
  const box = await source.boundingBox()
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  const line = edge(page, 'e5').locator('.edge-line')
  const original = await line.getAttribute('d')
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x - 72, y + 32, { steps: 6 })
  await expect(line).not.toHaveAttribute('d', original)
  await expectFlows(page, ['e3', 'e4', 'e5'])
  await page.mouse.up()
  await expectFlows(page, ['e3', 'e4', 'e5'])
})

test('导出 SVG 时保留连线和标签，不带选中状态的动画', async ({ page }) => {
  await page.goto('/')
  await state(page, 'check').click()
  await expectFlows(page, ['e1', 'e2'])
  await page.getByRole('button', { name: '导出', exact: true }).click()
  const pending = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: /SVG/ }).click()
  const svg = await readFile(await (await pending).path(), 'utf8')
  expect(svg).toContain('edge-line')
  expect(svg).toContain('failed')
  expect(svg).not.toContain('edge-flow')
  await expectFlows(page, ['e1', 'e2'])
})

test('出线动画跟随减少动态效果设置，手动选择会记住且不会写入项目或撤销记录', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  const preference = page.getByRole('switch', { name: '出线动画' })
  await expect(preference).toHaveAttribute('aria-checked', 'false')
  // Read the bundled example through the same normalizer as later reloads.
  await page.reload()
  await expect(preference).toHaveAttribute('aria-checked', 'false')
  const original = await project(page)
  await state(page, 'idle').click()
  await expectFlows(page, [])
  await page.keyboard.press('Escape')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect(preference).toHaveAttribute('aria-checked', 'true')
  await preference.click()
  expect(await project(page)).toBe(original)
  await page.reload()
  await expect(preference).toHaveAttribute('aria-checked', 'false')
  await state(page, 'run').click()
  await expectFlows(page, [])
  await page.keyboard.press('Escape')
  await preference.click()
  await page.getByRole('button', { name: '夜间主题', exact: true }).click()
  await page.reload()
  await expect(preference).toHaveAttribute('aria-checked', 'true')
  await state(page, 'run').click()
  await expectFlows(page, ['e3', 'e4', 'e5'])
  await expect(page.getByRole('button', { name: '撤销', exact: true })).toBeDisabled()
  expect(await project(page)).toBe(original)
})
