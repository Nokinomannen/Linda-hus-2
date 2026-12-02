// Ljusslinga: a string of small lights hung along a wall or over a window in shallow swags, from
// its top edge. The bulbs glow but cast no light.
import * as THREE from 'three'
import { stick, type Builder } from './parts'

export const ljusslinga: Builder = (p, s) => {
  const { w, d, h } = s
  const z = -d / 2 + Math.min(0.015, d / 2)
  // swags of about 40 cm, each dipping most of the item's height
  const swags = Math.max(2, Math.round(w / 0.4))
  const L = w / swags
  const sag = h * 0.75
  const at = (x: number): [number, number, number] => {
    const u = ((x + w / 2) % L) / L
    return [x, h - sag * 4 * u * (1 - u) - 0.004, z]
  }
  const steps = swags * 6
  for (let i = 0; i < steps; i++) {
    const a = -w / 2 + (i / steps) * w, b = -w / 2 + ((i + 1) / steps) * w
    stick(p, 'blackSteel', at(a), at(b), 0.0025, 5)
  }
  // a hook at the top of each swag
  for (let k = 0; k <= swags; k++) p.box('blackSteel', [-w / 2 + k * L - 0.006, -w / 2 + k * L + 0.006], [h - 0.02, h], [-d / 2, -d / 2 + 0.02])
  const bulbs = swags * 4
  for (let i = 0; i < bulbs; i++) {
    const x = -w / 2 + ((i + 0.5) / bulbs) * w
    const c = at(x)
    p.put('light', new THREE.IcosahedronGeometry(0.011, 0), [c[0], c[1] - 0.012, c[2]])
  }
  p.cast = false
}
