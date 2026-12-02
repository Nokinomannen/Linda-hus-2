// "Möblera åt mig": rule-based furnishing of one room or a whole home. Pure functions: the same
// input and seed always give the same layout, another seed gives another one. No AI is involved
// and no coordinates are ever guessed: every piece is tried against the hard rules in planner.ts
// and only placed where they all hold.
//
// What a room gets depends on its type and size (see the functions at the end, one per type).
// Everything placed is a suggestion and is marked so: status 'assumed', source 'moblera-at-mig'.
import {
  add, axes, centroid, dist, distToOutline, dot, frontZone, mul, normDeg, pointInPolygon, rayToOutline, rect, rectInside, rectsOverlap, rng,
  rotFacing, round3, sub, type Rect,
} from './geometry'
import { bodyOf, existingBody, Planner, Room, WALL_GAP, type Body, type ExistingItem, type Face, type WallSegment, type WallSpot, type Window } from './planner'
import { catalog as defaultCatalog, type Catalog } from './registry'
import { getStyle, lookFor, STYLES, type StyleId, type StylePreset } from './styles'
import type { CatalogItem, P2, RoomType, Size3, StyleRole } from './types'

export type { ExistingItem, WallOpening, WallSegment } from './planner'

// ---------- public shapes ----------

export interface FurnishRoomInput {
  roomId?: string
  roomType: RoomType
  /** the room's floor outline in metres, any winding; may be L-shaped */
  polygon: P2[]
  /** walls with their doors and windows; without them every edge is treated as a solid wall */
  walls?: WallSegment[]
  /** metres; 2.5 when not given */
  ceilingHeight?: number
  style?: StyleId | StylePreset
  /** 0 gives the layout the rules like best; 1, 2, 3 ... give the next ones ("Nästa förslag") */
  seed?: number
  /** fixed fittings and furniture that already stand in the room */
  existing?: ExistingItem[]
  /** the home has no other place for a dining table, so a large living room should take one */
  wantsDining?: boolean
  /** mixes into the colour choices only, so two bedrooms in one home do not come out identical */
  salt?: number
  catalog?: Catalog
}

export interface FurnishedItem {
  catalogId: string
  /** the catalogue name, for lists */
  name: string
  /** what the piece is in this layout: 'bed', 'nightstand', 'sofa', 'tv-bench', 'rug' ... */
  role: string
  /** centre of the footprint, metres, in the same frame as the polygon */
  at: P2
  /** degrees counter-clockwise; at 0 the front faces −y (the engine's convention) */
  rotation_deg: number
  /** bottom above the floor */
  elevation: number
  /** the size it was placed with (curtains are cut to their window) */
  size: Size3
  /** '#rrggbb' for the item's fabric or paint slot, from the style */
  colour?: string
  colourName?: string
  /** wood finish name the engine understands: ek, valnöt, vitlack, svart */
  finish?: string
  /** index in `items` of the piece this one stands on */
  on?: number
  /** a suggestion made by rules, never a fact about the home */
  status: 'assumed'
  source: 'moblera-at-mig'
}

export interface FurnishResult {
  roomId?: string
  roomType: RoomType
  seed: number
  styleId: StyleId
  items: FurnishedItem[]
  /** a short Swedish account of what was done, for the customer */
  explanation: string
}

export interface FurnishHomeInput {
  rooms: (Omit<FurnishRoomInput, 'style' | 'seed' | 'salt' | 'catalog' | 'wantsDining'> & { roomId: string })[]
  style?: StyleId | StylePreset
  seed?: number
  catalog?: Catalog
}

export interface FurnishHomeResult {
  styleId: StyleId
  seed: number
  rooms: FurnishResult[]
  explanation: string
}

// ---------- the scene: planner + catalogue + output ----------

interface Placed {
  index: number
  item: CatalogItem
  body: Body
  at: P2
  rot: number
  size: Size3
  elevation: number
  face?: Face
  /** along the face, when it stands against one */
  t?: number
}

interface PutOptions {
  size?: Size3
  elevation?: number
  group?: string
  zones?: Rect[]
  access?: Rect[]
  clearance?: number
  face?: Face
  t?: number
  on?: Placed
}

interface WallOptions extends Omit<PutOptions, 'face' | 't'> {
  /** keep clear of every window whatever its sill */
  solid?: boolean
  score?: (s: WallSpot) => number
  filter?: (s: WallSpot) => boolean
  /** how many clearly different valid places to choose between by seed */
  variants?: number
  step?: number
}

const SIDE_STRIP = 0.65
/** standing pieces may cover at most this share of the floor before optional ones are left out */
const MAX_COVER = 0.42

class Scene {
  readonly planner: Planner
  readonly room: Room
  readonly out: FurnishedItem[] = []
  readonly placed: Placed[] = []
  readonly did: string[] = []
  readonly missed: string[] = []
  readonly rand: () => number
  readonly variant: number
  private readonly picks = new Map<StyleRole, number>()
  private accents = 0

  constructor(readonly input: FurnishRoomInput, readonly style: StylePreset, readonly cat: Catalog) {
    this.room = new Room({ polygon: input.polygon, walls: input.walls, ceilingHeight: input.ceilingHeight ?? 2.5 })
    const existing = (input.existing ?? []).map((e, i) => existingBody(e, e.catalogId ? cat.get(e.catalogId) : undefined, i))
    this.planner = new Planner(this.room, existing)
    const seed = Math.trunc(input.seed ?? 0)
    this.variant = Math.abs(seed)
    this.rand = rng(Math.imul(seed, 7919) + 13 + Math.imul(Math.trunc(input.salt ?? 0), 104729))
  }

  get area() { return this.room.area }
  get ceiling() { return this.room.ceiling }
  item(id: string) { return this.cat.require(id) }

  /** something with this tag already stands in the room (a bed the customer placed, built-in wardrobes) */
  has(tag: string) {
    return this.planner.bodies.some(b => b.item?.tags.includes(tag))
  }

  private pick(role: StyleRole | undefined): number {
    if (!role) return 0
    if (role === 'accent' || role === 'art' || role === 'pot') return (this.picks.get(role) ?? this.basePick(role)) + this.accents++
    return this.picks.get(role) ?? this.basePick(role)
  }

  private basePick(role: StyleRole): number {
    const v = Math.floor(this.rand() * 12)
    this.picks.set(role, v)
    return v
  }

  mark() { return { bodies: this.planner.bodies.length, out: this.out.length, did: this.did.length } }

  rollback(m: { bodies: number; out: number; did: number }) {
    this.planner.rollback(m.bodies)
    this.out.length = m.out
    this.placed.length = m.out
    this.did.length = m.did
  }

  /** Builds the body for a pose; null when the piece cannot stand under this ceiling. */
  body(item: CatalogItem, at: P2, rot: number, o: PutOptions = {}): Body | null {
    const size = o.size ?? item.size
    const elevation = o.elevation ?? item.elevation
    if (elevation + size.h > this.ceiling + 1e-6) return null
    return bodyOf(item, at, rot, { size, elevation, group: o.group, zones: o.zones, access: o.access, clearance: o.clearance })
  }

