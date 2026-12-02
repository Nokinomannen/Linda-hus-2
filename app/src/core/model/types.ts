// HouseProject, schema version 1: the one data contract of the product.
//
// Everything is plain JSON: no classes, no functions, no Dates, no undefined-as-meaning.
// Units are metres and degrees. Both frames are right-handed with z up; see README.md.
//
// Three layers, kept apart:
//   analysis  what the pipeline (code and AI) read out of the documents. Never edited afterwards.
//   model     the confirmed and corrected house. The only thing 3D reads.
//   design    furniture, colours, garden, named ideas. Refers to model elements by id and
//             never writes to the model.

export const SCHEMA_VERSION = 1

/** Opaque and stable. Never derived from an array position or a name. See ids.ts. */
export type Id = string
export type P2 = [x: number, y: number]
export type P3 = [x: number, y: number, z: number]
/** [x0, y0, x1, y1] with x0 <= x1 and y0 <= y1 */
export type Box = [x0: number, y0: number, x1: number, y1: number]
/** '2026-11-09T21:04:00Z' */
export type ISOTime = string

// ---------------------------------------------------------------------------------------------
// Provenance: where a value comes from and how far it can be trusted
// ---------------------------------------------------------------------------------------------

/**
 * verified  stated in or measured from a document, or from trusted external data
 * ai_draft  the pipeline's reading, not yet looked at by a person
 * assumed   a default or a guess (see defaults.ts)
 * user      entered or corrected by the customer
 */
export type Status = 'verified' | 'ai_draft' | 'assumed' | 'user'

export type Source =
  /** page is 1-based; region is in the page's own units (pt or px) */
  | { kind: 'document'; documentId: Id; page: number; viewId?: Id; region?: Box; ref?: string }
  | { kind: 'ai'; runId?: Id; model?: string }
  | { kind: 'user'; userId?: Id; at?: ISOTime }
  /** rule is a key of DEFAULTS in defaults.ts, e.g. 'door.head' */
  | { kind: 'default'; rule: string }
  /** map data and the like, which is neither a document, the AI, the user nor a default */
  | { kind: 'external'; provider: 'osm' | 'google' | 'lantmateriet' | (string & {}); ref?: string; fetchedAt?: ISOTime }

export interface FieldProvenance {
  source: Source
  status: Status
  /** 0..1. verified and user are normally 1; a default is at most 0.5 */
  confidence: number
  /** how a document value was obtained */
  basis?: 'printed' | 'measured' | 'inferred'
  note?: string
}

export interface Provenance extends FieldProvenance {
  /**
   * Overrides for single fields of the element, keyed by field name ('height', 'head',
   * 'pose.elevation'). A field without an entry has the element's own provenance.
   */
  fields?: Record<string, FieldProvenance>
}

/** Base of everything that has an identity in the model. */
export interface ModelElement {
  id: Id
  prov: Provenance
  /** ids this element took over after a split or a merge */
  replaces?: Id[]
  /** free markers, e.g. 'not_drawn' for something decided but not in the drawings, 'host_only' on a wall */
  tags?: string[]
}

// ---------------------------------------------------------------------------------------------
// Project
// ---------------------------------------------------------------------------------------------

export interface HouseProject {
  /** read by migrate.ts before anything else is trusted */
  schemaVersion: number
  meta: ProjectMeta
  documents: DocumentFile[]
  /** immutable pipeline drafts, newest last */
  analysis: AnalysisRun[]
  /** null until a draft has been accepted */
  model: ConfirmedModel | null
  design: Design
  /** optional extras outside the core, keyed by module name (e.g. 'byggprojekt'). The core never reads them. */
  modules?: Record<string, unknown>
}

export type Audience = 'maklare' | 'privat' | 'byggbolag'

export interface ProjectMeta {
  id: Id
  name: string
  audience: Audience
  createdAt: ISOTime
  updatedAt: ISOTime
  /** BCP 47, 'sv-SE' */
  locale: string
  ownerId?: Id | null
  /** decides defaults: an apartment has no site, no roof and no plinth */
  dwelling?: 'house' | 'apartment' | 'other'
  address?: Address
  /** where the home is on Earth, for sun and map data */
  geo?: GeoPosition
  features: FeatureFlags
  share: ShareSettings
}

export interface Address {
  /** as the customer typed it */
  text: string
  postalCode?: string
  city?: string
  /** ISO 3166-1 alpha-2, 'SE' */
  country?: string
  /** cadastral reference (fastighetsbeteckning), when the customer gave one */
  parcelRef?: string
}

export interface GeoPosition {
  /** WGS 84, degrees */
  lat: number
  lon: number
  source?: 'geocoded' | 'user' | 'document'
  accuracyM?: number
}

/** Known flags are listed; any other key is allowed so a feature can be trialled without a schema bump. */
export interface FeatureFlags {
  /** show surroundings from map data */
  surroundings?: boolean
  /** the optional build-project module */
  byggprojekt?: boolean
  /** "möblera åt mig" */
  autoFurnish?: boolean
  [flag: string]: boolean | undefined
}

