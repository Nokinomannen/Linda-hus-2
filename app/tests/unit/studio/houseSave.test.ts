// The house's ideas survive a reload: in this browser's storage and, inside the published artifact,
// in her own private part of its database; on start the newer copy wins; and the house from the
// file whenever something is wrong, with the reason in one sentence.
import { describe, expect, it } from 'vitest'
import type { Design, Idea } from '../../../src/core/model'
import { loadHouseDesign, localKey, startNoticeText, type HouseDb, type KeyValue } from '../../../src/features/studio/design/houseSave'
import { createDesignSaveQueue } from '../../../src/features/studio/design/saveQueue'

const NOW = '2026-11-16T10:00:00.000Z'

function idea(id: string, over: Partial<Idea> = {}): Idea {
  return { id, name: id, createdAt: NOW, updatedAt: NOW, createdBy: 'user', modelRev: 1, furniture: [], fixtureOverrides: {}, surfaces: [], garden: [], ...over }
}

/** The design of the project file: the locked base only. */
const fileDesign = (): Design => ({ activeIdeaId: 'idea_today', ideas: [idea('idea_today', { name: 'Som det ser ut i dag', base: true, garden: [] })] })

function memoryStorage(): KeyValue & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return { data, getItem: k => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v) }, removeItem: k => { data.delete(k) } }
}

/** The `db` capability as the platform has it, kept in one map so two "tabs" can share it. */
function fakeDb(docs = new Map<string, Record<string, unknown>>(), fail?: (path: string) => unknown): HouseDb & { docs: Map<string, Record<string, unknown>> } {
  const coll = (c: string) => ({
    doc: (id: string) => ref(`${c}/${id}`),
    async get() {
      // the documents directly in the collection, not the ones nested deeper
      const keys = [...docs.keys()].filter(k => k.startsWith(`${c}/`) && !k.slice(c.length + 1).includes('/'))
      return { docs: keys.map(k => ({ id: k.slice(c.length + 1), exists: true, data: () => structuredClone(docs.get(k)) })) }
    },
  })
  const ref = (path: string): ReturnType<HouseDb['doc']> => ({
    async get() { const d = docs.get(path); return { id: path.split('/').pop()!, exists: !!d, data: () => (d ? structuredClone(d) : undefined) } },
    async set(v: Record<string, unknown>) { const e = fail?.(path); if (e) throw e; docs.set(path, structuredClone(v)) },
    async delete() { docs.delete(path) },
    collection: (name: string) => coll(`${path}/${name}`),
  })
  return { docs, doc: ref }
}
const ME = 'u_me', ROOT = `data/users/${ME}/exempelhus`
const me = { userId: async () => ME }

const noDb = { db: async () => null }

/** Saves `ideas` and the active idea through the store, as the studio page does. */
async function save(store: NonNullable<Awaited<ReturnType<typeof loadHouseDesign>>['store']>, ideas: Idea[], active: string | null) {
  const q = createDesignSaveQueue({ store, projectId: 'p' })
  for (const i of ideas) q.put(i)
  q.setActive(active)
  await q.idle()
  expect(q.state()).toBe('saved')
}

