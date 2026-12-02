// Direct manipulation in the 3D view. In the overview and plan views a press on a selected item
// drags it over its floor (snapping to the grid and to walls, Shift for free), a selected wall slides
// sideways and a selected door or window slides along its wall. In first person a picked-up item
// follows the crosshair. While moving, guides show the footprint (red when it cuts into something)
// and the free distance to the walls. Every move ends in one edit() of the active variant, so one
// drag is one undo step; the drawing data is never changed.
import { useEffect, useRef, useSyncExternalStore, type MutableRefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Line } from '@react-three/drei'
import * as THREE from 'three'
import { add, dot, itemFloor, mul, pointInPolygon, project, sub, wallDir, wallLength, wallOpenings, type Building, type FixtureItem, type P2, type VariantState } from './building'
import { edit } from './store'
import { firstHit, type Hit } from './Walk'
import { Tag } from './Annotations'
import { clearances, footprint, overlapWhat, rayToFaces, rayToWalls, snapPose, wallFaces, type Face, type OverlapRules, type Pose } from './placement'
import { fitsIn, limitPose } from './dragLimit'
import { moveDisc } from './MoveDisc'

const v3 = (p: P2, h = 0) => new THREE.Vector3(p[0], h, -p[1])
const rad = (d: number) => (d * Math.PI) / 180
const mmLabel = (m: number) => `${Math.round(m * 1000).toLocaleString('sv-SE')} mm`

// ---------- guides shared with the overlay ----------
export interface Guide { outline: P2[] | null; h: number; bad: boolean; lines: { from: P2; to: P2; label: string }[]; note?: { at: P2; text: string } }

let guide: Guide | null = null
const subs = new Set<() => void>()
export function setGuide(g: Guide | null) { guide = g; subs.forEach(f => f()) }
const useGuide = () => useSyncExternalStore(cb => { subs.add(cb); return () => { subs.delete(cb) } }, () => guide)
/** Whether something is being moved (its guides are shown). */
export const useGuideActive = () => useGuide() != null

/** Footprint, clearances and a short note while something is being moved. */
export function Guides() {
  const g = useGuide()
  if (!g) return null
  // red where it may not stand, green where it may
  const col = g.bad ? '#e5322d' : '#1f9d55'
  return (
    <group>
      {g.outline && <Line points={[...g.outline, g.outline[0]].map(p => v3(p, g.h))} color={col} lineWidth={3} depthTest={false} renderOrder={30} />}
      {g.lines.map((l, i) => {
        const d = sub(l.to, l.from), L = Math.hypot(d[0], d[1]) || 1
        const n: P2 = [(-d[1] / L) * 0.06, (d[0] / L) * 0.06]
        return (
          <group key={i}>
            <Line points={[v3(l.from, g.h), v3(l.to, g.h)]} color="#ff8a00" lineWidth={1.6} dashed dashSize={0.07} gapSize={0.05} depthTest={false} renderOrder={30} />
            <Line points={[v3(add(l.to, n), g.h), v3(sub(l.to, n), g.h)]} color="#ff8a00" lineWidth={1.6} depthTest={false} renderOrder={30} />
            {L > 0.04 && l.label && <Tag at={mul(add(l.from, l.to), 0.5)} h={g.h} tone="dim">{l.label}</Tag>}
          </group>
        )
      })}
      {g.note && <Tag at={g.note.at} h={g.h + 0.4} tone={g.bad ? 'tape' : 'okay'}>{g.note.text}</Tag>}
    </group>
  )
}

// ---------- red tint for an item that cuts into something ----------
const redCache = new WeakMap<THREE.Material, THREE.Material>()
const original = new WeakMap<THREE.Mesh, THREE.Material | THREE.Material[]>()
const RED = new THREE.Color('#e5322d')

/** The red copy of a material, kept for the next drag and disposed with the material itself. */
function red(m: THREE.Material) {
  let r = redCache.get(m)
  if (!r) {
    const copy = m.clone()
    const s = copy as THREE.MeshStandardMaterial
    if (s.isMeshStandardMaterial) {
      s.color = s.color.clone().lerp(RED, 0.45)
      s.emissive = RED.clone()
      s.emissiveIntensity = 0.45
      s.emissiveMap = null
    }
    // the shared materials are disposed when they fall out of use (colours tried in a variant)
    m.addEventListener('dispose', () => { copy.dispose(); redCache.delete(m) })
    redCache.set(m, copy)
    r = copy
  }
  return r
}

export function tint(obj: THREE.Object3D, on: boolean) {
  // the hover glow swaps materials too: it goes first, so the red copy is made from the real material
  if (on) hoverGlow(null)
  obj.traverse(o => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    if (on) {
      if (!original.has(m)) {
        const first = Array.isArray(m.material) ? m.material[0] : m.material
        if (!(first as THREE.MeshStandardMaterial | undefined)?.isMeshStandardMaterial) return
        original.set(m, m.material)
      }
      const src = original.get(m)!
      m.material = Array.isArray(src) ? src.map(red) : red(src)
    } else if (original.has(m)) {
      m.material = original.get(m)!
      original.delete(m)
    }
  })
}

// ---------- a soft glow on what the pointer is over ----------
const glowCache = new WeakMap<THREE.Material, THREE.Material>()
const glowOrig = new WeakMap<THREE.Mesh, THREE.Material | THREE.Material[]>()
const GLOW = new THREE.Color('#ffb347')
let glowing: THREE.Object3D | null = null

