// Where the house keeps her furnishing, so a reload finds it again. Two layers, both written on
// every change:
//
//   this browser   localStorage, written at once (it cannot wait for a network). One key per house.
//   her account    the artifact's database (the `db` capability), in her own private part of it:
//                  data/users/<her id>/. Nobody else who opens the page reads or writes it. It is
//                  there only inside the published artifact, for a person the platform knows, who
//                  may write (the owner, or shared with at least "Contributor").
//
// On start both are read and, idea by idea, the newer copy wins; the layer that was behind is
// brought up to date. So a browser that has forgotten everything (Safari drops a site's storage
// after seven days without a visit) gets the furnishing back from her account, and a visit without
// the database (signed out, offline) is not lost when the database is back.
//
// The database, under data/users/<id>/:
//   <house>                    { activeIdeaId, rev, updated, gone }: which idea was open, and the
//                              ideas she has removed (so the other layer does not bring them back)
//   <house>/ideer/<idea id>    one document per idea: { id, name, created, state, rev, house, updated }
//                              `state` is the Idea as core/model has it, `rev` the model revision
//                              it was made against.
// localStorage holds the same documents under one key.
//
// The locked base ("Som på bilderna") is never written: it always comes from the project file. An
// idea that cannot be read is skipped with a line in the console; whatever goes wrong, the house
// from the file is shown, never an empty one, and `notice` says why in one sentence. Every read
// and write is wrapped: the page works when nothing can be kept at all.
//
// Pure TypeScript: no React, no three.js. The page drives the store with createDesignSaveQueue.
import type { ConfirmedModel, Design, Id, Idea } from '../../../core/model'
import { reconcileIdea, StoreError, type PutDesignResult } from '../../../core/storage'
import { capability } from '../../../shared'
import type { DesignStore } from './saveQueue'
import { releaseUndoSpace } from './undoSave'

/** 'account': her own part of the artifact's database, and this browser. 'device': this browser only. null: not kept. */
export type HousePersistence = 'account' | 'device' | null

/** Why she starts from the file's furnishing, when she does: nothing was saved, what was saved could not be read, or nothing can be kept here. */
export type StartNotice = 'nothing_saved' | 'unreadable' | 'no_storage'

/** The sentence for a start notice. */
export function startNoticeText(n: StartNotice): string {
  if (n === 'unreadable') return 'Det gick inte att läsa din sparade möblering, så vi börjar som på bilderna.'
  if (n === 'no_storage') return 'Den här webbläsaren kan inte spara, så vi börjar som på bilderna. Spara en kopia under Inställningar om du vill ha kvar det du gör.'
  return 'Jag hittade ingen sparad möblering, så vi börjar som på bilderna.'
}

/** One idea as it is stored. */
export interface SavedIdea {
  id: Id
  name: string
  created: string
  state: Idea
  /** the model revision the idea was made against */
  rev: number
  house: string
  updated: string
}

interface Meta { activeIdeaId: Id | null; rev: number; updated?: string }
/** Removed ideas: id to when. */
type Gone = Record<Id, string>
interface Data { ideas: SavedIdea[]; meta: Meta | null; gone: Gone }

/** The few calls of the `db` capability this file makes. */
interface DocSnap { id: string; exists: boolean; data(): Record<string, unknown> | undefined }
interface DocRef { get(): Promise<DocSnap>; set(d: Record<string, unknown>): Promise<void>; delete(): Promise<void>; collection(path: string): CollRef }
interface CollRef { doc(id: string): DocRef; get(): Promise<{ docs: DocSnap[] }> }
export interface HouseDb { doc(path: string): DocRef }

/** The part of Storage this file uses, so tests can hand in their own. */
export type KeyValue = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

interface Layer {
  kind: 'account' | 'device'
  read(): Promise<Data & { broken?: boolean }>
  putIdea(d: SavedIdea): Promise<void>
  deleteIdea(id: Id, when: string): Promise<void>
  putMeta(m: Meta): Promise<void>
}

export interface HouseSave {
  /** the design to open: the file's base and the saved ideas */
  design: Design
  persistence: HousePersistence
  /** writes to every layer there is; null when nothing can be kept */
  store: DesignStore | null
  /** set when she starts from the file's furnishing: why */
  notice: StartNotice | null
}

