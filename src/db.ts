import Dexie, { type Table } from 'dexie'
import type { DocRow, KNode, Snapshot, Version } from './types'

class KeepMindDB extends Dexie {
  nodes!: Table<KNode, string>
  docs!: Table<DocRow, string>
  versions!: Table<Version, number>
  backups!: Table<{ id?: number; ts: number; reason: string; data: Snapshot }, number>
  kv!: Table<{ key: string; value: unknown }, string>

  constructor() {
    super('keepmind')
    // Every record carries ids + updatedAt, so a future sync layer can diff by updatedAt.
    this.version(1).stores({
      nodes: 'id, parentId, updatedAt',
      docs: 'id',
      versions: '++vid, nodeId, ts, [nodeId+ts]',
      backups: '++id, ts',
      kv: 'key',
    })
  }
}

export const db = new KeepMindDB()

export async function kvGet<T>(key: string): Promise<T | undefined> {
  return (await db.kv.get(key))?.value as T | undefined
}
export async function kvSet(key: string, value: unknown) {
  await db.kv.put({ key, value })
}
