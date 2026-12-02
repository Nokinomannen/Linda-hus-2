// First-person walking: collision with walls, doors and furniture, stairs by step height,
// drag-to-look with mouse and finger (a click or tap picks what is under it), the arrow keys to
// walk and turn, and pointer lock on desktop only when asked for (click to look, Esc to release).
import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { HEADROOM, ceilingAt, collide, floorAt, pointInPolygon, stairGuide, surfaceHeight, type Building, type Obstacle, type P2 } from './building'
import styles from './Walk.module.css'

/** normal: world-space normal of the face that was hit, when known; from: where the ray started (the eye) */
export interface Hit { data: Record<string, unknown>; point: THREE.Vector3; distance: number; normal?: THREE.Vector3; from?: THREE.Vector3 }
export interface WalkState { p: P2; feet: number; floorIdx: number; heading: number }
/**
 * What the on-screen pad asks for: forward and sideways (-1 to 1, held), and `turn`, degrees still
 * to turn clockwise (a press on a turn button adds to it; the walk turns it smoothly and uses it up).
 */
export type Move = { f: number; s: number; turn?: number }

const EYE = 1.65
const RADIUS = 0.22
/** how fast the arrow keys turn, and the pad's turn buttons, in radians a second */
const TURN_RATE = 1.6
const PAD_TURN_RATE = 3
/** a tap on the floor walks there (tapWalk): in this long, stopping this far short of walls and furniture */
const GLIDE_MS = 800
const GLIDE_SHORT = 0.4
/** one tap walks at most this far, and she stops with at least this much free floor ahead of her gaze (m) */
const GLIDE_MAX = 3
const GLIDE_AHEAD = 1.2
/** on arrival she looks where this much is free ahead of her (m), turning up to 90° on the way */
const LOOK_CLEAR = 1.6
/** on a stair: her pace along it (m/s) and how fast her gaze follows its turns (rad/s) */
const STAIR_PACE = 1.1, STAIR_TURN = 3.2
/** how quickly the eye follows the feet up and down (s): steps become a ramp to the eye */
const EYE_EASE = 0.12
/**
 * What a glide did, for the tests: from, to, when the finger lifted (`tap`), when it started and
 * when it ended (performance.now()). The walk is laid out in time: `t1` is when it reached `to`
 * (t0 + 0.8 s), whatever the frame that drew it last.
 */
export interface Glide { from: P2; to: P2; tap: number; t0: number; t1: number | null }

/** The selectable thing an intersected object belongs to (the nearest ancestor with userData.kind). */
export function pick(obj: THREE.Object3D | null): Record<string, unknown> | null {
  for (let o = obj; o; o = o.parent) if (o.userData && typeof o.userData.kind === 'string') return o.userData
  return null
}

/** The nearest selectable thing along a ray; `skip` passes over some kinds (e.g. the stair in a plan view). */
export function firstHit(raycaster: THREE.Raycaster, scene: THREE.Scene, max = 40, skip?: (data: Record<string, unknown>) => boolean): Hit | null {
  raycaster.far = max
  for (const h of raycaster.intersectObjects(scene.children, true)) {
    if (!(h.object as THREE.Mesh).isMesh) continue
    const m = (h.object as THREE.Mesh).material as THREE.Material | THREE.Material[]
    const first = Array.isArray(m) ? m[0] : m
    if (first && first.visible === false) continue
    const data = pick(h.object)
    if (data && skip?.(data)) continue
    if (data) return { data, point: h.point.clone(), distance: h.distance, normal: h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld) : undefined, from: raycaster.ray.origin.clone() }
  }
  return null
}

