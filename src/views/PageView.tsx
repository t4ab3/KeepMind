import { useEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { FilePlus, FolderPlus, History, Link, MoreHorizontal, Network, Pin, Plus, Star, Trash2, Undo2, X } from 'lucide-react'
import { createNode, openTarget, purgeNode, restoreNode, updateNode, useStore } from '../store'
import { childrenOf, colorOf, displayTitle, pathString } from '../lib/tree'
import { allTags } from '../lib/search'
import { NoteEditor } from '../editor/NoteEditor'
import { NodeIcon } from '../components/Sidebar'
import { nodeMenu } from '../components/nodeMenu'
import { openMenu, pickNode, useModals } from '../ui'
import type { KNode } from '../types'

export function NodeView({ id }: { id: string }) {
  const node = useStore((s) => s.nodes[id])
  if (!node) return <div className="empty">Элемент не найден</div>
  return (
    <div className="page">
      {node.deletedAt && <TrashBanner node={node} />}
      <PageHeader node={node} />
      {node.kind === 'page' ? (
        <>
          <NoteEditor id={id} />
          <ChildPages node={node} />
          <Connections node={node} />
        </>
      ) : (
        <FolderContents node={node} />
      )}
    </div>
  )
}

function TrashBanner({ node }: { node: KNode }) {
  const nodes = useStore((s) => s.nodes)
  const root = node.trashRoot ? node : Object.values(nodes).find((n) => n.trashRoot && n.deletedAt === node.deletedAt)
  return (
    <div className="banner">
      <Trash2 size={15} /> Этот элемент в корзине.
      {root && (
        <>
          <button className="btn small" onClick={() => restoreNode(root.id)}>
            <Undo2 size={14} /> Восстановить
          </button>
          <button
            className="btn small danger"
            onClick={() => {
              if (confirm('Удалить навсегда? Это действие нельзя отменить.')) purgeNode(root.id)
            }}
          >
            Удалить навсегда
          </button>
        </>
      )}
    </div>
  )
}

function PageHeader({ node }: { node: KNode }) {
  const focusTitle = useStore((s) => s.focusTitle === node.id)
  const ref = useRef<HTMLTextAreaElement>(null)
  const [title, setTitle] = useState(node.title)
  useEffect(() => setTitle(node.title), [node.title])

  useEffect(() => {
    if (focusTitle && ref.current) {
      ref.current.focus()
      ref.current.select()
      useStore.setState({ focusTitle: null })
    }
  }, [focusTitle])
  useEffect(() => {
    const el = ref.current
    if (el) {
      el.style.height = '0'
      el.style.height = el.scrollHeight + 'px'
    }
  }, [title])

  return (
    <header className="page-head">
      <div className="page-actions">
        <button className={'icon-btn' + (node.favorite ? ' on-star' : '')} title={node.favorite ? 'Убрать из избранного' : 'В избранное'} onClick={() => updateNode(node.id, { favorite: !node.favorite }, false)}>
          <Star size={16} fill={node.favorite ? 'currentColor' : 'none'} />
        </button>
        <button className={'icon-btn' + (node.pinned ? ' on' : '')} title={node.pinned ? 'Открепить' : 'Закрепить в боковой панели'} onClick={() => updateNode(node.id, { pinned: !node.pinned }, false)}>
          <Pin size={16} />
        </button>
        {node.kind === 'page' && (
          <>
            <button className="icon-btn" title="История версий" onClick={() => useModals.setState({ history: node.id })}>
              <History size={16} />
            </button>
            <button
              className="icon-btn"
              title="Локальная карта связей"
              onClick={() => {
                useStore.setState({ graphCenter: node.id })
                openTarget('view:graph')
              }}
            >
              <Network size={16} />
            </button>
          </>
        )}
        <button className="icon-btn" title="Ещё" onClick={(e) => openMenu(e, nodeMenu(node.id, { rename: () => ref.current?.focus() }))}>
          <MoreHorizontal size={16} />
        </button>
      </div>
      <textarea
        ref={ref}
        className="title-input"
        rows={1}
        value={title}
        placeholder={node.kind === 'folder' ? 'Название папки' : 'Без названия'}
        onChange={(e) => {
          setTitle(e.target.value)
          updateNode(node.id, { title: e.target.value.replace(/\n/g, ' ') })
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || (e.key === 'ArrowDown' && e.currentTarget.selectionStart === title.length)) {
            e.preventDefault()
            window.dispatchEvent(new CustomEvent('km-focus-editor', { detail: node.id }))
          }
        }}
      />
      <TagEditor node={node} />
    </header>
  )
}

