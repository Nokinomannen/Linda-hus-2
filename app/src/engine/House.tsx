// The house itself: walls cut around their openings, windows and doors, floors and ceilings,
// roof, chimneys, gutters, balconies and columns. Everything is drawn from the Building it is given
// (building.ts, made by buildBuilding.ts): any number of floors, with or without a roof.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {
  add, ceilingAt, floorAt, mul, pointInPolygon, project, roomAt, topFloor, underRoof, wallDir, wallLength, wallOpenings, wallPieces, wallTopFor,
  type Building, type EOpening, type EOutdoorSteps, type EPlatform, type EWall, type P2, type Piece,
} from './building'
import { floorRoof, norm, pitSides, sub, type DoorPose } from './building'
import { bodyChanges, subtractConvex } from '../core/geometry/roofSolid'
import { TOP_SLAB } from './buildBuilding'
import { RoofBodies, bodyClip, solidClip, type Clip } from './roof/RoofBodies'
import { isOutdoor, markOutdoor, surfaceMaterial, syncSurfaceDetail, uvMetresBox, setUvMetres, type Surface } from './textures'
import { shadowCasters, useLightsOn } from './lighting'
import { wallPaint } from './paint'
import { FACADE_SURFACES } from '../core/model/defaults'

export const v3 = (p: P2, h = 0) => new THREE.Vector3(p[0], h, -p[1])
const rad = (d: number) => (d * Math.PI) / 180

// ---------- materials ----------
const clipCache = new Map<string, THREE.MeshStandardMaterial>()
/** A surface material, optionally clipped by planes (cached per surface, colour and clip set). */
function mat(surface: Surface, color?: string, clip?: { key: string; planes: THREE.Plane[] }) {
  const m = surfaceMaterial(surface, color ? { color } : undefined)
  if (!clip) return m
  const key = `${surface}|${color ?? ''}|${clip.key}`
  let c = clipCache.get(key)
  if (!c) {
    c = m.clone()
    c.clippingPlanes = clip.planes
    c.clipShadows = true
    if (isOutdoor(m)) markOutdoor(c)
    clipCache.set(key, c)
  } else syncSurfaceDetail(c)
  return c
}

const basic = new Map<string, THREE.MeshStandardMaterial>()
/** A plain cached material; `outdoor` ones are lit by the whole sky (see markOutdoor). */
function solid(color: string, opts: { metalness?: number; roughness?: number; emissive?: string; outdoor?: boolean } = {}) {
  const key = `${color}|${opts.metalness ?? 0}|${opts.roughness ?? 0.7}|${opts.emissive ?? ''}|${opts.outdoor ? 'o' : ''}`
  let m = basic.get(key)
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, metalness: opts.metalness ?? 0, roughness: opts.roughness ?? 0.7, emissive: opts.emissive ?? '#000000' })
    if (opts.outdoor) markOutdoor(m)
    basic.set(key, m)
  }
  return m
}

const TRIM_WHITE = '#f4f3ef'

const FACADE_SURFACE_SET = new Set<string>(FACADE_SURFACES)
/** The texture of a wall's outer face: its own surface, else the house's, else vertical boards. A basement's outer walls are the plinth. */
function facadeSurfaceOf(b: Building, w?: Pick<EWall, 'facade'>): Surface {
  if (w?.facade?.surface === 'plinth') return 'plinth'
  const name = w?.facade?.surface ?? b.materials.facadeSurface
  return name && FACADE_SURFACE_SET.has(name) ? (name as Surface) : 'facade-panel'
}
/** The colour of a wall's outer face: its own, else the house's. */
const facadeColourOf = (b: Building, w?: Pick<EWall, 'facade'>) => w?.facade?.color ?? b.materials.facade
/** Corner bands without a colour of their own: a warm brick. */
const QUOIN_COLOUR = '#c98d55'
/** The outer face of a wall to a neighbour: plain, no facade. */
const PARTY_WALL = '#d9d6cf'

/** Rooms with tiled walls and floor, and rooms lit by spotlights: by what the room is, never by its name. */
const isTiled = (r: { type: string }) => r.type === 'bathroom' || r.type === 'wc'
const hasSpots = (r: { type: string }) => r.type === 'kitchen' || r.type === 'bathroom' || r.type === 'wc'

/**
 * The inside of a ceiling, under a roof or under the floor above: its own kind, so a press on it is
 * not taken for the roof (whose colour it does not have). The roof's top and foot stay 'roof'.
 */
const CEILING = { kind: 'ceiling' }

/**
 * The pieces of a wall on a floor under roof bodies (building.ts underRoof), made ready for the
 * roof's clip planes:
 * - cut where the body over the wall changes (from under the main roof into a dormer, across a
 *   valley), so that each stretch is clipped by one body;
 * - an outer wall of a floor that has another floor over it stops at that floor where the upper
 *   floor's outline covers it and goes on up to the roof where it does not (a gable beside an
 *   attic strip, the front of a dormer), so the gable is closed without two walls in one place.
 */
export function roofWallPieces(b: Building, floorIdx: number, w: EWall, pieces: Piece[]): Piece[] {
  if (b.roofKind !== 'bodies' || !underRoof(b, floorIdx)) return pieces
  const L = wallLength(w)
  if (L < 1e-6) return pieces
  const u = wallDir(w)
  const at = (d: number): P2 => add(w.a, mul(u, d))
  const outer = w.kind === 'yttervägg'
  const next = b.floors[floorIdx + 1]
  const cuts = bodyChanges(outer ? b.roofBodies : floorRoof(b, floorIdx), w.a, w.b, !outer)
  // where the floor above begins and ends over the wall
  const covered = (d: number) => !!next && pointInPolygon(at(d), next.outline)
  if (outer && next) {
    const n = Math.max(1, Math.ceil(L / 0.05))
    let d0 = 0, c0 = covered(0)
    for (let i = 1; i <= n; i++) {
      const d1 = (L * i) / n, c1 = covered(d1)
      if (c1 !== c0) {
        let lo = d0, hi = d1
        while (hi - lo > 1e-3) { const m = (lo + hi) / 2; if (covered(m) === c0) lo = m; else hi = m }
        cuts.push((lo + hi) / 2)
      }
      d0 = d1
      c0 = c1
    }
  }
  cuts.sort((x, y) => x - y)
  const out: Piece[] = []
  for (const p of pieces) {
    const s0 = project(w, p.a).s, s1 = project(w, p.b).s
    const inside = cuts.filter(c => c > s0 + 0.002 && c < s1 - 0.002)
    const stops = [s0, ...inside, s1]
    for (let i = 0; i + 1 < stops.length; i++) {
      let y1 = p.y1
      if (outer && next && covered((stops[i] + stops[i + 1]) / 2)) y1 = Math.min(y1, next.level)
      if (y1 - p.y0 > 0.002) out.push({ ...p, a: i === 0 ? p.a : at(stops[i]), b: i + 2 === stops.length ? p.b : at(stops[i + 1]), y1 })
    }
  }
  return out
}

// ---------- geometry helpers ----------
/** Triangulate a plan polygon (with holes) and lift every vertex to heightAt(x, y). UVs stay in plan metres. */
export function lift(outer: P2[], holes: P2[][], heightAt: (x: number, y: number) => number) {
  const shape = new THREE.Shape(outer.map(p => new THREE.Vector2(p[0], p[1])))
  holes.forEach(h => shape.holes.push(new THREE.Path(h.map(p => new THREE.Vector2(p[0], p[1])))))
  const g = new THREE.ShapeGeometry(shape)
  const pos = g.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i)
    pos.setXYZ(i, x, heightAt(x, y), -y)
  }
  g.computeVertexNormals()
  return g
}

/**
 * Shift the UVs of a box's two long sides (+z and −z) so that boxes in a row share one texture: u
 * runs on from `u0`, the box's start along the row, and v from `v0`, its bottom. Each side keeps
 * running the way it is seen from its own side.
 */
function continueUv(g: THREE.BufferGeometry, L: number, u0: number, v0: number) {
  const uv = g.getAttribute('uv') as THREE.BufferAttribute
  // BoxGeometry: four vertices a face in the order +x, −x, +y, −y, +z, −z; on −z, u runs from the +x end
  for (let i = 16; i < 24; i++) uv.setXY(i, uv.getX(i) + (i < 20 ? u0 : -(u0 + L)), uv.getY(i) + v0)
  uv.needsUpdate = true
  return g
}

/** Height ranges of a box end that show, from the box's bottom; null when all of it does. */
type EndRanges = [number, number][] | null

/**
 * A box from uvMetresBox (height h) with its two ends (−x `start`, +x `end`) drawn only over the
 * given height ranges. Where a neighbouring box of the same wall abuts it (the bröstning under a
 * window, the lintel over it, the next paint span), its end face would sit inside the wall, and with
 * multisampling (Låg) the face's edge comes through as a thin dark line along the joint.
 */
function trimEnds(box: THREE.BufferGeometry, h: number, start: EndRanges, end: EndRanges) {
  if (!start && !end) return box
  const pos = box.getAttribute('position'), nor = box.getAttribute('normal'), uv = box.getAttribute('uv'), idx = box.getIndex()!
  const P: number[] = [], N: number[] = [], T: number[] = [], I: number[] = []
  const g = new THREE.BufferGeometry()
  // the same faces in the same order, so a material array still finds its face: +x, −x, +y, −y, +z, −z
  for (let f = 0; f < 6; f++) {
    const first = I.length
    const ranges = f === 0 ? end : f === 1 ? start : null
    for (const [a, c] of ranges ?? [[0, h]]) {
      const base = P.length / 3
      for (let k = 0; k < 4; k++) {
        const i = f * 4 + k
        const y = ranges ? -h / 2 + (pos.getY(i) > 0 ? c : a) : pos.getY(i)
        P.push(pos.getX(i), y, pos.getZ(i))
        N.push(nor.getX(i), nor.getY(i), nor.getZ(i))
        T.push(uv.getX(i), ranges ? y + h / 2 : uv.getY(i))
      }
      for (let k = 0; k < 6; k++) I.push(base + idx.getX(f * 6 + k) - f * 4)
    }
    g.addGroup(first, I.length - first, f)
  }
  box.dispose()
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2))
  g.setIndex(I)
  return g
}

/**
 * Box from a to b (plan) with thickness, between heights y0 and y1; `uv0` continues the texture of
 * the boxes before it (see continueUv), `ends` leaves out the parts of its ends that touch them.
 */
function Bar({ a, b, t, y0, y1, material, userData, uv0, ends }: { a: P2; b: P2; t: number; y0: number; y1: number; material: THREE.Material | THREE.Material[]; userData?: Record<string, unknown>; uv0?: [number, number]; ends?: { start: EndRanges; end: EndRanges } }) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1])
  const [u0, v0] = uv0 ?? [0, 0]
  const endKey = JSON.stringify(ends ?? null)
  const geo = useMemo(() => trimEnds(continueUv(uvMetresBox(L, y1 - y0, t), L, u0, v0), y1 - y0, ends?.start ?? null, ends?.end ?? null), [L, y1, y0, t, u0, v0, endKey]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => geo.dispose(), [geo])
  if (L < 0.002 || y1 - y0 < 0.002) return null
  return (
    <mesh geometry={geo} material={material} position={[(a[0] + b[0]) / 2, (y0 + y1) / 2, -(a[1] + b[1]) / 2]} rotation={[0, Math.atan2(b[1] - a[1], b[0] - a[0]), 0]} userData={userData} castShadow receiveShadow />
  )
}

/** Right-hand normal of a wall (plan), which is the box's +z face in three.js. */
const rightNormal = (w: { a: P2; b: P2 }): P2 => { const u = wallDir(w); return [u[1], -u[0]] }

/** The outline of the floor a wall stands on. */
const outlineOf = (b: Building, w: { floor: string }) => b.floors.find(f => f.name === w.floor)?.outline ?? b.footprint

/** Whether the wall's +z face (right side) faces out of the house. */
function rightIsOutside(w: { a: P2; b: P2 }, footprint: P2[]) {
  const mid: P2 = [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2]
  return !pointInPolygon(add(mid, mul(rightNormal(w), 0.4)), footprint)
}

// ---------- roof planes of the first roof renderer (roofKind 'legacy') ----------
export function roofPlanes(b: Building) {
  const roof = b.roof!
  const tan = Math.tan(rad(roof.pitch_deg))
  const yS = b.bbox.minY, yN = b.bbox.maxY
  const ridgeY = (yS + yN) / 2
  const outer = (x: number, y: number) => { void x; return b.levels.eave + (Math.min(y - yS, yN - y)) * tan }
  const under = (x: number, y: number) => outer(x, y) - roof.thickness
  // three.js clipping planes keep n·p + c ≥ 0; plan y maps to −z
  const keepBelow = (eave: number, y0: number, sign: 1 | -1) =>
    sign === 1 ? new THREE.Plane(new THREE.Vector3(0, -1, -tan), eave - y0 * tan).normalize() : new THREE.Plane(new THREE.Vector3(0, -1, tan), eave + y0 * tan).normalize()
  return {
    // names this roof in the keys of cached clipped materials
    sig: [b.levels.eave, b.levels.collar, roof.pitch_deg, roof.thickness, yS, yN].map(v => v.toFixed(3)).join(','),
    tan, yS, yN, ridgeY, outer, under,
    outerPlanes: [keepBelow(b.levels.eave, yS, 1), keepBelow(b.levels.eave, yN, -1)],
    underPlanes: [keepBelow(b.levels.eave - roof.thickness, yS, 1), keepBelow(b.levels.eave - roof.thickness, yN, -1), new THREE.Plane(new THREE.Vector3(0, -1, 0), b.levels.collar)],
  }
}

/** Where a dormer's roof meets the main roof (plan y and height). */
export function dormerMeet(b: Building, d: Building['dormers'][number]) {
  const tan = Math.tan(rad(b.roof!.pitch_deg)), tanD = Math.tan(rad(d.pitch_deg))
  // eave + (y − yS)·tan = dEave + (y − faceY)·tanD
  const y = (d.eave - b.levels.eave + b.bbox.minY * tan - d.faceY * tanD) / (tan - tanD)
  return { y, h: d.eave + (y - d.faceY) * tanD }
}

// ---------- walls ----------

/**
 * Clip planes for a stretch of upper-floor wall: under the roof, or under a dormer's roof where the
 * stretch stands in one. Decided per piece, not per wall: building.ts joins collinear walls, so one
 * wall can run from under the slope into the dormer.
 */
function upperClip(b: Building, rp: ReturnType<typeof roofPlanes>, wall: Pick<EWall, 'a' | 'b' | 'kind'>): Clip {
  const dz = b.dormers.find(d => {
    const mx = (wall.a[0] + wall.b[0]) / 2
    return mx > d.x0 - 0.1 && mx < d.x1 + 0.1 && Math.max(wall.a[1], wall.b[1]) < dormerMeet(b, d).y + 0.2
  })
  // a dormer's plane: keep h <= eave + (y − faceY)·tanD (plan y = −z)
  const dormerPlane = (d: Building['dormers'][number], drop: number) => {
    const tanD = Math.tan(rad(d.pitch_deg))
    return new THREE.Plane(new THREE.Vector3(0, -1, -tanD), d.eave - drop - d.faceY * tanD).normalize()
  }
  return wall.kind === 'yttervägg'
    ? dz ? { key: `dormer-out-${dz.x0}|${dz.eave}|${dz.pitch_deg}|${rp.sig}`, planes: [rp.outerPlanes[1], dormerPlane(dz, 0)] } : { key: `outer|${rp.sig}`, planes: rp.outerPlanes }
    : dz
      ? { key: `dormer-${dz.x0}|${dz.eave}|${dz.pitch_deg}|${rp.sig}`, planes: [rp.underPlanes[1], rp.underPlanes[2], dormerPlane(dz, b.roof!.thickness)] }
      : { key: `under|${rp.sig}`, planes: rp.underPlanes }
}

/** How the roof cuts a stretch of wall on the floor under it, for either roof renderer. */
function useRoofClip(b: Building, floorIdx: number) {
  return useMemo((): ((wall: Pick<EWall, 'a' | 'b' | 'kind'>) => Clip | undefined) => {
    if (!underRoof(b, floorIdx)) return () => undefined
    if (b.roofKind === 'legacy') { const rp = roofPlanes(b); return wall => upperClip(b, rp, wall) }
    return wall => bodyClip(b, wall, wall.kind === 'yttervägg', floorIdx)
  }, [b, floorIdx])
}

/** The cutaway of the house build: on floor `floor`, the walls in `cut` end `height` above it. */
export interface Cutaway { floor: number; height: number; cut: ReadonlySet<string>; /** the floor's columns cut with the walls, by index */ columns?: ReadonlySet<number> }
/** The cut of one floor, or null when its walls stand full height. */
type FloorCut = { height: number; cut: ReadonlySet<string>; columns?: ReadonlySet<number> } | null
/**
 * The cap on a cut wall: a mortar grey-brown, lighter than the spec's #4A4038 and with a little
 * light of its own, so in shadow it still reads as the top of a wall and not as a hole in it.
 */
const CUT_CAP = '#8A7D70'
const CUT_CAP_GLOW = '#3A322B'
/** A horizontal clip plane that keeps what is below `y` (three.js keeps n·p + c ≥ 0). */
const cutPlanes = new Map<number, Clip>()
function cutClip(y: number): Clip {
  const k = Math.round(y * 1000)
  let c = cutPlanes.get(k)
  if (!c) cutPlanes.set(k, (c = { key: `cut|${k}`, planes: [new THREE.Plane(new THREE.Vector3(0, -1, 0), y)] }))
  return c
}
/** Two clips in one: the roof's and the cut's. */
function bothClips(a: Clip | undefined, c: Clip | undefined): Clip | undefined {
  if (!a || !c) return a ?? c
  return { key: `${a.key}+${c.key}`, planes: [...a.planes, ...c.planes] }
}

