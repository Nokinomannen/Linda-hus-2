// Builders: the small, safe ways to make and grow a HouseProject.
//
// The add* functions MUTATE the object they are given and return the new element. When the
// project lives in React state, work on a copy: `const next = structuredClone(project)`.
import { DEFAULTS, defaultFieldProv, defaultWallThickness, openingDefaultKeys, wallThicknessKey } from './defaults'
import { interiorPoint, pointInPolygon, polygonArea, projectOnWall, wallLength } from './geometry'
import { newId, newUuid, type IdFactory } from './ids'
import { guessRoomType } from './roomTypes'
import { matchRooms, normalizeWallJoins, type DeriveOptions, type JoinOptions, type JoinResult, type RoomSync } from './topology'
import {
  SCHEMA_VERSION,
  type AnalysisRun, type Audience, type ConfirmedModel, type Divider, type DocumentFile, type Exterior, type FieldProvenance,
  type Fixture, type HouseModel, type HouseProject, type ISOTime, type Id, type Idea, type Level, type Opening, type OpeningKind,
  type P2, type Pose, type ProjectMeta, type Provenance, type Room, type RoomType, type SiteModel, type Wall, type WallKind,
} from './types'

export { wallLength } from './geometry'
export { deriveRooms, normalizeWallJoins, matchRooms } from './topology'

// ---------- provenance shorthands ----------

export const userProv = (at?: ISOTime, userId?: Id): Provenance => ({
  source: { kind: 'user', ...(userId ? { userId } : {}), ...(at ? { at } : {}) },
  status: 'user',
  confidence: 1,
})

export const aiProv = (confidence: number, runId?: Id, model?: string): Provenance => ({
  source: { kind: 'ai', ...(runId ? { runId } : {}), ...(model ? { model } : {}) },
  status: 'ai_draft',
  confidence,
})

/** A value read from a document. status 'ai_draft' until a person has looked; pass 'verified' for trusted extraction. */
export function documentProv(
  documentId: Id,
  page: number,
  opts: { status?: 'verified' | 'ai_draft'; confidence?: number; basis?: FieldProvenance['basis']; viewId?: Id } = {},
): Provenance {
  return {
    source: { kind: 'document', documentId, page, ...(opts.viewId ? { viewId: opts.viewId } : {}) },
    status: opts.status ?? 'ai_draft',
    confidence: opts.confidence ?? (opts.status === 'verified' ? 1 : 0.7),
    ...(opts.basis ? { basis: opts.basis } : {}),
  }
}

/** Options every builder takes: where ids come from and what provenance new elements get. */
export interface BuildContext {
  /** default: newId (random). Samples and tests pass sequentialIds. */
  ids?: IdFactory
  /** default: userProv() */
  prov?: Provenance
}

const idOf = (ctx: BuildContext | undefined, prefix: Parameters<IdFactory>[0], given?: Id) => given ?? (ctx?.ids ?? newId)(prefix)
const provOf = (ctx: BuildContext | undefined, given?: Provenance): Provenance => structuredClone(given ?? ctx?.prov ?? userProv())

function withDefault(prov: Provenance, field: string, key: keyof typeof DEFAULTS) {
  prov.fields = { ...(prov.fields ?? {}), [field]: defaultFieldProv(key) }
}

// ---------- project ----------

export interface NewProject {
  name: string
  audience: Audience
  id?: Id
  /** default: the current time */
  now?: ISOTime
  locale?: string
  dwelling?: ProjectMeta['dwelling']
  address?: ProjectMeta['address']
  geo?: ProjectMeta['geo']
  ownerId?: Id | null
  features?: ProjectMeta['features']
}

/** A project with nothing in it: no documents, no analysis, no model, no ideas. */
export function emptyProject(meta: NewProject): HouseProject {
  const now = meta.now ?? new Date().toISOString()
  return {
    schemaVersion: SCHEMA_VERSION,
    meta: {
      id: meta.id ?? newUuid(),
      name: meta.name,
      audience: meta.audience,
      createdAt: now,
      updatedAt: now,
      locale: meta.locale ?? 'sv-SE',
      ...(meta.ownerId !== undefined ? { ownerId: meta.ownerId } : {}),
      ...(meta.dwelling ? { dwelling: meta.dwelling } : {}),
      ...(meta.address ? { address: meta.address } : {}),
      ...(meta.geo ? { geo: meta.geo } : {}),
      features: meta.features ?? {},
      share: { enabled: false, shareId: null, mode: 'view' },
    },
    documents: [],
    analysis: [],
    model: null,
    design: { activeIdeaId: null, ideas: [] },
  }
}

