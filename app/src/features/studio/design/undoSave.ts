// Ångra after a reload: each idea's undo and redo steps kept in this browser, next to the ideas
// themselves (houseSave.ts), so a reload on the same device can still undo what was done before it.
//
// localStorage, one key per project: { [idea id]: UndoRecord }. A record holds the idea's last
// UNDO_STEPS steps each way (whole states of the engine's working copy, engine/store) and a print
// of the idea as it was saved with them. When the idea that comes back on the next visit is not
// that idea any more (changed on another device through the shared store, reconciled with a newer
// plan) its steps are dropped rather than applied to something they were not made on.
//
// Every read and write is wrapped: private mode, blocked site data or a full storage only mean
// there is nothing to undo after a reload. Pure TypeScript: no React, no three.js.
import type { Design, Idea } from '../../../core/model'
import { migrateState, type VariantState } from '../../../engine/building'
import type { History, Variant } from '../../../engine/store'

/** Steps kept each way per idea. */
export const UNDO_STEPS = 50

/** One idea's steps as they are kept. */
export interface UndoRecord {
  v: 1
  /** the model revision the steps were made against */
  rev: number
  /** ideaPrint of the idea as it was saved after the newest step */
  print: string
  past: VariantState[]
  future: VariantState[]
  /** the idea was made by its first step, copied from this one (see engine/store History.from) */
  from?: { id: string | null }
  /** when it was last changed, in this keeper's order: the steps changed longest ago go first */
  t?: number
}

/** The part of Storage used here, so tests can hand in their own. */
export type KeyValue = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export const undoKey = (projectId: string) => `planvy.hus.${projectId}.undo.v1`

const note = (message: string, e?: unknown) => { try { console.info(`[huset] ${message}`, e instanceof Error ? e.message : e ?? '') } catch { /* no console */ } }

/** JSON with the keys of every object in order, and without `base`: the same idea gives the same text however it was stored. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(x => (x === undefined ? 'null' : canonical(x))).join(',')}]`
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    return `{${Object.keys(o).filter(k => o[k] !== undefined && k !== 'base').sort().map(k => `${JSON.stringify(k)}:${canonical(o[k])}`).join(',')}}`
  }
  return JSON.stringify(v) ?? 'null'
}

/** A short print of an idea: equal for the same idea read back from storage, different after any change. */
export function ideaPrint(idea: Idea): string {
  const s = canonical(idea)
  // cyrb53: two 32-bit lanes, enough to tell two versions of one idea apart
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 2654435761)
    h2 = Math.imul(h2 ^ c, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return `${s.length.toString(36)}.${(h2 >>> 0).toString(36)}.${(h1 >>> 0).toString(36)}`
}

/**
 * An idea's steps to keep, or null when there is nothing to undo or redo. Copies that were undone
 * from this idea and wait here for redo are not kept (they would have to come back as ideas of
 * their own), and neither are their places in `future`.
 */
export function recordOf(h: History | undefined, idea: Idea, rev: number): UndoRecord | null {
  if (!h) return null
  const waiting = new Set((h.undone ?? []).map(u => u.variant.state))
  const future = h.future.filter(s => !waiting.has(s)).slice(0, UNDO_STEPS)
  // past the limit the oldest steps go; when one of them was the copy's making, undo no longer removes it
  const cut = h.past.length > UNDO_STEPS
  const past = h.past.slice(-UNDO_STEPS)
  if (!past.length && !future.length) return null
  return { v: 1, rev, print: ideaPrint(idea), past, future, ...(h.from && !cut ? { from: h.from } : {}) }
}

/**
 * The steps to give back to the ideas that were opened: those whose idea is still the one the
 * steps were saved with, on the same model revision. Every other record is left out.
 */
