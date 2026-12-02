// How the 3D view is rendered: quality levels, a procedural sky that also lights the scene (no
// downloads), the sun with a shadow frustum fitted to what is being looked at, lamps at night,
// exposure that adapts between inside and outside, and post-processing (AO, bloom, tone mapping).
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Bloom, EffectComposer, N8AO, SMAA, ToneMapping } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'
import * as THREE from 'three'
import { pointInPolygon, type Building, type P2 } from './building'
import { ceilingLamps, facadeLamps } from './House'
import { lightsOn, nightLift, shadowCasters, skyState, store } from './lighting'
import { sunPosition, sunVector } from '../core/geometry/sun'
import { testMode } from './testMode'
import { setGlassReflection, setOutdoorEnvironment, setSurfaceDetail, setTextureAnisotropy, syncSurfaceDetail } from './textures'

// ---------- quality ----------
export type Quality = 'hog' | 'mellan' | 'lag'
export type Setting = Quality | 'auto'

const QUALITY_KEY = 'nya-huset:3d-kvalitet'
const LABEL: Record<Quality, string> = { hog: 'Hög', mellan: 'Mellan', lag: 'Låg' }

interface Profile {
  /** upper limit for the device pixel ratio */
  dpr: number
  shadowMap: number
  /** PCF filter radius in shadow-map texels; three's PCF dithers its five taps per pixel, so a wide radius on a coarse map looks stippled */
  shadowRadius: number
  /** ambient occlusion samples and denoise taps, always at full resolution: half resolution leaves cloudy smudges on plain walls */
  ao: { samples: number; denoise: number } | null
  /** post-processing at all; without it the renderer tone-maps and the context's MSAA smooths edges */
  post: boolean
  /** image-based light from the sky (reflections, soft fill); without it a hemisphere light stands in */
  ibl: boolean
  /** distance haze */
  fog: boolean
  /** anisotropic texture filtering */
  aniso: number
  /** normal and roughness maps on the surfaces (textures.ts) */
  detail: boolean
}
const TOUCH = (() => { try { return window.matchMedia?.('(pointer: coarse)').matches ?? false } catch { return false } })()
const PROFILE: Record<Quality, Profile> = {
  hog: { dpr: 2, shadowMap: 4096, shadowRadius: 2.5, ao: { samples: 16, denoise: 8 }, post: true, ibl: true, fog: true, aniso: 8, detail: true },
  mellan: { dpr: 1.5, shadowMap: 2048, shadowRadius: 2, ao: { samples: 8, denoise: 4 }, post: true, ibl: true, fog: true, aniso: 4, detail: true },
  // a phone's screen is small and dense: 1.5 keeps edges and shadows sharp, and useAutoTune drops it to 1 if that is too slow
  lag: { dpr: TOUCH ? 1.5 : 1, shadowMap: 2048, shadowRadius: 1.5, ao: null, post: false, ibl: false, fog: false, aniso: 4, detail: false },
}
const ORDER: Quality[] = ['hog', 'mellan', 'lag']

/** The GPU's name, where the browser tells it (a throwaway context, released at once). */
function gpuName() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2')
    if (!gl) return ''
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    const name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '')
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return name
  } catch { return '' }
}

/**
 * Phones and small high-density touch screens start on Låg, tablets and integrated Intel graphics on
 * Mellan, everything else on Hög. Software rendering (no usable GPU) starts on Låg.
 */
function autoQuality(): Quality {
  try {
    const gpu = gpuName()
    if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(gpu)) return 'lag'
    const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false
    const short = Math.min(window.screen?.width ?? 1280, window.screen?.height ?? 800)
    if (short < 820 && (coarse || window.devicePixelRatio > 2)) return 'lag'
    if (coarse || /intel.*\b(u?hd) graphics/i.test(gpu)) return 'mellan'
  } catch { /* no screen info: assume a desktop */ }
  return 'hog'
}

function readSetting(): Setting {
  // test mode fixes the level, so the frame-rate tuning cannot change it in the middle of a test
  if (testMode) return testMode.quality
  try {
    const v = localStorage.getItem(QUALITY_KEY)
    if (v === 'hog' || v === 'mellan' || v === 'lag') return v
  } catch { /* storage blocked */ }
  return 'auto'
}

const qualityStore = store<Setting>(readSetting())

