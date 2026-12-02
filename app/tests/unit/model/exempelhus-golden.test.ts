// Golden test of the converter: the anonymised example house holds exactly the geometry of the
// reference house it was made from.
//
// Part 1 always runs: the sample against numbers frozen in exempelhus.golden.json. Those numbers
// were computed outside the converter, from the old engine's snapshot of the same house.
// Part 2 runs only where the private source data is present (it never ships): the converter is
// run again and its output compared with the raw files and with the old engine's snapshot.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import {
  dist, pointOnWall, polygonArea, ridgeHeight, wallLength,
  type HouseProject, type Level, type P2, type Wall,
} from '../../../src/core/model'
import { readSource } from '../../../../tools/convert-referenshus'
import { serializeProject } from '../../../../tools/lib/serialize'
import { convertReferenshus, sensitiveTokens } from '../../../../tools/referenshus/convert'
import golden from './exempelhus.golden.json'
import { REPO, privateDataDir, readSample, readSampleText } from './helpers'

const EPS = 1e-6
const project: HouseProject = readSample('exempelhus')
const house = project.model!.house
const site = project.model!.site!

/** Walls the source has: everything but the walls that exist only to carry an opening. */
const sourceWalls = (l: Level) => l.walls.filter(w => !(w.tags ?? []).includes('host_only'))
/** What the source calls openings: doors and windows, roof windows, and passages where no wall stands. */
function sourceOpenings(l: Level) {
  return [
    ...l.openings.map(o => ({ id: o.id, width: o.width })),
    ...house.skylights.filter(s => s.levelId === l.id).map(s => ({ id: s.id, width: s.width })),
    ...l.dividers.filter(d => !(d.tags ?? []).includes('not_drawn')).map(d => ({ id: d.id, width: dist(d.a, d.b) })),
  ]
}
const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0)

describe('exempelhus against the frozen numbers', () => {
  test.each(golden.levels.map((g, i) => [g.name, g, i] as const))('%s: walls, openings, rooms and areas', (_name, g, i) => {
    const l = house.levels[i]
    expect(l.name).toBe(g.name)
    expect(l.elevation).toBe(g.elevation)
    expect(sourceWalls(l)).toHaveLength(g.walls)
    expect(Math.abs(sum(sourceWalls(l).map(wallLength)) - g.wallLength)).toBeLessThan(EPS)
    expect(sourceOpenings(l)).toHaveLength(g.openings)
    expect(Math.abs(sum(sourceOpenings(l).map(o => o.width)) - g.openingWidth)).toBeLessThan(EPS)
    expect(l.rooms).toHaveLength(g.rooms)
    const stated = Object.fromEntries(l.rooms.filter(r => r.statedAreaM2 !== undefined).map(r => [r.name, r.statedAreaM2]))
    expect(stated).toEqual(g.statedAreas)
    const measured = Object.fromEntries(l.rooms.filter(r => r.polygon).map(r => [r.name, polygonArea(r.polygon!)]))
    expect(Object.keys(measured).sort()).toEqual(Object.keys(g.polygonAreas).sort())
    for (const [name, area] of Object.entries(g.polygonAreas)) expect(Math.abs(measured[name] - area), name).toBeLessThan(EPS)
  })

  test('fittings are in the model, loose furniture in the design', () => {
    expect(sum(house.levels.map(l => l.fixtures.length))).toBe(golden.fittings)
    expect(project.design.ideas[0].furniture).toHaveLength(golden.furniture)
    expect(project.design.ideas[0].createdBy).toBe('drawing')
    expect(project.design.ideas[0].furniture.every(f => f.placedBy === 'drawing')).toBe(true)
    const fixed = new Set(house.levels.flatMap(l => l.fixtures.map(f => f.catalogId)))
    for (const loose of ['soffa', 'stol', 'säng', 'bord']) expect(fixed.has(loose), loose).toBe(false)
    for (const built of ['bänkskåp', 'wc', 'dusch', 'badkar', 'köksö']) expect(fixed.has(built), built).toBe(true)
  })

  test('heights, roof, footprint and plot', () => {
    const main = house.roofBodies.find(r => r.role === 'main')!
    expect(main.eaveHeight).toBe(golden.eave)
    expect(Math.abs(ridgeHeight(main) - golden.ridge)).toBeLessThan(EPS)
    expect(main.ceilingCapZ).toBe(golden.collar)
    expect(house.levels[1].walls.filter(w => w.kind === 'knee').map(w => w.height)).toEqual([golden.kneeHeight, golden.kneeHeight, golden.kneeHeight])
    expect(house.stairs[0].geometry.kind === 'explicit' && house.stairs[0].geometry.steps.length).toBe(golden.stairSteps)
    expect(Math.abs(polygonArea(house.footprint!.polygon) - golden.footprintArea)).toBeLessThan(EPS)
    expect(Math.abs(polygonArea(site.plot!.polygon) - golden.plotArea)).toBeLessThan(EPS)
  })

  test('the house frame starts at the footprint, and one placement puts the house on the plot', () => {
    const xs = house.footprint!.polygon.map(p => p[0]), ys = house.footprint!.polygon.map(p => p[1])
    expect([Math.min(...xs), Math.min(...ys)]).toEqual([0, 0])
    expect(site.placement.rotationDeg).toBe(0)
    // the customer moved the house from where the drawings put it; both places are kept
    expect(site.placement.asDrawn).toBeTruthy()
    expect(site.placement.prov.status).toBe('user')
  })

  test('what was decided but is not in the drawings is tagged, not mixed in silently', () => {
    const tagged = house.levels.flatMap(l => [...l.walls, ...l.openings, ...l.rooms, ...l.fixtures, ...l.dividers]).filter(e => (e.tags ?? []).includes('not_drawn'))
    expect(tagged.length).toBeGreaterThan(0)
    for (const e of tagged) expect(e.prov.status, e.id).toBe('assumed')
  })
})

