import { describe, expect, test } from 'vitest'
import {
  applyWallJoins, deriveRooms, matchRooms, normalizeWallJoins, overlappingWalls, pointOnWall, polygonArea, recomputeRooms, signedArea, validateProject, wallLength,
  type Opening, type P2, type Provenance, type Wall,
} from '../../../src/core/model'
import { tinyProject } from './helpers'

const prov: Provenance = { source: { kind: 'user' }, status: 'user', confidence: 1 }
let n = 0
const wall = (a: P2, b: P2, thickness = 0.1, kind: Wall['kind'] = 'interior', id?: string): Wall => ({ id: id ?? `w${++n}`, prov, a, b, thickness, kind })
const box = (x0: number, y0: number, x1: number, y1: number, t = 0.1): Wall[] => [
  wall([x0, y0], [x1, y0], t), wall([x1, y0], [x1, y1], t), wall([x1, y1], [x0, y1], t), wall([x0, y1], [x0, y0], t),
]
const areas = (rooms: { areaM2: number }[]) => rooms.map(r => +r.areaM2.toFixed(4)).sort((a, b) => a - b)

describe('deriveRooms', () => {
  test('a box is one room, measured between the inner faces', () => {
    const rooms = deriveRooms({ walls: box(0, 0, 5, 4, 0.2) })
    expect(rooms).toHaveLength(1)
    expect(rooms[0].areaM2).toBeCloseTo(4.8 * 3.8, 9)
    expect(polygonArea(rooms[0].centerline)).toBeCloseTo(20, 9)
    expect(signedArea(rooms[0].polygon)).toBeGreaterThan(0) // counter-clockwise
    expect(rooms[0].wallIds).toHaveLength(4)
    expect(rooms[0].labelAt[0]).toBeCloseTo(2.5, 9)
    expect(rooms[0].labelAt[1]).toBeCloseTo(2, 9)
  })

  test('an inner wall splits the box in two; each side loses half its thickness', () => {
    const walls = [...box(0, 0, 6, 4, 0.3), wall([3, 0], [3, 4], 0.1)]
    const rooms = deriveRooms({ walls })
    expect(areas(rooms)).toEqual([+(2.8 * 3.7).toFixed(4), +(2.8 * 3.7).toFixed(4)])
  })

  test('doors and windows do not open a room, because walls are not split at openings', () => {
    const { level } = tinyProject()
    expect(level.openings.length).toBe(3)
    expect(deriveRooms(level)).toHaveLength(2)
  })

  test('walls that stop at the face of the wall they meet (butt joints) still close', () => {
    // the long walls run through to the outer corners; the short ones stop at their inner faces
    const t = 0.3
    const walls = [
      wall([0, 0.15], [6, 0.15], t), wall([0, 3.85], [6, 3.85], t),
      wall([0.15, 0.3], [0.15, 3.7], t), wall([5.85, 0.3], [5.85, 3.7], t),
      wall([3, 0.3], [3, 3.7], 0.1), // an inner wall that stops at both faces
    ]
    const rooms = deriveRooms({ walls })
    expect(rooms).toHaveLength(2)
    // inner faces: x 0.3..2.95 and 3.05..5.7, y 0.3..3.7
    expect(areas(rooms)).toEqual([+(2.65 * 3.4).toFixed(4), +(2.65 * 3.4).toFixed(4)])
  })

  test('a gap wider than the tolerance leaves the room open', () => {
    const walls = [wall([0, 0], [5, 0]), wall([5, 0], [5, 4]), wall([5, 4], [0, 4]), wall([0, 4], [0, 0.5])]
    expect(deriveRooms({ walls })).toHaveLength(0)
    expect(deriveRooms({ walls }, { tolerance: 0.6 })).toHaveLength(1)
  })

  test('a divider closes an open plan into two rooms without being a wall', () => {
    const walls = box(0, 0, 8, 4, 0.2)
    expect(deriveRooms({ walls })).toHaveLength(1)
    const rooms = deriveRooms({ walls, dividers: [{ id: 'd1', a: [5, 0], b: [5, 4] }] })
    expect(rooms).toHaveLength(2)
    // the divider has no thickness: the two rooms share the whole inside
    expect(rooms[0].areaM2 + rooms[1].areaM2).toBeCloseTo(7.8 * 3.8, 9)
    expect(rooms.find(r => r.dividerIds.length === 1)).toBeTruthy()
  })

  test('dead ends and free-standing walls are ignored', () => {
    const walls = [...box(0, 0, 5, 4), wall([2, 0], [2, 1.5]), wall([3, 2], [4, 3])]
    const rooms = deriveRooms({ walls })
    expect(rooms).toHaveLength(1)
    expect(rooms[0].polygon).toHaveLength(4)
  })

  test('an L-shaped room keeps its six corners', () => {
    const pts: P2[] = [[0, 0], [6, 0], [6, 3], [3, 3], [3, 5], [0, 5]]
    const walls = pts.map((p, i) => wall(p, pts[(i + 1) % pts.length], 0.2))
    const [room] = deriveRooms({ walls })
    expect(room.polygon).toHaveLength(6)
    // 6x3 + 3x2 = 24 on the centre lines; inside: 5.8x2.8 + 2.8x2.0 = 21.84
    expect(room.areaM2).toBeCloseTo(21.84, 9)
  })

  test('a closed core standing free inside a room is a hole in its floor', () => {
    const walls = [...box(0, 0, 10, 8, 0.2), ...box(4, 3, 6, 5, 0.2)]
    const rooms = deriveRooms({ walls })
    expect(rooms).toHaveLength(2)
    const big = rooms.find(r => r.holes.length === 1)!
    // 9.8 x 7.8 inside, minus the core's outside 2.2 x 2.2
    expect(big.areaM2).toBeCloseTo(9.8 * 7.8 - 2.2 * 2.2, 9)
    expect(rooms.find(r => r !== big)!.areaM2).toBeCloseTo(1.8 * 1.8, 9)
  })

  test('walls at an angle', () => {
    const pts: P2[] = [[0, 0], [4, 0], [2, 3]]
    const walls = pts.map((p, i) => wall(p, pts[(i + 1) % 3], 0.0001))
    const [room] = deriveRooms({ walls })
    expect(room.areaM2).toBeCloseTo(6, 2)
  })

  test('crossing walls make four rooms', () => {
    const walls = [...box(0, 0, 6, 6), wall([3, 0], [3, 6]), wall([0, 3], [6, 3])]
    expect(deriveRooms({ walls })).toHaveLength(4)
  })

  test('tiny loops from wall thickness are not rooms', () => {
    const walls = [...box(0, 0, 5, 4), ...box(1, 1, 1.4, 1.4, 0.05)]
    expect(deriveRooms({ walls })).toHaveLength(1)
  })
})

