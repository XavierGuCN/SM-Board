import React from 'react'
import { Globe } from 'lucide-react'
import { globalBox } from './globalBox.js'
import { describedOutput } from './outputBehavior.js'
import { ActionHighlight, useOutputMark } from './ActionHighlight'
import { JunctionArrows } from './DisplayPreferences'
import { junctionMarkers } from './junctionMarkers.js'
import { Outline } from './Shape'
import { Frames, SegmentTargets } from './EditingLayer'
import { idsOf } from './editing'
import { includesSource, sourceSet } from './conditionSources.js'
import { mono, sans, outputMarker } from './geometry'
import { Lines, RichBox } from './RichSvg'
import { download } from './files'
import { renderToStaticMarkup } from 'react-dom/server'

// In the editor the SVG follows the active CSS theme. A standalone export
// receives concrete colors so it never depends on the application stylesheet.
const tokens = [
  'ink',
  'text',
  'soft',
  'panel',
  'canvas',
  'edge',
  'nodeLine',
  'nodeHeader',
  'nodeRule',
  'muted',
  'labelLine',
  'valueFill',
]
const live = Object.fromEntries(tokens.map((k) => [k, 'var(--' + k + ')']))

// Use the higher WCAG contrast ratio of white and black for a user-defined fill.
function titleColor(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const channel = parseInt(hex.slice(i, i + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > Math.sqrt(0.0525) - 0.05 ? '#000000' : '#ffffff'
}

function NodeBox({ n, selected, reference, inScope, interactive, readOnly, connecting, source, tones, index }) {
  const getMark = useOutputMark()
  const { w, h, tint } = n
  const clip = 'sf-node-' + index
  const strong = selected || source
  const color = strong ? tones.ink : tones.nodeLine
  return (
    <g
      transform={`translate(${n.left} ${n.top})`}
      className={'node' + (strong ? ' active' : '') + (connecting ? ' target' : '')}
      data-state={n.id}
      data-reference={reference || undefined}
      data-scope-source={inScope || undefined}
      data-shape={n.shape}
      data-initial={n.initial || undefined}
      role={interactive ? 'button' : undefined}
      aria-label={n.code + ' ' + n.name}
    >
      {inScope && (
        <Outline
          node={n}
          expand={4}
          stroke={tones.ink}
          strokeWidth={2}
          strokeOpacity={0.85}
          fill="none"
          pointerEvents="none"
        />
      )}
      {strong && (
        <Outline
          node={n}
          expand={4.5}
          stroke={color}
          fill="none"
          strokeWidth={reference ? 1.5 : 3}
          strokeOpacity={reference ? 1 : tint ? 0.4 : 0.18}
        />
      )}
      <Outline
        node={n}
        className="node-base"
        fill={h === 50 && tint ? tint : tones.panel}
        stroke={tint || color}
        strokeWidth={strong ? 2.2 : 1.25}
      />
      {h > 50 && (
        <>
          <defs>
            <clipPath id={clip}>
              <Outline node={n} />
            </clipPath>
          </defs>
          <g clipPath={'url(#' + clip + ')'} pointerEvents="none">
            {tint && <rect width={n.w} height={n.h} fill={tint} opacity=".06" />}
            <rect width={n.w} height={49.5} fill={tint || tones.nodeHeader} />
            <path d={`M0 49.5h${n.w}`} stroke={tones.nodeRule} />
          </g>
          <Outline
            node={n}
            fill="none"
            stroke={tint || color}
            strokeWidth={strong ? 2.2 : 1.25}
            pointerEvents="none"
          />
        </>
      )}
      {tint && (
        <Outline
          node={n}
          fill="none"
          stroke={tones.ink}
          strokeOpacity={strong ? 0.75 : 0.42}
          strokeWidth={strong ? 2.2 : 1.25}
          pointerEvents="none"
        />
      )}
      <g>
        <g fontFamily={mono} fill={tint ? titleColor(tint) : tones.ink}>
          <Lines
            data-field="code"
            rich={n.rich?.code}
            lines={[n.code]}
            className="state-code"
            x="16"
            y="30.5"
            fontSize="15.5"
            fontWeight="500"
            opacity=".76"
          />
          <path d={`M${26 + n.codeWidth} 16v17`} stroke={tint ? titleColor(tint) : tones.ink} opacity=".24" />
          <Lines
            data-field="name"
            rich={n.rich?.name}
            lines={[n.name]}
            className="state-name"
            x={37 + n.codeWidth}
            y="30.5"
            fontSize="16"
            fontWeight="500"
          />
        </g>
        {n.outputs.map((sig) => {
          const value = sig.value
          const mark = getMark(sig, value, sig.action)
          const vw = sig.chipWidth
          const multi = sig.lines.length > 1
          return (
            <g
              key={sig.id}
              className="output"
              data-signal={sig.id}
              transform={`translate(0,${sig.y})`}
              fontFamily={mono}
            >
              <title>{sig.name + ' = ' + (interactive ? describedOutput(n, sig) : value)}</title>
              <Lines
                data-field="name"
                rich={sig.rich?.name}
                lines={sig.names}
                x={16}
                y={4.5 - (sig.names.length - 1) * 9}
                fontSize={13.5}
                fill={tones.text}
              />
              {sig.action && (
                <text
                  className="output-marker"
                  x={w - vw - 16 - outputMarker.gap}
                  y={3.5}
                  fontSize={outputMarker.size}
                  textAnchor="end"
                  fill={mark === 'action' ? tones.ink : tones.muted}
                  fontWeight={mark === 'action' ? 700 : undefined}
                >
                  ({sig.action})
                </text>
              )}
              <rect
                className="output-chip"
                x={w - vw - 16}
                y={-sig.chipHeight / 2}
                width={vw}
                height={sig.chipHeight}
                rx="5"
                fill={tones.valueFill}
              />
              <Lines
                data-field="value"
                rich={n.rich?.['value:' + sig.id]}
                lines={sig.lines}
                x={multi ? w - vw - 9 : w - vw / 2 - 16}
                y={4.5 - (sig.lines.length - 1) * 9}
                fontSize={13}
                fontWeight={mark === 'value' ? 700 : 500}
                textAnchor={multi ? 'start' : 'middle'}
                fill={tones.text}
              />
            </g>
          )
        })}
      </g>
      {interactive && !readOnly && <Ports w={n.w} h={n.h} id={n.id} tones={tones} color={color} />}
    </g>
  )
}

function Ports({ w, h, id, tones, color }) {
  return [
    [0, h / 2],
    [w, h / 2],
    [w / 2, 0],
    [w / 2, h],
  ].map(([x, y], idx) => (
    <g key={idx} className="port" data-port={id} data-side={['left', 'right', 'top', 'bottom'][idx]}>
      <circle cx={x} cy={y} r="10" fill="transparent" />
      <circle cx={x} cy={y} r="4.5" fill={tones.panel} stroke={color} strokeWidth="2" />
    </g>
  ))
}

function NoteBox({ n, active, interactive, tones }) {
  if (!interactive && !n.text && (!n.border || n.border === 'none')) return null
  const { w, h, padding, fontSize, lineHeight, align = 'left', border = 'none' } = n
  const x = align === 'center' ? w / 2 : align === 'right' ? w - padding : padding
  const anchor = align === 'center' ? 'middle' : align === 'right' ? 'end' : 'start'
  const framed = border !== 'none'
  return (
    <g
      className={'note-box' + (active ? ' active' : '')}
      data-text={n.id}
      data-role="note"
      role={interactive ? 'button' : undefined}
      aria-label={(n.noteFor ? 'State note ' : 'Text box ') + n.text}
      transform={`translate(${n.left} ${n.top})`}
    >
      <rect
        className="note-base"
        width={w}
        height={h}
        rx="3"
        fill={framed ? tones.panel : 'transparent'}
        stroke={framed ? tones.nodeLine : 'none'}
        strokeWidth="1.3"
        strokeDasharray={border === 'dashed' ? '6 4' : undefined}
      />
      {interactive && (
        <rect
          className="note-selection"
          x="-3"
          y="-3"
          width={w + 6}
          height={h + 6}
          rx="5"
          fill="none"
          stroke={tones.ink}
          strokeOpacity={active ? 0.85 : 0}
          strokeWidth="1.3"
          strokeDasharray="4 3"
          pointerEvents="none"
        />
      )}
      {n.richLayout ? (
        <RichBox n={n} tones={tones} />
      ) : (
        (n.text || interactive) && (
          <g data-field="text">
            {n.lines.map((line, i) => (
              <text
                key={i}
                x={x}
                y={padding + (i + 0.5) * lineHeight + fontSize * 0.34}
                textAnchor={anchor}
                fontSize={fontSize}
                fontWeight={n.bold ? 600 : 400}
                fontFamily={sans}
                xmlSpace="preserve"
                fill={n.text ? tones.ink : tones.soft}
              >
                {line}
              </text>
            ))}
          </g>
        )
      )}
    </g>
  )
}

function GlobalBox({ n, active, reference, interactive, readOnly, connecting, tones }) {
  const color = active ? tones.ink : tones.nodeLine
  const { padding, top, font, leading, icon, sourceFont, sourceLeading } = globalBox
  const baseline = top + leading / 2 + 5
  const footer = n.h - top - sourceLeading / 2
  return (
    <g
      className={'global-box' + (active ? ' active' : '') + (connecting ? ' target' : '')}
      data-text={n.id}
      data-reference={reference || undefined}
      transform={`translate(${n.left} ${n.top})`}
      role={interactive ? 'button' : undefined}
      aria-label={'Global condition ' + n.text + ', ' + n.sourceText}
    >
      <title>{(n.text || 'Global condition') + '\n' + n.sourceText}</title>
      {active && (
        <rect
          x="-4"
          y="-4"
          width={n.w + 8}
          height={n.h + 8}
          stroke={color}
          strokeOpacity={reference ? 1 : 0.22}
          strokeWidth={reference ? 1.5 : 3}
          fill="none"
          rx="12"
        />
      )}
      <rect
        className="text-base"
        width={n.w}
        height={n.h}
        rx="9"
        strokeWidth={active ? 2 : 1.4}
        strokeDasharray="6 4"
        stroke={color}
        fill={tones.panel}
      />
      <g data-field="text">
        {n.rich?.text && n.text ? (
          <Lines
            lines={n.lines}
            rich={n.rich.text}
            x={padding}
            y={baseline}
            step={leading}
            fontSize={font}
            fill={tones.ink}
            fontFamily={mono}
          />
        ) : (
          n.lines.map((line, i) => (
            <text
              key={i}
              x={padding}
              y={baseline + i * leading}
              fontSize={font}
              fill={n.text ? tones.ink : tones.soft}
              fontFamily={mono}
              xmlSpace="preserve"
            >
              {line}
            </text>
          ))
        )}
      </g>
      <Globe
        x={padding}
        y={footer - icon / 2}
        size={icon}
        color={tones.soft}
        aria-hidden="true"
        pointerEvents="none"
      />
      <Lines
        className="condition-sources"
        x={n.w - padding}
        y={footer + 4 - (n.sourceLines.length - 1) * sourceLeading}
        step={sourceLeading}
        textAnchor="end"
        fontSize={sourceFont}
        fill={tones.soft}
        lines={n.sourceLines}
      />
      {interactive && !readOnly && <Ports w={n.w} h={n.h} id={n.id} tones={tones} color={color} />}
    </g>
  )
}
// A wire rendered later must never own a click inside another wire's
// text. Cut all labels out of the paint and the transparent hit strokes.
// The active editing handles still render above this layer.
function LabelCutout({ id, bounds, labels }) {
  const { left, top, width, height } = bounds
  let path = `M${left - 32} ${top - 32}h${width + 64}v${height + 64}h${-width - 64}Z`
  for (const [{ labelWidth: w, labelHeight: h }, { x, y }] of labels) {
    path += ` M${x - w / 2} ${y - h / 2}h${w}v${h}h${-w}Z`
  }
  return (
    <clipPath id={id}>
      <path clipRule="evenodd" d={path} />
    </clipPath>
  )
}

// Keep the measurement on its guide. Shift a conflicting condition only
// during the drag, leaving the actual path and its stored label untouched.
function besideMeasurement(point, width, height, measurements, nodes, zoom) {
  if (!width) return point
  const badges = measurements.map(({ x, y, width: w, height: h, orientation, scale }) => ({
    x,
    y,
    horizontal: orientation === 'horizontal',
    dx: (w * scale + width) / 2 + 5 / zoom,
    dy: (h * scale + height) / 2 + 5 / zoom,
  }))
  const touches = ({ x, y }, badge) => Math.abs(x - badge.x) < badge.dx && Math.abs(y - badge.y) < badge.dy
  const badge = badges.find((b) => touches(point, b))
  if (!badge) return point
  const { x, y, dx, dy, horizontal } = badge
  const direction = (horizontal ? point.y < y : point.x < x) ? -1 : 1
  const positions = [direction, -direction].map((sign) =>
    horizontal ? { x: point.x, y: y + dy * sign } : { x: x + dx * sign, y: point.y },
  )
  const free = positions.find(
    (p) =>
      !badges.some((b) => b !== badge && touches(p, b)) &&
      !nodes.some(
        (n) =>
          n.left < p.x + width / 2 &&
          n.right > p.x - width / 2 &&
          n.top < p.y + height / 2 &&
          n.bottom > p.y - height / 2,
      ),
  )
  return free ?? positions[0]
}
// Round, zero-length dashes are dots. Animate a single copy of the actual
// route so bends, Béziers and loops need no per-frame JS or hit targets.
function EdgeFlow({ edge, zoom }) {
  const { points, start, end } = edge
  // The control polygon is only a spacing estimate for curves. The browser
  // measures the animation along the painted curve itself.
  let length = 0
  for (let i = 1; i < points.length; i++) {
    length += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y)
  }
  if (!length) return null
  const diameter = Math.max(3.5, Math.min(8, 6.6 * zoom)) / zoom
  // Short, labelled transitions have very little exposed line on either
  // side of the label. Reduce the interval so a dot stays visible.
  const horizontal = Math.abs(end.x - start.x) > Math.abs(end.y - start.y)
  const covered =
    points.length === 2 && edge.labelWidth && !edge.wireMid
      ? horizontal
        ? edge.labelWidth
        : edge.labelHeight
      : 0
  const gap = Math.max(18, diameter * 2.5, Math.min(164, length / 2, (length - covered) * 0.62))
  return (
    <path
      className="edge-flow"
      d={edge.path}
      fill="none"
      strokeLinecap="round"
      strokeWidth={diameter}
      strokeDasharray={'0 ' + gap}
      style={{ '--flow-gap': gap + 'px', animationDuration: Math.max(0.8, gap / 70) + 's' }}
      pointerEvents="none"
      aria-hidden="true"
    />
  )
}

export function Drawing({
  graph,
  measurement,
  selection,
  zoom = 1,
  connecting = false,
  from = '',
  branchTarget,
  drawingFork = false,
  interactive = true,
  readOnly = false,
  showFlow = false,
  tones = live,
}) {
  const { edges, nodes, junctions = [] } = graph
  const { enabled: showArrows } = React.useContext(JunctionArrows)
  const markers = React.useMemo(
    () => (showArrows && junctions.length ? junctionMarkers(edges, junctions) : null),
    [showArrows, edges, junctions],
  )
  const cutout = React.useId()
  const labels = new Map()
  for (const e of edges) {
    if (!e.labelWidth) continue
    const label = measurement
      ? besideMeasurement(e.mid, e.labelWidth, e.labelHeight, measurement, nodes, zoom)
      : e.mid
    labels.set(e, label)
  }
  const clip = labels.size ? 'url(#' + cutout + ')' : undefined
  const selected = new Set(idsOf(selection))
  const conditions = new Map(nodes.filter((n) => n.kind === 'text' && n.role !== 'note').map((n) => [n.id, n]))
  const activeCondition = selection?.kind === 'text' && conditions.get(selection.id)
  const scopeDoc = { states: nodes.filter((n) => n.kind !== 'text'), transitions: edges }
  const selectedIds = scopeDoc.states.filter((n) => selected.has(n.id)).map((n) => n.id)
  const activeSources = activeCondition && sourceSet(scopeDoc, activeCondition)
  function showOutgoing(edge) {
    const condition = conditions.get(edge.from)
    if (!condition) return selected.has(edge.from)
    if (!selectedIds.length) return false
    const sources = sourceSet(scopeDoc, condition, edge.to)
    return selectedIds.some((id) => includesSource(sources, id))
  }
  const flowing = new Set(interactive && showFlow ? edges.filter(showOutgoing).map((e) => e.id) : [])
  return (
    <g fontFamily={sans}>
      <defs>
        {!!labels.size && <LabelCutout id={cutout} bounds={graph.bounds} labels={labels} />}
        {[tones.edge, tones.ink].map((color, i) => (
          <marker
            key={i}
            id={'tip' + i}
            markerUnits="userSpaceOnUse"
            viewBox="0 0 12 12"
            refX="10"
            refY="6"
            markerWidth="12"
            markerHeight="12"
            orient="auto-start-reverse"
          >
            <path d="M1 1.7Q.6 1 1.7 1L11 5.6Q11.8 6 11 6.4L1.7 11Q.6 11 1 10.3L2.4 6Z" fill={color} />
          </marker>
        ))}
      </defs>
      <Frames groups={graph.groups} selection={selection} tones={tones} interactive={interactive} />
      {junctions.map((j) => {
        const active = selection?.kind === 'edge' && j.edgeIds.includes(selection.id)
        const axis = j.trunkAxis ?? (j.rootKey && (j.end.x === j.start.x ? 'y' : 'x'))
        return (
          <g key={j.key} clipPath={clip}>
            <path
              className="junction-stem"
              data-direction={j.incoming ? 'incoming' : 'outgoing'}
              strokeDasharray={j.global ? '6 4' : undefined}
              markerEnd={j.incoming && !j.rootKey ? (active ? 'url(#tip1)' : 'url(#tip0)') : undefined}
              d={j.path}
              stroke={active ? tones.ink : tones.edge}
              strokeWidth={active ? 2.7 : 1.8}
              fill="none"
            />
            {j.edgeIds.some((id) => flowing.has(id)) && <EdgeFlow edge={j} zoom={zoom} />}
            {interactive && (
              <path
                d={j.path}
                fill="none"
                stroke="transparent"
                strokeWidth={12 / zoom}
                data-junction={j.key}
                data-run={axis && (axis === 'y' ? 'v' : 'h')}
              />
            )}
          </g>
        )
      })}
      {[...edges]
        .sort((a, b) => a.labelHeight - b.labelHeight)
        .map((e) => {
          const highlight = selection?.kind === 'edge' && selection.id === e.id
          const selectedLabel = highlight && selection.label
          const color = highlight ? tones.ink : tones.edge
          const label = labels.get(e)
          return (
            <g
              className={'edge' + (highlight ? ' active' : '')}
              key={e.id}
              data-edge={e.id}
              role={interactive ? 'button' : undefined}
              aria-label={[e.priority, e.text].filter(Boolean).join(' ') || 'Transition'}
            >
              <g clipPath={clip}>
                <path
                  className="edge-line"
                  d={e.path}
                  fill="none"
                  stroke={color}
                  strokeDasharray={e.global ? '6 4' : undefined}
                  strokeWidth={highlight ? 2.7 : 1.8}
                  markerEnd={e.mergeKey ? undefined : highlight ? 'url(#tip1)' : 'url(#tip0)'}
                />
                {flowing.has(e.id) && <EdgeFlow edge={e} zoom={zoom} />}
                {e.wireMid && (
                  <path
                    className="label-leader"
                    d={`M${e.wireMid.x} ${e.wireMid.y} L${label.x} ${label.y}`}
                    fill="none"
                    stroke={color}
                    strokeWidth={1}
                    strokeDasharray="3 3"
                    opacity=".65"
                    pointerEvents="none"
                  />
                )}
                {interactive &&
                  (e.segments.length && !readOnly ? (
                    <SegmentTargets edge={e} zoom={zoom} />
                  ) : (
                    <path
                      d={e.path}
                      fill="none"
                      stroke="transparent"
                      strokeWidth={readOnly ? 12 / Math.max(0.35, zoom) : 16}
                    />
                  ))}
              </g>
              {!!e.labelWidth && (
                <g
                  className={'edge-label' + (selectedLabel ? ' active' : '')}
                  transform={`translate(${label.x} ${label.y})`}
                >
                  <rect
                    className="edge-bg"
                    x={-e.labelWidth / 2}
                    y={-e.labelHeight / 2}
                    width={e.labelWidth}
                    height={e.labelHeight}
                    rx="5"
                    pointerEvents="all"
                    fill={graph.labelBackground ? tones.canvas : 'none'}
                    stroke={graph.labelBorder ? (selectedLabel ? tones.ink : tones.labelLine) : 'none'}
                    strokeWidth="1"
                  />
                  {e.priority && (
                    <text
                      className="edge-priority"
                      x={-e.tw / 2}
                      y="4"
                      textAnchor="middle"
                      fontSize="12"
                      fontWeight="700"
                      fontFamily={mono}
                      fill={selectedLabel ? tones.ink : tones.soft}
                    >
                      {e.priority}
                    </text>
                  )}
                  {e.priority && e.text && (
                    <path
                      d={`M${e.pw - e.labelWidth / 2} ${5 - e.labelHeight / 2}v${e.labelHeight - 10}`}
                      stroke={selectedLabel ? tones.ink : tones.labelLine}
                    />
                  )}
                  {e.text && (
                    <Lines
                      data-field="label"
                      rich={e.label?.trim() ? e.rich?.label : undefined}
                      lines={e.lines}
                      className="edge-condition"
                      x={e.lines.length === 1 ? (e.pw - e.clockWidth) / 2 : e.pw - e.labelWidth / 2 + 8.5}
                      y={16.3 - e.labelHeight / 2}
                      textAnchor={e.lines.length === 1 ? 'middle' : 'start'}
                      fontSize={13}
                      fontFamily={mono}
                      fill={selectedLabel ? tones.ink : e.oneClock ? tones.muted : tones.text}
                    />
                  )}
                  {!!e.clockWidth && (
                    <g
                      className="clock-flag"
                      data-clock-edge={interactive && !readOnly ? e.id : undefined}
                      transform={`translate(${e.labelWidth / 2 - 12} 0)`}
                      role={interactive && !readOnly ? 'button' : undefined}
                      tabIndex={interactive && !readOnly ? 0 : undefined}
                      aria-label={interactive && !readOnly ? 'Confirm One Clock' : 'Unconfirmed One Clock'}
                      stroke={tones.soft}
                      strokeWidth="1.3"
                      fill="none"
                    >
                      {interactive && (
                        <rect x="-10" y="-11" width="21" height="22" fill="transparent" stroke="none" />
                      )}
                      <circle r="6" />
                      <path d="M0 -3V.7M0 3v.1" strokeLinecap="round" strokeWidth="1.8" />
                    </g>
                  )}
                </g>
              )}
            </g>
          )
        })}
      {junctions.map((j, i) => {
        const active = selection?.kind === 'edge' && j.edgeIds.includes(selection.id)
        const radius = interactive ? Math.max(4, Math.min(8, 4.5 / zoom)) : 4.5
        const marker = markers?.[i]
        return (
          <g
            key={j.key}
            className={'junction' + (active ? ' active' : '')}
            data-junction={j.key}
            data-split={j.rootKey ? 'auto' : undefined}
            data-source={j.from}
            data-target={j.to}
            data-direction={j.incoming ? 'incoming' : 'outgoing'}
            aria-label={
              interactive
                ? (j.incoming ? 'Merge junction, ' : 'Shared junction, ') + j.edgeIds.length + ' branches'
                : undefined
            }
          >
            {interactive && (
              <>
                {!readOnly && (
                  <title>
                    {j.incoming
                      ? 'Drag to a state or global condition to add a source'
                      : 'Drag to a state to add a transition'}
                    {j.rootKey || j.trunkAxis
                      ? ' · Drag to move the shared line'
                      : ' · Drag to empty space to move'}
                    {' · Shift-drag to anchor to a state'}
                    {' · Double-click to reset'}
                  </title>
                )}
                <circle cx={j.x} cy={j.y} r={Math.min(18, 11 / zoom)} fill="transparent" />
                <circle
                  className="junction-halo"
                  cx={j.x}
                  cy={j.y}
                  r={radius + 3 / zoom}
                  stroke={tones.ink}
                  strokeWidth={1 / zoom}
                  fill="none"
                  pointerEvents="none"
                />
              </>
            )}
            {marker ? (
              <path
                className="junction-arrow"
                d={marker.outward ? 'M2.3 0L0 -1L.3 0L0 1Z' : 'M0 0L-2.3 -1L-2 0L-2.3 1Z'}
                transform={`translate(${j.x} ${j.y}) rotate(${marker.angle}) scale(${radius})`}
                fill={tones.ink}
              />
            ) : (
              <circle className="junction-dot" cx={j.x} cy={j.y} r={radius} fill={tones.ink} />
            )}
          </g>
        )
      })}
      {graph.badges.map((badge) => (
        <g
          key={badge.state}
          data-global-state={badge.state}
          transform={`translate(${badge.x - badge.w / 2} ${badge.y - badge.h / 2})`}
        >
          {badge.cells.map((cell) => {
            const active =
              activeCondition?.id === cell.boxId || (selection?.kind === 'edge' && selection.id === cell.id)
            return (
              <g
                key={cell.id}
                className="global-badge"
                data-global-edge={cell.id}
                data-global-condition={cell.boxId}
                role={interactive ? 'button' : undefined}
                tabIndex={interactive ? 0 : undefined}
                aria-label={
                  interactive
                    ? 'Go to global condition ' +
                      cell.label +
                      (cell.hold ? ', Global hold, ' : ', ') +
                      (cell.condition || cell.target)
                    : undefined
                }
                transform={`translate(${cell.x} ${cell.y})`}
              >
                <title>
                  {[cell.label, cell.hold && 'Global hold', cell.condition].filter(Boolean).join(' · ')} →{' '}
                  {cell.target}
                </title>
                <rect width={cell.w} height={cell.h} fill={tones.canvas} />
                <text
                  x={cell.w / 2}
                  y={cell.h / 2 + 3.5}
                  fontSize="11"
                  fontFamily={mono}
                  fontWeight="400"
                  textAnchor="middle"
                  fill={active ? tones.soft : tones.muted}
                >
                  {cell.label}
                </text>
              </g>
            )
          })}
        </g>
      ))}
      {nodes.map((n, index) =>
        n.role === 'note' ? (
          <NoteBox
            key={n.id}
            n={n}
            active={selection?.kind === 'text' && selection.id === n.id}
            interactive={interactive}
            tones={tones}
          />
        ) : n.kind === 'text' ? (
          <GlobalBox
            key={n.id}
            n={n}
            active={from === n.id || branchTarget === n.id || selected.has(n.id)}
            reference={selection?.kind === 'multi' && selection.referenceId === n.id}
            interactive={interactive}
            readOnly={readOnly}
            connecting={connecting && !drawingFork}
            tones={tones}
          />
        ) : (
          <NodeBox
            key={n.id}
            index={index}
            n={n}
            tones={tones}
            selected={selected.has(n.id)}
            reference={selection?.kind === 'multi' && selection.referenceId === n.id}
            inScope={activeCondition && includesSource(activeSources, n.id)}
            source={from === n.id || branchTarget === n.id}
            readOnly={readOnly}
            connecting={connecting}
            interactive={interactive}
          />
        ),
      )}
    </g>
  )
}

export async function exportDiagram(
  graph,
  name,
  type,
  highlight = { enabled: false },
  arrows = { enabled: false },
) {
  const b = graph.bounds,
    w = Math.ceil(b.width + 100),
    h = Math.ceil(b.height + 100)
  const css = getComputedStyle(document.documentElement)
  const tones = Object.fromEntries(tokens.map((k) => [k, css.getPropertyValue('--' + k).trim()]))
  const markup = renderToStaticMarkup(
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={w}
      height={h}
      viewBox={`${b.left - 50} ${b.top - 50} ${w} ${h}`}
    >
      <rect x={b.left - 50} y={b.top - 50} width={w} height={h} fill={tones.canvas} />
      <ActionHighlight value={highlight}>
        <JunctionArrows value={arrows}>
          <Drawing graph={graph} interactive={false} tones={tones} />
        </JunctionArrows>
      </ActionHighlight>
    </svg>,
  )
  const file = new Blob([markup], { type: 'image/svg+xml;charset=utf-8' })
  if (type === 'svg') return download(file, name + '.svg')
  const image = new Image(),
    url = URL.createObjectURL(file)
  try {
    image.src = url
    await image.decode()
    const el = document.createElement('canvas'),
      scale = Math.min(2, 9500 / Math.max(w, h))
    el.width = Math.ceil(w * scale)
    el.height = Math.ceil(h * scale)
    el.getContext('2d').drawImage(image, 0, 0, el.width, el.height)
    const png = await new Promise((r) => el.toBlob(r, 'image/png'))
    if (!png) throw Error('Image export failed. Try exporting as SVG.')
    download(png, name + '.png')
  } finally {
    URL.revokeObjectURL(url)
  }
}