// ---------------------------------------------------------------------------------------------

const dataDir = privateDataDir()
const snapshotFile = join(REPO, 'testdata/privat/referenshus/snapshots/geometry.json')

describe.skipIf(!dataDir)('exempelhus against the private source (skipped where the data is absent)', () => {
  const src = dataDir ? readSource(dataDir) : null!
  const shift = (p: P2): P2 => [p[0] + ORIGIN[0], p[1] + ORIGIN[1]]
  // the house origin in the source frame: the min corner of the source footprint
  const ORIGIN: P2 = dataDir ? [Math.min(...src.model.house.footprint.map(p => p[0])), Math.min(...src.model.house.footprint.map(p => p[1]))] : [0, 0]
  const near = (a: P2, b: P2) => dist(a, b) < EPS

  test('running the converter again gives the committed file, byte for byte', () => {
    expect(serializeProject(convertReferenshus(src))).toBe(readSampleText('exempelhus'))
  })

  test('nothing that names a person, a property or a street is left', () => {
    const tokens = sensitiveTokens(src)
    expect(tokens.length).toBeGreaterThan(5)
    const text = readSampleText('exempelhus').toLowerCase()
    expect(tokens.filter(t => text.includes(t))).toEqual([])
  })

  test('every wall piece of the source lies on a model wall of the same thickness', () => {
    src.walls.floors.forEach((f, i) => {
      const l = house.levels[i]
      let rawLength = 0
      for (const piece of f.walls) {
        rawLength += dist(piece.a, piece.b)
        const host = l.walls.find((w: Wall) => {
          if (Math.abs(w.thickness - piece.thickness) > EPS) return false
          const a = shift(w.a), b = shift(w.b)
          const on = (p: P2) => Math.abs(dist(a, p) + dist(p, b) - dist(a, b)) < EPS
          return on(piece.a) && on(piece.b)
        })
        expect(host, `${f.name} piece ${piece.a} to ${piece.b}`).toBeTruthy()
      }
      expect(Math.abs(rawLength - golden.levels[i].rawWallLength)).toBeLessThan(EPS)
      expect(f.walls).toHaveLength(golden.levels[i].rawWallPieces)
      // merging over door gaps only ever adds the gaps
      expect(sum(sourceWalls(l).map(wallLength))).toBeGreaterThan(rawLength)
    })
  })

  test('every opening of the source is in the model at the same place and width', () => {
    src.walls.floors.forEach((f, i) => {
      const l = house.levels[i]
      const prefix = i === 0 ? 'E' : 'O'
      const added = (src.tillagg?.openings ?? []).filter(o => o.floor === f.name)
      expect(sourceOpenings(l)).toHaveLength(f.openings.length + added.length)
      f.openings.forEach((o, j) => {
        const id = `${prefix}o${j}`
        const hosted = l.openings.find(x => x.id === id)
        const sky = house.skylights.find(x => x.id === id)
        const div = l.dividers.find(x => x.id === id)
        const at: P2 = hosted ? pointOnWall(l.walls.find(w => w.id === hosted.wallId)!, hosted.offset)
          : sky ? sky.at
            : [(div!.a[0] + div!.b[0]) / 2, (div!.a[1] + div!.b[1]) / 2]
        expect(near(shift(at), o.at), id).toBe(true)
        expect(Math.abs((hosted?.width ?? sky?.width ?? dist(div!.a, div!.b)) - o.width), id).toBeLessThan(EPS)
      })
    })
  })

  test('rooms: count, label positions, outlines and the areas of rooms.json', () => {
    src.walls.floors.forEach((f, i) => {
      const l = house.levels[i]
      const added = (src.tillagg?.rooms ?? []).filter(r => r.floor === f.name)
      expect(l.rooms).toHaveLength(f.rooms.length + added.length)
      f.rooms.forEach((r, j) => {
        const room = l.rooms[j]
        expect(near(shift(room.labelAt), r.at), room.name).toBe(true)
        expect(room.polygon?.length, room.name).toBe(r.polygon?.length)
        r.polygon?.forEach((p, k) => expect(near(shift(room.polygon![k]), p), room.name).toBe(true))
        const fact = src.rooms.find(x => x.id === room.id)
        if (fact) {
          expect(fact.floor).toBe(f.name)
          expect(room.statedAreaM2 ?? null).toBe(fact.area_m2)
        }
      })
    })
  })

  test('fittings and furniture: every item of the source, same place, size and height', () => {
    const items = [...(src.fixtures?.items ?? []), ...(src.tillagg?.items ?? [])]
    const placed = new Map<string, { at: P2; size: number[]; height: number; rot: number; elevation: number; catalogId: string }>()
    for (const l of house.levels) for (const f of l.fixtures) placed.set(f.id, { at: f.pose.at, size: f.size, height: f.height, rot: f.pose.rotationDeg, elevation: f.pose.elevation, catalogId: f.catalogId })
    for (const f of project.design.ideas[0].furniture) placed.set(f.id, { at: f.pose.at, size: f.size, height: f.height, rot: f.pose.rotationDeg, elevation: f.pose.elevation, catalogId: f.catalogId })
    expect(placed.size).toBe(items.length)
    for (const it of items) {
      const p = placed.get(it.id)!
      expect(p, it.id).toBeTruthy()
      expect(near(shift(p.at), it.at), it.id).toBe(true)
      expect([p.size, p.height, p.rot, p.elevation, p.catalogId]).toEqual([it.size, it.height, it.rotation_deg, it.elevation, it.type])
      const inModel = house.levels.some(l => l.fixtures.some(f => f.id === it.id))
      expect(inModel, it.id).toBe(!it.furniture)
    }
  })

  test('the site: plot, placement and the surroundings, element for element', () => {
    expect(site.plot!.polygon).toEqual(src.model.plot.polygon)
    const offset = src.model.placement!.offset
    expect(near(site.placement.position, [ORIGIN[0] + offset[0], ORIGIN[1] + offset[1]])).toBe(true)
    expect(site.placement.asDrawn!.position).toEqual(ORIGIN)
    const s = src.site!
    expect(site.buildings.map(b => b.polygon)).toEqual(s.buildings!.map(b => b.polygon))
    expect(site.vegetation.map(v => v.at)).toEqual(s.trees!.map(t => t.at))
    expect(site.roads).toHaveLength(s.roads!.length)
    expect(site.barriers).toHaveLength(s.fences!.length + s.hedges!.length + s.walls!.length)
    expect(site.parcels.map(p => p.polygon)).toEqual(s.boundaries!.map(b => b.points))
    expect(site.landcover.map(l => l.path)).toEqual(s.landcover!.map(l => l.points))
    expect(site.terrain!.spots.map(p => p.z)).toEqual(s.ground!.spot_heights!.map(p => p.z))
    expect(site.frame.northDeg).toBe(src.model.north_deg)
  })

  test.skipIf(!existsSync(snapshotFile))('the old engine built the same house from the same files (its frozen snapshot)', () => {
    interface SnapWall { id: string; a: P2; b: P2; thickness: number }
    interface SnapOpening { id: string; wallId: string | null; at: P2; width: number; sill: number; head: number }
    interface SnapRoom { name: string; at: P2; polygon?: P2[]; area: number | null }
    const snap = (JSON.parse(readFileSync(snapshotFile, 'utf8')) as { building: { floors: { name: string; level: number; walls: SnapWall[]; openings: SnapOpening[]; rooms: SnapRoom[] }[]; footprint: P2[]; stair: { polygon: P2[]; top: number }[] } }).building
    // the snapshot is in site coordinates, with the house where it was moved to
    const toSite = (p: P2): P2 => [p[0] + site.placement.position[0], p[1] + site.placement.position[1]]
    snap.floors.forEach((f, i) => {
      const l = house.levels[i]
      expect(sourceWalls(l).map(w => w.id).sort()).toEqual(f.walls.map(w => w.id).sort())
      for (const sw of f.walls) {
        const w = l.walls.find(x => x.id === sw.id)!
        const a = toSite(w.a), b = toSite(w.b)
        // the old engine turned a wall round when its door was hinged at the far end
        expect((near(a, sw.a) && near(b, sw.b)) || (near(a, sw.b) && near(b, sw.a)), sw.id).toBe(true)
        expect(w.thickness).toBe(sw.thickness)
      }
      expect(sourceOpenings(l).map(o => o.id).sort()).toEqual(f.openings.map(o => o.id).sort())
      for (const so of f.openings) {
        const o = l.openings.find(x => x.id === so.id)
        if (!o) continue // a roof window or a wall-less passage: checked against the raw files above
        const host = l.walls.find(w => w.id === o.wallId)!
        expect(near(toSite(pointOnWall(host, o.offset)), so.at), so.id).toBe(true)
        expect([o.width, o.sill, o.head], so.id).toEqual([so.width, so.sill, so.head])
        if (so.wallId) expect(o.wallId).toBe(so.wallId)
        else expect(host.tags).toContain('host_only')
      }
      expect(l.rooms.map(r => r.name)).toEqual(f.rooms.map(r => r.name))
      f.rooms.forEach((sr, j) => {
        expect(l.rooms[j].statedAreaM2 ?? null, sr.name).toBe(sr.area)
        expect(near(toSite(l.rooms[j].labelAt), sr.at), sr.name).toBe(true)
      })
    })
    house.footprint!.polygon.forEach((p, k) => expect(near(toSite(p), snap.footprint[k])).toBe(true))
    const stair = house.stairs[0].geometry
    expect(stair.kind === 'explicit' && stair.steps.map(s => s.top)).toEqual(snap.stair.map(s => s.top))
  })
})
