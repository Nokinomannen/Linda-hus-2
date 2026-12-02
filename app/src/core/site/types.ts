// SiteModel: the surroundings of a home as a map source describes them, in one neutral shape.
//
// Three kinds of source fill it, and the rest of the app cannot tell them apart:
//
//   OpenStreetMap         fromOsm.ts: footprints, street centrelines, land use; most heights assumed
//   a kommun map          a nybyggnadskarta or situationsplan read from an uploaded document:
//                         plot boundary, restrictions, spot heights, kerb lines
//   nothing               emptySiteModel(): an apartment, or nobody gave an address
//
// This is NOT what a project stores as its site. A project keeps `model.site`, the `SiteModel`
// of core/model: the confirmed site with the house placed on it, which is what 3D draws.
// The map in this file is the raw material: fetched or read, cached as a file of kind 'site'
// in the ProjectStore (key 'site/<source>.json'), shown in the placement step, and turned into
// `model.site` by `toProjectSite` in toProject.ts once the customer has put the house on it.
// Where both types are needed in one file, import this one under its other name, `SiteMap`.
//
// The frame: local metres, right-handed, z up, like every other frame in the app. [0, 0] is the
// anchor. With map data converted by geo.ts, +x is east and +y is true north (`northDeg` 0).
// A map read from a drawing keeps the drawing's own axes and says where north is.
//
// Rules for whoever fills it:
//   - Every value that was not stated by the source says so: `status: 'assumed'` on a height
//     from a building type, a road width from its class, a tree height. Never invent a feature
//     (no trees where the source has none).
//   - Ids are stable for the same feature of the same source ('osm:way/123'), so a refresh can
//     keep the customer's edits. Never parse one.
//   - No cadastral references (fastighetsbeteckning), owner names or house numbers. Street names
//     are public and allowed.
//   - `attribution` lists every credit the sources require. The app shows them wherever the map
//     or anything built from it is on screen.
import type { GeoPosition, ISOTime, P2 } from '../model'

export const SITE_MAP_VERSION = 1

// ---------------------------------------------------------------------------------------------
// Provenance, lighter than the model's: one source and how far the value can be trusted
// ---------------------------------------------------------------------------------------------

/**
 * osm           OpenStreetMap through Overpass
 * kommun        a nybyggnadskarta or other map from the municipality
 * lantmateriet  Lantmäteriet open data
 * document      read from an uploaded drawing (situationsplan)
 * user          drawn or corrected by the customer
 * default       made up by the app to have something to show (a ground plate)
 */
export type SiteSource = 'osm' | 'kommun' | 'lantmateriet' | 'document' | 'user' | 'default' | (string & {})

/**
 * verified  stated by the source: a mapped footprint, a height tag, a surveyed boundary
 * derived   computed from stated values: levels times storey height, width from lane count
 * assumed   a default of ours: height by building type, road width by class
 */
export type SiteStatus = 'verified' | 'derived' | 'assumed'

export interface SiteProv {
  source: SiteSource
  /** of the feature's existence and outline */
  status: SiteStatus
  /** the source's own reference: 'way/123456' */
  ref?: string
  note?: string
}

/** A number with its own provenance, because a mapped building rarely has a mapped height. */
export interface SiteMeasure {
  /** metres */
  value: number
  status: SiteStatus
  /**
   * stated         the source gives the number (a tag, a printed dimension)
   * levels         from a number of storeys
   * lanes          from a number of lanes
   * class_default  from the kind of thing it is (a garage, a residential street)
   * measured       measured in a drawing or a height model
   * user           typed by the customer
   */
  basis: 'stated' | 'levels' | 'lanes' | 'class_default' | 'measured' | 'user'
}

// ---------------------------------------------------------------------------------------------
// The frame and the anchor
// ---------------------------------------------------------------------------------------------

