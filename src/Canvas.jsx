import { LintSummary, LintOverlay } from './FsmLint'
import React, {
  forwardRef,
  useRef,
  useCallback,
  useState,
  useLayoutEffect,
  useMemo,
  useImperativeHandle,
  useEffect,
} from 'react'
import {
  Hand,
  ListOrdered,
  MousePointer2,
  SquarePlus,
  Minus,
  Plus,
  Focus,
  Maximize2,
  Minimize2,
  PanelRightOpen,
  FolderOpen,
  Workflow,
  Type,
  Globe,
  AlignVerticalSpaceAround,
  X,
  CircleHelp,
} from 'lucide-react'
import { clamp, makeState, uid } from './model'
import { graphOf, layoutStates, previewBranch } from './geometry'
import { useGlobalBadges } from './DisplayPreferences'
import { setJunction } from './junctions.js'
import { junctionDrag, junctionPorts } from './junctionDrag.js'
import { recordPositions } from './reflow'
import { moveText } from './annotations'
import { includesSource, sourceRule, sourceRules, sourceSet, updateSources } from './conditionSources.js'
import { addSuccessor } from './quickAdd.js'
import { appendState } from './tableCreation.js'
import { arrowPositions, nearArrow, QuickArrows } from './QuickArrows'
import { LayoutGuides } from './LayoutGuides'
import InlineEditor, { renderNote } from './InlineEditor'
import { fieldAt } from './inlineText'
import CanvasComments from './CanvasComments'
import { Drawing } from './Graph'
import { Outline } from './Shape'
import { StateMenu } from './StateMenu'
import { TransitionMenu } from './TransitionMenu'
import { segmentAlignment, segmentAt, segmentPatch, segmentReferences } from './segments'
import { AlignmentGuides, GapLabel, EdgeEditor, LabelPositionHint } from './EditingLayer'
import { dragLayout, measureGap } from './snapping'
import { slideLabel } from './labelPosition'
import {
  attachment,
  controlPatch,
  changedEdge,
  edgeEndPatch,
  idsOf,
  inRect,
  nodeAt,
  pointAt,
  selectIds,
} from './editing'

// A fork can only gain another destination state. A merge can also
// accept a global condition as a source, in either drag direction.
function canJoin(node, incoming) {
  return node && (node.kind !== 'text' || (incoming && node.role === 'global'))
}

// A frame selection exposes the same tools as a multi-selection, but its
// members remain independent targets for dragging and context menus.
function selectFrame(group) {
  return { kind: 'multi', ids: group.ids, frameId: group.id }
}

function LinkIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="5" cy="18.5" r="2.5" />
      <path d="M7 16.5 20 3.5M11 3.5h9v9" />
    </svg>
  )
}

export function ZoomBar({ view, zoomTo, fit, full, fullscreen }) {
  return (
    <div className="zoom-bar floating">
      <button aria-label="Zoom out" title="Zoom out (-)" onClick={() => zoomTo(view.z - 0.1)}>
        <Minus size={17} />
      </button>
      <button className="readout" title="Reset to 100%" onClick={() => zoomTo(1)}>
        {view.z < 0.005 ? '<1' : Math.round(view.z * 100)}%
      </button>
      <button aria-label="Zoom in" title="Zoom in (+)" onClick={() => zoomTo(view.z + 0.1)}>
        <Plus size={17} />
      </button>
      <i className="split" />
      <button aria-label="Fit to view" title="Fit to view (F)" onClick={() => fit()}>
        <Focus size={18} />
      </button>
      {document.fullscreenEnabled && (
        <button
          title={full ? 'Exit fullscreen' : 'Enter fullscreen'}
          aria-label="Toggle fullscreen"
          onClick={fullscreen}
        >
          {full ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
        </button>
      )}
    </div>
  )
}

export function MiniMap({ graph, view, size, move }) {
  const b = graph.bounds
  const ref = useRef(null)
  const factor = Math.min(135 / b.width, 69 / b.height)
  const x0 = b.x - 78 / factor,
    y0 = b.y - 44 / factor
  function update(e) {
    const r = ref.current.getBoundingClientRect()
    const ratio = r.width / 156
    const a = (e.clientX - r.left) / ratio,
      d = (e.clientY - r.top) / ratio
    move({ ...view, x: size.w / 2 - (x0 + a / factor) * view.z, y: size.h / 2 - (y0 + d / factor) * view.z })
  }
  return (
    <div className="mini-wrap">
      <svg
        ref={ref}
        className="minimap"
        viewBox="0 0 156 88"
        width="156"
        height="88"
        aria-label="Minimap, drag to pan"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          update(e)
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) update(e)
        }}
      >
        <g transform={`scale(${factor}) translate(${-x0} ${-y0})`}>
          {[...graph.junctions, ...graph.edges].map((e) => (
            <path key={e.key ?? e.id} d={e.path} stroke="var(--edge)" strokeWidth={1 / factor} fill="none" />
          ))}
          {graph.nodes.map((n) => (
            <Outline
              key={n.id}
              node={n}
              transform={`translate(${n.left} ${n.top})`}
              fill={n.tint || 'var(--muted)'}
              fillOpacity=".45"
              stroke={n.tint || 'var(--soft)'}
              strokeOpacity=".82"
              strokeWidth={1 / factor}
            />
          ))}
          <rect
            x={-view.x / view.z}
            y={-view.y / view.z}
            width={size.w / view.z}
            height={size.h / view.z}
            stroke="var(--soft)"
            strokeOpacity=".5"
            strokeWidth={1 / factor}
            fill="var(--soft)"
            fillOpacity=".035"
            rx={4 / factor}
          />
        </g>
      </svg>
    </div>
  )
}

