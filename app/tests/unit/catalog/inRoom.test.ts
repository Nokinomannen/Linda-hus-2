// A piece stays inside its room: a new piece from the list lands inside the room it is for, a swap
// ("Byt ut") never reaches through a wall or a wide opening into the next room, and the room a new
// piece goes in is the one she chose, else the one the view looks into, else the living room.
// Footprints are checked against the room's outline by numbers, and against the walls and the stair
// with the engine's own overlap test (engine/placement.ts).
import { describe, expect, test } from 'vitest'
import { emptyState, obstacles, type Building, type FixtureItem } from '../../../src/engine/building'
import { buildBuilding, engineTypeOf } from '../../../src/engine/buildBuilding'
import { overlapWhat } from '../../../src/engine/placement'
import { centroid, rect, rectInside } from '../../../src/features/studio/catalog/geometry'
import { bearingFrom, placeNewItem, roomForNewItem, whereFromWalker } from '../../../src/features/studio/catalog/placeNew'
import { walkSpot } from '../../../src/features/studio/places'
import { catalog } from '../../../src/features/studio/catalog/registry'
import { applySwap, swapCandidates, swapPose } from '../../../src/features/studio/catalog/swap'
import type { P2 } from '../../../src/features/studio/catalog/types'
import { houseTest, readSample } from '../model/helpers'

const house = (name: string): Building => buildBuilding(readSample(name), undefined, { warn: () => {} })
const gift = house('exempelhus')

function itemAt(b: Building, id: string, floorIdx: number, at: P2, rot: number, over: Partial<FixtureItem> = {}): FixtureItem {
  const row = catalog.require(id)
  return {
    id: 'furn_t', floor: b.floors[floorIdx].name, type: engineTypeOf(id), catalogId: id, name: row.name, room: '', at, size: [row.size.w, row.size.d],
    rotation_deg: rot, height: row.size.h, elevation: row.elevation, furniture: true, status: 'assumption', added: true, placedBy: 'user', ...over,
  }
}

/** The item after swapping it for `to`, with the building it stood in. */
function swapped(b: Building, it: FixtureItem, to: string): FixtureItem {
  const shown: Building = { ...b, items: [...b.items, it] }
  const s = emptyState()
  s.addedItems.push({ ...it })
  applySwap(s, it.id, catalog.require(to), shown)
  return s.addedItems[0]
}

const inside = (it: FixtureItem, poly: P2[]) => rectInside(rect(it.at, it.size[0], it.size[1], Number(it.rotation_deg) || 0), poly, 0.001)
const hard = (b: Building, it: FixtureItem) => {
  const what = overlapWhat({ ...b, items: b.items.filter(o => !o.furniture) }, it, { at: it.at, rot: Number(it.rotation_deg) || 0 })
  return what
}

