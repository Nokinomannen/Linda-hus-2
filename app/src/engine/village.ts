// Geometry for a whole village round the site (engine/Village.tsx), built in bulk: every building's
// walls and roof go into a few shared buffers (one per material and chunk), not one mesh each, so a
// town of a thousand houses costs a handful of draw calls. No React; three.js only for the
// triangulation. Shapes, window patterns, colours, boats and trees are illustration; footprints,
// heights and positions come from the project's Settlement.
import * as THREE from 'three'
import { noise } from './noise'

export type P2 = [number, number]
/** The ground height at a plan point. */
export type HeightAt = (p: P2) => number

/** Growing vertex buffers: positions (three.js frame), colours and, for walls, metre UVs. */
export class Buf {
  pos: number[] = []
  col: number[] = []
  uv: number[] = []
  /** a triangle from plan-frame points (x, y, z up) with one colour */
  tri(a: number[], b: number[], c: number[], col: THREE.Color, uv?: number[]) {
    for (const p of [a, b, c]) { this.pos.push(p[0], p[2], -p[1]); this.col.push(col.r, col.g, col.b) }
    if (uv) this.uv.push(...uv)
  }
  get count() { return this.pos.length / 3 }
  geometry(withUv = false): THREE.BufferGeometry | null {
    if (!this.pos.length) return null
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3))
    if (withUv && this.uv.length === (this.pos.length / 3) * 2) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    g.computeVertexNormals()
    g.computeBoundingSphere()
    return g
  }
}

export const signedArea = (poly: P2[]) => {
  let a = 0
  for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; a += p[0] * q[1] - q[0] * p[1] }
  return a / 2
}

/** The polygon without a repeated closing point and counter-clockwise. */
export function cleanPolygon(poly: P2[]): P2[] {
  let p = poly.length > 1 && poly[0][0] === poly[poly.length - 1][0] && poly[0][1] === poly[poly.length - 1][1] ? poly.slice(0, -1) : poly.slice()
  p = p.filter((q, i) => { const r = p[(i + 1) % p.length]; return Math.hypot(r[0] - q[0], r[1] - q[1]) > 0.05 })
  return signedArea(p) < 0 ? p.reverse() : p
}

/** The direction (radians) of the minimum-area rectangle's longer side. */
export function mainAxis(poly: P2[]): number {
  let best = Infinity, ang = 0
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length]
    const L = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (L < 0.3) continue
    const t = Math.atan2(b[1] - a[1], b[0] - a[0]), c = Math.cos(t), s = Math.sin(t)
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity
    for (const p of poly) { const u = p[0] * c + p[1] * s, v = -p[0] * s + p[1] * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v) }
    const area = (u1 - u0) * (v1 - v0)
    if (area < best - 1e-6) { best = area; ang = u1 - u0 >= v1 - v0 ? t : t + Math.PI / 2 }
  }
  return ang
}

/** The polygon's outline pushed out by d (mitred, the mitre capped at sharp corners). */
export function grow(poly: P2[], d: number): P2[] {
  const n = poly.length
  return poly.map((p, i) => {
    const a = poly[(i + n - 1) % n], b = poly[(i + 1) % n]
    const e1 = norm([p[0] - a[0], p[1] - a[1]]), e2 = norm([b[0] - p[0], b[1] - p[1]])
    // outward normals of a counter-clockwise outline are to the right
    const n1: P2 = [e1[1], -e1[0]], n2: P2 = [e2[1], -e2[0]]
    const k = d / Math.max(0.35, 1 + n1[0] * n2[0] + n1[1] * n2[1])
    return [p[0] + (n1[0] + n2[0]) * k, p[1] + (n1[1] + n2[1]) * k]
  })
}
const norm = (v: P2): P2 => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l] }

/** Sutherland-Hodgman: the part of a polygon where a*x + b*y + c >= 0. */
export function clipHalf(poly: P2[], a: number, b: number, c: number): P2[] {
  const out: P2[] = []
  const f = (p: P2) => a * p[0] + b * p[1] + c
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], fp = f(p), fq = f(q)
    if (fp >= 0) out.push(p)
    if ((fp >= 0) !== (fq >= 0)) { const t = fp / (fp - fq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]) }
  }
  return out
}

