// "Möblera åt mig" in the studio: the whole suggestion goes into the working copy as ONE undo
// step, everything it places is marked as an example and stays marked when saved, a new
// suggestion replaces the earlier examples and leaves the customer's own pieces.
import { beforeEach, describe, expect, it } from 'vitest'
import { sequentialIds, validateProject, type HouseProject } from '../../../src/core/model'
import { applyVariant, pointInPolygon } from '../../../src/engine/building'
import { buildBuilding } from '../../../src/engine/buildBuilding'
import { activeVariant, edit, openVariants, redo, undo, variantsSnapshot } from '../../../src/engine/store'
import { catalog } from '../../../src/features/studio/catalog'
import { diffDesign, frameOf, ideaFromVariant } from '../../../src/features/studio/design/bridge'
import { applyFurnish, isExample, planFurnish, styleMaterials, type FurnishRequest } from '../../../src/features/studio/design/furnish'
import { SAMPLE_NAMES, houseTest, readSample } from '../model/helpers'

const NOW = '2026-03-03T10:00:00.000Z'

/** A sample as a customer's fresh project: the plan confirmed, nothing furnished yet. */
function fresh(name: string): HouseProject {
  const p = readSample(name)
  p.design = { activeIdeaId: null, ideas: [] }
  return p
}

function setup(name = 'lagenhet-3rok') {
  const project = fresh(name)
  const frame = frameOf(project)
  const ids = sequentialIds('f')
  const req = (over: Partial<FurnishRequest> = {}): FurnishRequest => {
    const v = activeVariant()
    return {
      project, frame, idea: v ? ideaFromVariant(frame, v, undefined, project.model!.rev, NOW) : null,
      scope: { kind: 'home' }, style: 'skandinaviskt-ljust', seed: 0, surfaces: true, newId: () => ids('furn'), ...over,
    }
  }
  openVariants(project.meta.id)
  return { project, frame, req }
}

