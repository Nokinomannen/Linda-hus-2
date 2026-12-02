// Placing things by hand: snapping furniture to a 5 cm grid and flush against walls, testing
// whether an item overlaps a wall or another item, and measuring the free distance from an item to
// the nearest wall in each direction. Pure functions in plot metres; rotations in degrees as in data.
import { newId } from '../core/model/ids'
import { add, cross, dot, itemFloor, len, mul, norm, pointInPolygon, roomOfItem, stairSolids, sub, wallDir, wallPieces, type Building, type FixtureItem, type P2 } from './building'

export interface Pose { at: P2; rot: number }

const rad = (d: number) => (d * Math.PI) / 180
const GRID = 0.05

/** An item's width axis and front direction in plan (front faces plot −y at rotation 0). */
export function axes(rot: number) {
  const t = rad(rot), c = Math.cos(t), s = Math.sin(t)
  return { x: [c, s] as P2, front: [s, -c] as P2 }
}

/** Corners of an item's footprint, counter-clockwise. */
export function footprint(it: Pick<FixtureItem, 'size'>, pose: Pose, grow = 0): P2[] {
  const { x, front } = axes(pose.rot)
  const hw = it.size[0] / 2 + grow, hd = it.size[1] / 2 + grow
  return [[-hw, hd], [hw, hd], [hw, -hd], [-hw, -hd]].map(([a, b]) => add(add(pose.at, mul(x, a)), mul(front, b)))
}

const angleDiff = (a: number, b: number) => Math.abs((((a - b) % 360) + 540) % 360 - 180)
export const normDeg = (a: number) => Math.round(((((a + 180) % 360) + 360) % 360 - 180) * 100) / 100

export interface Face { a: P2; b: P2; n: P2; wallId: string }

/**
 * Both faces of every wall on a floor, each with its outward normal, and on Entréplan the outside of
 * the stair where it stands on the floor (the lower run and the mittvang; higher steps have room below).
 */
export function wallFaces(b: Building, floorIdx: number): Face[] {
  const f = b.floors[floorIdx]
  if (!f) return []
  const out: Face[] = []
  for (const w of f.walls) {
    const u = wallDir(w)
    const n: P2 = [u[1], -u[0]]
    for (const sg of [1, -1]) {
      const nn = mul(n, sg)
      const off = mul(nn, w.thickness / 2)
      out.push({ a: add(w.a, off), b: add(w.b, off), n: nn, wallId: w.id })
    }
  }
  {
    // what of a stair stands on this floor: the steps of one that starts here, and a mittvang that reaches up past it
    const solids = stairSolids(b).filter(s => s.y0 <= f.level + 0.01 && s.y1 > f.level + 0.01)
    for (const s of solids) {
      s.poly.forEach((a, i) => {
        const c = s.poly[(i + 1) % s.poly.length]
        const u = norm(sub(c, a)), mid = mul(add(a, c), 0.5)
        let n: P2 = [u[1], -u[0]]
        if (pointInPolygon(add(mid, mul(n, 0.01)), s.poly)) n = mul(n, -1)
        // an edge against the next step is inside the stair
        if (len(sub(c, a)) < 0.02 || solids.some(o => o !== s && pointInPolygon(add(mid, mul(n, 0.02)), o.poly))) return
        out.push({ a, b: c, n, wallId: 'stair' })
      })
    }
  }
  return out
}

/**
 * Snap a pose: centre to the 5 cm grid, then, when the item's back is within 10 cm of a wall face
 * and roughly turned to it, flush against that face and square to it; a side parallel to a wall
 * within 10 cm is made flush too. `keepRot`: the user has just turned the item, so only a wall it
 * is already square to pulls it flush, and its angle stays.
 */
