import Dexie from 'dexie'
import { create } from 'zustand'
import { db } from './db'
import { emptyDoc, extractFromDoc, mapDoc, NOTE_PREFIX, type PMNode } from './lib/doc'
import { ancestors, childrenOf, isInside, subtreeIds, type Nodes } from './lib/tree'
import { toast } from './ui'
import type { Kind, KNode, Target } from './types'

export const uid = () => crypto.randomUUID()

export interface Tab {
  key: string
  target: Target
  back: Target[]
  fwd: Target[]
}

interface State {
  ready: boolean
  nodes: Nodes
  tabs: Tab[]
  activeTab: string
  expanded: Record<string, boolean>
  recent: string[]
  theme: 'dark' | 'light'
  sidebarOpen: boolean
  /** Sidebar shows only «Главная» (plus the open view) instead of every section. */
  navCollapsed: boolean
  renaming: string | null
  /** Node whose title input should grab focus when its page mounts. */
  focusTitle: string | null
  /** Bumped when a document is replaced from outside the editor (version restore). */
  docRev: Record<string, number>
  graphCenter: string | null
}

const UI_KEY = 'keepmind.ui'
const savedUI = (() => {
  try {
    return JSON.parse(localStorage.getItem(UI_KEY) || '{}')
  } catch {
    return {}
  }
})()

const firstTab: Tab = { key: uid(), target: 'view:home', back: [], fwd: [] }

export const useStore = create<State>(() => ({
  ready: false,
  nodes: {},
  tabs: savedUI.tabs?.length ? savedUI.tabs : [firstTab],
  activeTab: savedUI.activeTab ?? firstTab.key,
  expanded: savedUI.expanded ?? {},
  recent: savedUI.recent ?? [],
  theme: savedUI.theme ?? 'dark',
  sidebarOpen: savedUI.sidebarOpen ?? window.innerWidth > 800,
  navCollapsed: savedUI.navCollapsed ?? false,
  renaming: null,
  focusTitle: null,
  docRev: {},
  graphCenter: null,
}))

const get = useStore.getState
const set = useStore.setState

useStore.subscribe((s, p) => {
  if (s.tabs === p.tabs && s.activeTab === p.activeTab && s.expanded === p.expanded && s.recent === p.recent && s.theme === p.theme && s.sidebarOpen === p.sidebarOpen && s.navCollapsed === p.navCollapsed) return
  const { tabs, activeTab, expanded, recent, theme, sidebarOpen, navCollapsed } = s
  localStorage.setItem(UI_KEY, JSON.stringify({ tabs, activeTab, expanded, recent, theme, sidebarOpen, navCollapsed }))
})

const fail = (e: unknown) => {
  console.error(e)
  toast('Ошибка записи в локальную базу: ' + String((e as Error)?.message ?? e))
}

// ---------- loading ----------

export async function loadAll() {
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {})
  let list = await db.nodes.toArray()
  if (!list.length) list = await seed()
  const nodes: Nodes = {}
  for (const n of list) nodes[n.id] = n
  // Drop tabs pointing to nodes that no longer exist.
  const tabs = get().tabs.map((t) => (t.target.startsWith('view:') || nodes[t.target] ? t : { ...t, target: 'view:home' as Target }))
  set({ nodes, ready: true, tabs, activeTab: tabs.some((t) => t.key === get().activeTab) ? get().activeTab : tabs[0].key })
}

async function seed(): Promise<KNode[]> {
  const now = Date.now()
  const base = { tags: [], relations: [], links: [], text: '', headings: [], createdAt: now, updatedAt: now }
  const welcome: KNode = { ...base, id: uid(), kind: 'page', title: 'Добро пожаловать в KeepMind', parentId: null, order: 1, pinned: true }
  const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] })
  const li = (text: string) => ({ type: 'listItem', content: [p(text)] })
  const json: PMNode = {
    type: 'doc',
    content: [
      p('Это ваша личная база знаний. Всё хранится локально в этом браузере и сохраняется автоматически.'),
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Как начать' }] },
      {
        type: 'bulletList',
        content: [
          li('Создавайте папки и заметки кнопками «+» в боковой панели или через правый клик.'),
          li('Перетаскивайте элементы в дереве: выше, ниже или внутрь другого элемента.'),
          li('В редакторе наберите «/» — меню блоков: заголовки, списки, таблицы, код, вложенные страницы.'),
          li('Наберите «[[» — ссылка на другую заметку. Выделите текст — можно связать его с заметкой.'),
          li('Ctrl/Cmd + K — поиск по всей базе. Alt + N — новая заметка.'),
        ],
      },
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Надёжность' }] },
      p('Делайте экспорт или подключите папку резервных копий в Настройках: данные браузера можно случайно стереть вместе с историей.'),
    ],
  }
  const ex = extractFromDoc(json)
  Object.assign(welcome, ex)
  await db.nodes.put(welcome)
  await db.docs.put({ id: welcome.id, json })
  return [welcome]
}