export function Walk({ b, obs, planObs, start, startKey, move, onState, onHover, onAim, onInteract, pointerLock, tapWalk = false, onGlide, startPitch = 0, fov }: {
  b: Building
  obs: Obstacle[]
  /** what a walk to a tapped spot plans its way by, when not `obs`: the doors that will open for her count as open */
  planObs?: Obstacle[]
  start: { p: P2; heading: number; feet: number }
  /** change to teleport to `start` */
  startKey: string
  move: { current: Move }
  onState: (s: WalkState) => void
  onHover: (h: Hit | null) => void
  /** click/tap: hit under the crosshair (pointer lock) or under the finger */
  onAim: (h: Hit | null) => void
  /** E key: interact with what is under the crosshair */
  onInteract: (h: Hit | null) => void
  /** a click captures the mouse (pointer lock), for those used to games. Off: drag to look, click to pick. */
  pointerLock?: boolean
  /** the house build: a tap on the floor walks there (0.8 s), stopping short of walls and furniture; other taps go to onAim */
  tapWalk?: boolean
  /** a glide started or ended */
  onGlide?: (g: Glide) => void
  /** the head's tilt at a start, in radians (below 0 looks down): the house build looks a little down, so the floor to tap is in sight */
  startPitch?: number
  /** how wide she sees while walking, the vertical angle in degrees; undefined leaves the camera as it is */
  fov?: number
}) {
  const { camera, gl, scene } = useThree()
  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera
    if (fov == null || !cam.isPerspectiveCamera || Math.abs(cam.fov - fov) < 1e-3) return
    cam.fov = fov
    cam.updateProjectionMatrix()
  }, [camera, fov])
  const st = useRef<{ p: P2; feet: number; vy: number; yaw: number; pitch: number; glide?: Glide & { line: P2; yaw0: number; yaw1: number }; /** a tapped stair being walked by itself: to its foot or head first, then along it to the other floor */ auto?: { stair: number; dir: 1 | -1; to: P2 | null; on: boolean; t0: number; best: number; bestAt: number } }>({ p: start.p, feet: start.feet, vy: 0, yaw: 0, pitch: 0 })
  const keys = useRef<Record<string, boolean>>({})
  const ray = useRef(new THREE.Raycaster())
  const last = useRef(0)
  /** the height her eye is drawn at: eased towards her feet's height plus EYE */
  const eyeY = useRef<number | null>(null)
  /** the stair she is walking on with the forward key held, and which way */
  const onStair = useRef<{ stair: number; dir: 1 | -1 } | null>(null)
  const cb = useRef({ onState, onHover, onAim, onInteract, obs, planObs: planObs ?? obs, b, pointerLock: !!pointerLock, tapWalk, onGlide })
  cb.current = { onState, onHover, onAim, onInteract, obs, planObs: planObs ?? obs, b, pointerLock: !!pointerLock, tapWalk, onGlide }
  // the mouse goes back when pointer lock is turned off
  useEffect(() => { if (!pointerLock && document.pointerLockElement === gl.domElement) document.exitPointerLock?.() }, [pointerLock, gl])

  // teleport
  useEffect(() => {
    // heading is degrees clockwise from plot +y; yaw is three.js rotation about +Y (0 looks along −z = plot +y)
    st.current = { p: start.p, feet: start.feet, vy: 0, yaw: (-start.heading * Math.PI) / 180, pitch: startPitch }
    eyeY.current = null
  }, [startKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const aimRay = (ndc: THREE.Vector2) => { ray.current.setFromCamera(ndc, camera); return firstHit(ray.current, scene) }

  /**
   * A tap on the floor: the walker glides there in GLIDE_MS along a straight line, through doorways
   * as walking does. What would stop her on the way (a wall, a piece of furniture) stops her
   * GLIDE_SHORT before it; a spot tapped right at a wall's foot or beside a piece ends up to
   * GLIDE_SHORT short of it too. One tap walks at most GLIDE_MAX, and she never ends with a wall or
   * a piece right in front of her eyes: the glide stops where GLIDE_AHEAD of free floor is left
   * the way she looks (less only when she stands closer than that already).
   */
  const glideTo = (to: P2, tap: number): boolean => {
    const s = st.current, o = cb.current.planObs
    const from = s.p
    const dx = to[0] - from[0], dy = to[1] - from[1], L = Math.min(GLIDE_MAX, Math.hypot(dx, dy))
    if (L < 0.25) return false
    const u: P2 = [dx / Math.hypot(dx, dy), dy / Math.hypot(dx, dy)]
    const at = (t: number): P2 => [from[0] + u[0] * t, from[1] + u[1] * t]
    // under the stair (a step more than a metre above her feet) is no place to walk to: the steps
    // are climbed from their foot, never stood under
    // (a step's top is above the floor its stair starts on: compared with her feet above the ground)
    const steps = cb.current.b.stairs.flatMap(st => { const lvl = cb.current.b.floors[st.from]?.level ?? 0; return st.steps.map(sp => ({ polygon: sp.polygon, top: lvl + sp.top })) })
    // (a step with standing height under it, high in a spiral, is walked under like a ceiling)
    const under = (q: P2, h: number) => steps.some(sp => sp.top - s.feet > h && sp.top - s.feet < 2.2 && pointInPolygon(q, sp.polygon))
    const blocked = (q: P2, r: number) => { if (under(q, 1.0)) return true; const c = collide(q, r, s.feet, o); return Math.hypot(c[0] - q[0], c[1] - q[1]) > 1e-3 }
    let end = 0
    for (let t = 0.05; t <= L + 1e-6; t += 0.05) { if (blocked(at(t), RADIUS)) break; end = t }
    if (end < L - 0.05) end = Math.max(0, end - GLIDE_SHORT)
    else for (let k = 0; k < GLIDE_SHORT / 0.05 && end > 0 && blocked(at(end), RADIUS + GLIDE_SHORT); k++) end -= 0.05
    // what stands at her eye's height (walls, cupboards, a door, the underside of the stair, which
    // the feet may climb but the eye does not see past), and how far she sees from a point
    const eyeLo = s.feet + 1.3, eyeHi = s.feet + 1.75
    const atEye = o.filter(x => x.y1 > eyeLo && x.y0 < eyeHi)
    const inEye = (q: P2) => under(q, 1.3) || atEye.some(x => { const ca = Math.cos(x.angle), sa = Math.sin(x.angle), dx = q[0] - x.c[0], dy = q[1] - x.c[1]; return Math.abs(dx * ca + dy * sa) <= x.hx + 0.12 && Math.abs(-dx * sa + dy * ca) <= x.hy + 0.12 })
    const sight = (q: P2, dir: P2, max: number) => { let d = 0; while (d < max && !inEye([q[0] + dir[0] * (d + 0.05), q[1] + dir[1] * (d + 0.05)])) d += 0.05; return d }
    // the free look the way she looks, from a point (to GLIDE_AHEAD at most)
    const gaze: P2 = [-Math.sin(s.yaw), Math.cos(s.yaw)]
    const ahead = (q: P2) => sight(q, gaze, GLIDE_AHEAD)
    const want = Math.min(GLIDE_AHEAD, ahead(from))
    while (end > 0 && ahead(at(end)) < want - 1e-6) end -= 0.05
    if (end < 0.2) return false
    // she ends where she can look on: at the furthest spot of the way from which a free look of
    // LOOK_CLEAR opens within 60° of her gaze, turning toward it on the way (into an alcove, before
    // a cupboard's doors, she stops short of it rather than stand with her nose at a wall)
    const look = (q: P2, yaw: number) => sight(q, [-Math.sin(yaw), Math.cos(yaw)], LOOK_CLEAR)
    const turnAt = (q: P2, span: number) => {
      let best = { yaw: s.yaw, d: look(q, s.yaw) }
      for (let k = 1; k <= span / 10 && best.d < LOOK_CLEAR; k++) for (const sg of [1, -1]) {
        const y = s.yaw + (sg * k * 10 * Math.PI) / 180, d = look(q, y)
        if (d > best.d + 0.05) best = { yaw: y, d }
        if (d >= LOOK_CLEAR) break
      }
      return best
    }
    let stop = end, yaw1 = s.yaw, found = false
    for (let e = end; e >= 0.2 && !found; e -= 0.1) { const t = turnAt(at(e), 60); if (t.d >= LOOK_CLEAR) { stop = e; yaw1 = t.yaw; found = true } }
    if (!found) yaw1 = turnAt(at(end), 90).yaw
    const line = at(stop)
    // the walk is laid out from the moment the finger lifted: a page busy drawing a slow frame when
    // the tap comes shows her already on her way, never later at the spot
    const now = performance.now()
    const t0 = tap > now - 5000 && tap <= now ? tap : now
    s.glide = { from, to, line, tap, t0, t1: null, yaw0: s.yaw, yaw1 }
    cb.current.onGlide?.({ from, to: line, tap, t0, t1: null })
    return true
  }

  /**
   * A tap on a step of a stair: she walks to the stair's end on her floor (its foot when the step
   * is above her, its head when it is below) and then along the stair to the other floor, as the
   * forward key does. false when the stair is not one she can start on from where she stands.
   */
  const walkStairTo = (q: P2, y: number): boolean => {
    const s = st.current, bb = cb.current.b
    const si = bb.stairs.findIndex(sr => { const lvl = bb.floors[sr.from]?.level ?? 0; return sr.steps.some(step => Math.abs(lvl + step.top - y) < 0.35 && pointInPolygon(q, step.polygon)) })
    if (si < 0) return false
    const sr = bb.stairs[si], n = sr.steps.length, lower = bb.floors[sr.from], upper = bb.floors[sr.to]
    if (!lower || !upper || n < 2) return false
    const mid = (k: number): P2 => { const poly = sr.steps[k].polygon; return [poly.reduce((t, c) => t + c[0], 0) / poly.length, poly.reduce((t, c) => t + c[1], 0) / poly.length] }
    const dir: 1 | -1 = y > s.feet + 0.05 ? 1 : -1
    const now = performance.now()
    // already on it: on she goes
    const here = stairGuide(bb, s.p, s.feet, [0, 1], dir)
    if (here && here.stair === si) { s.glide = undefined; s.auto = { stair: si, dir, to: null, on: true, t0: now, best: Infinity, bestAt: now }; return true }
    // else from the floor at its end: she must stand on that floor, within a short walk of it
    const level = dir > 0 ? lower.level : upper.level
    if (Math.abs(s.feet - level) > 0.05) return false
    const [first, next] = dir > 0 ? [mid(0), mid(1)] : [mid(n - 1), mid(n - 2)]
    const d = Math.hypot(first[0] - next[0], first[1] - next[1]) || 1
    const to: P2 = [first[0] + ((first[0] - next[0]) / d) * 0.55, first[1] + ((first[1] - next[1]) / d) * 0.55]
    if (Math.hypot(to[0] - s.p[0], to[1] - s.p[1]) > 8) return false
    s.glide = undefined
    s.auto = { stair: si, dir, to, on: false, t0: now, best: Infinity, bestAt: now }
    return true
  }

  const glide = useRef(glideTo)
  glide.current = glideTo
  // for browser tests and screenshots (window.__studio.walk): where she stands and looks, and a way to put her somewhere
  useEffect(() => {
    const probe = window.__studio
    if (!probe) return
    const walk = {
      get: () => ({ p: [st.current.p[0], st.current.p[1]] as [number, number], feet: st.current.feet, heading: (((-st.current.yaw * 180) / Math.PI) % 360 + 360) % 360, pitch: (st.current.pitch * 180) / Math.PI }),
      set: (p: [number, number], feet: number, heading: number, pitch = 0) => { st.current = { p: [p[0], p[1]], feet, vy: 0, yaw: (-heading * Math.PI) / 180, pitch: (pitch * Math.PI) / 180 } },
      go: (p: [number, number]) => glide.current(p, performance.now()),
    }
    probe.walk = walk
    return () => { if (probe.walk === walk) delete probe.walk }
  }, [])


  useEffect(() => {
    const el = gl.domElement
    const locked = () => document.pointerLockElement === el
    let drag: { x: number; y: number; moved: number; id: number } | null = null
    const look = (dx: number, dy: number) => {
      const s = st.current
      s.yaw -= dx * 0.0028
      s.pitch = Math.max(-1.35, Math.min(1.35, s.pitch - dy * 0.0028))
    }
    const down = (e: PointerEvent) => {
      if (locked()) { if (e.button === 0) cb.current.onAim(aimRay(new THREE.Vector2(0, 0))); return }
      drag = { x: e.clientX, y: e.clientY, moved: 0, id: e.pointerId }
      el.setPointerCapture(e.pointerId)
    }
    const moveH = (e: PointerEvent) => {
      if (locked()) { look(e.movementX, e.movementY); return }
      if (!drag || drag.id !== e.pointerId) return
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y
      drag.moved += Math.abs(dx) + Math.abs(dy)
      // a finger drags the picture along, as in the orbit view and in map apps; a mouse turns the
      // head the way it moves (mouse-look), as with the pointer locked
      const follow = e.pointerType === 'touch' ? -1 : 1
      look(dx * 1.4 * follow, dy * 1.4 * follow)
      drag.x = e.clientX
      drag.y = e.clientY
    }
    const up = (e: PointerEvent) => {
      if (!drag || drag.id !== e.pointerId) return
      const tap = drag.moved < 6
      drag = null
      if (!tap) return
      if (e.pointerType === 'mouse' && cb.current.pointerLock && el.requestPointerLock) {
        // a click on desktop takes the mouse; selection then happens at the crosshair
        try { const r = el.requestPointerLock() as unknown as Promise<void> | undefined; r?.catch?.(() => undefined) } catch { /* not allowed here */ }
        return
      }
      const rect = el.getBoundingClientRect()
      const hit = aimRay(new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1))
      // the house build: a tap on a stair walks it, to the floor it leads to (a straight glide
      // would cut across its turns, faster than feet climb)
      if (cb.current.tapWalk && hit && hit.data.kind === 'stair' && hit.distance < 25 && walkStairTo([hit.point.x, -hit.point.z], hit.point.y)) return
      // the floor (the ground, a step outdoors) is walked to; anything else is picked
      if (cb.current.tapWalk && hit && hit.normal && hit.normal.y > 0.7 && !['item', 'garden', 'opening'].includes(String(hit.data.kind))
        && Math.abs(hit.point.y - st.current.feet) < 1.2 && hit.distance < 25 && glideTo([hit.point.x, -hit.point.z], e.timeStamp)) return
      cb.current.onAim(hit)
    }
    const kd = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
      keys.current[e.code] = true
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault()
      if (e.code === 'KeyE') cb.current.onInteract(aimRay(new THREE.Vector2(0, 0)))
    }
    const ku = (e: KeyboardEvent) => { keys.current[e.code] = false }
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', moveH)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    window.addEventListener('keydown', kd)
    window.addEventListener('keyup', ku)
    return () => {
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', moveH)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      window.removeEventListener('keydown', kd)
      window.removeEventListener('keyup', ku)
      if (locked()) document.exitPointerLock?.()
    }
  }, [gl, camera, scene]) // eslint-disable-line react-hooks/exhaustive-deps

  useFrame((_, dtRaw) => {
    const s = st.current
    const k = keys.current
    const f = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0) + move.current.f
    // A and D step sideways; the left and right arrows turn, as most people expect of them
    const r = (k.KeyD ? 1 : 0) - (k.KeyA ? 1 : 0) + move.current.s
    // a glide to a tapped spot: any key or button that walks ends it where she is
    const g = s.glide
    if (g && (f || r)) { s.glide = undefined; cb.current.onGlide?.({ from: g.from, to: s.p, tap: g.tap, t0: g.t0, t1: performance.now() }) }
    else if (g) {
      const now = performance.now(), t = Math.min(1, (now - g.t0) / GLIDE_MS), e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2
      s.p = collide([g.from[0] + (g.line[0] - g.from[0]) * e, g.from[1] + (g.line[1] - g.from[1]) * e], RADIUS, s.feet, cb.current.obs)
      if (g.yaw1 !== g.yaw0) s.yaw = g.yaw0 + (g.yaw1 - g.yaw0) * e
      // she got there at t0 + GLIDE_MS, the moment this frame shows (a slow frame only shows it late)
      if (t >= 1) { s.glide = undefined; cb.current.onGlide?.({ from: g.from, to: s.p, tap: g.tap, t0: g.t0, t1: g.t0 + GLIDE_MS }) }
    }
    const turnKeys = (k.ArrowRight ? 1 : 0) - (k.ArrowLeft ? 1 : 0)
    if (turnKeys) s.yaw -= turnKeys * TURN_RATE * Math.min(dtRaw, 0.25)
    const pending = move.current.turn ?? 0
    if (pending) {
      const step = Math.sign(pending) * Math.min(Math.abs(pending), (PAD_TURN_RATE * Math.min(dtRaw, 0.25) * 180) / Math.PI)
      s.yaw -= (step * Math.PI) / 180
      move.current.turn = Math.abs(pending - step) < 1e-3 ? 0 : pending - step
    }
    // yaw 0 looks along plot +y; positive yaw turns left (counter-clockwise)
    const fx = -Math.sin(s.yaw), fy = Math.cos(s.yaw)
    const rx = Math.cos(s.yaw), ry = Math.sin(s.yaw)
    // short steps, so a slow device walks at the same pace without slipping through walls
    const total = Math.min(dtRaw, 0.25)
    const n = Math.max(1, Math.ceil(total / 0.05))
    const dt = total / n
    let p: P2 = s.p
    // a tapped stair is walked by itself; any key or button that walks takes over
    let auto = s.auto
    if (auto && (f || r || s.glide || performance.now() - auto.t0 > 40_000)) { s.auto = undefined; auto = undefined }
    // on a stair, walking forward follows the stair, up or down as she set out, and her gaze turns
    // with it: a winder or a spiral is climbed with the forward key alone
    if (!auto && (!(f > 0 && !r) || s.glide)) onStair.current = null
    for (let i = 0; i < n; i++) {
      const speed = (k.ShiftLeft || k.ShiftRight ? 3.2 : 1.6) * dt
      if (auto) {
        const bb = cb.current.b, sr = bb.stairs[auto.stair]
        const g = stairGuide(bb, p, s.feet, [fx, fy], auto.dir)
        let to: P2 | null = null, pace = STAIR_PACE
        if (g && g.stair === auto.stair) { auto.on = true; to = g.to }
        else if (auto.on) { s.auto = undefined; auto = undefined }
        else if (auto.to) {
          // to the stair's end on this floor, then onto its first step
          if (Math.hypot(auto.to[0] - p[0], auto.to[1] - p[1]) < 0.12) { auto.to = null; auto.best = Infinity; auto.bestAt = performance.now() }
          to = auto.to
          pace = 1.6
        }
        if (auto && !to) { const poly = sr.steps[auto.dir > 0 ? 0 : sr.steps.length - 1].polygon; to = [poly.reduce((t, c) => t + c[0], 0) / poly.length, poly.reduce((t, c) => t + c[1], 0) / poly.length] }
        if (auto && to) {
          const dx = to[0] - p[0], dy = to[1] - p[1], d = Math.hypot(dx, dy) || 1
          p = collide([p[0] + (dx / d) * Math.min(d, pace * dt), p[1] + (dy / d) * Math.min(d, pace * dt)], RADIUS, s.feet, cb.current.obs)
          let da = Math.atan2(-dx, dy) - s.yaw
          da = ((da + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI
          s.yaw += Math.sign(da) * Math.min(Math.abs(da), STAIR_TURN * dt)
          // something in the way before the stair: she stops where she is
          const now = performance.now()
          if (!auto.on) { if (d < auto.best - 0.02) { auto.best = d; auto.bestAt = now } else if (now - auto.bestAt > 1500) { s.auto = undefined; auto = undefined } }
        }
        const target = surfaceHeight(cb.current.b, p, s.feet)
        if (target > s.feet) { s.feet = Math.min(target, s.feet + dt * 2.2); s.vy = 0 }
        else if (target < s.feet) { s.vy -= 9.8 * dt; s.feet = Math.max(target, s.feet + s.vy * dt) }
        else s.vy = 0
        continue
      }
      const g = f > 0 && !r && !s.glide ? stairGuide(cb.current.b, p, s.feet, [fx, fy], onStair.current ? onStair.current.dir : 0) : null
      if (g) {
        if (!onStair.current || onStair.current.stair !== g.stair) onStair.current = { stair: g.stair, dir: g.dir }
        const dx = g.to[0] - p[0], dy = g.to[1] - p[1], d = Math.hypot(dx, dy) || 1
        const step = STAIR_PACE * dt
        p = collide([p[0] + (dx / d) * step, p[1] + (dy / d) * step], RADIUS, s.feet, cb.current.obs)
        if (!turnKeys) {
          let da = Math.atan2(-dx, dy) - s.yaw
          da = ((da + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI
          s.yaw += Math.sign(da) * Math.min(Math.abs(da), STAIR_TURN * dt)
        }
      } else {
        if (onStair.current && f > 0) onStair.current = null
        p = collide([p[0] + (fx * f + rx * r) * speed, p[1] + (fy * f + ry * r) * speed], RADIUS, s.feet, cb.current.obs)
      }
      const target = surfaceHeight(cb.current.b, p, s.feet)
      if (target > s.feet) { s.feet = Math.min(target, s.feet + dt * 2.2); s.vy = 0 }
      else if (target < s.feet) { s.vy -= 9.8 * dt; s.feet = Math.max(target, s.feet + s.vy * dt) }
      else s.vy = 0
    }
    s.p = p
    // her eye rides smoothly over the steps: the feet take each riser, the eye follows them eased
    // (a put-down somewhere else, more than a storey step away, is followed at once)
    // under a low slope she stoops: her eye keeps HEADROOM under the ceiling where she stands on a floor
    const fi = floorAt(cb.current.b, s.feet), fl = cb.current.b.floors[fi]
    const low = fl && Math.abs(fl.level - s.feet) < 0.05 && pointInPolygon(p, fl.outline) ? ceilingAt(cb.current.b, fi, p) - HEADROOM : EYE
    const want = s.feet + Math.max(1.1, Math.min(EYE, low))
    if (eyeY.current == null || Math.abs(want - eyeY.current) > 0.6) eyeY.current = want
    else eyeY.current += (want - eyeY.current) * (1 - Math.exp(-total / EYE_EASE))
    camera.position.set(p[0], eyeY.current, -p[1])
    camera.quaternion.setFromEuler(new THREE.Euler(s.pitch, s.yaw, 0, 'YXZ'))
    const now = performance.now()
    if (now - last.current > 120) {
      last.current = now
      const heading = ((-s.yaw * 180) / Math.PI % 360 + 360) % 360
      cb.current.onState({ p, feet: s.feet, floorIdx: floorAt(cb.current.b, s.feet), heading })
      ray.current.setFromCamera(new THREE.Vector2(0, 0), camera)
      cb.current.onHover(firstHit(ray.current, scene, 12))
    }
  })
  return null
}

/**
 * Hold-to-walk buttons for touch screens, and two buttons that turn 45° at a time. `buttons={4}`
 * (the house build): Framåt, Bakåt, Vänd vänster and Vänd höger, each with its word; the sidesteps
 * are left to the keys. `classes` styles the pad and its buttons from outside.
 */
export function MovePad({ move, buttons = 6, classes }: { move: { current: Move }; buttons?: 4 | 6; classes?: { pad: string; btn: string; arrow?: string } }) {
  const hold = (f: number, sd: number) => ({
    onPointerDown: (e: ReactPointerEvent<HTMLButtonElement>) => { e.currentTarget.setPointerCapture(e.pointerId); move.current = { ...move.current, f, s: sd } },
    onPointerUp: () => { move.current = { ...move.current, f: 0, s: 0 } },
    onPointerCancel: () => { move.current = { ...move.current, f: 0, s: 0 } },
  })
  const turn = (deg: number) => () => { move.current = { ...move.current, turn: (move.current.turn ?? 0) + deg } }
  if (buttons === 4) {
    const c = classes ?? { pad: styles.pad, btn: '' }
    const word = (arrow: string, text: string) => <><span className={c.arrow} aria-hidden="true">{arrow}</span><span>{text}</span></>
    return (
      <div className={c.pad} data-testid="movepad" role="group" aria-label="Gå">
        <button type="button" id="walk-turn-left" className={c.btn} onClick={turn(-45)}>{word('↺', 'Vänd vänster')}</button>
        <button type="button" id="walk-forward" className={c.btn} {...hold(1, 0)}>{word('▲', 'Framåt')}</button>
        <button type="button" id="walk-turn-right" className={c.btn} onClick={turn(45)}>{word('↻', 'Vänd höger')}</button>
        <span aria-hidden="true" />
        <button type="button" id="walk-back" className={c.btn} {...hold(-1, 0)}>{word('▼', 'Bakåt')}</button>
      </div>
    )
  }
  return (
    <div className={styles.pad} data-testid="movepad">
      <button type="button" id="walk-turn-left" className={styles.turnLeft} aria-label="Vrid åt vänster" onClick={turn(-45)}>↺</button>
      <button type="button" className={styles.up} aria-label="Gå framåt" {...hold(1, 0)}>▲</button>
      <button type="button" id="walk-turn-right" className={styles.turnRight} aria-label="Vrid åt höger" onClick={turn(45)}>↻</button>
      <button type="button" className={styles.left} aria-label="Gå åt vänster" {...hold(0, -1)}>◀</button>
      <button type="button" className={styles.down} aria-label="Gå bakåt" {...hold(-1, 0)}>▼</button>
      <button type="button" className={styles.right} aria-label="Gå åt höger" {...hold(0, 1)}>▶</button>
    </div>
  )
}
