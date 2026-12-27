import { test, expect } from '@playwright/test'
import { fixture, seedCanvas } from './fixtures.js'

test.use({ viewport: { width: 1366, height: 800 } })

for (const stateColumns of [false, true]) {
  test(`拖动或按键排序状态${stateColumns ? '列' : '行'}，取消可恢复，保存保留输出值`, async ({ page }) => {
    await seedCanvas(page)
    await page.goto('/')
    const dialog = page.getByRole('dialog')
    const open = () => page.getByRole('button', { name: 'Output signals', exact: true }).click()
    const axis = dialog.getByRole('button', {
      name: stateColumns ? 'Signals in rows' : 'Signals in columns',
      exact: true,
    })
    const codes = dialog.locator('.sm-state')
    const names = dialog.locator('.sm-state-name')
    const head = dialog.locator(stateColumns ? 'thead' : 'tbody')
    const header = (id) => head.locator('th[data-order-id="' + id + '"]')
    const cell = dialog.getByRole('textbox', { name: 'STATE_2 · sig_2', exact: true })
    const original = fixture.states.map((s) => s.code)
    const originalNames = fixture.states.map((s) => s.name)
    await open()
    if (stateColumns) await axis.click()
    await expect(axis).toHaveAttribute('aria-pressed', 'true')
    await expect(codes).toHaveText(original)
    await cell.fill('111')
    await header('n2').dragTo(header('n0'), { targetPosition: { x: 16, y: 20 } })
    await expect(names).toHaveText(['STATE_2', 'STATE_0', 'STATE_1', ...originalNames.slice(3)])
    await expect(codes).toHaveText(original)
    await expect(cell).toHaveValue('111')
    const moved = dialog.locator('.sm-matrix tbody tr').nth(stateColumns ? 2 : 0)
    await expect(
      moved
        .locator('td')
        .nth(stateColumns ? 0 : 2)
        .getByRole('textbox'),
    ).toHaveValue('111')
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    await page.getByRole('button', { name: 'Discard changes' }).click()
    await open()
    await expect(axis).toHaveAttribute('aria-pressed', 'true')
    await expect(codes).toHaveText(original)
    await expect(names).toHaveText(originalNames)
    await expect(cell).toHaveValue("8'hA0")

    await header('n2').press(stateColumns ? 'Alt+ArrowRight' : 'Alt+ArrowDown')
    await expect(header('n2')).toBeFocused()
    await expect(names.nth(3)).toHaveText('STATE_2')
    await expect(header('n2').locator('.sm-state')).toHaveText('S3')
    const previous = stateColumns ? 'Alt+ArrowLeft' : 'Alt+ArrowUp'
    await header('n2').press(previous)
    await header('n2').press(previous)
    await cell.fill('143')
    await dialog.getByRole('button', { name: 'Save changes', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await page.reload()
    await open()
    await expect(axis).toHaveAttribute('aria-pressed', 'true')
    await expect(names).toHaveText(['STATE_0', 'STATE_2', 'STATE_1', ...originalNames.slice(3)])
    await expect(codes).toHaveText(original)
    await expect(cell).toHaveValue('143')
    await expect(dialog.getByRole('textbox', { name: 'STATE_1 · sig_2', exact: true })).toHaveValue('0')
  })
}
