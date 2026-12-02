// The surroundings of the plot (a SiteScene, made from the project's site): ground, the street
// and paths, neighbouring houses, fences, hedges, retaining walls, trees, boundaries and prickmark.
// Heights of everything except the ground are assumptions; the map gives none. Tree shapes, the
// neighbours' windows, roof tiles and colours, fence boards, the gravel strip round the house, the
// road verges, the surfaces of paths the map only gives edges for and the meadow grass are
// illustration.
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, type ComponentProps, type ComponentRef, type ReactNode } from 'react'
import { useFrame, type ThreeElements } from '@react-three/fiber'
import { Line } from '@react-three/drei'
import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { pointInPolygon } from './building'
import type { SceneTerrain, SiteScene } from './siteScene'
import { terrainField, type TerrainField } from '../core/geometry/terrain'
import { Tag } from './Annotations'
import { nightLift } from './lighting'
import { markOutdoor, surfaceMaterial, setUvMetres, uvMetresBox } from './textures'
import { noise, rng } from './noise'
import { Distant } from './Distant'
import { Village, useKeepInView } from './Village'
import { tintGround } from './village'
import { fadeTrees, treeAnchored, whiteVertices, type TreeAnchor } from './treeFade'
import { cutGround, groundOpenings, pitGeometry } from './groundCut'

type P2 = [number, number]
/** The ground height at a plan point; flat ground is 0 everywhere. */
type HeightAt = (p: P2) => number
const FLAT: HeightAt = () => 0

const v3 = (p: P2, h = 0) => new THREE.Vector3(p[0], h, -p[1])

// Draw order. three.js orders opaque meshes by material before distance, so the far ground, the
// lawn and the trees were often shaded in full under the floors and behind the walls and then
// painted over, and the ground layers (far ground, lawns, roads) over each other. So the house goes
// first, then what stands on the ground, then the ground from its top layer down: a hidden pixel
// then fails the depth test before it is shaded. A group's renderOrder carries to everything in it,
// but a nested group starts again from its own, so every group here sets one.
const AFTER_HOUSE = 1, PATHS = 2, GROUND = 3

const mats = new Map<string, THREE.MeshStandardMaterial>()
const solid = (color: string, roughness = 0.85) => {
  const key = `${color}|${roughness}`
  let m = mats.get(key)
  if (!m) { m = markOutdoor(new THREE.MeshStandardMaterial({ color, roughness })); mats.set(key, m) }
  return m
}

/**
 * Flat polygon at height h, UVs in plan metres. With `hAt` it lies on the ground instead, h above
 * it: its triangles are split until no edge is longer than `maxEdge`, so it follows the slope.
 */
export function flat(poly: P2[], h: number, holes: P2[][] = [], hAt?: HeightAt, maxEdge = 2) {
  const shape = new THREE.Shape(poly.map(p => new THREE.Vector2(p[0], p[1])))
  holes.forEach(hole => shape.holes.push(new THREE.Path(hole.map(p => new THREE.Vector2(p[0], p[1])))))
  const g = new THREE.ShapeGeometry(shape)
  if (hAt && hAt !== FLAT) { const d = drape(g, hAt, h, maxEdge); g.dispose(); return d }
  const pos = g.attributes.position
  for (let i = 0; i < pos.count; i++) pos.setXYZ(i, pos.getX(i), h, -pos.getY(i))
  g.computeVertexNormals()
  setUvMetres(g, 'xz')
  return g
}

/** The ground height at the nearest point of a line: a road lies level across its width. */
function alongLine(line: P2[], hAt: HeightAt): HeightAt {
  return p => {
    let best = Infinity, q: P2 = line[0]
    for (let i = 0; i + 1 < line.length; i++) {
      const a = line[i], b = line[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2))
      const c: P2 = [a[0] + t * dx, a[1] + t * dy], d = (c[0] - p[0]) ** 2 + (c[1] - p[1]) ** 2
      if (d < best) { best = d; q = c }
    }
    return hAt(q)
  }
}

/** At most this many triangles in one draped surface; past it the rest stay coarse. */
const DRAPE_BUDGET = 120_000

/** A plan geometry (x, y in its x and y) as triangles on the ground, `lift` above it, none longer than maxEdge. */
function drape(g: THREE.BufferGeometry, hAt: HeightAt, lift: number, maxEdge: number) {
  const src = g.index ? g.toNonIndexed() : g
  const pos = src.attributes.position
  const todo: [P2, P2, P2][] = []
  for (let i = 0; i + 2 < pos.count; i += 3) todo.push([[pos.getX(i), pos.getY(i)], [pos.getX(i + 1), pos.getY(i + 1)], [pos.getX(i + 2), pos.getY(i + 2)]])
  if (src !== g) src.dispose()
  const done: [P2, P2, P2][] = []
  const d2 = (a: P2, b: P2) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2
  const m2 = maxEdge * maxEdge
  while (todo.length) {
    const [a, b, c] = todo.pop()!
    const ab = d2(a, b), bc = d2(b, c), ca = d2(c, a)
    if (Math.max(ab, bc, ca) <= m2 || done.length + todo.length > DRAPE_BUDGET) { done.push([a, b, c]); continue }
    // split the longest edge at its middle; both halves keep the winding
    if (ab >= bc && ab >= ca) { const m: P2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; todo.push([a, m, c], [m, b, c]) }
    else if (bc >= ca) { const m: P2 = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2]; todo.push([a, b, m], [a, m, c]) }
    else { const m: P2 = [(c[0] + a[0]) / 2, (c[1] + a[1]) / 2]; todo.push([a, b, m], [m, b, c]) }
  }
  const cache = new Map<string, number>()
  const z = (p: P2) => { const k = `${p[0].toFixed(3)},${p[1].toFixed(3)}`; let v = cache.get(k); if (v === undefined) cache.set(k, (v = hAt(p))); return v }
  const out = new Float32Array(done.length * 9)
  done.forEach((t, i) => t.forEach((p, k) => { out[i * 9 + k * 3] = p[0]; out[i * 9 + k * 3 + 1] = z(p) + lift; out[i * 9 + k * 3 + 2] = -p[1] }))
  const r = new THREE.BufferGeometry()
  r.setAttribute('position', new THREE.BufferAttribute(out, 3))
  r.computeVertexNormals()
  setUvMetres(r, 'xz')
  return r
}

/** A simple polygon's outline pushed out by d, with mitred corners. */
function offsetPolygon(poly: P2[], d: number): P2[] {
  let area = 0
  for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; area += a[0] * b[1] - b[0] * a[1] }
  // outward is to the right of each edge on a counter-clockwise outline
  const out = (a: P2, b: P2): P2 => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, s = area > 0 ? 1 : -1; return [s * (b[1] - a[1]) / l, -s * (b[0] - a[0]) / l] }
  return poly.map((p, i) => {
    const n1 = out(poly[(i + poly.length - 1) % poly.length], p), n2 = out(p, poly[(i + 1) % poly.length])
    const k = d / Math.max(0.2, 1 + n1[0] * n2[0] + n1[1] * n2[1])
    return [p[0] + (n1[0] + n2[0]) * k, p[1] + (n1[1] + n2[1]) * k]
  })
}

/** Distance from p to a polygon's outline. */
function distToPoly(p: P2, poly: P2[]) {
  let d = Infinity
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length]
    const dx = b[0] - a[0], dy = b[1] - a[1]
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)))
    d = Math.min(d, Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy))
  }
  return d
}

// ---------- ground ----------
/** A grid over a four-cornered plot (bilinear between its corners), so the lawn can carry vertex colours. */
function quadGrid(c: P2[], step: number, h: number) {
  const nu = Math.max(1, Math.round(Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]) / step))
  const nv = Math.max(1, Math.round(Math.hypot(c[3][0] - c[0][0], c[3][1] - c[0][1]) / step))
  const pos: number[] = [], idx: number[] = []
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      const s = i / nu, t = j / nv
      const x = (1 - s) * (1 - t) * c[0][0] + s * (1 - t) * c[1][0] + s * t * c[2][0] + (1 - s) * t * c[3][0]
      const y = (1 - s) * (1 - t) * c[0][1] + s * (1 - t) * c[1][1] + s * t * c[2][1] + (1 - s) * t * c[3][1]
      pos.push(x, h, -y)
    }
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * (nu + 1) + i, b = a + 1, d = a + nu + 1, e = d + 1
    idx.push(a, b, e, a, e, d)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  // the corners may wind either way; the lawn must face up
  g.computeVertexNormals()
  if (g.attributes.normal.getY(0) < 0) { for (let k = 0; k < idx.length; k += 3) [idx[k + 1], idx[k + 2]] = [idx[k + 2], idx[k + 1]]; g.setIndex(idx); g.computeVertexNormals() }
  setUvMetres(g, 'xz')
  return g
}

/** Gentle colour variation: drier and lusher patches, darker and greener close to the house walls. */
function paintGrass(g: THREE.BufferGeometry, footprint: P2[] | null, scale: number) {
  const pos = g.attributes.position
  const col = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = -pos.getZ(i)
    const n1 = noise(x / (7 * scale), y / (7 * scale), 1), n2 = noise(x / (2.5 * scale), y / (2.5 * scale), 7)
    let k = 1 + 0.11 * n1 + 0.05 * n2
    let dry = Math.max(0, n1) * 0.12
    if (footprint) {
      // the strip by the walls stays damp and shaded
      const d = distToPoly([x, y], footprint)
      const near = Math.max(0, 1 - d / 2.2)
      k *= 1 - 0.18 * near
      dry *= 1 - near
    }
    col[i * 3] = k * (1 + dry * 1.6)
    col[i * 3 + 1] = k * (1 + dry * 0.6)
    col[i * 3 + 2] = k * (1 - dry)
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  return g
}

