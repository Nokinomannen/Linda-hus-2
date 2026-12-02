// Writes the two hand-made sample projects:
//   app/src/samples/lagenhet-3rok/project.json   a flat: one level, about 75 m², no site, no roof
//   app/src/samples/enplansvilla/project.json    a one-storey villa: about 120 m², gable roof, a plot
//
//   cd app && npx tsx ../tools/build-samples.ts [--check]
//
// Both are invented layouts with ordinary Swedish dimensions. Nothing in them comes from a real
// home. Ids are sequential and the timestamps fixed, so the files are the same every time.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  addDivider, addDocument, addFixture, addIdea, addLevel, addOpening, addRoom, addWall, defaultFieldProv, emptyHouse, emptyProject, emptySite,
  polygonArea, roundTo, sequentialIds, unitsPerMetreFromPaperScale, userProv, validateProject,
  type BuildContext, type FurnitureItem, type HouseModel, type HouseProject, type IdFactory, type Level, type P2, type Provenance,
} from '../app/src/core/model/index'
import { serializeProject } from './lib/serialize'

const NOW = '2026-11-10T00:00:00Z'
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const rect = (x0: number, y0: number, x1: number, y1: number): P2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]

/** Rooms get the area a broker's plan would print: the outline's area to one decimal. */
function room(level: Level, name: string, polygon: P2[], ctx: BuildContext, extra: Partial<Parameters<typeof addRoom>[1]> = {}) {
  const outdoor = extra.outdoor
  return addRoom(level, { name, polygon, ...(outdoor ? {} : { statedAreaM2: roundTo(polygonArea(polygon), 1) }), ...extra }, ctx)
}

function furnish(ids: IdFactory, levelId: string, items: [catalogId: string, name: string, at: P2, size: [number, number], height: number, rotationDeg?: number, extra?: Partial<FurnitureItem>][]): FurnitureItem[] {
  return items.map(([catalogId, name, at, size, height, rotationDeg = 0, extra = {}]) => ({
    id: ids('furn'), catalogId, name, levelId, pose: { at, rotationDeg, elevation: 0 }, size, height, placedBy: 'user', ...extra,
  }))
}

// ---------------------------------------------------------------------------------------------
// Lägenhet 3 rok: 11.2 x 7.8 m outside, balcony to the south, entrance from the stairwell in the east
// ---------------------------------------------------------------------------------------------

