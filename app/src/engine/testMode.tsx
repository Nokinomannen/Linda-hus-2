// Test mode and the studio's ready signal, for browser tests and golden screenshots.
//
// `?e2e=1` in the URL pins everything that otherwise changes from day to day or machine to machine:
// the sun's date and hour, the render quality (Låg: no post-processing) and the first-visit guide
// (hidden). Optional overrides: `&date=2026-06-21&hour=14&q=lag|mellan|hog`, and `&lat=59.3&lon=18.1`
// to put the sun over a given place instead of the project's own.
//
// `window.__studio` exists in every build, with or without test mode:
//   ready    true once the scene has drawn a few frames (procedural textures are built on first use)
//   frames   frames drawn so far
//   stats()  mesh count, triangle count and the bounding box of what is visible, for a scene digest
//   camera() position, direction and field of view of the camera
//   render() what the last frame drew: draw calls, triangles (shadow map and post-processing
//            passes included), the programs, geometries and textures alive on the GPU, and the
//            pixel ratio
//   look(position, target) puts the camera at a point looking at another (three.js coordinates:
//            x, height, -y), for screenshots from a chosen spot
//   walk     while walking: get() where she stands and looks, set(p, feet, heading, pitch) to put her
//            somewhere (engine/Walk.tsx)
//   house    the house build only (features/studio/house/useRoomFocus): where she is (Hela huset,
//            a room, walking), the room camera, the cut walls and the veil; see HouseProbe
import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'

export interface TestMode { date: string; hour: number; quality: 'lag' | 'mellan' | 'hog'; place: { lat: number; lon: number } | null }

function read(): TestMode | null {
  try {
    // the query can sit before the hash (hash router) or after the path (browser router)
    const hash = window.location.hash.includes('?') ? window.location.hash.slice(window.location.hash.indexOf('?')) : ''
    const q = new URLSearchParams(window.location.search || hash)
    if (q.get('e2e') !== '1') return null
    const date = /^\d{4}-\d{2}-\d{2}$/.test(q.get('date') ?? '') ? q.get('date')! : '2026-06-21'
    const hour = Number(q.get('hour') ?? '')
    const quality = q.get('q')
    return {
      date,
      hour: q.get('hour') != null && Number.isFinite(hour) ? Math.min(23, Math.max(4, hour)) : 14,
      quality: quality === 'mellan' || quality === 'hog' ? quality : 'lag',
      place: q.get('lat') != null && q.get('lon') != null && Number.isFinite(Number(q.get('lat'))) && Number.isFinite(Number(q.get('lon'))) ? { lat: Number(q.get('lat')), lon: Number(q.get('lon')) } : null,
    }
  } catch {
    return null
  }
}

/** Set once at load; null in normal use. */
export const testMode: TestMode | null = typeof window === 'undefined' ? null : read()

export interface StudioStats { meshes: number; triangles: number; bbox: { min: [number, number, number]; max: [number, number, number] } | null }
export interface StudioProbe {
  ready: boolean
  frames: number
  testMode: TestMode | null
  stats: () => StudioStats
  camera: () => { position: [number, number, number]; direction: [number, number, number]; fov: number | null }
  look: (position: [number, number, number], target: [number, number, number]) => void
  /** with `without`, the frame is drawn once more with the objects of that userData.kind hidden and that frame is reported */
  render: (without?: string) => { calls: number; triangles: number; programs: number; geometries: number; textures: number; pixelRatio: number }
  /** the shader programs compiled so far, by name and a short key (to see what a step compiles) */
  programs: () => string[]
  /** the house build only */
  house?: HouseProbe
  /**
   * While walking (engine/Walk.tsx): where she stands (plan metres), the height of her feet, her
   * heading (degrees clockwise from plan +y) and her head's tilt (degrees, below 0 looks down);
   * `set` puts her somewhere and `go` walks her to a point, for screenshots from a chosen spot and
   * for walking tests.
   */
  walk?: { get: () => { p: [number, number]; feet: number; heading: number; pitch: number }; set: (p: [number, number], feet: number, heading: number, pitch?: number) => void; /** walks to a point as a tap on the floor does (0.8 s, at most 3 m); false when there is no way */ go: (p: [number, number]) => boolean }
}
declare global { interface Window { __studio?: StudioProbe } }

