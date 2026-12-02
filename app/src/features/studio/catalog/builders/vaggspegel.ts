// Väggspegel: a tall rectangular wall mirror in a narrow frame.
import { frameXY } from './common'
import type { Builder } from './parts'

export const vaggspegel: Builder = (p, s) => {
  const { w, d, h } = s
  const fr = Math.min(0.025, w * 0.06), z0 = -d / 2, z1 = d / 2
  frameXY(p, 'oak', [-w / 2, w / 2], [0, h], [z0, z1], fr)
  p.box('carcass', [-w / 2 + fr, w / 2 - fr], [fr, h - fr], [z0, z0 + Math.max(0.004, d * 0.4)])
  p.box('mirror', [-w / 2 + fr, w / 2 - fr], [fr, h - fr], [z0 + Math.max(0.004, d * 0.4), z1 - 0.006])
}
