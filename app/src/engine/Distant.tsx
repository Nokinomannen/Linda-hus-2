// The far view (SceneDistant): a ring of hills round the site, single mountains behind it, a lake or
// the sea with its islands, kilometres away. Cheap enough for a phone: one low-poly land mesh in
// polar rings round the site, one water mesh, unlit-style shaders that light themselves from the sky
// (lighting.ts skyState) and fade into its haze by distance, and no shadows.
//
// The camera's far plane is 3 km, so everything beyond R0 is pulled towards the eye along its line
// of sight in the vertex shader (a homothety about the eye, point by point): it looks exactly as far
// away as it is, but is drawn inside the far plane, behind everything near. The earth's curvature
// (with the usual refraction) lowers far things too. Shapes, colours and the scattered houses are
// illustration; positions and heights come from the project's DistantView.
import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { SceneDistant } from './siteScene'
import { pointInPolygon } from './building'
import { skyState } from './lighting'
import { noise, rng } from './noise'

type P2 = [number, number]

/** Up to R0 metres from the eye nothing moves; beyond, distances are squeezed to end before R1. */
const R0 = 1400, R1 = 2850

const VERT = /* glsl */ `
uniform float uR0, uR1;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vCol;
varying float vDist;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vec3 d = w.xyz - cameraPosition;
  float r = length(d.xz);
  // the earth's curvature with refraction (k = 0.13): 0.87 / (2 * 6371 km)
  w.y -= r * r * 6.83e-8;
  d = w.xyz - cameraPosition;
  float dist = length(d);
  float squeezed = dist < uR0 ? dist : uR0 + (uR1 - uR0) * (1.0 - exp(-(dist - uR0) / (uR1 - uR0)));
  vec3 p = cameraPosition + d * (squeezed / max(dist, 1e-3));
  vWorld = w.xyz;
  vDist = dist;
  vNormal = normalize(mat3(modelMatrix) * normal);
  #ifdef USE_COLOR
  vCol = color;
  #else
  vCol = vec3(1.0);
  #endif
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`

const HAZE = /* glsl */ `
uniform vec3 uSun, uSunDir, uFill, uHaze;
uniform float uVis;
vec3 haze(vec3 c, float dist) {
  // Koschmieder: contrast falls to 2 % at the visibility
  float f = 1.0 - exp(-3.912 * dist / uVis);
  return mix(c, uHaze, f);
}`

const LAND_FRAG = /* glsl */ `
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vCol;
varying float vDist;
${HAZE}
void main() {
  vec3 n = normalize(vNormal);
  vec3 c = vCol * (uSun * max(dot(n, uSunDir), 0.0) * 0.3183 + uFill);
  gl_FragColor = vec4(haze(c, vDist), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

const WATER_FRAG = /* glsl */ `
uniform vec3 uWater, uSky;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vCol;
varying float vDist;
${HAZE}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  vec2 q = vWorld.xz;
  // gentle patches: wind on the water and shallower, greener water along the shore
  float big = vnoise(q / 900.0) * 0.6 + vnoise(q / 260.0) * 0.4;
  float small = vnoise(q / 35.0);
  vec3 body = uWater * (0.86 + 0.22 * big + 0.05 * small);
  vec3 lit = body * (uSun * max(uSunDir.y, 0.0) * 0.3183 + uFill);
  vec3 v = normalize(vWorld - cameraPosition);
  float cosT = clamp(-v.y, 0.0, 1.0);
  float fres = 0.02 + 0.98 * pow(1.0 - cosT, 5.0);
  vec3 c = mix(lit, uSky, fres * 0.85);
  // the sun's glitter
  vec3 rv = reflect(v, vec3(0.0, 1.0, 0.0));
  float g = pow(max(dot(rv, uSunDir), 0.0), 300.0) * (0.6 + 0.8 * small);
  c += uSun * g * 0.04;
  gl_FragColor = vec4(haze(c, vDist), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

function uniforms(vis: number) {
  return {
    uR0: { value: R0 }, uR1: { value: R1 },
    uSun: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uFill: { value: new THREE.Color() }, uHaze: { value: new THREE.Color() },
    uVis: { value: vis },
  }
}

/** Degrees clockwise from north to a unit vector in the frame (north is northDeg clockwise from +y). */
function bearingDir(bearingDeg: number, northDeg: number): P2 {
  const a = ((bearingDeg + northDeg) * Math.PI) / 180
  return [Math.sin(a), Math.cos(a)]
}

const norm360 = (a: number) => ((a % 360) + 360) % 360

/** The hill ring at a bearing: crest distance, z, wood and houses, interpolated round the ring. */
function ringAt(hills: SceneDistant['hills'], bearing: number) {
  if (hills.length === 1) return hills[0]
  const b = norm360(bearing)
  let i = hills.findIndex(h => norm360(h.bearingDeg) > b)
  if (i < 0) i = 0
  const h1 = hills[i], h0 = hills[(i - 1 + hills.length) % hills.length]
  const b0 = norm360(h0.bearingDeg), span = norm360(norm360(h1.bearingDeg) - b0) || 360
  const t = norm360(b - b0) / span
  const l = (x: number, y: number) => x + (y - x) * t
  return { bearingDeg: b, distance: l(h0.distance, h1.distance), z: l(h0.z, h1.z), wooded: l(h0.wooded, h1.wooded), houses: l(h0.houses, h1.houses) }
}

const smooth = (t: number) => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x) }

