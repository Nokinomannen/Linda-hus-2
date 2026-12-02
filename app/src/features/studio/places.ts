// Places and words of the studio that do not belong to the component: where a walk starts, where
// to stand in a room, the views above the picture, the times of day and what the pointer rests on.
// Pure functions of the building, no React. Moved out of Studio.tsx.
//
// `opts.house` is the gift build (StudioFeatures.house): the walk starts in the entrance hall, a
// room starts where it is seen best (viewSpot), the inside views have short names and there is a terrace view.
// Without it the results stay exactly as they were, because the golden screenshots depend on them.
import type { DayPart } from '../../core/geometry/sun'
import { add, inStairwell, mul, pointInPolygon, roomAt, stairSolids, surfaceHeight, wallDir, wallLength, wallOpenings, wallPieces, type Building, type ERoom, type Obstacle, type P2 } from '../../engine/building'
import { entranceSide, planViewId, terraceSpot, type ViewId } from '../../engine/Camera'
import { gardenObstacles } from '../../engine/garden'
import { rayToWalls } from '../../engine/placement'
import type { IconName } from '../../engine/ui'
import type { Hit } from '../../engine/Walk'

/** Options of the place functions. */
export interface PlaceOpts {
  /** the gift build: start in the entrance hall, enter rooms through their door, other words */
  house?: boolean
}

export interface Start { key: string; label: string; p: P2; heading: number; feet: number }

/**
 * Where a walk can start, from the building itself: outside the front door of a house, and the
 * first room of every floor (the hall, where there is one). An apartment starts in its hall. In
 * the gift build the entrance hall comes first, and outside is "Gå runt ute".
 */
export function walkStarts(b: Building, obs: Obstacle[], opts: PlaceOpts = {}): Start[] {
  const out: Start[] = []
  const f0 = b.floors[b.entry] ?? b.floors[0]
  const door = f0.openings.find(o => o.id === b.entrance?.id) ?? f0.openings.find(o => !o.optional && (o.kind === 'dörr' || o.kind === 'pardörr') && f0.walls.find(w => w.id === o.wallId)?.kind === 'yttervägg' && !f0.walls.find(w => w.id === o.wallId)?.party)
  if (door && b.plinth) {
    // three metres out from the door, facing it; in the gift build a few steps further out, clear
    // of the garden table and the trees, so the front of the house is seen and not just the door
    const n = entranceSide(b)
    const far = opts.house ? outsideSpot(b, obs, door.at, n) : null
    // three metres out, or further: past a porch and its steps, to where she stands on the ground
    let p = far?.p ?? add(door.at, mul(n, 3))
    for (let d = 3.5; !far && d <= 9 && surfaceHeight(b, p, b.ground + 0.3) > b.ground + 0.02; d += 0.5) p = add(door.at, mul(n, d))
    const heading = far?.heading ?? (Math.atan2(-n[0], -n[1]) * 180) / Math.PI
    out.push({ key: 'ute', label: opts.house ? 'Gå runt ute' : 'Utanför entrén', p, heading, feet: surfaceHeight(b, p, b.ground + 0.3) })
  }
  b.floors.forEach((f, fi) => {
    const r = f.rooms.find(x => x.type === 'hall' && !x.outdoor) ?? f.rooms.find(x => !x.outdoor)
    if (!r) return
    // the gift build, "Gå runt i huset": in the entrance hall, a few steps back from the door to the
    // living room and looking through it
    const spot = (opts.house && fi === b.entry && r.type === 'hall' ? doorStart(b, obs, fi, r) : null) ?? walkSpot(b, obs, fi, r, opts)
    out.push({ key: `plan-${fi}`, label: opts.house ? r.name : b.floors.length > 1 ? f.name : r.name, p: spot.p, heading: spot.heading, feet: f.level })
  })
  // in through the front door: the entrance hall first, then outside
  if (opts.house) {
    const hall = out.findIndex(x => x.key === `plan-${b.entry}`)
    if (hall > 0) out.unshift(...out.splice(hall, 1))
  }
  if (!out.length) out.push({ key: 'mitt', label: 'Mitt i huset', p: [(b.bbox.minX + b.bbox.maxX) / 2, (b.bbox.minY + b.bbox.maxY) / 2], heading: 0, feet: f0.level })
  return out
}

/** The distance from a point to a polygon's edges. */
function edgeDistance(p: P2, poly: P2[]): number {
  let d = Infinity
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], c = poly[(i + 1) % poly.length]
    const ex = c[0] - a[0], ey = c[1] - a[1]
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / (ex * ex + ey * ey || 1)))
    d = Math.min(d, Math.hypot(p[0] - a[0] - t * ex, p[1] - a[1] - t * ey))
  }
  return d
}

/**
 * In a hall, a place a few steps back from the doorway into the floor's living room (the largest
 * one), looking straight through it; null when the hall has no such doorway or no free place in
 * front of it. A doorway joins two rooms when it lies on the edge of both.
 */
