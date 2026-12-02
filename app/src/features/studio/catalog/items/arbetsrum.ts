// Arbetsrum: desks and chairs, and the exercise machines that often end up in the same room.
import { section, type RowOptions } from './helpers'

const row = section('arbetsrum', { rooms: ['office', 'bedroom'] })
const desk: RowOptions = { looks: ['wood'], collide: 'top-only', wallSnap: 'preferred', clearance: 0.75, tags: ['bord', 'skrivbord'] }

export const ARBETSRUM = [
  row('skrivbord', 'Skrivbord', [140, 70, 74], 'E:skrivbord', { ...desk, tier: 1, surfaceAt: 0.74, searchWords: ['skrivbord', 'arbetsbord', 'datorbord', 'kontorsbord', 'bord'], stretch: { w: [80, 200], d: [50, 90] } }),
  row('skrivbord-litet', 'Skrivbord litet', [100, 50, 74], 'V:skrivbord', { ...desk, surfaceAt: 0.74, searchWords: ['litet skrivbord', 'skrivbord', 'läxbord', 'datorbord'] }),
  row('hojsankbart', 'Höj- och sänkbart skrivbord', [160, 80, 72], 'V:skrivbord', { ...desk, surfaceAt: 0.72, searchWords: ['höj och sänkbart', 'ståbord', 'skrivbord', 'arbetsbord'], stretch: { h: [65, 125] } }),
  row('kontorsstol', 'Kontorsstol', [62, 62, 105], 'E:kontorsstol', { looks: ['fabric'], styleRole: 'seating', tier: 1, seat: true, tags: ['sittmöbel', 'stol'], searchWords: ['kontorsstol', 'skrivbordsstol', 'snurrstol', 'datorstol', 'stol'] }),
  row('lopband', 'Löpband', [85, 180, 140], 'N:lopband', { tier: 3, wallSnap: 'preferred', clearance: 0.6, rooms: ['office', 'garage', 'storage', 'other'], tags: ['träning'], searchWords: ['löpband', 'träning', 'gym', 'motion'] }),
  row('motionscykel', 'Motionscykel', [60, 120, 140], 'G:motionscykel', { tier: 3, clearance: 0.3, rooms: ['office', 'garage', 'storage', 'other'], tags: ['träning'], searchWords: ['motionscykel', 'träningscykel', 'spinningcykel', 'träning', 'gym'] }),
]
