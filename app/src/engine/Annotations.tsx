// Measurements drawn into the scene: room labels, wall and opening dimensions, the measuring tape,
// plot dimensions and distances to the boundary.
import { useEffect, useMemo, useRef, type ReactNode, type RefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Html, Line } from '@react-three/drei'
import * as THREE from 'three'
import { add, mul, project, wallDir, wallLength, wallOpenings, type Building, type EOpening, type ERoom, type EWall, type P2 } from './building'

const v3 = (p: P2, h = 0) => new THREE.Vector3(p[0], h, -p[1])
const mm = (m: number) => `${Math.round(m * 1000).toLocaleString('sv-SE')}`
/** metres with two decimals and a decimal comma: "1,30" */
const m2d = (m: number) => m.toFixed(2).replace('.', ',')

/**
 * Where the labels' HTML goes: the element round the canvas, set by the page before the canvas
 * mounts. Without it drei's Html appends to the canvas's parent at first and moves to R3F's event
 * element once that is connected; the label's React root is then unmounted while R3F renders and
 * created again on the same element, and the late unmount threw "removeChild: not a child of this
 * node" the next time labels went away (switching to walking, for instance).
 */
export const labelHost: { current: HTMLElement | null } = { current: null }
const portal = labelHost as RefObject<HTMLElement>

const NOWHERE: [number, number, number][] = [[0, 0, 0], [0, 0, 0]]
const noRaycast = () => null
/** left out of the test probe's scene digest (testMode.tsx) */
const WARMUP = { noDigest: true }

/**
 * Keeps the fat-line shaders compiled. Every drei Line has its own material; when the last line of
 * a kind goes away three releases its program, and the next one compiles it again. Walking past
 * walls and doors shows and hides the measuring lines several times a second, and each compile
 * stalls a frame (seconds in software rendering). Two zero-length lines, solid and dashed, that
 * are always drawn keep both programs alive; they cover no pixels.
 */
export function LineWarmup() {
  return (
    <group>
      <Line points={NOWHERE} color="#ff8a00" lineWidth={2} depthTest={false} frustumCulled={false} raycast={noRaycast} userData={WARMUP} />
      <Line points={NOWHERE} color="#ff8a00" lineWidth={2} dashed dashSize={0.3} gapSize={0.2} depthTest={false} frustumCulled={false} raycast={noRaycast} userData={WARMUP} />
    </group>
  )
}

export function Tag({ at, h, children, tone = '' }: { at: P2 | THREE.Vector3; h?: number; children: ReactNode; tone?: string }) {
  const pos = at instanceof THREE.Vector3 ? at : v3(at, h ?? 0)
  return (
    <Html position={pos} center className={`label3d ${tone}`} zIndexRange={[10, 0]} portal={portal}>
      {children}
    </Html>
  )
}

