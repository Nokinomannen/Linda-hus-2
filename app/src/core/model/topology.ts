// Walls as a graph: rooms from closed wall loops, and cleaning up wall joins.
// Both the analysis pipeline and the 2D editor call these after walls change. Pure functions.
import {
  add, bboxOf, cross, dist, dot, interiorPoint, lineIntersection, mul, perp, pointInPolygon, pointSegment,
  polygonArea, projectOnWall, signedArea, sub, wallDir, wallLength,
} from './geometry'
import type { Divider, Id, Level, Opening, P2, Wall } from './types'

/** How far (metres) an end may be from where it should meet another wall and still count as joined. */
export const JOIN_TOLERANCE = 0.06

// ---------------------------------------------------------------------------------------------
// The planar graph of centre lines
// ---------------------------------------------------------------------------------------------

interface Seg { id: Id; kind: 'wall' | 'divider'; a: P2; b: P2; half: number }

interface GraphEdge { n1: number; n2: number; seg: Seg }

interface Graph { nodes: P2[]; edges: GraphEdge[] }

const segsOf = (walls: Pick<Wall, 'id' | 'a' | 'b' | 'thickness'>[], dividers: Pick<Divider, 'id' | 'a' | 'b'>[]): Seg[] => [
  ...walls.map(w => ({ id: w.id, kind: 'wall' as const, a: w.a, b: w.b, half: w.thickness / 2 })),
  ...dividers.map(d => ({ id: d.id, kind: 'divider' as const, a: d.a, b: d.b, half: 0 })),
]

/**
 * Where an end of s should be moved so that it meets another segment's centre line: a wall that
 * stops at the face of the wall it meets (a butt joint) is extended by that wall's half thickness.
 * Returns the end itself when nothing is within reach.
 */
function extendedEnd(s: Seg, end: 'a' | 'b', all: Seg[], tol: number): P2 {
  const e = end === 'a' ? s.a : s.b
  const other = end === 'a' ? s.b : s.a
  const out = wallDir({ a: other, b: e }) // pointing away from the segment at this end
  let best: { at: P2; reach: number } | null = null
  for (const t of all) {
    if (t === s) continue
    const lt = wallLength(t)
    if (lt < 1e-9) continue
    const sin = Math.abs(cross(out, wallDir(t)))
    if (sin < 0.05) continue // parallel: nothing to meet
    const x = lineIntersection(other, e, t.a, t.b)
    if (!x) continue
    const reach = dot(sub(x.at, e), out) // > 0: the end has to grow to get there
    if (reach <= 1e-9 || reach > t.half / sin + tol) continue
    const along = x.u * lt
    const slack = s.half + tol // t itself may stop at this segment's face
    if (along < -slack || along > lt + slack) continue
    if (!best || reach < best.reach) best = { at: x.at, reach }
  }
  return best ? best.at : e
}