/** A roof plane over part of a footprint: the half-planes that bound it (in the roof's own u, v frame) and its height there. */
interface Facet { half: [number, number, number][]; z: (u: number, v: number) => number }

export interface RoofSpec {
  shape: 'hip' | 'gable' | 'flat' | 'round'
  /** radians, the ridge direction; default the footprint's main axis */
  axis?: number
  pitchDeg?: number
  overhang?: number
}

/**
 * A building as triangles: walls from `base` (a little under it, so a slope never shows a gap)
 * up to the underside of the roof, and the roof itself with its overhang. Works for any simple
 * footprint: the roof planes of the footprint's minimum-area rectangle, clipped to the footprint.
 */
export function building(walls: Buf, roofs: Buf, footprint: P2[], base: number, height: number, roof: RoofSpec, facade: THREE.Color, roofCol: THREE.Color, opts: { windows?: boolean; sink?: number } = {}) {
  const poly = cleanPolygon(footprint)
  if (poly.length < 3 || height <= 0.5) return
  const ang = roof.axis ?? mainAxis(poly)
  const ca = Math.cos(ang), sa = Math.sin(ang)
  const toU = (p: P2) => p[0] * ca + p[1] * sa, toV = (p: P2) => -p[0] * sa + p[1] * ca
  const loc = poly.map(p => [toU(p), toV(p)] as P2)
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity
  for (const [u, v] of loc) { u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v) }
  const halfW = (v1 - v0) / 2, vm = (v0 + v1) / 2, um = (u0 + u1) / 2
  const shape = roof.shape
  const t = Math.tan(((roof.pitchDeg ?? (shape === 'round' ? 30 : 20)) * Math.PI) / 180)
  let rise = shape === 'flat' ? 0 : shape === 'round' ? halfW * 0.6 : halfW * t
  rise = Math.min(rise, Math.max(0, height - 2.5), height * 0.45)
  const eave = height - rise
  const k = halfW > 0 ? rise / halfW : 0
  // the roof planes in the (u, v) frame
  const facets: Facet[] = []
  if (shape === 'flat' || rise < 0.05) facets.push({ half: [], z: () => height })
  else if (shape === 'gable') {
    facets.push({ half: [[0, -1, vm]], z: (_u, v) => eave + k * (v - v0) })
    facets.push({ half: [[0, 1, -vm]], z: (_u, v) => eave + k * (v1 - v) })
  } else if (shape === 'hip') {
    // each plane rises from its own eave; the end planes from the short sides
    facets.push({ half: [[0, -1, vm], [1, -1, -u0 + v0], [-1, -1, u1 + v0]], z: (_u, v) => eave + k * (v - v0) })
    facets.push({ half: [[0, 1, -vm], [1, 1, -u0 - v1], [-1, 1, u1 - v1]], z: (_u, v) => eave + k * (v1 - v) })
    facets.push({ half: [[-1, 1, u0 - v0], [-1, -1, u0 + v1], [-1, 0, um]], z: u => eave + k * (u - u0) })
    facets.push({ half: [[1, 1, -u1 - v0], [1, -1, -u1 + v1], [1, 0, -um]], z: u => eave + k * (u1 - u) })
  } else {
    // a barrel vault across v: eight planar strips under a circular-ish arc
    const N = 8
    const arc = (v: number) => { const x = Math.min(1, Math.abs((v - vm) / (halfW || 1))); return eave + rise * Math.sqrt(Math.max(0, 1 - x * x)) }
    for (let i = 0; i < N; i++) {
      const a = v0 + ((v1 - v0) * i) / N, b = v0 + ((v1 - v0) * (i + 1)) / N
      const za = arc(a), zb = arc(b), s = (zb - za) / (b - a || 1)
      const lo = i === 0 ? -1e6 : a, hi = i === N - 1 ? 1e6 : b
      facets.push({ half: [[0, 1, -lo], [0, -1, hi]], z: (_u, v) => za + s * (v - a) })
    }
  }
  const zAt = (u: number, v: number) => {
    // the roof is the lowest plane whose region holds the point (exact on region borders)
    for (const f of facets) if (f.half.every(([a, b, c]) => a * u + b * v + c >= -1e-6)) return f.z(u, v)
    return facets.length ? Math.min(...facets.map(f => f.z(u, v))) : height
  }

  // ---- walls: every edge split where it crosses a border between roof planes
  const lines = facets.flatMap(f => f.half)
  const bottom = base - (opts.sink ?? 0.6)
  let run = 0
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], la = loc[i], lb = loc[(i + 1) % poly.length]
    const L = Math.hypot(b[0] - a[0], b[1] - a[1])
    const ts = [0, 1]
    for (const [p, q, c] of lines) {
      const fa = p * la[0] + q * la[1] + c, fb = p * lb[0] + q * lb[1] + c
      if ((fa > 0) !== (fb > 0) && Math.abs(fa - fb) > 1e-9) ts.push(fa / (fa - fb))
    }
    ts.sort((x, y) => x - y)
    for (let j = 0; j + 1 < ts.length; j++) {
      const s0 = ts[j], s1 = ts[j + 1]
      if (s1 - s0 < 1e-4) continue
      const P0: P2 = [a[0] + (b[0] - a[0]) * s0, a[1] + (b[1] - a[1]) * s0], P1: P2 = [a[0] + (b[0] - a[0]) * s1, a[1] + (b[1] - a[1]) * s1]
      const z0 = base + zAt(toU(P0), toV(P0)) - 0.03, z1 = base + zAt(toU(P1), toV(P1)) - 0.03
      const r0 = run + L * s0, r1 = run + L * s1
      // counter-clockwise outline: the outside is to the right of a -> b
      const A = [P0[0], P0[1], bottom], B = [P1[0], P1[1], bottom], C = [P1[0], P1[1], z1], D = [P0[0], P0[1], z0]
      const vb = bottom - base, uvA = [r0, vb], uvB = [r1, vb], uvC = [r1, z1 - base], uvD = [r0, z0 - base]
      walls.tri(A, B, C, facade, [...uvA, ...uvB, ...uvC])
      walls.tri(A, C, D, facade, [...uvA, ...uvC, ...uvD])
    }
    run += L
  }

  // ---- roof: the grown footprint clipped to each plane's region, triangulated
  const ov = roof.overhang ?? (shape === 'flat' ? 0.15 : 0.45)
  const outline = grow(poly, ov).map(p => [toU(p), toV(p)] as P2)
  const toPlan = (u: number, v: number): P2 => [u * ca - v * sa, u * sa + v * ca]
  for (const f of facets) {
    let piece = outline
    for (const [a, b, c] of f.half) { piece = clipHalf(piece, a, b, c); if (piece.length < 3) break }
    if (piece.length < 3 || Math.abs(signedArea(piece)) < 0.01) continue
    const tris = THREE.ShapeUtils.triangulateShape(piece.map(p => new THREE.Vector2(p[0], p[1])), [])
    for (const [i, j, l] of tris) {
      const pt = (q: P2) => { const w = toPlan(q[0], q[1]); return [w[0], w[1], base + f.z(q[0], q[1])] }
      let A = piece[i], B = piece[j], C = piece[l]
      // facing up: counter-clockwise in plan (the u, v frame is a rotation, so it keeps the winding)
      if ((B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]) < 0) [B, C] = [C, B]
      roofs.tri(pt(A), pt(B), pt(C), roofCol)
    }
  }
  // flat roofs get a low parapet edge so they read as roofs, not lids
  if (shape === 'flat' || rise < 0.05) {
    const g = grow(poly, ov)
    for (let i = 0; i < g.length; i++) {
      const a = g[i], b = g[(i + 1) % g.length], zt = base + height + 0.25, zb = base + height - 0.1
      roofs.tri([a[0], a[1], zb], [b[0], b[1], zb], [b[0], b[1], zt], facade)
      roofs.tri([a[0], a[1], zb], [b[0], b[1], zt], [a[0], a[1], zt], facade)
    }
  }
}

