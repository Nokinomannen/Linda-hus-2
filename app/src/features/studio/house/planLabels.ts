// Where the small plan puts a room's name: at the point of the room furthest from its edges, on one
// line or two (split at a space), and only when the whole name fits inside the room. Pure; the width
// of a name is measured with a canvas in the browser and estimated elsewhere.

/** The names in the plan: 14 px, never smaller (spec 2.12). */
export const NAME_PX = 14
const NAME_FONT = `600 ${NAME_PX}px 'Source Sans House', 'Source Sans 3', system-ui, sans-serif`
type Pt = [number, number]

let measure: CanvasRenderingContext2D | null | undefined
/** The width of a name at the plan's size (a fair guess where there is no canvas to measure with). */
export function nameWidth(t: string): number {
  if (measure === undefined) {
    measure = null
    try { if (typeof document !== 'undefined' && !/jsdom/i.test(navigator.userAgent)) measure = document.createElement('canvas').getContext('2d') } catch { measure = null }
  }
  if (measure) { measure.font = NAME_FONT; return measure.measureText(t).width }
  return t.length * NAME_PX * 0.55
}

export function inside(p: Pt, poly: Pt[]): boolean {
  let c = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j]
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c
  }
  return c
}
function edgeDist(p: Pt, poly: Pt[]): number {
  let d = Infinity
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length]
    const vx = b[0] - a[0], vy = b[1] - a[1], L2 = vx * vx + vy * vy || 1
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / L2))
    d = Math.min(d, Math.hypot(p[0] - a[0] - t * vx, p[1] - a[1] - t * vy))
  }
  return d
}
/** The point of a room (in the plan's px) furthest from its edges: where its name and the hit go. */
export function poleOf(pts: Pt[]): Pt {
  const xs = pts.map(q => q[0]), ys = pts.map(q => q[1])
  const c: Pt = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]
  let best = c, bd = -Infinity
  for (let x = Math.min(...xs) + 1; x < Math.max(...xs); x += 2)
    for (let y = Math.min(...ys) + 1; y < Math.max(...ys); y += 2) {
      if (!inside([x, y], pts)) continue
      // furthest from the edges; of points about as far (a long room), the one nearest the middle
      const d = edgeDist([x, y], pts) - 0.05 * Math.hypot(x - c[0], y - c[1])
      if (d > bd) { bd = d; best = [x, y] }
    }
  return best
}
/** The lines of a name that fit inside a room round `at` (one line, or two split at a space), or null. */
export function fitName(name: string, at: Pt, pts: Pt[], width: (t: string) => number = nameWidth): string[] | null {
  const words = name.split(' ')
  const tries: string[][] = [[name]]
  for (let i = 1; i < words.length; i++) tries.push([words.slice(0, i).join(' '), words.slice(i).join(' ')])
  for (const lines of tries) {
    const w = Math.max(...lines.map(width)) + 6, h = lines.length * (NAME_PX + 2) + 4
    const box: Pt[] = []
    for (const fx of [-0.5, 0, 0.5]) for (const fy of [-0.5, 0, 0.5]) box.push([at[0] + fx * w, at[1] + fy * h])
    if (box.every(q => inside(q, pts))) return lines
  }
  return null
}

/** A name placed in the plan: its lines, its box (centre x, y, width, height), and whether it sits on a plate of its own. */
export interface PlacedName { lines: string[]; box: { x: number; y: number; w: number; h: number }; plate: boolean }
/** Rooms smaller than this (m²) carry no name in the plan, as in Hela huset (a closet, a store). */
export const NAMELESS_M2 = 3

const boxOf = (lines: string[], at: Pt, width: (t: string) => number, pad: number) => ({ x: at[0], y: at[1], w: Math.max(...lines.map(width)) + pad * 2, h: lines.length * (NAME_PX + 2) + 4 })
const apart = (a: PlacedName['box'], b: PlacedName['box']) => Math.abs(a.x - b.x) * 2 >= a.w + b.w + 2 || Math.abs(a.y - b.y) * 2 >= a.h + b.h + 2

/**
 * The names of a floor's rooms in the plan, the largest rooms first. A name that fits inside its
 * room is written on the room; one that does not goes on a small plate of its own at the room's
 * middle, when the plate lies mostly on that room, stays inside the plan and keeps clear of the
 * names already placed and of the other rooms' middles. The room she is in (`skip`) and the tiny
 * rooms get none (the plan names any room while a finger or the mouse is on it).
 */
export function placeNames(rooms: { key: string; name: string; pts: Pt[]; pole: Pt; area: number }[], skip: string | null, size: { w: number; h: number }, width: (t: string) => number = nameWidth): Map<string, PlacedName> {
  const out = new Map<string, PlacedName>()
  const placed: PlacedName['box'][] = []
  for (const r of [...rooms].sort((a, b) => b.area - a.area)) {
    if (r.key === skip || r.area < NAMELESS_M2) continue
    // inside the plan, clear of the names placed before, and never over another room's middle (where a tap for it goes)
    const ok = (b: PlacedName['box']) => b.x - b.w / 2 >= 1 && b.x + b.w / 2 <= size.w - 1 && b.y - b.h / 2 >= 1 && b.y + b.h / 2 <= size.h - 1 && placed.every(p => apart(p, b))
      && rooms.every(o => o.key === r.key || Math.abs(o.pole[0] - b.x) * 2 > b.w + 4 || Math.abs(o.pole[1] - b.y) * 2 > b.h + 4)
    const inRoom = fitName(r.name, r.pole, r.pts, width)
    let got: PlacedName | null = null
    if (inRoom) { const b = boxOf(inRoom, r.pole, width, 3); if (ok(b)) got = { lines: inRoom, box: b, plate: false } }
    if (!got) {
      const words = r.name.split(' ')
      const tries: string[][] = [[r.name]]
      for (let i = 1; i < words.length; i++) tries.push([words.slice(0, i).join(' '), words.slice(i).join(' ')])
      for (const lines of tries) {
        // a plate at the edge of the plan is moved in, as long as it still covers its room's middle
        const b = boxOf(lines, r.pole, width, 5)
        b.x = Math.min(size.w - 1 - b.w / 2, Math.max(1 + b.w / 2, b.x))
        b.y = Math.min(size.h - 1 - b.h / 2, Math.max(1 + b.h / 2, b.y))
        const covers = Math.abs(b.x - r.pole[0]) * 2 < b.w && Math.abs(b.y - r.pole[1]) * 2 < b.h
        // and lies mostly on its own room, so it never reads as the name of the room next door
        let own = 0
        for (const fx of [-0.4, 0, 0.4]) for (const fy of [-0.4, 0, 0.4]) if (inside([b.x + fx * b.w, b.y + fy * b.h], r.pts)) own++
        if (covers && own >= 6 && ok(b)) { got = { lines, box: b, plate: true }; break }
      }
    }
    if (got) { out.set(r.key, got); placed.push(got.box) }
  }
  return out
}
