// What a furniture builder is, written so that the catalogue's builders drop into the engine's
// builder table without a rewrite.
//
// A builder is `(p, s) => void`: it adds boxes, cylinders and lathes to a geometry collector `p`
// in the item's own frame (origin at the centre of the footprint at the bottom, x across the
// width, y up, +z the front, metres) using shared material keys. The engine's collector (class
// Parts in the fixtures file) has exactly the methods of PartsLike below, and its Spec has every
// field of BuilderSpec, so a function typed Builder is assignable to the engine's
// `(p: Parts, s: Spec) => void`.
//
// CatalogParts is a second implementation of the same collector with the same output (`Built`).
// It exists so the builders here can be run and tested on their own, without React or a canvas.
// When the engine exports its collector, use that and delete this class; the builders do not care.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

export type V3 = [number, number, number]
export type Range = readonly [number, number]
type P2 = [number, number]

/** Everything a model depends on. Equal specs share one geometry in the engine's cache. */
export interface BuilderSpec {
  type: string
  w: number
  d: number
  h: number
  /** elevation above the floor (the engine keeps it only where it changes the model) */
  e: number
  flags: string[]
  /** main and accent colour as '#rrggbb'; use them as `fab:${s.colour}` or `paint:${s.colour}` so the look picker can swap them */
  colour: string
  accent: string
  seed: number
  ctx: {
    /** ceiling above this item's bottom, metres */
    ceil?: number
  }
}

/** The collector's public surface, identical to the engine's. */
export interface PartsLike {
  light: V3 | null
  cast: boolean
  add(mat: string, g: THREE.BufferGeometry, keepUV?: boolean): void
  put(mat: string, g: THREE.BufferGeometry, pos: V3, rot?: V3, scale?: V3, keepUV?: boolean): void
  box(mat: string, x: Range, y: Range, z: Range): void
  rbox(mat: string, x: Range, y: Range, z: Range, r: number, seg?: number): void
  obox(mat: string, size: V3, c: V3, rot: V3, r?: number, seg?: number): void
  cyl(mat: string, c: V3, r: number, h: number, axis?: 'x' | 'y' | 'z', r2?: number, seg?: number, scale?: V3): void
  sphere(mat: string, c: V3, r: number): void
  ring(mat: string, c: V3, r0: number, r1: number): void
  torus(mat: string, c: V3, r: number, tube: number, axis?: 'y' | 'z'): void
  lathe(mat: string, pts: [number, number][], c: V3, scale: V3, seg?: number): void
  slab(mat: string, outline: P2[], y0: number, y1: number, holes?: P2[][]): void
}

export type Builder = (p: PartsLike, s: BuilderSpec) => void

/** One merged geometry per material, the item's bounding box, an optional light position, and whether it casts shadows. */
export interface Built {
  meshes: { mat: string; geo: THREE.BufferGeometry }[]
  box: THREE.Box3
  light: V3 | null
  cast: boolean
}

/**
 * Material keys the engine's material table knows. Builders here use only these and the dynamic
 * prefixes, so nothing has to be added to the table to draw them. Wood parts use 'oak' (swapped
 * for the chosen finish when drawn) and textiles `fab:` plus the spec's colour.
 */
export const KNOWN_MATERIALS = new Set([
  'front', 'carcass', 'appliance', 'inox', 'steel', 'basin', 'chrome', 'stone', 'laminate', 'oak', 'blackGlass', 'darkGlass',
  'hobMark', 'blackSteel', 'iron', 'porcelain', 'tray', 'glass', 'stoveGlass', 'mirror', 'screen', 'light', 'fire', 'linen',
  'walnut', 'cherry', 'whiteLacq', 'blackLacq', 'leaf', 'leafLight', 'stem', 'soil', 'shade', 'jar', 'tin', 'cardboard', 'brass', 'rubber',
  'tryck', 'teak', 'bark', 'trunk', 'ivy', 'alu', 'roofSheet', 'polycarb', 'mesh', 'bin',
])
export const DYNAMIC_MATERIAL_PREFIXES = ['fab:', 'drape:', 'paint:', 'front:', 'stone:', 'glow:', 'crown:', 'canopy:'] as const