function buildApartment(): HouseProject {
  const ids = sequentialIds('lgh')
  const project = emptyProject({ id: 'lagenhet-3rok', name: 'Trea med balkong', audience: 'maklare', now: NOW, dwelling: 'apartment' })

  // the customer uploaded one picture of the plan and set the scale by clicking two points
  const doc = addDocument(project, {
    id: 'doc_planskiss', fileName: 'planskiss.png', mime: 'image/png', bytes: 0, storageKey: '', uploadedAt: NOW,
    detected: { kind: 'floor_plan', confidence: 0.97 },
    pages: [{
      index: 1, width: 1600, height: 1200, unit: 'px', content: 'raster',
      views: [{
        id: 'view_plan', kind: 'plan', levelId: 'lvl_plan', bbox: [100, 60, 1500, 1140],
        scale: {
          unitsPerMetre: 120, method: 'user_two_points', confidence: 1, confirmed: { by: 'user', at: NOW },
          checks: [
            { method: 'user_two_points', expectedM: 5.0, measuredM: 5.0, note: 'Vardagsrummets bredd' },
            { method: 'door_width', expectedM: 0.8, measuredM: 0.8 },
          ],
        },
        frame: 'house',
        // house x = (px - 128) / 120, house y = (1068 - py) / 120
        toFrame: [roundTo(1 / 120, 9), 0, 0, roundTo(-1 / 120, 9), roundTo(-128 / 120, 9), roundTo(1068 / 120, 9)],
      }],
    }],
  })

  // the pipeline's reading of the picture
  const draftProv: Provenance = { source: { kind: 'document', documentId: doc.id, page: 1, viewId: 'view_plan' }, status: 'ai_draft', confidence: 0.85, basis: 'measured' }
  const ctx: BuildContext = { ids, prov: draftProv }
  const house: HouseModel = emptyHouse('apartment')
  house.frame.northDeg = 0
  const level = addLevel(house, { id: 'lvl_plan', name: 'Lägenheten', elevation: 0 }, ctx)

  // outer walls: facades to the south and north, neighbours to the west, the stairwell to the east
  const south = addWall(level, { a: [0, 0.15], b: [11.2, 0.15], kind: 'exterior', thickness: 0.3 }, ctx)
  const north = addWall(level, { a: [0, 7.65], b: [11.2, 7.65], kind: 'exterior', thickness: 0.3 }, ctx)
  addWall(level, { a: [0.15, 0.3], b: [0.15, 7.5], kind: 'party', thickness: 0.3 }, ctx)
  const east = addWall(level, { a: [11.05, 0.3], b: [11.05, 7.5], kind: 'party', thickness: 0.3 }, ctx)
  // inner walls, 10 cm
  const spine = addWall(level, { a: [0.3, 4.25], b: [10.9, 4.25], thickness: 0.1 }, ctx)
  addWall(level, { a: [5.35, 0.3], b: [5.35, 4.2], thickness: 0.1 }, ctx)
  addWall(level, { a: [8.45, 0.3], b: [8.45, 4.2], thickness: 0.1 }, ctx)
  const kitchenEast = addWall(level, { a: [5.95, 4.3], b: [5.95, 7.5], thickness: 0.1 }, ctx)
  const bathSouth = addWall(level, { a: [6.0, 5.35], b: [8.6, 5.35], thickness: 0.1 }, ctx)
  addWall(level, { a: [8.65, 5.3], b: [8.65, 7.5], thickness: 0.1 }, ctx)

  // windows and the balcony door to the south, the kitchen window to the north
  addOpening(level, { kind: 'window', wallId: south.id, offset: 2.3, width: 1.8, sill: 0.6, head: 2.2 }, ctx)
  addOpening(level, { kind: 'door', wallId: south.id, offset: 4.4, width: 0.9, glazing: { type: 'full' }, swing: { hinge: 'b', side: 'left' }, defaultOpen: false }, ctx)
  addOpening(level, { kind: 'window', wallId: south.id, offset: 6.9, width: 1.4 }, ctx)
  addOpening(level, { kind: 'window', wallId: south.id, offset: 9.7, width: 1.2 }, ctx)
  addOpening(level, { kind: 'window', wallId: north.id, offset: 2.4, width: 1.2, sill: 1.1, head: 2.2 }, ctx)
  // the front door, from the stairwell
  addOpening(level, { kind: 'door', wallId: east.id, offset: 5.6, width: 1.0, swing: { hinge: 'a', side: 'left' }, defaultOpen: false }, ctx)
  // inside
  addOpening(level, { kind: 'opening', wallId: spine.id, offset: 2.9, width: 1.6 }, ctx) // kitchen to living room
  addOpening(level, { kind: 'door', wallId: spine.id, offset: 7.5, width: 0.8, swing: { hinge: 'a', side: 'right' } }, ctx) // bedroom 1
  const smallDoor = addOpening(level, { kind: 'door', wallId: spine.id, offset: 9.3, width: 0.7, swing: { hinge: 'a', side: 'right' } }, ctx) // bedroom 2
  addOpening(level, { kind: 'opening', wallId: kitchenEast.id, offset: 0.5, width: 0.9 }, ctx) // hall to kitchen
  addOpening(level, { kind: 'door', wallId: bathSouth.id, offset: 1.2, width: 0.8, swing: { hinge: 'a', side: 'left' } }, ctx)

  room(level, 'Vardagsrum', rect(0.3, 0.3, 5.3, 4.2), ctx)
  room(level, 'Sovrum 1', rect(5.4, 0.3, 8.4, 4.2), ctx)
  room(level, 'Sovrum 2', rect(8.5, 0.3, 10.9, 4.2), ctx)
  room(level, 'Kök', rect(0.3, 4.3, 5.9, 7.5), ctx)
  room(level, 'Badrum', rect(6.0, 5.4, 8.6, 7.5), ctx)
  room(level, 'Hall', [[6.0, 4.3], [10.9, 4.3], [10.9, 7.5], [8.7, 7.5], [8.7, 5.3], [6.0, 5.3]], ctx)
  room(level, 'Balkong', rect(1.2, -1.5, 5.2, 0), ctx, { outdoor: true, statedAreaM2: 6 })
  house.footprint = { id: ids('out'), prov: structuredClone(draftProv), polygon: rect(0, 0, 11.2, 7.8) }
  house.exterior.platforms.push({
    id: ids('plat'), prov: structuredClone(draftProv), kind: 'balcony', levelId: level.id, polygon: rect(1.2, -1.5, 5.2, 0), floorZ: -0.02, slabThickness: 0.2,
    railing: { height: 1.1, edges: [[[1.2, 0], [1.2, -1.5]], [[1.2, -1.5], [5.2, -1.5]], [[5.2, -1.5], [5.2, 0]]], style: 'glass' },
  })
  house.exterior.platforms[0].prov.fields = { 'railing.height': defaultFieldProv('railing.height'), slabThickness: defaultFieldProv('platform.slabThickness') }

  // fixed fittings the plan shows: kitchen along the north wall, bathroom, wardrobes in the hall
  const fx = (catalogId: string, name: string, at: P2, size: [number, number], height: number, rotationDeg = 0, elevation = 0) =>
    addFixture(level, { catalogId, name, at, size, height, rotationDeg, elevation, prov: { ...structuredClone(draftProv), fields: { height: { source: { kind: 'default', rule: 'catalog.height' }, status: 'assumed', confidence: 0.5 } } } }, ctx)
  fx('kyl', 'Kyl och frys', [0.6, 7.2], [0.6, 0.6], 2.1)
  fx('bänkskåp', 'Bänkskåp', [1.2, 7.2], [0.6, 0.6], 0.9)
  fx('diskho', 'Diskho', [1.8, 7.2], [0.6, 0.6], 0.9)
  fx('diskmaskin', 'Diskmaskin', [2.4, 7.2], [0.6, 0.6], 0.9)
  fx('bänkskåp', 'Bänkskåp', [3.0, 7.2], [0.6, 0.6], 0.9)
  fx('spishäll', 'Spis', [3.6, 7.2], [0.6, 0.6], 0.9)
  fx('bänkskåp', 'Bänkskåp', [4.2, 7.2], [0.6, 0.6], 0.9)
  fx('väggskåp', 'Väggskåp', [1.2, 7.33], [0.6, 0.35], 0.7, 0, 1.4)
  fx('väggskåp', 'Väggskåp', [3.6, 7.33], [0.6, 0.35], 0.7, 0, 1.4)
  fx('väggskåp', 'Väggskåp', [4.2, 7.33], [0.6, 0.35], 0.7, 0, 1.4)
  fx('wc', 'WC', [6.5, 7.19], [0.37, 0.62], 0.8)
  fx('tvättställ', 'Tvättställ', [7.3, 7.27], [0.6, 0.45], 0.85)
  fx('dusch', 'Dusch', [8.15, 7.05], [0.9, 0.9], 2.0)
  fx('tvättmaskin', 'Tvättmaskin', [6.3, 5.7], [0.6, 0.6], 0.85, 180)
  fx('garderob', 'Garderob', [9.2, 7.2], [1.0, 0.6], 2.1)
  fx('garderob', 'Garderob', [10.2, 7.2], [1.0, 0.6], 2.1)

  // the draft is kept as it was read; the model is a copy that the customer then corrects
  project.analysis.push({
    id: 'run_forsta', createdAt: NOW, pipelineVersion: 'sample-1', engine: { kind: 'mock' },
    inputs: { documentIds: [doc.id], viewIds: ['view_plan'] },
    house: structuredClone(house), site: null, furniture: [],
    findings: [{
      code: 'door_width_uncertain', severity: 'info', elementIds: [smallDoor.id], levelId: level.id, at: [9.6, 4.25],
      message: 'Dörren till Sovrum 2 var svår att läsa av. Vi har gissat på 70 cm.',
    }],
  })
  project.model = { rev: 2, basedOnAnalysisId: 'run_forsta', updatedAt: NOW, scaleConfirmed: true, house, site: null }
  // every element was looked at in the 2D check: what was read from the picture now counts as verified
  const confirm = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(confirm)
    else if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>
      const p = o.status === 'ai_draft' ? o : null
      if (p) { p.status = 'verified'; p.confidence = 0.9 }
      for (const k in o) confirm(o[k])
    }
  }
  confirm(house)
  // one correction by the customer: the door to the small bedroom is 80 cm, not 70, and sits a little further in
  smallDoor.width = 0.8
  smallDoor.offset = 9.4
  smallDoor.prov = { ...userProv(NOW), fields: smallDoor.prov.fields }

  const idea = addIdea(project, { id: 'idea_start', name: 'Min möblering', now: NOW }, { ids })
  idea.modelRev = 2
  idea.furniture = furnish(ids, level.id, [
    ['soffa', 'Soffa', [0.85, 2.2], [2.2, 0.9], 0.8, -90],
    ['soffbord', 'Soffbord', [2.1, 2.2], [1.2, 0.6], 0.42, 90],
    ['tv', 'Tv', [5.1, 2.2], [1.24, 0.24], 0.78, 90, { pose: { at: [5.1, 2.2], rotationDeg: 90, elevation: 0.45 } }],
    ['bord', 'Matbord', [3.2, 5.6], [1.6, 0.9], 0.74],
    ['stol', 'Stol', [2.7, 5.0], [0.45, 0.5], 0.82, 180],
    ['stol', 'Stol', [3.7, 5.0], [0.45, 0.5], 0.82, 180],
    ['stol', 'Stol', [2.7, 6.2], [0.45, 0.5], 0.82],
    ['stol', 'Stol', [3.7, 6.2], [0.45, 0.5], 0.82],
    ['dubbelsäng', 'Dubbelsäng', [6.9, 1.4], [1.8, 2.05], 0.5, 180],
    ['enkelsäng', 'Säng', [10.4, 1.4], [0.9, 2.05], 0.5, 180],
    ['skrivbord', 'Skrivbord', [8.85, 3.0], [1.0, 0.6], 0.74, 90],
  ])
  idea.surfaces = [
    { target: { kind: 'room_walls', roomId: level.rooms.find(r => r.name === 'Sovrum 1')!.id }, material: { color: '#c9d2c4' } },
    { target: { kind: 'room_floor', roomId: level.rooms.find(r => r.name === 'Badrum')!.id }, material: { surface: 'tile-grey' } },
  ]
  return project
}

