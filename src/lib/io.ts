import JSZip from 'jszip'
import { db, kvGet, kvSet } from '../db'
import { docCache, loadAll, loadDoc, uid, useStore } from '../store'
import { toast } from '../ui'
import { childrenOf, type Nodes } from './tree'
import { emptyDoc, extractFromDoc, type PMNode } from './doc'
import { docToMarkdown, markdownToDoc, splitFrontmatter } from './markdown'
import type { KNode, Snapshot } from '../types'

export function download(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}

const stamp = () => new Date().toISOString().slice(0, 16).replace('T', '_').replace(':', '-')

// ---------- JSON snapshots ----------

export async function makeSnapshot(): Promise<Snapshot> {
  const [nodes, docs] = await Promise.all([db.nodes.toArray(), db.docs.toArray()])
  return { app: 'keepmind', format: 1, createdAt: Date.now(), nodes, docs }
}

export async function exportJSON() {
  const snap = await makeSnapshot()
  download(new Blob([JSON.stringify(snap)], { type: 'application/json' }), `keepmind-backup-${stamp()}.json`)
}

export function parseSnapshot(text: string): Snapshot {
  const s = JSON.parse(text)
  if (s?.app !== 'keepmind' || !Array.isArray(s.nodes) || !Array.isArray(s.docs)) throw new Error('Это не файл резервной копии KeepMind')
  for (const n of s.nodes) if (typeof n?.id !== 'string' || (n.kind !== 'page' && n.kind !== 'folder')) throw new Error('Повреждённая запись в копии')
  return s
}

/** Replaces all data with the snapshot. The current state is backed up first, so nothing is lost. */
export async function restoreSnapshot(s: Snapshot) {
  await createBackup('перед восстановлением')
  await db.transaction('rw', db.nodes, db.docs, async () => {
    await db.nodes.clear()
    await db.docs.clear()
    await db.nodes.bulkPut(s.nodes.map((n) => ({ tags: [], relations: [], links: [], text: "", headings: [], ...(n as Partial<KNode>) }) as KNode))
    await db.docs.bulkPut(s.docs)
  })
  docCache.clear()
  await loadAll()
  toast(`Восстановлено: ${s.nodes.length} элементов`)
}

// ---------- automatic backups ----------

const BACKUPS_KEPT = 30

export async function createBackup(reason: string) {
  const data = await makeSnapshot()
  await db.backups.add({ ts: data.createdAt, reason, data })
  const keys = await db.backups.orderBy('ts').primaryKeys()
  if (keys.length > BACKUPS_KEPT) await db.backups.bulkDelete(keys.slice(0, keys.length - BACKUPS_KEPT))
  await writeToBackupDir(data).catch(() => {})
  await kvSet('lastBackup', data.createdAt)
}

/** Snapshot every 30 minutes while there are changes newer than the last backup. */
export function startAutoBackup() {
  const tick = async () => {
    const last = (await kvGet<number>('lastBackup')) ?? 0
    const changed = Object.values(useStore.getState().nodes).some((n) => n.updatedAt > last)
    if (changed) await createBackup('автоматически').catch((e) => console.error('backup failed', e))
  }
  setTimeout(tick, 15_000)
  setInterval(tick, 30 * 60_000)
}

// Backup folder on disk (File System Access API, Chromium browsers).
type DirHandle = FileSystemDirectoryHandle & { queryPermission(o: object): Promise<string>; requestPermission(o: object): Promise<string> }
export const backupDirSupported = 'showDirectoryPicker' in window

export async function chooseBackupDir() {
  const dir = (await (window as unknown as { showDirectoryPicker(o: object): Promise<DirHandle> }).showDirectoryPicker({ mode: 'readwrite' })) as DirHandle
  await kvSet('backupDir', dir)
  await createBackup('папка подключена')
  return dir.name
}

export async function backupDirState(): Promise<{ name: string; permission: string } | null> {
  const dir = await kvGet<DirHandle>('backupDir')
  if (!dir) return null
  return { name: dir.name, permission: await dir.queryPermission({ mode: 'readwrite' }) }
}

export async function regrantBackupDir() {
  const dir = await kvGet<DirHandle>('backupDir')
  if (dir && (await dir.requestPermission({ mode: 'readwrite' })) === 'granted') await createBackup('доступ к папке восстановлен')
}

export const forgetBackupDir = () => db.kv.delete('backupDir')

async function writeToBackupDir(data: Snapshot) {
  const dir = await kvGet<DirHandle>('backupDir')
  if (!dir || (await dir.queryPermission({ mode: 'readwrite' })) !== 'granted') return
  // one file per day: today's file is overwritten, earlier days are kept
  const file = await dir.getFileHandle(`keepmind-${new Date().toISOString().slice(0, 10)}.json`, { create: true })
  const w = await file.createWritable()
  await w.write(JSON.stringify(data))
  await w.close()
}