/** The lawn material with vertex colours; the far ground drops the detail maps (it is mostly seen from afar). */
function grassMaterial(far: boolean) {
  const m = surfaceMaterial('grass').clone()
  m.vertexColors = true
  if (far) {
    m.normalMap = null
    m.roughnessMap = null
    m.roughness = 0.95
    m.color.setRGB(0.9, 0.9, 0.8)
    // at every quality level (see syncSurfaceDetail)
    m.userData.flat = true
  }
  return markOutdoor(m)
}

const _ground = new THREE.Plane()
const _hit = new THREE.Vector3()
const _box = new THREE.Box3()
const UP = new THREE.Vector3(0, 1, 0)
/**
 * Raycast for a flat, level mesh: the ray meets its plane once, inside its bounds or not at all.
 * The far ground's 12 800 triangles are then not tested one by one on every hover of the walk's
 * pointer, and measuring to a point anywhere on the ground still works.
 */
function levelRaycast(this: THREE.Mesh, raycaster: THREE.Raycaster, hits: THREE.Intersection[]) {
  const g = this.geometry
  if (!g.boundingBox) g.computeBoundingBox()
  _box.copy(g.boundingBox!).applyMatrix4(this.matrixWorld)
  const p = raycaster.ray.intersectPlane(_ground.set(UP, -_box.max.y), _hit)
  if (!p || p.x < _box.min.x || p.x > _box.max.x || p.z < _box.min.z || p.z > _box.max.z) return
  // no ground where it is cut away over a basement
  const openings = this.userData.openings as P2[][] | undefined
  if (openings?.some(o => pointInPolygon([p.x, -p.z], o))) return
  const distance = raycaster.ray.origin.distanceTo(p)
  if (distance < raycaster.near || distance > raycaster.far) return
  hits.push({ distance, point: p.clone(), object: this, face: { a: 0, b: 0, c: 0, normal: UP.clone(), materialIndex: 0 } })
}

/** Free geometries and materials that a component made for itself when they are replaced or it goes (same number of arguments every time). */
function useDispose(...things: (THREE.BufferGeometry | THREE.Material | null | undefined)[]) {
  useEffect(() => () => things.forEach(t => t?.dispose()), things) // eslint-disable-line react-hooks/exhaustive-deps
}

/** The openings in the ground (under a basement, round it while it is looked into): every ground layer is cut by them. */
const GroundOpenings = createContext<P2[][]>([])

/** A mesh of a ground layer, less what lies over the openings in the ground (GroundOpenings). */
function GroundMesh({ geometry, userData, ...rest }: Omit<ThreeElements['mesh'], 'geometry'> & { geometry: THREE.BufferGeometry }) {
  const openings = useContext(GroundOpenings)
  const g = useMemo(() => cutGround(geometry, openings), [geometry, openings])
  useEffect(() => () => { if (g !== geometry) g.dispose() }, [g, geometry])
  return <mesh geometry={g} userData={openings.length ? { ...userData, openings } : userData} {...rest} />
}

/** The excavation round a basement while it is the floor looked into: bare soil, sloping up to the ground. */
function Pit({ outline, ground, bottom }: { outline: P2[]; ground: number; bottom: number }) {
  const geo = useMemo(() => pitGeometry(outline, ground, bottom), [outline, ground, bottom])
  useDispose(geo)
  return <mesh geometry={geo} material={surfaceMaterial('gravel', { color: '#8a7a66' })} receiveShadow userData={{ kind: 'ground' }} renderOrder={GROUND} />
}

function Ground({ plot, centre, footprint, hAt, low }: { plot: P2[]; centre: P2; footprint: P2[]; hAt: HeightAt; low: number }) {
  const geos = useMemo(() => {
    // 1.2 km across so its edge fades into the haze; 15 m cells are enough for its colour patches.
    // On a terrain it lies at the lowest ground, under the height field (TerrainGround).
    const far = new THREE.PlaneGeometry(1200, 1200, 80, 80)
    far.rotateX(-Math.PI / 2)
    far.translate(centre[0], -0.03, -centre[1])
    if (hAt !== FLAT) {
      // the far ground follows the slope too, half a metre under the height field where they overlap
      const fp = far.attributes.position
      // the terrain's own surface covers everything near; the far ground lies under it
      for (let i = 0; i < fp.count; i++) fp.setY(i, low - 2)
      far.computeVertexNormals()
    }
    setUvMetres(far, 'xz')
    paintGrass(far, null, 3)
    const onSlope = hAt !== FLAT
    // on a terrain the ground itself is the lawn; the plot's own lawn would only flicker on it
    const lawn = onSlope ? null : plot.length === 4 ? paintGrass(quadGrid(plot, 0.5, -0.01), footprint, 1) : plot.length > 2 ? flat(plot, -0.01) : null
    // illustration: a 0.5 m strip of singel round the plinth (drainage, common practice; not in the drawings)
    const strip = onSlope ? null : flat(offsetPolygon(footprint, 0.5), 0.004, [footprint])
    return { far, lawn, strip }
  }, [plot, footprint, centre[0], centre[1], hAt, low]) // eslint-disable-line react-hooks/exhaustive-deps
  const farMat = useMemo(() => grassMaterial(true), [])
  const lawnMat = useMemo(() => (plot.length === 4 ? grassMaterial(false) : null), [plot.length])
  useDispose(geos.far, geos.lawn, geos.strip, farMat, lawnMat)
  return (
    <group renderOrder={GROUND}>
      {/* the bottom layer, last */}
      <GroundMesh geometry={geos.far} material={farMat} receiveShadow userData={{ kind: 'ground' }} raycast={levelRaycast} renderOrder={1} />
      {geos.lawn && <GroundMesh geometry={geos.lawn} material={lawnMat ?? surfaceMaterial('grass')} receiveShadow userData={{ kind: 'ground' }} />}
      {geos.strip && <GroundMesh geometry={geos.strip} material={surfaceMaterial('gravel')} receiveShadow userData={{ kind: 'ground' }} />}
    </group>
  )
}

// ---------- terrain ----------
const PAD_SURFACE: Record<SceneTerrain['pads'][number]['surface'], 'paving' | 'grass' | 'gravel' | 'asphalt'> = { paved: 'paving', grass: 'grass', gravel: 'gravel', asphalt: 'asphalt', soil: 'gravel' }

/**
 * The ground of a terrain: its triangulated surface (grass, a little behind everything drawn on it
 * so pads and roads win where they lie in the same place), the level pads with their own surfaces
 * and vertical faces where they stand above the ground, and the retaining walls between levels.
 */
