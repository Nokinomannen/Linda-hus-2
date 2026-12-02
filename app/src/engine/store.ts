// Variants of a home: named sets of edits on top of the model. The model itself is never changed;
// editing while the model is shown starts a new variant.
//
// This is the engine's working copy, in memory only, with undo and redo. It does not load or save
// anything: the studio page fills it from the project's design (openVariants) and writes every
// change back through the ProjectStore (features/studio/design). One variant is one Idea of the
// project, with the same id.
//
// The rules of the ideas:
//   - A variant with `base` ("Som det ser ut i dag") is locked. An edit while it is shown makes a
//     full copy of it ("Min idé") and changes the copy, in one undo step. Undoing that step drops
//     the copy and shows the base again; redo brings the copy back.
//   - "Möblera åt mig" edits in an idea of its own (editInSuggestion), so it never writes over
//     what the customer chose herself.
//   - Undo and redo are kept per idea: switching ideas keeps both stacks. The gift build keeps
//     them in the browser too (features/studio/design/undoSave.ts) and hands them back on open.
import { useSyncExternalStore } from 'react'
import { newId } from '../core/model/ids'
import { emptyState, migrateState, pruneRemoved, type VariantState } from './building'

export interface Variant {
  id: string
  name: string
  created: string
  /** when it was made, in full (ISO time): kept when an undone copy comes back, so the list order stays */
  createdAt?: string
  state: VariantState
  /** "Som det ser ut i dag": the locked base an edit copies from instead of changing it */
  base?: boolean
  /** made by "Möblera åt mig": the next suggestion replaces it; the customer's own edit makes it hers */
  suggestion?: boolean
}

/** How the newest change came about, so the host can tell an undo from an edit and label it. */
export type EditCause = 'user' | 'auto_furnish' | 'style' | 'link_import' | 'undo' | 'redo'

/** One idea's undo and redo. */
export interface History {
  past: VariantState[]
  future: VariantState[]
  /**
   * The idea was made by its first edit, copied from this one (id null: from the bare drawing).
   * The first entry of `past` is that step: undoing it removes the copy and shows this one again.
   */
  from?: { id: string | null }
  /**
   * Copies made from this idea and then undone, newest first. Each one's own state is an entry of
   * `future` (the same object): redo of that entry brings the copy back where it was.
   */
  undone?: Undone[]
}

/** A copy that was undone, waiting on the idea it came from for redo. */
export interface Undone { variant: Variant; history: History; index: number }

export interface VariantStore {
  variants: Variant[]
  activeId: string | null
  /** undo and redo per idea, by variant id */
  history: Record<string, History>
  /** the active idea's undo steps (history[activeId].past); empty when none is shown */
  past: VariantState[]
  /** the active idea's redo steps (history[activeId].future) */
  future: VariantState[]
  /** what made the newest snapshot */
  cause: EditCause
}

type Core = Omit<VariantStore, 'past' | 'future'>

/** Steps kept per idea. */
const LIMIT = 100
const NONE: VariantState[] = []
const noHistory = (): History => ({ past: [], future: [] })

/** The store with `past` and `future` pointing at the active idea's stacks. */
function make(s: Core): VariantStore {
  const h = s.activeId ? s.history[s.activeId] : undefined
  return { variants: s.variants, activeId: s.activeId, history: s.history, cause: s.cause, past: h?.past ?? NONE, future: h?.future ?? NONE }
}

let projectId = ''
let store: VariantStore = make({ variants: [], activeId: null, history: {}, cause: 'user' })
const listeners = new Set<() => void>()

/**
 * The newest step when it may take more of the same: a run of nudges or turns of one piece with
 * the keys is one undo step while the presses come within MERGE_MS of each other. Any other change
 * of the store ends the run.
 */
let merging: { key: string; id: string; t: number } | null = null
const MERGE_MS = 1000

function set(next: Core) {
  merging = null
  store = make(next)
  listeners.forEach(l => l())
}

/** The time stamps of a new variant. */
const born = () => { const t = new Date().toISOString(); return { created: t.slice(0, 10), createdAt: t } }

/** A name no other variant has: `name`, else "name 2", "name 3" and so on. */
function freeName(name: string, variants: Variant[] = store.variants) {
  const taken = new Set(variants.map(v => v.name))
  if (!taken.has(name)) return name
  for (let n = 2; ; n++) if (!taken.has(`${name} ${n}`)) return `${name} ${n}`
}

