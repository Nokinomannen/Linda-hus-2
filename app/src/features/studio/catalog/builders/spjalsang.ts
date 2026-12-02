// Spjälsäng: a cot with bars along the long sides and solid ends. Head end at the back (−z).
import { col } from './common'
import type { Builder } from './parts'

export const spjalsang: Builder = (p, s) => {
  const { w, d, h } = s
  const post = 0.04, base = Math.min(0.32, h * 0.4)
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * (w / 2 - post / 2), z = sz * (d / 2 - post / 2)
    p.box('whiteLacq', [x - post / 2, x + post / 2], [0, h], [z - post / 2, z + post / 2])
  }
  // solid ends
  for (const sz of [-1, 1]) p.box('whiteLacq', [-w / 2 + post, w / 2 - post], [base - 0.1, h - 0.02], sz < 0 ? [-d / 2 + 0.01, -d / 2 + 0.028] : [d / 2 - 0.028, d / 2 - 0.01])
  // long sides: top and bottom rail with bars between
  const n = Math.max(6, Math.round((d - 2 * post) / 0.075))
  for (const sx of [-1, 1]) {
    const x = sx * (w / 2 - post / 2)
    p.box('whiteLacq', [x - 0.012, x + 0.012], [h - 0.045, h - 0.01], [-d / 2 + post, d / 2 - post])
    p.box('whiteLacq', [x - 0.012, x + 0.012], [base - 0.1, base - 0.065], [-d / 2 + post, d / 2 - post])
    for (let i = 1; i < n; i++) {
      const z = -d / 2 + post + ((d - 2 * post) * i) / n
      p.box('whiteLacq', [x - 0.007, x + 0.007], [base - 0.065, h - 0.045], [z - 0.007, z + 0.007])
    }
  }
  p.box('whiteLacq', [-w / 2 + post, w / 2 - post], [base - 0.08, base - 0.06], [-d / 2 + 0.03, d / 2 - 0.03])
  p.rbox('linen', [-w / 2 + post + 0.005, w / 2 - post - 0.005], [base - 0.06, base + 0.03], [-d / 2 + 0.035, d / 2 - 0.035], 0.02)
  p.rbox(`fab:${col(s.colour, '#c9a3a0')}`, [-w / 2 + post + 0.01, w / 2 - post - 0.01], [base + 0.02, base + 0.06], [-d * 0.1, d / 2 - 0.05], 0.018, 3)
}
