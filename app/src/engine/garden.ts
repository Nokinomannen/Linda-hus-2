// The garden: what the family tries out on the plot outside the house (Trädgård in the 3D view).
// Items live in a variant (VariantState.garden), in plot metres, so the drawing data is never
// touched. Pure functions here: the catalogue, outlines, snapping and the checks that turn an
// item red (outside the plot, in the house, a building on the prickmark, on top of something else).
import { newId } from '../core/model/ids'
import type { Building, P2 } from './building'
import { footprint, snapPose, type Face, type Pose } from './placement'
import type { FixtureItem } from './Fixtures'

export type GardenType =
  | 'förråd-stort' | 'förråd-litet' | 'cykelställ' | 'sophus-2' | 'sophus-3' | 'sophus-4'
  | 'trädäck' | 'plattor' | 'staket' | 'plank' | 'häck' | 'buske' | 'träd-litet' | 'träd-stort'
  | 'planteringslåda' | 'loungesoffa' | 'matgrupp-ute' | 'solstolar' | 'parasoll' | 'grill' | 'bil'
  | 'uppfart' | 'grus' | 'gräsyta' | 'egen'
  // a southern terrace (catalogue builders, features/studio/catalog/builders/terrass.ts)
  | 'lovtrad-oppet' | 'bord-mosaik' | 'stol-jarn' | 'bank-jarn' | 'kruka-terrakotta' | 'grind-jarn' | 'lyktstolpe' | 'staty-pelare'

/** box: a footprint at `at`; line: drawn as a polyline (points); area: drawn as a polygon (points) */
export type GardenShape = 'box' | 'line' | 'area'
export type GardenGroup = 'Bygga' | 'Uteplats och mark' | 'Staket och växter' | 'Möbler' | 'Bilar'

export interface GardenDefault {
  label: string
  shape: GardenShape
  /** box: width × depth; line: [unused, thickness] */
  size: [number, number]
  height: number
  group: GardenGroup
  /** a building or a roof on posts: not on the prickmark */
  building?: boolean
  /** something to stand on (deck, paving): things on it stand on its top */
  floor?: boolean
  /** collides with nothing (ground cover, a parasol over a table) */
  passable?: boolean
  /** only the trunk collides */
  trunk?: boolean
  styles?: { v: string; label: string }[]
  /** can be covered in ivy (murgröna) */
  ivy?: boolean
  heightRange?: [number, number]
  /** shown in the panel when the item is selected */
  hint?: string
}

const FENCE_STYLES = [{ v: 'spjäl', label: 'Spjäl' }, { v: 'plank', label: 'Plank (tätt)' }, { v: 'nät', label: 'Nät' }]

