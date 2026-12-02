// Roofs as convex bodies (Building.roofKind 'bodies'): gable in either direction, shed, hip on a
// rectangle, flat. Each body is drawn from its planes (core/geometry/roofSolid.ts): the faces
// outside, the ceiling inside, boards along the edges and a ridge cap. Walls and ceilings under a
// body are cut by the same planes with WebGL clip planes, so nothing needs to be modelled twice.
//
// Bodies that cross (the wings of an L, a dormer on the main roof) are trimmed against each other:
// each shows only where it is the one on top, outside and inside, and a body that stands up
// through another gets cheeks along its sides. A dormer is a small `main` body.
//
// Not drawn yet: cut-outs in a roof.
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { planeZ, type RoofPlane } from '../../core/model/roof'
import { bodyOver, ceilingFaceZ, ceilingFaces, roofCheeks, roofEdges, roofFaces, roofLining, solidCovers, solidSurfaceZ, type LiningCheek, type RoofCheek, type RoofSolid } from '../../core/geometry/roofSolid'
import { floorRoof, roofCeilingAt, wallDir, type Building, type P2 } from '../building'
import { markOutdoor, setUvMetres, surfaceMaterial } from '../textures'

export type Clip = { key: string; planes: THREE.Plane[] }

/** The three.js clip plane that keeps what is below a roof plane lowered by `drop` (plan y is -z). */
function keepBelow(pl: RoofPlane, drop: number) {
  const s = pl.slope
  return new THREE.Plane(new THREE.Vector3(pl.up[0] * s, -1, -pl.up[1] * s), pl.z0 - drop - (pl.origin[0] * pl.up[0] + pl.origin[1] * pl.up[1]) * s).normalize()
}

/**
 * Outer walls and what stands in them (window frames in a gable) end this far under the roof's
 * outer surface, inside its thickness: cut exactly at the surface their edges flicker through the tiles.
 */
const OUTER_DROP = 0.02

const clips = new Map<string, Clip>()
/**
 * The planes that cut what stands under a body: its outer surface for outer walls, its ceiling for
 * everything inside. `bounded` adds the four sides of the body's rectangle: for a floor or a flat
 * ceiling, which is drawn once for each body, so a dormer's copy stays inside the dormer instead of
 * running on under its planes right across the house.
 */
export function solidClip(body: RoofSolid, outer: boolean, bounded = false): Clip {
  // the key names the planes themselves, so two homes never share a cached material by accident
  const sig = body.planes.map(pl => [pl.origin[0], pl.origin[1], pl.up[0], pl.up[1], pl.z0, pl.slope].map(v => v.toFixed(4)).join(',')).join(';')
  const box = bounded ? `|box${[body.origin[0], body.origin[1], body.r[0], body.r[1], body.length, body.width].map(v => v.toFixed(4)).join(',')}` : ''
  const key = `body|${outer ? 'o' : `u${body.thickness.toFixed(3)}|${body.ceilingCap?.toFixed(3) ?? ''}`}|${sig}${box}`
  let c = clips.get(key)
  if (!c) {
    const planes = body.planes.map(pl => keepBelow(pl, outer ? OUTER_DROP : body.thickness))
    if (!outer && body.ceilingCap != null) planes.push(new THREE.Plane(new THREE.Vector3(0, -1, 0), body.ceilingCap))
    if (bounded) {
      // plan direction d as a three.js normal is (d.x, 0, -d.y)
      const side = (d: P2, from: number, sign: 1 | -1) => new THREE.Plane(new THREE.Vector3(d[0] * sign, 0, -d[1] * sign), -sign * (body.origin[0] * d[0] + body.origin[1] * d[1] + from))
      planes.push(side(body.r, 0, 1), side(body.r, body.length, -1), side(body.v, 0, 1), side(body.v, body.width, -1))
    }
    clips.set(key, (c = { key, planes }))
  }
  return c
}

/**
 * How the roof cuts a stretch of wall: by the body over its middle, the highest one where bodies
 * overlap. A wall that runs from under one body to under another is first split where the body
 * changes (core/geometry/roofSolid.ts bodyChanges), so each stretch has one body over all of it.
 */
