import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

/**
 * Procedural textures and materials for the 3D model.
 *
 * Every texture is drawn on a canvas at runtime (the published page cannot load images),
 * once per surface and colour, and covers a known physical size. `texture.repeat` is
 * 1 / that size, so a geometry whose UVs are in metres shows the surface at real scale.
 * Use `uvMetresBox` or `setUvMetres` to give geometry metre UVs.
 *
 * Materials are cached and shared: clone one before changing it (e.g. for a selection tint).
 */

export type Surface =
  | 'facade-panel'
  | 'roof-felt'
  | 'plinth'
  | 'parquet-oak'
  | 'tile-floor'
  | 'stone-floor'
  | 'cement-tile'
  | 'terrazzo'
  | 'tile-checker'
  | 'palladiana'
  | 'tile-wall'
  | 'wall-paint'
  | 'ceiling'
  | 'grass'
  | 'gravel'
  | 'asphalt'
  | 'paving'
  | 'deck-wood'
  | 'concrete'
  | 'stone-worktop'
  | 'cabinet-white'
  | 'metal-steel'
  | 'glass'
  | 'water'
  | 'foliage'
  | 'roof-tiles'
  | 'facade-neighbour'
  | 'render'
  | 'render-scored'
  | 'brick'

export interface SurfaceOptions {
  /** Base colour (any CSS colour three.js understands). The pattern is redrawn around it. */
  color?: string
  /** 0..1; below 1 the material becomes transparent and stops writing depth. */
  opacity?: number
}

// ---------------------------------------------------------------------------
// Noise

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10)
const mod = (a: number, n: number) => ((a % n) + n) % n

/** Smooth 0→1 ramp between e0 and e1. */
function smooth(e0: number, e1: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}

// ---------------------------------------------------------------------------
// Painter: per-pixel fields that become the colour, normal and roughness maps

/**
 * Colour = base · (1 + mul) + (dr, dg, db), in sRGB 0..1. Drawing the pattern as offsets
 * from a base colour lets one pattern serve any tint, from near black to white.
 * height is in millimetres (up is positive), rough is absolute roughness 0..1.
 */
class Painter {
  readonly n: number
  readonly mul: Float32Array
  readonly dr: Float32Array
  readonly dg: Float32Array
  readonly db: Float32Array
  height: Float32Array | null = null
  rough: Float32Array | null = null
  /** pixels per metre along u (canvas x) and v (canvas y) */
  readonly ppu: number
  readonly ppv: number
  readonly rnd: () => number

  constructor(readonly w: number, readonly h: number, tile: [number, number], seed: number) {
    this.n = w * h
    this.mul = new Float32Array(this.n)
    this.dr = new Float32Array(this.n)
    this.dg = new Float32Array(this.n)
    this.db = new Float32Array(this.n)
    this.ppu = w / tile[0]
    this.ppv = h / tile[1]
    this.rnd = mulberry32(seed)
  }

  heights() { return (this.height ??= new Float32Array(this.n)) }
  roughness(base: number) {
    if (!this.rough) this.rough = new Float32Array(this.n).fill(base)
    return this.rough
  }

  /** Pixel index with wrap-around, so stamps crossing an edge continue on the other side. */
  at(x: number, y: number) { return mod(Math.floor(y), this.h) * this.w + mod(Math.floor(x), this.w) }

  /** uniform random in [a, b) */
  r(a = 0, b = 1) { return a + (b - a) * this.rnd() }

  /** Additive shade (same on every channel) plus an optional per-channel tint. */
  add(i: number, d: number, r = 0, g = 0, b = 0) {
    this.dr[i] += d + r
    this.dg[i] += d + g
    this.db[i] += d + b
  }

  /**
   * Tileable gradient-noise fBm over the whole canvas with `cx` × `cy` lattice cells in the first octave,
   * normalised to zero mean and unit standard deviation.
   */
  field(cx: number, cy: number, octaves = 1, gain = 0.5) {
    const { w, h } = this
    const out = new Float32Array(this.n)
    const xi0 = new Int32Array(w), xi1 = new Int32Array(w), xf = new Float32Array(w), xu = new Float32Array(w)
    let amp = 1
    for (let o = 0; o < octaves; o++) {
      // periodic gradient (Perlin) noise: a random unit gradient at each lattice point
      const px = Math.max(1, Math.round(cx * 2 ** o)), py = Math.max(1, Math.round(cy * 2 ** o))
      const gx = new Float32Array(px * py), gy = new Float32Array(px * py)
      for (let k = 0; k < gx.length; k++) {
        const a = this.rnd() * Math.PI * 2
        gx[k] = Math.cos(a)
        gy[k] = Math.sin(a)
      }
      for (let x = 0; x < w; x++) {
        const g = ((x + 0.5) * px) / w, i = Math.floor(g)
        xi0[x] = i % px
        xi1[x] = (i + 1) % px
        xf[x] = g - i
        xu[x] = fade(g - i)
      }
      for (let y = 0; y < h; y++) {
        const g = ((y + 0.5) * py) / h, j = Math.floor(g), fy = g - j, uy = fade(fy)
        const r0 = (j % py) * px, r1 = ((j + 1) % py) * px
        const row = y * w
        for (let x = 0; x < w; x++) {
          const fx = xf[x], ux = xu[x]
          const a = r0 + xi0[x], b = r0 + xi1[x], c = r1 + xi0[x], d = r1 + xi1[x]
          const n00 = gx[a] * fx + gy[a] * fy
          const n10 = gx[b] * (fx - 1) + gy[b] * fy
          const n01 = gx[c] * fx + gy[c] * (fy - 1)
          const n11 = gx[d] * (fx - 1) + gy[d] * (fy - 1)
          const top = n00 + (n10 - n00) * ux, bot = n01 + (n11 - n01) * ux
          out[row + x] += amp * (top + (bot - top) * uy)
        }
      }
      amp *= gain
    }
    let mean = 0
    for (let i = 0; i < this.n; i++) mean += out[i]
    mean /= this.n
    let v = 0
    for (let i = 0; i < this.n; i++) v += (out[i] - mean) ** 2
    const k = 1 / (Math.sqrt(v / this.n) || 1)
    for (let i = 0; i < this.n; i++) out[i] = (out[i] - mean) * k
    return out
  }

  /** Per-pixel white noise in −1..1. */
  white() {
    const out = new Float32Array(this.n)
    for (let i = 0; i < this.n; i++) out[i] = this.rnd() * 2 - 1
    return out
  }

  /**
   * Visit every pixel inside a rotated ellipse (pixel units, wrapping). `fn` gets the pixel
   * index, the normalised squared radius 0..1 and the normalised local coordinates.
   */
  ellipse(cx: number, cy: number, rx: number, ry: number, angle: number, fn: (i: number, r2: number, lx: number, ly: number) => void) {
    const c = Math.cos(angle), s = Math.sin(angle)
    const ext = Math.ceil(Math.max(rx, ry)) + 1
    const x0 = Math.floor(cx), y0 = Math.floor(cy)
    for (let y = y0 - ext; y <= y0 + ext; y++) {
      for (let x = x0 - ext; x <= x0 + ext; x++) {
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy
        const lx = (dx * c + dy * s) / rx, ly = (-dx * s + dy * c) / ry
        const r2 = lx * lx + ly * ly
        if (r2 <= 1) fn(this.at(x, y), r2, lx, ly)
      }
    }
  }

  /** Visit pixels along a line, `fn` gets the index and the position 0..1 along it. */
  line(x: number, y: number, angle: number, length: number, fn: (i: number, t: number) => void) {
    const dx = Math.cos(angle), dy = Math.sin(angle)
    const steps = Math.max(1, Math.ceil(length))
    for (let k = 0; k <= steps; k++) fn(this.at(x + dx * k, y + dy * k), k / steps)
  }
}

// ---------------------------------------------------------------------------
// Wood grain along u, shared by parquet and decking

interface Grain { streak: Float32Array; warp: Float32Array }

/** Tileable grain fields for wood running along u: fine pore streaks and a slow warp. */
function grainFields(p: Painter): Grain {
  const tu = p.w / p.ppu, tv = p.h / p.ppv
  return {
    streak: p.field(Math.max(1, Math.round(tu / 0.15)), Math.round(p.h / 2), 2, 0.6),
    warp: p.field(Math.max(1, Math.round(tu / 0.5)), Math.max(1, Math.round(tv / 0.03)), 2),
  }
}

/**
 * Grain value about −1..1 for pixel (x, y) of a piece of wood whose grain pattern is
 * shifted by (ox, oy) pixels, with wavy growth-ring bands every `ring` metres.
 */
function grainAt(p: Painter, g: Grain, x: number, y: number, ox: number, oy: number, ring: number) {
  const i = p.at(x + ox, y + oy)
  const bands = Math.sin(((y + oy) / p.ppv / ring + 0.45 * g.warp[i]) * Math.PI * 2)
  return 0.5 * Math.sign(bands) * Math.abs(bands) ** 3 + 0.6 * g.streak[i]
}

// ---------------------------------------------------------------------------
// Surfaces

