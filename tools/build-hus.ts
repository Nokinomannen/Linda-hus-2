// Skriver husets två projekt:
//   app/src/samples/huset/project.json    huvudhuset: entréplan och övre plan under sadeltak med frontespis
//   app/src/samples/flygeln/project.json  flygeln: ett plan med sovloft
//
//   cd app && npx tsx ../tools/build-hus.ts [--check]
//
// Underlaget är mäklarannonsens fyra planritningar och foton. Ritningarna saknar måttsättning och
// skalstock. Allt mäts därför i pixlar på bilderna (1440 px breda) och räknas om till meter här.
//
// Skala: 55 px per meter på entréplanen. Uppskattad från dörrbredderna (50 px, cirka 0,9 m) och
// badkaret (92 px, cirka 1,7 m). Felmarginal cirka 10 %.
// Övre plan är ritat i en annan skala (64,9 px per meter, passat så att gavlarna möts) och har
// passats in i norr-söder efter trappan.
//
// Ram: meter, +x öster, +y norr, z = 0 marken vid fasaden, origo i husets ytterhörn i sydväst.
// Ingen adress, inga namn och ingen fastighetsbeteckning skrivs ut. Läget på jorden bara till en
// tiondels grad, för solens skull.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { straightStair, type StairParts } from '../app/src/core/geometry/stairs'
import {
  addDivider, addFixture, addIdea, addLevel, addOpening, addRoom, addWall, dormerDepth, emptyHouse, emptyProject, emptySite,
  polygonArea, roundTo, sequentialIds, validateProject,
  type BuildContext, type FurnitureItem, type HouseProject, type IdFactory, type Level, type P2, type Provenance, type Stair, type Wall,
} from '../app/src/core/model/index'
import { serializeProject } from './lib/serialize'

const NOW = '2026-12-02T00:00:00Z'
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const r3 = (v: number) => Math.round(v * 1000) / 1000
const pt = (x: number, y: number): P2 => [r3(x), r3(y)]
const rect = (x0: number, y0: number, x1: number, y1: number): P2[] => [pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)]

// ---------------------------------------------------------------------------------------------
// Underlag och status
// ---------------------------------------------------------------------------------------------

const PLAN: Provenance = { source: { kind: 'document', documentId: 'doc_planritningar', page: 1 }, status: 'verified', confidence: 0.7, basis: 'measured', note: 'mätt i pixlar på annonsens planritning, skalan uppskattad' }
const guess = (note: string): Provenance => ({ source: { kind: 'user', at: NOW }, status: 'assumed', confidence: 0.5, note: `antaget: ${note}` })
const PHOTO = (note: string): Provenance => ({ source: { kind: 'document', documentId: 'doc_bilder', page: 1 }, status: 'assumed', confidence: 0.6, basis: 'inferred', note: `uppskattat från foton: ${note}` })

function docs(project: HouseProject) {
  project.documents.push(
    {
      id: 'doc_planritningar', fileName: 'planritningar.jpg', mime: 'image/jpeg', bytes: 0, storageKey: '', uploadedAt: NOW,
      detected: { kind: 'floor_plan', confidence: 1, title: 'Annonsens fyra planritningar' }, declaredKind: 'floor_plan',
      pages: [{ index: 1, width: 1440, height: 1018, unit: 'px', content: 'raster', views: [] }],
    },
    {
      id: 'doc_bilder', fileName: 'bilder.zip', mime: 'application/zip', bytes: 0, storageKey: '', uploadedAt: NOW,
      detected: { kind: 'photo', confidence: 1, title: 'Annonsens foton' }, declaredKind: 'photo',
      pages: [{ index: 1, width: 1440, height: 960, unit: 'px', content: 'raster', views: [] }],
    },
  )
}

function room(level: Level, name: string, polygon: P2[], ctx: BuildContext, extra: Partial<Parameters<typeof addRoom>[1]> = {}) {
  return addRoom(level, { name, polygon, ...(extra.outdoor ? {} : { statedAreaM2: roundTo(polygonArea(polygon), 1) }), ...extra }, ctx)
}

type Row = [catalogId: string, name: string, at: P2, size: [number, number], height: number, rotationDeg?: number, elevation?: number]
/** rot: 0 ryggen mot norr, 90 mot väster, 180 mot söder, 270 mot öster */
function furnish(ids: IdFactory, level: Level, rows: Row[]): FurnitureItem[] {
  return rows.map(([catalogId, name, at, size, height, rotationDeg = 0, elevation = 0]) => ({
    id: ids('furn'), catalogId, name, levelId: level.id, pose: { at, rotationDeg, elevation }, size, height, placedBy: 'ai', params: { guess: true },
  }))
}
function fixtures(level: Level, ctx: BuildContext, rows: Row[]) {
  for (const [catalogId, name, at, size, height, rotationDeg = 0, elevation = 0] of rows) addFixture(level, { catalogId, name, at, size, height, rotationDeg, elevation }, ctx)
}

function stair(ids: IdFactory, prov: Provenance, from: Level, to: Level, parts: StairParts): Stair {
  return {
    id: ids('stair'), prov: structuredClone(prov), fromLevelId: from.id, toLevelId: to.id, riserCount: parts.steps.length + 1, well: parts.well,
    geometry: { kind: 'explicit', steps: parts.steps }, railings: parts.railings,
  }
}