function glowOf(m: THREE.Material) {
  let r = glowCache.get(m)
  if (!r) {
    const copy = m.clone()
    const s = copy as THREE.MeshStandardMaterial
    if (s.isMeshStandardMaterial) {
      s.emissive = GLOW.clone()
      s.emissiveIntensity = 0.28
      s.emissiveMap = null
    }
    m.addEventListener('dispose', () => { copy.dispose(); glowCache.delete(m) })
    glowCache.set(m, copy)
    r = copy
  }
  return r
}

/** Lights up one object (an item or a garden thing) under the pointer; null puts it back. */
export function hoverGlow(obj: THREE.Object3D | null) {
  if (obj === glowing) return
  if (glowing) {
    glowing.traverse(o => {
      const m = o as THREE.Mesh
      if (!m.isMesh || !glowOrig.has(m)) return
      const orig = glowOrig.get(m)!
      glowOrig.delete(m)
      // React may have given the mesh a new material meanwhile (it was selected): keep that one
      const first = Array.isArray(m.material) ? m.material[0] : m.material
      const was = Array.isArray(orig) ? orig[0] : orig
      if (first && was && glowCache.get(was) === first) m.material = orig
    })
  }
  glowing = obj
  if (!obj) return
  obj.traverse(o => {
    const m = o as THREE.Mesh
    if (!m.isMesh || original.has(m)) return
    const first = Array.isArray(m.material) ? m.material[0] : m.material
    if (!(first as THREE.MeshStandardMaterial | undefined)?.isMeshStandardMaterial) return
    glowOrig.set(m, m.material)
    m.material = Array.isArray(m.material) ? m.material.map(glowOf) : glowOf(m.material)
  })
}

/**
 * Guide for an item at a pose: footprint and the distance to the nearest wall on each side.
 * `hit`: what it cuts into (red, with the reason); `wall`: it has snapped to a wall.
 */
function itemGuide(b: Building, it: FixtureItem, pose: Pose, faces: Face[], hit: string | null, wall = false): Guide {
  const level = b.floors[itemFloor(b, it)].level
  return {
    outline: footprint(it, pose),
    h: level + 0.03,
    bad: hit != null,
    // while it collides, the note says what matters and the distances would only crowd it
    lines: clearances(b, it, pose, faces).filter(c => c.d < 6).map(c => ({ from: c.from, to: c.to, label: hit ? '' : mmLabel(c.d) })),
    note: hit ? { at: pose.at, text: `Krockar med ${hit}` } : wall ? { at: pose.at, text: 'Fäst mot väggen' } : undefined,
  }
}

/**
 * What a click means: the wall over a door or window (its top or the lintel) stands for that
 * opening, since a plan view sees little more than the tops of the walls.
 */
export function resolveHit(b: Building, h: Hit): Record<string, unknown> {
  const d = h.data
  if (d.kind !== 'wall') return d
  const f = b.floors.find(x => x.walls.some(w => w.id === d.id))
  const w = f?.walls.find(x => x.id === d.id)
  if (!f || !w) return d
  const { s } = project(w, [h.point.x, -h.point.z])
  const o = wallOpenings(w, f.openings).find(x => s >= x.s0 - 0.02 && s <= x.s1 + 0.02 && h.point.y > f.level + x.o.head - 0.01)?.o
  return o ? { kind: 'opening', id: o.id, floor: f.name } : d
}

/**
 * The item under a pointer ray on a floor, as seen from above: the one whose footprint holds the
 * point where the ray crosses its mid-height; furniture before fixed fittings, then the highest.
 * In a perspective plan view the wall tops lean over what stands next to a wall, so a ray can hit
 * a wall first although the user aims at the sofa beside it.
 */
export function itemUnder(b: Building, ray: THREE.Ray, scene: THREE.Object3D, floorIdx: number, pickable?: (it: FixtureItem) => boolean, /** a small piece is hit this wide at least (m): the house build's 0.5 m for a lamp or a vase */ minHit = 0): FixtureItem | null {
  const f = b.floors[floorIdx]
  if (!f) return null
  // only what is drawn: hidden furniture and other floors' items are not in the fixtures groups
  // (one per floor, the upper one slides away for the plan views)
  const shown = new Set<string>()
  scene.traverse(o => { if (o.name === 'fixtures') for (const c of o.children) shown.add(c.name) })
  let best: { it: FixtureItem; rank: number } | null = null
  for (const it of b.items) {
    if (it.floor !== f.name || !shown.has(it.id) || (pickable && !pickable(it))) continue
    const e = Number(it.elevation) || 0
    scratchPlane.constant = -(f.level + e + it.height / 2)
    if (!ray.intersectPlane(scratchPlane, scratchHit)) continue
    const pose = { at: it.at, rot: Number(it.rotation_deg) || 0 }
    const area = minHit > 0 ? footprint({ size: [Math.max(it.size[0] + 0.04, minHit), Math.max(it.size[1] + 0.04, minHit)] }, pose) : footprint(it, pose, 0.02)
    if (!pointInPolygon([scratchHit.x, -scratchHit.z], area)) continue
    // with a wider hit area: what stands on top first (the lamp before the table it stands on), then
    // a hit in a piece's own footprint before one only in a small piece's wider area round it
    const rank = minHit > 0
      ? (it.furniture ? 100 : 0) + e * 200 + (pointInPolygon([scratchHit.x, -scratchHit.z], footprint(it, pose, 0.02)) ? 50 : 0) + it.height
      : (it.furniture ? 100 : 0) + e + it.height
    if (!best || rank > best.rank) best = { it, rank }
  }
  return best?.it ?? null
}

const scratchPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
const scratchHit = new THREE.Vector3()

