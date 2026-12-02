// Validation in plain TypeScript, no schema library.
//
//   error    the data cannot be drawn or would be drawn wrong: dangling ids, a wall of no length,
//            an opening outside its wall, levels in the wrong order. Blocks 3D.
//   warning  probably a mistake in the reading of the drawing: a room that is not closed, walls
//            on top of each other, a scale that looks wrong. Shown in the 2D check.
//   info     worth knowing, nothing to fix.
//
// Every finding carries the ids it is about and a Swedish sentence a layperson understands.
import { totalFloorArea } from './build'
import {
  dist, houseToSite, interiorPoint, isSelfIntersecting, midpoint, pointInPolygon, pointOnWall, pointSegment, polygonArea,
  projectOnWall, wallLength,
} from './geometry'
import { collectIds } from './ids'
import { ROOM_TYPES } from './roomTypes'
import { JOIN_TOLERANCE, overlappingWalls } from './topology'
import { formatArea, formatMetres } from './units'
import {
  SCHEMA_VERSION,
  type ConfirmedModel, type Finding, type FieldProvenance, type HouseModel, type HouseProject, type Id, type Level, type Opening,
  type OpeningKind, type P2, type Room, type Severity, type SiteModel, type Wall,
} from './types'

export type FindingCode =
  // structure
  | 'malformed' | 'unknown_schema_version' | 'duplicate_id' | 'dangling_reference' | 'confidence_out_of_range'
  // levels
  | 'no_levels' | 'too_many_levels' | 'level_order' | 'level_overlap' | 'ceiling_height_implausible'
  // walls
  | 'wall_zero_length' | 'wall_thickness_invalid' | 'wall_thickness_implausible' | 'walls_overlap' | 'wall_end_free'
  // openings
  | 'opening_outside_wall' | 'opening_size_invalid' | 'opening_too_tall' | 'openings_overlap' | 'door_width_implausible'
  // rooms
  | 'polygon_invalid' | 'room_not_closed' | 'room_without_outline' | 'room_area_mismatch' | 'rooms_overlap' | 'label_outside_room'
  // stairs and roof
  | 'stair_levels_invalid' | 'stair_steps_irregular' | 'stair_rise_mismatch' | 'roof_invalid'
  // scale
  | 'scale_suspect' | 'total_area_out_of_range' | 'scale_invalid' | 'share_without_scale'
  // provenance and documents
  | 'provenance_inconsistent' | 'superseded_source' | 'unknown_page'
  // site and design
  | 'house_outside_plot' | 'house_on_no_build' | 'orphan_design_reference' | 'terrain_invalid'
  // exterior finishes
  | 'facade_on_interior_wall'
  // the far view
  | 'distant_invalid'

export interface ValidationResult {
  /** true when there is no error: the model can be drawn */
  ok: boolean
  findings: Finding[]
  errors: Finding[]
  warnings: Finding[]
  infos: Finding[]
}

// Limits. Tolerances follow what the renderer has always accepted.
const MIN_WALL_LENGTH = 0.05
const OPENING_SLACK = 0.01
const DOOR_WIDTH: [number, number] = [0.6, 1.1]
const CEILING_HEIGHT: [number, number] = [2.1, 4.0]
const TOTAL_AREA: [number, number] = [12, 1500]
const WALL_THICKNESS: Record<Wall['kind'], [number, number]> = {
  exterior: [0.15, 0.6], party: [0.1, 0.6], interior: [0.04, 0.3], knee: [0.04, 0.3],
}

const OPENING_SV: Record<OpeningKind, { name: string; det: string }> = {
  door: { name: 'dörr', det: 'Dörren' },
  double_door: { name: 'pardörr', det: 'Pardörren' },
  sliding_door: { name: 'skjutdörr', det: 'Skjutdörren' },
  window: { name: 'fönster', det: 'Fönstret' },
  glazed_wall: { name: 'glasparti', det: 'Glaspartiet' },
  opening: { name: 'öppning', det: 'Öppningen' },
}

function finding(code: FindingCode, severity: Severity, message: string, elementIds: Id[], extra: Partial<Finding> = {}): Finding {
  return { code, severity, message, elementIds, ...extra }
}

const cm = (m: number) => `${Math.round(m * 100)} cm`

// ---------------------------------------------------------------------------------------------
// Shape: is this a HouseProject at all? Written by hand, small combinators.
// ---------------------------------------------------------------------------------------------

interface ShapeIssue { path: string; expected: string }
type Check = (v: unknown, path: string, out: ShapeIssue[]) => void

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const num: Check = (v, p, o) => { if (typeof v !== 'number' || !Number.isFinite(v)) o.push({ path: p, expected: 'ett tal' }) }
const str: Check = (v, p, o) => { if (typeof v !== 'string') o.push({ path: p, expected: 'en text' }) }
const bool: Check = (v, p, o) => { if (typeof v !== 'boolean') o.push({ path: p, expected: 'sant eller falskt' }) }
const any: Check = () => {}
const oneOf = (...values: readonly string[]): Check => (v, p, o) => {
  if (typeof v !== 'string' || !values.includes(v)) o.push({ path: p, expected: `något av ${values.join(', ')}` })
}
const arr = (item: Check): Check => (v, p, o) => {
  if (!Array.isArray(v)) { o.push({ path: p, expected: 'en lista' }); return }
  v.forEach((x, i) => item(x, `${p}[${i}]`, o))
}
const tuple = (n: number): Check => (v, p, o) => {
  if (!Array.isArray(v) || v.length !== n || v.some(x => typeof x !== 'number' || !Number.isFinite(x))) o.push({ path: p, expected: `${n} tal` })
}
const p2 = tuple(2)
const nullable = (c: Check): Check => (v, p, o) => { if (v !== null) c(v, p, o) }
const obj = (required: Record<string, Check>, optional: Record<string, Check> = {}): Check => (v, p, o) => {
  if (!isObj(v)) { o.push({ path: p, expected: 'ett objekt' }); return }
  for (const k in required) {
    if (v[k] === undefined) o.push({ path: `${p}.${k}`, expected: 'ett värde (saknas)' })
    else required[k](v[k], `${p}.${k}`, o)
  }
  for (const k in optional) if (v[k] !== undefined) optional[k](v[k], `${p}.${k}`, o)
}
const record = (item: Check): Check => (v, p, o) => {
  if (!isObj(v)) { o.push({ path: p, expected: 'ett objekt' }); return }
  for (const k in v) item(v[k], `${p}.${k}`, o)
}

