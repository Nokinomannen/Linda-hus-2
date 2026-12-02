// "Möblera åt mig" against the hard rules, checked geometrically by tests/unit/catalog/verify.ts
// (which shares no code with the furnisher): twelve varied rooms, rooms that should stay sparse,
// seeds, a whole home, and 200 random rooms.
import { describe, expect, test } from 'vitest'
import { chairFaces, furnishHome, furnishRoom, type FurnishResult, type FurnishRoomInput, type WallOpening } from '../../../src/features/studio/catalog/furnish'
import { catalog } from '../../../src/features/studio/catalog/registry'
import { STYLE_IDS, STYLES } from '../../../src/features/studio/catalog/styles'
import { ROOM_TYPES, type P2, type RoomType } from '../../../src/features/studio/catalog/types'
import { box, ell, ROOMS, SPARSE, wallsOf } from './rooms'
import { coverage, passages, verify } from './verify'

const layout = (r: FurnishResult) => JSON.stringify(r.items.map(i => [i.catalogId, i.at, i.rotation_deg, i.elevation]))
const ids = (r: FurnishResult) => r.items.map(i => i.catalogId)
const roles = (r: FurnishResult) => r.items.map(i => i.role)
const area = (poly: P2[]) => Math.abs(poly.reduce((s, p, i) => s + p[0] * poly[(i + 1) % poly.length][1] - poly[(i + 1) % poly.length][0] * p[1], 0) / 2)

