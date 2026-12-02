// A Mediterranean terrace: an open, spreading deciduous tree, a wrought-iron table with a mosaic
// top, folding iron chairs and a bench, a large terracotta pot with a plant, an iron gate in its
// frame, a lamp post and a statue on a brick pillar. Shapes are illustration at the scale of real
// products; nothing here is measured from one.
import * as THREE from 'three'
import { col } from './common'
import { rng, stick, type Builder, type PartsLike, type V3 } from './parts'

/** A tapered round limb from a (radius ra) to b (radius rb). */
function limb(p: PartsLike, mat: string, a: V3, b: V3, ra: number, rb: number, seg = 7) {
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b)
  const L = va.distanceTo(vb)
  if (L < 1e-3) return
  const g = new THREE.CylinderGeometry(rb, ra, L, seg, 1, false)
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize()))
  const m = va.add(vb).multiplyScalar(0.5)
  g.translate(m.x, m.y, m.z)
  p.add(mat, g)
}

/** A loose cluster of leaves: a flattened, slightly lumpy blob. */
function leaves(p: PartsLike, mat: string, c: V3, r: number, flat: number, r1: () => number) {
  const g = new THREE.IcosahedronGeometry(1, 1)
  const pos = g.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const k = 0.75 + 0.45 * r1()
    pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k, pos.getZ(i) * k)
  }
  g.computeVertexNormals()
  p.put(mat, g, c, [0, r1() * Math.PI, 0], [r, r * flat, r])
}

/**
 * Lövträd, glest: an old open tree as on a southern terrace (mulberry, lime, plane): a bare trunk
 * that forks low, three or four crooked limbs spreading wide, thinner branches and loose clusters
 * of leaves at their ends, so the sky shows through and the trunk and limbs are seen.
 */
export const lovtradOppet: Builder = (p, s) => {
  const { w, d, h } = s
  const r1 = rng(s.seed + 17)
  const rx = w / 2, rz = d / 2
  const k = Math.min(1, h / 7)
  const fork = h * (0.26 + 0.06 * r1())
  const lean: V3 = [(r1() - 0.5) * 0.12 * rx, fork, (r1() - 0.5) * 0.12 * rz]
  const bend: V3 = [lean[0] * 0.4 + (r1() - 0.5) * 0.12, fork * 0.5, lean[2] * 0.4 + (r1() - 0.5) * 0.12]
  limb(p, 'trunk', [0, 0.03, 0], bend, 0.15 * k, 0.13 * k, 9)
  limb(p, 'trunk', bend, lean, 0.13 * k, 0.11 * k, 9)
  // trunk and canopy: the tree's wood and crown, which dissolve together near the eye (engine/treeFade.tsx)
  const greens = [`canopy:${col(s.colour, '#93b34a')}`, `canopy:${col(s.accent, '#6e9038')}`]
  const n = 4
  const a0 = r1() * Math.PI * 2
  // leaf clusters scale with the crown, so a small tree is not all lumps
  const lr = Math.min(1, Math.min(w, d) / 5)
  const clamp = (v: V3, m: number): V3 => [Math.max(-rx + m, Math.min(rx - m, v[0])), Math.min(h - m * 0.5, v[1]), Math.max(-rz + m, Math.min(rz - m, v[2]))]
  const crown = (c: V3, r: number, t: number) => leaves(p, greens[t % 2], clamp(c, r * 1.25), r, 0.5, r1)
  for (let i = 0; i < n; i++) {
    const a = a0 + (i / n) * Math.PI * 2 + (r1() - 0.5) * 0.7
    const ca = Math.cos(a), sa = Math.sin(a)
    // a limb in two crooked pieces, spreading out more than up
    const mid: V3 = [lean[0] + ca * rx * (0.32 + 0.1 * r1()), fork + (h - fork) * (0.18 + 0.1 * r1()), lean[2] + sa * rz * (0.32 + 0.1 * r1())]
    const end: V3 = clamp([lean[0] + ca * rx * (0.62 + 0.12 * r1()), fork + (h - fork) * (0.4 + 0.15 * r1()), lean[2] + sa * rz * (0.62 + 0.12 * r1())], 0.4)
    limb(p, 'trunk', lean, mid, 0.085 * k, 0.06 * k)
    limb(p, 'trunk', mid, end, 0.06 * k, 0.035 * k)
    // branches from the limb's end and middle, up and out, each ending in loose clusters of leaves
    for (const [from, count] of [[end, 3], [mid, 2]] as [V3, number][]) {
      for (let j = 0; j < count; j++) {
        const b = a + (r1() - 0.5) * 1.8
        const reach = 0.18 + 0.2 * r1()
        const cr = (0.5 + 0.2 * r1()) * lr
        const tip = clamp([from[0] + Math.cos(b) * rx * reach, from[1] + (h - from[1]) * (0.2 + 0.45 * r1()), from[2] + Math.sin(b) * rz * reach], cr * 1.25)
        limb(p, 'trunk', from, tip, 0.03 * k, 0.012 * k, 5)
        crown(tip, cr, i + j)
        const tw: V3 = [tip[0] + (r1() - 0.5) * 1.2 * lr, tip[1] - (0.1 + 0.3 * r1()) * lr, tip[2] + (r1() - 0.5) * 1.2 * lr]
        stick(p, 'trunk', tip, clamp(tw, 0.4 * lr), 0.01, 4)
        crown(tw, (0.38 + 0.15 * r1()) * lr, i + j + 1)
      }
    }
  }
  p.cast = true
}

