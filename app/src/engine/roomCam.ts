// The room camera of the house build ("Ett rum i taget"): where the camera turns round when a room
// is chosen, which way it looks first, how far away the room fits on screen, and how the tilt
// follows the distance. Pure geometry: no React, no three.js. Headings are in degrees clockwise
// from the plot's +y, the direction the camera looks (as headingOf in Camera.tsx). Points in the
// three.js scene are [x, height, -y].
import { inStairwell, pointInPolygon, wallDir, wallLength, type Building, type EFloor, type EWall, type P2 } from './building'
import { TERRACE, terracePlace } from './terrace'

export type V3 = [number, number, number]

/** The pivot sits this far above the room's floor. */
export const PIVOT_HEIGHT = 0.8
/** The pivot of the whole floor (Hela huset) sits this far above its floor. */
export const HOUSE_PIVOT_HEIGHT = 0.5
/** The tilt range of a room: 32° close, 62° far. */
export const ROOM_ELEV: [number, number] = [32, 62]
/** The tilt range of a whole floor. */
export const HOUSE_ELEV: [number, number] = [45, 65]
/** The tilt the fit distance is worked out at. */
export const FIT_ELEV = 47
/**
 * A room smaller than this (m²: a closet, a storage room, a small bathroom) is looked into from
 * higher up, SMALL_ELEV, with every wall of its floor cut: from the usual tilt its own far walls
 * and its neighbours' would fill the picture and hide its floor.
 */
export const SMALL_ROOM = 4
export const SMALL_ELEV: [number, number] = [58, 76]
/** Whether a room (its plan polygon) is a small one (SMALL_ROOM). */
export const isSmallRoom = (poly: P2[]) => Math.abs(signedArea(poly)) < SMALL_ROOM
/** How far a room reaches from its pivot, across the floor (m). */
export const reachOf = (poly: P2[], pivot: V3) => Math.max(0, ...poly.map(p => Math.hypot(p[0] - pivot[0], p[1] + pivot[2])))
/** The lens in a room, landscape and portrait. */
export const ROOM_FOV = 40
export const ROOM_FOV_PORTRAIT = 46
/** A room is never framed from closer than this. */
export const MIN_FIT = 3.5

const deg = (r: number) => (r * 180) / Math.PI
const rad = (d: number) => (d * Math.PI) / 180
/** A heading in [0, 360). */
export const normHeading = (h: number) => ((h % 360) + 360) % 360
/** The signed turn from a to b the short way round, in (-180, 180]. */
export const turnBetween = (a: number, b: number) => { const d = normHeading(b - a); return d > 180 ? d - 360 : d }

/** Signed area of a polygon (positive when counter-clockwise, plan y up). */
export function signedArea(poly: P2[]): number {
  let s = 0
  for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; s += p[0] * q[1] - q[0] * p[1] }
  return s / 2
}

/** The area centroid of a polygon; the vertex mean for a degenerate one. */
export function areaCentroid(poly: P2[]): P2 {
  const A = signedArea(poly)
  if (Math.abs(A) < 1e-9) return [poly.reduce((s, p) => s + p[0], 0) / poly.length, poly.reduce((s, p) => s + p[1], 0) / poly.length]
  let cx = 0, cy = 0
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], k = p[0] * q[1] - q[0] * p[1]
    cx += (p[0] + q[0]) * k; cy += (p[1] + q[1]) * k
  }
  return [cx / (6 * A), cy / (6 * A)]
}

function segDist(p: P2, a: P2, c: P2): number {
  const ex = c[0] - a[0], ey = c[1] - a[1]
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / (ex * ex + ey * ey || 1)))
  return Math.hypot(p[0] - a[0] - t * ex, p[1] - a[1] - t * ey)
}
const edgeDist = (p: P2, poly: P2[]) => { let d = Infinity; for (let i = 0; i < poly.length; i++) d = Math.min(d, segDist(p, poly[i], poly[(i + 1) % poly.length])); return d }

/**
 * A polygon moved outward by `d` metres per edge (a number, or one per edge starting at poly[i]),
 * corners mitred; a mitre longer than four times the offset is cut back to that.
 */