/** Every customer-facing text: Swedish, complete sentences, no dashes that read as machine text. */
function expectPlainSwedish(text: string) {
  expect(text.length).toBeGreaterThan(10)
  expect(text).not.toMatch(/[—–]/)
  expect(text).not.toMatch(/undefined|null|NaN|\[object/)
  expect(text.trim()).toMatch(/[.!]$/)
}

describe('twelve varied rooms', () => {
  test.each(ROOMS.map(r => [r.name, r] as const))('%s: no hard rule is broken, for four seeds', (_name, r) => {
    for (const seed of [0, 1, 2, 3]) {
      const result = furnishRoom({ ...r.input, seed })
      expect(verify(r.input, result), `seed ${seed}`).toEqual([])
      expect(result.items.length, `seed ${seed}`).toBeGreaterThan(0)
      expect(coverage(r.input, result)).toBeLessThan(0.55)
      expectPlainSwedish(result.explanation)
    }
  })

  test.each(STYLE_IDS.map(s => [s] as const))('every room holds in the style %s', style => {
    for (const r of ROOMS) {
      const result = furnishRoom({ ...r.input, seed: 1, style })
      expect(verify(r.input, result), r.name).toEqual([])
      expect(result.styleId).toBe(style)
    }
  })

  test('the same seed gives the same layout, and other seeds give other valid layouts', () => {
    let roomsWithChoice = 0
    for (const r of ROOMS) {
      const a = furnishRoom({ ...r.input, seed: 5 }), b = furnishRoom({ ...r.input, seed: 5 })
      expect(a).toEqual(b)
      const seen = new Set([0, 1, 2, 3].map(seed => layout(furnishRoom({ ...r.input, seed }))))
      if (seen.size >= 2) roomsWithChoice++
      // a room with space to choose in must offer a choice
      if (area(r.input.polygon) >= 9 && r.input.roomType !== 'hall') expect(seen.size, r.name).toBeGreaterThanOrEqual(2)
    }
    expect(roomsWithChoice).toBeGreaterThanOrEqual(10)
  })

  test('a bedroom gets a bed sized to the room, head on a solid wall, with bedside tables and a wardrobe off the window wall', () => {
    const size = (name: string) => {
      const r = ROOMS.find(x => x.name === name)!
      const res = furnishRoom({ ...r.input, seed: 0 })
      return { res, bed: res.items.find(i => i.role === 'bed')!, input: r.input }
    }
    const small = size('sovrum-litet'), mid = size('sovrum-mellan'), big = size('sovrum-stort')
    expect(small.bed.size.w).toBeLessThanOrEqual(1.2)
    expect(mid.bed.size.w).toBeGreaterThanOrEqual(1.6)
    expect(big.bed.size.w).toBe(1.8)
    for (const { res, bed, input } of [small, mid, big]) {
      // the head end (the back of the bed) is against a wall, away from every window and door
      const t = (bed.rotation_deg * Math.PI) / 180
      const head: P2 = [bed.at[0] - Math.sin(t) * bed.size.d / 2, bed.at[1] + Math.cos(t) * bed.size.d / 2]
      const edge = input.walls!.find(w => Math.abs((w.b[0] - w.a[0]) * (head[1] - w.a[1]) - (w.b[1] - w.a[1]) * (head[0] - w.a[0])) / Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]) < 0.03)!
      expect(edge, 'head against a wall').toBeDefined()
      const L = Math.hypot(edge.b[0] - edge.a[0], edge.b[1] - edge.a[1])
      const along = ((head[0] - edge.a[0]) * (edge.b[0] - edge.a[0]) + (head[1] - edge.a[1]) * (edge.b[1] - edge.a[1])) / L
      for (const o of edge.openings ?? []) expect(along + bed.size.w / 2 <= o.offset + 1e-6 || along - bed.size.w / 2 >= o.offset + o.width - 1e-6, 'head clear of openings').toBe(true)
      expect(roles(res)).toContain('wardrobe')
      const wardrobe = res.items.find(i => i.role === 'wardrobe')!
      const wt = (wardrobe.rotation_deg * Math.PI) / 180
      const back: P2 = [wardrobe.at[0] - Math.sin(wt) * wardrobe.size.d / 2, wardrobe.at[1] + Math.cos(wt) * wardrobe.size.d / 2]
      const wall = input.walls!.find(w => Math.abs((w.b[0] - w.a[0]) * (back[1] - w.a[1]) - (w.b[1] - w.a[1]) * (back[0] - w.a[0])) / Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]) < 0.03
        && (back[0] - w.a[0]) * (w.b[0] - w.a[0]) + (back[1] - w.a[1]) * (w.b[1] - w.a[1]) > 0
        && (back[0] - w.b[0]) * (w.a[0] - w.b[0]) + (back[1] - w.b[1]) * (w.a[1] - w.b[1]) > 0)!
      expect((wall.openings ?? []).some(o => o.kind === 'window'), 'wardrobe on a wall without window').toBe(false)
    }
    expect(roles(mid.res).filter(r => r === 'nightstand').length).toBe(2)
    expect(roles(mid.res).filter(r => r === 'bedside-lamp').length).toBe(2)
    // a lamp stands on its table, not on the floor
    const lamp = mid.res.items.find(i => i.role === 'bedside-lamp')!
    expect(mid.res.items[lamp.on!].role).toBe('nightstand')
    expect(lamp.elevation).toBeCloseTo(0.5, 5)
  })

  test('a living room gets a sofa that looks at the tv wall, a table, and a rug when there is space', () => {
    for (const name of ['vardagsrum-litet', 'vardagsrum-stort', 'vardagsrum-L']) {
      const r = ROOMS.find(x => x.name === name)!
      for (const seed of [0, 1, 2]) {
        const res = furnishRoom({ ...r.input, seed })
        const sofa = res.items.find(i => i.role === 'sofa')!, bench = res.items.find(i => i.role === 'tv-bench')!
        expect(sofa, `${name} sofa`).toBeDefined()
        expect(bench, `${name} tv bench`).toBeDefined()
        // the sofa's front points at the bench, and the bench's front back at the sofa
        const t = (sofa.rotation_deg * Math.PI) / 180
        const front: P2 = [Math.sin(t), -Math.cos(t)]
        const to: P2 = [bench.at[0] - sofa.at[0], bench.at[1] - sofa.at[1]]
        const d = Math.hypot(to[0], to[1])
        expect((front[0] * to[0] + front[1] * to[1]) / d, `${name} seed ${seed}`).toBeGreaterThan(0.85)
        expect(chairFaces(bench.at, bench.rotation_deg, sofa.at)).toBe(true)
        expect(d).toBeGreaterThan(1.8)
        expect(d).toBeLessThan(5.2)
        expect(roles(res)).toContain('coffee-table')
        expect(roles(res)).toContain('tv')
      }
    }
    const big = furnishRoom({ ...ROOMS.find(x => x.name === 'vardagsrum-stort')!.input, seed: 0 })
    expect(roles(big)).toContain('rug')
    expect(roles(big)).toContain('armchair')
    expect(ids(big)).toContain('soffa-3')
    expect(ids(furnishRoom({ ...ROOMS.find(x => x.name === 'vardagsrum-litet')!.input, seed: 0 }))).toContain('soffa-2')
  })

  test('a kitchen keeps its fittings and gets a table sized to the free floor, chairs facing it', () => {
    const r = ROOMS.find(x => x.name === 'kok-med-snickerier')!
    const res = furnishRoom({ ...r.input, seed: 0 })
    const table = res.items.find(i => i.role === 'dining-table')!
    expect(table).toBeDefined()
    const chairs = res.items.filter(i => i.role === 'dining-chair')
    expect(chairs.length).toBeGreaterThanOrEqual(2)
    for (const c of chairs) expect(chairFaces(c.at, c.rotation_deg, table.at)).toBe(true)
    expect(res.items.every(i => !catalog.require(i.catalogId).fixed)).toBe(true)
    // the same kitchen with a table already in it gets no second one
    const again = furnishRoom({ ...r.input, seed: 0, existing: [...r.input.existing!, { catalogId: 'matbord-4', at: [2.3, 2.0], rotation_deg: 0, size: { w: 1.2, d: 0.8, h: 0.74 } }] })
    expect(roles(again)).not.toContain('dining-table')
    // and a bigger dining room gets a bigger table
    const dining = furnishRoom({ ...ROOMS.find(x => x.name === 'matrum')!.input, seed: 0 })
    expect(dining.items.filter(i => i.role === 'dining-chair').length).toBeGreaterThanOrEqual(6)
  })

  test('a hall gets a coat rack with a bench or shoe rack under it, and keeps its walkways', () => {
    for (const name of ['hall-smal', 'hall-manga-dorrar']) {
      const res = furnishRoom({ ...ROOMS.find(x => x.name === name)!.input, seed: 0 })
      const rack = res.items.find(i => i.role === 'coat-rack')!
      expect(rack, name).toBeDefined()
      expect(rack.elevation).toBeCloseTo(1.55, 5)
      const under = res.items.find(i => (i.role === 'bench' || i.role === 'shoe-rack') && Math.hypot(i.at[0] - rack.at[0], i.at[1] - rack.at[1]) < 0.35)
      expect(under, `${name}: something under the rack`).toBeDefined()
    }
  })

  test('colours and wood come from the chosen style', () => {
    const r = ROOMS.find(x => x.name === 'vardagsrum-stort')!
    for (const id of STYLE_IDS) {
      const style = STYLES[id]
      const res = furnishRoom({ ...r.input, seed: 0, style: id })
      const sofa = res.items.find(i => i.role === 'sofa')!
      expect(style.colours.seating.map(c => c.hex)).toContain(sofa.colour)
      expect(style.colours.seating.map(c => c.name)).toContain(sofa.colourName)
      expect(sofa.finish).toBe(style.wood.finish)
      for (const it of res.items) {
        const item = catalog.require(it.catalogId)
        if (it.colour) expect(item.styleRole && style.colours[item.styleRole].some(c => c.hex === it.colour), it.catalogId).toBe(true)
        if (it.finish) expect(item.looks).toContain('wood')
      }
    }
    const light = furnishRoom({ ...r.input, seed: 0, style: 'skandinaviskt-ljust' }), bold = furnishRoom({ ...r.input, seed: 0, style: 'fargstarkt' })
    // a style changes the look, never the layout
    expect(layout(light)).toBe(layout(bold))
    expect(light.items.find(i => i.role === 'sofa')!.colour).not.toBe(bold.items.find(i => i.role === 'sofa')!.colour)
  })

  test('a low ceiling leaves out what does not fit under it', () => {
    const r = ROOMS.find(x => x.name === 'sovrum-stort')!
    const low = { ...r.input, ceilingHeight: 2.0 }
    const res = furnishRoom({ ...low, seed: 0 })
    expect(verify(low, res)).toEqual([])
    for (const it of res.items) expect(it.elevation + it.size.h).toBeLessThanOrEqual(2.0 + 1e-9)
    expect(roles(res)).toContain('bed')
    expect(roles(res)).not.toContain('wardrobe')
  })

  test('walls given as centre lines, a little outside the floor outline, still carry their doors and windows', () => {
    const r = ROOMS.find(x => x.name === 'sovrum-mellan')!
    const poly = r.input.polygon
    // push every wall 5 cm outwards, as a wall's centre line lies outside the room's inner face
    const cx = poly.reduce((s, p) => s + p[0], 0) / poly.length, cy = poly.reduce((s, p) => s + p[1], 0) / poly.length
    const walls = r.input.walls!.map(w => {
      const mx = (w.a[0] + w.b[0]) / 2 - cx, my = (w.a[1] + w.b[1]) / 2 - cy
      const horizontal = Math.abs(w.a[1] - w.b[1]) < 1e-9
      const dx = horizontal ? 0 : Math.sign(mx) * 0.05, dy = horizontal ? Math.sign(my) * 0.05 : 0
      return { ...w, a: [w.a[0] + dx, w.a[1] + dy] as P2, b: [w.b[0] + dx, w.b[1] + dy] as P2 }
    })
    const res = furnishRoom({ ...r.input, walls, seed: 0 })
    expect(verify(r.input, res)).toEqual([])
    expect(roles(res)).toContain('bed')
  })

  test('odd outlines are furnished by the same rules: a triangle, a slanted wall, points that repeat', () => {
    const outlines: P2[][] = [
      [[0, 0], [5, 0], [0, 4.5]],
      [[0, 0], [4.5, 0], [5.5, 3.5], [0, 3.5]],
      [[0, 0], [2, 0], [4, 0], [4, 3.5], [4, 3.5], [2, 3.5], [0, 3.5], [0, 0]],
      [[0, 0], [6, 0], [6, 2], [4, 2], [4, 5], [2, 5], [2, 2], [0, 2]],
    ]
    for (const polygon of outlines) for (const roomType of ['bedroom', 'living', 'office', 'hall'] as RoomType[]) {
      const input: FurnishRoomInput = { roomType, polygon, walls: wallsOf(polygon, { 0: [{ kind: 'door', offset: 0.3, width: 0.9 }] }) }
      const res = furnishRoom(input)
      expect(verify(input, res), `${roomType} in ${JSON.stringify(polygon)}`).toEqual([])
      expectPlainSwedish(res.explanation)
    }
  })

  test('without walls every edge is a solid wall, and the room is still furnished inside its outline', () => {
    const input: FurnishRoomInput = { roomType: 'bedroom', polygon: ell(4.5, 4.0, 1.5, 1.5) }
    const res = furnishRoom(input)
    expect(verify(input, res)).toEqual([])
    expect(roles(res)).toContain('bed')
  })
})

