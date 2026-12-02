// Skötbord: a changing table with a raised edge, a soft pad and two shelves with baskets.
import { col, legs4 } from './common'
import type { Builder } from './parts'

export const skotbord: Builder = (p, s) => {
  const { w, d, h } = s
  const t = 0.02, edge = 0.09, top = h - edge
  legs4(p, 'oak', w, d, top, 0, 0.04)
  p.box('oak', [-w / 2, w / 2], [top - t, top], [-d / 2, d / 2])
  // raised edge at the back and the sides, lower at the front
  p.box('oak', [-w / 2, w / 2], [top, h], [-d / 2, -d / 2 + t])
  for (const sx of [-1, 1]) p.box('oak', sx < 0 ? [-w / 2, -w / 2 + t] : [w / 2 - t, w / 2], [top, h], [-d / 2 + t, d / 2])
  p.box('oak', [-w / 2 + t, w / 2 - t], [top, top + 0.03], [d / 2 - t, d / 2])
  p.rbox(`fab:${col(s.colour, '#d6cbb8')}`, [-w / 2 + t + 0.01, w / 2 - t - 0.01], [top, top + 0.045], [-d / 2 + t + 0.01, d / 2 - t - 0.01], 0.02, 3)
  // shelves and baskets
  const levels = [0.12, (0.12 + top - t) / 2]
  for (const y of levels) p.box('oak', [-w / 2 + 0.04, w / 2 - 0.04], [y, y + t], [-d / 2 + 0.02, d / 2 - 0.02])
  const bw = (w - 0.14) / 2, bh = Math.min(0.2, levels[1] - levels[0] - t - 0.03)
  for (const sx of [-1, 1]) p.rbox(`fab:${col(s.accent, '#c2b49a')}`, [sx * (bw / 2 + 0.01) - bw / 2, sx * (bw / 2 + 0.01) + bw / 2], [levels[0] + t, levels[0] + t + bh], [-d / 2 + 0.06, d / 2 - 0.05], 0.02, 2)
  p.rbox('linen', [-w * 0.3, w * 0.05], [levels[1] + t, levels[1] + t + 0.08], [-d * 0.25, d * 0.2], 0.02, 2)
}
