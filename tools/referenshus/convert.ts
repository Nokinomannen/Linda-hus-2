// Converts the hand-made data files of the private reference house into one anonymised
// HouseProject ("Exempelhuset"). Pure: takes parsed JSON, returns a project. The CLI that reads
// and writes files is tools/convert-referenshus.ts.
//
// Privacy: no free text from the source is copied. Names of people, the address, cadastral
// references, the street name and document names never reach the output; assertAnonymous()
// checks that before anything is returned.
import {
  SCHEMA_VERSION, bboxOf, guessRoomType, polygonArea, projectOnWall, roundTo, sequentialIds, unitsPerMetreFromPaperScale, wallAt, wallDir, wallLength,
  type DocumentFile, type Finding, type Fixture, type FurnitureItem, type HouseModel, type HouseProject, type Id, type Level, type Opening,
  type OpeningKind, type P2, type P3, type Provenance, type RoofBody, type Room, type SiteModel, type Wall, type WallKind,
} from '../../app/src/core/model/index'

// ---------------------------------------------------------------------------------------------
// The source files, as far as the converter reads them
// ---------------------------------------------------------------------------------------------

type SrcStatus = 'verified' | 'derived' | 'estimate' | 'assumption' | 'unclear'
interface Sourced { source?: string; status?: SrcStatus }

interface SrcWall { a: P2; b: P2; thickness: number; kind: 'yttervägg' | 'innervägg' | 'fotvägg' }
interface SrcOpening { kind: string; at: P2; width: number; wall_index: number | null; optional?: boolean }
interface SrcFloor {
  name: string
  walls: SrcWall[]
  openings: SrcOpening[]
  rooms: { name: string; at: P2; polygon?: P2[] }[]
  columns?: { at: P2; size: [number, number] }[] | null
}
interface SrcWalls extends Sourced { floors: SrcFloor[]; stair: { floor: string; polygon: P2[]; railings?: [P2, P2][] }[] }
interface SrcRoomFact extends Sourced { id: string; name: string; floor: string; area_m2: number | null; dimensions?: string }
interface SrcItem extends Sourced {
  id: string; floor: string; type: string; name: string; at: P2; size: [number, number]; rotation_deg: number; height: number
  elevation: number; furniture: boolean; height_status?: SrcStatus; shape?: string
  shelves?: number[]; shelf_spans?: [number, number][]; board_thickness?: number; mount?: string; light?: { lumen: number; kelvin: number }
}
interface SrcFixtures extends Sourced {
  items: SrcItem[]
  stair?: { floor_from: string; floor_to: string; riser_count?: number; steps: { polygon: P2[]; top: number }[]; post?: { polygon: P2[] } } | null
}
interface SrcExtOpening extends Sourced {
  floor: string; at: P2; kind: string; width: number; sill: number; head: number; shape?: string; outline?: P2[]; panes?: number
  frame_width?: number; glazing?: { type: string; width?: number; height?: number; bottom?: number }
  bottom_above_ground?: number; top_above_ground?: number
}
interface SrcExterior extends Sourced {
  levels: {
    ff_entreplan: number; ff_ovanvaning: number; ceiling_entreplan: number; eave_line: number; ridge: number; collar_ceiling: number
    knee_wall_height: number; soffit?: number; floor_structure?: number
  }
  roof: {
    pitch_deg: number; ridge_axis: 'x' | 'y'; ridge_y: number; eave_overhang: number; gable_overhang: number; thickness_vertical: number
    soffit?: number; x_range: [number, number]; south_slope_x_range?: [number, number]
  } & Sourced
  dormers?: ({ x0: number; x1: number; face_y: number; wall_top: number; roof_pitch_deg: number; eave_height: number; ridge_y: number; roof_thickness?: number; eave_overhang?: number; roof_type?: string } & Sourced)[]
  chimney?: { at: P2; size: [number, number]; shape?: string; bottom: number; top: number } & Sourced
  balcony?: { polygon: P2[]; floor_level: number; slab_underside?: number; railing_height: number; railing_bottom?: number; railing_edges?: [P2, P2][] } & Sourced
  openings?: SrcExtOpening[]
  materials?: Record<string, string>
  gutters?: { runs: { from: P2; to: P2; height: number }[]; downpipes: { at: P2; top: number }[]; diameter?: number } & Sourced
  facade_lamps?: { count: number } & Sourced
}
interface SrcModel {
  north_deg?: number
  plot: { polygon: P2[]; neighbours?: { name: string }[] } & Sourced
  buildable?: { polygon: P2[] } & Sourced
  house: { footprint: P2[] } & Sourced
  placement?: { offset: P2; decided?: { by?: string } }
}
interface SrcSite extends Sourced {
  ground?: { reference_rh2000?: number; spot_heights?: ({ at: P2; z: number } & Sourced)[]; contours?: ({ z: number; points: P2[]; closed: boolean } & Sourced)[] }
  buildings?: ({ kind: string; polygon: P2[]; height_assumed?: number; roof_assumed?: string; long_axis_deg?: number; fastighet?: string } & Sourced)[]
  boundaries?: ({ points: P2[]; clipped?: boolean; fastighet?: string } & Sourced)[]
  fences?: ({ points: P2[]; height_assumed: number; fastighet?: string } & Sourced)[]
  hedges?: ({ points: P2[]; height_assumed: number; width_assumed?: number; fastighet?: string } & Sourced)[]
  walls?: ({ points: P2[]; height_assumed: number; fastighet?: string } & Sourced)[]
  roads?: ({ name?: string; kind: string; polygon?: P2[]; edges?: P2[][]; surface_assumed?: string; fastighet?: string } & Sourced)[]
  trees?: ({ at: P2; kind: string; type?: string; height_assumed: number; crown_diameter_assumed?: number; fastighet?: string } & Sourced)[]
  landcover?: ({ kind: string; points: P2[]; closed: boolean } & Sourced)[]
  prickmark?: { polygon: P2[]; fastighet?: string; neighbours?: { polygon: P2[]; fastighet?: string }[] } & Sourced
}
interface SrcTillagg {
  rooms?: ({ id: string; name: string; floor: string; polygon: P2[]; at: P2; area_m2?: number; dimensions?: string; ceiling?: { vertices: P3[]; triangles: [number, number, number][] } })[]
  walls?: ({ id: string; floor: string; a: P2; b: P2; thickness: number; kind: SrcWall['kind']; height?: number; top_profile?: [number, number][] })[]
  openings?: ({ id: string; floor: string; wall: string | null; kind: string; at: P2; width: number; sill: number; head: number; swing?: { hinge: P2; toward: P2; drawn_open_deg?: number }; default_open?: boolean })[]
  items?: SrcItem[]
  choices?: { id: string; floor?: string; opening_at?: P2; look?: string; decided?: { by?: string } }[]
}

