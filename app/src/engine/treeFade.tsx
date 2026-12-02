// Trees that give way: near the eye a whole tree dissolves (fully gone when the eye is within
// FADE_NEAR of its crown or under it, whole again beyond FADE_FAR), and while she orbits the house, trees between the camera and the house dissolve
// where they would cover it. Trunk, limbs and crown fade together, as one object: how much of a tree
// is kept is worked out in the vertex shader from the tree's anchor (its foot and its height), the
// same for every part of it, never from where a fragment is; so a bare trunk is never left standing
// where its crown has gone. The fragment shader only does a screen-door (ordered dither) discard
// against that value, fixed on the screen, so nothing is sorted or blended, every tree stays in its
// instanced draw call, and each program is compiled once: walking and orbiting only change uniform
// values. Shadows are cast as before (the shadow pass has its own depth material): a faded tree keeps
// its whole shadow, trunk and crown.
//
// The anchor is two vertex attributes: `treeAnchor` (TREE_ANCHOR), xyz the tree's foot in the mesh's
// own coordinates and w its height, and `treeReach` (TREE_REACH), the crown's radius. On an
// instanced mesh they are instanced attributes, one per instance (treeAnchored); on a plain mesh,
// one per vertex with the same value throughout (anchorWhole). A negative height marks a part that
// never fades (a bush drawn with the trees' lobes).
//
// Off (the uniforms' `on` = 0) a patched material draws exactly as an unpatched one; the studio turns
// it on in the gift build only (TreeFade below), so the product's samples and golden screenshots are
// untouched.
import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'

/** With the eye this close to a tree's crown, or under it, the tree is gone (m). */
export const FADE_NEAR = 2
/** With the eye this far from a tree's crown, the tree is whole (m). */
export const FADE_FAR = 8

/** The vertex attribute with a tree's foot (x, y, z) and height; height < 0: never fades. */
export const TREE_ANCHOR = 'treeAnchor'
/** The vertex attribute with a tree's reach: the radius of its crown. */
export const TREE_REACH = 'treeReach'

/**
 * A tree's anchor: its foot (x, y, z in the mesh's own coordinates), its height (< 0: never fades)
 * and the radius of its crown.
 */
export type TreeAnchor = readonly [number, number, number, number, number]

/**
 * Shared by every patched material, by reference. fade: (near, far, on, sharp); house: the middle
 * of the house in three.js coordinates and the radius round the line of sight to it that is kept
 * clear (w = 0: off).
 */
export const treeFadeUniforms = {
  uTreeFade: { value: new THREE.Vector4(FADE_NEAR, FADE_FAR, 0, 0) },
  uTreeHouse: { value: new THREE.Vector4(0, 0, 0, 0) },
}

// How much of the tree is kept (0 gone, 1 whole), from its anchor alone: the same for all its parts.
const KEEP = /* glsl */ `attribute vec4 treeAnchor;
attribute float treeReach;
uniform vec4 uTreeFade;
uniform vec4 uTreeHouse;
varying float vTreeKeep;
float treeKeep() {
  if (uTreeFade.z < 0.5 || treeAnchor.w < 0.0) return 1.0;
  vec3 foot = (modelMatrix * vec4(treeAnchor.xyz, 1.0)).xyz;
  float top = foot.y + treeAnchor.w, reach = max(treeReach, 0.0);
  vec3 e = cameraPosition;
  // the eye's distance to the tree: to a cylinder as wide as its crown, from its foot to its top.
  // Under the crown it is 0, beside the tree the distance across the ground to the crown's edge,
  // above it also the height over its top
  float keep = smoothstep(uTreeFade.x, uTreeFade.y, length(vec2(max(length(e.xz - foot.xz) - reach, 0.0), e.y - clamp(e.y, foot.y, top))));
  if (uTreeHouse.w > 0.0) {
    // the line of sight from the eye to the middle of the house, seen from above
    vec2 s = uTreeHouse.xz - e.xz;
    float t = dot(foot.xz - e.xz, s) / max(dot(s, s), 1e-4);
    float tc = clamp(t, 0.0, 1.0);
    // the tree from it: its crown's edge across the ground, and up or down from where the line passes
    float line = mix(e.y, uTreeHouse.y, tc);
    float off = length(vec2(max(length(foot.xz - e.xz - s * tc) - reach, 0.0), line - clamp(line, foot.y, top)));
    // only what stands between the eye and the house, not what is behind it or round the eye
    float between = smoothstep(0.0, 0.08, t) * (1.0 - smoothstep(0.85, 1.0, t));
    keep = min(keep, 1.0 - between * (1.0 - smoothstep(uTreeHouse.w * 0.7, uTreeHouse.w * 1.2, off)));
  }
  // sharp (the house build's room and floor views, which stand still): a tree is whole or gone,
  // never left as a sparse grid of dots, which looks like dirt on the screen
  if (uTreeFade.w > 0.5) keep = step(0.5, keep);
  return keep;
}
void main() {
  vTreeKeep = treeKeep();`

