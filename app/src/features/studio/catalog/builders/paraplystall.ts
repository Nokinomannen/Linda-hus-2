// Paraplyställ: an open cylinder with two umbrellas in it. The umbrella handles reach above the
// stand's own height.
import { col } from './common'
import { stick, type Builder } from './parts'

export const paraplystall: Builder = (p, s) => {
  const { w, d, h } = s
  const wall = 0.016
  // unit-diameter profile with a wall thickness, so the inside shows
  p.lathe(`paint:${col(s.colour, '#3b3d3f')}`, [[0, 0], [0.5, 0], [0.5, h], [0.5 - wall / Math.min(w, d), h], [0.5 - wall / Math.min(w, d), 0.012], [0, 0.012]], [0, 0, 0], [w, 1, d], 24)
  const r = Math.min(w, d) / 2 - wall - 0.02
  const brolly = (x: number, z: number, top: number, fabric: string, lean: number) => {
    stick(p, fabric, [x, 0.02, z], [x + lean, top - 0.1, z - lean * 0.5], 0.022, 8)
    stick(p, 'oak', [x + lean, top - 0.1, z - lean * 0.5], [x + lean * 1.15, top, z - lean * 0.6], 0.008, 6)
    p.torus('oak', [x + lean * 1.15 + 0.022, top, z - lean * 0.6], 0.022, 0.008, 'z')
  }
  brolly(-r * 0.4, r * 0.2, h + 0.36, `fab:${col(s.accent, '#3e4a5a')}`, 0.03)
  brolly(r * 0.35, -r * 0.25, h + 0.3, 'fab:#a8644a', -0.025)
}