export interface SiteMapFrame {
  unit: 'm'
  /** +x right, +y up on the map, +z up */
  axes: 'x_right_y_up_z_up'
  /**
   * Where local [0, 0] is on Earth (WGS 84). null: the map is not placed on Earth, which
   * happens for a drawing read without an address; sun and map refresh then have nothing to go on.
   */
  anchor: GeoPosition | null
  /**
   * True (geographic) north, degrees clockwise from +y. 0 for data converted from latitude and
   * longitude with geo.ts. The same convention as SiteFrame.northDeg in core/model.
   */
  northDeg: number
  /**
   * Grid north of the projection the source was drawn in (SWEREF 99 TM, a municipal grid),
   * degrees clockwise from +y. Present for data that came as grid coordinates or from a drawing
   * with a grid; it differs from northDeg by the meridian convergence, which is several degrees
   * in parts of Sweden (geo.ts: gridConvergenceDeg). Absent for latitude and longitude data.
   */
  gridNorthDeg?: number
  /** the projection behind gridNorthDeg: 'EPSG:3006' */
  grid?: string
}

// ---------------------------------------------------------------------------------------------
// Features
// ---------------------------------------------------------------------------------------------

/** The home's own plot. */
export interface MapPlot {
  /** outer boundary, no repeated closing point, any winding */
  polygon: P2[]
  /** as the source states it; otherwise compute it from the polygon */
  areaM2?: number
  prov: SiteProv
}

export type MapRoofShape = 'gabled' | 'hipped' | 'flat' | 'shed' | 'unknown'

export interface MapBuilding {
  id: string
  /** footprint: outer ring, no repeated closing point, any winding */
  polygon: P2[]
  /** courtyards */
  holes?: P2[][]
  /** block: flats or anything larger than a villa */
  use: 'house' | 'outbuilding' | 'block' | 'other'
  /** to the highest point, above the ground at the building */
  height: SiteMeasure
  /** storeys above ground, when the source says */
  levels?: number
  /** a hint for the renderer, not a roof model */
  roof: {
    shape: MapRoofShape
    status: SiteStatus
    /** direction of the ridge, degrees counter-clockwise from +x, 0 <= ridgeDeg < 180 (as RoofBody.ridgeDeg) */
    ridgeDeg?: number
    /** eave to ridge, metres */
    height?: number
  }
  /**
   * The customer's own home as the source shows it. Used to place the model (its outline is the
   * snap target in the placement step) and never drawn as a neighbour.
   */
  subject?: boolean
  /** not drawn: the customer removed it, or it stands where the new house goes */
  hidden?: boolean
  prov: SiteProv
}

export type MapSurface = 'asphalt' | 'gravel' | 'paving' | 'unknown'

/** A carriageway, as a centreline with a width. */
export interface MapRoad {
  id: string
  kind: 'street' | 'driveway'
  name?: string
  /** at least two points */
  centreline: P2[]
  /** kerb to kerb */
  width: SiteMeasure
  surface: MapSurface
  /**
   * The paved surface itself, when the source has it as an area (a kommun map draws kerbs, not
   * centrelines). The renderer draws this instead of widening the centreline.
   */
  polygon?: P2[]
  prov: SiteProv
}

/** Somewhere to walk or cycle. Same shape as a road, kept apart because it is drawn and lit differently. */
export interface MapPath {
  id: string
  kind: 'footway' | 'cycleway' | 'path' | 'steps'
  name?: string
  centreline: P2[]
  width: SiteMeasure
  surface: MapSurface
  polygon?: P2[]
  prov: SiteProv
}

export interface MapArea {
  id: string
  /** paved: a square, a parking lot, a yard. garden: private green around other houses. */
  kind: 'grass' | 'meadow' | 'forest' | 'water' | 'paved' | 'gravel' | 'sand' | 'garden' | 'other'
  polygon: P2[]
  holes?: P2[][]
  prov: SiteProv
}

export interface MapTree {
  id: string
  at: P2
  form: 'broadleaf' | 'conifer' | 'unknown'
  height: SiteMeasure
  crownDiameter?: number
  prov: SiteProv
}

/** Hedges, fences and walls: a line with a height. */
export interface MapBarrier {
  id: string
  kind: 'hedge' | 'fence' | 'wall'
  /** at least two points; repeat the first point at the end for a closed run */
  line: P2[]
  height: SiteMeasure
  /** thickness, for hedges and walls */
  width?: number
  prov: SiteProv
}

