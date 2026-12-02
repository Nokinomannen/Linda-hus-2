import { describe, expect, it } from 'vitest'
import { collectIds, houseNorthDeg, houseToSite, sequentialIds, validateProject, validateSite } from '../../../src/core/model'
import { geoToLocal, localToGeo } from '../../../src/core/site/geo'
import { toProjectSite } from '../../../src/core/site/toProject'
import { emptySiteModel, isSiteMap, SITE_MAP_VERSION, type SiteMap, type SiteModel } from '../../../src/core/site/types'
import { readSample } from '../model/helpers'

const ANCHOR = { lat: 59.3293, lon: 18.0686, source: 'geocoded' as const }
const osm = (ref: string, status: 'verified' | 'derived' | 'assumed' = 'verified') => ({ source: 'osm' as const, status, ref })

/** An invented street with three buildings, as fromOsm would hand it over. */
function inventedMap(): SiteMap {
  return {
    version: SITE_MAP_VERSION,
    frame: { unit: 'm', axes: 'x_right_y_up_z_up', anchor: ANCHOR, northDeg: 0 },
    radiusM: 150,
    fetchedAt: '2026-01-01T00:00:00Z',
    ground: { kind: 'grass' },
    plot: null,
    buildings: [
      // the customer's own home as the map has it
      { id: 'osm:way/1', polygon: [[-6, -4], [6, -4], [6, 4], [-6, 4]], use: 'house', height: { value: 5.5, status: 'assumed', basis: 'class_default' }, roof: { shape: 'unknown', status: 'assumed' }, subject: true, prov: osm('way/1') },
      { id: 'osm:way/2', polygon: [[20, -4], [30, -4], [30, 4], [20, 4]], use: 'house', height: { value: 7.2, status: 'verified', basis: 'stated' }, levels: 2, roof: { shape: 'gabled', status: 'verified', ridgeDeg: 0 }, prov: osm('way/2') },
      { id: 'osm:way/3', polygon: [[20, 10], [24, 10], [24, 14], [20, 14]], use: 'outbuilding', height: { value: 3, status: 'assumed', basis: 'class_default' }, roof: { shape: 'shed', status: 'assumed' }, prov: osm('way/3') },
      { id: 'osm:way/4', polygon: [[-30, -4], [-22, -4], [-22, 4], [-30, 4]], use: 'house', height: { value: 6.1, status: 'derived', basis: 'levels' }, levels: 2, roof: { shape: 'hipped', status: 'verified' }, hidden: true, prov: osm('way/4') },
    ],
    roads: [
      { id: 'osm:way/10', kind: 'street', name: 'Exempelgatan', centreline: [[-80, -15], [80, -15]], width: { value: 5, status: 'assumed', basis: 'class_default' }, surface: 'asphalt', prov: osm('way/10') },
    ],
    paths: [
      { id: 'osm:way/11', kind: 'path', centreline: [[0, -15], [0, -40]], width: { value: 1.5, status: 'assumed', basis: 'class_default' }, surface: 'gravel', prov: osm('way/11') },
      { id: 'osm:way/12', kind: 'cycleway', centreline: [[-80, -19], [80, -19]], width: { value: 2.5, status: 'verified', basis: 'stated' }, surface: 'asphalt', prov: osm('way/12') },
    ],
    areas: [
      { id: 'osm:way/20', kind: 'forest', polygon: [[40, 20], [80, 20], [80, 60], [40, 60]], prov: osm('way/20') },
      { id: 'osm:way/21', kind: 'garden', polygon: [[18, -8], [34, -8], [34, 16], [18, 16]], prov: osm('way/21') },
    ],
    trees: [
      { id: 'osm:node/30', at: [12, 9], form: 'broadleaf', height: { value: 8, status: 'assumed', basis: 'class_default' }, prov: osm('node/30') },
      // stands where the house stands
      { id: 'osm:node/31', at: [1, 1], form: 'unknown', height: { value: 8, status: 'assumed', basis: 'class_default' }, prov: osm('node/31') },
    ],
    barriers: [
      { id: 'osm:way/40', kind: 'hedge', line: [[-10, -8], [10, -8]], height: { value: 1.5, status: 'assumed', basis: 'class_default' }, prov: osm('way/40') },
      { id: 'user:1', kind: 'fence', line: [[10, -8], [10, 8]], height: { value: 1.1, status: 'verified', basis: 'user' }, prov: { source: 'user', status: 'verified' } },
    ],
    attribution: [{ text: '© OpenStreetMap contributors', url: 'https://www.openstreetmap.org/copyright', source: 'osm', license: 'ODbL 1.0' }],
  }
}

