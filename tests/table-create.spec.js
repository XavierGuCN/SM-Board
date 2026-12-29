import { expect, test } from '@playwright/test'
import { blank } from '../src/model.js'

test.use({ viewport: { width: 1440, height: 900 } })

const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const dialog = (page, name) => page.getByRole('dialog', { name, exact: true })
const target = (form) => form.getByRole('combobox', { name: 'Target state' })
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('stateflow.editor.project.v1')))
const globalAction = 'Add global condition'
const outgoingAction = 'Add outgoing condition'

function project() {
  return {
    ...blank(),
    initial: 'b',
    states: ['a', 'b', 'c'].map((id, i) => ({
      id,
      code: 'S' + (i + 1),
      name: id.toUpperCase(),
      x: 0,
      y: i * 160,
      note: '',
      values: {},
    })),
  }
}

async function open(page, doc = blank()) {
  await page.addInitScript((doc) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
  }, doc)
  await page.goto('/')
  await button(page, 'Transition table').click()
  return dialog(page, 'Transition table')
}

async function add(form, condition, note) {
  await form.getByRole('textbox', { name: 'Condition', exact: true }).fill(condition)
  if (note) await form.getByRole('textbox', { name: 'Transition note', exact: true }).fill(note)
  await button(form, 'Add').click()
  await expect(form).toHaveCount(0)
}

test('Create states from scratch, then add a transition to the next state while editing its name', async ({
  page,
}) => {
  // A prior release used a 70 px placeholder when no canvas existed.
  const table = await open(page, { ...blank(), verticalGap: 70, _firstCanvas: null })
  const states = table.locator('.td-state')
  const name = table.getByRole('textbox', { name: 'State name' })
  await button(table, 'Add state').click()
  await expect(name).toBeFocused()
  await page.keyboard.insertText('WAIT')
  await button(table, 'Add state').click()
  await expect(name).toBeFocused()
  await page.keyboard.insertText('RUN')
  const globals = table.locator('.td-globals .td-transition')
  await expect(globals).toHaveCount(1)
  await expect(globals).toContainText('G1')
  await button(states.first(), outgoingAction).click()
  const form = dialog(page, outgoingAction)
  const [from, to] = (await saved(page)).states
  expect([from.code, to.code]).toEqual(['S0', 'S1'])
  const { texts } = await saved(page)
  expect(texts).toMatchObject([{ role: 'global', anchor: { id: from.id, ax: -1, ay: 0, dx: -120, dy: 0 } }])
  expect((await saved(page)).verticalGap).toBe(80)
  expect(to.y - from.y - (from.frame.h + to.frame.h) / 2).toBe(80)
  await expect(target(form)).toHaveValue(to.id)
  await expect(target(form).locator('option:checked')).toContainText('RUN')
  await add(form, 'valid\n&& ready', 'Start\non clock')
  await expect(states.locator('[data-field=name]')).toHaveText(['WAIT', 'RUN'])
  await expect(states.first().locator('.td-transition')).toContainText('P1')
  await button(table, 'Close').click()
  await page.reload()
  await expect(page.locator('.state-name')).toHaveText(['WAIT', 'RUN'])
  await expect(page.locator('.edge-condition')).toHaveCount(1)
  await page.locator('[data-comment-edge]').hover()
  await expect(page.getByRole('tooltip')).toContainText('on clock')
  expect(await saved(page)).toMatchObject({
    initial: from.id,
    texts: [{ id: texts[0].id, role: 'global', anchor: { id: from.id } }],
    transitions: [
      { from: texts[0].id, to: from.id },
      { from: from.id, to: to.id, label: 'valid\n&& ready', note: 'Start\non clock' },
    ],
  })
})

