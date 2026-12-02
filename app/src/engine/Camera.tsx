// The overview camera: named views (from the street, from the garden, from above, into a room),
// smooth flights between them instead of jumps, limits that keep the view on the plot, a double
// click or double tap that flies to the spot, and small drivers that keep DOM overlays (the compass,
// the buttons next to the selected thing) in step with the camera without React renders.
import { useEffect, useMemo, useRef, type ComponentRef, type MutableRefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import { boundaryDistances } from '../core/geometry/geometry'
import { add, mul, pointInPolygon, type Building, type Obstacle, type P2 } from './building'
import { elevationAt, orbitPosition, turnBetween, type V3 } from './roomCam'
import { firstHit } from './Walk'
import { SEATS, terraceSpot } from './terrace'

/** `plan<n>`: looking down into floor n with everything above it lifted away */
/** 'terrass': the terrace with its table and chairs, from standing height a few metres off (see terraceSpot). */
export type ViewId = 'snett' | 'gata' | 'tradgard' | 'baksida' | 'tomt' | 'terrass' | `plan${number}`
export const planViewId = (floor: number): ViewId => `plan${floor}`
/** The floor a plan view shows, or null for any other view. */
export const planFloorOf = (id: string): number | null => (/^plan\d+$/.test(id) ? Number(id.slice(4)) : null)

/**
 * The ground the views and the camera's limits are laid out on: the plot when the home has one,
 * else the footprint with some metres round it.
 */
export function groundArea(b: Building): P2[] {
  if (b.plot.length > 2) return b.plot
  const m = 6
  return [[b.bbox.minX - m, b.bbox.minY - m], [b.bbox.maxX + m, b.bbox.minY - m], [b.bbox.maxX + m, b.bbox.maxY + m], [b.bbox.minX - m, b.bbox.maxY + m]]
}

/** Out of the house through its front door: the outer door with a chosen look, else the first outer door of the entry floor, else down the plan. */
export function entranceSide(b: Building): P2 {
  const f = b.floors[b.entry] ?? b.floors[0]
  const outer = f.openings.filter(o => !o.optional && (o.kind === 'dörr' || o.kind === 'pardörr') && f.walls.find(w => w.id === o.wallId)?.kind === 'yttervägg' && !f.walls.find(w => w.id === o.wallId)?.party)
  const door = outer.find(o => o.id === b.entrance?.id) ?? outer[0]
  const w = door && f.walls.find(x => x.id === door.wallId)
  if (!w) return [0, -1]
  const L = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]) || 1
  const n: P2 = [(w.b[1] - w.a[1]) / L, -(w.b[0] - w.a[0]) / L]
  const c: P2 = [(b.bbox.minX + b.bbox.maxX) / 2, (b.bbox.minY + b.bbox.maxY) / 2]
  return n[0] * (door.at[0] - c[0]) + n[1] * (door.at[1] - c[1]) >= 0 ? n : [-n[0], -n[1]]
}
/** Where the home's terrace is (moved to terrace.ts, kept here for the views). */
export { terraceSpot }

/**
 * The terrace seen from standing height a few metres off, the house behind it where that works:
 * of the directions round the terrace, the one most from the house's side whose standing place is
 * not in a building, a tree trunk or the house, and whose line of sight passes no trunk; a place on
 * the terrace's own side of its hedges and on about its ground is preferred to one from beyond them.
 * `groundAt` gives the ground's height at a point when the scene knows it (a slope), else b.ground.
 */
export function terracePose(b: Building, groundAt: (p: P2) => number | null = () => null): { pos: THREE.Vector3; target: THREE.Vector3; fov: number } | null {
  const t = terraceSpot(b)
  if (!t) return null
  const c: P2 = [(b.bbox.minX + b.bbox.maxX) / 2, (b.bbox.minY + b.bbox.maxY) / 2]
  const away0 = Math.atan2(t.at[1] - c[1], t.at[0] - c[0])
  const dist = Math.max(5.5, t.radius * 2.6)
  const trunks = b.garden.filter(g => !g.onBalcony && g.height > 2.5 && !SEATS.has(g.type)).map(g => ({ at: g.at, r: 0.6 }))
  const blocks = [b.footprint, ...(b.site?.buildings ?? []).map(x => x.polygon)]
  const segHits = (p: P2, q: P2, at: P2, r: number) => {
    const dx = q[0] - p[0], dy = q[1] - p[1], L2 = dx * dx + dy * dy || 1
    const u = Math.max(0, Math.min(1, ((at[0] - p[0]) * dx + (at[1] - p[1]) * dy) / L2))
    return Math.hypot(p[0] + dx * u - at[0], p[1] + dy * u - at[1]) < r
  }
  // hedges, fences and walls between her and the table: the eye goes up to see over them, and a
  // place with nothing in the way is preferred
  const barriers = [...(b.site?.hedges ?? []), ...(b.site?.fences ?? []), ...(b.site?.walls ?? [])].filter(x => x.points.length > 1 && x.height > 0.4)
  const gT = groundAt(t.at) ?? b.ground
  const target = gT + 0.6
  /** the lowest eye at p that sees over every barrier on the way to the table, or null when none is in the way */
  const eyeOver = (p: P2, eye0: number): number | null => {
    let need: number | null = null
    for (const x of barriers) {
      for (let i = 0; i + 1 < x.points.length; i++) {
        const a = x.points[i], c = x.points[i + 1]
        const u = crossAt(p, t.at, a, c)
        if (u == null || u > 0.97) continue
        const at: P2 = [p[0] + (t.at[0] - p[0]) * u, p[1] + (t.at[1] - p[1]) * u]
        const top = (groundAt(at) ?? gT) + x.height + 0.25
        // the sight line from the eye e to the target passes the barrier at e + (target - e) * u
        if (eye0 + (target - eye0) * u >= top) continue
        const e = (top - target * u) / (1 - u)
        need = Math.max(need ?? -Infinity, e)
      }
    }
    return need
  }
  let best: { p: P2; score: number; eye: number } | null = null
  for (let k = 0; k < 24; k++) {
    // 0, +15°, -15°, +30°, ... away from the house's side
    const off = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 12)
    const a = away0 + off
    const p: P2 = [t.at[0] + Math.cos(a) * dist, t.at[1] + Math.sin(a) * dist]
    if (blocks.some(poly => poly.length > 2 && pointInPolygon(p, poly))) continue
    if (trunks.some(tr => Math.hypot(p[0] - tr.at[0], p[1] - tr.at[1]) < tr.r + 0.5 || segHits(p, t.at, tr.at, tr.r))) continue
    const gP = groundAt(p) ?? gT
    const eye0 = Math.max(gP, gT) + 1.75
    const over = eyeOver(p, eye0)
    const crossing = barriers.some(x => x.points.some((a, i) => i + 1 < x.points.length && crossAt(p, t.at, a, x.points[i + 1]) != null))
    // looking over a hedge from a ladder is worse than a clear view a little further round; so is
    // a place on the far side of the hedge at all (it fills the lower half of the picture even when
    // the eye is above it), standing right against one, or floating above a lower ledge
    const eye = over == null ? eye0 : Math.min(over, Math.max(gP, gT) + 4.5)
    const hugs = barriers.some(x => x.points.some((a, i) => i + 1 < x.points.length && segDist(p, a, x.points[i + 1]) < 1.2))
    const score = Math.cos(off) - (over == null ? 0 : 0.6 + (eye - eye0) * 0.1) - (crossing ? 1.5 : 0) - (hugs ? 0.8 : 0) - (Math.abs(gP - gT) > 0.5 ? 1 : 0)
    if (!best || score > best.score) best = { p, score, eye }
  }
  const p = best?.p ?? [t.at[0] + Math.cos(away0) * dist, t.at[1] + Math.sin(away0) * dist]
  const eye = best?.eye ?? Math.max(groundAt(p) ?? gT, gT) + 1.75
  return { pos: new THREE.Vector3(p[0], eye, -p[1]), target: new THREE.Vector3(t.at[0], target, -t.at[1]), fov: 50 }
}