describe('a swap stays inside the room', () => {
  houseTest('a corner sofa that fits nowhere in a small room gives the nearest that fits, and says which', () => {
    const b = gift, fi = 0
    const hall = b.floors[fi].rooms.find(r => r.type === 'hall')!
    const target = { fi, r: hall }
    const pose = placeNewItem(b, obstacles(b, () => true), 'soffa-2', target.r.id, target.fi)!
    const sofa = itemAt(b, 'soffa-2', fi, pose.at, pose.rot)
    const shown: Building = { ...b, items: [...b.items, sofa] }
    const s = emptyState()
    s.addedItems.push({ ...sofa })
    const used = applySwap(s, sofa.id, catalog.require('hornsoffa'), shown)
    // the studio tells her when `used` is not what she tapped (Studio swapSel)
    if (used) {
      expect(s.addedItems[0].catalogId).toBe(used.id)
      if (used.id !== 'hornsoffa') expect(swapPose(shown, sofa, catalog.require('hornsoffa'))).toBeNull()
    } else expect(s.addedItems[0].catalogId).toBe('soffa-2')
  })

  houseTest('the corner sofa that takes the place of a sofa in front of the opening to the hall stays in the living room', () => {
    const b = gift, fi = 0
    const living = b.floors[fi].rooms.find(r => r.name === 'Vardagsrum')!
    const wall = b.floors[fi].walls.find(w => w.id.endsWith('living_hall'))!
    const L = Math.hypot(wall.b[0] - wall.a[0], wall.b[1] - wall.a[1])
    const u: P2 = [(wall.b[0] - wall.a[0]) / L, (wall.b[1] - wall.a[1]) / L]
    const mid = centroid(living.polygon!)
    const left: P2 = [-u[1], u[0]]
    const into: P2 = (mid[0] - wall.a[0]) * left[0] + (mid[1] - wall.a[1]) * left[1] > 0 ? left : [u[1], -u[0]]
    // the opening between the hall and the living room nearest the front door
    const opening = b.floors[fi].openings.filter(o => o.wallId === wall.id).sort((p, q) => Math.hypot(p.at[0] - wall.a[0], p.at[1] - wall.a[1]) - Math.hypot(q.at[0] - wall.a[0], q.at[1] - wall.a[1]))[0]
    // a three-seat sofa with its back in line with the wall, right in front of the opening
    const off = wall.thickness / 2 + 0.45 + 0.004
    const sofa = itemAt(b, 'soffa-3', fi, [opening.at[0] + into[0] * off, opening.at[1] + into[1] * off], Math.round(((Math.atan2(into[0], -into[1]) * 180) / Math.PI) * 100) / 100)
    expect(inside(sofa, living.polygon!)).toBe(true)
    // 1.6 m deep: kept on its middle it would reach 35 cm through the opening into the hall
    const after = swapped(b, sofa, 'hornsoffa')
    expect(after.catalogId).toBe('hornsoffa')
    expect(inside(after, living.polygon!)).toBe(true)
    expect(hard(b, after)).toBeNull()
  })

  houseTest('every swap of sofas, beds, tables, rugs, storage and pictures in every room of the house stays inside', () => {
    const obs = obstacles(gift, () => true)
    let swaps = 0
    gift.floors.forEach((f, fi) => {
      for (const room of f.rooms) {
        if (!room.polygon || room.outdoor) continue
        for (const kind of ['soffa-2', 'enkelsang-90', 'matbord-4', 'matta-160x230', 'byra', 'tavla', 'juniorsang']) {
          const pose = placeNewItem(gift, obs, kind, room.id, fi)
          if (!pose) continue
          const it = itemAt(gift, kind, fi, pose.at, pose.rot)
          for (const e of swapCandidates(it)) {
            if (e.id === kind) continue
            const after = swapped(gift, it, e.id)
            swaps++
            expect(inside(after, room.polygon), `${room.name}: ${kind} to ${e.id}`).toBe(true)
            expect(hard(gift, after), `${room.name}: ${kind} to ${e.id}`).not.toBe('en vägg')
            expect(hard(gift, after), `${room.name}: ${kind} to ${e.id}`).not.toBe('trappan')
          }
        }
      }
    })
    expect(swaps).toBeGreaterThan(300)
  }, 60_000)

  houseTest('a piece that fits nowhere near is not offered when the building is given, and is not swapped in', () => {
    const fi = gift.floors.findIndex(f => f.rooms.some(r => r.name === 'Badrum'))
    const bath = gift.floors[fi].rooms.find(r => r.name === 'Badrum')!
    const pose = placeNewItem(gift, obstacles(gift, () => true), 'byra', bath.id, fi)!
    const it = itemAt(gift, 'byra', fi, pose.at, pose.rot)
    const shown: Building = { ...gift, items: [...gift.items, it] }
    const all = swapCandidates(it)
    const fitting = swapCandidates(it, 10, shown)
    for (const e of fitting) expect(swapPose(shown, it, e), e.id).not.toBeNull()
    for (const e of all.filter(e => !fitting.includes(e))) expect(swapPose(shown, it, e), e.id).toBeNull()
  })
})

describe('a new piece lands inside its room', () => {
  test.each(['exempelhus', 'exempelhus'])('every piece from the list in every room of %s', name => {
    const b = house(name)
    const obs = obstacles(b, () => true)
    let n = 0
    const kinds = catalog.items.filter(it => !it.fixed && !it.outdoor && it.placement !== 'surface')
    b.floors.forEach((f, fi) => {
      for (const room of f.rooms) {
        if (!room.polygon || room.outdoor) continue
        for (const row of kinds) {
          const pose = placeNewItem(b, obs, row.id, room.id, fi)
          if (!pose) continue
          n++
          expect(rectInside(rect(pose.at, row.size.w, row.size.d, pose.rot), room.polygon, 0.001), `${room.name}: ${row.id}`).toBe(true)
        }
      }
    })
    expect(n).toBeGreaterThan(500)
  }, 60_000)
})

