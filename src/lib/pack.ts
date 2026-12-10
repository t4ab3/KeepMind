import { hierarchy, pack } from 'd3-hierarchy'
import type { KNode } from '../types'
import { colorOf, displayTitle } from './tree'

/** A folder (or a page with subpages) drawn as a circle around its contents. */
export interface Bubble {
  id: string
  title: string
  color: string
  folder: boolean
  depth: number
  x: number
  y: number
  r: number
}
interface PackItem {
  id: string
  self?: boolean
  children?: PackItem[]
}

/**
 * Nested-circle layout: every folder becomes a circle around its pages and subfolders (circle
 * packing), pages are points inside. Returns page positions, the circles, and "tree" lines that
 * join the pages of one folder in a ring and each page to its subpages.
 */
export function packLayout(nodes: Record<string, KNode>, pages: string[]) {
  const kids = new Map<string | null, string[]>()
  const inTree = new Set<string>()
  const addUp = (nid: string) => {
    while (!inTree.has(nid)) {
      inTree.add(nid)
      const p = nodes[nid].parentId
      const parent = p && nodes[p] && !nodes[p].deletedAt ? p : null
      kids.set(parent, [...(kids.get(parent) ?? []), nid])
      if (!parent) break
      nid = parent
    }
  }
  pages.forEach(addUp)
  const isPage = new Set(pages)
  const order = (a: string, b: string) => nodes[a].order - nodes[b].order
  const build = (nid: string): PackItem => {
    const ch = (kids.get(nid) ?? []).sort(order).map(build)
    if (nodes[nid].kind === 'page') return ch.length ? { id: nid, children: [{ id: nid, self: true }, ...ch] } : { id: nid, self: true }
    return { id: nid, children: ch }
  }
  const root: PackItem = { id: '', children: (kids.get(null) ?? []).sort(order).map(build) }
  const h = hierarchy(root).count()
  pack<PackItem>()
    .radius(() => 22)
    .padding((d) => (!d.data.id ? 60 : d.data.self || nodes[d.data.id].kind === 'page' ? 14 : 30))(h)

  const pos = new Map<string, { x: number; y: number; dx: number; dy: number }>()
  const bubbles: Bubble[] = []
  const tree: [string, string][] = []
  const pageOf = (d: { data: PackItem }) => d.data.id
  // dx, dy: direction from the enclosing circle's centre, so labels can point outward
  for (const d of h.leaves()) {
    const p = d.parent?.data.id ? d.parent : null
    const [dx, dy] = p ? [d.x! - p.x!, d.y! - p.y!] : [0, 1]
    const len = Math.hypot(dx, dy) || 1
    pos.set(d.data.id, { x: d.x!, y: d.y!, dx: len > 1 ? dx / len : 0, dy: len > 1 ? dy / len : 1 })
  }
  for (const d of h.descendants()) {
    if (!d.data.id || !d.children) continue
    const c = d as typeof d & { x: number; y: number; r: number }
    const n = nodes[d.data.id]
    bubbles.push({ id: n.id, title: displayTitle(n), color: colorOf(nodes, n.id), folder: n.kind === 'folder', depth: d.depth, x: c.x, y: c.y, r: c.r })
    // ring order goes around the circle, so the lines never cross
    const angle = (x: string) => Math.atan2(pos.get(x)!.y - c.y, pos.get(x)!.x - c.x)
    const direct = d.children
      .filter((k) => !k.children)
      .map(pageOf)
      .filter((x) => isPage.has(x))
      .sort((p, q) => angle(p) - angle(q))
    if (n.kind === 'page') direct.filter((x) => x !== n.id).forEach((x) => tree.push([n.id, x]))
    else if (direct.length === 2) tree.push([direct[0], direct[1]])
    else if (direct.length > 2) direct.forEach((x, i) => tree.push([x, direct[(i + 1) % direct.length]]))
  }
  return { pos, bubbles, tree }
}
