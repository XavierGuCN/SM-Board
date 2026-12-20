import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { blank } from '../src/model.js'

test.use({ viewport: { width: 1500, height: 960 } })

async function open(page, count, transitions, custom) {
  const states = Array.from({ length: count }, (_, i) => ({
    id: 's' + i,
    code: 'S' + i,
    name: 'STATE_' + i,
    note: 'Timer ' + i,
    shape: 'rect',
    x: 0,
    y: i * 210,
    values: {},
  }))
  const texts = states.map((s, i) => ({
    id: 'n' + i,
    role: 'note',
    text: s.note,
    noteFor: s.id,
    border: 'solid',
    width: 174,
    x: 212,
    y: s.y,
    anchor: { id: s.id, ax: 1, ay: 0, dx: 22, dy: 0 },
  }))
  const doc = { ...blank(), states, texts, transitions, initial: 's0' }
  custom?.(doc)
  await page.addInitScript((doc) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
  }, doc)
  await page.goto('/')
  await expect(page.locator('.edge-line')).toHaveCount(transitions.length)
}

const back = (i) => ({
  id: 'e' + i,
  from: 's' + i,
  to: 's0',
  fromPort: 'right',
  toPort: 'right',
  label: 'reset_' + i,
})

async function drawing(page) {
  return page.evaluate(() => {
    const notes = [...document.querySelectorAll('.note-base')].map((el) => {
      const { e, f } = el.parentNode.transform.baseVal.getItem(0).matrix
      const { width, height } = el.getBBox()
      return { left: e, top: f, right: e + width, bottom: f + height }
    })
    const paths = [...document.querySelectorAll('.edge-line,.junction-stem')].map((n) => n.getAttribute('d'))
    const blocked = paths.filter((d) => {
      const points = d
        .slice(1)
        .split(' L')
        .map((s) => s.split(',').map(Number))
      return points.some(([x, y], i) => {
        if (!i) return false
        const [px, py] = points[i - 1]
        if (px !== x && py !== y) return true
        return notes.some(
          (n) =>
            Math.max(px, x) > n.left &&
            Math.min(px, x) < n.right &&
            Math.max(py, y) > n.top &&
            Math.min(py, y) < n.bottom,
        )
      })
    })
    return { paths, blocked, notes: notes.length }
  })
}

test('Side returns keep their selected ports and avoid visible state notes in the editor and SVG', async ({
  page,
}) => {
  await open(page, 3, [back(2)])
  const actual = await drawing(page)
  expect(actual.notes).toBe(3)
  expect(actual.blocked).toEqual([])
  expect(actual.paths[0]).toMatch(/^M103,420 L[\d.]+,420 .* L106,0$/)
  const toggle = page.getByRole('switch', { name: 'Show notes', exact: true })
  await toggle.click()
  const hidden = await drawing(page)
  expect(hidden.notes).toBe(0)
  expect(hidden.paths).not.toEqual(actual.paths)
  await toggle.click()
  expect(await drawing(page)).toEqual(actual)
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: /SVG/ }).click()
  await page.setContent(await readFile(await (await download).path(), 'utf8'))
  expect(await drawing(page)).toEqual(actual)
})

test('An automatic merge turns before an anchored note and all private legs stay clear', async ({ page }) => {
  await open(page, 3, [back(1), back(2)])
  await expect(page.locator('.junction-dot').first()).toBeVisible()
  const merged = await drawing(page)
  expect(merged.paths.length).toBeGreaterThan(2)
  expect(merged.blocked).toEqual([])
  await page.reload()
  await expect(page.locator('.edge-line')).toHaveCount(2)
  expect(await drawing(page)).toEqual(merged)
})

test('Moving a free text box locally reroutes an aligned transition and undo restores the straight line', async ({
  page,
}) => {
  await open(page, 2, [{ id: 'e', from: 's0', to: 's1', label: 'next' }], (doc) => {
    doc.texts = [
      { id: 'box', role: 'note', text: 'Timer', border: 'solid', width: 174, x: 280, y: 105, anchor: null },
    ]
  })
  const before = await drawing(page)
  expect(before.paths).toEqual(['M0,25 L0,182'])
  const box = page.locator('.note-base')
  const bounds = await box.boundingBox()
  const start = await page.locator('[data-state=s0] .node-base').boundingBox()
  const y = bounds.y + bounds.height / 2
  await page.mouse.move(bounds.x + bounds.width / 2, y)
  await page.mouse.down()
  await page.mouse.move(start.x + start.width / 2, y, { steps: 7 })
  await page.mouse.up()
  const after = await drawing(page)
  expect(after.paths).not.toEqual(before.paths)
  expect(after.blocked).toEqual([])
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  expect(await drawing(page)).toEqual(before)
})

test('Manual tracks survive moving or hiding notes', async ({ page }) => {
  await open(page, 2, [{ ...back(1), style: 'polyline', tracks: { first: 'h', offsets: [95] } }])
  const manual = await drawing(page)
  await page.getByRole('switch', { name: 'Show notes', exact: true }).click()
  expect((await drawing(page)).paths).toEqual(manual.paths)
})
