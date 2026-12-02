// HouseProject -> Building: the one way a home gets into the 3D engine.
//
// Pure: no three.js, no React, no data imports. Everything the engine draws, collides with or
// frames comes out of this function; nothing is invented. A project without a balcony, a dormer,
// a chimney or a roof gets none.
//
// World coordinates: with a site, the site frame (house points go through site.placement); without
// one, the house frame as it is.
import { buttJoints } from '../core/geometry/joins'
import { outlineFromWalls } from '../core/geometry/outline'
import { roofSolid } from '../core/geometry/roofSolid'
import { outdoorTreads } from '../core/geometry/stairs'
import { defaultValue } from '../core/model/defaults'
import { ridgeHeight, roofAxes } from '../core/model/roof'
import type {
  FacadeFinish, FurnitureItem, HouseModel, HouseProject, Idea, Level, OpeningKind as ModelOpeningKind, P2, RoofBody, WallKind as ModelWallKind,
} from '../core/model/types'
import {
  bboxOf, fitWallsUnderStairs, pointInPolygon, polygonArea, roomOfItem,
  type Building, type Dormer, type EFloor, type EOpening, type EOutdoorSteps, type EPlatform, type ERoom, type EStair, type EWall, type FixtureItem,
  type Levels, type Materials, type OpeningKind, type RoofSpec, type WallFinish, type WallKind,
} from './building'
import { catalog } from '../features/studio/catalog'
import type { GardenItem } from './garden'
import { siteScene } from './siteScene'
import { sunPlaceOf } from '../core/site/sun'

export interface BuildOptions {
  /**
   * Which roof renderer. auto (default): the project's own switch `meta.features.roofBodies` when it
   * is set, else the old renderer for a roof it can draw and the new one cannot yet (a dormer, a
   * cut-out), and roof bodies for everything else.
   */
  roof?: 'auto' | 'bodies' | 'legacy'
  /** turn wall ends that meet at centre lines, overshoot or stop short into butt joints (default true) */
  joins?: boolean
  /** where problems in the data are reported (default console.warn) */
  warn?: (message: string) => void
}

/** Walls shorter than this are not drawn. */
export const MIN_WALL_LENGTH = 0.05
/** The slab over the top floor of a home without a roof. */
export const TOP_SLAB = 0.2

const WALL_KIND: Record<ModelWallKind, WallKind> = { exterior: 'yttervägg', party: 'yttervägg', interior: 'innervägg', knee: 'fotvägg' }
const OPENING_KIND: Record<ModelOpeningKind, OpeningKind> = {
  door: 'dörr', double_door: 'pardörr', sliding_door: 'skjutdörr', window: 'fönster', glazed_wall: 'glasparti', opening: 'öppning',
}
/** Floor surfaces the engine can draw; other names fall back to the nearest of these. */
const FLOOR_SURFACES = ['parquet-oak', 'tile-floor', 'concrete', 'deck-wood', 'stone-floor', 'cement-tile', 'terrazzo', 'tile-checker', 'palladiana']
function floorSurface(name: string | undefined): string | null {
  if (!name) return null
  if (FLOOR_SURFACES.includes(name)) return name
  if (/^tile|^klinker|^stone/.test(name)) return 'tile-floor'
  if (/^parquet|^wood|^laminate/.test(name)) return 'parquet-oak'
  if (/^concrete/.test(name)) return 'concrete'
  if (/^deck/.test(name)) return 'deck-wood'
  return null
}

const r6 = (v: number) => Math.round(v * 1e6) / 1e6
const hasTag = (e: { tags?: string[] }, tag: string) => !!e.tags?.includes(tag)

/** Names made unique by a number after the repeats: 'Sovrum', 'Sovrum 2', 'Sovrum 3'. */
function uniqueNames(names: string[]): string[] {
  const seen = new Map<string, number>(), taken = new Set(names)
  return names.map(n => {
    const k = (seen.get(n) ?? 0) + 1
    seen.set(n, k)
    if (k === 1) return n
    let name = `${n} ${k}`
    for (let i = k + 1; taken.has(name); i++) name = `${n} ${i}`
    taken.add(name)
    return name
  })
}

/** The engine's item type for a catalogue id: the row's builder, or the id itself when it already is an engine type (older data). */
export function engineTypeOf(catalogId: string): string {
  const row = catalog.get(catalogId)
  return row ? (row.model.kind === 'procedural' ? row.model.builder : row.model.placeholder.builder) : catalogId
}

/** The idea shown when none is named: the project's active one. */
export function activeIdea(project: HouseProject): Idea | null {
  const d = project.design
  return d.ideas.find(i => i.id === d.activeIdeaId) ?? null
}

