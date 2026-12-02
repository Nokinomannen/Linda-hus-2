// The behaviour of a ProjectStore, written once over five small tables. The local driver gives
// the tables an IndexedDB transaction, the memory driver gives them Maps. Both therefore behave
// the same, and the same test suite runs against both.
//
// Rule for everything in here: inside `backend.run(...)` only await table operations. Awaiting
// anything else (a fetch, a hash, a timer) lets an IndexedDB transaction close under our feet.
import { migrateProject, newUuid, type HouseProject, type ISOTime, type Id, type Idea } from '../model'
import {
  AlreadyExistsError, ConflictError, NotFoundError, StoreError,
  type DesignSummary, type FileData, type FileKind, type FileRef, type NewFile, type NewShare, type ProjectStore,
  type ProjectSummary, type PutDesignResult, type SaveResult, type ShareRecord, type SharedView, type StoreCapabilities,
  type StoreChange, type StoreKind, type StoredDesign, type StoredProject,
} from './types'

// ---- rows ----

export interface ProjectRow {
  id: Id
  rev: number
  /** HouseProject with design.ideas emptied */
  doc: HouseProject
  updatedAt: ISOTime
}
export interface DesignRow { projectId: Id; id: Id; rev: number; idea: Idea }
export interface BlobRow { projectId: Id; key: string; bytes: ArrayBuffer }

/** Table operations inside one transaction. Rows handed in or out are never shared with the caller's objects. */
export interface Tx {
  getProject(id: Id): Promise<ProjectRow | undefined>
  allProjects(): Promise<ProjectRow[]>
  putProject(row: ProjectRow): Promise<void>
  deleteProject(id: Id): Promise<void>

  getDesign(projectId: Id, id: Id): Promise<DesignRow | undefined>
  designsOf(projectId: Id): Promise<DesignRow[]>
  putDesign(row: DesignRow): Promise<void>
  deleteDesign(projectId: Id, id: Id): Promise<void>

  getFile(projectId: Id, key: string): Promise<FileRef | undefined>
  filesOf(projectId: Id): Promise<FileRef[]>
  putFile(ref: FileRef, bytes: ArrayBuffer): Promise<void>
  getBlob(projectId: Id, key: string): Promise<BlobRow | undefined>
  deleteFile(projectId: Id, key: string): Promise<void>

  getShare(shareId: Id): Promise<ShareRecord | undefined>
  sharesOf(projectId: Id): Promise<ShareRecord[]>
  putShare(row: ShareRecord): Promise<void>
  deleteShare(shareId: Id): Promise<void>
}

export interface Backend {
  /** Runs fn in one atomic transaction: all of its writes happen, or none. */
  run<T>(mode: 'read' | 'write', fn: (tx: Tx) => Promise<T>): Promise<T>
  close?(): Promise<void>
}

export interface TableStoreOptions {
  kind: StoreKind
  capabilities: StoreCapabilities
  /** injected in tests */
  now?: () => ISOTime
  newShareId?: () => Id
  /** called after every successful write (the local driver asks the browser for persistence here) */
  afterWrite?: () => void
  /** tells other tabs; the listener registered through `onRemote` gets what they tell us */
  broadcast?: (change: Omit<StoreChange, 'origin'>) => void
  onRemote?: (listener: (change: Omit<StoreChange, 'origin'>) => void) => void
}

// ---- pure helpers ----

const KEY_RE = /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/

export function assertFileKey(key: string): void {
  if (key.length === 0 || key.length > 200 || !KEY_RE.test(key) || key.split('/').some(part => part === '..' || part === '.')) {
    throw new StoreError('invalid', `not a valid file key: ${JSON.stringify(key)}`, 'Filen har ett namn som inte går att spara.')
  }
}

const EXTENSIONS: Record<string, string> = {
  'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif',
  'image/svg+xml': 'svg', 'application/json': 'json', 'text/plain': 'txt',
}

/** 'document/3f0c….pdf': the kind, a fresh UUID and an extension from the mime type. */
export function makeFileKey(kind: FileKind, mime: string): string {
  const ext = EXTENSIONS[mime.toLowerCase().split(';')[0].trim()]
  return `${kind}/${newUuid()}${ext ? `.${ext}` : ''}`
}

export async function toArrayBuffer(data: FileData): Promise<ArrayBuffer> {
  if (data instanceof ArrayBuffer) return data.slice(0)
  if (ArrayBuffer.isView(data)) {
    const copy = new Uint8Array(data.byteLength)
    copy.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength))
    return copy.buffer
  }
  return await (data as Blob).arrayBuffer()
}

