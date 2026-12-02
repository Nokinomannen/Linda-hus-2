import { describe, expect, it } from 'vitest'
import {
  bearingDeg, boundsAround, enuToGeo, enuToLocal, geoToEnu, geoToLocal, gridConvergenceDeg, localToEnu, localToGeo, metresPerDegree, WGS84,
  type LatLon,
} from '../../../src/core/site/geo'

// An independent reference: Vincenty's inverse formula for the geodesic between two points on
// the WGS 84 ellipsoid (distance in metres and the initial bearing in degrees).
function vincenty(p1: LatLon, p2: LatLon): { distance: number; bearing: number } {
  const { a, f } = WGS84
  const b = a * (1 - f)
  const rad = Math.PI / 180
  const L = (p2.lon - p1.lon) * rad
  const U1 = Math.atan((1 - f) * Math.tan(p1.lat * rad))
  const U2 = Math.atan((1 - f) * Math.tan(p2.lat * rad))
  const sinU1 = Math.sin(U1), cosU1 = Math.cos(U1), sinU2 = Math.sin(U2), cosU2 = Math.cos(U2)
  let lambda = L
  let sinSigma = 0, cosSigma = 1, sigma = 0, cosSqAlpha = 1, cos2SigmaM = 0
  for (let i = 0; i < 200; i++) {
    const sinLambda = Math.sin(lambda), cosLambda = Math.cos(lambda)
    sinSigma = Math.hypot(cosU2 * sinLambda, cosU1 * sinU2 - sinU1 * cosU2 * cosLambda)
    if (sinSigma === 0) return { distance: 0, bearing: 0 }
    cosSigma = sinU1 * sinU2 + cosU1 * cosU2 * cosLambda
    sigma = Math.atan2(sinSigma, cosSigma)
    const sinAlpha = (cosU1 * cosU2 * sinLambda) / sinSigma
    cosSqAlpha = 1 - sinAlpha * sinAlpha
    cos2SigmaM = cosSqAlpha === 0 ? 0 : cosSigma - (2 * sinU1 * sinU2) / cosSqAlpha
    const C = (f / 16) * cosSqAlpha * (4 + f * (4 - 3 * cosSqAlpha))
    const next = L + (1 - C) * f * sinAlpha * (sigma + C * sinSigma * (cos2SigmaM + C * cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM)))
    const done = Math.abs(next - lambda) < 1e-13
    lambda = next
    if (done) break
  }
  const uSq = (cosSqAlpha * (a * a - b * b)) / (b * b)
  const A = 1 + (uSq / 16384) * (4096 + uSq * (-768 + uSq * (320 - 175 * uSq)))
  const B = (uSq / 1024) * (256 + uSq * (-128 + uSq * (74 - 47 * uSq)))
  const deltaSigma = B * sinSigma * (cos2SigmaM + (B / 4) * (cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM) - (B / 6) * cos2SigmaM * (-3 + 4 * sinSigma * sinSigma) * (-3 + 4 * cos2SigmaM * cos2SigmaM)))
  const distance = b * A * (sigma - deltaSigma)
  const bearing = Math.atan2(cosU2 * Math.sin(lambda), cosU1 * sinU2 - sinU1 * cosU2 * Math.cos(lambda)) / rad
  return { distance, bearing: (bearing + 360) % 360 }
}

// City centres from south to north in Sweden, and one on the equator and one far south for the signs.
const ANCHORS: LatLon[] = [
  { lat: 55.605, lon: 13.0038 },
  { lat: 57.7089, lon: 11.9746 },
  { lat: 59.3293, lon: 18.0686 },
  { lat: 65.5848, lon: 22.1547 },
  { lat: 67.8558, lon: 20.2253 },
  { lat: 0, lon: 0 },
  { lat: -33.8688, lon: 151.2093 },
]