export interface ShareSettings {
  enabled: boolean
  /** the id in the share URL; null until first shared */
  shareId: Id | null
  mode: 'view' | 'edit'
  /** the idea a visitor sees first; null: the active one */
  ideaId?: Id | null
  expiresAt?: ISOTime | null
}

// ---------------------------------------------------------------------------------------------
// Documents: what the customer uploaded
// ---------------------------------------------------------------------------------------------

export type DocumentKind = 'floor_plan' | 'facade' | 'section' | 'site_plan' | 'photo' | 'other'

export interface DocumentFile {
  id: Id
  fileName: string
  mime: string
  bytes: number
  sha256?: string
  /** where the bytes are; meaning belongs to the storage driver */
  storageKey: string
  uploadedAt: ISOTime
  /** null until the classifier has run */
  detected: { kind: DocumentKind; confidence: number; title?: string } | null
  /** the customer's own choice, which wins over the detection */
  declaredKind?: DocumentKind
  /** a newer upload replaces this one */
  supersededBy?: Id
  pages: DocPage[]
}

/** Page coordinates have their origin in the top left corner, x to the right and y down, as pdf.js viewports and images do. */
export interface DocPage {
  /** 1-based */
  index: number
  /** page size in its own units */
  width: number
  height: number
  /** pt for PDF pages (1/72 inch), px for images */
  unit: 'pt' | 'px'
  content: 'vector' | 'raster' | 'mixed'
  /** One entry per drawing on the page. An ordinary upload has one view that covers the page. */
  views: SheetView[]
}

export type ViewKind = 'plan' | 'facade' | 'section' | 'site' | 'legend' | 'other'
export type Compass = 'north' | 'east' | 'south' | 'west'

/** One drawing on a page: the plan of one level, one facade, a section, a site map. */
export interface SheetView {
  id: Id
  kind: ViewKind
  /** plans: the level this view shows */
  levelId?: Id
  /** facades: the side of the house that is seen */
  facing?: Compass
  /** in page units */
  bbox: Box
  /** null until a scale has been found or given */
  scale: ScaleCalibration | null
  /** which frame toFrame maps into */
  frame: 'house' | 'site'
  /**
   * Affine map from page units to metres in `frame`: x = a*px + c*py + e, y = b*px + d*py + f.
   * Absent until the view has been placed.
   */
  toFrame?: Affine
}

export type Affine = [a: number, b: number, c: number, d: number, e: number, f: number]

export type ScaleMethod = 'printed_scale' | 'dimension_text' | 'door_width' | 'known_area' | 'user_two_points' | 'assumed'

export interface ScaleCalibration {
  /** page units (pt or px, see DocPage.unit) per metre in reality */
  unitsPerMetre: number
  /** how it was established */
  method: ScaleMethod
  /** 100 for a drawing at 1:100, when a paper scale is known */
  paperRatio?: number
  /** 0..1 */
  confidence: number
  /** who confirmed it and when; null while it is only the pipeline's estimate */
  confirmed: { by: 'user' | 'system'; userId?: Id; at: ISOTime } | null
  /** every comparison that was made, for the scale check step */
  checks: ScaleCheck[]
}

export interface ScaleCheck {
  method: ScaleMethod
  /** what the document or the user says the distance is */
  expectedM: number
  /** what the current scale makes of it */
  measuredM: number
  note?: string
}

// ---------------------------------------------------------------------------------------------
// The house, in the house frame
// ---------------------------------------------------------------------------------------------

export interface HouseFrame {
  unit: 'm'
  /** +x to the right on the plan sheet, +y up the plan sheet, +z up */
  axes: 'x_right_y_up_z_up'
  /**
   * What [0, 0] is. 'footprint_min_corner': the min corner of the bounding box of the entry
   * level's outline when the house was first analysed. Fixed from then on, so later corrections
   * never move furniture or ideas.
   */
  origin: 'footprint_min_corner' | 'custom'
  originNote?: string
  /**
   * What z = 0 is. 'ground_at_facade' for a house, 'entry_floor' for an apartment (the finished
   * floor of the entry level).
   */
  zero: 'ground_at_facade' | 'entry_floor'
  /**
   * Compass north, degrees clockwise from +y. Used when there is no site; with a site the site
   * frame and the placement decide (geometry.ts houseNorthDeg). null: unknown, treat as 0 and
   * say that it is assumed.
   */
  northDeg: number | null
}

export interface HouseModel {
  frame: HouseFrame
  /** outer face of the exterior walls at the entry level, either winding (geometry.ts ccw); null when not known */
  footprint: Outline | null
  /** 1 to 4, sorted by elevation, lowest first */
  levels: Level[]
  stairs: Stair[]
  /** empty: no roof (an apartment). Every level then has its flat ceiling. */
  roofBodies: RoofBody[]
  skylights: Skylight[]
  exterior: Exterior
}

export interface Outline extends ModelElement {
  polygon: P2[]
}

