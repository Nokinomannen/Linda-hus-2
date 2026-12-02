// Tvätt och förvaring: laundry machines, and the house's technical equipment.
import { section } from './helpers'

const row = section('tvatt-forvaring', { rooms: ['laundry', 'bathroom'], fixed: true, wallSnap: 'required', clearance: 0.8, tags: ['tvätt', 'fast inredning'] })

export const TVATT_FORVARING = [
  row('tvattmaskin', 'Tvättmaskin', [60, 60, 85], 'E:tvättmaskin', { tier: 1, tags: ['tvätt', 'vitvara', 'fast inredning'], searchWords: ['tvättmaskin', 'tvätt', 'maskin'] }),
  row('torktumlare', 'Torktumlare', [60, 60, 85], 'E:torktumlare', { tier: 1, tags: ['tvätt', 'vitvara', 'fast inredning'], searchWords: ['torktumlare', 'tumlare', 'tork'] }),
  row('tvattpelare', 'Tvättpelare, staplad', [60, 60, 170], 'V:tvättmaskin', { tier: 1, flags: ['pillar'], tags: ['tvätt', 'vitvara', 'fast inredning'], searchWords: ['tvättpelare', 'tvättmaskin och torktumlare', 'staplad tvätt', 'tvättmaskin'] }),
  row('torkskap', 'Torkskåp', [60, 60, 190], 'V:högskåp', { tall: ['doors'], tags: ['tvätt', 'vitvara', 'fast inredning'], searchWords: ['torkskåp', 'tork'] }),
  row('tvattbank', 'Tvättbänk', [120, 60, 90], 'E:tvättbänk', { tier: 1, surfaceAt: 0.9, searchWords: ['tvättbänk', 'bänk i tvättstugan', 'tvättho'], stretch: { w: [60, 300] } }),
  row('varmepump', 'Värmepump inneenhet', [60, 62, 180], 'E:värmepump', { tier: 1, rooms: ['laundry', 'storage', 'garage'], tags: ['teknik', 'fast inredning'], searchWords: ['värmepump', 'panna', 'frånluftspump', 'bergvärme'] }),
  row('varmvattenberedare', 'Varmvattenberedare', [60, 60, 150], 'V:värmepump', { tier: 3, rooms: ['laundry', 'storage', 'garage'], tags: ['teknik', 'fast inredning'], searchWords: ['varmvattenberedare', 'beredare', 'varmvatten'] }),
  row('radiator', 'Element', [100, 10, 60], 'N:radiator', { tier: 3, placement: 'wall', elevation: 0.1, clearance: 0, rooms: ['living', 'bedroom', 'kitchen', 'hall', 'office', 'bathroom'], tags: ['teknik', 'fast inredning'], searchWords: ['element', 'radiator', 'värmeelement'], stretch: { w: [40, 200], h: [30, 90] } }),
]