// ---------- node mutations ----------

function putNodes(list: KNode[]) {
  set((s) => {
    const nodes = { ...s.nodes }
    for (const n of list) nodes[n.id] = n
    return { nodes }
  })
  track(db.nodes.bulkPut(list).catch(fail))
}

export function updateNode(id: string, patch: Partial<KNode>, touch = true) {
  const n = get().nodes[id]
  if (!n) return
  putNodes([{ ...n, ...patch, ...(touch ? { updatedAt: Date.now() } : {}) }])
}

export function setExpanded(id: string, open: boolean) {
  set((s) => ({ expanded: { ...s.expanded, [id]: open } }))
}

export function createNode(kind: Kind, parentId: string | null, opts: { title?: string; open?: boolean; newTab?: boolean; json?: PMNode } = {}) {
  const { nodes } = get()
  const sibs = childrenOf(nodes, parentId)
  const now = Date.now()
  const n: KNode = {
    id: uid(),
    kind,
    title: opts.title ?? '',
    parentId,
    order: (sibs[sibs.length - 1]?.order ?? 0) + 1,
    tags: [],
    relations: [],
    links: [],
    text: '',
    headings: [],
    createdAt: now,
    updatedAt: now,
  }
  if (kind === 'page') {
    const json = opts.json ?? emptyDoc()
    Object.assign(n, extractFromDoc(json))
    docCache.set(n.id, json)
    db.docs.put({ id: n.id, json }).catch(fail)
  }
  putNodes([n])
  if (parentId) setExpanded(parentId, true)
  if (opts.open !== false) {
    openTarget(n.id, opts.newTab)
    if (!opts.title) set({ focusTitle: n.id })
  }
  return n
}

export type DropPos = 'before' | 'after' | 'inside'

export function moveNode(dragId: string, targetId: string | null, pos: DropPos) {
  const { nodes } = get()
  if (targetId && isInside(nodes, targetId, dragId)) {
    toast('Нельзя переместить элемент внутрь самого себя')
    return
  }
  let parentId: string | null
  let order: number
  if (!targetId || pos === 'inside') {
    parentId = targetId
    const sibs = childrenOf(nodes, parentId).filter((n) => n.id !== dragId)
    order = (sibs[sibs.length - 1]?.order ?? 0) + 1
    if (targetId) setExpanded(targetId, true)
  } else {
    const target = nodes[targetId]
    parentId = target.parentId
    const sibs = childrenOf(nodes, parentId).filter((n) => n.id !== dragId)
    const i = sibs.findIndex((n) => n.id === targetId)
    const other = pos === 'before' ? sibs[i - 1] : sibs[i + 1]
    order = other ? (target.order + other.order) / 2 : target.order + (pos === 'before' ? -1 : 1)
  }
  updateNode(dragId, { parentId, order })
}

// deletedAt identifies one delete action, so it must be unique even for two deletes in the same millisecond
let lastTrashTs = 0

export function trashNode(id: string) {
  const { nodes } = get()
  if (!nodes[id]) return
  const ts = (lastTrashTs = Math.max(Date.now(), lastTrashTs + 1))
  const ids = subtreeIds(nodes, id).filter((x) => !nodes[x].deletedAt)
  putNodes(ids.map((x) => ({ ...nodes[x], deletedAt: ts, trashRoot: x === id })))
  const gone = new Set(ids)
  set((s) => ({ tabs: s.tabs.map((t) => (gone.has(t.target) ? { ...t, target: (nodes[id].parentId && !gone.has(nodes[id].parentId!) ? nodes[id].parentId : 'view:home') as Target } : t)) }))
  toast(`«${nodes[id].title || 'Без названия'}» перемещено в корзину`, { label: 'Отменить', run: () => restoreNode(id) })
}

