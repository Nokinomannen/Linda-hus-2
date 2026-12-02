// The building as the 3D view sees it: one home in world coordinates, with stable ids on every
// wall, opening and item, and a variant's edits applied on top. buildBuilding.ts makes it from a
// HouseProject; nothing here reads data files. Pure functions only; no three.js here.
//
// World coordinates: metres, x to the right and y up in plan, heights above the ground. With a
// site the world is the site frame (the house is put there by its placement); without one it is
// the house frame. three.js position is (x, height, -y).
import type { P2 } from '../core/geometry/geometry'
import { solidCeilingZ, solidCovers, type RoofSolid } from '../core/geometry/roofSolid'
import type { RoomType } from '../core/model/types'
import type { GardenItem } from './garden'
import type { SiteScene } from './siteScene'

export type { P2 }
/** The engine's own words for wall and opening kinds. buildBuilding.ts maps the project's kinds to them. */
export type WallKind = 'yttervägg' | 'innervägg' | 'fotvägg'
export type OpeningKind = 'dörr' | 'pardörr' | 'skjutdörr' | 'fönster' | 'öppning' | 'glasparti'

export interface EWall {
  id: string
  /** name of its floor (EFloor.name) */
  floor: string
  a: P2
  b: P2
  thickness: number
  kind: WallKind
  /** a wall to a neighbour: stands like an outer wall, but has no facade */
  party?: boolean
  /** walls the drawing does not show as cut walls (upper facades), generated from the exterior */
  generated?: boolean
  /** true when a variant added it */
  added?: boolean
  /** decided but not in the drawings (the project's 'not_drawn' tag) */
  addition?: boolean
  /** fixed height above the floor, lower than the room height */
  height?: number
  /** sloping top: [distance from a, height above the floor], e.g. under a stair */
  topProfile?: [number, number][]
  /** outer walls: the finish of the outer face when it differs from the house-wide facade (colour, surface key, corner bands) */
  facade?: WallFinish
}

/** One outer face's finish; what is absent falls back to the house-wide facade (Materials.facade, Materials.facadeSurface). */
export interface WallFinish {
  color?: string
  surface?: string
  quoins?: { width: number; color?: string; surface?: string }
  /** render panels round the openings in the face */
  panels?: { width: number; above: number; color?: string; surface?: string }
  /** a plinth band at the foot of the face, height above the floor */
  plinth?: { height: number; color?: string; surface?: string }
}

export interface EOpening {
  id: string
  floor: string
  wallId: string | null
  kind: OpeningKind
  at: P2
  width: number
  /** heights above the floor's finished floor */
  sill: number
  head: number
  optional?: boolean
  added?: boolean
  addition?: boolean
  note?: string
  /** whether the door starts open in the 3D view, when the data says (otherwise by kind) */
  defaultOpen?: boolean
  /** a chosen product's look, e.g. 'helsinki' for a front door */
  look?: string
  /** which end of the opening the hinge is at (the wall's a or b end) and which side of the wall the leaf opens to */
  swing?: { hinge: 'a' | 'b'; side: 'left' | 'right' }
  /** number of sashes in a window */
  panes?: number
  /** outer frame width of a door when it differs from the free width */
  frameWidth?: number
  /** glass in a door leaf */
  glazing?: { type: 'strip' | 'full'; width?: number; height?: number; bottom?: number }
  /** outside shutters folded back either side of the opening */
  shutters?: { style: 'louvred' | 'panel'; color: string }
  /** the leaves' or sashes' own colour, when the project gives one */
  color?: string
  /**
   * A window that is not a rectangle (a triangle in a gable's corner): its outline in the wall's
   * plane, as [distance along the wall from the opening's middle, height above the floor]. The
   * hole in the wall is still the rectangle of width, sill and head; the rest of it is filled in.
   */
  outline?: [number, number][]
}

export interface FixtureItem {
  id: string
  floor: string
  type: string
  name: string
  room: string
  /** what the room it stands in is for; filled in by withRoomTypes for drawing */
  roomType?: RoomType
  at: P2
  size: [number, number]
  rotation_deg: number
  height: number
  elevation: number
  furniture: boolean
  status: string
  note?: string
  added?: boolean
  addition?: boolean
  /** 'rund' for round items */
  shape?: string
  /** appearance chosen in a variant: fabric or paint colour (#rrggbb) and wood finish */
  color?: string
  finish?: string
  /** pantry shelving (type skafferi): shelf tops above the floor and their spans in local x */
  shelves?: number[]
  shelf_spans?: [number, number][]
  board_thickness?: number
  light?: { lumen: number; kelvin: number }
  /** product page the item was taken from (Lägg till från länk) */
  link?: string
  /** the catalogue row the item came from; `type` is then that row's builder */
  catalogId?: string
  /** who placed it, and the free data kept with it in the design */
  placedBy?: 'user' | 'ai' | 'link' | 'drawing'
  params?: Record<string, unknown>
}

/** top is above the finished floor of the floor the stair starts on */
export interface StairStep { polygon: P2[]; top: number }

/** Sloping ceiling as a triangle mesh: [x, y, height above the floor]. */
export interface CeilingMesh { vertices: [number, number, number][]; triangles: [number, number, number][]; depth_below_nosing?: number }

export interface ERoom {
  /** the room's stable id in the project */
  id: string
  floor: string
  /** unique on its floor: the key of paint and floor choices */
  name: string
  /** what the room is for; behaviour (tiles, spotlights, lamps) follows this, never the name */
  type: RoomType
  /** a balcony or terrace: no ceiling lamp, no heated floor */
  outdoor?: boolean
  at: P2
  polygon?: P2[]
  area: number | null
  dims: string
  addition?: boolean
  ceiling?: CeilingMesh
}

export interface EFloor {
  /** the level's stable id in the project */
  id: string
  /** display name, unique among the floors; items, walls and material keys refer to a floor by it */
  name: string
  /** finished floor above the ground */
  level: number
  /** flat ceiling above the finished floor */
  ceilingHeight: number
  /** thickness of the floor structure under the finished floor */
  slabThickness: number
  /** what the level is: a basement lies below the entry floor (Building.entry); absent: a storey */
  kind?: 'basement' | 'storey' | 'attic'
  /** outer face of the outer walls on this floor */
  outline: P2[]
  /** a lining under the roof on this floor (Level.roofLining): the index of the roof body and the lining's vertical distance under its outer surface */
  lining?: { body: number; thickness: number }
  walls: EWall[]
  openings: EOpening[]
  rooms: ERoom[]
  columns: { at: P2; size: [number, number]; round?: boolean; bottom: number; top: number }[]
}

/** Summary heights above the ground. The old roof (roofKind 'legacy') reads eave and collar. */
export interface Levels {
  /** finished floor above ground, per floor index */
  ff: number[]
  /** ceiling height of the lowest floor above its finished floor */
  roomHeight: number
  /** height where the outer roof surface meets the eave facade line; without a roof, the top of the walls */
  eave: number
  /** the highest point of the house */
  ridge: number
  /** flat ceiling of the top floor above ground */
  collar: number
  kneeHeight: number
}

export interface RoofSpec {
  pitch_deg: number
  eaveOverhang: number
  gableOverhang: number
  /** vertical distance from the roof's top surface to the sloped ceiling inside */
  thickness: number
  /** underside of the eaves (takfot), flat */
  soffit: number
  /** plan rectangles where the south slope is missing (a balcony cut into the roof) */
  southCuts: { x0: number; x1: number }[]
}

export interface Dormer { x0: number; x1: number; faceY: number; wallTop: number; pitch_deg: number; eave: number }

/** One convex roof volume in world coordinates (roofKind 'bodies'): what is under all its planes. */
export type ERoofBody = RoofSolid

export interface ESkylight { id: string; floor: string; at: P2; width: number; depth: number; bodyId?: string }
export interface EChimney { at: P2; size: [number, number]; round: boolean; bottom: number; top: number; /** the stack's own colour and surface ('brick'), when the project gives them */ color?: string; surface?: string }
/** A flight of steps outdoors, as solid treads: tops above ground, highest first. */
export interface EOutdoorSteps {
  id: string
  treads: { polygon: P2[]; top: number }[]
  /** the height of what it leads up to (a porch, a terrace): it is shown with the floor at that height */
  top: number
  /** the ground at its foot */
  bottom: number
  surface?: string
  color?: string
  /**
   * A flight that leads down into the ground (to a basement door): the well it lies in, flight and
   * landing at its foot. The ground is opened over it and its sides are walled. Absent: steps up from the ground.
   */
  pit?: P2[]
  /** handrails along its sides: from the top end (a, at height za) down to the foot (b, zb), heights of the walking line */
  rails: { a: P2; b: P2; za: number; zb: number; height: number }[]
}
export interface Balcony { polygon: P2[]; floorLevel: number; railingHeight: number; railingEdges: [P2, P2][] }
export interface EPlatform extends Balcony {
  id: string
  kind: 'balcony' | 'terrace' | 'porch' | 'canopy'
  slabThickness: number
  /** 'slats', 'glass' or 'bars'; null: no railing */
  railingStyle: string | null
  /** the walking surface, when the project names one */
  deck?: { surface?: string; color?: string }
  /** the slab's colour, when the project names one */
  slabColor?: string
}

export interface EStair {
  id: string
  /** floor indices it joins */
  from: number
  to: number
  steps: StairStep[]
  /** the hole in the upper floor */
  well: P2[]
  /** mittvang between the two runs */
  post: P2[] | null
  /** railings round the hole on the upper floor */
  railings: [P2, P2][]
  /** a spiral stair: wedge steps round a round pole, open risers, a balustrade along the rim */
  spiral?: boolean
}

export interface EGutters { runs: { from: P2; to: P2; height: number }[]; downpipes: { at: P2; top: number }[]; diameter?: number; /** the downpipes' own colour, when the project gives one */ downpipeColor?: string }