describe('rooms that should stay sparse', () => {
  test.each(SPARSE.map(r => [r.name, r] as const))('%s', (name, r) => {
    for (const seed of [0, 1, 2]) {
      const res = furnishRoom({ ...r.input, seed })
      expect(verify(r.input, res)).toEqual([])
      expectPlainSwedish(res.explanation)
      const standing = res.items.filter(i => catalog.require(i.catalogId).collide !== 'none' && i.elevation < 0.05)
      if (name === 'badrum') expect(res.items).toEqual([])
      if (name === 'skrubb') expect(standing.length).toBeLessThanOrEqual(1)
      if (name === 'sovrum-minimalt') {
        expect(roles(res)).toContain('bed')
        expect(res.items.find(i => i.role === 'bed')!.catalogId).toBe('enkelsang-90')
        expect(standing.length).toBeLessThanOrEqual(3)
        expect(res.explanation).toMatch(/litet/)
      }
      if (name === 'pentry') expect(standing).toEqual([])
      if (name === 'passage') expect(standing).toEqual([])
      expect(coverage(r.input, res)).toBeLessThan(0.5)
      expect(res.items.length).toBeLessThanOrEqual(6)
    }
  })

  test.each((['bathroom', 'wc', 'laundry'] as RoomType[]).map(t => [t] as const))('%s is left to its fixed fittings and says so', type => {
    const res = furnishRoom({ roomType: type, polygon: box(2.4, 3.0) })
    expect(res.items).toEqual([])
    expect(res.explanation).toMatch(/fast inredning/)
  })

  test('a room with no floor to speak of is refused politely', () => {
    const res = furnishRoom({ roomType: 'bedroom', polygon: [[0, 0], [0.5, 0], [0.5, 0.5]] })
    expect(res.items).toEqual([])
    expectPlainSwedish(res.explanation)
    expect(furnishRoom({ roomType: 'living', polygon: [] }).items).toEqual([])
  })
})

