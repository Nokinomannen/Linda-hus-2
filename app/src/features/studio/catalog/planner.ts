// The constraint engine behind "Möblera åt mig": a room as a polygon with doors and windows,
// the things that stand in it, and one question asked of every new piece: may it stand here?
//
// Hard rules, all checked in `fits`:
//  1. the piece is inside the room polygon (rooms may be L-shaped);
//  2. it overlaps nothing that shares its height (a lamp may stand on a table, a picture may hang
//     over a sofa, a rug may lie under anything);
//  3. it keeps out of every door's swing and landing;
//  4. it does not stand in front of a window unless it is lower than the sill;
//  5. the free depth it wants in front stays free, and it leaves other pieces theirs;
//  6. a person can still walk between every pair of doors (0.8 m wide), and can still get to
//     every piece that has to be reached.
//
// Rule 6 is tested on a 5 cm grid of the floor: each cell knows its distance to the nearest wall
// or piece, and a walk is a chain of neighbouring cells that all keep the distance. Where the
// empty room lets a person through with 0.45 m to each side, the furnished room must too (so the
// real gap is at least 0.85 m, the grid's error included). Where the room itself is narrower, the
// narrowest place on the way must stay as wide as it was.
import {
  add, bounds, cleanPolygon, cross, dist, distPointRect, distToOutline, dot, frontZone, mul, norm, pointInPolygon, pointInRect,
  rect, rectInside, rectsOverlap, rotFacing, signedArea, sub, type Rect,
} from './geometry'
import type { CatalogItem, Collide, P2, Size3 } from './types'

// ---------- input ----------

export interface WallOpening {
  id?: string
  /** door: a leaf that swings. opening: a doorway without a leaf. window: light, not a way through. */
  kind: 'door' | 'window' | 'opening'
  /** along the wall from its point `a` to the nearest edge of the opening, metres */
  offset: number
  width: number
  /** window: sill above the floor (default 0.9). Doors and openings start at the floor. */
  sill?: number
  /** top of the opening above the floor (default 2.1) */
  head?: number
  /** door: where the leaf swings, seen from this room. Unknown is treated as 'in', the careful choice. */
  swing?: 'in' | 'out' | 'none'
}

/** A wall of the room, as its centre line or its inner face; it is matched to the nearest polygon edge. */
export interface WallSegment {
  id?: string
  a: P2
  b: P2
  /** when a and b are the wall's centre line: its thickness, so the wall is only matched to the faces it really has */
  thickness?: number
  openings?: WallOpening[]
}

/** Something that already stands in the room: fixed fittings, or furniture the customer placed. */
export interface ExistingItem {
  /** when it is a catalogue item: its behaviour (clearance, collision) is taken from the catalogue */
  catalogId?: string
  at: P2
  rotation_deg: number
  size: Size3
  elevation?: number
  collide?: Collide
  /** free depth to keep in front of it, metres; overrides the catalogue's */
  clearance?: number
}

// ---------- the room ----------

/** One edge of the room polygon seen from inside: from a to b, with the normal pointing into the room. */
export interface Face {
  index: number
  a: P2
  b: P2
  u: P2
  n: P2
  len: number
  openings: FaceOpening[]
  wallId?: string
}

export interface FaceOpening {
  kind: 'door' | 'window' | 'opening'
  /** along the face from a */
  t0: number
  t1: number
  sill: number
  head: number
  swing: 'in' | 'out' | 'none'
}

export interface Door { face: Face; centre: P2; width: number; swing: 'in' | 'out' | 'none'; zone: Rect }
export interface Window { face: Face; t0: number; t1: number; centre: P2; width: number; sill: number; head: number; zone: Rect }

/** A piece in the room as the rules see it. */
export interface Body {
  rect: Rect
  y0: number
  y1: number
  collide: Collide
  /** it is in the way of someone walking (anything solid below head height) */
  walk: boolean
  rug: boolean
  onWindow: boolean
  /** rectangles that must stay free of other groups' pieces */
  zones: Rect[]
  /** a person must be able to reach every one of these (the front of a wardrobe, each side of a double bed) */
  access: Rect[]
  /** pieces of one group may stand in each other's zones (a chair at its desk) */
  group: string
  item?: CatalogItem
}

