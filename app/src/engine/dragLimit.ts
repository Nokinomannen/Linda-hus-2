// Keeping a dragged piece inside its room (the house build): the footprint may not leave the room's
// outline. A drag past a wall stops the piece at the wall and lets it slide along it, as a piece
// pushed against a real wall would. Works for rooms of any shape, an L-shaped hall included: no
// corner of the footprint outside the outline, and no corner of the outline inside the footprint.
// Pure: plan metres, no three.js.
import { pointInPolygon, type P2 } from './building'
import { axes, footprint } from './placement'

/**
 * How far (m) a footprint may reach over the outline: the outline is the walls' inner face, and a
 * piece flush against a wall touches it. Under the 6 mm the overlap test gives (placement.ts), so a
 * piece stopped at the wall is never told it stands in the wall.
 */
export const LIMIT_TOLERANCE = 0.004

const sub = (a: P2, b: P2): P2 => [a[0] - b[0], a[1] - b[1]]
const add = (a: P2, b: P2): P2 => [a[0] + b[0], a[1] + b[1]]
const mul = (a: P2, k: number): P2 => [a[0] * k, a[1] * k]
const dot = (a: P2, b: P2) => a[0] * b[0] + a[1] * b[1]

/** The nearest point on the outline's edges to `p`. */
function nearestOnOutline(p: P2, poly: P2[]): P2 {
  let best: P2 = poly[0], bd = Infinity
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], c = poly[(i + 1) % poly.length]
    const e = sub(c, a), L2 = dot(e, e) || 1
    const t = Math.max(0, Math.min(1, dot(sub(p, a), e) / L2))
    const q = add(a, mul(e, t))
    const d = Math.hypot(p[0] - q[0], p[1] - q[1])
    if (d < bd) { bd = d; best = q }
  }
  return best
}
const distToOutline = (p: P2, poly: P2[]) => { const q = nearestOnOutline(p, poly); return Math.hypot(p[0] - q[0], p[1] - q[1]) }
/** Inside the outline, or outside it by no more than the tolerance. */
const insideLoose = (p: P2, poly: P2[], tol: number) => pointInPolygon(p, poly) || distToOutline(p, poly) <= tol

/** Where a corner of the outline lies in the footprint's own frame (x across the width, y to its front). */
function local(p: P2, at: P2, rot: number): P2 {
  const { x, front } = axes(rot)
  const d = sub(p, at)
  return [dot(d, x), dot(d, front)]
}

/** Whether a footprint of `size` at `at`, turned `rot`, lies within the outline. */
export function fitsIn(poly: P2[], size: [number, number], at: P2, rot: number, tol = LIMIT_TOLERANCE): boolean {
  const fp = footprint({ size }, { at, rot })
  if (!fp.every(c => insideLoose(c, poly, tol))) return false
  const hw = size[0] / 2 - tol, hd = size[1] / 2 - tol
  return !poly.some(v => { const [lx, ly] = local(v, at, rot); return Math.abs(lx) < hw && Math.abs(ly) < hd })
}

/** One step out of the walls: the largest push that brings a corner back in, or an inner corner of the room out of the piece. */
function pushOut(poly: P2[], size: [number, number], at: P2, rot: number, tol: number): P2 | null {
  let best: P2 | null = null, bl = 0
  for (const c of footprint({ size }, { at, rot })) {
    if (insideLoose(c, poly, tol)) continue
    const q = nearestOnOutline(c, poly)
    const d = sub(q, c), L = Math.hypot(d[0], d[1])
    // a hair further, so the corner ends inside rather than on the line
    const step = L > 1e-9 ? mul(d, (L + 0.001) / L) : d
    if (L > bl) { bl = L; best = step }
  }
  const { x, front } = axes(rot)
  const hw = size[0] / 2, hd = size[1] / 2
  for (const v of poly) {
    const [lx, ly] = local(v, at, rot)
    if (Math.abs(lx) >= hw - tol || Math.abs(ly) >= hd - tol) continue
    // the shortest way to have the corner on the footprint's edge: across or along the piece
    const tx = lx - Math.sign(lx || 1) * (hw + 0.001), ty = ly - Math.sign(ly || 1) * (hd + 0.001)
    const step = Math.abs(tx) < Math.abs(ty) ? mul(x, tx) : mul(front, ty)
    const L = Math.hypot(step[0], step[1])
    if (L > bl) { bl = L; best = step }
  }
  return best
}

