// The stair from fixtures.json stair.steps: oak treads with nosings, closed risers, wall stringers,
// the mittvang between the runs, a closed soffit under the upper run (over the pantry: the pantry's
// ceiling mesh from data/tillagg.json) and a handrail along the walls. StairRailings adds the
// railings round the stair hole on the upper floor (walls.json railings) and the edge of the slab,
// so it is drawn with that floor.
//
// Closed risers: the pantry under the upper run (data/tillagg.json, a decided addition that the
// drawing does not show) has the stair's underside as its ceiling, so the stair is closed. Under the
// lower run the space is too low to use and stays a closed void. Thicknesses, nosing and rail
// heights are assumptions (standard sizes).
//
// A stair with an open well between its runs instead of a mittvang (a masonry U stair) is closed
// like one: steps too low for a soffit are solid down to the floor, a plastered string runs along
// each open edge from the soffit up past the nosings, a pier stands where the winders turn on that
// side, the winders get a helical soffit, and the railings along the open edges rake with the runs.
// The handrail on the walls hangs on brackets with a round rose on the wall and an upright into the rail.
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { add, cross, dot, len, mul, norm, pointInPolygon, STAIR_OPEN_BELOW, STAIR_SOFFIT_DEPTH, sub, type Building, type CeilingMesh, type ERoom, type EStair, type P2, type StairStep } from './building'
import { fixtureMaterial, metreUV } from './Fixtures'

const TREAD = 0.04
const NOSING = 0.025
const RISER = 0.02
const RAIL_STAIR = 0.9
const RAIL_FLOOR = 1.0

const near = (a: P2, b: P2, eps = 0.003) => Math.abs(a[0] - b[0]) < eps && Math.abs(a[1] - b[1]) < eps

function onSegment(p: P2, a: P2, b: P2, eps = 0.003) {
  const ab = sub(b, a), L = len(ab)
  if (L < 1e-9) return near(p, a, eps)
  const t = ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1]) / (L * L)
  if (t < -eps / L || t > 1 + eps / L) return false
  const q = add(a, mul(ab, t))
  return len(sub(p, q)) < eps
}

const onBoundary = (p: P2, poly: P2[], eps = 0.003) => poly.some((a, i) => onSegment(p, a, poly[(i + 1) % poly.length], eps))

/** Length along which segment a-b and segment c-d lie on one line and overlap (0 when they do not). */
function overlapLength(a: P2, b: P2, c: P2, d: P2, eps = 0.003) {
  const ab = sub(b, a), L = len(ab)
  if (L < 1e-9) return 0
  const u = mul(ab, 1 / L)
  const off = (p: P2) => Math.abs(cross(u, sub(p, a)))
  if (off(c) > eps || off(d) > eps) return 0
  const tc = dot(sub(c, a), u), td = dot(sub(d, a), u)
  return Math.max(0, Math.min(L, Math.max(tc, td)) - Math.max(0, Math.min(tc, td)))
}

/**
 * Index i of the polygon edge (i, i + 1) that runs along another polygon's boundary for the longest
 * stretch (at least 5 cm), or -1. A winder's nosing may run only part of the way along the step
 * below it (or reach past it), so a partial overlap counts.
 */
function sharedEdge(poly: P2[], other: P2[]) {
  let best = -1, bl = 0.05
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length]
    if (len(sub(b, a)) <= 0.05) continue
    for (let j = 0; j < other.length; j++) {
      const L = overlapLength(a, b, other[j], other[(j + 1) % other.length])
      if (L > bl + 1e-6) { bl = L; best = i }
    }
  }
  return best
}

/** The longest edge that shares no vertex with edge e. */
function oppositeEdge(poly: P2[], e: number) {
  const n = poly.length
  let best = -1, bl = 0
  for (let i = 0; i < n; i++) {
    if (i === e || (i + 1) % n === e || (e + 1) % n === i) continue
    const L = len(sub(poly[(i + 1) % n], poly[i]))
    if (L > bl) { bl = L; best = i }
  }
  return best
}

/** For a triangle: the other edge through the sharpest corner, when edge e goes through it too; else -1. */
function apexEdge(poly: P2[], e: number) {
  if (poly.length !== 3) return -1
  const angle = (i: number) => { const a = norm(sub(poly[(i + 1) % 3], poly[i])), c = norm(sub(poly[(i + 2) % 3], poly[i])); return Math.acos(Math.max(-1, Math.min(1, dot(a, c)))) }
  const apex = [0, 1, 2].reduce((best, i) => (angle(i) < angle(best) ? i : best), 0)
  // edge i runs from corner i to corner i + 1: the two edges through the apex are apex and apex - 1
  const through = [apex, (apex + 2) % 3]
  return through.includes(e) ? through.find(i => i !== e)! : -1
}

interface StepInfo { poly: P2[]; top: number; front: number; back: number; prevTop: number; nextTop: number }

/** Each step with its front (nosing) edge and back edge; tops above ground (lvl: Entréplan, upper: the floor above). */
function stepInfo(st: StairStep[], lvl: number, upper: number): StepInfo[] {
  return st.map((s, i) => {
    const prev = st[i - 1], next = st[i + 1]
    let front = prev ? sharedEdge(s.polygon, prev.polygon) : -1
    let back = next ? sharedEdge(s.polygon, next.polygon) : -1
    if (front < 0 && back >= 0) front = oppositeEdge(s.polygon, back)
    if (back < 0 && front >= 0) back = oppositeEdge(s.polygon, front)
    // a winder as the first or the last step is a triangle, and a triangle has no opposite edge:
    // its nosing and its back edge meet at the point it turns round, its sharpest corner
    if (front < 0 && back >= 0) front = apexEdge(s.polygon, back)
    if (back < 0 && front >= 0) back = apexEdge(s.polygon, front)
    return { poly: s.polygon, top: lvl + s.top, front, back, prevTop: prev ? lvl + prev.top : lvl, nextTop: next ? lvl + next.top : upper }
  })
}

const edge = (poly: P2[], i: number): [P2, P2] => [poly[i], poly[(i + 1) % poly.length]]

/** Outward unit normal of polygon edge i (polygons are counter-clockwise in plot coordinates). */
function outward(poly: P2[], i: number): P2 {
  const [a, b] = edge(poly, i)
  const u = norm(sub(b, a))
  const n: P2 = [u[1], -u[0]]
  const mid = mul(add(a, b), 0.5)
  return pointInPolygon(add(mid, mul(n, 0.01)), poly) ? mul(n, -1) : n
}

/** Box from a to b in plan, thickness t centred on the line, between heights y0 and y1. */
function bar(a: P2, b: P2, t: number, y0: number, y1: number) {
  const L = len(sub(b, a))
  const g = new THREE.BoxGeometry(L, y1 - y0, t)
  g.rotateY(Math.atan2(b[1] - a[1], b[0] - a[0]))
  g.translate((a[0] + b[0]) / 2, (y0 + y1) / 2, -(a[1] + b[1]) / 2)
  return g
}