function buildGraph(input: Seg[], tol: number): Graph {
  const snap = Math.max(tol / 3, 1e-4)
  const live = input.filter(s => dist(s.a, s.b) > 1e-6)
  // 1. grow ends that stop at another wall's face until they reach its centre line
  const segs: Seg[] = live.map(s => ({ ...s, a: extendedEnd(s, 'a', live, tol), b: extendedEnd(s, 'b', live, tol) }))

  // 2. nodes: clustered points
  const nodes: P2[] = []
  const nodeAt = (p: P2): number => {
    for (let i = 0; i < nodes.length; i++) if (dist(nodes[i], p) <= snap) return i
    nodes.push([p[0], p[1]])
    return nodes.length - 1
  }

  // 3. cut every segment where another one crosses or touches it
  const cuts: number[][] = segs.map(() => [0, 1])
  for (let i = 0; i < segs.length; i++) {
    for (let j = i + 1; j < segs.length; j++) {
      const s = segs[i], t = segs[j]
      const ls = dist(s.a, s.b), lt = dist(t.a, t.b)
      const x = lineIntersection(s.a, s.b, t.a, t.b)
      if (x && Math.abs(cross(wallDir(s), wallDir(t))) > 1e-6) {
        const es = snap / ls, et = snap / lt
        if (x.t >= -es && x.t <= 1 + es && x.u >= -et && x.u <= 1 + et) {
          cuts[i].push(Math.max(0, Math.min(1, x.t)))
          cuts[j].push(Math.max(0, Math.min(1, x.u)))
        }
        continue
      }
      // parallel: ends of one lying on the other (collinear overlap or a doubled wall)
      for (const p of [t.a, t.b]) {
        const h = pointSegment(p, s.a, s.b)
        if (h.d <= snap) cuts[i].push(h.t)
      }
      for (const p of [s.a, s.b]) {
        const h = pointSegment(p, t.a, t.b)
        if (h.d <= snap) cuts[j].push(h.t)
      }
    }
  }

  // 4. edges between consecutive cut points; one edge per pair of nodes
  const byPair = new Map<string, GraphEdge>()
  segs.forEach((s, i) => {
    const ts = [...new Set(cuts[i])].sort((p, q) => p - q)
    let prev = nodeAt(s.a)
    for (let k = 1; k < ts.length; k++) {
      const p: P2 = [s.a[0] + (s.b[0] - s.a[0]) * ts[k], s.a[1] + (s.b[1] - s.a[1]) * ts[k]]
      const n = nodeAt(p)
      if (n !== prev) {
        const key = prev < n ? `${prev}:${n}` : `${n}:${prev}`
        const had = byPair.get(key)
        // a doubled stretch keeps the real wall over a divider, and the thicker wall over the thinner
        if (!had || (had.seg.kind === 'divider' && s.kind === 'wall') || (had.seg.kind === s.kind && s.half > had.seg.half)) {
          byPair.set(key, { n1: prev, n2: n, seg: s })
        }
      }
      prev = n
    }
  })
  return { nodes, edges: [...byPair.values()] }
}

/** Remove dead ends, again and again, until every remaining edge is part of a loop. */
function prune(g: Graph): GraphEdge[] {
  let edges = g.edges
  for (;;) {
    const degree = new Map<number, number>()
    for (const e of edges) {
      degree.set(e.n1, (degree.get(e.n1) ?? 0) + 1)
      degree.set(e.n2, (degree.get(e.n2) ?? 0) + 1)
    }
    const kept = edges.filter(e => degree.get(e.n1)! > 1 && degree.get(e.n2)! > 1)
    if (kept.length === edges.length) return kept
    edges = kept
  }
}

interface Loop { nodes: number[]; segs: Seg[]; area: number }

/** Every closed walk of the graph that keeps its inside on the left. Positive area: a bounded face. */
function loops(g: Graph): Loop[] {
  const edges = prune(g)
  // half-edges: 2k is n1 -> n2 of edge k, 2k + 1 the reverse
  const from = (h: number) => (h % 2 === 0 ? edges[h >> 1].n1 : edges[h >> 1].n2)
  const to = (h: number) => (h % 2 === 0 ? edges[h >> 1].n2 : edges[h >> 1].n1)
  const angle = (h: number) => Math.atan2(g.nodes[to(h)][1] - g.nodes[from(h)][1], g.nodes[to(h)][0] - g.nodes[from(h)][0])
  const outgoing = new Map<number, number[]>()
  for (let h = 0; h < edges.length * 2; h++) {
    const list = outgoing.get(from(h)) ?? []
    list.push(h)
    outgoing.set(from(h), list)
  }
  for (const list of outgoing.values()) list.sort((p, q) => angle(p) - angle(q))

  const next = (h: number) => {
    const list = outgoing.get(to(h))!
    const back = list.indexOf(h ^ 1)
    return list[(back - 1 + list.length) % list.length] // the next one clockwise from the way back
  }

  const seen = new Uint8Array(edges.length * 2)
  const out: Loop[] = []
  for (let start = 0; start < edges.length * 2; start++) {
    if (seen[start]) continue
    const nodes: number[] = [], segs: Seg[] = []
    let h = start
    do {
      seen[h] = 1
      nodes.push(from(h))
      segs.push(edges[h >> 1].seg)
      h = next(h)
    } while (h !== start && nodes.length <= edges.length * 2)
    out.push({ nodes, segs, area: signedArea(nodes.map(n => g.nodes[n])) })
  }
  return out
}