/** A 12 x 8 m house whose origin is its south-west corner. */
const HOUSE: [number, number][] = [[0, 0], [12, 0], [12, 8], [0, 8]]

describe('the neutral site map', () => {
  it('nothing: an empty map is valid, for an apartment and for "no address"', () => {
    const none: SiteModel = emptySiteModel()
    expect(isSiteMap(none)).toBe(true)
    expect(none.frame.anchor).toBeNull()
    expect(none.ground.kind).toBe('grass')
    expect(none.attribution).toEqual([])
    expect(emptySiteModel({ ground: 'none' }).ground.kind).toBe('none')
    expect(emptySiteModel({ anchor: ANCHOR }).frame.anchor).toEqual(ANCHOR)
  })

  it('survives JSON, which is how it is cached in the store', () => {
    const map = inventedMap()
    const back = JSON.parse(JSON.stringify(map))
    expect(back).toEqual(map)
    expect(isSiteMap(back)).toBe(true)
  })

  it('isSiteMap refuses other things', () => {
    expect(isSiteMap(null)).toBe(false)
    expect(isSiteMap({})).toBe(false)
    expect(isSiteMap({ ...inventedMap(), version: 2 })).toBe(false)
    expect(isSiteMap({ ...inventedMap(), paths: undefined })).toBe(false)
    // the project's own site (core/model) is another shape
    expect(isSiteMap(readSample('exempelhus').model?.site)).toBe(false)
  })
})