const WOOD = new THREE.Color('#3d5131'), OLIVE = new THREE.Color('#66704a'), FIELD = new THREE.Color('#7f7b58'), SHORE = new THREE.Color('#8a8763')
// islands are dense holm oak and pine, darker than the hills behind them (photo 10.webp): one colour
// from the waterline to the top. From the north shore the islands show their shaded side, which the
// photo shows slate blue in the haze, about rgb(84, 123, 166) for Polvese at 7 km; a pale shore rim
// (as on the hills) blended into the island's visible slope made it read grey-green and pale.
const ISLAND = new THREE.Color('#0e2a4a')
const WALL = new THREE.Color('#d8cbb0'), ROOF = new THREE.Color('#a8603f')

interface Built { land: THREE.BufferGeometry; water: THREE.BufferGeometry | null }

/**
 * The land: polar rings round `centre` from `start` metres out, the height on each ray rising from
 * the shore (or from the site's own ground at `start`) to the crest of the ring and falling slowly
 * behind it, the peaks as cones on top, and the islands as humps. Water is level; the land under
 * it lies a few metres lower, so the shore is where the land comes out of the water.
 */
function build(d: SceneDistant, centre: P2, start: number, groundAt: (p: P2) => number): Built {
  const water = d.water
  const low = water ? water.z : 0
  const isWater = (p: P2) => !!water && pointInPolygon(p, water.outline) && !d.islands.some(i => pointInPolygon(p, i.outline))
  const far = Math.max(...d.hills.map(h => h.distance * 1.6), ...d.peaks.map(p => p.distance + p.radius), start * 2)
  const NB = 240, NR = 60
  const ratio = Math.pow(far / start, 1 / (NR - 1))
  const pos = new Float32Array(NB * NR * 3), col = new Float32Array(NB * NR * 3)
  const peaks = d.peaks.map(p => { const u = bearingDir(p.bearingDeg, d.northDeg); return { at: [centre[0] + u[0] * p.distance, centre[1] + u[1] * p.distance] as P2, z: p.z, r: p.radius } })
  const rand = rng(7)
  const houses: THREE.BufferGeometry[] = []
  const c = new THREE.Color()
  for (let i = 0; i < NB; i++) {
    const bearing = (i * 360) / NB
    const ring = ringAt(d.hills, bearing)
    const u = bearingDir(bearing, d.northDeg)
    let foot = start, footZ = groundAt([centre[0] + u[0] * start, centre[1] + u[1] * start]), wet = false, shore = false
    for (let k = 0; k < NR; k++) {
      const r = start * Math.pow(ratio, k)
      const p: P2 = [centre[0] + u[0] * r, centre[1] + u[1] * r]
      let h: number
      const inWater = isWater(p)
      if (inWater) { h = low - 6; wet = true }
      else {
        if (wet) { foot = r / Math.sqrt(ratio); footZ = low; wet = false; shore = true }
        if (r <= ring.distance) {
          const t = (r - foot) / Math.max(1, ring.distance - foot)
          // concave near the shore, rounded at the top
          h = footZ + (ring.z - footZ) * smooth(Math.pow(Math.max(0, t), 0.8))
        } else h = Math.max(low + 2, ring.z - (r - ring.distance) * 0.03)
        const relief = Math.max(0, h - low)
        h += relief * (0.16 * noise(p[0] / 900, p[1] / 900) + 0.07 * noise(p[0] / 260, p[1] / 260, 3))
        if (r > foot + 30 && h < low + 1.5) h = low + 1.5
      }
      for (const pk of peaks) {
        const t = 1 - Math.hypot(p[0] - pk.at[0], p[1] - pk.at[1]) / pk.r
        if (t > 0) h = Math.max(h, low + (pk.z - low) * Math.pow(t, 1.4) * (1 + 0.08 * noise(p[0] / 1500, p[1] / 1500, 9)))
      }
      // the first rings lie under the edge of the site's own ground
      if (k < 2) h -= 2
      const j = (i * NR + k) * 3
      pos[j] = p[0]; pos[j + 1] = h; pos[j + 2] = -p[1]
      // colour: wood and olive groves on the slopes, fields lower down, a pale strip along the shore
      const n = noise(p[0] / 400, p[1] / 400, 5) * 0.5 + 0.5
      const above = h - low
      c.copy(FIELD).lerp(OLIVE, smooth(above / 40)).lerp(WOOD, smooth(ring.wooded * (0.45 + n)))
      if (shore && above < 6) c.lerp(SHORE, 0.6)
      col[j] = c.r; col[j + 1] = c.g; col[j + 2] = c.b
      // scattered houses on the slopes facing the site, nearer ones only
      if (!inWater && k > 1 && ring.houses > 0 && r < 7000 && r > foot && r < ring.distance && rand() < ring.houses * 0.35 && houses.length < 700) {
        // along the ring only, where the slope is the vertex's own; sunk a little into it
        const side = (rand() - 0.5) * 0.6 * (2 * Math.PI * r / NB)
        houses.push(house([p[0] + u[1] * side, p[1] - u[0] * side], h - 4, rand))
      }
    }
  }
  const idx: number[] = []
  for (let i = 0; i < NB; i++) {
    const i1 = (i + 1) % NB
    for (let k = 0; k < NR - 1; k++) {
      const a = i * NR + k, b = i1 * NR + k
      idx.push(a, b, a + 1, b, b + 1, a + 1)
    }
  }
  let land = new THREE.BufferGeometry()
  land.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  land.setAttribute('color', new THREE.BufferAttribute(col, 3))
  land.setIndex(idx)
  land.computeVertexNormals()
  const parts = [land, ...d.islands.map((i, n) => island(i.outline, low, i.top, n)), ...houses]
  land = mergeGeometries(parts, false) ?? land
  parts.forEach(g => g !== land && g.dispose())
  const wg = water ? waterGeometry(water.outline, water.z + 0.05, centre) : null
  return { land, water: wg }
}

