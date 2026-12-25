import React, { useState } from 'react'
import { ChevronRight, X } from 'lucide-react'
import { DisplayOptions } from './Sidebar'
import { Formatted } from './TransitionTable'
import { shapeNames } from './shapes'
import { toggled } from './model'
import { conditionSummary, isOneClock, oneClockLabel } from './conditionText'
import { includesSource, sourceLabel, sourceSet } from './conditionSources'
import { transitionPriorities } from './priorities'

function Field({ item, field, fallback }) {
  return item?.rich?.[field] ? <Formatted rich={item.rich[field]} /> : (item?.[field] ?? fallback)
}

function StateLinks({ states, select }) {
  return states.map((s) => (
    <button
      key={s.id}
      className="viewer-link code"
      onClick={() => select({ kind: 'state', id: s.id, locate: true })}
    >
      <b>{s.code}</b>
      <span>{s.name}</span>
      <ChevronRight size={14} />
    </button>
  ))
}

function Search({ doc, select }) {
  const [query, setQuery] = useState('')
  const matches = doc.states.filter((s) =>
    [s.code, s.name].some((value) => value.toLowerCase().includes(query.trim().toLowerCase())),
  )
  return (
    <section>
      <input
        type="search"
        className="field state-search"
        autoFocus
        aria-label="Search states"
        placeholder="Search by ID or name"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing && matches.length)
            select({ kind: 'state', id: matches[0].id, locate: true })
        }}
      />
      {matches.length ? <StateLinks states={matches} select={select} /> : <p>No matching states</p>}
    </section>
  )
}

