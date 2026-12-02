// Wall joins for drawing. Each wall is drawn as a box on its centre line, so where walls meet one
// of them must run to the corner and the other stop at its face (a butt joint): boxes that share a
// corner square flicker where their faces coincide, and boxes that stop short leave a slot of
// daylight. Hand-made data already follows this; a draft read from a drawing has centre lines that
// meet at their ends, or almost. This pass turns those into butt joints and leaves ends that
// already stop at a face alone. Pure functions.
import type { P2 } from './geometry'

export interface JoinWall { id: string; a: P2; b: P2; thickness: number }

const sub = (a: P2, b: P2): P2 => [a[0] - b[0], a[1] - b[1]]
const dot = (a: P2, b: P2) => a[0] * b[0] + a[1] * b[1]
const cross = (a: P2, b: P2) => a[0] * b[1] - a[1] * b[0]
const len = (a: P2) => Math.hypot(a[0], a[1])

export interface JoinReport { moved: number }

/**
 * Returns the walls with their ends moved into butt joints. `tolerance` is how far an end may be
 * from the wall it should meet (a gap or an overshoot) and still be joined to it.
 * Walls keep their ids, order and direction; only a and b change.
 */
export function buttJoints<T extends JoinWall>(walls: T[], tolerance = 0.08): { walls: T[]; report: JoinReport } {
  const out = walls.map(w => ({ ...w, a: [...w.a] as P2, b: [...w.b] as P2 }))
  let moved = 0
  // decide every end from the walls as given, then apply, so the result does not depend on the order
  const plan: { i: number; end: 'a' | 'b'; to: P2 }[] = []
  walls.forEach((w, i) => {
    const L = len(sub(w.b, w.a))
    if (L < 1e-6) return
    const u: P2 = [(w.b[0] - w.a[0]) / L, (w.b[1] - w.a[1]) / L]
    for (const end of ['a', 'b'] as const) {
      const e = w[end]
      // direction out of the wall at this end
      const d: P2 = end === 'b' ? u : [-u[0], -u[1]]
      let best: { to: P2; score: number } | null = null
      walls.forEach((o, j) => {
        if (j === i) return
        const Lo = len(sub(o.b, o.a))
        if (Lo < 1e-6) return
        const uo: P2 = [(o.b[0] - o.a[0]) / Lo, (o.b[1] - o.a[1]) / Lo]
        const sin = cross(u, uo)
        // walls in one line are not joined here
        if (Math.abs(sin) < 0.25) return
        const rel = sub(e, o.a)
        const s = dot(rel, uo), off = cross(uo, rel)
        const half = o.thickness / 2
        // the end must be at the other wall: within its length (a little past its ends) and near its body
        const slack = half + tolerance + w.thickness / 2
        if (s < -slack || s > Lo + slack) return
        if (Math.abs(off) > half + tolerance) return
        // where the two centre lines cross, measured from the end along the way out of this wall
        const t = cross(sub(o.a, e), uo) / cross(d, uo)
        const reachO = half / Math.abs(sin), reachW = w.thickness / 2 / Math.abs(sin)
        if (Math.abs(t) > reachO + tolerance + w.thickness) return
        const x: P2 = [e[0] + d[0] * t, e[1] + d[1] * t]
        const toThrough: P2 = [x[0] + d[0] * reachO, x[1] + d[1] * reachO]
        const toStop: P2 = [x[0] - d[0] * reachO, x[1] - d[1] * reachO]
        // how far the other wall runs past the crossing point
        const sx = dot(sub(x, o.a), uo)
        const past = Math.min(sx, Lo - sx)
        let to: P2
        if (past >= reachW + tolerance) {
          // the other wall runs on: this one stops at its face
          to = toStop
        } else {
          // a corner. A wall "covers" it when it already runs to the other's outer face.
          const coverW = -t >= reachO - 0.011
          const coverO = past >= reachW - 0.011
          // when exactly one of them covers the corner the joint is already decided; otherwise the
          // thicker wall runs through, then the longer, then the first in the list
          const rule = w.thickness > o.thickness + 1e-9 || (Math.abs(w.thickness - o.thickness) <= 1e-9 && (L > Lo + 1e-9 || (Math.abs(L - Lo) <= 1e-9 && i < j)))
          to = coverW !== coverO ? (coverW ? toThrough : toStop) : rule ? toThrough : toStop
        }
        const score = Math.abs(off)
        if (!best || score < best.score) best = { to, score }
      })
      if (best) {
        const target = (best as { to: P2 }).to
        // an end that already stops at the face (or runs to the corner) stays exactly where it is
        if (len(sub(target, e)) > 0.011) plan.push({ i, end, to: target })
      }
    }
  })
  for (const p of plan) {
    const r = (v: number) => Math.round(v * 1e6) / 1e6
    out[p.i][p.end] = [r(p.to[0]), r(p.to[1])]
    moved++
  }
  return { walls: out, report: { moved } }
}
