// Small plane geometry the map sources need and core/model does not have: the smallest rectangle
// around a footprint, clipping to the map's square, joining the pieces of a multipolygon ring.
// Pure functions on P2 in metres.
import { centroid, polygonArea, rotate, signedArea, type P2 } from '../model'

/** The smallest-area rectangle around a polygon, found over the directions of its hull edges. */
export interface Rect {
  center: P2
  /** along `angleDeg` */
  length: number
  /** across it */
  width: number
  /** direction of the longer side, degrees counter-clockwise from +x, 0 <= angleDeg < 180 */
  angleDeg: number
}

const cross3 = (o: P2, a: P2, b: P2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

function hull(points: P2[]): P2[] {
  const pts = [...points].sort((p, q) => p[0] - q[0] || p[1] - q[1])
  if (pts.length < 3) return pts
  const lower: P2[] = [], upper: P2[] = []
  for (const p of pts) {
    while (lower.length >= 2 && cross3(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop()
    lower.push(p)
  }
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i]
    while (upper.length >= 2 && cross3(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop()
    upper.push(p)
  }
  lower.pop(); upper.pop()
  return [...lower, ...upper]
}

export const normAngle180 = (deg: number) => ((deg % 180) + 180) % 180

export function minAreaRect(polygon: P2[]): Rect | null {
  const h = hull(polygon)
  if (h.length < 3) return null
  let best: Rect | null = null
  let bestArea = Infinity
  for (let i = 0; i < h.length; i++) {
    const a = h[i], b = h[(i + 1) % h.length]
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0])
    const c = Math.cos(ang), s = Math.sin(ang)
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity
    for (const p of h) {
      const u = p[0] * c + p[1] * s, v = -p[0] * s + p[1] * c
      if (u < minU) minU = u
      if (u > maxU) maxU = u
      if (v < minV) minV = v
      if (v > maxV) maxV = v
    }
    const area = (maxU - minU) * (maxV - minV)
    if (area < bestArea - 1e-9) {
      bestArea = area
      const cu = (minU + maxU) / 2, cv = (minV + maxV) / 2
      const center: P2 = [cu * c - cv * s, cu * s + cv * c]
      const du = maxU - minU, dv = maxV - minV
      const deg = (ang * 180) / Math.PI
      best = du >= dv
        ? { center, length: du, width: dv, angleDeg: normAngle180(deg) }
        : { center, length: dv, width: du, angleDeg: normAngle180(deg + 90) }
    }
  }
  return best
}

/** A rectangle as a polygon, counter-clockwise. */
export function rectPolygon(center: P2, length: number, width: number, angleDeg: number): P2[] {
  const hl = length / 2, hw = width / 2
  return ([[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]] as P2[]).map(p => {
    const r = rotate(p, angleDeg)
    return [r[0] + center[0], r[1] + center[1]] as P2
  })
}

/** An axis-aligned square box: [minX, minY, maxX, maxY]. */
export type Box = [number, number, number, number]

/** Sutherland-Hodgman against the box. Works for any polygon; a concave one may get edges along the box. */
export function clipPolygonToBox(polygon: P2[], box: Box): P2[] {
  let out = polygon
  const edges: [(p: P2) => boolean, (a: P2, b: P2) => P2][] = [
    [p => p[0] >= box[0], (a, b) => { const t = (box[0] - a[0]) / (b[0] - a[0]); return [box[0], a[1] + t * (b[1] - a[1])] }],
    [p => p[0] <= box[2], (a, b) => { const t = (box[2] - a[0]) / (b[0] - a[0]); return [box[2], a[1] + t * (b[1] - a[1])] }],
    [p => p[1] >= box[1], (a, b) => { const t = (box[1] - a[1]) / (b[1] - a[1]); return [a[0] + t * (b[0] - a[0]), box[1]] }],
    [p => p[1] <= box[3], (a, b) => { const t = (box[3] - a[1]) / (b[1] - a[1]); return [a[0] + t * (b[0] - a[0]), box[3]] }],
  ]
  for (const [inside, cut] of edges) {
    if (out.length === 0) break
    const input = out
    out = []
    for (let i = 0; i < input.length; i++) {
      const cur = input[i], prev = input[(i + input.length - 1) % input.length]
      if (inside(cur)) {
        if (!inside(prev)) out.push(cut(prev, cur))
        out.push(cur)
      } else if (inside(prev)) out.push(cut(prev, cur))
    }
  }
  return out
}

/** A polyline cut to the box: the pieces inside, each at least two points (Liang-Barsky per segment). */
export function clipPolylineToBox(line: P2[], box: Box): P2[][] {
  const pieces: P2[][] = []
  let cur: P2[] = []
  const flush = () => { if (cur.length >= 2) pieces.push(cur); cur = [] }
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i], b = line[i + 1]
    const dx = b[0] - a[0], dy = b[1] - a[1]
    let t0 = 0, t1 = 1
    const p = [-dx, dx, -dy, dy], q = [a[0] - box[0], box[2] - a[0], a[1] - box[1], box[3] - a[1]]
    let visible = true
    for (let k = 0; k < 4; k++) {
      if (p[k] === 0) { if (q[k] < 0) { visible = false; break } continue }
      const t = q[k] / p[k]
      if (p[k] < 0) { if (t > t1) { visible = false; break } if (t > t0) t0 = t }
      else { if (t < t0) { visible = false; break } if (t < t1) t1 = t }
    }
    if (!visible) { flush(); continue }
    const s: P2 = [a[0] + t0 * dx, a[1] + t0 * dy], e: P2 = [a[0] + t1 * dx, a[1] + t1 * dy]
    const last = cur[cur.length - 1]
    if (!last || t0 > 0 || Math.abs(last[0] - s[0]) > 1e-9 || Math.abs(last[1] - s[1]) > 1e-9) { flush(); cur.push(s) }
    cur.push(e)
    if (t1 < 1) flush()
  }
  flush()
  return pieces
}

