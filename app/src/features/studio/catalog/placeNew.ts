// Where a new piece of furniture lands when it is added from the list: a free place against a wall
// of the room, away from the room's label, turned to face the room.
//
// The room is read from the engine's building (world metres) and handed to the furnishing rules
// (planner.ts): the piece must be inside the room, clear of door swings and of windows it would
// stand in front of, and leave the way between the doors. The places tried are the planner's wall
// spots, best first; a piece that wants no wall (a rug, a coffee table, a ceiling lamp) is tried in
// the open floor first. Every place is checked once more against what a walker bumps into
// (`obs`: walls, closed doors, columns, fittings) and against the stair. When the rules find
// nothing, a spiral search round the room's middle takes the first place that is clear; then a wall
// place that comes near the label, then one that reaches into a door's swing; when even that finds
// nothing, the answer is null and the caller places the piece as before.
//
// Pure: no React, no three.js, no store.
import { roomAt, stairSolids, type Building, type EFloor, type ERoom, type FixtureItem, type Obstacle, type P2 } from '../../../engine/building'
import { centroid, corners, dist, distPointRect, dot, norm, normDeg, pointInPolygon, rect, rectInside, rectsOverlap, rotFacing, round3, signedArea, sub, type Rect } from './geometry'
import { bodyOf, existingBody, Planner, Room, type ExistingItem, type WallOpening, type WallSegment } from './planner'
import { catalog } from './registry'
import type { CatalogItem, Size3 } from './types'

/**
 * How far a new piece keeps from the room's label, so the label does not hide it: the whole piece
 * when it can, else its middle.
 */
export const LABEL_CLEARANCE = 0.8

export interface PlaceNewOptions {
  /** the size the caller will give the piece, when it is not the catalogue's: [width, depth] */
  size?: [number, number]
  height?: number
  /** above the floor */
  elevation?: number
  /**
   * She walks here: the room is searched first for places she can see, from `from` looking along
   * `heading` (degrees, 0 along +y, 90 along +x, as the walk counts them): within `halfFov` degrees
   * of the heading and 0.8 to 7 m away. Only when none is free does the whole room count, and the
   * answer says so (`inView`).
   */
  view?: {
    from: P2; heading: number; halfFov?: number
    /** how far from `from` a place may be, in metres (default 0.8 to 7: she walks there); a camera that looks into a room from outside it sees further */
    range?: [number, number]
    /** a further test of a place she can see (the house build: inside the free part of the picture) */
    also?: (at: P2) => boolean
  }
  /** a piece meant to stand on another (a table lamp, a small plant) placed on the floor instead, as a floor piece is */
  asFloor?: boolean
}

/** Where a place lies seen from the walker: degrees off her heading (+ to her right) and metres away. */
export function bearingFrom(view: { from: P2; heading: number }, at: P2): { off: number; d: number } {
  const dx = at[0] - view.from[0], dy = at[1] - view.from[1]
  const toward = (Math.atan2(dx, dy) * 180) / Math.PI
  let off = toward - view.heading
  off = ((off % 360) + 540) % 360 - 180
  return { off, d: Math.hypot(dx, dy) }
}

/** The catalogue row behind a catalogue id or one of the engine's item types, if there is one. */
export function rowOf(kind: string): CatalogItem | undefined {
  const direct = catalog.get(kind)
  if (direct) return direct
  const id = catalog.idForEngineType(kind)
  return id ? catalog.get(id) : undefined
}

/** What the studio knows when a piece is added from the list, to choose the room it goes in. */
export interface NewItemWhere {
  /** the room she has chosen (in the panel, or the one the list follows) */
  chosen?: { floorIdx: number; name: string } | null
  /** where the view looks into a room: the point ahead of her when she walks, or the floor point in
   * the middle of a plan view with the floors above cut away. Never the overview from outside,
   * where the middle of the screen falls on whatever room happens to be there. */
  looking?: { p: P2; floorIdx: number } | null
  /** the kinds of room the piece belongs in (its catalogue row's roomTypes): a sofa is not put in the
   * kitchen because the middle of the plan happens to fall there */
  roomTypes?: readonly string[]
  /** only rooms on this floor (she walks there: a piece never goes to another floor's room) */
  onFloor?: number
}

