// OpenStreetMap through Overpass: the query for a radius around a point, and the answer turned
// into a SiteMap (types.ts) in local metres around that point.
//
//   const query = buildOverpassQuery(anchor, 150)          // POST as data= to <endpoint>/api/interpreter
//   const map = fromOsm(json, { anchor, radiusM: 150 })    // json: Overpass JSON with `out geom`
//
// What OSM rarely says, and what we do then (every such value is marked `assumed`, or `derived`
// when it comes from another tag):
//   building height   `height`; else levels * 2.9 m + roof; else by use (house 5.5, outbuilding 3)
//   roof              `roof:shape`; else gabled for houses and outbuildings, flat for larger ones
//   road width        `width`; else lanes * 3 m; else by class (residential 5 m, footway 1.5 m)
//   tree              `height`, `diameter_crown`; else 8 m and 5 m
// Nothing is invented: no tree, building or road that OSM does not have.
//
// Privacy: house numbers, names of buildings and every other `addr:*` tag are not read at all.
// Street names are kept (they are public and help the customer find their way).
//
// Pure: no fetch here (fetchSite.ts does that).
import { defaultValue, polygonArea, type ISOTime, type P2 } from '../model'
import { geoToEnu, type LatLon } from './geo'
import { clipPolygonToBox, clipPolylineToBox, joinRings, minAreaRect, normAngle180, openRing, pointsAlong, type Box } from './shapes'
import {
  SITE_MAP_VERSION, type MapArea, type MapAttribution, type MapBarrier, type MapBuilding, type MapPath, type MapRoad,
  type MapRoofShape, type MapSurface, type MapTree, type SiteMap, type SiteMeasure, type SiteProv,
} from './types'

export const OSM_ATTRIBUTION: MapAttribution = {
  text: '© OpenStreetMap contributors',
  url: 'https://www.openstreetmap.org/copyright',
  source: 'osm',
  license: 'ODbL 1.0',
}

/** The radius the placement step asks for: a villa street and the houses across it. */
export const DEFAULT_RADIUS_M = 150

// ---------------------------------------------------------------------------------------------
// The query
// ---------------------------------------------------------------------------------------------

const fix = (n: number) => Number(n.toFixed(7))

/** The landuse values that areaKind turns into something drawn. Keep the two in step (a test checks). */
export const DRAWN_LANDUSE = '^(reservoir|basin|forest|meadow|farmland|orchard|vineyard|grass|village_green|recreation_ground|cemetery|allotments|plant_nursery|garages|quarry|construction|brownfield)$'

/** Overpass QL for everything the 3D view can draw within `radiusM` of the point. */
export function buildOverpassQuery(at: LatLon, radiusM: number = DEFAULT_RADIUS_M, timeoutS = 25): string {
  const around = `(around:${Math.round(radiusM)},${fix(at.lat)},${fix(at.lon)})`
  const parts = [
    `way["building"]${around};`,
    `relation["building"]["type"="multipolygon"]${around};`,
    `way["highway"]${around};`,
    `node["natural"="tree"]${around};`,
    `way["natural"="tree_row"]${around};`,
    `way["barrier"~"^(hedge|fence|wall|retaining_wall|city_wall)$"]${around};`,
    // only the land uses areaKind draws: landuse=residential and the like cover whole quarters
    // and would make the answer large for nothing
    `way["landuse"~"${DRAWN_LANDUSE}"]${around};`,
    `relation["landuse"~"${DRAWN_LANDUSE}"]["type"="multipolygon"]${around};`,
    `way["leisure"~"^(park|garden|pitch|playground)$"]${around};`,
    `way["natural"~"^(water|wood|scrub|grassland|heath|wetland|beach|sand)$"]${around};`,
    `relation["natural"~"^(water|wood|scrub|grassland|wetland)$"]["type"="multipolygon"]${around};`,
    `way["amenity"="parking"]${around};`,
  ]
  return `[out:json][timeout:${timeoutS}];\n(\n  ${parts.join('\n  ')}\n);\nout body geom qt;`
}

// ---------------------------------------------------------------------------------------------
// The answer, as Overpass documents it for `out body geom`
// ---------------------------------------------------------------------------------------------

export interface OsmLatLon { lat: number; lon: number }
export type OsmTags = Record<string, string>

export interface OsmNode { type: 'node'; id: number; lat: number; lon: number; tags?: OsmTags }
export interface OsmWay { type: 'way'; id: number; nodes?: number[]; geometry?: (OsmLatLon | null)[]; tags?: OsmTags }
export interface OsmMember { type: 'node' | 'way' | 'relation'; ref: number; role: string; geometry?: (OsmLatLon | null)[]; lat?: number; lon?: number }
export interface OsmRelation { type: 'relation'; id: number; members?: OsmMember[]; tags?: OsmTags }
export type OsmElement = OsmNode | OsmWay | OsmRelation

