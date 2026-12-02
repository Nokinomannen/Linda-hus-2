// Roof bodies as planes, and the ceiling height they give indoors. Pure functions.
//
// A roof body is convex: its outer surface is the lowest of a few planes. Each plane rises from
// one side of the body's outline. Two bodies that overlap (the wings of an L-shaped house, a
// dormer on the main roof) form the union of their volumes: the higher surface wins.
import { add, deg2rad, dot, mul, perp, pointInPolygon, sub } from './geometry'
import type { HouseModel, Level, P2, RoofBody } from './types'

export interface RoofPlane {
  /** a point on the line where the plane starts */
  origin: P2
  /** unit vector in plan pointing uphill */
  up: P2
  /** z of the plane along the origin line */
  z0: number
  /** rise per metre: tan(pitch) */
  slope: number
}

export const planeZ = (pl: RoofPlane, p: P2) => pl.z0 + dot(sub(p, pl.origin), pl.up) * pl.slope

/** The body's extent along its ridge direction (r) and across it (v, to the left of r). */
export function roofAxes(body: Pick<RoofBody, 'outline' | 'ridgeDeg'>) {
  const a = deg2rad(body.ridgeDeg)
  const r: P2 = [Math.cos(a), Math.sin(a)]
  const v = perp(r)
  let rMin = Infinity, rMax = -Infinity, vMin = Infinity, vMax = -Infinity
  for (const p of body.outline) {
    const pr = dot(p, r), pv = dot(p, v)
    if (pr < rMin) rMin = pr
    if (pr > rMax) rMax = pr
    if (pv < vMin) vMin = pv
    if (pv > vMax) vMax = pv
  }
  const at = (pr: number, pv: number): P2 => add(mul(r, pr), mul(v, pv))
  return { r, v, rMin, rMax, vMin, vMax, at }
}

/** The planes whose lowest value at a point is the outer roof surface there. */
export function roofPlanes(body: RoofBody): RoofPlane[] {
  const ax = roofAxes(body)
  const rMid = (ax.rMin + ax.rMax) / 2, vMid = (ax.vMin + ax.vMax) / 2
  const slope = Math.tan(deg2rad(body.pitchDeg))
  const z0 = body.eaveHeight
  const right: RoofPlane = { origin: ax.at(rMid, ax.vMin), up: ax.v, z0, slope }
  const left: RoofPlane = { origin: ax.at(rMid, ax.vMax), up: mul(ax.v, -1), z0, slope }
  const start: RoofPlane = { origin: ax.at(ax.rMin, vMid), up: ax.r, z0, slope }
  const end: RoofPlane = { origin: ax.at(ax.rMax, vMid), up: mul(ax.r, -1), z0, slope }

  switch (body.shape) {
    case 'flat':
      return [{ ...right, slope: 0 }]
    case 'shed':
      return [body.lowSide === 'left' ? left : right]
    case 'gable':
      return body.hippedEnds ? [right, left, start, end] : [right, left]
    case 'hip':
      return [right, left, start, end]
    case 'mansard': {
      const sides = body.hippedEnds ? [right, left, start, end] : [right, left]
      const upper = Math.tan(deg2rad(body.upperPitchDeg ?? body.pitchDeg / 2))
      const breakZ = body.breakHeight ?? z0
      // the upper plane passes through the line where the lower one reaches breakZ
      const run = slope > 1e-9 ? (breakZ - z0) / slope : 0
      return [...sides, ...sides.map(s => ({ ...s, z0: breakZ - run * upper, slope: upper }))]
    }
  }
}

/** z of the outer roof surface over a plan point, wherever the point is. */
export function roofSurfaceZ(body: RoofBody, p: P2): number {
  let z = Infinity
  for (const pl of roofPlanes(body)) z = Math.min(z, planeZ(pl, p))
  return z
}

