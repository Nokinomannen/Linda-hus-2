// A roof body as a convex solid: what lies under all of its planes, over a rectangle in plan.
// From this come the faces to draw (outside and inside), the edges that take fascia and barge
// boards, and the ceiling height indoors. Pure functions: no three.js.
//
// Gable in either direction, shed, hip on a rectangle, flat and mansard are the same code with a
// different list of planes (core/model/roof.ts roofPlanes). An L-shaped house is two bodies that
// overlap, and a dormer is a small body that crosses the main one: the higher surface wins. Given
// the other bodies of the roof, the faces, ceilings and edges of a body are trimmed to where it is
// the one on top, so valleys are real valleys and nothing is drawn through anything else.
import { planeZ, roofAxes, roofPlanes, type RoofPlane } from '../model/roof'
import type { RoofBody } from '../model/types'
import type { P2 } from './geometry'

export interface RoofSolid {
  id: string
  shape: RoofBody['shape']
  /** the rectangle the body covers at the facade line: one corner, unit vectors along the ridge (r) and across it (v), and its size along each */
  origin: P2
  r: P2
  v: P2
  length: number
  width: number
  /** the outer surface is the lowest of these */
  planes: RoofPlane[]
  /** height where the outer surface meets the facade line */
  eaveHeight: number
  /** the highest point */
  ridge: number
  /** vertical distance from the outer surface to the ceiling inside */
  thickness: number
  /** how far the roof reaches past the facade: at the sides that have an eave, and at gable ends */
  overhang: { eave: number; gable: number }
  /** the flat underside of the eaves, above ground */
  soffit: number
  /** a flat ceiling under the ridge, above ground; absent: the ceiling follows the slope */
  ceilingCap?: number
  /** open eaves with the rafters showing (RoofBody.eaves); absent: boxed eaves */
  rafters?: { color: string; spacing: number }
}

const dot = (a: P2, b: P2) => a[0] * b[0] + a[1] * b[1]

/** The solid of a roof body whose outline is already in the coordinates wanted. */
export function roofSolid(body: RoofBody): RoofSolid {
  const ax = roofAxes(body)
  const planes = roofPlanes(body)
  const length = ax.rMax - ax.rMin, width = ax.vMax - ax.vMin
  const origin = ax.at(ax.rMin, ax.vMin)
  // the highest point is at a corner or the middle of the rectangle
  let ridge = -Infinity
  for (const [pr, pv] of [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0.5], [0.5, 0], [0.5, 1], [0, 0.5], [1, 0.5]]) {
    const p = ax.at(ax.rMin + pr * length, ax.vMin + pv * width)
    ridge = Math.max(ridge, Math.min(...planes.map(pl => planeZ(pl, p))))
  }
  return {
    id: body.id, shape: body.shape, origin, r: ax.r, v: ax.v, length, width, planes,
    eaveHeight: body.eaveHeight, ridge, thickness: body.thickness,
    overhang: { eave: Math.max(0, body.overhang.eave), gable: Math.max(0, body.overhang.gable) },
    // the soffit never sits above the roof's lowest edge
    soffit: Math.min(body.soffitZ ?? body.eaveHeight - body.thickness, body.eaveHeight - Math.max(0, body.overhang.eave) * (body.shape === 'flat' ? 0 : Math.tan((body.pitchDeg * Math.PI) / 180)) - 0.02),
    ...(body.ceilingCapZ != null ? { ceilingCap: body.ceilingCapZ } : {}),
    ...(body.eaves?.style === 'rafters' ? { rafters: { color: body.eaves.color ?? '#7a4a33', spacing: body.eaves.spacing && body.eaves.spacing > 0.2 ? body.eaves.spacing : 0.6 } } : {}),
  }
}

/** Height of the outer surface over a plan point, wherever the point is. */
export function solidSurfaceZ(s: RoofSolid, p: P2): number {
  let z = Infinity
  for (const pl of s.planes) z = Math.min(z, planeZ(pl, p))
  return z
}

/** Whether the plan point is over the body's rectangle at the facade line. */
export function solidCovers(s: RoofSolid, p: P2, slack = 1e-6): boolean {
  const d: P2 = [p[0] - s.origin[0], p[1] - s.origin[1]]
  const pr = dot(d, s.r), pv = dot(d, s.v)
  return pr >= -slack && pr <= s.length + slack && pv >= -slack && pv <= s.width + slack
}

