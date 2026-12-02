import { describe, expect, test } from 'vitest'
import {
  DEFAULTS, DOCUMENT_KIND_SV, SCHEMA_VERSION, acceptAnalysis, allPlanScalesConfirmed, allViews, confirmScale, documentKindOf, scaleFromTwoPoints, viewsOfLevel, addIdea, addLevel, addOpening, addRoom, addWall, bumpModel, collectIds, defaultValue, emptyHouse, emptyProject,
  ensureModel, explainDefault, explainProvenance, guessRoomType, newId, newUuid, openingCenter, openingDefaults, parseArea, parseLength, roomAt,
  roomPolygonArea, roundTo, sequentialIds, totalFloorArea, unitsPerMetreFromPaperScale, userProv, validateProject, wallAt, wallLength,
  type DefaultKey,
} from '../../../src/core/model'
import { NOW, readSample, tinyProject } from './helpers'

describe('emptyProject', () => {
  test('is valid, versioned and has the three layers empty', () => {
    const p = emptyProject({ name: 'Nytt hem', audience: 'maklare', now: NOW })
    expect(p.schemaVersion).toBe(SCHEMA_VERSION)
    expect(p.meta).toMatchObject({ name: 'Nytt hem', audience: 'maklare', createdAt: NOW, updatedAt: NOW, locale: 'sv-SE' })
    expect(p.meta.share).toEqual({ enabled: false, shareId: null, mode: 'view' })
    expect([p.documents, p.analysis, p.model, p.design]).toEqual([[], [], null, { activeIdeaId: null, ideas: [] }])
    expect(validateProject(p).findings).toEqual([])
    expect(p.meta.id).toMatch(/^[0-9a-f-]{36}$/)
  })

  test('an apartment gets the entry floor as zero level', () => {
    const p = emptyProject({ name: 'Trea', audience: 'privat', dwelling: 'apartment', now: NOW })
    expect(ensureModel(p, NOW).house.frame.zero).toBe('entry_floor')
    expect(emptyHouse('house').frame.zero).toBe('ground_at_facade')
  })
})

