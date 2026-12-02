// Latitude and longitude to the local metres of a site map, and back.
//
// A plot and its neighbours fit in a few hundred metres, so a flat map around the anchor is
// enough: metres north from the meridian arc and metres east from the parallel, both taken at
// the latitude midway between the anchor and the point. Against the exact geodesic on the
// WGS 84 ellipsoid this is right to less than a thousandth of a millimetre at 300 m, a
// millimetre at 5 km and 6 cm at 20 km (tests/unit/site/geo.test.ts checks it against
// Vincenty's formula).
//
// Two steps, kept apart:
//   geo  <-> ENU     east and north of the anchor, true north
//   ENU  <-> local   the map's own axes, where true north is `northDeg` clockwise from +y
// A map made from latitude and longitude has northDeg 0 and the second step does nothing.
import type { P2 } from '../model'

export interface LatLon {
  /** WGS 84, degrees, north positive */
  lat: number
  /** WGS 84, degrees, east positive */
  lon: number
}

/** The WGS 84 ellipsoid. */
export const WGS84 = { a: 6378137, f: 1 / 298.257223563 } as const
const E2 = WGS84.f * (2 - WGS84.f)

const RAD = Math.PI / 180

/** Radii of curvature at a latitude, metres: along the meridian and across it. */
function radii(latDeg: number): { meridian: number; prime: number } {
  const s = Math.sin(latDeg * RAD)
  const w = 1 - E2 * s * s
  return { meridian: (WGS84.a * (1 - E2)) / (w * Math.sqrt(w)), prime: WGS84.a / Math.sqrt(w) }
}

/** Metres per degree at a latitude: going north, and going east. */
export function metresPerDegree(latDeg: number): { north: number; east: number } {
  const r = radii(latDeg)
  return { north: r.meridian * RAD, east: r.prime * Math.cos(latDeg * RAD) * RAD }
}

/** A longitude difference brought into (-180, 180], so a map across the date line still works. */
const wrapDeg = (d: number) => {
  const w = ((((d + 180) % 360) + 360) % 360) - 180
  return w === -180 ? 180 : w
}

/** [east, north] of the anchor, metres. */
export function geoToEnu(anchor: LatLon, p: LatLon): P2 {
  const scale = metresPerDegree((anchor.lat + p.lat) / 2)
  return [wrapDeg(p.lon - anchor.lon) * scale.east, (p.lat - anchor.lat) * scale.north]
}

/** The inverse of geoToEnu. */
export function enuToGeo(anchor: LatLon, en: P2): LatLon {
  // the scale depends on the latitude being looked for: three rounds settle it far below a millimetre
  let lat = anchor.lat + en[1] / metresPerDegree(anchor.lat).north
  for (let i = 0; i < 3; i++) lat = anchor.lat + en[1] / metresPerDegree((anchor.lat + lat) / 2).north
  const lon = anchor.lon + en[0] / metresPerDegree((anchor.lat + lat) / 2).east
  return { lat, lon: wrapDeg(lon) }
}

/** [east, north] in a frame whose true north is `northDeg` clockwise from +y. */
export function enuToLocal(northDeg: number, en: P2): P2 {
  if (northDeg === 0) return [en[0], en[1]]
  const t = northDeg * RAD
  const c = Math.cos(t), s = Math.sin(t)
  return [en[0] * c + en[1] * s, -en[0] * s + en[1] * c]
}

/** The inverse of enuToLocal. */
export function localToEnu(northDeg: number, p: P2): P2 {
  if (northDeg === 0) return [p[0], p[1]]
  const t = northDeg * RAD
  const c = Math.cos(t), s = Math.sin(t)
  return [p[0] * c - p[1] * s, p[0] * s + p[1] * c]
}

/** The part of a SiteMapFrame (core/site) or a SiteFrame with `geo` (core/model) the conversions need. */
export interface GeoFrame {
  anchor: LatLon | null
  northDeg: number
}

function anchorOf(frame: GeoFrame): LatLon {
  if (!frame.anchor) throw new Error('the map has no anchor: it is not placed on Earth')
  return frame.anchor
}

/** A position on Earth in the map's local metres. Throws when the frame has no anchor. */
export const geoToLocal = (frame: GeoFrame, p: LatLon): P2 => enuToLocal(frame.northDeg, geoToEnu(anchorOf(frame), p))

/** A local point as a position on Earth. Throws when the frame has no anchor. */
export const localToGeo = (frame: GeoFrame, p: P2): LatLon => enuToGeo(anchorOf(frame), localToEnu(frame.northDeg, p))

/** Compass bearing of the direction from one local point to another: 0 north, 90 east, 0 <= bearing < 360. */
export function bearingDeg(northDeg: number, from: P2, to: P2): number {
  const [e, n] = localToEnu(northDeg, [to[0] - from[0], to[1] - from[1]])
  const b = Math.atan2(e, n) / RAD
  return b < 0 ? b + 360 : b
}

/**
 * How far grid north of a transverse Mercator projection points east of true north at a place,
 * degrees. Positive east of the central meridian. The default meridian is that of SWEREF 99 TM
 * (15 degrees east). First order, (lon - meridian) * sin(lat): within about 0.02 degrees
 * anywhere in Sweden, which is 1 cm over 30 m.
 *
 * Use: data drawn on the grid has its +y towards grid north, so its frame is
 * `{ northDeg: -gridConvergenceDeg(anchor), gridNorthDeg: 0 }`. A frame made from latitude and
 * longitude is `{ northDeg: 0, gridNorthDeg: gridConvergenceDeg(anchor) }` if anyone needs it.
 */
export function gridConvergenceDeg(p: LatLon, centralMeridianDeg = 15): number {
  return wrapDeg(p.lon - centralMeridianDeg) * Math.sin(p.lat * RAD)
}

/** A square around the anchor as [south, west, north, east] in degrees, for a map query of `radiusM`. */
export function boundsAround(anchor: LatLon, radiusM: number): [south: number, west: number, north: number, east: number] {
  const sw = enuToGeo(anchor, [-radiusM, -radiusM])
  const ne = enuToGeo(anchor, [radiusM, radiusM])
  return [sw.lat, sw.lon, ne.lat, ne.lon]
}
