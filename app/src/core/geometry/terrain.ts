// The ground as a height field, from what a project's Terrain knows: level pads, retaining walls
// (steps), spot heights and contour lines. Pure: no three.js.
//
//   const field = terrainField(input)
//   field.heightAt([x, y])     the ground height there
//
// Inside a pad the ground is the pad's height (a later pad wins where pads overlap). Elsewhere it
// is linear over a triangulation (Delaunay) of control points: the spots, points along the
// contours, points along the pad edges, and along each retaining wall its top on the high side and
// its foot on the low side. Outside them it takes the nearest points' heights. Pad edges that run along a retaining wall leave it to the wall, so the step stays
// sharp. All heights are in one frame (the caller subtracts any datum before).
import type { P2 } from './geometry'
import { pointSegment } from './geometry'

export interface TerrainInput {
  pads: { polygon: P2[]; z: number }[]
  /** the high side is on the left of the path; thickness: how far the wall reaches into the high side */
  walls: { path: P2[]; top: number; bottom: number; thickness?: number }[]
  spots: { at: P2; z: number }[]
  contours: { path: P2[]; z: number; closed: boolean }[]
  /**
   * A height model under everything (a DEM on a regular grid, rows along +x, then +y). The other
   * inputs then correct it near the house: between them and the grid nodes round them the
   * correction is linear, and it falls to zero a few metres away from them.
   */
  grid?: { origin: P2; step: number; nx: number; ny: number; z: ArrayLike<number> }
}

export interface TerrainField {
  heightAt: (p: P2) => number
  /** index of the pad the point is on, or -1 */
  padAt: (p: P2) => number
  /** lowest and highest height any input names */
  min: number
  max: number
  /** the control points the interpolation uses, for tests and debugging */
  controls: { at: P2; z: number }[]
  /**
   * The surface itself, for drawing: the triangulated control points plus a far ring, so it covers
   * everything round the site. Heights at the vertices are exact; between them it is linear, as
   * heightAt is outside the pads.
   */
  mesh: { points: [number, number, number][]; triangles: [number, number, number][] }
}

export function pointInPolygon(p: P2, poly: P2[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j]
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** Points every `step` metres along a polyline, ends included. */
export function densify(path: P2[], step: number, closed = false): P2[] {
  const pts = closed && path.length > 2 ? [...path, path[0]] : path
  const out: P2[] = []
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1]
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step))
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n])
  }
  if (!closed && pts.length) out.push(pts[pts.length - 1])
  return out
}

/** How close a pad edge must come to a retaining wall to be left to the wall. */
const NEAR_WALL = 0.6
/** How far into the high side a wall's top is sampled (at most), and how far out on the low side its foot. */
const WALL_TOP = 0.3, WALL_FOOT = 0.03
/** How far out the far ring of the surface lies, past everything the terrain names. */
const FAR_RING = 700
/** With a grid: how far round the other inputs their corrections reach, and how near a grid node may come to them. */
const GRID_MARGIN = 30, GRID_CLEAR = 6

/** Bilinear height on a grid, held at its edge outside it. */
export function gridHeight(g: NonNullable<TerrainInput['grid']>, p: P2): number {
  const fx = Math.min(g.nx - 1, Math.max(0, (p[0] - g.origin[0]) / g.step)), fy = Math.min(g.ny - 1, Math.max(0, (p[1] - g.origin[1]) / g.step))
  const i = Math.min(g.nx - 2, Math.floor(fx)), j = Math.min(g.ny - 2, Math.floor(fy))
  const u = fx - i, v = fy - j, k = j * g.nx + i
  return (g.z[k] * (1 - u) + g.z[k + 1] * u) * (1 - v) + (g.z[k + g.nx] * (1 - u) + g.z[k + g.nx + 1] * u) * v
}

