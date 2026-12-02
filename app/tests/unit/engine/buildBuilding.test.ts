// buildBuilding: a HouseProject becomes the engine's Building. Tested on the three samples and on
// small projects made for the purpose: more floors, a turned house, a draft with bad walls.
import { describe, expect, test } from 'vitest'
import { activeIdea, buildBuilding } from '../../../src/engine/buildBuilding'
import {
  applyVariant, ceilingAt, collide, emptyState, floorAt, hasAdditions, obstacles, pointInPolygon, roofCeilingAt, roomAt, surfaceHeight,
  wallLength, wallPieces, wallTopFor, withRoomTypes, type Building, type P2,
} from '../../../src/engine/building'
import { groundArea, entranceSide } from '../../../src/engine/Camera'
import { facadeLamps, ceilingLamps } from '../../../src/engine/House'
import { addLevel, addOpening, addRoom, addWall, ceilingHeightAt, houseToSite, type HouseProject, type RoofBody } from '../../../src/core/model'
import { SAMPLE_NAMES, readSample, tinyProject } from '../model/helpers'

const quiet = { warn: () => {} }
const build = (p: HouseProject) => { const warnings: string[] = []; return { b: buildBuilding(p, undefined, { warn: m => warnings.push(m) }), warnings } }
const centroid = (poly: P2[]): P2 => [poly.reduce((s, p) => s + p[0], 0) / poly.length, poly.reduce((s, p) => s + p[1], 0) / poly.length]

