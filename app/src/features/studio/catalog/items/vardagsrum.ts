// Vardagsrum: sofas, armchairs, tables, media and storage.
import { section, type RowOptions } from './helpers'

const row = section('vardagsrum', { rooms: ['living'], tier: 2 })
const sofa: RowOptions = { looks: ['fabric', 'wood'], styleRole: 'seating', wallSnap: 'preferred', clearance: 0.45, tags: ['sittmöbel', 'soffa'] }
const shelf: RowOptions = { looks: ['wood'], wallSnap: 'preferred', clearance: 0.5, tags: ['förvaring', 'hylla'] }

export const VARDAGSRUM = [
  row('soffa-2', 'Soffa 2-sits', [160, 90, 80], 'V:soffa', { ...sofa, tier: 1, flags: ['seats2'], rooms: ['living', 'office'], searchWords: ['tvåsitssoffa', 'tvåsits', 'liten soffa', 'soffa', 'divan'] }),
  row('soffa-3', 'Soffa 3-sits', [220, 90, 80], 'E:soffa', { ...sofa, tier: 1, searchWords: ['tresitssoffa', 'tresits', 'soffa', 'couch'] }),
  row('soffa-4', 'Soffa 4-sits', [260, 95, 80], 'V:soffa', { ...sofa, flags: ['seats4'], searchWords: ['fyrsitssoffa', 'stor soffa', 'soffa'] }),
  row('hornsoffa', 'Hörnsoffa', [270, 160, 80], 'E:hörnsoffa', { ...sofa, tier: 1, searchWords: ['hörnsoffa', 'soffa med hörn', 'L-soffa', 'soffa'] }),
  row('divansoffa', 'Divansoffa', [280, 160, 80], 'V:hörnsoffa', { ...sofa, searchWords: ['divan', 'soffa med divan', 'schäslong', 'soffa'] }),
  row('baddsoffa', 'Bäddsoffa', [200, 95, 85], 'V:soffa', { ...sofa, flags: ['seats3'], rooms: ['living', 'office', 'bedroom'], searchWords: ['bäddsoffa', 'sovsoffa', 'gästsäng', 'soffa'] }),
  row('fatolj', 'Fåtölj', [80, 82, 80], 'E:fåtölj', { looks: ['fabric', 'wood'], styleRole: 'accent', tier: 1, clearance: 0.4, rooms: ['living', 'bedroom', 'office'], tags: ['sittmöbel'], searchWords: ['fåtölj', 'länstol', 'läsfåtölj', 'stol'] }),
  row('oronlappsfatolj', 'Öronlappsfåtölj', [80, 90, 105], 'G:oronlappsfatolj', { looks: ['fabric', 'wood'], styleRole: 'accent', tier: 3, clearance: 0.4, rooms: ['living', 'bedroom', 'office'], tags: ['sittmöbel'], searchWords: ['öronlappsfåtölj', 'fåtölj', 'länstol', 'läsfåtölj'] }),
  row('fotpall', 'Fotpall', [60, 45, 40], 'V:puff', { looks: ['fabric'], styleRole: 'accent', tags: ['sittmöbel'], searchWords: ['fotpall', 'pall', 'sittpuff'] }),
  row('puff', 'Puff rund', [50, 50, 42], 'E:puff', { looks: ['fabric'], styleRole: 'accent', shape: 'round', tier: 1, rooms: ['living', 'bedroom'], tags: ['sittmöbel'], searchWords: ['puff', 'sittpuff', 'pall'] }),
  row('soffbord', 'Soffbord', [120, 60, 42], 'E:soffbord', { looks: ['wood'], tier: 1, collide: 'top-only', surfaceAt: 0.42, tags: ['bord'], searchWords: ['soffbord', 'kaffebord', 'vardagsrumsbord', 'bord'], stretch: { w: [60, 160], d: [40, 90] } }),
  row('soffbord-runt', 'Soffbord runt', [90, 90, 42], 'V:soffbord', { looks: ['wood'], tier: 1, shape: 'round', flags: ['round'], collide: 'top-only', surfaceAt: 0.42, tags: ['bord'], searchWords: ['runt soffbord', 'soffbord', 'kaffebord', 'bord'] }),
  row('sidobord', 'Sidobord', [45, 45, 50], 'V:soffbord', { looks: ['wood'], shape: 'round', flags: ['round'], collide: 'top-only', surfaceAt: 0.5, rooms: ['living', 'bedroom'], tags: ['bord'], searchWords: ['sidobord', 'lampbord', 'litet bord', 'bord'] }),
  row('tv-bank', 'Tv-bänk', [180, 42, 45], 'E:tv-bänk', { looks: ['wood'], tier: 1, wallSnap: 'preferred', clearance: 0.4, surfaceAt: 0.45, rooms: ['living', 'bedroom'], tags: ['förvaring', 'tv'], searchWords: ['tv-bänk', 'tvbänk', 'tv bänk', 'mediabänk', 'tv-möbel'], stretch: { w: [100, 240] } }),
  row('tv-bank-liten', 'Tv-bänk liten', [120, 40, 45], 'V:tv-bänk', { looks: ['wood'], wallSnap: 'preferred', clearance: 0.4, surfaceAt: 0.45, rooms: ['living', 'bedroom'], tags: ['förvaring', 'tv'], searchWords: ['tv-bänk', 'tvbänk', 'liten tv-bänk', 'mediabänk'] }),
  row('tv-55', 'Tv 55 tum på bänk', [124, 24, 78], 'E:tv', { tier: 1, placement: 'surface', elevation: 0.45, rooms: ['living', 'bedroom'], tags: ['tv'], searchWords: ['tv', 'teve', 'television', 'skärm'] }),
  row('tv-65-vagg', 'Tv 65 tum på vägg', [145, 6, 84], 'V:tv', { tier: 1, placement: 'wall', elevation: 1.0, wallSnap: 'required', flags: ['wall'], rooms: ['living', 'bedroom'], tags: ['tv'], searchWords: ['tv', 'teve', 'väggtv', 'tv på vägg', 'skärm'] }),
  row('tv-75-vagg', 'Tv 75 tum på vägg', [168, 6, 97], 'V:tv', { placement: 'wall', elevation: 0.95, wallSnap: 'required', flags: ['wall'], tags: ['tv'], searchWords: ['tv', 'teve', 'stor tv', 'väggtv', 'skärm'] }),
  row('sideboard', 'Sideboard', [160, 45, 75], 'E:sideboard', { looks: ['wood'], tier: 1, wallSnap: 'preferred', clearance: 0.5, surfaceAt: 0.75, rooms: ['living', 'dining', 'hall'], tags: ['förvaring'], searchWords: ['sideboard', 'skänk', 'skåp', 'avlastning'], stretch: { w: [100, 220] } }),
  row('bokhylla', 'Bokhylla', [80, 30, 180], 'E:hylla', { ...shelf, tier: 1, rooms: ['living', 'office', 'bedroom', 'hall'], searchWords: ['bokhylla', 'hylla', 'bokhyllor', 'förvaring'], stretch: { w: [40, 120], h: [70, 240] } }),
  row('bokhylla-hog', 'Bokhylla hög', [80, 30, 200], 'V:hylla', { ...shelf, tier: 1, rooms: ['living', 'office', 'bedroom', 'storage'], searchWords: ['bokhylla', 'hög hylla', 'hylla'] }),
  row('bokhylla-lag', 'Bokhylla låg', [80, 30, 106], 'V:hylla', { ...shelf, surfaceAt: 1.06, rooms: ['living', 'office', 'bedroom', 'hall'], searchWords: ['bokhylla', 'låg hylla', 'hylla'] }),
  row('kubhylla', 'Kubhylla 2 x 4 fack', [77, 39, 147], 'V:hylla', { ...shelf, rooms: ['living', 'office', 'bedroom'], searchWords: ['kubhylla', 'fackhylla', 'hylla med fack', 'hylla'] }),
  row('vitrinskap', 'Vitrinskåp', [80, 40, 190], 'N:vitrinskap', { looks: ['wood'], tier: 3, wallSnap: 'preferred', clearance: 0.6, rooms: ['living', 'dining'], tags: ['förvaring'], searchWords: ['vitrinskåp', 'glasskåp', 'skåp', 'vitrin'] }),
  row('vagghylla', 'Vägghylla', [80, 25, 4], 'N:vagghylla', { looks: ['wood'], placement: 'wall', elevation: 1.5, wallSnap: 'required', surfaceAt: 0.04, rooms: ['living', 'kitchen', 'bedroom', 'office', 'hall', 'bathroom'], tags: ['förvaring', 'hylla'], searchWords: ['vägghylla', 'hylla', 'hyllplan', 'tavelhylla'], stretch: { w: [40, 200] } }),
  row('oppen-spis', 'Öppen spis med tegelomfattning', [150, 42, 240], 'N:oppen-spis', { tier: 3, fixed: true, wallSnap: 'required', clearance: 1.0, looks: ['paint'], tags: ['eldstad'], searchWords: ['eldstad', 'camino', 'tegelspis', 'murad spis'], stretch: { w: [90, 200], d: [30, 70], h: [200, 250] } }),
  row('valvbage', 'Valvbåge', [300, 16, 240], 'N:valvbage', { tier: 3, fixed: true, collide: 'none', looks: ['paint'], tags: ['bygg'], searchWords: ['båge', 'valv', 'rundbåge', 'arkad'], stretch: { w: [80, 500], d: [10, 60], h: [200, 250] } }),
  row('braskamin', 'Braskamin', [50, 45, 110], 'E:braskamin', { tier: 1, fixed: true, wallSnap: 'preferred', clearance: 1.0, tags: ['eldstad'], searchWords: ['braskamin', 'kamin', 'eldstad', 'öppen spis', 'kakelugn'] }),
  row('piano', 'Piano', [150, 60, 125], 'N:piano', { looks: ['paint'], tier: 3, wallSnap: 'preferred', clearance: 0.9, rooms: ['living', 'dining'], tags: ['instrument'], searchWords: ['piano', 'klaver', 'instrument'] }),
]