/** The distance from p to the segment a→c. */
function segDist(p: P2, a: P2, c: P2): number {
  const ex = c[0] - a[0], ey = c[1] - a[1]
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / (ex * ex + ey * ey || 1)))
  return Math.hypot(p[0] - a[0] - t * ex, p[1] - a[1] - t * ey)
}

/** Where segment p→q crosses segment a→c, as the fraction along p→q; null when they do not cross. */
function crossAt(p: P2, q: P2, a: P2, c: P2): number | null {
  const rx = q[0] - p[0], ry = q[1] - p[1], sx = c[0] - a[0], sy = c[1] - a[1]
  const den = rx * sy - ry * sx
  if (Math.abs(den) < 1e-9) return null
  const u = ((a[0] - p[0]) * sy - (a[1] - p[1]) * sx) / den
  const v = ((a[0] - p[0]) * ry - (a[1] - p[1]) * rx) / den
  return u >= 0 && u <= 1 && v >= 0 && v <= 1 ? u : null
}

export type ViewReq =
  /** tight: the house alone, without room for the distance labels (when editing beside a panel) */
  | { kind: 'view'; id: ViewId; tight?: boolean }
  | { kind: 'room'; floor: number; room: string }
  /** fly round a thing: look at `at` from where the camera is, `radius` metres of it in view */
  | { kind: 'focus'; at: [number, number, number]; radius: number }
  /** a given camera position and target; `walk`: the flight into the walk, which takes over at the end */
  | { kind: 'pose'; pos: [number, number, number]; target: [number, number, number]; fov?: number; walk?: boolean }
  /** turn round the target so grid north is up the screen */
  | { kind: 'north'; northDeg: number }
  /** slide the camera sideways and up or down, not turning it, so `at` comes to the point
   * (`x`, `y`) of the canvas, as fractions of its width and height from the top left */
  | { kind: 'pan'; at: [number, number, number]; x: number; y: number }
  /** the house build: turn round `pivot` (a room, a floor), flying round it rather than through
   * the house; `ms` the flight's length, `swell` how much further away it goes half way */
  | { kind: 'orbit'; pivot: V3; heading: number; elevation: number; dist: number; ms?: number; swell?: number; fov?: number }
/** A camera request; a new `seq` flies again, even to the same view. `done` runs when it lands. */
export interface ViewCmd { seq: number; req: ViewReq; instant?: boolean; done?: () => void }

/** A point a view must show, in plot metres at a height, with room kept free round it on screen (px). */
export interface FramePoint { p: P2; h: number; px: number; py: number; label?: 1 | 2 }

export const PLAN_FOV = 30
const FOV = 45
/** how much further away the camera may go to fit the labels as well (a phone does without them) */
const LABEL_ROOM = 1.6

const scratchCam = new THREE.PerspectiveCamera()
const scratchV = new THREE.Vector3()

/** The camera distance along `dir` at which every point fits on screen, looking at their middle. */
function fit(pts: FramePoint[], dir: THREE.Vector3, fov: number, width: number, height: number, targetY: number) {
  const cam = scratchCam
  cam.fov = fov
  cam.aspect = width / Math.max(1, height)
  cam.updateProjectionMatrix()
  const xs = pts.map(q => q.p[0]), ys = pts.map(q => q.p[1])
  const target = new THREE.Vector3((Math.min(...xs) + Math.max(...xs)) / 2, targetY, -(Math.min(...ys) + Math.max(...ys)) / 2)
  const fits = (d: number) => {
    cam.position.copy(target).addScaledVector(dir, d)
    cam.lookAt(target)
    cam.updateMatrixWorld()
    return pts.every(q => {
      scratchV.set(q.p[0], q.h, -q.p[1]).project(cam)
      return scratchV.z < 1 && Math.abs(scratchV.x) <= 1 - (2 * q.px) / width && Math.abs(scratchV.y) <= 1 - (2 * q.py) / height
    })
  }
  let lo = 1, hi = 400
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid }
  return { d: hi, target, position: target.clone().addScaledVector(dir, hi) }
}