// Auto starts from the device guess and steps down if the frame rate stays low (see useAutoTune);
// below Låg, a phone's pixel ratio drops to 1. A step down is remembered for the next visits, but not
// for good: after a few visits that ran with plenty to spare, the next one tries one step up again,
// the full pixel ratio before the level above (one slow session, say on battery saver, should not
// keep the view on Låg).
const AUTO_KEY = 'nya-huset:3d-auto'
const GOOD_VISITS = 3
interface AutoMemo { q: Quality; good: number; lowDpr: boolean }
function readMemo(): AutoMemo | null {
  try {
    const raw = localStorage.getItem(AUTO_KEY)
    if (!raw) return null
    // older pages stored the bare level
    const v = (raw.startsWith('{') ? JSON.parse(raw) : { q: raw, good: 0 }) as Partial<AutoMemo>
    return v.q && ORDER.includes(v.q) ? { q: v.q, good: Number(v.good) || 0, lowDpr: v.lowDpr === true } : null
  } catch { return null }
}
function writeMemo(m: AutoMemo | null) {
  try { if (m) localStorage.setItem(AUTO_KEY, JSON.stringify(m)); else localStorage.removeItem(AUTO_KEY) } catch { /* storage blocked */ }
}
function readAuto(): { q: Quality; lowDpr: boolean } {
  const guess = autoQuality()
  const memo = readMemo()
  const below = memo && (ORDER.indexOf(memo.q) > ORDER.indexOf(guess) || (memo.q === guess && memo.lowDpr))
  if (!memo || !below) return { q: guess, lowDpr: false }
  if (memo.good < GOOD_VISITS) return memo
  // time to try one step up; a slow start steps down again within seconds
  if (memo.lowDpr) {
    writeMemo(memo.q === guess ? null : { q: memo.q, good: 0, lowDpr: false })
    return { q: memo.q, lowDpr: false }
  }
  const up = ORDER[ORDER.indexOf(memo.q) - 1]
  writeMemo(up === guess ? null : { q: up, good: 0, lowDpr: false })
  return { q: up, lowDpr: false }
}
const startAuto = readAuto()
const autoStore = store<Quality>(startAuto.q)
// Låg's own fallback, used in auto mode only: the phone pixel ratio drops to 1 when even Låg is slow
const lowDpr = store(startAuto.lowDpr)
function lowerAuto(toLowest: boolean) {
  const i = ORDER.indexOf(autoStore.get())
  if (i >= ORDER.length - 1) {
    if (PROFILE.lag.dpr > 1 && !lowDpr.get()) { lowDpr.set(true); writeMemo({ q: 'lag', good: 0, lowDpr: true }) }
    return
  }
  const next = toLowest ? 'lag' : ORDER[i + 1]
  autoStore.set(next)
  writeMemo({ q: next, good: 0, lowDpr: false })
}
/** This visit ran well at a remembered lower step: count it towards trying the step above. */
let countedGood = false
function goodVisit() {
  if (countedGood) return
  countedGood = true
  const memo = readMemo()
  if (memo && memo.q === autoStore.get() && memo.lowDpr === lowDpr.get()) writeMemo({ ...memo, good: memo.good + 1 })
}

export function chooseQuality(s: Setting) {
  try {
    if (s === 'auto') localStorage.removeItem(QUALITY_KEY)
    else localStorage.setItem(QUALITY_KEY, s)
  } catch { /* storage blocked: the choice lasts until reload */ }
  qualityStore.set(s)
}

const resolve = (s: Setting): Quality => (s === 'auto' ? autoStore.get() : s)
const dprOf = (q: Quality, low: boolean) => (q === 'lag' && low ? 1 : PROFILE[q].dpr)

// The pixel ratio also follows the frame rate, at every level: it starts at 1.5 at most (a dense
// screen at 2 has 78 % more pixels to shade, and ambient occlusion works on every one of them),
// steps down a quarter at a time towards 1 while frames are slow, and back up towards the level's
// own limit while they are quick. Test mode keeps the level's ratio, so screenshots do not change.
const DPR_START = 1.5
const DPR_STEP = 0.25
const dprLimit = store<number>(DPR_START)
/** a ratio that was too slow is not tried again in this visit, so the view does not seesaw */
let dprCeiling = Infinity

export function useQuality() {
  const setting = useSyncExternalStore(qualityStore.subscribe, qualityStore.get)
  const auto = useSyncExternalStore(autoStore.subscribe, autoStore.get)
  return { setting, auto, quality: setting === 'auto' ? auto : setting }
}

/** Pixel-ratio range for <Canvas dpr>; Effects applies the same range when the quality changes. */
export const renderDpr = (): [number, number] => [1, effectiveDpr(qualityStore.get(), resolve(qualityStore.get()), lowDpr.get(), dprLimit.get())]
function effectiveDpr(setting: Setting, q: Quality, low: boolean, limit: number) {
  const own = dprOf(q, setting === 'auto' && low)
  return testMode ? own : Math.min(own, limit)
}

/** Toolbar select for the render quality. */
export function QualitySelect() {
  const { setting, auto } = useQuality()
  return (
    <label className="field inline quality" title="Låg är snabbast. Auto väljer efter skärmen och sänker nivån om bilden går trögt.">
      <span>Bildkvalitet</span>
      <select id="quality" value={setting} onChange={e => chooseQuality(e.target.value as Setting)}>
        <option value="auto">Auto ({LABEL[auto]})</option>
        <option value="hog">Hög</option>
        <option value="mellan">Mellan</option>
        <option value="lag">Låg</option>
      </select>
    </label>
  )
}

