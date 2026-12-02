import { describe, expect, test } from 'vitest'
import {
  SCHEMA_VERSION, addOpening, addRoom, addWall, assertValidProject, checkHouseShape, countFindings, validateHouse, validateLevel, validateProject,
  type Finding, type HouseProject,
} from '../../../src/core/model'
import { NOW, tinyProject } from './helpers'

const codes = (fs: Finding[]) => fs.map(f => f.code)
const house = (p: HouseProject) => p.model!.house

describe('a valid project', () => {
  test('the tiny house has no findings at all', () => {
    const { project } = tinyProject()
    const r = validateProject(project)
    expect(r.findings).toEqual([])
    expect(r.ok).toBe(true)
    expect(() => assertValidProject(project)).not.toThrow()
  })

  test('survives a JSON round trip unchanged', () => {
    const { project } = tinyProject()
    expect(JSON.parse(JSON.stringify(project))).toEqual(project)
  })
})

describe('shape', () => {
  test.each([null, 42, 'text', [], {}])('never throws on %j', input => {
    const r = validateProject(input)
    expect(r.ok).toBe(false)
    expect(r.errors[0].code).toBe('malformed')
  })

  test('says which field is wrong, in Swedish', () => {
    const { project, level } = tinyProject()
    ;(level.walls[0] as unknown as { thickness: unknown }).thickness = 'tjock'
    const r = validateProject(project)
    expect(r.ok).toBe(false)
    expect(r.errors[0].data?.path).toBe('$.model.house.levels[0].walls[0].thickness')
    expect(r.errors[0].message).toMatch(/ska vara ett tal/)
  })

  test('NaN and Infinity are not numbers', () => {
    const { project, level } = tinyProject()
    level.walls[0].a = [NaN, 0]
    expect(validateProject(project).errors[0].code).toBe('malformed')
  })

  test('an unknown room type is refused', () => {
    const { project, level } = tinyProject()
    ;(level.rooms[0] as unknown as { type: string }).type = 'sovrum'
    expect(validateProject(project).errors[0].data?.path).toBe('$.model.house.levels[0].rooms[0].type')
  })

  test('checkHouseShape checks a pipeline draft on its own', () => {
    const { project } = tinyProject()
    expect(checkHouseShape(house(project))).toEqual([])
    expect(checkHouseShape({ levels: [] })[0].code).toBe('malformed')
  })
})