export const WALL_GAP = 0.01
/** how far in front of a window "in front of the window" reaches */
export const WINDOW_DEPTH = 0.5
/** landing in front of a door that does not swing into the room */
export const DOOR_LANDING = 0.6
export const PASSAGE = 0.8
const CELL = 0.05
/**
 * Distances a walk between doors may be asked to keep, widest first. The first is half the
 * passage plus a cell: neighbouring cell centres that keep 0.45 m mean a real gap of 0.85 m or more.
 */
const R_PASS_LEVELS = Array.from({ length: 13 }, (_, i) => PASSAGE / 2 + CELL - i * 0.025)
/** distance a cell must keep on the way to a piece of furniture (a 0.5 m gap) */
const R_REACH = 0.25
/** floor that may end up cut off behind furniture before a placement is refused, in cells (0.6 m²) */
const MAX_CUT_OFF = 0.6 / (CELL * CELL)
const EPS = 0.004

export interface RoomSpec {
  polygon: P2[]
  walls?: WallSegment[]
  ceilingHeight: number
}

export class Room {
  readonly poly: P2[]
  readonly area: number
  readonly faces: Face[]
  readonly doors: Door[] = []
  readonly windows: Window[] = []
  readonly ceiling: number
  readonly box: ReturnType<typeof bounds>

  constructor(spec: RoomSpec) {
    this.poly = cleanPolygon(spec.polygon)
    this.area = Math.abs(signedArea(this.poly))
    this.ceiling = spec.ceilingHeight
    this.box = bounds(this.poly)
    this.faces = this.poly.map((a, index) => {
      const b = this.poly[(index + 1) % this.poly.length]
      const u = norm(sub(b, a))
      // the polygon runs counter-clockwise, so the room is on the left of each edge
      return { index, a, b, u, n: [-u[1], u[0]] as P2, len: dist(a, b), openings: [] }
    })
    for (const w of spec.walls ?? []) this.attach(w)
    for (const f of this.faces) {
      f.openings.sort((p, q) => p.t0 - q.t0)
      for (const o of f.openings) {
        const width = o.t1 - o.t0
        const centre = add(f.a, mul(f.u, (o.t0 + o.t1) / 2))
        const rot = rotFacing(f.n)
        if (o.kind === 'window') {
          this.windows.push({ face: f, t0: o.t0, t1: o.t1, centre, width, sill: o.sill, head: o.head, zone: rect(add(centre, mul(f.n, WINDOW_DEPTH / 2)), width, WINDOW_DEPTH, rot) })
        } else {
          const depth = o.swing === 'in' ? Math.max(width, DOOR_LANDING) : DOOR_LANDING
          this.doors.push({ face: f, centre, width, swing: o.swing, zone: rect(add(centre, mul(f.n, depth / 2)), width + 0.1, depth, rot) })
        }
      }
    }
  }

  /** Lays a wall's openings onto the polygon edges the wall runs along. */
  private attach(w: WallSegment) {
    if (!w.openings?.length) return
    const wl = dist(w.a, w.b)
    if (wl < 1e-6) return
    const wu = norm(sub(w.b, w.a))
    for (const f of this.faces) {
      if (f.len < 0.05 || Math.abs(cross(f.u, wu)) > 0.09) continue
      // the wall's line must run within reach of this edge (a wall's centre line is half a wall thickness away)
      const off = Math.abs(dot(sub(w.a, f.a), f.n))
      if (off > (w.thickness != null ? w.thickness / 2 + 0.08 : 0.45)) continue
      const same = dot(f.u, wu) > 0
      for (const o of w.openings) {
        if (!(o.width > 0)) continue
        const p0 = add(w.a, mul(wu, o.offset)), p1 = add(w.a, mul(wu, o.offset + o.width))
        let t0 = dot(sub(same ? p0 : p1, f.a), f.u), t1 = dot(sub(same ? p1 : p0, f.a), f.u)
        t0 = Math.max(0, t0)
        t1 = Math.min(f.len, t1)
        if (t1 - t0 < Math.min(0.3, o.width * 0.5)) continue
        const kind = o.kind
        f.openings.push({
          kind, t0, t1,
          sill: kind === 'window' ? o.sill ?? 0.9 : 0,
          head: o.head ?? 2.1,
          swing: kind === 'door' ? o.swing ?? 'in' : 'none',
        })
        f.wallId ??= w.id
      }
    }
  }

