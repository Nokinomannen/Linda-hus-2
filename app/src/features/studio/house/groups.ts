// "Alla möbler" in the house build's Lägg till sheet: the catalogue's ten indoor sections put into
// seven big rows she can tell apart at a glance ("Sitta", "Sova", "Bord", ...). Every piece of
// loose indoor furniture lands in exactly one row; fixed fittings (a kitchen, a bathroom) and
// outdoor things are not offered here. A piece is put in a row by its id where its section would
// mislead (a sofa is in the living-room section but is something to sit on), else by its section.
import { catalog, type CatalogCategory, type CatalogItem } from '../catalog'

export type GroupId = 'sitta' | 'sova' | 'bord' | 'forvara' | 'lampor' | 'mattor' | 'jul'

export const GROUPS: readonly { id: GroupId; name: string; hint: string }[] = [
  { id: 'sitta', name: 'Sitta', hint: 'Soffor, fåtöljer och stolar' },
  { id: 'sova', name: 'Sova', hint: 'Sängar' },
  { id: 'bord', name: 'Bord', hint: 'Matbord, soffbord och skrivbord' },
  { id: 'forvara', name: 'Förvara', hint: 'Hyllor, skåp, byråer, tv och annat' },
  { id: 'lampor', name: 'Lampor', hint: 'I taket, på golvet och på bordet' },
  { id: 'mattor', name: 'Mattor och växter', hint: 'Mattor, tavlor, speglar, gardiner och växter' },
  { id: 'jul', name: 'Jul', hint: 'Granen, ljusen och kransen' },
]

/** The row a section's pieces go in unless the piece itself says otherwise. */
const BY_SECTION: Partial<Record<CatalogCategory, GroupId>> = {
  vardagsrum: 'forvara', kok: 'bord', sovrum: 'forvara', hall: 'forvara', arbetsrum: 'bord', barnrum: 'sova',
  belysning: 'lampor', 'mattor-dekor': 'mattor', vaxter: 'mattor', jul: 'jul', 'tvatt-forvaring': 'forvara',
}

/** Pieces whose section would put them in the wrong row. */
const BY_ID: Record<string, GroupId> = {
  // things to sit on, wherever their section is
  'soffa-2': 'sitta', 'soffa-3': 'sitta', 'soffa-4': 'sitta', hornsoffa: 'sitta', divansoffa: 'sitta', baddsoffa: 'sitta',
  fatolj: 'sitta', oronlappsfatolj: 'sitta', fotpall: 'sitta', puff: 'sitta', stol: 'sitta', karmstol: 'sitta', barstol: 'sitta',
  'barstol-hog': 'sitta', pall: 'sitta', matbank: 'sitta', hallbank: 'sitta', kontorsstol: 'sitta', barnstol: 'sitta', motionscykel: 'sitta',
  // tables
  soffbord: 'bord', 'soffbord-runt': 'bord', sidobord: 'bord', nattduksbord: 'bord', avlastningsbord: 'bord', skotbord: 'bord', barnbord: 'bord',
  // beds
  'dubbelsang-180': 'sova', 'sang-160': 'sova', 'sang-140': 'sova', 'sang-120': 'sova', 'enkelsang-90': 'sova', kontinentalsang: 'sova', dagbadd: 'sova',
  // what is kept somewhere
  leksakslada: 'forvara', lopband: 'forvara',
}

/**
 * Whether the Lägg till sheet offers the piece at all: loose furniture, indoors. The plain pieces a
 * custom piece is drawn as (tag 'egen') come only from "Från nätet" and "Egna mått".
 */
export const offered = (it: CatalogItem) => !it.fixed && !it.outdoor && !it.tags.includes('egen')

/** The row of "Alla möbler" a piece is in; null for what the sheet does not offer. */
export function groupOf(it: CatalogItem): GroupId | null {
  if (!offered(it)) return null
  return BY_ID[it.id] ?? BY_SECTION[it.category] ?? null
}

/** The pieces of one row, in the catalogue's order. */
export function groupItems(id: GroupId, items: readonly CatalogItem[] = catalog.items): CatalogItem[] {
  return items.filter(it => groupOf(it) === id)
}