describe('builders', () => {
  test('addLevel fills missing heights from the defaults and marks them as assumed', () => {
    const house = emptyHouse()
    const l0 = addLevel(house, { name: 'Entréplan' })
    expect(l0).toMatchObject({ elevation: 0.2, ceilingHeight: 2.5, slabThickness: 0.3, kind: 'storey' })
    expect(Object.keys(l0.prov.fields!).sort()).toEqual(['ceilingHeight', 'elevation', 'slabThickness'])
    expect(l0.prov.fields!.ceilingHeight).toEqual({ source: { kind: 'default', rule: 'level.ceilingHeight' }, status: 'assumed', confidence: 0.5 })
    // the next level lands on top: floor + ceiling + slab
    const l1 = addLevel(house, { name: 'Övre plan' })
    expect(l1.elevation).toBeCloseTo(0.2 + 2.5 + 0.3, 9)
    // a basement added later is sorted in below
    addLevel(house, { name: 'Källare', kind: 'basement', elevation: -2.6, ceilingHeight: 2.3, slabThickness: 0.2 })
    expect(house.levels.map(l => l.name)).toEqual(['Källare', 'Entréplan', 'Övre plan'])
  })

  test('addWall uses the default thickness of its kind only when none is given', () => {
    const level = addLevel(emptyHouse(), { name: 'Plan' })
    const a = addWall(level, { a: [0, 0], b: [4, 0], kind: 'exterior' })
    const b = addWall(level, { a: [0, 0], b: [0, 3], thickness: 0.12 })
    expect(a.thickness).toBe(0.35)
    expect(a.prov.fields!.thickness.source).toEqual({ kind: 'default', rule: 'wall.thickness.exterior' })
    expect(b).toMatchObject({ thickness: 0.12, kind: 'interior' })
    expect(b.prov.fields).toBeUndefined()
    expect(wallLength(a)).toBe(4)
  })

  test('addOpening by plan point finds the wall and the distance along it', () => {
    const { level, ctx } = tinyProject()
    const o = addOpening(level, { kind: 'window', at: [6.05, 2.5] }, ctx) // on the east wall, a = [6, 0]
    const east = level.walls.find(w => w.id === o.wallId)!
    expect([east.a, east.b]).toEqual([[6, 0], [6, 4]])
    expect(o.offset).toBe(2.5)
    expect(o).toMatchObject({ width: 1.0, sill: 0.9, head: 2.1 })
    expect(Object.keys(o.prov.fields!).sort()).toEqual(['head', 'sill', 'width'])
    expect(openingCenter(east, o)).toEqual([6, 2.5])
    expect(wallAt(level, [3, 9])).toBeNull()
    expect(() => addOpening(level, { kind: 'door', at: [1.5, 2] }, ctx)).toThrow(/No wall/)
    expect(() => addOpening(level, { kind: 'door', wallId: 'nope', offset: 1 }, ctx)).toThrow(/No wall nope/)
  })

  test('door and window defaults are the documented ones', () => {
    expect(openingDefaults('door')).toEqual({ width: 0.9, sill: 0, head: 2.1 })
    expect(openingDefaults('window')).toEqual({ width: 1.0, sill: 0.9, head: 2.1 })
    expect(defaultValue('wall.thickness.interior')).toBe(0.1)
    expect(defaultValue('wall.thickness.exterior')).toBe(0.35)
    expect(defaultValue('level.ceilingHeight')).toBe(2.5)
    expect(defaultValue('level.slabThickness')).toBe(0.3)
  })

  test('every default has a Swedish explanation a customer can read', () => {
    for (const key of Object.keys(DEFAULTS) as DefaultKey[]) {
      const sv = explainDefault(key)
      expect(sv.length, key).toBeGreaterThan(20)
      expect(sv, key).toMatch(/\.$/)
      expect(sv, key).not.toMatch(/[—–]/)
    }
    const { level, ctx } = tinyProject()
    const o = addOpening(level, { kind: 'window', at: [6, 2.5] }, ctx)
    expect(explainProvenance(o.prov.fields!.sill)).toBe(DEFAULTS['window.sill'].sv)
    expect(explainProvenance(userProv())).toBeNull()
  })

  test('addRoom guesses the type from the Swedish name and puts the label inside', () => {
    const level = addLevel(emptyHouse(), { name: 'Plan' })
    const r = addRoom(level, { name: 'Sov 2', polygon: [[0, 0], [4, 0], [4, 1], [1, 1], [1, 4], [0, 4]] })
    expect(r.type).toBe('bedroom')
    expect(roomAt(level, r.labelAt)).toBe(r)
    expect(roomPolygonArea(r)).toBe(7)
    const zone = addRoom(level, { name: 'Matplats', labelAt: [9, 9] })
    expect(zone.type).toBe('dining')
    expect(roomPolygonArea(zone)).toBeNull()
    expect(addRoom(level, { name: 'Balkong', polygon: [[0, -2], [2, -2], [2, 0], [0, 0]] }).outdoor).toBe(true)
    expect(totalFloorArea({ levels: [level] })).toBe(7) // the balcony does not count
    expect(() => addRoom(level, { name: 'Ingenstans' })).toThrow()
  })

  test('room labels map to types', () => {
    const cases: Record<string, string> = {
      'Kök': 'kitchen', 'Vardagsrum': 'living', 'Vardagsrum + Matplats': 'living', 'Sov 1': 'bedroom', 'SOVRUM 2': 'bedroom', 'Bad': 'bathroom',
      'Bad 2': 'bathroom', 'GWC': 'wc', 'WC/dusch': 'wc', 'Hall': 'hall', 'Entré': 'hall', 'Grovkök': 'laundry', 'Tvätt': 'laundry', 'KLK': 'closet',
      'KLK (Sov 1)': 'closet', 'Förråd': 'storage', 'Skafferi': 'storage', 'Kontor': 'office', 'Matplats': 'dining', 'Balkong': 'balcony',
      'Garage': 'garage', 'Allrum': 'living', 'Okänt': 'other',
    }
    for (const [label, type] of Object.entries(cases)) expect(guessRoomType(label), label).toBe(type)
  })
})

