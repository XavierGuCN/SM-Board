import { test, expect } from '@playwright/test'
import { parseProject } from '../src/files.js'
import { readRich, reconcileRich, richText, validateRich } from '../src/richData.js'
import { diffProjects } from '../src/versionDiff.js'
import { fixture } from './fixtures.js'

const doc = (...content) => ({ type: 'doc', content })
const p = (...content) => ({ type: 'paragraph', content })
const text = (text, ...marks) => ({ type: 'text', text, marks })
const style = (attrs) => ({ type: 'textStyle', attrs })
const bold = { type: 'bold' }
const formatted = (value) => doc(p(text(value, bold)))

function formattedProject() {
  const project = structuredClone(fixture)
  const state = project.states[0]
  state.rich = {
    code: formatted(state.code),
    name: formatted(state.name),
    note: formatted(state.note),
    'value:sig_0': formatted(state.values.sig_0),
  }
  project.signals[0].rich = { name: formatted(project.signals[0].name) }
  project.groups.push({ id: 'g', ids: ['n0', 'n1'], name: 'FSM', rich: { name: formatted('FSM') } })
  project.texts[0].rich = { text: formatted(project.texts[0].text) }
  const edge = project.transitions[0]
  const note = doc(
    { type: 'heading', attrs: { level: 2, textAlign: 'center', indent: 0 }, content: [text('条件')] },
    { type: 'paragraph' },
    {
      type: 'orderedList',
      attrs: { start: 2, type: null },
      content: [
        {
          type: 'listItem',
          content: [
            p(
              text(
                'a',
                style({
                  fontFamily: 'Courier New',
                  fontSize: '14px',
                  color: '#223344',
                  backgroundColor: null,
                }),
              ),
              { type: 'hardBreak' },
              text('b', { type: 'subscript' }),
            ),
          ],
        },
      ],
    },
    { type: 'codeBlock', attrs: { language: 'verilog' }, content: [text('a <= 1;\n  b <= 0;')] },
  )
  edge.note = '条件\n\na\nb\na <= 1;\n  b <= 0;'
  edge.rich = { label: formatted(edge.label), note }
  return project
}

test('Formatted fields survive a project round trip with plain text for names, logic and tables', () => {
  const project = formattedProject()
  const edge = project.transitions[0]
  expect(richText(edge.rich.note)).toBe(edge.note)
  const restored = parseProject(JSON.stringify(project))
  for (const key of ['states', 'signals', 'groups', 'transitions', 'texts']) {
    expect(restored[key][0].rich).toEqual(project[key][0].rich)
  }
  expect(restored.signals[1]).not.toHaveProperty('rich')
})

test('Version diffs detect style-only edits without changing the underlying strings', () => {
  const draft = formattedProject()
  const plain = structuredClone(draft)
  for (const key of ['states', 'signals', 'groups', 'transitions', 'texts']) delete plain[key][0].rich
  const labels = diffProjects(plain, draft).flatMap((row) => row.fields.map((f) => f.label))
  expect(labels.sort()).toEqual(
    [
      'State ID formatting',
      'State name formatting',
      'Note formatting',
      'sig_0 formatting',
      'Signal name formatting',
      'Name formatting',
      'Text formatting',
      'Condition formatting',
      'Note formatting',
    ].sort(),
  )
})

test('Only supported formatting and matching project fields reach the editor', () => {
  const sanitized = validateRich(doc(p(text('x', style({ color: 'rgb(12, 34, 56)', onclick: 'go()' })))))
  expect(sanitized).toEqual(doc(p(text('x', style({ color: 'rgb(12, 34, 56)' })))))
  const read = (rich) => readRich({ rich }, { name: 'x' }, ['name'], 'State')
  let nested = p(text('x'))
  for (let n = 0; n < 50; n++) nested = { type: 'blockquote', content: [nested] }
  for (const tree of [
    doc(nested),
    doc({ type: 'image' }),
    doc({ type: 'heading', attrs: { level: 8 } }),
    doc({ type: 'heading', attrs: { level: 2 }, content: [text('x')] }),
    doc(p(text('x', { type: 'code' }))),
    doc({ type: 'orderedList', content: [p(text('x'))] }),
    doc(p(text('x', { type: 'link', attrs: { href: 'https://example.org' } }))),
    doc(p(text('x', style({ color: 'url(bad)' })))),
    doc(p(text('x', style({ backgroundColor: 'rgb(256,0,0)' })))),
    doc(p(text('x', style({ fontFamily: 'Arial; display:none' })))),
    doc(p(text('x', style({ fontSize: '9px' })))),
    doc(p(text('x', bold, bold))),
    formatted('other'),
  ])
    expect(() => read({ name: tree })).toThrow(/invalid rich text/)
  expect(() => read({ 'value:missing': formatted('x') })).toThrow(/invalid rich text/)
})

test('Renumbering, sidebar edits and deleting an output keep matching formatting without mutating history', () => {
  const state = {
    code: 'S1',
    note: 'First\nsecond',
    values: { out: '1' },
    rich: {
      code: formatted('S1'),
      note: doc(p(text('First')), p(text('second', bold))),
      'value:out': formatted('1'),
    },
  }
  const before = { states: [state] }
  const next = { states: [{ ...state, code: 'S2', note: 'First\nnew\nsecond', values: {} }] }
  expect(reconcileRich(before, before)).toBe(before)
  const result = reconcileRich(before, next)
  expect(result.states[0].rich.code).toEqual(formatted('S2'))
  expect(result.states[0].rich.note).toEqual(
    doc(p(text('First')), p(text('new', bold), { type: 'hardBreak' }, text('second', bold))),
  )
  expect(result.states[0].rich).not.toHaveProperty('value:out')
  expect(richText(state.rich.code)).toBe('S1')
  expect(richText(state.rich.note)).toBe(state.note)
  expect(state.rich['value:out']).toEqual(formatted('1'))
  const cleared = reconcileRich(result, { states: [{ ...result.states[0], note: '' }] })
  expect(cleared.states[0].rich).toEqual({ code: formatted('S2') })
})

test('A plain replacement across marks keeps surrounding runs, paragraphs and hard breaks', () => {
  const italic = { type: 'italic' }
  const note = doc(
    p(text('a', italic)),
    p(text('bc', bold), text('de'), text('fg', italic), { type: 'hardBreak' }, text('h')),
  )
  const before = { states: [{ note: richText(note), rich: { note } }] }
  const after = { states: [{ ...before.states[0], note: 'a\nbXYg\nh' }] }
  const next = reconcileRich(before, after)
  expect(next.states[0].rich.note).toEqual(
    doc(p(text('a', italic)), p(text('bXY', bold), text('g', italic), { type: 'hardBreak' }, text('h'))),
  )
  expect(richText(next.states[0].rich.note)).toBe(after.states[0].note)
})