export interface Materials {
  facade: string
  roof: string
  plinth: string
  frames: string
  /**
   * `facadeSurface`, `roofSurface`: present only when the project names them, the facade and roof
   * surface keys (FACADE_SURFACES, ROOF_SURFACES).
   * `floor:<floor>:<room>` → surface name, `wall:<floor>:<room>` → colour */
  [key: string]: string
}

export interface Building {
  /** the project's id: variants and other saved state are kept per project */
  id: string
  /** outer face of the outer walls on the entry floor */
  footprint: P2[]
  bbox: { minX: number; maxX: number; minY: number; maxY: number }
  floors: EFloor[]
  /**
   * Index of the entry floor: the lowest floor that is not a basement. The front door, the plinth,
   * the walk's start and the opening view belong to it; the floors below it lie in the ground.
   */
  entry: number
  /** where the ground is dug out for the floors below the entry floor: their outlines; empty without a basement */
  groundHoles: P2[][]
  /** flights of steps outdoors */
  steps: EOutdoorSteps[]
  levels: Levels
  /**
   * none: no roof at all, every floor has its flat ceiling (an apartment).
   * bodies: convex roof bodies (engine/roof). legacy: the first roof renderer, which draws one gable
   * roof with the ridge along x, a cut-out and dormers; kept for homes that have those.
   */
  roofKind: 'none' | 'bodies' | 'legacy'
  /** roofKind 'legacy' only */
  roof: RoofSpec | null
  dormers: Dormer[]
  /** roofKind 'bodies' only */
  roofBodies: ERoofBody[]
  skylights: ESkylight[]
  chimneys: EChimney[]
  platforms: EPlatform[]
  /** the balcony that outdoor furniture may stand on: the first platform above the ground that has a railing */
  balcony: Balcony | null
  stairs: EStair[]
  items: FixtureItem[]
  materials: Materials
  gutters: EGutters | null
  /** how many facade lamps the documents give; null: one beside each outer door */
  facadeLamps: number | null
  /** the plot's outline; empty without a site */
  plot: P2[]
  /** land that may not be built on, on the own plot */
  noBuild: P2[] | null
  /** the surroundings; null without a site */
  site: SiteScene | null
  /** compass north, degrees clockwise from +y */
  northDeg: number
  /** true when the project does not say where north is and up on the drawing is taken as north */
  northAssumed: boolean
  /** where on Earth, for the sun; assumed: a default, because the project has no position */
  /** where the sun is computed for, and the clock it is read in */
  geo: { lat: number; lon: number; timeZone: string; assumed: boolean }
  /** height of the ground round the house: 0, or just under the floor for a home whose zero is its floor */
  ground: number
  /** a house standing on the ground has a plinth; an apartment has none */
  plinth: boolean
  /** how a point of the project's house frame was turned into a point here: rotate, then add */
  frame: { position: P2; rotationDeg: number }
  /** the garden of the shown variant (none in the drawing) */
  garden: GardenItem[]
  /** a front door with a chosen look and a choice of one or two leaves, when the project has one */
  entrance: { id: string; leaves: string[]; drawn: OpeningKind } | null
}

// ---------- geometry helpers ----------
export const sub = (a: P2, b: P2): P2 => [a[0] - b[0], a[1] - b[1]]
export const add = (a: P2, b: P2): P2 => [a[0] + b[0], a[1] + b[1]]
export const mul = (a: P2, k: number): P2 => [a[0] * k, a[1] * k]
export const dot = (a: P2, b: P2) => a[0] * b[0] + a[1] * b[1]
export const cross = (a: P2, b: P2) => a[0] * b[1] - a[1] * b[0]
export const len = (a: P2) => Math.hypot(a[0], a[1])
export const norm = (a: P2): P2 => { const l = len(a) || 1; return [a[0] / l, a[1] / l] }
export const wallLength = (w: { a: P2; b: P2 }) => len(sub(w.b, w.a))
export const wallDir = (w: { a: P2; b: P2 }) => norm(sub(w.b, w.a))

export function pointInPolygon(p: P2, poly: P2[]) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j]
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

export function polygonArea(poly: P2[]) {
  let s = 0
  for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; s += a[0] * b[1] - b[0] * a[1] }
  return Math.abs(s) / 2
}

/** Position of p along the wall, measured from a, and its distance from the wall's centre line. */
export function project(w: { a: P2; b: P2 }, p: P2) {
  const u = wallDir(w)
  const d = sub(p, w.a)
  return { s: dot(d, u), off: cross(u, d) }
}

export function bboxOf(poly: P2[]) {
  const xs = poly.map(p => p[0]), ys = poly.map(p => p[1])
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) }
}

/** The building without the decided additions: the drawings alone. */
export function hideAdditions(b: Building): Building {
  return {
    ...b,
    floors: b.floors.map(f => ({ ...f, walls: f.walls.filter(w => !w.addition), openings: f.openings.filter(o => !o.addition), rooms: f.rooms.filter(r => !r.addition) })),
    items: b.items.filter(i => !i.addition),
  }
}

/** Whether the building has parts that are decided but not drawn. */
export const hasAdditions = (b: Building) => b.items.some(i => i.addition) || b.floors.some(f => f.walls.some(w => w.addition))

// ---------- variants ----------
export interface VariantState {
  walls: Record<string, Partial<EWall> | null>
  addedWalls: EWall[]
  openings: Record<string, Partial<EOpening> | null>
  addedOpenings: EOpening[]
  items: Record<string, Partial<FixtureItem> | null>
  addedItems: FixtureItem[]
  materials: Record<string, string>
  /** the garden: everything placed on the plot outside the house (Trädgård), in plot metres */
  garden?: GardenItem[]
}

export const emptyState = (): VariantState => ({ walls: {}, addedWalls: [], openings: {}, addedOpenings: [], items: {}, addedItems: [], materials: {}, garden: [] })

/** A stored variant with every list present (older ones lack the garden). */
export function migrateState(v: VariantState): VariantState {
  return { ...emptyState(), ...v, garden: v.garden ?? [] }
}

/**
 * Drops what a variant added and then removed again: an added item, wall or opening marked removed
 * (`items[id] = null`) leaves the added list instead, so it is gone as if never added. Changes `v`.
 */
export function pruneRemoved(v: VariantState): VariantState {
  const prune = <T extends { id: string }>(added: T[], edits: Record<string, unknown>): T[] => {
    if (!added.some(x => edits[x.id] === null)) return added
    const keep = added.filter(x => edits[x.id] !== null)
    for (const x of added) if (edits[x.id] === null) delete edits[x.id]
    return keep
  }
  v.addedItems = prune(v.addedItems, v.items)
  v.addedWalls = prune(v.addedWalls, v.walls)
  v.addedOpenings = prune(v.addedOpenings, v.openings)
  return v
}

const patch = <T extends { id: string }>(list: T[], edits: Record<string, Partial<T> | null>, added: T[]) =>
  [...list.filter(x => edits[x.id] !== null).map(x => (edits[x.id] ? { ...x, ...edits[x.id] } : x)), ...added.filter(x => edits[x.id] !== null).map(x => (edits[x.id] ? { ...x, ...edits[x.id] } : x))]

/** A wall without its own facade colour, so a facade colour chosen for the whole house reaches it. */
const houseColour = (w: EWall): EWall => {
  if (!w.facade?.color) return w
  const { color: _c, ...rest } = w.facade // eslint-disable-line @typescript-eslint/no-unused-vars
  return { ...w, facade: rest }
}

export function applyVariant(b: Building, v: VariantState | null): Building {
  if (!v) return b
  return {
    ...b,
    floors: b.floors.map(f => ({
      ...f,
      walls: patch(v.materials.facade ? f.walls.map(houseColour) : f.walls, v.walls, v.addedWalls.filter(w => w.floor === f.name)),
      openings: patch(f.openings, v.openings, v.addedOpenings.filter(o => o.floor === f.name)),
    })),
    items: patch(b.items, v.items, v.addedItems),
    // outer door leaves follow a new colour for windows and doors, unless they have their own
    materials: { ...b.materials, ...(v.materials.frames && !v.materials.door ? { door: v.materials.frames } : {}), ...v.materials },
    garden: v.garden?.length ? v.garden : b.garden,
  }
}

const MATERIAL_LABEL: Record<string, string> = { facade: 'Fasad', roof: 'Tak', plinth: 'Sockel', frames: 'Fönster och dörrar', fronts: 'Köksluckor', benchtop: 'Bänkskiva', gutters: 'Hängrännor och stuprör', entrance: 'Entrédörr' }

/**
 * Swedish name of a material key: house colours, the kitchen, and wall paint, floors and floor
 * colours per floor or room. `where` names a room ("i Kök", with the floor only when needed).
 */