/** ett hål i en vägg mellan två punkter på ritningen: mitten och bredden */
function hole(level: Level, wall: Wall, a: P2, b: P2, o: { kind: 'window' | 'door' | 'double_door' | 'opening'; sill?: number; head?: number; glazed?: boolean; swing?: 'left' | 'right'; minWidth?: number; panes?: number }, ctx: BuildContext) {
  const width = r3(Math.max(Math.hypot(b[0] - a[0], b[1] - a[1]), o.minWidth ?? 0))
  const at = pt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
  return addOpening(level, {
    kind: o.kind, wallId: wall.id, at, width, ...(o.sill !== undefined ? { sill: o.sill } : {}), ...(o.head !== undefined ? { head: o.head } : {}),
    ...(o.glazed ? { glazing: { type: 'full' as const } } : {}), ...(o.panes ? { panes: o.panes } : {}),
    ...(o.kind === 'door' ? { swing: { hinge: 'a' as const, side: o.swing ?? 'left' } } : {}),
    ...(o.kind === 'door' || o.kind === 'double_door' ? { defaultOpen: o.kind === 'door' && !o.glazed } : {}),
  }, ctx)
}

const COLORS = {
  facade: '#efebe1', roof: '#3b3f44', plinth: '#a29d93', frames: '#f4f2ec', door: '#56704f', gutters: '#3b3f44', flashing: '#3b3f44',
}

// =============================================================================================
// Huvudhuset
// =============================================================================================

const S = 55
/** entréplanets ritning: ytterhörnet i nordväst ligger på (424, 166), i sydost på (1081, 581) */
const g = (px: number, py: number): P2 => pt((px - 424) / S, (581 - py) / S)
const W = r3(657 / S), D = r3(415 / S)
/** murarna: kalksten, tjocka med djupa fönsternischer (annonsen). Tjockleken är antagen. */
const T = 0.45
/** inne i murarna */
const IN = { x0: T, x1: W - T, y0: T, y1: D - T }
const clampIn = (p: P2): P2 => pt(Math.min(IN.x1, Math.max(IN.x0, p[0])), Math.min(IN.y1, Math.max(IN.y0, p[1])))
/** övre planets ritning, inpassad: gavlarna mot gavlarna, trappan mot trappan */
const SU = 64.9
const u = (px: number, py: number): P2 => clampIn(pt(0.18 + (px - 364) / SU, 7.8 - (py - 146) / SU))

/** golvens höjd över marken, takhöjder (uppskattade från foton och normala mått i ett hus från 1800-talet) */
const Z_GROUND = 0.35, Z_UPPER = 2.9
/** taket: takfot där takets ytteryta möter fasadlinjen, lutning. Uppskattat från foton. */
const EAVE = 3.95, PITCH = 40
/** öster om trappan på övre plan: väggarna där flyttas hit så att de står fritt från trapphålet */
const X_EAST_OF_STAIR = 7.5

