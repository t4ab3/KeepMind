import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './db'
import { createNode, docCache, duplicateNode, loadAll, loadDoc, moveNode, purgeNode, restoreNode, saveDoc, trashNode, useStore } from './store'
import { childrenOf, isInside } from './lib/tree'
import { docToMarkdown, markdownToDoc, splitFrontmatter } from './lib/markdown'
import { extractFromDoc, type PMNode } from './lib/doc'
import { search } from './lib/search'
import JSZip from 'jszip'
import { entriesFromFiles, importMarkdown, vaultPaths } from './lib/io'

const titles = (parent: string | null) => childrenOf(useStore.getState().nodes, parent).map((n) => n.title)

beforeEach(async () => {
  await Promise.all([db.nodes.clear(), db.docs.clear(), db.versions.clear()])
  docCache.clear()
  useStore.setState({ nodes: {} })
})

describe('tree operations', () => {
  it('nests without depth limit, reorders, refuses cycles', () => {
    let parent: string | null = null
    const ids: string[] = []
    for (let i = 0; i < 60; i++) ids.push((parent = createNode('folder', parent, { title: 'L' + i, open: false }).id))
    expect(isInside(useStore.getState().nodes, ids[59], ids[0])).toBe(true)
    moveNode(ids[0], ids[30], 'inside') // into own descendant
    expect(useStore.getState().nodes[ids[0]].parentId).toBe(null)

    const a = createNode('page', null, { title: 'A', open: false })
    const b = createNode('page', null, { title: 'B', open: false })
    createNode('page', null, { title: 'C', open: false })
    moveNode(b.id, a.id, 'before')
    expect(titles(null).slice(1)).toEqual(['B', 'A', 'C'])
    moveNode(b.id, a.id, 'inside')
    expect(titles(a.id)).toEqual(['B'])
  })

  it('trash keeps the subtree and restores only what was deleted together', () => {
    const f = createNode('folder', null, { title: 'F', open: false })
    const p = createNode('page', f.id, { title: 'P', open: false })
    const q = createNode('page', p.id, { title: 'Q', open: false })
    trashNode(q.id)
    trashNode(f.id)
    const s = useStore.getState().nodes
    expect(s[f.id].trashRoot && s[p.id].deletedAt && !s[p.id].trashRoot).toBeTruthy()
    restoreNode(f.id)
    expect(useStore.getState().nodes[p.id].deletedAt).toBeUndefined()
    expect(useStore.getState().nodes[q.id].deletedAt).toBeDefined() // deleted earlier on its own
    restoreNode(q.id)
    expect(titles(p.id)).toEqual(['Q'])
  })

  it('restores to root when the parent is gone', async () => {
    const f = createNode('folder', null, { title: 'F', open: false })
    const p = createNode('page', f.id, { title: 'P', open: false })
    trashNode(p.id)
    trashNode(f.id)
    await purgeNode(f.id)
    expect(useStore.getState().nodes[p.id]).toBeUndefined() // purge takes the whole subtree
    const g = createNode('folder', null, { title: 'G', open: false })
    const r = createNode('page', g.id, { title: 'R', open: false })
    trashNode(r.id)
    trashNode(g.id)
    restoreNode(r.id)
    expect(useStore.getState().nodes[r.id].parentId).toBe(null)
  })

  it('duplicates a subtree and remaps internal links', async () => {
    const a = createNode('page', null, { title: 'A', open: false })
    const b = createNode('page', a.id, { title: 'B', open: false })
    await saveDoc(a.id, { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'noteRef', attrs: { id: b.id, title: 'B' } }] }] })
    await duplicateNode(a.id)
    const copy = Object.values(useStore.getState().nodes).find((n) => n.title === 'A (копия)')!
    const copyB = childrenOf(useStore.getState().nodes, copy.id)[0]
    expect(copyB.title).toBe('B')
    expect(copy.links).toEqual([copyB.id])
  })

  it('persists documents and survives a reload', async () => {
    const a = createNode('page', null, { title: 'Persist', open: false })
    await saveDoc(a.id, { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hello world' }] }] })
    await new Promise((r) => setTimeout(r, 20))
    docCache.clear()
    useStore.setState({ nodes: {} })
    await loadAll()
    expect(useStore.getState().nodes[a.id].text).toBe('hello world')
    expect(extractFromDoc((await loadDoc(a.id)) as PMNode).text).toBe('hello world')
  })
})

describe('search', () => {
  it('ranks title over body and supports #tags', () => {
    const a = createNode('page', null, { title: 'Market analysis', open: false })
    const b = createNode('page', null, { title: 'Other', open: false })
    useStore.setState((s) => ({ nodes: { ...s.nodes, [b.id]: { ...s.nodes[b.id], text: 'about market', tags: ['work'] } } }))
    const hits = search(useStore.getState().nodes, 'market')
    expect(hits.map((h) => h.node.id)).toEqual([a.id, b.id])
    expect(search(useStore.getState().nodes, '#wo').map((h) => h.node.id)).toEqual([b.id])
  })
})

