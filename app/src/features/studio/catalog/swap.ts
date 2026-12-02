// Swapping one piece of furniture for another of the same family ("Byt ut"): the candidates, and
// the swap itself, which keeps the place, the turn and the wall the back stands against.
//
// A family is what the catalogue's tags say a piece is: sofas with sofas, beds with beds. A family
// of fewer than four is widened to the pieces that share its first tag (a chest of drawers is
// offered other storage), and the closest in size come first. Fixed fittings (a kitchen, a
// fireplace) belong to the house and are not offered a swap.
//
// Pure: no React, no store. The caller runs `applySwap` inside one `edit(...)`, so a swap is one
// step to undo.
import { itemFloor, pointInPolygon, type Building, type FixtureItem, type P2, type VariantState } from '../../../engine/building'
import { axes, overlapWhat, wallFaces } from '../../../engine/placement'
import { normDeg, rect, rectInside } from './geometry'
import { catalog } from './registry'
import type { CatalogItem } from './types'

/** One catalogue item offered as a swap. */
export type CatalogEntry = CatalogItem

/** The catalogue row a placed item came from, by its catalogue id, else by the engine's type. */
export function entryOf(item: Pick<FixtureItem, 'catalogId' | 'type'>): CatalogEntry | undefined {
  const own = item.catalogId ? catalog.get(item.catalogId) : undefined
  if (own) return own
  const direct = catalog.get(item.type)
  if (direct) return direct
  const id = catalog.idForEngineType(item.type)
  return id ? catalog.get(id) : undefined
}

const MIN = 4
const MAX = 10

/**
 * What `item` can be swapped for, the current item first: 4 to 10 entries, or none at all. With the
 * building as shown, only the pieces that fit in the item's room near its place are offered (then
 * there may be fewer than 4, and none when nothing else fits).
 */
export function swapCandidates(item: FixtureItem, limit = MAX, b?: Building): CatalogEntry[] {
  const cur = entryOf(item)
  if (!cur || cur.fixed) return []
  const max = Math.max(MIN, Math.min(MAX, limit))
  const key = (it: CatalogItem) => it.tags.join('+')
  const alike = (it: CatalogItem) => it.id !== cur.id && !it.fixed && it.outdoor === cur.outdoor && it.placement === cur.placement
  const w = item.size[0], d = item.size[1]
  const near = (it: CatalogItem) => Math.abs(it.size.w - w) + Math.abs(it.size.d - d) + Math.abs(it.size.h - (Number(item.height) || cur.size.h)) * 0.5
  const order = (a: CatalogItem, b: CatalogItem) => near(a) - near(b) || a.tier - b.tier
  const same = catalog.items.filter(it => alike(it) && key(it) === key(cur)).sort(order)
  let out = same
  if (out.length + 1 < MIN && cur.tags.length) {
    const first = cur.tags[0]
    const wider = catalog.items.filter(it => alike(it) && key(it) !== key(cur) && it.tags.includes(first)).sort(order)
    out = [...same, ...wider]
  }
  if (out.length + 1 < MIN) return []
  if (b) {
    const fit = out.filter(e => swapFits(b, item, e))
    return fit.length ? [cur, ...fit].slice(0, max) : []
  }
  return [cur, ...out].slice(0, max)
}

/** The engine's item type for a catalogue row: the builder that draws it. */
const engineType = (e: CatalogEntry) => (e.model.kind === 'procedural' ? e.model.builder : e.model.placeholder.builder)