export const emptyExterior = (): Exterior => ({ platforms: [], chimneys: [], materials: {} })

/** A house with no levels yet. zero is 'entry_floor' for an apartment, 'ground_at_facade' otherwise. */
export function emptyHouse(dwelling: ProjectMeta['dwelling'] = 'house'): HouseModel {
  return {
    frame: {
      unit: 'm',
      axes: 'x_right_y_up_z_up',
      origin: 'footprint_min_corner',
      zero: dwelling === 'apartment' ? 'entry_floor' : 'ground_at_facade',
      northDeg: null,
    },
    footprint: null,
    levels: [],
    stairs: [],
    roofBodies: [],
    skylights: [],
    exterior: emptyExterior(),
  }
}

/** The project's model, created empty (hand-built, rev 0) when there is none yet. */
export function ensureModel(project: HouseProject, now?: ISOTime): ConfirmedModel {
  if (!project.model) {
    project.model = {
      rev: 0,
      basedOnAnalysisId: null,
      updatedAt: now ?? new Date().toISOString(),
      scaleConfirmed: false,
      house: emptyHouse(project.meta.dwelling),
      site: null,
    }
  }
  return project.model
}

/**
 * Accept an analysis draft as the model: a deep copy, so the draft stays untouched and later
 * corrections can be compared with what the pipeline said. Ids carry over.
 */
export function acceptAnalysis(project: HouseProject, runId?: Id, now?: ISOTime): ConfirmedModel {
  const run: AnalysisRun | undefined = runId ? project.analysis.find(r => r.id === runId) : project.analysis[project.analysis.length - 1]
  if (!run) throw new Error(runId ? `No analysis run with id ${runId}` : 'The project has no analysis run to accept')
  const at = now ?? new Date().toISOString()
  project.model = {
    rev: (project.model?.rev ?? 0) + 1,
    basedOnAnalysisId: run.id,
    updatedAt: at,
    scaleConfirmed: project.model?.scaleConfirmed ?? false,
    house: structuredClone(run.house),
    site: run.site ? structuredClone(run.site) : (project.model?.site ? structuredClone(project.model.site) : null),
  }
  project.meta.updatedAt = at
  return project.model
}

/** Call after every saved correction of the model: rev + 1 and fresh timestamps. */
export function bumpModel(project: HouseProject, now?: ISOTime): number {
  if (!project.model) throw new Error('The project has no model')
  const at = now ?? new Date().toISOString()
  project.model.rev += 1
  project.model.updatedAt = at
  project.meta.updatedAt = at
  return project.model.rev
}

export function addDocument(project: HouseProject, doc: Omit<DocumentFile, 'id'> & { id?: Id }, ctx?: BuildContext): DocumentFile {
  const d: DocumentFile = { ...doc, id: idOf(ctx, 'doc', doc.id) }
  project.documents.push(d)
  return d
}

/** A new, empty idea, made the active one. */
export function addIdea(project: HouseProject, input: { name: string; createdBy?: Idea['createdBy']; id?: Id; now?: ISOTime }, ctx?: BuildContext): Idea {
  const now = input.now ?? new Date().toISOString()
  const idea: Idea = {
    id: idOf(ctx, 'idea', input.id),
    name: input.name,
    createdAt: now,
    updatedAt: now,
    createdBy: input.createdBy ?? 'user',
    modelRev: project.model?.rev ?? 0,
    furniture: [],
    fixtureOverrides: {},
    surfaces: [],
    garden: [],
  }
  project.design.ideas.push(idea)
  project.design.activeIdeaId = idea.id
  return idea
}

// ---------- levels ----------

