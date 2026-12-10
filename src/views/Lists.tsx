import { useMemo, useState } from 'react'
import { Clock, FilePlus, FolderPlus, Network, Pin, Search, Star, Trash2, Undo2 } from 'lucide-react'
import { createNode, emptyTrash, openTarget, purgeNode, restoreNode, useStore } from '../store'
import { childrenOf, colorOf, displayTitle, pathString, subtreeIds } from '../lib/tree'
import { allTags, search } from '../lib/search'
import { NodeIcon } from '../components/Sidebar'
import { nodeMenu } from '../components/nodeMenu'
import { openMenu, useModals } from '../ui'
import { FolderCard } from './PageView'
import type { KNode } from '../types'

const ago = (ts: number) => {
  const d = (Date.now() - ts) / 1000
  if (d < 60) return 'только что'
  if (d < 3600) return Math.floor(d / 60) + ' мин назад'
  if (d < 86400) return Math.floor(d / 3600) + ' ч назад'
  if (d < 86400 * 7) return Math.floor(d / 86400) + ' дн назад'
  return new Date(ts).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' })
}

export function NodeRow({ node, right }: { node: KNode; right?: React.ReactNode }) {
  const nodes = useStore((s) => s.nodes)
  return (
    <div className="list-row" onClick={(e) => openTarget(node.id, e.metaKey || e.ctrlKey)} onContextMenu={(e) => openMenu(e, nodeMenu(node.id))}>
      <NodeIcon node={node} size={16} />
      <div className="list-main">
        <div className="ellipsis">
          {displayTitle(node)}
          {node.tags.map((t) => (
            <span key={t} className="tag mini">
              #{t}
            </span>
          ))}
        </div>
        <div className="muted small ellipsis">{pathString(nodes, node.id) || 'Корень'}</div>
      </div>
      <div className="muted small nowrap">{right ?? ago(node.updatedAt)}</div>
    </div>
  )
}

const live = (nodes: Record<string, KNode>) => Object.values(nodes).filter((n) => !n.deletedAt)

export function Dashboard() {
  const nodes = useStore((s) => s.nodes)
  const recentIds = useStore((s) => s.recent)
  const all = useMemo(() => live(nodes), [nodes])
  const pages = all.filter((n) => n.kind === 'page')
  const projects = childrenOf(nodes, null).filter((n) => n.kind === 'folder')
  const recent = recentIds.map((id) => nodes[id]).filter((n) => n && !n.deletedAt).slice(0, 6)
  const changed = [...pages].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 6)
  const favs = all.filter((n) => n.favorite || n.pinned).slice(0, 8)
  const links = pages.reduce((s, n) => s + n.links.length + n.relations.length, 0)
  const hour = new Date().getHours()
  const hello = hour < 5 ? 'Доброй ночи' : hour < 12 ? 'Доброе утро' : hour < 18 ? 'Добрый день' : 'Добрый вечер'

  return (
    <div className="page wide">
      <h1 className="dash-title">{hello}</h1>
      <div className="muted">{new Date().toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })}</div>

      <div className="quick-row big">
        <button className="btn primary" onClick={() => createNode('page', null)}>
          <FilePlus size={16} /> Новая заметка
        </button>
        <button className="btn" onClick={() => createNode('folder', null)}>
          <FolderPlus size={16} /> Новая папка
        </button>
        <button className="btn" onClick={() => useModals.setState({ search: true })}>
          <Search size={16} /> Поиск <kbd>⌘K</kbd>
        </button>
        <button className="btn" onClick={() => openTarget('view:graph')}>
          <Network size={16} /> Карта связей
        </button>
      </div>

      <div className="stats">
        <button className="stat" onClick={() => openTarget('view:projects')}>
          <b>{projects.length}</b>
          <span>проектов</span>
        </button>
        <button className="stat" onClick={() => openTarget('view:notes')}>
          <b>{pages.length}</b>
          <span>заметок</span>
        </button>
        <div className="stat">
          <b>{all.length - pages.length}</b>
          <span>папок</span>
        </div>
        <button className="stat" onClick={() => openTarget('view:graph')}>
          <b>{links}</b>
          <span>связей</span>
        </button>
      </div>

      <div className="dash-grid">
        <section className="panel">
          <div className="panel-head">
            <span>
              <Clock size={14} /> Недавно открытые
            </span>
            <button className="btn ghost small" onClick={() => openTarget('view:recent')}>
              Все
            </button>
          </div>
          {recent.length ? recent.map((n) => <NodeRow key={n.id} node={n} />) : <div className="empty small">Откройте любую заметку — она появится здесь.</div>}
        </section>
        <section className="panel">
          <div className="panel-head">
            <span>
              <Star size={14} /> Избранное и закреплённое
            </span>
            <button className="btn ghost small" onClick={() => openTarget('view:favorites')}>
              Все
            </button>
          </div>
          {favs.length ? favs.map((n) => <NodeRow key={n.id} node={n} right={n.pinned ? <Pin size={13} /> : <Star size={13} />} />) : <div className="empty small">Отмечайте важное звёздочкой в шапке заметки.</div>}
        </section>
        <section className="panel span2">
          <div className="panel-head">
            <span>Последние изменения</span>
          </div>
          {changed.length ? changed.map((n) => <NodeRow key={n.id} node={n} />) : <div className="empty small">Пока пусто.</div>}
        </section>
      </div>
    </div>
  )
}

