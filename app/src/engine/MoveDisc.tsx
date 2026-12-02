// The house build's marks on the floor (WP3): round the selected piece a terracotta outline of its
// footprint, and in front of it, on the side she looks from, a round "move" disc with a four-way
// arrow that says "drag me". While the piece is dragged the outline turns olive where it stands
// free and amber where it stands in something. And a faint ring under the room's middle while she
// turns the room. None of it is ever hit by a tap: a press on the disc is found by DragController
// through `moveDisc`. All of it is one basic material program (the veil's own). The disc and a faint
// copy of the outline are drawn over the knee-high cut walls, so a piece by the near wall still shows
// that it is selected.
import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { pointInPolygon, type FixtureItem, type P2 } from './building'
import { axes } from './placement'

/** Where the disc of the selected piece lies now (plan metres, and the height it lies at) and its radius, for DragController. */
export const moveDisc: { id: string; at: P2 | null; r: number; y: number | null } = { id: '', at: null, r: 0, y: null }

export const MARK = { sel: '#a84a31', free: '#5e6b3a', bad: '#c98a1b' } as const
export type MarkState = keyof typeof MARK

/** The disc's radius on the floor (0.36 m across), and the least it may be on screen (px across). */
const DISC_R = 0.18
const DISC_MIN_PX = 56
/** The outline: a band this wide, just outside the footprint. */
const BAND = 0.08
const noRaycast = () => {}

const basic = (color: string, opacity = 1, depthTest = true) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, depthTest, toneMapped: false, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })
/** The opacity of the outline where something stands in front of it (the near cut wall, the piece itself). */
const SEEN_THROUGH = 0.4

/** A flat ring round a w × d rectangle, lying on the floor (the item's own frame: x across, front toward -z after the item's turn). */
function bandGeometry(w: number, d: number) {
  const o = new THREE.Shape()
  const hw = w / 2 + BAND, hd = d / 2 + BAND
  o.moveTo(-hw, -hd); o.lineTo(hw, -hd); o.lineTo(hw, hd); o.lineTo(-hw, hd); o.lineTo(-hw, -hd)
  const h = new THREE.Path()
  h.moveTo(-w / 2, -d / 2); h.lineTo(-w / 2, d / 2); h.lineTo(w / 2, d / 2); h.lineTo(w / 2, -d / 2); h.lineTo(-w / 2, -d / 2)
  o.holes.push(h)
  const g = new THREE.ShapeGeometry(o)
  g.rotateX(-Math.PI / 2)
  return g
}

/** The four-way arrow on the disc: a cross with a head at each end, lying flat. */
function arrowGeometry() {
  const s = new THREE.Shape()
  const a = 0.13, t = 0.022, hw = 0.05, hl = 0.05
  // one arm (pointing +x) as a polygon, the others are turned copies
  const arm: [number, number][] = [[t, -t], [a - hl, -t], [a - hl, -hw], [a, 0], [a - hl, hw], [a - hl, t], [t, t]]
  const pts: THREE.Vector2[] = []
  for (let k = 0; k < 4; k++) {
    const c = Math.cos((k * Math.PI) / 2), sn = Math.sin((k * Math.PI) / 2)
    for (const [x, y] of arm) pts.push(new THREE.Vector2(x * c - y * sn, x * sn + y * c))
  }
  s.setFromPoints(pts)
  const g = new THREE.ShapeGeometry(s)
  g.rotateX(-Math.PI / 2)
  return g
}

/**
 * The outline and the disc of the selected piece. They follow the piece's object in the scene (a
 * drag moves it there before the edit lands), at the floor's height `level`; a piece that stands
 * on something (a lamp on a table) has them on that top, round itself.
 */
