// Klädställning: a clothes rail on two feet with a shelf low down and a few garments on hangers.
import { col } from './common'
import { rng, type Builder } from './parts'

export const kladstallning: Builder = (p, s) => {
  const { w, d, h } = s
  const x = w / 2 - 0.03, tube = 0.014
  for (const sx of [-1, 1]) {
    p.box('blackSteel', [sx * x - tube, sx * x + tube], [0, 0.028], [-d / 2, d / 2])
    p.cyl('blackSteel', [sx * x, h / 2, 0], tube, h, 'y', tube, 10)
  }
  p.cyl('blackSteel', [0, h - tube, 0], tube, w - 0.03, 'x', tube, 10)
  p.rbox('oak', [-x, x], [0.14, 0.16], [-d / 2 + 0.03, d / 2 - 0.03], 0.005)
  // garments: thin soft slabs hanging from the rail, calm colours with the item's own among them
  const r = rng(s.seed + 11)
  const tones = [col(s.colour, '#b3ab9e'), col(s.accent, '#5f6973'), '#e4e1da', '#7f8b84', '#3e4a5a']
  const n = Math.max(2, Math.min(7, Math.round(w / 0.17)))
  for (let i = 0; i < n; i++) {
    const gx = -x + 0.12 + ((2 * x - 0.24) * i) / Math.max(1, n - 1)
    const len = 0.55 + r() * 0.45, gw = Math.min(d - 0.06, 0.36 + r() * 0.06)
    p.rbox(`fab:${tones[Math.floor(r() * tones.length)]}`, [gx - 0.02, gx + 0.02], [h - 0.08 - len, h - 0.08], [-gw / 2, gw / 2], 0.015, 2)
    p.cyl('blackSteel', [gx, h - 0.055, 0], 0.003, 0.05, 'y', 0.003, 5)
  }
  // a shoe box on the shelf
  p.box('paint:#e4ddd0', [-x + 0.08, -x + 0.4], [0.16, 0.28], [-d / 2 + 0.06, d / 2 - 0.08])
}