export interface Level extends ModelElement {
  /** display name, e.g. 'Entréplan' */
  name: string
  kind: 'basement' | 'storey' | 'attic'
  /** finished floor, z in the house frame */
  elevation: number
  /** flat ceiling above the finished floor. Under a roof body the real ceiling is the lower of this and the roof (roof.ts). */
  ceilingHeight: number
  /** thickness of the floor structure under this level's finished floor */
  slabThickness: number
  /** outer face of the exterior walls on this level, when it differs from the footprint */
  outline?: P2[]
  /**
   * A lining under the roof on this level: knee walls and insulated slopes built in front of the
   * roof. The sloping ceiling of this level lies `thickness` metres (measured straight down) under
   * the outer surface of roof body `bodyId`, in place of that body's own `thickness`, and rises to
   * the level's flat ceiling. The other roof bodies keep their ceilings and cut niches into the
   * lining (a dormer); over a stair's hole it is left out. Absent: the roof's own ceiling.
   */
  roofLining?: { bodyId: string; thickness: number }
  walls: Wall[]
  openings: Opening[]
  rooms: Room[]
  /** room boundaries where no wall stands */
  dividers: Divider[]
  columns: Column[]
  /** fixed fittings that belong to the building: kitchen, bathroom, stove, built-in wardrobes */
  fixtures: Fixture[]
}

/** party: wall to a neighbour (lägenhetsskiljande). knee: low wall under a sloping roof. */
export type WallKind = 'exterior' | 'interior' | 'knee' | 'party'

export interface Wall extends ModelElement {
  /** centre line. One wall per straight run: a wall is not split at doors or windows. */
  a: P2
  b: P2
  thickness: number
  kind: WallKind
  /** fixed height above the floor when lower than the ceiling */
  height?: number
  /** sloping top: [distance from a, height above the floor] */
  topProfile?: [s: number, h: number][]
  /**
   * Exterior and party walls: the finish of the outer face when it differs from the house-wide
   * `exterior.materials.facade`. Absent: the house-wide facade.
   */
  facade?: FacadeFinish
}

/**
 * The finish of one outer wall face. `surface` is a facade surface key (FACADE_SURFACES in
 * defaults.ts: 'facade-panel', 'render', 'render-scored', 'brick'); colour and surface each fall
 * back to the house-wide facade when absent.
 */
export interface FacadeFinish extends MaterialRef {
  /** corner bands (quoins, pilasters) up both outer corners of the face, in another material */
  quoins?: { width: number; color?: string; surface?: string }
  /**
   * render panels round every opening in the face: bands `width` wide up both sides from the sill
   * (from the floor for a door) and a band `above` metres high over the head (default `width`)
   */
  panels?: { width: number; above?: number; color?: string; surface?: string }
  /** a plinth band along the foot of the face, `height` above the ground floor's floor level */
  plinth?: { height: number; color?: string; surface?: string }
}

export type OpeningKind = 'door' | 'double_door' | 'sliding_door' | 'window' | 'glazed_wall' | 'opening'

/**
 * A hole in a wall. Always hosted: its place is the wall plus a distance along it, so an opening
 * lies on its wall by construction and follows the wall when the wall is corrected.
 */
export interface Opening extends ModelElement {
  kind: OpeningKind
  /** a wall on the same level */
  wallId: Id
  /** centre of the opening, metres from the wall's a along the centre line */
  offset: number
  width: number
  /** lower and upper edge above the level's finished floor */
  sill: number
  head: number
  /** hinge: the end of the opening nearer the wall's a or b. side: left or right of the direction a to b. */
  swing?: { hinge: 'a' | 'b'; side: 'left' | 'right'; drawnOpenDeg?: number }
  /** whether a door starts open in 3D; absent: by kind */
  defaultOpen?: boolean
  /** drawn as a possible later addition, not part of what is built */
  optional?: boolean
  panes?: number
  /** outer frame width when it differs from width */
  frameWidth?: number
  /** glass in a door leaf */
  glazing?: { type: 'strip' | 'full'; width?: number; height?: number; bottom?: number }
  /** non-rectangular outline in the wall plane: [distance from the wall's a, height above the floor] */
  outline?: [s: number, h: number][]
  /** catalogue key of a product look, e.g. a door model */
  style?: string
  /** outside shutters, folded back against the facade either side of the opening */
  shutters?: { style?: 'louvred' | 'panel'; color?: string }
  /** colour of the door leaves or window sashes when it differs from the house's door and frame colours */
  color?: string
}

export type RoomType =
  | 'kitchen' | 'living' | 'bedroom' | 'bathroom' | 'wc' | 'hall' | 'laundry'
  | 'storage' | 'closet' | 'office' | 'dining' | 'balcony' | 'garage' | 'other'

export interface Room extends ModelElement {
  /** display name as on the drawing or as the customer typed it: 'Sov 1', 'Kök' */
  name: string
  /** behaviour depends on this, never on the name */
  type: RoomType
  /** where the name is written */
  labelAt: P2
  /** inner faces of the walls. Absent for a zone of an open plan that only has a label. */
  polygon?: P2[]
  /** balcony, terrace, covered entrance: not part of the heated floor area */
  outdoor?: boolean
  /** area as a document states it. The measured area always comes from the polygon. */
  statedAreaM2?: number
  /** dimensions as a document states them, for display only: '3000 × 2500 mm' */
  statedDimensions?: string
  /** a ceiling that is neither the level's flat one nor the roof's: under a stair, a lowered part */
  ceiling?: CeilingMesh
}