export function bodyClip(b: Building, wall: { a: P2; b: P2 }, outer: boolean, floorIdx?: number): Clip | undefined {
  if (!b.roofBodies.length) return undefined
  // what stands inside a floor with a lining under the roof ends at the lining (building.ts floorRoof)
  const bodies = outer || floorIdx == null ? b.roofBodies : floorRoof(b, floorIdx)
  const mid: P2 = [(wall.a[0] + wall.b[0]) / 2, (wall.a[1] + wall.b[1]) / 2]
  const strict = bodyOver(bodies, mid, !outer)
  if (strict >= 0) return solidClip(bodies[strict], outer)
  // a wall just outside every body (under an eave): the nearest one that reaches it
  const over = bodies.filter(s => solidCovers(s, mid, 0.3))
  const body = (over.length ? over : bodies).reduce((best, s) => (solidSurfaceZ(s, mid) > solidSurfaceZ(best, mid) ? s : best))
  return solidClip(body, outer)
}

/** A convex plan polygon lifted to heightAt, facing up, UVs in plan metres. */
function liftConvex(poly: P2[], heightAt: (p: P2) => number, uvAt?: (p: P2) => [number, number]) {
  const pos: number[] = [], idx: number[] = []
  for (const p of poly) pos.push(p[0], heightAt(p), -p[1])
  for (let i = 1; i + 1 < poly.length; i++) idx.push(0, i, i + 1)
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  if (g.attributes.normal.getY(0) < 0) {
    for (let k = 0; k < idx.length; k += 3) [idx[k + 1], idx[k + 2]] = [idx[k + 2], idx[k + 1]]
    g.setIndex(idx)
    g.computeVertexNormals()
  }
  if (uvAt) g.setAttribute('uv', new THREE.Float32BufferAttribute(poly.flatMap(uvAt), 2))
  else setUvMetres(g, 'xz')
  return g
}

/** Texture coordinates on a roof plane in metres: u along the contour, v up the slope (tiles lie in courses). */
const slopeUv = (pl: RoofSolid['planes'][number]) => (p: P2): [number, number] => {
  const k = Math.sqrt(1 + pl.slope * pl.slope)
  return [-p[0] * pl.up[1] + p[1] * pl.up[0], ((p[0] - pl.origin[0]) * pl.up[0] + (p[1] - pl.origin[1]) * pl.up[1]) * k]
}

/** A vertical strip along a plan edge, between two heights at each end. */
function strip(a: P2, b: P2, a0: number, a1: number, b0: number, b1: number) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute([a[0], a0, -a[1], b[0], b0, -b[1], b[0], b1, -b[1], a[0], a1, -a[1]], 3))
  g.setIndex([0, 1, 2, 0, 2, 3])
  g.computeVertexNormals()
  return g
}

/** A box along a plan edge that may slope: `t` thick, from `drop` below the line through the two heights up to `rise` above it. */
function beam(a: P2, b: P2, za: number, zb: number, t: number, drop: number, rise: number) {
  const run = Math.hypot(b[0] - a[0], b[1] - a[1])
  const L = Math.hypot(run, zb - za)
  const g = new THREE.BoxGeometry(L, drop + rise, t)
  g.translate(0, (rise - drop) / 2, 0)
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, Math.atan2(b[1] - a[1], b[0] - a[0]), Math.atan2(zb - za, run), 'YXZ'))
  m.setPosition((a[0] + b[0]) / 2, (za + zb) / 2, -(a[1] + b[1]) / 2)
  return g.applyMatrix4(m)
}

/** Open eaves: how thick the boards under the tiles are, and the rafters' width and depth under them. */
const PLANK = 0.05, RAFTER_W = 0.08, RAFTER_D = 0.13