/** Drops a repeated closing point and consecutive duplicates. */
export function openRing(points: P2[]): P2[] {
  const out: P2[] = []
  for (const p of points) {
    const last = out[out.length - 1]
    if (!last || Math.abs(last[0] - p[0]) > 1e-9 || Math.abs(last[1] - p[1]) > 1e-9) out.push(p)
  }
  if (out.length > 1) {
    const a = out[0], b = out[out.length - 1]
    if (Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9) out.pop()
  }
  return out
}

/**
 * Joins open pieces into closed rings by matching end points (the members of a multipolygon
 * relation). Pieces that never close are dropped. Each piece is a list of keys (node ids or
 * rounded coordinates) and its points.
 */
export function joinRings<T>(pieces: T[][], same: (a: T, b: T) => boolean): T[][] {
  const rest = pieces.filter(p => p.length >= 2).map(p => [...p])
  const rings: T[][] = []
  while (rest.length > 0) {
    let ring = rest.shift()!
    let grown = true
    while (!same(ring[0], ring[ring.length - 1]) && grown) {
      grown = false
      for (let i = 0; i < rest.length; i++) {
        const p = rest[i]
        const end = ring[ring.length - 1]
        if (same(end, p[0])) ring = [...ring, ...p.slice(1)]
        else if (same(end, p[p.length - 1])) ring = [...ring, ...[...p].reverse().slice(1)]
        else if (same(ring[0], p[p.length - 1])) ring = [...p, ...ring.slice(1)]
        else if (same(ring[0], p[0])) ring = [...[...p].reverse(), ...ring.slice(1)]
        else continue
        rest.splice(i, 1)
        grown = true
        break
      }
    }
    if (ring.length >= 4 && same(ring[0], ring[ring.length - 1])) rings.push(ring)
  }
  return rings
}

/** Points every `step` metres along a polyline, the ends included. */
export function pointsAlong(line: P2[], step: number): P2[] {
  const out: P2[] = []
  if (line.length === 0) return out
  out.push(line[0])
  let carry = 0
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i], b = line[i + 1]
    const l = Math.hypot(b[0] - a[0], b[1] - a[1])
    let s = step - carry
    while (s <= l) {
      out.push([a[0] + ((b[0] - a[0]) * s) / l, a[1] + ((b[1] - a[1]) * s) / l])
      s += step
    }
    carry = l - (s - step)
  }
  const last = line[line.length - 1], prev = out[out.length - 1]
  if (Math.hypot(last[0] - prev[0], last[1] - prev[1]) > step * 0.4) out.push(last)
  return out
}

export { centroid, polygonArea, signedArea }