  commit(item: CatalogItem, body: Body, role: string, o: PutOptions = {}): Placed {
    this.planner.commit(body)
    const size = o.size ?? item.size
    const elevation = o.elevation ?? item.elevation
    const look = lookFor(this.style, item, this.pick(item.styleRole))
    const index = this.out.length
    const at: P2 = [round3(body.rect.c[0]), round3(body.rect.c[1])]
    const entry: FurnishedItem = {
      catalogId: item.id, name: item.name, role, at, rotation_deg: normDeg(body.rect.rot), elevation: round3(elevation),
      size: { w: round3(size.w), d: round3(size.d), h: round3(size.h) }, status: 'assumed', source: 'moblera-at-mig',
    }
    if (look.colour) { entry.colour = look.colour; entry.colourName = look.colourName }
    if (look.finish) entry.finish = look.finish
    if (o.on) entry.on = o.on.index
    this.out.push(entry)
    const p: Placed = { index, item, body, at: body.rect.c, rot: body.rect.rot, size, elevation, face: o.face, t: o.t }
    this.placed.push(p)
    return p
  }

  /** Places the item at exactly this pose when every rule holds. */
  put(id: string, at: P2, rot: number, role: string, o: PutOptions = {}): Placed | null {
    const item = this.item(id)
    const b = this.body(item, at, rot, o)
    return b && this.planner.fits(b) ? this.commit(item, b, role, o) : null
  }

  /** Tries the pose and, failing that, the same pose moved by each offset in turn. */
  nudge(id: string, at: P2, rot: number, role: string, offsets: P2[], o: PutOptions = {}): Placed | null {
    for (const off of [[0, 0] as P2, ...offsets]) {
      const p = this.put(id, add(at, off), rot, role, o)
      if (p) return p
    }
    return null
  }

  /** Places the item with its back to a wall, at the best valid spot (or one of the best, by seed). */
  wall(id: string, role: string, o: WallOptions = {}): Placed | null {
    const item = this.item(id)
    const size = o.size ?? item.size
    const y0 = o.elevation ?? item.elevation
    if (y0 + size.h > this.ceiling + 1e-6) return null
    const gap = item.placement === 'wall' ? 0.004 : WALL_GAP
    const spots = this.planner.wallSpots(size.w, size.d, y0, y0 + size.h, { solid: o.solid, onWindow: item.onWindow, step: o.step, gap })
    const scored = spots
      .filter(s => !o.filter || o.filter(s))
      .map(s => ({ s, score: (o.score?.(s) ?? 0) + this.rand() * 0.15 }))
      .sort((a, b) => b.score - a.score)
    const want = Math.max(1, o.variants ?? 1)
    const valid: { s: WallSpot; body: Body; score: number }[] = []
    let tried = 0
    for (const c of scored) {
      if (valid.length && (c.score < valid[0].score - 1.2 || tried > 60)) break
      if (valid.some(v => v.s.face === c.s.face ? Math.abs(v.s.t - c.s.t) < 1.0 : dist(v.s.at, c.s.at) < 0.6)) continue
      tried++
      const body = this.body(item, c.s.at, c.s.rot, o)
      if (!body || !this.planner.fits(body)) continue
      valid.push({ s: c.s, body, score: c.score })
      if (valid.length >= want) break
    }
    if (!valid.length) return null
    const v = valid[want > 1 ? this.variant % valid.length : 0]
    return this.commit(item, v.body, role, { ...o, face: v.s.face, t: v.s.t })
  }

  /** Stands the item on top of a piece that has a surface. */
  onTop(id: string, host: Placed, role: string, dx = 0): Placed | null {
    const elevation = host.elevation + (host.item.surfaceAt ?? host.size.h)
    const at = add(host.at, mul(axes(host.rot).x, dx))
    return this.put(id, at, host.rot, role, { elevation, group: host.body.group, on: host, zones: [], access: [] })
  }

  /** Hangs the item on the wall above a piece that stands against it. */
  above(id: string, host: Placed, role: string, minGap = 0.2): Placed | null {
    if (!host.face || host.t == null) return null
    const item = this.item(id)
    const f = host.face
    const elevation = Math.max(item.elevation, host.elevation + host.size.h + minGap)
    const { w, d, h } = item.size
    if (elevation + h > this.ceiling - 0.1) return null
    const run = this.room.freeRuns(f, elevation, elevation + h).find(r => r[0] <= host.t! - w / 2 + 1e-6 && r[1] >= host.t! + w / 2 - 1e-6)
    if (!run) return null
    const at = add(add(f.a, mul(f.u, host.t)), mul(f.n, d / 2 + 0.004))
    return this.put(id, at, rotFacing(f.n), role, { elevation, face: f, t: host.t })
  }

  /** The middle of the room: its centre of gravity, or in an L-shaped room the point furthest from every wall. */
  centre(): P2 | null {
    const widest = this.planner.grid.widest(this.planner.grid.wall)
    if (!widest) return null
    const c = centroid(this.room.poly)
    return pointInPolygon(c, this.room.poly) && distToOutline(c, this.room.poly) >= widest.free * 0.6 ? c : widest.at
  }

  /** Whether an optional standing piece still fits the room's budget of covered floor. */
  roomFor(id: string) {
    const s = this.item(id).size
    return this.planner.coverage() + (s.w * s.d) / Math.max(0.01, this.area) <= MAX_COVER
  }

  /** Free of standing pieces and inside the room. */
  clear(r: Rect) {
    return rectInside(r, this.room.poly) && !this.planner.bodies.some(b => b.walk && rectsOverlap(b.rect, r))
  }

  nearestDoor(p: P2) {
    let best = Infinity
    for (const d of this.room.doors) best = Math.min(best, dist(p, d.centre))
    return best
  }

  // ----- pieces every room shares -----

  ceilingLamp(): Placed | null {
    const at = this.centre()
    if (!at) return null
    const item = this.item('plafond')
    return this.put('plafond', at, 0, 'ceiling-lamp', { elevation: Math.max(0, this.ceiling - item.size.h) })
  }

  /** Curtains on every window they fit, cut to the window. Returns how many were hung. */
  curtains(): number {
    const item = this.item('gardin')
    let n = 0
    for (const w of this.room.windows) {
      const f = w.face
      const h = Math.min(item.size.h, this.ceiling - 0.1)
      if (h < 1.2 || w.width < 0.4) continue
      let lo = Math.max(0.02, w.t0 - 0.15), hi = Math.min(f.len - 0.02, w.t1 + 0.15)
      for (const o of f.openings) {
        if (o.kind === 'window') continue
        if (o.t1 <= w.t0) lo = Math.max(lo, o.t1 + 0.08)
        if (o.t0 >= w.t1) hi = Math.min(hi, o.t0 - 0.08)
      }
      const width = hi - lo
      if (width < w.width * 0.9 || width < 0.6) continue
      const size = { w: width, d: item.size.d, h }
      const at = add(add(f.a, mul(f.u, (lo + hi) / 2)), mul(f.n, size.d / 2 + 0.004))
      const r = rect(at, size.w, size.d, rotFacing(f.n))
      // the panels fall to the floor: not where a piece stands or hangs against the wall by the window
      if (this.planner.bodies.some(b => !b.rug && rectsOverlap(b.rect, r))) continue
      if (this.put('gardin', at, r.rot, 'curtain', { size, elevation: 0.04, face: f })) n++
    }
    return n
  }

