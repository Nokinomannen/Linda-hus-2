import { describe, expect, test } from 'vitest'
import {
  ceilingHeightAt, houseNorthDeg, houseToSite, isUnderSlope, ridgeHeight, ridgeLine, roofCeilingZ, roofPlanes, roofSurfaceZ, siteToHouse,
  type P2, type Provenance, type RoofBody,
} from '../../../src/core/model'
import { tinyProject } from './helpers'

const prov: Provenance = { source: { kind: 'user' }, status: 'user', confidence: 1 }
const body = (over: Partial<RoofBody> = {}): RoofBody => ({
  id: 'roof', prov, role: 'main', shape: 'gable', outline: [[0, 0], [10, 0], [10, 8], [0, 8]], ridgeDeg: 0, pitchDeg: 45, eaveHeight: 3,
  overhang: { eave: 0.4, gable: 0.3 }, thickness: 0.5, cutouts: [], ...over,
})
const level = { elevation: 3, ceilingHeight: 2.5 }

describe('roof bodies', () => {
  test('gable: two planes, ridge along the middle', () => {
    const b = body()
    expect(roofPlanes(b)).toHaveLength(2)
    expect(ridgeHeight(b)).toBeCloseTo(7, 9) // 3 + 4 m run at 45 degrees
    expect(ridgeLine(b)).toEqual([[0, 4], [10, 4]])
    expect(roofSurfaceZ(b, [5, 0])).toBeCloseTo(3, 9)
    expect(roofSurfaceZ(b, [5, 1])).toBeCloseTo(4, 9)
    expect(roofSurfaceZ(b, [5, 7])).toBeCloseTo(4, 9)
    expect(roofSurfaceZ(b, [0, 4])).toBeCloseTo(7, 9) // gable ends are vertical
  })

  test('gable with the ridge along y', () => {
    const b = body({ ridgeDeg: 90 })
    expect(ridgeHeight(b)).toBeCloseTo(8, 9) // 5 m run
    const [p, q] = ridgeLine(b)!
    expect([p[0], q[0]].map(v => +v.toFixed(9))).toEqual([5, 5])
    expect(roofSurfaceZ(b, [1, 4])).toBeCloseTo(4, 9)
  })

  test('hip: four planes, a shorter ridge, lower corners', () => {
    const b = body({ shape: 'hip', pitchDeg: 30 })
    expect(roofPlanes(b)).toHaveLength(4)
    expect(roofSurfaceZ(b, [0, 4])).toBeCloseTo(3, 9)
    expect(roofSurfaceZ(b, [5, 4])).toBeCloseTo(3 + 4 * Math.tan(Math.PI / 6), 9)
    expect(ridgeLine(b)).toEqual([[4, 4], [6, 4]])
  })

  test('shed: one plane rising from the low side', () => {
    const right = body({ shape: 'shed', pitchDeg: 10, lowSide: 'right' }) // right of +x is -y
    expect(roofSurfaceZ(right, [5, 0])).toBeCloseTo(3, 9)
    expect(roofSurfaceZ(right, [5, 8])).toBeCloseTo(3 + 8 * Math.tan((10 * Math.PI) / 180), 9)
    expect(ridgeLine(right)).toEqual([[0, 8], [10, 8]])
    const left = body({ shape: 'shed', pitchDeg: 10, lowSide: 'left' })
    expect(roofSurfaceZ(left, [5, 8])).toBeCloseTo(3, 9)
    expect(ridgeHeight(left)).toBeCloseTo(ridgeHeight(right), 9)
  })

  test('flat: one level plane, no ridge', () => {
    const b = body({ shape: 'flat', pitchDeg: 0 })
    expect(roofSurfaceZ(b, [3, 3])).toBe(3)
    expect(ridgeLine(b)).toBeNull()
    expect(ridgeHeight(b)).toBe(3)
  })

  test('mansard: steep to the break, then flatter', () => {
    const b = body({ shape: 'mansard', pitchDeg: 60, breakHeight: 5, upperPitchDeg: 20 })
    expect(roofPlanes(b)).toHaveLength(4)
    const run = 2 / Math.tan(Math.PI / 3) // metres in from the eave where the pitch breaks
    expect(roofSurfaceZ(b, [5, run])).toBeCloseTo(5, 9)
    expect(roofSurfaceZ(b, [5, run / 2])).toBeCloseTo(4, 9)
    expect(roofSurfaceZ(b, [5, 4])).toBeCloseTo(5 + (4 - run) * Math.tan((20 * Math.PI) / 180), 9)
    expect(ridgeHeight(b)).toBeCloseTo(roofSurfaceZ(b, [5, 4]), 9)
  })
})

