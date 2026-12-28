// "One Clock" is a reserved whole label, including confirmations saved by
// older versions. Never replace that phrase inside a larger HDL expression.
export const oneClockLabel = 'One Clock'

function term(item, field) {
  const value = item?.rtlCondition?.trim() ? item.rtlCondition : item?.[field]
  const key = value?.trim()
  return key && key !== oneClockLabel ? value : ''
}

// Retain the source of each real operand, even when an RTL override
// replaces a description or one side of a global guard is blank.
export function conditionFields(edge, box) {
  const fields = []
  function add(item, kind, fallback) {
    const value = term(item, fallback)
    if (value)
      fields.push({ kind, id: item.id, field: item.rtlCondition?.trim() ? 'rtlCondition' : fallback, value })
  }
  add(box, 'text', 'text')
  add(edge, 'edge', 'label')
  return fields
}

// A global expression and its optional secondary edge guard are independent.
export function conditionTerms(edge, box) {
  return conditionFields(edge, box).map(({ value }) => value)
}

export function isOneClock(edge, box) {
  return !!edge && !term(edge, 'label') && !term(box, 'text')
}

export function isUnconfirmedClock(edge, box) {
  return (
    !!edge &&
    !edge.oneClockConfirmed &&
    !edge.label?.trim() &&
    !box?.text?.trim() &&
    !edge.rtlCondition?.trim() &&
    !box?.rtlCondition?.trim()
  )
}

export function editableLabel(edge) {
  return edge.oneClockConfirmed && !edge.label?.trim() ? oneClockLabel : (edge.label ?? '')
}

export function displayLabel(edge) {
  if (!edge) return ''
  const label = editableLabel(edge)
  return label?.trim() ? label : edge.rtlCondition?.trim() ? edge.rtlCondition : ''
}

export function conditionSummary(edge, box) {
  const values = [box?.text?.trim() ? box.text : box?.rtlCondition, displayLabel(edge)]
  return values.filter((v) => v?.trim() && v.trim() !== oneClockLabel).join(' · ') || oneClockLabel
}
