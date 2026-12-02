// The outline of a floor (the outer face of its outer walls) when the project does not give one.
// Pure functions.
import type { P2 } from './geometry'

interface Seg { a: P2; b: P2; thickness: number }

const sub = (a: P2, b: P2): P2 => [a[0] - b[0], a[1] - b[1]]
const cross = (a: P2, b: P2) => a[0] * b[1] - a[1] * b[0]
const dist = (a: P2, b: P2) => Math.hypot(a[0] - b[0], a[1] - b[1])
const unit = (a: P2, b: P2): P2 => { const l = dist(a, b) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l] }

/** Where the lines p + t·d and q + u·e cross, or null when they are parallel. */
function cross2(p: P2, d: P2, q: P2, e: P2): P2 | null {
  const den = cross(d, e)
  if (Math.abs(den) < 1e-9) return null
  const t = cross(sub(q, p), e) / den
  return [p[0] + d[0] * t, p[1] + d[1] * t]
}

/** Convex hull (monotone chain), counter-clockwise. */
export function convexHull(points: P2[]): P2[] {
  const pts = [...points].sort((p, q) => p[0] - q[0] || p[1] - q[1])
  if (pts.length < 3) return pts
  const half = (list: P2[]) => {
    const h: P2[] = []
    for (const p of list) {
      while (h.length >= 2 && cross(sub(h[h.length - 1], h[h.length - 2]), sub(p, h[h.length - 1])) <= 0) h.pop()
      h.push(p)
    }
    h.pop()
    return h
  }
  return [...half(pts), ...half(pts.reverse())]
}

/**
 * The outer face of a closed ring of outer walls, given as centre lines with thickness. The walls
 * may meet at their centre lines or stop at each other's faces, in any order and direction.
 * Returns null when the walls do not form one closed ring.
 */
export function ringOutline(walls: Seg[]): P2[] | null {
  const ws = walls.filter(w => dist(w.a, w.b) > 1e-6)
  if (ws.length < 3) return null
  const used = new Array(ws.length).fill(false)
  // each step: the wall and whether it is walked from a to b
  const chain: { w: Seg; fwd: boolean }[] = [{ w: ws[0], fwd: true }]
  used[0] = true
  const tail = (s: { w: Seg; fwd: boolean }) => (s.fwd ? s.w.b : s.w.a)
  const head = (s: { w: Seg; fwd: boolean }) => (s.fwd ? s.w.a : s.w.b)
  for (;;) {
    const cur = chain[chain.length - 1], end = tail(cur)
    let best = -1, bestFwd = true, bd = Infinity
    ws.forEach((w, i) => {
      if (used[i]) return
      const reach = Math.max(w.thickness, cur.w.thickness) + 0.15
      const da = dist(w.a, end), db = dist(w.b, end)
      if (da <= reach && da < bd) { best = i; bestFwd = true; bd = da }
      if (db <= reach && db < bd) { best = i; bestFwd = false; bd = db }
    })
    if (best < 0) break
    used[best] = true
    chain.push({ w: ws[best], fwd: bestFwd })
  }
  const first = chain[0], last = chain[chain.length - 1]
  if (chain.length < 3 || used.some(u => !u) || dist(tail(last), head(first)) > Math.max(first.w.thickness, last.w.thickness) + 0.15) return null

  // corners of the centre lines, to find which side is out
  const n = chain.length
  const dirs = chain.map(s => unit(head(s), tail(s)))
  const centre: P2[] = chain.map((s, i) => {
    const j = (i + 1) % n
    return cross2(tail(s), dirs[i], head(chain[j]), dirs[j]) ?? [(tail(s)[0] + head(chain[j])[0]) / 2, (tail(s)[1] + head(chain[j])[1]) / 2]
  })
  let area = 0
  for (let i = 0; i < n; i++) { const p = centre[i], q = centre[(i + 1) % n]; area += p[0] * q[1] - q[0] * p[1] }
  if (Math.abs(area) < 1e-6) return null
  // on a counter-clockwise ring the outside is to the right of the walking direction
  const side = area > 0 ? 1 : -1
  const out = (i: number): P2 => [dirs[i][1] * side, -dirs[i][0] * side]
  const face = (i: number, p: P2): P2 => { const o = out(i), h = chain[i].w.thickness / 2; return [p[0] + o[0] * h, p[1] + o[1] * h] }
  const poly: P2[] = []
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    const x = cross2(face(i, tail(chain[i])), dirs[i], face(j, head(chain[j])), dirs[j])
    if (x) poly.push(x)
    else {
      // two pieces in one line: a step where their thickness differs
      const p = face(i, tail(chain[i])), q = face(j, head(chain[j]))
      if (dist(p, q) > 1e-4) poly.push(p, q)
    }
  }
  const r = (v: number) => Math.round(v * 1e6) / 1e6
  return poly.length >= 3 ? poly.map(p => [r(p[0]), r(p[1])] as P2) : null
}

/** The four corners of a wall's box in plan. */
export function wallBox(w: Seg): P2[] {
  const u = unit(w.a, w.b), h = w.thickness / 2
  const o: P2 = [-u[1] * h, u[0] * h]
  return [[w.a[0] + o[0], w.a[1] + o[1]], [w.b[0] + o[0], w.b[1] + o[1]], [w.b[0] - o[0], w.b[1] - o[1]], [w.a[0] - o[0], w.a[1] - o[1]]]
}

/**
 * The outline of a floor from its walls: the outer face of the ring of outer walls when they
 * close, else the convex hull of every wall (a rough but closed shape, so the floor and the
 * ground under it can still be drawn). `exact` says which one it is.
 */
export function outlineFromWalls(outer: Seg[], all: Seg[]): { polygon: P2[]; exact: boolean } | null {
  const ring = ringOutline(outer)
  if (ring) return { polygon: ring, exact: true }
  const pts = (all.length ? all : outer).flatMap(wallBox)
  const hull = convexHull(pts)
  return hull.length >= 3 ? { polygon: hull, exact: false } : null
}
