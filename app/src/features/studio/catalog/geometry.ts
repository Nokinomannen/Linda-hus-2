// Plan geometry for furnishing: points, polygons and turned rectangles. Pure functions, metres.
// Rotations are in degrees counter-clockwise seen from above, as in the house data; at rotation
// 0 an item's width runs along +x and its front faces −y (the engine's convention).
import type { P2 } from './types'

export const add = (a: P2, b: P2): P2 => [a[0] + b[0], a[1] + b[1]]
export const sub = (a: P2, b: P2): P2 => [a[0] - b[0], a[1] - b[1]]
export const mul = (a: P2, k: number): P2 => [a[0] * k, a[1] * k]
export const dot = (a: P2, b: P2) => a[0] * b[0] + a[1] * b[1]
export const cross = (a: P2, b: P2) => a[0] * b[1] - a[1] * b[0]
export const len = (a: P2) => Math.hypot(a[0], a[1])
export const dist = (a: P2, b: P2) => Math.hypot(a[0] - b[0], a[1] - b[1])
export const norm = (a: P2): P2 => { const l = len(a) || 1; return [a[0] / l, a[1] / l] }
export const round3 = (v: number) => Math.round(v * 1000) / 1000

const rad = (deg: number) => (deg * Math.PI) / 180

/** Degrees in (−180, 180], to two decimals. */
export const normDeg = (a: number) => {
  const v = Math.round(((((a + 180) % 360) + 360) % 360 - 180) * 100) / 100
  return v === -180 ? 180 : v
}

/** An item's width axis and front direction in plan. */
export function axes(rot: number): { x: P2; front: P2 } {
  const t = rad(rot), c = Math.cos(t), s = Math.sin(t)
  return { x: [c, s], front: [s, -c] }
}

/** The rotation that makes an item's front point along `n`. */
export const rotFacing = (n: P2) => normDeg((Math.atan2(n[0], -n[1]) * 180) / Math.PI)

// ---------- polygons ----------

/** Signed area: positive when the points run counter-clockwise. */
export function signedArea(poly: P2[]): number {
  let a = 0
  for (let i = 0; i < poly.length; i++) a += cross(poly[i], poly[(i + 1) % poly.length])
  return a / 2
}

/** Centre of gravity of the polygon's area. */
export function centroid(poly: P2[]): P2 {
  let a = 0, cx = 0, cy = 0
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length]
    const k = cross(p, q)
    a += k
    cx += (p[0] + q[0]) * k
    cy += (p[1] + q[1]) * k
  }
  return Math.abs(a) < 1e-12 ? poly[0] : [cx / (3 * a), cy / (3 * a)]
}

/** The polygon counter-clockwise, without repeated points. */
export function cleanPolygon(poly: P2[]): P2[] {
  const out: P2[] = []
  for (const p of poly) {
    if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue
    if (out.length && dist(out[out.length - 1], p) < 1e-6) continue
    out.push([p[0], p[1]])
  }
  if (out.length > 1 && dist(out[0], out[out.length - 1]) < 1e-6) out.pop()
  return signedArea(out) < 0 ? out.reverse() : out
}

export function pointInPolygon(p: P2, poly: P2[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j]
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside
  }
  return inside
}

export function distPointSegment(p: P2, a: P2, b: P2): number {
  const e = sub(b, a), l2 = dot(e, e)
  const t = l2 > 0 ? Math.max(0, Math.min(1, dot(sub(p, a), e) / l2)) : 0
  return dist(p, add(a, mul(e, t)))
}

/** Distance from a point to the polygon's outline. */
export function distToOutline(p: P2, poly: P2[]): number {
  let best = Infinity
  for (let i = 0; i < poly.length; i++) best = Math.min(best, distPointSegment(p, poly[i], poly[(i + 1) % poly.length]))
  return best
}

/** Whether segments ab and cd cross at a point inside both (touching ends do not count). */
export function segmentsCross(a: P2, b: P2, c: P2, d: P2): boolean {
  const d1 = cross(sub(b, a), sub(c, a)), d2 = cross(sub(b, a), sub(d, a))
  const d3 = cross(sub(d, c), sub(a, c)), d4 = cross(sub(d, c), sub(b, c))
  return ((d1 > 1e-12 && d2 < -1e-12) || (d1 < -1e-12 && d2 > 1e-12)) && ((d3 > 1e-12 && d4 < -1e-12) || (d3 < -1e-12 && d4 > 1e-12))
}