export interface LoadOptions {
  /** the house's model: its revision guards the saved ideas, and a mismatch reconciles them */
  model?: Pick<ConfirmedModel, 'rev'> & Partial<ConfirmedModel>
  /** default: the `db` capability */
  db?: () => Promise<HouseDb | null>
  /** her id on this artifact, the key of her private part of the database; default: the `user` capability */
  userId?: () => Promise<string | null>
  /** default: window.localStorage */
  storage?: () => KeyValue | null
  /** throws for an idea the studio cannot show; it is skipped */
  check?: (idea: Idea) => void
  /** how long the database may take to answer before this browser's storage is used alone, ms */
  timeoutMs?: number
  /** told when her account stops taking writes and this browser's storage goes on alone */
  onFallback?: (persistence: HousePersistence) => void
  /** the time, for tests */
  now?: () => string
}

/** `p`, or a rejection when it takes longer than `t` ms. */
function within<T>(p: Promise<T>, t: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = setTimeout(() => reject(new Error('timeout')), t)
    p.then(v => { clearTimeout(id); resolve(v) }, e => { clearTimeout(id); reject(e) })
  })
}
const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T
const note = (message: string, e?: unknown) => { try { console.info(`[huset] ${message}`, e instanceof Error ? e.message : e ?? '') } catch { /* no console */ } }

const isStr = (v: unknown): v is string => typeof v === 'string'
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isP2 = (v: unknown) => Array.isArray(v) && v.length === 2 && isNum(v[0]) && isNum(v[1])
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const goneOf = (v: unknown): Gone => { const out: Gone = {}; if (isObj(v)) for (const [k, t] of Object.entries(v)) if (isStr(t)) out[k] = t; return out }

// ---- the layers --------------------------------------------------------------------------------

/** The localStorage key of a house's ideas. */
export const localKey = (house: string) => `planvy.hus.${house}.v1`

function defaultStorage(): KeyValue | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null }
}

/** Whether this storage takes a write (private mode, blocked site data and full storage do not). */
function writable(s: KeyValue | null): boolean {
  if (!s) return false
  try {
    const k = 'planvy.hus.test'
    s.setItem(k, '1')
    s.removeItem(k)
    return true
  } catch { return false }
}

function deviceLayer(s: KeyValue, house: string): Layer {
  const key = localKey(house)
  const load = (): { ideas: Record<string, SavedIdea>; meta: Meta | null; gone: Gone; broken?: boolean } => {
    try {
      const raw = s.getItem(key)
      if (!raw) return { ideas: {}, meta: null, gone: {} }
      const v = JSON.parse(raw) as { ideas?: unknown; meta?: unknown; gone?: unknown }
      const ideas = isObj(v) && isObj(v.ideas) ? (v.ideas as Record<string, SavedIdea>) : {}
      const meta = isObj(v) && isObj(v.meta) ? (v.meta as unknown as Meta) : null
      return { ideas, meta, gone: goneOf(isObj(v) ? v.gone : null) }
    } catch (e) {
      note('the saved ideas in this browser could not be read; starting from the file', e)
      return { ideas: {}, meta: null, gone: {}, broken: true }
    }
  }
  const save = (v: { ideas: Record<string, SavedIdea>; meta: Meta | null; gone: Gone }) => {
    const text = JSON.stringify({ ideas: v.ideas, meta: v.meta, gone: v.gone })
    try { s.setItem(key, text); return } catch { /* full: below */ }
    // the ideas come before the undo steps kept in this browser: those give way and it is tried again
    releaseUndoSpace(s)
    try { s.setItem(key, text) } catch (e) {
      throw new StoreError('quota', `localStorage: ${e instanceof Error ? e.message : String(e)}`, 'Det finns inte plats att spara mer i den här webbläsaren.')
    }
  }
  return {
    kind: 'device',
    async read() { const v = load(); return { ideas: Object.values(v.ideas), meta: v.meta, gone: v.gone, broken: v.broken } },
    async putIdea(d) { const v = load(); v.ideas[d.id] = d; delete v.gone[d.id]; save(v) },
    async deleteIdea(id, when) { const v = load(); delete v.ideas[id]; v.gone[id] = when; save(v) },
    async putMeta(m) { const v = load(); v.meta = m; save(v) },
  }
}