interface Spec {
  /** Swedish name for the UI */
  label: string
  /** default colour, sRGB hex */
  color: string
  /** metres covered by one canvas along u and v */
  tile: [number, number]
  /** canvas size in pixels */
  size: [number, number]
  roughness: number
  metalness?: number
  /** multiplies slopes of the height field when the normal map is built */
  relief?: number
  opacity?: number
  side?: THREE.Side
  envMapIntensity?: number
  /** lit by the whole sky (facade, roof, garden), see markOutdoor */
  outdoor?: boolean
  /** upper limit for anisotropic filtering; nearly uniform surfaces need little and it costs on weak GPUs */
  aniso?: number
  draw?: (p: Painter) => void
}

const SPECS: Record<Surface, Spec> = {
  'facade-panel': {
    label: 'Fasadpanel, stående',
    outdoor: true,
    color: '#1d1d1d',
    tile: [1.2, 2.4],
    size: [512, 1024],
    roughness: 0.8,
    relief: 1,
    draw: p => {
      // Förklaringar: "Fasad: Stående, spontad panel, Svart"; no board size is given (the facade drawing
      // hatches c/c 85 mm schematically), so a common 120 mm visible width is assumed
      const B = 0.12, boards = 10
      const grain = p.field(70, 4, 3, 0.5)
      const fibre = p.field(360, 36, 2)
      const blotch = p.field(3, 5, 3)
      const H = p.heights(), R = p.roughness(0.8)
      const per = Array.from({ length: boards }, () => ({ ox: Math.floor(p.r(0, p.w)), oy: Math.floor(p.r(0, p.h)), tone: p.r(-1, 1) }))
      for (let y = 0; y < p.h; y++) {
        for (let x = 0; x < p.w; x++) {
          const i = y * p.w + x
          const u = (x + 0.5) / p.ppu
          const b = Math.min(boards - 1, Math.floor(u / B))
          const lu = u - b * B
          const e = Math.min(lu, B - lu) * 1000 // mm to the nearest joint
          const o = per[b]
          const gi = p.at(x + o.ox, y + o.oy)
          const g = grain[gi], f = fibre[gi]
          p.add(i, 0.007 * o.tone + 0.011 * g + 0.005 * f + 0.004 * blotch[i])
          p.mul[i] += 0.04 * o.tone + 0.05 * g
          let hh = 0.4 * Math.sin((Math.PI * lu) / B) + 0.06 * g
          if (e < 1.6) {
            // the shadow gap where the tongue sits in the groove
            p.add(i, -0.075)
            p.mul[i] -= 0.55
            hh = -7
            R[i] = 0.95
          } else if (e < 4.6) {
            // planed chamfer either side of the joint
            const t = (e - 1.6) / 3
            p.add(i, -0.03 * (1 - t))
            p.mul[i] -= 0.2 * (1 - t)
            hh = -3 * (1 - t)
          } else {
            R[i] = 0.78 + 0.05 * g
          }
          H[i] = hh
        }
      }
      // a few knots, faint under the stain
      for (let b = 0; b < boards; b++) {
        if (p.rnd() > 0.35) continue
        const cx = (b * B + p.r(0.035, 0.085)) * p.ppu, cy = p.r(0, p.h)
        const rx = p.r(0.006, 0.012) * p.ppu, ry = rx * p.r(1.2, 1.8)
        p.ellipse(cx, cy, rx * 2.2, ry * 3, 0, (i, r2) => { p.add(i, -0.01 * (1 - r2)) })
        p.ellipse(cx, cy, rx, ry, 0, (i, r2) => { p.add(i, -0.03 * (1 - r2 * 0.5)); p.mul[i] -= 0.3; H[i] -= 0.3 })
      }
    },
  },

  'roof-felt': {
    label: 'Takpapp, listtäckt',
    outdoor: true,
    color: '#1e1e1f',
    tile: [1.2, 1.2],
    size: [512, 512],
    // a black slope in shade gets almost nothing diffuse: what shows it, and its lists, is the sky's
    // sheen on the bitumen. The felt is a little less rough than it feels and its sky reflection is
    // lifted, or the north slope reads as a hole from above (the display colour is very dark)
    roughness: 0.75,
    envMapIntensity: 2.8,
    relief: 1,
    draw: p => {
      const gran = p.white()
      const speck = p.field(256, 256, 1)
      const mott = p.field(4, 4, 3)
      const wave = p.field(8, 2, 2)
      const H = p.heights(), R = p.roughness(0.76)
      const half = 0.032 // list half width in metres
      for (let y = 0; y < p.h; y++) {
        for (let x = 0; x < p.w; x++) {
          const i = y * p.w + x
          const u = (x + 0.5) / p.ppu
          const e = Math.abs(mod(u, 0.6) - 0.3) // metres from the list centre line
          const g = gran[i]
          p.add(i, 0.014 * g + 0.006 * speck[i] + 0.006 * mott[i])
          let hh = 1.2 * wave[i] + 0.15 * g
          if (e < half) {
            const t = e / half
            hh += 32 * Math.cos((t * Math.PI) / 2) ** 1.4
            p.add(i, 0.014 * (1 - t) ** 2 - 0.012 * smooth(0.75, 1, t))
          } else {
            // felt between the lists sags a little
            hh -= 1.5 * Math.sin(Math.PI * (e - half) / (0.3 - half))
          }
          H[i] = hh
          R[i] = 0.74 + 0.08 * g
        }
      }
    },
  },

  plinth: {
    label: 'Sockelskiva, fibercement',
    outdoor: true,
    color: '#7c7f80',
    tile: [2.4, 1.2],
    size: [1024, 512],
    roughness: 0.82,
    relief: 1,
    draw: p => {
      const BW = 1.2
      const mott = p.field(6, 3, 3)
      const mid = p.field(48, 24, 2)
      const fine = p.white()
      const H = p.heights()
      const tone = [p.r(-1, 1), p.r(-1, 1)]
      for (let y = 0; y < p.h; y++) {
        for (let x = 0; x < p.w; x++) {
          const i = y * p.w + x
          const u = (x + 0.5) / p.ppu
          const b = Math.min(1, Math.floor(u / BW))
          const lu = u - b * BW
          const e = Math.min(lu, BW - lu) * 1000
          p.mul[i] += 0.02 * tone[b] + 0.012 * mott[i] + 0.006 * mid[i] + 0.012 * fine[i]
          H[i] = 0.05 * mid[i]
          if (e < 4) { p.mul[i] -= 0.6; p.add(i, -0.03); H[i] = -10 }
          else if (e < 5.5) { p.mul[i] -= 0.08; H[i] = -0.6 * (5.5 - e) }
        }
      }
      // screws at the studs (c/c 600), 50 mm in from the board edges
      for (let b = 0; b < 2; b++) {
        for (const cu of [0.05, 0.6, 1.15]) {
          for (const cv of [0.15, 0.75]) {
            p.ellipse((b * BW + cu) * p.ppu, cv * p.ppv, 0.0035 * p.ppu, 0.0035 * p.ppv, 0, (i, r2) => {
              p.mul[i] -= 0.1 * (1 - r2)
              H[i] += 0.4 * (1 - r2)
            })
          }
        }
      }
    },
  },

  'parquet-oak': {
    // mängdförteckning 15.016: 15 mm eklamellparkett at 370 kr/m², the price of an ordinary 3-stav
    // floor; the format is an assumption on that ground, stave lengths are illustration
    label: 'Ekparkett, 3-stav',
    color: '#c39c6b',
    tile: [2.2, 1.52],
    size: [1024, 708],
    roughness: 0.45,
    relief: 1,
    draw: p => {
      const PL = 2.2, PW = 0.19, rows = 8, SW = PW / 3
      const H = p.heights(), R = p.roughness(0.45)
      const fine = p.white()
      const sheen = p.field(6, 3, 2)
      const grain = grainFields(p)
      // plank ends, staggered at least 0.45 m from the row before
      const ends: number[] = []
      for (let r = 0; r < rows; r++) {
        let o = 0
        for (let tries = 0; tries < 50; tries++) {
          o = p.r(0, PL)
          const prev = ends[r - 1], first = ends[0]
          const far = (q: number | undefined) => q === undefined || Math.min(mod(o - q, PL), mod(q - o, PL)) > 0.45
          if (far(prev) && (r < rows - 1 || far(first))) break
        }
        ends.push(o)
      }
      // each plank is three strips of short staves with their own joints
      interface Stave { start: number; tone: number; warm: number; ox: number; oy: number; ring: number }
      const strips: Stave[][] = []
      for (let s = 0; s < rows * 3; s++) {
        const list: Stave[] = []
        let a = 0
        while (a < PL - 0.001) {
          let len = p.r(0.28, 0.62)
          if (PL - (a + len) < 0.2) len = PL - a
          list.push({ start: a, tone: p.r(-1, 1), warm: p.r(-1, 1), ox: Math.floor(p.r(0, p.w)), oy: Math.floor(p.r(0, p.h)), ring: p.r(0.006, 0.014) })
          a += len
        }
        strips.push(list)
      }
      for (let y = 0; y < p.h; y++) {
        const vv = (y + 0.5) / p.ppv
        const r = Math.min(rows - 1, Math.floor(vv / PW))
        const lv = vv - r * PW
        const s = Math.min(2, Math.floor(lv / SW))
        const ls = lv - s * SW
        const edgeRow = Math.min(lv, PW - lv) * 1000 // mm to the plank's long edge
        const edgeStrip = Math.min(ls, SW - ls) * 1000
        const list = strips[r * 3 + s]
        for (let x = 0; x < p.w; x++) {
          const i = y * p.w + x
          const u = (x + 0.5) / p.ppu
          const a = mod(u - ends[r], PL) // along the plank from its end
          let k = list.length - 1
          while (k > 0 && list[k].start > a) k--
          const st = list[k]
          const la = a - st.start
          const segLen = (k + 1 < list.length ? list[k + 1].start : PL) - st.start
          const g = grainAt(p, grain, x, y, st.ox, st.oy, st.ring)
          p.mul[i] += 0.06 * st.tone + 0.1 * g + 0.02 * fine[i] + 0.015 * sheen[i]
          p.add(i, 0, 0.012 * st.warm, 0.004 * st.warm, -0.02 * st.warm)
          let hh = 0.02 * g
          // micro-bevel round each plank, its joint a dark hairline; the staves inside a plank only butt
          const e = Math.min(edgeRow, Math.min(a, PL - a) * 1000)
          const stave = Math.min(edgeStrip, Math.min(la, segLen - la) * 1000)
          if (e < 0.5) { p.mul[i] -= 0.38; hh = -0.9 }
          else if (e < 1.6) { const t = (e - 0.5) / 1.1; p.mul[i] -= 0.12 * (1 - t); hh = -0.9 * (1 - t) ** 1.5 }
          else if (stave < 0.9) { p.mul[i] -= 0.14; hh = -0.25 }
          H[i] = hh
          R[i] = 0.42 + 0.05 * g + 0.03 * st.tone + 0.03 * sheen[i] + (e < 1.6 ? 0.15 : 0)
        }
      }
    },
  },

  'tile-floor': {
    label: 'Klinker 30×30',
    color: '#8f8c87',
    tile: [1.2, 1.2],
    size: [1024, 1024],
    roughness: 0.5,
    relief: 1,
    draw: p => {
      const T = 0.3, n = 4
      const speck = p.white()
      const grain = p.field(220, 220, 1)
      const mott = p.field(10, 10, 3)
      const H = p.heights(), R = p.roughness(0.5)
      const tone = Array.from({ length: n * n }, () => p.r(-1, 1))
      for (let y = 0; y < p.h; y++) {
        for (let x = 0; x < p.w; x++) {
          const i = y * p.w + x
          const u = (x + 0.5) / p.ppu, v = (y + 0.5) / p.ppv
          const tx = Math.min(n - 1, Math.floor(u / T)), ty = Math.min(n - 1, Math.floor(v / T))
          const lu = u - tx * T, lv = v - ty * T
          const e = Math.min(lu, T - lu, lv, T - lv) * 1000
          if (e < 1.5) {
            p.mul[i] -= 0.22 - 0.03 * speck[i]
            H[i] = -1.6
            R[i] = 0.95
          } else {
            p.mul[i] += 0.03 * tone[ty * n + tx] + 0.008 * mott[i] + 0.015 * grain[i] + 0.02 * speck[i]
            H[i] = -1.2 * (1 - smooth(1.5, 3, e)) + 0.02 * grain[i]
            R[i] = 0.42 + 0.05 * mott[i] + 0.25 * (1 - smooth(1.5, 2.5, e))
          }
        }
      }
    },
  },

  'stone-floor': {
    label: 'Kalksten 60×40',
    color: '#d6c9ae',
    // travertine or limestone slabs 0.6 × 0.4 m in a running bond, honed, with small pits
    tile: [1.2, 0.8],
    size: [768, 512],
    roughness: 0.55,
    relief: 1,
    draw: p => {
      const SW = 0.6, SH = 0.4
      const mott = p.field(6, 4, 3, 0.6)
      const vein = p.field(24, 3, 2)
      const grain = p.white()
      const tone = Array.from({ length: 2 * 3 }, () => p.r(-1, 1))
      const H = p.heights(), R = p.roughness(0.55)
      for (let y = 0; y < p.h; y++) {
        for (let x = 0; x < p.w; x++) {
          const i = y * p.w + x
          const u = (x + 0.5) / p.ppu, v = (y + 0.5) / p.ppv
          const row = Math.floor(v / SH)
          const uu = mod(u + (row % 2) * SW / 2, 1.2)
          const col = Math.floor(uu / SW)
          const lu = uu - col * SW, lv = v - row * SH
          const e = Math.min(lu, SW - lu, lv, SH - lv) * 1000
          if (e < 1.2) { p.mul[i] -= 0.1; H[i] = -1.2; R[i] = 0.9; continue }
          p.mul[i] += 0.035 * tone[(row % 2) * 3 + col] + 0.012 * mott[i] + 0.01 * vein[i] + 0.01 * grain[i]
          p.add(i, 0, 0.004 * mott[i], 0, -0.006 * mott[i])
          H[i] = -0.8 * (1 - smooth(1.2, 2.5, e))
        }
      }
      // travertine pits: small dark holes, filled and worn
      for (let k = 0; k < 260; k++) {
        const cx = p.r(0, p.w), cy = p.r(0, p.h), r = p.r(0.6, 2.2)
        p.ellipse(cx, cy, r * p.r(1, 2.5), r, p.r(-0.2, 0.2), (i, r2) => { p.mul[i] -= 0.12 * (1 - r2); H[i] -= 0.4 * (1 - r2) })
      }
    },
  },

  'cement-tile': {
    label: 'Cementplattor 20×20',
    color: '#e8dfc8',
    // Italian cementine: 20 cm cement tiles with a small printed motif in each and a dot where four meet
    tile: [0.8, 0.8],
    size: [768, 768],
    roughness: 0.6,
    relief: 0.8,
    draw: p => {
      const T = 0.2
      const mott = p.field(5, 5, 2)
      const grain = p.white()
      const H = p.heights(), R = p.roughness(0.6)
      for (let y = 0; y < p.h; y++) {
        for (let x = 0; x < p.w; x++) {
          const i = y * p.w + x
          const u = (x + 0.5) / p.ppu, v = (y + 0.5) / p.ppv
          const lu = mod(u, T), lv = mod(v, T)
          const e = Math.min(lu, T - lu, lv, T - lv) * 1000
          p.mul[i] += 0.02 * mott[i] + 0.012 * grain[i]
          if (e < 1) { p.mul[i] -= 0.12; H[i] = -0.8; R[i] = 0.85; continue }
          // the motif: a four-petalled flower in the middle, quarter circles at the corners
          const cu = lu - T / 2, cv = lv - T / 2
          const rc = Math.hypot(cu, cv), ang = Math.atan2(cv, cu)
          const petal = 0.035 + 0.02 * Math.cos(4 * ang)
          const corner = Math.min(Math.hypot(lu, lv), Math.hypot(T - lu, lv), Math.hypot(lu, T - lv), Math.hypot(T - lu, T - lv))
          const ink = (rc < petal && rc > 0.008 ? 1 : 0) + (corner < 0.03 && corner > 0.02 ? 0.8 : 0) + (Math.abs(rc - 0.07) < 0.003 ? 0.5 : 0)
          if (ink > 0) p.add(i, -0.08 * ink, 0.015 * ink, -0.004 * ink, -0.035 * ink)
          H[i] = -0.6 * (1 - smooth(1, 2, e))
        }
      }
    },
  },

  terrazzo: {
    label: 'Terrazzo',
    color: '#d9ccb4',
    // graniglia: marble chips in a cement ground, ground smooth and polished
    tile: [1, 1],
    size: [1024, 1024],
    roughness: 0.35,
    relief: 0.3,
    draw: p => {
      const mott = p.field(4, 4, 3, 0.6)
      const fine = p.white()
      for (let i = 0; i < p.n; i++) p.mul[i] += 0.02 * mott[i] + 0.015 * fine[i]
      const kinds: [number, number, number, number][] = [
        // shade, red, green, blue tint
        [-0.42, 0.05, 0.0, -0.06], [-0.25, 0.06, 0.01, -0.05], [0.12, 0, 0, 0], [-0.55, 0.0, 0.0, 0.0], [-0.12, 0.08, 0.02, -0.04],
      ]
      for (let k = 0; k < 5200; k++) {
        const cx = p.r(0, p.w), cy = p.r(0, p.h)
        const r = p.r(1, 4.2) * (p.rnd() < 0.08 ? 2 : 1)
        const [d, rr, gg, bb] = kinds[Math.floor(p.r(0, kinds.length))]
        p.ellipse(cx, cy, r * p.r(0.7, 1.4), r * p.r(0.6, 1.1), p.r(0, Math.PI), i => { p.dr[i] = d + rr; p.dg[i] = d + gg; p.db[i] = d + bb })
      }
    },
  },

  'tile-checker': {
    label: 'Klinker, schackrutigt 20×20',
    color: '#d8c6a2',
    // ceramic tiles in two tones laid as a chequerboard; the dark ones are the base colour darkened
    tile: [0.4, 0.4],
    size: [512, 512],
    roughness: 0.4,
    relief: 1,
    draw: p => {
      const T = 0.2
      const mott = p.field(3, 3, 2)
      const H = p.heights(), R = p.roughness(0.4)
      for (let y = 0; y < p.h; y++) {
        for (let x = 0; x < p.w; x++) {
          const i = y * p.w + x
          const u = (x + 0.5) / p.ppu, v = (y + 0.5) / p.ppv
          const tx = Math.floor(u / T), ty = Math.floor(v / T)
          const lu = u - tx * T, lv = v - ty * T
          const e = Math.min(lu, T - lu, lv, T - lv) * 1000
          if (e < 1.5) { p.mul[i] -= 0.15; H[i] = -1.4; R[i] = 0.9; continue }
          if ((tx + ty) % 2) { p.mul[i] -= 0.38; p.add(i, 0, 0.02, 0, -0.03) }
          p.mul[i] += 0.015 * mott[i]
          H[i] = -1 * (1 - smooth(1.5, 3, e))
        }
      }
    },
  },

  palladiana: {
    label: 'Palladiana (marmorbitar)',
    color: '#c58c79',
    // broken marble pieces set in cement, red and white
    tile: [1.2, 1.2],
    size: [768, 768],
    roughness: 0.35,
    relief: 0.8,
    draw: p => {
      const n = 70
      const seeds = Array.from({ length: n }, () => ({ x: p.r(0, p.w), y: p.r(0, p.h), white: p.rnd() < 0.35, tone: p.r(-1, 1) }))
      const vein = p.field(30, 30, 2)
      const H = p.heights(), R = p.roughness(0.35)
      for (let y = 0; y < p.h; y++) {
        for (let x = 0; x < p.w; x++) {
          const i = y * p.w + x
          let d1 = Infinity, d2 = Infinity, best = 0
          for (let k = 0; k < n; k++) {
            const s = seeds[k]
            const dx = Math.abs(x - s.x), dy = Math.abs(y - s.y)
            const ddx = Math.min(dx, p.w - dx), ddy = Math.min(dy, p.h - dy)
            const dd = ddx * ddx * 1.3 + ddy * ddy + 0.4 * ddx * ddy
            if (dd < d1) { d2 = d1; d1 = dd; best = k } else if (dd < d2) d2 = dd
          }
          const edge = Math.sqrt(d2) - Math.sqrt(d1)
          if (edge < 3) { p.mul[i] += 0.05; p.add(i, 0.12); H[i] = -1; R[i] = 0.85; continue }
          const s = seeds[best]
          if (s.white) p.add(i, 0.3 + 0.03 * s.tone, -0.02, 0.02, 0.04)
          else p.mul[i] += 0.08 * s.tone
          p.mul[i] += 0.03 * vein[i]
        }
      }
    },
  },

  'tile-wall': {
    label: 'Kakel 15×15',
    color: '#f1f0ec',
    tile: [1.2, 1.2],
    size: [1024, 1024],
    roughness: 0.12,
    relief: 1,
    draw: p => {
      const T = 0.15, n = 8
      const mott = p.field(16, 16, 2)
      const speck = p.white()
      const H = p.heights(), R = p.roughness(0.12)
      const tone = Array.from({ length: n * n }, () => p.r(-1, 1))
      for (let y = 0; y < p.h; y++) {
        for (let x = 0; x < p.w; x++) {
          const i = y * p.w + x
          const u = (x + 0.5) / p.ppu, v = (y + 0.5) / p.ppv
          const tx = Math.min(n - 1, Math.floor(u / T)), ty = Math.min(n - 1, Math.floor(v / T))
          const lu = u - tx * T, lv = v - ty * T
          const e = Math.min(lu, T - lu, lv, T - lv) * 1000
          if (e < 1) {
            p.mul[i] -= 0.13 - 0.02 * speck[i]
            H[i] = -1.2
            R[i] = 0.9
          } else {
            p.mul[i] += 0.008 * tone[ty * n + tx] + 0.004 * mott[i]
            // cushioned glaze edge
            H[i] = -0.9 * (1 - smooth(1, 4, e))
            R[i] = 0.1 + 0.01 * mott[i]
          }
        }
      }
    },
  },

  'wall-paint': {
    label: 'Målad vägg',
    aniso: 2,
    color: '#eeece7',
    tile: [2, 2],
    size: [512, 512],
    roughness: 0.9,
    relief: 1.5,
    draw: p => {
      const stip = p.field(256, 256, 1)
      const mid = p.field(40, 40, 2)
      const low = p.field(3, 3, 2)
      const H = p.heights(), R = p.roughness(0.9)
      for (let i = 0; i < p.n; i++) {
        p.mul[i] += 0.005 * stip[i] + 0.004 * mid[i] + 0.005 * low[i]
        H[i] = 0.05 * stip[i] + 0.03 * mid[i]
        // roller marks leave the matt paint very slightly uneven in sheen
        R[i] = 0.88 + 0.025 * low[i] + 0.012 * mid[i]
      }
    },
  },

  ceiling: {
    label: 'Tak, målat',
    aniso: 2,
    color: '#f6f5f2',
    tile: [2, 2],
    size: [256, 256],
    roughness: 0.95,
    // no relief: a ceiling is lit from below at a grazing angle only near the windows, and a normal map
    // there would cost a texture fetch over a third of the screen indoors for nothing visible
    draw: p => {
      const stip = p.field(128, 128, 1)
      const low = p.field(3, 3, 2)
      for (let i = 0; i < p.n; i++) p.mul[i] += 0.003 * stip[i] + 0.004 * low[i]
    },
  },

  grass: {
    label: 'Gräsmatta',
    outdoor: true,
    color: '#5a7839',
    tile: [4, 4],
    size: [1024, 1024],
    roughness: 0.95,
    relief: 1,
    draw: p => {
      const patch = p.field(3, 3, 3)
      const clump = p.field(40, 40, 2)
      const fine = p.field(400, 400, 1)
      const dots = p.white()
      const H = p.heights()
      for (let i = 0; i < p.n; i++) {
        const a = patch[i], c = clump[i]
        // drier, yellower patches and lusher, darker ones
        p.add(i, 0, 0.012 * a, 0.004 * a, -0.006 * a)
        p.mul[i] += 0.025 * a + 0.05 * c + 0.12 * fine[i] + 0.1 * dots[i]
        H[i] = c + fine[i]
        // shadowed gaps between blades
        if (dots[i] < -0.6) { p.mul[i] -= 0.35; H[i] -= 2 }
      }
      // blades seen from above
      const count = Math.round(p.n * 0.08)
      for (let k = 0; k < count; k++) {
        const x = p.r(0, p.w), y = p.r(0, p.h)
        const len = p.r(3, 8), ang = p.r(0, Math.PI * 2)
        const t = p.rnd()
        const [m, dr, dg, db] = t < 0.4 ? [0.2, 0.012, 0.006, -0.01] : t < 0.75 ? [-0.3, 0, 0, 0] : [0.06, -0.01, 0.01, 0.004]
        p.line(x, y, ang, len, (i, s) => {
          const al = 0.7 * (1 - s * 0.5)
          p.mul[i] += (m - p.mul[i]) * al * 0.6
          p.dr[i] += dr * al; p.dg[i] += dg * al; p.db[i] += db * al
          H[i] += 1.5 * (1 - s)
        })
      }
    },
  },

  gravel: {
    label: 'Grus/singel',
    outdoor: true,
    color: '#a09a8f',
    tile: [1, 1],
    size: [1024, 1024],
    roughness: 0.9,
    relief: 0.8,
    draw: p => {
      const H = p.heights(), R = p.roughness(0.9)
      const tex = p.field(260, 260, 2)
      const dust = p.field(8, 8, 2)
      for (let i = 0; i < p.n; i++) { p.mul[i] = -0.45 + 0.05 * dust[i]; H[i] = -9 }
      // stone colours: [mul, dr, dg, db]
      const palette: [number, number, number, number][] = [
        [0.04, 0, 0, 0], [0.12, 0, 0, 0], [-0.12, 0, 0, 0], [-0.24, -0.01, -0.01, 0],
        [0.08, 0.03, 0.012, -0.02], [0.08, 0.04, 0.004, -0.012], [0.2, 0.01, 0.01, 0.01], [-0.04, 0.02, 0.01, -0.01],
      ]
      const count = Math.round(p.n / 48)
      for (let k = 0; k < count; k++) {
        const size = 3.2 + 5.5 * p.rnd() ** 1.6 // mm, radius
        const rx = (size * p.r(0.8, 1.05) * p.ppu) / 1000, ry = (size * p.r(0.55, 0.85) * p.ppv) / 1000
        const [m, dr, dg, db] = palette[Math.floor(p.r(0, palette.length))]
        const tone = m + p.r(-0.06, 0.06)
        const z0 = p.r(-5, 0), top = size * p.r(0.45, 0.7)
        const bx = p.r(-0.4, 0.4), by = p.r(-0.4, 0.4)
        p.ellipse(p.r(0, p.w), p.r(0, p.h), rx, ry, p.r(0, Math.PI), (i, r2, lx, ly) => {
          const z = z0 + top * Math.sqrt(1 - r2) + 0.4 * (bx * lx + by * ly)
          if (z <= H[i]) return
          H[i] = z
          p.mul[i] = tone - 0.16 * r2 * r2 + 0.04 * tex[i]
          p.dr[i] = dr; p.dg[i] = dg; p.db[i] = db
          R[i] = 0.82 + 0.06 * tex[i]
        })
      }
    },
  },

  asphalt: {
    label: 'Asfalt',
    outdoor: true,
    color: '#3e3f41',
    tile: [2, 2],
    size: [1024, 1024],
    roughness: 0.9,
    relief: 0.8,
    draw: p => {
      const mott = p.field(5, 5, 3)
      const mid = p.field(64, 64, 2)
      const grain = p.white()
      const H = p.heights(), R = p.roughness(0.9)
      for (let i = 0; i < p.n; i++) {
        p.mul[i] += 0.06 * mott[i] + 0.04 * mid[i] + 0.1 * grain[i]
        H[i] = 0.2 * grain[i] + 0.1 * mid[i]
      }
      // exposed aggregate and pores
      const stones = Math.round(p.n / 30)
      for (let k = 0; k < stones; k++) {
        const r = p.r(0.6, 2.2)
        const tone = p.rnd() < 0.7 ? p.r(0.2, 0.55) : p.r(-0.3, -0.1)
        p.ellipse(p.r(0, p.w), p.r(0, p.h), r, r * p.r(0.6, 1), p.r(0, Math.PI), (i, r2) => {
          p.mul[i] = tone - 0.15 * r2
          H[i] = 0.6 * (1 - r2)
          R[i] = 0.8
        })
      }
      const pores = Math.round(p.n / 140)
      for (let k = 0; k < pores; k++) {
        const r = p.r(0.5, 1.4)
        p.ellipse(p.r(0, p.w), p.r(0, p.h), r, r, 0, (i, r2) => { p.mul[i] = -0.45 + 0.2 * r2; H[i] = -0.8 * (1 - r2) })
      }
    },
  },

  paving: {
    label: 'Betongplattor 40×40',
    outdoor: true,
    color: '#a8a59f',
    tile: [1.6, 1.6],
    size: [1024, 1024],
    roughness: 0.88,
    relief: 1,
    draw: p => {
      const T = 0.4, n = 4
      const mott = p.field(8, 8, 3)
      const stain = p.field(5, 5, 2)
      const agg = p.white()
      const mid = p.field(80, 80, 1)
      const H = p.heights(), R = p.roughness(0.88)
      const tone = Array.from({ length: n * n }, () => [p.r(-1, 1), p.r(-1, 1)])
      for (let y = 0; y < p.h; y++) {
        for (let x = 0; x < p.w; x++) {
          const i = y * p.w + x
          const u = (x + 0.5) / p.ppu, v = (y + 0.5) / p.ppv
          const tx = Math.min(n - 1, Math.floor(u / T)), ty = Math.min(n - 1, Math.floor(v / T))
          const lu = u - tx * T, lv = v - ty * T
          const e = Math.min(lu, T - lu, lv, T - lv) * 1000
          if (e < 2.2) {
            // sand in the joint
            p.mul[i] -= 0.3 - 0.06 * agg[i]
            p.add(i, 0, 0.01, -0.005, -0.03)
            H[i] = -6
            R[i] = 0.95
          } else {
            const [t, h] = tone[ty * n + tx]
            p.mul[i] += 0.04 * t + 0.01 * mott[i] + 0.04 * agg[i] + 0.012 * mid[i] - 0.03 * smooth(0.8, 2.2, stain[i])
            p.add(i, 0, 0.006 * h, 0.002 * h, -0.008 * h)
            // chamfered edge
            const c = smooth(2.2, 6, e)
            H[i] = -4 * (1 - c) + 0.15 * agg[i] + 0.1 * mid[i]
            p.mul[i] -= 0.08 * (1 - c)
            R[i] = 0.86 + 0.04 * mott[i]
          }
        }
      }
    },
  },

  'deck-wood': {
    label: 'Trall',
    outdoor: true,
    color: '#94714f',
    tile: [2.5, 1.25],
    size: [1024, 512],
    roughness: 0.8,
    relief: 1,
    draw: p => {
      const CC = 0.125, BW = 0.12, rows = 10, L = 2.5
      const H = p.heights(), R = p.roughness(0.8)
      const fine = p.white()
      const grain = grainFields(p)
      const per = Array.from({ length: rows }, () => ({ end: p.r(0, L), tone: p.r(-1, 1), warm: p.r(-1, 1), ox: Math.floor(p.r(0, p.w)), oy: Math.floor(p.r(0, p.h)) }))
      for (let y = 0; y < p.h; y++) {
        const v = (y + 0.5) / p.ppv
        const r = Math.min(rows - 1, Math.floor(v / CC))
        const lv = v - r * CC
        const o = per[r]
        const edge = Math.min(lv, BW - lv) * 1000
        for (let x = 0; x < p.w; x++) {
          const i = y * p.w + x
          if (lv >= BW) {
            // gap between boards, deep shadow
            p.mul[i] -= 0.8
            H[i] = -25
            R[i] = 1
            continue
          }
          const u = (x + 0.5) / p.ppu
          const a = mod(u - o.end, L)
          const g = grainAt(p, grain, x, y, o.ox, o.oy, 0.012)
          p.mul[i] += 0.07 * o.tone + 0.1 * g + 0.04 * fine[i]
          p.add(i, 0, 0.012 * o.warm, 0.004 * o.warm, -0.015 * o.warm)
          // rounded board edges
          const round = edge < 4 ? 4 - Math.sqrt(Math.max(0, 16 - (4 - edge) ** 2)) : 0
          H[i] = -round + 0.05 * g
          p.mul[i] -= 0.05 * round
          const endMm = Math.min(a, L - a) * 1000
          if (endMm < 2) { p.mul[i] -= 0.5; H[i] = -4 }
          R[i] = 0.78 + 0.06 * g
        }
      }
      // screws, two per board on each joist (c/c 625)
      for (let r = 0; r < rows; r++) {
        for (let j = 0; j < 4; j++) {
          for (const sv of [0.022, BW - 0.022]) {
            const cu = (0.3125 + j * 0.625) * p.ppu + p.r(-1, 1), cv = (r * CC + sv) * p.ppv
            p.ellipse(cu, cv, 0.0035 * p.ppu, 0.0035 * p.ppv, 0, (i, r2) => { p.mul[i] -= 0.35 * (1 - r2 * 0.6); H[i] -= 0.8 })
          }
        }
      }
    },
  },

  concrete: {
    label: 'Betong',
    outdoor: true,
    color: '#9e9c98',
    tile: [2, 2],
    size: [1024, 1024],
    roughness: 0.88,
    relief: 1,
    draw: p => {
      const mott = p.field(4, 4, 4)
      const mid = p.field(40, 40, 2)
      const fine = p.white()
      const H = p.heights(), R = p.roughness(0.88)
      for (let i = 0; i < p.n; i++) {
        p.mul[i] += 0.035 * mott[i] + 0.015 * mid[i] + 0.02 * fine[i]
        H[i] = 0.06 * mid[i] + 0.03 * fine[i]
        R[i] = 0.86 + 0.04 * mott[i]
      }
      const pores = Math.round(p.n / 300)
      for (let k = 0; k < pores; k++) {
        const r = p.r(0.5, 2) * p.rnd()
        if (r < 0.5) continue
        p.ellipse(p.r(0, p.w), p.r(0, p.h), r, r * p.r(0.7, 1), 0, (i, r2) => { p.mul[i] -= 0.25 * (1 - r2); H[i] -= 0.5 * (1 - r2) })
      }
    },
  },

  'stone-worktop': {
    label: 'Stenskiva',
    color: '#3b3b3e',
    tile: [1, 1],
    size: [1024, 1024],
    roughness: 0.22,
    draw: p => {
      const mott = p.field(6, 6, 3)
      const fine = p.white()
      const R = p.roughness(0.22)
      for (let i = 0; i < p.n; i++) {
        p.mul[i] += 0.03 * mott[i] + 0.04 * fine[i]
        R[i] = 0.22 + 0.02 * mott[i]
      }
      const grains = Math.round(p.n / 16)
      for (let k = 0; k < grains; k++) {
        const t = p.rnd()
        const [m, rough] = t < 0.45 ? [p.r(0.2, 0.5), 0.2] : t < 0.55 ? [p.r(0.9, 1.4), 0.16] : t < 0.62 ? [p.r(0.5, 0.8), 0.18] : [p.r(-0.5, -0.3), 0.26]
        const tint = t >= 0.55 && t < 0.62 ? 0.02 : 0
        const r = p.r(0.5, 1.6)
        p.ellipse(p.r(0, p.w), p.r(0, p.h), r, r * p.r(0.5, 1), p.r(0, Math.PI), (i, r2) => {
          p.mul[i] = m * (1 - 0.3 * r2)
          p.dr[i] = tint; p.db[i] = -tint
          R[i] = rough
        })
      }
    },
  },

  'cabinet-white': {
    label: 'Skåpslucka, vit',
    aniso: 2,
    color: '#f2f1ed',
    tile: [1, 1],
    size: [512, 512],
    roughness: 0.42,
    draw: p => {
      const low = p.field(4, 4, 2)
      const fine = p.field(128, 128, 1)
      for (let i = 0; i < p.n; i++) p.mul[i] += 0.004 * low[i] + 0.002 * fine[i]
    },
  },

  'metal-steel': {
    label: 'Rostfritt stål',
    color: '#c3c6c9',
    tile: [1, 1],
    size: [1024, 1024],
    roughness: 0.32,
    metalness: 0.9,
    relief: 1,
    draw: p => {
      // brushed along u: few cells along, many across
      const streak = p.field(16, 300, 3, 0.6)
      const hair = p.field(40, 1024, 1)
      const blot = p.field(3, 3, 2)
      const H = p.heights(), R = p.roughness(0.32)
      for (let i = 0; i < p.n; i++) {
        p.mul[i] += 0.04 * streak[i] + 0.03 * hair[i] + 0.006 * blot[i]
        H[i] = 0.004 * hair[i]
        R[i] = 0.3 + 0.03 * streak[i] + 0.03 * hair[i] + 0.01 * blot[i]
      }
    },
  },

  glass: {
    label: 'Glas',
    // nearly no diffuse colour: the pane darkens the view a little and reflects the sky (see surfaceMaterial)
    color: '#22302f',
    tile: [1, 1],
    size: [1, 1],
    roughness: 0.03,
    metalness: 0,
    opacity: 0.16,
    side: THREE.DoubleSide,
    envMapIntensity: 1.6,
    outdoor: true,
  },

  water: {
    label: 'Vatten',
    outdoor: true,
    color: '#21424b',
    tile: [4, 4],
    size: [512, 512],
    roughness: 0.12,
    relief: 1.2,
    opacity: 0.9,
    draw: p => {
      const swell = p.field(6, 4, 3)
      const ripple = p.field(36, 30, 2)
      const H = p.heights()
      for (let i = 0; i < p.n; i++) {
        H[i] = 6 * swell[i] + 0.6 * ripple[i]
        p.mul[i] += 0.06 * swell[i] + 0.03 * ripple[i]
        p.add(i, 0, -0.01 * swell[i], 0.01 * swell[i], 0.005 * ripple[i])
      }
    },
  },

  // ---- surroundings (illustration: the map gives footprints only) ----

  foliage: {
    label: 'Lövverk',
    color: '#4b6a35',
    tile: [1, 1],
    size: [256, 256],
    roughness: 0.85,
    relief: 1.4,
    outdoor: true,
    draw: p => {
      const H = p.heights()
      const deep = p.field(4, 4, 2)
      for (let i = 0; i < p.n; i++) { p.mul[i] = -0.55 + 0.1 * deep[i]; H[i] = -6 }
      // overlapping leaves, lighter and yellower on top of the pile
      const count = Math.round(p.n / 22)
      for (let k = 0; k < count; k++) {
        const r = p.r(0.012, 0.028) * p.ppu
        const z0 = p.r(-6, 0)
        const tone = p.r(-0.25, 0.3), warm = p.r(-1, 1)
        p.ellipse(p.r(0, p.w), p.r(0, p.h), r, r * p.r(0.45, 0.7), p.r(0, Math.PI), (i, r2, lx) => {
          const z = z0 + 3 * Math.sqrt(1 - r2) + 0.6 * lx
          if (z <= H[i]) return
          H[i] = z
          p.mul[i] = tone + 0.05 * z - 0.12 * r2
          p.dr[i] = 0.02 * warm; p.dg[i] = 0.012 * warm; p.db[i] = -0.01
        })
      }
    },
  },

  'roof-tiles': {
    label: 'Takpannor',
    color: '#4a4a4c',
    tile: [1.2, 1.02],
    size: [512, 436],
    roughness: 0.75,
    relief: 1,
    outdoor: true,
    draw: p => {
      const W = 0.3, C = 0.34 // pan width and course height
      const H = p.heights(), R = p.roughness(0.75)
      const mott = p.field(4, 3, 2), fine = p.white()
      const tone = Array.from({ length: 4 * 3 }, () => p.r(-1, 1))
      for (let y = 0; y < p.h; y++) {
        // canvas rows run down from the top of the texture; v runs up the slope
        const v = 3 * C - (y + 0.5) / p.ppv
        const course = Math.min(2, Math.max(0, Math.floor(v / C)))
        const lv = v - course * C // 0 at the tile's lower edge (its butt)
        for (let x = 0; x < p.w; x++) {
          const i = y * p.w + x
          const u = (x + 0.5) / p.ppu + (course % 2) * W * 0.5
          const col = Math.floor(u / W) % 4
          const lu = mod(u, W) / W
          // S-shaped pan: a trough and a roll per tile
          const wave = Math.sin(lu * Math.PI * 2)
          // each tile lies thickest at its butt, on top of the course below
          let h = 9 * wave + 14 * (1 - lv / C)
          p.mul[i] += 0.05 * tone[course * 4 + col] + 0.03 * mott[i] + 0.03 * fine[i] + 0.06 * wave
          // shadow just under the butt of the course above
          if (lv > C - 0.025) { h -= 6; p.mul[i] -= 0.4 }
          H[i] = h
          R[i] = 0.72 + 0.05 * mott[i]
        }
      }
    },
  },

  'facade-neighbour': {
    label: 'Grannhus, fasad',
    color: '#e8e4da',
    // three storeys of 2.7 m, so a two-storey house or a tall gable repeats the windows and not the
    // plinth (walls are mapped with v = height above the ground)
    tile: [6, 8.1],
    size: [512, 690],
    roughness: 0.85,
    relief: 1,
    outdoor: true,
    draw: p => {
      const H = p.heights(), R = p.roughness(0.85)
      const mott = p.field(6, 9, 3), fine = p.white()
      const sky = p.field(3, 6, 2)
      const win = [[0.9, 2.1], [3.6, 4.8]] // two windows per 6 m, sill 0.9, head 2.1 in each storey
      for (let y = 0; y < p.h; y++) {
        // canvas rows run down from the top; v is the height on the wall
        const v = 8.1 - (y + 0.5) / p.ppv
        const sv = mod(v, 2.7)
        for (let x = 0; x < p.w; x++) {
          const i = y * p.w + x
          const u = (x + 0.5) / p.ppu
          p.mul[i] += 0.03 * mott[i] + 0.02 * fine[i]
          H[i] = 0.1 * fine[i]
          if (v < 0.35) {
            // plinth band, grey whatever the facade colour
            p.mul[i] = -1; p.add(i, 0.32 + 0.02 * fine[i]); H[i] = 2; R[i] = 0.9
            continue
          }
          for (const [a, b] of win) {
            if (u < a || u > b || sv < 0.9 || sv > 2.1) continue
            const e = Math.min(u - a, b - u, sv - 0.9, 2.1 - sv)
            const mid = Math.abs(u - (a + b) / 2) < 0.03
            if (e < 0.06 || mid) { p.mul[i] = -1; p.add(i, 0.86); H[i] = 4; R[i] = 0.5 }
            else { p.mul[i] = -1; p.add(i, 0.1 + 0.05 * sky[i] + 0.1 * (sv - 0.9), 0, 0.01, 0.03); H[i] = -8; R[i] = 0.1 }
          }
        }
      }
    },
  },

  render: {
    label: 'Puts, slätt',
    outdoor: true,
    color: '#e9c896',
    tile: [2, 2],
    size: [512, 512],
    roughness: 0.92,
    relief: 1.2,
    draw: p => {
      // trowelled lime render: low clouds of tone where the coats dried unevenly, fine sand grain,
      // and soft trowel strokes; no joints
      const cloud = p.field(3, 3, 3, 0.6)
      const stroke = p.field(10, 22, 2)
      const sand = p.white()
      const fine = p.field(128, 128, 1)
      const H = p.heights(), R = p.roughness(0.92)
      for (let i = 0; i < p.n; i++) {
        p.mul[i] += 0.035 * cloud[i] + 0.012 * stroke[i] + 0.012 * sand[i]
        p.add(i, 0, 0.004 * cloud[i], 0, -0.004 * cloud[i])
        H[i] = 0.35 * fine[i] + 0.2 * sand[i] + 0.4 * stroke[i]
        R[i] = 0.9 + 0.04 * sand[i]
      }
    },
  },

  'render-scored': {
    label: 'Puts, ristad i block',
    outdoor: true,
    color: '#8c8f8a',
    // blocks 0.4 m long and 0.2 m high in a running bond, scored about 5 mm into the render
    tile: [1.6, 1.2],
    size: [768, 576],
    roughness: 0.9,
    relief: 1.4,
    draw: p => {
      const BL = 0.4, BH = 0.2
      const cloud = p.field(3, 2, 3, 0.6)
      const sand = p.white()
      const fine = p.field(160, 120, 1)
      const tone = Array.from({ length: 4 * 6 * 2 }, () => p.r(-1, 1))
      const H = p.heights(), R = p.roughness(0.9)
      for (let y = 0; y < p.h; y++) {
        const v = (y + 0.5) / p.ppv
        const course = Math.floor(v / BH)
        const lv = v - course * BH
        for (let x = 0; x < p.w; x++) {
          const i = y * p.w + x
          const u = (x + 0.5) / p.ppu + (course % 2) * BL / 2
          const col = Math.floor(mod(u, 1.6) / BL)
          const lu = mod(u, BL)
          const e = Math.min(lu, BL - lu, lv, BH - lv) * 1000 // mm to the nearest score line
          p.mul[i] += 0.03 * cloud[i] + 0.014 * sand[i] + 0.018 * tone[(course % 6) * 4 + col]
          let hh = 0.3 * fine[i] + 0.2 * sand[i]
          if (e < 2.5) { p.mul[i] -= 0.32; hh = -5; R[i] = 0.95 }
          else if (e < 4.5) { const t = (e - 2.5) / 2; p.mul[i] -= 0.12 * (1 - t); hh = -2.5 * (1 - t) }
          H[i] = hh
        }
      }
    },
  },

  brick: {
    label: 'Tegel, fasad',
    outdoor: true,
    color: '#d9a35f',
    // 250 x 65 mm face bricks with 10 mm joints, half-brick bond
    tile: [1.04, 0.6],
    size: [520, 300],
    roughness: 0.85,
    relief: 1.2,
    draw: p => {
      const BL = 0.26, BH = 0.075, J = 0.01
      const mott = p.field(4, 3, 2), fine = p.white()
      const tone = Array.from({ length: 4 * 8 }, () => p.r(-1, 1))
      const H = p.heights(), R = p.roughness(0.85)
      for (let y = 0; y < p.h; y++) {
        const v = (y + 0.5) / p.ppv
        const course = Math.floor(v / BH)
        const lv = v - course * BH
        for (let x = 0; x < p.w; x++) {
          const i = y * p.w + x
          const u = (x + 0.5) / p.ppu + (course % 2) * BL / 2
          const col = Math.floor(mod(u, 1.04) / BL)
          const lu = mod(u, BL)
          if (lu < J || lv < J) {
            // recessed light mortar
            p.mul[i] = -1; p.add(i, 0.78 + 0.03 * fine[i], 0, -0.01, -0.04); H[i] = -4; R[i] = 0.95
            continue
          }
          p.mul[i] += 0.07 * tone[(course % 8) * 4 + col] + 0.03 * mott[i] + 0.025 * fine[i]
          H[i] = 0.2 * fine[i]
        }
      }
    },
  },
}