/** A horizontal plan polygon extruded from y0 to y1. */
function prism(poly: P2[], y0: number, y1: number) {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(poly.map(p => new THREE.Vector2(p[0], p[1]))), { depth: y1 - y0, bevelEnabled: false })
  g.rotateX(-Math.PI / 2)
  g.translate(0, y0, 0)
  return g
}

/**
 * A board swept along a plan path: at each point it runs from lo to hi, and from the path to the
 * path offset by t along the given normal. Flat-shaded. Each face is turned to face outwards, as
 * the board lies left of the path in some places (the walls) and right of it in others (the mittvang).
 */
function sweep(pts: { p: P2; n: P2; lo: number; hi: number }[], t: number) {
  const pos: number[] = []
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3()
  const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, out: THREE.Vector3) => {
    const flip = e1.subVectors(b, a).cross(e2.subVectors(c, a)).dot(out) < 0
    for (const v of flip ? [a, c, b, a, d, c] : [a, b, c, a, c, d]) pos.push(v.x, v.y, v.z)
  }
  const plan = (v: P2) => { const u = norm(v); return new THREE.Vector3(u[0], 0, -u[1]) }
  const up = new THREE.Vector3(0, 1, 0), down = new THREE.Vector3(0, -1, 0)
  const ring = (k: number) => {
    const { p, n, lo, hi } = pts[k]
    const q = add(p, mul(n, t))
    return [new THREE.Vector3(p[0], lo, -p[1]), new THREE.Vector3(p[0], hi, -p[1]), new THREE.Vector3(q[0], hi, -q[1]), new THREE.Vector3(q[0], lo, -q[1])]
  }
  for (let k = 0; k + 1 < pts.length; k++) {
    const A = ring(k), B = ring(k + 1)
    const n = plan(pts[k].n)
    // the path side, the top, the far side and the underside
    const outs = [n.clone().negate(), up, n, down]
    for (let j = 0; j < 4; j++) quad(A[j], B[j], B[(j + 1) % 4], A[(j + 1) % 4], outs[j])
  }
  const last = pts.length - 1
  if (last > 0) {
    const [a, b, c, d] = ring(0)
    quad(a, b, c, d, plan(sub(pts[0].p, pts[1].p)))
    const [e, f, g, h] = ring(last)
    quad(e, f, g, h, plan(sub(pts[last].p, pts[last - 1].p)))
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.computeVertexNormals()
  return g
}

/** Points along a plan path at the given distances, with the inward normal at each (mitred at corners). */
function alongPath(path: P2[], inward: P2[], ss: number[]) {
  const segL = path.slice(1).map((p, i) => len(sub(p, path[i])))
  return ss.map(s => {
    let acc = 0
    for (let i = 0; i < segL.length; i++) {
      if (s <= acc + segL[i] + 1e-9 || i === segL.length - 1) {
        const t = Math.max(0, Math.min(1, (s - acc) / (segL[i] || 1)))
        const p = add(path[i], mul(sub(path[i + 1], path[i]), t))
        let n = inward[i]
        if (t > 1 - 1e-6 && i + 1 < inward.length) n = add(inward[i], inward[i + 1])
        else if (t < 1e-6 && i > 0) n = add(inward[i - 1], inward[i])
        return { p, n }
      }
      acc += segL[i]
    }
    return { p: path[path.length - 1], n: inward[inward.length - 1] }
  })
}

function interp(prof: [number, number][], s: number) {
  if (s <= prof[0][0]) return prof[0][1]
  for (let i = 1; i < prof.length; i++) if (s <= prof[i][0]) return prof[i - 1][1] + ((prof[i][1] - prof[i - 1][1]) * (s - prof[i - 1][0])) / (prof[i][0] - prof[i - 1][0] || 1)
  return prof[prof.length - 1][1]
}

/** Upper concave hull of a profile, so a handrail over it never dips towards a nosing. */
function upperHull(prof: [number, number][]) {
  const out: [number, number][] = []
  for (const p of prof) {
    while (out.length >= 2) {
      const [a, b] = [out[out.length - 2], out[out.length - 1]]
      if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) >= 0) out.pop()
      else break
    }
    out.push(p)
  }
  return out
}

/** Nosing heights along a path: where each step's front edge (and the last step's back edge) touches it. */
function nosingProfile(steps: StepInfo[], path: P2[]): [number, number][] {
  const segL = path.slice(1).map((p, i) => len(sub(p, path[i])))
  const sOf = (q: P2) => {
    let acc = 0
    for (let i = 0; i < segL.length; i++) {
      if (onSegment(q, path[i], path[i + 1])) return acc + len(sub(q, path[i]))
      acc += segL[i]
    }
    return null
  }
  const out: [number, number][] = []
  const addEdge = (st: StepInfo, e: number, h: number) => {
    if (e < 0) return
    for (const q of edge(st.poly, e)) { const s = sOf(q); if (s != null) out.push([s, h]) }
  }
  steps.forEach(st => addEdge(st, st.front, st.top))
  const last = steps[steps.length - 1]
  if (last) addEdge(last, last.back, last.nextTop)
  out.sort((a, b) => a[0] - b[0])
  return out.filter((p, i) => i === 0 || p[0] - out[i - 1][0] > 1e-4)
}

/**
 * Soffit under one step: its polygon lifted to its nosing heights minus the depth, other corners
 * interpolated along the boundary. A winder whose nosing and back edge meet in one corner (the
 * point the winders turn round) gets a helical underside instead, see `helicoid`. Null for a step
 * without a front or a back edge.
 */
function soffit(st: StepInfo, depth: number) {
  const n = st.poly.length
  if (st.front < 0 || st.back < 0) return null
  const [f0, f1] = [st.front, (st.front + 1) % n]
  const [b0, b1] = [st.back, (st.back + 1) % n]
  const apex = [f0, f1].find(i => i === b0 || i === b1)
  if (apex != null) return helicoid(st.poly, apex, apex === f0 ? f1 : f0, apex === b0 ? b1 : b0, st.top - depth, st.nextTop - depth)
  const z = new Array<number | null>(n).fill(null)
  z[f0] = z[f1] = st.top - depth
  z[b0] = z[b1] = st.nextTop - depth
  // the rest: interpolate along the boundary between the nearest known vertices
  for (let i = 0; i < n; i++) {
    if (z[i] != null) continue
    let dl = 0, j = i, dr = 0, k = i
    do { const pj = (j - 1 + n) % n; dl += len(sub(st.poly[j], st.poly[pj])); j = pj } while (z[j] == null)
    do { const nk = (k + 1) % n; dr += len(sub(st.poly[nk], st.poly[k])); k = nk } while (z[k] == null)
    z[i] = (z[j]! * dr + z[k]! * dl) / (dl + dr)
  }
  const pos: number[] = []
  for (const t of triangles(st.poly)) for (const i of t) pos.push(st.poly[i][0], z[i]!, -st.poly[i][1])
  return flat(pos)
}

