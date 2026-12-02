// Step polygons for the usual stair shapes, for the tools that write a project: a straight flight,
// a U stair with winders round a post, and a spiral stair. Pure functions, plan metres.
//
// What the engine needs of explicit steps (engine/Stair.tsx): the steps come in order from the
// bottom, consecutive steps share an edge (the nosing of the upper one), `top` is the tread's
// height above the floor the stair starts on, and the last step is one riser below the floor it
// reaches. The well is the hole in the upper floor; one of its corners is an end of the first nosing.
import type { P2 } from './geometry'

export interface StairStepPolygon { polygon: P2[]; top: number }

export interface StairParts {
  steps: StairStepPolygon[]
  /** the hole in the floor the stair reaches */
  well: P2[]
  /** the centre support: the mittvang of a U stair, the pole of a spiral */
  post?: P2[]
  /** guard railings on the floor the stair reaches */
  railings: [P2, P2][]
}

const r4 = (v: number) => Math.round(v * 1e4) / 1e4
const pt = (x: number, y: number): P2 => [r4(x), r4(y)]

/**
 * A straight flight. `foot` is the left end of the first nosing seen walking up, `dir` the unit
 * direction of travel going up (in plan), `width` extends to the right of it. `treads` steps of
 * depth `going`; the flight has treads + 1 risers over `rise`. The engine hangs the handrail on
 * the wall the well's first corner is on: the left one seen walking up, or the right with `rail`.
 */
export function straightStair(o: { foot: P2; dir: P2; width: number; going: number; treads: number; rise: number; rail?: 'left' | 'right' }): StairParts {
  const l = Math.hypot(o.dir[0], o.dir[1]) || 1
  const u: P2 = [o.dir[0] / l, o.dir[1] / l], right: P2 = [u[1], -u[0]]
  const at = (s: number, w: number) => pt(o.foot[0] + u[0] * s + right[0] * w, o.foot[1] + u[1] * s + right[1] * w)
  const riser = o.rise / (o.treads + 1)
  const steps: StairStepPolygon[] = []
  for (let k = 0; k < o.treads; k++) {
    // counter-clockwise: the right of the direction of travel is clockwise from it
    steps.push({ polygon: [at(k * o.going, o.width), at((k + 1) * o.going, o.width), at((k + 1) * o.going, 0), at(k * o.going, 0)], top: r4((k + 1) * riser) })
  }
  const L = o.treads * o.going
  const well = o.rail === 'right' ? [at(0, o.width), at(L, o.width), at(L, 0), at(0, 0)] : [at(0, 0), at(L, 0), at(L, o.width), at(0, o.width)]
  return { steps, well, railings: [] }
}

/**
 * A U stair with winders in a rectangular well: up the first run with the outer wall on the left,
 * `winders` (odd, at least 3) steps round the far end of the post, and back down the plan along
 * the second run. Both runs have `runTreads` steps, so the first nosing and the arrival lie on the
 * same line (the well's near edge).
 *
 * `origin` is the well's corner at the foot of the first run on its outer side, `dir` the unit
 * direction the first run climbs in, and the second run lies to the right of the first (`turn`
 * 'right') or to its left. The well is 2 * runWidth + postWidth wide and runTreads * going +
 * turnDepth deep.
 */