/** What the house build tells the tests: the place, the room in focus and its camera. Rooms by their data name. */
export interface HouseProbe {
  place: 'hus' | 'rum' | 'ga'
  focus: { floor: number; room: string } | null
  orbit: { pivot: [number, number, number]; heading: number; elevation: number; dist: number; fit: number; dMin: number; dMax: number } | null
  /** the pivot on the canvas, in canvas pixels */
  pivotPx: () => { x: number; y: number } | null
  /** the part of the canvas no panel covers, in canvas pixels */
  safeRect: () => { x: number; y: number; w: number; h: number }
  /** ids of the walls cut to knee height */
  cut: string[]
  veil: boolean
  flying: boolean
  sheet: 'add' | 'rooms' | 'settings' | 'more' | 'paint' | null
  dock: 'house' | 'room' | 'selected' | 'swap' | 'colour' | 'nudge' | 'turn' | 'paint' | 'furnish' | 'walk'
  selected: string | null
  toast: string | null
  /** test mode only: '0|Kök' a room, 'hus:0' a whole floor, 'ute:Terrassen' a place outside */
  go?: (key: string) => void
  /** test mode only: turn the room by `deg` over `ms` */
  turn?: (deg: number, ms?: number) => void
  /** test mode only: the cut walls off (to compare the frame rate) and on again */
  cutaway?: (on: boolean) => void
  /** test mode only: where a point of the plan at a height is on screen (client pixels) */
  screenOf?: (p: [number, number], h: number) => [number, number] | null
  /** test mode only: Ovanifrån on or off */
  top?: (on: boolean) => void
  /** test mode only: "Möblera åt mig" for one room ('0|Matsal') */
  furnish?: (key: string) => void
  /** test mode only: the furniture as shown (plan metres), with the room each piece stands in */
  items?: () => { id: string; catalogId?: string; type: string; name: string; at: [number, number]; rot: number; size: [number, number]; floor: number; room: string; elevation: number; height: number }[]
  /** test mode only: how many steps Ångra has (the shown idea's) */
  undoSteps?: () => number
  /** test mode only: when (performance.now()) the last piece was selected, as the tap was handled */
  selectedAt?: () => number
  /** test mode only: what a piece stands in where it is now (engine/placement overlapWhat), or null */
  overlap?: (id: string) => string | null
  /** test mode only: the materials of the house as shown (paint, floors, the outside) */
  materials?: () => Record<string, string>
  /** test mode only: what a tap at a screen point (client px) would hit first: its kind and id */
  hitAt?: (x: number, y: number) => { kind: string; id?: string; y: number } | null
  /** test mode only: the walls round the room in focus, their middle and normal into the room, and whether they are cut */
  roomWalls?: () => { id: string; mid: [number, number]; nIn: [number, number]; level: number; height: number; cut: boolean }[]
  /** test mode only: while walking, where she stands (plan metres), her eye's height and her gaze (heading) */
  walker?: () => { p: [number, number]; eye: number; level: number; heading: number; floor: number; room: string | null } | null
  /** test mode only: every door, whether it stands open, and for one the walk opened the side it swung to (1: its wall's left) and how far (degrees) */
  doors?: () => Record<string, { open: boolean; side?: 1 | -1; angle?: number }>
  /** test mode only: the last glide to a tapped spot (Walk), with its times (performance.now()) */
  glide?: () => { from: [number, number]; to: [number, number]; tap: number; t0: number; t1: number | null } | null
  /** test mode only: the garden's things (the terrace's pieces among them), where they stand */
  garden?: () => { id: string; type: string; at: [number, number]; size: [number, number]; rot: number }[]
}
/** Set by the house build; read through window.__studio.house. */
export const houseProbe: { current: HouseProbe | undefined } = { current: undefined }

const READY_AFTER_FRAMES = 3
const r3 = (v: THREE.Vector3): [number, number, number] => [Math.round(v.x * 100) / 100, Math.round(v.y * 100) / 100, Math.round(v.z * 100) / 100]