/** vertices are [x, y, height above the level's finished floor]; triangles counter-clockwise seen from above */
export interface CeilingMesh {
  vertices: P3[]
  triangles: [number, number, number][]
}

/** A line that separates two rooms where there is no wall (open plan, a wide passage). Draws nothing in 3D. */
export interface Divider extends ModelElement {
  a: P2
  b: P2
}

export interface Column extends ModelElement {
  at: P2
  size: [w: number, d: number]
  shape?: 'rect' | 'round'
  /** z in the house frame; absent: from this level's floor to its ceiling */
  bottomZ?: number
  topZ?: number
}

/** at is the centre in plan, rotation is counter-clockwise seen from above, the front faces -y at rotation 0. */
export interface Pose {
  at: P2
  rotationDeg: number
  /** underside above the level's finished floor */
  elevation: number
}

export interface Fixture extends ModelElement {
  /** key into the furniture and fittings catalogue. v1 keeps the Swedish keys ('bänkskåp', 'wc'). */
  catalogId: string
  name?: string
  pose: Pose
  size: [w: number, d: number]
  height: number
  shape?: 'rect' | 'round'
  /** type-specific extras: shelves, light, ... */
  params?: Record<string, unknown>
}

export interface Stair extends ModelElement {
  fromLevelId: Id
  toLevelId: Id
  riserCount?: number
  /** the hole in the upper level's floor */
  well: P2[]
  geometry:
    /**
     * step tops are above the fromLevel's finished floor; post is the centre support of a U stair.
     * form 'spiral': the steps are wedges round the post, in order from the bottom, with open
     * risers; the post is drawn as a round pole and a balustrade follows the outer rim
     * (core/geometry/stairs.ts spiralStair makes the polygons).
     */
    | { kind: 'explicit'; steps: { polygon: P2[]; top: number }[]; post?: P2[]; form?: 'spiral' }
    | { kind: 'parametric'; shape: 'straight' | 'L' | 'U' | 'winder' | 'spiral'; width: number; walkLine: P2[] }
  /** railings round the well on the upper level */
  railings?: [P2, P2][]
}

export type RoofShape = 'gable' | 'hip' | 'shed' | 'flat' | 'mansard'

/**
 * One convex roof volume over a (near) rectangular outline. A simple house has one; an L-shaped
 * house has one per wing; a dormer is a small body of its own. roof.ts turns a body into planes
 * and answers "how high is the ceiling here".
 */
export interface RoofBody extends ModelElement {
  role: 'main' | 'dormer'
  shape: RoofShape
  /** plan outline at the facade line (outer wall faces), either winding */
  outline: P2[]
  /**
   * Direction of the ridge in plan, degrees counter-clockwise from +x, 0 <= ridgeDeg < 180.
   * shed: the direction of the high edge. flat: ignored.
   */
  ridgeDeg: number
  /** slope of the roof surfaces. mansard: the lower, steep part. flat: 0. */
  pitchDeg: number
  /** z in the house frame where the outer roof surface meets the facade plane */
  eaveHeight: number
  /** shed only: which side is the low one, seen along the ridge direction */
  lowSide?: 'left' | 'right'
  /** mansard only: z where the pitch breaks, and the pitch above it */
  breakHeight?: number
  upperPitchDeg?: number
  /** mansard and gable: true gives sloping ends too (a hipped mansard); default false */
  hippedEnds?: boolean
  overhang: { eave: number; gable: number }
  /** vertical distance from the outer roof surface to the inside ceiling surface */
  thickness: number
  /** z of a flat ceiling under the ridge (collar ties). Absent: the ceiling follows the slope to the ridge. */
  ceilingCapZ?: number
  /** z of the flat underside of the eaves */
  soffitZ?: number
  /**
   * how the eaves are finished underneath: 'boxed' (the default) a flat soffit and a fascia board in
   * the frame colour; 'rafters' open eaves, the boards under the tiles and the rafter ends showing,
   * every `spacing` metres (default 0.6), in `color`
   */
  eaves?: { style: 'boxed' | 'rafters'; color?: string; spacing?: number }
  /** dormer: z of the top of its front wall */
  wallTopZ?: number
  /** plan polygons where the roof is cut away (an inset balcony, a light well) */
  cutouts: P2[][]
}

/** A window in a roof surface. */
export interface Skylight extends ModelElement {
  /** the level it lights */
  levelId: Id
  roofBodyId?: Id
  /** centre in plan */
  at: P2
  /** along the ridge direction */
  width: number
  /** plan projection across the ridge direction */
  depth: number
  /** z in the house frame of the lower and upper edge, on the outer roof surface */
  bottomZ?: number
  topZ?: number
}

export type ExteriorPart = 'facade' | 'roof' | 'plinth' | 'frames' | 'door' | 'gutters' | 'flashing' | 'railing'

