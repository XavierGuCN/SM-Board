import React, { useState } from 'react'
import { ChevronRight, X } from 'lucide-react'
import { DisplayOptions } from './Sidebar'
import { Formatted } from './TransitionTable'
import { shapeNames } from './shapes'
import { toggled } from './model'
import { initialOutput, isCounter } from './outputBehavior.js'
import { useOutputMark } from './ActionHighlight'
import { outputAction } from './outputAction.js'
import { OutputAction } from './OutputPreset'
import { conditionSummary, editableLabel, isUnconfirmedClock, oneClockLabel } from './conditionText'
import { includesSource, sourceLabel, sourceSet } from './conditionSources'
import { orderedRules, rulesForState } from './priorities'

function Field({ item, field, fallback }) {
  if (item?.rich?.[field] && (field !== 'label' || item.label?.trim()))
    return <Formatted rich={item.rich[field]} />
  return field === 'label' ? editableLabel(item) : (item?.[field] ?? fallback)
}

function StateLinks({ states, select, holdId }) {
  return states.map((s) => (
    <button
      key={s.id}
      className="viewer-link code"
      onClick={() => select({ kind: 'state', id: s.id, locate: true })}
    >
      <b>{s.code}</b>
      <span>
        {s.name}
        {s.id === holdId && <small>Global hold</small>}
      </span>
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

function OutputValue({ doc, state, signal }) {
  const getMark = useOutputMark()
  const value = state.values[signal.id] ?? initialOutput(signal)
  const action = outputAction(doc, state, signal)
  const mark = getMark(signal, value, action)
  return (
    <div className="code" data-marked={mark === 'value' || undefined}>
      <OutputAction action={action} mark={mark} />
      <Field item={state} field={'value:' + signal.id} fallback={value} />
    </div>
  )
}

function Details({ doc, graph, panel, select, commit }) {
  const states = new Map(doc.states.map((s) => [s.id, s]))
  const boxes = new Map(doc.texts.map((t) => [t.id, t]))
  const rules = orderedRules(doc)
  function transitions(list, title, incoming = false) {
    if (!list.length) return null
    return (
      <section>
        <h3>{title}</h3>
        {list.map(({ edge, box, priority }) => {
          const hold = !incoming && box && panel.kind === 'state' && panel.id === edge.to
          return (
            <button
              key={edge.id}
              className="viewer-link code"
              onClick={() => select({ kind: 'edge', id: edge.id, locate: true })}
            >
              <b>{priority}</b>
              <span>
                <small>
                  {incoming
                    ? states.get(edge.from)?.code || 'Global condition'
                    : (hold ? 'Global hold · ' : 'To ') + states.get(edge.to)?.code}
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
  function sources(box, rule) {
    const edge = rule?.edge
    const set = rule ? rule.sourceIds : sourceSet(doc, box)
    const matches = doc.states.filter((s) => includesSource(set, s.id))
    return (
      <section>
        <h3>Source states</h3>
        <div className="viewer-scope">{sourceLabel(doc.states, box, edge ? [edge] : doc.transitions)}</div>
        <StateLinks states={matches} select={select} holdId={edge?.to} />
      </section>
    )
  }
  function rtl(item) {
    if (!item.rtlCondition?.trim()) return null
    return (
      <section>
        <h3>{item.role === 'global' ? 'Global RTL condition' : 'RTL condition'}</h3>
        <div className="viewer-content code">{item.rtlCondition}</div>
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
    const applicable = rulesForState(rules, id)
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
          applicable.filter((rule) => rule.box),
          'Global conditions',
        )}
        {transitions(
          applicable.filter((rule) => !rule.box),
          'Outgoing transitions',
        )}
        {transitions(
          rules.filter(({ edge }) => edge.to === id),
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
                <OutputValue doc={doc} state={item} signal={sig} />
                {isCounter(sig) && (
                  <small>
                    FSM Counter · Reset to {sig.defaultValue}
                    {sig.resetCondition && ' when ' + sig.resetCondition}
                  </small>
                )}
                {item.outputNotes?.[sig.id] && <small>{item.outputNotes[sig.id]}</small>}
                {sig.description && <small>{sig.description}</small>}
              </div>
            ))}
          </section>
        )}
      </>
    )
  }
  if (panel.kind === 'edge') {
    const rule = rules.find(({ edge }) => edge.id === id)
    const { edge, box, priority } = rule
    return (
      <>
        <section>
          <h3>{priority} · Condition</h3>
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
            {isUnconfirmedClock(edge, box) ? oneClockLabel : <Field item={edge} field="label" />}
          </div>
        </section>
        {box && rtl(box)}
        {rtl(edge)}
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
        {box && sources(box, rule)}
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
        {rtl(box)}
        {transitions(
          rules.filter(({ edge }) => edge.from === id),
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
    rules.filter(({ edge }) => joint?.edgeIds.includes(edge.id)),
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