function Details({ doc, graph, panel, select, commit }) {
  const states = new Map(doc.states.map((s) => [s.id, s]))
  const boxes = new Map(doc.texts.map((t) => [t.id, t]))
  const ranks = transitionPriorities(doc)
  function transitions(list, title, incoming = false) {
    if (!list.length) return null
    return (
      <section>
        <h3>{title}</h3>
        {list.map((edge) => {
          const box = boxes.get(edge.from)
          return (
            <button
              key={edge.id}
              className="viewer-link code"
              onClick={() => select({ kind: 'edge', id: edge.id, locate: true })}
            >
              <b>{ranks.get(edge.id).label}</b>
              <span>
                <small>
                  {incoming
                    ? states.get(edge.from)?.code || 'Global condition'
                    : 'To ' + states.get(edge.to)?.code}
                </small>
                {conditionSummary(edge, box)}
              </span>
              <ChevronRight size={14} />
            </button>
          )
        })}
      </section>
    )
  }
  function sources(box, edge) {
    const set = sourceSet(doc, box, edge?.to)
    const matches = doc.states.filter((s) => s.id !== edge?.to && includesSource(set, s.id))
    return (
      <section>
        <h3>Source states</h3>
        <div className="viewer-scope">{sourceLabel(doc.states, box, edge ? [edge] : doc.transitions)}</div>
        <StateLinks states={matches} select={select} />
      </section>
    )
  }
  function note(item) {
    return (
      item.note && (
        <section>
          <div className="section-heading">
            <h3>Note</h3>
            {panel.kind === 'state' && doc.showNotes && (
              <button
                className="text-btn"
                onClick={() => commit({ ...doc, hiddenNotes: toggled(doc.hiddenNotes, item.id) })}
              >
                {doc.hiddenNotes.includes(item.id) ? 'Show on canvas' : 'Hide on canvas'}
              </button>
            )}
          </div>
          <div className="viewer-content">
            <Field item={item} field="note" />
          </div>
        </section>
      )
    )
  }
  const id = panel.id
  if (panel.kind === 'state') {
    const item = states.get(id)
    const groups = doc.groups.filter((g) => g.ids.includes(id))
    const shared = doc.transitions.filter(
      (e) => boxes.has(e.from) && e.to !== id && includesSource(sourceSet(doc, boxes.get(e.from), e.to), id),
    )
    return (
      <>
        <section>
          <div className="viewer-content code viewer-title">
            <div>
              <Field item={item} field="code" />
            </div>
            <div>
              <Field item={item} field="name" />
            </div>
          </div>
          <div className="viewer-scope">
            {[
              doc.initial === id && 'Initial state',
              shapeNames[item.shape],
              item.tint,
              ...groups.map((g) => g.name),
            ]
              .filter(Boolean)
              .join(' · ')}
          </div>
        </section>
        {note(item)}
        {transitions(
          doc.transitions.filter((e) => e.from === id),
          'Outgoing transitions',
        )}
        {transitions(shared, 'Global conditions')}
        {transitions(
          doc.transitions.filter((e) => e.to === id),
          'Incoming transitions',
          true,
        )}
        {!!doc.signals.length && (
          <section>
            <h3>Output signals</h3>
            {doc.signals.map((sig) => (
              <div className="viewer-value" key={sig.id}>
                <div className="code">
                  <Field item={sig} field="name" />
                  {sig.width > 1 && ' [' + (sig.width - 1) + ':0]'}
                </div>
                <div className="code">
                  <Field
                    item={item}
                    field={'value:' + sig.id}
                    fallback={item.values[sig.id] ?? sig.defaultValue}
                  />
                </div>
                {sig.description && <small>{sig.description}</small>}
              </div>
            ))}
          </section>
        )}
      </>
    )
  }
  if (panel.kind === 'edge') {
    const edge = doc.transitions.find((e) => e.id === id)
    const box = boxes.get(edge.from)
    return (
      <>
        <section>
          <h3>{ranks.get(id).label} · Condition</h3>
          {box && (
            <button
              className="viewer-link code"
              onClick={() => select({ kind: 'text', id: box.id, locate: true })}
            >
              <span>
                <Field item={box} field="text" />
              </span>
              <ChevronRight size={14} />
            </button>
          )}
          <div className="viewer-content code">
            {isOneClock(edge, box) ? oneClockLabel : <Field item={edge} field="label" />}
          </div>
        </section>
        {note(edge)}
        <section>
          {!box && (
            <>
              <h3>From</h3>
              <StateLinks states={[states.get(edge.from)]} select={select} />
            </>
          )}
          <h3>To</h3>
          <StateLinks states={[states.get(edge.to)]} select={select} />
        </section>
        {box && sources(box, edge)}
        <section>
          <h3>Line style</h3>
          <div className="viewer-scope">
            {[edge.style || 'auto', (edge.fromPort || 'auto') + ' → ' + (edge.toPort || 'auto')].join(' · ')}
          </div>
        </section>
      </>
    )
  }
  if (panel.kind === 'text') {
    const box = boxes.get(id)
    return (
      <>
        <section className={'viewer-content' + (box.role === 'note' ? '' : ' code')}>
          <Field item={box} field="text" />
        </section>
        {transitions(
          doc.transitions.filter((e) => e.from === id),
          'Outgoing transitions',
        )}
        {box.role !== 'note' && sources(box)}
        {states.has(box.anchor?.id) && (
          <section>
            <h3>Anchored to</h3>
            <StateLinks states={[states.get(box.anchor.id)]} select={select} />
          </section>
        )}
      </>
    )
  }
  if (panel.kind === 'multi') {
    const group = doc.groups.find((g) => g.id === panel.frameId)
    return (
      <section>
        <h3>
          <Field item={group} field="name" />
        </h3>
        <StateLinks states={doc.states.filter((s) => group.ids.includes(s.id))} select={select} />
      </section>
    )
  }
  const joint = graph.junctions.find((j) => j.key === id)
  return transitions(
    doc.transitions.filter((e) => joint?.edgeIds.includes(e.id)),
    'Transitions',
    joint?.incoming,
  )
}

export default function ViewerInspector(props) {
  const { panel, doc, select } = props
  const titles = {
    display: 'Display options',
    search: 'Search states',
    state: 'State properties',
    edge: 'Transition properties',
    text: doc.texts.find((t) => t.id === panel.id)?.role === 'note' ? 'Text box' : 'Global condition',
    multi: 'Group',
    junction: 'Junction',
  }
  return (
    <aside className="sidebar viewer-inspector">
      <div className="side-header">
        <h2>{titles[panel.kind]}</h2>
        <button className="square-btn fold" aria-label="Close panel" onClick={() => select(null)}>
          <X size={17} />
        </button>
      </div>
      <div className="scroll-area" key={JSON.stringify(panel)}>
        {panel.kind === 'display' ? (
          <DisplayOptions {...props} />
        ) : panel.kind === 'search' ? (
          <Search {...props} />
        ) : (
          <Details {...props} />
        )}
      </div>
    </aside>
  )
}
