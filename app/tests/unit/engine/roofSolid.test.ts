// Roof bodies as solids: faces, ceilings and edges for each roof shape.
import { describe, expect, test } from 'vitest'
import { ceilingFaceZ, ceilingFaces, clipHalfPlane, roofEdges, roofExtent, roofFaces, roofSolid, solidCeilingZ, solidCovers, solidSurfaceZ } from '../../../src/core/geometry/roofSolid'
import { planeZ, roofCeilingZ } from '../../../src/core/model/roof'
import type { P2, RoofBody } from '../../../src/core/model/types'

const prov = { source: { kind: 'user' as const }, status: 'user' as const, confidence: 1 }
const body = (over: Partial<RoofBody> = {}): RoofBody => ({
  id: 'roof', prov, role: 'main', shape: 'gable', outline: [[0, 0], [10, 0], [10, 6], [0, 6]], ridgeDeg: 0, pitchDeg: 30,
  eaveHeight: 3, overhang: { eave: 0.5, gable: 0.2 }, thickness: 0.4, cutouts: [], ...over,
})
const area = (poly: P2[]) => Math.abs(poly.reduce((s, p, i) => { const q = poly[(i + 1) % poly.length]; return s + p[0] * q[1] - q[0] * p[1] }, 0)) / 2
const tan30 = Math.tan(Math.PI / 6)

describe('clipHalfPlane', () => {
  const square: P2[] = [[0, 0], [2, 0], [2, 2], [0, 2]]
  test('keeps the side where a·x + b·y + c is positive', () => {
    expect(area(clipHalfPlane(square, 1, 0, -0.5))).toBeCloseTo(3, 9)
    expect(area(clipHalfPlane(square, -1, 0, 0.5))).toBeCloseTo(1, 9)
    expect(clipHalfPlane(square, 1, 0, -3)).toEqual([])
  })
  test('a plane with no direction keeps all or nothing', () => {
    expect(clipHalfPlane(square, 0, 0, 1)).toEqual(square)
    expect(clipHalfPlane(square, 0, 0, -1)).toEqual([])
  })
})

describe('gable roof', () => {
  const s = roofSolid(body())
  test('two faces that meet at the ridge and cover the whole extent', () => {
    const faces = roofFaces(s)
    expect(faces).toHaveLength(2)
    expect(area(roofExtent(s))).toBeCloseTo((10 + 0.4) * (6 + 1), 9)
    expect(faces.reduce((t, f) => t + area(f.polygon), 0)).toBeCloseTo(area(roofExtent(s)), 9)
    expect(s.ridge).toBeCloseTo(3 + 3 * tan30, 9)
    expect(solidSurfaceZ(s, [5, 3])).toBeCloseTo(s.ridge, 9)
    // the surface meets the facade line at the eave height and runs on down over the overhang
    expect(solidSurfaceZ(s, [5, 0])).toBeCloseTo(3, 9)
    expect(solidSurfaceZ(s, [5, -0.5])).toBeCloseTo(3 - 0.5 * tan30, 9)
  })
  test('edges: an eave along each long side, sloping verges at the gables and one ridge', () => {
    const edges = roofEdges(s)
    expect(edges.filter(e => e.kind === 'eave')).toHaveLength(2)
    expect(edges.filter(e => e.kind === 'verge')).toHaveLength(4)
    const ridge = edges.filter(e => e.kind === 'ridge')
    expect(ridge).toHaveLength(1)
    expect(Math.hypot(ridge[0].b[0] - ridge[0].a[0], ridge[0].b[1] - ridge[0].a[1])).toBeCloseTo(10.4, 9)
    // eaves point away from the house
    for (const e of edges.filter(x => x.kind === 'eave')) expect(Math.sign(e.out[1])).toBe(Math.sign(e.a[1] - 3))
  })
  test('the ridge can run the other way', () => {
    const t = roofSolid(body({ ridgeDeg: 90 }))
    expect(t.length).toBeCloseTo(6, 9)
    expect(t.width).toBeCloseTo(10, 9)
    expect(t.ridge).toBeCloseTo(3 + 5 * tan30, 9)
    const ridge = roofEdges(t).find(e => e.kind === 'ridge')!
    expect(ridge.a[0]).toBeCloseTo(5, 9)
    expect(ridge.b[0]).toBeCloseTo(5, 9)
  })
  test('the ceiling is flat under the eaves, follows the slope and is capped under the ridge', () => {
    const c = roofSolid(body({ soffitZ: 2.6, ceilingCapZ: 4 }))
    expect(c.soffit).toBe(2.6)
    const faces = ceilingFaces(c)
    expect(faces.filter(f => f.kind === 'soffit')).toHaveLength(2)
    expect(faces.filter(f => f.kind === 'slope')).toHaveLength(2)
    expect(faces.filter(f => f.kind === 'cap')).toHaveLength(2)
    expect(faces.reduce((t, f) => t + area(f.polygon), 0)).toBeCloseTo(area(roofExtent(c)), 9)
    for (const f of faces) {
      for (const p of f.polygon) {
        const want = Math.max(c.soffit, Math.min(4, solidSurfaceZ(c, p) - 0.4))
        expect(ceilingFaceZ(c, f, p)).toBeCloseTo(want, 6)
      }
    }
    expect(solidCeilingZ(c, [5, 3])).toBe(4)
  })
  test('agrees with the model about the ceiling height indoors', () => {
    const b = body({ ceilingCapZ: 4.2 })
    const c = roofSolid(b)
    for (let x = 0.5; x < 10; x += 1.5) for (let y = 0.5; y < 6; y += 0.5) expect(solidCeilingZ(c, [x, y])).toBeCloseTo(roofCeilingZ({ roofBodies: [b] }, [x, y])!, 9)
    expect(solidCovers(c, [5, 3])).toBe(true)
    expect(solidCovers(c, [11, 3])).toBe(false)
  })
})