export function uWinderStair(o: {
  origin: P2; dir: P2; turn: 'right' | 'left'; runWidth: number; postWidth: number; going: number; runTreads: number
  winders: number; turnDepth: number; rise: number
}): StairParts {
  const l = Math.hypot(o.dir[0], o.dir[1]) || 1
  const u: P2 = [o.dir[0] / l, o.dir[1] / l]
  const side: P2 = o.turn === 'right' ? [u[1], -u[0]] : [-u[1], u[0]]
  // local frame: s along the first run, w across towards the second run
  const at = (s: number, w: number) => pt(o.origin[0] + u[0] * s + side[0] * w, o.origin[1] + u[1] * s + side[1] * w)
  const W = 2 * o.runWidth + o.postWidth, run = o.runTreads * o.going, D = run + o.turnDepth
  const w1 = o.runWidth, w2 = o.runWidth + o.postWidth
  const treads = 2 * o.runTreads + o.winders
  const riser = o.rise / (treads + 1)
  const steps: StairStepPolygon[] = []
  const push = (poly: P2[]) => steps.push({ polygon: poly, top: r4((steps.length + 1) * riser) })
  for (let k = 0; k < o.runTreads; k++) push([at(k * o.going, 0), at(k * o.going, w1), at((k + 1) * o.going, w1), at((k + 1) * o.going, 0)])
  // the winders: a fan from the two far corners of the post to points on the three walls of the turn
  const half = (o.winders - 1) / 2
  // boundary of the turn from the first run's side round to the second's, as a path
  const path: P2[] = [[run, 0], [D, 0], [D, W], [run, W]]
  const lens = path.slice(1).map((p, i) => Math.hypot(p[0] - path[i][0], p[1] - path[i][1]))
  const total = lens.reduce((a, c) => a + c, 0)
  const along = (d: number): P2 => {
    let acc = 0
    for (let i = 0; i < lens.length; i++) {
      if (d <= acc + lens[i] + 1e-9) { const t = (d - acc) / (lens[i] || 1); return [path[i][0] + (path[i + 1][0] - path[i][0]) * t, path[i][1] + (path[i + 1][1] - path[i][1]) * t] }
      acc += lens[i]
    }
    return path[path.length - 1]
  }
  // where each radial line meets the boundary: the middle winder spans the far wall's middle
  const cuts: P2[] = []
  for (let k = 0; k <= o.winders; k++) cuts.push(along((total * k) / o.winders))
  const corners = [lens[0], lens[0] + lens[1]]
  for (let k = 0; k < o.winders; k++) {
    const d0 = (total * k) / o.winders, d1 = (total * (k + 1)) / o.winders
    const mids = corners.filter(c => c > d0 + 1e-9 && c < d1 - 1e-9).map(along)
    const far = [cuts[k], ...mids, cuts[k + 1]].map(p => at(p[0], p[1]))
    const a1 = at(run, w1), a2 = at(run, w2)
    // before the middle the winder turns round the first corner of the post, after it round the second
    push(k < half ? [a1, ...far] : k > half ? [a2, ...far] : [a1, ...far, a2])
  }
  for (let k = o.runTreads - 1; k >= 0; k--) push([at((k + 1) * o.going, w2), at((k + 1) * o.going, W), at(k * o.going, W), at(k * o.going, w2)])
  // every polygon counter-clockwise
  for (const st of steps) if (signedArea(st.polygon) < 0) st.polygon.reverse()
  const well = [at(0, 0), at(D, 0), at(D, W), at(0, W)]
  if (signedArea(well) < 0) well.reverse()
  const post = [at(0, w1), at(run, w1), at(run, w2), at(0, w2)]
  if (signedArea(post) < 0) post.reverse()
  return {
    steps, well, post,
    // the floor's edge over the first run, and the open side of the second run over the post
    railings: [[at(0, 0), at(0, w1)], [at(run, w2), at(0, w2)]],
  }
}

function signedArea(poly: P2[]) {
  let s = 0
  for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; s += a[0] * b[1] - b[0] * a[1] }
  return s / 2
}

/**
 * A spiral stair: `treads` wedge steps round a pole, climbing counter-clockwise (or clockwise)
 * from the direction `startDeg` (degrees counter-clockwise from +x) through `sweepDeg`, which must
 * stay under 360 so that no step lies over another in plan. The sector that is left is the landing
 * on the floor above, and the way in to the first step on the floor below.
 *
 * The outer edge of each step is an arc drawn as `arcSegments` chords. The well is the swept
 * sector; the railings guard its rim and the open radial edge over the first step on the floor above.
 */
