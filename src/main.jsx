import React, { useEffect, useMemo, useState, useRef, useLayoutEffect } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ChevronDown,
  CodeXml,
  Download,
  Save,
  Share2,
  Copy,
  Table2,
  Grid3X3,
  ListTree,
  Undo2,
  Redo2,
  CircleHelp,
  FileJson2,
  PencilLine,
  FolderOpen,
  FilePlus2,
  History,
  ExternalLink,
  X,
  Image,
  FileSpreadsheet,
  FileCode2,
  TriangleAlert,
  Sun,
  Moon,
} from 'lucide-react'
import Canvas from './Canvas'
import Help from './Help'
import StateEncoding from './StateEncoding'
import { LintPanel } from './FsmLint'
import { useFsmLint } from './useFsmLint'
import { pruneStateCodes } from './lintSettings'
import Sidebar from './Sidebar'
import SignalManager from './SignalManager'
import { ActionHighlight } from './ActionHighlight'
import { DisplayPreferences, JunctionArrows } from './DisplayPreferences'
import TransitionTable from './TransitionTable'
import TransitionCoverage from './TransitionCoverage'
import VersionHistory, { VersionAction } from './VersionHistory'
import VersionBar from './VersionBar'
import { useVersionTabs } from './useVersionTabs'
import ProjectDownload from './ProjectDownload'
import {
  identify,
  readProjectFile,
  readFirstCanvas,
  restoreTimeline,
  recallFile,
  rememberFile,
} from './versionStore'
import ProjectStart from './ProjectStart'
import {
  canSaveFiles,
  fileTarget,
  pickProject,
  restoreBaseline,
  sameProject,
  saveProjectFile,
} from './projectFiles'
import { blank, defaultVerticalGap, makeState, uid } from './model'
import { appendState } from './tableCreation'
import { isUntouchedAutosave } from './legacyCanvas'
import { maintainSequence } from './numbering'
import { parseProject, exportCSV } from './files'
import { prepareFrames, layoutStates } from './geometry'
import { reconcileRich } from './richData.js'
import { releaseDeleted } from './annotations'
import { releaseJunctionAnchors } from './junctions.js'
import { StateOrder } from './StateOrder'
import { exportDiagram } from './Graph'
import { groupSelection } from './arrange'
import { idsOf, selectIds } from './editing'
import './styles.css'
import './editing.css'
import ShareDialog from './ShareDialog'
import FsmCodeDialog from './FsmCodeDialog'
import { restoreAdminDraft, usePrivateProjects } from './PrivateProjects'
import SharedPage, { copySlot, Landing, LocalCopies } from './SharedPage'
import { draftWriter } from './draftStorage.js'
import { mainSlot } from './workspaceStorage.js'

const embedded = document.querySelector('meta[name="stateflow-data"]')
if (!embedded) restoreAdminDraft()
const query = new URLSearchParams(location.search)
const isCopy = !embedded && query.has('copy')
// Keep the original storage keys so existing projects and preferences stay available.
const STORAGE = isCopy ? copySlot(query.get('copy')) : mainSlot + (embedded?.dataset.key || '')
// Keep canvas titles out of the diagram (in particular, public shares). Only
// a standalone Save carries the active canvas metadata alongside the design.
function fileSnapshot(doc, activeId, firstCanvas) {
  return activeId || firstCanvas === undefined ? doc : { ...doc, canvas: firstCanvas }
}

let recovery = false
async function load() {
  let raw = null
  try {
    try {
      if (STORAGE) raw = localStorage.getItem(STORAGE)
    } catch {
      /* Local storage can be blocked for files. */
    }
    if (raw) {
      const saved = JSON.parse(raw)
      if (!embedded && !isCopy && raw.length < 4500 && (await isUntouchedAutosave(saved))) {
        if (localStorage.getItem(STORAGE) !== raw) return load()
        return { doc: blank(), activeId: 0, firstCanvas: null, raw }
      }
      const doc = parseProject(raw)
      const tab = saved._activeVersionId
      let firstCanvas = readFirstCanvas(saved._firstCanvas)
      // Preserve content if a legacy writer edited a previously empty slot.
      if (!tab && firstCanvas === null && (doc.states.length || doc.texts.length || doc.signals.length))
        firstCanvas = undefined
      const target = await recallFile(STORAGE, saved._fileToken).catch(() => undefined)
      const dirty =
        saved._jsonDirty ??
        Boolean(saved._fileToken || doc.states.length || doc.signals.length || doc.texts.length)
      if (dirty && target) {
        const previous = await restoreBaseline(target, doc.projectId).catch(() => undefined)
        if (previous) target.baseline = prepareFrames(previous)
      }
      return {
        doc,
        firstCanvas,
        activeId: Number.isSafeInteger(tab) && tab > 0 ? tab : 0,
        target,
        dirty,
        cloud: saved._cloud,
        raw,
      }
    }
    if (isCopy) return null
    const rawProject = embedded && decodeURIComponent(embedded.content)
    const doc = rawProject ? parseProject(rawProject) : blank()
    const firstCanvas = rawProject ? readFirstCanvas(JSON.parse(rawProject).canvas) : null
    return { doc, activeId: 0, firstCanvas, raw }
  } catch {
    if (isCopy) return null
    recovery = true
    return { doc: blank(), activeId: 0, firstCanvas: null, raw }
  }
}