// ---------- sky ----------
interface SkyLook { zenith: THREE.Color; horizon: THREE.Color; ground: THREE.Color; glow: THREE.Color; sun: THREE.Color; sunIntensity: number }

// Linear radiance by sun elevation. The reference site is flat and by the sea, so the sky is hazy and bright
// towards the horizon. The values are chosen by eye; only their ratios matter after exposure.
const KEYS: [number, [number, number, number], [number, number, number], [number, number, number], [number, number, number]][] = [
  // elevation, zenith, horizon, ground, sun glow
  // ground: light bounced off sunlit sand and grass, which is what lights ceilings and soffits
  [-14, [0.005, 0.008, 0.018], [0.008, 0.011, 0.02], [0.002, 0.0025, 0.003], [0, 0, 0]],
  [-5, [0.02, 0.03, 0.07], [0.11, 0.08, 0.08], [0.015, 0.014, 0.013], [0.2, 0.08, 0.03]],
  [1, [0.1, 0.16, 0.32], [0.7, 0.45, 0.3], [0.14, 0.12, 0.1], [1.2, 0.5, 0.16]],
  [9, [0.2, 0.32, 0.6], [0.85, 0.74, 0.6], [0.36, 0.33, 0.27], [0.9, 0.55, 0.28]],
  [24, [0.27, 0.46, 0.85], [0.88, 0.92, 0.96], [0.5, 0.48, 0.41], [0.55, 0.45, 0.32]],
  [60, [0.25, 0.46, 0.9], [0.92, 0.96, 1.0], [0.56, 0.54, 0.47], [0.45, 0.42, 0.36]],
]

/** The sky as light: much less saturated than it looks, so white rooms and shaded roofs do not turn blue. */
function lightingLook(l: SkyLook): SkyLook {
  const grey = (c: THREE.Color) => { const y = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; return c.clone().lerp(new THREE.Color(y, y, y), 0.8) }
  return { ...l, zenith: grey(l.zenith), horizon: grey(l.horizon), ground: grey(l.ground) }
}

function skyLook(elevation: number): SkyLook {
  const e = THREE.MathUtils.clamp(elevation, KEYS[0][0], KEYS[KEYS.length - 1][0])
  let k = 0
  while (k < KEYS.length - 2 && KEYS[k + 1][0] < e) k++
  const [e0, z0, h0, g0, s0] = KEYS[k], [e1, z1, h1, g1, s1] = KEYS[k + 1]
  const t = (e - e0) / (e1 - e0)
  const mix = (a: [number, number, number], b: [number, number, number]) => new THREE.Color(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t)
  const warm = THREE.MathUtils.smoothstep(elevation, 2, 22)
  return {
    zenith: mix(z0, z1), horizon: mix(h0, h1), ground: mix(g0, g1), glow: mix(s0, s1),
    sun: new THREE.Color(1, 0.62 + 0.34 * warm, 0.38 + 0.52 * warm),
    sunIntensity: 7 * THREE.MathUtils.smoothstep(elevation, -1, 18),
  }
}

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position + cameraPosition, 1.0);
  gl_Position.z = gl_Position.w; // on the far plane, behind everything
}`
const SKY_FRAG = /* glsl */ `
uniform vec3 uSun, uZenith, uHorizon, uGround, uGlow, uDisc;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float up = clamp(d.y, 0.0, 1.0);
  vec3 sky = mix(uHorizon, uZenith, smoothstep(0.0, 0.75, pow(up, 0.7)));
  float c = max(dot(d, uSun), 0.0);
  sky += uGlow * (0.3 * pow(c, 3.0) + 0.7 * pow(c, 20.0)) * (1.0 - 0.7 * up);
  sky += uDisc * smoothstep(0.99988, 0.99994, c);
  vec3 col = mix(sky, uGround, smoothstep(0.0, 0.06, -d.y));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

function skyMaterial() {
  return new THREE.ShaderMaterial({
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    uniforms: {
      uSun: { value: new THREE.Vector3(0, 1, 0) },
      uZenith: { value: new THREE.Color() },
      uHorizon: { value: new THREE.Color() },
      uGround: { value: new THREE.Color() },
      uGlow: { value: new THREE.Color() },
      uDisc: { value: new THREE.Color() },
    },
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  })
}

function setSky(m: THREE.ShaderMaterial, look: SkyLook, sunDir: THREE.Vector3, disc: number) {
  const u = m.uniforms
  ;(u.uSun.value as THREE.Vector3).copy(sunDir)
  ;(u.uZenith.value as THREE.Color).copy(look.zenith)
  ;(u.uHorizon.value as THREE.Color).copy(look.horizon)
  ;(u.uGround.value as THREE.Color).copy(look.ground)
  ;(u.uGlow.value as THREE.Color).copy(look.glow)
  ;(u.uDisc.value as THREE.Color).copy(look.sun).multiplyScalar(look.sunIntensity * disc)
}

