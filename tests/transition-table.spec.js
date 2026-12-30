import { expect, test } from '@playwright/test'
import { blank } from '../src/model.js'

test.use({ viewport: { width: 1440, height: 900 } })

const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const table = (page) => page.getByRole('dialog', { name: 'Transition table', exact: true })
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('stateflow.editor.project.v1')))
const field = (page, kind, id, key) =>
  table(page).locator(`.td-field[data-kind="${kind}"][data-id="${id}"][data-field="${key}"]`)
const editor = (page) => table(page).locator('[contenteditable=true]')
const open = (page) => button(page, 'Transition table').click()
const close = (page) => button(table(page), 'Close').click()

function project() {
  return {
    ...blank('Documentation'),
    initial: 's2',
    states: [2, 1, 3].map((n, i) => ({
      id: 's' + n,
      code: 'S' + n,
      name: 'STATE_' + n,
      note: 'Remark ' + n,
      x: 0,
      y: i * 180,
      values: {},
    })),
    texts: [{ id: 'reset', role: 'global', x: 360, y: 0, text: '!rst_n', sourceMode: 'following' }],
    transitions: [
      { id: 'depart', from: 's1', to: 's3', label: 'done' },
      { id: 'global', from: 'reset', to: 's2', label: 'sync', note: 'Reset everything' },
      { id: 'start', from: 's2', to: 's1', label: 'valid', note: 'Begin' },
    ],
  }
}

async function load(page, doc = project()) {
  await page.addInitScript((doc) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
  }, doc)
  await page.goto('/')
  await expect(page.locator('.node')).toHaveCount(doc.states.length)
  await open(page)
  await expect(table(page)).toBeVisible()
}

async function typeInto(page, target, text) {
  await target.click()
  await expect(editor(page)).toBeFocused()
  await page.keyboard.press('Control+a')
  await page.keyboard.insertText(text)
}

test('Global rules precede all states in document order and local rows retain every condition', async ({
  page,
}) => {
  const board = project()
  board.showNotes = board.showLabels = false
  board.priorityMode = 'off'
  board.texts.push(
    { id: 'pending', role: 'global', x: 360, y: 180, text: 'pending', sourceIds: ['s2'] },
    { id: 'caption', role: 'note', x: 360, y: 360, text: 'Free caption' },
  )
  board.transitions.push(
    { id: 'retry', from: 's2', to: 's1', label: 'retry' },
    { id: 'loop', from: 's2', to: 's2', label: '', note: 'Keep waiting' },
    { id: 'other', from: 'reset', to: 's1', label: 'async', note: 'Local reset' },
  )
  await load(page, board)
  const rows = table(page).locator('.td-transition[data-edge-id]')
  const states = table(page).locator('.td-state')
  await expect(states.locator('[data-field=code]')).toHaveText(['S2', 'S1', 'S3'])
  await expect(states.last()).toContainText('Remark 3')
  expect(await rows.evaluateAll((list) => list.map((r) => r.dataset.edgeId))).toEqual([
    'global',
    'other',
    'start',
    'retry',
    'loop',
    'depart',
  ])
  await expect(rows.first()).toContainText('From all following states')
  await expect(rows.nth(1)).toContainText('G2')
  await expect(table(page).locator('.td-transition:not([data-edge-id])')).toContainText('pending')
  await expect(table(page)).not.toContainText('Free caption')
  await expect(states.first().locator('.td-applicable button')).toHaveText(['G1 · Hold'])
  await expect(states.nth(1).locator('.td-applicable button')).toHaveText(['G1', 'G2 · Hold'])
  await expect(states.last().locator('.td-applicable button')).toHaveText(['G1', 'G2'])
  await expect(states.first().locator('.td-transition')).toHaveCount(3)
  await expect(states.first()).toContainText('P3')
  await expect(states.first()).toContainText('Keep waiting')
  await expect(states.last().locator('.td-transition')).toHaveCount(0)
  await typeInto(page, field(page, 'text', 'reset', 'text').first(), '!rst_n || fault')
  await page.keyboard.press('Control+Enter')
  await expect(rows.nth(1)).toContainText('!rst_n || fault')
  await typeInto(page, field(page, 'edge', 'global', 'label'), 'gate')
  await typeInto(page, field(page, 'edge', 'global', 'note'), 'Reset explanation')
  await page.keyboard.press('Control+Enter')
  await close(page)
  await expect(page.locator('[data-text=reset] [data-field=text]')).toHaveText('!rst_n || fault')
  const doc = await saved(page)
  expect(doc.transitions[1]).toMatchObject({ label: 'gate', note: 'Reset explanation' })
  expect(doc.transitions.at(-1)).toMatchObject({ label: 'async', note: 'Local reset' })
  expect(doc.texts[0].sourceMode).toBe('following')
  await button(page, 'Transition coverage').click()
  await page.locator('[data-from=s3] [data-to=s2]').hover()
  await expect(page.getByRole('tooltip')).toContainText(/G1.*!rst_n \|\| fault.*gate/s)
})