// ---------------------------------------------------------------------------------------------
// Rooms from closed loops
// ---------------------------------------------------------------------------------------------

export interface DerivedRoom {
  /** the room's outline along the inner faces of its walls, counter-clockwise */
  polygon: P2[]
  /** the same loop along the walls' centre lines */
  centerline: P2[]
  /** closed wall loops standing free inside the room (their outer faces), to subtract from the floor */
  holes: P2[][]
  /** floor area: polygon minus holes */
  areaM2: number
  /** a point safely inside, good for a label */
  labelAt: P2
  /** walls and dividers that bound the room, each once, in order round the loop */
  wallIds: Id[]
  dividerIds: Id[]
}

export interface DeriveOptions {
  /** see JOIN_TOLERANCE */
  tolerance?: number
  /** loops smaller than this are wall thickness artefacts, not rooms (default 0.3 m²) */
  minAreaM2?: number
}

/**
 * Move each edge of a counter-clockwise loop inwards by its own distance (half the thickness of
 * the wall it runs along). Falls back to the loop itself when the walls are so thick that the
 * inside vanishes.
 */
function insetLoop(pts: P2[], halves: number[], sign: 1 | -1 = 1): P2[] {
  const n = pts.length
  // merge runs of collinear edges with the same offset first, so no vertex sits on a straight line
  const keep: number[] = []
  for (let i = 0; i < n; i++) {
    const prev = (i - 1 + n) % n
    const d0 = wallDir({ a: pts[prev], b: pts[i] }), d1 = wallDir({ a: pts[i], b: pts[(i + 1) % n] })
    const straight = Math.abs(cross(d0, d1)) < 1e-9 && dot(d0, d1) > 0
    if (!(straight && Math.abs(halves[prev] - halves[i]) < 1e-9)) keep.push(i)
  }
  if (keep.length < 3) return pts
  const P = keep.map(i => pts[i]), H = keep.map(i => halves[i])
  const m = P.length
  const out: P2[] = []
  for (let i = 0; i < m; i++) {
    const prev = (i - 1 + m) % m
    const a0 = P[prev], a1 = P[i], b1 = P[(i + 1) % m]
    const n0 = mul(perp(wallDir({ a: a0, b: a1 })), H[prev] * sign)
    const n1 = mul(perp(wallDir({ a: a1, b: b1 })), H[i] * sign)
    const x = lineIntersection(add(a0, n0), add(a1, n0), add(a1, n1), add(b1, n1))
    if (x && Math.abs(cross(wallDir({ a: a0, b: a1 }), wallDir({ a: a1, b: b1 }))) > 1e-6) {
      out.push(x.at)
    } else {
      // straight on with a change of thickness: a small step
      out.push(add(a1, n0), add(a1, n1))
    }
  }
  const cleaned = out.filter((p, i) => dist(p, out[(i + 1) % out.length]) > 1e-9)
  if (cleaned.length < 3) return pts
  const area = signedArea(cleaned)
  if (sign === 1 && (area <= 0 || area > signedArea(pts) + 1e-9)) return pts
  return cleaned
}

function uniqueInOrder(ids: Id[]): Id[] {
  const seen = new Set<Id>()
  return ids.filter(id => (seen.has(id) ? false : (seen.add(id), true)))
}

/**
 * Rooms as the closed loops of the walls (the bounded faces of the planar graph of centre lines,
 * dividers included). Walls may meet at their centre lines or stop at each other's faces; dead
 * ends and free-standing walls are ignored. Doors and windows do not open a loop, because walls
 * are not split at openings.
 */
