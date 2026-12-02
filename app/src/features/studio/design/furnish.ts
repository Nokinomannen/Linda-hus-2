// "Möblera åt mig" for the studio: from the project's model and the idea being edited to one
// change of the engine's variant. Pure: the caller runs `applyFurnish` inside one `edit(...)`, so
// the whole suggestion (furniture and, with a style, wall and floor colours) is one undo step.
//
// Everything placed here is an example, never a fact about the home: each piece carries
// `placedBy: 'ai'` and `params: { source: 'moblera-at-mig', status: 'assumed' }`, which is kept
// when the idea is saved. A new suggestion for a room replaces the earlier example pieces in that
// room and leaves what the customer placed.
import type { HouseProject, Id, Idea, Level } from '../../../core/model'
import type { FixtureItem, VariantState } from '../../../engine/building'
import { engineTypeOf } from '../../../engine/buildBuilding'
import { furnishHome, getStyle, roomInputsFromLevel, STYLES, surfacesFor, toFurniture, type FloorChoice, type FurnitureOut, type ModelLevelLike, type StyleId } from '../catalog'
import type { Frame } from './bridge'

export const EXAMPLE_SOURCE = 'moblera-at-mig'
export const EXAMPLE_NOTE = 'Exempel från Möblera åt mig'

/** Whether an item was placed by "Möblera åt mig" (and so may be replaced by the next suggestion). */
export const isExample = (it: { params?: Record<string, unknown> }) => it.params?.source === EXAMPLE_SOURCE

export interface FurnishRequest {
  /** the project, for its model */
  project: HouseProject
  frame: Frame
  /** the idea as it is now (ideaFromVariant of the active variant), or null on the drawing */
  idea: Idea | null
  /** the whole home, or one room */
  scope: { kind: 'home' } | { kind: 'room'; roomId: Id }
  style: StyleId
  /** 0 is the layout the rules like best; "Nästa förslag" is seed + 1 */
  seed: number
  /** also paint the walls and lay the floors of the furnished rooms in the style */
  surfaces: boolean
  newId: () => Id
}

export interface FurnishPlan {
  /** ids of earlier example pieces that the new suggestion replaces */
  remove: string[]
  /** the new pieces, as engine items in world metres */
  add: FixtureItem[]
  /** engine material keys to set (wall paint, floors, kitchen), empty without `surfaces` */
  materials: Record<string, string>
  /** rooms that got at least one piece */
  rooms: number
  /** Swedish, for the customer */
  explanation: string
}

function engineItem(frame: Frame, fu: FurnitureOut): FixtureItem | null {
  const floor = frame.base.floors.find(f => f.id === fu.levelId)
  if (!floor) return null
  const type = engineTypeOf(fu.catalogId)
  const room = floor.rooms.find(r => r.id === fu.roomId)
  return {
    id: fu.id, floor: floor.name, type, catalogId: fu.catalogId, name: fu.name, room: room?.name ?? '',
    at: frame.toWorld(fu.pose.at), size: fu.size, rotation_deg: fu.pose.rotationDeg + frame.rot, height: fu.height, elevation: fu.pose.elevation,
    furniture: true, status: 'assumption', note: EXAMPLE_NOTE, added: true,
    ...(fu.shape === 'round' ? { shape: 'rund' } : {}),
    ...(fu.look?.color ? { color: fu.look.color } : {}),
    ...(fu.look?.finish ? { finish: fu.look.finish } : {}),
    placedBy: 'ai', params: fu.params,
  }
}

/** A level with the idea's moved, resized and hidden fittings applied, as the furnisher reads it. */
function levelFor(level: Level, idea: Idea | null): ModelLevelLike {
  const fixtures = level.fixtures.flatMap(fx => {
    const ov = idea?.fixtureOverrides[fx.id]
    if (ov === null) return []
    return [{ catalogId: fx.catalogId, pose: ov?.pose ?? fx.pose, size: ov?.size ?? fx.size, height: ov?.height ?? fx.height }]
  })
  return { ceilingHeight: level.ceilingHeight, walls: level.walls, openings: level.openings, rooms: level.rooms, fixtures } as unknown as ModelLevelLike
}

/**
 * The levels and rooms whose floors have a tone of their own in one of the project's ideas (the
 * house's real floors: cream cementine, red palladiana). A style that lays a floor there lays its
 * own tone too, or the old tone would colour the new surface.
 */
function tonedFloors(project: HouseProject): Set<Id> {
  const out = new Set<Id>()
  for (const idea of project.design.ideas) {
    for (const s of idea.surfaces ?? []) {
      if (!s.material?.color) continue
      if (s.target.kind === 'level_floor') out.add(s.target.levelId)
      else if (s.target.kind === 'room_floor') out.add(s.target.roomId)
    }
  }
  return out
}

/**
 * Lays a style's floor in one room: the engine's surface, and its tone when the floor is drawn in
 * its tint (cotto) or the house has floor tones of its own on that level or in that room.
 */
function layFloor(out: Record<string, string>, floorName: string, roomName: string, floor: FloorChoice, toned: boolean) {
  out[`floor:${floorName}:${roomName}`] = floor.surface
  if (floor.tone || toned) out[`floor-colour:${floorName}:${roomName}`] = floor.tint
}

