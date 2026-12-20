import { isOneClock, oneClockLabel } from './conditionText.js'
import { sourceLabel, sourceSet } from './conditionSources.js'
import { transitionPriorities } from './priorities.js'

// This is an index of the existing project, not a second list of transitions.
// One global box can have multiple targets with their own G rank and note.
export function transitionRows(doc) {
  const priorities = transitionPriorities(doc)
  const states = new Map(doc.states.map((state) => [state.id, { state, outgoing: [], shared: [] }]))
  const boxes = new Map(doc.texts.filter((box) => box.role !== 'note').map((box) => [box.id, box]))
  const connected = new Set()
  const globals = []
  for (const edge of doc.transitions) {
    const box = boxes.get(edge.from)
    const target = states.get(edge.to)?.state
    const { label } = priorities.get(edge.id)
    const row = { edge, box, target, priority: label, oneClock: isOneClock(edge, box) }
    if (!box) {
      states.get(edge.from)?.outgoing.push(row)
      continue
    }
    connected.add(box.id)
    row.sources = sourceLabel(doc.states, box, [edge])
    globals.push(row)
    for (const id of sourceSet(doc, box, edge.to) ?? states.keys()) {
      if (id !== edge.to) states.get(id)?.shared.push(row)
    }
  }
  for (const box of boxes.values()) {
    if (!connected.has(box.id)) globals.push({ box, sources: sourceLabel(doc.states, box, []) })
  }
  return { globals, sections: [...states.values()] }
}

export function matchRows(index, query, editing) {
  const term = query.trim().toLowerCase()
  if (!term) return index
  const matches = (...values) => values.some((s) => s?.toLowerCase().includes(term))
  // A previous edit can remove the search match as the user clicks another
  // field in that section. Keep its editor mounted until the user leaves.
  const rowMatches = ({ box, edge, target, priority, sources, oneClock }) =>
    (editing?.kind === 'edge' && editing.id === edge?.id) ||
    (editing?.kind === 'text' && editing.id === box?.id) ||
    matches(
      box?.text,
      oneClock ? oneClockLabel : edge?.label,
      edge?.note,
      target?.code,
      target?.name,
      priority,
      sources,
    )
  return {
    globals: index.globals.filter(rowMatches),
    sections: index.sections.filter(
      ({ state, outgoing, shared }) =>
        (editing?.kind === 'state' && editing.id === state.id) ||
        matches(state.name, state.code, state.note) ||
        outgoing.some(rowMatches) ||
        shared.some((row) => matches(row.priority, row.box.text)),
    ),
  }
}
