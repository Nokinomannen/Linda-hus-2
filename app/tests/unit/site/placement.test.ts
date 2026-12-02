import { describe, expect, it } from 'vitest'
import { centroid, houseToSite, polygonArea, type P2 } from '../../../src/core/model'
import { fromOsm } from '../../../src/core/site/fromOsm'
import {
  addNeighbour, boxOf, buildingNear, entranceOf, houseOutlineOf, initialPlacement, markSubject, moveBuilding, outlineOnMap,
  poseCentredAt, removeBuilding, resizeBuilding, restoreBuilding, rotateAboutMiddle, snapCandidates, snapToBuilding,
} from '../../../src/core/site/placement'
import { sunPlaceOf, timeZoneOf } from '../../../src/core/site/sun'
import { toProjectSite } from '../../../src/core/site/toProject'
import { readSample } from '../model/helpers'
import { ANCHOR, villaStreet } from './fixtures'

const near = (a: P2, b: P2, tol = 1e-6) => Math.hypot(a[0] - b[0], a[1] - b[1]) < tol
const villa = readSample('enplansvilla').model!.house
const map = fromOsm(villaStreet(), { anchor: ANCHOR, radiusM: 150 })

describe('the house to place', () => {
  it('takes the footprint as the outline', () => {
    expect(houseOutlineOf(villa)).toEqual([[0, 0], [15.6, 0], [15.6, 8.8], [0, 8.8]])
  })
  it('falls back on the entry level walls when there is no footprint', () => {
    const outline = houseOutlineOf({ ...villa, footprint: null })
    expect(outline.length).toBeGreaterThanOrEqual(4)
    expect(polygonArea(outline)).toBeGreaterThan(100)
  })
  it('finds the front door on an exterior wall and the way out', () => {
    const e = entranceOf(villa)!
    expect(e).not.toBeNull()
    // the door is on the outline, and out points away from the middle
    const mid = centroid(houseOutlineOf(villa))
    expect((e.at[0] - mid[0]) * e.out[0] + (e.at[1] - mid[1]) * e.out[1]).toBeGreaterThan(0)
    expect(Math.hypot(...e.out)).toBeCloseTo(1, 9)
  })
})

describe('placement maths', () => {
  const outline = houseOutlineOf(villa)

  it('centres the house on a point at any rotation', () => {
    for (const rot of [0, 33, 90, 271]) {
      const pose = poseCentredAt(outline, [10, -5], rot)
      expect(near(houseToSite(pose, centroid(outline)), [10, -5])).toBe(true)
      expect(pose.rotationDeg).toBe(rot)
    }
  })

  it('turns about the middle without moving it', () => {
    const pose = poseCentredAt(outline, [3, 4], 10)
    const turned = rotateAboutMiddle(outline, pose, 55)
    expect(near(houseToSite(turned, centroid(outline)), [3, 4])).toBe(true)
    expect(turned.rotationDeg).toBe(55)
  })

  it('lays the outline onto a turned building in two ways, long side on long side', () => {
    const target: P2[] = [[0, 0], [15.6, 0], [15.6, 8.8], [0, 8.8]].map(p => {
      const a = (30 * Math.PI) / 180
      return [100 + p[0] * Math.cos(a) - p[1] * Math.sin(a), 50 + p[0] * Math.sin(a) + p[1] * Math.cos(a)] as P2
    })
    const cands = snapCandidates(outline, target)
    expect(cands.map(c => Math.round(c.rotationDeg)).sort((a, b) => a - b)).toEqual([30, 210])
    for (const c of cands) {
      const on = outlineOnMap(outline, c)
      // every corner of the placed house is a corner of the target
      for (const p of on) expect(target.some(t => near(t, p, 1e-6))).toBe(true)
    }
  })

  it('offers four turns for a square house', () => {
    expect(snapCandidates([[0, 0], [10, 0], [10, 10], [0, 10]], [[0, 0], [10, 0], [10, 10], [0, 10]])).toHaveLength(4)
  })

  it('snaps onto the mapped building it is dropped on, nearest the current rotation', () => {
    const pose = poseCentredAt(outline, [27, 1], 170)
    const snap = snapToBuilding(outline, pose, map)!
    expect(snap.building.id).toBe('osm:way/2')
    expect(Math.round(snap.pose.rotationDeg)).toBe(180)
    expect(near(houseToSite(snap.pose, centroid(outline)), [27, 0], 1e-3)).toBe(true)
    // a garage is not the house: dropped on it, nothing happens
    const shed = map.buildings.find(b => b.id === 'osm:way/4')!
    expect(snapToBuilding(outline, poseCentredAt(outline, centroid(shed.polygon), 0), map)).toBeNull()
    // far from everything: no snap
    expect(snapToBuilding(outline, poseCentredAt(outline, [0, 120], 0), map)).toBeNull()
  })

  it('starts on the house OSM has at the address', () => {
    const start = initialPlacement(outline, map)
    expect(start.subjectId).toBe('osm:way/1')
    expect(near(houseToSite(start.pose, centroid(outline)), [0, 0], 1e-3)).toBe(true)
    expect([0, 180]).toContain(Math.round(start.pose.rotationDeg))
    // nothing at the address: plan north up, centred
    const bare = initialPlacement(outline, { ...map, buildings: [] })
    expect(bare.subjectId).toBeNull()
    expect(bare.pose.rotationDeg).toBe(0)
  })

  it('finds the building at a point or near it', () => {
    expect(buildingNear(map, [0, 0])?.id).toBe('osm:way/1')
    expect(buildingNear(map, [16, 0], 5)?.id).toBe('osm:way/2')
    expect(buildingNear(map, [0, 120])).toBeNull()
  })
})