function WallMeshes({ b, floorIdx, selectedId, cut = null }: { b: Building; floorIdx: number; selectedId: string | null; cut?: FloorCut }) {
  const f = b.floors[floorIdx]
  const upper = underRoof(b, floorIdx)
  const clipOf = useRoofClip(b, floorIdx)
  // the pieces of each wall, kept per wall and top: a new cut rebuilds only the walls whose top changed
  const pieceCache = useMemo(() => new Map<string, Piece[]>(), [f, b, upper, floorIdx]) // eslint-disable-line react-hooks/exhaustive-deps
  const cutTop = cut ? f.level + cut.height : null
  const pieces = useMemo(() => {
    const out: { piece: Piece; wall: EWall; cut: boolean }[] = []
    for (const w of f.walls) {
      // outer walls under a roof are cut by the roof planes below, so they start tall
      const full = upper && w.kind === 'yttervägg' ? b.levels.ridge + 0.5 : wallTopFor(b, floorIdx, w)
      const isCut = cutTop != null && !!cut?.cut.has(w.id) && cutTop < full
      const top = isCut ? cutTop! : full
      const key = `${w.id}|${top}`
      let ps = pieceCache.get(key)
      if (!ps) pieceCache.set(key, (ps = roofWallPieces(b, floorIdx, w, wallPieces(w, f.openings, f.level, top))))
      for (const piece of ps) out.push({ piece, wall: w, cut: isCut })
    }
    return out
  }, [f, b, upper, floorIdx, pieceCache, cutTop, cut])

  // paint per room on each face; a piece is cut where the paint on either face changes along it, so
  // a colour stops where its room does rather than at the nearest window
  const paint = useMemo(() => wallPaint(b, floorIdx), [b, floorIdx])
  const spanCache = useMemo(() => new WeakMap<Piece, { a: P2; b: P2; right?: string; left?: string }[]>(), [paint, f.outline])
  const spans = useMemo(() => pieces.map(({ piece, wall }) => {
    const hit = spanCache.get(piece)
    if (hit) return hit
    const made = spansOf(piece, wall)
    spanCache.set(piece, made)
    return made
  }), [pieces, spanCache]) // eslint-disable-line react-hooks/exhaustive-deps
  function spansOf(piece: Piece, wall: EWall) {
    const nR = rightNormal(wall)
    const outside = wall.kind === 'yttervägg' ? (rightIsOutside(wall, f.outline) ? 'right' : 'left') : null
    const off = piece.thickness / 2 + 0.05
    const L = wallLength(piece), u = wallDir(piece)
    const at = (s: number) => add(piece.a, mul(u, s))
    const sides = (s: number) => {
      const p = at(s)
      return {
        right: outside === 'right' ? undefined : paint.at(add(p, mul(nR, off)), nR),
        left: outside === 'left' ? undefined : paint.at(add(p, mul(nR, -off)), mul(nR, -1)),
      }
    }
    if (paint.uniform) return [{ a: piece.a, b: piece.b, ...sides(L / 2) }]
    const n = Math.max(1, Math.round(L / 0.05)), step = L / n
    const runs: { s0: number; s1: number; right?: string; left?: string }[] = []
    for (let k = 0; k < n; k++) {
      const c = sides((k + 0.5) * step), last = runs[runs.length - 1]
      if (last && last.right === c.right && last.left === c.left) last.s1 = (k + 1) * step
      else runs.push({ s0: k * step, s1: (k + 1) * step, ...c })
    }
    // a sliver where a corner of the neighbouring wall reaches the samples joins the run next to it
    let kept = runs.filter(r => r.s1 - r.s0 >= 0.1)
    if (!kept.length) kept = [runs.reduce((p, q) => (q.s1 - q.s0 > p.s1 - p.s0 ? q : p))]
    kept[0].s0 = 0
    kept.forEach((r, i) => { r.s1 = kept[i + 1]?.s0 ?? L })
    return kept.map(r => ({ a: at(r.s0), b: at(r.s1), right: r.right, left: r.left }))
  }

  // where each span starts along its wall (for continuous UVs) and which parts of its ends show:
  // not where the piece or span next to it on the same wall abuts it
  const layout = useMemo(() => {
    const along = (w: EWall, p: P2) => { const u = wallDir(w); return (p[0] - w.a[0]) * u[0] + (p[1] - w.a[1]) * u[1] }
    const rows = pieces.map(({ piece, wall }, i) => spans[i].map(sp => ({ wall: wall.id, s0: along(wall, sp.a), s1: along(wall, sp.b), y0: piece.y0, y1: piece.y1 })))
    const all = rows.flat()
    const showing = (r: (typeof all)[number], s: number, before: boolean): EndRanges => {
      let free: [number, number][] = [[r.y0, r.y1]]
      for (const q of all) {
        if (q === r || q.wall !== r.wall || Math.abs((before ? q.s1 : q.s0) - s) > 1e-4) continue
        free = free.flatMap(([a, c]) => {
          const left: [number, number][] = q.y1 <= a || q.y0 >= c ? [[a, c]] : [[a, q.y0], [q.y1, c]]
          return left.filter(([x, y]) => y - x > 1e-4)
        })
      }
      return free.length === 1 && free[0][0] === r.y0 && free[0][1] === r.y1 ? null : free.map(([a, c]): [number, number] => [a - r.y0, c - r.y0])
    }
    return rows.map(rs => rs.map(r => ({ s0: r.s0, ends: { start: showing(r, r.s0, true), end: showing(r, r.s1, false) } })))
  }, [pieces, spans])
  // the place of each piece among its wall's pieces, for keys that do not shift when another wall is cut
  const pieceIndex = useMemo(() => { const n = new Map<string, number>(); return pieces.map(p => { const k = n.get(p.wall.id) ?? 0; n.set(p.wall.id, k + 1); return k }) }, [pieces])
  const quoins = useMemo(() => quoinBands(f, pieces, clipOf), [f, pieces, clipOf])
  const bands = useMemo(() => finishBands(f, pieces, clipOf), [f, pieces, clipOf])

  return (
    <group>
      {pieces.flatMap(({ piece, wall }, i) => {
        const j = pieceIndex[i]
        const clip = clipOf({ a: piece.a, b: piece.b, kind: wall.kind })
        const white = mat('wall-paint', undefined, clip)
        return spans[i].map(({ a, b: e, right, left }, k) => {
          const pr = right ? mat('wall-paint', right, clip) : white
          const pl = left ? mat('wall-paint', left, clip) : white
          // box faces: +x, −x, +y, −y, +z (right side), −z (left side)
          let material: THREE.Material | THREE.Material[] = pr === white && pl === white ? white : [white, white, white, white, pr, pl]
          if (wall.kind === 'yttervägg') {
            const facade = wall.party ? mat('wall-paint', PARTY_WALL, clip) : mat(facadeSurfaceOf(b, wall), facadeColourOf(b, wall), clip)
            const out = rightIsOutside(wall, f.outline)
            // an end of an outer wall that stands inside the house (where a thicker or a thinner
            // stretch of the same facade begins, or where a wing is built against it) is plaster in
            // the room it faces, not facade
            const u = wallDir({ a, b: e })
            const endOf = (p: P2, dir: P2) => {
              // only the wall's own ends: a cut at an opening is covered by its linings
              // (under roof bodies a wall is also cut where a dormer begins: that end stands inside, against the dormer's cheek)
              if (Math.hypot(p[0] - wall.a[0], p[1] - wall.a[1]) > 1e-3 && Math.hypot(p[0] - wall.b[0], p[1] - wall.b[1]) > 1e-3) return upper && b.roofKind === 'bodies' ? white : facade
              const beyond = add(p, mul(dir, 0.05))
              if (!pointInPolygon(beyond, f.outline)) return facade
              const c = paint.at(beyond, dir)
              return c ? mat('wall-paint', c, clip) : white
            }
            material = [endOf(e, u), endOf(a, mul(u, -1)), white, white, out ? facade : pr, out ? pl : facade]
          }
          // the paint and the facade boards run on across the pieces of a wall instead of restarting at each opening
          const { s0, ends } = layout[i][k]
          return <Bar key={`${wall.id}-${j}-${k}`} a={a} b={e} t={piece.thickness} y0={piece.y0} y1={piece.y1} material={material} uv0={[s0, piece.y0]} ends={ends} userData={{ kind: 'wall', id: wall.id, floor: f.name }} />
        })
      })}
      {selectedId && pieces.filter(p => p.wall.id === selectedId).map(({ piece }, i) => <Outline key={`sel${i}`} piece={piece} />)}
      {/* a dark cap on every cut piece, so the cut reads as a cut and not as a low wall */}
      {cutTop != null && pieces.map(({ piece, wall, cut: c }, i) => (c && piece.y1 > cutTop - 0.005 ? <Bar key={`cap-${wall.id}-${pieceIndex[i]}`} a={piece.a} b={piece.b} t={piece.thickness + 0.004} y0={piece.y1} y1={piece.y1 + 0.01} material={solid(CUT_CAP, { roughness: 0.9, emissive: CUT_CAP_GLOW })} userData={{ kind: 'wall', id: wall.id, floor: f.name }} /> : null))}
      {quoins.map((q, i) => <Bar key={`q${i}`} a={q.a} b={q.b} t={QUOIN_DEPTH} y0={q.y0} y1={q.y1} material={q.m} userData={{ kind: 'wall', id: q.wallId, floor: f.name }} />)}
      {bands.map((q, i) => <Bar key={`fb${i}`} a={q.a} b={q.b} t={q.t} y0={q.y0} y1={q.y1} material={q.m} uv0={[q.s0, q.y0]} userData={{ kind: 'wall', id: q.wallId, floor: f.name }} />)}
    </group>
  )
}

/** How far corner bands stand proud of the facade. */
const QUOIN_DEPTH = 0.02

/**
 * Corner bands of the walls whose finish has quoins: at each outer (convex) corner of the floor's
 * outline that such a wall reaches, a band on its face and one round the corner on the next face.
 * Heights follow the wall's pieces, so the roof cuts them like the wall.
 */
function quoinBands(f: Building['floors'][number], pieces: { piece: Piece; wall: EWall }[], clipOf: (w: Pick<EWall, 'a' | 'b' | 'kind'>) => Clip | undefined) {
  const out: { a: P2; b: P2; y0: number; y1: number; m: THREE.Material; wallId: string }[] = []
  const poly = f.outline
  const n = poly.length
  if (n < 3) return out
  let area = 0
  for (let i = 0; i < n; i++) area += poly[i][0] * poly[(i + 1) % n][1] - poly[(i + 1) % n][0] * poly[i][1]
  const ccw = area > 0
  const dirOf = (i: number): P2 => { const a = poly[i], c = poly[(i + 1) % n]; const l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1; return [(c[0] - a[0]) / l, (c[1] - a[1]) / l] }
  // a corner is convex when the outline turns the way it winds
  const convex = (i: number) => { const d0 = dirOf((i + n - 1) % n), d1 = dirOf(i); const c = d0[0] * d1[1] - d0[1] * d1[0]; return ccw ? c > 1e-6 : c < -1e-6 }
  const outward = (i: number): P2 => { const d = dirOf(i); return ccw ? [d[1], -d[0]] : [-d[1], d[0]] }
  const done = new Set<string>()
  for (const w of f.walls) {
    const q = w.facade?.quoins
    if (!q || w.kind !== 'yttervägg' || w.party) continue
    const own = pieces.filter(p => p.wall.id === w.id)
    if (!own.length) continue
    const y0 = Math.min(...own.map(p => p.piece.y0)), y1 = Math.max(...own.map(p => p.piece.y1))
    const u = wallDir(w)
    const nOut = mul(rightNormal(w), rightIsOutside(w, f.outline) ? 1 : -1)
    const A = add(w.a, mul(nOut, w.thickness / 2)), B = add(w.b, mul(nOut, w.thickness / 2))
    const clip = clipOf(w)
    const m = mat(q.surface && FACADE_SURFACE_SET.has(q.surface) ? (q.surface as Surface) : 'brick', q.color ?? QUOIN_COLOUR, clip)
    for (let i = 0; i < n; i++) {
      const d = dirOf(i), P0 = poly[i], P1 = poly[(i + 1) % n]
      if (Math.abs(d[0] * u[1] - d[1] * u[0]) > 0.02) continue
      const off = (p: P2) => Math.abs((p[0] - P0[0]) * d[1] - (p[1] - P0[1]) * d[0])
      if (off(A) > 0.06 || off(B) > 0.06) continue
      const along = (p: P2) => (p[0] - P0[0]) * d[0] + (p[1] - P0[1]) * d[1]
      const L = Math.hypot(P1[0] - P0[0], P1[1] - P0[1])
      const lo = Math.min(along(A), along(B)), hi = Math.max(along(A), along(B))
      // the wall reaches a corner when its face ends within a crossing wall's thickness of it
      const ends: [number, number][] = []
      if (lo < 0.7 && convex(i)) ends.push([i, (i + n - 1) % n])
      if (hi > L - 0.7 && convex((i + 1) % n)) ends.push([(i + 1) % n, (i + 1) % n])
      for (const [corner, other] of ends) {
        const C = poly[corner]
        // this face, then round the corner on the neighbouring face
        for (const [edge, sign] of [[i, corner === i ? 1 : -1], [other, other === corner ? 1 : -1]] as [number, number][]) {
          const key = `${corner}|${edge}`
          if (done.has(key)) continue
          done.add(key)
          const e = dirOf(edge), o = outward(edge)
          // each band starts at the outside of the other, so the corner is closed
          const c0 = add(add(C, mul(o, QUOIN_DEPTH / 2)), mul(e, -sign * QUOIN_DEPTH))
          out.push({ a: c0, b: add(c0, mul(e, sign * (q.width + QUOIN_DEPTH))), y0, y1, m, wallId: w.id })
        }
      }
    }
  }
  return out
}

/** How far render panels round openings and a plinth stand proud of the facade. */
const PANEL_DEPTH = 0.025, PLINTH_DEPTH = 0.035
const PANEL_COLOUR = '#efe7d6', PLINTH_COLOUR = '#d8cfbd'

/**
 * Render panels round the openings and a plinth band, on the walls whose finish has them. The
 * panels frame each opening of the face (up both sides from the sill, or from the plinth for a
 * door, and over the head); the plinth runs along the foot of the face to the floor outline's
 * corners and stops at doors and their shutters. Heights follow the wall's pieces, so the roof
 * cuts them like the wall.
 */
function finishBands(f: Building['floors'][number], pieces: { piece: Piece; wall: EWall }[], clipOf: (w: Pick<EWall, 'a' | 'b' | 'kind'>) => Clip | undefined) {
  const out: { a: P2; b: P2; t: number; y0: number; y1: number; m: THREE.Material; wallId: string; s0: number }[] = []
  const poly = f.outline
  for (const w of f.walls) {
    const fin = w.facade
    if (!fin || (!fin.panels && !fin.plinth) || w.kind !== 'yttervägg' || w.party) continue
    const own = pieces.filter(p => p.wall.id === w.id)
    if (!own.length) continue
    const yTop = Math.max(...own.map(p => p.piece.y1))
    const u = wallDir(w), L = wallLength(w)
    const nOut = mul(rightNormal(w), rightIsOutside(w, f.outline) ? 1 : -1)
    const clip = clipOf(w)
    const surf = (x?: string) => (x && FACADE_SURFACE_SET.has(x) ? (x as Surface) : 'render')
    const at = (s: number, depth: number) => add(add(w.a, mul(u, s)), mul(nOut, w.thickness / 2 + depth / 2))
    const openings = f.openings.filter(o => o.wallId === w.id).map(o => {
      const s = (o.at[0] - w.a[0]) * u[0] + (o.at[1] - w.a[1]) * u[1]
      return { o, s, door: o.kind !== 'fönster' }
    })
    const plinthTop = fin.plinth ? f.level + fin.plinth.height : null
    if (fin.plinth && plinthTop != null) {
      // to the corners of the outline: the face's own edge of it, if the wall lies on one
      let lo = 0, hi = L
      const A = at(0, 0), B = at(L, 0)
      for (let i = 0; i < poly.length; i++) {
        const P0 = poly[i], P1 = poly[(i + 1) % poly.length]
        const el = Math.hypot(P1[0] - P0[0], P1[1] - P0[1]) || 1
        const d: P2 = [(P1[0] - P0[0]) / el, (P1[1] - P0[1]) / el]
        if (Math.abs(d[0] * u[1] - d[1] * u[0]) > 0.02) continue
        const off = (p: P2) => Math.abs((p[0] - P0[0]) * d[1] - (p[1] - P0[1]) * d[0])
        if (off(A) > 0.06 || off(B) > 0.06) continue
        const sOf = (p: P2) => (p[0] - w.a[0]) * u[0] + (p[1] - w.a[1]) * u[1]
        const e0 = Math.min(sOf(P0), sOf(P1)), e1 = Math.max(sOf(P0), sOf(P1))
        if (e0 > -0.7 && e0 < 0.7) lo = e0
        if (e1 > L - 0.7 && e1 < L + 0.7) hi = e1
      }
      let runs: [number, number][] = [[lo, hi]]
      for (const { o, s, door } of openings) {
        if (!door) continue
        const half = o.shutters ? o.width : o.width / 2
        runs = runs.flatMap(([a, c]) => [[a, Math.min(c, s - half)], [Math.max(a, s + half), c]] as [number, number][]).filter(([a, c]) => c - a > 0.02)
      }
      const m = mat(surf(fin.plinth.surface), fin.plinth.color ?? PLINTH_COLOUR, clip)
      for (const [a, c] of runs) out.push({ a: at(a, PLINTH_DEPTH), b: at(c, PLINTH_DEPTH), t: PLINTH_DEPTH, y0: f.level - 0.25, y1: plinthTop, m, wallId: w.id, s0: a })
    }
    if (fin.panels) {
      const pw = fin.panels.width, m = mat(surf(fin.panels.surface), fin.panels.color ?? PANEL_COLOUR, clip)
      for (const { o, s, door } of openings) {
        const half = o.width / 2
        const bottom = door ? (plinthTop ?? f.level) : Math.max(plinthTop ?? -Infinity, f.level + o.sill - 0.06)
        const top = Math.min(yTop, f.level + o.head + fin.panels.above)
        if (top <= bottom) continue
        const band = (a: number, c: number, y0: number, y1: number) => { if (y1 - y0 > 0.01) out.push({ a: at(a, PANEL_DEPTH), b: at(c, PANEL_DEPTH), t: PANEL_DEPTH, y0, y1, m, wallId: w.id, s0: a }) }
        band(s - half - pw, s - half, bottom, top)
        band(s + half, s + half + pw, bottom, top)
        band(s - half, s + half, f.level + o.head, top)
        if (!door) band(s - half, s + half, bottom, f.level + o.sill)
      }
    }
  }
  return out
}

