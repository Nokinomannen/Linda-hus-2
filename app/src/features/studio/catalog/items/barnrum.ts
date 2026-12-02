// Barnrum: beds and furniture for children.
import { section, type RowOptions } from './helpers'

const row = section('barnrum', { rooms: ['bedroom'], tags: ['barn'] })
const bed: RowOptions = { looks: ['fabric', 'wood'], styleRole: 'bed', wallSnap: 'preferred', tags: ['barn', 'säng'] }

export const BARNRUM = [
  row('vaningssang', 'Våningssäng', [97, 207, 160], 'N:vaningssang', { ...bed, searchWords: ['våningssäng', 'säng', 'barnsäng', 'syskonsäng'] }),
  row('loftsang', 'Loftsäng', [97, 207, 185], 'N:loftsang', { ...bed, tier: 3, searchWords: ['loftsäng', 'säng', 'barnsäng', 'hög säng'] }),
  row('juniorsang', 'Barnsäng 70 x 160', [75, 165, 60], 'V:enkelsäng', { ...bed, searchWords: ['barnsäng', 'juniorsäng', 'säng', 'växasäng'] }),
  row('spjalsang', 'Spjälsäng', [66, 125, 85], 'N:spjalsang', { ...bed, looks: ['fabric'], searchWords: ['spjälsäng', 'babysäng', 'barnsäng', 'säng'] }),
  row('skotbord', 'Skötbord', [75, 80, 90], 'N:skotbord', { looks: ['wood', 'fabric'], tier: 3, wallSnap: 'preferred', clearance: 0.7, rooms: ['bedroom', 'bathroom'], searchWords: ['skötbord', 'skötbädd', 'blöjbyte'] }),
  row('leksakslada', 'Leksakslåda', [80, 40, 45], 'V:hallbänk', { looks: ['wood', 'fabric'], tier: 3, wallSnap: 'preferred', rooms: ['bedroom', 'living'], tags: ['barn', 'förvaring'], searchWords: ['leksakslåda', 'leksaksförvaring', 'kista', 'låda'] }),
  row('barnbord', 'Barnbord med två stolar', [77, 55, 48], 'N:barnbord', { looks: ['wood', 'paint'], tier: 3, rooms: ['bedroom', 'living'], tags: ['barn', 'bord'], searchWords: ['barnbord', 'barnmöbler', 'litet bord', 'barnstolar'] }),
  row('barnstol', 'Barnstol hög', [50, 55, 90], 'N:barnstol', { looks: ['wood'], tier: 3, seat: true, rooms: ['kitchen', 'dining'], tags: ['barn', 'sittmöbel', 'stol'], searchWords: ['barnstol', 'matstol för barn', 'hög barnstol', 'stol'] }),
]
