// The three sample projects: valid, anonymous, reproducible, and shaped the way the product needs.
import { describe, expect, test } from 'vitest'
import {
  ROOM_TYPES, SCHEMA_VERSION, ceilingHeightAt, collectIds, deriveRooms, houseToSite, matchRooms, migrateProject, pointInPolygon, polygonArea, ridgeHeight,
  totalFloorArea, validateProject, wallLength,
  type HouseProject, type Level,
} from '../../../src/core/model'
import { SAMPLE_BUILDERS } from '../../../../tools/build-samples'
import { serializeProject } from '../../../../tools/lib/serialize'
import { privacyFindings } from '../../../../tools/referenshus/convert'
import { SAMPLE_NAMES, readSample, readSampleText } from './helpers'

const roomNames = (l: Level) => l.rooms.map(r => r.name)
const indoor = (l: Level) => l.rooms.filter(r => !r.outdoor)

describe.each(SAMPLE_NAMES)('sample %s', name => {
  const project = readSample(name)
  const result = validateProject(project)
  const house = project.model!.house

  test('is a current-version project with no errors and no warnings', () => {
    expect(project.schemaVersion).toBe(SCHEMA_VERSION)
    expect(result.errors).toEqual([])
    expect(result.warnings).toEqual([])
    expect(migrateProject(project)).toEqual(project)
  })

  test('is written the way the serializer writes it (plain JSON, stable diff)', () => {
    expect(serializeProject(project)).toBe(readSampleText(name))
  })

  test('holds nothing that looks like personal data', () => {
    expect(privacyFindings(project)).toEqual([])
    expect(project.meta.address).toBeUndefined()
    expect(project.meta.geo).toBeUndefined()
    expect(project.meta.ownerId).toBeUndefined()
    for (const d of project.documents) expect(d.storageKey).toBe('') // the files themselves are not shipped
  })

  test('ids are unique and every opening sits inside its wall', () => {
    const ids = collectIds(project.model).concat(collectIds(project.design.ideas))
    expect(new Set(ids).size).toBe(ids.length)
    for (const l of house.levels) {
      for (const o of l.openings) {
        const w = l.walls.find(x => x.id === o.wallId)!
        expect(w, `${o.id} on ${o.wallId}`).toBeTruthy()
        expect(o.offset - o.width / 2).toBeGreaterThanOrEqual(-0.01)
        expect(o.offset + o.width / 2).toBeLessThanOrEqual(wallLength(w) + 0.01)
      }
    }
  })

  test('rooms have a type from the enum, and the outlined ones are the closed wall loops', () => {
    for (const l of house.levels) {
      for (const r of l.rooms) expect(ROOM_TYPES, r.name).toContain(r.type)
      const sync = matchRooms(l)
      expect(sync.open, `${l.name}: rooms whose walls do not close`).toEqual([])
      expect(sync.unlabelled, `${l.name}: loops without a room`).toEqual([])
      for (const m of sync.matched) {
        const room = l.rooms.find(r => r.id === m.roomId)!
        if (!room.polygon) continue
        // the stored outline and the one derived from the walls agree within the wall-thickness slack
        expect(Math.abs(polygonArea(room.polygon) - m.room.areaM2), room.name).toBeLessThan(0.15)
      }
    }
  })

  test('every element says where it comes from', () => {
    const walk = (v: unknown, path: string) => {
      if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`))
      else if (v && typeof v === 'object') {
        const o = v as Record<string, unknown>
        if (typeof o.id === 'string' && 'prov' in o) {
          const p = o.prov as { source?: { kind?: string }; status?: string; confidence?: number }
          expect(p.source?.kind, path).toMatch(/^(document|ai|user|default|external)$/)
          expect(p.status, path).toMatch(/^(verified|ai_draft|assumed|user)$/)
          expect(p.confidence, path).toBeGreaterThanOrEqual(0)
          expect(p.confidence, path).toBeLessThanOrEqual(1)
        }
        for (const k in o) walk(o[k], `${path}.${k}`)
      }
    }
    walk(project.model, 'model')
    // nothing in the confirmed model is still an unreviewed AI draft
    expect(JSON.stringify(project.model)).not.toContain('"ai_draft"')
  })

  test('the design layer refers to the model by id and holds only loose things', () => {
    const levelIds = new Set(house.levels.map(l => l.id))
    const fixtureIds = new Set(house.levels.flatMap(l => l.fixtures.map(f => f.id)))
    expect(project.design.ideas.length).toBeGreaterThan(0)
    expect(project.design.ideas.map(i => i.id)).toContain(project.design.activeIdeaId)
    for (const idea of project.design.ideas) {
      expect(idea.modelRev).toBe(project.model!.rev)
      for (const f of idea.furniture) {
        expect(levelIds.has(f.levelId), f.id).toBe(true)
        expect(fixtureIds.has(f.id), f.id).toBe(false)
      }
    }
  })
})

describe('lagenhet-3rok', () => {
  const project = readSample('lagenhet-3rok')
  const house = project.model!.house
  const level = house.levels[0]

  test('one level, about 75 m², no site and no roof', () => {
    expect(house.levels).toHaveLength(1)
    expect(project.model!.site).toBeNull()
    expect(house.roofBodies).toEqual([])
    expect(project.meta.dwelling).toBe('apartment')
    expect(house.frame.zero).toBe('entry_floor')
    expect(level.elevation).toBe(0)
    expect(totalFloorArea(house)).toBeGreaterThan(70)
    expect(totalFloorArea(house)).toBeLessThan(80)
    expect(ceilingHeightAt(house, level, [3, 3])).toBe(level.ceilingHeight)
  })

  test('hall, kök, vardagsrum, two sovrum, badrum and a balcony', () => {
    expect(level.rooms.map(r => r.type).sort()).toEqual(['balcony', 'bathroom', 'bedroom', 'bedroom', 'hall', 'kitchen', 'living'])
    expect(roomNames(level)).toEqual(['Vardagsrum', 'Sovrum 1', 'Sovrum 2', 'Kök', 'Badrum', 'Hall', 'Balkong'])
    expect(level.rooms.find(r => r.type === 'balcony')!.outdoor).toBe(true)
    expect(house.exterior.platforms.map(p => p.kind)).toEqual(['balcony'])
    expect(level.walls.filter(w => w.kind === 'party')).toHaveLength(2)
  })

  test('shows all three layers: the draft, the corrected model, the design', () => {
    expect(project.analysis).toHaveLength(1)
    const run = project.analysis[0]
    expect(project.model!.basedOnAnalysisId).toBe(run.id)
    // the draft is still a draft, with a confidence and the page it came from on every wall
    for (const w of run.house.levels[0].walls) {
      expect(w.prov.status).toBe('ai_draft')
      expect(w.prov.source).toMatchObject({ kind: 'document', documentId: project.documents[0].id, page: 1 })
      expect(w.prov.confidence).toBeGreaterThan(0)
    }
    // one door was corrected by the customer: same id, new width, marked as the user's
    const drafted = run.house.levels[0].openings.find(o => o.id === run.findings[0].elementIds[0])!
    const corrected = level.openings.find(o => o.id === drafted.id)!
    expect([drafted.width, corrected.width]).toEqual([0.7, 0.8])
    expect(corrected.prov.status).toBe('user')
    expect(project.design.ideas[0].furniture.length).toBeGreaterThan(5)
  })

  test('the plan picture has a scale that the customer set and confirmed', () => {
    const view = project.documents[0].pages[0].views[0]
    expect(project.documents[0].pages[0].unit).toBe('px')
    expect(view.levelId).toBe(level.id)
    expect(view.scale).toMatchObject({ unitsPerMetre: 120, method: 'user_two_points', confirmed: { by: 'user' } })
    // the view's transform puts the page point of the house origin at [0, 0]
    const [a, b, c, d, e, f] = view.toFrame!
    expect(a * 128 + c * 1068 + e).toBeCloseTo(0, 6)
    expect(b * 128 + d * 1068 + f).toBeCloseTo(0, 6)
  })

  test('heights nobody stated are marked as assumed defaults', () => {
    expect(level.prov.fields!.ceilingHeight).toMatchObject({ source: { kind: 'default', rule: 'level.ceilingHeight' }, status: 'assumed' })
    const window = level.openings.find(o => o.kind === 'window' && o.prov.fields?.sill)!
    expect(window.prov.fields!.sill.source).toEqual({ kind: 'default', rule: 'window.sill' })
  })
})

describe('enplansvilla', () => {
  const project = readSample('enplansvilla')
  const house = project.model!.house
  const level = house.levels[0]
  const site = project.model!.site!

  test('one level, about 120 m², a gable roof over a flat ceiling', () => {
    expect(house.levels).toHaveLength(1)
    expect(totalFloorArea(house)).toBeGreaterThan(110)
    expect(totalFloorArea(house)).toBeLessThan(125)
    expect(house.roofBodies).toHaveLength(1)
    const roof = house.roofBodies[0]
    expect(roof).toMatchObject({ shape: 'gable', ridgeDeg: 0, pitchDeg: 27 })
    expect(ridgeHeight(roof)).toBeCloseTo(3.2 + 4.4 * Math.tan((27 * Math.PI) / 180), 9)
    // the roof starts high enough that the ceiling is flat in every room, right out to the walls
    for (const r of indoor(level)) for (const p of r.polygon!) expect(ceilingHeightAt(house, level, p)).toBe(2.5)
    // nobody uploaded a facade: the roof is a guess and says so
    expect(roof.prov).toMatchObject({ status: 'assumed', source: { kind: 'default', rule: 'roof.shape' } })
  })

  test('a divider separates the hall from the passage without a wall', () => {
    expect(level.dividers).toHaveLength(1)
    const without = deriveRooms({ walls: level.walls })
    const withDivider = deriveRooms(level)
    expect(withDivider.length).toBe(without.length + 1)
    expect(indoor(level)).toHaveLength(withDivider.length)
  })

  test('a simple plot, with the house placed inside it by one transform', () => {
    expect(site.plot!.polygon).toHaveLength(4)
    expect(site.placement).toMatchObject({ position: [8.2, 9], rotationDeg: 0 })
    for (const p of house.footprint!.polygon) expect(pointInPolygon(houseToSite(site.placement, p), site.plot!.polygon)).toBe(true)
    expect(site.roads.map(r => r.kind)).toEqual(['street', 'driveway'])
    expect(site.vegetation.length).toBeGreaterThan(0)
    // garden things belong to the design layer, in site coordinates
    expect(project.design.ideas[0].garden.map(g => g.catalogId)).toContain('bil')
  })
})

describe('the sample builder', () => {
  test.each(Object.keys(SAMPLE_BUILDERS) as (keyof typeof SAMPLE_BUILDERS)[])('%s on disk is exactly what the builder makes', name => {
    expect(serializeProject(SAMPLE_BUILDERS[name]())).toBe(readSampleText(name))
  })
})

describe('exempelhus', () => {
  const project: HouseProject = readSample('exempelhus')
  const house = project.model!.house

  test('is called Exempelhuset and is a villa on one and a half floors', () => {
    expect(project.meta.name).toBe('Exempelhuset')
    expect(house.levels.map(l => [l.name, l.kind, l.elevation, l.ceilingHeight])).toEqual([['Entréplan', 'storey', 0.1, 2.5], ['Ovanvåning', 'attic', 2.9, 2.5]])
    expect(house.stairs).toHaveLength(1)
    expect(house.roofBodies.map(r => [r.role, r.shape])).toEqual([['main', 'gable'], ['dormer', 'shed']])
  })

  test('the upper floor has sloping ceilings that come from the roof body, not from stored numbers', () => {
    const upper = house.levels[1]
    // at the knee wall's room side the ceiling is as high as the knee wall
    const knee = upper.walls.find(w => w.kind === 'knee')!
    const inside: [number, number] = [8, knee.a[1] - knee.thickness / 2]
    expect(ceilingHeightAt(house, upper, inside)).toBeCloseTo(knee.height!, 2)
    // under the ridge it is the flat ceiling
    expect(ceilingHeightAt(house, upper, [8, 4])).toBe(2.5)
    // the balcony is cut out of the roof: no roof ceiling over it
    expect(ceilingHeightAt(house, upper, [1, 2])).toBe(2.5)
  })
})
