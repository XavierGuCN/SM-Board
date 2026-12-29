import { test, expect } from '@playwright/test'
import { blank } from '../src/model.js'

test.use({ viewport: { width: 1440, height: 1080 } })

const button = (root, name) => root.getByRole('button', { name, exact: true })
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('stateflow.editor.project.v1')))
const state = (table, id) => table.locator('[data-state-id="' + id + '"]')
const edge = (table, id) => table.locator('.td-transition[data-edge-id="' + id + '"]')
const grip = (row) => row.locator('.td-grip')
const remove = (row) => row.locator('.td-delete').click()

function project() {
  return {
    ...blank(),
    initial: 'a',
    priorityMode: 'always',
    states: ['a', 'b', 'c'].map((id, i) => ({
      id,
      code: 'S' + (i + 1),
      name: id.toUpperCase(),
      note: 'State ' + id,
      values: {},
      x: 0,
      y: i * 160,
    })),
    texts: [
      { id: 'reset', role: 'global', x: 360, y: 0, text: '!rst_n', sourceMode: 'following' },
      { id: 'fault', role: 'global', x: 360, y: 320, text: 'error', sourceIds: ['a', 'b'] },
    ],
    // Interleave priorities from different lists in the saved project.
    transitions: [
      { id: 'start', from: 'a', to: 'b', label: '', note: 'Advance once' },
      { id: 'resetA', from: 'reset', to: 'a', label: '', note: 'Reset everything' },
      { id: 'finish', from: 'b', to: 'a', label: 'done' },
      { id: 'skip', from: 'a', to: 'c', label: 'skip', note: 'Bypass B' },
      { id: 'faultC', from: 'fault', to: 'c', label: '' },
    ],
  }
}

async function open(page, doc = project()) {
  await page.addInitScript((doc) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
  }, doc)
  await page.goto('/')
  await button(page, 'Transition table').click()
  return page.getByRole('dialog', { name: 'Transition table', exact: true })
}

test('Indented conditions show priority, destination and expression above the editable note', async ({
  page,
}) => {
  const table = await open(page, { ...project(), showNotes: false })
  const row = edge(table, 'start')
  const field = row.locator('[data-field=label]')
  await expect(field).toHaveText('One Clock')
  await expect(table.locator('.td-globals')).not.toContainText('One Clock')
  const priority = await row.locator('th[scope=row]').boundingBox()
  const to = await row.locator('.td-destination').boundingBox()
  const condition = await field.boundingBox()
  const note = row.locator('[data-field=note]')
  expect((await row.boundingBox()).x).toBeGreaterThan((await state(table, 'a').boundingBox()).x)
  expect(priority.x).toBeLessThan(to.x)
  expect(to.x).toBeLessThan(condition.x)
  expect((await note.boundingBox()).y).toBeGreaterThanOrEqual(condition.y + condition.height)
  await expect(note).toHaveText('Advance once')
  const fontSize = (element) => element.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
  expect(await fontSize(note)).toBeLessThan(await fontSize(field))
  await field.click()
  const editor = table.locator('[contenteditable=true]')
  await expect(editor).toHaveText('')
  await page.keyboard.insertText('enable')
  await page.keyboard.press('Control+Enter')
  await expect(field).toHaveText('enable')
  await field.click()
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Control+Enter')
  await expect(field).toHaveText('One Clock')
  await button(table, 'Close').click()
  await expect(page.locator('[data-edge=start] .edge-condition')).toHaveText('One Clock')
  expect((await saved(page)).transitions[0].label).toBe('')
})

test('Dragging a state renumbers the list from S0 and updates following sources without moving boxes', async ({
  page,
}) => {
  const table = await open(page)
  const header = (id) => state(table, id).locator('.td-state-title')
  const names = table.locator('.td-state-title [data-field=name]')
  await expect(state(table, 'b').locator('.td-applicable button')).toHaveText(['G1', 'G2'])
  await grip(header('b')).dragTo(grip(header('a')))
  await expect(names).toHaveText(['B', 'A', 'C'])
  await expect(table.getByRole('status')).toHaveText('Moved B to position 0')
  await expect(state(table, 'b').locator('.td-applicable button')).toHaveText(['G2'])
  await expect(edge(table, 'start').locator('.td-destination')).toHaveText('S0')
  expect(await saved(page)).toMatchObject({
    initial: 'a',
    states: [
      { id: 'b', code: 'S0', y: 160 },
      { id: 'a', code: 'S1', y: 0 },
      { id: 'c', code: 'S2', y: 320 },
    ],
  })
  await page.keyboard.press('Control+z')
  await expect(names).toHaveText(['A', 'B', 'C'])
  await grip(header('b')).press('Alt+ArrowUp')
  await button(table, 'Close').click()
  await expect(page.locator('[data-state=b] .state-code')).toHaveText('S0')
  await button(page, 'Transition coverage').click()
  await page.locator('tr[data-from=b] [data-to=a]').hover()
  await expect(page.getByRole('tooltip')).toContainText('done')
  await expect(page.getByRole('tooltip')).not.toContainText('G1')
})