/**
 * Open a project's variants: the ones given, with nothing to undo unless `initial.history` brings
 * steps kept from an earlier visit (by variant id; steps of a variant not given, or of the locked
 * base, are left out). Called by the studio page when a project is shown and again when its design
 * is replaced from outside (a reload, a reconcile).
 */
export function openVariants(id: string, initial: { variants: Variant[]; activeId: string | null; history?: Record<string, History> } = { variants: [], activeId: null }, opts: { /** false: nobody is told (the caller is rendering and reads the store itself) */ notify?: boolean } = {}) {
  projectId = id
  const history: Record<string, History> = {}
  for (const v of initial.variants) {
    const h = initial.history?.[v.id]
    if (!h || v.base || (!h.past.length && !h.future.length)) continue
    history[v.id] = { past: h.past.slice(-LIMIT).map(migrateState), future: h.future.slice(0, LIMIT).map(migrateState), ...(h.from && h.past.length <= LIMIT ? { from: h.from } : {}) }
  }
  const next: Core = { variants: initial.variants.map(v => ({ ...v, state: migrateState(v.state) })), activeId: initial.activeId, history, cause: 'user' }
  if (opts.notify === false) store = make(next)
  else set(next)
}

/** The whole working copy: what a host compares between two changes. */
export const variantsSnapshot = () => store

const subscribe = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb) } }

export function useVariants() {
  return useSyncExternalStore(subscribe, variantsSnapshot, variantsSnapshot)
}

/** For code outside React (the save bridge, tests). Returns the function that stops it. */
export const watchVariants = subscribe

export const activeVariant = () => store.variants.find(v => v.id === store.activeId) ?? null

/** The locked base idea ("Som det ser ut i dag"), or null when the project has none. */
export const baseVariant = (): Variant | null => store.variants.find(v => v.base) ?? null

/**
 * A new idea, shown at once. Without `from` it starts as a copy of the idea that is shown, else of
 * the base, else empty, so nothing the home already has goes missing.
 */
export function createVariant(name?: string, from?: VariantState) {
  const src = from ?? activeVariant()?.state ?? baseVariant()?.state
  const v: Variant = { id: newId('idea'), name: name ?? freeName(`Idé ${store.variants.length + 1}`), ...born(), state: src ? structuredClone(src) : emptyState() }
  set({ ...store, variants: [...store.variants, v], activeId: v.id, cause: 'user' })
  return v
}

/** Shows another idea. Both ideas keep their undo and redo. */
export function selectVariant(id: string | null) {
  set({ ...store, activeId: id, cause: 'user' })
}

/**
 * The base keeps its name: it is the home as it is. A name she gives makes the idea hers: a
 * suggestion is no longer replaced by the next one, and undoing the step that made a copy leaves
 * the named idea in the list (as it was when copied) instead of removing it.
 */
export function renameVariant(id: string, name: string) {
  const v = store.variants.find(x => x.id === id)
  if (!v || v.base || v.name === name) return
  const h = store.history[id]
  const history = h?.from ? { ...store.history, [id]: { past: h.past, future: h.future, ...(h.undone ? { undone: h.undone } : {}) } } : store.history
  set({ ...store, variants: store.variants.map(x => (x.id === id ? { ...x, name, suggestion: undefined } : x)), history, cause: 'user' })
}

/** Removes an idea and its undo steps; when it was shown, the base is shown instead. The base cannot be removed. */
export function deleteVariant(id: string) {
  if (store.variants.find(v => v.id === id)?.base) return
  const history: Record<string, History> = {}
  for (const [k, h] of Object.entries(store.history)) {
    if (k === id) continue
    // a copy of this idea that waits for redo somewhere goes with it
    const gone = h.undone?.find(u => u.variant.id === id)
    history[k] = gone ? { ...h, future: h.future.filter(f => f !== gone.variant.state), undone: h.undone!.filter(u => u !== gone) } : h
  }
  set({ ...store, variants: store.variants.filter(v => v.id !== id), activeId: store.activeId === id ? (baseVariant()?.id ?? null) : store.activeId, history, cause: 'user' })
}

/**
 * Applies `fn` to a full copy of `src` (the active variant, the base, or null for nothing) as a new
 * variant named `name`, and shows it. One undo step: undoing it removes the copy and shows `src`.
 */