test('Long conditions and notes scroll within the table field, including while editing', async ({ page }) => {
  const doc = project()
  const text = 'signal && '.repeat(30) + '\n  ready'
  doc.transitions[2].label = text
  doc.states[0].note = text
  await load(page, doc)
  const condition = field(page, 'edge', 'start', 'label')
  for (const target of [condition, field(page, 'state', 's2', 'note')]) {
    await expect(target).toHaveCSS('white-space', 'pre')
    expect(await target.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
  }
  await condition.click()
  await expect(editor(page)).toHaveCSS('white-space', 'pre')
  expect(await condition.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
  expect(
    await table(page)
      .locator('.td-page')
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true)
})

test('State and transition edits use the same rich notes and conditions as the diagram', async ({ page }) => {
  await load(page)
  await typeInto(page, field(page, 'state', 's2', 'name'), 'WAIT')
  await typeInto(page, field(page, 'state', 's2', 'note'), '等待使能')
  await page.keyboard.press('Control+a')
  await button(table(page), 'Bold').click()
  await button(table(page), 'Done').click()
  await typeInto(page, field(page, 'edge', 'start', 'label'), "enable == 1'b1")
  await typeInto(page, field(page, 'edge', 'start', 'note'), 'Proceed')
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('on rising edge')
  await page.keyboard.press('Control+Enter')
  await close(page)
  await expect(page.locator('[data-state=s2] .state-name')).toHaveText('WAIT')
  await expect(page.locator('[data-edge=start] .edge-condition')).toHaveText("enable == 1'b1")
  await page.locator('[data-comment-state=s2]').hover()
  await expect(page.getByRole('tooltip').locator('strong')).toHaveText('等待使能')
  await page.locator('[data-comment-edge=start]').hover()
  await expect(page.getByRole('tooltip')).toContainText('on rising edge')
  await page.locator('[data-comment-edge=start]').click()
  await page.keyboard.press('Control+a')
  await page.keyboard.insertText('After clock')
  await button(page, 'Save note').click()
  await page.locator('[data-edge=start] .edge-condition').dblclick()
  await expect(page.locator('.inline-editor [contenteditable=true]')).toBeFocused()
  await page.keyboard.insertText('enabled')
  await page.keyboard.press('Control+Enter')
  await page.reload()
  await open(page)
  await expect(field(page, 'state', 's2', 'note').locator('strong')).toHaveText('等待使能')
  await expect(field(page, 'edge', 'start', 'note')).toHaveText('After clock')
  await expect(field(page, 'edge', 'start', 'label')).toHaveText('enabled')
})

test('Anchored state notes update together and can be undone in one step', async ({ page }) => {
  const board = project()
  const anchor = { id: 's1', ax: 1, ay: 0, dx: 150, dy: 0 }
  board.texts.push({ id: 'external', role: 'note', noteFor: 's1', x: 340, y: 180, text: 'Remark 1', anchor })
  await load(page, board)
  await typeInto(page, field(page, 'state', 's1', 'note'), 'Revised note')
  await page.keyboard.press('Control+Enter')
  await close(page)
  const note = page.locator('svg [data-text=external]')
  await expect(note).toContainText('Revised note')
  expect((await saved(page)).texts[1]).toMatchObject({ text: 'Revised note', anchor })
  await button(page, 'Undo').click()
  await expect(note).toContainText('Remark 1')
  await note.locator('[data-field=text]').dblclick()
  await expect(page.locator('.inline-editor [contenteditable=true]')).toBeFocused()
  await page.keyboard.insertText('Changed on canvas')
  await page.keyboard.press('Control+Enter')
  await open(page)
  await expect(field(page, 'state', 's1', 'note')).toHaveText('Changed on canvas')
})

test('Invalid state IDs are not applied, Escape cancels one field and valid changes persist', async ({
  page,
}) => {
  await load(page)
  const code = field(page, 'state', 's2', 'code')
  const number = code.locator('input[inputmode=numeric]')
  await code.click()
  await expect(number).toBeFocused()
  const before = await saved(page)
  await number.fill('3')
  await number.press('Enter')
  await expect(code.getByRole('alert')).toContainText(/0.*2/)
  await number.press('Escape')
  await expect(number).toHaveCount(0)
  await expect(code).toHaveText('S2')
  expect((await saved(page)).states).toEqual(before.states)
  await code.click()
  await number.fill('IDLE')
  await expect(number).toHaveValue('2')
  await number.fill('1')
  await number.press('Enter')
  const rows = table(page).locator('.td-state')
  await expect(rows.locator('[data-field=code]')).toHaveText(['S0', 'S1', 'S2'])
  await expect(rows.locator('[data-field=name]')).toHaveText(['STATE_1', 'STATE_2', 'STATE_3'])
  await expect(table(page).locator('[data-edge-id=start] .td-destination')).toHaveText('S0')
  await close(page)
  await expect(page.locator('[data-state=s2] .state-code')).toHaveText('S1')
  const after = await saved(page)
  expect(after.states.map((s) => s.id)).toEqual(['s1', 's2', 's3'])
  expect(after.initial).toBe('s2')
  expect(after.transitions).toEqual(before.transitions)
})

test('Search matches notes, target links reveal hidden states and editing can change a match', async ({
  page,
}) => {
  await load(page)
  const search = table(page).getByRole('searchbox', { name: 'Search transition table' })
  const states = table(page).locator('.td-state')
  await search.fill('begin')
  await expect(states).toHaveCount(1)
  await expect(states).toHaveAttribute('data-state-id', 's2')
  await button(states, 'Go to S1 · STATE_1').click()
  await expect(search).toHaveValue('')
  await expect(states.nth(1)).toBeInViewport()

  // Saving the first edit makes its entire section stop matching the query.
  // The next field still has to exist when the editor moves to it.
  await search.fill('begin')
  await typeInto(page, field(page, 'edge', 'start', 'note'), 'Proceed')
  await typeInto(page, field(page, 'edge', 'start', 'label'), 'run')
  await close(page)
  expect((await saved(page)).transitions[2]).toMatchObject({ label: 'run', note: 'Proceed' })
})

test('Print includes the whole project and the current field even when the table is filtered', async ({
  page,
}) => {
  await load(page)
  await table(page).getByRole('searchbox').fill('Remark 2')
  await expect(table(page).locator('.td-state')).toHaveCount(1)
  await typeInto(page, field(page, 'state', 's2', 'note'), 'Print me')
  // Simulate the native print dialog lifecycle without opening a system window.
  await page.evaluate(() => {
    window.print = () => window.dispatchEvent(new Event('beforeprint'))
  })
  await button(table(page), 'Print').click()
  await page.emulateMedia({ media: 'print' })
  const copy = page.locator('.td-print')
  await expect(copy).toBeVisible()
  await expect(copy.locator('.td-state')).toHaveCount(3)
  await expect(copy.locator('.td-transition')).toHaveCount(3)
  await expect(copy.locator('.td-print-field[data-field="label"]').first()).toHaveCSS('white-space', 'pre')
  await expect(copy).toContainText('Print me')
  await expect(copy).toContainText('Reset everything')
  await expect(copy).not.toContainText('Add transition note')
  await page.emulateMedia({ media: 'screen' })
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
  await expect(copy).toHaveCount(0)
  await expect(table(page)).toBeVisible()
})

test('Empty projects open without creating states or transitions', async ({ page }) => {
  await load(page, blank())
  await expect(table(page).locator('.td-state,.td-transition')).toHaveCount(0)
  await close(page)
  await expect(page.locator('.empty-board')).toBeVisible()
  expect(await saved(page)).toMatchObject({ states: [], transitions: [], texts: [] })
})