function doorStart(b: Building, obs: Obstacle[], fi: number, hall: ERoom): { p: P2; heading: number } | null {
  const f = b.floors[fi]
  const living = f.rooms.filter(x => x.type === 'living' && !x.outdoor && x.polygon && x.polygon.length > 2).sort((x, y) => (y.area ?? 0) - (x.area ?? 0))[0]
  if (!living?.polygon || !hall.polygon) return null
  const found = f.openings.filter(o => o.kind !== 'fönster' && o.kind !== 'glasparti').map(o => ({ o, w: f.walls.find(x => x.id === o.wallId) })).filter(({ o, w }) => {
    const reach = (w?.thickness ?? 0.2) / 2 + 0.15
    return !!w && edgeDistance(o.at, hall.polygon!) <= reach && edgeDistance(o.at, living.polygon!) <= reach
  }).sort((x, y) => y.o.width - x.o.width)[0]
  if (!found?.w) return null
  const { o, w } = found
  const u = wallDir(w), n0: P2 = [u[1], -u[0]]
  const n: P2 = pointInPolygon(add(o.at, mul(n0, 0.5)), hall.polygon) ? n0 : [-n0[0], -n0[1]]
  const feet = f.level
  const free = (p: P2) => pointInPolygon(p, hall.polygon!) && !inStairwell(b, fi, p) && obs.every(x => {
    if (x.y1 < feet + 0.3 || x.y0 > feet + 1.7) return true
    const ca = Math.cos(x.angle), sa = Math.sin(x.angle)
    const dx = p[0] - x.c[0], dy = p[1] - x.c[1]
    return Math.abs(dx * ca + dy * sa) > x.hx + 0.3 || Math.abs(-dx * sa + dy * ca) > x.hy + 0.3
  })
  for (const back of [2.2, 1.9, 1.6, 1.3, 1.0]) {
    const p = add(o.at, mul(n, back))
    if (free(p)) return { p, heading: (((Math.atan2(-n[0], -n[1]) * 180) / Math.PI) % 360 + 360) % 360 }
  }
  return null
}

/**
 * A place out in front of the door, 3.5 to 6 m off and up to 50 degrees to the side, looking at the
 * door: on the plot, on about the door's ground, with nothing within half a metre, not in or against
 * a hedge, fence or garden wall, and nothing tall between it and the door. Of those, the one whose
 * picture has the fewest tree trunks and posts near the camera (a trunk a metre or two ahead fills
 * the picture), then the one most straight out from the door, about five metres off. Null when there
 * is no such place.
 */
function outsideSpot(b: Building, obs: Obstacle[], door: P2, n: P2): { p: P2; heading: number } | null {
  const ground = surfaceHeight(b, add(door, mul(n, 1)), b.ground + 0.3)
  const near = (p: P2, feet: number, margin: number, low: number) => obs.some(o => {
    if (o.y1 < feet + low || o.y0 > feet + 1.8) return false
    const ca = Math.cos(o.angle), sa = Math.sin(o.angle)
    const dx = p[0] - o.c[0], dy = p[1] - o.c[1]
    return Math.abs(dx * ca + dy * sa) <= o.hx + margin && Math.abs(-dx * sa + dy * ca) <= o.hy + margin
  })
  const segDist = (p: P2, a: P2, c: P2) => {
    const ex = c[0] - a[0], ey = c[1] - a[1]
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / (ex * ex + ey * ey || 1)))
    return Math.hypot(p[0] - a[0] - t * ex, p[1] - a[1] - t * ey)
  }
  const barriers = [...(b.site?.hedges ?? []).map(h => ({ points: h.points, half: h.width / 2 })), ...(b.site?.fences ?? []).map(x => ({ points: x.points, half: 0.05 })), ...(b.site?.walls ?? []).map(x => ({ points: x.points, half: 0.15 }))]
  const byBarrier = (p: P2) => barriers.some(x => x.points.some((a, i) => i + 1 < x.points.length && segDist(p, a, x.points[i + 1]) < x.half + 0.6))
  // on the door's side of every hedge, fence and garden wall
  const crosses = (p: P2, q: P2, a: P2, c: P2) => {
    const side = (u: P2, v: P2, w: P2) => (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0])
    return side(p, q, a) * side(p, q, c) < 0 && side(a, c, p) * side(a, c, q) < 0
  }
  const beyond = (p: P2) => barriers.some(x => x.points.some((a, i) => i + 1 < x.points.length && crosses(p, door, a, x.points[i + 1])))
  // what stands up in the picture: trunks and posts (tall and thin), and the trees round the plot
  const trunks: P2[] = [
    ...gardenObstacles(b).filter(o => o.y1 - o.y0 > 2.2 && o.hx <= 0.4 && o.hy <= 0.4).map(o => o.c),
    ...(b.site?.trees ?? []).filter(t => !t.bush && t.height > 2.5).map(t => t.at),
  ]
  // half the picture's width when walking on a wide screen, and a little more for the branches
  const HALF = (52 * Math.PI) / 180
  let best: { p: P2; heading: number; score: number } | null = null
  for (const d of [8, 7.5, 7, 6.5, 6, 5.5, 5, 4.5, 4, 3.5]) for (const ang of [0, -10, 10, -20, 20, -30, 30, -40, 40, -50, 50, -60, 60]) {
    const t = (ang * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t)
    const m: P2 = [n[0] * c - n[1] * s, n[0] * s + n[1] * c]
    const p = add(door, mul(m, d))
    // three metres or more out from the wall, so the front is seen and not just the door's frame
    if (d * c < 3 || (b.plot.length > 2 && !pointInPolygon(p, b.plot))) continue
    const feet = surfaceHeight(b, p, b.ground + 0.3)
    if (Math.abs(feet - ground) > 0.6 || near(p, feet, 0.5, 0.3) || byBarrier(p) || beyond(p)) continue
    // the look at the door passes no trunk, hedge or wall
    let clear = true
    for (let k = 0.6; k < d - 0.8 && clear; k += 0.3) if (near(add(door, mul(m, k)), ground, 0.05, 1.0)) clear = false
    // a trunk right beside her fills a side of the picture with its branches
    if (!clear || trunks.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 1.5)) continue
    // trunks in the picture between her and the door: the nearer and the more in the middle, the worse
    let clutter = 0
    for (const q of trunks) {
      const v: P2 = [q[0] - p[0], q[1] - p[1]]
      const along = -(v[0] * m[0] + v[1] * m[1])
      if (along < 0.3 || along > d) continue
      const side = Math.atan2(Math.abs(v[0] * m[1] - v[1] * m[0]), along)
      if (side > HALF) continue
      clutter += (1 - side / HALF) * (1 + 3 / along)
    }
    const score = -clutter - Math.abs(ang) / 100 - Math.abs(d - 5) / 10
    if (!best || score > best.score) best = { p, heading: (Math.atan2(-m[0], -m[1]) * 180) / Math.PI, score }
  }
  return best && { p: best.p, heading: best.heading }
}

