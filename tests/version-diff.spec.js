import { expect, test } from '@playwright/test'
import { example, branchExample } from '../src/model.js'
import { parseProject } from '../src/files.js'
import { diffProjects } from '../src/versionDiff.js'

const changes = (rows, section) => rows.filter((row) => row.section === section)
const values = (rows, section) =>
  changes(rows, section).flatMap((row) => row.fields.map(({ before, after }) => [before, after]))

test('补齐默认字段、缓存尺寸、显示集合顺序和项目标识不产生版本差异', () => {
  const next = parseProject(JSON.stringify(example))
  next.projectId = 'another-copy'
  next.visible.reverse()
  next.states[0].frame = { w: 220, h: 190 }
  next.transitions[0].route = 'auto'
  next.texts[0].role = 'global'
  expect(diffProjects(example, next)).toEqual([])
})

test('重命名状态与信号只修改对应对象，不改写转移、初始状态、分组和输出', () => {
  const doc = { ...example, groups: [{ id: 'g', name: '启动', ids: ['idle', 'check'] }] }
  const next = structuredClone(doc)
  next.states[0].name = 'WAIT'
  next.signals[0].name = 'drive_en'
  const rows = diffProjects(doc, next)
  expect(rows).toHaveLength(2)
  expect(rows.every((row) => row.kind === 'changed')).toBe(true)
  expect(values(rows, '状态')).toContainEqual(['IDLE', 'WAIT'])
  expect(values(rows, '输出信号')).toContainEqual(['motor_en', 'drive_en'])
})

test('状态和信号独立换序，按 ID 对齐每个状态的多行输出与空串', () => {
  const next = structuredClone(example)
  next.states[2].values.speed = '120\n  + offset'
  next.states[2].values.enable = ''
  next.states.reverse()
  next.signals.reverse()
  const rows = diffProjects(example, next)
  expect(rows.every((row) => row.kind === 'changed')).toBe(true)
  expect(changes(rows, '状态').length).toBeGreaterThan(0)
  expect(changes(rows, '输出信号').length).toBeGreaterThan(0)
  const outputs = changes(rows, '输出值')
  expect(outputs).toHaveLength(1)
  expect(outputs[0].title).toContain('RUNNING')
  expect(outputs[0].fields).toHaveLength(2)
  expect(outputs[0].fields).toContainEqual({ label: 'speed_ref', before: '120', after: '120\n  + offset' })
  expect(outputs[0].fields).toContainEqual({ label: 'motor_en', before: '1', after: '' })
})

test('普通转移按起始状态排序，全局转移跨源共享优先级，条件保留换行', () => {
  const doc = structuredClone(example)
  doc.texts.push({ id: 'reset', role: 'global', x: 100, y: 100, text: 'reset' })
  doc.transitions.push({ id: 'reset-edge', from: 'reset', to: 'idle', label: '' })
  const next = structuredClone(doc)
  const edges = next.transitions
  ;[edges[1], edges[2]] = [edges[2], edges[1]]
  ;[edges[12], edges[13]] = [edges[13], edges[12]]
  edges[2].label = 'failed\n&& retry'
  const rows = diffProjects(doc, next)
  expect(changes(rows, '转移')).toHaveLength(4)
  expect(values(rows, '转移')).toEqual(
    expect.arrayContaining([
      ['P1', 'P2'],
      ['P2', 'P1'],
      ['G1', 'G2'],
      ['G2', 'G1'],
      ['failed', 'failed\n&& retry'],
    ]),
  )
})

test('不同 ID 同名信号视为新增与删除，交换版本方向会交换前后值', () => {
  const next = structuredClone(example)
  next.signals[0].id = 'new_enable'
  next.signals[0].defaultValue = 'high'
  next.visible[0] = 'new_enable'
  for (const state of next.states) {
    state.values.new_enable = 'high'
    delete state.values.enable
  }
  const rows = changes(diffProjects(example, next), '输出信号')
  expect(rows.map((row) => row.kind).sort()).toEqual(['added', 'removed'])
  expect(values(rows, '输出信号')).toContainEqual([null, 'high'])
  expect(values(rows, '输出信号')).toContainEqual(['0', null])
  expect(values(diffProjects(next, example), '输出信号')).toContainEqual(['high', null])
})

test('识别项目设置、分组、状态位置、锚定文本和全局条件的修改', () => {
  const doc = branchExample()
  doc.texts[1].anchor = { id: 'branch4', ax: 1, ay: 0, dx: 10, dy: 0 }
  const next = structuredClone(doc)
  next.verticalGap = 110
  next.groups.push({ id: 'run', name: '双通道', ids: ['branch2', 'branch4'] })
  next.states[0].x = 40
  next.texts[1].anchor.dx = 20
  next.texts[0].text = 'reset == 0'
  const rows = diffProjects(doc, next)
  for (const section of ['项目', '状态', '文本框']) expect(changes(rows, section)).toHaveLength(1)
  expect(changes(rows, '状态组')[0].kind).toBe('added')
  expect(values(rows, '全局条件')).toContainEqual(['reset == 1', 'reset == 0'])
})

test('插入新状态只列出新增对象和非默认输出，已存在的状态不会误报换序', () => {
  const next = structuredClone(example)
  next.states.splice(1, 0, {
    ...next.states[0],
    id: 'hold',
    code: 'H',
    name: 'HOLD',
    values: { enable: 'req\n&& valid' },
  })
  const rows = diffProjects(example, next)
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ kind: 'added', section: '状态', title: 'H HOLD' })
  expect(values(rows, '状态')).toContainEqual([null, 'req\n&& valid'])
})

test('同名同编号状态替换后可区分连接目标，调整端口、折线路径和信号显示有对应差异', () => {
  const next = structuredClone(example)
  next.states[1].id = 'another-check'
  for (const edge of next.transitions) {
    if (edge.from === 'check') edge.from = 'another-check'
    if (edge.to === 'check') edge.to = 'another-check'
  }
  Object.assign(next.transitions[0], {
    fromPort: 'right',
    fromRatio: 0.25,
    style: 'polyline',
    tracks: { first: 'h', offsets: [10, 53] },
  })
  next.states[0].hiddenSignals = ['enable']
  const rows = diffProjects(example, next)
  const edges = values(rows, '转移')
  expect(edges).toContainEqual(['S1 CHECK · check', 'S1 CHECK · another-check'])
  expect(edges).toContainEqual(['自动', '右侧 25%'])
  expect(edges.some(([, after]) => after?.includes('10, 53'))).toBe(true)
  expect(values(rows, '输出信号')).toContainEqual([null, 'S0 IDLE'])
})