test('Local and global drag priorities preserve unrelated slots and keep notes with their edges', async ({
  page,
}) => {
  const table = await open(page)
  const handle = (id) => grip(edge(table, id))
  await handle('skip').dragTo(handle('start'))
  await handle('faultC').dragTo(handle('resetA'))
  const ids = async () => (await saved(page)).transitions.map((t) => t.id)
  expect(await ids()).toEqual(['skip', 'faultC', 'finish', 'start', 'resetA'])
  await expect(edge(table, 'skip').locator('th[scope=row]')).toHaveText('P1')
  await expect(edge(table, 'skip').locator('.td-note')).toHaveText('Bypass B')
  await expect(edge(table, 'resetA').locator('th[scope=row]')).toHaveText('G2')
  await page.keyboard.press('Control+z')
  expect(await ids()).toEqual(['skip', 'resetA', 'finish', 'start', 'faultC'])
  await handle('resetA').press('Alt+ArrowDown')
  await page.reload()
  await expect(page.locator('[data-edge=start] .edge-priority')).toHaveText('P2')
  await expect(page.locator('[data-edge=faultC] .edge-priority')).toHaveText('G1')
})

test('Dropping outside the priority list or pressing Escape cancels a drag', async ({ page }) => {
  const table = await open(page)
  const handle = (id) => grip(edge(table, id))
  const before = (await saved(page)).transitions
  await handle('start').dragTo(edge(table, 'finish'))
  expect((await saved(page)).transitions).toEqual(before)
  await handle('start').hover()
  await page.mouse.down()
  await handle('skip').hover({ force: true })
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(table).toBeVisible()
  expect((await saved(page)).transitions).toEqual(before)
})

test('Deleting the initial state cleans up transitions, anchors, groups and sources in one undoable edit', async ({
  page,
}) => {
  const doc = project()
  doc.groups = [{ id: 'pair', name: 'Pair', ids: ['a', 'b'] }]
  doc.hiddenNotes = ['a']
  const table = await open(page, doc)
  const before = await saved(page)
  await remove(state(table, 'a').locator('.td-state-title'))
  await expect(table.locator('.td-state')).toHaveCount(2)
  expect(await saved(page)).toMatchObject({
    initial: 'b',
    hiddenNotes: [],
    groups: [],
    states: [
      { id: 'b', code: 'S1' },
      { id: 'c', code: 'S2' },
    ],
    texts: [
      { id: 'reset', anchor: null },
      { id: 'fault', sourceIds: ['b'] },
    ],
    transitions: [{ id: 'faultC' }],
  })
  await page.keyboard.press('Control+z')
  await expect(table.locator('.td-state')).toHaveCount(3)
  expect(await saved(page)).toEqual(before)
})

test('Deleting one outgoing and one global condition updates the canvas and coverage', async ({ page }) => {
  const table = await open(page)
  await remove(edge(table, 'start'))
  await expect(edge(table, 'skip').locator('th[scope=row]')).toHaveText('P1')
  await remove(edge(table, 'resetA'))
  await expect(edge(table, 'faultC').locator('th[scope=row]')).toHaveText('G1')
  await button(table, 'Close').click()
  await page.reload()
  await expect(page.locator('[data-edge=start], [data-edge=resetA], [data-text=reset]')).toHaveCount(0)
  await button(page, 'Transition coverage').click()
  await expect(page.locator('[data-from=a] [data-to=b], [data-from=c] [data-to=a]')).toHaveText(['', ''])
  await expect(page.locator('[data-from=a] [data-to=c]')).toHaveText('✓')
})

test('Shared global deletion confirms all targets and unconnected boxes can also be removed', async ({
  page,
}) => {
  const doc = project()
  doc.transitions.push({ id: 'resetB', from: 'reset', to: 'b', label: 'retry' })
  doc.texts.push({ id: 'idle', role: 'global', text: 'pending', x: 360, y: 160, sourceIds: [] })
  const table = await open(page, doc)
  await remove(table.locator('.td-transition:not([data-edge-id])'))
  await remove(edge(table, 'resetB'))
  await button(page, 'Cancel').click()
  await expect(edge(table, 'resetB')).toBeVisible()
  await remove(edge(table, 'resetB'))
  await button(page, 'Remove only G3').click()
  await expect(edge(table, 'resetB')).toHaveCount(0)
  await expect(edge(table, 'resetA')).toBeVisible()
  await page.keyboard.press('Control+z')
  await expect(edge(table, 'resetB')).toBeVisible()
  await remove(edge(table, 'resetA'))
  await button(page, 'Delete').click()
  await expect(table.locator('.td-globals .td-transition')).toHaveCount(1)
  expect((await saved(page)).texts.map((t) => t.id)).toEqual(['fault'])
  await page.keyboard.press('Control+z')
  await expect(table.locator('.td-globals .td-transition')).toHaveCount(3)
})

test('Filtered drags leave hidden states, custom IDs and global priorities in their original slots', async ({
  page,
}) => {
  const doc = project()
  doc.states[1].code = 'HOLD'
  doc.states[0].note = doc.states[2].note = 'keep visible'
  doc.texts.push({ id: 'extra', role: 'global', text: 'abort', x: 360, y: 160, sourceIds: ['a'] })
  doc.transitions.push({ id: 'extraB', from: 'extra', to: 'b', label: '', note: 'Reset B' })
  const table = await open(page, doc)
  const search = table.getByRole('searchbox')
  await search.fill('keep visible')
  const handle = (id) => grip(state(table, id).locator('.td-state-title'))
  await handle('a').dragTo(handle('c'))
  expect((await saved(page)).states).toMatchObject([{ id: 'c' }, { id: 'b', code: 'HOLD' }, { id: 'a' }])
  await search.fill('Reset')
  await grip(edge(table, 'extraB')).dragTo(grip(edge(table, 'resetA')))
  await search.clear()
  await expect(table.locator('.td-globals [data-field=text]')).toHaveText(['abort', 'error', '!rst_n'])
})
