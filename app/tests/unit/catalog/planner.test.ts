// The hard rules one at a time, on rooms small enough to check by hand.
import { describe, expect, test } from 'vitest'
import { corners, rect, rectInside, rectsOverlap, rotFacing, axes, signedArea, cleanPolygon, rayToOutline, centroid } from '../../../src/features/studio/catalog/geometry'
import { bodyOf, Planner, Room, type Body } from '../../../src/features/studio/catalog/planner'
import { catalog } from '../../../src/features/studio/catalog/registry'
import type { P2 } from '../../../src/features/studio/catalog/types'
import { box, ell, wallsOf } from './rooms'

const item = (id: string) => catalog.require(id)
const at = (id: string, p: P2, rot = 0, opts: Parameters<typeof bodyOf>[3] = {}): Body => bodyOf(item(id), p, rot, opts)

describe('plan geometry', () => {
  test('rotation follows the engine: at 0 the width runs along +x and the front faces −y', () => {
    expect(axes(0).x[0]).toBeCloseTo(1)
    expect(axes(0).front[1]).toBeCloseTo(-1)
    expect(axes(90).x[1]).toBeCloseTo(1)
    expect(axes(90).front[0]).toBeCloseTo(1)
    for (const n of [[0, 1], [1, 0], [0, -1], [-1, 0], [Math.SQRT1_2, Math.SQRT1_2]] as P2[]) {
      const f = axes(rotFacing(n)).front
      expect(f[0]).toBeCloseTo(n[0], 6)
      expect(f[1]).toBeCloseTo(n[1], 6)
    }
  })

  test('rectangles: corners, overlap and containment in a concave room', () => {
    const r = rect([1, 1], 2, 1, 0)
    expect(corners(r).map(c => c.map(v => Math.round(v * 100) / 100))).toEqual([[0, 0.5], [2, 0.5], [2, 1.5], [0, 1.5]])
    expect(rectsOverlap(r, rect([2.5, 1], 1, 1, 0))).toBe(false)
    expect(rectsOverlap(r, rect([2.4, 1], 1, 1, 0))).toBe(true)
    // touching edges do not overlap
    expect(rectsOverlap(r, rect([3, 1], 2, 1, 0))).toBe(false)
    expect(rectsOverlap(r, rect([2.25, 1.85], 1, 1, 45))).toBe(true)
    expect(rectsOverlap(r, rect([2.9, 2.2], 1, 1, 45))).toBe(false)
    const L = ell(4, 4, 2, 2)
    expect(rectInside(rect([1, 1], 1.5, 1.5, 0), L)).toBe(true)
    expect(rectInside(rect([3, 3], 1, 1, 0), L), 'in the cut-out corner').toBe(false)
    expect(rectInside(rect([2, 2], 1.5, 1.5, 0), L), 'over the inner corner').toBe(false)
    expect(rectInside(rect([1, 3.6], 3.0, 0.5, 0), L), 'through the notch').toBe(false)
    expect(rectInside(rect([0.3, 0.3], 1, 1, 0), L), 'through a wall').toBe(false)
  })

  test('polygons are read in either winding', () => {
    const cw = [...box(3, 2)].reverse()
    expect(signedArea(cw)).toBeLessThan(0)
    expect(signedArea(cleanPolygon(cw))).toBeCloseTo(6)
    expect(cleanPolygon([...box(3, 2), [0, 0]]).length).toBe(4)
    expect(rayToOutline([1, 1], [1, 0], box(3, 2))).toBeCloseTo(2)
    expect(centroid(box(3, 2))).toEqual([1.5, 1])
  })
})