/**
 * Prefiltered environment from the same sky, for reflections and soft fill light. It is rebuilt when
 * the sun has moved a few degrees, a short moment after the slider stops.
 */
function useSkyEnvironment(look: SkyLook, sunDir: THREE.Vector3, elevation: number, azimuth: number, envIntensity: number, enabled: boolean) {
  const gl = useThree(s => s.gl)
  const scene = useThree(s => s.scene)
  const key = `${Math.round(elevation / 2)}|${Math.round(azimuth / 10)}`
  const latest = useRef({ look, sunDir })
  latest.current = { look, sunDir }
  const env = useRef<THREE.WebGLRenderTarget | null>(null)
  const kit = useMemo(() => {
    const s = new THREE.Scene()
    const m = skyMaterial()
    s.add(new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), m))
    return { scene: s, m, pmrem: new THREE.PMREMGenerator(gl) }
  }, [gl])
  useEffect(() => () => {
    kit.scene.traverse(o => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose() })
    kit.m.dispose()
  }, [kit])

  useEffect(() => {
    if (!enabled) {
      scene.environment = null
      setOutdoorEnvironment(null)
      env.current?.dispose()
      env.current = null
      return
    }
    const run = () => {
      // the disc is dimmed in the environment: its energy already comes from the directional light
      setSky(kit.m, lightingLook(latest.current.look), latest.current.sunDir, 0.4)
      const rt = kit.pmrem.fromScene(kit.scene, 0, 0.1, 100, { size: 128 })
      const old = env.current
      env.current = rt
      scene.environment = rt.texture
      setOutdoorEnvironment(rt.texture)
      old?.dispose()
    }
    // the first one immediately, later ones once the slider has settled
    if (!env.current) { run(); return }
    const t = window.setTimeout(run, 120)
    return () => window.clearTimeout(t)
  }, [key, kit, scene, enabled])

  useEffect(() => { scene.environmentIntensity = envIntensity }, [scene, envIntensity])

  useEffect(() => () => {
    scene.environment = null
    setOutdoorEnvironment(null)
    env.current?.dispose()
    env.current = null
    kit.pmrem.dispose()
  }, [kit, scene])
}

// ---------- sun ----------
const UP = new THREE.Vector3(0, 1, 0)
/** the walking fill light inside (SunLight indoorFill): no fall-off with distance, so a wall close by
 * is not lit brighter than one across the room, only according to how it faces the eye */
const FILL_INTENSITY = 1.1
/** the sky and ground light without image-based light */
const HEMI = Math.PI * 0.75
const MOON = new THREE.Vector3(0.25, 0.75, 0.6).normalize()

