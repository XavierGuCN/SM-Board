import { Editor, Extension, getSchema } from '@tiptap/core'
import { DOMSerializer } from '@tiptap/pm/model'
import StarterKit from '@tiptap/starter-kit'
import { TextStyleKit } from '@tiptap/extension-text-style'
import TextAlign from '@tiptap/extension-text-align'
import Superscript from '@tiptap/extension-superscript'
import Subscript from '@tiptap/extension-subscript'
import { plainDocument } from './inlineText.js'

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

export function createEditor(element, info) {
  const { rich, value, advanced: full, single, title } = info
  const editor = new Editor({
    element,
    extensions: full ? advanced : basic,
    content: rich ?? plainDocument(value),
    // Keep operators and punctuation literal, including in notes.
    enableInputRules: false,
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
  if (single) editor.commands.setTextSelection({ from: 1, to: editor.state.doc.content.size - 1 })
  else editor.commands.selectAll()
  editor.view.focus()
  return editor
}