/** Height of the ceiling surface the roof gives indoors over a plan point. */
export const solidCeilingZ = (s: RoofSolid, p: P2) => Math.min(solidSurfaceZ(s, p) - s.thickness, s.ceilingCap ?? Infinity)

/** Sutherland-Hodgman: the part of a convex polygon where a·x + b·y + c >= 0. */
export function clipHalfPlane(poly: P2[], a: number, b: number, c: number): P2[] {
  if (Math.abs(a) < 1e-12 && Math.abs(b) < 1e-12) return c >= -1e-12 ? poly : []
  const out: P2[] = []
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length]
    const dp = a * p[0] + b * p[1] + c, dq = a * q[0] + b * q[1] + c
    if (dp >= 0) out.push(p)
    if ((dp > 0 && dq < 0) || (dp < 0 && dq > 0)) {
      const t = dp / (dp - dq)
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t])
    }
  }
  // drop repeated points
  return out.filter((p, i) => { const q = out[(i + 1) % out.length]; return out.length < 2 || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-9 })
}

/** z = k[0]·x + k[1]·y + k[2] for a plane. */
function coeffs(pl: RoofPlane): [number, number, number] {
  return [pl.up[0] * pl.slope, pl.up[1] * pl.slope, pl.z0 - dot(pl.origin, pl.up) * pl.slope]
}

/** The rectangle the roof covers in plan: the body's rectangle grown by its overhangs. */
export function roofExtent(s: RoofSolid): P2[] {
  // every side of a hip or a flat roof has an eave; a gable or shed roof has gable ends along its ridge direction
  const allEaves = s.shape === 'flat' || s.planes.some(pl => Math.abs(dot(pl.up, s.r)) > 0.5)
  const gr = allEaves ? s.overhang.eave : s.overhang.gable
  const ge = s.overhang.eave
  const at = (pr: number, pv: number): P2 => [s.origin[0] + s.r[0] * pr + s.v[0] * pv, s.origin[1] + s.r[1] * pr + s.v[1] * pv]
  return [at(-gr, -ge), at(s.length + gr, -ge), at(s.length + gr, s.width + ge), at(-gr, s.width + ge)]
}

export interface RoofFace {
  /** index into the solid's planes */
  plane: number
  /** where this plane is the lowest, counter-clockwise or clockwise as the extent is */
  polygon: P2[]
}

/** z = k[0]·x + k[1]·y + k[2]: a plane, or a level surface when k[0] and k[1] are 0. */
type Coeffs = [number, number, number]

/**
 * Where another body lies over a surface of this roof: the convex plan region in which all of the
 * other body's planes (lowered by `drop`) are above the surface `f`. The region is the other
 * body's rectangle at the facade line (its eaves beyond the facade hide nothing: the roof under
 * them is still there), reaching `reach` past both ends along its ridge, so that an eave of this
 * roof stops at a dormer whose front stands on the facade. null when it hides nothing.
 */
function hiddenRegion(f: Coeffs, other: RoofSolid, drop: number, reach: number, cap?: number, lap = 0): P2[] | null {
  const at = (pr: number, pv: number): P2 => [other.origin[0] + other.r[0] * pr + other.v[0] * pv, other.origin[1] + other.r[1] * pr + other.v[1] * pv]
  let poly: P2[] = [at(-reach, 0), at(other.length + reach, 0), at(other.length + reach, other.width), at(-reach, other.width)]
  for (const pl of other.planes) {
    const k = coeffs(pl)
    const a = k[0] - f[0], b = k[1] - f[1], c = k[2] - drop - f[2]
    // the same plane hides nothing: both surfaces are drawn, as one
    if (Math.abs(a) < 1e-12 && Math.abs(b) < 1e-12) { if (c > 1e-9) continue; return null }
    // `lap`: the other body must be this much higher, so the two surfaces run a little way under each other at a valley
    poly = clipHalfPlane(poly, a, b, c - lap)
    if (poly.length < 3) return null
  }
  if (cap != null) {
    // under a flat ceiling the other body's ceiling is no higher than the cap
    if (Math.abs(f[0]) < 1e-12 && Math.abs(f[1]) < 1e-12) { if (cap - f[2] <= 1e-9) return null }
    else poly = clipHalfPlane(poly, -f[0], -f[1], cap - f[2])
  }
  return poly.length >= 3 && polyArea(poly) > 1e-6 ? poly : null
}