/** Bord, mosaik: a wrought-iron table with a top of small glazed tiles in two colours and cream. */
export const bordMosaik: Builder = (p, s) => {
  const { w, d, h } = s
  const top = h - 0.035
  p.box('paint:#d9d2c0', [-w / 2, w / 2], [top, h - 0.008], [-d / 2, d / 2])
  // the tiles: a field of small squares, a border of the accent colour
  const t = 0.1, gap = 0.007
  const nx = Math.floor((w - 0.04) / t), nz = Math.floor((d - 0.04) / t)
  const x0 = -(nx * t) / 2, z0 = -(nz * t) / 2
  const r1 = rng(s.seed + 3)
  const tiles = [`paint:${col(s.colour, '#3f7f8c')}`, `paint:${col(s.accent, '#5e9a6a')}`, 'paint:#e4dcc4']
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const edge = i === 0 || j === 0 || i === nx - 1 || j === nz - 1
    const m = edge ? tiles[1] : tiles[r1() < 0.55 ? 0 : r1() < 0.6 ? 2 : 1]
    p.box(m, [x0 + i * t + gap, x0 + (i + 1) * t - gap], [h - 0.008, h], [z0 + j * t + gap, z0 + (j + 1) * t - gap])
  }
  // iron: a rail under the top and curved legs with a scroll at the foot
  const iron = 'blackSteel'
  p.box(iron, [-w / 2 + 0.03, w / 2 - 0.03], [top - 0.05, top], [-d / 2 + 0.03, -d / 2 + 0.045])
  p.box(iron, [-w / 2 + 0.03, w / 2 - 0.03], [top - 0.05, top], [d / 2 - 0.045, d / 2 - 0.03])
  for (const sx of [-1, 1]) {
    p.box(iron, [sx * (w / 2 - 0.045) - 0.0075, sx * (w / 2 - 0.045) + 0.0075], [top - 0.05, top], [-d / 2 + 0.03, d / 2 - 0.03])
    for (const sz of [-1, 1]) {
      const x = sx * (w / 2 - 0.12), z = sz * (d / 2 - 0.1)
      stick(p, iron, [x, top - 0.02, z], [x - sx * 0.05, top * 0.55, z - sz * 0.04], 0.012, 6)
      stick(p, iron, [x - sx * 0.05, top * 0.55, z - sz * 0.04], [x + sx * 0.02, 0.02, z + sz * 0.02], 0.012, 6)
    }
    // a stretcher with a scroll between the leg pairs
    stick(p, iron, [sx * (w / 2 - 0.15), top * 0.5, -d / 2 + 0.14], [sx * (w / 2 - 0.15), top * 0.5, d / 2 - 0.14], 0.009, 6)
    p.torus(iron, [sx * (w / 2 - 0.15), top * 0.62, 0], 0.08, 0.008, 'z')
  }
  stick(p, iron, [-w / 2 + 0.15, top * 0.5, 0], [w / 2 - 0.15, top * 0.5, 0], 0.009, 6)
  p.cast = true
}