/**
 * A free place to stand in a room when walking there: near its label, inside it, clear of
 * furniture, looking the way the room is longest and stepped back a little, so the room is seen
 * rather than the nearest wall. In the gift build: the place and direction in the room that shows
 * the most of it (see viewSpot), when there is such a place.
 */
export function walkSpot(b: Building, obs: Obstacle[], floorIdx: number, r: ERoom, opts: PlaceOpts = {}): { p: P2; heading: number } {
  if (opts.house) {
    const v = viewSpot(b, obs, floorIdx, r)
    if (v) return v
  }
  const feet = b.floors[floorIdx].level
  const free = (p: P2) => obs.every(o => {
    if (o.y1 < feet + 0.3 || o.y0 > feet + 1.7) return true
    const ca = Math.cos(o.angle), sa = Math.sin(o.angle)
    const dx = p[0] - o.c[0], dy = p[1] - o.c[1]
    return Math.abs(dx * ca + dy * sa) > o.hx + 0.3 || Math.abs(-dx * sa + dy * ca) > o.hy + 0.3
  })
  // not in the stair's opening of an upper floor: the walker would start on the steps below it
  const inside = (p: P2) => (!r.polygon || pointInPolygon(p, r.polygon)) && free(p) && !inStairwell(b, floorIdx, p)
  let at: P2 | null = null
  for (let rad = 0; rad <= 3 && !at; rad += 0.25) {
    const n = rad === 0 ? 1 : 12
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2
      const p: P2 = [r.at[0] + Math.cos(a) * rad, r.at[1] + Math.sin(a) * rad]
      if (inside(p)) { at = p; break }
    }
  }
  if (!at) return { p: r.at, heading: 90 }
  // the longest free view of the sixteen directions
  let best = { d: -1, dir: [0, 1] as P2, heading: 0 }
  for (let k = 0; k < 16; k++) {
    const heading = k * 22.5, h = (heading * Math.PI) / 180
    const dir: P2 = [Math.sin(h), Math.cos(h)]
    const d = rayToWalls(b, floorIdx, at, dir, 20) ?? 20
    if (d > best.d) best = { d, dir, heading }
  }
  // a step back from it, while there is room behind
  for (let back = 1.6; back > 0.2; back -= 0.2) {
    const p = add(at, mul(best.dir, -back))
    const behind = rayToWalls(b, floorIdx, at, mul(best.dir, -1), 20) ?? 20
    if (behind > back + 0.45 && inside(p)) return { p, heading: best.heading }
  }
  return { p: at, heading: best.heading }
}

/** How far a look reaches, at most, in metres: farther than this a room is all seen. */
const SIGHT_MAX = 8
/** The free look the start of a walk wants straight ahead, in metres. */
export const CLEAR_AHEAD = 2

/** A box in plan, as the obstacles are: centre, half extents along its own axes, rotation. */
type Box = Pick<Obstacle, 'c' | 'hx' | 'hy' | 'angle'>

/** Where a ray from `o` along the unit `dir` first enters the box, or Infinity. 0 when it starts inside. */
function rayBox(bx: Box, o: P2, dir: P2): number {
  const ca = Math.cos(bx.angle), sa = Math.sin(bx.angle)
  const dx = o[0] - bx.c[0], dy = o[1] - bx.c[1]
  const p = [dx * ca + dy * sa, -dx * sa + dy * ca], d = [dir[0] * ca + dir[1] * sa, -dir[0] * sa + dir[1] * ca]
  let t0 = -Infinity, t1 = Infinity
  for (let i = 0; i < 2; i++) {
    const h = i === 0 ? bx.hx : bx.hy
    if (Math.abs(d[i]) < 1e-12) { if (Math.abs(p[i]) > h) return Infinity; continue }
    const ta = (-h - p[i]) / d[i], tb = (h - p[i]) / d[i]
    t0 = Math.max(t0, Math.min(ta, tb))
    t1 = Math.min(t1, Math.max(ta, tb))
  }
  return t0 <= t1 && t1 > 0 ? Math.max(0, t0) : Infinity
}

