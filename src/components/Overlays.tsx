import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { generateHTML } from '@tiptap/core'
import { CornerDownLeft, Plus, Search, X } from 'lucide-react'
import { closeMenu, useMenu, useModals, usePicker, useToasts, type PickResult } from '../ui'
import { createNode, openTarget, restoreVersion, useStore, loadDoc } from '../store'
import { search } from '../lib/search'
import { displayTitle, pathString } from '../lib/tree'
import { NodeIcon } from './Sidebar'
import { db } from '../db'
import { baseExtensions } from '../editor/extensions'
import type { Version } from '../types'

export function ContextMenu() {
  const { x, y, items } = useMenu()
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ x, y })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    setPos({ x: Math.min(x, window.innerWidth - r.width - 8), y: Math.min(y, window.innerHeight - r.height - 8) })
  }, [x, y, items])
  useEffect(() => {
    if (!items) return
    const close = (e: Event) => !ref.current?.contains(e.target as Node) && closeMenu()
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && closeMenu()
    window.addEventListener('mousedown', close)
    window.addEventListener('keydown', esc)
    window.addEventListener('blur', closeMenu)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('keydown', esc)
      window.removeEventListener('blur', closeMenu)
    }
  }, [items])
  if (!items) return null
  return (
    <div className="popup menu" ref={ref} style={{ left: pos.x, top: pos.y }} role="menu">
      {items.map((it, i) =>
        'divider' in it ? (
          <div key={i} className="menu-divider" />
        ) : 'colors' in it ? (
          <div key={i} className="menu-colors">
            <button className={'swatch none' + (!it.current ? ' on' : '')} title="Без цвета" onClick={() => (it.pick(undefined), closeMenu())} />
            {it.colors.map((c) => (
              <button key={c} className={'swatch' + (it.current === c ? ' on' : '')} style={{ background: c }} title={c} onClick={() => (it.pick(c), closeMenu())} />
            ))}
          </div>
        ) : (
          <button
            key={i}
            role="menuitem"
            className={'popup-item' + (it.danger ? ' danger' : '')}
            onClick={() => {
              closeMenu()
              it.run()
            }}
          >
            <span className="popup-icon">{it.icon}</span>
            <span className="popup-label">{it.label}</span>
            {it.hint && <span className="popup-hint">{it.hint}</span>}
          </button>
        ),
      )}
    </div>
  )
}

/** Shared list-with-search used by the node picker and the Cmd+K palette. */
function useListNav(count: number, onPick: (i: number, e: React.KeyboardEvent) => void, onClose: () => void) {
  const [index, setIndex] = useState(0)
  useEffect(() => setIndex(0), [count])
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') setIndex((i) => Math.min(i + 1, count - 1))
    else if (e.key === 'ArrowUp') setIndex((i) => Math.max(i - 1, 0))
    else if (e.key === 'Enter' && count) onPick(index, e)
    else if (e.key === 'Escape') onClose()
    else return
    e.preventDefault()
  }
  return { index, setIndex, onKeyDown }
}

export function Picker() {
  const { opts, resolve } = usePicker()
  const nodes = useStore((s) => s.nodes)
  const [q, setQ] = useState('')
  useEffect(() => setQ(opts?.initialQuery ?? ''), [opts])
  const rows = useMemo(() => {
    if (!opts) return []
    const out: { label: string; sub?: string; result: PickResult; icon?: React.ReactNode }[] = []
    if (opts.allowRoot && !q) out.push({ label: 'Корень пространства', result: { id: null }, icon: <span className="popup-icon">⌂</span> })
    for (const h of search(nodes, q, { limit: 40, kinds: opts.kinds })) {
      if (opts.exclude?.(h.node.id)) continue
      out.push({ label: displayTitle(h.node), sub: pathString(nodes, h.node.id), result: { id: h.node.id }, icon: <NodeIcon node={h.node} size={15} /> })
    }
    if (opts.allowCreate && q.trim()) out.push({ label: `Создать заметку «${q.trim()}»`, result: { create: q.trim() }, icon: <Plus size={15} /> })
    return out
  }, [opts, q, nodes])
  const close = (r: PickResult | null) => {
    resolve?.(r)
    usePicker.setState({ opts: null, resolve: null })
  }
  const nav = useListNav(rows.length, (i) => close(rows[i].result), () => close(null))
  if (!opts) return null
  return (
    <div className="modal-scrim" onMouseDown={() => close(null)}>
      <div className="palette" onMouseDown={(e) => e.stopPropagation()}>
        <div className="palette-title">{opts.title}</div>
        <div className="palette-input">
          <Search size={16} />
          <input autoFocus value={q} placeholder="Найти заметку или папку…" onChange={(e) => setQ(e.target.value)} onKeyDown={nav.onKeyDown} />
        </div>
        <div className="palette-list">
          {rows.map((r, i) => (
            <div key={i} className={'palette-row' + (i === nav.index ? ' active' : '')} onMouseEnter={() => nav.setIndex(i)} onClick={() => close(r.result)}>
              {r.icon}
              <div className="palette-text">
                <div className="ellipsis">{r.label}</div>
                {r.sub && <div className="palette-sub ellipsis">{r.sub}</div>}
              </div>
            </div>
          ))}
          {!rows.length && <div className="empty small">Ничего не найдено</div>}
        </div>
      </div>
    </div>
  )
}