function materialLabel(key: string, where: (floor: string, room: string) => string = (f, r) => `i ${r} på ${f}`) {
  const [kind, floor, ...rest] = key.split(':')
  const room = rest.join(':')
  if (kind === 'wall' && floor) return room ? `Väggfärg ${where(floor, room)}` : `Väggfärg på hela ${floor}`
  if (kind === 'floor' && floor) return room ? `Golvet ${where(floor, room)}` : `Golvet på hela ${floor}`
  if (kind === 'floor-colour' && floor) return room ? `Golvets färg ${where(floor, room)}` : `Golvets färg på hela ${floor}`
  return MATERIAL_LABEL[key] ?? key
}

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)
const andList = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} och ${xs[xs.length - 1]}` : xs[0] ?? '')

/**
 * Human-readable list of what a variant changes, in Swedish. `valueName` names a colour or surface
 * (from the palettes in the panel); the phrasing avoids participles, which would need each noun's gender.
 */
export function describeChanges(b: Building, v: VariantState, valueName: (value: string) => string = x => x): string[] {
  const out: string[] = []
  const mm = (m: number) => `${Math.round(m * 1000).toLocaleString('sv-SE')} mm`
  const allWalls = b.floors.flatMap(f => f.walls)
  for (const [id, e] of Object.entries(v.walls)) {
    const w = allWalls.find(x => x.id === id)
    if (!w) continue
    if (e === null) { out.push(`Vägg ${id} (${w.floor}): tas bort`); continue }
    const nw = { ...w, ...e }
    if (Math.abs(wallLength(nw) - wallLength(w)) > 0.001) out.push(`Vägg ${id}: längd ${mm(wallLength(w))} → ${mm(wallLength(nw))}`)
    else if (e.a || e.b) out.push(`Vägg ${id}: nytt läge`)
    if (e.thickness != null && e.thickness !== w.thickness) out.push(`Vägg ${id}: tjocklek ${mm(w.thickness)} → ${mm(e.thickness)}`)
  }
  v.addedWalls.forEach(w => v.walls[w.id] !== null && out.push(`Ny vägg ${w.id} (${w.floor}), ${mm(wallLength({ ...w, ...(v.walls[w.id] ?? {}) }))}`))
  const allOpen = b.floors.flatMap(f => f.openings)
  for (const [id, e] of Object.entries(v.openings)) {
    const o = allOpen.find(x => x.id === id)
    if (!o) continue
    if (e === null) { out.push(`${cap(o.kind)} ${id}: tas bort`); continue }
    const label: Record<string, string> = { width: 'bredd', sill: 'bröstning', head: 'överkant', kind: 'typ' }
    const parts = Object.entries(e).map(([k, val]) => (k === 'at' ? 'nytt läge' : `${label[k] ?? k} ${typeof val === 'number' ? mm(val) : val}`))
    out.push(`${cap(o.kind)} ${id}: ${parts.join(', ')}`)
  }
  v.addedOpenings.forEach(o => v.openings[o.id] !== null && out.push(`${cap(o.kind)} ${o.id} (${o.floor}): läggs till, bredd ${mm(o.width)}`))
  const itemLabel: Record<string, string> = { at: 'nytt läge', rotation_deg: 'ny vridning', size: 'ny storlek', height: 'ny höjd', elevation: 'ny höjd över golvet', color: 'ny färg', finish: 'ny träsort', room: 'nytt rum' }
  for (const [id, e] of Object.entries(v.items)) {
    const it = b.items.find(x => x.id === id) ?? v.addedItems.find(x => x.id === id)
    if (!it) continue
    if (e === null) out.push(`${it.name}: tas bort`)
    else if (!it.added) out.push(`${it.name}: ${Object.keys(e).map(k => itemLabel[k] ?? k).join(', ')}`)
  }
  v.addedItems.forEach(it => v.items[it.id] !== null && out.push(`${it.name} (${it.room || it.floor}): läggs till`))
  for (const g of v.garden ?? []) out.push(`Trädgård: ${g.name}`)
  // an open plan's labels are painted together: one line per floor and colour
  const paints = new Map<string, string[]>()
  for (const [k, val] of Object.entries(v.materials)) {
    const [kind, floor, ...rest] = k.split(':')
    if (kind === 'wall' && floor && rest.length) {
      const g = `${floor}|${val}`
      paints.set(g, [...(paints.get(g) ?? []), rest.join(':')])
    } else out.push(`${materialLabel(k)}: ${valueName(val)}`)
  }
  for (const [g, rooms] of paints) {
    const [floor, val] = g.split('|')
    out.push(`Väggfärg i ${andList(rooms)} på ${floor}: ${valueName(val)}`)
  }
  return out
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
/**
 * Equal as she would see it: numbers within a millimetre, and angles (`rotation_deg`) the same
 * modulo 360. A saved idea comes back with its turns written as -180..180 and its positions
 * rounded, so an untouched tree must still read as untouched after a reload.
 */
function sameLook(a: unknown, b: unknown, key = ''): boolean {
  if (typeof a === 'number' && typeof b === 'number') {
    if (key === 'rotation_deg') { const d = ((((a - b) % 360) + 540) % 360) - 180; return Math.abs(d) < 0.05 }
    return Math.abs(a - b) < 1e-3
  }
  if (key === 'rotation_deg' && (a == null || b == null)) return sameLook(Number(a) || 0, Number(b) || 0, key)
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => sameLook(x, b[i]))
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const A = a as Record<string, unknown>, B = b as Record<string, unknown>
    return [...new Set([...Object.keys(A), ...Object.keys(B)])].every(k => sameLook(A[k], B[k], k))
  }
  return sameJson(a, b)
}
const ITEM_FIELDS: [keyof FixtureItem, string][] = [['at', 'nytt läge'], ['rotation_deg', 'ny vridning'], ['size', 'ny storlek'], ['height', 'ny höjd'], ['elevation', 'ny höjd över golvet'], ['color', 'ny färg'], ['finish', 'ny träsort'], ['room', 'nytt rum']]

/**
 * What `state` changes compared with `base` (the idea it is told against: the locked base, or
 * null for the bare drawing), in Swedish words for the customer: "Golvet i Kök: Terrazzo",
 * "Soffa 3-sits i Vardagsrum: läggs till". Only what differs is listed, so a copy of the base
 * with nothing done to it has no lines, and an item added and then removed has none either.
 * `valueName` names a colour or surface (from the palettes); a colour it gives no name reads "ny färg".
 */
export function changesSince(b: Building, base: VariantState | null, state: VariantState, valueName: (value: string) => string = x => x): string[] {
  const B = migrateState(base ?? emptyState()), S = migrateState(state)
  const out: string[] = []
  // a colour without a name of its own is "ny färg": a code like #E3D7BF means nothing to her
  const name = (v: string) => { const n = valueName(v); return n.includes('#') ? 'ny färg' : cap(n) }
  // a room is named by itself, with its floor only when another floor has a room of that name
  const floorsOf = new Map<string, number>()
  for (const f of b.floors) for (const r of new Set(f.rooms.map(r => r.name))) floorsOf.set(r, (floorsOf.get(r) ?? 0) + 1)
  const where = (floor: string, room: string) => ((floorsOf.get(room) ?? 0) > 1 ? `i ${room} på ${floor}` : `i ${room}`)
  const place = (it: FixtureItem) => (it.room ? ` ${where(it.floor, it.room)}` : '')

  // walls and openings (what-if edits of the plan): the plan's own words, for what differs only
  const plan: VariantState = { ...emptyState(), walls: {}, openings: {} }
  for (const k of new Set([...Object.keys(B.walls), ...Object.keys(S.walls)])) if (!sameJson(B.walls[k], S.walls[k]) && S.walls[k] !== undefined) plan.walls[k] = S.walls[k]
  for (const k of new Set([...Object.keys(B.openings), ...Object.keys(S.openings)])) if (!sameJson(B.openings[k], S.openings[k]) && S.openings[k] !== undefined) plan.openings[k] = S.openings[k]
  plan.addedWalls = S.addedWalls.filter(w => !B.addedWalls.some(x => x.id === w.id))
  plan.addedOpenings = S.addedOpenings.filter(o => !B.addedOpenings.some(x => x.id === o.id))
  out.push(...describeChanges(b, plan))

  // furniture and fittings: each as it stands in the base and in the state
  const shown = (v: VariantState, id: string): FixtureItem | null => {
    const e = v.items[id]
    if (e === null) return null
    const it = b.items.find(x => x.id === id) ?? v.addedItems.find(x => x.id === id)
    return it ? { ...it, ...(e ?? {}) } : null
  }
  const ids = [...b.items.map(i => i.id), ...B.addedItems.map(i => i.id), ...S.addedItems.map(i => i.id)]
  for (const id of new Set(ids)) {
    const was = shown(B, id), now = shown(S, id)
    if (!was && !now) continue
    if (!was && now) out.push(`${now.name}${place(now)}: ${b.items.some(x => x.id === id) ? 'tillbaka' : 'läggs till'}`)
    else if (was && !now) out.push(`${was.name}${place(was)}: tas bort`)
    else if (was && now) {
      const what = ITEM_FIELDS.filter(([k]) => !sameLook(was[k], now[k], k)).map(([, w]) => w)
      if (what.length) out.push(`${now.name}: ${what.join(', ')}`)
    }
  }

  // the garden; an empty list means the plot's own
  const garden = (v: VariantState) => (v.garden?.length ? v.garden : b.garden)
  const gb = garden(B), gs = garden(S)
  for (const g of gs) {
    const o = gb.find(x => x.id === g.id)
    if (!o) out.push(`Trädgård: ${g.name} läggs till`)
    else if (!sameLook({ ...o, name: '' }, { ...g, name: '' })) out.push(`Trädgård: ${g.name}, ${sameLook(o.at, g.at) && sameLook(o.rotation_deg, g.rotation_deg, 'rotation_deg') ? 'ändrad' : 'nytt läge'}`)
  }
  for (const o of gb) if (!gs.some(g => g.id === o.id)) out.push(`Trädgård: ${o.name} tas bort`)

  // colours and surfaces: a floor's surface and its colour are one line
  const keys = [...new Set([...Object.keys(B.materials), ...Object.keys(S.materials)])].filter(k => (B.materials[k] ?? '') !== (S.materials[k] ?? ''))
  const value = (k: string) => (S.materials[k] ? name(S.materials[k]) : 'som från början')
  const paints = new Map<string, string[]>()
  for (const k of keys) {
    const [kind, floor, ...rest] = k.split(':')
    const room = rest.join(':')
    if (kind === 'floor-colour' && keys.includes(`floor:${floor}${room ? `:${room}` : ''}`)) continue
    if (kind === 'wall' && floor && room && S.materials[k]) {
      const g = `${floor}|${S.materials[k]}`
      paints.set(g, [...(paints.get(g) ?? []), room])
      continue
    }
    out.push(`${materialLabel(k, where)}: ${value(k)}`)
  }
  for (const [g, rooms] of paints) {
    const [floor, val] = g.split('|')
    out.push(`Väggfärg i ${andList(rooms.map(r => ((floorsOf.get(r) ?? 0) > 1 ? `${r} på ${floor}` : r)))}: ${name(val)}`)
  }
  return out
}

// ---------- derived geometry used by rendering, collision and measuring ----------
export interface Piece {
  wallId: string
  floor: string
  /** start and end along the wall centre line */
  a: P2
  b: P2
  thickness: number
  /** heights above ground */
  y0: number
  y1: number
  kind: WallKind
  /** what this piece is: solid wall, under a window, over an opening */
  part: 'wall' | 'sill' | 'lintel'
}

/** Openings of a wall as intervals [s0, s1] along it, sorted. */
export function wallOpenings(w: EWall, openings: EOpening[]) {
  const L = wallLength(w)
  return openings
    .filter(o => o.wallId === w.id && !o.optional)
    .map(o => { const { s } = project(w, o.at); return { o, s0: Math.max(0, s - o.width / 2), s1: Math.min(L, s + o.width / 2) } })
    .filter(x => x.s1 > x.s0)
    .sort((x, y) => x.s0 - y.s0)
}

/** Lowest top of a wall over [s0, s1] (above ground), from its fixed height or sloping profile. */
function topOver(w: EWall, s0: number, s1: number, level: number, top: number) {
  let t = top
  if (w.height != null) t = Math.min(t, level + w.height)
  const pr = w.topProfile
  if (pr && pr.length) {
    const at = (s: number) => {
      if (s <= pr[0][0]) return pr[0][1]
      for (let i = 1; i < pr.length; i++) if (s <= pr[i][0]) return pr[i - 1][1] + ((pr[i][1] - pr[i - 1][1]) * (s - pr[i - 1][0])) / (pr[i][0] - pr[i - 1][0] || 1)
      return pr[pr.length - 1][1]
    }
    let m = Math.min(at(s0), at(s1))
    for (const [s] of pr) if (s > s0 && s < s1) m = Math.min(m, at(s))
    t = Math.min(t, level + m)
  }
  return t
}

/** Split walls into solid boxes around their openings. */
export function wallPieces(w: EWall, openings: EOpening[], level: number, top: number): Piece[] {
  const u = wallDir(w)
  const at = (s: number): P2 => add(w.a, mul(u, s))
  const L = wallLength(w)
  const out: Piece[] = []
  const push = (s0: number, s1: number, y0: number, y1: number, part: Piece['part']) => {
    // nothing stands above the top: the sill under a window is cut with the wall (the cutaway)
    y1 = Math.min(y1, top)
    if (s1 - s0 > 0.002 && y1 - y0 > 0.002) out.push({ wallId: w.id, floor: w.floor, a: at(s0), b: at(s1), thickness: w.thickness, y0, y1, kind: w.kind, part })
  }
  // a sloping top becomes steps of at most 0.25 m, each no higher than the profile above it
  const mk = (s0: number, s1: number, y0: number, y1: number, part: Piece['part']) => {
    if (!w.topProfile?.length && w.height == null) { push(s0, s1, y0, y1, part); return }
    const n = w.topProfile?.length ? Math.max(1, Math.ceil((s1 - s0) / 0.25)) : 1
    for (let i = 0; i < n; i++) {
      const a = s0 + ((s1 - s0) * i) / n, c = s0 + ((s1 - s0) * (i + 1)) / n
      push(a, c, y0, Math.min(y1, topOver(w, a, c, level, top)), part)
    }
  }
  let cur = 0
  for (const { o, s0, s1 } of wallOpenings(w, openings)) {
    mk(cur, s0, level, top, 'wall')
    mk(s0, s1, level, level + o.sill, 'sill')
    mk(s0, s1, level + o.head, top, 'lintel')
    cur = Math.max(cur, s1)
  }
  mk(cur, L, level, top, 'wall')
  return out
}

// ---------- walking: obstacles and floor heights ----------
export interface Obstacle {
  /** centre, half extents along the obstacle's own axes, rotation (rad, CCW in plan) */
  c: P2
  hx: number
  hy: number
  angle: number
  /** blocks bodies between these heights above ground */
  y0: number
  y1: number
  /** the box's one open side, as a unit vector in plan along one of its axes: a body leaves through it */
  exit?: P2
  /** part of the building (wall, closed door, column, railing, mittvang): never crossed on a way out of something else */
  wall?: boolean
}

/** The stair's underside, this far below the line through the nosings (as data/tillagg.json rooms[].ceiling assumes). */
export const STAIR_SOFFIT_DEPTH = 0.3
/** A step whose underside would come lower than this above the floor has none: the space below it is closed. */
export const STAIR_OPEN_BELOW = 0.8

/**
 * The stairs as solids, heights above ground, for placing furniture: each step from its underside
 * up to its tread, or from the floor where the space below it is closed (the lower run), and the
 * mittvang from the floor up past the upper run.
 */
export function stairSolids(b: Building): { poly: P2[]; y0: number; y1: number }[] {
  const out: { poly: P2[]; y0: number; y1: number }[] = []
  for (const st of b.stairs) {
    const f = b.floors[st.from]
    if (!f) continue
    const lvl = f.level
    const depth = f.rooms.find(r => r.ceiling?.depth_below_nosing != null)?.ceiling?.depth_below_nosing ?? STAIR_SOFFIT_DEPTH
    for (const step of st.steps) out.push({ poly: step.polygon, y0: lvl + (step.top - depth > STAIR_OPEN_BELOW ? step.top - depth : 0), y1: lvl + step.top })
    if (st.post) out.push({ poly: st.post, y0: lvl, y1: (b.floors[st.to]?.level ?? lvl + 2.8) + 0.9 })
  }
  return out
}

/** How finely a wall is sampled under a stair, along its length (m). */
const UNDER_STAIR_STEP = 0.02

/**
 * Walls under a stair stop at the stair's underside. A partition drawn under a stair (the walls of
 * a cupboard under it) is cut at the floor plan's height, and the plan does not say how high it
 * goes; left at room height it stands up through the steps, where it is seen and where a walker
 * bumps into it. Every wall on the floor a stair starts from that has neither a fixed height nor a
 * sloping top of its own gets one under the stair: the lowest step underside over either face
 * (`depth` below the nosing, or the floor where the step is solid below, STAIR_OPEN_BELOW), and its
 * full height elsewhere. An opening in such a wall is no taller than the wall over it. Changes
 * `floors` in place; walls nowhere under a stair are left as they are.
 */
export function fitWallsUnderStairs(floors: EFloor[], stairs: EStair[]) {
  for (const st of stairs) {
    const f = floors[st.from]
    if (!f || !st.steps.length) continue
    const depth = f.rooms.find(r => r.ceiling?.depth_below_nosing != null)?.ceiling?.depth_below_nosing ?? STAIR_SOFFIT_DEPTH
    const under = st.steps.map(s => (s.top - depth > STAIR_OPEN_BELOW ? s.top - depth : 0))
    const boxes = st.steps.map(s => bboxOf(s.polygon))
    // the lowest underside over a point, or null where no step is above it
    const over = (p: P2): number | null => {
      let h: number | null = null
      for (let i = 0; i < st.steps.length; i++) {
        const bb = boxes[i]
        if (p[0] < bb.minX || p[0] > bb.maxX || p[1] < bb.minY || p[1] > bb.maxY || !pointInPolygon(p, st.steps[i].polygon)) continue
        h = h == null ? under[i] : Math.min(h, under[i])
      }
      return h
    }
    f.walls = f.walls.map(w => {
      if (w.height != null || w.topProfile?.length) return w
      const L = wallLength(w)
      if (L < 1e-3) return w
      const u = wallDir(w), nrm: P2 = [-u[1], u[0]]
      // both faces, 5 mm in, so a wall that only touches the stair's edge is not under it
      const half = Math.max(0, w.thickness / 2 - 0.005)
      const n = Math.max(1, Math.ceil(L / UNDER_STAIR_STEP))
      const ss = Array.from({ length: n + 1 }, (_, i) => (L * i) / n)
      let any = false
      const raw = ss.map(s => {
        const c = add(w.a, mul(u, s))
        let h: number | null = null
        for (const k of [0, -half, half]) {
          const v = over(add(c, mul(nrm, k)))
          if (v != null) h = h == null ? v : Math.min(h, v)
        }
        if (h != null) any = true
        return h
      })
      if (!any) return w
      // Under one step the underside rises from its nosing (the value found) to the next step's;
      // where the wall crosses a step, the top ramps towards the higher neighbour, as the soffit
      // does. It may come up to a riser above the soffit there, which is still under the tread.
      const ramp = raw.slice()
      for (let i0 = 0; i0 < raw.length;) {
        const v = raw[i0]
        let i1 = i0
        while (i1 + 1 < raw.length && raw[i1 + 1] === v) i1++
        if (v != null && i1 > i0) {
          const vl = raw[i0 - 1], vr = raw[i1 + 1]
          const up0 = vl != null && vl > v ? vl - v : 0, up1 = vr != null && vr > v ? vr - v : 0
          for (let i = i0; i <= i1; i++) {
            const t = (i - i0) / (i1 - i0 + 1)
            const a = up1 ? v + up1 * t : Infinity, c = up0 ? v + up0 * (1 - t - 1 / (i1 - i0 + 1)) : Infinity
            ramp[i] = Number.isFinite(Math.min(a, c)) ? Math.min(a, c) : v
          }
        }
        i0 = i1 + 1
      }
      // full height where nothing is above (the floor's wall top cuts it); one sample of margin on
      // each side, so the line between a free sample and a covered one never rises into the stair
      const FULL = 99
      const hs = ramp.map(h => h ?? FULL)
      const low = hs.map((h, i) => Math.min(h, hs[i - 1] ?? h, hs[i + 1] ?? h))
      const profile: [number, number][] = []
      low.forEach((h, i) => {
        // leave out points on the straight line between their neighbours
        if (i > 0 && i < low.length - 1 && Math.abs(h - (low[i - 1] + low[i + 1]) / 2) < 5e-4) return
        profile.push([Math.round(ss[i] * 1000) / 1000, Math.round(h * 1000) / 1000])
      })
      // a door under the stair is no taller than the wall over it
      f.openings = f.openings.map(o => {
        if (o.wallId !== w.id) return o
        const s = project(w, o.at).s
        let top = Infinity
        ss.forEach((x, i) => { if (x >= s - o.width / 2 - UNDER_STAIR_STEP && x <= s + o.width / 2 + UNDER_STAIR_STEP) top = Math.min(top, low[i]) })
        return top < o.head ? { ...o, head: Math.max(o.sill + 0.3, top) } : o
      })
      return { ...w, topProfile: profile }
    })
  }
}

const linedBodies = new WeakMap<ERoofBody[], Map<string, ERoofBody[]>>()
/**
 * The roof bodies as a floor meets them from inside: the building's own, or on a floor with a
 * lining (EFloor.lining) the same with the lined body's ceiling lowered to the lining. Ceiling
 * heights, the cut of inner walls and the low strips of a floor all come from this list.
 */
export function floorRoof(b: Building, fi: number): ERoofBody[] {
  const l = b.floors[fi]?.lining
  if (!l || !b.roofBodies[l.body]) return b.roofBodies
  let byKey = linedBodies.get(b.roofBodies)
  if (!byKey) linedBodies.set(b.roofBodies, (byKey = new Map()))
  const key = `${l.body}|${l.thickness}`
  let list = byKey.get(key)
  if (!list) byKey.set(key, (list = b.roofBodies.map((s, i) => (i === l.body ? { ...s, id: `${s.id}~lining`, thickness: l.thickness } : s))))
  return list
}

/** Index of the top floor: the one under the roof, or under nothing. */
export const topFloor = (b: Building) => b.floors.length - 1

/**
 * Whether the roof cuts a floor's walls and ceiling: the top floor of a home with a roof, and
 * under roof bodies also every floor below it whose walls reach above the roof's lowest ceiling
 * (an upper floor inside a steep roof, with an attic over it).
 */
export function underRoof(b: Building, fi: number): boolean {
  if (b.roofKind === 'none') return false
  if (fi === topFloor(b)) return true
  if (b.roofKind !== 'bodies' || !b.roofBodies.length) return false
  const next = b.floors[fi + 1]
  const top = next ? next.level : floorCeiling(b, fi)
  return top > Math.min(...b.roofBodies.map(s => s.eaveHeight - s.thickness)) + 0.01
}

/** Flat ceiling of a floor, above ground. */
export const floorCeiling = (b: Building, fi: number) => b.floors[fi].level + b.floors[fi].ceilingHeight

/**
 * Top of a wall above ground, before a fixed height, a sloping top or the roof cuts it: an outer
 * wall reaches the next floor, every other wall its own floor's ceiling.
 */
export function wallTopFor(b: Building, fi: number, w: EWall) {
  const next = b.floors[fi + 1]
  return next && w.kind === 'yttervägg' ? next.level : floorCeiling(b, fi)
}

/**
 * The walled sides of the well of a flight of steps down into the ground (EOutdoorSteps.pit): every
 * side but the top end, where the steps begin, and a side along the house, which is the basement wall.
 */
export function pitSides(b: Building, os: EOutdoorSteps): [P2, P2][] {
  if (!os.pit) return []
  const mid: P2 = [os.pit.reduce((t, q) => t + q[0], 0) / os.pit.length, os.pit.reduce((t, q) => t + q[1], 0) / os.pit.length]
  const out: [P2, P2][] = []
  os.pit.forEach((p, i) => {
    const q = os.pit![(i + 1) % os.pit!.length], m = mul(add(p, q), 0.5)
    if (i === 0 || pointInPolygon(add(m, mul(norm(sub(m, mid)), 0.15)), b.footprint)) return
    out.push([p, q])
  })
  return out
}

/**
 * Under the roof's slope she walks on, stooping, to where the ceiling is this low (m): her eye
 * comes down with it (HEADROOM under the ceiling). A toilet under the slope is stepped into, and a
 * bed under it is walked up to.
 */
export const STOOP = 1.45, HEADROOM = 0.14

/** A spiral step's thickness for walking, and the height under a step from which she walks under it (m). */
const SPIRAL_STEP_DEPTH = 0.3, WALK_UNDER = 1.9

/** Items a walker passes through or under: flat, hanging or soft. */
const NO_COLLIDE = new Set(['matta', 'matta-rund', 'gardin', 'tavla', 'pendellampa', 'lampa', 'klädkrokar', 'spegelskåp', 'handdukstork'])

/** Everything a walking person bumps into: wall pieces, closed doors, columns, fixtures and furniture. */
export function obstacles(b: Building, isOpen: (o: EOpening, w: EWall) => boolean, opts: { skipItem?: string } = {}): Obstacle[] {
  const out: Obstacle[] = []
  const box = (a: P2, c: P2, t: number, y0: number, y1: number) => {
    const L = len(sub(c, a))
    out.push({ c: [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2], hx: L / 2, hy: t / 2, angle: Math.atan2(c[1] - a[1], c[0] - a[0]), y0, y1, wall: true })
  }
  b.floors.forEach((f, fi) => {
    for (const w of f.walls) {
      for (const p of wallPieces(w, f.openings, f.level, wallTopFor(b, fi, w))) {
        if (p.part === 'lintel') continue
        if (p.part === 'sill' && p.y1 - f.level < 0.4) continue
        box(p.a, p.b, p.thickness, p.y0, p.y1)
      }
      for (const { o, s0, s1 } of wallOpenings(w, f.openings)) {
        if (o.kind === 'fönster' || o.kind === 'öppning' || isOpen(o, w)) continue
        const u = wallDir(w)
        box(add(w.a, mul(u, s0)), add(w.a, mul(u, s1)), 0.06, f.level, f.level + o.head)
      }
    }
    for (const c of f.columns) out.push({ c: c.at, hx: c.size[0] / 2, hy: c.size[1] / 2, angle: 0, y0: c.bottom, y1: c.top, wall: true })
  })
  // the stairwell edge upstairs is guarded by railings, and the mittvang separates the runs
  for (const st of b.stairs) {
    const up = b.floors[st.to], from = b.floors[st.from]
    if (up) for (const [p, q] of st.railings) box(p, q, 0.06, up.level, up.level + 1.0)
    if (st.post && from) {
      const bb = bboxOf(st.post)
      out.push({ c: [(bb.minX + bb.maxX) / 2, (bb.minY + bb.maxY) / 2], hx: (bb.maxX - bb.minX) / 2, hy: (bb.maxY - bb.minY) / 2, angle: 0, y0: from.level, y1: (up?.level ?? from.level + 2.8) + 0.9, wall: true })
    }
  }
  // a spiral stair stands free in the room: nobody walks in under its low steps. Each step blocks
  // from a little under its tread down to the floor, so the next steps up are still climbed; the
  // upper steps, with standing height under them, are walked under (that is how she comes to the
  // first step when the stair turns nearly a full round), and block only as a slab at their own
  // height. The balustrade on its rim keeps her from stepping on or off the stair sideways.
  for (const st of b.stairs) {
    const from = b.floors[st.from]
    if (!st.spiral || !from) continue
    const pts = st.steps.flatMap(x => x.polygon)
    const mid: P2 = st.post ? [st.post.reduce((t, q) => t + q[0], 0) / st.post.length, st.post.reduce((t, q) => t + q[1], 0) / st.post.length] : [pts.reduce((t, q) => t + q[0], 0) / pts.length, pts.reduce((t, q) => t + q[1], 0) / pts.length]
    const R = Math.max(...pts.map(q => len(sub(q, mid))))
    for (const step of st.steps) {
      const under = step.top - SPIRAL_STEP_DEPTH, free = under >= WALK_UNDER
      const rim = step.polygon.filter(q => len(sub(q, mid)) > R - 0.01)
      for (let i = 0; i + 1 < rim.length; i++) box(rim[i], rim[i + 1], 0.06, from.level + (free ? under : 0), from.level + step.top + 1.0)
      if (step.top < 0.6) continue
      const bb = bboxOf(step.polygon)
      // the wedge as a box along its middle radius
      const c: P2 = [step.polygon.reduce((t, q) => t + q[0], 0) / step.polygon.length, step.polygon.reduce((t, q) => t + q[1], 0) / step.polygon.length]
      const pc: P2 = st.post ? [st.post.reduce((t, q) => t + q[0], 0) / st.post.length, st.post.reduce((t, q) => t + q[1], 0) / st.post.length] : [(bb.minX + bb.maxX) / 2, (bb.minY + bb.maxY) / 2]
      const r = Math.max(...step.polygon.map(q => len(sub(q, pc))))
      const widest = Math.max(...step.polygon.map(q => Math.abs(cross(norm(sub(c, pc)), sub(q, pc)))))
      out.push({ c: add(pc, mul(norm(sub(c, pc)), r / 2)), hx: r / 2, hy: widest * 0.6, angle: Math.atan2(c[1] - pc[1], c[0] - pc[0]), y0: from.level + (free ? under : 0), y1: from.level + under, wall: true })
    }
  }
  // nobody walks off a balcony
  for (const pl of b.platforms) for (const [p, q] of pl.railingEdges) box(p, q, 0.06, pl.floorLevel, pl.floorLevel + pl.railingHeight)
  // nor off the side of a flight of steps that has a handrail
  for (const os of b.steps) for (const r of os.rails) box(r.a, r.b, 0.06, os.bottom, r.za + r.height)
  // nor into the well of steps down to a basement door, over its walled sides
  for (const os of b.steps) for (const [p, q] of pitSides(b, os)) box(p, q, 0.1, os.bottom, b.ground + 0.5)
  // under a sloping ceiling: strips where the ceiling is too low to stand, below the stair above
  b.floors.forEach(f => {
    for (const r of f.rooms) {
      if (!r.ceiling || !r.polygon) continue
      for (const strip of lowStrips(r, 1.8)) out.push({ ...strip, y0: f.level + 1.0, y1: f.level + strip.ceil })
    }
  })
  // and under the roof itself, where its slope comes down too low to stand under
  b.floors.forEach((f, fi) => {
    for (const strip of roofLowStrips(b, fi, STOOP)) out.push({ ...strip, y0: f.level + 1.0, y1: f.level + STOOP })
  })
  for (const it of b.items) {
    if (it.id === opts.skipItem || NO_COLLIDE.has(it.type) || it.height < 0.3) continue
    const fi = Math.max(0, b.floors.findIndex(f => f.name === it.floor))
    const y0 = b.floors[fi].level + it.elevation
    out.push({ c: it.at, hx: it.size[0] / 2, hy: it.size[1] / 2, angle: (it.rotation_deg * Math.PI) / 180, y0, y1: y0 + it.height })
  }
  return out
}

/** Whether the segment a–b passes through the obstacle's box. */
function crosses(o: Obstacle, a: P2, b: P2) {
  const ca = Math.cos(o.angle), sa = Math.sin(o.angle)
  const loc = (p: P2): P2 => { const dx = p[0] - o.c[0], dy = p[1] - o.c[1]; return [dx * ca + dy * sa, -dx * sa + dy * ca] }
  const p = loc(a), d = sub(loc(b), p)
  let t0 = 0, t1 = 1
  for (const [pi, di, h] of [[p[0], d[0], o.hx], [p[1], d[1], o.hy]]) {
    if (Math.abs(di) < 1e-12) { if (Math.abs(pi) > h) return false; continue }
    const ta = (-h - pi) / di, tb = (h - pi) / di
    t0 = Math.max(t0, Math.min(ta, tb))
    t1 = Math.min(t1, Math.max(ta, tb))
    if (t0 > t1) return false
  }
  return true
}

/** Push a circle (radius r) at p out of every obstacle overlapping the body height [feet + 0.3, feet + 1.7]. */
export function collide(p: P2, r: number, feet: number, obs: Obstacle[]): P2 {
  let q: P2 = [p[0], p[1]]
  for (let iter = 0; iter < 3; iter++) {
    for (const o of obs) {
      if (o.y1 < feet + 0.3 || o.y0 > feet + 1.7) continue
      const ca = Math.cos(o.angle), sa = Math.sin(o.angle)
      const dx = q[0] - o.c[0], dy = q[1] - o.c[1]
      const lx = dx * ca + dy * sa, ly = -dx * sa + dy * ca
      const cx = Math.max(-o.hx, Math.min(o.hx, lx)), cy = Math.max(-o.hy, Math.min(o.hy, ly))
      const ex = lx - cx, ey = ly - cy
      const d = Math.hypot(ex, ey)
      if (d >= r) continue
      const world = (x: number, y: number): P2 => [o.c[0] + x * ca - y * sa, o.c[1] + x * sa + y * ca]
      let nlx: number, nly: number
      if (o.exit) {
        // a box with one open side (a strip of a low ceiling, laid along one of its axes): however
        // the body overlaps it, it leaves through that side, so neighbouring strips act as one shape
        const elx = o.exit[0] * ca + o.exit[1] * sa, ely = -o.exit[0] * sa + o.exit[1] * ca
        if (Math.abs(ely) >= Math.abs(elx)) {
          const side = Math.max(0, Math.abs(lx) - o.hx)
          nlx = lx
          nly = Math.sign(ely) * (o.hy + Math.sqrt(Math.max(0, r * r - side * side)))
        } else {
          const side = Math.max(0, Math.abs(ly) - o.hy)
          nly = ly
          nlx = Math.sign(elx) * (o.hx + Math.sqrt(Math.max(0, r * r - side * side)))
        }
      } else if (d < 1e-6) {
        // centre inside the box (put there by a teleport or an edit): leave by the nearest side whose
        // way out crosses no wall, so a body inside a cupboard in a closet is not pushed out of the closet
        const sx = Math.sign(lx) || 1, sy = Math.sign(ly) || 1
        const sides: P2[] = [[sx * (o.hx + r), ly], [-sx * (o.hx + r), ly], [lx, sy * (o.hy + r)], [lx, -sy * (o.hy + r)]]
        sides.sort((m, n) => Math.hypot(m[0] - lx, m[1] - ly) - Math.hypot(n[0] - lx, n[1] - ly))
        const free = sides.find(([x, y]) => !obs.some(w => w !== o && w.wall && w.y1 >= feet + 0.3 && w.y0 <= feet + 1.7 && crosses(w, q, world(x, y))))
        ;[nlx, nly] = free ?? sides[0]
      } else {
        nlx = lx + (ex / d) * (r - d)
        nly = ly + (ey / d) * (r - d)
      }
      q = world(nlx, nly)
    }
  }
  return q
}

/** garden types one stands on (garden.ts GARDEN_DEFAULTS floor) */
const GARDEN_FLOORS = new Set(['trädäck', 'plattor'])

/** Whether p is over the hole of a stair that arrives at this floor. */
export const inStairwell = (b: Building, floorIdx: number, p: P2) => b.stairs.some(st => st.to === floorIdx && st.well.length > 2 && pointInPolygon(p, st.well))

/** The surface under a person standing at p whose feet are at `feet`: the highest one within a step's reach. */
export function surfaceHeight(b: Building, p: P2, feet: number): number {
  // over a basement there is no ground: its floor is the lowest thing to stand on
  // nor in the well of a flight of steps down to a basement door: its treads, and at its foot the landing
  const well = b.steps.find(os => os.pit && pointInPolygon(p, os.pit))
  const cands: number[] = well ? [well.bottom] : b.groundHoles.some(h => pointInPolygon(p, h)) ? [] : [b.ground]
  b.floors.forEach((f, fi) => {
    if (pointInPolygon(p, f.outline) && !inStairwell(b, fi, p)) cands.push(f.level)
  })
  for (const os of b.steps) for (const t of os.treads) if (pointInPolygon(p, t.polygon)) cands.push(t.top)
  if (!cands.length) cands.push(b.floors[0]?.level ?? b.ground)
  for (const st of b.stairs) {
    const from = b.floors[st.from]
    if (from) for (const step of st.steps) if (pointInPolygon(p, step.polygon)) cands.push(from.level + step.top)
  }
  for (const pl of b.platforms) if (pl.kind !== 'canopy' && pointInPolygon(p, pl.polygon)) cands.push(pl.floorLevel)
  // a deck or paving in the garden is a step up
  for (const g of b.garden) {
    if (!GARDEN_FLOORS.has(g.type) || g.onBalcony) continue
    const t = ((Number(g.rotation_deg) || 0) * Math.PI) / 180, dx = p[0] - g.at[0], dy = p[1] - g.at[1]
    if (Math.abs(dx * Math.cos(t) + dy * Math.sin(t)) <= g.size[0] / 2 && Math.abs(-dx * Math.sin(t) + dy * Math.cos(t)) <= g.size[1] / 2) cands.push(b.ground + g.height)
  }
  const reachable = cands.filter(h => h <= feet + 0.36)
  return reachable.length ? Math.max(...reachable) : Math.min(...cands)
}

// ---------- doors while walking ----------
/** How a door stands open: the side of its wall the leaf swings to (1: the wall's left, seen from a to b) and how far, in degrees. */
export interface DoorPose { side: 1 | -1; angle: number }
/** A door opens fully to this (degrees), and a swing that cannot reach DOOR_USEFUL is not chosen when the other way can. */
export const DOOR_FULL = 88, DOOR_USEFUL = 60

/** The side of the wall a door's leaf swings to as the data says (1: the wall's left); without data, the left. */
export const doorSide = (o: EOpening): 1 | -1 => (o.swing ? (o.swing.side === 'left' ? 1 : -1) : 1)

/**
 * How far a door's leaf (or pair of leaves) can swing to one side of its wall before it meets a
 * wall, a fitting or a piece of furniture: degrees up to DOOR_FULL. `obs` are the obstacles with
 * every door open (obstacles(b, () => true)).
 */
export function doorFreeAngle(b: Building, fi: number, o: EOpening, side: 1 | -1, obs: Obstacle[]): number {
  const f = b.floors[fi], w = f?.walls.find(x => x.id === o.wallId)
  if (!f || !w) return DOOR_FULL
  const u = wallDir(w), n: P2 = [-u[1] * side, u[0] * side], half = o.width / 2
  const L = add(o.at, mul(u, -half)), R = add(o.at, mul(u, half))
  const leaves: { h: P2; along: P2; len: number }[] = o.kind === 'pardörr' ? [{ h: L, along: u, len: half }, { h: R, along: mul(u, -1), len: half }]
    : o.swing?.hinge === 'b' ? [{ h: R, along: mul(u, -1), len: o.width }] : [{ h: L, along: u, len: o.width }]
  // what stands there: not the strips that mark a low ceiling (they have an open side and are no thing)
  const body = obs.filter(x => !x.exit && x.y0 < f.level + 1.9 && x.y1 > f.level + 0.15)
  const inside = (q: P2) => body.some(x => {
    const ca = Math.cos(x.angle), sa = Math.sin(x.angle), dx = q[0] - x.c[0], dy = q[1] - x.c[1]
    return Math.abs(dx * ca + dy * sa) < x.hx - 0.01 && Math.abs(-dx * sa + dy * ca) < x.hy - 0.01
  })
  let free = 0
  for (let deg = 8; deg <= DOOR_FULL; deg += 4) {
    const t = (deg * Math.PI) / 180
    const hit = leaves.some(lf => {
      for (let d = 0.2; d <= lf.len + 1e-6; d += 0.1) {
        const q = add(lf.h, add(mul(lf.along, d * Math.cos(t)), mul(n, d * Math.sin(t))))
        // clear of the door's own wall, whose jamb the leaf turns in
        if (Math.abs(dot(sub(q, w.a), [-u[1], u[0]])) < w.thickness / 2 + 0.04) continue
        if (inside(q)) return true
      }
      return false
    })
    if (hit) break
    free = deg
  }
  return free
}

/**
 * How a door opens for someone standing at `from`: away from her when the leaf has room on the far
 * side of the wall, else towards her (she is still outside its reach when it starts), and no
 * further than what stands in its way. Without `from`: the way the data says.
 */
export function doorPose(b: Building, fi: number, o: EOpening, obs: Obstacle[], from: P2 | null): DoorPose {
  const w = b.floors[fi]?.walls.find(x => x.id === o.wallId)
  const data = doorSide(o)
  if (!w) return { side: data, angle: DOOR_FULL }
  const u = wallDir(w)
  const her = from ? (Math.sign(dot(sub(from, o.at), [-u[1], u[0]])) || data) as 1 | -1 : null
  const first = (her ? -her : data) as 1 | -1, second = -first as 1 | -1
  const a1 = doorFreeAngle(b, fi, o, first, obs)
  if (a1 >= DOOR_USEFUL) return { side: first, angle: a1 }
  const a2 = doorFreeAngle(b, fi, o, second, obs)
  return a2 > a1 ? { side: second, angle: a2 } : { side: first, angle: a1 }
}

/** From how far a door opens for her (m from its wall), and how far she must be for it to close again. */
export const DOOR_OPENS = 1.15, DOOR_CLOSES = 1.7

/**
 * Whether a door should open for a walker at p looking along `heading` (unit vector): she is in
 * front of the opening, within reach, and on her way to it (or standing in it). Passing along the
 * wall, or beside the door behind the wall, opens nothing.
 */
export function doorWanted(o: EOpening, w: EWall, p: P2, heading: P2): boolean {
  const u = wallDir(w), n: P2 = [-u[1], u[0]], rel = sub(p, o.at)
  const s = dot(rel, u), d = dot(rel, n)
  if (Math.abs(s) > o.width / 2 + 0.15 || Math.abs(d) > Math.max(DOOR_OPENS, o.width + 0.4)) return false
  if (Math.abs(d) < 0.4) return true
  // towards the wall: within 60 degrees of straight at it
  return dot(heading, n) * -Math.sign(d) > 0.5
}

/** Whether she has left a door behind: outside its doorway and DOOR_CLOSES from its wall, or well to the side of it. */
export function doorLeft(o: EOpening, w: EWall, p: P2): boolean {
  const u = wallDir(w), n: P2 = [-u[1], u[0]], rel = sub(p, o.at)
  return Math.abs(dot(rel, n)) > Math.max(DOOR_CLOSES, o.width + 0.9) || Math.abs(dot(rel, u)) > o.width / 2 + 1.0
}

/** The middle of a polygon by area. */
function areaCentroid(poly: P2[]): P2 {
  let a = 0, cx = 0, cy = 0
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], k = p[0] * q[1] - q[0] * p[1]
    a += k; cx += (p[0] + q[0]) * k; cy += (p[1] + q[1]) * k
  }
  if (Math.abs(a) < 1e-9) return [poly.reduce((t, q) => t + q[0], 0) / poly.length, poly.reduce((t, q) => t + q[1], 0) / poly.length]
  return [cx / (3 * a), cy / (3 * a)]
}

/**
 * Walking forward on a stair follows the stair: where to head from p for someone whose feet are on
 * one of its steps. `dir` 1 is up, -1 down, 0 picks the way her `heading` points more. The goal is
 * the middle of the next step that way, or a spot on the floor beyond the stair's end. null when
 * she stands on no step.
 */
export function stairGuide(b: Building, p: P2, feet: number, heading: P2, dir: 1 | -1 | 0 = 0): { to: P2; dir: 1 | -1; stair: number } | null {
  for (let si = 0; si < b.stairs.length; si++) {
    const st = b.stairs[si], from = b.floors[st.from], n = st.steps.length
    if (!from || n < 2) continue
    const i = st.steps.findIndex(step => Math.abs(from.level + step.top - feet) < 0.3 && pointInPolygon(p, step.polygon))
    if (i < 0) continue
    const mid = (k: number) => areaCentroid(st.steps[k].polygon)
    const beyond = (a: P2, c: P2): P2 => add(a, mul(norm(sub(a, c)), 0.8))
    const up = i + 1 < n ? mid(i + 1) : beyond(mid(n - 1), mid(n - 2))
    const down = i > 0 ? mid(i - 1) : beyond(mid(0), mid(1))
    const d = dir || (dot(norm(sub(up, p)), heading) >= dot(norm(sub(down, p)), heading) ? 1 : -1)
    return { to: d > 0 ? up : down, dir: d, stair: si }
  }
  return null
}

/** Which floor a height belongs to: the highest one whose floor is not more than 0.4 m above it. */
export function floorAt(b: Building, feet: number) {
  let fi = 0
  b.floors.forEach((f, i) => { if (i > 0 && feet > f.level - 0.4) fi = i })
  return fi
}

/**
 * The room a point is in: a room with an outline first (also a balcony outside the walls), then
 * the nearest open-plan label on that floor for a point inside the house.
 */
export function roomAt(b: Building, p: P2, floorIdx: number): ERoom | null {
  const f = b.floors[floorIdx]
  if (!f) return null
  const poly = f.rooms.find(r => r.polygon && pointInPolygon(p, r.polygon))
  if (poly) return poly
  if (!pointInPolygon(p, f.outline)) return null
  let best: ERoom | null = null, bd = Infinity
  for (const r of f.rooms) {
    if (r.polygon) continue
    const d = Math.hypot(r.at[0] - p[0], r.at[1] - p[1])
    if (d < bd) { bd = d; best = r }
  }
  return best
}

// ---------- wall paint ----------
const CELL = 0.1

/**
 * The open spaces of a floor, as a grid over the footprint: every wall blocks, also through its
 * doors, so only floor without a wall joins two places. Returns the space a point lies in, or −1 in
 * a wall or outside.
 */
function openSpaces(b: Building, floorIdx: number) {
  const f = b.floors[floorIdx]
  const bb = bboxOf(f.outline)
  const x0 = bb.minX, y0 = bb.minY
  const nx = Math.max(1, Math.ceil((bb.maxX - x0) / CELL)), ny = Math.max(1, Math.ceil((bb.maxY - y0) / CELL))
  // −2 free and not yet visited, −1 wall or outside
  const id = new Int32Array(nx * ny).fill(-2)
  const centre = (i: number, j: number): P2 => [x0 + (i + 0.5) * CELL, y0 + (j + 0.5) * CELL]
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (!pointInPolygon(centre(i, j), f.outline)) id[j * nx + i] = -1
  for (const w of f.walls) {
    const r = w.thickness / 2 + 0.02
    const i0 = Math.max(0, Math.floor((Math.min(w.a[0], w.b[0]) - r - x0) / CELL)), i1 = Math.min(nx - 1, Math.floor((Math.max(w.a[0], w.b[0]) + r - x0) / CELL))
    const j0 = Math.max(0, Math.floor((Math.min(w.a[1], w.b[1]) - r - y0) / CELL)), j1 = Math.min(ny - 1, Math.floor((Math.max(w.a[1], w.b[1]) + r - y0) / CELL))
    const L = wallLength(w)
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const { s, off } = project(w, centre(i, j))
      if (Math.abs(off) <= r && s >= -r && s <= L + r) id[j * nx + i] = -1
    }
  }
  let n = 0
  const queue = new Int32Array(nx * ny)
  for (let k = 0; k < id.length; k++) {
    if (id[k] !== -2) continue
    let head = 0, tail = 0
    queue[tail++] = k
    id[k] = n
    while (head < tail) {
      const c = queue[head++], i = c % nx, j = (c - i) / nx
      for (const m of [i + 1 < nx ? c + 1 : -1, i > 0 ? c - 1 : -1, j + 1 < ny ? c + nx : -1, j > 0 ? c - nx : -1]) if (m >= 0 && id[m] === -2) { id[m] = n; queue[tail++] = m }
    }
    n++
  }
  return (p: P2) => {
    const i = Math.floor((p[0] - x0) / CELL), j = Math.floor((p[1] - y0) / CELL)
    return i < 0 || j < 0 || i >= nx || j >= ny ? -1 : id[j * nx + i]
  }
}

const spaceCache = new WeakMap<Building, ((p: P2) => number)[]>()

/**
 * What the paint on a wall face belongs to, for a point just off the face (n points from the face
 * into the room): a walled room, or all open-plan labels in the same open space, since Kök,
 * Matplats and Vardagsrum are one room with three labels in the drawing. Faces in the stairwell
 * belong to no room. Paint keys are 'wall:<floor>:<room>' for each name in `rooms`.
 */
export function paintSpaceAt(b: Building, floorIdx: number, p: P2, n: P2 = [0, 0]): { label: string; rooms: string[] } | null {
  const f = b.floors[floorIdx]
  if (!f || !pointInPolygon(p, f.outline)) return null
  const poly = f.rooms.find(r => r.polygon && pointInPolygon(p, r.polygon))
  if (poly) return { label: poly.name, rooms: [poly.name] }
  if (b.stairs.some(st => (st.to === floorIdx || st.from === floorIdx) && st.well.length > 2 && pointInPolygon(p, st.well))) return { label: 'Trappan', rooms: [] }
  let list = spaceCache.get(b)
  if (!list) spaceCache.set(b, (list = []))
  const spaceAt = (list[floorIdx] ??= openSpaces(b, floorIdx))
  // a point next to a wall can fall in a cell the wall covers: step on into the room
  let sp = -1
  for (let k = 0; k < 4 && sp < 0; k++) sp = spaceAt([p[0] + n[0] * k * CELL, p[1] + n[1] * k * CELL])
  const open = f.rooms.filter(r => !r.polygon)
  const same = sp < 0 ? [] : open.filter(r => spaceAt(r.at) === sp)
  if (!same.length) { const r = roomAt(b, p, floorIdx); return r ? { label: r.name, rooms: [r.name] } : null }
  const names = [...new Set(same.map(r => r.name))].sort((x, y) => x.localeCompare(y, 'sv'))
  return { label: names.length > 1 ? `${names.slice(0, -1).join(', ')} och ${names[names.length - 1]}` : names[0], rooms: names }
}

// ---------- sloping ceilings, rooms of items ----------
/** Height above the floor of a room's ceiling mesh at p, or null outside it. */
export function meshHeight(c: CeilingMesh, p: P2): number | null {
  for (const [i, j, k] of c.triangles) {
    const A = c.vertices[i], B = c.vertices[j], C = c.vertices[k]
    const d = (B[1] - C[1]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[1] - C[1])
    if (Math.abs(d) < 1e-12) continue
    const l1 = ((B[1] - C[1]) * (p[0] - C[0]) + (C[0] - B[0]) * (p[1] - C[1])) / d
    const l2 = ((C[1] - A[1]) * (p[0] - C[0]) + (A[0] - C[0]) * (p[1] - C[1])) / d
    const l3 = 1 - l1 - l2
    if (l1 >= -1e-4 && l2 >= -1e-4 && l3 >= -1e-4) return l1 * A[2] + l2 * B[2] + l3 * C[2]
  }
  return null
}

/** Height of the ceiling the roof gives over p (roofKind 'bodies'): the highest of the bodies that cover p, or null where none does. */
export function roofCeilingAt(b: Building, p: P2, bodies: ERoofBody[] = b.roofBodies): number | null {
  let z: number | null = null
  for (const body of bodies) {
    if (!solidCovers(body, p)) continue
    const inside = solidCeilingZ(body, p)
    if (z === null || inside > z) z = inside
  }
  return z
}

/**
 * Ceiling height above the floor at p: a room's own sloping ceiling where there is one, else the
 * floor's flat ceiling, or on a floor under the roof (underRoof) the roof's underside where that is lower.
 */
export function ceilingAt(b: Building, floorIdx: number, p: P2): number {
  const f = b.floors[floorIdx]
  if (!f) return b.levels.roomHeight
  // the mesh covers the room's polygon exactly, so it also answers on the walls' faces
  for (const r of f.rooms) {
    if (!r.ceiling) continue
    const h = meshHeight(r.ceiling, p)
    if (h != null) return h
  }
  if (!underRoof(b, floorIdx)) return f.ceilingHeight
  // the old roof answers with its flat collar ceiling everywhere; its knee walls keep people out of the low parts
  if (b.roofKind === 'legacy') return b.levels.collar - f.level
  // a lining is left out over a stair's hole: there the roof's own ceiling shows
  const z = roofCeilingAt(b, p, f.lining && inStairwell(b, floorIdx, p) ? b.roofBodies : floorRoof(b, floorIdx))
  return z === null ? f.ceilingHeight : Math.max(0, Math.min(f.ceilingHeight, z - f.level))
}

/**
 * Where a sloping-ceiling room is too low to stand (ceiling below `limit`), as boxes for collision:
 * strips 0.1 m wide that run with the slope, from where the ceiling gets too low to the wall at the
 * low end. A body that touches one leaves it up the slope, towards the room's open side (Obstacle
 * exit); pushed the shortest way, it chained from strip to strip and out through a wall.
 */
function lowStrips(r: ERoom, limit: number): (Omit<Obstacle, 'y0' | 'y1'> & { ceil: number })[] {
  const poly = r.polygon!, c = r.ceiling!
  // which way the ceiling rises, from a least-squares slope through the mesh's vertices
  const n = c.vertices.length
  const mx = c.vertices.reduce((t, v) => t + v[0], 0) / n, my = c.vertices.reduce((t, v) => t + v[1], 0) / n, mz = c.vertices.reduce((t, v) => t + v[2], 0) / n
  let gx = 0, gy = 0, vx = 0, vy = 0
  for (const [x, y, z] of c.vertices) { gx += (x - mx) * (z - mz); gy += (y - my) * (z - mz); vx += (x - mx) ** 2; vy += (y - my) ** 2 }
  const alongY = Math.abs(gy / (vy || 1)) >= Math.abs(gx / (vx || 1))
  const up: P2 = alongY ? [0, Math.sign(gy) || 1] : [Math.sign(gx) || 1, 0]
  const xs = poly.map(p => p[0]), ys = poly.map(p => p[1])
  const [u0, u1, v0, v1] = alongY ? [Math.min(...ys), Math.max(...ys), Math.min(...xs), Math.max(...xs)] : [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const step = 0.1
  const out: (Omit<Obstacle, 'y0' | 'y1'> & { ceil: number })[] = []
  for (let v = v0 + step / 2; v < v1; v += step) {
    let run: { a: number; b: number; ceil: number } | null = null
    const flush = () => {
      if (!run) return
      const m = (run.a + run.b) / 2, h = (run.b - run.a) / 2
      out.push({ c: alongY ? [v, m] : [m, v], hx: alongY ? step / 2 : h, hy: alongY ? h : step / 2, angle: 0, ceil: run.ceil, exit: up })
      run = null
    }
    for (let u = u0 + step / 2; u < u1; u += step) {
      const p: P2 = alongY ? [v, u] : [u, v]
      const h = pointInPolygon(p, poly) ? meshHeight(c, p) : null
      if (h == null || h >= limit) { flush(); continue }
      if (run) { run.b = u + step / 2; run.ceil = Math.min(run.ceil, h) } else run = { a: u - step / 2, b: u + step / 2, ceil: h }
    }
    flush()
  }
  return out
}

/**
 * Where the roof's slope is too low to stand under on a floor inside it (ceiling below `limit`),
 * as boxes for collision: like lowStrips, strips 0.1 m wide that run with the slope of the roof
 * plane over them, which a body leaves up the slope. Empty for a floor the roof does not cut.
 */
export function roofLowStrips(b: Building, fi: number, limit: number): (Omit<Obstacle, 'y0' | 'y1'> & { ceil: number })[] {
  const f = b.floors[fi]
  if (!f || b.roofKind !== 'bodies' || !underRoof(b, fi) || f.outline.length < 3) return []
  const out: (Omit<Obstacle, 'y0' | 'y1'> & { ceil: number })[] = []
  const step = 0.1
  for (const s of floorRoof(b, fi)) {
    const corners: P2[] = [s.origin, add(s.origin, mul(s.r, s.length)), add(add(s.origin, mul(s.r, s.length)), mul(s.v, s.width)), add(s.origin, mul(s.v, s.width))]
    for (const pl of s.planes) {
      if (pl.slope < 1e-6) continue
      const up = pl.up, across: P2 = [-up[1], up[0]]
      // the body's rectangle in the plane's own axes: along the slope (u) and across it (w)
      const us = corners.map(c => dot(c, up)), ws = corners.map(c => dot(c, across))
      const u0 = Math.min(...us), u1 = Math.max(...us), w0 = Math.min(...ws), w1 = Math.max(...ws)
      const at = (u: number, w: number): P2 => [up[0] * u + across[0] * w, up[1] * u + across[1] * w]
      for (let w = w0 + step / 2; w < w1; w += step) {
        let run: { a: number; b: number; ceil: number } | null = null
        const flush = () => {
          if (!run) return
          out.push({ c: at((run.a + run.b) / 2, w), hx: (run.b - run.a) / 2, hy: step / 2, angle: Math.atan2(up[1], up[0]), ceil: run.ceil, exit: up })
          run = null
        }
        for (let u = u0 + step / 2; u < u1; u += step) {
          const p = at(u, w)
          // too low, and this plane is the one that makes it so
          const own = pl.z0 + (dot(p, up) - dot(pl.origin, up)) * pl.slope - s.thickness - f.level
          // (not over a stair's hole: who stands there is on the stair, below this floor, with the roof further above her)
          const h = own < limit && pointInPolygon(p, f.outline) && !inStairwell(b, fi, p) ? ceilingAt(b, fi, p) : limit
          if (h >= limit || Math.abs(h - Math.max(0, own)) > 1e-6) { flush(); continue }
          if (run) { run.b = u + step / 2; run.ceil = Math.min(run.ceil, h) } else run = { a: u - step / 2, b: u + step / 2, ceil: h }
        }
        flush()
      }
    }
  }
  return out
}

/** Floor index of an item. */
export const itemFloor = (b: Building, it: { floor: string }) => Math.max(0, b.floors.findIndex(f => f.name === it.floor))

/**
 * The room an item stands in: a walled room it is inside, else the room its data names (when that
 * is a room on its floor), else the nearest open-plan label.
 */
export function roomOfItem(b: Building, it: { floor: string; at: P2; room?: string }): string {
  const fi = itemFloor(b, it)
  const f = b.floors[fi]
  const poly = f.rooms.find(r => r.polygon && pointInPolygon(it.at, r.polygon))
  if (poly) return poly.name
  if (it.room && f.rooms.some(r => r.name === it.room && !r.polygon)) return it.room
  return roomAt(b, it.at, fi)?.name ?? it.room ?? ''
}

/** What the room an item stands in is for, or undefined outside every room. */
export function roomTypeOfItem(b: Building, it: { floor: string; at: P2; room?: string }): RoomType | undefined {
  const f = b.floors[itemFloor(b, it)]
  const name = roomOfItem(b, it)
  return f?.rooms.find(r => r.name === name)?.type
}

/** The items with the type of the room each stands in, as the renderer wants them (kitchen look, wet-room details). */
export const withRoomTypes = (b: Building): FixtureItem[] => b.items.map(it => ({ ...it, roomType: roomTypeOfItem(b, it) }))