/** Where a ray from `o` along the unit `dir` enters and leaves the box, or null when it misses it. */
function rayBoxSpan(bx: Box, o: P2, dir: P2): [number, number] | null {
  const ca = Math.cos(bx.angle), sa = Math.sin(bx.angle)
  const dx = o[0] - bx.c[0], dy = o[1] - bx.c[1]
  const p = [dx * ca + dy * sa, -dx * sa + dy * ca], d = [dir[0] * ca + dir[1] * sa, -dir[0] * sa + dir[1] * ca]
  let t0 = -Infinity, t1 = Infinity
  for (let i = 0; i < 2; i++) {
    const h = i === 0 ? bx.hx : bx.hy
    if (Math.abs(d[i]) < 1e-12) { if (Math.abs(p[i]) > h) return null; continue }
    const ta = (-h - p[i]) / d[i], tb = (h - p[i]) / d[i]
    t0 = Math.max(t0, Math.min(ta, tb))
    t1 = Math.min(t1, Math.max(ta, tb))
  }
  return t0 <= t1 && t1 > 0 ? [Math.max(0, t0), t1] : null
}

/** Where a ray from `o` along the unit `dir` first crosses an edge of the polygon, or Infinity. */
function rayEdges(poly: P2[], o: P2, dir: P2): number {
  let best = Infinity
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], c = poly[(i + 1) % poly.length]
    const ex = c[0] - a[0], ey = c[1] - a[1]
    const den = dir[0] * ey - dir[1] * ex
    if (Math.abs(den) < 1e-12) continue
    const ax = a[0] - o[0], ay = a[1] - o[1]
    const t = (ax * ey - ay * ex) / den, s = (ax * dir[1] - ay * dir[0]) / den
    if (t > 1e-6 && s >= 0 && s <= 1 && t < best) best = t
  }
  return best
}

/**
 * What hides the view on one floor at eye height, for a person standing on it: walls, closed doors,
 * cupboards, shower walls and other tall things, a ceiling too low to see under and the steps of
 * a stair rising in front of the eye. Tables, beds, worktops and railings are looked over. `room`
 * also counts what is below a window (a window ends the room, it is not a way through it).
 */
export interface Sight { eye: Box[]; sills: Box[]; steps: P2[][] }

export function sightOf(b: Building, obs: Obstacle[], floorIdx: number): Sight {
  const f = b.floors[floorIdx]
  const feet = f.level
  const lo = feet + 1.3, hi = feet + 1.65
  const box = (a: P2, c: P2, t: number): Box => ({ c: [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2], hx: Math.hypot(c[0] - a[0], c[1] - a[1]) / 2, hy: t / 2, angle: Math.atan2(c[1] - a[1], c[0] - a[0]) })
  // a shut door is one of the doorways below (obstacles() gives it as a 6 cm leaf in the wall)
  const eye: Box[] = obs.filter(o => o.y1 > lo && o.y0 < hi && !(o.wall && Math.abs(o.hy - 0.03) < 1e-6))
  const sills: Box[] = []
  for (const w of f.walls) {
    for (const p of wallPieces(w, f.openings, feet, feet + 3)) if (p.part === 'sill' && p.y1 > feet + 0.3) sills.push(box(p.a, p.b, p.thickness))
    // an inner doorway is no look through: its leaf, open or shut, stands in it or beside it. A
    // door out (to a balcony, the terrace) is glazed: like a window, it ends the room and shows the view
    const u = wallDir(w)
    const out = w.kind === 'yttervägg' && !w.party
    for (const { o, s0, s1 } of wallOpenings(w, f.openings)) {
      if (o.kind === 'fönster' || o.kind === 'glasparti' || o.kind === 'öppning') continue
      ;(out ? sills : eye).push(box(add(w.a, mul(u, s0)), add(w.a, mul(u, s1)), w.thickness))
    }
  }
  const steps = stairSolids(b).filter(s => s.y1 > lo && s.y0 < hi).map(s => s.poly)
  return { eye, sills, steps }
}

/** How far the eye sees from `p` along the unit `dir`: `free` to the first thing that hides the view, `room` also stopping at a window. */
export function sightRay(s: Sight, p: P2, dir: P2, max = SIGHT_MAX): { free: number; room: number } {
  let free = max
  for (const bx of s.eye) { const t = rayBox(bx, p, dir); if (t < free) free = t }
  for (const poly of s.steps) { const t = pointInPolygon(p, poly) ? 0 : rayEdges(poly, p, dir); if (t < free) free = t }
  let room = free
  for (const bx of s.sills) { const t = rayBox(bx, p, dir); if (t < room) room = t }
  return { free, room }
}

/**
 * The rooms whose label point she can see from `p` while walking (labels are HTML and show through
 * walls): the room she stands in, and the rooms within `radius` whose label point nothing on the
 * floor hides from her eye. A room behind a wall or a doorway is not labelled, so its name does not
 * float on the plain wall in front of her.
 */
export function roomsInSight(b: Building, s: Sight, floorIdx: number, p: P2, radius = 6): Set<string> {
  const f = b.floors[floorIdx]
  const out = new Set<string>()
  if (!f) return out
  const here = roomAt(b, p, floorIdx)
  if (here) out.add(here.id)
  for (const r of f.rooms) {
    if (r === here) continue
    const d = Math.hypot(r.at[0] - p[0], r.at[1] - p[1])
    if (d >= radius || d < 1e-6) continue
    const dir: P2 = [(r.at[0] - p[0]) / d, (r.at[1] - p[1]) / d]
    if (sightRay(s, p, dir, d).free >= d - 0.05) out.add(r.id)
  }
  return out
}

/** How much the floor in sight counts in viewSpot, and how close a low piece may stand straight ahead (m). */
const FLOOR_WEIGHT = 8
const LOW_CLEAR = 2.2
/** a side of the picture closer than this (m) counts against a place: she would stand in a corridor of cupboards */
const SIDE_CLEAR = 1.3
/** The floor a walker sees at eye height looking a little down (spec 2.8): from this far out to this far. */
export const FLOOR_NEAR = 2, FLOOR_FAR = 5