export function deriveRooms(
  level: { walls: Pick<Wall, 'id' | 'a' | 'b' | 'thickness'>[]; dividers?: Pick<Divider, 'id' | 'a' | 'b'>[] },
  opts: DeriveOptions = {},
): DerivedRoom[] {
  const tol = opts.tolerance ?? JOIN_TOLERANCE
  const minArea = opts.minAreaM2 ?? 0.3
  const g = buildGraph(segsOf(level.walls, level.dividers ?? []), tol)
  const all = loops(g)
  const faces = all.filter(l => l.area > 1e-9)
  const outers = all.filter(l => l.area < -1e-9)

  const rooms = faces.map(f => {
    const centerline = f.nodes.map(n => g.nodes[n])
    const polygon = insetLoop(centerline, f.segs.map(s => s.half))
    return { face: f, centerline, polygon, holes: [] as P2[][] }
  })

  // a loop walked the other way round is the outside of a group of walls: when that group stands
  // inside a room, it is a hole in that room's floor
  for (const o of outers) {
    const pts = o.nodes.map(n => g.nodes[n])
    const own = new Set(o.nodes)
    let host: (typeof rooms)[number] | null = null
    for (const r of rooms) {
      if (r.face.nodes.some(n => own.has(n))) continue // shares a wall: a neighbour, not a container
      if (!pts.every(p => pointInPolygon(p, r.centerline))) continue
      if (!host || r.face.area < host.face.area) host = r
    }
    if (host) {
      // the same loop counter-clockwise: edge k of the reversed loop is edge n - 2 - k of the original
      const n = pts.length
      const rev = [...pts].reverse()
      const halves = rev.map((_, k) => o.segs[(2 * n - 2 - k) % n].half)
      host.holes.push(insetLoop(rev, halves, -1))
    }
  }

  return rooms
    .map(r => {
      const areaM2 = polygonArea(r.polygon) - r.holes.reduce((s, h) => s + polygonArea(h), 0)
      return {
        polygon: r.polygon,
        centerline: r.centerline,
        holes: r.holes,
        areaM2,
        labelAt: interiorPoint(r.polygon),
        wallIds: uniqueInOrder(r.face.segs.filter(s => s.kind === 'wall').map(s => s.id)),
        dividerIds: uniqueInOrder(r.face.segs.filter(s => s.kind === 'divider').map(s => s.id)),
      }
    })
    .filter(r => r.areaM2 >= minArea)
    .sort((p, q) => {
      const a = bboxOf(p.polygon), b = bboxOf(q.polygon)
      return b.maxY - a.maxY || a.minX - b.minX // top of the sheet first, then left to right
    })
}

export interface RoomSync {
  /** existing room id to its new outline; rooms that keep their id, name and type */
  matched: { roomId: Id; room: DerivedRoom }[]
  /** closed loops that no existing room's label lies in: candidates for new rooms */
  unlabelled: DerivedRoom[]
  /** loops that hold several labels (an open plan). A divider between them would split the loop. */
  shared: { roomIds: Id[]; room: DerivedRoom }[]
  /** indoor rooms whose label is in no closed loop: their walls do not close */
  open: Id[]
}

/**
 * Match the closed loops to the rooms a level already has, by where each room's label stands.
 * Nothing is changed; the caller decides what to write (see build.ts recomputeRooms).
 */
export function matchRooms(level: Pick<Level, 'walls' | 'dividers' | 'rooms'>, opts: DeriveOptions = {}): RoomSync {
  const derived = deriveRooms(level, opts)
  const indoor = level.rooms.filter(r => !r.outdoor)
  const taken = new Set<Id>()
  const sync: RoomSync = { matched: [], unlabelled: [], shared: [], open: [] }
  for (const d of derived) {
    const inside = indoor.filter(r => !taken.has(r.id) && pointInPolygon(r.labelAt, d.centerline) && !d.holes.some(h => pointInPolygon(r.labelAt, h)))
    for (const r of inside) taken.add(r.id)
    if (inside.length === 0) sync.unlabelled.push(d)
    else if (inside.length === 1) sync.matched.push({ roomId: inside[0].id, room: d })
    else sync.shared.push({ roomIds: inside.map(r => r.id), room: d })
  }
  sync.open = indoor.filter(r => !taken.has(r.id)).map(r => r.id)
  return sync
}

// ---------------------------------------------------------------------------------------------
// Cleaning up wall joins
// ---------------------------------------------------------------------------------------------

export interface JoinOptions {
  /** ends closer than this to where they should meet are moved there (default JOIN_TOLERANCE) */
  tolerance?: number
  /** collinear pieces whose ends are at most this far apart become one wall (default: tolerance) */
  maxGap?: number
  /**
   * Plan points of doors and other openings. Collinear pieces with such a point in the gap between
   * them become one wall whatever the gap, so a wall that was traced in pieces on each side of a
   * door carries its door.
   */
  bridgeAt?: P2[]
  /** cut a wall where another wall ends on it, so every wall runs from junction to junction (default true) */
  splitAtJunctions?: boolean
  /** walls shorter than this are dropped (default 0.02) */
  minLength?: number
  /** id for a wall piece made by a split; the first piece keeps the wall's own id */
  newId?: (wall: Wall) => Id
}