function Outline({ piece }: { piece: Piece }) {
  const L = Math.hypot(piece.b[0] - piece.a[0], piece.b[1] - piece.a[1])
  const geo = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(L + 0.02, piece.y1 - piece.y0 + 0.02, piece.thickness + 0.02)), [L, piece.y1, piece.y0, piece.thickness])
  return (
    <lineSegments geometry={geo} renderOrder={10} position={[(piece.a[0] + piece.b[0]) / 2, (piece.y0 + piece.y1) / 2, -(piece.a[1] + piece.b[1]) / 2]} rotation={[0, Math.atan2(piece.b[1] - piece.a[1], piece.b[0] - piece.a[0]), 0]}>
      {/* no depth write, so ambient occlusion does not darken around the outline */}
      <lineBasicMaterial color="#ff8a00" depthTest={false} depthWrite={false} />
    </lineSegments>
  )
}

// ---------- merged parts ----------
// Small parts (frames, linings, handles, lamps, skirting) are merged into one mesh per material, so a
// window costs a handful of draw calls instead of a few dozen. Each opening keeps its own meshes and
// userData, so it is still picked and selected as a whole.

/** A box given like <Bar>: plan a→b, thickness t, heights y0..y1, optionally tilted about its length. */
interface BoxPart { a: P2; b: P2; t: number; y0: number; y1: number; m: THREE.Material; tilt?: number; cast?: boolean }
/** A geometry already in place. */
interface GeoPart { g: THREE.BufferGeometry; m: THREE.Material; cast?: boolean }
type Part = BoxPart | GeoPart

const _euler = new THREE.Euler(0, 0, 0, 'YXZ')
function boxGeometry(p: BoxPart) {
  const L = Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]), h = p.y1 - p.y0
  if (L < 0.002 || h < 0.0005 || p.t < 0.0005) return null
  const g = uvMetresBox(L, h, p.t)
  _euler.set(p.tilt ?? 0, Math.atan2(p.b[1] - p.a[1], p.b[0] - p.a[0]), 0)
  const m = new THREE.Matrix4().makeRotationFromEuler(_euler).setPosition((p.a[0] + p.b[0]) / 2, (p.y0 + p.y1) / 2, -(p.a[1] + p.b[1]) / 2)
  return g.applyMatrix4(m)
}

const clippedCache = new Map<string, THREE.Material>()
/** A copy of a material cut by clip planes (cached), keeping the glass shader and the outdoor light. */
function clipped(m: THREE.Material, clip: Clip) {
  const key = `${m.uuid}|${clip.key}`
  let c = clippedCache.get(key)
  if (!c) {
    c = m.clone()
    c.onBeforeCompile = m.onBeforeCompile
    c.customProgramCacheKey = m.customProgramCacheKey
    c.clippingPlanes = clip.planes
    c.clipShadows = true
    if (isOutdoor(m) && (c as THREE.MeshStandardMaterial).isMeshStandardMaterial) markOutdoor(c as THREE.MeshStandardMaterial)
    clippedCache.set(key, c)
  } else syncSurfaceDetail(c)
  return c
}

function mergeParts(parts: Part[]) {
  const groups = new Map<string, { m: THREE.Material; cast: boolean; gs: THREE.BufferGeometry[] }>()
  for (const p of parts) {
    const g = 'g' in p ? p.g : boxGeometry(p)
    if (!g) continue
    const cast = p.cast ?? true
    const m = p.m
    const key = `${m.uuid}|${cast}`
    let e = groups.get(key)
    if (!e) groups.set(key, (e = { m, cast, gs: [] }))
    e.gs.push(g)
  }
  return [...groups.values()].map(e => {
    const g = e.gs.length === 1 ? e.gs[0] : mergeGeometries(e.gs, false)
    if (e.gs.length > 1) e.gs.forEach(x => x.dispose())
    return { g, m: e.m, cast: e.cast }
  })
}

/** Parts merged per material, optionally clipped. `parts` must be memoised by the caller. */
function Merged({ parts, userData, clip }: { parts: Part[]; userData?: Record<string, unknown>; clip?: Clip }) {
  // merged once per set of parts: a new clip (the cutaway) only swaps the materials
  const meshes = useMemo(() => mergeParts(parts), [parts])
  useEffect(() => () => meshes.forEach(x => x.g.dispose()), [meshes])
  return <>{meshes.map((x, i) => <mesh key={i} geometry={x.g} material={clip ? clipped(x.m, clip) : x.m} userData={userData} castShadow={x.cast} receiveShadow />)}</>
}

// ---------- windows and doors ----------
// Window construction is not drawn: frame sizes, the glass depth in the wall and the lining are
// standard dimensions (karm 60 × 90 mm, glass 80 mm in from the facade, 12 mm linings, 22 mm window board).
const FRAME = 0.06
const FRAME_DEPTH = 0.09
const INSET = 0.08
const LINING = 0.012

function frameAround(o: EOpening, w: EWall, level: number, b: Building) {
  const u = wallDir(w)
  const { s } = project(w, o.at)
  const out = rightIsOutside(w, outlineOf(b, w)) ? 1 : -1
  const n = mul(rightNormal(w), out) // points outside
  const centre = add(w.a, mul(u, s))
  return { u, n, centre, s, y0: level + o.sill, y1: level + o.head }
}

/** Plan point `s` along the opening and `d` out of the wall from its centre line. */
const along = (centre: P2, u: P2, n: P2) => (s: number, d: number): P2 => add(add(centre, mul(u, s)), mul(n, d))

/**
 * Linings on the sides and the head of an opening (and the bottom with `sides` 4), between depths d0
 * and d1 from the wall centre line. They cover the cut ends of the wall pieces, which would otherwise
 * show the facade texture inside and paint outside.
 */
function linings(P: Part[], at: (s: number, d: number) => P2, half: number, y0: number, y1: number, d0: number, d1: number, m: THREE.Material, sides: 3 | 4 = 3) {
  if (d1 - d0 < 0.004) return
  const dm = (d0 + d1) / 2
  P.push({ a: at(-half + LINING / 2, d0), b: at(-half + LINING / 2, d1), t: LINING, y0, y1, m })
  P.push({ a: at(half - LINING / 2, d0), b: at(half - LINING / 2, d1), t: LINING, y0, y1, m })
  P.push({ a: at(-half, dm), b: at(half, dm), t: d1 - d0, y0: y1 - LINING, y1, m })
  if (sides === 4) P.push({ a: at(-half, dm), b: at(half, dm), t: d1 - d0, y0, y1: y0 + LINING, m })
}

/** Warm light in a window seen from outside at night: a plane behind the glass that faces out only. */
function NightGlow({ c, n, w, y0, y1, clip }: { c: P2; n: P2; w: number; y0: number; y1: number; clip?: Clip }) {
  return (
    <mesh position={[c[0], (y0 + y1) / 2, -c[1]]} rotation={[0, Math.atan2(n[0], -n[1]), 0]} material={clip ? clipped(GLOW, clip) : GLOW} raycast={() => null}>
      <planeGeometry args={[w, y1 - y0]} />
    </mesh>
  )
}
const GLOW = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.1, 0.7), transparent: true, opacity: 0.5, depthWrite: false })

/**
 * Outside shutters folded back flat against the facade, one leaf either side of the opening, each
 * half its width. Louvred: stiles, rails and tilted slats every 55 mm; panel: a plain board.
 * `face` is the outer wall face, out from the wall centre line. A leaf that would fold back into
 * the building (an opening next to a corner where a wing stands against the facade) is left out:
 * `outline` is the floor's outer outline, and a leaf needs free facade all along it.
 */
function shutterParts(at: (s: number, d: number) => P2, half: number, face: number, y0: number, y1: number, sh: NonNullable<EOpening['shutters']>, outline: P2[]): Part[] {
  const m = solid(sh.color, { roughness: 0.55, outdoor: true })
  const P: Part[] = []
  const T = 0.035, d = face + 0.005 + T / 2, gap = 0.02, lw = half
  for (const side of [-1, 1]) {
    // the leaf runs from the reveal outwards
    const s0 = side * (half + gap), s1 = side * (half + gap + lw)
    let fits = true
    for (let k = 0; k <= 6 && fits; k++) if (pointInPolygon(at(s0 + (s1 - s0) * k / 6, face + 0.05), outline)) fits = false
    if (!fits) continue
    const edge = (sa: number, sb: number, ya: number, yb: number) => P.push({ a: at(Math.min(sa, sb), d), b: at(Math.max(sa, sb), d), t: T, y0: ya, y1: yb, m })
    if (sh.style === 'panel') { edge(s0, s1, y0, y1); continue }
    const st = 0.05, rail = 0.08
    edge(s0, s0 + side * st, y0, y1)
    edge(s1 - side * st, s1, y0, y1)
    edge(s0 + side * st, s1 - side * st, y0, y0 + rail)
    edge(s0 + side * st, s1 - side * st, y1 - rail, y1)
    // a middle rail on a tall leaf
    const mid = y1 - y0 > 1.6 ? (y0 + y1) / 2 : null
    if (mid != null) edge(s0 + side * st, s1 - side * st, mid - 0.04, mid + 0.04)
    for (let y = y0 + rail + 0.03; y < y1 - rail - 0.01; y += 0.055) {
      if (mid != null && Math.abs(y - mid) < 0.06) continue
      P.push({ a: at(Math.min(s0, s1) + st, d), b: at(Math.max(s0, s1) - st, d), t: T * 0.8, y0: y - 0.004, y1: y + 0.004, m, tilt: 0.7, cast: false })
    }
  }
  return P
}

/**
 * A window with an outline of its own (a triangle in a gable's corner). The wall's hole is the
 * rectangle round it: what of the rectangle lies outside the outline is filled in again, facade
 * outside and paint inside, and the glass, its frame and the reveals follow the outline.
 * Everything is built in the wall's own plane (x along the wall from the opening's middle, y up
 * from the ground, z out of the wall) and then stood in place.
 */
function shapedWindowParts(o: EOpening, w: EWall, b: Building, inner: THREE.Material, centre: P2, u: P2, n: P2, level: number): Part[] | null {
  const pts = o.outline!.map(([s, h]) => [s, level + h] as P2)
  let area = 0
  for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; area += p[0] * q[1] - q[0] * p[1] }
  if (Math.abs(area) < 0.01) return null
  if (area < 0) pts.reverse()
  // only a convex outline is filled round; anything else is drawn as the plain rectangle
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], c = pts[(i + 1) % pts.length], d = pts[(i + 2) % pts.length]
    if ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0]) < -1e-9) return null
  }
  const t = w.thickness, half = o.width / 2, y0 = level + o.sill, y1 = level + o.head
  const outerWall = w.kind === 'yttervägg'
  const fo = outerWall ? t / 2 - INSET : 0
  const place = new THREE.Matrix4().makeBasis(new THREE.Vector3(u[0], 0, -u[1]), new THREE.Vector3(0, 1, 0), new THREE.Vector3(n[0], 0, -n[1])).setPosition(centre[0], 0, -centre[1])
  // where the wall's outside is to the left of its direction the placing mirrors: the triangles are turned back
  const mirrored = place.determinant() < 0
  const stand = (g: THREE.BufferGeometry) => {
    g.applyMatrix4(place)
    const idx = g.index
    if (mirrored && idx) for (let i = 0; i + 2 < idx.count; i += 3) { const k = idx.getX(i + 1); idx.setX(i + 1, idx.getX(i + 2)); idx.setX(i + 2, k) }
    return g
  }
  // a wall-plane polygon at depth d, facing out of the wall (or into the room)
  const face = (poly: P2[], d: number, out: boolean) => {
    const g = new THREE.ShapeGeometry(new THREE.Shape(poly.map(p => new THREE.Vector2(p[0], p[1]))))
    if (!out) {
      const idx = g.index!
      for (let i = 0; i + 2 < idx.count; i += 3) { const k = idx.getX(i + 1); idx.setX(i + 1, idx.getX(i + 2)); idx.setX(i + 2, k) }
      const nor = g.getAttribute('normal')
      for (let i = 0; i < nor.count; i++) nor.setZ(i, -1)
    }
    return stand(g.translate(0, 0, d))
  }
  // a board along an outline edge: `wide` across the opening (inwards from the edge), from depth d0 to d1
  const board = (a: P2, c: P2, wide: number, d0: number, d1: number) => {
    const L = Math.hypot(c[0] - a[0], c[1] - a[1])
    const g = new THREE.BoxGeometry(L, wide, d1 - d0)
    // the outline is counter-clockwise: its inside is to the left of a→c
    g.translate(0, wide / 2, 0).rotateZ(Math.atan2(c[1] - a[1], c[0] - a[0])).translate((a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (d0 + d1) / 2)
    return stand(g)
  }
  const frame = solid(o.color ?? b.materials.frames, { roughness: 0.45, outdoor: true })
  const facade = w.party ? solid(PARTY_WALL) : outerWall ? mat(facadeSurfaceOf(b, w), facadeColourOf(b, w)) : inner
  const P: Part[] = []
  // what the rectangle has outside the outline: wall again, on both faces
  const rect: P2[] = [[-half, y0], [half, y0], [half, y1], [-half, y1]]
  for (const piece of subtractConvex(rect, pts)) {
    P.push({ g: face(piece, t / 2, true), m: facade })
    P.push({ g: face(piece, -t / 2, false), m: inner })
  }
  P.push({ g: face(pts, fo, true), m: surfaceMaterial('glass'), cast: false })
  P.push({ g: face(pts, fo - 0.012, false), m: surfaceMaterial('glass'), cast: false })
  pts.forEach((a, i) => {
    const c = pts[(i + 1) % pts.length]
    // the frame, and the reveal through the wall: painted inside the glass, facade outside it
    P.push({ g: board(a, c, FRAME, fo - FRAME_DEPTH / 2, fo + FRAME_DEPTH / 2), m: frame })
    P.push({ g: board(a, c, LINING, -t / 2, fo - FRAME_DEPTH / 2), m: inner })
    if (outerWall) P.push({ g: board(a, c, LINING, fo + FRAME_DEPTH / 2, t / 2), m: solid(facadeColourOf(b, w), { roughness: 0.8, outdoor: true }) })
  })
  return P
}