/**
 * The building of a project, with one idea's furniture, colours and garden on it.
 * `design` undefined: the project's active idea. null: the model alone.
 * Throws when the project has no confirmed model.
 */
export function buildBuilding(project: HouseProject, design?: Idea | null, opts: BuildOptions = {}): Building {
  const model = project.model
  if (!model) throw new Error('The project has no confirmed model yet, so there is nothing to show in 3D.')
  const warn = opts.warn ?? ((m: string) => console.warn(`[${project.meta.id}] ${m}`))
  const house = model.house, site = model.site
  const idea = design === undefined ? activeIdea(project) : design
  if (!house.levels.length) throw new Error('The model has no levels.')

  // ---------- frame ----------
  const rot = site?.placement.rotationDeg ?? 0, pos: P2 = site ? site.placement.position : [0, 0]
  const cos = Math.cos((rot * Math.PI) / 180), sin = Math.sin((rot * Math.PI) / 180)
  const w = (p: P2): P2 => (site ? [r6(p[0] * cos - p[1] * sin + pos[0]), r6(p[0] * sin + p[1] * cos + pos[1])] : [p[0], p[1]])
  const wAll = (ps: P2[]) => ps.map(w)
  const levels = [...house.levels].sort((a, b) => a.elevation - b.elevation)
  const floorNames = uniqueNames(levels.map(l => l.name || 'Plan'))
  const floorName = (levelId: string | undefined) => floorNames[Math.max(0, levels.findIndex(l => l.id === levelId))]

  // ---------- floors ----------
  const footprintGiven = house.footprint?.polygon && house.footprint.polygon.length > 2 ? wAll(house.footprint.polygon) : null
  const outlines: (P2[] | null)[] = levels.map(l => (l.outline && l.outline.length > 2 ? wAll(l.outline) : null))
  const floors: EFloor[] = levels.map((l, fi) => buildFloor(l, floorNames[fi], w, opts.joins !== false, warn))
  // a floor without an outline of its own has the footprint's. Without a footprint the outline is
  // the outer face of the floor's ring of outer walls; a floor whose outer walls do not close (an
  // attic with no walls under the eaves) takes the outline of the floor below.
  floors.forEach((f, fi) => {
    let o = outlines[fi] ?? footprintGiven
    if (!o) {
      const outer = f.walls.filter(x => x.kind === 'yttervägg' && !x.addition)
      const made = outlineFromWalls(outer, f.walls)
      if (made?.exact) o = made.polygon
      else if (fi > 0 && outlines[fi - 1]) o = outlines[fi - 1]
      else {
        if (made) warn(`${f.name}: the outer walls do not close, so the floor is drawn over a rough outline.`)
        o = made?.polygon ?? null
      }
    }
    outlines[fi] = o
  })
  floors.forEach((f, fi) => { f.outline = outlines[fi] ?? outlines.find(Boolean) ?? [] })
  // the entry floor: the lowest one that is not a basement
  const entry = Math.max(0, floors.findIndex(f => f.kind !== 'basement'))
  const footprint = footprintGiven ?? floors[entry].outline
  if (footprint.length < 3) throw new Error('The model has no walls that give the home an outline.')
  const bbox = bboxOf(footprint)
  const top = floors[floors.length - 1]
  const topCeiling = top.level + top.ceilingHeight

  // ---------- platforms, chimneys, gutters ----------
  const platforms: EPlatform[] = house.exterior.platforms.filter(p => p.polygon.length > 2).map(p => ({
    id: p.id, kind: p.kind, polygon: wAll(p.polygon), floorLevel: p.floorZ,
    slabThickness: p.slabThickness ?? defaultValue('platform.slabThickness'),
    railingHeight: p.railing?.height ?? 0,
    railingEdges: (p.railing?.edges ?? []).map(([a, b]) => [w(a), w(b)] as [P2, P2]),
    railingStyle: p.railing ? p.railing.style ?? 'slats' : null,
    ...(p.slab?.color ? { slabColor: p.slab.color } : {}),
    ...(p.deck && (p.deck.surface || p.deck.color) ? { deck: { ...(p.deck.surface ? { surface: p.deck.surface } : {}), ...(p.deck.color ? { color: p.deck.color } : {}) } } : {}),
  }))
  const zeroIsFloor = house.frame.zero === 'entry_floor'
  const ground = zeroIsFloor ? Math.min(0, floors[0].level) - 0.02 : 0
  // a column reaches from the ground (outdoors) or its floor to what it carries
  levels.forEach((l, fi) => {
    const f = floors[fi], next = floors[fi + 1]
    f.columns = l.columns.map(c => {
      const at = w(c.at)
      const over = platforms.find(p => p.floorLevel > f.level + 1 && pointInPolygon(at, p.polygon))
      return {
        at, size: c.size, ...(c.shape === 'round' ? { round: true } : {}),
        bottom: c.bottomZ ?? (pointInPolygon(at, f.outline) ? f.level : ground),
        top: c.topZ ?? (over ? over.floorLevel - over.slabThickness : next ? next.level - next.slabThickness : f.level + f.ceilingHeight),
      }
    })
  })

  // ---------- roof ----------
  const bodies = house.roofBodies.map(b => ({ ...b, outline: wAll(b.outline), ridgeDeg: b.ridgeDeg + rot, cutouts: b.cutouts.map(wAll) }))
  const flag = project.meta.features.roofBodies
  const want = opts.roof && opts.roof !== 'auto' ? opts.roof : flag === true ? 'bodies' : flag === false ? 'legacy' : 'auto'
  const old = bodies.length && want !== 'bodies' ? legacyRoof(bodies, bbox) : null
  const special = bodies.some(b => b.role === 'dormer' || b.cutouts.length > 0)
  const useLegacy = !!old && (want === 'legacy' || special)
  if (want === 'legacy' && bodies.length && !old) warn('The old roof renderer cannot draw this roof; roof bodies are used.')
  const roofKind: Building['roofKind'] = !bodies.length ? 'none' : useLegacy ? 'legacy' : 'bodies'
  const mains = bodies.filter(b => b.role === 'main')
  const solids = roofKind === 'bodies' ? mains.map(roofSolid) : []
  if (roofKind === 'bodies') {
    if (bodies.some(b => b.role === 'dormer')) warn('Dormers are not drawn on this roof yet.')
    if (mains.some(b => b.cutouts.length)) warn('Cut-outs in the roof are not drawn on this roof yet.')
    if (mains.some(b => b.shape === 'mansard')) warn('A mansard roof is drawn from its planes; its details are not finished.')
  }
  const kneeHeight = floors.flatMap(f => f.walls).find(x => x.kind === 'fotvägg' && x.height != null)?.height ?? 0
  const lv: Levels = {
    ff: floors.map(f => f.level),
    roomHeight: floors[entry].ceilingHeight,
    eave: roofKind === 'legacy' ? old!.eave : roofKind === 'bodies' && solids.length ? Math.min(...solids.map(s => s.eaveHeight)) : topCeiling + TOP_SLAB,
    ridge: roofKind === 'legacy' ? old!.ridge : roofKind === 'bodies' && solids.length ? Math.max(...solids.map(s => s.ridge)) : topCeiling + TOP_SLAB,
    collar: roofKind === 'legacy' ? old!.collar ?? topCeiling : topCeiling,
    kneeHeight,
  }

  // ---------- stairs ----------
  const stairs: EStair[] = []
  for (const st of house.stairs) {
    const from = levels.findIndex(l => l.id === st.fromLevelId), to = levels.findIndex(l => l.id === st.toLevelId)
    if (from < 0 || to < 0) { warn(`Stair ${st.id} joins a level that does not exist; it is left out.`); continue }
    if (st.geometry.kind !== 'explicit') warn(`Stair ${st.id} has no steps drawn yet; only its opening in the floor is shown.`)
    stairs.push({
      id: st.id, from: Math.min(from, to), to: Math.max(from, to),
      steps: st.geometry.kind === 'explicit' ? st.geometry.steps.map(s => ({ polygon: wAll(s.polygon), top: s.top })) : [],
      post: st.geometry.kind === 'explicit' && st.geometry.post ? wAll(st.geometry.post) : null,
      well: wAll(st.well),
      railings: (st.railings ?? []).map(([a, b]) => [w(a), w(b)] as [P2, P2]),
      ...(st.geometry.kind === 'explicit' && st.geometry.form === 'spiral' ? { spiral: true } : {}),
    })
  }
  // a partition drawn under a stair stops at its underside instead of standing up through the steps
  fitWallsUnderStairs(floors, stairs)

  // ---------- materials ----------
  const em = house.exterior.materials
  const frames = em.frames?.color ?? defaultValue('material.frames')
  const materials: Materials = {
    facade: em.facade?.color ?? defaultValue('material.facade'),
    roof: em.roof?.color ?? defaultValue('material.roof'),
    plinth: em.plinth?.color ?? defaultValue('material.plinth'),
    frames,
    gutters: em.gutters?.color ?? '#c3c7cb',
    door: em.door?.color ?? frames,
    flashing: em.flashing?.color ?? '#2a2c2e',
    railing: em.railing?.color ?? '#8a8d90',
    // only when named, so a project without them builds exactly as before
    ...(em.facade?.surface ? { facadeSurface: em.facade.surface } : {}),
    ...(em.roof?.surface ? { roofSurface: em.roof.surface } : {}),
  }
  // the outer walls of a basement are the plinth: where the project gives them no finish of their
  // own they take the plinth's colour and surface, above the ground and in it
  floors.forEach((f, fi) => {
    if (fi >= entry) return
    f.walls = f.walls.map(x => (x.kind === 'yttervägg' && !x.party && !x.facade ? { ...x, facade: { color: materials.plinth, surface: 'plinth' } } : x))
  })
  // outdoor steps: solid treads from the top down, and a handrail along the sides that have one
  const steps: EOutdoorSteps[] = (house.exterior.steps ?? []).flatMap(os => {
    const top: [P2, P2] = [w(os.top[0]), w(os.top[1])]
    const bottom = os.bottomZ ?? ground
    const going = os.going && os.going > 0.05 ? os.going : 0.28
    const treads = outdoorTreads(top, os.topZ, bottom, going, os.risers)
    if (!treads.length) return []
    const L = Math.hypot(top[1][0] - top[0][0], top[1][1] - top[0][1]) || 1
    const u: P2 = [(top[1][0] - top[0][0]) / L, (top[1][1] - top[0][1]) / L], down: P2 = [u[1], -u[0]]
    const run = treads.length * going
    // seen walking down: the left side is at top[1], the right at top[0]
    const rails = (os.railing?.sides ?? []).map(side => {
      const a = side === 'left' ? top[1] : top[0]
      return { a, b: [r6(a[0] + down[0] * run), r6(a[1] + down[1] * run)] as P2, za: os.topZ, zb: treads[treads.length - 1].top, height: os.railing!.height }
    })
    // steps down into the ground: the well they lie in, with a landing at the foot (in front of the door)
    const far = run + SUNKEN_LANDING
    const pit: P2[] | null = bottom < ground - 0.05 ? [top[0], top[1], [r6(top[1][0] + down[0] * far), r6(top[1][1] + down[1] * far)], [r6(top[0][0] + down[0] * far), r6(top[0][1] + down[1] * far)]] : null
    return [{ id: os.id, treads, top: os.topZ, bottom, ...(os.surface?.surface ? { surface: os.surface.surface } : {}), ...(os.surface?.color ? { color: os.surface.color } : {}), ...(pit ? { pit } : {}), rails }]
  })
  // a front door with a chosen look can be tried with one leaf or two
  let entrance: Building['entrance'] = null
  for (const f of floors.slice(entry)) {
    const o = f.openings.find(x => x.look && (x.kind === 'dörr' || x.kind === 'pardörr') && f.walls.find(q => q.id === x.wallId)?.kind === 'yttervägg')
    if (o && !entrance) entrance = { id: o.id, leaves: ['enkeldörr', 'pardörr'], drawn: o.kind }
  }
  if (entrance) materials.entrance = entrance.drawn

  // ---------- items: fixed fittings of the model, then the idea's furniture ----------
  const items: FixtureItem[] = []
  levels.forEach((l, fi) => {
    for (const fx of l.fixtures) {
      const ov = idea?.fixtureOverrides[fx.id]
      if (ov === null) continue
      const pose = ov?.pose ?? fx.pose
      const p = fx.params ?? {}
      items.push({
        id: fx.id, floor: floors[fi].name, type: engineTypeOf(fx.catalogId), name: fx.name ?? catalog.get(fx.catalogId)?.name ?? fx.catalogId, room: '',
        ...(engineTypeOf(fx.catalogId) !== fx.catalogId ? { catalogId: fx.catalogId } : {}),
        at: w(pose.at), size: ov?.size ?? fx.size, rotation_deg: pose.rotationDeg + rot, height: ov?.height ?? fx.height, elevation: pose.elevation,
        furniture: false, status: fx.prov.status,
        ...(hasTag(fx, 'not_drawn') ? { addition: true } : {}),
        ...(fx.shape === 'round' ? { shape: 'rund' } : {}),
        ...(ov?.look?.color ? { color: ov.look.color } : {}),
        ...(ov?.look?.finish ? { finish: ov.look.finish } : {}),
        ...(Array.isArray(p.shelves) ? { shelves: p.shelves as number[] } : {}),
        ...(Array.isArray(p.shelfSpans) ? { shelf_spans: p.shelfSpans as [number, number][] } : {}),
        ...(typeof p.boardThickness === 'number' ? { board_thickness: p.boardThickness } : {}),
        ...(p.light && typeof p.light === 'object' ? { light: p.light as { lumen: number; kelvin: number } } : {}),
      })
    }
  })
  for (const fu of idea?.furniture ?? []) items.push(furnitureItem(fu, floorName(fu.levelId), w, rot))

  // ---------- the idea's colours and surfaces ----------
  const roomKey = new Map<string, { floor: string; name: string }>()
  floors.forEach(f => f.rooms.forEach(r => roomKey.set(r.id, { floor: f.name, name: r.name })))
  for (const s of idea?.surfaces ?? []) {
    const t = s.target, color = s.material.color
    if (t.kind === 'exterior') { if (color) materials[t.part] = color }
    else if (t.kind === 'level_walls') { if (color) materials[`wall:${floorName(t.levelId)}`] = color }
    else if (t.kind === 'room_walls') { const k = roomKey.get(t.roomId); if (k && color) materials[`wall:${k.floor}:${k.name}`] = color }
    else if (t.kind === 'level_floor') {
      const fs = floorSurface(s.material.surface)
      if (fs) materials[`floor:${floorName(t.levelId)}`] = fs
      if (color) materials[`floor-colour:${floorName(t.levelId)}`] = color
    } else if (t.kind === 'room_floor') {
      const k = roomKey.get(t.roomId), fs = floorSurface(s.material.surface)
      if (k && fs) materials[`floor:${k.floor}:${k.name}`] = fs
      if (k && color) materials[`floor-colour:${k.floor}:${k.name}`] = color
    }
    else if (t.kind === 'kitchen') { const v = color ?? s.material.surface; if (v) materials[t.part] = v }
    else if (t.kind === 'option') { if (s.option) materials[t.key] = s.option }
    // wall_face: one face of one wall cannot be painted alone yet
  }

  // ---------- garden ----------
  const garden: GardenItem[] = (idea?.garden ?? []).map(g => {
    const onPlatform = !!g.onPlatformId
    // garden items are in the site frame, which is the world; one on a platform is in the house frame
    const toW = (p: P2): P2 => (onPlatform ? w(p) : p)
    return {
      // (a piece of her own is kept as 'egen:' and the furniture catalogue's row that draws it)
      id: g.id, type: g.catalogId.startsWith(OWN_GARDEN) ? 'egen' : g.catalogId, ...(g.catalogId.startsWith(OWN_GARDEN) ? { catalogId: g.catalogId.slice(OWN_GARDEN.length), model: engineTypeOf(g.catalogId.slice(OWN_GARDEN.length)) } : {}), name: g.name, at: toW(g.at), size: g.size, rotation_deg: g.rotationDeg + (onPlatform ? rot : 0), height: g.height,
      ...(g.points ? { points: g.points.map(toW) } : {}),
      ...(g.look?.style ? { style: g.look.style } : {}),
      ...(g.look?.ivy ? { ivy: true } : {}),
      ...(g.look?.color ? { color: g.look.color } : {}),
      ...(onPlatform ? { onBalcony: true, platformId: g.onPlatformId } : {}),
      ...(g.link ? { link: g.link } : {}),
      status: 'assumption', added: '', by: g.placedBy === 'ai' ? 'förslag' : g.placedBy === 'link' ? 'länk' : 'hand',
    }
  })
  // outdoor furniture stands on one platform: the one the idea uses, else the first balcony or terrace
  const usedPlatform = idea?.garden.find(g => g.onPlatformId)?.onPlatformId
  const balcony = platforms.find(p => p.id === usedPlatform) ?? platforms.find(p => p.kind === 'balcony') ?? platforms.find(p => p.kind === 'terrace') ?? null

  const scene = site ? siteScene(site) : null
  // the sun's place: project.meta.geo, else the site's anchor, else the default (core/site/sun.ts)
  const place = sunPlaceOf(project.meta, site)
  const north = site ? site.frame.northDeg : house.frame.northDeg

  // a lining under the roof (Level.roofLining), on the floors the new roof renderer cuts
  if (roofKind === 'bodies') house.levels.forEach((l, i) => {
    const body = l.roofLining ? solids.findIndex(x => x.id === l.roofLining!.bodyId) : -1
    if (body >= 0 && l.roofLining!.thickness > solids[body].thickness) floors[i].lining = { body, thickness: l.roofLining!.thickness }
  })

  const b: Building = {
    id: project.meta.id,
    footprint, bbox, floors, levels: lv, entry,
    groundHoles: floors.slice(0, entry).map(f => f.outline).filter(o => o.length > 2),
    steps,
    roofKind,
    roof: roofKind === 'legacy' ? old!.roof : null,
    dormers: roofKind === 'legacy' ? old!.dormers : [],
    roofBodies: solids,
    skylights: house.skylights.map(s => ({ id: s.id, floor: floorName(s.levelId), at: w(s.at), width: s.width, depth: s.depth, ...(s.roofBodyId ? { bodyId: s.roofBodyId } : {}) })),
    chimneys: house.exterior.chimneys.map(c => ({ at: w(c.at), size: c.size, round: c.shape === 'round', bottom: c.bottomZ, top: c.topZ, ...(c.color ? { color: c.color } : {}), ...(c.surface ? { surface: c.surface } : {}) })),
    platforms, balcony, stairs, items, materials,
    gutters: house.exterior.gutters ? {
      runs: house.exterior.gutters.runs.map(r => ({ from: w(r.from), to: w(r.to), height: r.z })),
      downpipes: house.exterior.gutters.downpipes.map(d => ({ at: w(d.at), top: d.topZ })),
      ...(house.exterior.gutters.diameter != null ? { diameter: house.exterior.gutters.diameter } : {}),
      ...(house.exterior.gutters.downpipeColor ? { downpipeColor: house.exterior.gutters.downpipeColor } : {}),
    } : null,
    facadeLamps: house.exterior.lamps ? house.exterior.lamps.length : null,
    plot: site?.plot?.polygon ?? [],
    noBuild: scene?.noBuild ?? null,
    site: scene,
    northDeg: north ?? defaultValue('site.northDeg'),
    northAssumed: north == null,
    geo: { lat: place.lat, lon: place.lon, timeZone: place.timeZone, assumed: place.assumed },
    ground,
    plinth: !zeroIsFloor && project.meta.dwelling !== 'apartment' && floors[entry].level > ground + 0.03,
    frame: { position: [pos[0], pos[1]], rotationDeg: rot },
    garden,
    entrance,
  }
  for (const it of b.items) it.room = roomOfItem(b, it)
  return b
}