/** Inside the Canvas: keeps `window.__studio` up to date. Costs one counter per frame. */
export function Probe() {
  const { scene, camera, get, gl } = useThree()
  const probe = useRef<StudioProbe | null>(null)
  // renderer.info counts across every render call of a frame (shadow map, post-processing passes)
  // and is reset here, at the start of the next one
  const lastFrame = useRef({ calls: 0, triangles: 0 })
  useEffect(() => {
    const p: StudioProbe = {
      get house() { return houseProbe.current },
      ready: false,
      frames: 0,
      testMode,
      stats: () => {
        let meshes = 0, triangles = 0
        const box = new THREE.Box3()
        scene.updateMatrixWorld()
        scene.traverseVisible(o => {
          const m = o as THREE.Mesh
          if (!m.isMesh || !m.geometry || m.userData.noDigest) return
          const g = m.geometry
          const count = (g.index ? g.index.count : g.attributes.position?.count ?? 0) / 3
          const instances = (m as unknown as THREE.InstancedMesh).isInstancedMesh ? (m as unknown as THREE.InstancedMesh).count : 1
          meshes++
          triangles += Math.floor(count) * instances
          // the far ground and the sky would swallow the box: only things of building size count
          if (!g.boundingBox) g.computeBoundingBox()
          const size = g.boundingBox ? g.boundingBox.getSize(new THREE.Vector3()) : null
          if (size && Math.max(size.x, size.y, size.z) < 200 && instances === 1) box.union(g.boundingBox!.clone().applyMatrix4(m.matrixWorld))
        })
        return { meshes, triangles, bbox: box.isEmpty() ? null : { min: r3(box.min), max: r3(box.max) } }
      },
      camera: () => ({
        position: r3(camera.position),
        direction: r3(camera.getWorldDirection(new THREE.Vector3())),
        fov: (camera as THREE.PerspectiveCamera).isPerspectiveCamera ? (camera as THREE.PerspectiveCamera).fov : null,
      }),
      look: (position, target) => {
        const controls = get().controls as unknown as { target?: THREE.Vector3; update?: () => void; maxDistance?: number } | null
        // a view from far above the site may lie beyond the orbit's reach: widen it for this look
        const reach = Math.hypot(position[0] - target[0], position[1] - target[1], position[2] - target[2])
        if (controls && controls.maxDistance !== undefined && controls.maxDistance < reach) controls.maxDistance = reach + 1
        camera.position.set(...position)
        controls?.target?.set(...target)
        camera.lookAt(...target)
        controls?.update?.()
      },
      render: (without?: string) => {
        const hidden: THREE.Object3D[] = []
        if (without) {
          scene.traverse(o => { if (o.userData.kind === without && o.visible) { o.visible = false; hidden.push(o) } })
          gl.render(scene, camera)
        }
        const drawn = without ? { calls: gl.info.render.calls, triangles: gl.info.render.triangles } : lastFrame.current
        const r = { ...drawn, programs: gl.info.programs?.length ?? 0, geometries: gl.info.memory.geometries, textures: gl.info.memory.textures, pixelRatio: gl.getPixelRatio() }
        hidden.forEach(o => { o.visible = true })
        return r
      },
      programs: () => ((gl.info.programs ?? []) as unknown as { name: string; cacheKey: string }[]).map(x => {
        let h = 0
        for (let i = 0; i < x.cacheKey.length; i++) h = (Math.imul(h, 31) + x.cacheKey.charCodeAt(i)) | 0
        return `${x.name}|${(h >>> 0).toString(36)}|${x.cacheKey}`
      }),
    }
    probe.current = p
    window.__studio = p
    return () => { if (window.__studio === p) delete window.__studio }
  }, [scene, camera, get, gl])
  useFrame(() => {
    gl.info.autoReset = false
    lastFrame.current = { calls: gl.info.render.calls, triangles: gl.info.render.triangles }
    gl.info.reset()
    const p = probe.current
    if (!p) return
    p.frames++
    if (!p.ready && p.frames >= READY_AFTER_FRAMES) p.ready = true
  })
  return null
}
