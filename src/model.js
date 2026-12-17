export const defaultShape = 'rect'
export const defaultVerticalGap = 70
export const maxVerticalGap = 9999
// The examples start with a one-line remark and two visible outputs.
const exampleStep = 155 + defaultVerticalGap

export const neutralColor = '#888888'
const signals = [
  ['enable', 'motor_en', 1, '使能电机驱动'],
  ['brake', 'brake_en', 1, '使能制动器'],
  ['speed', 'speed_ref', 8, '电机目标转速'],
  ['alarm', 'alarm', 1, '故障报警'],
  ['fan', 'fan_en', 1, '风扇使能'],
  ['ready', 'ready', 1, '允许启动'],
  ['busy', 'busy', 1, '流程运行中'],
  ['done', 'done', 1, '流程结束'],
].map(([id, name, width, description]) => ({
  id,
  name,
  color: neutralColor,
  width,
  description,
  defaultValue: '0',
}))

const states = [
  ['idle', 'IDLE', '等待启动指令', 0, 0, [0, 0, 0, 0, 0, 1, 0, 0]],
  ['check', 'CHECK', '检查启动条件', 0, exampleStep, [0, 1, 0, 0, 0, 0, 1, 0]],
  ['run', 'RUNNING', '电机正常运转', 0, 2 * exampleStep, [1, 0, 120, 0, 1, 0, 1, 0]],
  ['pause', 'PAUSED', '暂停并保持制动', 370, 2 * exampleStep, [0, 1, 0, 0, 1, 0, 1, 0]],
  ['slow', 'DECEL', '减速至安全转速', 370, exampleStep, [1, 0, 30, 0, 1, 0, 1, 0]],
  ['stop', 'STOPPED', '电机停止运行', 370, 0, [0, 0, 0, 0, 0, 0, 0, 1]],
  ['fault', 'FAULT', '停止驱动并报警', -370, exampleStep, [0, 1, 0, 1, 1, 0, 0, 0]],
  ['lock', 'LOCKED', '故障锁定，等待复位', -370, 0, [0, 1, 0, 1, 0, 0, 0, 0]],
].map(([id, name, note, x, y, vals], i) => ({
  id,
  name,
  code: 'S' + i,
  shape: defaultShape,
  icon: 'circle',
  note,
  x,
  y,
  color: neutralColor,
  values: Object.fromEntries(signals.map((s, i) => [s.id, String(vals[i])])),
}))
// The array order defines each state’s P ranks and the shared global G ranks.
const transitions = [
  ['idle', 'check', 'start'],
  ['check', 'fault', 'failed'],
  ['check', 'run', 'ready'],
  ['run', 'fault', 'error', 'vertical'],
  ['run', 'slow', 'stop', 'vertical'],
  ['run', 'pause', 'pause'],
  ['pause', 'slow', 'stop'],
  ['pause', 'run', 'resume'],
  ['slow', 'stop', 'speed == 0'],
  ['stop', 'idle', 'done'],
  ['fault', 'lock', 'safe'],
  ['lock', 'idle', 'reset'],
  ['emergency', 'fault', ''],
].map(([from, to, label, route], i) => ({ id: 'e' + i, from, to, label, ...(route ? { route } : {}) }))

export const example = {
  name: '电机控制状态机',
  verticalGap: defaultVerticalGap,
  states,
  groups: [],
  signals,
  transitions,
  texts: [{ id: 'emergency', x: -370, y: 2 * exampleStep, text: 'e_stop == 1' }],
  showPriorities: true,
  initial: 'idle',
  visible: ['enable', 'brake'],
  showNotes: true,
  hiddenNotes: [],
  showLabels: true,
}
export const blank = (name) => ({
  ...example,
  name,
  states: [],
  groups: [],
  signals: [],
  visible: [],
  transitions: [],
  texts: [],
  initial: '',
})
export const uid = () => 'sf' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10)
export const toggled = (arr, key) => (arr.includes(key) ? arr.filter((it) => it !== key) : [...arr, key])
export const clamp = (x, lo, hi) => Math.max(lo, Math.min(x, hi))

export function stateCodeError(states, id, rawCode) {
  if (typeof rawCode !== 'string' || !rawCode.trim()) return '状态编号不能为空'
  const code = rawCode.trim()
  if (code.length > 64) return '状态编号不能超过 64 个字符'
  if (/[\x00-\x1f\x7f-\x9f\u2028\u2029]/.test(code)) return '状态编号必须是单行文本'
  if (states.some((s) => s.id !== id && s.code === code)) return '该状态编号已被使用'
  return ''
}

export function makeState(doc, point) {
  const used = new Set(doc.states.map((s) => s.code))
  let number = doc.states.length
  while (used.has('S' + number)) number++
  let n = doc.states.length + 1
  while (doc.states.some((s) => s.name === 'STATE_' + n)) n++
  return {
    id: uid(),
    code: 'S' + number,
    name: 'STATE_' + n,
    shape: defaultShape,
    color: neutralColor,
    icon: 'circle',
    note: '',
    ...point,
    values: Object.fromEntries(doc.signals.map((s) => [s.id, s.defaultValue])),
  }
}

export function starter() {
  if (!matchMedia('(max-width: 650px) and (orientation:portrait)').matches) return example
  return {
    ...example,
    states: example.states.map((s, i) => ({ ...s, x: i < 4 ? 0 : 348, y: (i < 4 ? i : 7 - i) * exampleStep })),
    texts: example.texts.map((t) => ({ ...t, x: 348, y: 4 * exampleStep })),
    transitions: example.transitions.map((t) => ({ ...t, route: 'auto' })),
  }
}

