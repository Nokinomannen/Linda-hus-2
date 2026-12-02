// The synthetic four-level house (tools/build-fyraplan.ts): what the engine makes of a basement, a
// raised ground floor, an upper floor inside a steep roof with dormers on both slopes, an attic,
// three stairs, outdoor steps and a garage. Geometry only; nothing here draws.
import { describe, expect, test } from 'vitest'
import { dormerDepth, validateProject, type HouseProject } from '../../../src/core/model'
import { cutHole, cutTriangle, offsetOutline, triangulate, type Tri } from '../../../src/core/geometry/polygonCut'
import {
  bodyChanges, bodyOver, ceilingFaces, roofCheeks, roofEdges, roofFaces, solidCeilingZ, solidSurfaceZ, subtractConvex, type RoofSolid,
} from '../../../src/core/geometry/roofSolid'
import { outdoorTreads, spiralStair, straightStair, uWinderStair } from '../../../src/core/geometry/stairs'
import { activeIdea, buildBuilding } from '../../../src/engine/buildBuilding'
import {
  ceilingAt, collide, obstacles, pointInPolygon, roofLowStrips, surfaceHeight, underRoof, wallPieces, type P2, STOOP } from '../../../src/engine/building'
import { entranceSide, planFrame } from '../../../src/engine/Camera'
import { ceilingLamps, facadeLamps, isOpenByDefault, roofWallPieces } from '../../../src/engine/House'
import { checkItem, standHeight } from '../../../src/engine/garden'
import { stairOpenSide } from '../../../src/engine/Stair'
import { floorLine, floorTab } from '../../../src/features/studio/house/names'
import { walkStarts } from '../../../src/features/studio/places'
import { buildFyraplan } from '../../../../tools/build-fyraplan'
import { serializeProject } from '../../../../tools/lib/serialize'
import { readSample, readSampleText } from '../model/helpers'

const area = (poly: P2[]) => Math.abs(poly.reduce((s, p, i) => { const q = poly[(i + 1) % poly.length]; return s + p[0] * q[1] - q[0] * p[1] }, 0)) / 2
const inAny = (polys: P2[][], p: P2) => polys.some(q => pointInPolygon(p, q))
/** A house-frame point in the world (the site frame): the sample's house stands at [10, 9], unturned. */
const W = (x: number, y: number): P2 => [x + 10, y + 9]

const project = buildFyraplan()
const b = buildBuilding(project, activeIdea(project), { warn: () => {} })
const [BASEMENT, GROUND, UPPER, ATTIC] = [0, 1, 2, 3]
const TAN = Math.tan((51.5 * Math.PI) / 180)
const EAVE = 4.95

describe('the sample itself', () => {
  test('is valid, and the file on disk is what the builder makes', () => {
    const result = validateProject(project)
    expect(result.errors).toEqual([])
    expect(result.warnings).toEqual([])
    expect(serializeProject(project)).toBe(readSampleText('fyraplan'))
    expect(readSample('fyraplan')).toEqual(JSON.parse(serializeProject(project)) as HouseProject)
  })
  test('the chimney breast in the attic stands up into the ridge, for the roof to cut', () => {
    const c = b.floors[ATTIC].columns[0]
    // its corners are higher than the roof's ceiling over them: uncut it would stand through the roof
    const corner: P2 = [c.at[0] + c.size[0] / 2, c.at[1] + c.size[1] / 2]
    expect(c.top - b.floors[ATTIC].level).toBeGreaterThan(ceilingAt(b, ATTIC, corner))
    expect(underRoof(b, ATTIC)).toBe(true)
  })

  test('has four levels, three stairs, a main roof and three dormers as bodies', () => {
    expect(b.floors.map(f => f.kind)).toEqual(['basement', 'storey', 'storey', 'attic'])
    expect(b.stairs).toHaveLength(3)
    expect(b.roofKind).toBe('bodies')
    expect(b.roofBodies).toHaveLength(4)
  })
})

