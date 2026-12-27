import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { fixture, seedCanvas } from './fixtures.js'

const button = (page, name) => page.getByRole('button', { name, exact: true })
const title = 'Generate FSM code'

test('FSM code preview, clipboard and .sv file agree without editing the project', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await seedCanvas(page)
  await page.goto('/')
  const project = () => page.evaluate(() => localStorage.getItem('stateflow.editor.project.v1'))
  await expect(button(page, title)).toBeVisible()
  const before = await project()
  await button(page, title).click()
  const dialog = page.getByRole('dialog', { name: title })
  const preview = dialog.locator('pre')
  await expect(preview).toContainText('cur_state <= nxt_state;')
  await expect(preview).toContainText('else if (global_cond)')
  await expect(preview).toContainText('if (cond_0)')
  await expect(preview.locator('.sv-statement').first()).toHaveText('always')
  await expect(preview.locator('.sv-comment').first()).toHaveCSS('color', 'rgb(135, 206, 235)')
  await button(dialog, 'Part 2').click()
  await expect(preview.getByText(/FSM Part 2/)).toBeInViewport()
  await dialog.getByLabel('Current state').fill('nxt_state')
  await expect(dialog.getByRole('alert')).toContainText('already in use')
  await expect(button(dialog, 'Download .sv')).toBeDisabled()
  await dialog.getByLabel('Current state').fill('state_q')
  await dialog.getByLabel('Next state').fill('state_d')
  await dialog.getByLabel('Clock').fill('clk')
  await dialog.getByLabel('Reset (active low)').fill('rst_n')
  const code = await preview.textContent()
  expect(code).toContain('always @(posedge clk or negedge rst_n)')
  expect(code).toContain('state_q <= state_d;')
  expect(code).toContain('case (state_q)')
  expect(code).toContain('FSM Part 3')
  await button(dialog, 'Copy code').click()
  await expect(button(dialog, 'Copied')).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(code)
  const pending = page.waitForEvent('download')
  await button(dialog, 'Download .sv').click()
  const file = await pending
  expect(file.suggestedFilename()).toMatch(/\.sv$/)
  expect(await readFile(await file.path(), 'utf8')).toBe(code)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  expect(await project()).toBe(before)
})

test('FSM code preserves multiline text as text in the narrow-screen Export menu', async ({ page }) => {
  const expression = 'valid &&\n    ready /* <img src=x> */'
  const doc = structuredClone(fixture)
  doc.transitions[0].label = expression
  await page.addInitScript(
    (data) => localStorage.setItem('stateflow.editor.project.v1', JSON.stringify(data)),
    doc,
  )
  await page.setViewportSize({ width: 350, height: 700 })
  await page.goto('/')
  await button(page, 'Export').click()
  await page.getByRole('menuitem', { name: /Generate FSM code/ }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.locator('pre')).toBeVisible()
  expect(await dialog.locator('pre').textContent()).toContain('if (' + expression + ')')
  await expect(dialog.locator('img')).toHaveCount(0)
  await expect(button(dialog, 'Download .sv')).toBeInViewport({ ratio: 1 })
  await button(dialog, 'Close').click()
  await expect(dialog).toHaveCount(0)
})

test('FSM code on a blank project explains how to start', async ({ page }) => {
  await page.goto('/')
  await button(page, title).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('alert')).toContainText('Add a state')
  await expect(button(dialog, 'Copy code')).toBeDisabled()
  await expect(button(dialog, 'Download .sv')).toBeDisabled()
})
