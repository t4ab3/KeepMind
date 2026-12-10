import { useEffect, useRef, useState } from 'react'
import { EditorContent, NodeViewWrapper, ReactNodeViewRenderer, useEditor, useEditorState, type Editor, type NodeViewProps } from '@tiptap/react'
import { BubbleMenu } from '@tiptap/react/menus'
import DragHandle from '@tiptap/extension-drag-handle-react'
import { Bold, Code, Highlighter, Italic, Link2, Strikethrough, Underline, FileSymlink, Trash2, Rows3, Columns3, GripVertical } from 'lucide-react'
import { baseExtensions, NoteRef, placeholder } from './extensions'
import { SlashCommand, WikiLink } from './suggest'
import { insertFiles, openDataUrl } from './files'
import { createNode, flushers, loadDoc, openTarget, saveDoc, useStore } from '../store'
import { pickNode, toast } from '../ui'
import { displayTitle } from '../lib/tree'

function NoteRefView({ node }: NodeViewProps) {
  const n = useStore((s) => s.nodes[node.attrs.id])
  const broken = !n || !!n.deletedAt
  return (
    <NodeViewWrapper className={'note-ref' + (broken ? ' broken' : '')} data-note-ref={node.attrs.id} title={broken ? 'Заметка удалена или в корзине' : 'Открыть (Cmd/Ctrl+клик — в новой вкладке)'}>
      {n?.kind === 'folder' ? '📁 ' : '📄 '}
      {n ? displayTitle(n) : node.attrs.title || 'Удалённая заметка'}
    </NodeViewWrapper>
  )
}

const EditorNoteRef = NoteRef.extend({ addNodeView: () => ReactNodeViewRenderer(NoteRefView) })

export function NoteEditor({ id }: { id: string }) {
  const rev = useStore((s) => s.docRev[id] ?? 0)
  const [json, setJson] = useState<{ id: string; rev: number; doc: unknown } | null>(null)
  useEffect(() => {
    let live = true
    loadDoc(id).then((doc) => live && setJson({ id, rev, doc }))
    return () => {
      live = false
    }
  }, [id, rev])
  if (!json || json.id !== id || json.rev !== rev) return <div className="editor-loading" />
  return <EditorInner key={id + ':' + rev} id={id} initial={json.doc} />
}

