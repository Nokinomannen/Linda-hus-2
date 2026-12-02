// A whole village round the site (SiteScene.village): every building, the harbour's piers and
// breakwater, the boats, a boatyard's gantry crane, street lamps and trees, drawn in bulk so a town
// costs a few dozen draw calls. Buildings are merged per material into a near chunk (casts shadows,
// can be measured to) and four quadrants beyond it (culled by the camera, no shadows); trees and
// boats are instanced; piers, cranes and lamps share one buffer. Nothing here is lit by its own
// light. Facade and roof patterns, colours where the data has none, boat and tree shapes, and the
// trees scattered over wooded and garden land are illustration; footprints, heights, piers, mapped
// trees and lamps come from the project's Settlement.
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { SiteScene } from './siteScene'
import { stripPolygon } from './siteScene'
import { markOutdoor, setUvMetres, surfaceMaterial } from './textures'
import { shadowCasters } from './lighting'
import { noise, rng } from './noise'
import { fadeTrees, treeAnchored, whiteVertices, type TreeAnchor } from './treeFade'
import { Buf, areaIndex, building, cleanPolygon, gantry, hullGeometry, inside, lamp, slab, type HeightAt, type P2 } from './village'

// south of the Alps: ochre, cream, pink and stone render; terracotta roofs
const FACADES = ['#e2c48f', '#efe0c0', '#e7c9a8', '#d9b07e', '#e8d6b4', '#cdbb9b', '#e9bfa0', '#d6c2a0', '#f1e6cf', '#c9a27a']
const ROOFS = ['#b5643e', '#a95b3a', '#c07850', '#9c5538', '#b86e48', '#a8674a']

const AFTER_HOUSE = 1

const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0) / 4294967296 }

/** A building of the near chunk: its outline, top, and where its vertices lie in the chunk's walls and roof buffers. */
interface NearPart { poly: P2[]; top: number; walls: [number, number]; roofs: [number, number] }
interface Chunks { walls: (THREE.BufferGeometry | null)[]; roofs: (THREE.BufferGeometry | null)[]; plain: THREE.BufferGeometry | null; structures: THREE.BufferGeometry | null; near: NearPart[] }

/** How far from the centre the near chunk reaches (shadows, measuring). */
const NEAR = 140