describe('hard errors', () => {
  test('a schema version from the future', () => {
    const { project } = tinyProject()
    project.schemaVersion = SCHEMA_VERSION + 1
    const r = validateProject(project)
    expect(codes(r.errors)).toContain('unknown_schema_version')
  })

  test('an opening whose wall is gone', () => {
    const { project, level } = tinyProject()
    level.openings[0].wallId = 'wall_saknas'
    const r = validateProject(project)
    const f = r.errors.find(e => e.code === 'dangling_reference')!
    expect(f.elementIds).toEqual([level.openings[0].id])
    expect(f.levelId).toBe(level.id)
    expect(f.message).toMatch(/vägg som inte finns/)
  })

  test('a wall of no length', () => {
    const { project, level, ctx } = tinyProject()
    const w = addWall(level, { a: [1, 1], b: [1, 1.01] }, ctx)
    const r = validateProject(project)
    expect(r.errors.map(e => [e.code, e.elementIds])).toContainEqual(['wall_zero_length', [w.id]])
  })

  test('an opening that sticks out past the end of its wall', () => {
    const { project, level } = tinyProject()
    const door = level.openings[0]
    door.offset = 5.8 // the wall is 6 m, the door 0.9 m: its end would be at 6.25
    const r = validateProject(project)
    const f = r.errors.find(e => e.code === 'opening_outside_wall')!
    expect(f.elementIds).toEqual([door.id, door.wallId])
    expect(f.at).toEqual([5.8, 0])
    expect(f.message).toMatch(/sticker ut utanför sin vägg/)
  })

  test('an opening may reach exactly to the end of its wall', () => {
    const { project, level } = tinyProject()
    level.openings[0].offset = 0.45
    expect(validateProject(project).errors).toEqual([])
  })

  test('an opening with its head below its sill', () => {
    const { project, level } = tinyProject()
    level.openings[1].head = 0.5
    expect(codes(validateProject(project).errors)).toContain('opening_size_invalid')
  })

  test('levels in the wrong order', () => {
    const { project } = tinyProject()
    const upper = structuredClone(house(project).levels[0])
    upper.id = 'lvl_upper'
    upper.name = 'Övre plan'
    upper.elevation = -3
    for (const list of [upper.walls, upper.openings, upper.rooms]) for (const e of list) e.id += '_u'
    for (const o of upper.openings) o.wallId += '_u'
    house(project).levels.push(upper) // pushed last although it lies lowest
    const r = validateProject(project)
    expect(codes(r.errors)).toContain('level_order')
  })

  test('a floor that lies below the ceiling of the level under it', () => {
    const { project } = tinyProject()
    const upper = structuredClone(house(project).levels[0])
    upper.id = 'lvl_upper'
    upper.name = 'Övre plan'
    upper.elevation = 2.0 // the ceiling below is at 0.2 + 2.5
    for (const list of [upper.walls, upper.openings, upper.rooms]) for (const e of list) e.id += '_u'
    for (const o of upper.openings) o.wallId += '_u'
    house(project).levels.push(upper)
    const f = validateProject(project).errors.find(e => e.code === 'level_overlap')!
    expect(f.message).toMatch(/ligger lägre än taket/)
  })

  test('a house without levels', () => {
    const { project } = tinyProject()
    house(project).levels = []
    expect(codes(validateProject(project).errors)).toContain('no_levels')
  })

  test('two elements with the same id', () => {
    const { project, level } = tinyProject()
    level.walls[1].id = level.walls[0].id
    const f = validateProject(project).errors.find(e => e.code === 'duplicate_id')!
    expect(f.elementIds).toEqual([level.walls[0].id])
  })

  test('a stair to a level that does not exist', () => {
    const { project, level } = tinyProject()
    house(project).stairs.push({
      id: 'stair_1', prov: level.prov, fromLevelId: level.id, toLevelId: 'lvl_saknas', well: [[1, 1], [2, 1], [2, 2], [1, 2]],
      geometry: { kind: 'explicit', steps: [] },
    })
    expect(codes(validateProject(project).errors)).toContain('dangling_reference')
  })

  test('a value that points at a document the project does not have', () => {
    const { project, level } = tinyProject()
    level.walls[0].prov = { source: { kind: 'document', documentId: 'doc_saknas', page: 1 }, status: 'verified', confidence: 1 }
    const f = validateProject(project).errors.find(e => e.code === 'dangling_reference')!
    expect(f.data?.field).toBe('documentId')
  })

  test('a confidence outside 0 to 1', () => {
    const { project, level } = tinyProject()
    level.walls[0].prov.confidence = 1.4
    expect(codes(validateProject(project).errors)).toContain('confidence_out_of_range')
  })

  test('a room outline with two corners', () => {
    const { project, level } = tinyProject()
    level.rooms[0].polygon = [[0, 0], [1, 1]]
    expect(codes(validateProject(project).errors)).toContain('polygon_invalid')
  })

  test('assertValidProject throws with the Swedish messages', () => {
    const { project, level } = tinyProject()
    level.openings[0].offset = 99
    expect(() => assertValidProject(project)).toThrow(/sticker ut utanför sin vägg/)
  })
})