  /** A rug, the first of `ids` that fits. Its long side runs along the rug's depth. */
  rug(ids: string[], at: P2, rot: number): Placed | null {
    for (const id of ids) {
      const p = this.put(id, at, rot, 'rug')
      if (p) return p
    }
    return null
  }

  facesWindow(f: Face) { return f.openings.some(o => o.kind === 'window') }
  facesDoor(f: Face) { return f.openings.some(o => o.kind !== 'window') }
}

// ---------- shared arrangements ----------

/** Seats round a table: each chair faces the table, 3 cm from its edge. */
function seatsFor(table: CatalogItem, at: P2, rot: number, chair: CatalogItem): { at: P2; rot: number }[] {
  const { x, front } = axes(rot)
  const { w, d } = table.size
  const off = 0.03 + chair.size.d / 2
  const out: { at: P2; rot: number }[] = []
  if (table.shape === 'round') {
    // the table is treated as its square, so chairs stand at the four sides
    for (const [dir, r] of [[front, rot + 180], [mul(front, -1), rot], [x, rot + 90], [mul(x, -1), rot - 90]] as [P2, number][]) {
      out.push({ at: add(at, mul(dir, w / 2 + off)), rot: normDeg(r) })
    }
    return out
  }
  const n = Math.max(1, Math.floor(w / 0.58))
  for (let i = 0; i < n; i++) {
    const lx = -w / 2 + ((i + 0.5) * w) / n
    out.push({ at: add(add(at, mul(x, lx)), mul(front, d / 2 + off)), rot: normDeg(rot + 180) })
    out.push({ at: add(add(at, mul(x, lx)), mul(front, -(d / 2 + off))), rot: normDeg(rot) })
  }
  if (w >= 2.0) {
    out.push({ at: add(at, mul(x, w / 2 + off)), rot: normDeg(rot + 90) })
    out.push({ at: add(at, mul(x, -(w / 2 + off))), rot: normDeg(rot - 90) })
  }
  return out
}

/** Checks the chair rotations above: a chair at rotation r has its front along axes(r).front, and must look at the table. */
export function chairFaces(chairAt: P2, chairRot: number, tableAt: P2): boolean {
  return dot(axes(chairRot).front, sub(tableAt, chairAt)) > 0
}

interface TableGroup { table: Placed; chairs: number; atWall?: boolean }

/**
 * A dining table with chairs in the widest free part of the room. The first table of `ids` that
 * fits with at least `minChairs` chairs wins; chairs that would stand in the way are left out.
 */
function tableGroup(sc: Scene, ids: string[], minChairs = 2): TableGroup | null {
  const chair = sc.item('stol')
  // along the room's longest wall, and across it
  const longest = [...sc.room.faces].sort((a, b) => b.len - a.len)[0]
  const baseRot = longest ? rotFacing(longest.n) : 0
  for (const id of ids) {
    const table = sc.item(id)
    const need = Math.min(table.size.w, table.size.d) / 2 + 0.3
    const spots = sc.planner.grid.openSpots(24, 0.35, need)
    const found: { at: P2; rot: number; chairs: number }[] = []
    let best: { at: P2; rot: number; chairs: number } | null = null
    const seatCount = seatsFor(table, [0, 0], 0, chair).length
    for (const spot of spots) {
      for (const rot of table.shape === 'round' ? [baseRot] : [baseRot, normDeg(baseRot + 90)]) {
        const m = sc.mark()
        const t = sc.put(id, spot.at, rot, 'dining-table', { group: 'dining' })
        if (!t) continue
        let chairs = 0
        for (const s of seatsFor(table, t.at, rot, chair)) if (sc.put('stol', s.at, s.rot, 'dining-chair', { group: 'dining' })) chairs++
        sc.rollback(m)
        if (chairs < minChairs) continue
        if (!best || chairs > best.chairs) best = { at: spot.at, rot, chairs }
        if (chairs === seatCount && !found.some(f => dist(f.at, spot.at) < 0.8 && f.rot === rot)) found.push({ at: spot.at, rot, chairs })
      }
      if (found.length >= 3) break
    }
    const pick = found.length ? found[sc.variant % found.length] : best
    if (!pick) continue
    const t = sc.put(id, pick.at, pick.rot, 'dining-table', { group: 'dining' })
    if (!t) continue
    let chairs = 0
    for (const s of seatsFor(table, t.at, pick.rot, chair)) if (sc.put('stol', s.at, s.rot, 'dining-chair', { group: 'dining' })) chairs++
    return { table: t, chairs }
  }
  return null
}

/** A small table with one side to a wall and a chair at each end. */
function wallTable(sc: Scene): TableGroup | null {
  const m = sc.mark()
  const t = sc.wall('koksbord-litet', 'dining-table', { group: 'dining', score: s => (sc.facesWindow(s.face) ? 0.5 : 0) + Math.min(sc.nearestDoor(s.at), 3) * 0.2, variants: 2 })
  if (!t) return null
  const chair = sc.item('stol')
  const { x } = axes(t.rot)
  let chairs = 0
  for (const side of [1, -1]) {
    const at = add(t.at, mul(x, side * (t.size.w / 2 + 0.03 + chair.size.d / 2)))
    if (sc.put('stol', at, rotFacing(mul(x, -side)), 'dining-chair', { group: 'dining' })) chairs++
  }
  if (chairs === 0) { sc.rollback(m); return null }
  return { table: t, chairs, atWall: true }
}

function pendant(sc: Scene, over: Placed): Placed | null {
  const item = sc.item('pendellampa')
  const elevation = Math.max(over.elevation + over.size.h + 0.65, item.elevation)
  if (elevation + item.size.h > sc.ceiling - 0.15) return null
  return sc.put('pendellampa', over.at, 0, 'pendant', { elevation })
}

const tableWords = (g: TableGroup, where = '') => g.atWall
  ? `ett litet bord vid väggen med ${count(g.chairs, 'en stol', 'stolar')}`
  : `ett ${g.table.item.shape === 'round' ? 'runt matbord' : 'matbord'} med ${count(g.chairs, 'en stol', 'stolar')}${where}`

const count = (n: number, one: string, many: string) => (n === 1 ? one : `${['noll', 'en', 'två', 'tre', 'fyra', 'fem', 'sex', 'sju', 'åtta'][n] ?? n} ${many}`)

// ---------- the rooms ----------