/**
 * Frames a plan view: from above, tilted 15° towards the south (on a portrait screen towards the
 * west, so the house's long side runs up the screen), as close as lets every point show. A narrow
 * lens from further away keeps the wall tops from leaning far over the rooms at the edges. The
 * distances to the boundary are framed too if they fit, then each side length of the plot that fits.
 */
export function planView(frame: FramePoint[], portrait: boolean, width: number, height: number) {
  const dir = (portrait ? new THREE.Vector3(-0.27, 0.96, 0) : new THREE.Vector3(0, 0.96, 0.27)).normalize()
  const go = (pts: FramePoint[]) => fit(pts, dir, PLAN_FOV, width, height, 1)
  const house = go(frame.filter(q => !q.label))
  const limit = house.d * LABEL_ROOM
  let pts = frame.filter(q => q.label !== 2)
  let best = go(pts)
  if (best.d > limit) return house
  for (const q of frame.filter(q => q.label === 2)) {
    const v = go([...pts, q])
    if (v.d <= limit) { pts = [...pts, q]; best = v }
  }
  return best
}

/** What a plan view of a floor frames: the house with its wall tops, and the distance labels. */
export function planFrame(b: Building, floor: number): FramePoint[] {
  const f = b.floors[floor] ?? b.floors[0]
  const wallTop = f.level + f.ceilingHeight
  const distances = b.plot.length > 2 ? boundaryDistances(b.plot, b.footprint) : []
  return [
    // a floor in the ground (a basement) is framed down to its own floor
    ...b.footprint.flatMap(p => [{ p, h: Math.min(b.ground, f.level), px: 8, py: 8 }, { p, h: wallTop, px: 8, py: 8 }]),
    ...distances.map(d => ({ p: mul(add(d.from, d.to), 0.5), h: 0.1, px: 72, py: 16, label: 1 as const })),
    ...b.plot.map((p, i) => ({ p: mul(add(p, b.plot[(i + 1) % b.plot.length]), 0.5), h: 0.1, px: 34, py: 14, label: 2 as const })),
  ]
}

interface Pose { pos: THREE.Vector3; target: THREE.Vector3; fov: number }

/** Where the camera goes for a request, for a canvas of this size. */
function resolve(b: Building, req: ViewReq, width: number, height: number, cam: THREE.PerspectiveCamera, target: THREE.Vector3, groundAt?: (p: P2) => number | null): Pose | null {
  const portrait = width / Math.max(1, height) < 0.9
  const hb = b.bbox
  const cx = (hb.minX + hb.maxX) / 2, cy = (hb.minY + hb.maxY) / 2
  const ridge = b.levels.ridge
  const house = (px: number) => b.footprint.flatMap(p => [{ p, h: b.ground, px, py: px }, { p, h: ridge, px, py: px }])
  const area = groundArea(b)
  const along = (dir: [number, number, number], px: number, targetY = 2.2, pts = house(px)) => {
    const v = fit(pts, new THREE.Vector3(...dir).normalize(), FOV, width, height, targetY)
    return { pos: v.position, target: v.target, fov: FOV }
  }
  if (req.kind === 'north') {
    const off = cam.position.clone().sub(target)
    const flat = Math.hypot(off.x, off.z)
    const n = THREE.MathUtils.degToRad(req.northDeg)
    // the camera south of the target, looking north
    return { pos: new THREE.Vector3(target.x - Math.sin(n) * flat, cam.position.y, target.z + Math.cos(n) * flat), target: target.clone(), fov: cam.fov }
  }
  if (req.kind === 'orbit') {
    const p = orbitPosition(req.pivot, req.heading, req.elevation, req.dist)
    return { pos: new THREE.Vector3(...p), target: new THREE.Vector3(...req.pivot), fov: req.fov ?? cam.fov }
  }
  if (req.kind === 'pose') return { pos: new THREE.Vector3(...req.pos), target: new THREE.Vector3(...req.target), fov: req.fov ?? cam.fov }
  if (req.kind === 'pan') {
    const at = new THREE.Vector3(...req.at)
    cam.updateMatrixWorld()
    const v = at.clone().applyMatrix4(cam.matrixWorldInverse)
    const depth = -v.z
    if (depth <= 0.1) return null
    const h = depth * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)), w = h * (width / Math.max(1, height))
    // where it should be, in the camera's own frame at the same depth; the camera moves by the difference
    const want = new THREE.Vector3((req.x * 2 - 1) * w, (1 - req.y * 2) * h, v.z)
    const shift = v.sub(want).applyQuaternion(cam.quaternion)
    return { pos: cam.position.clone().add(shift), target: target.clone().add(shift), fov: cam.fov }
  }
  if (req.kind === 'focus') {
    const at = new THREE.Vector3(...req.at)
    // from where the camera is now, closer or further so the thing fills a good part of the view
    const dir = cam.position.clone().sub(target)
    if (dir.lengthSq() < 1e-6) dir.set(0.4, 0.7, 0.6)
    dir.normalize()
    if (dir.y < 0.35) { dir.y = 0.35; dir.normalize() }
    const d = THREE.MathUtils.clamp(req.radius / Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * 1.4, 4, 40)
    return { pos: at.clone().addScaledVector(dir, d), target: at, fov: cam.fov }
  }
  if (req.kind === 'room') {
    const f = b.floors[req.floor]
    const r = f?.rooms.find(x => x.name === req.room)
    if (!f || !r) return null
    const top = f.level + f.ceilingHeight
    const poly = r.polygon ?? [add(r.at, [-2, -2]), add(r.at, [2, -2]), add(r.at, [2, 2]), add(r.at, [-2, 2])]
    // the room with a metre round it, so its walls and doors show
    const pts = poly.flatMap(p => [{ p, h: f.level, px: 40, py: 40 }, { p, h: top, px: 40, py: 40 }])
    const v = planView(pts, portrait, width, height)
    return { pos: v.position, target: v.target, fov: PLAN_FOV }
  }
  const plan = planFloorOf(req.id)
  if (plan != null) {
    const frame = planFrame(b, Math.min(plan, b.floors.length - 1))
    const v = planView(req.tight ? frame.filter(q => !q.label) : frame, portrait, width, height)
    return { pos: v.position, target: v.target, fov: PLAN_FOV }
  }
  switch (req.id) {
    case 'tomt': {
      const v = planView([...area.map(p => ({ p, h: b.ground, px: 16, py: 16 })), ...b.footprint.map(p => ({ p, h: ridge, px: 8, py: 8 }))], portrait, width, height)
      return { pos: v.position, target: v.target, fov: PLAN_FOV }
    }
    case 'gata': {
      // standing outside the plot on the side of the front door, eight metres out and a little
      // above eye height to see over the hedges, two metres to the side of the house's middle
      const n = entranceSide(b)
      const reach = Math.max(...area.map(p => (p[0] - cx) * n[0] + (p[1] - cy) * n[1])) + 8
      const pos = new THREE.Vector3(cx + n[0] * reach - n[1] * 2, b.ground + 3.6, -(cy + n[1] * reach + n[0] * 2))
      const tgt = new THREE.Vector3(cx + n[0] * 2, b.ground + 3.2, -(cy + n[1] * 2))
      return { pos, target: tgt, fov: 50 }
    }
    case 'tradgard': return along([-0.12, 0.36, 1], 70, 2.4)
    case 'baksida': return along([0.75, 0.6, -0.6], 80, 2.2)
    case 'terrass': {
      const t = terracePose(b, groundAt)
      if (t) return t
      return along([-0.62, 0.62, 0.62], 90, 2.2)
    }
    default: return along([-0.62, 0.62, 0.62], 90, 2.2)
  }
}