export function Projects() {
  const nodes = useStore((s) => s.nodes)
  const roots = childrenOf(nodes, null)
  const folders = roots.filter((n) => n.kind === 'folder')
  const loose = roots.filter((n) => n.kind === 'page')
  return (
    <div className="page wide">
      <h1 className="view-title">Проекты и пространства</h1>
      <p className="muted">Папки верхнего уровня. Каждая — отдельный проект со своим цветом на карте связей.</p>
      <div className="quick-row">
        <button className="btn primary" onClick={() => createNode('folder', null)}>
          <FolderPlus size={15} /> Новый проект
        </button>
      </div>
      <div className="card-grid big">
        {folders.map((f) => (
          <ProjectCard key={f.id} node={f} />
        ))}
      </div>
      {!folders.length && <div className="empty">Проектов пока нет. Создайте папку верхнего уровня.</div>}
      {loose.length > 0 && (
        <>
          <div className="section-label">Заметки в корне</div>
          {loose.map((n) => (
            <NodeRow key={n.id} node={n} />
          ))}
        </>
      )}
    </div>
  )
}

function ProjectCard({ node }: { node: KNode }) {
  const nodes = useStore((s) => s.nodes)
  const ids = subtreeIds(nodes, node.id).filter((x) => !nodes[x].deletedAt && x !== node.id)
  const pages = ids.filter((x) => nodes[x].kind === 'page').length
  const last = Math.max(node.updatedAt, ...ids.map((x) => nodes[x].updatedAt))
  return (
    <div className="project-card-wrap">
      <FolderCard node={node} />
      <div className="project-meta muted small">
        <span style={{ color: colorOf(nodes, node.id) }}>●</span> {pages} заметок · {ids.length - pages} папок · {ago(last)}
      </div>
    </div>
  )
}

export function AllNotes() {
  const nodes = useStore((s) => s.nodes)
  const [q, setQ] = useState('')
  const [tag, setTag] = useState<string | null>(null)
  const [sort, setSort] = useState<'updated' | 'created' | 'title'>('updated')
  const tags = useMemo(() => allTags(nodes), [nodes])
  const list = useMemo(() => {
    let l = q.trim() ? search(nodes, q, { kinds: ['page'], limit: 5000 }).map((h) => h.node) : live(nodes).filter((n) => n.kind === 'page')
    if (tag) l = l.filter((n) => n.tags.includes(tag))
    if (!q.trim() || sort !== 'updated') {
      const cmp = { updated: (a: KNode, b: KNode) => b.updatedAt - a.updatedAt, created: (a: KNode, b: KNode) => b.createdAt - a.createdAt, title: (a: KNode, b: KNode) => a.title.localeCompare(b.title, 'ru') }[sort]
      l = [...l].sort(cmp)
    }
    return l
  }, [nodes, q, tag, sort])
  const [limit, setLimit] = useState(200)
  return (
    <div className="page wide">
      <h1 className="view-title">Все заметки</h1>
      <div className="filter-bar">
        <div className="input-icon">
          <Search size={15} />
          <input value={q} placeholder="Фильтр по тексту…" onChange={(e) => setQ(e.target.value)} />
        </div>
        <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
          <option value="updated">По изменению</option>
          <option value="created">По созданию</option>
          <option value="title">По названию</option>
        </select>
      </div>
      {tags.length > 0 && (
        <div className="tags-row">
          {tags.map(([t, c]) => (
            <button key={t} className={'tag' + (tag === t ? ' on' : '')} onClick={() => setTag(tag === t ? null : t)}>
              #{t} <span className="muted">{c}</span>
            </button>
          ))}
        </div>
      )}
      <div className="muted small">{list.length} заметок</div>
      <div className="list">
        {list.slice(0, limit).map((n) => (
          <NodeRow key={n.id} node={n} />
        ))}
      </div>
      {list.length > limit && (
        <button className="btn ghost" onClick={() => setLimit(limit + 500)}>
          Показать ещё
        </button>
      )}
      {!list.length && <div className="empty">Ничего не найдено</div>}
    </div>
  )
}