test('A new outgoing target and its edge undo together, without losing the filtered source note', async ({
  page,
}) => {
  const table = await open(page, project())
  await table.getByRole('searchbox').fill('S2')
  const source = table.locator('[data-state-id=b]')
  await source.locator('[data-field=note]').click()
  await page.keyboard.insertText('Keep this note')
  const form = dialog(page, outgoingAction)
  await button(source, outgoingAction).click()
  await expect(target(form)).toHaveValue('c')
  await target(form).selectOption('__new__')
  await button(form, 'Cancel').click()
  expect((await saved(page)).states).toHaveLength(3)
  await button(source, outgoingAction).click()
  await target(form).selectOption('__new__')
  await add(form, 'start')
  await expect(table.locator('.td-state')).toHaveCount(4)
  await button(table, 'Close').click()
  const doc = await saved(page)
  expect(doc.states.map((s) => s.code)).toEqual(['S1', 'S2', 'S3', 'S4'])
  expect(doc.transitions).toMatchObject([{ from: 'b', to: doc.states[3].id, label: 'start' }])
  await button(page, 'Undo').click()
  await expect(page.locator('.node')).toHaveCount(3)
  const undone = await saved(page)
  expect(undone.transitions).toHaveLength(0)
  expect(undone.states[1].note).toBe('Keep this note')
})

test('Global conditions default to the initial target and following sources track newly added states', async ({
  page,
}) => {
  const table = await open(page, project())
  await button(table, globalAction).click()
  const form = dialog(page, globalAction)
  await expect(target(form)).toHaveValue('b')
  const all = form.getByRole('checkbox', { name: 'From all states', exact: true })
  const following = form.getByRole('checkbox', { name: 'From all following states', exact: true })
  await expect(all).toBeChecked()
  await expect(following).toBeDisabled()
  await expect(form.locator('.source-choice input:disabled:checked')).toHaveCount(3)
  await all.uncheck()
  await expect(following).toBeEnabled()
  await form.getByLabel('S1 A', { exact: true }).uncheck()
  await following.check()
  await expect(all).toBeDisabled()
  await expect(form.locator('.source-choice input:disabled')).toHaveCount(3)
  await expect(form.locator('.source-choice input:checked')).toHaveCount(2)
  await expect(form.getByLabel('S2 B', { exact: true })).toBeChecked()
  await add(form, '!rst_n', 'Return to B')
  const row = table.locator('.td-globals .td-transition')
  await expect(row).toContainText('From all following states')
  await expect(row).toContainText('Return to B')
  await button(table, 'Add state').click()
  await page.keyboard.press('Enter')
  await expect(table.locator('.td-applicable button')).toHaveText(['G1 · Hold', 'G1', 'G1'])
  await button(table, 'Close').click()
  await expect(page.locator('[data-text] [data-field=text]')).toHaveText('!rst_n')
  const doc = await saved(page)
  expect(doc.texts).toMatchObject([{ role: 'global', sourceMode: 'following', text: '!rst_n' }])
  expect(doc.transitions).toMatchObject([{ from: doc.texts[0].id, to: 'b', note: 'Return to B' }])
  await button(page, 'Transition coverage').click()
  const rows = page.locator('tr[data-from]:has([data-to=b].tt-connected)')
  await expect(rows).toHaveCount(2)
  expect(await rows.evaluateAll((rows) => rows.map((row) => row.dataset.from))).toEqual(['c', doc.states[3].id])
})

test('Conditions added for one target stack in a column and share the same arrow', async ({ page }) => {
  const table = await open(page, project())
  for (const name of ['reset', 'timeout', 'fault']) {
    await button(table, globalAction).click()
    await add(dialog(page, globalAction), name)
  }
  await button(table, 'Close').click()
  const doc = await saved(page)
  expect(doc.texts.map((t) => t.anchor.id)).toEqual(['b', 'b', 'b'])
  expect(new Set(doc.texts.map((t) => t.x)).size).toBe(1)
  for (const [i, box] of doc.texts.entries()) {
    if (i) expect(box.y - doc.texts[i - 1].y).toBeGreaterThan((box.frame.h + doc.texts[i - 1].frame.h) / 2)
  }
  await expect(page.locator('.junction[data-target=b]')).toHaveCount(2)
  await expect(page.locator('.junction-stem[stroke-dasharray][marker-end]')).toHaveCount(1)
  await button(page, 'Vertical layout').click()
  await expect(page.locator('.junction[data-target=b]')).toHaveCount(2)
  await page.reload()
  await expect(page.locator('.junction[data-target=b]')).toHaveCount(2)
})

