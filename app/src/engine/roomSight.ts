// What stands between the room camera and the room's floor outside the house: the ground on a
// slope, a terrace pad higher than the room, a retaining wall. Seen past them from too low a tilt,
// the room disappears under paving or grass. This works out, for every heading and distance round
// a room, the lowest tilt from which the whole floor can be seen past the ground, so the camera can
// rise over a terrace when she turns towards it, and so a first view is never one into the ground.
// Pure geometry: no React, no three.js. Headings and scene points as in roomCam.
import { pointSegment, type P2 } from '../core/geometry/geometry'
import { terrainField } from '../core/geometry/terrain'
import { pointInPolygon, type Building } from './building'
import { offsetPolygon, orbitPosition, signedArea, type V3 } from './roomCam'

/** The raster of the ground round the house: cell size (m) and how far past the house it reaches. */
const CELL = 0.3
const MARGIN = 14
/** The tilts tried, from LOW up to TOP in STEP steps; past TOP a room is left as seen from TOP. */
const LOW = 20, TOP = 82, STEP = 2
/** The headings (every HSTEP°) and the distances (m) the table holds. */
const HSTEP = 5
export const SIGHT_DISTS = [3, 4.5, 6.5, 9, 12, 16, 22, 30]

/** Highest ground (or retaining wall top) per cell round the house, -Infinity inside the house. */
interface Raster { x0: number; y0: number; nx: number; ny: number; h: Float32Array; max: number }

const r2 = (v: number) => Math.round(v * 100)
/** What the raster depends on: the house's outline and the terrain (an edit of the furniture rebuilds the building, not these). */
function groundKey(b: Building): string {
  const t = b.site?.terrain
  const poly = (q: P2[]) => q.map(p => `${r2(p[0])},${r2(p[1])}`).join(' ')
  return [poly(b.footprint), ...b.floors.map(f => poly(f.outline)),
    t ? `${t.pads.map(p => `${p.z}:${poly(p.polygon)}`).join(';')}|${t.walls.map(w => `${w.top}:${poly(w.path)}`).join(';')}|${t.grid ? `${t.grid.nx}x${t.grid.ny}` : ''}` : 'flat'].join('#')
}
let rasterMemo: { key: string; r: Raster | null } | null = null
/** The ground round the house as a raster, kept while the house and the terrain stay the same; null without a terrain (flat ground blocks nothing). */
export function groundRaster(b: Building): Raster | null {
  const key = groundKey(b)
  if (rasterMemo?.key === key) return rasterMemo.r
  const t = b.site?.terrain
  let r: Raster | null = null
  if (t && (t.pads.length || t.walls.length || t.grid)) {
    const field = terrainField(t)
    const x0 = b.bbox.minX - MARGIN, y0 = b.bbox.minY - MARGIN
    const nx = Math.ceil((b.bbox.maxX - b.bbox.minX + 2 * MARGIN) / CELL), ny = Math.ceil((b.bbox.maxY - b.bbox.minY + 2 * MARGIN) / CELL)
    const h = new Float32Array(nx * ny)
    // the house's lowest floor covers the ground under it; an upper floor that reaches out over a
    // terrace on the slope does not: in a room downstairs it is lifted away and the terrace shows
    const foot = b.footprint.length > 2 ? b.footprint : null
    const outlines = b.floors.slice(0, 1).map(f => f.outline).filter(o => o.length > 2)
    const inHouse = (p: P2) => (foot ? pointInPolygon(p, foot) : false) || outlines.some(o => pointInPolygon(p, o))
    let max = -Infinity
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const p: P2 = [x0 + (i + 0.5) * CELL, y0 + (j + 0.5) * CELL]
      const v = inHouse(p) ? -Infinity : field.heightAt(p)
      h[j * nx + i] = v
      if (v > max) max = v
    }
    // retaining walls stand up to their top and parapet, over the ground on both sides
    for (const w of t.walls) {
      const top = w.top + (w.parapet ?? 0), half = (w.thickness ?? 0.3) / 2 + CELL / 2
      for (let k = 0; k + 1 < w.path.length; k++) {
        const a = w.path[k], c = w.path[k + 1]
        const i0 = Math.max(0, Math.floor((Math.min(a[0], c[0]) - half - x0) / CELL)), i1 = Math.min(nx - 1, Math.ceil((Math.max(a[0], c[0]) + half - x0) / CELL))
        const j0 = Math.max(0, Math.floor((Math.min(a[1], c[1]) - half - y0) / CELL)), j1 = Math.min(ny - 1, Math.ceil((Math.max(a[1], c[1]) + half - y0) / CELL))
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const n = j * nx + i
          if (h[n] === -Infinity) continue
          if (pointSegment([x0 + (i + 0.5) * CELL, y0 + (j + 0.5) * CELL], a, c).d <= half && top > h[n]) { h[n] = top; if (top > max) max = top }
        }
      }
    }
    r = { x0, y0, nx, ny, h, max }
  }
  rasterMemo = { key, r }
  return r
}

/** The points of a room's floor that must be seen: its outline drawn in a little, the middles of its edges, and its middle. */
export function floorSamples(poly: P2[], level: number, middle: P2): V3[] {
  const small = Math.abs(signedArea(poly)) < 4
  const inner = offsetPolygon(poly, small ? -0.15 : -0.3)
  const pts: P2[] = [middle]
  for (let i = 0; i < inner.length; i++) {
    const p = inner[i], q = inner[(i + 1) % inner.length]
    pts.push(p, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2])
  }
  return pts.map(p => [p[0], level + 0.05, -p[1]] as V3)
}

