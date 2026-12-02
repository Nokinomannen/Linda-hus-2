// The studio's save queue: one write at a time per project, each naming the revision the one
// before it returned, only the newest state of an idea written, and a failed write tried again.
import { describe, expect, it } from 'vitest'
import type { Idea } from '../../../src/core/model'
import { ConflictError, StoreError, type ProjectStore, type PutDesignResult } from '../../../src/core/storage'
import { createMemoryDriver } from '../../../src/core/storage/memoryDriver'
import { createDesignSaveQueue, type DesignStore, type QueueState } from '../../../src/features/studio/design/saveQueue'
import { readSample } from '../model/helpers'

const idea = (id: string, name: string, modelRev = 1): Idea => ({
  id, name, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', createdBy: 'user', modelRev,
  furniture: [], fixtureOverrides: {}, surfaces: [], garden: [],
})

async function setup() {
  const store = createMemoryDriver()
  const project = readSample('lagenhet-3rok')
  project.design = { activeIdeaId: null, ideas: [] }
  const stored = await store.createProject(project)
  return { store, id: project.meta.id, modelRev: project.model!.rev, revs: stored.designRevs }
}

/** Wraps a store: counts what is in flight at once and can be told to fail or to wait. */
function instrumented(store: ProjectStore) {
  let inFlight = 0, maxInFlight = 0
  const log: string[] = []
  let failNext = 0
  let gate: Promise<void> | null = null
  const wrap = async <T>(label: string, fn: () => Promise<T>): Promise<T> => {
    inFlight++; maxInFlight = Math.max(maxInFlight, inFlight)
    try {
      if (gate) await gate
      if (failNext > 0) { failNext--; throw new StoreError('unavailable', 'offline', 'Ingen kontakt med servern just nu.') }
      const r = await fn()
      log.push(label)
      return r
    } finally { inFlight-- }
  }
  const s: DesignStore = {
    putDesign: (p, i, base) => wrap(`put ${i.id} ${i.name} @${base}`, () => store.putDesign(p, i, base)),
    deleteDesign: (p, i) => wrap(`delete ${i}`, () => store.deleteDesign(p, i)),
    setActiveDesign: (p, i) => wrap(`active ${i}`, () => store.setActiveDesign(p, i)),
  }
  return { s, log, max: () => maxInFlight, fail: (n: number) => { failNext = n }, hold: () => { let open!: () => void; gate = new Promise<void>(r => { open = r }); return () => { gate = null; open() } } }
}