/**
 * The water surface: the outline triangulated, then split until no triangle is long for its distance
 * from the centre (a fifth of it, at least 40 m). The squeeze towards the eye bends straight lines,
 * so a long thin triangle from the shore below the house to the far side would lift the water near
 * the house; small ones follow the level surface.
 */
function waterGeometry(outline: P2[], z: number, centre: P2) {
  const tris = THREE.ShapeUtils.triangulateShape(outline.map(p => new THREE.Vector2(p[0], p[1])), [])
  const pts: P2[] = outline.map(p => [p[0], p[1]])
  const mid = new Map<number, number>()
  const midpoint = (a: number, b: number) => {
    const key = a < b ? a * 1e6 + b : b * 1e6 + a
    let m = mid.get(key)
    if (m === undefined) { m = pts.length; pts.push([(pts[a][0] + pts[b][0]) / 2, (pts[a][1] + pts[b][1]) / 2]); mid.set(key, m) }
    return m
  }
  const len = (a: number, b: number) => Math.hypot(pts[a][0] - pts[b][0], pts[a][1] - pts[b][1])
  const far = (a: number) => Math.hypot(pts[a][0] - centre[0], pts[a][1] - centre[1])
  const out: number[] = []
  const stack: [number, number, number][] = tris.map(t => [t[0], t[1], t[2]])
  while (stack.length) {
    const [a, b, c] = stack.pop()!
    const limit = Math.max(40, 0.2 * Math.min(far(a), far(b), far(c)))
    const ab = len(a, b), bc = len(b, c), ca = len(c, a)
    const m = Math.max(ab, bc, ca)
    if (m <= limit || out.length > 600_000) { out.push(a, b, c); continue }
    // split the longest edge
    if (m === ab) { const x = midpoint(a, b); stack.push([a, x, c], [x, b, c]) }
    else if (m === bc) { const x = midpoint(b, c); stack.push([a, b, x], [a, x, c]) }
    else { const x = midpoint(c, a); stack.push([a, b, x], [x, b, c]) }
  }
  const pos = new Float32Array(pts.length * 3), nrm = new Float32Array(pts.length * 3)
  pts.forEach((p, i) => { pos.set([p[0], z, -p[1]], i * 3); nrm[i * 3 + 1] = 1 })
  // facing up whichever way the outline winds
  for (let t = 0; t < out.length; t += 3) {
    const A = pts[out[t]], B = pts[out[t + 1]], C = pts[out[t + 2]]
    if ((B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]) < 0) { const x = out[t + 1]; out[t + 1] = out[t + 2]; out[t + 2] = x }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3))
  g.setIndex(out)
  return g
}