/** How many of the points the ground hides from a camera at `cam`. */
export function hiddenCount(r: Raster, pts: V3[], cam: V3): number {
  let n = 0
  for (const p of pts) {
    const dx = cam[0] - p[0], dz = cam[2] - p[2], dy = cam[1] - p[1]
    const L = Math.hypot(dx, dz)
    if (L < 1e-6) continue
    const steps = Math.ceil(L / (CELL * 0.8))
    for (let s = 1; s <= steps; s++) {
      const k = s / steps
      const y = p[1] + dy * k
      if (y > r.max) break
      const x = p[0] + dx * k, py = -(p[2] + dz * k)
      const i = Math.floor((x - r.x0) / CELL), j = Math.floor((py - r.y0) / CELL)
      if (i < 0 || j < 0 || i >= r.nx || j >= r.ny) break
      if (r.h[j * r.nx + i] > y) { n++; break }
    }
  }
  return n
}

/** The lowest tilt (LOW..TOP) from which the ground hides none of the points, at a heading and distance; TOP when none does. */
export function sightElevation(r: Raster, pts: V3[], pivot: V3, heading: number, dist: number): number {
  for (let e = LOW; e <= TOP; e += STEP) if (hiddenCount(r, pts, orbitPosition(pivot, heading, e, dist)) === 0) return e
  return TOP
}

/**
 * The lowest tilt to see a room past the ground, for any heading and distance: a table over
 * headings (every 5°) and distances (SIGHT_DISTS), widened and smoothed over the headings so the
 * camera rises and sinks gently as she turns, read with linear interpolation. Null when the ground
 * never hides the room (flat ground, or a room high above it).
 */
export function sightTable(b: Building, poly: P2[], level: number, pivot: V3, middle: P2): ((heading: number, dist: number) => number) | null {
  const r = groundRaster(b)
  if (!r || r.max < level + 0.1) return null
  const pts = floorSamples(poly, level, middle)
  const nh = 360 / HSTEP
  const rows = SIGHT_DISTS.map(d => {
    const raw = Array.from({ length: nh }, (_, i) => sightElevation(r, pts, pivot, i * HSTEP, d))
    // widened by 10° to each side, then averaged over 10° to each side: never under the raw need,
    // and a terrace makes the camera rise over some 30° of turning, not all at once
    const wide = raw.map((_, i) => Math.max(...[-2, -1, 0, 1, 2].map(k => raw[(i + k + nh) % nh])))
    return wide.map((_, i) => [-2, -1, 0, 1, 2].reduce((s, k) => s + wide[(i + k + nh) % nh], 0) / 5)
  })
  if (rows.every(row => row.every(e => e <= LOW))) return null
  return (heading: number, dist: number) => {
    const hh = (((heading % 360) + 360) % 360) / HSTEP
    const i0 = Math.floor(hh) % nh, i1 = (i0 + 1) % nh, u = hh - Math.floor(hh)
    const at = (row: number[]) => row[i0] * (1 - u) + row[i1] * u
    const D = SIGHT_DISTS
    if (dist <= D[0]) return at(rows[0])
    if (dist >= D[D.length - 1]) return at(rows[D.length - 1])
    let k = 0
    while (dist > D[k + 1]) k++
    const v = (dist - D[k]) / (D[k + 1] - D[k])
    return at(rows[k]) * (1 - v) + at(rows[k + 1]) * v
  }
}

/** The tilt the ground leaves free below which nothing needs to change. */
export const SIGHT_LOW = LOW

let tables: { key: string; m: Map<string, ((heading: number, dist: number) => number) | null> } | null = null
/** sightTable for a room by its floor and data name, kept while the house, the terrain and the room stay the same. */
export function roomSight(b: Building, floor: number, poly: P2[], pivot: V3, middle: P2, name: string) {
  const gk = groundKey(b)
  if (tables?.key !== gk) tables = { key: gk, m: new Map() }
  const k = `${floor}|${name}|${poly.map(p => `${r2(p[0])},${r2(p[1])}`).join(' ')}|${r2(pivot[1])}`
  if (!tables.m.has(k)) tables.m.set(k, sightTable(b, poly, b.floors[floor].level, pivot, middle))
  return tables.m.get(k)!
}

/** How much higher than its own tilt a room's first view may have to rise before another heading is taken. */
export const SIGHT_SLACK = 6

/**
 * The heading to land on: `want` when the ground leaves the room in sight from it (at most
 * SIGHT_SLACK over the tilt `base` gives), else the room's first heading, else the heading
 * nearest to that one from which it is.
 */
export function clearHeading(lift: ((h: number, d: number) => number) | null, want: number, first: number, dist: number, base: number): number {
  if (!lift) return want
  const ok = (h: number) => lift(h, dist) <= base + SIGHT_SLACK
  if (ok(want)) return want
  if (ok(first)) return first
  let best = first, bestNeed = Infinity
  for (let k = 1; k < 24; k++) {
    for (const s of [1, -1]) {
      const h = (((first + s * k * 15) % 360) + 360) % 360
      if (ok(h)) return h
      const need = lift(h, dist)
      if (need < bestNeed) { bestNeed = need; best = h }
    }
  }
  return best
}