/** Sun, sky, image-based light and haze; the shadow frustum hugs the plot, or the house when walking. */
export function SunLight({ date, hour, b, walking, indoorFill = false }: {
  date: string; hour: number; b: Building; walking: boolean
  /**
   * Without corner shading (Låg) the rooms are lit evenly by the sky and every wall, the ceiling and
   * the floor come out the same grey. With this a soft light a little above and to the left of the
   * eye goes along when walking inside: surfaces facing her come out lighter than those seen
   * slantwise, so the corners and the line between wall and ceiling show. It casts no shadow and
   * adds no draw call. Only the gift build asks for it, so the product's reference pictures stay.
   */
  indoorFill?: boolean
}) {
  const { quality } = useQuality()
  const profile = PROFILE[quality]
  const fillOn = indoorFill && !profile.ao
  const fill = useRef<THREE.PointLight>(null)
  const hemiLight = useRef<THREE.HemisphereLight>(null)
  const fillAt = useMemo(() => new THREE.Vector3(), [])
  const { elevation, azimuth } = sunPosition(date, hour, testMode?.place ?? b.geo)
  const [x, y, up] = sunVector(Math.max(elevation, -6), azimuth, b.northDeg)
  const dir = useMemo(() => new THREE.Vector3(x, up, -y).normalize(), [x, y, up])
  const look = useMemo(() => skyLook(elevation), [elevation])
  const dark = elevation < 2
  // after sunset the same light becomes a faint moon high in the south, so the garden stays readable
  const lightDir = dark ? MOON : dir
  const day = THREE.MathUtils.smoothstep(elevation, -6, 10)
  // interior surfaces and furniture see the sky through the scene at a lower level than the facade
  // and the garden do (textures.ts gives those their own copy at full strength)
  useSkyEnvironment(look, dir, elevation, azimuth, 0.7, profile.ibl)

  useEffect(() => { lightsOn.set(dark) }, [dark])
  useEffect(() => () => lightsOn.set(false), [])

  const scene = useThree(s => s.scene)
  const gl = useThree(s => s.gl)
  const hemi = useMemo(() => { const l = lightingLook(look); return { sky: l.zenith.clone().lerp(l.horizon, 0.5), ground: l.ground } }, [look])
  const dome = useMemo(() => skyMaterial(), [])
  useEffect(() => () => dome.dispose(), [dome])
  setSky(dome, look, dir, 1)
  {
    // the far view lights itself from the same sky (Distant.tsx)
    const k = dark ? 0.25 : look.sunIntensity, sc = dark ? new THREE.Color('#9fb6ff') : look.sun
    const ld = dark ? MOON : dir
    skyState.horizon = [look.horizon.r, look.horizon.g, look.horizon.b]
    skyState.zenith = [look.zenith.r, look.zenith.g, look.zenith.b]
    skyState.sun = [sc.r * k, sc.g * k, sc.b * k]
    skyState.sunDir = [ld.x, ld.y, ld.z]
    skyState.fill = [hemi.sky.r * 0.75, hemi.sky.g * 0.75, hemi.sky.b * 0.75]
  }
  const fog = useMemo(() => new THREE.FogExp2('#ffffff', 0.0028), [])
  fog.color.copy(look.horizon)
  useEffect(() => {
    scene.fog = profile.fog ? fog : null
    return () => { scene.fog = null }
  }, [scene, fog, profile.fog])

  const light = useRef<THREE.DirectionalLight>(null)
  const plotBox = useMemo(() => {
    const pts = [...b.plot, ...b.footprint]
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1])
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }
  }, [b.plot, b.footprint])

  // a new map size needs a new shadow map
  useEffect(() => {
    const l = light.current
    if (!l) return
    l.shadow.mapSize.set(profile.shadowMap, profile.shadowMap)
    l.shadow.map?.dispose()
    l.shadow.map = null
  }, [profile.shadowMap])

  // what the shadow frustum was last fitted to, and the state of the casters at the last check
  const fit = useRef({ key: [] as number[], count: -1, sum: 0, next: 0, moving: false, seen: -1 })
  const corner = useMemo(() => new THREE.Vector3(), [])
  const exposure = useRef(0.8)
  useFrame(({ camera }, dt) => {
    const l = light.current
    if (!l) return
    const cam = camera.position
    const plan: P2 = [cam.x, -cam.z]
    const inside = walking && pointInPolygon(plan, b.footprint)

    // the region whose shadows matter: the plot and its edges, the house when inside, or the
    // walker's surroundings outside (snapped to 4 m so the map does not crawl while walking)
    let r: { x0: number; x1: number; y0: number; y1: number }
    if (!walking) r = { x0: plotBox.x0 - 7, x1: plotBox.x1 + 7, y0: plotBox.y0 - 7, y1: plotBox.y1 + 7 }
    else if (inside) r = { x0: b.bbox.minX - 2.5, x1: b.bbox.maxX + 2.5, y0: b.bbox.minY - 2.5, y1: b.bbox.maxY + 2.5 }
    else {
      const sx = Math.round(plan[0] / 4) * 4, sy = Math.round(plan[1] / 4) * 4
      r = { x0: Math.min(sx - 12, b.bbox.minX - 1), x1: Math.max(sx + 12, b.bbox.maxX + 1), y0: Math.min(sy - 12, b.bbox.minY - 1), y1: Math.max(sy + 12, b.bbox.maxY + 1) }
    }
    const key = [r.x0, r.x1, r.y0, r.y1, lightDir.x, lightDir.y, lightDir.z, profile.shadowMap, profile.shadowRadius]
    if (key.some((v, i) => v !== fit.current.key[i])) {
      fit.current.key = key
      const target = new THREE.Vector3((r.x0 + r.x1) / 2, 0, -(r.y0 + r.y1) / 2)
      l.position.copy(target).addScaledVector(lightDir, 80)
      l.target.position.copy(target)
      l.target.updateMatrixWorld()
      l.updateMatrixWorld()
      const sc = l.shadow.camera
      sc.position.copy(l.position)
      sc.up.copy(UP)
      sc.lookAt(target)
      sc.updateMatrixWorld()
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity
      for (const px of [r.x0, r.x1]) for (const py of [r.y0, r.y1]) for (const h of [b.ground, Math.max(9, b.levels.ridge + 0.5)]) {
        corner.set(px, h, -py).applyMatrix4(sc.matrixWorldInverse)
        x0 = Math.min(x0, corner.x); x1 = Math.max(x1, corner.x)
        y0 = Math.min(y0, corner.y); y1 = Math.max(y1, corner.y)
        z0 = Math.min(z0, corner.z); z1 = Math.max(z1, corner.z)
      }
      sc.left = x0; sc.right = x1; sc.bottom = y0; sc.top = y1
      // reach towards the sun for casters outside the region (trees, neighbours, the roof)
      sc.near = Math.max(0.5, -z1 - 30)
      sc.far = -z0 + 2
      sc.updateProjectionMatrix()
      const texel = Math.max(x1 - x0, y1 - y0) / profile.shadowMap
      l.shadow.normalBias = texel * 1.6
      l.shadow.bias = -0.012 / (sc.far - sc.near)
      l.shadow.radius = profile.shadowRadius
      l.shadow.needsUpdate = true
    }
    // the shadow map is redrawn only when something that casts a shadow has moved, appeared or gone
    // (doors swinging, edits, furniture, hidden floors), which in a still overview is almost never.
    // Looking for that means visiting every object, so it is done a few times a second, and every
    // frame while something is moving.
    l.shadow.autoUpdate = false
    const f = fit.current, now = performance.now()
    const bumped = shadowCasters.version !== f.seen
    if (bumped || f.moving || now >= f.next) {
      f.seen = shadowCasters.version
      f.next = now + 250
      let sum = 0, count = 0
      scene.traverseVisible(o => {
        if (!o.castShadow || !(o as THREE.Mesh).isMesh) return
        const e = o.matrixWorld.elements
        sum += e[12] * 1.31 + e[13] * 1.73 + e[14] * 1.13 + e[0] * 0.71 + e[2] * 0.97 + e[8] * 0.37 + (o as THREE.Mesh).geometry.id * 0.013
        count++
      })
      const changed = count !== f.count || Math.abs(sum - f.sum) > 1e-5
      if (changed) {
        f.count = count
        f.sum = sum
        l.shadow.needsUpdate = true
      }
      f.moving = changed || bumped
    }

    // eye adaptation: brighter inside than out, and brighter at night. Without image-based light the
    // hemisphere light reaches indoors at full strength, so the rooms need less lifting. Indoors at
    // night the lamps light the rooms, so the night lift is smaller there.
    const base = inside ? (profile.ibl ? 1.55 : 1.2) : walking ? 0.85 : 0.8
    const lift = 1 + (inside ? 0.35 : 1.1) * (1 - day)
    exposure.current += (base * lift - exposure.current) * Math.min(1, dt * 2.5)
    gl.toneMappingExposure = exposure.current
    nightLift.value = Math.max(1, exposure.current / base)
    setGlassReflection(inside ? 0.25 : 1)

    const fl = fill.current
    if (fl) {
      // 30 cm up and 40 cm to the left of the eye, so a wall straight ahead is not lit flat
      fillAt.set(-0.4, 0.3, 0.1).applyQuaternion(camera.quaternion).add(cam)
      fl.position.copy(fillAt)
      const want = inside ? FILL_INTENSITY : 0
      fl.intensity += (want - fl.intensity) * Math.min(1, dt * 4)
      if (Math.abs(fl.intensity - want) < 1e-3) fl.intensity = want
      // the sky's share gives way by as much, so the rooms are no brighter than before
      if (hemiLight.current) hemiLight.current.intensity = HEMI * (1 - 0.3 * (fl.intensity / FILL_INTENSITY))
    }
  })

  return (
    <>
      {/* drawn last among the opaque objects (after the surroundings too, whose groups have their own
          order), so only the pixels nothing else covers run its shader */}
      <group renderOrder={1000}>
        <mesh material={dome} frustumCulled={false} raycast={() => null}>
          <sphereGeometry args={[100, 48, 24]} />
        </mesh>
      </group>
      <directionalLight
        ref={light}
        intensity={dark ? 0.25 : look.sunIntensity}
        color={dark ? '#9fb6ff' : look.sun}
        castShadow
        shadow-mapSize={[profile.shadowMap, profile.shadowMap]}
      />
      {/* without image-based light, the sky and the ground still light the shadows */}
      {!profile.ibl && <hemisphereLight ref={hemiLight} args={[hemi.sky, hemi.ground, HEMI]} />}
      {/* always there while it may be needed, at zero outside: a light that comes and goes would
          rebuild every material's shader each time she steps in or out */}
      {fillOn && <pointLight ref={fill} intensity={0} decay={0} distance={0} color="#fff4e6" />}
    </>
  )
}

