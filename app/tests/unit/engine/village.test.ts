// A whole village round the site: a height model under the terrain, buildings with roofs over any
// footprint, piers, boats and trees in bulk. A site without them is drawn as before.
import { describe, expect, test } from 'vitest'
import * as THREE from 'three'
import { terrainField, gridHeight, type TerrainInput } from '../../../src/core/geometry/terrain'
import { validateProject, type HouseProject } from '../../../src/core/model'
import { siteScene, sceneTerrain } from '../../../src/engine/siteScene'
import { Buf, building, clipHalf, mainAxis, tintGround } from '../../../src/engine/village'
import { readSample } from '../model/helpers'

const prov = { source: { kind: 'default' as const, rule: 'site.terrain.height' }, status: 'assumed' as const, confidence: 0.4 }

/** A plane rising 0.1 m a metre towards +y, sampled every 10 m over 200 x 200 m. */
const grid = (() => {
  const nx = 21, ny = 21, z: number[] = []
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) z.push(-100 * 0.1 + j * 10 * 0.1)
  return { origin: [-100, -100] as [number, number], step: 10, nx, ny, z }
})()

describe('height grid under the terrain', () => {
  test('bilinear between its samples, held at its edge', () => {
    expect(gridHeight(grid, [0, 0])).toBeCloseTo(0, 6)
    expect(gridHeight(grid, [3, 25])).toBeCloseTo(2.5, 6)
    expect(gridHeight(grid, [0, 500])).toBeCloseTo(10, 6)
  })
  test('pads and spots correct it near them; far away the ground is the grid', () => {
    const t: TerrainInput = { pads: [{ polygon: [[-5, -5], [5, -5], [5, 5], [-5, 5]], z: 3 }], walls: [], spots: [], contours: [], grid }
    const f = terrainField(t)
    expect(f.heightAt([0, 0])).toBe(3)
    // 70 m away: outside the correction's reach
    expect(f.heightAt([70, 70])).toBeCloseTo(7, 6)
    // the drawn surface covers the whole grid
    const xs = f.mesh.points.map(p => p[0])
    expect(Math.min(...xs)).toBe(-100)
    expect(Math.max(...xs)).toBe(100)
    expect(f.mesh.triangles.length).toBeGreaterThan(2 * 20 * 20 * 0.5)
  })
  test('without a grid the field is unchanged', () => {
    const t: TerrainInput = { pads: [{ polygon: [[-5, -5], [5, -5], [5, 5], [-5, 5]], z: 3 }], walls: [], spots: [{ at: [40, 0], z: -2 }], contours: [] }
    const f = terrainField(t)
    expect(f.heightAt([0, 0])).toBe(3)
    expect(f.heightAt([40, 0])).toBeCloseTo(-2, 6)
  })
})