function TerrainGround({ t, field, wildFrom, areas }: { t: SceneTerrain; field: TerrainField; wildFrom?: P2; areas?: { kind: string; polygon: P2[] }[] }) {
  const hAt = field.heightAt
  const geos = useMemo(() => {
    // the triangulated surface itself, less what the pads cover (they draw themselves)
    const { points, triangles } = field.mesh
    const pos: number[] = []
    for (const [a, b, c] of triangles) {
      const A = points[a], B = points[b], C = points[c]
      const m: P2 = [(A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3]
      if (field.padAt(m) >= 0) continue
      // plan counter-clockwise faces up
      const ccw = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]) > 0
      for (const P of ccw ? [A, B, C] : [A, C, B]) pos.push(P[0], P[2] - 0.02, -P[1])
    }
    const surface = new THREE.BufferGeometry()
    surface.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    surface.computeVertexNormals()
    setUvMetres(surface, 'xz')
    paintGrass(surface, null, 1)
    // a village: the ground takes the colour of its land use (and the walls are merged, below)
    if (areas) tintGround(surface, areas)
    else if (wildFrom) {
      // with a far view, the ground beyond the mapped streets turns from lawn into the wooded hillside
      // of the far view (illustration), so the two meet without a bright seam
      const p = surface.attributes.position, c = surface.attributes.color
      for (let i = 0; i < p.count; i++) {
        const k = THREE.MathUtils.smoothstep(Math.hypot(p.getX(i) - wildFrom[0], -p.getZ(i) - wildFrom[1]), 90, 380)
        c.setXYZ(i, c.getX(i) * (1 - 0.72 * k), c.getY(i) * (1 - 0.58 * k), c.getZ(i) * (1 - 0.66 * k))
      }
    }
    const bySurface = new Map<string, THREE.BufferGeometry[]>()
    for (const pad of t.pads) {
      const key = `${PAD_SURFACE[pad.surface]}|${pad.color ?? ''}`
      const list = bySurface.get(key) ?? []
      list.push(flat(pad.polygon, pad.z))
      bySurface.set(key, list)
    }
    const pads = [...bySurface.entries()].map(([key, gs]) => {
      const [surface, color] = key.split('|')
      return { key, surface: surface as 'paving' | 'grass' | 'gravel' | 'asphalt', color: color || undefined, g: merged(gs)! }
    })
    // where a pad stands above the ground next to it (a step, a raised bed) its edge is a vertical face
    const side: number[] = []
    for (const pad of t.pads) {
      const poly = pad.polygon
      let area = 0
      for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; area += p[0] * q[1] - q[0] * p[1] }
      for (let i = 0; i < poly.length; i++) {
        const p = poly[i], q = poly[(i + 1) % poly.length]
        const L = Math.hypot(q[0] - p[0], q[1] - p[1])
        if (L < 0.01) continue
        // outward is to the right of a counter-clockwise outline
        const o: P2 = area > 0 ? [(q[1] - p[1]) / L, -(q[0] - p[0]) / L] : [-(q[1] - p[1]) / L, (q[0] - p[0]) / L]
        const k = Math.max(1, Math.ceil(L / 0.5))
        const at = (j: number): P2 => [p[0] + ((q[0] - p[0]) * j) / k, p[1] + ((q[1] - p[1]) * j) / k]
        const below = (c: P2) => Math.min(pad.z, hAt([c[0] + o[0] * 0.12, c[1] + o[1] * 0.12]))
        for (let j = 0; j < k; j++) {
          const c0 = at(j), c1 = at(j + 1), b0 = below(c0), b1 = below(c1)
          if (pad.z - Math.min(b0, b1) < 0.03) continue
          // two triangles facing outward: the outline runs counter-clockwise seen from outside-left
          const [u, v] = area > 0 ? [c0, c1] : [c1, c0]
          const [bu, bv] = area > 0 ? [b0, b1] : [b1, b0]
          side.push(u[0], pad.z, -u[1], v[0], bv - 0.02, -v[1], v[0], pad.z, -v[1], u[0], pad.z, -u[1], u[0], bu - 0.02, -u[1], v[0], bv - 0.02, -v[1])
        }
      }
    }
    const sides = new THREE.BufferGeometry()
    sides.setAttribute('position', new THREE.Float32BufferAttribute(side, 3))
    sides.computeVertexNormals()
    setUvMetres(sides)
    // with a village, every retaining wall in one geometry per material (a few draw calls, not one a stretch)
    const wallGroups = new Map<string, THREE.BufferGeometry[]>()
    if (areas) for (const w of t.walls) {
      const key = `${w.surface ?? ''}|${w.color ?? ''}`
      const list = wallGroups.get(key) ?? []
      w.path.slice(1).forEach((b, j) => {
        const a = w.path[j], L = Math.hypot(b[0] - a[0], b[1] - a[1])
        if (L < 0.02) return
        const off: P2 = [(-(b[1] - a[1]) / L) * (w.thickness / 2), ((b[0] - a[0]) / L) * (w.thickness / 2)]
        const y0 = w.bottom - 0.3, y1 = w.top + w.parapet
        const g = uvMetresBox(L, y1 - y0, w.thickness)
        g.rotateY(Math.atan2(b[1] - a[1], b[0] - a[0]))
        g.translate((a[0] + b[0]) / 2 + off[0], (y0 + y1) / 2, -((a[1] + b[1]) / 2 + off[1]))
        list.push(g)
        // the capping course over the wall's top, a little wider than the wall, in its own material
        if (w.coping) {
          const ck = `brick|${w.coping.color}`, cl = wallGroups.get(ck) ?? []
          const c = uvMetresBox(L + 2 * w.coping.overhang, w.coping.height, w.thickness + 2 * w.coping.overhang)
          c.rotateY(Math.atan2(b[1] - a[1], b[0] - a[0]))
          c.translate((a[0] + b[0]) / 2 + off[0], y1 + w.coping.height / 2, -((a[1] + b[1]) / 2 + off[1]))
          cl.push(c)
          wallGroups.set(ck, cl)
        }
      })
      wallGroups.set(key, list)
    }
    const walls = [...wallGroups.entries()].map(([key, gs]) => ({ key, g: merged(gs) })).filter((x): x is { key: string; g: THREE.BufferGeometry } => !!x.g)
    return { surface, pads, sides, walls }
  }, [t, field, wildFrom?.[0], wildFrom?.[1], areas]) // eslint-disable-line react-hooks/exhaustive-deps
  useDispose(geos.surface, geos.sides)
  useEffect(() => () => { geos.pads.forEach(p => p.g.dispose()); geos.walls.forEach(w => w.g.dispose()) }, [geos])
  const wallMat = (surface: string | null, color: string | null) => surface === 'brick' || surface === 'render' || surface === 'render-scored' || surface === 'concrete' || surface === 'paving'
    ? surfaceMaterial(surface, color ? { color } : undefined)
    : surfaceMaterial('concrete', color ? { color } : undefined)
  const fieldMat = useMemo(() => {
    const m = grassMaterial(false)
    // slopes are rough meadow, not lawn
    m.color.setRGB(1.08, 1.04, 0.8)
    m.polygonOffset = true
    m.polygonOffsetFactor = 1
    m.polygonOffsetUnits = 2
    return m
  }, [])
  useDispose(fieldMat)
  return (
    <group renderOrder={GROUND}>
      <GroundMesh geometry={geos.surface} material={fieldMat} receiveShadow userData={{ kind: 'ground' }} renderOrder={1} />
      {geos.pads.map(p => <GroundMesh key={p.key} geometry={p.g} material={surfaceMaterial(p.surface, p.color ? { color: p.color } : undefined)} receiveShadow userData={{ kind: 'ground' }} />)}
      <mesh geometry={geos.sides} material={surfaceMaterial('concrete')} castShadow receiveShadow userData={{ kind: 'ground' }} />
      <group renderOrder={AFTER_HOUSE}>
        {geos.walls.map(w => { const [surface, color] = w.key.split('|'); return <mesh key={w.key} geometry={w.g} material={wallMat(surface || null, color || null)} castShadow receiveShadow userData={{ kind: 'retaining-wall' }} /> })}
        {!areas && t.walls.map((w, i) => {
          const m = w.surface === 'brick' || w.surface === 'render' || w.surface === 'render-scored' || w.surface === 'concrete' || w.surface === 'paving'
            ? surfaceMaterial(w.surface, w.color ? { color: w.color } : undefined)
            : surfaceMaterial('concrete', w.color ? { color: w.color } : undefined)
          // the wall's face is on the path; its body stands under the edge of the high side (left)
          return w.path.slice(1).map((b, j) => {
            const a = w.path[j], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
            const off: P2 = [(-(b[1] - a[1]) / L) * (w.thickness / 2), ((b[0] - a[0]) / L) * (w.thickness / 2)]
            const seg = <WallSeg key={`${i}-${j}`} a={[a[0] + off[0], a[1] + off[1]]} b={[b[0] + off[0], b[1] + off[1]]} t={w.thickness} y0={w.bottom - 0.3} y1={w.top + w.parapet} material={m} />
            if (!w.coping) return seg
            const ux = (b[0] - a[0]) / L * w.coping.overhang, uy = (b[1] - a[1]) / L * w.coping.overhang
            return [seg, <WallSeg key={`${i}-${j}c`} a={[a[0] + off[0] - ux, a[1] + off[1] - uy]} b={[b[0] + off[0] + ux, b[1] + off[1] + uy]} t={w.thickness + 2 * w.coping.overhang} y0={w.top + w.parapet} y1={w.top + w.parapet + w.coping.height} material={surfaceMaterial('brick', { color: w.coping.color })} />]
          })
        })}
      </group>
    </group>
  )
}

// ---------- neighbours ----------
const FACADES = ['#e8e4da', '#cfd2cf', '#7a2a20', '#d9c38a', '#f2f0ea', '#9aa39b', '#b9a88e']
// concrete and clay tiles; slightly warm greys, since neutral ones read as blue in the shade
const ROOFS = ['#4a4643', '#8a4a35', '#55524f', '#6b4a3d', '#3a3633']
// sheds and garages: falu red, white and grey board cladding (few colours: each one is a texture to draw)
const SHEDS = ['#7a2a20', '#e8e4da', '#6d706c']
const PITCH = (32 * Math.PI) / 180
// south of the Alps: stone, ochre and pale render, terracotta roofs at a low pitch
const FACADES_SOUTH = ['#d8c6a3', '#c7ad86', '#e4d4b5', '#b8a68c', '#d9b98e', '#cfc3ad', '#a99d8b']
const ROOFS_SOUTH = ['#b5643e', '#a85a3a', '#c07850', '#9c5538', '#b86e48']
const PITCH_SOUTH = (20 * Math.PI) / 180
// A guess, not from the map: a flat roof in the south is light gravel or terracotta paving, not the
// dark felt of the north, which read as a black hole in the first view.
const FLAT_ROOF_SOUTH = '#b9ad98'

/** Walls as quads with metre UVs (u round the outline, v up), each facing out of the polygon. */
function wallGeometry(poly: P2[], top: number) {
  let area = 0
  for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; area += a[0] * b[1] - b[0] * a[1] }
  const ccw = area > 0
  const pos: number[] = [], uv: number[] = []
  let run = 0
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length]
    const L = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (L < 0.01) continue
    // outward is to the right of a→b for a counter-clockwise outline
    const [p, q] = ccw ? [a, b] : [b, a]
    const u0 = run, u1 = run + L
    pos.push(p[0], 0, -p[1], q[0], 0, -q[1], q[0], top, -q[1], p[0], 0, -p[1], q[0], top, -q[1], p[0], top, -p[1])
    uv.push(u0, 0, u1, 0, u1, top, u0, 0, u1, top, u0, top)
    run = u1
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.computeVertexNormals()
  return g
}

