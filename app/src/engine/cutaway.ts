// The cutaway of the house build: which walls of a floor drop to knee height, as in a dollhouse.
// In a room, the walls of that room that face her (the far ones) stay full height and every other
// wall of the floor is cut; on a whole floor (no room), the outer walls on the far side stay. The
// set depends only on the room and the 45° sector the camera is in, so it changes at most eight
// times in a full turn. Pure geometry.
import { pointInPolygon, wallDir, wallLength, type Building, type EWall, type P2 } from './building'
import { areaCentroid, borderWalls, normHeading, outerWalls, roomPoly } from './roomCam'

/** Cut walls end this far above their floor. */
export const CUT_HEIGHT = 1.0
const SECTOR = 45
/** A sector is kept until the heading is this far past its edge. */
const HYSTERESIS = 10
/** A wall of the room stays when its normal into the room points this much towards the camera. */
const KEEP_DOT = 0.25
/**
 * How far behind a wall standing full height (from the camera) the floor is hidden by it: a wall
 * 2.6 m tall seen at the lowest tilt (32°) hides about 4 m of floor behind it.
 */
const SHADOW = 4
/** The grid the room is sampled on to find out whether a wall hides part of it. */
const SAMPLE = 0.2

/** Points of a polygon on a grid, inside it. */
function samplesOf(poly: P2[]): P2[] {
  const xs = poly.map(p => p[0]), ys = poly.map(p => p[1])
  const out: P2[] = []
  for (let x = Math.min(...xs) + SAMPLE / 2; x < Math.max(...xs); x += SAMPLE)
    for (let y = Math.min(...ys) + SAMPLE / 2; y < Math.max(...ys); y += SAMPLE)
      if (pointInPolygon([x, y], poly)) out.push([x, y])
  return out
}

/**
 * Whether a wall that faces the camera would still stand in front of part of the room: a room that
 * wraps round a corner (an L, or a passage beside a bathroom) has walls that face her and yet stand
 * in the middle of the picture, with the room behind them. Such a wall is cut like a near wall.
 */
function hidesRoom(w: EWall, nIn: P2, toCam: P2, samples: P2[]): boolean {
  const u = wallDir(w), L = wallLength(w)
  const k = nIn[0] * toCam[0] + nIn[1] * toCam[1]
  if (k <= 0) return false
  for (const p of samples) {
    // how far the point lies behind the wall's centre line, seen from the room's side
    const d = (p[0] - w.a[0]) * nIn[0] + (p[1] - w.a[1]) * nIn[1]
    if (d > -(w.thickness / 2 + 0.05)) continue
    // the line from the point towards the camera meets the wall's line this far away
    const t = -d / k
    if (t > SHADOW) continue
    const s = (p[0] + t * toCam[0] - w.a[0]) * u[0] + (p[1] + t * toCam[1] - w.a[1]) * u[1]
    if (s > 0.05 && s < L - 0.05) return true
  }
  return false
}

/** The 45° sector a heading is in (0..7, sector k centred on k·45°), keeping `prev` within 10° past its edges. */
export function sectorOf(heading: number, prev?: number | null): number {
  const h = normHeading(heading)
  if (prev != null) {
    const d = Math.abs(((h - prev * SECTOR + 540) % 360) - 180)
    if (d <= SECTOR / 2 + HYSTERESIS) return prev
  }
  return Math.round(h / SECTOR) % (360 / SECTOR)
}

/** The horizontal direction from the pivot to the camera, for a sector. */
export function toCamera(sector: number): P2 {
  const h = (sector * SECTOR * Math.PI) / 180
  return [-Math.sin(h), -Math.cos(h)]
}

const memo = new Map<string, Set<string>>()
let memoFor: Building['floors'] | null = null

/**
 * The ids of the walls of floor `floorIdx` cut to CUT_HEIGHT, for a room (or the whole floor when
 * `roomName` is null) seen from `sector`. A wall the selected thing hangs on (`keepWallId`) is never cut.
 */
export function cutSet(b: Building, floorIdx: number, roomName: string | null, sector: number, keepWallId?: string | null): Set<string> {
  if (memoFor !== b.floors) { memo.clear(); memoFor = b.floors }
  const key = `${floorIdx}|${roomName ?? ''}|${sector}|${keepWallId ?? ''}`
  const hit = memo.get(key)
  if (hit) return hit
  const f = b.floors[floorIdx]
  const out = new Set<string>()
  if (!f) return out
  const toCam = toCamera(sector)
  const poly = roomName != null ? roomPoly(b, floorIdx, roomName) : null
  const kept = new Set<string>()
  const near = roomName != null ? (poly ? borderWalls(f, poly) : []) : outerWalls(f)
  const samples = poly ? samplesOf(poly) : []
  // a wall kept full height stands behind the room's middle, as seen from the camera
  const mid = poly ? areaCentroid(poly) : null
  const behind = (bw: { mid: P2 }) => !mid || (bw.mid[0] - mid[0]) * toCam[0] + (bw.mid[1] - mid[1]) * toCam[1] <= 0
  for (const bw of near) if (bw.nIn[0] * toCam[0] + bw.nIn[1] * toCam[1] >= KEEP_DOT && behind(bw) && !hidesRoom(bw.wall, bw.nIn, toCam, samples)) kept.add(bw.wall.id)
  for (const w of f.walls) if (!kept.has(w.id) && w.id !== keepWallId) out.add(w.id)
  memo.set(key, out)
  return out
}

/**
 * The columns of floor `floorIdx` cut to CUT_HEIGHT with the walls (by their index in the floor's
 * columns): every one on the whole floor and when `all` is set (from above, a small room); in a room,
 * every one but those in the room on its far side, which stand behind what she looks at.
 */
export function cutColumns(b: Building, floorIdx: number, roomName: string | null, sector: number, all = false): Set<number> {
  const f = b.floors[floorIdx]
  const out = new Set<number>()
  if (!f) return out
  const poly = roomName != null && !all ? roomPoly(b, floorIdx, roomName) : null
  const toCam = toCamera(sector)
  const mid = poly ? areaCentroid(poly) : null
  f.columns.forEach((c, i) => {
    const inRoom = !!poly && pointInPolygon(c.at, poly)
    const far = !!mid && (c.at[0] - mid[0]) * toCam[0] + (c.at[1] - mid[1]) * toCam[1] < 0
    if (!(inRoom && far)) out.add(i)
  })
  return out
}

/** Whether two cut sets hold the same walls. */
export const sameCut = (a: ReadonlySet<string> | null, c: ReadonlySet<string> | null) => a === c || (!!a && !!c && a.size === c.size && [...a].every(x => c.has(x)))
