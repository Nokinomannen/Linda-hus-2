// The studio contract is types only, so this test plays both sides: a host that owns the state
// and saves through a ProjectStore, and a stand-in studio that only uses what StudioProps gives
// it. If the contract and the storage contract did not fit together, this would not compile or
// the saved project would not match.
import { describe, expect, it } from 'vitest'
import type { Design, FurnitureItem, HouseProject, Id, Idea } from '../../../src/core/model'
import type { ProjectStore, SharedView } from '../../../src/core/storage'
import { createMemoryDriver } from '../../../src/core/storage/memoryDriver'
import type { DesignChange, StudioEvent, StudioProps, StudioRequest } from '../../../src/features/studio/contract'
import { readSample } from '../model/helpers'

const NOW = '2026-02-02T10:00:00Z'

/** What a route does: holds the design, hands it to the studio, saves what changed. */
async function hostFor(store: ProjectStore, projectId: Id) {
  const stored = (await store.getProject(projectId))!
  const project: HouseProject = stored.project
  const revs: Record<Id, number> = { ...stored.designRevs }
  let design: Design = project.design
  const requests: StudioRequest[] = []
  const events: StudioEvent[] = []
  // One save at a time, in order: each write names the revision the one before it returned.
  let queue: Promise<unknown> = Promise.resolve()
  const save = (write: () => Promise<unknown>) => { queue = queue.then(write) }

  const onDesignChange = (next: Design, change: DesignChange) => {
    design = next
    if (change.kind === 'idea_changed') {
      if (change.transient) return
      const idea = next.ideas.find(i => i.id === change.ideaId)!
      save(async () => { revs[idea.id] = (await store.putDesign(projectId, idea, revs[idea.id])).rev })
    } else if (change.kind === 'idea_added') {
      const idea = next.ideas.find(i => i.id === change.ideaId)!
      save(async () => { revs[idea.id] = (await store.putDesign(projectId, idea, null)).rev })
    } else if (change.kind === 'idea_removed') {
      save(async () => { delete revs[change.ideaId]; await store.deleteDesign(projectId, change.ideaId) })
    } else {
      save(() => store.setActiveDesign(projectId, change.ideaId))
    }
  }

  const props = (): StudioProps => ({
    project: { meta: project.meta, model: project.model! },
    site: project.model!.site,
    design,
    readOnly: false,
    onDesignChange,
    features: { linkImport: false },
    saveState: store.capabilities.durable ? 'saved' : 'not_kept',
    onRequest: r => requests.push(r),
    onEvent: e => events.push(e),
  })
  return { props, settle: () => queue, requests, events }
}

// ---- a stand-in studio: pure functions over StudioProps, the way the real one must behave ----

const chair = (levelId: Id, x: number): FurnitureItem => ({
  id: 'furn_test_chair', catalogId: 'stol', name: 'Stol', levelId, pose: { at: [x, 1], rotationDeg: 0, elevation: 0 }, size: [0.45, 0.5], height: 0.9, placedBy: 'user',
})

function addIdea(p: StudioProps, id: Id, name: string) {
  const idea: Idea = { id, name, createdAt: NOW, updatedAt: NOW, createdBy: 'user', modelRev: p.project.model.rev, furniture: [], fixtureOverrides: {}, surfaces: [], garden: [] }
  p.onDesignChange({ ...p.design, ideas: [...p.design.ideas, idea] }, { kind: 'idea_added', ideaId: id })
}

function placeFurniture(p: StudioProps, ideaId: Id, item: FurnitureItem, transient = false) {
  const ideas = p.design.ideas.map(i => (i.id === ideaId ? { ...i, furniture: [...i.furniture.filter(f => f.id !== item.id), item], updatedAt: NOW, modelRev: p.project.model.rev } : i))
  p.onDesignChange({ ...p.design, ideas }, { kind: 'idea_changed', ideaId, what: 'furniture', by: 'user', ...(transient ? { transient } : {}) })
}