// ---------- Markdown export ----------

const safeName = (s: string) => {
  const name = (s.trim() || 'Без названия').replace(/[\\/:*?"<>|#^[\]]/g, '-').slice(0, 120)
  return /^\.+$/.test(name) ? '-' : name // "." and ".." would become path segments in the zip
}

/** Vault-relative paths: folders and pages with children become directories; a page with children is stored as Dir/Dir.md. */
export function vaultPaths(nodes: Nodes) {
  const dir = new Map<string, string>()
  const file = new Map<string, string>()
  const walk = (parentId: string | null, base: string) => {
    const used = new Set<string>()
    for (const n of childrenOf(nodes, parentId)) {
      let name = safeName(n.title)
      for (let i = 2; used.has(name.toLowerCase()); i++) name = `${safeName(n.title)} (${i})`
      used.add(name.toLowerCase())
      const path = base ? `${base}/${name}` : name
      const hasKids = childrenOf(nodes, n.id).length > 0
      if (n.kind === 'folder' || hasKids) dir.set(n.id, path)
      if (n.kind === 'page') file.set(n.id, hasKids ? `${path}/${name}.md` : `${path}.md`)
      if (dir.has(n.id)) walk(n.id, path)
    }
  }
  walk(null, '')
  return { dir, file }
}

export async function exportMarkdownZip() {
  const nodes = useStore.getState().nodes
  const { dir, file } = vaultPaths(nodes)
  const zip = new JSZip()
  for (const d of dir.values()) zip.folder(d)
  let att = 0
  const linkTarget = (id: string) => (file.has(id) ? { path: file.get(id)!.replace(/\.md$/, ''), title: nodes[id].title } : dir.has(id) ? { path: dir.get(id)!, title: nodes[id].title } : null)
  for (const [id, path] of file) {
    const n = nodes[id]
    let md = docToMarkdown((await loadDoc(id)) as PMNode, linkTarget)
    const up = '../'.repeat(path.split('/').length - 1)
    // embedded files → attachments/
    md = md.replace(/(!?)\[([^\]]*)\]\((data:([^;,]+)[^)]*)\)/g, (_all, bang: string, text: string, url: string, mime: string) => {
      const ext = mime.split('/')[1]?.replace(/[^a-z0-9]/gi, '').slice(0, 5) || 'bin'
      const name = `attachments/file-${++att}.${ext}`
      zip.file(name, url.split(',')[1], { base64: url.includes(';base64,') })
      return `${bang}[${text}](${encodeURI(up + name)})`
    })
    const front = n.tags.length ? `---\ntags: [${n.tags.join(', ')}]\n---\n\n` : ''
    zip.file(path, front + md)
  }
  const blob = await zip.generateAsync({ type: 'blob' })
  download(blob, `keepmind-markdown-${stamp()}.zip`)
}

// ---------- Markdown import ----------

/**
 * Imports .md files (with their relative paths, e.g. from a folder picker or a zip) under `parentId`.
 * Directories become folders; "Dir/Dir.md" becomes a page that holds the directory's content (round-trips our own export).
 */