const DISCARD = /* glsl */ `uniform vec4 uTreeFade;
varying float vTreeKeep;
// 4 x 4 ordered dither: a threshold in (0, 1) per pixel, fixed on the screen
float treeDither(vec2 p) {
  ivec2 q = ivec2(mod(p, 4.0));
  int i = q.x + q.y * 4;
  int b[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(b[i]) + 0.5) / 16.0;
}
void main() {
  if (uTreeFade.z > 0.5 && vTreeKeep < treeDither(gl_FragCoord.xy)) discard;`

const patched = new WeakSet<THREE.Material>()

/** Whether a material dissolves with its tree (fadeTrees). */
export const fadesWithTree = (m: THREE.Material) => patched.has(m)

/**
 * Makes a material dissolve with its tree, near the eye and in the line of sight to the house (see
 * above). Every mesh drawn with it carries the tree's anchor (treeAnchored, anchorWhole); all parts
 * of one tree carry the same one. Idempotent; returns the material.
 */
export function fadeTrees<T extends THREE.Material>(m: T): T {
  if (patched.has(m)) return m
  patched.add(m)
  const prev = m.onBeforeCompile
  m.onBeforeCompile = (sh, r) => {
    prev?.call(m, sh, r)
    if (sh.fragmentShader.includes('uTreeFade')) return
    sh.uniforms.uTreeFade = treeFadeUniforms.uTreeFade
    sh.uniforms.uTreeHouse = treeFadeUniforms.uTreeHouse
    sh.vertexShader = sh.vertexShader.replace('void main() {', KEEP)
    sh.fragmentShader = sh.fragmentShader.replace('void main() {', DISCARD)
  }
  const key = m.customProgramCacheKey.bind(m)
  m.customProgramCacheKey = () => `${key()}|treefade`
  m.needsUpdate = true
  return m
}

/**
 * A copy of an instanced mesh's geometry with one anchor per instance (the geometry itself is often
 * shared by several instanced meshes, so it is left alone). Dispose the copy with the mesh.
 */
export function treeAnchored(geometry: THREE.BufferGeometry, anchors: readonly TreeAnchor[]): THREE.BufferGeometry {
  const g = geometry.clone()
  const a = new Float32Array(anchors.length * 4), r = new Float32Array(anchors.length)
  anchors.forEach((v, i) => { a.set(v.slice(0, 4), i * 4); r[i] = v[4] })
  g.setAttribute(TREE_ANCHOR, new THREE.InstancedBufferAttribute(a, 4))
  g.setAttribute(TREE_REACH, new THREE.InstancedBufferAttribute(r, 1))
  return g
}

/** Gives a plain mesh's geometry one anchor for every vertex: the mesh's origin, `height` tall, its crown `reach` wide each way. */
export function anchorWhole(geometry: THREE.BufferGeometry, height: number, reach: number): THREE.BufferGeometry {
  const n = geometry.getAttribute('position').count
  const a = new Float32Array(n * 4)
  for (let i = 0; i < n; i++) a[i * 4 + 3] = height
  geometry.setAttribute(TREE_ANCHOR, new THREE.BufferAttribute(a, 4))
  geometry.setAttribute(TREE_REACH, new THREE.BufferAttribute(new Float32Array(n).fill(reach), 1))
  return geometry
}

/**
 * White vertex colours for a trunk's geometry: drawn with `vertexColors` and its colour per
 * instance, it shares the shader program of the crowns, which have vertex colours, instead of
 * adding one of its own.
 */
export function whiteVertices(g: THREE.BufferGeometry): THREE.BufferGeometry {
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).fill(1), 3))
  return g
}

/**
 * Keeps the uniforms in step with the studio: `on` in the gift build; the line of sight to the
 * house is kept clear only while orbiting, from her first drag of the orbit on (as the neighbours
 * in the way are hidden, Village.tsx useKeepInView), so a view nobody has touched shows every
 * tree. `house`: the middle of the house (three.js coordinates) and `radius`, about half its width.
 */
/**
 * `clear` (the house build's room and floor views): the line of sight is kept clear from the
 * start, and a tree is either whole or gone; `house` is then the room in focus, when there is one.
 */
export function TreeFade({ on, walking, house, radius, clear = false }: { on: boolean; walking: boolean; house: [number, number, number]; radius: number; clear?: boolean }) {
  const controls = useThree(s => s.controls) as unknown as THREE.EventDispatcher<{ start: object }> | null
  const dragged = useRef(false)
  useEffect(() => {
    dragged.current = false
    if (!controls?.addEventListener) return
    const on = () => { dragged.current = true }
    controls.addEventListener('start', on)
    return () => controls.removeEventListener('start', on)
  }, [controls])
  // off again when the studio goes (another project, or the product)
  useEffect(() => () => { treeFadeUniforms.uTreeFade.value.z = 0; treeFadeUniforms.uTreeHouse.value.w = 0 }, [])
  useFrame(() => {
    const f = treeFadeUniforms.uTreeFade.value, h = treeFadeUniforms.uTreeHouse.value
    f.z = on ? 1 : 0
    f.w = on && clear && !walking ? 1 : 0
    h.set(house[0], house[1], house[2], on && !walking && (dragged.current || clear) ? radius : 0)
  })
  return null
}