  /**
   * The stretches of a face where something of the given height range can stand with its back to
   * the wall: clear of doors always, and of windows when it reaches above the sill (`solid`: of
   * every window whatever its sill, for a bed head or a wardrobe).
   */
  freeRuns(f: Face, y0: number, y1: number, opts: { solid?: boolean; onWindow?: boolean } = {}): [number, number][] {
    const blocked: [number, number][] = []
    for (const o of f.openings) {
      if (o.kind === 'window') {
        if (opts.onWindow) continue
        if (!opts.solid && !(y1 > o.sill + 0.02 && y0 < o.head)) continue
        // a hand's width beside the window too, where the curtains hang
        blocked.push([o.t0 - 0.2, o.t1 + 0.2])
      } else blocked.push([o.t0 - 0.05, o.t1 + 0.05])
    }
    blocked.sort((p, q) => p[0] - q[0])
    const runs: [number, number][] = []
    let at = 0
    for (const [b0, b1] of blocked) {
      if (b0 > at + 1e-6) runs.push([at, Math.min(b0, f.len)])
      at = Math.max(at, b1)
    }
    if (at < f.len - 1e-6) runs.push([at, f.len])
    return runs.filter(r => r[1] - r[0] > 0.05)
  }
}

// ---------- the walk grid ----------

class Grid {
  readonly nx: number
  readonly ny: number
  readonly x0: number
  readonly y0: number
  /** distance from each cell centre to the nearest wall, −1 outside the room */
  readonly wall: Float32Array
  /** distance to the nearest wall or committed piece */
  readonly free: Float32Array

  constructor(readonly room: Room) {
    const b = room.box
    this.x0 = b.minX + CELL / 2
    this.y0 = b.minY + CELL / 2
    this.nx = Math.max(1, Math.ceil((b.maxX - b.minX) / CELL))
    this.ny = Math.max(1, Math.ceil((b.maxY - b.minY) / CELL))
    this.wall = new Float32Array(this.nx * this.ny)
    for (let j = 0; j < this.ny; j++) for (let i = 0; i < this.nx; i++) {
      const p = this.centre(i, j)
      this.wall[j * this.nx + i] = pointInPolygon(p, room.poly) ? distToOutline(p, room.poly) : -1
    }
    this.free = Float32Array.from(this.wall)
  }

  centre(i: number, j: number): P2 { return [this.x0 + i * CELL, this.y0 + j * CELL] }

  /** The free distances with one more piece standing in the room. */
  with(r: Rect | null): Float32Array {
    if (!r) return this.free
    const out = Float32Array.from(this.free)
    this.stamp(out, r)
    return out
  }

