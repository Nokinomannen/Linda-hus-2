// Plafond: a ceiling light, a flat glowing dome under a base plate. The item's top (y = h) sits
// against the ceiling, so its elevation is the ceiling height minus its height.
import type { Builder } from './parts'

export const plafond: Builder = (p, s) => {
  const { w, d, h } = s
  const base = Math.min(0.025, h * 0.3)
  p.cast = false
  p.cyl('whiteLacq', [0, h - base / 2, 0], 0.5, base, 'y', 0.5, 36, [w, 1, d])
  // dome profile as [radius, y] for a unit diameter, scaled to the footprint
  const y1 = h - base
  p.lathe('light', [[0, 0], [0.2, y1 * 0.04], [0.36, y1 * 0.22], [0.45, y1 * 0.55], [0.47, y1]], [0, 0, 0], [w, 1, d], 36)
  p.light = [0, 0, 0]
}