/** Swedish names and common sizes. Sizes are typical products, not measured from anything. */
export const GARDEN_DEFAULTS: Record<GardenType, GardenDefault> = {
  'förråd-stort': { label: 'Förråd 3 × 2 m', shape: 'box', size: [3.0, 2.0], height: 2.4, group: 'Bygga', building: true, hint: 'Dörren sitter på framsidan. Förråd upp till 15 m² nära gräns kan kräva grannens medgivande.' },
  'förråd-litet': { label: 'Förråd 2 × 1,5 m', shape: 'box', size: [2.0, 1.5], height: 2.2, group: 'Bygga', building: true },
  cykelställ: { label: 'Cykelställ med tak', shape: 'box', size: [2.4, 1.8], height: 2.1, group: 'Bygga', building: true },
  'sophus-2': { label: 'Soptunnetak, 2 kärl', shape: 'box', size: [1.6, 0.95], height: 1.35, group: 'Bygga', building: true },
  'sophus-3': { label: 'Soptunnetak, 3 kärl', shape: 'box', size: [2.35, 0.95], height: 1.35, group: 'Bygga', building: true },
  'sophus-4': { label: 'Soptunnetak, 4 kärl', shape: 'box', size: [3.1, 0.95], height: 1.35, group: 'Bygga', building: true },
  trädäck: { label: 'Trädäck', shape: 'box', size: [4.0, 3.0], height: 0.2, group: 'Uteplats och mark', floor: true, heightRange: [0.1, 0.4], hint: 'Ändra storlek och höjd (0,1–0,4 m) i fälten nedan.' },
  plattor: { label: 'Plattor, uteplats', shape: 'box', size: [4.0, 3.0], height: 0.05, group: 'Uteplats och mark', floor: true },
  uppfart: { label: 'Uppfart (rita)', shape: 'area', size: [0, 0], height: 0.02, group: 'Uteplats och mark', passable: true, hint: 'Klicka hörn för hörn där uppfarten ligger och tryck Klar.' },
  grus: { label: 'Grusyta (rita)', shape: 'area', size: [0, 0], height: 0.02, group: 'Uteplats och mark', passable: true },
  gräsyta: { label: 'Gräsyta (rita)', shape: 'area', size: [0, 0], height: 0.015, group: 'Uteplats och mark', passable: true },
  staket: { label: 'Staket (rita)', shape: 'line', size: [0, 0.08], height: 1.2, group: 'Staket och växter', styles: FENCE_STYLES, ivy: true, heightRange: [0.6, 2.0], hint: 'Klicka punkt för punkt längs staketet och tryck Klar.' },
  plank: { label: 'Plank, insynsskydd', shape: 'box', size: [1.8, 0.08], height: 1.8, group: 'Staket och växter', styles: FENCE_STYLES.slice(0, 2), ivy: true, heightRange: [1.0, 2.2] },
  häck: { label: 'Häck (rita)', shape: 'line', size: [0, 0.6], height: 1.5, group: 'Staket och växter', heightRange: [0.5, 2.5] },
  buske: { label: 'Buske', shape: 'box', size: [1.0, 1.0], height: 1.0, group: 'Staket och växter', trunk: true },
  'träd-litet': { label: 'Träd, litet', shape: 'box', size: [2.5, 2.5], height: 4.0, group: 'Staket och växter', trunk: true },
  'träd-stort': { label: 'Träd, stort', shape: 'box', size: [5.0, 5.0], height: 8.0, group: 'Staket och växter', trunk: true },
  planteringslåda: { label: 'Planteringslåda', shape: 'box', size: [1.2, 0.5], height: 0.5, group: 'Staket och växter' },
  loungesoffa: { label: 'Loungesoffa', shape: 'box', size: [2.0, 0.85], height: 0.72, group: 'Möbler' },
  'matgrupp-ute': { label: 'Matgrupp ute (6 pers)', shape: 'box', size: [2.0, 1.9], height: 0.75, group: 'Möbler' },
  solstolar: { label: 'Solstolar, två', shape: 'box', size: [1.7, 1.95], height: 0.45, group: 'Möbler' },
  parasoll: { label: 'Parasoll', shape: 'box', size: [3.0, 3.0], height: 2.5, group: 'Möbler', passable: true },
  grill: { label: 'Grill', shape: 'box', size: [1.25, 0.6], height: 1.15, group: 'Möbler' },
  bil: { label: 'Bil', shape: 'box', size: [4.7, 1.85], height: 1.5, group: 'Bilar', hint: 'En vanlig personbil, 4,7 × 1,85 m. Lägg två eller tre för att pröva uppfarten.' },
  'lovtrad-oppet': { label: 'Lövträd, glest', shape: 'box', size: [5.5, 5.5], height: 7.0, group: 'Staket och växter', trunk: true, heightRange: [3, 8] },
  'bord-mosaik': { label: 'Mosaikbord', shape: 'box', size: [1.8, 0.9], height: 0.76, group: 'Möbler' },
  'stol-jarn': { label: 'Stol, smide med dyna', shape: 'box', size: [0.45, 0.5], height: 0.9, group: 'Möbler' },
  'bank-jarn': { label: 'Parkbänk', shape: 'box', size: [1.3, 0.55], height: 0.8, group: 'Möbler' },
  'kruka-terrakotta': { label: 'Terrakottakruka med växt', shape: 'box', size: [0.7, 0.7], height: 1.1, group: 'Staket och växter' },
  'grind-jarn': { label: 'Grind i smide med ram', shape: 'box', size: [1.7, 0.3], height: 2.5, group: 'Staket och växter' },
  lyktstolpe: { label: 'Lyktstolpe', shape: 'box', size: [0.35, 0.35], height: 3.0, group: 'Möbler', trunk: true },
  'staty-pelare': { label: 'Staty på pelare', shape: 'box', size: [0.5, 0.5], height: 2.1, group: 'Möbler' },
  egen: { label: 'Egen sak (låda)', shape: 'box', size: [1.0, 1.0], height: 1.0, group: 'Möbler' },
}