export interface Exterior {
  /** balconies, terraces, porches, entrance roofs */
  platforms: Platform[]
  /** outdoor flights of steps: from the ground up to a terrace, a porch or a door */
  steps?: OutdoorSteps[]
  chimneys: Chimney[]
  gutters?: Gutters
  lamps?: FacadeLamp[]
  /** as the documents show them; an idea overrides them with a SurfaceChoice */
  materials: Partial<Record<ExteriorPart, MaterialRef>>
  materialsProv?: Provenance
}

export interface Platform extends ModelElement {
  kind: 'balcony' | 'terrace' | 'porch' | 'canopy'
  levelId?: Id
  polygon: P2[]
  /** top of the deck, z in the house frame */
  floorZ: number
  slabThickness?: number
  /** style: 'slats' (default), 'glass' or 'bars' (thin steel bars with a bottom rail) */
  railing?: { height: number; bottom?: number; edges: [P2, P2][]; style?: string }
  /** the walking surface: 'deck-wood' (default for a balcony or terrace), 'tile-floor', 'paving', 'concrete' */
  deck?: MaterialRef
  /** the colour of the slab's edge and underside; default a dark grey */
  slab?: MaterialRef
}

/**
 * A straight flight of steps outdoors. `top` is the edge where the flight meets what it leads up to
 * (the edge of a terrace or a porch, a door sill); the flight runs down from it to the right of the
 * direction top[0] to top[1], square to the edge, as wide as the edge is long.
 */
export interface OutdoorSteps extends ModelElement {
  top: [P2, P2]
  /** z in the house frame of the surface the flight reaches */
  topZ: number
  /** z of the ground at its foot; absent: the ground at the facade (0, or the floor for a home whose zero is its floor) */
  bottomZ?: number
  /** depth of each tread; absent: 0.28 */
  going?: number
  /** number of risers; absent: as few as keep each at most 0.18 high */
  risers?: number
  /** 'concrete' (default), 'deck-wood', 'paving', 'tile-floor' */
  surface?: MaterialRef
  /** a handrail on posts along one or both sides, seen walking down the flight */
  railing?: { height: number; sides: ('left' | 'right')[] }
}

export interface Chimney extends ModelElement {
  at: P2
  size: [w: number, d: number]
  shape?: 'rect' | 'round'
  bottomZ: number
  topZ: number
  /** the stack's colour, and its surface ('brick', 'render'); absent: grey render (a round flue: dark steel) */
  color?: string
  surface?: string
}

export interface Gutters extends ModelElement {
  runs: { from: P2; to: P2; z: number }[]
  downpipes: { at: P2; topZ: number }[]
  diameter?: number
  /** the downpipes' own colour when it differs from the gutters' (exterior.materials.gutters) */
  downpipeColor?: string
}

export interface FacadeLamp extends ModelElement {
  /** absent when only the number of lamps is known */
  at?: P3
}

/**
 * color is '#rrggbb'; surface is a key in the surface catalogue ('parquet-oak'). For the exterior:
 * facade surfaces are listed in FACADE_SURFACES, roof surfaces in ROOF_SURFACES (defaults.ts).
 */
export interface MaterialRef {
  color?: string
  surface?: string
  note?: string
}

// ---------------------------------------------------------------------------------------------
// The site, in the site frame
// ---------------------------------------------------------------------------------------------

export interface SiteFrame {
  unit: 'm'
  /** +z up, right-handed, like the house frame */
  axes: 'x_right_y_up_z_up'
  origin: 'plot_sw_corner' | 'house_origin' | 'custom'
  originNote?: string
  /** compass north, degrees clockwise from +y */
  northDeg: number
  /** where the site origin is on Earth, so map data can be projected in */
  geo?: GeoPosition
}

/**
 * The one transform between the frames: rotate a house point counter-clockwise by rotationDeg
 * about the house origin, then add position. geometry.ts has houseToSite and siteToHouse.
 */
export interface Placement {
  /** site coordinates of the house origin */
  position: P2
  rotationDeg: number
  /** site z of the house's z = 0 */
  elevation: number
  prov: Provenance
  /** where the documents put the house, when the customer has moved it */
  asDrawn?: { position: P2; rotationDeg: number }
  /**
   * Later corrections of where the house stands, each moving the house together with its garden
   * by `by` (site metres) at model revision `rev`. Garden items of an idea made against an earlier
   * revision are in site coordinates, so core/storage reconcileIdea moves them the same way.
   */
  moves?: PlacementMove[]
}

export interface PlacementMove {
  /** the model revision the move came with */
  rev: number
  /** site metres */
  by: P2
  note?: string
}

export interface SiteModel {
  frame: SiteFrame
  placement: Placement
  plot: Plot | null
  restrictions: SiteRestriction[]
  /** neighbouring parcels */
  parcels: Parcel[]
  /** other buildings; the project's own house is never in this list */
  buildings: SiteBuilding[]
  roads: Road[]
  barriers: Barrier[]
  vegetation: Plant[]
  landcover: Landcover[]
  terrain?: Terrain
  /** the far view: hills, distant water and islands kilometres away (drawn as a backdrop) */
  distant?: DistantView
  /**
   * A whole village or town round the site, drawn in bulk (engine/Village.tsx): many buildings,
   * land use, a harbour with piers and boats, street lamps and trees. Optional; with it the near
   * `buildings` are drawn the same merged way. A site without it looks exactly as before.
   */
  settlement?: Settlement
  /** where bulk imports came from, for attribution and refresh */
  attributions: { provider: string; text: string; fetchedAt?: ISOTime; license?: string }[]
}