/** A neighbour's house: walls with windows to the eaves and a gable roof over the long axis (or a flat roof). */
function Neighbour({ poly, height, roof, axisDeg, idx, house, base = 0, south = false, groupRef, color, roofColor, door }: { poly: P2[]; height: number; roof: string; axisDeg: number; idx: number; house: boolean; base?: number; south?: boolean; groupRef?: (g: THREE.Group | null) => void; /** the building's own colours and its garage door, when the site gives them */ color?: string; roofColor?: string; door?: SiteScene['buildings'][number]['door'] }) {
  const pitch = south ? PITCH_SOUTH : PITCH
  const geo = useMemo(() => {
    const a = (axisDeg * Math.PI) / 180
    const ca = Math.cos(a), sa = Math.sin(a)
    // footprint in the long-axis frame
    const local = poly.map(p => [p[0] * ca + p[1] * sa, -p[0] * sa + p[1] * ca] as P2)
    const us = local.map(p => p[0]), vs = local.map(p => p[1])
    const u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs)
    const pitched = roof === 'sadel'
    const rise = pitched ? Math.min(((v1 - v0) / 2) * Math.tan(pitch), Math.max(0.6, height - 2.4)) : 0
    const eave = height - rise
    // walls and gables stop 30 mm under the roof planes, so their top edges do not show through the roof
    const drop = pitched ? 0.03 : 0
    const walls = wallGeometry(poly, eave - drop)
    const toPlan = (u: number, v: number): P2 => [u * ca - v * sa, u * sa + v * ca]
    let roofGeo: THREE.BufferGeometry
    let gables: THREE.BufferGeometry | null = null
    if (pitched) {
      const ov = 0.4
      const fall = ov * Math.tan(pitch)
      const vm = (v0 + v1) / 2
      const c = [toPlan(u0 - ov, v0 - ov), toPlan(u1 + ov, v0 - ov), toPlan(u1 + ov, v1 + ov), toPlan(u0 - ov, v1 + ov)]
      const r = [toPlan(u0 - ov, vm), toPlan(u1 + ov, vm)]
      const P = [...c.map(p => v3(p, eave - fall)), ...r.map(p => v3(p, height))]
      const tri = (i: number, j: number, k: number) => [P[i], P[j], P[k]]
      roofGeo = new THREE.BufferGeometry().setFromPoints([...tri(0, 1, 5), ...tri(0, 5, 4), ...tri(2, 3, 4), ...tri(2, 4, 5)])
      roofGeo.computeVertexNormals()
      setUvMetres(roofGeo)
      // gable triangles in the end walls
      const G = [toPlan(u0, v0), toPlan(u0, v1), toPlan(u0, vm), toPlan(u1, v0), toPlan(u1, v1), toPlan(u1, vm)]
      const g3 = [v3(G[0], eave - drop), v3(G[1], eave - drop), v3(G[2], height - drop), v3(G[3], eave - drop), v3(G[4], eave - drop), v3(G[5], height - drop)]
      gables = new THREE.BufferGeometry().setFromPoints([g3[0], g3[2], g3[1], g3[3], g3[4], g3[5]])
      gables.computeVertexNormals()
      setUvMetres(gables)
    } else {
      // flat roof with a small overhang
      const c = [toPlan(u0 - 0.15, v0 - 0.15), toPlan(u1 + 0.15, v0 - 0.15), toPlan(u1 + 0.15, v1 + 0.15), toPlan(u0 - 0.15, v1 + 0.15)]
      roofGeo = flat(c, eave + 0.02)
    }
    return { walls, roof: roofGeo, gables }
  }, [poly, height, roof, axisDeg, pitch])
  const facade = south ? surfaceMaterial('facade-neighbour', { color: color ?? FACADES_SOUTH[idx % FACADES_SOUTH.length] })
    : house ? surfaceMaterial('facade-neighbour', { color: color ?? FACADES[idx % FACADES.length] }) : surfaceMaterial('facade-panel', { color: color ?? SHEDS[idx % SHEDS.length] })
  const roofMat = useMemo(() => {
    const roofs = south ? ROOFS_SOUTH : ROOFS
    const m = (roof === 'sadel' ? surfaceMaterial('roof-tiles', { color: roofColor ?? roofs[idx % roofs.length] }) : surfaceMaterial('roof-felt', { color: roofColor ?? (south ? FLAT_ROOF_SOUTH : '#2b2b2c') })).clone()
    m.side = THREE.DoubleSide
    return markOutdoor(m)
  }, [roof, idx, south, roofColor])
  // a garage door: a leaf of boards on the wall nearest to where the site puts it, in a frame
  const doorAt = useMemo(() => {
    if (!door) return null
    let best: { c: P2; u: P2; n: P2; d: number } | null = null
    const cx = poly.reduce((t, p) => t + p[0], 0) / poly.length, cy = poly.reduce((t, p) => t + p[1], 0) / poly.length
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy)
      if (L < door.width + 0.2) continue
      const t = Math.max(door.width / 2 + 0.1, Math.min(L - door.width / 2 - 0.1, ((door.at[0] - a[0]) * dx + (door.at[1] - a[1]) * dy) / L))
      const c: P2 = [a[0] + (dx / L) * t, a[1] + (dy / L) * t], d = Math.hypot(c[0] - door.at[0], c[1] - door.at[1])
      let n: P2 = [dy / L, -dx / L]
      if (n[0] * (c[0] - cx) + n[1] * (c[1] - cy) < 0) n = [-n[0], -n[1]]
      if (!best || d < best.d) best = { c, u: [dx / L, dy / L], n, d }
    }
    return best
  }, [door, poly])
  const gableMat = useMemo(() => { const m = facade.clone(); m.side = THREE.DoubleSide; return markOutdoor(m) }, [facade])
  useDispose(geo.walls, geo.roof, geo.gables, roofMat, gableMat)
  return (
    <group ref={groupRef} renderOrder={AFTER_HOUSE} userData={{ kind: 'neighbour' }} position={[0, base, 0]}>
      <mesh geometry={geo.walls} material={facade} castShadow receiveShadow />
      {geo.gables && <mesh geometry={geo.gables} material={gableMat} castShadow receiveShadow />}
      <mesh geometry={geo.roof} material={roofMat} castShadow receiveShadow />
      {door && doorAt && (() => {
        const h = door.height ?? 2.1, yaw = Math.atan2(doorAt.u[1], doorAt.u[0])
        const at = (out: number, y: number): [number, number, number] => [doorAt.c[0] + doorAt.n[0] * out, y, -(doorAt.c[1] + doorAt.n[1] * out)]
        const leaf = solid(door.color ?? '#5b5f5c', 0.7), frame = solid('#f1efe9', 0.7)
        const boards = Math.max(2, Math.round(h / 0.5))
        return (
          <group>
            <mesh position={at(0.02, h / 2)} rotation={[0, yaw, 0]} material={leaf} castShadow><boxGeometry args={[door.width, h, 0.05]} /></mesh>
            {/* the joints between the door's sections */}
            {Array.from({ length: boards - 1 }, (_, k) => <mesh key={k} position={at(0.047, (h * (k + 1)) / boards)} rotation={[0, yaw, 0]} material={solid('#1f2220', 0.9)}><boxGeometry args={[door.width - 0.04, 0.012, 0.004]} /></mesh>)}
            <mesh position={at(0.03, h + 0.05)} rotation={[0, yaw, 0]} material={frame}><boxGeometry args={[door.width + 0.2, 0.1, 0.07]} /></mesh>
            {[-1, 1].map(sd => <mesh key={sd} position={[at(0.03, h / 2)[0] + doorAt.u[0] * sd * (door.width / 2 + 0.05), h / 2, at(0.03, h / 2)[2] - doorAt.u[1] * sd * (door.width / 2 + 0.05)]} rotation={[0, yaw, 0]} material={frame}><boxGeometry args={[0.1, h, 0.07]} /></mesh>)}
          </group>
        )
      })()}
    </group>
  )
}

/**
 * The neighbours of a site without a village, each its own group: one standing in the way while she
 * turns the view is hidden (visible = false) and comes back when the camera has moved on.
 */
function Neighbours({ s, hAt, centre }: { s: SiteScene; hAt: HeightAt | null; centre: P2 }) {
  const groups = useRef<(THREE.Group | null)[]>([])
  const parts = useMemo(() => s.buildings.map(b => ({ poly: b.polygon, base: hAt ? Math.min(...b.polygon.map(hAt)) : 0, top: (hAt ? Math.min(...b.polygon.map(hAt)) : 0) + b.height })), [s.buildings, hAt])
  const house = useMemo(() => new THREE.Vector3(centre[0], (hAt ? hAt(centre) : 0) + 3, -centre[1]), [centre[0], centre[1], hAt]) // eslint-disable-line react-hooks/exhaustive-deps
  useKeepInView(parts, house, (i, hide) => { const g = groups.current[i]; if (g) g.visible = !hide })
  return (
    <>
      {s.buildings.map((b, i) => (
        <Neighbour key={i} idx={i} poly={b.polygon} house={b.house} height={b.height} roof={b.roof} axisDeg={b.axisDeg} base={parts[i].base} south={s.region === 'south'} groupRef={g => { groups.current[i] = g }} color={b.color} roofColor={b.roofColor} door={b.door} />
      ))}
    </>
  )
}

// ---------- trees ----------
const LEAF_GREENS = ['#5a7a3c', '#66853f', '#4f6e36', '#6f8a44', '#4a6834', '#7a8f46']