  stamp(field: Float32Array, r: Rect) {
    const reach = Math.hypot(r.hw, r.hd) + 0.6
    const i0 = Math.max(0, Math.floor((r.c[0] - reach - this.x0) / CELL)), i1 = Math.min(this.nx - 1, Math.ceil((r.c[0] + reach - this.x0) / CELL))
    const j0 = Math.max(0, Math.floor((r.c[1] - reach - this.y0) / CELL)), j1 = Math.min(this.ny - 1, Math.ceil((r.c[1] + reach - this.y0) / CELL))
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * this.nx + i
      if (field[k] < 0) continue
      const d = distPointRect(this.centre(i, j), r)
      if (d < field[k]) field[k] = d
    }
  }

  /** Labels connected groups of cells that keep at least `r` free. 0 means not walkable. */
  label(field: Float32Array, r: number): Int32Array {
    const lab = new Int32Array(field.length)
    const stack: number[] = []
    let next = 0
    for (let s = 0; s < field.length; s++) {
      if (lab[s] !== 0 || field[s] < r) continue
      next++
      lab[s] = next
      stack.push(s)
      while (stack.length) {
        const k = stack.pop()!
        const i = k % this.nx, j = (k - i) / this.nx
        if (i > 0 && lab[k - 1] === 0 && field[k - 1] >= r) { lab[k - 1] = next; stack.push(k - 1) }
        if (i < this.nx - 1 && lab[k + 1] === 0 && field[k + 1] >= r) { lab[k + 1] = next; stack.push(k + 1) }
        if (j > 0 && lab[k - this.nx] === 0 && field[k - this.nx] >= r) { lab[k - this.nx] = next; stack.push(k - this.nx) }
        if (j < this.ny - 1 && lab[k + this.nx] === 0 && field[k + this.nx] >= r) { lab[k + this.nx] = next; stack.push(k + this.nx) }
      }
    }
    return lab
  }

  /** Labels of the walkable cells just inside a door. */
  entry(lab: Int32Array, d: Door, r: number): Set<number> {
    const e = add(d.centre, mul(d.face.n, r + 0.05))
    return this.labelsNear(lab, e, 0.45)
  }

  labelsNear(lab: Int32Array, p: P2, radius: number): Set<number> {
    const out = new Set<number>()
    const i0 = Math.max(0, Math.floor((p[0] - radius - this.x0) / CELL)), i1 = Math.min(this.nx - 1, Math.ceil((p[0] + radius - this.x0) / CELL))
    const j0 = Math.max(0, Math.floor((p[1] - radius - this.y0) / CELL)), j1 = Math.min(this.ny - 1, Math.ceil((p[1] + radius - this.y0) / CELL))
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const l = lab[j * this.nx + i]
      if (l !== 0 && dist(this.centre(i, j), p) <= radius) out.add(l)
    }
    return out
  }

  labelsIn(lab: Int32Array, r: Rect): Set<number> {
    const out = new Set<number>()
    const reach = Math.hypot(r.hw, r.hd)
    const i0 = Math.max(0, Math.floor((r.c[0] - reach - this.x0) / CELL)), i1 = Math.min(this.nx - 1, Math.ceil((r.c[0] + reach - this.x0) / CELL))
    const j0 = Math.max(0, Math.floor((r.c[1] - reach - this.y0) / CELL)), j1 = Math.min(this.ny - 1, Math.ceil((r.c[1] + reach - this.y0) / CELL))
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const l = lab[j * this.nx + i]
      if (l !== 0 && pointInRect(this.centre(i, j), r)) out.add(l)
    }
    return out
  }

  /** The cell furthest from every wall and piece: the middle of the largest free floor. */
  widest(field = this.free): { at: P2; free: number } | null {
    let best = -1, k = -1
    for (let s = 0; s < field.length; s++) if (field[s] > best) { best = field[s]; k = s }
    if (k < 0 || best <= 0) return null
    const i = k % this.nx
    return { at: this.centre(i, (k - i) / this.nx), free: best }
  }

  /** Cells in falling order of free distance, at least `spacing` apart. */
  openSpots(count: number, spacing: number, min: number): { at: P2; free: number }[] {
    const order: number[] = []
    for (let s = 0; s < this.free.length; s++) if (this.free[s] >= min) order.push(s)
    order.sort((a, b) => this.free[b] - this.free[a] || a - b)
    const out: { at: P2; free: number }[] = []
    for (const k of order) {
      const i = k % this.nx
      const at = this.centre(i, (k - i) / this.nx)
      if (out.some(o => dist(o.at, at) < spacing)) continue
      out.push({ at, free: this.free[k] })
      if (out.length >= count) break
    }
    return out
  }
}

const intersects = (a: Set<number>, b: Set<number>) => { for (const v of a) if (b.has(v)) return true; return false }

// ---------- the planner ----------

export interface WallSpot { at: P2; rot: number; face: Face; t: number; run: [number, number]; corner: boolean }

export class Planner {
  readonly bodies: Body[] = []
  readonly grid: Grid
  /** for each pair of doors that can be walked between in the room as it was: the distance that walk keeps */
  private readonly pairs: { i: number; j: number; r: number }[] = []
  private readonly reachOn: boolean
  /** walkable cells nobody could get to before anything was placed */
  private readonly cutOff: number