export function snapPose(b: Building, it: FixtureItem, pose: Pose, faces = wallFaces(b, itemFloor(b, it)), keepRot = false): { pose: Pose; wallId: string | null } {
  const w = it.size[0], d = it.size[1]
  let at: P2 = [Math.round(pose.at[0] / GRID) * GRID, Math.round(pose.at[1] / GRID) * GRID]
  let rot = pose.rot
  let wallId: string | null = null
  // wall-hung and standing items alike: back to the wall
  let best: { f: Face; dist: number; want: number; score: number } | null = null
  for (const f of faces) {
    const e = sub(f.b, f.a), L = len(e)
    if (L < 0.2) continue
    const want = normDeg((Math.atan2(f.n[0], -f.n[1]) * 180) / Math.PI)
    const dAng = angleDiff(rot, want)
    if (dAng > (keepRot ? 0.5 : 50)) continue
    const ax = axes(want)
    const back = add(pose.at, mul(ax.front, -d / 2))
    const dist = dot(sub(back, f.a), f.n)
    if (dist < -Math.min(d / 2, 0.15) || dist > 0.1) continue
    const s = dot(sub(pose.at, f.a), norm(e))
    if (s < -w / 2 + 0.05 || s > L + w / 2 - 0.05) continue
    const score = Math.abs(dist) + dAng / 600
    if (!best || score < best.score) best = { f, dist, want, score }
  }
  if (best) {
    rot = best.want
    const ax = axes(rot)
    const back = add(at, mul(ax.front, -d / 2))
    at = sub(at, mul(best.f.n, dot(sub(back, best.f.a), best.f.n)))
    wallId = best.f.wallId
  }
  // sides flush against walls they are parallel to
  const ax = axes(rot)
  for (const side of [1, -1]) {
    const dir = mul(ax.x, side)
    const edge = add(at, mul(dir, w / 2))
    let pick: { f: Face; dist: number } | null = null
    for (const f of faces) {
      if (dot(f.n, dir) > -0.995) continue
      const dist = dot(sub(edge, f.a), f.n)
      if (dist < -0.05 || dist > 0.1) continue
      const e = sub(f.b, f.a), s = dot(sub(edge, f.a), norm(e))
      if (s < -0.05 || s > len(e) + 0.05) continue
      if (Math.abs(dot(sub(at, f.a), f.n)) < w / 2 - 0.06) continue
      if (!pick || Math.abs(dist) < Math.abs(pick.dist)) pick = { f, dist }
    }
    if (pick) { at = sub(at, mul(pick.f.n, pick.dist)); break }
  }
  return { pose: { at: [round3(at[0]), round3(at[1])], rot: normDeg(rot) }, wallId }
}

const round3 = (v: number) => Math.round(v * 1000) / 1000

// ---------- overlap ----------
interface Box { c: P2; hx: number; hy: number; angle: number }

function sat(a: Box, b: Box) {
  const axesOf = (r: Box): P2[] => [[Math.cos(r.angle), Math.sin(r.angle)], [-Math.sin(r.angle), Math.cos(r.angle)]]
  const radius = (r: Box, ax: P2) => { const [u, v] = axesOf(r); return r.hx * Math.abs(dot(u, ax)) + r.hy * Math.abs(dot(v, ax)) }
  const d = sub(b.c, a.c)
  for (const ax of [...axesOf(a), ...axesOf(b)]) if (Math.abs(dot(d, ax)) > radius(a, ax) + radius(b, ax)) return false
  return true
}

const boxOf = (it: Pick<FixtureItem, 'size'>, pose: Pose, grow = 0): Box => ({ c: pose.at, hx: it.size[0] / 2 + grow, hy: it.size[1] / 2 + grow, angle: rad(pose.rot) })

/** Whether two convex polygons overlap: no edge normal of either separates them. */
function satPoly(a: P2[], b: P2[]) {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const e = sub(poly[(i + 1) % poly.length], poly[i])
      const ax: P2 = [-e[1], e[0]]
      const pa = a.map(p => dot(p, ax)), pb = b.map(p => dot(p, ax))
      if (Math.max(...pa) <= Math.min(...pb) || Math.max(...pb) <= Math.min(...pa)) return false
    }
  }
  return true
}

const FLAT = new Set(['matta', 'matta-rund', 'gardin', 'tavla'])
const TABLE = new Set(['bord', 'matbord-runt', 'soffbord', 'skrivbord'])