describe('entry floor', () => {
  test('is the lowest floor that is not a basement', () => {
    expect(b.entry).toBe(GROUND)
    expect(b.levels.roomHeight).toBe(b.floors[GROUND].ceilingHeight)
    // a house without a basement enters on its lowest floor, as before
    const plain = readSample('exempelhus')
    const pb = buildBuilding(plain, activeIdea(plain), { warn: () => {} })
    expect(pb.entry).toBe(0)
    expect(pb.groundHoles).toEqual([])
  })
  test('the plinth belongs to it, and the basement walls are the plinth', () => {
    expect(b.plinth).toBe(true)
    const outer = b.floors[BASEMENT].walls.filter(w => w.kind === 'yttervägg')
    expect(outer).toHaveLength(4)
    for (const w of outer) expect(w.facade).toEqual({ color: b.materials.plinth, surface: 'plinth' })
    // the floors above keep the house's own facade
    expect(b.floors[GROUND].walls.every(w => !w.facade)).toBe(true)
  })
  test('the front door, the lamp beside it and the walk outside come from the entry floor', () => {
    expect(entranceSide(b)).toEqual([0, -1])
    const lamps = facadeLamps(b)
    expect(lamps.length).toBeGreaterThan(0)
    for (const l of lamps) expect(l.y).toBeCloseTo(b.floors[GROUND].level + 2.15, 9)
    const starts = walkStarts(b, obstacles(b, isOpenByDefault))
    const out = starts.find(s => s.key === 'ute')!
    // outside the front door, south of the house, on the ground
    expect(out.p[1]).toBeLessThan(W(0, 0)[1])
    expect(out.feet).toBeCloseTo(b.ground, 6)
    expect(starts.filter(s => s.key.startsWith('plan-')).map(s => s.feet)).toEqual(b.floors.map(f => f.level))
  })
  test('the floors have their words', () => {
    expect(b.floors.map((_, i) => floorTab(b, i))).toEqual(['Källaren', 'Nedre plan', 'Övre plan', 'Vinden'])
    expect(b.floors.map((_, i) => floorLine(b, i))).toEqual(['i källaren', 'på nedre plan', 'på övre plan', 'på vinden'])
    const plain = readSample('exempelhus')
    const pb = buildBuilding(plain, activeIdea(plain), { warn: () => {} })
    expect(pb.floors.map((_, i) => floorTab(pb, i))).toEqual(['Nere', 'Uppe'])
  })
  test('a plan view of the basement is framed down to its floor', () => {
    expect(Math.min(...planFrame(b, BASEMENT).map(q => q.h))).toBeCloseTo(b.floors[BASEMENT].level, 9)
    expect(Math.min(...planFrame(b, GROUND).filter(q => !q.label).map(q => q.h))).toBeCloseTo(b.ground, 9)
  })
})

describe('ground hole', () => {
  test('the ground is open over the basement and nowhere else', () => {
    expect(b.groundHoles).toHaveLength(1)
    expect(area(b.groundHoles[0])).toBeCloseTo(11 * 8, 6)
    // nobody stands on the lawn inside the house: from the ground floor's height a hole in the floor leads down to the basement
    const inWell = W(6.1, 6.0)
    expect(surfaceHeight(b, inWell, b.floors[BASEMENT].level)).toBeGreaterThanOrEqual(b.floors[BASEMENT].level)
    expect(surfaceHeight(b, W(8.5, 2), 0.2)).toBeCloseTo(b.floors[BASEMENT].level, 9)
    // outside the house the ground is the ground
    expect(surfaceHeight(b, W(-3, 4), 0.2)).toBeCloseTo(b.ground, 9)
  })
  test('a triangle is cut to what lies outside the hole', () => {
    const hole = cutHole([[2, 2], [6, 2], [6, 5], [2, 5]])
    const far: Tri = [[10, 10], [12, 10], [10, 12]]
    // untouched triangles come back as they are
    expect(cutTriangle(far, [hole])[0]).toBe(far)
    const big: Tri = [[0, 0], [20, 0], [0, 20]]
    const pieces = cutTriangle(big, [hole])
    expect(pieces.reduce((t, q) => t + area(q), 0)).toBeCloseTo(200 - 12, 6)
    expect(inAny(pieces, [4, 3.5])).toBe(false)
    expect(inAny(pieces, [1, 1])).toBe(true)
    expect(inAny(pieces, [7, 3])).toBe(true)
    // a triangle inside the hole is gone
    expect(cutTriangle([[3, 3], [4, 3], [3, 4]], [hole])).toEqual([])
  })
  test('an L-shaped hole is cut as its own shape', () => {
    const L: P2[] = [[0, 0], [4, 0], [4, 2], [2, 2], [2, 4], [0, 4]]
    expect(triangulate(L).reduce((t, q) => t + area(q), 0)).toBeCloseTo(12, 9)
    const pieces = cutTriangle([[-10, -10], [30, -10], [-10, 30]], [cutHole(L)])
    expect(pieces.reduce((t, q) => t + area(q), 0)).toBeCloseTo(800 - 12, 6)
    // the notch of the L is still ground
    expect(inAny(pieces, [3, 3])).toBe(true)
    expect(inAny(pieces, [1, 3])).toBe(false)
  })
  test('the excavation is the outline pushed out', () => {
    const out = offsetOutline([[0, 0], [11, 0], [11, 8], [0, 8]], 1.6)
    expect(area(out)).toBeCloseTo(14.2 * 11.2, 6)
    // either winding grows
    expect(area(offsetOutline([[0, 8], [11, 8], [11, 0], [0, 0]], 1.6))).toBeCloseTo(14.2 * 11.2, 6)
  })
})

