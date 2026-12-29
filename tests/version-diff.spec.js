import { expect, test } from '@playwright/test'
import { blank } from '../src/model.js'
import { fixture } from './fixtures.js'
import { parseProject } from '../src/files.js'
import { diffProjects } from '../src/versionDiff.js'

const changes = (rows, section) => rows.filter((row) => row.section === section)
const values = (rows, section) =>
  changes(rows, section).flatMap((row) => row.fields.map(({ before, after }) => [before, after]))

test('补齐默认字段、缓存尺寸、显示集合顺序和项目标识不产生版本差异', () => {
  const next = parseProject(JSON.stringify(fixture))
  next.projectId = 'another-copy'
  next.visible.reverse()
  next.states[0].frame = { w: 220, h: 190 }
  next.transitions[0].route = 'auto'
  delete next.texts[0].role
  expect(diffProjects(fixture, next)).toEqual([])
})

test('重命名状态与信号只修改对应对象，不改写转移、初始状态、分组和输出', () => {
  const doc = { ...fixture, groups: [{ id: 'g', name: '分组', ids: ['n0', 'n1'] }] }
  const next = structuredClone(doc)
  next.states[0].name = 'WAIT'
  next.signals[0].name = 'new_name'
  const rows = diffProjects(doc, next)
  expect(rows).toHaveLength(2)
  expect(rows.every((row) => row.kind === 'changed')).toBe(true)
  expect(values(rows, 'State')).toContainEqual(['STATE_0', 'WAIT'])
  expect(values(rows, 'Output signal')).toContainEqual(['sig_0', 'new_name'])
})

test('状态和信号独立换序，按 ID 对齐每个状态的多行输出与空串', () => {
  const next = structuredClone(fixture)
  next.states[2].values.sig_2 = "8'hA0\n  + offset"
  next.states[2].values.sig_0 = ''
  next.states.reverse()
  next.signals.reverse()
  const rows = diffProjects(fixture, next)
  expect(rows.every((row) => row.kind === 'changed')).toBe(true)
  expect(values(rows, 'State')).toContainEqual(['0', '7'])
  expect(values(rows, 'State')).toContainEqual(['7', '0'])
  expect(values(rows, 'Output signal')).toContainEqual(['1', '8'])
  const outputs = changes(rows, 'Output value')
  expect(outputs).toHaveLength(1)
  expect(outputs[0].title).toContain('STATE_2')
  expect(outputs[0].fields).toHaveLength(2)
  expect(outputs[0].fields).toContainEqual({ label: 'sig_2', before: "8'hA0", after: "8'hA0\n  + offset" })
  expect(outputs[0].fields).toContainEqual({ label: 'sig_0', before: '1', after: '' })
})

test('普通转移按起始状态排序，全局转移跨源共享优先级，条件保留换行', () => {
  const doc = structuredClone(fixture)
  doc.texts.push({ id: 'reset', role: 'global', x: 100, y: 100, text: 'reset' })
  doc.transitions.push({ id: 'reset-edge', from: 'reset', to: 'n0', label: '' })
  const next = structuredClone(doc)
  const edges = next.transitions
  ;[edges[3], edges[4]] = [edges[4], edges[3]]
  ;[edges[10], edges[11]] = [edges[11], edges[10]]
  edges[4].label = 'cond_3\n&& retry'
  const rows = diffProjects(doc, next)
  expect(changes(rows, 'Transition')).toHaveLength(4)
  expect(values(rows, 'Transition')).toEqual(
    expect.arrayContaining([
      ['P1', 'P2'],
      ['P2', 'P1'],
      ['G1', 'G2'],
      ['G2', 'G1'],
      ['cond_3', 'cond_3\n&& retry'],
    ]),
  )
})

test('不同 ID 同名信号视为新增与删除，交换版本方向会交换前后值', () => {
  const next = structuredClone(fixture)
  next.signals[0].id = 'new_sig_0'
  next.signals[0].defaultValue = 'high'
  next.visible[0] = 'new_sig_0'
  for (const state of next.states) {
    state.values.new_sig_0 = 'high'
    delete state.values.sig_0
  }
  const rows = changes(diffProjects(fixture, next), 'Output signal')
  expect(rows.map((row) => row.kind).sort()).toEqual(['added', 'removed'])
  expect(values(rows, 'Output signal')).toContainEqual([null, 'high'])
  expect(values(rows, 'Output signal')).toContainEqual(['0', null])
  expect(values(diffProjects(next, fixture), 'Output signal')).toContainEqual(['high', null])
})

test('识别项目设置、分组、状态位置、锚定文本和全局条件的修改', () => {
  const doc = {
    ...blank('测试Project'),
    initial: 'a',
    states: [
      { id: 'a', code: 'S0', name: 'A', x: 0, y: 0, values: {} },
      { id: 'b', code: 'S1', name: 'B', x: 0, y: 160, values: {} },
    ],
    texts: [
      { id: 'g', role: 'global', x: 300, y: 0, text: 'reset == 1' },
      { id: 't', role: 'note', text: '备注', anchor: { id: 'b', ax: 1, ay: 0, dx: 10, dy: 0 } },
    ],
    transitions: [{ id: 'e', from: 'g', to: 'a', label: '' }],
  }
  const next = structuredClone(doc)
  next.verticalGap = 110
  next.groups.push({ id: 'group', name: '分组', ids: ['a', 'b'] })
  next.states[0].x = 40
  next.texts[1].anchor.dx = 20
  next.texts[0].text = 'reset == 0'
  const rows = diffProjects(doc, next)
  for (const section of ['Project', 'State', 'Text box']) expect(changes(rows, section)).toHaveLength(1)
  expect(changes(rows, 'State group')[0].kind).toBe('added')
  expect(values(rows, 'Global condition')).toContainEqual(['reset == 1', 'reset == 0'])
})

test('插入新状态只列出新增对象和非默认输出，已存在的状态不会误报换序', () => {
  // Pin the source set here. A legacy “all states” rule gains a source
  // when a state is inserted, which is separately covered by the behavior tests.
  const base = structuredClone(fixture)
  base.texts[0].sourceIds = base.states.map((state) => state.id)
  const next = structuredClone(base)
  next.states.splice(1, 0, {
    ...next.states[0],
    id: 'hold',
    code: 'H',
    name: 'HOLD',
    values: { sig_0: 'req\n&& valid' },
  })
  const rows = diffProjects(base, next)
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ kind: 'added', section: 'State', title: 'H HOLD' })
  expect(values(rows, 'State')).toContainEqual([null, 'req\n&& valid'])
})

test('同名同编号状态替换后可区分连接目标，调整端口、折线路径和信号显示有对应差异', () => {
  const next = structuredClone(fixture)
  next.states[1].id = 'another-n1'
  for (const edge of next.transitions) {
    if (edge.from === 'n1') edge.from = 'another-n1'
    if (edge.to === 'n1') edge.to = 'another-n1'
  }
  Object.assign(next.transitions[0], {
    fromPort: 'right',
    fromRatio: 0.25,
    style: 'polyline',
    tracks: { first: 'h', offsets: [10, 53] },
  })
  next.visible = next.visible.filter((id) => id !== 'sig_0')
  const rows = diffProjects(fixture, next)
  const edges = values(rows, 'Transition')
  expect(edges).toContainEqual(['S1 STATE_1 · n1', 'S1 STATE_1 · another-n1'])
  expect(edges).toContainEqual(['Auto', 'Right 25%'])
  expect(edges.some(([, after]) => after?.includes('10, 53'))).toBe(true)
  expect(values(rows, 'Output signal')).toContainEqual(['Visible', 'Hidden'])
})