// ---------- dragging in the overview and plan views ----------
type Session =
  | { kind: 'item'; id: string; it: FixtureItem; level: number; offset: P2; baseRot: number; turned: boolean; pose: Pose; start: P2; moved: boolean; obj: THREE.Object3D | null; orig: { pos: THREE.Vector3; rot: number } | null; faces: Face[]; bad: boolean; what: string | null; pointerId: number
      /** grabbed beside the piece (its margin, the move disc), over this other piece: a tap there selects that piece */
      beside?: string | null; pushSince?: number | null; pushTold?: boolean
      /** whether the piece stood inside `limitTo` when the drag began (then it never leaves it) */
      fitStart?: boolean }
  | { kind: 'wall'; id: string; a: P2; b: P2; n: P2; level: number; p0: P2; off: number; start: P2; moved: boolean; faces: Face[]; pointerId: number; hit: Hit }
  | { kind: 'opening'; id: string; wa: P2; u: P2; L: number; width: number; level: number; grab: number; s: number; s0: number; start: P2; moved: boolean; others: [number, number][]; pointerId: number; hit: Hit }

export interface DragProps {
  b: Building
  /** an edit tool is on and the view is the overview or a plan */
  enabled: boolean
  /** Möblera: a mouse press on a piece of furniture grabs it at once; otherwise only the selected thing moves */
  furnish: boolean
  /** Ändra huset: selected walls and openings can be dragged too */
  house: boolean
  /** the floor of a plan view (null in the overview): there the stair is passed over, and in
   *  Möblera furniture next to a wall can be grabbed where the wall's top leans over it */
  planFloor: number | null
  sel: { kind: string; id?: string } | null
  onSelect: (s: { kind: string; id: string; floor?: string }) => void
  /** whether a press may grab this item; undefined: any (the house build leaves other rooms' pieces alone) */
  canGrab?: (id: string) => boolean
  /** show a provisional variant state while a wall or opening is dragged (null when done) */
  onPreview: (fn: ((s: VariantState) => void) | null) => void
  /** a press on the selected wall or opening that did not move it: a click there (e.g. on its other side) */
  onTap: (h: Hit) => void
  /** a drop where the item overlaps something (it is kept); `what` names it, e.g. 'en vägg', 'matbord' */
  onCollide?: (what: string) => void
  /** an item to pulse once, briefly (a new one, so it is seen); a new id, or null and the id again, pulses again */
  pulseId?: string | null
  /** the house build: the dragged piece's footprint stays inside this outline (its room), sliding along the walls */
  limitTo?: P2[] | null
  /** pushed past the outline for 0.6 s */
  onPushOut?: () => void
  /** how far round the selected piece a press still grabs it (m); the move disc counts too. Default 0.03 */
  grabMargin?: number
  /** a mouse press on an unselected piece selects it and does not drag it, as a finger does */
  mouseNeedsSelect?: boolean
  /** a press on any piece grabs it at once, a finger too (?grab=1, to try with her) */
  grabOnDrag?: boolean
  /** while a piece is dragged: whether it stands free, and what it stands in when not; told when that changes */
  onFit?: (free: boolean, what?: string) => void
  /** false: an overlapping piece is not tinted red (the house build shows an amber footprint instead) */
  tintBad?: boolean
  /** the house build's own rules for what a dragged piece stands in (an arch open underneath, the columns) */
  overlapRules?: OverlapRules
  /** a drag that started on a piece that is not selected (it turned the room instead), told when the finger lifts */
  onDragOther?: (id: string) => void
}

/** In a plan view the stair's top treads stand above the walls around it and would take every press. */
export const skipInPlan = (data: Record<string, unknown>) => data.kind === 'stair'

/** The current drag, so keys can rotate an item while it is being dragged. */
const active: { rotate: ((deg: number) => void) | null; cancel: (() => void) | null } = { rotate: null, cancel: null }
export const dragActive = () => !!active.cancel
export const rotateDragged = (deg: number) => { active.rotate?.(deg) }
export const cancelDrag = () => { active.cancel?.() }