function EditorInner({ id, initial }: { id: string; initial: unknown }) {
  const pending = useRef<unknown>(null)
  const timer = useRef<number | undefined>(undefined)
  const flush = () => {
    window.clearTimeout(timer.current)
    if (pending.current) {
      saveDoc(id, pending.current)
      pending.current = null
    }
  }

  const editor = useEditor({
    extensions: [...baseExtensions().filter((e) => e.name !== 'noteRef'), EditorNoteRef, placeholder, SlashCommand.configure({ noteId: id }), WikiLink.configure({ noteId: id })],
    content: initial as object,
    autofocus: false,
    onUpdate: ({ editor }) => {
      pending.current = editor.getJSON()
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(flush, 400)
    },
    editorProps: {
      attributes: { class: 'prose', spellcheck: 'true' },
      handleClick: (_view, _pos, event) => {
        const el = event.target as HTMLElement
        const ref = el.closest('[data-note-ref]') as HTMLElement | null
        const a = el.closest('a') as HTMLAnchorElement | null
        const href = a?.getAttribute('href') ?? ''
        const noteId = ref?.dataset.noteRef ?? (href.startsWith('note:') ? href.slice(5) : null)
        if (noteId) {
          const n = useStore.getState().nodes[noteId]
          if (!n) toast('Заметка удалена окончательно')
          else if (n.deletedAt) toast('Эта заметка в корзине')
          else openTarget(noteId, event.metaKey || event.ctrlKey)
          return true
        }
        if (href.startsWith('data:')) {
          openDataUrl(href, a!.textContent?.replace(/^📎\s*/, '').replace(/\s*\([^)]*\)$/, '') || 'file')
          return true
        }
        if (a && href && (event.metaKey || event.ctrlKey)) {
          window.open(href, '_blank', 'noopener')
          return true
        }
        return false
      },
      handlePaste: (view, event) => {
        const files = [...(event.clipboardData?.files ?? [])]
        if (!files.length) return false
        insertFiles(editorRef.current!, files, view.state.selection.from)
        return true
      },
      handleDrop: (view, event, _slice, moved) => {
        const files = [...(event.dataTransfer?.files ?? [])]
        if (moved || !files.length) return false
        const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos
        insertFiles(editorRef.current!, files, pos)
        return true
      },
    },
  })
  const editorRef = useRef<Editor | null>(null)
  editorRef.current = editor

  useEffect(() => {
    flushers.add(flush)
    return () => {
      flushers.delete(flush)
      flush()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Title input hands focus here on Enter / ArrowDown.
  useEffect(() => {
    const onFocus = (e: Event) => {
      if ((e as CustomEvent).detail !== id || !editor) return
      editor.view.focus() // synchronous, so keys typed right after Enter land in the editor
      editor.commands.focus('start')
    }
    window.addEventListener('km-focus-editor', onFocus)
    return () => window.removeEventListener('km-focus-editor', onFocus)
  }, [editor, id])

  if (!editor) return null
  return (
    <div className="editor-wrap">
      <DragHandle editor={editor}>
        <div className="drag-grip" title="Перетащите блок">
          <GripVertical size={14} />
        </div>
      </DragHandle>
      <FormatMenu editor={editor} noteId={id} />
      <TableMenu editor={editor} />
      <EditorContent editor={editor} />
    </div>
  )
}

function FormatMenu({ editor, noteId }: { editor: Editor; noteId: string }) {
  const st = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      underline: e.isActive('underline'),
      strike: e.isActive('strike'),
      code: e.isActive('code'),
      highlight: e.isActive('highlight'),
      link: e.isActive('link'),
      heading: [1, 2, 3, 4].find((l) => e.isActive('heading', { level: l })) ?? 0,
    }),
  })
  const linkUrl = () => {
    if (st.link) return editor.chain().focus().extendMarkRange('link').unsetLink().run()
    const url = window.prompt('Адрес ссылки', 'https://')
    if (url) editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run()
  }
  const linkNote = async () => {
    const { from, to } = editor.state.selection
    const text = editor.state.doc.textBetween(from, to, ' ')
    const r = await pickNode({ title: 'Связать выделенный текст с заметкой', allowCreate: true, initialQuery: text, exclude: (x) => x === noteId })
    if (!r) return
    let target: string
    if ('create' in r) target = createNode('page', useStore.getState().nodes[noteId]?.parentId ?? null, { title: r.create, open: false }).id
    else if (r.id) target = r.id
    else return
    editor.chain().focus().setTextSelection({ from, to }).setLink({ href: 'note:' + target }).run()
  }
  const B = ({ on, run, title, children }: { on?: boolean; run: () => void; title: string; children: React.ReactNode }) => (
    <button className={'fmt-btn' + (on ? ' on' : '')} title={title} onMouseDown={(e) => e.preventDefault()} onClick={run}>
      {children}
    </button>
  )
  return (
    <BubbleMenu
      editor={editor}
      pluginKey="format"
      shouldShow={({ editor: e, state }) => !state.selection.empty && !e.isActive('codeBlock') && !e.isActive('image') && !e.isActive('noteRef') && e.isEditable}
      className="bubble"
    >
      <select
        className="fmt-select"
        value={st.heading}
        onChange={(e) => {
          const l = Number(e.target.value)
          if (l) editor.chain().focus().setNode('heading', { level: l as 1 | 2 | 3 | 4 }).run()
          else editor.chain().focus().setParagraph().run()
        }}
      >
        <option value={0}>Текст</option>
        <option value={1}>H1</option>
        <option value={2}>H2</option>
        <option value={3}>H3</option>
        <option value={4}>H4</option>
      </select>
      <B on={st.bold} run={() => editor.chain().focus().toggleBold().run()} title="Жирный (Cmd/Ctrl+B)">
        <Bold size={15} />
      </B>
      <B on={st.italic} run={() => editor.chain().focus().toggleItalic().run()} title="Курсив (Cmd/Ctrl+I)">
        <Italic size={15} />
      </B>
      <B on={st.underline} run={() => editor.chain().focus().toggleUnderline().run()} title="Подчёркнутый (Cmd/Ctrl+U)">
        <Underline size={15} />
      </B>
      <B on={st.strike} run={() => editor.chain().focus().toggleStrike().run()} title="Зачёркнутый (Cmd/Ctrl+Shift+S)">
        <Strikethrough size={15} />
      </B>
      <B on={st.highlight} run={() => editor.chain().focus().toggleHighlight().run()} title="Выделить (Cmd/Ctrl+Shift+H)">
        <Highlighter size={15} />
      </B>
      <B on={st.code} run={() => editor.chain().focus().toggleCode().run()} title="Код (Cmd/Ctrl+E)">
        <Code size={15} />
      </B>
      <span className="fmt-sep" />
      <B on={st.link} run={linkUrl} title={st.link ? 'Убрать ссылку' : 'Ссылка на сайт'}>
        <Link2 size={15} />
      </B>
      <B run={linkNote} title="Связать с заметкой">
        <FileSymlink size={15} />
      </B>
    </BubbleMenu>
  )
}

function TableMenu({ editor }: { editor: Editor }) {
  const c = () => editor.chain().focus()
  return (
    <BubbleMenu editor={editor} pluginKey="table" shouldShow={({ editor: e, state }) => state.selection.empty && e.isActive('table')} className="bubble" options={{ placement: 'top' }}>
      <button className="fmt-btn text" onClick={() => c().addRowAfter().run()} title="Строка ниже">
        <Rows3 size={14} /> +
      </button>
      <button className="fmt-btn text" onClick={() => c().deleteRow().run()} title="Удалить строку">
        <Rows3 size={14} /> −
      </button>
      <button className="fmt-btn text" onClick={() => c().addColumnAfter().run()} title="Столбец справа">
        <Columns3 size={14} /> +
      </button>
      <button className="fmt-btn text" onClick={() => c().deleteColumn().run()} title="Удалить столбец">
        <Columns3 size={14} /> −
      </button>
      <button className="fmt-btn text" onClick={() => c().toggleHeaderRow().run()} title="Строка-заголовок">
        H
      </button>
      <span className="fmt-sep" />
      <button className="fmt-btn danger" onClick={() => c().deleteTable().run()} title="Удалить таблицу">
        <Trash2 size={14} />
      </button>
    </BubbleMenu>
  )
}
