// Wall paint per room, as a variant sets it: 'wall:<floor>:<room>' for one room, 'wall:<floor>' for
// the rest of the floor. Rooms with an outline in walls.json are painted inside their outline. The
// open-plan rooms (Hall, Kök, Matplats, Vardagsrum) are only labels in the drawing: their walls are
// shared out by the nearest label in the same open space, as roomAt does, and each key paints only
// its own label's share. Painting a whole open plan means giving every label in it the colour.
// Pure functions only; no three.js here.
import { pointInPolygon, type Building, type ERoom, type P2 } from './building'

const CELL = 0.1

/**
 * The wall-bounded spaces of a floor, as a grid over the footprint: walls are drawn through their
 * openings, so a door separates two spaces and only floor without a wall joins them.
 * Returns the space a point lies in, or −1 in a wall or outside.
 */
function spaces(b: Building, floorIdx: number) {
  const f = b.floors[floorIdx]
  const xs = f.outline.map(p => p[0]), ys = f.outline.map(p => p[1])
  const x0 = Math.min(...xs), y0 = Math.min(...ys)
  const nx = Math.max(1, Math.ceil((Math.max(...xs) - x0) / CELL)), ny = Math.max(1, Math.ceil((Math.max(...ys) - y0) / CELL))
  // −2 free and not yet visited, −1 wall or outside the house
  const id = new Int32Array(nx * ny).fill(-2)
  const centre = (i: number, j: number): P2 => [x0 + (i + 0.5) * CELL, y0 + (j + 0.5) * CELL]
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (!pointInPolygon(centre(i, j), f.outline)) id[j * nx + i] = -1
  for (const w of f.walls) {
    const r = w.thickness / 2 + 0.02
    const dx = w.b[0] - w.a[0], dy = w.b[1] - w.a[1], l2 = dx * dx + dy * dy || 1
    const i0 = Math.max(0, Math.floor((Math.min(w.a[0], w.b[0]) - r - x0) / CELL)), i1 = Math.min(nx - 1, Math.floor((Math.max(w.a[0], w.b[0]) + r - x0) / CELL))
    const j0 = Math.max(0, Math.floor((Math.min(w.a[1], w.b[1]) - r - y0) / CELL)), j1 = Math.min(ny - 1, Math.floor((Math.max(w.a[1], w.b[1]) + r - y0) / CELL))
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const [px, py] = centre(i, j)
      const t = Math.max(0, Math.min(1, ((px - w.a[0]) * dx + (py - w.a[1]) * dy) / l2))
      if (Math.hypot(px - w.a[0] - t * dx, py - w.a[1] - t * dy) <= r) id[j * nx + i] = -1
    }
  }
  // flood fill, four neighbours so a diagonal wall does not leak
  let n = 0
  const queue = new Int32Array(nx * ny)
  for (let k = 0; k < id.length; k++) {
    if (id[k] !== -2) continue
    let head = 0, tail = 0
    queue[tail++] = k
    id[k] = n
    while (head < tail) {
      const c = queue[head++], i = c % nx, j = (c - i) / nx
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = i + di, bb = j + dj
        if (a < 0 || bb < 0 || a >= nx || bb >= ny) continue
        const m = bb * nx + a
        if (id[m] === -2) { id[m] = n; queue[tail++] = m }
      }
    }
    n++
  }
  return (p: P2) => {
    const i = Math.floor((p[0] - x0) / CELL), j = Math.floor((p[1] - y0) / CELL)
    return i < 0 || j < 0 || i >= nx || j >= ny ? -1 : id[j * nx + i]
  }
}

export interface WallPaint {
  /** true when no room has a colour of its own, so every wall face of the floor has the same paint */
  uniform: boolean
  /** Paint at p, a point just off a wall face; n points from the face into the room. undefined = default white */
  at: (p: P2, n: P2) => string | undefined
}

// the walls and the openings of a floor ask for the same building
const cache = new WeakMap<Building, WallPaint[]>()

export function wallPaint(b: Building, floorIdx: number): WallPaint {
  let list = cache.get(b)
  if (!list) cache.set(b, (list = []))
  return (list[floorIdx] ??= makeWallPaint(b, floorIdx))
}

function makeWallPaint(b: Building, floorIdx: number): WallPaint {
  const f = b.floors[floorIdx]
  const whole = b.materials[`wall:${f.name}`] || undefined
  const own = (r: ERoom) => b.materials[`wall:${f.name}:${r.name}`] || undefined
  if (!f.rooms.some(own)) return { uniform: true, at: () => whole }
  const open = f.rooms.filter(r => !r.polygon)
  const spaceAt = spaces(b, floorIdx)
  const labelSpace = open.map(r => spaceAt(r.at))
  return {
    uniform: false,
    at: (p, n) => {
      if (!pointInPolygon(p, f.outline)) return whole
      const poly = f.rooms.find(r => r.polygon && pointInPolygon(p, r.polygon))
      if (poly) return own(poly) ?? whole
      // the point may sit in a grid cell that a wall corner touches: step on into the room
      let s = -1
      for (let k = 0; k < 4 && s < 0; k++) s = spaceAt([p[0] + n[0] * k * CELL, p[1] + n[1] * k * CELL])
      let near = -1, nd = Infinity
      open.forEach((r, i) => {
        const d = Math.hypot(r.at[0] - p[0], r.at[1] - p[1])
        if ((s < 0 || labelSpace[i] === s) && d < nd) { nd = d; near = i }
      })
      return (near >= 0 ? own(open[near]) : undefined) ?? whole
    },
  }
}