export interface ReferenshusSource {
  model: SrcModel
  walls: SrcWalls
  rooms: SrcRoomFact[]
  fixtures: SrcFixtures | null
  exterior: SrcExterior
  site: SrcSite | null
  tillagg: SrcTillagg | null
}

export interface ConvertOptions {
  /** full: plot and surroundings. plot: only the plot and its restrictions. none: no site at all. */
  site?: 'full' | 'plot' | 'none'
}

// Fixed, so the sample is byte-identical every time it is regenerated.
const NOW = '2026-11-10T00:00:00Z'
const DOC_PLAN = 'doc_planritning'
const DOC_FACADE = 'doc_fasadritning'
const DOC_MAP = 'doc_tomtkarta'
const LEVEL_IDS = ['lvl_entreplan', 'lvl_ovanvaning']

const WALL_KIND: Record<SrcWall['kind'], WallKind> = { yttervägg: 'exterior', innervägg: 'interior', fotvägg: 'knee' }
const OPENING_KIND: Record<string, OpeningKind> = {
  dörr: 'door', pardörr: 'double_door', skjutdörr: 'sliding_door', fönster: 'window', öppning: 'opening', glasparti: 'glazed_wall',
}
/** sill and head the old loader assumed when the facade drawing says nothing (three/building.ts DEFAULT_SILL) */
const LEGACY_SILL_HEAD: Record<string, [number, number]> = {
  fönster: [0.9, 2.1], dörr: [0, 2.1], pardörr: [0, 2.1], skjutdörr: [0, 2.1], öppning: [0, 2.1], glasparti: [0, 2.1], takfönster: [0, 0],
}

const r6 = (v: number) => roundTo(v, 6)

// ---------- provenance ----------

function docProv(documentId: Id, status: SrcStatus | undefined): Provenance {
  const source = { kind: 'document' as const, documentId, page: 1 }
  switch (status ?? 'derived') {
    case 'verified': return { source, status: 'verified', confidence: 1, basis: 'printed' }
    case 'derived': return { source, status: 'verified', confidence: 0.9, basis: 'measured' }
    case 'unclear': return { source, status: 'assumed', confidence: 0.3, basis: 'inferred' }
    default: return { source, status: 'assumed', confidence: 0.5, basis: 'inferred' }
  }
}
const assumed = (rule: string) => ({ source: { kind: 'default' as const, rule }, status: 'assumed' as const, confidence: 0.5 })
/** decided by the family but not in the drawings: the decision is the user's, the geometry is assumed */
const decided = (): Provenance => ({ source: { kind: 'user' }, status: 'assumed', confidence: 0.5 })
const NOT_DRAWN = ['not_drawn']

// ---------------------------------------------------------------------------------------------
// The old loader's wall merge, kept as it was (three/building.ts mergeDoorGaps): the source file
// splits walls at doors, the model has one wall per straight run.
// ---------------------------------------------------------------------------------------------

interface MWall { id: string; a: P2; b: P2; thickness: number; kind: SrcWall['kind'] }
interface MOpening {
  id: string; wallId: string | null; kind: string; at: P2; width: number; sill: number; head: number; optional?: boolean
  ext?: SrcExtOpening
}

const add = (a: P2, b: P2): P2 => [a[0] + b[0], a[1] + b[1]]
const mul = (a: P2, k: number): P2 => [a[0] * k, a[1] * k]
const cross = (a: P2, b: P2) => a[0] * b[1] - a[1] * b[0]

function mergeDoorGaps(prefix: string, rawWalls: SrcWall[], rawOpenings: SrcOpening[]) {
  const ws: (MWall | null)[] = rawWalls.map((w, i) => ({ id: `${prefix}w${i}`, a: [...w.a] as P2, b: [...w.b] as P2, thickness: w.thickness, kind: w.kind }))
  const alias = new Map<number, number>()
  const resolve = (i: number) => { while (alias.has(i)) i = alias.get(i)!; return i }

  rawOpenings.forEach(o => {
    if (o.kind === 'fönster' || o.wall_index == null || o.optional) return
    const wi = resolve(o.wall_index)
    const w = ws[wi]
    if (!w) return
    const u = wallDir(w)
    const L = wallLength(w)
    const { s } = projectOnWall(w, o.at)
    const lo = s - o.width / 2, hi = s + o.width / 2
    if (lo >= -0.01 && hi <= L + 0.01) return // already inside a merged wall
    const after = hi > L
    const farEdge = after ? hi : lo
    // a collinear piece that continues on the other side of the gap
    let partner = -1
    ws.forEach((p, j) => {
      if (!p || j === wi || Math.abs(p.thickness - w.thickness) > 0.005) return
      if (Math.abs(cross(u, wallDir(p))) > 0.01) return
      if (Math.abs(projectOnWall(w, p.a).off) > 0.02) return
      for (const end of [p.a, p.b]) {
        const se = projectOnWall(w, end).s
        if (Math.abs(se - farEdge) < 0.2) partner = j
      }
    })
    if (partner >= 0) {
      const p = ws[partner]!
      const ends = [w.a, w.b, p.a, p.b].map(e => ({ e, s: projectOnWall(w, e).s }))
      ends.sort((x, y) => x.s - y.s)
      ws[wi] = { ...w, a: ends[0].e, b: ends[3].e }
      ws[partner] = null
      alias.set(partner, wi)
    } else if (after) {
      ws[wi] = { ...w, b: add(w.a, mul(u, hi)) }
    } else {
      ws[wi] = { ...w, a: add(w.a, mul(u, lo)) }
    }
  })

  const walls = ws.filter((w): w is MWall => !!w)
  const openings: MOpening[] = rawOpenings.map((o, j) => {
    const kind = o.kind === 'fönster' && o.wall_index == null && prefix === 'O' ? 'takfönster' : o.kind
    const wi = o.wall_index == null ? null : resolve(o.wall_index)
    const [sill, head] = LEGACY_SILL_HEAD[kind]
    return { id: `${prefix}o${j}`, wallId: wi == null ? null : ws[wi]?.id ?? null, kind, at: [...o.at] as P2, width: o.width, sill, head, optional: o.optional }
  })
  return { walls, openings }
}