function bedroom(sc: Scene) {
  const a = sc.area
  let bed: Placed | null = null
  if (!sc.has('säng')) {
    const beds = a >= 11.5 ? ['dubbelsang-180', 'sang-160', 'sang-140', 'sang-120', 'enkelsang-90']
      : a >= 9.5 ? ['sang-160', 'sang-140', 'sang-120', 'enkelsang-90']
        : a >= 8 ? ['sang-140', 'sang-120', 'enkelsang-90']
          : a >= 6.5 ? ['sang-120', 'enkelsang-90'] : ['enkelsang-90']
    if (a >= 14 && sc.rand() < 0.35) beds.unshift('kontinentalsang')
    for (const id of beds) {
      bed = placeBed(sc, id)
      if (bed) break
    }
    if (!bed) sc.missed.push('en säng')
  }
  if (bed) {
    const { x, front } = axes(bed.rot)
    const ns = sc.item('nattduksbord')
    let tables = 0, lamps = 0
    for (const side of [1, -1]) {
      // only on a side where you get into bed
      if (!bed.body.zones.some(z => dot(sub(z.c, bed!.at), x) * side > 0)) continue
      const at = add(add(bed.at, mul(x, side * (bed.size.w / 2 + 0.03 + ns.size.w / 2))), mul(front, -(bed.size.d / 2 - ns.size.d / 2)))
      const t = sc.put('nattduksbord', at, bed.rot, 'nightstand', { group: 'bed', face: bed.face })
      if (!t) continue
      tables++
      if (sc.onTop('bordslampa', t, 'bedside-lamp')) lamps++
    }
    // "en dubbelsäng 180", "en säng 140": the catalogue name up to any "med ..."
    sc.did.push(`en ${bed.item.name.toLowerCase().split(' med ')[0]} med huvudändan mot en hel vägg`)
    if (tables) sc.did.push(`${count(tables, 'ett nattduksbord', 'nattduksbord')}${lamps ? ' med lampa' : ''}`)
  }

  if (!sc.has('garderob')) {
    const options = a >= 12 ? ['skjutdorrsgarderob', 'garderob-100', 'garderob-50'] : a >= 7 ? ['garderob-100', 'garderob-50'] : ['garderob-50']
    if (a >= 12 && sc.rand() < 0.5) options.shift()
    let w: Placed | null = null
    for (const id of options) {
      w = sc.wall(id, 'wardrobe', {
        solid: true, variants: 2,
        filter: s => !sc.facesWindow(s.face),
        score: s => (s.corner ? 0.6 : 0) + (bed ? Math.min(dist(s.at, bed.at), 4) * 0.1 : 0),
      })
      if (w) break
    }
    if (w) {
      let n = 1
      if (w.item.id === 'garderob-100' && a >= 10.5 && w.face && w.t != null) {
        // a second one beside the first, on the same wall
        const f = w.face
        for (const side of [1, -1]) {
          const t = w.t + side * (w.size.w + 0.004)
          const at = add(add(f.a, mul(f.u, t)), mul(f.n, w.size.d / 2 + WALL_GAP))
          if (t - w.size.w / 2 < 0 || t + w.size.w / 2 > f.len) continue
          if (sc.put('garderob-100', at, w.rot, 'wardrobe', { face: f, t })) { n++; break }
        }
      }
      sc.did.push(`${count(n, 'en garderob', 'garderober')} på en vägg utan fönster`)
    } else sc.missed.push('en garderob')
  }

  const extras: string[] = []
  if (a >= 10 && sc.roomFor('byra')) {
    const b = sc.wall('byra', 'dresser', { score: s => (s.corner ? 0.3 : 0) })
    if (b) { extras.push('en byrå'); if (a >= 12) sc.onTop('krukvaxt-liten', b, 'plant') }
  }
  if (a >= 13 && sc.roomFor('skrivbord-litet')) {
    const d = deskGroup(sc, ['skrivbord-litet'], 'stol')
    if (d) extras.push('ett litet skrivbord med stol')
  }
  if (bed && a >= 9) {
    const { x, front } = axes(bed.rot)
    const double = bed.size.w >= 1.3
    const r = double
      ? sc.rug(bed.size.w >= 1.6 ? ['matta-200x300', 'matta-160x230'] : ['matta-160x230'], add(bed.at, mul(front, bed.size.d / 2 - 0.6)), normDeg(bed.rot + 90))
      : (() => {
        const z = bed.body.zones[0]
        const side = z && dot(sub(z.c, bed.at), x) < 0 ? -1 : 1
        return sc.rug(['matta-160x230'], add(bed.at, mul(x, side * (bed.size.w / 2 + 0.85))), bed.rot)
      })()
    if (r) extras.push('en matta')
  }
  if (a >= 11 && sc.roomFor('golvspegel') && sc.wall('golvspegel', 'mirror', { score: s => (s.corner ? 0.4 : 0) })) extras.push('en golvspegel')
  if (a >= 15 && sc.roomFor('fatolj') && readingCorner(sc)) extras.push('en fåtölj med golvlampa')
  if (bed && a >= 8 && sc.above(bed.size.h > 1 ? 'tavla' : 'tavla-stor', bed, 'picture', 0.25)) extras.push('en tavla över sängen')
  finish(sc, extras)
}

/** A bed with its head against a windowless stretch of wall and at least one side to get in from. */
function placeBed(sc: Scene, id: string): Placed | null {
  const item = sc.item(id)
  const { w, d } = item.size
  const double = w >= 1.3
  const stripLen = Math.min(1.3, d - 0.7)
  const cands: { s: WallSpot; zones: Rect[]; score: number }[] = []
  for (const s of sc.planner.wallSpots(w, d, 0, 2.0, { solid: true, step: 0.25 })) {
    const { x, front } = axes(s.rot)
    const strip = (side: number): Rect => rect(add(add(s.at, mul(x, side * (w / 2 + SIDE_STRIP / 2))), mul(front, d / 2 - stripLen / 2)), SIDE_STRIP, stripLen, s.rot)
    const sides = [-1, 1].filter(side => sc.clear(strip(side)))
    if (sides.length === 0) continue
    // how far each long side is from the wall beside it
    const gap = (side: number) => rayToOutline(add(s.at, mul(x, side * (w / 2 - 0.01))), mul(x, side), sc.room.poly) ?? 9
    let keep = sides
    let score = Math.min(sc.nearestDoor(s.at), 3.5) * 0.35 + (sc.facesDoor(s.face) ? 0 : 0.3) + (s.face.len / 10)
    if (double) {
      if (sides.length === 2) score += 2 - Math.abs(s.t - (s.run[0] + s.run[1]) / 2) * 0.3
    } else {
      // a single bed is at home in a corner: one side to the wall, the other to get in from
      const open = sides.length === 2 ? (gap(1) >= gap(-1) ? 1 : -1) : sides[0]
      keep = [open]
      const tucked = gap(-open)
      score += tucked < 0.06 ? 1.2 : tucked < 0.5 ? -0.8 : 0
    }
    if (sc.clear(frontZone(rect(s.at, w, d, s.rot), 0.6))) score += 0.6
    cands.push({ s, zones: keep.map(strip), score: score + sc.rand() * 0.1 })
  }
  cands.sort((p, q) => q.score - p.score)
  const valid: { s: WallSpot; body: Body; zones: Rect[]; score: number }[] = []
  let tried = 0
  for (const c of cands) {
    // other seeds may take the next best place, but not one that is clearly worse
    if (valid.length >= 3 || tried > 40 || (valid.length && c.score < valid[0].score - 1.0)) break
    if (valid.some(v => v.s.face === c.s.face ? Math.abs(v.s.t - c.s.t) < 1.0 : dist(v.s.at, c.s.at) < 0.8)) continue
    tried++
    const access = c.zones.map(z => rect(z.c, 2 * z.hw + 0.3, 2 * z.hd + 0.3, z.rot))
    const body = sc.body(item, c.s.at, c.s.rot, { group: 'bed', zones: c.zones, access })
    if (body && sc.planner.fits(body)) valid.push({ s: c.s, body, zones: c.zones, score: c.score })
  }
  if (!valid.length) return null
  const v = valid[sc.variant % valid.length]
  return sc.commit(item, v.body, 'bed', { group: 'bed', face: v.s.face, t: v.s.t })
}