describe('a whole home', () => {
  const rooms: { roomId: string; roomType: RoomType; polygon: P2[]; walls: ReturnType<typeof wallsOf> }[] = [
    { roomId: 'hall', roomType: 'hall', polygon: box(2.0, 3.2), walls: wallsOf(box(2.0, 3.2), { 0: [{ kind: 'door', offset: 0.5, width: 0.9, swing: 'in' }], 1: [{ kind: 'door', offset: 1.8, width: 0.8, swing: 'out' }], 2: [{ kind: 'opening', offset: 0.4, width: 1.0 }] }) },
    { roomId: 'kok', roomType: 'kitchen', polygon: box(2.6, 3.4), walls: wallsOf(box(2.6, 3.4), { 0: [{ kind: 'opening', offset: 0.8, width: 1.0 }], 2: [{ kind: 'window', offset: 0.7, width: 1.2, sill: 1.1 }] }) },
    { roomId: 'vardagsrum', roomType: 'living', polygon: box(5.4, 5.0), walls: wallsOf(box(5.4, 5.0), { 0: [{ kind: 'opening', offset: 0.5, width: 1.2 }], 2: [{ kind: 'window', offset: 1.0, width: 1.8, sill: 0.9 }, { kind: 'door', offset: 3.6, width: 0.9, swing: 'out' }] }) },
    { roomId: 'sovrum-1', roomType: 'bedroom', polygon: box(3.4, 3.8), walls: wallsOf(box(3.4, 3.8), { 0: [{ kind: 'door', offset: 0.3, width: 0.8, swing: 'in' }], 2: [{ kind: 'window', offset: 1.1, width: 1.2, sill: 0.9 }] }) },
    { roomId: 'sovrum-2', roomType: 'bedroom', polygon: box(3.4, 3.8), walls: wallsOf(box(3.4, 3.8), { 0: [{ kind: 'door', offset: 0.3, width: 0.8, swing: 'in' }], 2: [{ kind: 'window', offset: 1.1, width: 1.2, sill: 0.9 }] }) },
    { roomId: 'badrum', roomType: 'bathroom', polygon: box(2.0, 2.4), walls: wallsOf(box(2.0, 2.4), { 0: [{ kind: 'door', offset: 0.3, width: 0.8, swing: 'out' }] }) },
    { roomId: 'balkong', roomType: 'balcony', polygon: box(3.6, 1.6), walls: wallsOf(box(3.6, 1.6), { 0: [{ kind: 'door', offset: 0.4, width: 0.9, swing: 'out' }] }) },
  ]

  test('every room is furnished by the rules, in one style, and the summary is plain Swedish', () => {
    const home = furnishHome({ rooms, style: 'lantligt', seed: 2 })
    expect(home.rooms.map(r => r.roomId)).toEqual(rooms.map(r => r.roomId))
    home.rooms.forEach((res, i) => {
      expect(verify(rooms[i], res), res.roomId).toEqual([])
      expect(res.styleId).toBe('lantligt')
      expectPlainSwedish(res.explanation)
    })
    expectPlainSwedish(home.explanation)
    expect(home.explanation).toMatch(/Lantligt/)
    expect(home.explanation).toMatch(/förslag/)
    expect(home.rooms.find(r => r.roomId === 'badrum')!.items).toEqual([])
    expect(home.rooms.find(r => r.roomId === 'balkong')!.items.length).toBeGreaterThan(0)
    expect(furnishHome({ rooms, style: 'lantligt', seed: 2 })).toEqual(home)
  })

  test('with no dining room and a small kitchen, the living room takes the dining table', () => {
    const home = furnishHome({ rooms })
    const living = home.rooms.find(r => r.roomId === 'vardagsrum')!
    expect(roles(living)).toContain('dining-table')
    expect(roles(living)).toContain('sofa')
    // the same living room on its own has no reason to
    expect(roles(furnishRoom(rooms[2]))).not.toContain('dining-table')
  })

  test('two bedrooms of the same shape get the same layout rules but not the same colours everywhere', () => {
    const home = furnishHome({ rooms, style: 'fargstarkt' })
    const a = home.rooms.find(r => r.roomId === 'sovrum-1')!, b = home.rooms.find(r => r.roomId === 'sovrum-2')!
    expect(roles(a)).toContain('bed')
    expect(roles(b)).toContain('bed')
    expect(a.items.map(i => i.colour).join()).not.toBe(b.items.map(i => i.colour).join())
  })

  test('every furnishable room type produces something in an ordinary room', () => {
    const polygon = box(4.0, 4.5)
    const walls = wallsOf(polygon, { 0: [{ kind: 'door', offset: 0.4, width: 0.9, swing: 'in' }], 2: [{ kind: 'window', offset: 1.2, width: 1.4, sill: 0.9 }] })
    for (const roomType of ROOM_TYPES) {
      const input = { roomType, polygon, walls }
      const res = furnishRoom(input)
      expect(verify(input, res), roomType).toEqual([])
      if (!['bathroom', 'wc', 'laundry'].includes(roomType)) expect(res.items.length, roomType).toBeGreaterThan(0)
      expectPlainSwedish(res.explanation)
    }
  })
})