export interface NewLevel {
  name: string
  kind?: Level['kind']
  /** default: on top of the highest level (its floor + ceiling height + this level's slab), or the entry default */
  elevation?: number
  ceilingHeight?: number
  slabThickness?: number
  id?: Id
  prov?: Provenance
}

/** Add a level and keep the list sorted by elevation. Missing heights come from defaults.ts and are marked as assumed. */
export function addLevel(house: HouseModel, input: NewLevel, ctx?: BuildContext): Level {
  const prov = provOf(ctx, input.prov)
  const top = house.levels[house.levels.length - 1]
  const slab = input.slabThickness ?? DEFAULTS['level.slabThickness'].value
  if (input.slabThickness === undefined) withDefault(prov, 'slabThickness', 'level.slabThickness')
  const ceilingHeight = input.ceilingHeight ?? DEFAULTS['level.ceilingHeight'].value
  if (input.ceilingHeight === undefined) withDefault(prov, 'ceilingHeight', 'level.ceilingHeight')
  let elevation = input.elevation
  if (elevation === undefined) {
    if (top) {
      elevation = top.elevation + top.ceilingHeight + slab
      prov.fields = { ...(prov.fields ?? {}), elevation: { source: { kind: 'default', rule: 'level.slabThickness' }, status: 'assumed', confidence: 0.5 } }
    } else {
      const key = house.frame.zero === 'entry_floor' ? 'level.entryElevation.apartment' : 'level.entryElevation.house'
      elevation = DEFAULTS[key].value
      withDefault(prov, 'elevation', key)
    }
  }
  const level: Level = {
    id: idOf(ctx, 'lvl', input.id),
    prov,
    name: input.name,
    kind: input.kind ?? 'storey',
    elevation,
    ceilingHeight,
    slabThickness: slab,
    walls: [],
    openings: [],
    rooms: [],
    dividers: [],
    columns: [],
    fixtures: [],
  }
  house.levels.push(level)
  house.levels.sort((a, b) => a.elevation - b.elevation)
  return level
}

// ---------- walls, openings, rooms ----------

export interface NewWall {
  a: P2
  b: P2
  kind?: WallKind
  thickness?: number
  height?: number
  topProfile?: Wall['topProfile']
  id?: Id
  prov?: Provenance
  tags?: string[]
}

export function addWall(level: Level, input: NewWall, ctx?: BuildContext): Wall {
  const prov = provOf(ctx, input.prov)
  const kind = input.kind ?? 'interior'
  if (input.thickness === undefined) withDefault(prov, 'thickness', wallThicknessKey(kind))
  const wall: Wall = {
    id: idOf(ctx, 'wall', input.id),
    prov,
    a: [input.a[0], input.a[1]],
    b: [input.b[0], input.b[1]],
    thickness: input.thickness ?? defaultWallThickness(kind),
    kind,
    ...(input.height !== undefined ? { height: input.height } : {}),
    ...(input.topProfile ? { topProfile: input.topProfile } : {}),
    ...(input.tags ? { tags: input.tags } : {}),
  }
  level.walls.push(wall)
  return wall
}

export type NewOpening = {
  kind: OpeningKind
  width?: number
  sill?: number
  head?: number
  id?: Id
  prov?: Provenance
  tags?: string[]
} & Partial<Pick<Opening, 'swing' | 'defaultOpen' | 'optional' | 'panes' | 'frameWidth' | 'glazing' | 'outline' | 'style'>> &
  (
    /** on a given wall, at a distance from its a end */
    | { wallId: Id; offset: number; at?: undefined }
    /** at a plan point: the nearest wall that the point lies on is found, or wallId is used when given */
    | { at: P2; wallId?: Id; offset?: undefined }
  )

/** The wall of a level that a plan point lies on (within half its thickness plus slack), nearest first. */
export function wallAt(level: Pick<Level, 'walls'>, p: P2, slack = 0.06): Wall | null {
  let best: Wall | null = null, bestOff = Infinity
  for (const w of level.walls) {
    const h = projectOnWall(w, p)
    if (h.s < -slack || h.s > wallLength(w) + slack) continue
    const off = Math.abs(h.off)
    if (off <= w.thickness / 2 + slack && off < bestOff) { best = w; bestOff = off }
  }
  return best
}

