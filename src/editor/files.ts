import type { Editor } from '@tiptap/core'
import { toast } from '../ui'

const MAX = 25 * 1024 * 1024

export function pickFile(accept: string): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.multiple = true
    input.onchange = () => resolve([...(input.files ?? [])])
    input.click()
  })
}

const readDataURL = (f: File) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader()
    r.onload = () => res(String(r.result))
    r.onerror = () => rej(r.error)
    r.readAsDataURL(f)
  })

const size = (b: number) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' МБ' : Math.ceil(b / 1024) + ' КБ')

/**
 * Files are embedded in the document as data URLs so a note stays self-contained in backups and exports.
 * shortcut: embedding bloats documents and versions; move attachments to their own table if notes routinely carry large files.
 */
export async function insertFiles(editor: Editor, files: File[], pos?: number) {
  for (const f of files) {
    if (f.size > MAX) {
      toast(`«${f.name}» больше 25 МБ — такие файлы лучше хранить отдельно и вставлять ссылкой`)
      continue
    }
    const url = await readDataURL(f)
    const content = f.type.startsWith('image/')
      ? { type: 'image', attrs: { src: url, alt: f.name } }
      : { type: 'paragraph', content: [{ type: 'text', text: `📎 ${f.name} (${size(f.size)})`, marks: [{ type: 'link', attrs: { href: url, target: null } }] }] }
    const chain = editor.chain().focus()
    ;(pos !== undefined ? chain.insertContentAt(pos, content) : chain.insertContent(content)).run()
  }
}

/** Opens or downloads an embedded data: URL (browsers block navigating to data: URLs directly). */
export async function openDataUrl(url: string, name: string) {
  const blob = await (await fetch(url)).blob()
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}