export interface OverpassJson {
  version?: number
  generator?: string
  osm3s?: { timestamp_osm_base?: string; copyright?: string }
  elements: OsmElement[]
  /** set when the server ran out of time or memory: the elements are then incomplete */
  remark?: string
}

export function isOverpassJson(v: unknown): v is OverpassJson {
  return typeof v === 'object' && v !== null && Array.isArray((v as OverpassJson).elements)
}

// ---------------------------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------------------------

/** Metres from a tag such as '7', '7.5 m', '7,5'. Feet and other units give null. */
export function parseMetres(v: string | undefined): number | null {
  if (!v) return null
  const m = /^\s*(-?\d+(?:[.,]\d+)?)\s*(m|meter|metres?)?\s*$/i.exec(v)
  if (!m) return null
  const n = Number(m[1].replace(',', '.'))
  return Number.isFinite(n) && n > 0 ? n : null
}

const parseCount = (v: string | undefined): number | null => {
  if (!v) return null
  const n = Number(v.replace(',', '.'))
  return Number.isFinite(n) && n >= 0 ? n : null
}

const STOREY_M = 2.9
const OUTBUILDINGS = new Set(['garage', 'garages', 'shed', 'carport', 'hut', 'barn', 'greenhouse', 'roof', 'boathouse', 'cabin', 'stable', 'sauna', 'kiosk', 'service', 'toilets'])
const HOUSES = new Set(['house', 'detached', 'semidetached_house', 'terrace', 'bungalow', 'villa', 'farm', 'static_caravan'])
const BLOCKS = new Set(['apartments', 'residential', 'dormitory', 'hotel', 'office', 'commercial', 'retail', 'industrial', 'warehouse', 'school', 'hospital', 'university', 'public', 'civic'])

export function buildingUse(tags: OsmTags, areaM2: number): MapBuilding['use'] {
  const b = tags.building ?? 'yes'
  if (OUTBUILDINGS.has(b)) return 'outbuilding'
  if (HOUSES.has(b)) return 'house'
  if (b === 'apartments' || b === 'residential') return areaM2 > 220 ? 'block' : 'house'
  if (BLOCKS.has(b)) return areaM2 > 220 ? 'block' : 'other'
  // building=yes, the commonest tag in Sweden: guess from the size
  if (areaM2 < 40) return 'outbuilding'
  if (areaM2 <= 260) return 'house'
  return 'other'
}

const ROOF_SHAPE: Record<string, MapRoofShape> = {
  gabled: 'gabled', 'half-hipped': 'hipped', hipped: 'hipped', pyramidal: 'hipped', gambrel: 'gabled', mansard: 'hipped',
  saltbox: 'gabled', flat: 'flat', skillion: 'shed', lean_to: 'shed',
}

/** Height to the top, roof hint and storeys of a building from its tags. */
export function buildingFacts(tags: OsmTags, use: MapBuilding['use'], footprint: P2[]): { height: SiteMeasure; levels?: number; roof: MapBuilding['roof'] } {
  const shapeTag = tags['roof:shape']
  const tagged = shapeTag ? ROOF_SHAPE[shapeTag] : undefined
  const shape: MapRoofShape = tagged ?? (use === 'house' || use === 'outbuilding' ? 'gabled' : 'flat')
  const roofHeight = parseMetres(tags['roof:height'])
  const rect = minAreaRect(footprint)
  let ridgeDeg: number | undefined
  if (rect && shape !== 'flat') {
    const along = tags['roof:orientation'] === 'across' ? rect.angleDeg + 90 : rect.angleDeg
    ridgeDeg = Number(normAngle180(along).toFixed(2))
    // roof:direction is the way the slope faces; the ridge runs across it
    const dir = parseCount(tags['roof:direction'])
    if (dir !== null && shape === 'shed') ridgeDeg = Number(normAngle180(-dir).toFixed(2))
  }
  const roof: MapBuilding['roof'] = {
    shape,
    status: tagged ? 'verified' : 'assumed',
    ...(ridgeDeg !== undefined ? { ridgeDeg } : {}),
    ...(roofHeight !== null ? { height: roofHeight } : {}),
  }

  const levelsTag = parseCount(tags['building:levels'])
  const roofLevels = parseCount(tags['roof:levels']) ?? 0
  const levels = levelsTag !== null ? levelsTag : undefined
  const stated = parseMetres(tags.height)
  let height: SiteMeasure
  if (stated !== null) height = { value: stated, status: 'verified', basis: 'stated' }
  else if (levelsTag !== null && levelsTag > 0) {
    const top = roofHeight ?? (shape === 'flat' ? 0.3 : roofLevels > 0 ? roofLevels * 2.4 : 1.5)
    height = { value: Number((levelsTag * STOREY_M + top).toFixed(2)), status: 'derived', basis: 'levels' }
  } else {
    const byUse = use === 'outbuilding' ? defaultValue('site.outbuilding.height') : use === 'block' ? 12 : use === 'other' ? 6 : defaultValue('site.building.height')
    height = { value: byUse, status: 'assumed', basis: 'class_default' }
  }
  return { height, ...(levels !== undefined ? { levels } : {}), roof }
}