/**
 * The floor she sees from a place, ray by ray: of the points 2 to 5 m out along the ray (before the
 * first thing that hides the view, `upTo`), the share that is bare floor of the room (not under a
 * piece of furniture or a wall, nor the stair's opening of an upper floor), and how far the first thing standing on the floor (a sofa, the
 * island, a worktop) is. Only the room's own outline and what is near it count.
 */
export function floorSight(b: Building, obs: Obstacle[], floorIdx: number, poly: P2[]) {
  const feet = b.floors[floorIdx]?.level ?? 0
  let xs = Infinity, xe = -Infinity, ys = Infinity, ye = -Infinity
  for (const v of poly) { xs = Math.min(xs, v[0]); xe = Math.max(xe, v[0]); ys = Math.min(ys, v[1]); ye = Math.max(ye, v[1]) }
  const near = (o: Obstacle) => o.c[0] + o.hx + o.hy > xs - 1 && o.c[0] - o.hx - o.hy < xe + 1 && o.c[1] + o.hx + o.hy > ys - 1 && o.c[1] - o.hx - o.hy < ye + 1
  // what stands on the floor and covers it (a rug is walked on, and is no obstacle)
  const cover = obs.filter(o => o.y0 < feet + 0.3 && o.y1 > feet + 0.05 && near(o))
  // what stands low in front of her eye: furniture and fittings above knee height, not the walls
  const lowBoxes = cover.filter(o => !o.wall && o.y1 > feet + 0.5)
  const inBox = (o: Box, q: P2) => {
    const ca = Math.cos(o.angle), sa = Math.sin(o.angle), dx = q[0] - o.c[0], dy = q[1] - o.c[1]
    return Math.abs(dx * ca + dy * sa) <= o.hx + 0.05 && Math.abs(-dx * sa + dy * ca) <= o.hy + 0.05
  }
  const STEPS = 7
  return {
    ray(p: P2, dir: P2, upTo: number): { floor: number; low: number } {
      // what stands low on the way hides the floor behind it, as far as the line from her eye over its top reaches
      let low = Infinity
      const shadows: [number, number][] = []
      for (const o of lowBoxes) {
        const span = rayBoxSpan(o, p, dir)
        if (!span) continue
        low = Math.min(low, span[0])
        const h = Math.min(EYE - 0.05, o.y1 - feet)
        shadows.push([span[0], span[1] / (1 - h / EYE)])
      }
      let n = 0
      for (let i = 0; i < STEPS; i++) {
        const d = FLOOR_NEAR + ((FLOOR_FAR - FLOOR_NEAR) * i) / (STEPS - 1)
        if (d >= upTo) break
        const q: P2 = [p[0] + dir[0] * d, p[1] + dir[1] * d]
        if (pointInPolygon(q, poly) && !inStairwell(b, floorIdx, q) && !cover.some(o => inBox(o, q)) && !shadows.some(([a, c]) => d > a && d < c)) n++
      }
      return { floor: n / STEPS, low }
    },
  }
}

/** The share of the picture's floor (2 to 5 m out, about 50 degrees wide) that is bare floor, from `p` looking along `heading`. */
export function floorInView(b: Building, obs: Obstacle[], floorIdx: number, poly: P2[], p: P2, heading: number): number {
  const fs = floorSight(b, obs, floorIdx, poly), sight = sightOf(b, obs, floorIdx)
  let sum = 0, n = 0
  for (let a = -25; a <= 25; a += 5) {
    const h = ((heading + a) * Math.PI) / 180, dir: P2 = [Math.sin(h), Math.cos(h)]
    sum += fs.ray(p, dir, sightRay(sight, p, dir).room).floor
    n++
  }
  return sum / n
}

/**
 * The place and direction in the room that shows the most of it, for the start of a walk: of the
 * free places on a 30 cm grid and 36 directions, the one whose picture (about 60 degrees wide)
 * reaches farthest into the room, with nothing filling a side of the picture close up, at least
 * CLEAR_AHEAD of free look straight ahead, a little preferring a window or a door at the end of the
 * look and a place near a door of the room (the way one comes in; the front door in the entrance
 * hall). Walls, closed doors and tall furniture of `obs` count, low furniture is looked over. Null
 * when the room has no outline or no free place.
 */