const ring = (radius: number, steps = 16): [number, number][] =>
  Array.from({ length: steps }, (_, i) => {
    const t = (i / steps) * 2 * Math.PI
    return [radius * Math.sin(t), radius * Math.cos(t)]
  })

const angleDiff = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180)

describe('lat/lon to local metres', () => {
  it('knows the length of a degree', () => {
    // textbook values for WGS 84
    expect(metresPerDegree(0).north).toBeCloseTo(110574.4, 0)
    expect(metresPerDegree(0).east).toBeCloseTo(111319.5, 0)
    expect(metresPerDegree(60).north).toBeCloseTo(111412.3, 0)
    expect(metresPerDegree(60).east).toBeCloseTo(55800.0, 0)
  })

  it('puts the anchor at [0, 0], east at +x and north at +y', () => {
    const anchor = ANCHORS[2]
    expect(geoToEnu(anchor, anchor)).toEqual([0, 0])
    const north = geoToEnu(anchor, { lat: anchor.lat + 0.001, lon: anchor.lon })
    expect(north[0]).toBe(0)
    expect(north[1]).toBeGreaterThan(100)
    const east = geoToEnu(anchor, { lat: anchor.lat, lon: anchor.lon + 0.001 })
    expect(east[1]).toBe(0)
    expect(east[0]).toBeGreaterThan(50)
    // south of the equator and east of Greenwich the signs are the same
    const s = geoToEnu(ANCHORS[6], { lat: ANCHORS[6].lat - 0.001, lon: ANCHORS[6].lon - 0.001 })
    expect(s[0]).toBeLessThan(0)
    expect(s[1]).toBeLessThan(0)
  })

  it('agrees with the geodesic far below a millimetre at 300 m, anywhere', () => {
    let worstDistance = 0
    let worstBearing = 0
    for (const anchor of ANCHORS) {
      for (const en of [...ring(300), ...ring(50)]) {
        const p = enuToGeo(anchor, en)
        const exact = vincenty(anchor, p)
        worstDistance = Math.max(worstDistance, Math.abs(exact.distance - Math.hypot(en[0], en[1])))
        worstBearing = Math.max(worstBearing, angleDiff(exact.bearing, bearingDeg(0, [0, 0], en)))
      }
    }
    expect(worstDistance).toBeLessThan(0.0001)
    // 0.005 degrees is 2.6 cm sideways at 300 m
    expect(worstBearing).toBeLessThan(0.005)
  })

  it('is still good to a few millimetres at 5 km', () => {
    let worst = 0
    for (const anchor of ANCHORS) {
      for (const en of ring(5000)) {
        const exact = vincenty(anchor, enuToGeo(anchor, en))
        worst = Math.max(worst, Math.abs(exact.distance - 5000))
      }
    }
    expect(worst).toBeLessThan(0.005)
  })

  it('goes there and back without loss', () => {
    for (const anchor of ANCHORS) {
      for (const en of [...ring(300), ...ring(3), [0, 0] as [number, number]]) {
        const back = geoToEnu(anchor, enuToGeo(anchor, en))
        expect(back[0]).toBeCloseTo(en[0], 7)
        expect(back[1]).toBeCloseTo(en[1], 7)
      }
      const p = { lat: anchor.lat + 0.0021, lon: anchor.lon - 0.0034 }
      const again = enuToGeo(anchor, geoToEnu(anchor, p))
      expect(again.lat).toBeCloseTo(p.lat, 10)
      expect(again.lon).toBeCloseTo(p.lon, 10)
    }
  })

  it('works across the date line', () => {
    const anchor = { lat: 65, lon: 179.999 }
    const en = geoToEnu(anchor, { lat: 65, lon: -179.999 })
    expect(en[0]).toBeGreaterThan(0)
    expect(en[0]).toBeLessThan(200)
    const back = enuToGeo(anchor, en)
    expect(back.lon).toBeCloseTo(-179.999, 8)
  })
})

