// Butt joints for drawing, and the outline of a floor from its walls.
import { describe, expect, test } from 'vitest'
import { buttJoints, type JoinWall } from '../../../src/core/geometry/joins'
import { convexHull, outlineFromWalls, ringOutline } from '../../../src/core/geometry/outline'
import type { P2 } from '../../../src/core/geometry/geometry'

const wall = (id: string, a: P2, b: P2, thickness = 0.3): JoinWall => ({ id, a, b, thickness })
const area = (poly: P2[]) => Math.abs(poly.reduce((s, p, i) => { const q = poly[(i + 1) % poly.length]; return s + p[0] * q[1] - q[0] * p[1] }, 0)) / 2

/** The union of the walls' boxes covers the point, and no two boxes share volume there. */
function coverage(walls: JoinWall[], p: P2) {
  return walls.filter(w => {
    const L = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]), u: P2 = [(w.b[0] - w.a[0]) / L, (w.b[1] - w.a[1]) / L]
    const s = (p[0] - w.a[0]) * u[0] + (p[1] - w.a[1]) * u[1], off = Math.abs((p[0] - w.a[0]) * u[1] - (p[1] - w.a[1]) * u[0])
    return s > 1e-6 && s < L - 1e-6 && off < w.thickness / 2 - 1e-6
  }).length
}

describe('butt joints', () => {
  test('a corner of two centre lines: one wall runs to the outer face, the other stops at its face', () => {
    const { walls, report } = buttJoints([wall('a', [0, 0], [5, 0]), wall('b', [5, 0], [5, 4])])
    expect(report.moved).toBe(2)
    // equal thickness: the longer wall runs through
    expect(walls[0].b).toEqual([5.15, 0])
    expect(walls[1].a).toEqual([5, 0.15])
    // the corner square is covered exactly once, also in its outer corner
    for (const p of [[4.9, 0.05], [5.1, -0.1], [5.1, 0.1], [5.05, 0.3]] as P2[]) expect(coverage(walls, p), String(p)).toBe(1)
  })
  test('the thicker wall runs through whatever the lengths', () => {
    const { walls } = buttJoints([wall('thin', [0, 0], [8, 0], 0.1), wall('thick', [8, 0], [8, 3], 0.4)])
    expect(walls[1].a).toEqual([8, -0.05])
    expect(walls[0].b).toEqual([7.8, 0])
  })
  test('a wall that ends on another stops at its face, from a centre line, a gap or an overshoot', () => {
    for (const end of [3, 2.96, 3.07]) {
      const { walls } = buttJoints([wall('long', [0, 3], [6, 3]), wall('t', [2, 0], [2, end], 0.1)])
      expect(walls[0], String(end)).toEqual(wall('long', [0, 3], [6, 3]))
      expect(walls[1].b, String(end)).toEqual([2, 2.85])
    }
  })
  test('joints that are already right are left exactly as they are', () => {
    const made = [wall('a', [0, 0], [5.15, 0]), wall('b', [5, 0.15], [5, 3.85]), wall('c', [0, 4], [5.15, 4]), wall('d', [4.85, 2], [2.05, 2], 0.1), wall('e', [2, 0.15], [2, 3.85], 0.1)]
    const { walls, report } = buttJoints(made)
    expect(report.moved).toBe(0)
    expect(walls).toEqual(made)
  })
  test('walls that do not meet, cross each other or lie in one line are not touched', () => {
    const made = [wall('a', [0, 0], [5, 0]), wall('far', [5.5, 0.5], [5.5, 4]), wall('cross', [2, -2], [2, 2], 0.1), wall('same', [5.02, 0], [9, 0])]
    expect(buttJoints(made).walls).toEqual(made)
  })
  test('a box of four centre lines is closed all round and running it again changes nothing', () => {
    const box = [wall('s', [0, 0], [6, 0]), wall('e', [6, 0], [6, 4]), wall('n', [6, 4], [0, 4]), wall('w', [0, 4], [0, 0])]
    const once = buttJoints(box).walls
    for (const c of [[0, 0], [6, 0], [6, 4], [0, 4]] as P2[]) {
      for (const d of [[0.1, 0.1], [-0.1, 0.1], [0.1, -0.1], [-0.1, -0.1]] as P2[]) expect(coverage(once, [c[0] + d[0], c[1] + d[1]])).toBe(1)
    }
    expect(buttJoints(once).report.moved).toBe(0)
  })
})

describe('outline from walls', () => {
  const box = [wall('s', [0, 0], [6, 0]), wall('e', [6, 0], [6, 4]), wall('n', [6, 4], [0, 4]), wall('w', [0, 4], [0, 0])]
  test('centre lines that meet: the outer face is half a thickness out', () => {
    const o = ringOutline(box)!
    expect(o).toHaveLength(4)
    expect(area(o)).toBeCloseTo(6.3 * 4.3, 6)
  })
  test('butt joints, walls in any order and direction give the same outline', () => {
    const jointed = buttJoints(box).walls
    const shuffled = [jointed[2], { ...jointed[0], a: jointed[0].b, b: jointed[0].a }, jointed[3], jointed[1]]
    const o = ringOutline(shuffled)!
    expect(area(o)).toBeCloseTo(6.3 * 4.3, 6)
  })
  test('an L shape keeps its inner corner', () => {
    const l = [wall('1', [0, 0], [8, 0]), wall('2', [8, 0], [8, 3]), wall('3', [8, 3], [4, 3]), wall('4', [4, 3], [4, 6]), wall('5', [4, 6], [0, 6]), wall('6', [0, 6], [0, 0])]
    const o = ringOutline(l)!
    expect(o).toHaveLength(6)
    expect(area(o)).toBeCloseTo(8.3 * 3.3 + 4.3 * 3, 6)
  })
  test('walls that do not close fall back to a rough hull, and say so', () => {
    const open = box.slice(0, 3)
    expect(ringOutline(open)).toBeNull()
    const made = outlineFromWalls(open, open)!
    expect(made.exact).toBe(false)
    expect(area(made.polygon)).toBeGreaterThan(24)
    expect(outlineFromWalls(box, box)!.exact).toBe(true)
  })
  test('convex hull', () => {
    expect(area(convexHull([[0, 0], [2, 0], [1, 0.5], [2, 2], [0, 2], [1, 1]]))).toBeCloseTo(4, 9)
  })
})