/** A desk against a wall, by a window when there is one, with its chair. */
function deskGroup(sc: Scene, desks: string[], chairId: string): Placed | null {
  for (const id of desks) {
    const m = sc.mark()
    const desk = sc.wall(id, 'desk', {
      group: 'desk', variants: 2,
      score: s => (s.face.openings.some(o => o.kind === 'window' && o.t0 < s.t + 0.3 && o.t1 > s.t - 0.3) ? 0.9 : 0) + (s.corner ? 0.2 : 0),
    })
    if (!desk) continue
    const chair = sc.item(chairId)
    const { front } = axes(desk.rot)
    const at = add(desk.at, mul(front, desk.size.d / 2 + 0.08 + chair.size.d / 2))
    if (sc.put(chairId, at, normDeg(desk.rot + 180), 'desk-chair', { group: 'desk' })) return desk
    sc.rollback(m)
  }
  return null
}

/** An armchair in a corner with a floor lamp beside it. */
function readingCorner(sc: Scene): boolean {
  const chair = sc.wall('fatolj', 'armchair', { group: 'reading', score: s => (s.corner ? 0.8 : 0) + (sc.facesWindow(s.face) ? 0.3 : 0) })
  if (!chair) return false
  const { x, front } = axes(chair.rot)
  for (const side of [1, -1]) {
    const at = add(add(chair.at, mul(x, side * (chair.size.w / 2 + 0.25))), mul(front, -(chair.size.d / 2 - 0.22)))
    if (sc.put('golvlampa', at, chair.rot, 'floor-lamp', { group: 'reading' })) break
  }
  return true
}

function living(sc: Scene) {
  const a = sc.area
  const extras: string[] = []
  if (a < 7) {
    if (readingCorner(sc)) sc.did.push('en fåtölj med golvlampa')
    finish(sc, extras)
    return
  }
  let sofa: Placed | null = null
  let bench: Placed | null = null
  if (!sc.has('soffa')) {
    const sofas = a >= 28 ? ['soffa-4', 'soffa-3'] : a >= 13 ? ['soffa-3', 'soffa-2'] : ['soffa-2']
    const benchId = a >= 16 ? 'tv-bank' : 'tv-bank-liten'
    const media = sc.has('tv') ? null : mediaWall(sc, sofas, benchId)
    if (media) {
      sofa = media.sofa
      bench = media.bench
      sc.did.push(`en ${sofa.item.name.toLowerCase()} vänd mot en tv-bänk på motsatt sida`)
    } else {
      for (const id of sofas) {
        sofa = sc.wall(id, 'sofa', { group: 'sofa', variants: 3, score: s => s.face.len * 0.1 + Math.min(sc.nearestDoor(s.at), 3) * 0.3 + (sc.facesDoor(s.face) ? -0.3 : 0) })
        if (sofa) break
      }
      if (sofa) sc.did.push(`en ${sofa.item.name.toLowerCase()} mot väggen`)
      else sc.missed.push('en soffa')
    }
  }
  if (bench) {
    const wide = bench.item.id === 'tv-bank'
    const onBench = () => {
      // centred when it can be, a little to the side when a door or window is close
      for (const dx of [0, 0.04, -0.04, 0.08, -0.08, 0.12, -0.12]) {
        const tv = sc.onTop('tv-55', bench!, 'tv', dx)
        if (tv) return tv
      }
      return null
    }
    const tv = wide && sc.rand() < 0.5 ? onBench() ?? sc.above('tv-65-vagg', bench, 'tv', 0.3) : sc.above('tv-65-vagg', bench, 'tv', 0.3) ?? onBench()
    if (tv) extras.push('en tv')
  }
  if (sofa) {
    const { x, front } = axes(sofa.rot)
    const tables = sofa.size.w >= 2 ? (sc.rand() < 0.5 ? ['soffbord', 'soffbord-runt'] : ['soffbord-runt', 'soffbord']) : ['soffbord-runt', 'sidobord']
    let table: Placed | null = null
    for (const id of tables) {
      const t = sc.item(id)
      const at = add(sofa.at, mul(front, sofa.size.d / 2 + 0.45 + t.size.d / 2))
      // keep a walk between the table and whatever the sofa looks at
      if (bench && dot(sub(bench.at, at), front) - bench.size.d / 2 - t.size.d / 2 < 0.5) continue
      table = sc.put(id, at, sofa.rot, 'coffee-table', { group: 'sofa-table' })
      if (table) break
    }
    if (table) extras.push('ett soffbord')
    const rugAt = add(sofa.at, mul(front, sofa.size.d / 2 + 0.75))
    if (sc.rug(a >= 18 ? ['matta-200x300', 'matta-160x230'] : ['matta-160x230'], rugAt, normDeg(sofa.rot + 90))) extras.push('en matta')
    if (a >= 16 && table) {
      let chairs = 0
      const arm = sc.item('fatolj')
      const sides = sc.rand() < 0.5 ? [1, -1] : [-1, 1]
      for (const side of sides) {
        if (chairs >= (a >= 26 ? 2 : 1) || !sc.roomFor('fatolj')) break
        // beside the table, and far enough forward to leave the sofa its legroom
        const forward = Math.max(0, sofa.item.clearance + arm.size.w / 2 + 0.02 - (0.45 + table.size.d / 2))
        const at = add(add(table.at, mul(x, side * (table.size.w / 2 + 0.5 + arm.size.d / 2))), mul(front, forward))
        if (sc.put('fatolj', at, rotFacing(mul(x, -side)), 'armchair', { group: `arm${side}` })) chairs++
      }
      if (chairs) extras.push(count(chairs, 'en fåtölj', 'fåtöljer'))
    }
    for (const side of sc.rand() < 0.5 ? [1, -1] : [-1, 1]) {
      const at = add(add(sofa.at, mul(x, side * (sofa.size.w / 2 + 0.28))), mul(front, -(sofa.size.d / 2 - 0.22)))
      if (sc.put('golvlampa', at, sofa.rot, 'floor-lamp')) { extras.push('en golvlampa'); break }
    }
    if (sofa.face && sc.above('tavla-stor', sofa, 'picture', 0.3)) extras.push('en tavla över soffan')
  }
  // the dining table takes the largest floor that is left, before shelves and plants fill the walls
  if (sc.input.wantsDining && a >= 20 && !sc.has('matbord')) {
    const g = tableGroup(sc, a >= 32 ? ['matbord-6', 'matbord-4', 'matbord-runt-120', 'koksbord-litet'] : ['matbord-4', 'matbord-runt-120', 'koksbord-litet'], 2)
    if (g) {
      pendant(sc, g.table)
      extras.push(`ett matbord med ${count(g.chairs, 'en stol', 'stolar')}`)
    }
  }
  if (a >= 16 && sc.roomFor('bokhylla')) {
    const shelf = sc.wall('bokhylla', 'bookshelf', { score: s => (s.corner ? 0.5 : 0) + (sc.facesDoor(s.face) ? -0.2 : 0) })
    if (shelf) {
      let n = 1
      if (a >= 22 && shelf.face && shelf.t != null && sc.roomFor('bokhylla')) {
        const f = shelf.face
        for (const side of [1, -1]) {
          const t = shelf.t + side * (shelf.size.w + 0.004)
          if (t - shelf.size.w / 2 < 0 || t + shelf.size.w / 2 > f.len) continue
          const at = add(add(f.a, mul(f.u, t)), mul(f.n, shelf.size.d / 2 + WALL_GAP))
          if (sc.put('bokhylla', at, shelf.rot, 'bookshelf', { face: f, t })) { n++; break }
        }
      }
      extras.push(count(n, 'en bokhylla', 'bokhyllor'))
    }
  }
  if (a >= 24 && sc.roomFor('sideboard')) {
    const sb = sc.wall('sideboard', 'sideboard', { score: s => (sc.facesWindow(s.face) ? -0.2 : 0.2) })
    if (sb) { extras.push('en sideboard'); sc.onTop('bordslampa', sb, 'table-lamp', -0.5) }
  }
  if (a >= 12 && sc.roomFor('krukvaxt-stor') && sc.wall('krukvaxt-stor', 'plant', { score: s => (s.corner ? 0.6 : 0) + (sc.facesWindow(s.face) ? 0.4 : 0) })) extras.push('en stor krukväxt')
  finish(sc, extras)
}

