// Rullgardin: a roller blind drawn a little more than half way down. The item's height is the
// window it covers; the origin is at the bottom of that height, the back towards the wall.
import { col } from './common'
import type { Builder } from './parts'

export const rullgardin: Builder = (p, s) => {
  const { w, d, h } = s
  const r = Math.min(0.022, d / 2)
  const top = h - r
  p.cyl('whiteLacq', [0, top, 0], r, w, 'x', r, 14)
  for (const sx of [-1, 1]) p.box('whiteLacq', [sx * (w / 2) - 0.004, sx * (w / 2) + 0.004], [top - r - 0.004, h], [-d / 2, r])
  const bottom = h * 0.42
  p.cast = false
  p.box(`drape:${col(s.colour, '#ece7dc')}`, [-w / 2 + 0.012, w / 2 - 0.012], [bottom, top], [r - 0.004, r - 0.001])
  p.box('alu', [-w / 2 + 0.012, w / 2 - 0.012], [bottom - 0.02, bottom], [r - 0.008, r + 0.004])
  // pull cord with a small knob
  p.cyl('whiteLacq', [0, bottom - 0.08, r], 0.0015, 0.12, 'y', 0.0015, 5)
  p.sphere('whiteLacq', [0, bottom - 0.145, r], 0.009)
}
