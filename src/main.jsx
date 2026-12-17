import React, { useEffect, useState, useRef, useLayoutEffect } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ChevronDown,
  Download,
  Save,
  Table2,
  Undo2,
  Redo2,
  CheckCheck,
  CircleHelp,
  FileJson2,
  PencilLine,
  FolderOpen,
  FilePlus2,
  History,
  AppWindow,
  X,
  Image,
  FileSpreadsheet,
  FileCode2,
  RotateCcw,
  TriangleAlert,
  Sun,
  Moon,
} from 'lucide-react'
import Canvas from './Canvas'
import Sidebar from './Sidebar'
import SignalManager from './SignalManager'
import VersionHistory, { VersionAction } from './VersionHistory'
import VersionBar from './VersionBar'
import { useVersionTabs } from './useVersionTabs'
import ProjectDownload from './ProjectDownload'
import { identify, readProjectFile, saveVersions } from './versionStore'
import { example, blank, starter, sequenceExample, branchExample, uid } from './model'
import { maintainSequence } from './numbering'
import { parseProject, exportProject, exportCSV, download } from './files'
import { prepareFrames, layoutStates } from './geometry'
import { releaseDeleted } from './annotations'
import { StateOrder } from './StateOrder'
import { exportDiagram } from './Graph'
import { groupSelection } from './arrange'
import { idsOf, selectIds } from './editing'
import './styles.css'
import './editing.css'

const embedded = document.querySelector('meta[name="stateflow-data"]')
// Keep the original storage keys so existing projects and preferences stay available.
const STORAGE = 'stateflow.editor.project.v1' + (embedded?.dataset.key || '')
const onlineBuild = location.protocol !== 'file:' && !import.meta.env.DEV
let recovery = false
function load() {
  try {
    let raw
    try {
      raw = localStorage.getItem(STORAGE)
    } catch {
      /* Local storage can be blocked for files. */
    }
    if (raw) {
      const doc = parseProject(raw)
      const tab = JSON.parse(raw)._activeVersionId
      return { doc, activeId: Number.isSafeInteger(tab) && tab > 0 ? tab : 0 }
    }
    const doc = embedded ? parseProject(decodeURIComponent(embedded.content)) : starter()
    return { doc, activeId: 0 }
  } catch {
    recovery = true
    return { doc: example, activeId: 0 }
  }
}