/** Stol, järn: a folding wrought-iron chair with a cushion on the seat and against the back. */
export const stolJarn: Builder = (p, s) => {
  const { w, d, h } = s
  const iron = 'blackSteel', fab = `fab:${col(s.colour, '#efe9dc')}`
  const seat = 0.46
  // the back is at −z, the front at +z
  for (const sx of [-1, 1]) {
    const x = sx * (w / 2 - 0.03)
    stick(p, iron, [x, 0.012, d / 2 - 0.04], [x, h - 0.012, -d / 2 + 0.05], 0.011, 6)
    stick(p, iron, [x, 0.012, -d / 2 + 0.04], [x, seat, d / 2 - 0.08], 0.011, 6)
  }
  p.box(iron, [-w / 2 + 0.03, w / 2 - 0.03], [seat - 0.03, seat - 0.015], [-d / 2 + 0.1, d / 2 - 0.06])
  for (const y of [h - 0.03, seat + 0.18]) stick(p, iron, [-w / 2 + 0.03, y, -d / 2 + 0.06 + (h - y) * 0.12], [w / 2 - 0.03, y, -d / 2 + 0.06 + (h - y) * 0.12], 0.01, 6)
  // lattice in the back
  for (let i = 1; i < 4; i++) {
    const x = -w / 2 + 0.03 + ((w - 0.06) * i) / 4
    stick(p, iron, [x, seat + 0.18, -d / 2 + 0.06 + (h - seat - 0.18) * 0.12], [x, h - 0.03, -d / 2 + 0.06], 0.007, 5)
  }
  p.rbox(fab, [-w / 2 + 0.035, w / 2 - 0.035], [seat - 0.015, seat + 0.05], [-d / 2 + 0.1, d / 2 - 0.05], 0.025, 2)
  p.obox(fab, [w - 0.08, h - seat - 0.18, 0.05], [0, (seat + 0.16 + h) / 2, -d / 2 + 0.1], [-0.12, 0, 0], 0.02, 2)
  p.cast = true
}

/** Bänk, järn: a garden bench with cast-iron ends and wooden slats. */
export const bankJarn: Builder = (p, s) => {
  const { w, d, h } = s
  const iron = 'blackSteel', wood = `paint:${col(s.colour, '#7a5236')}`
  const seat = 0.44
  for (const sx of [-1, 1]) {
    const x = sx * (w / 2 - 0.04)
    stick(p, iron, [x, 0.02, d / 2 - 0.05], [x, seat, d / 2 - 0.08], 0.018, 6)
    stick(p, iron, [x, 0.02, -d / 2 + 0.05], [x, h - 0.02, -d / 2 + 0.03], 0.018, 6)
    stick(p, iron, [x, seat, d / 2 - 0.06], [x, seat, -d / 2 + 0.06], 0.016, 6)
    // the arm, curving down to the front leg
    stick(p, iron, [x, seat + 0.22, -d / 2 + 0.06], [x, seat + 0.2, d / 2 - 0.12], 0.014, 6)
    stick(p, iron, [x, seat + 0.2, d / 2 - 0.12], [x, seat, d / 2 - 0.08], 0.014, 6)
    stick(p, iron, [x, 0.08, d / 2 - 0.06], [x, 0.08, -d / 2 + 0.06], 0.012, 6)
  }
  for (let i = 0; i < 5; i++) {
    const z = d / 2 - 0.07 - i * ((d - 0.14) / 4.5)
    p.box(wood, [-w / 2 + 0.02, w / 2 - 0.02], [seat, seat + 0.025], [z - 0.03, z + 0.03])
  }
  for (let i = 0; i < 3; i++) {
    const y = seat + 0.12 + i * 0.12
    p.box(wood, [-w / 2 + 0.02, w / 2 - 0.02], [y, y + 0.07], [-d / 2 + 0.02, -d / 2 + 0.045])
  }
  p.cast = true
}

/** Kruka, terrakotta: a large flared terracotta pot with a garland rim and a bushy plant in flower. */
export const krukaTerrakotta: Builder = (p, s) => {
  const { w, d, h } = s
  const r = Math.min(w, d) / 2
  const potH = Math.min(h * 0.55, r * 1.5)
  const pot = `paint:${col(s.colour, '#b8683f')}`
  p.lathe(pot, [[0.001, 0], [r * 0.62, 0], [r * 0.7, potH * 0.25], [r * 0.9, potH * 0.82], [r, potH * 0.88], [r, potH], [r * 0.9, potH], [0.001, potH * 0.96]], [0, 0, 0], [1, 1, 1], 20)
  p.cyl(pot, [0, potH * 0.55, 0], r * 0.86, 0.05, 'y', r * 0.86, 20)
  p.cyl('soil', [0, potH - 0.02, 0], r * 0.88, 0.02, 'y', r * 0.88, 16)
  const r1 = rng(s.seed + 11)
  const greens = 'crown:#5a7d34'
  const top = h - potH
  for (let i = 0; i < 7; i++) {
    const a = r1() * Math.PI * 2, q = r1() * r * 0.55
    leaves(p, greens, [Math.cos(a) * q, potH + top * (0.3 + 0.4 * r1()), Math.sin(a) * q], Math.min(r * 0.55, top * 0.35) * (0.8 + 0.4 * r1()), 0.8, r1)
  }
  const flowers = `paint:${col(s.accent, '#d2508c')}`
  for (let i = 0; i < 9; i++) {
    const a = r1() * Math.PI * 2, q = r * (0.25 + 0.5 * r1())
    p.sphere(flowers, [Math.cos(a) * q, potH + top * (0.45 + 0.45 * r1()), Math.sin(a) * q], 0.045 + 0.02 * r1())
  }
  p.cast = true
}