describe('roof trimming with dormers on both slopes', () => {
  const solids = b.roofBodies
  const main = solids[0], south = solids[1], north1 = solids[2], north2 = solids[3]
  const others = (s: RoofSolid) => solids.filter(o => o !== s)
  const faces = (s: RoofSolid) => roofFaces(s, others(s)).map(f => f.polygon)

  test('a convex polygon less a convex region is the rest, in convex pieces', () => {
    const pieces = subtractConvex([[0, 0], [10, 0], [10, 10], [0, 10]], [[4, -2], [6, -2], [6, 3], [4, 3]])
    expect(pieces.reduce((t, q) => t + area(q), 0)).toBeCloseTo(100 - 6, 9)
    expect(inAny(pieces, [5, 1])).toBe(false)
    expect(inAny(pieces, [5, 5])).toBe(true)
    // for drawing, the pieces may lap over each other along their cuts, never into the region
    const lapped = subtractConvex([[0, 0], [10, 0], [10, 10], [0, 10]], [[4, -2], [6, -2], [6, 3], [4, 3]], 0.01)
    expect(lapped.reduce((t, q) => t + area(q), 0)).toBeGreaterThan(94)
    expect(lapped.reduce((t, q) => t + area(q), 0)).toBeLessThan(94.3)
    expect(inAny(lapped, [5, 2.99])).toBe(false)
    expect(inAny(lapped, [4.001, 1])).toBe(false)
    // a region that misses the polygon leaves it whole
    expect(subtractConvex([[0, 0], [1, 0], [1, 1], [0, 1]], [[5, 5], [6, 5], [6, 6], [5, 6]]).reduce((t, q) => t + area(q), 0)).toBeCloseTo(1, 9)
  })

  test('the main roof is open where a dormer stands, on both slopes, and whole elsewhere', () => {
    const mf = faces(main)
    // in the front dormer, from the eave in to the valley
    expect(inAny(mf, W(5.6, 0.5))).toBe(false)
    expect(inAny(mf, W(5.6, -0.3))).toBe(false)
    // in the two dormers on the north slope
    expect(inAny(mf, W(2.8, 7.5))).toBe(false)
    expect(inAny(mf, W(8.2, 7.5))).toBe(false)
    // beside the dormers, above them and between them the main roof is there
    for (const p of [W(2, 0.5), W(9, 0.5), W(5.6, 3), W(5.6, 5), W(5.5, 7.5), W(0.5, 7.5), W(10.5, 7.5)]) expect(inAny(mf, p)).toBe(true)
    // also under a dormer's own eaves, right beside its cheek
    expect(inAny(mf, W(4.35, 0.5))).toBe(true)
    // the opening for the front dormer: its rectangle from the eave to the valley's point
    const full = roofFaces(main).reduce((t, f) => t + area(f.polygon), 0)
    expect(full - mf.reduce((t, q) => t + area(q), 0)).toBeGreaterThan(3 * 2.3 * 1.2)
  })

  test('a dormer outline reaches past the point where its ridge meets the main roof', () => {
    expect(dormerDepth({ eaveHeight: 3, pitchDeg: 45 }, { eaveHeight: 4, pitchDeg: 45, width: 2 })).toBeCloseTo(2, 9)
    for (const s of [south, north1, north2]) {
      const need = dormerDepth({ eaveHeight: EAVE, pitchDeg: 51.5 }, { eaveHeight: s.eaveHeight, pitchDeg: 40, width: s.width })
      expect(need).toBeCloseTo((s.ridge - EAVE) / TAN, 6)
      expect(s.length).toBeGreaterThan(need)
    }
  })

  test('each dormer is drawn only where it is above the main roof', () => {
    // the front dormer: both its faces near the facade, nothing of it beyond the valley
    const sf = faces(south)
    expect(inAny(sf, W(5.0, 0.5))).toBe(true)
    expect(inAny(sf, W(6.2, 0.5))).toBe(true)
    expect(inAny(sf, W(5.6, -0.15))).toBe(true)
    // where its ridge runs into the main roof: (ridge - eave) / tan from the facade
    const meet = (south.ridge - EAVE) / TAN
    expect(inAny(sf, W(5.5, meet - 0.1))).toBe(true)
    expect(inAny(sf, W(5.5, meet + 0.1))).toBe(false)
    // every point of a face is on top there
    for (const s of [south, north1, north2]) {
      for (const poly of faces(s)) {
        const c: P2 = [poly.reduce((t, q) => t + q[0], 0) / poly.length, poly.reduce((t, q) => t + q[1], 0) / poly.length]
        if (c[1] > W(0, 0)[1] && c[1] < W(0, 8)[1]) expect(solidSurfaceZ(s, c)).toBeGreaterThanOrEqual(solidSurfaceZ(main, c) - 1e-6)
      }
    }
    const nf = faces(north1)
    expect(inAny(nf, W(2.2, 7.6))).toBe(true)
    expect(inAny(nf, W(2.8, 8 - (north1.ridge - EAVE) / TAN - 0.1))).toBe(false)
  })

  test('the ceilings follow: no main ceiling in a dormer, a dormer ceiling only up to the valley', () => {
    const mc = ceilingFaces(main, others(main)).map(f => f.polygon)
    expect(inAny(mc, W(5.6, 0.6))).toBe(false)
    expect(inAny(mc, W(2.8, 7.4))).toBe(false)
    expect(inAny(mc, W(2, 0.6))).toBe(true)
    expect(inAny(mc, W(5.6, 4))).toBe(true)
    const sc = ceilingFaces(south, others(south)).map(f => f.polygon)
    expect(inAny(sc, W(5.2, 0.6))).toBe(true)
    expect(inAny(sc, W(5.6, 2.15))).toBe(false)
    // where both could be, the higher one is the ceiling
    const p = W(5.2, 0.6)
    expect(solidCeilingZ(south, p)).toBeGreaterThan(solidCeilingZ(main, p))
    expect(ceilingAt(b, UPPER, p)).toBeCloseTo(Math.min(b.floors[UPPER].ceilingHeight, solidCeilingZ(south, p) - b.floors[UPPER].level), 9)
  })

  test('the eaves stop at the dormers and are closed there; the dormers end in the roof', () => {
    const me = roofEdges(main, others(main))
    const eaves = me.filter(e => e.kind === 'eave')
    const onSouth = eaves.filter(e => e.a[1] < W(0, 0)[1]), onNorth = eaves.filter(e => e.a[1] > W(0, 8)[1])
    const spans = (es: typeof eaves) => es.map(e => [Math.min(e.a[0], e.b[0]) - 10, Math.max(e.a[0], e.b[0]) - 10]).sort((x, y) => x[0] - y[0])
    // south: either side of the front dormer; north: before, between and after the two
    expect(spans(onSouth).map(s => s.map(v => Math.round(v * 100) / 100))).toEqual([[-0.35, 4.45], [6.75, 11.35]])
    expect(spans(onNorth).map(s => s.map(v => Math.round(v * 100) / 100))).toEqual([[-0.35, 1.6], [4, 7], [9.4, 11.35]])
    // an end board at every cut: two in the south, four in the north, each back to the facade line
    const ends = me.filter(e => e.kind === 'end')
    expect(ends).toHaveLength(6)
    for (const e of ends) expect(Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1])).toBeCloseTo(0.45, 6)
    // the main ridge and the verges are whole
    expect(me.filter(e => e.kind === 'ridge')).toHaveLength(1)
    expect(me.filter(e => e.kind === 'verge')).toHaveLength(4)
    // the front dormer: its front verges, its eaves and ridge cut short, no verge at the buried end, no end boards
    const se = roofEdges(south, others(south))
    expect(se.filter(e => e.kind === 'verge')).toHaveLength(2)
    expect(se.filter(e => e.kind === 'end')).toHaveLength(0)
    const ridge = se.filter(e => e.kind === 'ridge')
    expect(ridge).toHaveLength(1)
    expect(Math.max(ridge[0].a[1], ridge[0].b[1]) - 9).toBeCloseTo((south.ridge - EAVE) / TAN, 3)
    for (const e of se.filter(x => x.kind === 'eave')) expect(Math.max(e.a[1], e.b[1]) - 9).toBeLessThan(1.5)
    // alone, a body has its edges whole
    expect(roofEdges(south).filter(e => e.kind === 'verge')).toHaveLength(4)
  })

  test('every dormer gets two cheeks, from the facade to where its eave meets the main roof', () => {
    const cheeks = roofCheeks(solids)
    for (const [i, s] of [[1, south], [2, north1], [3, north2]] as [number, RoofSolid][]) {
      const own = cheeks.filter(c => c.body === i)
      const xs = [...new Set(own.map(c => Math.round(c.a[0] * 1000) / 1000))]
      expect(xs).toHaveLength(2)
      const reach = (s.eaveHeight - EAVE) / TAN
      for (const x of xs) {
        const side = own.filter(c => Math.round(c.a[0] * 1000) / 1000 === x)
        const ys = side.flatMap(c => [c.a[1], c.b[1]]).map(y => (i === 1 ? y - 9 : 17 - y))
        expect(Math.min(...ys)).toBeLessThan(0.06)
        expect(Math.max(...ys)).toBeCloseTo(reach, 2)
        // a triangle: tall at the facade, nothing where the roofs meet
        for (const c of side) { expect(c.topA).toBeGreaterThanOrEqual(c.roofA - 1e-3); expect(c.lowA).toBeLessThan(c.roofA) }
      }
    }
    expect(cheeks.filter(c => c.body === 0)).toHaveLength(0)
    // one body alone has none
    expect(roofCheeks([main])).toEqual([])
  })

  test('which body is over a point, and where that changes along a wall', () => {
    expect(bodyOver(solids, W(2, 0.15))).toBe(0)
    expect(bodyOver(solids, W(5.6, 0.15))).toBe(1)
    expect(bodyOver(solids, W(2.8, 7.85))).toBe(2)
    expect(bodyOver(solids, W(5.6, 3))).toBe(0)
    expect(bodyOver(solids, W(-5, 3))).toBe(-1)
    expect(bodyChanges(solids, W(0, 0.15), W(11, 0.15)).map(d => Math.round(d * 100) / 100)).toEqual([4.45, 6.75])
    expect(bodyChanges(solids, W(0, 7.85), W(11, 7.85)).map(d => Math.round(d * 100) / 100)).toEqual([1.6, 4, 7, 9.4])
    // along the hall's wall the dormer gives way to the main roof at the valley
    const ch = bodyChanges(solids, W(4.55, 0.3), W(4.55, 7.7), true)
    expect(ch).toHaveLength(1)
    expect(ch[0]).toBeGreaterThan(0.7)
    expect(ch[0]).toBeLessThan(1.3)
    expect(bodyChanges([main], W(0, 0.15), W(11, 0.15))).toEqual([])
  })
})