function furnitureItem(fu: FurnitureItem, floor: string, w: (p: P2) => P2, rot: number): FixtureItem {
  return {
    id: fu.id, floor, type: engineTypeOf(fu.catalogId), name: fu.name, room: '',
    ...(engineTypeOf(fu.catalogId) !== fu.catalogId ? { catalogId: fu.catalogId } : {}),
    placedBy: fu.placedBy, ...(fu.params ? { params: fu.params } : {}),
    at: w(fu.pose.at), size: fu.size, rotation_deg: fu.pose.rotationDeg + rot, height: fu.height, elevation: fu.pose.elevation,
    furniture: true, status: fu.placedBy === 'drawing' ? 'verified' : 'assumption',
    ...(fu.shape === 'round' ? { shape: 'rund' } : {}),
    ...(fu.look?.color ? { color: fu.look.color } : {}),
    ...(fu.look?.finish ? { finish: fu.look.finish } : {}),
    ...(fu.link ? { link: fu.link } : {}),
  }
}

/** Shutters whose colour the data does not give. */
const SHUTTER_COLOUR = '#3e6f5f'

function wallFinish(f: FacadeFinish): WallFinish {
  return {
    ...(f.color ? { color: f.color } : {}),
    ...(f.surface ? { surface: f.surface } : {}),
    ...(f.quoins && f.quoins.width > 0 ? { quoins: { width: f.quoins.width, ...(f.quoins.color ? { color: f.quoins.color } : {}), ...(f.quoins.surface ? { surface: f.quoins.surface } : {}) } } : {}),
    ...(f.panels && f.panels.width > 0 ? { panels: { width: f.panels.width, above: f.panels.above ?? f.panels.width, ...(f.panels.color ? { color: f.panels.color } : {}), ...(f.panels.surface ? { surface: f.panels.surface } : {}) } } : {}),
    ...(f.plinth && f.plinth.height > 0 ? { plinth: { height: f.plinth.height, ...(f.plinth.color ? { color: f.plinth.color } : {}), ...(f.plinth.surface ? { surface: f.plinth.surface } : {}) } } : {}),
  }
}

