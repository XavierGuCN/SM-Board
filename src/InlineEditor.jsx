import React, { useLayoutEffect, useRef, useState, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { Check, FileText, Trash2, X } from 'lucide-react'
import { clamp, editStateNumber } from './model.js'
import { enteredNumber, StateNumber } from './StateNumber'
import { applyInlineEdit, describeField, inlineTarget } from './inlineText.js'
import { createEditor, renderFormattedNote } from './richEditor.js'
import { globalBox } from './globalBox.js'
import TextInspector from './TextInspector'
import './inline-editor.css'

function NoteContents({ content }) {
  const body = useRef()
  useLayoutEffect(() => renderFormattedNote(body.current, content), [content])
  return <div className="formatted-text" ref={body} />
}
export function renderNote(item) {
  return item.rich?.note && <NoteContents content={item.rich.note} />
}

function positionEditor(panel, canvas, info, view) {
  const { scope, text, chip } = inlineTarget(canvas, info)
  const rect = canvas.getBoundingClientRect()
  const { width: w, height: h } = rect
  const { comment, point, advanced, baseSize } = info
  // The editor and its live SVG frame must use the same scale at any zoom.
  const z = comment ? 1 : view.z
  let x, y, width
  const bounds = (el) => {
    if (!el) return { x: w / 2, y: h / 2, width: 0, height: 0 }
    const r = el.getBoundingClientRect()
    return { x: r.x - rect.left, y: r.y - rect.top, width: r.width, height: r.height }
  }
  const box = bounds(scope?.querySelector('.edge-bg,.node-base,.note-base,.text-base') || scope)
  const field = bounds(text || scope?.querySelector('.edge-label') || scope)
  // An empty SVG text element has no glyph bounds. Anchor its caret to the
  // value chip instead of the SVG origin, even when the user clicks its padding.
  const emptyChip = chip && !field.width && bounds(chip)
  if (emptyChip) {
    width = Math.max(40, emptyChip.width / view.z)
    y = emptyChip.y + emptyChip.height / 2 - (baseSize * 0.7 + 4) * z
  } else if (comment) {
    width = Math.min(324, w - 16)
    const px = point?.x ?? box.x + box.width
    const py = point?.y ?? box.y
    x = px + 15 + width < w ? px + 15 : box.x - width - 16
    y = py - 18
  } else if (advanced) {
    x = box.x
    y = box.y
    width = box.width / view.z
  } else if (info.kind === 'text') {
    x = box.x + globalBox.padding * view.z - 5 * z
    y = box.y + globalBox.top * view.z - 4 * z
    width = box.width / view.z - 2 * globalBox.padding + 10
  } else {
    // Use the new glyph origin even if routing moved the label during this edit.
    const unit = field.width / view.z
    width = Math.max(info.field === 'code' ? 40 : 12, unit + 11)
    x = field.x - 5 * z
    y = field.y + (Math.min(field.height, baseSize * 1.4 * view.z) - baseSize * 1.4 * z) / 2 - 4 * z
    if (info.field === 'name' && text && !field.width) {
      // Deleting the selection leaves an empty SVG text node. Its bounding
      // box is at the group origin, but the insertion point is still x/y.
      const point = new DOMPoint(+text.getAttribute('x'), +text.getAttribute('y')).matrixTransform(
        text.getScreenCTM(),
      )
      x = point.x - rect.left - 5 * z
      y = point.y - rect.top - (baseSize * 1.05 + 4) * z
    }
    // Empty lines have no glyph bounds. Anchor the first row to the frame.
    if (info.field === 'label') y = box.y - z
    if (chip) y = bounds(chip).y - 2.5 * z
    if (info.field === 'label' && !text) {
      width = 146
      x = (box.width ? box.x + box.width / 2 : (info.point?.x ?? w / 2)) - width / 2
      y = (box.width ? box.y + box.height / 2 : (info.point?.y ?? h / 2)) - 14
    }
  }
  const maxW = (w - 16) / z
  const maxH = Math.max(74, (h - 24) / z)
  const size = Math.min(maxW, width)
  Object.assign(panel.style, {
    transform: 'scale(' + z + ')',
    minWidth: size + 'px',
    maxWidth: maxW + 'px',
    maxHeight: maxH + 'px',
    width: !comment && info.kind === 'text' ? size + 'px' : 'max-content',
    '--inline-max': Math.min(520, maxH - (comment ? 90 : advanced ? 24 : 12)) + 'px',
  })
  if (emptyChip) x = emptyChip.x + (emptyChip.width - panel.offsetWidth * z) / 2
  panel.style.left = clamp(x, 8, w - panel.offsetWidth * z - 8) + 'px'
  panel.style.top = clamp(y, 8, h - panel.offsetHeight * z - 8) + 'px'
}

export default function InlineEditor({
  doc,
  target,
  view,
  canvas,
  compact,
  commit,
  close,
  setInlineDirty,
  saveProject,
  previewText,
  graph,
}) {
  const info = useMemo(() => describeField(doc, target), [doc, target])
  const panel = useRef(null)
  const body = useRef(null)
  const [editor, setEditor] = useState(null)
  const [error, setError] = useState('')
  const { comment, item, advanced, title, baseSize } = info
  const isNumber = info.field === 'code'
  const isGlobal = info.kind === 'text' && !advanced

  useLayoutEffect(() => {
    const instance = isNumber ? null : createEditor(body.current, info)
    if (isNumber) {
      body.current.focus()
      body.current.select()
    } else {
      const original = instance.state.doc
      // Preview through the same graph as the committed edit. Undo, browser
      // storage and cloud sync only see the document submitted by done().
      instance.on('update', () => {
        setInlineDirty(!instance.state.doc.eq(original))
        if (comment) return
        try {
          previewText(applyInlineEdit(doc, info, instance.getJSON(), { preview: true }))
        } catch (err) {
          setError(err.message)
        }
      })
    }
    setEditor(instance)
    return () => {
      setInlineDirty(false)
      previewText(null)
      instance?.destroy()
    }
  }, [info, doc, comment, isNumber, previewText, setInlineDirty])

  useLayoutEffect(() => {
    // Formatting can replace a plain SVG text node with a rich group.
    // Always hide the current node and track its new origin before paint.
    const { text } = inlineTarget(canvas, info)
    if (text) {
      const ink = text.matches('text') ? text : text.querySelector('text')
      if (ink && !advanced) panel.current.style.setProperty('--field-color', getComputedStyle(ink).fill)
      text.classList.add('editing-field')
    }
    const place = () => positionEditor(panel.current, canvas, info, view)
    place()
    const observer = new ResizeObserver(place)
    observer.observe(panel.current)
    observer.observe(canvas)
    return () => {
      observer.disconnect()
      text?.classList.remove('editing-field')
    }
  }, [canvas, view, info, editor, graph, advanced])

  function done(writeFile = false, clear = false, saveAs = false) {
    try {
      const next = isNumber
        ? editStateNumber(doc, item, enteredNumber(body.current))
        : applyInlineEdit(
            doc,
            info,
            clear ? { type: 'doc', content: [{ type: 'paragraph' }] } : editor.getJSON(),
          )
      const snapshot = next === doc ? doc : commit(next)
      close()
      if (writeFile) saveProject(snapshot, saveAs)
      return true
    } catch (err) {
      setError(err.message)
      return false
    }
  }

  useLayoutEffect(() => {
    if (!editor && !isNumber) return
    const outside = (e) => {
      if (e.target.closest('.inline-editor,.text-inspector')) return
      if (!done()) {
        e.stopPropagation()
        e.preventDefault()
      }
    }
    const key = (e) => {
      if (e.isComposing || editor?.view.composing) return
      const mod = e.ctrlKey || e.metaKey
      const save = mod && e.key.toLowerCase() === 's'
      const enter =
        (e.key === 'Enter' && (mod || (info.single && panel.current.contains(e.target)))) ||
        (isNumber && e.key === 'Tab')
      if (e.key !== 'Escape' && !save && !enter) return
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') close()
      else done(save, false, e.shiftKey)
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', key, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', key, true)
    }
  })

  const classes = [
    'inline-editor',
    comment ? 'comment-editor' : 'field-editor',
    advanced && !comment ? 'box-editor' : '',
    !advanced && info.kind !== 'group' ? 'code-field' : '',
    isGlobal ? 'global-editor' : '',
  ].join(' ')
  return (
    <>
      <div
        className={classes}
        ref={panel}
        data-edit-field={info.field}
        onInput={() => setError('')}
        style={{ fontSize: baseSize + 'px', fontWeight: item.bold ? 600 : 400 }}
      >
        {comment && (
          <header>
            <FileText size={15} />
            <strong>{title}</strong>
            <button aria-label="Close note" title="Cancel" className="small-icon" onClick={close}>
              <X size={15} />
            </button>
          </header>
        )}
        {isNumber ? (
          <StateNumber
            ref={body}
            item={item}
            error={error}
            onEdit={(value) => setInlineDirty('S' + value !== item.code)}
          />
        ) : (
          <div
            className="inline-body formatted-text"
            ref={body}
            style={{
              textAlign: info.signal && !info.value ? 'center' : item.align,
              lineHeight: isGlobal
                ? globalBox.leading + 'px'
                : info.signal || info.field === 'label'
                  ? '18px'
                  : undefined,
            }}
          />
        )}
        {error && (
          <div className="inline-error" role="alert">
            {error}
          </div>
        )}
        {comment && (
          <footer>
            {info.value && (
              <button
                type="button"
                aria-label="Delete note"
                title="Delete note"
                className="small-icon delete-note"
                onClick={() => done(false, true)}
              >
                <Trash2 size={15} />
              </button>
            )}
            <button className="save-note" type="button" onClick={() => done()}>
              <Check size={14} />
              Save note
            </button>
          </footer>
        )}
      </div>
      {!isNumber &&
        createPortal(
          <TextInspector
            editor={editor}
            advanced={advanced}
            compact={compact}
            baseSize={baseSize}
            onDone={() => done()}
            onCancel={close}
          />,
          canvas.parentElement.parentElement,
        )}
    </>
  )
}