describe('on this device', () => {
  it('a saved design is loaded on top of the file, with the idea that was open', async () => {
    const storage = memoryStorage()
    const first = await loadHouseDesign('exempelhus', fileDesign(), { ...noDb, storage: () => storage, model: { rev: 1 } })
    expect(first.persistence).toBe('device')
    expect(first.design).toEqual(fileDesign())
    const mine = idea('idea_bib', { name: 'Bibliotek', furniture: [{ id: 'furn_1', catalogId: 'soffa', name: 'Soffa', levelId: 'lvl_pt', pose: { at: [1, 2], rotationDeg: 0, elevation: 0 }, size: [2, 0.9], height: 0.8, placedBy: 'user' }] })
    // the base is offered too, as the studio would, and must not be written
    await save(first.store!, [{ ...fileDesign().ideas[0] }, mine], mine.id)

    const again = await loadHouseDesign('exempelhus', fileDesign(), { ...noDb, storage: () => storage, model: { rev: 1 } })
    expect(again.design.activeIdeaId).toBe('idea_bib')
    expect(again.design.ideas.map(i => i.id)).toEqual(['idea_today', 'idea_bib'])
    expect(again.design.ideas[0].base).toBe(true)
    expect(again.design.ideas[1].furniture).toHaveLength(1)
    const stored = JSON.parse(storage.data.get(localKey('exempelhus'))!)
    expect(Object.keys(stored.ideas)).toEqual(['idea_bib'])
  })

  it('a removed idea stays removed', async () => {
    const storage = memoryStorage()
    const r = await loadHouseDesign('exempelhus', fileDesign(), { ...noDb, storage: () => storage })
    await save(r.store!, [idea('idea_a')], 'idea_a')
    await r.store!.deleteDesign('p', 'idea_a')
    const again = await loadHouseDesign('exempelhus', fileDesign(), { ...noDb, storage: () => storage })
    expect(again.design.ideas.map(i => i.id)).toEqual(['idea_today'])
    // the idea that was open is gone: the file's choice is used
    expect(again.design.activeIdeaId).toBe('idea_today')
  })

  it('broken storage gives the house from the file, without an error', async () => {
    const storage = memoryStorage()
    storage.setItem(localKey('exempelhus'), '{not json')
    const r = await loadHouseDesign('exempelhus', fileDesign(), { ...noDb, storage: () => storage })
    expect(r.design).toEqual(fileDesign())
    expect(r.persistence).toBe('device')
    // a stored idea that is not one is skipped, the others are kept
    storage.setItem(localKey('exempelhus'), JSON.stringify({ ideas: { bad: { id: 'bad', house: 'exempelhus', rev: 1, state: { id: 'bad', furniture: 'x' } }, ok: { id: 'ok', house: 'exempelhus', rev: 1, state: idea('ok') } }, meta: { activeIdeaId: 'bad', rev: 1 } }))
    const r2 = await loadHouseDesign('exempelhus', fileDesign(), { ...noDb, storage: () => storage })
    expect(r2.design.ideas.map(i => i.id)).toEqual(['idea_today', 'ok'])
    expect(r2.design.activeIdeaId).toBe('idea_today')
    // and an idea the studio cannot show (the check throws) is skipped as well
    const r3 = await loadHouseDesign('exempelhus', fileDesign(), { ...noDb, storage: () => storage, check: i => { if (i.id === 'ok') throw new Error('no') } })
    expect(r3.design.ideas.map(i => i.id)).toEqual(['idea_today'])
  })

  it('a stored base, or one of another model revision, never replaces the base from the file', async () => {
    const storage = memoryStorage()
    const oldBase = idea('idea_today', { name: 'Gammal', base: true, garden: [{ id: 'g', catalogId: 'kruka', name: 'Kruka', shape: 'box', at: [0, 0], size: [1, 1], rotationDeg: 0, height: 1, placedBy: 'user' }] })
    storage.setItem(localKey('exempelhus'), JSON.stringify({
      ideas: { idea_today: { id: 'idea_today', house: 'exempelhus', rev: 0, state: oldBase }, idea_mine: { id: 'idea_mine', house: 'exempelhus', rev: 0, state: idea('idea_mine', { modelRev: 0 }) } },
      meta: { activeIdeaId: 'idea_mine', rev: 0 },
    }))
    const r = await loadHouseDesign('exempelhus', fileDesign(), { ...noDb, storage: () => storage, model: { rev: 2 } })
    expect(r.design.ideas.map(i => [i.id, i.name])).toEqual([['idea_today', 'Som det ser ut i dag'], ['idea_mine', 'idea_mine']])
    expect(r.design.ideas[0].garden).toEqual([])
    expect(r.design.ideas[1].base).toBeUndefined()
    expect(r.design.activeIdeaId).toBe('idea_mine')
  })

  it('no storage at all: nothing is kept, and the page is told so', async () => {
    const blocked: KeyValue = { getItem: () => null, setItem: () => { throw new Error('blocked') }, removeItem: () => {} }
    const r = await loadHouseDesign('exempelhus', fileDesign(), { ...noDb, storage: () => blocked })
    expect(r).toEqual({ design: fileDesign(), persistence: null, store: null, notice: 'no_storage' })
    expect(startNoticeText('no_storage')).toMatch(/kan inte spara/)
  })

  it('says why she starts from the file: nothing saved, or what was saved could not be read', async () => {
    const storage = memoryStorage()
    const first = await loadHouseDesign('exempelhus', fileDesign(), { ...noDb, storage: () => storage })
    expect(first.notice).toBe('nothing_saved')
    expect(startNoticeText('nothing_saved')).toBe('Jag hittade ingen sparad möblering, så vi börjar som på bilderna.')
    await save(first.store!, [idea('idea_a')], 'idea_a')
    expect((await loadHouseDesign('exempelhus', fileDesign(), { ...noDb, storage: () => storage })).notice).toBeNull()
    storage.setItem(localKey('exempelhus'), '{not json')
    const broken = await loadHouseDesign('exempelhus', fileDesign(), { ...noDb, storage: () => storage })
    expect(broken.notice).toBe('unreadable')
    expect(broken.design).toEqual(fileDesign())
    // every sentence is plain: no code, no dash
    for (const n of ['nothing_saved', 'unreadable', 'no_storage'] as const) expect(startNoticeText(n)).not.toMatch(/[—–_{}]|JSON|localStorage/)
  })
})