/**
 * The heart of a living room: a tv bench on a windowless stretch of wall and a sofa looking at
 * it, against the opposite wall when that is within reach, otherwise standing free at a good
 * viewing distance. Up to three clearly different arrangements are found; the seed picks one.
 */
function mediaWall(sc: Scene, sofaIds: string[], benchId: string): { sofa: Placed; bench: Placed } | null {
  const bench = sc.item(benchId)
  const spots = sc.planner.wallSpots(bench.size.w, bench.size.d, 0, 1.9, { solid: true, step: 0.4 })
    .map(s => ({
      s,
      score: (sc.facesWindow(s.face) ? 0 : 0.8) - (Math.abs(s.t - s.face.len / 2) / Math.max(s.face.len, 1)) * 0.8 + s.face.len * 0.04
        - (sc.facesDoor(s.face) ? 0.3 : 0) + sc.rand() * 0.1,
    }))
    .sort((p, q) => q.score - p.score)
  const found: { s: WallSpot; sofaId: string; at: P2; rot: number }[] = []
  let tried = 0
  for (const { s } of spots) {
    if (found.length >= 3 || tried >= 14) break
    if (found.some(f => f.s.face === s.face ? Math.abs(f.s.t - s.t) < 1.5 : dist(f.s.at, s.at) < 1.0)) continue
    tried++
    const m = sc.mark()
    if (!sc.put(benchId, s.at, s.rot, 'tv-bench', { face: s.face, t: s.t })) continue
    const n = s.face.n, u = s.face.u
    const edge = add(s.at, mul(n, bench.size.d / 2))
    const across = rayToOutline(edge, n, sc.room.poly)
    let hit: { sofaId: string; at: P2; rot: number } | null = null
    if (across != null) {
      for (const sofaId of sofaIds) {
        const sofa = sc.item(sofaId)
        const toWall = across - sofa.size.d - WALL_GAP
        if (toWall < 1.6) continue
        const gaps = toWall <= 3.6 ? [toWall] : [2.9, 2.5, 3.3]
        const rot = rotFacing(mul(n, -1))
        search: for (const gap of gaps) {
          for (const side of [0, 0.25, -0.25, 0.5, -0.5, 0.8, -0.8]) {
            const at = add(add(edge, mul(n, gap + sofa.size.d / 2)), mul(u, side))
            const body = sc.body(sofa, at, rot, { group: 'sofa' })
            if (body && sc.planner.fits(body)) { hit = { sofaId, at, rot }; break search }
          }
        }
        if (hit) break
      }
    }
    sc.rollback(m)
    if (hit) found.push({ s, ...hit })
  }
  if (!found.length) return null
  const f = found[sc.variant % found.length]
  const b = sc.put(benchId, f.s.at, f.s.rot, 'tv-bench', { face: f.s.face, t: f.s.t })
  if (!b) return null
  const sofa = sc.put(f.sofaId, f.at, f.rot, 'sofa', { group: 'sofa', ...backFace(sc, f.at, f.rot, sc.item(f.sofaId)) })
  if (!sofa) return null
  return { sofa, bench: b }
}

/** The wall a piece has its back against, if it stands flush to one. */
function backFace(sc: Scene, at: P2, rot: number, item: CatalogItem): { face?: Face; t?: number } {
  const { front } = axes(rot)
  const back = add(at, mul(front, -item.size.d / 2))
  for (const f of sc.room.faces) {
    if (dot(f.n, front) < 0.99) continue
    const off = dot(sub(back, f.a), f.n), t = dot(sub(back, f.a), f.u)
    if (off > -0.01 && off < 0.05 && t - item.size.w / 2 > -0.01 && t + item.size.w / 2 < f.len + 0.01) return { face: f, t }
  }
  return {}
}

function kitchen(sc: Scene) {
  const a = sc.area
  const extras: string[] = []
  if (!sc.has('matbord')) {
    const ids = a >= 20 ? ['matbord-6', 'matbord-4', 'matbord-runt-120', 'koksbord-litet']
      : a >= 13 ? ['matbord-4', 'matbord-runt-120', 'koksbord-litet']
        : a >= 7 ? ['koksbord-litet'] : []
    if (ids.length > 1 && sc.rand() < 0.4) [ids[0], ids[1]] = [ids[1], ids[0]]
    const g = ids.length ? tableGroup(sc, ids) ?? wallTable(sc) : null
    if (g) {
      sc.did.push(tableWords(g))
      if (pendant(sc, g.table)) extras.push('en lampa över bordet')
    } else if (ids.length) sc.missed.push('ett matbord')
  }
  finish(sc, extras, { curtains: false, lamp: !sc.out.some(o => o.role === 'pendant') })
}