function buildVillage(s: SiteScene, hAt: HeightAt, centre: P2, waterZ: number | null): Chunks {
  const v = s.village!
  const walls = Array.from({ length: 5 }, () => new Buf()), roofs = Array.from({ length: 5 }, () => new Buf())
  const plain = new Buf()
  const near: NearPart[] = []
  const chunk = (p: P2) => {
    const dx = p[0] - centre[0], dy = p[1] - centre[1]
    if (Math.hypot(dx, dy) < NEAR) return 0
    return 1 + (dx >= 0 ? 0 : 1) + (dy >= 0 ? 0 : 2)
  }
  const c = new THREE.Color(), r = new THREE.Color()
  const put = (poly: P2[], height: number, shape: 'hip' | 'gable' | 'flat' | 'round', axisDeg: number | undefined, pitch: number | undefined, color: string | undefined, roofColor: string | undefined, key: string, isPlain: boolean) => {
    const p = cleanPolygon(poly)
    if (p.length < 3) return
    const mid: P2 = [p.reduce((a, q) => a + q[0], 0) / p.length, p.reduce((a, q) => a + q[1], 0) / p.length]
    // on a slope a building stands on its lowest corner; the uphill side is dug in
    const base = Math.min(...p.map(hAt), hAt(mid))
    const k = hash(key)
    c.set(color ?? FACADES[Math.floor(k * FACADES.length)])
    // a little variation in every wall so a row of houses does not read as one block
    c.multiplyScalar(0.93 + 0.14 * hash(key + 'v'))
    r.set(roofColor ?? ROOFS[Math.floor(hash(key + 'r') * ROOFS.length)])
    const n = chunk(mid)
    const w0 = walls[0].count, r0 = roofs[0].count
    building(isPlain ? plain : walls[n], roofs[n], p, base, height, { shape, axis: axisDeg === undefined ? undefined : (axisDeg * Math.PI) / 180, pitchDeg: pitch }, c, r)
    if (n === 0 && !isPlain && (walls[0].count > w0 || roofs[0].count > r0)) near.push({ poly: p, top: base + height, walls: [w0, walls[0].count], roofs: [r0, roofs[0].count] })
  }
  s.buildings.forEach((b, i) => put(b.polygon, b.height, b.roof === 'platt' ? 'flat' : b.hip ? 'hip' : 'gable', b.axisDeg || undefined, undefined, b.color, b.roofColor, `near${i}`, false))
  v.settlement.buildings.forEach((b, i) => put(b.polygon, b.height, b.roof, b.ridgeDeg, b.pitchDeg, b.color, b.roofColor, b.ref ?? `b${i}`, !!b.plain))

  // ---- piers, the crane, lamps
  const st = new Buf()
  const w0 = waterZ ?? Math.min(...v.settlement.piers.flatMap(p => (p.polygon ?? p.centreline ?? []).map(hAt)), 0)
  const PIER: Record<string, string> = { concrete: '#bdb7ab', wood: '#8b6d4f', stone: '#9d978b' }
  for (const p of v.settlement.piers) {
    const poly = p.polygon && p.polygon.length > 2 ? p.polygon : p.centreline && p.centreline.length > 1 ? stripPolygon(p.centreline, p.width ?? (p.kind === 'breakwater' ? 4 : 2.5)) : null
    if (!poly) continue
    const top = p.z !== undefined ? p.z - v.zero : w0 + (p.kind === 'breakwater' ? 1.1 : p.kind === 'quay' ? 0.8 : 0.6)
    const mat = p.material ?? (p.kind === 'breakwater' ? 'stone' : 'concrete')
    c.set(PIER[mat])
    slab(st, poly, w0 - 1.5, top, c, c.clone().multiplyScalar(0.8))
  }
  for (const g of v.settlement.cranes) {
    c.set(g.color ?? '#2f6fb5')
    gantry(st, g.at, (g.headingDeg * Math.PI) / 180, g.span, g.length, g.height, hAt(g.at), c)
  }
  const post = new THREE.Color('#3f4a40'), glass = new THREE.Color('#f3eedb')
  for (const l of v.settlement.lamps) lamp(st, l.at, hAt(l.at), l.height ?? 4.5, post, glass)

  const geo = (b: Buf, uv: boolean) => { const g = b.geometry(uv); if (g && !uv) setUvMetres(g); return g }
  return { walls: walls.map(b => geo(b, true)), roofs: roofs.map(b => geo(b, false)), plain: geo(plain, false), structures: st.geometry(), near }
}

// ---------- trees ----------
/** An instance: its matrix, colour and, for a tree's part, the tree's anchor (treeFade.tsx). */
interface Inst { m: THREE.Matrix4; c: THREE.Color; a?: TreeAnchor }
const LEAF = ['#56663c', '#5f6e40', '#4b5c36', '#667545', '#58653d']

function crownGeometry(detail: number, seed: number) {
  const ico = new THREE.IcosahedronGeometry(1, detail)
  ico.deleteAttribute('uv'); ico.deleteAttribute('normal')
  const g = mergeVertices(ico)
  ico.dispose()
  const pos = g.attributes.position, col = new Float32Array(pos.count * 3), v = new THREE.Vector3()
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i)
    v.multiplyScalar(1 + 0.22 * noise(v.x * 1.7 + seed, v.y * 1.7, v.z * 1.7))
    pos.setXYZ(i, v.x, v.y, v.z)
    const k = 0.6 + 0.4 * THREE.MathUtils.smoothstep(v.y, -0.9, 0.8)
    col.set([k, k, k], i * 3)
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.computeVertexNormals()
  return g
}

function cypressGeometry() {
  // a tall, slim flame: a lathe of six sides
  const pts = [0, 0.1, 0.3, 0.55, 0.8, 1].map(y => new THREE.Vector2(Math.max(0.001, Math.sin(Math.PI * Math.pow(y, 0.8)) * (1 - 0.35 * y)), y))
  const g = new THREE.LatheGeometry(pts, 6)
  g.deleteAttribute('uv')
  const pos = g.attributes.position, col = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) { const k = 0.55 + 0.45 * pos.getY(i); col.set([k, k, k], i * 3) }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.computeVertexNormals()
  return g
}

/**
 * Trees from the data, and trees scattered over wooded land, olive groves and gardens. Every part of
 * a tree (trunk and crown) carries the same anchor, its foot and height, so it fades as one.
 */
