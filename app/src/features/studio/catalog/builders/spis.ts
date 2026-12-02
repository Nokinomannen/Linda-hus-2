// Spis: a free-standing cooker with a glass hob, an oven door and a row of knobs.
import type { Builder } from './parts'

export const spis: Builder = (p, s) => {
  const { w, d, h } = s
  const zf = d / 2, plinth = 0.08, panel = 0.11
  const mat = s.flags.includes('inox') ? 'inox' : 'appliance'
  p.box('blackSteel', [-w / 2 + 0.02, w / 2 - 0.02], [0, plinth], [-d / 2 + 0.03, zf - 0.05])
  p.rbox(mat, [-w / 2, w / 2], [plinth, h - 0.008], [-d / 2, zf - 0.022], 0.006)
  // hob: black glass with four zones
  p.box('blackGlass', [-w / 2, w / 2], [h - 0.008, h], [-d / 2, zf - 0.022])
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const r = sx * sz > 0 ? 0.09 : 0.075
    p.ring('hobMark', [sx * w * 0.22, h + 0.0008, sz * d * 0.2 - 0.02], r - 0.004, r)
  }
  // control panel with knobs, then the oven door with its window and handle
  p.box(mat, [-w / 2, w / 2], [h - 0.008 - panel, h - 0.008], [zf - 0.022, zf - 0.004])
  const n = 5
  for (let i = 0; i < n; i++) p.cyl('blackSteel', [-w / 2 + 0.08 + ((w - 0.16) * i) / (n - 1), h - 0.008 - panel / 2, zf + 0.006], 0.018, 0.02, 'z', 0.018, 14)
  const y0 = plinth + 0.13, y1 = h - 0.008 - panel - 0.006
  p.rbox(mat, [-w / 2 + 0.003, w / 2 - 0.003], [y0, y1], [zf - 0.022, zf], 0.004)
  p.box('darkGlass', [-w / 2 + 0.07, w / 2 - 0.07], [y0 + 0.07, y1 - 0.09], [zf, zf + 0.002])
  p.cyl('steel', [0, y1 - 0.045, zf + 0.035], 0.008, w - 0.12, 'x', 0.008, 10)
  for (const sx of [-1, 1]) p.cyl('steel', [sx * (w / 2 - 0.075), y1 - 0.045, zf + 0.017], 0.006, 0.034, 'z', 0.006, 8)
  // storage drawer under the oven
  p.rbox(mat, [-w / 2 + 0.003, w / 2 - 0.003], [plinth + 0.004, y0 - 0.006], [zf - 0.022, zf], 0.004)
}
