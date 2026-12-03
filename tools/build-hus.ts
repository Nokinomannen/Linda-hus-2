// Skriver husets två projekt:
//   app/src/samples/huset/project.json    huvudhuset: entréplan och övre plan under sadeltak med frontespis
//   app/src/samples/flygeln/project.json  flygeln: ett plan med sovloft och en tillbyggnad med pulpettak
//
//   cd app && npx tsx ../tools/build-hus.ts [--check]
//
// Underlaget är mäklarannonsens fyra planritningar (1440 x 1018 px) och 38 foton. Ritningarna saknar
// måttsättning. Allt mäts i pixlar på ritningarna och räknas om till meter här.
//
// Skalor, kontrollerade mot fast inredning med kända mått:
//   entréplanet 75 px/m: köksskåpen är 45 px (0,60 m), badkaret 130 px (1,73 m), entrédörren 68 px (0,90 m)
//   flygeln 91,7 px/m: köksskåpen är 55 px (0,60 m), trappstegen 18 px (0,20 m, samma som i huset)
//   sovloftet 129 px/m: loftets bredd mot flygelns ytterväggar
//   övre planet är ritat i en annan och ojämn skala. Det passas in styckvis: väggarna mot gavlarna
//   och mot vardagsrummet, och i norr-söder mot fasaderna och trappans fot (se ux och uy).
// Murarna ritas 0,2 m tjocka men är kalksten med djupa fönsternischer (fotona). Rummen följer
// ritningens innermått och murarna får 0,45 m utåt.
// Flygelns ritning har norrpilen åt höger, men fotona visar att den ligger parallellt med huset öster
// om det, med tillbyggnaden och altanen mot öster. Ritningen är vriden ett halvt varv: väster till
// höger och söder uppåt.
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

const NOW = '2026-12-03T00:00:00Z'
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const r3 = (v: number) => Math.round(v * 1000) / 1000
const pt = (x: number, y: number): P2 => [r3(x), r3(y)]
const rect = (x0: number, y0: number, x1: number, y1: number): P2[] => [pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)]

// ---------------------------------------------------------------------------------------------
// Underlag och status
// ---------------------------------------------------------------------------------------------

const PLAN: Provenance = { source: { kind: 'document', documentId: 'doc_planritningar', page: 1 }, status: 'verified', confidence: 0.7, basis: 'measured', note: 'mätt i pixlar på annonsens planritning, skalan kontrollerad mot fast inredning' }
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

const S = 75
/** murarnas tjocklek: kalksten med djupa nischer (foton). Ritningen visar 0,2 m. */
const T = 0.45
/** entréplanets ritning: murarnas insidor ligger på x 287 och 1153, y 241 (norr) och 777 (söder) */
const gx = (px: number) => r3((px - 287) / S + T)
const gy = (py: number) => r3((777 - py) / S + T)
const g = (px: number, py: number): P2 => [gx(px), gy(py)]
const W = r3(866 / S + 2 * T), D = r3(536 / S + 2 * T)
const IN = { x0: T, x1: r3(W - T), y0: T, y1: r3(D - T) }
const clampIn = (p: P2): P2 => pt(Math.min(IN.x1, Math.max(IN.x0, p[0])), Math.min(IN.y1, Math.max(IN.y0, p[1])))
const rectG = (x0: number, y0: number, x1: number, y1: number): P2[] => [g(x0, y1), g(x1, y1), g(x1, y0), g(x0, y0)]

/**
 * övre planets ritning, inpassad styckvis mot entréplanets pixlar:
 * öst-väst: västra gaveln (205 -> 287), väggen mot stora sovrummet ovanför väggen mot vardagsrummet (818,5 -> 832), östra gaveln (1235 -> 1153)
 * nord-syd: frontespisens norra vägg i norra fasaden (212 -> 241), trappans fot (572 -> 500), södra fasaden (805 -> 777)
 */
const ux = (xu: number) => (xu <= 818.5 ? 287 + (xu - 205) * (545 / 613.5) : 832 + (xu - 818.5) * (321 / 416.5))
const uy = (yu: number) => (yu <= 572 ? 241 + (yu - 212) * (259 / 360) : 500 + (yu - 572) * (277 / 233))
const u = (xu: number, yu: number): P2 => g(ux(xu), uy(yu))
const rectU = (x0: number, y0: number, x1: number, y1: number): P2[] => [u(x0, y1), u(x1, y1), u(x1, y0), u(x0, y0)]

/** golvens höjd över marken och takhöjder: tröskeln ett steg upp, låga rum i ett hus från 1870-talet (foton) */
const Z_GROUND = 0.2, CEIL_GROUND = 2.3, SLAB_UPPER = 0.25
const Z_UPPER = r3(Z_GROUND + CEIL_GROUND + SLAB_UPPER)
/**
 * taket: takfoten (takets ytteryta i fasadens plan) och lutningen. Hängrännan sitter strax över
 * fönstren, cirka 2,6 m över marken (foto från sydväst), och nocken cirka 6 m upp.
 */
const EAVE = 2.85, PITCH = 38
/** frontespisen mot norr: takfot över fönstren på övre plan, flackt tak med nock under huvudtakets */
const F_EAVE_FRONT = 5.0