export function viewSpot(b: Building, obs: Obstacle[], floorIdx: number, r: ERoom): { p: P2; heading: number } | null {
  const f = b.floors[floorIdx]
  const poly = r.polygon
  if (!f || !poly || poly.length < 3) return null
  const feet = f.level
  const body = obs.filter(o => o.y1 >= feet + 0.3 && o.y0 <= feet + 1.7)
  const standable = (p: P2) => pointInPolygon(p, poly) && !inStairwell(b, floorIdx, p) && !body.some(o => {
    const ca = Math.cos(o.angle), sa = Math.sin(o.angle)
    const dx = p[0] - o.c[0], dy = p[1] - o.c[1]
    return Math.abs(dx * ca + dy * sa) <= o.hx + 0.3 && Math.abs(-dx * sa + dy * ca) <= o.hy + 0.3
  })
  const sight = sightOf(b, obs, floorIdx)
  const floor = floorSight(b, obs, floorIdx, poly)
  // whether the stair comes up through this floor inside or near the room
  const wells = b.stairs.some(st => st.to === floorIdx)
  // the doors of the room, to come in by
  const doors: { at: P2; front: boolean; inward: P2; depth: number }[] = []
  for (const o of f.openings) {
    if (o.kind === 'fönster' || o.kind === 'glasparti' || !o.wallId) continue
    const w = f.walls.find(x => x.id === o.wallId)
    if (!w) continue
    const u = wallDir(w), n: P2 = [u[1], -u[0]]
    const reach = w.thickness / 2 + 0.4
    const inward = pointInPolygon(add(o.at, mul(n, reach)), poly) ? n : pointInPolygon(add(o.at, mul(n, -reach)), poly) ? mul(n, -1) : null
    if (!inward) continue
    doors.push({ at: o.at, inward, depth: w.thickness / 2, front: o.id === b.entrance?.id || (w.kind === 'yttervägg' && !w.party && !b.entrance && r.type === 'hall') })
  }
  const N = 36, HALF = 3
  const dirs: P2[] = Array.from({ length: N }, (_, k) => { const h = (k * 2 * Math.PI) / N; return [Math.sin(h), Math.cos(h)] })
  let xs = Infinity, xe = -Infinity, ys = Infinity, ye = -Infinity
  for (const v of poly) { xs = Math.min(xs, v[0]); xe = Math.max(xe, v[0]); ys = Math.min(ys, v[1]); ye = Math.max(ye, v[1]) }
  let best: { p: P2; heading: number; score: number; clear: boolean; ahead: number } | null = null
  const STEP = 0.3
  for (let x = xs + STEP / 2; x < xe; x += STEP) for (let y = ys + STEP / 2; y < ye; y += STEP) {
    const p: P2 = [x, y]
    if (!standable(p)) continue
    // per direction: the free look, and how much of it is this room (a look out through an open
    // passage counts a metre past it: the next room is not what she asked to see)


    // and whether the look ends in a window
    const free: number[] = [], room: number[] = [], seen: number[] = [], out: number[] = [], ground: number[] = [], low: number[] = [], leaves: number[] = []
    for (const d of dirs) {
      const s = sightRay(sight, p, d)
      free.push(s.free)
      room.push(s.room)
      // (a look out over the stair's opening is no look into the room: it counts a metre past its edge)
      let well = Infinity
      if (wells) for (let t = 0.25; t < Math.min(s.room, SIGHT_MAX); t += 0.25) if (inStairwell(b, floorIdx, [p[0] + d[0] * t, p[1] + d[1] * t])) { well = t; break }
      const edge = rayEdges(poly, p, d)
      seen.push(Math.min(s.room, edge + 1, well + 1))
      // the look leaves the room through a doorway: the picture would be the next room
      leaves.push(s.free > edge + 0.5 ? 1 : 0)
      out.push(s.free > s.room + 0.3 ? 1 : 0)
      const g = floor.ray(p, d, s.room)
      ground.push(g.floor)
      low.push(g.low)
    }
    let door = 0
    for (const dr of doors) { const dd = Math.hypot(dr.at[0] - x, dr.at[1] - y); if (dd < 1.8) door = Math.max(door, dr.front ? 1.5 : 0.3) }
    for (let k = 0; k < N; k++) {
      let sum = 0, near = Infinity, light = 0, flo = 0, close = Infinity, cramped = 0, away = 0
      for (let j = -HALF; j <= HALF; j++) {
        const i = (k + j + N) % N
        sum += seen[i]; near = Math.min(near, free[i]); light += out[i]; flo += ground[i]
        // a wall or a cupboard filling a side of the picture close up
        if (free[i] < SIDE_CLEAR) cramped++
        if (Math.abs(j) <= 1) { close = Math.min(close, low[i]); away += leaves[i] }
      }
      // a window straight ahead is no free look: the picture would be its frame
      const clear = room[k] >= CLEAR_AHEAD
      // the floor in the picture (a tap on it walks there), and nothing low right under her nose (a
      // worktop, the island, a bed's end) filling the lower half of the picture
      const score = sum / (2 * HALF + 1) + 0.6 * Math.min(near, 1.5) + (3 * light) / (2 * HALF + 1) + door
        + FLOOR_WEIGHT * (flo / (2 * HALF + 1)) - 2 * Math.max(0, LOW_CLEAR - close) - 0.5 * cramped - 0.8 * away
      if (!best || (clear && !best.clear) || (clear === best.clear && score > best.score)) best = { p, heading: (k * 360) / N, score, clear, ahead: room[k] }
    }
  }
  // a room too small for a free look (a walk-in cupboard of a square metre) is seen from outside
  // its door, a step back, looking in through the doorway
  if (!best || best.ahead < CLEAR_AHEAD - 0.5) {
    const other = b.floors[floorIdx].rooms
    let look: { p: P2; heading: number; d: number } | null = null
    for (const dr of doors) {
      const inside = add(dr.at, mul(dr.inward, dr.depth + 0.05))
      const back = sightRay(sight, inside, dr.inward).room + dr.depth + 0.05
      for (const step of [1.0, 1.3, 0.7]) {
        const p = add(dr.at, mul(dr.inward, -(dr.depth + step)))
        if (!other.some(x => x !== r && x.polygon && pointInPolygon(p, x.polygon)) || inStairwell(b, floorIdx, p)) continue
        if (body.some(o => {
          const ca = Math.cos(o.angle), sa = Math.sin(o.angle), dx = p[0] - o.c[0], dy = p[1] - o.c[1]
          return Math.abs(dx * ca + dy * sa) <= o.hx + 0.3 && Math.abs(-dx * sa + dy * ca) <= o.hy + 0.3
        })) continue
        const d = step + back
        if (!look || d > look.d) look = { p, heading: (Math.atan2(dr.inward[0], dr.inward[1]) * 180) / Math.PI, d }
        break
      }
    }
    if (look && look.d > (best?.ahead ?? 0)) return { p: look.p, heading: look.heading }
  }
  if (!best) return null
  // heading in (-180, 180], as the other places give it
  return { p: best.p, heading: best.heading > 180 ? best.heading - 360 : best.heading }
}