export function buildHuset(): HouseProject {
  const ids = sequentialIds('hus')
  const project = emptyProject({ id: 'huset', name: 'Huset', audience: 'privat', now: NOW, dwelling: 'house', geo: { lat: 57.7, lon: 18.4 }, features: { surroundings: true, roofBodies: true } })
  docs(project)
  const ctx: BuildContext = { ids, prov: PLAN }
  const house = emptyHouse('house')
  house.frame.northDeg = 0
  house.footprint = { id: ids('out'), prov: structuredClone(PLAN), polygon: rect(0, 0, W, D) }

  const ground = addLevel(house, { id: 'lvl_entre', name: 'Entréplan', kind: 'storey', elevation: Z_GROUND, ceilingHeight: 2.3, slabThickness: 0.3, prov: PHOTO('takhöjd och golvhöjd') }, ctx)
  const upper = addLevel(house, { id: 'lvl_ovre', name: 'Övre plan', kind: 'storey', elevation: Z_UPPER, ceilingHeight: 2.35, slabThickness: 0.25, prov: PHOTO('takhöjd och bjälklag') }, ctx)

  const shell = (level: Level) => {
    const h = T / 2
    return {
      south: addWall(level, { a: [0, h], b: [W, h], kind: 'exterior', thickness: T }, ctx),
      north: addWall(level, { a: [0, r3(D - h)], b: [W, r3(D - h)], kind: 'exterior', thickness: T }, ctx),
      west: addWall(level, { a: [h, T], b: [h, r3(D - T)], kind: 'exterior', thickness: T }, ctx),
      east: addWall(level, { a: [r3(W - h), T], b: [r3(W - h), r3(D - T)], kind: 'exterior', thickness: T }, ctx),
    }
  }

  // ---------------------------------- entréplan ----------------------------------
  {
    const s = shell(ground)
    const wall = (a: P2, b: P2, t = 0.12) => addWall(ground, { a: clampIn(a), b: clampIn(b), thickness: t }, ctx)
    const win = { kind: 'window' as const, sill: 0.8, head: 1.9, panes: 2 }
    // norr: hög glasdörr i köket, pardörrar i glas mot trädgården, badrummets två fönster
    hole(ground, s.north, g(530, 166), g(577, 166), { kind: 'door', glazed: true, head: 2.2, swing: 'right' }, ctx)
    hole(ground, s.north, g(722, 166), g(785, 166), { kind: 'double_door', glazed: true, head: 2.1 }, ctx)
    hole(ground, s.north, g(885, 166), g(925, 166), { kind: 'window', sill: 1.1, head: 1.9 }, ctx)
    hole(ground, s.north, g(1000, 166), g(1040, 166), { kind: 'window', sill: 1.1, head: 1.9 }, ctx)
    // väster: köksfönstret över diskbänken, sovrummet
    hole(ground, s.west, g(424, 255), g(424, 310), { ...win, sill: 1.0 }, ctx)
    hole(ground, s.west, g(424, 485), g(424, 530), win, ctx)
    // söder: sovrum, entrédörren, vardagsrum
    hole(ground, s.south, g(557, 581), g(607, 581), win, ctx)
    const front = hole(ground, s.south, g(740, 581), g(788, 581), { kind: 'door', head: 2.0, minWidth: 0.9, swing: 'left' }, ctx)
    front.color = COLORS.door
    front.defaultOpen = false
    hole(ground, s.south, g(930, 581), g(985, 581), win, ctx)
    // öster: vardagsrum
    hole(ground, s.east, g(1081, 480), g(1081, 535), win, ctx)

    // innerväggar
    wall(g(424, 395), g(690, 395), 0.15) // kök mot sovrum
    const bedEast = wall(g(687, 395), g(687, 581)) // sovrum mot hall
    hole(ground, bedEast, g(687, 482), g(687, 520), { kind: 'door', minWidth: 0.8, swing: 'right' }, ctx)
    const hallNorth = wall(g(687, 475), g(835, 475)) // hall mot kök: en öppning
    hole(ground, hallNorth, g(745, 475), g(793, 475), { kind: 'opening', head: 2.1, minWidth: 0.85 }, ctx)
    const spine = wall(g(835, 166), g(835, 581)) // kök och hall mot vardagsrum och badrum
    hole(ground, spine, g(835, 198), g(835, 238), { kind: 'door', minWidth: 0.75, swing: 'left' }, ctx) // badrum
    hole(ground, spine, g(835, 380), g(835, 452), { kind: 'opening', head: 2.1 }, ctx) // kök till vardagsrum
    wall(g(835, 288), g(1081, 288)) // badrum mot vardagsrum
    // skafferiet i köket (SK)
    const pantry = wall(g(424, 228), g(470, 228), 0.08)
    void pantry
    wall(g(505, 166), g(505, 196), 0.08)

    // murstocken mellan kök och hall
    const [cx0, cy1] = g(668, 395), [cx1, cy0] = g(690, 458)
    ground.columns.push({ id: ids('col'), prov: structuredClone(PLAN), at: pt((cx0 + cx1) / 2, (cy0 + cy1) / 2), size: [r3(cx1 - cx0), r3(cy1 - cy0)], shape: 'rect' })

    room(ground, 'Kök', [g(424, 166), g(835, 166), g(835, 475), g(687, 475), g(687, 395), g(424, 395)].map(clampIn), ctx, { type: 'kitchen', labelAt: g(560, 280) })
    room(ground, 'Sovrum', [g(424, 395), g(687, 395), g(687, 581), g(424, 581)].map(clampIn), ctx, { type: 'bedroom' })
    room(ground, 'Hall', [g(687, 475), g(835, 475), g(835, 581), g(687, 581)].map(clampIn), ctx, { type: 'hall' })
    room(ground, 'Vardagsrum', [g(835, 288), g(1081, 288), g(1081, 581), g(835, 581)].map(clampIn), ctx, { type: 'living' })
    room(ground, 'Badrum', [g(835, 166), g(1081, 166), g(1081, 288), g(835, 288)].map(clampIn), ctx, { type: 'bathroom' })

    // fast inredning som ritningen visar: kök i vinkel, badrum, garderober, öppen spis
    const kx = r3(T + 0.3), ky = r3(g(0, 395)[1] + 0.075 + 0.3)
    fixtures(ground, ctx, [
      ['bankskap-60', 'Bänkskåp', pt(kx, ky), [0.6, 0.6], 0.9, 180],
      ['bankskap-60', 'Bänkskåp', pt(kx, ky + 0.6), [0.6, 0.6], 0.9, 90],
      ['diskmaskin', 'Diskmaskin', pt(kx, ky + 1.2), [0.6, 0.6], 0.85, 90],
      ['diskho', 'Diskho', pt(kx, ky + 1.8), [0.6, 0.6], 0.9, 90],
      ['bankskap-60', 'Bänkskåp', pt(kx, ky + 2.4), [0.6, 0.6], 0.9, 90],
      ['spishall-60', 'Spishäll', pt(kx + 0.6, ky), [0.6, 0.6], 0.9, 180],
      ['bankskap-60', 'Bänkskåp', pt(kx + 1.2, ky), [0.6, 0.6], 0.9, 180],
      ['hogskap-60', 'Ugn och mikro', pt(kx + 1.8, ky), [0.6, 0.6], 2.1, 180],
      ['bankskap-60', 'Bänkskåp', pt(kx + 2.4, ky), [0.6, 0.6], 0.9, 180],
      ['kyl', 'Kylskåp', pt(kx + 3.0, ky), [0.6, 0.6], 1.85, 180],
      ['frys', 'Frysskåp', pt(kx + 3.6, ky), [0.6, 0.6], 1.85, 180],
      ['badkar-160', 'Badkar', pt(r3(IN.x1 - 0.36), r3((IN.y1 + g(0, 288)[1] + 0.06) / 2)), [1.55, 0.7], 0.56, 270],
      ['kommod-80', 'Kommod med handfat', pt(g(949, 0)[0], r3(IN.y1 - 0.23)), [0.8, 0.45], 0.85, 0],
      ['wc', 'WC', pt(g(997, 0)[0], r3(IN.y1 - 0.33)), [0.38, 0.65], 0.8, 0],
      ['tvattpelare', 'Tvättpelare', pt(g(889, 0)[0], r3(IN.y1 - 0.32)), [0.6, 0.62], 1.75, 0],
      ['garderob-100', 'Garderob', pt(r3(g(687, 0)[0] - 0.06 - 0.3), g(0, 428)[1]), [1.0, 0.6], 2.1, 270],
      ['oppen-spis', 'Öppen spis', pt(r3(IN.x1 - 0.21), g(0, 367)[1]), [1.2, 0.42], 2.2, 270],
    ])
  }

  // ---------------------------------- övre plan ----------------------------------
  {
    const s = shell(upper)
    const wall = (a: P2, b: P2, t = 0.1) => addWall(upper, { a, b, thickness: t }, ctx)
    const east = (p: P2): P2 => pt(X_EAST_OF_STAIR, p[1])
    // gavelfönstren och frontespisens två fönster mot norr
    hole(upper, s.west, u(364, 432), u(364, 488), { kind: 'window', sill: 0.8, head: 1.75, panes: 2 }, ctx)
    hole(upper, s.east, u(1140, 410), u(1140, 465), { kind: 'window', sill: 0.8, head: 1.75, panes: 2 }, ctx)
    hole(upper, s.north, [u(558, 146)[0], s.north.a[1]], [u(612, 146)[0], s.north.a[1]], { kind: 'window', sill: 0.8, head: 1.85, panes: 2 }, ctx)
    hole(upper, s.north, [u(715, 146)[0], s.north.a[1]], [u(740, 146)[0], s.north.a[1]], { kind: 'window', sill: 1.0, head: 1.6 }, ctx)

    wall(u(447, 146), u(447, 290)) // frontespisens västra sida
    wall(east(u(833, 146)), east(u(833, 290))) // frontespisens östra sida
    wall(east(u(833, 290)), u(1140, 290)) // stora sovrummet mot norr
    wall(u(364, 290), u(447, 290))
    wall(u(658, 146), u(658, 235)) // sovrum mot kontor
    wall(u(447, 296), u(612, 296)) // sovrum mot klädkammare
    wall(u(612, 268), u(612, 365))
    const office = wall(u(665, 255), east(u(822, 255))) // kontoret mot hallen
    hole(upper, office, u(678, 255), u(718, 255), { kind: 'door', minWidth: 0.75, swing: 'left' }, ctx)
    wall(u(364, 365), u(555, 365)) // klädkammare mot sovrum
    wall(u(590, 365), u(628, 365))
    wall(u(668, 365), u(750, 365))
    wall(u(757, 315), u(757, 370), 0.18) // väggen väster om trappan
    const big = wall(east(u(825, 290)), east(u(825, 601))) // hallen mot stora sovrummet
    hole(upper, big, east(u(825, 490)), east(u(825, 530)), { kind: 'door', minWidth: 0.8, swing: 'right' }, ctx)
    const westBed = wall(u(603, 425), u(603, 555)) // sovrummet i väster mot hallen
    void westBed
    const eaves = wall(u(364, 555), east(u(825, 555))) // kattvinden
    hole(upper, eaves, u(698, 555), u(738, 555), { kind: 'door', head: 1.2, minWidth: 0.6, swing: 'left' }, ctx)
    // murstocken genom övre plan
    const [mx0, my1] = u(603, 450), [mx1, my0] = u(643, 525)
    upper.columns.push({ id: ids('col'), prov: structuredClone(PLAN), at: pt((mx0 + mx1) / 2, (my0 + my1) / 2), size: [r3(mx1 - mx0), r3(my1 - my0)], shape: 'rect' })

    room(upper, 'Sovrum', rect(u(447, 0)[0] + 0.05, u(0, 296)[1] + 0.05, u(658, 0)[0] - 0.05, IN.y1), ctx, { type: 'bedroom', labelAt: u(540, 220) })
    room(upper, 'Kontor', rect(u(658, 0)[0] + 0.05, u(0, 255)[1] + 0.05, X_EAST_OF_STAIR - 0.05, IN.y1), ctx, { type: 'office' })
    room(upper, 'Klädkammare', rect(u(447, 0)[0] + 0.05, u(0, 365)[1] + 0.05, u(612, 0)[0] - 0.05, u(0, 296)[1] - 0.05), ctx, { type: 'closet' })
    room(upper, 'Sovrum', rect(IN.x0, u(0, 555)[1] + 0.05, u(603, 0)[0] - 0.05, u(0, 365)[1] - 0.05), ctx, { type: 'bedroom' })
    room(upper, 'Hall', [pt(u(612, 0)[0] + 0.05, u(0, 255)[1] - 0.05), pt(X_EAST_OF_STAIR - 0.05, u(0, 255)[1] - 0.05), pt(X_EAST_OF_STAIR - 0.05, u(0, 555)[1] + 0.05), pt(u(603, 0)[0] + 0.05, u(0, 555)[1] + 0.05), pt(u(603, 0)[0] + 0.05, u(0, 365)[1] - 0.05), pt(u(612, 0)[0] + 0.05, u(0, 365)[1] - 0.05)], ctx, { type: 'hall', labelAt: u(690, 470) })
    room(upper, 'Sovrum', rect(X_EAST_OF_STAIR + 0.05, IN.y0, IN.x1, u(0, 290)[1] - 0.05), ctx, { type: 'bedroom', labelAt: u(980, 440) })
    room(upper, 'Kattvind', rect(IN.x0, IN.y0, X_EAST_OF_STAIR - 0.05, u(0, 555)[1] - 0.05), ctx, { type: 'storage' })
    addDivider(upper, { a: pt(u(612, 0)[0], u(0, 365)[1]), b: pt(u(668, 0)[0], u(0, 365)[1]) }, ctx)
  }

  // ---------------------------------- trappan ----------------------------------
  // Rak och brant trappa längs väggen mot vardagsrummet, upp mot norr (ritning 1). Foten flyttad lite
  // söderut så att stegen blir normala för en gammal trappa: 12 steg på 0,21 m.
  {
    const x0 = r3(g(793, 0)[0] - 0.05), width = r3(g(835, 0)[0] - 0.06 - x0)
    const parts = straightStair({ foot: [x0, r3(g(0, 368)[1] - 0.05)], dir: [0, 1], width, going: 0.18, treads: 11, rise: r3(Z_UPPER - Z_GROUND) })
    const top = parts.well[1][1]
    parts.railings = [[[x0, r3(top - 1.2)], [x0, top]]]
    house.stairs.push(stair(ids, PLAN, ground, upper, parts))
  }

  // ---------------------------------- taket ----------------------------------
  const roofProv = PHOTO('takfot, lutning och utsprång')
  house.roofBodies.push({
    id: 'roof_main', prov: structuredClone(roofProv), role: 'main', shape: 'gable', outline: rect(0, 0, W, D), ridgeDeg: 0, pitchDeg: PITCH,
    eaveHeight: EAVE, overhang: { eave: 0.35, gable: 0.25 }, thickness: 0.3, cutouts: [],
  })
  // frontespisen mot norr: syns på fotot av baksidan och i övre planets form
  {
    const x0 = u(447, 0)[0] - T, x1 = X_EAST_OF_STAIR + T * 0.4
    const depth = roundTo(dormerDepth({ eaveHeight: EAVE, pitchDeg: PITCH }, { eaveHeight: EAVE, pitchDeg: PITCH, width: x1 - x0 }) + 0.3, 2)
    house.roofBodies.push({
      id: 'roof_frontespis', prov: PHOTO('frontespisens bredd från övre planets ritning'), role: 'main', shape: 'gable',
      outline: rect(x0, r3(D - depth), x1, D), ridgeDeg: 90, pitchDeg: PITCH, eaveHeight: EAVE, overhang: { eave: 0.3, gable: 0.25 }, thickness: 0.3, cutouts: [],
    })
  }

  // ---------------------------------- utsidan ----------------------------------
  const ex = house.exterior
  ex.materials = {
    facade: { color: COLORS.facade, surface: 'render', note: 'vitputsad kalksten' },
    roof: { color: COLORS.roof, note: 'plåttak, mörkgrått' },
    plinth: { color: COLORS.plinth, surface: 'render' },
    frames: { color: '#3b2a22', note: 'mörka fönsterbågar' },
    door: { color: COLORS.door, note: 'grön entrédörr' },
    gutters: { color: COLORS.gutters },
    flashing: { color: COLORS.flashing },
  }
  ex.materialsProv = PHOTO('färger')
  ex.chimneys.push({ id: ids('chim'), prov: PHOTO('skorstenens läge'), at: pt(4.6, 3.45), size: [0.55, 0.55], shape: 'rect', bottomZ: 6.2, topZ: 7.9, color: '#d9d4ca', surface: 'render' })
  // stensatt uteplats i söderläge framför västra delen, och ett trappsteg vid entrén
  ex.platforms.push({
    id: ids('plat'), prov: PHOTO('uteplatsens storlek'), kind: 'terrace', levelId: ground.id, polygon: rect(0.6, -4.2, 5.0, 0), floorZ: 0.08, slabThickness: 0.08,
    deck: { surface: 'paving', color: '#c9c3b5' }, slab: { color: '#bdb6a6' },
  })
  const doorX = g(764, 0)[0]
  ex.steps = [{ id: ids('steps'), prov: guess('ett steg vid entrén'), top: [pt(doorX + 0.6, 0), pt(doorX - 0.6, 0)], topZ: r3(Z_GROUND - 0.02), going: 0.35 }]

  // ---------------------------------- tomten ----------------------------------
  const site = emptySite([14, 16], guess('husets läge på tomten'))
  site.frame.origin = 'plot_sw_corner'
  site.frame.northDeg = 0
  const drawn = guess('tomten är förenklad')
  site.plot = { id: ids('plot'), prov: drawn, polygon: rect(0, 0, 60, 60), areaM2: 3600 }
  site.landcover.push({ id: ids('site'), prov: drawn, kind: 'grass', path: rect(0, 0, 60, 60), closed: true })
  // flygeln står öster om huset (foton). Den finns som eget hus att gå in i: Flygeln.
  site.buildings.push({ id: ids('site'), prov: PHOTO('flygelns läge'), kind: 'outbuilding', polygon: FLYGEL_I_TOMTEN(14, 16), height: 5.1, roof: { shape: 'gabled', ridgeDeg: 90 }, color: '#f2efe8', roofColor: '#2d3034' })
  site.vegetation.push({ id: ids('site'), prov: drawn, kind: 'tree', form: 'broadleaf', at: [9, 26], height: 7, crownDiameter: 6 })
  site.vegetation.push({ id: ids('site'), prov: drawn, kind: 'tree', form: 'conifer', at: [26, 40], height: 14, crownDiameter: 5 })
  project.model = { rev: 1, basedOnAnalysisId: null, updatedAt: NOW, scaleConfirmed: true, house, site }

  // ---------------------------------- möblering ----------------------------------
  const idea = addIdea(project, { id: 'idea_start', name: 'Första möbleringen', now: NOW }, { ids })
  idea.modelRev = 1
  const table: P2 = pt(3.7, 5.55)
  idea.furniture = [
    ...furnish(ids, ground, [
      ['matbord-6', 'Matbord', table, [1.8, 0.9], 0.74, 0],
      ['stol', 'Stol', pt(table[0] - 0.55, table[1] + 0.65), [0.45, 0.5], 0.82, 0],
      ['stol', 'Stol', pt(table[0] + 0.55, table[1] + 0.65), [0.45, 0.5], 0.82, 0],
      ['stol', 'Stol', pt(table[0] - 0.55, table[1] - 0.65), [0.45, 0.5], 0.82, 180],
      ['stol', 'Stol', pt(table[0] + 0.55, table[1] - 0.65), [0.45, 0.5], 0.82, 180],
      ['dubbelsang-180', 'Dubbelsäng', pt(T + 1.03, 1.9), [1.8, 2.05], 0.5, 90],
      ['nattduksbord', 'Nattduksbord', pt(T + 0.25, 0.7), [0.45, 0.4], 0.5, 90],
      ['soffa-3', 'Soffa', pt(r3(g(835, 0)[0] + 0.06 + 0.46), 2.6), [2.1, 0.9], 0.8, 90],
      ['soffbord', 'Soffbord', pt(r3(g(835, 0)[0] + 1.7), 2.6), [1.2, 0.6], 0.42, 90],
      ['fatolj', 'Fåtölj', pt(10.2, 1.05), [0.75, 0.8], 0.8, 180],
      ['bokhylla', 'Bokhylla', pt(9.0, r3(g(0, 288)[1] - 0.06 - 0.18)), [0.8, 0.35], 1.9, 0],
      ['hallbank', 'Bänk', pt(r3(g(835, 0)[0] - 0.06 - 0.2), 1.0), [1.0, 0.38], 0.46, 270],
    ]),
    ...furnish(ids, upper, [
      ['dubbelsang-180', 'Dubbelsäng', pt(9.7, r3(u(0, 290)[1] - 0.06 - 1.03)), [1.8, 2.05], 0.5, 0],
      ['nattduksbord', 'Nattduksbord', pt(8.55, r3(u(0, 290)[1] - 0.26)), [0.45, 0.4], 0.5, 0],
      ['nattduksbord', 'Nattduksbord', pt(10.85, r3(u(0, 290)[1] - 0.26)), [0.45, 0.4], 0.5, 0],
      ['sang-140', 'Säng', pt(T + 1.03, r3((u(0, 555)[1] + u(0, 365)[1]) / 2)), [1.4, 2.05], 0.5, 90],
      ['enkelsang-90', 'Säng', pt(r3(u(447, 0)[0] + 0.06 + 1.03), r3(IN.y1 - 0.5)), [0.9, 2.05], 0.5, 90],
      ['skrivbord', 'Skrivbord', pt(r3((u(658, 0)[0] + X_EAST_OF_STAIR) / 2), r3(IN.y1 - 0.3)), [1.2, 0.6], 0.74, 0],
      ['kontorsstol', 'Kontorsstol', pt(r3((u(658, 0)[0] + X_EAST_OF_STAIR) / 2), r3(IN.y1 - 0.85)), [0.62, 0.62], 1.05, 180],
      ['soffa-2', 'Soffa', pt(r3(u(603, 0)[0] + 0.05 + 0.45), r3(u(0, 480)[1])), [1.6, 0.9], 0.8, 90],
    ]),
  ]
  return project
}