describe('markdown', () => {
  it('round-trips structure and wiki links', () => {
    const doc: PMNode = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Title' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'see ' }, { type: 'noteRef', attrs: { id: 'X', title: 'Other' } }, { type: 'text', text: ' and ' }, { type: 'text', text: 'this', marks: [{ type: 'link', attrs: { href: 'note:X' } }] }] },
        { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'done' }] }] }] },
        { type: 'codeBlock', attrs: { language: 'js' }, content: [{ type: 'text', text: 'let a = [1]' }] },
      ],
    }
    const md = docToMarkdown(doc, (id) => (id === 'X' ? { path: 'Dir/Other', title: 'Other' } : null))
    expect(md).toContain('## Title')
    expect(md).toContain('[[Dir/Other]]')
    expect(md).toContain('[[Dir/Other|this]]')
    expect(md).toContain('- [x] done')
    expect(md).toContain('```js')
    const back = markdownToDoc(md, (t) => (t === 'Dir/Other' ? { id: 'X', title: 'Other' } : null))
    const ex = extractFromDoc(back)
    expect(ex.links).toEqual(['X'])
    expect(ex.headings).toEqual(['Title'])
    expect(JSON.stringify(back)).toContain('"taskItem"')
    expect(JSON.stringify(back)).toContain('let a = [1]')
  })

  it('reads frontmatter tags', () => {
    expect(splitFrontmatter('---\ntags: [a, b]\n---\nbody')).toEqual({ tags: ['a', 'b'], body: 'body' })
    expect(splitFrontmatter('---\ntags:\n  - x\n  - y\n---\nbody').tags).toEqual(['x', 'y'])
  })

  it('export paths round-trip through import', async () => {
    const f = createNode('folder', null, { title: 'Proj', open: false })
    const p = createNode('page', f.id, { title: 'Main', open: false })
    createNode('page', p.id, { title: 'Child', open: false })
    const { file } = vaultPaths(useStore.getState().nodes)
    expect([...file.values()].sort()).toEqual(['Proj/Main/Child.md', 'Proj/Main/Main.md'])
    await importMarkdown(
      [
        { path: 'V/Proj/Main/Main.md', file: new Blob(['link to [[Child]]']) },
        { path: 'V/Proj/Main/Child.md', file: new Blob(['# hi']) },
      ],
      null,
    )
    const nodes = useStore.getState().nodes
    const main = Object.values(nodes).filter((n) => n.title === 'Main').find((n) => n.id !== p.id)!
    expect(main.kind).toBe('page')
    const child = childrenOf(nodes, main.id)[0]
    expect(child.title).toBe('Child')
    expect(main.links).toEqual([child.id])
  })

  it('export names never contain dot-only path segments', () => {
    const f = createNode('folder', null, { title: '..', open: false })
    createNode('page', f.id, { title: '.', open: false })
    const { file } = vaultPaths(useStore.getState().nodes)
    expect([...file.values()]).toEqual(['-/-.md'])
  })

  it('zip import drops dot segments and keeps content', async () => {
    const zip = new JSZip()
    zip.file('../up.md', '# up')
    zip.file('Dir/./a.md', 'text')
    const f = new File([await zip.generateAsync({ type: 'blob' })], 'v.zip')
    const out = await entriesFromFiles([f])
    expect(out.map((e) => e.path).sort()).toEqual(['Dir/a.md', 'up.md'])
    expect(await out.find((e) => e.path === 'up.md')!.file.text()).toBe('# up')
  })

  it('long whitespace in code survives export and stays fast', () => {
    const code = 'a' + ' '.repeat(50000) + 'b'
    const doc: PMNode = { type: 'doc', content: [{ type: 'codeBlock', content: [{ type: 'text', text: code }] }] }
    const t = performance.now()
    const md = docToMarkdown(doc, () => null)
    expect(performance.now() - t).toBeLessThan(1000)
    expect(md).toContain(code)
  })
})

describe('automation api', () => {
  it('writes by path, appends, reads back, refuses folders', async () => {
    const { api } = await import('./lib/api')
    const target = createNode('page', null, { title: 'Target', open: false })
    const r = await api.write({ path: 'Разработка/KeepMind/Журнал', markdown: '## 10 дек\n- сделал [[Target]]', tags: ['claude'] })
    expect(r.created).toBe(true)
    expect(r.path).toBe('Разработка/KeepMind/Журнал')
    const page = useStore.getState().nodes[r.id]
    expect(useStore.getState().nodes[page.parentId!].kind).toBe('folder')
    expect(page.links).toEqual([target.id])
    expect(page.tags).toEqual(['claude'])

    const again = await api.write({ path: 'разработка/keepmind/журнал', markdown: 'вторая запись', mode: 'append' })
    expect(again.created).toBe(false)
    expect(again.id).toBe(r.id)
    const md = (await api.read('Разработка/KeepMind/Журнал')) as { markdown: string }
    expect(md.markdown).toContain('## 10 дек')
    expect(md.markdown).toContain('вторая запись')
    expect(md.markdown).toContain('[[Target]]')

    await expect(api.write({ path: 'Разработка/KeepMind', markdown: 'x' })).rejects.toThrow('папка')
    expect(api.tree('Разработка').map((n) => n.path)).toEqual(['Разработка/KeepMind', 'Разработка/KeepMind/Журнал'])
  })
})