function Logo() {
  return (
    <div className="brand">
      <svg width="34" height="34" viewBox="0 0 36 36" fill="none" aria-hidden="true">
        <rect x="1" y="1" width="34" height="34" rx="9" fill="var(--accent)" />
        <path
          d="M10.5 12V22Q10.5 25 14 25H21M14 11H22Q25 11 25 14V20"
          stroke="var(--on-accent)"
          strokeWidth="2.3"
          strokeLinecap="round"
        />
        <rect x="7" y="7" width="8" height="8" rx="2.5" fill="var(--on-accent)" />
        <rect x="21" y="21" width="8" height="8" rx="2.5" fill="var(--on-accent)" />
        <path
          d="m21.5 17.5 3.5 3.4 3.5-3.4M7 18.5l3.5-3.4 3.5 3.4"
          stroke="var(--on-accent)"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span>SM Board</span>
    </div>
  )
}
function Dialog({ title, children, close }) {
  const ref = useRef()
  useLayoutEffect(() => {
    const el = ref.current
    el.showModal()
    el.querySelector('input')?.select()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className="sf-dialog"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div>
        <div className="dialog-title">
          <h2>{title}</h2>
          <button className="small-icon" aria-label="关闭" onClick={close}>
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
function Shortcuts({ close }) {
  return (
    <Dialog title="使用帮助" close={close}>
      <div className="help-text">
        <p>
          双击空白处添加状态，默认使用直角矩形。拖动状态靠近另一个状态时，左边、中线和右边会自动吸附。对齐线上的数字表示两框之间的净间距。按住
          Alt
          可临时关闭吸附。点击状态可修改编号、名称、框形和颜色。点击连线设置条件和优先级。普通转移按起始状态分别排序，P1
          最高。所有全局条件共用一套顺序，G1 最高。
        </p>
        <p>
          选择工具下，将鼠标移到状态上，没有连线的方向会显示箭头。单击箭头可添加下一个状态并自动连接。新状态紧跟当前状态，连续的
          S 编号会自动顺延。按 Ctrl + Z 一次撤销新状态和连线。
        </p>
        <p>
          选中状态后，红点沿每条出线向目标状态移动。可以多选状态一起查看，点击空白处取消。点击「显示设置」中的「出线动画」可开关此功能。
        </p>
        <p>
          从卡片边缘的圆点拖至另一个状态来连线。也可以选择「添加转移」，依次点击起点和终点。两次选择同一状态可绘制自循环。
        </p>
        <p>
          默认连线为直角折线。两端水平或垂直对齐且路径畅通时，自动改用直线。选中转移线可切换直线、折线、曲线，或恢复自动绕线。拖动两端圆点可更换连接位置。折线可直接拖动整段，水平段上下移动，竖直段左右移动。曲线可拖动控制点调整。
        </p>
        <p>
          选择工具下，在画布空白处拖动即可框选状态。按住 Shift
          点选或框选可追加选择。选中两个状态可以对齐或分组，三个以上可以等距分布。拖动分组标题可整组移动，双击可编辑组内单个状态。
        </p>
        <p>
          转移条件、信号默认值、各状态的输出值都可按 Enter
          换行。长内容在画布上自动折行。初始状态保留项目属性，入口条件请使用「全局条件」自行连接。
        </p>
        <p>
          在「信号管理」中编辑输出值，拖动最左列的信号名排序，点击「保存更改」生效。在右侧列表中拖动信号名，所有状态框立即同步顺序。点击空白处返回「显示设置」，勾选需要对照的信号。状态属性里的「显示」和「隐藏」只影响当前状态。
        </p>
        <p>
          用「文本框」添加独立的标题或说明，双击可编辑。用「全局条件」写入跳转条件，从边缘连接到目标状态。虚线表示这条转移适用于任意状态。
        </p>
        <p>
          画布按状态之间的水平空隙自动分块。每块最下方的边缘决定下一块的位置，各列一起移动。「分块参考线」只在编辑时显示，关闭不会影响布局。
        </p>
        <p>
          在「显示设置」中修改「纵向间距」，点击「应用间距」或按
          Enter，统一调整各分块的间距，保留原分列。默认值为 70 px，上下快速添加和纵向布局都会沿用当前设置。
        </p>
        <p>
          文本框和全局条件默认锚定到最近的状态。拖动可调整偏移，右侧可以更换目标或切换到「自由模式」。备注可在状态框内显示，也可以移出框外锚定或自由摆放。位置设置不影响转移关系。
        </p>
        <p>
          拖动状态列表中的行或信号表中的状态列可排序，S
          编号随顺序更新。自定义编号保持不变。已有列表可点击「重新编号」修正编号。点击「纵向布局」可按调整后的顺序从上到下排列状态。切换显示信号和备注时会保留间距。按
          F 查看全图。
        </p>
        <p>
          点击底部「＋」从当前画布创建新版本。每个版本和工作草稿都独立保存在当前浏览器中。右键标签或点击标签旁的下拉箭头，可以复制、重命名、对比、星标或删除版本。
          普通项目 JSON 只包含当前画布。迁移全部版本时，在「版本历史」中选择「备份历史」，再从项目菜单导入备份。
        </p>
      </div>
      <div className="key-list">
        {[
          ['选择 / 平移', 'V / H'],
          ['添加状态 / 转移', 'S / T'],
          ['文本框 / 全局条件', 'B / G'],
          ['框选 / 全选状态', '空白处拖动 / Ctrl A'],
          ['分组 / 取消分组', 'Ctrl G / Ctrl Shift G'],
          ['临时关闭吸附', '拖动时按住 Alt'],
          ['临时平移', '空格 + 拖动或中键拖动'],
          ['上下滚动', '滚轮'],
          ['左右滚动', 'Shift + 滚轮'],
          ['适应画布', 'F'],
          ['缩放画布', 'Ctrl + 滚轮或 + / −'],
          ['删除所选', 'Delete'],
          ['取消操作', 'Esc'],
          ['撤销 / 重做', 'Ctrl Z / Ctrl Shift Z'],
          ['保存 JSON', 'Ctrl S'],
        ].map(([a, b]) => (
          <div key={a}>
            {a}
            <kbd>{b}</kbd>
          </div>
        ))}
      </div>
    </Dialog>
  )
}
function ProjectForm({ name, create, close, save }) {
  const [value, set] = useState(create ? '未命名状态机' : name)
  return (
    <Dialog title={create ? '新建项目' : '重命名项目'} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (value.trim()) save(value.trim())
        }}
      >
        <label className="stack">
          项目名称
          <input value={value} onChange={(e) => set(e.target.value)} maxLength={128} className="field" />
        </label>
        {create && <p className="helper">新项目会替换当前浏览器中的项目。请先导出 JSON 以便日后继续编辑。</p>}
        <div className="actions">
          <button type="button" className="outline-btn" onClick={close}>
            取消
          </button>
          <button className="primary" disabled={!value.trim()}>
            {create ? '创建' : '保存'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
function MenuItem({ icon: Icon, children, action, end }) {
  return (
    <button role="menuitem" onClick={action}>
      <Icon size={16} />
      {children}
      {end && <small>{end}</small>}
    </button>
  )
}
const compactQuery = matchMedia('(max-width: 850px)')
const FLOW_KEY = 'stateflow.edgeFlow'
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')

// Motion is a local viewing preference. Changing it never changes the
// document or consumes an undo step.
function useEdgeFlow() {
  const [choice, setChoice] = useState(() => {
    try {
      const saved = localStorage.getItem(FLOW_KEY)
      if (saved === 'on' || saved === 'off') return saved === 'on'
    } catch {}
    return null
  })
  const [reduced, setReduced] = useState(reducedMotion.matches)
  useEffect(() => {
    const update = () => setReduced(reducedMotion.matches)
    reducedMotion.addEventListener('change', update)
    return () => reducedMotion.removeEventListener('change', update)
  }, [])
  const showFlow = choice ?? !reduced
  function toggleFlow() {
    setChoice(!showFlow)
    try {
      localStorage.setItem(FLOW_KEY, showFlow ? 'off' : 'on')
    } catch {}
  }
  return { showFlow, toggleFlow }
}

const THEME_KEY = 'stateflow.theme' + (embedded?.dataset.key || '')
function initialTheme() {
  let choice
  try {
    choice = localStorage.getItem(THEME_KEY)
  } catch {}
  if (choice === 'dark' || choice === 'light') return choice
  return embedded?.dataset.theme === 'dark' || embedded?.dataset.theme === 'light'
    ? embedded.dataset.theme
    : matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light'
}

function App() {
  const flow = useEdgeFlow()
  const [theme, setTheme] = useState(initialTheme)
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
    document.querySelector('meta[name="theme-color"]').content = getComputedStyle(document.documentElement)
      .getPropertyValue('--panel')
      .trim()
    try {
      localStorage.setItem(THEME_KEY, theme)
    } catch {}
  }, [theme])
  const [{ doc, activeId }, setCurrent] = useState(() => {
      const initial = load()
      return { doc: prepareFrames(identify(initial.doc)), activeId: initial.activeId }
    }),
    [saved, setSaved] = useState(!recovery)
  const firstDoc = useRef(doc)
  const [menu, setMenu] = useState(''),
    [modal, setModal] = useState(null)
  const [selection, setSelection] = useState(null),
    [focusKey, setFocus] = useState(0)
  const [toast, setToast] = useState(''),
    [compact, setCompact] = useState(compactQuery.matches)
  const [sidebar, setSidebar] = useState(!compactQuery.matches)
  const undoRef = useRef([]),
    redoRef = useRef([]),
    last = useRef({}),
    canvas = useRef(),
    file = useRef(),
    timer = useRef()
  function notify(message) {
    clearTimeout(timer.current)
    setToast(message)
    timer.current = setTimeout(() => setToast(''), 2700)
  }
  function choose(sel, focus = false, quiet = false) {
    setSelection(sel)
    if (quiet) return
    if (sel) {
      setSidebar(true)
      if (focus) setFocus((k) => k + 1)
    } else if (compact) setSidebar(focus)
  }
  const tabHistory = useRef(new Map())
  const tabs = useVersionTabs({
    doc,
    activeId,
    popup,
    modal,
    close,
    notify,
    activate,
    discard: (id) => tabHistory.current.delete(id),
  })
  function activate(id, next) {
    // Keep undo and redo separate from switching versions.
    const memory = tabHistory.current
    memory.set(activeId, { undo: undoRef.current, redo: redoRef.current })
    const stored = memory.get(id)
    undoRef.current = stored?.undo || []
    redoRef.current = stored?.redo || []
    memory.delete(id)
    last.current = {}
    setCurrent({ doc: prepareFrames(next), activeId: id })
    choose(null)
    canvas.current.cancel()
    requestAnimationFrame(() => canvas.current.fit(true))
  }
  function commit(next, group, version = activeId) {
    if (next === doc && version === activeId) return
    const now = Date.now()
    if (!group || group !== last.current.group || now - last.current.time > 1100) {
      undoRef.current = [...undoRef.current.slice(-79), { doc, activeId }]
    }
    last.current = { group, time: now }
    redoRef.current = []
    setCurrent({ doc: prepareFrames(next), activeId: version })
  }
  function history(redo) {
    const from = redo ? redoRef : undoRef,
      to = redo ? undoRef : redoRef
    if (!from.current.length) return
    last.current = {}
    to.current.push({ doc, activeId })
    const previous = from.current.pop()
    const next = previous.doc
    if (next.projectId !== doc.projectId) tabHistory.current.clear()
    if (selection?.kind === 'multi') {
      choose(selectIds(selection.ids.filter((id) => next.states.some((n) => n.id === id))), false, true)
    } else if (
      selection &&
      !(
        selection.kind === 'text' ? next.texts : selection.kind === 'state' ? next.states : next.transitions
      ).some((x) => x.id === selection.id)
    )
      choose(null)
    canvas.current.cancel()
    setCurrent(previous)
  }
  function remove() {
    if (!selection) return
    const id = selection.id
    if (selection.kind === 'text') {
      const text = doc.texts.find((t) => t.id === id)
      commit({
        ...doc,
        texts: doc.texts.filter((t) => t.id !== id),
        transitions: doc.transitions.filter((t) => t.from !== id),
      })
      notify(
        text?.noteFor
          ? '备注已收回框内，可撤销'
          : text?.role === 'note'
            ? '已删除文本框，可撤销'
            : '已删除全局条件和关联转移，可撤销',
      )
    } else if (selection.kind === 'edge') {
      commit({ ...doc, transitions: doc.transitions.filter((t) => t.id !== id) })
      notify('已删除转移，可撤销')
    } else {
      const deleting = new Set(idsOf(selection))
      const states = doc.states.filter((s) => !deleting.has(s.id))
      commit({
        ...doc,
        states: maintainSequence(doc.states, states),
        texts: releaseDeleted(doc, deleting),
        initial: deleting.has(doc.initial) ? states[0]?.id || '' : doc.initial,
        groups: (doc.groups || [])
          .map((g) => ({ ...g, ids: g.ids.filter((id) => !deleting.has(id)) }))
          .filter((g) => g.ids.length > 1),
        transitions: doc.transitions.filter((e) => !deleting.has(e.from) && !deleting.has(e.to)),
        hiddenNotes: doc.hiddenNotes.filter((s) => !deleting.has(s)),
      })
      notify('已删除状态和关联转移，可撤销')
    }
    choose(null)
  }
  function manage(id) {
    setMenu('')
    setModal({ type: 'signals', id })
  }
  function popup(type, extra = {}) {
    setMenu('')
    setModal({ type, ...extra })
  }
  function close() {
    setModal(null)
  }
  function replace(next, version = 0) {
    close()
    tabHistory.current.clear()
    commit(identify(next), undefined, version)
    choose(null)
    canvas.current.cancel()
    requestAnimationFrame(() => canvas.current.fit(true))
  }
  async function importFile(e) {
    const f = e.target.files[0]
    if (!f) return
    e.target.value = ''
    try {
      const { next, versions } = await readProjectFile(f)
      popup('confirm', {
        title: '导入项目',
        text: versions
          ? '将「' +
            next.name +
            '」和 ' +
            versions.length +
            ' 个历史版本导入为独立项目。当前画布将被替换，已有版本会保留。'
          : '打开「' + next.name + '」会替换当前项目。请确保已导出需要保留的项目。',
        next,
        versions,
      })
    } catch (err) {
      notify(err.message)
    }
  }
  async function confirmReplace() {
    if (modal.versions) {
      setModal({ ...modal, busy: true })
      try {
        await saveVersions(modal.versions)
      } catch (error) {
        setModal({ ...modal, busy: false, error: error.message })
        return
      }
    }
    replace(modal.next)
  }
  async function save(type) {
    setMenu('')
    try {
      if (type === 'json') exportProject(doc)
      else if (type === 'csv') exportCSV(doc)
      else if (type === 'source') {
        const res = await fetch('./SM-Board-source.zip')
        if (!res.ok) throw Error('未找到源码文件')
        download(await res.blob(), 'SM-Board-source.zip')
      } else if (type === 'app') {
        const response = await fetch('./index.html')
        if (!response.ok) throw Error('无法下载离线版')
        const html = await response.text()
        if (!html.includes('<head>') || !html.includes('<title>SM Board')) throw Error('未能读取离线应用')
        const content = encodeURIComponent(JSON.stringify(doc))
        const snapshot = html.replace(
          '<head>',
          () =>
            '<head><meta name="stateflow-data" data-theme="' +
            theme +
            '" data-key="' +
            uid() +
            '" content="' +
            content +
            '">',
        )
        download(new Blob([snapshot], { type: 'text/html;charset=utf-8' }), doc.name + '-SM Board.html')
      } else await exportDiagram(canvas.current.getGraph(), doc.name, type)
    } catch (err) {
      notify('导出失败，' + err.message)
    }
  }
  useEffect(() => {
    const update = () => {
      setCompact(compactQuery.matches)
      setSidebar(!compactQuery.matches)
    }
    compactQuery.addEventListener('change', update)
    const pointer = (e) => {
      if (!e.target.closest('.menu-host')) setMenu('')
    }
    window.addEventListener('pointerdown', pointer)
    return () => {
      compactQuery.removeEventListener('change', update)
      window.removeEventListener('pointerdown', pointer)
    }
  }, [])
  useEffect(() => {
    try {
      if (recovery && doc === firstDoc.current) {
        notify('无法读取本地项目，当前显示示例')
        return
      }
      // Store the tab and document atomically. This local marker is never exported.
      const raw = JSON.stringify(activeId ? { ...doc, _activeVersionId: activeId } : doc)
      localStorage.setItem(STORAGE, raw)
      recovery = false
      setSaved(true)
    } catch {
      setSaved(false)
    }
    document.title = doc.name + ' · SM Board'
  }, [doc, activeId])
  useEffect(() => {
    const key = (e) => {
      if (e.isComposing || modal || tabs.busy) return
      const mod = e.ctrlKey || e.metaKey
      const k = e.key.toLowerCase()
      if (mod && k === 's') {
        e.preventDefault()
        save('json')
        return
      }
      if (e.target.closest('.version-bar') && !mod && ['Backspace', 'Delete', ' '].includes(e.key)) return
      if (e.target.closest('input,textarea,select,[contenteditable]')) {
        if (e.key === 'Escape') e.target.blur()
        return
      }
      if (mod && k === 'z') {
        e.preventDefault()
        history(e.shiftKey)
        return
      }
      if (mod && k === 'y') {
        e.preventDefault()
        history(true)
        return
      }
      if (mod && k === 'a') {
        e.preventDefault()
        canvas.current.cancel()
        choose(selectIds(doc.states.map((n) => n.id)))
        return
      }
      if (mod && k === 'g' && idsOf(selection).length) {
        e.preventDefault()
        const next = groupSelection(doc, idsOf(selection), e.shiftKey)
        if (next !== doc) {
          commit(next)
          canvas.current.cancel()
          notify(e.shiftKey ? '已取消分组' : '已创建' + next.groups.at(-1).name)
        } else if (!e.shiftKey && selection.kind !== 'multi') notify('请先选择至少两个状态')
        return
      }
      if (mod || (e.altKey && k !== 'escape')) return
      if (k === 'escape') {
        if (menu) setMenu('')
        else {
          canvas.current.cancel()
          choose(null)
        }
      }
      if (menu) return
      if (k === 'delete' || k === 'backspace') {
        e.preventDefault()
        remove()
      }
      if (k === 'f') canvas.current.fit()
      if (['v', 'h', 's', 't', 'b', 'g'].includes(k))
        canvas.current.changeMode({ v: 'select', h: 'pan', s: 'add', t: 'connect', b: 'text', g: 'global' }[k])
      if (k === '=' || k === '+') canvas.current.zoomBy(0.1)
      if (k === '-') canvas.current.zoomBy(-0.1)
      if (k === '?') popup('help')
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const synced = saved && !tabs.writeFailed
  const sidebarProps = {
    ...flow,
    doc,
    commit,
    selection,
    choose,
    focusKey,
    openOrder: () => popup('order'),
    notify,
    remove,
    manage,
    collapse: () => setSidebar(false),
    locate: (id) => canvas.current.focus(id),
  }
  return (
    <div className="app">
      <header className="top" inert={tabs.busy}>
        <Logo />
        <i className="split brand-split" />
        <div className="menu-host project">
          <button
            aria-label="项目菜单"
            className="project-title"
            title={doc.name}
            aria-expanded={menu === 'project'}
            onClick={() => setMenu(menu === 'project' ? '' : 'project')}
          >
            <span className="truncate">{doc.name}</span>
            <ChevronDown size={15} />
          </button>
          {menu === 'project' && (
            <div className="popup" role="menu">
              <MenuItem icon={FilePlus2} action={() => popup('new')}>
                新建项目
              </MenuItem>
              <MenuItem icon={PencilLine} action={() => popup('rename')}>
                重命名
              </MenuItem>
              <MenuItem
                icon={FolderOpen}
                action={() => {
                  setMenu('')
                  file.current.click()
                }}
              >
                导入项目 <small>JSON</small>
              </MenuItem>
              <MenuItem icon={Save} action={() => save('json')} end="Ctrl S">
                保存项目
              </MenuItem>
              <MenuItem icon={History} action={() => popup('versions')}>
                版本历史
              </MenuItem>
              <hr />
              <MenuItem
                icon={RotateCcw}
                action={() =>
                  popup('confirm', {
                    title: '载入示例',
                    text: '示例会替换当前项目，建议先导出 JSON 以保留现有内容。',
                    next: starter(),
                  })
                }
              >
                载入电机示例
              </MenuItem>
              <MenuItem
                icon={RotateCcw}
                action={() =>
                  popup('confirm', {
                    title: '载入纵向示例',
                    text: '载入 12 步顺序控制示例会替换当前项目。请先导出 JSON 以保留现有项目。',
                    next: sequenceExample(),
                  })
                }
              >
                载入纵向示例
              </MenuItem>
              <MenuItem
                icon={RotateCcw}
                action={() =>
                  popup('confirm', {
                    title: '载入多列示例',
                    text: '载入双通道示例会替换当前项目。请先导出 JSON 备份。载入后可在 S1 中切换信号，查看下方两列如何一起移动。',
                    next: branchExample(),
                  })
                }
              >
                载入多列示例
              </MenuItem>
              {onlineBuild && (
                <MenuItem icon={FileCode2} action={() => save('source')} end="ZIP">
                  下载源代码
                </MenuItem>
              )}
              <MenuItem icon={CircleHelp} action={() => popup('help')} end="?">
                使用帮助
              </MenuItem>
            </div>
          )}
        </div>
        <input type="file" hidden ref={file} accept=".json,application/json" onChange={importFile} />
        <span
          className={'save-status' + (!synced ? ' warning' : '')}
          title={synced ? '已保存至当前浏览器' : '浏览器存储不可用或空间不足，请导出 JSON 备份'}
        >
          {synced ? <CheckCheck size={16} /> : <TriangleAlert size={15} />}
          {synced ? '已自动保存' : '未自动保存'}
        </span>
        <div className="push" />
        <div className="themes" role="group" aria-label="界面主题">
          <button
            aria-label="日间主题"
            title="日间主题"
            aria-pressed={theme === 'light'}
            onClick={() => setTheme('light')}
          >
            <Sun size={15} />
            <span>日间</span>
          </button>
          <button
            aria-label="夜间主题"
            title="夜间主题"
            aria-pressed={theme === 'dark'}
            onClick={() => setTheme('dark')}
          >
            <Moon size={15} />
            <span>夜间</span>
          </button>
        </div>
        <div className="history">
          <button
            className="square-btn"
            aria-label="撤销"
            title="撤销 (Ctrl Z)"
            disabled={!undoRef.current.length}
            onClick={() => history(false)}
          >
            <Undo2 size={18} />
          </button>
          <button
            className="square-btn"
            aria-label="重做"
            title="重做 (Ctrl Shift Z)"
            disabled={!redoRef.current.length}
            onClick={() => history(true)}
          >
            <Redo2 size={18} />
          </button>
        </div>
        <i className="split right-split" />
        <button className="outline-btn manage" aria-label="信号管理" onClick={() => manage(null)}>
          <Table2 size={16} />
          <span>信号管理</span>
        </button>
        <div className="menu-host">
          <button
            className="primary export"
            aria-label="导出"
            aria-expanded={menu === 'export'}
            onClick={() => setMenu(menu === 'export' ? '' : 'export')}
          >
            <Download size={16} />
            <span>导出</span>
            <ChevronDown size={14} />
          </button>
          {menu === 'export' && (
            <div className="popup export-menu" role="menu">
              <MenuItem icon={FileJson2} action={() => save('json')} end="JSON">
                项目文件
              </MenuItem>
              <MenuItem icon={Image} action={() => save('png')} end="PNG">
                状态图
              </MenuItem>
              <MenuItem icon={FileCode2} action={() => save('svg')} end="SVG">
                矢量图
              </MenuItem>
              <MenuItem icon={FileSpreadsheet} action={() => save('csv')} end="CSV">
                输出信号表
              </MenuItem>
              {onlineBuild && (
                <>
                  <hr />
                  <MenuItem icon={AppWindow} action={() => save('app')} end="HTML">
                    离线应用及项目
                  </MenuItem>
                </>
              )}
            </div>
          )}
        </div>
      </header>
      <div className="main" inert={tabs.busy}>
        <Canvas
          {...sidebarProps}
          ref={canvas}
          notify={notify}
          compact={compact}
          sidebar={sidebar}
          openSidebar={() => {
            setSidebar(true)
          }}
          help={() => popup('help')}
        />
        {sidebar && compact && (
          <button aria-label="关闭侧栏" className="scrim" onClick={() => setSidebar(false)} />
        )}
        {sidebar && <Sidebar {...sidebarProps} />}
      </div>
      <VersionBar {...tabs.props} />
      {modal?.type === 'tab-action' && (
        <VersionAction
          action={modal.action}
          busy={tabs.busy}
          error={tabs.error}
          submit={tabs.submit}
          cancel={close}
        />
      )}
      {modal?.type === 'versions' && (
        <VersionHistory
          activeId={activeId}
          compareId={modal.compareId}
          onDelete={tabs.remove}
          doc={doc}
          close={close}
          restore={(snapshot) => {
            replace(snapshot, snapshot.projectId === doc.projectId ? activeId : 0)
            notify('已恢复版本，恢复前的内容已另存，可撤销')
          }}
        />
      )}
      {modal?.type === 'signals' && (
        <SignalManager
          doc={doc}
          initial={modal.id}
          onClose={close}
          onSave={(next) => {
            commit(next)
            close()
          }}
        />
      )}
      {modal?.type === 'order' && (
        <Dialog title="状态顺序" close={close}>
          <StateOrder
            doc={doc}
            close={close}
            save={(draft, arrange) => {
              close()
              canvas.current.cancel()
              if (arrange) {
                commit(layoutStates({ ...draft, useStateOrder: true }))
                requestAnimationFrame(() => canvas.current.fit(true))
                notify('已按状态顺序纵向排列，可撤销')
              } else {
                commit(draft)
                notify('已按列表顺序更新编号，画布位置保持不变')
              }
            }}
          />
        </Dialog>
      )}
      {modal?.type === 'help' && <Shortcuts close={close} />}
      {['new', 'rename'].includes(modal?.type) && (
        <ProjectForm
          name={doc.name}
          create={modal.type === 'new'}
          close={close}
          save={(name) => {
            if (modal.type === 'new') replace(blank(name))
            else {
              commit({ ...doc, name })
              close()
            }
          }}
        />
      )}
      {modal?.type === 'confirm' && (
        <Dialog title={modal.title} close={() => !modal.busy && close()}>
          <p className="helper">{modal.text}</p>
          {modal.error && <p role="alert">{modal.error}</p>}
          <div className="actions">
            <button className="outline-btn" disabled={modal.busy} onClick={close}>
              取消
            </button>
            <button className="primary" disabled={modal.busy} onClick={confirmReplace}>
              {modal.busy ? '正在导入…' : '确认' + modal.title}
            </button>
          </div>
        </Dialog>
      )}
      {toast && (
        <div role="status" className="toast">
          {toast}
        </div>
      )}
    </div>
  )
}
const query = new URLSearchParams(location.search)
const packageName = !embedded && query.get('pack')?.trim()
const requestedProject = !embedded && (packageName || query.get('export')?.trim())
createRoot(document.getElementById('root')).render(
  requestedProject ? (
    <ProjectDownload name={requestedProject} storageKey={STORAGE} packaging={!!packageName} />
  ) : (
    <App />
  ),
)