// ---------- 200 random rooms ----------

function mulberry(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const FURNISHABLE: RoomType[] = ['bedroom', 'bedroom', 'living', 'living', 'kitchen', 'dining', 'hall', 'hall', 'office', 'storage', 'closet', 'garage', 'balcony', 'other']

function randomRoom(n: number): FurnishRoomInput {
  const r = mulberry(n * 2654435761 + 17)
  const between = (a: number, b: number) => a + r() * (b - a)
  const pick = <T,>(list: T[]) => list[Math.floor(r() * list.length)]
  const roomType = pick(FURNISHABLE)
  const w = Math.round(between(1.2, 6.5) * 20) / 20, d = Math.round(between(1.5, 6.5) * 20) / 20
  let polygon: P2[] = r() < 0.65 || w < 3 || d < 3 ? box(w, d) : ell(w, d, Math.round(between(0.8, w * 0.55) * 20) / 20, Math.round(between(0.8, d * 0.55) * 20) / 20)
  // some rooms are turned and moved, so nothing depends on walls lying along the axes
  if (r() < 0.3) {
    const t = between(0, Math.PI * 2), ox = between(-20, 20), oy = between(-20, 20)
    polygon = polygon.map(([x, y]) => [x * Math.cos(t) - y * Math.sin(t) + ox, x * Math.sin(t) + y * Math.cos(t) + oy] as P2)
  }
  if (r() < 0.5) polygon = [...polygon].reverse()
  const openings: Record<number, WallOpening[]> = {}
  const edgeLen = (i: number) => Math.hypot(polygon[(i + 1) % polygon.length][0] - polygon[i][0], polygon[(i + 1) % polygon.length][1] - polygon[i][1])
  const tryAdd = (o: WallOpening) => {
    for (let attempt = 0; attempt < 8; attempt++) {
      const i = Math.floor(r() * polygon.length)
      const L = edgeLen(i)
      if (L < o.width + 0.2) continue
      const offset = Math.round(between(0.05, L - o.width - 0.05) * 100) / 100
      if ((openings[i] ?? []).some(p => offset < p.offset + p.width + 0.15 && p.offset < offset + o.width + 0.15)) continue
      ;(openings[i] ??= []).push({ ...o, offset })
      return
    }
  }
  const doors = 1 + Math.floor(r() * (roomType === 'hall' ? 5 : 3))
  for (let k = 0; k < doors; k++) {
    const kind = r() < 0.15 ? 'opening' as const : 'door' as const
    tryAdd({ kind, offset: 0, width: pick([0.7, 0.8, 0.8, 0.9, 0.9, 1.0, 1.4]), swing: kind === 'door' ? pick(['in', 'in', 'out', 'none', undefined]) : undefined })
  }
  const windows = roomType === 'storage' || roomType === 'closet' ? 0 : Math.floor(r() * 4)
  for (let k = 0; k < windows; k++) tryAdd({ kind: 'window', offset: 0, width: pick([0.6, 1.0, 1.2, 1.4, 1.8, 2.4]), sill: pick([0.9, 0.9, 0.9, 1.1, 0.6, 0.4, 0]), head: 2.1 })
  const input: FurnishRoomInput = {
    roomId: `r${n}`, roomType, polygon, walls: wallsOf(polygon, openings),
    ceilingHeight: pick([2.3, 2.4, 2.5, 2.5, 2.6, 2.8]), seed: Math.floor(r() * 6), style: pick([...STYLE_IDS]),
  }
  // a quarter of the rooms already hold something against a wall (a kitchen run, a wardrobe)
  if (r() < 0.25) {
    const i = Math.floor(r() * polygon.length)
    const a = polygon[i], b = polygon[(i + 1) % polygon.length]
    const L = edgeLen(i)
    const u: P2 = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]
    let nrm: P2 = [-u[1], u[0]]
    const mid: P2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
    const inside = (p: P2) => { let c = false; for (let k = 0, j = polygon.length - 1; k < polygon.length; j = k++) { const [xi, yi] = polygon[k], [xj, yj] = polygon[j]; if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c } return c }
    if (!inside([mid[0] + nrm[0] * 0.05, mid[1] + nrm[1] * 0.05])) nrm = [u[1], -u[0]]
    const id = roomType === 'kitchen' ? 'bankskap-60' : 'garderob-100'
    const item = catalog.require(id)
    const width = Math.min(L - 0.1, roomType === 'kitchen' ? between(1.2, 3.0) : 1.0)
    if (width >= 0.6) {
      const t = between(width / 2 + 0.02, L - width / 2 - 0.02)
      input.existing = [{
        catalogId: id, size: { w: width, d: item.size.d, h: item.size.h },
        at: [a[0] + u[0] * t + nrm[0] * (item.size.d / 2 + 0.01), a[1] + u[1] * t + nrm[1] * (item.size.d / 2 + 0.01)],
        rotation_deg: (Math.atan2(nrm[0], -nrm[1]) * 180) / Math.PI,
      }]
    }
  }
  return input
}