function WindowMesh({ o, w, level, b, selected, inner, night, clip }: { o: EOpening; w: EWall; level: number; b: Building; selected: boolean; inner: THREE.Material; night: boolean; clip?: Clip }) {
  const { u, n, centre, y0, y1 } = frameAround(o, w, level, b)
  const outer = w.kind === 'yttervägg'
  const fIn = (outer ? w.thickness / 2 - INSET : 0) - FRAME_DEPTH / 2
  const ud = { kind: 'opening', id: o.id, floor: o.floor }
  const parts = useMemo(() => {
    // (under the first roof renderer a sloping window is still the rectangle its roof planes cut, as that renderer was made)
    const shaped = o.outline && b.roofKind !== 'legacy' ? shapedWindowParts(o, w, b, inner, centre, u, n, level) : null
    if (shaped) return shaped
    const at = along(centre, u, n)
    const half = o.width / 2
    const t = w.thickness
    const fo = outer ? t / 2 - INSET : 0 // frame centre, out from the wall centre line
    const fOut = fo + FRAME_DEPTH / 2
    const frame = solid(o.color ?? b.materials.frames, { roughness: 0.45, outdoor: true })
    const glass = surfaceMaterial('glass')
    const gx0 = -half + FRAME, gx1 = half - FRAME
    const P: Part[] = []
    const box = (s0: number, s1: number, d: number, th: number, ya: number, yb: number, m: THREE.Material, cast = true) => P.push({ a: at(s0, d), b: at(s1, d), t: th, y0: ya, y1: yb, m, cast })
    box(gx0, gx1, fo, 0.012, y0 + FRAME, y1 - FRAME, glass, false)
    // karm
    box(-half, gx0, fo, FRAME_DEPTH, y0, y1, frame)
    box(gx1, half, fo, FRAME_DEPTH, y0, y1, frame)
    box(gx0, gx1, fo, FRAME_DEPTH, y1 - FRAME, y1, frame)
    box(gx0, gx1, fo, FRAME_DEPTH, y0, y0 + FRAME, frame)
    // bågar, set back towards the room, as many as the opening has panes; one where the data says nothing
    const panes = Math.max(1, Math.round(o.panes ?? 1))
    const sash = 0.05, sd = fIn + 0.03, post = 0.06
    const pw = (gx1 - gx0 - (panes - 1) * post) / panes
    for (let k = 0; k < panes; k++) {
      const s0 = gx0 + k * (pw + post), s1 = s0 + pw
      box(s0, s0 + sash, sd, 0.055, y0 + FRAME, y1 - FRAME, frame)
      box(s1 - sash, s1, sd, 0.055, y0 + FRAME, y1 - FRAME, frame)
      box(s0 + sash, s1 - sash, sd, 0.055, y1 - FRAME - sash, y1 - FRAME, frame)
      box(s0 + sash, s1 - sash, sd, 0.055, y0 + FRAME, y0 + FRAME + sash, frame)
      if (k > 0) box(s0 - post, s0, fo, FRAME_DEPTH, y0 + FRAME, y1 - FRAME, frame)
    }
    const board = outer && o.sill > 0.2
    if (outer) {
      // smyg: painted inside, facade-black outside
      linings(P, at, half, y0, y1, -t / 2, fIn, inner, board ? 3 : 4)
      linings(P, at, half, y0, y1, fOut, t / 2, solid(facadeColourOf(b, w), { roughness: 0.8, outdoor: true }))
      if (o.shutters) P.push(...shutterParts(at, half, t / 2, y0, y1, o.shutters, outlineOf(b, w)))
    }
    if (board) {
      // fönsterbänk: 22 mm stone, 25 mm past the wall face, ears 30 mm each side
      const dIn = -t / 2 - 0.025
      box(-half - 0.03, half + 0.03, (fIn + dIn) / 2, fIn - dIn, y0 - 0.022, y0, solid('#efeeea', { roughness: 0.28 }))
      // fönsterbleck: a sloped black sheet with a drip edge 40 mm out from the facade
      const sheet = solid(b.materials.flashing, { metalness: 0.35, roughness: 0.45, outdoor: true })
      const dOut = t / 2 + 0.04
      const l = at(-half - 0.02, (fOut + dOut) / 2), r = at(half + 0.02, (fOut + dOut) / 2)
      // the box's +z side must face out for the tilt to lower the outer edge
      const rn = rightNormal({ a: l, b: r })
      const [fa, fb] = rn[0] * n[0] + rn[1] * n[1] >= 0 ? [l, r] : [r, l]
      P.push({ a: fa, b: fb, t: dOut - fOut, y0: y0 - 0.0115, y1: y0 - 0.0085, m: sheet, tilt: 0.35 })
      box(-half - 0.02, half + 0.02, dOut, 0.003, y0 - 0.05, y0 - 0.024, sheet)
    }
    return P
  }, [o, w, b, inner, centre[0], centre[1], u[0], u[1], n[0], n[1], y0, y1, outer, fIn]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <group userData={ud}>
      {/* upstairs the sloping gable windows reach the roof; the roof planes cut them like the wall */}
      <Merged parts={parts} userData={ud} clip={clip} />
      {night && outer && !(o.outline && b.roofKind !== 'legacy') && <NightGlow c={along(centre, u, n)(0, fIn - 0.02)} n={n} w={o.width - 2 * FRAME} y0={y0 + FRAME} y1={y1 - FRAME} clip={clip} />}
      {selected && <OpeningOutline centre={centre} u={u} width={o.width} y0={y0} y1={y1} t={w.thickness} />}
    </group>
  )
}

function OpeningOutline({ centre, u, width, y0, y1, t }: { centre: P2; u: P2; width: number; y0: number; y1: number; t: number }) {
  const geo = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(width + 0.04, y1 - y0 + 0.04, t + 0.04)), [width, y0, y1, t])
  return (
    <lineSegments geometry={geo} renderOrder={10} position={[centre[0], (y0 + y1) / 2, -centre[1]]} rotation={[0, Math.atan2(u[1], u[0]), 0]}>
      <lineBasicMaterial color="#ff8a00" depthTest={false} depthWrite={false} />
    </lineSegments>
  )
}

/** Lever handles on both faces of a leaf (brushed steel, standard height; not drawn). */
function handleParts(x: number, y: number, m: THREE.Material): Part[] {
  const out: Part[] = []
  for (const f of [1, -1]) {
    out.push({ g: new THREE.CylinderGeometry(0.026, 0.026, 0.012, 20).rotateX(Math.PI / 2).translate(x, y, f * 0.028), m, cast: false })
    out.push({ g: new THREE.CylinderGeometry(0.009, 0.009, 0.045, 10).rotateX(Math.PI / 2).translate(x, y, f * 0.05), m, cast: false })
    out.push({ g: new THREE.CylinderGeometry(0.009, 0.009, 0.13, 10).rotateZ(Math.PI / 2).translate(x - 0.06, y, f * 0.072), m, cast: false })
  }
  return out
}

/** A hinged leaf that swings open towards `into` when `open`; `glass` is the glazed rectangle, from the hinge side and in heights above ground. */
function Leaf({ hinge, u, width, y0, y1, open, angle = 88, color, swing, ud, glass: drawnGlass, helsinki, clip }: { hinge: P2; u: P2; width: number; y0: number; y1: number; open: boolean; /** how far it stands open, degrees */ angle?: number; color: string; swing: 1 | -1; ud: Record<string, unknown>; glass?: { x0: number; x1: number; y0: number; y1: number }; helsinki?: { outside: 1 | -1 }; clip?: Clip }) {
  const ref = useRef<THREE.Group>(null)
  const target = open ? swing * rad(angle) : 0
  // its shadow moves with it from the first frame
  useEffect(() => { shadowCasters.version++ }, [open])
  // an eased swing of DOOR_SWING_MS from where the leaf is to where it should be; at once for a
  // leaf that is drawn for the first time, and for those who asked for less motion
  const move = useRef<{ from: number; to: number; t0: number } | null>(null)
  const invalidate = useThree(st => st.invalidate)
  useEffect(() => {
    const r = ref.current?.rotation
    if (!r) return
    if (move.current === null || reducedMotion()) { r.y = target; move.current = { from: target, to: target, t0: -1e9 }; invalidate(); return }
    move.current = { from: r.y, to: target, t0: performance.now() }
    invalidate()
  }, [target, invalidate])
  useFrame(() => {
    const m = move.current, r = ref.current?.rotation
    if (!m || !r || r.y === m.to) return
    const t = Math.min(1, (performance.now() - m.t0) / DOOR_SWING_MS)
    r.y = t >= 1 ? m.to : m.from + (m.to - m.from) * (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2)
    shadowCasters.version++
    invalidate()
  })
  const yaw = Math.atan2(u[1], u[0])
  // Swedoor Helsinki (illustration): a flush leaf with one narrow glass strip near the hinge
  const glass = helsinki ? { x0: 0.16, x1: 0.28, y0: y0 + 0.22, y1: y1 - 0.22 } : drawnGlass
  const parts = useMemo(() => {
    const m = solid(color, { roughness: helsinki ? 0.42 : 0.5 })
    const w = width - 0.01, top = y1 - 0.01
    const slab = (x0: number, x1: number, ya: number, yb: number): Part[] => (x1 - x0 > 0.001 && yb - ya > 0.001 ? [{ g: new THREE.BoxGeometry(x1 - x0, yb - ya, 0.045).translate(0.005 + (x0 + x1) / 2, (ya + yb) / 2, 0), m }] : [])
    const P: Part[] = []
    if (!glass) P.push(...slab(0, w, y0, top))
    else {
      // the leaf is built round the glass, which is see-through
      const gx0 = glass.x0 - 0.005, gx1 = glass.x1 - 0.005
      P.push(...slab(0, gx0, y0, top), ...slab(gx1, w, y0, top), ...slab(gx0, gx1, y0, glass.y0), ...slab(gx0, gx1, glass.y1, top))
      P.push({ g: new THREE.BoxGeometry(glass.x1 - glass.x0, glass.y1 - glass.y0, 0.012).translate((glass.x0 + glass.x1) / 2, (glass.y0 + glass.y1) / 2, 0), m: surfaceMaterial('glass'), cast: false })
    }
    if (helsinki) {
      // a long vertical pull bar outside, a code lock keypad beside it (no keys), a lever inside
      const out = helsinki.outside, steel = surfaceMaterial('metal-steel')
      const bx = width - 0.15, z = out * 0.0225
      P.push({ g: new THREE.CylinderGeometry(0.014, 0.014, 1.2, 12).translate(bx, y0 + 1.1, z + out * 0.06), m: steel, cast: false })
      for (const y of [y0 + 0.62, y0 + 1.58]) P.push({ g: new THREE.CylinderGeometry(0.009, 0.009, 0.06, 8).rotateX(Math.PI / 2).translate(bx, y, z + out * 0.03), m: steel, cast: false })
      P.push({ g: new THREE.BoxGeometry(0.045, 0.15, 0.018).translate(width - 0.06, y0 + 1.12, z + out * 0.009), m: solid('#111214', { roughness: 0.3 }), cast: false })
      P.push({ g: new THREE.BoxGeometry(0.03, 0.09, 0.002).translate(width - 0.06, y0 + 1.13, z + out * 0.0185), m: solid('#1d2a33', { roughness: 0.2, emissive: '#0d2230' }), cast: false })
      P.push(...handleParts(width - 0.07, y0 + 1.0, steel).filter((_, i) => (i < 3) === (out < 0)))
      return P
    }
    // on a fully glazed leaf the handle sits on the stile
    P.push(...handleParts(glass && width - glass.x1 < 0.12 ? width - 0.035 : width - 0.07, y0 + 1.0, surfaceMaterial('metal-steel')))
    return P
  }, [width, y0, y1, color, glass?.x0, glass?.x1, glass?.y0, glass?.y1, helsinki?.outside]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <group position={[hinge[0], 0, -hinge[1]]} rotation={[0, yaw, 0]}>
      <group ref={ref}>
        <Merged parts={parts} userData={ud} clip={clip} />
      </group>
    </group>
  )
}

function DoorMesh({ o, w, level, b, open, pose, selected, inner, night, clip, noLeaf = false }: { o: EOpening; w: EWall; level: number; b: Building; open: boolean; /** how it stands open when the walk decided (building.ts doorPose); absent: the data's side, fully */ pose?: DoorPose; selected: boolean; inner: THREE.Material; night: boolean; clip?: Clip; /** the house build's cut wall: the frame and the gap stay, the leaves go (cut at knee height they stood in the doorway as wedges) */ noLeaf?: boolean }) {
  const { u, n, centre, y0, y1 } = frameAround(o, w, level, b)
  const half = o.width / 2
  const exteriorDoor = w.kind === 'yttervägg'
  const color = o.color ?? (exteriorDoor ? b.materials.door : TRIM_WHITE)
  const ud = { kind: 'opening', id: o.id, floor: o.floor }
  const L = add(centre, mul(u, -half)), R = add(centre, mul(u, half))
  // which side of the wall a leaf hinged at the opening's start opens to (1: the wall's left): as the
  // data says, else outer doors open outwards and inner doors to the wall's left
  const side: 1 | -1 = pose ? pose.side : o.swing ? (o.swing.side === 'left' ? 1 : -1) : exteriorDoor ? (rightIsOutside(w, outlineOf(b, w)) ? -1 : 1) : 1
  const hinged = o.kind === 'dörr' || o.kind === 'pardörr'
  const sliding = o.kind === 'skjutdörr' || o.kind === 'glasparti'
  // glass in the leaves as the opening gives it (a strip centred in each leaf, or the whole leaf);
  // the frame round a fully glazed leaf is not drawn, 70 mm stiles and head and a 100 mm bottom rail are assumed
  const gz = exteriorDoor && hinged ? o.glazing : undefined
  // a front door with a chosen look: one leaf and a fixed side panel, or two leaves, as the variant says
  const helsinki = exteriorDoor && hinged && o.look === 'helsinki'
  const leaves = helsinki ? (b.materials.entrance === 'enkeldörr' ? 1 : b.materials.entrance === 'pardörr' ? 2 : o.kind === 'pardörr' ? 2 : 1) : o.kind === 'pardörr' ? 2 : 1
  const out: 1 | -1 = rightIsOutside(w, outlineOf(b, w)) ? 1 : -1
  // a single leaf hangs at the opening's start (towards the wall's a) unless the data says the other end
  const hingeAtEnd = leaves === 1 && !helsinki && o.swing?.hinge === 'b'
  const leafW = helsinki ? (leaves === 2 ? half : Math.min(1.0, o.width)) : o.kind === 'pardörr' ? half : o.width
  const ly0 = y0 + 0.008
  const glass = !gz ? undefined
    : gz.type === 'full' ? { x0: 0.07, x1: leafW - 0.07, y0: ly0 + 0.1, y1: y1 - 0.08 }
      : { x0: (leafW - (gz.width ?? 0.2)) / 2, x1: (leafW + (gz.width ?? 0.2)) / 2, y0: y0 + (gz.bottom ?? 0.35), y1: y0 + (gz.bottom ?? 0.35) + (gz.height ?? 1.5) }
  // sliding panels move, so only their frame and linings are static
  const shift = open && o.kind === 'skjutdörr' ? o.width / 2 + 0.03 - 0.06 : 0
  const parts = useMemo(() => {
    const at = along(centre, u, n)
    const t = w.thickness
    const frame = solid(exteriorDoor ? b.materials.frames : TRIM_WHITE, { roughness: 0.5, outdoor: exteriorDoor })
    const white = solid(TRIM_WHITE, { roughness: 0.45 })
    const metal = solid('#202122', { metalness: 0.5, roughness: 0.4, outdoor: true })
    const P: Part[] = []
    const box = (a: P2, bb: P2, th: number, ya: number, yb: number, m: THREE.Material, cast = true) => P.push({ a, b: bb, t: th, y0: ya, y1: yb, m, cast })
    if (o.kind === 'öppning') {
      // a doorless opening gets painted linings on its sides and head
      linings(P, at, half, y0, y1, -t / 2, t / 2, inner)
      return P
    }
    if (hinged) {
      // karm outside the free width: the opening's frame width where given, otherwise 40 mm a side
      const fw = o.frameWidth
      const kw = fw ? Math.max(0.02, (fw - o.width) / 2) : 0.04
      box(add(L, mul(u, -kw)), L, t + 0.01, y0, y1, frame)
      box(R, add(R, mul(u, kw)), t + 0.01, y0, y1, frame)
      box(add(L, mul(u, -kw)), add(R, mul(u, kw)), t + 0.01, y1, y1 + 0.04, frame)
      // tröskel: oak inside (illustration), black aluminium on exterior doors
      box(L, R, t + 0.01, y0, y0 + (exteriorDoor ? 0.02 : 0.008), exteriorDoor ? metal : surfaceMaterial('parquet-oak'))
      if (!exteriorDoor) {
        // foder 12 × 56 on both faces (standard white architraves; not drawn)
        for (const side of [1, -1]) {
          const d = side * (t / 2 + 0.005 + LINING / 2)
          box(at(-half - kw - 0.056, d), at(-half - kw + 0.01, d), LINING, y0, y1 + 0.096, white, false)
          box(at(half + kw - 0.01, d), at(half + kw + 0.056, d), LINING, y0, y1 + 0.096, white, false)
          box(at(-half - kw - 0.056, d), at(half + kw + 0.056, d), LINING, y1 + 0.03, y1 + 0.096, white, false)
        }
      }
    }
    if (helsinki && leaves === 1 && o.width - leafW > 0.05) {
      // fixed side panel (sidoparti) in the same style beside the single leaf; assumed, see tillagg.json
      const a0 = add(L, mul(u, leafW)), dark = solid(color, { roughness: 0.42 })
      box(a0, add(a0, mul(u, 0.05)), t * 0.5, y0, y1, frame)
      const p0 = add(a0, mul(u, 0.05)), pw = o.width - leafW - 0.05
      const g0 = add(p0, mul(u, pw / 2 - 0.06)), g1 = add(p0, mul(u, pw / 2 + 0.06))
      box(p0, g0, 0.045, y0 + 0.01, y1, dark)
      box(g1, R, 0.045, y0 + 0.01, y1, dark)
      box(g0, g1, 0.045, y0 + 0.01, y0 + 0.22, dark)
      box(g0, g1, 0.045, y1 - 0.22, y1, dark)
      box(g0, g1, 0.012, y0 + 0.22, y1 - 0.22, surfaceMaterial('glass'), false)
    }
    if (exteriorDoor && o.shutters) P.push(...shutterParts(at, half, t / 2, y0, y1, o.shutters, outlineOf(b, w)))
    if (sliding && exteriorDoor) {
      // karm around the whole glass wall, linings either side and a sill profile
      linings(P, at, half, y0, y1, -t / 2, -0.08, inner)
      linings(P, at, half, y0, y1, 0.08, t / 2, solid(facadeColourOf(b, w), { roughness: 0.8, outdoor: true }))
      box(at(-half, 0), at(half, 0), 0.16, y1 - 0.05, y1, frame)
      box(at(-half, 0), at(half, 0), t + 0.02, y0 - 0.005, y0 + 0.015, metal)
    }
    return P
  }, [o, w, b, inner, centre[0], centre[1], u[0], u[1], n[0], n[1], y0, y1, helsinki, leaves, leafW, color]) // eslint-disable-line react-hooks/exhaustive-deps
  const panels = useMemo(() => {
    if (!sliding) return null
    // two panels, glazed except an inside skjutdörr (wardrobe doors: plain white); when open the
    // left one slides behind the right one
    const pw = o.width / 2 + 0.03
    const pf = solid(exteriorDoor ? b.materials.frames : TRIM_WHITE, { roughness: 0.5, outdoor: exteriorDoor })
    const wardrobe = !exteriorDoor && o.kind === 'skjutdörr'
    const fill = wardrobe ? surfaceMaterial('cabinet-white') : surfaceMaterial('glass')
    const off = mul(n, 0.05)
    const P: Part[] = []
    const p1a = add(L, mul(u, shift)), p1b = add(p1a, mul(u, pw))
    for (const [a, bb, o2] of [[p1a, p1b, off], [add(R, mul(u, -pw)), R, mul(off, -1)]] as [P2, P2, P2][]) {
      P.push({ a: add(a, o2), b: add(bb, o2), t: wardrobe ? 0.03 : 0.012, y0: y0 + 0.05, y1: y1 - 0.05, m: fill, cast: wardrobe })
      P.push({ a: add(a, o2), b: add(add(a, mul(u, 0.06)), o2), t: 0.05, y0, y1, m: pf })
      P.push({ a: add(add(bb, mul(u, -0.06)), o2), b: add(bb, o2), t: 0.05, y0, y1, m: pf })
      P.push({ a: add(a, o2), b: add(bb, o2), t: 0.05, y0, y1: y0 + 0.06, m: pf })
      P.push({ a: add(a, o2), b: add(bb, o2), t: 0.05, y0: y1 - 0.06, y1, m: pf })
    }
    return P
  }, [sliding, shift, o.width, exteriorDoor, b.materials.frames, L[0], L[1], R[0], R[1], u[0], u[1], n[0], n[1], y0, y1]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <group userData={ud}>
      <Merged parts={parts} userData={ud} clip={clip} />
      {panels && <Merged parts={panels} userData={ud} clip={clip} />}
      {hinged && !noLeaf && !hingeAtEnd && <Leaf hinge={L} u={u} width={leafW} y0={ly0} y1={y1} open={open} angle={pose?.angle} color={color} swing={side} ud={ud} glass={glass} helsinki={helsinki ? { outside: out } : undefined} clip={clip} />}
      {hinged && !noLeaf && (leaves === 2 || hingeAtEnd) && <Leaf hinge={R} u={mul(u, -1)} width={leafW} y0={ly0} y1={y1} open={open} angle={pose?.angle} color={color} swing={(side * -1) as 1 | -1} ud={ud} glass={glass} helsinki={helsinki ? { outside: (-out) as 1 | -1 } : undefined} clip={clip} />}
      {night && sliding && exteriorDoor && <NightGlow c={along(centre, u, n)(0, -0.1)} n={n} w={o.width - 0.1} y0={y0 + 0.06} y1={y1 - 0.06} clip={clip} />}
      {selected && <OpeningOutline centre={centre} u={u} width={o.width} y0={y0} y1={y1} t={w.thickness} />}
    </group>
  )
}