function Body({ s, b, felt, ceiling, trim, dark, courses }: { s: RoofSolid; b: Building; felt: THREE.Material; ceiling: THREE.Material; trim: THREE.Material; dark: THREE.Material; courses: boolean }) {
  const geos = useMemo(() => {
    // the other bodies trim this one: it is drawn only where it is the one on top
    const others = b.roofBodies.filter(o => o !== s)
    const top = roofFaces(s, others).map(f => liftConvex(f.polygon, p => planeZ(s.planes[f.plane], p), courses ? slopeUv(s.planes[f.plane]) : undefined))
    const open = s.rafters
    // open eaves: no flat soffit; the boards follow the slope just under the tiles
    const faces = ceilingFaces(s, others)
    const under = faces.filter(f => !open || f.kind !== 'soffit').map(f => liftConvex(f.polygon, p => ceilingFaceZ(s, f, p)))
    const boardsUnder = open ? faces.filter(f => f.kind === 'soffit').map(f => liftConvex(f.polygon, p => planeZ(s.planes[f.plane], p) - PLANK)) : []
    const boards: THREE.BufferGeometry[] = [], caps: THREE.BufferGeometry[] = [], rafters: THREE.BufferGeometry[] = []
    // the ceiling height at the roof's edge, where the boards end
    const below = (z: number) => Math.max(s.soffit, z - s.thickness)
    for (const e of roofEdges(s, others)) {
      if (e.kind === 'ridge') { caps.push(beam(e.a, e.b, e.za, e.zb, 0.16, 0.02, 0.05)); continue }
      // the cut end of an eave: closed from the soffit up to the roof
      if (e.kind === 'end') { if (!open) boards.push(strip(e.a, e.b, s.soffit, e.za, s.soffit, e.zb)); continue }
      // a board closes the roof's thickness along every outer edge; open eaves show only the boards' edge
      const lo = open ? [e.za - PLANK, e.zb - PLANK] : e.kind === 'eave' ? [s.soffit, s.soffit] : [below(e.za), below(e.zb)]
      boards.push(strip(e.a, e.b, Math.min(lo[0], e.za - 0.02), e.za, Math.min(lo[1], e.zb - 0.02), e.zb))
      if (!open || e.kind !== 'eave') continue
      // rafter ends: from just inside the eave back to the facade, under the boards, square to the eave
      const mid: P2 = [(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2]
      const pl = s.planes.reduce((low, q) => (planeZ(q, mid) < planeZ(low, mid) ? q : low))
      const L = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1])
      const u: P2 = [(e.b[0] - e.a[0]) / L, (e.b[1] - e.a[1]) / L]
      const reach = s.overhang.eave + 0.15
      // keep clear of the hips at the ends, where the rafters would run out of the face
      const n = Math.floor((L - 2 * (s.overhang.eave + 0.1)) / open.spacing)
      if (n < 1) continue
      const start = (L - n * open.spacing) / 2
      for (let k = 0; k <= n; k++) {
        const p0: P2 = [e.a[0] + u[0] * (start + k * open.spacing) + pl.up[0] * 0.04, e.a[1] + u[1] * (start + k * open.spacing) + pl.up[1] * 0.04]
        const p1: P2 = [p0[0] + pl.up[0] * reach, p0[1] + pl.up[1] * reach]
        rafters.push(beam(p0, p1, planeZ(pl, p0) - PLANK, planeZ(pl, p1) - PLANK, RAFTER_W, RAFTER_D, 0))
      }
    }
    // roof windows lie on the face under them
    const panes: THREE.BufferGeometry[] = [], frames: THREE.BufferGeometry[] = []
    for (const w of b.skylights) {
      if (w.bodyId ? w.bodyId !== s.id : !solidCovers(s, w.at)) continue
      const pl = s.planes.reduce((low, q) => (planeZ(q, w.at) < planeZ(low, w.at) ? q : low))
      // along the contour and down the slope
      const u: P2 = [-pl.up[1], pl.up[0]], d = pl.up
      const quad = (hw: number, hd: number, lift: number) => liftConvex(
        ([[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]] as P2[]).map(([i, j]) => [w.at[0] + u[0] * i + d[0] * j, w.at[1] + u[1] * i + d[1] * j] as P2),
        p => planeZ(pl, p) + lift,
      )
      panes.push(quad(w.width / 2, w.depth / 2, 0.03))
      frames.push(quad(w.width / 2 + 0.05, w.depth / 2 + 0.05, 0.02))
    }
    return { top, under, boards, caps, panes, frames, boardsUnder, rafters }
  }, [s, b.skylights, b.roofBodies, courses])
  useEffect(() => () => Object.values(geos).flat().forEach(g => g.dispose()), [geos])
  const eaves = useMemo(() => (s.rafters ? markOutdoor(new THREE.MeshStandardMaterial({ color: s.rafters.color, roughness: 0.75, side: THREE.DoubleSide })) : null), [s.rafters])
  useEffect(() => () => eaves?.dispose(), [eaves])
  const ud = { kind: 'roof' }
  return (
    <group userData={ud}>
      {geos.top.map((g, i) => <mesh key={`t${i}`} geometry={g} material={felt} castShadow receiveShadow userData={ud} />)}
      {geos.under.map((g, i) => <mesh key={`u${i}`} geometry={g} material={ceiling} receiveShadow userData={ud} />)}
      {geos.boards.map((g, i) => <mesh key={`b${i}`} geometry={g} material={eaves ?? trim} castShadow userData={ud} />)}
      {eaves && geos.boardsUnder.map((g, i) => <mesh key={`bu${i}`} geometry={g} material={eaves} receiveShadow userData={ud} />)}
      {eaves && geos.rafters.map((g, i) => <mesh key={`r${i}`} geometry={g} material={eaves} castShadow receiveShadow userData={ud} />)}
      {geos.caps.map((g, i) => <mesh key={`c${i}`} geometry={g} material={dark} castShadow userData={ud} />)}
      {geos.frames.map((g, i) => <mesh key={`f${i}`} geometry={g} material={dark} userData={ud} />)}
      {geos.panes.map((g, i) => <mesh key={`p${i}`} geometry={g} material={surfaceMaterial('glass')} userData={ud} />)}
    </group>
  )
}