describe('200 random rooms', () => {
  const ROOMS_PER_TEST = 25
  for (let batch = 0; batch < 200 / ROOMS_PER_TEST; batch++) {
    test(`rooms ${batch * ROOMS_PER_TEST + 1} to ${(batch + 1) * ROOMS_PER_TEST}: no hard rule is ever broken`, () => {
      for (let n = batch * ROOMS_PER_TEST; n < (batch + 1) * ROOMS_PER_TEST; n++) {
        const input = randomRoom(n)
        const res = furnishRoom(input)
        const bad = verify(input, res)
        if (bad.length) throw new Error(`room ${n} (${input.roomType}, seed ${input.seed}): ${bad.map(b => `${b.rule}: ${b.detail}`).join('; ')}\n${JSON.stringify(input)}`)
        expect(coverage(input, res), `room ${n}`).toBeLessThan(0.6)
        expectPlainSwedish(res.explanation)
        // deterministic
        expect(layout(furnishRoom(input))).toBe(layout(res))
      }
    }, 120_000)
  }

  test('measured on a second grid: where the empty room had a 0.9 m walk between two doors, the furnished one has 0.8 m', () => {
    let pairs = 0, narrowest = Infinity
    for (let n = 0; n < 200; n++) {
      const input = randomRoom(n)
      const res = furnishRoom(input)
      if (!res.items.length) continue
      for (const p of passages(input, res)) {
        if (p.was < 0.9) {
          // a way that was narrow from the start is not made narrower (to the grids' 6 cm)
          expect(p.now, `room ${n}`).toBeGreaterThanOrEqual(p.was - 0.06)
          continue
        }
        pairs++
        narrowest = Math.min(narrowest, p.now)
      }
    }
    expect(pairs).toBeGreaterThan(100)
    expect(narrowest).toBeGreaterThanOrEqual(0.8)
  }, 120_000)

  test('the random rooms are varied, and most of them get furniture', () => {
    const inputs = Array.from({ length: 200 }, (_, n) => randomRoom(n))
    expect(new Set(inputs.map(i => i.roomType)).size).toBeGreaterThanOrEqual(10)
    expect(inputs.filter(i => i.polygon.length === 6).length).toBeGreaterThan(20)
    expect(inputs.filter(i => i.existing).length).toBeGreaterThan(20)
    expect(inputs.filter(i => i.walls!.reduce((s, w) => s + (w.openings ?? []).filter(o => o.kind !== 'window').length, 0) >= 3).length).toBeGreaterThan(20)
    const furnished = inputs.filter(i => furnishRoom(i).items.some(it => catalog.require(it.catalogId).collide !== 'none' && it.elevation < 0.05)).length
    expect(furnished).toBeGreaterThan(140)
  }, 120_000)
})
