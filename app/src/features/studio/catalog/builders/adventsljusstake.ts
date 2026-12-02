// Adventsljusstake: the Swedish electric candlestick for the window, seven candles in steps on a
// wooden base, the middle one highest, each with a small glowing bulb. The bulbs glow but cast no
// light.
import * as THREE from 'three'
import type { Builder } from './parts'

export const adventsljusstake: Builder = (p, s) => {
  const { w, d, h } = s
  const base = Math.min(0.035, h * 0.1)
  const dz = Math.min(d, 0.1)
  // the stepped wooden frame: a base and a low triangle of steps
  p.rbox('oak', [-w / 2, w / 2], [0, base], [-dz / 2, dz / 2], 0.008)
  const n = 7
  const bulb = Math.min(0.045, h * 0.12)
  const step = (h - base - bulb * 1.6) * 0.5 / ((n - 1) / 2)
  const pitch = (w - 0.05) / (n - 1)
  for (let i = 0; i < n; i++) {
    const k = (n - 1) / 2 - Math.abs(i - (n - 1) / 2)
    const x = -w / 2 + 0.025 + i * pitch
    const lift = k * step
    if (lift > 0) p.box('oak', [x - pitch / 2 + 0.002, x + pitch / 2 - 0.002], [base, base + lift], [-dz / 2 + 0.01, dz / 2 - 0.01])
    const tall = (h - base - bulb * 1.6) * 0.5
    p.cyl('whiteLacq', [x, base + lift + tall / 2, 0], 0.011, tall, 'y', 0.011, 10)
    // a flame-shaped bulb: a little drop, stretched upwards
    p.put('light', new THREE.IcosahedronGeometry(bulb / 2, 1), [x, base + lift + tall + bulb * 0.6, 0], [0, 0, 0], [0.62, 1.25, 0.62])
  }
  p.cast = false
}
