// The selection bar over the picture (engine/Camera.tsx placeBar) never covers the buttons on the
// picture: Ångra and Gör om at the top left, Återställ vyn and the compass at the top right.
import { describe, expect, it } from 'vitest'
import { placeBar, type Rect } from '../../../src/engine/Camera'

// a laptop picture, 1332 x 590, with the buttons where the studio puts them
const pic = { w: 1332, h: 590 }
const clear: Rect[] = [{ l: 10, t: 10, r: 213, b: 58 }, { l: 1153, t: 10, r: 1322, b: 54 }]
const bar = { w: 360, h: 54 }
const boxOf = (p: { ax: number; ay: number; below: boolean }): Rect => ({ l: p.ax - bar.w / 2, r: p.ax + bar.w / 2, t: p.below ? p.ay + 16 : p.ay - 16 - bar.h, b: p.below ? p.ay + 16 + bar.h : p.ay - 16 })
const overlaps = (a: Rect, c: Rect) => a.l < c.r && a.r > c.l && a.t < c.b && a.b > c.t

describe('placeBar', () => {
  it('leaves the bar where it was when nothing is in the way', () => {
    expect(placeBar({ x: 600, y: 300 }, bar, pic, clear)).toEqual({ ax: 600, ay: 300, below: false })
    expect(placeBar({ x: 600, y: 40 }, bar, pic, clear)).toEqual({ ax: 600, ay: 40, below: true })
  })

  it('never covers the buttons, wherever the selected thing is', () => {
    let moved = 0
    for (let x = 0; x <= pic.w; x += 12) for (let y = 0; y <= pic.h; y += 6) {
      const p = placeBar({ x, y }, bar, pic, clear)
      const b = boxOf(p)
      for (const c of clear) expect(overlaps(b, c), `${x},${y}`).toBe(false)
      expect(b.l).toBeGreaterThanOrEqual(0)
      expect(b.r).toBeLessThanOrEqual(pic.w)
      if (p.ax !== Math.min(Math.max(x, bar.w / 2 + 6), pic.w - bar.w / 2 - 6) || p.ay !== Math.min(Math.max(y, 8), pic.h - 8)) moved++
    }
    expect(moved).toBeGreaterThan(0)
  })

  it('prefers the other side of the thing, then a step sideways', () => {
    // a thing 100 px down at the top left: above it the bar would cover Ångra, below it is free
    expect(placeBar({ x: 150, y: 100 }, bar, pic, clear)).toEqual({ ax: 186, ay: 100, below: true })
    // close under Återställ vyn: the bar moves left of it rather than down
    const p = placeBar({ x: 1200, y: 40 }, bar, pic, clear)
    expect(p.below).toBe(true)
    expect(overlaps(boxOf(p), clear[1])).toBe(false)
  })
})