function Openings({ b, floorIdx, doors, poses, selectedId, cut = null }: { b: Building; floorIdx: number; doors: Record<string, boolean>; poses?: Record<string, DoorPose>; selectedId: string | null; cut?: FloorCut }) {
  const f = b.floors[floorIdx]
  const byId = new Map(f.walls.map(w => [w.id, w]))
  const night = useLightsOn()
  const clipOf = useRoofClip(b, floorIdx)
  const clips = useMemo(() => new Map(f.openings.flatMap(o => {
    const w = f.walls.find(x => x.id === o.wallId)
    if (!w) return []
    const u = wallDir(w)
    const clip = clipOf({ a: add(o.at, mul(u, -o.width / 2)), b: add(o.at, mul(u, o.width / 2)), kind: w.kind })
    return clip ? [[o.id, clip] as const] : []
  })), [clipOf, f])
  // paint of the room on the inside of each opening, for its linings
  const paint = useMemo(() => wallPaint(b, floorIdx), [b, floorIdx])
  const innerOf = (o: EOpening, w: EWall) => {
    const n = rightIsOutside(w, outlineOf(b, w)) ? mul(rightNormal(w), -1) : rightNormal(w)
    return mat('wall-paint', paint.at(add(o.at, mul(n, w.thickness / 2 + 0.2)), n))
  }
  return (
    <group>
      {f.openings.map(o => {
        const w = o.wallId ? byId.get(o.wallId) : undefined
        if (!w || o.optional) return null
        // in a cut wall a window above the cut is gone with the wall, and a door is cut with it
        const cutAt = cut && cut.cut.has(w.id) ? f.level + cut.height : null
        if (cutAt != null && o.kind === 'fönster' && f.level + o.sill >= cutAt - 0.02) return null
        const clip = cutAt != null ? bothClips(clips.get(o.id), cutClip(cutAt)) : clips.get(o.id)
        if (o.kind === 'fönster') return <WindowMesh key={o.id} o={o} w={w} level={f.level} b={b} selected={selectedId === o.id} inner={innerOf(o, w)} night={night} clip={clip} />
        return <DoorMesh key={o.id} o={o} w={w} level={f.level} b={b} open={doors[o.id] ?? isOpenByDefault(o, w)} pose={poses?.[o.id]} selected={selectedId === o.id} inner={innerOf(o, w)} night={night} clip={cutAt != null ? cutClip(cutAt) : undefined} noLeaf={cutAt != null} />
      })}
    </group>
  )
}

export const isOpenByDefault = (o: EOpening, w?: EWall) => o.defaultOpen ?? !(w?.kind === 'yttervägg' && (o.kind === 'dörr' || o.kind === 'pardörr' || o.kind === 'skjutdörr'))

// ---------- skirting and wet-room tiles ----------
/** White skirting (sockellist 12 × 56, mängdförteckning 15.016) along every room-facing wall face, under the windows too. */
function Skirting({ b, floorIdx }: { b: Building; floorIdx: number }) {
  const f = b.floors[floorIdx]
  const parts = useMemo(() => {
    const white = solid('#f7f6f2', { roughness: 0.5 })
    const out: Part[] = []
    for (const w of f.walls) {
      if (w.kind === 'fotvägg') continue
      const n = rightNormal(w)
      const sides = w.kind === 'yttervägg' ? [rightIsOutside(w, outlineOf(b, w)) ? -1 : 1] : [1, -1]
      for (const p of wallPieces(w, f.openings, f.level, f.level + 1)) {
        // the bröstning under a window takes skirting; a door's threshold or a floor-length window does not
        if (p.part === 'lintel' || (p.part === 'sill' && p.y1 - f.level < 0.1)) continue
        for (const sd of sides) {
          const off = mul(n, sd * (w.thickness / 2 + 0.006))
          out.push({ a: add(p.a, off), b: add(p.b, off), t: 0.012, y0: f.level, y1: f.level + 0.056, m: white, cast: false })
        }
      }
    }
    return out
  }, [f, b])
  // under a roof the skirting ends where the roof's ceiling comes down to the floor, like the walls it runs along
  const roofCut = b.roofKind === 'bodies' && underRoof(b, floorIdx)
  const clipOf = useRoofClip(b, floorIdx)
  const groups = useMemo(() => {
    if (!roofCut) return [{ parts, clip: undefined as Clip | undefined }]
    const byClip = new Map<string, { parts: Part[]; clip: Clip | undefined }>()
    for (const t of parts as BoxPart[]) {
      const clip = clipOf({ a: t.a, b: t.b, kind: 'innervägg' })
      let g = byClip.get(clip?.key ?? '')
      if (!g) byClip.set(clip?.key ?? '', (g = { parts: [], clip }))
      g.parts.push(t)
    }
    return [...byClip.values()]
  }, [parts, roofCut, clipOf])
  return <>{groups.map(g => <Merged key={g.clip?.key ?? 'all'} parts={g.parts} clip={g.clip} />)}</>
}

