// Small pure 2D helpers the schema needs. No three.js, no React.
import type { ConfirmedModel, HouseModel, Level, Opening, P2, Placement, Wall } from './types'

export const sub = (a: P2, b: P2): P2 => [a[0] - b[0], a[1] - b[1]]
export const add = (a: P2, b: P2): P2 => [a[0] + b[0], a[1] + b[1]]
export const mul = (a: P2, k: number): P2 => [a[0] * k, a[1] * k]
export const dot = (a: P2, b: P2) => a[0] * b[0] + a[1] * b[1]
export const cross = (a: P2, b: P2) => a[0] * b[1] - a[1] * b[0]
export const len = (a: P2) => Math.hypot(a[0], a[1])
export const dist = (a: P2, b: P2) => Math.hypot(a[0] - b[0], a[1] - b[1])
export const norm = (a: P2): P2 => {
  const l = len(a)
  return l > 0 ? [a[0] / l, a[1] / l] : [1, 0]
}
/** a turned 90 degrees counter-clockwise: the left-hand normal of a direction */
export const perp = (a: P2): P2 => [-a[1], a[0]]
export const lerp = (a: P2, b: P2, t: number): P2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
export const midpoint = (a: P2, b: P2): P2 => lerp(a, b, 0.5)

export const deg2rad = (d: number) => (d * Math.PI) / 180
export const rad2deg = (r: number) => (r * 180) / Math.PI

/** Rotate counter-clockwise about the origin. */
export function rotate(p: P2, degrees: number): P2 {
  const r = deg2rad(degrees), c = Math.cos(r), s = Math.sin(r)
  return [p[0] * c - p[1] * s, p[0] * s + p[1] * c]
}

// ---------- segments and walls ----------

type Seg = { a: P2; b: P2 }

export const wallLength = (w: Seg) => dist(w.a, w.b)
/** Unit vector from a to b. */
export const wallDir = (w: Seg): P2 => norm(sub(w.b, w.a))
/** Unit normal to the left of a to b. */
export const wallNormal = (w: Seg): P2 => perp(wallDir(w))

/**
 * Where p is relative to a wall: s is the distance from a along the centre line, off the signed
 * distance from the centre line (positive to the left of a to b).
 */
export function projectOnWall(w: Seg, p: P2): { s: number; off: number } {
  const u = wallDir(w)
  const d = sub(p, w.a)
  return { s: dot(d, u), off: cross(u, d) }
}

/** The point at distance s from a along the wall's centre line. */
export const pointOnWall = (w: Seg, s: number): P2 => add(w.a, mul(wallDir(w), s))

/** Centre of an opening in plan. */
export const openingCenter = (wall: Wall, opening: Pick<Opening, 'offset'>): P2 => pointOnWall(wall, opening.offset)

/** The two ends of an opening in plan, the one nearer the wall's a first. */
export function openingSpan(wall: Wall, opening: Pick<Opening, 'offset' | 'width'>): [P2, P2] {
  return [pointOnWall(wall, opening.offset - opening.width / 2), pointOnWall(wall, opening.offset + opening.width / 2)]
}

/** The four corners of a wall's box in plan: a-left, b-left, b-right, a-right. */
export function wallCorners(w: Pick<Wall, 'a' | 'b' | 'thickness'>): [P2, P2, P2, P2] {
  const n = mul(wallNormal(w), w.thickness / 2)
  return [add(w.a, n), add(w.b, n), sub(w.b, n), sub(w.a, n)]
}

/** Distance from p to the segment ab, and the parameter 0..1 of the nearest point. */
export function pointSegment(p: P2, a: P2, b: P2): { d: number; t: number; at: P2 } {
  const ab = sub(b, a)
  const l2 = dot(ab, ab)
  const t = l2 > 0 ? Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2)) : 0
  const at = add(a, mul(ab, t))
  return { d: dist(p, at), t, at }
}

/**
 * Intersection of the lines through two segments. t and u are the parameters along ab and cd
 * (0 at the first point, 1 at the second). null when the lines are parallel.
 */
export function lineIntersection(a: P2, b: P2, c: P2, d: P2): { at: P2; t: number; u: number } | null {
  const r = sub(b, a), s = sub(d, c)
  const den = cross(r, s)
  if (Math.abs(den) < 1e-12) return null
  const ac = sub(c, a)
  const t = cross(ac, s) / den
  const u = cross(ac, r) / den
  return { at: add(a, mul(r, t)), t, u }
}

/** Where the segments ab and cd cross or touch, within eps metres. null when they do not. */
export function segmentIntersection(a: P2, b: P2, c: P2, d: P2, eps = 1e-9): P2 | null {
  const x = lineIntersection(a, b, c, d)
  if (!x) return null
  const et = eps / (dist(a, b) || 1), eu = eps / (dist(c, d) || 1)
  if (x.t < -et || x.t > 1 + et || x.u < -eu || x.u > 1 + eu) return null
  return x.at
}

// ---------- polygons ----------

/** Positive for counter-clockwise polygons. */
export function signedArea(poly: P2[]): number {
  let s = 0
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length]
    s += a[0] * b[1] - b[0] * a[1]
  }
  return s / 2
}