/** What "Möblera åt mig" would do. Nothing is changed. */
export function planFurnish(req: FurnishRequest): FurnishPlan {
  const model = req.project.model
  if (!model) return { remove: [], add: [], materials: {}, rooms: 0, explanation: 'Det finns ingen planlösning att möblera än.' }
  const style = getStyle(req.style) ?? STYLES['skandinaviskt-ljust']
  const inScope = (roomId: Id) => req.scope.kind === 'home' || req.scope.roomId === roomId
  const remove: string[] = []
  const add: FixtureItem[] = []
  const materials: Record<string, string> = {}
  const texts: string[] = []
  let furnished = 0, things = 0
  // a style whose surfaces are only laid on request furnishes and leaves the walls and floors
  const surfaces = req.surfaces && !style.surfacesOnRequest
  const toned = surfaces ? tonedFloors(req.project) : new Set<Id>()

  for (const level of model.house.levels) {
    const floor = req.frame.base.floors.find(f => f.id === level.id)
    if (!floor) continue
    const like = levelFor(level, req.idea)
    const mine = (req.idea?.furniture ?? []).filter(f => f.levelId === level.id)
    // every room as it stands, to learn which room each earlier example piece is in
    const before = roomInputsFromLevel(like, { furniture: mine })
    const scoped = before.filter(r => inScope(r.roomId))
    if (!scoped.length) continue
    const gone = new Set<string>()
    for (const f of mine) {
      if (!isExample(f)) continue
      const at = f.pose.at
      const home = f.roomId ?? before.find(r => r.existing?.some(e => e.at[0] === at[0] && e.at[1] === at[1]))?.roomId
      // an example piece that stands in no room any more goes with a whole-home suggestion
      if (home ? inScope(home) : req.scope.kind === 'home') gone.add(f.id)
    }
    remove.push(...gone)
    const kept = mine.filter(f => !gone.has(f.id))
    // the whole level is given to the furnisher, so the living room knows whether the home has a
    // dining room; only the rooms in scope are used
    const inputs = roomInputsFromLevel(like, { furniture: kept })
    const home = furnishHome({ rooms: inputs, style, seed: req.seed })
    for (const r of home.rooms) {
      if (!r.roomId || !inScope(r.roomId)) continue
      const out = toFurniture(r, level.id, req.newId)
      for (const fu of out) { const it = engineItem(req.frame, fu); if (it) add.push(it) }
      if (out.length) { furnished++; things += out.length }
      if (req.scope.kind === 'room') texts.push(r.explanation)
    }
    if (surfaces) {
      const s = surfacesFor(style, level.rooms.filter(r => inScope(r.id)).map(r => ({ id: r.id, type: r.type as never })))
      for (const r of s.rooms) {
        const er = floor.rooms.find(x => x.id === r.roomId)
        if (!er) continue
        if (r.wall) materials[`wall:${floor.name}:${er.name}`] = r.wall.hex
        // the engine lays a floor of its own only in a room with an outline
        if (r.floor && er.polygon) layFloor(materials, floor.name, er.name, r.floor, toned.has(level.id) || toned.has(er.id))
      }
      if (req.scope.kind === 'home' || level.rooms.some(r => inScope(r.id) && r.type === 'kitchen')) {
        materials.fronts = s.kitchen.fronts
        materials.benchtop = s.kitchen.benchtop
      }
    }
  }

  const explanation = req.scope.kind === 'room'
    ? [texts.join(' ') || 'Rummet gick inte att möblera.', 'Allt är exempel. Flytta, byt ut eller ta bort vad du vill.'].join(' ')
    : [
        furnished ? `${furnished} rum möblerades i stilen ${style.name}, med ${things} saker sammanlagt.` : 'Inget rum gick att möblera.',
        'Badrum, toalett och tvättstuga behåller sin fasta inredning.',
        'Allt är exempel. Flytta, byt ut eller ta bort vad du vill.',
      ].join(' ')
  return { remove, add, materials, rooms: furnished, explanation }
}

/** Carries a plan out on a variant's state. Call it inside one `edit(...)`: one undo step. */
export function applyFurnish(s: VariantState, plan: FurnishPlan): void {
  const gone = new Set(plan.remove)
  s.addedItems = s.addedItems.filter(it => !gone.has(it.id))
  for (const id of gone) delete s.items[id]
  s.addedItems.push(...plan.add)
  Object.assign(s.materials, plan.materials)
}

/**
 * Paint, floors and kitchen of a style over the whole home, without touching the furniture
 * ("Bara färger och golv"). This is the one way a style with `surfacesOnRequest` lays them.
 */
export function styleMaterials(req: Pick<FurnishRequest, 'project' | 'frame' | 'style'>): Record<string, string> {
  const model = req.project.model
  const style = getStyle(req.style) ?? STYLES['skandinaviskt-ljust']
  const out: Record<string, string> = {}
  if (!model) return out
  const toned = tonedFloors(req.project)
  for (const level of model.house.levels) {
    const floor = req.frame.base.floors.find(f => f.id === level.id)
    if (!floor) continue
    const s = surfacesFor(style, level.rooms.map(r => ({ id: r.id, type: r.type as never })))
    for (const r of s.rooms) {
      const er = floor.rooms.find(x => x.id === r.roomId)
      if (!er) continue
      out[`wall:${floor.name}:${er.name}`] = r.wall.hex
      if (er.polygon) layFloor(out, floor.name, er.name, r.floor, toned.has(level.id) || toned.has(er.id))
    }
    out.fronts = s.kitchen.fronts
    out.benchtop = s.kitchen.benchtop
  }
  return out
}