export function restoreNode(id: string) {
  const { nodes } = get()
  const root = nodes[id]
  if (!root?.deletedAt) return
  const ts = root.deletedAt
  const ids = subtreeIds(nodes, id).filter((x) => nodes[x].deletedAt === ts)
  const parentOk = root.parentId && nodes[root.parentId] && !nodes[root.parentId].deletedAt
  putNodes(
    ids.map((x) => {
      const { deletedAt: _d, trashRoot: _t, ...rest } = nodes[x]
      return x === id && !parentOk ? { ...rest, parentId: null } : rest
    }),
  )
}

export async function purgeNode(id: string) {
  const ids = subtreeIds(get().nodes, id)
  set((s) => {
    const nodes = { ...s.nodes }
    for (const x of ids) delete nodes[x]
    return { nodes, recent: s.recent.filter((r) => !ids.includes(r)) }
  })
  ids.forEach((x) => docCache.delete(x))
  await db.transaction('rw', db.nodes, db.docs, db.versions, async () => {
    await db.nodes.bulkDelete(ids)
    await db.docs.bulkDelete(ids)
    await db.versions.where('nodeId').anyOf(ids).delete()
  }).catch(fail)
}

export async function emptyTrash() {
  for (const n of Object.values(get().nodes)) if (n.trashRoot) await purgeNode(n.id)
}

export async function duplicateNode(id: string) {
  const { nodes } = get()
  const src = nodes[id]
  if (!src) return
  const ids = subtreeIds(nodes, id).filter((x) => !nodes[x].deletedAt)
  const map = new Map(ids.map((x) => [x, uid()]))
  const remap = (x: string) => map.get(x) ?? x
  const sibs = childrenOf(nodes, src.parentId)
  const next = sibs[sibs.findIndex((s) => s.id === id) + 1]
  const now = Date.now()
  const copies: KNode[] = []
  for (const x of ids) {
    const n = nodes[x]
    const copy: KNode = { ...n, id: remap(x), parentId: x === id ? n.parentId : remap(n.parentId!), relations: n.relations.map(remap), links: n.links.map(remap), createdAt: now, updatedAt: now, favorite: false, pinned: false }
    if (x === id) {
      copy.title = (n.title || 'Без названия') + ' (копия)'
      copy.order = next ? (n.order + next.order) / 2 : n.order + 1
    }
    copies.push(copy)
    if (n.kind === 'page') {
      const json = remapDocIds((await loadDoc(x)) as PMNode, remap)
      docCache.set(copy.id, json)
      await db.docs.put({ id: copy.id, json })
    }
  }
  putNodes(copies)
  openTarget(remap(id))
}

export function remapDocIds(json: PMNode, remap: (id: string) => string): PMNode {
  return mapDoc(json, (n) => {
    if (n.type === 'noteRef' && n.attrs?.id) n.attrs = { ...n.attrs, id: remap(n.attrs.id) }
    if (n.marks) n.marks = n.marks.map((m) => (m.type === 'link' && String(m.attrs?.href).startsWith(NOTE_PREFIX) ? { ...m, attrs: { ...m.attrs, href: NOTE_PREFIX + remap(String(m.attrs!.href).slice(NOTE_PREFIX.length)) } } : m))
    return n
  })
}

// ---------- documents ----------

/** In-memory copy of every document loaded this session: the editor reads from here, so switching tabs never waits for or races a pending write. */
export const docCache = new Map<string, unknown>()

export async function loadDoc(id: string): Promise<unknown> {
  if (docCache.has(id)) return docCache.get(id)
  const row = await db.docs.get(id)
  const json = row?.json ?? emptyDoc()
  docCache.set(id, json)
  return json
}

const lastVersion = new Map<string, number>()
const VERSION_EVERY = 5 * 60_000
const VERSIONS_KEPT = 50

export async function saveDoc(id: string, json: unknown) {
  const prev = docCache.get(id)
  docCache.set(id, json)
  const ex = extractFromDoc(json as PMNode)
  if (get().nodes[id]) updateNode(id, ex)
  try {
    await track(db.docs.put({ id, json }))
    if (prev) await maybeVersion(id, prev)
  } catch (e) {
    fail(e)
  }
}

/** Keeps the state from before an editing burst, at most one per VERSION_EVERY. */
async function maybeVersion(id: string, json: unknown, force = false) {
  if (!lastVersion.has(id)) {
    const v = await db.versions.where('[nodeId+ts]').between([id, Dexie.minKey], [id, Dexie.maxKey]).last()
    lastVersion.set(id, v?.ts ?? 0)
  }
  const now = Date.now()
  if (!force && now - lastVersion.get(id)! < VERSION_EVERY) return
  lastVersion.set(id, now)
  await db.versions.add({ nodeId: id, ts: now, title: get().nodes[id]?.title ?? '', json })
  const keys = await db.versions.where('[nodeId+ts]').between([id, Dexie.minKey], [id, Dexie.maxKey]).primaryKeys()
  if (keys.length > VERSIONS_KEPT) await db.versions.bulkDelete(keys.slice(0, keys.length - VERSIONS_KEPT))
}