describe('layers', () => {
  test('accepting an analysis copies the draft; correcting the model leaves the draft untouched', () => {
    const { project } = tinyProject()
    const draft = project.model!.house
    project.model = null
    project.analysis.push({ id: 'run_1', createdAt: NOW, pipelineVersion: 'test', inputs: { documentIds: [], viewIds: [] }, house: draft, site: null, furniture: [], findings: [] })
    const model = acceptAnalysis(project, undefined, NOW)
    expect(model).toMatchObject({ rev: 1, basedOnAnalysisId: 'run_1' })
    expect(model.house).toEqual(draft)
    expect(model.house).not.toBe(draft)
    model.house.levels[0].walls[0].thickness = 0.4
    expect(project.analysis[0].house.levels[0].walls[0].thickness).toBe(0.3)
    expect(bumpModel(project, '2026-02-02T00:00:00Z')).toBe(2)
    expect(project.meta.updatedAt).toBe('2026-02-02T00:00:00Z')
    expect(validateProject(project).ok).toBe(true)
  })

  test('an idea refers to the model by id and remembers the revision it was made against', () => {
    const { project, ctx } = tinyProject()
    const idea = addIdea(project, { name: 'Ljust och luftigt', now: NOW }, ctx)
    expect(project.design.activeIdeaId).toBe(idea.id)
    expect(idea).toMatchObject({ modelRev: 1, furniture: [], surfaces: [], garden: [], fixtureOverrides: {} })
    const modelBefore = JSON.stringify(project.model)
    idea.furniture.push({ id: 'furn_1', catalogId: 'soffa', name: 'Soffa', levelId: project.model!.house.levels[0].id, pose: { at: [1.5, 2], rotationDeg: 0, elevation: 0 }, size: [2, 0.9], height: 0.8, placedBy: 'user' })
    idea.surfaces.push({ target: { kind: 'room_walls', roomId: project.model!.house.levels[0].rooms[0].id }, material: { color: '#ccddcc' } })
    expect(JSON.stringify(project.model)).toBe(modelBefore)
    expect(validateProject(project).findings).toEqual([])
  })
})

describe('documents', () => {
  test('kind, views and scale helpers', () => {
    const project = readSample('lagenhet-3rok')
    const doc = project.documents[0]
    expect(documentKindOf(doc)).toBe('floor_plan')
    expect(documentKindOf({ detected: { kind: 'photo', confidence: 0.4 }, declaredKind: 'facade' })).toBe('facade')
    expect(documentKindOf({ detected: null })).toBe('other')
    expect(DOCUMENT_KIND_SV.floor_plan).toBe('Planritning')
    expect(viewsOfLevel(project, project.model!.house.levels[0].id).map(v => v.view.id)).toEqual(['view_plan'])
    expect(allPlanScalesConfirmed(project)).toBe(true)
    const view = structuredClone(allViews(project)[0].view)
    view.scale = { ...scaleFromTwoPoints(600, 5, NOW), confirmed: null }
    expect(view.scale.unitsPerMetre).toBe(120)
    confirmScale(view, NOW, 'user_1')
    expect(view.scale.confirmed).toEqual({ by: 'user', userId: 'user_1', at: NOW })
    expect(() => scaleFromTwoPoints(0, 5, NOW)).toThrow()
    expect(allPlanScalesConfirmed({ documents: [] })).toBe(false)
  })
})

describe('ids and units', () => {
  test('newId is prefixed, short and does not repeat', () => {
    const ids = new Set(Array.from({ length: 2000 }, () => newId('wall')))
    expect(ids.size).toBe(2000)
    for (const id of [...ids].slice(0, 20)) expect(id).toMatch(/^wall_[0-9a-z]{12}$/)
    expect(newUuid()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-/)
  })

  test('sequentialIds gives the same ids every run', () => {
    const a = sequentialIds('x'), b = sequentialIds('x')
    expect([a('wall'), a('wall'), a('room')]).toEqual(['wall_x0001', 'wall_x0002', 'room_x0001'])
    expect(b('wall')).toBe('wall_x0001')
  })

  test('collectIds finds every id in a tree', () => {
    const { project } = tinyProject()
    const ids = collectIds(project.model)
    expect(ids).toHaveLength(1 + 5 + 3 + 2)
    expect(new Set(ids).size).toBe(ids.length)
  })

  test('lengths and areas as Swedes write them', () => {
    expect([parseLength('3,2'), parseLength('3.2 m'), parseLength('3200'), parseLength('3 200 mm'), parseLength('320 cm'), parseLength('ca 900'), parseLength('tre')]).toEqual([3.2, 3.2, 3.2, 3.2, 3.2, 0.9, null])
    expect([parseArea('12,5 m²'), parseArea('12.5 kvm'), parseArea('ca 12'), parseArea('stor')]).toEqual([12.5, 12.5, 12, null])
    expect(roundTo(6.606000000000001)).toBe(6.606)
    expect(unitsPerMetreFromPaperScale(100)).toBeCloseTo(28.3465, 4)
  })
})