/** A Tag that hides itself where the edge of the view would cut it, rather than show half a number. */
function FramedTag({ at, h, children, tone }: { at: P2; h: number; children: ReactNode; tone: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const { camera, size } = useThree()
  const pos = useMemo(() => v3(at, h), [at, h])
  const v = useMemo(() => new THREE.Vector3(), [])
  // half the label's size, measured when it changes: reading it every frame would force a layout.
  // Html renders the label in a React root of its own, after this mounts, so it is observed once there
  const half = useRef<[number, number] | null>(null)
  const ro = useRef<ResizeObserver | null>(null)
  useEffect(() => () => ro.current?.disconnect(), [])
  useFrame(() => {
    const el = ref.current
    if (!el) return
    if (!ro.current) {
      ro.current = new ResizeObserver(() => { half.current = [el.offsetWidth / 2 + 2, el.offsetHeight / 2 + 2] })
      ro.current.observe(el)
    }
    const hs = half.current
    if (!hs) return
    v.copy(pos).project(camera)
    const x = ((v.x + 1) / 2) * size.width, y = ((1 - v.y) / 2) * size.height
    const [hw, hh] = hs
    const show = v.z < 1 && x >= hw && x <= size.width - hw && y >= hh && y <= size.height - hh ? '' : 'hidden'
    if (el.style.visibility !== show) el.style.visibility = show
  })
  return <Html ref={ref} position={pos} center className={`label3d ${tone}`} zIndexRange={[10, 0]} portal={portal}>{children}</Html>
}

const m2 = (a: number) => a.toLocaleString('sv-SE')
const metres = (m: number) => m.toFixed(2).replace('.', ',')

/** Ceiling height text: one height, or the range under a sloping ceiling. */
function ceilingText(r: ERoom, flat: number) {
  if (!r.ceiling) return `tak ${metres(flat)} m`
  const zs = r.ceiling.vertices.map(v => v[2])
  return `tak ${metres(Math.min(...zs))}–${metres(Math.max(...zs))} m`
}

/** A room label as the layout sees it: its element, where it stands and how much it matters. */
interface LabelSlot { el: HTMLDivElement; pos: THREE.Vector3; at: P2; rank: number }

export function RoomLabels({ b, floorIdx, height, near, compact, fadeAt, nameOf }: {
  b: Building
  floorIdx: number
  height: number
  /** walking: rooms whose label is within `radius` of `p`, and with `seen` only those it lets through */
  near?: { p: P2; radius: number; seen?: (r: ERoom) => boolean }
  /** only the name, no area or ceiling height (furnishing, where the room itself is what matters) */
  compact?: boolean
  /** a label within a metre of this point (the selected thing) is faded, so it does not hide it */
  fadeAt?: P2 | null
  /** the name shown for a room (the house build has names of its own); the data name when not given */
  nameOf?: (name: string) => string
}) {
  const slots = useRef(new Map<string, LabelSlot>())
  const fade = useRef(fadeAt)
  fade.current = fadeAt
  const f = b.floors[floorIdx]
  if (!f) return null
  // the flat ceiling; under the old roof that is the collar ceiling
  const ceiling = b.roofKind === 'legacy' && floorIdx === b.floors.length - 1 ? b.levels.collar - f.level : f.ceilingHeight
  // labels are HTML and show through walls, so when walking only nearby rooms are labelled;
  // additions have their own tags
  const rooms = f.rooms.filter(r => !r.addition)
  const shown = near ? rooms.filter(r => Math.hypot(r.at[0] - near.p[0], r.at[1] - near.p[1]) < near.radius && (!near.seen || near.seen(r))) : rooms
  return (
    <group>
      <LabelLayout slots={slots} fade={fade} />
      {shown.map(r => {
        const key = r.name + r.at[0]
        const pos = v3(r.at, f.level + height)
        return (
          <Html key={key} position={pos} center className="label3d room" zIndexRange={[10, 0]} portal={portal}
            ref={(el: HTMLDivElement | null) => { if (el) slots.current.set(key, { el, pos, at: r.at, rank: r.area ?? 0 }); else slots.current.delete(key) }}>
            <strong>{nameOf ? nameOf(r.name) : r.name}</strong>
            {!compact && r.area != null && <span>{m2(r.area)} m²</span>}
            {!compact && <span>{ceilingText(r, ceiling)}</span>}
          </Html>
        )
      })}
    </group>
  )
}

/**
 * Keeps room labels from covering each other and the selected thing. Biggest room first, a label
 * whose box on screen would overlap one already shown is hidden; one within a metre of `fade` is
 * faded to 20 %. Sizes are measured when they change, not per frame, and a style is only written
 * when it differs.
 */
function LabelLayout({ slots, fade }: { slots: { current: Map<string, LabelSlot> }; fade: { current: P2 | null | undefined } }) {
  const { camera, size } = useThree()
  const st = useMemo(() => ({ v: new THREE.Vector3(), sizes: new WeakMap<Element, [number, number]>(), ro: null as ResizeObserver | null, observed: new Set<Element>() }), [])
  useEffect(() => () => st.ro?.disconnect(), [st])
  useFrame(() => {
    // labels that went (walking on, out of reach) are no longer watched, so they can be let go
    if (st.observed.size > slots.current.size) {
      const live = new Set([...slots.current.values()].map(s => s.el))
      for (const el of st.observed) if (!live.has(el as HTMLDivElement)) { st.ro?.unobserve(el); st.observed.delete(el); st.sizes.delete(el) }
    }
    if (!slots.current.size) return
    if (!st.ro) st.ro = new ResizeObserver(entries => { for (const e of entries) { const el = e.target as HTMLElement; st.sizes.set(el, [el.offsetWidth, el.offsetHeight]) } })
    const placed: [number, number, number, number][] = []
    const at = fade.current
    for (const s of [...slots.current.values()].sort((a, c) => c.rank - a.rank)) {
      let wh = st.sizes.get(s.el)
      if (!wh) { st.ro.observe(s.el); st.observed.add(s.el); wh = [s.el.offsetWidth, s.el.offsetHeight]; st.sizes.set(s.el, wh) }
      st.v.copy(s.pos).project(camera)
      let show = st.v.z < 1
      if (show && wh[0] > 0) {
        const x = ((st.v.x + 1) / 2) * size.width - wh[0] / 2, y = ((1 - st.v.y) / 2) * size.height - wh[1] / 2
        const box: [number, number, number, number] = [x, y, x + wh[0], y + wh[1]]
        show = !placed.some(p => box[0] < p[2] && p[0] < box[2] && box[1] < p[3] && p[1] < box[3])
        if (show) placed.push(box)
      }
      const vis = show ? '' : 'hidden'
      if (s.el.style.visibility !== vis) s.el.style.visibility = vis
      const o = at && Math.hypot(s.at[0] - at[0], s.at[1] - at[1]) < 1 ? '0.2' : ''
      if (s.el.style.opacity !== o) s.el.style.opacity = o
    }
  })
  return null
}

/** Small tags on decided additions that are not in the drawings, e.g. the pantry under the stair. */
export function AdditionTags({ b, floors, height, near, detail }: { b: Building; floors: number[]; height: number; near?: { p: P2; radius: number }; detail: boolean }) {
  return (
    <group>
      {floors.flatMap(fi => (b.floors[fi]?.rooms ?? []).filter(r => r.addition).filter(r => !near || Math.hypot(r.at[0] - near.p[0], r.at[1] - near.p[1]) < near.radius).map(r => (
        <Tag key={`${fi}-${r.name}`} at={r.at} h={b.floors[fi].level + height} tone="room addition">
          <strong>{r.name}</strong>
          {/* on a line of its own, so the tag stays narrow next to the room labels */}
          <em>ej inritat</em>
          {detail && r.area != null && <span>{m2(r.area)} m² · {ceilingText(r, b.floors[fi].ceilingHeight)}</span>}
        </Tag>
      )))}
    </group>
  )
}

/**
 * Dimension line along a wall at a given height, with its length and each opening's width. `light`
 * (the gift build, only when she measures): thin lines and small labels in metres, so the picture
 * stays the picture.
 */
export function WallDims({ w, openings, level, height = 1.0, light }: { w: EWall; openings: EOpening[]; level: number; height?: number; light?: boolean }) {
  const lw = light ? 1 : 2, tone = light ? 'dim light' : 'dim'
  const u = wallDir(w)
  const n: P2 = [u[1], -u[0]]
  const off = w.thickness / 2 + 0.03
  const sides = [mul(n, off), mul(n, -off)]
  const L = wallLength(w)
  const ops = wallOpenings(w, openings)
  return (
    <group>
      {sides.map((o, k) => (
        <group key={k}>
          <Line points={[v3(add(w.a, o), level + height), v3(add(w.b, o), level + height)]} color="#ff8a00" lineWidth={lw} depthTest={false} />
          {[w.a, w.b].map((e, j) => <Line key={j} points={[v3(add(e, o), level + height - 0.08), v3(add(e, o), level + height + 0.08)]} color="#ff8a00" lineWidth={lw} depthTest={false} />)}
        </group>
      ))}
      <Tag at={add(mul(add(w.a, w.b), 0.5), sides[0])} h={level + height + 0.12} tone={tone}>{light ? `${m2d(L)} m · ${Math.round(w.thickness * 100)} cm tjock` : `${mm(L)} mm · t ${mm(w.thickness)}`}</Tag>
      {ops.map(({ o, s0, s1 }) => (
        <Tag key={o.id} at={add(add(w.a, mul(u, (s0 + s1) / 2)), sides[1])} h={level + Math.min(o.head + 0.15, height + 1.2)} tone={tone}>
          {light
            ? `${o.kind} ${m2d(o.width)}${o.kind === 'fönster' ? ` × ${m2d(o.head - o.sill)} m, bröstning ${m2d(o.sill)} m` : ` × ${m2d(o.head)} m`}`
            : `${o.kind} ${mm(o.width)}${o.kind === 'fönster' ? ` × ${mm(o.head - o.sill)}, bröstning ${mm(o.sill)}` : ` × ${mm(o.head)}`}`}
        </Tag>
      ))}
    </group>
  )
}

export function OpeningDims({ o, w, level, light }: { o: EOpening; w: EWall; level: number; light?: boolean }) {
  const lw = light ? 1 : 2
  const u = wallDir(w)
  const { s } = project(w, o.at)
  const n: P2 = [u[1], -u[0]]
  const c = add(add(w.a, mul(u, s)), mul(n, w.thickness / 2 + 0.05))
  const a = add(c, mul(u, -o.width / 2)), bb = add(c, mul(u, o.width / 2))
  return (
    <group>
      <Line points={[v3(a, level + o.head + 0.1), v3(bb, level + o.head + 0.1)]} color="#ff8a00" lineWidth={lw} depthTest={false} />
      <Line points={[v3(c, level + o.sill), v3(c, level + o.head)]} color="#ff8a00" lineWidth={lw} depthTest={false} />
      {light
        ? <Tag at={c} h={level + o.head + 0.25} tone="dim light">{o.kind} {m2d(o.width)} × {m2d(o.head - o.sill)} m{o.sill > 0 ? `, bröstning ${m2d(o.sill)} m` : ''}</Tag>
        : <Tag at={c} h={level + o.head + 0.25} tone="dim">{o.kind} {mm(o.width)} × {mm(o.head - o.sill)} mm{o.sill > 0 ? `, bröstning ${mm(o.sill)}` : ''}</Tag>}
    </group>
  )
}

export interface Tape { a: THREE.Vector3; b: THREE.Vector3 | null }

export function Tapes({ tapes }: { tapes: Tape[] }) {
  return (
    <group>
      {tapes.map((t, i) => (
        <group key={i}>
          <mesh position={t.a}><sphereGeometry args={[0.03, 12, 12]} /><meshBasicMaterial color="#e5322d" depthTest={false} /></mesh>
          {t.b && (
            <>
              <mesh position={t.b}><sphereGeometry args={[0.03, 12, 12]} /><meshBasicMaterial color="#e5322d" depthTest={false} /></mesh>
              <Line points={[t.a, t.b]} color="#e5322d" lineWidth={2.5} depthTest={false} />
              <Tag at={t.a.clone().add(t.b).multiplyScalar(0.5)} tone="tape">{mm(t.a.distanceTo(t.b))} mm</Tag>
            </>
          )}
        </group>
      ))}
    </group>
  )
}

/** Plot edge lengths and the shortest distance from each boundary to the house. */
export function PlotDims({ b, distances }: { b: Building; distances: { from: P2; to: P2; d: number }[] }) {
  const edges = b.plot.map((p, i) => [p, b.plot[(i + 1) % b.plot.length]] as [P2, P2])
  return (
    <group>
      {edges.map(([p, q], i) => <FramedTag key={i} at={mul(add(p, q), 0.5)} h={0.1} tone="plot">{(Math.hypot(q[0] - p[0], q[1] - p[1])).toFixed(2).replace('.', ',')} m</FramedTag>)}
      {distances.map((d, i) => (
        <group key={`d${i}`}>
          <Line points={[v3(d.from, 0.06), v3(d.to, 0.06)]} color="#e67e22" lineWidth={1.5} dashed dashSize={0.3} gapSize={0.2} />
          <FramedTag at={mul(add(d.from, d.to), 0.5)} h={0.1} tone="gap">{d.d.toFixed(2).replace('.', ',')} m till gräns</FramedTag>
        </group>
      ))}
    </group>
  )
}

export { wallLength }