interface Flight { t0: number; dur: number; p0: THREE.Vector3; p1: THREE.Vector3; q0: THREE.Vector3; q1: THREE.Vector3; f0: number; f1: number; arc: number; done?: () => void; still?: boolean
  /** a flight round a moving pivot: heading, tilt and distance at both ends, and the swell half way */
  orbit?: { h0: number; h1: number; e0: number; e1: number; d0: number; d1: number; swell: number }
}

/**
 * The house build's orbit round one room or one floor (CameraRig's `orbit`): the pivot it turns
 * round, the distance limits and the tilt they map to, the parts of the canvas covered at its edges
 * (the pivot is kept in the middle of the rest), furniture the camera must not stand in, and where
 * the live heading, tilt and distance are written each frame (for the page and the tests).
 */
export interface OrbitSpec {
  pivot: V3
  dMin: number
  dMax: number
  elev: [number, number]
  insets: { t: number; b: number; l: number; r: number }
  /** px the room is lifted by the lens shift alone, on top of the insets (never fitted to): a card low over the picture */
  shiftUp?: number
  obs?: Obstacle[]
  /** the lowest tilt at a heading and distance (the ground would hide the room from lower down) */
  lift?: (heading: number, dist: number) => number
  /** the heading, on every change of a degree or more; `moving`: still turning (a finger on it, or the turn running out) */
  onHeading?: (deg: number, moving: boolean) => void
  live?: { current: OrbitLive | null }
}
export interface OrbitLive { heading: number; elevation: number; dist: number; pivot: V3; flying: boolean; pivotPx: { x: number; y: number } | null; size: { w: number; h: number } }

