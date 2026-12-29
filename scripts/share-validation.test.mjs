import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import assert from 'node:assert/strict'
import { blank, makeState } from '../src/model.js'
import { parseProject } from '../src/files.js'
import { fixture } from '../tests/fixtures.js'
import { validateProject } from '../cloudflare/validate-project.mjs'

const snapshot = (doc) => JSON.parse(validateProject(JSON.stringify(doc)))

function rich(text) {
  const marks = [{ type: 'bold' }, { type: 'textStyle', attrs: { color: '#479afe' } }]
  return { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text, marks }] }] }
}

function editorProject() {
  const doc = blank('启动 & 停止 “FSM” 🔌')
  doc.projectId = 'local_only'
  doc.signals.push({
    id: 'enable',
    name: 'enable_out',
    width: 1,
    description: '输出',
    defaultValue: "1'b0",
    color: '#888888',
  })
  for (const y of [0, 130]) {
    doc.states.push(makeState(doc, { x: -80, y, frame: { w: 206, h: 50 } }))
  }
  const [first, last] = doc.states
  doc.initial = first.id
  first.note = '时钟 / note'
  first.junctions = [{ side: 'bottom', ratio: 0.5, dx: 0, dy: 35 }]
  first.rich = { note: rich(first.note), name: rich(first.name), 'value:enable': rich(first.values.enable) }
  last.incomingJunctions = [{ side: 'top', ratio: 0.5, disabled: true }]
  last.tint = '#ACD'
  last.manualCode = false
  const anchor = { id: first.id, ax: 1, ay: 0, dx: 20, dy: 0 }
  doc.texts.push(
    {
      id: 'remark',
      x: 30,
      y: 0,
      role: 'note',
      text: first.note,
      noteFor: first.id,
      width: 174,
      fontSize: 14,
      border: 'solid',
      anchor,
      rich: { text: first.rich.note },
    },
    { id: 'box', x: 40, y: -130, role: 'note', text: '', border: 'solid', align: 'center', anchor: null },
    { id: 'global', role: 'global', text: '!rst_n', x: 290, y: 0, sourceMode: 'following', anchor },
  )
  doc.groups.push({
    id: 'g',
    name: 'Group 1',
    ids: [first.id, last.id],
    border: 'dashed',
    borderColor: '#DDD',
    fill: '#333333',
  })
  doc.transitions.push(
    {
      id: 'edge',
      from: first.id,
      to: last.id,
      label: "count < 32 &&\ncount >= 4'd2",
      note: '条件',
      rich: { note: rich('条件') },
      route: 'auto',
      style: 'polyline',
      tracks: { first: 'h', offsets: [38, -13] },
      fromPort: 'bottom',
      fromRatio: 0.5,
      toPort: 'top',
      labelRatio: 0.3,
    },
    { id: 'reset', from: 'global', to: first.id, label: '' },
  )
  Object.assign(doc, { showLabels: false, showBlocks: false, useStateOrder: true, hiddenNotes: [first.id] })
  return doc
}

test('editor snapshots use the local import model without draft IDs, preserving hidden data', () => {
  for (const doc of [blank(), editorProject(), fixture]) {
    const raw = JSON.stringify(doc)
    const expected = parseProject(raw)
    delete expected.projectId
    const canonical = validateProject(raw)
    assert.deepEqual(JSON.parse(canonical), expected)
    assert.equal(validateProject(canonical), canonical)
  }
})

test('shared snapshots preserve only supported block guide modes', () => {
  for (const showBlocks of [undefined, false, true, 'auto']) {
    assert.equal(snapshot({ ...editorProject(), showBlocks }).showBlocks, showBlocks ?? false)
  }
  for (const showBlocks of [null, 0, 'always', 'false', {}]) {
    assert.throws(() => snapshot({ ...editorProject(), showBlocks }))
  }
})

test('keeps HDL expressions, bit vectors, escaped quotes and brackets as text', () => {
  const doc = editorProject()
  doc.transitions[0].label = '((b<a) ? data:count/2) && ok && (path == "x\\\\y")'
  doc.states[1].note = '[{"'.repeat(250) + '\\' + '0Xz_1'.repeat(120)
  doc.states[1].values.enable = '01XZ'.repeat(256)
  const canonical = snapshot(doc)
  assert.equal(canonical.transitions[0].label, doc.transitions[0].label)
  assert.equal(canonical.states[1].note, doc.states[1].note)
  assert.equal(canonical.states[1].values.enable, doc.states[1].values.enable)
})

