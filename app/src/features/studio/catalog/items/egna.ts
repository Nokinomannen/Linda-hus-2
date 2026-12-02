// Egna möbler: the four plain pieces a custom piece is drawn as when the catalogue has no model of
// its kind (features/studio/own). They are never offered in the lists (tag 'egen', see
// house/groups.ts `offered`) and never used by "Möblera åt mig" (no room types): a piece of one of
// these rows only comes from "Från nätet" or "Egna mått", under the name she or the reading gave it.
// The rows' own names say only how the piece is drawn (a search for "bord" must not find them).
// Each has a tag of its own first, so "Byt" (catalog/swap.ts) offers nothing for it: a swap takes the
// new row's size, and these have none of their own worth keeping. Every measure stretches from 10 cm to 6 m.
import { section, type RowOptions } from './helpers'

const row = section('tvatt-forvaring', { tier: 3 })
const any: RowOptions = { looks: ['paint'], searchWords: ['egen möbel'], stretch: { w: [10, 600], d: [10, 600], h: [10, 600] } }

export const EGNA = [
  row('egen-bord', 'Egen möbel med ben', [140, 80, 74], 'N:egen-bord', { ...any, tags: ['egen-ben', 'egen'], collide: 'top-only', surfaceAt: 0.74 }),
  row('egen-hylla', 'Egen möbel med hyllplan', [80, 30, 180], 'N:egen-hylla', { ...any, tags: ['egen-hyllplan', 'egen'], wallSnap: 'preferred' }),
  row('egen-skap', 'Egen möbel med dörrar', [100, 45, 90], 'N:egen-skap', { ...any, tags: ['egen-dorrar', 'egen'], wallSnap: 'preferred' }),
  row('egen-mobel', 'Egen möbel', [80, 50, 60], 'N:egen-mobel', { ...any, tags: ['egen-slat', 'egen'] }),
]