/**
 * The underside of a winder that turns round the corner `apex`: a helical surface whose height
 * depends only on the angle round the apex, from z0 along the nosing (apex to vertex `f`) to z1
 * along the back edge (apex to vertex `b`). Neighbouring winders share those radial edges at the
 * same height, so the soffit round the turn is closed, with no slits where planar triangles of
 * different heights would meet at the apex.
 */
function helicoid(poly: P2[], apex: number, f: number, b: number, z0: number, z1: number) {
  const n = poly.length, c = poly[apex]
  // the far boundary from f round to b, away from the apex
  const step = (f + 1) % n === apex ? -1 : 1
  const far: P2[] = []
  for (let i = f; ; i = (i + step + n) % n) { far.push(poly[i]); if (i === b || far.length > n) break }
  const ang = (p: P2) => Math.atan2(p[1] - c[1], p[0] - c[0])
  // points along the far boundary at most 5 degrees apart, with their angle from the nosing
  const pts: { p: P2; a: number }[] = []
  let acc = 0
  for (let i = 0; i < far.length; i++) {
    if (i > 0) {
      let d = ang(far[i]) - ang(far[i - 1])
      while (d > Math.PI) d -= 2 * Math.PI
      while (d < -Math.PI) d += 2 * Math.PI
      const k = Math.max(1, Math.ceil(Math.abs(d) / (Math.PI / 36)))
      for (let j = 1; j <= k; j++) {
        const p = add(far[i - 1], mul(sub(far[i], far[i - 1]), j / k))
        let dj = ang(p) - ang(far[i - 1])
        while (dj > Math.PI) dj -= 2 * Math.PI
        while (dj < -Math.PI) dj += 2 * Math.PI
        pts.push({ p, a: Math.abs(acc + dj) })
      }
      acc += d
    } else pts.push({ p: far[0], a: 0 })
  }
  const total = Math.abs(acc) || 1
  // a grid over (angle, distance from the apex) with shared vertices, so the normals are smooth and
  // the steep surface near the apex shades evenly; the innermost ring closes to the apex
  const cols = 6
  const pos: number[] = [], idx: number[] = []
  for (const q of pts) {
    const z = z0 + ((z1 - z0) * q.a) / total
    const r = len(sub(q.p, c)) || 1
    // two rings a few centimetres from the apex, then along the radius
    for (const f of [0, Math.min(0.04 / r, 0.1), Math.min(0.12 / r, 0.25), 0.3, 0.6, 1]) {
      const p = add(c, mul(sub(q.p, c), f))
      pos.push(p[0], z, -p[1])
    }
  }
  for (let j = 0; j + 1 < pts.length; j++) {
    for (let k = 0; k + 1 < cols; k++) {
      const a0 = j * cols + k, a1 = a0 + 1, b0 = a0 + cols, b1 = b0 + 1
      idx.push(a0, a1, b1, a0, b1, b0)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

const triangles = (poly: P2[]) => THREE.ShapeUtils.triangulateShape(poly.map(p => new THREE.Vector2(p[0], p[1])), [])

/** Non-indexed triangles with one normal per face, so creases between steps stay crisp. */
function flat(pos: number[]) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.computeVertexNormals()
  return g
}

/**
 * A room's sloping ceiling from its data mesh (vertices [x, y, height above the floor]), with a
 * narrow skirt hanging from its outer edges just behind the walls round it. A wall with a sloping
 * top is drawn in steps (building.ts wallPieces), and the skirt fills the slivers between the steps
 * and the ceiling; behind a full-height wall it is hidden.
 */
function ceilingMesh(c: CeilingMesh, level: number) {
  const pos: number[] = []
  const at = (i: number) => c.vertices[i]
  for (const t of c.triangles) for (const i of t) { const [x, y, h] = at(i); pos.push(x, level + h, -y) }
  const uses = new Map<string, number>()
  const key = (i: number, j: number) => (i < j ? `${i}-${j}` : `${j}-${i}`)
  for (const t of c.triangles) for (let k = 0; k < 3; k++) { const e = key(t[k], t[(k + 1) % 3]); uses.set(e, (uses.get(e) ?? 0) + 1) }
  for (const t of c.triangles) {
    for (let k = 0; k < 3; k++) {
      const i = t[k], j = t[(k + 1) % 3], o = t[(k + 2) % 3]
      if (uses.get(key(i, j)) !== 1) continue
      const a = at(i), b = at(j), u = norm(sub([b[0], b[1]], [a[0], a[1]]))
      let n: P2 = [u[1], -u[0]]
      if (n[0] * (at(o)[0] - a[0]) + n[1] * (at(o)[1] - a[1]) > 0) n = mul(n, -1)
      const pa = add([a[0], a[1]], mul(n, SKIRT_OFFSET)), pb = add([b[0], b[1]], mul(n, SKIRT_OFFSET))
      const ya = level + a[2], yb = level + b[2]
      pos.push(pa[0], ya, -pa[1], pb[0], yb, -pb[1], pb[0], yb - SKIRT, -pb[1], pa[0], ya, -pa[1], pb[0], yb - SKIRT, -pb[1], pa[0], ya - SKIRT, -pa[1])
    }
  }
  return flat(pos)
}

const SKIRT = 0.06
const SKIRT_OFFSET = 0.001

/** Whether any part of a step's polygon lies inside a room's floor polygon. */
function overlaps(poly: P2[], room: P2[]) {
  return triangles(poly).some(([i, j, k]) => pointInPolygon([(poly[i][0] + poly[j][0] + poly[k][0]) / 3, (poly[i][1] + poly[j][1] + poly[k][1]) / 3], room))
}

function merged(list: THREE.BufferGeometry[], uv = false) {
  if (!list.length) return null
  const clean = list.map(g => {
    const ng = g.index ? g.toNonIndexed() : g
    if (ng !== g) g.dispose()
    if (uv) metreUV(ng)
    for (const name of Object.keys(ng.attributes)) if (name !== 'position' && name !== 'normal' && (!uv || name !== 'uv')) ng.deleteAttribute(name)
    if (!ng.getAttribute('normal')) ng.computeVertexNormals()
    return ng
  })
  const m = mergeGeometries(clean, false)
  clean.forEach(g => g.dispose())
  return m
}

type Geos = Record<string, THREE.BufferGeometry | null> | null
const disposeAll = (g: Geos) => { if (g) for (const x of Object.values(g)) x?.dispose() }

const PAINT = 'paint:#f3f2ee'
const noRaycast = () => {}

const STRING = 0.05
const PIER = 0.12

interface OpenSide { a: P2; b: P2; ha: number; hb: number; step: number; n: P2 }

/**
 * The open edges of the steps: the parts of their edges that no other step, wall or mittvang
 * covers, leaving out the first nosing and the arrival at the top. Each with the height of the
 * line through the nosings at both ends and the normal pointing into the step.
 */
function openSides(steps: StepInfo[], walls: [P2, P2][], post: P2[] | null): OpenSide[] {
  const out: OpenSide[] = []
  const covers: [P2, P2][] = [...walls]
  if (post) post.forEach((p, i) => covers.push([p, post[(i + 1) % post.length]]))
  steps.forEach((st, si) => {
    const n = st.poly.length
    for (let e = 0; e < n; e++) {
      if ((si === 0 && e === st.front) || (si === steps.length - 1 && e === st.back)) continue
      const [a, b] = edge(st.poly, e)
      const L = len(sub(b, a))
      if (L < 0.02) continue
      const u = mul(sub(b, a), 1 / L)
      // the stretches of this edge that something else covers, as distances from a
      const cov: [number, number][] = []
      const others = [...covers, ...steps.flatMap((o, oi) => (oi === si ? [] : o.poly.map((p, k) => [p, o.poly[(k + 1) % o.poly.length]] as [P2, P2])))]
      for (const [c, d] of others) {
        if (overlapLength(a, b, c, d) <= 0) continue
        const tc = dot(sub(c, a), u), td = dot(sub(d, a), u)
        cov.push([Math.max(0, Math.min(tc, td)), Math.min(L, Math.max(tc, td))])
      }
      cov.sort((x, y) => x[0] - y[0])
      let t = 0
      const free: [number, number][] = []
      for (const [c0, c1] of cov) {
        if (c0 > t + 0.02) free.push([t, c0])
        t = Math.max(t, c1)
      }
      if (L > t + 0.02) free.push([t, L])
      const inward = mul(outward(st.poly, e), -1)
      for (const [t0, t1] of free) {
        const pa = add(a, mul(u, t0)), pb = add(a, mul(u, t1))
        out.push({ a: pa, b: pb, ha: nosingLine(st, pa), hb: nosingLine(st, pb), step: si, n: inward })
      }
    }
  })
  return out
}

/** Height of the line through the nosings at a point on a step's edge: its nosing height at the front edge, the next one at the back edge. */
function nosingLine(st: StepInfo, p: P2) {
  if (st.front < 0 || st.back < 0) return st.top
  const dist = (e: number) => {
    const [a, b] = edge(st.poly, e)
    return Math.abs(cross(norm(sub(b, a)), sub(p, a)))
  }
  const df = dist(st.front), db = dist(st.back)
  return df + db < 1e-9 ? st.top : st.top + ((st.nextTop - st.top) * df) / (df + db)
}

/**
 * Piers where winders turn round a point on the open side: the open edges that touch that point
 * become one pier across them, from the floor to just above the highest nosing there. Returns the
 * piers (centre line a-b, top) and the open edges left for the string.
 */
function turnPiers(steps: StepInfo[], open: OpenSide[]) {
  const apexes: P2[] = []
  for (const st of steps) {
    if (st.front < 0 || st.back < 0) continue
    const n = st.poly.length
    const f = [st.front, (st.front + 1) % n], b = [st.back, (st.back + 1) % n]
    const k = f.find(i => b.includes(i))
    if (k != null && !apexes.some(p => near(p, st.poly[k]))) apexes.push(st.poly[k])
  }
  const used = new Set<OpenSide>()
  const piers: { a: P2; b: P2; top: number }[] = []
  for (const c of apexes) {
    const touching = open.filter(o => !used.has(o) && distToSegment(c, o.a, o.b) < 0.03)
    if (!touching.length) continue
    const u = norm(sub(touching[0].b, touching[0].a))
    const along = touching.filter(o => Math.abs(cross(u, norm(sub(o.b, o.a)))) < 0.02)
    const ss = along.flatMap(o => [dot(sub(o.a, c), u), dot(sub(o.b, c), u)])
    along.forEach(o => used.add(o))
    piers.push({ a: add(c, mul(u, Math.min(...ss))), b: add(c, mul(u, Math.max(...ss))), top: Math.max(...along.flatMap(o => [o.ha, o.hb])) + 0.05 })
  }
  return { piers, rest: open.filter(o => !used.has(o)) }
}

function distToSegment(p: P2, a: P2, b: P2) {
  const ab = sub(b, a), L2 = dot(ab, ab)
  const t = L2 < 1e-12 ? 0 : Math.max(0, Math.min(1, dot(sub(p, a), ab) / L2))
  return len(sub(p, add(a, mul(ab, t))))
}

/**
 * Everything of the stair on Entréplan. `under` is a room below it whose ceiling is the stair's
 * underside (the pantry, when the additions are shown): its data mesh is drawn as that ceiling, so
 * the room and the stair meet exactly, and the steps over it get no soffit of their own.
 */
function stairGeometry(stair: StairStep[], post: P2[] | null, well: P2[] | null, lvl: number, upper: number, under: ERoom | null) {
  const steps = stepInfo(stair, lvl, upper)
  const oak: THREE.BufferGeometry[] = [], white: THREE.BufferGeometry[] = [], soffits: THREE.BufferGeometry[] = [], metal: THREE.BufferGeometry[] = []
  if (!steps.length) return null
  const depth = under?.ceiling?.depth_below_nosing ?? STAIR_SOFFIT_DEPTH

  // whether each step has a soffit of its own or the room under the stair's ceiling below it
  const soffitBelow = steps.map(st => st.top - lvl - depth > STAIR_OPEN_BELOW)
  for (const st of steps) {
    if (st.front < 0) continue
    // tread with a nosing over the riser below
    const n = outward(st.poly, st.front)
    const poly = st.poly.map((p, i) => (i === st.front || i === (st.front + 1) % st.poly.length ? add(p, mul(n, NOSING)) : p))
    oak.push(prism(poly, st.top - TREAD, st.top))
    // closed riser just behind the nosing
    const [a, c] = edge(st.poly, st.front)
    const inset = mul(n, -RISER / 2)
    white.push(bar(add(a, inset), add(c, inset), RISER, st.prevTop, st.top - TREAD))
    if (soffitBelow[steps.indexOf(st)] && !(under?.polygon && overlaps(st.poly, under.polygon))) {
      const g = soffit(st, depth)
      if (g) soffits.push(g)
    }
  }
  if (under?.ceiling) soffits.push(ceilingMesh(under.ceiling, lvl))
  // last riser up to the upper floor, along the hole's edge
  const last = steps[steps.length - 1]
  if (last.back >= 0) {
    const [a, c] = edge(last.poly, last.back)
    const off = mul(outward(last.poly, last.back), RISER / 2)
    white.push(bar(add(a, off), add(c, off), RISER, last.top, last.nextTop))
  }

  // the open side: where a run is not against a wall or the mittvang (an open well between the
  // runs), the stair is closed like a masonry stair: steps too low to have a soffit are solid down
  // to the floor, and a plastered string runs along the open edges from the soffit up past the
  // nosings. Where the winders turn round a point on that side, a pier closes the turn.
  const path = well ? outerPath(well, steps) : null
  const open = openSides(steps, path ? path.pts.slice(1).map((p, i) => [path.pts[i], p] as [P2, P2]) : [], post)
  if (open.length) {
    steps.forEach((st, i) => {
      if (!soffitBelow[i]) white.push(prism(st.poly, lvl, st.top - TREAD))
    })
    const { piers, rest } = turnPiers(steps, open)
    for (const pr of piers) white.push(bar(pr.a, pr.b, PIER, lvl, pr.top))
    for (const o of rest) {
      const out = mul(o.n, -0.001)
      white.push(sweep([{ p: add(o.a, out), n: o.n, lo: Math.max(lvl, o.ha - depth - 0.01), hi: o.ha + 0.05 }, { p: add(o.b, out), n: o.n, lo: Math.max(lvl, o.hb - depth - 0.01), hi: o.hb + 0.05 }], STRING))
    }
  }

  // stringers along the stairwell walls, from the bottom step round to the top; never across the
  // edge where the stair arrives (a straight flight's hole has that edge on its way round)
  const walls = path ? untilArrival(path, steps) : null
  if (well) {
    if (walls) {
      const path = walls
      const prof = nosingProfile(steps, path.pts)
      if (prof.length >= 2) {
        const total = path.pts.slice(1).reduce((s, p, i) => s + len(sub(p, path.pts[i])), 0)
        const ss = [...new Set([...prof.map(p => p[0]), ...path.corners, 0, total])].filter(s => s >= 0 && s <= total).sort((x, y) => x - y)
        const at = alongPath(path.pts, path.inward, ss)
        white.push(sweep(at.map((q, i) => ({ p: q.p, n: q.n, lo: Math.max(lvl, interp(prof, ss[i]) - 0.3), hi: interp(prof, ss[i]) + 0.05 })), 0.03))
        // handrail on brackets along the walls of the lower run and the turn
        const railEnd = path.corners[1] ?? total
        const rs = ss.filter(s => s <= railEnd + 1e-6)
        const hull = upperHull(prof.filter(p => p[0] <= railEnd + 0.3))
        const railAt = alongPath(path.pts, path.inward, rs).map((q, i) => ({ p: add(q.p, mul(norm(q.n), 0.065)), h: interp(hull, rs[i]) + RAIL_STAIR }))
        if (railAt.length >= 2) {
          oak.push(tube(railAt, 0.021))
          const L = rs[rs.length - 1] - rs[0]
          const nb = Math.max(2, Math.round(L / 0.9) + 1)
          for (let i = 0; i < nb; i++) {
            let s = rs[0] + 0.15 + ((L - 0.3) * i) / (nb - 1)
            // never in a corner, where the rose would sit across two walls
            for (const c of path.corners) if (Math.abs(s - c) < BRACKET_CORNER) s = s < c ? c - BRACKET_CORNER : c + BRACKET_CORNER
            metal.push(...bracket(path, rs, railAt, s))
          }
        }
      }
    }
  }

  // the mittvang, closed from the floor up to just above the upper run's nosings
  if (post) {
    const bb = { x0: Math.min(...post.map(p => p[0])), x1: Math.max(...post.map(p => p[0])), y0: Math.min(...post.map(p => p[1])), y1: Math.max(...post.map(p => p[1])) }
    const along: P2[] = bb.y1 - bb.y0 >= bb.x1 - bb.x0 ? [[bb.x0, bb.y0], [bb.x0, bb.y1]] : [[bb.x0, bb.y0], [bb.x1, bb.y0]]
    const t = Math.min(bb.x1 - bb.x0, bb.y1 - bb.y0)
    const prof = postProfile(steps, post, along)
    if (prof.length >= 2) {
      const ss = prof.map(p => p[0])
      const at = alongPath(along, [along[1][1] - along[0][1] > 0 ? [1, 0] : [0, 1]], ss)
      white.push(sweep(at.map((q, i) => ({ p: q.p, n: q.n, lo: lvl, hi: prof[i][1] + 0.05 })), t))
    }
  }
  return { oak: merged(oak, true), white: merged(white), under: merged(soffits), metal: merged(metal) }
}

/**
 * A spiral stair: oak wedge treads with open risers round a round pole, a baluster on the rim at
 * every tread's front and middle and a handrail winding up over them. The pole goes on up to the
 * height of the railing round the hole on the floor above. Tread thickness, pole and rail sizes
 * are standard sizes, not drawn.
 */
function spiralGeometry(stair: StairStep[], post: P2[] | null, lvl: number, upper: number) {
  const steps = stepInfo(stair, lvl, upper)
  if (!steps.length) return null
  const oak: THREE.BufferGeometry[] = [], white: THREE.BufferGeometry[] = [], metal: THREE.BufferGeometry[] = []
  // the pole's middle: the post's, else the corner all the steps share
  const all = stair.flatMap(st => st.polygon)
  const c: P2 = post?.length ? [post.reduce((t, p) => t + p[0], 0) / post.length, post.reduce((t, p) => t + p[1], 0) / post.length]
    : [all.reduce((t, p) => t + p[0], 0) / all.length, all.reduce((t, p) => t + p[1], 0) / all.length]
  const poleR = post?.length ? Math.max(...post.map(p => len(sub(p, c)))) : 0.06
  const R = Math.max(...all.map(p => len(sub(p, c))))
  const T = 0.05
  for (const st of steps) {
    // the tread, with a nosing over the step below
    const n = st.front >= 0 ? outward(st.poly, st.front) : null
    const poly = n ? st.poly.map((p, i) => (i === st.front || i === (st.front + 1) % st.poly.length ? add(p, mul(n, NOSING)) : p)) : st.poly
    oak.push(prism(poly, st.top - T, st.top))
    // a steel bearer under the tread's middle, from the pole out
    const rim = st.poly.filter(p => len(sub(p, c)) > R - 0.01)
    const mid = rim.length ? norm(sub(mul(rim.reduce((t, p) => add(t, p), [0, 0] as P2), 1 / rim.length), c)) : null
    if (mid) metal.push(bar(add(c, mul(mid, poleR)), add(c, mul(mid, R - 0.08)), 0.04, st.top - T - 0.05, st.top - T))
  }
  // the pole
  const pole = new THREE.CylinderGeometry(poleR, poleR, upper + RAIL_FLOOR - lvl, 20)
  pole.translate(c[0], (lvl + upper + RAIL_FLOOR) / 2, -c[1])
  white.push(pole)
  // the balustrade on the rim: where each rim point is, how high the line through the nosings is there, and what it stands on
  const ang = (p: P2) => Math.atan2(p[1] - c[1], p[0] - c[0])
  const pts: { p: P2; line: number; foot: number; a: number }[] = []
  steps.forEach((st, k) => {
    const rim = st.poly.filter(p => len(sub(p, c)) > R - 0.01)
    if (rim.length < 2 || st.front < 0) return
    const [fa, fb] = edge(st.poly, st.front)
    const f = len(sub(fa, c)) > len(sub(fb, c)) ? fa : fb
    // from the nosing's end round to the back edge's
    let a0 = ang(f)
    const sorted = rim.map(p => { let d = ang(p) - a0; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return { p, d } }).sort((x, y) => Math.abs(x.d) - Math.abs(y.d))
    const span = Math.abs(sorted[sorted.length - 1].d) || 1
    sorted.forEach((q, j) => {
      const last = j === sorted.length - 1
      if (last && k < steps.length - 1) return // the next step's first point
      const t = Math.abs(q.d) / span
      pts.push({ p: q.p, line: st.top + (st.nextTop - st.top) * t, foot: last ? st.nextTop : st.top, a: (a0 = ang(q.p)) })
    })
  })
  const inset = (p: P2) => add(p, mul(norm(sub(c, p)), 0.04))
  for (const q of pts) white.push(bar(add(inset(q.p), [-0.011, 0]), add(inset(q.p), [0.011, 0]), 0.022, q.foot, q.line + RAIL_STAIR - 0.02))
  if (pts.length >= 2) oak.push(tube(pts.map(q => ({ p: inset(q.p), h: q.line + RAIL_STAIR })), 0.022))
  return { oak: merged(oak, true), white: merged(white), under: null, metal: merged(metal) }
}

/**
 * The open side of a stair, for tests: the piers where winders turn on it and the open edges that
 * get a string. Empty when every edge is against a wall or the mittvang.
 */
export function stairOpenSide(st: EStair, lvl: number, upper: number) {
  const steps = stepInfo(st.steps, lvl, upper)
  const path = st.well.length > 2 ? outerPath(st.well, steps) : null
  const open = openSides(steps, path ? path.pts.slice(1).map((p, i) => [path.pts[i], p] as [P2, P2]) : [], st.post)
  return { ...turnPiers(steps, open), fronts: steps.map(x => x.front), backs: steps.map(x => x.back) }
}

/**
 * One stair. `cut` (height above the floor) is a plan view's cut, as in the drawing,
 * where the steps above it are dash-dotted: nothing above it is drawn, nor the stair's underside,
 * so the plan shows what stands under the upper run.
 */
/** An empty triangle: drawing it costs nothing, but it keeps its material's programs compiled. */
const WARM_GEOMETRY = (() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0], 2)); return g })()