function polyArea(poly: P2[]) {
  let s = 0
  for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; s += a[0] * b[1] - b[0] * a[1] }
  return Math.abs(s) / 2
}

/**
 * A convex polygon less a convex region: the pieces of it outside the region, each convex. With
 * `overlap` the pieces reach that far into each other along the lines where they were cut apart
 * (never into the region): drawn as meshes, pieces that only touch show hairlines between them.
 */
export function subtractConvex(poly: P2[], region: P2[], overlap = 0): P2[][] {
  if (poly.length < 3) return []
  // the region's inside is to the left of its edges when it winds counter-clockwise
  let area = 0
  for (let i = 0; i < region.length; i++) { const a = region[i], b = region[(i + 1) % region.length]; area += a[0] * b[1] - b[0] * a[1] }
  const sign = area >= 0 ? 1 : -1
  const out: P2[][] = []
  let rest = poly
  for (let i = 0; i < region.length && rest.length >= 3; i++) {
    const p = region[i], q = region[(i + 1) % region.length]
    // inside the edge's half-plane: a·x + b·y + c >= 0
    const a = -(q[1] - p[1]) * sign, b = (q[0] - p[0]) * sign, c = -(a * p[0] + b * p[1])
    if (Math.abs(a) < 1e-12 && Math.abs(b) < 1e-12) continue
    const outside = clipHalfPlane(rest, -a, -b, -c)
    if (outside.length >= 3 && polyArea(outside) > 1e-7) out.push(outside)
    rest = clipHalfPlane(rest, a, b, c + overlap * Math.hypot(a, b))
  }
  return out
}

/** How far a roof reaches past its facade lines at most. */
const reachOf = (s: RoofSolid) => Math.max(s.overhang.eave, s.overhang.gable) + 0.05

/** For drawing: pieces of one face lap this far over each other (metres in plan), and two bodies run this far (metres of height) under each other at a valley. */
const PIECE_LAP = 0.003, VALLEY_LAP = 0.004

/** The pieces of a convex polygon that none of the regions cover. */
function lessRegions(poly: P2[], regions: P2[][]): P2[][] {
  let pieces = [poly]
  for (const r of regions) pieces = pieces.flatMap(p => subtractConvex(p, r, PIECE_LAP))
  return pieces
}

/**
 * The faces of a roof: for each plane, the part of the roof's extent where that plane is the
 * lowest. With `others` (the other bodies of the same roof) each face is trimmed to where no other
 * body is higher, which can leave it in several convex pieces. The pieces lap a few millimetres
 * over each other, and each body runs a few millimetres under the other at a valley, so that no
 * hairline of sky shows where they meet.
 */
export function roofFaces(s: RoofSolid, others: RoofSolid[] = []): RoofFace[] {
  const extent = roofExtent(s)
  const ks = s.planes.map(coeffs)
  const out: RoofFace[] = []
  ks.forEach((ki, i) => {
    let poly = extent
    ks.forEach((kj, j) => {
      if (j === i || poly.length < 3) return
      // keep where plane j is not lower than plane i; equal planes: the first one wins
      const a = kj[0] - ki[0], b = kj[1] - ki[1], c = kj[2] - ki[2]
      if (Math.abs(a) < 1e-12 && Math.abs(b) < 1e-12 && Math.abs(c) < 1e-12) { if (j < i) poly = []; return }
      poly = clipHalfPlane(poly, a, b, c)
    })
    if (poly.length < 3) return
    const hidden = others.filter(o => o !== s).map(o => hiddenRegion(ki, o, 0, reachOf(s), undefined, VALLEY_LAP)).filter((r): r is P2[] => !!r)
    for (const piece of hidden.length ? lessRegions(poly, hidden) : [poly]) out.push({ plane: i, polygon: piece })
  })
  return out
}

export interface CeilingFace {
  /** soffit: the flat underside of the eaves. slope: under a roof plane. cap: the flat ceiling under the ridge. */
  kind: 'soffit' | 'slope' | 'cap'
  plane: number
  polygon: P2[]
}

/**
 * The inside of the roof: every face split where its ceiling changes from flat soffit to slope to
 * flat cap. With `others`, each part is trimmed to where no other body's ceiling is higher: under
 * a dormer the main roof's ceiling is gone, and the dormer's ceiling ends at the valley.
 */
