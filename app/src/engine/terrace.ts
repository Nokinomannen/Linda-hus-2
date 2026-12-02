// The home's terrace, worked out from what is there, never from fixed coordinates. `terraceSpot`
// is where people sit (the views use it); `terracePlace` is the terrace as a place of its own, an
// outline on the ground the house build can focus like a room (spec 2.7). Pure functions, no
// three.js.
import { pointInPolygon, type Building, type P2 } from './building'

/** The name the terrace goes by as a place (its key in the room focus, beside the rooms' data names). */
export const TERRACE = 'Terrassen'

/** Garden things one sits at; the first kinds are tables, which a terrace is gathered round. */
const TABLES = new Set(['bord-mosaik', 'matgrupp-ute'])
export const SEATS = new Set(['bord-mosaik', 'matgrupp-ute', 'stol-jarn', 'bank-jarn', 'loungesoffa', 'solstolar', 'parasoll', 'grill'])

/**
 * Where the home's terrace is: the garden table nearest the house with the seats round it, else
 * the seats alone, else a terrace platform of the ground floor, else a deck or paving in the
 * garden. Null when there is none.
 */
export function terraceSpot(b: Building): { at: P2; radius: number } | null {
  const c: P2 = [(b.bbox.minX + b.bbox.maxX) / 2, (b.bbox.minY + b.bbox.maxY) / 2]
  const d = (p: P2) => Math.hypot(p[0] - c[0], p[1] - c[1])
  const ground = b.garden.filter(g => !g.onBalcony)
  const seats = ground.filter(g => SEATS.has(g.type))
  const tables = seats.filter(g => TABLES.has(g.type))
  const anchor = [...(tables.length ? tables : seats)].sort((x, y) => d(x.at) - d(y.at))[0]
  if (anchor) {
    const near = seats.filter(g => Math.hypot(g.at[0] - anchor.at[0], g.at[1] - anchor.at[1]) < 4)
    const at: P2 = [near.reduce((a, g) => a + g.at[0], 0) / near.length, near.reduce((a, g) => a + g.at[1], 0) / near.length]
    const radius = Math.max(1.5, ...near.map(g => Math.hypot(g.at[0] - at[0], g.at[1] - at[1]) + Math.max(...g.size) / 2))
    return { at, radius }
  }
  const pl = groundPlatform(b)
  const deck = ground.filter(g => g.type === 'trädäck' || g.type === 'plattor').sort((x, y) => d(x.at) - d(y.at))[0]
  const poly = pl?.polygon
  if (poly) {
    const at: P2 = [poly.reduce((a, p) => a + p[0], 0) / poly.length, poly.reduce((a, p) => a + p[1], 0) / poly.length]
    return { at, radius: Math.max(1.5, ...poly.map(p => Math.hypot(p[0] - at[0], p[1] - at[1]))) }
  }
  if (deck) return { at: deck.at, radius: Math.max(1.5, Math.hypot(deck.size[0], deck.size[1]) / 2) }
  return null
}

/** A terrace platform of the ground floor, when the project draws one. */
const groundPlatform = (b: Building) => b.platforms.find(p => p.kind === 'terrace' && p.polygon.length > 2 && p.floorLevel < (b.floors[b.entry] ?? b.floors[0]).level + 0.5)

export interface TerracePlace {
  /** its outline on the ground */
  poly: P2[]
  /** the height of its surface */
  level: number
  /** the platform it is, when the project draws the terrace as one: what is put on the terrace is put on it */
  platformId?: string
  /** its middle */
  at: P2
  /** the way from the terrace to the house wall it lies along (unit), for the first look at it */
  toHouse: P2
}

/** The part of a polygon inside a convex polygon (Sutherland and Hodgman); both counter-clockwise or both clockwise. */
export function clipConvex(subject: P2[], clip: P2[]): P2[] {
  let out = subject
  const area = (q: P2[]) => q.reduce((s, p, i) => { const n = q[(i + 1) % q.length]; return s + p[0] * n[1] - n[0] * p[1] }, 0)
  const sign = Math.sign(area(clip)) || 1
  for (let i = 0; i < clip.length && out.length; i++) {
    const a = clip[i], c = clip[(i + 1) % clip.length]
    const inside = (p: P2) => sign * ((c[0] - a[0]) * (p[1] - a[1]) - (c[1] - a[1]) * (p[0] - a[0])) >= -1e-9
    const cut = (p: P2, q: P2): P2 => {
      const ex = c[0] - a[0], ey = c[1] - a[1]
      const dp = ex * (p[1] - a[1]) - ey * (p[0] - a[0]), dq = ex * (q[1] - a[1]) - ey * (q[0] - a[0])
      const t = dp / (dp - dq || 1)
      return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]
    }
    const input = out
    out = []
    for (let k = 0; k < input.length; k++) {
      const p = input[k], q = input[(k + 1) % input.length]
      if (inside(q)) { if (!inside(p)) out.push(cut(p, q)); out.push(q) } else if (inside(p)) out.push(cut(p, q))
    }
  }
  return out
}