/** Copies of the stair's materials cut at height y, both sides drawn so a cut board still looks solid from above. */
function cutCopies(y: number) {
  const plane = [new THREE.Plane(new THREE.Vector3(0, -1, 0), y)]
  const clip = (m: THREE.MeshStandardMaterial) => { const c = m.clone(); c.clippingPlanes = plane; c.clipShadows = true; c.side = THREE.DoubleSide; return c }
  return { oak: clip(fixtureMaterial('oak')), white: clip(fixtureMaterial(PAINT)), metal: clip(BRACKET) }
}
const keptCuts = new Map<number, ReturnType<typeof cutCopies>>()
/** cutCopies made once per height and never let go (the house build's `warm`). */
function keptCut(y: number) {
  const k = Math.round(y * 1000)
  let c = keptCuts.get(k)
  if (!c) keptCuts.set(k, (c = cutCopies(y)))
  return c
}

export function Stair({ b, stair, cut, warm }: { b: Building; stair: EStair; cut?: number
  /**
   * The house build: the cut heights the stair can be cut at, kept ready from the start. A room on
   * the floor the stair starts on cuts it; without this the first such room (and the first one
   * after every visit upstairs, when the cut copies were let go) compiled six shader programs in
   * the middle of the flight, a freeze of seconds on a tablet. The cut copies for these heights
   * are made once, drawn on an empty triangle (and in the shadow pass) from the start, and kept.
   */
  warm?: readonly number[] }) {
  const lvl = b.floors[stair.from].level
  const upper = b.floors[stair.to]?.level ?? lvl + 2.8
  // a room with a ceiling of its own on the floor the stair starts on is the room under the stair
  const under = b.floors[stair.from].rooms.find(r => r.ceiling && r.polygon) ?? null
  // rebuilt only when the stair or the room under it changes, not on every edit of the variant
  const geos = useMemo(() => (!stair.steps.length ? null : stair.spiral ? spiralGeometry(stair.steps, stair.post, lvl, upper)
    : stairGeometry(stair.steps, stair.post, stair.well.length > 2 ? stair.well : null, lvl, upper, under)), [stair, lvl, upper, under])
  useEffect(() => () => disposeAll(geos), [geos])
  // in a plan view: clipped copies, both sides drawn so a cut board still looks solid from above
  const kept = !!warm && cut != null && warm.includes(cut)
  const clipped = useMemo(() => (cut == null ? null : kept ? keptCut(lvl + cut) : cutCopies(lvl + cut)), [cut, lvl, kept])
  useEffect(() => () => { if (clipped && !kept) Object.values(clipped).forEach(m => m.dispose()) }, [clipped, kept])
  const mats = clipped ?? { oak: fixtureMaterial('oak'), white: fixtureMaterial(PAINT), metal: BRACKET }
  const warmMats = useMemo(() => (warm ?? []).flatMap(c => { const k = keptCut(lvl + c); return [k.oak, k.white, k.metal] }), [warm, lvl])

  if (!geos) return null
  const ud = { kind: 'stair' }
  return (
    <group userData={ud}>
      {warmMats.map((m, i) => <mesh key={`warm${i}`} geometry={WARM_GEOMETRY} material={m} castShadow={i % 3 < 2} receiveShadow={i % 3 < 2} frustumCulled={false} raycast={noRaycast} userData={{ noDigest: true }} />)}
      {geos.oak && <mesh geometry={geos.oak} material={mats.oak} castShadow receiveShadow />}
      {geos.white && <mesh geometry={geos.white} material={mats.white} castShadow receiveShadow />}
      {geos.under && cut == null && <mesh geometry={geos.under} material={SOFFIT} receiveShadow />}
      {geos.metal && <mesh geometry={geos.metal} material={mats.metal} raycast={noRaycast} />}
    </group>
  )
}