export function plantTrees(s: SiteScene, hAt: HeightAt, centre: P2) {
  const v = s.village!.settlement
  const crowns: Inst[] = [], scatterFar: Inst[] = [], scatterNear: Inst[] = [], cypress: Inst[] = [], trunks: Inst[] = []
  const q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), p = new THREE.Vector3()
  const mat = (x: number, y: number, z: number, sx: number, sy: number, sz: number, ry = 0) => new THREE.Matrix4().compose(p.set(x, y, -z), q.setFromEuler(e.set(0, ry, 0)), sc.set(sx, sy, sz))
  const rand = rng(4242)
  const green = (k = 1) => new THREE.Color(LEAF[Math.floor(rand() * LEAF.length)]).multiplyScalar(k * (0.85 + 0.3 * rand()))
  const olive = () => new THREE.Color('#7d8a5c').multiplyScalar(0.85 + 0.25 * rand())
  const bark = new THREE.Color('#5b4b3e')
  // a tree's anchor: its foot (three.js coordinates), its height and its crown's radius
  const foot = (at: P2, g: number, h: number, r: number): TreeAnchor => [at[0], g, -at[1], h, r]
  for (const t of v.trees) {
    const g = hAt(t.at), h = t.height, cr = (t.crown ?? h * 0.6) / 2
    const ry = rand() * 6
    const a = foot(t.at, g, h, cr)
    if (t.form === 'cypress' || t.form === 'conifer') {
      cypress.push({ m: mat(t.at[0], g, t.at[1], cr, h, cr, ry), c: new THREE.Color(t.form === 'cypress' ? '#2f4a2a' : '#34532e').multiplyScalar(0.85 + 0.3 * rand()), a })
      continue
    }
    if (t.form === 'pine') {
      // an umbrella pine: a tall bare trunk and a wide flat crown
      trunks.push({ m: mat(t.at[0], g, t.at[1], 0.22, h * 0.8, 0.22), c: bark, a })
      crowns.push({ m: mat(t.at[0], g + h - cr * 0.35, t.at[1], cr, cr * 0.42, cr, ry), c: new THREE.Color('#3e5a2f').multiplyScalar(0.85 + 0.3 * rand()), a })
      continue
    }
    const trunk = t.form === 'palm' ? h * 0.85 : t.form === 'olive' ? h * 0.35 : h * 0.45
    trunks.push({ m: mat(t.at[0], g, t.at[1], t.form === 'palm' ? 0.2 : 0.17, trunk + cr * 0.4, t.form === 'palm' ? 0.2 : 0.17), c: bark, a })
    crowns.push({ m: mat(t.at[0], g + h - cr * 0.95, t.at[1], cr, cr * (t.form === 'palm' ? 0.55 : 0.9), cr, ry), c: t.form === 'olive' ? olive() : green(), a })
  }
  // scattered: by area, a fixed number per square metre, kept off buildings and roads
  const DENSITY: Record<string, number> = { wood: 0.9, scrub: 0.45, orchard: 0.8, olive: 0.9, park: 0.35, residential: 0.12, vineyard: 0.05, farmland: 0.01, grass: 0.03 }
  const blocked = areaIndex([
    ...s.buildings.map(b => ({ polygon: b.polygon })),
    ...v.buildings.map(b => ({ polygon: b.polygon })),
    ...s.roads.filter(r => r.polygon).map(r => ({ polygon: r.polygon! })),
  ], 40)
  const water = s.distant?.water?.outline
  let budget = 14000
  const inArea = areaIndex(v.areas)
  // the areas, then the land no area names (wooded hillsides and olive groves) when asked for
  const wild = v.wildTrees && v.wildTrees > 0 ? [{ kind: 'wild', polygon: (() => { const r = v.wildRadius ?? 800; return [[centre[0] - r, centre[1] - r], [centre[0] + r, centre[1] - r], [centre[0] + r, centre[1] + r], [centre[0] - r, centre[1] + r]] as P2[] })(), treeDensity: v.wildTrees }] : []
  for (const a of [...v.areas, ...wild]) {
    const dens = (a.treeDensity ?? DENSITY[a.kind] ?? 0) / 100
    if (dens <= 0 || a.polygon.length < 3) continue
    const isWild = a.kind === 'wild', r2 = (v.wildRadius ?? 800) ** 2
    const xs = a.polygon.map(q => q[0]), ys = a.polygon.map(q => q[1])
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
    const n = Math.min(budget * 3, Math.round((x1 - x0) * (y1 - y0) * dens))
    for (let i = 0; i < n && budget > 0; i++) {
      const at: P2 = [x0 + rand() * (x1 - x0), y0 + rand() * (y1 - y0)]
      if (isWild ? (at[0] - centre[0]) ** 2 + (at[1] - centre[1]) ** 2 > r2 || inArea(at) >= 0 : !inside(at, a.polygon)) continue
      if (blocked(at) >= 0 || (water && inside(at, water))) continue
      // nothing on the house's own plot (it has its own garden), nor where the trees are measured
      if (Math.hypot(at[0] - centre[0], at[1] - centre[1]) < Math.max(25, v.measuredRadius ?? 0)) continue
      budget--
      const g = hAt(at)
      // near trees get the rounder crown, far ones the cheap one
      const scatter = Math.hypot(at[0] - centre[0], at[1] - centre[1]) < 220 ? scatterNear : scatterFar
      // wild land: olive groves and woods in patches (the same patches as the ground's colour)
      const kind = isWild ? (noise(at[0] / 160, at[1] / 160, 3) + 0.25 * noise(at[0] / 40, at[1] / 40, 8) > 0.07 ? 'wood' : 'olive') : a.kind
      if (kind === 'olive' || kind === 'orchard') {
        const h = 3.5 + 2 * rand(), cr = 1.6 + rand(), a = foot(at, g, h, cr)
        scatter.push({ m: mat(at[0], g + h - cr, at[1], cr, cr * 0.8, cr, rand() * 6), c: olive(), a })
        if (scatter === scatterNear) trunks.push({ m: mat(at[0], g, at[1], 0.14, h - cr, 0.14), c: bark, a })
      } else if (rand() < (kind === 'residential' || kind === 'park' ? 0.18 : 0.07)) {
        // the cypresses and pines of gardens and hillsides
        const h = 9 + 8 * rand(), rx = 0.9 + 0.4 * rand(), rz = 0.9 + 0.4 * rand()
        cypress.push({ m: mat(at[0], g, at[1], rx, h, rz, rand() * 6), c: new THREE.Color('#2f4a2a').multiplyScalar(0.8 + 0.3 * rand()), a: foot(at, g, h, Math.max(rx, rz)) })
      } else {
        const h = (kind === 'scrub' ? 4 : 9) + 6 * rand(), cr = h * (0.3 + 0.12 * rand()), a = foot(at, g, h, cr)
        scatter.push({ m: mat(at[0], g + h - cr * 1.2, at[1], cr, cr * 1.1, cr, rand() * 6), c: green(kind === 'wood' ? 0.8 : 1), a })
        if (scatter === scatterNear) trunks.push({ m: mat(at[0], g, at[1], 0.18, h - cr * 1.6, 0.18), c: bark, a })
      }
    }
  }
  return { crowns, scatter: scatterFar, scatterNear, cypress, trunks }
}