// ---------- piers, cranes, lamps: one buffer of boxes and slabs ----------

/** A level slab over a polygon from z0 to z1, with sides. */
export function slab(buf: Buf, poly: P2[], z0: number, z1: number, col: THREE.Color, side?: THREE.Color) {
  const p = cleanPolygon(poly)
  if (p.length < 3) return
  const tris = THREE.ShapeUtils.triangulateShape(p.map(q => new THREE.Vector2(q[0], q[1])), [])
  for (const [i, j, k] of tris) buf.tri([p[i][0], p[i][1], z1], [p[j][0], p[j][1], z1], [p[k][0], p[k][1], z1], col)
  const sc = side ?? col
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length]
    buf.tri([a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], sc)
    buf.tri([a[0], a[1], z0], [b[0], b[1], z1], [a[0], a[1], z1], sc)
  }
}

/** A box: centre in plan, turned by ang (radians), from z0 to z1. */
export function box(buf: Buf, c: P2, ang: number, len: number, wid: number, z0: number, z1: number, col: THREE.Color) {
  const ca = Math.cos(ang), sa = Math.sin(ang), hl = len / 2, hw = wid / 2
  const corner = (u: number, v: number): P2 => [c[0] + u * ca - v * sa, c[1] + u * sa + v * ca]
  slab(buf, [corner(-hl, -hw), corner(hl, -hw), corner(hl, hw), corner(-hl, hw)], z0, z1, col)
}