/**
 * The views above the picture, with their icons, in the order shown: the outside views a home with
 * a site has, then one view into each floor. The gift build calls the inside views "Inne nere" and
 * "Inne uppe" (the floor's own name is in the title) and has a terrace view when there is a terrace.
 */
export function viewsOf(b: Building, opts: PlaceOpts = {}): { id: ViewId; label: string; icon: IconName; title: string }[] {
  const site = !!b.site
  if (opts.house) {
    const two = b.floors.length === 2 && b.entry === 0
    return [
      // one name per thing: "Ovanifrån" is the room seen from above, so the view from outside is "Huset utifrån"
      { id: 'snett' as ViewId, label: 'Huset utifrån', icon: 'snett' as IconName, title: site ? 'Hela huset och tomten utifrån' : 'Hela bostaden utifrån' },
      ...(site ? [
        { id: 'gata' as ViewId, label: 'Från gatan', icon: 'gata' as IconName, title: 'Som du ser huset från sidan där entrén ligger' },
        { id: 'tradgard' as ViewId, label: 'Från trädgården', icon: 'tradgard' as IconName, title: 'Huset från trädgårdssidan' },
      ] : []),
      ...(terraceSpot(b) ? [{ id: 'terrass' as ViewId, label: 'Terrassen', icon: 'tradgard' as IconName, title: 'Terrassen där man sitter ute' }] : []),
      ...(site ? [
        { id: 'baksida' as ViewId, label: 'Baksidan', icon: 'baksida' as IconName, title: 'Huset från andra hållet' },
        { id: 'tomt' as ViewId, label: 'Hela tomten', icon: 'tomt' as IconName, title: 'Tomten rakt uppifrån' },
      ] : []),
      ...b.floors.map((f, i) => ({
        id: planViewId(i),
        label: b.floors.length === 1 ? 'Inne' : two ? (i === 0 ? 'Inne nere' : 'Inne uppe') : `Inne: ${f.name}`,
        icon: 'plan' as IconName,
        title: `${f.name}: det som ligger ovanför lyfts bort så att du ser in i rummen`,
      })),
    ]
  }
  return [
    { id: 'snett' as ViewId, label: 'Snett ovanifrån', icon: 'snett' as IconName, title: site ? 'Hela huset och tomten snett ovanifrån' : 'Hela bostaden snett ovanifrån' },
    ...(site ? [
      { id: 'gata' as ViewId, label: 'Från gatan', icon: 'gata' as IconName, title: 'Som du ser huset från sidan där entrén ligger' },
      { id: 'tradgard' as ViewId, label: 'Från trädgården', icon: 'tradgard' as IconName, title: 'Huset från trädgårdssidan' },
      { id: 'baksida' as ViewId, label: 'Baksidan', icon: 'baksida' as IconName, title: 'Huset från andra hållet' },
      { id: 'tomt' as ViewId, label: 'Hela tomten', icon: 'tomt' as IconName, title: 'Tomten rakt uppifrån' },
    ] : []),
    ...b.floors.map((f, i) => ({ id: planViewId(i), label: `Inne: ${f.name}`, icon: 'plan' as IconName, title: 'Det som ligger ovanför lyfts bort så att du ser in i rummen' })),
  ]
}
/** The times of day, in the order shown. */
export const PARTS: { id: DayPart; label: string; icon: IconName }[] = [
  { id: 'morgon', label: 'Morgon', icon: 'morgon' }, { id: 'dag', label: 'Dag', icon: 'sol' }, { id: 'kvall', label: 'Kväll', icon: 'kvall' }, { id: 'natt', label: 'Natt', icon: 'natt' },
]

// what the walk's pointer can rest on besides walls, openings, floors and furniture
export const KIND_LABEL: Record<string, string> = {
  ground: 'Mark', surroundings: 'Mark', roof: 'Tak', ceiling: 'Innertak', stair: 'Trappa', balcony: 'Balkong', 'wall-tiles': 'Kakel',
  lampa: 'Lampa', spot: 'Lampa', plafond: 'Lampa', neighbour: 'Grannhus', fence: 'Staket', hedge: 'Häck', garden: 'Trädgård',
  tree: 'Träd', boat: 'Båt', harbour: 'Hamnen', 'retaining-wall': 'Stödmur',
}

/** Eye height above the floor when walking, in metres. */
export const EYE = 1.65

