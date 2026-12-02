// Where a new piece lands when it is added from the list (placeNewItem): against a free wall of the
// chosen room, turned to face the room, clear of everything, and away from the room's label.
// Checked on the gift house and on the product's sample house with the engine's own overlap
// test (engine/placement.ts), which shares no code with the furnishing rules.
import { describe, expect, test } from 'vitest'
import { obstacles, pointInPolygon, type Building, type FixtureItem } from '../../../src/engine/building'
import { buildBuilding, engineTypeOf } from '../../../src/engine/buildBuilding'
import { footprint, overlapWhat } from '../../../src/engine/placement'
import { centroid, distPointRect, rect } from '../../../src/features/studio/catalog/geometry'
import { LABEL_CLEARANCE, bearingFrom, placeNewItem, rowOf } from '../../../src/features/studio/catalog/placeNew'
import { roomAnchor } from '../../../src/engine/roomCam'
import type { P2 } from '../../../src/features/studio/catalog/types'
import { houseTest, readSample } from '../model/helpers'

const house = (name: string): Building => buildBuilding(readSample(name), undefined, { warn: () => {} })

/** The item the studio would add, at the pose given. */
function itemAt(b: Building, kind: string, floorIdx: number, at: P2, rot: number): FixtureItem {
  const row = rowOf(kind)!
  return {
    id: 'furn_new', floor: b.floors[floorIdx].name, type: engineTypeOf(row.id), catalogId: row.id, name: row.name, room: '', at, size: [row.size.w, row.size.d],
    rotation_deg: rot, height: row.size.h, elevation: row.elevation, furniture: !row.fixed, status: 'assumption', added: true,
  }
}

/** The polygon edge the item's back stands on (within 3 cm), with the item's front into the room. */
function backWall(poly: P2[], it: FixtureItem): number | null {
  const t = (it.rotation_deg * Math.PI) / 180
  const front: P2 = [Math.sin(t), -Math.cos(t)]
  const back: P2 = [it.at[0] - front[0] * it.size[1] / 2, it.at[1] - front[1] * it.size[1] / 2]
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], c = poly[(i + 1) % poly.length]
    const L = Math.hypot(c[0] - a[0], c[1] - a[1]), u: P2 = [(c[0] - a[0]) / L, (c[1] - a[1]) / L]
    const d = (back[0] - a[0]) * -u[1] + (back[1] - a[1]) * u[0]
    const s = (back[0] - a[0]) * u[0] + (back[1] - a[1]) * u[1]
    const n: P2 = [-u[1], u[0]]
    const into = Math.abs(front[0] * n[0] + front[1] * n[1])
    if (Math.abs(d) < 0.03 && s > 0 && s < L && into > 0.999) return i
  }
  return null
}

function check(b: Building, kind: string, roomName: string) {
  const fi = b.floors.findIndex(f => f.rooms.some(r => r.name === roomName))
  const room = b.floors[fi].rooms.find(r => r.name === roomName)!
  const obs = obstacles(b, () => true)
  const pose = placeNewItem(b, obs, kind, room.id, fi)
  expect(pose, `${kind} in ${roomName}`).not.toBeNull()
  const it = itemAt(b, kind, fi, pose!.at, pose!.rot)
  return { it, room, fi, obs, pose: pose! }
}