/** A plot boundary other than the home's own: a line between neighbours. */
export interface MapBoundary {
  id: string
  line: P2[]
  prov: SiteProv
}

/** A rule on the land, from a kommun map or a detaljplan. Map data from OpenStreetMap never has these. */
export interface MapRestriction {
  id: string
  /** no_build: land that may not be built on (prickmark). setback: a required distance to the boundary. */
  kind: 'no_build' | 'buildable' | 'setback' | 'easement'
  polygon: P2[]
  /** the rule in words */
  rule?: string
  /** on the home's own plot */
  own?: boolean
  prov: SiteProv
}

/** Ground heights. Flat ground is the default and needs no terrain at all. */
export interface MapTerrain {
  /** what z is measured from: 'local' is the ground at the anchor; otherwise a height system, 'RH 2000' */
  datum: 'local' | (string & {})
  /** scattered heights: spot levels from a map, points along contour lines */
  samples: { at: P2; z: number }[]
  /** a regular grid, when the source is a height model: z[ix + iy * nx], from `origin` towards +x and +y */
  grid?: { origin: P2; step: number; nx: number; ny: number; z: number[] }
  prov: SiteProv
}

/** A credit that must be on screen while the map, or anything made from it, is shown. */
export interface MapAttribution {
  /** as it must be written: '© OpenStreetMap contributors' */
  text: string
  /** where the text should link */
  url?: string
  source: SiteSource
  /** 'ODbL 1.0' */
  license?: string
}

// ---------------------------------------------------------------------------------------------
// The map
// ---------------------------------------------------------------------------------------------

export interface SiteMap {
  version: typeof SITE_MAP_VERSION
  frame: SiteMapFrame
  /** how far from the anchor the source was asked, metres; absent for a drawing */
  radiusM?: number
  fetchedAt?: ISOTime
  /**
   * What the home stands on where nothing else is drawn. 'none' for an apartment: no ground
   * at all. The renderer sizes the plate itself.
   */
  ground: { kind: 'grass' | 'paved' | 'none' }
  /** null: the boundary is not known */
  plot: MapPlot | null
  buildings: MapBuilding[]
  roads: MapRoad[]
  paths: MapPath[]
  areas: MapArea[]
  trees: MapTree[]
  barriers: MapBarrier[]
  boundaries?: MapBoundary[]
  restrictions?: MapRestriction[]
  terrain?: MapTerrain
  /** every credit the sources require; empty only when nothing came from outside */
  attribution: MapAttribution[]
}

/** The name the lanes' briefs use. `SiteMap` is the same type, for files that also import the project's SiteModel from core/model. */
export type SiteModel = SiteMap

/** Nothing around the home: an apartment (`ground` 'none') or no address given ('grass'). */
export function emptySiteModel(options: { anchor?: GeoPosition | null; ground?: SiteMap['ground']['kind'] } = {}): SiteMap {
  return {
    version: SITE_MAP_VERSION,
    frame: { unit: 'm', axes: 'x_right_y_up_z_up', anchor: options.anchor ?? null, northDeg: 0 },
    ground: { kind: options.ground ?? 'grass' },
    plot: null,
    buildings: [],
    roads: [],
    paths: [],
    areas: [],
    trees: [],
    barriers: [],
    attribution: [],
  }
}

/**
 * Whether a value read back from storage is a SiteMap of this version. A shallow check of the
 * parts every reader relies on; it does not walk the features.
 */
export function isSiteMap(value: unknown): value is SiteMap {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Partial<SiteMap>
  const lists: (keyof SiteMap)[] = ['buildings', 'roads', 'paths', 'areas', 'trees', 'barriers', 'attribution']
  return (
    v.version === SITE_MAP_VERSION &&
    typeof v.frame === 'object' && v.frame !== null && v.frame.unit === 'm' && typeof v.frame.northDeg === 'number' &&
    typeof v.ground === 'object' && v.ground !== null &&
    (v.plot === null || (typeof v.plot === 'object' && Array.isArray(v.plot.polygon))) &&
    lists.every(key => Array.isArray(v[key]))
  )
}
