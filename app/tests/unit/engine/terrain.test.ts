// Terrain: level pads, retaining walls and spot heights become one height field; a site without
// pads or walls keeps its flat ground.
import { describe, expect, test } from 'vitest'
import { terrainField, type TerrainInput } from '../../../src/core/geometry/terrain'
import { validateProject, type HouseProject } from '../../../src/core/model'
import { sceneTerrain, siteScene } from '../../../src/engine/siteScene'
import { buildBuilding } from '../../../src/engine/buildBuilding'
import { readSample } from '../model/helpers'

const prov = { source: { kind: 'default' as const, rule: 'site.terrain.height' }, status: 'assumed' as const, confidence: 0.4 }

/** A terrace at 0 over a wall 3 m high down to a street pad, and a spot up the hill behind. */
const slope: TerrainInput = {
  pads: [
    { polygon: [[0, 0], [20, 0], [20, 10], [0, 10]], z: 0 },
    { polygon: [[0, -8], [20, -8], [20, -3], [0, -3]], z: -3 },
  ],
  // walking along +x the high side (the terrace, +y) is on the left
  walls: [{ path: [[0, 0], [20, 0]], top: 0, bottom: -3 }],
  spots: [{ at: [10, 30], z: 4 }],
  contours: [],
}

describe('terrain field', () => {
  const f = terrainField(slope)
  test('a pad is level', () => {
    expect(f.heightAt([5, 5])).toBe(0)
    expect(f.heightAt([15, -5])).toBe(-3)
    expect(f.padAt([15, -5])).toBe(1)
    expect(f.padAt([15, 20])).toBe(-1)
  })
  test('a retaining wall is a step: its top on the high side, its foot on the low side', () => {
    expect(f.heightAt([10, -0.35])).toBeCloseTo(-3, 6)
    expect(f.heightAt([10, -1.5])).toBeGreaterThan(-3.01)
    expect(f.heightAt([10, -1.5])).toBeLessThan(-2.5)
  })
  test('between a pad and a spot the ground rises', () => {
    const a = f.heightAt([10, 14]), b = f.heightAt([10, 22]), c = f.heightAt([10, 30])
    expect(c).toBe(4)
    expect(a).toBeGreaterThan(0)
    expect(b).toBeGreaterThan(a)
    expect(b).toBeLessThan(4)
    expect(f.min).toBe(-3)
    expect(f.max).toBe(4)
  })
})

describe('terrain in the site and the scene', () => {
  test('a terrain of spots and contours alone is not drawn: the sample keeps its flat ground', () => {
    const p = readSample('exempelhus')
    expect(p.model!.site!.terrain!.spots.length).toBeGreaterThan(0)
    expect(sceneTerrain(p.model!.site!)).toBeNull()
    expect('terrain' in buildBuilding(p, undefined, { warn: () => {} }).site!).toBe(false)
  })

  test('pads and walls are drawn, in heights above the house zero', () => {
    const p = JSON.parse(JSON.stringify(readSample('exempelhus'))) as HouseProject
    const site = p.model!.site!
    const zero = site.terrain!.datum!.houseZero
    site.terrain!.pads = [{ id: 'pad1', prov, polygon: [[-5, -5], [5, -5], [5, 5], [-5, 5]], z: zero + 0.2, surface: 'paved' }]
    site.terrain!.retainingWalls = [{ id: 'rw1', prov, path: [[-5, -5], [5, -5]], topZ: zero + 0.2, bottomZ: zero - 1, thickness: 0.25 }]
    expect(validateProject(p).errors).toEqual([])
    const t = siteScene(site).terrain!
    expect(t.pads[0]).toMatchObject({ z: expect.closeTo(0.2, 6), surface: 'paved' })
    expect(t.walls[0]).toMatchObject({ top: expect.closeTo(0.2, 6), bottom: expect.closeTo(-1, 6), thickness: 0.25, parapet: 0 })
    // the spots come along, so they shape the slope round the pads
    expect(t.spots).toHaveLength(site.terrain!.spots.length)
  })

  test('a coping along a wall\'s top comes through with its defaults', () => {
    const p = JSON.parse(JSON.stringify(readSample('exempelhus'))) as HouseProject
    const site = p.model!.site!
    const zero = site.terrain!.datum!.houseZero
    site.terrain!.retainingWalls = [
      { id: 'rw1', prov, path: [[-5, -5], [5, -5]], topZ: zero, bottomZ: zero - 1, parapet: 2.3, coping: { color: '#a65a3c' } },
      { id: 'rw2', prov, path: [[-5, 5], [5, 5]], topZ: zero, bottomZ: zero - 1 },
    ]
    expect(validateProject(p).errors).toEqual([])
    const t = siteScene(site).terrain!
    expect(t.walls[0].coping).toEqual({ height: 0.1, overhang: 0.05, color: '#a65a3c' })
    expect(t.walls[1].coping).toBeNull()
    site.terrain!.retainingWalls[0].coping = { height: 'tall' } as never
    expect(validateProject(p).errors.length).toBeGreaterThan(0)
  })

  test('the validator flags a retaining wall whose foot is above its top', () => {
    const p = JSON.parse(JSON.stringify(readSample('exempelhus'))) as HouseProject
    p.model!.site!.terrain!.retainingWalls = [{ id: 'rw1', prov, path: [[0, 0], [1, 0]], topZ: 1, bottomZ: 2 }]
    expect(validateProject(p).findings.map(f => f.code)).toContain('terrain_invalid')
  })
})