export function spiralStair(o: {
  centre: P2; radius: number; postRadius: number; startDeg: number; sweepDeg: number; treads: number; rise: number
  clockwise?: boolean; arcSegments?: number; postSides?: number
}): StairParts {
  if (!(o.sweepDeg > 0 && o.sweepDeg < 360)) throw new Error('A spiral stair must sweep more than 0 and less than 360 degrees.')
  const sign = o.clockwise ? -1 : 1
  const seg = Math.max(1, Math.round(o.arcSegments ?? 2))
  const rad = (d: number) => (d * Math.PI) / 180
  const on = (r: number, deg: number) => pt(o.centre[0] + r * Math.cos(rad(deg)), o.centre[1] + r * Math.sin(rad(deg)))
  const stepDeg = o.sweepDeg / o.treads
  const riser = o.rise / (o.treads + 1)
  const steps: StairStepPolygon[] = []
  for (let k = 0; k < o.treads; k++) {
    const a0 = o.startDeg + sign * k * stepDeg, a1 = o.startDeg + sign * (k + 1) * stepDeg
    const outer: P2[] = []
    for (let j = 0; j <= seg; j++) outer.push(on(o.radius, a0 + ((a1 - a0) * j) / seg))
    // inner edge on the pole, then out along the nosing, round the rim and back in
    const poly = [on(o.postRadius, a0), ...outer, on(o.postRadius, a1)]
    if (signedArea(poly) < 0) poly.reverse()
    steps.push({ polygon: poly, top: r4((k + 1) * riser) })
  }
  const sides = Math.max(6, o.postSides ?? 12)
  const post: P2[] = []
  for (let j = 0; j < sides; j++) post.push(on(o.postRadius, (360 * j) / sides))
  // the well: the swept sector out to the rim, from the first nosing round to the arrival
  const rim: P2[] = []
  for (let k = 0; k < o.treads; k++) for (let j = k === 0 ? 0 : 1; j <= seg; j++) rim.push(on(o.radius, o.startDeg + sign * (k + j / seg) * stepDeg))
  const well = [...rim, pt(o.centre[0], o.centre[1])]
  const railings: [P2, P2][] = []
  // the rim, a chord for each step, and the radial edge over the first step
  const stride = seg
  for (let i = 0; i + 1 < rim.length; i += stride) railings.push([rim[i], rim[Math.min(rim.length - 1, i + stride)]])
  railings.push([pt(o.centre[0], o.centre[1]), rim[0]])
  if (signedArea(well) < 0) well.reverse()
  return { steps, well, post, railings }
}

/**
 * The treads of a straight flight outdoors, from the top down. `top` is the edge where the flight
 * meets the surface it reaches (at topZ); the flight runs down to the right of top[0] → top[1],
 * square to it, to bottomZ. The surface at the top is the highest tread, so a flight of n risers
 * has n - 1 treads here. `risers` absent: as few as keep each at most 0.18 high.
 */
export function outdoorTreads(top: [P2, P2], topZ: number, bottomZ: number, going = 0.28, risers?: number): StairStepPolygon[] {
  const rise = topZ - bottomZ
  const L = Math.hypot(top[1][0] - top[0][0], top[1][1] - top[0][1])
  if (!(rise > 0.02) || L < 1e-6) return []
  const n = Math.max(1, Math.round(risers ?? Math.ceil(rise / 0.18 - 1e-9)))
  const u: P2 = [(top[1][0] - top[0][0]) / L, (top[1][1] - top[0][1]) / L]
  const down: P2 = [u[1], -u[0]]
  const at = (p: P2, d: number): P2 => pt(p[0] + down[0] * d, p[1] + down[1] * d)
  const out: StairStepPolygon[] = []
  for (let k = 1; k < n; k++) out.push({ polygon: [at(top[0], (k - 1) * going), at(top[0], k * going), at(top[1], k * going), at(top[1], (k - 1) * going)], top: r4(topZ - (k * rise) / n) })
  return out
}