export function offsetPolygon(poly: P2[], d: number | ((i: number) => number)): P2[] {
  const n = poly.length
  const ccw = signedArea(poly) > 0
  const off = (i: number) => (typeof d === 'number' ? d : d(i))
  // each edge's outward normal: right of the edge for a counter-clockwise polygon
  const lines = poly.map((p, i) => {
    const q = poly[(i + 1) % n], L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1
    const u: P2 = [(q[0] - p[0]) / L, (q[1] - p[1]) / L]
    const nOut: P2 = ccw ? [u[1], -u[0]] : [-u[1], u[0]]
    const k = off(i)
    return { a: [p[0] + nOut[0] * k, p[1] + nOut[1] * k] as P2, u, nOut, k }
  })
  return poly.map((p, i) => {
    const e0 = lines[(i - 1 + n) % n], e1 = lines[i]
    const den = e0.u[0] * e1.u[1] - e0.u[1] * e1.u[0]
    if (Math.abs(den) < 1e-6) return [p[0] + e1.nOut[0] * e1.k, p[1] + e1.nOut[1] * e1.k] as P2
    const t = ((e1.a[0] - e0.a[0]) * e1.u[1] - (e1.a[1] - e0.a[1]) * e1.u[0]) / den
    const q: P2 = [e0.a[0] + e0.u[0] * t, e0.a[1] + e0.u[1] * t]
    const lim = 4 * Math.max(Math.abs(e0.k), Math.abs(e1.k), 0.01)
    const dq = Math.hypot(q[0] - p[0], q[1] - p[1])
    return dq > lim ? [p[0] + ((q[0] - p[0]) / dq) * lim, p[1] + ((q[1] - p[1]) / dq) * lim] as P2 : q
  })
}

/** A wall along an edge of a room: the wall, the part of the edge it covers, and its normal into the room. */
export interface BorderWall { wall: EWall; edge: number; nIn: P2; mid: P2; overlap: number }

/**
 * The walls that bound a room: parallel to one of its edges, on it within half the wall's thickness
 * and a few centimetres, and overlapping it by more than 10 cm. `nIn` points from the wall into the room.
 */
export function borderWalls(f: EFloor, poly: P2[]): BorderWall[] {
  const out: BorderWall[] = []
  for (const w of f.walls) {
    const L = wallLength(w)
    if (L < 0.05) continue
    const u = wallDir(w)
    let best: BorderWall | null = null
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length]
      const eL = Math.hypot(q[0] - p[0], q[1] - p[1])
      if (eL < 0.05) continue
      const eu: P2 = [(q[0] - p[0]) / eL, (q[1] - p[1]) / eL]
      if (Math.abs(eu[0] * u[1] - eu[1] * u[0]) > 0.06) continue
      // the edge's ends along the wall, and how far off its centre line the edge runs
      const s = (x: P2) => (x[0] - w.a[0]) * u[0] + (x[1] - w.a[1]) * u[1]
      const off = (x: P2) => (x[0] - w.a[0]) * -u[1] + (x[1] - w.a[1]) * u[0]
      if (Math.abs(off(p)) > w.thickness / 2 + 0.08 || Math.abs(off(q)) > w.thickness / 2 + 0.08) continue
      const s0 = Math.max(0, Math.min(s(p), s(q))), s1 = Math.min(L, Math.max(s(p), s(q)))
      if (s1 - s0 < 0.1) continue
      const mid: P2 = [w.a[0] + u[0] * (s0 + s1) / 2, w.a[1] + u[1] * (s0 + s1) / 2]
      const n: P2 = [-u[1], u[0]]
      const reach = w.thickness / 2 + 0.1
      const nIn: P2 = pointInPolygon([mid[0] + n[0] * reach, mid[1] + n[1] * reach], poly) ? n : [-n[0], -n[1]]
      if (!best || s1 - s0 > best.overlap) best = { wall: w, edge: i, nIn, mid, overlap: s1 - s0 }
    }
    if (best) out.push(best)
  }
  return out
}

/** The floor's walls along the outline of the house, with their normals into the house. */
export function outerWalls(f: EFloor): BorderWall[] {
  const out: BorderWall[] = []
  for (const w of f.walls) {
    if (w.kind !== 'yttervägg') continue
    const u = wallDir(w), L = wallLength(w)
    const mid: P2 = [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2]
    const n: P2 = [-u[1], u[0]]
    const reach = w.thickness / 2 + 0.15
    const nIn: P2 = pointInPolygon([mid[0] + n[0] * reach, mid[1] + n[1] * reach], f.outline) ? n : [-n[0], -n[1]]
    out.push({ wall: w, edge: -1, nIn, mid, overlap: L })
  }
  return out
}

