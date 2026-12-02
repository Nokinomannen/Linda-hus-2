// Serveringsvagn: a trolley with two shelves on wheels.
import type { Builder } from './parts'

export const serveringsvagn: Builder = (p, s) => {
  const { w, d, h } = s
  const wheel = 0.035, low = 0.24
  const px = w / 2 - 0.025, pz = d / 2 - 0.025
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    p.cyl('blackSteel', [sx * px, (2 * wheel + h) / 2, sz * pz], 0.011, h - 2 * wheel, 'y', 0.011, 8)
    p.cyl('rubber', [sx * px, wheel, sz * pz], wheel, 0.022, 'x', wheel, 14)
  }
  for (const y of [low, h - 0.03]) {
    p.rbox('oak', [-w / 2 + 0.01, w / 2 - 0.01], [y, y + 0.02], [-d / 2 + 0.01, d / 2 - 0.01], 0.006)
    // a low rail around each shelf
    for (const sz of [-1, 1]) p.box('blackSteel', [-px, px], [y + 0.05, y + 0.06], [sz * pz - 0.005, sz * pz + 0.005])
  }
  // push handle on the right side
  p.cyl('blackSteel', [w / 2 + 0.0, h + 0.03, 0], 0.01, d - 0.05, 'z', 0.01, 8)
  for (const sz of [-1, 1]) p.cyl('blackSteel', [px, h + 0.015, sz * pz], 0.01, 0.03, 'y', 0.01, 8)
  // a carafe and two glasses on top, a bowl below
  p.cyl('glass', [-w * 0.2, h - 0.01 + 0.09, 0], 0.035, 0.18, 'y', 0.045, 14)
  for (const dz of [-0.07, 0.07]) p.cyl('glass', [0.02, h - 0.01 + 0.045, dz], 0.03, 0.09, 'y', 0.025, 12)
  p.cyl('porcelain', [w * 0.1, low + 0.02 + 0.04, 0], 0.11, 0.08, 'y', 0.05, 18)
}
