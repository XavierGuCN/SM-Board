import React, { useEffect, useReducer, useState } from 'react'
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Baseline,
  Bold,
  Check,
  ChevronDown,
  Code,
  Eye,
  FileCode2,
  Highlighter,
  IndentDecrease,
  IndentIncrease,
  Italic,
  List,
  ListOrdered,
  RemoveFormatting,
  Strikethrough,
  Subscript,
  Superscript,
  Type,
  Underline,
  X,
} from 'lucide-react'
import './text-inspector.css'

const fonts = ['Arial', 'Georgia', 'Verdana', 'Courier New', 'monospace', 'sans-serif', 'serif']
const colors = [
  '#202020',
  '#797979',
  '#ffffff',
  '#d14b50',
  '#b96724',
  '#ae8a16',
  '#40825e',
  '#20889b',
  '#4371c7',
  '#8151b5',
  '#ca538b',
  '#62758e',
]
const marks = [
  ['bold', 'Bold', Bold],
  ['italic', 'Italic', Italic],
  ['underline', 'Underline', Underline],
  ['strike', 'Strikethrough', Strikethrough],
]
const alignments = [
  ['left', 'Align left', AlignLeft],
  ['center', 'Align center', AlignCenter],
  ['right', 'Align right', AlignRight],
  ['justify', 'Justify', AlignJustify],
]

function Tool({ title, icon: Icon, action, active, disabled, children, className = '' }) {
  return (
    <button
      type="button"
      className={'format-tool ' + className}
      title={title}
      aria-label={title}
      aria-pressed={active}
      disabled={disabled}
      onClick={action}
    >
      <Icon size={17} />
      {children}
    </button>
  )
}

function FontSize({ editor, size, disabled }) {
  const [draft, setDraft] = useState(null)
  return (
    <label className="format-size">
      <input
        type="number"
        aria-label="Font size"
        title="Font size"
        disabled={disabled}
        min={10}
        max={64}
        step={1}
        value={draft ?? size}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          setDraft(e.target.value)
          if (e.target.value && e.target.validity.valid)
            editor.commands.setFontSize(e.target.valueAsNumber + 'px')
        }}
        onBlur={() => setDraft(null)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            editor.commands.focus()
          }
        }}
      />
      px
    </label>
  )
}

// Native color controls require six-digit hex even for pasted CSS colors.
function hexColor(value) {
  if (!value) return null
  const rgb = value.match(/^rgb\(\s*(\d+),\s*(\d+),\s*(\d+)\s*\)$/)
  if (rgb)
    return (
      '#' +
      rgb
        .slice(1)
        .map((v) => Number(v).toString(16).padStart(2, '0'))
        .join('')
    )
  return value.length === 4 ? value.replace(/[\da-f]/gi, '$&$&') : value
}

function ColorField({ value, background, compact, change, disabled }) {
  const [open, setOpen] = useState(false)
  const label = background ? 'Background color' : 'Text color'
  const color = hexColor(value)
  const Icon = background ? Highlighter : Baseline
  const reset = background ? 'Remove background color' : 'Reset text color'
  return (
    <fieldset className="format-color" disabled={disabled}>
      <div className="format-color-row">
        {!compact && <span>{label}</span>}
        {color && <Tool icon={X} title={reset} action={() => change(null)} />}
        <label className="format-picker" title={label}>
          {compact ? (
            <Icon size={17} style={{ borderColor: color || 'var(--ink)' }} />
          ) : (
            <span style={{ backgroundColor: color || (background ? 'transparent' : 'var(--ink)') }} />
          )}
          <input
            type="color"
            aria-label={label}
            value={color || (background ? '#ffe796' : '#202020')}
            onChange={(e) => change(e.target.value)}
          />
        </label>
        {!compact && (
          <button
            type="button"
            title={label + ' palette'}
            aria-label={label + ' palette'}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            <ChevronDown size={14} />
          </button>
        )}
      </div>
      {open && !compact && (
        <div className="format-swatches">
          {colors.map((v) => (
            <button
              type="button"
              key={v}
              title={v}
              aria-label={label + ' ' + v}
              aria-pressed={color?.toLowerCase() === v}
              onClick={() => change(v)}
            >
              <span style={{ backgroundColor: v }} />
            </button>
          ))}
        </div>
      )}
    </fieldset>
  )
}

