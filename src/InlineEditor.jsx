import React, { useLayoutEffect, useRef, useState, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { Check, FileText, Trash2, X } from 'lucide-react'
import { clamp } from './model.js'
import { applyInlineEdit, describeField, inlineTarget } from './inlineText.js'
import { createEditor, parseMarkdown, renderFormattedNote } from './richEditor.js'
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

function positionEditor(panel, canvas, info, view, source) {
  const { scope, text } = inlineTarget(canvas, info)
  const rect = canvas.getBoundingClientRect()
  const { width: w, height: h } = rect
  const { comment, point, advanced, item, baseSize } = info
  const z = comment || source ? 1 : clamp(view.z, Math.min(1, 12 / baseSize), 2)
  let x, y, width
  const bounds = (el) => {
    if (!el) return { x: w / 2, y: h / 2, width: 0, height: 0 }
    const r = el.getBoundingClientRect()
    return { x: r.x - rect.left, y: r.y - rect.top, width: r.width, height: r.height }
  }
  const box = bounds(scope?.querySelector('.edge-label,.node-base,.note-base,.text-base') || scope)
  const field = bounds(text || scope?.querySelector('.edge-label') || scope)
  if (comment) {
    width = Math.min(324, w - 16)
    const px = point?.x ?? box.x + box.width
    const py = point?.y ?? box.y
    x = px + 15 + width < w ? px + 15 : box.x - width - 16
    y = py - 18
  } else if (advanced || info.kind === 'text') {
    const padding = advanced ? 12 : 16
    x = box.x + padding * view.z - 5 * z
    y = box.y + (advanced ? padding : 35) * view.z - 4 * z
    width = (advanced ? (item.width ?? 224) : 224) - 2 * padding + 10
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
  if (source && !comment) width = Math.max(310, width)
  const maxW = (w - 16) / z
  const maxH = Math.max(74, (h - 24) / z)
  const size = Math.min(maxW, width)
  Object.assign(panel.style, {
    transform: 'scale(' + z + ')',
    minWidth: size + 'px',
    maxWidth: maxW + 'px',
    maxHeight: maxH + 'px',
    width: comment || advanced || info.kind === 'text' || source ? size + 'px' : 'max-content',
    '--inline-max': Math.min(520, maxH - (comment ? 90 : 12)) + 'px',
  })
  panel.style.left = clamp(x, 8, w - panel.offsetWidth * z - 8) + 'px'
  panel.style.top = clamp(y, 8, h - panel.offsetHeight * z - 8) + 'px'
}

export default function InlineEditor({ doc, target, view, canvas, compact, commit, close, download }) {
  const info = useMemo(() => describeField(doc, target), [doc, target])
  const panel = useRef(null)
  const body = useRef(null)
  const source = useRef(null)
  const original = useRef('')
  const [editor, setEditor] = useState(null)
  const [markdown, setMarkdown] = useState(false)
  const [error, setError] = useState('')
  const { comment, item, advanced, title, baseSize } = info

  useLayoutEffect(() => {
    const instance = createEditor(body.current, info)
    const { text } = inlineTarget(canvas, info)
    if (text) {
      const ink = text.matches('text') ? text : text.querySelector('text')
      if (ink && !advanced) panel.current.style.setProperty('--field-color', getComputedStyle(ink).fill)
      text.classList.add('editing-field')
    }
    setEditor(instance)
    return () => {
      text?.classList.remove('editing-field')
      instance.destroy()
    }
  }, [info, canvas])

  useLayoutEffect(() => {
    const place = () => positionEditor(panel.current, canvas, info, view, markdown)
    place()
    const observer = new ResizeObserver(place)
    observer.observe(panel.current)
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [canvas, view, info, markdown, editor])

  useLayoutEffect(() => {
    if (markdown) {
      source.current.focus()
      source.current.select()
    }
  }, [markdown])

  function content() {
    if (!markdown || source.current.value === original.current) return editor.getJSON()
    return parseMarkdown(editor, source.current.value)
  }
  function toggleMarkdown() {
    try {
      if (markdown) {
        if (source.current.value !== original.current) editor.commands.setContent(content())
        editor.commands.focus('all')
      } else original.current = editor.getMarkdown()
      setError('')
      setMarkdown(!markdown)
    } catch (err) {
      setError(err.message)
    }
  }

  function done(exportFile = false, clear = false) {
    try {
      const next = applyInlineEdit(
        doc,
        info,
        clear ? { type: 'doc', content: [{ type: 'paragraph' }] } : content(),
      )
      if (next !== doc) commit(next)
      close()
      if (exportFile) download(next)
      return true
    } catch (err) {
      setError(err.message)
      return false
    }
  }

  useLayoutEffect(() => {
    if (!editor) return
    const outside = (e) => {
      if (e.target.closest('.inline-editor,.text-inspector')) return
      if (!done()) {
        e.stopPropagation()
        e.preventDefault()
      }
    }
    const key = (e) => {
      if (e.isComposing || editor.view.composing) return
      const mod = e.ctrlKey || e.metaKey
      const save = mod && e.key.toLowerCase() === 's'
      const enter = e.key === 'Enter' && (mod || (info.single && panel.current.contains(e.target)))
      if (e.key !== 'Escape' && !save && !enter) return
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') close()
      else done(save)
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
    !advanced && info.kind !== 'group' ? 'code-field' : '',
    markdown ? 'editing-source' : '',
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
        <div
          className="inline-body formatted-text"
          hidden={markdown}
          ref={body}
          style={{ textAlign: item.align }}
        />
        {markdown && (
          <textarea
            aria-label="Markdown source"
            ref={source}
            spellCheck={false}
            defaultValue={original.current}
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
      {createPortal(
        <TextInspector
          editor={editor}
          advanced={advanced}
          compact={compact}
          baseSize={baseSize}
          markdown={markdown}
          onMarkdown={toggleMarkdown}
          onDone={() => done()}
          onCancel={close}
        />,
        canvas.parentElement.parentElement,
      )}
    </>
  )
}