export function Favorites() {
  const nodes = useStore((s) => s.nodes)
  const l = live(nodes)
  const pinned = l.filter((n) => n.pinned)
  const favs = l.filter((n) => n.favorite)
  return (
    <div className="page wide">
      <h1 className="view-title">Избранное</h1>
      {pinned.length > 0 && <div className="section-label">Закреплённые</div>}
      {pinned.map((n) => (
        <NodeRow key={n.id} node={n} />
      ))}
      <div className="section-label">Избранные</div>
      {favs.map((n) => (
        <NodeRow key={n.id} node={n} />
      ))}
      {!favs.length && <div className="empty small">Нажмите ☆ в шапке заметки или выберите «В избранное» в меню.</div>}
    </div>
  )
}

export function Recent() {
  const nodes = useStore((s) => s.nodes)
  const ids = useStore((s) => s.recent)
  const l = ids.map((id) => nodes[id]).filter((n) => n && !n.deletedAt)
  return (
    <div className="page wide">
      <h1 className="view-title">Недавно открытые</h1>
      {l.map((n) => (
        <NodeRow key={n.id} node={n} />
      ))}
      {!l.length && <div className="empty">История пуста.</div>}
      {l.length > 0 && (
        <button className="btn ghost small" onClick={() => useStore.setState({ recent: [] })}>
          Очистить историю
        </button>
      )}
    </div>
  )
}

export function Trash() {
  const nodes = useStore((s) => s.nodes)
  const roots = Object.values(nodes)
    .filter((n) => n.trashRoot)
    .sort((a, b) => b.deletedAt! - a.deletedAt!)
  return (
    <div className="page wide">
      <h1 className="view-title">Корзина</h1>
      <p className="muted">Удалённые элементы хранятся здесь вместе со всем вложенным содержимым, пока вы не удалите их навсегда.</p>
      {roots.length > 0 && (
        <div className="quick-row">
          <button
            className="btn danger"
            onClick={() => {
              if (confirm(`Удалить навсегда ${roots.length} элем. со всем содержимым? Отменить будет нельзя.`)) emptyTrash()
            }}
          >
            <Trash2 size={15} /> Очистить корзину
          </button>
        </div>
      )}
      {roots.map((n) => {
        const inside = subtreeIds(nodes, n.id).filter((x) => nodes[x].deletedAt === n.deletedAt).length - 1
        return (
          <NodeRow
            key={n.id}
            node={n}
            right={
              <span className="row-btns" onClick={(e) => e.stopPropagation()}>
                <span className="muted small">
                  {inside ? `+${inside} внутри · ` : ''}
                  {ago(n.deletedAt!)}
                </span>
                <button className="btn small" onClick={() => restoreNode(n.id)}>
                  <Undo2 size={13} /> Восстановить
                </button>
                <button
                  className="btn small danger"
                  onClick={() => {
                    if (confirm(`Удалить «${displayTitle(n)}» навсегда?`)) purgeNode(n.id)
                  }}
                >
                  Удалить
                </button>
              </span>
            }
          />
        )
      })}
      {!roots.length && <div className="empty">Корзина пуста.</div>}
    </div>
  )
}
