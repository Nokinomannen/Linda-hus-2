// Belysning: lamps for the floor, the table, the wall and the ceiling.
import { section } from './helpers'

const row = section('belysning', { tags: ['lampa'] })

export const BELYSNING = [
  row('golvlampa', 'Golvlampa', [40, 40, 160], 'E:golvlampa', { looks: ['fabric'], styleRole: 'shade', shape: 'round', tier: 1, light: { lumen: 800, kelvin: 2700 }, rooms: ['living', 'bedroom', 'office'], searchWords: ['golvlampa', 'lampa', 'läslampa', 'stålampa', 'belysning'] }),
  row('bordslampa', 'Bordslampa', [30, 30, 48], 'E:bordslampa', { looks: ['fabric'], styleRole: 'shade', shape: 'round', tier: 1, placement: 'surface', elevation: 0.5, light: { lumen: 450, kelvin: 2700 }, rooms: ['living', 'bedroom', 'office', 'hall'], searchWords: ['bordslampa', 'lampa', 'sänglampa', 'fönsterlampa', 'belysning'] }),
  row('pendellampa', 'Pendellampa', [38, 38, 30], 'E:pendellampa', { looks: ['paint'], styleRole: 'lamp', shape: 'round', tier: 1, placement: 'ceiling', elevation: 1.55, collide: 'none', light: { lumen: 800, kelvin: 2700 }, rooms: ['kitchen', 'dining', 'living'], searchWords: ['pendellampa', 'taklampa', 'lampa över bordet', 'pendel', 'lampa', 'belysning'] }),
  row('plafond', 'Taklampa plafond', [40, 40, 10], 'N:plafond', { shape: 'round', tier: 1, placement: 'ceiling', elevation: 2.4, collide: 'none', light: { lumen: 1200, kelvin: 3000 }, rooms: ['bedroom', 'hall', 'living', 'office', 'kitchen', 'storage', 'closet', 'laundry', 'other'], searchWords: ['plafond', 'taklampa', 'lampa i taket', 'lampa', 'belysning'] }),
  row('vagglampa', 'Vägglampa', [25, 8, 8], 'E:lampa', { placement: 'wall', elevation: 2.1, wallSnap: 'required', collide: 'none', light: { lumen: 400, kelvin: 2700 }, rooms: ['hall', 'bedroom', 'living', 'storage'], searchWords: ['vägglampa', 'lampett', 'lampa', 'belysning'] }),
]