  constructor(readonly room: Room, existing: Body[] = []) {
    this.grid = new Grid(room)
    for (const b of existing) {
      this.bodies.push(b)
      if (b.walk) this.grid.stamp(this.grid.free, b.rect)
    }
    const doors = room.doors
    for (const r of R_PASS_LEVELS) {
      const lab = this.grid.label(this.grid.free, r)
      const entries = doors.map(d => this.grid.entry(lab, d, r))
      for (let i = 0; i < doors.length; i++) for (let j = i + 1; j < doors.length; j++) {
        if (this.pairs.some(p => p.i === i && p.j === j)) continue
        if (intersects(entries[i], entries[j])) this.pairs.push({ i, j, r })
      }
    }
    const lab = this.grid.label(this.grid.free, R_REACH)
    const reachable = new Set<number>()
    for (const d of doors) for (const l of this.grid.entry(lab, d, R_REACH)) reachable.add(l)
    this.reachOn = reachable.size > 0
    this.cutOff = this.unreached(lab, reachable)
  }

  private unreached(lab: Int32Array, reachable: Set<number>): number {
    let n = 0
    for (let k = 0; k < lab.length; k++) if (lab[k] !== 0 && !reachable.has(lab[k])) n++
    return n
  }

  /** Every hard rule for one more piece. */
  fits(b: Body): boolean {
    const room = this.room
    if (b.y1 > room.ceiling + 1e-6 || b.y0 < -1e-6) return false
    if (!rectInside(b.rect, room.poly, EPS)) return false
    for (const z of b.zones) if (!rectInside(z, room.poly, EPS)) return false
    for (const o of this.bodies) {
      // pictures, mirrors and lamps collide with nothing while dragged, but nobody wants one behind a wardrobe
      if (occupies(b) && occupies(o) && heightsMeet(b, o) && rectsOverlap(b.rect, o.rect, EPS)) return false
      if (b.rug && o.rug && rectsOverlap(b.rect, o.rect, EPS)) return false
      if (o.group === b.group) continue
      if (b.walk) for (const z of o.zones) if (rectsOverlap(b.rect, z, EPS)) return false
      if (o.walk) for (const z of b.zones) if (rectsOverlap(o.rect, z, EPS)) return false
    }
    // anything a door leaf could hit, a mirror on the wall beside it included; only what hangs above door height is exempt
    if (b.y0 < 2.0) for (const d of room.doors) if (rectsOverlap(b.rect, d.zone, EPS)) return false
    if (!b.onWindow && !b.rug) {
      for (const w of room.windows) if (b.y1 > w.sill + 0.02 && b.y0 < w.head && rectsOverlap(b.rect, w.zone, EPS)) return false
    }
    return this.walkable(b)
  }

  /** Rule 6: the doors still connect, and every piece that must be reached still can be. */
  private walkable(b: Body): boolean {
    if (this.room.doors.length === 0) return true
    if (!b.walk && b.access.length === 0) return true
    const g = this.grid
    const field = g.with(b.walk ? b.rect : null)
    if (b.walk) {
      for (const r of new Set(this.pairs.map(p => p.r))) {
        const lab = g.label(field, r)
        const entries = this.room.doors.map(d => g.entry(lab, d, r))
        for (const p of this.pairs) if (p.r === r && !intersects(entries[p.i], entries[p.j])) return false
      }
    }
    if (!this.reachOn) return true
    const lab = g.label(field, R_REACH)
    const reachable = new Set<number>()
    for (const d of this.room.doors) for (const l of g.entry(lab, d, R_REACH)) reachable.add(l)
    if (reachable.size === 0) return false
    // no part of the floor may end up walled in behind the new piece
    if (b.walk && this.unreached(lab, reachable) > this.cutOff + MAX_CUT_OFF) return false
    for (const o of [...this.bodies, b]) {
      for (const a of o.access) if (!intersects(g.labelsIn(lab, a), reachable)) return false
    }
    return true
  }

  commit(b: Body) {
    this.bodies.push(b)
    if (b.walk) this.grid.stamp(this.grid.free, b.rect)
  }

  /** Forget everything committed after `mark` (bodies.length at that time). */
  rollback(mark: number) {
    if (this.bodies.length <= mark) return
    this.bodies.length = mark
    this.grid.free.set(this.grid.wall)
    for (const b of this.bodies) if (b.walk) this.grid.stamp(this.grid.free, b.rect)
  }

  /** Floor covered by standing pieces, as a share of the room. */
  coverage(): number {
    let a = 0
    for (const b of this.bodies) if (b.walk && b.y0 < 0.05) a += 4 * b.rect.hw * b.rect.hd
    return a / Math.max(0.01, this.room.area)
  }