export function terrainField(t: TerrainInput): TerrainField {
  const pads = t.pads.filter(p => p.polygon.length > 2)
  const walls = t.walls.filter(w => w.path.length > 1 && w.top >= w.bottom)
  const nearWall = (p: P2) => walls.some(w => w.path.some((a, i) => i + 1 < w.path.length && pointSegment(p, a, w.path[i + 1]).d < NEAR_WALL))

  const controls: { at: P2; z: number }[] = []
  for (const s of t.spots) controls.push({ at: s.at, z: s.z })
  for (const c of t.contours) for (const p of densify(c.path, 3, c.closed)) controls.push({ at: p, z: c.z })
  for (const pad of pads) for (const p of densify(pad.polygon, 1.5, true)) if (!nearWall(p)) controls.push({ at: p, z: pad.z })
  for (const w of walls) {
    for (let i = 0; i + 1 < w.path.length; i++) {
      const a = w.path[i], b = w.path[i + 1]
      const L = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (L < 1e-6) continue
      const left: P2 = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L]
      // the steep band between top and foot lies inside the wall's body, so the wall hides it
      const top = Math.max(0.05, Math.min(WALL_TOP, (w.thickness ?? WALL_TOP) * 0.8))
      for (const p of densify([a, b], 1)) {
        controls.push({ at: [p[0] + left[0] * top, p[1] + left[1] * top], z: w.top })
        controls.push({ at: [p[0] - left[0] * WALL_FOOT, p[1] - left[1] * WALL_FOOT], z: w.bottom })
      }
    }
  }
  const grid = t.grid && t.grid.nx > 1 && t.grid.ny > 1 && t.grid.step > 0 && t.grid.z.length === t.grid.nx * t.grid.ny ? t.grid : null
  const base = grid ? (p: P2) => gridHeight(grid, p) : () => 0
  const zs = [...controls.map(c => c.z), ...pads.map(p => p.z)]
  if (grid) for (let i = 0; i < grid.z.length; i++) zs.push(grid.z[i])
  const min = zs.length ? zs.reduce((a, b) => Math.min(a, b), Infinity) : 0, max = zs.length ? zs.reduce((a, b) => Math.max(a, b), -Infinity) : 0

  // unique control points, then a triangulation of them: between them the ground is linear. With a
  // grid each control carries its difference from the grid, and the grid nodes round the controls
  // carry none, so the correction ends there.
  const seen = new Map<string, number>()
  const pts: { at: P2; z: number }[] = []
  for (const c of controls) {
    const k = `${Math.round(c.at[0] * 100)},${Math.round(c.at[1] * 100)}`
    if (seen.has(k)) continue
    seen.set(k, pts.length)
    pts.push(grid ? { at: c.at, z: c.z - base(c.at) } : c)
  }
  // the box of grid cells the triangulation covers, in node indices (with a grid)
  let box: [number, number, number, number] | null = null
  // a far ring at the heights of the nearest points, so the surface covers everything round the site
  const ring: { at: P2; z: number }[] = []
  if (grid && pts.length) {
    const xs = pts.map(p => p.at[0]), ys = pts.map(p => p.at[1])
    const cl = (v: number, n: number) => Math.min(n - 1, Math.max(0, v))
    box = [
      cl(Math.floor((Math.min(...xs) - GRID_MARGIN - grid.origin[0]) / grid.step), grid.nx), cl(Math.floor((Math.min(...ys) - GRID_MARGIN - grid.origin[1]) / grid.step), grid.ny),
      cl(Math.ceil((Math.max(...xs) + GRID_MARGIN - grid.origin[0]) / grid.step), grid.nx), cl(Math.ceil((Math.max(...ys) + GRID_MARGIN - grid.origin[1]) / grid.step), grid.ny),
    ]
    const near = (q: P2) => pts.some(c => Math.abs(c.at[0] - q[0]) < GRID_CLEAR && Math.abs(c.at[1] - q[1]) < GRID_CLEAR && Math.hypot(c.at[0] - q[0], c.at[1] - q[1]) < GRID_CLEAR)
    for (let j = box[1]; j <= box[3]; j++) for (let i = box[0]; i <= box[2]; i++) {
      const q: P2 = [grid.origin[0] + i * grid.step, grid.origin[1] + j * grid.step]
      const edge = i === box[0] || i === box[2] || j === box[1] || j === box[3]
      if (edge || !near(q)) ring.push({ at: q, z: 0 })
    }
  } else if (pts.length) {
    const mx = pts.reduce((t, p) => t + p.at[0], 0) / pts.length, my = pts.reduce((t, p) => t + p.at[1], 0) / pts.length
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2
      ring.push({ at: [mx + Math.cos(a) * FAR_RING, my + Math.sin(a) * FAR_RING], z: 0 })
    }
  }
  const tin = triangulate([...pts, ...ring].map(p => p.at))

  const padAt = (p: P2) => {
    for (let i = pads.length - 1; i >= 0; i--) if (pointInPolygon(p, pads[i].polygon)) return i
    return -1
  }
  /** Outside the triangulation: the nearest few points, weighted by inverse distance. */
  const nearest = (p: P2) => {
    if (!pts.length) return 0
    const best: { d2: number; z: number }[] = []
    for (const c of pts) {
      const d2 = (c.at[0] - p[0]) ** 2 + (c.at[1] - p[1]) ** 2
      if (best.length < 6 || d2 < best[best.length - 1].d2) {
        best.push({ d2, z: c.z })
        best.sort((a, b) => a.d2 - b.d2)
        if (best.length > 6) best.pop()
      }
    }
    if (best[0].d2 < 1e-9) return best[0].z
    let sw = 0, sz = 0
    for (const b of best) { const w = 1 / b.d2; sw += w; sz += w * b.z }
    return sz / sw
  }
  if (!grid) for (const r of ring) r.z = nearest(r.at)
  const all = [...pts, ...ring]
  const linear = (p: P2) => {
    const hit = tin.locate(p)
    if (!hit) return grid ? base(p) : nearest(p)
    const [i, j, k, u, v, w] = hit
    return base(p) + all[i].z * u + all[j].z * v + all[k].z * w
  }
  const mesh = { points: all.map(p => [p.at[0], p.at[1], p.z + base(p.at)] as [number, number, number]), triangles: tin.triangles }
  if (grid) {
    // the grid's own cells outside the box the triangulation covers
    const n0 = mesh.points.length
    for (let j = 0; j < grid.ny; j++) for (let i = 0; i < grid.nx; i++) mesh.points.push([grid.origin[0] + i * grid.step, grid.origin[1] + j * grid.step, grid.z[j * grid.nx + i]])
    const inBox = (i: number, j: number) => !!box && i >= box[0] && i + 1 <= box[2] && j >= box[1] && j + 1 <= box[3]
    for (let j = 0; j + 1 < grid.ny; j++) for (let i = 0; i + 1 < grid.nx; i++) {
      if (inBox(i, j)) continue
      const a = n0 + j * grid.nx + i, b = a + 1, c = a + grid.nx, d = c + 1
      mesh.triangles.push([a, b, d], [a, d, c])
    }
  }
  const heightAt = (p: P2) => {
    const k = padAt(p)
    return k >= 0 ? pads[k].z : linear(p)
  }
  return { heightAt, padAt, min, max, controls, mesh }
}