/**
 * Add a door, window or other opening to a wall of the level. Give either wallId + offset, or a
 * plan point. Missing width, sill and head come from defaults.ts and are marked as assumed.
 * Throws when no wall can host it; whether it fits inside the wall is the validator's business.
 */
export function addOpening(level: Level, input: NewOpening, ctx?: BuildContext): Opening {
  let wall: Wall | undefined | null
  let offset: number
  if (input.at) {
    wall = input.wallId ? level.walls.find(w => w.id === input.wallId) : wallAt(level, input.at)
    if (!wall) throw new Error(`No wall at [${input.at[0]}, ${input.at[1]}] on level ${level.name} to host the ${input.kind}`)
    offset = Math.round(projectOnWall(wall, input.at).s * 1e6) / 1e6
  } else {
    wall = level.walls.find(w => w.id === input.wallId)
    if (!wall) throw new Error(`No wall ${input.wallId} on level ${level.name} to host the ${input.kind}`)
    offset = input.offset
  }
  const prov = provOf(ctx, input.prov)
  const keys = openingDefaultKeys(input.kind)
  for (const f of ['width', 'sill', 'head'] as const) if (input[f] === undefined) withDefault(prov, f, keys[f])
  const { at: _at, wallId: _w, offset: _o, id: _id, prov: _p, kind, width, sill, head, tags, ...rest } = input
  void _at; void _w; void _o; void _id; void _p
  const opening: Opening = {
    id: idOf(ctx, 'open', input.id),
    prov,
    kind,
    wallId: wall.id,
    offset,
    width: width ?? (DEFAULTS[keys.width].value as number),
    sill: sill ?? (DEFAULTS[keys.sill].value as number),
    head: head ?? (DEFAULTS[keys.head].value as number),
    ...rest,
    ...(tags ? { tags } : {}),
  }
  level.openings.push(opening)
  return opening
}

export interface NewRoom {
  name: string
  /** default: guessed from the name (roomTypes.ts) */
  type?: RoomType
  polygon?: P2[]
  /** default: a point inside the polygon */
  labelAt?: P2
  outdoor?: boolean
  statedAreaM2?: number
  statedDimensions?: string
  id?: Id
  prov?: Provenance
  tags?: string[]
}

export function addRoom(level: Level, input: NewRoom, ctx?: BuildContext): Room {
  if (!input.polygon && !input.labelAt) throw new Error(`Room ${input.name} needs a polygon or a label position`)
  const type = input.type ?? guessRoomType(input.name)
  const room: Room = {
    id: idOf(ctx, 'room', input.id),
    prov: provOf(ctx, input.prov),
    name: input.name,
    type,
    labelAt: input.labelAt ?? interiorPoint(input.polygon!),
    ...(input.polygon ? { polygon: input.polygon.map(p => [p[0], p[1]] as P2) } : {}),
    ...(input.outdoor ?? type === 'balcony' ? { outdoor: true } : {}),
    ...(input.statedAreaM2 !== undefined ? { statedAreaM2: input.statedAreaM2 } : {}),
    ...(input.statedDimensions ? { statedDimensions: input.statedDimensions } : {}),
    ...(input.tags ? { tags: input.tags } : {}),
  }
  level.rooms.push(room)
  return room
}

export function addDivider(level: Level, input: { a: P2; b: P2; id?: Id; prov?: Provenance }, ctx?: BuildContext): Divider {
  const d: Divider = { id: idOf(ctx, 'div', input.id), prov: provOf(ctx, input.prov), a: [input.a[0], input.a[1]], b: [input.b[0], input.b[1]] }
  level.dividers.push(d)
  return d
}

export interface NewFixture {
  catalogId: string
  name?: string
  at: P2
  size: [number, number]
  height: number
  rotationDeg?: number
  elevation?: number
  shape?: Fixture['shape']
  params?: Fixture['params']
  id?: Id
  prov?: Provenance
}