/** Doorways of a room: openings that are not windows, in walls that bound it, with their direction into the room. */
export function roomDoors(b: Building, floorIdx: number, poly: P2[]) {
  const f = b.floors[floorIdx]
  const out: { id: string; at: P2; inward: P2; width: number; outer: boolean; front: boolean }[] = []
  for (const o of f.openings) {
    if (o.optional || o.kind === 'fönster' || !o.wallId) continue
    const w = f.walls.find(x => x.id === o.wallId)
    if (!w) continue
    const u = wallDir(w), n: P2 = [-u[1], u[0]]
    const reach = w.thickness / 2 + 0.25
    const inward = pointInPolygon([o.at[0] + n[0] * reach, o.at[1] + n[1] * reach], poly) ? n : pointInPolygon([o.at[0] - n[0] * reach, o.at[1] - n[1] * reach], poly) ? [-n[0], -n[1]] as P2 : null
    if (!inward) continue
    out.push({ id: o.id, at: o.at, inward, width: o.width, outer: w.kind === 'yttervägg', front: o.id === b.entrance?.id })
  }
  return out
}

export interface RoomAnchor {
  /** the point the camera turns round, in the scene */
  pivot: V3
  /** the same in plan */
  at: P2
  /** the heading she sees the room from first */
  heading: number
  /** the room's outline */
  poly: P2[]
}

/** A room's outline: its polygon, else a 4 m square round its label point. The terrace (TERRACE, on the ground floor) is a place of its own: its outline on the ground. */
export function roomPoly(b: Building, floorIdx: number, name: string): P2[] | null {
  if (name === TERRACE && floorIdx === b.entry) return terracePlace(b)?.poly ?? null
  const r = b.floors[floorIdx]?.rooms.find(x => x.name === name)
  if (!r) return null
  if (r.polygon && r.polygon.length > 2) return r.polygon
  return [[r.at[0] - 2, r.at[1] - 2], [r.at[0] + 2, r.at[1] - 2], [r.at[0] + 2, r.at[1] + 2], [r.at[0] - 2, r.at[1] + 2]]
}

/**
 * The middle of a room in plan: its area centroid, or, when that falls outside the room or in the
 * stairwell (an L-shaped hall), the point furthest from its edges and the well, on a 10 cm grid.
 */
export function roomMiddle(b: Building, floorIdx: number, poly: P2[]): P2 {
  const c = areaCentroid(poly)
  const well = b.stairs.filter(st => st.to === floorIdx && st.well.length > 2).map(st => st.well)
  const ok = (p: P2) => pointInPolygon(p, poly) && !inStairwell(b, floorIdx, p)
  if (ok(c) && edgeDist(c, poly) > 0.3 && well.every(w => edgeDist(c, w) > 0.3)) return c
  let xs = Infinity, xe = -Infinity, ys = Infinity, ye = -Infinity
  for (const v of poly) { xs = Math.min(xs, v[0]); xe = Math.max(xe, v[0]); ys = Math.min(ys, v[1]); ye = Math.max(ye, v[1]) }
  let best: { p: P2; d: number } | null = null
  for (let x = xs + 0.05; x < xe; x += 0.1) for (let y = ys + 0.05; y < ye; y += 0.1) {
    const p: P2 = [x, y]
    if (!ok(p)) continue
    const d = Math.min(edgeDist(p, poly), ...well.map(w => edgeDist(p, w)))
    if (!best || d > best.d + 1e-9) best = { p, d }
  }
  return best?.p ?? c
}

/** The heading from one point to another, rounded to 15°. */
export function travelHeading(from: P2 | V3, to: P2 | V3): number {
  // a scene point is [x, h, -y]
  const f: P2 = from.length === 3 ? [from[0], -from[2]] : from
  const t: P2 = to.length === 3 ? [to[0], -to[2]] : to
  return normHeading(Math.round(deg(Math.atan2(t[0] - f[0], t[1] - f[1])) / 15) * 15)
}

/** The first heading of a room: from behind its main door looking in; else across it towards its longest wall. */
function firstHeading(b: Building, floorIdx: number, poly: P2[], at: P2): number {
  const doors = roomDoors(b, floorIdx, poly)
  // the front door into the hall, else the widest inner door, else the widest door
  const main = doors.find(d => d.front) ?? [...doors].sort((x, y) => Number(x.outer) - Number(y.outer) || y.width - x.width)[0]
  if (main) {
    const h = deg(Math.atan2(at[0] - main.at[0], at[1] - main.at[1]))
    return normHeading(Math.round(h))
  }
  const f = b.floors[floorIdx]
  const walls = borderWalls(f, poly).sort((x, y) => y.overlap - x.overlap)
  if (walls[0]) return normHeading(Math.round(deg(Math.atan2(-walls[0].nIn[0], -walls[0].nIn[1]))))
  return 0
}