describe('sloped ceilings are derived from the roof', () => {
  const house = { roofBodies: [body({ ceilingCapZ: 5.4 })] }

  test('under the slope the ceiling follows the roof, minus its thickness', () => {
    // 1 m in from the eave: roof at 4.0, inside at 3.5, the floor is at 3.0
    expect(ceilingHeightAt(house, level, [5, 1])).toBeCloseTo(0.5, 9)
    expect(ceilingHeightAt(house, level, [5, 2])).toBeCloseTo(1.5, 9)
    expect(isUnderSlope(house, level, [5, 2])).toBe(true)
  })

  test('the flat part is capped by the collar ties and by the level itself', () => {
    expect(roofCeilingZ(house, [5, 4])).toBe(5.4)
    expect(ceilingHeightAt(house, level, [5, 4])).toBeCloseTo(2.4, 9) // 5.4 - 3.0, lower than the level's 2.5
    expect(ceilingHeightAt({ roofBodies: [body()] }, level, [5, 4])).toBe(2.5)
    expect(isUnderSlope({ roofBodies: [body()] }, level, [5, 4])).toBe(false)
  })

  test('a storey well below the roof keeps its flat ceiling', () => {
    expect(ceilingHeightAt(house, { elevation: 0.2, ceilingHeight: 2.5 }, [5, 0.5])).toBe(2.5)
  })

  test('no roof body, or outside it, or in a cut-out: the flat ceiling', () => {
    expect(ceilingHeightAt({ roofBodies: [] }, level, [5, 1])).toBe(2.5)
    expect(roofCeilingZ(house, [50, 1])).toBeNull()
    const cut: P2[] = [[0, 0], [2, 0], [2, 4], [0, 4]]
    expect(roofCeilingZ({ roofBodies: [body({ cutouts: [cut] })] }, [1, 1])).toBeNull()
  })

  test('a dormer lifts the ceiling inside its outline', () => {
    const dormer = body({ id: 'dormer', role: 'dormer', shape: 'shed', lowSide: 'right', pitchDeg: 15, eaveHeight: 6, outline: [[3, 0], [7, 0], [7, 4], [3, 4]] })
    const withDormer = { roofBodies: [body({ ceilingCapZ: 5.4 }), dormer] }
    expect(ceilingHeightAt(withDormer, level, [5, 1])).toBe(2.5) // full height where the slope would give 0.5
    expect(ceilingHeightAt(withDormer, level, [1, 1])).toBeCloseTo(0.5, 9) // beside the dormer
  })
})

describe('frames', () => {
  test('houseToSite and siteToHouse are each other\'s inverse', () => {
    const placement = { position: [8, 7] as P2, rotationDeg: 30 }
    const p: P2 = [3, 2]
    const s = houseToSite(placement, p)
    expect(s[0]).toBeCloseTo(8 + 3 * Math.cos(Math.PI / 6) - 2 * Math.sin(Math.PI / 6), 9)
    expect(s[1]).toBeCloseTo(7 + 3 * Math.sin(Math.PI / 6) + 2 * Math.cos(Math.PI / 6), 9)
    const back = siteToHouse(placement, s)
    expect(back[0]).toBeCloseTo(3, 9)
    expect(back[1]).toBeCloseTo(2, 9)
    expect(houseToSite({ position: [8, 7], rotationDeg: 0 }, [0, 0])).toEqual([8, 7])
  })

  test('north comes from the site when there is one, else from the house frame', () => {
    const { project } = tinyProject()
    const model = project.model!
    expect(houseNorthDeg(model)).toBeNull()
    model.house.frame.northDeg = 20
    expect(houseNorthDeg(model)).toBe(20)
    const site = { frame: { northDeg: 13 }, placement: { rotationDeg: 10 } }
    expect(houseNorthDeg({ house: model.house, site: site as never })).toBe(23)
  })
})