const fieldProv = obj(
  { source: obj({ kind: oneOf('document', 'ai', 'user', 'default', 'external') }), status: oneOf('verified', 'ai_draft', 'assumed', 'user'), confidence: num },
  { basis: oneOf('printed', 'measured', 'inferred'), note: str },
)
const prov: Check = (v, p, o) => {
  fieldProv(v, p, o)
  if (isObj(v) && v.fields !== undefined) record(fieldProv)(v.fields, `${p}.fields`, o)
}
const el = (required: Record<string, Check>, optional: Record<string, Check> = {}) =>
  obj({ id: str, prov, ...required }, { replaces: arr(str), tags: arr(str), ...optional })
const poly = arr(p2)
const pose = obj({ at: p2, rotationDeg: num, elevation: num })

const materialShape = obj({}, { color: str, surface: str, note: str })
const wallShape = el(
  { a: p2, b: p2, thickness: num, kind: oneOf('exterior', 'interior', 'knee', 'party') },
  { height: num, topProfile: arr(p2), facade: obj({}, {
    color: str, surface: str, note: str, quoins: obj({ width: num }, { color: str, surface: str }),
    panels: obj({ width: num }, { above: num, color: str, surface: str }), plinth: obj({ height: num }, { color: str, surface: str }),
  }) },
)
const openingShape = el(
  { kind: oneOf('door', 'double_door', 'sliding_door', 'window', 'glazed_wall', 'opening'), wallId: str, offset: num, width: num, sill: num, head: num },
  { swing: obj({ hinge: oneOf('a', 'b'), side: oneOf('left', 'right') }, { drawnOpenDeg: num }), defaultOpen: bool, optional: bool, panes: num, frameWidth: num, outline: arr(p2), style: str, shutters: obj({}, { style: oneOf('louvred', 'panel'), color: str }), color: str },
)
const roomShape = el(
  { name: str, type: oneOf(...ROOM_TYPES), labelAt: p2 },
  { polygon: poly, outdoor: bool, statedAreaM2: num, statedDimensions: str, ceiling: obj({ vertices: arr(tuple(3)), triangles: arr(tuple(3)) }) },
)
const fixtureShape = el({ catalogId: str, pose, size: p2, height: num }, { name: str, shape: oneOf('rect', 'round') })
const levelShape = el({
  name: str, kind: oneOf('basement', 'storey', 'attic'), elevation: num, ceilingHeight: num, slabThickness: num,
  walls: arr(wallShape), openings: arr(openingShape), rooms: arr(roomShape), dividers: arr(el({ a: p2, b: p2 })),
  columns: arr(el({ at: p2, size: p2 }, { shape: oneOf('rect', 'round'), bottomZ: num, topZ: num })), fixtures: arr(fixtureShape),
}, { outline: poly })
const stairShape = el({ fromLevelId: str, toLevelId: str, well: poly, geometry: obj({ kind: oneOf('explicit', 'parametric') }) }, { riserCount: num })
const roofShape = el({
  role: oneOf('main', 'dormer'), shape: oneOf('gable', 'hip', 'shed', 'flat', 'mansard'), outline: poly, ridgeDeg: num, pitchDeg: num,
  eaveHeight: num, overhang: obj({ eave: num, gable: num }), thickness: num, cutouts: arr(poly),
}, { lowSide: oneOf('left', 'right'), breakHeight: num, upperPitchDeg: num, hippedEnds: bool, ceilingCapZ: num, soffitZ: num, wallTopZ: num, eaves: obj({ style: oneOf('boxed', 'rafters') }, { color: str, spacing: num }) })
const houseShape = obj({
  frame: obj({ unit: oneOf('m'), axes: str, origin: str, zero: oneOf('ground_at_facade', 'entry_floor'), northDeg: nullable(num) }),
  footprint: nullable(el({ polygon: poly })),
  levels: arr(levelShape),
  stairs: arr(stairShape),
  roofBodies: arr(roofShape),
  skylights: arr(el({ levelId: str, at: p2, width: num, depth: num }, { roofBodyId: str, bottomZ: num, topZ: num })),
  exterior: obj({
    platforms: arr(el({ kind: oneOf('balcony', 'terrace', 'porch', 'canopy'), polygon: poly, floorZ: num }, { levelId: str, deck: obj({}, { color: str, surface: str, note: str }), slab: obj({}, { color: str, surface: str, note: str }) })),
    chimneys: arr(el({ at: p2, size: p2, bottomZ: num, topZ: num }, { color: str, surface: str })),
    materials: any,
  }, {
    steps: arr(el({ top: arr(p2), topZ: num }, { bottomZ: num, going: num, risers: num, surface: materialShape, railing: obj({ height: num, sides: arr(oneOf('left', 'right')) }) })),
  }),
})
const siteShape = obj({
  frame: obj({ northDeg: num }),
  placement: obj({ position: p2, rotationDeg: num, elevation: num, prov }, { moves: arr(obj({ rev: num, by: p2 }, { note: str })) }),
  plot: nullable(el({ polygon: poly })),
  restrictions: arr(el({ kind: str, polygon: poly })),
  parcels: arr(el({ polygon: poly })),
  buildings: arr(el({ kind: str, polygon: poly })),
  roads: arr(el({ kind: str })),
  barriers: arr(el({ kind: str, path: poly, height: num })),
  vegetation: arr(el({ kind: str, at: p2, height: num })),
  landcover: arr(el({ kind: str, path: poly, closed: bool })),
  attributions: arr(any),
}, {
  terrain: obj({ spots: arr(el({ at: p2, z: num })), contours: arr(el({ z: num, path: poly, closed: bool })) }, {
    pads: arr(el({ polygon: poly, z: num }, { surface: oneOf('paved', 'grass', 'gravel', 'asphalt', 'soil'), color: str })),
    retainingWalls: arr(el({ path: poly, topZ: num, bottomZ: num }, { parapet: num, thickness: num, material: materialShape, coping: obj({}, { height: num, overhang: num, color: str }) })),
    grid: obj({ origin: p2, step: num, nx: num, ny: num, z: arr(num), prov }),
  }),
  distant: el({ hills: arr(obj({ bearingDeg: num, distance: num, z: num }, { wooded: num, houses: num, note: str })) }, {
    peaks: arr(obj({ bearingDeg: num, distance: num, z: num, radius: num }, { note: str })),
    water: obj({ outline: poly, z: num }, { color: str }),
    islands: arr(obj({ id: str, outline: poly, top: num }, { note: str })),
    visibility: num,
  }),
  settlement: el({
    buildings: arr(obj({ polygon: poly, height: num, roof: oneOf('hip', 'gable', 'flat', 'round') }, {
      levels: num, heightFrom: oneOf('height', 'levels', 'assumed'), ridgeDeg: num, pitchDeg: num, color: str, roofColor: str, plain: bool, ref: str,
    })),
    areas: arr(obj({ kind: oneOf('residential', 'wood', 'scrub', 'orchard', 'olive', 'vineyard', 'farmland', 'grass', 'park', 'beach', 'paved', 'reeds'), polygon: poly }, { treeDensity: num })),
    piers: arr(obj({ kind: oneOf('pier', 'jetty', 'breakwater', 'quay') }, { polygon: poly, centreline: poly, width: num, z: num, material: oneOf('concrete', 'wood', 'stone'), ref: str })),
    boats: arr(obj({ at: p2, headingDeg: num, length: num, kind: oneOf('motor', 'sail', 'ferry', 'rowing') }, { color: str, onLand: bool })),
    cranes: arr(obj({ at: p2, headingDeg: num, span: num, length: num, height: num }, { color: str })),
    lamps: arr(obj({ at: p2 }, { height: num })),
    trees: arr(obj({ at: p2, height: num }, { crown: num, form: oneOf('broadleaf', 'conifer', 'cypress', 'pine', 'palm', 'olive') })),
  }, { wildTrees: num, wildRadius: num, measuredRadius: num }),
})
const scaleShape = obj({ unitsPerMetre: num, method: str, confidence: num, confirmed: nullable(obj({ by: str, at: str })), checks: arr(any) })
const documentShape = obj({
  id: str, fileName: str, mime: str, bytes: num, storageKey: str, uploadedAt: str,
  detected: nullable(obj({ kind: oneOf('floor_plan', 'facade', 'section', 'site_plan', 'photo', 'other'), confidence: num })),
  pages: arr(obj({
    index: num, width: num, height: num, unit: oneOf('pt', 'px'),
    views: arr(obj({ id: str, kind: str, bbox: tuple(4), scale: nullable(scaleShape), frame: oneOf('house', 'site') }, { levelId: str, toFrame: tuple(6) })),
  })),
}, { declaredKind: oneOf('floor_plan', 'facade', 'section', 'site_plan', 'photo', 'other'), supersededBy: str })
const furnitureShape = obj({ id: str, catalogId: str, name: str, levelId: str, pose, size: p2, height: num, placedBy: str })
const ideaShape = obj({
  id: str, name: str, createdAt: str, updatedAt: str, createdBy: str, modelRev: num,
  furniture: arr(furnitureShape), fixtureOverrides: any, surfaces: arr(obj({ target: obj({ kind: str }), material: any })),
  garden: arr(obj({ id: str, catalogId: str, at: p2, size: p2, rotationDeg: num, height: num })),
})
const projectShape = obj({
  schemaVersion: num,
  meta: obj({
    id: str, name: str, audience: oneOf('maklare', 'privat', 'byggbolag'), createdAt: str, updatedAt: str, locale: str,
    features: any, share: obj({ enabled: bool, shareId: nullable(str), mode: oneOf('view', 'edit') }),
  }, { geo: obj({ lat: num, lon: num }), address: obj({ text: str }) }),
  documents: arr(documentShape),
  analysis: arr(obj({ id: str, createdAt: str, pipelineVersion: str, inputs: any, house: houseShape, site: nullable(siteShape), furniture: arr(furnitureShape), findings: arr(any) })),
  model: nullable(obj({ rev: num, basedOnAnalysisId: nullable(str), updatedAt: str, scaleConfirmed: bool, house: houseShape, site: nullable(siteShape) })),
  design: obj({ activeIdeaId: nullable(str), ideas: arr(ideaShape) }),
})

