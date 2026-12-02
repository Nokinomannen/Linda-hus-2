// Piano: an upright piano with its keyboard, pedals and a note stand. The body takes the
// item's paint colour (black, brown or white by default).
import { col } from './common'
import type { Builder } from './parts'

export const piano: Builder = (p, s) => {
  const { w, d, h } = s
  const body = `paint:${col(s.colour, '#1c1c1c')}`
  const bodyD = Math.min(0.34, d * 0.58), zb = -d / 2 + bodyD, zf = d / 2
  const keyY = Math.min(0.72, h * 0.58)
  p.rbox(body, [-w / 2, w / 2], [0.02, h], [-d / 2, zb], 0.008)
  // key bed with cheek blocks and the fallboard behind the keys
  p.rbox(body, [-w / 2, w / 2], [keyY - 0.09, keyY - 0.015], [zb - 0.01, zf - 0.02], 0.006)
  for (const sx of [-1, 1]) p.rbox(body, sx < 0 ? [-w / 2, -w / 2 + 0.05] : [w / 2 - 0.05, w / 2], [keyY - 0.09, keyY + 0.04], [zb - 0.01, zf - 0.02], 0.006)
  p.box(body, [-w / 2 + 0.05, w / 2 - 0.05], [keyY - 0.015, keyY + 0.09], [zb - 0.002, zb + 0.02])
  const kx0 = -w / 2 + 0.055, kx1 = w / 2 - 0.055, kz0 = zb + 0.02, kz1 = zf - 0.035
  p.box('whiteLacq', [kx0, kx1], [keyY - 0.015, keyY + 0.004], [kz0, kz1])
  const octaves = Math.max(2, Math.round((kx1 - kx0) / 0.165)), ow = (kx1 - kx0) / octaves
  for (let o = 0; o < octaves; o++) {
    for (const k of [1, 2, 4, 5, 6]) {
      const x = kx0 + o * ow + (k * ow) / 7
      p.box('blackLacq', [x - ow * 0.04, x + ow * 0.04], [keyY + 0.004, keyY + 0.014], [kz0, kz0 + (kz1 - kz0) * 0.62])
    }
  }
  // legs under the key bed, pedals, note stand
  for (const sx of [-1, 1]) {
    const x = sx * (w / 2 - 0.045)
    p.box(body, [x - 0.03, x + 0.03], [0, keyY - 0.09], [zf - 0.1, zf - 0.04])
    p.box(body, [x - 0.03, x + 0.03], [0, 0.05], [zb - 0.01, zf - 0.02])
  }
  for (const dx of [-0.07, 0, 0.07]) p.box('brass', [dx - 0.012, dx + 0.012], [0.03, 0.045], [zb, zb + 0.09])
  p.obox(body, [w * 0.4, 0.2, 0.012], [0, keyY + 0.22, zb + 0.012], [-0.2, 0, 0])
  p.obox('paint:#f6f4ee', [0.3, 0.2, 0.004], [0, keyY + 0.225, zb + 0.022], [-0.2, 0, 0])
}
