// Växthus: a small greenhouse with an aluminium frame, glass all round, a pitched glass roof with
// its ridge front to back, and a door frame in the front gable.
import type { Builder } from './parts'

export const vaxthus: Builder = (p, s) => {
  const { w, d, h } = s
  const eave = h * 0.72, t = 0.04, base = 0.12
  const slope = Math.hypot(w / 2, h - eave), ang = Math.atan2(h - eave, w / 2)
  // plinth, corner posts, eaves and ridge
  for (const sx of [-1, 1]) p.box('alu', sx < 0 ? [-w / 2, -w / 2 + 0.06] : [w / 2 - 0.06, w / 2], [0, base], [-d / 2, d / 2])
  for (const sz of [-1, 1]) p.box('alu', [-w / 2 + 0.06, w / 2 - 0.06], [0, base], sz < 0 ? [-d / 2, -d / 2 + 0.06] : [d / 2 - 0.06, d / 2])
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * (w / 2 - t / 2), z = sz * (d / 2 - t / 2)
    p.box('alu', [x - t / 2, x + t / 2], [base, eave], [z - t / 2, z + t / 2])
  }
  for (const sx of [-1, 1]) p.box('alu', [sx * (w / 2 - t / 2) - t / 2, sx * (w / 2 - t / 2) + t / 2], [eave - t, eave], [-d / 2, d / 2])
  p.box('alu', [-t / 2, t / 2], [h - t, h], [-d / 2, d / 2])
  // glazing bars along the sides and rafters over them
  const n = Math.max(2, Math.round(d / 0.75))
  for (let i = 0; i <= n; i++) {
    const z = -d / 2 + t / 2 + ((d - t) * i) / n
    for (const sx of [-1, 1]) {
      if (i > 0 && i < n) p.box('alu', [sx * (w / 2 - 0.015) - 0.015, sx * (w / 2 - 0.015) + 0.015], [base, eave - t], [z - 0.015, z + 0.015])
      p.obox('alu', [slope, 0.03, 0.03], [sx * w / 4, (eave + h) / 2 - 0.015, z], [0, 0, -sx * ang])
    }
  }
  // door frame in the front, a centre post in the back
  const dw = Math.min(0.8, w * 0.4), dh = Math.min(1.9, eave)
  for (const sx of [-1, 1]) p.box('alu', [sx * dw / 2 - 0.02, sx * dw / 2 + 0.02], [base, dh], [d / 2 - t, d / 2])
  p.box('alu', [-dw / 2, dw / 2], [dh - 0.04, dh], [d / 2 - t, d / 2])
  p.box('alu', [-0.015, 0.015], [base, h - t], [-d / 2, -d / 2 + 0.03])
  // glass: sides, gables up to the eaves, and the two roof panes
  for (const sx of [-1, 1]) p.box('glass', [sx * (w / 2 - 0.02) - 0.003, sx * (w / 2 - 0.02) + 0.003], [base, eave - t], [-d / 2 + t, d / 2 - t])
  for (const sz of [-1, 1]) p.box('glass', [-w / 2 + t, w / 2 - t], [base, eave], [sz * (d / 2 - 0.02) - 0.003, sz * (d / 2 - 0.02) + 0.003])
  for (const sx of [-1, 1]) p.obox('glass', [slope, 0.006, d - 0.02], [sx * w / 4, (eave + h) / 2 - 0.035, 0], [0, 0, -sx * ang])
  // a planting bench along the left side
  p.box('tryck', [-w / 2 + 0.08, -w / 2 + 0.08 + Math.min(0.55, w * 0.28)], [0.72, 0.75], [-d / 2 + 0.1, d / 2 - 0.1])
  for (const z of [-d / 2 + 0.14, d / 2 - 0.14]) p.box('tryck', [-w / 2 + 0.1, -w / 2 + 0.14], [0, 0.72], [z - 0.02, z + 0.02])
}
