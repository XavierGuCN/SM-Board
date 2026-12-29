import { test, expect } from '@playwright/test'
import { blank } from '../src/model.js'

test.use({ viewport: { width: 1440, height: 900 } })

test('The initial G1 includes future states until From all states is unchecked', async ({ page }) => {
  await page.goto('/')
  await page.locator('.project-start').getByRole('button', { name: 'Add state', exact: true }).click()
  const drawing = page.locator('svg.drawing')
  const reset = drawing.locator('.global-box .text-base')
  const scope = page.getByRole('group', { name: 'Source states' })
  const choice = (name) => scope.getByRole('checkbox', { name, exact: true })
  const all = choice('From all states')
  const following = choice('From all following states')
  async function addBelow() {
    await drawing.locator('[data-state] .node-base').last().hover()
    await drawing.locator('[data-quick-add=bottom]').click()
    await reset.click()
  }

  await reset.click()
  await expect(all).toBeChecked()
  await expect(following).toBeDisabled()
  await expect(choice('S0 STATE_0')).toBeChecked()
  await expect(choice('S0 STATE_0')).toBeDisabled()
  await addBelow()
  await expect(choice('S1 STATE_1')).toBeChecked()
  await expect(choice('S1 STATE_1')).toBeDisabled()
  await all.uncheck()
  await expect(following).toBeEnabled()
  await expect(choice('S1 STATE_1')).toBeEnabled()
  await addBelow()
  await page.reload()
  await reset.click()
  await expect(all).not.toBeChecked()
  await expect(choice('S0 STATE_0')).toBeChecked()
  await expect(choice('S1 STATE_1')).toBeChecked()
  await expect(choice('S2 STATE_2')).not.toBeChecked()
  await all.check()
  await page.reload()
  await reset.click()
  await expect(all).toBeChecked()
  await expect(choice('S2 STATE_2')).toBeChecked()
  await expect(choice('S2 STATE_2')).toBeDisabled()
})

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
  async function moveTarget(code, direction) {
    await click('State order')
    await click('Move ' + code + ' ' + direction)
    await click('Apply order')
  }

  await rule.click()
  await expect(page.getByLabel('From all states', { exact: true })).toBeEnabled()
  await following.check()
  await expect(page.getByLabel('From all states', { exact: true })).toBeDisabled()
  await expect(rule.locator('.condition-sources')).toHaveText('From all following states')
  await expect(page.getByRole('checkbox', { name: 'S20 B' })).toBeChecked()
  await expect(page.locator('[data-global-state=b] text')).toHaveText('G1')
  await expectSources(['c'])
  await moveTarget('S20', 'down')
  await expect(page.locator('[data-state=b] .state-code')).toHaveText('S2')
  await expect(page.locator('[data-state=c] .state-code')).toHaveText('S1')
  await expectSources([])
  await expect(page.locator('[data-global-state=b] text')).toHaveText('G1')
  await click('Generate FSM code')
  const code = page.getByRole('dialog', { name: 'Generate FSM code' }).locator('pre')
  await expect(code).toContainText(/parameter B\s+= 2'h2;/)
  await expect(code).toContainText('else if ((fault) && (cur_state >= B))')
  await page.keyboard.press('Escape')

  await click('Add state (S)')
  await page.locator('svg.drawing').click({ position: { x: 125, y: 550 } })
  const added = await page.locator('svg.drawing .node.active').getAttribute('data-state')
  await expectSources([added])
  await moveTarget('S2', 'up')
  await page.reload()
  await rule.click()
  await expect(following).toBeChecked()
  await expectSources(['c', added])

  await following.uncheck()
  await moveTarget('S1', 'down')
  await page.reload()
  await rule.click()
  await expect(following).not.toBeChecked()
  await expectSources(['c', added])
})
