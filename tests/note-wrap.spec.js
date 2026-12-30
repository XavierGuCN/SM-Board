import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { explicitLines, plainNoteLines } from '../src/noteWrap.js'
import { layoutRichBox } from '../src/richLayout.js'
import { blank } from '../src/model.js'

test('Only explicit line breaks split text, including blank and trailing rows', () => {
  expect(explicitLines('')).toEqual([''])
  expect(explicitLines('信号\tready\r\n\n  tick CNT++\r')).toEqual(['信号    ready', '', '  tick CNT++', ''])
  expect(plainNoteLines({ text: 'enable_fast&&reset_seen 👩‍💻👩‍💻👩‍💻' })).toEqual([
    'enable_fast&&reset_seen 👩‍💻👩‍💻👩‍💻',
  ])
  expect(plainNoteLines({ text: '' })).toEqual(['Double-click to edit'])
})

test('Rich text preserves mixed runs and hard breaks, then aligns against the widest indented line', () => {
  const ctx = { measureText: (s) => ({ width: s.length * (ctx.font.includes('700 ') ? 12 : 8) }) }
  const span = (text) => ({ type: 'text', text })
  const content = [
    { type: 'paragraph', attrs: { textAlign: 'right' }, content: [span('first')] },
    { type: 'paragraph', attrs: { textAlign: 'center' }, content: [span('mid')] },
    {
      type: 'bulletList',
      content: [
        {
          type: 'listItem',
          content: [
            {
              type: 'paragraph',
              attrs: { indent: 2 },
              content: [
                span('sig_'),
                { ...span('enable'), marks: [{ type: 'bold' }] },
                { type: 'hardBreak' },
                span('next'),
              ],
            },
          ],
        },
      ],
    },
    { type: 'codeBlock', content: [span('a <= b;\n\n  c <= d;')] },
  ]
  const box = { rich: { text: { type: 'doc', content } } }
  const { rows, width } = layoutRichBox(ctx, box, 60, 15)
  expect(rows).toHaveLength(7)
  expect(width).toBe(24 + 40 + 4 * 8 + 6 * 12)
  expect(rows[0].runs[0].x).toBe(width - 5 * 8)
  expect(rows[1].runs[0].x).toBe((width - 3 * 8) / 2)
  expect(rows[2].runs.map((run) => run.text)).toEqual(['sig_', 'enable'])
  expect(rows[2].marker).toBe('•')
  expect(rows[3]).toMatchObject({ marker: '', left: rows[2].left })
  expect(rows[5].runs).toEqual([])
  expect(layoutRichBox(ctx, box, 300, 15).width).toBe(300)
})

test('A narrow text box expands for the longest line in the canvas and SVG export', async ({ page }) => {
  const text = 'Wait until increasing count is stable. CNT++ (10 cycles)\nsignal_en&&counter_ready'
  await page.addInitScript(
    (doc) => localStorage.setItem('stateflow.editor.project.v1', JSON.stringify(doc)),
    {
      ...blank(),
      texts: [{ id: 'caption', role: 'note', text, width: 174, fontSize: 14, x: 0, y: 0 }],
    },
  )
  await page.goto('/')
  const rows = page.locator('[data-text=caption] text')
  await expect(rows.first()).toBeVisible()
  const frame = page.locator('[data-text=caption] .note-base')
  const width = Number(await frame.getAttribute('width'))
  expect(width).toBeGreaterThan(174)
  expect(await rows.allTextContents()).toEqual(text.split('\n'))
  const measured = await rows.first().evaluate((el) => el.getComputedTextLength())
  expect(Math.abs(width - measured - 24)).toBeLessThan(2)
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: /SVG/ }).click()
  await page.setContent(await readFile(await (await download).path(), 'utf8'))
  expect(await rows.allTextContents()).toEqual(text.split('\n'))
  expect(Number(await frame.getAttribute('width'))).toBe(width)
})

test('Pinned notes grow away from their anchor and shrink back without modifying their minimum width', async ({
  page,
}) => {
  const note = 'Wait'
  const anchor = { id: 's0', ax: 1, ay: 0, dx: 22, dy: 0 }
  await page.addInitScript(
    (doc) => localStorage.setItem('stateflow.editor.project.v1', JSON.stringify(doc)),
    {
      ...blank(),
      initial: 's0',
      states: [{ id: 's0', code: 'S0', name: 'IDLE', note, x: 0, y: 0, values: {} }],
      texts: [{ id: 'msg', role: 'note', text: note, width: 120, x: 185, y: 0, anchor, noteFor: 's0' }],
    },
  )
  await page.goto('/')
  const box = page.locator('[data-text=msg]')
  const frame = box.locator('.note-base')
  await expect(frame).toHaveAttribute('width', '120')
  const initial = await box.getAttribute('transform')
  await page.locator('[data-state=s0] .node-base').click()
  const input = page.locator('#note')
  await input.fill('Wait for both i_status_valid and i_buffer_ready before processing this request.')
  await expect(box.locator('text')).toHaveCount(1)
  expect(Number(await frame.getAttribute('width'))).toBeGreaterThan(300)
  expect(await box.getAttribute('transform')).toBe(initial)
  await input.fill('Wait\nDone')
  await expect(box.locator('text')).toHaveCount(2)
  await expect(frame).toHaveAttribute('width', '120')
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('stateflow.editor.project.v1')))
  expect(saved.texts[0]).toMatchObject({ width: 120, anchor, text: 'Wait\nDone' })
})