const UNAVAILABLE = 'Det gick inte att spara just nu. Vi försöker igen om en liten stund.'

/** A db call, tried twice when the platform says it is busy for a moment. */
async function dbCall<T>(f: () => Promise<T>): Promise<T> {
  try { return await f() } catch (e) {
    if ((e as { code?: string }).code !== 'unavailable') throw e
    await new Promise(r => setTimeout(r, 400 + Math.random() * 600))
    return f()
  }
}

/** A path segment the database takes: letters, digits and a few signs. */
const seg = (s: string) => s.replace(/[^A-Za-z0-9_.~:@+-]/g, '_').slice(0, 180) || '_'

/** Her own part of the database: data/users/<uid>/<house> and the ideas under it. Building the references may throw (a bad id); the caller wraps it. */
function accountLayer(db: HouseDb, uid: string, house: string): Layer {
  const root = db.doc(`data/users/${seg(uid)}/${seg(house)}`)
  const ideas = root.collection('ideer')
  let meta: Meta | null = null, gone: Gone = {}
  const wrap = async (f: () => Promise<void>) => {
    try { await dbCall(f) } catch (e) {
      const code = (e as { code?: string }).code
      throw Object.assign(new StoreError(code === 'quota_exceeded' ? 'quota' : 'unavailable', `db: ${code ?? ''} ${(e as { message?: string }).message ?? ''}`, UNAVAILABLE), { dbCode: code })
    }
  }
  const putRoot = () => wrap(() => root.set(plain({ ...(meta ?? { activeIdeaId: null, rev: 0 }), gone, house })))
  return {
    kind: 'account',
    async read() {
      const [list, m] = await Promise.all([dbCall(() => ideas.get()), dbCall(() => root.get())])
      const out: SavedIdea[] = []
      for (const d of list.docs) {
        const body = d.data() as SavedIdea | undefined
        if (body && body.house === house && isStr(body.id)) out.push({ ...body })
      }
      const body = m.exists ? m.data() : undefined
      meta = body ? { activeIdeaId: isStr(body.activeIdeaId) ? body.activeIdeaId : null, rev: isNum(body.rev) ? body.rev : 0, ...(isStr(body.updated) ? { updated: body.updated } : {}) } : null
      gone = goneOf(body?.gone)
      return { ideas: out, meta, gone: { ...gone } }
    },
    putIdea: async d => {
      await wrap(() => ideas.doc(seg(d.id)).set(plain(d) as unknown as Record<string, unknown>))
      if (gone[d.id]) { delete gone[d.id]; await putRoot() }
    },
    deleteIdea: async (id, when) => {
      await wrap(() => ideas.doc(seg(id)).delete())
      gone[id] = when
      await putRoot()
    },
    putMeta: async m => { meta = m; await putRoot() },
  }
}

// ---- reading -----------------------------------------------------------------------------------

/**
 * A stored idea brought into the shape the studio reads, or null when it is not one. Lists an
 * older version lacked are filled in; anything the studio would trip over is refused.
 */
export function readIdea(raw: unknown): Idea | null {
  if (!isObj(raw)) return null
  const i = { furniture: [], fixtureOverrides: {}, surfaces: [], garden: [], createdBy: 'user', modelRev: 0, ...raw } as Record<string, unknown>
  if (!isStr(i.id) || !i.id || !isStr(i.name) || !isStr(i.createdAt)) return null
  if (!Array.isArray(i.furniture) || !Array.isArray(i.surfaces) || !Array.isArray(i.garden) || !isObj(i.fixtureOverrides)) return null
  for (const f of i.furniture as unknown[]) {
    if (!isObj(f) || !isStr(f.id) || !isStr(f.levelId) || !isObj(f.pose) || !isP2(f.pose.at) || !isP2(f.size) || !isNum(f.height)) return null
  }
  for (const g of i.garden as unknown[]) if (!isObj(g) || !isStr(g.id) || !isStr(g.catalogId) || !isP2(g.at) || !isP2(g.size)) return null
  for (const s of i.surfaces as unknown[]) if (!isObj(s) || !isObj(s.target) || !isStr(s.target.kind)) return null
  if (!isStr(i.updatedAt)) i.updatedAt = i.createdAt
  delete i.base
  return i as unknown as Idea
}