// ---------- boats ----------
function moor(s: SiteScene, hAt: HeightAt, waterZ: number | null) {
  const hulls: Inst[] = [], cabins: Inst[] = [], masts: Inst[] = []
  const q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), p = new THREE.Vector3(), off = new THREE.Vector3()
  const rand = rng(77)
  for (const b of s.village!.settlement.boats) {
    const y = b.onLand || waterZ === null ? hAt(b.at) + 0.9 : waterZ
    const a = (b.headingDeg * Math.PI) / 180, L = b.length
    q.setFromEuler(e.set(0, a, 0))
    const at = (u: number, h: number) => p.set(b.at[0], y + h, -b.at[1]).add(off.set(u, 0, 0).applyQuaternion(q)).clone()
    const white = new THREE.Color(b.color ?? (rand() < 0.8 ? '#f2f1ec' : ['#2d4f7a', '#a8382f', '#e5e1d3', '#3d6b58'][Math.floor(rand() * 4)]))
    const flat = b.kind === 'ferry' ? 0.55 : 1
    hulls.push({ m: new THREE.Matrix4().compose(at(0, 0), q, sc.set(L, L * flat, L * (b.kind === 'ferry' ? 0.75 : 1))), c: white })
    if (b.kind === 'motor' || b.kind === 'ferry') {
      const cl = b.kind === 'ferry' ? 0.55 : 0.32, ch = b.kind === 'ferry' ? 0.09 : 0.1
      cabins.push({ m: new THREE.Matrix4().compose(at(-L * 0.06, L * 0.1 * flat + (L * ch) / 2), q, sc.set(L * cl, L * ch, L * (b.kind === 'ferry' ? 0.22 : 0.2))), c: new THREE.Color(b.kind === 'ferry' ? '#f4f3ee' : '#e9e6dc') })
    }
    if (b.kind === 'sail') masts.push({ m: new THREE.Matrix4().compose(at(L * 0.08, L * 0.1), q, sc.set(0.09, Math.max(5, L * 1.25), 0.09)), c: new THREE.Color('#d8d8d4') })
  }
  return { hulls, cabins, masts }
}