describe.each(SAMPLE_NAMES)('sample %s', name => {
  const project = readSample(name)
  const house = project.model!.house
  const { b, warnings } = build(project)

  test('builds without anything being skipped', () => {
    expect(warnings).toEqual([])
    expect(b.id).toBe(project.meta.id)
  })

  test('counts: every level, wall, opening, room, fitting and piece of furniture is there, under its own id', () => {
    expect(b.floors.map(f => f.id)).toEqual(house.levels.map(l => l.id))
    house.levels.forEach((l, i) => {
      const f = b.floors[i]
      expect(f.walls.map(w => w.id)).toEqual(l.walls.map(w => w.id))
      expect(f.openings.map(o => o.id)).toEqual(l.openings.map(o => o.id))
      expect(f.rooms.map(r => r.id)).toEqual(l.rooms.map(r => r.id))
      expect(f.rooms.map(r => r.type)).toEqual(l.rooms.map(r => r.type))
      expect(f.columns).toHaveLength(l.columns.length)
      expect(f.level).toBe(l.elevation)
      expect(f.ceilingHeight).toBe(l.ceilingHeight)
    })
    const idea = activeIdea(project)!
    const ids = [...house.levels.flatMap(l => l.fixtures.map(x => x.id)), ...idea.furniture.map(x => x.id)]
    expect(b.items.map(i => i.id)).toEqual(ids)
    expect(b.items.filter(i => i.furniture)).toHaveLength(idea.furniture.length)
    expect(b.stairs).toHaveLength(house.stairs.length)
    expect(b.platforms).toHaveLength(house.exterior.platforms.length)
    expect(b.chimneys).toHaveLength(house.exterior.chimneys.length)
    expect(b.skylights).toHaveLength(house.skylights.length)
  })

  test('nothing is invented: no roof, dormer, balcony or chimney beyond what the project has', () => {
    expect(b.roofKind === 'none').toBe(house.roofBodies.length === 0)
    expect(b.dormers.length).toBeLessThanOrEqual(house.roofBodies.filter(r => r.role === 'dormer').length)
    expect(!!b.balcony).toBe(house.exterior.platforms.length > 0)
    if (!house.exterior.gutters) expect(b.gutters).toBeNull()
    if (!project.model!.site) { expect(b.site).toBeNull(); expect(b.plot).toEqual([]); expect(b.noBuild).toBeNull() }
  })

  test('bounds: the footprint is where the placement puts it, and everything stands inside it', () => {
    const site = project.model!.site
    const want = house.footprint!.polygon.map(p => (site ? houseToSite(site.placement, p) : p))
    b.footprint.forEach((p, i) => { expect(p[0]).toBeCloseTo(want[i][0], 6); expect(p[1]).toBeCloseTo(want[i][1], 6) })
    const { minX, maxX, minY, maxY } = b.bbox
    for (const f of b.floors) {
      expect(f.outline.length).toBeGreaterThanOrEqual(3)
      for (const w of f.walls) for (const p of [w.a, w.b]) {
        expect(p[0]).toBeGreaterThanOrEqual(minX - 1e-6); expect(p[0]).toBeLessThanOrEqual(maxX + 1e-6)
        expect(p[1]).toBeGreaterThanOrEqual(minY - 1e-6); expect(p[1]).toBeLessThanOrEqual(maxY + 1e-6)
      }
      // an opening lies on its wall
      for (const o of f.openings) {
        const w = f.walls.find(x => x.id === o.wallId)!
        const L = wallLength(w), u = [(w.b[0] - w.a[0]) / L, (w.b[1] - w.a[1]) / L]
        expect(Math.abs((o.at[0] - w.a[0]) * u[1] - (o.at[1] - w.a[1]) * u[0])).toBeLessThan(1e-5)
      }
    }
    expect(b.levels.ridge).toBeGreaterThanOrEqual(b.floors[b.floors.length - 1].level + 2)
  })

  test('ceilings: flat at the ceiling height, and under a roof never above what the model says', () => {
    b.floors.forEach((f, fi) => {
      const level = house.levels[fi]
      for (const r of f.rooms) {
        if (!r.polygon || r.outdoor || r.ceiling) continue
        const c = centroid(r.polygon)
        if (!pointInPolygon(c, r.polygon)) continue
        const h = ceilingAt(b, fi, c)
        expect(h).toBeGreaterThan(1.5)
        expect(h).toBeLessThanOrEqual(f.ceilingHeight + 1e-9)
        if (b.roofKind === 'bodies') {
          // the engine and the model agree on the height under a sloping roof (house frame against world frame)
          const site = project.model!.site
          const inHouse = level.rooms.find(x => x.id === r.id)!.polygon!
          expect(h).toBeCloseTo(ceilingHeightAt(house, level, centroid(inHouse)), 6)
          expect(site ? houseToSite(site.placement, centroid(inHouse))[0] : c[0]).toBeCloseTo(c[0], 6)
        }
        if (b.roofKind === 'none') expect(h).toBe(f.ceilingHeight)
      }
    })
    if (b.roofKind === 'none') expect(roofCeilingAt(b, centroid(b.footprint))).toBeNull()
    const lamps = ceilingLamps(b)
    expect(lamps.length).toBeGreaterThanOrEqual(b.floors.flatMap(f => f.rooms.filter(r => !r.outdoor && r.polygon)).length / 2)
    // no lamp hangs outdoors, and every lamp hangs at its floor's ceiling or lower
    for (const l of lamps) {
      const f = b.floors[l.floorIdx]
      expect(f.rooms.find(r => r.name === l.room)?.outdoor).toBeFalsy()
      expect(l.y).toBeLessThanOrEqual(Math.max(f.level + f.ceilingHeight, b.levels.collar) + 1e-9)
    }
  })

  test('collision: walls, closed doors, fittings and railings block; open doors let through', () => {
    const closed = obstacles(b, () => false), open = obstacles(b, () => true)
    const wallBoxes = b.floors.flatMap((f, fi) => f.walls.flatMap(w => wallPieces(w, f.openings, f.level, wallTopFor(b, fi, w)).filter(p => p.part === 'wall')))
    expect(closed.length).toBeGreaterThan(wallBoxes.length)
    expect(closed.length).toBeGreaterThan(open.length)
    expect(closed.filter(o => !o.wall).length).toBe(open.filter(o => !o.wall).length)
    // someone put into the middle of a solid wall piece is pushed out of it (with only the walls to bump into)
    const wallsOnly = closed.filter(o => o.wall)
    for (const p of wallBoxes.filter(x => x.y1 - x.y0 > 1.5 && Math.hypot(x.b[0] - x.a[0], x.b[1] - x.a[1]) > 1).slice(0, 12)) {
      const mid: P2 = [(p.a[0] + p.b[0]) / 2 + 0.01, (p.a[1] + p.b[1]) / 2 + 0.01]
      const out = collide(mid, 0.25, p.y0, wallsOnly)
      const L = Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]), u = [(p.b[0] - p.a[0]) / L, (p.b[1] - p.a[1]) / L]
      const off = Math.abs((out[0] - p.a[0]) * u[1] - (out[1] - p.a[1]) * u[0])
      const s = (out[0] - p.a[0]) * u[0] + (out[1] - p.a[1]) * u[1]
      expect(off >= p.thickness / 2 + 0.25 - 1e-6 || s < -0.25 + 1e-6 || s > L + 0.25 - 1e-6, p.wallId).toBe(true)
    }
    // every platform railing is an obstacle
    const rails = b.platforms.flatMap(pl => pl.railingEdges.map(() => pl))
    expect(closed.filter(o => o.wall && rails.some(pl => Math.abs(o.y0 - pl.floorLevel) < 1e-9 && Math.abs(o.y1 - pl.floorLevel - pl.railingHeight) < 1e-9)).length).toBeGreaterThanOrEqual(rails.length)
  })

  test('walking: every room with an outline can be stood in, on its own floor', () => {
    b.floors.forEach((f, fi) => {
      for (const r of f.rooms) {
        if (!r.polygon || r.outdoor) continue
        const c = centroid(r.polygon)
        if (!pointInPolygon(c, r.polygon)) continue
        expect(roomAt(b, c, fi)?.id).toBe(r.id)
        expect(surfaceHeight(b, c, f.level + 0.1)).toBeCloseTo(f.level, 9)
        expect(floorAt(b, f.level)).toBe(fi)
      }
    })
    // far outside is the ground; on a platform one stands on its deck
    expect(surfaceHeight(b, [b.bbox.minX - 20, b.bbox.minY - 20], b.ground + 0.1)).toBe(b.ground)
    for (const pl of b.platforms) expect(surfaceHeight(b, centroid(pl.polygon), pl.floorLevel + 0.1)).toBeCloseTo(pl.floorLevel, 9)
    expect(b.ground).toBeLessThanOrEqual(b.floors[0].level)
  })

  test('cameras and lamps have something to stand on, with or without a plot', () => {
    const area = groundArea(b)
    expect(area.length).toBeGreaterThanOrEqual(3)
    for (const p of area) expect(Number.isFinite(p[0]) && Number.isFinite(p[1])).toBe(true)
    expect(Math.hypot(...entranceSide(b))).toBeCloseTo(1, 9)
    const outerDoors = b.floors[0].openings.filter(o => (o.kind === 'dörr' || o.kind === 'pardörr') && !o.optional && b.floors[0].walls.find(w => w.id === o.wallId)?.kind === 'yttervägg')
    expect(facadeLamps(b)).toHaveLength(b.facadeLamps ?? outerDoors.length)
    expect(b.geo.assumed).toBe(!project.meta.geo && !project.model!.site?.frame.geo)
  })

  test('the idea on top: furniture, colours and garden come from the active idea, and none of it without one', () => {
    const idea = activeIdea(project)!
    const bare = buildBuilding(project, null, quiet)
    expect(bare.items.filter(i => i.furniture)).toEqual([])
    expect(bare.garden).toEqual([])
    expect(b.garden).toHaveLength(idea.garden.length)
    for (const s of idea.surfaces) {
      if (s.target.kind === 'room_walls') {
        const roomId = s.target.roomId
        const f = b.floors.find(x => x.rooms.some(r => r.id === roomId))!
        const r = f.rooms.find(x => x.id === roomId)!
        expect(b.materials[`wall:${f.name}:${r.name}`]).toBe(s.material.color)
        expect(bare.materials[`wall:${f.name}:${r.name}`]).toBeUndefined()
      }
      if (s.target.kind === 'exterior') expect(b.materials[s.target.part]).toBe(s.material.color)
    }
    // a variant made in the studio lies on top of that and does not lose the idea's garden
    const v = { ...emptyState(), materials: { facade: '#123456' } }
    const shown = applyVariant(b, v)
    expect(shown.materials.facade).toBe('#123456')
    expect(shown.garden).toEqual(b.garden)
  })

  test('items know what kind of room they stand in', () => {
    const typed = withRoomTypes(b)
    const wet = typed.filter(i => i.type === 'wc' || i.type === 'dusch' || i.type === 'badkar')
    expect(wet.length).toBeGreaterThan(0)
    for (const i of wet) expect(['bathroom', 'wc'], i.id).toContain(i.roomType)
    for (const i of typed.filter(x => x.type === 'spishäll')) expect(['bathroom', 'wc', 'laundry']).not.toContain(i.roomType)
  })
})