/** What the rooms' geometry is, for memoising: names, outlines, openings and walls. */
function geometryKey(b: Building): string {
  const r2 = (v: number) => Math.round(v * 100)
  return b.floors.map(f => [
    f.rooms.map(r => `${r.name}:${(r.polygon ?? [r.at]).map(p => `${r2(p[0])},${r2(p[1])}`).join(' ')}`).join(';'),
    f.openings.map(o => `${o.id}:${o.kind}:${r2(o.at[0])},${r2(o.at[1])}:${o.optional ? 1 : 0}`).join(';'),
    f.walls.map(w => `${w.id}:${r2(w.a[0])},${r2(w.a[1])},${r2(w.b[0])},${r2(w.b[1])}`).join(';'),
  ].join('|')).join('#') + `#${b.entrance?.id ?? ''}`
}

let headingsMemo: { key: string; map: Map<string, number> } | null = null
/**
 * The first heading of every room, `floor|name` → degrees, worked out against the walls and doors
 * only (never the furniture, so the view of a room does not change once it is furnished), and kept
 * for as long as the geometry is the same.
 */
export function defaultHeadings(b: Building): Map<string, number> {
  const key = geometryKey(b)
  if (headingsMemo?.key === key) return headingsMemo.map
  const map = new Map<string, number>()
  b.floors.forEach((f, fi) => {
    for (const r of f.rooms) {
      const poly = roomPoly(b, fi, r.name)
      if (!poly) continue
      map.set(`${fi}|${r.name}`, firstHeading(b, fi, poly, roomMiddle(b, fi, poly)))
    }
  })
  headingsMemo = { key, map }
  return map
}

/**
 * Where the camera turns round in a room and which way it looks: from the room she came from when
 * it shares a doorway (`from`, the old pivot), else the last heading she used there (`last`), else
 * the room's first heading.
 */
export function roomAnchor(b: Building, floorIdx: number, roomName: string, opts: { from?: P2 | V3 | null; last?: number | null } = {}): RoomAnchor | null {
  // the terrace: its middle, 0.8 m over its own surface, first seen from the garden with the house behind it
  if (roomName === TERRACE && floorIdx === b.entry) {
    const t = terracePlace(b)
    if (!t) return null
    const at = areaCentroid(t.poly)
    const inside = pointInPolygon(at, t.poly) ? at : t.at
    const heading = opts.last != null ? normHeading(opts.last) : normHeading(Math.round(deg(Math.atan2(t.toHouse[0], t.toHouse[1]))))
    return { pivot: [inside[0], t.level + PIVOT_HEIGHT, -inside[1]], at: inside, heading, poly: t.poly }
  }
  const f = b.floors[floorIdx]
  const poly = roomPoly(b, floorIdx, roomName)
  if (!f || !poly) return null
  const at = roomMiddle(b, floorIdx, poly)
  const pivot: V3 = [at[0], f.level + PIVOT_HEIGHT, -at[1]]
  const heading = opts.from ? travelHeading(opts.from, at) : opts.last != null ? normHeading(opts.last) : defaultHeadings(b).get(`${floorIdx}|${roomName}`) ?? 0
  return { pivot, at, heading, poly }
}

/** The whole floor: its outline's centroid, half a metre over the floor. */
export function houseAnchor(b: Building, floorIdx: number): { pivot: V3; at: P2; poly: P2[] } {
  const f = b.floors[floorIdx] ?? b.floors[0]
  const poly = f.outline.length > 2 ? f.outline : b.footprint
  const at = areaCentroid(poly)
  return { pivot: [at[0], f.level + HOUSE_PIVOT_HEIGHT, -at[1]], at, poly }
}

/** Whether two rooms of a floor share a doorway. */
export function isAdjacent(b: Building, floorIdx: number, a: string, c: string): boolean {
  if (a === c) return false
  const pa = roomPoly(b, floorIdx, a), pc = roomPoly(b, floorIdx, c)
  if (!pa || !pc) return false
  const da = roomDoors(b, floorIdx, pa)
  const dc = new Set(roomDoors(b, floorIdx, pc).map(d => d.id))
  return da.some(d => dc.has(d.id))
}

/** The height of a place's floor: a room's floor, or the terrace's own surface. */
export function placeLevel(b: Building, floorIdx: number, name: string | null): number {
  if (name === TERRACE && floorIdx === b.entry) { const t = terracePlace(b); if (t) return t.level }
  return b.floors[floorIdx]?.level ?? 0
}