/** Grind, järn: a pair of wrought-iron gate leaves with scrolls, in a painted steel frame with a beam over it. */
export const grindJarn: Builder = (p, s) => {
  const { w, d, h } = s
  const frame = `paint:${col(s.colour, '#4e7a5e')}`, iron = 'blackSteel'
  const post = 0.08, gateTop = Math.min(h - 0.3, 1.9)
  for (const sx of [-1, 1]) p.box(frame, [sx * (w / 2 - post / 2) - post / 2, sx * (w / 2 - post / 2) + post / 2], [0, h], [-post / 2, post / 2])
  p.box(frame, [-w / 2, w / 2], [h - 0.1, h], [-d / 2, d / 2])
  const inner = w / 2 - post
  for (const side of [-1, 1]) {
    const x0 = side < 0 ? -inner : 0.01, x1 = side < 0 ? -0.01 : inner
    for (const y of [0.08, 0.95, gateTop]) p.box(iron, [x0, x1], [y - 0.02, y + 0.02], [-0.015, 0.015])
    p.box(iron, [x0, x0 + 0.03], [0.06, gateTop + 0.02], [-0.015, 0.015])
    p.box(iron, [x1 - 0.03, x1], [0.06, gateTop + 0.02], [-0.015, 0.015])
    const n = Math.max(3, Math.round((x1 - x0) / 0.12))
    for (let i = 1; i < n; i++) {
      const x = x0 + ((x1 - x0) * i) / n
      p.box(iron, [x - 0.008, x + 0.008], [0.1, gateTop], [-0.008, 0.008])
    }
    // scrolls in the upper panel
    const m = (x0 + x1) / 2
    for (const dx of [-0.25, 0, 0.25]) p.torus(iron, [m + dx * (x1 - x0), (0.95 + gateTop) / 2, 0], Math.min(0.13, (gateTop - 0.95) / 2 - 0.03), 0.008, 'z')
  }
  p.cast = true
}

/** Lyktstolpe: a painted lamp post with a square lantern under a pointed cap. */
export const lyktstolpe: Builder = (p, s) => {
  const { w, d, h } = s
  const paint = `paint:${col(s.colour, '#3f6e55')}`
  const r = Math.min(w, d) / 2
  p.cyl(paint, [0, 0.12, 0], r * 0.55, 0.24, 'y', r * 0.7, 12)
  const lh = Math.min(0.5, h * 0.17), ly = h - lh - 0.12
  // the pole from the base up into the lantern's foot
  p.cyl(paint, [0, (0.2 + ly) / 2, 0], 0.035, ly - 0.2, 'y', 0.045, 10)
  p.cyl(paint, [0, ly - 0.03, 0], r * 0.5, 0.06, 'y', r * 0.3, 4)
  p.cyl('glow:#fbf1d8', [0, ly + lh / 2, 0], r * 0.62, lh, 'y', r * 0.45, 4)
  p.cyl(paint, [0, ly + lh + 0.06, 0], 0.01, 0.12, 'y', r * 0.95, 4)
  p.cyl(paint, [0, h - 0.02, 0], 0.012, 0.04, 'y', 0.012, 6)
  p.light = [0, ly + lh / 2, 0]
  p.cast = true
}

/** Staty på pelare: a small garden statue of a standing figure on a brick pillar with a stone cap. */
export const statyPelare: Builder = (p, s) => {
  const { w, d, h } = s
  const pw = Math.min(w, d) * 0.9
  const pillar = Math.max(0.5, h * 0.48)
  p.box(`paint:${col(s.colour, '#a55c3d')}`, [-pw / 2, pw / 2], [0, pillar - 0.06], [-pw / 2, pw / 2])
  p.box('stone', [-pw / 2 - 0.02, pw / 2 + 0.02], [pillar - 0.06, pillar], [-pw / 2 - 0.02, pw / 2 + 0.02])
  const fig = h - pillar, marble = 'paint:#e6e1d6'
  const rr = pw * 0.42
  // a figure in a long robe: a lathe for the body, a head, an arm held across
  p.lathe(marble, [[0.001, 0], [rr * 0.7, 0], [rr * 0.75, fig * 0.04], [rr * 0.55, fig * 0.1], [rr * 0.5, fig * 0.45], [rr * 0.42, fig * 0.62], [rr * 0.48, fig * 0.72], [rr * 0.3, fig * 0.82], [0.001, fig * 0.84]], [0, pillar, 0], [1, 1, 0.8], 14)
  p.sphere(marble, [0, pillar + fig * 0.9, 0.01], fig * 0.075)
  stick(p, marble, [-rr * 0.45, pillar + fig * 0.74, 0.02], [rr * 0.2, pillar + fig * 0.6, rr * 0.4], fig * 0.04, 6)
  p.cast = true
}