describe('per-floor roof clip', () => {
  test('every floor that reaches above the eave is under the roof, not only the top one', () => {
    expect(b.floors.map((_, i) => underRoof(b, i))).toEqual([false, false, true, true])
    const plain = readSample('exempelhus')
    const pb = buildBuilding(plain, activeIdea(plain), { warn: () => {} })
    expect(pb.floors.map((_, i) => underRoof(pb, i))).toEqual([false, true])
    const flat = readSample('lagenhet-3rok')
    const fb = buildBuilding(flat, activeIdea(flat), { warn: () => {} })
    expect(fb.floors.map((_, i) => underRoof(fb, i))).toEqual([false])
  })

  test('the ceiling of the upper floor slopes with the roof and is flat in the middle', () => {
    const f = b.floors[UPPER]
    expect(ceilingAt(b, UPPER, W(2, 4))).toBeCloseTo(f.ceilingHeight, 9)
    // 0.6 m in from the south facade, outside the dormer: under the slope
    expect(ceilingAt(b, UPPER, W(2, 0.6))).toBeCloseTo(EAVE - 0.3 + 0.6 * TAN - f.level, 6)
    expect(ceilingAt(b, UPPER, W(5.5, 7.4))).toBeCloseTo(EAVE - 0.3 + 0.6 * TAN - f.level, 6)
    // in a dormer the room is higher
    expect(ceilingAt(b, UPPER, W(5.6, 0.6))).toBeCloseTo(f.ceilingHeight, 9)
    // the attic: to the ridge in the middle, down to nothing at its edges
    const a = b.floors[ATTIC]
    expect(ceilingAt(b, ATTIC, W(3, 4))).toBeCloseTo(EAVE + 4 * TAN - 0.3 - a.level, 6)
    expect(ceilingAt(b, ATTIC, W(3, 2.2))).toBeLessThan(0.7)
    // the floors below the eave keep their flat ceilings
    expect(ceilingAt(b, GROUND, W(2, 0.6))).toBe(b.floors[GROUND].ceilingHeight)
  })

  test('lamps hang only under flat ceilings', () => {
    const lamps = ceilingLamps(b)
    for (const l of lamps.filter(x => x.floorIdx === UPPER)) expect(ceilingAt(b, UPPER, l.at)).toBeGreaterThan(b.floors[UPPER].ceilingHeight - 0.03)
    expect(lamps.some(l => l.floorIdx === UPPER)).toBe(true)
    expect(lamps.filter(l => l.floorIdx === ATTIC)).toEqual([])
    expect(lamps.some(l => l.floorIdx === BASEMENT)).toBe(true)
  })

  test('the upper floor walls are cut for the roof: split at the dormers, stopped under the attic', () => {
    const f = b.floors[UPPER]
    const tall = b.levels.ridge + 0.5
    const piecesOf = (id: string) => { const w = f.walls.find(x => x.id === id)!; return { w, ps: roofWallPieces(b, UPPER, w, wallPieces(w, f.openings, f.level, tall)) } }
    const south = f.walls.find(w => w.kind === 'yttervägg' && w.a[1] < W(0, 0.2)[1] && w.b[1] < W(0, 0.2)[1])!
    const { ps } = piecesOf(south.id)
    // a cut at each side of the front dormer
    const cuts = new Set(ps.flatMap(p => [p.a[0], p.b[0]]).map(x => Math.round((x - 10) * 100) / 100))
    expect(cuts.has(4.45)).toBe(true)
    expect(cuts.has(6.75)).toBe(true)
    // all of them still start tall: the roof's planes cut them (no floor is over the long walls)
    expect(ps.filter(p => p.part === 'wall').every(p => p.y1 === tall)).toBe(true)
    // a gable: under the attic's outline it stops at the attic floor, beside it it goes on to the roof
    const west = f.walls.find(w => w.kind === 'yttervägg' && w.a[0] < W(0.2, 0)[0] && w.b[0] < W(0.2, 0)[0])!
    const g = piecesOf(west.id).ps
    const attic = b.floors[ATTIC]
    const topAt = (y: number) => Math.max(...g.filter(p => Math.min(p.a[1], p.b[1]) - 9 <= y && Math.max(p.a[1], p.b[1]) - 9 >= y).map(p => p.y1))
    expect(topAt(4)).toBeCloseTo(attic.level, 9)
    expect(topAt(1.0)).toBe(tall)
    expect(topAt(7.0)).toBe(tall)
    // and the attic's own gable wall takes over from there
    expect(attic.walls.some(w => w.kind === 'yttervägg' && Math.abs(w.a[0] - west.a[0]) < 1e-6)).toBe(true)
    // a floor the roof does not cut is left alone
    const gw = b.floors[GROUND].walls[0]
    const raw = wallPieces(gw, b.floors[GROUND].openings, b.floors[GROUND].level, 4)
    expect(roofWallPieces(b, GROUND, gw, raw)).toBe(raw)
  })

  test('nobody walks in under the slope where it is too low even to stoop', () => {
    const strips = roofLowStrips(b, UPPER, STOOP)
    expect(strips.length).toBeGreaterThan(50)
    const obs = obstacles(b, isOpenByDefault)
    const lvl = b.floors[UPPER].level
    // pushed out of the low part beside the south facade, up the slope
    const p = collide(W(9, 0.6), 0.22, lvl, obs)
    // (to where she walks stooping: the ceiling at her far shoulder is STOOP)
    expect(p[1] - 9).toBeGreaterThan(0.6)
    expect(ceilingAt(b, UPPER, [p[0], p[1] - 0.22])).toBeGreaterThan(STOOP - 0.05)
    // in a dormer she can stand right up at the window
    const q = collide(W(2.8, 7.35), 0.22, lvl, obs)
    expect(Math.hypot(q[0] - W(2.8, 7.35)[0], q[1] - W(2.8, 7.35)[1])).toBeLessThan(1e-6)
    expect(roofLowStrips(b, GROUND, 1.8)).toEqual([])
  })
})