/** The wall an opening without one lies in, if any (three/building.ts attach). */
function attach(o: MOpening, ws: MWall[]): MOpening {
  if (o.wallId || o.kind === 'takfönster') return o
  let best: { id: string; d: number } | null = null
  for (const w of ws) {
    const { s, off } = projectOnWall(w, o.at)
    if (s < -0.05 || s > wallLength(w) + 0.05) continue
    const d = Math.abs(off)
    if (d <= w.thickness / 2 + 0.06 && (!best || d < best.d)) best = { id: w.id, d }
  }
  return best ? { ...o, wallId: best.id } : o
}

// ---------- rooms.json facts for a drawn label (three/building.ts roomFor) ----------

function dimsOf(t: string | undefined): [number, number] | null {
  const m = t?.match(/(\d+)\s*×\s*(\d+)/)
  return m ? [Number(m[1]) / 1000, Number(m[2]) / 1000] : null
}

function misfit(fact: SrcRoomFact, poly: P2[]) {
  const bb = bboxOf(poly), w = bb.maxX - bb.minX, d = bb.maxY - bb.minY
  const dims = dimsOf(fact.dimensions)
  if (dims) return Math.min(Math.abs(w - dims[0]) + Math.abs(d - dims[1]), Math.abs(w - dims[1]) + Math.abs(d - dims[0]))
  return fact.area_m2 == null ? Infinity : Math.abs(polygonArea(poly) - fact.area_m2)
}

function roomFact(facts: SrcRoomFact[], floor: string, name: string, poly?: P2[]): SrcRoomFact | undefined {
  const exact = facts.find(f => f.floor === floor && f.name === name)
  const loose = facts.filter(f => f.floor === floor && (f.name.startsWith(name) || name.startsWith(f.name)))
  return exact ?? (poly && loose.length > 1 ? loose.reduce((x, y) => (misfit(y, poly) < misfit(x, poly) ? y : x)) : loose[0])
}

// ---------------------------------------------------------------------------------------------
// Conversion
// ---------------------------------------------------------------------------------------------

