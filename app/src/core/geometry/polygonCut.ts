// Cutting holes in flat triangle meshes: the ground under a basement, an excavation round it.
// Pure functions on plan polygons; engine/groundCut.ts applies them to three.js geometries.
import type { P2 } from './geometry'
import { subtractConvex } from './roofSolid'

export type Tri = [P2, P2, P2]

const cross = (o: P2, a: P2, b: P2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

function signedArea(poly: P2[]) {
  let s = 0
  for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; s += a[0] * b[1] - b[0] * a[1] }
  return s / 2
}

const inTri = (p: P2, a: P2, b: P2, c: P2) => cross(a, b, p) >= -1e-12 && cross(b, c, p) >= -1e-12 && cross(c, a, p) >= -1e-12

/** A simple polygon (either winding, no holes) as counter-clockwise triangles, by ear clipping. */
export function triangulate(poly: P2[]): Tri[] {
  const pts = poly.filter((p, i) => { const q = poly[(i + 1) % poly.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-9 })
  if (pts.length < 3) return []
  if (signedArea(pts) < 0) pts.reverse()
  const idx = pts.map((_, i) => i)
  const out: Tri[] = []
  let guard = pts.length * pts.length
  while (idx.length > 3 && guard-- > 0) {
    let cut = false
    for (let k = 0; k < idx.length; k++) {
      const i0 = idx[(k + idx.length - 1) % idx.length], i1 = idx[k], i2 = idx[(k + 1) % idx.length]
      const a = pts[i0], b = pts[i1], c = pts[i2]
      // a convex corner with no other vertex inside it is an ear
      if (cross(a, b, c) <= 1e-12) continue
      if (idx.some(j => j !== i0 && j !== i1 && j !== i2 && inTri(pts[j], a, b, c))) continue
      out.push([a, b, c])
      idx.splice(k, 1)
      cut = true
      break
    }
    // a degenerate outline (collinear points): drop one and go on
    if (!cut) idx.splice(0, 1)
  }
  if (idx.length === 3) out.push([pts[idx[0]], pts[idx[1]], pts[idx[2]]])
  return out
}

export const bboxOfPoints = (pts: P2[]) => {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
  for (const p of pts) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1] }
  return { x0, x1, y0, y1 }
}

/** A hole made ready for cutting: its triangles and its bounding box. */
export interface CutHole { tris: Tri[]; box: { x0: number; x1: number; y0: number; y1: number } }
export const cutHole = (poly: P2[]): CutHole => ({ tris: triangulate(poly), box: bboxOfPoints(poly) })

/**
 * What is left of a triangle outside the holes, as convex polygons that keep the triangle's
 * winding. A triangle that touches no hole comes back as itself (the same array), so the caller
 * can tell that nothing was cut. `overlap`: see subtractConvex.
 */
export function cutTriangle(tri: Tri, holes: CutHole[], overlap = 0): P2[][] {
  const box = bboxOfPoints(tri)
  let pieces: P2[][] | null = null
  for (const h of holes) {
    if (box.x1 <= h.box.x0 || box.x0 >= h.box.x1 || box.y1 <= h.box.y0 || box.y0 >= h.box.y1) continue
    for (const t of h.tris) pieces = (pieces ?? [tri as P2[]]).flatMap(p => subtractConvex(p, t, overlap))
  }
  return pieces ?? [tri]
}

/** A simple polygon's outline pushed out by d (in by a negative d), with mitred corners. */
export function offsetOutline(poly: P2[], d: number): P2[] {
  const s = signedArea(poly) > 0 ? 1 : -1
  // outward is to the right of each edge on a counter-clockwise outline
  const out = (a: P2, b: P2): P2 => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(s * (b[1] - a[1])) / l, (-s * (b[0] - a[0])) / l] }
  return poly.map((p, i) => {
    const n1 = out(poly[(i + poly.length - 1) % poly.length], p), n2 = out(p, poly[(i + 1) % poly.length])
    const k = d / Math.max(0.2, 1 + n1[0] * n2[0] + n1[1] * n2[1])
    return [p[0] + (n1[0] + n2[0]) * k, p[1] + (n1[1] + n2[1]) * k]
  })
}
