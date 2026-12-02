// An independent check of a furnished room against the hard rules. It shares no code with the
// furnisher: footprints are tested by sampling points, walking by its own flood fill on its own
// grid. If the furnisher and this file disagree, one of them is wrong.
//
// Frame, stated here on its own: an item at `at` with rotation r (degrees, counter-clockwise) has
// its width along (cos r, sin r) and its front along (sin r, −cos r).
import type { FurnishedItem, FurnishResult, FurnishRoomInput } from '../../../src/features/studio/catalog/furnish'
import { catalog } from '../../../src/features/studio/catalog/registry'
import type { Collide, P2 } from '../../../src/features/studio/catalog/types'

export interface Violation { rule: string; detail: string }

interface Piece {
  label: string
  at: P2
  rot: number
  w: number
  d: number
  y0: number
  y1: number
  collide: Collide
  rug: boolean
  onWindow: boolean
  clearance: number
  role: string
  isNew: boolean
  index: number
  on?: number
  wallHung: boolean
}

interface Opening { kind: string; p0: P2; p1: P2; n: P2; width: number; sill: number; head: number; swing: string }

const toRad = (deg: number) => (deg * Math.PI) / 180

function inPoly(p: P2, poly: P2[]): boolean {
  let c = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j]
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c
  }
  return c
}

function segDist(p: P2, a: P2, b: P2): number {
  const ex = b[0] - a[0], ey = b[1] - a[1]
  const l2 = ex * ex + ey * ey
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / l2)) : 0
  return Math.hypot(p[0] - a[0] - ex * t, p[1] - a[1] - ey * t)
}

/** A point given in a piece's own frame (lx across, lz towards the front) in room coordinates. */
function world(pc: { at: P2; rot: number }, lx: number, lz: number): P2 {
  const c = Math.cos(toRad(pc.rot)), s = Math.sin(toRad(pc.rot))
  return [pc.at[0] + c * lx + s * lz, pc.at[1] + s * lx - c * lz]
}

function local(pc: { at: P2; rot: number }, p: P2): [number, number] {
  const c = Math.cos(toRad(pc.rot)), s = Math.sin(toRad(pc.rot))
  const dx = p[0] - pc.at[0], dy = p[1] - pc.at[1]
  return [dx * c + dy * s, dx * s - dy * c]
}

/** A lattice of points over the rectangle lx ∈ [x0, x1], lz ∈ [z0, z1] in a piece's frame, edges included. */
function lattice(pc: { at: P2; rot: number }, x0: number, x1: number, z0: number, z1: number, step = 0.04): P2[] {
  const nx = Math.max(1, Math.ceil((x1 - x0) / step)), nz = Math.max(1, Math.ceil((z1 - z0) / step))
  const out: P2[] = []
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) out.push(world(pc, x0 + ((x1 - x0) * i) / nx, z0 + ((z1 - z0) * j) / nz))
  return out
}

const SHRINK = 0.006
const footprint = (pc: Piece, step?: number) => lattice(pc, -pc.w / 2 + SHRINK, pc.w / 2 - SHRINK, -pc.d / 2 + SHRINK, pc.d / 2 - SHRINK, step)

function inside(pc: Piece, p: P2, grow = -SHRINK): boolean {
  const [lx, lz] = local(pc, p)
  return Math.abs(lx) < pc.w / 2 + grow && Math.abs(lz) < pc.d / 2 + grow
}

function rectDist(pc: Piece, p: P2): number {
  const [lx, lz] = local(pc, p)
  return Math.hypot(Math.max(0, Math.abs(lx) - pc.w / 2), Math.max(0, Math.abs(lz) - pc.d / 2))
}

/** Whether two pieces share floor: some sample point of one lies inside the other. */
function footprintsMeet(a: Piece, b: Piece): boolean {
  if (Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]) > Math.hypot(a.w, a.d) / 2 + Math.hypot(b.w, b.d) / 2) return false
  return footprint(a).some(p => inside(b, p)) || footprint(b).some(p => inside(a, p))
}

