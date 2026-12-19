import { test, expect } from '@playwright/test'
import { blank } from '../src/model.js'

test.use({ viewport: { width: 1440, height: 900 } })

test('From all following states tracks list order and new states until the selection is frozen', async ({
  page,
}) => {
  // Custom numbers and canvas positions deliberately run opposite to the list.
  const project = {
    ...blank(),
    initial: 'a',
    states: ['a', 'b', 'c'].map((id, i) => ({
      id,
      code: ['S90', 'S20', 'S10'][i],
      manualCode: true,
      name: id.toUpperCase(),
      x: 0,
      y: (2 - i) * 170,
      note: '',
      values: {},
    })),
    texts: [{ id: 'rule', role: 'global', x: 370, y: 170, text: 'fault', sourceIds: [] }],
    transitions: [{ id: 'reset', from: 'rule', to: 'b', label: '' }],
  }
  await page.addInitScript((doc) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
  }, project)
  await page.goto('/')
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  const rule = page.locator('[data-text=rule]')
  const following = page
    .getByRole('group', { name: 'Source states' })
    .getByRole('checkbox', { name: 'From all following states', exact: true })
  async function expectSources(ids) {
    await click('Transition coverage')
    const rows = page.locator('dialog tr[data-from]:has([data-to=b].tt-connected)')
    await expect(rows).toHaveCount(ids.length)
    expect(await rows.evaluateAll((list) => list.map((row) => row.dataset.from))).toEqual(ids)
    await page.keyboard.press('Escape')
  }
  async function moveTarget(direction) {
    await click('State order')
    await click('Move S20 ' + direction)
    await click('Apply order')
  }

  await rule.click()
  await following.check()
  await expect(rule.locator('.condition-sources')).toHaveText('From all following states')
  await expectSources(['c'])
  await moveTarget('down')
  await expectSources([])

  await click('Add state (S)')
  await page.locator('svg.drawing').click({ position: { x: 125, y: 550 } })
  const added = await page.locator('svg.drawing .node.active').getAttribute('data-state')
  await expectSources([added])
  await moveTarget('up')
  await page.reload()
  await rule.click()
  await expect(following).toBeChecked()
  await expectSources(['c', added])

  await following.uncheck()
  await moveTarget('down')
  await page.reload()
  await rule.click()
  await expect(following).not.toBeChecked()
  await expectSources(['c', added])
})