test('Creating a global condition on a blank board can be canceled or undone with its new target', async ({
  page,
}) => {
  const table = await open(page)
  const form = dialog(page, globalAction)
  await button(table, globalAction).click()
  await expect(target(form)).toHaveValue('__new__')
  await button(form, 'Add').click()
  await expect(form.getByRole('alert')).toContainText('global condition')
  await page.keyboard.press('Escape')
  await expect(table).toBeVisible()
  await expect(form).toHaveCount(0)
  expect(await saved(page)).toMatchObject({ states: [], texts: [], transitions: [] })
  await button(table, globalAction).click()
  await add(form, 'fault')
  await expect(table.locator('.td-state')).toHaveCount(1)
  await button(table, 'Close').click()
  const doc = await saved(page)
  // The explicit condition takes the place of the default one.
  expect(doc.texts).toMatchObject([
    { role: 'global', text: 'fault', anchor: { id: doc.initial, ax: -1, ay: 0, dx: -120, dy: 0 } },
  ])
  expect(doc.transitions).toMatchObject([{ from: doc.texts[0].id, to: doc.initial }])
  expect(doc.initial).toBe(doc.states[0].id)
  expect(doc.states[0]).toMatchObject({ code: 'S0', name: 'STATE_0' })
  await button(page, 'Undo').click()
  await expect(page.locator('.empty-board')).toBeVisible()
  expect(await saved(page)).toMatchObject({ states: [], texts: [], transitions: [] })
})

test('A chosen global source and a self-loop keep their own priorities and targets', async ({ page }) => {
  const table = await open(page, project())
  await button(table, globalAction).click()
  const global = dialog(page, globalAction)
  await target(global).selectOption('c')
  const sources = global.getByRole('group', { name: 'Source states' })
  await expect(sources.getByRole('checkbox', { name: 'S2 B' })).toBeChecked()
  await sources.getByLabel('From all states', { exact: true }).uncheck()
  await button(sources, 'Clear').click()
  await global.getByRole('textbox', { name: 'Condition', exact: true }).fill('fault')
  await button(global, 'Add').click()
  await expect(global.getByRole('alert')).toContainText('source state')
  await sources.getByRole('checkbox', { name: 'S1 A' }).check()
  await add(global, 'fault')
  await expect(table.locator('[data-state-id=a] .td-applicable button')).toHaveText('G1')
  const state = table.locator('[data-state-id=c]')
  await button(state, outgoingAction).click()
  const form = dialog(page, outgoingAction)
  await target(form).selectOption('c')
  await add(form, 'hold')
  await button(state, outgoingAction).click()
  await target(form).selectOption('c')
  await page.keyboard.press('Control+Enter')
  await expect(state.locator('th[scope=row]')).toHaveText(['P1', 'P2'])
  await button(table, 'Close').click()
  const doc = await saved(page)
  expect(doc.texts).toMatchObject([{ sourceIds: ['a'], anchor: { id: 'c' } }])
  expect(doc.transitions).toMatchObject([
    { from: doc.texts[0].id, to: 'c' },
    { from: 'c', to: 'c', label: 'hold' },
    { from: 'c', to: 'c', label: '' },
  ])
})

test('Undoing a keyboard-created state preserves the preceding inline rename', async ({ page }) => {
  const table = await open(page)
  const create = button(table, 'Add state')
  await create.click()
  await page.keyboard.insertText('WAIT')
  await create.focus()
  await page.keyboard.press('Enter')
  await expect(table.locator('.td-state')).toHaveCount(2)
  await button(table, 'Close').click()
  await button(page, 'Undo').click()
  await expect(page.locator('svg .state-name')).toHaveText(['WAIT'])
  const doc = await saved(page)
  expect(doc.texts).toMatchObject([{ role: 'global', anchor: { id: doc.initial } }])
  expect(doc.transitions).toMatchObject([{ from: doc.texts[0].id, to: doc.initial }])
})