export function DragController(props: DragProps) {
  const { gl, camera, scene } = useThree()
  const controls = useThree(s => s.controls) as unknown as { enabled: boolean } | null
  const cb = useRef(props)
  cb.current = props
  const ctl = useRef(controls)
  ctl.current = controls

  useEffect(() => {
    const el = gl.domElement
    const host = el.parentElement ?? el
    const ray = new THREE.Raycaster()
    let s: Session | null = null
    // the click the browser sends after a press this controller took is not a selection
    let suppressUntil = 0
    let timer: ReturnType<typeof setTimeout> | null = null
    let pending: ((st: VariantState) => void) | null = null
    let lastShift = false

    const ndc = (x: number, y: number) => {
      const r = el.getBoundingClientRect()
      return new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1)
    }
    const onPlane = (x: number, y: number, h: number): P2 | null => {
      ray.setFromCamera(ndc(x, y), camera)
      const p = new THREE.Vector3()
      return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -h), p) ? [p.x, -p.z] : null
    }
    const preview = (fn: (st: VariantState) => void) => {
      pending = fn
      if (timer) return
      timer = setTimeout(() => { timer = null; if (pending) cb.current.onPreview(pending) }, 60)
    }

    let fitWas: string | null | undefined
    let pushTimer: ReturnType<typeof setTimeout> | null = null
    const placeItem = (S: Extract<Session, { kind: 'item' }>, at: P2, free: boolean) => {
      const b = cb.current.b
      const raw: Pose = { at, rot: S.baseRot }
      const snapped = free ? null : snapPose(b, S.it, raw, S.faces, S.turned)
      let pose = snapped ? snapped.pose : raw
      const poly = cb.current.limitTo
      if (poly && poly.length > 2) {
        // inside her room: stopped at the wall, sliding along it; from the last good place
        const size = S.it.size
        const lim = limitPose(poly, size, pose.rot, pose.at, fitsIn(poly, size, S.pose.at, pose.rot) ? S.pose.at : fitsIn(poly, size, S.pose.at, S.pose.rot) ? S.pose.at : pose.at)
        const limRaw = lim.pushed > 0 && pose !== raw ? limitPose(poly, size, raw.rot, raw.at, S.pose.at) : null
        // a snap that would take it through the wall gives way to the finger's own place, kept inside
        pose = limRaw && limRaw.pushed < lim.pushed ? { at: limRaw.at, rot: raw.rot } : { at: lim.at, rot: pose.rot }
        let pushed = Math.min(lim.pushed, limRaw?.pushed ?? Infinity)
        // a piece that stood inside its room never leaves it: when the snap's turn (or the finger's)
        // has no way in from the last good place (a piece turned a little, snapped square to a
        // wall), it keeps the last good turn and stops at the wall
        S.fitStart ??= fitsIn(poly, size, S.pose.at, S.pose.rot)
        if (S.fitStart && !fitsIn(poly, size, pose.at, pose.rot)) {
          const keep = limitPose(poly, size, S.pose.rot, raw.at, S.pose.at)
          pose = fitsIn(poly, size, keep.at, S.pose.rot) ? { at: keep.at, rot: S.pose.rot } : S.pose
          pushed = Math.hypot(raw.at[0] - pose.at[0], raw.at[1] - pose.at[1])
        }
        if (pushed > 0.2) {
          if (S.pushSince == null) {
            S.pushSince = performance.now()
            if (pushTimer) clearTimeout(pushTimer)
            pushTimer = setTimeout(() => { pushTimer = null; if (s === S && S.pushSince != null && !S.pushTold) { S.pushTold = true; cb.current.onPushOut?.() } }, 600)
          }
        } else {
          S.pushSince = null
          if (pushTimer) { clearTimeout(pushTimer); pushTimer = null }
        }
      }
      S.pose = pose
      if (S.obj) {
        S.obj.position.x = pose.at[0]
        S.obj.position.z = -pose.at[1]
        S.obj.rotation.y = rad(pose.rot)
      }
      const hit = overlapWhat(b, S.it, pose, cb.current.overlapRules)
      S.bad = hit != null
      S.what = hit
      if (S.obj && cb.current.tintBad !== false) tint(S.obj, S.bad)
      setGuide(itemGuide(b, S.it, pose, S.faces, hit, !!snapped?.wallId))
      if (hit !== fitWas) { fitWas = hit; cb.current.onFit?.(hit == null, hit ?? undefined) }
    }

    const wallGuide = (S: Extract<Session, { kind: 'wall' }>) => {
      const a = add(S.a, mul(S.n, S.off)), bb = add(S.b, mul(S.n, S.off))
      const mid = mul(add(a, bb), 0.5)
      const lines: Guide['lines'] = []
      for (const sg of [1, -1]) {
        const dir = mul(S.n, sg)
        const t = rayToFaces(add(mid, mul(dir, 0.0)), dir, S.faces, 12)
        if (t != null && t > 0.02) lines.push({ from: mid, to: add(mid, mul(dir, t)), label: mmLabel(t) })
      }
      setGuide({ outline: null, h: S.level + 0.05, bad: false, lines, note: { at: mid, text: S.off === 0 ? 'Dra för att flytta väggen' : `Flyttad ${Math.abs(Math.round(S.off * 1000)).toLocaleString('sv-SE')} mm` } })
    }

    const openingGuide = (S: Extract<Session, { kind: 'opening' }>) => {
      const lo = S.s - S.width / 2, hi = S.s + S.width / 2
      // the nearest wall end or other opening on each side
      let left = 0, right = S.L
      for (const [a, c] of S.others) { if (c <= lo + 1e-6) left = Math.max(left, c); if (a >= hi - 1e-6) right = Math.min(right, a) }
      const at = (t: number) => add(S.wa, mul(S.u, t))
      const lines: Guide['lines'] = []
      if (lo - left > 0.005) lines.push({ from: at(lo), to: at(left), label: mmLabel(lo - left) })
      if (right - hi > 0.005) lines.push({ from: at(hi), to: at(right), label: mmLabel(right - hi) })
      setGuide({ outline: null, h: S.level + 0.05, bad: false, lines, note: { at: at(S.s), text: S.s === S.s0 ? 'Dra längs väggen' : `Flyttad ${Math.abs(Math.round((S.s - S.s0) * 1000)).toLocaleString('sv-SE')} mm` } })
    }

    const finish = (commit: boolean) => {
      const S = s
      if (!S) return
      s = null
      active.rotate = null
      active.cancel = null
      try { el.releasePointerCapture(S.pointerId) } catch { /* already released */ }
      if (ctl.current) ctl.current.enabled = true
      if (timer) { clearTimeout(timer); timer = null }
      pending = null
      if (pushTimer) { clearTimeout(pushTimer); pushTimer = null }
      if (S.kind === 'item' && fitWas !== undefined) { fitWas = undefined; cb.current.onFit?.(true) }
      if (S.kind === 'item') {
        if (S.obj) tint(S.obj, false)
        const changed = S.moved && (Math.abs(S.pose.at[0] - S.it.at[0]) > 1e-4 || Math.abs(S.pose.at[1] - S.it.at[1]) > 1e-4 || Math.abs(S.pose.rot - (Number(S.it.rotation_deg) || 0)) > 1e-3)
        if (commit && changed) {
          // a drop where it overlaps something is kept all the same: play is never blocked, the
          // page only says so (onCollide)
          const { at, rot } = S.pose
          edit(st => { st.items[S.id] = { ...(st.items[S.id] ?? {}), at, rotation_deg: rot } })
          if (S.what) cb.current.onCollide?.(S.what)
        } else if (S.obj && S.orig) {
          S.obj.position.copy(S.orig.pos)
          S.obj.rotation.y = S.orig.rot
        }
      } else if (S.kind === 'wall') {
        cb.current.onPreview(null)
        if (commit && S.off !== 0) {
          const a = add(S.a, mul(S.n, S.off)), bb = add(S.b, mul(S.n, S.off))
          edit(st => { st.walls[S.id] = { ...(st.walls[S.id] ?? {}), a, b: bb } })
        }
      } else {
        cb.current.onPreview(null)
        if (commit && S.s !== S.s0) {
          const at = add(S.wa, mul(S.u, S.s))
          edit(st => { st.openings[S.id] = { ...(st.openings[S.id] ?? {}), at } })
        }
      }
      // the press never reached the scene's own click handling: a tap on a wall or opening is
      // passed on as a click (its other side picks the other room), the browser's click is dropped
      // a press beside the selected piece that did not move it, over another piece: that piece's own
      // tap goes through (she selects the chair beside the table)
      suppressUntil = S.kind === 'item' && !S.moved && S.beside ? 0 : performance.now() + 350
      if (commit && !S.moved && S.kind !== 'item') cb.current.onTap(S.hit)
      setGuide(null)
    }

    const down = (e: PointerEvent) => {
      const P = cb.current
      if (!P.enabled || e.button !== 0 || s) return
      const b = P.b
      ray.setFromCamera(ndc(e.clientX, e.clientY), camera)
      const hit = firstHit(ray, scene, 400, P.planFloor != null ? skipInPlan : undefined)
      let d = hit ? resolveHit(b, hit) : null
      let besideOf: string | null = null
      const margin = P.grabMargin ?? 0.03
      // with a margin (the house build) a press round the selected piece grabs it before what is under the finger
      if (d?.kind !== 'item' || (margin > 0.03 && P.sel?.kind === 'item' && d.id !== P.sel.id)) {
        // a press inside the selected item's footprint grabs it even where a wall top hides it;
        // in Möblera, so does a press on any furniture a wall top leans over
        const mine = P.sel?.kind === 'item' && P.sel.id && scene.getObjectByName(P.sel.id) ? b.items.find(x => x.id === P.sel?.id) : undefined
        const lvl = mine ? b.floors[itemFloor(b, mine)].level : 0
        const under = mine && onPlane(e.clientX, e.clientY, lvl + (Number(mine.elevation) || 0) + mine.height / 2)
        const onFloor = mine && margin > 0.03 ? onPlane(e.clientX, e.clientY, lvl) : null
        // the disc lies where MoveDisc drew it: on the floor, or on the top a small piece stands on
        const onDiscPlane = mine && margin > 0.03 && moveDisc.id === mine.id && moveDisc.y != null ? onPlane(e.clientX, e.clientY, moveDisc.y) : onFloor
        const pose = mine ? { at: mine.at, rot: Number(mine.rotation_deg) || 0 } : null
        const inside = (p: P2 | null) => !!p && !!mine && !!pose && pointInPolygon(p, footprint(mine, pose, margin))
        const onDisc = !!onDiscPlane && !!mine && moveDisc.id === mine.id && !!moveDisc.at && Math.hypot(onDiscPlane[0] - moveDisc.at[0], onDiscPlane[1] - moveDisc.at[1]) <= moveDisc.r
        if (mine && (inside(under || null) || inside(onFloor) || onDisc)) {
          if (d?.kind === 'item' && typeof d.id === 'string') besideOf = d.id
          d = { kind: 'item', id: mine.id }
        } else if (d?.kind !== 'item' && P.furnish && P.planFloor != null) {
          const beside = itemUnder(b, ray.ray, scene, P.planFloor, P.canGrab ? (it => P.canGrab!(it.id)) : undefined)
          if (beside) d = { kind: 'item', id: beside.id }
        }
      }
      const id = typeof d?.id === 'string' ? d.id : null
      if (!d || !id) return
      const selected = P.sel?.id === id && P.sel.kind === d.kind
      const start: P2 = [e.clientX, e.clientY]
      if (d.kind === 'item') {
        const it = b.items.find(x => x.id === id)
        // a piece she may not take from here (the house build: another room's) is left to the click
        if (P.canGrab && !P.canGrab(id)) return
        // Möblera: a mouse press on a piece of furniture grabs it at once; fixed fittings are selected
        // first (the house build: a finger and the mouse alike select first, unless grabOnDrag)
        const grabsAtOnce = P.furnish && it?.furniture && (P.grabOnDrag || (e.pointerType === 'mouse' && !P.mouseNeedsSelect))
        if (it && !selected && !grabsAtOnce && P.onDragOther && it.furniture) {
          // the finger turns the room; once it lifts after a real drag, she may be told how to move the piece instead
          const x0 = e.clientX, y0 = e.clientY, pid = e.pointerId
          const up = (u: PointerEvent) => {
            if (u.pointerId !== pid) return
            window.removeEventListener('pointerup', up, true)
            if (Math.hypot(u.clientX - x0, u.clientY - y0) > 24) cb.current.onDragOther?.(id)
          }
          window.addEventListener('pointerup', up, true)
        }
        if (!it || (!selected && !grabsAtOnce)) return
        const fi = itemFloor(b, it)
        const level = b.floors[fi].level
        const p0 = onPlane(e.clientX, e.clientY, level)
        if (!p0) return
        const obj = scene.getObjectByName(id) ?? null
        s = { kind: 'item', id, it, level, offset: sub(it.at, p0), baseRot: Number(it.rotation_deg) || 0, turned: false, pose: { at: it.at, rot: Number(it.rotation_deg) || 0 }, start, moved: false, obj, orig: obj ? { pos: obj.position.clone(), rot: obj.rotation.y } : null, faces: wallFaces(b, fi), bad: false, what: null, pointerId: e.pointerId, beside: besideOf }
        if (!selected) P.onSelect({ kind: 'item', id, floor: it.floor })
      } else if (d.kind === 'wall' && selected && P.house) {
        const f = b.floors.find(x => x.walls.some(w => w.id === id))
        const w = f?.walls.find(x => x.id === id)
        if (!f || !w || w.generated || !hit) return
        const p0 = onPlane(e.clientX, e.clientY, f.level)
        if (!p0) return
        const u = wallDir(w)
        const fi = b.floors.indexOf(f)
        s = { kind: 'wall', id, a: w.a, b: w.b, n: [u[1], -u[0]], level: f.level, p0, off: 0, start, moved: false, faces: wallFaces(b, fi).filter(x => x.wallId !== id), pointerId: e.pointerId, hit }
      } else if (d.kind === 'opening' && selected && P.house) {
        const f = b.floors.find(x => x.openings.some(o => o.id === id))
        const o = f?.openings.find(x => x.id === id)
        const w = o && f?.walls.find(x => x.id === o.wallId)
        if (!f || !o || !w || !hit) return
        const p0 = onPlane(e.clientX, e.clientY, f.level + 1)
        if (!p0) return
        const s0 = project(w, o.at).s
        const others = wallOpenings(w, f.openings).filter(x => x.o.id !== id).map(x => [x.s0, x.s1] as [number, number])
        s = { kind: 'opening', id, wa: w.a, u: wallDir(w), L: wallLength(w), width: o.width, level: f.level, grab: s0 - project(w, p0).s, s: s0, s0, start, moved: false, others, pointerId: e.pointerId, hit }
      } else return
      e.stopPropagation()
      e.preventDefault()
      try { el.setPointerCapture(e.pointerId) } catch { /* not capturable */ }
      if (ctl.current) ctl.current.enabled = false
      lastShift = e.shiftKey
      active.cancel = () => finish(false)
      active.rotate = deg => {
        const S = s
        if (!S || S.kind !== 'item') return
        // from the angle shown (a wall may have squared it), and that angle stays for the rest of
        // the drag: a wall no longer squares it
        S.baseRot = (Math.round(S.pose.rot) + deg) % 360
        S.turned = true
        S.moved = true
        placeItem(S, S.pose.at, lastShift)
      }
      if (s?.kind === 'wall') wallGuide(s)
      if (s?.kind === 'opening') openingGuide(s)
    }

    const move = (e: PointerEvent) => {
      const S = s
      if (!S || e.pointerId !== S.pointerId) return
      if (!S.moved && Math.hypot(e.clientX - S.start[0], e.clientY - S.start[1]) < 4) return
      S.moved = true
      lastShift = e.shiftKey
      if (S.kind === 'item') {
        const p = onPlane(e.clientX, e.clientY, S.level)
        if (p) placeItem(S, add(p, S.offset), e.shiftKey)
      } else if (S.kind === 'wall') {
        const p = onPlane(e.clientX, e.clientY, S.level)
        if (!p) return
        const raw = dot(sub(p, S.p0), S.n)
        const off = e.shiftKey ? Math.round(raw * 1000) / 1000 : Math.round(raw / 0.05) * 0.05
        if (off === S.off) return
        S.off = off
        const a = add(S.a, mul(S.n, off)), bb = add(S.b, mul(S.n, off)), id = S.id
        preview(st => { st.walls[id] = { ...(st.walls[id] ?? {}), a, b: bb } })
        wallGuide(S)
      } else {
        const p = onPlane(e.clientX, e.clientY, S.level + 1)
        if (!p) return
        const raw = dot(sub(p, S.wa), S.u) + S.grab
        let sNew = e.shiftKey ? Math.round(raw * 1000) / 1000 : Math.round(raw / 0.05) * 0.05
        sNew = Math.max(S.width / 2, Math.min(S.L - S.width / 2, sNew))
        if (sNew === S.s) return
        S.s = sNew
        const at = add(S.wa, mul(S.u, sNew)), id = S.id
        preview(st => { st.openings[id] = { ...(st.openings[id] ?? {}), at } })
        openingGuide(S)
      }
    }
    const up = (e: PointerEvent) => { if (s && e.pointerId === s.pointerId) finish(true) }
    const cancel = (e: PointerEvent) => { if (s && e.pointerId === s.pointerId) finish(false) }
    const click = (e: MouseEvent) => { if (performance.now() < suppressUntil) { suppressUntil = 0; e.stopPropagation() } }

    host.addEventListener('pointerdown', down, { capture: true })
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', cancel)
    host.addEventListener('click', click, { capture: true })
    return () => {
      finish(false)
      host.removeEventListener('pointerdown', down, { capture: true })
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', cancel)
      host.removeEventListener('click', click, { capture: true })
    }
  }, [gl, camera, scene])
  usePulse(props.pulseId ?? null)
  return null
}