/** Heading (as headingOf), tilt and distance of a camera position round a pivot. */
function sphericalOf(pos: THREE.Vector3, pivot: THREE.Vector3) {
  const ox = pos.x - pivot.x, oy = pos.y - pivot.y, oz = pos.z - pivot.z
  const flat = Math.hypot(ox, oz)
  return { heading: THREE.MathUtils.radToDeg(Math.atan2(-ox, oz)), elevation: THREE.MathUtils.radToDeg(Math.atan2(oy, flat)), dist: Math.hypot(flat, oy) }
}
const setOrbitPos = (out: THREE.Vector3, pivot: THREE.Vector3, h: number, e: number, d: number) => { const p = orbitPosition([pivot.x, pivot.y, pivot.z], h, e, d); return out.set(p[0], p[1], p[2]) }
/** Whether a camera position stands in a piece of furniture (or a fitting) that reaches above it. */
function inObstacle(obs: Obstacle[], p: THREE.Vector3) {
  const x = p.x, y = -p.z
  return obs.some(o => {
    if (o.wall || o.y1 <= p.y || o.y0 > p.y) return false
    const ca = Math.cos(o.angle), sa = Math.sin(o.angle), dx = x - o.c[0], dy = y - o.c[1]
    return Math.abs(dx * ca + dy * sa) <= o.hx + 0.15 && Math.abs(-dx * sa + dy * ca) <= o.hy + 0.15
  })
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

/**
 * Orbit controls with flights. Every request flies there (about a second), and so does a double
 * click or double tap on something. The target stays on and round the plot, so a pan never loses
 * the house; the camera cannot go under the ground or past straight above.
 */
/**
 * How fast a drag turns the house build's orbit (OrbitControls' default is 1): one swipe across the
 * picture turns the room about a quarter, not half of it, so she does not overshoot.
 */
const ORBIT_ROTATE = 0.4

export function CameraRig({ b, cmd, dblFly, onUserMove, onFly, orbit }: {
  b: Building; cmd: ViewCmd; dblFly: boolean; onUserMove?: () => void
  /** a double click or double tap starts a flight (its first tap may have selected something);
   * `firstAt`: when the first tap of a double tap was handled (performance.now()) */
  onFly?: (firstAt?: number) => void
  /** the house build: turn round one room or floor (OrbitSpec); undefined or null keeps the views as they are */
  orbit?: OrbitSpec | null
}) {
  const { camera, size, gl, scene } = useThree()
  const cam = camera as THREE.PerspectiveCamera
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null)
  const fl = useRef<Flight | null>(null)
  const moved = useRef(false)
  const first = useRef(true)
  const cb = useRef({ b, dblFly, onUserMove, onFly, cmd, orbit })
  cb.current = { b, dblFly, onUserMove, onFly, cmd, orbit }
  // the lens shift of the orbit (setViewOffset): where it is, where it goes, and since when
  const shift = useRef({ x: 0, y: 0, x0: 0, y0: 0, x1: 0, y1: 0, t0: 0, dur: 1, on: false, w: 0, h: 0 })
  const lastHeading = useRef(NaN)
  const prevFrameHeading = useRef(NaN)
  const wasMoving = useRef(false)
  const bounds = useMemo(() => {
    const area = groundArea(b)
    const xs = area.map(p => p[0]), ys = area.map(p => p[1])
    // on a terrain the camera may go down to its lowest pad or wall foot (a lower street, a lake shore)
    const t = b.site?.terrain
    const low = t ? Math.min(b.ground, ...t.pads.map(p => p.z), ...t.walls.map(w => w.bottom)) : b.ground
    return { x0: Math.min(...xs) - 14, x1: Math.max(...xs) + 14, z0: -Math.max(...ys) - 14, z1: -Math.min(...ys) + 14, y0: low, y1: Math.max(9, b.levels.ridge + 1) }
  }, [b])
  const tmp = useMemo(() => ({ t: new THREE.Vector3(), d: new THREE.Vector3() }), [])
  // the height of the ground under a point, from the scene itself (a terrace on a slope)
  const groundAt = useMemo(() => {
    const ray = new THREE.Raycaster(), from = new THREE.Vector3(), down = new THREE.Vector3(0, -1, 0)
    return (p: P2) => {
      ray.set(from.set(p[0], 600, -p[1]), down)
      const h = firstHit(ray, scene, 1200, d => d.kind !== 'ground' && d.kind !== 'surroundings')
      return h ? h.point.y : null
    }
  }, [scene])
  // a coarse pointer (a finger) pinches in calmer steps
  const coarse = useMemo(() => { try { return window.matchMedia?.('(pointer: coarse)').matches ?? false } catch { return false } }, [])

  const fly = (pose: Pose, instant: boolean, done?: () => void, still?: boolean, req?: Extract<ViewReq, { kind: 'orbit' }>) => {
    const c = controls.current
    const q0 = c ? c.target.clone() : new THREE.Vector3()
    if (req) {
      // round the pivot: heading the short way round, tilt and distance together, the pivot gliding
      const from = sphericalOf(cam.position, q0)
      const ms = instant ? 0 : req.ms ?? 900
      shiftTo(ms)
      if (ms <= 0) {
        cam.position.copy(pose.pos)
        if (c) c.target.copy(pose.target)
        cam.fov = pose.fov
        cam.updateProjectionMatrix()
        cam.lookAt(pose.target)
        fl.current = null
        done?.()
        return
      }
      fl.current = {
        t0: performance.now(), dur: ms, p0: cam.position.clone(), p1: pose.pos.clone(), q0, q1: pose.target.clone(), f0: cam.fov, f1: pose.fov, arc: 0, done,
        orbit: { h0: from.heading, h1: from.heading + turnBetween(from.heading, req.heading), e0: from.elevation, e1: req.elevation, d0: from.dist, d1: req.dist, swell: req.swell ?? 1 },
      }
      return
    }
    const travel = cam.position.distanceTo(pose.pos) + q0.distanceTo(pose.target) * 0.5
    if (instant || travel < 0.01) {
      cam.position.copy(pose.pos)
      if (c) c.target.copy(pose.target)
      cam.fov = pose.fov
      cam.updateProjectionMatrix()
      cam.lookAt(pose.target)
      fl.current = null
      done?.()
      return
    }
    fl.current = {
      t0: performance.now(), dur: THREE.MathUtils.clamp(650 + travel * 14, 750, 1100),
      p0: cam.position.clone(), p1: pose.pos.clone(), q0, q1: pose.target.clone(), f0: cam.fov, f1: pose.fov,
      // a long flight rises a little on the way, so it passes over the house rather than through it
      arc: Math.min(7, travel * 0.12), done, still,
    }
  }

  // a new request
  useEffect(() => {
    const pose = resolve(b, cmd.req, size.width, size.height, cam, controls.current?.target ?? new THREE.Vector3(), groundAt)
    if (!pose) return
    moved.current = false
    const instant = !!cmd.instant
    first.current = false
    fly(pose, instant, cmd.done, cmd.req.kind === 'pose' && !!cmd.req.walk, cmd.req.kind === 'orbit' ? cmd.req : undefined)
  }, [cmd.seq]) // eslint-disable-line react-hooks/exhaustive-deps
  // the canvas changed shape (a side panel opened, a tablet turned): frame the same view again,
  // unless the camera has been moved by hand since
  useEffect(() => {
    if (moved.current) return
    const req = cb.current.cmd.req
    if (req.kind !== 'view' && req.kind !== 'room') return
    const pose = resolve(b, req, size.width, size.height, cam, controls.current?.target ?? new THREE.Vector3(), groundAt)
    if (!pose) return
    // a flight under way (the panel opened with the new view) lands where the new shape wants it
    const f = fl.current
    if (f) { f.p1.copy(pose.pos); f.q1.copy(pose.target); f.f1 = pose.fov }
    else fly(pose, false)
  }, [size.width, size.height]) // eslint-disable-line react-hooks/exhaustive-deps
  // walking uses the camera too, with its usual lens (and no lens shift)
  useEffect(() => () => { cam.fov = FOV; cam.clearViewOffset(); cam.updateProjectionMatrix() }, [cam])

  // ---------- the orbit of the house build ----------
  /** The lens shift that puts the pivot in the middle of the part of the canvas no panel covers. */
  const shiftGoal = () => {
    const o = cb.current.orbit
    if (!o) return { x: 0, y: 0 }
    return { x: (o.insets.r - o.insets.l) / 2, y: (o.insets.b + (o.shiftUp ?? 0) - o.insets.t) / 2 }
  }
  /** Starts the lens shift towards where the orbit wants it, over `ms`. */
  function shiftTo(ms: number) {
    const s = shift.current, g = shiftGoal()
    s.x0 = s.x; s.y0 = s.y; s.x1 = g.x; s.y1 = g.y; s.t0 = performance.now(); s.dur = Math.max(1, ms)
    if (ms <= 0) { s.x = g.x; s.y = g.y }
  }
  const insetKey = orbit ? `${orbit.insets.t}|${orbit.insets.b}|${orbit.insets.l}|${orbit.insets.r}|${orbit.shiftUp ?? 0}` : ''
  // the panels at the edges changed: the room slides over into the free part in 300 ms
  useEffect(() => { if (!fl.current?.orbit) shiftTo(300) }, [insetKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const orbitOn = !!orbit
  useEffect(() => {
    const c = controls.current
    if (orbitOn) return
    // back to the views: the limits and the lens as the views have them
    const s = shift.current
    s.x = s.y = s.x0 = s.y0 = s.x1 = s.y1 = 0
    if (s.on) { cam.clearViewOffset(); s.on = false }
    if (c) { c.minPolarAngle = 0; c.maxPolarAngle = Math.PI / 2.02; c.minDistance = 2.5; c.maxDistance = 130; c.enablePan = true }
    lastHeading.current = NaN
  }, [orbitOn, cam])

  // double click (mouse) or double tap (finger): fly to the spot. A tap is timed from its
  // pointerdown: the second must come down within 450 ms and 50 px of the first, neither may move
  // more than 10 px, and its end counts on pointerup or pointercancel (Safari cancels a touch the
  // page has taken over). A second finger is a pinch, not a tap.
  // The taps live outside the listeners: the first tap of a double tap often selects something,
  // and on a tablet the bar that docks under the picture changes the canvas's size, which sets the
  // listeners up again; the tap before must still count.
  const taps = useRef<{ last: { t: number; x: number; y: number; seen: number } | null; cur: { id: number; t: number; x: number; y: number; second: boolean; moved: boolean } | null; touches: Set<number>; flew: number }>({ last: null, cur: null, touches: new Set(), flew: -Infinity })
  const sizeNow = useRef(size)
  sizeNow.current = size
  useEffect(() => {
    const el = gl.domElement
    const ray = new THREE.Raycaster()
    const go = (x: number, y: number, firstAt?: number) => {
      if (!cb.current.dblFly) return
      const r = el.getBoundingClientRect()
      ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), cam)
      const h = firstHit(ray, scene, 400)
      if (!h) return
      const c = controls.current
      const dist = c ? cam.position.distanceTo(c.target) : 20
      // about a third of the way in each time: with a quarter of the distance as the radius the
      // camera ended where it was (radius 9 is seen from 30 m) and a double tap from the overview
      // only turned the view a little
      const radius = THREE.MathUtils.clamp(dist * 0.13, 1.2, 8)
      moved.current = true
      cb.current.onUserMove?.()
      cb.current.onFly?.(firstAt)
      const { width, height } = sizeNow.current
      fly(resolve(cb.current.b, { kind: 'focus', at: h.point.toArray() as [number, number, number], radius }, width, height, cam, c?.target ?? h.point)!, false)
    }
    const s = taps.current
    // a double tap also makes the browser send a dblclick: the flight has started already
    const dbl = (e: MouseEvent) => { if (performance.now() - s.flew > 700) go(e.clientX, e.clientY) }
    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return
      // a primary pointer starts a new touch: no other finger is down (a lost pointerup is forgotten)
      if (e.isPrimary) s.touches.clear()
      s.touches.add(e.pointerId)
      if (s.touches.size > 1) { s.cur = null; s.last = null; return }
      // the time the finger came down, not when a busy frame got round to the event
      const now = e.timeStamp
      const second = !!s.last && now - s.last.t <= 450 && Math.hypot(e.clientX - s.last.x, e.clientY - s.last.y) <= 50
      s.cur = { id: e.pointerId, t: now, x: e.clientX, y: e.clientY, second, moved: false }
    }
    const move = (e: PointerEvent) => {
      const c = s.cur
      if (!c || e.pointerId !== c.id) return
      if (Math.hypot(e.clientX - c.x, e.clientY - c.y) > 10) { c.moved = true; s.last = null }
    }
    const up = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return
      s.touches.delete(e.pointerId)
      const c = s.cur
      if (!c || e.pointerId !== c.id) return
      s.cur = null
      if (c.moved) { s.last = null; return }
      if (c.second) { const first = s.last?.seen; s.last = null; s.flew = performance.now(); go(c.x, c.y, first); return }
      s.last = { t: c.t, x: c.x, y: c.y, seen: performance.now() }
    }
    el.addEventListener('dblclick', dbl)
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    return () => {
      el.removeEventListener('dblclick', dbl)
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
    }
  }, [gl, cam, scene]) // eslint-disable-line react-hooks/exhaustive-deps

  useFrame(() => {
    const c = controls.current
    if (!c) return
    const f = fl.current
    const o = cb.current.orbit
    if (o) orbitLens()
    if (f) {
      const t = Math.min(1, (performance.now() - f.t0) / f.dur)
      const e = ease(t)
      tmp.t.lerpVectors(f.q0, f.q1, e)
      if (f.orbit) {
        // the controls must not clamp the flight to the limits of the room it left
        c.minDistance = 0; c.maxDistance = Infinity; c.minPolarAngle = 0; c.maxPolarAngle = Math.PI
        const q = f.orbit
        const d = (q.d0 + (q.d1 - q.d0) * e) * (1 + (q.swell - 1) * Math.sin(Math.PI * t))
        setOrbitPos(cam.position, tmp.t, q.h0 + (q.h1 - q.h0) * e, q.e0 + (q.e1 - q.e0) * e, d)
      } else {
        cam.position.lerpVectors(f.p0, f.p1, e)
        cam.position.y += f.arc * Math.sin(Math.PI * t)
      }
      c.target.copy(tmp.t)
      const fov = f.f0 + (f.f1 - f.f0) * e
      if (Math.abs(cam.fov - fov) > 1e-4) { cam.fov = fov; cam.updateProjectionMatrix() }
      cam.lookAt(tmp.t)
      if (t >= 1) {
        fl.current = null
        // landed round the pivot: the limits of the new room from the next frame on
        if (f.orbit && o) { c.minDistance = o.dMin; c.maxDistance = o.dMax; c.minPolarAngle = c.maxPolarAngle = THREE.MathUtils.degToRad(90 - f.orbit.e1) }
        // a pose into the walk is not an orbit: keep the controls from correcting it before the walk takes over
        if (f.still) c.enabled = false
        f.done?.()
      }
      if (o) orbitLive(true)
      return
    }
    if (o) { orbitHold(o, c); orbitLive(false); return }
    // keep the target on and round the plot: shift camera and target together
    const t = c.target
    const x = THREE.MathUtils.clamp(t.x, bounds.x0, bounds.x1), y = THREE.MathUtils.clamp(t.y, bounds.y0, bounds.y1), z = THREE.MathUtils.clamp(t.z, bounds.z0, bounds.z1)
    if (x !== t.x || y !== t.y || z !== t.z) {
      tmp.d.set(x - t.x, y - t.y, z - t.z)
      t.add(tmp.d)
      cam.position.add(tmp.d)
    }
    if (cam.position.y < bounds.y0 + 0.4) cam.position.y = bounds.y0 + 0.4
  })

  /** The orbit at rest: the target on the pivot, the distance in its limits, the tilt from the distance, out of the furniture. */
  function orbitHold(o: OrbitSpec, c: NonNullable<typeof controls.current>) {
    tmp.t.set(...o.pivot)
    c.target.copy(tmp.t)
    c.enablePan = false
    c.minDistance = o.dMin
    c.maxDistance = o.dMax
    const sp = sphericalOf(cam.position, tmp.t)
    let d = THREE.MathUtils.clamp(sp.dist, o.dMin, o.dMax)
    // the tilt from the distance, and higher where the ground (a terrace on the slope) would hide the room
    const tilt = (dd: number) => { const e = elevationAt(dd, o.dMin, o.dMax, o.elev); return o.lift ? Math.max(e, o.lift(sp.heading, dd)) : e }
    let el = tilt(d)
    setOrbitPos(tmp.d, tmp.t, sp.heading, el, d)
    // the camera never stands in a wardrobe: further out until it is clear of it (walls are cut, so they do not count)
    if (o.obs?.length) for (let k = 0; k < 40 && d < o.dMax && inObstacle(o.obs, tmp.d); k++) { d = Math.min(o.dMax, d + 0.1); el = tilt(d); setOrbitPos(tmp.d, tmp.t, sp.heading, el, d) }
    const polar = THREE.MathUtils.degToRad(90 - el)
    c.minPolarAngle = polar
    c.maxPolarAngle = polar
    if (tmp.d.distanceToSquared(cam.position) > 1e-10) { cam.position.copy(tmp.d); cam.lookAt(tmp.t) }
    const h = ((sp.heading % 360) + 360) % 360
    // turning: the heading moved this frame; once it rests the heading is told once more as still
    const moving = Math.abs(turnBetween(prevFrameHeading.current, h)) > 0.05
    prevFrameHeading.current = h
    if (o.onHeading && !(Math.abs(turnBetween(lastHeading.current, h)) < 1)) { lastHeading.current = h; o.onHeading(h, moving); wasMoving.current = moving }
    else if (o.onHeading && wasMoving.current && !moving) { wasMoving.current = false; o.onHeading(h, false) }
  }
  /** The lens shift, eased towards its goal, and kept for the canvas size of now. */
  function orbitLens() {
    const s = shift.current
    const k = Math.min(1, (performance.now() - s.t0) / s.dur), e = k * k * (3 - 2 * k)
    s.x = s.x0 + (s.x1 - s.x0) * e
    s.y = s.y0 + (s.y1 - s.y0) * e
    const w = size.width, h = size.height
    const v = cam.view
    if (!s.on || !v || v.fullWidth !== w || v.fullHeight !== h || Math.abs(v.offsetX - s.x) > 0.01 || Math.abs(v.offsetY - s.y) > 0.01) {
      cam.setViewOffset(w, h, s.x, s.y, w, h)
      s.on = true
    }
  }
  const pv = useMemo(() => new THREE.Vector3(), [])
  function orbitLive(flying: boolean) {
    const o = cb.current.orbit
    if (!o?.live) return
    const c = controls.current
    const at = c ? c.target : tmp.t
    const sp = sphericalOf(cam.position, at)
    cam.updateMatrixWorld()
    pv.set(...o.pivot).project(cam)
    o.live.current = {
      heading: Math.round((((sp.heading % 360) + 360) % 360) * 100) / 100, elevation: Math.round(sp.elevation * 100) / 100, dist: Math.round(sp.dist * 1000) / 1000,
      pivot: [at.x, at.y, at.z], flying,
      pivotPx: pv.z < 1 ? { x: ((pv.x + 1) / 2) * size.width, y: ((1 - pv.y) / 2) * size.height } : null,
      size: { w: size.width, h: size.height },
    }
  }

  return (
    <OrbitControls ref={controls} makeDefault enableDamping dampingFactor={0.12} zoomSpeed={coarse ? 0.5 : 1} rotateSpeed={orbitOn ? ORBIT_ROTATE : 1} maxPolarAngle={Math.PI / 2.02} minDistance={2.5} maxDistance={130}
      onStart={() => { if (!fl.current?.orbit) fl.current = null; moved.current = true; cb.current.onUserMove?.() }} />
  )
}

