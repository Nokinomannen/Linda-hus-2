// The whole catalogue, section by section in the order the panel shows them.
import type { CatalogItem } from '../types'
import { ARBETSRUM } from './arbetsrum'
import { BADRUM } from './badrum'
import { BARNRUM } from './barnrum'
import { BELYSNING } from './belysning'
import { EGNA } from './egna'
import { HALL } from './hall'
import { JUL } from './jul'
import { KOK } from './kok'
import { MATTOR_DEKOR } from './mattor-dekor'
import { SOVRUM } from './sovrum'
import { TVATT_FORVARING } from './tvatt-forvaring'
import { UTE } from './ute'
import { VARDAGSRUM } from './vardagsrum'
import { VAXTER } from './vaxter'

export const CATALOG_ITEMS: readonly CatalogItem[] = [
  ...VARDAGSRUM, ...KOK, ...SOVRUM, ...HALL, ...BADRUM, ...TVATT_FORVARING, ...ARBETSRUM, ...BARNRUM, ...BELYSNING,
  ...MATTOR_DEKOR, ...VAXTER, ...JUL, ...UTE, ...EGNA,
]