export function MoveDisc({ item, level, state, inside, others }: {
  item: FixtureItem; level: number; state: MarkState
  /** the room: the disc lies on its floor, on the side nearest the camera that is inside it */
  inside?: P2[]
  /** the footprints of the other pieces round it: the disc lies clear of them where it can, so it reads as this piece's */
  others?: P2[][]
}) {
  const { scene, camera, size } = useThree()
  const band = useMemo(() => bandGeometry(item.size[0], item.size[1]), [item.size[0], item.size[1]]) // eslint-disable-line react-hooks/exhaustive-deps
  const disc = useMemo(() => { const g = new THREE.CircleGeometry(DISC_R, 40); g.rotateX(-Math.PI / 2); return g }, [])
  const arrow = useMemo(arrowGeometry, [])
  // the outline twice: as it is seen, and faintly through whatever stands in front of it (a piece
  // against the near wall sits behind the cut wall's knee-high rest); the disc is drawn over
  // everything, as the handle it is, so she always sees which piece is selected and where to grab it
  const mats = useMemo(() => ({ band: basic(MARK.sel, 0.95), through: basic(MARK.sel, SEEN_THROUGH, false), disc: basic(MARK.sel, 0.95, false), arrow: basic('#ffffff', 1, false) }), [])
  useEffect(() => () => { band.dispose() }, [band])
  useEffect(() => () => { disc.dispose(); arrow.dispose(); mats.band.dispose(); mats.through.dispose(); mats.disc.dispose(); mats.arrow.dispose() }, [disc, arrow, mats])
  useEffect(() => { mats.band.color.set(MARK[state]); mats.through.color.set(MARK[state]); mats.disc.color.set(state === 'bad' ? MARK.bad : MARK.sel) }, [state, mats])
  const outline = useRef<THREE.Mesh>(null)
  const through = useRef<THREE.Mesh>(null)
  const discGroup = useRef<THREE.Group>(null)
  const tmp = useMemo(() => ({ a: new THREE.Vector3(), b: new THREE.Vector3(), cam: new THREE.Vector3() }), [])
  useEffect(() => () => { if (moveDisc.id === item.id) { moveDisc.id = ''; moveDisc.at = null; moveDisc.y = null } }, [item.id])
  useFrame(() => {
    const obj = scene.getObjectByName(item.id)
    const at: P2 = obj ? [obj.position.x, -obj.position.z] : item.at
    const rotY = obj ? obj.rotation.y : (Number(item.rotation_deg) || 0) * Math.PI / 180
    const rot = (rotY * 180) / Math.PI
    const y = level + (Number(item.elevation) || 0) + 0.012
    if (outline.current) { outline.current.position.set(at[0], y, -at[1]); outline.current.rotation.set(0, rotY, 0) }
    if (through.current) { through.current.position.set(at[0], y, -at[1]); through.current.rotation.set(0, rotY, 0) }
    // the side of the footprint toward the camera: along the item's own axes, the one most facing her
    camera.getWorldPosition(tmp.cam)
    const to: P2 = [tmp.cam.x - at[0], -tmp.cam.z - at[1]]
    const L = Math.hypot(to[0], to[1]) || 1
    const { x, front } = axes(rot)
    const hw = item.size[0] / 2, hd = item.size[1] / 2
    // how far from the middle to the footprint's edge along a direction
    const reachOf = (d: P2) => { const fx = d[0] * x[0] + d[1] * x[1], ff = d[0] * front[0] + d[1] * front[1]; return Math.min(Math.abs(fx) > 1e-6 ? hw / Math.abs(fx) : Infinity, Math.abs(ff) > 1e-6 ? hd / Math.abs(ff) : Infinity) }
    // never smaller than a finger on screen
    tmp.a.set(at[0], y, -at[1]).project(camera)
    tmp.b.set(at[0] + DISC_R * 2, y, -at[1]).project(camera)
    const px = Math.hypot((tmp.a.x - tmp.b.x) * size.width / 2, (tmp.a.y - tmp.b.y) * size.height / 2)
    const k = px > 1 && px < DISC_MIN_PX ? DISC_MIN_PX / px : 1
    const r = DISC_R * k
    // toward the camera, else the nearest way round to a side whose floor is in the room and clear
    // of the other pieces (a disc on the armchair beside the sofa reads as the armchair's); a piece
    // up on a top keeps it toward the camera
    const a0 = Math.atan2(to[1] / L, to[0] / L)
    const raised = (Number(item.elevation) || 0) > 0.3
    const clear = (p: P2) => !others?.some(o => pointInPolygon(p, o) || o.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < r * 0.8))
    let c: P2 | null = null, firstIn: P2 | null = null
    for (const off of [0, 45, -45, 90, -90, 135, -135, 180]) {
      const a = a0 + (off * Math.PI) / 180, d: P2 = [Math.cos(a), Math.sin(a)]
      const reach = reachOf(d)
      const q: P2 = [at[0] + d[0] * (reach + r + 0.04), at[1] + d[1] * (reach + r + 0.04)]
      if (raised) { c = q; break }
      if (inside && !pointInPolygon(q, inside)) continue
      firstIn ??= q
      if (clear(q)) { c = q; break }
    }
    c ??= firstIn ?? [at[0] + Math.cos(a0) * (reachOf([Math.cos(a0), Math.sin(a0)]) + r + 0.04), at[1] + Math.sin(a0) * (reachOf([Math.cos(a0), Math.sin(a0)]) + r + 0.04)]
    if (discGroup.current) { discGroup.current.position.set(c[0], y + 0.002, -c[1]); discGroup.current.scale.setScalar(k) }
    moveDisc.id = item.id
    moveDisc.at = c
    moveDisc.r = r
    moveDisc.y = y
  })
  return (
    <group>
      <mesh ref={through} geometry={band} material={mats.through} raycast={noRaycast} renderOrder={11} />
      <mesh ref={outline} geometry={band} material={mats.band} raycast={noRaycast} renderOrder={12} />
      <group ref={discGroup}>
        <mesh geometry={disc} material={mats.disc} raycast={noRaycast} renderOrder={14} />
        <mesh geometry={arrow} material={mats.arrow} position={[0, 0.002, 0]} raycast={noRaycast} renderOrder={15} />
      </group>
    </group>
  )
}