const later = (a: string | undefined, b: string | undefined) => String(a ?? '') > String(b ?? '')

/** Two layers as one: of each idea the newer copy, without the ideas removed after they were last saved. */
function newest(house: string, layers: Data[]): Data {
  const gone: Gone = {}
  for (const l of layers) for (const [id, t] of Object.entries(l.gone)) if (!gone[id] || later(t, gone[id])) gone[id] = t
  const byId = new Map<Id, SavedIdea>()
  for (const l of layers) for (const d of l.ideas) {
    if (!d || d.house !== house || !isStr(d.id)) continue
    const there = byId.get(d.id)
    if (!there || later(d.updated, there.updated)) byId.set(d.id, d)
  }
  for (const [id, t] of Object.entries(gone)) {
    const d = byId.get(id)
    // saved again after it was removed (an undo of the removal): it is back
    if (d && later(d.updated, t)) delete gone[id]
    else byId.delete(id)
  }
  let meta: Meta | null = null
  for (const l of layers) if (l.meta && (!meta || later(l.meta.updated, meta.updated))) meta = l.meta
  return { ideas: [...byId.values()], meta, gone }
}

/**
 * The design to open for the house, and where its changes go. Reads this browser's storage and her
 * part of the artifact's database, takes the newer copy of each idea, and gives `fallback` (the
 * design of the project file) when there is nothing or something is wrong. Never rejects.
 */
export async function loadHouseDesign(sampleId: string, fallback: Design, opts: LoadOptions = {}): Promise<HouseSave> {
  const now = opts.now ?? (() => new Date().toISOString())
  const wait = opts.timeoutMs ?? 10000
  let device: Layer | null = null, account: Layer | null = null
  let here: (Data & { broken?: boolean }) | null = null, there: Data | null = null
  try {
    const storage = (opts.storage ?? defaultStorage)()
    if (writable(storage)) { device = deviceLayer(storage!, sampleId); here = await device.read() }
  } catch (e) { note('this browser\'s storage could not be used', e); device = null; here = null }
  try {
    const db = await within((opts.db ?? (() => capability<HouseDb>('db')))(), wait).catch(() => null)
    const uid = db ? await within((opts.userId ?? (() => capability<{ id(): Promise<string | null> }>('user').then(u => (u ? u.id() : null))))(), 3000).catch(() => null) : null
    if (db && uid) {
      const layer = accountLayer(db, uid, sampleId)
      there = await within(layer.read(), wait)
      account = layer
    } else if (db) note('no identity on this page; the furnishing is kept in this browser only')
  } catch (e) { note('her part of the database could not be reached; using this browser', e); account = null; there = null }

  let data: Data = { ideas: [], meta: null, gone: {} }
  try { data = newest(sampleId, [here, there].filter((x): x is Data => !!x)) } catch (e) { note('the saved ideas could not be put together; showing the house from the file', e) }
  const { design, read, skipped } = merge(fallback, sampleId, data, opts)
  const notice: StartNotice | null = !device && !account ? 'no_storage'
    : read > 0 ? null
      : skipped > 0 || here?.broken ? 'unreadable' : 'nothing_saved'
  if (!device && !account) return { design, persistence: null, store: null, notice }
  // the layer that was behind is brought up to date, quietly
  if (device && account && here && there) void level(data, here, there, device, account)
  return { design, persistence: account ? 'account' : 'device', store: houseStore({ device, account }, sampleId, opts, design, now), notice }
}

/** Writes to each layer what the other had newer. Best effort: what fails is tried again by the next save or the next visit. */
async function level(all: Data, here: Data, there: Data, device: Layer, account: Layer) {
  const behind = (l: Data, d: SavedIdea) => { const own = l.ideas.find(x => x.id === d.id); return !own || later(d.updated, own.updated) }
  for (const [layer, has] of [[device, here], [account, there]] as const) {
    try {
      for (const d of all.ideas) if (behind(has, d)) await layer.putIdea(d)
      for (const [id, t] of Object.entries(all.gone)) if (has.ideas.some(x => x.id === id)) await layer.deleteIdea(id, t)
      if (all.meta && later(all.meta.updated, has.meta?.updated)) await layer.putMeta(all.meta)
    } catch (e) { note(`${layer.kind}: could not be brought up to date yet`, e) }
  }
}