/** Wall tiles (kakel 150 × 150, mängdförteckning 15.027) in wet rooms, cut around doors and windows. */
function WetTiles({ b, floorIdx, cut = null }: { b: Building; floorIdx: number; cut?: FloorCut }) {
  const f = b.floors[floorIdx]
  // the walls along the wet rooms: only a change in their cut builds the tiles again
  const wetWalls = useMemo(() => {
    const ids = new Set<string>()
    for (const r of f.rooms) if (r.polygon && isTiled(r)) for (const w of f.walls) {
      const u = wallDir(w)
      if (r.polygon.some((p, i) => { const q = r.polygon![(i + 1) % r.polygon!.length], m = mul(add(p, q), 0.5); return Math.abs((m[0] - w.a[0]) * -u[1] + (m[1] - w.a[1]) * u[0]) < w.thickness / 2 + 0.1 })) ids.add(w.id)
    }
    return ids
  }, [f])
  const tileKey = cut ? `${cut.height}|${[...wetWalls].filter(id => cut.cut.has(id)).sort().join(',')}` : ''
  const tileCut = useMemo(() => (cut && tileKey ? { height: cut.height, ids: new Set([...wetWalls].filter(id => cut.cut.has(id))) } : null), [tileKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const roofCut = underRoof(b, floorIdx)
  const clipOf = useRoofClip(b, floorIdx)
  const groups = useMemo(() => {
    const tile = surfaceMaterial('tile-wall')
    const out: Part[] = []
    // to the ceiling; under a roof to door height, where the slope takes over
    const full = roofCut ? f.level + Math.min(2.1, f.ceilingHeight) : f.level + f.ceilingHeight
    // the cut walls: tiles on an edge along one of them end with it
    const cutWalls = tileCut ? f.walls.filter(w => tileCut.ids.has(w.id)) : []
    const alongCut = (a: P2, c: P2) => cutWalls.some(w => {
      const u = wallDir(w), L = wallLength(w), mid = mul(add(a, c), 0.5), e = wallDir({ a, b: c })
      if (Math.abs(u[0] * e[1] - u[1] * e[0]) > 0.06) return false
      const s = (mid[0] - w.a[0]) * u[0] + (mid[1] - w.a[1]) * u[1], off = (mid[0] - w.a[0]) * -u[1] + (mid[1] - w.a[1]) * u[0]
      return s > -0.05 && s < L + 0.05 && Math.abs(off) <= w.thickness / 2 + 0.08
    })
    for (const r of f.rooms) {
      if (!r.polygon || !isTiled(r)) continue
      const poly = r.polygon
      const inside = (p: P2) => pointInPolygon(p, poly)
      for (let i = 0; i < poly.length; i++) {
        const p = poly[i], q = poly[(i + 1) % poly.length]
        const edge = { a: p, b: q }
        const top = tileCut && alongCut(p, q) ? Math.min(full, f.level + tileCut.height) : full
        const L = wallLength(edge)
        const u = wallDir(edge)
        let n: P2 = [u[1], -u[0]]
        const mid = add(p, mul(u, L / 2))
        if (!inside(add(mid, mul(n, 0.05)))) n = mul(n, -1)
        const off = mul(n, 0.004)
        const cuts = f.openings
          .filter(o => !o.optional)
          .map(o => ({ o, pr: project(edge, o.at) }))
          .filter(({ o, pr }) => Math.abs(pr.off) < 0.3 && pr.s > -o.width / 2 && pr.s < L + o.width / 2)
          .map(({ o, pr }) => ({ s0: pr.s - o.width / 2, s1: pr.s + o.width / 2, y0: f.level + o.sill, y1: f.level + o.head }))
          .sort((x, y) => x.s0 - y.s0)
        let cur = 0
        const push = (s0: number, s1: number, y0: number, y1: number) => {
          if (s1 - s0 > 0.01 && y1 - y0 > 0.01) out.push({ a: add(add(p, mul(u, s0)), off), b: add(add(p, mul(u, s1)), off), t: 0.006, y0, y1, m: tile, cast: false })
        }
        for (const c of cuts) {
          push(cur, Math.max(cur, c.s0), f.level, top)
          push(Math.max(0, c.s0), Math.min(L, c.s1), f.level, Math.min(top, c.y0))
          push(Math.max(0, c.s0), Math.min(L, c.s1), Math.max(f.level, c.y1), top)
          cur = Math.max(cur, c.s1)
        }
        push(cur, L, f.level, top)
      }
    }
    if (!roofCut) return [{ parts: out, clip: undefined as Clip | undefined }]
    // under the roof the tiles stop at the sloping ceiling, like the walls they cover
    const byClip = new Map<string, { parts: Part[]; clip: Clip | undefined }>()
    for (const t of out as BoxPart[]) {
      const clip = clipOf({ a: t.a, b: t.b, kind: 'innervägg' })
      if (!clip) { let g = byClip.get(''); if (!g) byClip.set('', (g = { parts: [], clip: undefined })); g.parts.push(t); continue }
      let g = byClip.get(clip.key)
      if (!g) byClip.set(clip.key, (g = { parts: [], clip }))
      g.parts.push(t)
    }
    return [...byClip.values()]
  }, [f, roofCut, clipOf, tileCut])
  return <>{groups.map(g => <Merged key={g.clip?.key ?? 'all'} parts={g.parts} clip={g.clip} userData={{ kind: 'wall-tiles' }} />)}</>
}

// ---------- floors and ceilings ----------
const CHEEK_INSIDE = new THREE.MeshStandardMaterial({ color: '#f1efe9', roughness: 0.9, side: THREE.DoubleSide })

/** Turn an up-facing lifted polygon into a down-facing one (ceilings). */
function flipDown(g: THREE.BufferGeometry) {
  const idx = g.index
  if (idx) for (let i = 0; i + 2 < idx.count; i += 3) { const a = idx.getX(i + 1); idx.setX(i + 1, idx.getX(i + 2)); idx.setX(i + 2, a) }
  const nor = g.getAttribute('normal')
  for (let i = 0; i < nor.count; i++) nor.setXYZ(i, -nor.getX(i), -nor.getY(i), -nor.getZ(i))
  return g
}

function Floors({ b, floorIdx }: { b: Building; floorIdx: number }) {
  const f = b.floors[floorIdx]
  // a floor inside the roof: the floor under it is cut by roof bodies (an attic, never the lowest floor)
  const inRoof = floorIdx > 0 && b.roofKind === 'bodies' && underRoof(b, floorIdx - 1)
  const geos = useMemo(() => {
    // a hole for every stair that comes up through this floor
    const hole = b.stairs.filter(st => st.to === floorIdx && st.well.length > 2).map(st => st.well)
    const footprint = f.outline
    const top = lift(footprint, hole, () => f.level)
    setUvMetres(top, 'xz')
    const rooms = f.rooms.filter(r => r.polygon).map(r => {
      const key = `floor:${f.name}:${r.name}`
      // a colour of its own also gives the room its own floor, in the floor's surface when it has none
      const colour = b.materials[`floor-colour:${f.name}:${r.name}`] as string | undefined
      const surface = (b.materials[key] as Surface | undefined) ?? (isTiled(r) ? 'tile-floor' : colour ? (b.materials[`floor:${f.name}`] as Surface | undefined) ?? 'parquet-oak' : null)
      if (!surface) return null
      // a stair's hole inside the room is a hole in the room's own floor too
      const g = lift(r.polygon!, hole.filter(well => well.every(q => pointInPolygon([q[0] * 0.999 + r.at[0] * 0.001, q[1] * 0.999 + r.at[1] * 0.001], r.polygon!))), () => f.level + 0.003)
      setUvMetres(g, 'xz')
      return { g, surface, colour, name: r.name }
    }).filter(Boolean) as { g: THREE.BufferGeometry; surface: Surface; colour?: string; name: string }[]
    // the ceiling of the floor below is the underside of this floor's slab. Under roof bodies the
    // floor below keeps its flat ceiling out to where the roof comes down to it (the roof's planes
    // cut it), also where this floor is narrower: an attic strip over an upper floor
    const ceiling = floorIdx > 0 ? flipDown(setUvMetres(lift(inRoof ? b.floors[floorIdx - 1].outline : footprint, hole, () => f.level - f.slabThickness), 'xz')) : null
    return { top, rooms, ceiling }
  }, [b, f, floorIdx, inRoof])
  useEffect(() => () => { geos.top.dispose(); geos.rooms.forEach(r => r.g.dispose()); geos.ceiling?.dispose() }, [geos])
  const floorSurface = (b.materials[`floor:${f.name}`] as Surface | undefined) ?? 'parquet-oak'
  const floorColour = b.materials[`floor-colour:${f.name}`] as string | undefined
  // inside the roof the floor and the ceiling under it end at the roof's ceiling: one copy for each
  // body, cut by its planes (where bodies overlap the copies lie in each other)
  const clips = useMemo((): (Clip | undefined)[] => (inRoof ? floorRoof(b, floorIdx).map(body => solidClip(body, false, true)) : [undefined]), [b, inRoof, floorIdx])
  // the ceiling under this floor belongs to the floor below, and ends at that floor's lining when it has one
  const ceilingClips = useMemo((): (Clip | undefined)[] => (inRoof && floorIdx > 0 && b.floors[floorIdx - 1].lining ? floorRoof(b, floorIdx - 1).map(body => solidClip(body, false, true)) : clips), [b, inRoof, floorIdx, clips])
  return (
    <group>
      {clips.map((clip, i) => (
        <group key={clip?.key ?? i}>
          <mesh geometry={geos.top} material={mat(floorSurface, floorColour, clip)} receiveShadow userData={{ kind: 'floor', floor: f.name }} />
          {geos.rooms.map(r => <mesh key={r.name} geometry={r.g} material={mat(r.surface, r.colour, clip)} receiveShadow userData={{ kind: 'floor', floor: f.name, room: r.name }} />)}
        </group>
      ))}
      {/* the down-facing ceiling is what keeps the sun out of the lower floor: a single-sided plane
          casts with its back faces, which face the sky */}
      {geos.ceiling && ceilingClips.map((clip, i) => <mesh key={`c${clip?.key ?? i}`} geometry={geos.ceiling!} material={mat('ceiling', undefined, clip)} castShadow receiveShadow userData={CEILING} />)}
    </group>
  )
}

// ---------- ceiling lamps ----------
// Ceiling lamps are not drawn in any plan, so these are an illustration: downlights c/c about 1.2 m
// in kitchens, bathrooms and toilets, one ceiling lamp in every other room.
export interface Lamp { at: P2; y: number; floorIdx: number; kind: 'spot' | 'plafond'; room: string }

export function ceilingLamps(b: Building): Lamp[] {
  // under the old roof only the flat collar ceiling takes a lamp; under the slopes the room is too low
  let band: [number, number] | null = null
  if (b.roofKind === 'legacy') {
    const rp = roofPlanes(b), k = (b.levels.collar - (b.levels.eave - b.roof!.thickness)) / rp.tan
    band = [rp.yS + k, rp.yN - k]
  }
  const out: Lamp[] = []
  b.floors.forEach((f, fi) => {
    const sloped = underRoof(b, fi)
    const ceiling = sloped && band ? b.levels.collar : f.level + f.ceilingHeight
    // a lamp needs a flat ceiling over it
    const flatOver = (p: P2) => !sloped || (band ? p[1] > band[0] + 0.25 && p[1] < band[1] - 0.25 : ceilingAt(b, fi, p) >= f.ceilingHeight - 0.02)
    const ok = (p: P2, poly?: P2[]) =>
      (!poly || pointInPolygon(p, poly)) && flatOver(p) &&
      !b.stairs.some(st => (st.from === fi || st.to === fi) && st.well.length > 2 && pointInPolygon(p, st.well)) && pointInPolygon(p, f.outline)
    for (const r of f.rooms) {
      if (r.outdoor) continue
      const c: P2 = sloped && band ? [r.at[0], Math.min(band[1] - 0.4, Math.max(band[0] + 0.4, r.at[1]))] : r.at
      if (hasSpots(r)) {
        let pts: P2[]
        if (r.polygon) {
          const xs = r.polygon.map(p => p[0]), ys = r.polygon.map(p => p[1])
          const x0 = Math.min(...xs) + 0.45, x1 = Math.max(...xs) - 0.45, y0 = Math.min(...ys) + 0.45, y1 = Math.max(...ys) - 0.45
          const nx = Math.max(1, Math.round((x1 - x0) / 1.2) + 1), ny = Math.max(1, Math.round((y1 - y0) / 1.2) + 1)
          pts = []
          for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) pts.push([nx === 1 ? (x0 + x1) / 2 : x0 + ((x1 - x0) * i) / (nx - 1), ny === 1 ? (y0 + y1) / 2 : y0 + ((y1 - y0) * j) / (ny - 1)])
        } else {
          pts = []
          for (const dx of [-1.3, 0, 1.3]) for (const dy of [-0.6, 0.6]) pts.push([c[0] + dx, c[1] + dy])
        }
        for (const p of pts) if (ok(p, r.polygon)) out.push({ at: p, y: ceiling, floorIdx: fi, kind: 'spot', room: r.name })
      } else if (ok(c, r.polygon)) {
        out.push({ at: c, y: ceiling, floorIdx: fi, kind: 'plafond', room: r.name })
      }
    }
  })
  return out
}

export interface FacadeLamp {
  /** where its light sits, a little out from the fixture */
  light: P2
  fixture: P2
  /** out of the wall, and along it */
  n: P2
  u: P2
  y: number
}

/**
 * Facade lamps. Documents give their number at most, never their positions, so they are placed
 * here (illustration): one beside each outside door of the entry floor, and when the project says
 * how many there are, the rest spread as evenly as the walls between the windows allow.
 */
export function facadeLamps(b: Building): FacadeLamp[] {
  const f = b.floors[b.entry] ?? b.floors[0]
  const outerDoor = (o: EOpening) => (o.kind === 'dörr' || o.kind === 'pardörr') && !o.optional && f.walls.find(x => x.id === o.wallId)?.kind === 'yttervägg'
  const FACADE_LAMPS = b.facadeLamps ?? f.openings.filter(outerDoor).length
  type Spot = { w: EWall; s: number; p: P2 }
  const spots: Spot[] = []
  for (const w of f.walls) {
    if (w.kind !== 'yttervägg' || w.party) continue
    const L = wallLength(w), u = wallDir(w), ops = wallOpenings(w, f.openings)
    for (let s = 0.4; s <= L - 0.4; s += 0.25) if (!ops.some(o => s > o.s0 - 0.35 && s < o.s1 + 0.35)) spots.push({ w, s, p: add(w.a, mul(u, s)) })
  }
  const chosen: Spot[] = []
  for (const o of f.openings) {
    const w = f.walls.find(x => x.id === o.wallId)
    if (!w || w.party || !outerDoor(o) || chosen.length >= FACADE_LAMPS) continue
    // on the side of the door with more wall
    const { s } = project(w, o.at)
    const want = s + (wallLength(w) - s > s ? 1 : -1) * (o.width / 2 + 0.3)
    const near = spots.filter(c => c.w === w && Math.abs(c.s - want) < 0.5).sort((a, c) => Math.abs(a.s - want) - Math.abs(c.s - want))[0]
    if (near) chosen.push(near)
  }
  while (chosen.length < FACADE_LAMPS && spots.length > chosen.length) {
    let best: Spot | null = null, bd = -1
    for (const c of spots) {
      const d = Math.min(...chosen.map(q => Math.hypot(q.p[0] - c.p[0], q.p[1] - c.p[1])), Infinity)
      if (d > bd) { bd = d; best = c }
    }
    if (!best || bd < 1) break
    chosen.push(best)
  }
  return chosen.map(({ w, p }) => {
    const n = rightIsOutside(w, outlineOf(b, w)) ? rightNormal(w) : mul(rightNormal(w), -1)
    const fixture = add(p, mul(n, w.thickness / 2 + 0.05))
    return { light: add(fixture, mul(n, 0.3)), fixture, n, u: wallDir(w), y: f.level + 2.15 }
  })
}

function FacadeLamps({ b }: { b: Building }) {
  const on = useLightsOn()
  const [body, glow] = useMemo(() => {
    const bodies: Part[] = [], glows: Part[] = []
    const dark = solid('#1c1c1c', { metalness: 0.4, roughness: 0.5, outdoor: true })
    for (const l of facadeLamps(b)) {
      const yaw = Math.atan2(l.u[1], l.u[0]), y = l.y + 0.1
      const lens = add(l.fixture, mul(l.n, 0.045))
      bodies.push({ g: new THREE.BoxGeometry(0.1, 0.24, 0.1).rotateY(yaw).translate(l.fixture[0], y, -l.fixture[1]), m: dark })
      glows.push({ g: new THREE.BoxGeometry(0.07, 0.16, 0.012).rotateY(yaw).translate(lens[0], y - 0.02, -lens[1]), m: LAMP_OFF, cast: false })
    }
    return [bodies, glows]
  }, [b])
  const merged = useMemo(() => mergeParts(glow)[0], [glow])
  useEffect(() => () => merged?.g.dispose(), [merged])
  return (
    <group userData={{ kind: 'lampa' }}>
      <Merged parts={body} />
      {merged && <mesh geometry={merged.g} material={on ? LAMP_ON : LAMP_OFF} />}
    </group>
  )
}

const LAMP_BODY = new THREE.MeshStandardMaterial({ color: '#f2f1ee', roughness: 0.4 })
const LAMP_OFF = new THREE.MeshStandardMaterial({ color: '#f7f5ef', roughness: 0.3, emissive: '#fff1dc', emissiveIntensity: 0.05 })
// bright enough to bloom: the bloom threshold sits above anything lit by the sun
const LAMP_ON = new THREE.MeshStandardMaterial({ color: '#f7f5ef', roughness: 0.3, emissive: '#fff0dc', emissiveIntensity: 6 })

function CeilingLamps({ b, floorIdx }: { b: Building; floorIdx: number }) {
  const on = useLightsOn()
  const lamps = useMemo(() => ceilingLamps(b).filter(l => l.floorIdx === floorIdx), [b, floorIdx])
  // two meshes per floor: bodies, and diffusers whose material switches on at night
  const [body, glow] = useMemo(() => {
    const bodies: Part[] = [], glows: Part[] = []
    for (const l of lamps) {
      const x = l.at[0], y = l.y, z = -l.at[1]
      if (l.kind === 'spot') {
        bodies.push({ g: new THREE.CylinderGeometry(0.045, 0.045, 0.008, 16).translate(x, y - 0.004, z), m: LAMP_BODY, cast: false })
        glows.push({ g: new THREE.CylinderGeometry(0.03, 0.03, 0.002, 16).translate(x, y - 0.0085, z), m: LAMP_OFF, cast: false })
      } else {
        bodies.push({ g: new THREE.CylinderGeometry(0.17, 0.15, 0.04, 28).translate(x, y - 0.02, z), m: LAMP_BODY, cast: false })
        glows.push({ g: new THREE.CylinderGeometry(0.15, 0.12, 0.012, 28).translate(x, y - 0.045, z), m: LAMP_OFF, cast: false })
      }
    }
    return [bodies, glows]
  }, [lamps])
  const merged = useMemo(() => mergeParts(glow)[0], [glow])
  useEffect(() => () => merged?.g.dispose(), [merged])
  return (
    <group userData={{ kind: 'lampa' }}>
      <Merged parts={body} />
      {merged && <mesh geometry={merged.g} material={on ? LAMP_ON : LAMP_OFF} />}
    </group>
  )
}

/** The plinth: from the ground up to the entry floor, round the footprint. Over a basement its outer walls are the plinth (buildBuilding gives them its finish), so no band is drawn there. */
function Plinth({ b }: { b: Building }) {
  const level = (b.floors[b.entry] ?? b.floors[0]).level
  if (!b.plinth) return null
  const c: P2 = [(b.bbox.minX + b.bbox.maxX) / 2, (b.bbox.minY + b.bbox.maxY) / 2]
  const overBasement = (p: P2, q: P2) => {
    const m = mul(add(p, q), 0.5), l = Math.hypot(c[0] - m[0], c[1] - m[1]) || 1
    const inside = add(m, mul([(c[0] - m[0]) / l, (c[1] - m[1]) / l], 0.25))
    return b.groundHoles.some(h => pointInPolygon(inside, h))
  }
  return (
    <group>
      {b.footprint.map((p, i) => {
        const q = b.footprint[(i + 1) % b.footprint.length]
        if (overBasement(p, q)) return null
        return <Bar key={i} a={p} b={q} t={0.04} y0={b.ground - 0.05} y1={level} material={surfaceMaterial('plinth', { color: b.materials.plinth })} />
      })}
    </group>
  )
}

/** how far the walls of a well of steps down into the ground stand above the ground (m) */
const PIT_KERB = 0.15

/** how long a door takes to swing open or shut (ms) */
const DOOR_SWING_MS = 420
const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** A flight of steps outdoors: solid treads down to the ground, and a handrail on posts along the sides that have one. */
function OutdoorSteps({ b, os }: { b: Building; os: EOutdoorSteps }) {
  const geo = useMemo(() => {
    const gs = os.treads.map(t => {
      const g = new THREE.ExtrudeGeometry(new THREE.Shape(t.polygon.map(p => new THREE.Vector2(p[0], p[1]))), { depth: t.top - os.bottom + 0.05, bevelEnabled: false })
      g.rotateX(-Math.PI / 2)
      g.translate(0, os.bottom - 0.05, 0)
      return uvBoxMetres(g)
    })
    const m = gs.length > 1 ? mergeGeometries(gs, false) : gs[0]
    if (gs.length > 1) gs.forEach(g => g.dispose())
    return m
  }, [os])
  useEffect(() => () => geo?.dispose(), [geo])
  const pitMid: P2 | null = os.pit ? [os.pit.reduce((t, q) => t + q[0], 0) / os.pit.length, os.pit.reduce((t, q) => t + q[1], 0) / os.pit.length] : null
  const pitFloor = useMemo(() => (os.pit ? setUvMetres(lift(os.pit, [], () => os.bottom), 'xz') : null), [os])
  useEffect(() => () => pitFloor?.dispose(), [pitFloor])
  const deck = os.surface && DECK_SURFACES.has(os.surface) ? surfaceMaterial(os.surface as Surface, os.color ? { color: os.color } : undefined) : surfaceMaterial('concrete', os.color ? { color: os.color } : undefined)
  const rail = solid(b.materials.railing, { roughness: 0.8, outdoor: true })
  if (!geo) return null
  return (
    <group userData={{ kind: 'balcony' }}>
      <mesh geometry={geo} material={deck} castShadow receiveShadow userData={{ kind: 'balcony' }} />
      {/* steps down into the ground: the floor of their well, and a wall on every side but the house's */}
      {os.pit && (
        <group>
          <mesh geometry={pitFloor!} material={deck} receiveShadow userData={{ kind: 'balcony' }} />
          {pitSides(b, os).map(([p, q], i) => {
            const out = norm(sub(mul(add(p, q), 0.5), pitMid!)), u = norm(sub(q, p))
            // outside the well, so the wall's face is the well's side; a low kerb above the ground
            return <Bar key={`w${i}`} a={add(add(p, mul(out, 0.075)), mul(u, -0.15))} b={add(add(q, mul(out, 0.075)), mul(u, 0.15))} t={0.15} y0={os.bottom - 0.1} y1={b.ground + PIT_KERB} material={surfaceMaterial('concrete', { color: b.materials.plinth })} />
          })}
        </group>
      )}
      {os.rails.map((r, i) => {
        const run = Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1]), L = Math.hypot(run, r.za - r.zb)
        const y = (r.za + r.zb) / 2 + r.height
        return (
          <group key={i}>
            <Bar a={r.a} b={add(r.a, mul(wallDir(r), 0.05))} t={0.05} y0={r.za} y1={r.za + r.height} material={rail} />
            <Bar a={add(r.b, mul(wallDir(r), -0.05))} b={r.b} t={0.05} y0={os.bottom} y1={r.zb + r.height} material={rail} />
            <mesh position={[(r.a[0] + r.b[0]) / 2, y, -(r.a[1] + r.b[1]) / 2]} rotation={new THREE.Euler(0, Math.atan2(r.b[1] - r.a[1], r.b[0] - r.a[0]), Math.atan2(r.zb - r.za, run), 'YXZ')} material={rail} castShadow>
              <boxGeometry args={[L + 0.05, 0.045, 0.06]} />
            </mesh>
          </group>
        )
      })}
    </group>
  )
}

/** Texture coordinates in metres for an extruded solid: plan x, y on its level faces, along and up on its sides. */
function uvBoxMetres(g: THREE.BufferGeometry) {
  const ng = g.index ? g.toNonIndexed() : g
  if (ng !== g) g.dispose()
  const pos = ng.getAttribute('position'), nor = ng.getAttribute('normal')
  const uv = new Float32Array(pos.count * 2)
  for (let i = 0; i < pos.count; i++) {
    const level = Math.abs(nor.getY(i)) > 0.7
    uv[i * 2] = level ? pos.getX(i) : Math.abs(nor.getX(i)) > 0.7 ? pos.getZ(i) : pos.getX(i)
    uv[i * 2 + 1] = level ? pos.getZ(i) : pos.getY(i)
  }
  ng.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  return ng
}

// ---------- the first roof renderer (roofKind 'legacy'): one gable roof with the ridge along x ----------
/** x-intervals of the south slope: the full length minus the balcony cut and the dormers. */
function southSpans(b: Building, x0: number, x1: number) {
  const holes = [...b.roof!.southCuts, ...b.dormers.map(d => ({ x0: d.x0, x1: d.x1 }))].sort((p, q) => p.x0 - q.x0)
  const out: [number, number][] = []
  let cur = x0
  for (const h of holes) {
    if (h.x1 <= cur) continue
    if (h.x0 > cur) out.push([cur, Math.min(h.x0, x1)])
    cur = Math.max(cur, h.x1)
  }
  if (cur < x1) out.push([cur, x1])
  return out.filter(([a, c]) => c - a > 0.01)
}