function shapeFindings(issues: ShapeIssue[]): Finding[] {
  return issues.slice(0, 25).map(i =>
    finding('malformed', 'error', `Filen går inte att läsa. Fältet ${i.path.replace(/^\$\.?/, '') || 'i roten'} ska vara ${i.expected}.`, [], { data: { path: i.path, expected: i.expected } }),
  )
}

/** Structural check of anything that claims to be a HouseProject. Empty: the shape is right. */
export function checkProjectShape(input: unknown): Finding[] {
  const issues: ShapeIssue[] = []
  projectShape(input, '$', issues)
  return shapeFindings(issues)
}

/** Structural check of a HouseModel on its own, for pipeline output before it is put in a project. */
export function checkHouseShape(input: unknown): Finding[] {
  const issues: ShapeIssue[] = []
  houseShape(input, '$', issues)
  return shapeFindings(issues)
}

// ---------------------------------------------------------------------------------------------
// One level
// ---------------------------------------------------------------------------------------------

/** Length of a room edge that no wall or divider runs along. */
function unsupported(a: P2, b: P2, level: Pick<Level, 'walls' | 'dividers'>, tol: number): { length: number; at: P2 | null } {
  const l = dist(a, b)
  if (l < 0.2) return { length: 0, at: null }
  const step = 0.1
  let missing = 0, first: P2 | null = null
  for (let s = step / 2; s < l; s += step) {
    const p: P2 = [a[0] + ((b[0] - a[0]) * s) / l, a[1] + ((b[1] - a[1]) * s) / l]
    const held =
      level.walls.some(w => {
        const h = projectOnWall(w, p)
        return Math.abs(h.off) <= w.thickness / 2 + tol && h.s >= -tol && h.s <= wallLength(w) + tol
      }) || level.dividers.some(d => pointSegment(p, d.a, d.b).d <= tol)
    if (!held) {
      missing += step
      first ??= p
    }
  }
  return { length: missing, at: first }
}

