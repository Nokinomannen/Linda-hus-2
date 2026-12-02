// Badrum: sanitary ware and bathroom storage. All of it is fixed fittings: it belongs to the
// house and "Möblera åt mig" leaves it alone.
import { section, type RowOptions } from './helpers'

const row = section('badrum', { rooms: ['bathroom'], fixed: true, wallSnap: 'required', clearance: 0.6, tags: ['badrum', 'fast inredning'] })
const onWall: RowOptions = { placement: 'wall', clearance: 0 }

export const BADRUM = [
  row('wc', 'WC-stol golvstående', [37, 62, 80], 'E:wc', { tier: 1, rooms: ['bathroom', 'wc'], searchWords: ['toalett', 'wc', 'toalettstol', 'toa', 'wc-stol'] }),
  row('wc-vagg', 'WC-stol vägghängd', [36, 54, 42], 'V:wc', { tier: 1, flags: ['wallhung'], rooms: ['bathroom', 'wc'], searchWords: ['vägghängd toalett', 'toalett', 'wc', 'toalettstol', 'toa'] }),
  row('tvattstall', 'Tvättställ', [60, 45, 85], 'E:tvättställ', { tier: 1, flags: ['bath'], rooms: ['bathroom', 'wc'], searchWords: ['tvättställ', 'handfat', 'tvättfat', 'lavoar'] }),
  row('kommod-60', 'Kommod 60', [60, 45, 85], 'V:tvättställ', { tier: 1, flags: ['bath', 'vanity'], rooms: ['bathroom', 'wc'], searchWords: ['kommod', 'handfat med skåp', 'tvättställ', 'badrumsmöbel'] }),
  row('kommod-80', 'Kommod 80', [80, 45, 85], 'V:tvättställ', { tier: 1, flags: ['bath', 'vanity'], searchWords: ['kommod', 'handfat med skåp', 'tvättställ', 'badrumsmöbel'] }),
  row('kommod-120', 'Kommod dubbel 120', [120, 45, 85], 'V:tvättställ', { flags: ['bath', 'vanity', 'double'], searchWords: ['dubbel kommod', 'kommod', 'dubbla handfat', 'badrumsmöbel'] }),
  row('spegelskap', 'Spegelskåp', [60, 15, 70], 'E:spegelskåp', { ...onWall, tier: 1, elevation: 1.15, rooms: ['bathroom', 'wc'], searchWords: ['spegelskåp', 'badrumsskåp', 'spegel'] }),
  row('badrumsspegel', 'Spegel badrum', [80, 3, 70], 'V:spegelskåp', { ...onWall, elevation: 1.15, collide: 'none', rooms: ['bathroom', 'wc'], searchWords: ['badrumsspegel', 'spegel'] }),
  row('dusch-90', 'Dusch 90 x 90', [90, 90, 200], 'E:dusch', { tier: 1, searchWords: ['dusch', 'duschkabin', 'duschhörna', 'duschplats'] }),
  row('dusch-80', 'Dusch 80 x 80', [80, 80, 200], 'V:dusch', { searchWords: ['dusch', 'liten dusch', 'duschkabin', 'duschhörna'] }),
  row('duschvagg', 'Duschvägg glas', [90, 1, 200], 'N:duschvagg', { wallSnap: 'none', clearance: 0, searchWords: ['duschvägg', 'glasvägg', 'duschglas', 'dusch'], stretch: { w: [60, 140] } }),
  row('badkar-170', 'Badkar 170', [170, 75, 56], 'E:badkar', { tier: 1, searchWords: ['badkar', 'bad', 'kar'] }),
  row('badkar-160', 'Badkar 160', [160, 70, 56], 'V:badkar', { searchWords: ['badkar', 'litet badkar', 'bad'] }),
  row('badkar-fristaende', 'Badkar fristående', [170, 80, 60], 'N:badkar-fristaende', { wallSnap: 'none', searchWords: ['fristående badkar', 'badkar', 'tassbadkar', 'bad'] }),
  row('handdukstork', 'Handdukstork', [50, 10, 90], 'E:handdukstork', { ...onWall, tier: 1, elevation: 0.3, looks: ['fabric'], styleRole: 'towel', searchWords: ['handdukstork', 'handdukstorkare', 'handduksvärmare', 'element'] }),
  row('badrumsskap', 'Badrumsskåp högt', [40, 35, 180], 'V:högskåp', { tall: ['doors'], flags: ['bath'], clearance: 0.5, searchWords: ['badrumsskåp', 'högskåp', 'förvaring badrum', 'skåp'] }),
]
