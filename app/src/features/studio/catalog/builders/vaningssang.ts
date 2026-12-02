// Våningssäng and loftsäng. As with the engine's beds the head end is at the back (−z, against
// the wall) and the foot end is the front; the ladder stands at the foot end.
import { col } from './common'
import type { Builder, PartsLike } from './parts'

/** One bunk: side rails, slatted base, mattress, duvet and pillow, with its top of mattress at `top`. */
function bunk(p: PartsLike, w: number, d: number, top: number, fabric: string, post: number) {
  const x0 = -w / 2 + post, x1 = w / 2 - post, z0 = -d / 2 + post, z1 = d / 2 - post
  for (const sx of [-1, 1]) p.box('oak', sx < 0 ? [-w / 2 + 0.008, -w / 2 + 0.03] : [w / 2 - 0.03, w / 2 - 0.008], [top - 0.24, top - 0.08], [z0, z1])
  for (const sz of [-1, 1]) p.box('oak', [x0, x1], [top - 0.24, top + 0.14], sz < 0 ? [-d / 2 + 0.008, -d / 2 + 0.03] : [d / 2 - 0.03, d / 2 - 0.008])
  p.box('oak', [x0, x1], [top - 0.2, top - 0.18], [z0, z1])
  p.rbox('linen', [x0 + 0.005, x1 - 0.005], [top - 0.18, top - 0.04], [z0 + 0.005, z1 - 0.005], 0.03)
  p.rbox(fabric, [x0, x1], [top - 0.07, top + 0.02], [z0 + (z1 - z0) * 0.3, z1 - 0.005], 0.04, 3)
  p.obox('linen', [Math.min(0.6, x1 - x0 - 0.1), 0.11, 0.36], [0, top + 0.01, z0 + 0.23], [0.2, 0, 0], 0.05, 3)
}

/** Ladder flat against the foot end, from the floor to `top`, left of centre. */
function ladder(p: PartsLike, w: number, d: number, top: number) {
  const cx = -w * 0.18, lw = 0.36, z = d / 2 - 0.02
  for (const sx of [-1, 1]) p.box('oak', [cx + sx * lw / 2 - 0.015, cx + sx * lw / 2 + 0.015], [0, top], [z - 0.02, z + 0.02])
  const n = Math.max(3, Math.round(top / 0.28))
  for (let i = 1; i <= n; i++) p.box('oak', [cx - lw / 2, cx + lw / 2], [(top * i) / (n + 0.5) - 0.012, (top * i) / (n + 0.5) + 0.012], [z - 0.02, z + 0.02])
}

function posts(p: PartsLike, w: number, d: number, h: number, post: number) {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * (w / 2 - post / 2), z = sz * (d / 2 - post / 2)
    p.box('oak', [x - post / 2, x + post / 2], [0, h], [z - post / 2, z + post / 2])
  }
}

/** Guard rails around an upper bunk, open at the ladder. */
function guard(p: PartsLike, w: number, d: number, top: number, h: number, post: number) {
  const y: [number, number] = [Math.min(h - 0.07, top + 0.24), Math.min(h - 0.02, top + 0.29)]
  for (const sx of [-1, 1]) p.box('oak', sx < 0 ? [-w / 2 + 0.008, -w / 2 + 0.03] : [w / 2 - 0.03, w / 2 - 0.008], y, [-d / 2 + post, d / 2 - post])
  p.box('oak', [-w / 2 + post, w / 2 - post], y, [-d / 2 + 0.008, -d / 2 + 0.03])
  p.box('oak', [w * 0.02, w / 2 - post], y, [d / 2 - 0.03, d / 2 - 0.008])
}

export const vaningssang: Builder = (p, s) => {
  const { w, d, h } = s
  const post = 0.055
  const upper = h - 0.32, lower = Math.min(0.42, upper - 0.75)
  posts(p, w, d, h, post)
  bunk(p, w, d, lower, `fab:${col(s.colour, '#8d877d')}`, post)
  bunk(p, w, d, upper, `fab:${col(s.accent, '#7d8a82')}`, post)
  guard(p, w, d, upper, h, post)
  ladder(p, w, d, upper + 0.1)
}

export const loftsang: Builder = (p, s) => {
  const { w, d, h } = s
  const post = 0.055
  const top = h - 0.32
  posts(p, w, d, h, post)
  bunk(p, w, d, top, `fab:${col(s.colour, '#8d877d')}`, post)
  guard(p, w, d, top, h, post)
  ladder(p, w, d, top + 0.1)
  // a desk top under the bed at the head end, and a stretcher low down for stiffness
  const dy = Math.min(0.72, top - 0.6)
  if (dy > 0.5) p.box('oak', [-w / 2 + post, w / 2 - post], [dy - 0.025, dy], [-d / 2 + 0.03, -d / 2 + 0.03 + Math.min(0.55, d * 0.3)])
  for (const sx of [-1, 1]) p.box('oak', sx < 0 ? [-w / 2 + 0.008, -w / 2 + 0.03] : [w / 2 - 0.03, w / 2 - 0.008], [0.12, 0.2], [-d / 2 + post, d / 2 - post])
}