/** The file's design with the saved ideas added and the last open idea chosen. */
function merge(fallback: Design, house: string, data: Data, opts: LoadOptions): { design: Design; read: number; skipped: number } {
  const rev = opts.model?.rev
  const baseIds = new Set(fallback.ideas.filter(i => i.base).map(i => i.id))
  const saved: Idea[] = []
  let skipped = 0
  for (const d of data.ideas) {
    try {
      if (!d || d.house !== house || baseIds.has(d.id)) continue
      let idea = readIdea(d.state)
      if (!idea || idea.id !== d.id) { skipped++; note(`idea ${String(d?.id)} could not be read; skipped`); continue }
      // made against another version of the house: what no longer exists is dropped
      if (rev != null && d.rev !== rev && opts.model?.house) idea = reconcileIdea(opts.model as ConfirmedModel, idea).idea
      opts.check?.(idea)
      saved.push(idea)
    } catch (e) { skipped++; note(`idea ${String(d?.id)} could not be shown; skipped`, e) }
  }
  saved.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1))
  const savedIds = new Set(saved.map(i => i.id))
  const ideas = [...fallback.ideas.filter(i => !savedIds.has(i.id)), ...saved]
  const want = data.meta?.activeIdeaId
  const activeIdeaId = want && ideas.some(i => i.id === want) ? want : fallback.activeIdeaId
  return { design: saved.length || activeIdeaId !== fallback.activeIdeaId ? { activeIdeaId, ideas } : fallback, read: saved.length, skipped }
}

// ---- writing -----------------------------------------------------------------------------------

/** Codes with which the database says "never, for this viewer": her account layer is dropped for the visit. */
const REFUSED = new Set(['invalid_argument', 'not_granted', 'revoked', 'capability_disabled', 'capability_removed'])

/**
 * A DesignStore over the layers (for createDesignSaveQueue). The base idea is never written. This
 * browser is written first, at once; her account after it. A write counts as done when one layer
 * has it, unless her account failed for a passing reason: then the queue tries again, and this
 * browser already has the change meanwhile. When her account refuses her writes for good, this
 * browser goes on alone and `onFallback` is told.
 */
function houseStore(layers: { device: Layer | null; account: Layer | null }, house: string, opts: LoadOptions, design: Design, now: () => string): DesignStore {
  let { device, account } = layers
  const revs = new Map<Id, number>()
  const modelRev = opts.model?.rev ?? null
  let active: Id | null = design.activeIdeaId
  const run = async (f: (l: Layer) => Promise<void>) => {
    let kept = false, failed: unknown = null
    if (device) { try { await f(device); kept = true } catch (e) { failed = e; note('this browser could not keep the change', e) } }
    if (account) {
      try { await f(account); kept = true } catch (e) {
        const code = (e as { dbCode?: string }).dbCode
        if (code && REFUSED.has(code)) {
          // refused for good (no write access here): this browser goes on alone
          account = null
          note('her part of the database cannot be written; keeping the furnishing in this browser', e)
          opts.onFallback?.(device ? 'device' : null)
        } else throw e
      }
    }
    if (!kept) throw failed ?? new StoreError('unavailable', 'nothing can be kept', UNAVAILABLE)
  }
  const doc = (idea: Idea, t: string): SavedIdea => ({ id: idea.id, name: idea.name, created: idea.createdAt, state: idea, rev: idea.modelRev ?? modelRev ?? 0, house, updated: t })
  return {
    async putDesign(_projectId, idea): Promise<PutDesignResult> {
      const rev = (revs.get(idea.id) ?? 0) + 1
      revs.set(idea.id, rev)
      if (!idea.base) {
        const clean: Idea = { ...idea }
        delete clean.base
        const d = doc(clean, now())
        await run(l => l.putIdea(d))
      }
      return { rev, modelRev, stale: false }
    },
    async deleteDesign(_projectId, ideaId) {
      revs.delete(ideaId)
      const t = now()
      await run(l => l.deleteIdea(ideaId, t))
    },
    async setActiveDesign(_projectId, ideaId) {
      active = ideaId
      const m: Meta = { activeIdeaId: active, rev: modelRev ?? 0, updated: now() }
      await run(l => l.putMeta(m))
    },
  }
}
