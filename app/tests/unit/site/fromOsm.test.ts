import { describe, expect, it } from 'vitest'
import { polygonArea, type P2 } from '../../../src/core/model'
import { buildOverpassQuery, buildingUse, fromOsm, OSM_ATTRIBUTION, parseMetres, surfaceOf, wayWidth } from '../../../src/core/site/fromOsm'
import { geoToLocal, localToGeo } from '../../../src/core/site/geo'
import { clipPolygonToBox, clipPolylineToBox, joinRings, minAreaRect, pointsAlong } from '../../../src/core/site/shapes'
import { isSiteMap } from '../../../src/core/site/types'
import { ANCHOR, villaStreet } from './fixtures'

const near = (a: P2, b: P2, tol = 0.01) => Math.hypot(a[0] - b[0], a[1] - b[1]) < tol
const bbox = (pts: P2[]) => [Math.min(...pts.map(p => p[0])), Math.min(...pts.map(p => p[1])), Math.max(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1]))]

describe('buildOverpassQuery', () => {
  it('asks for every layer the 3D view draws, around the point, as JSON with geometry', () => {
    const q = buildOverpassQuery({ lat: 57.123456789, lon: 12.5 }, 150)
    expect(q.startsWith('[out:json][timeout:25];')).toBe(true)
    expect(q).toContain('(around:150,57.1234568,12.5)')
    for (const part of ['way["building"]', 'relation["building"]["type"="multipolygon"]', 'way["highway"]', 'node["natural"="tree"]', 'way["natural"="tree_row"]', 'way["barrier"', 'way["landuse"~', 'way["leisure"', 'way["natural"~"^(water|wood', 'way["amenity"="parking"]']) {
      expect(q).toContain(part)
    }
    expect(q.trim().endsWith('out body geom qt;')).toBe(true)
  })
})

describe('tag rules', () => {
  it('reads metres the way people tag them', () => {
    expect(parseMetres('7')).toBe(7)
    expect(parseMetres('7.5 m')).toBe(7.5)
    expect(parseMetres('7,5')).toBe(7.5)
    expect(parseMetres("23'")).toBeNull()
    expect(parseMetres('tall')).toBeNull()
    expect(parseMetres(undefined)).toBeNull()
  })
  it('guesses the use from the tag, then from the size', () => {
    expect(buildingUse({ building: 'garage' }, 100)).toBe('outbuilding')
    expect(buildingUse({ building: 'house' }, 30)).toBe('house')
    expect(buildingUse({ building: 'yes' }, 20)).toBe('outbuilding')
    expect(buildingUse({ building: 'yes' }, 120)).toBe('house')
    expect(buildingUse({ building: 'yes' }, 900)).toBe('other')
    expect(buildingUse({ building: 'apartments' }, 900)).toBe('block')
  })
  it('takes a width from width, then lanes, then the class', () => {
    expect(wayWidth({ width: '4' }, 'residential')).toEqual({ value: 4, status: 'verified', basis: 'stated' })
    expect(wayWidth({ lanes: '2' }, 'residential')).toEqual({ value: 6, status: 'derived', basis: 'lanes' })
    expect(wayWidth({}, 'residential')).toEqual({ value: 5, status: 'assumed', basis: 'class_default' })
    expect(wayWidth({}, 'something_new').status).toBe('assumed')
  })
  it('sorts surfaces into the four the renderer knows', () => {
    expect(surfaceOf('asphalt')).toBe('asphalt')
    expect(surfaceOf('paving_stones')).toBe('paving')
    expect(surfaceOf('fine_gravel')).toBe('gravel')
    expect(surfaceOf(undefined)).toBe('unknown')
  })
})

