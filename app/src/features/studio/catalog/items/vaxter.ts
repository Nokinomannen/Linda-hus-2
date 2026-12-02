// Växter: potted plants indoors. Plants for the plot are in ute.ts.
import { section } from './helpers'

const row = section('vaxter', { looks: ['paint'], styleRole: 'pot', shape: 'round', tags: ['växt'] })

export const VAXTER = [
  row('krukvaxt-stor', 'Krukväxt stor', [50, 50, 120], 'E:krukväxt', { tier: 1, rooms: ['living', 'bedroom', 'office', 'hall', 'dining', 'kitchen'], searchWords: ['krukväxt', 'växt', 'blomma', 'palm', 'monstera', 'grönt'] }),
  row('krukvaxt-liten', 'Krukväxt liten', [25, 25, 35], 'V:krukväxt', { placement: 'surface', elevation: 0.74, rooms: ['living', 'bedroom', 'office', 'hall', 'dining', 'kitchen', 'bathroom'], searchWords: ['krukväxt', 'växt', 'blomma', 'liten växt', 'fönsterblomma', 'grönt'] }),
]
