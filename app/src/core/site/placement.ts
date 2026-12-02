// Putting the house on the map, and the customer's own corrections of the map. Pure.
//
// The placement is the one transform of core/model (Placement): a house point is rotated
// counter-clockwise by rotationDeg about the house origin, then moved by position, which is in
// the map's local metres. A map from latitude and longitude has +y to true north, so a house
// whose plan has north up has rotationDeg 0.
//
//   houseOutlineOf(house)                    the outline to drag (footprint, else entry level walls)
//   entranceOf(house)                        where the front door is, to mark that side
//   initialPlacement(outline, map)           centred on the anchor, or on the house OSM already has
//   snapToBuilding(outline, placement, map)  onto the nearest mapped footprint, if close enough
//   addNeighbour / moveBuilding / resizeBuilding / removeBuilding   the neighbour editor
import { centroid, houseToSite, pointInPolygon, siteToHouse, type GardenItem, pointSegment, polygonArea, rotate, type HouseModel, type Level, type P2, type Placement } from '../model'
import { outlineFromWalls } from '../geometry/outline'
import { minAreaRect, normAngle180, rectPolygon, type Rect } from './shapes'
import type { MapBuilding, SiteMap } from './types'
import type { SiteModel as ProjectSite } from '../model'

export type PlacementPose = Pick<Placement, 'position' | 'rotationDeg'>

/** The outline of the house in its own frame: the footprint, else the outline of the entry level. */
export function houseOutlineOf(house: HouseModel): P2[] {
  if (house.footprint && house.footprint.polygon.length >= 3) return house.footprint.polygon.map(p => [p[0], p[1]] as P2)
  const level = entryLevel(house)
  if (!level) return []
  if (level.outline && level.outline.length >= 3) return level.outline.map(p => [p[0], p[1]] as P2)
  return outlineFromWallsOf(level) ?? []
}

function outlineFromWallsOf(level: Level): P2[] | null {
  const outer = level.walls.filter(w => w.kind === 'exterior' || w.kind === 'party')
  return outlineFromWalls(outer, level.walls)?.polygon ?? null
}

function entryLevel(house: HouseModel) {
  const storeys = house.levels.filter(l => l.kind === 'storey')
  return (storeys.length ? storeys : house.levels).reduce<HouseModel['levels'][number] | undefined>((best, l) => (!best || Math.abs(l.elevation) < Math.abs(best.elevation) ? l : best), undefined)
}

/** The front door: where it is in the house frame and the direction out of the house. */
export interface Entrance { at: P2; out: P2 }

export function entranceOf(house: HouseModel): Entrance | null {
  const level = entryLevel(house)
  if (!level) return null
  const outline = houseOutlineOf(house)
  const mid = outline.length >= 3 ? centroid(outline) : null
  const doors = level.openings.filter(o => (o.kind === 'door' || o.kind === 'double_door') && !o.optional)
  const sliding = level.openings.filter(o => o.kind === 'sliding_door' && !o.optional)
  for (const o of [...doors, ...sliding]) {
    const wall = level.walls.find(w => w.id === o.wallId)
    if (!wall || wall.kind !== 'exterior') continue
    const len = Math.hypot(wall.b[0] - wall.a[0], wall.b[1] - wall.a[1]) || 1
    const d: P2 = [(wall.b[0] - wall.a[0]) / len, (wall.b[1] - wall.a[1]) / len]
    const at: P2 = [wall.a[0] + d[0] * o.offset, wall.a[1] + d[1] * o.offset]
    let out: P2 = [-d[1], d[0]]
    if (mid && (at[0] - mid[0]) * out[0] + (at[1] - mid[1]) * out[1] < 0) out = [-out[0], -out[1]]
    return { at, out }
  }
  return null
}

/** The house outline on the map. */
export const outlineOnMap = (outline: P2[], pose: PlacementPose): P2[] => outline.map(p => houseToSite(pose, p))