// ---------------------------------------------------------------------------------------------
// Enplansvilla: 15.6 x 8.8 m outside, gable roof with the ridge along the long side, a plot
// ---------------------------------------------------------------------------------------------

function buildVilla(): HouseProject {
  const ids = sequentialIds('villa')
  const project = emptyProject({ id: 'enplansvilla', name: 'Enplansvilla', audience: 'privat', now: NOW, dwelling: 'house', features: { surroundings: true } })

  const doc = addDocument(project, {
    id: 'doc_planritning', fileName: 'planritning.pdf', mime: 'application/pdf', bytes: 0, storageKey: '', uploadedAt: NOW,
    detected: { kind: 'floor_plan', confidence: 0.99, title: 'Planritning' },
    pages: [{
      index: 1, width: 842, height: 595, unit: 'pt', content: 'vector',
      views: [{
        id: 'view_plan', kind: 'plan', levelId: 'lvl_plan', bbox: [150, 150, 620, 430],
        scale: {
          unitsPerMetre: roundTo(unitsPerMetreFromPaperScale(100), 6), method: 'printed_scale', paperRatio: 100, confidence: 1,
          confirmed: { by: 'user', at: NOW },
          checks: [{ method: 'dimension_text', expectedM: 15.6, measuredM: 15.6, note: 'Husets längd' }, { method: 'door_width', expectedM: 0.9, measuredM: 0.9 }],
        },
        frame: 'house',
        toFrame: [0.0352778, 0, 0, -0.0352778, roundTo(-160 * 0.0352778, 6), roundTo(420 * 0.0352778, 6)],
      }],
    }],
  })
  const planProv: Provenance = { source: { kind: 'document', documentId: doc.id, page: 1, viewId: 'view_plan' }, status: 'verified', confidence: 0.9, basis: 'measured' }
  const ctx: BuildContext = { ids, prov: planProv }
  const house = emptyHouse('house')
  // no section or facade: floor level, ceiling height and slab are the standard guesses, marked as such
  const level = addLevel(house, { id: 'lvl_plan', name: 'Entréplan' }, ctx)

  const south = addWall(level, { a: [0, 0.175], b: [15.6, 0.175], kind: 'exterior', thickness: 0.35 }, ctx)
  const north = addWall(level, { a: [0, 8.625], b: [15.6, 8.625], kind: 'exterior', thickness: 0.35 }, ctx)
  const west = addWall(level, { a: [0.175, 0.35], b: [0.175, 8.45], kind: 'exterior', thickness: 0.35 }, ctx)
  const east = addWall(level, { a: [15.425, 0.35], b: [15.425, 8.45], kind: 'exterior', thickness: 0.35 }, ctx)
  const livingNorth = addWall(level, { a: [0.35, 4.4], b: [6.0, 4.4], thickness: 0.1 }, ctx)
  const cross = addWall(level, { a: [6.05, 0.35], b: [6.05, 8.45], thickness: 0.1 }, ctx)
  addWall(level, { a: [8.55, 0.35], b: [8.55, 4.35], thickness: 0.1 }, ctx)
  const bedSouth = addWall(level, { a: [8.5, 4.4], b: [15.25, 4.4], thickness: 0.1 }, ctx)
  addWall(level, { a: [10.95, 0.35], b: [10.95, 4.35], thickness: 0.1 }, ctx)
  const bedNorth = addWall(level, { a: [6.1, 5.6], b: [15.25, 5.6], thickness: 0.1 }, ctx)
  addWall(level, { a: [9.05, 5.65], b: [9.05, 8.45], thickness: 0.1 }, ctx)
  addWall(level, { a: [12.05, 5.65], b: [12.05, 8.45], thickness: 0.1 }, ctx)
  addWall(level, { a: [13.65, 5.65], b: [13.65, 8.45], thickness: 0.1 }, ctx)
  // the entrance hall runs straight into the corridor: a line on the floor, not a wall
  addDivider(level, { a: [6.1, 4.4], b: [8.5, 4.4] }, ctx)

  // south facade: living room window and sliding door to the terrace, front door, bathroom, bedroom 1
  addOpening(level, { kind: 'window', wallId: south.id, offset: 1.5, width: 1.4 }, ctx)
  addOpening(level, { kind: 'sliding_door', wallId: south.id, offset: 4.2, width: 2.0, panes: 2 }, ctx)
  addOpening(level, { kind: 'door', wallId: south.id, offset: 7.3, width: 1.0, glazing: { type: 'strip', width: 0.2, height: 1.5, bottom: 0.35 }, swing: { hinge: 'a', side: 'right' }, defaultOpen: false }, ctx)
  addOpening(level, { kind: 'window', wallId: south.id, offset: 9.75, width: 0.6, sill: 1.4, head: 2.0 }, ctx)
  addOpening(level, { kind: 'window', wallId: south.id, offset: 13.1, width: 1.6 }, ctx)
  // gables
  addOpening(level, { kind: 'window', wallId: west.id, offset: 2.0, width: 1.4 }, ctx)
  addOpening(level, { kind: 'window', wallId: west.id, offset: 5.0, width: 1.2 }, ctx)
  addOpening(level, { kind: 'window', wallId: east.id, offset: 2.0, width: 1.2 }, ctx)
  // north facade: kitchen, two bedrooms, wc
  addOpening(level, { kind: 'window', wallId: north.id, offset: 3.0, width: 1.8, sill: 1.1, head: 2.1 }, ctx)
  addOpening(level, { kind: 'window', wallId: north.id, offset: 7.55, width: 1.2 }, ctx)
  addOpening(level, { kind: 'window', wallId: north.id, offset: 10.55, width: 1.2 }, ctx)
  addOpening(level, { kind: 'window', wallId: north.id, offset: 12.85, width: 0.6, sill: 1.4, head: 2.0 }, ctx)
  // inside
  addOpening(level, { kind: 'opening', wallId: livingNorth.id, offset: 3.4, width: 2.0 }, ctx) // living room to kitchen
  addOpening(level, { kind: 'opening', wallId: cross.id, offset: 2.2, width: 1.2 }, ctx) // hall to living room
  addOpening(level, { kind: 'door', wallId: cross.id, offset: 4.65, width: 0.9, swing: { hinge: 'a', side: 'left' } }, ctx) // corridor to kitchen
  addOpening(level, { kind: 'door', wallId: bedSouth.id, offset: 0.9, width: 0.8, swing: { hinge: 'a', side: 'right' } }, ctx) // bathroom
  addOpening(level, { kind: 'door', wallId: bedSouth.id, offset: 3.5, width: 0.9, swing: { hinge: 'a', side: 'right' } }, ctx) // bedroom 1
  addOpening(level, { kind: 'door', wallId: bedNorth.id, offset: 1.4, width: 0.8, swing: { hinge: 'a', side: 'left' } }, ctx) // bedroom 2
  addOpening(level, { kind: 'door', wallId: bedNorth.id, offset: 4.4, width: 0.8, swing: { hinge: 'a', side: 'left' } }, ctx) // bedroom 3
  addOpening(level, { kind: 'door', wallId: bedNorth.id, offset: 6.75, width: 0.8, swing: { hinge: 'a', side: 'left' } }, ctx) // wc
  addOpening(level, { kind: 'door', wallId: bedNorth.id, offset: 8.4, width: 0.7, swing: { hinge: 'a', side: 'left' } }, ctx) // storage

  room(level, 'Vardagsrum', rect(0.35, 0.35, 6.0, 4.35), ctx)
  room(level, 'Kök', rect(0.35, 4.45, 6.0, 8.45), ctx)
  room(level, 'Hall', [[6.1, 0.35], [8.5, 0.35], [8.5, 4.4], [6.1, 4.4]], ctx, { labelAt: [7.3, 2.2] })
  room(level, 'Passage', [[6.1, 4.4], [8.5, 4.4], [8.5, 4.45], [15.25, 4.45], [15.25, 5.55], [6.1, 5.55]], ctx, { type: 'hall', labelAt: [10.5, 5.0] })
  room(level, 'Badrum', rect(8.6, 0.35, 10.9, 4.35), ctx)
  room(level, 'Sovrum 1', rect(11.0, 0.35, 15.25, 4.35), ctx)
  room(level, 'Sovrum 2', rect(6.1, 5.65, 9.0, 8.45), ctx)
  room(level, 'Sovrum 3', rect(9.1, 5.65, 12.0, 8.45), ctx)
  room(level, 'WC', rect(12.1, 5.65, 13.6, 8.45), ctx)
  room(level, 'Förråd', rect(13.7, 5.65, 15.25, 8.45), ctx)
  room(level, 'Altan', rect(2.4, -3.2, 6.4, 0), ctx, { type: 'balcony', outdoor: true })
  house.footprint = { id: ids('out'), prov: structuredClone(planProv), polygon: rect(0, 0, 15.6, 8.8) }

  // no facade drawing was uploaded: the roof is our standard guess and says so
  const roofGuess: Provenance = { source: { kind: 'default', rule: 'roof.shape' }, status: 'assumed', confidence: 0.5 }
  house.roofBodies.push({
    id: ids('roof'), prov: { ...roofGuess, fields: { pitchDeg: defaultFieldProv('roof.pitchDeg'), thickness: defaultFieldProv('roof.thickness'), 'overhang.eave': defaultFieldProv('roof.overhang.eave'), 'overhang.gable': defaultFieldProv('roof.overhang.gable') } },
    role: 'main', shape: 'gable', outline: rect(0, 0, 15.6, 8.8), ridgeDeg: 0, pitchDeg: 27,
    // high enough that the flat ceiling at 2.5 m is whole right out to the facade
    eaveHeight: 3.2, overhang: { eave: 0.4, gable: 0.3 }, thickness: 0.4, soffitZ: 2.8, cutouts: [],
  })
  house.exterior.platforms.push({ id: ids('plat'), prov: structuredClone(planProv), kind: 'terrace', levelId: level.id, polygon: rect(2.4, -3.2, 6.4, 0), floorZ: 0.15, slabThickness: 0.15 })
  house.exterior.chimneys.push({ id: ids('chim'), prov: { source: { kind: 'user', at: NOW }, status: 'user', confidence: 1 }, at: [5.3, 4.4], size: [0.5, 0.5], shape: 'rect', bottomZ: 2.7, topZ: 6.2 })
  house.exterior.materials = { facade: { color: '#e9e4d8' }, roof: { color: '#3f4144' }, plinth: { color: '#8d8f8c' }, frames: { color: '#ffffff' }, door: { color: '#2f4a3c' } }
  house.exterior.materialsProv = { source: { kind: 'user', at: NOW }, status: 'user', confidence: 1 }

  const fx = (catalogId: string, name: string, at: P2, size: [number, number], height: number, rotationDeg = 0, elevation = 0) =>
    addFixture(level, { catalogId, name, at, size, height, rotationDeg, elevation, prov: { ...structuredClone(planProv), fields: { height: { source: { kind: 'default', rule: 'catalog.height' }, status: 'assumed', confidence: 0.5 } } } }, ctx)
  // kitchen along the north wall, tall units by the west wall
  fx('kyl', 'Kyl', [0.65, 7.8], [0.6, 0.6], 2.1, 90)
  fx('frys', 'Frys', [0.65, 7.2], [0.6, 0.6], 2.1, 90)
  fx('bänkskåp', 'Bänkskåp', [1.5, 8.15], [0.6, 0.6], 0.9)
  fx('diskho', 'Diskho', [2.1, 8.15], [0.6, 0.6], 0.9)
  fx('diskmaskin', 'Diskmaskin', [2.7, 8.15], [0.6, 0.6], 0.9)
  fx('bänkskåp', 'Bänkskåp', [3.3, 8.15], [0.6, 0.6], 0.9)
  fx('spishäll', 'Spis', [3.9, 8.15], [0.6, 0.6], 0.9)
  fx('bänkskåp', 'Bänkskåp', [4.5, 8.15], [0.6, 0.6], 0.9)
  fx('bänkskåp', 'Bänkskåp', [5.1, 8.15], [0.6, 0.6], 0.9)
  fx('väggskåp', 'Väggskåp', [1.5, 8.28], [0.6, 0.35], 0.7, 0, 1.4)
  fx('väggskåp', 'Väggskåp', [4.5, 8.28], [0.6, 0.35], 0.7, 0, 1.4)
  fx('väggskåp', 'Väggskåp', [5.1, 8.28], [0.6, 0.35], 0.7, 0, 1.4)
  // bathroom with laundry
  fx('badkar', 'Badkar', [9.75, 0.73], [1.7, 0.75], 0.56, 180)
  fx('wc', 'WC', [8.92, 2.4], [0.37, 0.62], 0.8, 90)
  fx('tvättställ', 'Tvättställ', [8.83, 3.4], [0.6, 0.45], 0.85, 90)
  fx('tvättmaskin', 'Tvättmaskin', [10.6, 2.2], [0.6, 0.6], 0.85, -90)
  fx('torktumlare', 'Torktumlare', [10.6, 2.8], [0.6, 0.6], 0.85, -90)
  fx('dusch', 'Dusch', [10.45, 3.9], [0.9, 0.9], 2.0)
  // wc
  fx('wc', 'WC', [12.85, 8.14], [0.37, 0.62], 0.8)
  fx('tvättställ', 'Tvättställ', [12.33, 6.6], [0.6, 0.45], 0.85, 90)
  // wardrobes
  fx('garderob', 'Garderob', [8.2, 1.2], [1.0, 0.6], 2.1, -90)
  fx('garderob', 'Garderob', [14.95, 3.8], [1.0, 0.6], 2.1, -90)
  fx('garderob', 'Garderob', [8.7, 6.2], [1.0, 0.6], 2.1, -90)
  fx('garderob', 'Garderob', [11.7, 6.2], [1.0, 0.6], 2.1, -90)

  // the plot: drawn by the customer on the map, the house 8 m in from the street side
  const site = emptySite([8.2, 9.0], userProv(NOW))
  site.frame.origin = 'plot_sw_corner'
  site.frame.northDeg = 12
  const drawn: Provenance = { source: { kind: 'user', at: NOW }, status: 'user', confidence: 1 }
  site.plot = { id: ids('plot'), prov: drawn, polygon: rect(0, 0, 32, 26), areaM2: 832 }
  site.restrictions.push({ id: ids('site'), prov: drawn, kind: 'setback', polygon: rect(0, 0, 32, 4.5), rule: 'Minst 4,5 m från tomtgränsen mot gatan', own: true })
  site.roads.push({ id: ids('site'), prov: drawn, kind: 'street', surface: 'asphalt', centreline: [[-12, -3.5], [44, -3.5]], width: 6 })
  site.roads.push({ id: ids('site'), prov: drawn, kind: 'driveway', surface: 'gravel', polygon: rect(25.5, -0.5, 29.5, 9.5) })
  const guess = (rule: Parameters<typeof defaultFieldProv>[0]): Provenance => ({ ...drawn, fields: { height: defaultFieldProv(rule) } })
  site.barriers.push({ id: ids('site'), prov: guess('site.hedge.height'), kind: 'hedge', path: [[0.4, 0.4], [0.4, 25.6], [31.6, 25.6]], height: 1.5, width: 0.6 })
  site.barriers.push({ id: ids('site'), prov: guess('site.fence.height'), kind: 'fence', path: [[0.4, 0.3], [24.5, 0.3]], height: 1.2 })
  site.vegetation.push({ id: ids('site'), prov: guess('site.tree.height'), kind: 'tree', form: 'broadleaf', at: [4.5, 21.5], height: 8, crownDiameter: 5 })
  site.vegetation.push({ id: ids('site'), prov: guess('site.tree.height'), kind: 'tree', form: 'conifer', at: [28.5, 22.5], height: 9, crownDiameter: 3.5 })
  site.vegetation.push({ id: ids('site'), prov: guess('site.bush.height'), kind: 'bush', at: [20.5, 4.2], height: 1.5, crownDiameter: 1.6 })
  site.buildings.push({ id: ids('site'), prov: { ...drawn, fields: { height: defaultFieldProv('site.outbuilding.height') } }, kind: 'outbuilding', polygon: rect(25.0, 11.0, 30.5, 17.5), height: 3, roof: { shape: 'gabled', ridgeDeg: 90 } })
  site.landcover.push({ id: ids('site'), prov: drawn, kind: 'grass', path: rect(0, 0, 32, 26), closed: true })

  project.model = { rev: 1, basedOnAnalysisId: null, updatedAt: NOW, scaleConfirmed: true, house, site }

  const idea = addIdea(project, { id: 'idea_start', name: 'Första idén', now: NOW }, { ids })
  idea.modelRev = 1
  idea.furniture = furnish(ids, level.id, [
    ['hörnsoffa', 'Hörnsoffa', [1.8, 3.4], [2.7, 1.6], 0.8, 180],
    ['soffbord', 'Soffbord', [1.9, 1.9], [1.2, 0.6], 0.42],
    ['tv', 'Tv', [5.8, 1.2], [1.24, 0.24], 0.78, 90, { pose: { at: [5.8, 1.2], rotationDeg: 90, elevation: 0.45 } }],
    ['bord', 'Matbord', [3.2, 5.9], [1.8, 0.9], 0.74],
    ['stol', 'Stol', [2.6, 5.25], [0.45, 0.5], 0.82, 180],
    ['stol', 'Stol', [3.8, 5.25], [0.45, 0.5], 0.82, 180],
    ['stol', 'Stol', [2.6, 6.55], [0.45, 0.5], 0.82],
    ['stol', 'Stol', [3.8, 6.55], [0.45, 0.5], 0.82],
    ['dubbelsäng', 'Dubbelsäng', [13.1, 1.5], [1.8, 2.05], 0.5, 180],
    ['nattduksbord', 'Nattduksbord', [11.9, 0.65], [0.45, 0.4], 0.5],
    ['nattduksbord', 'Nattduksbord', [14.3, 0.65], [0.45, 0.4], 0.5],
    ['enkelsäng', 'Säng', [6.65, 7.3], [0.9, 2.05], 0.5],
    ['skrivbord', 'Skrivbord', [10.4, 8.05], [1.4, 0.7], 0.74],
    ['kontorsstol', 'Kontorsstol', [10.4, 7.3], [0.62, 0.62], 1.05, 180],
    ['hallbänk', 'Bänk', [6.7, 1.3], [1.0, 0.38], 0.46, 90],
  ])
  idea.surfaces = [
    { target: { kind: 'exterior', part: 'facade' }, material: { color: '#b9402f' } },
    { target: { kind: 'room_walls', roomId: level.rooms.find(r => r.name === 'Sovrum 2')!.id }, material: { color: '#d7e0e8' } },
  ]
  idea.garden = [
    { id: ids('gard'), catalogId: 'bil', name: 'Bil', shape: 'box', at: [27.5, 5.0], size: [4.7, 1.85], rotationDeg: 90, height: 1.5, placedBy: 'user' },
    { id: ids('gard'), catalogId: 'loungesoffa', name: 'Loungesoffa', shape: 'box', at: [3.6, -2.4], size: [2.0, 0.85], rotationDeg: 0, height: 0.72, onPlatformId: house.exterior.platforms[0].id, placedBy: 'user' },
  ]
  return project
}