export const GARDEN_GROUPS: GardenGroup[] = ['Bygga', 'Uteplats och mark', 'Staket och växter', 'Möbler', 'Bilar']

export interface GardenItem {
  id: string
  type: GardenType | (string & {})
  name: string
  /** box: centre of the footprint; line and area: the centre of their points (moves them) */
  at: P2
  /** box: width along local x × depth (front faces plot −y at rotation 0); line: [length, thickness] */
  size: [number, number]
  rotation_deg: number
  height: number
  /** line: the polyline, area: the outline, both in plot metres */
  points?: P2[]
  /** staket and plank: spjäl, plank or nät */
  style?: string
  /** covered in ivy (murgröna) */
  ivy?: boolean
  color?: string
  /** stands on the balcony (balkongen, +3,0 m) instead of on the ground */
  onBalcony?: boolean
  /** which platform it stands on, when the project says (a balcony, a terrace, a porch); absent: the home's one balcony */
  platformId?: string
  /** a piece of her own (type 'egen'): the furniture catalogue's row that draws it, as indoors, and that row's fixture type */
  catalogId?: string
  model?: string
  /** product page it was taken from; Claude reads only what is pasted with it */
  link?: string
  note?: string
  status: 'assumption'
  /** date it was placed */
  added: string
  /** who placed it: by hand, a suggestion from Claude or read from a link */
  by?: 'hand' | 'förslag' | 'länk'
}

export const gardenDefault = (t: string): GardenDefault => GARDEN_DEFAULTS[t as GardenType] ?? GARDEN_DEFAULTS.egen

// ---------- geometry ----------
const sub = (a: P2, b: P2): P2 => [a[0] - b[0], a[1] - b[1]]
const cross = (a: P2, b: P2) => a[0] * b[1] - a[1] * b[0]
const dot = (a: P2, b: P2) => a[0] * b[0] + a[1] * b[1]
const round3 = (v: number) => Math.round(v * 1000) / 1000

export function pointIn(p: P2, poly: P2[]) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j]
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

export function centroidOf(pts: P2[]): P2 {
  if (!pts.length) return [0, 0]
  return [round3(pts.reduce((a, p) => a + p[0], 0) / pts.length), round3(pts.reduce((a, p) => a + p[1], 0) / pts.length)]
}

export function areaOf(poly: P2[]) {
  let s = 0
  for (let i = 0; i < poly.length; i++) { const a = poly[i], c = poly[(i + 1) % poly.length]; s += a[0] * c[1] - c[0] * a[1] }
  return Math.abs(s) / 2
}

export function polylineLength(pts: P2[]) {
  let L = 0
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
  return L
}

function segCross(a: P2, b: P2, c: P2, d: P2) {
  const r = sub(b, a), s = sub(d, c), den = cross(r, s)
  if (Math.abs(den) < 1e-12) return false
  const t = cross(sub(c, a), s) / den, u = cross(sub(c, a), r) / den
  return t > 1e-6 && t < 1 - 1e-6 && u > 1e-6 && u < 1 - 1e-6
}

/** Whether two simple polygons overlap (an edge crosses, or one holds a point of the other). */
export function polysOverlap(a: P2[], b: P2[]) {
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) if (segCross(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length])) return true
  return a.some(p => pointIn(p, b)) || b.some(p => pointIn(p, a)) || pointIn(centroidOf(a), b) || pointIn(centroidOf(b), a)
}

/** A polyline as a strip of quads of the given width (for overlap tests and drawing). */
export function stripOf(pts: P2[], w: number): P2[][] {
  const out: P2[][] = []
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], c = pts[i], d = sub(c, a), L = Math.hypot(d[0], d[1]) || 1
    const n: P2 = [(-d[1] / L) * (w / 2), (d[0] / L) * (w / 2)]
    out.push([[a[0] + n[0], a[1] + n[1]], [c[0] + n[0], c[1] + n[1]], [c[0] - n[0], c[1] - n[1]], [a[0] - n[0], a[1] - n[1]]])
  }
  return out
}