export function ceilingFaces(s: RoofSolid, others: RoofSolid[] = []): CeilingFace[] {
  const out: CeilingFace[] = []
  const rest = others.filter(o => o !== s)
  const push = (kind: CeilingFace['kind'], plane: number, polygon: P2[], f: Coeffs) => {
    if (polygon.length < 3) return
    const hidden = rest.map(o => hiddenRegion(f, o, o.thickness, reachOf(s), o.ceilingCap, VALLEY_LAP)).filter((r): r is P2[] => !!r)
    for (const piece of hidden.length ? lessRegions(polygon, hidden) : [polygon]) out.push({ kind, plane, polygon: piece })
  }
  for (const f of roofFaces(s)) {
    const k = coeffs(s.planes[f.plane])
    const under: Coeffs = [k[0], k[1], k[2] - s.thickness]
    const flatPlane = Math.abs(k[0]) < 1e-12 && Math.abs(k[1]) < 1e-12
    if (flatPlane) { push('slope', f.plane, f.polygon, under); continue }
    // soffit where the sloping ceiling would be below it
    push('soffit', f.plane, clipHalfPlane(f.polygon, -under[0], -under[1], s.soffit - under[2]), [0, 0, s.soffit])
    let slope = clipHalfPlane(f.polygon, under[0], under[1], under[2] - s.soffit)
    if (s.ceilingCap != null) {
      push('cap', f.plane, clipHalfPlane(slope, under[0], under[1], under[2] - s.ceilingCap), [0, 0, s.ceilingCap])
      slope = clipHalfPlane(slope, -under[0], -under[1], s.ceilingCap - under[2])
    }
    push('slope', f.plane, slope, under)
  }
  return out
}

/** Height of a ceiling face over a plan point inside it. */
export function ceilingFaceZ(s: RoofSolid, f: CeilingFace, p: P2): number {
  if (f.kind === 'soffit') return s.soffit
  if (f.kind === 'cap') return s.ceilingCap!
  return planeZ(s.planes[f.plane], p) - s.thickness
}

export interface RoofEdge {
  a: P2
  b: P2
  /** height of the outer surface at each end */
  za: number
  zb: number
  /**
   * eave: a low level edge, where the water runs off (fascia and gutter).
   * verge: a sloping edge at a gable end (barge board). top: a high level edge of a shed roof.
   * ridge: where two faces meet at the top. end: where an eave is cut off square (roofEdges).
   */
  kind: 'eave' | 'verge' | 'top' | 'ridge' | 'end'
  /** unit vector in plan pointing out of the roof (zero for a ridge; for an end board, the way it faces) */
  out: P2
}

/**
 * The outer edges of the roof and its ridge, for boards, gutters and the ridge cap. With `others`
 * each edge is cut down to where this body is the one on top: an eave stops at a dormer that
 * stands on the facade (kind 'end' is the short board that closes the eave's cut end there), and a
 * dormer's ridge and eaves stop where they run into the main roof.
 */
