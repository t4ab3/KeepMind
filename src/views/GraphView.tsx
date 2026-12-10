import { useEffect, useMemo, useRef, useState } from 'react'
import ForceGraph2D, { type ForceGraphMethods, type LinkObject, type NodeObject } from 'react-force-graph-2d'
import { renderToStaticMarkup } from 'react-dom/server'
import { Crosshair, FileText, Folder, Globe, Maximize, Minus, Plus, Search, SlidersHorizontal } from 'lucide-react'
import { openTarget, useStore } from '../store'
import { colorOf, displayTitle, rootOf } from '../lib/tree'
import { openMenu, pickNode } from '../ui'
import { nodeMenu } from '../components/nodeMenu'

interface GNode {
  id: string
  title: string
  kind: 'page' | 'folder'
  color: string
  group: string
  deg: number
  x?: number
  y?: number
  vx?: number
  vy?: number
}
interface GLink {
  source: string | GNode
  target: string | GNode
  type: 'link' | 'rel' | 'tree'
}

interface Settings {
  showFolders: boolean
  showTree: boolean
  showLinks: boolean
  showRelations: boolean
  showOrphans: boolean
  group: boolean
  colorByProject: boolean
  labels: boolean
  depth: number
  hidden: string[]
}
const SKEY = 'keepmind.graph2'
// folders are hubs: every note hangs off its folder, so projects read as clusters of spokes
const defaults: Settings = { showFolders: true, showTree: true, showLinks: true, showRelations: true, showOrphans: true, group: false, colorByProject: false, labels: true, depth: 1, hidden: [] }
const loadSettings = (): Settings => {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(SKEY) || '{}') }
  } catch {
    return defaults
  }
}

// Positions survive rebuilding the graph data (and leaving the view), so the layout doesn't jump.
const positions = new Map<string, { x: number; y: number }>()

const id = (x: string | GNode) => (typeof x === 'string' ? x : x.id)

// The sidebar's icons, as images the canvas can draw inside the points.
const iconCache = new Map<string, HTMLImageElement>()
function iconImage(kind: 'page' | 'folder', color: string, onLoad: () => void) {
  const key = kind + color
  let img = iconCache.get(key)
  if (!img) {
    const I = kind === 'folder' ? Folder : FileText
    img = new Image()
    img.onload = onLoad
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(renderToStaticMarkup(<I size={48} color={color} strokeWidth={2.4} />))
    iconCache.set(key, img)
  }
  return img
}

