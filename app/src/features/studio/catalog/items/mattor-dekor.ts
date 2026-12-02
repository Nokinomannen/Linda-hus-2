// Mattor och dekor: rugs, curtains, pictures and mirrors.
import { section, type RowOptions } from './helpers'

const row = section('mattor-dekor', { collide: 'none' })
const rug: RowOptions = { placement: 'rug', looks: ['fabric'], styleRole: 'rug', tags: ['matta'] }
const onWall: RowOptions = { placement: 'wall', wallSnap: 'required', tags: ['väggdekor'] }

export const MATTOR_DEKOR = [
  row('matta-200x300', 'Matta 200 x 300', [200, 300, 1.2], 'E:matta', { ...rug, tier: 1, rooms: ['living', 'dining', 'bedroom'], searchWords: ['matta', 'stor matta', 'vardagsrumsmatta', 'ryamatta'], stretch: { w: [60, 400], d: [60, 500] } }),
  row('matta-160x230', 'Matta 160 x 230', [160, 230, 1.2], 'V:matta', { ...rug, tier: 1, rooms: ['living', 'dining', 'bedroom', 'office'], searchWords: ['matta', 'mellanstor matta', 'sovrumsmatta'] }),
  row('matta-rund', 'Rund matta 200', [200, 200, 1.2], 'E:matta-rund', { ...rug, tier: 1, shape: 'round', rooms: ['living', 'bedroom', 'dining'], searchWords: ['rund matta', 'matta'], stretch: { w: [80, 300], d: [80, 300] } }),
  row('dorrmatta', 'Dörrmatta', [90, 60, 1.2], 'V:matta', { ...rug, rooms: ['hall'], searchWords: ['dörrmatta', 'hallmatta', 'entrématta', 'matta'] }),
  row('gardin', 'Gardin för fönster', [160, 12, 240], 'E:gardin', { placement: 'wall', elevation: 0.04, wallSnap: 'required', onWindow: true, looks: ['fabric'], styleRole: 'curtain', tier: 1, rooms: ['living', 'bedroom', 'dining', 'office', 'kitchen'], tags: ['fönster'], searchWords: ['gardin', 'gardiner', 'draperi', 'fönster'], stretch: { w: [60, 400], h: [120, 300] } }),
  row('rullgardin', 'Rullgardin', [120, 5, 140], 'N:rullgardin', { placement: 'wall', elevation: 0.9, wallSnap: 'required', onWindow: true, looks: ['fabric'], styleRole: 'curtain', tier: 3, rooms: ['bedroom', 'office', 'kitchen', 'bathroom'], tags: ['fönster'], searchWords: ['rullgardin', 'mörkläggning', 'gardin', 'persienn', 'fönster'], stretch: { w: [40, 240], h: [60, 240] } }),
  row('tavla', 'Tavla', [70, 3, 50], 'E:tavla', { ...onWall, elevation: 1.3, looks: ['wood', 'paint'], styleRole: 'art', tier: 1, rooms: ['living', 'bedroom', 'hall', 'dining', 'office', 'kitchen'], searchWords: ['tavla', 'konst', 'poster', 'affisch', 'bild', 'ram'], stretch: { w: [20, 200], h: [20, 200] } }),
  row('tavla-stor', 'Tavla stor', [100, 3, 70], 'V:tavla', { ...onWall, elevation: 1.2, looks: ['wood', 'paint'], styleRole: 'art', rooms: ['living', 'bedroom', 'hall', 'dining', 'office'], searchWords: ['stor tavla', 'tavla', 'konst', 'poster', 'bild'] }),
  row('spegel-rund', 'Rund spegel', [80, 3, 80], 'N:spegel-rund', { ...onWall, elevation: 1.1, looks: ['wood'], shape: 'round', rooms: ['hall', 'bedroom', 'living', 'bathroom'], tags: ['spegel', 'väggdekor'], searchWords: ['rund spegel', 'spegel', 'väggspegel'] }),
  row('vaggspegel', 'Väggspegel', [50, 3, 140], 'N:vaggspegel', { ...onWall, elevation: 0.3, looks: ['wood'], rooms: ['hall', 'bedroom', 'closet'], tags: ['spegel', 'väggdekor'], searchWords: ['väggspegel', 'spegel', 'helfigursspegel', 'hallspegel'] }),
  row('golvspegel', 'Golvspegel', [60, 12, 170], 'E:spegel', { collide: 'solid', looks: ['wood'], tier: 1, wallSnap: 'preferred', clearance: 0.6, rooms: ['bedroom', 'hall', 'closet'], tags: ['spegel'], searchWords: ['golvspegel', 'spegel', 'helfigursspegel'] }),
]