export function roofEdges(s: RoofSolid, others: RoofSolid[] = []): RoofEdge[] {
  const extent = roofExtent(s)
  const centre: P2 = [(extent[0][0] + extent[2][0]) / 2, (extent[0][1] + extent[2][1]) / 2]
  const onBoundary = (p: P2, q: P2) => extent.some((e, i) => {
    const g = extent[(i + 1) % 4]
    const ux = g[0] - e[0], uy = g[1] - e[1], l = Math.hypot(ux, uy) || 1
    const d = (x: P2) => Math.abs((x[0] - e[0]) * uy - (x[1] - e[1]) * ux) / l
    return d(p) < 1e-6 && d(q) < 1e-6
  })
  const rest = others.filter(o => o !== s)
  const ks = s.planes.map(coeffs)
  const out: RoofEdge[] = []
  /** the parts of an edge of plane `plane` that no other body lies over */
  const emit = (e: RoofEdge, plane: number) => {
    let spans: [number, number][] = [[0, 1]]
    const cuts: { t: number; by: RoofSolid }[] = []
    for (const o of rest) {
      const region = hiddenRegion(ks[plane], o, 0, reachOf(s))
      if (!region) continue
      const iv = segmentInConvex(e.a, e.b, region)
      if (!iv) continue
      spans = spans.flatMap(([t0, t1]) => [[t0, Math.min(t1, iv[0])], [Math.max(t0, iv[1]), t1]] as [number, number][]).filter(([t0, t1]) => t1 - t0 > 1e-6)
      cuts.push({ t: iv[0], by: o }, { t: iv[1], by: o })
    }
    const at = (t: number): P2 => [e.a[0] + (e.b[0] - e.a[0]) * t, e.a[1] + (e.b[1] - e.a[1]) * t]
    const zAt = (t: number) => e.za + (e.zb - e.za) * t
    for (const [t0, t1] of spans) out.push({ ...e, a: at(t0), b: at(t1), za: zAt(t0), zb: zAt(t1) })
    if (e.kind !== 'eave') return
    for (const c of cuts) {
      if (c.t < 1e-6 || c.t > 1 - 1e-6 || !spans.some(([t0, t1]) => Math.abs(t0 - c.t) < 1e-6 || Math.abs(t1 - c.t) < 1e-6)) continue
      // where a body rises from the facade the eave is cut square: a board closes it, back to the facade
      const p = at(c.t)
      if (solidSurfaceZ(c.by, p) - zAt(c.t) < 0.05) continue
      const q: P2 = [p[0] - e.out[0] * s.overhang.eave, p[1] - e.out[1] * s.overhang.eave]
      // the board faces away from the body that cut the eave, towards the part that is left
      const kept = spans.find(([t0, t1]) => Math.abs(t0 - c.t) < 1e-6 || Math.abs(t1 - c.t) < 1e-6)!
      const dir = Math.abs(kept[0] - c.t) < 1e-6 ? 1 : -1
      const ux = (e.b[0] - e.a[0]) * dir, uy = (e.b[1] - e.a[1]) * dir, l = Math.hypot(ux, uy) || 1
      if (s.overhang.eave > 0.01) out.push({ a: p, b: q, za: zAt(c.t), zb: solidSurfaceZ(s, q), kind: 'end', out: [ux / l, uy / l] })
    }
  }
  const seen = new Set<string>()
  const key = (p: P2, q: P2) => { const m = [Math.round((p[0] + q[0]) * 500), Math.round((p[1] + q[1]) * 500)]; return `${m[0]},${m[1]}` }
  for (const f of roofFaces(s)) {
    const pl = s.planes[f.plane]
    const zs = f.polygon.map(p => planeZ(pl, p))
    const zMin = Math.min(...zs), zMax = Math.max(...zs)
    f.polygon.forEach((p, i) => {
      const q = f.polygon[(i + 1) % f.polygon.length]
      const za = zs[i], zb = zs[(i + 1) % f.polygon.length]
      if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-6) return
      const level = Math.abs(za - zb) < 1e-6
      const mid: P2 = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]
      if (onBoundary(p, q)) {
        const ux = q[0] - p[0], uy = q[1] - p[1], l = Math.hypot(ux, uy)
        let n: P2 = [uy / l, -ux / l]
        if (dot(n, [mid[0] - centre[0], mid[1] - centre[1]]) < 0) n = [-n[0], -n[1]]
        // a flat roof has level edges all round: all of them are eaves
        const kind = !level ? 'verge' : zMax - zMin < 1e-6 || Math.abs(za - zMin) < 1e-6 ? 'eave' : 'top'
        emit({ a: p, b: q, za, zb, kind, out: n }, f.plane)
      } else if (level && Math.abs(za - zMax) < 1e-6 && zMax - zMin > 1e-6) {
        const k = key(p, q)
        if (!seen.has(k)) { seen.add(k); emit({ a: p, b: q, za, zb, kind: 'ridge', out: [0, 0] }, f.plane) }
      }
    })
  }
  return out
}

/** The stretch of the segment a→b inside a convex polygon, as parameters 0..1, or null. */
function segmentInConvex(a: P2, b: P2, region: P2[]): [number, number] | null {
  let area = 0
  for (let i = 0; i < region.length; i++) { const p = region[i], q = region[(i + 1) % region.length]; area += p[0] * q[1] - q[0] * p[1] }
  const sign = area >= 0 ? 1 : -1
  let t0 = 0, t1 = 1
  for (let i = 0; i < region.length; i++) {
    const p = region[i], q = region[(i + 1) % region.length]
    const nx = -(q[1] - p[1]) * sign, ny = (q[0] - p[0]) * sign
    const l = Math.hypot(nx, ny)
    if (l < 1e-12) continue
    // signed distances of the ends, inside positive; a hair of slack so an edge on the border counts
    const da = ((a[0] - p[0]) * nx + (a[1] - p[1]) * ny) / l + 1e-7, db = ((b[0] - p[0]) * nx + (b[1] - p[1]) * ny) / l + 1e-7
    if (da < 0 && db < 0) return null
    if (da < 0) t0 = Math.max(t0, da / (da - db))
    else if (db < 0) t1 = Math.min(t1, da / (da - db))
  }
  return t1 - t0 > 1e-6 ? [t0, t1] : null
}

