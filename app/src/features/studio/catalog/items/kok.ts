// Kök och matplats: dining furniture first, then the kitchen's fixed fittings (carcasses 60 deep,
// worktop at 90). Fixed fittings belong to the house; "Möblera åt mig" never places them.
import { section, type RowOptions } from './helpers'

const row = section('kok', { rooms: ['kitchen', 'dining'] })
const table: RowOptions = { looks: ['wood'], collide: 'top-only', surfaceAt: 0.74, tags: ['bord', 'matbord'] }
const chair: RowOptions = { looks: ['wood'], seat: true, tags: ['sittmöbel', 'stol'] }
const fixed: RowOptions = { fixed: true, wallSnap: 'required', clearance: 0.9, rooms: ['kitchen'], tags: ['kök', 'fast inredning'] }
const white: RowOptions = { ...fixed, tags: ['kök', 'vitvara', 'fast inredning'] }

export const KOK = [
  row('matbord-4', 'Matbord 4 personer', [120, 80, 74], 'V:bord', { ...table, tier: 1, searchWords: ['matbord', 'köksbord', 'bord', 'matsalsbord'] }),
  row('matbord-6', 'Matbord 6 personer', [180, 90, 74], 'E:bord', { ...table, tier: 1, rooms: ['kitchen', 'dining', 'living'], searchWords: ['matbord', 'köksbord', 'bord', 'matsalsbord'], stretch: { w: [70, 300], d: [60, 120] } }),
  row('matbord-8', 'Matbord 8 personer', [220, 100, 74], 'V:bord', { ...table, rooms: ['dining', 'kitchen', 'living'], searchWords: ['stort matbord', 'matbord', 'bord', 'matsalsbord'] }),
  row('matbord-runt-120', 'Runt matbord 120', [120, 120, 74], 'E:matbord-runt', { ...table, tier: 1, shape: 'round', searchWords: ['runt matbord', 'runt bord', 'matbord', 'köksbord', 'bord'], stretch: { w: [80, 180], d: [80, 180] } }),
  row('matbord-runt-150', 'Runt matbord 150', [150, 150, 74], 'V:matbord-runt', { ...table, shape: 'round', rooms: ['dining', 'kitchen', 'living'], searchWords: ['runt matbord', 'stort runt bord', 'matbord', 'bord'] }),
  row('koksbord-litet', 'Köksbord litet', [70, 70, 74], 'V:bord', { ...table, rooms: ['kitchen', 'balcony'], searchWords: ['litet köksbord', 'köksbord', 'cafébord', 'bord', 'matbord'] }),
  row('stol', 'Stol', [45, 50, 82], 'E:stol', { ...chair, tier: 1, rooms: ['kitchen', 'dining', 'living', 'office', 'bedroom'], searchWords: ['stol', 'matstol', 'köksstol', 'pinnstol', 'stolar'] }),
  row('karmstol', 'Karmstol', [55, 55, 82], 'V:stol', { ...chair, rooms: ['dining', 'kitchen', 'office'], searchWords: ['karmstol', 'stol med armstöd', 'stol', 'matstol'] }),
  row('barstol', 'Barstol, sits 65', [42, 42, 66], 'E:barstol', { ...chair, tier: 1, rooms: ['kitchen'], searchWords: ['barstol', 'barpall', 'hög stol', 'stol till köksö'] }),
  row('barstol-hog', 'Barstol, sits 75', [42, 42, 76], 'V:barstol', { ...chair, rooms: ['kitchen'], searchWords: ['barstol', 'barpall', 'hög barstol'] }),
  row('pall', 'Pall', [35, 35, 45], 'V:puff', { looks: ['fabric'], styleRole: 'accent', seat: true, shape: 'round', rooms: ['kitchen', 'hall', 'bedroom', 'bathroom'], tags: ['sittmöbel'], searchWords: ['pall', 'sittpall', 'trappall'] }),
  row('matbank', 'Bänk till matbord', [160, 35, 45], 'V:hallbänk', { looks: ['wood', 'fabric'], seat: true, tags: ['sittmöbel', 'bänk'], searchWords: ['matbänk', 'bänk', 'kökssoffa', 'sittbänk'], stretch: { w: [100, 220] } }),
  row('serveringsvagn', 'Serveringsvagn', [80, 45, 85], 'N:serveringsvagn', { looks: ['wood'], tier: 3, surfaceAt: 0.85, rooms: ['kitchen', 'dining', 'living'], tags: ['förvaring'], searchWords: ['serveringsvagn', 'rullvagn', 'drinkvagn', 'vagn'] }),
  row('barbord', 'Barbord', [120, 60, 105], 'V:bord', { looks: ['wood'], collide: 'top-only', surfaceAt: 1.05, tier: 3, rooms: ['kitchen', 'living'], tags: ['bord'], searchWords: ['barbord', 'ståbord', 'högt bord', 'bord'] }),

  row('bankskap-40', 'Bänkskåp 40', [40, 60, 90], 'V:bänkskåp', { ...fixed, looks: ['front', 'top'], tier: 1, surfaceAt: 0.9, searchWords: ['bänkskåp', 'köksskåp', 'underskåp', 'skåp'] }),
  row('bankskap-60', 'Bänkskåp 60', [60, 60, 90], 'E:bänkskåp', { ...fixed, looks: ['front', 'top'], tier: 1, surfaceAt: 0.9, searchWords: ['bänkskåp', 'köksskåp', 'underskåp', 'skåp'], stretch: { w: [20, 360] } }),
  row('bankskap-80', 'Bänkskåp 80', [80, 60, 90], 'V:bänkskåp', { ...fixed, looks: ['front', 'top'], tier: 1, surfaceAt: 0.9, searchWords: ['bänkskåp', 'köksskåp', 'underskåp', 'skåp'] }),
  row('ladhurts-60', 'Lådhurts 60', [60, 60, 90], 'V:bänkskåp', { ...fixed, looks: ['front', 'top'], tier: 1, surfaceAt: 0.9, flags: ['drawers'], searchWords: ['lådhurts', 'lådskåp', 'kökslådor', 'bänkskåp med lådor'] }),
  row('hornbankskap', 'Hörnbänkskåp', [105, 60, 90], 'V:bänkskåp', { ...fixed, looks: ['front', 'top'], surfaceAt: 0.9, searchWords: ['hörnskåp', 'hörnbänkskåp', 'karusellskåp', 'bänkskåp'] }),
  row('hogskap-60', 'Högskåp 60', [60, 60, 210], 'E:högskåp', { ...fixed, looks: ['front'], tier: 1, tall: ['doors'], searchWords: ['högskåp', 'skafferiskåp', 'städskåp', 'skåp'] }),
  row('hogskap-40', 'Högskåp 40', [40, 60, 210], 'V:högskåp', { ...fixed, looks: ['front'], tall: ['doors'], searchWords: ['högskåp', 'smalt högskåp', 'skåp'] }),
  row('vaggskap-60', 'Väggskåp 60', [60, 35, 70], 'E:väggskåp', { ...fixed, looks: ['front'], tier: 1, placement: 'wall', elevation: 1.4, clearance: 0, searchWords: ['väggskåp', 'överskåp', 'köksskåp', 'skåp'], stretch: { w: [20, 360] } }),
  row('vaggskap-80', 'Väggskåp 80', [80, 35, 70], 'V:väggskåp', { ...fixed, looks: ['front'], tier: 1, placement: 'wall', elevation: 1.4, clearance: 0, searchWords: ['väggskåp', 'överskåp', 'köksskåp', 'skåp'] }),
  row('vaggskap-hogt', 'Väggskåp högt 60', [60, 35, 100], 'V:väggskåp', { ...fixed, looks: ['front'], placement: 'wall', elevation: 1.4, clearance: 0, searchWords: ['högt väggskåp', 'väggskåp', 'överskåp'] }),
  row('kokso', 'Köksö', [300, 120, 90], 'E:köksö', { ...fixed, looks: ['front', 'top'], tier: 1, wallSnap: 'none', surfaceAt: 0.9, searchWords: ['köksö', 'ö', 'köksbänk fristående'], stretch: { w: [120, 360], d: [60, 140] } }),
  row('kokso-liten', 'Köksö liten', [180, 90, 90], 'V:köksö', { ...fixed, looks: ['front', 'top'], tier: 1, wallSnap: 'none', surfaceAt: 0.9, searchWords: ['köksö', 'liten köksö', 'ö'] }),
  row('diskho', 'Diskho i bänk', [60, 60, 90], 'E:diskho', { ...fixed, looks: ['front', 'top'], tier: 1, searchWords: ['diskho', 'diskbänk', 'vask', 'ho'] }),
  row('diskho-dubbel', 'Diskho dubbel', [80, 60, 90], 'V:diskho', { ...fixed, looks: ['front', 'top'], searchWords: ['dubbel diskho', 'diskho', 'diskbänk', 'vask'] }),
  row('spishall-60', 'Spishäll 60', [60, 60, 90], 'E:spishäll', { ...white, looks: ['front', 'top'], tier: 1, searchWords: ['spishäll', 'häll', 'induktionshäll', 'spis'] }),
  row('spishall-80', 'Spishäll 80', [80, 60, 90], 'V:spishäll', { ...white, looks: ['front', 'top'], flags: ['zones4'], searchWords: ['spishäll', 'bred häll', 'induktionshäll', 'spis'] }),
  row('spis', 'Spis fristående', [60, 60, 90], 'N:spis', { ...white, searchWords: ['spis', 'fristående spis', 'ugn och häll'] }),
  row('ugn', 'Ugn inbyggd', [60, 60, 59.5], 'E:ugn', { ...white, looks: ['front'], tier: 1, placement: 'wall', elevation: 0.25, searchWords: ['ugn', 'inbyggnadsugn', 'bakugn'] }),
  row('mikro-inbyggd', 'Mikro inbyggd', [60, 40, 38], 'V:ugn', { ...white, looks: ['front'], placement: 'wall', elevation: 1.3, flags: ['micro'], searchWords: ['mikro', 'mikrovågsugn', 'micro'] }),
  row('kyl', 'Kylskåp', [60, 65, 185], 'E:kyl', { ...white, looks: ['front'], tier: 1, searchWords: ['kylskåp', 'kyl', 'kylen'] }),
  row('frys', 'Frysskåp', [60, 65, 185], 'E:frys', { ...white, looks: ['front'], tier: 1, searchWords: ['frysskåp', 'frys', 'frysen'] }),
  row('kylfrys', 'Kyl och frys', [60, 65, 200], 'V:kyl', { ...white, looks: ['front'], tier: 1, flags: ['combi'], searchWords: ['kyl och frys', 'kylfrys', 'kombiskåp', 'kylskåp'] }),
  row('side-by-side', 'Side by side', [91, 70, 178], 'N:side-by-side', { ...white, tier: 3, searchWords: ['side by side', 'amerikansk kyl', 'dubbeldörrad kyl', 'kylskåp'] }),
  row('diskmaskin', 'Diskmaskin 60', [60, 60, 90], 'E:diskmaskin', { ...white, looks: ['front', 'top'], tier: 1, searchWords: ['diskmaskin', 'disken'] }),
  row('diskmaskin-45', 'Diskmaskin 45', [45, 60, 90], 'V:diskmaskin', { ...white, looks: ['front', 'top'], searchWords: ['smal diskmaskin', 'diskmaskin'] }),
  row('flakt', 'Köksfläkt vägg', [60, 50, 50], 'E:fläkt', { ...white, tier: 1, placement: 'wall', elevation: 1.55, clearance: 0, searchWords: ['köksfläkt', 'fläkt', 'spisfläkt', 'kåpa'] }),
  row('flakt-o', 'Köksfläkt frihängande', [90, 60, 50], 'V:fläkt', { ...white, placement: 'ceiling', elevation: 1.65, wallSnap: 'none', clearance: 0, flags: ['island'], searchWords: ['frihängande fläkt', 'köksfläkt', 'fläkt över köksö', 'kåpa'] }),
  row('skafferi', 'Skafferihyllor', [90, 30, 170], 'E:skafferi', { ...fixed, tier: 1, clearance: 0.6, rooms: ['kitchen', 'storage'], searchWords: ['skafferi', 'skafferihyllor', 'förrådshylla', 'hyllor'] }),
]