export interface LevelContext {
  /** the house the level belongs to, for the roof and the levels above */
  house?: HouseModel
  tolerance?: number
}

/** Everything that can be said about one level on its own. The 2D editor calls this after each change. */
export function validateLevel(level: Level, ctx: LevelContext = {}): Finding[] {
  const out: Finding[] = []
  const tol = ctx.tolerance ?? JOIN_TOLERANCE
  const L = { levelId: level.id }
  const where = `på ${level.name}`
  const walls = new Map(level.walls.map(w => [w.id, w]))

  if (level.ceilingHeight < CEILING_HEIGHT[0] || level.ceilingHeight > CEILING_HEIGHT[1]) {
    out.push(finding('ceiling_height_implausible', 'warning',
      `Takhöjden ${where} är ${formatMetres(level.ceilingHeight)}. Det vanliga är mellan 2,1 och 4 m. Stämmer det?`, [level.id], { ...L, data: { ceilingHeight: level.ceilingHeight } }))
  }

  for (const w of level.walls) {
    if (w.facade && w.kind !== 'exterior' && w.kind !== 'party') {
      out.push(finding('facade_on_interior_wall', 'info', `En innervägg ${where} har en fasadyta. Den visas inte.`, [w.id], L))
    }
  }

  // ---- walls ----
  for (const w of level.walls) {
    const len = wallLength(w)
    if (len < MIN_WALL_LENGTH) {
      out.push(finding('wall_zero_length', 'error', `En vägg ${where} har ingen längd. Ta bort den eller dra ut den.`, [w.id], { ...L, at: w.a }))
      continue
    }
    if (!(w.thickness > 0)) {
      out.push(finding('wall_thickness_invalid', 'error', `En vägg ${where} saknar tjocklek.`, [w.id], { ...L, at: midpoint(w.a, w.b) }))
    } else if (!(w.tags ?? []).includes('host_only')) {
      const [lo, hi] = WALL_THICKNESS[w.kind]
      if (w.thickness < lo || w.thickness > hi) {
        out.push(finding('wall_thickness_implausible', 'warning',
          `En vägg ${where} är ${cm(w.thickness)} tjock. Det är ovanligt. Skalan kan vara fel, eller så är det två väggar som ritats som en.`,
          [w.id], { ...L, at: midpoint(w.a, w.b), data: { thickness: w.thickness } }))
      }
    }
  }
  const sound = level.walls.filter(w => wallLength(w) >= MIN_WALL_LENGTH)
  for (const o of overlappingWalls(sound)) {
    out.push(finding('walls_overlap', 'warning', `Två väggar ${where} ligger på varandra en bit (${formatMetres(o.length)}). Ta bort den ena.`, [o.a, o.b], { ...L, at: o.at, data: { length: o.length } }))
  }
  for (const w of sound) {
    for (const end of [w.a, w.b]) {
      const meets = sound.some(t => {
        if (t === w) return false
        const h = projectOnWall(t, end)
        const slack = w.thickness / 2 + tol
        return Math.abs(h.off) <= t.thickness / 2 + slack && h.s >= -slack && h.s <= wallLength(t) + slack
      }) || level.dividers.some(d => pointSegment(end, d.a, d.b).d <= w.thickness / 2 + tol)
      if (!meets) {
        out.push(finding('wall_end_free', 'info', `En vägg ${where} slutar fritt utan att möta en annan vägg. Det kan vara rätt, till exempel vid en öppen planlösning.`, [w.id], { ...L, at: end }))
      }
    }
  }
  for (const d of level.dividers) {
    if (dist(d.a, d.b) < MIN_WALL_LENGTH) {
      out.push(finding('wall_zero_length', 'error', `En rumsgräns ${where} har ingen längd. Ta bort den.`, [d.id], { ...L, at: d.a }))
    }
  }

  // ---- openings ----
  const byWall = new Map<Id, { o: Opening; lo: number; hi: number }[]>()
  for (const o of level.openings) {
    const sv = OPENING_SV[o.kind]
    const w = walls.get(o.wallId)
    if (!w) {
      out.push(finding('dangling_reference', 'error', `${sv.det} ${where} hör till en vägg som inte finns längre. Sätt den på en vägg eller ta bort den.`, [o.id], { ...L, data: { missing: o.wallId, field: 'wallId' } }))
      continue
    }
    const at = pointOnWall(w, o.offset)
    if (!(o.width > 0) || o.sill < 0 || !(o.head > o.sill)) {
      out.push(finding('opening_size_invalid', 'error', `${sv.det} ${where} har mått som inte går ihop (bredd ${formatMetres(o.width)}, från ${formatMetres(o.sill)} till ${formatMetres(o.head)} över golvet).`, [o.id], { ...L, at }))
      continue
    }
    const len = wallLength(w)
    const lo = o.offset - o.width / 2, hi = o.offset + o.width / 2
    if (lo < -OPENING_SLACK || hi > len + OPENING_SLACK) {
      out.push(finding('opening_outside_wall', 'error',
        `${sv.det} ${where} sticker ut utanför sin vägg. Väggen är ${formatMetres(len)} lång och öppningen är ${formatMetres(o.width)} bred. Flytta den eller gör den smalare.`,
        [o.id, w.id], { ...L, at, data: { wallLength: len, offset: o.offset, width: o.width } }))
      continue
    }
    const top = w.height ?? level.ceilingHeight
    if (o.head > top + 0.05) {
      out.push(finding('opening_too_tall', 'warning', `${sv.det} ${where} går högre (${formatMetres(o.head)}) än väggen den sitter i (${formatMetres(top)}).`, [o.id, w.id], { ...L, at, data: { head: o.head, wallTop: top } }))
    }
    if (o.kind === 'door' && (o.width < DOOR_WIDTH[0] || o.width > DOOR_WIDTH[1])) {
      out.push(finding('door_width_implausible', 'warning', `En dörr ${where} är ${cm(o.width)} bred. Vanliga dörrar är 70 till 90 cm. Kontrollera måttet, eller skalan om det gäller flera dörrar.`, [o.id], { ...L, at, data: { width: o.width } }))
    }
    if (!o.optional) {
      const list = byWall.get(w.id) ?? []
      list.push({ o, lo, hi })
      byWall.set(w.id, list)
    }
  }
  for (const [wallId, list] of byWall) {
    list.sort((p, q) => p.lo - q.lo)
    for (let i = 0; i + 1 < list.length; i++) {
      if (list[i + 1].lo < list[i].hi - OPENING_SLACK) {
        const w = walls.get(wallId)!
        out.push(finding('openings_overlap', 'warning', `Två öppningar ${where} ligger i varandra på samma vägg. Flytta isär dem eller ta bort den ena.`, [list[i].o.id, list[i + 1].o.id], { ...L, at: pointOnWall(w, (list[i + 1].lo + list[i].hi) / 2) }))
      }
    }
  }

  // ---- rooms ----
  const outlined: Room[] = []
  for (const r of level.rooms) {
    if (!r.polygon) {
      if (!r.outdoor) out.push(finding('room_without_outline', 'info', `${r.name} ${where} har ingen egen kontur. Rummet är öppet mot andra rum, så vi vet inte exakt var det slutar.`, [r.id], { ...L, at: r.labelAt }))
      continue
    }
    if (r.polygon.length < 3 || polygonArea(r.polygon) < 0.05 || isSelfIntersecting(r.polygon)) {
      out.push(finding('polygon_invalid', 'error', `Konturen för ${r.name} ${where} går inte ihop. Rita om rummet.`, [r.id], { ...L, at: r.labelAt }))
      continue
    }
    outlined.push(r)
    const area = polygonArea(r.polygon)
    if (!pointInPolygon(r.labelAt, r.polygon)) {
      out.push(finding('label_outside_room', 'info', `Namnet ${r.name} ${where} står utanför sitt rum.`, [r.id], { ...L, at: r.labelAt }))
    }
    if (r.statedAreaM2 !== undefined) {
      const diff = Math.abs(area - r.statedAreaM2)
      if (diff > 0.2 && diff > 0.05 * r.statedAreaM2) {
        out.push(finding('room_area_mismatch', 'warning',
          `${r.name} ${where} blir ${formatArea(area)} när vi mäter, men på ritningen står ${formatArea(r.statedAreaM2)}. Kontrollera rummets väggar, eller skalan om flera rum avviker.`,
          [r.id], { ...L, at: r.labelAt, data: { measuredM2: area, statedM2: r.statedAreaM2 } }))
      }
    }
    if (!r.outdoor) {
      let missing = 0, at: P2 | null = null
      for (let i = 0; i < r.polygon.length; i++) {
        const u = unsupported(r.polygon[i], r.polygon[(i + 1) % r.polygon.length], level, tol)
        missing += u.length
        at ??= u.at
      }
      if (missing > 0.3) {
        out.push(finding('room_not_closed', 'warning', `${r.name} ${where} är inte helt omgivet av väggar. Det fattas ungefär ${formatMetres(missing, 1)} vägg. Rita dit väggen, eller en rumsgräns om det ska vara öppet.`, [r.id], { ...L, at: at ?? r.labelAt, data: { missingM: missing } }))
      }
    }
  }
  for (let i = 0; i < outlined.length; i++) {
    for (let j = i + 1; j < outlined.length; j++) {
      const a = outlined[i], b = outlined[j]
      if (a.outdoor !== b.outdoor) continue
      if (pointInPolygon(interiorPoint(a.polygon!), b.polygon!) || pointInPolygon(interiorPoint(b.polygon!), a.polygon!)) {
        out.push(finding('rooms_overlap', 'warning', `${a.name} och ${b.name} ${where} ligger på samma yta. Ett av rummen är fel ritat.`, [a.id, b.id], { ...L, at: interiorPoint(a.polygon!) }))
      }
    }
  }
  return out
}

