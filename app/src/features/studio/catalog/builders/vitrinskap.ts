// Vitrinskåp: a display cabinet with solid doors below and glass doors above.
import { frameXY } from './common'
import type { Builder } from './parts'

export const vitrinskap: Builder = (p, s) => {
  const { w, d, h } = s
  const t = 0.02, legH = 0.08, zf = d / 2, split = legH + (h - legH) * 0.36
  for (const sx of [-1, 1]) p.box('oak', sx < 0 ? [-w / 2, -w / 2 + t] : [w / 2 - t, w / 2], [legH, h], [-d / 2, zf - 0.02])
  p.box('oak', [-w / 2, w / 2], [h - t, h], [-d / 2, zf])
  p.box('oak', [-w / 2 + t, w / 2 - t], [legH, legH + t], [-d / 2, zf - 0.02])
  p.box('oak', [-w / 2 + t, w / 2 - t], [legH + t, h - t], [-d / 2, -d / 2 + 0.008])
  p.box('oak', [-w / 2 + t, w / 2 - t], [split - t / 2, split + t / 2], [-d / 2, zf - 0.02])
  const n = w > 0.6 ? 2 : 1, dw = (w - 0.008) / n
  for (let i = 0; i < n; i++) {
    const x0 = -w / 2 + 0.004 + i * dw + 0.002, x1 = x0 + dw - 0.004
    const knobX = n === 1 || i === 0 ? x1 - 0.04 : x0 + 0.04
    // solid door below, framed glass door above
    p.box('oak', [x0, x1], [legH + 0.004, split - 0.004], [zf - 0.02, zf - 0.001])
    p.cyl('brass', [knobX, split - 0.12, zf + 0.008], 0.011, 0.02, 'z', 0.011, 12)
    const y0 = split + 0.004, y1 = h - t - 0.004, fr = 0.035
    frameXY(p, 'oak', [x0, x1], [y0, y1], [zf - 0.02, zf - 0.001], fr)
    p.box('glass', [x0 + fr, x1 - fr], [y0 + fr, y1 - fr], [zf - 0.013, zf - 0.008])
    p.cyl('brass', [knobX, y0 + 0.14, zf + 0.008], 0.011, 0.02, 'z', 0.011, 12)
  }
  // glass shelves with a little porcelain on them
  const ns = Math.max(2, Math.round((h - split) / 0.36))
  for (let k = 1; k < ns; k++) {
    const y = split + ((h - t - split) * k) / ns
    p.box('glass', [-w / 2 + t, w / 2 - t], [y - 0.004, y + 0.004], [-d / 2 + 0.01, zf - 0.03])
    const x = (k % 2 === 0 ? -1 : 1) * w * 0.18
    p.cyl('porcelain', [x, y + 0.004 + 0.035, -0.02], 0.07, 0.07, 'y', 0.035, 16)
  }
  p.cyl('porcelain', [-w * 0.15, split + t / 2 + 0.06, -0.02], 0.04, 0.12, 'y', 0.05, 16)
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * (w / 2 - 0.04), z = sz * (d / 2 - 0.045)
    p.box('oak', [x - 0.02, x + 0.02], [0, legH], [z - 0.02, z + 0.02])
  }
}
