// The surroundings as the 3D view draws them (Site.tsx), made from the project's SiteModel.
// Pure: no three.js. All points are in world coordinates, which is the site frame.
import type { P2 } from '../core/geometry/geometry'
import type { Settlement, SiteModel } from '../core/model/types'
import { pointInPolygon, type TerrainInput } from '../core/geometry/terrain'
import { pointSegment } from '../core/geometry/geometry'

export interface SiteScene {
  /** hip, color and roofColor are read by the village (Village.tsx) only */
  buildings: { house: boolean; polygon: P2[]; height: number; roof: 'sadel' | 'platt'; axisDeg: number; hip?: boolean; color?: string; roofColor?: string; door?: { at: P2; width: number; height?: number; color?: string } }[]
  /** neighbouring parcels, as open or closed lines */
  boundaries: { points: P2[] }[]
  fences: { points: P2[]; height: number }[]
  hedges: { points: P2[]; height: number; width: number }[]
  walls: { points: P2[]; height: number }[]
  /** street: asphalt; a road has a polygon, or only its edge lines */
  roads: { street: boolean; asphalt: boolean; polygon?: P2[]; edges?: P2[][]; centreline?: P2[] }[]
  /** wood is drawn as meadow (no trees are invented), sand as gravel */
  landcover: { kind: 'meadow' | 'grass' | 'water' | 'paved' | 'gravel'; points: P2[]; closed: boolean }[]
  trees: { at: P2; bush: boolean; conifer: boolean; height: number; crown: number }[]
  /** land on the own plot that may not be built on */
  noBuild: P2[] | null
  /**
   * The shape of the ground, heights above the house's z = 0. Absent: flat ground at 0, which is
   * also what a terrain of spots and contours alone gives (see Terrain in core/model).
   */
  terrain?: SceneTerrain
  /**
   * How the neighbours are dressed where the map says nothing: absent, Nordic (boarded and rendered
   * facades, steep roofs); 'south' south of the Alps (stone and ochre render, low terracotta roofs).
   */
  region?: 'south'
  /** the far view (engine/Distant.tsx); heights above the house's z = 0 like the terrain */
  distant?: SceneDistant
  /**
   * A whole village (engine/Village.tsx), as in the model; `zero` is the site z of the house's
   * z = 0, to subtract from its z values. With it every building is drawn by the village.
   */
  village?: { settlement: Settlement; zero: number }
}

/** DistantView with its heights made relative to the house's z = 0 and bearings turned into the frame. */
export interface SceneDistant {
  /** degrees clockwise from the frame's +y to north (SiteFrame.northDeg) */
  northDeg: number
  hills: { bearingDeg: number; distance: number; z: number; wooded: number; houses: number }[]
  peaks: { bearingDeg: number; distance: number; z: number; radius: number }[]
  water: { outline: P2[]; z: number; color: string | null } | null
  islands: { outline: P2[]; top: number }[]
  visibility: number
}

export interface SceneTerrain extends TerrainInput {
  pads: (TerrainInput['pads'][number] & { surface: 'paved' | 'grass' | 'gravel' | 'asphalt' | 'soil'; color: string | null })[]
  walls: (TerrainInput['walls'][number] & { parapet: number; thickness: number; color: string | null; surface: string | null; coping: { height: number; overhang: number; color: string } | null })[]
}

