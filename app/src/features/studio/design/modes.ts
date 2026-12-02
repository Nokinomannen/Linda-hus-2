// The two furnishings that come with the house, as steps on her own:
//
//   "Som på bilderna"   the furniture of the locked base idea (the listing's photos), put back
//   "Tomt hus"          the same house without loose furniture; what is fixed (kitchen, bathrooms,
//                       wardrobes, the fireplace) belongs to the house and stays
//
// and the same two for one room. Each is one change of the working copy, so one step for Ångra.
// The functions here only change a VariantState handed to them (inside the store's `edit`) and tell
// what of hers a step would discard, so the page can ask first. Pure: no React, no three.js.
import { pruneRemoved, type Building, type FixtureItem, type VariantState } from '../../../engine/building'

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T

/** The loose furniture of a state as it stands: the pieces it added and the house's own loose pieces, with their edits. */
export function looseFurniture(base: Building, s: VariantState): FixtureItem[] {
  const out: FixtureItem[] = []
  for (const it of base.items) {
    if (!it.furniture) continue
    const e = s.items[it.id]
    if (e === null) continue
    out.push(e ? { ...it, ...e } : it)
  }
  for (const it of s.addedItems) {
    const e = s.items[it.id]
    if (e === null) continue
    const now = e ? { ...it, ...e } : it
    if (now.furniture) out.push(now)
  }
  return out
}

const near = (a: number | undefined, b: number | undefined, tol: number) => Math.abs((Number(a) || 0) - (Number(b) || 0)) <= tol
const turn = (a: number | undefined, b: number | undefined) => Math.abs(((((Number(a) || 0) - (Number(b) || 0)) % 360) + 540) % 360 - 180) <= 0.1

/** Whether two pieces are the same piece in the same place, size and colour (to the millimetre). */
export function samePiece(a: FixtureItem, b: FixtureItem): boolean {
  return a.id === b.id && (a.catalogId ?? a.type) === (b.catalogId ?? b.type) && a.name === b.name && a.floor === b.floor
    && near(a.at[0], b.at[0], 0.002) && near(a.at[1], b.at[1], 0.002) && turn(a.rotation_deg, b.rotation_deg)
    && near(a.size[0], b.size[0], 0.002) && near(a.size[1], b.size[1], 0.002) && near(a.height, b.height, 0.002) && near(a.elevation, b.elevation, 0.002)
    && (a.color ?? '').toLowerCase() === (b.color ?? '').toLowerCase() && (a.finish ?? '') === (b.finish ?? '')
}

/**
 * The pieces standing now that are hers: added by her, or a piece of the listing she has moved,
 * turned, resized or recoloured. These are what "Tomt hus" and "Som på bilderna" would discard.
 */
export function herPieces(base: Building, s: VariantState, listing: VariantState | null): FixtureItem[] {
  const then = new Map((listing ? looseFurniture(base, listing) : []).map(it => [it.id, it]))
  return looseFurniture(base, s).filter(it => { const was = then.get(it.id); return !was || !samePiece(it, was) })
}

/** The listing's pieces that do not stand in the house now. */
export function missingPieces(base: Building, s: VariantState, listing: VariantState | null): FixtureItem[] {
  if (!listing) return []
  const now = new Set(looseFurniture(base, s).map(it => it.id))
  return looseFurniture(base, listing).filter(it => !now.has(it.id))
}

export type Furnishing = 'bilderna' | 'tomt' | 'eget'
/** What the furniture of a state is: exactly the listing's, none at all, or her own. */
export function furnishingOf(base: Building, s: VariantState, listing: VariantState | null): Furnishing {
  const now = looseFurniture(base, s)
  if (!now.length) return 'tomt'
  return listing && !herPieces(base, s, listing).length && !missingPieces(base, s, listing).length ? 'bilderna' : 'eget'
}

/** Takes pieces away, by id (all loose furniture when no ids are given). Fixed fittings are never touched. */
export function emptyFurniture(base: Building, s: VariantState, ids?: Iterable<string>): number {
  const loose = new Set(looseFurniture(base, s).map(it => it.id))
  const go = ids ? [...ids].filter(id => loose.has(id)) : [...loose]
  for (const id of go) s.items[id] = null
  pruneRemoved(s)
  return go.length
}

/**
 * Puts the listing's furniture back. With no `part`: in the whole house, and everything loose that
 * stands there now goes. With a `part` (one room): `remove` are the ids standing in the room now
 * and `restore` the listing's pieces that belong in it; a piece of the room that she has carried
 * to another room comes back from there. Colours, floors and the garden are not touched.
 */
export function restoreListing(base: Building, s: VariantState, listing: VariantState, part?: { remove: Iterable<string>; restore: Iterable<string> }): void {
  const back = part ? new Set(part.restore) : null
  const pieces = looseFurniture(base, listing).filter(it => !back || back.has(it.id))
  emptyFurniture(base, s, part ? [...part.remove, ...pieces.map(it => it.id)] : undefined)
  const baseIds = new Set(base.items.map(it => it.id))
  const added = new Map(listing.addedItems.map(it => [it.id, it]))
  for (const it of pieces) {
    if (baseIds.has(it.id)) {
      // a loose piece of the house itself: as the listing has it (its own edit of it, or none)
      const e = listing.items[it.id]
      if (e) s.items[it.id] = clone(e)
      else delete s.items[it.id]
      continue
    }
    const src = added.get(it.id)
    if (!src) continue
    s.addedItems = s.addedItems.filter(x => x.id !== it.id)
    s.addedItems.push(clone(src))
    const e = listing.items[it.id]
    if (e) s.items[it.id] = clone(e)
    else delete s.items[it.id]
  }
}