describe('the three samples, each its own kind of home', () => {
  test('the apartment: no roof, no site, one floor with a flat ceiling, the ground just under the floor', () => {
    const { b } = build(readSample('lagenhet-3rok'))
    expect([b.roofKind, b.site, b.plot.length, b.plinth, b.floors.length]).toEqual(['none', null, 0, false, 1])
    expect(b.ground).toBeCloseTo(-0.02, 9)
    expect(b.levels.ridge).toBeCloseTo(2.5 + 0.2, 9)
    expect(b.floors[0].walls.filter(w => w.party).length).toBeGreaterThan(0)
    expect(b.geo.assumed).toBe(true)
    // the balcony is outside the walls and still a room one can stand in
    const balcony = b.floors[0].rooms.find(r => r.outdoor)!
    expect(roomAt(b, centroid(balcony.polygon!), 0)?.id).toBe(balcony.id)
    expect(b.platforms[0].railingStyle).toBe('glass')
  })
  test('the one-storey villa: a gable roof as a roof body, a flat ceiling under it, a terrace and a plot', () => {
    const { b } = build(readSample('enplansvilla'))
    expect([b.roofKind, b.roofBodies.length, b.floors.length, b.plinth]).toEqual(['bodies', 1, 1, true])
    expect(b.roofBodies[0].shape).toBe('gable')
    expect(b.levels.ridge).toBeCloseTo(3.2 + 4.4 * Math.tan((27 * Math.PI) / 180), 6)
    expect(b.plot).toHaveLength(4)
    expect(b.site!.roads.every(r => (r.polygon?.length ?? 0) >= 4)).toBe(true)
    expect(ceilingAt(b, 0, centroid(b.footprint))).toBe(2.5)
    expect(b.balcony?.polygon).toEqual(b.platforms[0].polygon)
    expect(b.garden.find(g => g.onBalcony)).toBeTruthy()
  })
  test('the example house: two floors, the old roof with its dormer and cut-out, a stair, extras that are decided but not drawn', () => {
    const { b } = build(readSample('exempelhus'))
    expect([b.roofKind, b.dormers.length, b.roof!.southCuts.length, b.floors.length, b.stairs.length]).toEqual(['legacy', 1, 1, 2, 1])
    expect(hasAdditions(b)).toBe(true)
    expect(b.entrance?.drawn).toBe('pardörr')
    expect([b.stairs[0].from, b.stairs[0].to]).toEqual([0, 1])
    // walking up the stair: each step is within reach of the one before, and the top step reaches the upper floor
    let feet = b.floors[0].level
    for (const step of b.stairs[0].steps) { const h = surfaceHeight(b, centroid(step.polygon), feet); expect(h - feet).toBeLessThanOrEqual(0.36); feet = h }
    expect(b.floors[1].level - feet).toBeLessThanOrEqual(0.36)
    // asked for, the same house is drawn with roof bodies instead (its dormer and cut-out are then left out, and said so)
    const warnings: string[] = []
    const bodies = buildBuilding(readSample('exempelhus'), undefined, { roof: 'bodies', warn: m => warnings.push(m) })
    expect([bodies.roofKind, bodies.roof, bodies.roofBodies.length]).toEqual(['bodies', null, 1])
    expect(warnings).toHaveLength(2)
    expect(bodies.levels.ridge).toBeCloseTo(b.levels.ridge, 9)
  })
})