const SOFFIT = new THREE.MeshStandardMaterial({ color: '#f1f0eb', roughness: 0.9, side: THREE.DoubleSide })
/** Satin nickel handrail brackets: light enough to read against white walls on every quality level, where a metal without reflections would turn dark. */
const BRACKET = new THREE.MeshStandardMaterial({ color: '#c3c5c7', roughness: 0.4, metalness: 0.2 })

const BRACKET_CORNER = 0.12

/** A round rod between two points (three.js coordinates). */
function rod(p0: THREE.Vector3, p1: THREE.Vector3, r: number, seg = 8) {
  const d = p1.clone().sub(p0)
  const g = new THREE.CylinderGeometry(r, r, d.length(), seg)
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()))
  const m = p0.clone().add(p1).multiplyScalar(0.5)
  g.translate(m.x, m.y, m.z)
  return g
}

/**
 * A handrail bracket at distance s along the wall path: a round rose on the wall face, an arm
 * straight out from the wall and an upright into the underside of the rail, so it touches both.
 */
function bracket(path: { pts: P2[]; inward: P2[] }, rs: number[], railAt: { p: P2; h: number }[], s: number) {
  // the wall segment at s and the point on its face
  let acc = 0, seg = path.pts.length - 2
  for (let i = 0; i + 1 < path.pts.length; i++) {
    const L = len(sub(path.pts[i + 1], path.pts[i]))
    if (s <= acc + L || i === path.pts.length - 2) { seg = i; break }
    acc += L
  }
  const a = path.pts[seg], u = norm(sub(path.pts[seg + 1], a)), n = norm(path.inward[seg])
  const w = add(a, mul(u, s - acc))
  // the rail's centre line at s, as drawn
  let k = 0
  while (k + 2 < rs.length && rs[k + 1] < s) k++
  const t = Math.max(0, Math.min(1, (s - rs[k]) / (rs[k + 1] - rs[k] || 1)))
  const r = add(railAt[k].p, mul(sub(railAt[k + 1].p, railAt[k].p), t))
  const rh = railAt[k].h + (railAt[k + 1].h - railAt[k].h) * t
  const out = Math.max(0.03, dot(sub(r, w), n))
  const y = rh - 0.075
  const V = (p: P2, h: number) => new THREE.Vector3(p[0], h, -p[1])
  const elbow = add(w, mul(n, out))
  const knuckle = new THREE.SphereGeometry(0.0075, 8, 6)
  knuckle.translate(elbow[0], y, -elbow[1])
  return [
    rod(V(w, y), V(add(w, mul(n, 0.008)), y), 0.028, 16),
    rod(V(w, y), V(elbow, y), 0.0065),
    rod(V(elbow, y), V(elbow, rh - 0.012), 0.0065),
    knuckle,
  ]
}