describe('placeNewItem in the gift house', () => {
  const b = house('exempelhus')

  houseTest.each([['soffa-3', 'Vardagsrum'], ['byra', 'Sovrum 1']])('%s in %s: against a wall, clear of everything, away from the label', (kind, roomName) => {
    const { it, room } = check(b, kind, roomName)
    const poly = room.polygon!
    for (const c of footprint(it, { at: it.at, rot: it.rotation_deg })) expect(pointInPolygon(c, poly), 'inside the room').toBe(true)
    expect(backWall(poly, it), 'back against a wall, front into the room').not.toBeNull()
    expect(overlapWhat(b, it, { at: it.at, rot: it.rotation_deg }), 'cuts into nothing').toBeNull()
    const r = rect(it.at, it.size[0], it.size[1], it.rotation_deg)
    expect(distPointRect(centroid(poly), r)).toBeGreaterThanOrEqual(LABEL_CLEARANCE)
    expect(distPointRect(room.at, r)).toBeGreaterThanOrEqual(LABEL_CLEARANCE)
  })

  test('the same question gives the same answer', () => {
    const room = b.floors[0].rooms.find(r => r.name === 'Vardagsrum')!
    const obs = obstacles(b, () => true)
    expect(placeNewItem(b, obs, 'soffa-3', room.id, 0)).toEqual(placeNewItem(b, obs, 'soffa-3', room.id, 0))
  })

  houseTest('a second sofa does not land on the first', () => {
    const { it, room } = check(b, 'soffa-3', 'Vardagsrum')
    const b2: Building = { ...b, items: [...b.items, it] }
    const obs = obstacles(b2, () => true)
    const second = placeNewItem(b2, obs, 'soffa-3', room.id, 0)
    expect(second).not.toBeNull()
    const it2 = { ...itemAt(b2, 'soffa-3', 0, second!.at, second!.rot), id: 'furn_two' }
    expect(overlapWhat(b2, it2, { at: it2.at, rot: it2.rotation_deg })).toBeNull()
  })

  houseTest('an engine type without its catalogue id, and a size of the caller\'s', () => {
    const room = b.floors[0].rooms.find(r => r.name === 'Vardagsrum')!
    const obs = obstacles(b, () => true)
    expect(placeNewItem(b, obs, 'soffa', room.id, 0)).not.toBeNull()
    const small = placeNewItem(b, obs, 'soffa-3', room.id, 0, { size: [1.6, 0.8] })
    expect(small).not.toBeNull()
  })

  test('null for what it cannot place: an unknown kind, a room that is not there, a lamp on a table', () => {
    const room = b.floors[0].rooms.find(r => r.name === 'Vardagsrum')!
    const obs = obstacles(b, () => true)
    expect(placeNewItem(b, obs, 'finns-inte', room.id, 0)).toBeNull()
    expect(placeNewItem(b, obs, 'soffa-3', 'room_finns_inte', 0)).toBeNull()
    expect(placeNewItem(b, obs, 'soffa-3', room.id, 7)).toBeNull()
    expect(placeNewItem(b, obs, 'tv-55', room.id, 0)).toBeNull()
  })

  houseTest('every room takes the common pieces, and every answer holds', () => {
    const obs = obstacles(b, () => true)
    const kinds = ['soffa-2', 'fatolj', 'byra', 'bokhylla', 'sideboard', 'dubbelsang-180', 'enkelsang-90', 'krukvaxt-stor', 'golvlampa', 'matta-160x230', 'soffbord']
    let placed = 0
    b.floors.forEach((f, fi) => {
      for (const room of f.rooms) {
        for (const kind of kinds) {
          if (!rowOf(kind)) continue
          const pose = placeNewItem(b, obs, kind, room.id, fi)
          if (!pose) continue
          placed++
          const it = itemAt(b, kind, fi, pose.at, pose.rot)
          for (const c of footprint(it, { at: it.at, rot: it.rotation_deg })) expect(pointInPolygon(c, room.polygon!), `${kind} in ${room.name}`).toBe(true)
          expect(overlapWhat(b, it, { at: it.at, rot: it.rotation_deg }), `${kind} in ${room.name}`).toBeNull()
          // a small piece in a room of some size keeps its middle away from the label
          if (Math.max(...it.size) <= 1 && (room.area ?? 0) >= 6) expect(Math.hypot(it.at[0] - centroid(room.polygon!)[0], it.at[1] - centroid(room.polygon!)[1]), `${kind} in ${room.name}`).toBeGreaterThanOrEqual(LABEL_CLEARANCE - 0.001)
        }
      }
    })
    expect(placed).toBeGreaterThan(70)
  })

  houseTest('a full kitchen still gets the sofa against a wall, clear of the counters, not under its label', () => {
    const { it, room } = check(b, 'soffa-3', 'Kök')
    expect(backWall(room.polygon!, it)).not.toBeNull()
    expect(overlapWhat(b, it, { at: it.at, rot: it.rotation_deg })).toBeNull()
    expect(Math.hypot(it.at[0] - centroid(room.polygon!)[0], it.at[1] - centroid(room.polygon!)[1])).toBeGreaterThanOrEqual(LABEL_CLEARANCE)
  })

  houseTest('a double bed finds a wall in each of the big bedrooms', () => {
    const obs = obstacles(b, () => true)
    for (const name of ['Sovrum 1', 'Sovrum 2', 'Sovrum 3', 'Sovrum 4 (flygeln)']) {
      const room = b.floors[1].rooms.find(r => r.name === name)!
      const pose = placeNewItem(b, obs, 'dubbelsang-180', room.id, 1)
      expect(pose, name).not.toBeNull()
      expect(backWall(room.polygon!, itemAt(b, 'dubbelsang-180', 1, pose!.at, pose!.rot)), name).not.toBeNull()
    }
  })
})