function TagEditor({ node }: { node: KNode }) {
  const [v, setV] = useState('')
  const [adding, setAdding] = useState(false)
  const nodes = useStore((s) => s.nodes)
  const suggestions = useMemo(() => (adding ? allTags(nodes).map(([t]) => t).filter((t) => !node.tags.includes(t) && t.toLowerCase().includes(v.toLowerCase())).slice(0, 6) : []), [adding, nodes, v, node.tags])
  const add = (t: string) => {
    const tag = t.trim().replace(/^#/, '').replace(/\s+/g, '-')
    if (tag && !node.tags.includes(tag)) updateNode(node.id, { tags: [...node.tags, tag] })
    setV('')
  }
  return (
    <div className="tags-row">
      {node.tags.map((t) => (
        <span key={t} className="tag">
          #{t}
          <button title="Убрать тег" onClick={() => updateNode(node.id, { tags: node.tags.filter((x) => x !== t) })}>
            <X size={11} />
          </button>
        </span>
      ))}
      {adding ? (
        <span className="tag-input-wrap">
          <input
            autoFocus
            className="tag-input"
            value={v}
            placeholder="тег"
            onChange={(e) => setV(e.target.value)}
            onBlur={() => {
              if (v) add(v)
              setAdding(false)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ',') {
                e.preventDefault()
                add(v)
              } else if (e.key === 'Escape') setAdding(false)
              else if (e.key === 'Backspace' && !v && node.tags.length) updateNode(node.id, { tags: node.tags.slice(0, -1) })
            }}
          />
          {suggestions.length > 0 && (
            <div className="popup tag-suggest">
              {suggestions.map((s) => (
                <div key={s} className="popup-item" onMouseDown={(e) => (e.preventDefault(), add(s))}>
                  #{s}
                </div>
              ))}
            </div>
          )}
        </span>
      ) : (
        <button className="tag add" onClick={() => setAdding(true)}>
          <Plus size={12} /> тег
        </button>
      )}
    </div>
  )
}

function ChildPages({ node }: { node: KNode }) {
  const kids = useStore((s) => childrenOf(s.nodes, node.id))
  return (
    <section className="panel">
      <div className="panel-head">
        <span>Вложенные страницы</span>
        <button className="btn ghost small" onClick={() => createNode('page', node.id)} title="Alt+Shift+N">
          <Plus size={14} /> Страница
        </button>
      </div>
      {kids.length ? (
        <div className="child-list">
          {kids.map((k) => (
            <ChildRow key={k.id} node={k} />
          ))}
        </div>
      ) : (
        <div className="empty small">Вложенных страниц нет. Создайте здесь или наберите «/страница» в тексте.</div>
      )}
    </section>
  )
}

function ChildRow({ node }: { node: KNode }) {
  const count = useStore((s) => childrenOf(s.nodes, node.id).length)
  return (
    <button className="child-row" onClick={(e) => openTarget(node.id, e.metaKey || e.ctrlKey)} onContextMenu={(e) => openMenu(e, nodeMenu(node.id))}>
      <NodeIcon node={node} size={16} />
      <span className="ellipsis">{displayTitle(node)}</span>
      {count > 0 && <span className="muted small">{count}</span>}
    </button>
  )
}