export function historiesFor(records: Record<string, UndoRecord>, design: Design, variants: Pick<Variant, 'id' | 'base'>[], rev: number): Record<string, History> {
  const out: Record<string, History> = {}
  for (const v of variants) {
    const r = records[v.id]
    const idea = design.ideas.find(i => i.id === v.id)
    if (!r || !idea || v.base || r.v !== 1 || r.rev !== rev || !Array.isArray(r.past) || !Array.isArray(r.future)) continue
    if (r.print !== ideaPrint(idea)) continue
    const from = r.from && (r.from.id === null || variants.some(x => x.id === r.from!.id)) ? r.from : undefined
    out[v.id] = { past: r.past.map(migrateState), future: r.future.map(migrateState), ...(from ? { from } : {}) }
  }
  return out
}

/**
 * Characters the undo steps of all projects may take in this browser's storage. The saved ideas
 * share the same quota (about 5 M characters, perhaps less in Safari), and an idea is about 25 K
 * characters, so the steps never get more than a fixed share of it. When an idea does not fit
 * the steps give way altogether (releaseUndoSpace) and keep to a quarter of this from then on.
 */
export const UNDO_BUDGET = 1_200_000

/** Milliseconds after the last change before the steps are written. */
export const UNDO_DELAY_MS = 600

/** Reads and writes the records of one project. */
export interface UndoKeeper {
  read(): Record<string, UndoRecord>
  /** keeps an idea's steps, or forgets them with null; written a moment later, see flush */
  put(ideaId: string, record: UndoRecord | null): void
  /** forgets the steps of every idea not in `ids` */
  keepOnly(ids: Iterable<string>): void
  /** writes what waits now (also done when the page is hidden or left) */
  flush(): void
  /** writes what waits and stops listening; the studio calls it when it closes */
  dispose(): void
}

export interface UndoKeeperOptions {
  /** ms before a put is written; 0 writes at once. Default UNDO_DELAY_MS. */
  delayMs?: number
  /** characters the records may take; default UNDO_BUDGET */
  budget?: number
}

function defaultStorage(): KeyValue | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null }
}

/** The keepers of this page, so the saved ideas can take their space back (releaseUndoSpace). */
const live = new Set<{ release(): void }>()
/** after the ideas ran out of space the steps keep to this share of their budget */
let squeeze = 1

/**
 * Called by the ideas' own storage when an idea does not fit: every project's steps are dropped
 * from `storage` (those of other projects too, where the storage can list its keys) and kept to a
 * quarter of their budget for the rest of the visit. The idea is then written again.
 */
export function releaseUndoSpace(storage: KeyValue): boolean {
  squeeze = Math.min(squeeze, 0.25)
  let freed = false
  for (const k of live) { k.release(); freed = true }
  const s = storage as Partial<Storage>
  try {
    if (typeof s.length === 'number' && typeof s.key === 'function') {
      const keys: string[] = []
      for (let i = 0; i < s.length; i++) { const k = s.key(i); if (k && /^planvy\.hus\..+\.undo\.v1$/.test(k)) keys.push(k) }
      for (const k of keys) { storage.removeItem(k); freed = true }
    }
  } catch { /* cannot list: the live keepers were enough */ }
  return freed
}

const steps = (r: UndoRecord) => r.past.length + r.future.length

/**
 * The records trimmed until their text is at most `budget` characters: the oldest steps of the
 * idea changed longest ago go first, half of them at a time. Returns the text, or null for none.
 */
export function fitUndo(all: Record<string, UndoRecord>, budget: number): string | null {
  for (let tries = 0; tries < 200; tries++) {
    const ids = Object.keys(all)
    if (!ids.length) return null
    const text = JSON.stringify(all)
    if (text.length <= budget) return text
    trimOne(all)
  }
  return null
}