describe('the room', () => {
  const poly = box(4, 3)
  const room = new Room({
    polygon: poly, ceilingHeight: 2.5,
    walls: wallsOf(poly, {
      0: [{ kind: 'door', offset: 0.5, width: 0.9, swing: 'in' }],
      1: [{ kind: 'door', offset: 1.0, width: 0.8, swing: 'out' }],
      2: [{ kind: 'window', offset: 1.0, width: 1.2, sill: 0.9 }, { kind: 'window', offset: 2.8, width: 0.8, sill: 0.3 }],
    }),
  })

  test('doors and windows land on the right edges, with the normal pointing into the room', () => {
    expect(room.area).toBeCloseTo(12)
    expect(room.doors.length).toBe(2)
    expect(room.windows.length).toBe(2)
    const [inDoor, outDoor] = room.doors
    expect(inDoor.centre).toEqual([0.95, 0])
    expect(inDoor.face.n[1]).toBeCloseTo(1)
    // a leaf that swings in sweeps its own width; one that swings out leaves a landing
    expect(inDoor.zone.hd * 2).toBeCloseTo(0.9)
    expect(outDoor.zone.hd * 2).toBeCloseTo(0.6)
    expect(outDoor.centre[0]).toBeCloseTo(4)
    expect(outDoor.centre[1]).toBeCloseTo(1.4)
    // the top edge runs from (4,3) to (0,3): offsets count from its start
    expect(room.windows[0].centre[0]).toBeCloseTo(4 - 1.6)
    expect(room.windows[0].centre[1]).toBeCloseTo(3)
  })

  test('free stretches of wall depend on how high the piece is', () => {
    const top = room.faces[2], bottom = room.faces[0]
    // low enough for the 0.9 sill, too high for the 0.3 one
    const low = room.freeRuns(top, 0, 0.8)
    expect(low.length).toBe(2)
    expect(low[0][0]).toBeCloseTo(0)
    expect(low[0][1]).toBeCloseTo(2.6)
    expect(low[1][0]).toBeCloseTo(3.8)
    // a wardrobe clears both windows and a hand's width beside them
    const tall = room.freeRuns(top, 0, 2.1)
    expect(tall.map(r => r.map(v => Math.round(v * 100) / 100))).toEqual([[0, 0.8], [2.4, 2.6], [3.8, 4]])
    // a bed head keeps off every window whatever its sill
    expect(room.freeRuns(top, 0, 0.2, { solid: true }).length).toBe(3)
    // curtains belong on windows
    expect(room.freeRuns(top, 0, 2.4, { onWindow: true })).toEqual([[0, 4]])
    // doors block at every height
    expect(room.freeRuns(bottom, 2.2, 2.4).map(r => r.map(v => Math.round(v * 100) / 100))).toEqual([[0, 0.45], [1.45, 4]])
  })

  test('a wall given back to front, or as a centre line outside the room, is matched all the same', () => {
    const reversed = new Room({ polygon: poly, ceilingHeight: 2.5, walls: [{ a: [4, -0.1], b: [0, -0.1], openings: [{ kind: 'door', offset: 0.5, width: 0.9 }] }] })
    expect(reversed.doors.length).toBe(1)
    expect(reversed.doors[0].centre[0]).toBeCloseTo(4 - 0.95)
    expect(reversed.doors[0].centre[1]).toBeCloseTo(0)
    expect(reversed.doors[0].swing).toBe('in')
    // a wall of another room, a metre away, is not ours
    expect(new Room({ polygon: poly, ceilingHeight: 2.5, walls: [{ a: [0, -1], b: [4, -1], openings: [{ kind: 'door', offset: 0.5, width: 0.9 }] }] }).doors.length).toBe(0)
  })
})

