// Klädhängare för golv: a coat stand with a round foot and two rings of hooks.
import { col } from './common'
import { stick, type Builder } from './parts'

export const kladhangare: Builder = (p, s) => {
  const { w, d, h } = s
  const r = Math.min(w, d) / 2
  p.cyl('oak', [0, 0.015, 0], r * 0.72, 0.03, 'y', r * 0.78, 28)
  p.cyl('oak', [0, h / 2, 0], 0.018, h, 'y', 0.022, 12)
  p.sphere('oak', [0, h, 0], 0.028)
  for (const [y, n, reach, off] of [[h - 0.12, 6, r * 0.9, 0], [h - 0.5, 4, r * 0.7, 0.4]] as const) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + off
      stick(p, 'oak', [0, y - 0.08, 0], [Math.cos(a) * reach, y, Math.sin(a) * reach], 0.009)
    }
  }
  // a coat and a scarf hanging on it
  p.rbox(`fab:${col(s.colour, '#5f6973')}`, [r * 0.25, r * 0.95], [h - 1.05, h - 0.14], [-0.17, 0.17], 0.05, 3)
  p.rbox(`fab:${col(s.accent, '#c4a24c')}`, [-r * 0.9, -r * 0.6], [h - 0.75, h - 0.13], [-0.05, 0.05], 0.03, 2)
}