describe('in her own part of the database, and in this browser', () => {
  it('every change goes to both layers, and the database holds it under her own id only', async () => {
    const db = fakeDb(), storage = memoryStorage()
    const tab1 = await loadHouseDesign('exempelhus', fileDesign(), { db: async () => db, ...me, storage: () => storage })
    expect(tab1.persistence).toBe('account')
    await save(tab1.store!, [idea('idea_bib', { name: 'Bibliotek' })], 'idea_bib')
    expect([...db.docs.keys()].sort()).toEqual([ROOT, `${ROOT}/ideer/idea_bib`])
    expect([...db.docs.keys()].every(k => k.startsWith(`data/users/${ME}/`))).toBe(true)
    expect(db.docs.get(`${ROOT}/ideer/idea_bib`)).toMatchObject({ id: 'idea_bib', name: 'Bibliotek', rev: 1, house: 'exempelhus', state: { id: 'idea_bib' } })
    expect(db.docs.get(ROOT)).toMatchObject({ activeIdeaId: 'idea_bib', house: 'exempelhus' })
    expect(Object.keys(JSON.parse(storage.data.get(localKey('exempelhus'))!).ideas)).toEqual(['idea_bib'])

    // a browser that has forgotten everything gets it back from her account
    const tab2 = await loadHouseDesign('exempelhus', fileDesign(), { db: async () => db, ...me, storage: () => memoryStorage() })
    expect(tab2.design.ideas.map(i => i.name)).toEqual(['Som det ser ut i dag', 'Bibliotek'])
    expect(tab2.design.activeIdeaId).toBe('idea_bib')
    expect(tab2.notice).toBeNull()
  })

  it('another person who opens the page reads nothing of hers', async () => {
    const db = fakeDb()
    const hers = await loadHouseDesign('exempelhus', fileDesign(), { db: async () => db, ...me, storage: () => memoryStorage() })
    await save(hers.store!, [idea('idea_a')], 'idea_a')
    const other = await loadHouseDesign('exempelhus', fileDesign(), { db: async () => db, userId: async () => 'u_other', storage: () => memoryStorage() })
    expect(other.design).toEqual(fileDesign())
    expect(other.notice).toBe('nothing_saved')
  })

  it('on start the newer copy of an idea wins, whichever layer has it, and the other is brought up to date', async () => {
    const db = fakeDb(), storage = memoryStorage()
    const clock = { t: '2026-11-20T10:00:00.000Z' }
    const opts = { db: async () => db, ...me, storage: () => storage, now: () => clock.t }
    const first = await loadHouseDesign('exempelhus', fileDesign(), opts)
    await save(first.store!, [idea('idea_a', { name: 'Först' })], 'idea_a')
    // a visit without the database (signed out): only this browser gets the change
    clock.t = '2026-11-21T10:00:00.000Z'
    const offline = await loadHouseDesign('exempelhus', fileDesign(), { ...opts, db: async () => null })
    expect(offline.persistence).toBe('device')
    await save(offline.store!, [idea('idea_a', { name: 'Senare, i webbläsaren' })], 'idea_a')
    expect(db.docs.get(`${ROOT}/ideer/idea_a`)).toMatchObject({ name: 'Först' })
    // back with the database: the browser's copy is newer and wins, and the database gets it
    const back = await loadHouseDesign('exempelhus', fileDesign(), opts)
    expect(back.design.ideas.map(i => i.name)).toEqual(['Som det ser ut i dag', 'Senare, i webbläsaren'])
    await new Promise(r => setTimeout(r, 0))
    expect(db.docs.get(`${ROOT}/ideer/idea_a`)).toMatchObject({ name: 'Senare, i webbläsaren' })
    // and the other way round: the database is newer (another device), this browser is behind
    clock.t = '2026-11-22T10:00:00.000Z'
    const elsewhere = await loadHouseDesign('exempelhus', fileDesign(), { ...opts, storage: () => memoryStorage() })
    await save(elsewhere.store!, [idea('idea_a', { name: 'Från en annan dator' })], 'idea_a')
    const here = await loadHouseDesign('exempelhus', fileDesign(), opts)
    expect(here.design.ideas[1].name).toBe('Från en annan dator')
    await new Promise(r => setTimeout(r, 0))
    expect(JSON.parse(storage.data.get(localKey('exempelhus'))!).ideas.idea_a.name).toBe('Från en annan dator')
  })

  it('an idea removed while the database was away stays removed when it is back', async () => {
    const db = fakeDb(), storage = memoryStorage()
    const clock = { t: '2026-11-20T10:00:00.000Z' }
    const opts = { db: async () => db, ...me, storage: () => storage, now: () => clock.t }
    const first = await loadHouseDesign('exempelhus', fileDesign(), opts)
    await save(first.store!, [idea('idea_a'), idea('idea_b')], 'idea_a')
    clock.t = '2026-11-21T10:00:00.000Z'
    const offline = await loadHouseDesign('exempelhus', fileDesign(), { ...opts, db: async () => null })
    await offline.store!.deleteDesign('p', 'idea_b')
    const back = await loadHouseDesign('exempelhus', fileDesign(), opts)
    expect(back.design.ideas.map(i => i.id)).toEqual(['idea_today', 'idea_a'])
    await new Promise(r => setTimeout(r, 0))
    expect(db.docs.has(`${ROOT}/ideer/idea_b`)).toBe(false)
  })

  it('no identity on the page: this browser alone, and nothing is written to the database', async () => {
    const db = fakeDb(), storage = memoryStorage()
    const r = await loadHouseDesign('exempelhus', fileDesign(), { db: async () => db, userId: async () => null, storage: () => storage })
    expect(r.persistence).toBe('device')
    await save(r.store!, [idea('idea_a')], 'idea_a')
    expect(db.docs.size).toBe(0)
    expect(storage.data.has(localKey('exempelhus'))).toBe(true)
  })

  it('a database that refuses her writes hands over to this browser, which has the change already, and says so', async () => {
    const db = fakeDb(new Map(), () => ({ code: 'invalid_argument', message: 'no' }))
    const storage = memoryStorage()
    let told: string | null | undefined
    const r = await loadHouseDesign('exempelhus', fileDesign(), { db: async () => db, ...me, storage: () => storage, onFallback: p => { told = p } })
    expect(r.persistence).toBe('account')
    await save(r.store!, [idea('idea_a')], 'idea_a')
    expect(told).toBe('device')
    expect(db.docs.size).toBe(0)
    expect(Object.keys(JSON.parse(storage.data.get(localKey('exempelhus'))!).ideas)).toEqual(['idea_a'])
  })

  it('a database that is busy for a while: this browser keeps the change at once and the queue tries the database again', async () => {
    let busy = true
    const db = fakeDb(new Map(), () => (busy ? { code: 'resource_exhausted', message: 'slow down' } : null))
    const storage = memoryStorage()
    const r = await loadHouseDesign('exempelhus', fileDesign(), { db: async () => db, ...me, storage: () => storage })
    const q = createDesignSaveQueue({ store: r.store!, projectId: 'p', retryDelay: () => 5 })
    q.put(idea('idea_a'))
    await q.idle()
    expect(q.state()).toBe('failed')
    expect(Object.keys(JSON.parse(storage.data.get(localKey('exempelhus'))!).ideas)).toEqual(['idea_a'])
    busy = false
    await new Promise(res => setTimeout(res, 30))
    await q.idle()
    expect(q.state()).toBe('saved')
    expect(db.docs.has(`${ROOT}/ideer/idea_a`)).toBe(true)
    q.dispose()
  })

  it('no browser storage, but her account: the furnishing is still kept', async () => {
    const db = fakeDb()
    const blocked: KeyValue = { getItem: () => null, setItem: () => { throw new Error('blocked') }, removeItem: () => {} }
    const r = await loadHouseDesign('exempelhus', fileDesign(), { db: async () => db, ...me, storage: () => blocked })
    expect(r.persistence).toBe('account')
    await save(r.store!, [idea('idea_a')], 'idea_a')
    const again = await loadHouseDesign('exempelhus', fileDesign(), { db: async () => db, ...me, storage: () => blocked })
    expect(again.design.ideas.map(i => i.id)).toEqual(['idea_today', 'idea_a'])
  })

  it('a database that does not answer: this browser is used', async () => {
    const r = await loadHouseDesign('exempelhus', fileDesign(), { db: () => new Promise(() => {}), storage: () => memoryStorage(), timeoutMs: 20 })
    expect(r.persistence).toBe('device')
    expect(r.design).toEqual(fileDesign())
  })
})