/** Whether the item's back stands against a wall face (within 5 cm, square to it). */
function backOnWall(b: Building, it: FixtureItem): boolean {
  const { front } = axes(Number(it.rotation_deg) || 0)
  const d = it.size[1]
  const back: [number, number] = [it.at[0] - front[0] * d / 2, it.at[1] - front[1] * d / 2]
  for (const f of wallFaces(b, itemFloor(b, it))) {
    // the face looks the way the item's front does
    if (f.n[0] * front[0] + f.n[1] * front[1] < 0.99) continue
    const off = (back[0] - f.a[0]) * f.n[0] + (back[1] - f.a[1]) * f.n[1]
    if (Math.abs(off) > 0.05) continue
    const ex = f.b[0] - f.a[0], ey = f.b[1] - f.a[1], L = Math.hypot(ex, ey)
    const s = ((back[0] - f.a[0]) * ex + (back[1] - f.a[1]) * ey) / (L || 1)
    if (s > -0.05 && s < L + 0.05) return true
  }
  return false
}

const round3 = (v: number) => Math.round(v * 1000) / 1000

/** The outline of the walled room the item stands in, or null when it stands in none. */
function roomPolygonOf(b: Building, it: FixtureItem): P2[] | null {
  const f = b.floors[itemFloor(b, it)]
  const r = f?.rooms.find(x => x.polygon && x.polygon.length > 2 && pointInPolygon(it.at, x.polygon))
  return r?.polygon ?? null
}

/** Shifts in the item's own frame (along its width, towards its front), 5 cm apart, cheapest first. */
function shifts(backOnWall: boolean): [number, number][] {
  const key = backOnWall ? 'wall' : 'free'
  const hit = SHIFTS.get(key)
  if (hit) return hit
  const out: [number, number][] = []
  for (let i = -30; i <= 30; i++) for (let j = -30; j <= 30; j++) out.push([i * 0.05, j * 0.05])
  // a piece against a wall slides along it before it leaves it, and never goes into it
  const cost = ([x, f]: [number, number]) => (backOnWall ? Math.hypot(x, f * 2) + (f < 0 ? 10 : 0) : Math.hypot(x, f))
  out.sort((a, b) => cost(a) - cost(b) || Math.abs(a[1]) - Math.abs(b[1]))
  SHIFTS.set(key, out)
  return out
}
const SHIFTS = new Map<string, [number, number][]>()

/**
 * The nearest pose for `probe` near `at` that stays inside the room's outline and clear of the
 * walls, the stair and the fixed fittings, turned by `rot` or else a quarter or half turn; among the
 * ones about as near, one clear of the other furniture too. null when the piece fits nowhere near.
 */
function fittingPose(b: Building, probe: FixtureItem, poly: P2[] | null, at: P2, rot: number, backOnWall: boolean): { at: P2; rot: number } | null {
  const fixedOnly: Building = { ...b, items: b.items.filter(o => !o.furniture) }
  const w = probe.size[0], d = probe.size[1]
  // a few millimetres inside the walls, so the pose rounded to the millimetre is still inside
  const hard = (p: P2, r: number) => (!poly || rectInside(rect(p, w, d, r), poly, -0.003)) && overlapWhat(fixedOnly, probe, { at: p, rot: r }) == null
  const soft = (p: P2, r: number) => overlapWhat(b, probe, { at: p, rot: r }) == null
  for (const r of [rot, rot + 90, rot - 90, rot + 180]) {
    const { x, front } = axes(r)
    const turned = r !== rot
    let found: { p: P2; cost: number } | null = null
    for (const [sx, sf] of shifts(backOnWall && !turned)) {
      const cost = Math.hypot(sx, sf)
      if (found && cost > found.cost + SOFT_REACH) break
      const p: P2 = [at[0] + x[0] * sx + front[0] * sf, at[1] + x[1] * sx + front[1] * sf]
      if (!hard(p, r)) continue
      if (soft(p, r)) return { at: p, rot: r }
      if (!found) found = { p, cost }
    }
    if (found) return { at: found.p, rot: r }
  }
  return null
}

/** How much further a piece may move to stand clear of the other furniture as well. */
const SOFT_REACH = 0.3

/**
 * Where `entry` would stand if it replaced the item `it`: the same place and turn; a piece with its
 * back to a wall keeps its back on that wall, so a deeper sofa grows into the room. When that pose
 * reaches out of the room (through a wall or a wide opening) or into a wall, the stair or a fixed
 * fitting, the piece moves the least it must, along its wall first, else turns. null: it fits
 * nowhere near.
 */