// ---------- lamps ----------
interface Spot { x: number; y: number; z: number; k: number }

/**
 * One light per room for the plan views, floor by floor: over the room's ceiling lamps, or over the
 * room itself where it has none (upstairs under the slopes). Bigger rooms get a stronger one, so a
 * large open plan is not darker at its far end than a small bedroom.
 */
function planLights(b: Building, lamps: ReturnType<typeof ceilingLamps>): Spot[][] {
  return b.floors.map((f, fi) => f.rooms.filter(r => !r.outdoor && !r.addition).map(r => {
    const own = lamps.filter(l => l.floorIdx === fi && l.room === r.name && (!r.polygon || pointInPolygon(l.at, r.polygon)))
    const at: P2 = own.length
      ? [own.reduce((s, l) => s + l.at[0], 0) / own.length, own.reduce((s, l) => s + l.at[1], 0) / own.length]
      : r.polygon ? [r.polygon.reduce((s, p) => s + p[0], 0) / r.polygon.length, r.polygon.reduce((s, p) => s + p[1], 0) / r.polygon.length] : r.at
    return { x: at[0], y: f.level + 2, z: -at[1], k: THREE.MathUtils.clamp(1.6 + 0.09 * (r.area ?? 10), 2.4, 4.4) }
  }))
}