/** The distance at which the tilt is `elev` (the inverse of elevationAt), clamped to [dMin, dMax]. */
export function distanceAt(elev: number, dMin: number, dMax: number, range: [number, number] = ROOM_ELEV): number {
  if (range[1] <= range[0]) return dMin
  const t = Math.min(1, Math.max(0, (elev - range[0]) / (range[1] - range[0])))
  return dMin + (dMax - dMin) * t
}

/** The tilt at a distance: from lo at dMin to hi at dMax, clamped. */
export function elevationAt(d: number, dMin: number, dMax: number, range: [number, number] = ROOM_ELEV): number {
  const t = dMax > dMin ? Math.min(1, Math.max(0, (d - dMin) / (dMax - dMin))) : 0
  return range[0] + (range[1] - range[0]) * t
}

/** The distance limits round a fit distance F, in a room and on a whole floor. */
export const roomLimits = (F: number) => ({ dMin: Math.max(3.0, 0.6 * F), dMax: 1.5 * F })
export const houseLimits = (F: number) => ({ dMin: 0.75 * F, dMax: 1.4 * F })

/** The camera position for a pivot, heading, tilt and distance. */
export function orbitPosition(pivot: V3, heading: number, elevation: number, dist: number): V3 {
  const h = rad(heading), e = rad(elevation)
  return [pivot[0] - Math.sin(h) * Math.cos(e) * dist, pivot[1] + Math.sin(e) * dist, pivot[2] + Math.cos(h) * Math.cos(e) * dist]
}

/**
 * Where scene points land on the canvas, in pixels from its centre (x right, y up), for a camera at
 * `dist` from the pivot looking at it; null for a point at or behind the camera's near plane.
 */
export function projectFromCentre(points: V3[], pivot: V3, heading: number, elevation: number, dist: number, fovDeg: number, canvas: { w: number; h: number }): ({ x: number; y: number } | null)[] {
  const h = rad(heading), e = rad(elevation)
  const cam = orbitPosition(pivot, heading, elevation, dist)
  const fwd: V3 = [Math.sin(h) * Math.cos(e), -Math.sin(e), -Math.cos(h) * Math.cos(e)]
  const right: V3 = [Math.cos(h), 0, Math.sin(h)]
  // up = right × forward
  const up: V3 = [right[1] * fwd[2] - right[2] * fwd[1], right[2] * fwd[0] - right[0] * fwd[2], right[0] * fwd[1] - right[1] * fwd[0]]
  const t = Math.tan(rad(fovDeg) / 2), aspect = canvas.w / Math.max(1, canvas.h)
  return points.map(p => {
    const v: V3 = [p[0] - cam[0], p[1] - cam[1], p[2] - cam[2]]
    const z = v[0] * fwd[0] + v[1] * fwd[1] + v[2] * fwd[2]
    if (z < 0.05) return null
    const x = (v[0] * right[0] + v[1] * right[1] + v[2] * right[2]) / (z * t * aspect)
    const y = (v[0] * up[0] + v[1] * up[1] + v[2] * up[2]) / (z * t)
    return { x: (x * canvas.w) / 2, y: (y * canvas.h) / 2 }
  })
}

/**
 * The distance at which every point fits in the safe rectangle of the canvas (the part no panel
 * covers), with the pivot in that rectangle's middle (the lens shift does that, see CameraRig):
 * bisection in 24 steps, never closer than MIN_FIT.
 */
export function fitDistance(points: V3[], pivot: V3, heading: number, elevDeg: number, fovDeg: number, safe: { w: number; h: number }, canvas: { w: number; h: number }, min = MIN_FIT): number {
  const fits = (d: number) => projectFromCentre(points, pivot, heading, elevDeg, d, fovDeg, canvas).every(q => !!q && Math.abs(q.x) <= safe.w / 2 && Math.abs(q.y) <= safe.h / 2)
  let lo = 0.5, hi = 400
  for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid }
  return Math.max(min, hi)
}

/** The points a room is framed by: its outline 40 cm out, at the floor and a metre up. */
export function roomFramePoints(poly: P2[], level: number): V3[] {
  const out = offsetPolygon(poly, 0.4)
  return out.flatMap(p => [[p[0], level, -p[1]] as V3, [p[0], level + 1.0, -p[1]] as V3])
}

/** The safe rectangle for a canvas and the parts of it covered at the edges. */
export function safeRectOf(canvas: { w: number; h: number }, insets: { t: number; b: number; l: number; r: number }) {
  return { x: insets.l, y: insets.t, w: Math.max(40, canvas.w - insets.l - insets.r), h: Math.max(40, canvas.h - insets.t - insets.b) }
}