/**
 * The room a new piece from the list goes in: the room she has chosen, else the room the view looks
 * into, else the living room (on the lowest floor that has one, the largest if there are several),
 * else the largest indoor room of the ground floor. null only for a house without rooms.
 */
export function roomForNewItem(b: Building, where: NewItemWhere = {}): { fi: number; r: ERoom } | null {
  const { chosen, looking, roomTypes, onFloor } = where
  if (onFloor != null) {
    // one floor only: a room of the piece's kind there, else the room the view looks into
    const one = b.floors[onFloor]
    if (!one) return null
    const only: Building = { ...b, floors: b.floors.map((f, i) => (i === onFloor ? f : { ...f, rooms: [] })) }
    const r = roomForNewItem(only, { ...where, onFloor: undefined })
    if (r && (!roomTypes?.length || roomTypes.includes(r.r.type))) return r
    const ahead = looking && looking.floorIdx === onFloor ? roomAt(b, looking.p, onFloor) : null
    return ahead && !ahead.outdoor ? { fi: onFloor, r: ahead } : r
  }
  if (chosen) {
    const r = b.floors[chosen.floorIdx]?.rooms.find(x => x.name === chosen.name)
    if (r) return { fi: chosen.floorIdx, r }
  }
  const suits = (r: ERoom) => !roomTypes?.length || roomTypes.includes(r.type)
  if (looking && b.floors[looking.floorIdx]) {
    const r = roomAt(b, looking.p, looking.floorIdx)
    if (r && !r.outdoor && suits(r)) return { fi: looking.floorIdx, r }
  }
  const size = (r: ERoom) => r.area ?? (r.polygon ? Math.abs(signedArea(r.polygon)) : 0)
  const largest = (rooms: { fi: number; r: ERoom }[]) => rooms.reduce<{ fi: number; r: ERoom } | null>((best, x) => (!best || size(x.r) > size(best.r) ? x : best), null)
  // a room of a kind the piece belongs in: the largest, on the floor the view is on first
  if (roomTypes?.length) {
    const order = [...(looking && b.floors[looking.floorIdx] ? [looking.floorIdx] : []), ...b.floors.map((_, i) => i)]
    for (const fi of order) {
      const fit = largest(b.floors[fi].rooms.filter(r => !r.outdoor && suits(r)).map(r => ({ fi, r })))
      if (fit) return fit
    }
  }
  for (let fi = 0; fi < b.floors.length; fi++) {
    const living = largest(b.floors[fi].rooms.filter(r => r.type === 'living' && !r.outdoor).map(r => ({ fi, r })))
    if (living) return living
  }
  const ground = b.floors.findIndex(f => f.rooms.some(r => !r.outdoor))
  return ground < 0 ? null : largest(b.floors[ground].rooms.filter(r => !r.outdoor).map(r => ({ fi: ground, r })))
}

/**
 * A free place for a new item of `kind` (a catalogue id or a fixture type) in the room `roomId`
 * (ERoom.id) on floor `floorIdx`, with its rotation in degrees. null: nothing found, the caller
 * places it as before. `opts` gives the size the caller will use when it is not the catalogue's.
 */
export function placeNewItem(b: Building, obs: Obstacle[], kind: string, roomId: string, floorIdx: number, opts: PlaceNewOptions = {}): { at: P2; rot: number; inView?: boolean } | null {
  const view = opts.view
  if (!view) return placeIn(b, obs, kind, roomId, floorIdx, opts, null)
  const half = view.halfFov ?? 28
  const [near0, far0] = view.range ?? [0.8, 7]
  const seen = (at: P2) => { const q = bearingFrom(view, at); return Math.abs(q.off) <= half && q.d >= near0 && q.d <= far0 && (!view.also || view.also(at)) }
  const near = placeIn(b, obs, kind, roomId, floorIdx, opts, seen)
  if (near) return { ...near, inView: true }
  const any = placeIn(b, obs, kind, roomId, floorIdx, opts, null)
  return any ? { ...any, inView: seen(any.at) } : null
}

