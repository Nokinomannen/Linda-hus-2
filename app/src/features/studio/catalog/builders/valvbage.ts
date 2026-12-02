// Valvbåge: a plastered segmental arch across a room between two pilasters, the wall above it up to
// the ceiling. The item's width is the clear span, its depth the thickness of the arch, its height
// the ceiling over the floor.
import * as THREE from 'three'
import { col } from './common'
import type { Builder } from './parts'

export const valvbage: Builder = (p, s) => {
  const { w, d, h } = s
  const crown = h - Math.min(0.25, h * 0.08)
  const rise = Math.min(0.55, w * 0.14)
  const spring = crown - rise
  // the circle through both springing points and the crown
  const half = w / 2
  const R = (half * half + rise * rise) / (2 * rise)
  const cy = crown - R
  const a0 = Math.asin(Math.min(1, half / R))
  const shape = new THREE.Shape()
  shape.moveTo(-half, spring)
  shape.lineTo(-half, h)
  shape.lineTo(half, h)
  shape.lineTo(half, spring)
  // along the underside of the arch from right to left
  const n = 24
  for (let i = 0; i <= n; i++) {
    const a = -a0 + (2 * a0 * i) / n
    shape.lineTo(R * Math.sin(-a), cy + R * Math.cos(a))
  }
  const g = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false, curveSegments: 4 })
  g.translate(0, 0, -d / 2)
  p.add(`paint:${col(s.colour, '#f2efe8')}`, g)
  p.cast = true
}
