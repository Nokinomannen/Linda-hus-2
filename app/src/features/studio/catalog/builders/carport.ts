// Carport: a flat, slightly sloping roof on six posts. The open front (+z) is where the car
// drives in. The fascia takes the item's paint colour.
import { col } from './common'
import type { Builder } from './parts'

export const carport: Builder = (p, s) => {
  const { w, d, h } = s
  const post = 0.12, fall = Math.min(0.2, d * 0.03)
  const paint = `paint:${col(s.colour, '#262626')}`
  const roofFront = h - 0.04, roofBack = h - 0.04 - fall
  const zs = [-d / 2 + post / 2 + 0.1, 0, d / 2 - post / 2 - 0.1]
  for (const sx of [-1, 1]) {
    const x = sx * (w / 2 - post / 2 - 0.05)
    for (const z of zs) {
      const top = roofBack - 0.2 + ((z + d / 2) / d) * fall
      p.box(paint, [x - post / 2, x + post / 2], [0.05, top], [z - post / 2, z + post / 2])
      p.box('iron', [x - post / 2 - 0.01, x + post / 2 + 0.01], [0, 0.05], [z - post / 2 - 0.01, z + post / 2 + 0.01])
    }
    // beam along each side, following the fall
    p.obox(paint, [0.07, 0.2, d - 0.1], [x, (roofFront + roofBack) / 2 - 0.1, 0], [-Math.atan2(fall, d), 0, 0])
  }
  // joists across, then the roof sheet and a fascia all round
  const n = Math.max(3, Math.round(d / 0.9))
  for (let i = 0; i <= n; i++) {
    const z = -d / 2 + 0.1 + ((d - 0.2) * i) / n
    const y = roofBack + ((z + d / 2) / d) * fall
    p.box('tryck', [-w / 2 + 0.03, w / 2 - 0.03], [y - 0.14, y - 0.01], [z - 0.022, z + 0.022])
  }
  p.obox('roofSheet', [w, 0.025, Math.hypot(d, fall)], [0, (roofFront + roofBack) / 2 + 0.005, 0], [-Math.atan2(fall, d), 0, 0])
  p.box(paint, [-w / 2, w / 2], [roofFront - 0.16, h], [d / 2 - 0.025, d / 2])
  p.box(paint, [-w / 2, w / 2], [roofBack - 0.16, roofBack + 0.04], [-d / 2, -d / 2 + 0.025])
}