export interface Plot extends ModelElement {
  polygon: P2[]
  areaM2?: number
}

export interface SiteRestriction extends ModelElement {
  /** no_build: land that may not be built on (prickmark). setback: a required distance. */
  kind: 'no_build' | 'buildable' | 'setback' | 'easement'
  polygon: P2[]
  /** the rule in words, with its source */
  rule?: string
  /** true for the project's own plot, false for a neighbour's */
  own?: boolean
}

export interface Parcel extends ModelElement {
  /** a label for display; cadastral references only when the customer gave them */
  label?: string
  polygon: P2[]
  /** cut by the edge of the map */
  clipped?: boolean
}

export interface SiteBuilding extends ModelElement {
  kind: 'house' | 'outbuilding' | 'block' | 'other'
  polygon: P2[]
  /** to the ridge */
  height?: number
  levels?: number
  roof?: { shape: 'gabled' | 'hipped' | 'flat' | 'unknown'; ridgeDeg?: number }
  /** '#rrggbb' facade and roof colours where they are known; else the view picks by region */
  color?: string
  roofColor?: string
  /**
   * A garage door (or a shed's wide door), drawn on the wall nearest to `at`, its middle at the
   * point of that wall closest to `at`. height absent: 2.1.
   */
  door?: { at: P2; width: number; height?: number; color?: string }
}

/** One of centreline + width, polygon, or edges must be present. */
export interface Road extends ModelElement {
  kind: 'street' | 'driveway' | 'footway' | 'cycleway'
  name?: string
  surface?: 'asphalt' | 'gravel' | 'paving' | 'unknown'
  centreline?: P2[]
  width?: number
  polygon?: P2[]
  /** kerb lines where only those are known */
  edges?: P2[][]
}

export interface Barrier extends ModelElement {
  kind: 'fence' | 'hedge' | 'wall'
  path: P2[]
  height: number
  width?: number
}

export interface Plant extends ModelElement {
  kind: 'tree' | 'bush'
  form?: 'broadleaf' | 'conifer'
  at: P2
  height: number
  crownDiameter?: number
}

export interface Landcover extends ModelElement {
  kind: 'grass' | 'meadow' | 'wood' | 'water' | 'paved' | 'gravel' | 'sand' | 'other'
  path: P2[]
  /** false: the path is a border line, not an area */
  closed: boolean
}

/**
 * The shape of the ground. z values are in the datum's height system; the house's z = 0 is at
 * `datum.houseZero`, or at `placement.elevation` when there is no datum.
 *
 * The 3D view draws the ground as a height field when the terrain has pads or retaining walls
 * (core/geometry/terrain.ts): pads are level, retaining walls are steps, and spots and contours pull
 * the slope between them. A terrain of spots and contours alone is not drawn yet: the ground stays
 * flat at the house's z = 0, as it always was.
 */
export interface Terrain {
  /** the height system of z values, and the site z that equals the house's z = 0 */
  datum?: { system: string; houseZero: number; prov: Provenance }
  spots: (ModelElement & { at: P2; z: number })[]
  contours: (ModelElement & { z: number; path: P2[]; closed: boolean })[]
  /** level areas with a height of their own: a terrace, a yard, a stretch of street. A later pad wins where pads overlap. */
  pads?: TerrainPad[]
  /** steps in the ground: a wall that holds up the higher side */
  retainingWalls?: RetainingWall[]
  /**
   * A height model under everything else: a regular grid of ground heights (a DEM). Pads, walls,
   * spots and contours near the house correct it; beyond them the ground is the grid. Drawn when
   * present, with or without pads.
   */
  grid?: HeightGrid
}

/** Ground heights on a regular grid, rows along +x from `origin`, row after row along +y. */
export interface HeightGrid {
  /** site point of the first sample (the south-west corner) */
  origin: P2
  /** metres between samples */
  step: number
  nx: number
  ny: number
  /** nx * ny heights, in the terrain's height system */
  z: number[]
  prov: Provenance
}

/**
 * A village round the site, compact: one provenance for the whole and, where it matters, a word per
 * item on where its values came from. Points are in the site frame; z values in the terrain's height
 * system. Items lie on the ground of the terrain unless a z is given.
 */
export interface Settlement extends ModelElement {
  buildings: SettlementBuilding[]
  /** land use: tints the ground and, where trees grow, scatters them (illustration) */
  areas: SettlementArea[]
  /** piers, jetties, breakwaters and quays standing in the water */
  piers: Pier[]
  boats: Boat[]
  /** gantry cranes of a boatyard (a travel lift): two portal frames joined by beams */
  cranes: GantryCrane[]
  /** street lamps: a post with a lantern */
  lamps: { at: P2; height?: number }[]
  /** single trees and tree rows along streets and promenades */
  trees: SettlementTree[]
  /**
   * Trees per 100 m2 scattered over land that no area names, within `wildRadius` metres of the
   * site (wooded hillsides and olive groves round a town): illustration. Default none.
   */
  wildTrees?: number
  wildRadius?: number
  /** within this many metres of the site the trees are measured one by one: nothing is scattered there */
  measuredRadius?: number
}