// ---------------------------------------------------------------------------------------------
// The house
// ---------------------------------------------------------------------------------------------

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b)
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
}

/** Levels, stairs, roof and scale sanity of a whole house, plus validateLevel for each level. */
export function validateHouse(house: HouseModel, opts: { tolerance?: number } = {}): Finding[] {
  const out: Finding[] = []
  const levels = house.levels
  const levelIds = new Set(levels.map(l => l.id))

  if (levels.length === 0) {
    out.push(finding('no_levels', 'error', 'Huset har inget våningsplan än. Det behövs minst en planritning.', []))
  }
  if (levels.length > 4) {
    out.push(finding('too_many_levels', 'warning', `Huset har ${levels.length} våningsplan. Vi klarar upp till fyra, så resten visas kanske inte rätt.`, levels.map(l => l.id)))
  }
  for (let i = 0; i + 1 < levels.length; i++) {
    const a = levels[i], b = levels[i + 1]
    if (b.elevation <= a.elevation) {
      out.push(finding('level_order', 'error', `Våningarna ligger i fel ordning: ${b.name} ligger inte högre än ${a.name}.`, [a.id, b.id], { data: { lower: a.elevation, upper: b.elevation } }))
    } else if (b.elevation < a.elevation + a.ceilingHeight - 0.01) {
      out.push(finding('level_overlap', 'error',
        `Golvet på ${b.name} (${formatMetres(b.elevation)}) ligger lägre än taket på ${a.name} (${formatMetres(a.elevation + a.ceilingHeight)}). Kontrollera höjderna.`,
        [a.id, b.id], { data: { ceilingBelow: a.elevation + a.ceilingHeight, floorAbove: b.elevation } }))
    }
  }
  if (house.footprint && (house.footprint.polygon.length < 3 || polygonArea(house.footprint.polygon) < 0.05 || isSelfIntersecting(house.footprint.polygon))) {
    out.push(finding('polygon_invalid', 'error', 'Husets ytterkontur går inte ihop.', [house.footprint.id]))
  }

  for (const l of levels) out.push(...validateLevel(l, { house, tolerance: opts.tolerance }))

  // ---- stairs ----
  for (const s of house.stairs) {
    const from = levels.find(l => l.id === s.fromLevelId), to = levels.find(l => l.id === s.toLevelId)
    if (!from || !to) {
      out.push(finding('dangling_reference', 'error', 'En trappa går till ett våningsplan som inte finns.', [s.id], { data: { missing: !from ? s.fromLevelId : s.toLevelId, field: !from ? 'fromLevelId' : 'toLevelId' } }))
      continue
    }
    const rise = to.elevation - from.elevation
    if (from === to || rise <= 0) {
      out.push(finding('stair_levels_invalid', 'error', `Trappan måste gå uppåt mellan två olika våningsplan (nu från ${from.name} till ${to.name}).`, [s.id]))
      continue
    }
    if (s.geometry.kind === 'explicit') {
      const tops = s.geometry.steps.map(st => st.top)
      if (tops.some((t, i) => i > 0 && t <= tops[i - 1])) {
        out.push(finding('stair_steps_irregular', 'warning', 'Trappans steg kommer inte i ordning nerifrån och upp.', [s.id], { levelId: from.id, at: s.well[0] }))
      } else if (tops.length) {
        const riser = rise / (tops.length + 1)
        if (Math.abs(tops[tops.length - 1] + riser - rise) > 0.02 + riser * 0.25) {
          out.push(finding('stair_rise_mismatch', 'warning',
            `Trappan når ${formatMetres(tops[tops.length - 1])} men det är ${formatMetres(rise)} mellan våningarna. Stegen eller våningshöjden stämmer inte.`,
            [s.id], { levelId: from.id, at: s.well[0], data: { topStep: tops[tops.length - 1], rise } }))
        }
      }
    }
  }

  // ---- roof ----
  for (const r of house.roofBodies) {
    const bad =
      r.outline.length < 3 || polygonArea(r.outline) < 0.05 ? 'saknar en yta att ligga över'
        : r.pitchDeg < 0 || r.pitchDeg >= 85 ? `har en lutning på ${Math.round(r.pitchDeg)} grader`
          : r.thickness < 0 ? 'har en negativ tjocklek'
            : r.shape === 'mansard' && (r.breakHeight === undefined || r.upperPitchDeg === undefined) ? 'är ett brutet tak utan uppgift om var det bryter'
              : null
    if (bad) out.push(finding('roof_invalid', 'error', `En takdel ${bad}. Den kan inte ritas.`, [r.id]))
  }
  const roofIds = new Set(house.roofBodies.map(r => r.id))
  for (const s of house.skylights) {
    if (!levelIds.has(s.levelId)) out.push(finding('dangling_reference', 'error', 'Ett takfönster hör till ett våningsplan som inte finns.', [s.id], { data: { missing: s.levelId, field: 'levelId' } }))
    if (s.roofBodyId && !roofIds.has(s.roofBodyId)) out.push(finding('dangling_reference', 'error', 'Ett takfönster hör till en takdel som inte finns.', [s.id], { data: { missing: s.roofBodyId, field: 'roofBodyId' } }))
  }
  for (const p of house.exterior.platforms) {
    if (p.levelId && !levelIds.has(p.levelId)) out.push(finding('dangling_reference', 'error', 'En balkong eller altan hör till ett våningsplan som inte finns.', [p.id], { data: { missing: p.levelId, field: 'levelId' } }))
  }

  // ---- scale sanity: the doors tell whether the drawing was read at the right scale ----
  const doors = levels.flatMap(l => l.openings.filter(o => o.kind === 'door' && !o.optional && o.width > 0))
  if (doors.length >= 2) {
    const m = median(doors.map(d => d.width))
    if (m < DOOR_WIDTH[0] || m > DOOR_WIDTH[1]) {
      const factor = 0.8 / m
      out.push(finding('scale_suspect', 'warning',
        `Dörrarna är i snitt ${m >= 3 ? `${Math.round(m)} m` : cm(m)} breda. En vanlig dörr är 70 till 90 cm. Skalan är troligen fel: huset verkar vara ritat ${factor > 1 ? `${factor.toFixed(1).replace('.', ',')} gånger för litet` : `${(1 / factor).toFixed(1).replace('.', ',')} gånger för stort`}.`,
        doors.map(d => d.id), { data: { medianDoorWidth: m, suggestedFactor: factor } }))
    }
  }
  const total = totalFloorArea(house) || (house.footprint ? polygonArea(house.footprint.polygon) : 0)
  if (total > 0 && (total < TOTAL_AREA[0] || total > TOTAL_AREA[1])) {
    out.push(finding('total_area_out_of_range', 'warning',
      `Hela bostaden blir ${formatArea(total, 0)}. Det är ${total < TOTAL_AREA[0] ? 'mycket litet' : 'mycket stort'} för en bostad. Kontrollera skalan.`,
      [], { data: { totalM2: total } }))
  }
  return out
}