// =============================================================================================
// Flygeln
// =============================================================================================

/** flygelns ritning: norr åt höger i bilden, väster uppåt. Ytterhörnen (424, 259) och (1190, 580). */
const f = (px: number, py: number): P2 => pt((py - 259) / S, (px - 424) / S)
const FW = r3(321 / S), FL = r3(766 / S)
const FT = 0.25
/** sovloftets ritning, i egen skala: loftets bredd passas mot flygelns */
const SL = 452 / FW
const l = (px: number, py: number): P2 => pt((py - 148) / SL, FL - (944 - px) / SL)
const LOFT_Y0 = l(561, 0)[1]

/** flygelns läge relativt huset (antaget från foton): 6 m öster om huset, södra gaveln 3 m norr om husets södra fasad */
const FLYGEL_X = r3(W + 6), FLYGEL_Y = 3
function FLYGEL_I_TOMTEN(hx: number, hy: number): P2[] {
  return rect(hx + FLYGEL_X, hy + FLYGEL_Y, hx + FLYGEL_X + FW, hy + FLYGEL_Y + FL)
}

const F_GROUND = 0.15, F_LOFT = 2.45, F_EAVE = 2.85, F_PITCH = 38

export function buildFlygeln(): HouseProject {
  const ids = sequentialIds('fly')
  const project = emptyProject({ id: 'flygeln', name: 'Flygeln', audience: 'privat', now: NOW, dwelling: 'house', geo: { lat: 57.7, lon: 18.4 }, features: { surroundings: true, roofBodies: true } })
  docs(project)
  const ctx: BuildContext = { ids, prov: PLAN }
  const house = emptyHouse('house')
  house.frame.northDeg = 0
  house.footprint = { id: ids('out'), prov: structuredClone(PLAN), polygon: rect(0, 0, FW, FL) }

  // Loftet är ett eget golv i norra delen. Annonsen säger "högt i tak" i allrummet; motorn ger ett
  // plan ett platt tak, så hela entréplanet får takhöjden under loftet.
  const ground = addLevel(house, { id: 'lvl_entre', name: 'Entréplan', kind: 'storey', elevation: F_GROUND, ceilingHeight: 2.1, slabThickness: 0.2, prov: PHOTO('takhöjden under loftet') }, ctx)
  const loft = addLevel(house, { id: 'lvl_loft', name: 'Sovloft', kind: 'attic', elevation: F_LOFT, ceilingHeight: 2.6, slabThickness: 0.2, prov: PHOTO('loftets höjd') }, ctx)
  loft.outline = rect(0, LOFT_Y0, FW, FL)

  const h = FT / 2
  const south = addWall(ground, { a: [0, h], b: [FW, h], kind: 'exterior', thickness: FT }, ctx)
  const north = addWall(ground, { a: [0, r3(FL - h)], b: [FW, r3(FL - h)], kind: 'exterior', thickness: FT }, ctx)
  const west = addWall(ground, { a: [h, FT], b: [h, r3(FL - FT)], kind: 'exterior', thickness: FT }, ctx)
  const east = addWall(ground, { a: [r3(FW - h), FT], b: [r3(FW - h), r3(FL - FT)], kind: 'exterior', thickness: FT }, ctx)
  const win = { kind: 'window' as const, sill: 0.6, head: 2.0, panes: 2 }
  hole(ground, west, f(522, 259), f(617, 259), win, ctx)
  hole(ground, west, f(818, 259), f(900, 259), win, ctx)
  const door = hole(ground, west, f(1005, 259), f(1055, 259), { kind: 'door', head: 2.0, minWidth: 0.9, swing: 'left' }, ctx)
  door.defaultOpen = false
  door.color = COLORS.door
  hole(ground, west, f(1075, 259), f(1150, 259), { ...win, sill: 0.9 }, ctx)
  hole(ground, south, f(424, 272), f(424, 322), { kind: 'door', glazed: true, head: 2.0, minWidth: 0.85, swing: 'right' }, ctx)
  hole(ground, south, f(424, 360), f(424, 425), { ...win, sill: 0.4 }, ctx)
  hole(ground, south, f(424, 455), f(424, 505), { ...win, sill: 0.4 }, ctx)
  hole(ground, east, f(1065, 580), f(1098, 580), { kind: 'window', sill: 1.3, head: 1.9 }, ctx)
  // loftets fönster i norra gaveln (ritning 4)
  const lnorth = addWall(loft, { a: [0, r3(FL - h)], b: [FW, r3(FL - h)], kind: 'exterior', thickness: FT }, ctx)
  addWall(loft, { a: [h, LOFT_Y0], b: [h, r3(FL - FT)], kind: 'exterior', thickness: FT }, ctx)
  addWall(loft, { a: [r3(FW - h), LOFT_Y0], b: [r3(FW - h), r3(FL - FT)], kind: 'exterior', thickness: FT }, ctx)
  hole(loft, lnorth, [l(0, 335)[0], 0], [l(0, 395)[0], 0], { kind: 'window', sill: 0.5, head: 1.3 }, ctx)
  void north

  // innerväggar under loftet: kök mot badrum, och två korta väggstycken mellan sovdel och allrum
  const wall = (lv: Level, a: P2, b: P2, t = 0.12, height?: number) => addWall(lv, { a, b, thickness: t, ...(height ? { height } : {}) }, ctx)
  const under = r3(F_LOFT - F_GROUND - 0.2)
  const bathSouth = wall(ground, f(980, 420), [r3(FW - FT), f(980, 0)[1]], 0.12, under)
  hole(ground, bathSouth, f(980, 520), f(980, 565), { kind: 'door', minWidth: 0.75, swing: 'left' }, ctx)
  wall(ground, f(980, 462), [f(0, 462)[0], r3(FL - FT)], 0.12, under)
  wall(ground, [FT, f(690, 0)[1]], f(690, 315), 0.12)
  wall(ground, f(690, 515), [r3(FW - FT), f(690, 0)[1]], 0.12)
  // räcket längs loftets kant
  wall(loft, [FT, r3(LOFT_Y0 + 0.03)], [r3(FW - FT), r3(LOFT_Y0 + 0.03)], 0.05, 1.0)

  room(ground, 'Sovdel', rect(FT, FT, r3(FW - FT), f(690, 0)[1]), ctx, { type: 'bedroom' })
  room(ground, 'Allrum', rect(FT, f(690, 0)[1], r3(FW - FT), f(980, 0)[1]), ctx, { type: 'living' })
  room(ground, 'Kök', rect(FT, f(980, 0)[1], f(0, 462)[0], r3(FL - FT)), ctx, { type: 'kitchen', labelAt: f(1100, 350) })
  room(ground, 'Badrum', rect(f(0, 462)[0], f(980, 0)[1], r3(FW - FT), r3(FL - FT)), ctx, { type: 'bathroom' })
  room(loft, 'Sovloft', rect(FT, LOFT_Y0, r3(FW - FT), r3(FL - FT)), ctx, { type: 'bedroom' })

  fixtures(ground, ctx, [
    ['bankskap-60', 'Bänkskåp', pt(f(0, 441)[0], f(1047, 0)[1]), [0.6, 0.6], 0.9, 270],
    ['spishall-60', 'Spishäll', pt(f(0, 441)[0], f(1107, 0)[1]), [0.6, 0.6], 0.9, 270],
    ['diskho', 'Diskho', pt(f(0, 441)[0], f(1167, 0)[1]), [0.6, 0.6], 0.9, 270],
    ['kylfrys', 'Kyl och frys', pt(f(0, 441)[0], 10.5), [0.6, 0.6], 1.85, 270],
    ['wc', 'WC', pt(f(0, 490)[0], r3(FL - FT - 0.33)), [0.38, 0.65], 0.8, 0],
    ['tvattstall', 'Tvättställ', pt(f(0, 538)[0], r3(FL - FT - 0.25)), [0.5, 0.42], 0.85, 0],
    ['dusch-80', 'Dusch', pt(r3(FW - FT - 0.4), f(1040, 0)[1]), [0.8, 0.8], 2.0, 270],
    ['braskamin', 'Braskamin', f(710, 340), [0.5, 0.45], 1.1, 0],
  ])

  {
    // upp mot väster: foten i östra änden, bredden åt norr
    const foot: P2 = [l(0, 448)[0], l(566, 0)[1]]
    const parts = straightStair({ foot, dir: [-1, 0], width: r3(l(625, 0)[1] - l(566, 0)[1]), going: 0.17, treads: 10, rise: r3(F_LOFT - F_GROUND) })
    const wl = parts.well
    const ys = wl.map(p => p[1]), xs = wl.map(p => p[0])
    parts.railings = [[[Math.min(...xs), Math.max(...ys)], [Math.max(...xs), Math.max(...ys)]], [[Math.max(...xs), Math.max(...ys)], [Math.max(...xs), Math.min(...ys)]]]
    house.stairs.push(stair(ids, PLAN, ground, loft, parts))
  }

  house.roofBodies.push({
    id: 'roof_main', prov: PHOTO('takfot och lutning'), role: 'main', shape: 'gable', outline: rect(0, 0, FW, FL), ridgeDeg: 90, pitchDeg: F_PITCH,
    eaveHeight: F_EAVE, overhang: { eave: 0.3, gable: 0.25 }, thickness: 0.25, cutouts: [],
  })
  const ex = house.exterior
  ex.materials = {
    facade: { color: '#f2efe8', surface: 'render' }, roof: { color: '#2d3034' }, plinth: { color: COLORS.plinth },
    frames: { color: '#3b2a22' }, door: { color: COLORS.door }, gutters: { color: '#2d3034' }, flashing: { color: '#2d3034' },
  }
  ex.materialsProv = PHOTO('färger')
  ex.chimneys.push({ id: ids('chim'), prov: PHOTO('rökrörets läge'), at: f(710, 340), size: [0.22, 0.22], shape: 'round', bottomZ: 4.0, topZ: 5.9, color: '#2a2a2a', surface: 'metal-steel' })
  // altanen i trä i vinkel runt söder och väster (ritning 3)
  const deck = [f(424, 580), f(315, 580), f(315, 268), f(390, 167), f(625, 167), f(625, 259), f(424, 259)]
  ex.platforms.push({ id: ids('plat'), prov: structuredClone(PLAN), kind: 'terrace', levelId: ground.id, polygon: deck, floorZ: 0.12, slabThickness: 0.12, deck: { surface: 'deck-wood', color: '#9c8466' }, slab: { color: '#6e5f4c' } })

  const site = emptySite([10, 8], guess('flygelns läge på tomten'))
  site.frame.origin = 'plot_sw_corner'
  site.frame.northDeg = 0
  const drawn = guess('tomten är förenklad')
  site.plot = { id: ids('plot'), prov: drawn, polygon: rect(0, 0, 40, 40), areaM2: 1600 }
  site.landcover.push({ id: ids('site'), prov: drawn, kind: 'grass', path: rect(0, 0, 40, 40), closed: true })
  // huvudhuset väster om flygeln
  site.buildings.push({ id: ids('site'), prov: PHOTO('husets läge'), kind: 'house', polygon: rect(10 - FLYGEL_X, 8 - FLYGEL_Y, 10 - FLYGEL_X + W, 8 - FLYGEL_Y + D), height: 7.1, roof: { shape: 'gabled', ridgeDeg: 0 }, color: '#efebe1', roofColor: '#3b3f44' })
  project.model = { rev: 1, basedOnAnalysisId: null, updatedAt: NOW, scaleConfirmed: true, house, site }

  const idea = addIdea(project, { id: 'idea_start', name: 'Första möbleringen', now: NOW }, { ids })
  idea.modelRev = 1
  idea.furniture = [
    ...furnish(ids, ground, [
      ['dubbelsang-180', 'Säng', pt(r3(FW / 2), r3(FT + 1.03)), [1.8, 2.05], 0.5, 180],
      ['soffa-3', 'Soffa', pt(r3(FW - FT - 0.46), 6.4), [2.1, 0.9], 0.8, 270],
      ['soffbord', 'Soffbord', pt(r3(FW - FT - 1.6), 6.4), [1.2, 0.6], 0.42, 270],
      ['matbord-4', 'Matbord', pt(1.2, 8.6), [1.4, 0.8], 0.74, 90],
      ['stol', 'Stol', pt(1.9, 8.25), [0.45, 0.5], 0.82, 270],
      ['stol', 'Stol', pt(1.9, 8.95), [0.45, 0.5], 0.82, 270],
    ]),
    ...furnish(ids, loft, [
      ['dubbelsang-180', 'Dubbelsäng', pt(r3(FW / 2), r3(FL - FT - 1.03)), [1.8, 2.05], 0.5, 0],
    ]),
  ]
  return project
}

// ---------------------------------------------------------------------------------------------

const BUILDERS = { huset: buildHuset, flygeln: buildFlygeln }

function main(argv: string[]) {
  const check = argv.includes('--check')
  let stale = 0
  for (const [name, build] of Object.entries(BUILDERS)) {
    const project = build()
    const result = validateProject(project)
    for (const x of result.findings) console.log(`${name}: ${x.severity}: ${x.code}: ${x.message}`)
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
    const hs = project.model!.house
    const area = hs.levels.reduce((s, lv) => s + lv.rooms.reduce((t, r) => t + (r.outdoor || !r.polygon ? 0 : polygonArea(r.polygon)), 0), 0)
    console.log(`${name}: wrote ${out} (${hs.levels.length} levels, ${hs.levels.reduce((n, lv) => n + lv.walls.length, 0)} walls, ${hs.levels.reduce((n, lv) => n + lv.rooms.length, 0)} rooms, ${area.toFixed(1)} m²)`)
  }
  if (check) process.exit(stale ? 1 : 0)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2))
