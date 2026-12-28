// The importer already rejects malformed references. Keep this analysis
// independent so a damaged in-memory snapshot can also be inspected.
const items = (value) => (Array.isArray(value) ? value : [])
export const target = (kind, id) => ({ kind, id })
const stateTarget = (id) => target('state', id)
const project = target('project', '')

function groups(items, key) {
  const result = new Map()
  for (const item of items) {
    const name = key(item)
    if (!result.has(name)) result.set(name, [])
    result.get(name).push(item)
  }
  return result
}

export function checkStructure(input, add) {
  const doc = { ...input }
  for (const [key, kind] of Object.entries({
    states: 'state',
    texts: 'text',
    transitions: 'edge',
    signals: 'signal',
    groups: 'project',
  })) {
    const entries = groups(items(doc[key]).filter(Boolean), (item) => item.id)
    doc[key] = []
    for (const [id, group] of entries) {
      if (group.length > 1 || typeof id !== 'string' || !id) {
        add('ST02', [target(kind, id ?? '')], 'Invalid or duplicate internal ID', key + ' · ' + String(id), [
          key,
          id,
        ])
        if (key === 'states' && id === doc.initial) doc.initial = undefined
        if (typeof id !== 'string' || !id || key === 'transitions') continue
      }
      let entry = group[0]
      // Even old browser drafts can skip the stricter import checks.
      if (key === 'texts' && entry.sourceIds !== undefined && !Array.isArray(entry.sourceIds)) {
        add('ST04', [target(kind, id)], 'Invalid source list', 'Choose source states for this condition.', [id])
        entry = { ...entry, sourceIds: [] }
      }
      doc[key].push(entry)
    }
  }
  const states = new Set(doc.states.map((s) => s.id))
  if (items(input.states).length && !states.has(doc.initial)) {
    add('ST01', [project], 'Select a valid initial state', 'The initial state is missing or ambiguous.', [
      input.initial,
    ])
  }
  for (const field of ['code', 'name']) {
    for (const [name, members] of groups(doc.states, (s) => String(s[field] ?? '').trim())) {
      if (!name || members.length < 2) continue
      const message = field === 'code' ? 'Duplicate state ID' : 'Duplicate state name'
      add(
        field === 'code' ? 'ST02' : 'ST03',
        members.map((s) => stateTarget(s.id)),
        message + ' · ' + name,
        members.map((s) => s.code + ' ' + s.name).join(', '),
        [name],
      )
    }
  }

  function checkRefs(values, valid, object, message) {
    const missing = values.filter((id) => !valid.has(id))
    if (missing.length) add('ST04', [object], message, missing.join(', '), missing)
  }
  const signals = new Set(doc.signals.map((s) => s.id))
  checkRefs(items(doc.visible), signals, project, 'Missing visible signal')
  for (const state of doc.states)
    checkRefs(Object.keys(state.values ?? {}), signals, stateTarget(state.id), 'Missing output signal')
  for (const group of doc.groups) checkRefs(items(group.ids), states, project, 'Missing group member')
  const globals = new Set()
  const connected = new Set(doc.transitions.map((e) => e.from))
  for (const box of doc.texts) {
    const object = target('text', box.id)
    if (states.has(box.id)) add('ST02', [object, stateTarget(box.id)], 'Ambiguous connection ID', box.id, [])
    if (box.noteFor != null) checkRefs([box.noteFor], states, object, 'Missing note owner')
    if (box.role === 'note') continue
    globals.add(box.id)
    if (box.sourceMode !== 'following') checkRefs(items(box.sourceIds), states, object, 'Missing fixed source')
    if (!connected.has(box.id))
      add('GL02', [object], 'Global condition has no target', 'Connect the condition to a state.', [
        box.rtlCondition ?? box.text,
        box.sourceMode,
        box.sourceIds,
      ])
  }
  const valid = new Set()
  for (const edge of doc.transitions) {
    const { from, to } = edge
    if (
      !states.has(to) ||
      (!states.has(from) && !globals.has(from)) ||
      (states.has(from) && globals.has(from))
    ) {
      add(
        'ST04',
        [target('edge', edge.id)],
        'Invalid transition endpoint',
        'Choose an existing state or global condition as source and an existing state as destination.',
        [from, to],
      )
    } else valid.add(edge.id)
  }
  return { doc, valid }
}

// Iterative Kosaraju traversal avoids recursion on long sequencers. Only
// possible edges (including unproved predicates) participate in the graph.
export function checkGraph(doc, graph, add, dependency) {
  const incoming = new Map(doc.states.map((s) => [s.id, new Set()]))
  for (const [from, to] of graph) for (const id of to) incoming.get(id).add(from)
  const seen = new Set()
  const order = []
  if (graph.has(doc.initial)) {
    const stack = [[doc.initial, false]]
    while (stack.length) {
      const [id, finished] = stack.pop()
      if (finished) {
        order.push(id)
        continue
      }
      if (seen.has(id)) continue
      seen.add(id)
      stack.push([id, true])
      for (const next of graph.get(id)) if (!seen.has(next)) stack.push([next, false])
    }
  }
  const external = (set, id) => set.size > Number(set.has(id))
  for (const state of doc.states) {
    const { id } = state
    const exit = external(graph.get(id), id)
    if (!exit && !external(incoming.get(id), id)) {
      if (doc.states.length > 1 || graph.get(id).has(id))
        add(
          'ST06',
          [stateTarget(id)],
          'Isolated state',
          'No external incoming or outgoing transition is possible.',
          dependency,
        )
    } else if (seen.size && !seen.has(id)) {
      add(
        'ST05',
        [stateTarget(id)],
        'Unreachable state',
        'No path from the initial state using active transitions.',
        dependency,
      )
    } else if (!exit && seen.has(id)) {
      add(
        'ST07',
        [stateTarget(id)],
        'No outgoing transition to another state',
        'Self-loops and implicit holds cannot leave this state.' +
          (doc.initial !== id ? ' Only hardware reset can return to the initial state.' : ''),
        dependency,
      )
    }
  }
  const remaining = new Set(seen)
  const code = new Map(doc.states.map((s) => [s.id, s.code]))
  for (const id of order.reverse()) {
    if (!remaining.delete(id)) continue
    const members = new Set([id])
    for (const current of members)
      for (const prev of incoming.get(current)) if (remaining.delete(prev)) members.add(prev)
    if (members.size < 2 || members.size === seen.size) continue
    if ([...members].some((from) => [...graph.get(from)].some((to) => !members.has(to)))) continue
    const ids = [...members]
    add(
      'ST09',
      ids.map(stateTarget),
      'Potential closed loop',
      ids.map((id) => code.get(id)).join(', ') + ' · Only hardware reset can leave this component.',
      dependency,
    )
  }
}