/** A round rail through points at given heights, with rounded ends. */
function tube(pts: { p: P2; h: number }[], r: number) {
  const v = pts.map(q => new THREE.Vector3(q.p[0], q.h, -q.p[1]))
  // keep corners tight: a polyline curve, slightly smoothed by extra points next to each corner
  const dense: THREE.Vector3[] = [v[0]]
  for (let i = 1; i < v.length - 1; i++) {
    const a = v[i].clone().lerp(v[i - 1], Math.min(0.5, 0.06 / Math.max(1e-6, v[i].distanceTo(v[i - 1]))))
    const c = v[i].clone().lerp(v[i + 1], Math.min(0.5, 0.06 / Math.max(1e-6, v[i].distanceTo(v[i + 1]))))
    dense.push(a, v[i], c)
  }
  dense.push(v[v.length - 1])
  const curve = new THREE.CatmullRomCurve3(dense, false, 'centripetal')
  // a segment every few centimetres: smooth at the corners and still light for phones
  const g = new THREE.TubeGeometry(curve, Math.max(12, dense.length * 2), r, 8, false)
  const caps = [v[0], v[v.length - 1]].map(p => { const s = new THREE.SphereGeometry(r, 10, 8); s.translate(p.x, p.y, p.z); return s })
  const out = merged([g, ...caps])!
  return out
}