describe('design save queue', () => {
  it('writes one thing at a time, each on the revision the one before returned', async () => {
    const { store, id, modelRev } = await setup()
    const w = instrumented(store)
    const states: QueueState[] = []
    const q = createDesignSaveQueue({ store: w.s, projectId: id, onState: s => states.push(s) })
    q.put(idea('idea_a', 'ett', modelRev))
    await q.idle()
    q.put(idea('idea_a', 'två', modelRev))
    q.put(idea('idea_b', 'annan', modelRev))
    q.setActive('idea_b')
    await q.idle()
    expect(w.max()).toBe(1)
    expect(w.log).toEqual(['put idea_a ett @null', 'put idea_a två @1', 'put idea_b annan @null', 'active idea_b'])
    expect(states.at(-1)).toBe('saved')
    const stored = (await store.getProject(id))!
    expect(stored.project.design.ideas.map(i => i.name)).toEqual(['två', 'annan'])
    expect(stored.project.design.activeIdeaId).toBe('idea_b')
    expect(stored.designRevs).toEqual({ idea_a: 2, idea_b: 1 })
  })

  it('keeps only the newest state of an idea while a write is under way', async () => {
    const { store, id, modelRev } = await setup()
    const w = instrumented(store)
    const q = createDesignSaveQueue({ store: w.s, projectId: id })
    const release = w.hold()
    q.put(idea('idea_a', 'v1', modelRev))
    // twenty quick moves of a sofa while the first write waits for the store
    for (let i = 2; i <= 21; i++) q.put(idea('idea_a', `v${i}`, modelRev))
    expect(q.state()).toBe('saving')
    release()
    await q.idle()
    expect(w.log).toEqual(['put idea_a v1 @null', 'put idea_a v21 @1'])
    expect((await store.getDesign(id, 'idea_a'))!.idea.name).toBe('v21')
    expect(q.writes()).toBe(2)
  })

  it('two projects each have their own queue and never touch each other', async () => {
    const store = createMemoryDriver()
    const a = readSample('lagenhet-3rok'), b = readSample('enplansvilla')
    a.design = { activeIdeaId: null, ideas: [] }; b.design = { activeIdeaId: null, ideas: [] }
    await store.createProject(a); await store.createProject(b)
    const qa = createDesignSaveQueue({ store, projectId: a.meta.id }), qb = createDesignSaveQueue({ store, projectId: b.meta.id })
    qa.put(idea('idea_x', 'i lägenheten', a.model!.rev)); qb.put(idea('idea_x', 'i villan', b.model!.rev))
    await Promise.all([qa.idle(), qb.idle()])
    expect((await store.getDesign(a.meta.id, 'idea_x'))!.idea.name).toBe('i lägenheten')
    expect((await store.getDesign(b.meta.id, 'idea_x'))!.idea.name).toBe('i villan')
  })

  it('continues from the revisions the project was loaded with', async () => {
    const store = createMemoryDriver()
    const project = readSample('lagenhet-3rok')
    const stored = await store.createProject(project)
    const first = project.design.ideas[0]
    const q = createDesignSaveQueue({ store, projectId: project.meta.id, revs: stored.designRevs })
    q.put({ ...first, name: 'Omdöpt' })
    await q.idle()
    expect(q.state()).toBe('saved')
    expect((await store.getDesign(project.meta.id, first.id))!).toMatchObject({ rev: 2, idea: { name: 'Omdöpt' } })
  })

  it('a failed write is reported, kept and written on retry, with newer changes on top', async () => {
    const { store, id, modelRev } = await setup()
    const w = instrumented(store)
    const seen: [QueueState, string | undefined][] = []
    const q = createDesignSaveQueue({ store: w.s, projectId: id, onState: (s, m) => seen.push([s, m]), retryDelay: () => 60_000 })
    w.fail(1)
    q.put(idea('idea_a', 'första', modelRev))
    await q.idle()
    expect(q.state()).toBe('failed')
    expect(seen.at(-1)).toEqual(['failed', 'Ingen kontakt med servern just nu.'])
    expect(await store.getDesign(id, 'idea_a')).toBeNull()
    q.put(idea('idea_a', 'andra', modelRev))
    expect(q.state()).toBe('failed')
    q.retry()
    await q.idle()
    expect(q.state()).toBe('saved')
    expect((await store.getDesign(id, 'idea_a'))!.idea.name).toBe('andra')
    q.dispose()
  })

  it('a removed idea is not written again, and removing wins over a waiting write', async () => {
    const { store, id, modelRev } = await setup()
    const w = instrumented(store)
    const q = createDesignSaveQueue({ store: w.s, projectId: id })
    q.put(idea('idea_a', 'kvar', modelRev))
    await q.idle()
    const release = w.hold()
    q.put(idea('idea_a', 'ändrad', modelRev))
    q.put(idea('idea_b', 'ny', modelRev))
    q.remove('idea_b')
    q.remove('idea_a')
    release()
    await q.idle()
    expect((await store.getProject(id))!.project.design.ideas).toEqual([])
    expect(w.log.filter(l => l.startsWith('put idea_b'))).toEqual([])
  })

  it('writes on top when the store has a newer revision of the idea than the queue knew', async () => {
    const { store, id, modelRev } = await setup()
    const q = createDesignSaveQueue({ store, projectId: id })
    q.put(idea('idea_a', 'härifrån', modelRev))
    await q.idle()
    // an answer that never arrived: the store is one revision ahead of what the queue believes
    await store.putDesign(id, idea('idea_a', 'tappat svar', modelRev), 1)
    await expect(store.putDesign(id, idea('idea_a', 'x', modelRev), 1)).rejects.toBeInstanceOf(ConflictError)
    q.put(idea('idea_a', 'nyast', modelRev))
    await q.idle()
    expect(q.state()).toBe('saved')
    expect((await store.getDesign(id, 'idea_a'))!).toMatchObject({ rev: 3, idea: { name: 'nyast' } })
  })

  it('hands a stale idea to onStale and saves what it returns', async () => {
    const { store, id, modelRev } = await setup()
    const stale: PutDesignResult[] = []
    const q = createDesignSaveQueue({
      store, projectId: id,
      onStale: (i, r) => { stale.push(r); return { ...i, name: 'avstämd', modelRev: r.modelRev! } },
    })
    q.put(idea('idea_a', 'gammal modell', modelRev - 1))
    await q.idle()
    expect(stale).toHaveLength(1)
    expect((await store.getDesign(id, 'idea_a'))!).toMatchObject({ rev: 2, idea: { name: 'avstämd', modelRev } })
  })

  it('gives up on a project that is gone', async () => {
    const { store, id, modelRev } = await setup()
    await store.deleteProject(id)
    const q = createDesignSaveQueue({ store, projectId: id })
    q.put(idea('idea_a', 'x', modelRev))
    await q.idle()
    expect(q.state()).toBe('failed')
    q.retry()
    await q.idle()
    expect(q.writes()).toBe(0)
  })
})
