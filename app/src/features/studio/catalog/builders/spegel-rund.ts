// Rund spegel: a round wall mirror in a thin frame. Oval when width and height differ.
import type { Builder } from './parts'

export const spegelRund: Builder = (p, s) => {
  const { w, d, h } = s
  const z0 = -d / 2, t = Math.max(0.012, d)
  // the cylinder's own axis is turned to z, so its local z becomes the item's height
  p.cyl('oak', [0, h / 2, z0 + t / 2], 0.5, t, 'z', 0.5, 48, [w, 1, h])
  p.cyl('mirror', [0, h / 2, z0 + t + 0.001], 0.5, 0.002, 'z', 0.5, 48, [w - 0.04, 1, h - 0.04])
}