/** Heights an item fills, above its floor: a table only its top, so chairs can go under it. */
function solid(it: FixtureItem): [number, number] | null {
  if (FLAT.has(it.type)) return null
  const e = Number(it.elevation) || 0, h = Number(it.height) || 0
  return TABLE.has(it.type) ? [e + h - 0.06, e + h] : [e, e + h]
}

/** Whether the item at this pose cuts into a wall, the stair or another item on its floor. */
export function overlaps(b: Building, it: FixtureItem, pose: Pose): boolean {
  return overlapWhat(b, it, pose) != null
}

/** What the item at this pose cuts into, in words ("en vägg", "trappan", "soffan"), or null. */
/** The house build's own rules for what a piece stands in (the product leaves them out). */
export interface OverlapRules {
  /** items a piece may stand in (an arch, open underneath) */
  passable?: (o: FixtureItem) => boolean
  /** the floor's columns count too ("pelaren") */
  columns?: boolean
}

export function overlapWhat(b: Building, it: FixtureItem, pose: Pose, rules?: OverlapRules): string | null {
  const passable = rules?.passable
  const range = solid(it)
  if (!range) return null
  const fi = itemFloor(b, it)
  const f = b.floors[fi]
  const me = boxOf(it, pose, -0.006)
  for (const w of f.walls) {
    for (const p of wallPieces(w, f.openings, f.level, f.level + 3)) {
      if (p.y1 <= f.level + range[0] + 0.005 || p.y0 >= f.level + range[1] - 0.005) continue
      const L = len(sub(p.b, p.a))
      if (sat(me, { c: mul(add(p.a, p.b), 0.5), hx: L / 2, hy: p.thickness / 2, angle: Math.atan2(p.b[1] - p.a[1], p.b[0] - p.a[0]) })) return 'en vägg'
    }
  }
  if (rules?.columns) {
    for (const c of f.columns) {
      if (c.top <= f.level + range[0] + 0.005 || c.bottom >= f.level + range[1] - 0.005) continue
      if (sat(me, { c: c.at, hx: c.size[0] / 2, hy: c.size[1] / 2, angle: 0 })) return 'pelaren'
    }
  }
  // pantry shelving is not tested: its shelves are cut back under the stair wherever it stands
  if (it.type !== 'skafferi') {
    const outline = footprint(it, pose, -0.006)
    for (const s of stairSolids(b)) {
      if (s.y1 <= f.level + range[0] + 0.005 || s.y0 >= f.level + range[1] - 0.005) continue
      if (satPoly(outline, s.poly)) return 'trappan'
    }
  }
  for (const o of b.items) {
    if (o.id === it.id || o.floor !== it.floor || (passable && passable(o))) continue
    // fixed fittings interlock by design (sinks in benches, stacked machines)
    if (!it.furniture && !o.furniture) continue
    const r = solid(o)
    if (!r || r[1] <= range[0] + 0.005 || r[0] >= range[1] - 0.005) continue
    if (sat(me, boxOf(o, { at: o.at, rot: Number(o.rotation_deg) || 0 }, -0.006))) return (o.name || 'en möbel').toLowerCase()
  }
  return null
}

// ---------- clearances ----------
export interface Clearance { from: P2; to: P2; d: number }

/** Free distance from each side of the footprint to the first wall face straight ahead (max 8 m). */
export function clearances(b: Building, it: Pick<FixtureItem, 'size' | 'floor'>, pose: Pose, faces = wallFaces(b, itemFloor(b, it))): Clearance[] {
  const { x, front } = axes(pose.rot)
  const out: Clearance[] = []
  for (const [dir, half] of [[front, it.size[1] / 2], [mul(front, -1), it.size[1] / 2], [x, it.size[0] / 2], [mul(x, -1), it.size[0] / 2]] as [P2, number][]) {
    const o = add(pose.at, mul(dir, half))
    const t = rayToFaces(o, dir, faces)
    if (t != null) out.push({ from: o, to: add(o, mul(dir, t)), d: t })
  }
  return out
}

