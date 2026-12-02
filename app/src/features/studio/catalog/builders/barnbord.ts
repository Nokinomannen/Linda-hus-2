// Barnbord med två stolar: a low table with a small chair at each end, all inside the footprint.
import { col } from './common'
import type { Builder, PartsLike } from './parts'

function chair(p: PartsLike, mat: string, cx: number, side: 1 | -1, cw: number, cd: number, seat: number, back: number) {
  // the back of the chair is on the outside (away from the table)
  const xo = cx + (side * cw) / 2, xi = cx - (side * cw) / 2
  const lt = 0.025
  for (const x of [xo - side * lt / 2, xi + side * lt / 2]) for (const sz of [-1, 1]) {
    const z = sz * (cd / 2 - lt / 2)
    p.box(mat, [x - lt / 2, x + lt / 2], [0, x === xo - side * lt / 2 ? back : seat - 0.015], [z - lt / 2, z + lt / 2])
  }
  p.rbox(mat, [Math.min(xo, xi), Math.max(xo, xi)], [seat - 0.015, seat], [-cd / 2, cd / 2], 0.005)
  p.rbox(mat, [Math.min(xo, xo - side * lt), Math.max(xo, xo - side * lt)], [back - 0.09, back], [-cd / 2, cd / 2], 0.005)
}

export const barnbord: Builder = (p, s) => {
  const { w, d, h } = s
  const cw = Math.min(0.26, w * 0.3), cd = Math.min(0.28, d * 0.55)
  const seat = h * 0.56, back = Math.min(h + 0.06, seat + 0.26)
  // the table stands between the chairs, which are pushed a little way in under it
  const tw = w - 2 * cw + 0.16
  p.rbox('oak', [-tw / 2, tw / 2], [h - 0.02, h], [-d / 2, d / 2], 0.008)
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * (tw / 2 - 0.035), z = sz * (d / 2 - 0.035)
    p.box('oak', [x - 0.018, x + 0.018], [0, h - 0.02], [z - 0.018, z + 0.018])
  }
  const paint = `paint:${col(s.colour, '#7f8b84')}`
  for (const side of [1, -1] as const) chair(p, paint, side * (w / 2 - cw / 2), side, cw, cd, seat, Math.min(back, h + 0.05))
  // a sheet of paper and a crayon cup
  p.box('paint:#f6f4ee', [-0.1, 0.05], [h, h + 0.002], [-0.08, 0.1])
  p.cyl(`paint:${col(s.accent, '#c4a24c')}`, [tw * 0.25, h + 0.04, -d * 0.2], 0.03, 0.08, 'y', 0.025, 12)
}
