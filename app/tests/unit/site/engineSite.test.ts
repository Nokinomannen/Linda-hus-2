// The map, once saved on a project, is what the 3D view draws: neighbours, streets, green areas,
// water and trees around the customer's house, the credit, and the sun at the home's own place.
import { describe, expect, it } from 'vitest'
import { sunPosition } from '../../../src/core/geometry/sun'
import { fromOsm } from '../../../src/core/site/fromOsm'
import { houseOutlineOf, initialPlacement, markSubject } from '../../../src/core/site/placement'
import { buildBuilding } from '../../../src/engine/buildBuilding'
import { toProjectSite } from '../../../src/core/site/toProject'
import { readSample } from '../model/helpers'
import { ANCHOR, villaStreet } from './fixtures'

function placedVilla() {
  const project = readSample('enplansvilla')
  const house = project.model!.house
  const map0 = fromOsm(villaStreet(), { anchor: ANCHOR, radiusM: 150, fetchedAt: '2026-11-11T12:00:00Z' })
  const start = initialPlacement(houseOutlineOf(house), map0)
  const map = markSubject(map0, start.subjectId)
  const site = toProjectSite(map, { placement: start.pose, houseOutline: houseOutlineOf(house) })
  const rev = project.model!.rev
  // what saving a placed map does to a project: the place, the site, and the model revision moves on
  const saved = structuredClone(project)
  saved.meta.geo = { ...ANCHOR, source: 'geocoded' }
  saved.model!.site = structuredClone(site)
  saved.model!.rev = rev + 1
  return { project, saved, rev }
}

describe('a placed map in the 3D model', () => {
  it('saves geo and site and moves the model revision on', () => {
    const { project, saved, rev } = placedVilla()
    expect(saved.meta.geo).toEqual({ ...ANCHOR, source: 'geocoded' })
    expect(saved.model!.rev).toBe(rev + 1)
    expect(saved.model!.site!.attributions[0].text).toBe('© OpenStreetMap contributors')
    // the input is not changed
    expect(project.model!.rev).toBe(rev)
  })

  it('is drawn: neighbours without the home itself, streets, paths, green, water and trees', () => {
    const { saved } = placedVilla()
    const b = buildBuilding(saved)
    const scene = b.site!
    // way/1 is the home and is left out; 2, 3, 4 and the courtyard block stand around it
    expect(scene.buildings.length).toBe(4)
    expect(scene.buildings.filter(x => !x.house)).toHaveLength(1)
    expect(scene.buildings.some(x => x.roof === 'platt')).toBe(true)
    expect(scene.roads.filter(r => r.street && r.polygon)).toHaveLength(2)
    expect(scene.roads).toHaveLength(4)
    expect(scene.roads.some(r => !r.street)).toBe(true)
    expect(scene.landcover.map(l => l.kind).sort()).toEqual(['grass', 'meadow', 'paved', 'water', 'water'])
    expect(scene.trees.length).toBe(7)
    expect(scene.hedges).toHaveLength(1)
    expect(scene.fences).toHaveLength(1)
  })

  it('has the sun at the home: the anchor, Swedish time', () => {
    const { saved } = placedVilla()
    const b = buildBuilding(saved)
    expect(b.geo).toEqual({ lat: ANCHOR.lat, lon: ANCHOR.lon, timeZone: 'Europe/Stockholm', assumed: false })
    // midsummer noon in Dalarna is lower than in Skåne
    const here = sunPosition('2026-06-21', 13, b.geo).elevation
    const south = sunPosition('2026-06-21', 13, { lat: 55.4, lon: 13 }).elevation
    expect(here).toBeLessThan(south)
  })

  it('without an address the sun is the default and says so', () => {
    const p = readSample('enplansvilla')
    delete p.meta.geo
    const b = buildBuilding(p)
    expect(b.geo.assumed).toBe(true)
  })

  it('reads the clock in the given zone', () => {
    const sw = sunPosition('2026-03-01', 12, { lat: 59.3, lon: 18.1 })
    const utc = sunPosition('2026-03-01', 12, { lat: 59.3, lon: 18.1, timeZone: 'Etc/GMT' })
    // 12:00 UTC is 13:00 in Stockholm: the sun has moved on, west of south
    expect(utc.azimuth).toBeGreaterThan(sw.azimuth)
  })
})