export function SearchPalette() {
  const open = useModals((s) => s.search)
  const nodes = useStore((s) => s.nodes)
  const [q, setQ] = useState('')
  useEffect(() => {
    if (open) setQ('')
  }, [open])
  const hits = useMemo(() => (open ? search(nodes, q, { limit: 30 }) : []), [nodes, q, open])
  const close = () => useModals.setState({ search: false })
  const rows = q.trim() && !q.startsWith('#') ? [...hits.map((h) => ({ hit: h })), { create: q.trim() }] : hits.map((h) => ({ hit: h }))
  const pick = (i: number, newTab: boolean) => {
    const r = rows[i]
    close()
    if ('hit' in r) openTarget(r.hit.node.id, newTab)
    else createNode('page', null, { title: r.create })
  }
  const nav = useListNav(rows.length, (i, e) => pick(i, e.metaKey || e.ctrlKey), close)
  if (!open) return null
  return (
    <div className="modal-scrim" onMouseDown={close}>
      <div className="palette" onMouseDown={(e) => e.stopPropagation()}>
        <div className="palette-input">
          <Search size={16} />
          <input autoFocus value={q} placeholder="Поиск по названиям, тексту, заголовкам, #тегам…" onChange={(e) => setQ(e.target.value)} onKeyDown={nav.onKeyDown} />
          <kbd>Esc</kbd>
        </div>
        <div className="palette-list">
          {rows.map((r, i) =>
            'hit' in r ? (
              <div key={r.hit.node.id} className={'palette-row' + (i === nav.index ? ' active' : '')} onMouseEnter={() => nav.setIndex(i)} onClick={(e) => pick(i, e.metaKey || e.ctrlKey)}>
                <NodeIcon node={r.hit.node} size={16} />
                <div className="palette-text">
                  <div className="ellipsis">
                    {displayTitle(r.hit.node)}
                    {r.hit.node.tags.map((t) => (
                      <span key={t} className="tag mini">
                        #{t}
                      </span>
                    ))}
                  </div>
                  <div className="palette-sub ellipsis">{r.hit.snippet ?? pathString(nodes, r.hit.node.id)}</div>
                </div>
                {i === nav.index && <CornerDownLeft size={14} className="muted" />}
              </div>
            ) : (
              <div key="create" className={'palette-row' + (i === nav.index ? ' active' : '')} onMouseEnter={() => nav.setIndex(i)} onClick={(e) => pick(i, e.metaKey || e.ctrlKey)}>
                <Plus size={16} />
                <div className="palette-text">Создать заметку «{r.create}»</div>
              </div>
            ),
          )}
          {!rows.length && <div className="empty small">Ничего не найдено</div>}
        </div>
        <div className="palette-foot">↑↓ выбор · Enter открыть · Cmd/Ctrl+Enter в новой вкладке · #тег — поиск по тегу</div>
      </div>
    </div>
  )
}

export function Toasts() {
  const list = useToasts((s) => s.list)
  return (
    <div className="toasts">
      {list.map((t) => (
        <div key={t.id} className="toast">
          <span>{t.text}</span>
          {t.action && (
            <button
              className="toast-action"
              onClick={() => {
                t.action!.run()
                useToasts.setState((s) => ({ list: s.list.filter((x) => x.id !== t.id) }))
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  )
}

const fmt = (ts: number) => new Date(ts).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export function HistoryModal() {
  const id = useModals((s) => s.history)
  const node = useStore((s) => (id ? s.nodes[id] : undefined))
  const [versions, setVersions] = useState<Version[]>([])
  const [sel, setSel] = useState<Version | 'current' | null>('current')
  const [current, setCurrent] = useState<unknown>(null)
  useEffect(() => {
    if (!id) return
    setSel('current')
    loadDoc(id).then(setCurrent)
    db.versions.where('nodeId').equals(id).reverse().sortBy('ts').then(setVersions)
  }, [id])
  const html = useMemo(() => {
    const json = sel === 'current' ? current : sel?.json
    try {
      return json ? generateHTML(json as object, baseExtensions()) : ''
    } catch {
      return '<p>Не удалось отобразить версию</p>'
    }
  }, [sel, current])
  if (!id) return null
  const close = () => useModals.setState({ history: null })
  return (
    <div className="modal-scrim" onMouseDown={close}>
      <div className="modal history" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div>История версий · {displayTitle(node)}</div>
          <button className="icon-btn" onClick={close}>
            <X size={16} />
          </button>
        </div>
        <div className="history-body">
          <div className="history-list">
            <button className={'history-item' + (sel === 'current' ? ' active' : '')} onClick={() => setSel('current')}>
              Текущая версия
            </button>
            {versions.map((v) => (
              <button key={v.vid} className={'history-item' + (sel !== 'current' && sel?.vid === v.vid ? ' active' : '')} onClick={() => setSel(v)}>
                {fmt(v.ts)}
              </button>
            ))}
            {!versions.length && <div className="empty small">Версии появятся по мере редактирования (не чаще раза в 5 минут).</div>}
          </div>
          <div className="history-preview">
            <div className="prose readonly" dangerouslySetInnerHTML={{ __html: html }} />
          </div>
        </div>
        <div className="modal-foot">
          <button
            className="btn primary"
            disabled={sel === 'current' || !sel}
            onClick={async () => {
              if (sel && sel !== 'current') {
                await restoreVersion(id, sel.json)
                close()
              }
            }}
          >
            Восстановить эту версию
          </button>
        </div>
      </div>
    </div>
  )
}
