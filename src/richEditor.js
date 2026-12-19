import { Editor, Extension, getSchema } from '@tiptap/core'
import { Transform } from '@tiptap/pm/transform'
import { DOMSerializer } from '@tiptap/pm/model'
import StarterKit from '@tiptap/starter-kit'
import { TextStyleKit } from '@tiptap/extension-text-style'
import TextAlign from '@tiptap/extension-text-align'
import Superscript from '@tiptap/extension-superscript'
import Subscript from '@tiptap/extension-subscript'
import { Markdown } from '@tiptap/markdown'
import { plainDocument } from './inlineText.js'
import { validateRich } from './richData.js'

function changeIndent(delta) {
  return () =>
    ({ editor, commands, tr, dispatch }) => {
      if (editor.isActive('listItem')) {
        if (delta < 0) return commands.liftListItem('listItem')
        if (commands.sinkListItem('listItem')) return true
      }
      const { from, to } = tr.selection
      let changed = false
      tr.doc.nodesBetween(from, to, (node, pos) => {
        if (!['heading', 'paragraph'].includes(node.type.name)) return
        const indent = node.attrs.indent + delta
        if (indent < 0 || indent > 6) return
        if (dispatch) tr.setNodeMarkup(pos, null, { ...node.attrs, indent })
        changed = true
        return false
      })
      return changed
    }
}
const Indent = Extension.create({
  name: 'indent',
  addGlobalAttributes() {
    return [
      {
        types: ['paragraph', 'heading'],
        attributes: {
          indent: {
            default: 0,
            renderHTML: ({ indent }) => (indent ? { style: 'padding-left: ' + indent * 20 + 'px' } : {}),
          },
        },
      },
    ]
  },
  addCommands() {
    return { indent: changeIndent(1), outdent: changeIndent(-1) }
  },
  addKeyboardShortcuts() {
    return {
      Tab: () => this.editor.commands.indent(),
      'Shift-Tab': () => this.editor.commands.outdent(),
    }
  },
})

const scripts = [Subscript.extend({ excludes: 'superscript' }), Superscript.extend({ excludes: 'subscript' })]
const options = { link: false, horizontalRule: false, trailingNode: false, dropcursor: false, gapcursor: false }
const basic = [
  StarterKit.configure({
    ...options,
    heading: false,
    blockquote: false,
    codeBlock: false,
    bulletList: false,
    orderedList: false,
    listItem: false,
    listKeymap: false,
    code: false,
  }),
  TextStyleKit.configure({ lineHeight: false, fontSize: false, fontFamily: false, backgroundColor: false }),
  ...scripts,
]
const advanced = [
  StarterKit.configure({ ...options, heading: { levels: [1, 2, 3] } }),
  TextStyleKit.configure({ lineHeight: false }),
  ...scripts,
  TextAlign.configure({ types: ['paragraph', 'heading'] }),
  Indent,
]
let schema
export function renderFormattedNote(element, doc) {
  // Generate DOM from the validated schema, never from user-provided HTML.
  schema ??= getSchema(advanced)
  const node = schema.nodeFromJSON(doc)
  element.replaceChildren(DOMSerializer.fromSchema(schema).serializeFragment(node.content))
}

// Markdown does not encode font, color, alignment or scripts. Preserve
// these on unchanged text even if the surrounding Markdown was edited.
function retainPresentation(previous, next) {
  function blocks(doc) {
    const rows = []
    doc.descendants((node, pos) => {
      if (node.isTextblock) rows.push({ node, pos, text: node.textBetween(0, node.content.size, '', '\n') })
    })
    return rows
  }
  const before = blocks(previous)
  const after = blocks(next)
  const tr = new Transform(next)
  const byText = new Map(before.map((row) => [row.text, row]))
  after.forEach(({ node, pos, text }, i) => {
    if (node.type.name === 'codeBlock') return
    const old = before[i]?.text === text ? before[i] : (byText.get(text) ?? before[i])
    if (!old || old.node.type.name === 'codeBlock') return
    let first = 0,
      end = old.text.length,
      tail = text.length
    while (first < end && old.text[first] === text[first]) first++
    while (end > first && tail > first && old.text[end - 1] === text[tail - 1]) {
      end--
      tail--
    }
    if (!first && end === old.text.length) return
    const { indent, textAlign } = old.node.attrs
    if (indent || textAlign) tr.setNodeMarkup(pos, null, { ...node.attrs, indent, textAlign })
    old.node.forEach((part, offset) => {
      for (const mark of part.marks) {
        if (!['textStyle', 'superscript', 'subscript'].includes(mark.type.name)) continue
        const start = offset < first ? offset : Math.max(offset, end) + tail - end
        const finish = offset + part.nodeSize
        const stop = finish > end ? finish + tail - end : Math.min(finish, first)
        if (stop > start) tr.addMark(pos + 1 + start, pos + 1 + stop, mark)
      }
    })
  })
  return tr.doc.toJSON()
}

