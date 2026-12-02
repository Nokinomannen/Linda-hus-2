// From a site map (types.ts) to the site a project stores: `model.site`, the SiteModel of
// core/model, which is what 3D draws and what a share link carries.
//
//   const site = toProjectSite(map, { placement })      // placement from the placement step
//   project.model.site = site; project.meta.geo = map.frame.anchor
//
// The project's site frame becomes the map's own frame: the same coordinates, the same north,
// `frame.geo` is the anchor. Nothing is moved or rotated, so a point on the map and the same
// point in the project are the same two numbers.
//
// What is left out on the way: the building marked `subject` (it is the customer's own home),
// hidden buildings, and buildings and trees that stand where the house stands. Each map feature
// keeps its map id in `prov.source.ref`, so a later refresh of the map can find the element
// again (`previous`) and keep its model id.
import {
  defaultFieldProv, houseToSite, interiorPoint, newId, pointInPolygon, segmentIntersection, userProv,
  type Barrier, type DefaultKey, type FieldProvenance, type Id, type IdFactory, type IdPrefix, type ISOTime, type Landcover, type P2,
  type Placement, type Plant, type Provenance, type Road, type SiteBuilding, type SiteModel as ProjectSite, type SiteRestriction, type Terrain,
} from '../model'
import type { MapArea, MapBuilding, MapPath, MapRoad, SiteMap, SiteMeasure, SiteProv } from './types'

export interface ToProjectSiteOptions {
  /**
   * Where the house stands on the map: the map coordinates of the house origin and the
   * rotation of the house frame, counter-clockwise. From the placement step.
   */
  placement: Pick<Placement, 'position' | 'rotationDeg'> & Partial<Pick<Placement, 'elevation' | 'prov' | 'asDrawn'>>
  /**
   * The outline of the house in the house frame (`house.footprint.polygon`, or the outline of
   * the entry level). Map buildings that overlap it and trees inside it are left out.
   */
  houseOutline?: P2[]
  /** The site the project has now. Elements made from the same map feature keep their ids. */
  previous?: ProjectSite | null
  /** where new ids come from; default newId. Tests pass sequentialIds. */
  ids?: IdFactory
}

const CONFIDENCE: Record<SiteProv['status'], number> = { verified: 0.9, derived: 0.7, assumed: 0.5 }

const copy = (points: P2[]): P2[] => points.map(p => [p[0], p[1]] as P2)

/** Whether two simple polygons share any area: an edge crossing, or one inside the other. */
function overlaps(a: P2[], b: P2[]): boolean {
  if (a.length < 3 || b.length < 3) return false
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      if (segmentIntersection(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length])) return true
    }
  }
  // no crossing: one lies inside the other, or they coincide
  return pointInPolygon(a[0], b) || pointInPolygon(b[0], a) || pointInPolygon(interiorPoint(a), b) || pointInPolygon(interiorPoint(b), a)
}

