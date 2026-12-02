// The veil of the house build: everything but the room in focus lies under a light limewash, so
// the room stands out and the rest of the house is still there round it. Drawn in screen space with
// the stencil buffer, so it lines up with the room exactly: a closed prism round the room marks the
// pixels whose visible surface lies inside it (counted the z-fail way, which also works with the
// camera inside the prism), and one quad over the whole canvas tints every other pixel. Needs a
// stencil buffer (Canvas gl.stencil, EffectComposer stencilBuffer). The fallback ('floor') lays
// tinted plates on the floors of the other rooms instead, where the stencil route is not available.
// Over the veil, a terracotta line round the room's floor says "you are here".
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { Building, P2 } from './building'
import { offsetPolygon, placeLevel, roomPoly } from './roomCam'
import { TERRACE } from './terrace'

/**
 * The veil's light colour and how much it covers; at dusk and night a dark one. Stronger than the
 * spec's 55 % and 45 %: at those a bright or coloured floor next door (the pink dining room, a sunlit
 * hall) still drew the eye away from a room in shade.
 */
export const VEIL_LIGHT = { color: '#F3ECE0', opacity: 0.7 }
export const VEIL_DARK = { color: '#2B2722', opacity: 0.55 }
/** The line round the room's floor: terracotta, this wide, starting this far in from the walls (m). */
const OUTLINE = { color: '#B5653F', width: 0.14, inset: 0.02, opacity: 0.95 }
const FADE_MS = 250
const noRaycast = () => {}

/** The prism round a room: its outline pushed out by half the wall on each edge and 2 cm, from just under its floor to just over its ceiling. */
export function veilPrism(b: Building, floorIdx: number, room: string): THREE.BufferGeometry | null {
  const f = b.floors[floorIdx]
  const poly = roomPoly(b, floorIdx, room)
  if (!f || !poly) return null
  // per edge: half the thickness of the wall along it (the thickest one there), else 10 cm
  const half = (i: number) => {
    const p = poly[i], q = poly[(i + 1) % poly.length]
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1
    const u: P2 = [(q[0] - p[0]) / L, (q[1] - p[1]) / L], m: P2 = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]
    let t = 0
    for (const w of f.walls) {
      const wl = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]) || 1
      const wu: P2 = [(w.b[0] - w.a[0]) / wl, (w.b[1] - w.a[1]) / wl]
      if (Math.abs(wu[0] * u[1] - wu[1] * u[0]) > 0.06) continue
      const s = (m[0] - w.a[0]) * wu[0] + (m[1] - w.a[1]) * wu[1], off = (m[0] - w.a[0]) * -wu[1] + (m[1] - w.a[1]) * wu[0]
      if (s < -0.05 || s > wl + 0.05 || Math.abs(off) > w.thickness / 2 + 0.08) continue
      t = Math.max(t, w.thickness)
    }
    return (t || 0.2) / 2 + 0.02
  }
  const out = offsetPolygon(poly, half)
  const shape = new THREE.Shape(out.map(p => new THREE.Vector2(p[0], p[1])))
  // the terrace has no ceiling: what stands on it (a parasol) is under the prism all the same
  const outdoor = room === TERRACE && floorIdx === b.entry
  const level = placeLevel(b, floorIdx, room)
  const h = (outdoor ? 3 : f.ceilingHeight) + 0.06
  const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false, curveSegments: 1 })
  // the shape lies in plan (x, y) and is pushed along z: turn it so z is up and plan y is −z
  g.rotateX(-Math.PI / 2)
  g.translate(0, level - 0.01, 0)
  // positions only, like the quad's triangle: with the same attributes they share a shader program
  g.deleteAttribute('normal')
  g.deleteAttribute('uv')
  return g
}

/** The band round a room's floor, just inside its walls, a little above the floor. */
export function outlineBand(b: Building, floorIdx: number, room: string): THREE.BufferGeometry | null {
  const f = b.floors[floorIdx]
  const poly = roomPoly(b, floorIdx, room)
  if (!f || !poly) return null
  const outer = offsetPolygon(poly, -OUTLINE.inset), inner = offsetPolygon(poly, -(OUTLINE.inset + OUTLINE.width))
  const shape = new THREE.Shape(outer.map(p => new THREE.Vector2(p[0], p[1])))
  shape.holes.push(new THREE.Path(inner.map(p => new THREE.Vector2(p[0], p[1]))))
  const g = new THREE.ShapeGeometry(shape)
  g.rotateX(-Math.PI / 2)
  g.translate(0, placeLevel(b, floorIdx, room) + 0.015, 0)
  // positions only: the same shader program as the prism's passes
  g.deleteAttribute('normal')
  g.deleteAttribute('uv')
  return g
}

/** Three points in one: drawn while no room is in focus, so the veil's shader programs are built at load, not at the first room. */
const warmGeometry = (() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3)); return g })()

/** One triangle over the whole canvas, in clip space. */
const quadGeometry = (() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); return g })()
/** The same faces turned inside out (the winding reversed), for the pass over the prism's back faces. */
function insideOut(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const c = g.clone()
  if (c.index) {
    const a = c.index.array as ArrayLike<number> & { [i: number]: number }
    for (let i = 0; i < a.length; i += 3) { const t = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = t }
    c.index.needsUpdate = true
  } else {
    const p = c.getAttribute('position')
    for (let i = 0; i < p.count; i += 3) for (let k = 0; k < 3; k++) { const t = p.getComponent(i + 1, k); p.setComponent(i + 1, k, p.getComponent(i + 2, k)); p.setComponent(i + 2, k, t) }
    p.needsUpdate = true
  }
  return c
}