/** Lumpy crown lobes: a few displaced icosahedra, darker underneath, reused for every tree. */
function lobeGeometry(seed: number) {
  // indexed, so the lumps shade smoothly instead of as facets; 320 triangles a lobe, since an
  // instanced crown is drawn whole whenever any tree is in view (about 150 lobes in all)
  const ico = new THREE.IcosahedronGeometry(1, 2)
  ico.deleteAttribute('uv')
  ico.deleteAttribute('normal')
  const g = mergeVertices(ico)
  ico.dispose()
  const pos = g.attributes.position
  const col = new Float32Array(pos.count * 3)
  const v = new THREE.Vector3()
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i)
    const d = 1 + 0.17 * noise(v.x * 2 + seed, v.y * 2, v.z * 2) + 0.025 * noise(v.x * 5 + seed, v.y * 5, v.z * 5)
    v.multiplyScalar(d)
    pos.setXYZ(i, v.x, v.y, v.z)
    // self-shading: the underside and the inside of the crown are darker
    const k = 0.62 + 0.38 * THREE.MathUtils.smoothstep(v.y, -0.9, 0.7)
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = k
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.computeVertexNormals()
  // wrapped round the lobe, leaves a few centimetres across (the seam disappears in the leaf noise)
  const uv = new Float32Array(pos.count * 2)
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i)
    uv[i * 2] = (Math.atan2(v.z, v.x) / (2 * Math.PI) + 0.5) * 7
    uv[i * 2 + 1] = v.y * 1.75
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  return g
}

function coneGeometry() {
  // 33 segments: three vertices for each of the 11 branch tips round the rim
  const g = new THREE.ConeGeometry(1, 1, 33, 4, true)
  g.translate(0, 0.5, 0)
  const pos = g.attributes.position
  const col = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
    // branch tips: a ragged, drooping rim
    const a = Math.atan2(z, x)
    const rim = 1 - y
    const tip = Math.sin(a * 11 + 2 * noise(x, z, 4))
    const d = 1 + 0.12 * noise(x * 3, y * 3, z * 3) + rim * rim * 0.2 * tip
    pos.setXYZ(i, x * d, y - rim * rim * 0.1 * (1 + tip), z * d)
    const k = 0.6 + 0.4 * y
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = k
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.computeVertexNormals()
  const uv = g.attributes.uv
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 6, uv.getY(i) * 3)
  return g
}

/** An instance: its matrix, colour and, for a tree's part, the tree's anchor (treeFade.tsx). */
interface Inst { m: THREE.Matrix4; c?: THREE.Color; a?: TreeAnchor }

const BARK = new THREE.Color('#5b4b3e')

/**
 * Instance lists for all trees and bushes: crown lobes (three shapes), conifer tiers and trunks with
 * branches. Every part of a tree carries the same anchor, its foot and height, so it fades as one; a
 * bush's lobes carry a negative height and never fade.
 */
export function forest(trees: SiteScene['trees'], hAt: HeightAt = FLAT) {
  const lobes: Inst[][] = [[], [], []], cones: Inst[] = [], wood: Inst[] = []
  const q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3()
  let base = 0, anchor: TreeAnchor = [0, 0, 0, -1, 0]
  const put = (list: Inst[], x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0, ry = 0, rz = 0, c: THREE.Color = BARK) =>
    list.push({ m: new THREE.Matrix4().compose(p.set(x, y + base, z), q.setFromEuler(e.set(rx, ry, rz)), s.set(sx, sy, sz)), c, a: anchor })
  trees.forEach((t, ti) => {
    base = hAt(t.at)
    const r = rng(ti * 7919 + 13)
    const [x, z] = [t.at[0], -t.at[1]]
    anchor = [x, base, z, t.bush ? -1 : t.height, t.crown / 2]
    const green = () => new THREE.Color(LEAF_GREENS[Math.floor(r() * LEAF_GREENS.length)]).multiplyScalar(0.85 + 0.3 * r())
    if (t.bush) {
      const d = t.crown, h = t.height
      for (let k = 0; k < 4; k++) {
        const a = r() * Math.PI * 2, o = d * 0.22 * r()
        put(lobes[k % 3], x + Math.cos(a) * o, h * (0.3 + 0.15 * r()), z + Math.sin(a) * o, d * (0.3 + 0.12 * r()), h * (0.3 + 0.1 * r()), d * (0.3 + 0.12 * r()), 0, r() * 6, 0, green())
      }
      return
    }
    const h = t.height, d = t.crown
    if (t.conifer) {
      // spruce-like: a short trunk and stacked, narrowing tiers of branches
      put(wood, x, 0, z, 0.14, h * 0.3, 0.14)
      const tiers = 8
      for (let k = 0; k < tiers; k++) {
        const f = k / tiers
        const rad = (d / 2) * (1 - f * 0.85) * (0.9 + 0.2 * r())
        const c = new THREE.Color('#2b5429').multiplyScalar(0.8 + 0.35 * r())
        put(cones, x + (r() - 0.5) * 0.12, h * (0.12 + 0.7 * f), z + (r() - 0.5) * 0.12, rad, h * (0.26 - 0.015 * k), rad, (r() - 0.5) * 0.08, r() * 6, (r() - 0.5) * 0.08, c)
      }
      return
    }
    // deciduous: trunk, a few limbs into the crown and 7–9 lobes in an ellipsoid
    const trunk = h * 0.38, cr = d / 2
    put(wood, x, 0, z, 0.2, trunk + 0.6, 0.2)
    const limbs = 3 + Math.floor(r() * 2)
    for (let k = 0; k < limbs; k++) {
      const a = (k / limbs) * Math.PI * 2 + r()
      put(wood, x, trunk * 0.9, z, 0.09, cr * 1.1, 0.09, Math.cos(a) * 0.6, 0, Math.sin(a) * 0.6)
    }
    const cy = trunk + cr * 0.85
    const n = 7 + Math.floor(r() * 3)
    for (let k = 0; k < n; k++) {
      const a = r() * Math.PI * 2, el = (r() - 0.35) * 1.4
      const o = cr * (0.35 + 0.3 * r())
      const ls = cr * (0.45 + 0.2 * r())
      put(lobes[k % 3], x + Math.cos(a) * o * Math.cos(el), cy + Math.sin(el) * o * 0.8, z + Math.sin(a) * o * Math.cos(el), ls, ls * (0.8 + 0.2 * r()), ls, 0, r() * 6, 0, green())
    }
    // a top lobe so the crown is not flat
    put(lobes[0], x, cy + cr * 0.55, z, cr * 0.5, cr * 0.45, cr * 0.5, 0, r() * 6, 0, green())
  })
  return { lobes, cones, wood }
}

function Instances({ geometry, material, items, receive = true, kind }: { geometry: THREE.BufferGeometry; material: THREE.Material; items: Inst[]; receive?: boolean; kind: string }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  // a tree's parts carry its anchor, so the whole tree fades as one (treeFade.tsx)
  const geo = useMemo(() => (items.length && items[0].a ? treeAnchored(geometry, items.map(it => it.a!)) : geometry), [geometry, items])
  useEffect(() => () => { if (geo !== geometry) geo.dispose() }, [geo, geometry])
  useLayoutEffect(() => {
    const im = ref.current
    if (!im) return
    items.forEach((it, i) => { im.setMatrixAt(i, it.m); if (it.c) im.setColorAt(i, it.c) })
    im.instanceMatrix.needsUpdate = true
    if (im.instanceColor) im.instanceColor.needsUpdate = true
    im.computeBoundingSphere()
  }, [items, geo])
  if (!items.length) return null
  return <instancedMesh ref={ref} args={[geo, material, items.length]} castShadow receiveShadow={receive} userData={{ kind }} />
}

function Trees({ trees, hAt = FLAT }: { trees: SiteScene['trees']; hAt?: HeightAt }) {
  const f = useMemo(() => forest(trees, hAt), [trees, hAt])
  const geos = useMemo(() => {
    // white vertex colours and the bark's colour per instance: the trunks share the crowns' program
    const trunk = whiteVertices(new THREE.CylinderGeometry(0.55, 1, 1, 8))
    trunk.translate(0, 0.5, 0)
    return { lobes: [lobeGeometry(1), lobeGeometry(5), lobeGeometry(11)], cone: coneGeometry(), trunk }
  }, [])
  // trees near the eye or in front of the house give way, trunk, limbs and crown together (treeFade.tsx)
  const leaf = useMemo(() => { const m = surfaceMaterial('foliage').clone(); m.vertexColors = true; m.color.set('#ffffff'); return fadeTrees(markOutdoor(m)) }, [])
  const needles = useMemo(() => { const m = leaf.clone(); m.side = THREE.DoubleSide; return fadeTrees(markOutdoor(m)) }, [leaf])
  const bark = useMemo(() => fadeTrees(markOutdoor(new THREE.MeshStandardMaterial({ name: 'site:trunk', vertexColors: true, roughness: 0.95 }))), [])
  useDispose(...geos.lobes, geos.cone, geos.trunk, leaf, needles, bark)
  return (
    <group renderOrder={AFTER_HOUSE}>
      {/* crowns cast shadows but do not shade themselves: solid lobes would self-shadow far more than leaves do */}
      {f.lobes.map((items, i) => <Instances key={i} kind="tree" geometry={geos.lobes[i]} material={leaf} items={items} receive={false} />)}
      <Instances kind="tree" geometry={geos.cone} material={needles} items={f.cones} receive={false} />
      <Instances kind="tree" geometry={geos.trunk} material={bark} items={f.wood} />
    </group>
  )
}

// ---------- hedges, fences, walls ----------
/** A clipped hedge: a box with lumps in it, metre UVs on every side. */
export function hedgeGeometry(a: P2, b: P2, w: number, h: number, seed: number) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1])
  const g = new THREE.BoxGeometry(L, h, w, Math.max(1, Math.round(L / 0.5)), Math.max(1, Math.round(h / 0.5)), 2)
  const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i))
    const [du, dv] = nx > 0.5 ? [w, h] : ny > 0.5 ? [L, w] : [L, h]
    uv.setXY(i, uv.getX(i) * du, uv.getY(i) * dv)
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
    // the same lump for vertices shared by two faces, so no cracks open
    const n = noise(x * 1.6 + seed, y * 1.6, z * 1.6) * 0.06
    const top = y > h / 2 - 0.01 ? 0.92 : 1
    pos.setXYZ(i, x + Math.sign(x) * (Math.abs(x) > L / 2 - 0.01 ? n : 0), y + (y > 0 ? n * 0.7 : 0), (z + Math.sign(z) * n) * top)
  }
  g.computeVertexNormals()
  g.translate(0, h / 2, 0)
  g.rotateY(Math.atan2(b[1] - a[1], b[0] - a[0]))
  g.translate((a[0] + b[0]) / 2, 0, -(a[1] + b[1]) / 2)
  return g
}