/** Whether a terrain says anything: without pads, walls, spots or contours the ground is flat. */
export const hasTerrain = (t: Partial<TerrainInput> | null | undefined) =>
  !!t && (!!t.grid || !!((t.pads?.length ?? 0) + (t.walls?.length ?? 0) + (t.spots?.length ?? 0) + (t.contours?.length ?? 0)))

// ---------------------------------------------------------------------------------------------
// Delaunay triangulation (Bowyer-Watson) and point location over a bucket grid
// ---------------------------------------------------------------------------------------------

export interface Triangulation {
  triangles: [number, number, number][]
  /** the triangle a point lies in with its barycentric weights, or null outside the hull */
  locate: (p: P2) => [number, number, number, number, number, number] | null
}

export function triangulate(points: P2[]): Triangulation {
  const n = points.length
  if (n < 3) return { triangles: [], locate: () => null }
  const xs = points.map(p => p[0]), ys = points.map(p => p[1])
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys)
  const span = Math.max(maxX - minX, maxY - minY, 1) * 20
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2
  const P: P2[] = [...points, [cx - span, cy - span], [cx + span, cy - span], [cx, cy + span]]
  interface Tri { a: number; b: number; c: number; ux: number; uy: number; r2: number; dead: boolean }
  const make = (a: number, b: number, c: number): Tri => {
    const [ax, ay] = P[a], [bx, by] = P[b], [qx, qy] = P[c]
    const d = 2 * (ax * (by - qy) + bx * (qy - ay) + qx * (ay - by)) || 1e-12
    const ux = ((ax * ax + ay * ay) * (by - qy) + (bx * bx + by * by) * (qy - ay) + (qx * qx + qy * qy) * (ay - by)) / d
    const uy = ((ax * ax + ay * ay) * (qx - bx) + (bx * bx + by * by) * (ax - qx) + (qx * qx + qy * qy) * (bx - ax)) / d
    return { a, b, c, ux, uy, r2: (ax - ux) ** 2 + (ay - uy) ** 2, dead: false }
  }
  let tris: Tri[] = [make(n, n + 1, n + 2)]
  // inserting in a spatial order keeps the cavities small
  const order = points.map((_, i) => i).sort((i, j) => (Math.floor(points[i][0] / 10) - Math.floor(points[j][0] / 10)) || points[i][1] - points[j][1])
  for (const i of order) {
    const [px, py] = P[i]
    const edges = new Map<string, [number, number]>()
    for (const t of tris) {
      if (t.dead || (px - t.ux) ** 2 + (py - t.uy) ** 2 > t.r2 * (1 + 1e-12)) continue
      t.dead = true
      for (const [u, v] of [[t.a, t.b], [t.b, t.c], [t.c, t.a]] as [number, number][]) {
        const k = u < v ? `${u},${v}` : `${v},${u}`
        if (edges.has(k)) edges.delete(k)
        else edges.set(k, [u, v])
      }
    }
    tris = tris.filter(t => !t.dead)
    for (const [u, v] of edges.values()) tris.push(make(u, v, i))
  }
  const triangles = tris.filter(t => t.a < n && t.b < n && t.c < n).map(t => [t.a, t.b, t.c] as [number, number, number])

  // a bucket grid over the hull's box for point location
  const cell = Math.max(2, Math.sqrt(((maxX - minX) * (maxY - minY)) / Math.max(1, triangles.length)) * 2)
  const gx = Math.max(1, Math.ceil((maxX - minX) / cell)), gy = Math.max(1, Math.ceil((maxY - minY) / cell))
  const buckets: number[][] = Array.from({ length: gx * gy }, () => [])
  const bi = (x: number, y: number) => [Math.min(gx - 1, Math.max(0, Math.floor((x - minX) / cell))), Math.min(gy - 1, Math.max(0, Math.floor((y - minY) / cell)))]
  triangles.forEach(([a, b, c], t) => {
    const [x0, y0] = bi(Math.min(P[a][0], P[b][0], P[c][0]), Math.min(P[a][1], P[b][1], P[c][1]))
    const [x1, y1] = bi(Math.max(P[a][0], P[b][0], P[c][0]), Math.max(P[a][1], P[b][1], P[c][1]))
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) buckets[j * gx + i].push(t)
  })
  const locate = (p: P2): [number, number, number, number, number, number] | null => {
    if (p[0] < minX || p[0] > maxX || p[1] < minY || p[1] > maxY) return null
    const [i, j] = bi(p[0], p[1])
    for (const t of buckets[j * gx + i]) {
      const [a, b, c] = triangles[t]
      const [ax, ay] = P[a], [bx, by] = P[b], [qx, qy] = P[c]
      const det = (by - qy) * (ax - qx) + (qx - bx) * (ay - qy)
      if (Math.abs(det) < 1e-12) continue
      const u = ((by - qy) * (p[0] - qx) + (qx - bx) * (p[1] - qy)) / det
      const v = ((qy - ay) * (p[0] - qx) + (ax - qx) * (p[1] - qy)) / det
      const w = 1 - u - v
      if (u >= -1e-9 && v >= -1e-9 && w >= -1e-9) return [a, b, c, u, v, w]
    }
    return null
  }
  return { triangles, locate }
}
