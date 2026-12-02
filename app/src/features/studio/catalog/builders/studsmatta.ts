// Studsmatta: a round trampoline, its bed at the item's height, with a padded edge in the item's colour.
import { col } from './common'
import { stick, type Builder } from './parts'

export const studsmatta: Builder = (p, s) => {
  const { w, d, h } = s
  const r = Math.min(w, d) / 2, tube = 0.022
  const frameR = r - tube, y = h - tube
  p.torus('steel', [0, y, 0], frameR, tube, 'y')
  // W-shaped legs: three pairs
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.3, spread = 0.32
    const a0 = a - spread, a1 = a + spread
    const top0: [number, number, number] = [Math.cos(a0) * frameR, y, Math.sin(a0) * frameR]
    const top1: [number, number, number] = [Math.cos(a1) * frameR, y, Math.sin(a1) * frameR]
    const foot0: [number, number, number] = [Math.cos(a0) * frameR, tube, Math.sin(a0) * frameR]
    const foot1: [number, number, number] = [Math.cos(a1) * frameR, tube, Math.sin(a1) * frameR]
    stick(p, 'steel', top0, foot0, tube * 0.8)
    stick(p, 'steel', top1, foot1, tube * 0.8)
    stick(p, 'steel', foot0, foot1, tube * 0.8)
  }
  const pad = Math.min(0.32, r * 0.2)
  p.cyl('rubber', [0, h - 0.012, 0], frameR - pad, 0.008, 'y', frameR - pad, 40)
  p.ring(`fab:${col(s.colour, '#3e5a6e')}`, [0, h + 0.002, 0], frameR - pad, r)
  p.cast = true
}