function Formats({ editor, compact, advanced, baseSize }) {
  const active = (name) => editor.isActive(name)
  const run = () => editor.chain().focus(null, { scrollIntoView: false })
  const attrs = editor.getAttributes('textStyle')
  const isCode = active('codeBlock')
  const noMarks = isCode || active('code')
  const heading = editor.getAttributes('heading').level
  const block = isCode
    ? 'codeBlock'
    : active('blockquote')
      ? 'blockquote'
      : heading
        ? 'h' + heading
        : 'paragraph'
  const alignment =
    editor.getAttributes('paragraph').textAlign || editor.getAttributes('heading').textAlign || 'left'
  function setBlock(type) {
    const chain = run()
    if (active('blockquote') || active('listItem')) chain.clearNodes()
    if (type === 'paragraph') chain.setParagraph()
    if (type === 'blockquote') chain.setParagraph().setBlockquote()
    if (type === 'codeBlock') chain.setCodeBlock()
    if (type.startsWith('h')) chain.setHeading({ level: Number(type[1]) })
    chain.run()
  }
  function clear() {
    const chain = run().unsetAllMarks()
    if (advanced) chain.clearNodes()
    // With a collapsed selection unsetAllMarks does not clear typing styles.
    if (editor.state.selection.empty)
      chain.command(({ tr }) => {
        tr.setStoredMarks([])
        return true
      })
    chain.run()
  }
  const clearButton = (
    <Tool title="Clear formatting" icon={RemoveFormatting} action={clear} className="format-clear">
      {!compact && !advanced && 'Clear formatting'}
    </Tool>
  )
  return (
    <>
      {advanced && (
        <div className="format-fonts">
          {!compact && <span>Font</span>}
          <select
            className="field"
            aria-label="Paragraph style"
            value={block}
            onChange={(e) => setBlock(e.target.value)}
          >
            <option value="paragraph">Paragraph</option>
            <option value="h1">Heading 1</option>
            <option value="h2">Heading 2</option>
            <option value="h3">Heading 3</option>
            <option value="blockquote">Quote</option>
            <option value="codeBlock">Code block</option>
          </select>
          <select
            className="field"
            aria-label="Font family"
            value={attrs.fontFamily || ''}
            disabled={noMarks}
            onChange={(e) =>
              e.target.value ? run().setFontFamily(e.target.value).run() : run().unsetFontFamily().run()
            }
          >
            <option value="">Default font</option>
            {fonts.map((family) => (
              <option key={family} value={family} style={{ fontFamily: family }}>
                {family}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="format-tools">
        {marks.map(([type, title, icon]) => (
          <Tool
            key={type}
            title={title}
            icon={icon}
            active={active(type)}
            disabled={noMarks}
            action={() => run().toggleMark(type).run()}
          />
        ))}
        {advanced && (
          <>
            <FontSize disabled={noMarks} editor={editor} size={parseInt(attrs.fontSize, 10) || baseSize} />
            {alignments.map(([id, name, icon]) => (
              <Tool
                key={id}
                title={name}
                icon={icon}
                disabled={isCode}
                active={alignment === id}
                action={() => run().setTextAlign(id).run()}
              />
            ))}
          </>
        )}
        <Tool
          title="Subscript"
          icon={Subscript}
          active={active('subscript')}
          disabled={noMarks}
          action={() => run().unsetSuperscript().toggleSubscript().run()}
        />
        <Tool
          title="Superscript"
          icon={Superscript}
          active={active('superscript')}
          disabled={noMarks}
          action={() => run().unsetSubscript().toggleSuperscript().run()}
        />
        {advanced && (
          <>
            <Tool
              title="Numbered list"
              icon={ListOrdered}
              active={active('orderedList')}
              action={() => run().toggleOrderedList().run()}
            />
            <Tool
              title="Bulleted list"
              icon={List}
              active={active('bulletList')}
              action={() => run().toggleBulletList().run()}
            />
            <Tool title="Increase indent" icon={IndentIncrease} action={() => run().indent().run()} />
            <Tool title="Decrease indent" icon={IndentDecrease} action={() => run().outdent().run()} />
            {clearButton}
            <Tool
              title="Inline code"
              icon={Code}
              active={active('code')}
              disabled={isCode}
              action={() => run().toggleCode().run()}
            />
          </>
        )}
      </div>
      <div className="format-colors">
        <ColorField
          disabled={noMarks}
          value={attrs.color}
          compact={compact}
          change={(color) => (color ? run().setColor(color).run() : run().unsetColor().run())}
        />
        {advanced ? (
          <ColorField
            background
            disabled={noMarks}
            value={attrs.backgroundColor}
            compact={compact}
            change={(color) =>
              color ? run().setBackgroundColor(color).run() : run().unsetBackgroundColor().run()
            }
          />
        ) : (
          clearButton
        )}
      </div>
    </>
  )
}

export default function TextInspector({
  editor,
  advanced,
  baseSize,
  markdown,
  onMarkdown,
  onDone,
  onCancel,
  compact,
}) {
  // A selection move or a change to stored marks need not modify the document.
  const [, refresh] = useReducer((n) => n + 1, 0)
  useEffect(() => {
    if (!editor) return
    editor.on('transaction', refresh)
    return () => {
      editor.off('transaction', refresh)
    }
  }, [editor])
  return (
    <aside
      aria-label="Text formatting"
      className={'text-inspector ' + (compact ? 'is-compact' : 'sidebar')}
      onMouseDown={(e) => {
        // Preserve the editor's range when operating buttons with the mouse.
        if (e.target.closest('button')) e.preventDefault()
      }}
    >
      <div className="side-header">
        {!compact && (
          <>
            <Type size={17} />
            <h2>Text</h2>
          </>
        )}
        <Tool title="Done" icon={Check} action={onDone} className="format-done">
          {!compact && 'Done'}
        </Tool>
        <Tool title="Cancel" icon={X} action={onCancel} />
      </div>
      <div className="format-body">
        {markdown
          ? !compact && (
              <div className="format-syntax">
                <h3>Markdown</h3>
                <code># Heading</code>
                <code>**Bold**</code>
                <code>*Italic*</code>
                <code>~~Strikethrough~~</code>
                <code>1. Numbered list</code>
                <code>- Bulleted list</code>
                <code>&gt; Quote</code>
                <code>`Code`</code>
              </div>
            )
          : editor && !editor.isDestroyed && <Formats {...{ editor, advanced, baseSize, compact }} />}
        {advanced && (
          <Tool
            title={markdown ? 'Preview' : 'Markdown'}
            icon={markdown ? Eye : FileCode2}
            action={onMarkdown}
            className="format-markdown"
          >
            {markdown ? 'Preview' : 'Markdown'}
          </Tool>
        )}
      </div>
    </aside>
  )
}