// ---------- which body is over a point ----------

/**
 * The body whose roof is over a plan point: of the bodies whose rectangle covers it, the one with
 * the highest surface there (`inside`: the highest ceiling). -1 when none covers it.
 */
export function bodyOver(solids: RoofSolid[], p: P2, inside = false, slack = 0.02): number {
  let best = -1, bz = -Infinity
  solids.forEach((s, i) => {
    if (!solidCovers(s, p, slack)) return
    const z = inside ? solidCeilingZ(s, p) : solidSurfaceZ(s, p)
    if (z > bz + 1e-9) { bz = z; best = i }
  })
  return best
}

/**
 * Where along the line a→b the body over it changes (see bodyOver): distances from a, ascending,
 * without the ends. A wall under a roof of several bodies is cut by a different body on each
 * stretch between these.
 */
export function bodyChanges(solids: RoofSolid[], a: P2, b: P2, inside = false, step = 0.05): number[] {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1])
  if (solids.length < 2 || L < 1e-6) return []
  const at = (d: number): P2 => [a[0] + ((b[0] - a[0]) * d) / L, a[1] + ((b[1] - a[1]) * d) / L]
  // to the body's own edge: no slack
  const over = (d: number) => bodyOver(solids, at(d), inside, 1e-6)
  const n = Math.max(1, Math.ceil(L / step))
  const out: number[] = []
  let d0 = 0, o0 = over(0)
  for (let i = 1; i <= n; i++) {
    const d1 = (L * i) / n, o1 = over(d1)
    if (o1 !== o0) {
      // bisect to a millimetre
      let lo = d0, hi = d1
      while (hi - lo > 1e-3) { const m = (lo + hi) / 2; if (over(m) === o0) lo = m; else hi = m }
      const d = (lo + hi) / 2
      if (d > 1e-3 && d < L - 1e-3) out.push(d)
    }
    d0 = d1
    o0 = o1
  }
  return out
}

// ---------- cheeks ----------

export interface RoofCheek {
  /** the body whose side this is (index into the solids given) */
  body: number
  /** along the body's rectangle edge, in plan */
  a: P2
  b: P2
  /** unit vector in plan pointing into the body */
  inward: P2
  /** bottom at each end: the ceiling of the roof below; top: this body's outer surface */
  lowA: number
  lowB: number
  topA: number
  topB: number
  /** the outer surface of the roof below at each end: outside, the cheek shows above this */
  roofA: number
  roofB: number
}

/**
 * The side walls a body needs where it stands up through another: along each edge of its
 * rectangle that runs inside another body's rectangle, the vertical strip between that body's
 * roof and this one's edge, wherever this one is higher. For a dormer these are its cheeks. An
 * edge on the other body's own facade line gets none: the facade wall is there.
 */
