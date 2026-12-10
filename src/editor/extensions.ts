import { Node, type AnyExtension } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { TableKit } from '@tiptap/extension-table'
import { Details, DetailsContent, DetailsSummary } from '@tiptap/extension-details'
import Image from '@tiptap/extension-image'
import Highlight from '@tiptap/extension-highlight'
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight'
import { Placeholder } from '@tiptap/extensions'
import { common, createLowlight } from 'lowlight'

export const lowlight = createLowlight(common)

/** Inline link to another note that always shows that note's current title (title attr is a fallback for export). */
export const NoteRef = Node.create({
  name: 'noteRef',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      id: { default: null, parseHTML: (el) => el.getAttribute('data-note-ref') },
      title: { default: '', parseHTML: (el) => el.textContent ?? '' },
    }
  },
  parseHTML() {
    return [{ tag: 'a[data-note-ref]', priority: 100 }]
  },
  renderHTML({ node }) {
    return ['a', { href: 'note:' + node.attrs.id, 'data-note-ref': node.attrs.id, class: 'note-ref' }, node.attrs.title || 'Без названия']
  },
  renderText({ node }) {
    return node.attrs.title
  },
})

/** Schema-defining extensions: shared by the editor and by Markdown/HTML conversion. */
export function baseExtensions(): AnyExtension[] {
  return [
    StarterKit.configure({
      codeBlock: false,
      heading: { levels: [1, 2, 3, 4] },
      link: {
        openOnClick: false,
        autolink: true,
        isAllowedUri: (url, ctx) => /^(note:|data:)/.test(url) || ctx.defaultValidate(url),
      },
    }),
    TaskList,
    TaskItem.configure({ nested: true }),
    TableKit.configure({ table: { resizable: true } }),
    Details.configure({ persist: true, HTMLAttributes: { class: 'details' } }),
    DetailsSummary,
    DetailsContent,
    Image.configure({ allowBase64: true }),
    Highlight,
    CodeBlockLowlight.configure({ lowlight }),
    NoteRef,
  ]
}

export const placeholder = Placeholder.configure({
  includeChildren: true,
  placeholder: ({ node }) => {
    if (node.type.name === 'heading') return 'Заголовок ' + node.attrs.level
    if (node.type.name === 'detailsSummary') return 'Заголовок блока'
    if (node.type.name === 'paragraph') return 'Введите «/» для команд или «[[» для ссылки на заметку'
    return ''
  },
})