// ---------------------------------------------------------------------------------------------
// Site, references, provenance
// ---------------------------------------------------------------------------------------------

export function validateSite(site: SiteModel, house: HouseModel): Finding[] {
  const out: Finding[] = []
  if (site.plot && (site.plot.polygon.length < 3 || polygonArea(site.plot.polygon) < 1 || isSelfIntersecting(site.plot.polygon))) {
    out.push(finding('polygon_invalid', 'error', 'Tomtens gräns går inte ihop.', [site.plot.id]))
    return out
  }
  const corners = (house.footprint?.polygon ?? []).map(p => houseToSite(site.placement, p))
  if (site.plot && corners.length && corners.some(p => !pointInPolygon(p, site.plot!.polygon) && distanceOutside(p, site.plot!.polygon) > 0.01)) {
    out.push(finding('house_outside_plot', 'warning', 'Huset står delvis utanför tomten. Flytta huset eller kontrollera tomtgränsen.', [site.plot.id]))
  }
  for (const p of site.terrain?.pads ?? []) {
    if (p.polygon.length < 3 || polygonArea(p.polygon) < 0.01 || isSelfIntersecting(p.polygon)) out.push(finding('terrain_invalid', 'warning', 'En markyta går inte ihop och ritas inte.', [p.id]))
  }
  for (const w of site.terrain?.retainingWalls ?? []) {
    if (w.path.length < 2 || w.topZ < w.bottomZ) out.push(finding('terrain_invalid', 'warning', 'En stödmur har fel höjder eller för få punkter och ritas inte.', [w.id]))
  }
  const g = site.terrain?.grid
  if (g && (g.nx < 2 || g.ny < 2 || g.step <= 0 || g.z.length !== g.nx * g.ny)) out.push(finding('terrain_invalid', 'warning', 'Höjdmodellen har fel storlek och ritas inte.', []))
  const st = site.settlement
  if (st) {
    const bad = st.buildings.filter(b => b.polygon.length < 3 || b.height <= 0).length + st.piers.filter(p => !(p.polygon && p.polygon.length > 2) && !(p.centreline && p.centreline.length > 1)).length
    if (bad) out.push(finding('terrain_invalid', 'warning', `${bad} hus eller bryggor i byn går inte ihop och ritas inte.`, [st.id]))
  }
  const d = site.distant
  if (d) {
    if (d.water && (d.water.outline.length < 3 || isSelfIntersecting(d.water.outline))) out.push(finding('distant_invalid', 'warning', 'Sjön eller havet i fjärran går inte ihop och ritas inte.', [d.id]))
    if (d.hills.some(h => h.distance <= 0)) out.push(finding('distant_invalid', 'warning', 'En kulle i fjärran har inget avstånd och ritas inte.', [d.id]))
    for (const i of d.islands ?? []) if (i.outline.length < 3) out.push(finding('distant_invalid', 'warning', 'En ö går inte ihop och ritas inte.', [d.id, i.id]))
  }
  for (const r of site.restrictions) {
    if (r.kind === 'no_build' && r.own !== false && corners.some(p => pointInPolygon(p, r.polygon))) {
      out.push(finding('house_on_no_build', 'warning', `Huset står delvis på mark som inte får bebyggas${r.rule ? ` (${r.rule})` : ''}.`, [r.id]))
    }
  }
  return out
}