/** Room names in their definite form, for "Dörr till köket" (the first word, as rooms are usually named). */
const DEFINITE: Record<string, string> = {
  kök: 'köket', matsal: 'matsalen', vardagsrum: 'vardagsrummet', badrum: 'badrummet', hall: 'hallen', entréhall: 'entréhallen',
  förråd: 'förrådet', klädkammare: 'klädkammaren', tvättstuga: 'tvättstugan', kontor: 'kontoret', arbetsrum: 'arbetsrummet',
  wc: 'toaletten', toalett: 'toaletten', sovrum: 'sovrummet', gästrum: 'gästrummet', allrum: 'allrummet', skafferi: 'skafferiet',
  groventré: 'groventrén', garage: 'garaget', balkong: 'balkongen', terrass: 'terrassen', veranda: 'verandan', uteplats: 'uteplatsen',
  passage: 'passagen', korridor: 'korridoren', vind: 'vinden', källare: 'källaren', bibliotek: 'biblioteket', trapphall: 'trapphallen',
}
/** "Kök" gives "köket", "Hall uppe" "hallen uppe", "Sovrum 2" "sovrum 2"; a name it does not know stays as it is. */
export function definite(name: string): string {
  const [first, ...rest] = name.split(' ')
  const d = DEFINITE[first.toLowerCase()]
  if (!d) return name
  if (rest.length && /^\d/.test(rest[0])) return [first.toLowerCase(), ...rest].join(' ')
  return [d, ...rest].join(' ')
}

const metres = (m: number) => m.toFixed(2).replace('.', ',')
const cm = (m: number) => `${Math.round(m * 100)}`
const OPENING_WORD: Record<string, string> = { dörr: 'Dörr', pardörr: 'Pardörr', skjutdörr: 'Skjutdörr', öppning: 'Öppning', fönster: 'Fönster', glasparti: 'Glasparti' }

/**
 * What the pointer rests on, in words, never an id: "Ytterväggen", "Dörr till terrassen", "Träd".
 * `dims: true` adds sizes in metres, or cm for furniture ("Ytterväggen, 4,27 m lång, 25 cm tjock").
 * Empty for nothing, or for something without a name. The key hints, like "(G flyttar)", are added
 * by the studio.
 */
export function describeHover(hover: Hit | null, b: Building, opts: { dims: boolean; nameOf?: (room: string) => string }): string {
  const the = opts.nameOf ?? definite
  if (!hover) return ''
  const d = hover.data
  const away = opts.dims ? `, ${hover.distance.toFixed(1).replace('.', ',')} m bort` : ''
  const wall = d.kind === 'wall' ? b.floors.flatMap(f => f.walls.filter(w => w.id === d.id)).at(0) : undefined
  if (wall) {
    const what = wall.party ? 'Väggen mot grannen' : wall.kind === 'yttervägg' ? 'Ytterväggen' : wall.kind === 'fotvägg' ? 'Den låga väggen under taket' : 'Innerväggen'
    return `${what}${opts.dims ? `, ${metres(wallLength(wall))} m lång, ${cm(wall.thickness)} cm tjock` : ''}${wall.addition ? ', inte inritad' : ''}`
  }
  const fi = d.kind === 'opening' ? b.floors.findIndex(f => f.openings.some(o => o.id === d.id)) : -1
  const open = fi >= 0 ? b.floors[fi].openings.find(o => o.id === d.id) : undefined
  if (open) {
    const size = opts.dims ? `, ${metres(open.width)} × ${metres(open.head - open.sill)} m` : ''
    if (b.entrance?.id === open.id) return `Ytterdörren${opts.dims ? `, ${b.materials.entrance === 'enkeldörr' ? 'enkeldörr med sidoparti' : 'dubbeldörr'}` : ''}${size}`
    const word = OPENING_WORD[open.kind] ?? 'Öppning'
    if (open.kind === 'fönster' || open.kind === 'glasparti') return `${word}${size}`
    return `${word} ${beyond(b, fi, open.wallId, open.at, hover, the)}${size}`
  }
  const item = d.kind === 'item' ? b.items.find(i => i.id === d.id) : undefined
  if (item) return `${item.name}${opts.dims ? `, ${cm(item.size[0])} × ${cm(item.size[1])} cm` : ''}`
  if (d.kind === 'floor') return `Golvet${typeof d.room === 'string' && d.room ? ` i ${the(d.room)}` : ''}${away}`
  if (d.kind === 'stair') return 'Trappan'
  if (d.kind === 'garden') {
    const g = b.garden.find(x => x.id === String(d.id ?? '').split('#')[0])
    return `${g?.name || KIND_LABEL.garden}${away}`
  }
  const label = KIND_LABEL[String(d.kind)]
  return label ? `${label}${away}` : ''
}

/** Where a door leads, seen from the side the pointer is on: "till köket", "till terrassen", "ut". */
function beyond(b: Building, fi: number, wallId: string | null, at: P2, hover: Hit, the: (room: string) => string = definite): string {
  const f = b.floors[fi]
  const w = f.walls.find(x => x.id === wallId)
  if (!w) return ''
  const u = wallDir(w)
  let n: P2 = [u[1], -u[0]]
  // the door leads away from the viewer: from the eye when the hit knows it (an open leaf or the
  // reveal faces sideways), else from the face that was hit, which faces the viewer
  const eye = hover.from ? n[0] * (hover.from.x - at[0]) + n[1] * (-hover.from.z - at[1]) : 0
  if (Math.abs(eye) > 0.05) { if (eye > 0) n = mul(n, -1) }
  else if (hover.normal && Math.abs(hover.normal.y) < 0.7 && n[0] * hover.normal.x - n[1] * hover.normal.z > 0) n = mul(n, -1)
  const q = add(at, mul(n, w.thickness / 2 + 0.4))
  const room = roomAt(b, q, fi)
  if (room) return `till ${the(room.name)}`
  const t = terraceSpot(b)
  if (t && Math.hypot(t.at[0] - q[0], t.at[1] - q[1]) < t.radius + 6) return 'till terrassen'
  return 'ut'
}