describe('stairs', () => {
  const line = (poly: P2[]): P2 => [poly.reduce((s, q) => s + q[0], 0) / poly.length, poly.reduce((s, q) => s + q[1], 0) / poly.length]
  /** Walk a path as Walk.tsx does (1.6 m/s, 0.22 m radius, steps up at 2.2 m/s). */
  function walk(path: P2[], feet0: number) {
    const obs = obstacles(b, isOpenByDefault)
    let pos = path[0], feet = feet0, vy = 0, missed = 0
    const dt = 0.05
    for (const tgt of path.slice(1)) {
      for (let i = 0; i < 300; i++) {
        const dx = tgt[0] - pos[0], dy = tgt[1] - pos[1], d = Math.hypot(dx, dy)
        if (d < 0.05) break
        const sp = Math.min(1.6 * dt, d)
        pos = collide([pos[0] + (dx / d) * sp, pos[1] + (dy / d) * sp], 0.22, feet, obs)
        const h = surfaceHeight(b, pos, feet)
        if (h > feet) { feet = Math.min(h, feet + dt * 2.2); vy = 0 } else if (h < feet) { vy -= 9.8 * dt; feet = Math.max(h, feet + vy * dt) } else vy = 0
      }
      if (Math.hypot(tgt[0] - pos[0], tgt[1] - pos[1]) >= 0.08) missed++
    }
    return { pos, feet, missed }
  }

  test('the U stair: every step meets the next along a nosing, and both runs end on one line', () => {
    const parts = uWinderStair({ origin: [0, 0], dir: [0, 1], turn: 'right', runWidth: 0.95, postWidth: 0.1, going: 0.25, runTreads: 5, winders: 5, turnDepth: 1.25, rise: 2.9 })
    expect(parts.steps).toHaveLength(15)
    expect(parts.steps[14].top).toBeCloseTo(2.9 - 2.9 / 16, 3)
    expect(area(parts.well)).toBeCloseTo(2 * 2.5, 6)
    // the steps tile the well less the post
    expect(parts.steps.reduce((t, s) => t + area(s.polygon), 0)).toBeCloseTo(2 * 2.5 - 0.1 * 1.25, 6)
    const st = b.stairs.find(s => s.from === GROUND && s.to === UPPER)!
    const open = stairOpenSide(st, b.floors[GROUND].level, b.floors[UPPER].level)
    expect(open.fronts.every(e => e >= 0)).toBe(true)
    expect(open.backs.every(e => e >= 0)).toBe(true)
    // against walls and the post all the way: no open side to close
    expect(open.piers).toEqual([])
  })

  test('a straight flight climbs the way it is told, to the right of its foot', () => {
    const parts = straightStair({ foot: [6.6, 6.88], dir: [0, -1], width: 0.95, going: 0.24, treads: 12, rise: 2.4 })
    expect(parts.steps).toHaveLength(12)
    expect(parts.steps[0].top).toBeCloseTo(2.4 / 13, 3)
    const xs = parts.steps.flatMap(s => s.polygon.map(p => p[0])), ys = parts.steps.flatMap(s => s.polygon.map(p => p[1]))
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([5.65, 6.6])
    expect(Math.min(...ys)).toBeCloseTo(6.88 - 12 * 0.24, 6)
    expect(Math.max(...ys)).toBeCloseTo(6.88, 6)
  })

  test('spiral steps: wedges round the pole that never lie over each other', () => {
    const o = { centre: [0, 0] as P2, radius: 0.8, postRadius: 0.07, startDeg: 210, sweepDeg: 300, treads: 13, rise: 2.65 }
    const parts = spiralStair(o)
    expect(parts.steps).toHaveLength(13)
    const riser = 2.65 / 14
    parts.steps.forEach((s, i) => expect(s.top).toBeCloseTo((i + 1) * riser, 3))
    // each step is a 300/13 degree wedge between the pole and the rim
    const wedge = (Math.PI * (0.8 ** 2 - 0.07 ** 2) * (300 / 13)) / 360
    for (const s of parts.steps) { expect(area(s.polygon)).toBeGreaterThan(wedge * 0.95); expect(area(s.polygon)).toBeLessThan(wedge * 1.01) }
    // consecutive steps share their radial edge: two points each
    for (let i = 0; i + 1 < parts.steps.length; i++) {
      const shared = parts.steps[i].polygon.filter(p => parts.steps[i + 1].polygon.some(q => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-6))
      expect(shared).toHaveLength(2)
    }
    // no point of the stair is under two steps, and the landing sector is free
    for (let a = 0; a < 360; a += 3) {
      for (const r of [0.2, 0.5, 0.75]) {
        const p: P2 = [r * Math.cos((a * Math.PI) / 180), r * Math.sin((a * Math.PI) / 180)]
        const n = parts.steps.filter(s => pointInPolygon(p, s.polygon)).length
        // how far round from the first nosing, and how far from the nearest radial edge between two steps
        const turned = (a - 210 + 360) % 360, off = turned % (300 / 13)
        expect(n).toBeLessThanOrEqual(1)
        if (turned < 300 && off > 1 && off < 300 / 13 - 1) expect(n).toBe(1)
        if (turned > 301 && turned < 359) expect(n).toBe(0)
      }
    }
    // the first nosing ends in a corner of the well, and the well is the swept sector
    const first = parts.steps[0].polygon
    expect(parts.well.some(c => first.some(p => Math.hypot(p[0] - c[0], p[1] - c[1]) < 1e-6 && Math.hypot(p[0], p[1]) > 0.79))).toBe(true)
    expect(area(parts.well)).toBeGreaterThan((Math.PI * 0.64 * 300) / 360 * 0.97)
    // a guard for each step along the rim, and one over the first step
    expect(parts.railings).toHaveLength(14)
    expect(parts.post!.length).toBeGreaterThanOrEqual(6)
    // clockwise turns the other way; a full turn is refused
    const cw = spiralStair({ ...o, clockwise: true })
    expect(cw.steps[0].polygon.some(p => Math.atan2(p[1], p[0]) > (-170 * Math.PI) / 180 && Math.atan2(p[1], p[0]) < (-155 * Math.PI) / 180)).toBe(true)
    expect(() => spiralStair({ ...o, sweepDeg: 360 })).toThrow()
  })

  test('the building knows the spiral, and every stair opens the floor it reaches', () => {
    expect(b.stairs.map(s => !!s.spiral)).toEqual([false, false, true])
    for (const st of b.stairs) {
      expect(st.well.length).toBeGreaterThan(2)
      // in the hole there is no floor of the upper level, on the steps there is a step
      const mid = line(st.steps[Math.floor(st.steps.length / 2)].polygon)
      expect(pointInPolygon(mid, st.well)).toBe(true)
    }
  })

  test('all three stairs can be walked up and down', () => {
    // the U stair: along the middle of its steps, turning 0.6 m from the post's end
    const main = b.stairs.find(s => s.from === GROUND && s.to === UPPER)!
    const mids = main.steps.map(s => line(s.polygon))
    const pivot = W(5.6, 6.45)
    const pts = main.steps.map((_, i) => {
      if (i < 5 || i > 9) return mids[i]
      const d = Math.hypot(mids[i][0] - pivot[0], mids[i][1] - pivot[1])
      return [pivot[0] + ((mids[i][0] - pivot[0]) / d) * 0.6, pivot[1] + ((mids[i][1] - pivot[1]) / d) * 0.6] as P2
    })
    const upPath = [W(5.08, 4.6), ...pts, W(6.12, 4.6)]
    const up = walk(upPath, b.floors[GROUND].level)
    expect(up.missed).toBe(0)
    expect(up.feet).toBeCloseTo(b.floors[UPPER].level, 3)
    const down = walk([...upPath].reverse(), b.floors[UPPER].level)
    expect(down.missed).toBe(0)
    expect(down.feet).toBeCloseTo(b.floors[GROUND].level, 3)

    // the basement stair: from the hall on the ground floor, down under the upper run, to the basement hall
    const cellar = b.stairs.find(s => s.from === BASEMENT)!
    const cm = cellar.steps.map(s => line(s.polygon)).reverse()
    const downPath = [W(6.12, 3.5), ...cm, W(6.12, 7.25), W(5.1, 7.25)]
    const d2 = walk(downPath, b.floors[GROUND].level)
    expect(d2.missed).toBe(0)
    expect(d2.feet).toBeCloseTo(b.floors[BASEMENT].level, 3)
    const u2 = walk([...downPath].reverse(), b.floors[BASEMENT].level)
    expect(u2.missed).toBe(0)
    expect(u2.feet).toBeCloseTo(b.floors[GROUND].level, 3)

    // the spiral: in from the landing side, round the pole at half its radius, out on the attic
    const spiral = b.stairs.find(s => s.spiral)!
    const c = W(8.3, 4.0)
    const ring = spiral.steps.map(s => { const m = line(s.polygon); const d = Math.hypot(m[0] - c[0], m[1] - c[1]); return [c[0] + ((m[0] - c[0]) / d) * 0.5, c[1] + ((m[1] - c[1]) / d) * 0.5] as P2 })
    const sp = [W(7.2, 3.9), W(7.75, 3.75), ...ring, W(7.75, 4.15), W(7.3, 4.1)]
    const u3 = walk(sp, b.floors[UPPER].level)
    expect(u3.missed).toBe(0)
    expect(u3.feet).toBeCloseTo(b.floors[ATTIC].level, 3)
    const d3 = walk([...sp].reverse(), b.floors[ATTIC].level)
    expect(d3.missed).toBe(0)
    expect(d3.feet).toBeCloseTo(b.floors[UPPER].level, 3)
    // and nobody walks in under the spiral's high steps from the side
    const side = walk([W(8.3, 2.6), W(8.3, 3.7)], b.floors[UPPER].level)
    expect(side.pos[1] - 9).toBeLessThan(3.05)
    expect(side.feet).toBeCloseTo(b.floors[UPPER].level, 6)
  })
})