/** Display name, default colour and the physical size one texture repeat covers. */
export const SURFACE_INFO: Record<Surface, { label: string; color: string; tile: [number, number] }> = Object.fromEntries(
  (Object.keys(SPECS) as Surface[]).map(s => [s, { label: SPECS[s].label, color: SPECS[s].color, tile: SPECS[s].tile }]),
) as Record<Surface, { label: string; color: string; tile: [number, number] }>

export const SURFACES = Object.keys(SPECS) as Surface[]

// ---------------------------------------------------------------------------
// Canvas → texture

/** Stable small seed per surface so every run draws the same pattern. */
function seedOf(s: string) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

function newCanvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')
  if (!ctx) throw new Error('2D canvas not available')
  return { c, ctx, img: ctx.createImageData(w, h) }
}

// anisotropic filtering for every surface texture; Render.tsx lowers it with the quality setting
let anisotropy = 8
const allTextures: { t: THREE.Texture; max: number }[] = []

/** Set the anisotropic filtering of every surface texture, now and later (re-uploads the textures once). */
export function setTextureAnisotropy(n: number) {
  if (n === anisotropy) return
  anisotropy = n
  for (const { t, max } of allTextures) {
    const a = Math.min(n, max)
    if (t.anisotropy !== a) { t.anisotropy = a; t.needsUpdate = true }
  }
}

