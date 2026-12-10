export type Kind = 'folder' | 'page'

/** One item of the knowledge tree. Folders and pages share the shape: any item can hold children. */
export interface KNode {
  id: string
  kind: Kind
  title: string
  parentId: string | null
  order: number
  color?: string
  tags: string[]
  favorite?: boolean
  pinned?: boolean
  /** Manual links made in the "Связи" panel (undirected in the UI). */
  relations: string[]
  /** Derived from the document on save: ids this page links to. */
  links: string[]
  /** Derived from the document on save: plain text for search. */
  text: string
  headings: string[]
  createdAt: number
  updatedAt: number
  /** Set on every item of a trashed subtree; trashRoot marks the item the user deleted. */
  deletedAt?: number
  trashRoot?: boolean
}

export interface DocRow {
  id: string
  json: unknown
}

export interface Version {
  vid?: number
  nodeId: string
  ts: number
  title: string
  json: unknown
}

export interface Snapshot {
  app: 'keepmind'
  format: 1
  createdAt: number
  nodes: KNode[]
  docs: DocRow[]
}

export type ViewKey = 'home' | 'projects' | 'notes' | 'graph' | 'favorites' | 'recent' | 'trash' | 'settings'
/** A tab shows either a view ("view:graph") or a node id. */
export type Target = `view:${ViewKey}` | string