const heights = (pc: Piece): [number, number] => (pc.collide === 'top-only' ? [Math.max(pc.y0, pc.y1 - 0.06), pc.y1] : [pc.y0, pc.y1])
const shareHeight = (a: Piece, b: Piece) => heights(a)[0] < heights(b)[1] - 0.005 && heights(b)[0] < heights(a)[1] - 0.005
/** in someone's way on the floor */
const stands = (pc: Piece) => pc.collide !== 'none' && pc.y0 < 1.9 && !pc.rug

/** Pieces that belong together: one may stand in the free depth the other wants. */
const COMPANIONS: [string, string][] = [['desk', 'desk-chair'], ['coat-rack', 'bench'], ['coat-rack', 'shoe-rack']]
const companions = (a: Piece, b: Piece) => a.on === b.index || b.on === a.index
  || COMPANIONS.some(([x, y]) => (a.role === x && b.role === y) || (a.role === y && b.role === x))

function openingsOf(input: FurnishRoomInput): Opening[] {
  const out: Opening[] = []
  for (const w of input.walls ?? []) {
    const L = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1])
    if (!L) continue
    const u: P2 = [(w.b[0] - w.a[0]) / L, (w.b[1] - w.a[1]) / L]
    const mid: P2 = [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2]
    let n: P2 = [-u[1], u[0]]
    if (!inPoly([mid[0] + n[0] * 0.05, mid[1] + n[1] * 0.05], input.polygon)) n = [u[1], -u[0]]
    for (const o of w.openings ?? []) {
      out.push({
        kind: o.kind, n, width: o.width,
        p0: [w.a[0] + u[0] * o.offset, w.a[1] + u[1] * o.offset],
        p1: [w.a[0] + u[0] * (o.offset + o.width), w.a[1] + u[1] * (o.offset + o.width)],
        sill: o.kind === 'window' ? o.sill ?? 0.9 : 0, head: o.head ?? 2.1,
        swing: o.kind === 'door' ? o.swing ?? 'in' : 'none',
      })
    }
  }
  return out
}

/** Whether p lies in the strip in front of an opening, `depth` into the room. */
function inFrontOf(o: Opening, p: P2, depth: number): boolean {
  const ux = (o.p1[0] - o.p0[0]) / o.width, uy = (o.p1[1] - o.p0[1]) / o.width
  const t = (p[0] - o.p0[0]) * ux + (p[1] - o.p0[1]) * uy
  const off = (p[0] - o.p0[0]) * o.n[0] + (p[1] - o.p0[1]) * o.n[1]
  return t > 0.004 && t < o.width - 0.004 && off > 0.004 && off < depth - 0.004
}

// ---------- walking between doors ----------

const STEP = 0.05

class Floor {
  readonly nx: number
  readonly ny: number
  readonly x0: number
  readonly y0: number
  readonly free: Float32Array

  constructor(poly: P2[], blockers: Piece[]) {
    const xs = poly.map(p => p[0]), ys = poly.map(p => p[1])
    // a grid that does not line up with the furnisher's
    this.x0 = Math.min(...xs) + 0.0125
    this.y0 = Math.min(...ys) + 0.0125
    this.nx = Math.ceil((Math.max(...xs) - this.x0) / STEP) + 1
    this.ny = Math.ceil((Math.max(...ys) - this.y0) / STEP) + 1
    this.free = new Float32Array(this.nx * this.ny)
    for (let j = 0; j < this.ny; j++) for (let i = 0; i < this.nx; i++) {
      const p: P2 = [this.x0 + i * STEP, this.y0 + j * STEP]
      let d = -1
      if (inPoly(p, poly)) {
        d = Infinity
        for (let k = 0; k < poly.length; k++) d = Math.min(d, segDist(p, poly[k], poly[(k + 1) % poly.length]))
        for (const b of blockers) d = Math.min(d, rectDist(b, p))
      }
      this.free[j * this.nx + i] = d
    }
  }

  private near(p: P2, radius: number, r: number): number[] {
    const out: number[] = []
    for (let j = 0; j < this.ny; j++) for (let i = 0; i < this.nx; i++) {
      const k = j * this.nx + i
      if (this.free[k] >= r && Math.hypot(this.x0 + i * STEP - p[0], this.y0 + j * STEP - p[1]) <= radius) out.push(k)
    }
    return out
  }

