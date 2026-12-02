// wallPieces with a top below a window's sill (the cutaway of the house build): nothing stands
// above the top, the sill under the window included.
import { describe, expect, test } from 'vitest'
import { wallPieces, type EOpening, type EWall } from '../../../src/engine/building'

const w: EWall = { id: 'w', floor: 'F', a: [0, 0], b: [5, 0], thickness: 0.3, kind: 'yttervägg' }
const win: EOpening = { id: 'o', floor: 'F', wallId: 'w', kind: 'fönster', at: [2.5, 0], width: 1.2, sill: 1.07, head: 2.2 }
const door: EOpening = { id: 'd', floor: 'F', wallId: 'w', kind: 'dörr', at: [4.2, 0], width: 0.9, sill: 0, head: 2.1 }

describe('wallPieces', () => {
  test('with the top below the sill no piece rises above the top', () => {
    const top = 0.15 + 1.0
    const ps = wallPieces(w, [win, door], 0.15, top)
    expect(ps.length).toBeGreaterThan(0)
    for (const p of ps) expect(p.y1).toBeLessThanOrEqual(top + 1e-9)
    // the sill is still there, cut with the wall
    expect(ps.some(p => p.part === 'sill' && Math.abs(p.y1 - top) < 1e-9)).toBe(true)
    // no lintel over the window or the door
    expect(ps.some(p => p.part === 'lintel')).toBe(false)
  })
  test('with the top above the sill nothing changes', () => {
    const ps = wallPieces(w, [win], 0, 2.6)
    expect(ps.find(p => p.part === 'sill')!.y1).toBeCloseTo(1.07, 9)
    expect(ps.find(p => p.part === 'lintel')!.y0).toBeCloseTo(2.2, 9)
  })
})