/** Kerb to kerb, metres, when OSM gives neither width nor lanes. */
export const ROAD_WIDTH: Record<string, number> = {
  motorway: 11, trunk: 9, primary: 7, secondary: 7, tertiary: 6.5, unclassified: 5.5, residential: 5, living_street: 4.5,
  service: 3, track: 2.5, road: 5, busway: 3.5,
  motorway_link: 5, trunk_link: 5, primary_link: 5, secondary_link: 5, tertiary_link: 5,
  footway: 1.5, path: 1.5, pedestrian: 3, steps: 1.5, bridleway: 2, cycleway: 2.5,
}
const PATHS: Record<string, MapPath['kind']> = { footway: 'footway', pedestrian: 'footway', path: 'path', bridleway: 'path', cycleway: 'cycleway', steps: 'steps' }
const SKIPPED_HIGHWAYS = new Set(['proposed', 'construction', 'platform', 'bus_stop', 'elevator', 'corridor', 'abandoned', 'disused', 'raceway', 'escape', 'via_ferrata'])

export function surfaceOf(tag: string | undefined): MapSurface {
  if (!tag) return 'unknown'
  if (/^(asphalt|concrete|chipseal|tartan)$/.test(tag)) return 'asphalt'
  if (/^(paving_stones|sett|cobblestone|unhewn_cobblestone|concrete:plates|concrete:lanes|bricks|paved|metal|wood)$/.test(tag)) return 'paving'
  if (/^(gravel|fine_gravel|compacted|dirt|earth|ground|unpaved|grass|pebblestone|mud|sand|woodchips|rock|grass_paver)$/.test(tag)) return 'gravel'
  return 'unknown'
}

export function wayWidth(tags: OsmTags, cls: string): SiteMeasure {
  const w = parseMetres(tags.width) ?? parseMetres(tags.est_width)
  if (w !== null) return { value: w, status: tags.width ? 'verified' : 'derived', basis: 'stated' }
  const lanes = parseCount(tags.lanes)
  if (lanes !== null && lanes > 0) return { value: lanes * 3, status: 'derived', basis: 'lanes' }
  return { value: ROAD_WIDTH[cls] ?? 4, status: 'assumed', basis: 'class_default' }
}

/** Land cover from the tags of a closed way or a multipolygon, or null when it is not drawn. */
export function areaKind(tags: OsmTags): MapArea['kind'] | null {
  const n = tags.natural, l = tags.landuse, le = tags.leisure
  if (n === 'water' || l === 'reservoir' || l === 'basin' || tags.waterway === 'riverbank') return 'water'
  if (n === 'wood' || l === 'forest') return 'forest'
  if (n === 'scrub' || n === 'grassland' || n === 'heath' || n === 'wetland' || l === 'meadow' || l === 'farmland' || l === 'orchard' || l === 'vineyard') return 'meadow'
  if (n === 'beach' || n === 'sand') return 'sand'
  if (l === 'grass' || l === 'village_green' || l === 'recreation_ground' || l === 'cemetery' || le === 'park' || le === 'pitch' || le === 'playground') return 'grass'
  if (le === 'garden' || l === 'allotments' || l === 'plant_nursery') return 'garden'
  if (tags.amenity === 'parking' || l === 'garages' || tags.highway === 'pedestrian') return 'paved'
  if (l === 'quarry' || l === 'construction' || l === 'brownfield') return 'gravel'
  // residential, commercial, industrial and the like cover whole quarters: nothing to draw
  return null
}

const BARRIERS: Record<string, MapBarrier['kind']> = { hedge: 'hedge', fence: 'fence', wall: 'wall', retaining_wall: 'wall', city_wall: 'wall' }

// ---------------------------------------------------------------------------------------------
// The parser
// ---------------------------------------------------------------------------------------------