  /** Places along the walls where a piece `w` wide and `d` deep can stand with its back to the wall. */
  wallSpots(w: number, d: number, y0: number, y1: number, opts: { solid?: boolean; onWindow?: boolean; step?: number; gap?: number } = {}): WallSpot[] {
    const out: WallSpot[] = []
    const step = opts.step ?? 0.3, gap = opts.gap ?? WALL_GAP
    for (const f of this.room.faces) {
      for (const run of this.room.freeRuns(f, y0, y1, opts)) {
        const L = run[1] - run[0]
        if (L < w - 1e-6) continue
        const lo = run[0] + w / 2 + (run[0] < 1e-6 ? gap : 0), hi = run[1] - w / 2 - (run[1] > f.len - 1e-6 ? gap : 0)
        if (hi < lo - 1e-6) continue
        const ts = new Set<number>()
        const push = (t: number) => ts.add(Math.round(Math.max(lo, Math.min(hi, t)) * 1000) / 1000)
        push((lo + hi) / 2)
        push(lo)
        push(hi)
        for (let t = lo + step; t < hi - 1e-6; t += step) push(t)
        for (const t of ts) {
          out.push({
            at: add(add(f.a, mul(f.u, t)), mul(f.n, d / 2 + gap)),
            rot: rotFacing(f.n),
            face: f, t, run,
            corner: (run[0] < 1e-6 && t - lo < 0.02) || (run[1] > f.len - 1e-6 && hi - t < 0.02),
          })
        }
      }
    }
    return out
  }
}

/** Takes up its place for other pieces: everything but rugs and what hangs in a window. */
const occupies = (b: Body) => !b.rug && !b.onWindow

/** Whether two pieces share any height. A table only counts at its top, so low things fit under it. */
export function heightsMeet(a: Body, b: Body): boolean {
  const ra = a.collide === 'top-only' ? [Math.max(a.y0, a.y1 - 0.06), a.y1] : [a.y0, a.y1]
  const rb = b.collide === 'top-only' ? [Math.max(b.y0, b.y1 - 0.06), b.y1] : [b.y0, b.y1]
  return ra[0] < rb[1] - 0.005 && rb[0] < ra[1] - 0.005
}

/** numbers the pieces that belong to no group, so that each is a group of its own */
let solo = 0

/** A body for a catalogue item at a pose. `zones` gets the item's own front clearance unless given. */
export function bodyOf(item: CatalogItem, at: P2, rot: number, opts: { size?: Size3; elevation?: number; group?: string; zones?: Rect[]; access?: Rect[]; clearance?: number } = {}): Body {
  const size = opts.size ?? item.size
  const y0 = opts.elevation ?? item.elevation
  const r = rect(at, size.w, size.d, rot)
  const rug = item.placement === 'rug'
  const collide = item.collide
  const clearance = opts.clearance ?? item.clearance
  const zones = opts.zones ?? (clearance > 0 ? [frontZone(r, clearance)] : [])
  // to use a piece you stand in front of it: somewhere within a step of its front must be reachable
  const access = opts.access ?? (clearance > 0 ? [frontZone(r, Math.max(clearance, 0.4) + 0.3, 0.25)] : [])
  return {
    rect: r, y0, y1: y0 + size.h, collide,
    walk: collide !== 'none' && y0 < 1.9,
    rug, onWindow: !!item.onWindow, zones, access,
    group: opts.group ?? `solo-${solo++}`, item,
  }
}

/** A body for something that already stands in the room. */
export function existingBody(e: ExistingItem, item: CatalogItem | undefined, index: number): Body {
  const y0 = e.elevation ?? item?.elevation ?? 0
  const collide = e.collide ?? item?.collide ?? 'solid'
  const r = rect(e.at, e.size.w, e.size.d, e.rotation_deg)
  const clearance = e.clearance ?? item?.clearance ?? 0
  return {
    rect: r, y0, y1: y0 + e.size.h, collide,
    walk: collide !== 'none' && y0 < 1.9,
    rug: item?.placement === 'rug', onWindow: !!item?.onWindow,
    zones: clearance > 0 ? [frontZone(r, clearance)] : [],
    access: [],
    group: `existing-${index}`, item,
  }
}
