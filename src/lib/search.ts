import type { KNode } from '../types'
import { pathString, type Nodes } from './tree'

export interface Hit {
  node: KNode
  score: number
  snippet?: string
}

const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е')

/**
 * Plain in-memory scoring over titles, tags, headings, path and body text.
 * shortcut: linear scan per keystroke; fine for tens of thousands of notes, switch to an inverted index (e.g. MiniSearch) beyond that.
 */
export function search(nodes: Nodes, query: string, opts: { limit?: number; kinds?: KNode['kind'][] } = {}): Hit[] {
  const raw = query.trim()
  const tagOnly = raw.startsWith('#') ? norm(raw.slice(1)) : null
  const terms = norm(tagOnly === null ? raw : '').split(/\s+/).filter(Boolean)
  const hits: Hit[] = []
  for (const n of Object.values(nodes)) {
    if (n.deletedAt || (opts.kinds && !opts.kinds.includes(n.kind))) continue
    if (tagOnly !== null) {
      if (n.tags.some((t) => norm(t).startsWith(tagOnly))) hits.push({ node: n, score: n.updatedAt / 1e13 })
      continue
    }
    if (!terms.length) {
      hits.push({ node: n, score: n.updatedAt / 1e13 })
      continue
    }
    const title = norm(n.title)
    const text = norm(n.text)
    const heads = norm(n.headings.join(' '))
    const tags = norm(n.tags.join(' '))
    const path = norm(pathString(nodes, n.id))
    let score = 0
    let snippetAt = -1
    let ok = true
    for (const t of terms) {
      let s = 0
      if (title === t) s += 20
      else if (title.startsWith(t)) s += 12
      else if (title.includes(t)) s += 8
      if (tags.includes(t)) s += 5
      if (heads.includes(t)) s += 3
      if (path.includes(t)) s += 1
      const at = text.indexOf(t)
      if (at >= 0) {
        s += 1
        if (snippetAt < 0) snippetAt = at
      }
      if (!s) {
        ok = false
        break
      }
      score += s
    }
    if (!ok) continue
    let snippet: string | undefined
    if (snippetAt >= 0 && !title.includes(terms[0])) {
      const start = Math.max(0, snippetAt - 40)
      snippet = (start ? '…' : '') + n.text.slice(start, snippetAt + 80).replace(/\n/g, ' ') + '…'
    }
    hits.push({ node: n, score: score + n.updatedAt / 1e13, snippet })
  }
  hits.sort((a, b) => b.score - a.score)
  return hits.slice(0, opts.limit ?? 50)
}

export function allTags(nodes: Nodes): [string, number][] {
  const m = new Map<string, number>()
  for (const n of Object.values(nodes)) if (!n.deletedAt) for (const t of n.tags) m.set(t, (m.get(t) ?? 0) + 1)
  return [...m].sort((a, b) => b[1] - a[1])
}
