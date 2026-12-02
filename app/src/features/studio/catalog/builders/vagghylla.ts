// Vägghylla: a floating shelf board with a few things on it. The board is the item's height;
// what stands on it reaches a little above.
import type { Builder } from './parts'

export const vagghylla: Builder = (p, s) => {
  const { w, d, h } = s
  const t = Math.min(h, 0.05)
  p.rbox('oak', [-w / 2, w / 2], [h - t, h], [-d / 2, d / 2], 0.004)
  if (w < 0.4) return
  // three books lying, a small pot, a card leaning on the wall
  const bx = -w / 2 + 0.08
  const books = ['paint:#7d6b5d', 'paint:#e4ddd0', 'paint:#7d6b5d']
  books.forEach((m, i) => p.box(m, [bx + i * 0.008, bx + 0.2 - i * 0.01], [h + i * 0.028, h + (i + 1) * 0.028 - 0.002], [-d / 2 + 0.03, Math.min(d / 2 - 0.01, -d / 2 + 0.17)]))
  p.cyl('porcelain', [w / 2 - 0.12, h + 0.045, 0], 0.045, 0.09, 'y', 0.035, 16)
  p.sphere('leaf', [w / 2 - 0.12, h + 0.13, 0], 0.05)
  p.obox('paint:#e4ddd0', [0.13, 0.18, 0.01], [0.04, h + 0.088, -d / 2 + 0.03], [-0.16, 0, 0])
}
