// The rooms as she sees them in the house build's chrome: their names (roomNames.ts holds the
// table), which rooms are listed at all, and the ids the page and the tests find them by.
import type { Building, ERoom } from '../../../engine/building'
import { isWetRoom } from '../../../core/model/roomTypes'
import { roomDisplayName, roomInSentence } from './roomNames'

/** The name shown for a room of a floor. Rooms are named by the table in roomNames.ts; one missing there keeps its data name. */
export function displayName(b: Building, floorIdx: number, room: string): string {
  void b; void floorIdx
  return roomDisplayName(room)
}
export { roomInSentence }

/** A room the lists and the plan show: drawn, not an addition "(ej inritat)", with an outline. */
export const listed = (r: ERoom) => !r.addition && !r.outdoor && !!r.polygon && r.polygon.length > 2

/** The rooms of a floor that the lists show, once each, in the data's order. */
export function listedRooms(b: Building, floorIdx: number): ERoom[] {
  const seen = new Set<string>()
  return (b.floors[floorIdx]?.rooms ?? []).filter(r => {
    if (!listed(r) || seen.has(r.name)) return false
    seen.add(r.name)
    return true
  })
}

/** A room's key in the page's data attributes: '0|Kök'. */
export const roomKey = (floorIdx: number, room: string) => `${floorIdx}|${room}`

/** A room's name as an id part: 'Sovrum 4 (flygeln)' is 'sovrum-4-flygeln'. */
export function slug(name: string): string {
  return name.toLowerCase()
    .replace(/[åä]/g, 'a').replace(/ö/g, 'o').replace(/é/g, 'e')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
}

/**
 * The floor in words. A house of two floors has "nere" and "uppe". A house with more, or with a
 * basement, names each by what it is: "källaren" for a floor below the entry floor, "vinden" for an
 * attic on top, "nedre plan" and "övre plan" for two storeys between them (one storey alone is
 * "bottenvåningen"); any other floor has its own name.
 */
export function floorWord(b: Building, fi: number): 'nere' | 'uppe' | string {
  const n = b.floors.length
  if (n < 2) return ''
  if (n === 2 && b.entry === 0) return fi === 0 ? 'nere' : 'uppe'
  const f = b.floors[fi]
  const isAttic = (i: number) => i === n - 1 && i > b.entry && b.floors[i].kind === 'attic'
  const basements = b.entry
  if (fi < b.entry) return basements === 1 ? 'källaren' : f.name
  if (isAttic(fi)) return 'vinden'
  const storeys = b.floors.map((_, i) => i).filter(i => i >= b.entry && !isAttic(i))
  if (storeys.length === 1) return 'bottenvåningen'
  if (storeys.length === 2) return fi === storeys[0] ? 'nedre plan' : 'övre plan'
  return f.name
}

/** The second line of the room's heading: "på nedervåningen", "på övervåningen", "i källaren", "på vinden". */
export function floorLine(b: Building, fi: number): string {
  if (b.floors.length < 2) return ''
  const w = floorWord(b, fi)
  if (w === 'nere') return 'på nedervåningen'
  if (w === 'uppe') return 'på övervåningen'
  if (w === 'källaren') return 'i källaren'
  return `på ${w === b.floors[fi].name ? w.toLowerCase() : w}`
}

/** The tab of a floor: "Nere", "Uppe"; "Källaren", "Nedre plan", "Övre plan", "Vinden". */
export function floorTab(b: Building, fi: number): string {
  const w = floorWord(b, fi)
  return w ? w.charAt(0).toUpperCase() + w.slice(1) : 'Inne'
}

/** How furnished a room is, in words: "Tomt", "1 möbel", "6 möbler". */
export const statusText = (n: number) => (n === 0 ? 'Tomt' : n === 1 ? '1 möbel' : `${n} möbler`)
/**
 * A room the suggestions leave as it is: a bathroom, a toilet or a laundry keeps its fixed fittings
 * ("Möblera alla tomma rum åt mig" never furnishes it, so it is never called empty).
 */
export const keepsFittings = (r: Pick<ERoom, 'type'>) => isWetRoom(r.type)
/** The status of a room's card: how furnished it is, or "Fast inredning" for a wet room with no furniture. */
export const roomStatus = (r: Pick<ERoom, 'type'>, n: number) => (n === 0 && keepsFittings(r) ? 'Fast inredning' : statusText(n))

/** An area with a decimal comma: "13,4 m²". */
export const areaText = (a: number | null | undefined) => (a == null ? '' : `${(Math.round(a * 10) / 10).toLocaleString('sv-SE')} m²`)