function Hedges({ hedges, hAt = FLAT }: { hedges: SiteScene['hedges']; hAt?: HeightAt }) {
  const geo = useMemo(() => {
    const parts: THREE.BufferGeometry[] = []
    hedges.forEach((hd, i) => hd.points.slice(1).forEach((p, j) => {
      const a = hd.points[j]
      // on a slope each stretch stands on the lower of its ends
      if (Math.hypot(p[0] - a[0], p[1] - a[1]) > 0.05) parts.push(hedgeGeometry(a, p, hd.width, hd.height, i * 31 + j).translate(0, Math.min(hAt(a), hAt(p)), 0))
    }))
    const merged = parts.length ? mergeGeometries(parts, false) : null
    parts.forEach(g => g.dispose())
    return merged
  }, [hedges, hAt])
  useDispose(geo)
  const m = surfaceMaterial('foliage', { color: '#3e5b2d' })
  if (!geo) return null
  return <mesh geometry={geo} material={m} castShadow receiveShadow userData={{ kind: 'hedge' }} />
}

/** Wooden fences (type not on the map): posts c/c 2 m, two rails and spaced vertical boards. */
function Fences({ fences, hAt = FLAT }: { fences: SiteScene['fences']; hAt?: HeightAt }) {
  const { posts, boards, rails } = useMemo(() => {
    const posts: Inst[] = [], boards: Inst[] = []
    const rails: THREE.BufferGeometry[] = []
    const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0)
    for (const f of fences) {
      const H = f.height
      f.points.slice(1).forEach((b, j) => {
        const a = f.points[j]
        const L = Math.hypot(b[0] - a[0], b[1] - a[1])
        if (L < 0.05) return
        const ang = Math.atan2(b[1] - a[1], b[0] - a[0])
        q.setFromAxisAngle(up, ang)
        const g0 = Math.min(hAt(a), hAt(b))
        const at = (t: number) => new THREE.Vector3(a[0] + (b[0] - a[0]) * t, 0, -(a[1] + (b[1] - a[1]) * t))
        const np = Math.max(1, Math.round(L / 2))
        for (let k = 0; k <= np; k++) posts.push({ m: new THREE.Matrix4().compose(at(k / np).setY(g0 + H / 2), q, new THREE.Vector3(0.09, H + 0.05, 0.09)) })
        const nb = Math.floor(L / 0.12)
        for (let k = 0; k < nb; k++) boards.push({ m: new THREE.Matrix4().compose(at((k + 0.5) / nb).setY(g0 + 0.05 + (H - 0.1) / 2).add(new THREE.Vector3(Math.sin(ang), 0, Math.cos(ang)).multiplyScalar(0.04)), q, new THREE.Vector3(0.095, H - 0.1, 0.02)) })
        for (const y of [0.25, H - 0.2]) {
          const g = new THREE.BoxGeometry(L, 0.07, 0.045)
          g.applyQuaternion(q)
          const c = at(0.5)
          g.translate(c.x, g0 + y, c.z)
          rails.push(g)
        }
      })
    }
    const merged = rails.length ? mergeGeometries(rails, false) : null
    rails.forEach(g => g.dispose())
    return { posts, boards, rails: merged }
  }, [fences, hAt])
  const box = useMemo(() => new THREE.BoxGeometry(1, 1, 1), [])
  useDispose(rails, box)
  const wood = solid('#8a7a63', 0.9)
  return (
    <group renderOrder={AFTER_HOUSE} userData={{ kind: 'fence' }}>
      <Instances kind="fence" geometry={box} material={solid('#6e604d', 0.9)} items={posts} />
      <Instances kind="fence" geometry={box} material={wood} items={boards} />
      {rails && <mesh geometry={rails} material={wood} castShadow receiveShadow />}
    </group>
  )
}

/** A retaining wall's stretch: a box with metre UVs, so a stone or brick texture keeps its scale. */
function WallSeg({ a, b, t, y0, y1, material }: { a: P2; b: P2; t: number; y0: number; y1: number; material: THREE.Material }) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1])
  const geo = useMemo(() => uvMetresBox(Math.max(L, 0.02), y1 - y0, t), [L, y1, y0, t])
  useDispose(geo)
  if (L < 0.02) return null
  return <mesh geometry={geo} position={[(a[0] + b[0]) / 2, (y0 + y1) / 2, -(a[1] + b[1]) / 2]} rotation={[0, Math.atan2(b[1] - a[1], b[0] - a[0]), 0]} material={material} castShadow receiveShadow userData={{ kind: 'retaining-wall' }} />
}

/** A box along a segment (plan), from y0 to y1. */
function Seg({ a, b, t, y0, y1, material, kind }: { a: P2; b: P2; t: number; y0: number; y1: number; material: THREE.Material; kind?: string }) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1])
  if (L < 0.02) return null
  return (
    <mesh position={[(a[0] + b[0]) / 2, (y0 + y1) / 2, -(a[1] + b[1]) / 2]} rotation={[0, Math.atan2(b[1] - a[1], b[0] - a[0]), 0]} material={material} castShadow receiveShadow userData={kind ? { kind } : undefined}>
      <boxGeometry args={[L, y1 - y0, t]} />
    </mesh>
  )
}

// ---------- roads, paths and land cover ----------
type Quad = [P2, P2, P2, P2]

/** Flat quads at height h as one up-facing geometry, UVs in plan metres. */
function quadsGeometry(quads: Quad[], h: number, hAt: HeightAt = FLAT) {
  const pos: number[] = []
  for (const [a, b, c, d] of quads) {
    for (const [p, q, r] of [[a, b, c], [a, c, d]]) {
      // plan (x, y) is (x, −z): a counter-clockwise triangle in plan faces up
      const turn = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
      for (const v of turn > 0 ? [p, q, r] : [p, r, q]) pos.push(v[0], h + hAt(v), -v[1])
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.computeVertexNormals()
  setUvMetres(g, 'xz')
  return g
}

const unit = (a: P2, b: P2): P2 => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l] }
const along = (p: P2, n: P2, d: number): P2 => [p[0] + n[0] * d, p[1] + n[1] * d]

/**
 * Surfaces for paths the map only draws as edge lines ("bara kanterna är ritade"). Where another
 * edge runs alongside within maxGap, the ground between the two is surfaced; elsewhere the line
 * itself becomes a narrow worn strip, since which side the path lies on is unknown.
 */
function edgeSurfaces(lines: P2[][], maxGap: number) {
  const segs = lines.flatMap((l, li) => l.slice(1).map((b, si) => ({ a: l[si], b, li, si })))
  const partner = (p: P2, n: P2, u: P2, li: number, si: number) => {
    let best = Infinity
    for (const sg of segs) {
      if (sg.li === li && Math.abs(sg.si - si) <= 1) continue
      const ex = sg.b[0] - sg.a[0], ey = sg.b[1] - sg.a[1], L = Math.hypot(ex, ey)
      // only an edge running alongside, not one that crosses or closes the path
      if (L < 1e-6 || Math.abs((ex * u[0] + ey * u[1]) / L) < 0.8) continue
      const den = n[0] * ey - n[1] * ex
      if (Math.abs(den) < 1e-9) continue
      const t = ((sg.a[0] - p[0]) * ey - (sg.a[1] - p[1]) * ex) / den
      const s = ((sg.a[0] - p[0]) * n[1] - (sg.a[1] - p[1]) * n[0]) / den
      if (t > 0.3 && t < maxGap && s >= 0 && s <= 1) best = Math.min(best, t)
    }
    return best
  }
  const paths: Quad[] = [], worn: Quad[] = []
  lines.forEach((l, li) => {
    const S: { p: P2; n: P2; d: [number, number] }[] = []
    for (let si = 0; si + 1 < l.length; si++) {
      const a = l[si], b = l[si + 1], u = unit(a, b), n: P2 = [-u[1], u[0]]
      const m = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.5))
      for (let k = si === 0 ? 0 : 1; k <= m; k++) {
        const p: P2 = [a[0] + ((b[0] - a[0]) * k) / m, a[1] + ((b[1] - a[1]) * k) / m]
        S.push({ p, n, d: [partner(p, n, u, li, si), partner(p, [-n[0], -n[1]], u, li, si)] })
      }
    }
    for (let k = 0; k + 1 < S.length; k++) {
      const s0 = S[k], s1 = S[k + 1]
      let paired = false
      for (const side of [0, 1]) {
        const d0 = s0.d[side], d1 = s1.d[side], sg = side === 0 ? 1 : -1
        if (d0 < Infinity && d1 < Infinity && Math.abs(d0 - d1) < 0.6) {
          paths.push([s0.p, s1.p, along(s1.p, s1.n, sg * d1), along(s0.p, s0.n, sg * d0)])
          paired = true
        }
      }
      if (!paired) worn.push([along(s0.p, s0.n, 0.18), along(s1.p, s1.n, 0.18), along(s1.p, s1.n, -0.18), along(s0.p, s0.n, -0.18)])
    }
  })
  return { paths, worn }
}