export interface FromOsmOptions {
  /** where local [0, 0] is: normally the geocoded address */
  anchor: LatLon
  /** the radius the query asked for; features are clipped to a square a little larger than it */
  radiusM?: number
  fetchedAt?: ISOTime
}

const r3 = (n: number) => Math.round(n * 1000) / 1000

export function fromOsm(json: OverpassJson, options: FromOsmOptions): SiteMap {
  const anchor = { lat: options.anchor.lat, lon: options.anchor.lon }
  const radiusM = options.radiusM ?? DEFAULT_RADIUS_M
  const reach = radiusM + 30
  const box: Box = [-reach, -reach, reach, reach]
  const toLocal = (g: OsmLatLon): P2 => { const p = geoToEnu(anchor, g); return [r3(p[0]), r3(p[1])] }
  const line = (geometry: (OsmLatLon | null)[] | undefined): P2[] => (geometry ?? []).filter((g): g is OsmLatLon => !!g && Number.isFinite(g.lat) && Number.isFinite(g.lon)).map(toLocal)
  const prov = (ref: string, status: SiteProv['status'] = 'verified', note?: string): SiteProv => ({ source: 'osm', status, ref, ...(note ? { note } : {}) })

  const buildings: MapBuilding[] = []
  const roads: MapRoad[] = []
  const paths: MapPath[] = []
  const areas: MapArea[] = []
  const trees: MapTree[] = []
  const barriers: MapBarrier[] = []
  const seen = new Set<string>()

  /** A closed outline clipped to the map, or null when nothing of it is left. */
  const ring = (points: P2[]): P2[] | null => {
    const open = openRing(points)
    if (open.length < 3) return null
    const clipped = openRing(clipPolygonToBox(open, box))
    return clipped.length >= 3 && polygonArea(clipped) > 0.5 ? clipped : null
  }

  const addBuilding = (id: string, ref: string, tags: OsmTags, outer: P2[], holes: P2[][]) => {
    if (tags['building'] === 'no' || tags['building:part']) return
    const polygon = ring(outer)
    if (!polygon) return
    const area = polygonArea(polygon)
    const use = buildingUse(tags, area)
    const facts = buildingFacts(tags, use, polygon)
    const inner = holes.map(h => ring(h)).filter((h): h is P2[] => !!h)
    buildings.push({ id, polygon, ...(inner.length ? { holes: inner } : {}), use, ...facts, prov: prov(ref) })
  }

  const addArea = (id: string, ref: string, kind: MapArea['kind'], outer: P2[], holes: P2[][]) => {
    const polygon = ring(outer)
    if (!polygon) return
    const inner = holes.map(h => ring(h)).filter((h): h is P2[] => !!h)
    areas.push({ id, kind, polygon, ...(inner.length ? { holes: inner } : {}), prov: prov(ref) })
  }

  for (const el of json.elements ?? []) {
    const key = `${el.type}/${el.id}`
    if (seen.has(key)) continue
    seen.add(key)
    const tags = el.tags ?? {}

    if (el.type === 'node') {
      if (tags.natural !== 'tree') continue
      const at = toLocal(el)
      if (at[0] < box[0] || at[0] > box[2] || at[1] < box[1] || at[1] > box[3]) continue
      trees.push(treeOf(`osm:${key}`, key, tags, at, prov))
      continue
    }

    if (el.type === 'way') {
      const pts = line(el.geometry)
      if (pts.length < 2) continue
      const ids = el.nodes ?? []
      const closed = ids.length > 3 ? ids[0] === ids[ids.length - 1] : pts.length > 3 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]
      const id = `osm:${key}`

      if (tags.building) {
        if (closed) addBuilding(id, key, tags, pts, [])
        continue
      }
      if (tags.highway && !(tags.area === 'yes' && closed)) {
        const cls = tags.highway
        if (SKIPPED_HIGHWAYS.has(cls) || tags.indoor === 'yes' || tags.tunnel === 'yes' || tags.tunnel === 'building_passage') continue
        const pieces = clipPolylineToBox(pts, box)
        pieces.forEach((centreline, i) => {
          const pid = pieces.length > 1 ? `${id}#${i}` : id
          const width = wayWidth(tags, cls)
          const surface = surfaceOf(tags.surface)
          if (PATHS[cls] || (cls === 'track' && tags.motor_vehicle === 'no')) {
            const kind = PATHS[cls] ?? 'path'
            paths.push({ id: pid, kind, ...(tags.name ? { name: tags.name } : {}), centreline, width, surface, prov: prov(key) })
          } else {
            const kind: MapRoad['kind'] = cls === 'service' && (tags.service === 'driveway' || tags.service === 'parking_aisle') ? 'driveway' : 'street'
            roads.push({ id: pid, kind, ...(tags.name ? { name: tags.name } : {}), centreline, width, surface: surface === 'unknown' && cls === 'track' ? 'gravel' : surface, prov: prov(key) })
          }
        })
        continue
      }
      if (tags.natural === 'tree_row') {
        // a row of trees is mapped as a line: the trees stand along it, about 6 m apart
        for (const piece of clipPolylineToBox(pts, box)) {
          for (const at of pointsAlong(piece, 6)) {
            const t = treeOf(`${id}#${trees.length}`, key, tags, [r3(at[0]), r3(at[1])], prov)
            trees.push({ ...t, prov: prov(key, 'assumed', 'placed along a tree row') })
          }
        }
        continue
      }
      if (tags.barrier && BARRIERS[tags.barrier]) {
        const kind = BARRIERS[tags.barrier]
        const pieces = clipPolylineToBox(closed ? [...pts.slice(0, -1), pts[0]] : pts, box)
        pieces.forEach((l, i) => barriers.push(barrierOf(pieces.length > 1 ? `${id}#${i}` : id, key, kind, tags, l, prov)))
        continue
      }
      if (closed) {
        const kind = areaKind(tags)
        if (kind) addArea(id, key, kind, pts, [])
      }
      continue
    }

    // relations: multipolygons only
    if (el.type === 'relation') {
      const isBuilding = !!tags.building
      const kind = isBuilding ? null : areaKind(tags)
      if (!isBuilding && !kind) continue
      const members = (el.members ?? []).filter(m => m.type === 'way' && m.geometry && m.geometry.length >= 2)
      const pieces = (role: (r: string) => boolean) => members.filter(m => role(m.role)).map(m => line(m.geometry))
      const same = (a: P2, b: P2) => Math.abs(a[0] - b[0]) < 0.01 && Math.abs(a[1] - b[1]) < 0.01
      const outers = joinRings(pieces(r => r === 'outer' || r === ''), same)
      const inners = joinRings(pieces(r => r === 'inner'), same)
      outers.forEach((outer, i) => {
        const holes = inners.filter(h => insideRing(h[0], outer))
        const id = outers.length > 1 ? `osm:${key}#${i}` : `osm:${key}`
        if (isBuilding) addBuilding(id, key, tags, outer, holes)
        else addArea(id, key, kind!, outer, holes)
      })
    }
  }

  return {
    version: SITE_MAP_VERSION,
    frame: { unit: 'm', axes: 'x_right_y_up_z_up', anchor, northDeg: 0 },
    radiusM,
    ...(options.fetchedAt ? { fetchedAt: options.fetchedAt } : {}),
    ground: { kind: 'grass' },
    plot: null,
    buildings,
    roads,
    paths,
    areas,
    trees,
    barriers,
    attribution: [{ ...OSM_ATTRIBUTION }],
  }
}