/** The ground an item covers, as one or more polygons (a polyline is a strip per segment). */
export function outlinesOf(g: GardenItem, pose?: Pose): P2[][] {
  const d = gardenDefault(g.type)
  if (d.shape === 'area') return g.points && g.points.length > 2 ? [g.points] : []
  if (d.shape === 'line') return stripOf(g.points ?? [], Math.max(0.05, g.size[1] || d.size[1]))
  return [footprint(g, pose ?? { at: g.at, rot: Number(g.rotation_deg) || 0 })]
}

/** What collides: a tree only its trunk; ground cover and parasols nothing. */
function solidOutlines(g: GardenItem, pose?: Pose): P2[][] {
  const d = gardenDefault(g.type)
  if (d.passable) return []
  if (d.trunk) {
    const at = pose?.at ?? g.at
    const r = Math.min(0.25, Math.min(g.size[0], g.size[1]) / 4)
    return [[[at[0] - r, at[1] - r], [at[0] + r, at[1] - r], [at[0] + r, at[1] + r], [at[0] - r, at[1] + r]]]
  }
  return outlinesOf(g, pose)
}


/** Translated copy of an item: its centre and all its points. */
export function movedItem(g: GardenItem, to: P2, rot = Number(g.rotation_deg) || 0): GardenItem {
  const d = sub(to, g.at)
  return { ...g, at: [round3(to[0]), round3(to[1])], rotation_deg: rot, ...(g.points ? { points: g.points.map(p => [round3(p[0] + d[0]), round3(p[1] + d[1])] as P2) } : {}) }
}

export interface Check { bad: boolean; reasons: string[] }

/**
 * What is wrong with an item where it stands: outside the plot, in the house, a building on the
 * prickmark, or on top of another solid item. Ground cover (uppfart, grus, gräs) may lie under
 * anything, and furniture may stand on a deck or paving.
 */
export function checkItem(b: Building, g: GardenItem, others: GardenItem[], pose?: Pose): Check {
  const d = gardenDefault(g.type)
  const reasons: string[] = []
  const outs = outlinesOf(g, pose)
  const shrink = (poly: P2[]) => { const c = centroidOf(poly); return poly.map(p => [p[0] + (c[0] - p[0]) * 0.004, p[1] + (c[1] - p[1]) * 0.004] as P2) }
  const pts = outs.flat()
  if (b.plot.length > 2 && pts.some(p => !pointIn(p, b.plot) && distToPoly(p, b.plot) > 0.02)) reasons.push('utanför tomten')
  if (g.onBalcony) {
    const pl = platformOf(b, g)
    if (!pl || !pts.every(p => pointIn(p, pl.polygon) || distToPoly(p, pl.polygon) < 0.02)) reasons.push('ryms inte på balkongen')
  } else if (outs.some(o => polysOverlap(shrink(o), b.footprint))) reasons.push('står i huset')
  if (d.building && b.noBuild && outs.some(o => polysOverlap(shrink(o), b.noBuild!))) reasons.push('på prickmark, som inte får bebyggas')
  const mine = solidOutlines(g, pose)
  if (mine.length) {
    for (const o of others) {
      if (o.id === g.id || standsOn(b, o) !== standsOn(b, g)) continue
      const od = gardenDefault(o.type)
      // furniture stands on a deck or paving; a deck may border paving
      if ((od.floor && !d.floor) || (d.floor && !od.floor)) continue
      const theirs = solidOutlines(o)
      if (theirs.some(t => mine.some(m => polysOverlap(shrink(m), shrink(t))))) { reasons.push(`krockar med ${o.name.toLowerCase()}`); break }
    }
  }
  return { bad: reasons.length > 0, reasons }
}

/** Whether an item covers any other solid item at all, a deck under a shed included: a new item is
 *  put where it stands clear of everything when there is room. */
export function coversAny(g: GardenItem, others: GardenItem[]) {
  const mine = solidOutlines(g)
  return others.some(o => o.id !== g.id && (o.onBalcony ? o.platformId ?? '*' : '') === (g.onBalcony ? g.platformId ?? '*' : '') && solidOutlines(o).some(t => mine.some(m => polysOverlap(m, t))))
}

