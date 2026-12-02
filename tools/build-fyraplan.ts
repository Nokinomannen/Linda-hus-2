// Writes the synthetic four-level test house:
//   app/src/samples/fyraplan/project.json
//
//   cd app && npx tsx ../tools/build-fyraplan.ts [--check]
//
// An invented house, 11 x 8 m, made to exercise what the engine must draw for an older villa:
// a basement half under the ground, a raised ground floor, an upper floor inside a steep tiled
// gable roof (knee walls, three gable dormers, the front one with a balcony door) and an attic
// strip under the ridge; a U stair with winders, a basement stair under it and a spiral stair to
// the attic; a porch with a balcony on top, a raised terrace on one gable, outdoor steps, a
// brick chimney and a detached garage. Nothing in it comes from a real home. Ids are sequential
// and the timestamps fixed, so the file is the same every time.
//
// House frame: origin at the south-west corner of the footprint, x east, y north, z = 0 at the
// ground. The ridge runs along x.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spiralStair, straightStair, uWinderStair, type StairParts } from '../app/src/core/geometry/stairs'
import {
  addDivider, addFixture, addIdea, addLevel, addOpening, addRoom, addWall, dormerDepth, emptyHouse, emptyProject, emptySite,
  polygonArea, roundTo, sequentialIds, userProv, validateProject,
  type BuildContext, type FurnitureItem, type HouseProject, type IdFactory, type Level, type P2, type Provenance, type RoofBody, type Stair,
} from '../app/src/core/model/index'
import { serializeProject } from './lib/serialize'

const NOW = '2026-11-24T00:00:00Z'
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const rect = (x0: number, y0: number, x1: number, y1: number): P2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]

// ---------- the house's measures ----------
/** footprint */
const W = 11, D = 8
/** finished floors above the ground */
const Z_BASEMENT = -1.2, Z_GROUND = 1.2, Z_UPPER = 4.1, Z_ATTIC = 6.75
/** the main roof: where its outer surface meets the facade line, its pitch and its thickness */
const EAVE = 4.95, PITCH = 51.5, ROOF_T = 0.3
const TAN = Math.tan((PITCH * Math.PI) / 180)
/** how far in from the facade the roof's outer surface is at height z */
const inFromEave = (z: number) => (z - EAVE) / TAN
/** gable dormers: wall-top height, pitch */
const DORMER_PITCH = 40

function room(level: Level, name: string, polygon: P2[], ctx: BuildContext, extra: Partial<Parameters<typeof addRoom>[1]> = {}) {
  return addRoom(level, { name, polygon, ...(extra.outdoor ? {} : { statedAreaM2: roundTo(polygonArea(polygon), 1) }), ...extra }, ctx)
}

function furnish(ids: IdFactory, levelId: string, items: [catalogId: string, name: string, at: P2, size: [number, number], height: number, rotationDeg?: number][]): FurnitureItem[] {
  return items.map(([catalogId, name, at, size, height, rotationDeg = 0]) => ({
    id: ids('furn'), catalogId, name, levelId, pose: { at, rotationDeg, elevation: 0 }, size, height, placedBy: 'user',
  }))
}

/**
 * A gable dormer as a roof body of its own: its ridge square to the main ridge, its front on the
 * facade line. The outline reaches back past the point where its ridge meets the main roof; the
 * engine trims the two roofs against each other.
 */
function dormer(id: string, prov: Provenance, x0: number, x1: number, side: 'south' | 'north', eave: number): RoofBody {
  const depth = roundTo(dormerDepth({ eaveHeight: EAVE, pitchDeg: PITCH }, { eaveHeight: eave, pitchDeg: DORMER_PITCH, width: x1 - x0 }) + 0.3, 2)
  return {
    id, prov: structuredClone(prov), role: 'main', shape: 'gable',
    outline: side === 'south' ? rect(x0, 0, x1, depth) : rect(x0, D - depth, x1, D),
    ridgeDeg: 90, pitchDeg: DORMER_PITCH, eaveHeight: eave, overhang: { eave: 0.2, gable: 0.25 }, thickness: ROOF_T, cutouts: [],
  }
}

function stair(ids: IdFactory, prov: Provenance, from: Level, to: Level, parts: StairParts, extra: { form?: 'spiral' } = {}): Stair {
  return {
    id: ids('stair'), prov: structuredClone(prov), fromLevelId: from.id, toLevelId: to.id, riserCount: parts.steps.length + 1, well: parts.well,
    geometry: { kind: 'explicit', steps: parts.steps, ...(parts.post ? { post: parts.post } : {}), ...extra },
    railings: parts.railings,
  }
}