describe('furnish as one undo step', () => {
  beforeEach(() => openVariants('none'))

  it('a fresh home is furnished in one edit, and one undo takes all of it back', () => {
    const { req } = setup()
    const plan = planFurnish(req())
    expect(plan.add.length).toBeGreaterThan(8)
    expect(plan.rooms).toBeGreaterThanOrEqual(3)
    expect(Object.keys(plan.materials).length).toBeGreaterThan(3)

    edit(s => applyFurnish(s, plan), 'auto_furnish')
    const after = variantsSnapshot()
    expect(after.past).toHaveLength(1)
    expect(after.cause).toBe('auto_furnish')
    expect(activeVariant()!.state.addedItems).toHaveLength(plan.add.length)
    expect(activeVariant()!.state.materials).toEqual(plan.materials)

    undo()
    expect(activeVariant()!.state.addedItems).toEqual([])
    expect(activeVariant()!.state.materials).toEqual({})
    expect(variantsSnapshot().past).toHaveLength(0)
    redo()
    expect(activeVariant()!.state.addedItems).toHaveLength(plan.add.length)
  })

  it('everything placed is marked as an example, in the scene and in the saved idea', () => {
    const { project, frame, req } = setup()
    const before = variantsSnapshot()
    edit(s => applyFurnish(s, planFurnish(req())), 'auto_furnish')
    for (const it of activeVariant()!.state.addedItems) {
      expect(isExample(it)).toBe(true)
      expect(it.placedBy).toBe('ai')
      expect(it.status).toBe('assumption')
      expect(catalog.has(it.catalogId!)).toBe(true)
    }
    const { design, changes } = diffDesign(frame, before, variantsSnapshot(), project.design, project.model!.rev, NOW)
    expect(changes).toEqual([{ kind: 'idea_added', ideaId: design.ideas[0].id }, { kind: 'active_idea', ideaId: design.ideas[0].id }])
    const idea = design.ideas[0]
    expect(idea.furniture.length).toBeGreaterThan(8)
    for (const f of idea.furniture) {
      expect(f.placedBy).toBe('ai')
      expect(f.params).toMatchObject({ source: 'moblera-at-mig', status: 'assumed' })
      expect(catalog.has(f.catalogId)).toBe(true)
    }
    expect(idea.surfaces.some(s => s.target.kind === 'room_walls')).toBe(true)
    // the saved project is valid, and the engine draws the saved idea with the catalogue's models
    const saved: HouseProject = { ...project, design }
    expect(validateProject(saved).errors).toEqual([])
    const b = buildBuilding(saved, idea, { warn: () => {} })
    const drawn = b.items.filter(i => i.furniture)
    expect(drawn).toHaveLength(idea.furniture.length)
    expect(drawn.every(i => i.type !== 'övrigt' && isExample(i))).toBe(true)
  })

  it('every piece stands inside the room it was planned for', () => {
    const { frame, req } = setup()
    const plan = planFurnish(req())
    const b = applyVariant(frame.base, { walls: {}, addedWalls: [], openings: {}, addedOpenings: [], items: {}, addedItems: plan.add, materials: {}, garden: [] })
    for (const it of plan.add) {
      const room = b.floors.find(f => f.name === it.floor)!.rooms.find(r => r.name === it.room)
      expect(room, it.name).toBeTruthy()
      if (room!.polygon) expect(pointInPolygon(it.at, room!.polygon), `${it.name} in ${room!.name}`).toBe(true)
    }
  })

  it('"Nästa förslag" replaces the examples, keeps what the customer placed, and is one step again', () => {
    const { frame, req } = setup()
    edit(s => applyFurnish(s, planFurnish(req())), 'auto_furnish')
    const first = activeVariant()!.state.addedItems.map(i => i.id)
    // the customer adds a piece of their own
    const floor = frame.base.floors[0]
    const living = floor.rooms.find(r => r.type === 'living')!
    edit(s => { s.addedItems.push({ id: 'furn_mine', floor: floor.name, type: 'krukväxt', name: 'Min växt', room: living.name, at: living.at, size: [0.4, 0.4], rotation_deg: 0, height: 1, elevation: 0, furniture: true, status: 'assumption', added: true, placedBy: 'user' }) })
    const steps = variantsSnapshot().past.length

    const next = planFurnish(req({ seed: 1 }))
    expect(next.remove.sort()).toEqual([...first].sort())
    edit(s => applyFurnish(s, next), 'auto_furnish')
    const items = activeVariant()!.state.addedItems
    expect(variantsSnapshot().past).toHaveLength(steps + 1)
    expect(items.some(i => i.id === 'furn_mine')).toBe(true)
    expect(items.filter(i => first.includes(i.id))).toEqual([])
    expect(items.filter(isExample).length).toBe(next.add.length)
    undo()
    expect(activeVariant()!.state.addedItems.map(i => i.id).sort()).toEqual([...first, 'furn_mine'].sort())
  })

  it('one room: only that room gets furniture and colours', () => {
    const { frame, req } = setup()
    const floor = frame.base.floors[0]
    const bedroom = floor.rooms.find(r => r.type === 'bedroom')!
    const plan = planFurnish(req({ scope: { kind: 'room', roomId: bedroom.id } }))
    expect(plan.add.length).toBeGreaterThan(1)
    expect(new Set(plan.add.map(i => i.room))).toEqual(new Set([bedroom.name]))
    expect(Object.keys(plan.materials).every(k => k.endsWith(`:${bedroom.name}`))).toBe(true)
    expect(plan.rooms).toBe(1)
  })

  it('the same request gives the same plan, and another seed or style another one', () => {
    const { req } = setup()
    const strip = (p: ReturnType<typeof planFurnish>) => p.add.map(i => [i.catalogId, i.room, i.at, i.rotation_deg, i.color])
    expect(strip(planFurnish(req()))).toEqual(strip(planFurnish(req())))
    expect(strip(planFurnish(req({ seed: 1 })))).not.toEqual(strip(planFurnish(req())))
    expect(planFurnish(req({ style: 'fargstarkt' })).materials).not.toEqual(planFurnish(req()).materials)
  })

  it('a style alone changes paint and floors and no furniture', () => {
    const { project, frame } = setup()
    const m = styleMaterials({ project, frame, style: 'lantligt' })
    expect(Object.keys(m).some(k => k.startsWith('wall:'))).toBe(true)
    expect(m.fronts).toBeTruthy()
    edit(s => { Object.assign(s.materials, m) }, 'style')
    expect(activeVariant()!.state.addedItems).toEqual([])
    expect(variantsSnapshot().cause).toBe('style')
  })

  it('Italienskt lantligt furnishes in warm wood and leaves the walls and floors, until they are asked for', () => {
    const { project, frame, req } = setup()
    const plan = planFurnish(req({ style: 'italienskt-lantligt' }))
    expect(plan.add.length).toBeGreaterThan(5)
    expect(plan.materials).toEqual({})
    expect(plan.add.filter(i => i.finish).every(i => i.finish === 'valnöt')).toBe(true)
    expect(plan.explanation).toMatch(/Italienskt lantligt/)
    expect(plan.explanation).not.toMatch(/[—–]/)
    // "Bara färger och golv": lime plaster on the walls, cotto in its own colour on the floors
    const m = styleMaterials({ project, frame, style: 'italienskt-lantligt' })
    const floor = frame.base.floors[0]
    const living = floor.rooms.find(r => r.type === 'living')!
    expect(m[`wall:${floor.name}:${living.name}`]).toBe('#efe8da')
    expect(m[`floor:${floor.name}:${living.name}`]).toBe('tile-floor')
    expect(m[`floor-colour:${floor.name}:${living.name}`]).toBe('#b8724f')
    // the other styles add no tones to a home that has none of its own
    expect(Object.keys(styleMaterials({ project, frame, style: 'lantligt' })).some(k => k.startsWith('floor-colour:'))).toBe(false)
    // and the colours are saved with the idea and come back
    edit(s => { Object.assign(s.materials, m) }, 'style')
    const before = variantsSnapshot()
    const idea = ideaFromVariant(frame, activeVariant()!, undefined, project.model!.rev, NOW)
    expect(validateProject({ ...project, design: { activeIdeaId: idea.id, ideas: [idea] } }).errors).toEqual([])
    const b = buildBuilding({ ...project, design: { activeIdeaId: idea.id, ideas: [idea] } }, idea, { warn: () => {} })
    expect(b.materials[`floor-colour:${floor.name}:${living.name}`]).toBe('#b8724f')
    expect(before.past.length).toBe(1)
  })

  houseTest('in a house with floor tones of its own, a style lays its own tone with every floor', () => {
    const project = readSample('exempelhus')
    const frame = frameOf(project)
    openVariants(project.meta.id)
    const m = styleMaterials({ project, frame, style: 'skandinaviskt-ljust' })
    const floor = frame.base.floors[0]
    const dining = floor.rooms.find(r => r.type === 'dining')!
    expect(m[`floor:${floor.name}:${dining.name}`]).toBe('parquet-oak')
    expect(m[`floor-colour:${floor.name}:${dining.name}`]).toBe('#dccdb4')
  })

  it.each(SAMPLE_NAMES)('%s: a fresh copy is furnished and stays a valid project', name => {
    const { project, frame, req } = setup(name)
    const before = variantsSnapshot()
    const plan = planFurnish(req())
    expect(plan.add.length).toBeGreaterThan(5)
    edit(s => applyFurnish(s, plan), 'auto_furnish')
    const { design } = diffDesign(frame, before, variantsSnapshot(), project.design, project.model!.rev, NOW)
    expect(validateProject({ ...project, design }).errors).toEqual([])
  })
})
