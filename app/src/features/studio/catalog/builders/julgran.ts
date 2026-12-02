// Julgran: a Christmas tree in an iron stand, five tiers of green, baubles in the spec's colour,
// small glowing lights and a brass star on top. The lights glow but cast no light, so a tree
// costs no lit surface anything. Varies with the seed: the baubles and lights sit differently on
// every tree.
import * as THREE from 'three'
import { col } from './common'
import { rng, type Builder } from './parts'

export const julgran: Builder = (p, s) => {
  const { w, d, h } = s
  const r = rng(s.seed || 1)
  const bauble = `paint:${col(s.colour, '#b3262e')}`
  const sx = w / Math.max(w, d), sz = d / Math.max(w, d)
  const R = Math.min(w, d) / 2
  // the stand and the trunk
  const stand = Math.min(0.18, h * 0.09)
  p.cyl('iron', [0, stand / 2, 0], R * 0.32, stand, 'y', R * 0.38, 14)
  p.cyl('bark', [0, stand + h * 0.06, 0], 0.035, h * 0.14, 'y', 0.045, 8)
  // five tiers, each a cone a little narrower than the one below
  const top = h * 0.93
  const tiers = 5
  const y0 = stand + h * 0.06
  const span = (top - y0) / tiers
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1)
    const rb = R * (1 - t * 0.72)
    const hh = span * 1.7
    const yc = y0 + span * i + hh / 2
    p.cyl(i % 2 ? 'leafLight' : 'leaf', [0, yc, 0], 0.02, hh, 'y', rb, 14, [sx, 1, sz])
  }
  // where a point on the tree's skin is, at a height and an angle
  const skin = (y: number, a: number, inset: number): [number, number, number] => {
    const k = Math.max(0, Math.min(1, (y - y0) / (top - y0)))
    const rr = (R * (1 - k * 0.8)) * inset
    return [Math.cos(a) * rr * sx, y, Math.sin(a) * rr * sz]
  }
  for (let i = 0; i < 14; i++) {
    const y = y0 + span * 0.4 + r() * (top - y0 - span * 1.2)
    p.put(bauble, new THREE.IcosahedronGeometry(0.035 + r() * 0.015, 1), skin(y, r() * Math.PI * 2, 0.78))
  }
  for (let i = 0; i < 26; i++) {
    const y = y0 + span * 0.2 + (i / 26) * (top - y0 - span * 0.6)
    p.put('light', new THREE.IcosahedronGeometry(0.012, 0), skin(y, i * 2.4 + r() * 0.4, 0.86))
  }
  // the star
  p.put('brass', new THREE.OctahedronGeometry(Math.min(0.09, h * 0.045), 0), [0, top + Math.min(0.06, h * 0.03), 0], [0, Math.PI / 4, 0], [1, 1.3, 0.35])
  p.cast = true
}