/** Shortens the steps of the idea changed longest ago (the one with the most steps when equal). */
function trimOne(all: Record<string, UndoRecord>) {
  const [id, r] = Object.entries(all).sort((a, b) => (a[1].t ?? 0) - (b[1].t ?? 0) || steps(b[1]) - steps(a[1]))[0]
  if (steps(r) <= 1) { delete all[id]; return }
  const past = r.past.slice(Math.ceil(r.past.length / 2)), future = r.future.slice(0, Math.floor(r.future.length / 2))
  if (!past.length && !future.length) delete all[id]
  else all[id] = { ...r, past, future, ...(past.length < r.past.length ? { from: undefined } : {}) }
}

/**
 * The keeper of a project's steps in this browser; it does nothing where nothing can be kept.
 * The records are read once and kept in memory; a change is written UNDO_DELAY_MS after the last
 * one, so a held arrow key does not parse and write the whole key thirty times a second, and the
 * idea itself (which the save queue writes at once) always gets the space first.
 */
export function undoKeeper(projectId: string, storage: () => KeyValue | null = defaultStorage, opts: UndoKeeperOptions = {}): UndoKeeper {
  const key = undoKey(projectId)
  const s = storage()
  const delay = opts.delayMs ?? UNDO_DELAY_MS
  let mem: Record<string, UndoRecord> | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let dirty = false
  let clock = 0
  const read = (): Record<string, UndoRecord> => {
    if (mem) return mem
    mem = {}
    if (!s) return mem
    try {
      const raw = s.getItem(key)
      if (!raw) return mem
      const v = JSON.parse(raw) as unknown
      if (v && typeof v === 'object' && !Array.isArray(v)) mem = v as Record<string, UndoRecord>
    } catch (e) { note('the undo steps on this device could not be read', e) }
    for (const r of Object.values(mem)) clock = Math.max(clock, r?.t ?? 0)
    return mem
  }
  const write = () => {
    if (timer) { clearTimeout(timer); timer = null }
    if (!dirty || !s) { dirty = false; return }
    dirty = false
    const all = read()
    const budget = Math.floor((opts.budget ?? UNDO_BUDGET) * squeeze)
    // a full storage: the oldest steps go, again and again, until it fits
    for (let tries = 0; tries < 24; tries++) {
      try {
        const text = fitUndo(all, budget)
        if (text) s.setItem(key, text)
        else s.removeItem(key)
        return
      } catch {
        if (!Object.keys(all).length) break
        trimOne(all)
      }
    }
    for (const k of Object.keys(all)) delete all[k]
    try { s.removeItem(key) } catch { /* nothing to remove */ }
    note('the undo steps do not fit on this device; they are not kept')
  }
  const later = () => {
    dirty = true
    if (delay <= 0) { write(); return }
    if (!timer) timer = setTimeout(write, delay)
  }
  const onLeave = () => { try { if (document.visibilityState !== 'visible') write() } catch { write() } }
  const off = () => { try { removeEventListener('pagehide', onLeave); removeEventListener('visibilitychange', onLeave) } catch { /* no window */ } }
  const keeper: UndoKeeper & { release(): void } = {
    read,
    put(ideaId, record) {
      const all = read()
      if (record) all[ideaId] = { ...record, t: ++clock }
      else if (all[ideaId]) delete all[ideaId]
      else return
      later()
    },
    keepOnly(ids) {
      const keep = new Set(ids)
      const all = read()
      const gone = Object.keys(all).filter(k => !keep.has(k))
      if (!gone.length) return
      for (const k of gone) delete all[k]
      later()
    },
    flush: write,
    dispose() { write(); live.delete(keeper); off() },
    release() {
      if (timer) { clearTimeout(timer); timer = null }
      dirty = false
      mem = {}
      try { s?.removeItem(key) } catch { /* nothing to remove */ }
    },
  }
  if (s) {
    live.add(keeper)
    // a reload or a closed tab writes what still waits
    try {
      addEventListener('pagehide', onLeave)
      addEventListener('visibilitychange', onLeave)
    } catch { /* no window (tests) */ }
  }
  return keeper
}
