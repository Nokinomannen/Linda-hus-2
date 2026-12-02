// A dragged piece stays in its room (WP3): whatever the finger asks for, the footprint stays inside
// the room's outline, an L-shaped one too, and a push past a wall slides the piece along it.
import { describe, expect, it, test } from 'vitest'
import { buildBuilding } from '../../../src/engine/buildBuilding'
import type { P2 } from '../../../src/engine/building'
import { carveColumns, fitsIn, limitPose } from '../../../src/engine/dragLimit'
import { houseTest, readSample } from '../model/helpers'

// an L: 6 × 4 with the top right 3 × 2 cut out
const L: P2[] = [[0, 0], [6, 0], [6, 2], [3, 2], [3, 4], [0, 4]]
const size: [number, number] = [1.6, 0.8]

describe('limitPose', () => {
  test('a pose inside the room is left as it is', () => {
    expect(limitPose(L, size, 0, [1.5, 1], [1.5, 1])).toEqual({ at: [1.5, 1], pushed: 0 })
  })
  test.each([0, 30, 90, 135])('the footprint stays inside an L-shaped room whatever is asked (turned %i°)', rot => {
    const from: P2 = [1.5, 1]
    expect(fitsIn(L, size, from, rot)).toBe(true)
    for (let x = -3; x <= 9; x += 0.5) for (let y = -3; y <= 7; y += 0.5) {
      const r = limitPose(L, size, rot, [x, y], from)
      expect(fitsIn(L, size, r.at, rot), `${x},${y}`).toBe(true)
    }
  })
  test('pushed past a wall, it stops there and slides along it', () => {
    // up past the top wall of the left leg, and a little to the side
    const r = limitPose(L, size, 0, [1.2, 6], [1.5, 2])
    expect(r.at[1]).toBeCloseTo(4 - 0.4, 1)
    expect(r.at[0]).toBeCloseTo(1.2, 1)
    expect(r.pushed).toBeGreaterThan(2)
  })
  test('the inner corner of the L does not cut into the piece', () => {
    const r = limitPose(L, size, 0, [4, 3], [1.5, 1])
    expect(fitsIn(L, size, r.at, 0)).toBe(true)
  })
  houseTest('in the rooms of the gift house, the L-shaped hall upstairs included', () => {
    const b = buildBuilding(readSample('exempelhus'), undefined, { warn: () => {} })
    for (const [fi, name] of [[1, 'Hall uppe'], [0, 'Kök'], [0, 'Entréhall']] as const) {
      const poly = b.floors[fi].rooms.find(r => r.name === name)!.polygon!
      const c: P2 = [poly.reduce((a, p) => a + p[0], 0) / poly.length, poly.reduce((a, p) => a + p[1], 0) / poly.length]
      // a small piece where it fits near the middle
      const small: [number, number] = [0.5, 0.5]
      let from = c
      if (!fitsIn(poly, small, from, 0)) {
        outer: for (let r = 0.1; r < 3; r += 0.1) for (let k = 0; k < 24; k++) {
          const q: P2 = [c[0] + Math.cos(k / 24 * 2 * Math.PI) * r, c[1] + Math.sin(k / 24 * 2 * Math.PI) * r]
          if (fitsIn(poly, small, q, 0)) { from = q; break outer }
        }
      }
      expect(fitsIn(poly, small, from, 0), name).toBe(true)
      for (let a = 0; a < 360; a += 15) {
        const want: P2 = [from[0] + Math.cos(a * Math.PI / 180) * 6, from[1] + Math.sin(a * Math.PI / 180) * 6]
        expect(fitsIn(poly, small, limitPose(poly, small, 0, want, from).at, 0), `${name} ${a}°`).toBe(true)
      }
    }
  })
})

describe('carveColumns', () => {
  // a living room with a pilaster against its front wall (under an arch across the room)
  const room: P2[] = [[0.53, 0.53], [7.74, 0.53], [7.74, 4.86], [0.53, 4.86]]
  const pilaster = { at: [3.04, 0.74] as P2, size: [0.16, 0.42] as [number, number] }
  const carved = carveColumns(room, [pilaster])
  it('cuts the pilaster out of the outline as a notch', () => {
    expect(carved.length).toBe(8)
    expect(fitsIn(carved, [2, 0.95], [1.9, 1.006], 0)).toBe(true)
    expect(fitsIn(carved, [2, 0.95], [2.5, 1.006], 0)).toBe(false)
    // away from the wall the sofa passes the pilaster
    expect(fitsIn(carved, [2, 0.95], [3.04, 1.5], 0)).toBe(true)
  })
  it('never lets a sofa dragged along the wall through the pilaster: it slides round its face', () => {
    const r = limitPose(carved, [2, 0.95], 0, [2.6, 1.006], [1.6, 1.006])
    expect(fitsIn(carved, [2, 0.95], r.at, 0)).toBe(true)
    // past the pilaster's line it stands clear of its face (0.95), not through it
    if (r.at[0] + 1 > 2.965) expect(r.at[1] - 0.475).toBeGreaterThanOrEqual(0.945)
  })
  it('leaves a free-standing or outside column alone', () => {
    expect(carveColumns(room, [{ at: [4, 2.5], size: [0.3, 0.3] }])).toEqual(room)
    expect(carveColumns(room, [{ at: [9, 2.5], size: [0.3, 0.3] }])).toEqual(room)
  })
})
