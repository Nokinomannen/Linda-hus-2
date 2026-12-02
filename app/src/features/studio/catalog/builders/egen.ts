// "Egna möbler": four plain pieces that draw at any measure from 10 cm to 6 m and take any colour.
// They stand in for a piece she has found in a shop (read by Claude from a screenshot) or set the
// measures of herself, when the kind is a table, a shelf, a cabinet or something the catalogue has
// no model for. Every part is cut from the spec's own width, depth and height, so a very small or a
// very large piece still looks like a piece of furniture and never reaches outside its footprint.
import { col } from './common'
import type { Builder } from './parts'

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** A table: a top on four legs, all in the one colour. */
export const egenBord: Builder = (p, s) => {
  const { w, d, h } = s
  const mat = `paint:${col(s.colour, '#b08a5e')}`
  const t = clamp(h * 0.06, 0.015, 0.045)
  const leg = clamp(Math.min(w, d) * 0.07, 0.02, 0.07)
  const inset = clamp(Math.min(w, d) * 0.04, 0.005, 0.05)
  p.rbox(mat, [-w / 2, w / 2], [h - t, h], [-d / 2, d / 2], Math.min(0.008, t / 3), 2)
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * (w / 2 - inset - leg / 2), z = sz * (d / 2 - inset - leg / 2)
    p.box(mat, [x - leg / 2, x + leg / 2], [0, h - t], [z - leg / 2, z + leg / 2])
  }
  // an apron under the top on a table tall enough to have one
  const apron = clamp(h * 0.09, 0, 0.08)
  if (h > 0.4 && w > 0.4 && d > 0.3) {
    const y0 = h - t - apron, x0 = w / 2 - inset - leg, z0 = d / 2 - inset - leg
    for (const sz of [-1, 1]) p.box(mat, [-x0, x0], [y0, h - t], sz < 0 ? [-z0 - leg * 0.7, -z0 - leg * 0.3] : [z0 + leg * 0.3, z0 + leg * 0.7])
    for (const sx of [-1, 1]) p.box(mat, sx < 0 ? [-x0 - leg * 0.7, -x0 - leg * 0.3] : [x0 + leg * 0.3, x0 + leg * 0.7], [y0, h - t], [-z0, z0])
  }
}

/** An open shelf: sides, a back and a shelf every 35 cm or so. */
export const egenHylla: Builder = (p, s) => {
  const { w, d, h } = s
  const mat = `paint:${col(s.colour, '#ece8df')}`
  const t = clamp(Math.min(w, h) * 0.03, 0.012, 0.03)
  for (const sx of [-1, 1]) p.box(mat, sx < 0 ? [-w / 2, -w / 2 + t] : [w / 2 - t, w / 2], [0, h], [-d / 2, d / 2])
  p.box(mat, [-w / 2 + t, w / 2 - t], [0, h], [-d / 2, -d / 2 + Math.min(0.008, d / 6)])
  const n = Math.max(1, Math.min(12, Math.round(h / 0.35)))
  for (let k = 0; k <= n; k++) {
    const y = k === 0 ? Math.min(0.06, h * 0.08) : (h - t) * (k / n)
    p.box(mat, [-w / 2 + t, w / 2 - t], [y, y + t], [-d / 2, d / 2 - 0.004])
  }
  // an upright in the middle of a wide shelf, so the shelves do not look as if they would sag
  const bays = Math.min(6, Math.floor(w / 0.95))
  for (let k = 1; k <= bays; k++) {
    const x = -w / 2 + (w * k) / (bays + 1)
    p.box(mat, [x - t / 2, x + t / 2], [0, h], [-d / 2, d / 2 - 0.004])
  }
}

/** A cabinet: a body on a low plinth with doors on its front and a knob on each. */
export const egenSkap: Builder = (p, s) => {
  const { w, d, h } = s
  const mat = `paint:${col(s.colour, '#ece8df')}`
  const plinth = clamp(h * 0.07, 0.01, 0.08)
  const back = Math.min(0.03, d * 0.2)
  p.box('carcass', [-w / 2 + Math.min(0.02, w * 0.1), w / 2 - Math.min(0.02, w * 0.1)], [0, plinth], [-d / 2 + back, d / 2 - back])
  const face = clamp(d * 0.05, 0.004, 0.02)
  p.rbox(mat, [-w / 2, w / 2], [plinth, h], [-d / 2, d / 2 - face], Math.min(0.006, h / 20), 2)
  // doors about 50 cm wide, with a hair between them
  const n = Math.max(1, Math.min(10, Math.round(w / 0.5)))
  const gap = Math.min(0.004, w / 40), dw = (w - gap * (n + 1)) / n
  const knob = clamp(Math.min(dw, h) * 0.04, 0.004, 0.012)
  for (let i = 0; i < n; i++) {
    const x0 = -w / 2 + gap + i * (dw + gap)
    p.box(mat, [x0, x0 + dw], [plinth + gap, h - gap], [d / 2 - face, d / 2])
    // the knobs of a pair meet in the middle
    const kx = n === 1 ? x0 + dw - knob * 4 : i % 2 === 0 ? x0 + dw - knob * 4 : x0 + knob * 4
    const ky = h > 1.3 ? Math.min(h - 0.1, 1.05) : plinth + (h - plinth) * 0.72
    p.box('brass', [kx - knob, kx + knob], [ky - knob, ky + knob], [d / 2, d / 2 + knob])
  }
}

/** Anything else: a soft-cornered block in its colour on a recessed foot, the right size and nothing more. */
export const egenMobel: Builder = (p, s) => {
  const { w, d, h } = s
  const mat = `paint:${col(s.colour, '#b3ab9e')}`
  const foot = clamp(h * 0.08, 0.008, 0.06)
  const inX = Math.min(0.03, w * 0.12), inZ = Math.min(0.03, d * 0.12)
  p.box('carcass', [-w / 2 + inX, w / 2 - inX], [0, foot], [-d / 2 + inZ, d / 2 - inZ])
  p.rbox(mat, [-w / 2, w / 2], [foot, h], [-d / 2, d / 2], Math.min(0.02, w / 8, d / 8, (h - foot) / 8), 2)
}