/**
 * The parts of a tree that dissolve with it near the eye in the gift build (engine/treeFade.tsx):
 * its trunk and limbs ('trunk', bark that is a tree's; 'bark' stays for anything else) and its
 * crown (`canopy:`). A tree's builder uses only these, so no part is left standing alone.
 */
export const fadesAsTree = (key: string) => key === 'trunk' || key.startsWith('canopy:')

export function isKnownMaterial(key: string) {
  if (KNOWN_MATERIALS.has(key)) return true
  // the house's own surfaces, optionally tinted: 'surf:brick' or 'surf:brick|#a4553a'
  if (/^surf:(brick|render|stone-floor|tile-floor|paving|plinth)(\|#[0-9a-f]{6})?$/i.test(key)) return true
  const prefix = DYNAMIC_MATERIAL_PREFIXES.find(p => key.startsWith(p))
  return !!prefix && /^#[0-9a-f]{6}$/i.test(key.slice(prefix.length))
}

/** UVs in metres by planar projection on the dominant normal axis, along the part's longer extent. */
function metreUV(g: THREE.BufferGeometry) {
  if (!g.getAttribute('normal')) g.computeVertexNormals()
  const pos = g.getAttribute('position'), nor = g.getAttribute('normal')
  g.computeBoundingBox()
  const s = g.boundingBox!.getSize(new THREE.Vector3())
  const uv = new Float32Array(pos.count * 2)
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i)), nz = Math.abs(nor.getZ(i))
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
    let u: number, v: number, eu: number, ev: number
    if (ny >= nx && ny >= nz) { u = x; v = z; eu = s.x; ev = s.z }
    else if (nx >= nz) { u = z; v = y; eu = s.z; ev = s.y }
    else { u = x; v = y; eu = s.x; ev = s.y }
    if (ev > eu * 1.05) [u, v] = [v, u]
    uv[i * 2] = u
    uv[i * 2 + 1] = v
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
}

const AXIS_ROT: Record<'x' | 'y' | 'z', V3> = { x: [0, 0, -Math.PI / 2], y: [0, 0, 0], z: [Math.PI / 2, 0, 0] }

export class CatalogParts implements PartsLike {
  private readonly byMat = new Map<string, THREE.BufferGeometry[]>()
  light: V3 | null = null
  cast = true

