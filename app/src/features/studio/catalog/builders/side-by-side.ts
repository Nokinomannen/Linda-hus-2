// Side by side: a wide fridge-freezer with two full-height doors and a dispenser.
import type { Builder } from './parts'

export const sideBySide: Builder = (p, s) => {
  const { w, d, h } = s
  const mat = s.flags.includes('white') ? 'appliance' : 'inox'
  const zf = d / 2, dt = 0.055, gap = 0.004
  p.rbox(mat, [-w / 2, w / 2], [0.03, h], [-d / 2, zf - dt - gap], 0.012)
  p.box('blackSteel', [-w / 2 + 0.03, w / 2 - 0.03], [0, 0.03], [-d / 2 + 0.05, zf - 0.06])
  const split = -w * 0.08
  // freezer door (left, narrower) and fridge door (right)
  p.rbox(mat, [-w / 2, split - gap / 2], [0.03 + gap, h - gap], [zf - dt, zf], 0.01)
  p.rbox(mat, [split + gap / 2, w / 2], [0.03 + gap, h - gap], [zf - dt, zf], 0.01)
  const len = Math.min(0.9, h * 0.5), hy = Math.min(h - len / 2 - 0.15, 1.05)
  for (const x of [split - 0.045, split + 0.045]) {
    p.box('steel', [x - 0.007, x + 0.007], [hy - len / 2, hy + len / 2], [zf + 0.022, zf + 0.034])
    for (const y of [hy - len / 2 + 0.03, hy + len / 2 - 0.03]) p.box('steel', [x - 0.005, x + 0.005], [y - 0.005, y + 0.005], [zf, zf + 0.022])
  }
  // water and ice dispenser in the freezer door
  const cx = (-w / 2 + split) / 2 - 0.02, dw = Math.min(0.18, (split + w / 2) * 0.5)
  p.box('blackGlass', [cx - dw / 2, cx + dw / 2], [h * 0.56, h * 0.56 + 0.3], [zf, zf + 0.003])
  p.box('screen', [cx - dw / 2 + 0.02, cx + dw / 2 - 0.02], [h * 0.56 + 0.24, h * 0.56 + 0.275], [zf + 0.003, zf + 0.004])
}
