import { generateHTML, generateJSON } from '@tiptap/core'
import TurndownService from 'turndown'
import { gfm } from 'turndown-plugin-gfm'
import { marked } from 'marked'
import { baseExtensions } from '../editor/extensions'
import { mapDoc, NOTE_PREFIX, type PMNode } from './doc'

let td: TurndownService | null = null
function turndown() {
  if (td) return td
  td = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-', emDelimiter: '*', hr: '---' })
  td.use(gfm)
  td.keep(['u', 'mark', 'details'] as never)
  td.addRule('taskItem', {
    filter: (n) => n.nodeName === 'LI' && (n as HTMLElement).dataset.type === 'taskItem',
    replacement: (content, n) => {
      const checked = (n as HTMLElement).dataset.checked === 'true'
      const body = content.replace(/^\n+|\n+$/g, '').replace(/\n/g, '\n    ')
      return `- [${checked ? 'x' : ' '}] ${body}\n`
    },
  })
  td.addRule('taskList', {
    filter: (n) => n.nodeName === 'UL' && (n as HTMLElement).dataset.type === 'taskList',
    replacement: (content) => '\n\n' + content.replace(/\n+$/, '') + '\n\n',
  })
  return td
}

/**
 * TipTap JSON → Markdown. Note links become [[target|text]] wiki-links via `linkTarget(id)`
 * (returns the vault path of the note or null when it no longer exists).
 */
export function docToMarkdown(doc: PMNode, linkTarget: (id: string) => { path: string; title: string } | null): string {
  const tokens: string[] = []
  const token = (s: string) => `KMTOKEN${tokens.push(s) - 1}X`
  const prepared = mapDoc(doc, (n) => {
    if (n.type === 'noteRef') {
      const t = linkTarget(n.attrs?.id)
      return { type: 'text', text: t ? token(`[[${t.path}]]`) : n.attrs?.title || '' }
    }
    if (n.type === 'text' && n.marks?.some((m) => m.type === 'link' && String(m.attrs?.href).startsWith(NOTE_PREFIX))) {
      const m = n.marks.find((m) => m.type === 'link')!
      const t = linkTarget(String(m.attrs!.href).slice(NOTE_PREFIX.length))
      const rest = n.marks.filter((x) => x !== m)
      const text = n.text ?? ''
      return { type: 'text', text: t ? token(text === t.title ? `[[${t.path}]]` : `[[${t.path}|${text}]]`) : text, ...(rest.length ? { marks: rest } : {}) }
    }
    // long whitespace runs (e.g. in code blocks) make turndown's trailing-whitespace regex quadratic; hide them in tokens
    if (n.type === 'text' && n.text && /\s{32}/.test(n.text)) return { ...n, text: n.text.replace(/\s{32,}/g, token) }
    return n
  })
  const html = generateHTML(prepared as object, baseExtensions())
  return turndown()
    .turndown(html)
    .replace(/KMTOKEN(\d+)X/g, (_, i) => tokens[Number(i)])
}

/** Markdown → TipTap JSON. `resolveLink(target)` maps a [[target]] to a note id. */
export function markdownToDoc(md: string, resolveLink: (target: string) => { id: string; title: string } | null): PMNode {
  const withLinks = md.replace(/(!?)\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (all, bang, target: string, alias?: string) => {
    if (bang) return all
    const r = resolveLink(target.trim())
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
    if (!r) return alias ?? target
    if (alias && alias !== r.title) return `<a href="note:${r.id}">${esc(alias)}</a>`
    return `<a data-note-ref="${r.id}">${esc(r.title)}</a>`
  })
  const html = marked.parse(withLinks, { async: false, gfm: true }) as string
  const dom = new DOMParser().parseFromString(html, 'text/html')
  // marked renders "- [ ] x" as <li><input type=checkbox> x</li>; TipTap expects data-type attributes.
  dom.querySelectorAll('li > input[type=checkbox]').forEach((input) => {
    const li = input.parentElement!
    li.setAttribute('data-type', 'taskItem')
    li.setAttribute('data-checked', String((input as HTMLInputElement).checked))
    li.parentElement?.setAttribute('data-type', 'taskList')
    input.remove()
  })
  return generateJSON(dom.body.innerHTML, baseExtensions()) as PMNode
}

export function splitFrontmatter(md: string): { tags: string[]; body: string } {
  const m = md.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/)
  if (!m) return { tags: [], body: md }
  const line = m[1].match(/^tags:\s*(.*)$/m)?.[1] ?? ''
  const list = m[1].match(/^tags:\s*\n((?:\s*-\s*.+\n?)+)/m)?.[1]
  const raw = list ? list.split('\n').map((l) => l.replace(/^\s*-\s*/, '')) : line.replace(/^\[|\]$/g, '').split(',')
  return { tags: raw.map((t) => t.trim().replace(/^["'#]|["']$/g, '')).filter(Boolean), body: md.slice(m[0].length) }
}