export function parseMarkdown(editor, source) {
  if (!source.trim()) return plainDocument('')
  if (source.length > 131072) throw Error('Markdown source is too long.')
  const data = editor.markdown.parse(source)
  if (!data.content.length) return plainDocument(source)
  // Normalize optional markdown attributes before inserting into the editor.
  function normalize(node) {
    if (node.type === 'heading' && node.attrs?.level > 3) node.attrs.level = 3
    if (node.type === 'codeBlock' && node.attrs?.language) {
      const lang = node.attrs.language.split(/\s/)[0]
      node.attrs.language = /^[\w.+#-]{1,64}$/.test(lang) ? lang : null
    }
    if (node.marks?.some((m) => m.type === 'code')) node.marks = [{ type: 'code' }]
    node.content?.forEach(normalize)
  }
  normalize(data)
  const next = editor.schema.nodeFromJSON(validateRich(data, 'Markdown'))
  return retainPresentation(editor.state.doc, next)
}

export function createEditor(element, info) {
  const { rich, value, advanced: full, single, title } = info
  const editor = new Editor({
    element,
    extensions: full ? [...advanced, Markdown.configure({ markedOptions: { breaks: true } })] : basic,
    content: rich ?? plainDocument(value),
    enableInputRules: full,
    enablePasteRules: false,
    editorProps: {
      attributes: {
        'aria-label': title,
        role: 'textbox',
        'aria-multiline': String(!single),
        spellcheck: 'false',
        autocorrect: 'off',
        autocapitalize: 'off',
        translate: 'no',
      },
      // ProseMirror may treat an immediate Home as the browser resetting
      // focus. Explicitly honor the user's key after selecting the text.
      handleKeyDown(view, event) {
        const { from, empty } = view.state.selection
        if (
          from === 1 &&
          !empty &&
          !event.shiftKey &&
          !event.isComposing &&
          (event.key === 'Home' || event.key === 'ArrowLeft')
        ) {
          return editor.commands.setTextSelection(1)
        }
        return false
      },
      // Preserve identifiers, indentation and operators. Never import
      // arbitrary HTML/CSS from a browser, spreadsheet or IDE.
      handlePaste(view, event) {
        const raw = event.clipboardData?.getData('text/plain')
        if (!raw) return true
        const text = raw.replace(/\r\n?/g, '\n')
        if (single || !text.includes('\n') || editor.isActive('codeBlock')) {
          view.dispatch(view.state.tr.insertText(single ? text.replace(/[\t\n]+/g, ' ') : text))
        } else editor.commands.insertContent(plainDocument(text).content)
        return true
      },
      handleDrop: () => true,
    },
  })
  if (full) {
    // Markdown supports inline HTML by default. Keep raw tags literal here,
    // including those copied out of HDL and technical documentation.
    editor.markdown.instance.use({
      tokenizer: {
        html: () => undefined,
        tag: () => undefined,
        link: () => undefined,
        reflink: () => undefined,
        def: () => undefined,
        hr: () => undefined,
        table: () => undefined,
      },
    })
  }
  if (single) editor.commands.setTextSelection({ from: 1, to: editor.state.doc.content.size - 1 })
  else editor.commands.selectAll()
  editor.view.focus()
  return editor
}