function Roof({ b, opacity }: { b: Building; opacity: number }) {
  const roof = b.roof!
  const rp = useMemo(() => roofPlanes(b), [b])
  const geos = useMemo(() => {
    const { minX, maxX } = b.bbox
    const go = roof.gableOverhang, eo = roof.eaveOverhang
    const x0 = minX - go, x1 = maxX + go
    const tv = roof.thickness
    // the sloped ceiling meets the flat soffit this far in from each eave line
    const k = (roof.soffit - (b.levels.eave - tv)) / rp.tan
    const flat = () => roof.soffit
    const mk = (poly: P2[], holes: P2[][], h: (x: number, y: number) => number) => { const g = lift(poly, holes, h); setUvMetres(g, 'xz'); return g }
    const rect = (xa: number, xb: number, ya: number, yb: number): P2[] => [[xa, ya], [xb, ya], [xb, yb], [xa, yb]]
    const spans = southSpans(b, x0, x1)
    const roofWindows = b.skylights
    const winH = 1.2 * Math.cos(rad(roof.pitch_deg))
    const northHoles = roofWindows.map(o => rect(o.at[0] - o.width / 2, o.at[0] + o.width / 2, o.at[1] - winH / 2, o.at[1] + winH / 2))
    return {
      top: [
        ...spans.map(([a, c]) => mk(rect(a, c, rp.yS - eo, rp.ridgeY), [], rp.outer)),
        mk(rect(x0, x1, rp.ridgeY, rp.yN + eo), northHoles, rp.outer),
      ],
      under: [
        ...spans.flatMap(([a, c]) => [mk(rect(a, c, rp.yS - eo, rp.yS + k), [], flat), mk(rect(a, c, rp.yS + k, rp.ridgeY), [], rp.under)]),
        mk(rect(x0, x1, rp.yN - k, rp.yN + eo), [], flat),
        mk(rect(x0, x1, rp.ridgeY, rp.yN - k), northHoles, rp.under),
      ],
      spans, roofWindows, x0, x1, eo,
    }
  }, [b, rp])
  useEffect(() => () => [...geos.top, ...geos.under].forEach(g => g.dispose()), [geos])
  const felt = useRoofFelt(b, opacity)
  // undersides are only seen from inside or from below, so they render from below only
  const ceiling = useMemo(() => {
    const m = surfaceMaterial('ceiling').clone()
    m.side = THREE.BackSide
    m.transparent = opacity < 1
    m.opacity = opacity
    return m
  }, [opacity])
  const collarMat = useMemo(() => { const m = surfaceMaterial('ceiling').clone(); m.side = THREE.DoubleSide; return m }, [])
  useEffect(() => () => ceiling.dispose(), [ceiling])
  useEffect(() => () => collarMat.dispose(), [collarMat])
  const black = solid('#141414', { roughness: 0.6, outdoor: true })
  const eaveTop = b.levels.eave - geos.eo * rp.tan
  const ridgeH = rp.outer(0, rp.ridgeY)
  // flat collar ceiling between the slopes; it continues into the dormers and stops at the balcony
  const ceilY0 = rp.yS + (b.levels.collar - (b.levels.eave - roof.thickness)) / rp.tan
  const ceilY1 = rp.yN - (b.levels.collar - (b.levels.eave - roof.thickness)) / rp.tan
  const collar: [number, number, number, number][] = []
  if (ceilY1 > ceilY0) {
    // the collar ceiling stops where a balcony is cut into the roof
    const cutBalcony = b.platforms.find(p => p.floorLevel > b.floors[topFloor(b)].level - 0.5 && roof.southCuts.some(c => p.polygon.some(q => q[0] > c.x0 && q[0] < c.x1 + 1e-6)))
    const balY = cutBalcony ? Math.max(...cutBalcony.polygon.map(p => p[1])) : ceilY0
    for (const c of roof.southCuts) collar.push([Math.max(c.x0, b.bbox.minX), c.x1, Math.max(ceilY0, balY), ceilY1])
    const xStart = Math.max(b.bbox.minX, ...roof.southCuts.map(c => c.x1))
    collar.push([xStart, b.bbox.maxX, ceilY0, ceilY1])
    for (const d of b.dormers) collar.push([d.x0, d.x1, d.faceY + 0.17, ceilY0])
  }
  const slopeLen = Math.hypot(rp.ridgeY - (rp.yS - geos.eo), ridgeH - eaveTop)
  const barge = (x: number, south: boolean) => {
    const yA = south ? rp.yS - geos.eo : rp.yN + geos.eo
    return (
      <mesh key={`${x}-${south}`} material={black} castShadow position={[x, (eaveTop + ridgeH) / 2 - 0.08, -(yA + rp.ridgeY) / 2]} rotation={[(south ? 1 : -1) * Math.atan2(ridgeH - eaveTop, Math.abs(rp.ridgeY - yA)), 0, 0]}>
        <boxGeometry args={[0.03, 0.17, slopeLen]} />
      </mesh>
    )
  }
  return (
    <group userData={{ kind: 'roof' }}>
      {geos.top.map((g, i) => <mesh key={`t${i}`} geometry={g} material={felt} castShadow receiveShadow userData={{ kind: 'roof' }} />)}
      {geos.under.map((g, i) => <mesh key={`u${i}`} geometry={g} material={ceiling} receiveShadow userData={CEILING} />)}
      {collar.map(([xa, xb, ya, yb], i) => (
        <mesh key={`c${i}`} position={[(xa + xb) / 2, b.levels.collar, -(ya + yb) / 2]} rotation={[Math.PI / 2, 0, 0]} material={collarMat} userData={CEILING}>
          <planeGeometry args={[xb - xa, yb - ya]} />
        </mesh>
      ))}
      {/* fascia along the eaves (soffit 2.90 to edge top 3.146), the ridge cap, the barge boards, and the exposed ridge edge over the balcony */}
      {geos.spans.map(([a, c]) => <Bar key={`fs${a}`} a={[a, rp.yS - geos.eo]} b={[c, rp.yS - geos.eo]} t={0.03} y0={roof.soffit} y1={eaveTop} material={black} />)}
      <Bar a={[geos.x0, rp.yN + geos.eo]} b={[geos.x1, rp.yN + geos.eo]} t={0.03} y0={roof.soffit} y1={eaveTop} material={black} />
      <Bar a={[geos.x0, rp.ridgeY]} b={[geos.x1, rp.ridgeY]} t={0.16} y0={ridgeH - 0.02} y1={ridgeH + 0.05} material={black} />
      {roof.southCuts.map(c => <Bar key={`rc${c.x0}`} a={[Math.max(c.x0, geos.x0), rp.ridgeY - 0.01]} b={[c.x1, rp.ridgeY - 0.01]} t={0.03} y0={ridgeH - 0.246} y1={ridgeH} material={black} />)}
      {barge(geos.x0, false)}
      {barge(geos.x1, false)}
      {barge(geos.x1, true)}
      {geos.spans.length > 0 && geos.spans[0][0] > geos.x0 + 0.05 && barge(geos.spans[0][0], true)}
      {geos.roofWindows.map(o => (
        <group key={o.id} userData={{ kind: 'opening', id: o.id, floor: o.floor }}>
          <mesh position={[o.at[0], rp.outer(0, o.at[1]) + 0.03, -o.at[1]]} rotation={[-Math.PI / 2 - rad(roof.pitch_deg), 0, 0]} material={surfaceMaterial('glass')}>
            <planeGeometry args={[o.width, 1.2]} />
          </mesh>
          <mesh position={[o.at[0], rp.outer(0, o.at[1]) + 0.02, -o.at[1]]} rotation={[-Math.PI / 2 - rad(roof.pitch_deg), 0, 0]} material={black}>
            <boxGeometry args={[o.width + 0.1, 1.3, 0.03]} />
          </mesh>
        </group>
      ))}
      {b.dormers.map((d, i) => <DormerRoof key={i} b={b} d={d} felt={felt} ceiling={ceiling} />)}
    </group>
  )
}

function DormerRoof({ b, d, felt, ceiling }: { b: Building; d: Building['dormers'][number]; felt: THREE.Material; ceiling: THREE.Material }) {
  const roof = b.roof!
  const m = dormerMeet(b, d)
  const tanD = Math.tan(rad(d.pitch_deg))
  const ov = roof.eaveOverhang
  const geos = useMemo(() => {
    const tv = roof.thickness
    const outer = (_x: number, y: number) => d.eave + (y - d.faceY) * tanD
    // flat soffit at the dormer wall top, then the sloped ceiling
    const k = Math.max(0.01, (d.wallTop - (d.eave - tv)) / tanD)
    const rect = (ya: number, yb: number): P2[] => [[d.x0 - 0.02, ya], [d.x1 + 0.02, ya], [d.x1 + 0.02, yb], [d.x0 - 0.02, yb]]
    const top = lift(rect(d.faceY - ov, m.y), [], outer)
    setUvMetres(top, 'xz')
    const soffit = lift(rect(d.faceY - ov, d.faceY + k), [], () => d.wallTop)
    const under = lift(rect(d.faceY + k, m.y), [], (_x, y) => outer(_x, y) - tv)
    // cheeks in the planes x = x0 and x = x1, between the main roof and the dormer roof; they reach
    // down through the main roof's thickness so its cut end at the dormer is closed
    const tan = Math.tan(rad(roof.pitch_deg))
    // their top edge stays 30 mm under the dormer roof, behind the barge board, so the cheek's top
    // face and the roof never share a plane (a light facade colour would flicker through)
    const cheek = (x: number, inward: 1 | -1) => {
      const sh = new THREE.Shape([
        new THREE.Vector2(d.faceY, b.levels.eave + (d.faceY - b.bbox.minY) * tan - tv),
        new THREE.Vector2(d.faceY, d.eave - 0.03),
        new THREE.Vector2(m.y, m.h - 0.03),
        new THREE.Vector2(m.y, m.h - tv),
      ])
      const g = new THREE.ExtrudeGeometry(sh, { depth: 0.12, bevelEnabled: false })
      const pos = g.attributes.position
      for (let i = 0; i < pos.count; i++) {
        const py = pos.getX(i), h = pos.getY(i), dz = pos.getZ(i)
        pos.setXYZ(i, x + inward * dz, h, -py)
      }
      g.computeVertexNormals()
      setUvMetres(g, 'zy')
      return g
    }
    // painted inside faces of the cheeks, just inside the dormer: from the main roof's underside up
    // to the dormer's soffit and ceiling, so neither roof's thickness shows as a slot or pokes through
    const inner = (x: number) => {
      const g = new THREE.ShapeGeometry(new THREE.Shape([
        new THREE.Vector2(d.faceY, b.levels.eave + (d.faceY - b.bbox.minY) * tan - tv),
        new THREE.Vector2(d.faceY, d.wallTop),
        new THREE.Vector2(d.faceY + k, d.wallTop),
        new THREE.Vector2(m.y, m.h - tv),
      ]))
      const pos = g.attributes.position
      for (let i = 0; i < pos.count; i++) pos.setXYZ(i, x, pos.getY(i), -pos.getX(i))
      g.computeVertexNormals()
      return g
    }
    // the cheeks stand 5 mm proud of the dormer's side walls, which end in the same plane
    return { top, soffit, under, c0: cheek(d.x0 - 0.005, 1), c1: cheek(d.x1 + 0.005, -1), i0: inner(d.x0 + 0.125), i1: inner(d.x1 - 0.125) }
  }, [b, d, m.y, m.h, tanD, ov])
  useEffect(() => () => Object.values(geos).forEach(g => g.dispose()), [geos])
  // the two cheeks are mirror images, so one of them winds inside out: draw both sides
  const panel = useMemo(() => {
    const m = surfaceMaterial('facade-panel', { color: b.materials.facade }).clone()
    m.side = THREE.DoubleSide
    return markOutdoor(m)
  }, [b.materials.facade])
  useEffect(() => () => panel.dispose(), [panel])
  const black = solid('#141414', { roughness: 0.6, outdoor: true })
  const hFront = d.eave - ov * tanD
  const sideLen = Math.hypot(m.y - (d.faceY - ov), m.h - hFront)
  const ang = Math.atan2(m.h - hFront, m.y - (d.faceY - ov))
  return (
    <group userData={{ kind: 'roof' }}>
      <mesh geometry={geos.top} material={felt} castShadow userData={{ kind: 'roof' }} />
      <mesh geometry={geos.soffit} material={ceiling} userData={{ kind: 'roof' }} />
      <mesh geometry={geos.under} material={ceiling} userData={CEILING} />
      <mesh geometry={geos.c0} material={panel} castShadow userData={{ kind: 'roof' }} />
      <mesh geometry={geos.c1} material={panel} castShadow userData={{ kind: 'roof' }} />
      <mesh geometry={geos.i0} material={CHEEK_INSIDE} userData={{ kind: 'roof' }} />
      <mesh geometry={geos.i1} material={CHEEK_INSIDE} userData={{ kind: 'roof' }} />
      <Bar a={[d.x0 - 0.02, d.faceY - ov]} b={[d.x1 + 0.02, d.faceY - ov]} t={0.03} y0={d.wallTop} y1={hFront} material={black} />
      {[d.x0 - 0.03, d.x1 + 0.03].map(x => (
        <mesh key={x} material={black} castShadow position={[x, (hFront + m.h) / 2 - 0.1, -((d.faceY - ov) + m.y) / 2]} rotation={[ang, 0, 0]}>
          <boxGeometry args={[0.03, 0.21, sideLen]} />
        </mesh>
      ))}
    </group>
  )
}

/** Roof felt that also casts shadows from its single-sided slopes. */
function useRoofFelt(b: Building, opacity: number) {
  const felt = useMemo(() => {
    const m = surfaceMaterial('roof-felt', { color: b.materials.roof, ...(opacity < 1 ? { opacity } : {}) }).clone()
    m.shadowSide = THREE.DoubleSide
    return markOutdoor(m)
  }, [b.materials.roof, opacity])
  useEffect(() => () => felt.dispose(), [felt])
  return felt
}

/** A round pipe between two points. */
function Pipe({ a, b, r, material }: { a: THREE.Vector3; b: THREE.Vector3; r: number; material: THREE.Material }) {
  const d = b.clone().sub(a)
  const len = d.length()
  const q = useMemo(() => new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()), [d.x, d.y, d.z]) // eslint-disable-line react-hooks/exhaustive-deps
  if (len < 0.005) return null
  return (
    <mesh position={a.clone().add(b).multiplyScalar(0.5)} quaternion={q} material={material} castShadow>
      <cylinderGeometry args={[r, r, len, 14]} />
    </mesh>
  )
}

/**
 * Half-round gutters and downpipes where the project puts them. Each downpipe leaves its gutter
 * through a swan neck to the wall and ends in a short outlet above the ground.
 */
function DataGutters({ b }: { b: Building }) {
  const g = b.gutters
  // anodised aluminium reflects the sky; a darker base and some roughness keep it from glowing white
  const alu = solid(new THREE.Color(b.materials.gutters).multiplyScalar(0.62).getStyle(), { metalness: 0.3, roughness: 0.55, outdoor: true })
  const trough = useMemo(() => { const m = alu.clone(); m.side = THREE.DoubleSide; return markOutdoor(m) }, [alu])
  useEffect(() => () => trough.dispose(), [trough])
  if (!g?.runs.length) return null
  // downpipes painted in a colour of their own are drawn in it as it is (paint, not bare metal)
  const pipe = g.downpipeColor ? solid(g.downpipeColor, { metalness: 0.1, roughness: 0.6, outdoor: true }) : alu
  const r = 0.0625
  const centre: P2 = [(b.bbox.minX + b.bbox.maxX) / 2, (b.bbox.minY + b.bbox.maxY) / 2]
  const pr = (g.diameter ?? 0.075) / 2
  // each run with its direction and the side that faces away from the house
  const runs = g.runs.map(run => {
    const L = Math.hypot(run.to[0] - run.from[0], run.to[1] - run.from[1]) || 1
    const u: P2 = [(run.to[0] - run.from[0]) / L, (run.to[1] - run.from[1]) / L]
    const mid: P2 = [(run.from[0] + run.to[0]) / 2, (run.from[1] + run.to[1]) / 2]
    let n: P2 = [u[1], -u[0]]
    if (n[0] * (mid[0] - centre[0]) + n[1] * (mid[1] - centre[1]) < 0) n = [-n[0], -n[1]]
    return { run, L, u, n, mid }
  })
  const gutterAt = (p: P2) => runs.find(({ run, L, u, n }) => {
    const d: P2 = [p[0] - run.from[0], p[1] - run.from[1]]
    const along = d[0] * u[0] + d[1] * u[1]
    return Math.abs(d[0] * n[0] + d[1] * n[1]) < 0.6 && along >= -0.05 && along <= L + 0.05
  })
  return (
    <group userData={{ kind: 'roof' }}>
      {runs.map(({ run, L, u, n, mid }, i) => {
        const c = add(mid, mul(n, r + 0.012)), bead = add(mid, mul(n, 2 * r + 0.012))
        const h = run.height - r - 0.02
        return (
          <group key={i}>
            <group position={[c[0], h, -c[1]]} rotation={[0, Math.atan2(u[1], u[0]), 0]}>
              <mesh rotation={[0, 0, Math.PI / 2]} material={trough} castShadow>
                <cylinderGeometry args={[r, r, L, 20, 1, true, Math.PI, Math.PI]} />
              </mesh>
            </group>
            {/* rolled front bead */}
            <group position={[bead[0], h, -bead[1]]} rotation={[0, Math.atan2(u[1], u[0]), 0]}>
              <mesh rotation={[0, 0, Math.PI / 2]} material={alu}>
                <cylinderGeometry args={[0.008, 0.008, L, 8]} />
              </mesh>
            </group>
          </group>
        )
      })}
      {g.downpipes.map((d, i) => {
        const at = gutterAt(d.at)
        // out of the wall: as its gutter, else away from the middle of the house along the nearer axis
        const dx = d.at[0] - centre[0], dy = d.at[1] - centre[1]
        const n: P2 = at?.n ?? (Math.abs(dy) * (b.bbox.maxX - b.bbox.minX) >= Math.abs(dx) * (b.bbox.maxY - b.bbox.minY) ? [0, Math.sign(dy) || 1] : [Math.sign(dx) || 1, 0])
        const reach = at ? (at.run.from[0] - d.at[0]) * n[0] + (at.run.from[1] - d.at[1]) * n[1] + r + 0.012 : 0
        const gp = add(d.at, mul(n, reach))
        const top = (at?.run.height ?? d.top) - r - 0.03
        const wall = new THREE.Vector3(d.at[0], b.ground, -d.at[1])
        const atG = new THREE.Vector3(gp[0], top, -gp[1])
        const neck0 = atG.clone().setY(top - 0.12)
        const neck1 = wall.clone().setY(top - 0.12 - Math.abs(reach) * 0.9)
        const foot = wall.clone().setY(b.ground + 0.25)
        const sp = add(d.at, mul(n, 0.22))
        const spout = new THREE.Vector3(sp[0], b.ground + 0.1, -sp[1])
        return (
          <group key={`p${i}`}>
            <Pipe a={atG} b={neck0} r={pr} material={pipe} />
            <Pipe a={neck0} b={neck1} r={pr} material={pipe} />
            <Pipe a={neck1} b={foot} r={pr} material={pipe} />
            <Pipe a={foot} b={spout} r={pr} material={pipe} />
          </group>
        )
      })}
    </group>
  )
}

// ---------- chimneys, balconies and terraces, columns ----------
/** A masonry chimney stack; its texture is in metres, so bricks keep their size. */
function Stack({ c }: { c: Building['chimneys'][number] }) {
  const h = c.top - c.bottom
  const geo = useMemo(() => uvMetresBox(c.size[0], h, c.size[1]), [c.size[0], c.size[1], h]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => geo.dispose(), [geo])
  const m = c.surface === 'brick' ? surfaceMaterial('brick', c.color ? { color: c.color } : undefined) : solid(c.color ?? '#77726b', { roughness: 0.9, outdoor: true })
  return <mesh geometry={geo} position={[c.at[0], (c.bottom + c.top) / 2, -c.at[1]]} material={m} castShadow />
}