function Instanced({ geometry, material, items, cast = false, kind }: { geometry: THREE.BufferGeometry; material: THREE.Material; items: Inst[]; cast?: boolean; kind: string }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  // a tree's parts carry its anchor, so the whole tree fades as one (treeFade.tsx)
  const geo = useMemo(() => (items.length && items[0].a ? treeAnchored(geometry, items.map(it => it.a!)) : geometry), [geometry, items])
  useEffect(() => () => { if (geo !== geometry) geo.dispose() }, [geo, geometry])
  useLayoutEffect(() => {
    const im = ref.current
    if (!im) return
    items.forEach((it, i) => { im.setMatrixAt(i, it.m); im.setColorAt(i, it.c) })
    im.instanceMatrix.needsUpdate = true
    if (im.instanceColor) im.instanceColor.needsUpdate = true
    im.computeBoundingSphere()
  }, [items, geo])
  if (!items.length) return null
  return <instancedMesh ref={ref} args={[geo, material, items.length]} castShadow={cast} receiveShadow userData={{ kind }} raycast={() => null} />
}

// ---------- keeping the house in view ----------
const segCross = (p: P2, q: P2, a: P2, b: P2): number | null => {
  // the parameter along p -> q where it crosses a -> b, or null
  const rx = q[0] - p[0], ry = q[1] - p[1], sx = b[0] - a[0], sy = b[1] - a[1]
  const den = rx * sy - ry * sx
  if (Math.abs(den) < 1e-9) return null
  const t = ((a[0] - p[0]) * sy - (a[1] - p[1]) * sx) / den, u = ((a[0] - p[0]) * ry - (a[1] - p[1]) * rx) / den
  return t > 0 && t < 1 && u >= 0 && u <= 1 ? t : null
}
const edgeDist = (p: P2, a: P2, b: P2) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1
  const u = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2))
  return Math.hypot(p[0] - a[0] - dx * u, p[1] - a[1] - dy * u)
}

/**
 * Whether a building is in the way of the view: the camera within 4 m of it (and not high above
 * it), or the line from the camera to a point it looks at passing through it below its top. A
 * building that holds the point looked at is never in the way of that point.
 */
export function blocksView(poly: P2[], top: number, cam: THREE.Vector3, looks: THREE.Vector3[]): boolean {
  const c: P2 = [cam.x, -cam.z]
  if (cam.y < top + 4 && (inside(c, poly) || poly.some((a, i) => edgeDist(c, a, poly[(i + 1) % poly.length]) < 4))) return true
  for (const q of looks) {
    const e: P2 = [q.x, -q.z]
    if (inside(e, poly)) continue
    for (let i = 0; i < poly.length; i++) {
      const t = segCross(c, e, poly[i], poly[(i + 1) % poly.length])
      if (t != null && cam.y + (q.y - cam.y) * t < top) return true
    }
  }
  return false
}

/**
 * Hides the neighbours that stand in the way while she turns the view (and shows them again once
 * the camera has moved on): from her first drag of the orbit on, never while walking, never in a
 * view nobody has touched (the golden screenshots). `house`: the middle of the house, which must
 * stay in view along with the orbit's target. `apply` hides or shows part i.
 */
