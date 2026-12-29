import { test, expect } from '@playwright/test'
import { fixture, seedCanvas } from './fixtures.js'
import fs from 'node:fs/promises'

test.use({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' })

test('切换主题后保留选择，图和信号表同时显示编号和名称', async ({ page }) => {
  await seedCanvas(page)
  await page.goto('/')
  const root = page.locator('html')
  await expect(root).toHaveAttribute('data-theme', 'light')
  const ids = fixture.states.map((s) => s.code)
  const names = fixture.states.map((s) => s.name)
  await expect(page.locator('.node .state-code')).toHaveText(ids)
  await expect(page.locator('.node .state-name')).toHaveText(names)
  await expect(page.locator('.nav-state .code')).toHaveText(ids)
  await expect(page.locator('.nav-state .state-list-name')).toHaveText(names)
  await expect(
    page.locator('.node svg,.signal-row svg:not(.lucide-check),.nav-state svg,.nav-state .dot'),
  ).toHaveCount(0)
  const switchTo = (label) => page.getByRole('button', { name: label + ' theme' }).click()
  await switchTo('Dark')
  await expect(page.locator('.workspace')).toHaveCSS('background-color', 'rgb(36, 36, 36)')
  await page.reload()
  await expect(root).toHaveAttribute('data-theme', 'dark')
  await page.getByRole('button', { name: 'Output signals' }).click()
  await expect(page.locator('.sm-matrix .sm-state')).toHaveText(ids)
  await expect(page.locator('.sm-matrix .sm-state-name')).toHaveText(names)
  await expect(page.locator('.sm-state svg,.sm-name svg')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await switchTo('Light')
  await expect(root).toHaveAttribute('data-theme', 'light')
  await expect(page.locator('.workspace')).toHaveCSS('background-color', 'rgb(248, 248, 248)')
})

test('旧项目自动补上编号，编辑编号按位置移动状态并保留名称', async ({ page }) => {
  const legacy = structuredClone(fixture)
  for (const s of legacy.states) {
    delete s.code
    s.color = '#a78bfa'
    s.icon = 'power'
  }
  legacy.states[0].name = 'WAIT'
  for (const sig of legacy.signals) sig.color = '#3ad2ba'
  await page.goto('/')
  await page.evaluate(
    (doc) => localStorage.setItem('stateflow.editor.project.v1', JSON.stringify(doc)),
    legacy,
  )
  await page.reload()
  const state = page.locator('[data-state=n0]')
  await expect(state.locator('.state-code')).toHaveText('S0')
  await expect(state.locator('.state-name')).toHaveText('WAIT')
  await state.click()
  const code = page.getByLabel('State ID', { exact: true })
  await expect(page.getByLabel('State name')).toHaveValue('WAIT')
  await code.fill('1')
  await code.press('Escape')
  await expect(code).toHaveValue('0')
  await code.fill('S7')
  await code.press('Enter')
  await expect(state.locator('.state-code')).toHaveText('S7')
  await page.reload()
  await expect(page.locator('.nav-state .state-list-name').last()).toHaveText('WAIT')
  await expect(state.locator('.state-code')).toHaveText('S7')
  await expect(state.locator('.state-name')).toHaveText('WAIT')
  await page.getByRole('button', { name: 'Dark theme' }).click()
  await page.getByRole('button', { name: 'Export' }).click()
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: /SVG/ }).click(),
  ])
  const svg = await fs.readFile(await file.path(), 'utf8')
  expect(svg).toContain('>S7</text>')
  expect(svg).toContain('>WAIT</text>')
  expect(svg).toContain('#242424')
  expect(svg).not.toMatch(/var\(--|#a78bfa|#3ad2ba/)
  await page.setContent(svg)
  await expect(state.locator('.state-code')).toHaveText('S7')
  await expect(state.locator('.state-name')).toHaveText('WAIT')
  await expect(page.locator('.lucide')).toHaveCount(1)
  await expect(page.locator('.global-box .lucide-globe')).toHaveCount(1)
})