export function buildFyraplan(): HouseProject {
  const ids = sequentialIds('fyra')
  const project = emptyProject({ id: 'fyraplan', name: 'Fyraplanshuset', audience: 'privat', now: NOW, dwelling: 'house', features: { surroundings: true, roofBodies: true } })
  // an invented house: everything is typed in by hand
  const prov: Provenance = { source: { kind: 'user', at: NOW }, status: 'user', confidence: 1 }
  const ctx: BuildContext = { ids, prov }
  const house = emptyHouse('house')
  house.frame.northDeg = 0
  house.footprint = { id: ids('out'), prov: structuredClone(prov), polygon: rect(0, 0, W, D) }

  const basement = addLevel(house, { id: 'lvl_kallare', name: 'Källare', kind: 'basement', elevation: Z_BASEMENT, ceilingHeight: 2.1, slabThickness: 0.25 }, ctx)
  const ground = addLevel(house, { id: 'lvl_nedre', name: 'Nedre plan', kind: 'storey', elevation: Z_GROUND, ceilingHeight: 2.6, slabThickness: 0.3 }, ctx)
  const upper = addLevel(house, { id: 'lvl_ovre', name: 'Övre plan', kind: 'storey', elevation: Z_UPPER, ceilingHeight: 2.4, slabThickness: 0.3 }, ctx)
  const attic = addLevel(house, { id: 'lvl_vind', name: 'Vind', kind: 'attic', elevation: Z_ATTIC, ceilingHeight: 3.0, slabThickness: 0.25 }, ctx)

  // the outer walls of a full floor: the long walls run the whole length, the gables between them
  const shell = (level: Level, t: number) => {
    const h = t / 2
    return {
      south: addWall(level, { a: [0, h], b: [W, h], kind: 'exterior', thickness: t }, ctx),
      north: addWall(level, { a: [0, D - h], b: [W, D - h], kind: 'exterior', thickness: t }, ctx),
      west: addWall(level, { a: [h, t], b: [h, D - t], kind: 'exterior', thickness: t }, ctx),
      east: addWall(level, { a: [W - h, t], b: [W - h, D - t], kind: 'exterior', thickness: t }, ctx),
    }
  }

  // the stairwell is the same on three floors: x 4.6 to 6.6 between two partitions
  const SW_X0 = 4.6, SW_X1 = 6.6, SW_Y0 = 5.2, SW_Y1 = 7.7

  // ---------------------------------------------------------------------------------------------
  // Basement: thick walls, small windows high up, the stair down along the east side of the hall
  // ---------------------------------------------------------------------------------------------
  {
    const s = shell(basement, 0.4)
    const westWall = addWall(basement, { a: [4.55, 0.4], b: [4.55, 7.6], thickness: 0.1 }, ctx)
    const eastWall = addWall(basement, { a: [6.65, 0.4], b: [6.65, 7.6], thickness: 0.1 }, ctx)
    const cross = addWall(basement, { a: [0.4, 4.0], b: [4.5, 4.0], thickness: 0.1 }, ctx)
    // round the stair: a wall along its open side and one behind its top
    addWall(basement, { a: [5.6, 3.9], b: [5.6, 6.88], thickness: 0.1 }, ctx)
    addWall(basement, { a: [5.55, 3.95], b: [6.6, 3.95], thickness: 0.1 }, ctx)
    const high = { sill: 1.45, head: 1.95, width: 0.8 }
    addOpening(basement, { kind: 'window', wallId: s.south.id, offset: 2.2, ...high }, ctx)
    addOpening(basement, { kind: 'window', wallId: s.south.id, offset: 8.7, ...high }, ctx)
    addOpening(basement, { kind: 'window', wallId: s.north.id, offset: 2.2, ...high }, ctx)
    addOpening(basement, { kind: 'window', wallId: s.north.id, offset: 8.7, ...high }, ctx)
    addOpening(basement, { kind: 'window', wallId: s.west.id, offset: 5.4, ...high }, ctx)
    addOpening(basement, { kind: 'window', wallId: s.east.id, offset: 1.6, ...high }, ctx)
    addOpening(basement, { kind: 'door', wallId: westWall.id, offset: 1.6, width: 0.8, head: 1.95, swing: { hinge: 'a', side: 'right' } }, ctx)
    addOpening(basement, { kind: 'door', wallId: westWall.id, offset: 5.0, width: 0.8, head: 1.95, swing: { hinge: 'a', side: 'right' } }, ctx)
    addOpening(basement, { kind: 'door', wallId: eastWall.id, offset: 1.6, width: 0.8, head: 1.95, swing: { hinge: 'a', side: 'left' } }, ctx)
    void cross
    room(basement, 'Tvättstuga', rect(0.4, 0.4, 4.5, 3.95), ctx, { type: 'laundry' })
    room(basement, 'Pannrum', rect(0.4, 4.05, 4.5, 7.6), ctx, { type: 'storage' })
    room(basement, 'Källarhall', [[4.6, 0.4], [6.6, 0.4], [6.6, 3.9], [5.55, 3.9], [5.55, 6.88], [6.6, 6.88], [6.6, 7.6], [4.6, 7.6]], ctx, { type: 'hall', labelAt: [5.6, 2.0] })
    room(basement, 'Hobbyrum', rect(6.7, 0.4, 10.6, 7.6), ctx, { type: 'other' })
    // the hall is open to the foot of the stair
    addDivider(basement, { a: [5.55, 6.88], b: [6.6, 6.88] }, ctx)
  }

  // ---------------------------------------------------------------------------------------------
  // Ground floor: hall in the middle with the front door, kitchen and dining room to the west,
  // the living room to the east with a door to the terrace
  // ---------------------------------------------------------------------------------------------
  let frontDoorX = 5.6
  {
    const s = shell(ground, 0.3)
    const westWall = addWall(ground, { a: [4.55, 0.3], b: [4.55, 7.7], thickness: 0.1 }, ctx)
    const eastWall = addWall(ground, { a: [6.65, 0.3], b: [6.65, 7.7], thickness: 0.1 }, ctx)
    const cross = addWall(ground, { a: [0.3, 4.4], b: [4.5, 4.4], thickness: 0.1 }, ctx)
    const tall = { sill: 0.8, head: 2.1 }
    addOpening(ground, { kind: 'window', wallId: s.south.id, offset: 2.2, width: 1.4, panes: 2, ...tall }, ctx)
    addOpening(ground, { kind: 'door', wallId: s.south.id, offset: frontDoorX, width: 1.0, head: 2.1, glazing: { type: 'strip', width: 0.3, height: 0.9, bottom: 1.0 }, swing: { hinge: 'a', side: 'left' }, defaultOpen: false }, ctx)
    addOpening(ground, { kind: 'window', wallId: s.south.id, offset: 8.7, width: 1.4, panes: 2, ...tall }, ctx)
    addOpening(ground, { kind: 'window', wallId: s.north.id, offset: 2.2, width: 1.2, panes: 2, sill: 1.1, head: 2.1 }, ctx)
    addOpening(ground, { kind: 'window', wallId: s.north.id, offset: 8.7, width: 1.4, panes: 2, ...tall }, ctx)
    addOpening(ground, { kind: 'window', wallId: s.west.id, offset: 1.9, width: 1.2, panes: 2, ...tall }, ctx)
    addOpening(ground, { kind: 'window', wallId: s.west.id, offset: 5.7, width: 1.0, sill: 1.1, head: 2.1 }, ctx)
    // the living room's glazed doors to the terrace
    addOpening(ground, { kind: 'double_door', wallId: s.east.id, offset: 3.7, width: 1.5, head: 2.1, glazing: { type: 'full' }, defaultOpen: false }, ctx)
    addOpening(ground, { kind: 'door', wallId: westWall.id, offset: 1.7, width: 0.9, swing: { hinge: 'a', side: 'left' } }, ctx) // dining room
    addOpening(ground, { kind: 'door', wallId: westWall.id, offset: 4.45, width: 0.8, swing: { hinge: 'b', side: 'left' } }, ctx) // kitchen
    addOpening(ground, { kind: 'opening', wallId: eastWall.id, offset: 1.7, width: 1.4, head: 2.1 }, ctx) // living room
    addOpening(ground, { kind: 'opening', wallId: cross.id, offset: 2.1, width: 1.4, head: 2.1 }, ctx) // dining room to kitchen
    room(ground, 'Matsal', rect(0.3, 0.3, 4.5, 4.35), ctx, { type: 'dining' })
    room(ground, 'Kök', rect(0.3, 4.45, 4.5, 7.7), ctx, { type: 'kitchen' })
    room(ground, 'Hall', [[4.6, 0.3], [6.6, 0.3], [6.6, 4.0], [5.65, 4.0], [5.65, 5.2], [4.6, 5.2]], ctx, { type: 'hall', labelAt: [5.6, 2.2] })
    room(ground, 'Vardagsrum', rect(6.7, 0.3, 10.7, 7.7), ctx, { type: 'living' })
    // the hall is open to both stairs: the way down behind a railing, the way up at the first step
    addDivider(ground, { a: [6.6, 4.0], b: [5.65, 4.0] }, ctx)
    addDivider(ground, { a: [5.65, 4.0], b: [5.65, 5.2] }, ctx)
    addDivider(ground, { a: [5.65, 5.2], b: [4.6, 5.2] }, ctx)
    const fx = (catalogId: string, name: string, at: P2, size: [number, number], height: number, rotationDeg = 0, elevation = 0) =>
      addFixture(ground, { catalogId, name, at, size, height, rotationDeg, elevation }, ctx)
    // the kitchen along the north wall
    fx('kyl', 'Kyl och frys', [0.62, 7.38], [0.6, 0.6], 2.1)
    fx('bänkskåp', 'Bänkskåp', [1.22, 7.38], [0.6, 0.6], 0.9)
    fx('diskho', 'Diskho', [1.82, 7.38], [0.6, 0.6], 0.9)
    fx('diskmaskin', 'Diskmaskin', [2.42, 7.38], [0.6, 0.6], 0.9)
    fx('spishäll', 'Spis', [3.02, 7.38], [0.6, 0.6], 0.9)
    fx('bänkskåp', 'Bänkskåp', [3.62, 7.38], [0.6, 0.6], 0.9)
  }

  // ---------------------------------------------------------------------------------------------
  // Upper floor: inside the roof. The long walls are knee walls where no dormer stands on them:
  // the roof cuts them, so they are plain outer walls here. Hall, two bedrooms, a family room.
  // ---------------------------------------------------------------------------------------------
  const DORMERS = {
    south: { x0: 4.45, x1: 6.75, eave: 6.4 },
    north1: { x0: 1.6, x1: 4.0, eave: 6.35 },
    north2: { x0: 7.0, x1: 9.4, eave: 6.35 },
  }
  {
    const s = shell(upper, 0.3)
    const westWall = addWall(upper, { a: [4.55, 0.3], b: [4.55, 7.7], thickness: 0.1 }, ctx)
    const eastWall = addWall(upper, { a: [6.65, 0.3], b: [6.65, 7.7], thickness: 0.1 }, ctx)
    const cross = addWall(upper, { a: [0.3, 4.0], b: [4.5, 4.0], thickness: 0.1 }, ctx)
    void cross
    // the balcony door in the front dormer, a window in each dormer on the north slope
    addOpening(upper, { kind: 'double_door', wallId: s.south.id, offset: 5.6, width: 1.3, head: 2.05, glazing: { type: 'full' }, defaultOpen: false }, ctx)
    addOpening(upper, { kind: 'window', wallId: s.north.id, offset: 2.8, width: 1.2, panes: 2, sill: 0.8, head: 2.0 }, ctx)
    addOpening(upper, { kind: 'window', wallId: s.north.id, offset: 8.2, width: 1.2, panes: 2, sill: 0.8, head: 2.0 }, ctx)
    // gable windows; the small ones stand low near the eaves, where the roof cuts their corners
    addOpening(upper, { kind: 'window', wallId: s.west.id, offset: 2.0, width: 1.0, sill: 0.8, head: 2.0 }, ctx)
    addOpening(upper, { kind: 'window', wallId: s.west.id, offset: 5.4, width: 1.0, sill: 0.8, head: 2.0 }, ctx)
    // triangular windows in the west gable's corners: rectangles in the data, which the roof cuts to a triangle
    const triSill = 1.4, triY0 = roundTo(inFromEave(Z_UPPER + triSill), 2), triY1 = 1.23
    const tri = { width: roundTo(triY1 - triY0, 2), sill: triSill, head: roundTo(EAVE + triY1 * TAN - Z_UPPER, 2) }
    // (wall distances are from the gable wall's start at y = 0.3)
    const o1 = roundTo((triY0 + triY1) / 2 - 0.3, 3), o2 = roundTo(D - (triY0 + triY1) / 2 - 0.3, 3), hw = tri.width / 2
    addOpening(upper, { kind: 'window', wallId: s.west.id, offset: o1, ...tri, outline: [[o1 - hw, tri.sill], [o1 + hw, tri.sill], [o1 + hw, tri.head]] }, ctx)
    addOpening(upper, { kind: 'window', wallId: s.west.id, offset: o2, ...tri, outline: [[o2 - hw, tri.sill], [o2 + hw, tri.sill], [o2 - hw, tri.head]] }, ctx)
    // and two small low ones in the east gable
    addOpening(upper, { kind: 'window', wallId: s.east.id, offset: 0.55, width: 0.7, sill: 0.25, head: 1.2 }, ctx)
    addOpening(upper, { kind: 'window', wallId: s.east.id, offset: 6.85, width: 0.7, sill: 0.25, head: 1.2 }, ctx)
    addOpening(upper, { kind: 'window', wallId: s.east.id, offset: 2.0, width: 1.0, sill: 0.8, head: 2.0 }, ctx)
    addOpening(upper, { kind: 'window', wallId: s.east.id, offset: 5.4, width: 1.0, sill: 0.8, head: 2.0 }, ctx)
    addOpening(upper, { kind: 'door', wallId: westWall.id, offset: 1.9, width: 0.8, swing: { hinge: 'a', side: 'left' } }, ctx) // bedroom 1
    addOpening(upper, { kind: 'door', wallId: westWall.id, offset: 4.4, width: 0.8, swing: { hinge: 'b', side: 'left' } }, ctx) // bedroom 2
    addOpening(upper, { kind: 'opening', wallId: eastWall.id, offset: 3.1, width: 1.4, head: 2.05 }, ctx) // family room
    room(upper, 'Sovrum 1', rect(0.3, 0.3, 4.5, 3.95), ctx, { type: 'bedroom' })
    room(upper, 'Sovrum 2', rect(0.3, 4.05, 4.5, 7.7), ctx, { type: 'bedroom' })
    room(upper, 'Övre hall', rect(4.6, 0.3, 6.6, 5.2), ctx, { type: 'hall' })
    room(upper, 'Allrum', rect(6.7, 0.3, 10.7, 7.7), ctx, { type: 'living', labelAt: [8.7, 2.0] })
    addDivider(upper, { a: [4.6, 5.2], b: [6.6, 5.2] }, ctx)
  }

  // ---------------------------------------------------------------------------------------------
  // Attic: the strip between the slopes. Its outline is where the roof's outer surface is at the
  // attic floor; low knee walls stand where the ceiling is 0.6 m high.
  // ---------------------------------------------------------------------------------------------
  {
    const y0 = roundTo(inFromEave(Z_ATTIC), 2), y1 = roundTo(D - inFromEave(Z_ATTIC), 2)
    attic.outline = rect(0, y0, W, y1)
    const knee = roundTo(inFromEave(Z_ATTIC + 0.6 + ROOF_T), 2)
    const west = addWall(attic, { a: [0.15, y0], b: [0.15, y1], kind: 'exterior', thickness: 0.3 }, ctx)
    const east = addWall(attic, { a: [W - 0.15, y0], b: [W - 0.15, y1], kind: 'exterior', thickness: 0.3 }, ctx)
    addWall(attic, { a: [0.3, knee], b: [10.7, knee], kind: 'knee', thickness: 0.08, height: 0.6 }, ctx)
    addWall(attic, { a: [0.3, D - knee], b: [10.7, D - knee], kind: 'knee', thickness: 0.08, height: 0.6 }, ctx)
    const mid = addWall(attic, { a: [6.65, knee], b: [6.65, D - knee], thickness: 0.1 }, ctx)
    addOpening(attic, { kind: 'window', wallId: west.id, offset: D / 2 - y0, width: 0.9, sill: 0.9, head: 1.8 }, ctx)
    addOpening(attic, { kind: 'window', wallId: east.id, offset: D / 2 - y0, width: 0.9, sill: 0.9, head: 1.8 }, ctx)
    addOpening(attic, { kind: 'door', wallId: mid.id, offset: D / 2 - knee, width: 0.8, head: 1.95, swing: { hinge: 'a', side: 'left' } }, ctx)
    room(attic, 'Vindskontor', rect(0.3, knee + 0.04, 6.6, D - knee - 0.04), ctx, { type: 'office' })
    room(attic, 'Vindsrum', rect(6.7, knee + 0.04, 10.7, D - knee - 0.04), ctx, { type: 'other', labelAt: [9.6, 4.0] })
  }

  // ---------------------------------------------------------------------------------------------
  // Stairs
  // ---------------------------------------------------------------------------------------------
  // ground to upper: up the west run, five winders at the north wall, back along the east run
  house.stairs.push(stair(ids, prov, ground, upper, uWinderStair({
    origin: [SW_X0, SW_Y0], dir: [0, 1], turn: 'right', runWidth: 0.95, postWidth: 0.1, going: 0.25, runTreads: 5, winders: 5,
    turnDepth: roundTo(SW_Y1 - SW_Y0 - 5 * 0.25, 3), rise: Z_UPPER - Z_GROUND,
  })))
  // basement to ground: a straight flight under the east run, climbing south
  {
    const parts = straightStair({ foot: [SW_X1, 6.88], dir: [0, -1], width: 0.95, going: 0.24, treads: 12, rise: Z_GROUND - Z_BASEMENT })
    // a guard on the ground floor along the open side of the hole, up to the main stair's post
    parts.railings = [[[5.65, 4.0], [5.65, SW_Y0]]]
    house.stairs.push(stair(ids, prov, basement, ground, parts))
  }
  // upper to attic: a spiral in the family room, arriving under the ridge
  house.stairs.push(stair(ids, prov, upper, attic, spiralStair({
    centre: [8.3, 4.0], radius: 0.8, postRadius: 0.07, startDeg: 210, sweepDeg: 300, treads: 13, rise: Z_ATTIC - Z_UPPER,
  }), { form: 'spiral' }))

  // ---------------------------------------------------------------------------------------------
  // Roof: one steep gable roof, and three gable dormers as bodies of their own
  // ---------------------------------------------------------------------------------------------
  house.roofBodies.push({
    id: 'roof_main', prov: structuredClone(prov), role: 'main', shape: 'gable', outline: rect(0, 0, W, D), ridgeDeg: 0, pitchDeg: PITCH,
    eaveHeight: EAVE, overhang: { eave: 0.45, gable: 0.35 }, thickness: ROOF_T, cutouts: [],
  })
  house.roofBodies.push(dormer('roof_kupa_syd', prov, DORMERS.south.x0, DORMERS.south.x1, 'south', DORMERS.south.eave))
  house.roofBodies.push(dormer('roof_kupa_norr_1', prov, DORMERS.north1.x0, DORMERS.north1.x1, 'north', DORMERS.north1.eave))
  house.roofBodies.push(dormer('roof_kupa_norr_2', prov, DORMERS.north2.x0, DORMERS.north2.x1, 'north', DORMERS.north2.eave))

  // ---------------------------------------------------------------------------------------------
  // Outside: porch with the balcony on top, terrace on the east gable, steps, chimney
  // ---------------------------------------------------------------------------------------------
  const PX0 = 4.2, PX1 = 7.0, PY = -1.5
  const porch = { id: ids('plat'), prov: structuredClone(prov), kind: 'porch' as const, levelId: ground.id, polygon: rect(PX0, PY, PX1, 0), floorZ: Z_GROUND - 0.02, slabThickness: 0.2,
    railing: { height: 0.95, edges: [[[PX0, 0], [PX0, PY]], [[PX0, PY], [4.95, PY]], [[6.25, PY], [PX1, PY]], [[PX1, PY], [PX1, 0]]] as [P2, P2][], style: 'slats' },
    deck: { surface: 'deck-wood' }, slab: { color: '#d8d4cb' } }
  const balcony = { id: ids('plat'), prov: structuredClone(prov), kind: 'balcony' as const, levelId: upper.id, polygon: rect(PX0, PY, PX1, 0), floorZ: Z_UPPER - 0.02, slabThickness: 0.2,
    railing: { height: 1.0, edges: [[[PX0, 0], [PX0, PY]], [[PX0, PY], [PX1, PY]], [[PX1, PY], [PX1, 0]]] as [P2, P2][], style: 'slats' },
    deck: { surface: 'deck-wood' }, slab: { color: '#d8d4cb' } }
  const terrace = { id: ids('plat'), prov: structuredClone(prov), kind: 'terrace' as const, levelId: ground.id, polygon: rect(W, 1.6, W + 3.6, 6.4), floorZ: Z_GROUND - 0.05, slabThickness: Z_GROUND - 0.05,
    railing: { height: 0.95, edges: [[[W, 6.4], [W + 3.6, 6.4]], [[W + 3.6, 6.4], [W + 3.6, 1.6]], [[W + 3.6, 1.6], [W + 2.7, 1.6]], [[W + 1.3, 1.6], [W, 1.6]]] as [P2, P2][], style: 'slats' },
    deck: { surface: 'deck-wood' }, slab: { color: '#8f8f8b' } }
  house.exterior.platforms.push(porch, balcony, terrace)
  // the posts that carry the balcony stand on the ground and pass the porch deck
  for (const x of [PX0 + 0.1, PX1 - 0.1]) ground.columns.push({ id: ids('col'), prov: structuredClone(prov), at: [x, PY + 0.1], size: [0.14, 0.14], shape: 'rect' })
  room(ground, 'Terrass', rect(W, 1.6, W + 3.6, 6.4), ctx, { type: 'balcony', outdoor: true })
  room(upper, 'Balkong', rect(PX0, PY, PX1, 0), ctx, { type: 'balcony', outdoor: true })
  house.exterior.steps = [
    // from the porch down to the garden path, and from the terrace down to the lawn
    { id: ids('steps'), prov: structuredClone(prov), top: [[4.95, PY], [6.25, PY]], topZ: Z_GROUND - 0.02, going: 0.28, railing: { height: 0.9, sides: ['left', 'right'] } },
    { id: ids('steps'), prov: structuredClone(prov), top: [[W + 1.3, 1.6], [W + 2.7, 1.6]], topZ: Z_GROUND - 0.05, going: 0.28, surface: { surface: 'deck-wood' }, railing: { height: 0.9, sides: ['left'] } },
  ]
  house.exterior.chimneys.push({ id: ids('chim'), prov: structuredClone(prov), at: [3.6, 4.0], size: [0.7, 0.6], shape: 'rect', bottomZ: 9.3, topZ: 10.9, color: '#9a4a36', surface: 'brick' })
  // the chimney breast under it, on every floor; in the attic it runs up into the ridge, where the roof cuts it
  for (const l of [basement, ground, upper, attic]) l.columns.push({ id: ids('col'), prov: structuredClone(prov), at: [3.6, 4.0], size: [0.8, 0.7], shape: 'rect' })
  house.exterior.materials = {
    facade: { color: '#e4d8a9', surface: 'render' }, roof: { color: '#a5523a', surface: 'roof-tiles' }, plinth: { color: '#8f8f8b' },
    frames: { color: '#f4f2ec' }, door: { color: '#35543f' }, railing: { color: '#f0eee8' }, gutters: { color: '#c3c7cb' },
  }
  house.exterior.materialsProv = structuredClone(prov)
  // gutters along the main eaves, stopping either side of the front dormer
  const gz = roundTo(EAVE - 0.45 * TAN, 3)
  house.exterior.gutters = {
    id: ids('gut'), prov: structuredClone(prov),
    runs: [
      { from: [-0.35, -0.45], to: [DORMERS.south.x0, -0.45], z: gz }, { from: [DORMERS.south.x1, -0.45], to: [W + 0.35, -0.45], z: gz },
      { from: [-0.35, D + 0.45], to: [DORMERS.north1.x0, D + 0.45], z: gz }, { from: [DORMERS.north1.x1, D + 0.45], to: [DORMERS.north2.x0, D + 0.45], z: gz },
      { from: [DORMERS.north2.x1, D + 0.45], to: [W + 0.35, D + 0.45], z: gz },
    ],
    downpipeColor: '#f0eee8',
    downpipes: [{ at: [0.1, 0], topZ: gz }, { at: [W - 0.1, 0], topZ: gz }, { at: [0.1, D], topZ: gz }, { at: [W - 0.1, D], topZ: gz }],
  }

  // ---------------------------------------------------------------------------------------------
  // The plot: the house 10 m in from the west and 9 m from the street, a garage in the north-east
  // ---------------------------------------------------------------------------------------------
  const site = emptySite([10, 9], userProv(NOW))
  site.frame.origin = 'plot_sw_corner'
  site.frame.northDeg = 0
  const drawn: Provenance = { source: { kind: 'user', at: NOW }, status: 'user', confidence: 1 }
  site.plot = { id: ids('plot'), prov: drawn, polygon: rect(0, 0, 36, 28), areaM2: 1008 }
  site.roads.push({ id: ids('site'), prov: drawn, kind: 'street', surface: 'asphalt', centreline: [[-14, -3.5], [50, -3.5]], width: 6 })
  site.roads.push({ id: ids('site'), prov: drawn, kind: 'driveway', surface: 'gravel', polygon: rect(28.2, -0.5, 31.8, 18.5) })
  site.roads.push({ id: ids('site'), prov: drawn, kind: 'footway', surface: 'gravel', polygon: rect(14.95, -0.5, 16.25, 5.3) })
  site.barriers.push({ id: ids('site'), prov: drawn, kind: 'hedge', path: [[0.4, 0.4], [0.4, 27.6], [35.6, 27.6], [35.6, 0.4]], height: 1.4, width: 0.6 })
  site.barriers.push({ id: ids('site'), prov: drawn, kind: 'fence', path: [[0.4, 0.3], [14.6, 0.3]], height: 1.0 })
  site.barriers.push({ id: ids('site'), prov: drawn, kind: 'fence', path: [[16.6, 0.3], [27.8, 0.3]], height: 1.0 })
  site.vegetation.push({ id: ids('site'), prov: drawn, kind: 'tree', form: 'broadleaf', at: [4.5, 22.5], height: 9, crownDiameter: 6 })
  site.vegetation.push({ id: ids('site'), prov: drawn, kind: 'tree', form: 'broadleaf', at: [5.0, 4.5], height: 7, crownDiameter: 4.5 })
  site.vegetation.push({ id: ids('site'), prov: drawn, kind: 'tree', form: 'conifer', at: [23.5, 24.5], height: 10, crownDiameter: 3.5 })
  site.vegetation.push({ id: ids('site'), prov: drawn, kind: 'bush', at: [25.5, 6.0], height: 1.6, crownDiameter: 1.8 })
  site.buildings.push({
    id: ids('site'), prov: drawn, kind: 'outbuilding', polygon: rect(27, 18.5, 33, 25), height: 4.2, roof: { shape: 'gabled', ridgeDeg: 90 },
    color: '#e4d8a9', roofColor: '#a5523a', door: { at: [30, 18.5], width: 2.6, height: 2.1, color: '#35543f' },
  })
  site.landcover.push({ id: ids('site'), prov: drawn, kind: 'grass', path: rect(0, 0, 36, 28), closed: true })

  project.model = { rev: 1, basedOnAnalysisId: null, updatedAt: NOW, scaleConfirmed: true, house, site }

  // a little furniture on every floor, as the home stands today
  const idea = addIdea(project, { id: 'idea_today', name: 'Som det ser ut i dag', now: NOW }, { ids })
  idea.modelRev = 1
  idea.base = true
  idea.furniture = [
    ...furnish(ids, basement.id, [
      ['bokhylla', 'Bokhylla', [10.35, 5.5], [1.6, 0.4], 1.8, -90],
      ['skrivbord', 'Arbetsbord', [8.6, 6.9], [1.6, 0.8], 0.74],
    ]),
    ...furnish(ids, ground.id, [
      ['soffa-3', 'Soffa', [8.7, 6.9], [2.2, 0.9], 0.8],
      ['soffbord', 'Soffbord', [8.7, 5.6], [1.2, 0.6], 0.42],
      ['fatolj', 'Fåtölj', [7.4, 4.6], [0.8, 0.8], 0.8, -90],
      ['matbord-6', 'Matbord', [2.4, 2.3], [1.8, 0.9], 0.74],
      ['stol', 'Stol', [1.8, 1.65], [0.45, 0.5], 0.82, 180],
      ['stol', 'Stol', [3.0, 1.65], [0.45, 0.5], 0.82, 180],
      ['stol', 'Stol', [1.8, 2.95], [0.45, 0.5], 0.82],
      ['stol', 'Stol', [3.0, 2.95], [0.45, 0.5], 0.82],
    ]),
    ...furnish(ids, upper.id, [
      ['dubbelsang-180', 'Dubbelsäng', [2.4, 2.3], [1.8, 2.05], 0.5, -90],
      ['enkelsang-90', 'Säng', [1.2, 5.2], [0.9, 2.05], 0.5, 90],
      ['fatolj', 'Fåtölj', [9.9, 6.2], [0.8, 0.8], 0.8, 135],
    ]),
    ...furnish(ids, attic.id, [
      ['skrivbord', 'Skrivbord', [1.2, 4.0], [1.4, 0.7], 0.74, -90],
    ]),
  ]
  // outdoor furniture on two platforms: the terrace and the balcony
  idea.garden = [
    { id: ids('gard'), catalogId: 'loungesoffa', name: 'Loungesoffa', shape: 'box', at: [W + 2.4, 5.6], size: [2.0, 0.85], rotationDeg: 0, height: 0.72, onPlatformId: terrace.id, placedBy: 'user' },
    { id: ids('gard'), catalogId: 'planteringslåda', name: 'Planteringslåda', shape: 'box', at: [5.6, -1.2], size: [1.2, 0.4], rotationDeg: 0, height: 0.5, onPlatformId: balcony.id, placedBy: 'user' },
  ]
  idea.surfaces = [
    { target: { kind: 'level_floor', levelId: basement.id }, material: { surface: 'concrete' } },
  ]
  return project
}

function main(argv: string[]) {
  const check = argv.includes('--check')
  const project = buildFyraplan()
  const result = validateProject(project)
  for (const f of result.findings) console.log(`fyraplan: ${f.severity}: ${f.code}: ${f.message}`)
  if (!result.ok) throw new Error(`fyraplan has ${result.errors.length} errors; nothing written.`)
  const out = join(repo, 'app/src/samples/fyraplan/project.json')
  const text = serializeProject(project)
  if (check) {
    const same = existsSync(out) && readFileSync(out, 'utf8') === text
    console.log(`fyraplan: ${same ? 'up to date' : 'differs from the builder'}`)
    process.exit(same ? 0 : 1)
  }
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, text)
  const house = project.model!.house
  console.log(`fyraplan: wrote ${out} (${house.levels.length} levels, ${house.levels.reduce((n, l) => n + l.walls.length, 0)} walls, ${house.stairs.length} stairs, ${house.roofBodies.length} roof bodies)`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2))
