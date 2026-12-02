// The garden in the 3D view (Trädgård): drawing the variant's garden items, and moving them by
// hand. Box items (sheds, decks, furniture, cars) are drawn by Fixtures with the garden's models;
// fences are drawn as screens along each segment, hedges like the neighbours', and surfaces
// (uppfart, grus, gräs) flat on the ground. A press on an item drags it over the plot with the
// same guides as furniture: 5 cm grid and flush to the boundary or the house (Shift places
// freely), the distance to the boundary and the house on each side, red where it may not stand.
// Every move ends in one edit() of the active variant.
import { useEffect, useMemo, useRef, useSyncExternalStore, type MutableRefObject } from 'react'
import { useThree } from '@react-three/fiber'
import { Line } from '@react-three/drei'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Building, P2 } from './building'
import { edit } from './store'
import { Fixtures } from './Fixtures'
import { firstHit } from './Walk'
import { setGuide, tint, type Guide } from './Editing'
import { Tag } from './Annotations'
import { flat, hedgeGeometry } from './Site'
import { markOutdoor, surfaceMaterial } from './textures'
import { asFixture, centroidOf, checkItem, gardenClearances, gardenDefault, gardenFaces, movedItem, outlinesOf, platformOf, pointIn, polylineLength, snapGarden, standHeight, type GardenItem, type GardenType } from './garden'
import type { Face, Pose } from './placement'
import { limitPose } from './dragLimit'

const v3 = (p: P2, h = 0) => new THREE.Vector3(p[0], h, -p[1])
const metres = (m: number) => `${m.toFixed(2).replace('.', ',')} m`
const round3 = (v: number) => Math.round(v * 1000) / 1000

// ---------- a drawing in progress (staket, häck, uppfart, grus, gräs) ----------
export interface Draft { type: GardenType; points: P2[]; hover: P2 | null }
let draft: Draft | null = null
const draftSubs = new Set<() => void>()
export function setDraft(d: Draft | null) { draft = d; draftSubs.forEach(f => f()) }
export const getDraft = () => draft
export const useDraft = () => useSyncExternalStore(cb => { draftSubs.add(cb); return () => { draftSubs.delete(cb) } }, () => draft)

/**
 * Where a click while drawing lands: on a 10 cm grid, onto the plot boundary within 25 cm (a fence
 * along the boundary goes exactly on it), and never outside the plot.
 */
export function snapDraftPoint(b: Building, p: P2, free: boolean): P2 {
  let q: P2 = free ? [round3(p[0]), round3(p[1])] : [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]
  const nearest = (poly: P2[]) => {
    let best: { d: number; at: P2 } | null = null
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], c = poly[(i + 1) % poly.length]
      const e: P2 = [c[0] - a[0], c[1] - a[1]], L2 = e[0] * e[0] + e[1] * e[1] || 1
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * e[0] + (p[1] - a[1]) * e[1]) / L2))
      const at: P2 = [a[0] + e[0] * t, a[1] + e[1] * t]
      const d = Math.hypot(p[0] - at[0], p[1] - at[1])
      if (!best || d < best.d) best = { d, at }
    }
    return best
  }
  // onto the plot boundary or a house wall within 25 cm, and out of the house or back into the plot
  for (const [poly, inside] of [[b.plot, true], [b.footprint, false]] as [P2[], boolean][]) {
    if (poly.length < 3) continue
    const n = nearest(poly)
    if (n && (n.d < 0.25 || pointIn(q, poly) !== inside)) { q = [round3(n.at[0]), round3(n.at[1])]; break }
  }
  return q
}

/** The line or outline being drawn, with the length of each side. */
export function DraftPreview() {
  const d = useDraft()
  if (!d || (!d.points.length && !d.hover)) return null
  const pts = [...d.points, ...(d.hover ? [d.hover] : [])]
  const area = gardenDefault(d.type).shape === 'area'
  const closed = area && pts.length > 2 ? [...pts, pts[0]] : pts
  return (
    <group>
      {closed.length > 1 && <Line points={closed.map(p => v3(p, 0.08))} color="#ff8a00" lineWidth={3} depthTest={false} renderOrder={30} />}
      {d.points.map((p, i) => <mesh key={i} position={v3(p, 0.08)} renderOrder={31}><sphereGeometry args={[0.09, 12, 8]} /><meshBasicMaterial color={i === 0 ? '#e5322d' : '#ff8a00'} depthTest={false} /></mesh>)}
      {pts.slice(1).map((p, i) => {
        const a = pts[i], L = Math.hypot(p[0] - a[0], p[1] - a[1])
        return L > 0.3 ? <Tag key={`l${i}`} at={[(a[0] + p[0]) / 2, (a[1] + p[1]) / 2]} h={0.15} tone="dim">{metres(L)}</Tag> : null
      })}
    </group>
  )
}