/**
 * The place a dragged piece goes when the finger asks for `want`: `want` itself when the piece fits
 * there, else the nearest place against the walls (so it slides along them), else as far toward
 * `want` from `from` (its last good place) as it fits. `pushed` is how far the finger is past the
 * wall, in metres. A piece that did not fit where it started (an outline that misses part of a room)
 * is left free.
 */
export function limitPose(poly: P2[], size: [number, number], rot: number, want: P2, from: P2, tol = LIMIT_TOLERANCE): { at: P2; pushed: number } {
  if (poly.length < 3 || fitsIn(poly, size, want, rot, tol)) return { at: want, pushed: 0 }
  if (!fitsIn(poly, size, from, rot, tol)) return { at: want, pushed: 0 }
  let at = want
  for (let k = 0; k < 8; k++) {
    const step = pushOut(poly, size, at, rot, tol)
    if (!step) break
    at = add(at, step)
    if (fitsIn(poly, size, at, rot, tol)) return { at, pushed: Math.hypot(want[0] - at[0], want[1] - at[1]) }
  }
  // no slide found: as far along the way as it fits
  let lo = 0, hi = 1
  for (let i = 0; i < 24; i++) {
    const m = (lo + hi) / 2
    if (fitsIn(poly, size, add(from, mul(sub(want, from), m)), rot, tol)) lo = m
    else hi = m
  }
  const end = add(from, mul(sub(want, from), lo))
  return { at: end, pushed: Math.hypot(want[0] - end[0], want[1] - end[1]) }
}

/**
 * A footprint that reaches through the walls (a piece turned against a wall, nudged into it) moved
 * back inside the outline by the least amount; null when no such place is found near.
 */
export function pushInside(poly: P2[], size: [number, number], at: P2, rot: number, tol = LIMIT_TOLERANCE): P2 | null {
  if (poly.length < 3 || fitsIn(poly, size, at, rot, tol)) return at
  let p = at
  for (let k = 0; k < 10; k++) {
    const step = pushOut(poly, size, p, rot, tol)
    if (!step) break
    p = add(p, step)
    if (fitsIn(poly, size, p, rot, tol)) return p
  }
  return null
}

/**
 * A room's outline with the columns that stand against its walls (a pilaster under an arch) cut out
 * of it as notches, so a piece kept inside the outline stops at the column as it does at the wall.
 * A column is axis-aligned (`at` its middle, `size` across x and y); one that stands free in the
 * room or outside it leaves the outline as it is.
 */
export function carveColumns(poly: P2[], columns: { at: P2; size: [number, number] }[], touch = 0.03): P2[] {
  let out = poly
  for (const c of columns) {
    if (!pointInPolygon(c.at, out)) continue
    const hx = c.size[0] / 2, hy = c.size[1] / 2
    const corners: P2[] = [[c.at[0] - hx, c.at[1] - hy], [c.at[0] + hx, c.at[1] - hy], [c.at[0] + hx, c.at[1] + hy], [c.at[0] - hx, c.at[1] + hy]]
    for (let i = 0; i < out.length; i++) {
      const a = out[i], e = sub(out[(i + 1) % out.length], a)
      const L = Math.hypot(e[0], e[1])
      if (L < 1e-6) continue
      const u = mul(e, 1 / L)
      let n: P2 = [-u[1], u[0]]
      // the normal toward the column (into the room)
      if (dot(sub(c.at, a), n) < 0) n = mul(n, -1)
      const across = corners.map(p => dot(sub(p, a), n)), along = corners.map(p => dot(sub(p, a), u))
      const near = Math.min(...across), depth = Math.max(...across)
      const s0 = Math.max(0, Math.min(...along)), s1 = Math.min(L, Math.max(...along))
      // its side on this edge, and within it
      if (Math.abs(near) > touch || s1 - s0 < 0.02 || Math.min(...along) > L || Math.max(...along) < 0) continue
      const notch: P2[] = [add(a, mul(u, s0)), add(add(a, mul(u, s0)), mul(n, depth)), add(add(a, mul(u, s1)), mul(n, depth)), add(a, mul(u, s1))]
      out = [...out.slice(0, i + 1), ...notch, ...out.slice(i + 1)]
      break
    }
  }
  return out
}