const polyArea = (q: P2[]) => Math.abs(q.reduce((s, p, i) => { const n = q[(i + 1) % q.length]; return s + p[0] * n[1] - n[0] * p[1] }, 0)) / 2

const memo = new WeakMap<Building, TerracePlace | null>()

/**
 * The terrace as a place: a terrace platform of the ground floor when there is one; otherwise the
 * ground where people sit (terraceSpot), as a rectangle along the nearest outer wall of the ground
 * floor (from the wall's face out past the seats), cut to the level pad of the terrain it lies on
 * so it never reaches over a retaining wall or into the house. Null when the home has no terrace.
 */
export function terracePlace(b: Building): TerracePlace | null {
  if (memo.has(b)) return memo.get(b) ?? null
  const out = makeTerrace(b)
  memo.set(b, out)
  return out
}

function makeTerrace(b: Building): TerracePlace | null {
  const f0 = b.floors[b.entry] ?? b.floors[0]
  if (!f0) return null
  const pl = groundPlatform(b)
  const centreOf = (q: P2[]): P2 => [q.reduce((a, p) => a + p[0], 0) / q.length, q.reduce((a, p) => a + p[1], 0) / q.length]
  const houseMid: P2 = [(b.bbox.minX + b.bbox.maxX) / 2, (b.bbox.minY + b.bbox.maxY) / 2]
  const towards = (from: P2): P2 => { const dx = houseMid[0] - from[0], dy = houseMid[1] - from[1], l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l] }
  if (pl) {
    const at = centreOf(pl.polygon)
    return { poly: pl.polygon, level: pl.floorLevel, platformId: pl.id, at, toHouse: towards(at) }
  }
  const spot = terraceSpot(b)
  if (!spot) return null
  const R = spot.radius
  // the outer wall it lies along
  let best: { d: number; a: P2; u: P2; n: P2; s: number; half: number } | null = null
  for (const w of f0.walls) {
    if (w.kind !== 'yttervägg') continue
    const L = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1])
    if (L < 0.5) continue
    const u: P2 = [(w.b[0] - w.a[0]) / L, (w.b[1] - w.a[1]) / L]
    const s = Math.max(0, Math.min(L, (spot.at[0] - w.a[0]) * u[0] + (spot.at[1] - w.a[1]) * u[1]))
    const q: P2 = [w.a[0] + u[0] * s, w.a[1] + u[1] * s]
    const d = Math.hypot(spot.at[0] - q[0], spot.at[1] - q[1])
    const side = (spot.at[0] - q[0]) * -u[1] + (spot.at[1] - q[1]) * u[0]
    const n: P2 = side >= 0 ? [-u[1], u[0]] : [u[1], -u[0]]
    if (d < 8 && (!best || d < best.d)) best = { d, a: w.a, u, n, s: (spot.at[0] - w.a[0]) * u[0] + (spot.at[1] - w.a[1]) * u[1], half: w.thickness / 2 }
  }
  let rect: P2[]
  let toHouse: P2
  if (best) {
    const { a, u, n, s, half } = best
    const across = (spot.at[0] - a[0]) * n[0] + (spot.at[1] - a[1]) * n[1]
    const s0 = s - (R + 1.5), s1 = s + (R + 1.5), t0 = half + 0.02, t1 = Math.max(t0 + 2, across + R + 1.2)
    const pt = (sv: number, tv: number): P2 => [a[0] + u[0] * sv + n[0] * tv, a[1] + u[1] * sv + n[1] * tv]
    rect = [pt(s0, t0), pt(s1, t0), pt(s1, t1), pt(s0, t1)]
    toHouse = [-n[0], -n[1]]
  } else {
    const h = R + 1.5, [x, y] = spot.at
    rect = [[x - h, y - h], [x + h, y - h], [x + h, y + h], [x - h, y + h]]
    toHouse = towards(spot.at)
  }
  // the level pad of the terrain the seats stand on: the terrace ends where it does
  const pads = (b.site?.terrain?.pads ?? []).filter(p => p.polygon.length > 2 && pointInPolygon(spot.at, p.polygon))
  const pad = pads.sort((x, y) => Math.abs(x.z - f0.level) - Math.abs(y.z - f0.level))[0]
  let poly = rect
  if (pad) {
    const cut = clipConvex(pad.polygon, rect)
    if (cut.length > 2 && polyArea(cut) > 2) poly = cut
  }
  // never into the house: a rectangle that reaches over the ground floor's outline keeps only what is outside it
  const inside = poly.filter(p => pointInPolygon(p, f0.outline)).length
  if (inside > poly.length / 2) poly = rect
  return { poly, level: pad?.z ?? b.ground, at: centreOf(poly), toHouse }
}
