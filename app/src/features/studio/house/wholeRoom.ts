// "Visa hela rummet" (spec 2.4.2): offered once she has turned or zoomed the room herself and less
// than 60% of its floor is left in the free part of the picture. Pure: the page projects the points.
import { add, mul, sub, type P2 } from '../../../engine/building'
import { centroidOf } from '../../../engine/garden'

/** The share of the floor that must stay in sight; below it the plate is offered. */
export const WHOLE_SHARE = 0.6

/** The room's floor outline drawn in a little (8%), sampled four times along every edge. */
export function floorSamples(poly: P2[]): P2[] {
  const c = centroidOf(poly)
  return poly.flatMap((p, i) => {
    const q = poly[(i + 1) % poly.length]
    return [0, 0.25, 0.5, 0.75].map(t => add(c, mul(sub(add(p, mul(sub(q, p), t)), c), 0.92)))
  })
}

/** The share of the projected points (null: behind the camera) inside the free rectangle. */
export function shareInside(screen: (readonly [number, number] | null)[], free: { l: number; t: number; r: number; b: number }): number {
  if (!screen.length) return 1
  const inside = screen.filter(s => !!s && s[0] >= free.l && s[0] <= free.r && s[1] >= free.t && s[1] <= free.b).length
  return inside / screen.length
}

/** Whether to offer "Visa hela rummet". */
export const offerWhole = (share: number, movedByHand: boolean) => movedByHand && share < WHOLE_SHARE
