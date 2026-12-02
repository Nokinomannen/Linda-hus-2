// Holes in the ground: under a basement the lawn, the far ground, the paths and every other ground
// layer are cut away, so the basement's rooms are not sliced by them; and while the basement is
// the floor looked into, the ground is dug out a little wider (an excavation with sloping sides),
// so it does not stand in front of the rooms.
import * as THREE from 'three'
import { cutHole, cutTriangle, offsetOutline, type CutHole, type Tri } from '../core/geometry/polygonCut'
import type { P2 } from './building'

/** How far out from the basement's outline the excavation reaches at the top, and at its foot. */
export const PIT_TOP = 1.6, PIT_FOOT = 0.3

/** The openings in the ground for a set of basement outlines: the outlines, or the excavation round them. */
export function groundOpenings(holes: P2[][], dug: boolean): P2[][] {
  return dug ? holes.map(h => offsetOutline(h, PIT_TOP)) : holes
}

const prepared = new WeakMap<P2[][], CutHole[]>()

/**
 * The geometry less what lies over the openings (plan polygons; plan y is -z). Every attribute is
 * interpolated on the cut triangles, so heights, colours and texture coordinates stay as they were.
 * Returns the same geometry when nothing of it lies over an opening.
 */
export function cutGround(g: THREE.BufferGeometry, openings: P2[][]): THREE.BufferGeometry {
  if (!openings.length) return g
  let holes = prepared.get(openings)
  if (!holes) prepared.set(openings, (holes = openings.map(cutHole)))
  g.computeBoundingBox()
  const bb = g.boundingBox!
  if (!holes.some(h => bb.max.x > h.box.x0 && bb.min.x < h.box.x1 && -bb.min.z > h.box.y0 && -bb.max.z < h.box.y1)) return g
  const src = g.index ? g.toNonIndexed() : g
  const names = Object.keys(src.attributes)
  const attrs = names.map(n => src.attributes[n] as THREE.BufferAttribute)
  const out: number[][] = names.map(() => [])
  const pos = src.attributes.position as THREE.BufferAttribute
  let changed = false
  const copy = (i: number) => attrs.forEach((a, k) => { for (let c = 0; c < a.itemSize; c++) out[k].push(a.array[i * a.itemSize + c]) })
  for (let i = 0; i + 2 < pos.count; i += 3) {
    const tri: Tri = [[pos.getX(i), -pos.getZ(i)], [pos.getX(i + 1), -pos.getZ(i + 1)], [pos.getX(i + 2), -pos.getZ(i + 2)]]
    // the pieces lap a few millimetres, so no hairline shows between them
    const pieces = cutTriangle(tri, holes, 0.003)
    if (pieces.length === 1 && pieces[0] === tri) { copy(i); copy(i + 1); copy(i + 2); continue }
    changed = true
    const [A, B, C] = tri
    const den = (B[1] - C[1]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[1] - C[1])
    if (Math.abs(den) < 1e-12) continue
    const put = (p: P2) => {
      const wa = ((B[1] - C[1]) * (p[0] - C[0]) + (C[0] - B[0]) * (p[1] - C[1])) / den
      const wb = ((C[1] - A[1]) * (p[0] - C[0]) + (A[0] - C[0]) * (p[1] - C[1])) / den
      const wc = 1 - wa - wb
      attrs.forEach((a, k) => { for (let c = 0; c < a.itemSize; c++) out[k].push(a.array[i * a.itemSize + c] * wa + a.array[(i + 1) * a.itemSize + c] * wb + a.array[(i + 2) * a.itemSize + c] * wc) })
    }
    for (const piece of pieces) for (let k = 1; k + 1 < piece.length; k++) { put(piece[0]); put(piece[k]); put(piece[k + 1]) }
  }
  if (src !== g && !changed) { src.dispose(); return g }
  const r = new THREE.BufferGeometry()
  names.forEach((n, k) => r.setAttribute(n, new THREE.BufferAttribute(new Float32Array(out[k]), attrs[k].itemSize, attrs[k].normalized)))
  if (src !== g) src.dispose()
  return r
}

/**
 * The excavation round one basement outline: a level foot just outside the walls at `bottom`, and
 * sides sloping up from there to the ground at `ground`. Faces up; UVs in plan metres.
 */
export function pitGeometry(outline: P2[], ground: number, bottom: number): THREE.BufferGeometry {
  const foot = offsetOutline(outline, PIT_FOOT), top = offsetOutline(outline, PIT_TOP)
  const pos: number[] = []
  const quad = (a: P2, b: P2, c: P2, d: P2, ya: number, yc: number) => {
    // a, b on the inner ring, c, d on the outer
    for (const [p, y] of [[a, ya], [b, ya], [c, yc], [a, ya], [c, yc], [d, yc]] as [P2, number][]) pos.push(p[0], y, -p[1])
  }
  const n = outline.length
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    quad(outline[i], outline[j], foot[j], foot[i], bottom, bottom)
    quad(foot[i], foot[j], top[j], top[i], bottom, ground)
  }
  // every triangle wound to face up
  for (let i = 0; i + 8 < pos.length; i += 9) {
    const ny = (pos[i + 5] - pos[i + 2]) * (pos[i + 6] - pos[i]) - (pos[i + 3] - pos[i]) * (pos[i + 8] - pos[i + 2])
    if (ny < 0) for (let k = 0; k < 3; k++) [pos[i + 3 + k], pos[i + 6 + k]] = [pos[i + 6 + k], pos[i + 3 + k]]
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.computeVertexNormals()
  const uv = new Float32Array((pos.length / 3) * 2)
  for (let i = 0; i < pos.length / 3; i++) { uv[i * 2] = pos[i * 3]; uv[i * 2 + 1] = pos[i * 3 + 2] }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  return g
}
