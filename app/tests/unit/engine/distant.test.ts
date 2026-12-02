// The far view: hills, distant water and islands in the site, as the scene draws them. A site
// without it is drawn as before.
import { describe, expect, test } from 'vitest'
import { validateProject, type HouseProject } from '../../../src/core/model'
import { sceneDistant, siteScene } from '../../../src/engine/siteScene'
import { buildBuilding } from '../../../src/engine/buildBuilding'
import { readSample } from '../model/helpers'

const prov = { source: { kind: 'default' as const, rule: 'site.distant' }, status: 'assumed' as const, confidence: 0.4 }

function withDistant() {
  const p = JSON.parse(JSON.stringify(readSample('exempelhus'))) as HouseProject
  const site = p.model!.site!
  const zero = site.terrain!.datum!.houseZero
  site.distant = {
    id: 'far', prov,
    hills: [{ bearingDeg: 180, distance: 9000, z: zero + 200 }, { bearingDeg: 0, distance: 3000, z: zero + 150, wooded: 0.2, houses: 0.5 }],
    peaks: [{ bearingDeg: 220, distance: 40000, z: zero + 1500, radius: 9000 }],
    water: { outline: [[-3000, -500], [3000, -500], [3000, -6000], [-3000, -6000]], z: zero - 10 },
    islands: [{ id: 'i1', outline: [[0, -3000], [200, -3000], [200, -3200]], top: zero + 20 }],
  }
  return { p, site, zero }
}

describe('far view', () => {
  test('the samples have none, and their scenes are unchanged', () => {
    for (const id of ['exempelhus', 'enplansvilla'] as const) {
      const p = readSample(id)
      if (!p.model!.site) continue
      expect(sceneDistant(p.model!.site)).toBeNull()
      expect('distant' in buildBuilding(p, undefined, { warn: () => {} }).site!).toBe(false)
    }
  })

  test('heights become relative to the house zero, hills are sorted by bearing, defaults filled in', () => {
    const { p, site } = withDistant()
    expect(validateProject(p).findings.filter(f => f.code === 'distant_invalid')).toEqual([])
    const d = siteScene(site).distant!
    expect(d.hills.map(h => h.bearingDeg)).toEqual([0, 180])
    expect(d.hills[0]).toMatchObject({ z: expect.closeTo(150, 6), wooded: 0.2, houses: 0.5 })
    expect(d.hills[1]).toMatchObject({ wooded: 0.7, houses: 0 })
    expect(d.water!.z).toBeCloseTo(-10, 6)
    expect(d.islands[0].top).toBeCloseTo(20, 6)
    expect(d.peaks[0].z).toBeCloseTo(1500, 6)
    expect(d.visibility).toBe(30000)
  })

  test('the validator checks its shape and flags a hill without distance', () => {
    const { p, site } = withDistant()
    site.distant!.hills[0].distance = 0
    expect(validateProject(p).findings.map(f => f.code)).toContain('distant_invalid')
    ;(site.distant as unknown as { hills: unknown }).hills = 'none'
    expect(validateProject(p).ok).toBe(false)
  })

  test('with its own water, the terrain gets a lake bed near the site', () => {
    const { p, site, zero } = withDistant()
    site.terrain!.pads = [{ id: 'pad1', prov, polygon: [[-5, -5], [5, -5], [5, 5], [-5, 5]], z: zero }]
    const t = siteScene(site).terrain!
    const bed = t.spots.slice(site.terrain!.spots.length)
    expect(bed.length).toBeGreaterThan(10)
    expect(bed.every(s => s.at[1] < -500 && Math.abs(s.z - -13) < 1e-6)).toBe(true)
    void p
  })
})