export function convertReferenshus(src: ReferenshusSource, opts: ConvertOptions = {}): HouseProject {
  const ids = sequentialIds('ex')
  const ex = src.exterior
  const fp = src.model.house.footprint
  const bb = bboxOf(fp)
  /** the house frame's origin in the source frame: the min corner of the footprint's bounding box */
  const origin: P2 = [bb.minX, bb.minY]
  const h = (p: P2): P2 => [r6(p[0] - origin[0]), r6(p[1] - origin[1])]
  const hAll = (ps: P2[]) => ps.map(h)
  const hx = (x: number) => r6(x - origin[0])
  const hy = (y: number) => r6(y - origin[1])

  const planProv = (status?: SrcStatus) => docProv(DOC_PLAN, status)
  const facadeProv = (status?: SrcStatus) => docProv(DOC_FACADE, status)
  const mapProv = (status?: SrcStatus) => docProv(DOC_MAP, status)

  const ff = [ex.levels.ff_entreplan, ex.levels.ff_ovanvaning]
  const floorNames = src.walls.floors.map(f => f.name)
  const levelIdOf = (floor: string) => LEVEL_IDS[floorNames.indexOf(floor)]

  // ---------- levels ----------
  const skylights: HouseModel['skylights'] = []
  const levels: Level[] = src.walls.floors.map((wf, fi) => {
    const prefix = fi === 0 ? 'E' : 'O'
    const merged = mergeDoorGaps(prefix, wf.walls, wf.openings)
    const extOpenings = (ex.openings ?? []).filter(o => o.floor === wf.name)
    let openings: MOpening[] = merged.openings.map(o => {
      const m = extOpenings.find(e => Math.hypot(e.at[0] - o.at[0], e.at[1] - o.at[1]) < 0.15)
      return m ? { ...o, sill: m.sill, head: m.head, kind: m.kind ?? o.kind, ext: m } : o
    })
    for (const e of extOpenings) {
      if (openings.some(o => Math.hypot(e.at[0] - o.at[0], e.at[1] - o.at[1]) < 0.15)) continue
      openings.push({ id: `${prefix}x${openings.length}`, wallId: null, kind: e.kind, at: e.at, width: e.width, sill: e.sill, head: e.head, ext: e })
    }
    openings = openings.map(o => attach(o, merged.walls))

    const level: Level = {
      id: LEVEL_IDS[fi],
      prov: {
        ...facadeProv(ex.status),
        fields: fi === 0 ? { slabThickness: assumed('level.slabThickness') } : undefined,
      },
      name: wf.name,
      kind: fi === 0 ? 'storey' : 'attic',
      elevation: ff[fi],
      ceilingHeight: r6(fi === 0 ? ex.levels.ceiling_entreplan - ff[0] : ex.levels.collar_ceiling - ff[1]),
      slabThickness: ex.levels.floor_structure ?? 0.3,
      walls: [],
      openings: [],
      rooms: [],
      dividers: [],
      columns: [],
      fixtures: [],
    }
    if (!level.prov.fields) delete level.prov.fields

    // walls
    for (const w of merged.walls) {
      const wall: Wall = { id: w.id, prov: planProv(src.walls.status), a: h(w.a), b: h(w.b), thickness: w.thickness, kind: WALL_KIND[w.kind] }
      if (w.kind === 'fotvägg') {
        wall.height = ex.levels.knee_wall_height
        wall.prov.fields = { height: facadeProv(ex.status) }
      }
      level.walls.push(wall)
    }
    for (const w of (src.tillagg?.walls ?? []).filter(x => x.floor === wf.name)) {
      level.walls.push({
        id: w.id, prov: decided(), tags: NOT_DRAWN, a: h(w.a), b: h(w.b), thickness: w.thickness, kind: WALL_KIND[w.kind],
        ...(w.height !== undefined ? { height: w.height } : {}),
        ...(w.top_profile ? { topProfile: w.top_profile } : {}),
      })
    }

    // openings: on a wall, in the roof, or a passage where no wall stands
    const wallOf = (id: string) => level.walls.find(w => w.id === id)!
    /** the two ends of something without a wall, along whichever axis lets both ends meet walls */
    const span = (at: P2, width: number): [P2, P2] => {
      for (const dir of [[1, 0], [0, 1]] as P2[]) {
        const a = add(at, mul(dir, -width / 2)), b = add(at, mul(dir, width / 2))
        if (wallAt(level, a) && wallAt(level, b)) return [a, b]
      }
      throw new Error(`Cannot tell which way the wall-less opening at ${at} runs`)
    }
    const hostOpening = (o: MOpening, wall: Wall, prov: Provenance, extra: Partial<Opening> = {}): Opening => {
      const kind = OPENING_KIND[o.kind]
      if (!kind) throw new Error(`Unknown opening kind ${o.kind}`)
      const e = o.ext
      if (e) prov.fields = { ...prov.fields, sill: facadeProv(e.status), head: facadeProv(e.status) }
      else if (prov.source.kind === 'document') prov.fields = { ...prov.fields, sill: assumed(kind === 'window' ? 'window.sill' : 'door.sill'), head: assumed(kind === 'window' ? 'window.head' : 'door.head') }
      const out: Opening = {
        id: o.id, prov, kind, wallId: wall.id, offset: r6(projectOnWall(wall, h(o.at)).s), width: o.width, sill: o.sill, head: o.head,
        ...(o.optional ? { optional: true } : {}),
        ...extra,
      }
      if (e?.panes) out.panes = e.panes
      if (e?.frame_width) out.frameWidth = e.frame_width
      if (e?.glazing) {
        const g = e.glazing
        out.glazing = {
          type: g.type === 'helglasad' ? 'full' : 'strip',
          ...(g.width !== undefined ? { width: g.width } : {}),
          ...(g.height !== undefined ? { height: g.height } : {}),
          ...(g.bottom !== undefined ? { bottom: g.bottom } : {}),
        }
      }
      if (e?.outline) {
        // the source gives [coordinate along the facade, height]; the model wants [distance from the wall's a, height]
        const alongY = Math.abs(wall.a[0] - wall.b[0]) < 1e-9
        out.outline = e.outline.map(([c, z]) => [r6(projectOnWall(wall, alongY ? [wall.a[0], hy(c)] : [hx(c), wall.a[1]]).s), z])
      }
      return out
    }
    for (const o of openings) {
      if (o.kind === 'takfönster') {
        skylights.push({
          id: o.id, prov: { ...planProv(src.walls.status), ...(o.ext ? { fields: { bottomZ: facadeProv(o.ext.status), topZ: facadeProv(o.ext.status) } } : {}) },
          levelId: level.id, roofBodyId: 'roof_main', at: h(o.at), width: o.width, depth: o.width,
          ...(o.ext?.bottom_above_ground !== undefined ? { bottomZ: o.ext.bottom_above_ground } : {}),
          ...(o.ext?.top_above_ground !== undefined ? { topZ: o.ext.top_above_ground } : {}),
        })
      } else if (o.wallId) {
        level.openings.push(hostOpening(o, wallOf(o.wallId), planProv(src.walls.status)))
      } else if (o.kind === 'öppning') {
        // a printed passage where no wall is drawn: a room boundary, nothing to build
        const [a, b] = span(h(o.at), o.width)
        level.dividers.push({ id: o.id, prov: planProv(src.walls.status), a: [r6(a[0]), r6(a[1])], b: [r6(b[0]), r6(b[1])] })
      } else {
        // doors drawn between two wall ends with no wall in the line: a wall that is all door
        const [a, b] = span(h(o.at), o.width)
        const host: Wall = {
          id: `${o.id}-vagg`,
          prov: { ...planProv(src.walls.status), fields: { thickness: assumed('wall.thickness.interior') } },
          tags: ['host_only'],
          a: [r6(a[0]), r6(a[1])], b: [r6(b[0]), r6(b[1])], thickness: 0.1, kind: 'interior', height: o.head,
        }
        level.walls.push(host)
        level.openings.push(hostOpening(o, host, planProv(src.walls.status)))
      }
    }
    for (const o of (src.tillagg?.openings ?? []).filter(x => x.floor === wf.name)) {
      const wall = o.wall ? wallOf(o.wall) : wallAt(level, h(o.at))
      if (!wall) throw new Error(`Addition ${o.id} has no wall`)
      const extra: Partial<Opening> = {}
      if (o.swing) {
        const hinge = h(o.swing.hinge)
        const nearA = Math.hypot(hinge[0] - wall.a[0], hinge[1] - wall.a[1]) <= Math.hypot(hinge[0] - wall.b[0], hinge[1] - wall.b[1])
        const left: P2 = [-wallDir(wall)[1], wallDir(wall)[0]]
        extra.swing = {
          hinge: nearA ? 'a' : 'b',
          side: left[0] * o.swing.toward[0] + left[1] * o.swing.toward[1] >= 0 ? 'left' : 'right',
          ...(o.swing.drawn_open_deg !== undefined ? { drawnOpenDeg: o.swing.drawn_open_deg } : {}),
        }
      }
      if (o.default_open !== undefined) extra.defaultOpen = o.default_open
      level.openings.push({ ...hostOpening({ id: o.id, wallId: wall.id, kind: o.kind, at: o.at, width: o.width, sill: o.sill, head: o.head }, wall, decided(), extra), tags: NOT_DRAWN })
    }

    // rooms: a label the drawing repeats takes the name of its own entry in rooms.json
    const facts = wf.rooms.map(r => roomFact(src.rooms, wf.name, r.name, r.polygon))
    wf.rooms.forEach((r, i) => {
      const twins = wf.rooms.filter(q => q.name === r.name)
      const own = facts[i]?.name
      const name = twins.length < 2 ? r.name
        : own && wf.rooms.every((q, j) => j === i || q.name !== r.name || facts[j]?.name !== own) ? own : `${r.name} ${twins.indexOf(r) + 1}`
      const fact = facts[i]
      const type = guessRoomType(name)
      const room: Room = { id: fact?.id ?? ids('room'), prov: planProv(src.walls.status), name, type, labelAt: h(r.at) }
      if (r.polygon) room.polygon = hAll(r.polygon)
      if (type === 'balcony') room.outdoor = true
      if (fact?.area_m2 != null) {
        room.statedAreaM2 = fact.area_m2
        room.prov.fields = { statedAreaM2: planProv(fact.status) }
      }
      if (fact?.dimensions) room.statedDimensions = fact.dimensions
      level.rooms.push(room)
    })
    for (const r of (src.tillagg?.rooms ?? []).filter(x => x.floor === wf.name)) {
      level.rooms.push({
        id: r.id, prov: decided(), tags: NOT_DRAWN, name: r.name, type: guessRoomType(r.name), labelAt: h(r.at), polygon: hAll(r.polygon),
        ...(r.area_m2 !== undefined ? { statedAreaM2: r.area_m2 } : {}),
        ...(r.dimensions ? { statedDimensions: r.dimensions } : {}),
        ...(r.ceiling ? { ceiling: { vertices: r.ceiling.vertices.map(([x, y, z]) => [hx(x), hy(y), z] as P3), triangles: r.ceiling.triangles } } : {}),
      })
    }

    for (const c of wf.columns ?? []) level.columns.push({ id: ids('col'), prov: planProv(src.walls.status), at: h(c.at), size: c.size, shape: 'rect' })
    return level
  })

  // ---------- fittings (model) and loose furniture (design) ----------
  const furniture: FurnitureItem[] = []
  const placeItem = (it: SrcItem, addition: boolean) => {
    const levelId = levelIdOf(it.floor)
    const pose = { at: h(it.at), rotationDeg: it.rotation_deg, elevation: it.elevation }
    const shape = it.shape?.startsWith('rund') ? ('round' as const) : undefined
    if (it.furniture) {
      furniture.push({ id: it.id, catalogId: it.type, name: it.name, levelId, pose, size: it.size, height: it.height, ...(shape ? { shape } : {}), placedBy: 'drawing' })
      return
    }
    const prov: Provenance = addition ? decided() : planProv(it.status)
    if (!addition && it.height_status && it.height_status !== 'verified' && it.height_status !== 'derived') prov.fields = { height: assumed('catalog.height') }
    const params: Record<string, unknown> = {}
    if (it.shelves) params.shelves = it.shelves
    if (it.shelf_spans) params.shelfSpans = it.shelf_spans
    if (it.board_thickness !== undefined) params.boardThickness = it.board_thickness
    if (it.mount) params.mount = it.mount
    if (it.light) params.light = it.light
    const f: Fixture = {
      id: it.id, prov, ...(addition ? { tags: NOT_DRAWN } : {}), catalogId: it.type, name: it.name, pose, size: it.size, height: it.height,
      ...(shape ? { shape } : {}),
      ...(Object.keys(params).length ? { params } : {}),
    }
    levels.find(l => l.id === levelId)!.fixtures.push(f)
  }
  for (const it of src.fixtures?.items ?? []) placeItem(it, false)
  for (const it of src.tillagg?.items ?? []) placeItem(it, true)

  // the pantry under the stair is closed towards the lower flight by the stair's centre post, not by a wall
  const post = src.fixtures?.stair?.post?.polygon
  const pantryWall = levels[0].walls.find(w => w.id === 'skafferi-vagg-ost')
  const pantryFront = levels[0].walls.find(w => w.id === 'skafferi-front')
  if (post && pantryWall && pantryFront) {
    const x = pantryWall.a[0]
    const yFront = pantryFront.a[1]
    const yWall = Math.min(pantryWall.a[1], pantryWall.b[1])
    levels[0].dividers.push({ id: 'skafferi-mittvang', prov: decided(), tags: NOT_DRAWN, a: [x, yFront], b: [x, yWall] })
  }

  // the chosen front door's look
  const door = src.tillagg?.choices?.find(c => c.id === 'entredorr' && c.opening_at && c.look)
  if (door) {
    const level = levels.find(l => l.id === levelIdOf(door.floor ?? floorNames[0]))!
    const at = h(door.opening_at!)
    const o = level.openings.find(x => {
      const w = level.walls.find(q => q.id === x.wallId)!
      const c = add(w.a, mul(wallDir(w), x.offset))
      return Math.hypot(c[0] - at[0], c[1] - at[1]) < 0.15
    })
    if (o) {
      o.style = door.look
      o.prov.fields = { ...o.prov.fields, style: { source: { kind: 'user' }, status: 'user', confidence: 1 } }
    }
  }

  // ---------- stair ----------
  const stairs: HouseModel['stairs'] = []
  const st = src.fixtures?.stair
  const upperWell = src.walls.stair.find(s => s.floor === floorNames[1])
  if (st && upperWell) {
    stairs.push({
      id: 'trappa', prov: planProv(src.fixtures?.status),
      fromLevelId: levelIdOf(st.floor_from), toLevelId: levelIdOf(st.floor_to),
      ...(st.riser_count ? { riserCount: st.riser_count } : {}),
      well: hAll(upperWell.polygon),
      geometry: { kind: 'explicit', steps: st.steps.map(s => ({ polygon: hAll(s.polygon), top: s.top })), ...(st.post ? { post: hAll(st.post.polygon) } : {}) },
      ...(upperWell.railings ? { railings: upperWell.railings.map(([a, b]) => [h(a), h(b)] as [P2, P2]) } : {}),
    })
  }

  // ---------- roof ----------
  const roofBodies: RoofBody[] = []
  const alongX = ex.roof.ridge_axis === 'x'
  const main: RoofBody = {
    id: 'roof_main', prov: facadeProv(ex.roof.status), role: 'main', shape: 'gable',
    outline: [[0, 0], [hx(bb.maxX), 0], [hx(bb.maxX), hy(bb.maxY)], [0, hy(bb.maxY)]],
    ridgeDeg: alongX ? 0 : 90,
    pitchDeg: ex.roof.pitch_deg,
    eaveHeight: ex.levels.eave_line,
    overhang: { eave: ex.roof.eave_overhang, gable: ex.roof.gable_overhang },
    thickness: ex.roof.thickness_vertical,
    ceilingCapZ: ex.levels.collar_ceiling,
    ...(ex.roof.soffit !== undefined ? { soffitZ: ex.roof.soffit } : {}),
    cutouts: [],
  }
  // where the south slope is missing (the balcony cut into the roof), from the facade to the ridge
  const cut = ex.roof.south_slope_x_range
  if (alongX && cut && cut[0] > bb.minX + 1e-6) {
    main.cutouts.push([[0, 0], [hx(cut[0]), 0], [hx(cut[0]), hy(ex.roof.ridge_y)], [0, hy(ex.roof.ridge_y)]])
  }
  roofBodies.push(main)
  for (const d of ex.dormers ?? []) {
    roofBodies.push({
      id: ids('roof'), prov: facadeProv(d.status), role: 'dormer', shape: d.roof_type === 'pulpet' ? 'shed' : 'gable',
      outline: [[hx(d.x0), hy(d.face_y)], [hx(d.x1), hy(d.face_y)], [hx(d.x1), hy(d.ridge_y)], [hx(d.x0), hy(d.ridge_y)]],
      ridgeDeg: 0,
      pitchDeg: d.roof_pitch_deg,
      eaveHeight: d.eave_height,
      // the face is on the -y side, which is to the right of the ridge direction +x
      lowSide: d.face_y < d.ridge_y ? 'right' : 'left',
      overhang: { eave: d.eave_overhang ?? 0, gable: 0 },
      thickness: d.roof_thickness ?? ex.roof.thickness_vertical,
      wallTopZ: d.wall_top,
      cutouts: [],
    })
  }

  // ---------- exterior ----------
  const exterior: HouseModel['exterior'] = { platforms: [], chimneys: [], materials: {} }
  if (ex.balcony) {
    const b = ex.balcony
    exterior.platforms.push({
      id: ids('plat'), prov: facadeProv(b.status), kind: 'balcony', levelId: LEVEL_IDS[1], polygon: hAll(b.polygon), floorZ: b.floor_level,
      ...(b.slab_underside !== undefined ? { slabThickness: r6(b.floor_level - b.slab_underside) } : {}),
      railing: { height: b.railing_height, ...(b.railing_bottom !== undefined ? { bottom: b.railing_bottom } : {}), edges: (b.railing_edges ?? []).map(([p, q]) => [h(p), h(q)] as [P2, P2]), style: 'slats' },
    })
  }
  if (ex.chimney) {
    const c = ex.chimney
    exterior.chimneys.push({ id: ids('chim'), prov: facadeProv(c.status), at: h(c.at), size: c.size, shape: c.shape?.startsWith('rund') ? 'round' : 'rect', bottomZ: c.bottom, topZ: c.top })
  }
  if (ex.gutters) {
    const g = ex.gutters
    exterior.gutters = {
      id: ids('gut'), prov: facadeProv(g.status),
      runs: g.runs.map(run => ({ from: h(run.from), to: h(run.to), z: run.height })),
      downpipes: g.downpipes.map(p => ({ at: h(p.at), topZ: p.top })),
      ...(g.diameter !== undefined ? { diameter: g.diameter } : {}),
    }
  }
  if (ex.facade_lamps) {
    // only the number is known, from an agreement that is not part of the sample
    exterior.lamps = Array.from({ length: ex.facade_lamps.count }, () => ({ id: ids('lamp'), prov: { source: { kind: 'user' as const }, status: 'verified' as const, confidence: 1 } }))
  }
  const MATERIAL_KEY: Record<string, keyof HouseModel['exterior']['materials']> = {
    roof: 'roof', facade: 'facade', plinth: 'plinth', window_frame: 'frames', gutter: 'gutters', flashing: 'flashing', railing: 'railing', door: 'door',
  }
  for (const [k, color] of Object.entries(ex.materials ?? {})) if (MATERIAL_KEY[k]) exterior.materials[MATERIAL_KEY[k]] = { color }
  // the drawing names the materials; the exact colours are an interpretation
  exterior.materialsProv = { source: { kind: 'document', documentId: DOC_FACADE, page: 1 }, status: 'verified', confidence: 0.7, basis: 'inferred' }

  const house: HouseModel = {
    frame: { unit: 'm', axes: 'x_right_y_up_z_up', origin: 'footprint_min_corner', zero: 'ground_at_facade', northDeg: null },
    footprint: { id: ids('out'), prov: mapProv(src.model.house.status), polygon: hAll(fp) },
    levels,
    stairs,
    roofBodies,
    skylights,
    exterior,
  }

  // ---------- site ----------
  const mode = opts.site ?? 'full'
  let site: SiteModel | null = null
  if (mode !== 'none') {
    const offset = src.model.placement?.offset ?? [0, 0]
    const moved = offset[0] !== 0 || offset[1] !== 0
    const s = src.site
    const full = mode === 'full' && !!s
    const heightProv = (base: Provenance, rule: string): Provenance => ({ ...base, fields: { height: assumed(rule) } })
    site = {
      frame: { unit: 'm', axes: 'x_right_y_up_z_up', origin: 'plot_sw_corner', northDeg: src.model.north_deg ?? 0 },
      placement: {
        position: [r6(origin[0] + offset[0]), r6(origin[1] + offset[1])],
        rotationDeg: 0,
        elevation: 0,
        prov: moved ? { source: { kind: 'user' }, status: 'user', confidence: 1 } : mapProv(src.model.house.status),
        ...(moved ? { asDrawn: { position: [origin[0], origin[1]], rotationDeg: 0 } } : {}),
      },
      plot: { id: ids('plot'), prov: mapProv(src.model.plot.status), polygon: src.model.plot.polygon },
      restrictions: [
        ...(src.model.buildable ? [{ id: ids('site'), prov: mapProv(src.model.buildable.status), kind: 'buildable' as const, polygon: src.model.buildable.polygon, own: true }] : []),
        ...(s?.prickmark ? [{ id: ids('site'), prov: mapProv(s.prickmark.status), kind: 'no_build' as const, polygon: s.prickmark.polygon, own: true }] : []),
        ...(full ? (s!.prickmark?.neighbours ?? []).map(n => ({ id: ids('site'), prov: mapProv(s!.prickmark!.status), kind: 'no_build' as const, polygon: n.polygon, own: false })) : []),
      ],
      parcels: full ? (s!.boundaries ?? []).map(b => ({ id: ids('site'), prov: mapProv(b.status), polygon: b.points, ...(b.clipped ? { clipped: true } : {}) })) : [],
      buildings: full ? (s!.buildings ?? []).map(b => ({
        id: ids('site'), prov: heightProv(mapProv(b.status), b.kind === 'komplementbyggnad' ? 'site.outbuilding.height' : 'site.building.height'),
        kind: b.kind === 'komplementbyggnad' ? ('outbuilding' as const) : ('house' as const),
        polygon: b.polygon,
        ...(b.height_assumed !== undefined ? { height: b.height_assumed } : {}),
        roof: { shape: b.roof_assumed === 'sadel' ? ('gabled' as const) : b.roof_assumed === 'platt' ? ('flat' as const) : ('unknown' as const), ...(b.long_axis_deg !== undefined ? { ridgeDeg: b.long_axis_deg } : {}) },
      })) : [],
      roads: full ? (s!.roads ?? []).map(rd => ({
        id: ids('site'), prov: mapProv(rd.status),
        kind: rd.kind === 'körbana' ? ('street' as const) : ('footway' as const),
        surface: rd.surface_assumed === 'asfalt' ? ('asphalt' as const) : ('unknown' as const),
        ...(rd.polygon ? { polygon: rd.polygon } : {}),
        ...(rd.edges ? { edges: rd.edges } : {}),
      })) : [],
      barriers: full ? [
        ...(s!.fences ?? []).map(f => ({ id: ids('site'), prov: heightProv(mapProv(f.status), 'site.fence.height'), kind: 'fence' as const, path: f.points, height: f.height_assumed })),
        ...(s!.hedges ?? []).map(f => ({ id: ids('site'), prov: heightProv(mapProv(f.status), 'site.hedge.height'), kind: 'hedge' as const, path: f.points, height: f.height_assumed, ...(f.width_assumed !== undefined ? { width: f.width_assumed } : {}) })),
        ...(s!.walls ?? []).map(f => ({ id: ids('site'), prov: heightProv(mapProv(f.status), 'site.wall.height'), kind: 'wall' as const, path: f.points, height: f.height_assumed })),
      ] : [],
      vegetation: full ? (s!.trees ?? []).map(t => ({
        id: ids('site'), prov: heightProv(mapProv(t.status), t.kind === 'buske' ? 'site.bush.height' : 'site.tree.height'),
        kind: t.kind === 'buske' ? ('bush' as const) : ('tree' as const),
        ...(t.type === 'barrträd' ? { form: 'conifer' as const } : t.type === 'lövträd' ? { form: 'broadleaf' as const } : {}),
        at: t.at, height: t.height_assumed,
        ...(t.crown_diameter_assumed !== undefined ? { crownDiameter: t.crown_diameter_assumed } : {}),
      })) : [],
      landcover: full ? (s!.landcover ?? []).map(l => ({ id: ids('site'), prov: mapProv(l.status), kind: l.kind === 'ängsyta' ? ('meadow' as const) : ('grass' as const), path: l.points, closed: l.closed })) : [],
      ...(full && s!.ground ? {
        terrain: {
          ...(s!.ground.reference_rh2000 !== undefined ? { datum: { system: 'RH2000', houseZero: s!.ground.reference_rh2000, prov: mapProv('derived') } } : {}),
          spots: (s!.ground.spot_heights ?? []).map(p => ({ id: ids('site'), prov: mapProv(p.status), at: p.at, z: p.z })),
          contours: (s!.ground.contours ?? []).map(c => ({ id: ids('site'), prov: mapProv(c.status), z: c.z, path: c.points, closed: c.closed })),
        },
      } : {}),
      attributions: [],
    }
  }

  // ---------- documents: what the values came from, without the files themselves ----------
  const K = 0.0352778 // metres per PDF point at 1:100, as the plan was measured
  const A3 = { width: 1191, height: 842, unit: 'pt' as const }
  /** how the site map was measured: metres per point, the turn of the sheet, and the plot's SW corner in points (y up) */
  const MAP = { k: 0.176389, cos: 0.972404, sin: 0.233305, x0: 408.91, y0: 363.671 }
  const confirmed = { by: 'system' as const, at: NOW }
  const planView = (i: number, x0: number, y0: number) => ({
    id: `view_plan_${i}`, kind: 'plan' as const, levelId: LEVEL_IDS[i],
    bbox: [x0, y0, r6(x0 + hx(bb.maxX) / K), r6(y0 + hy(bb.maxY) / K)] as [number, number, number, number],
    scale: { unitsPerMetre: r6(unitsPerMetreFromPaperScale(100)), method: 'printed_scale' as const, paperRatio: 100, confidence: 1, confirmed, checks: [] },
    frame: 'house' as const,
    // house x = (px - x0) * K, house y = height - (py - y0) * K  (page y runs down)
    toFrame: [K, 0, 0, -K, r6(-x0 * K), r6(hy(bb.maxY) + y0 * K)] as [number, number, number, number, number, number],
  })
  const doc = (id: Id, fileName: string, kind: DocumentFile['declaredKind'], views: DocumentFile['pages'][number]['views']): DocumentFile => ({
    id, fileName, mime: 'application/pdf', bytes: 0, storageKey: '', uploadedAt: NOW,
    detected: { kind: kind!, confidence: 1 }, declaredKind: kind,
    pages: [{ index: 1, ...A3, content: 'vector', views }],
  })
  const documents: DocumentFile[] = [
    doc(DOC_PLAN, 'planritning.pdf', 'floor_plan', [planView(0, 165.4956, 81.6524), planView(1, 165.4956, 448.9796)]),
    doc(DOC_FACADE, 'fasadritning.pdf', 'facade', []),
    ...(site ? [doc(DOC_MAP, 'tomtkarta.pdf', 'site_plan', [{
      id: 'view_tomtkarta', kind: 'site' as const, bbox: [0, 0, A3.width, A3.height] as [number, number, number, number],
      scale: { unitsPerMetre: r6(unitsPerMetreFromPaperScale(500)), method: 'printed_scale' as const, paperRatio: 500, confidence: 1, confirmed, checks: [] },
      frame: 'site' as const,
      // the map is at 1:500 and turned; page y runs down
      toFrame: [r6(MAP.k * MAP.cos), r6(-MAP.k * MAP.sin), r6(-MAP.k * MAP.sin), r6(-MAP.k * MAP.cos),
        r6(-MAP.k * MAP.cos * MAP.x0 + MAP.k * MAP.sin * (A3.height - MAP.y0)), r6(MAP.k * MAP.sin * MAP.x0 + MAP.k * MAP.cos * (A3.height - MAP.y0))] as [number, number, number, number, number, number],
    }])] : []),
  ]
  if (!site) {
    // without the map document the footprint has no source page to point at
    house.footprint!.prov = planProv('derived')
  }

  const project: HouseProject = {
    schemaVersion: SCHEMA_VERSION,
    meta: {
      id: 'exempelhuset',
      name: 'Exempelhuset',
      audience: 'privat',
      createdAt: NOW,
      updatedAt: NOW,
      locale: 'sv-SE',
      dwelling: 'house',
      features: { surroundings: mode === 'full' },
      share: { enabled: false, shareId: null, mode: 'view' },
    },
    documents,
    analysis: [],
    model: { rev: 1, basedOnAnalysisId: null, updatedAt: NOW, scaleConfirmed: true, house, site },
    design: {
      activeIdeaId: 'idea_ritningen',
      ideas: [{
        id: 'idea_ritningen', name: 'Som på ritningen', createdAt: NOW, updatedAt: NOW, createdBy: 'drawing', modelRev: 1,
        furniture, fixtureOverrides: {}, surfaces: [], garden: [],
      }],
    },
  }
  assertAnonymous(project, src)
  return project
}