function distanceOutside(p: P2, poly: P2[]): number {
  let best = Infinity
  for (let i = 0; i < poly.length; i++) best = Math.min(best, pointSegment(p, poly[i], poly[(i + 1) % poly.length]).d)
  return best
}

function duplicates(ids: Id[]): Id[] {
  const seen = new Set<Id>(), dup = new Set<Id>()
  for (const id of ids) (seen.has(id) ? dup : seen).add(id)
  return [...dup]
}

/** Every provenance in a subtree, with the id of the element that carries it. */
function walkProv(value: unknown, visit: (p: FieldProvenance, ownerId: Id | null, field: string | null) => void, owner: Id | null = null) {
  if (Array.isArray(value)) {
    for (const v of value) walkProv(v, visit, owner)
  } else if (isObj(value)) {
    const id = typeof value.id === 'string' ? value.id : owner
    if (isObj(value.prov) && isObj(value.prov.source)) {
      const p = value.prov as unknown as FieldProvenance & { fields?: Record<string, FieldProvenance> }
      visit(p, id, null)
      for (const f in p.fields ?? {}) visit(p.fields![f], id, f)
    }
    for (const k in value) if (k !== 'prov') walkProv(value[k], visit, id)
  }
}

function validateProvenance(root: unknown, project: Pick<HouseProject, 'documents'>): Finding[] {
  const out: Finding[] = []
  const docs = new Map(project.documents.map(d => [d.id, d]))
  const superseded = new Set<Id>()
  walkProv(root, (p, owner, field) => {
    const ids = owner ? [owner] : []
    const what = field ? ` (fältet ${field})` : ''
    if (!(p.confidence >= 0 && p.confidence <= 1)) {
      out.push(finding('confidence_out_of_range', 'error', `En säkerhetsgrad ligger utanför 0 till 1${what}.`, ids, { data: { confidence: p.confidence } }))
    }
    if (p.status === 'user' && p.source.kind !== 'user') {
      out.push(finding('provenance_inconsistent', 'warning', `En uppgift är märkt som ändrad av dig men har en annan källa${what}.`, ids))
    }
    if (p.status === 'verified' && (p.source.kind === 'default' || p.source.kind === 'ai')) {
      out.push(finding('provenance_inconsistent', 'warning', `En uppgift är märkt som bekräftad men är en gissning${what}.`, ids))
    }
    if (p.source.kind === 'document') {
      const d = docs.get(p.source.documentId)
      if (!d) {
        out.push(finding('dangling_reference', 'error', `En uppgift pekar på ett dokument som inte finns i projektet${what}.`, ids, { data: { missing: p.source.documentId, field: 'documentId' } }))
      } else {
        if (!d.pages.some(pg => pg.index === (p.source as { page: number }).page)) {
          out.push(finding('unknown_page', 'warning', `En uppgift pekar på en sida som inte finns i ${d.fileName}${what}.`, ids, { data: { page: (p.source as { page: number }).page } }))
        }
        if (d.supersededBy && owner) superseded.add(owner)
      }
    }
  })
  if (superseded.size) {
    out.push(finding('superseded_source', 'warning', `${superseded.size} uppgifter kommer från ett dokument som har ersatts av ett nyare. Kontrollera dem mot det nya dokumentet.`, [...superseded]))
  }
  return out
}

