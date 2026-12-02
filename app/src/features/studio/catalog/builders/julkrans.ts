// Julkrans: a Christmas wreath for a door or a wall, a ring of green with red berries and a bow in
// the spec's colour at the bottom. Hangs with its back on the wall; round as you face it.
import * as THREE from 'three'
import { col } from './common'
import { rng, type Builder } from './parts'

export const julkrans: Builder = (p, s) => {
  const { w, d, h } = s
  const r = rng(s.seed || 3)
  const R = Math.min(w, h) / 2
  const tube = Math.min(R * 0.24, d / 2)
  const c: [number, number, number] = [0, h / 2, -d / 2 + tube]
  const ring = new THREE.TorusGeometry(R - tube, tube, 8, 28)
  p.put('leaf', ring, c, [0, 0, 0], [w / (2 * R), h / (2 * R), 1])
  // a second, lighter green ring a little in front, so it reads as twigs and not as a tube
  p.put('leafLight', new THREE.TorusGeometry(R - tube * 1.1, tube * 0.55, 6, 24), [c[0], c[1], c[2] + tube * 0.45], [0, 0, 0.3], [w / (2 * R), h / (2 * R), 1])
  for (let i = 0; i < 9; i++) {
    const a = r() * Math.PI * 2
    const rr = (R - tube) + (r() - 0.5) * tube
    p.put('paint:#a3202a', new THREE.IcosahedronGeometry(0.013, 1), [Math.cos(a) * rr * (w / (2 * R)), c[1] + Math.sin(a) * rr * (h / (2 * R)), c[2] + tube * 0.8])
  }
  // the bow at the bottom: two loops and a knot
  const bow = `fab:${col(s.colour, '#b3262e')}`
  const by = c[1] - (R - tube) * (h / (2 * R))
  const bz = c[2] + tube * 0.9
  p.obox(bow, [R * 0.34, R * 0.22, 0.02], [-R * 0.17, by, bz], [0, 0, 0.35], 0.006)
  p.obox(bow, [R * 0.34, R * 0.22, 0.02], [R * 0.17, by, bz], [0, 0, -0.35], 0.006)
  p.obox(bow, [R * 0.1, R * 0.12, 0.03], [0, by, bz + 0.005], [0, 0, 0], 0.005)
  p.cast = true
}