export function distToPoly(p: P2, poly: P2[]) {
  let best = Infinity
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], c = poly[(i + 1) % poly.length], e = sub(c, a)
    const t = Math.max(0, Math.min(1, dot(sub(p, a), e) / (dot(e, e) || 1)))
    best = Math.min(best, Math.hypot(p[0] - a[0] - t * e[0], p[1] - a[1] - t * e[1]))
  }
  return best
}

/**
 * Faces a garden item snaps to: the plot boundary (facing in) and the house walls (facing out),
 * as placement.ts Face, so a shed's back goes flush to the boundary or the house like a sofa to a wall.
 */
export function gardenFaces(b: Building): Face[] {
  const out: Face[] = []
  const add = (poly: P2[], inward: boolean, id: string) => {
    let s = 0
    for (let i = 0; i < poly.length; i++) { const a = poly[i], c = poly[(i + 1) % poly.length]; s += a[0] * c[1] - c[0] * a[1] }
    const ccw = s > 0
    poly.forEach((a, i) => {
      const c = poly[(i + 1) % poly.length], e = sub(c, a), L = Math.hypot(e[0], e[1]) || 1
      // left of a→c is inside a counter-clockwise outline
      const left: P2 = [-e[1] / L, e[0] / L]
      const n: P2 = (ccw === inward) ? left : [-left[0], -left[1]]
      out.push({ a, b: c, n, wallId: id })
    })
  }
  if (b.plot.length > 2) add(b.plot, true, 'tomtgräns')
  if (b.footprint.length > 2) add(b.footprint, false, 'huset')
  return out
}

/** Snap a box item: 5 cm grid, back flush to the boundary or a house wall within 10 cm. */
export function snapGarden(b: Building, g: GardenItem, pose: Pose, faces: Face[], keepRot: boolean): Pose {
  return snapPose(b, g as unknown as FixtureItem, pose, faces, keepRot).pose
}

/** Distance from p along dir to the first edge of any of the polygons (max 30 m). */
export function rayToEdges(p: P2, dir: P2, polys: P2[][], max = 30): number | null {
  let best: number | null = null
  for (const poly of polys) {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], c = poly[(i + 1) % poly.length], e = sub(c, a)
      const den = cross(dir, e)
      if (Math.abs(den) < 1e-9) continue
      const ap = sub(a, p)
      const t = cross(ap, e) / den, s = cross(ap, dir) / den
      if (s < -1e-6 || s > 1 + 1e-6 || t < -0.02 || t > max) continue
      if (best == null || t < best) best = Math.max(0, t)
    }
  }
  return best
}

export interface GardenClearance { from: P2; to: P2; d: number; to_what: 'gräns' | 'huset' }

/** The free distance from each side of a box item to the plot boundary or the house, straight out. */
export function gardenClearances(b: Building, g: GardenItem, pose: Pose): GardenClearance[] {
  const t = (pose.rot * Math.PI) / 180
  const x: P2 = [Math.cos(t), Math.sin(t)], front: P2 = [Math.sin(t), -Math.cos(t)]
  const out: GardenClearance[] = []
  for (const [dir, half] of [[front, g.size[1] / 2], [[-front[0], -front[1]], g.size[1] / 2], [x, g.size[0] / 2], [[-x[0], -x[1]], g.size[0] / 2]] as [P2, number][]) {
    const o: P2 = [pose.at[0] + dir[0] * half, pose.at[1] + dir[1] * half]
    const tp = rayToEdges(o, dir, [b.plot]), th = g.onBalcony ? null : rayToEdges(o, dir, [b.footprint])
    const use = th != null && (tp == null || th < tp) ? { d: th, w: 'huset' as const } : tp != null ? { d: tp, w: 'gräns' as const } : null
    if (use && use.d < 12) out.push({ from: o, to: [o[0] + dir[0] * use.d, o[1] + dir[1] * use.d], d: use.d, to_what: use.w })
  }
  return out
}

/**
 * The platform an item stands on. One that is put on a platform (onBalcony): its own (platformId),
 * else the home's balcony. Any other piece of furniture whose middle is over a terrace or a porch
 * stands on that: those are built up from the ground, so there is no ground under them to stand on
 * (a piece added or dragged there, or saved before platforms were named, is on the deck, never
 * under it). A balcony is never guessed: under it is ground. null: on the ground.
 */