function Chimneys({ b }: { b: Building }) {
  return (
    <>
      {b.chimneys.map((c, i) => (c.round ? (
        // a round steel flue
        <mesh key={i} position={[c.at[0], (c.bottom + c.top) / 2, -c.at[1]]} material={solid('#2a2a2a', { metalness: 0.6, roughness: 0.4, outdoor: true })} castShadow>
          <cylinderGeometry args={[c.size[0] / 2, c.size[0] / 2, c.top - c.bottom, 20]} />
        </mesh>
      ) : (
        // a masonry stack with a cap: grey render, or the project's own colour and surface (red brick)
        <group key={i}>
          <Stack c={c} />
          <mesh position={[c.at[0], c.top + 0.03, -c.at[1]]} material={solid('#2a2a2a', { roughness: 0.6, outdoor: true })} castShadow>
            <boxGeometry args={[c.size[0] + 0.08, 0.06, c.size[1] + 0.08]} />
          </mesh>
        </group>
      )))}
    </>
  )
}

/** The floor a platform belongs to, and the outdoor room drawn on it, when the plan has one. */
function platformPlace(b: Building, pl: EPlatform) {
  const fi = floorAt(b, pl.floorLevel)
  const c: P2 = [pl.polygon.reduce((t, p) => t + p[0], 0) / pl.polygon.length, pl.polygon.reduce((t, p) => t + p[1], 0) / pl.polygon.length]
  const room = roomAt(b, c, fi)
  return { fi, room: room?.outdoor ? room : null }
}

/** Walking surfaces a platform's deck may name. */
const DECK_SURFACES = new Set<string>(['deck-wood', 'tile-floor', 'paving', 'concrete'])

/** A balcony, terrace or porch: its deck, the slab under it and its railing. */
function Platform({ b, pl }: { b: Building; pl: EPlatform }) {
  const geo = useMemo(() => {
    const g = lift(pl.polygon, [], () => pl.floorLevel)
    setUvMetres(g, 'xz')
    return g
  }, [pl])
  useEffect(() => () => geo.dispose(), [geo])
  const slab = useMemo(() => {
    // the structure under the deck, 20 mm below its surface
    const h = Math.max(0.02, pl.slabThickness - 0.02)
    const shape = new THREE.Shape(pl.polygon.map(p => new THREE.Vector2(p[0], p[1])))
    const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false })
    // the shape's plane is plan x, y; stand it up so that depth runs down from the deck
    g.rotateX(-Math.PI / 2)
    g.translate(0, pl.floorLevel - 0.02 - h, 0)
    return g
  }, [pl])
  useEffect(() => () => slab.dispose(), [slab])
  const bars = pl.railingStyle === 'bars'
  const slats = useMemo(() => {
    if (pl.railingStyle !== 'slats' && !bars) return [] as THREE.Matrix4[]
    const mats: THREE.Matrix4[] = []
    for (const [p, q] of pl.railingEdges) {
      const L = Math.hypot(q[0] - p[0], q[1] - p[1])
      const n = Math.max(1, Math.floor(L / (bars ? 0.12 : 0.1)))
      for (let k = 0; k <= n; k++) {
        const t = k / n
        mats.push(new THREE.Matrix4().makeTranslation(p[0] + (q[0] - p[0]) * t, pl.floorLevel + pl.railingHeight / 2, -(p[1] + (q[1] - p[1]) * t)))
      }
    }
    return mats
  }, [pl])
  const inst = useRef<THREE.InstancedMesh>(null)
  useLayoutEffect(() => {
    if (!inst.current) return
    slats.forEach((m, i) => inst.current!.setMatrixAt(i, m))
    inst.current.instanceMatrix.needsUpdate = true
  }, [slats])
  const place = useMemo(() => platformPlace(b, pl), [b, pl])
  const rail = solid(b.materials.railing, { roughness: 0.8, outdoor: true })
  const deck = pl.deck?.surface && DECK_SURFACES.has(pl.deck.surface)
    ? surfaceMaterial(pl.deck.surface as Surface, pl.deck.color ? { color: pl.deck.color } : undefined)
    : pl.kind === 'porch' ? surfaceMaterial('concrete') : surfaceMaterial('deck-wood')
  const top = pl.floorLevel + pl.railingHeight
  return (
    <group userData={{ kind: 'balcony' }}>
      <mesh geometry={geo} material={deck} receiveShadow castShadow userData={place.room ? { kind: 'floor', floor: b.floors[place.fi].name, room: place.room.name } : { kind: 'balcony' }} />
      <mesh geometry={slab} material={solid(pl.slabColor ?? '#202020', { outdoor: true })} castShadow />
      {slats.length > 0 && (
        <instancedMesh ref={inst} args={[undefined, undefined, slats.length]} material={rail} castShadow>
          {bars ? <boxGeometry args={[0.016, pl.railingHeight, 0.016]} /> : <boxGeometry args={[0.045, pl.railingHeight, 0.045]} />}
        </instancedMesh>
      )}
      {bars && pl.railingEdges.map(([p, q], i) => <Bar key={`r${i}`} a={p} b={q} t={0.03} y0={pl.floorLevel + 0.08} y1={pl.floorLevel + 0.11} material={rail} />)}
      {pl.railingStyle === 'glass' && pl.railingEdges.map(([p, q], i) => <Bar key={`g${i}`} a={p} b={q} t={0.012} y0={pl.floorLevel + 0.06} y1={top} material={surfaceMaterial('glass')} />)}
      {pl.railingStyle && pl.railingEdges.map(([p, q], i) => <Bar key={i} a={p} b={q} t={pl.railingStyle === 'glass' ? 0.04 : 0.07} y0={top} y1={top + 0.045} material={rail} />)}
    </group>
  )
}

function Columns({ b, floorIdx, cut = null }: { b: Building; floorIdx: number; cut?: FloorCut }) {
  const f = b.floors[floorIdx]
  const m = surfaceMaterial(facadeSurfaceOf(b), { color: b.materials.facade })
  // a column inside the house (a chimney breast, a pilaster) is painted like the walls; on a floor
  // inside the roof it ends at the roof's ceiling like them (a chimney breast under the ridge)
  const roofCut = b.roofKind === 'bodies' && underRoof(b, floorIdx)
  const paintOf = (at: P2) => mat('wall-paint', undefined, roofCut ? bodyClip(b, { a: at, b: at }, false, floorIdx) : undefined)
  return (
    <group>
      {f.columns.map((c, i) => {
        // the house build's cutaway: a column in front of the room is cut with the walls, and capped like them
        const top = cut?.columns?.has(i) ? Math.min(c.top, f.level + cut.height) : c.top
        return (
          <group key={i}>
            <mesh position={[c.at[0], (c.bottom + top) / 2, -c.at[1]]} material={pointInPolygon(c.at, f.outline) ? paintOf(c.at) : m} castShadow>
              {c.round ? <cylinderGeometry args={[c.size[0] / 2, c.size[0] / 2, top - c.bottom, 20]} /> : <boxGeometry args={[c.size[0], top - c.bottom, c.size[1]]} />}
            </mesh>
            {top < c.top && (
              <mesh position={[c.at[0], top + 0.005, -c.at[1]]} material={solid(CUT_CAP, { roughness: 0.9, emissive: CUT_CAP_GLOW })} raycast={() => null}>
                {c.round ? <cylinderGeometry args={[c.size[0] / 2 + 0.002, c.size[0] / 2 + 0.002, 0.01, 20]} /> : <boxGeometry args={[c.size[0] + 0.004, 0.01, c.size[1] + 0.004]} />}
              </mesh>
            )}
          </group>
        )
      })}
    </group>
  )
}

/**
 * The ceiling of the top floor where the first roof renderer does not make it: a flat ceiling at
 * the floor's ceiling height, cut by the roof where the roof comes lower, and for a home without a
 * roof also the slab over it.
 */
function TopCeiling({ b }: { b: Building }) {
  const fi = topFloor(b), f = b.floors[fi]
  const y = f.level + f.ceilingHeight
  const geos = useMemo(() => {
    const hole = b.stairs.filter(st => st.from === fi && st.to > fi).map(st => st.well)
    const under = flipDown(setUvMetres(lift(f.outline, hole, () => y), 'xz'))
    const over = b.roofKind === 'none' ? setUvMetres(lift(f.outline, hole, () => y + TOP_SLAB), 'xz') : null
    return { under, over }
  }, [b, f, fi, y])
  useEffect(() => () => { geos.under.dispose(); geos.over?.dispose() }, [geos])
  // one ceiling per roof body, each cut by its own planes; where bodies overlap the higher one shows
  const clips = useMemo(() => (b.roofKind === 'bodies' ? b.roofBodies.map(body => solidClip(body, false, b.roofBodies.length > 1)) : [undefined]), [b])
  const edge = solid('#b9b6ae', { roughness: 0.9, outdoor: true })
  return (
    <group userData={{ kind: 'roof' }}>
      {clips.map((clip, i) => <mesh key={clip?.key ?? i} geometry={geos.under} material={mat('ceiling', undefined, clip)} castShadow receiveShadow userData={CEILING} />)}
      {geos.over && (
        <>
          <mesh geometry={geos.over} material={edge} castShadow receiveShadow userData={{ kind: 'roof' }} />
          {f.outline.map((p, i) => <Bar key={i} a={p} b={f.outline[(i + 1) % f.outline.length]} t={0.02} y0={y} y1={y + TOP_SLAB} material={edge} userData={{ kind: 'roof' }} />)}
        </>
      )}
    </group>
  )
}

// ---------- the whole house ----------
/**
 * How a floor (or the roof) goes away: 'slide' up and north, out of the frame of the plan views,
 * which look at the house from the south; 'rise' straight up (the house build, whose camera turns
 * round the rooms from every side and would see a north slide come towards it). A rising floor is
 * not faded: see-through copies of its materials would each compile a shader program of their own
 * the moment it lifts, a hitch on an iPad every time she changes floor.
 */
export type LiftMode = 'slide' | 'rise'

/**
 * Shows or hides its children by sliding them away. A part that is shown again slides back in. The
 * children stay mounted while they move and are unmounted once they are gone, as before.
 */
export function Lift({ show, children, mode = 'slide' }: { show: boolean; children: ReactNode; mode?: LiftMode }) {
  const ref = useRef<THREE.Group | null>(null)
  const [mounted, setMounted] = useState(show)
  // 1 where it belongs, 0 gone; by the clock, so a slow device takes as long as a fast one
  const st = useRef({ t: show ? 1 : 0, from: show ? 1 : 0, at: 0 })
  useEffect(() => {
    if (show) setMounted(true)
    st.current.from = st.current.t
    st.current.at = performance.now()
  }, [show])
  useFrame(() => {
    const g = ref.current
    const s = st.current
    const want = show ? 1 : 0
    if (!g || s.t === want) return
    const k = reducedMotion() ? 1 : Math.min(1, (performance.now() - s.at) / (LIFT_MS * Math.max(0.2, Math.abs(want - s.from))))
    s.t = s.from + (want - s.from) * k
    place(g, s.t, mode)
    shadowCasters.version++
    if (!show && s.t === 0) setMounted(false)
  })
  if (!mounted) return null
  return <group ref={el => { ref.current = el; if (el) place(el, st.current.t, mode) }}>{children}</group>
}
const LIFT_MS = 480
function place(g: THREE.Group, t: number, mode: LiftMode = 'slide') {
  // ease in and out; away is 3 m up and (sliding) 16 m north
  const e = t * t * (3 - 2 * t)
  g.position.set(0, (1 - e) * 3, mode === 'rise' ? 0 : -(1 - e) * 16)
  g.visible = t > 0.001
}

/** An empty triangle: drawing it costs nothing, but it keeps its material's programs compiled. */
const WARM_GEOMETRY = (() => {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0], 2))
  return g
})()
/** How often the warm-up looks whether the lights have changed (ms), and how long it steps out of the shadow pass. */
const WARM_CHECK_MS = 500, WARM_GAP_MS = 300
/**
 * The house build: the wall materials of a floor as the cut will clip them, each on an empty
 * triangle, drawn from the start and in the shadow pass. The shadow map is only redrawn when
 * something moves, so the clipped walls' shadow programs were otherwise compiled on the first visit
 * to a room, a freeze of seconds on a tablet.
 *
 * A shadow program is made for the lights there are when it is compiled: the first shadow pass ran
 * before the lamps and the sky had come, so its programs were made again on the first tap
 * ("Öppna huset"). Whenever the set of lights changes, the triangles step out of the scene for a
 * moment and come back: the shadow map sees its casters change, is drawn again, and compiles the
 * programs for the lights as they are now, while she still reads the welcome.
 */
function CutWarmup({ b, floorIdx, height }: { b: Building; floorIdx: number; height: number }) {
  const group = useRef<THREE.Group>(null)
  const warm = useRef({ sig: '', next: 0, hideUntil: 0 })
  useFrame(({ scene }) => {
    const g = group.current
    if (!g) return
    const w = warm.current, now = performance.now()
    if (now >= w.next) {
      w.next = now + WARM_CHECK_MS
      let sig = ''
      scene.traverseVisible(o => { if ((o as THREE.Light).isLight) sig += `${o.type}${o.castShadow ? '+' : ''};` })
      if (sig !== w.sig) { w.sig = sig; w.hideUntil = now + WARM_GAP_MS }
    }
    g.visible = now >= w.hideUntil
  })
  const f = b.floors[floorIdx]
  const clipOf = useRoofClip(b, floorIdx)
  const mats = useMemo(() => {
    const out = new Map<string, THREE.Material>()
    const cut = cutClip(f.level + height)
    for (const w of f.walls) {
      const clip = bothClips(clipOf(w), cut)
      const ms = w.kind === 'yttervägg' ? [mat(facadeSurfaceOf(b, w), facadeColourOf(b, w), clip), mat('wall-paint', undefined, clip)] : [mat('wall-paint', undefined, clip)]
      // the door frames and leaves in a cut wall: plain materials cut the same way (their shadow
      // programs are the same whatever their colour)
      if (clip) ms.push(clipped(solid(TRIM_WHITE), clip) as THREE.MeshStandardMaterial)
      for (const m of ms) out.set(m.uuid, m)
    }
    return [...out.values()]
  }, [b, f, clipOf, height])
  return <group ref={group}>{mats.map(m => <mesh key={m.uuid} geometry={WARM_GEOMETRY} material={m} castShadow receiveShadow frustumCulled={false} raycast={() => null} userData={{ noDigest: true }} />)}</group>
}

export function House({ b, visibleFloors, showRoof, roofOpacity, doors, doorPoses, selectedId, cutaway = null, liftMode = 'slide', warmCut }: {
  b: Building
  /** indices of the floors that are drawn; the lowest floor always is */
  visibleFloors: number[]
  showRoof: boolean
  roofOpacity: number
  doors: Record<string, boolean>
  /** how the doors opened while walking stand: side and angle (building.ts doorPose) */
  doorPoses?: Record<string, DoorPose>
  selectedId: string | null
  /** the house build: the walls of one floor cut to knee height (engine/cutaway) */
  cutaway?: Cutaway | null
  liftMode?: LiftMode
  /** the house build: the height the walls are cut at, whose programs are kept ready (CutWarmup) */
  warmCut?: number
}) {
  const top = topFloor(b)
  const shown = (i: number) => i === 0 || visibleFloors.includes(i)
  // one object per floor and cutaway, so the floors that are not cut keep their props
  const cuts = useMemo(() => b.floors.map((_, i): FloorCut => (cutaway && cutaway.floor === i ? { height: cutaway.height, cut: cutaway.cut, columns: cutaway.columns } : null)), [cutaway, b.floors])
  const cutOf = (i: number): FloorCut => cuts[i] ?? null
  // the lowest floor is always there; the floors above it and the roof slide away for the plan views
  return (
    <group>
      <Plinth b={b} />
      {b.floors.map((f, i) => {
        const parts = (
          <>
            <Floors b={b} floorIdx={i} />
            <WallMeshes b={b} floorIdx={i} selectedId={selectedId} cut={cutOf(i)} />
            <Skirting b={b} floorIdx={i} />
            <WetTiles b={b} floorIdx={i} cut={cutOf(i)} />
            <Openings b={b} floorIdx={i} doors={doors} poses={doorPoses} selectedId={selectedId} cut={cutOf(i)} />
            <Columns b={b} floorIdx={i} cut={cutOf(i)} />
            {warmCut != null && <CutWarmup b={b} floorIdx={i} height={warmCut} />}
          </>
        )
        return i === 0
          ? <group key={f.id}>{parts}</group>
          : <Lift key={f.id} show={shown(i)} mode={liftMode}>{parts}</Lift>
      })}
      {/* lamps only where their ceiling is drawn (not floating over a plan view): under the floor above, or under the roof */}
      {b.floors.map((f, i) => <Lift key={`lamps-${f.id}`} show={i === top ? showRoof && shown(i) : shown(i + 1)} mode={liftMode}><CeilingLamps b={b} floorIdx={i} /></Lift>)}
      {/* the lamps by the doors belong to the entry floor: over a basement they go away with it */}
      {b.entry === 0 ? <FacadeLamps b={b} /> : <Lift show={shown(b.entry)} mode={liftMode}><FacadeLamps b={b} /></Lift>}
      {b.platforms.map(pl => <Lift key={pl.id} show={shown(floorAt(b, pl.floorLevel))} mode={liftMode}><Platform b={b} pl={pl} /></Lift>)}
      {b.steps.map(os => <Lift key={os.id} show={shown(floorAt(b, os.top))} mode={liftMode}><OutdoorSteps b={b} os={os} /></Lift>)}
      <Lift show={showRoof} mode={liftMode}>
        {b.roofKind === 'legacy' && <Roof b={b} opacity={roofOpacity} />}
        {b.roofKind === 'bodies' && <RoofBodies b={b} opacity={roofOpacity} />}
        {b.roofKind !== 'legacy' && <TopCeiling b={b} />}
        <Chimneys b={b} />
        <DataGutters b={b} />
      </Lift>
    </group>
  )
}

export { wallLength, rad }