function dining(sc: Scene) {
  const a = sc.area
  const extras: string[] = []
  let g: TableGroup | null = null
  if (!sc.has('matbord')) {
    const ids = a >= 18 ? ['matbord-8', 'matbord-6', 'matbord-4']
      : a >= 12 ? ['matbord-6', 'matbord-runt-120', 'matbord-4']
        : a >= 8 ? ['matbord-4', 'matbord-runt-120', 'koksbord-litet'] : ['koksbord-litet']
    g = tableGroup(sc, ids) ?? wallTable(sc)
    if (g) {
      sc.did.push(tableWords(g, ' mitt i rummet'))
      if (pendant(sc, g.table)) extras.push('en lampa över bordet')
      if (a >= 14 && sc.rug(['matta-200x300'], g.table.at, normDeg(g.table.rot + 90))) extras.push('en matta under bordet')
    } else sc.missed.push('ett matbord')
  }
  if (a >= 12 && sc.roomFor('sideboard')) {
    const sb = sc.wall('sideboard', 'sideboard', { score: s => (s.corner ? 0.2 : 0) + (sc.facesDoor(s.face) ? -0.2 : 0) })
    if (sb) {
      extras.push('en sideboard')
      if (sc.above('tavla', sb, 'picture', 0.3)) extras.push('en tavla')
    }
  }
  if (a >= 14 && sc.roomFor('krukvaxt-stor') && sc.wall('krukvaxt-stor', 'plant', { score: s => (s.corner ? 0.6 : 0) })) extras.push('en krukväxt')
  finish(sc, extras, { lamp: !sc.out.some(o => o.role === 'pendant') })
}

function hall(sc: Scene) {
  const a = sc.area
  const extras: string[] = []
  // coats near a door, with a bench or a shoe rack under them when the hall is wide enough
  const rack = sc.wall('hatthylla', 'coat-rack', { group: 'coats', variants: 2, score: s => -Math.min(sc.nearestDoor(s.at), 4) * 0.2 + (s.corner ? 0.1 : 0) })
  if (rack) {
    sc.did.push('en hatthylla med krokar')
    const f = rack.face!, t = rack.t!
    for (const [id, role, say] of [['hallbank', 'bench', 'en bänk under den'], ['skohylla', 'shoe-rack', 'en skohylla under den']] as const) {
      const it = sc.item(id)
      const at = add(add(f.a, mul(f.u, t)), mul(f.n, it.size.d / 2 + WALL_GAP))
      const p = sc.nudge(id, at, rack.rot, role, [mul(f.u, 0.1), mul(f.u, -0.1)], { group: 'coats', face: f, t })
      if (p) { sc.did.push(say); break }
    }
  } else sc.missed.push('en hatthylla')
  if (a >= 5 && !sc.out.some(o => o.role === 'shoe-rack') && sc.roomFor('skohylla') && sc.wall('skohylla', 'shoe-rack', { score: s => -Math.min(sc.nearestDoor(s.at), 4) * 0.2 })) extras.push('en skohylla')
  if (a >= 8 && sc.roomFor('byra')) {
    const b = sc.wall('byra', 'dresser', { score: s => (s.corner ? 0.2 : 0) })
    if (b) { extras.push('en byrå'); sc.onTop('bordslampa', b, 'table-lamp') }
  }
  if (sc.wall('vaggspegel', 'mirror', { score: s => (rack?.face === s.face ? -0.5 : 0.3) })) extras.push('en spegel')
  if (a >= 6 && sc.wall('tavla', 'picture', { score: s => s.face.len * 0.05 })) extras.push('en tavla')
  finish(sc, extras, { curtains: false })
}

function office(sc: Scene) {
  const a = sc.area
  const extras: string[] = []
  if (!sc.has('skrivbord')) {
    const desk = deskGroup(sc, a >= 9 ? ['skrivbord', 'skrivbord-litet'] : ['skrivbord-litet'], 'kontorsstol')
    if (desk) {
      const byWindow = desk.face?.openings.some(o => o.kind === 'window' && o.t0 < desk.t! + 0.3 && o.t1 > desk.t! - 0.3)
      sc.did.push(`ett skrivbord med kontorsstol${byWindow ? ' vid fönstret' : ''}`)
      sc.onTop('bordslampa', desk, 'desk-lamp', -(desk.size.w / 2 - 0.25))
    } else sc.missed.push('ett skrivbord')
  }
  if (a >= 7 && sc.roomFor('bokhylla')) {
    const shelf = sc.wall('bokhylla', 'bookshelf', { score: s => (s.corner ? 0.5 : 0) })
    if (shelf) extras.push('en bokhylla')
  }
  if (a >= 11 && sc.roomFor('baddsoffa') && sc.wall('baddsoffa', 'sofa-bed', { group: 'sofa', score: s => s.face.len * 0.1 })) extras.push('en bäddsoffa för gäster')
  else if (a >= 9 && sc.roomFor('fatolj') && readingCorner(sc)) extras.push('en fåtölj med golvlampa')
  if (a >= 9 && sc.roomFor('krukvaxt-stor') && sc.wall('krukvaxt-stor', 'plant', { score: s => (s.corner ? 0.6 : 0) + (sc.facesWindow(s.face) ? 0.3 : 0) })) extras.push('en krukväxt')
  if (a >= 7 && sc.wall('tavla', 'picture', { score: s => s.face.len * 0.05 })) extras.push('en tavla')
  finish(sc, extras)
}

function storage(sc: Scene) {
  let n = 0
  const max = sc.area >= 6 ? 3 : sc.area >= 3 ? 2 : 1
  while (n < max && sc.roomFor('bokhylla-hog') && sc.wall('bokhylla-hog', 'shelf', { score: s => (s.corner ? 0.5 : 0) + s.face.len * 0.05 })) n++
  if (n) sc.did.push(`${count(n, 'en hög hylla', 'höga hyllor')} längs väggen`)
  finish(sc, [], { curtains: false })
}

function closet(sc: Scene) {
  if (sc.area >= 2.5 && !sc.has('garderob')) {
    const w = sc.wall('garderob-100', 'wardrobe', { solid: true, score: s => (s.corner ? 0.5 : 0) }) ?? sc.wall('garderob-50', 'wardrobe', { solid: true, score: s => (s.corner ? 0.5 : 0) })
    if (w) sc.did.push('en garderob')
  }
  const extras: string[] = []
  if (sc.wall('vaggspegel', 'mirror')) extras.push('en spegel')
  finish(sc, extras, { curtains: false })
}

