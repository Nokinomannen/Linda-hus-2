// Fristående badkar: an oval tub with a thick rim, a drain and an overflow.
import type { Builder } from './parts'

export const badkarFristaende: Builder = (p, s) => {
  const { w, d, h } = s
  const floor = Math.min(0.14, h * 0.25)
  // unit-diameter profile: the outside from the foot to the rim, then the inside down to the floor
  p.lathe('porcelain', [
    [0, 0.0], [0.36, 0.0], [0.42, 0.03], [0.465, h * 0.45], [0.5, h - 0.02], [0.497, h], [0.47, h],
    [0.455, h - 0.03], [0.42, h * 0.5], [0.36, floor + 0.03], [0.28, floor], [0, floor],
  ], [0, 0, 0], [w, 1, d], 40)
  p.cyl('chrome', [0, floor + 0.003, 0], 0.03, 0.006, 'y', 0.03, 16)
  p.cyl('chrome', [w * 0.5 * 0.86, h * 0.72, 0], 0.028, 0.012, 'x', 0.028, 16)
}