// ---------- a drag in progress: the item shown where it is being moved ----------
interface Moving { id: string; item: GardenItem; bad: boolean }
let moving: Moving | null = null
const movingSubs = new Set<() => void>()
function setMoving(m: Moving | null) { moving = m; movingSubs.forEach(f => f()) }
const useMoving = () => useSyncExternalStore(cb => { movingSubs.add(cb); return () => { movingSubs.delete(cb) } }, () => moving)

/** The current garden drag, so keys can turn the item while it is moved. */
export const gardenDrag: { rotate: ((deg: number) => void) | null; cancel: (() => void) | null } = { rotate: null, cancel: null }

const AREA_SURFACE: Record<string, { s: 'paving' | 'gravel' | 'grass' | 'asphalt'; h: number }> = {
  uppfart: { s: 'paving', h: 0.016 }, grus: { s: 'gravel', h: 0.012 }, gräsyta: { s: 'grass', h: 0.008 },
}

/** Fence segments as screens (the plank model), so a fence and a single screen look alike. */
function fenceSegments(g: GardenItem) {
  const pts = g.points ?? []
  const out = []
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], c = pts[i], L = Math.hypot(c[0] - a[0], c[1] - a[1])
    if (L < 0.1) continue
    const rot = (Math.atan2(c[1] - a[1], c[0] - a[0]) * 180) / Math.PI
    out.push(asFixture({ ...g, id: `${g.id}#${i}`, type: 'plank', at: [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2], size: [L + 0.09, 0.08], rotation_deg: rot }, 0))
  }
  return out
}

function Hedge({ g, selected }: { g: GardenItem; selected: boolean }) {
  const geo = useMemo(() => {
    const pts = g.points ?? []
    const parts = pts.slice(1).map((p, i) => hedgeGeometry(pts[i], p, g.size[1] || 0.6, g.height, i * 17 + 3)).filter(x => x)
    const m = parts.length ? mergeGeometries(parts, false) : null
    parts.forEach(x => x.dispose())
    return m
  }, [g.points, g.size, g.height]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => geo?.dispose(), [geo])
  const mat = useMemo(() => { const m = surfaceMaterial('foliage', { color: selected ? '#6f8a3a' : '#3e5b2d' }); return markOutdoor(m) }, [selected])
  if (!geo) return null
  return <mesh geometry={geo} material={mat} castShadow receiveShadow userData={{ kind: 'garden', id: g.id }} />
}

function Surface({ g, selected }: { g: GardenItem; selected: boolean }) {
  const spec = AREA_SURFACE[g.type] ?? AREA_SURFACE.grus
  const geo = useMemo(() => (g.points && g.points.length > 2 ? flat(g.points, spec.h) : null), [g.points, spec.h])
  useEffect(() => () => geo?.dispose(), [geo])
  if (!geo) return null
  return (
    <group userData={{ kind: 'garden', id: g.id }}>
      <mesh geometry={geo} material={surfaceMaterial(spec.s)} receiveShadow />
      {selected && <Line points={[...g.points!, g.points![0]].map(p => v3(p, spec.h + 0.02))} color="#ff7a1a" lineWidth={2.5} depthTest={false} renderOrder={20} />}
    </group>
  )
}