test('migrates pre-text-box globals, filters, default state codes, retired shapes and display aliases', () => {
  const doc = structuredClone(fixture)
  doc.version = 1
  doc.states[0].hiddenSignals = ['sig_0']
  doc.states[0].shape = 'ellipse'
  delete doc.states[0].code
  delete doc.states[0].values.sig_1
  delete doc.texts[0].role
  delete doc.priorityMode
  doc.showPriorities = false
  const result = JSON.parse(validateProject('\uFEFF' + JSON.stringify(doc)))
  assert.equal(result.states[0].code, 'S0')
  assert.equal(result.states[0].shape, 'rect')
  assert.equal(result.states[0].values.sig_1, '0')
  assert.equal(result.states[0].hiddenSignals, undefined)
  assert.equal(result.priorityMode, 'off')
  assert.deepEqual(result.transitions.at(-1), doc.transitions.at(-1))
})

function rejected(...mutations) {
  for (const change of mutations) {
    const doc = editorProject()
    change(doc)
    assert.throws(() => snapshot(doc), change.toString())
  }
}

test('rejects non-projects, unknown versions, unrelated metadata and prototype fields', () => {
  for (const raw of ['<html>', 'null', '[]', '{}', '{', JSON.stringify({ project: fixture })]) {
    assert.throws(() => validateProject(raw))
  }
  rejected(
    (doc) => (doc.version = 2),
    (doc) => (doc.history = [fixture]),
    (doc) => (doc.managementToken = 'secret'),
    (doc) => (doc.states[0].frame.extra = 'file'),
    (doc) => (doc.transitions[0].tracks.payload = 'file'),
    (doc) => (doc.signals[0].id = 'constructor'),
    (doc) => (doc.showBlocks = 'true'),
    (doc) => (doc.states[1].rich = { unknown: {} }),
    (doc) => (doc.states[0].extra = {}),
  )
  assert.throws(() => validateProject(JSON.stringify(fixture).replace('{', '{"__proto__":{},')))
})

test('validates IDs, references, dimensions, group members, labels and signal values', () => {
  rejected(
    (doc) => (doc.states[1].id = doc.initial),
    (doc) => (doc.states[1].code = doc.states[0].code),
    (doc) => (doc.states[1].x = 1e30),
    (doc) => (doc.states[1].frame.h = 0),
    (doc) => (doc.states[1].junctions = [{ side: 'top', ratio: 4, dx: 0, dy: 0 }]),
    (doc) => (doc.states[1].hiddenSignals = ['absent']),
    (doc) => (doc.states[1].values.unknown = '1'),
    (doc) => (doc.signals[0].width = 65),
    (doc) => (doc.visible = ['absent']),
    (doc) => doc.groups[0].ids.push(doc.initial),
    (doc) => (doc.texts[0].anchor.id = 'missing'),
    (doc) => (doc.texts[2].sourceIds = [doc.initial]),
    (doc) => (doc.transitions[0].from = 'remark'),
    (doc) => (doc.transitions[0].to = 'global'),
    (doc) => (doc.transitions[0].labelRatio = -0.01),
    (doc) => (doc.transitions[0].route = 'garbage'),
    (doc) => (doc.transitions[0].label = '测试'.repeat(2049)),
    (doc) => (doc.transitions[0].note = 'no longer matches rich text'),
  )
})

test('rejects HTML, file payloads, scripts, control characters and unsafe rich formatting', () => {
  for (const text of [
    '<!DOCTYPE html>',
    '<script>alert(1)</script>',
    '<img src=x>',
    '<a href="javascript:alert(1)">x</a>',
    'data:text/html,example',
    '<svg/onload=foo>',
    'data:image/png;base64,iVBORw0KGgo',
    'javascript:alert(1)',
    '#!/bin/sh',
    'MZ\0',
    'UEsDBBQAAAAIAB0',
    'Aa2+/'.repeat(160),
    '\uD800',
  ]) {
    rejected((doc) => (doc.states[1].note = text))
  }
  const run = (doc) => doc.transitions[0].rich.note.content[0].content[0]
  rejected(
    (doc) => (run(doc).attrs = { onclick: 'foo' }),
    (doc) => run(doc).marks.push({ type: 'image' }),
    (doc) => (run(doc).marks[1].attrs.href = 'https://example.com'),
    (doc) => (run(doc).marks[1].attrs.color = 'url(x)'),
  )
})