/** The pose that puts the middle of the outline at `at`, turned by rotationDeg. */
export function poseCentredAt(outline: P2[], at: P2, rotationDeg: number): PlacementPose {
  const c = outline.length >= 3 ? centroid(outline) : [0, 0] as P2
  const r = rotate(c, rotationDeg)
  return { position: [at[0] - r[0], at[1] - r[1]], rotationDeg }
}

/** The pose that turns the house about its own middle, keeping that middle where it is on the map. */
export function rotateAboutMiddle(outline: P2[], pose: PlacementPose, rotationDeg: number): PlacementPose {
  const c = outline.length >= 3 ? centroid(outline) : [0, 0] as P2
  return poseCentredAt(outline, houseToSite(pose, c), rotationDeg)
}

/** The building of the map that stands at a point, or the nearest within `maxDistM` of its outline. */
export function buildingNear(map: SiteMap, at: P2, maxDistM = 6, accept: (b: MapBuilding) => boolean = b => !b.hidden): MapBuilding | null {
  let best: MapBuilding | null = null, bestD = Infinity
  for (const b of map.buildings) {
    if (!accept(b) || b.polygon.length < 3) continue
    if (pointInPolygon(at, b.polygon)) return b
    let d = Infinity
    for (let i = 0; i < b.polygon.length; i++) d = Math.min(d, pointSegment(at, b.polygon[i], b.polygon[(i + 1) % b.polygon.length]).d)
    if (d <= maxDistM && d < bestD) { best = b; bestD = d }
  }
  return best
}

const angleGap = (a: number, b: number) => { const d = Math.abs((((a - b) % 360) + 540) % 360 - 180); return d }

/**
 * The poses that lay the outline's smallest rectangle onto the building's: the long sides along
 * each other, either way round, and also turned a quarter when the house is nearly square.
 */
export function snapCandidates(outline: P2[], target: P2[]): PlacementPose[] {
  const h = minAreaRect(outline), t = minAreaRect(target)
  if (!h || !t) return []
  const square = (r: Rect) => r.width > 0 && r.length / r.width < 1.15
  const turns = square(h) || square(t) ? [0, 90, 180, 270] : [0, 180]
  return turns.map(k => {
    const rot = normAngle360(t.angleDeg - h.angleDeg + k)
    const r = rotate(h.center, rot)
    return { position: [t.center[0] - r[0], t.center[1] - r[1]] as P2, rotationDeg: rot }
  })
}

export const normAngle360 = (d: number) => Number((((d % 360) + 360) % 360).toFixed(6))

export interface Snap { pose: PlacementPose; building: MapBuilding }

/**
 * When the middle of the house lies on or within `maxDistM` of a mapped building that is not
 * hidden, the pose that fits the house onto it, picked among snapCandidates as the one nearest
 * the current rotation. null: nothing near enough.
 */
export function snapToBuilding(outline: P2[], pose: PlacementPose, map: SiteMap, maxDistM = 4): Snap | null {
  if (outline.length < 3) return null
  const middle = houseToSite(pose, centroid(outline))
  // only onto a building of about the house's size: not a garage, not a block of flats
  const area = polygonArea(outline)
  const fits = (x: MapBuilding) => { const a = polygonArea(x.polygon); return a > area / 2.5 && a < area * 2.5 }
  const b = buildingNear(map, middle, maxDistM, x => (!x.hidden || !!x.subject) && fits(x))
  if (!b) return null
  const cands = snapCandidates(outline, b.polygon)
  if (!cands.length) return null
  const best = cands.reduce((a, c) => (angleGap(c.rotationDeg, pose.rotationDeg) < angleGap(a.rotationDeg, pose.rotationDeg) ? c : a))
  return { pose: best, building: b }
}

/**
 * The placement the project has now, when it is in this map's frame: the site was made from a
 * map with the same anchor (within about a metre). A site in another frame (a plot drawn from a
 * situationsplan, or a map fetched for another address) gives null, because its numbers would
 * put the house somewhere else on this map.
 */