/** Every garden item of the shown variant; the one being dragged is drawn where it is. */
export function GardenScene({ b, selectedId, hiddenAbove }: { b: Building; selectedId: string | null; /** what stands on a platform above this height is not drawn: the floors up there are lifted away (a plan view) */ hiddenAbove?: number }) {
  const mv = useMoving()
  const all = useMemo(() => (mv ? b.garden.map(g => (g.id === mv.id ? mv.item : g)) : b.garden), [b.garden, mv])
  const items = useMemo(() => (hiddenAbove == null ? all : all.filter(g => (platformOf(b, g)?.floorLevel ?? -Infinity) <= hiddenAbove)), [all, b, hiddenAbove])
  const boxes = useMemo(() => items.filter(g => gardenDefault(g.type).shape === 'box').map(g => asFixture(g, standHeight(b, g, items))), [items, b])
  const fences = useMemo(() => items.filter(g => g.type === 'staket').flatMap(fenceSegments), [items])
  const fixtures = useMemo(() => [...boxes, ...fences], [boxes, fences])
  const level = useMemo(() => () => 0, [])
  const selFence = items.find(g => g.id === selectedId && g.type === 'staket')
  return (
    <group>
      <Fixtures items={fixtures} floorLevel={level} selectedId={selectedId} name="garden" kind="garden" outdoor />
      {items.filter(g => g.type === 'häck').map(g => <Hedge key={g.id} g={g} selected={g.id === selectedId} />)}
      {items.filter(g => gardenDefault(g.type).shape === 'area').map(g => <Surface key={g.id} g={g} selected={g.id === selectedId} />)}
      {selFence?.points && <Line points={selFence.points.map(p => v3(p, selFence.height + 0.05))} color="#ff7a1a" lineWidth={2.5} depthTest={false} renderOrder={20} />}
    </group>
  )
}

/** The garden item id an object in the scene belongs to (fence segments carry `id#n`). */
export const gardenIdOf = (id: unknown) => (typeof id === 'string' ? id.split('#')[0] : null)

/** The garden item under a ground point: the smallest whose outline holds it, surfaces last. */
export function gardenAt(b: Building, p: P2): GardenItem | null {
  let best: { g: GardenItem; rank: number } | null = null
  for (const g of b.garden) {
    const outs = g.type === 'häck' || g.type === 'staket' ? outlinesOf({ ...g, size: [g.size[0], Math.max(0.5, g.size[1])] }) : outlinesOf(g)
    if (!outs.some(o => pointIn(p, o))) continue
    const d = gardenDefault(g.type)
    const area = outs.reduce((a, o) => a + Math.abs(o.reduce((s, q, i) => s + q[0] * o[(i + 1) % o.length][1] - o[(i + 1) % o.length][0] * q[1], 0)) / 2, 0)
    const rank = (d.shape === 'area' ? 1000 : d.floor ? 500 : 0) + area
    if (!best || rank < best.rank) best = { g, rank }
  }
  return best?.g ?? null
}

function gardenGuide(b: Building, g: GardenItem, pose: Pose, bad: boolean, reasons: string[], h: number): Guide {
  const box = gardenDefault(g.type).shape === 'box'
  const outline = box ? outlinesOf(g, pose)[0] : null
  const lines = box ? gardenClearances(b, g, pose).map(c => ({ from: c.from, to: c.to, label: bad ? '' : `${metres(c.d)} till ${c.to_what}` })) : []
  return { outline, h: h + 0.05, bad, lines, note: bad ? { at: pose.at, text: reasons.join(', ').replace(/^./, c => c.toUpperCase()) } : undefined }
}

type Session = { id: string; it: GardenItem; offset: P2; baseRot: number; turned: boolean; pose: Pose; start: P2; moved: boolean; faces: Face[]; h: number; pointerId: number; bad: boolean; reasons: string[]; obj: THREE.Object3D | null }

export interface GardenControlProps {
  b: Building
  enabled: boolean
  selectedId: string | null
  onSelect: (id: string | null) => void
  /** a tap on the ground while drawing */
  onDrawPoint: (p: P2) => void
  drawing: boolean
  free: MutableRefObject<boolean>
  /** "Flytta": the next tap on the ground says where the selected thing goes */
  onPlace?: ((p: P2) => void) | null
  /** the house build's terrace: a dragged thing stays inside this outline, sliding along its edge */
  limit?: P2[] | null
}

/**
 * Pointer handling in Trädgård: tap an item to select it, then drag it (a mouse drags at once);
 * a tap on empty ground deselects, or adds a point while drawing. Turning the camera still works
 * by dragging anywhere else.
 */
