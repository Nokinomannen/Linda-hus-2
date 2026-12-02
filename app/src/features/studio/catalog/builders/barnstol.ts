// Barnstol: a high chair with splayed legs, a tray and a footrest.
import { stick, type Builder } from './parts'

export const barnstol: Builder = (p, s) => {
  const { w, d, h } = s
  const seat = Math.min(0.56, h * 0.62), sw = w * 0.64, sd = d * 0.6
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    stick(p, 'oak', [sx * (w / 2 - 0.02), 0.006, sz * (d / 2 - 0.02)], [sx * sw * 0.42, seat, sz * sd * 0.42], 0.016)
  }
  p.rbox('whiteLacq', [-sw / 2, sw / 2], [seat - 0.02, seat + 0.01], [-sd / 2, sd / 2], 0.01)
  p.rbox('whiteLacq', [-sw / 2, sw / 2], [seat, h], [-sd / 2 - 0.01, -sd / 2 + 0.02], 0.01)
  for (const sx of [-1, 1]) p.rbox('whiteLacq', [sx * sw / 2 - 0.012, sx * sw / 2 + 0.012], [seat, seat + 0.16], [-sd / 2, sd / 2], 0.006)
  p.rbox('whiteLacq', [-sw / 2 - 0.03, sw / 2 + 0.03], [seat + 0.16, seat + 0.18], [0, Math.min(d / 2, sd / 2 + 0.12)], 0.008)
  // footrest and a stretcher between the front legs
  const fy = seat * 0.5, fz = d / 2 - 0.02 - (d / 2 - 0.02 - sd * 0.42) * 0.5
  p.box('oak', [-w / 2 + 0.06, w / 2 - 0.06], [fy - 0.01, fy + 0.01], [fz - 0.05, fz + 0.03])
}