function Logo({ reveal }) {
  const Brand = reveal ? 'button' : 'div'
  return (
    <Brand className="brand" aria-label={reveal ? 'SM Board' : undefined} onClick={reveal}>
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
    </Brand>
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
      aria-label={title}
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
          <button className="small-icon" aria-label="Close" onClick={close}>
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
function ProjectForm({ name, create, close, save }) {
  const [value, set] = useState(create ? 'Untitled project' : name)
  return (
    <Dialog title={create ? 'New project' : 'Rename project'} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (value.trim()) save(value.trim())
        }}
      >
        <label className="stack">
          Project name
          <input value={value} onChange={(e) => set(e.target.value)} maxLength={128} className="field" />
        </label>
        {create && (
          <p className="helper">
            A new project replaces the current project in this browser. Save it to a JSON file first to keep a
            copy.
          </p>
        )}
        <div className="actions">
          <button type="button" className="outline-btn" onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={!value.trim()}>
            {create ? 'Create' : 'Save'}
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

function App({ initial }) {
  const flow = useEdgeFlow()
  const actionHighlight = React.useContext(ActionHighlight)
  const junctionArrows = React.useContext(JunctionArrows)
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
  const [{ doc, activeId, session, firstCanvas }, setCurrent] = useState(() => {
      return {
        doc: prepareFrames(identify(initial.doc)),
        activeId: initial.activeId,
        session: uid(),
        firstCanvas: initial.firstCanvas,
      }
    }),
    [storageStatus, setStorageStatus] = useState(recovery ? 'failed' : 'saving')
  const [writer] = useState(() =>
    draftWriter(STORAGE, initial.raw, !embedded && location.protocol !== 'file:'),
  )
  useLayoutEffect(writer.connect, [writer])
  const lastCanvas = useRef(null)
  const firstDoc = useRef(doc)
  const emptyProject = !activeId && firstCanvas === null
  const snapshot = useMemo(() => fileSnapshot(doc, activeId, firstCanvas), [doc, activeId, firstCanvas])
  // Undo across an import must restore its file too. Separate sessions even
  // when two imported copies have the same project ID.
  const [files, setFiles] = useState(() => {
    const baseline = initial.dirty ? initial.target?.baseline : snapshot
    return new Map([[session, { ...initial.target, baseline }]])
  })
  const fileState = files.get(session)
  const target = fileState?.handle ? fileState : undefined
  const projectDirty = useMemo(() => !sameProject(snapshot, fileState?.baseline), [snapshot, fileState])
  const [inlineDirty, setInlineDirty] = useState(false)
  const [writing, setWriting] = useState(false)
  useEffect(() => {
    if (target) rememberFile(STORAGE, target).catch(() => {})
  }, [target])
  const [menu, setMenu] = useState(''),
    [modal, setModal] = useState(null)
  const [selection, setSelection] = useState(null),
    [focusKey, setFocus] = useState(0)
  const [toast, setToast] = useState(''),
    [compact, setCompact] = useState(compactQuery.matches)
  const [editing, setEditing] = useState(null)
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
  function editText(target, point) {
    setFocus(0)
    if (compact) setSidebar(false)
    setEditing({ ...target, point })
  }
  const tabHistory = useRef(new Map())
  const tabs = useVersionTabs({
    currentWorkspace: writer.current,
    doc,
    activeId,
    firstCanvas,
    setFirstCanvas: (value) => setCurrent((prev) => ({ ...prev, firstCanvas: value })),
    popup,
    modal,
    close,
    notify,
    activate,
    discard: (id) => tabHistory.current.delete(id),
  })
  const cloud = usePrivateProjects({
    enabled: !embedded && location.protocol !== 'file:',
    initial: initial.cloud,
    doc,
    session,
    activeId,
    firstCanvas,
    entries: tabs.loaded ? tabs.props.tabs : null,
    inlineDirty,
    paused: tabs.busy || !!editing,
    modal,
    popup,
    close,
    notify,
    Dialog,
  })
  function createCanvas(name, withState = false) {
    if (!emptyProject) return
    let first
    try {
      first = tabs.newFirstCanvas(name)
    } catch {
      notify('Use a one-line canvas name of up to 128 characters.')
      return
    }
    // An empty project may still carry the old archive placeholder's layout defaults.
    const canvas = { ...doc, verticalGap: defaultVerticalGap, showBlocks: false }
    if (withState) {
      const state = makeState(canvas, { x: 0, y: 0 })
      commit(appendState(canvas, state), undefined, 0, session, false, first)
      choose({ kind: 'state', id: state.id }, true)
    } else {
      setCurrent({ doc: canvas, activeId: 0, session, firstCanvas: first })
    }
  }
  function activate(id, next, first = firstCanvas) {
    // Keep undo and redo separate from switching versions.
    const memory = tabHistory.current
    memory.set(activeId, { undo: undoRef.current, redo: redoRef.current })
    const stored = next && memory.get(id)
    undoRef.current = stored?.undo || []
    redoRef.current = stored?.redo || []
    memory.delete(id)
    last.current = {}
    const content = next ?? { ...blank(doc.name), projectId: doc.projectId }
    setCurrent({ doc: prepareFrames(content), activeId: id, session, firstCanvas: first })
    if (!next) {
      memory.clear()
      setEditing(null)
      setInlineDirty(false)
    }
    choose(null)
    canvas.current?.cancel()
    requestAnimationFrame(() => canvas.current?.fit(true))
  }
  function commit(
    next,
    group,
    version = activeId,
    nextSession = session,
    renamed = false,
    first = nextSession === session ? firstCanvas : undefined,
  ) {
    if (next === doc && version === activeId) return
    if (next.states !== doc.states) next = pruneStateCodes(next)
    next = reconcileRich(doc, next)
    const now = Date.now()
    if (!group || group !== last.current.group || now - last.current.time > 1100) {
      undoRef.current = [
        ...undoRef.current.slice(-79),
        { doc, activeId, session, firstCanvas, renameTo: renamed ? projectTitle : undefined },
      ]
    }
    last.current = { group, time: now }
    redoRef.current = []
    // A table can also create the first canvas from an empty archive.
    if (first === null && !version && (next.states.length || next.texts.length || next.signals.length)) {
      first = tabs.newFirstCanvas()
      next = { ...next, verticalGap: defaultVerticalGap, showBlocks: false }
    }
    const prepared = prepareFrames(next)
    setCurrent({ doc: prepared, activeId: version, session: nextSession, firstCanvas: first })
    return prepared
  }
  function history(redo) {
    const from = redo ? redoRef : undoRef,
      to = redo ? undoRef : redoRef
    if (!from.current.length) return
    last.current = {}
    const previous = from.current.pop()
    to.current.push({
      doc,
      activeId,
      session,
      firstCanvas,
      renameTo: previous.renameTo ? projectTitle : undefined,
    })
    if (previous.renameTo) cloud.rename(previous.renameTo)
    const next = previous.doc
    if (previous.session !== session) tabHistory.current.clear()
    if (selection?.kind === 'multi') {
      const available = new Set([...next.states, ...next.texts].map((n) => n.id))
      const retained = selection.ids.filter((id) => available.has(id))
      choose(selectIds(retained, !!selection.referenceId, next.texts), false, true)
    } else if (
      selection &&
      !(
        selection.kind === 'text' ? next.texts : selection.kind === 'state' ? next.states : next.transitions
      ).some((x) => x.id === selection.id)
    )
      choose(null)
    canvas.current?.cancel()
    // Canvas management is independent of diagram undo within a project.
    setCurrent(previous.session === session ? { ...previous, firstCanvas } : previous)
  }
  function remove() {
    if (selection) deleteItem(selection)
  }
  // The table and canvas delete the same records, including affected
  // connections, source lists, group members and annotation anchors.
  function deleteItem(item) {
    const id = item.id
    let message
    if (item.kind === 'text') {
      const text = doc.texts.find((t) => t.id === id)
      commit({
        ...doc,
        texts: doc.texts.filter((t) => t.id !== id),
        transitions: doc.transitions.filter((t) => t.from !== id),
      })
      message = text?.noteFor
        ? 'Hover over the state to see its note.'
        : text?.role === 'note'
          ? 'Text box deleted.'
          : 'Global condition and its transitions deleted.'
    } else if (item.kind === 'edge') {
      commit({ ...doc, transitions: doc.transitions.filter((t) => t.id !== id) })
      message = 'Transition deleted.'
    } else {
      const deleting = new Set(idsOf(item))
      const states = releaseJunctionAnchors(
        doc.states.filter((s) => !deleting.has(s.id)),
        deleting,
        canvas.current?.getGraph().junctions,
      )
      commit({
        ...doc,
        states: maintainSequence(doc.states, states),
        texts: releaseDeleted(doc, deleting).filter((t) => !deleting.has(t.id)),
        initial: deleting.has(doc.initial) ? states[0]?.id || '' : doc.initial,
        groups: (doc.groups || [])
          .map((g) => ({ ...g, ids: g.ids.filter((id) => !deleting.has(id)) }))
          .filter((g) => g.ids.length > 1),
        transitions: doc.transitions.filter((e) => !deleting.has(e.from) && !deleting.has(e.to)),
        hiddenNotes: doc.hiddenNotes.filter((s) => !deleting.has(s)),
      })
      message = 'Selection and related transitions deleted.'
    }
    if (modal?.type !== 'transitions') notify(message)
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
  function replace(next, version = 0, nextSession = uid(), source, first) {
    close()
    tabHistory.current.clear()
    const prepared = commit(identify(next), undefined, version, nextSession, false, first)
    const baseline = fileSnapshot(prepared, version, first)
    if (nextSession !== session) setFiles((old) => new Map(old).set(nextSession, { ...source, baseline }))
    choose(null)
    canvas.current?.cancel()
    requestAnimationFrame(() => canvas.current?.fit(true))
  }
  function importProject() {
    return importFile()
  }
  async function importFile(inputFile) {
    setMenu('')
    try {
      const picked = inputFile ? { file: inputFile } : await pickProject(file.current)
      if (!picked) return
      const { next, versions, firstCanvas, active, counter, tabOrder } = await readProjectFile(picked.file)
      // A standalone JSON imported into a copy must not reconnect its original timeline or sharing key.
      if (!versions && (isCopy || firstCanvas !== undefined)) next.projectId = crypto.randomUUID()
      popup('confirm', {
        title: 'Import project',
        text: versions
          ? `Import “${next.name}” with ${versions.length} saved ${versions.length === 1 ? 'version' : 'versions'} as a separate project? This replaces the current canvas and keeps existing versions.`
          : `Opening “${next.name}” replaces the current project in this browser. Save your work first to keep a copy.`,
        target: !versions && picked.handle ? fileTarget(picked.handle, picked.file) : null,
        next,
        versions,
        active,
        counter,
        tabOrder,
        firstCanvas,
      })
    } catch (err) {
      notify(err.message)
    }
  }
  async function confirmReplace() {
    const { next, versions, active, counter, firstCanvas, tabOrder } = modal
    let selected = 0
    if (versions) {
      setModal({ ...modal, busy: true })
      try {
        await restoreTimeline({ project: next, versions, active, counter, firstCanvas, tabOrder }, (id) => {
          selected = id
        })
      } catch (error) {
        setModal({ ...modal, busy: false, error: error.message })
        return
      }
    }
    replace(active ? versions[active - 1].doc : next, selected, uid(), modal.target, firstCanvas)
  }
  // A standalone file has one canvas. A saved version becomes that canvas
  // when reopened, without reattaching the old project's other tabs.
  function standalone(snapshot) {
    if (!activeId) return snapshot
    const active = tabs.props.tabs.find((entry) => entry.id === activeId)
    if (!active) throw Error('Wait for the current canvas to load and try again.')
    const canvas = readFirstCanvas({ name: active.name, starred: !!active.starred })
    return { ...snapshot, canvas }
  }
  async function saveProject(current = doc, saveAs = false) {
    // Inline editing may pass the freshly committed document before React has rendered it.
    const snapshot = fileSnapshot(current, activeId, firstCanvas)
    if (writing) return
    setMenu('')
    setWriting(true)
    try {
      const result = await saveProjectFile(standalone(snapshot), saveAs ? null : target)
      if (!result) return
      // A pending write can finish after more edits or a project switch.
      // Only the exact snapshot sent to that file is clean.
      if (result.target)
        setFiles((old) => new Map(old).set(session, { ...result.target, baseline: snapshot }))
      notify(result.message)
    } catch (err) {
      notify(
        'Save failed. ' +
          (err.name === 'NotFoundError'
            ? 'File not found. Use Save as… to choose a new location.'
            : err.message),
      )
    } finally {
      setWriting(false)
    }
  }
  async function save(type) {
    setMenu('')
    try {
      if (emptyProject) {
        notify('Create a canvas before exporting a diagram.')
        return
      }
      if (type === 'csv') exportCSV(doc)
      else await exportDiagram(canvas.current?.getGraph(), doc.name, type, actionHighlight, junctionArrows)
    } catch (err) {
      notify('Export failed. ' + err.message)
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
    function check(event) {
      if (event.type === 'storage' && event.key !== STORAGE && event.key !== null) return
      try {
        if (!writer.current()) setStorageStatus('stale')
      } catch {
        setStorageStatus('failed')
      }
    }
    window.addEventListener('storage', check)
    window.addEventListener('pageshow', check)
    return () => {
      window.removeEventListener('storage', check)
      window.removeEventListener('pageshow', check)
    }
  }, [writer])
  useEffect(() => {
    if (recovery && doc === firstDoc.current) {
      notify('Could not load the local project. A blank canvas opened. Your original data is still saved.')
      return
    }
    recovery = false
    const previous = lastCanvas.current
    const changed =
      !previous ||
      previous.doc !== doc ||
      previous.activeId !== activeId ||
      previous.firstCanvas !== firstCanvas
    lastCanvas.current = { doc, activeId, firstCanvas }
    const metadata = {
      _activeVersionId: activeId || undefined,
      _firstCanvas: firstCanvas,
      _fileToken: target?.token,
      _jsonDirty: projectDirty,
      _cloud: cloud.target,
    }
    let live = true
    writer
      .write(changed ? doc : null, metadata, changed && !!previous, () => setStorageStatus('saving'))
      .then(
        (result) => {
          if (result === 'recovered')
            notify('Another tab edited this workspace. Its previous canvas is in Local copies.')
          if (live) setStorageStatus(result)
        },
        () => live && setStorageStatus('failed'),
      )
    return () => {
      live = false
    }
  }, [doc, activeId, firstCanvas, target, projectDirty, cloud.target, writer])
  const projectTitle = cloud.target?.renameTo || cloud.target?.name || doc.name
  useEffect(() => {
    document.title = projectTitle + ' · SM Board'
  }, [projectTitle])
  useEffect(() => {
    const key = (e) => {
      if (editing || e.isComposing || modal || tabs.busy) return
      const mod = e.ctrlKey || e.metaKey
      const k = e.key.toLowerCase()
      if (mod && k === 's') {
        e.preventDefault()
        saveProject(doc, e.shiftKey)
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
      if (k === '?' && !mod && !e.altKey) {
        e.preventDefault()
        popup('help')
        return
      }
      if (emptyProject) {
        if (k === 'escape') setMenu('')
        return
      }
      if (mod && k === 'a') {
        e.preventDefault()
        canvas.current?.cancel()
        choose(selectIds(doc.states.map((n) => n.id)))
        return
      }
      if (mod && k === 'g' && idsOf(selection).length) {
        e.preventDefault()
        const ids = idsOf(selection)
        if (doc.texts.some((t) => ids.includes(t.id))) {
          notify('Only states can be grouped.')
          return
        }
        const next = groupSelection(doc, ids, e.shiftKey)
        if (next !== doc) {
          commit(next)
          canvas.current?.cancel()
          notify(e.shiftKey ? 'Group removed.' : 'Created ' + next.groups.at(-1).name)
        } else if (!e.shiftKey && selection.kind !== 'multi') notify('Select at least two states first.')
        return
      }
      if (mod || (e.altKey && k !== 'escape')) return
      if (k === 'escape') {
        if (menu) setMenu('')
        else {
          canvas.current?.cancel()
          choose(null)
        }
      }
      if (menu) return
      if (k === 'delete' || k === 'backspace') {
        e.preventDefault()
        remove()
      }
      if (k === 'f') canvas.current?.fit()
      if (['v', 'h', 's', 't', 'b', 'g'].includes(k))
        canvas.current?.changeMode(
          { v: 'select', h: 'pan', s: 'add', t: 'connect', b: 'text', g: 'global' }[k],
        )
      if (k === '=' || k === '+') canvas.current?.zoomBy(0.1)
      if (k === '-') canvas.current?.zoomBy(-0.1)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  // Preserve the JSON baseline even when the cloud status replaces the dot.
  const showSaveDot = !cloud.target && (projectDirty || inlineDirty)
  const stale = storageStatus === 'stale'
  const synced = !stale && storageStatus !== 'failed' && !tabs.writeFailed
  const fileAction = target
    ? 'Save to ' + target.handle.name
    : canSaveFiles()
      ? 'Save as a JSON file'
      : 'Download a JSON copy'
  const lint = useFsmLint(doc, session, activeId, commit, notify)
  const openEncoding = (focusId) => popup('encoding', { focusId })
  function locateIssue(target) {
    const { kind, id } = target
    if (kind === 'encoding') return openEncoding(id)
    if (kind === 'signal') return manage(id)
    if (kind === 'output') return popup('signals', { cell: target })
    if (kind === 'project') {
      choose(null)
      setSidebar(true)
      return
    }
    if (!canvas.current?.locateIssue(target)) return popup('transitions')
    choose(kind === 'edge' ? { kind, id, label: true } : { kind, id }, false, true)
    if (compact) setSidebar(false)
  }
  const sidebarProps = {
    openEncoding,
    saveProject,
    ...flow,
    editNote: editText,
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
    locate: (id) => canvas.current?.focus(id),
  }
  return (
    <div className="app">
      <header className="top" inert={tabs.busy}>
        <Logo reveal={cloud.reveal} />
        <i className="split brand-split" />
        <div className="menu-host project">
          <button
            aria-label="Project menu"
            className="project-title"
            title={projectTitle}
            aria-expanded={menu === 'project'}
            onClick={() => setMenu(menu === 'project' ? '' : 'project')}
          >
            <span className="truncate">{projectTitle}</span>
            <ChevronDown size={15} />
          </button>
          <span
            className={'save-status' + (!synced ? ' warning' : '')}
            onClick={cloud.reveal}
            title={
              synced
                ? (cloud.syncing
                    ? 'Cloud Sync is on for this project. '
                    : 'Autosave only updates this browser. ') +
                  fileAction +
                  ' with Ctrl S or ⌘ S.'
                : stale
                  ? 'Another tab changed this draft. Save a JSON copy before reloading.'
                  : 'Browser storage is unavailable or full. Use Save to keep a JSON copy.'
            }
            aria-live="polite"
          >
            {synced ? (
              storageStatus === 'saving' ? (
                'Saving in browser…'
              ) : (
                cloud.status || (
                  <>
                    <span>Autosaved in browser</span>
                    <span className="short-status">Browser only</span>
                  </>
                )
              )
            ) : (
              <>
                <TriangleAlert size={13} />
                {stale ? 'Draft changed elsewhere' : 'Unsaved'}
              </>
            )}
          </span>
          {menu === 'project' && (
            <div className="popup" role="menu">
              <MenuItem icon={FilePlus2} action={() => popup('new')}>
                New project
              </MenuItem>
              <MenuItem icon={PencilLine} action={() => popup('rename')}>
                Rename
              </MenuItem>
              <MenuItem icon={FolderOpen} action={importProject}>
                Import project <small>JSON</small>
              </MenuItem>
              {!embedded && location.protocol !== 'file:' && (
                <MenuItem icon={Copy} action={() => popup('copies')}>
                  Local copies
                </MenuItem>
              )}
              {cloud.menu}
              <MenuItem icon={FileJson2} action={() => saveProject(doc, true)} end="Ctrl Shift S">
                Save as…
              </MenuItem>
              <MenuItem icon={History} action={() => popup('versions')}>
                Version history
              </MenuItem>
              <hr />
              <a
                role="menuitem"
                href="https://github.com/XavierGuCN/SM-Board"
                target="_blank"
                rel="noopener noreferrer"
                title="Open SM Board on GitHub in a new tab"
                onClick={() => setMenu('')}
              >
                <ExternalLink size={16} />
                GitHub
              </a>
              <MenuItem icon={CircleHelp} action={() => popup('help')} end="?">
                Help
              </MenuItem>
            </div>
          )}
        </div>
        <input
          type="file"
          hidden
          ref={file}
          accept=".json,application/json"
          onChange={(event) => {
            const selected = event.target.files[0]
            event.target.value = ''
            if (selected) importFile(selected)
          }}
        />
        <div className="push" />
        {cloud.toolbar}
        <div className="themes" role="group" aria-label="Theme">
          <button
            aria-label="Light theme"
            title="Light theme"
            aria-pressed={theme === 'light'}
            onClick={() => setTheme('light')}
          >
            <Sun size={15} />
            <span>Light</span>
          </button>
          <button
            aria-label="Dark theme"
            title="Dark theme"
            aria-pressed={theme === 'dark'}
            onClick={() => setTheme('dark')}
          >
            <Moon size={15} />
            <span>Dark</span>
          </button>
        </div>
        <div className="history">
          <button
            className="square-btn"
            aria-label="Undo"
            title="Undo (Ctrl Z)"
            disabled={!undoRef.current.length}
            onClick={() => history(false)}
          >
            <Undo2 size={18} />
          </button>
          <button
            className="square-btn"
            aria-label="Redo"
            title="Redo (Ctrl Shift Z)"
            disabled={!redoRef.current.length}
            onClick={() => history(true)}
          >
            <Redo2 size={18} />
          </button>
        </div>
        <i className="split right-split" />
        <button
          className="outline-btn manage"
          aria-label="Transition table"
          title="Transition table"
          onClick={() => popup('transitions')}
        >
          <ListTree size={16} />
          <span>Transition table</span>
        </button>
        <button
          className="outline-btn manage coverage-action"
          aria-label="Transition coverage"
          title="Transition coverage"
          onClick={() => popup('coverage')}
        >
          <Grid3X3 size={16} />
          <span>Transition coverage</span>
        </button>
        <button
          className="outline-btn manage"
          title="Output signals"
          aria-label="Output signals"
          onClick={() => manage(null)}
        >
          <Table2 size={16} />
          <span>Output signals</span>
        </button>
        <button
          className="outline-btn fsm-launch"
          aria-label="Generate FSM code"
          title="Generate FSM code"
          onClick={() => popup('fsm-code')}
        >
          <CodeXml size={17} />
          <span>Generate FSM code</span>
        </button>
        <button
          className="primary save-project"
          aria-label="Save"
          aria-description={showSaveDot ? 'Unsaved changes to the JSON file' : undefined}
          title={fileAction + ' (Ctrl S)' + (showSaveDot ? ' · Unsaved JSON changes' : '')}
          disabled={writing}
          onClick={() => saveProject()}
        >
          <Save size={16} />
          <span>{writing ? 'Saving…' : 'Save'}</span>
          {showSaveDot && <i className="save-dot" aria-hidden="true" />}
        </button>
        {!embedded && location.protocol !== 'file:' && (
          <button
            className="outline-btn share-project"
            aria-label="Share"
            title="Share project"
            onClick={() => popup('share')}
          >
            <Share2 size={16} />
            <span>Share</span>
          </button>
        )}
        <div className="menu-host">
          <button
            className="outline-btn export"
            aria-label="Export"
            aria-expanded={menu === 'export'}
            onClick={() => setMenu(menu === 'export' ? '' : 'export')}
          >
            <Download size={16} />
            <span>Export</span>
            <ChevronDown size={14} />
          </button>
          {menu === 'export' && (
            <div className="popup export-menu" role="menu">
              <MenuItem icon={CodeXml} action={() => popup('fsm-code')} end="SV">
                Generate FSM code
              </MenuItem>
              {!emptyProject && (
                <>
                  <hr />
                  <MenuItem icon={Image} action={() => save('png')} end="PNG">
                    State diagram
                  </MenuItem>
                  <MenuItem icon={FileCode2} action={() => save('svg')} end="SVG">
                    Vector diagram
                  </MenuItem>
                  <MenuItem icon={FileSpreadsheet} action={() => save('csv')} end="CSV">
                    Output signals
                  </MenuItem>
                </>
              )}
            </div>
          )}
        </div>
      </header>
      {emptyProject ? (
        <ProjectStart
          key={session}
          defaultName={tabs.defaultName}
          create={createCanvas}
          open={importProject}
          busy={tabs.busy || tabs.starting}
        />
      ) : (
        <div
          className={lint.open ? 'main lint-split' : 'main'}
          inert={tabs.busy}
          style={lint.open ? { '--lint-height': lint.height + '%' } : undefined}
        >
          <Canvas
            {...sidebarProps}
            ref={canvas}
            lint={lint}
            editing={editing}
            editText={editText}
            setInlineDirty={setInlineDirty}
            importProject={importProject}
            saveProject={saveProject}
            closeEditor={() => setEditing(null)}
            notify={notify}
            compact={compact}
            sidebar={sidebar}
            openSidebar={() => {
              setSidebar(true)
            }}
            help={() => popup('help')}
          />
          {!editing && sidebar && compact && (
            <button aria-label="Close sidebar" className="scrim" onClick={() => setSidebar(false)} />
          )}
          {sidebar && (!editing || (!compact && editing.field === 'code')) && <Sidebar {...sidebarProps} />}
          {lint.open && (
            <LintPanel lint={lint} doc={doc} locate={locateIssue} canClose={!modal && !menu && !editing} />
          )}
        </div>
      )}
      <VersionBar key={'tabs-' + session} {...tabs.props} />
      {cloud.dialog}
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
          currentProjectOnly={isCopy}
          activeId={activeId}
          firstCanvas={firstCanvas}
          compareId={modal.compareId}
          onDelete={tabs.remove}
          doc={doc}
          close={close}
          restore={(snapshot) => {
            if (snapshot.projectId === doc.projectId) replace(snapshot, activeId, session)
            else replace(snapshot)
            notify(
              emptyProject
                ? 'Version restored.'
                : 'Version restored. Your previous work was saved separately.',
            )
          }}
        />
      )}
      {modal?.type === 'transitions' && (
        <TransitionTable
          doc={doc}
          commit={commit}
          close={close}
          compact={compact}
          remove={deleteItem}
          history={history}
          canUndo={!!undoRef.current.length}
          canRedo={!!redoRef.current.length}
          onCreate={(next, id) => {
            commit(next)
            if (id)
              requestAnimationFrame(() => {
                if (!doc.states.length) canvas.current?.fit(true)
                else canvas.current?.focus(id)
              })
          }}
        />
      )}
      {modal?.type === 'coverage' && <TransitionCoverage doc={doc} close={close} />}
      {modal?.type === 'fsm-code' && <FsmCodeDialog doc={doc} close={close} openEncoding={openEncoding} />}
      {modal?.type === 'encoding' && (
        <StateEncoding doc={doc} commit={commit} close={close} focusId={modal.focusId} />
      )}
      {modal?.type === 'share' && (
        <ShareDialog emptyProject={emptyProject} doc={doc} theme={theme} close={close} Dialog={Dialog} />
      )}
      {modal?.type === 'copies' && (
        <Dialog title="Local copies" close={close}>
          <LocalCopies />
        </Dialog>
      )}
      {modal?.type === 'signals' && (
        <SignalManager
          doc={doc}
          initial={modal.id}
          cell={modal.cell}
          onClose={close}
          onSave={(next) => {
            commit(next)
            close()
          }}
        />
      )}
      {modal?.type === 'order' && (
        <Dialog title="State order" close={close}>
          <StateOrder
            doc={doc}
            close={close}
            save={(draft, arrange) => {
              close()
              canvas.current?.cancel()
              if (arrange) {
                commit(layoutStates({ ...draft, useStateOrder: true }))
                requestAnimationFrame(() => canvas.current?.fit(true))
                notify('States arranged vertically in list order.')
              } else {
                commit(draft)
                notify('States renumbered in list order. Positions unchanged.')
              }
            }}
          />
        </Dialog>
      )}
      {modal?.type === 'help' && <Help close={close} />}
      {['new', 'rename'].includes(modal?.type) && (
        <ProjectForm
          name={projectTitle}
          create={modal.type === 'new'}
          close={close}
          save={(name) => {
            if (modal.type === 'new') replace(blank(name), 0, uid(), undefined, null)
            else {
              cloud.rename(name)
              commit({ ...doc, name }, undefined, activeId, session, true)
              close()
            }
          }}
        />
      )}
      {modal?.type === 'confirm' && (
        <Dialog title={modal.title} close={() => !modal.busy && close()}>
          <p className="helper">{modal.text}</p>
          <p className="import-destination">
            {modal.target ? (
              <>
                Autosave keeps changes in this browser. <strong>Save</strong> writes them back to{' '}
                <strong>{modal.target.handle.name}</strong>.
              </>
            ) : modal.versions ? (
              <>Save creates a separate project file. Your history backup stays unchanged.</>
            ) : (
              <>The original JSON file won’t change. Save creates a new copy.</>
            )}
          </p>
          {modal.error && <p role="alert">{modal.error}</p>}
          <div className="actions">
            <button className="outline-btn" disabled={modal.busy} onClick={close}>
              Cancel
            </button>
            <button className="primary" disabled={modal.busy} onClick={confirmReplace}>
              {modal.busy ? 'Importing…' : modal.title}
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
const packageName = !embedded && query.get('pack')?.trim()
const requestedProject = !embedded && (packageName || query.get('export')?.trim())
const root = createRoot(document.getElementById('root'))
if (!embedded && location.pathname.startsWith('/s/')) {
  root.render(
    <DisplayPreferences>
      <SharedPage id={location.pathname.slice(3)} logo={<Logo />} initialTheme={initialTheme} />
    </DisplayPreferences>,
  )
} else if (requestedProject && !isCopy) {
  root.render(<ProjectDownload name={requestedProject} storageKey={STORAGE} packaging={!!packageName} />)
} else {
  load().then((initial) =>
    root.render(
      initial ? (
        <DisplayPreferences remember>
          <App initial={initial} />
        </DisplayPreferences>
      ) : (
        <Landing logo={<Logo />}>
          <p>This local copy is unavailable in this browser.</p>
        </Landing>
      ),
    ),
  )
}