export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const subtle = (globalThis as { crypto?: { subtle?: SubtleCrypto } }).crypto?.subtle
  if (!subtle) throw new StoreError('unavailable', 'crypto.subtle is not available (needs https or localhost)', 'Webbläsaren kan inte spara filer här.')
  const digest = new Uint8Array(await subtle.digest('SHA-256', bytes))
  let hex = ''
  for (const b of digest) hex += b.toString(16).padStart(2, '0')
  return hex
}

/** The project document as stored: everything except the ideas. */
function stripIdeas(project: HouseProject, activeIdeaId: Id | null): HouseProject {
  const doc = structuredClone(project)
  doc.design = { activeIdeaId, ideas: [] }
  return doc
}

const byCreated = (a: DesignRow, b: DesignRow) =>
  a.idea.createdAt < b.idea.createdAt ? -1 : a.idea.createdAt > b.idea.createdAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0

function assemble(row: ProjectRow, designs: DesignRow[]): StoredProject {
  const project = migrateProject(row.doc)
  const sorted = [...designs].sort(byCreated)
  const active = project.design?.activeIdeaId ?? null
  project.design = {
    activeIdeaId: active !== null && sorted.some(d => d.id === active) ? active : null,
    ideas: sorted.map(d => d.idea),
  }
  const designRevs: Record<Id, number> = {}
  for (const d of sorted) designRevs[d.id] = d.rev
  return { project, rev: row.rev, designRevs }
}

function summarize(row: ProjectRow, designs: DesignRow[], files: FileRef[]): ProjectSummary {
  const meta = row.doc.meta
  const thumbs = files.filter(f => f.kind === 'thumbnail').sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
  return {
    id: row.id,
    name: meta.name,
    audience: meta.audience,
    ...(meta.dwelling ? { dwelling: meta.dwelling } : {}),
    ownerId: meta.ownerId ?? null,
    createdAt: meta.createdAt,
    updatedAt: row.updatedAt,
    rev: row.rev,
    modelRev: row.doc.model ? row.doc.model.rev : null,
    documentCount: row.doc.documents?.length ?? 0,
    designCount: designs.length,
    ...(thumbs[0] ? { thumbnailKey: thumbs[0].key } : {}),
  }
}

const isStale = (idea: Idea, modelRev: number | null) => modelRev !== null && idea.modelRev !== modelRev

const round3 = (n: number) => Math.round(n * 1000) / 1000

// ---- the store ----