/** Distance along dir from o to the nearest wall face that faces back towards o. */
export function rayToFaces(o: P2, dir: P2, faces: Face[], max = 8): number | null {
  let best: number | null = null
  for (const f of faces) {
    if (dot(dir, f.n) > -0.3) continue
    const e = sub(f.b, f.a)
    const den = cross(dir, e)
    if (Math.abs(den) < 1e-9) continue
    const ao = sub(f.a, o)
    const t = cross(ao, e) / den
    const s = cross(ao, dir) / den
    if (s < -1e-6 || s > 1 + 1e-6 || t < -0.03 || t > max) continue
    if (best == null || t < best) best = t
  }
  return best == null ? null : Math.max(0, best)
}

/** Where a copy of an item can go: beside it, in front of or behind it, inside the house and clear of others. */
export function besidePose(b: Building, it: FixtureItem): Pose {
  const rot = Number(it.rotation_deg) || 0
  const { x, front } = axes(rot)
  const cands: P2[] = [mul(x, it.size[0] + 0.05), mul(x, -(it.size[0] + 0.05)), mul(front, it.size[1] + 0.05), mul(front, -(it.size[1] + 0.05))].map(o => add(it.at, o))
  const outline = b.floors[itemFloor(b, it)]?.outline ?? b.footprint
  const inside = (at: P2) => footprint(it, { at, rot }).every(c => pointInPolygon(c, outline))
  const free = cands.find(at => inside(at) && !overlaps(b, it, { at, rot }))
  return { at: free ?? cands.find(inside) ?? add(it.at, [0.3, -0.3]), rot }
}

/** Where an item's data comes from in the documents; a copy made in a variant comes from none of them. */
const FROM_DOCUMENTS = ['source', 'ref', 'height_status', 'currency', 'currency_note', 'decided', 'addition'] as const

/**
 * A copy of an item beside it, as a variant adds it (Ctrl+D, Duplicera): like any added item an
 * assumption with no drawing source, in the room where it now stands. Size and look are kept.
 */
export function copyItem(b: Building, it: FixtureItem): FixtureItem {
  const at = besidePose(b, it).at
  const copy: FixtureItem & Record<string, unknown> = { ...it, id: newId('furn'), placedBy: 'user', at: [round3(at[0]), round3(at[1])], room: '', status: 'assumption', note: 'Kopia i variant', added: true }
  for (const k of FROM_DOCUMENTS) delete copy[k]
  delete copy.params
  copy.room = roomOfItem(b, copy)
  return copy
}

/** Distance along dir from o to the first solid wall part at body height on a floor (door gaps let through). */
export function rayToWalls(b: Building, floorIdx: number, o: P2, dir: P2, max = 8): number | null {
  const f = b.floors[floorIdx]
  if (!f) return null
  let best: number | null = null
  for (const w of f.walls) {
    for (const p of wallPieces(w, f.openings, f.level, f.level + 3)) {
      if (p.y1 < f.level + 0.3 || p.y0 > f.level + 1.2) continue
      // slab test against the piece as a box in its own axes
      const L = len(sub(p.b, p.a))
      if (L < 1e-4) continue
      const u = mul(sub(p.b, p.a), 1 / L), n: P2 = [-u[1], u[0]]
      const c = mul(add(p.a, p.b), 0.5), rel = sub(o, c)
      let t0 = -Infinity, t1 = Infinity
      for (const [ax, half] of [[u, L / 2], [n, p.thickness / 2]] as [P2, number][]) {
        const po = dot(rel, ax), pd = dot(dir, ax)
        if (Math.abs(pd) < 1e-9) { if (Math.abs(po) > half) { t0 = Infinity; break } continue }
        const ta = (-half - po) / pd, tb = (half - po) / pd
        t0 = Math.max(t0, Math.min(ta, tb))
        t1 = Math.min(t1, Math.max(ta, tb))
      }
      if (t0 <= t1 && t1 > 0 && t0 < max) {
        const t = Math.max(0, t0)
        if (best == null || t < best) best = t
      }
    }
  }
  return best
}