const PULSE_MS = 700
/**
 * One short pulse of an item: its selection outline swells and settles, or, when it has none, the
 * item itself bounces a little. Only scale and position of objects already drawn change: no new
 * material, nothing to compile.
 */
function usePulse(id: string | null) {
  const scene = useThree(s => s.scene)
  const p = useRef<{ id: string; t0: number; obj: THREE.Object3D | null; centre: THREE.Vector3; outline: boolean } | null>(null)
  useEffect(() => {
    const end = () => { const q = p.current; if (q?.obj) { q.obj.scale.setScalar(1); if (q.outline) q.obj.position.set(0, 0, 0) } p.current = null }
    end()
    if (!id) return
    p.current = { id, t0: performance.now(), obj: null, centre: new THREE.Vector3(), outline: false }
    return end
  }, [id])
  useFrame(() => {
    const q = p.current
    if (!q) return
    if (!q.obj) {
      // the item may mount a frame or two after the id arrives
      const item = scene.getObjectByName(q.id)
      if (!item) { if (performance.now() - q.t0 > 1500) p.current = null; return }
      const line = item.children.find(o => (o as unknown as { isLine2?: boolean }).isLine2) as THREE.Mesh | undefined
      if (line) {
        line.geometry.computeBoundingBox()
        line.geometry.boundingBox?.getCenter(q.centre)
        q.obj = line
        q.outline = true
      } else q.obj = item
      q.t0 = performance.now()
    }
    const t = Math.min(1, (performance.now() - q.t0) / PULSE_MS)
    const k = 1 + (q.outline ? 0.12 : 0.05) * Math.sin(Math.PI * t)
    q.obj.scale.setScalar(t >= 1 ? 1 : k)
    // the outline swells round its own middle, not round the item's foot
    if (q.outline) q.obj.position.copy(q.centre).multiplyScalar(t >= 1 ? 0 : 1 - k)
    if (t >= 1) p.current = null
  })
}