/** A gravel verge outside each drawn edge of a road polygon: no kerbs ("ej kantsten"), so the asphalt frays into it. */
function verges(polygon: P2[], edges: P2[][], width: number) {
  const out: Quad[] = []
  for (const e of edges) {
    for (let i = 0; i + 1 < e.length; i++) {
      const a = e[i], b = e[i + 1], u = unit(a, b)
      let n: P2 = [-u[1], u[0]]
      const mid: P2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
      if (pointInPolygon(along(mid, n, 0.2), polygon)) n = [-n[0], -n[1]]
      // a little under the asphalt edge, so the two meet without a gap
      out.push([along(a, n, -0.05), along(b, n, -0.05), along(b, n, width), along(a, n, width)])
    }
  }
  return out
}

/**
 * Land cover outlines as polygons. The map gives some of them as open lines that end on the edge of
 * the extracted area (or continue in another line), so those are joined and closed along that edge.
 */
function landPolygons(items: SiteScene['landcover'], box: { x0: number; x1: number; y0: number; y1: number }) {
  const near = (p: P2, q: P2) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.05
  const out: { kind: string; poly: P2[] }[] = []
  const open = items.filter(l => !l.closed && !near(l.points[0], l.points[l.points.length - 1])).map(l => ({ kind: l.kind, pts: [...l.points] }))
  for (const l of items) if (l.closed || near(l.points[0], l.points[l.points.length - 1])) out.push({ kind: l.kind, poly: l.points.slice(0, near(l.points[0], l.points[l.points.length - 1]) ? -1 : undefined) })
  // chain open lines of the same kind that meet end to start
  for (let changed = true; changed;) {
    changed = false
    for (const a of open) for (const b of open) {
      if (a === b || a.kind !== b.kind || !a.pts.length || !b.pts.length) continue
      if (near(a.pts[a.pts.length - 1], b.pts[0])) { a.pts.push(...b.pts.slice(1)); b.pts = []; changed = true }
    }
  }
  const side = (p: P2) => (Math.abs(p[0] - box.x0) < 0.05 ? 'w' : Math.abs(p[0] - box.x1) < 0.05 ? 'e' : Math.abs(p[1] - box.y0) < 0.05 ? 's' : Math.abs(p[1] - box.y1) < 0.05 ? 'n' : null)
  for (const l of open) {
    if (l.pts.length < 3) continue
    const ea = side(l.pts[l.pts.length - 1]), eb = side(l.pts[0])
    // ends on two sides that meet: close round the corner between them
    if (ea && eb && ea !== eb && (ea === 'w' || ea === 'e') !== (eb === 'w' || eb === 'e')) {
      l.pts.push([ea === 'w' || eb === 'w' ? box.x0 : box.x1, ea === 's' || eb === 's' ? box.y0 : box.y1])
    }
    out.push({ kind: l.kind, poly: l.pts })
  }
  return out
}

const merged = (gs: THREE.BufferGeometry[]) => {
  const g = gs.length ? mergeGeometries(gs, false) : null
  gs.forEach(x => x.dispose())
  return g
}

/** The street, the paths and their verges, and the meadow and grass areas the map marks. */
function Grounds({ s, hAt = FLAT, centre }: { s: SiteScene; hAt?: HeightAt; centre?: P2 }) {
  const geos = useMemo(() => {
    const roads = s.roads
    let surfaces = roads.filter(r => r.polygon && r.polygon.length > 2).map(r => ({ asphalt: r.asphalt, g: flat(r.polygon!, 0.015, [], r.centreline ? alongLine(r.centreline, hAt) : hAt, 1.5) }))
    if (s.village && centre) {
      // a village: far streets coarser and lying on the ground itself, all merged into one mesh per surface
      surfaces.forEach(x => x.g.dispose())
      const parts = roads.filter(r => r.polygon && r.polygon.length > 2).map(r => {
        const d = Math.min(...r.polygon!.map(p => Math.hypot(p[0] - centre[0], p[1] - centre[1])))
        const near = d < 120
        // streets lie level across near the house; paths and steps follow the ground
        const level = near && r.street && r.centreline
        return { asphalt: r.asphalt, g: flat(r.polygon!, level ? 0.015 : 0.06, [], level ? alongLine(r.centreline!, hAt) : hAt, d < 120 ? 1.5 : d < 400 ? 4 : 8) }
      })
      surfaces = [true, false].flatMap(asphalt => { const g = merged(parts.filter(x => x.asphalt === asphalt).map(x => x.g)); return g ? [{ asphalt, g }] : [] })
    }
    const verge = quadsGeometry(roads.filter(r => r.polygon && r.edges).flatMap(r => verges(r.polygon!, r.edges!, 0.45)), 0.012, hAt)
    const walks = edgeSurfaces(roads.filter(r => !r.polygon && !r.street).flatMap(r => r.edges ?? []), 3.8)
    const drives = edgeSurfaces(roads.filter(r => !r.polygon && r.street).flatMap(r => r.edges ?? []), 3.8)
    // the area the map was cut to: everything that reaches its edge ends on it
    const pts = [...roads.flatMap(r => [...(r.polygon ?? []), ...(r.edges ?? []).flat()]), ...s.boundaries.flatMap(b => b.points), ...s.landcover.flatMap(l => l.points)]
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1])
    const box = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }
    const land = pts.length ? landPolygons(s.landcover, box).filter(l => l.poly.length > 2) : []
    const meadow = land.filter(l => l.kind === 'meadow').map(l => paintGrass(flat(l.poly, -0.02 + (hAt === FLAT ? 0 : 0.04), [], hAt, 4), null, 1))
    const lawn = land.filter(l => l.kind === 'grass').map(l => flat(l.poly, -0.02 + (hAt === FLAT ? 0 : 0.04), [], hAt, 3))
    // map areas: a parking lot, a gravel yard, a pond (OpenStreetMap through core/site)
    const pavedArea = land.filter(l => l.kind === 'paved').map(l => flat(l.poly, 0.008, [], hAt, 2))
    const gravelArea = land.filter(l => l.kind === 'gravel').map(l => flat(l.poly, 0.006, [], hAt, 2))
    // water is level: at the lowest ground on its shore
    // On a terrain, water that reaches the edge of the map goes on to the horizon (a lake or the sea
    // seen from a slope would otherwise end in a meadow at the map's edge).
    const reach = (poly: P2[]) => hAt === FLAT ? poly : poly.map(([x, y]): P2 => [
      Math.abs(x - box.x0) < 0.05 ? x - 900 : Math.abs(x - box.x1) < 0.05 ? x + 900 : x,
      Math.abs(y - box.y0) < 0.05 ? y - 900 : Math.abs(y - box.y1) < 0.05 ? y + 900 : y,
    ])
    // a far view with its own water draws the whole lake or sea, near the site too (Distant.tsx)
    const water = land.filter(l => l.kind === 'water' && !s.distant?.water).map(l => flat(reach(l.poly), -0.01 + (hAt === FLAT ? 0 : Math.min(...l.poly.map(hAt)) + 0.05)))
    return {
      surfaces, verge,
      gravel: quadsGeometry([...walks.paths, ...walks.worn, ...drives.worn], 0.012, hAt),
      drive: quadsGeometry(drives.paths, 0.013, hAt),
      meadow: merged(meadow),
      lawn: merged(lawn),
      pavedArea: merged(pavedArea),
      gravelArea: merged(gravelArea),
      water: merged(water),
    }
  }, [s.roads, s.landcover, s.boundaries, s.distant, s.village, hAt, centre?.[0], centre?.[1]]) // eslint-disable-line react-hooks/exhaustive-deps
  useDispose(geos.verge, geos.gravel, geos.drive, geos.meadow, geos.lawn, geos.pavedArea, geos.gravelArea, geos.water)
  const waterMat = useMemo(() => new THREE.MeshStandardMaterial({ name: 'site:water', color: '#5f8fb3', roughness: 0.15, metalness: 0.1 }), [])
  useDispose(waterMat)
  useEffect(() => () => geos.surfaces.forEach(x => x.g.dispose()), [geos])
  // longer, drier grass than the lawns
  const meadowMat = useMemo(() => { const m = grassMaterial(false); m.color.setRGB(1.12, 1.06, 0.72); return m }, [])
  useDispose(meadowMat)
  const asphalt = surfaceMaterial('asphalt'), gravel = surfaceMaterial('gravel')
  return (
    <group renderOrder={PATHS} userData={{ kind: 'ground' }}>
      {geos.surfaces.map((x, i) => <GroundMesh key={i} geometry={x.g} material={x.asphalt ? asphalt : gravel} receiveShadow userData={{ kind: 'ground' }} />)}
      <GroundMesh geometry={geos.verge} material={gravel} receiveShadow userData={{ kind: 'ground' }} />
      <GroundMesh geometry={geos.gravel} material={gravel} receiveShadow userData={{ kind: 'ground' }} />
      <GroundMesh geometry={geos.drive} material={asphalt} receiveShadow userData={{ kind: 'ground' }} />
      {/* the grass lies under the roads and paths, so after them */}
      {geos.meadow && <GroundMesh geometry={geos.meadow} material={meadowMat} receiveShadow userData={{ kind: 'ground' }} renderOrder={1} />}
      {geos.lawn && <GroundMesh geometry={geos.lawn} material={surfaceMaterial('grass')} receiveShadow userData={{ kind: 'ground' }} renderOrder={1} />}
      {geos.pavedArea && <GroundMesh geometry={geos.pavedArea} material={asphalt} receiveShadow userData={{ kind: 'ground' }} />}
      {geos.gravelArea && <GroundMesh geometry={geos.gravelArea} material={gravel} receiveShadow userData={{ kind: 'ground' }} />}
      {geos.water && <GroundMesh geometry={geos.water} material={waterMat} receiveShadow userData={{ kind: 'ground' }} renderOrder={1} />}
    </group>
  )
}