function validateDesign(project: HouseProject): Finding[] {
  const out: Finding[] = []
  const house = project.model?.house
  const ideas = project.design.ideas
  if (project.design.activeIdeaId && !ideas.some(i => i.id === project.design.activeIdeaId)) {
    out.push(finding('dangling_reference', 'error', 'Den valda idén finns inte längre.', [], { data: { missing: project.design.activeIdeaId, field: 'activeIdeaId' } }))
  }
  if (project.meta.share.ideaId && !ideas.some(i => i.id === project.meta.share.ideaId)) {
    out.push(finding('orphan_design_reference', 'warning', 'Delningslänken pekar på en idé som inte finns längre.', []))
  }
  if (!house) return out
  const levelIds = new Set(house.levels.map(l => l.id))
  const roomIds = new Set(house.levels.flatMap(l => l.rooms.map(r => r.id)))
  const wallIds = new Set(house.levels.flatMap(l => l.walls.map(w => w.id)))
  const fixtureIds = new Set(house.levels.flatMap(l => l.fixtures.map(f => f.id)))
  const platformIds = new Set(house.exterior.platforms.map(p => p.id))
  for (const idea of ideas) {
    const lost: Id[] = []
    for (const f of idea.furniture) if (!levelIds.has(f.levelId) || (f.roomId && !roomIds.has(f.roomId))) lost.push(f.id)
    for (const id in idea.fixtureOverrides) if (!fixtureIds.has(id)) lost.push(id)
    for (const g of idea.garden) if (g.onPlatformId && !platformIds.has(g.onPlatformId)) lost.push(g.id)
    let surfaces = 0
    for (const s of idea.surfaces) {
      const t = s.target
      const gone =
        (t.kind === 'level_walls' || t.kind === 'level_floor') ? !levelIds.has(t.levelId)
          : (t.kind === 'room_walls' || t.kind === 'room_floor') ? !roomIds.has(t.roomId)
            : t.kind === 'wall_face' ? !wallIds.has(t.wallId)
              : false
      if (gone) surfaces++
    }
    if (lost.length || surfaces) {
      out.push(finding('orphan_design_reference', 'warning',
        `I idén ${idea.name} finns ${lost.length + surfaces} saker som hör till rum eller väggar som har ändrats. De visas inte förrän du placerar dem igen.`,
        lost, { data: { ideaId: idea.id, items: lost.length, surfaces } }))
    }
  }
  return out
}

function validateDocuments(project: HouseProject): Finding[] {
  const out: Finding[] = []
  const ids = new Set(project.documents.map(d => d.id))
  for (const d of project.documents) {
    if (d.supersededBy && !ids.has(d.supersededBy)) {
      out.push(finding('dangling_reference', 'error', `${d.fileName} sägs vara ersatt av ett dokument som inte finns.`, [d.id], { data: { missing: d.supersededBy, field: 'supersededBy' } }))
    }
    for (const pg of d.pages) {
      for (const v of pg.views) {
        if (v.scale && !(v.scale.unitsPerMetre > 0)) {
          out.push(finding('scale_invalid', 'error', `Skalan för ${d.fileName} sidan ${pg.index} är inte ett positivt tal.`, [v.id]))
        }
        if (v.scale && !(v.scale.confidence >= 0 && v.scale.confidence <= 1)) {
          out.push(finding('confidence_out_of_range', 'error', `Säkerhetsgraden för skalan i ${d.fileName} ligger utanför 0 till 1.`, [v.id]))
        }
      }
    }
  }
  return out
}

function validateModel(model: ConfirmedModel, project: HouseProject): Finding[] {
  const out = validateHouse(model.house)
  if (model.site) out.push(...validateSite(model.site, model.house))
  if (model.basedOnAnalysisId && !project.analysis.some(r => r.id === model.basedOnAnalysisId)) {
    out.push(finding('dangling_reference', 'error', 'Modellen bygger på en tolkning som inte finns kvar i projektet.', [], { data: { missing: model.basedOnAnalysisId, field: 'basedOnAnalysisId' } }))
  }
  if (project.meta.share.enabled && !model.scaleConfirmed) {
    out.push(finding('share_without_scale', 'warning', 'Projektet är delat men skalan är inte bekräftad. Bekräfta skalan så att måtten går att lita på.', []))
  }
  return out
}

function bucket(findings: Finding[]): ValidationResult {
  const errors = findings.filter(f => f.severity === 'error')
  return {
    ok: errors.length === 0,
    findings,
    errors,
    warnings: findings.filter(f => f.severity === 'warning'),
    infos: findings.filter(f => f.severity === 'info'),
  }
}

/**
 * Validate a whole project: shape first, then ids, references, geometry, scale and provenance of
 * the model, the documents and the design. Analysis runs are immutable history and are only
 * checked for shape; use validateHouse on a draft before accepting it.
 * Never throws, whatever it is given.
 */
export function validateProject(input: unknown): ValidationResult {
  const shape = checkProjectShape(input)
  if (shape.length) return bucket(shape)
  const project = input as HouseProject
  const out: Finding[] = []
  try {
    if (project.schemaVersion !== SCHEMA_VERSION) {
      out.push(finding('unknown_schema_version', 'error',
        project.schemaVersion > SCHEMA_VERSION
          ? 'Projektet är sparat med en nyare version av appen. Ladda om sidan för att få den senaste versionen.'
          : 'Projektet är sparat i ett äldre format och behöver uppdateras innan det kan öppnas.',
        [], { data: { schemaVersion: project.schemaVersion, supported: SCHEMA_VERSION } }))
    }
    const dup = duplicates([
      ...project.documents.flatMap(d => [d.id, ...d.pages.flatMap(p => p.views.map(v => v.id))]),
      ...collectIds(project.model),
      ...collectIds(project.design.ideas),
    ])
    if (dup.length) {
      out.push(finding('duplicate_id', 'error', `${dup.length} delar av projektet har samma id som en annan del. Projektet behöver läsas in på nytt.`, dup))
    }
    for (const run of project.analysis) {
      const d = duplicates(collectIds(run.house).concat(collectIds(run.site)))
      if (d.length) out.push(finding('duplicate_id', 'error', 'En tolkning innehåller delar med samma id.', d, { data: { runId: run.id } }))
    }
    out.push(...validateDocuments(project))
    if (project.model) {
      out.push(...validateModel(project.model, project))
      out.push(...validateProvenance(project.model, project))
    }
    out.push(...validateDesign(project))
  } catch (e) {
    out.push(finding('malformed', 'error', 'Projektet gick inte att kontrollera. Något i filen har fel form.', [], { data: { error: String(e) } }))
  }
  return bucket(out)
}

/** Throws with the Swedish messages when the project has errors. For load paths that cannot go on. */
export function assertValidProject(input: unknown): asserts input is HouseProject {
  const r = validateProject(input)
  if (!r.ok) throw new Error(`Ogiltigt projekt:\n${r.errors.map(e => `- ${e.message}`).join('\n')}`)
}

/** Findings grouped for a summary line: how many of each severity. */
export function countFindings(findings: Finding[]): Record<Severity, number> {
  const c: Record<Severity, number> = { error: 0, warning: 0, info: 0 }
  for (const f of findings) c[f.severity]++
  return c
}