test('caps deep documents, dense display matrices, implicit defaults and path work', () => {
  const deep = '['.repeat(5000) + '0' + ']'.repeat(5000)
  assert.throws(() => validateProject(JSON.stringify(fixture).replace('{', '{"payload":' + deep + ',')))
  rejected(
    (doc) => (doc.states = Array(513).fill(doc.states[0])),
    (doc) => (doc.transitions = Array(1025).fill(doc.transitions[0])),
    (doc) => (doc.transitions[0].tracks.offsets = Array(257).fill(0)),
    (doc) => (doc.states[1].note = '\n'.repeat(1024)),
    (doc) =>
      (doc.transitions = Array.from({ length: 33 }, (_, i) => ({
        ...doc.transitions[0],
        id: 'e' + i,
        tracks: { first: 'v', offsets: Array(256).fill(10) },
      }))),
  )
  function rows(count) {
    const doc = blank()
    for (let i = 0; i < count; i++) doc.states.push(makeState(doc, { x: 0, y: i * 150 }))
    doc.initial = doc.states[0].id
    return doc
  }
  const large = rows(260)
  const output = { width: 1, description: '', defaultValue: '测试'.repeat(2048) }
  large.signals = [{ ...output, name: 's1', id: 's1' }]
  assert.throws(() => snapshot(large))
  large.signals[0].defaultValue = '\n'.repeat(150)
  assert.throws(() => snapshot(large))
  large.signals = Array.from({ length: 130 }, (_, i) => ({
    ...output,
    id: 's' + i,
    name: 's' + i,
    defaultValue: '',
  }))
  assert.throws(() => snapshot(large))
})

// Opt in locally. Never print project data or check private samples into the repo.
if (process.env.SM_BOARD_FIXTURE_DIR) {
  for (const name of ['A.json', 'B.json']) {
    test('local sample ' + name + ' matches local import', async () => {
      const raw = await readFile(join(process.env.SM_BOARD_FIXTURE_DIR, name), 'utf8')
      const expected = parseProject(raw)
      delete expected.projectId
      const canonical = validateProject(raw)
      assert.ok(isDeepStrictEqual(JSON.parse(canonical), expected), 'Snapshot differs from local import')
      assert.ok(canonical === validateProject(canonical), 'Snapshot is not stable')
    })
  }
}

test('accept only typed One Clock confirmation and bounded RTL conditions on edges and global boxes', () => {
  const data = structuredClone(fixture)
  const [a, b, c] = data.transitions
  a.label = ''
  a.oneClockConfirmed = true
  b.label = 'One Clock'
  b.rich = { label: rich(b.label) }
  c.label = 'Read one sample'
  c.rtlCondition = 'valid &&\n !stalled'
  data.texts[0].rtlCondition = 'fault'
  const saved = snapshot(data)
  assert.deepEqual(snapshot(saved), saved)
  assert.equal(saved.transitions[0].oneClockConfirmed, true)
  assert.equal(saved.transitions[0].label, '')
  assert.equal(saved.transitions[1].label, b.label)
  assert.deepEqual(saved.transitions[1].rich, b.rich)
  assert.equal(saved.transitions[2].rtlCondition, c.rtlCondition)
  assert.equal(saved.texts[0].rtlCondition, 'fault')
  for (const invalid of ['yes', 1, null]) {
    a.oneClockConfirmed = invalid
    assert.throws(() => snapshot(data))
  }
  a.oneClockConfirmed = true
  for (const invalid of [{}, 1, 'x '.repeat(2049), '<script>alert(0)</script>']) {
    c.rtlCondition = invalid
    assert.throws(() => snapshot(data))
  }
  c.rtlCondition = 'ok'
  data.texts.push({ id: 'note', role: 'note', text: 'note', x: 40, y: 10, rtlCondition: 'invalid_here' })
  assert.throws(() => snapshot(data))
})