/**
 * Point lights for the lamps at night. They cast no shadows, so they would light the facade and the
 * garden through walls and floors. When walking or in the overview, a few of them follow the camera
 * (one per room would be too slow there): to the nearest ceiling lamps inside, and to the nearest
 * facade lamps outside and in the overview of the whole house, where the rooms show through their
 * lit windows (House.tsx). A plan view shows a whole floor open to the sky, so there every room of
 * that floor gets one.
 */
export function RoomLights({ b, on, walking, roof, plan }: { b: Building; on: boolean; walking: boolean; roof: boolean; plan: number | null }) {
  const lamps = useMemo(() => ceilingLamps(b), [b])
  const facade = useMemo(() => facadeLamps(b), [b])
  const perRoom = useMemo(() => planLights(b, lamps), [b, lamps])
  // the same number on either floor, so switching between the plan views does not recompile every material
  const planN = Math.max(0, ...perRoom.map(r => r.length))
  const N = 5
  const refs = useRef<(THREE.PointLight | null)[]>([])
  const last = useRef({ t: -Infinity, at: new THREE.Vector3() })
  // a new mode places them at once; otherwise a few times a second is enough
  useEffect(() => { last.current.t = -Infinity }, [on, walking, roof, lamps, plan])
  useFrame(({ camera }) => {
    if (!on || plan != null) return
    const c = camera.position, l = last.current
    const now = performance.now()
    // a jump (a new start point) moves them at once too
    if (now - l.t < 150 && c.distanceTo(l.at) < 1) return
    l.t = now
    l.at.copy(c)
    const outside = walking ? !pointInPolygon([c.x, -c.z], b.footprint) : roof
    // outside the nearest facade lamps; inside the nearest ceiling lamps, half a metre under the
    // ceiling so the ceiling round a lamp is not burnt out, with the floor difference counting extra
    // so the lights stay on the walker's floor
    const spots: Spot[] = outside
      ? facade.map(m => ({ x: m.light[0], y: m.y, z: -m.light[1], k: 2.2 }))
      : lamps.map(m => ({ x: m.at[0], y: m.y - 0.5, z: -m.at[1], k: m.kind === 'spot' ? 3.2 : 2.8 }))
    const order = spots
      .map((m, i) => ({ i, d: Math.hypot(m.x - c.x, m.z - c.z) + (outside ? 0 : Math.abs(m.y + 0.5 - 1.2 - c.y) * 3) }))
      .sort((p, q) => p.d - q.d)
    refs.current.forEach((p, k) => {
      const m = spots[order[k]?.i]
      if (!p) return
      if (!m) { p.intensity = 0; return }
      p.position.set(m.x, m.y, m.z)
      p.intensity = m.k
    })
  })
  if (!on) return null
  if (plan != null) {
    return (
      <group>
        {Array.from({ length: planN }, (_, k) => {
          const m = perRoom[plan]?.[k]
          return <pointLight key={`plan${k}`} position={m ? [m.x, m.y, m.z] : [0, -100, 0]} intensity={m?.k ?? 0} distance={7} decay={2} color="#ffe6cc" />
        })}
      </group>
    )
  }
  return (
    <group>
      {Array.from({ length: N }, (_, k) => (
        <pointLight key={k} ref={el => { refs.current[k] = el }} intensity={0} distance={7} decay={2} color="#ffe6cc" />
      ))}
    </group>
  )
}

// ---------- post-processing ----------
/**
 * In auto mode, step the quality down when the median frame time stays above 1/22 s for two
 * measurements in a row (on Låg, drop a phone's pixel ratio to 1 instead). Measuring starts a few
 * seconds after each change, when shaders and textures are ready. Two measurements well above
 * 50 frames a second count the visit as one with room to spare (see readAuto).
 */
function useAutoTune(active: boolean, dpr: { now: number; own: number }) {
  const st = useRef({ since: performance.now(), samples: [] as number[], slow: 0, fast: 0 })
  const auto = useSyncExternalStore(autoStore.subscribe, autoStore.get)
  const low = useSyncExternalStore(lowDpr.subscribe, lowDpr.get)
  useEffect(() => { st.current = { since: performance.now(), samples: [], slow: 0, fast: 0 } }, [auto, active, low, dpr.now])
  useFrame((_, dt) => {
    const s = st.current
    const now = performance.now()
    if (testMode || now - s.since < 4000) return
    s.samples.push(dt)
    if (s.samples.length < 90 && now - s.since < 6500) return
    // fewer than three frames in the whole window is as slow as it gets
    const med = s.samples.length >= 3 ? [...s.samples].sort((a, b) => a - b)[s.samples.length >> 1] : 1
    s.samples = []
    s.since = now - 4000
    // the pixel ratio first: under 40 frames a second a quarter step down, over 58 twice in a row a quarter up
    if (med > 1 / 40 && dpr.now > 1) { dprCeiling = dpr.now - DPR_STEP; dprLimit.set(Math.max(1, dprCeiling)); return }
    if (med < 1 / 58 && dpr.now < Math.min(dpr.own, dprCeiling)) {
      s.fast++
      if (s.fast >= 2) dprLimit.set(Math.min(dpr.own, dprCeiling, dpr.now + DPR_STEP))
      return
    }
    if (!active) return
    s.slow = med > 1 / 22 ? s.slow + 1 : 0
    s.fast = med < 1 / 50 ? s.fast + 1 : 0
    if (s.fast >= 2) goodVisit()
    if (s.slow < 2) return
    // a few frames a second: straight to Låg rather than one step at a time
    lowerAuto(med > 1 / 8)
  })
}