describe('matchRooms and recomputeRooms', () => {
  test('rooms keep their id and name and get the loop their label stands in', () => {
    const { level } = tinyProject()
    const sync = matchRooms(level)
    expect(sync.matched.map(m => m.roomId).sort()).toEqual(level.rooms.map(r => r.id).sort())
    expect(sync.unlabelled).toEqual([])
    expect(sync.open).toEqual([])
  })

  test('after a wall moves, the rooms follow; ids stay', () => {
    const { project, level } = tinyProject()
    const inner = level.walls.find(w => w.kind === 'interior')!
    const before = level.rooms.map(r => ({ id: r.id, name: r.name }))
    inner.a = [2, 0]
    inner.b = [2, 4]
    recomputeRooms(level)
    expect(level.rooms.map(r => ({ id: r.id, name: r.name }))).toEqual(before)
    expect(polygonArea(level.rooms[0].polygon!)).toBeCloseTo(1.8 * 3.7, 9) // bedroom shrank
    expect(polygonArea(level.rooms[1].polygon!)).toBeCloseTo(3.8 * 3.7, 9) // kitchen grew
    expect(validateProject(project).warnings).toEqual([])
  })

  test('a new wall makes a new room; a removed wall leaves two labels sharing one loop', () => {
    const { level, ctx } = tinyProject()
    level.walls.push(wall([3, 2], [6, 2], 0.1, 'interior', 'w_new'))
    const sync = recomputeRooms(level, {}, ctx)
    expect(sync.unlabelled).toHaveLength(1)
    expect(level.rooms).toHaveLength(3)
    expect(level.rooms[2].name).toBe('Rum')
    expect(level.rooms[2].type).toBe('other')

    const { level: open } = tinyProject()
    const inner = open.walls.find(w => w.kind === 'interior')!
    open.walls = open.walls.filter(w => w !== inner)
    const shared = recomputeRooms(open)
    expect(shared.shared[0].roomIds).toEqual(open.rooms.map(r => r.id))
    expect(open.rooms.every(r => r.polygon === undefined)).toBe(true) // zones of one open space
  })

  test('outdoor rooms are left alone', () => {
    const { level, ctx } = tinyProject()
    const balcony = { id: ctx.ids!('room'), prov, name: 'Balkong', type: 'balcony' as const, labelAt: [1, -1] as P2, polygon: [[0, -2], [3, -2], [3, 0], [0, 0]] as P2[], outdoor: true }
    level.rooms.push(balcony)
    const sync = recomputeRooms(level)
    expect(sync.open).toEqual([])
    expect(level.rooms[2].polygon).toEqual(balcony.polygon)
  })
})