/** The terrain as the view draws it, or null when it would be flat. */
export function sceneTerrain(site: SiteModel): SceneTerrain | null {
  const t = site.terrain
  const g = t?.grid && t.grid.nx > 1 && t.grid.ny > 1 && t.grid.z.length === t.grid.nx * t.grid.ny ? t.grid : null
  if (!t || !(g || (t.pads?.length ?? 0) + (t.retainingWalls?.length ?? 0))) return null
  const zero = t.datum ? t.datum.houseZero : site.placement.elevation
  return {
    ...(g ? { grid: { origin: g.origin, step: g.step, nx: g.nx, ny: g.ny, z: Float32Array.from(g.z, z => z - zero) } } : {}),
    pads: (t.pads ?? []).filter(p => p.polygon.length > 2).map(p => ({ polygon: p.polygon, z: p.z - zero, surface: p.surface ?? 'grass', color: p.color ?? null })),
    walls: (t.retainingWalls ?? []).filter(w => w.path.length > 1 && w.topZ >= w.bottomZ).map(w => ({
      path: w.path, top: w.topZ - zero, bottom: w.bottomZ - zero, parapet: w.parapet ?? 0, thickness: w.thickness ?? 0.3,
      color: w.material?.color ?? null, surface: w.material?.surface ?? null,
      coping: w.coping ? { height: Math.max(0.02, w.coping.height ?? 0.1), overhang: Math.max(0, w.coping.overhang ?? 0.05), color: w.coping.color ?? '#a65a3c' } : null,
    })),
    // a height model brings its own lake bed
    spots: [...t.spots.map(s => ({ at: s.at, z: s.z - zero })), ...(g ? [] : lakeBed(site, zero))],
    contours: t.contours.map(c => ({ path: c.path, z: c.z - zero, closed: c.closed })),
  }
}

/**
 * Where a far view brings its own water, the bed under it near the site: spots 3 m under the water
 * on a 100 m grid round the house, at least 40 m from the shore. Without them the ground between
 * the shore and the terrain's far ring could stand above the water and cover it.
 */
function lakeBed(site: SiteModel, zero: number): { at: P2; z: number }[] {
  const w = site.distant?.water
  if (!w || w.outline.length < 3) return []
  const [cx, cy] = site.placement.position
  const out: { at: P2; z: number }[] = []
  for (let x = -900; x <= 900; x += 100) for (let y = -900; y <= 900; y += 100) {
    const p: P2 = [cx + x, cy + y]
    if (Math.hypot(x, y) > 900 || !pointInPolygon(p, w.outline)) continue
    let near = Infinity
    for (let i = 0; i < w.outline.length && near >= 40; i++) near = Math.min(near, pointSegment(p, w.outline[i], w.outline[(i + 1) % w.outline.length]).d)
    if (near >= 40) out.push({ at: p, z: w.z - 3 - zero })
  }
  return out
}

/** A polyline as a strip of the given width, mitred at its corners. */
export function stripPolygon(line: P2[], width: number): P2[] {
  if (line.length < 2) return []
  const h = width / 2
  const left: P2[] = [], right: P2[] = []
  const dir = (a: P2, b: P2): P2 => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l] }
  for (let i = 0; i < line.length; i++) {
    const d0 = i > 0 ? dir(line[i - 1], line[i]) : dir(line[0], line[1])
    const d1 = i < line.length - 1 ? dir(line[i], line[i + 1]) : d0
    // the mitre: the two edge normals added, scaled so the strip keeps its width (capped at sharp turns)
    const n: P2 = [-(d0[1] + d1[1]), d0[0] + d1[0]]
    const k = h / Math.max(0.35, 1 + d0[0] * d1[0] + d0[1] * d1[1])
    left.push([line[i][0] + n[0] * k, line[i][1] + n[1] * k])
    right.push([line[i][0] - n[0] * k, line[i][1] - n[1] * k])
  }
  return [...left, ...right.reverse()]
}

const LANDCOVER: Record<SiteModel['landcover'][number]['kind'], SiteScene['landcover'][number]['kind'] | null> = {
  grass: 'grass', meadow: 'meadow', wood: 'meadow', water: 'water', paved: 'paved', gravel: 'gravel', sand: 'gravel', other: null,
}

const DEFAULT_ROAD_WIDTH: Record<string, number> = { street: 6, driveway: 3, footway: 1.8, cycleway: 2.5 }

/** The far view as the view draws it, or null when the site has none (or no hills). */
export function sceneDistant(site: SiteModel): SceneDistant | null {
  const d = site.distant
  if (!d || d.hills.filter(h => h.distance > 0).length < 1) return null
  const zero = site.terrain?.datum ? site.terrain.datum.houseZero : site.placement.elevation
  return {
    northDeg: site.frame.northDeg ?? 0,
    hills: d.hills.filter(h => h.distance > 0).map(h => ({ bearingDeg: h.bearingDeg, distance: h.distance, z: h.z - zero, wooded: h.wooded ?? 0.7, houses: h.houses ?? 0 }))
      .sort((a, b) => ((a.bearingDeg % 360) + 360) % 360 - ((b.bearingDeg % 360) + 360) % 360),
    peaks: (d.peaks ?? []).filter(p => p.distance > 0 && p.radius > 0).map(p => ({ bearingDeg: p.bearingDeg, distance: p.distance, z: p.z - zero, radius: p.radius })),
    water: d.water && d.water.outline.length > 2 ? { outline: d.water.outline, z: d.water.z - zero, color: d.water.color ?? null } : null,
    islands: (d.islands ?? []).filter(i => i.outline.length > 2).map(i => ({ outline: i.outline, top: i.top - zero })),
    visibility: d.visibility ?? 30000,
  }
}