export function GraphView() {
  const nodes = useStore((s) => s.nodes)
  const center = useStore((s) => s.graphCenter)
  const recent = useStore((s) => s.recent)
  const theme = useStore((s) => s.theme)
  const [st, setSt] = useState<Settings>(loadSettings)
  const [mode, setMode] = useState<'global' | 'local'>(center ? 'local' : 'global')
  const [query, setQuery] = useState('')
  const [hover, setHover] = useState<string | null>(null)
  const [panel, setPanel] = useState(window.innerWidth > 900)
  const fg = useRef<ForceGraphMethods<NodeObject<GNode>, LinkObject<GNode, GLink>> | undefined>(undefined)
  const box = useRef<HTMLDivElement>(null)
  const fitted = useRef(false)
  const [size, setSize] = useState({ w: 800, h: 600 })

  useEffect(() => localStorage.setItem(SKEY, JSON.stringify(st)), [st])
  useEffect(() => {
    if (center) setMode('local')
  }, [center])
  useEffect(() => {
    const el = box.current!
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const localCenter = center && nodes[center] && !nodes[center].deletedAt ? center : recent.find((r) => nodes[r]?.kind === 'page' && !nodes[r].deletedAt) ?? null

  const projects = useMemo(() => {
    const roots = new Map<string, { id: string; title: string; color: string; count: number }>()
    for (const n of Object.values(nodes)) {
      if (n.deletedAt) continue
      const r = rootOf(nodes, n.id)
      const e = roots.get(r.id) ?? { id: r.id, title: displayTitle(r), color: colorOf(nodes, r.id), count: 0 }
      e.count++
      roots.set(r.id, e)
    }
    return [...roots.values()].sort((a, b) => b.count - a.count)
  }, [nodes])

  const data = useMemo(() => {
    const hidden = new Set(st.hidden)
    const gnodes = new Map<string, GNode>()
    for (const n of Object.values(nodes)) {
      if (n.deletedAt || (n.kind === 'folder' && !st.showFolders)) continue
      const group = rootOf(nodes, n.id).id
      if (hidden.has(group)) continue
      const p = positions.get(n.id)
      gnodes.set(n.id, { id: n.id, title: displayTitle(n), kind: n.kind, color: colorOf(nodes, n.id), group, deg: 0, ...(p ? { x: p.x, y: p.y } : {}) })
    }
    const seen = new Set<string>()
    const links: GLink[] = []
    const add = (a: string, b: string, type: GLink['type']) => {
      if (a === b || !gnodes.has(a) || !gnodes.has(b)) return
      const k = (a < b ? a + b : b + a) + type
      if (seen.has(k)) return
      seen.add(k)
      links.push({ source: a, target: b, type })
    }
    for (const g of gnodes.values()) {
      const n = nodes[g.id]
      if (st.showLinks) n.links.forEach((t) => add(g.id, t, 'link'))
      if (st.showRelations) n.relations.forEach((t) => add(g.id, t, 'rel'))
      if (st.showTree) {
        // connect to the nearest visible ancestor so hiding folders keeps the structure readable
        let p = n.parentId
        while (p && nodes[p] && !gnodes.has(p)) p = nodes[p].parentId
        if (p) add(g.id, p, 'tree')
      }
    }
    let keep: Set<string> | null = null
    if (mode === 'local' && localCenter) {
      const adj = new Map<string, string[]>()
      for (const l of links) {
        const a = id(l.source)
        const b = id(l.target)
        adj.set(a, [...(adj.get(a) ?? []), b])
        adj.set(b, [...(adj.get(b) ?? []), a])
      }
      keep = new Set([localCenter])
      let frontier = [localCenter]
      for (let d = 0; d < st.depth; d++) {
        const next: string[] = []
        for (const f of frontier) for (const x of adj.get(f) ?? []) if (!keep.has(x)) (keep.add(x), next.push(x))
        frontier = next
      }
    }
    let list = [...gnodes.values()].filter((g) => !keep || keep.has(g.id))
    const visible = new Set(list.map((g) => g.id))
    const ls = links.filter((l) => visible.has(id(l.source)) && visible.has(id(l.target)))
    for (const l of ls) {
      gnodes.get(id(l.source))!.deg++
      gnodes.get(id(l.target))!.deg++
    }
    if (!st.showOrphans) list = list.filter((g) => g.deg > 0 || g.id === localCenter)
    return { nodes: list, links: ls }
  }, [nodes, st, mode, localCenter])

  const neighbors = useMemo(() => {
    const m = new Map<string, Set<string>>()
    for (const l of data.links) {
      const a = id(l.source)
      const b = id(l.target)
      if (!m.has(a)) m.set(a, new Set())
      if (!m.has(b)) m.set(b, new Set())
      m.get(a)!.add(b)
      m.get(b)!.add(a)
    }
    return m
  }, [data])

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? new Set(data.nodes.filter((n) => n.title.toLowerCase().includes(q)).map((n) => n.id)) : null
  }, [query, data])

  // Grouping: pull every node toward the centroid of its project.
  useEffect(() => {
    const g = fg.current
    if (!g) return
    ;(g.d3Force('charge') as unknown as { strength: (v: number) => void } | undefined)?.strength(-90)
    ;(g.d3Force('link') as unknown as { distance: (v: number) => void } | undefined)?.distance(38)
    // weak pull to the centre keeps separate clusters (and lone notes) from drifting off
    let all: GNode[] = []
    const gravity = (alpha: number) => {
      for (const n of all) {
        n.vx = (n.vx ?? 0) - (n.x ?? 0) * alpha * 0.04
        n.vy = (n.vy ?? 0) - (n.y ?? 0) * alpha * 0.04
      }
    }
    gravity.initialize = (n: GNode[]) => (all = n)
    g.d3Force('gravity', gravity as never)
    if (st.group) {
      let ns: GNode[] = []
      const force = (alpha: number) => {
        const c = new Map<string, { x: number; y: number; n: number }>()
        for (const n of ns) {
          const e = c.get(n.group) ?? { x: 0, y: 0, n: 0 }
          e.x += n.x ?? 0
          e.y += n.y ?? 0
          e.n++
          c.set(n.group, e)
        }
        for (const n of ns) {
          const e = c.get(n.group)!
          n.vx = (n.vx ?? 0) + (e.x / e.n - (n.x ?? 0)) * alpha * 0.08
          n.vy = (n.vy ?? 0) + (e.y / e.n - (n.y ?? 0)) * alpha * 0.08
        }
      }
      force.initialize = (n: GNode[]) => (ns = n)
      g.d3Force('cluster', force as never)
    } else g.d3Force('cluster', null as never)
    g.d3ReheatSimulation()
  }, [st.group, data])

  const css = useMemo(() => {
    const s = getComputedStyle(document.documentElement)
    return { link: s.getPropertyValue('--graph-link').trim(), text: s.getPropertyValue('--text').trim(), muted: s.getPropertyValue('--muted').trim(), bg: s.getPropertyValue('--bg').trim(), accent: s.getPropertyValue('--accent').trim() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme])

  const focus = hover ? new Set([hover, ...(neighbors.get(hover) ?? [])]) : matches
  const radius = (n: GNode) => 3.5 + Math.sqrt(n.deg) * 1.6
  const [, setIconsLoaded] = useState(0)
  const iconsLoaded = () => setIconsLoaded((x) => x + 1)
  const nodeColor = (n: GNode) => (st.colorByProject ? n.color : css.accent)

  const goTo = (nid: string) => {
    const n = data.nodes.find((x) => x.id === nid)
    if (n?.x !== undefined && fg.current) {
      fg.current.centerAt(n.x, n.y, 600)
      fg.current.zoom(3, 600)
    }
  }

  const set = (p: Partial<Settings>) => setSt((s) => ({ ...s, ...p }))
  const Toggle = ({ k, label }: { k: keyof Settings; label: string }) => (
    <label className="check">
      <input type="checkbox" checked={st[k] as boolean} onChange={(e) => set({ [k]: e.target.checked })} /> {label}
    </label>
  )

  return (
    <div className="graph-view">
      <div className="graph-canvas" ref={box}>
        <ForceGraph2D
          ref={fg}
          width={size.w}
          height={size.h}
          graphData={data}
          backgroundColor="rgba(0,0,0,0)"
          nodeId="id"
          nodeLabel={() => ''}
          cooldownTicks={200}
          d3VelocityDecay={0.3}
          onEngineStop={() => {
            data.nodes.forEach((n) => n.x !== undefined && positions.set(n.id, { x: n.x, y: n.y! }))
            if (!fitted.current) (fitted.current = true), fg.current?.zoomToFit(400, 50)
          }}
          onNodeDragEnd={(n) => positions.set(n.id, { x: n.x!, y: n.y! })}
          onNodeHover={(n) => {
            setHover(n?.id ?? null)
            if (box.current) box.current.style.cursor = n ? 'pointer' : 'grab'
          }}
          onNodeClick={(n, e) => openTarget(n.id, e.metaKey || e.ctrlKey)}
          onNodeRightClick={(n, e) => openMenu(e, nodeMenu(n.id))}
          linkColor={(l) => {
            if (hover) return id(l.source) === hover || id(l.target) === hover ? css.accent : 'rgba(128,128,128,0.05)'
            if (matches) return matches.has(id(l.source)) && matches.has(id(l.target)) ? css.accent : 'rgba(128,128,128,0.05)'
            return css.link
          }}
          linkWidth={(l) => (hover && (id(l.source) === hover || id(l.target) === hover) ? 1.4 : 0.8)}
          nodePointerAreaPaint={(n, color, ctx) => {
            ctx.fillStyle = color
            ctx.beginPath()
            ctx.arc(n.x!, n.y!, radius(n) + 2, 0, 2 * Math.PI)
            ctx.fill()
          }}
          nodeCanvasObject={(n, ctx, scale) => {
            const r = radius(n)
            const dim = focus && !focus.has(n.id)
            ctx.globalAlpha = dim ? 0.12 : 1
            ctx.beginPath()
            ctx.arc(n.x!, n.y!, r, 0, 2 * Math.PI)
            ctx.fillStyle = nodeColor(n)
            ctx.fill()
            // icon only once the point is big enough on screen to read it
            const px = r * scale
            if (px >= 6) {
              const img = iconImage(n.kind, css.bg, iconsLoaded)
              const sz = r * 1.15
              if (img.complete) ctx.drawImage(img, n.x! - sz / 2, n.y! - sz / 2, sz, sz)
            }
            if (hover === n.id) {
              ctx.lineWidth = 1.5 / scale
              ctx.strokeStyle = css.text
              ctx.stroke()
            }
            if (n.id === localCenter && mode === 'local') {
              ctx.lineWidth = 2 / scale
              ctx.strokeStyle = css.text
              ctx.stroke()
            }
            // like the reference: labels fade in with zoom; around the hovered note they are bright
            const lit = hover === n.id || (focus?.has(n.id) ?? false)
            const fade = lit ? 1 : Math.min(1, Math.max(0, (scale - 0.9) / 1.2)) || (data.nodes.length < 40 || n.deg >= 6 ? 0.7 : 0)
            if (st.labels && fade > 0) {
              const fs = Math.max(11 / scale, 2)
              ctx.globalAlpha = dim ? fade * 0.12 : lit ? 1 : fade * 0.75
              ctx.font = `${hover === n.id ? 600 : 400} ${fs}px Inter, system-ui, sans-serif`
              ctx.textAlign = 'center'
              ctx.textBaseline = 'top'
              ctx.fillStyle = lit ? css.text : css.muted
              const t = n.title.length > 40 ? n.title.slice(0, 38) + '…' : n.title
              ctx.fillText(t, n.x!, n.y! + r + 2 / scale)
            }
            ctx.globalAlpha = 1
          }}
        />
      </div>

      <div className="graph-top">
        <div className="seg">
          <button className={mode === 'global' ? 'on' : ''} onClick={() => (setMode('global'), useStore.setState({ graphCenter: null }))}>
            <Globe size={14} /> Вся база
          </button>
          <button className={mode === 'local' ? 'on' : ''} onClick={() => setMode('local')}>
            <Crosshair size={14} /> Локальная
          </button>
        </div>
        {mode === 'local' && (
          <button
            className="btn small"
            title="Выбрать центральную заметку"
            onClick={async () => {
              const r = await pickNode({ title: 'Центр локальной карты' })
              if (r && 'id' in r && r.id) useStore.setState({ graphCenter: r.id })
            }}
          >
            {localCenter ? displayTitle(nodes[localCenter]) : 'Выбрать заметку'}
          </button>
        )}
        <div className="input-icon graph-search">
          <Search size={14} />
          <input
            value={query}
            placeholder="Найти на карте…"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && matches?.size) goTo([...matches][0])
            }}
          />
          {matches && <span className="muted small">{matches.size}</span>}
        </div>
        <div className="graph-zoom">
          <button className="icon-btn" title="Приблизить" onClick={() => fg.current?.zoom(fg.current.zoom() * 1.4, 300)}>
            <Plus size={15} />
          </button>
          <button className="icon-btn" title="Отдалить" onClick={() => fg.current?.zoom(fg.current.zoom() / 1.4, 300)}>
            <Minus size={15} />
          </button>
          <button className="icon-btn" title="Показать всё" onClick={() => fg.current?.zoomToFit(500, 60)}>
            <Maximize size={15} />
          </button>
          <button className={'icon-btn' + (panel ? ' on' : '')} title="Фильтры" onClick={() => setPanel(!panel)}>
            <SlidersHorizontal size={15} />
          </button>
        </div>
      </div>

      {panel && (
        <div className="graph-panel">
          <div className="gp-title">Связи</div>
          <Toggle k="showLinks" label="Ссылки из текста" />
          <Toggle k="showRelations" label="Ручные связи" />
          <Toggle k="showTree" label="Заметки к своей папке" />
          <div className="gp-title">Узлы</div>
          <Toggle k="showFolders" label="Папки как узлы" />
          <Toggle k="showOrphans" label="Без связей" />
          <Toggle k="labels" label="Подписи" />
          <Toggle k="colorByProject" label="Цвет по проектам" />
          <Toggle k="group" label="Группировать по проектам" />
          {mode === 'local' && (
            <>
              <div className="gp-title">Глубина: {st.depth}</div>
              <input type="range" min={1} max={4} value={st.depth} onChange={(e) => set({ depth: Number(e.target.value) })} />
            </>
          )}
          <div className="gp-title">
            Проекты
            <button className="link-btn" onClick={() => set({ hidden: st.hidden.length ? [] : projects.map((p) => p.id) })}>
              {st.hidden.length ? 'все' : 'скрыть все'}
            </button>
          </div>
          <div className="gp-projects">
            {projects.map((p) => (
              <label key={p.id} className="check">
                <input type="checkbox" checked={!st.hidden.includes(p.id)} onChange={(e) => set({ hidden: e.target.checked ? st.hidden.filter((x) => x !== p.id) : [...st.hidden, p.id] })} />
                <span className="dot" style={{ background: p.color }} />
                <span className="ellipsis">{p.title}</span>
                <span className="muted small">{p.count}</span>
              </label>
            ))}
          </div>
          <div className="muted small gp-stats">
            {data.nodes.length} узлов · {data.links.length} связей
          </div>
        </div>
      )}
      {!data.nodes.length && <div className="graph-empty empty">{mode === 'local' && !localCenter ? 'Откройте заметку или выберите центр карты.' : 'Нет узлов для отображения. Проверьте фильтры.'}</div>}
    </div>
  )
}