// ---------------------------------------------------------------------------------------------
// Privacy
// ---------------------------------------------------------------------------------------------

/** Everything in the source that names a person, a property or a street. Read from the data, never written in code. */
export function sensitiveTokens(src: ReferenshusSource): string[] {
  const out = new Set<string>()
  const addToken = (v: unknown) => { if (typeof v === 'string' && v.trim().length >= 3) out.add(v.trim().toLowerCase()) }
  for (const n of src.model.plot.neighbours ?? []) addToken(n.name)
  addToken(src.model.placement?.decided?.by)
  const s = src.site
  for (const list of [s?.buildings, s?.boundaries, s?.fences, s?.hedges, s?.walls, s?.roads, s?.trees, s?.prickmark?.neighbours, s?.ground?.spot_heights as { fastighet?: string }[] | undefined]) {
    for (const x of list ?? []) addToken((x as { fastighet?: string }).fastighet)
  }
  addToken(s?.prickmark?.fastighet)
  for (const rd of s?.roads ?? []) addToken(rd.name)
  for (const c of src.tillagg?.choices ?? []) addToken(c.decided?.by)
  // every `decided.by` anywhere in the additions
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk)
    else if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>
      if (o.decided && typeof o.decided === 'object') addToken((o.decided as { by?: unknown }).by)
      for (const k in o) walk(o[k])
    }
  }
  walk(src.tillagg)
  walk(src.rooms)
  return [...out]
}

