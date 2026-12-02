// Ute: furniture for the balcony and terrace, and what stands on the plot. Sheds, carports and
// greenhouses are buildings: the plot's own rules decide where they may stand (`building`), and
// those rules live with the site, not here.
import { section, type RowOptions } from './helpers'

const row = section('ute', { outdoor: true, tags: ['ute'] })
const furniture: RowOptions = { rooms: ['balcony'], tags: ['ute', 'utemöbel'] }
const built: RowOptions = { building: true, looks: ['paint'], tags: ['ute', 'bygga'] }
const ground: RowOptions = { collide: 'none', tags: ['ute', 'mark'] }
const plant: RowOptions = { shape: 'round', tags: ['ute', 'växt'] }

export const UTE = [
  row('loungesoffa', 'Loungesoffa', [200, 85, 72], 'E:loungesoffa', { ...furniture, looks: ['fabric'], styleRole: 'outdoor', tier: 1, wallSnap: 'preferred', clearance: 0.45, searchWords: ['loungesoffa', 'utesoffa', 'balkongsoffa', 'soffa', 'loungemöbler'] }),
  row('matgrupp-ute', 'Matgrupp ute', [200, 190, 75], 'E:matgrupp-ute', { ...furniture, looks: ['wood'], tier: 1, searchWords: ['matgrupp', 'utebord', 'trädgårdsmöbler', 'bord och stolar', 'utemöbler'] }),
  row('solstolar', 'Solstolar, par', [170, 195, 45], 'E:solstolar', { ...furniture, looks: ['fabric'], styleRole: 'outdoor', tier: 1, searchWords: ['solstol', 'solstolar', 'solsäng', 'vilstol'] }),
  row('parasoll', 'Parasoll', [300, 300, 250], 'E:parasoll', { ...furniture, looks: ['fabric'], styleRole: 'outdoor', tier: 1, shape: 'round', collide: 'none', searchWords: ['parasoll', 'solskydd', 'parasol'] }),
  row('grill', 'Grill', [125, 60, 115], 'E:grill', { ...furniture, tier: 1, clearance: 0.8, searchWords: ['grill', 'gasolgrill', 'kolgrill', 'utekök'] }),
  row('planteringslada', 'Planteringslåda', [120, 50, 50], 'E:planteringslåda', { ...furniture, looks: ['wood'], tier: 1, tags: ['ute', 'växt'], searchWords: ['planteringslåda', 'odlingslåda', 'blomlåda', 'balkonglåda', 'odling'], stretch: { w: [60, 240] } }),
  row('pallkrage', 'Pallkrage', [120, 80, 20], 'V:planteringslåda', { looks: ['wood'], tags: ['ute', 'växt'], searchWords: ['pallkrage', 'odlingslåda', 'odling', 'grönsaksland'] }),
  row('vaxthus', 'Växthus', [220, 300, 230], 'N:vaxthus', { ...built, looks: [], searchWords: ['växthus', 'drivhus', 'odling', 'orangeri'] }),
  row('forrad-litet', 'Förråd 2 x 1,5 m', [200, 150, 220], 'E:förråd-litet', { ...built, tier: 1, searchWords: ['förråd', 'friggebod', 'bod', 'redskapsbod', 'litet förråd'] }),
  row('forrad-stort', 'Förråd 3 x 2 m', [300, 200, 240], 'E:förråd-stort', { ...built, tier: 1, searchWords: ['förråd', 'friggebod', 'bod', 'stort förråd', 'attefallshus'] }),
  row('carport', 'Carport', [350, 600, 270], 'N:carport', { ...built, rooms: [], searchWords: ['carport', 'biltak', 'garage', 'bilplats'] }),
  row('cykelstall', 'Cykelställ med tak', [240, 180, 210], 'E:cykelställ', { ...built, tier: 1, searchWords: ['cykelställ', 'cykeltak', 'cykelförråd', 'cyklar'] }),
  row('sophus-2', 'Soptunnetak 2 kärl', [160, 95, 135], 'E:sophus-2', { ...built, tier: 1, searchWords: ['soptunnor', 'sophus', 'soptunnetak', 'sopkärl', 'tunnskjul'] }),
  row('sophus-3', 'Soptunnetak 3 kärl', [235, 95, 135], 'E:sophus-3', { ...built, searchWords: ['soptunnor', 'sophus', 'soptunnetak', 'sopkärl', 'tunnskjul'] }),
  row('tradack', 'Trädäck', [400, 300, 20], 'E:trädäck', { ...ground, looks: ['wood'], tier: 1, surfaceAt: 0.2, searchWords: ['trädäck', 'altan', 'trall', 'uteplats', 'veranda'], stretch: { w: [100, 1200], d: [100, 1200], h: [10, 40] } }),
  row('plattor', 'Plattor', [400, 300, 5], 'E:plattor', { ...ground, tier: 1, surfaceAt: 0.05, searchWords: ['plattor', 'stenläggning', 'uteplats', 'marksten', 'betongplattor'], stretch: { w: [100, 1200], d: [100, 1200] } }),
  row('plank', 'Plank', [180, 8, 180], 'E:plank', { looks: ['paint'], tier: 1, tags: ['ute', 'staket'], searchWords: ['plank', 'insynsskydd', 'staket', 'vindskydd', 'spaljé'], stretch: { w: [60, 600], h: [100, 220] } }),
  row('buske', 'Buske', [100, 100, 100], 'E:buske', { ...plant, tier: 1, searchWords: ['buske', 'buskar', 'växt', 'häck', 'syren'] }),
  row('trad-litet', 'Träd litet', [250, 250, 400], 'E:träd-litet', { ...plant, tier: 1, searchWords: ['träd', 'litet träd', 'äppelträd', 'fruktträd', 'prydnadsträd'] }),
  row('trad-stort', 'Träd stort', [500, 500, 800], 'E:träd-stort', { ...plant, searchWords: ['träd', 'stort träd', 'björk', 'ek', 'lönn'] }),
  row('bil', 'Bil', [470, 185, 150], 'E:bil', { looks: ['paint'], tier: 1, rooms: ['garage'], tags: ['ute', 'bil'], searchWords: ['bil', 'personbil', 'parkering', 'fordon'] }),
  // a southern terrace (the Italian example house): all movable, sizes typical, not measured
  row('lovtrad-oppet', 'Lövträd, glest', [550, 550, 700], 'N:lovtrad-oppet', { ...plant, looks: ['paint'], searchWords: ['lövträd', 'träd', 'mullbärsträd', 'lind', 'platan', 'skuggträd'], stretch: { w: [250, 600], d: [250, 600], h: [300, 800] } }),
  row('bord-mosaik', 'Mosaikbord', [180, 90, 76], 'N:bord-mosaik', { ...furniture, looks: ['paint'], tier: 2, collide: 'top-only', searchWords: ['mosaikbord', 'järnbord', 'utebord', 'bord', 'smidesbord'], stretch: { w: [90, 240], d: [70, 110] } }),
  row('stol-jarn', 'Stol, smide med dyna', [45, 50, 90], 'N:stol-jarn', { ...furniture, looks: ['fabric'], tier: 2, searchWords: ['stol', 'järnstol', 'smidesstol', 'trädgårdsstol', 'fällstol'] }),
  row('bank-jarn', 'Parkbänk', [130, 55, 80], 'N:bank-jarn', { ...furniture, looks: ['paint'], tier: 2, searchWords: ['bänk', 'parkbänk', 'trädgårdsbänk', 'utebänk'], stretch: { w: [90, 180] } }),
  row('kruka-terrakotta', 'Terrakottakruka med växt', [70, 70, 110], 'N:kruka-terrakotta', { ...plant, looks: ['paint'], searchWords: ['kruka', 'terrakotta', 'blomkruka', 'oleander', 'pelargon', 'växt'], stretch: { w: [35, 110], d: [35, 110], h: [50, 180] } }),
  row('grind-jarn', 'Grind i smide med ram', [170, 30, 250], 'N:grind-jarn', { looks: ['paint'], tags: ['ute', 'staket'], searchWords: ['grind', 'järngrind', 'smidesgrind', 'port', 'ingång'], stretch: { w: [100, 300], h: [180, 300] } }),
  row('lyktstolpe', 'Lyktstolpe', [35, 35, 300], 'N:lyktstolpe', { looks: ['paint'], tags: ['ute', 'belysning'], shape: 'round', searchWords: ['lyktstolpe', 'lampa', 'utebelysning', 'gatlykta', 'trädgårdslampa'], stretch: { h: [150, 400] } }),
  row('staty-pelare', 'Staty på pelare', [50, 50, 210], 'N:staty-pelare', { looks: ['paint'], tags: ['ute', 'dekor'], searchWords: ['staty', 'skulptur', 'pelare', 'trädgårdsstaty'], stretch: { h: [120, 260] } }),
  row('studsmatta', 'Studsmatta', [366, 366, 90], 'N:studsmatta', { looks: ['fabric'], tier: 3, shape: 'round', tags: ['ute', 'lek'], searchWords: ['studsmatta', 'trampolin', 'lek', 'barn'] }),
]
