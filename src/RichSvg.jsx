import React from 'react'
import { styledLines } from './richLayout.js'

function Run({ run, fontSize, x }) {
  const { style, text } = run
  const size = style.size || fontSize
  return (
    <tspan
      x={x}
      fontFamily={style.family || undefined}
      fontSize={style.shift ? size * 0.75 : style.size || undefined}
      fontStyle={style.italic ? 'italic' : undefined}
      fontWeight={style.weight || (style.bold ? 700 : undefined)}
      textDecoration={style.decoration || undefined}
      baselineShift={style.shift ? size * style.shift : undefined}
      fill={style.color || undefined}
    >
      {text}
    </tspan>
  )
}

export function Lines({ lines, x, y, rich, step = 18, ...attrs }) {
  const styled = rich && styledLines(rich, lines)
  const paint = (i) =>
    styled ? styled.rows[i].map((run, j) => <Run key={j} run={run} fontSize={attrs.fontSize} />) : lines[i]
  return (
    <text
      {...attrs}
      style={styled ? { fontSynthesis: 'weight style' } : undefined}
      fontWeight={attrs.fontWeight}
      x={x}
      y={y}
      xmlSpace="preserve"
    >
      {lines.length === 1
        ? paint(0)
        : lines.map((_, i) => (
            <tspan key={i} x={x} y={y + i * step}>
              {paint(i)}
            </tspan>
          ))}
    </text>
  )
}

export function RichBox({ n, tones }) {
  const { padding, w, richLayout } = n
  return (
    <g data-field="text" fill={tones.ink} style={{ fontSynthesis: 'weight style' }}>
      {richLayout.rows.map(({ top, h, baseline, left, runs, marker, size, quote, code }, i) => (
        <g key={i}>
          {code && (
            <rect
              x={padding + left - 4}
              y={padding + top}
              width={w - padding * 2 - left + 8}
              height={h}
              fill={tones.soft}
              opacity={0.1}
            />
          )}
          {quote && <rect x={padding + left - 10} y={padding + top} width={2} height={h} fill={tones.muted} />}
          {runs.map(
            ({ x, style, width }, j) =>
              (style.background || style.code) && (
                <rect
                  key={j}
                  x={padding + x}
                  y={padding + baseline - style.size}
                  width={width}
                  height={style.size * 1.25}
                  fill={style.background || tones.soft}
                  opacity={style.background ? 1 : 0.12}
                />
              ),
          )}
          <text x={padding + left} y={padding + baseline} fontSize={size} xmlSpace="preserve">
            {marker && (
              <tspan x={padding + left - 5} textAnchor="end">
                {marker}
              </tspan>
            )}
            {runs.map((run, j) => (
              <Run key={j} run={run} x={padding + run.x} />
            ))}
          </text>
        </g>
      ))}
    </g>
  )
}
