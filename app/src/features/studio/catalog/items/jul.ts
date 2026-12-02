// Jul: a tree, a string of lights, the candlestick for the window and a wreath. Simple builders
// with the engine's own materials; the lights glow but cast no light, so they cost nothing while
// walking. None of them is placed by "Möblera åt mig".
import { section } from './helpers'

const row = section('jul', { tier: 2, tags: ['jul'] })

export const JUL = [
  row('julgran', 'Julgran', [110, 110, 200], 'N:julgran', { shape: 'round', looks: ['paint'], wallSnap: 'preferred', clearance: 0.3, rooms: ['living', 'dining', 'hall'], searchWords: ['julgran', 'gran', 'julträd', 'jul'], stretch: { w: [60, 160], d: [60, 160], h: [120, 260] } }),
  row('ljusslinga', 'Ljusslinga', [200, 4, 25], 'N:ljusslinga', { placement: 'wall', elevation: 2.0, wallSnap: 'required', collide: 'none', onWindow: true, rooms: ['living', 'dining', 'kitchen', 'bedroom', 'hall'], searchWords: ['ljusslinga', 'slinga', 'julbelysning', 'jul', 'ljus'], stretch: { w: [100, 400] } }),
  row('adventsljusstake', 'Adventsljusstake', [44, 12, 36], 'N:adventsljusstake', { placement: 'surface', elevation: 0.9, looks: ['wood'], rooms: ['living', 'dining', 'kitchen', 'bedroom'], searchWords: ['adventsljusstake', 'ljusstake', 'advent', 'jul', 'ljus'] }),
  row('julkrans', 'Julkrans', [45, 10, 45], 'N:julkrans', { shape: 'round', placement: 'wall', elevation: 1.45, wallSnap: 'required', collide: 'none', looks: ['fabric'], rooms: ['hall', 'living', 'dining', 'kitchen'], searchWords: ['julkrans', 'krans', 'dörrkrans', 'jul'] }),
]