describe('soft findings for the 2D check', () => {
  test('a room that is not closed', () => {
    const { project, level } = tinyProject()
    // take away the east wall: the kitchen has no wall along x = 6
    level.walls = level.walls.filter(w => !(w.a[0] === 6 && w.b[0] === 6))
    const r = validateProject(project)
    expect(r.ok).toBe(true)
    const f = r.warnings.find(w => w.code === 'room_not_closed')!
    expect(f.elementIds).toEqual([level.rooms[1].id])
    expect(f.at![0]).toBeCloseTo(5.85, 6)
    expect(f.message).toMatch(/inte helt omgivet av väggar/)
  })

  test('a divider closes a room as well as a wall does', () => {
    const { project, level, ctx } = tinyProject()
    const inner = level.walls.find(w => w.kind === 'interior')!
    level.walls = level.walls.filter(w => w !== inner)
    level.openings = level.openings.filter(o => o.wallId !== inner.id)
    expect(validateLevel(level).map(f => f.code)).toContain('room_not_closed')
    level.dividers.push({ id: ctx.ids!('div'), prov: level.prov, a: [3, 0], b: [3, 4] })
    expect(validateLevel(level).filter(f => f.code === 'room_not_closed')).toEqual([])
    expect(validateProject(project).ok).toBe(true)
  })

  test('walls on top of each other', () => {
    const { project, level, ctx } = tinyProject()
    const twin = addWall(level, { a: [1, 0.02], b: [4, 0.02], kind: 'exterior', thickness: 0.3 }, ctx)
    const f = validateProject(project).warnings.find(w => w.code === 'walls_overlap')!
    expect(f.elementIds).toContain(twin.id)
    expect(f.data?.length).toBeCloseTo(3, 6)
  })

  test('a door that is not 0.6 to 1.1 m wide', () => {
    const { project, level } = tinyProject()
    level.openings[2].width = 1.6
    const f = validateProject(project).warnings.find(w => w.code === 'door_width_implausible')!
    expect(f.elementIds).toEqual([level.openings[2].id])
    expect(f.message).toMatch(/160 cm bred/)
  })

  test('doors of 60 cm and 110 cm are still fine', () => {
    const { project, level } = tinyProject()
    level.openings[0].width = 1.1
    level.openings[2].width = 0.6
    expect(validateProject(project).warnings).toEqual([])
  })

  test('a drawing read in millimetres: the scale is suspect and the area absurd', () => {
    const { project, level } = tinyProject()
    const k = 1000
    for (const w of level.walls) { w.a = [w.a[0] * k, w.a[1] * k]; w.b = [w.b[0] * k, w.b[1] * k]; w.thickness *= k }
    for (const o of level.openings) { o.offset *= k; o.width *= k }
    for (const r of level.rooms) { r.polygon = r.polygon!.map(p => [p[0] * k, p[1] * k]); r.labelAt = [r.labelAt[0] * k, r.labelAt[1] * k] }
    const r = validateProject(project)
    const scale = r.warnings.find(w => w.code === 'scale_suspect')!
    expect(scale.data?.suggestedFactor).toBeCloseTo(0.8 / 850, 9)
    expect(scale.message).toMatch(/Skalan är troligen fel/)
    expect(codes(r.warnings)).toContain('total_area_out_of_range')
    expect(codes(r.warnings)).toContain('wall_thickness_implausible')
  })

  test('a drawing read ten times too small', () => {
    const { project, level } = tinyProject()
    for (const o of level.openings) o.width /= 10
    const f = validateProject(project).warnings.find(w => w.code === 'scale_suspect')!
    expect(f.message).toMatch(/gånger för litet/)
  })

  test('a room whose area disagrees with the printed one', () => {
    const { project, level } = tinyProject()
    level.rooms[0].statedAreaM2 = 14 // the outline measures 2.8 x 3.7 = 10.36
    const f = validateProject(project).warnings.find(w => w.code === 'room_area_mismatch')!
    expect(f.data).toMatchObject({ statedM2: 14 })
    expect(f.data!.measuredM2).toBeCloseTo(10.36, 6)
    expect(f.message).toMatch(/10,4 m².*14,0 m²/)
  })

  test('a printed area within five percent is fine', () => {
    const { project, level } = tinyProject()
    level.rooms[0].statedAreaM2 = 10.5
    expect(validateProject(project).findings).toEqual([])
  })

  test('two rooms on the same floor area', () => {
    const { project, level, ctx } = tinyProject()
    addRoom(level, { name: 'Dubblett', polygon: [[0.15, 0.15], [2.95, 0.15], [2.95, 3.85], [0.15, 3.85]] }, ctx)
    expect(codes(validateProject(project).warnings)).toContain('rooms_overlap')
  })

  test('two openings in each other on one wall', () => {
    const { project, level, ctx } = tinyProject()
    addOpening(level, { kind: 'window', wallId: level.openings[0].wallId, offset: 1.8, width: 1.0 }, ctx)
    expect(codes(validateProject(project).warnings)).toContain('openings_overlap')
  })

  test('a ceiling of 1.8 m', () => {
    const { project, level } = tinyProject()
    level.ceilingHeight = 1.8
    expect(codes(validateProject(project).warnings)).toContain('ceiling_height_implausible')
  })

  test('a room that is only a label is a note, not a problem', () => {
    const { project, level, ctx } = tinyProject()
    addRoom(level, { name: 'Matplats', labelAt: [4.5, 3] }, ctx)
    const r = validateProject(project)
    expect(r.warnings).toEqual([])
    expect(r.infos.map(f => f.code)).toEqual(['room_without_outline'])
  })

  test('a wall that ends in the open is a note', () => {
    const { project, level, ctx } = tinyProject()
    addWall(level, { a: [4.5, 4], b: [4.5, 2.5] }, ctx)
    const r = validateProject(project)
    const f = r.infos.find(i => i.code === 'wall_end_free')!
    expect(f.at).toEqual([4.5, 2.5])
    expect(r.ok).toBe(true)
  })

  test('sharing without a confirmed scale', () => {
    const { project } = tinyProject()
    project.model!.scaleConfirmed = false
    project.meta.share = { enabled: true, shareId: 'abc', mode: 'view' }
    expect(codes(validateProject(project).warnings)).toContain('share_without_scale')
  })

  test('furniture left on a level that was removed is reported, not deleted', () => {
    const { project } = tinyProject()
    project.design.ideas.push({
      id: 'idea_1', name: 'Test', createdAt: NOW, updatedAt: NOW, createdBy: 'user', modelRev: 1,
      furniture: [{ id: 'furn_1', catalogId: 'soffa', name: 'Soffa', levelId: 'lvl_borta', pose: { at: [1, 1], rotationDeg: 0, elevation: 0 }, size: [2, 0.9], height: 0.8, placedBy: 'user' }],
      fixtureOverrides: {}, surfaces: [{ target: { kind: 'room_walls', roomId: 'room_borta' }, material: { color: '#ffffff' } }], garden: [],
    })
    const r = validateProject(project)
    expect(r.ok).toBe(true)
    const f = r.warnings.find(w => w.code === 'orphan_design_reference')!
    expect(f.elementIds).toEqual(['furn_1'])
    expect(f.data).toMatchObject({ items: 1, surfaces: 1 })
    expect(project.design.ideas[0].furniture).toHaveLength(1)
  })

  test('a value marked verified that is really a default', () => {
    const { project, level } = tinyProject()
    level.walls[0].prov = { source: { kind: 'default', rule: 'wall.thickness.exterior' }, status: 'verified', confidence: 0.5 }
    expect(codes(validateProject(project).warnings)).toContain('provenance_inconsistent')
  })
})

describe('messages', () => {
  test('every finding has a Swedish sentence without an em dash, and the ids it is about', () => {
    const { project, level, ctx } = tinyProject()
    level.openings[0].offset = 99
    level.openings[2].width = 2
    level.rooms[0].statedAreaM2 = 30
    addWall(level, { a: [1, 1], b: [1, 1] }, ctx)
    const r = validateProject(project)
    expect(r.findings.length).toBeGreaterThanOrEqual(4)
    for (const f of r.findings) {
      expect(f.message.length).toBeGreaterThan(15)
      expect(f.message).not.toMatch(/[—–]/)
      expect(f.message).toMatch(/[.?]$/)
      expect(Array.isArray(f.elementIds)).toBe(true)
    }
    expect(countFindings(r.findings).error).toBe(r.errors.length)
  })

  test('validateHouse works on a draft before it is in a project', () => {
    const { project } = tinyProject()
    expect(validateHouse(house(project))).toEqual([])
  })
})