/** A gantry crane (travel lift): four legs, two long top beams, cross beams at both ends. */
export function gantry(buf: Buf, at: P2, ang: number, span: number, length: number, height: number, base: number, col: THREE.Color) {
  const ca = Math.cos(ang), sa = Math.sin(ang)
  const pt = (u: number, v: number): P2 => [at[0] + u * ca - v * sa, at[1] + u * sa + v * ca]
  const hl = length / 2, hs = span / 2, legW = 0.45, beam = 0.7
  for (const u of [-hl, hl]) for (const v of [-hs, hs]) box(buf, pt(u, v), ang, legW, legW, base, base + height, col)
  for (const v of [-hs, hs]) box(buf, pt(0, v), ang, length + legW, legW + 0.1, base + height - beam, base + height, col)
  for (const u of [-hl, hl]) box(buf, pt(u, 0), ang + Math.PI / 2, span + legW, legW, base + height - beam * 0.8, base + height, col)
  // wheels and the bottom frame
  for (const v of [-hs, hs]) box(buf, pt(0, v), ang, length + 0.6, 0.35, base, base + 0.5, col)
}

/** A street lamp: a thin post and a lantern. */
export function lamp(buf: Buf, at: P2, base: number, h: number, post: THREE.Color, glass: THREE.Color) {
  box(buf, at, 0.6, 0.12, 0.12, base, base + h - 0.5, post)
  box(buf, at, 0.6, 0.38, 0.38, base + h - 0.55, base + h - 0.05, glass)
  box(buf, at, 0.6, 0.5, 0.5, base + h - 0.08, base + h + 0.02, post)
}

// ---------- boats ----------

/** A boat hull of length 1 along +x (bow at +x), beam 0.36, from the waterline down 0.05 to the gunwale up 0.1. */
export function hullGeometry(): THREE.BufferGeometry {
  const sections = [-0.5, -0.35, -0.1, 0.15, 0.32, 0.45, 0.5]
  const widths = [0.15, 0.17, 0.18, 0.17, 0.12, 0.05, 0.0]
  const rise = [0.1, 0.1, 0.1, 0.11, 0.12, 0.13, 0.14]
  const pos: number[] = []
  const quad = (a: number[], b: number[], c: number[], d: number[]) => pos.push(...a, ...b, ...c, ...a, ...c, ...d)
  for (let i = 0; i + 1 < sections.length; i++) {
    const x0 = sections[i], x1 = sections[i + 1], w0 = widths[i], w1 = widths[i + 1], h0 = rise[i], h1 = rise[i + 1]
    for (const s of [1, -1]) {
      // the side: gunwale to chine to keel
      const g0 = [x0, h0, s * w0], g1 = [x1, h1, s * w1], c0 = [x0, 0.0, s * w0 * 0.85], c1 = [x1, 0.0, s * w1 * 0.85], k0 = [x0, -0.05, 0], k1 = [x1, -0.05, 0]
      if (s > 0) { quad(c0, c1, g1, g0); quad(k0, k1, c1, c0) } else { quad(g0, g1, c1, c0); quad(c0, c1, k1, k0) }
    }
    // the deck
    quad([x0, h0, w0], [x1, h1, w1], [x1, h1, -w1], [x0, h0, -w0])
  }
  // the transom
  quad([-0.5, 0.1, -0.15], [-0.5, 0.0, -0.1275], [-0.5, 0.0, 0.1275], [-0.5, 0.1, 0.15])
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  // the deck faces were wound one way, the sides the other: make every face point outwards
  const p = g.attributes.position
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), m = new THREE.Vector3()
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2)
    n.crossVectors(b.clone().sub(a), c.clone().sub(a))
    m.copy(a).add(b).add(c).divideScalar(3)
    const out = new THREE.Vector3(0, m.y - 0.04, m.z)
    if (n.dot(out) < 0) { p.setXYZ(i + 1, c.x, c.y, c.z); p.setXYZ(i + 2, b.x, b.y, b.z) }
  }
  g.computeVertexNormals()
  return g
}

