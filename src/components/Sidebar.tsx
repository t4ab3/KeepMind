import { useEffect, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { ChevronDown, ChevronRight, Clock, FileText, Folder, FolderOpen, Home, LayoutGrid, MoreHorizontal, Network, Pin, Plus, Search, Settings, Star, Trash2, Sun, Moon, PanelLeftClose, FilePlus, FolderPlus } from 'lucide-react'
import { activeTab, createNode, moveNode, openTarget, setExpanded, trashNode, updateNode, useStore, type DropPos } from '../store'
import { childrenOf, colorOf, displayTitle } from '../lib/tree'
import { openMenu, useModals } from '../ui'
import { createItems, nodeMenu } from './nodeMenu'
import type { KNode, ViewKey } from '../types'

export const VIEWS: { key: ViewKey; label: string; icon: React.ReactNode }[] = [
  { key: 'home', label: 'Главная', icon: <Home size={16} /> },
  { key: 'projects', label: 'Проекты', icon: <LayoutGrid size={16} /> },
  { key: 'notes', label: 'Все заметки', icon: <FileText size={16} /> },
  { key: 'graph', label: 'Карта связей', icon: <Network size={16} /> },
  { key: 'favorites', label: 'Избранное', icon: <Star size={16} /> },
  { key: 'recent', label: 'Недавние', icon: <Clock size={16} /> },
  { key: 'trash', label: 'Корзина', icon: <Trash2 size={16} /> },
  { key: 'settings', label: 'Настройки', icon: <Settings size={16} /> },
]

const DND = 'application/x-keepmind-node'
let dragging: string | null = null

export function NodeIcon({ node, open, size = 16 }: { node: KNode; open?: boolean; size?: number }) {
  const nodes = useStore((s) => s.nodes)
  if (node.kind === 'folder') {
    const I = open ? FolderOpen : Folder
    return <I size={size} className="node-icon" style={{ color: colorOf(nodes, node.id) }} />
  }
  return <FileText size={size} className="node-icon" style={node.color ? { color: node.color } : undefined} />
}

export function Sidebar() {
  const open = useStore((s) => s.sidebarOpen)
  const theme = useStore((s) => s.theme)
  const navCollapsed = useStore((s) => s.navCollapsed)
  const target = useStore((s) => activeTab(s).target)
  const trashCount = useStore((s) => Object.values(s.nodes).filter((n) => n.trashRoot).length)
  const pinned = useStore(useShallow((s) => Object.values(s.nodes).filter((n) => n.pinned && !n.deletedAt)))
  const roots = useStore((s) => childrenOf(s.nodes, null))
  const [rootDrop, setRootDrop] = useState(false)

  return (
    <>
      <div className={'sidebar-scrim' + (open ? ' show' : '')} onClick={() => useStore.setState({ sidebarOpen: false })} />
      <aside className={'sidebar' + (open ? '' : ' closed')}>
        <div className="sb-head">
          <div className="brand">
            <svg className="brand-mark" viewBox="0 0 16 16" aria-hidden="true">
              <rect x="0.5" y="0.5" width="15" height="15" rx="3.5" />
              <path d="M5.2 5.2 L10.8 7 L6 11 Z M10.8 7 L11.5 3.8" />
              <circle cx="5.2" cy="5.2" r="1.7" />
              <circle cx="10.8" cy="7" r="1.4" />
              <circle cx="6" cy="11" r="1.3" />
              <circle cx="11.5" cy="3.8" r="0.9" />
            </svg>
            KeepMind
          </div>
          <button className="icon-btn" title="Скрыть панель (Cmd/Ctrl+\)" onClick={() => useStore.setState({ sidebarOpen: false })}>
            <PanelLeftClose size={16} />
          </button>
        </div>
        <button className="sb-search" onClick={() => useModals.setState({ search: true })}>
          <Search size={15} /> Поиск <kbd>⌘K</kbd>
        </button>
        <nav className="sb-nav">
          {VIEWS.filter((v) => !navCollapsed || v.key === 'home' || target === 'view:' + v.key).map((v) => (
            <div key={v.key} className={'sb-item' + (target === 'view:' + v.key ? ' active' : '')} role="button" tabIndex={0} onClick={(e) => openTarget(('view:' + v.key) as `view:${ViewKey}`, e.metaKey || e.ctrlKey)} onKeyDown={(e) => e.key === 'Enter' && openTarget(('view:' + v.key) as `view:${ViewKey}`)}>
              {v.icon}
              <span>{v.label}</span>
              {v.key === 'trash' && trashCount > 0 && <span className="badge">{trashCount}</span>}
              {v.key === 'home' && (
                <button
                  className={'icon-btn xs nav-toggle' + (navCollapsed ? ' collapsed' : '')}
                  title={navCollapsed ? 'Показать все разделы' : 'Скрыть разделы — оставить только Главную'}
                  onClick={(e) => {
                    e.stopPropagation()
                    useStore.setState({ navCollapsed: !navCollapsed })
                  }}
                >
                  <ChevronDown size={14} />
                </button>
              )}
            </div>
          ))}
        </nav>

        <div className="sb-scroll">
          {pinned.length > 0 && (
            <div className="sb-section">
              <div className="sb-label">
                <Pin size={12} /> Закреплённые
              </div>
              {pinned.map((n) => (
                <button key={n.id} className={'sb-item small' + (target === n.id ? ' active' : '')} onClick={(e) => openTarget(n.id, e.metaKey || e.ctrlKey)} onContextMenu={(e) => openMenu(e, nodeMenu(n.id))}>
                  <NodeIcon node={n} size={15} />
                  <span className="ellipsis">{displayTitle(n)}</span>
                </button>
              ))}
            </div>
          )}

          <div className="sb-section" onContextMenu={(e) => openMenu(e, createItems(null))}>
            <div className="sb-label">
              Пространство
              <span className="sb-label-actions">
                <button className="icon-btn xs" title="Новая заметка" onClick={() => createNode('page', null)}>
                  <FilePlus size={14} />
                </button>
                <button className="icon-btn xs" title="Новая папка" onClick={() => createNode('folder', null)}>
                  <FolderPlus size={14} />
                </button>
              </span>
            </div>
            <div className="tree" role="tree">
              {roots.map((n) => (
                <TreeRow key={n.id} node={n} depth={0} />
              ))}
              <div
                className={'tree-root-drop' + (rootDrop ? ' over' : '')}
                onDragOver={(e) => {
                  if (!dragging) return
                  e.preventDefault()
                  setRootDrop(true)
                }}
                onDragLeave={() => setRootDrop(false)}
                onDrop={(e) => {
                  e.preventDefault()
                  setRootDrop(false)
                  if (dragging) moveNode(dragging, null, 'inside')
                }}
              >
                {roots.length === 0 ? 'Пусто. Создайте первую папку или заметку.' : ''}
              </div>
            </div>
          </div>
        </div>

        <div className="sb-foot">
          <button className="sb-item" onClick={() => useStore.setState({ theme: theme === 'dark' ? 'light' : 'dark' })}>
            {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            <span>{theme === 'dark' ? 'Светлая тема' : 'Тёмная тема'}</span>
          </button>
        </div>
      </aside>
    </>
  )
}

function TreeRow({ node, depth }: { node: KNode; depth: number }) {
  const expanded = useStore((s) => !!s.expanded[node.id])
  const active = useStore((s) => activeTab(s).target === node.id)
  const renaming = useStore((s) => s.renaming === node.id)
  const kids = useStore((s) => childrenOf(s.nodes, node.id))
  const [drop, setDrop] = useState<DropPos | null>(null)
  const rowRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (active) rowRef.current?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const onDragOver = (e: React.DragEvent) => {
    if (!dragging || dragging === node.id) return
    e.preventDefault()
    const r = e.currentTarget.getBoundingClientRect()
    const y = (e.clientY - r.top) / r.height
    setDrop(y < 0.28 ? 'before' : y > 0.72 ? 'after' : 'inside')
  }

  const plus = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (node.kind === 'page') createNode('page', node.id)
    else openMenu(e, createItems(node.id))
  }

  return (
    <>
      <div
        ref={rowRef}
        role="treeitem"
        aria-expanded={kids.length ? expanded : undefined}
        tabIndex={0}
        className={'tree-row' + (active ? ' active' : '') + (drop ? ' drop-' + drop : '')}
        style={{ paddingLeft: 6 + depth * 14 }}
        draggable={!renaming}
        onDragStart={(e) => {
          dragging = node.id
          e.dataTransfer.setData(DND, node.id)
          e.dataTransfer.effectAllowed = 'move'
        }}
        onDragEnd={() => (dragging = null)}
        onDragOver={onDragOver}
        onDragLeave={() => setDrop(null)}
        onDrop={(e) => {
          e.preventDefault()
          e.stopPropagation()
          if (dragging && drop) moveNode(dragging, node.id, drop)
          setDrop(null)
          dragging = null
        }}
        onClick={(e) => {
          openTarget(node.id, e.metaKey || e.ctrlKey)
          if (node.kind === 'folder' && !expanded) setExpanded(node.id, true)
        }}
        onDoubleClick={() => useStore.setState({ renaming: node.id })}
        onContextMenu={(e) => openMenu(e, nodeMenu(node.id))}
        onKeyDown={(e) => {
          if (renaming) return
          if (e.key === 'F2') useStore.setState({ renaming: node.id })
          else if (e.key === 'Delete' || (e.key === 'Backspace' && (e.metaKey || e.ctrlKey))) trashNode(node.id)
          else if (e.key === 'ArrowRight' && kids.length) setExpanded(node.id, true)
          else if (e.key === 'ArrowLeft') setExpanded(node.id, false)
          else if (e.key === 'Enter') openTarget(node.id)
          else return
          e.preventDefault()
        }}
      >
        <span
          className={'chevron' + (expanded ? ' open' : '') + (kids.length ? '' : ' hidden')}
          onClick={(e) => {
            e.stopPropagation()
            setExpanded(node.id, !expanded)
          }}
        >
          <ChevronRight size={14} />
        </span>
        <NodeIcon node={node} open={expanded && kids.length > 0} size={15} />
        {renaming ? <RenameInput node={node} /> : <span className="tree-title ellipsis">{displayTitle(node)}</span>}
        {!renaming && (
          <span className="row-actions">
            <button className="icon-btn xs" title="Действия" onClick={(e) => openMenu(e, nodeMenu(node.id))}>
              <MoreHorizontal size={14} />
            </button>
            <button className="icon-btn xs" title={node.kind === 'page' ? 'Вложенная страница' : 'Добавить внутрь'} onClick={plus}>
              <Plus size={14} />
            </button>
          </span>
        )}
      </div>
      {expanded && kids.map((k) => <TreeRow key={k.id} node={k} depth={depth + 1} />)}
    </>
  )
}

function RenameInput({ node }: { node: KNode }) {
  const [v, setV] = useState(node.title)
  const done = (save: boolean) => {
    if (save && v !== node.title) updateNode(node.id, { title: v.trim() })
    useStore.setState({ renaming: null })
  }
  return (
    <input
      className="rename-input"
      autoFocus
      value={v}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setV(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onBlur={() => done(true)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') done(true)
        if (e.key === 'Escape') done(false)
      }}
    />
  )
}
