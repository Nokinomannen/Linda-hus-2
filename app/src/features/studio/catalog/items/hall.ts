// Hall: somewhere to hang coats, sit down and put shoes.
import { section } from './helpers'

const row = section('hall', { rooms: ['hall'], wallSnap: 'preferred', tags: ['hall'] })

export const HALL = [
  row('skohylla', 'Skohylla', [80, 30, 50], 'E:skohylla', { looks: ['wood'], tier: 1, clearance: 0.5, tags: ['hall', 'förvaring'], searchWords: ['skohylla', 'skoställ', 'skor', 'skoförvaring'], stretch: { w: [50, 140] } }),
  row('skoskap', 'Skoskåp', [80, 25, 100], 'V:byrå', { looks: ['wood'], clearance: 0.5, surfaceAt: 1.0, tags: ['hall', 'förvaring'], searchWords: ['skoskåp', 'skoförvaring', 'skor', 'skåp'] }),
  row('hatthylla', 'Hatthylla med krokar', [80, 25, 30], 'E:klädkrokar', { looks: ['wood'], tier: 1, placement: 'wall', elevation: 1.55, wallSnap: 'required', clearance: 0.5, tags: ['hall', 'förvaring'], searchWords: ['hatthylla', 'klädkrokar', 'krokar', 'klädhängare', 'kapphylla', 'hängare'], stretch: { w: [50, 160] } }),
  row('hallbank', 'Bänk', [100, 38, 46], 'E:hallbänk', { looks: ['wood', 'fabric'], styleRole: 'accent', tier: 1, seat: true, clearance: 0.5, tags: ['hall', 'sittmöbel', 'bänk'], searchWords: ['hallbänk', 'bänk', 'sittbänk', 'skobänk'], stretch: { w: [60, 180] } }),
  row('avlastningsbord', 'Avlastningsbord', [100, 30, 80], 'V:bord', { looks: ['wood'], collide: 'top-only', surfaceAt: 0.8, rooms: ['hall', 'living'], tags: ['hall', 'bord'], searchWords: ['avlastningsbord', 'hallbord', 'konsolbord', 'smalt bord', 'bord'] }),
  row('kladhangare', 'Klädhängare golv', [50, 50, 175], 'N:kladhangare', { looks: ['wood', 'fabric'], tier: 3, shape: 'round', wallSnap: 'none', tags: ['hall', 'förvaring'], searchWords: ['klädhängare', 'rockhängare', 'hängare', 'hatthylla'] }),
  row('paraplystall', 'Paraplyställ', [25, 25, 50], 'N:paraplystall', { looks: ['paint'], tier: 3, shape: 'round', wallSnap: 'none', tags: ['hall'], searchWords: ['paraplyställ', 'paraply'] }),
]
