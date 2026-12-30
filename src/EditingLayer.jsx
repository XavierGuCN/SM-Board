import React from 'react'
import { mono } from './geometry'
import { Lines } from './RichSvg'
import { idsOf } from './editing'

// The frame is painted first. Its hit area catches only the space left
// uncovered by states, transitions and other interactive objects.
export function Frames({ groups, selection, tones, interactive }) {
  const ids = new Set(idsOf(selection))
  return (groups || []).map((g) => {
    const active = g.ids.every((id) => ids.has(id))
    const color = active ? tones.ink : tones.soft
    const { border = 'dashed', borderColor, fill } = g
    const stroke = border === 'none' ? 'none' : borderColor
    const r = { width: g.w, height: g.h, rx: 14 }
    return (
      <g
        key={g.id}
        data-group={g.id}
        className={'group-frame' + (active ? ' active' : '')}
        transform={`translate(${g.left} ${g.top})`}
        role={interactive ? 'button' : undefined}
        aria-label={g.name}
      >
        <title>{g.name}</title>
        <rect
          {...r}
          fill={fill ?? tones.soft}
          fillOpacity={fill ? 0.16 : active ? 0.055 : 0.025}
          stroke={stroke ?? color}
          style={interactive && stroke ? { stroke } : undefined}
          strokeWidth={active ? 1.8 : 1.2}
          strokeOpacity={active || borderColor ? 1 : 0.68}
          strokeDasharray={border === 'dashed' ? '7 5' : border === 'dotted' ? '1 5' : undefined}
          strokeLinecap={border === 'dotted' ? 'round' : undefined}
          pointerEvents="none"
        />
        {interactive && <rect {...r} stroke="transparent" strokeWidth="12" fill="transparent" />}
        <Lines
          data-field="name"
          rich={g.rich?.name}
          lines={g.title.lines}
          x={g.title.x}
          y="24"
          fontWeight="500"
          fontSize="14"
          fill={color}
        />
      </g>
    )
  })
}

function Handle({ p, kind, index = 0, z, title, adjacent }) {
  // Keep the endpoint hit area away from the middle of a short segment.
  const unit = 1 / Math.max(0.32, z)
  const size = adjacent ? Math.max(unit * 0.56, Math.min(unit, adjacent.length / 29)) : unit
  const endpoint = kind === 'from' || kind === 'to'
  return (
    <g
      data-grip={kind}
      data-index={index}
      aria-label={title}
      className={'edge-grip ' + kind}
      transform={`translate(${p.x} ${p.y}) scale(${size})`}
    >
      <title>{title}</title>
      <circle r={endpoint ? 11 : 9} fill="transparent" />
      <circle r={endpoint ? 6 : 4.8} fill="var(--panel)" stroke="var(--ink)" strokeWidth="1.8" />
      {kind === 'to' && <circle r="2.7" fill="var(--ink)" />}
    </g>
  )
}
export function EdgeEditor({ edge: e, z, snapPort }) {
  if (!e?.start || !e.end) return null
  const curve = e.handles.length === 2
  const aligned = snapPort === 'from' ? e.start : snapPort === 'to' ? e.end : null
  return (
    <g data-editor={e.id}>
      <SegmentTargets edge={e} zoom={z} handles />
      {curve &&
        e.handles.map((p, i) => {
          const a = i === 0 ? e.start : e.end
          return (
            <path
              key={i}
              d={`M${a.x} ${a.y}L${p.x} ${p.y}`}
              stroke="var(--soft)"
              strokeWidth={1 / z}
              strokeDasharray={`${4 / z} ${3 / z}`}
              pointerEvents="none"
            />
          )
        })}
      {curve &&
        e.handles.map((p, i) => (
          <Handle key={i} kind="control" index={i} p={p} z={z} title={'Curve control point ' + (i + 1)} />
        ))}
      <Handle p={e.start} adjacent={e.segments[0]} kind="from" z={z} title="Drag start point" />
      <Handle p={e.end} adjacent={e.segments.at(-1)} kind="to" z={z} title="Drag end point" />
      {aligned && (
        <circle
          data-snapped-port={snapPort}
          cx={aligned.x}
          cy={aligned.y}
          r={10 / z}
          stroke="var(--ink)"
          strokeWidth={1.5 / z}
          fill="none"
          pointerEvents="none"
        />
      )}
    </g>
  )
}