export function currentPoseOn(map: SiteMap, site: Pick<ProjectSite, 'frame' | 'placement'> | null | undefined): PlacementPose | null {
  const a = map.frame.anchor, g = site?.frame.geo
  if (!site || !a || !g) return null
  if (Math.abs(a.lat - g.lat) > 1e-5 || Math.abs(a.lon - g.lon) > 1e-5 || Math.abs((site.frame.northDeg ?? 0) - map.frame.northDeg) > 1e-6) return null
  return { position: [site.placement.position[0], site.placement.position[1]], rotationDeg: site.placement.rotationDeg }
}

/**
 * The rotation that turns the plan's own north (house.frame.northDeg, clockwise from the plan's
 * +y) onto the map's north. 0 when the plan does not say where north is: plan up is north.
 */
export function rotationForNorth(houseNorthDeg: number | null | undefined, mapNorthDeg = 0): number {
  if (houseNorthDeg == null || !Number.isFinite(houseNorthDeg)) return 0
  return normAngle360(houseNorthDeg - mapNorthDeg)
}

/**
 * Where to start: on the building OSM has at the anchor (the mäklare's case, the house exists),
 * fitted to it; else the middle of the house on the anchor, turned so that the plan's north
 * (when the drawing has a north arrow) points north on the map.
 */
export function initialPlacement(outline: P2[], map: SiteMap, preferredRotationDeg = 0): { pose: PlacementPose; subjectId: string | null } {
  const start = poseCentredAt(outline, [0, 0], normAngle360(preferredRotationDeg))
  const area = polygonArea(outline)
  const b = buildingNear(map, [0, 0], 8, x => !x.hidden && (x.use === 'house' || x.use === 'other') && polygonArea(x.polygon) > area / 2.5 && polygonArea(x.polygon) < area * 2.5)
  if (b) {
    const cands = snapCandidates(outline, b.polygon)
    if (cands.length) {
      const best = cands.reduce((a, c) => (angleGap(c.rotationDeg, preferredRotationDeg) < angleGap(a.rotationDeg, preferredRotationDeg) ? c : a))
      return { pose: best, subjectId: b.id }
    }
  }
  return { pose: start, subjectId: null }
}

// ---------------------------------------------------------------------------------------------
// The customer's corrections. Every function returns a new map; the old one is not changed.
// ---------------------------------------------------------------------------------------------

/** Marks one building as the customer's own home (hidden, the snap target) and clears the mark elsewhere. */
export function markSubject(map: SiteMap, id: string | null): SiteMap {
  return {
    ...map,
    buildings: map.buildings.map(b => {
      if (b.id === id) return { ...b, subject: true, hidden: true }
      if (b.subject) { const { subject: _s, hidden: _h, ...rest } = b; return rest as MapBuilding }
      return b
    }),
  }
}

/** "Ta bort den här byggnaden": a mapped building is hidden (kept for a later refresh), one of the customer's own is removed. */
export function removeBuilding(map: SiteMap, id: string): SiteMap {
  return {
    ...map,
    buildings: map.buildings.flatMap(b => (b.id !== id ? [b] : b.prov.source === 'user' ? [] : [{ ...b, hidden: true }])),
  }
}

/** Brings a hidden building back. */
export function restoreBuilding(map: SiteMap, id: string): SiteMap {
  return { ...map, buildings: map.buildings.map(b => (b.id === id ? (({ hidden: _h, subject: _s, ...rest }) => rest as MapBuilding)(b) : b)) }
}

export interface BoxSpec {
  center: P2
  /** metres along the long side */
  length: number
  width: number
  /** direction of the long side, degrees counter-clockwise from +x */
  angleDeg: number
  /** 1 or 2 storeys */
  levels: 1 | 2
}

let userSeq = 0
/** A fresh id for a building the customer draws; `seed` makes it repeatable in tests. */
export const userBuildingId = (seed?: number) => `user:building/${seed ?? `${Date.now().toString(36)}${(userSeq++).toString(36)}`}`

