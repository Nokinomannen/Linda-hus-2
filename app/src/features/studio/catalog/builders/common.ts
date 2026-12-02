// Small shapes several builders share.
import type { PartsLike, Range } from './parts'

/** The spec's colour, or a calm default when the engine has not picked one. */
export const col = (c: string, fallback: string) => (/^#[0-9a-f]{6}$/i.test(c) ? c : fallback)

/** Four square legs at the corners, `inset` from the edges, from the floor up to `top`. */
export function legs4(p: PartsLike, mat: string, w: number, d: number, top: number, inset = 0.03, t = 0.04) {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * (w / 2 - inset - t / 2), z = sz * (d / 2 - inset - t / 2)
    p.box(mat, [x - t / 2, x + t / 2], [0, top], [z - t / 2, z + t / 2])
  }
}

/** A rectangular frame in the xy plane (a door or mirror frame) between z0 and z1, `fr` wide. */
export function frameXY(p: PartsLike, mat: string, x: Range, y: Range, z: Range, fr: number) {
  p.box(mat, x, [y[1] - fr, y[1]], z)
  p.box(mat, x, [y[0], y[0] + fr], z)
  p.box(mat, [x[0], x[0] + fr], [y[0] + fr, y[1] - fr], z)
  p.box(mat, [x[1] - fr, x[1]], [y[0] + fr, y[1] - fr], z)
}