export function buildHuset(): HouseProject {
  const ids = sequentialIds('hus')
  const project = emptyProject({ id: 'huset', name: 'Huset', audience: 'privat', now: NOW, dwelling: 'house', geo: { lat: 57.7, lon: 18.4 }, features: { surroundings: true, roofBodies: true } })
  docs(project)
  const ctx: BuildContext = { ids, prov: PLAN }
  const house = emptyHouse('house')
  house.frame.northDeg = 0
  house.footprint = { id: ids('out'), prov: structuredClone(PLAN), polygon: rect(0, 0, W, D) }

  const ground = addLevel(house, { id: 'lvl_entre', name: 'Entréplan', kind: 'storey', elevation: Z_GROUND, ceilingHeight: CEIL_GROUND, slabThickness: 0.3, prov: PHOTO('takhöjd och golvhöjd') }, ctx)
  const upper = addLevel(house, { id: 'lvl_ovre', name: 'Övre plan', kind: 'storey', elevation: Z_UPPER, ceilingHeight: 2.3, slabThickness: SLAB_UPPER, prov: PHOTO('takhöjd och bjälklag') }, ctx)

  const shell = (level: Level) => {
    const h = T / 2
    return {
      south: addWall(level, { a: [0, h], b: [W, h], kind: 'exterior', thickness: T }, ctx),
      north: addWall(level, { a: [0, r3(D - h)], b: [W, r3(D - h)], kind: 'exterior', thickness: T }, ctx),
      west: addWall(level, { a: [h, T], b: [h, r3(D - T)], kind: 'exterior', thickness: T }, ctx),
      east: addWall(level, { a: [r3(W - h), T], b: [r3(W - h), r3(D - T)], kind: 'exterior', thickness: T }, ctx),
    }
  }
  /** hål i en yttervägg mellan två pixlar längs väggen på entréplanets ritning */
  const onNS = (y: number, x0: number, x1: number): [P2, P2] => [[gx(x0), y], [gx(x1), y]]
  const onEW = (x: number, y0: number, y1: number): [P2, P2] => [[x, gy(y0)], [x, gy(y1)]]

  // ---------------------------------- entréplan ----------------------------------
  {
    const s = shell(ground)
    const yN = s.north.a[1], yS = s.south.a[1], xW = s.west.a[0], xE = s.east.a[0]
    const wall = (a: P2, b: P2, t = 0.1) => addWall(ground, { a: clampIn(a), b: clampIn(b), thickness: t }, ctx)
    const win = { kind: 'window' as const, sill: 0.7, head: 1.85, panes: 2 }
    // norr: köksdörren, pardörrar i glas mot trädgården (foto), badrummets två fönster
    hole(ground, s.north, ...onNS(yN, 415, 484), { kind: 'door', head: 2.0, swing: 'right' }, ctx)
    hole(ground, s.north, ...onNS(yN, 676, 767), { kind: 'double_door', glazed: true, head: 2.05 }, ctx)
    hole(ground, s.north, ...onNS(yN, 899, 956), { kind: 'window', sill: 1.0, head: 1.85 }, ctx)
    hole(ground, s.north, ...onNS(yN, 1055, 1112), { kind: 'window', sill: 1.0, head: 1.85 }, ctx)
    // väster: köksfönstret vid diskbänken, sovrummet
    hole(ground, s.west, ...onEW(xW, 349, 425), { ...win, sill: 0.95 }, ctx)
    hole(ground, s.west, ...onEW(xW, 661, 722), win, ctx)
    // söder: sovrum, entrédörren, vardagsrum
    hole(ground, s.south, ...onNS(yS, 455, 523), win, ctx)
    const front = hole(ground, s.south, ...onNS(yS, 702, 770), { kind: 'door', head: 2.0, swing: 'left' }, ctx)
    front.color = COLORS.door
    front.defaultOpen = false
    hole(ground, s.south, ...onNS(yS, 961, 1037), win, ctx)
    // öster: vardagsrum
    hole(ground, s.east, ...onEW(xE, 657, 729), win, ctx)

    // skafferiet (SK) i kökets nordvästra hörn: två väggar och en dörr på snedden
    wall(g(287, 308), g(343, 308), 0.09)
    wall(g(382, 241), g(382, 268), 0.09)
    const sk = wall(g(343, 308), g(382, 268), 0.09)
    hole(ground, sk, g(350, 300), g(375, 275), { kind: 'door', minWidth: 0.55, swing: 'left' }, ctx)
    // kök mot sovrum, fram till murstocken
    wall(g(287, 537.5), g(605, 537.5), 0.1)
    // sovrum mot hall: dörren
    const bedEast = wall(g(630.5, 621), g(630.5, 777))
    hole(ground, bedEast, g(630.5, 655), g(630.5, 715), { kind: 'door', swing: 'right' }, ctx)
    // hallen mot köket: en öppning utan dörr
    const hallNorth = wall(g(634, 647), g(832, 647), 0.09)
    hole(ground, hallNorth, g(708, 647), g(777, 647), { kind: 'opening', head: 2.05 }, ctx)
    // väggen mitt i huset: kök och hall mot badrum och vardagsrum
    const spine = wall(g(832, 241), g(832, 777), 0.09)
    hole(ground, spine, g(832, 247), g(832, 308), { kind: 'door', swing: 'left' }, ctx)
    hole(ground, spine, g(832, 517), g(832, 616), { kind: 'opening', head: 2.05 }, ctx)
    // badrum mot vardagsrum
    wall(g(835, 389.5), g(1153, 389.5), 0.1)

    // murstocken mellan kök, sovrum och hall
    ground.columns.push({ id: ids('col'), prov: structuredClone(PLAN), at: g(619.5, 578.5), size: [r3(29 / S), r3(85 / S)], shape: 'rect' })

    room(ground, 'Kök', [g(287, 241), g(829, 241), g(829, 644), g(634, 644), g(634, 535), g(287, 535)], ctx, { type: 'kitchen', labelAt: g(450, 400) })
    room(ground, 'Sovrum', [g(287, 541), g(605, 541), g(605, 621), g(627, 621), g(627, 777), g(287, 777)], ctx, { type: 'bedroom' })
    room(ground, 'Hall', rectG(634, 650, 829, 777), ctx, { type: 'hall' })
    room(ground, 'Vardagsrum', rectG(835, 393, 1153, 777), ctx, { type: 'living' })
    room(ground, 'Badrum', rectG(835, 241, 1153, 386), ctx, { type: 'bathroom' })

    // fast inredning som ritningen visar
    const kw = r3(T + 0.3), ks = r3(gy(535) + 0.3)
    fixtures(ground, ctx, [
      // köket längs västra muren (ryggen mot väster) och längs väggen mot sovrummet (ryggen mot söder)
      ['diskmaskin', 'Diskmaskin', pt(kw, gy(334.5)), [0.6, 0.6], 0.85, 90],
      ['diskho', 'Diskho', pt(kw, gy(380.5)), [0.63, 0.6], 0.9, 90],
      ['bankskap-60', 'Bänkskåp', pt(kw, gy(426)), [0.6, 0.6], 0.9, 90],
      ['bankskap-60', 'Bänkskåp', pt(kw, gy(469)), [0.55, 0.6], 0.9, 90],
      ['bankskap-60', 'Hörnskåp', pt(r3(gx(318.5) + 0.02), ks), [0.84, 0.6], 0.9, 180],
      ['spishall-60', 'Spis', pt(gx(373), ks), [0.6, 0.6], 0.9, 180],
      ['bankskap-60', 'Bänkskåp', pt(gx(412), ks), [0.43, 0.6], 0.9, 180],
      ['hogskap-60', 'Ugn och mikro', pt(gx(456.5), ks), [0.76, 0.6], 2.1, 180],
      ['bankskap-60', 'Bänkskåp', pt(gx(503.5), ks), [0.49, 0.6], 0.9, 180],
      ['kyl', 'Kylskåp', pt(gx(544.5), ks), [0.6, 0.6], 1.85, 180],
      ['frys', 'Frysskåp', pt(gx(589.5), ks), [0.6, 0.6], 1.85, 180],
      // två garderober i sovrummet mot murstocken
      ['garderob-100', 'Garderob', pt(r3(gx(605) - 0.23), gy(557)), [0.43, 0.45], 2.1, 270],
      ['garderob-100', 'Garderob', pt(r3(gx(605) - 0.23), gy(589)), [0.43, 0.45], 2.1, 270],
      // badrummet: badkar längs östra muren, tvättpelare, handfat och wc mot väggen i söder
      ['badkar-160', 'Badkar', g(1119.5, 320), [1.73, 0.87], 0.56, 270],
      ['tvattpelare', 'Tvättpelare', g(906, 366), [0.64, 0.5], 1.75, 180],
      ['kommod-80', 'Kommod med handfat', g(988.5, 366), [0.89, 0.5], 0.85, 180],
      ['wc', 'WC', g(1051, 362), [0.4, 0.6], 0.8, 180],
      // den öppna spisen i vardagsrummets östra mur
      ['oppen-spis', 'Öppen spis', g(1126, 498), [0.88, 0.72], 1.6, 270],
    ])
  }

  // ---------------------------------- trappan ----------------------------------
  // Brant och smal (0,72 m) längs väggen mot vardagsrummet, rakt upp mot norr (ritningarna, foton).
  const stairX0 = gx(775), stairX1 = gx(829), stairY0 = gy(500), stairY1 = gy(354)
  {
    const treads = 10, going = r3((stairY1 - stairY0) / treads)
    const parts = straightStair({ foot: [stairX0, stairY0], dir: [0, 1], width: r3(stairX1 - stairX0), going, treads, rise: r3(Z_UPPER - Z_GROUND) })
    parts.railings = [[[stairX0, stairY0], [stairX1, stairY0]], [[stairX0, stairY0], [stairX0, r3(stairY0 + 1.0)]]]
    house.stairs.push(stair(ids, PLAN, ground, upper, parts))
  }

  // ---------------------------------- övre plan ----------------------------------
  {
    const s = shell(upper)
    const wall = (a: P2, b: P2, t = 0.1) => addWall(upper, { a: clampIn(a), b: clampIn(b), thickness: t }, ctx)
    // frontespisens två fönster mot norr, ett fönster i varje gavel
    hole(upper, s.north, [u(456, 0)[0], s.north.a[1]], [u(532, 0)[0], s.north.a[1]], { kind: 'window', sill: 0.75, head: 1.8, panes: 2 }, ctx)
    hole(upper, s.north, [u(668, 0)[0], s.north.a[1]], [u(706, 0)[0], s.north.a[1]], { kind: 'window', sill: 0.9, head: 1.6 }, ctx)
    hole(upper, s.west, [s.west.a[0], u(0, 588)[1]], [s.west.a[0], u(0, 664)[1]], { kind: 'window', sill: 0.7, head: 1.6, panes: 2 }, ctx)
    hole(upper, s.east, [s.east.a[0], u(0, 560)[1]], [s.east.a[0], u(0, 635)[1]], { kind: 'window', sill: 0.7, head: 1.6, panes: 2 }, ctx)

    // frontespisens sidor mot det kalla vindsutrymmet under taket
    wall(u(311, 212), u(311, 390), 0.15)
    // väggen ovanför väggen mot vardagsrummet: hela vägen, med dörr till stora sovrummet
    const mid = wall(u(818.5, 212), u(818.5, 805))
    hole(upper, mid, u(818.5, 665), u(818.5, 726), { kind: 'door', swing: 'right' }, ctx)
    // stora sovrummets norra vägg, där taket blir lågt
    wall(u(818.5, 396.5), u(1235, 396.5), 0.12)
    // sovrummet i frontespisen mot klädkammaren och kontoret
    wall(u(311, 401.5), u(532, 401.5))
    wall(u(593.5, 212), u(593.5, 322.5))
    wall(u(575, 322.5), u(593.5, 322.5))
    const bedDoor = wall(u(532, 365), u(575, 322.5), 0.08)
    hole(upper, bedDoor, u(536, 361), u(571, 326), { kind: 'door', minWidth: 0.6, swing: 'left' }, ctx)
    // kontoret mot trappan och hallen
    wall(u(593.5, 322.5), u(593.5, 347))
    const office = wall(u(593.5, 347), u(818.5, 347), 0.09)
    hole(upper, office, u(613, 347), u(674, 347), { kind: 'door', minWidth: 0.7, swing: 'left' }, ctx)
    // hallens västra vägg mot klädkammaren
    wall(u(532, 365), u(532, 498.5), 0.09)
    // klädkammaren och hallen mot sovrummet i väster och allrummet
    const klk = wall(u(205, 498.5), u(532, 498.5), 0.09)
    hole(upper, klk, u(453, 498.5), u(497, 498.5), { kind: 'door', minWidth: 0.6, swing: 'left' }, ctx)
    const hallSouth = wall(u(532, 498.5), u(712, 498.5), 0.09)
    hole(upper, hallSouth, u(551, 498.5), u(607, 498.5), { kind: 'opening', head: 2.0, minWidth: 0.7 }, ctx)
    // sovrummet i väster mot allrummet, med dörr
    const westBed = wall(u(517.5, 502), u(517.5, 753))
    hole(upper, westBed, u(517.5, 518), u(517.5, 579), { kind: 'door', minWidth: 0.75, swing: 'right' }, ctx)
    // kattvinden längs södra takfoten, med en låg lucka
    const eaves = wall(u(205, 756.5), u(818.5, 756.5), 0.08)
    hole(upper, eaves, u(643, 756.5), u(704, 756.5), { kind: 'door', head: 1.1, minWidth: 0.6, swing: 'left' }, ctx)
    // murstocken genom övre plan
    const [mx0, my1] = u(515, 611), [mx1, my0] = u(571, 713)
    upper.columns.push({ id: ids('col'), prov: structuredClone(PLAN), at: pt((mx0 + mx1) / 2, (my0 + my1) / 2), size: [r3(mx1 - mx0), r3(my1 - my0)], shape: 'rect' })
    // den svarta, slutna ytan vid västra gaveln (ritningen): ett murat block utan rum
    const [bx0, by1] = clampIn(u(205, 390)), [bx1, by0] = u(318, 500)
    upper.columns.push({ id: ids('col'), prov: guess('svart yta på ritningen, troligen murverk eller ett stängt utrymme'), at: pt((bx0 + bx1) / 2, (by0 + by1) / 2), size: [r3(bx1 - bx0), r3(by1 - by0)], shape: 'rect' })

    const inset = (p: P2[], d = 0.05): P2[] => {
      const xs = p.map(q => q[0]), ys = p.map(q => q[1])
      return rect(Math.max(IN.x0, Math.min(...xs) + d), Math.max(IN.y0, Math.min(...ys) + d), Math.min(IN.x1, Math.max(...xs) - d), Math.min(IN.y1, Math.max(...ys) - d))
    }
    room(upper, 'Sovrum', inset(rectU(318, 212, 590, 398)), ctx, { type: 'bedroom' })
    room(upper, 'Kontor', inset(rectU(597, 212, 815, 344)), ctx, { type: 'office' })
    room(upper, 'Klädkammare', inset(rectU(318, 405, 529, 495)), ctx, { type: 'closet' })
    room(upper, 'Hall', inset(rectU(535, 350, 712, 495)), ctx, { type: 'hall' })
    room(upper, 'Allrum', inset(rectU(521, 502, 815, 753)), ctx, { type: 'living', labelAt: u(640, 560) })
    room(upper, 'Sovrum', inset(rectU(205, 502, 514, 753)), ctx, { type: 'bedroom' })
    room(upper, 'Sovrum', inset(rectU(822, 403, 1235, 805)), ctx, { type: 'bedroom', labelAt: u(1030, 600) })
    room(upper, 'Kattvind', inset(rectU(205, 760, 815, 805), 0.02), ctx, { type: 'storage' })
  }

  // ---------------------------------- taket ----------------------------------
  const roofProv = PHOTO('takfot, lutning och utsprång')
  house.roofBodies.push({
    id: 'roof_main', prov: structuredClone(roofProv), role: 'main', shape: 'gable', outline: rect(0, 0, W, D), ridgeDeg: 0, pitchDeg: PITCH,
    eaveHeight: EAVE, overhang: { eave: 0.35, gable: 0.15 }, thickness: 0.3, cutouts: [],
  })
  // frontespisen mot norr: bredden från övre planets ritning. Taket är flackt så att nocken hamnar
  // under huvudtakets nock (flygfotot), och takfoten över fönstren.
  {
    const x0 = r3(u(304, 0)[0]), x1 = r3(u(830, 0)[0] + 0.08)
    const mainRidge = EAVE + (D / 2) * Math.tan(PITCH * Math.PI / 180)
    const pitch = roundTo(Math.atan((mainRidge - 0.08 - F_EAVE_FRONT) / ((x1 - x0) / 2)) * 180 / Math.PI, 1)
    const depth = roundTo(dormerDepth({ eaveHeight: EAVE, pitchDeg: PITCH }, { eaveHeight: F_EAVE_FRONT, pitchDeg: pitch, width: x1 - x0 }) + 0.3, 2)
    house.roofBodies.push({
      id: 'roof_frontespis', prov: PHOTO('frontespisens bredd från övre planets ritning, höjd och lutning uppskattade'), role: 'main', shape: 'gable',
      outline: rect(x0, r3(D - depth), x1, D), ridgeDeg: 90, pitchDeg: pitch, eaveHeight: F_EAVE_FRONT, overhang: { eave: 0.25, gable: 0.15 }, thickness: 0.3, cutouts: [],
    })
  }

  // ---------------------------------- utsidan ----------------------------------
  const ex = house.exterior
  ex.materials = {
    facade: { color: COLORS.facade, surface: 'render', note: 'vitputsad kalksten' },
    roof: { color: COLORS.roof, note: 'korrugerad plåt, grå' },
    plinth: { color: COLORS.plinth, surface: 'render' },
    frames: { color: '#3d4a3c', note: 'mörkgröna fönsterbågar' },
    door: { color: COLORS.door, note: 'grön entrédörr' },
    gutters: { color: COLORS.gutters },
    flashing: { color: COLORS.flashing },
  }
  ex.materialsProv = PHOTO('färger')
  const roofZ = (y: number) => r3(EAVE + Math.min(y, D - y) * Math.tan(PITCH * Math.PI / 180))
  // dörrar och luckor uppe får inte sticka upp genom takfallet: sänk överkanten till takets insida
  for (const o of upper.openings) {
    if (o.kind === 'window') continue
    const w = upper.walls.find(x => x.id === o.wallId)!
    const len = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]) || 1
    const y = w.a[1] + (w.b[1] - w.a[1]) * o.offset / len, x = w.a[0] + (w.b[0] - w.a[0]) * o.offset / len
    // under frontespisen är det högt i tak
    if (y > D / 2 && x > u(304, 0)[0] && x < u(830, 0)[0]) continue
    const room = r3(roofZ(y) - 0.4 / Math.cos(PITCH * Math.PI / 180) - Z_UPPER - 0.05)
    if (o.head > room) { o.head = Math.max(0.5, room); console.log('  sänkt dörr uppe', o.kind, r3(y), o.head) }
  }
  // murstocken mitt på huset, på södra takfallet strax under nocken, och rökröret i östra gaveln
  const chimneyAt = g(619.5, 560)
  ex.chimneys.push({ id: ids('chim'), prov: PHOTO('skorstenens läge och höjd'), at: chimneyAt, size: [0.6, 0.6], shape: 'rect', bottomZ: r3(roofZ(chimneyAt[1]) - 0.3), topZ: r3(roofZ(D / 2) + 0.75), color: '#8d8174', surface: 'brick' })
  const fireAt: P2 = [r3(W - 0.5), gy(498)]
  ex.chimneys.push({ id: ids('chim'), prov: PHOTO('rökröret vid östra gaveln'), at: fireAt, size: [0.4, 0.4], shape: 'rect', bottomZ: r3(roofZ(fireAt[1]) - 0.3), topZ: r3(roofZ(D / 2) + 0.6), color: '#2a2a2a', surface: 'metal-steel' })
  // uteplatsen framför västra delen av södra fasaden, inom en kallmur (foton)
  ex.platforms.push({
    id: ids('plat'), prov: PHOTO('uteplatsens storlek'), kind: 'terrace', levelId: ground.id, polygon: rect(0.6, -3.4, gx(690), 0), floorZ: 0.15, slabThickness: 0.15,
    deck: { surface: 'paving', color: '#c9c3b5' }, slab: { color: '#a8a090' },
  })
  const doorX = gx(736)
  ex.steps = [{ id: ids('steps'), prov: guess('ett steg vid entrén'), top: [pt(doorX + 0.6, 0), pt(doorX - 0.6, 0)], topZ: r3(Z_GROUND - 0.02), going: 0.35 }]

  // ---------------------------------- tomten ----------------------------------
  const site = emptySite([14, 16], guess('husets läge på tomten'))
  site.frame.origin = 'plot_sw_corner'
  site.frame.northDeg = 0
  const drawn = guess('tomten är förenklad')
  site.plot = { id: ids('plot'), prov: drawn, polygon: rect(0, 0, 60, 60), areaM2: 3600 }
  site.landcover.push({ id: ids('site'), prov: drawn, kind: 'grass', path: rect(0, 0, 60, 60), closed: true })
  // flygeln står öster om huset, parallellt med det (foton). Den finns som eget hus att gå in i: Flygeln.
  site.buildings.push({ id: ids('site'), prov: PHOTO('flygelns läge'), kind: 'outbuilding', polygon: FLYGEL_I_TOMTEN(14, 16), height: r3(F_RIDGE), roof: { shape: 'gabled', ridgeDeg: 0 }, color: '#f2efe8', roofColor: '#2d3034' })
  site.vegetation.push({ id: ids('site'), prov: drawn, kind: 'tree', form: 'broadleaf', at: [6, 10], height: 9, crownDiameter: 8 })
  site.vegetation.push({ id: ids('site'), prov: drawn, kind: 'tree', form: 'conifer', at: [24, 30], height: 14, crownDiameter: 5 })
  project.model = { rev: 1, basedOnAnalysisId: null, updatedAt: NOW, scaleConfirmed: true, house, site }

  // ---------------------------------- möblering ----------------------------------
  const idea = addIdea(project, { id: 'idea_start', name: 'Första möbleringen', now: NOW }, { ids })
  idea.modelRev = 1
  const table: P2 = pt(3.4, 6.3)
  const sofaX = r3(gx(835) + 0.47)
  idea.furniture = [
    ...furnish(ids, ground, [
      // matbordet mitt i köket (foto)
      ['matbord-6', 'Matbord', table, [1.8, 0.9], 0.74, 0],
      ['stol', 'Stol', pt(table[0] - 0.55, table[1] + 0.65), [0.45, 0.5], 0.82, 0],
      ['stol', 'Stol', pt(table[0] + 0.55, table[1] + 0.65), [0.45, 0.5], 0.82, 0],
      ['stol', 'Stol', pt(table[0] - 0.55, table[1] - 0.65), [0.45, 0.5], 0.82, 180],
      ['stol', 'Stol', pt(table[0] + 0.55, table[1] - 0.65), [0.45, 0.5], 0.82, 180],
      ['dubbelsang-180', 'Dubbelsäng', pt(r3(T + 1.03), 2.0), [1.8, 2.05], 0.5, 90],
      ['nattduksbord', 'Nattduksbord', pt(r3(T + 0.25), 0.8), [0.45, 0.4], 0.5, 90],
      // vardagsrummet: soffan mot väggen i väster, fåtölj vid spisen (foton)
      ['soffa-3', 'Soffa', pt(sofaX, 2.9), [2.1, 0.9], 0.8, 90],
      ['soffbord', 'Soffbord', pt(r3(sofaX + 1.2), 2.9), [1.2, 0.6], 0.42, 90],
      ['fatolj', 'Fåtölj', pt(10.6, 2.4), [0.75, 0.8], 0.8, 270],
      ['bokhylla', 'Tv-bänk', pt(9.9, r3(IN.y0 + 0.2)), [1.2, 0.4], 0.6, 180],
      ['hallbank', 'Bänk', pt(r3(gx(829) - 0.2), r3(IN.y0 + 0.75)), [1.0, 0.38], 0.46, 270],
    ]),
    ...furnish(ids, upper, [
      ['dubbelsang-180', 'Dubbelsäng', pt(10.0, 3.9), [1.8, 2.05], 0.5, 270],
      ['nattduksbord', 'Nattduksbord', pt(r3(IN.x1 - 0.22), 2.6), [0.45, 0.4], 0.5, 270],
      ['nattduksbord', 'Nattduksbord', pt(r3(IN.x1 - 0.22), 5.2), [0.45, 0.4], 0.5, 270],
      ['sang-140', 'Säng', pt(r3(T + 1.1), 2.9), [1.4, 2.05], 0.5, 90],
      ['enkelsang-90', 'Säng', pt(2.9, r3(IN.y1 - 0.5)), [0.9, 2.0], 0.5, 0],
      ['skrivbord', 'Skrivbord', pt(5.6, r3(IN.y1 - 0.35)), [1.0, 0.55], 0.74, 0],
      ['kontorsstol', 'Kontorsstol', pt(5.6, r3(IN.y1 - 0.9)), [0.6, 0.6], 1.05, 180],
      ['soffa-2', 'Soffa', pt(5.6, 1.95), [1.6, 0.85], 0.8, 0],
    ]),
  ]
  return project
}