function userBox(id: string, spec: BoxSpec): MapBuilding {
  const height = spec.levels === 2 ? 7 : 5
  return {
    id,
    polygon: rectPolygon(spec.center, spec.length, spec.width, spec.angleDeg),
    use: spec.length * spec.width < 40 ? 'outbuilding' : 'house',
    height: { value: height, status: 'assumed', basis: 'user' },
    levels: spec.levels,
    roof: { shape: 'gabled', status: 'assumed', ridgeDeg: Number(normAngle180(spec.angleDeg).toFixed(2)) },
    prov: { source: 'user', status: 'verified', note: 'drawn by the customer as a simple box' },
  }
}

/** A simple neighbour box the customer adds, because OSM is thin in Swedish villa areas. */
export function addNeighbour(map: SiteMap, spec: BoxSpec, id = userBuildingId()): { map: SiteMap; id: string } {
  return { map: { ...map, buildings: [...map.buildings, userBox(id, spec)] }, id }
}

/** The box of a building: its smallest rectangle. */
export function boxOf(b: MapBuilding): BoxSpec | null {
  const r = minAreaRect(b.polygon)
  if (!r) return null
  return { center: r.center, length: r.length, width: r.width, angleDeg: r.angleDeg, levels: (b.levels ?? (b.height.value > 6 ? 2 : 1)) >= 2 ? 2 : 1 }
}

/** Moves any building by `delta` metres. A mapped one becomes the customer's correction of it. */
export function moveBuilding(map: SiteMap, id: string, delta: P2): SiteMap {
  return {
    ...map,
    buildings: map.buildings.map(b => (b.id !== id ? b : {
      ...b,
      polygon: b.polygon.map(p => [p[0] + delta[0], p[1] + delta[1]] as P2),
      ...(b.holes ? { holes: b.holes.map(h => h.map(p => [p[0] + delta[0], p[1] + delta[1]] as P2)) } : {}),
      prov: b.prov.source === 'user' ? b.prov : { ...b.prov, note: 'moved by the customer' },
    })),
  }
}

/** Replaces a building's outline by a box (the neighbour editor's resize). A mapped building keeps its id and turns into the customer's. */
export function resizeBuilding(map: SiteMap, id: string, spec: BoxSpec): SiteMap {
  return { ...map, buildings: map.buildings.map(b => (b.id !== id ? b : { ...userBox(id, spec), ...(b.prov.source !== 'user' ? { prov: { source: 'user', status: 'verified', ref: b.prov.ref, note: `the customer's box in place of ${b.id}` } } : {}) })) }
}


/**
 * A length the customer typed in the neighbour editor: '12', '12,5', '12.5 m'. Kept within
 * 2 to 80 m. null when it is not a number at all (the field then keeps its old value).
 */
export function parseMetresInput(text: string, lo = 2, hi = 80): number | null {
  const m = /^\s*(\d+(?:[.,]\d*)?|[.,]\d+)\s*(m|meter)?\s*$/i.exec(text)
  if (!m) return null
  const n = Number(m[1].replace(',', '.'))
  if (!Number.isFinite(n) || n <= 0) return null
  return Math.min(hi, Math.max(lo, n))
}

/**
 * The garden of an idea, moved with the house when the house gets a new place on the map.
 * Garden items are in the site frame (core/model GardenItem), so without this they would stay
 * where they were while the house moved away from them. Each item keeps its place and turn
 * relative to the house. Items on a balcony or terrace are in the house frame and stay as they
 * are. `from` null: the old site frame was the house frame itself (no site yet).
 * Returns the same array when nothing moves.
 */
export function carryGarden(items: GardenItem[], from: PlacementPose | null, to: PlacementPose): GardenItem[] {
  const old = from ?? { position: [0, 0] as P2, rotationDeg: 0 }
  if (old.position[0] === to.position[0] && old.position[1] === to.position[1] && old.rotationDeg === to.rotationDeg) return items
  const move = (p: P2): P2 => { const q = houseToSite(to, siteToHouse(old, p)); return [Number(q[0].toFixed(6)), Number(q[1].toFixed(6))] }
  const turn = to.rotationDeg - old.rotationDeg
  return items.map(g => (g.onPlatformId ? g : {
    ...g,
    at: move(g.at),
    rotationDeg: normAngle360(g.rotationDeg + turn),
    ...(g.points ? { points: g.points.map(move) } : {}),
  }))
}