/** One floor's walls, openings and rooms in world coordinates. Outline and columns are filled in by the caller. */
function buildFloor(l: Level, name: string, w: (p: P2) => P2, joins: boolean, warn: (m: string) => void): EFloor {
  // walls: degenerate ones are left out, and a wall that lies on another is left out with its openings moved over
  const usable = l.walls.filter(x => {
    const L = Math.hypot(x.b[0] - x.a[0], x.b[1] - x.a[1])
    if (L >= MIN_WALL_LENGTH && x.thickness > 0.005) return true
    warn(`${name}: wall ${x.id} is ${L.toFixed(3)} m long and is not drawn.`)
    return false
  })
  const replacedBy = new Map<string, string>()
  const kept = usable.filter((x, i) => {
    const L = Math.hypot(x.b[0] - x.a[0], x.b[1] - x.a[1]), u: P2 = [(x.b[0] - x.a[0]) / L, (x.b[1] - x.a[1]) / L]
    const host = usable.find((o, j) => {
      if (j === i || replacedBy.has(o.id)) return false
      const Lo = Math.hypot(o.b[0] - o.a[0], o.b[1] - o.a[1])
      // the same line, and this one inside the other for most of its length; of two equal walls the later one goes
      if (Lo < L - 1e-9 || (Math.abs(Lo - L) <= 1e-9 && j > i)) return false
      const uo: P2 = [(o.b[0] - o.a[0]) / Lo, (o.b[1] - o.a[1]) / Lo]
      if (Math.abs(u[0] * uo[1] - u[1] * uo[0]) > 0.02) return false
      const along = (p: P2) => (p[0] - o.a[0]) * uo[0] + (p[1] - o.a[1]) * uo[1]
      const off = (p: P2) => Math.abs((p[0] - o.a[0]) * uo[1] - (p[1] - o.a[1]) * uo[0])
      const reach = Math.min(x.thickness, o.thickness) / 2
      if (off(x.a) >= reach || off(x.b) >= reach) return false
      const lo = Math.max(0, Math.min(along(x.a), along(x.b))), hi = Math.min(Lo, Math.max(along(x.a), along(x.b)))
      return hi - lo > 0.8 * L
    })
    if (!host) return true
    replacedBy.set(x.id, host.id)
    warn(`${name}: wall ${x.id} lies on wall ${host.id} and is not drawn.`)
    return false
  })
  let walls: EWall[] = kept.map(x => ({
    id: x.id, floor: name, a: w(x.a), b: w(x.b), thickness: x.thickness, kind: WALL_KIND[x.kind] ?? 'innervägg',
    ...(x.kind === 'party' ? { party: true } : {}),
    ...(hasTag(x, 'not_drawn') ? { addition: true } : {}),
    ...(x.height != null ? { height: x.height } : {}),
    ...(x.topProfile ? { topProfile: x.topProfile } : {}),
    ...(x.facade && (x.kind === 'exterior' || x.kind === 'party') ? { facade: wallFinish(x.facade) } : {}),
  }))
  if (joins) {
    // a wall with a sloping top keeps its ends: its profile is measured from them
    const fixed = new Set(walls.filter(x => x.topProfile).map(x => x.id))
    const joined = buttJoints(walls).walls
    walls = walls.map((x, i) => (fixed.has(x.id) ? x : joined[i]))
  }

  const openings: EOpening[] = []
  for (const o of l.openings) {
    const hostId = replacedBy.get(o.wallId) ?? o.wallId
    const host = l.walls.find(x => x.id === o.wallId)
    if (!host || !walls.some(x => x.id === hostId)) { warn(`${name}: opening ${o.id} has no wall and is not drawn.`); continue }
    if (!(o.width > 0.05) || !(o.head > o.sill)) { warn(`${name}: opening ${o.id} has no size and is not drawn.`); continue }
    const L = Math.hypot(host.b[0] - host.a[0], host.b[1] - host.a[1])
    const u: P2 = [(host.b[0] - host.a[0]) / L, (host.b[1] - host.a[1]) / L]
    openings.push({
      id: o.id, floor: name, wallId: hostId, kind: OPENING_KIND[o.kind] ?? 'öppning',
      at: w([host.a[0] + u[0] * o.offset, host.a[1] + u[1] * o.offset]), width: o.width, sill: o.sill, head: o.head,
      ...(o.optional ? { optional: true } : {}),
      ...(hasTag(o, 'not_drawn') ? { addition: true } : {}),
      ...(o.defaultOpen != null ? { defaultOpen: o.defaultOpen } : {}),
      ...(o.style ? { look: o.style } : {}),
      ...(o.swing ? { swing: { hinge: o.swing.hinge, side: o.swing.side } } : {}),
      ...(o.panes ? { panes: o.panes } : {}),
      ...(o.frameWidth ? { frameWidth: o.frameWidth } : {}),
      ...(o.glazing ? { glazing: o.glazing } : {}),
      ...(o.shutters ? { shutters: { style: o.shutters.style ?? 'louvred', color: o.shutters.color ?? SHUTTER_COLOUR } } : {}),
      ...(o.color ? { color: o.color } : {}),
      // measured from the opening's middle, so it follows the opening when the wall's ends are joined
      ...(o.kind === 'window' && o.outline && o.outline.length >= 3 ? { outline: o.outline.map(([s, h]) => [r6(s - o.offset), h] as [number, number]) } : {}),
    })
  }

  const names = uniqueNames(l.rooms.map(r => r.name || 'Rum'))
  const rooms: ERoom[] = l.rooms.map((r, i) => {
    const polygon = r.polygon && r.polygon.length > 2 ? r.polygon.map(w) : undefined
    return {
      id: r.id, floor: name, name: names[i], type: r.type, at: w(r.labelAt),
      ...(r.outdoor ?? r.type === 'balcony' ? { outdoor: true } : {}),
      ...(polygon ? { polygon } : {}),
      area: r.statedAreaM2 ?? (polygon ? Math.round(polygonArea(polygon) * 10) / 10 : null),
      dims: r.statedDimensions ?? '',
      ...(hasTag(r, 'not_drawn') ? { addition: true } : {}),
      ...(r.ceiling ? { ceiling: { vertices: r.ceiling.vertices.map(([x, y, z]) => { const p = w([x, y]); return [p[0], p[1], z] as [number, number, number] }), triangles: r.ceiling.triangles } } : {}),
    }
  })
  return {
    id: l.id, name, level: l.elevation, kind: l.kind,
    ceilingHeight: l.ceilingHeight > 0.5 ? l.ceilingHeight : defaultValue('level.ceilingHeight'),
    slabThickness: l.slabThickness > 0 ? l.slabThickness : defaultValue('level.slabThickness'),
    outline: [], walls, openings, rooms, columns: [],
  }
}

