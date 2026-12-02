// Room types: behaviour hangs on the enum, the Swedish name is only for display.
import type { RoomType } from './types'

export const ROOM_TYPES: readonly RoomType[] = [
  'kitchen', 'living', 'bedroom', 'bathroom', 'wc', 'hall', 'laundry',
  'storage', 'closet', 'office', 'dining', 'balcony', 'garage', 'other',
]

/** Swedish display name of a type, for lists and for rooms that have no name of their own. */
export const ROOM_TYPE_SV: Record<RoomType, string> = {
  kitchen: 'Kök',
  living: 'Vardagsrum',
  bedroom: 'Sovrum',
  bathroom: 'Badrum',
  wc: 'WC',
  hall: 'Hall',
  laundry: 'Tvättstuga',
  storage: 'Förråd',
  closet: 'Klädkammare',
  office: 'Arbetsrum',
  dining: 'Matplats',
  balcony: 'Balkong',
  garage: 'Garage',
  other: 'Rum',
}

/** Rooms with water on the floor: tiles instead of parquet, no sofas. */
export const WET_ROOM_TYPES: readonly RoomType[] = ['bathroom', 'wc', 'laundry']
export const isWetRoom = (type: RoomType) => WET_ROOM_TYPES.includes(type)

/** Rooms that count as living space when areas are summed. */
export const isOutdoorType = (type: RoomType) => type === 'balcony'

// Order matters: the first group with a matching word wins, so the specific ones come first.
const SYNONYMS: [RoomType, string[]][] = [
  ['balcony', ['balkong', 'altan', 'terrass', 'uteplats', 'veranda', 'uterum']],
  ['garage', ['garage', 'carport']],
  ['closet', ['klk', 'klädkammare', 'kladkammare', 'wic', 'walk-in', 'walkin']],
  ['laundry', ['grovkök', 'grovkok', 'tvätt', 'tvatt', 'tvättstuga', 'tvattstuga', 'tvättrum', 'groventré', 'groventre']],
  ['wc', ['gwc', 'wc', 'toa', 'toalett', 'gästtoalett']],
  ['bathroom', ['bad', 'badrum', 'badr', 'dusch', 'duschrum', 'bastu']],
  ['kitchen', ['kök', 'kok', 'kokvrå', 'kitchen', 'pentry']],
  ['living', ['vardagsrum', 'vardagsr', 'vrum', 'allrum', 'sällskapsrum', 'salong', 'tv-rum', 'living']],
  ['dining', ['matplats', 'matrum', 'matsal', 'matvrå', 'dining']],
  ['bedroom', ['sov', 'sovrum', 'sovr', 'sovalkov', 'sovloft', 'bedroom', 'barnrum', 'gästrum', 'gastrum']],
  ['office', ['kontor', 'arbetsrum', 'arbetsr', 'arb', 'office', 'bibliotek']],
  ['closet', ['garderob', 'garderober']],
  ['storage', ['förråd', 'forrad', 'frd', 'förr', 'skafferi', 'källare', 'kallare', 'vind', 'teknikrum', 'teknik', 'pannrum', 'bod']],
  ['hall', ['hall', 'entré', 'entre', 'kapprum', 'korridor', 'passage', 'trapphall', 'vindfång', 'farstu']],
]

/**
 * The type a Swedish (or English) room label most likely means: 'Sov 2' is bedroom, 'GWC' is wc,
 * 'KLK (Sov 1)' is closet, 'Vardagsrum + Matplats' is living. 'other' when nothing matches.
 */
export function guessRoomType(label: string): RoomType {
  // words of letters (with å, ä, ö, é) and inner hyphens; digits and punctuation separate words
  const words = new Set(label.toLowerCase().replace(/\./g, '').split(/[^a-zåäöé-]+/).filter(Boolean))
  for (const [type, synonyms] of SYNONYMS) {
    if (synonyms.some(w => words.has(w))) return type
  }
  return 'other'
}