function editInCopy(src: Variant | null, name: string, fn: (s: VariantState) => void, cause: EditCause, extra: Partial<Variant> = {}): string {
  const state = src ? structuredClone(src.state) : emptyState()
  fn(state)
  pruneRemoved(state)
  const v: Variant = { id: newId('idea'), name: freeName(name), ...born(), state, ...extra }
  const history: Record<string, History> = { ...store.history, [v.id]: { past: [src ? src.state : emptyState()], future: [], from: { id: src?.id ?? null } } }
  // a new edit starts a new line of steps: what waited for redo on the source is gone. The locked
  // base is never changed itself, so a copy undone from it can still come back by redo there.
  if (src && history[src.id] && !src.base) history[src.id] = { ...history[src.id], future: [], undone: undefined }
  set({ ...store, variants: [...store.variants, v], activeId: v.id, history, cause })
  return v.name
}

/** Applies `fn` to variant `v` as one undo step, with `patch` merged into the variant. */
function editIn(v: Variant, fn: (s: VariantState) => void, cause: EditCause, patch: Partial<Variant> = {}) {
  const before = structuredClone(v.state)
  const after = structuredClone(v.state)
  fn(after)
  pruneRemoved(after)
  const h = store.history[v.id] ?? noHistory()
  // past the limit the oldest step goes; when that was the copy's making, undo no longer removes it
  const full = h.past.length >= LIMIT
  set({
    ...store,
    variants: store.variants.map(x => (x.id === v.id ? { ...x, state: after, ...patch } : x)),
    history: { ...store.history, [v.id]: { past: [...h.past.slice(-(LIMIT - 1)), before], future: [], ...(h.from && !full ? { from: h.from } : {}) } },
    cause,
  })
}

/**
 * The run of merged steps stays open from now: the house build calls it once the picture shows the
 * last step, so "close in time" counts from what she saw (a slow frame does not split two taps).
 */
export function keepMergeOpen() { if (merging) merging = { ...merging, t: Date.now() } }

/** The name of the copy the first edit on the locked base makes; the house build calls it "Mitt hus". */
let firstIdeaName = 'Min idé'
export function setFirstIdeaName(name: string) { firstIdeaName = name }

/**
 * Apply an edit to the active variant, creating one first if the drawing is shown. One call is one
 * undo step, however much it changes. Returns the variant's name.
 *
 * With the locked base shown the edit goes into a full copy of it, "Min idé" ("Min idé 2" when
 * that name is taken).
 */
export function edit(fn: (s: VariantState) => void, cause: EditCause = 'user', opts: { /** a run of steps with the same key, close in time, is one undo step */ merge?: string; /** how close in time (ms; default MERGE_MS) */ mergeMs?: number } = {}): string {
  const name = editStep(fn, cause, opts.merge, opts.mergeMs ?? MERGE_MS)
  if (opts.merge && store.activeId) merging = { key: opts.merge, id: store.activeId, t: Date.now() }
  return name
}

function editStep(fn: (s: VariantState) => void, cause: EditCause, merge: string | undefined, mergeMs: number): string {
  const v = activeVariant()
  const h = v ? store.history[v.id] : undefined
  if (v && !v.base && merge && merging && merging.key === merge && merging.id === v.id && Date.now() - merging.t < mergeMs && h?.past.length && !h.future.length) {
    // more of the same step: the state changes, the undo stack does not
    const after = structuredClone(v.state)
    fn(after)
    pruneRemoved(after)
    set({ ...store, variants: store.variants.map(x => (x.id === v.id ? { ...x, state: after } : x)), cause })
    return v.name
  }
  if (v?.base) return editInCopy(v, firstIdeaName, fn, cause)
  if (!v) {
    // a first edit on the drawing makes the idea and changes it in one step; undo leaves the empty idea
    const after = emptyState()
    fn(after)
    pruneRemoved(after)
    const made: Variant = { id: newId('idea'), name: `Idé ${store.variants.length + 1}`, ...born(), state: after }
    set({ ...store, variants: [...store.variants, made], activeId: made.id, history: { ...store.history, [made.id]: { past: [emptyState()], future: [] } }, cause })
    return made.name
  }
  // the customer's own edit makes a suggestion hers: the next suggestion will not replace it
  const mine = !!v.suggestion && cause !== 'auto_furnish' && cause !== 'style'
  editIn(v, fn, cause, mine ? { suggestion: undefined } : {})
  return v.name
}

/**
 * Apply an edit made by a suggestion ("Möblera åt mig", a style pack) in an idea of its own, named
 * `name`. With a suggestion shown that one is changed (and renamed to `name`); otherwise a full
 * copy of the idea that is shown, else of the base, is made with `suggestion: true`. Either way it
 * is one undo step. Returns the variant's name.
 */
