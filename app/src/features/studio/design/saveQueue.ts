// The studio's saves, one project at a time and one write at a time.
//
// Design changes arrive faster than saves finish, and two writes of one idea in flight end in a
// ConflictError (docs/produkt/KONTRAKT.md). So every change goes into this queue: it writes one
// thing at a time, each write naming the revision the one before it returned, and it keeps only
// the newest state of each idea, so ten quick moves of a sofa become one or two writes.
//
// Pure TypeScript: it knows the ProjectStore's interface and nothing about React or the engine.
import type { Id, Idea } from '../../../core/model'
import { ConflictError, StoreError, type ProjectStore, type PutDesignResult } from '../../../core/storage'

export type DesignStore = Pick<ProjectStore, 'putDesign' | 'deleteDesign' | 'setActiveDesign'>

/** saved: nothing waits. saving: a write is under way or waiting its turn. failed: the last write failed and a retry is coming (or `retry()`). */
export type QueueState = 'saved' | 'saving' | 'failed'

export interface DesignSaveQueueOptions {
  store: DesignStore
  projectId: Id
  /** the revision of every idea the store already has (StoredProject.designRevs); ideas not listed are new */
  revs?: Record<Id, number>
  /** called on every change of state; `message` is Swedish and can be shown */
  onState?: (state: QueueState, message?: string) => void
  /**
   * An idea was saved against an older model than the store has now. Return the reconciled idea
   * to have it saved again, or null to leave it.
   */
  onStale?: (idea: Idea, result: PutDesignResult) => Idea | null
  /** milliseconds before the n:th retry (0-based); default 2 s, 5 s, then 15 s */
  retryDelay?: (attempt: number) => number
}

export interface DesignSaveQueue {
  /** save this idea (create it when the store has none with its id); a later put of the same idea replaces one that still waits */
  put(idea: Idea): void
  remove(ideaId: Id): void
  setActive(ideaId: Id | null): void
  /** resolves when nothing waits any more, or when a write has failed and waits for its retry */
  idle(): Promise<void>
  /** try again now instead of waiting for the timer */
  retry(): void
  state(): QueueState
  /** how many writes have reached the store, for tests and statistics */
  writes(): number
  /** stop retrying; what waits is dropped */
  dispose(): void
}

const FAILED = 'Det gick inte att spara just nu. Vi försöker igen om en liten stund.'

export function createDesignSaveQueue(opts: DesignSaveQueueOptions): DesignSaveQueue {
  const { store, projectId } = opts
  const revs: Record<Id, number> = { ...(opts.revs ?? {}) }
  const puts = new Map<Id, Idea>()
  const removes = new Set<Id>()
  let active: { id: Id | null } | null = null
  let running: Promise<void> | null = null
  let state: QueueState = 'saved'
  let attempt = 0
  let timer: ReturnType<typeof setTimeout> | null = null
  let disposed = false
  let written = 0
  const delay = opts.retryDelay ?? (n => [2000, 5000, 15000][Math.min(n, 2)])

  const setState = (s: QueueState, message?: string) => {
    if (s === state && !message) return
    state = s
    opts.onState?.(s, message)
  }
  const waiting = () => puts.size > 0 || removes.size > 0 || active !== null

  async function putOne(idea: Idea): Promise<void> {
    for (let tries = 0; ; tries++) {
      try {
        const r = await store.putDesign(projectId, idea, revs[idea.id] ?? null)
        written++
        revs[idea.id] = r.rev
        if (r.stale && opts.onStale) {
          const fixed = opts.onStale(idea, r)
          // a newer state of the idea may have come in meanwhile; it wins
          if (fixed && !puts.has(idea.id) && !removes.has(idea.id)) puts.set(idea.id, fixed)
        }
        return
      } catch (e) {
        // The studio is the only writer of an idea, and what it holds is the newest state of it.
        // Another revision in the store means an earlier write of ours landed without its answer
        // reaching us (a dropped connection) or another tab saved: ours is written on top, on purpose.
        if (e instanceof ConflictError && e.what === 'design' && tries < 2) {
          if (e.latestRev == null) delete revs[idea.id]
          else revs[idea.id] = e.latestRev
          continue
        }
        throw e
      }
    }
  }

  async function run(): Promise<void> {
    while (waiting() && !disposed) {
      setState('saving')
      // ideas first (the active one must exist before it is named), then removals, then which is active
      const next = puts.entries().next()
      try {
        if (!next.done) {
          const [id, idea] = next.value
          puts.delete(id)
          try { await putOne(idea) } catch (e) { if (!puts.has(id) && !removes.has(id)) puts.set(id, idea); throw e }
        } else if (removes.size) {
          const id = removes.values().next().value as Id
          await store.deleteDesign(projectId, id)
          written++
          removes.delete(id)
          delete revs[id]
        } else if (active) {
          const a = active
          await store.setActiveDesign(projectId, a.id)
          written++
          if (active === a) active = null
        }
        attempt = 0
      } catch (e) {
        if (disposed) return
        const gone = e instanceof StoreError && e.code === 'not_found'
        setState('failed', e instanceof StoreError ? e.userMessage : FAILED)
        // a project that no longer exists will not come back: nothing to retry
        if (gone) { puts.clear(); removes.clear(); active = null; return }
        timer = setTimeout(() => { timer = null; start() }, delay(attempt++))
        return
      }
    }
    if (!disposed) setState('saved')
  }

  function start() {
    if (running || disposed || !waiting()) return
    if (timer) { clearTimeout(timer); timer = null }
    running = run().finally(() => { running = null; if (state !== 'failed') start() })
  }

  return {
    put(idea) { removes.delete(idea.id); puts.set(idea.id, idea); if (state !== 'failed') setState('saving'); if (!timer) start() },
    remove(ideaId) { puts.delete(ideaId); removes.add(ideaId); if (active?.id === ideaId) active = null; if (state !== 'failed') setState('saving'); if (!timer) start() },
    setActive(ideaId) { active = { id: ideaId }; if (state !== 'failed') setState('saving'); if (!timer) start() },
    async idle() { while (running) await running },
    retry() { attempt = 0; if (timer) { clearTimeout(timer); timer = null } start() },
    state: () => state,
    writes: () => written,
    dispose() { disposed = true; if (timer) clearTimeout(timer); timer = null; puts.clear(); removes.clear(); active = null },
  }
}