export interface SettlementBuilding {
  polygon: P2[]
  /** from the ground (its lowest point) to the ridge */
  height: number
  levels?: number
  /** where the height comes from: a mapped height, mapped levels, or assumed */
  heightFrom?: 'height' | 'levels' | 'assumed'
  /** round: a barrel vault over the short side (a boat hall) */
  roof: 'hip' | 'gable' | 'flat' | 'round'
  /** the ridge direction, degrees counter-clockwise from +x; default the longest side */
  ridgeDeg?: number
  pitchDeg?: number
  /** '#rrggbb' facade and roof colours; default by the region */
  color?: string
  roofColor?: string
  /** a church, a tower, a hall: drawn without the house facade (no windows) */
  plain?: boolean
  /** e.g. 'osm:way/123' */
  ref?: string
}

export interface SettlementArea {
  kind: 'residential' | 'wood' | 'scrub' | 'orchard' | 'olive' | 'vineyard' | 'farmland' | 'grass' | 'park' | 'beach' | 'paved' | 'reeds'
  polygon: P2[]
  /** trees per 100 m2 where the kind grows trees; default by kind */
  treeDensity?: number
}

export interface Pier {
  kind: 'pier' | 'jetty' | 'breakwater' | 'quay'
  /** an area, or a line with a width */
  polygon?: P2[]
  centreline?: P2[]
  width?: number
  /** the deck's z; default a little over the water */
  z?: number
  material?: 'concrete' | 'wood' | 'stone'
  ref?: string
}

export interface Boat {
  at: P2
  /** bow direction, degrees counter-clockwise from +x */
  headingDeg: number
  length: number
  kind: 'motor' | 'sail' | 'ferry' | 'rowing'
  color?: string
  /** on land (in the boatyard, on a trailer) instead of afloat; z then from the ground */
  onLand?: boolean
}

export interface GantryCrane {
  at: P2
  /** the direction of travel, degrees counter-clockwise from +x */
  headingDeg: number
  /** width between the legs, length of the frame, height to the top beam */
  span: number
  length: number
  height: number
  color?: string
}

export interface SettlementTree {
  at: P2
  height: number
  crown?: number
  form?: 'broadleaf' | 'conifer' | 'cypress' | 'pine' | 'palm' | 'olive'
}

export interface TerrainPad extends ModelElement {
  polygon: P2[]
  z: number
  surface?: 'paved' | 'grass' | 'gravel' | 'asphalt' | 'soil'
  /** '#rrggbb' over the surface's own colour */
  color?: string
}

/** The higher ground is on the left of the path (walking from its first point to its last). */
export interface RetainingWall extends ModelElement {
  path: P2[]
  /** site z of the top of the wall and of the ground at its foot */
  topZ: number
  bottomZ: number
  /** how far the wall stands above the higher ground (a parapet); default 0 */
  parapet?: number
  thickness?: number
  material?: MaterialRef
  /** a capping course along the top (tiles or bricks laid over the wall): height default 0.1 m, overhang each side default 0.05 m */
  coping?: { height?: number; overhang?: number; color?: string }
}

/**
 * The far view from the site: the hills round it, a lake or the sea with its islands, kilometres
 * away and beyond anything a map query returns. The 3D view draws it as a cheap backdrop (no
 * shadows, no clicks, its own haze). Points are in the site frame, metres; z in the terrain's height
 * system like Terrain. Bearings are degrees clockwise from true north, distances from the site
 * frame's origin. A site without it looks exactly as before.
 */
export interface DistantView extends ModelElement {
  /**
   * Crests of the hills round the site, one ring: each point is the crest at a bearing, its distance
   * and its z. The view interpolates between them by bearing (wrapping round north), and the land
   * rises from the shore (or from the ground at the edge of the site) to the crest.
   */
  hills: DistantHill[]
  /** single mountains further away that stand above the ring: a cone of the given radius at its foot */
  peaks?: (DistantPlace & { radius: number })[]
  /**
   * A lake or the sea, whole: its outline and its level. Where it is given it also stands in for the
   * map's own water near the site, so there is one water surface.
   */
  water?: { outline: P2[]; z: number; color?: string }
  /** islands in that water, low humps rising to `top` */
  islands?: { id: Id; outline: P2[]; top: number; note?: string }[]
  /** how far one sees through the haze, metres; default 30000 */
  visibility?: number
}

export interface DistantPlace {
  bearingDeg: number
  distance: number
  z: number
  /** a name or a source, for the people checking it */
  note?: string
}

export interface DistantHill extends DistantPlace {
  /** 0 bare fields to 1 dense wood; default 0.7 */
  wooded?: number
  /** 0 none to 1 a town: houses scattered on the slope facing the site; default 0 */
  houses?: number
}