describe('the room a new piece goes in', () => {
  const kitchen = gift.floors[0].rooms.find(r => r.name === 'Kök')!

  houseTest('the room she has chosen', () => {
    expect(roomForNewItem(gift, { chosen: { floorIdx: 0, name: 'Kök' } })?.r.name).toBe('Kök')
    expect(roomForNewItem(gift, { chosen: { floorIdx: 1, name: 'Sovrum 2' }, looking: { p: centroid(kitchen.polygon!), floorIdx: 0 } })?.r.name).toBe('Sovrum 2')
  })

  houseTest('else the room the view looks into', () => {
    expect(roomForNewItem(gift, { looking: { p: centroid(kitchen.polygon!), floorIdx: 0 } })).toMatchObject({ fi: 0, r: { name: 'Kök' } })
  })

  test('else the living room, never the room the middle of the overview happens to fall on', () => {
    expect(roomForNewItem(gift)).toMatchObject({ fi: 0, r: { name: 'Vardagsrum' } })
    expect(roomForNewItem(gift, { chosen: { floorIdx: 0, name: 'Finns inte' }, looking: null })?.r.name).toBe('Vardagsrum')
    // a point out in the garden is no room
    expect(roomForNewItem(gift, { looking: { p: [gift.footprint[0][0] - 20, gift.footprint[0][1] - 20], floorIdx: 0 } })?.r.name).toBe('Vardagsrum')
    expect(roomForNewItem(house('exempelhus'))?.r.type).toBe('living')
  })

  houseTest('a plan view whose middle falls in the kitchen still puts a sofa in a living room, and a stool in the kitchen', () => {
    const looking = { p: centroid(kitchen.polygon!), floorIdx: 0 }
    expect(roomForNewItem(gift, { looking, roomTypes: catalog.require('soffa-2').roomTypes })?.r.type).toBe('living')
    expect(roomForNewItem(gift, { looking, roomTypes: ['kitchen'] })?.r.name).toBe('Kök')
    // a piece only for bedrooms, looking into the kitchen downstairs: the largest bedroom, on the ground floor first
    expect(roomForNewItem(gift, { looking, roomTypes: ['bedroom'] })?.r.type).toBe('bedroom')
  })

  houseTest('the sofa added in the overview lands in the living room, inside it', () => {
    const target = roomForNewItem(gift)!
    const pose = placeNewItem(gift, obstacles(gift, () => true), 'soffa-3', target.r.id, target.fi)!
    expect(rectInside(rect(pose.at, 2.2, 0.9, pose.rot), target.r.polygon!, 0.001)).toBe(true)
  })
})

describe('a piece added while she walks', () => {
  const obs = obstacles(gift, () => true)
  const room = (fi: number, name: string) => gift.floors[fi].rooms.find(r => r.name === name)!

  houseTest('stays on her floor: a sofa asked for upstairs goes in the room ahead, not at the living room\'s place downstairs', () => {
    const bed = room(1, 'Sovrum 2')
    const t = roomForNewItem(gift, { looking: { p: centroid(bed.polygon!), floorIdx: 1 }, roomTypes: catalog.require('soffa-4').roomTypes, onFloor: 1 })!
    expect(t.fi).toBe(1)
    expect(t.r.name).toBe('Sovrum 2')
    // without the limit it was the living room downstairs (the reviewer's case)
    expect(roomForNewItem(gift, { looking: { p: centroid(bed.polygon!), floorIdx: 1 }, roomTypes: catalog.require('soffa-4').roomTypes })!.fi).toBe(0)
    // a room of the right kind on her floor still wins
    const down = roomForNewItem(gift, { looking: { p: centroid(room(0, 'Kök').polygon!), floorIdx: 0 }, roomTypes: ['living'], onFloor: 0 })!
    expect(down.r.name).toBe('Vardagsrum')
  })

  houseTest.each([['fatolj', 'Vardagsrum'], ['byra', 'Sovrum 1'], ['soffa-3', 'Vardagsrum']])('%s in %s lands where she looks, after Gå till', (kind, name) => {
    const fi = gift.floors.findIndex(f => f.rooms.some(r => r.name === name))
    const r = room(fi, name)
    const at = walkSpot(gift, obs, fi, r, { house: true })
    const pose = placeNewItem(gift, obs, kind, r.id, fi, { view: { from: at.p, heading: at.heading, halfFov: 26 } })!
    expect(pose.inView).toBe(true)
    expect(Math.abs(bearingFrom({ from: at.p, heading: at.heading }, pose.at).off)).toBeLessThanOrEqual(26)
    expect(rectInside(rect(pose.at, catalog.require(kind).size.w, catalog.require(kind).size.d, pose.rot), r.polygon!, 0.001)).toBe(true)
  })

  test('when nothing is free in sight she is told which way to turn', () => {
    const w = { p: [0, 0] as P2, heading: 0, floorIdx: 0 }
    expect(whereFromWalker(w, [0, 3], 0, true)).toBe('')
    expect(whereFromWalker(w, [-3, 0.5], 0)).toBe(', till vänster om dig')
    expect(whereFromWalker(w, [2, -3], 0)).toBe(', bakom dig till höger')
    expect(whereFromWalker(w, [0, 3], 1)).toBe(', en våning upp')
  })
})