describe('the hard rules', () => {
  const poly = box(4, 3)
  const walls = wallsOf(poly, {
    0: [{ kind: 'door', offset: 0.5, width: 0.9, swing: 'in' }],
    2: [{ kind: 'window', offset: 1.0, width: 1.2, sill: 0.9 }],
  })
  const fresh = () => new Planner(new Room({ polygon: poly, walls, ceilingHeight: 2.5 }))

  test('1. inside the room', () => {
    const p = fresh()
    expect(p.fits(at('fatolj', [2, 1.5]))).toBe(true)
    expect(p.fits(at('fatolj', [3.8, 1.5]))).toBe(false)
    expect(p.fits(at('skjutdorrsgarderob', [2, 1.5], 0, { elevation: 0.3 })), 'through the ceiling').toBe(false)
  })

  test('2. no overlap at shared height, but a lamp on a table and a picture over a sofa are fine', () => {
    const p = fresh()
    p.commit(at('soffa-3', [2.8, 0.46], 180))
    expect(p.fits(at('fatolj', [2.6, 0.8], 180))).toBe(false)
    expect(p.fits(at('tavla-stor', [2.8, 0.03], 180, { elevation: 1.2 }))).toBe(true)
    expect(p.fits(at('tavla-stor', [2.8, 0.03], 180, { elevation: 0.5 })), 'a picture behind the sofa back').toBe(false)
    p.commit(at('nattduksbord', [0.3, 2.5], 90))
    expect(p.fits(at('bordslampa', [0.3, 2.5], 90, { elevation: 0.5 }))).toBe(true)
    expect(p.fits(at('bordslampa', [0.3, 2.5], 90, { elevation: 0.2 }))).toBe(false)
    // a rug lies under anything, but not on another rug
    expect(p.fits(at('matta-160x230', [2.8, 1.6], 90))).toBe(true)
    p.commit(at('matta-160x230', [2.8, 1.6], 90))
    expect(p.fits(at('matta-rund', [2.8, 1.6]))).toBe(false)
    // a low stool goes under a table top, a chair back does not
    const q = fresh()
    q.commit(at('matbord-4', [2.6, 1.5]))
    expect(q.fits(at('pall', [2.6, 1.5]))).toBe(true)
    expect(q.fits(at('stol', [2.6, 1.5]))).toBe(false)
  })

  test('3. a door swing is kept clear, of rugs and wall mirrors too', () => {
    const p = fresh()
    expect(p.fits(at('krukvaxt-stor', [0.95, 0.5]))).toBe(false)
    expect(p.fits(at('krukvaxt-stor', [0.95, 1.3]))).toBe(true)
    expect(p.fits(at('dorrmatta', [0.95, 0.4]))).toBe(false)
    expect(p.fits(at('plafond', [0.95, 0.5], 0, { elevation: 2.4 })), 'a ceiling light over the door is fine').toBe(true)
  })

  test('4. nothing taller than the sill stands in front of a window', () => {
    const p = fresh()
    // the window spans x 1.8 to 3.0 on the top wall; a piece with its back to that wall faces −y, rotation 0
    expect(p.fits(at('bokhylla', [2.4, 2.84], 0))).toBe(false)
    expect(p.fits(at('bokhylla', [0.5, 2.84], 0)), 'beside the window it may stand').toBe(true)
    expect(p.fits(at('soffa-2', [2.4, 2.54], 0)), 'a sofa is lower than the sill').toBe(true)
    expect(p.fits(at('golvlampa', [2.4, 2.7]))).toBe(false)
    expect(p.fits(at('golvlampa', [2.4, 2.2])), 'half a metre into the room it is no longer in front').toBe(true)
    expect(p.fits(at('gardin', [2.4, 2.936], 0)), 'curtains belong there').toBe(true)
  })

  test('5. the free depth in front of a piece is kept, both ways round', () => {
    const p = fresh()
    // a wardrobe on the right wall wants 0.7 m in front (towards −x)
    p.commit(at('garderob-100', [3.69, 1.5], -90))
    expect(p.fits(at('fatolj', [2.7, 1.5]))).toBe(false)
    expect(p.fits(at('fatolj', [2.2, 1.5], 90))).toBe(true)
    // and a new wardrobe may not claim floor that something already stands on
    const q = fresh()
    q.commit(at('fatolj', [2.7, 1.5]))
    expect(q.fits(at('garderob-100', [3.69, 1.5], -90))).toBe(false)
    // nor want more depth than the room has
    expect(fresh().fits(at('garderob-100', [0.5, 1.5], -90))).toBe(false)
    // pieces of one group share: the chair stands where the desk wants its free depth
    const r = fresh()
    r.commit(at('skrivbord', [3.64, 1.5], -90, { group: 'desk' }))
    expect(r.fits(at('kontorsstol', [2.9, 1.5], 90))).toBe(false)
    expect(r.fits(at('kontorsstol', [2.9, 1.5], 90, { group: 'desk' }))).toBe(true)
  })

  test('6. the way between two doors stays 0.8 m wide', () => {
    // a corridor 2 m wide with a door at each end
    const hall = box(2, 5)
    const hw = wallsOf(hall, { 0: [{ kind: 'door', offset: 0.55, width: 0.9, swing: 'out' }], 2: [{ kind: 'door', offset: 0.55, width: 0.9, swing: 'out' }] })
    const p = new Planner(new Room({ polygon: hall, walls: hw, ceilingHeight: 2.5 }))
    const block = (w: number): Body => ({ ...at('byra', [w / 2 + 0.01, 2.5]), rect: rect([w / 2 + 0.01, 2.5], w, 0.8, 0), zones: [], access: [] })
    expect(p.fits(block(0.9)), '1.09 m left').toBe(true)
    expect(p.fits(block(1.3)), '0.69 m left').toBe(false)
    // two pieces that each leave room but together close the way
    p.commit(block(0.6))
    const other: Body = { ...at('byra', [1.6, 2.5]), rect: rect([1.59, 2.5], 0.8, 0.8, 0), zones: [], access: [] }
    expect(p.fits(other), '0.58 m between them').toBe(false)
    expect(p.fits({ ...other, rect: rect([1.59, 4.0], 0.8, 0.8, 0) }), 'staggered: 0.59 m beside each but 0.7 m between them along the hall').toBe(false)
  })

  test('6. a corridor that was narrow from the start is not made narrower', () => {
    const hall = box(1.0, 4)
    const hw = wallsOf(hall, { 0: [{ kind: 'door', offset: 0.1, width: 0.8, swing: 'out' }], 2: [{ kind: 'door', offset: 0.1, width: 0.8, swing: 'out' }] })
    const p = new Planner(new Room({ polygon: hall, walls: hw, ceilingHeight: 2.5 }))
    expect(p.fits(at('skohylla', [0.16, 2], -90, { zones: [], access: [] }))).toBe(false)
    expect(p.fits(at('hatthylla', [0.13, 2], -90, { zones: [], access: [] })), 'not even a coat rack at head height').toBe(false)
    expect(p.fits(at('vaggspegel', [0.02, 2], -90)), 'a mirror takes no room').toBe(true)
  })

  test('6. no piece walls in the floor behind it, and what must be reached can be', () => {
    // a long narrow room with its only door at one end
    const long = box(2.3, 5.2)
    const lw = wallsOf(long, { 0: [{ kind: 'door', offset: 0.7, width: 0.8, swing: 'in' }] })
    const p = new Planner(new Room({ polygon: long, walls: lw, ceilingHeight: 2.5 }))
    const bed = item('dubbelsang-180')
    // across the room in the middle: 25 cm past the foot, and half the room beyond it
    expect(p.fits(bodyOf(bed, [1.275, 2.6], -90, { zones: [], access: [] }))).toBe(false)
    // across the far end it walls in nothing
    expect(p.fits(bodyOf(bed, [1.275, 4.28], -90, { zones: [], access: [] }))).toBe(true)
    // a wardrobe behind it could not be opened
    p.commit(bodyOf(bed, [1.275, 3.0], 180, { zones: [], access: [] }))
    expect(p.fits(at('garderob-50', [0.26, 4.89], 180))).toBe(false)
  })

  test('rollback forgets pieces and their footprint on the walk grid', () => {
    const p = fresh()
    const mark = p.bodies.length
    const sofa = at('soffa-3', [2.8, 0.46], 180)
    p.commit(sofa)
    expect(p.fits(at('fatolj', [2.6, 0.8], 180))).toBe(false)
    expect(p.coverage()).toBeGreaterThan(0.1)
    p.rollback(mark)
    expect(p.fits(at('fatolj', [2.6, 0.8], 180))).toBe(true)
    expect(p.coverage()).toBe(0)
  })

  test('wall spots keep clear of doors, and of windows for what is taller than the sill', () => {
    const p = fresh()
    const tall = p.wallSpots(0.8, 0.3, 0, 1.8)
    expect(tall.length).toBeGreaterThan(10)
    for (const s of tall) {
      const b = at('bokhylla', s.at, s.rot)
      // back against its wall, front into the room
      expect(rectInside(b.rect, poly)).toBe(true)
      expect(Math.abs((s.at[0] - s.face.a[0]) * s.face.n[0] + (s.at[1] - s.face.a[1]) * s.face.n[1] - 0.16)).toBeLessThan(1e-6)
      if (s.face.index === 2) expect(s.t + 0.4 <= 0.8 + 1e-6 || s.t - 0.4 >= 2.4 - 1e-6).toBe(true)
      if (s.face.index === 0) expect(s.t + 0.4 <= 0.45 + 1e-6 || s.t - 0.4 >= 1.45 - 1e-6).toBe(true)
    }
    expect(tall.some(s => s.corner)).toBe(true)
    expect(p.wallSpots(0.8, 0.3, 0, 0.8).some(s => s.face.index === 2 && Math.abs(s.t - 1.6) < 0.5), 'a low piece may stand under the window').toBe(true)
  })
})
