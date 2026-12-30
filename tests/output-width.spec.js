import { expect, test } from '@playwright/test'
import { blank } from '../src/model.js'
import { fixture } from './fixtures.js'

test.use({ viewport: { width: 1536, height: 940 } })
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const width = (node) => node.evaluate((el) => el.offsetWidth)
const overflows = (node) => node.evaluate((el) => el.scrollWidth > el.clientWidth + 1)
const single = {
  ...blank('Single output'),
  states: [{ ...fixture.states[0], values: { sig_0: '1' } }],
  initial: 'n0',
  signals: [fixture.signals[0]],
  visible: ['sig_0'],
}

async function openTable(page, shared, project) {
  if (shared) {
    // Render the real viewer with an in-memory snapshot, including on static test servers.
    const id = 'a'.repeat(22)
    await page.route('**/s/' + id, async (route) => route.fulfill({ response: await page.request.get('/') }))
    await page.route('**/api/shares/' + id, (route) =>
      route.fulfill({ json: project, headers: { 'X-Share-Expires': String(Date.now() + 600000) } }),
    )
    await page.goto('/s/' + id)
    await expect(page.getByText('View only', { exact: true })).toBeVisible()
  } else {
    await page.addInitScript(
      (doc) => localStorage.setItem('stateflow.editor.project.v1', JSON.stringify(doc)),
      project,
    )
    await page.goto('/')
  }
  await button(page, 'Output signals').click()
  return page.getByRole('dialog', { name: 'Output signals' })
}

for (const shared of [false, true]) {
  const mode = shared ? 'shared viewer' : 'editor'
  test('One output fits its contents in both orientations in the ' + mode, async ({ page }) => {
    const dialog = await openTable(page, shared, single)
    const table = dialog.locator('.sm-matrix')
    const value = table.locator('td').first()
    for (const axis of ['Signals in columns', 'Signals in rows']) {
      await button(dialog, axis).click()
      await expect(value.locator('.output-action')).toHaveText('(set)')
      expect(await width(value)).toBeLessThan(180)
      expect(await width(table)).toBeLessThan(400)
      expect(await width(dialog)).toBeLessThan(650)
      expect(await overflows(dialog.locator('.sm-scroll'))).toBe(false)
    }
    if (shared) {
      await expect(value).toHaveText('(set) 1')
      await expect(table.locator('textarea')).toHaveCount(0)
    } else {
      const oldWidth = await width(value)
      await value.locator('textarea').fill('enable && ready\n  && valid')
      expect(await width(value)).toBeGreaterThan(oldWidth)
      await value.locator('textarea').fill('1')
      expect(await width(value)).toBe(oldWidth)
    }
    if (shared) {
      await button(dialog, 'Close').click()
      await page.locator('[data-state=n0] .node-base').click()
      await expect(page.locator('.viewer-value .output-action')).toHaveText('(set)')
    }
  })

  test('Filtering keeps long outputs at their authored line width in the ' + mode, async ({ page }) => {
    const project = structuredClone(fixture)
    project.states[0].values.sig_0 = 'enabled &&\n  ' + 'a'.repeat(80)
    const dialog = await openTable(page, shared, project)
    const scroll = dialog.locator('.sm-scroll')
    const table = dialog.locator('.sm-matrix')
    const original = await width(table)
    await button(dialog, 'Filter signals').click()
    await button(dialog, 'Show only sig_0').click()
    await button(dialog, 'Done').click()
    expect(await width(table)).toBeLessThan(original)
    const value = table.locator('td').first()
    const text = shared ? value : value.locator('textarea')
    await expect(text).toHaveCSS('white-space', 'pre')
    expect(await width(value)).toBeGreaterThan(550)
    expect(await overflows(text)).toBe(false)
    await button(dialog, 'Show all').click()
    await page.setViewportSize({ width: 390, height: 844 })
    expect(await overflows(scroll)).toBe(true)
    expect(await overflows(dialog.locator('.sm-inner'))).toBe(false)
    await scroll.evaluate((el) => (el.scrollLeft = el.scrollWidth))
    await expect(table.locator('thead th:last-child')).toBeInViewport()
    await expect(table.locator('thead th:first-child')).toBeInViewport()
  })
}
