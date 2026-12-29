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
  // The expression and its source footer share a frame. Keep the live
  // editor on the same scale so multiple lines stay above the footer.
  const z = comment
    ? 1
    : info.kind === 'text' && !advanced
      ? view.z
      : clamp(view.z, Math.min(1, 12 / baseSize), 2)
  let x, y, width
  const bounds = (el) => {
    if (!el) return { x: w / 2, y: h / 2, width: 0, height: 0 }
    const r = el.getBoundingClientRect()
    return { x: r.x - rect.left, y: r.y - rect.top, width: r.width, height: r.height }
  }
  const box = bounds(scope?.querySelector('.edge-label,.node-base,.note-base,.text-base') || scope)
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
    // Follow the actual glyph bounds. A changed name can grow to the right
    // without re-routing the diagram or pushing the caret out of view.
    const unit = field.width / view.z
    width = Math.max(40, unit + 11)
    x = field.x - 5 * z
    y = field.y + (Math.min(field.height, baseSize * 1.4 * view.z) - baseSize * 1.4 * z) / 2 - 4 * z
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
    width: comment || advanced || info.kind === 'text' ? size + 'px' : 'max-content',
    '--inline-max': Math.min(520, maxH - (comment ? 90 : advanced ? 24 : 12)) + 'px',
  })
  if (emptyChip) x = emptyChip.x + (emptyChip.width - panel.offsetWidth * z) / 2
  panel.style.left = clamp(x, 8, w - panel.offsetWidth * z - 8) + 'px'
  panel.style.top = clamp(y, 8, h - panel.offsetHeight * z - 8) + 'px'
  return box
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
  previewGlobal,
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
      instance.on('update', () => setInlineDirty(!instance.state.doc.eq(original)))
    }
    // Keep the live frame, footer and attached wires in sync. The draft
    // stays out of project history until the user finishes the edit.
    if (isGlobal) {
      instance.on('update', () => {
        try {
          previewGlobal(applyInlineEdit(doc, info, instance.getJSON()))
        } catch (err) {
          setError(err.message)
        }
      })
    }
    const { text } = inlineTarget(canvas, info)
    if (text) {
      const ink = text.matches('text') ? text : text.querySelector('text')
      if (ink && !advanced) panel.current.style.setProperty('--field-color', getComputedStyle(ink).fill)
      text.classList.add('editing-field')
    }
    setEditor(instance)
    return () => {
      setInlineDirty(false)
      text?.classList.remove('editing-field')
      if (isGlobal) previewGlobal(null)
      instance?.destroy()
    }
  }, [info, canvas, doc, isGlobal, isNumber, previewGlobal, setInlineDirty])

  useLayoutEffect(() => {
    const note = inlineTarget(canvas, info).scope?.querySelector('.note-base')
    // Measure the original SVG bounds first. Follow the editor as it wraps
    // or moves inside the viewport, without changing the saved box.
    const restore = () => {
      if (note) for (const key of ['x', 'y', 'width', 'height']) note.style.removeProperty(key)
    }
    const place = () => {
      restore()
      const box = positionEditor(panel.current, canvas, info, view)
      if (!note) return
      const area = panel.current.getBoundingClientRect()
      const rect = canvas.getBoundingClientRect()
      Object.assign(note.style, {
        x: (area.x - rect.x - box.x) / view.z + 'px',
        y: (area.y - rect.y - box.y) / view.z + 'px',
        width: area.width / view.z + 'px',
        height: area.height / view.z + 'px',
      })
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(panel.current)
    observer.observe(canvas)
    if (isGlobal) {
      const frame = inlineTarget(canvas, info).scope?.querySelector('.text-base')
      if (frame) observer.observe(frame)
    }
    return () => {
      observer.disconnect()
      restore()
    }
  }, [canvas, view, info, editor, isGlobal])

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
              lineHeight: isGlobal ? globalBox.leading + 'px' : undefined,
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
