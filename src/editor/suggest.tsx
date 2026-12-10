import { Extension, type Editor, type Range } from '@tiptap/core'
import { PluginKey } from '@tiptap/pm/state'
import Suggestion, { type SuggestionOptions } from '@tiptap/suggestion'
import { create } from 'zustand'
import { useEffect, useRef } from 'react'
import { createNode, openTarget, useStore } from '../store'
import { search } from '../lib/search'
import { displayTitle, pathString } from '../lib/tree'
import { pickFile, insertFiles } from './files'

interface Item {
  label: string
  hint?: string
  icon?: string
  run: (editor: Editor, range: Range) => void
}

const usePopup = create<{ items: Item[]; index: number; rect: DOMRect | null; pick: ((i: number) => void) | null }>(() => ({ items: [], index: 0, rect: null, pick: null }))

function render(): SuggestionOptions<Item>['render'] {
  return () => ({
    onStart: (p) => usePopup.setState({ items: p.items, index: 0, rect: p.clientRect?.() ?? null, pick: (i) => p.items[i] && p.command(p.items[i]) }),
    onUpdate: (p) => usePopup.setState({ items: p.items, index: 0, rect: p.clientRect?.() ?? null, pick: (i) => p.items[i] && p.command(p.items[i]) }),
    onKeyDown: ({ event }) => {
      const { items, index, pick } = usePopup.getState()
      if (event.key === 'Escape') {
        usePopup.setState({ pick: null })
        return true
      }
      if (!items.length || !pick) return false
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const d = event.key === 'ArrowDown' ? 1 : -1
        usePopup.setState({ index: (index + d + items.length) % items.length })
        return true
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        pick(index)
        return true
      }
      return false
    },
    onExit: () => usePopup.setState({ pick: null, items: [] }),
  })
}

export function SuggestPopup() {
  const { items, index, rect, pick } = usePopup()
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.querySelector('.active')?.scrollIntoView({ block: 'nearest' })
  }, [index])
  if (!pick || !rect || !items.length) return null
  const below = rect.bottom + 320 < window.innerHeight
  const style = below ? { left: rect.left, top: rect.bottom + 6 } : { left: rect.left, bottom: window.innerHeight - rect.top + 6 }
  return (
    <div className="popup suggest" style={style} ref={ref} onMouseDown={(e) => e.preventDefault()}>
      {items.map((it, i) => (
        <div key={i} className={'popup-item' + (i === index ? ' active' : '')} onMouseEnter={() => usePopup.setState({ index: i })} onClick={() => pick(i)}>
          <span className="popup-icon">{it.icon}</span>
          <span className="popup-label">{it.label}</span>
          {it.hint && <span className="popup-hint">{it.hint}</span>}
        </div>
      ))}
    </div>
  )
}

// ---------- slash commands ----------