describe('village buildings', () => {
  const rect: [number, number][] = [[0, 0], [12, 0], [12, 6], [0, 6]]
  const top = (b: Buf) => Math.max(...b.pos.filter((_, i) => i % 3 === 1))
  test('the main axis is the long side', () => {
    expect(mainAxis(rect) % Math.PI).toBeCloseTo(0, 6)
    expect(Math.abs(Math.cos(mainAxis([[0, 0], [3, 0], [3, 10], [0, 10]])))).toBeLessThan(1e-6)
  })
  for (const shape of ['gable', 'hip', 'flat', 'round'] as const) {
    test(`${shape} roof: the ridge at the building's height, walls up to the roof`, () => {
      const walls = new Buf(), roofs = new Buf()
      building(walls, roofs, rect, 2, 9, { shape }, new THREE.Color('#e0c090'), new THREE.Color('#b5643e'))
      expect(walls.count).toBeGreaterThan(0)
      expect(roofs.count).toBeGreaterThan(0)
      // three.js y is the height; the roof's top is the base plus the height (flat: plus its low edge)
      expect(top(roofs)).toBeCloseTo(shape === 'flat' ? 2 + 9 + 0.25 : 2 + 9, 1)
      expect(top(walls)).toBeLessThanOrEqual(2 + 9)
      // uvs for the facade texture, one pair per vertex
      expect(walls.uv.length).toBe(walls.count * 2)
    })
  }
  test('an L-shaped footprint gets a closed roof over all of it', () => {
    const roofs = new Buf()
    building(new Buf(), roofs, [[0, 0], [10, 0], [10, 4], [4, 4], [4, 10], [0, 10]], 0, 7, { shape: 'hip', overhang: 0 }, new THREE.Color(), new THREE.Color())
    // plan area of the roof triangles: the footprint's 64 m2
    let area = 0
    for (let i = 0; i < roofs.pos.length; i += 9) {
      const ax = roofs.pos[i], az = roofs.pos[i + 2], bx = roofs.pos[i + 3], bz = roofs.pos[i + 5], cx = roofs.pos[i + 6], cz = roofs.pos[i + 8]
      area += Math.abs((bx - ax) * (cz - az) - (bz - az) * (cx - ax)) / 2
    }
    expect(area).toBeCloseTo(64, 0)
  })
  test('clipping by a half-plane', () => {
    expect(clipHalf([[0, 0], [4, 0], [4, 4], [0, 4]], 1, 0, -1).every(p => p[0] >= 1)).toBe(true)
  })
  test('the ground takes the colour of its land use', () => {
    const g = new THREE.PlaneGeometry(10, 10, 2, 2).rotateX(-Math.PI / 2)
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(g.attributes.position.count * 3).fill(1), 3))
    tintGround(g, [{ kind: 'beach', polygon: [[-10, -10], [10, -10], [10, 10], [-10, 10]] }])
    expect(g.attributes.color.getX(0)).toBeGreaterThan(1)
  })
})

describe('a site with a village', () => {
  function withVillage() {
    const p = JSON.parse(JSON.stringify(readSample('exempelhus'))) as HouseProject
    const site = p.model!.site!
    site.terrain!.grid = { ...grid, origin: [site.placement.position[0] - 100, site.placement.position[1] - 100], prov }
    site.settlement = {
      id: 'village', prov,
      buildings: [{ polygon: [[60, 60], [70, 60], [70, 68], [60, 68]], height: 8, roof: 'hip', heightFrom: 'assumed' }],
      areas: [{ kind: 'wood', polygon: [[80, 80], [120, 80], [120, 120]] }],
      piers: [{ kind: 'pier', centreline: [[-50, -50], [-50, -80]], width: 2.5 }],
      boats: [{ at: [-46, -60], headingDeg: 0, length: 8, kind: 'sail' }],
      cranes: [{ at: [-40, -40], headingDeg: 90, span: 7, length: 6, height: 9 }],
      lamps: [{ at: [10, -20] }],
      trees: [{ at: [15, -20], height: 10, form: 'pine' }],
    }
    return p
  }
  test('validates, and the scene carries it', () => {
    const p = withVillage()
    expect(validateProject(p).findings.filter(f => f.severity === "error")).toEqual([])
    const s = siteScene(p.model!.site!)
    expect(s.village?.settlement.buildings.length).toBe(1)
    expect(s.terrain?.grid?.nx).toBe(21)
    expect(sceneTerrain(p.model!.site!)?.grid).toBeTruthy()
  })
  test('a wrongly sized grid is reported', () => {
    const p = withVillage()
    p.model!.site!.terrain!.grid!.z.pop()
    expect(validateProject(p).findings.some(f => f.code === 'terrain_invalid')).toBe(true)
  })
  test('the samples have no village and draw as before', () => {
    for (const id of ['exempelhus', 'enplansvilla'] as const) {
      const s = siteScene(readSample(id).model!.site!)
      expect(s.village).toBeUndefined()
      expect(s.terrain?.grid).toBeUndefined()
    }
  })
})