export function roofCheeks(solids: RoofSolid[], step = 0.04): RoofCheek[] {
  const out: RoofCheek[] = []
  solids.forEach((s, si) => {
    const others = solids.filter((_, i) => i !== si)
    if (!others.length) return
    const at = (pr: number, pv: number): P2 => [s.origin[0] + s.r[0] * pr + s.v[0] * pv, s.origin[1] + s.r[1] * pr + s.v[1] * pv]
    const corners = [at(0, 0), at(s.length, 0), at(s.length, s.width), at(0, s.width)]
    const mid = at(s.length / 2, s.width / 2)
    for (let e = 0; e < 4; e++) {
      const p = corners[e], q = corners[(e + 1) % 4]
      const L = Math.hypot(q[0] - p[0], q[1] - p[1])
      if (L < 1e-6) continue
      const u: P2 = [(q[0] - p[0]) / L, (q[1] - p[1]) / L]
      let inward: P2 = [-u[1], u[0]]
      if (dot(inward, [mid[0] - p[0], mid[1] - p[1]]) < 0) inward = [-inward[0], -inward[1]]
      // the roof below at a point of the edge: the highest of the others that cover it, not counting their own facade line
      const below = (pt: P2) => {
        let z: number | null = null, c = 0
        for (const o of others) {
          if (!solidCovers(o, pt, -0.002)) continue
          const zo = solidSurfaceZ(o, pt)
          if (z == null || zo > z) { z = zo; c = solidCeilingZ(o, pt) }
        }
        return z == null ? null : { roof: z, ceiling: c }
      }
      const gap = (d: number) => { const pt: P2 = [p[0] + u[0] * d, p[1] + u[1] * d]; const bl = below(pt); return bl ? solidSurfaceZ(s, pt) - bl.roof : -1 }
      const n = Math.max(1, Math.ceil(L / step))
      // the stretches where this body's edge is above the roof below, their ends found to a millimetre
      const ds: number[] = []
      for (let i = 0; i <= n; i++) ds.push((L * i) / n)
      let start: number | null = null
      const close = (d0: number, d1: number) => {
        if (d1 - d0 < 0.02) return
        // cut at every kink of either surface: sampled, and kept only where the heights bend
        const pts = [d0, ...ds.filter(d => d > d0 + 1e-6 && d < d1 - 1e-6), d1]
        const val = pts.map(d => {
          const pt: P2 = [p[0] + u[0] * d, p[1] + u[1] * d]
          const bl = below(pt) ?? { roof: solidSurfaceZ(s, pt), ceiling: solidSurfaceZ(s, pt) }
          return { d, pt, top: solidSurfaceZ(s, pt), low: bl.ceiling, roof: bl.roof }
        })
        let i0 = 0
        for (let i = 1; i < val.length; i++) {
          const last = i === val.length - 1
          const bends = !last && (['top', 'low', 'roof'] as const).some(k => Math.abs(val[i][k] - (val[i - 1][k] + val[i + 1][k]) / 2) > 1e-6)
          if (!last && !bends) continue
          const A = val[i0], B = val[i]
          out.push({ body: si, a: A.pt, b: B.pt, inward, lowA: A.low, lowB: B.low, topA: A.top, topB: B.top, roofA: A.roof, roofB: B.roof })
          i0 = i
        }
      }
      const refine = (dIn: number, dOut: number) => { let lo = dIn, hi = dOut; while (Math.abs(hi - lo) > 1e-3) { const m = (lo + hi) / 2; if (gap(m) > 1e-4) lo = m; else hi = m } return lo }
      for (let i = 0; i <= n; i++) {
        const open = gap(ds[i]) > 1e-4
        if (open && start == null) start = i === 0 ? 0 : refine(ds[i], ds[i - 1])
        if (!open && start != null) { close(start, refine(ds[i - 1], ds[i])); start = null }
      }
      if (start != null) close(start, L)
    }
  })
  return out
}

// ---------- a lining under the roof ----------

/** A piece of a ceiling: a convex plan polygon and its plane z = k[0]·x + k[1]·y + k[2]. */
export interface LiningFace { polygon: P2[]; k: [number, number, number] }
/** A vertical face between two ceilings along a plan edge: bottom and top at each end. */
export interface LiningCheek { a: P2; b: P2; lowA: number; lowB: number; topA: number; topB: number }

/**
 * The ceiling of a floor that has a lining under one roof body. `lined` is that body with the
 * lining's thickness as its own, `others` the other bodies of the roof, `floorZ` and `capZ` the
 * floor and its flat ceiling, `holes` convex plan regions where the lining is left out (a stair's
 * hole). Gives:
 * - faces: the lining's slopes, from the floor up to the flat ceiling, less the niches of the other
 *   bodies (where their ceiling is higher) and the holes;
 * - niches: the other bodies' ceilings inside their niches, to where they meet the lining;
 * - cheeks: the sides of a niche, the vertical faces from the lining up to the other body's ceiling.
 */
