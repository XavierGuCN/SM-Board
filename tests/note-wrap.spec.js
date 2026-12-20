import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { plainNoteLines, wrapNote } from '../src/noteWrap.js'
import { blank } from '../src/model.js'

test('Wrap prefers complete identifiers, postfix operators and explicit line breaks', () => {
  const ctx = { measureText: (s) => ({ width: Array.from(s).length }) }
  const lines = (text, width) => plainNoteLines(ctx, { text }, width, 14, 'sans')
  expect(lines('Wait for increasing count\n\n  tick CNT++', 11)).toEqual([
    'Wait for',
    'increasing',
    'count',
    '',
    '  tick',
    'CNT++',
  ])
  expect(lines('enable_fast&&reset_seen', 13)).toEqual(['enable_fast&&', 'reset_seen'])
  expect(lines('a abcdefghij', 6)).toEqual(['a', 'abcdef', 'ghij'])
  expect(lines('aaaa 👩‍💻👩‍💻👩‍💻', 5)).toEqual(['aaaa', '👩‍💻', '👩‍💻', '👩‍💻'])
})

test('A style change in an identifier is not a wrapping opportunity', () => {
  const ctx = { measureText: (s) => ({ width: s.length }) }
  const rows = []
  const spans = [
    { text: 'some very sig_', style: { font: 'normal' } },
    { text: 'enable', style: { font: 'bold' } },
  ]
  wrapNote(ctx, spans, 14, (parts) => rows.push(parts.map((p) => [p.text, p.style.font])))
  expect(rows).toHaveLength(2)
  expect(rows[1]).toEqual([
    ['sig_', 'normal'],
    ['enable', 'bold'],
  ])
})

test('A narrow text box keeps words and increment operations intact in the canvas and SVG export', async ({
  page,
}) => {
  const text = 'Wait until increasing count is stable. CNT++ (10 cycles)\nsignal_en&&counter_ready'
  await page.addInitScript((doc) => localStorage.setItem('stateflow.editor.project.v1', JSON.stringify(doc)), {
    ...blank(),
    texts: [{ id: 'caption', role: 'note', text, width: 174, fontSize: 14, x: 0, y: 0 }],
  })
  await page.goto('/')
  const rows = page.locator('[data-text=caption] text')
  await expect(rows.first()).toBeVisible()
  const lines = await rows.allTextContents()
  for (const word of ['increasing', 'CNT++', 'signal_en', 'counter_ready']) {
    expect(lines.some((line) => line.includes(word))).toBeTruthy()
  }
  expect(lines.join('').replace(/\s/g, '')).toEqual(text.replace(/\s/g, ''))
  expect(await rows.evaluateAll((els) => els.every((el) => el.getComputedTextLength() <= 150.5))).toBeTruthy()
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: /SVG/ }).click()
  await page.setContent(await readFile(await (await download).path(), 'utf8'))
  expect(await rows.allTextContents()).toEqual(lines)
})