describe('toProjectSite', () => {
  const placement = { position: [-6, -4] as [number, number], rotationDeg: 0 }

  it('keeps coordinates, north and the anchor: the project frame is the map frame', () => {
    const site = toProjectSite(inventedMap(), { placement, ids: sequentialIds('t') })
    expect(site.frame).toMatchObject({ unit: 'm', origin: 'custom', northDeg: 0, geo: ANCHOR })
    expect(site.placement.position).toEqual([-6, -4])
    expect(site.placement.rotationDeg).toBe(0)
    expect(site.placement.elevation).toBe(0)
    expect(site.placement.prov.status).toBe('user')
    const street = site.roads.find(r => r.name === 'Exempelgatan')!
    expect(street.centreline).toEqual([[-80, -15], [80, -15]])
    // a house corner on Earth, through the placement and the frame
    const corner = houseToSite(site.placement, [12, 8])
    const onEarth = localToGeo({ anchor: site.frame.geo!, northDeg: site.frame.northDeg }, corner)
    expect(geoToLocal({ anchor: ANCHOR, northDeg: 0 }, onEarth)[0]).toBeCloseTo(6, 6)
  })

  it('a rotated house: north in the house frame follows the placement', () => {
    const site = toProjectSite(inventedMap(), { placement: { position: [0, 0], rotationDeg: 30 }, ids: sequentialIds('t') })
    const house = readSample('enplansvilla').model!.house
    expect(houseNorthDeg({ house, site })).toBe(30)
  })

  it('leaves out the home itself, hidden buildings, and what stands where the house stands', () => {
    const site = toProjectSite(inventedMap(), { placement, houseOutline: HOUSE, ids: sequentialIds('t') })
    expect(site.buildings.map(b => b.prov.source)).toEqual([
      { kind: 'external', provider: 'osm', ref: 'osm:way/2', fetchedAt: '2026-01-01T00:00:00Z' },
      { kind: 'external', provider: 'osm', ref: 'osm:way/3', fetchedAt: '2026-01-01T00:00:00Z' },
    ])
    expect(site.vegetation).toHaveLength(1)
    expect(site.vegetation[0].at).toEqual([12, 9])

    // without `subject`, a building under the house is found by its overlap, also when the outlines coincide
    const map = inventedMap()
    delete map.buildings[0].subject
    expect(toProjectSite(map, { placement, houseOutline: HOUSE, ids: sequentialIds('t') }).buildings).toHaveLength(2)
    // and it stays when nobody says where the house is
    expect(toProjectSite(map, { placement, ids: sequentialIds('t') }).buildings).toHaveLength(3)
    // moved away, the house no longer hides it
    expect(toProjectSite(map, { placement: { position: [100, 100], rotationDeg: 0 }, houseOutline: HOUSE, ids: sequentialIds('t') }).buildings).toHaveLength(3)
  })

  it('marks what was assumed, per field, with the sentence the customer sees', () => {
    const site = toProjectSite(inventedMap(), { placement, houseOutline: HOUSE, ids: sequentialIds('t') })
    const [neighbour, shed] = site.buildings
    expect(neighbour.height).toBe(7.2)
    expect(neighbour.levels).toBe(2)
    expect(neighbour.roof).toEqual({ shape: 'gabled', ridgeDeg: 0 })
    expect(neighbour.prov.status).toBe('verified')
    expect(neighbour.prov.fields).toBeUndefined()

    expect(shed.kind).toBe('outbuilding')
    expect(shed.height).toBe(3)
    expect(shed.prov.fields?.height).toEqual({ source: { kind: 'default', rule: 'site.outbuilding.height' }, status: 'assumed', confidence: 0.5 })
    expect(shed.prov.fields?.roof?.status).toBe('assumed')
    // no shed roofs for neighbours in the model
    expect(shed.roof?.shape).toBe('unknown')

    const street = site.roads[0]
    expect(street.width).toBe(5)
    expect(street.prov.fields?.width?.status).toBe('assumed')
    const hedge = site.barriers.find(b => b.kind === 'hedge')!
    expect(hedge.prov.fields?.height).toMatchObject({ source: { kind: 'default', rule: 'site.hedge.height' } })
    const tree = site.vegetation[0]
    expect(tree.form).toBe('broadleaf')
    expect(tree.prov.fields?.height).toMatchObject({ source: { kind: 'default', rule: 'site.tree.height' } })
  })

  it('roads and paths become roads of the right kind; areas become land cover', () => {
    const site = toProjectSite(inventedMap(), { placement, ids: sequentialIds('t') })
    expect(site.roads.map(r => r.kind)).toEqual(['street', 'footway', 'cycleway'])
    expect(site.roads.map(r => r.surface)).toEqual(['asphalt', 'gravel', 'asphalt'])
    expect(site.landcover.map(l => [l.kind, l.closed])).toEqual([['wood', true], ['grass', true]])
    expect(site.landcover[0].path).toHaveLength(4)
  })

  it('what the customer drew is the customer\'s', () => {
    const site = toProjectSite(inventedMap(), { placement, ids: sequentialIds('t') })
    const fence = site.barriers.find(b => b.kind === 'fence')!
    expect(fence.prov).toEqual({ source: { kind: 'user' }, status: 'user', confidence: 1, fields: { height: { source: { kind: 'user' }, status: 'user', confidence: 1 } } })
    expect(fence.height).toBe(1.1)
  })

  it('carries the credits', () => {
    const site = toProjectSite(inventedMap(), { placement, ids: sequentialIds('t') })
    expect(site.attributions).toEqual([{ provider: 'osm', text: '© OpenStreetMap contributors', fetchedAt: '2026-01-01T00:00:00Z', license: 'ODbL 1.0' }])
  })

  it('a kommun map: plot, restrictions and spot heights come along', () => {
    const map: SiteMap = {
      ...emptySiteModel(),
      frame: { unit: 'm', axes: 'x_right_y_up_z_up', anchor: null, northDeg: -2.6, gridNorthDeg: 0, grid: 'EPSG:3006' },
      plot: { polygon: [[0, 0], [30, 0], [30, 25], [0, 25]], areaM2: 750, prov: { source: 'kommun', status: 'verified' } },
      restrictions: [{ id: 'kommun:prick/1', kind: 'no_build', polygon: [[0, 0], [30, 0], [30, 4.5], [0, 4.5]], rule: 'Marken får inte bebyggas', own: true, prov: { source: 'kommun', status: 'verified' } }],
      terrain: { datum: 'RH 2000', samples: [{ at: [2, 2], z: 12.4 }, { at: [28, 23], z: 13.1 }], prov: { source: 'kommun', status: 'verified' } },
      attribution: [],
    }
    const site = toProjectSite(map, { placement: { position: [9, 8], rotationDeg: 0, elevation: 12.9 }, ids: sequentialIds('t') })
    expect(site.frame.northDeg).toBe(-2.6)
    expect(site.frame.geo).toBeUndefined()
    expect(site.plot?.polygon).toHaveLength(4)
    expect(site.plot?.areaM2).toBe(750)
    expect(site.restrictions[0]).toMatchObject({ kind: 'no_build', own: true, rule: 'Marken får inte bebyggas' })
    expect(site.terrain?.spots.map(s => s.z)).toEqual([12.4, 13.1])
    expect(site.terrain?.datum).toMatchObject({ system: 'RH 2000', houseZero: 12.9 })
    expect(site.placement.elevation).toBe(12.9)
    // the house stands clear of the strip that may not be built on
    const house = readSample('enplansvilla').model!.house
    expect(validateSite(site, house).filter(f => f.severity === 'error')).toEqual([])
  })

  it('nothing in, an empty site out', () => {
    const site = toProjectSite(emptySiteModel(), { placement: { position: [0, 0], rotationDeg: 0 }, ids: sequentialIds('t') })
    expect(site.plot).toBeNull()
    expect([site.buildings, site.roads, site.barriers, site.vegetation, site.landcover, site.restrictions, site.parcels, site.attributions].every(l => l.length === 0)).toBe(true)
    expect(site.terrain).toBeUndefined()
  })

  it('gives every element its own id, and keeps ids over a refresh of the map', () => {
    const first = toProjectSite(inventedMap(), { placement, houseOutline: HOUSE, ids: sequentialIds('a') })
    const all = collectIds(first)
    expect(new Set(all).size).toBe(all.length)

    const refreshed = inventedMap()
    refreshed.buildings.push({ id: 'osm:way/5', polygon: [[40, -4], [48, -4], [48, 4], [40, 4]], use: 'house', height: { value: 5.5, status: 'assumed', basis: 'class_default' }, roof: { shape: 'unknown', status: 'assumed' }, prov: osm('way/5') })
    refreshed.roads[0].centreline = [[-90, -15], [90, -15]]
    const second = toProjectSite(refreshed, { placement, houseOutline: HOUSE, previous: first, ids: sequentialIds('b') })
    expect(second.buildings.slice(0, 2).map(b => b.id)).toEqual(first.buildings.map(b => b.id))
    expect(second.buildings[2].id).toMatch(/^site_b/)
    expect(second.roads.map(r => r.id)).toEqual(first.roads.map(r => r.id))
    expect(second.roads[0].centreline?.[0]).toEqual([-90, -15])
    expect(second.vegetation[0].id).toBe(first.vegetation[0].id)
    const again = collectIds(second)
    expect(new Set(again).size).toBe(again.length)
  })

  it('the result is a valid site of a valid project', () => {
    const project = readSample('enplansvilla')
    const outline = project.model!.house.footprint?.polygon ?? HOUSE
    project.model!.site = toProjectSite(inventedMap(), { placement: { position: [-6, -4], rotationDeg: 0 }, houseOutline: outline, ids: sequentialIds('site') })
    project.meta.geo = ANCHOR
    const result = validateProject(project)
    expect(result.errors).toEqual([])
    expect(result.ok).toBe(true)
  })
})