export function useKeepInView(parts: { poly: P2[]; top: number }[], house: THREE.Vector3, apply: (i: number, hide: boolean) => void) {
  const controls = useThree(s => s.controls) as unknown as (THREE.EventDispatcher<{ start: object }> & { target: THREE.Vector3 }) | null
  const st = useMemo(() => ({ active: false, cam: new THREE.Vector3(NaN), tgt: new THREE.Vector3(NaN), next: 0, hidden: new Set<number>() }), [])
  const cb = useRef(apply)
  cb.current = apply
  const showAll = () => { for (const i of st.hidden) cb.current(i, false); st.hidden.clear() }
  // new parts are drawn whole
  useEffect(() => { st.hidden.clear(); st.cam.set(NaN, NaN, NaN) }, [parts, st])
  useEffect(() => {
    st.active = false
    if (!controls?.addEventListener) { showAll(); return }
    const on = () => { st.active = true }
    controls.addEventListener('start', on)
    return () => { controls.removeEventListener('start', on); showAll() }
  }, [controls, st]) // eslint-disable-line react-hooks/exhaustive-deps
  useFrame(({ camera }) => {
    if (!st.active || !controls) return
    const now = performance.now()
    if (now < st.next) return
    if (camera.position.distanceToSquared(st.cam) < 1e-4 && controls.target.distanceToSquared(st.tgt) < 1e-4) return
    st.next = now + 90
    st.cam.copy(camera.position)
    st.tgt.copy(controls.target)
    const looks = [house, controls.target]
    parts.forEach((p, i) => {
      const hide = blocksView(p.poly, p.top, camera.position, looks)
      if (hide === st.hidden.has(i)) return
      if (hide) st.hidden.add(i); else st.hidden.delete(i)
      cb.current(i, hide)
    })
  })
}

/** Shrinks a building's vertices in a merged buffer to one point (hidden), or puts them back. */
function collapse(g: THREE.BufferGeometry | null, keep: Map<THREE.BufferGeometry, Float32Array>, [a, b]: [number, number], hide: boolean) {
  if (!g || b <= a) return
  const attr = g.attributes.position as THREE.BufferAttribute
  const arr = attr.array as Float32Array
  let orig = keep.get(g)
  if (!orig) { orig = arr.slice(); keep.set(g, orig) }
  if (hide) for (let i = a; i < b; i++) { arr[i * 3] = orig[a * 3]; arr[i * 3 + 1] = orig[a * 3 + 1]; arr[i * 3 + 2] = orig[a * 3 + 2] }
  else arr.set(orig.subarray(a * 3, b * 3), a * 3)
  attr.addUpdateRange(a * 3, (b - a) * 3)
  attr.needsUpdate = true
}