export const polygonArea = (poly: P2[]) => Math.abs(signedArea(poly))

export function polygonPerimeter(poly: P2[]): number {
  let s = 0
  for (let i = 0; i < poly.length; i++) s += dist(poly[i], poly[(i + 1) % poly.length])
  return s
}

/** The same polygon, counter-clockwise. */
export const ccw = (poly: P2[]): P2[] => (signedArea(poly) < 0 ? [...poly].reverse() : poly)

export function centroid(poly: P2[]): P2 {
  const a = signedArea(poly)
  if (Math.abs(a) < 1e-12) {
    const n = poly.length || 1
    return [poly.reduce((s, p) => s + p[0], 0) / n, poly.reduce((s, p) => s + p[1], 0) / n]
  }
  let cx = 0, cy = 0
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length]
    const k = p[0] * q[1] - q[0] * p[1]
    cx += (p[0] + q[0]) * k
    cy += (p[1] + q[1]) * k
  }
  return [cx / (6 * a), cy / (6 * a)]
}

export function pointInPolygon(p: P2, poly: P2[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j]
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** Distance from p to the nearest edge of the polygon. */
export function distanceToPolygonEdge(p: P2, poly: P2[]): number {
  let best = Infinity
  for (let i = 0; i < poly.length; i++) best = Math.min(best, pointSegment(p, poly[i], poly[(i + 1) % poly.length]).d)
  return best
}

/** True when two edges that do not share a corner cross each other. */
export function isSelfIntersecting(poly: P2[]): boolean {
  const n = poly.length
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue
      const a = poly[i], b = poly[(i + 1) % n], c = poly[j], d = poly[(j + 1) % n]
      const x = lineIntersection(a, b, c, d)
      if (x && x.t > 1e-9 && x.t < 1 - 1e-9 && x.u > 1e-9 && x.u < 1 - 1e-9) return true
    }
  }
  return false
}

export interface BBox { minX: number; minY: number; maxX: number; maxY: number }

export function bboxOf(points: P2[]): BBox {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const [x, y] of points) {
    if (x < minX) minX = x
    if (y < minY) minY = y
    if (x > maxX) maxX = x
    if (y > maxY) maxY = y
  }
  return { minX, minY, maxX, maxY }
}

/** A point that is certainly inside the polygon (the centroid when it is inside, else a scan-line midpoint). */
export function interiorPoint(poly: P2[]): P2 {
  const c = centroid(poly)
  if (pointInPolygon(c, poly)) return c
  const bb = bboxOf(poly)
  for (const f of [0.5, 0.25, 0.75, 0.125, 0.875, 0.375, 0.625]) {
    const y = bb.minY + (bb.maxY - bb.minY) * f
    const xs: number[] = []
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length]
      if ((a[1] > y) !== (b[1] > y)) xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]))
    }
    xs.sort((p, q) => p - q)
    let best: P2 | null = null, width = 0
    for (let i = 0; i + 1 < xs.length; i += 2) {
      if (xs[i + 1] - xs[i] > width) { width = xs[i + 1] - xs[i]; best = [(xs[i] + xs[i + 1]) / 2, y] }
    }
    if (best) return best
  }
  return c
}

// ---------- frames ----------

/** A house-frame point in the site frame. */
export function houseToSite(placement: Pick<Placement, 'position' | 'rotationDeg'>, p: P2): P2 {
  return add(rotate(p, placement.rotationDeg), placement.position)
}

/** A site-frame point in the house frame. */
export function siteToHouse(placement: Pick<Placement, 'position' | 'rotationDeg'>, p: P2): P2 {
  return rotate(sub(p, placement.position), -placement.rotationDeg)
}

/**
 * Compass north in the house frame, degrees clockwise from the house's +y. With a site, the site
 * frame and the placement decide; without one, the house frame's own value. null: unknown.
 */
export function houseNorthDeg(model: Pick<ConfirmedModel, 'house' | 'site'>): number | null {
  if (model.site) return model.site.frame.northDeg + model.site.placement.rotationDeg
  return model.house.frame.northDeg
}

// ---------- lookups ----------

export const levelById = (house: HouseModel, id: string): Level | undefined => house.levels.find(l => l.id === id)
export const wallById = (level: Level, id: string): Wall | undefined => level.walls.find(w => w.id === id)

/** z in the house frame of a level's flat ceiling. */
export const levelCeilingZ = (level: Pick<Level, 'elevation' | 'ceilingHeight'>) => level.elevation + level.ceilingHeight

/** Bounding box of everything drawn on the house's levels (walls with their thickness, footprint). */
export function houseBBox(house: HouseModel): BBox {
  const pts: P2[] = [...(house.footprint?.polygon ?? [])]
  for (const l of house.levels) {
    if (l.outline) pts.push(...l.outline)
    for (const w of l.walls) pts.push(...wallCorners(w))
  }
  return pts.length ? bboxOf(pts) : { minX: 0, minY: 0, maxX: 0, maxY: 0 }
}