export function GardenControl(props: GardenControlProps) {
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
    let tap: { x: number; y: number; id: string | null; pointerId: number } | null = null
    let last = 0

    const ndc = (x: number, y: number) => {
      const r = el.getBoundingClientRect()
      return new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1)
    }
    const onPlane = (x: number, y: number, h: number): P2 | null => {
      ray.setFromCamera(ndc(x, y), camera)
      const p = new THREE.Vector3()
      return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -h), p) ? [p.x, -p.z] : null
    }
    const itemUnderPointer = (x: number, y: number): GardenItem | null => {
      const b = cb.current.b
      ray.setFromCamera(ndc(x, y), camera)
      const hit = firstHit(ray, scene, 400)
      const id = hit?.data.kind === 'garden' ? gardenIdOf(hit.data.id) : null
      const g = id ? b.garden.find(x => x.id === id) : null
      if (g) return g
      // seen from above, a roof or a crown may cover what stands under it: go by the ground
      const p = onPlane(x, y, 0)
      // what stands on a balcony or a terrace is found at that platform's own height
      const balItem = b.garden.find(it => {
        const pl = platformOf(b, it), at = pl ? onPlane(x, y, pl.floorLevel) : null
        return !!at && outlinesOf(it).some(o => pointIn(at, o))
      }) ?? null
      return balItem ?? (p ? gardenAt(b, p) : null)
    }

    const place = (S: Session, at: P2, free: boolean) => {
      const b = cb.current.b
      const box = gardenDefault(S.it.type).shape === 'box'
      let pose: Pose = { at, rot: S.baseRot }
      if (!free) pose = box ? snapGarden(b, S.it, pose, S.faces, S.turned) : { at: [Math.round(at[0] * 20) / 20, Math.round(at[1] * 20) / 20], rot: S.baseRot }
      const lim = cb.current.limit
      if (lim && box) pose = { at: limitPose(lim, S.it.size, pose.rot, pose.at, S.pose.at).at, rot: pose.rot }
      S.pose = pose
      const item = movedItem(S.it, pose.at, pose.rot)
      const c = checkItem(b, item, b.garden)
      S.bad = c.bad
      S.reasons = c.reasons
      setMoving({ id: S.id, item, bad: c.bad })
      setGuide(gardenGuide(b, S.it, pose, c.bad, c.reasons, S.h))
      const now = performance.now()
      if (now - last > 30) {
        last = now
        // the red tint goes on the drawn object once it is there
        requestAnimationFrame(() => { const o = scene.getObjectByName(S.id); if (o) { S.obj = o; tint(o, S.bad) } })
      }
    }

    const finish = (commit: boolean) => {
      const S = s
      if (!S) return
      s = null
      gardenDrag.rotate = null
      gardenDrag.cancel = null
      try { el.releasePointerCapture(S.pointerId) } catch { /* released */ }
      if (ctl.current) ctl.current.enabled = true
      const o = scene.getObjectByName(S.id)
      if (o) tint(o, false)
      if (S.obj && S.obj !== o) tint(S.obj, false)
      const changed = S.moved && (Math.abs(S.pose.at[0] - S.it.at[0]) > 1e-4 || Math.abs(S.pose.at[1] - S.it.at[1]) > 1e-4 || Math.abs(S.pose.rot - (Number(S.it.rotation_deg) || 0)) > 1e-3)
      if (commit && changed) {
        const next = movedItem(S.it, S.pose.at, S.pose.rot)
        edit(st => { st.garden = (st.garden ?? []).map(g => (g.id === S.id ? next : g)) })
      }
      setMoving(null)
      setGuide(null)
    }

    const down = (e: PointerEvent) => {
      const P = cb.current
      if (!P.enabled || e.button !== 0 || s) return
      if (P.drawing || P.onPlace) { tap = { x: e.clientX, y: e.clientY, id: null, pointerId: e.pointerId }; return }
      const g = itemUnderPointer(e.clientX, e.clientY)
      tap = { x: e.clientX, y: e.clientY, id: g?.id ?? null, pointerId: e.pointerId }
      if (!g) return
      const selected = P.selectedId === g.id
      // a mouse grabs at once; a finger selects first, then drags (so the camera can still turn)
      if (!selected && e.pointerType !== 'mouse') return
      const b = P.b
      const h = standHeight(b, g, b.garden)
      const p0 = onPlane(e.clientX, e.clientY, h)
      if (!p0) return
      s = { id: g.id, it: g, offset: [g.at[0] - p0[0], g.at[1] - p0[1]], baseRot: Number(g.rotation_deg) || 0, turned: false, pose: { at: g.at, rot: Number(g.rotation_deg) || 0 }, start: [e.clientX, e.clientY], moved: false, faces: gardenFaces(b), h, pointerId: e.pointerId, bad: false, reasons: [], obj: null }
      if (!selected) P.onSelect(g.id)
      e.stopPropagation()
      e.preventDefault()
      try { el.setPointerCapture(e.pointerId) } catch { /* not capturable */ }
      if (ctl.current) ctl.current.enabled = false
      gardenDrag.cancel = () => finish(false)
      gardenDrag.rotate = deg => {
        const S = s
        if (!S) return
        S.baseRot = (Math.round(S.pose.rot) + deg) % 360
        S.turned = true
        S.moved = true
        place(S, S.pose.at, cb.current.free.current)
      }
    }
    const move = (e: PointerEvent) => {
      const P = cb.current
      if (P.drawing && !s) {
        const d = getDraft()
        const p = onPlane(e.clientX, e.clientY, 0)
        if (d && p) setDraft({ ...d, hover: snapDraftPoint(P.b, p, e.shiftKey) })
        return
      }
      const S = s
      if (!S || e.pointerId !== S.pointerId) return
      if (!S.moved && Math.hypot(e.clientX - S.start[0], e.clientY - S.start[1]) < 4) return
      S.moved = true
      const p = onPlane(e.clientX, e.clientY, S.h)
      if (p) place(S, [p[0] + S.offset[0], p[1] + S.offset[1]], e.shiftKey)
    }
    const up = (e: PointerEvent) => {
      const P = cb.current
      const t = tap
      tap = null
      if (s && e.pointerId === s.pointerId) { finish(true); return }
      if (!t || t.pointerId !== e.pointerId || Math.hypot(e.clientX - t.x, e.clientY - t.y) > 6 || !P.enabled) return
      if (P.drawing) {
        const p = onPlane(e.clientX, e.clientY, 0)
        if (p) P.onDrawPoint(snapDraftPoint(P.b, p, e.shiftKey))
        return
      }
      if (P.onPlace) {
        const g = P.selectedId ? P.b.garden.find(x => x.id === P.selectedId) : null
        const p = onPlane(e.clientX, e.clientY, g ? standHeight(P.b, g, P.b.garden) : 0)
        if (p) P.onPlace(p)
        return
      }
      P.onSelect(t.id)
    }
    const cancel = (e: PointerEvent) => { tap = null; if (s && e.pointerId === s.pointerId) finish(false) }

    host.addEventListener('pointerdown', down, { capture: true })
    el.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', cancel)
    return () => {
      finish(false)
      host.removeEventListener('pointerdown', down, { capture: true })
      el.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', cancel)
    }
  }, [gl, camera, scene])
  return null
}