describe('the neighbour editor', () => {
  it('marks the home, hides a mapped building and removes a drawn one', () => {
    let m = markSubject(map, 'osm:way/1')
    expect(m.buildings.find(b => b.id === 'osm:way/1')).toMatchObject({ subject: true, hidden: true })
    m = markSubject(m, 'osm:way/2')
    expect(m.buildings.find(b => b.id === 'osm:way/1')!.subject).toBeUndefined()
    m = removeBuilding(m, 'osm:way/3')
    expect(m.buildings.find(b => b.id === 'osm:way/3')!.hidden).toBe(true)
    m = restoreBuilding(m, 'osm:way/3')
    expect(m.buildings.find(b => b.id === 'osm:way/3')!.hidden).toBeUndefined()
    const added = addNeighbour(m, { center: [0, 40], length: 12, width: 8, angleDeg: 0, levels: 2 }, 'user:building/t1')
    expect(added.map.buildings.find(b => b.id === 'user:building/t1')).toMatchObject({ use: 'house', levels: 2, height: { value: 7, status: 'assumed', basis: 'user' }, prov: { source: 'user' } })
    expect(removeBuilding(added.map, 'user:building/t1').buildings.some(b => b.id === 'user:building/t1')).toBe(false)
    // the original map is never changed
    expect(map.buildings.every(b => !b.hidden && !b.subject)).toBe(true)
  })

  it('moves and resizes a box', () => {
    const { map: m, id } = addNeighbour(map, { center: [0, 40], length: 10, width: 6, angleDeg: 0, levels: 1 }, 'user:building/t2')
    const moved = moveBuilding(m, id, [5, -2])
    expect(near(boxOf(moved.buildings.find(b => b.id === id)!)!.center, [5, 38])).toBe(true)
    const resized = resizeBuilding(moved, id, { center: [5, 38], length: 14, width: 9, angleDeg: 90, levels: 2 })
    const box = boxOf(resized.buildings.find(b => b.id === id)!)!
    expect(box.length).toBeCloseTo(14, 6)
    expect(box.width).toBeCloseTo(9, 6)
    expect(box.angleDeg).toBeCloseTo(90, 6)
    expect(box.levels).toBe(2)
    // resizing a mapped building makes it the customer's, keeping the reference to the map
    const mine = resizeBuilding(map, 'osm:way/2', { center: [27, 0], length: 10, width: 8, angleDeg: 0, levels: 1 }).buildings.find(b => b.id === 'osm:way/2')!
    expect(mine.prov).toMatchObject({ source: 'user', ref: 'way/2' })
  })

  it('goes into the project site with the house placed and the home left out', () => {
    const outline = houseOutlineOf(villa)
    const start = initialPlacement(outline, map)
    const m = markSubject(map, start.subjectId)
    const site = toProjectSite(m, { placement: start.pose, houseOutline: outline })
    expect(site.frame.geo).toEqual(ANCHOR)
    expect(site.buildings.some(b => b.prov.source.kind === 'external' && b.prov.source.ref === 'osm:way/1')).toBe(false)
    expect(site.buildings.length).toBeGreaterThan(2)
    expect(site.roads.length).toBeGreaterThan(2)
    expect(site.attributions[0].text).toBe('© OpenStreetMap contributors')
  })
})

describe('the sun follows the project', () => {
  it('uses meta.geo, then the site anchor, then the default marked assumed', () => {
    expect(sunPlaceOf({ geo: { lat: 57.9, lon: 12.37 } })).toEqual({ lat: 57.9, lon: 12.37, timeZone: 'Europe/Stockholm', assumed: false, from: 'meta' })
    expect(sunPlaceOf({}, { frame: { unit: 'm', axes: 'x_right_y_up_z_up', origin: 'custom', northDeg: 0, geo: { lat: 65.6, lon: 22.1 } } })).toMatchObject({ lat: 65.6, from: 'site', assumed: false })
    expect(sunPlaceOf({})).toMatchObject({ lat: 59.33, lon: 18.07, assumed: true, from: 'default' })
    expect(sunPlaceOf({ geo: { lat: NaN, lon: 1 } }).from).toBe('default')
  })
  it('gives Swedish time in Sweden and a rough zone elsewhere', () => {
    expect(timeZoneOf({ lat: 55.6, lon: 13 })).toBe('Europe/Stockholm')
    expect(timeZoneOf({ lat: 40.4, lon: -3.7 })).toBe('Etc/GMT')
    expect(timeZoneOf({ lat: 35.7, lon: 139.7 })).toBe('Etc/GMT-9')
  })
})