// ---------- carrying in first person ----------
/** turned: the user has turned it while carrying, so walls no longer square it */
export interface CarryState { id: string; rot: number; turned: boolean; pose: Pose | null; bad: boolean }

// set while an item is carried: puts it back where it was
let restoreCarry: (() => void) | null = null

/** Puts the carried item back where it was, without an edit. */
export function restoreCarried() { restoreCarry?.() }

/** Moves the carried item to where the crosshair meets the floor, in front of the walker. */
export function Carry({ b, carry, free }: { b: Building; carry: MutableRefObject<CarryState | null>; free: MutableRefObject<boolean> }) {
  const { camera, scene } = useThree()
  const ray = useRef(new THREE.Raycaster())
  const last = useRef(0)
  // scratch objects, so a frame allocates nothing; the last raw pose, so an unchanged aim is not snapped again
  const tmp = useRef({ hit: new THREE.Vector3(), fwd: new THREE.Vector3(), centre: new THREE.Vector2(0, 0), plane: new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), raw: null as Pose | null, free: false })
  const objRef = useRef<{ id: string; obj: THREE.Object3D | null; faces: Face[]; orig: { pos: THREE.Vector3; rot: number } | null } | null>(null)
  useEffect(() => () => {
    const o = objRef.current
    if (o?.obj) tint(o.obj, false)
    restoreCarry = null
    setGuide(null)
  }, [])
  useFrame(() => {
    const c = carry.current
    if (!c) {
      if (objRef.current) {
        if (objRef.current.obj) tint(objRef.current.obj, false)
        objRef.current = null
        setGuide(null)
      }
      return
    }
    const it = b.items.find(x => x.id === c.id)
    if (!it) return
    const fi = itemFloor(b, it)
    const level = b.floors[fi].level
    if (!objRef.current || objRef.current.id !== c.id) {
      const obj = scene.getObjectByName(c.id) ?? null
      const ref = { id: c.id, obj, faces: wallFaces(b, fi), orig: obj ? { pos: obj.position.clone(), rot: obj.rotation.y } : null }
      objRef.current = ref
      restoreCarry = () => { if (ref.obj && ref.orig) { tint(ref.obj, false); ref.obj.position.copy(ref.orig.pos); ref.obj.rotation.y = ref.orig.rot } }
    }
    const o = objRef.current
    const { hit, fwd, centre, plane } = tmp.current
    ray.current.setFromCamera(centre, camera)
    camera.getWorldDirection(fwd)
    const flat: P2 = [fwd.x, -fwd.z]
    const fl = Math.hypot(flat[0], flat[1]) || 1
    const me: P2 = [camera.position.x, -camera.position.z]
    let at: P2
    const reach = Math.max(0.8, Math.max(it.size[0], it.size[1]) / 2 + 0.5)
    plane.constant = -level
    if (ray.current.ray.intersectPlane(plane, hit)) {
      at = [hit.x, -hit.z]
      const dd = Math.hypot(at[0] - me[0], at[1] - me[1])
      if (dd < reach || dd > 4) at = add(me, mul([flat[0] / fl, flat[1] / fl], Math.min(4, Math.max(reach, dd))))
    } else at = add(me, mul([flat[0] / fl, flat[1] / fl], Math.max(reach, 1.6)))
    // never through a wall: stop in front of the first solid wall part on the way
    const dd = Math.hypot(at[0] - me[0], at[1] - me[1])
    if (dd > 1e-3) {
      const dir: P2 = [(at[0] - me[0]) / dd, (at[1] - me[1]) / dd]
      const tw = rayToWalls(b, fi, me, dir, dd + 1)
      const room = Math.max(it.size[0], it.size[1]) / 2 + 0.04
      if (tw != null && tw < dd + room) at = add(me, mul(dir, Math.max(0.3, tw - room)))
    }
    const prev = tmp.current.raw
    if (c.pose && prev && free.current === tmp.current.free && prev.rot === c.rot && Math.abs(prev.at[0] - at[0]) < 1e-4 && Math.abs(prev.at[1] - at[1]) < 1e-4) return
    const raw: Pose = { at, rot: c.rot }
    tmp.current.raw = raw
    tmp.current.free = free.current
    const pose = free.current ? raw : snapPose(b, it, raw, o.faces, c.turned).pose
    c.pose = pose
    if (o.obj) {
      o.obj.position.x = pose.at[0]
      o.obj.position.z = -pose.at[1]
      o.obj.rotation.y = rad(pose.rot)
    }
    const now = performance.now()
    if (now - last.current > 90) {
      last.current = now
      const hit = overlapWhat(b, it, pose)
      c.bad = hit != null
      if (o.obj) tint(o.obj, c.bad)
      setGuide(itemGuide(b, it, pose, o.faces, hit))
    }
  })
  return null
}