/**
 * The definite ending of a piece of furniture's last word part, by what the word ends with: the
 * catalogue's names are compounds ("Dubbelsäng 180", "Soffbord runt"), and the last part decides.
 */
const PIECE_ENDINGS: [string, string][] = [
  ['säng', 'en'], ['soffa', 'n'], ['fåtölj', 'en'], ['stol', 'en'], ['bord', 'et'], ['hylla', 'n'], ['lampa', 'n'], ['matta', 'n'],
  ['byrå', 'n'], ['skåp', 'et'], ['garderob', 'en'], ['puff', 'en'], ['bänk', 'en'], ['pall', 'en'], ['spegel', 'n'], ['växt', 'en'],
  ['kruka', 'n'], ['sideboard', 'en'], ['schäslong', 'en'], ['vitrin', 'en'], ['kommod', 'en'], ['ö', 'n'], ['tavla', 'n'],
  ['skänk', 'en'], ['båge', 'n'], ['spis', 'en'], ['kyl', 'en'], ['piano', 't'], ['flygel', 'n'], ['ljusstake', 'n'], ['gran', 'en'],
  ['cykel', 'n'], ['löpband', 'et'], ['vagn', 'en'], ['krok', 'en'], ['ställ', 'et'], ['skärm', 'en'], ['kista', 'n'],
  // outside, on the terrace
  ['parasoll', 'et'], ['grill', 'en'], ['låda', 'n'], ['stolpe', 'n'], ['grupp', 'en'], ['solstolar', 'na'], ['staty', 'n'],
]
const definiteOf = (w: string): string | null => {
  if (w === 'tv' || w.startsWith('tv-')) return w === 'tv' ? 'tv:n' : `${w}en`
  const hit = PIECE_ENDINGS.filter(([e]) => w.endsWith(e) && w.length >= e.length).sort((a, b) => b[0].length - a[0].length)[0]
  return hit ? w + hit[1] : null
}

/**
 * The house build's names for the few catalogue entries whose own names are English or technical
 * ("Sideboard", "Tv 55 tum på bänk"): what the tiles, the dock and the list show. One place to
 * correct them.
 */
const HOUSE_LABELS: Record<string, string> = {
  Sideboard: 'Skänk',
  'Tv 55 tum på bänk': 'Tv på bänk',
  'Barstol, sits 65': 'Barstol',
  'Barnsäng 70 x 160': 'Barnsäng',
  // the terrace's garden things
  'Stol, smide med dyna': 'Järnstol',
  'Terrakottakruka med växt': 'Kruka med växt',
  'Solstolar, två': 'Solstolar',
  'Matgrupp ute (6 pers)': 'Matgrupp',
  'Matgrupp ute': 'Matgrupp',
  'Staty på pelare': 'Staty',
}
/** A catalogue name as the house build shows it: "Sideboard" is "Skänk". */
export const houseLabel = (name: string) => HOUSE_LABELS[name.trim()] ?? name

/**
 * "Fåtölj" gives "fåtöljen", "Soffa 2-sits" "soffan", "Dubbelsäng 180" "dubbelsängen"; a fitting
 * named by a phrase goes by its last word when the first is not a thing ("Öppen spis" is
 * "spisen"); a name whose words it does not know gives null (say "den" instead).
 */
export function pieceDefinite(name: string): string | null {
  const words = houseLabel(name).trim().toLowerCase().split(/[\s,]+/).filter(Boolean)
  if (!words.length) return null
  return definiteOf(words[0]) ?? (words.length > 1 ? definiteOf(words[words.length - 1]) : null)
}

/** Whether a piece's noun is neuter ("bordet", "skåpet"): it is "det", not "den". */
export const pieceNeuter = (name: string) => (pieceDefinite(name) ?? '').endsWith('t')
/** "den" or "det" for a piece. */
export const itWord = (name: string) => (pieceNeuter(name) ? 'det' : 'den')
/** An adjective's ending for a piece: "borttagen" or "borttaget". */
export const agree = (name: string, common: string, neuter: string) => (pieceNeuter(name) ? neuter : common)
/** "Fåtöljen", or the name itself when its definite form is not known. */
export const friendlyName = (name: string) => { const d = pieceDefinite(name); return d ? d.charAt(0).toUpperCase() + d.slice(1) : houseLabel(name) }
/** "en fåtölj" / "ett soffbord", from the label's first word: for "En till ..." */
export function pieceIndefinite(name: string): { art: 'en' | 'ett'; word: string } {
  const w = houseLabel(name).trim().split(/[\s,]+/)[0]?.toLowerCase() || 'möbel'
  return { art: pieceNeuter(name) ? 'ett' : 'en', word: w }
}