export function toProjectSite(map: SiteMap, options: ToProjectSiteOptions): ProjectSite {
  const ids = options.ids ?? newId
  const fetchedAt: ISOTime | undefined = map.fetchedAt

  // ---- ids that survive a refresh ----
  const known = new Map<string, Id>()
  const remember = (list: { id: Id; prov: Provenance }[] | undefined) => {
    for (const el of list ?? []) {
      const s = el.prov.source
      if (s.kind === 'external' && s.ref) known.set(`${s.provider}|${s.ref}`, el.id)
    }
  }
  const prev = options.previous
  if (prev) {
    remember(prev.plot ? [prev.plot] : [])
    for (const list of [prev.restrictions, prev.buildings, prev.roads, prev.barriers, prev.vegetation, prev.landcover, prev.terrain?.spots]) remember(list)
  }
  const used = new Set<Id>()
  const idFor = (prefix: IdPrefix, prov: SiteProv, mapId: string): Id => {
    const kept = known.get(`${prov.source}|${mapId}`)
    if (kept && !used.has(kept)) {
      used.add(kept)
      return kept
    }
    return ids(prefix)
  }

  // ---- provenance ----
  const provOf = (p: SiteProv, mapId: string, fields?: Record<string, FieldProvenance>): Provenance => ({
    source: p.source === 'user' ? { kind: 'user' } : { kind: 'external', provider: p.source, ref: mapId, ...(fetchedAt ? { fetchedAt } : {}) },
    status: p.source === 'user' ? 'user' : p.status === 'assumed' ? 'assumed' : 'verified',
    confidence: p.source === 'user' ? 1 : CONFIDENCE[p.status],
    ...(p.status === 'derived' ? { basis: 'inferred' as const } : {}),
    ...(p.note ? { note: p.note } : {}),
    ...(fields && Object.keys(fields).length > 0 ? { fields } : {}),
  })
  /** The provenance of one measured field, when it differs from "stated by the source". */
  const measureProv = (m: SiteMeasure, p: SiteProv, rule?: DefaultKey): FieldProvenance | null => {
    if (m.basis === 'user') return { source: { kind: 'user' }, status: 'user', confidence: 1 }
    if (m.status === 'verified') return null
    if (m.status === 'assumed' && rule) return defaultFieldProv(rule)
    return {
      source: { kind: 'external', provider: p.source },
      status: m.status === 'assumed' ? 'assumed' : 'verified',
      confidence: CONFIDENCE[m.status],
      ...(m.status === 'derived' ? { basis: 'inferred' as const } : {}),
      note: `basis: ${m.basis}`,
    }
  }
  const fieldsOf = (entries: [string, FieldProvenance | null][]): Record<string, FieldProvenance> =>
    Object.fromEntries(entries.filter((e): e is [string, FieldProvenance] => e[1] !== null))

  // ---- what stands where the house stands ----
  const house = (options.houseOutline ?? []).map(p => houseToSite(options.placement, p))
  const onHouse = (polygon: P2[]) => house.length >= 3 && overlaps(polygon, house)

  const building = (b: MapBuilding): SiteBuilding => ({
    id: idFor('site', b.prov, b.id),
    prov: provOf(b.prov, b.id, fieldsOf([
      ['height', measureProv(b.height, b.prov, b.use === 'outbuilding' ? 'site.outbuilding.height' : 'site.building.height')],
      ['roof', b.roof.status === 'verified' ? null : { source: { kind: 'external', provider: b.prov.source }, status: b.roof.status === 'assumed' ? 'assumed' : 'verified', confidence: CONFIDENCE[b.roof.status] }],
    ])),
    kind: b.use,
    polygon: copy(b.polygon),
    height: b.height.value,
    ...(b.levels !== undefined ? { levels: b.levels } : {}),
    // the model has no shed roof for neighbours: it is drawn as unknown
    roof: { shape: b.roof.shape === 'shed' ? 'unknown' : b.roof.shape, ...(b.roof.ridgeDeg !== undefined ? { ridgeDeg: b.roof.ridgeDeg } : {}) },
  })

  const way = (r: MapRoad | MapPath, kind: Road['kind']): Road => ({
    id: idFor('site', r.prov, r.id),
    prov: provOf(r.prov, r.id, fieldsOf([['width', measureProv(r.width, r.prov)]])),
    kind,
    ...(r.name ? { name: r.name } : {}),
    surface: r.surface,
    centreline: copy(r.centreline),
    width: r.width.value,
    ...(r.polygon ? { polygon: copy(r.polygon) } : {}),
  })

  const AREA_KIND: Record<MapArea['kind'], Landcover['kind']> = {
    grass: 'grass', meadow: 'meadow', forest: 'wood', water: 'water', paved: 'paved', gravel: 'gravel', sand: 'sand', garden: 'grass', other: 'other',
  }
  const BARRIER_RULE: Record<Barrier['kind'], DefaultKey> = { hedge: 'site.hedge.height', fence: 'site.fence.height', wall: 'site.wall.height' }

  let terrain: Terrain | undefined
  if (map.terrain && map.terrain.samples.length > 0) {
    const t = map.terrain
    terrain = {
      ...(t.datum !== 'local' ? { datum: { system: t.datum, houseZero: options.placement.elevation ?? 0, prov: provOf(t.prov, 'terrain') } } : {}),
      spots: t.samples.map((s, i) => ({ id: idFor('site', t.prov, `terrain/${i}`), prov: provOf(t.prov, `terrain/${i}`), at: [s.at[0], s.at[1]] as P2, z: s.z })),
      contours: [],
    }
  }

  const anchor = map.frame.anchor
  return {
    frame: {
      unit: 'm',
      axes: 'x_right_y_up_z_up',
      origin: 'custom',
      originNote: 'the anchor of the map data',
      northDeg: map.frame.northDeg,
      ...(anchor ? { geo: { ...anchor } } : {}),
    },
    placement: {
      position: [options.placement.position[0], options.placement.position[1]],
      rotationDeg: options.placement.rotationDeg,
      elevation: options.placement.elevation ?? 0,
      prov: options.placement.prov ?? userProv(),
      ...(options.placement.asDrawn ? { asDrawn: options.placement.asDrawn } : {}),
    },
    plot: map.plot
      ? { id: idFor('plot', map.plot.prov, 'plot'), prov: provOf(map.plot.prov, 'plot'), polygon: copy(map.plot.polygon), ...(map.plot.areaM2 !== undefined ? { areaM2: map.plot.areaM2 } : {}) }
      : null,
    restrictions: (map.restrictions ?? []).map((r): SiteRestriction => ({
      id: idFor('site', r.prov, r.id),
      prov: provOf(r.prov, r.id),
      kind: r.kind,
      polygon: copy(r.polygon),
      ...(r.rule ? { rule: r.rule } : {}),
      ...(r.own !== undefined ? { own: r.own } : {}),
    })),
    parcels: [],
    buildings: map.buildings.filter(b => !b.subject && !b.hidden && !onHouse(b.polygon)).map(building),
    roads: [
      ...map.roads.map(r => way(r, r.kind)),
      ...map.paths.map(p => way(p, p.kind === 'cycleway' ? 'cycleway' : 'footway')),
    ],
    barriers: map.barriers.map((b): Barrier => ({
      id: idFor('site', b.prov, b.id),
      prov: provOf(b.prov, b.id, fieldsOf([['height', measureProv(b.height, b.prov, BARRIER_RULE[b.kind])]])),
      kind: b.kind,
      path: copy(b.line),
      height: b.height.value,
      ...(b.width !== undefined ? { width: b.width } : {}),
    })),
    vegetation: map.trees.filter(t => !(house.length >= 3 && pointInPolygon(t.at, house))).map((t): Plant => ({
      id: idFor('site', t.prov, t.id),
      prov: provOf(t.prov, t.id, fieldsOf([['height', measureProv(t.height, t.prov, 'site.tree.height')]])),
      kind: 'tree',
      ...(t.form !== 'unknown' ? { form: t.form } : {}),
      at: [t.at[0], t.at[1]],
      height: t.height.value,
      ...(t.crownDiameter !== undefined ? { crownDiameter: t.crownDiameter } : {}),
    })),
    landcover: map.areas.map((a): Landcover => ({
      id: idFor('site', a.prov, a.id),
      prov: provOf(a.prov, a.id),
      kind: AREA_KIND[a.kind],
      path: copy(a.polygon),
      closed: true,
    })),
    ...(terrain ? { terrain } : {}),
    attributions: map.attribution.map(a => ({
      provider: a.source,
      text: a.text,
      ...(fetchedAt ? { fetchedAt } : {}),
      ...(a.license ? { license: a.license } : {}),
    })),
  }
}