/** Replaces a document from outside the editor; the previous state goes to history first. */
export async function replaceDoc(id: string, json: unknown, message: string) {
  flushAll() // an open editor must write its pending edits before they become the "previous" version
  const cur = await loadDoc(id)
  await maybeVersion(id, cur, true)
  await saveDoc(id, json)
  set((s) => ({ docRev: { ...s.docRev, [id]: (s.docRev[id] ?? 0) + 1 } }))
  toast(message)
}

export const restoreVersion = (id: string, json: unknown) => replaceDoc(id, json, 'Версия восстановлена. Предыдущее состояние сохранено в истории.')

/** Editors register a flush so content is written before the page is hidden or closed. */
export const flushers = new Set<() => void>()
const flushAll = () => flushers.forEach((f) => f())

/** In-flight IndexedDB writes, so the desktop app can wait for them before closing the window. */
const pendingWrites = new Set<Promise<unknown>>()
function track<T>(p: Promise<T>): Promise<T> {
  pendingWrites.add(p)
  p.finally(() => pendingWrites.delete(p)).catch(() => {})
  return p
}
;(window as unknown as { __kmFlush: () => Promise<unknown> }).__kmFlush = async () => {
  flushAll()
  await Promise.allSettled([...pendingWrites])
}
window.addEventListener('pagehide', flushAll)
document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flushAll())

// ---------- tabs & navigation ----------

export const activeTab = (s = get()) => s.tabs.find((t) => t.key === s.activeTab) ?? s.tabs[0]

export function openTarget(target: Target, newTab = false) {
  const s = get()
  const node = s.nodes[target]
  const patch: Partial<State> = {}
  if (node) {
    patch.recent = [target, ...s.recent.filter((r) => r !== target)].slice(0, 40)
    const exp = { ...s.expanded }
    for (const a of ancestors(s.nodes, target)) exp[a.id] = true
    patch.expanded = exp
  }
  const cur = activeTab(s)
  if (newTab || !cur) {
    const t: Tab = { key: uid(), target, back: [], fwd: [] }
    patch.tabs = [...s.tabs, t]
    patch.activeTab = t.key
  } else if (cur.target !== target) {
    patch.tabs = s.tabs.map((t) => (t.key === cur.key ? { ...t, target, back: [...t.back, t.target].slice(-50), fwd: [] } : t))
  }
  if (window.innerWidth <= 800) patch.sidebarOpen = false
  set(patch)
}

export function navigate(dir: 'back' | 'fwd') {
  const cur = activeTab()
  const from = dir === 'back' ? cur.back : cur.fwd
  const valid = from.filter((t) => t.startsWith('view:') || (get().nodes[t] && !get().nodes[t].deletedAt))
  if (!valid.length) return
  const target = valid[valid.length - 1]
  const rest = valid.slice(0, -1)
  set((s) => ({
    tabs: s.tabs.map((t) =>
      t.key === cur.key ? (dir === 'back' ? { ...t, target, back: rest, fwd: [...t.fwd, t.target] } : { ...t, target, fwd: rest, back: [...t.back, t.target] }) : t,
    ),
  }))
}

export function closeTab(key: string) {
  const { tabs, activeTab: act } = get()
  const i = tabs.findIndex((t) => t.key === key)
  const rest = tabs.filter((t) => t.key !== key)
  if (!rest.length) rest.push({ key: uid(), target: 'view:home', back: [], fwd: [] })
  set({ tabs: rest, activeTab: act === key ? rest[Math.min(i, rest.length - 1)].key : act })
}

export function cycleTab(step: number) {
  const { tabs, activeTab: act } = get()
  const i = tabs.findIndex((t) => t.key === act)
  set({ activeTab: tabs[(i + step + tabs.length) % tabs.length].key })
}

/** Where "new note" should go given what the user is looking at. */
export function contextParent(): string | null {
  const s = get()
  const n = s.nodes[activeTab(s).target]
  if (!n) return null
  return n.kind === 'folder' ? n.id : n.parentId
}
