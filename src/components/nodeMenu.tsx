import { Copy, FilePlus, FolderInput, FolderPlus, History, Pencil, Pin, Star, Trash2, ExternalLink, Network } from 'lucide-react'
import { createNode, duplicateNode, moveNode, openTarget, trashNode, updateNode, useStore } from '../store'
import { isInside, PALETTE } from '../lib/tree'
import { pickNode, useModals, type MenuItem } from '../ui'

export async function moveWithPicker(id: string) {
  const nodes = useStore.getState().nodes
  const r = await pickNode({ title: `Переместить «${nodes[id]?.title || 'Без названия'}» в…`, allowRoot: true, exclude: (x) => isInside(nodes, x, id) })
  if (r && 'id' in r) moveNode(id, r.id, 'inside')
}

export function createItems(parentId: string | null): MenuItem[] {
  return [
    { label: parentId ? 'Новая заметка внутри' : 'Новая заметка', icon: <FilePlus size={15} />, hint: 'Alt+N', run: () => createNode('page', parentId) },
    { label: parentId ? 'Новая папка внутри' : 'Новая папка', icon: <FolderPlus size={15} />, hint: 'Alt+Shift+F', run: () => createNode('folder', parentId) },
  ]
}

export function nodeMenu(id: string, opts: { rename?: () => void } = {}): MenuItem[] {
  const n = useStore.getState().nodes[id]
  if (!n) return []
  return [
    ...createItems(id),
    { divider: true },
    { label: 'Открыть в новой вкладке', icon: <ExternalLink size={15} />, run: () => openTarget(id, true) },
    { label: 'Переименовать', icon: <Pencil size={15} />, hint: 'F2', run: () => (opts.rename ? opts.rename() : useStore.setState({ renaming: id })) },
    { label: n.favorite ? 'Убрать из избранного' : 'В избранное', icon: <Star size={15} />, run: () => updateNode(id, { favorite: !n.favorite }, false) },
    { label: n.pinned ? 'Открепить' : 'Закрепить', icon: <Pin size={15} />, run: () => updateNode(id, { pinned: !n.pinned }, false) },
    { label: 'Переместить в…', icon: <FolderInput size={15} />, run: () => moveWithPicker(id) },
    { label: 'Дублировать', icon: <Copy size={15} />, run: () => duplicateNode(id) },
    ...(n.kind === 'page'
      ? [
          { label: 'История версий', icon: <History size={15} />, run: () => useModals.setState({ history: id }) },
          {
            label: 'Локальная карта',
            icon: <Network size={15} />,
            run: () => {
              useStore.setState({ graphCenter: id })
              openTarget('view:graph')
            },
          },
        ]
      : []),
    { colors: PALETTE, current: n.color, pick: (c) => updateNode(id, { color: c }, false) },
    { divider: true },
    { label: 'Удалить', icon: <Trash2 size={15} />, danger: true, hint: 'в корзину', run: () => trashNode(id) },
  ]
}