/** An island: its outline just under the water, a ring two thirds of the way in, and the top. */
function island(outline: P2[], low: number, top: number, seed: number) {
  const cx = outline.reduce((s, p) => s + p[0], 0) / outline.length, cy = outline.reduce((s, p) => s + p[1], 0) / outline.length
  const n = outline.length
  const pos: number[] = [], col: number[] = []
  const rand = rng(31 + seed)
  const put = (x: number, y: number, h: number, colour: THREE.Color) => { pos.push(x, h, -y); col.push(colour.r, colour.g, colour.b) }
  for (let i = 0; i < n; i++) {
    const p = outline[i]
    const s = 0.55 + 0.15 * rand()
    put(p[0], p[1], low - 1.5, ISLAND)
    put(cx + (p[0] - cx) * s, cy + (p[1] - cy) * s, low + (top - low) * (0.6 + 0.2 * rand()), ISLAND)
  }
  put(cx, cy, top, ISLAND)
  const idx: number[] = []
  for (let i = 0; i < n; i++) {
    const a = 2 * i, b = 2 * ((i + 1) % n)
    idx.push(a, b, a + 1, b, b + 1, a + 1, a + 1, b + 1, 2 * n)
  }
  // the ring may wind either way; make every face look up
  for (let t = 0; t < idx.length; t += 3) {
    const A = idx[t] * 3, B = idx[t + 1] * 3, C = idx[t + 2] * 3
    const ux = pos[B] - pos[A], uz = pos[B + 2] - pos[A + 2], vx = pos[C] - pos[A], vz = pos[C + 2] - pos[A + 2]
    if (uz * vx - ux * vz < 0) { const x = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = x }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

/** A small house far away: a light box with a terracotta top, turned at random. */
function house(at: P2, base: number, rand: () => number) {
  const w = 8 + rand() * 8, dpt = 7 + rand() * 4, h = 9 + rand() * 4
  const g = new THREE.BoxGeometry(w, h, dpt)
  g.translate(0, h / 2, 0)
  g.rotateY(rand() * Math.PI)
  g.translate(at[0], base, -at[1])
  const pos = g.attributes.position, nrm = g.attributes.normal
  const col = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) { const c = nrm.getY(i) > 0.5 ? ROOF : WALL; col.set([c.r, c.g, c.b], i * 3) }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.deleteAttribute('uv')
  return g
}

/**
 * Draws the far view. `centre` is where the rings are centred (the plot), `start` how far out the
 * land begins (beyond the site's own ground), `groundAt` the site's ground height there.
 */
export function Distant({ d, centre, start, groundAt }: { d: SceneDistant; centre: P2; start: number; groundAt: (p: P2) => number }) {
  const built = useMemo(() => build(d, centre, start, groundAt), [d, centre[0], centre[1], start, groundAt]) // eslint-disable-line react-hooks/exhaustive-deps
  const mats = useMemo(() => {
    const land = new THREE.ShaderMaterial({ name: 'distant:land', vertexShader: VERT, fragmentShader: LAND_FRAG, uniforms: uniforms(d.visibility), vertexColors: true, fog: false })
    const wu = { ...uniforms(d.visibility), uWater: { value: new THREE.Color(d.water?.color ?? '#5f8fb3') }, uSky: { value: new THREE.Color() } }
    const water = new THREE.ShaderMaterial({
      name: 'distant:water', vertexShader: VERT, fragmentShader: WATER_FRAG, uniforms: wu, fog: false,
      // a hair in front of the ground that lies at the same level along the shore near the site
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
    })
    return { land, water }
  }, [d.visibility, d.water?.color])
  useEffect(() => () => { built.land.dispose(); built.water?.dispose() }, [built])
  useEffect(() => () => { mats.land.dispose(); mats.water.dispose() }, [mats])
  useFrame(() => {
    for (const m of [mats.land, mats.water]) {
      const u = m.uniforms
      ;(u.uSun.value as THREE.Color).setRGB(...skyState.sun)
      ;(u.uSunDir.value as THREE.Vector3).set(...skyState.sunDir).normalize()
      ;(u.uFill.value as THREE.Color).setRGB(...skyState.fill)
      // the haze: the horizon with a little of the sky's blue in it
      const [hr, hg, hb] = skyState.horizon, [zr, zg, zb] = skyState.zenith
      ;(u.uHaze.value as THREE.Color).setRGB(hr * 0.8 + zr * 0.2, hg * 0.8 + zg * 0.2, hb * 0.8 + zb * 0.2)
    }
    const [hr, hg, hb] = skyState.horizon, [zr, zg, zb] = skyState.zenith
    ;(mats.water.uniforms.uSky.value as THREE.Color).setRGB(hr * 0.7 + zr * 0.3, hg * 0.7 + zg * 0.3, hb * 0.7 + zb * 0.3)
  })
  return (
    <group renderOrder={900}>
      <mesh geometry={built.land} material={mats.land} frustumCulled={false} raycast={() => null} />
      {built.water && <mesh geometry={built.water} material={mats.water} frustumCulled={false} raycast={() => null} />}
    </group>
  )
}
