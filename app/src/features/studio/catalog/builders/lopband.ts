// Löpband: a treadmill. The console is at the back (−z) and you step on from the front.
import { stick, type Builder } from './parts'

export const lopband: Builder = (p, s) => {
  const { w, d, h } = s
  const deckY = 0.16, z0 = -d / 2, z1 = d / 2
  // side rails, deck and belt
  for (const sx of [-1, 1]) p.rbox('blackSteel', sx < 0 ? [-w / 2, -w / 2 + 0.08] : [w / 2 - 0.08, w / 2], [0.04, deckY + 0.02], [z0 + 0.15, z1], 0.012)
  p.box('iron', [-w / 2 + 0.08, w / 2 - 0.08], [0.06, deckY - 0.01], [z0 + 0.2, z1 - 0.02])
  p.box('rubber', [-w / 2 + 0.09, w / 2 - 0.09], [deckY - 0.01, deckY], [z0 + 0.22, z1 - 0.04])
  p.rbox('blackSteel', [-w / 2, w / 2], [0, 0.2], [z0, z0 + 0.3], 0.03)
  // uprights, handrails and the console
  const top = h - 0.12
  for (const sx of [-1, 1]) {
    const x = sx * (w / 2 - 0.05)
    stick(p, 'iron', [x, 0.18, z0 + 0.16], [x, top, z0 + 0.3], 0.024)
    stick(p, 'iron', [x, top - 0.25, z0 + 0.28], [x, top - 0.32, z0 + 0.3 + Math.min(0.55, d * 0.3)], 0.018)
  }
  p.obox('blackSteel', [w - 0.06, 0.24, 0.06], [0, top + 0.02, z0 + 0.3], [-0.5, 0, 0], 0.02)
  p.obox('screen', [w * 0.42, 0.13, 0.004], [0, top + 0.035, z0 + 0.332], [-0.5, 0, 0])
}
