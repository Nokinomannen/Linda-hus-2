// A ProjectStore that lives in memory: for unit tests, for the artifact preview (whose frame may
// not have a usable IndexedDB) and as the fallback when IndexedDB is blocked. Everything is gone
// when the page is reloaded, and the store says so through capabilities.durable.
import type { Id, ISOTime } from '../model'
import { createTableStore, type Backend, type BlobRow, type DesignRow, type ProjectRow, type Tx } from './tables'
import type { FileRef, ProjectStore, ShareRecord } from './types'

export interface MemoryDriverOptions {
  now?: () => ISOTime
  newShareId?: () => Id
}

const pair = (projectId: Id, key: string) => `${projectId}\u0000${key}`
const copy = <T>(value: T): T => structuredClone(value)

interface Tables {
  projects: Map<Id, ProjectRow>
  designs: Map<string, DesignRow>
  files: Map<string, FileRef>
  blobs: Map<string, BlobRow>
  shares: Map<Id, ShareRecord>
}

const cloneTables = (t: Tables): Tables => ({
  projects: new Map(t.projects),
  designs: new Map(t.designs),
  files: new Map(t.files),
  blobs: new Map(t.blobs),
  shares: new Map(t.shares),
})

function txOver(t: Tables): Tx {
  const ofProject = <R extends { projectId: Id }>(map: Map<string, R>, projectId: Id) => [...map.values()].filter(r => r.projectId === projectId).map(copy)
  return {
    async getProject(id) { const r = t.projects.get(id); return r ? copy(r) : undefined },
    async allProjects() { return [...t.projects.values()].map(copy) },
    async putProject(row) { t.projects.set(row.id, copy(row)) },
    async deleteProject(id) { t.projects.delete(id) },

    async getDesign(projectId, id) { const r = t.designs.get(pair(projectId, id)); return r ? copy(r) : undefined },
    async designsOf(projectId) { return ofProject(t.designs, projectId) },
    async putDesign(row) { t.designs.set(pair(row.projectId, row.id), copy(row)) },
    async deleteDesign(projectId, id) { t.designs.delete(pair(projectId, id)) },

    async getFile(projectId, key) { const r = t.files.get(pair(projectId, key)); return r ? copy(r) : undefined },
    async filesOf(projectId) { return ofProject(t.files, projectId) },
    async putFile(ref, bytes) {
      t.files.set(pair(ref.projectId, ref.key), copy(ref))
      t.blobs.set(pair(ref.projectId, ref.key), { projectId: ref.projectId, key: ref.key, bytes: bytes.slice(0) })
    },
    async getBlob(projectId, key) {
      const r = t.blobs.get(pair(projectId, key))
      return r ? { ...r, bytes: r.bytes.slice(0) } : undefined
    },
    async deleteFile(projectId, key) {
      t.files.delete(pair(projectId, key))
      t.blobs.delete(pair(projectId, key))
    },

    async getShare(shareId) { const r = t.shares.get(shareId); return r ? copy(r) : undefined },
    async sharesOf(projectId) { return [...t.shares.values()].filter(r => r.projectId === projectId).map(copy) },
    async putShare(row) { t.shares.set(row.shareId, copy(row)) },
    async deleteShare(shareId) { t.shares.delete(shareId) },
  }
}

/** The tables behind a memory store, exposed so a test can look at exactly what is stored. */
export function memoryBackend(): Backend {
  let tables: Tables = { projects: new Map(), designs: new Map(), files: new Map(), blobs: new Map(), shares: new Map() }
  // one transaction at a time, in call order, like IndexedDB does for overlapping write scopes
  let queue: Promise<unknown> = Promise.resolve()
  return {
    run(mode, fn) {
      const next = queue.then(async () => {
        if (mode === 'read') return fn(txOver(tables))
        // work on a copy of the maps and swap it in when fn succeeds, so a failed write leaves nothing behind
        const draft = cloneTables(tables)
        const result = await fn(txOver(draft))
        tables = draft
        return result
      })
      queue = next.catch(() => undefined)
      return next
    },
  }
}

export function createMemoryDriver(options: MemoryDriverOptions = {}): ProjectStore {
  return createTableStore(memoryBackend(), {
    kind: 'memory',
    capabilities: { durable: false, sync: false, sharing: 'this_device', accounts: false, live: false },
    ...(options.now ? { now: options.now } : {}),
    ...(options.newShareId ? { newShareId: options.newShareId } : {}),
  })
}