function insideRing(p: P2, poly: P2[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j]
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside
  }
  return inside
}

function treeOf(id: string, ref: string, tags: OsmTags, at: P2, prov: (ref: string, status?: SiteProv['status'], note?: string) => SiteProv): MapTree {
  const h = parseMetres(tags.height)
  const crown = parseMetres(tags.diameter_crown)
  const leaf = tags.leaf_type
  return {
    id,
    at,
    form: leaf === 'needleleaved' ? 'conifer' : leaf === 'broadleaved' ? 'broadleaf' : 'unknown',
    height: h !== null ? { value: h, status: 'verified', basis: 'stated' } : { value: defaultValue('site.tree.height'), status: 'assumed', basis: 'class_default' },
    crownDiameter: crown ?? defaultValue('site.tree.crownDiameter'),
    prov: prov(ref),
  }
}

function barrierOf(id: string, ref: string, kind: MapBarrier['kind'], tags: OsmTags, line: P2[], prov: (ref: string) => SiteProv): MapBarrier {
  const h = parseMetres(tags.height)
  const fallback = kind === 'hedge' ? defaultValue('site.hedge.height') : kind === 'fence' ? defaultValue('site.fence.height') : defaultValue('site.wall.height')
  return {
    id,
    kind,
    line,
    height: h !== null ? { value: h, status: 'verified', basis: 'stated' } : { value: fallback, status: 'assumed', basis: 'class_default' },
    ...(kind === 'hedge' ? { width: parseMetres(tags.width) ?? defaultValue('site.hedge.width') } : kind === 'wall' ? { width: 0.2 } : {}),
    prov: prov(ref),
  }
}
