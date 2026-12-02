// Sovrum: beds, bedside tables, chests of drawers and wardrobes. A bed's head end is its back
// (against the wall) and its foot end its front. Beds ask for no free depth at the foot (a bed
// may stand with its foot to a wall); what a bed needs is a side to get in from, and the
// furnishing rules see to that.
import { section, type RowOptions } from './helpers'

const row = section('sovrum', { rooms: ['bedroom'] })
const bed: RowOptions = { looks: ['fabric', 'wood'], styleRole: 'bed', wallSnap: 'preferred', tags: ['säng'] }
const drawers: RowOptions = { looks: ['wood'], wallSnap: 'preferred', clearance: 0.6, tags: ['förvaring', 'byrå'] }
const wardrobe: RowOptions = { looks: ['front'], wallSnap: 'required', clearance: 0.7, tags: ['förvaring', 'garderob'] }

export const SOVRUM = [
  row('dubbelsang-180', 'Dubbelsäng 180', [180, 205, 50], 'E:dubbelsäng', { ...bed, tier: 1, searchWords: ['dubbelsäng', 'säng', 'säng 180', 'bred säng', 'sängar'] }),
  row('sang-160', 'Säng 160', [160, 205, 50], 'E:säng', { ...bed, tier: 1, searchWords: ['säng', 'dubbelsäng', 'säng 160', 'sängar'] }),
  row('sang-140', 'Säng 140', [140, 205, 50], 'V:säng', { ...bed, tier: 1, searchWords: ['säng', 'säng 140', 'ungdomssäng', 'sängar'] }),
  row('sang-120', 'Säng 120', [120, 205, 50], 'V:säng', { ...bed, searchWords: ['säng', 'säng 120', 'ungdomssäng', 'sängar'] }),
  row('enkelsang-90', 'Enkelsäng 90', [90, 205, 50], 'E:enkelsäng', { ...bed, tier: 1, rooms: ['bedroom', 'office'], searchWords: ['enkelsäng', 'säng', 'säng 90', 'gästsäng', 'sängar'] }),
  row('kontinentalsang', 'Kontinentalsäng 180 med gavel', [180, 215, 120], 'V:dubbelsäng', { ...bed, tier: 1, searchWords: ['kontinentalsäng', 'dubbelsäng', 'säng med gavel', 'sänggavel', 'säng'] }),
  row('dagbadd', 'Dagbädd', [85, 205, 70], 'V:enkelsäng', { ...bed, tier: 3, rooms: ['bedroom', 'office', 'living'], searchWords: ['dagbädd', 'säng', 'gästsäng', 'dagsäng'] }),
  row('nattduksbord', 'Nattduksbord', [45, 40, 50], 'E:nattduksbord', { looks: ['wood'], tier: 1, wallSnap: 'preferred', surfaceAt: 0.5, tags: ['bord', 'förvaring'], searchWords: ['nattduksbord', 'sängbord', 'nattygsbord', 'nattbord'] }),
  row('byra', 'Byrå', [80, 45, 80], 'E:byrå', { ...drawers, tier: 1, surfaceAt: 0.8, rooms: ['bedroom', 'hall', 'living'], searchWords: ['byrå', 'lådor', 'hurts', 'förvaring'] }),
  row('byra-hog', 'Byrå hög', [60, 45, 120], 'V:byrå', { ...drawers, surfaceAt: 1.2, searchWords: ['hög byrå', 'byrå', 'lådor'] }),
  row('byra-bred', 'Byrå bred', [160, 48, 78], 'V:byrå', { ...drawers, surfaceAt: 0.78, searchWords: ['bred byrå', 'byrå', 'lådor'] }),
  row('garderob-50', 'Garderob 50', [50, 60, 210], 'V:garderob', { ...wardrobe, tier: 1, rooms: ['bedroom', 'hall', 'closet'], searchWords: ['garderob', 'smal garderob', 'klädskåp', 'skåp'] }),
  row('garderob-100', 'Garderob 100', [100, 60, 210], 'E:garderob', { ...wardrobe, tier: 1, rooms: ['bedroom', 'hall', 'closet'], searchWords: ['garderob', 'klädskåp', 'skåp', 'garderober'], stretch: { w: [40, 300] } }),
  row('skjutdorrsgarderob', 'Skjutdörrsgarderob', [200, 66, 236], 'V:garderob', { ...wardrobe, clearance: 0.6, flags: ['sliding'], rooms: ['bedroom', 'hall'], searchWords: ['skjutdörrsgarderob', 'garderob med skjutdörrar', 'garderob', 'klädskåp'], stretch: { w: [120, 360] } }),
  row('kladstallning', 'Klädställning', [110, 45, 165], 'N:kladstallning', { looks: ['fabric'], tier: 3, wallSnap: 'preferred', clearance: 0.5, rooms: ['bedroom', 'closet', 'hall'], tags: ['förvaring'], searchWords: ['klädställning', 'klädstång', 'galgar', 'öppen garderob'] }),
]