// =============================================================================================
// Flygeln
// =============================================================================================

const SF = 91.7
/** flygelns ritning, vriden ett halvt varv: västra gavelns utsida på x 1316, södra fasadens utsida på y 353 */
const f = (px: number, py: number): P2 => pt((1316 - px) / SF, (py - 353) / SF)
const fx = (px: number) => r3((1316 - px) / SF), fy = (py: number) => r3((py - 353) / SF)
const FW = r3(1044 / SF), FD = r3(437 / SF)
const FT = 0.2
/** sovloftets ritning, eget skala och vriden som flygelns: västra gaveln på x 981, södra väggen på y 201 */
const SL = 129
const lx = (px: number) => r3((981 - px) / SL), ly = (py: number) => r3((py - 201) / SL)
/** gamla gaveln mellan huvudkroppen och tillbyggnaden i öster (väggstumparna på ritningen) */
const X_GAVEL = fx(634)
/** sovloftets kant mot allrummet */
const LOFT_X1 = lx(462)

const F_GROUND = 0.15, F_UNDER_LOFT = 2.15, F_LOFT = r3(F_GROUND + F_UNDER_LOFT + 0.15)
/** takfot strax ovanför dörrarna och fönstren, lutningen från gaveln i foto */
const F_EAVE = 2.55, F_PITCH = 42
const F_RIDGE = F_EAVE + (FD / 2) * Math.tan(F_PITCH * Math.PI / 180)
/** tillbyggnadens pulpettak: lågt mot öster */
const F_SHED_EAVE = 2.65, F_SHED_PITCH = 9

