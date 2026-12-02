// Hand-made Overpass answers in the documented `out body geom` shape. Every feature is invented:
// the anchor is a point in a forest in Dalarna, and the street is drawn in local metres here and
// converted to latitude and longitude, so the tests can state where things should land.
import type { P2 } from '../../../src/core/model'
import type { OsmElement, OverpassJson } from '../../../src/core/site/fromOsm'
import { enuToGeo } from '../../../src/core/site/geo'

export const ANCHOR = { lat: 60.5, lon: 15.2 }

const g = (p: P2) => { const q = enuToGeo(ANCHOR, p); return { lat: q.lat, lon: q.lon } }
let nodeSeq = 1000
const closedWay = (id: number, pts: P2[], tags: Record<string, string>): OsmElement => {
  const ids = pts.map(() => nodeSeq++)
  return { type: 'way', id, nodes: [...ids, ids[0]], geometry: [...pts, pts[0]].map(g), tags }
}
const openWay = (id: number, pts: P2[], tags: Record<string, string>): OsmElement => ({ type: 'way', id, nodes: pts.map(() => nodeSeq++), geometry: pts.map(g), tags })
const rect = (x0: number, y0: number, x1: number, y1: number): P2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]

export function villaStreet(): OverpassJson {
  const elements: OsmElement[] = [
    // the customer's house at the anchor, 12 x 8 m, building=house, no height
    closedWay(1, rect(-6, -4, 6, 4), { building: 'house', 'addr:street': 'Påhittade vägen', 'addr:housenumber': '7' }),
    // a neighbour with stated height and roof shape
    closedWay(2, rect(20, -5, 34, 5), { building: 'detached', height: '7,5 m', 'roof:shape': 'hipped' }),
    // a neighbour with levels only
    closedWay(3, rect(-34, -5, -20, 5), { building: 'yes', 'building:levels': '2' }),
    // a small shed tagged only building=yes
    closedWay(4, rect(10, 12, 14, 16), { building: 'yes' }),
    // an unclosed building way: ignored
    openWay(5, [[40, 40], [50, 40], [50, 50]], { building: 'yes' }),
    // the street, residential, no width
    openWay(10, [[-200, -15], [0, -15], [200, -15]], { highway: 'residential', name: 'Påhittade vägen', surface: 'asphalt' }),
    // a road with lanes
    openWay(11, [[-15, -200], [-15, 200]], { highway: 'tertiary', lanes: '2' }),
    // a footway with a width
    openWay(12, [[0, -12], [0, -5]], { highway: 'footway', width: '1.2' }),
    // a driveway
    openWay(13, [[8, -14], [8, -4]], { highway: 'service', service: 'driveway', surface: 'gravel' }),
    // planned roads are not drawn
    openWay(14, [[0, 30], [10, 30]], { highway: 'proposed' }),
    // a tree with tags, a tree without
    { type: 'node', id: 20, ...g([15, 15]), tags: { natural: 'tree', leaf_type: 'needleleaved', height: '12' } },
    { type: 'node', id: 21, ...g([-15, 15]), tags: { natural: 'tree' } },
    // a plain node without tags: ignored
    { type: 'node', id: 22, ...g([1, 1]) },
    // a tree row of 24 m
    openWay(23, [[-12, 20], [12, 20]], { natural: 'tree_row' }),
    // a hedge and a fence
    openWay(30, [[-10, -8], [10, -8]], { barrier: 'hedge' }),
    openWay(31, [[-10, 8], [10, 8]], { barrier: 'fence', height: '1.8' }),
    // land cover: a park, the residential landuse (not drawn) and a parking lot
    closedWay(40, rect(40, 20, 80, 60), { leisure: 'park' }),
    closedWay(41, rect(-300, -300, 300, 300), { landuse: 'residential' }),
    closedWay(42, rect(-80, 20, -50, 40), { amenity: 'parking' }),
    // a forest far bigger than the map, cut to it
    closedWay(43, rect(-2000, 100, 2000, 2000), { landuse: 'forest' }),
  ]

  // a multipolygon building with a courtyard, its outer ring in two pieces, the second reversed
  const outerA: P2[] = [[60, -40], [90, -40], [90, -10]]
  const outerB: P2[] = [[60, -40], [60, -10], [90, -10]]
  const inner: P2[] = [[70, -30], [80, -30], [80, -20], [70, -20], [70, -30]]
  elements.push({
    type: 'relation', id: 50, tags: { type: 'multipolygon', building: 'apartments', 'building:levels': '4', 'roof:shape': 'flat' },
    members: [
      { type: 'way', ref: 501, role: 'outer', geometry: outerA.map(g) },
      { type: 'way', ref: 502, role: 'outer', geometry: outerB.map(g) },
      { type: 'way', ref: 503, role: 'inner', geometry: inner.map(g) },
    ],
  })
  // a multipolygon lake with two separate outer rings
  elements.push({
    type: 'relation', id: 60, tags: { type: 'multipolygon', natural: 'water' },
    members: [
      { type: 'way', ref: 601, role: 'outer', geometry: [...rect(-100, -100, -80, -80), [-100, -100] as P2].map(g) },
      { type: 'way', ref: 602, role: 'outer', geometry: [...rect(-60, -100, -50, -90), [-60, -100] as P2].map(g) },
      // a member whose geometry was cut by the server: skipped
      { type: 'way', ref: 603, role: 'outer' },
    ],
  })
  // a relation that is neither a building nor land cover
  elements.push({ type: 'relation', id: 70, tags: { type: 'route', route: 'bus' }, members: [] })
  // the same way twice (Overpass repeats an element matched by two statements)
  elements.push(elements[1])
  return { version: 0.6, generator: 'hand-made fixture', elements }
}
