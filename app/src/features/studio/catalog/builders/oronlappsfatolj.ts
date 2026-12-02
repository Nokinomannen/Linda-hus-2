// Öronlappsfåtölj: a wingback armchair. A simple procedural stand-in; the organic shape is a
// candidate for a glTF model later (see the item's origin in the catalogue).
import { col } from './common'
import type { Builder } from './parts'

export const oronlappsfatolj: Builder = (p, s) => {
  const { w, d, h } = s
  const f = `fab:${col(s.colour, '#7f8b84')}`
  const legH = 0.17, seatH = Math.min(0.45, h * 0.45), arm = Math.min(0.12, w * 0.15)
  const armH = seatH + 0.2, backD = Math.min(0.16, d * 0.2), z0 = -d / 2
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.cyl('oak', [sx * (w / 2 - 0.07), legH / 2, sz * (d / 2 - 0.07)], 0.02, legH, 'y', 0.012, 10)
  p.rbox(f, [-w / 2 + 0.01, w / 2 - 0.01], [legH, seatH - 0.12], [z0 + 0.02, d / 2 - 0.02], 0.03)
  p.rbox(f, [-w / 2 + arm, w / 2 - arm], [seatH - 0.13, seatH], [z0 + backD, d / 2], 0.05, 3)
  // arms, then the tall back leaning a little, and the wings that give the chair its name
  for (const sx of [-1, 1]) p.rbox(f, sx < 0 ? [-w / 2, -w / 2 + arm] : [w / 2 - arm, w / 2], [legH, armH], [z0 + 0.04, d / 2 - 0.04], 0.05, 3)
  p.obox(f, [w - 2 * arm + 0.04, h - seatH + 0.08, backD], [0, seatH + (h - seatH) / 2 - 0.05, z0 + backD / 2 + 0.035], [-0.1, 0, 0], 0.06, 3)
  const wingH = h - armH - 0.04
  for (const sx of [-1, 1]) {
    p.obox(f, [arm * 0.8, wingH, Math.min(0.3, d * 0.34)], [sx * (w / 2 - arm * 0.45), armH + wingH / 2 - 0.02, z0 + 0.04 + Math.min(0.3, d * 0.34) / 2], [-0.1, sx * 0.12, 0], 0.045, 3)
  }
  p.obox(`fab:${col(s.accent, '#c7a46b')}`, [0.38, 0.3, 0.12], [0, seatH + 0.15, z0 + backD + 0.09], [-0.25, 0, 0], 0.05, 3)
}