/** Puts a carried item down where it is shown, as one edit. */
export function dropCarried(b: Building, c: CarryState) {
  const it = b.items.find(x => x.id === c.id)
  if (!it || !c.pose) return
  const { at, rot } = c.pose
  if (Math.abs(at[0] - it.at[0]) < 1e-4 && Math.abs(at[1] - it.at[1]) < 1e-4 && Math.abs(rot - (Number(it.rotation_deg) || 0)) < 1e-3) return
  edit(st => { st.items[c.id] = { ...(st.items[c.id] ?? {}), at, rotation_deg: rot } })
}

// ---------- access to the camera from outside the canvas ----------
export interface CanvasApi {
  /** where a screen point (client coordinates) meets the horizontal plane at height h */
  floorPoint: (clientX: number, clientY: number, h: number) => P2 | null
  /** the camera's viewing direction in plan */
  forward: () => P2
  /** where a point of the scene (plot metres at a height) is on screen, in client coordinates */
  toScreen: (p: P2, h: number) => [number, number] | null
  /** the first selectable thing under a screen point (client coordinates), what a tap there would hit first */
  hitAt?: (clientX: number, clientY: number) => Hit | null
  /** everything a ray through a screen point meets, nearest first (raw: the caller picks, as a tap's handler does) */
  intersect?: (clientX: number, clientY: number) => THREE.Intersection[]
}

