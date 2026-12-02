// The stair's open side: a U stair with an open well between its runs (the gift house) gets a
// string along each run's open edge and a pier where the winders turn, while a stair closed by walls
// and a mittvang (the example house) gets neither, so its drawing stays as it was.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { buildBuilding } from '../../../src/engine/buildBuilding'
import { stairOpenSide } from '../../../src/engine/Stair'
import type { HouseProject } from '../../../src/core/model'
import { APP, houseTest, readSample } from '../model/helpers'

const gift = () => JSON.parse(readFileSync(join(APP, 'src/samples/exempelhus/project.json'), 'utf8')) as HouseProject

function sideOf(p: HouseProject) {
  const b = buildBuilding(p, null, { warn: () => {} })
  const st = b.stairs[0]
  return { st, ...stairOpenSide(st, b.floors[st.from].level, b.floors[st.to].level) }
}

describe('the open side of a stair', () => {
  test('a stair between walls and a mittvang has no open side', () => {
    const r = sideOf(readSample('exempelhus'))
    expect(r.piers).toEqual([])
    expect(r.rest).toEqual([])
  })

  test('every step of the U stair has a nosing and a back edge, the winders too', () => {
    const r = sideOf(gift())
    expect(r.fronts.every(f => f >= 0)).toBe(true)
    expect(r.backs.every(b => b >= 0)).toBe(true)
  })

  houseTest('the U stair: a string along both runs and one pier where the winders turn', () => {
    const r = sideOf(gift())
    expect(r.piers).toHaveLength(1)
    const [pier] = r.piers
    // the pier spans the 28 cm between the runs
    expect(Math.hypot(pier.b[0] - pier.a[0], pier.b[1] - pier.a[1])).toBeCloseTo(0.28, 2)
    // four open edges on each run, rising with the nosings
    expect(r.rest).toHaveLength(8)
    for (const o of r.rest) {
      expect(Math.hypot(o.b[0] - o.a[0], o.b[1] - o.a[1])).toBeCloseTo(0.3, 2)
      expect(Math.abs(o.hb - o.ha)).toBeGreaterThan(0.15)
    }
    // the pier reaches just above the first nosing of the upper run
    const upperFirst = Math.min(...r.rest.filter(o => o.step >= 13).flatMap(o => [o.ha, o.hb]))
    expect(pier.top).toBeCloseTo(upperFirst + 0.05, 3)
  })
})