export function calculateView(b, size, auto = false, fitEntireDiagram = false) {
  const tight = size.w < 825,
    top = 88,
    bottom = 82
  const maxHeight = Math.max(130, size.h - top - bottom)
  const scale = Math.min((size.w - (tight ? 38 : 84)) / b.width, maxHeight / b.height)
  const z = fitEntireDiagram
    ? Math.min(scale, 1.5)
    : clamp(Math.floor(100 * scale) / 100, 0.045, auto ? (size.w > 1270 ? 1.15 : 1) : 1.5)
  // Open a long sequence at a legible scale. Explicit Fit still shows the entire project.
  const readable = Math.min((size.w - 38) / b.width, size.w < 650 ? 0.6 : 0.78)
  if (auto && b.height > size.h * 1.45 && z < readable) {
    return { x: size.w / 2 - b.x * readable, y: top - b.top * readable, z: readable }
  }
  return { x: size.w / 2 - b.x * z, y: (size.h + top - bottom) / 2 - b.y * z, z }
}
const Canvas = forwardRef(function Canvas(
  {
    doc,
    commit,
    selection,
    choose,
    remove,
    sidebar,
    openSidebar,
    lint,
    help,
    notify,
    compact,
    openOrder,
    showFlow,
    editing,
    editText,
    setInlineDirty,
    importProject,
    saveProject,
    closeEditor,
  },
  ref,
) {
  const host = useRef(null),
    gesture = useRef(null),
    lastHit = useRef(null),
    points = useRef(new Map())
  const size = useRef({ w: 0, h: 0 }),
    viewRef = useRef({ x: 0, y: 0, z: 1 })
  const [mode, setMode] = useState('select'),
    [space, setSpace] = useState(false)
  const [camera, display] = useState(viewRef.current),
    [ghost, setGhost] = useState(null),
    [from, setFrom] = useState('')
  const [drag, setDrag] = useState(null),
    [moving, setMoving] = useState(false)
  const [full, setFull] = useState(false)
  const [hoverId, setHoverId] = useState(null)
  const [contextMenu, setContextMenu] = useState(null)
  const closeMenu = useCallback(() => setContextMenu(null), [])
  const fitted = useRef(true)
  const sourcePort = useRef({})
  const [pendingSources, setPendingSources] = useState([])
  const [rect, setRect] = useState(null)
  const [preview, setPreview] = useState(null)
  const [textDraft, setTextDraft] = useState(null)
  const { enabled: showGlobalBadges } = useGlobalBadges()
  const graph = useMemo(() => {
    const draft = preview?.junction
      ? setJunction(doc, preview.junction, preview.data)
      : preview?.data
        ? changedEdge(doc, preview.id, preview.data)
        : (textDraft ?? doc)
    return graphOf(draft, drag, showGlobalBadges)
  }, [doc, drag, preview, textDraft, showGlobalBadges])
  // Rows expand downwards. When dragging a merge above its owner, pin
  // the owner on screen so the dot moves with the pointer. Keep local()
  // in the original camera coordinates throughout the gesture.
  const owner = preview?.fixedOwner
  const movedOwner = owner && graph.nodes.find((n) => n.id === owner.id)
  const panY = movedOwner ? owner.y - movedOwner.y : 0
  const view = panY ? { ...camera, y: camera.y + panY * camera.z } : camera
  const hoverNode =
    !editing &&
    !contextMenu &&
    mode === 'select' &&
    !space &&
    !drag &&
    !ghost &&
    !moving &&
    !rect &&
    !preview &&
    hoverId &&
    graph.nodes.find((n) => n.id === hoverId && n.kind !== 'text')
  const arrows = useMemo(() => arrowPositions(hoverNode, graph, view.z), [hoverNode, graph, view.z])
  const graphRef = useRef(graph)
  graphRef.current = graph
  function move(v, fit = false) {
    setHoverId(null)
    viewRef.current = v
    display(v)
    fitted.current = fit
  }
  function fit(auto = false) {
    move(calculateView(graphRef.current.bounds, size.current, auto), true)
  }
  function focus(id, center = false) {
    const n = graphRef.current.nodes.find((n) => n.id === id)
    if (!n) return
    const v = viewRef.current
    const w = size.current.w,
      h = size.current.h
    const maxZoom = n.role === 'global' ? Math.min(1.4, (w - 50) / n.w) : 1.4
    const z = Math.max(0.045, Math.min(maxZoom, Math.max(0.85, v.z)))
    if (
      center ||
      v.z < 0.82 ||
      n.left * z + v.x < 25 ||
      n.right * z + v.x > w - 20 ||
      n.top * z + v.y < 84 ||
      n.bottom * z + v.y > h - 70
    ) {
      const y = h / 2 - n.y * z
      // Keep the first lines of a tall condition below the toolbar.
      move({ x: w / 2 - n.x * z, y: center ? Math.max(y, 84 - n.top * z) : y, z })
    }
  }
  function locateIssue({ kind, id }) {
    const edge = kind === 'edge'
    const obj = (edge ? graphRef.current.edges : graphRef.current.nodes).find((n) => n.id === id)
    if (!obj) return false
    const { w, h } = size.current
    const { x, y } = edge ? obj.mid : obj
    const v = viewRef.current
    const top = Math.min(h * 0.37, w < 565 ? 110 : 84),
      bottom = Math.min(h * 0.26, 70)
    const width = edge ? obj.labelWidth || 16 : obj.w,
      height = edge ? obj.labelHeight || 16 : obj.h
    const z = Math.max(0.045, Math.min(v.z, (w - 70) / width, (h - top - bottom) / height))
    const px = x * z + v.x,
      py = y * z + v.y
    if (
      z !== v.z ||
      px - (width * z) / 2 < 34 ||
      px + (width * z) / 2 > w - 34 ||
      py - (height * z) / 2 < top ||
      py + (height * z) / 2 > h - bottom
    )
      move({ x: w / 2 - x * z, y: (h + top - bottom) / 2 - y * z, z })
    return true
  }
  function jumpToCondition(id) {
    // Keep a collapsed sidebar closed so it cannot cover the destination.
    choose({ kind: 'text', id }, false, true)
    focus(id, true)
  }
  function zoomTo(newZoom, px = size.current.w / 2, py = size.current.h / 2) {
    const v = viewRef.current,
      z = clamp(newZoom, 0.045, 3)
    move({ x: px - ((px - v.x) * z) / v.z, y: py - ((py - v.y) * z) / v.z, z })
  }
  function changeMode(m) {
    closeMenu()
    if (m === 'global' && mode !== 'global') {
      const selected = new Set(idsOf(selection))
      setPendingSources(doc.states.filter((s) => selected.has(s.id)).map((s) => s.id))
    }
    setHoverId(null)
    sourcePort.current = {}
    setFrom('')
    setGhost(null)
    setMode(m)
    if (m === 'connect' || m === 'add' || m === 'text' || m === 'global') choose(null)
  }
  function arrange() {
    commit(layoutStates(doc))
    changeMode('select')
    requestAnimationFrame(() => fit(true))
    notify(doc.useStateOrder ? 'Arranged vertically in state order' : 'Arranged vertically in transition order')
  }
  const cancel = () => {
    changeMode('select')
    gesture.current = null
    points.current.clear()
    setRect(null)
    setPreview(null)
    setDrag(null)
    setMoving(false)
  }
  useImperativeHandle(ref, () => ({
    fit,
    focus,
    changeMode,
    cancel,
    arrange,
    zoomTo,
    locateIssue,
    getGraph: () => graphRef.current,
    zoomBy: (d) => zoomTo(viewRef.current.z + d),
  }))
  useLayoutEffect(() => {
    let split = false
    const resize = () => {
      const { width: w, height: h } = host.current.getBoundingClientRect(),
        old = size.current
      size.current = { w, h }
      // Splitting the work area must preserve the user's camera, even in fit mode.
      const wasSplit = split
      split = !!host.current.closest('.lint-split')
      if (old.w === w && old.h && old.h !== h && (wasSplit || (split && !fitted.current))) {
        display({ ...viewRef.current })
        return
      }
      if (fitted.current || !old.w) fit(true)
      else {
        const v = viewRef.current
        move({ ...v, x: v.x + (w - old.w) / 2, y: v.y + (h - old.h) / 2 })
      }
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(host.current)
    const wheel = (e) => {
      e.preventDefault()
      const r = host.current.getBoundingClientRect()
      const v = viewRef.current
      const line = e.deltaMode === 1 ? 16 : 1
      const page = e.deltaMode === 2
      if (e.ctrlKey) {
        const amount = (e.deltaY || e.deltaX) * (page ? 240 : line)
        zoomTo(v.z * Math.exp(-amount * 0.00145), e.clientX - r.left, e.clientY - r.top)
      } else {
        // Some platforms already remap a Shift wheel event to deltaX.
        const dx = (e.shiftKey ? e.deltaY || e.deltaX : e.deltaX) * (page ? r.width : line)
        const dy = e.shiftKey ? 0 : e.deltaY * (page ? r.height : line)
        move({ ...v, x: v.x - dx, y: v.y - dy })
      }
      const g = gesture.current
      if (g?.moved) {
        const p = local(e)
        if (g.type === 'rect' || g.type === 'toggle') setRect({ a: g.p, b: p })
        else if (g.type === 'drag') updateDrag(g, p, e.altKey)
        else if (g.type === 'edge' && g.label) updateLabel(g, p, e.altKey)
        else if (g.type === 'grip' && g.grip === 'segment') updateSegment(g, p, e.altKey)
        else if (g.type === 'pan') {
          g.v = viewRef.current
          g.p = p
        } else if (g.type === 'link') setGhost((prev) => prev && { ...prev, ...p })
        else if (g.type === 'junction') updateJunction(g, p, e)
      }
    }
    const key = (e) => {
      const g = gesture.current
      if (g?.type === 'junction' && g.lastPoint && (e.key === 'Alt' || e.key === 'Shift')) {
        e.preventDefault()
        updateJunction(g, g.lastPoint, e)
      } else if (e.key === 'Alt' && g?.lastPoint) {
        e.preventDefault()
        const update = g.type === 'drag' ? updateDrag : g.grip === 'segment' ? updateSegment : updateLabel
        update(g, g.lastPoint, e.type === 'keydown')
      }
      if (
        e.code === 'Space' &&
        !e.target.closest('input,textarea,select,[contenteditable],dialog') &&
        (!e.target.closest('button') || host.current?.matches(':hover'))
      ) {
        e.preventDefault()
        setSpace(e.type === 'keydown')
      } else if (e.code === 'Space' && e.type === 'keyup') setSpace(false)
    }
    const blur = () => {
      setHoverId(null)
      setSpace(false)
      gesture.current = null
      points.current.clear()
      setRect(null)
      setPreview(null)
      setGhost(null)
      setDrag(null)
      setMoving(false)
    }
    const fullscreen = () => setFull(!!document.fullscreenElement)
    host.current.addEventListener('wheel', wheel, { passive: false })
    document.addEventListener('keydown', key)
    document.addEventListener('keyup', key)
    window.addEventListener('blur', blur)
    document.addEventListener('fullscreenchange', fullscreen)
    const el = host.current
    return () => {
      ro.disconnect()
      el.removeEventListener('wheel', wheel)
      window.removeEventListener('blur', blur)
      document.removeEventListener('keydown', key)
      document.removeEventListener('keyup', key)
      document.removeEventListener('fullscreenchange', fullscreen)
    }
  }, [])
  // A visibility toggle should not refit the whole diagram. Keep the reading
  // position when a tall stack grows above the viewport; the zoom stays fixed.
  const previousLayout = useRef(graph)
  useLayoutEffect(() => {
    if (drag) return
    const old = previousLayout.current
    previousLayout.current = graph
    if (old === graph) return
    const v = viewRef.current
    const { w, h } = size.current
    // Keep an expanding frame under its editor. For a line wider than
    // the viewport, center the frame and let the editor scroll the text.
    function reveal(center, width, dy) {
      const inset = Math.min(w / 2, 16 + (width * v.z) / 2)
      const px = center * v.z + v.x
      const dx = clamp(px, inset, w - inset) - px
      if (dx || dy) move({ ...v, x: v.x + dx, y: v.y + dy }, fitted.current)
    }
    const editingLabel = editing?.field === 'label'
    if (editingLabel || selection?.kind === 'edge') {
      const id = editingLabel ? editing.id : selection.id
      const edge = graph.edges.find((e) => e.id === id)
      const before = old.edges.find((e) => e.id === id)
      if (edge && before && (editingLabel || (edge.label !== before.label && edge.labelHeight > 24))) {
        const py = edge.mid.y * v.z + v.y
        const halfH = (edge.labelHeight * v.z) / 2
        reveal(edge.mid.x, edge.labelWidth, Math.max(80 - py + halfH, Math.min(0, h - 70 - py - halfH)))
        if (editingLabel) return
      }
    }
    if (old.nodes.length !== graph.nodes.length) {
      // Bring a newly externalized remark into view without zooming or
      // recentering the rest of the diagram.
      if (selection?.kind === 'state') {
        const note = graph.nodes.find((n) => n.noteFor === selection.id)
        if (note && !old.nodes.some((n) => n.id === note.id)) {
          const dx = Math.max(20 - note.left * v.z - v.x, Math.min(0, w - 20 - note.right * v.z - v.x))
          const dy = Math.max(78 - note.top * v.z - v.y, Math.min(0, h - 64 - note.bottom * v.z - v.y))
          if (dx || dy) move({ ...v, x: v.x + dx, y: v.y + dy }, fitted.current)
        }
      }
      return
    }
    const lookup = new Map(graph.nodes.map((n) => [n.id, n]))
    if (editing && editing.field !== 'note') {
      const id = editing.state ?? editing.id
      const group = editing.kind === 'group'
      const target = group ? graph.groups.find((g) => g.id === id) : lookup.get(id)
      const before = (group ? old.groups : old.nodes).find((n) => n.id === id)
      if (before && target && before.w !== target.w) {
        reveal(target.x, target.w, target.role === 'note' ? 0 : (before.top - target.top) * v.z)
        return
      }
    }
    if (
      !old.nodes.some((n) => {
        const next = lookup.get(n.id)
        return next && n.role !== 'note' && (next.h !== n.h || next.w !== n.w)
      })
    )
      return
    const active = old.nodes.filter(
      (n) =>
        lookup.has(n.id) &&
        n.bottom * v.z + v.y > 65 &&
        n.top * v.z + v.y < h - 45 &&
        n.right * v.z + v.x > 0 &&
        n.left * v.z + v.x < w,
    )
    if (!active.length) return
    const anchor = active.find((n) => n.id === selection?.id) || active.sort((a, b) => a.top - b.top)[0]
    const n = lookup.get(anchor.id)
    const dy = (anchor.top - n.top) * v.z
    // Let a global expression grow from its anchored side. Pan only when
    // the box reaches the viewport edge so typing does not move the board.
    const dx =
      n.role === 'global' && selection?.id === n.id
        ? clamp(0, 16 - n.left * v.z - v.x, w - 16 - n.right * v.z - v.x)
        : (anchor.x - n.x) * v.z
    if (dx || dy) move({ ...v, x: v.x + dx, y: v.y + dy }, fitted.current)
  }, [graph, drag])
  useEffect(() => {
    const key = sourcePort.current.junctionKey
    if (
      from &&
      (!graph.nodes.some((s) => s.id === from) || (key && !graph.junctions.some((j) => j.key === key)))
    )
      changeMode('select')
  }, [doc, from])
  function local(e) {
    const r = host.current.getBoundingClientRect(),
      v = viewRef.current
    const px = e.clientX - r.left,
      py = e.clientY - r.top
    return { x: (px - v.x) / v.z, y: (py - v.y) / v.z, px, py }
  }
  function add(p) {
    if (mode === 'text' || mode === 'global') {
      const note = mode === 'text'
      const box = {
        id: uid(),
        text: '',
        x: Math.round(p.x),
        y: Math.round(p.y),
        role: note ? 'note' : 'global',
        ...(note ? { border: 'solid' } : { sourceIds: pendingSources }),
      }
      commit({ ...doc, texts: [...doc.texts, box] })
      choose({ kind: 'text', id: box.id }, true)
      changeMode('select')
      return
    }
    const state = makeState(doc, { x: Math.round(p.x), y: Math.round(p.y) })
    commit(appendState(doc, state, graph.nodes))
    if (!graph.nodes.length) requestAnimationFrame(() => fit(true))
    choose({ kind: 'state', id: state.id }, true)
    changeMode('select')
  }
  function quickAdd(id, side) {
    const { next, id: nextId } = addSuccessor(doc, graph, id, side)
    setHoverId(null)
    lastHit.current = null
    commit(next)
    choose({ kind: 'state', id: nextId }, false, compact)
    // Keep the zoom and enough room for the next set of arrows.
    requestAnimationFrame(() => {
      const box = graphRef.current.nodes.find((n) => n.id === nextId)
      if (!box) return
      const v = viewRef.current
      const { w, h } = size.current
      const dx = Math.max(44 - box.left * v.z - v.x, Math.min(0, w - 44 - box.right * v.z - v.x))
      const dy = Math.max(116 - box.top * v.z - v.y, Math.min(0, h - 106 - box.bottom * v.z - v.y))
      move({ ...v, x: v.x + dx, y: v.y + dy })
    })
  }
  function beginLink(node, source) {
    setFrom(node)
    sourcePort.current = source
    setMode('connect')
    choose(null)
  }
  function connect(a, b, src = {}, dst = {}) {
    // The user can start the gesture on a merge dot. That port is the
    // destination of the new transition, regardless of drag direction.
    if (src.incoming) [a, b, src, dst] = [b, a, dst, src]
    if (src.junctionKey || dst.junctionKey) {
      const source = graph.nodes.find((n) => n.id === a)
      const target = graph.nodes.find((n) => n.id === b)
      if (a === b || !canJoin(source, dst.incoming) || !canJoin(target, false)) {
        notify(
          dst.incoming
            ? 'Choose another state or a global condition as the source.'
            : 'Choose a different state as the branch target.',
        )
        return
      }
    }
    if (doc.texts.some((t) => t.role === 'note' && (t.id === a || t.id === b))) {
      notify('To connect a condition to a state, use Global condition.')
      return
    }
    const isText = (id) => doc.texts.some((t) => t.id === id)
    if (isText(b)) {
      if (isText(a)) {
        notify('Connect the global condition to a state.')
        return
      }
      ;[a, b, src, dst] = [b, a, dst, src]
    }
    const edge = { from: a, to: b, label: '', id: uid() }
    if ((src.port && src.port !== 'auto') || (dst.port && dst.port !== 'auto')) {
      Object.assign(edge, {
        fromPort: src.port || 'auto',
        toPort: dst.port || 'auto',
        fromRatio: src.ratio,
        toRatio: dst.ratio,
      })
    }
    commit({ ...doc, transitions: [...doc.transitions, edge] })
    choose({ kind: 'edge', id: edge.id }, true)
    changeMode('select')
  }
  function updateLabel(g, p, bypass) {
    g.lastPoint = p
    setPreview(slideLabel(g, p, viewRef.current.z, bypass))
  }
  function updateDrag(g, p, bypass) {
    g.lastPoint = p
    const layout = dragLayout(g, p, viewRef.current.z, bypass)
    g.references = layout.references
    setDrag(layout)
  }
  function segmentAtPoint(g, p, bypass) {
    const { edge, index } = g
    const dx = p.x - g.p.x,
      dy = p.y - g.p.y,
      zoom = viewRef.current.z
    const { snap = null, guides } = bypass ? {} : segmentAlignment(edge, index, dx, dy, zoom, g.references)
    const data = segmentPatch(edge, index, dx, dy, zoom, snap)
    return { id: edge.id, data, snapPort: snap?.port, segmentAxis: edge.segments[index].axis, guides }
  }
  function updateSegment(g, p, bypass) {
    g.lastPoint = p
    setPreview(segmentAtPoint(g, p, bypass))
  }
  function patchAt(g, p) {
    const { edge, grip, index } = g
    if (g.endpoint)
      return edgeEndPatch(edge, grip, nodeAt(graph.nodes, p, viewRef.current.z), p, viewRef.current.z)
    const initial = edge.handles[index]
    const pos = { x: initial.x + (p.x - g.p.x), y: initial.y + (p.y - g.p.y) }
    return controlPatch(edge, index, pos)
  }
  function updateJunction(g, p, e) {
    g.lastPoint = p
    const layout = junctionDrag(g, p, viewRef.current.z, e)
    const reflow = (g.touchesFrame || g.root.trunkAxis) && !g.linkOnly && !layout.dest
    if ((!g.source || reflow) && !layout.pinning) {
      // A drop over a state still previews a new connection. Elsewhere
      // preview the full grouped layout, including the shifted rows.
      setGhost(null)
      const fixedOwner = reflow && g.nodes.find((n) => n.id === (g.root.to ?? g.root.from))
      setPreview({ junction: g.root, id: g.id, data: layout.data, guides: layout.guides, fixedOwner })
      return
    }
    setPreview(null)
    setGhost({ from: g.root.to ?? g.root.from, ...portOf(g.junction), ...p, ...layout })
  }
  function portOf(junction) {
    return {
      port: junction.side,
      ratio: junction.ratio,
      junctionKey: junction.key,
      incoming: junction.incoming,
    }
  }
  const selectedFrame = selection?.frameId && graph.groups.some((g) => g.id === selection.frameId)
  function openContextMenu(e) {
    const global = e.target.closest('.global-box')?.dataset.text
    const state = e.target.closest('[data-state]')?.dataset.state
    const groupId = e.target.closest('[data-group]')?.dataset.group
    const junctionKey = e.target.closest('[data-junction]')?.dataset.junction
    const edgeIds = junctionKey && graph.junctions.find((j) => j.key === junctionKey)?.edgeIds
    const wire = e.target.closest('[data-edge]')
    const edgeId = wire?.dataset.edge ?? e.target.closest('[data-editor]')?.dataset.editor
    const selectedGlobal = global && selection?.kind === 'multi' && selection.ids.includes(global)
    if (!selectedGlobal && !state && !groupId && !edgeId && !edgeIds?.length) return
    e.preventDefault()
    if (gesture.current) return
    let target
    if (selectedGlobal) target = selection
    else if (edgeId || edgeIds?.length) {
      const active = selection?.kind === 'edge' && edgeIds?.includes(selection.id)
      target = { kind: 'edge', id: edgeId ?? (active ? selection.id : edgeIds[0]) }
    } else if (groupId) {
      target = selectFrame(graph.groups.find((g) => g.id === groupId))
    } else {
      const keep = !e.altKey && !selectedFrame && idsOf(selection).includes(state)
      target = keep ? selection : { kind: 'state', id: state }
    }
    if (!target) return
    changeMode('select')
    lastHit.current = null
    if (target !== selection) choose(target, false, true)
    const label = wire?.querySelector('.edge-bg')?.getBoundingClientRect()
    setContextMenu({ x: e.clientX, y: e.clientY, selection: target, edgeIds, label })
  }
  function chooseSharedEdge(id) {
    const target = { kind: 'edge', id }
    choose(target, false, true)
    setContextMenu({ ...contextMenu, selection: target })
  }
  // A compact inspector would cover the second tap. Select immediately,
  // but defer opening a closed inspector until the double-click window ends.
  const pendingOpen = useRef()
  useEffect(() => () => clearTimeout(pendingOpen.current), [doc, mode, editing, compact])
  function inspect(next) {
    choose(next, false, !sidebar)
    if (!sidebar && compact) pendingOpen.current = setTimeout(() => choose(next), 320)
  }
  function confirmClock(id) {
    clearTimeout(pendingOpen.current)
    commit(changedEdge(doc, id, { oneClockConfirmed: true }))
  }
  function pointerDown(e) {
    clearTimeout(pendingOpen.current)
    if (e.button > 1) return
    const p = local(e)
    e.currentTarget.setPointerCapture(e.pointerId)
    points.current.set(e.pointerId, p)
    if (points.current.size >= 2) {
      const [a, b] = [...points.current.values()]
      gesture.current = {
        type: 'pinch',
        distance: Math.hypot(a.px - b.px, a.py - b.py) || 1,
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
        v: viewRef.current,
      }
      setDrag(null)
      setMoving(false)
      setGhost(null)
      setRect(null)
      setPreview(null)
      return
    }
    const hit = e.target.closest('[data-junction]')
    const key = hit?.dataset.junction
    if (key && !space && (mode === 'select' || mode === 'connect') && e.button === 0) {
      const junction = graph.junctions.find((j) => j.key === key)
      if (junction) {
        const selected = selection?.kind === 'edge' && junction.edgeIds.includes(selection.id)
        const id = hit.closest('[data-edge]')?.dataset.edge ?? (selected ? selection.id : junction.edgeIds[0])
        const linkOnly = mode === 'connect'
        const source = linkOnly || hit.classList.contains('junction') ? portOf(junction) : null
        const root = junction.rootKey ? graph.junctions.find((j) => j.key === junction.rootKey) : junction
        const ports = junctionPorts(root, graph.edges)
        // A same-row branch can resize a peer's group even when the
        // junction itself has no frame-relative stem.
        const owner = root.to ?? root.from
        const touchesFrame = graph.groups.some((frame) =>
          frame.ids.some((id) => id === owner || root.peers.has(id)),
        )
        gesture.current = {
          type: 'junction',
          p,
          junction,
          root,
          nodes: graph.nodes,
          ports,
          touchesFrame,
          id,
          source,
          linkOnly,
        }
        lastHit.current = gesture.current
        return
      }
    }
    const condition = e.target.closest('[data-global-condition]')?.dataset.globalCondition
    if (condition && !space && mode === 'select' && e.button === 0) {
      gesture.current = { type: 'badge', id: condition, p }
      lastHit.current = null
      return
    }
    const quick = e.target.closest('[data-quick-add]')?.dataset
    if (quick && !space && mode === 'select' && e.button === 0) {
      gesture.current = { type: 'quick', node: quick.source, side: quick.quickAdd, p }
      lastHit.current = null
      return
    }
    const textId = e.target.closest('[data-text]')?.dataset.text
    const node = textId || e.target.closest('[data-state]')?.dataset.state
    const groupId = e.target.closest('[data-group]')?.dataset.group
    const group = groupId && graph.groups.find((g) => g.id === groupId)
    // A label owns its whole area, including any transparent padding.
    // Only a visible handle on a selected line may take precedence.
    const label = !!e.target.closest('.edge-label')
    let grip = e.target.closest('[data-grip]')?.dataset
    const edgeId = e.target.closest('[data-edge]')?.dataset.edge
    const edge = graph.edges.find((line) => line.id === (edgeId ?? (grip ? selection?.id : undefined)))
    if (!label && edgeId && edge?.segments.length && mode === 'select') {
      const index = segmentAt(edge, p, viewRef.current.z)
      if (index >= 0) grip = { grip: 'segment', index }
    }
    const port = e.target.closest('[data-port]')?.dataset.side
    const hand = mode === 'pan' || space || e.button === 1
    const modifier = e.shiftKey || e.ctrlKey || e.metaKey
    const extending = mode === 'select' && modifier
    const selectedText = selection?.kind === 'text' && doc.texts.find((t) => t.id === selection.id)
    const previous = selectedText?.role === 'note' ? [] : idsOf(selection)
    const chosen = node ? [node] : group?.ids || []
    const keep = selection?.kind === 'multi' && !selectedFrame && previous.includes(node) && !e.altKey
    const ids = keep ? previous : chosen
    let type = 'pan'
    if (!hand) {
      if (grip && mode === 'select') type = 'grip'
      else if (mode === 'add' || mode === 'text' || mode === 'global') type = 'place'
      else if (mode === 'connect' && e.target.closest('[data-role="note"]')) type = 'note-link'
      else if (extending && !e.target.closest('[data-role="note"]')) type = node || groupId ? 'toggle' : 'rect'
      else if (((port && mode === 'select') || mode === 'connect') && node) type = 'link'
      else if (node || groupId) type = 'drag'
      else if (edge && mode === 'select') type = 'edge'
      else if (mode === 'select') type = 'rect'
    }
    const origin = graph.nodes.find((n) => n.id === node)
    const source = port
      ? { port, ratio: 0.5 }
      : origin && mode === 'connect'
        ? attachment(origin, p, view.z)
        : {}
    const movingIds = new Set(ids)
    gesture.current = {
      type,
      p,
      node,
      group,
      edge,
      label,
      clock: e.target.closest('[data-clock-edge]')?.dataset.clockEdge,
      source,
      previous,
      chosen,
      ids,
      modifier,
      useReference: e.ctrlKey || e.metaKey || !!selection?.referenceId,
      // Shift on a global edits source states. Ctrl/Command always selects.
      editSources:
        e.shiftKey && !e.ctrlKey && !e.metaKey && !textId && selectedText?.role !== 'note' && selectedText,
      grip: grip?.grip,
      index: Number(grip?.index),
      endpoint: grip?.grip === 'from' || grip?.grip === 'to',
      v: viewRef.current,
      kind: textId ? 'text' : 'state',
      hand,
      origins: graph.nodes.filter((n) => movingIds.has(n.id)),
      // A condition anchored to a moving state travels with it and cannot
      // serve as a stationary reference at its old coordinates.
      fixed: graph.nodes.filter(
        (n) => n.role !== 'note' && !movingIds.has(n.id) && !movingIds.has(n.anchor?.id),
      ),
      moved: false,
    }
    if (type === 'grip' && grip.grip === 'segment')
      gesture.current.references = segmentReferences(graph, edge, Number(grip.index))
    if (type === 'drag' || type === 'edge' || type === 'grip') {
      gesture.current.field = fieldAt(gesture.current, e.target)
    }
    lastHit.current = gesture.current
    if (type === 'pan' && hand) setMoving(true)
  }
  function pointerMove(e) {
    const p = local(e)
    if (points.current.has(e.pointerId)) points.current.set(e.pointerId, p)
    const g = gesture.current
    if (!g) {
      if (mode === 'select' && !space && e.pointerType !== 'touch' && !e.buttons) {
        const hit = e.target.closest('[data-state]')?.dataset.state
        const quick = e.target.closest('[data-quick-add]')?.dataset.source
        const keep = hoverNode && !e.target.closest('[data-text]') && nearArrow(hoverNode, arrows, p)
        const next = quick || hit || (keep ? hoverId : null)
        if (next !== hoverId) setHoverId(next)
      }
      if (mode === 'connect' && from) setGhost({ from, ...sourcePort.current, ...p })
      return
    }
    if (g.type === 'pinch') {
      const [a, b] = [...points.current.values()]
      if (!b) return
      const z = clamp((g.v.z * Math.hypot(a.px - b.px, a.py - b.py)) / g.distance, 0.045, 3)
      move({ x: (a.px + b.px) / 2 - g.x * z, y: (a.py + b.py) / 2 - g.y * z, z })
      return
    }
    const dx = p.px - g.p.px,
      dy = p.py - g.p.py
    if (!g.moved && Math.hypot(dx, dy) < 4) return
    g.moved = true
    setHoverId(null)
    if (g.type === 'junction') {
      updateJunction(g, p, e)
      return
    }
    if (g.type === 'link') setGhost({ from: from || g.node, ...(from ? sourcePort.current : g.source), ...p })
    if (g.type === 'toggle' && g.chosen.every((id) => g.previous.includes(id))) g.type = 'drag'
    if (g.type === 'drag') updateDrag(g, p, e.altKey)
    if (g.type === 'edge' && g.label) updateLabel(g, p, e.altKey)
    if (g.type === 'rect' || g.type === 'toggle') setRect({ a: g.p, b: p })
    if (g.type === 'grip' && g.grip === 'segment') updateSegment(g, p, e.altKey)
    else if (g.type === 'grip') {
      const data = patchAt(g, p)
      setPreview(data ? { id: g.edge.id, data } : null)
      if (g.endpoint) setGhost({ pin: g.grip === 'from' ? g.edge.end : g.edge.start, attached: !!data, ...p })
    }
    if (g.type === 'pan') {
      setMoving(true)
      move({ ...g.v, x: g.v.x + dx, y: g.v.y + dy })
    }
  }
  function pointerUp(e) {
    const g = gesture.current,
      p = local(e)
    gesture.current = null
    points.current.delete(e.pointerId)
    setMoving(false)
    setGhost(null)
    setDrag(null)
    setRect(null)
    setPreview(null)
    if (!g || e.type === 'pointercancel') return
    if (g.type === 'junction') {
      const drop = g.moved && junctionDrag(g, p, viewRef.current.z, e)
      const owner = g.root.to ?? g.root.from
      const dest = drop?.dest
      if (dest) {
        connect(owner, dest.id, g.source, attachment(dest, p, viewRef.current.z))
      } else if (g.linkOnly) {
        if (!g.moved && from && g.junction.incoming && !sourcePort.current.incoming)
          connect(from, owner, sourcePort.current, g.source)
        else if (!g.moved) beginLink(owner, g.source)
        else changeMode('select')
      } else if (g.moved) {
        if (drop.changed) {
          if (panY && !drop.pinning) move(view)
          commit(setJunction(doc, g.root, drop.data))
        }
        if (drop.anchorTarget) notify('Junction anchored to ' + drop.anchorTarget.code)
        else if (drop.pinning && !drop.data) notify('Choose a state as the anchor.')
      } else choose({ kind: 'edge', id: g.id })
      return
    }
    if (g.type === 'quick' || g.type === 'badge') {
      if (!g.moved && Math.hypot(p.px - g.p.px, p.py - g.p.py) < 5) {
        if (g.type === 'badge') jumpToCondition(g.id)
        else quickAdd(g.node, g.side)
      }
      return
    }
    if (g.type === 'grip') {
      if (g.grip === 'segment' && (selection?.id !== g.edge.id || selection?.label))
        choose({ kind: 'edge', id: g.edge.id }, false, compact ? g.moved : !sidebar)
      if (!g.moved) return
      const patch = g.grip === 'segment' ? segmentAtPoint(g, p, e.altKey).data : patchAt(g, p)
      if (patch) commit(changedEdge(doc, g.edge.id, patch))
      else if (g.endpoint)
        notify(
          g.grip === 'from' ? 'Drag the start to a state or global condition.' : 'Drag the end to a state.',
        )
    }
    if (g.type === 'toggle' || g.type === 'rect') {
      if (g.editSources) {
        const condition = g.editSources
        const ids = g.moved
          ? graph.nodes.filter((n) => n.kind !== 'text' && inRect(g.p, p, n)).map((n) => n.id)
          : g.chosen
        if (!ids.length) return
        const rule = sourceRule(condition)
        if (rule) {
          notify('Uncheck “' + sourceRules[rule] + '” to edit individual sources.')
          return
        }
        const sources = sourceSet(doc, condition)
        commit(updateSources(doc, condition, ids, !ids.every((id) => includesSource(sources, id))))
        return
      }
      let next
      if (g.moved) {
        const hits = graph.nodes.filter((n) => inRect(g.p, p, n)).map((n) => n.id)
        next = selectIds(
          g.modifier ? [...g.previous, ...hits] : hits,
          g.modifier && g.previous.length > 0 && g.useReference,
          doc.texts,
        )
      } else if (g.type === 'toggle') {
        next = selectIds(
          g.chosen.every((id) => g.previous.includes(id))
            ? g.previous.filter((id) => !g.chosen.includes(id))
            : [...g.previous, ...g.chosen],
          g.useReference,
          doc.texts,
        )
      } else next = null
      // On narrow screens the inspector would cover the next Ctrl-click.
      choose(next, false, compact && g.modifier && g.useReference)
    }
    if (g.type === 'drag') {
      const target = g.group ? selectFrame(g.group) : { kind: g.kind, id: g.node }
      if (g.moved) {
        const drop = dragLayout(g, p, viewRef.current.z, e.altKey)
        // A short pull can snap straight back. Don't record an empty undo step.
        if (!drop.displaced) return
        if (g.kind === 'text' && g.ids.length === 1) {
          commit(moveText(doc, g.node, drop.positions.get(g.node), graph.nodes))
        } else {
          // Pointer-up can land beyond the last preview. Derive both position
          // and style from the final snapped geometry, in a single undo step.
          const { nodes, edges } = graphOf(doc, drop)
          const transitions = doc.transitions.map((edge, i) => {
            const { style } = edges[i]
            return style === edge.style ? edge : { ...edge, style, tracks: undefined, bends: undefined }
          })
          commit(recordPositions({ ...doc, transitions }, nodes, drop.positions))
        }
        if (g.group || selectedFrame) choose(target, false, true)
        fitted.current = false
      } else inspect(target)
    }
    if (g.type === 'note-link') {
      notify(
        sourcePort.current.incoming
          ? 'Choose a state or global condition as the source.'
          : sourcePort.current.junctionKey
            ? 'Choose a state as the branch target.'
            : 'To connect a condition to a state, use Global condition.',
      )
      return
    }
    if (g.type === 'link') {
      const dest = g.moved
        ? nodeAt(graph.nodes, p, viewRef.current.z)
        : graph.nodes.find((n) => n.id === g.node)
      const source = from ? sourcePort.current : g.source
      const merge =
        g.moved &&
        !dest &&
        !source.incoming &&
        graph.junctions.find(
          (j) => j.incoming && Math.hypot(j.x - p.x, j.y - p.y) <= Math.min(18, 11 / viewRef.current.z),
        )
      if (merge) connect(from || g.node, merge.to, source, portOf(merge))
      else if (dest && (g.moved || from))
        connect(from || g.node, dest.id, source, g.moved ? attachment(dest, p, viewRef.current.z) : g.source)
      else if (!g.moved) beginLink(g.node, g.source)
    }
    if (g.type === 'place') {
      if (g.node) notify('Click an empty area of the canvas.')
      else add(p)
    }
    if (g.type === 'edge') {
      const target = { kind: 'edge', id: g.edge.id, label: g.label }
      if (g.label && g.moved) {
        const drop = slideLabel(g, p, viewRef.current.z, e.altKey)
        if (drop?.changed) commit(changedEdge(doc, g.edge.id, drop.data))
        choose(target, false, true)
      } else inspect(target)
    }
    if (g.type === 'pan' && !g.moved && !g.hand) {
      choose(null)
      changeMode('select')
    }
  }
  async function fullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      notify('Fullscreen is unavailable in this browser.')
    }
  }
  const origin = ghost && graph.nodes.find((n) => n.id === ghost.from)
  const joint = ghost?.junctionKey && graph.junctions.find((j) => j.key === ghost.junctionKey)
  const over = joint && nodeAt(graph.nodes, ghost, view.z, true)
  const target = !ghost?.pinning && over && over.id !== origin.id && canJoin(over, joint.incoming) ? over : null
  const originPoint = joint || (origin ? pointAt(origin, ghost.port, ghost.ratio) : ghost?.pin)
  const movePoint = !over && ghost?.movePoint
  const branch = target ? previewBranch(graph, joint, target, attachment(target, ghost, view.z)) : null
  function branchHint() {
    if (!joint) return null
    if (ghost.pinning) {
      if (ghost.anchorTarget)
        return 'Anchor junction to ' + ghost.anchorTarget.code + (over ? ' · Keep current position' : '')
      return 'Shift · Drop on a state or snap to its guide to anchor the junction'
    }
    if (target) {
      const [source, destination] = joint.incoming ? [target, origin] : [origin, target]
      const global = source.role === 'global'
      const rank = 1 + graph.edges.filter((e) => (global ? e.global : e.from === source.id)).length
      const hint = !global && !gesture.current?.linkOnly ? ' · Shift to anchor' : ''
      return `Add ${global ? 'Global' : source.code} → ${destination.code} · ${global ? 'G' : 'P'}${rank}${hint}`
    }
    if (over) return joint.incoming ? 'Choose another state or a global condition' : 'Choose a different state'
    if (!movePoint) return null
    return (
      (joint.incoming ? 'Drop on a state or global condition to add a source' : 'Drop on a state to connect') +
      ' · Shift to anchor · Alt to skip snapping'
    )
  }
  const branchTip = branchHint()
  const drawingFrom = joint || (sourcePort.current.junctionKey && sourcePort.current)
  const marquee = editing
    ? null
    : rect
      ? selectIds(
          [
            ...(gesture.current?.modifier ? gesture.current.previous : []),
            ...graph.nodes
              .filter((n) => (!gesture.current?.editSources || n.kind !== 'text') && inRect(rect.a, rect.b, n))
              .map((n) => n.id),
          ],
          false,
          doc.texts,
        )
      : preview
        ? { kind: 'edge', id: preview.id, label: preview.label }
        : selection
  const selectedEdge = marquee?.kind === 'edge' && graph.edges.find((e) => e.id === marquee.id)
  const junctionGuides = ghost?.guides ?? (preview?.junction && preview.guides)
  const alignmentGuides = drag?.guides ?? (preview?.segmentAxis && preview.guides)
  const measurement = measureGap(drag?.guides, view.z)
  const { bounds } = graph
  const needsMap =
    bounds.left * view.z + view.x < 0 ||
    bounds.right * view.z + view.x > size.current.w ||
    bounds.top * view.z + view.y < 0 ||
    bounds.bottom * view.z + view.y > size.current.h
  const activeMode = space ? 'pan' : mode
  function modeHint() {
    if (branchTip) return branchTip
    if (mode === 'text') return 'Click to place a text box'
    if (mode === 'global')
      return pendingSources.length
        ? `${pendingSources.length} ${pendingSources.length === 1 ? 'source' : 'sources'} · Click to place the condition`
        : 'Place the condition, then choose sources and a target'
    if (mode === 'add') return 'Click to place a state'
    if (mode !== 'connect') return null
    if (!from)
      return graph.junctions.length
        ? 'Choose a state, junction or global condition'
        : 'Choose a state or global condition'
    if (sourcePort.current.incoming) return 'Choose a source state or global condition'
    return sourcePort.current.junctionKey || doc.texts.some((t) => t.id === from)
      ? 'Choose the target state'
      : 'Choose a target or click the source again for a self-loop'
  }
  const hint = modeHint()
  const tool = (id, title, icon, label) => (
    <button
      type="button"
      aria-label={title}
      title={id === 'select' ? 'Select (V) · Drag on the canvas to select states and global conditions' : title}
      aria-pressed={activeMode === id}
      onClick={() => changeMode(mode === id ? 'select' : id)}
      className={'tool-btn' + (label ? ' labeled' : '')}
    >
      {icon}
      {label && <span>{label}</span>}
    </button>
  )
  return (
    <main
      className={
        'workspace' +
        (editing && !compact && !sidebar
          ? ' expanded-edit' + (editing.point?.x > size.current.w - 395 ? ' inspector-left' : '')
          : '')
      }
    >
      <div
        ref={host}
        className={'canvas mode-' + activeMode + (moving ? ' panning' : '') + (drag ? ' dragging' : '')}
        data-moving-segment={preview?.segmentAxis}
        data-moving-label={preview?.label || undefined}
        onContextMenu={openContextMenu}
        onKeyDown={(e) => {
          const id = e.target.closest('[data-global-condition]')?.dataset.globalCondition
          const clock = e.target.closest('[data-clock-edge]')?.dataset.clockEdge
          if ((!id && !clock) || (e.key !== 'Enter' && e.key !== ' ')) return
          e.preventDefault()
          e.stopPropagation()
          if (!e.repeat) {
            if (clock) confirmClock(clock)
            else jumpToCondition(id)
          }
        }}
        onPointerDown={pointerDown}
        onPointerMove={pointerMove}
        onPointerLeave={() => setHoverId(null)}
        onPointerUp={pointerUp}
        onPointerCancel={pointerUp}
        onDoubleClick={(e) => {
          // Pointer capture retargets the final click to the canvas.
          const hit = lastHit.current
          if (!hit || hit.hand || hit.moved || mode !== 'select') return
          if (hit.type === 'edge' && hit.clock) {
            confirmClock(hit.clock)
          } else if (hit.type === 'junction') {
            if (hit.junction.manual) commit(setJunction(doc, hit.junction, null))
          } else if (hit.field && (hit.type !== 'grip' || hit.grip === 'segment')) {
            clearTimeout(pendingOpen.current)
            const target = hit.field
            const selection = hit.group
              ? selectFrame(hit.group)
              : hit.edge
                ? { kind: 'edge', id: hit.edge.id, label: true }
                : { kind: hit.kind, id: hit.node }
            choose(selection, false, true)
            setHoverId(null)
            editText(target, { x: hit.p.px, y: hit.p.py })
          } else if (hit.type === 'rect' && !hit.node && !hit.edge && !hit.modifier) add(local(e))
        }}
        style={{
          backgroundSize: `${22 * (view.z < 0.45 ? view.z * 3 : view.z)}px ${22 * (view.z < 0.45 ? view.z * 3 : view.z)}px`,
          backgroundPosition: `${view.x}px ${view.y}px`,
        }}
      >
        <svg className="drawing" width="100%" height="100%" aria-label="State machine canvas">
          <g transform={`translate(${view.x} ${view.y}) scale(${view.z})`}>
            <LayoutGuides graph={graph} selection={marquee} drag={drag} zoom={view.z} />
            {alignmentGuides && <AlignmentGuides guides={alignmentGuides} zoom={view.z} />}
            <Drawing
              graph={graph}
              showFlow={showFlow}
              measurement={measurement}
              selection={marquee}
              zoom={view.z}
              connecting={mode === 'connect' || !!ghost}
              from={joint?.to || joint?.from || from}
              branchTarget={ghost?.anchorTarget?.id ?? target?.id}
              drawingFork={!!drawingFrom && !drawingFrom.incoming}
            />
            {junctionGuides && <AlignmentGuides guides={junctionGuides} zoom={view.z} />}
            {hoverNode && <QuickArrows node={hoverNode} arrows={arrows} add={quickAdd} />}
            {measurement && <GapLabel measurement={measurement} />}
            {preview?.label && selectedEdge && (
              <LabelPositionHint
                edge={selectedEdge}
                zoom={view.z}
                snapped={preview.snapped}
                vertical={preview.vertical}
              />
            )}
            {selectedEdge && !marquee.label && activeMode === 'select' && (
              <EdgeEditor edge={selectedEdge} z={view.z} snapPort={preview?.snapPort} />
            )}
            {rect && (
              <rect
                className="selection-area"
                x={Math.min(rect.a.x, rect.b.x)}
                y={Math.min(rect.a.y, rect.b.y)}
                width={Math.abs(rect.a.x - rect.b.x)}
                height={Math.abs(rect.a.y - rect.b.y)}
                fill="var(--ink)"
                fillOpacity=".07"
                stroke="var(--ink)"
                strokeWidth={1 / view.z}
                strokeDasharray={`${5 / view.z} ${3 / view.z}`}
                pointerEvents="none"
              />
            )}
            {originPoint && !ghost.attached && (!over || target || ghost.anchorTarget) && (
              <path
                pointerEvents="none"
                fill="none"
                className={ghost.pinning ? 'anchor-preview' : joint ? 'branch-preview' : undefined}
                d={
                  branch?.path ||
                  `M${originPoint.x} ${originPoint.y} L${(movePoint || ghost).x} ${(movePoint || ghost).y}`
                }
                stroke="var(--ink)"
                strokeWidth="2"
                strokeDasharray="6 4"
                markerEnd={movePoint || joint?.incoming || ghost.pinning ? undefined : 'url(#tip1)'}
              />
            )}
            {branch?.split && (
              <circle
                className="split-preview"
                pointerEvents="none"
                cx={branch.split.x}
                cy={branch.split.y}
                r={Math.max(4, Math.min(8, 4.5 / view.z))}
                fill="var(--ink)"
              />
            )}
            {movePoint && (
              <circle
                pointerEvents="none"
                cx={movePoint.x}
                cy={movePoint.y}
                r={4.5 / view.z}
                fill="var(--canvas)"
                stroke="var(--ink)"
                strokeWidth={1.5 / view.z}
              />
            )}
          </g>
        </svg>
        {lint?.open && <LintOverlay lint={lint} graph={graph} view={view} />}
      </div>
      <CanvasComments
        doc={doc}
        graph={graph}
        view={view}
        enabled={
          activeMode === 'select' && !editing && !moving && !drag && !ghost && !rect && !preview && !contextMenu
        }
        onEdit={editText}
        renderNote={renderNote}
      />
      {editing && (
        <InlineEditor
          doc={doc}
          target={editing}
          previewText={setTextDraft}
          graph={graph}
          view={view}
          canvas={host.current}
          compact={compact}
          commit={commit}
          close={closeEditor}
          setInlineDirty={setInlineDirty}
          saveProject={saveProject}
        />
      )}
      <div className="toolbar floating" role="toolbar" aria-label="Drawing tools">
        {tool(
          'select',
          'Select (V)',
          <MousePointer2 size={18} fill={activeMode === 'select' ? 'currentColor' : 'none'} />,
        )}
        {tool('pan', 'Pan (H)', <Hand size={18} />)}
        <i className="split" />
        {tool('add', 'Add state (S)', <SquarePlus size={18} />, 'Add state')}
        {tool('connect', 'Add transition (T)', <LinkIcon />, 'Add transition')}
        {tool('text', 'Text box (B)', <Type size={17} />, 'Text box')}
        {tool('global', 'Global condition (G)', <Globe size={17} />, 'Global condition')}
        <i className="split" />
        <button
          className="tool-btn labeled order-tool"
          aria-label="State order"
          title="Reorder states"
          disabled={doc.states.length < 2}
          onClick={openOrder}
        >
          <ListOrdered size={17} />
          <span>State order</span>
        </button>
        <button
          className="tool-btn labeled"
          onClick={arrange}
          title={
            doc.useStateOrder ? 'Arrange vertically in state order' : 'Arrange vertically in transition order'
          }
          aria-label="Vertical layout"
          disabled={!doc.states.length}
        >
          <AlignVerticalSpaceAround size={17} />
          <span>Vertical layout</span>
        </button>
      </div>
      {lint && <LintSummary lint={lint} />}
      {!editing && (!sidebar || compact) && (
        <button
          className="floating reopen"
          onClick={openSidebar}
          title="Show sidebar"
          aria-label="Show sidebar"
        >
          <PanelRightOpen size={18} />
        </button>
      )}
      {contextMenu &&
        contextMenu.selection === selection &&
        (selection.kind === 'edge' ? (
          <TransitionMenu
            canStraighten={selectedEdge?.canStraighten}
            at={contextMenu}
            close={closeMenu}
            doc={doc}
            remove={remove}
            commit={commit}
            choose={chooseSharedEdge}
          />
        ) : (
          <StateMenu
            at={contextMenu}
            close={closeMenu}
            remove={remove}
            doc={doc}
            selection={selection}
            commit={commit}
            notify={notify}
          />
        ))}
      {hint && (
        <div className="mode-tip">
          {hint}
          {mode === 'connect' || !branchTip ? (
            <button onClick={cancel} aria-label="Cancel">
              <X size={15} />
            </button>
          ) : null}
        </div>
      )}
      {!graph.nodes.length && mode !== 'add' && mode !== 'text' && mode !== 'global' && (
        <div className="empty-board">
          <Workflow size={40} />
          <h2>Add your first state</h2>
          <p>Double-click anywhere on the canvas to begin.</p>
          <div className="empty-actions">
            <button className="primary" onClick={() => add({ x: 0, y: 0 })}>
              <Plus size={17} />
              Add state
            </button>
            <span>or</span>
            <button className="outline-btn secondary-action" onClick={importProject}>
              <FolderOpen size={16} />
              Import project
            </button>
          </div>
        </div>
      )}
      <div className="bottom-left">
        <ZoomBar {...{ view, zoomTo, fit, full, fullscreen }} />
        <button
          className="floating help-button"
          title="Help and shortcuts (?)"
          aria-label="Help"
          onClick={help}
        >
          <CircleHelp size={17} />
        </button>
      </div>
      {needsMap && !!graph.nodes.length && (
        <MiniMap graph={graph} view={view} size={size.current} move={move} />
      )}
    </main>
  )
})
export default Canvas