export function siteScene(site: SiteModel): SiteScene {
  const terrain = sceneTerrain(site)
  const distant = sceneDistant(site)
  const g = site.frame.geo
  // south of the Alps, in Europe and round the Mediterranean (illustration only)
  const south = !!g && g.lat < 45.8 && g.lat > 30 && g.lon > -10 && g.lon < 40
  return {
    ...(terrain ? { terrain } : {}),
    ...(distant ? { distant } : {}),
    ...(south ? { region: 'south' as const } : {}),
    ...(site.settlement ? { village: { settlement: site.settlement, zero: site.terrain?.datum ? site.terrain.datum.houseZero : site.placement.elevation } } : {}),
    buildings: site.buildings.filter(b => b.polygon.length > 2).map(b => ({
      house: b.kind !== 'outbuilding',
      polygon: b.polygon,
      height: b.height ?? (b.kind === 'outbuilding' ? 3 : 5.5),
      roof: b.roof?.shape === 'flat' ? 'platt' : 'sadel',
      axisDeg: b.roof?.ridgeDeg ?? 0,
      ...(site.settlement ? { hip: b.roof?.shape === 'hipped' } : {}),
      // the building's own colours, with or without a settlement round it, and a garage door
      ...(b.color ? { color: b.color } : {}), ...(b.roofColor ? { roofColor: b.roofColor } : {}),
      ...(b.door && b.door.width > 0.3 ? { door: { at: b.door.at, width: b.door.width, ...(b.door.height ? { height: b.door.height } : {}), ...(b.door.color ? { color: b.door.color } : {}) } } : {}),
    })),
    boundaries: site.parcels.filter(p => p.polygon.length > 1).map(p => ({ points: p.polygon })),
    fences: site.barriers.filter(x => x.kind === 'fence').map(x => ({ points: x.path, height: x.height })),
    hedges: site.barriers.filter(x => x.kind === 'hedge').map(x => ({ points: x.path, height: x.height, width: x.width ?? 0.6 })),
    walls: site.barriers.filter(x => x.kind === 'wall').map(x => ({ points: x.path, height: x.height })),
    roads: site.roads.flatMap(r => {
      const street = r.kind === 'street'
      const asphalt = r.surface === 'asphalt' || (street && r.surface !== 'gravel')
      const polygon = r.polygon && r.polygon.length > 2 ? r.polygon
        : r.centreline && r.centreline.length > 1 ? stripPolygon(r.centreline, r.width ?? DEFAULT_ROAD_WIDTH[r.kind] ?? 3) : undefined
      if (!polygon && !r.edges?.length) return []
      // on a terrain a road lies level across, at the height of its centreline
      const centreline = terrain && r.centreline && r.centreline.length > 1 ? r.centreline : null
      return [{ street, asphalt, ...(polygon ? { polygon } : {}), ...(r.edges?.length ? { edges: r.edges } : {}), ...(centreline ? { centreline } : {}) }]
    }),
    landcover: site.landcover.flatMap(l => {
      const kind = LANDCOVER[l.kind]
      return kind ? [{ kind, points: l.path, closed: l.closed }] : []
    }),
    trees: site.vegetation.map(t => ({
      at: t.at, bush: t.kind === 'bush', conifer: t.form === 'conifer',
      height: t.height, crown: t.crownDiameter ?? (t.kind === 'bush' ? 1.5 : 5),
    })),
    noBuild: site.restrictions.find(r => r.kind === 'no_build' && r.own !== false && r.polygon.length > 2)?.polygon ?? null,
  }
}