export function editInSuggestion(name: string, fn: (s: VariantState) => void, cause: EditCause): string {
  const v = activeVariant()
  if (v?.suggestion && !v.base) {
    const label = v.name === name ? name : freeName(name, store.variants.filter(x => x.id !== v.id))
    editIn(v, fn, cause, { name: label })
    return label
  }
  const src = v ?? baseVariant()
  if (!src) {
    // nothing to copy and nowhere to go back to: like a first edit, the idea is made and changed
    // in one step, and undo leaves it empty (so redo still has an idea to bring the step back in)
    const after = emptyState()
    fn(after)
    pruneRemoved(after)
    const made: Variant = { id: newId('idea'), name: freeName(name), ...born(), state: after, suggestion: true }
    set({ ...store, variants: [...store.variants, made], activeId: made.id, history: { ...store.history, [made.id]: { past: [emptyState()], future: [] } }, cause })
    return made.name
  }
  return editInCopy(src, name, fn, cause, { suggestion: true })
}

const historyOf = (id: string | null) => (id ? store.history[id] : undefined)

/** Whether the active variant has a step to undo. */
export const canUndo = (): boolean => !!activeVariant() && store.past.length > 0

/** Whether the active variant has a step to redo. */
export const canRedo = (): boolean => !!activeVariant() && store.future.length > 0

export function undo() {
  const v = activeVariant()
  const h = historyOf(store.activeId)
  if (!v || !h || !h.past.length) return
  if (!(h.from && h.past.length === 1)) {
    const prev = h.past[h.past.length - 1]
    set({ ...store, variants: store.variants.map(x => (x.id === v.id ? { ...x, state: prev } : x)), history: { ...store.history, [v.id]: { ...h, past: h.past.slice(0, -1), future: [v.state, ...h.future] } }, cause: 'undo' })
    return
  }
  // the step that made this copy: the copy goes, and the idea it came from is shown again
  const index = store.variants.indexOf(v)
  const from = h.from.id
  const back = from && store.variants.some(x => x.id === from) ? from : (baseVariant()?.id ?? null)
  const history: Record<string, History> = {}
  for (const [k, x] of Object.entries(store.history)) if (k !== v.id) history[k] = x
  if (back) { const b = history[back] ?? noHistory(); history[back] = { ...b, future: [v.state, ...b.future], undone: [{ variant: v, history: h, index }, ...(b.undone ?? [])] } }
  set({ ...store, variants: store.variants.filter(x => x.id !== v.id), activeId: back, history, cause: 'undo' })
}

export function redo() {
  const v = activeVariant()
  const h = historyOf(store.activeId)
  if (!v || !h || !h.future.length) return
  const u = h.undone?.find(x => x.variant.state === h.future[0])
  if (!u) {
    // the locked base never takes another idea's state: a step there that brings no copy back is dropped
    if (v.base) { set({ ...store, history: { ...store.history, [v.id]: { ...h, future: h.future.slice(1) } }, cause: 'redo' }); return }
    const next = h.future[0]
    set({ ...store, variants: store.variants.map(x => (x.id === v.id ? { ...x, state: next } : x)), history: { ...store.history, [v.id]: { ...h, past: [...h.past, v.state], future: h.future.slice(1) } }, cause: 'redo' })
    return
  }
  // the copy that was undone comes back where it was, with its own steps
  const { variant, history: steps, index } = u
  const variants = [...store.variants]
  variants.splice(Math.min(index, variants.length), 0, variant)
  const left = h.undone!.filter(x => x !== u)
  const { undone: _u, ...rest } = h // eslint-disable-line @typescript-eslint/no-unused-vars
  set({ ...store, variants, activeId: variant.id, history: { ...store.history, [v.id]: { ...rest, future: h.future.slice(1), ...(left.length ? { undone: left } : {}) }, [variant.id]: steps }, cause: 'redo' })
}

export function importVariant(json: string) {
  const v = JSON.parse(json) as Partial<Variant>
  if (!v.state || typeof v.state !== 'object') throw new Error('Filen innehåller ingen idé.')
  return createVariant(v.name ? `${v.name} (importerad)` : undefined, migrateState({ ...emptyState(), ...v.state }))
}

export const exportVariant = (v: Variant) => JSON.stringify({ name: v.name, created: v.created, project: projectId, state: v.state }, null, 2)