/** Strings in a project that look like personal data, by pattern alone. Used on every sample. */
export function privacyFindings(project: unknown): Finding[] {
  const out: Finding[] = []
  const patterns: [RegExp, string][] = [
    [/\b\d{1,4}:\d{1,4}\b/, 'cadastral reference'],
    [/\b(?:19|20)?\d{6}[-+ ]?\d{4}\b/, 'personal identity number'],
    [/[\w.+-]+@[\w-]+\.[\w.]+/, 'email address'],
    [/\b0\d{1,3}[- ]?\d{2,3}[ ]?\d{2}[ ]?\d{2,3}\b/, 'phone number'],
    [/\b\d[\d  ]*\s?(?:kr|sek)\b/i, 'amount of money'],
    [/\b\p{Lu}\p{Ll}+(?:vägen|gatan|gränd|stigen|allén)\b\s*\d*/u, 'street address'],
  ]
  const walk = (v: unknown, path: string) => {
    if (typeof v === 'string') {
      if (/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(v)) return // a timestamp
      for (const [re, what] of patterns) if (re.test(v)) out.push({ code: 'privacy', severity: 'error', message: `${what} in ${path}: ${v}`, elementIds: [] })
    } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`))
    else if (v && typeof v === 'object') for (const k in v as Record<string, unknown>) walk((v as Record<string, unknown>)[k], `${path}.${k}`)
  }
  walk(project, '$')
  return out
}

function assertAnonymous(project: HouseProject, src: ReferenshusSource) {
  const text = JSON.stringify(project).toLowerCase()
  const leaked = sensitiveTokens(src).filter(t => text.includes(t))
  const patterns = privacyFindings(project)
  if (leaked.length || patterns.length) {
    throw new Error(`The converted project still holds private data: ${leaked.length} names from the source, ${patterns.length} pattern matches (${patterns.slice(0, 3).map(p => p.message).join('; ')})`)
  }
}