/**
 * The walls' faces round the stairwell, in walking order from the bottom step: from the corner next
 * to the first nosing, round the stairwell polygon, as far as the last step reaches.
 */
function outerPath(well: P2[], steps: StepInfo[]) {
  const first = steps[0]
  if (!first || first.front < 0) return null
  const [fa, fb] = edge(first.poly, first.front)
  // the first nosing's end on the stairwell boundary that is a corner of the stairwell
  const startIdx = well.findIndex(c => near(c, fa) || near(c, fb))
  if (startIdx < 0) return null
  const n = well.length
  // walk in the direction that leaves the first step through its side, not across its nosing
  const other = near(well[startIdx], fa) ? fb : fa
  const dirNext = !onSegment(other, well[startIdx], well[(startIdx + 1) % n])
  const pts: P2[] = []
  for (let k = 0; k < n; k++) pts.push(well[(startIdx + (dirNext ? k : -k) + n) % n])
  // inward normals of each segment
  const inward = pts.slice(1).map((p, i) => {
    const u = norm(sub(p, pts[i]))
    const nn: P2 = [u[1], -u[0]]
    const mid = mul(add(p, pts[i]), 0.5)
    return pointInPolygon(add(mid, mul(nn, 0.01)), well) ? nn : mul(nn, -1)
  })
  const corners: number[] = []
  let acc = 0
  for (let i = 1; i < pts.length - 1; i++) { acc += len(sub(pts[i], pts[i - 1])); corners.push(acc) }
  return { pts, inward, corners }
}

/** The walls' path cut off where it reaches the edge the last step arrives at; null when nothing is left of it. */
function untilArrival(path: NonNullable<ReturnType<typeof outerPath>>, steps: StepInfo[]) {
  const last = steps[steps.length - 1]
  if (!last || last.back < 0) return path
  const [a, c] = edge(last.poly, last.back)
  const i = path.pts.slice(1).findIndex((p, k) => overlapLength(path.pts[k], p, a, c) > 0.05)
  if (i < 0) return path
  if (i === 0) return null
  return { pts: path.pts.slice(0, i + 1), inward: path.inward.slice(0, i), corners: path.corners.slice(0, i - 1) }
}

/** Heights of the nosings that touch the stair post, along its long side, upper run only. */
function postProfile(steps: StepInfo[], post: P2[], along: P2[]): [number, number][] {
  const u = norm(sub(along[1], along[0]))
  const L = len(sub(along[1], along[0]))
  const pts: [number, number][] = []
  const lastTop = steps[steps.length - 1]?.nextTop ?? 0
  for (const st of steps) {
    for (const [e, h] of [[st.front, st.top], ...(st === steps[steps.length - 1] ? [[st.back, lastTop]] : [])] as [number, number][]) {
      if (e < 0) continue
      for (const q of edge(st.poly, e)) {
        if (!onBoundary(q, post, 0.025)) continue
        const s = Math.max(0, Math.min(L, (q[0] - along[0][0]) * u[0] + (q[1] - along[0][1]) * u[1]))
        pts.push([s, h])
      }
    }
  }
  return envelope(pts, L)
}

/** Nosing heights along a railing line from p to q: where each nosing (and the arrival at the top) crosses it. */
function railProfile(steps: StepInfo[], p: P2, q: P2): [number, number][] {
  const L = len(sub(q, p)), u = norm(sub(q, p)), nrm: P2 = [-u[1], u[0]]
  const pts: [number, number][] = []
  const last = steps[steps.length - 1]
  for (const st of steps) {
    for (const [e, h] of [[st.front, st.top], ...(st === last ? [[st.back, st.nextTop]] : [])] as [number, number][]) {
      if (e < 0) continue
      const [a, b] = edge(st.poly, e)
      const da = dot(sub(a, p), nrm), db = dot(sub(b, p), nrm)
      const hits: P2[] = []
      if (Math.abs(da) < 0.025) hits.push(a)
      if (Math.abs(db) < 0.025) hits.push(b)
      if (!hits.length && da * db < 0) hits.push(add(a, mul(sub(b, a), da / (da - db))))
      for (const x of hits) {
        const s = dot(sub(x, p), u)
        if (s > -0.025 && s < L + 0.025) pts.push([Math.max(0, Math.min(L, s)), h])
      }
    }
  }
  return envelope(pts, L)
}

/**
 * The nosings along a line as a profile from 0 to L: where two runs touch the line at the same
 * place the upper one sets the top, and nosings of a lower run under the upper one are left out.
 */