/**
 * A faint ring on the floor under the room's middle while the room is turned (by a finger or the
 * Snurra buttons), fading out once it stands still. `heading` is read every frame.
 */
export function TurnRing({ pivot, heading }: { pivot: [number, number, number]; heading: () => number | null }) {
  const geo = useMemo(() => { const g = new THREE.RingGeometry(0.46, 0.5, 64); g.rotateX(-Math.PI / 2); return g }, [])
  const mat = useMemo(() => basic(MARK.sel, 0), [])
  useEffect(() => () => { geo.dispose(); mat.dispose() }, [geo, mat])
  const st = useRef({ last: null as number | null, still: 0, lifted: false })
  // a finger (or the mouse) let go: the ring goes at once, whatever the camera's ease-out still does
  useEffect(() => {
    // (a lift off the picture itself: the Snurra buttons' turn keeps its ring)
    const up = (e: PointerEvent) => { if ((e.target as Element | null)?.tagName !== 'CANVAS') return; st.current.lifted = true; st.current.still = 1; mat.opacity = 0; mat.visible = false }
    const down = () => { st.current.lifted = false }
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', up, true)
    window.addEventListener('pointerdown', down, true)
    return () => { window.removeEventListener('pointerup', up, true); window.removeEventListener('pointercancel', up, true); window.removeEventListener('pointerdown', down, true) }
  }, [mat])
  useFrame((_, dt) => {
    const h = heading()
    const turn = h != null && st.current.last != null ? Math.abs(h - st.current.last) : 0
    // after a lift only a real turn (the Snurra buttons) shows it again, not the ease-out
    const moving = turn > (st.current.lifted ? 1.5 : 0.05)
    if (moving) st.current.lifted = false
    st.current.last = h
    st.current.still = moving ? 0 : st.current.still + dt
    const want = st.current.still < 0.25 ? 0.45 : 0
    mat.opacity += (want - mat.opacity) * Math.min(1, dt * 8)
    mat.visible = mat.opacity > 0.01
  })
  // the pivot stands 0.8 m over the floor
  return <mesh geometry={geo} material={mat} position={[pivot[0], pivot[1] - 0.8 + 0.012, pivot[2]]} raycast={noRaycast} renderOrder={12} />
}