// ---------------------------------------------------------------------------------------------
// Layers: analysis and the confirmed model
// ---------------------------------------------------------------------------------------------

export interface AnalysisRun {
  id: Id
  createdAt: ISOTime
  /** which extractor made the draft; separate from schemaVersion */
  pipelineVersion: string
  engine?: { kind: 'vector' | 'vision' | 'hybrid' | 'manual' | 'mock'; model?: string }
  inputs: { documentIds: Id[]; viewIds: Id[] }
  /** the draft. Every element carries its confidence and the page it came from in prov. */
  house: HouseModel
  site: SiteModel | null
  /** loose furniture the drawings show; seeds the first idea, never the model */
  furniture: FurnitureItem[]
  /** what the pipeline itself was unsure about */
  findings: Finding[]
}

export interface ConfirmedModel {
  /** +1 on every saved correction */
  rev: number
  /** null for a hand-built or converted model */
  basedOnAnalysisId: Id | null
  updatedAt: ISOTime
  /** the customer has confirmed the scale; required before sharing */
  scaleConfirmed: boolean
  house: HouseModel
  /** null: no site at all (an apartment, or no address given) */
  site: SiteModel | null
}

export type Severity = 'error' | 'warning' | 'info'

export interface Finding {
  /** stable machine code, e.g. 'opening_outside_wall'. validate.ts lists its own in FindingCode. */
  code: string
  /** error: blocks 3D. warning and info: shown in the 2D check. */
  severity: Severity
  /** Swedish, for a layperson */
  message: string
  elementIds: Id[]
  levelId?: Id
  /** where to point in the 2D check, house frame */
  at?: P2
  /** numbers behind the message (measured, expected, ...) */
  data?: Record<string, number | string>
}

// ---------------------------------------------------------------------------------------------
// Design: play. Refers to the model by id, never writes to it.
// ---------------------------------------------------------------------------------------------

export interface Design {
  activeIdeaId: Id | null
  ideas: Idea[]
}

export interface Idea {
  id: Id
  name: string
  createdAt: ISOTime
  updatedAt: ISOTime
  /** drawing: seeded from the furniture the documents show */
  createdBy: 'user' | 'ai' | 'drawing'
  /** model.rev the idea was last edited against, to warn about orphans after a correction */
  modelRev: number
  /** loose furniture, house frame */
  furniture: FurnitureItem[]
  /** moves, resizes or hides (null) a fixed fitting of the model, without touching the model */
  fixtureOverrides: Record<Id, FixtureOverride | null>
  surfaces: SurfaceChoice[]
  /** site frame */
  garden: GardenItem[]
  /** optional what-if on walls and openings, applied to a copy at view time. Not used in v1. */
  remodel?: ModelPatch
  /**
   * The locked base, "Som det ser ut i dag": the home as it is. An edit copies it into an idea of
   * its own instead of changing it, and it is never saved (it always comes from the project file).
   */
  base?: boolean
}

export interface FixtureOverride {
  pose?: Pose
  size?: [w: number, d: number]
  height?: number
  look?: Look
}

export interface Look {
  /** '#rrggbb' */
  color?: string
  finish?: string
  style?: string
}

export interface FurnitureItem {
  id: Id
  catalogId: string
  name: string
  levelId: Id
  /** optional hint; the room is otherwise found from the pose */
  roomId?: Id
  pose: Pose
  size: [w: number, d: number]
  height: number
  shape?: 'rect' | 'round'
  look?: Look
  /** product page it was taken from */
  link?: string
  placedBy: 'user' | 'ai' | 'link' | 'drawing'
  params?: Record<string, unknown>
}

export type SurfaceTarget =
  | { kind: 'exterior'; part: ExteriorPart }
  | { kind: 'level_walls'; levelId: Id }
  | { kind: 'room_walls'; roomId: Id }
  | { kind: 'wall_face'; wallId: Id; side: 'left' | 'right' }
  | { kind: 'level_floor'; levelId: Id }
  | { kind: 'room_floor'; roomId: Id }
  | { kind: 'kitchen'; part: 'fronts' | 'benchtop' }
  /** a named choice that is not a surface, e.g. key 'entrance' with option 'double_door' */
  | { kind: 'option'; key: string }

export interface SurfaceChoice {
  target: SurfaceTarget
  material: MaterialRef
  option?: string
}

export interface GardenItem {
  id: Id
  catalogId: string
  name: string
  shape: 'box' | 'line' | 'area'
  /** site frame */
  at: P2
  size: [w: number, d: number]
  rotationDeg: number
  height: number
  /** line or area items */
  points?: P2[]
  look?: Look & { ivy?: boolean }
  /** stands on a balcony or terrace of the house; at is then in the house frame */
  onPlatformId?: Id
  link?: string
  placedBy: 'user' | 'ai' | 'link'
}

export interface ModelPatch {
  walls: Record<Id, Partial<Omit<Wall, 'id'>> | null>
  addedWalls: (Wall & { levelId: Id })[]
  openings: Record<Id, Partial<Omit<Opening, 'id'>> | null>
  addedOpenings: (Opening & { levelId: Id })[]
}