describe('the map frame', () => {
  it('with north up, local is east and north', () => {
    expect(enuToLocal(0, [3, 4])).toEqual([3, 4])
    expect(localToEnu(0, [3, 4])).toEqual([3, 4])
  })

  it('north is northDeg clockwise from +y: with 90, north is along +x', () => {
    const north = enuToLocal(90, [0, 10])
    expect(north[0]).toBeCloseTo(10, 9)
    expect(north[1]).toBeCloseTo(0, 9)
    const east = enuToLocal(90, [10, 0])
    expect(east[0]).toBeCloseTo(0, 9)
    expect(east[1]).toBeCloseTo(-10, 9)
    // the same convention as houseNorthDeg in core/model: bearing of +y is -northDeg
    expect(bearingDeg(30, [0, 0], [0, 1])).toBeCloseTo(330, 9)
    expect(bearingDeg(30, [0, 0], [Math.sin(Math.PI / 6), Math.cos(Math.PI / 6)])).toBeCloseTo(0, 9)
    expect(bearingDeg(0, [1, 1], [2, 1])).toBeCloseTo(90, 9)
  })

  it('rotating there and back gives the same point', () => {
    for (const northDeg of [-170, -12.5, 0, 1.7, 45, 90, 213]) {
      const p = localToEnu(northDeg, enuToLocal(northDeg, [123.4, -56.7]))
      expect(p[0]).toBeCloseTo(123.4, 9)
      expect(p[1]).toBeCloseTo(-56.7, 9)
    }
  })

  it('geoToLocal and localToGeo use the frame, and need an anchor', () => {
    const frame = { anchor: ANCHORS[1], northDeg: 12 }
    const p = { lat: ANCHORS[1].lat + 0.001, lon: ANCHORS[1].lon + 0.002 }
    const local = geoToLocal(frame, p)
    expect(Math.hypot(local[0], local[1])).toBeCloseTo(vincenty(ANCHORS[1], p).distance, 3)
    expect(bearingDeg(12, [0, 0], local)).toBeCloseTo(vincenty(ANCHORS[1], p).bearing, 2)
    const back = localToGeo(frame, local)
    expect(back.lat).toBeCloseTo(p.lat, 10)
    expect(back.lon).toBeCloseTo(p.lon, 10)
    expect(() => geoToLocal({ anchor: null, northDeg: 0 }, p)).toThrow(/anchor/)
    expect(() => localToGeo({ anchor: null, northDeg: 0 }, [1, 2])).toThrow(/anchor/)
  })

  it('bounds around the anchor are a square of the asked radius', () => {
    const anchor = ANCHORS[2]
    const [south, west, north, east] = boundsAround(anchor, 150)
    expect(geoToEnu(anchor, { lat: south, lon: west })[0]).toBeCloseTo(-150, 6)
    expect(geoToEnu(anchor, { lat: south, lon: west })[1]).toBeCloseTo(-150, 6)
    expect(geoToEnu(anchor, { lat: north, lon: east })[0]).toBeCloseTo(150, 6)
    expect(geoToEnu(anchor, { lat: north, lon: east })[1]).toBeCloseTo(150, 6)
  })
})

describe('grid north', () => {
  it('is true north on the central meridian, east of it to the east and west of it to the west', () => {
    expect(gridConvergenceDeg({ lat: 60, lon: 15 })).toBeCloseTo(0, 12)
    expect(gridConvergenceDeg({ lat: 59.3293, lon: 18.0686 })).toBeGreaterThan(2.5)
    expect(gridConvergenceDeg({ lat: 57.7089, lon: 11.9746 })).toBeLessThan(-2.5)
    // (lon - 15) * sin(lat)
    expect(gridConvergenceDeg({ lat: 30, lon: 17 })).toBeCloseTo(1, 9)
    expect(gridConvergenceDeg({ lat: 30, lon: 11 }, 9)).toBeCloseTo(1, 9)
  })
})
