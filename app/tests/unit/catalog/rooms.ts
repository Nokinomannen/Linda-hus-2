// Hand-made rooms for the furnishing tests. Plain geometry, no real home: every measure is invented.
import type { FurnishRoomInput, WallOpening, WallSegment } from '../../../src/features/studio/catalog/furnish'
import type { P2, RoomType } from '../../../src/features/studio/catalog/types'

/** Walls along the polygon's edges, with openings given per edge index. */
export function wallsOf(polygon: P2[], openings: Record<number, WallOpening[]> = {}): WallSegment[] {
  return polygon.map((a, i) => ({ id: `w${i}`, a, b: polygon[(i + 1) % polygon.length], openings: openings[i] ?? [] }))
}

export const box = (w: number, d: number): P2[] => [[0, 0], [w, 0], [w, d], [0, d]]

/** An L: a w × d rectangle with a cw × cd corner cut out of its top right. */
export const ell = (w: number, d: number, cw: number, cd: number): P2[] => [[0, 0], [w, 0], [w, d - cd], [w - cw, d - cd], [w - cw, d], [0, d]]

const door = (offset: number, width = 0.9, swing: WallOpening['swing'] = 'in'): WallOpening => ({ kind: 'door', offset, width, swing })
const win = (offset: number, width = 1.2, sill = 0.9): WallOpening => ({ kind: 'window', offset, width, sill, head: 2.1 })

export interface NamedRoom { name: string; input: FurnishRoomInput }

function room(name: string, roomType: RoomType, polygon: P2[], openings: Record<number, WallOpening[]>, extra: Partial<FurnishRoomInput> = {}): NamedRoom {
  return { name, input: { roomId: name, roomType, polygon, walls: wallsOf(polygon, openings), ceilingHeight: 2.5, ...extra } }
}

/** Twelve rooms that differ in the ways that matter: size, shape, and how many doors cut them up. */
export const ROOMS: NamedRoom[] = [
  room('sovrum-litet', 'bedroom', box(2.4, 2.9), { 0: [door(0.2, 0.8)], 2: [win(0.6, 1.0)] }),
  room('sovrum-mellan', 'bedroom', box(3.2, 3.6), { 0: [door(0.3)], 2: [win(1.0, 1.2)] }),
  room('sovrum-stort', 'bedroom', box(4.2, 4.0), { 3: [door(0.4)], 1: [win(1.2, 1.6)], 2: [win(1.4, 1.2)] }),
  room('sovrum-avlangt', 'bedroom', box(2.3, 5.2), { 0: [door(0.7, 0.8)], 2: [win(0.5, 1.2)] }),
  room('vardagsrum-litet', 'living', box(3.4, 3.6), { 0: [door(0.3)], 2: [win(0.9, 1.6)] }),
  room('vardagsrum-stort', 'living', box(5.6, 4.6), { 0: [door(0.5)], 3: [{ kind: 'opening', offset: 1.5, width: 1.2 }], 2: [win(0.8, 1.8), win(3.4, 1.4)], 1: [win(1.5, 1.4, 0.4)] }),
  room('vardagsrum-L', 'living', ell(6.2, 5.4, 2.6, 2.2), { 0: [door(0.6)], 5: [door(2.0)], 4: [win(1.0, 1.6)], 1: [win(0.8, 1.4)] }),
  room('kok-med-snickerier', 'kitchen', box(3.6, 4.2), { 0: [door(2.5)], 2: [win(1.2, 1.2)] }, {
    existing: [
      { catalogId: 'bankskap-60', at: [0.31, 1.2], rotation_deg: 90, size: { w: 2.4, d: 0.6, h: 0.9 } },
      { catalogId: 'kyl', at: [0.335, 2.75], rotation_deg: 90, size: { w: 0.6, d: 0.65, h: 1.85 } },
    ],
  }),
  room('matrum', 'dining', box(3.8, 4.4), { 0: [door(0.4)], 1: [{ kind: 'opening', offset: 1.4, width: 1.4 }], 2: [win(1.2, 1.4)] }),
  room('hall-smal', 'hall', box(1.4, 4.2), { 0: [door(0.25, 0.9)], 1: [door(1.2, 0.8, 'out'), door(3.0, 0.8, 'out')], 3: [door(0.5, 0.8, 'out')], 2: [door(0.3, 0.8, 'out')] }),
  room('hall-manga-dorrar', 'hall', box(2.6, 3.0), { 0: [door(0.8)], 1: [door(0.4, 0.8, 'out'), door(1.8, 0.8, 'out')], 2: [door(0.9, 0.8, 'out')], 3: [door(1.0, 0.8, 'out')] }),
  room('arbetsrum', 'office', box(2.8, 3.4), { 0: [door(1.7, 0.8)], 2: [win(0.8, 1.2)] }),
]

/** Rooms where nothing loose should be placed, and rooms too small to hold more than a little. */
export const SPARSE: NamedRoom[] = [
  room('badrum', 'bathroom', box(2.0, 2.4), { 0: [door(0.3, 0.8)] }),
  room('skrubb', 'storage', box(1.2, 1.5), { 0: [door(0.2, 0.7, 'out')] }),
  room('sovrum-minimalt', 'bedroom', box(2.0, 2.3), { 0: [door(0.2, 0.8)], 2: [win(0.5, 0.9)] }),
  room('pentry', 'kitchen', box(1.8, 2.4), { 0: [door(0.5, 0.8)] }),
  room('passage', 'hall', box(1.0, 2.6), { 0: [door(0.05, 0.9)], 2: [door(0.05, 0.9, 'out')] }),
]