  /** Whether a disc of radius r can be moved from just inside door a to just inside door b. */
  connected(a: Opening, b: Opening, r: number): boolean {
    const inside = (o: Opening): P2 => [(o.p0[0] + o.p1[0]) / 2 + o.n[0] * (r + 0.05), (o.p0[1] + o.p1[1]) / 2 + o.n[1] * (r + 0.05)]
    const start = this.near(inside(a), 0.45, r)
    const goal = new Set(this.near(inside(b), 0.45, r))
    if (!start.length || !goal.size) return false
    const seen = new Uint8Array(this.free.length)
    const stack = [...start]
    for (const k of start) seen[k] = 1
    while (stack.length) {
      const k = stack.pop()!
      if (goal.has(k)) return true
      const i = k % this.nx
      for (const nb of [i > 0 ? k - 1 : -1, i < this.nx - 1 ? k + 1 : -1, k - this.nx, k + this.nx]) {
        if (nb < 0 || nb >= this.free.length || seen[nb] || this.free[nb] < r) continue
        seen[nb] = 1
        stack.push(nb)
      }
    }
    return false
  }

  /** Floor (m²) where a person could stand (0.25 m free all round) but cannot get to from any door. */
  walledIn(doors: Opening[]): number {
    const r = 0.25 - GRID_TOLERANCE
    const seen = new Uint8Array(this.free.length)
    const stack: number[] = []
    for (const d of doors) {
      const p: P2 = [(d.p0[0] + d.p1[0]) / 2 + d.n[0] * (r + 0.05), (d.p0[1] + d.p1[1]) / 2 + d.n[1] * (r + 0.05)]
      for (const k of this.near(p, 0.45, r)) if (!seen[k]) { seen[k] = 1; stack.push(k) }
    }
    while (stack.length) {
      const k = stack.pop()!
      const i = k % this.nx
      for (const nb of [i > 0 ? k - 1 : -1, i < this.nx - 1 ? k + 1 : -1, k - this.nx, k + this.nx]) {
        if (nb < 0 || nb >= this.free.length || seen[nb] || this.free[nb] < r) continue
        seen[nb] = 1
        stack.push(nb)
      }
    }
    let n = 0
    for (let k = 0; k < this.free.length; k++) if (this.free[k] >= 0.25 && !seen[k]) n++
    return n * STEP * STEP
  }

  /** The widest disc that gets from door a to door b, to the centimetre, or 0. */
  widest(a: Opening, b: Opening): number {
    let lo = 0, hi = 0.6
    if (!this.connected(a, b, 0.05)) return 0
    lo = 0.05
    while (hi - lo > 0.01) {
      const mid = (lo + hi) / 2
      if (this.connected(a, b, mid)) lo = mid
      else hi = mid
    }
    return lo
  }
}

// ---------- the check ----------

export const PASSAGE_RADIUS = 0.4
/** what two different 5 cm grids may disagree by */
export const GRID_TOLERANCE = 0.06