/**
 * One side wall of a body that stands up through another (a dormer's cheek): its inner face, and
 * its outer face a centimetre outside it (the two would flicker in one plane). They reach from the
 * ceiling of the roof below up to just under this body's roof, so neither edge shows.
 */
function cheekGeometry(c: RoofCheek) {
  const q = (p: P2, off: number): P2 => [p[0] + c.inward[0] * off, p[1] + c.inward[1] * off]
  const quad = (a: P2, b: P2, a0: number, a1: number, b0: number, b1: number, towards: P2) => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute([a[0], a0, -a[1], b[0], b0, -b[1], b[0], b1, -b[1], a[0], a1, -a[1]], 3))
    // metres along the cheek and up it, so boards and render keep their scale
    const L = Math.hypot(b[0] - a[0], b[1] - a[1])
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, a0, L, b0, L, b1, 0, a1], 2))
    // wound to face `towards`: as listed, the quad faces the right of a→b in plan
    const nx = b[1] - a[1], ny = -(b[0] - a[0])
    g.setIndex(nx * towards[0] + ny * towards[1] >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2])
    g.computeVertexNormals()
    return g
  }
  const out: P2 = [-c.inward[0], -c.inward[1]]
  return {
    // the inner face stands exactly where the ceiling of the roof below was cut off, so no slit opens
    // between them; the outer face a centimetre outside it, its foot under that roof's surface
    outer: quad(q(c.a, -0.01), q(c.b, -0.01), c.lowA, c.topA - 0.02, c.lowB, c.topB - 0.02, out),
    inner: quad(c.a, c.b, c.lowA, c.topA - 0.02, c.lowB, c.topB - 0.02, c.inward),
  }
}

function Cheeks({ b }: { b: Building }) {
  const geos = useMemo(() => roofCheeks(b.roofBodies).map(cheekGeometry), [b.roofBodies])
  useEffect(() => () => geos.forEach(g => { g.outer.dispose(); g.inner.dispose() }), [geos])
  const facade = useMemo(() => {
    const name = b.materials.facadeSurface
    const m = surfaceMaterial((name === 'render' || name === 'render-scored' || name === 'brick' ? name : 'facade-panel'), { color: b.materials.facade }).clone()
    m.side = THREE.FrontSide
    m.shadowSide = THREE.DoubleSide
    return markOutdoor(m)
  }, [b.materials.facade, b.materials.facadeSurface])
  const paint = useMemo(() => { const m = surfaceMaterial('wall-paint').clone(); m.side = THREE.FrontSide; return m }, [])
  useEffect(() => () => facade.dispose(), [facade])
  useEffect(() => () => paint.dispose(), [paint])
  if (!geos.length) return null
  return (
    <group userData={{ kind: 'roof' }}>
      {geos.map((g, i) => <mesh key={`o${i}`} geometry={g.outer} material={facade} castShadow receiveShadow userData={{ kind: 'roof' }} />)}
      {geos.map((g, i) => <mesh key={`i${i}`} geometry={g.inner} material={paint} receiveShadow userData={{ kind: 'ceiling' }} />)}
    </group>
  )
}