describe('fromOsm on a hand-made villa street', () => {
  const map = fromOsm(villaStreet(), { anchor: ANCHOR, radiusM: 150, fetchedAt: '2026-11-11T12:00:00Z' })
  const byId = (id: string) => map.buildings.find(b => b.id === id)

  it('is a valid site map in local metres around the anchor, with the OSM credit', () => {
    expect(isSiteMap(map)).toBe(true)
    expect(map.frame).toEqual({ unit: 'm', axes: 'x_right_y_up_z_up', anchor: ANCHOR, northDeg: 0 })
    expect(map.attribution).toEqual([OSM_ATTRIBUTION])
    expect(map.attribution[0].text).toBe('© OpenStreetMap contributors')
    expect(map.fetchedAt).toBe('2026-11-11T12:00:00Z')
    expect(map.radiusM).toBe(150)
  })

  it('puts the house at the anchor in metres, with no closing point repeated', () => {
    const own = byId('osm:way/1')!
    expect(own.polygon).toHaveLength(4)
    expect(bbox(own.polygon).map(v => Math.round(v * 100) / 100)).toEqual([-6, -4, 6, 4])
    expect(polygonArea(own.polygon)).toBeCloseTo(96, 1)
  })

  it('never reads house numbers or other address tags', () => {
    expect(JSON.stringify(map)).not.toContain('7"')
    expect(JSON.stringify(map)).not.toContain('housenumber')
    expect(JSON.stringify(map.buildings)).not.toContain('Påhittade')
  })

  it('marks heights by where they came from', () => {
    expect(byId('osm:way/1')!.height).toEqual({ value: 5.5, status: 'assumed', basis: 'class_default' })
    expect(byId('osm:way/1')!.roof).toMatchObject({ shape: 'gabled', status: 'assumed' })
    expect(byId('osm:way/1')!.roof.ridgeDeg).toBeCloseTo(0, 3)
    expect(byId('osm:way/2')!.height).toEqual({ value: 7.5, status: 'verified', basis: 'stated' })
    expect(byId('osm:way/2')!.roof).toMatchObject({ shape: 'hipped', status: 'verified' })
    expect(byId('osm:way/3')!.height).toEqual({ value: 2 * 2.9 + 1.5, status: 'derived', basis: 'levels' })
    expect(byId('osm:way/3')!.levels).toBe(2)
    expect(byId('osm:way/4')!.use).toBe('outbuilding')
    expect(byId('osm:way/4')!.height.value).toBe(3)
    expect(byId('osm:way/5')).toBeUndefined()
  })

  it('joins a multipolygon building from reversed pieces and keeps its courtyard', () => {
    const block = byId('osm:relation/50')!
    expect(block.use).toBe('block')
    expect(block.roof.shape).toBe('flat')
    expect(block.height.status).toBe('derived')
    expect(polygonArea(block.polygon)).toBeCloseTo(900, 0)
    expect(block.holes).toHaveLength(1)
    expect(polygonArea(block.holes![0])).toBeCloseTo(100, 0)
  })

  it('makes one area per outer ring of a multipolygon and skips members without geometry', () => {
    const water = map.areas.filter(a => a.kind === 'water')
    expect(water.map(a => a.id).sort()).toEqual(['osm:relation/60#0', 'osm:relation/60#1'])
    expect(water.map(a => Math.round(polygonArea(a.polygon))).sort((a, b) => a - b)).toEqual([100, 400])
  })

  it('turns highways into centrelines with widths and keeps paths apart', () => {
    const street = map.roads.find(r => r.id === 'osm:way/10')!
    expect(street).toMatchObject({ kind: 'street', name: 'Påhittade vägen', surface: 'asphalt', width: { value: 5, status: 'assumed' } })
    // cut to the map square (radius + 30 m)
    const xs = street.centreline.map(p => p[0])
    expect(Math.min(...xs)).toBeCloseTo(-180, 1)
    expect(Math.max(...xs)).toBeCloseTo(180, 1)
    expect(map.roads.find(r => r.id === 'osm:way/11')!.width).toEqual({ value: 6, status: 'derived', basis: 'lanes' })
    expect(map.roads.find(r => r.id === 'osm:way/13')).toMatchObject({ kind: 'driveway', surface: 'gravel' })
    expect(map.paths).toEqual([expect.objectContaining({ id: 'osm:way/12', kind: 'footway', width: { value: 1.2, status: 'verified', basis: 'stated' } })])
    expect(map.roads.some(r => r.id === 'osm:way/14')).toBe(false)
  })

  it('places trees, with tree rows spread along the line and marked as placed by us', () => {
    const t20 = map.trees.find(t => t.id === 'osm:node/20')!
    expect(t20).toMatchObject({ form: 'conifer', height: { value: 12, status: 'verified' } })
    expect(near(t20.at, [15, 15])).toBe(true)
    expect(map.trees.find(t => t.id === 'osm:node/21')!.height).toEqual({ value: 8, status: 'assumed', basis: 'class_default' })
    const row = map.trees.filter(t => t.id.startsWith('osm:way/23#'))
    expect(row).toHaveLength(5)
    expect(row.every(t => t.prov.status === 'assumed')).toBe(true)
    expect(map.trees).toHaveLength(7)
  })

  it('keeps hedges and fences with assumed or stated heights', () => {
    expect(map.barriers.find(b => b.id === 'osm:way/30')).toMatchObject({ kind: 'hedge', height: { value: 1.5, status: 'assumed' }, width: 0.6 })
    expect(map.barriers.find(b => b.id === 'osm:way/31')).toMatchObject({ kind: 'fence', height: { value: 1.8, status: 'verified' } })
  })

  it('draws parks and parking, cuts the forest to the map, and skips residential land use', () => {
    const kinds = map.areas.map(a => `${a.id}:${a.kind}`).sort()
    expect(kinds).toContain('osm:way/40:grass')
    expect(kinds).toContain('osm:way/42:paved')
    expect(kinds).toContain('osm:way/43:forest')
    expect(kinds.some(k => k.startsWith('osm:way/41'))).toBe(false)
    const forest = map.areas.find(a => a.id === 'osm:way/43')!
    expect(bbox(forest.polygon).map(Math.round)).toEqual([-180, 100, 180, 180])
  })

  it('does not count an element twice', () => {
    expect(map.buildings.filter(b => b.id === 'osm:way/1')).toHaveLength(1)
  })

  it('copes with an empty answer and with elements without tags', () => {
    const empty = fromOsm({ elements: [] }, { anchor: ANCHOR })
    expect(empty.buildings).toEqual([])
    expect(empty.attribution).toHaveLength(1)
    const bare = fromOsm({ elements: [{ type: 'way', id: 1, geometry: [{ lat: 60.5, lon: 15.2 }, null, { lat: 60.5001, lon: 15.2 }] }] }, { anchor: ANCHOR })
    expect(bare.roads).toEqual([])
  })
})

