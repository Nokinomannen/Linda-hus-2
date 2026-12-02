// Öppen spis: an open fireplace built into a chimney breast, as in older southern houses: brick
// piers and a brick lintel round the firebox, a heavy wooden mantel beam, and a plastered hood above
// that narrows towards the ceiling. The firebox holds a black stove insert with a glass door.
import { col } from './common'
import type { Builder } from './parts'

export const oppenSpis: Builder = (p, s) => {
  const { w, d, h } = s
  const brick = `surf:brick|${col(s.accent, '#a4553a')}`
  const plaster = `paint:${col(s.colour, '#f1eee6')}`
  const pier = Math.min(0.34, w * 0.22)
  const open = Math.min(0.95, h * 0.33)
  const lintel = Math.min(0.28, h * 0.1)
  const beamY0 = open + lintel, beamY1 = beamY0 + 0.16
  // hearth: a step of brick in front of the firebox
  p.box(brick, [-w / 2 + pier * 0.5, w / 2 - pier * 0.5], [0, 0.1], [d / 2 - 0.2, d / 2])
  // piers and lintel
  // the piers in short courses, so the bricks lie flat (the texture runs along a part's longer side)
  const courses = Math.max(1, Math.ceil(beamY0 / (pier * 0.9)))
  for (const sx of [-1, 1]) for (let k = 0; k < courses; k++) {
    p.box(brick, [sx > 0 ? w / 2 - pier : -w / 2, sx > 0 ? w / 2 : -w / 2 + pier], [(beamY0 * k) / courses, (beamY0 * (k + 1)) / courses], [-d / 2, d / 2 - 0.02])
  }
  p.box(brick, [-w / 2 + pier, w / 2 - pier], [open, beamY0], [-d / 2, d / 2 - 0.02])
  // the firebox: sooty back and sides, and the stove insert in it
  p.box('blackSteel', [-w / 2 + pier, w / 2 - pier], [0.1, open], [-d / 2, -d / 2 + 0.04])
  const iw = Math.min(w - 2 * pier - 0.1, 0.75), ih = Math.min(open - 0.15, 0.6)
  p.box('blackSteel', [-iw / 2, iw / 2], [0.1, 0.1 + ih], [-d / 2 + 0.04, d / 2 - 0.12])
  p.box('stoveGlass', [-iw / 2 + 0.06, iw / 2 - 0.06], [0.18, 0.1 + ih - 0.08], [d / 2 - 0.125, d / 2 - 0.115])
  // the mantel beam, proud of the brick
  p.box('walnut', [-w / 2 - 0.03, w / 2 + 0.03], [beamY0, beamY1], [-d / 2, d / 2 + 0.05])
  // the hood: plastered, narrowing a little up to the ceiling
  const top = h, hw = w / 2 - 0.04
  p.box(plaster, [-hw, hw], [beamY1, beamY1 + 0.25], [-d / 2, d / 2 - 0.03])
  p.box(plaster, [-hw + 0.06, hw - 0.06], [beamY1 + 0.25, top], [-d / 2, d / 2 - 0.08])
  p.cast = true
}