/** The village. `waterZ`: the level of the lake or sea round the harbour (house z), when known. */
export function Village({ s, hAt, centre, waterZ }: { s: SiteScene; hAt: HeightAt; centre: P2; waterZ: number | null }) {
  const chunks = useMemo(() => buildVillage(s, hAt, centre, waterZ), [s, hAt, centre[0], centre[1], waterZ]) // eslint-disable-line react-hooks/exhaustive-deps
  const trees = useMemo(() => plantTrees(s, hAt, centre), [s, hAt, centre[0], centre[1]]) // eslint-disable-line react-hooks/exhaustive-deps
  const boats = useMemo(() => moor(s, hAt, waterZ), [s, hAt, waterZ])
  useEffect(() => () => { [...chunks.walls, ...chunks.roofs, chunks.plain, chunks.structures].forEach(g => g?.dispose()) }, [chunks])
  // a near building in the way of the view is hidden by collapsing its vertices in the merged
  // buffers, so the village keeps its draw calls and no material changes
  const house = useMemo(() => new THREE.Vector3(centre[0], hAt(centre) + 3, -centre[1]), [centre[0], centre[1], hAt]) // eslint-disable-line react-hooks/exhaustive-deps
  const keep = useMemo(() => new Map<THREE.BufferGeometry, Float32Array>(), [chunks]) // eslint-disable-line react-hooks/exhaustive-deps
  useKeepInView(chunks.near, house, (i, hide) => {
    const p = chunks.near[i]
    collapse(chunks.walls[0], keep, p.walls, hide)
    collapse(chunks.roofs[0], keep, p.roofs, hide)
    shadowCasters.version++
  })
  const mats = useMemo(() => {
    const wall = surfaceMaterial('facade-neighbour', { color: '#ffffff' }).clone()
    wall.vertexColors = true
    const roof = surfaceMaterial('roof-tiles', { color: '#ffffff' }).clone()
    roof.vertexColors = true
    roof.side = THREE.DoubleSide
    const plainM = surfaceMaterial('render', { color: '#ffffff' }).clone()
    plainM.vertexColors = true
    const flat = new THREE.MeshStandardMaterial({ name: 'village:structures', vertexColors: true, roughness: 0.8 })
    const leaf = surfaceMaterial('foliage', { color: '#ffffff' }).clone()
    leaf.vertexColors = true
    const scatterLeaf = new THREE.MeshStandardMaterial({ name: 'village:scatter', vertexColors: true, roughness: 0.95, flatShading: false })
    const hull = new THREE.MeshStandardMaterial({ name: 'village:boat', roughness: 0.45, side: THREE.DoubleSide })
    const plainCol = new THREE.MeshStandardMaterial({ name: 'village:plain', roughness: 0.85 })
    // the trunks as the boats' cabins and masts, but a material of their own that fades with the
    // crowns; white vertex colours as the scattered crowns, so the two share one shader program
    const trunk = new THREE.MeshStandardMaterial({ name: 'village:trunk', vertexColors: true, roughness: 0.85 })
    for (const m of [wall, roof, plainM, flat, leaf, scatterLeaf, hull, plainCol, trunk]) markOutdoor(m)
    // trees near the eye or in front of the house give way, trunk and crown together (treeFade.tsx)
    for (const m of [leaf, scatterLeaf, trunk]) fadeTrees(m)
    return { wall, roof, plain: plainM, flat, leaf, scatterLeaf, hull, plainCol, trunk }
  }, [])
  useEffect(() => () => Object.values(mats).forEach(m => m.dispose()), [mats])
  const geos = useMemo(() => {
    const trunk = whiteVertices(new THREE.CylinderGeometry(0.6, 1, 1, 6, 1, true))
    trunk.translate(0, 0.5, 0)
    const cabin = new THREE.BoxGeometry(1, 1, 1)
    const mast = new THREE.CylinderGeometry(0.5, 0.5, 1, 5, 1, true)
    mast.translate(0, 0.5, 0)
    return { crown: crownGeometry(1, 3), scatter: crownGeometry(0, 9), cypress: cypressGeometry(), trunk, hull: hullGeometry(), cabin, mast }
  }, [])
  useEffect(() => () => Object.values(geos).forEach(g => g.dispose()), [geos])
  return (
    <group renderOrder={AFTER_HOUSE} userData={{ kind: 'village' }}>
      {chunks.walls.map((g, i) => g && <mesh key={`w${i}`} geometry={g} material={mats.wall} castShadow={i === 0} receiveShadow userData={{ kind: 'neighbour' }} raycast={i === 0 ? undefined : () => null} />)}
      {chunks.roofs.map((g, i) => g && <mesh key={`r${i}`} geometry={g} material={mats.roof} castShadow={i === 0} receiveShadow userData={{ kind: 'neighbour' }} raycast={i === 0 ? undefined : () => null} />)}
      {chunks.plain && <mesh geometry={chunks.plain} material={mats.plain} receiveShadow userData={{ kind: 'neighbour' }} raycast={() => null} />}
      {chunks.structures && <mesh geometry={chunks.structures} material={mats.flat} castShadow receiveShadow userData={{ kind: 'harbour' }} raycast={() => null} />}
      <Instanced kind="tree" geometry={geos.crown} material={mats.leaf} items={trees.crowns} cast />
      <Instanced kind="tree" geometry={geos.trunk} material={mats.trunk} items={trees.trunks} />
      <Instanced kind="tree" geometry={geos.cypress} material={mats.scatterLeaf} items={trees.cypress} />
      <Instanced kind="tree" geometry={geos.scatter} material={mats.scatterLeaf} items={trees.scatter} />
      <Instanced kind="tree" geometry={geos.crown} material={mats.scatterLeaf} items={trees.scatterNear} />
      <Instanced kind="boat" geometry={geos.hull} material={mats.hull} items={boats.hulls} cast />
      <Instanced kind="boat" geometry={geos.cabin} material={mats.plainCol} items={boats.cabins} />
      <Instanced kind="boat" geometry={geos.mast} material={mats.plainCol} items={boats.masts} />
    </group>
  )
}

