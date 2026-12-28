import { comparePriorities, intersects } from './fsmPredicates.js'
import { target } from './fsmLintGraph.js'
import { fingerprint } from './lintFingerprint.js'

const labels = (rows) => rows.map((r) => r.priority).join(', ')
const expression = (r) => r.priority + ' (' + (r.terms.join(') && (') || 'One Clock') + ')'

// Group sources with identical global priorities. Analyze a shared prefix
// once, then extend it with the local rules on each individual source.
function groupSources(doc, rows) {
  const locals = new Map()
  const globals = new Map(doc.states.map((s) => [s.id, []]))
  for (const row of rows) {
    if (row.reset || row.invalid || row.predicate === false) continue
    if (row.box) {
      for (const id of row.sources) globals.get(id).push(row)
    } else {
      if (!locals.has(row.edge.from)) locals.set(row.edge.from, [])
      locals.get(row.edge.from).push(row)
    }
  }
  const groups = new Map()
  for (const [id, rules] of globals) {
    const key = rules.map((row) => row.index).join(',')
    if (!groups.has(key)) groups.set(key, { sources: [], rules })
    groups.get(key).sources.push(id)
  }
  return { groups, locals }
}

// Split a global rule by effective source for the proof, then coalesce
// identical findings. This keeps partial shadowing separate from full
// shadowing and does not expand a shared cause to N independent warnings.
export function priorityGraph(doc, rows, widths, add, limited) {
  const graph = new Map()
  const budget = { work: 180000 }
  const findings = new Map()
  function record(rule, row, related, sources, evidence = '') {
    const key = [rule, row.index]
    if (rule !== 'PR01' && rule !== 'GL04' && rule !== 'GL03') key.push(...related.map((r) => r.index))
    const id = key.join('/')
    if (!findings.has(id)) findings.set(id, { rule, row, related: new Set(), scopes: new Set(), evidence })
    const f = findings.get(id)
    for (const other of related) f.related.add(other)
    f.scopes.add(sources)
  }

  function analyze(list, sources, base) {
    const earlier = base ? base.earlier.slice() : []
    // Globals still block local exits, but PR03 compares peers only.
    const peerStart = earlier.length
    const duplicates = new Map(base?.duplicates)
    const exact = new Map(base?.exact)
    const destinations = new Set(base?.destinations)
    const masked = new Map(base?.masked)
    let unconditional = base?.unconditional
    for (const row of list) {
      const { edge, key, predicate } = row
      const original = duplicates.get(row.duplicateKey)
      if (original) {
        masked.set(row, original.index)
        record('ST08', row, [original], sources)
        continue
      }
      duplicates.set(row.duplicateKey, row)
      if (unconditional) {
        masked.set(row, unconditional.index)
        record(unconditional.box ? 'GL04' : 'PR01', unconditional, [row], sources)
        continue
      }
      if (predicate || row.repeatable) {
        const same = exact.get(key)
        const result = same
          ? { shadowed: [same] }
          : budget.work < 0
            ? { limited: true }
            : comparePriorities(predicate, earlier, widths, budget, peerStart)
        if (result.shadowed) {
          masked.set(row, result.shadowed.at(-1).index)
          record('PR02', row, result.shadowed, sources)
          continue
        }
        if (result.overlap)
          record(
            'PR03',
            row,
            result.overlap,
            sources,
            'Shared with ' +
              result.overlap[0].priority +
              ' · ' +
              result.common +
              '. ' +
              row.priority +
              ' alone · ' +
              result.separate +
              '.',
          )
        if (result.limited) limited.add(row)
        exact.set(key, row)
        if (predicate?.size === 0) {
          unconditional = row
          if (row.box) record('GL04', row, [], sources)
        }
      }
      destinations.add(edge.to)
      earlier.push(row)
    }
    return { earlier, duplicates, exact, destinations, unconditional, masked }
  }

  const { groups, locals } = groupSources(doc, rows)
  let holdBudget = 1_500_000
  for (const { sources, rules } of groups.values()) {
    const shared = analyze(rules, sources)
    const blockers = new Map()
    for (const id of sources) {
      const result = locals.has(id) ? analyze(locals.get(id), [id], shared) : shared
      graph.set(id, result.destinations)
      blockers.set(id, result.masked)
    }
    // A global that targets this same source is an active hold. Only
    // report if a later external transition could compete with it.
    for (const row of shared.earlier) {
      const id = row.edge.to
      if (!blockers.has(id) || row.predicate?.size === 0) continue // GL04 covers unconditional holds
      const blocked = []
      for (const list of [rules, locals.get(id) ?? []]) {
        for (const next of list) {
          if (--holdBudget < 0) {
            limited.add(row)
            break
          }
          // An exit already fully blocked before this hold cannot
          // compete with it, even if their raw tests intersect.
          if (blockers.get(id).get(next) < row.index) continue
          if (next.index > row.index && next.edge.to !== id && intersects(next.predicate, row.predicate))
            blocked.push(next)
        }
      }
      if (blocked.length) record('GL03', row, blocked, [id])
    }
  }

  const codes = new Map(doc.states.map((s) => [s.id, s.code]))
  const scopeCache = new Map()
  function describe(sources) {
    if (!scopeCache.has(sources))
      scopeCache.set(sources, {
        digest: fingerprint([...sources].sort()),
        states: sources.map((id) => codes.get(id)).join(', '),
      })
    return scopeCache.get(sources)
  }
  for (const { rule, row, related, scopes, evidence } of findings.values()) {
    const sources = scopes.size === 1 ? scopes.values().next().value : [...new Set([...scopes].flat())]
    const { states, digest } = describe(sources)
    const others = [...related]
    const names =
      rule === 'GL04'
        ? others.map((r) => (r.box ? r.priority : codes.get(r.edge.from) + ' ' + r.priority)).join(', ')
        : labels(others)
    const scope = 'From ' + states + ' · '
    const { priority } = row
    // The edge identifies the exact related branch even if one global
    // condition has several targets. Include the primary box for locating.
    const targets = [...row.targets, ...others.map((r) => r.targets[0])]
    const deps = [row.digest, others.map((r) => r.digest), digest]
    let message, detail
    if (rule === 'ST08') {
      message = priority + ' duplicates ' + names
      detail = scope + 'same target and condition as ' + expression(others[0]) + '.'
    } else if (rule === 'GL03') {
      message = priority + ' can hold ' + states
      targets.push(target('state', row.edge.to))
      detail = expression(row) + ' may prevent an exit via ' + names + '.'
    } else if (rule === 'GL04') {
      message = priority + ' is unconditional'
      detail = scope + (names ? 'blocks ' + names + '.' : 'always matches when reached.')
    } else if (rule === 'PR01') {
      message = priority + ' blocks later branches'
      detail = scope + expression(row) + ' always matches before ' + names + '.'
    } else if (rule === 'PR02') {
      message =
        priority + ' is shadowed ' + (sources.length < row.sources.length ? 'on some sources' : 'by ' + names)
      detail = scope + expression(row) + ' is covered by ' + others.map(expression).join(' or ') + '.'
    } else {
      message = priority + ' overlaps ' + names
      detail = scope + evidence
    }
    add(rule, targets, message, detail, deps)
  }
  return graph
}