// An empty column in the first block makes the shared row spacing clear.
export function branchExample() {
  const steps = [
    ['SELECT', '等待通道选择', 0, 0, [0, 1, 0, 0, 0, 1, 0, 0]],
    ['RUN_A', '通道 A 正在运行', 0, exampleStep, [1, 0, 80, 0, 1, 0, 1, 0]],
    ['DONE_A', '通道 A 完成', 0, 2 * exampleStep, [0, 1, 0, 0, 0, 0, 0, 1]],
    ['RUN_B', '通道 B 正在运行', 392, exampleStep, [1, 0, 120, 0, 1, 0, 1, 0]],
    ['DONE_B', '通道 B 完成', 392, 2 * exampleStep, [0, 1, 0, 0, 0, 0, 0, 1]],
  ]
  const states = steps.map(([name, note, x, y, values], i) => ({
    id: 'branch' + (i + 1),
    shape: defaultShape,
    code: 'S' + (i + 1),
    name,
    x,
    y,
    note,
    color: neutralColor,
    values: Object.fromEntries(signals.map((sig, j) => [sig.id, String(values[j])])),
  }))
  const transitions = [
    [1, 2, 'select_a'],
    [1, 4, 'select_b'],
    [2, 3, 'done_a'],
    [4, 5, 'done_b'],
  ].map(([a, b, label], i) => ({
    id: 'branch-edge' + i,
    from: 'branch' + a,
    to: 'branch' + b,
    label,
    route: 'vertical',
  }))
  transitions.push({ id: 'reset-edge', from: 'reset', to: 'branch1', label: '' })
  return {
    ...example,
    name: '双通道控制状态机',
    initial: states[0].id,
    states,
    transitions,
    texts: [
      { id: 'reset', role: 'global', x: 392, y: 0, text: 'reset == 1' },
      {
        id: 'caption',
        role: 'note',
        x: 632,
        y: exampleStep,
        width: 184,
        fontSize: 14,
        text: '通道 B · 高速模式',
        border: 'solid',
      },
    ],
  }
}

// A separate long sequence is useful for checking signal timing step by step.
export function sequenceExample() {
  const steps = [
    ['IDLE', '等待启动指令', 'start'],
    ['CHECK', '检查传感器', 'ready'],
    ['HOME', '移动到原点', 'at_home'],
    ['LOAD', '等待工件就位', 'loaded'],
    ['CLAMP', '夹紧工件', 'clamped'],
    ['RAMP', '逐步升速', 'at_speed'],
    ['RUNNING', '保持工作转速', 'elapsed'],
    ['DECEL', '降低电机转速', 'slow'],
    ['BRAKE', '停止电机', 'stopped'],
    ['RELEASE', '松开工件', 'released'],
    ['UNLOAD', '移出工件', 'empty'],
    ['DONE', '完成一个周期', 'reset'],
  ]
  const states = steps.map(([name, note], i) => {
    const drive = [2, 5, 6, 7].includes(i)
    const vals = [
      +drive,
      +[4, 8, 9].includes(i),
      [0, 0, 20, 0, 0, 70, 120, 30, 0, 0, 0, 0][i],
      0,
      +(i >= 5 && i <= 8),
      +(i === 0),
      +(i > 0 && i < 11),
      +(i === 11),
    ]
    return {
      id: 'step' + i,
      shape: defaultShape,
      code: 'S' + i,
      name,
      note,
      x: 0,
      y: i * exampleStep,
      color: neutralColor,
      icon: 'circle',
      values: Object.fromEntries(signals.map((s, j) => [s.id, String(vals[j])])),
    }
  })
  const transitions = steps.map(([, , label], i) => ({
    id: 'next' + i,
    from: states[i].id,
    to: states[(i + 1) % states.length].id,
    label,
  }))
  transitions.push({ id: 'global-stop', from: 'halt', to: 'step8', label: '' })
  return {
    ...example,
    name: '顺序控制状态机',
    initial: states[0].id,
    states,
    transitions,
    texts: [{ id: 'halt', text: 'abort == 1', x: 355, y: 8 * exampleStep }],
  }
}

export function outputShown(doc, state, signalId) {
  return doc.visible.includes(signalId) && !state.hiddenSignals?.includes(signalId)
}

export function signalCheck(doc, id) {
  if (!doc.visible.includes(id)) return false
  if (!doc.states.length) return true
  const count = doc.states.filter((s) => s.hiddenSignals?.includes(id)).length
  return count === 0 ? true : count === doc.states.length ? false : 'mixed'
}

export function toggleSignal(doc, id, stateId) {
  const global = doc.visible.includes(id)
  const hideEverywhere = !stateId && signalCheck(doc, id) === true
  const states = doc.states.map((s) => {
    const hidden = s.hiddenSignals || []
    const previous = global && !hidden.includes(id)
    const next = stateId ? (s.id === stateId ? !previous : previous) : !hideEverywhere
    if (next !== hidden.includes(id)) return s
    return { ...s, hiddenSignals: toggled(hidden, id) }
  })
  const displayed = !hideEverywhere && (!states.length || states.some((s) => !s.hiddenSignals?.includes(id)))
  return { ...doc, states, visible: displayed === global ? doc.visible : toggled(doc.visible, id) }
}

export function toggleAllSignals(doc, show) {
  return {
    ...doc,
    visible: show ? doc.signals.map((s) => s.id) : [],
    states: doc.states.map((s) => (s.hiddenSignals?.length ? { ...s, hiddenSignals: [] } : s)),
  }
}