describe('studio contract with a ProjectStore behind the host', () => {
  it('changes reach the store one idea at a time, and a drag is saved once', async () => {
    const store = createMemoryDriver()
    const sample = readSample('enplansvilla')
    await store.createProject(sample)
    const id = sample.meta.id
    const levelId = sample.model!.house.levels[0].id
    const before = (await store.getProject(id))!

    const host = await hostFor(store, id)
    addIdea(host.props(), 'idea_new', 'Min idé')
    host.props().onDesignChange({ ...host.props().design, activeIdeaId: 'idea_new' }, { kind: 'active_idea', ideaId: 'idea_new' })
    // a drag: two frames that are shown but not saved, then the drop
    placeFurniture(host.props(), 'idea_new', chair(levelId, 1), true)
    placeFurniture(host.props(), 'idea_new', chair(levelId, 1.5), true)
    placeFurniture(host.props(), 'idea_new', chair(levelId, 2))
    await host.settle()

    const after = (await store.getProject(id))!
    expect(after.project.design.activeIdeaId).toBe('idea_new')
    const idea = after.project.design.ideas.find(i => i.id === 'idea_new')!
    expect(idea.furniture.map(f => f.pose.at[0])).toEqual([2])
    // created at revision 1, saved once more after the drop
    expect(after.designRevs.idea_new).toBe(2)
    // the project document itself was never written by the studio
    expect(after.rev).toBe(before.rev)
    expect(after.project.model).toEqual(before.project.model)
    // ideas that were not touched are the same objects in the design the host holds
    for (const untouched of before.project.design.ideas) {
      expect(after.designRevs[untouched.id]).toBe(before.designRevs[untouched.id])
    }
  })

  it('removing an idea removes its design', async () => {
    const store = createMemoryDriver()
    const sample = readSample('lagenhet-3rok')
    await store.createProject(sample)
    const host = await hostFor(store, sample.meta.id)
    addIdea(host.props(), 'idea_x', 'Prov')
    await host.settle()
    const p = host.props()
    p.onDesignChange({ ...p.design, ideas: p.design.ideas.filter(i => i.id !== 'idea_x') }, { kind: 'idea_removed', ideaId: 'idea_x' })
    await host.settle()
    expect(await store.getDesign(sample.meta.id, 'idea_x')).toBeNull()
    expect(host.props().design.ideas.some(i => i.id === 'idea_x')).toBe(false)
  })

  it('an apartment has no site, and the studio is told so', async () => {
    const store = createMemoryDriver()
    const sample = readSample('lagenhet-3rok')
    await store.createProject(sample)
    const host = await hostFor(store, sample.meta.id)
    expect(host.props().site).toBeNull()
    expect(host.props().project.meta.dwelling).toBe('apartment')
  })

  it('a share link gives the studio everything it needs and nothing more', async () => {
    const store = createMemoryDriver()
    const sample = readSample('exempelhus')
    await store.createProject(sample)
    const share = await store.createShare(sample.meta.id)
    const view: SharedView = (await store.getShared(share.shareId))!

    const called: DesignChange[] = []
    const props: StudioProps = {
      project: { meta: { id: view.share.projectId, name: view.name, locale: view.locale, ...(view.dwelling ? { dwelling: view.dwelling } : {}), ...(view.geo ? { geo: view.geo } : {}) }, model: view.model },
      site: view.model.site,
      design: view.design,
      readOnly: true,
      onDesignChange: (_next, change) => called.push(change),
        features: { ideas: false },
      initialView: { ideaId: view.design.activeIdeaId, camera: 'overview' },
      onRequest: () => {},
    }
    expect(props.project.model.house.levels.length).toBeGreaterThan(0)
    expect(props.design.ideas.length).toBeLessThanOrEqual(1)
    // nothing a visitor should not have
    const text = JSON.stringify(props)
    expect(text).not.toContain('"documents"')
    expect(text).not.toContain('"analysis"')
    expect(text).not.toContain('"address"')
    expect(called).toEqual([])
  })

  it('requests and events are plain data a host can switch on', async () => {
    const store = createMemoryDriver()
    const sample = readSample('enplansvilla')
    await store.createProject(sample)
    const host = await hostFor(store, sample.meta.id)
    const p = host.props()
    p.onEvent?.({ type: 'ready', levels: 1, rooms: 7, ms: 420 })
    p.onRequest?.({ kind: 'edit_plan', levelId: sample.model!.house.levels[0].id })
    p.onRequest?.({ kind: 'share', ideaId: p.design.activeIdeaId })
    p.onEvent?.({ type: 'failed', reason: 'model_invalid', message: 'Ritningen behöver rättas innan den kan visas i 3D.' })

    const routeFor = (r: StudioRequest): string => {
      switch (r.kind) {
        case 'edit_plan': return `/p/${sample.meta.id}/kontroll`
        case 'add_documents': return '/ny'
        case 'place_on_map': return `/p/${sample.meta.id}/studio#plats`
        case 'share': return `/p/${sample.meta.id}/studio#dela`
        case 'sign_in': return '/projekt#konto'
        case 'exit': return '/projekt'
        case 'contact': return '#kontakt'
        case 'start_own': return '/ny'
      }
    }
    expect(host.requests.map(routeFor)).toEqual([`/p/${sample.meta.id}/kontroll`, `/p/${sample.meta.id}/studio#dela`])
    expect(host.events.map(e => e.type)).toEqual(['ready', 'failed'])
  })
})
