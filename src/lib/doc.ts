/** Helpers over TipTap JSON documents. */
export interface PMNode {
  type: string
  text?: string
  attrs?: Record<string, any>
  marks?: { type: string; attrs?: Record<string, any> }[]
  content?: PMNode[]
}

export const NOTE_PREFIX = 'note:'
export const emptyDoc = (): PMNode => ({ type: 'doc', content: [{ type: 'paragraph' }] })

const BLOCKS = new Set(['paragraph', 'heading', 'listItem', 'taskItem', 'codeBlock', 'blockquote', 'tableCell', 'tableHeader', 'detailsSummary'])

export function extractFromDoc(doc: PMNode | undefined) {
  const parts: string[] = []
  const links = new Set<string>()
  const headings: string[] = []
  const walk = (n: PMNode) => {
    if (n.type === 'text') {
      parts.push(n.text ?? '')
      for (const m of n.marks ?? []) {
        const href = m.type === 'link' ? String(m.attrs?.href ?? '') : ''
        if (href.startsWith(NOTE_PREFIX)) links.add(href.slice(NOTE_PREFIX.length))
      }
    } else if (n.type === 'noteRef') {
      if (n.attrs?.id) links.add(n.attrs.id)
      parts.push(n.attrs?.title ?? '')
    }
    n.content?.forEach(walk)
    if (n.type === 'heading') headings.push(plain(n))
    if (BLOCKS.has(n.type)) parts.push('\n')
  }
  if (doc) walk(doc)
  return { text: parts.join('').replace(/\n{2,}/g, '\n').trim(), links: [...links], headings }
}

export function plain(n: PMNode): string {
  if (n.type === 'text') return n.text ?? ''
  if (n.type === 'noteRef') return n.attrs?.title ?? ''
  return (n.content ?? []).map(plain).join('')
}

/** Deep-map a document; used to refresh noteRef titles and to rewrite ids on duplicate/import. */
export function mapDoc(n: PMNode, fn: (n: PMNode) => PMNode): PMNode {
  const out = fn({ ...n })
  if (out.content) out.content = out.content.map((c) => mapDoc(c, fn))
  return out
}