// ---------------------------------------------------------------------------------------------

export const SAMPLE_BUILDERS = { 'lagenhet-3rok': buildApartment, enplansvilla: buildVilla }

function main(argv: string[]) {
  const check = argv.includes('--check')
  let stale = 0
  for (const [name, build] of Object.entries(SAMPLE_BUILDERS)) {
    const project = build()
    const result = validateProject(project)
    for (const f of result.findings) console.log(`${name}: ${f.severity}: ${f.code}: ${f.message}`)
    if (!result.ok) throw new Error(`${name} has ${result.errors.length} errors; nothing written.`)
    const out = join(repo, 'app/src/samples', name, 'project.json')
    const text = serializeProject(project)
    if (check) {
      const same = existsSync(out) && readFileSync(out, 'utf8') === text
      console.log(`${name}: ${same ? 'up to date' : 'differs from the builder'}`)
      if (!same) stale++
      continue
    }
    mkdirSync(dirname(out), { recursive: true })
    writeFileSync(out, text)
    const house = project.model!.house
    const area = house.levels.reduce((s, l) => s + l.rooms.reduce((t, r) => t + (r.outdoor || !r.polygon ? 0 : polygonArea(r.polygon)), 0), 0)
    console.log(`${name}: wrote ${out} (${house.levels[0].walls.length} walls, ${house.levels[0].openings.length} openings, ${house.levels[0].rooms.length} rooms, ${area.toFixed(1)} m²)`)
  }
  if (check) process.exit(stale ? 1 : 0)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2))