export function swapPose(b: Building, it: FixtureItem, entry: CatalogEntry): { at: P2; rot: number } | null {
  const rot = Number(it.rotation_deg) || 0
  const { front } = axes(rot)
  const w = entry.size.w, d = entry.size.d
  const onWall = backOnWall(b, it)
  // keep the back line when it is on a wall, otherwise the middle
  const shift = onWall ? (d - it.size[1]) / 2 : 0
  const at: P2 = [it.at[0] + front[0] * shift, it.at[1] + front[1] * shift]
  const probe: FixtureItem = { ...it, type: engineType(entry), size: [w, d], height: entry.size.h, elevation: entry.placement === entryOf(it)?.placement ? Number(it.elevation) || 0 : entry.elevation, furniture: !entry.fixed }
  const pose = fittingPose(b, probe, roomPolygonOf(b, it), at, rot, onWall)
  return pose ? { at: [round3(pose.at[0]), round3(pose.at[1])], rot: normDeg(pose.rot) } : null
}

/** Whether `entry` can replace the item somewhere near its place, inside its room. */
export const swapFits = (b: Building, it: FixtureItem, entry: CatalogEntry) => swapPose(b, it, entry) != null

/**
 * Swap the item `itemId` for `entry` in the variant state. `b` is the building as shown (the
 * variant applied), where the item is read from. The new piece keeps the place and the turn; a
 * piece with its back to a wall keeps its back on that wall, so a deeper sofa grows into the room,
 * and it moves the least it must to stay inside the room and out of the walls (`swapPose`). When
 * the piece fits nowhere in the room, the nearest in size of its family that fits takes its place;
 * when none does, nothing changes. Returns the piece that went in, or null when nothing changed.
 * Its fabric and wood colours stay when the new piece takes them. An example piece from "Möblera
 * åt mig" becomes the customer's own, so the next suggestion leaves it.
 */
export function applySwap(s: VariantState, itemId: string, entry: CatalogEntry, b: Building): CatalogEntry | null {
  const it = b.items.find(x => x.id === itemId)
  if (!it) return null
  let pose = swapPose(b, it, entry)
  if (!pose) {
    const near = (e: CatalogEntry) => Math.abs(e.size.w - entry.size.w) + Math.abs(e.size.d - entry.size.d)
    const cur = entryOf(it)
    for (const e of swapCandidates(it).filter(e => e.id !== entry.id && e.id !== cur?.id).sort((a, c) => near(a) - near(c))) {
      pose = swapPose(b, it, e)
      if (pose) { entry = e; break }
    }
  }
  if (!pose) return null
  const { at, rot } = pose
  const w = entry.size.w, d = entry.size.d
  const fabric = entry.looks.includes('fabric') || entry.looks.includes('paint')
  const wood = entry.looks.includes('wood')
  const example = it.params?.source === 'moblera-at-mig'
  const patch: Partial<FixtureItem> = {
    catalogId: entry.id, type: engineType(entry), name: entry.name,
    size: [w, d], height: entry.size.h, at, rotation_deg: rot,
    elevation: entry.placement === entryOf(it)?.placement ? Number(it.elevation) || 0 : entry.elevation,
    furniture: !entry.fixed,
    shape: entry.shape === 'round' ? 'rund' : undefined,
    color: fabric ? it.color : undefined,
    finish: wood ? it.finish : undefined,
    status: 'assumption',
    ...(example ? { placedBy: 'user' as const, params: undefined, note: undefined } : {}),
  }
  const added = s.addedItems.find(x => x.id === itemId)
  if (added) {
    Object.assign(added, patch)
    for (const k of Object.keys(patch) as (keyof FixtureItem)[]) if (added[k] === undefined) delete added[k]
    return entry
  }
  const prev = s.items[itemId]
  if (prev === null) return null
  s.items[itemId] = { ...(prev ?? {}), ...patch }
  return entry
}