describe('normalizeWallJoins', () => {
  test('ends that almost meet are snapped to the crossing of the centre lines', () => {
    // a box drawn by a shaky hand: every corner is a few centimetres off
    const walls = [
      wall([0.03, 0], [4.96, 0.01], 0.02), wall([5, 0.04], [5.01, 3.97], 0.02),
      wall([5.02, 4], [0.02, 4.01], 0.02), wall([0, 3.98], [0.01, -0.03], 0.02),
    ]
    expect(deriveRooms({ walls }, { tolerance: 0.001 })).toHaveLength(0)
    const res = normalizeWallJoins({ walls })
    expect(res.report.snapped).toBeGreaterThanOrEqual(6)
    for (let i = 0; i < 4; i++) {
      const end = res.walls[i].b, start = res.walls[(i + 1) % 4].a
      expect(Math.hypot(end[0] - start[0], end[1] - start[1])).toBeLessThan(1e-9)
    }
    expect(deriveRooms({ walls: res.walls }, { tolerance: 0.001 })).toHaveLength(1)
  })

  test('a wall that stops at the face of another is extended to its centre line, and one that runs past is trimmed', () => {
    const through = wall([0, 0], [6, 0], 0.3)
    const stem = wall([3, 0.15], [3, 3], 0.1) // starts at the through wall's face
    const past = wall([5, 2], [5, -0.1], 0.1) // runs 10 cm past the centre line
    const res = normalizeWallJoins({ walls: [through, stem, past] }, { splitAtJunctions: false })
    expect(res.walls.find(w => w.id === stem.id)!.a).toEqual([3, 0])
    expect(res.walls.find(w => w.id === past.id)!.b).toEqual([5, 0])
    expect(res.walls.find(w => w.id === through.id)).toMatchObject({ a: [0, 0], b: [6, 0] })
  })

  test('T-junctions split the through wall, and every piece runs from junction to junction', () => {
    const through = wall([0, 0], [6, 0], 0.3, 'exterior', 'through')
    const stem = wall([2, 0], [2, 3], 0.1, 'interior', 'stem')
    const res = normalizeWallJoins({ walls: [through, stem] })
    expect(res.report.split).toBe(1)
    expect(res.walls).toHaveLength(3)
    const pieces = res.walls.filter(w => w.kind === 'exterior').sort((a, b) => a.a[0] - b.a[0])
    expect(pieces.map(w => [w.a, w.b])).toEqual([[[0, 0], [2, 0]], [[2, 0], [6, 0]]])
    // the longer piece keeps the id; the other one is new and says where it came from
    expect(pieces[1].id).toBe('through')
    expect(pieces[0].id).not.toBe('through')
    expect(pieces[0].replaces).toEqual(['through'])
  })

  test('with splitAtJunctions off, a wall stays one straight run', () => {
    const res = normalizeWallJoins({ walls: [wall([0, 0], [6, 0], 0.3), wall([2, 0], [2, 3])] }, { splitAtJunctions: false })
    expect(res.walls).toHaveLength(2)
    expect(res.report.split).toBe(0)
  })

  test('collinear pieces of the same kind and thickness become one wall', () => {
    const a = wall([0, 0], [2, 0], 0.1, 'interior', 'a')
    const b = wall([2.03, 0.005], [5, 0], 0.1, 'interior', 'b') // a 3 cm gap, a hair off the line
    const c = wall([5, 0], [6, 0], 0.3, 'interior', 'c') // another thickness: stays its own wall
    const res = normalizeWallJoins({ walls: [a, b, c] })
    expect(res.report.merged).toBe(1)
    expect(res.walls).toHaveLength(2)
    const merged = res.walls.find(w => w.id === 'b')!
    expect(wallLength(merged)).toBeCloseTo(5, 2)
    expect(merged.replaces).toEqual(['a'])
  })

  test('pieces on each side of a door are bridged when the door is given', () => {
    const left = wall([0, 0], [2, 0], 0.1, 'interior', 'left')
    const right = wall([2.9, 0], [6, 0], 0.1, 'interior', 'right')
    expect(normalizeWallJoins({ walls: [left, right] }).walls).toHaveLength(2)
    const res = normalizeWallJoins({ walls: [left, right] }, { bridgeAt: [[2.45, 0]] })
    expect(res.walls).toHaveLength(1)
    expect(res.walls[0]).toMatchObject({ id: 'right', a: [0, 0], b: [6, 0] })
  })

  test('openings keep their place in plan when their wall is merged, split or turned', () => {
    const left = wall([0, 0], [2, 0], 0.1, 'interior', 'left')
    const right = wall([6, 0], [2, 0], 0.1, 'interior', 'right') // drawn the other way
    const stem = wall([4, 0], [4, 3], 0.1, 'interior', 'stem')
    const door: Opening = { id: 'door', prov, kind: 'door', wallId: 'left', offset: 1, width: 0.8, sill: 0, head: 2.1 }
    const window: Opening = { id: 'win', prov, kind: 'window', wallId: 'right', offset: 1, width: 1, sill: 0.9, head: 2.1 } // at x = 5
    const res = normalizeWallJoins({ walls: [left, right, stem], openings: [door, window] })
    expect(res.report.orphanOpenings).toEqual([])
    const byId = new Map(res.walls.map(w => [w.id, w]))
    const at = (o: Opening) => pointOnWall(byId.get(o.wallId)!, o.offset).map(v => +v.toFixed(6))
    expect(at(res.openings[0])).toEqual([1, 0])
    expect(at(res.openings[1])).toEqual([5, 0])
    // the merged run was cut at the stem (x = 4): the door and the window are now on different walls
    expect(res.openings[0].wallId).not.toBe(res.openings[1].wallId)
  })

  test('a wall is never cut through an opening', () => {
    const through = wall([0, 0], [6, 0], 0.3, 'exterior', 'through')
    const stem = wall([2, 0], [2, 3], 0.1, 'interior', 'stem')
    const window: Opening = { id: 'win', prov, kind: 'window', wallId: 'through', offset: 2.2, width: 1.2, sill: 0.9, head: 2.1 }
    const res = normalizeWallJoins({ walls: [through, stem], openings: [window] })
    expect(res.report.split).toBe(0)
    expect(res.walls).toHaveLength(2)
  })

  test('walls of no length are dropped and reported', () => {
    const res = normalizeWallJoins({ walls: [wall([0, 0], [3, 0], 0.1, 'interior', 'ok'), wall([1, 1], [1, 1.001], 0.1, 'interior', 'dot')] })
    expect(res.walls.map(w => w.id)).toEqual(['ok'])
    expect(res.report.removed).toEqual(['dot'])
  })

  test('running it twice changes nothing, ids included', () => {
    const walls = [
      wall([0.03, 0], [4.96, 0.01], 0.3, 'exterior'), wall([5, 0.04], [5.01, 3.97], 0.3, 'exterior'),
      wall([5.02, 4], [0.02, 4.01], 0.3, 'exterior'), wall([0, 3.98], [0.01, -0.03], 0.3, 'exterior'),
      wall([2, 0.14], [2, 3.87]), wall([2.05, 2], [3.5, 2]), wall([3.52, 2], [4.86, 2]),
    ]
    const door: Opening = { id: 'door', prov, kind: 'door', wallId: walls[4].id, offset: 1, width: 0.8, sill: 0, head: 2.1 }
    const once = normalizeWallJoins({ walls, openings: [door] })
    const twice = normalizeWallJoins({ walls: once.walls, openings: once.openings })
    expect(twice.report).toMatchObject({ snapped: 0, removed: [], orphanOpenings: [] })
    const key = (w: Wall) => `${w.id}:${w.a.map(v => v.toFixed(6))}:${w.b.map(v => v.toFixed(6))}`
    expect(twice.walls.map(key).sort()).toEqual(once.walls.map(key).sort())
    expect(twice.openings).toEqual(once.openings)
    expect(deriveRooms({ walls: once.walls }, { tolerance: 0.001 })).toHaveLength(3)
  })

  test('the input is not mutated', () => {
    const walls = [wall([0, 0.02], [3, 0]), wall([3.03, 0], [3, 3])]
    const copy = structuredClone(walls)
    normalizeWallJoins({ walls })
    expect(walls).toEqual(copy)
  })

  test('applyWallJoins writes the result back to the level', () => {
    const { level, ctx } = tinyProject()
    const before = level.walls.length
    const report = applyWallJoins(level, {}, ctx)
    // the south and north walls are cut where the inner wall meets them
    expect(report.split).toBe(2)
    expect(level.walls).toHaveLength(before + 2)
    expect(new Set(level.walls.map(w => w.id)).size).toBe(level.walls.length)
    expect(level.openings.every(o => level.walls.some(w => w.id === o.wallId))).toBe(true)
    expect(deriveRooms(level)).toHaveLength(2)
  })
})

describe('overlappingWalls', () => {
  test('finds a doubled wall and ignores walls that only touch end to end', () => {
    const a = wall([0, 0], [4, 0], 0.2, 'interior', 'a')
    const b = wall([1, 0.03], [3, 0.03], 0.2, 'interior', 'b')
    const c = wall([4, 0], [8, 0], 0.2, 'interior', 'c')
    const found = overlappingWalls([a, b, c])
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ a: 'a', b: 'b' })
    expect(found[0].length).toBeCloseTo(2, 9)
  })
})
