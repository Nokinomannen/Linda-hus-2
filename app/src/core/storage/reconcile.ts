// What to do with an idea that was made against an older model revision.
//
// An idea refers to the model by id: furniture stands on a level, a colour belongs to a room or
// a wall face, an override moves a fixed fitting. When the plan is corrected in the 2D check some
// of those elements can be gone. putDesign reports such an idea as `stale`; the studio then runs
// reconcileIdea, tells the customer how much was dropped, and saves the result.
//
// An element that took over from others after a split or merge lists them in `replaces`
// (core/model ModelElement). References to a replaced id follow it to its successor.
import type { ConfirmedModel, Id, Idea, ModelElement, SurfaceChoice } from '../model'

export interface Orphan {
  /** the part of the idea the reference was in */
  part: 'furniture' | 'fixtureOverride' | 'surface' | 'garden' | 'remodel'
  /** furniture and garden: the item's own id. Otherwise the model id that was pointed at. */
  id: Id
  /** what the item is called, when it has a name, for the message to the customer */
  name?: string
  /** the model element that no longer exists */
  missing: Id
  missingKind: 'level' | 'room' | 'wall' | 'opening' | 'fixture' | 'platform'
}

export interface ReconcileResult {
  /** a copy of the idea with the orphans removed and modelRev set to the model's revision */
  idea: Idea
  dropped: Orphan[]
  /** references that were moved to the element that replaced theirs */
  remapped: number
}

class Lookup {
  private ids = new Set<Id>()
  private successor = new Map<Id, Id>()
  constructor(elements: ModelElement[]) {
    for (const e of elements) this.ids.add(e.id)
    for (const e of elements) for (const old of e.replaces ?? []) if (!this.ids.has(old) && !this.successor.has(old)) this.successor.set(old, e.id)
  }
  /** the id itself, the id of the element that replaced it, or null when it is gone */
  resolve(id: Id): Id | null {
    let current = id
    for (let hop = 0; hop < 8; hop++) {
      if (this.ids.has(current)) return current
      const next = this.successor.get(current)
      if (next === undefined) return null
      current = next
    }
    return null
  }
}

