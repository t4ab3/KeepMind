import type { KNode } from '../types'

export type Nodes = Record<string, KNode>

let cacheNodes: Nodes | null = null
let cacheMap = new Map<string | null, KNode[]>()

/** Live (not trashed) children per parent, sorted by manual order. Memoized on the nodes object. */
export function childrenMap(nodes: Nodes): Map<string | null, KNode[]> {
  if (nodes === cacheNodes) return cacheMap
  const map = new Map<string | null, KNode[]>()
  for (const n of Object.values(nodes)) {
    if (n.deletedAt) continue
    const p = n.parentId && nodes[n.parentId] && !nodes[n.parentId].deletedAt ? n.parentId : null
    let arr = map.get(p)
    if (!arr) map.set(p, (arr = []))
    arr.push(n)
  }
  for (const arr of map.values()) arr.sort((a, b) => a.order - b.order)
  cacheNodes = nodes
  cacheMap = map
  return map
}

const NONE: KNode[] = []
// Returns stable arrays so it can be used directly as a store selector.
export const childrenOf = (nodes: Nodes, id: string | null) => childrenMap(nodes).get(id) ?? NONE

export function ancestors(nodes: Nodes, id: string): KNode[] {
  const out: KNode[] = []
  const seen = new Set<string>()
  let cur = nodes[id]?.parentId
  while (cur && nodes[cur] && !seen.has(cur)) {
    seen.add(cur)
    out.unshift(nodes[cur])
    cur = nodes[cur].parentId
  }
  return out
}

/** All ids in the subtree including the root, trashed ones included. */
export function subtreeIds(nodes: Nodes, id: string): string[] {
  const byParent = new Map<string, string[]>()
  for (const n of Object.values(nodes)) {
    if (!n.parentId) continue
    let a = byParent.get(n.parentId)
    if (!a) byParent.set(n.parentId, (a = []))
    a.push(n.id)
  }
  const out: string[] = []
  const stack = [id]
  while (stack.length) {
    const cur = stack.pop()!
    out.push(cur)
    stack.push(...(byParent.get(cur) ?? []))
  }
  return out
}

export const isInside = (nodes: Nodes, id: string, maybeAncestor: string) =>
  id === maybeAncestor || ancestors(nodes, id).some((a) => a.id === maybeAncestor)

export const pathString = (nodes: Nodes, id: string) =>
  ancestors(nodes, id)
    .map((a) => a.title || 'Без названия')
    .join(' / ')

export const rootOf = (nodes: Nodes, id: string): KNode => ancestors(nodes, id)[0] ?? nodes[id]

export const PALETTE = ['#8b7cf6', '#60a5fa', '#34d399', '#fbbf24', '#f87171', '#f472b6', '#22d3ee', '#a3e635', '#fb923c', '#94a3b8']

function hash(s: string) {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return Math.abs(h)
}

/** Color of an item: its own, else the nearest colored ancestor, else one derived from the top-level project. */
export function colorOf(nodes: Nodes, id: string): string {
  const chain = [...ancestors(nodes, id), nodes[id]].reverse()
  for (const n of chain) if (n?.color) return n.color
  const root = chain[chain.length - 1]
  return PALETTE[hash(root?.id ?? id) % PALETTE.length]
}

export const displayTitle = (n?: KNode) => (n ? n.title.trim() || 'Без названия' : 'Удалённая заметка')