/** The veil over everything but one room. `on` fades it in and out over 250 ms. */
export function RoomVeil({ b, floorIdx, room, on, color, opacity, mode = 'stencil' }: { b: Building; floorIdx: number; room: string | null; on: boolean; color: string; opacity: number; mode?: 'stencil' | 'floor' }) {
  const prism = useMemo(() => {
    const g = room != null && mode === 'stencil' ? veilPrism(b, floorIdx, room) : null
    return g ? { front: g, back: insideOut(g) } : null
  }, [b.floors, floorIdx, room, mode]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { prism?.front.dispose(); prism?.back.dispose() }, [prism])
  const band = useMemo(() => (room != null ? outlineBand(b, floorIdx, room) : null), [b.floors, floorIdx, room]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => band?.dispose(), [band])
  const mats = useMemo(() => {
    // z-fail: a back face behind what is drawn counts up, a front face behind it counts down; what
    // is left is 1 where the visible surface lies inside the prism. Both passes are one basic
    // material that differs only in what no shader depends on (the stencil, the colour writes), so
    // the prism costs one shader program and the quad one more; the back faces are drawn as the
    // front faces of a turned-out copy rather than with BackSide, which would compile a third.
    const basic = (o: THREE.MeshBasicMaterialParameters) => new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false, fog: false, ...o })
    const mark = (op: THREE.StencilOp) => basic({
      colorWrite: false, depthTest: true,
      stencilWrite: true, stencilFunc: THREE.AlwaysStencilFunc, stencilRef: 0, stencilFuncMask: 0xff, stencilWriteMask: 0xff,
      stencilFail: THREE.KeepStencilOp, stencilZFail: op, stencilZPass: THREE.KeepStencilOp,
    })
    const veil = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color) }, uOpacity: { value: 0 } },
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'uniform vec3 uColor; uniform float uOpacity; void main() { gl_FragColor = vec4(uColor, uOpacity);\n#include <colorspace_fragment>\n}',
      transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
      stencilWrite: true, stencilFunc: THREE.EqualStencilFunc, stencilRef: 0, stencilFuncMask: 0xff, stencilWriteMask: 0,
      stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.KeepStencilOp,
    })
    const plate = basic({ color, opacity: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
    const line = basic({ color: OUTLINE.color, opacity: 0, depthTest: true, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })
    return { back: mark(THREE.IncrementWrapStencilOp), front: mark(THREE.DecrementWrapStencilOp), veil, plate, line }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { mats.back.dispose(); mats.front.dispose(); mats.veil.dispose(); mats.plate.dispose(); mats.line.dispose() }, [mats])
  useEffect(() => { mats.veil.uniforms.uColor.value.set(color); mats.plate.color.set(color) }, [color, mats])
  // the plates of the fallback: the floors of the other rooms of the floor, 5 mm up
  const plates = useMemo(() => {
    if (mode !== 'floor' || room == null) return null
    const f = b.floors[floorIdx]
    if (!f) return null
    const shapes = f.rooms.filter(r => r.name !== room && r.polygon && r.polygon.length > 2).map(r => new THREE.Shape(r.polygon!.map(p => new THREE.Vector2(p[0], p[1]))))
    if (!shapes.length) return null
    const g = new THREE.ShapeGeometry(shapes)
    g.rotateX(-Math.PI / 2)
    g.translate(0, f.level + 0.005, 0)
    return g
  }, [b.floors, floorIdx, room, mode]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => plates?.dispose(), [plates])

  const fade = useRef({ v: 0, from: 0, at: 0, want: 0 })
  const group = useRef<THREE.Group>(null)
  useFrame(() => {
    const s = fade.current, want = on && room != null ? 1 : 0
    if (want !== s.want) { s.want = want; s.from = s.v; s.at = performance.now() }
    if (s.v !== want) s.v = s.from + (want - s.from) * Math.min(1, (performance.now() - s.at) / FADE_MS)
    mats.veil.uniforms.uOpacity.value = opacity * s.v
    mats.plate.opacity = opacity * s.v
    mats.line.opacity = OUTLINE.opacity * s.v
    if (group.current) group.current.visible = s.v > 0.001
  })
  if (room == null) {
    // nothing to veil yet: the programs are built now, with what the frame really renders into
    return mode === 'stencil'
      ? <group userData={{ kind: 'veil' }}>
        <mesh geometry={warmGeometry} material={mats.front} raycast={noRaycast} frustumCulled={false} userData={{ noDigest: true }} />
        <mesh geometry={warmGeometry} material={mats.veil} raycast={noRaycast} frustumCulled={false} userData={{ noDigest: true }} />
      </group>
      : null
  }
  return (
    <group ref={group} visible={false} userData={{ kind: 'veil' }}>
      {prism && <>
        <mesh geometry={prism.back} material={mats.back} renderOrder={9990} raycast={noRaycast} frustumCulled={false} userData={{ noDigest: true }} />
        <mesh geometry={prism.front} material={mats.front} renderOrder={9991} raycast={noRaycast} frustumCulled={false} userData={{ noDigest: true }} />
        <mesh geometry={quadGeometry} material={mats.veil} renderOrder={9992} raycast={noRaycast} frustumCulled={false} userData={{ noDigest: true }} />
      </>}
      {plates && <mesh geometry={plates} material={mats.plate} renderOrder={9992} raycast={noRaycast} userData={{ noDigest: true }} />}
      {band && <mesh geometry={band} material={mats.line} renderOrder={9993} raycast={noRaycast} frustumCulled={false} userData={{ noDigest: true }} />}
    </group>
  )
}