export function roofLining(lined: RoofSolid, others: RoofSolid[], floorZ: number, capZ: number, holes: P2[][] = []): { faces: LiningFace[]; niches: LiningFace[]; cheeks: LiningCheek[] } {
  const faces: LiningFace[] = [], niches: LiningFace[] = [], cheeks: LiningCheek[] = []
  const rest = others.filter(o => o !== lined)
  const zOf = (k: Coeffs, p: P2) => k[0] * p[0] + k[1] * p[1] + k[2]
  const rect = [lined.origin, [lined.origin[0] + lined.r[0] * lined.length, lined.origin[1] + lined.r[1] * lined.length] as P2,
    [lined.origin[0] + lined.r[0] * lined.length + lined.v[0] * lined.width, lined.origin[1] + lined.r[1] * lined.length + lined.v[1] * lined.width] as P2,
    [lined.origin[0] + lined.v[0] * lined.width, lined.origin[1] + lined.v[1] * lined.width] as P2]
  const centre: P2 = [(rect[0][0] + rect[2][0]) / 2, (rect[0][1] + rect[2][1]) / 2]
  const onRect = (p: P2) => rect.some((e, i) => {
    const g = rect[(i + 1) % 4], ux = g[0] - e[0], uy = g[1] - e[1], l = Math.hypot(ux, uy) || 1
    return Math.abs((p[0] - e[0]) * uy - (p[1] - e[1]) * ux) / l < 2e-3
  })
  for (const f of roofFaces(lined)) {
    const k = coeffs(lined.planes[f.plane])
    if (Math.abs(k[0]) < 1e-12 && Math.abs(k[1]) < 1e-12) continue
    const under: Coeffs = [k[0], k[1], k[2] - lined.thickness]
    // between the floor and the flat ceiling
    let poly = clipHalfPlane(f.polygon, -under[0], -under[1], capZ - under[2])
    poly = clipHalfPlane(poly, under[0], under[1], under[2] - floorZ)
    // inside the body's rectangle: the eaves outside the facade have no lining
    for (let i = 0; i < 4; i++) {
      const p = rect[i], g = rect[(i + 1) % 4]
      let a = -(g[1] - p[1]), c = g[0] - p[0], d = -(a * p[0] + c * p[1])
      if (a * centre[0] + c * centre[1] + d < 0) { a = -a; c = -c; d = -d }
      poly = clipHalfPlane(poly, a, c, d)
    }
    if (poly.length < 3) continue
    const regions: P2[][] = []
    for (const o of rest) {
      const region = hiddenRegion(under, o, o.thickness, 0, o.ceilingCap)
      if (!region) continue
      const open = clipHalfPlane(clipHalfPlane(region, -under[0], -under[1], capZ - under[2]), under[0], under[1], under[2] - floorZ)
      if (open.length < 3) continue
      regions.push(region)
      // the niche's sides: every edge of the region but the one on the facade line
      open.forEach((p, i) => {
        const q = open[(i + 1) % open.length]
        if (onRect(p) && onRect(q)) return
        const m: P2 = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]
        const pts = [p, m, q]
        const low = pts.map(x => Math.max(floorZ, zOf(under, x))), top = pts.map(x => Math.min(capZ, solidCeilingZ(o, x)))
        for (let j = 0; j < 2; j++) {
          if (top[j] - low[j] < 0.01 && top[j + 1] - low[j + 1] < 0.01) continue
          cheeks.push({ a: pts[j], b: pts[j + 1], lowA: low[j], lowB: low[j + 1], topA: Math.max(low[j], top[j]), topB: Math.max(low[j + 1], top[j + 1]) })
        }
      })
    }
    for (const piece of regions.length || holes.length ? lessRegions(poly, [...regions, ...holes]) : [poly]) faces.push({ polygon: piece, k: under })
  }
  // the other bodies' ceilings where they are the higher ones, up to the flat ceiling
  for (const o of rest) {
    for (const f of ceilingFaces(o, [lined, ...rest.filter(x => x !== o)])) {
      if (f.kind === 'soffit') continue
      const k: Coeffs = f.kind === 'cap' ? [0, 0, o.ceilingCap!] : (() => { const c = coeffs(o.planes[f.plane]); return [c[0], c[1], c[2] - o.thickness] as Coeffs })()
      const flat = Math.abs(k[0]) < 1e-12 && Math.abs(k[1]) < 1e-12
      const poly = flat ? (k[2] <= capZ ? f.polygon : []) : clipHalfPlane(f.polygon, -k[0], -k[1], capZ - k[2])
      if (poly.length >= 3) niches.push({ polygon: poly, k })
    }
  }
  return { faces, niches, cheeks }
}