/** placeNewItem with the places limited to those `only` lets through (none: every place). */
function placeIn(b: Building, obs: Obstacle[], kind: string, roomId: string, floorIdx: number, opts: PlaceNewOptions, only: ((at: P2) => boolean) | null): { at: P2; rot: number } | null {
  const floor = b.floors[floorIdx]
  const room = floor?.rooms.find(r => r.id === roomId)
  const item = rowOf(kind)
  if (!floor || !room?.polygon || room.polygon.length < 3 || !item) return null
  // a lamp on a table or a tv on its bench is placed on its host by the caller
  if (item.placement === 'surface' && !opts.asFloor) return null
  const size: Size3 = { w: opts.size?.[0] ?? item.size.w, d: opts.size?.[1] ?? item.size.d, h: opts.height ?? item.size.h }
  let elevation = opts.elevation ?? item.elevation
  if (item.placement === 'ceiling') elevation = Math.max(0, floor.ceilingHeight - size.h)

  const rules = new Room({ polygon: room.polygon, walls: wallsOf(floor, room.polygon), ceilingHeight: floor.ceilingHeight })
  const planner = new Planner(rules, itemsIn(b, floor, room.polygon).map((e, i) => existingBody(e.ex, e.row, i)))
  const label = labelPoints(room)
  const clear = clearance(b, obs, floorIdx, room.polygon)
  const y0 = elevation, y1 = elevation + size.h

  // how the piece keeps clear of the label: all of it, its middle, or (a double bed in a small
  // bedroom reaches the middle of the room whatever wall it stands against) not at all
  type Away = 'all' | 'middle' | 'none'
  // `strict`: every furnishing rule. Otherwise inside the room and clear of everything, and with
  // `doors` also out of the doors' swing and landing
  const ok = (at: P2, rot: number, strict: boolean, away: Away, doors = true): boolean => {
    if (only && !only(at)) return false
    const r = rect(at, size.w, size.d, rot)
    if (away !== 'none' && !label.every(p => (away === 'all' ? distPointRect(p, r) : dist(p, at)) >= LABEL_CLEARANCE)) return false
    // a few millimetres inside the walls, so the pose rounded to the millimetre is still inside
    if (!rectInside(r, rules.poly, -0.003)) return false
    if (strict) {
      if (!planner.fits(bodyOf(item, at, rot, { size, elevation }))) return false
    } else if (doors && y0 < 2.0 && rules.doors.some(d => rectsOverlap(r, d.zone, 0.004))) return false
    return clear(r, y0, y1, item)
  }

  const wantsWall = item.placement === 'wall' || item.wallSnap !== 'none'
  const atWall = wallCandidates(planner, item, size, y0, y1)
  const inOpen = item.placement === 'wall' ? [] : openCandidates(planner, size, label)
  const order = wantsWall ? [atWall, inOpen] : [inOpen, atWall]
  // the rules first; then only inside the room, out of the doorways and clear of everything
  const tryAll = (away: Away) => {
    for (const strict of [true, false]) {
      for (const list of order) for (const c of list) if (ok(c.at, c.rot, strict, away)) return pose(c.at, c.rot)
    }
    return null
  }
  const found = tryAll('all') ?? tryAll('middle')
  if (found || item.placement === 'wall') return found
  // the spiral search: rings round the middle of the room, the piece turned from the nearest wall
  const mid = centroid(rules.poly)
  for (let rad = LABEL_CLEARANCE; rad <= 6; rad += 0.2) {
    const steps = Math.max(12, Math.round((2 * Math.PI * rad) / 0.25))
    for (let k = 0; k < steps; k++) {
      const a = (k / steps) * Math.PI * 2
      const at: P2 = [mid[0] + Math.cos(a) * rad, mid[1] + Math.sin(a) * rad]
      if (!pointInPolygon(at, rules.poly)) continue
      const rot = facingRoom(rules, at)
      for (const r of [rot, rot + 90]) if (ok(at, r, false, 'middle')) return pose(at, r)
    }
  }
  // a full room: a place against a wall that reaches into a door's swing beats one in the
  // kitchen counter (she sees it, and can drag it)
  const anyDoor = (away: Away) => {
    for (const list of order) for (const c of list) if (ok(c.at, c.rot, false, away, false)) return pose(c.at, c.rot)
    return null
  }
  return tryAll('none') ?? anyDoor('middle') ?? anyDoor('none')
}