describe('placeNewItem from a room in focus (the house build)', () => {
  const b = house('exempelhus')
  const obs = obstacles(b, () => true)
  // the camera of a room in focus stands outside the room, behind its cut walls, and looks across it
  houseTest.each([['fatolj', 0, 'Vardagsrum'], ['soffbord', 0, 'Vardagsrum'], ['stol', 0, 'Kök'], ['byra', 1, 'Sovrum 1'], ['golvlampa', 1, 'Sovrum 2']] as const)('%s in %s: inside the room and inside a 30° half-angle of the view', (kind, fi, name) => {
    const room = b.floors[fi].rooms.find(r => r.name === name)!
    const a = roomAnchor(b, fi, name)!
    for (const turn of [0, 90, 180, 270]) {
      const h = a.heading + turn, back = 8 * Math.cos((47 * Math.PI) / 180)
      const from: P2 = [a.pivot[0] - Math.sin((h * Math.PI) / 180) * back, -a.pivot[2] - Math.cos((h * Math.PI) / 180) * back]
      const view = { from, heading: h, halfFov: 30, range: [0.5, 30] as [number, number] }
      const pose = placeNewItem(b, obs, kind, room.id, fi, { view })
      expect(pose, `${kind} at ${h}°`).not.toBeNull()
      const it = itemAt(b, kind, fi, pose!.at, pose!.rot)
      for (const c of footprint(it, { at: it.at, rot: it.rotation_deg })) expect(pointInPolygon(c, room.polygon!), `inside, at ${h}°`).toBe(true)
      if (pose!.inView) expect(Math.abs(bearingFrom(view, pose!.at).off), `in view at ${h}°`).toBeLessThanOrEqual(30)
    }
    // from the room's own first heading there is always a free place in view
    const back = 8 * Math.cos((47 * Math.PI) / 180), h = a.heading
    const view = { from: [a.pivot[0] - Math.sin((h * Math.PI) / 180) * back, -a.pivot[2] - Math.cos((h * Math.PI) / 180) * back] as P2, heading: h, halfFov: 30, range: [0.5, 30] as [number, number] }
    expect(placeNewItem(b, obs, kind, room.id, fi, { view })?.inView).toBe(true)
  })
})

describe('placeNewItem in the product\'s sample house', () => {
  test('a sofa in the living room stands against a wall; a room with only a label gives null', () => {
    const open = house('exempelhus')
    const label = open.floors[0].rooms.find(r => r.type === 'living' && !r.polygon)!
    expect(placeNewItem(open, obstacles(open, () => true), 'soffa-3', label.id, 0)).toBeNull()
    const b = house('enplansvilla')
    const fi = b.floors.findIndex(f => f.rooms.some(r => r.type === 'living' && r.polygon))
    const room = b.floors[fi].rooms.find(r => r.type === 'living' && r.polygon)!
    const pose = placeNewItem(b, obstacles(b, () => true), 'soffa-3', room.id, fi)
    expect(pose).not.toBeNull()
    const it = itemAt(b, 'soffa-3', fi, pose!.at, pose!.rot)
    expect(backWall(room.polygon!, it)).not.toBeNull()
    expect(overlapWhat(b, it, { at: it.at, rot: it.rotation_deg })).toBeNull()
  })
})