export function reconcileIdea(model: ConfirmedModel, idea: Idea): ReconcileResult {
  const levelsOf = model.house.levels
  const levels = new Lookup(levelsOf)
  const rooms = new Lookup(levelsOf.flatMap(l => l.rooms))
  const walls = new Lookup(levelsOf.flatMap(l => l.walls))
  const openings = new Lookup(levelsOf.flatMap(l => l.openings))
  const fixtures = new Lookup(levelsOf.flatMap(l => l.fixtures))
  const platforms = new Lookup(model.house.exterior.platforms)

  const next = structuredClone(idea)
  const dropped: Orphan[] = []
  let remapped = 0
  const follow = (lookup: Lookup, id: Id): Id | null => {
    const found = lookup.resolve(id)
    if (found !== null && found !== id) remapped += 1
    return found
  }

  next.furniture = next.furniture.filter(item => {
    const levelId = follow(levels, item.levelId)
    if (levelId === null) {
      dropped.push({ part: 'furniture', id: item.id, name: item.name, missing: item.levelId, missingKind: 'level' })
      return false
    }
    item.levelId = levelId
    if (item.roomId !== undefined) {
      // the room is only a hint: when it is gone the item stays and the room is found from its place
      const roomId = follow(rooms, item.roomId)
      if (roomId === null) delete item.roomId
      else item.roomId = roomId
    }
    return true
  })

  const overrides: Idea['fixtureOverrides'] = {}
  for (const [fixtureId, override] of Object.entries(next.fixtureOverrides ?? {})) {
    const id = follow(fixtures, fixtureId)
    if (id === null) dropped.push({ part: 'fixtureOverride', id: fixtureId, missing: fixtureId, missingKind: 'fixture' })
    else overrides[id] = override
  }
  next.fixtureOverrides = overrides

  next.surfaces = next.surfaces.filter((choice: SurfaceChoice) => {
    const t = choice.target
    const keep = (lookup: Lookup, id: Id, kind: Orphan['missingKind'], set: (id: Id) => void) => {
      const found = follow(lookup, id)
      if (found === null) {
        dropped.push({ part: 'surface', id, missing: id, missingKind: kind })
        return false
      }
      set(found)
      return true
    }
    switch (t.kind) {
      case 'level_walls':
      case 'level_floor':
        return keep(levels, t.levelId, 'level', id => { t.levelId = id })
      case 'room_walls':
      case 'room_floor':
        return keep(rooms, t.roomId, 'room', id => { t.roomId = id })
      case 'wall_face':
        return keep(walls, t.wallId, 'wall', id => { t.wallId = id })
      default:
        return true
    }
  })

  // the house and its garden moved since the idea was made: garden items in site coordinates follow
  // (on a balcony or terrace they are in the house frame and move with it already)
  const from = idea.modelRev
  let dx = 0
  let dy = 0
  for (const m of model.site?.placement.moves ?? []) {
    if (m.rev > from && m.rev <= model.rev) { dx += m.by[0]; dy += m.by[1] }
  }
  if (dx !== 0 || dy !== 0) {
    for (const item of next.garden) {
      if (item.onPlatformId !== undefined) continue
      item.at = [item.at[0] + dx, item.at[1] + dy]
      if (item.points) item.points = item.points.map(([x, y]) => [x + dx, y + dy])
    }
  }

  next.garden = next.garden.filter(item => {
    if (item.onPlatformId === undefined) return true
    const id = follow(platforms, item.onPlatformId)
    if (id === null) {
      dropped.push({ part: 'garden', id: item.id, name: item.name, missing: item.onPlatformId, missingKind: 'platform' })
      return false
    }
    item.onPlatformId = id
    return true
  })

  if (next.remodel) {
    const patch = next.remodel
    const wallPatches: typeof patch.walls = {}
    for (const [wallId, change] of Object.entries(patch.walls ?? {})) {
      const id = follow(walls, wallId)
      if (id === null) dropped.push({ part: 'remodel', id: wallId, missing: wallId, missingKind: 'wall' })
      else wallPatches[id] = change
    }
    patch.walls = wallPatches
    const openingPatches: typeof patch.openings = {}
    for (const [openingId, change] of Object.entries(patch.openings ?? {})) {
      const id = follow(openings, openingId)
      if (id === null) dropped.push({ part: 'remodel', id: openingId, missing: openingId, missingKind: 'opening' })
      else openingPatches[id] = change
    }
    patch.openings = openingPatches
    patch.addedWalls = (patch.addedWalls ?? []).filter(wall => {
      const levelId = follow(levels, wall.levelId)
      if (levelId === null) {
        dropped.push({ part: 'remodel', id: wall.id, missing: wall.levelId, missingKind: 'level' })
        return false
      }
      wall.levelId = levelId
      return true
    })
    const addedWallIds = new Set(patch.addedWalls.map(w => w.id))
    patch.addedOpenings = (patch.addedOpenings ?? []).filter(opening => {
      const levelId = follow(levels, opening.levelId)
      if (levelId === null) {
        dropped.push({ part: 'remodel', id: opening.id, missing: opening.levelId, missingKind: 'level' })
        return false
      }
      opening.levelId = levelId
      if (addedWallIds.has(opening.wallId)) return true
      const wallId = follow(walls, opening.wallId)
      if (wallId === null) {
        dropped.push({ part: 'remodel', id: opening.id, missing: opening.wallId, missingKind: 'wall' })
        return false
      }
      opening.wallId = wallId
      return true
    })
  }

  next.modelRev = model.rev
  return { idea: next, dropped, remapped }
}

/** What reconcileIdea would drop, without changing anything. */
export const orphansOf = (model: ConfirmedModel, idea: Idea): Orphan[] => reconcileIdea(model, idea).dropped