/** Which way a new piece lies from where she walks, as words: '' when she sees it, else ', till vänster bakom dig' and the like. */
export function whereFromWalker(walk: { p: P2; heading: number; floorIdx: number }, at: P2, floorIdx: number, inView?: boolean): string {
  if (floorIdx !== walk.floorIdx) return floorIdx > walk.floorIdx ? ', en våning upp' : ', en våning ner'
  const { off } = bearingFrom({ from: walk.p, heading: walk.heading }, at)
  if (inView || Math.abs(off) <= 26) return ''
  const side = off < 0 ? 'till vänster' : 'till höger'
  return Math.abs(off) > 120 ? `, bakom dig ${side}` : `, ${side} om dig`
}

const pose = (at: P2, rot: number) => ({ at: [round3(at[0]), round3(at[1])] as P2, rot: normDeg(rot) })

/** The label's place: the middle of the room's outline, and where the engine writes its name. */
function labelPoints(room: ERoom): P2[] {
  const c = centroid(room.polygon!)
  return dist(c, room.at) < 0.05 ? [c] : [c, room.at]
}

/** The front of a piece standing at `at`: away from the wall nearest to it, into the room. */
function facingRoom(room: Room, at: P2): number {
  let best = room.faces[0], bd = Infinity
  for (const f of room.faces) {
    const t = Math.max(0, Math.min(f.len, dot(sub(at, f.a), f.u)))
    const d = dist(at, [f.a[0] + f.u[0] * t, f.a[1] + f.u[1] * t])
    if (d < bd) { bd = d; best = f }
  }
  return rotFacing(best.n)
}

interface Candidate { at: P2; rot: number; score: number }

/**
 * The planner's places along the walls, best first: in the middle of a long free stretch for a
 * long piece (a sofa, a sideboard), near a corner or the middle for a small one.
 */
function wallCandidates(planner: Planner, item: CatalogItem, size: Size3, y0: number, y1: number): Candidate[] {
  const solid = item.wallSnap === 'required' && item.placement !== 'wall'
  const spots = planner.wallSpots(size.w, size.d, y0, y1, { solid, onWindow: !!item.onWindow, step: 0.15 })
  const long = size.w >= 1.2
  return spots
    .map(s => {
      const run = s.run[1] - s.run[0]
      const off = Math.abs(s.t - (s.run[0] + s.run[1]) / 2)
      const score = long ? run * 2 - off * 1.5 : (s.corner ? 1 : 0) + run * 0.3 - off * 0.4
      return { at: s.at, rot: s.rot, score }
    })
    .sort((a, b) => b.score - a.score || a.at[0] - b.at[0] || a.at[1] - b.at[1])
}

/** Free floor away from the label, the most open places first, the piece square to the room. */
function openCandidates(planner: Planner, size: Size3, label: P2[]): Candidate[] {
  const need = Math.hypot(size.w, size.d) / 2
  const longest = planner.room.faces.reduce((a, f) => (f.len > a.len ? f : a), planner.room.faces[0])
  const rot = longest ? rotFacing(longest.n) : 0
  return planner.grid.openSpots(40, 0.3, Math.min(need, 0.3))
    .filter(s => label.every(p => dist(p, s.at) >= LABEL_CLEARANCE))
    .map(s => ({ at: s.at, rot, score: s.free }))
}

// ---------- the room from the engine's building ----------

/** The engine's opening kinds as the furnishing rules know them. */
const KIND: Record<string, WallOpening['kind'] | undefined> = {
  'dörr': 'door', 'pardörr': 'door', 'skjutdörr': 'door', 'fönster': 'window', 'glasparti': 'window', 'öppning': 'opening',
}