  add(mat: string, g: THREE.BufferGeometry, keepUV = false) {
    if (!keepUV || !g.getAttribute('uv')) metreUV(g)
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name)
    if (!g.index) g.setIndex(Array.from({ length: g.getAttribute('position').count }, (_, i) => i))
    g.clearGroups()
    const list = this.byMat.get(mat)
    if (list) list.push(g)
    else this.byMat.set(mat, [g])
  }

  put(mat: string, g: THREE.BufferGeometry, pos: V3, rot: V3 = [0, 0, 0], scale: V3 = [1, 1, 1], keepUV = false) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(...scale))
    g.applyMatrix4(m)
    this.add(mat, g, keepUV)
  }

  box(mat: string, x: Range, y: Range, z: Range) {
    const sx = x[1] - x[0], sy = y[1] - y[0], sz = z[1] - z[0]
    if (sx <= 1e-4 || sy <= 1e-4 || sz <= 1e-4) return
    const g = new THREE.BoxGeometry(sx, sy, sz)
    g.translate((x[0] + x[1]) / 2, (y[0] + y[1]) / 2, (z[0] + z[1]) / 2)
    this.add(mat, g)
  }

  rbox(mat: string, x: Range, y: Range, z: Range, r: number, seg = 2) {
    const sx = x[1] - x[0], sy = y[1] - y[0], sz = z[1] - z[0]
    const rr = Math.min(r, sx / 2 - 1e-4, sy / 2 - 1e-4, sz / 2 - 1e-4)
    if (rr < 0.003) { this.box(mat, x, y, z); return }
    const g = new RoundedBoxGeometry(sx, sy, sz, seg, rr)
    g.translate((x[0] + x[1]) / 2, (y[0] + y[1]) / 2, (z[0] + z[1]) / 2)
    this.add(mat, g)
  }

  obox(mat: string, size: V3, c: V3, rot: V3, r = 0, seg = 2) {
    const rr = Math.min(r, size[0] / 2 - 1e-4, size[1] / 2 - 1e-4, size[2] / 2 - 1e-4)
    const g = rr >= 0.003 ? new RoundedBoxGeometry(size[0], size[1], size[2], seg, rr) : new THREE.BoxGeometry(...size)
    this.put(mat, g, c, rot)
  }

  cyl(mat: string, c: V3, r: number, h: number, axis: 'x' | 'y' | 'z' = 'y', r2 = r, seg = 18, scale: V3 = [1, 1, 1]) {
    if (h <= 1e-4) return
    this.put(mat, new THREE.CylinderGeometry(r, r2, h, seg), c, AXIS_ROT[axis], scale)
  }

  sphere(mat: string, c: V3, r: number) {
    this.put(mat, new THREE.SphereGeometry(r, 10, 8), c)
  }

  ring(mat: string, c: V3, r0: number, r1: number) {
    this.put(mat, new THREE.RingGeometry(r0, r1, 40), c, [-Math.PI / 2, 0, 0])
  }

  torus(mat: string, c: V3, r: number, tube: number, axis: 'y' | 'z' = 'z') {
    this.put(mat, new THREE.TorusGeometry(r, tube, 10, 40), c, axis === 'z' ? [0, 0, 0] : [Math.PI / 2, 0, 0])
  }

  lathe(mat: string, pts: [number, number][], c: V3, scale: V3, seg = 28) {
    this.put(mat, new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg), c, [0, 0, 0], scale)
  }

  slab(mat: string, outline: P2[], y0: number, y1: number, holes: P2[][] = []) {
    const shape = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, -z)))
    for (const h of holes) shape.holes.push(new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, -z))))
    const g = new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false, curveSegments: 4 })
    g.rotateX(-Math.PI / 2)
    g.translate(0, y0, 0)
    this.add(mat, g)
  }

  build(): Built {
    const meshes: Built['meshes'] = []
    const box = new THREE.Box3()
    for (const [mat, list] of this.byMat) {
      const geo = list.length === 1 ? list[0] : mergeGeometries(list, false)
      if (list.length > 1) list.forEach(g => g.dispose())
      if (!geo) continue
      geo.computeBoundingBox()
      geo.computeBoundingSphere()
      box.union(geo.boundingBox!)
      meshes.push({ mat, geo })
    }
    if (box.isEmpty()) box.set(new THREE.Vector3(-0.1, 0, -0.1), new THREE.Vector3(0.1, 0.1, 0.1))
    return { meshes, box, light: this.light, cast: this.cast }
  }
}

/** A thin cylinder from a to b (legs, rails, struts). */
export function stick(p: PartsLike, mat: string, a: V3, b: V3, r: number, seg = 8) {
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b)
  const g = new THREE.CylinderGeometry(r, r, va.distanceTo(vb), seg)
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize()))
  const m = va.add(vb).multiplyScalar(0.5)
  g.translate(m.x, m.y, m.z)
  p.add(mat, g)
}

/** Deterministic pseudo-random numbers (mulberry32), the same generator the engine uses. */
export function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Runs a builder into a fresh collector and returns the merged result. */
export function buildWith(builder: Builder, spec: BuilderSpec): Built {
  const p = new CatalogParts()
  builder(p, spec)
  return p.build()
}