describe('shed, hip and flat roofs', () => {
  test('shed: one face, low at the chosen side', () => {
    const s = roofSolid(body({ shape: 'shed', lowSide: 'right' }))
    expect(roofFaces(s)).toHaveLength(1)
    expect(solidSurfaceZ(s, [5, 0])).toBeCloseTo(3, 9)
    expect(solidSurfaceZ(s, [5, 6])).toBeCloseTo(3 + 6 * tan30, 9)
    const edges = roofEdges(s)
    expect(edges.map(e => e.kind).sort()).toEqual(['eave', 'top', 'verge', 'verge'])
    const left = roofSolid(body({ shape: 'shed', lowSide: 'left' }))
    expect(solidSurfaceZ(left, [5, 6])).toBeCloseTo(3, 9)
  })
  test('hip on a rectangle: two trapezoids, two triangles, a ridge as long as the difference of the sides', () => {
    const s = roofSolid(body({ shape: 'hip' }))
    const faces = roofFaces(s)
    expect(faces.map(f => f.polygon.length).sort()).toEqual([3, 3, 4, 4])
    expect(faces.reduce((t, f) => t + area(f.polygon), 0)).toBeCloseTo(area(roofExtent(s)), 9)
    const edges = roofEdges(s)
    expect(edges.filter(e => e.kind === 'eave')).toHaveLength(4)
    expect(edges.filter(e => e.kind === 'verge')).toHaveLength(0)
    const ridge = edges.filter(e => e.kind === 'ridge')
    expect(ridge).toHaveLength(1)
    expect(Math.hypot(ridge[0].b[0] - ridge[0].a[0], ridge[0].b[1] - ridge[0].a[1])).toBeCloseTo(4, 9)
    // every face slopes up from its own eave
    for (const f of faces) for (const p of f.polygon) expect(planeZ(s.planes[f.plane], p)).toBeLessThanOrEqual(s.ridge + 1e-9)
  })
  test('flat: one level face with eaves all round and a level ceiling', () => {
    const s = roofSolid(body({ shape: 'flat', pitchDeg: 0 }))
    const faces = roofFaces(s)
    expect(faces).toHaveLength(1)
    expect(s.ridge).toBeCloseTo(3, 9)
    expect(roofEdges(s).map(e => e.kind)).toEqual(['eave', 'eave', 'eave', 'eave'])
    const ceilings = ceilingFaces(s)
    expect(ceilings).toHaveLength(1)
    expect(ceilingFaceZ(s, ceilings[0], [5, 3])).toBeCloseTo(2.6, 9)
  })
  test('the soffit never sits above the lowest edge of the roof', () => {
    const s = roofSolid(body({ pitchDeg: 45, overhang: { eave: 0.6, gable: 0 }, soffitZ: 2.9 }))
    expect(s.soffit).toBeLessThan(3 - 0.6)
  })
})