function Connections({ node }: { node: KNode }) {
  const nodes = useStore((s) => s.nodes)
  const backlinks = useStore(useShallow((s) => Object.values(s.nodes).filter((n) => !n.deletedAt && n.id !== node.id && n.links.includes(node.id))))
  const related = useMemo(() => {
    const ids = new Set(node.relations)
    for (const n of Object.values(nodes)) if (!n.deletedAt && n.relations.includes(node.id)) ids.add(n.id)
    return [...ids].map((x) => nodes[x]).filter((n) => n && !n.deletedAt)
  }, [nodes, node.id, node.relations])
  const outgoing = node.links.map((x) => nodes[x]).filter((n) => n && !n.deletedAt)

  const addRelation = async () => {
    const r = await pickNode({ title: 'Связать с заметкой', exclude: (x) => x === node.id || related.some((n) => n.id === x), allowCreate: true })
    if (!r) return
    const id = 'create' in r ? createNode('page', node.parentId, { title: r.create, open: false }).id : r.id
    if (id) updateNode(node.id, { relations: [...node.relations, id] })
  }
  const removeRelation = (id: string) => {
    if (node.relations.includes(id)) updateNode(node.id, { relations: node.relations.filter((x) => x !== id) })
    else updateNode(id, { relations: nodes[id].relations.filter((x) => x !== node.id) })
  }

  return (
    <section className="panel">
      <div className="panel-head">
        <span>Связи</span>
        <button className="btn ghost small" onClick={addRelation}>
          <Link size={14} /> Связать
        </button>
      </div>
      <div className="conn-grid">
        <ConnList title={`Обратные ссылки · ${backlinks.length}`} empty="Сюда пока никто не ссылается" items={backlinks} nodes={nodes} />
        <ConnList title={`Ссылки из текста · ${outgoing.length}`} empty="Наберите «[[» в тексте, чтобы сослаться на заметку" items={outgoing} nodes={nodes} />
        <ConnList title={`Связанные вручную · ${related.length}`} empty="Нет ручных связей" items={related} nodes={nodes} onRemove={removeRelation} />
      </div>
    </section>
  )
}

function ConnList({ title, items, empty, nodes, onRemove }: { title: string; items: KNode[]; empty: string; nodes: Record<string, KNode>; onRemove?: (id: string) => void }) {
  return (
    <div className="conn-col">
      <div className="conn-title">{title}</div>
      {items.length ? (
        items.map((n) => (
          <div key={n.id} className="conn-row" onClick={(e) => openTarget(n.id, e.metaKey || e.ctrlKey)}>
            <span className="dot" style={{ background: colorOf(nodes, n.id) }} />
            <div className="conn-text">
              <div className="ellipsis">{displayTitle(n)}</div>
              <div className="muted small ellipsis">{pathString(nodes, n.id) || 'Корень'}</div>
            </div>
            {onRemove && (
              <button
                className="icon-btn xs"
                title="Убрать связь"
                onClick={(e) => {
                  e.stopPropagation()
                  onRemove(n.id)
                }}
              >
                <X size={13} />
              </button>
            )}
          </div>
        ))
      ) : (
        <div className="empty small">{empty}</div>
      )}
    </div>
  )
}

function FolderContents({ node }: { node: KNode }) {
  const kids = useStore((s) => childrenOf(s.nodes, node.id))
  const folders = kids.filter((k) => k.kind === 'folder')
  const pages = kids.filter((k) => k.kind === 'page')
  return (
    <div className="folder-body">
      <div className="quick-row">
        <button className="btn" onClick={() => createNode('page', node.id)}>
          <FilePlus size={15} /> Новая заметка
        </button>
        <button className="btn" onClick={() => createNode('folder', node.id)}>
          <FolderPlus size={15} /> Новая подпапка
        </button>
      </div>
      {folders.length > 0 && (
        <>
          <div className="section-label">Папки</div>
          <div className="card-grid">
            {folders.map((f) => (
              <FolderCard key={f.id} node={f} />
            ))}
          </div>
        </>
      )}
      {pages.length > 0 && (
        <>
          <div className="section-label">Заметки</div>
          <div className="child-list">
            {pages.map((p) => (
              <ChildRow key={p.id} node={p} />
            ))}
          </div>
        </>
      )}
      {!kids.length && <div className="empty">Папка пуста. Создайте заметку или подпапку — или перетащите сюда элементы в дереве слева.</div>}
    </div>
  )
}

export function FolderCard({ node }: { node: KNode }) {
  const nodes = useStore((s) => s.nodes)
  const kids = childrenOf(nodes, node.id)
  return (
    <button className="card folder-card" onClick={(e) => openTarget(node.id, e.metaKey || e.ctrlKey)} onContextMenu={(e) => openMenu(e, nodeMenu(node.id))}>
      <span className="card-bar" style={{ background: colorOf(nodes, node.id) }} />
      <NodeIcon node={node} size={18} />
      <div className="card-title ellipsis">{displayTitle(node)}</div>
      <div className="muted small">{kids.length ? `${kids.length} элем.` : 'пусто'}</div>
    </button>
  )
}