export interface JoinResult {
  walls: Wall[]
  /** the same openings, re-hosted where their wall was merged, split or turned */
  openings: Opening[]
  report: {
    /** ends that were moved to a junction */
    snapped: number
    /** pairs of pieces that became one wall */
    merged: number
    /** cuts made at junctions */
    split: number
    /** walls dropped for being too short */
    removed: Id[]
    /** openings whose wall is gone and that could not be given a new one */
    orphanOpenings: Id[]
  }
}

const sameRun = (a: Wall, b: Wall) =>
  a.kind === b.kind && Math.abs(a.thickness - b.thickness) <= 0.005 && a.height === b.height && !a.topProfile && !b.topProfile

/** A wall being worked on, with the input walls it is made of (for keeping ids stable). */
interface Work { wall: Wall; sources: { id: Id; a: P2; b: P2 }[] }

/**
 * Tidy the walls of one level:
 *   1. drop walls of no length,
 *   2. move ends that almost meet another wall onto that wall's centre line (corners meet in the
 *      crossing point of the two centre lines; a wall that ran a little past is trimmed back),
 *   3. merge collinear pieces of the same kind and thickness into one wall,
 *   4. cut walls where another wall ends on them or crosses them.
 * Afterwards walls meet exactly at shared points on their centre lines. Openings keep their
 * place in plan and get the wall and offset that now hold them. Running it again changes
 * nothing, ids included. Nothing is mutated.
 */
