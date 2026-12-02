// Element: a white panel radiator on the wall, with its thermostat valve.
import type { Builder } from './parts'

export const radiator: Builder = (p, s) => {
  const { w, d, h } = s
  const z0 = -d / 2, zf = d / 2, gap = Math.min(0.03, d * 0.3)
  // wall brackets, then the panel standing off the wall
  for (const sx of [-1, 1]) p.box('whiteLacq', [sx * w * 0.3 - 0.015, sx * w * 0.3 + 0.015], [h * 0.2, h * 0.8], [z0, z0 + gap])
  p.rbox('whiteLacq', [-w / 2, w / 2], [0, h], [z0 + gap, zf - 0.004], 0.006)
  // shallow vertical ribs on the front
  const n = Math.max(4, Math.round(w / 0.07))
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + ((i + 0.5) * w) / n
    p.box('whiteLacq', [x - 0.012, x + 0.012], [0.02, h - 0.02], [zf - 0.004, zf])
  }
  // valve at the lower right
  p.cyl('chrome', [w / 2 + 0.0, 0.05, 0], 0.012, 0.03, 'x', 0.012, 10)
  p.cyl('whiteLacq', [w / 2 - 0.03, 0.05, zf + 0.0], 0.02, 0.05, 'x', 0.02, 12)
}