/** The walls of a floor that have openings into the room, the swing of each door seen from the room. */
export function wallsOf(floor: EFloor, poly: P2[]): WallSegment[] {
  const out: WallSegment[] = []
  for (const w of floor.walls) {
    if (Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]) < 1e-6) continue
    const u = norm(sub(w.b, w.a)), left: P2 = [-u[1], u[0]]
    const openings: WallOpening[] = []
    for (const o of floor.openings) {
      if (o.wallId !== w.id) continue
      const kind = KIND[o.kind]
      if (!kind || !(o.width > 0)) continue
      const s = dot(sub(o.at, w.a), u)
      const c: P2 = [w.a[0] + u[0] * s, w.a[1] + u[1] * s]
      // which side of the wall this room is on, looked up just inside the room at the opening
      const reach = w.thickness / 2 + 0.15
      const side = pointInPolygon([c[0] + left[0] * reach, c[1] + left[1] * reach], poly) ? 'left'
        : pointInPolygon([c[0] - left[0] * reach, c[1] - left[1] * reach], poly) ? 'right' : null
      if (!side) continue
      const op: WallOpening = { kind, offset: s - o.width / 2, width: o.width, head: o.head }
      if (kind === 'window') op.sill = o.sill
      if (kind === 'door') op.swing = o.kind === 'skjutdörr' ? 'none' : o.swing ? (o.swing.side === side ? 'in' : 'out') : undefined
      openings.push(op)
    }
    if (openings.length) out.push({ id: w.id, a: w.a, b: w.b, thickness: w.thickness, openings })
  }
  return out
}

/** What already stands in the room: fittings and furniture whose middle is inside its outline. */
function itemsIn(b: Building, floor: EFloor, poly: P2[]): { ex: ExistingItem; row?: CatalogItem }[] {
  return b.items.filter(it => it.floor === floor.name && pointInPolygon(it.at, poly)).map((it: FixtureItem) => {
    const row = rowOf(it.catalogId ?? it.type)
    const ex: ExistingItem = {
      ...(row ? { catalogId: row.id } : {}),
      at: it.at, rotation_deg: Number(it.rotation_deg) || 0, elevation: Number(it.elevation) || 0,
      size: { w: it.size[0], d: it.size[1], h: Number(it.height) || 0 },
    }
    return { ex, row }
  })
}

/**
 * A test of one footprint against what a walker bumps into and against the stair, for the heights
 * the piece fills above its floor. A table collides only with what reaches its top, so a chair may
 * stand under it.
 */
function clearance(b: Building, obs: Obstacle[], floorIdx: number, poly: P2[]) {
  const lvl = b.floors[floorIdx].level
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const [x, y] of poly) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y) }
  const near = (p: P2, reach: number) => p[0] > minX - reach && p[0] < maxX + reach && p[1] > minY - reach && p[1] < maxY + reach
  const boxes = obs
    .filter(o => near(o.c, Math.hypot(o.hx, o.hy) + 0.1))
    .map(o => ({ r: { c: o.c, hw: o.hx, hd: o.hy, rot: (o.angle * 180) / Math.PI } as Rect, y0: o.y0 - lvl, y1: o.y1 - lvl }))
  const stair = stairSolids(b).filter(s => s.poly.some(p => near(p, 0.5))).map(s => ({ poly: s.poly, y0: s.y0 - lvl, y1: s.y1 - lvl }))
  return (r: Rect, y0: number, y1: number, item: CatalogItem): boolean => {
    // a rug goes on free floor, not under a fireplace or the stair; a picture or a curtain anywhere
    if (item.placement === 'rug') y1 = y0 + 0.05
    else if (item.collide === 'none') return true
    const bottom = item.collide === 'top-only' ? Math.max(y0, y1 - 0.06) : y0
    for (const o of boxes) {
      if (o.y1 <= bottom + 0.005 || o.y0 >= y1 - 0.005) continue
      // the box's own corners, so obstacles turned by any angle are tested exactly
      if (rectsOverlap(r, o.r, 0.006)) return false
    }
    const cs = corners(r, -0.006)
    for (const s of stair) {
      if (s.y1 <= bottom + 0.005 || s.y0 >= y1 - 0.005) continue
      if (convexOverlap(cs, s.poly)) return false
    }
    return true
  }
}

/** Whether two convex polygons overlap: no edge normal of either separates them. */
function convexOverlap(a: P2[], b: P2[]): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const e = sub(poly[(i + 1) % poly.length], poly[i])
      const ax: P2 = [-e[1], e[0]]
      let amin = Infinity, amax = -Infinity, bmin = Infinity, bmax = -Infinity
      for (const p of a) { const v = dot(p, ax); amin = Math.min(amin, v); amax = Math.max(amax, v) }
      for (const p of b) { const v = dot(p, ax); bmin = Math.min(bmin, v); bmax = Math.max(bmax, v) }
      if (amax <= bmin || bmax <= amin) return false
    }
  }
  return true
}