export function addFixture(level: Level, input: NewFixture, ctx?: BuildContext): Fixture {
  const pose: Pose = { at: [input.at[0], input.at[1]], rotationDeg: input.rotationDeg ?? 0, elevation: input.elevation ?? 0 }
  const f: Fixture = {
    id: idOf(ctx, 'fix', input.id),
    prov: provOf(ctx, input.prov),
    catalogId: input.catalogId,
    ...(input.name ? { name: input.name } : {}),
    pose,
    size: [input.size[0], input.size[1]],
    height: input.height,
    ...(input.shape ? { shape: input.shape } : {}),
    ...(input.params ? { params: input.params } : {}),
  }
  level.fixtures.push(f)
  return f
}

// ---------- measures ----------

/** Floor area of a room from its outline, in m². null for a room that only has a label. */
export function roomPolygonArea(room: Pick<Room, 'polygon'>): number | null {
  return room.polygon && room.polygon.length >= 3 ? polygonArea(room.polygon) : null
}

/** Sum of the outlined indoor rooms of a level, in m². */
export function levelFloorArea(level: Pick<Level, 'rooms'>): number {
  return level.rooms.reduce((s, r) => s + (r.outdoor ? 0 : roomPolygonArea(r) ?? 0), 0)
}

/** Sum of the outlined indoor rooms of the whole house, in m². */
export function totalFloorArea(house: Pick<HouseModel, 'levels'>): number {
  return house.levels.reduce((s, l) => s + levelFloorArea(l), 0)
}

/** The room of a level that a plan point is in: by outline first, else the nearest label. */
export function roomAt(level: Pick<Level, 'rooms'>, p: P2): Room | null {
  const hit = level.rooms.filter(r => r.polygon && pointInPolygon(p, r.polygon))
  if (hit.length) return hit.reduce((a, b) => (polygonArea(a.polygon!) <= polygonArea(b.polygon!) ? a : b))
  return null
}

// ---------- recomputing after walls change ----------

export interface RecomputeOptions extends DeriveOptions {
  /** make a room for every closed loop that has no label yet (default true) */
  createMissing?: boolean
  /** name for rooms that are created (default 'Rum') */
  newRoomName?: string
}

/**
 * Bring a level's rooms in line with its walls. Rooms keep their id, name and type; their
 * outline is replaced by the closed wall loop their label stands in. Loops without a label
 * become new rooms. Outdoor rooms are left alone. Returns what was matched, for the caller's
 * messages. MUTATES level.rooms.
 */
export function recomputeRooms(level: Level, opts: RecomputeOptions = {}, ctx?: BuildContext): RoomSync {
  const sync = matchRooms(level, opts)
  const byId = new Map(level.rooms.map(r => [r.id, r]))
  for (const m of sync.matched) {
    const room = byId.get(m.roomId)!
    room.polygon = m.room.polygon
    if (!pointInPolygon(room.labelAt, m.room.polygon)) room.labelAt = m.room.labelAt
  }
  // a room whose walls no longer close, or that shares its loop with others, has no outline of its own
  for (const id of sync.open) delete byId.get(id)!.polygon
  for (const s of sync.shared) for (const id of s.roomIds) delete byId.get(id)!.polygon
  if (opts.createMissing ?? true) {
    for (const d of sync.unlabelled) {
      addRoom(level, { name: opts.newRoomName ?? 'Rum', type: 'other', polygon: d.polygon, labelAt: d.labelAt }, ctx)
    }
  }
  return sync
}

/** Run normalizeWallJoins on a level and write the result back. MUTATES level.walls and level.openings. */
export function applyWallJoins(level: Level, opts: JoinOptions = {}, ctx?: BuildContext): JoinResult['report'] {
  const ids = ctx?.ids ?? newId
  const res = normalizeWallJoins({ walls: level.walls, openings: level.openings }, { newId: () => ids('wall'), ...opts })
  level.walls = res.walls
  level.openings = res.openings
  return res.report
}

/** A site with nothing on it but the placement of the house. */
export function emptySite(position: P2 = [0, 0], prov: Provenance = userProv()): SiteModel {
  return {
    frame: { unit: 'm', axes: 'x_right_y_up_z_up', origin: 'house_origin', northDeg: 0 },
    placement: { position, rotationDeg: 0, elevation: 0, prov },
    plot: null,
    restrictions: [],
    parcels: [],
    buildings: [],
    roads: [],
    barriers: [],
    vegetation: [],
    landcover: [],
    attributions: [],
  }
}