export function normalizeWallJoins(input: { walls: Wall[]; openings?: Opening[] }, opts: JoinOptions = {}): JoinResult {
  const tol = opts.tolerance ?? JOIN_TOLERANCE
  const maxGap = opts.maxGap ?? tol
  const minLength = opts.minLength ?? 0.02
  const split = opts.splitAtJunctions ?? true
  const report: JoinResult['report'] = { snapped: 0, merged: 0, split: 0, removed: [], orphanOpenings: [] }

  // where every opening is in plan, before anything moves
  const byId = new Map(input.walls.map(w => [w.id, w]))
  const spots = (input.openings ?? []).map(o => {
    const w = byId.get(o.wallId)
    return { opening: o, at: w ? add(w.a, mul(wallDir(w), o.offset)) : null }
  })

  // 1. drop walls of no length
  let walls: Wall[] = []
  for (const w of input.walls) {
    if (wallLength(w) >= minLength) walls.push({ ...w, a: [w.a[0], w.a[1]], b: [w.b[0], w.b[1]] })
    else report.removed.push(w.id)
  }

  // 2. snap ends, all measured against the walls as they came in
  const before = walls.map(w => ({ a: w.a, b: w.b }))
  for (let i = 0; i < walls.length; i++) {
    const w = walls[i]
    for (const end of ['a', 'b'] as const) {
      const e = before[i][end], other = before[i][end === 'a' ? 'b' : 'a']
      const out = wallDir({ a: other, b: e })
      let best: P2 | null = null, bestMove = Infinity
      for (let j = 0; j < walls.length; j++) {
        if (j === i) continue
        const t = walls[j], ta = before[j].a, tb = before[j].b
        const lt = dist(ta, tb)
        const sin = Math.abs(cross(out, wallDir({ a: ta, b: tb })))
        if (sin < 0.05) {
          // a collinear neighbour: meet its nearest end half way
          for (const q of [ta, tb]) {
            const gap = dist(q, e)
            if (gap > 1e-9 && gap <= tol && Math.abs(cross(out, sub(q, e))) <= tol / 2 && gap / 2 < bestMove) {
              best = [(q[0] + e[0]) / 2, (q[1] + e[1]) / 2]
              bestMove = gap / 2
            }
          }
          continue
        }
        const x = lineIntersection(other, e, ta, tb)
        if (!x || x.t <= 0.5) continue // never pull an end past the middle of its own wall
        const move = Math.abs(dot(sub(x.at, e), out))
        if (move > t.thickness / 2 / sin + tol) continue
        const along = x.u * lt, slack = w.thickness / 2 + tol
        if (along < -slack || along > lt + slack) continue
        if (move < bestMove) { best = x.at; bestMove = move }
      }
      if (best && bestMove > 1e-9) {
        w[end] = best
        if (bestMove > 1e-6) report.snapped++
      }
    }
  }
  walls = walls.filter(w => {
    if (wallLength(w) >= minLength) return true
    report.removed.push(w.id)
    return false
  })

  // 3. merge collinear pieces
  let work: Work[] = walls.map(w => ({ wall: w, sources: [{ id: w.id, a: w.a, b: w.b }] }))
  const bridges = opts.bridgeAt ?? []
  for (let again = true; again;) {
    again = false
    outer: for (let i = 0; i < work.length; i++) {
      for (let j = i + 1; j < work.length; j++) {
        const a = work[i].wall, b = work[j].wall
        if (!sameRun(a, b)) continue
        const u = wallDir(a)
        if (Math.abs(cross(u, wallDir(b))) > 0.01) continue
        const pa = projectOnWall(a, b.a), pb = projectOnWall(a, b.b)
        if (Math.abs(pa.off) > 0.02 || Math.abs(pb.off) > 0.02) continue
        const la = wallLength(a)
        const s0 = Math.min(pa.s, pb.s), s1 = Math.max(pa.s, pb.s)
        const gap = Math.max(s0 - la, -s1) // > 0: apart; <= 0: touching or overlapping
        if (gap > maxGap) {
          const g0 = s0 >= la ? la : s1, g1 = s0 >= la ? s0 : 0
          const inGap = bridges.some(p => {
            const h = projectOnWall(a, p)
            return Math.abs(h.off) <= a.thickness / 2 + 0.2 && h.s >= g0 - 0.05 && h.s <= g1 + 0.05
          })
          if (!inGap) continue
        }
        const keep = la >= wallLength(b) ? a : b
        const merged: Wall = { ...keep, a: add(a.a, mul(u, Math.min(0, s0))), b: add(a.a, mul(u, Math.max(la, s1))) }
        // keep the direction of the wall that survives
        if (dot(wallDir(keep), u) < 0) [merged.a, merged.b] = [merged.b, merged.a]
        work[i] = { wall: merged, sources: [...work[i].sources, ...work[j].sources] }
        work.splice(j, 1)
        report.merged++
        again = true
        break outer
      }
    }
  }

  // 4. split at junctions
  if (split) {
    const all = work.map(x => x.wall)
    const next: Work[] = []
    for (const item of work) {
      const w = item.wall
      const l = wallLength(w)
      // where to cut: the distance along the wall, and the exact point, so that pieces and the
      // wall that caused the cut share the very same coordinates
      const cuts: { s: number; p: P2 }[] = []
      if (!w.topProfile) {
        for (const t of all) {
          if (t === w) continue
          for (const p of [t.a, t.b]) {
            const h = projectOnWall(w, p)
            if (Math.abs(h.off) <= 1e-6 && h.s > minLength && h.s < l - minLength) cuts.push({ s: h.s, p: [p[0], p[1]] })
          }
          // two walls crossing in the middle of both
          const x = lineIntersection(w.a, w.b, t.a, t.b)
          if (x && x.t > 1e-9 && x.t < 1 - 1e-9 && x.u > 1e-9 && x.u < 1 - 1e-9) {
            const s = x.t * l
            if (s > minLength && s < l - minLength) cuts.push({ s, p: x.at })
          }
        }
      }
      // an opening may not be cut in two: skip a cut that falls inside one
      const blocked = spots
        .filter(s => s.at && Math.abs(projectOnWall(w, s.at).off) <= w.thickness / 2 + tol)
        .map(s => {
          const c = projectOnWall(w, s.at!).s
          return [c - s.opening.width / 2, c + s.opening.width / 2]
        })
      const stops = cuts
        .sort((p, q) => p.s - q.s)
        .filter((c, k, list) => k === 0 || c.s - list[k - 1].s > 1e-6)
        .filter(c => !blocked.some(([lo, hi]) => c.s > lo + 1e-6 && c.s < hi - 1e-6))
      if (!stops.length) { next.push(item); continue }
      const ends = [{ s: 0, p: w.a }, ...stops, { s: l, p: w.b }]
      for (let k = 0; k + 1 < ends.length; k++) {
        const piece: Wall = { ...w, a: [ends[k].p[0], ends[k].p[1]], b: [ends[k + 1].p[0], ends[k + 1].p[1]] }
        // the input walls whose middle lies on this piece
        const sources = item.sources.filter(src => {
          const m = projectOnWall(w, [(src.a[0] + src.b[0]) / 2, (src.a[1] + src.b[1]) / 2]).s
          return m >= ends[k].s - 1e-6 && m <= ends[k + 1].s + 1e-6
        })
        next.push({ wall: piece, sources })
      }
      report.split += stops.length
    }
    work = next
  }

  // ids: a wall keeps the id of the longest input wall it is made of; pieces left without one get a new id
  const used = new Set<Id>()
  let serial = 0
  const pending: Work[] = []
  for (const item of work) {
    const own = [...item.sources].sort((p, q) => dist(q.a, q.b) - dist(p.a, p.b)).find(src => !used.has(src.id))
    if (own) {
      item.wall.id = own.id
      used.add(own.id)
    } else pending.push(item)
  }
  for (const item of pending) {
    const origin = item.wall.id
    let id = opts.newId ? opts.newId(item.wall) : `${origin}~${++serial}`
    while (used.has(id)) id = `${origin}~${++serial}`
    item.wall.id = id
    used.add(id)
    item.sources = [...item.sources, { id: origin, a: item.wall.a, b: item.wall.b }]
  }
  for (const item of work) {
    const took = [...new Set([...(byId.get(item.wall.id)?.replaces ?? []), ...item.sources.map(src => src.id)])].filter(id => id !== item.wall.id)
    if (took.length) item.wall.replaces = took
    else delete item.wall.replaces
  }
  walls = work.map(x => x.wall)

  // openings: same place in plan, on whichever wall now runs there
  const openings: Opening[] = []
  for (const { opening, at } of spots) {
    let best: { wall: Wall; s: number; score: number } | null = null
    if (at) {
      for (const w of walls) {
        const h = projectOnWall(w, at)
        if (Math.abs(h.off) > w.thickness / 2 + tol || h.s < -tol || h.s > wallLength(w) + tol) continue
        const related = w.id === opening.wallId || (w.replaces ?? []).includes(opening.wallId)
        const score = Math.abs(h.off) + (related ? 0 : 0.001)
        if (!best || score < best.score) best = { wall: w, s: h.s, score }
      }
    }
    if (best) openings.push({ ...opening, wallId: best.wall.id, offset: Math.round(best.s * 1e6) / 1e6 })
    else {
      openings.push({ ...opening })
      report.orphanOpenings.push(opening.id)
    }
  }
  return { walls, openings, report }
}

/** Collinear walls that lie on top of each other for more than minOverlap metres. */
export function overlappingWalls(walls: Wall[], minOverlap = 0.05): { a: Id; b: Id; length: number; at: P2 }[] {
  const out: { a: Id; b: Id; length: number; at: P2 }[] = []
  for (let i = 0; i < walls.length; i++) {
    for (let j = i + 1; j < walls.length; j++) {
      const a = walls[i], b = walls[j]
      const la = wallLength(a)
      if (la < 1e-9 || wallLength(b) < 1e-9) continue
      if (Math.abs(cross(wallDir(a), wallDir(b))) > 0.02) continue
      const pa = projectOnWall(a, b.a), pb = projectOnWall(a, b.b)
      const reach = Math.min(a.thickness, b.thickness) / 2
      if (Math.abs(pa.off) >= reach || Math.abs(pb.off) >= reach) continue
      const lo = Math.max(0, Math.min(pa.s, pb.s)), hi = Math.min(la, Math.max(pa.s, pb.s))
      if (hi - lo > minOverlap) out.push({ a: a.id, b: b.id, length: hi - lo, at: add(a.a, mul(wallDir(a), (lo + hi) / 2)) })
    }
  }
  return out
}