/** An unlit line (boundaries) that keeps its daytime brightness at night, see nightLift. */
function OverlayLine({ color, ...props }: ComponentProps<typeof Line> & { color: string }) {
  const ref = useRef<ComponentRef<typeof Line>>(null)
  const c = useMemo(() => new THREE.Color(color), [color])
  useFrame(() => { ref.current?.material.color.copy(c).multiplyScalar(1 / nightLift.value) })
  return <Line ref={ref} color={color} {...props} />
}

// The prickmark is a red wash over whatever lies under it: the ground's colour times PRICK, done as a
// 2× multiply blend (dst · src + src · dst) so the factor can exceed 1 in red. Being relative, it
// darkens with the garden at night instead of glowing over it. With post-processing the blend runs
// on linear values before tone mapping, where a factor acts about as strongly as its 2.2th power
// does on screen, so each target gets its own colour.
const PRICK = [1.3, 0.72, 0.66]
const PRICK_SCREEN = new THREE.Color().setRGB(PRICK[0] / 2, PRICK[1] / 2, PRICK[2] / 2, THREE.SRGBColorSpace)
const PRICK_LINEAR = new THREE.Color(PRICK[0] ** 2.2 / 2, PRICK[1] ** 2.2 / 2, PRICK[2] ** 2.2 / 2)

/** Without a site: a neutral plate under the home, a few metres wider than it, so it does not hang in the air. */
function GroundPlate({ footprint, level, openings }: { footprint: P2[]; level: number; openings: P2[][] }) {
  const geo = useMemo(() => {
    const xs = footprint.map(p => p[0]), ys = footprint.map(p => p[1])
    const m = 6
    const x0 = Math.min(...xs) - m, x1 = Math.max(...xs) + m, y0 = Math.min(...ys) - m, y1 = Math.max(...ys) + m
    return flat([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], level - 0.012, openings)
  }, [footprint, level, openings])
  useDispose(geo)
  return <mesh geometry={geo} material={solid('#c9c6bd', 0.95)} receiveShadow userData={{ kind: 'ground', openings }} raycast={levelRaycast} renderOrder={GROUND} />
}

/**
 * The surroundings. `site` null: the project has no site (an apartment, or no address given), and
 * only a neutral ground plate is drawn. `ground` is the height of the ground round the house.
 */
/** `hideBuildings`: the neighbouring buildings are not drawn (the house build, a room in focus); the ground and the trees stay. */
/**
 * `holes`: the outlines of the floors that lie in the ground (Building.groundHoles); no ground is
 * drawn over them. `dug`: the floor level of the basement while it is the floor looked into, else
 * null: the ground is then dug out round it, with sloping sides, so it does not hide the rooms.
 */
export function Site({ site, plot, footprint, ground = 0, showBoundaries, showPrickmark, hideBuildings, holes = NO_HOLES, wells = NO_HOLES, dug = null }: { site: SiteScene | null; plot: P2[]; footprint: P2[]; ground?: number; showBoundaries: boolean; showPrickmark: boolean; hideBuildings?: boolean; holes?: P2[][]; /** the wells of steps that lead down into the ground: opened like the holes, never dug out wider */ wells?: P2[][]; dug?: number | null }) {
  const openings = useMemo(() => [...groundOpenings(holes, dug != null), ...wells], [holes, wells, dug != null]) // eslint-disable-line react-hooks/exhaustive-deps
  const pits = dug != null ? holes.map((h, i) => <Pit key={i} outline={h} ground={ground - 0.01} bottom={dug - 0.3} />) : null
  if (!site) return footprint.length > 2 ? <group renderOrder={AFTER_HOUSE}><GroundPlate footprint={footprint} level={ground} openings={openings} />{pits}</group> : null
  return (
    <GroundOpenings.Provider value={openings}>
      <Surroundings s={site} plot={plot} footprint={footprint} showBoundaries={showBoundaries} showPrickmark={showPrickmark} hideBuildings={hideBuildings} />
      {pits}
    </GroundOpenings.Provider>
  )
}
const NO_HOLES: P2[][] = []

/** With a height model: how far from the centre it reaches in every direction (the far view starts there). */
function gridReach(t: SceneTerrain | undefined, c: P2): number | null {
  const g = t?.grid
  if (!g) return null
  const x1 = g.origin[0] + (g.nx - 1) * g.step, y1 = g.origin[1] + (g.ny - 1) * g.step
  return Math.max(200, Math.min(c[0] - g.origin[0], x1 - c[0], c[1] - g.origin[1], y1 - c[1]) - 2 * g.step)
}

function Surroundings({ s, plot, footprint, showBoundaries, showPrickmark, hideBuildings }: { s: SiteScene; plot: P2[]; footprint: P2[]; showBoundaries: boolean; showPrickmark: boolean; hideBuildings?: boolean }) {
  // with `hideBuildings` given (the house build) the buildings stay mounted while hidden, so showing them again costs nothing
  const wrap = (el: ReactNode) => (hideBuildings === undefined ? el : <group visible={!hideBuildings}>{el}</group>)
  const centre: P2 = plot.length ? [plot.reduce((a, p) => a + p[0], 0) / plot.length, plot.reduce((a, p) => a + p[1], 0) / plot.length]
    : [footprint.reduce((a, p) => a + p[0], 0) / (footprint.length || 1), footprint.reduce((a, p) => a + p[1], 0) / (footprint.length || 1)]
  const noBuild = s.noBuild
  // the ground's shape: flat at 0 unless the site has a terrain with pads or retaining walls
  const field = useMemo(() => (s.terrain ? terrainField(s.terrain) : null), [s.terrain])
  const hAt: HeightAt = field ? field.heightAt : FLAT
  const low = field ? field.min : 0
  const prick = useMemo(() => (noBuild ? flat(noBuild, 0.02, [], hAt) : null), [noBuild, hAt])
  const prickMat = useMemo(() => new THREE.MeshBasicMaterial({
    transparent: true, depthWrite: false, toneMapped: false, fog: false,
    blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.SrcColorFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  }), [])
  useDispose(prick, prickMat)
  // on screen (Låg) the colour is encoded to sRGB on output; into a render target it stays linear
  const prickColour = (gl: THREE.WebGLRenderer) => { prickMat.color.copy(gl.getRenderTarget() ? PRICK_LINEAR : PRICK_SCREEN) }
  // trees standing on the house would be a map error; leave them out of the illustration
  const trees = useMemo(() => s.trees.filter(t => !pointInPolygon(t.at, footprint)), [s.trees, footprint])
  // where the label of the no-build land goes: a third of the way along it, clear of the plot's side length in its middle
  const tagAt: P2 | null = noBuild ? (() => { const a = noBuild[0], c = noBuild[Math.min(2, noBuild.length - 1)]; return [(a[0] + c[0]) / 2, a[1] + (c[1] - a[1]) * 0.3] as P2 })() : null
  return (
    <group renderOrder={AFTER_HOUSE} userData={{ kind: 'surroundings' }}>
      <Ground plot={plot} centre={centre} footprint={footprint} hAt={hAt} low={low} />
      {s.terrain && field && <TerrainGround t={s.terrain} field={field} wildFrom={s.distant ? centre : undefined} areas={s.village?.settlement.areas} />}
      <Grounds s={s} hAt={hAt} centre={s.village ? centre : undefined} />
      {/* kept mounted while hidden, so showing them again costs nothing */}
      {s.village && wrap(<Village s={s} hAt={hAt} centre={centre} waterZ={s.distant?.water?.z ?? null} />)}
      {!s.village && wrap(<Neighbours s={s} hAt={field ? hAt : null} centre={centre} />)}
      {s.fences.length > 0 && <Fences fences={s.fences} hAt={hAt} />}
      {s.hedges.length > 0 && <Hedges hedges={s.hedges} hAt={hAt} />}
      {s.walls.map((w, i) => (
        <group key={`w${i}`} renderOrder={AFTER_HOUSE}>{w.points.slice(1).map((p, j) => { const g0 = Math.min(hAt(w.points[j]), hAt(p)); return <Seg key={j} a={w.points[j]} b={p} t={0.2} y0={g0} y1={g0 + w.height} material={surfaceMaterial('concrete')} /> })}</group>
      ))}
      <Trees trees={trees} hAt={hAt} />
      {/* the far view begins where the site's own ground ends: the far ground plate, or the terrain's far ring */}
      {s.distant && <Distant d={s.distant} centre={centre} start={gridReach(s.terrain, centre) ?? (field ? 650 : 560)} groundAt={hAt} />}
      {showBoundaries && plot.length > 0 && <OverlayLine points={[...plot, plot[0]].map(p => v3(p, hAt(p) + 0.05))} color="#d23a2a" lineWidth={2.5} />}
      {showBoundaries && s.boundaries.map((b, i) => <OverlayLine key={`b${i}`} points={b.points.map(p => v3(p, hAt(p) + 0.04))} color="#8a8f94" lineWidth={1} dashed dashSize={0.6} gapSize={0.4} />)}
      {showPrickmark && prick && tagAt && (
        <>
          <mesh geometry={prick} material={prickMat} raycast={() => null} onBeforeRender={prickColour} />
          <Tag at={tagAt} h={0.1} tone="plot">Prickmark: får inte bebyggas</Tag>
        </>
      )}
    </group>
  )
}