/** Red outlines over every garden item that may not stand where it is (outside the plot, in the house, on the prickmark). */
export function GardenWarnings({ b }: { b: Building }) {
  const mv = useMoving()
  const bad = useMemo(() => b.garden.filter(g => g.id !== mv?.id).map(g => ({ g, c: checkItem(b, g, b.garden) })).filter(x => x.c.bad), [b, mv?.id])
  return (
    <group>
      {bad.map(({ g }) => outlinesOf(g).map((o, i) => <Line key={`${g.id}-${i}`} points={[...o, o[0]].map(p => v3(p, (platformOf(b, g)?.floorLevel ?? 0) + 0.06))} color="#e5322d" lineWidth={2.5} dashed dashSize={0.25} gapSize={0.15} depthTest={false} renderOrder={25} />))}
    </group>
  )
}

/** Sizes shown in the panel: a box's width × depth, a line's length, an area's m². */
export function gardenMeasure(g: GardenItem) {
  const d = gardenDefault(g.type)
  if (d.shape === 'line') return `${metres(polylineLength(g.points ?? []))} lång`
  if (d.shape === 'area') {
    const o = g.points ?? []
    let a = 0
    for (let i = 0; i < o.length; i++) { const p = o[i], q = o[(i + 1) % o.length]; a += p[0] * q[1] - q[0] * p[1] }
    return `${(Math.abs(a) / 2).toFixed(1).replace('.', ',')} m²`
  }
  return `${metres(g.size[0])} × ${metres(g.size[1])}`
}

export { centroidOf }
