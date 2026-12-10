/**
 * Automation API used by the desktop app's local server (and so by Claude Code's `km` command).
 * Notes are addressed by title path: "Разработка/KeepMind/Журнал изменений".
 */
import { createNode, loadDoc, replaceDoc, updateNode, useStore } from '../store'
import { ancestors, childrenOf, displayTitle } from './tree'
import { search as searchNodes } from './search'
import { docToMarkdown, markdownToDoc } from './markdown'
import { vaultPaths } from './io'
import type { PMNode } from './doc'
import type { KNode } from '../types'

const nodes = () => useStore.getState().nodes
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
const fullPath = (n: KNode) => [...ancestors(nodes(), n.id), n].map(displayTitle).join('/')
const info = (n: KNode) => ({ id: n.id, kind: n.kind, path: fullPath(n), tags: n.tags, updatedAt: new Date(n.updatedAt).toISOString() })

export function splitPath(path: string): string[] {
  const parts = path.split('/').map((s) => s.trim()).filter(Boolean)
  if (!parts.length) throw new Error('Пустой путь')
  return parts
}

function find(path: string): KNode | null {
  let parent: string | null = null
  let cur: KNode | null = null
  for (const seg of splitPath(path)) {
    cur = childrenOf(nodes(), parent).find((c) => same(c.title, seg)) ?? null
    if (!cur) return null
    parent = cur.id
  }
  return cur
}

/** Wiki links from Claude's Markdown resolve by full path, then by title anywhere. */
function resolveLink(target: string) {
  const t = target.replace(/#.*$/, '').trim()
  const hit = (t.includes('/') && find(t)) || Object.values(nodes()).find((n) => !n.deletedAt && same(n.title, t.split('/').pop()!))
  return hit ? { id: hit.id, title: hit.title } : null
}

export const api = {
  ping: () => (useStore.getState().ready ? 'ok' : 'loading'),

  tree: (prefix?: string) => {
    const root = prefix ? find(prefix) : null
    if (prefix && !root) throw new Error(`Не найдено: ${prefix}`)
    const out: ReturnType<typeof info>[] = []
    const walk = (parent: string | null) =>
      childrenOf(nodes(), parent).forEach((n) => {
        out.push(info(n))
        walk(n.id)
      })
    walk(root?.id ?? null)
    return out
  },

  search: (query: string) => searchNodes(nodes(), query, { limit: 20 }).map((h) => ({ ...info(h.node), snippet: h.snippet })),

  read: async (path: string) => {
    const n = find(path)
    if (!n) throw new Error(`Не найдено: ${path}`)
    if (n.kind === 'folder') return { ...info(n), children: childrenOf(nodes(), n.id).map(info) }
    const { file, dir } = vaultPaths(nodes())
    const target = (id: string) => (file.has(id) ? { path: file.get(id)!.replace(/\.md$/, ''), title: nodes()[id].title } : dir.has(id) ? { path: dir.get(id)!, title: nodes()[id].title } : null)
    return { ...info(n), markdown: docToMarkdown((await loadDoc(n.id)) as PMNode, target) }
  },

  /** Creates missing folders along the path and the page itself; replaces or appends its content. */
  write: async ({ path, markdown, mode = 'replace', tags = [] }: { path: string; markdown: string; mode?: 'replace' | 'append'; tags?: string[] }) => {
    const parts = splitPath(path)
    let parent: string | null = null
    let created = false
    let page: KNode | null = null
    parts.forEach((seg, i) => {
      const last = i === parts.length - 1
      let n = childrenOf(nodes(), parent).find((c) => same(c.title, seg))
      if (!n) {
        n = createNode(last ? 'page' : 'folder', parent, { title: seg, open: false })
        created ||= last
      }
      if (last) page = n
      parent = n.id
    })
    const p = page as unknown as KNode
    if (p.kind !== 'page') throw new Error(`«${path}» — это папка, а не заметка`)
    const incoming = markdownToDoc(markdown, resolveLink)
    let json = incoming
    if (mode === 'append' && !created) {
      const cur = (await loadDoc(p.id)) as PMNode
      json = { ...cur, content: [...(cur.content ?? []), ...(incoming.content ?? [])] }
    }
    await replaceDoc(p.id, json, `Claude ${created ? 'создал' : 'обновил'} «${displayTitle(p)}»`)
    const newTags = tags.map((t) => t.trim().replace(/^#/, '')).filter((t) => t && !p.tags.includes(t))
    if (newTags.length) updateNode(p.id, { tags: [...nodes()[p.id].tags, ...newTags] })
    return { ...info(nodes()[p.id]), created }
  },
}

;(window as unknown as { __kmApi: typeof api }).__kmApi = api