// A single run has a midpoint grip. Multi-segment paths use bars along each run.
export function SegmentTargets({ edge, zoom, handles = false }) {
  const scale = 1 / Math.max(zoom, 0.35)
  const single = edge.segments.length === 1
  return edge.segments.map(({ x, y, length, axis }, i) => {
    if (handles && length * zoom < 17) return null
    const a = edge.points[i],
      b = edge.points[i + 1]
    const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI
    const halfWidth = Math.min(6, length * zoom * 0.2)
    const title = single
      ? 'Drag to bend the line'
      : axis === 'h'
        ? 'Drag the horizontal segment up or down'
        : 'Drag the vertical segment left or right'
    return (
      <g
        key={i}
        data-junction={
          edge.trunkAxis === (axis === 'v' ? 'y' : 'x') ? edge.mergeKey || edge.junctionKey : undefined
        }
        data-grip="segment"
        data-index={i}
        data-axis={axis}
        className={'segment-target ' + axis}
        aria-label={title}
        transform={`translate(${x} ${y}) rotate(${angle})`}
      >
        <title>{title}</title>
        {!handles ? (
          <rect
            className="segment-hit"
            x={-length / 2}
            y={-7 * scale}
            width={length}
            height={14 * scale}
            rx={3 * scale}
            fill="var(--ink)"
            fillOpacity="0"
          />
        ) : single ? (
          <circle
            className="line-midpoint"
            r={4.75 * scale}
            fill="var(--ink)"
            stroke="var(--canvas)"
            strokeWidth={1.4 * scale}
          />
        ) : (
          <rect
            transform={'scale(' + scale + ')'}
            x={-halfWidth}
            y="-2.5"
            width={halfWidth * 2}
            height="5"
            rx="2"
            fill="var(--panel)"
            stroke="var(--ink)"
            strokeWidth="1.45"
          />
        )}
      </g>
    )
  })
}

// Guide endpoints coincide with the two facing edges, regardless of zoom.
export function AlignmentGuides({ guides, zoom }) {
  const r = 4 / zoom
  const inset = 0.75 / zoom
  return guides.map(({ orientation, reference, moving, from, to, lines }) => {
    const horizontal = orientation === 'horizontal'
    return (
      <g
        key={orientation}
        data-snap-orientation={orientation}
        data-snap-reference={reference}
        data-snap-moving={moving}
        pointerEvents="none"
        aria-hidden="true"
      >
        {lines.map(({ key, at, active }) => (
          <g
            key={key}
            stroke={active ? 'var(--ink)' : 'var(--soft)'}
            strokeWidth={(active ? 1.5 : 1) / zoom}
            opacity={active ? 0.95 : 0.65}
          >
            <line
              data-guide={key}
              data-active={active}
              x1={horizontal ? from : at}
              x2={horizontal ? to : at}
              y1={horizontal ? at : from}
              y2={horizontal ? at : to}
              strokeDasharray={active && key !== 'segment' ? undefined : `${5 / zoom} ${4 / zoom}`}
            />
            {active && to - from > 4 * inset && (
              <path
                d={
                  horizontal
                    ? `M${from + inset},${at - r}v${2 * r} M${to - inset},${at - r}v${2 * r}`
                    : `M${at - r},${from + inset}h${2 * r} M${at - r},${to - inset}h${2 * r}`
                }
              />
            )}
          </g>
        ))}
      </g>
    )
  })
}

export function GapLabel({ measurement }) {
  return measurement.map(({ orientation, x, y, width, height, gap, label, scale }) => (
    <g
      key={orientation}
      transform={`translate(${x} ${y}) scale(${scale})`}
      pointerEvents="none"
      aria-hidden="true"
    >
      <rect x={-width / 2} y={-height / 2} width={width} height={height} rx="4" fill="var(--accent)" />
      <text
        data-snap-distance={gap}
        data-snap-orientation={orientation}
        textAnchor="middle"
        y="3.8"
        fontFamily={mono}
        fontWeight="600"
        fontSize="11.5"
        fill="var(--on-accent)"
      >
        {label}
      </text>
    </g>
  ))
}

// Render outside Drawing so the drag indicator never appears in exports.
export function LabelPositionHint({ edge, zoom, snapped, vertical }) {
  const width = snapped ? 60 : 46
  const x = edge.mid.x + (vertical ? edge.labelWidth / 2 + (width / 2 + 8) / zoom : 0)
  const y = edge.mid.y - (vertical ? 0 : edge.labelHeight / 2 + 17 / zoom)
  return (
    <g
      transform={`translate(${x} ${y}) scale(${1 / zoom})`}
      pointerEvents="none"
      aria-hidden="true"
      data-label-position={snapped ? 'center' : edge.labelRatio}
      data-snapped={snapped}
    >
      <rect
        x={-width / 2}
        y="-10"
        width={width}
        height="20"
        rx="5"
        fill={snapped ? 'var(--accent)' : 'var(--panel)'}
        stroke={snapped ? 'var(--accent)' : 'var(--line)'}
      />
      <text
        textAnchor="middle"
        y="4"
        fontFamily={mono}
        fontSize="12"
        fontWeight="600"
        fill={snapped ? 'var(--on-accent)' : 'var(--ink)'}
      >
        {snapped ? 'Center' : Math.round(edge.labelRatio * 100) + '%'}
      </text>
    </g>
  )
}