export function CanvasBridge({ api }: { api: MutableRefObject<CanvasApi | null> }) {
  const { gl, camera, scene } = useThree()
  useEffect(() => {
    const ray = new THREE.Raycaster()
    api.current = {
      floorPoint: (x, y, h) => {
        const r = gl.domElement.getBoundingClientRect()
        ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), camera)
        const p = new THREE.Vector3()
        return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -h), p) ? [p.x, -p.z] : null
      },
      forward: () => {
        const f = new THREE.Vector3()
        camera.getWorldDirection(f)
        // looking straight down, the screen's up is the camera's up
        if (Math.hypot(f.x, f.z) < 0.2) f.copy(camera.up).applyQuaternion(camera.quaternion)
        return [f.x, -f.z]
      },
      toScreen: (p, h) => {
        const v = new THREE.Vector3(p[0], h, -p[1]).project(camera)
        if (v.z > 1) return null
        const r = gl.domElement.getBoundingClientRect()
        return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height]
      },
      hitAt: (x, y) => {
        const r = gl.domElement.getBoundingClientRect()
        ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), camera)
        return firstHit(ray, scene, 400)
      },
      intersect: (x, y) => {
        const r = gl.domElement.getBoundingClientRect()
        ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), camera)
        ray.far = 400
        return ray.intersectObjects(scene.children, true)
      },
    }
    return () => { api.current = null }
  }, [gl, camera, scene, api])
  return null
}

// ---------- what the mouse is over ----------
/**
 * Follows the mouse in the overview and plan views (a few times a second, never while a button is
 * held or something is dragged) and reports the thing under it. `glow` says which things light up
 * (items in Möblera, garden things in Trädgård); their object is found by its name, the item id.
 */
export function HoverTracker({ enabled, glow, onHover, skip }: { enabled: boolean; glow: (data: Record<string, unknown>) => boolean; onHover: (h: Hit | null) => void; skip?: (data: Record<string, unknown>) => boolean }) {
  const { gl, camera, scene } = useThree()
  const cb = useRef({ enabled, glow, onHover, skip })
  cb.current = { enabled, glow, onHover, skip }
  const st = useRef({ x: 0, y: 0, pending: false, last: 0, key: '', ray: new THREE.Raycaster(), ndc: new THREE.Vector2() })
  useEffect(() => {
    const el = gl.domElement
    const s = st.current
    const move = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      s.x = e.clientX; s.y = e.clientY
      s.pending = e.buttons === 0
    }
    const leave = () => { s.pending = false; s.key = ''; hoverGlow(null); cb.current.onHover(null) }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerleave', leave)
    return () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerleave', leave); hoverGlow(null) }
  }, [gl])
  useEffect(() => { if (!enabled) { st.current.key = ''; hoverGlow(null); onHover(null) } }, [enabled]) // eslint-disable-line react-hooks/exhaustive-deps
  useFrame(() => {
    const s = st.current
    const now = performance.now()
    if (!s.pending || !cb.current.enabled || now - s.last < 70) return
    if (dragActive() || guide) { hoverGlow(null); return }
    s.pending = false
    s.last = now
    const r = gl.domElement.getBoundingClientRect()
    s.ndc.set(((s.x - r.left) / r.width) * 2 - 1, -((s.y - r.top) / r.height) * 2 + 1)
    s.ray.setFromCamera(s.ndc, camera)
    const h = firstHit(s.ray, scene, 400, cb.current.skip)
    const d = h?.data
    // on a floor, where on it too (to the metre): an open plan's one floor holds several rooms
    const key = d ? `${String(d.kind)}|${String(d.id ?? '')}|${String(d.room ?? '')}|${String(d.floor ?? '')}${d.kind === 'floor' && h ? `|${Math.round(h.point.x)}|${Math.round(h.point.z)}` : ''}` : ''
    if (key === s.key) return
    s.key = key
    const id = typeof d?.id === 'string' ? d.id : null
    hoverGlow(d && id && cb.current.glow(d) ? scene.getObjectByName(id) ?? null : null)
    cb.current.onHover(h)
  })
  return null
}