function garage(sc: Scene) {
  const car = sc.item('bil')
  const longest = [...sc.room.faces].sort((p, q) => q.len - p.len)[0]
  const spot = sc.planner.grid.widest()
  if (longest && spot && sc.area >= 16) {
    // along the longest wall: the car's width axis is its length
    const rot = rotFacing(longest.n)
    if (sc.nudge('bil', spot.at, rot, 'car', [mul(longest.n, 0.3), mul(longest.n, -0.3)])) sc.did.push(`en bil (${String(car.size.w).replace('.', ',')} m lång) för att se hur mycket plats som blir över`)
  }
  if (sc.wall('bokhylla-hog', 'shelf', { score: s => (s.corner ? 0.5 : 0) })) sc.did.push('en hög hylla')
  finish(sc, [], { curtains: false })
}

function balcony(sc: Scene) {
  const a = sc.area
  let seat: Placed | null = null
  if (a >= 4) seat = sc.wall('loungesoffa', 'outdoor-sofa', { score: s => s.face.len * 0.1 + (sc.facesDoor(s.face) ? -0.3 : 0) })
  if (seat) sc.did.push('en loungesoffa mot väggen')
  else {
    const g = wallTable(sc)
    if (g) sc.did.push(tableWords(g))
  }
  if (a >= 3 && sc.wall('planteringslada', 'planter', { score: s => (s.corner ? 0.4 : 0) + (sc.facesDoor(s.face) ? -0.4 : 0) })) sc.did.push('en planteringslåda')
  finish(sc, [], { curtains: false, lamp: false })
}

const ROOM_NAME: Record<RoomType, string> = {
  kitchen: 'Köket', living: 'Vardagsrummet', bedroom: 'Sovrummet', bathroom: 'Badrummet', wc: 'Toaletten', hall: 'Hallen',
  laundry: 'Tvättstugan', storage: 'Förrådet', closet: 'Klädkammaren', office: 'Arbetsrummet', dining: 'Matrummet',
  balcony: 'Balkongen', garage: 'Garaget', other: 'Rummet',
}
/** Swedish en-words among the room names: "den lämnades tom", where the ett-words take "det lämnades tomt". */
const EN_WORD: RoomType[] = ['wc', 'hall', 'laundry', 'closet', 'balcony']
const words = (type: RoomType) => (EN_WORD.includes(type) ? { it: 'den', empty: 'tom', small: 'liten' } : { it: 'det', empty: 'tomt', small: 'litet' })

/** Fixed fittings rule these rooms; loose furniture is left to the customer. */
const LEFT_ALONE: RoomType[] = ['bathroom', 'wc', 'laundry']

/** What every room ends with: curtains, a ceiling light, and the list of extras in words. */
function finish(sc: Scene, extras: string[], o: { curtains?: boolean; lamp?: boolean } = {}) {
  if (o.curtains !== false) {
    const n = sc.curtains()
    if (n) extras.push('gardiner')
  }
  if (o.lamp !== false && sc.ceilingLamp()) extras.push('en taklampa')
  sc.did.push(...extras)
}

const list = (parts: string[]) => (parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} och ${parts[parts.length - 1]}`)

function explain(sc: Scene, type: RoomType): string {
  const name = ROOM_NAME[type]
  const out: string[] = []
  if (sc.did.length) out.push(`${name} fick ${list(sc.did)}.`)
  else out.push(`${name} lämnades ${words(type).empty}. Inget fick plats utan att stå i vägen för dörrar och gångar.`)
  if (sc.missed.length) out.push(`Det här fick inte plats utan att stå i vägen: ${list(sc.missed)}.`)
  if (sc.did.length && sc.area < 7 && ['bedroom', 'living', 'kitchen', 'dining', 'office'].includes(type)) out.push('Rummet är litet, så det hölls luftigt.')
  return out.join(' ')
}

const RULES: Partial<Record<RoomType, (sc: Scene) => void>> = {
  bedroom, living, kitchen, dining, hall, office, storage, closet, garage, balcony,
  other: sc => finish(sc, [], { curtains: false }),
}

function resolveStyle(style: StyleId | StylePreset | undefined): StylePreset {
  if (!style) return STYLES['skandinaviskt-ljust']
  return typeof style === 'string' ? getStyle(style) ?? STYLES['skandinaviskt-ljust'] : style
}

/**
 * Furnishes one room. Pure: nothing is read or written outside the input, and the same input
 * gives the same result. The room keeps what already stands in it; new pieces go around it.
 */
export function furnishRoom(input: FurnishRoomInput): FurnishResult {
  const style = resolveStyle(input.style)
  const seed = Math.trunc(input.seed ?? 0)
  const base = { roomId: input.roomId, roomType: input.roomType, seed, styleId: style.id }
  if (LEFT_ALONE.includes(input.roomType)) {
    const it = words(input.roomType).it
    return { ...base, items: [], explanation: `${ROOM_NAME[input.roomType]} har fast inredning, så ${it} lämnades som ${it} är.` }
  }
  const sc = new Scene(input, style, input.catalog ?? defaultCatalog)
  if (sc.room.poly.length < 3 || sc.area < 1) {
    return { ...base, items: [], explanation: `${ROOM_NAME[input.roomType]} är för ${words(input.roomType).small} för att möblera.` }
  }
  RULES[input.roomType]?.(sc)
  return { ...base, items: sc.out, explanation: explain(sc, input.roomType) }
}

/** Furnishes every room of a home in one style. Rooms with fixed fittings are left as they are. */
export function furnishHome(input: FurnishHomeInput): FurnishHomeResult {
  const style = resolveStyle(input.style)
  const seed = Math.trunc(input.seed ?? 0)
  const area = (r: FurnishHomeInput['rooms'][number]) => new Room({ polygon: r.polygon, ceilingHeight: 2.5 }).area
  // a home without a dining room or a kitchen big enough for a table eats in the living room
  const eatsElsewhere = input.rooms.some(r => r.roomType === 'dining' || (r.roomType === 'kitchen' && area(r) >= 12))
  const livingRooms = input.rooms.filter(r => r.roomType === 'living').sort((p, q) => area(q) - area(p))
  const rooms = input.rooms.map((r, i) => furnishRoom({
    ...r, style, seed, salt: i + 1, catalog: input.catalog,
    wantsDining: !eatsElsewhere && r === livingRooms[0],
  }))
  const furnished = rooms.filter(r => r.items.length > 0)
  const things = rooms.reduce((n, r) => n + r.items.length, 0)
  const left = rooms.some(r => LEFT_ALONE.includes(r.roomType))
  const explanation = [
    furnished.length
      ? `${furnished.length} rum möblerades i stilen ${style.name}, med ${things} saker sammanlagt.`
      : 'Inget rum gick att möblera.',
    left ? 'Badrum, toalett och tvättstuga har fast inredning och lämnades som de är.' : '',
    'Allt är ett förslag. Du kan flytta, byta ut eller ta bort vad du vill.',
  ].filter(Boolean).join(' ')
  return { styleId: style.id, seed, rooms, explanation }
}

/** The windows of a room as the rules see them, for callers that want to show why something moved. */
export function roomWindows(input: Pick<FurnishRoomInput, 'polygon' | 'walls' | 'ceilingHeight'>): Window[] {
  return new Room({ polygon: input.polygon, walls: input.walls, ceilingHeight: input.ceilingHeight ?? 2.5 }).windows
}