function envelope(pts: [number, number][], L: number): [number, number][] {
  const byS = new Map<number, number>()
  for (const [sv, h] of pts) { const k = Math.round(sv * 1000); byS.set(k, Math.max(byS.get(k) ?? -1, h)) }
  const all = [...byS.entries()].map(([k, h]) => [k / 1000, h] as [number, number]).sort((a, c) => a[0] - c[0])
  if (!all.length) return []
  // the upper run falls away from its top end; the lower run's nosings lie below that envelope
  const desc = all[0][1] >= all[all.length - 1][1]
  const res: [number, number][] = []
  let best = -Infinity
  for (const p of desc ? [...all].reverse() : all) if (p[1] >= best) { best = p[1]; res.push(p) }
  if (desc) res.reverse()
  if (res[0][0] > 0.001) res.unshift([0, res[0][1]])
  if (res[res.length - 1][0] < L - 0.001) res.push([L, res[res.length - 1][1]])
  return res
}

/** Railings round the stair hole on the upper floor, and the slab edge between the floors. */
export function StairRailings({ b, stair: st }: { b: Building; stair: EStair }) {
  const lvl0 = b.floors[st.from].level
  const upLevel = b.floors[st.to]?.level ?? null
  const { steps: stair, well, post, railings } = st
  const spiral = !!st.spiral
  const roomHeight = b.floors[st.from].ceilingHeight
  const geos = useMemo(() => {
    if (upLevel == null || well.length < 3) return null
    const up = { level: upLevel }
    const steps = stepInfo(stair, lvl0, upLevel)
    const oak: THREE.BufferGeometry[] = [], white: THREE.BufferGeometry[] = []
    // slab edge round the hole, between the lower ceiling and the upper floor
    well.forEach((p, i) => {
      const q = well[(i + 1) % well.length]
      const u = norm(sub(q, p))
      let n: P2 = [u[1], -u[0]]
      if (pointInPolygon(add(mul(add(p, q), 0.5), mul(n, 0.01)), well)) n = mul(n, -1)
      const off = mul(n, 0.012)
      white.push(bar(add(p, off), add(q, off), 0.02, lvl0 + roomHeight - 0.002, up.level))
    })
    for (const [p, q] of railings) {
      const overPost = !spiral && post && onBoundary(p, post, 0.02) && onBoundary(q, post, 0.02)
      const L = len(sub(q, p))
      const u = norm(sub(q, p))
      if (spiral) {
        // round a spiral's hole: short level stretches, a slim post where each begins
        const n = Math.max(1, Math.round(L / 0.11))
        for (let i = 1; i < n; i++) {
          const c = add(p, mul(u, (L * i) / n))
          white.push(bar(add(c, mul(u, -0.01)), add(c, mul(u, 0.01)), 0.022, up.level, up.level + RAIL_FLOOR - 0.03))
        }
        oak.push(bar(add(p, mul(u, -0.02)), add(q, mul(u, 0.02)), 0.05, up.level + RAIL_FLOOR - 0.03, up.level + RAIL_FLOOR + 0.015))
        for (const c of [p, q]) white.push(bar(add(c, mul(u, -0.02)), add(c, mul(u, 0.02)), 0.04, up.level, up.level + RAIL_FLOOR - 0.03))
        continue
      }
      // the upper run's open side over the mittvang, or a run's open side inside the hole (an open
      // well between the runs): balusters on the string, handrail along the nosings
      const prof = overPost && post ? postProfile(steps, post, [p, q]) : !onBoundary(mul(add(p, q), 0.5), well, 0.02) ? railProfile(steps, p, q) : []
      if (overPost || (prof.length >= 2 && Math.min(...prof.map(x => x[1])) < up.level - 0.05)) {
        if (prof.length < 2) continue
        const hull = upperHull(prof)
        const ss = Array.from({ length: Math.max(2, Math.floor(L / 0.11)) + 1 }, (_, i) => (L * i) / Math.max(2, Math.floor(L / 0.11)))
        for (const s of ss.slice(1, -1)) {
          const c = add(p, mul(u, s))
          white.push(bar(add(c, mul(u, -0.01)), add(c, mul(u, 0.01)), 0.035, interp(prof, s) + 0.05, interp(hull, s) + RAIL_STAIR - 0.03))
        }
        const rail = ss.map(s => ({ p: add(p, mul(u, s)), h: interp(hull, s) + RAIL_STAIR }))
        oak.push(railBar(rail))
        // newel posts at both ends; where the run meets the hole's edge the post reaches the level railing
        for (const s of [0, L]) {
          const c = add(p, mul(u, s))
          const top = Math.max(interp(hull, s) + RAIL_STAIR, onBoundary(c, well, 0.01) && interp(prof, s) >= up.level - 0.01 ? up.level + RAIL_FLOOR : 0)
          white.push(bar(add(c, mul(u, -0.035)), add(c, mul(u, 0.035)), 0.07, interp(prof, s) + 0.05, top + 0.04))
        }
        continue
      }
      // a level railing on the upper floor
      const n = Math.max(1, Math.floor(L / 0.11))
      for (let i = 1; i < n; i++) {
        const c = add(p, mul(u, (L * i) / n))
        white.push(bar(add(c, mul(u, -0.01)), add(c, mul(u, 0.01)), 0.035, up.level, up.level + RAIL_FLOOR - 0.03))
      }
      oak.push(bar(p, q, 0.06, up.level + RAIL_FLOOR - 0.03, up.level + RAIL_FLOOR + 0.015))
      white.push(bar(p, q, 0.035, up.level + 0.05, up.level + 0.09))
      for (const c of [p, q]) white.push(bar(add(c, mul(u, -0.035)), add(c, mul(u, 0.035)), 0.07, up.level, up.level + RAIL_FLOOR + 0.04))
    }
    return { oak: merged(oak, true), white: merged(white) }
  }, [stair, well, post, railings, lvl0, upLevel, roomHeight, spiral])
  useEffect(() => () => disposeAll(geos), [geos])
  if (!geos) return null
  return (
    <group userData={{ kind: 'stair' }}>
      {geos.oak && <mesh geometry={geos.oak} material={fixtureMaterial('oak')} castShadow receiveShadow />}
      {geos.white && <mesh geometry={geos.white} material={fixtureMaterial(PAINT)} castShadow receiveShadow />}
    </group>
  )
}

/** A rectangular handrail (60 × 45) through points at given heights. */
function railBar(pts: { p: P2; h: number }[]) {
  const parts: THREE.BufferGeometry[] = []
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], c = pts[i + 1]
    const L = len(sub(c.p, a.p))
    const dh = c.h - a.h
    const g = new THREE.BoxGeometry(Math.hypot(L, dh) + 0.004, 0.045, 0.06)
    g.rotateZ(Math.atan2(dh, L))
    g.rotateY(Math.atan2(c.p[1] - a.p[1], c.p[0] - a.p[0]))
    g.translate((a.p[0] + c.p[0]) / 2, (a.h + c.h) / 2, -(a.p[1] + c.p[1]) / 2)
    parts.push(g)
  }
  return merged(parts)!
}