function toTexture(canvas: HTMLCanvasElement, spec: Spec, colour: boolean) {
  const t = new THREE.CanvasTexture(canvas)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(1 / spec.tile[0], 1 / spec.tile[1])
  const max = spec.aniso ?? 16
  t.anisotropy = Math.min(anisotropy, max)
  allTextures.push({ t, max })
  t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace
  t.needsUpdate = true
  return t
}

function colourCanvas(p: Painter, base: THREE.RGB) {
  const { c, ctx, img } = newCanvas(p.w, p.h)
  const d = img.data
  for (let i = 0, j = 0; i < p.n; i++, j += 4) {
    const k = 1 + p.mul[i]
    d[j] = Math.max(0, Math.min(255, (base.r * k + p.dr[i]) * 255 + 0.5))
    d[j + 1] = Math.max(0, Math.min(255, (base.g * k + p.dg[i]) * 255 + 0.5))
    d[j + 2] = Math.max(0, Math.min(255, (base.b * k + p.db[i]) * 255 + 0.5))
    d[j + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  return c
}

/** Tangent-space normal map (OpenGL convention, +y = +v) from the height field in mm. */
function normalCanvas(p: Painter, relief: number) {
  const H = p.height!
  const { w, h } = p
  const { c, ctx, img } = newCanvas(w, h)
  const d = img.data
  // canvas rows run downwards while v runs upwards (textures are flipped on upload)
  const ku = (relief * p.ppu) / 2000, kv = (relief * p.ppv) / 2000
  for (let y = 0; y < h; y++) {
    const up = ((y - 1 + h) % h) * w, dn = ((y + 1) % h) * w, row = y * w
    for (let x = 0; x < w; x++) {
      const l = (x - 1 + w) % w, r = (x + 1) % w
      const nx = -(H[row + r] - H[row + l]) * ku
      const ny = -(H[up + x] - H[dn + x]) * kv
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + 1)
      const j = (row + x) * 4
      d[j] = (nx * inv * 0.5 + 0.5) * 255
      d[j + 1] = (ny * inv * 0.5 + 0.5) * 255
      d[j + 2] = (inv * 0.5 + 0.5) * 255
      d[j + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  return c
}

function roughCanvas(p: Painter) {
  const R = p.rough!
  const { c, ctx, img } = newCanvas(p.w, p.h)
  const d = img.data
  for (let i = 0, j = 0; i < p.n; i++, j += 4) {
    const v = Math.max(0, Math.min(255, R[i] * 255 + 0.5))
    d[j] = d[j + 1] = d[j + 2] = v
    d[j + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  return c
}

function paint(surface: Surface) {
  const spec = SPECS[surface]
  const p = new Painter(spec.size[0], spec.size[1], spec.tile, seedOf(surface))
  spec.draw!(p)
  return p
}

/** Normal and roughness maps do not depend on colour, so each surface builds them once. */
const detailCache = new Map<Surface, { normal: THREE.Texture | null; rough: THREE.Texture | null; roughMean: number }>()
const colourCache = new Map<string, THREE.Texture>()
const materialCache = new Map<string, THREE.MeshStandardMaterial>()

function colourTexture(surface: Surface, hex: string) {
  const key = `${surface}|${hex}`
  const hit = colourCache.get(key)
  if (hit) return hit
  const spec = SPECS[surface]
  // the pattern is seeded, so redrawing for another colour gives the same layout
  const p = paint(surface)
  if (!detailCache.has(surface)) {
    detailCache.set(surface, {
      normal: p.height ? toTexture(normalCanvas(p, spec.relief ?? 1), spec, false) : null,
      rough: p.rough ? toTexture(roughCanvas(p), spec, false) : null,
      roughMean: p.rough ? p.rough.reduce((a, r) => a + r, 0) / p.rough.length : spec.roughness,
    })
  }
  const base = new THREE.Color(hex).getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace)
  const t = toTexture(colourCanvas(p, base), spec, true)
  colourCache.set(key, t)
  return t
}

// Normal and roughness maps on or off. Låg turns them off (Render.tsx): on the largest surfaces they
// cost a texture read or two and the tangent frame for every pixel, which a phone notices more than
// the relief. The colour maps stay, so joints, boards and grain still show.
let detailMaps = true

/**
 * Bring a surface material, or a clone of one (clones keep userData.surface), to the current
 * detail level. Materials marked userData.flat keep their maps off at every level.
 */
export function syncSurfaceDetail(m: THREE.Material) {
  const surface = m.userData.surface as Surface | undefined
  const d = surface && detailCache.get(surface)
  if (!d || m.userData.flat || !(m as THREE.MeshStandardMaterial).isMeshStandardMaterial) return
  const s = m as THREE.MeshStandardMaterial
  const normal = detailMaps ? d.normal : null, rough = detailMaps ? d.rough : null
  if (s.normalMap === normal && s.roughnessMap === rough) return
  s.normalMap = normal
  s.roughnessMap = rough
  // without its map the surface takes the map's average roughness
  if (d.rough) s.roughness = rough ? 1 : d.roughMean
  s.needsUpdate = true
}

/**
 * Detail maps on or off for every cached surface material and for materials made from now on.
 * Copies made earlier (clipped or one-sided clones) follow through syncSurfaceDetail.
 */
export function setSurfaceDetail(on: boolean) {
  if (on === detailMaps) return
  detailMaps = on
  for (const m of materialCache.values()) syncSurfaceDetail(m)
}

const GLASS_REFLECT = { value: 1 }
/**
 * How strongly glass reflects the sky. Seen from inside, the sky is behind the viewer only in part
 * and the room is darker than outside, so real panes hardly reflect; Render.tsx lowers this indoors.
 */
export function setGlassReflection(k: number) { GLASS_REFLECT.value = k }

/**
 * A shared, cached MeshStandardMaterial for one surface. Textures are drawn on first use
 * (each 512–1024 px, once per surface and colour) and repeat once per tile size, so the
 * geometry's UVs must be in metres. Clone the result before mutating it.
 */
export function surfaceMaterial(surface: Surface, opts: SurfaceOptions = {}): THREE.MeshStandardMaterial {
  const spec = SPECS[surface]
  const hex = '#' + new THREE.Color(opts.color ?? spec.color).getHexString()
  const opacity = Math.max(0, Math.min(1, opts.opacity ?? spec.opacity ?? 1))
  const key = `${surface}|${hex}|${opacity}`
  const hit = materialCache.get(key)
  if (hit) return hit

  const m = new THREE.MeshStandardMaterial({
    name: `surface:${surface}`,
    roughness: spec.roughness,
    metalness: spec.metalness ?? 0,
    side: spec.side ?? THREE.FrontSide,
    envMapIntensity: spec.envMapIntensity ?? 1,
  })
  if (spec.draw) {
    m.map = colourTexture(surface, hex)
    const detail = detailCache.get(surface)!
    if (detail.normal) m.normalMap = detail.normal
    if (detail.rough) { m.roughnessMap = detail.rough; m.roughness = 1 }
  } else {
    m.color.set(hex)
  }
  if (opacity < 1) {
    m.transparent = true
    m.opacity = opacity
    m.depthWrite = false
  }
  if (surface === 'glass') {
    // reflections add on top of the view through the pane instead of fading with its opacity
    // (cheap stand-in for transmission: one blend mode and one line of shader)
    m.blending = THREE.CustomBlending
    m.blendSrc = THREE.OneFactor
    m.blendDst = THREE.OneMinusSrcAlphaFactor
    m.onBeforeCompile = sh => {
      sh.uniforms.uReflect = GLASS_REFLECT
      sh.fragmentShader = 'uniform float uReflect;\n' + sh.fragmentShader.replace('#include <opaque_fragment>', 'gl_FragColor = vec4( totalDiffuse * diffuseColor.a + totalSpecular * uReflect + totalEmissiveRadiance, diffuseColor.a );')
    }
    m.customProgramCacheKey = () => 'glass-additive'
  }
  m.userData.surface = surface
  syncSurfaceDetail(m)
  if (spec.outdoor) markOutdoor(m)
  materialCache.set(key, m)
  return m
}

/**
 * Draw the textures for these surfaces ahead of time, one surface per task, so the page can
 * show progress instead of freezing on the first frame (all surfaces take a few seconds).
 * Later surfaceMaterial() calls with the same surface and colour return immediately.
 */
export async function preloadSurfaces(
  surfaces: Surface[] = SURFACES,
  onProgress?: (done: number, total: number) => void,
): Promise<void> {
  for (let k = 0; k < surfaces.length; k++) {
    await new Promise<void>(resolve => setTimeout(resolve, 0))
    surfaceMaterial(surfaces[k])
    onProgress?.(k + 1, surfaces.length)
  }
}

// ---------------------------------------------------------------------------
// Metre UVs

/**
 * BoxGeometry with UVs in metres on every face (0..w, 0..h or 0..d), so a surface material
 * shows at real scale on a box of any size. v runs bottom→top on the side faces.
 */
export function uvMetresBox(w: number, h: number, d: number): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(w, h, d)
  const uv = g.getAttribute('uv') as THREE.BufferAttribute
  // face order px, nx, py, ny, pz, nz, four vertices each
  const dims: [number, number][] = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]
  for (let f = 0; f < 6; f++) {
    for (let k = 0; k < 4; k++) {
      const i = f * 4 + k
      uv.setXY(i, uv.getX(i) * dims[f][0], uv.getY(i) * dims[f][1])
    }
  }
  uv.needsUpdate = true
  return g
}

const UP = new THREE.Vector3(0, 1, 0)

/** u/v axes of a plane with normal n: u horizontal, v up the slope (or plot north when flat). */
function frameOf(n: THREE.Vector3, u: THREE.Vector3, v: THREE.Vector3) {
  u.crossVectors(UP, n)
  if (u.lengthSq() < 1e-8) {
    // horizontal face: u = east, v = north on top faces (south underneath)
    u.set(1, 0, 0)
    v.set(0, 0, n.y >= 0 ? -1 : 1)
    return
  }
  u.normalize()
  v.crossVectors(n, u).normalize()
}

/**
 * Rewrite UVs from vertex positions in metres (in the geometry's own coordinates; bake the
 * mesh transform into the geometry first if textures must line up between meshes).
 *
 * - 'xy': u = x, v = y (e.g. a Shape before it is laid down)
 * - 'xz': u = x, v = −z, i.e. plot east/north for planes lying on the ground
 * - 'zy': u = z, v = y
 * - omitted: per face, projected onto the face's own plane with u horizontal and v up the
 *   slope, so walls and roof slopes of any orientation get undistorted metre UVs (roof
 *   battens and facade boards run along v). Non-indexed geometry is projected per triangle;
 *   indexed geometry uses its vertex normals, so give it flat normals.
 */
export function setUvMetres(geometry: THREE.BufferGeometry, axis?: 'xy' | 'xz' | 'zy'): THREE.BufferGeometry {
  const pos = geometry.getAttribute('position')
  let uv = geometry.getAttribute('uv') as THREE.BufferAttribute | undefined
  if (!uv || uv.count !== pos.count || uv.itemSize !== 2) {
    uv = new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2)
    geometry.setAttribute('uv', uv)
  }
  const P = new THREE.Vector3()
  if (axis) {
    for (let i = 0; i < pos.count; i++) {
      P.fromBufferAttribute(pos, i)
      if (axis === 'xy') uv.setXY(i, P.x, P.y)
      else if (axis === 'xz') uv.setXY(i, P.x, -P.z)
      else uv.setXY(i, P.z, P.y)
    }
  } else {
    const n = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3()
    if (!geometry.index) {
      const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3()
      for (let t = 0; t + 2 < pos.count; t += 3) {
        a.fromBufferAttribute(pos, t)
        b.fromBufferAttribute(pos, t + 1)
        c.fromBufferAttribute(pos, t + 2)
        n.crossVectors(b.clone().sub(a), c.clone().sub(a))
        if (n.lengthSq() < 1e-16) n.set(0, 1, 0)
        frameOf(n.normalize(), u, v)
        for (let k = 0; k < 3; k++) {
          P.fromBufferAttribute(pos, t + k)
          uv.setXY(t + k, P.dot(u), P.dot(v))
        }
      }
    } else {
      if (!geometry.getAttribute('normal')) geometry.computeVertexNormals()
      const nor = geometry.getAttribute('normal')
      for (let i = 0; i < pos.count; i++) {
        n.fromBufferAttribute(nor, i).normalize()
        frameOf(n, u, v)
        P.fromBufferAttribute(pos, i)
        uv.setXY(i, P.dot(u), P.dot(v))
      }
    }
  }
  uv.needsUpdate = true
  return geometry
}

// ---------------------------------------------------------------------------
// Environment

/*
 * The scene's environment lights the rooms and the furniture at a reduced level (Render.tsx sets
 * scene.environmentIntensity). Outdoor surfaces get the same sky as their own envMap at full
 * strength, so the facade and the garden are lit by the whole sky while the rooms stay somewhat
 * darker than outside, as real rooms are. three.js ignores envMapIntensity for materials that only
 * use scene.environment, which is why outdoor materials carry the texture themselves.
 */
// held weakly: a material that a component made for itself and then dropped (and disposed) is not
// kept alive by the sky; dead entries are swept out on the next sky update
const outdoor = new Set<WeakRef<THREE.MeshStandardMaterial>>()
const marked = new WeakSet<THREE.MeshStandardMaterial>()
let outdoorEnv: THREE.Texture | null = null

function applyEnv(m: THREE.MeshStandardMaterial, tex: THREE.Texture | null) {
  if (m.envMap === tex) return
  if (!m.envMap !== !tex) m.needsUpdate = true
  m.envMap = tex
}

/** Light this material with the full sky (and keep it updated as the sun moves). Returns it. */
export function markOutdoor<T extends THREE.MeshStandardMaterial>(m: T): T {
  if (!marked.has(m)) { marked.add(m); outdoor.add(new WeakRef(m)) }
  m.userData.outdoor = true
  applyEnv(m, outdoorEnv)
  return m
}

export const isOutdoor = (m: THREE.Material) => m.userData.outdoor === true

/** Called by the sky whenever its prefiltered environment is rebuilt. */
export function setOutdoorEnvironment(tex: THREE.Texture | null) {
  outdoorEnv = tex
  for (const r of outdoor) {
    const m = r.deref()
    if (m) applyEnv(m, tex)
    else outdoor.delete(r)
  }
}

const envCache = new WeakMap<THREE.WebGLRenderer, THREE.Texture>()

/**
 * A prefiltered, offline environment map (three's RoomEnvironment) for `scene.environment`.
 * Glossy and metal surfaces (tiles, worktop, steel, glass) need one to look right.
 * In R3F: `const gl = useThree(s => s.gl); scene.environment = environmentTexture(gl)`.
 */
export function environmentTexture(renderer: THREE.WebGLRenderer): THREE.Texture {
  const hit = envCache.get(renderer)
  if (hit) return hit
  const pmrem = new THREE.PMREMGenerator(renderer)
  const room = new RoomEnvironment()
  const tex = pmrem.fromScene(room, 0.04).texture
  room.dispose()
  pmrem.dispose()
  envCache.set(renderer, tex)
  return tex
}
