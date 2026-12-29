import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import AnalysisWorker from './lintWorker.js?worker&inline'
import { ignoreLimit, issueKey } from './lintSettings.js'

// Compare inputs, not object identity. Drag commits can replace every state
// while preserving the exact same logic. Pan/zoom never reach this hook.
function semanticInput(doc) {
  return JSON.stringify({
    initial: doc.initial,
    encoding: doc.encoding,
    groups: doc.groups?.map(({ id, ids }) => ({ id, ids })),
    states: doc.states.map(({ id, code, name, values }) => ({ id, code, name, values })),
    signals: doc.signals.map(({ id, name, width, defaultValue, kind, resetCondition }) => ({
      id,
      name,
      width,
      defaultValue,
      kind,
      resetCondition,
    })),
    transitions: doc.transitions.map(({ id, from, to, label, rtlCondition, oneClockConfirmed }) => ({
      id,
      from,
      to,
      label,
      rtlCondition,
      oneClockConfirmed,
    })),
    texts: doc.texts.map(({ id, role, text, rtlCondition, sourceMode, sourceIds, noteFor, anchor }) => {
      if (role === 'note') return { id, role, noteFor }
      const box = { id, role, text, rtlCondition, sourceMode, sourceIds }
      if (sourceMode === 'following' && anchor) box.anchor = { id: anchor.id }
      return box
    }),
  })
}
const empty = []
function useAnalysis(doc, scope) {
  const input = useMemo(
    () => semanticInput(doc),
    [doc.states, doc.signals, doc.transitions, doc.texts, doc.initial, doc.encoding, doc.groups],
  )
  const [composition, setComposition] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState({})
  const serial = useRef(0)
  const last = useRef({})
  useEffect(() => {
    const start = () => setComposition(true),
      end = () => setComposition(false)
    window.addEventListener('compositionstart', start, true)
    window.addEventListener('compositionend', end, true)
    return () => {
      window.removeEventListener('compositionstart', start, true)
      window.removeEventListener('compositionend', end, true)
    }
  }, [])
  useLayoutEffect(() => {
    if (last.current.scope !== scope) last.current = {}
    if (composition) return
    const job = ++serial.current
    let worker
    function finish(data) {
      if (job !== serial.current) return
      worker?.terminate()
      if (!data.failed) last.current = { scope, input }
      setResult({ ...data, scope, input, attempt })
    }
    const timer = setTimeout(
      () => {
        try {
          worker = new AnalysisWorker()
          worker.onmessage = ({ data }) => {
            if (data.job === job) finish(data)
          }
          worker.onerror = worker.onmessageerror = () => finish({ failed: true })
          worker.postMessage({ job, current: input, previous: last.current.input })
        } catch {
          finish({ failed: true })
        }
      },
      last.current.input ? 175 : 0,
    )
    // Cancel expensive work rather than queuing full diagrams behind a stale job.
    return () => {
      ++serial.current
      clearTimeout(timer)
      worker?.terminate()
    }
  }, [scope, input, composition, attempt])
  const same = result.scope === scope
  const pending = !same || result.input !== input || result.attempt !== attempt
  return {
    pending,
    failed: !pending && result.failed,
    issues: (same && result.issues) || empty,
    retry: () => setAttempt((a) => a + 1),
  }
}

export function useFsmLint(doc, session, activeId, commit, notify) {
  const scope = JSON.stringify([session, doc.projectId, activeId])
  const { issues, ...status } = useAnalysis(doc, scope)
  const [opened, setOpened] = useState(null)
  const [selected, setSelected] = useState(null)
  const [height, setHeight] = useState(28)
  useLayoutEffect(() => {
    setOpened(null)
  }, [session, doc.projectId])
  useLayoutEffect(() => {
    setSelected(null)
  }, [scope])
  const open = opened === session
  const groups = useMemo(() => {
    const skipped = new Set(doc.lintIgnores?.map(issueKey))
    const buckets = { all: [], error: [], warning: [], info: [], ignored: [] }
    for (const issue of issues) {
      if (skipped.has(issueKey(issue))) buckets.ignored.push(issue)
      else {
        buckets.all.push(issue)
        buckets[issue.severity].push(issue)
      }
    }
    return buckets
  }, [issues, doc.lintIgnores])
  function toggleIgnore(issue, restore) {
    const items = doc.lintIgnores ?? []
    if (!restore && items.length >= ignoreLimit)
      return notify('Ignore list full. Restore another issue first.')
    const next = {
      ...doc,
      lintIgnores: restore
        ? items.filter((x) => issueKey(x) !== issueKey(issue))
        : [...items, { rule: issue.rule, fingerprint: issue.fingerprint }],
    }
    if (!next.lintIgnores.length) delete next.lintIgnores
    if (issueKey(issue) === selected) setSelected(null)
    commit(next)
  }
  const focused = useMemo(
    () => (open && selected ? groups.all.find((x) => issueKey(x) === selected) : null),
    [open, selected, groups],
  )
  return {
    ...status,
    open,
    height,
    setHeight,
    groups,
    selected,
    setSelected,
    focused,
    toggleIgnore,
    toggle: () => {
      setOpened(open ? null : session)
      setSelected(null)
    },
  }
}