/**
 * Turns the compass needle so N points to grid north as seen on screen. northDeg: grid north,
 * clockwise from the plot's +y. Looking straight down, the screen's up decides.
 */
export function CompassDriver({ el, northDeg }: { el: MutableRefObject<HTMLElement | null>; northDeg: number }) {
  const v = useMemo(() => ({ d: new THREE.Vector3(), last: NaN }), [])
  useFrame(({ camera }) => {
    const e = el.current
    if (!e) return
    camera.getWorldDirection(v.d)
    if (Math.hypot(v.d.x, v.d.z) < 0.2) v.d.set(0, 1, 0).applyQuaternion(camera.quaternion)
    const heading = (Math.atan2(v.d.x, -v.d.z) * 180) / Math.PI
    const a = Math.round((northDeg - heading) * 2) / 2
    if (a === v.last) return
    v.last = a
    e.style.transform = `rotate(${a}deg)`
  })
  return null
}

/** The heading the camera looks along, clockwise from the plot's +y, for turning north up. */
export function headingOf(camera: THREE.Camera) {
  const d = new THREE.Vector3()
  camera.getWorldDirection(d)
  return (Math.atan2(d.x, -d.z) * 180) / Math.PI
}

/**
 * Keeps a DOM element (the buttons next to the selected thing) over a point of the scene: it sets
 * --ax and --ay in pixels on the element, and data-hidden when the point is behind the camera.
 */