/** A vertical quad along a plan edge between two heights at each end, seen from both sides. */
function cheekQuad(c: LiningCheek) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute([c.a[0], c.lowA, -c.a[1], c.b[0], c.lowB, -c.b[1], c.b[0], c.topB, -c.b[1], c.a[0], c.topA, -c.a[1]], 3))
  const L = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1])
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, c.lowA, L, c.lowB, L, c.topB, 0, c.topA], 2))
  g.setIndex([0, 1, 2, 0, 2, 3])
  g.computeVertexNormals()
  return g
}

/**
 * The lining under the roof on a floor that has one (EFloor.lining): its slopes from the knee wall
 * up to the flat ceiling, the niches the other bodies (dormers) cut into it with their own ceilings
 * and triangular sides, and the opening over a stair's hole, where the roof's own ceiling shows
 * and a face closes the gap between the two all round.
 */
function Lining({ b, fi, ceiling }: { b: Building; fi: number; ceiling: THREE.Material }) {
  const geos = useMemo(() => {
    const f = b.floors[fi], l = f.lining!
    const bodies = floorRoof(b, fi), lined = bodies[l.body]
    const floorZ = f.level, capZ = f.level + f.ceilingHeight
    // the holes of the stairs that arrive here, cut into triangles (the geometry wants convex regions)
    const wells = b.stairs.filter(st => st.to === fi && st.well.length > 2).map(st => st.well)
    const holes: P2[][] = wells.flatMap(well => THREE.ShapeUtils.triangulateShape(well.map(p => new THREE.Vector2(p[0], p[1])), []).map(t => t.map(i => well[i]) as P2[]))
    // A niche is as wide as the room sees it: where a short wall of the floor stands along a side
    // of a dormer (from the knee wall to its front), the niche's side is that wall's inner face,
    // so the cheek above the lining carries on in the wall's plane with no step between them.
    const niche = (o: RoofSolid): RoofSolid => {
      let lo = 0, hi = o.width
      for (const w of f.walls) {
        if (w.kind === 'yttervägg') continue
        const u = wallDir(w)
        if (Math.abs(u[0] * o.r[0] + u[1] * o.r[1]) < 0.99) continue
        const pv = (q: P2) => (q[0] - o.origin[0]) * o.v[0] + (q[1] - o.origin[1]) * o.v[1], pr = (q: P2) => (q[0] - o.origin[0]) * o.r[0] + (q[1] - o.origin[1]) * o.r[1]
        const c = pv(w.a)
        if (Math.max(pr(w.a), pr(w.b)) < 0 || Math.min(pr(w.a), pr(w.b)) > o.length) continue
        if (Math.abs(c) < w.thickness + 0.03) lo = Math.max(lo, c + w.thickness / 2)
        else if (Math.abs(c - o.width) < w.thickness + 0.03) hi = Math.min(hi, c - w.thickness / 2)
      }
      return lo === 0 && hi === o.width ? o : { ...o, origin: [o.origin[0] + o.v[0] * lo, o.origin[1] + o.v[1] * lo], width: hi - lo }
    }
    const parts = roofLining(lined, bodies.filter(o => o !== lined).map(niche), floorZ, capZ, holes)
    const cheeks = [...parts.cheeks]
    // round a stair's hole: from the lining up to the roof's own ceiling (or the flat one), except
    // along an outer wall, which stands there itself
    const atOuterWall = (p: P2) => f.walls.some(w => {
      if (w.kind !== 'yttervägg') return false
      const u = wallDir(w), dx = p[0] - w.a[0], dy = p[1] - w.a[1], s = dx * u[0] + dy * u[1], L = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1])
      return s > -0.05 && s < L + 0.05 && Math.abs(-dx * u[1] + dy * u[0]) < w.thickness / 2 + 0.06
    })
    const low = (p: P2) => Math.min(capZ, Math.max(floorZ, roofCeilingAt(b, p, bodies) ?? capZ))
    const top = (p: P2) => Math.min(capZ, roofCeilingAt(b, p) ?? capZ)
    for (const well of wells) well.forEach((p, i) => {
      const q = well[(i + 1) % well.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.max(1, Math.ceil(L / 0.25))
      for (let k = 0; k < n; k++) {
        const a: P2 = [p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n], c: P2 = [p[0] + ((q[0] - p[0]) * (k + 1)) / n, p[1] + ((q[1] - p[1]) * (k + 1)) / n]
        if (atOuterWall([(a[0] + c[0]) / 2, (a[1] + c[1]) / 2])) continue
        const la = low(a), lc = low(c), ta = Math.max(la, top(a)), tc = Math.max(lc, top(c))
        if (ta - la < 0.01 && tc - lc < 0.01) continue
        cheeks.push({ a, b: c, lowA: la, lowB: lc, topA: ta, topB: tc })
      }
    })
    return {
      under: [...parts.faces, ...parts.niches].map(face => liftConvex(face.polygon, p => face.k[0] * p[0] + face.k[1] * p[1] + face.k[2])),
      cheeks: cheeks.map(cheekQuad),
    }
  }, [b, fi])
  useEffect(() => () => { geos.under.forEach(g => g.dispose()); geos.cheeks.forEach(g => g.dispose()) }, [geos])
  const paint = useMemo(() => { const m = surfaceMaterial('ceiling').clone(); m.side = THREE.DoubleSide; return m }, [])
  useEffect(() => () => paint.dispose(), [paint])
  const ud = { kind: 'ceiling' }
  return (
    <group userData={ud}>
      {geos.under.map((g, i) => <mesh key={`l${i}`} geometry={g} material={ceiling} receiveShadow userData={ud} />)}
      {geos.cheeks.map((g, i) => <mesh key={`c${i}`} geometry={g} material={paint} receiveShadow userData={ud} />)}
    </group>
  )
}