describe('outdoor steps, chimney, garage', () => {
  test('a flight of treads from the top down, to the right of its top edge', () => {
    const treads = outdoorTreads([[0, 0], [1.2, 0]], 1.18, 0, 0.28)
    // seven risers of at most 0.18: six treads below the landing
    expect(treads).toHaveLength(6)
    expect(treads[0].top).toBeCloseTo(1.18 - 1.18 / 7, 3)
    expect(treads[5].top).toBeCloseTo(1.18 / 7, 3)
    // to the right of +x is -y
    expect(Math.min(...treads.flatMap(t => t.polygon.map(p => p[1])))).toBeCloseTo(-6 * 0.28, 6)
    expect(Math.max(...treads.flatMap(t => t.polygon.map(p => p[1])))).toBeCloseTo(0, 6)
    expect(outdoorTreads([[0, 0], [1, 0]], 0.5, 0, 0.3, 2)).toHaveLength(1)
    expect(outdoorTreads([[0, 0], [1, 0]], 0, 0)).toEqual([])
  })
  test('the porch and the terrace are reached by steps that can be walked', () => {
    expect(b.steps).toHaveLength(2)
    const porch = b.steps[0]
    expect(porch.rails).toHaveLength(2)
    // up from the path to the porch, one riser at a time
    let feet = b.ground
    for (let y = -3.6; y <= -0.8; y += 0.05) {
      const h = surfaceHeight(b, W(5.6, y), feet)
      expect(h - feet).toBeLessThanOrEqual(0.36)
      feet = h
    }
    expect(feet).toBeCloseTo(b.floors[GROUND].level - 0.02, 6)
  })
  test('outdoor furniture stands on the platform it was put on, more than one of them', () => {
    const sofa = b.garden.find(g => g.type === 'loungesoffa')!, box = b.garden.find(g => g.type === 'planteringslåda')!
    expect(sofa.onBalcony && box.onBalcony).toBe(true)
    expect(sofa.platformId).not.toBe(box.platformId)
    // the terrace by the ground floor, the balcony by the upper floor
    expect(standHeight(b, sofa, b.garden)).toBeCloseTo(b.floors[GROUND].level - 0.05, 9)
    expect(standHeight(b, box, b.garden)).toBeCloseTo(b.floors[UPPER].level - 0.02, 9)
    expect(checkItem(b, sofa, b.garden).bad).toBe(false)
    expect(checkItem(b, box, b.garden).bad).toBe(false)
    // moved off its platform it no longer fits
    expect(checkItem(b, { ...box, at: [box.at[0] + 5, box.at[1]] }, b.garden).bad).toBe(true)
  })
  test('a window may have an outline of its own, and the downpipes a colour', () => {
    const tri = b.floors[UPPER].openings.filter(o => o.outline)
    expect(tri).toHaveLength(2)
    for (const o of tri) {
      // measured from the opening's middle: half the width either way, from the sill to the head
      expect(Math.min(...o.outline!.map(p => p[0]))).toBeCloseTo(-o.width / 2, 6)
      expect(Math.max(...o.outline!.map(p => p[0]))).toBeCloseTo(o.width / 2, 6)
      expect(Math.min(...o.outline!.map(p => p[1]))).toBeCloseTo(o.sill, 6)
      expect(Math.max(...o.outline!.map(p => p[1]))).toBeCloseTo(o.head, 6)
    }
    expect(b.gutters!.downpipeColor).toBe('#f0eee8')
  })
  test('the chimney keeps its brick, the garage its colours and its door', () => {
    expect(b.chimneys[0]).toMatchObject({ color: '#9a4a36', surface: 'brick' })
    const garage = b.site!.buildings[0]
    expect(garage).toMatchObject({ house: false, color: '#e4d8a9', roofColor: '#a5523a', door: { width: 2.6, color: '#35543f' } })
    expect(b.site!.village).toBeUndefined()
  })
})