export function verify(input: FurnishRoomInput, result: FurnishResult): Violation[] {
  const bad: Violation[] = []
  const fail = (rule: string, detail: string) => bad.push({ rule, detail })
  const poly = input.polygon
  const ceiling = input.ceilingHeight ?? 2.5

  const pieces: Piece[] = []
  ;(input.existing ?? []).forEach((e, i) => {
    const item = e.catalogId ? catalog.get(e.catalogId) : undefined
    const y0 = e.elevation ?? item?.elevation ?? 0
    pieces.push({
      label: `existing ${e.catalogId ?? i}`, at: e.at, rot: e.rotation_deg, w: e.size.w, d: e.size.d, y0, y1: y0 + e.size.h,
      collide: e.collide ?? item?.collide ?? 'solid', rug: item?.placement === 'rug', onWindow: !!item?.onWindow,
      clearance: e.clearance ?? item?.clearance ?? 0, role: 'existing', isNew: false, index: -1 - i, wallHung: false,
    })
  })
  result.items.forEach((it: FurnishedItem, index) => {
    const item = catalog.get(it.catalogId)
    if (!item) { fail('catalogue', `${it.catalogId} is not in the catalogue`); return }
    pieces.push({
      label: `${it.catalogId}#${index}`, at: it.at, rot: it.rotation_deg, w: it.size.w, d: it.size.d, y0: it.elevation, y1: it.elevation + it.size.h,
      collide: item.collide, rug: item.placement === 'rug', onWindow: !!item.onWindow, clearance: item.clearance, role: it.role,
      isNew: true, index, on: it.on, wallHung: item.placement === 'wall',
    })
    if (it.status !== 'assumed' || it.source !== 'moblera-at-mig') fail('provenance', `${it.catalogId} is not marked as a suggestion`)
    if (item.fixed) fail('fixed', `${it.catalogId} is a fixed fitting and must not be placed`)
    if (it.colour && !/^#[0-9a-f]{6}$/.test(it.colour)) fail('colour', `${it.catalogId}: ${it.colour}`)
  })
  const fresh = pieces.filter(p => p.isNew)
  const opens = openingsOf(input)
  const doors = opens.filter(o => o.kind !== 'window')
  const windows = opens.filter(o => o.kind === 'window')

  for (const p of fresh) {
    // 1. inside the room
    if (!footprint(p).every(q => inPoly(q, poly))) fail('inside', `${p.label} reaches outside the room`)
    if (p.y1 > ceiling + 1e-6 || p.y0 < -1e-6) fail('ceiling', `${p.label} does not fit between floor and ceiling`)

    // 2. overlaps nothing that shares its height
    for (const o of pieces) {
      if (o === p || (o.isNew && o.index < p.index)) continue
      const bothRugs = p.rug && o.rug
      const solidPair = !p.rug && !o.rug && !p.onWindow && !o.onWindow && shareHeight(p, o)
      const curtainPair = (p.onWindow || o.onWindow) && !p.rug && !o.rug
      if ((bothRugs || solidPair || curtainPair) && footprintsMeet(p, o)) fail('overlap', `${p.label} overlaps ${o.label}`)
    }

    // 3. keeps out of every door's swing and landing
    if (p.y0 < 2.0) {
      for (const d of doors) {
        const depth = d.swing === 'in' ? Math.max(d.width, 0.6) : 0.6
        if (footprint(p).some(q => inFrontOf(d, q, depth))) fail('door', `${p.label} stands in a door's swing`)
      }
    }

    // 4. not in front of a window unless lower than the sill
    if (!p.rug && !p.onWindow) {
      for (const w of windows) {
        if (p.y1 > w.sill + 0.02 && p.y0 < w.head && footprint(p).some(q => inFrontOf(w, q, 0.5))) fail('window', `${p.label} (top ${p.y1.toFixed(2)}) stands in front of a window with sill ${w.sill}`)
      }
    }

    // 7. what stands on something stands on its top; what hangs on a wall has its back on one
    if (p.on != null) {
      const host = fresh.find(h => h.index === p.on)
      if (!host) fail('host', `${p.label} stands on nothing`)
      else if (Math.abs(host.y1 - p.y0) > 0.011) fail('host', `${p.label} floats ${(p.y0 - host.y1).toFixed(2)} m above ${host.label}`)
    }
    if (p.wallHung) {
      const back = world(p, 0, -p.d / 2)
      let best = Infinity
      for (let k = 0; k < poly.length; k++) best = Math.min(best, segDist(back, poly[k], poly[(k + 1) % poly.length]))
      if (best > 0.03) fail('wall', `${p.label} hangs ${best.toFixed(2)} m from the nearest wall`)
    }
  }

  // 5. the free depth in front of a piece stays free and inside the room
  for (const p of pieces) {
    if (!(p.clearance > 0)) continue
    const zone = lattice(p, -p.w / 2 + SHRINK, p.w / 2 - SHRINK, p.d / 2 + SHRINK, p.d / 2 + p.clearance - SHRINK)
    if (p.isNew && !zone.every(q => inPoly(q, poly))) fail('clearance', `${p.label} has no room for its ${p.clearance} m in front`)
    for (const o of pieces) {
      if (o === p || !stands(o) || (!p.isNew && !o.isNew) || companions(p, o)) continue
      if (zone.some(q => inside(o, q)) || footprint(o).some(q => { const [lx, lz] = local(p, q); return Math.abs(lx) < p.w / 2 - SHRINK && lz > p.d / 2 + SHRINK && lz < p.d / 2 + p.clearance - SHRINK })) {
        fail('clearance', `${o.label} stands in the free depth in front of ${p.label}`)
      }
    }
  }

  // a bed has at least one long side to get in from: 0.6 m free beside its lower half
  for (const p of fresh.filter(q => q.role === 'bed')) {
    const len = Math.min(1.2, p.d - 0.75)
    const free = [-1, 1].some(side => {
      const strip = lattice(p, side > 0 ? p.w / 2 + SHRINK : -p.w / 2 - 0.6, side > 0 ? p.w / 2 + 0.6 : -p.w / 2 - SHRINK, p.d / 2 - len, p.d / 2 - SHRINK)
      return strip.every(q => inPoly(q, poly)) && !pieces.some(o => o !== p && stands(o) && strip.some(q => inside(o, q)))
    })
    if (!free) fail('bed', `${p.label} has no free side to get in from`)
  }

  // 6. a person still gets between every pair of doors, and no floor ends up walled in
  if (doors.length >= 1) {
    const before = new Floor(poly, pieces.filter(p => !p.isNew && stands(p)))
    const after = new Floor(poly, pieces.filter(stands))
    if (before.walledIn(doors) < 0.05) {
      const lost = after.walledIn(doors)
      if (lost > 1.0) fail('walled-in', `${lost.toFixed(2)} m² of floor can no longer be reached from a door`)
    }
    for (let i = 0; i < doors.length; i++) for (let j = i + 1; j < doors.length; j++) {
      const was = before.widest(doors[i], doors[j])
      if (was === 0) continue
      const need = Math.min(was, PASSAGE_RADIUS) - GRID_TOLERANCE
      if (!after.connected(doors[i], doors[j], need)) {
        fail('passage', `between doors ${i} and ${j}: was ${(2 * was).toFixed(2)} m wide, now ${(2 * after.widest(doors[i], doors[j])).toFixed(2)} m`)
      }
    }
  }
  return bad
}

/** Each pair of doors: the width a person had to walk between them in the room as it was, and has now (metres, to 2 cm). */
export function passages(input: FurnishRoomInput, result: FurnishResult): { was: number; now: number }[] {
  const doors = openingsOf(input).filter(o => o.kind !== 'window')
  const piece = (at: P2, rot: number, w: number, d: number): Piece => ({
    label: '', at, rot, w, d, y0: 0, y1: 1, collide: 'solid', rug: false, onWindow: false, clearance: 0, role: '', isNew: false, index: 0, wallHung: false,
  })
  const old = (input.existing ?? []).filter(e => (e.collide ?? (e.catalogId ? catalog.get(e.catalogId)?.collide : undefined) ?? 'solid') !== 'none' && (e.elevation ?? 0) < 1.9)
    .map(e => piece(e.at, e.rotation_deg, e.size.w, e.size.d))
  const added = result.items.filter(i => { const it = catalog.require(i.catalogId); return it.collide !== 'none' && i.elevation < 1.9 && it.placement !== 'rug' })
    .map(i => piece(i.at, i.rotation_deg, i.size.w, i.size.d))
  const before = new Floor(input.polygon, old), after = new Floor(input.polygon, [...old, ...added])
  const out: { was: number; now: number }[] = []
  for (let i = 0; i < doors.length; i++) for (let j = i + 1; j < doors.length; j++) {
    out.push({ was: 2 * before.widest(doors[i], doors[j]), now: 2 * after.widest(doors[i], doors[j]) })
  }
  return out
}

/** Share of the floor covered by standing pieces. */
export function coverage(input: FurnishRoomInput, result: FurnishResult): number {
  let area = 0
  const poly = input.polygon
  for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; area += p[0] * q[1] - q[0] * p[1] }
  let covered = 0
  for (const it of result.items) {
    const item = catalog.require(it.catalogId)
    if (item.collide !== 'none' && it.elevation < 0.05) covered += it.size.w * it.size.d
  }
  return covered / Math.abs(area / 2)
}
