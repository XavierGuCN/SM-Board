import { readFile } from 'node:fs/promises'
import { blank, defaultShape, defaultVerticalGap, neutralColor } from '../src/model.js'

// Geometry and editing tests need a stable mix of rows, branches and output widths.
// No test data is imported by the app.
// Header, two output rows and padding. Hover notes do not increase the state height.
const step = 50 + 2 * 28 + 14 + defaultVerticalGap
const signals = Array.from({ length: 8 }, (_, i) => ({
  id: 'sig_' + i,
  name: 'sig_' + i,
  width: i === 2 ? 8 : 1,
  defaultValue: '0',
  description: '信号 ' + i,
  color: neutralColor,
}))
const states = [
  [0, 0, { 7: 1 }],
  [0, 1, { 3: 1 }],
  [0, 2, { 0: 1, 2: "8'hA0" }, '#86C9B9'],
  [1, 2, { 1: 1 }, '#97BCE3'],
  [2, 2, { 0: 1, 2: "8'h3C" }, '#86C9B9'],
  [2, 1, { 1: 1 }, '#97BCE3'],
  [1, 1, { 6: 1 }, '#EBA4A8'],
  [1, 0, { 4: 1 }],
].map(([col, row, overrides, tint], i) => ({
  id: 'n' + i,
  code: 'S' + i,
  name: 'STATE_' + i,
  note: '备注 ' + i,
  x: col * 380,
  y: row * step,
  shape: defaultShape,
  color: neutralColor,
  ...(tint && { tint }),
  values: Object.fromEntries(
    signals.map(({ id }, j) => [id, String(overrides[j] ?? Number(i > 0 && j === 5))]),
  ),
}))
const transitions = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 6],
  [3, 4],
  [4, 5],
  [5, 6],
  [5, 7],
  [6, 7],
  [7, 0],
].map(([a, b], i) => ({
  id: 'e' + i,
  from: 'n' + a,
  to: 'n' + b,
  label: 'cond_' + i,
  ...(i === 7 && { route: 'vertical' }),
}))
export const fixture = {
  ...blank('测试画布'),
  states,
  signals,
  initial: 'n0',
  visible: ['sig_0', 'sig_1'],
  texts: [{ id: 'global0', role: 'global', x: 760, y: 0, text: 'global_cond' }],
  transitions: [...transitions, { id: 'e10', from: 'global0', to: 'n7', label: '' }],
}

export async function seedCanvas(page) {
  const { width, height } = page.viewportSize()
  await page.addInitScript(
    ({ project, step, portrait }) => {
      if (location.pathname !== '/') return
      const key = 'stateflow.editor.project.v1'
      if (localStorage.getItem(key)) return
      if (portrait) {
        project.states.forEach((s, i) =>
          Object.assign(s, { x: i < 4 ? 0 : 348, y: (i < 4 ? i : 7 - i) * step }),
        )
        Object.assign(project.texts[0], { x: 348, y: 4 * step })
        project.transitions.forEach((t) => delete t.route)
      }
      localStorage.setItem(key, JSON.stringify(project))
    },
    { project: fixture, step, portrait: width <= 650 && height > width },
  )
}

// Use Save's download fallback so round-trip tests can read the actual JSON
// without interacting with a native file picker.
export async function saveProjectJSON(page) {
  await page.evaluate(() => {
    window.showSaveFilePicker = undefined
  })
  const pending = page.waitForEvent('download')
  await page.locator('header.top').getByRole('button', { name: 'Save', exact: true }).click()
  const file = await pending
  return readFile(await file.path(), 'utf8')
}