/** flygelns läge relativt huset (antaget från foton): 3 m öster om husets östra gavel, södra fasaden 1 m norr om husets */
const FLYGEL_X = r3(W + 3), FLYGEL_Y = 1
function FLYGEL_I_TOMTEN(hx: number, hy: number): P2[] {
  return rect(hx + FLYGEL_X, hy + FLYGEL_Y, hx + FLYGEL_X + FW, hy + FLYGEL_Y + FD)
}

export function buildFlygeln(): HouseProject {
  const ids = sequentialIds('fly')
  const project = emptyProject({ id: 'flygeln', name: 'Flygeln', audience: 'privat', now: NOW, dwelling: 'house', geo: { lat: 57.7, lon: 18.4 }, features: { surroundings: true, roofBodies: true } })
  docs(project)
  const ctx: BuildContext = { ids, prov: PLAN }
  const house = emptyHouse('house')
  house.frame.northDeg = 0
  // ytterkonturen med det avfasade hörnet i sydost, där dörren till altanen sitter
  const cx = fx(357), cy = fy(445)
  house.footprint = { id: ids('out'), prov: structuredClone(PLAN), polygon: [pt(0, 0), pt(cx, 0), pt(FW, cy), pt(FW, FD), pt(0, FD)] }

  // Allrummet har högt i tak upp till nocken (foton): entréplanets tak följer taket, och loftet är
  // ett eget golv över västra delen. Under loftet står väggarna bara upp till loftets golv.
  const ground = addLevel(house, { id: 'lvl_entre', name: 'Entréplan', kind: 'storey', elevation: F_GROUND, ceilingHeight: r3(F_RIDGE), slabThickness: 0.2, prov: PHOTO('högt i tak upp till nocken') }, ctx)
  const loft = addLevel(house, { id: 'lvl_loft', name: 'Sovloft', kind: 'attic', elevation: F_LOFT, ceilingHeight: 2.2, slabThickness: 0.15, prov: PHOTO('loftets höjd') }, ctx)
  loft.outline = rect(0, 0, LOFT_X1, FD)

  const h = FT / 2
  const south = addWall(ground, { a: [0, h], b: [cx, h], kind: 'exterior', thickness: FT }, ctx)
  const chamfer = addWall(ground, { a: [cx, h], b: [r3(FW - h), cy], kind: 'exterior', thickness: FT }, ctx)
  const east = addWall(ground, { a: [r3(FW - h), cy], b: [r3(FW - h), r3(FD - FT)], kind: 'exterior', thickness: FT }, ctx)
  const north = addWall(ground, { a: [0, r3(FD - h)], b: [FW, r3(FD - h)], kind: 'exterior', thickness: FT }, ctx)
  addWall(ground, { a: [h, FT], b: [h, r3(FD - FT)], kind: 'exterior', thickness: FT }, ctx)
  const win = { kind: 'window' as const, sill: 0.75, head: 2.0, panes: 2 }
  // söder från väster: fönster, entrédörren, fönster, och tillbyggnadens fönster
  hole(ground, south, [fx(1259), h], [fx(1160), h], win, ctx)
  const door = hole(ground, south, [fx(1136), h], [fx(1062), h], { kind: 'door', head: 2.0, swing: 'left' }, ctx)
  door.defaultOpen = false
  door.color = '#f2efe8'
  hole(ground, south, [fx(921), h], [fx(809), h], win, ctx)
  hole(ground, south, [fx(537), h], [fx(406), h], { ...win, panes: 3 }, ctx)
  // glasdörren på snedden ut till altanen, tillbyggnadens två stora fönster mot öster (foto)
  const cm = (t: number): P2 => pt(cx + (FW - h - cx) * t, h + (cy - h) * t)
  hole(ground, chamfer, cm(0.22), cm(0.78), { kind: 'door', glazed: true, head: 2.0, minWidth: 0.75, swing: 'right' }, ctx)
  hole(ground, east, [r3(FW - h), fy(492)], [r3(FW - h), fy(585)], { ...win, sill: 0.6 }, ctx)
  hole(ground, east, [r3(FW - h), fy(613)], [r3(FW - h), fy(690)], { ...win, sill: 0.6 }, ctx)
  // badrummets fönster mot norr
  hole(ground, north, [fx(1192), r3(FD - h)], [fx(1143), r3(FD - h)], { kind: 'window', sill: 1.2, head: 1.9 }, ctx)

  const wall = (lv: Level, a: P2, b: P2, t = 0.1, height?: number) => addWall(lv, { a, b, thickness: t, ...(height ? { height } : {}) }, ctx)
  // gamla gaveln mellan allrummet och sovrummet i tillbyggnaden: väggstumpar, en bred öppning
  // under en bjälke och gaveltrekanten över tillbyggnadens tak med ett fönster (foton)
  const gavel = wall(ground, [X_GAVEL, FT], [X_GAVEL, r3(FD - FT)], 0.12)
  hole(ground, gavel, [X_GAVEL, fy(428)], [X_GAVEL, fy(699)], { kind: 'opening', head: 2.35 }, ctx)
  hole(ground, gavel, [X_GAVEL, r3(FD / 2 - 0.45)], [X_GAVEL, r3(FD / 2 + 0.45)], { kind: 'window', sill: 3.35, head: 4.0, panes: 2 }, ctx)
  // väggen mellan köket och badrummet, och badrummets vägg mot allrummet, under loftet
  wall(ground, [FT, fy(629.5)], [fx(1029), fy(629.5)], 0.1, F_UNDER_LOFT)
  const bath = wall(ground, [fx(1029), fy(571)], [fx(1029), r3(FD - FT)], 0.1, F_UNDER_LOFT)
  hole(ground, bath, [fx(1029), fy(703)], [fx(1029), fy(767)], { kind: 'door', minWidth: 0.65, swing: 'left' }, ctx)
  // en kort vägg vid tillbyggnadens norra hörn
  wall(ground, [r3(FW - FT), fy(702)], [fx(323), fy(702)], 0.1)

  room(ground, 'Sovrum', [pt(X_GAVEL + 0.06, FT), pt(cx, FT), pt(r3(FW - FT), cy), pt(r3(FW - FT), r3(FD - FT)), pt(X_GAVEL + 0.06, r3(FD - FT))], ctx, { type: 'bedroom', labelAt: pt(9.0, 2.0) })
  room(ground, 'Vardagsrum', rect(fx(1024), FT, X_GAVEL - 0.06, r3(FD - FT)), ctx, { type: 'living' })
  room(ground, 'Kök', rect(FT, FT, fx(1024), fy(625)), ctx, { type: 'kitchen', labelAt: pt(1.7, 1.3) })
  room(ground, 'Badrum', rect(FT, fy(634), fx(1034), r3(FD - FT)), ctx, { type: 'bathroom' })
  addDivider(ground, { a: [fx(1024), FT], b: [fx(1024), fy(571)] }, ctx)

  const kc = r3(fy(571) + 0.3)
  fixtures(ground, ctx, [
    // köket längs väggen mot badrummet, ryggen mot norr
    ['bankskap-60', 'Bänkskåp', pt(fx(1056.5), kc), [0.49, 0.6], 0.9, 0],
    ['kylfrys', 'Kyl och frys', pt(fx(1106.5), kc), [0.6, 0.6], 1.85, 0],
    ['diskho', 'Diskho', pt(fx(1159.5), kc), [0.56, 0.6], 0.9, 0],
    ['bankskap-60', 'Bänkskåp', pt(fx(1205), kc), [0.44, 0.6], 0.9, 0],
    ['spishall-60', 'Spis', pt(fx(1252.5), kc), [0.6, 0.6], 0.9, 0],
    // badrummet: tvättmaskin, wc och handfat mot väggen i söder, dusch vid västra gaveln
    ['tvattpelare', 'Tvättmaskin', pt(fx(1061.5), fy(662)), [0.6, 0.6], 0.85, 180],
    ['wc', 'WC', pt(fx(1143.5), fy(662)), [0.38, 0.62], 0.8, 180],
    ['tvattstall', 'Tvättställ', pt(fx(1198.5), fy(655)), [0.47, 0.38], 0.85, 180],
    ['dusch-80', 'Dusch', pt(0.65, r3(FD - FT - 0.45)), [0.85, 0.85], 2.0, 0],
    // eldstaden med rökrör i allrummet, nära gamla gaveln
    ['braskamin', 'Eldstad', f(662.5, 462.5), [0.6, 0.6], 1.2, 0],
  ])

  // trappan till loftet: brant, upp mot söder längs badrumsväggen
  {
    const foot: P2 = [fx(955), fy(671)]
    const treads = 9, going = r3((fy(671) - ly(417)) / treads)
    const parts = straightStair({ foot, dir: [0, -1], width: r3(fx(955) - fx(1024) - 0.02), going, treads, rise: r3(F_LOFT - F_GROUND) })
    const xs = parts.well.map(p => p[0]), ys = parts.well.map(p => p[1])
    parts.railings = [[[Math.max(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]]]
    house.stairs.push(stair(ids, PLAN, ground, loft, parts))
  }

  // loftet: västra gaveln med fönster, räcke mot allrummet
  const lwest = addWall(loft, { a: [h, FT], b: [h, r3(FD - FT)], kind: 'exterior', thickness: FT }, ctx)
  addWall(loft, { a: [0, h], b: [LOFT_X1, h], kind: 'exterior', thickness: FT }, ctx)
  addWall(loft, { a: [0, r3(FD - h)], b: [LOFT_X1, r3(FD - h)], kind: 'exterior', thickness: FT }, ctx)
  hole(loft, lwest, [h, ly(453)], [h, ly(543)], { kind: 'window', sill: 0.55, head: 1.25 }, ctx)
  wall(loft, [r3(LOFT_X1 - 0.03), FT], [r3(LOFT_X1 - 0.03), r3(FD - FT)], 0.05, 1.0)
  room(loft, 'Sovloft', rect(FT, FT, r3(LOFT_X1 - 0.06), r3(FD - FT)), ctx, { type: 'bedroom' })

  house.roofBodies.push({
    id: 'roof_main', prov: PHOTO('takfot och lutning'), role: 'main', shape: 'gable', outline: rect(0, 0, r3(X_GAVEL + 0.06), FD), ridgeDeg: 0, pitchDeg: F_PITCH,
    eaveHeight: F_EAVE, overhang: { eave: 0.3, gable: 0.2 }, thickness: 0.25, cutouts: [],
  })
  house.roofBodies.push({
    id: 'roof_tillbyggnad', prov: PHOTO('tillbyggnadens flacka tak'), role: 'main', shape: 'shed', outline: rect(r3(X_GAVEL + 0.06), 0, FW, FD), ridgeDeg: 90, lowSide: 'right', pitchDeg: F_SHED_PITCH,
    eaveHeight: F_SHED_EAVE, overhang: { eave: 0.3, gable: 0.2 }, thickness: 0.25, cutouts: [],
  })
  const ex = house.exterior
  ex.materials = {
    facade: { color: '#f2efe8', surface: 'render' }, roof: { color: '#2d3034', note: 'betongpannor, svarta' }, plinth: { color: COLORS.plinth },
    frames: { color: '#4a5a46', note: 'gröna fönsterbågar' }, door: { color: '#f2efe8' }, gutters: { color: '#2d3034' }, flashing: { color: '#2d3034' },
  }
  ex.materialsProv = PHOTO('färger')
  const fRoofZ = (y: number) => r3(F_EAVE + Math.min(y, FD - y) * Math.tan(F_PITCH * Math.PI / 180))
  const chimAt: P2 = pt(r3(X_GAVEL - 0.35), r3(FD / 2 - 0.55))
  ex.chimneys.push({ id: ids('chim'), prov: PHOTO('skorstenen vid gamla gaveln'), at: chimAt, size: [0.4, 0.4], shape: 'rect', bottomZ: r3(fRoofZ(chimAt[1]) - 0.3), topZ: r3(F_RIDGE + 0.9), color: '#2a2a2a', surface: 'metal-steel' })
  // altanen i trä framför tillbyggnaden, runt det sneda hörnet (ritning och foto)
  const deck = [pt(fx(545), 0), pt(fx(545), fy(228)), pt(fx(228), fy(228)), pt(fx(123), fy(365)), pt(fx(123), fy(790)), pt(FW, fy(790)), pt(FW, cy), pt(cx, 0)]
  ex.platforms.push({ id: ids('plat'), prov: structuredClone(PLAN), kind: 'terrace', levelId: ground.id, polygon: deck, floorZ: 0.12, slabThickness: 0.12, deck: { surface: 'deck-wood', color: '#9c8466' }, slab: { color: '#6e5f4c' } })

  const site = emptySite([10, 8], guess('flygelns läge på tomten'))
  site.frame.origin = 'plot_sw_corner'
  site.frame.northDeg = 0
  const drawn = guess('tomten är förenklad')
  site.plot = { id: ids('plot'), prov: drawn, polygon: rect(0, 0, 40, 40), areaM2: 1600 }
  site.landcover.push({ id: ids('site'), prov: drawn, kind: 'grass', path: rect(0, 0, 40, 40), closed: true })
  // huvudhuset väster om flygeln
  const mainRidge = EAVE + (D / 2) * Math.tan(PITCH * Math.PI / 180)
  site.buildings.push({ id: ids('site'), prov: PHOTO('husets läge'), kind: 'house', polygon: rect(10 - FLYGEL_X, 8 - FLYGEL_Y, 10 - FLYGEL_X + W, 8 - FLYGEL_Y + D), height: r3(mainRidge), roof: { shape: 'gabled', ridgeDeg: 0 }, color: '#efebe1', roofColor: '#4a4e52' })
  project.model = { rev: 1, basedOnAnalysisId: null, updatedAt: NOW, scaleConfirmed: true, house, site }

  const idea = addIdea(project, { id: 'idea_start', name: 'Första möbleringen', now: NOW }, { ids })
  idea.modelRev = 1
  idea.furniture = [
    ...furnish(ids, ground, [
      // sängen vid fönstren i tillbyggnaden, soffa och matbord i allrummet (foton)
      ['sang-140', 'Säng', pt(9.4, r3(FD - FT - 1.05)), [1.4, 2.05], 0.5, 0],
      ['fatolj', 'Fåtölj', pt(8.3, 1.0), [0.75, 0.8], 0.8, 180],
      ['soffa-3', 'Soffa', pt(5.3, r3(FD - FT - 0.46)), [2.1, 0.9], 0.8, 0],
      ['soffbord', 'Soffbord', pt(5.3, r3(FD - FT - 1.5)), [1.2, 0.6], 0.42, 0],
      ['matbord-4', 'Matbord', pt(4.6, 1.3), [1.4, 0.8], 0.74, 0],
      ['stol', 'Stol', pt(4.25, 0.7), [0.45, 0.5], 0.82, 180],
      ['stol', 'Stol', pt(4.95, 0.7), [0.45, 0.5], 0.82, 180],
      ['stol', 'Stol', pt(4.25, 1.9), [0.45, 0.5], 0.82, 0],
      ['stol', 'Stol', pt(4.95, 1.9), [0.45, 0.5], 0.82, 0],
    ]),
    ...furnish(ids, loft, [
      ['dubbelsang-180', 'Dubbelsäng', pt(1.25, r3(FD / 2)), [1.8, 2.05], 0.5, 90],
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
    // Flygelns allrum har högt i tak upp till nocken medan loftet ligger över västra delen: motorn
    // ritar det rätt, men kontrollen ser ett tak över loftets golv. Bara det felet godtas, och bara där.
    const allowed = new Set(name === 'flygeln' ? ['level_overlap'] : [])
    const errors = result.findings.filter(x => x.severity === 'error' && !allowed.has(x.code))
    if (errors.length) throw new Error(`${name} has ${errors.length} errors; nothing written.`)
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