/**
 * N8AO turns "transparency aware" on by itself when the scene has any transparent material (here:
 * glass, always). Then every frame it walks the whole scene four times and draws it twice more into
 * two extra full-size targets, for occlusion on glass, which barely shows. Off: about a third fewer
 * draw calls on Mellan and Hög.
 */
function opaqueOnlyAO(pass: unknown) {
  const p = pass as { autoDetectTransparency?: boolean; configuration?: { transparencyAware: boolean } } | null
  if (!p?.configuration) return
  p.autoDetectTransparency = false
  p.configuration.transparencyAware = false
}

/** Device pixel ratio and post-processing for the chosen quality. */
/** `house`: the house build, whose room veil (RoomVeil) needs a stencil buffer in the composer too. */
export function Effects({ walking, house = false }: { walking: boolean; house?: boolean }) {
  const { quality, setting } = useQuality()
  const p = PROFILE[quality]
  const low = useSyncExternalStore(lowDpr.subscribe, lowDpr.get)
  const limit = useSyncExternalStore(dprLimit.subscribe, dprLimit.get)
  const own = dprOf(quality, low && setting === 'auto')
  const dpr = effectiveDpr(setting, quality, low, limit)
  useAutoTune(setting === 'auto', { now: dpr, own })
  const setDpr = useThree(s => s.setDpr)
  useEffect(() => { setDpr([1, dpr]) }, [dpr, setDpr])
  useEffect(() => { setTextureAnisotropy(p.aniso) }, [p.aniso])
  const scene = useThree(s => s.scene)
  useEffect(() => {
    setSurfaceDetail(p.detail)
    // copies of surface materials (clipped, one-sided) in the scene follow as well
    scene.traverse(o => {
      const m = (o as THREE.Mesh).material
      if (m) for (const x of Array.isArray(m) ? m : [m]) syncSurfaceDetail(x)
    })
  }, [p.detail, scene])
  if (!p.post) return null
  return (
    <EffectComposer multisampling={0} frameBufferType={THREE.HalfFloatType} stencilBuffer={house || undefined}>
      {/* AO radius in metres: indoors it reaches into room corners and under furniture without
          darkening whole walls or the band between a wardrobe and the ceiling. Sample counts are
          given rather than a quality preset, which the wrapper would overwrite on the next prop change. */}
      {p.ao ? (
        // walking, the view turns all the time and the occlusion is half as many samples
        <N8AO ref={opaqueOnlyAO} aoSamples={walking ? Math.max(4, p.ao.samples >> 1) : p.ao.samples} denoiseSamples={walking ? Math.max(2, p.ao.denoise >> 1) : p.ao.denoise} denoiseRadius={8}
          aoRadius={walking ? 0.8 : 1.6} distanceFalloff={1} intensity={walking ? 2.2 : 3} />
      ) : <></>}
      {/* only lamps and the sun disc are bright enough to bloom; a white wall in full sun reaches about 2 */}
      <Bloom mipmapBlur luminanceThreshold={3} luminanceSmoothing={0.4} intensity={0.45} levels={6} />
      <ToneMapping mode={ToneMappingMode.NEUTRAL} />
      <SMAA />
    </EffectComposer>
  )
}

// ---------- a picture of the view ----------
/**
 * Takes the next frame as a PNG. Mounted for one picture: its frame callback runs after the
 * post-processing has drawn (priority 1), while the drawing buffer still holds the frame. Without
 * post-processing nothing else draws while a callback with a priority is mounted, so it draws itself.
 */
export function Snapshot({ onShot }: { onShot: (b: Blob | null) => void }) {
  const { quality } = useQuality()
  const post = PROFILE[quality].post
  const done = useRef(false)
  const cb = useRef(onShot)
  cb.current = onShot
  useFrame(({ gl, scene, camera }) => {
    if (!post) gl.render(scene, camera)
    if (done.current) return
    done.current = true
    try { gl.domElement.toBlob(b => cb.current(b), 'image/png') } catch { cb.current(null) }
  }, 2)
  return null
}