export function RoofBodies({ b, opacity }: { b: Building; opacity: number }) {
  // the project names a tiled roof: tiles in courses up each slope; otherwise felt, as before
  const tiles = b.materials.roofSurface === 'roof-tiles'
  // roof felt that also casts shadows from its single-sided faces
  const felt = useMemo(() => {
    const m = surfaceMaterial(tiles ? 'roof-tiles' : 'roof-felt', { color: b.materials.roof, ...(opacity < 1 ? { opacity } : {}) }).clone()
    m.shadowSide = THREE.DoubleSide
    return markOutdoor(m)
  }, [b.materials.roof, opacity, tiles])
  // the inside is only seen from below, so it renders from below only
  const ceiling = useMemo(() => {
    const m = surfaceMaterial('ceiling').clone()
    m.side = THREE.BackSide
    m.transparent = opacity < 1
    m.opacity = opacity
    return m
  }, [opacity])
  const trim = useMemo(() => markOutdoor(new THREE.MeshStandardMaterial({ color: b.materials.frames, roughness: 0.6, side: THREE.DoubleSide })), [b.materials.frames])
  const dark = useMemo(() => markOutdoor(new THREE.MeshStandardMaterial({ color: new THREE.Color(b.materials.roof).multiplyScalar(0.7), roughness: 0.6, side: THREE.DoubleSide })), [b.materials.roof])
  useEffect(() => () => felt.dispose(), [felt])
  useEffect(() => () => ceiling.dispose(), [ceiling])
  useEffect(() => () => trim.dispose(), [trim])
  useEffect(() => () => dark.dispose(), [dark])
  return (
    <group userData={{ kind: 'roof' }}>
      {b.roofBodies.map(s => <Body key={s.id} s={s} b={b} felt={felt} ceiling={ceiling} trim={trim} dark={dark} courses={tiles} />)}
      {b.roofBodies.length > 1 && <Cheeks b={b} />}
      {b.floors.map((f, fi) => (f.lining ? <Lining key={f.id} b={b} fi={fi} ceiling={ceiling} /> : null))}
    </group>
  )
}