export function createTableStore(backend: Backend, options: TableStoreOptions): ProjectStore {
  const now = options.now ?? (() => new Date().toISOString())
  const newShareId = options.newShareId ?? newUuid
  const listeners = new Map<Id, Set<(change: StoreChange) => void>>()

  const tell = (change: StoreChange) => {
    for (const fn of listeners.get(change.projectId) ?? []) {
      try { fn(change) } catch { /* a listener's own error must not break a save */ }
    }
  }
  const wrote = (change: Omit<StoreChange, 'origin'>) => {
    options.afterWrite?.()
    options.broadcast?.(change)
    tell({ ...change, origin: 'here' })
  }
  options.onRemote?.(change => tell({ ...change, origin: 'elsewhere' }))

  /** Marks the project as touched, so the project list sorts by the latest activity of any kind. */
  const touch = async (tx: Tx, row: ProjectRow, at: ISOTime) => {
    await tx.putProject({ ...row, updatedAt: at })
  }

  const store: ProjectStore = {
    kind: options.kind,
    capabilities: options.capabilities,

    async listProjects() {
      const list = await backend.run('read', async tx => {
        const rows = await tx.allProjects()
        const out: ProjectSummary[] = []
        for (const row of rows) out.push(summarize(row, await tx.designsOf(row.id), await tx.filesOf(row.id)))
        return out
      })
      return list.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0))
    },

    async createProject(project) {
      const id = project.meta.id
      const at = now()
      const stored = await backend.run('write', async tx => {
        if (await tx.getProject(id)) throw new AlreadyExistsError(`project ${id}`)
        const ideas = project.design?.ideas ?? []
        const active = project.design?.activeIdeaId ?? null
        const doc = stripIdeas(project, active !== null && ideas.some(i => i.id === active) ? active : null)
        const row: ProjectRow = { id, rev: 1, doc, updatedAt: at }
        await tx.putProject(row)
        const designs: DesignRow[] = ideas.map(idea => ({ projectId: id, id: idea.id, rev: 1, idea: structuredClone(idea) }))
        for (const d of designs) await tx.putDesign(d)
        return assemble(row, designs)
      })
      wrote({ projectId: id, what: 'project', rev: 1 })
      return stored
    },

    async getProject(id) {
      return backend.run('read', async tx => {
        const row = await tx.getProject(id)
        return row ? assemble(row, await tx.designsOf(id)) : null
      })
    },

    async saveProject(project, baseRev) {
      const id = project.meta.id
      const at = now()
      const result = await backend.run('write', async (tx): Promise<SaveResult> => {
        const row = await tx.getProject(id)
        if (!row) throw new NotFoundError(`project ${id}`)
        if (row.rev !== baseRev) throw new ConflictError('project', row.rev, baseRev)
        const doc = stripIdeas(project, row.doc.design?.activeIdeaId ?? null)
        doc.meta.updatedAt = at
        const rev = row.rev + 1
        await tx.putProject({ id, rev, doc, updatedAt: at })
        return { rev, updatedAt: at }
      })
      wrote({ projectId: id, what: 'project', rev: result.rev })
      return result
    },

    async deleteProject(id) {
      const existed = await backend.run('write', async tx => {
        const row = await tx.getProject(id)
        for (const d of await tx.designsOf(id)) await tx.deleteDesign(id, d.id)
        for (const f of await tx.filesOf(id)) await tx.deleteFile(id, f.key)
        for (const s of await tx.sharesOf(id)) await tx.deleteShare(s.shareId)
        await tx.deleteProject(id)
        return row !== undefined
      })
      if (existed) wrote({ projectId: id, what: 'project_deleted' })
    },

    async listDesigns(projectId) {
      return backend.run('read', async tx => {
        const row = await tx.getProject(projectId)
        if (!row) return []
        const modelRev = row.doc.model ? row.doc.model.rev : null
        return (await tx.designsOf(projectId)).sort(byCreated).map((d): DesignSummary => ({
          id: d.id,
          projectId,
          name: d.idea.name,
          createdAt: d.idea.createdAt,
          updatedAt: d.idea.updatedAt,
          createdBy: d.idea.createdBy,
          rev: d.rev,
          modelRev: d.idea.modelRev,
          stale: isStale(d.idea, modelRev),
        }))
      })
    },

    async getDesign(projectId, ideaId) {
      return backend.run('read', async (tx): Promise<StoredDesign | null> => {
        const d = await tx.getDesign(projectId, ideaId)
        return d ? { projectId, idea: d.idea, rev: d.rev } : null
      })
    },

    async putDesign(projectId, idea, baseRev) {
      const at = now()
      const result = await backend.run('write', async (tx): Promise<PutDesignResult> => {
        const row = await tx.getProject(projectId)
        if (!row) throw new NotFoundError(`project ${projectId}`)
        const old = await tx.getDesign(projectId, idea.id)
        if (baseRev === null) {
          if (old) throw new ConflictError('design', old.rev, null)
        } else if (!old) {
          throw new ConflictError('design', null, baseRev)
        } else if (old.rev !== baseRev) {
          throw new ConflictError('design', old.rev, baseRev)
        }
        const rev = (old?.rev ?? 0) + 1
        await tx.putDesign({ projectId, id: idea.id, rev, idea: structuredClone(idea) })
        await touch(tx, row, at)
        const modelRev = row.doc.model ? row.doc.model.rev : null
        return { rev, modelRev, stale: isStale(idea, modelRev) }
      })
      wrote({ projectId, what: 'design', id: idea.id, rev: result.rev })
      return result
    },

    async deleteDesign(projectId, ideaId) {
      const at = now()
      const existed = await backend.run('write', async tx => {
        const old = await tx.getDesign(projectId, ideaId)
        if (!old) return false
        await tx.deleteDesign(projectId, ideaId)
        const row = await tx.getProject(projectId)
        if (row) {
          const doc = row.doc.design?.activeIdeaId === ideaId ? { ...row.doc, design: { activeIdeaId: null, ideas: [] } } : row.doc
          await tx.putProject({ ...row, doc, updatedAt: at })
        }
        return true
      })
      if (existed) wrote({ projectId, what: 'design_deleted', id: ideaId })
    },

    async setActiveDesign(projectId, ideaId) {
      await backend.run('write', async tx => {
        const row = await tx.getProject(projectId)
        if (!row) throw new NotFoundError(`project ${projectId}`)
        if (ideaId !== null && !(await tx.getDesign(projectId, ideaId))) throw new NotFoundError(`design ${ideaId}`)
        await tx.putProject({ ...row, doc: { ...row.doc, design: { activeIdeaId: ideaId, ideas: [] } } })
      })
      wrote({ projectId, what: 'active_design', ...(ideaId ? { id: ideaId } : {}) })
    },

    async putFile(projectId, data, file: NewFile) {
      const key = file.key ?? makeFileKey(file.kind, file.mime)
      assertFileKey(key)
      // bytes and hash first: nothing but table operations may be awaited inside the transaction
      const bytes = await toArrayBuffer(data)
      const sha256 = await sha256Hex(bytes)
      const ref: FileRef = { projectId, key, kind: file.kind, name: file.name, mime: file.mime, bytes: bytes.byteLength, sha256, createdAt: now() }
      await backend.run('write', async tx => {
        if (!(await tx.getProject(projectId))) throw new NotFoundError(`project ${projectId}`)
        await tx.putFile(ref, bytes)
      })
      wrote({ projectId, what: 'file', id: key })
      return ref
    },

    async getFile(projectId, key) {
      const found = await backend.run('read', async tx => {
        const ref = await tx.getFile(projectId, key)
        const blob = ref ? await tx.getBlob(projectId, key) : undefined
        return ref && blob ? { ref, bytes: blob.bytes } : null
      })
      return found ? new Blob([found.bytes], { type: found.ref.mime }) : null
    },

    async listFiles(projectId, kind) {
      const all = await backend.run('read', tx => tx.filesOf(projectId))
      return all.filter(f => kind === undefined || f.kind === kind).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    },

    async fileUrl(projectId, key) {
      const blob = await store.getFile(projectId, key)
      if (!blob) return null
      if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
        throw new StoreError('unavailable', 'URL.createObjectURL is not available in this runtime', 'Filen går inte att visa här.')
      }
      return URL.createObjectURL(blob)
    },

    async deleteFile(projectId, key) {
      const existed = await backend.run('write', async tx => {
        const ref = await tx.getFile(projectId, key)
        await tx.deleteFile(projectId, key)
        return ref !== undefined
      })
      if (existed) wrote({ projectId, what: 'file_deleted', id: key })
    },

    async createShare(projectId, share: NewShare = {}) {
      const record: ShareRecord = {
        shareId: newShareId(),
        projectId,
        ideaId: share.ideaId ?? null,
        mode: share.mode ?? 'view',
        createdAt: now(),
        expiresAt: share.expiresAt ?? null,
        revokedAt: null,
      }
      await backend.run('write', async tx => {
        if (!(await tx.getProject(projectId))) throw new NotFoundError(`project ${projectId}`)
        if (record.ideaId !== null && !(await tx.getDesign(projectId, record.ideaId))) throw new NotFoundError(`design ${record.ideaId}`)
        await tx.putShare(record)
      })
      options.afterWrite?.()
      return record
    },

    async listShares(projectId) {
      const rows = await backend.run('read', tx => tx.sharesOf(projectId))
      return rows.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0))
    },

    async revokeShare(projectId, shareId) {
      const at = now()
      await backend.run('write', async tx => {
        const row = await tx.getShare(shareId)
        // a share id that belongs to another project is treated as unknown
        if (!row || row.projectId !== projectId || row.revokedAt) return
        await tx.putShare({ ...row, revokedAt: at })
      })
    },

    async getShared(shareId) {
      const at = now()
      return backend.run('read', async (tx): Promise<SharedView | null> => {
        const share = await tx.getShare(shareId)
        if (!share || share.revokedAt || (share.expiresAt !== null && share.expiresAt <= at)) return null
        const row = await tx.getProject(share.projectId)
        if (!row) return null
        const { project } = assemble(row, await tx.designsOf(share.projectId))
        if (!project.model) return null
        const wanted = share.ideaId ?? project.design.activeIdeaId ?? project.design.ideas[0]?.id ?? null
        const idea = project.design.ideas.find(i => i.id === wanted) ?? null
        // an idea that was shared by id and has since been deleted ends the share
        if (share.ideaId !== null && !idea) return null
        const geo = project.meta.geo
        return {
          share,
          name: project.meta.name,
          locale: project.meta.locale,
          ...(project.meta.dwelling ? { dwelling: project.meta.dwelling } : {}),
          features: project.meta.features,
          ...(geo ? { geo: { lat: round3(geo.lat), lon: round3(geo.lon) } } : {}),
          model: project.model,
          design: { activeIdeaId: idea ? idea.id : null, ideas: idea ? [idea] : [] },
        }
      })
    },

    watchProject(projectId, listener) {
      let set = listeners.get(projectId)
      if (!set) listeners.set(projectId, (set = new Set()))
      set.add(listener)
      return () => {
        set.delete(listener)
        if (set.size === 0) listeners.delete(projectId)
      }
    },

    async close() {
      listeners.clear()
      await backend.close?.()
    },
  }
  return store
}