/** A garden item that is a piece of her own furniture: its catalogId is this and the furniture row that draws it. */
export const OWN_GARDEN = 'egen:'

/** the landing at the foot of a flight of steps down into the ground, in front of the door it leads to (m) */
const SUNKEN_LANDING = 1.0

/**
 * The roof as the first roof renderer needs it, when the bodies are what it can draw: one gable
 * roof over the whole footprint with its ridge along x, shed dormers on the south slope and
 * cut-outs that start at the south facade. null for any other roof.
 */
function legacyRoof(bodies: RoofBody[], bb: Building['bbox']): { roof: RoofSpec; dormers: Dormer[]; eave: number; ridge: number; collar: number | undefined } | null {
  const mains = bodies.filter(b => b.role === 'main')
  if (mains.length !== 1) return null
  const main = mains[0]
  if (main.shape !== 'gable' || main.hippedEnds || main.pitchDeg < 1) return null
  const alongX = (b: RoofBody) => Math.abs(roofAxes(b).r[1]) < 1e-6
  const mb = bboxOf(main.outline)
  const near = (a: number, c: number) => Math.abs(a - c) < 1e-3
  if (!alongX(main) || !near(mb.minX, bb.minX) || !near(mb.maxX, bb.maxX) || !near(mb.minY, bb.minY) || !near(mb.maxY, bb.maxY)) return null
  const dormers: Dormer[] = []
  for (const d of bodies) {
    if (d.role !== 'dormer') continue
    if (d.shape !== 'shed' || !alongX(d)) return null
    // its low edge is the south face: the plane rises towards +y
    const ax = roofAxes(d)
    const upY = (d.lowSide === 'left' ? -1 : 1) * ax.v[1]
    if (upY < 0.99) return null
    const db = bboxOf(d.outline)
    dormers.push({ x0: db.minX, x1: db.maxX, faceY: db.minY, wallTop: d.wallTopZ ?? d.eaveHeight - d.thickness, pitch_deg: d.pitchDeg, eave: d.eaveHeight })
  }
  const southCuts: RoofSpec['southCuts'] = []
  for (const c of main.cutouts) {
    const cb = bboxOf(c)
    if (!near(cb.minY, bb.minY)) return null
    // a cut at the gable end also takes the roof's overhang there
    southCuts.push({ x0: cb.minX <= bb.minX + 1e-3 ? r6(bb.minX - 0.1) : cb.minX, x1: cb.maxX >= bb.maxX - 1e-3 ? r6(bb.maxX + 0.1) : cb.maxX })
  }
  return {
    roof: {
      pitch_deg: main.pitchDeg, eaveOverhang: main.overhang.eave, gableOverhang: main.overhang.gable, thickness: main.thickness,
      soffit: main.soffitZ ?? main.eaveHeight - main.thickness, southCuts,
    },
    dormers, eave: main.eaveHeight, ridge: ridgeHeight(main), collar: main.ceilingCapZ,
  }
}

export type { HouseModel }
