// Motionscykel: an exercise bike. A simple procedural stand-in; a candidate for a glTF model
// later. The handlebar is at the back (−z), the saddle towards the front.
import { stick, type Builder } from './parts'

export const motionscykel: Builder = (p, s) => {
  const { w, d, h } = s
  const z0 = -d / 2, z1 = d / 2, tube = 0.028
  // two feet across, a beam between them
  for (const z of [z0 + 0.06, z1 - 0.06]) p.rbox('blackSteel', [-w / 2, w / 2], [0, 0.06], [z - 0.045, z + 0.045], 0.015)
  p.box('blackSteel', [-0.035, 0.035], [0.04, 0.1], [z0 + 0.06, z1 - 0.06])
  // flywheel housing at the back, saddle post and handlebar post
  const fy = Math.min(0.42, h * 0.3), fz = z0 + d * 0.28, fr = Math.min(0.28, h * 0.2)
  p.cyl('iron', [0, fy, fz], fr, 0.09, 'x', fr, 28)
  p.cyl('steel', [0, fy, fz], fr * 0.3, 0.1, 'x', fr * 0.3, 16)
  const saddle: [number, number, number] = [0, Math.min(h - 0.35, 0.98), z0 + d * 0.74]
  const bars: [number, number, number] = [0, h - 0.06, z0 + d * 0.2]
  const crank: [number, number, number] = [0, fy - 0.05, z0 + d * 0.52]
  stick(p, 'blackSteel', [0, 0.1, z0 + d * 0.62], saddle, tube)
  stick(p, 'blackSteel', [0, fy + fr * 0.6, fz], bars, tube)
  stick(p, 'blackSteel', [0, fy, fz], crank, tube)
  stick(p, 'blackSteel', crank, [0, 0.1, z0 + d * 0.62], tube)
  p.rbox('rubber', [-0.1, 0.1], [saddle[1], saddle[1] + 0.05], [saddle[2] - 0.12, saddle[2] + 0.14], 0.02, 2)
  p.cyl('rubber', [0, bars[1], bars[2]], 0.014, Math.min(w - 0.04, 0.5), 'x', 0.014, 10)
  p.obox('screen', [0.16, 0.1, 0.02], [0, bars[1] + 0.07, bars[2] + 0.03], [-0.5, 0, 0])
  // crank arms and pedals
  p.cyl('steel', [0, crank[1], crank[2]], 0.012, Math.min(w - 0.16, 0.3), 'x', 0.012, 8)
  for (const sx of [-1, 1]) {
    const x = sx * Math.min(w / 2 - 0.08, 0.15)
    stick(p, 'steel', [x, crank[1], crank[2]], [x, crank[1] - sx * 0.15, crank[2] + sx * 0.06], 0.01)
    p.box('rubber', [x - 0.02, x + sx * 0.07 + 0.02], [crank[1] - sx * 0.15 - 0.012, crank[1] - sx * 0.15 + 0.012], [crank[2] + sx * 0.06 - 0.04, crank[2] + sx * 0.06 + 0.04])
  }
}