describe('homes made for the test', () => {
  /** tinyProject with `n` storeys of the same plan, 2.8 m apart. */
  function storeys(n: number) {
    const t = tinyProject()
    const house = t.project.model!.house
    const first = house.levels[0]
    for (let i = 1; i < n; i++) {
      const l = addLevel(house, { name: `Plan ${i + 1}`, elevation: first.elevation + 2.8 * i }, t.ctx)
      for (const w of first.walls) addWall(l, { a: w.a, b: w.b, kind: w.kind, thickness: w.thickness }, t.ctx)
      const host = l.walls[0]
      addOpening(l, { kind: 'window', wallId: host.id, offset: 2 }, t.ctx)
      addRoom(l, { name: 'Sovrum', labelAt: [1.5, 2] }, t.ctx)
    }
    return t
  }

  test('a project without a model cannot be built', () => {
    const p = readSample('lagenhet-3rok')
    p.model = null
    expect(() => buildBuilding(p)).toThrow(/no confirmed model/)
  })

  test('one to four floors: walls reach the floor above, floors stack, heights find their floor', () => {
    for (const n of [1, 2, 3, 4]) {
      const { project } = storeys(n)
      const { b } = build(project)
      expect(b.floors).toHaveLength(n)
      expect(new Set(b.floors.map(f => f.name)).size).toBe(n)
      const ids = b.floors.flatMap(f => [...f.walls, ...f.openings].map(x => x.id))
      expect(new Set(ids).size).toBe(ids.length)
      b.floors.forEach((f, fi) => {
        const outer = f.walls.find(w => w.kind === 'yttervägg')!, inner = f.walls.find(w => w.kind === 'innervägg')
        expect(wallTopFor(b, fi, outer)).toBeCloseTo(fi < n - 1 ? b.floors[fi + 1].level : f.level + f.ceilingHeight, 9)
        if (inner) expect(wallTopFor(b, fi, inner)).toBeCloseTo(f.level + f.ceilingHeight, 9)
        expect(floorAt(b, f.level + 0.05)).toBe(fi)
        expect(surfaceHeight(b, [3, 2], f.level + 0.1)).toBeCloseTo(f.level, 9)
        expect(ceilingAt(b, fi, [1, 2])).toBe(f.ceilingHeight)
        expect(roomAt(b, [1.5, 2], fi)).not.toBeNull()
      })
      // lamps on every floor
      expect(new Set(ceilingLamps(b).map(l => l.floorIdx)).size).toBe(n)
      expect(b.levels.ridge).toBeCloseTo(b.floors[n - 1].level + b.floors[n - 1].ceilingHeight + 0.2, 9)
    }
  })

  test('rooms and floors with the same name are told apart', () => {
    const { project } = storeys(2)
    const house = project.model!.house
    house.levels[1].name = house.levels[0].name
    addRoom(house.levels[0], { name: 'Sovrum', labelAt: [4.5, 2] }, undefined)
    const { b } = build(project)
    expect(b.floors[0].name).not.toBe(b.floors[1].name)
    const names = b.floors[0].rooms.map(r => r.name)
    expect(new Set(names).size).toBe(names.length)
  })

  test('a house without a footprint gets its outline from its outer walls', () => {
    const { project } = tinyProject()
    const house = project.model!.house
    house.footprint = null
    const { b, warnings } = build(project)
    expect(warnings).toEqual([])
    const t = house.levels[0].walls.find(w => w.kind === 'exterior')!.thickness
    expect(b.bbox.minX).toBeCloseTo(-t / 2, 6)
    expect(b.bbox.maxX).toBeCloseTo(6 + t / 2, 6)
    expect(b.bbox.maxY).toBeCloseTo(4 + t / 2, 6)
    // a room without an outline still stands on the floor of the level
    house.levels[0].rooms.forEach(r => { delete r.polygon })
    const open = build(project).b
    expect(surfaceHeight(open, [3, 2], open.floors[0].level + 0.1)).toBe(open.floors[0].level)
    expect(roomAt(open, [1, 2], 0)).not.toBeNull()
  })

  test('walls that meet at their centre lines become butt joints, with the corners closed', () => {
    const { project } = tinyProject()
    const { b } = build(project)
    const raw = buildBuilding(project, undefined, { joins: false, ...quiet })
    const moved = b.floors[0].walls.filter((w, i) => w.a.some((v, k) => v !== raw.floors[0].walls[i].a[k]) || w.b.some((v, k) => v !== raw.floors[0].walls[i].b[k]))
    expect(moved.length).toBeGreaterThan(0)
    // every corner of the box is inside exactly one wall, a hand's width out from the centre lines' crossing
    const t = b.floors[0].walls.find(w => w.kind === 'yttervägg')!.thickness
    const inside = (p: P2) => b.floors[0].walls.filter(w => {
      const L = wallLength(w), u = [(w.b[0] - w.a[0]) / L, (w.b[1] - w.a[1]) / L]
      const s = (p[0] - w.a[0]) * u[0] + (p[1] - w.a[1]) * u[1], off = Math.abs((p[0] - w.a[0]) * u[1] - (p[1] - w.a[1]) * u[0])
      return s > 1e-6 && s < L - 1e-6 && off < w.thickness / 2 - 1e-6
    }).length
    for (const c of [[0, 0], [6, 0], [6, 4], [0, 4]] as P2[]) for (const d of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as P2[]) expect(inside([c[0] + d[0] * t * 0.3, c[1] + d[1] * t * 0.3])).toBe(1)
    // doors and windows stay where they were
    expect(b.floors[0].openings.map(o => o.at)).toEqual(raw.floors[0].openings.map(o => o.at))
  })

  test('a draft with bad walls is drawn without them, and says what it left out', () => {
    const { project, level, ctx } = tinyProject()
    const first = level.walls[0]
    // a wall of no length, a wall drawn twice, an opening without a wall and one without a size
    addWall(level, { a: [1, 1], b: [1.01, 1], kind: 'interior' }, ctx)
    const twin = addWall(level, { a: first.a, b: first.b, kind: first.kind, thickness: first.thickness }, ctx)
    const moved = addOpening(level, { kind: 'window', wallId: twin.id, offset: 4.5, width: 0.6 }, ctx)
    level.openings.push({ ...level.openings[0], id: 'orphan', wallId: 'nowhere' })
    level.openings.push({ ...level.openings[0], id: 'flat', width: 0 })
    const { b, warnings } = build(project)
    expect(warnings).toHaveLength(4)
    const f = b.floors[0]
    expect(f.walls).toHaveLength(level.walls.length - 2)
    expect(f.walls.some(w => w.id === twin.id)).toBe(false)
    // the window of the doubled wall moved to the wall that stays
    expect(f.openings.find(o => o.id === moved.id)?.wallId).toBe(first.id)
    expect(f.openings.some(o => o.id === 'orphan' || o.id === 'flat')).toBe(false)
    expect(obstacles(b, () => false).length).toBeGreaterThan(4)
  })

  test('a house turned on its plot: walls, roof and furniture turn with it', () => {
    const project = readSample('enplansvilla')
    const straight = build(project).b
    project.model!.site!.placement.rotationDeg = 90
    const { b } = build(project)
    expect(b.frame).toEqual({ position: [8.2, 9], rotationDeg: 90 })
    // 15.6 x 8.8 becomes 8.8 x 15.6, turned about the house origin
    expect(b.bbox.maxX - b.bbox.minX).toBeCloseTo(8.8, 6)
    expect(b.bbox.maxY - b.bbox.minY).toBeCloseTo(15.6, 6)
    expect(Math.abs(b.roofBodies[0].r[1])).toBeCloseTo(1, 9)
    expect(b.levels.ridge).toBeCloseTo(straight.levels.ridge, 9)
    expect(b.items[0].rotation_deg).toBe(straight.items[0].rotation_deg + 90)
    expect(b.plot).toEqual(straight.plot)
    // the ceiling under the roof is the same at the same place in the house
    const p = straight.items[5].at, q = b.items[5].at
    expect(ceilingAt(b, 0, q)).toBeCloseTo(ceilingAt(straight, 0, p), 9)
  })

  test('roof shapes as bodies: the ceiling of a low attic follows each of them', () => {
    const base = readSample('enplansvilla')
    const variants: [Partial<RoofBody>, (b: Building) => void][] = [
      [{ ridgeDeg: 90 }, b => expect(Math.abs(b.roofBodies[0].r[1])).toBeCloseTo(1, 9)],
      [{ shape: 'shed', lowSide: 'left' }, b => expect(b.roofBodies[0].planes).toHaveLength(1)],
      [{ shape: 'hip' }, b => expect(b.roofBodies[0].planes).toHaveLength(4)],
      [{ shape: 'flat', pitchDeg: 0 }, b => expect(b.levels.ridge).toBeCloseTo(1.6, 9)],
    ]
    for (const [change, check] of variants) {
      const p = structuredClone(base)
      // a low eave, so the roof cuts into the room
      Object.assign(p.model!.house.roofBodies[0], change, { eaveHeight: 1.6, soffitZ: undefined })
      const { b, warnings } = build(p)
      expect(warnings).toEqual([])
      expect(b.roofKind).toBe('bodies')
      check(b)
      const level = p.model!.house.levels[0], site = p.model!.site!
      for (const hp of [[0.5, 0.5], [7.8, 4.4], [15, 8.5], [3, 6], [12, 1]] as P2[]) {
        expect(ceilingAt(b, 0, houseToSite(site.placement, hp))).toBeCloseTo(ceilingHeightAt(p.model!.house, level, hp), 9)
      }
    }
  })
})