/** z of the highest point of the body. */
export function ridgeHeight(body: RoofBody): number {
  const ax = roofAxes(body)
  if (body.shape === 'shed') {
    return body.eaveHeight + (ax.vMax - ax.vMin) * Math.tan(deg2rad(body.pitchDeg))
  }
  return roofSurfaceZ(body, ax.at((ax.rMin + ax.rMax) / 2, (ax.vMin + ax.vMax) / 2))
}

/**
 * How far in from the main roof's facade line the ridge of a gable dormer runs before it meets the
 * main slope, for a dormer whose ridge is square to the main ridge and whose front stands on that
 * facade line. The dormer's outline must reach at least this far in (a little more does no harm:
 * the two roofs are trimmed against each other).
 */
export function dormerDepth(main: Pick<RoofBody, 'eaveHeight' | 'pitchDeg'>, dormer: { eaveHeight: number; pitchDeg: number; width: number }): number {
  const ridge = dormer.eaveHeight + (dormer.width / 2) * Math.tan(deg2rad(dormer.pitchDeg))
  const slope = Math.tan(deg2rad(main.pitchDeg))
  return slope > 1e-9 ? Math.max(0, (ridge - main.eaveHeight) / slope) : Infinity
}

/** The ridge in plan, or null for a flat roof. For a shed roof it is the high edge. */
export function ridgeLine(body: RoofBody): [P2, P2] | null {
  if (body.shape === 'flat') return null
  const ax = roofAxes(body)
  if (body.shape === 'shed') {
    const pv = body.lowSide === 'left' ? ax.vMin : ax.vMax
    return [ax.at(ax.rMin, pv), ax.at(ax.rMax, pv)]
  }
  const vMid = (ax.vMin + ax.vMax) / 2
  const half = (ax.vMax - ax.vMin) / 2
  // sloping ends shorten the ridge by the run of the end planes
  const inset = body.shape === 'hip' || body.hippedEnds ? Math.min(half, (ax.rMax - ax.rMin) / 2) : 0
  return [ax.at(ax.rMin + inset, vMid), ax.at(ax.rMax - inset, vMid)]
}

/** True when the body covers the plan point: inside its outline and not in a cut-out. */
export function roofCovers(body: RoofBody, p: P2): boolean {
  return pointInPolygon(p, body.outline) && !body.cutouts.some(c => pointInPolygon(p, c))
}

/**
 * z of the inside ceiling surface that the roof gives over a plan point: the roof surface minus
 * the roof's thickness, capped by a flat ceiling under the ridge where the body has one.
 * null where no roof body covers the point.
 */
export function roofCeilingZ(house: Pick<HouseModel, 'roofBodies'>, p: P2): number | null {
  let z: number | null = null
  for (const body of house.roofBodies) {
    if (!roofCovers(body, p)) continue
    const inside = Math.min(roofSurfaceZ(body, p) - body.thickness, body.ceilingCapZ ?? Infinity)
    if (z === null || inside > z) z = inside
  }
  return z
}

/**
 * Ceiling height above a level's finished floor at a plan point: the level's flat ceiling, or
 * the sloping roof where that is lower. This is how a sloped ceiling under a roof is derived;
 * a room's own `ceiling` mesh (under a stair) is a separate, explicit override.
 */
export function ceilingHeightAt(house: Pick<HouseModel, 'roofBodies'>, level: Pick<Level, 'elevation' | 'ceilingHeight'>, p: P2): number {
  const z = roofCeilingZ(house, p)
  if (z === null) return level.ceilingHeight
  return Math.max(0, Math.min(level.ceilingHeight, z - level.elevation))
}

/** True when some part of the level's flat ceiling is cut by the roof at this point. */
export function isUnderSlope(house: Pick<HouseModel, 'roofBodies'>, level: Pick<Level, 'elevation' | 'ceilingHeight'>, p: P2): boolean {
  return ceilingHeightAt(house, level, p) < level.ceilingHeight - 1e-9
}
