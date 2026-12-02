// Bridges between the house model (app/src/core/model) and "Möblera åt mig".
//
// The shapes below are the parts of the model's types that this file reads, written out
// structurally so the catalogue does not import the model: a model Level, Room, Opening and
// FurnitureItem can be passed as they are. If the model's types change, these must follow.
//
// What differs between the two, and is converted here:
// - a model opening's `offset` is its centre along the wall's centre line; the furnisher counts
//   from the wall's `a` to the opening's nearest edge;
// - a model door says which side of its wall the leaf swings to; the furnisher wants to know
//   whether that is into this room;
// - one model wall runs past several rooms; each room gets only the openings that face it;
// - model fixtures may carry the engine's Swedish type names ('bänkskåp') as catalogue ids.
import { pointInPolygon } from './geometry'
import type { ExistingItem, FurnishedItem, FurnishResult, FurnishRoomInput, WallOpening, WallSegment } from './furnish'
import { catalog as defaultCatalog, type Catalog } from './registry'
import type { P2, RoomType } from './types'

export interface ModelWallLike { id: string; a: P2; b: P2; thickness: number }

export interface ModelOpeningLike {
  kind: string
  wallId: string
  /** centre of the opening, metres from the wall's a */
  offset: number
  width: number
  sill: number
  head: number
  /** side: left or right of the direction a to b */
  swing?: { hinge: 'a' | 'b'; side: 'left' | 'right' }
}

export interface ModelRoomLike { id: string; type: RoomType; polygon?: P2[] }

export interface ModelItemLike {
  catalogId: string
  pose: { at: P2; rotationDeg: number; elevation: number }
  size: [number, number]
  height: number
  roomId?: string
}

export interface ModelLevelLike {
  ceilingHeight: number
  walls: ModelWallLike[]
  openings: ModelOpeningLike[]
  rooms: ModelRoomLike[]
  fixtures?: ModelItemLike[]
}

export type RoomInput = Omit<FurnishRoomInput, 'style' | 'seed' | 'salt' | 'catalog' | 'wantsDining'> & { roomId: string }

const KIND: Record<string, WallOpening['kind'] | undefined> = {
  door: 'door', double_door: 'door', sliding_door: 'door', window: 'window', glazed_wall: 'window', opening: 'opening',
}

/**
 * One room of a level as furnishing input, or null for a room without an outline (a zone of an
 * open plan that only has a label). `furniture` is the loose furniture of the design that is
 * being edited; pieces in this room are passed on as already standing there.
 */
export function roomInputFromLevel(level: ModelLevelLike, room: ModelRoomLike, opts: { furniture?: ModelItemLike[]; catalog?: Catalog } = {}): RoomInput | null {
  const poly = room.polygon
  if (!poly || poly.length < 3) return null
  const cat = opts.catalog ?? defaultCatalog
  const byWall = new Map<string, ModelOpeningLike[]>()
  for (const o of level.openings) {
    const list = byWall.get(o.wallId)
    if (list) list.push(o)
    else byWall.set(o.wallId, [o])
  }
  const walls: WallSegment[] = []
  for (const w of level.walls) {
    const L = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1])
    const mine = byWall.get(w.id)
    if (!mine || L < 1e-6) continue
    const u: P2 = [(w.b[0] - w.a[0]) / L, (w.b[1] - w.a[1]) / L]
    const left: P2 = [-u[1], u[0]]
    const openings: WallOpening[] = []
    for (const o of mine) {
      const kind = KIND[o.kind]
      if (!kind || !(o.width > 0)) continue
      // which side of the wall this room is on, looked up just inside the room at the opening
      const c: P2 = [w.a[0] + u[0] * o.offset, w.a[1] + u[1] * o.offset]
      const reach = w.thickness / 2 + 0.15
      const side = pointInPolygon([c[0] + left[0] * reach, c[1] + left[1] * reach], poly) ? 'left'
        : pointInPolygon([c[0] - left[0] * reach, c[1] - left[1] * reach], poly) ? 'right' : null
      if (!side) continue
      const opening: WallOpening = { kind, offset: o.offset - o.width / 2, width: o.width, head: o.head }
      if (kind === 'window') opening.sill = o.sill
      if (kind === 'door') opening.swing = o.kind === 'sliding_door' ? 'none' : o.swing ? (o.swing.side === side ? 'in' : 'out') : undefined
      openings.push(opening)
    }
    if (openings.length) walls.push({ id: w.id, a: w.a, b: w.b, thickness: w.thickness, openings })
  }
  const existing: ExistingItem[] = []
  const here = (it: ModelItemLike) => (it.roomId != null ? it.roomId === room.id : pointInPolygon(it.pose.at, poly))
  for (const it of [...(level.fixtures ?? []), ...(opts.furniture ?? [])]) {
    if (!here(it)) continue
    const id = cat.has(it.catalogId) ? it.catalogId : cat.idForEngineType(it.catalogId)
    existing.push({
      ...(id ? { catalogId: id } : {}),
      at: it.pose.at, rotation_deg: it.pose.rotationDeg, elevation: it.pose.elevation,
      size: { w: it.size[0], d: it.size[1], h: it.height },
    })
  }
  return { roomId: room.id, roomType: room.type, polygon: poly, walls, ceilingHeight: level.ceilingHeight, existing }
}

/** Every room of a level that has an outline, ready for furnishHome. */
export function roomInputsFromLevel(level: ModelLevelLike, opts: { furniture?: ModelItemLike[]; catalog?: Catalog } = {}): RoomInput[] {
  return level.rooms.map(r => roomInputFromLevel(level, r, opts)).filter((r): r is RoomInput => r != null)
}

/** A furnished item in the shape of the design's furniture list. */
export interface FurnitureOut {
  id: string
  catalogId: string
  name: string
  levelId: string
  roomId?: string
  pose: { at: P2; rotationDeg: number; elevation: number }
  size: [number, number]
  height: number
  shape: 'rect' | 'round'
  look?: { color?: string; finish?: string }
  placedBy: 'ai'
  /** what the rules meant by the piece, and the id of the piece it stands on */
  params: { role: string; source: 'moblera-at-mig'; status: 'assumed'; on?: string }
}

/**
 * The result of furnishRoom as furniture items for a design. `newId` makes one id per piece.
 * `placedBy` is 'ai' because the model has no value for "placed by rules"; `params.source` says
 * which it was.
 */
export function toFurniture(result: FurnishResult, levelId: string, newId: () => string, catalog: Catalog = defaultCatalog): FurnitureOut[] {
  const ids = result.items.map(() => newId())
  return result.items.map((it: FurnishedItem, i): FurnitureOut => {
    const look = it.colour || it.finish ? { ...(it.colour ? { color: it.colour } : {}), ...(it.finish ? { finish: it.finish } : {}) } : undefined
    return {
      id: ids[i], catalogId: it.catalogId, name: it.name, levelId,
      ...(result.roomId != null ? { roomId: result.roomId } : {}),
      pose: { at: it.at, rotationDeg: it.rotation_deg, elevation: it.elevation },
      size: [it.size.w, it.size.d], height: it.size.h,
      shape: catalog.get(it.catalogId)?.shape === 'round' ? 'round' : 'rect',
      ...(look ? { look } : {}),
      placedBy: 'ai',
      params: { role: it.role, source: it.source, status: it.status, ...(it.on != null ? { on: ids[it.on] } : {}) },
    }
  })
}