export function platformOf(b: Building, g: Pick<GardenItem, 'onBalcony' | 'platformId'> & Partial<Pick<GardenItem, 'at' | 'type'>>): { polygon: P2[]; floorLevel: number } | null {
  if (g.onBalcony) return (g.platformId ? b.platforms.find(p => p.id === g.platformId) : null) ?? b.balcony
  if (!g.at || !g.type) return null
  const d = gardenDefault(g.type)
  if (d.floor || d.shape !== 'box' || d.building) return null
  let best: Building['platforms'][number] | null = null
  for (const p of b.platforms) {
    if ((p.kind !== 'terrace' && p.kind !== 'porch') || p.polygon.length < 3 || !pointIn(g.at, p.polygon)) continue
    if (!best || p.floorLevel < best.floorLevel) best = p
  }
  return best
}
/** What an item stands on, as a key: things collide only with what stands on the same thing. */
const standsOn = (b: Building, g: GardenItem) => { const pl = platformOf(b, g); return pl ? `p${pl.floorLevel}|${pl.polygon[0]?.join()}` : '' }

/** Height an item stands at: on the balcony, on a deck or paving under its centre, or on the ground. */
export function standHeight(b: Building, g: GardenItem, all: GardenItem[]): number {
  const pl = platformOf(b, g)
  if (pl) return pl.floorLevel
  const d = gardenDefault(g.type)
  if (d.floor || d.shape !== 'box') return 0
  let h = 0
  for (const o of all) {
    if (o.id === g.id || o.onBalcony || !gardenDefault(o.type).floor) continue
    if (outlinesOf(o).some(poly => pointIn(g.at, poly))) h = Math.max(h, o.height)
  }
  return h
}

/** A new item of a type at a point, with the catalogue's size. */
export function newGardenItem(type: GardenType, at: P2, extra: Partial<GardenItem> = {}): GardenItem {
  const d = GARDEN_DEFAULTS[type]
  return {
    id: newId('gard'),
    type, name: d.label.replace(/ \(rita\)$/, ''), at: [round3(at[0]), round3(at[1])], size: [...d.size] as [number, number], rotation_deg: 0, height: d.height,
    ...(d.styles ? { style: d.styles[0].v } : {}),
    status: 'assumption', added: new Date().toISOString().slice(0, 10), by: 'hand',
    ...extra,
  }
}

/** A garden item as the fixture renderer draws it (box items only). */
export function asFixture(g: GardenItem, elevation: number): FixtureItem {
  return {
    id: g.id, floor: 'Tomt', type: g.type === 'egen' ? g.model ?? 'övrigt' : g.type, ...(g.catalogId ? { catalogId: g.catalogId } : {}), name: g.name, room: '', at: g.at, size: g.size, rotation_deg: Number(g.rotation_deg) || 0,
    height: g.height, elevation, furniture: true, status: g.status,
    ...(g.color ? { color: g.color } : {}), ...(g.style ? { style: g.style } : {}), ...(g.ivy ? { ivy: true } : {}),
  }
}

/** Garden items a walker bumps into (decks and paving are stood on instead, see surfaceHeight). */
export function gardenObstacles(b: Building) {
  return b.garden.flatMap(g => {
    const d = gardenDefault(g.type)
    if (d.passable || d.floor) return []
    if (d.shape === 'line') {
      const pts = g.points ?? []
      return pts.slice(1).map((p, i) => {
        const a = pts[i]
        return { c: [(a[0] + p[0]) / 2, (a[1] + p[1]) / 2] as P2, hx: Math.hypot(p[0] - a[0], p[1] - a[1]) / 2, hy: Math.max(0.05, g.size[1] || d.size[1]) / 2, angle: Math.atan2(p[1] - a[1], p[0] - a[0]), y0: 0, y1: g.height }
      })
    }
    const base = standHeight(b, g, b.garden)
    const s = d.trunk ? [0.3, 0.3] : g.size
    return [{ c: g.at, hx: s[0] / 2, hy: s[1] / 2, angle: ((Number(g.rotation_deg) || 0) * Math.PI) / 180, y0: base, y1: base + g.height }]
  })
}