export async function importMarkdown(entries: { path: string; file: Blob }[], parentId: string | null) {
  const mdFiles = entries.filter((e) => /\.(md|markdown|txt)$/i.test(e.path))
  if (!mdFiles.length) throw new Error('Не найдено ни одного .md файла')
  const assets = new Map(entries.filter((e) => !mdFiles.includes(e)).map((e) => [e.path, e.file]))
  const mdSet = new Set(mdFiles.map((e) => e.path))
  const now = Date.now()
  const created: KNode[] = []
  const byPath = new Map<string, KNode>()
  const order = new Map<string | null, number>()
  const mk = (kind: KNode['kind'], title: string, parent: string | null): KNode => {
    const o = (order.get(parent) ?? (parent === parentId ? (childrenOf(useStore.getState().nodes, parentId).at(-1)?.order ?? 0) : 0)) + 1
    order.set(parent, o)
    const n: KNode = { id: uid(), kind, title, parentId: parent, order: o, tags: [], relations: [], links: [], text: '', headings: [], createdAt: now, updatedAt: now }
    created.push(n)
    return n
  }
  const base = (p: string) => p.split('/').pop()!.replace(/\.(md|markdown|txt)$/i, '')
  const ensureDir = (path: string): string | null => {
    if (!path) return parentId
    if (byPath.has(path)) return byPath.get(path)!.id
    const parent = ensureDir(path.split('/').slice(0, -1).join('/'))
    const name = path.split('/').pop()!
    const folderNote = [...mdSet].find((p) => p === `${path}/${name}.md`)
    const n = mk(folderNote ? 'page' : 'folder', name, parent)
    byPath.set(path, n)
    if (folderNote) byPath.set(folderNote, n)
    return n.id
  }
  const sorted = [...mdFiles].sort((a, b) => a.path.localeCompare(b.path))
  for (const e of sorted) {
    if (byPath.has(e.path)) continue
    const parent = ensureDir(e.path.split('/').slice(0, -1).join('/'))
    if (byPath.has(e.path)) continue // became a folder note while ensuring its directory
    byPath.set(e.path, mk('page', base(e.path), parent))
  }
  // [[link]] resolution: by import path, then by title among imported, then among existing notes
  const existing = Object.values(useStore.getState().nodes).filter((n) => !n.deletedAt)
  const resolve = (target: string) => {
    const t = target.replace(/#.*$/, '').replace(/\.md$/i, '').trim()
    const hit =
      byPath.get(t + '.md') ??
      byPath.get(t) ??
      [...byPath.entries()].find(([p]) => p.endsWith('/' + t + '.md') || p.endsWith('/' + t))?.[1] ??
      created.find((n) => n.title.toLowerCase() === t.split('/').pop()!.toLowerCase()) ??
      existing.find((n) => n.title.toLowerCase() === t.split('/').pop()!.toLowerCase())
    return hit ? { id: hit.id, title: hit.title } : null
  }
  const docs: { id: string; json: PMNode }[] = []
  for (const e of sorted) {
    const n = byPath.get(e.path)!
    const { tags, body } = splitFrontmatter(await e.file.text())
    const dirOf = e.path.split('/').slice(0, -1)
    const withAssets = await inlineAssets(body, dirOf, assets)
    const json = markdownToDoc(withAssets, resolve)
    Object.assign(n, extractFromDoc(json), { tags })
    docs.push({ id: n.id, json })
  }
  for (const n of created) if (n.kind === 'page' && !docs.some((d) => d.id === n.id)) docs.push({ id: n.id, json: emptyDoc() })
  await db.transaction('rw', db.nodes, db.docs, async () => {
    await db.nodes.bulkPut(created)
    await db.docs.bulkPut(docs)
  })
  docs.forEach((d) => docCache.set(d.id, d.json))
  useStore.setState((s) => {
    const nodes = { ...s.nodes }
    for (const n of created) nodes[n.id] = n
    return { nodes }
  })
  return created.length
}

async function inlineAssets(md: string, dir: string[], assets: Map<string, Blob>) {
  const refs = [...md.matchAll(/(!?)\[([^\]]*)\]\(([^)\s]+)\)/g)]
  for (const m of refs) {
    const raw = decodeURI(m[3])
    if (/^[a-z]+:/i.test(raw)) continue
    const parts = [...dir]
    for (const seg of raw.split('/')) seg === '..' ? parts.pop() : seg !== '.' && parts.push(seg)
    const blob = assets.get(parts.join('/'))
    if (!blob) continue
    const url = await new Promise<string>((res) => {
      const r = new FileReader()
      r.onload = () => res(String(r.result))
      r.readAsDataURL(blob)
    })
    md = md.replace(m[0], `${m[1]}[${m[2]}](${url})`)
  }
  return md
}

const ZIP_MAX_FILES = 20000
const ZIP_MAX_BYTES = 1024 ** 3

/** Inflates one zip entry, failing as soon as it exceeds `limit` bytes (a zip bomb would otherwise fill memory). */
function readCapped(z: JSZip.JSZipObject, limit: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = []
    let size = 0
    // internalStream exists at runtime but is missing from JSZip's typings
    const stream = (z as unknown as { internalStream(t: 'uint8array'): JSZip.JSZipStreamHelper<Uint8Array> }).internalStream('uint8array')
    stream
      .on('data', (chunk: Uint8Array) => {
        size += chunk.length
        if (size > limit) {
          stream.pause()
          reject(new Error('Архив распаковывается больше чем в 1 ГБ'))
        } else chunks.push(chunk)
      })
      .on('error', reject)
      .on('end', () => resolve(new Blob(chunks as BlobPart[])))
      .resume()
  })
}

export async function entriesFromFiles(files: File[]): Promise<{ path: string; file: Blob }[]> {
  const out: { path: string; file: Blob }[] = []
  for (const f of files) {
    if (/\.zip$/i.test(f.name)) {
      const zip = await JSZip.loadAsync(f)
      const files = Object.values(zip.files).filter((z) => !z.dir && !z.name.startsWith('__MACOSX'))
      if (files.length > ZIP_MAX_FILES) throw new Error(`В архиве больше ${ZIP_MAX_FILES} файлов`)
      let left = ZIP_MAX_BYTES
      for (const z of files) {
        const data = await readCapped(z, left)
        left -= data.size
        const path = z.name.split('/').filter((seg) => seg && seg !== '.' && seg !== '..').join('/')
        if (path) out.push({ path, file: data })
      }
    } else out.push({ path: (f as File & { webkitRelativePath: string }).webkitRelativePath || f.name, file: f })
  }
  return out
}