// ---------- the ground's colour by land use ----------

/** Colour factors over the meadow texture for each kind of land (illustration, tuned to the photos). */
export const AREA_TINT: Record<string, [number, number, number]> = {
  // the meadow texture is a saturated green; the hills in the photos are a grey olive green, so the
  // factors lift red and blue more than green (they are squared, see tintGround)
  residential: [1.35, 1.12, 1.85],
  wood: [0.95, 0.88, 1.3],
  scrub: [1.15, 1.0, 1.6],
  orchard: [1.3, 1.08, 1.9],
  olive: [1.3, 1.08, 1.9],
  vineyard: [1.4, 1.2, 1.7],
  farmland: [1.4, 1.2, 1.7],
  grass: [1.05, 1.02, 1.3],
  park: [1.05, 1.02, 1.3],
  beach: [2.0, 1.6, 2.8],
  paved: [1.55, 1.25, 2.5],
  reeds: [1.1, 1.0, 1.4],
}

/** A coarse bucket index over polygons, for "which area is this point in". */
export function areaIndex<T extends { polygon: P2[] }>(areas: T[], cell = 50) {
  const buckets = new Map<string, number[]>()
  const boxes = areas.map(a => {
    const xs = a.polygon.map(p => p[0]), ys = a.polygon.map(p => p[1])
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
  })
  boxes.forEach((b, i) => {
    for (let x = Math.floor(b[0] / cell); x <= Math.floor(b[2] / cell); x++) for (let y = Math.floor(b[1] / cell); y <= Math.floor(b[3] / cell); y++) {
      const k = `${x},${y}`, l = buckets.get(k)
      if (l) l.push(i); else buckets.set(k, [i])
    }
  })
  /** the last area that holds the point (later areas lie on top), or -1 */
  return (p: P2) => {
    const l = buckets.get(`${Math.floor(p[0] / cell)},${Math.floor(p[1] / cell)}`)
    if (!l) return -1
    for (let n = l.length - 1; n >= 0; n--) {
      const i = l[n], b = boxes[i]
      if (p[0] < b[0] || p[0] > b[2] || p[1] < b[1] || p[1] > b[3]) continue
      if (inside(p, areas[i].polygon)) return i
    }
    return -1
  }
}

export function inside(p: P2, poly: P2[]): boolean {
  let c = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j]
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c
  }
  return c
}

/**
 * Tint a ground geometry (three.js frame, with a colour attribute) by the land use under each
 * vertex. `fade` darkens what lies beyond the areas into the far view's wooded hills.
 */
export function tintGround(g: THREE.BufferGeometry, areas: { kind: string; polygon: P2[] }[]) {
  const col = g.attributes.color as THREE.BufferAttribute | undefined, pos = g.attributes.position
  if (!col) return
  const at = areaIndex(areas)
  const wood = AREA_TINT.wood, olive = AREA_TINT.olive
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = -pos.getZ(i)
    const k = at([x, y])
    let f = k >= 0 ? AREA_TINT[areas[k].kind] ?? [1, 1, 1] : null
    if (!f) {
      // land no area names: patches of wood and olive grove, as on the hills round the lake
      const n = THREE.MathUtils.smoothstep(noise(x / 160, y / 160, 3) + 0.25 * noise(x / 40, y / 40, 8), -0.2, 0.35)
      f = [olive[0] + (wood[0] - olive[0]) * n, olive[1] + (wood[1] - olive[1]) * n, olive[2] + (wood[2] - olive[2]) * n]
    }
    // vertex colours act on linear values: squared, the factors darken about as much as they say on screen
    col.setXYZ(i, col.getX(i) * f[0] * f[0], col.getY(i) * f[1] * f[1], col.getZ(i) * f[2] * f[2])
  }
  col.needsUpdate = true
}