export function AnchorDriver({ el, at }: { el: MutableRefObject<HTMLElement | null>; at: [number, number, number] | null }) {
  const size = useThree(s => s.size)
  const v = useMemo(() => ({ p: new THREE.Vector3(), x: NaN, y: NaN, hidden: '', t: -Infinity, clear: [] as Rect[], el: null as HTMLElement | null }), [])
  useFrame(({ camera }) => {
    const e = el.current
    if (!e || !at) return
    v.p.set(at[0], at[1], at[2]).project(camera)
    const hidden = v.p.z > 1 || Math.abs(v.p.x) > 1.05 || Math.abs(v.p.y) > 1.05 ? '1' : ''
    const x = Math.round(((v.p.x + 1) / 2) * size.width), y = Math.round(((1 - v.p.y) / 2) * size.height)
    if (hidden !== v.hidden || e !== v.el) { v.hidden = hidden; if (hidden) e.dataset.hidden = '1'; else delete e.dataset.hidden }
    // the buttons on the picture the bar must leave free, measured twice a second (a layout read)
    const now = performance.now()
    let moved = false
    if (now - v.t > 500) {
      v.t = now
      const clear = keepClearRects(e.parentElement)
      moved = clear.length !== v.clear.length || clear.some((r, i) => r.l !== v.clear[i].l || r.t !== v.clear[i].t || r.r !== v.clear[i].r || r.b !== v.clear[i].b)
      v.clear = clear
    }
    // a new bar (the same thing chosen again) has no place yet, even where the anchor has not moved
    if (x === v.x && y === v.y && !moved && e === v.el) return
    v.x = x; v.y = y; v.el = e
    const p = placeBar({ x, y }, { w: e.offsetWidth || 240, h: e.offsetHeight || 60 }, { w: size.width, h: size.height }, v.clear)
    e.style.setProperty('--ax', `${p.ax}px`)
    e.style.setProperty('--ay', `${p.ay}px`)
    e.classList.toggle('below', p.below)
    // shown from its first place on (studio.css): before that it would sit at the top left corner
    if (!e.dataset.placed) e.dataset.placed = '1'
  })
  return null
}