/** Distance along `dir` (unit) from `o` to the first place the ray leaves the polygon, or null. */
export function rayToOutline(o: P2, dir: P2, poly: P2[]): number | null {
  let best: number | null = null
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], e = sub(poly[(i + 1) % poly.length], a)
    const den = cross(dir, e)
    if (Math.abs(den) < 1e-12) continue
    const ao = sub(a, o)
    const t = cross(ao, e) / den, s = cross(ao, dir) / den
    if (s < -1e-9 || s > 1 + 1e-9 || t < 1e-6) continue
    if (best == null || t < best) best = t
  }
  return best
}

export function bounds(poly: P2[]) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const [x, y] of poly) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y) }
  return { minX, minY, maxX, maxY }
}

// ---------- turned rectangles ----------

/** A rectangle in plan: centre, half width along its x axis, half depth along its front axis, rotation in degrees. */
export interface Rect { c: P2; hw: number; hd: number; rot: number }

export const rect = (c: P2, w: number, d: number, rot: number): Rect => ({ c, hw: w / 2, hd: d / 2, rot })

/** Corners counter-clockwise, optionally grown (or shrunk, negative) on every side. */
export function corners(r: Rect, grow = 0): P2[] {
  const { x, front } = axes(r.rot)
  const hw = r.hw + grow, hd = r.hd + grow
  return ([[-hw, hd], [hw, hd], [hw, -hd], [-hw, -hd]] as P2[]).map(([a, b]) => add(add(r.c, mul(x, a)), mul(front, b)))
}

/** Whether two rectangles overlap by more than `eps` (separating axis test on shrunk boxes). */
export function rectsOverlap(a: Rect, b: Rect, eps = 0.004): boolean {
  const ax = axes(a.rot), bx = axes(b.rot)
  const d = sub(b.c, a.c)
  const ahw = a.hw - eps, ahd = a.hd - eps, bhw = b.hw - eps, bhd = b.hd - eps
  if (ahw <= 0 || ahd <= 0 || bhw <= 0 || bhd <= 0) return false
  for (const u of [ax.x, ax.front, bx.x, bx.front]) {
    const ra = ahw * Math.abs(dot(ax.x, u)) + ahd * Math.abs(dot(ax.front, u))
    const rb = bhw * Math.abs(dot(bx.x, u)) + bhd * Math.abs(dot(bx.front, u))
    if (Math.abs(dot(d, u)) >= ra + rb) return false
  }
  return true
}

/** Whether the rectangle lies inside the polygon (which may be concave), with `eps` of slack at the walls. */
export function rectInside(r: Rect, poly: P2[], eps = 0.004): boolean {
  const cs = corners(r, -eps)
  for (const c of cs) if (!pointInPolygon(c, poly)) return false
  for (let i = 0; i < 4; i++) {
    const a = cs[i], b = cs[(i + 1) % 4]
    for (let j = 0; j < poly.length; j++) if (segmentsCross(a, b, poly[j], poly[(j + 1) % poly.length])) return false
  }
  // a concave corner of the room poking into the rectangle without crossing an edge properly
  for (const p of poly) if (pointInRect(p, r, -eps - 1e-6)) return false
  return true
}

/** Whether a point is inside the rectangle grown by `grow`. */
export function pointInRect(p: P2, r: Rect, grow = 0): boolean {
  const { x, front } = axes(r.rot)
  const d = sub(p, r.c)
  return Math.abs(dot(d, x)) < r.hw + grow && Math.abs(dot(d, front)) < r.hd + grow
}

/** Distance from a point to the rectangle, 0 inside it. */
export function distPointRect(p: P2, r: Rect): number {
  const { x, front } = axes(r.rot)
  const d = sub(p, r.c)
  const dx = Math.max(0, Math.abs(dot(d, x)) - r.hw), dy = Math.max(0, Math.abs(dot(d, front)) - r.hd)
  return Math.hypot(dx, dy)
}

/** The rectangle of depth `depth` in front of `r`, as wide as `r` plus `widen` on each side. */
export function frontZone(r: Rect, depth: number, widen = 0): Rect {
  const { front } = axes(r.rot)
  return { c: add(r.c, mul(front, r.hd + depth / 2)), hw: r.hw + widen, hd: depth / 2, rot: r.rot }
}

/** Deterministic pseudo-random numbers (mulberry32). */
export function rng(seed: number) {
  let a = (seed | 0) >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
