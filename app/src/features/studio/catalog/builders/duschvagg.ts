// Duschvägg: one fixed pane of glass with a slim profile along the floor and the wall side.
// Flag 'left' puts the wall profile on the right-hand side instead.
import type { Builder } from './parts'

export const duschvagg: Builder = (p, s) => {
  const { w, d, h } = s
  const side = s.flags.includes('left') ? 1 : -1
  const t = Math.max(0.008, Math.min(d, 0.012)), prof = 0.022
  p.cast = false
  p.box('glass', [-w / 2 + (side < 0 ? prof : 0), w / 2 - (side > 0 ? prof : 0)], [prof, h], [-t / 2, t / 2])
  p.box('chrome', [-w / 2, w / 2], [0, prof], [-prof / 2, prof / 2])
  p.box('chrome', side < 0 ? [-w / 2, -w / 2 + prof] : [w / 2 - prof, w / 2], [prof, h], [-prof / 2, prof / 2])
  // a clip at the free top corner
  const cx = -side * (w / 2 - 0.03)
  p.box('chrome', [cx - 0.02, cx + 0.02], [h - 0.03, h + 0.004], [-prof / 2, prof / 2])
}