describe('metres and degrees', () => {
  it('round-trips a point through local metres within a millimetre', () => {
    const frame = { anchor: ANCHOR, northDeg: 0 }
    for (const p of [[0, 0], [123.4, -56.7], [-150, 150], [149.9, 0.1]] as P2[]) {
      const back = geoToLocal(frame, localToGeo(frame, p))
      expect(near(back, p, 0.001)).toBe(true)
    }
  })
  it('round-trips with a turned frame too', () => {
    const frame = { anchor: ANCHOR, northDeg: 17 }
    const p: P2 = [40, -25]
    expect(near(geoToLocal(frame, localToGeo(frame, p)), p, 0.001)).toBe(true)
  })
})

describe('shapes', () => {
  it('finds the smallest rectangle of a turned box', () => {
    const r = minAreaRect([[0, 0], [10, 10], [5, 15], [-5, 5]])!
    expect(r.length).toBeCloseTo(Math.hypot(10, 10), 6)
    expect(r.width).toBeCloseTo(Math.hypot(5, 5), 6)
    expect(r.angleDeg).toBeCloseTo(45, 6)
    expect(near(r.center, [2.5, 7.5], 1e-6)).toBe(true)
  })
  it('clips a polygon and a polyline to a box', () => {
    const c = clipPolygonToBox([[-5, -5], [5, -5], [5, 5], [-5, 5]], [0, 0, 10, 10])
    expect(polygonArea(c)).toBeCloseTo(25, 6)
    const pieces = clipPolylineToBox([[-5, 1], [5, 1], [5, 20], [5, 5], [20, 5]], [0, 0, 10, 10])
    expect(pieces).toHaveLength(2)
    expect(pieces[0][0]).toEqual([0, 1])
  })
  it('joins ring pieces in any direction', () => {
    const same = (a: number, b: number) => a === b
    expect(joinRings([[1, 2, 3], [5, 4, 3], [5, 1]], same)).toEqual([[1, 2, 3, 4, 5, 1]])
    expect(joinRings([[1, 2, 3]], same)).toEqual([])
  })
  it('spreads points along a line', () => {
    expect(pointsAlong([[0, 0], [12, 0]], 6)).toEqual([[0, 0], [6, 0], [12, 0]])
  })
})