const blocks: (Item & { keys: string })[] = [
  { label: 'Текст', icon: '¶', keys: 'text paragraph текст абзац', run: (e, r) => e.chain().focus().deleteRange(r).setParagraph().run() },
  ...([1, 2, 3, 4] as const).map((level) => ({
    label: 'Заголовок ' + level,
    icon: 'H' + level,
    hint: '#'.repeat(level),
    keys: `h${level} heading заголовок`,
    run: (e: Editor, r: Range) => e.chain().focus().deleteRange(r).setNode('heading', { level }).run(),
  })),
  { label: 'Маркированный список', icon: '•', hint: '-', keys: 'bullet list список маркированный', run: (e, r) => e.chain().focus().deleteRange(r).toggleBulletList().run() },
  { label: 'Нумерованный список', icon: '1.', hint: '1.', keys: 'ordered number list нумерованный список', run: (e, r) => e.chain().focus().deleteRange(r).toggleOrderedList().run() },
  { label: 'Чек-лист', icon: '☑', hint: '[]', keys: 'todo task check чеклист задачи', run: (e, r) => e.chain().focus().deleteRange(r).toggleTaskList().run() },
  { label: 'Цитата', icon: '❝', hint: '>', keys: 'quote цитата', run: (e, r) => e.chain().focus().deleteRange(r).toggleBlockquote().run() },
  { label: 'Сворачиваемый блок', icon: '▸', keys: 'toggle details collapse сворачиваемый блок', run: (e, r) => e.chain().focus().deleteRange(r).setDetails().run() },
  { label: 'Блок кода', icon: '</>', hint: '```', keys: 'code код', run: (e, r) => e.chain().focus().deleteRange(r).toggleCodeBlock().run() },
  { label: 'Таблица', icon: '▦', keys: 'table таблица', run: (e, r) => e.chain().focus().deleteRange(r).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
  { label: 'Разделитель', icon: '—', hint: '---', keys: 'divider hr разделитель линия', run: (e, r) => e.chain().focus().deleteRange(r).setHorizontalRule().run() },
  {
    label: 'Изображение',
    icon: '🖼',
    keys: 'image picture картинка изображение фото',
    run: (e, r) => {
      e.chain().focus().deleteRange(r).run()
      pickFile('image/*').then((files) => insertFiles(e, files))
    },
  },
  {
    label: 'Файл',
    icon: '📎',
    keys: 'file attach файл вложение',
    run: (e, r) => {
      e.chain().focus().deleteRange(r).run()
      pickFile('*/*').then((files) => insertFiles(e, files))
    },
  },
  {
    label: 'Ссылка на заметку',
    icon: '↗',
    hint: '[[',
    keys: 'link note ссылка заметка',
    run: (e, r) => e.chain().focus().deleteRange(r).insertContent('[[').run(),
  },
]

export const SlashCommand = Extension.create<{ noteId: string }>({
  name: 'slash',
  addOptions: () => ({ noteId: '' }),
  addProseMirrorPlugins() {
    const noteId = this.options.noteId
    const subpage: Item & { keys: string } = {
      label: 'Вложенная страница',
      icon: '📄',
      keys: 'page subpage страница вложенная подстраница',
      run: (e, r) => {
        const n = createNode('page', noteId, { open: false })
        e.chain().focus().deleteRange(r).insertContent({ type: 'noteRef', attrs: { id: n.id, title: '' } }).run()
        // open after the editor has saved the ref
        setTimeout(() => {
          openTarget(n.id)
          useStore.setState({ focusTitle: n.id })
        }, 0)
      },
    }
    const all = [subpage, ...blocks]
    return [
      Suggestion<Item>({
        editor: this.editor,
        pluginKey: new PluginKey('slash'),
        char: '/',
        allow: ({ state, range }) => !state.doc.resolve(range.from).parent.type.spec.code,
        items: ({ query }) => {
          const q = query.toLowerCase()
          return all.filter((c) => !q || c.label.toLowerCase().includes(q) || c.keys.includes(q))
        },
        command: ({ editor, range, props }) => props.run(editor, range),
        render: render(),
      }),
    ]
  },
})

// ---------- [[wiki links]] ----------

export const WikiLink = Extension.create<{ noteId: string }>({
  name: 'wikiLink',
  addOptions: () => ({ noteId: '' }),
  addProseMirrorPlugins() {
    const noteId = this.options.noteId
    const insertRef = (e: Editor, r: Range, id: string, title: string) =>
      e
        .chain()
        .focus()
        .deleteRange(r)
        .insertContent([{ type: 'noteRef', attrs: { id, title } }, { type: 'text', text: ' ' }])
        .run()
    return [
      Suggestion<Item>({
        editor: this.editor,
        pluginKey: new PluginKey('wiki'),
        char: '[[',
        allowSpaces: true,
        items: ({ query }) => {
          const q = query.replace(/\]+$/, '')
          const nodes = useStore.getState().nodes
          const hits = search(nodes, q, { limit: 8 }).filter((h) => h.node.id !== noteId)
          const items: Item[] = hits.map((h) => ({
            label: displayTitle(h.node),
            hint: pathString(nodes, h.node.id),
            icon: h.node.kind === 'folder' ? '📁' : '📄',
            run: (e, r) => insertRef(e, r, h.node.id, h.node.title),
          }))
          if (q.trim() && !hits.some((h) => h.node.title.toLowerCase() === q.trim().toLowerCase()))
            items.push({
              label: `Создать «${q.trim()}»`,
              icon: '+',
              hint: 'новая заметка рядом',
              run: (e, r) => {
                const parent = useStore.getState().nodes[noteId]?.parentId ?? null
                const n = createNode('page', parent, { title: q.trim(), open: false })
                insertRef(e, r, n.id, n.title)
              },
            })
          return items
        },
        command: ({ editor, range, props }) => props.run(editor, range),
        render: render(),
      }),
    ]
  },
})