/** A box on the picture, in pixels from its top left corner. */
export interface Rect { l: number; t: number; r: number; b: number }

/** The boxes of the visible `[data-keepclear]` elements inside `host`, relative to it. */
function keepClearRects(host: HTMLElement | null): Rect[] {
  if (!host) return []
  const o = host.getBoundingClientRect()
  const out: Rect[] = []
  host.querySelectorAll<HTMLElement>('[data-keepclear]').forEach(k => {
    const r = k.getBoundingClientRect()
    if (r.width > 0 && r.height > 0) out.push({ l: Math.round(r.left - o.left), t: Math.round(r.top - o.top), r: Math.round(r.right - o.left), b: Math.round(r.bottom - o.top) })
  })
  return out
}

/**
 * Where the selection bar goes for an anchor at `a` (pixels on the picture): centred over it, or
 * under it when there is no room above, kept inside the picture, and off the buttons in `clear`
 * (Ångra, Gör om, Återställ vyn): first on the other side of the anchor, else moved sideways, else
 * pushed down below them. `ax`, `ay` are the anchor point the bar's CSS hangs from.
 */
export function placeBar(a: { x: number; y: number }, bar: { w: number; h: number }, pic: { w: number; h: number }, clear: Rect[]): { ax: number; ay: number; below: boolean } {
  const GAP = 16, M = 6
  const half = Math.min(pic.w / 2 - 6, bar.w / 2 + 6)
  const cx = (x: number) => THREE.MathUtils.clamp(x, half, pic.w - half)
  const box = (ax: number, ay: number, below: boolean): Rect => ({ l: ax - bar.w / 2, r: ax + bar.w / 2, t: below ? ay + GAP : ay - GAP - bar.h, b: below ? ay + GAP + bar.h : ay - GAP })
  const hits = (q: Rect) => clear.filter(c => q.l < c.r + M && q.r > c.l - M && q.t < c.b + M && q.b > c.t - M)
  const fits = (q: Rect) => q.t >= 0 && q.b <= pic.h
  const ax = cx(a.x), ay = THREE.MathUtils.clamp(a.y, 8, pic.h - 8)
  const below = a.y < bar.h + GAP + 8
  const first = box(ax, ay, below)
  const hit = hits(first)
  if (!hit.length) return { ax, ay, below }
  // the other side of the anchor
  const flip = box(ax, ay, !below)
  if (fits(flip) && !hits(flip).length) return { ax, ay, below: !below }
  // sideways, as little as it takes
  let best: number | null = null
  for (const c of hit) for (const nx of [c.r + M + bar.w / 2, c.l - M - bar.w / 2]) {
    const x = cx(nx)
    if (hits(box(x, ay, below)).length) continue
    if (best === null || Math.abs(x - ax) < Math.abs(best - ax)) best = x
  }
  if (best !== null) return { ax: best, ay, below }
  // under the buttons
  const low = Math.max(...hit.map(c => c.b)) + M
  return { ax, ay: Math.min(Math.max(ay, low - GAP), pic.h - GAP - bar.h), below: true }
}
