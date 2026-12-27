import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { fixture, seedCanvas } from './fixtures.js'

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

test('显示所选状态的普通和共享出线，多选合并、切换和取消均不修改项目', async ({ page }) => {
  await seedCanvas(page)
  await page.goto('/')
  await expect(state(page, 'n3')).toBeVisible()
  await expect.poll(() => project(page)).not.toBeNull()
  const before = await project(page)
  await expectFlows(page, [])
  await state(page, 'n3').click()
  await expectFlows(page, ['e3', 'e4', 'e10'])
  await state(page, 'n5').click({ modifiers: ['Shift'] })
  await expectFlows(page, ['e3', 'e4', 'e6', 'e7', 'e10'])
  // The global rule holds STATE_7. The two incoming local transitions do not apply.
  await state(page, 'n7').click()
  await expectFlows(page, ['e9', 'e10'])
  await page.keyboard.press('Escape')
  await expectFlows(page, [])
  expect(await project(page)).toBe(before)
})

test('红点沿直线、折线、曲线和自循环从起点向终点移动，选中连线后消失', async ({ page }) => {
  const doc = {
    ...fixture,
    transitions: [
      { id: 'turn', from: 'n3', to: 'n1', route: 'vertical', style: 'polyline', label: 'error' },
      { id: 'arc', from: 'n3', to: 'n5', style: 'curve', label: 'skip' },
      { id: 'line', from: 'n3', to: 'n4', style: 'straight', label: 'next' },
      { id: 'loop', from: 'n3', to: 'n3', route: 'below', label: 'wait' },
    ],
  }
  await page.addInitScript(
    (item) => localStorage.setItem('stateflow.editor.project.v1', JSON.stringify(item)),
    doc,
  )
  await page.goto('/')
  await state(page, 'n3').click()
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
  await expect(page.getByLabel('Transition condition', { exact: true })).toHaveValue('next')
})

test('拖动已选状态时红点沿实时更新的出线路径移动，松开后继续显示', async ({ page }) => {
  await seedCanvas(page)
  await page.goto('/')
  const source = state(page, 'n3')
  await source.click()
  await expectFlows(page, ['e3', 'e4', 'e10'])
  const box = await source.boundingBox()
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  const line = edge(page, 'e4').locator('.edge-line')
  const original = await line.getAttribute('d')
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x - 72, y + 32, { steps: 6 })
  await expect(line).not.toHaveAttribute('d', original)
  await expectFlows(page, ['e3', 'e4', 'e10'])
  await page.mouse.up()
  await expectFlows(page, ['e3', 'e4', 'e10'])
})

test('导出 SVG 时保留连线和标签，不带选中状态的动画', async ({ page }) => {
  await seedCanvas(page)
  await page.goto('/')
  await state(page, 'n5').click()
  await expectFlows(page, ['e6', 'e7', 'e10'])
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const pending = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: /SVG/ }).click()
  const svg = await readFile(await (await pending).path(), 'utf8')
  expect(svg).toContain('edge-line')
  expect(svg).toContain('cond_6')
  expect(svg).not.toContain('edge-flow')
  await expectFlows(page, ['e6', 'e7', 'e10'])
})

test('出线动画跟随减少动态效果设置，手动选择会记住且不会写入项目或撤销记录', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await seedCanvas(page)
  await page.goto('/')
  const preference = page.getByRole('switch', { name: 'Flow animation' })
  await expect(preference).toHaveAttribute('aria-checked', 'false')
  await page.reload()
  await expect(preference).toHaveAttribute('aria-checked', 'false')
  const original = await project(page)
  await state(page, 'n0').click()
  await expectFlows(page, [])
  await page.keyboard.press('Escape')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect(preference).toHaveAttribute('aria-checked', 'true')
  await preference.click()
  expect(await project(page)).toBe(original)
  await page.reload()
  await expect(preference).toHaveAttribute('aria-checked', 'false')
  await state(page, 'n3').click()
  await expectFlows(page, [])
  await page.keyboard.press('Escape')
  await preference.click()
  await page.getByRole('button', { name: 'Dark theme', exact: true }).click()
  await page.reload()
  await expect(preference).toHaveAttribute('aria-checked', 'true')
  await state(page, 'n3').click()
  await expectFlows(page, ['e3', 'e4', 'e10'])
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled()
  expect(await project(page)).toBe(original)
})
