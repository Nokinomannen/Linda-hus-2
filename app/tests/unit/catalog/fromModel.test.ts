// The bridge from the house model's shapes to furnishing input and back.
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { roomInputFromLevel, roomInputsFromLevel, toFurniture, type ModelLevelLike } from '../../../src/features/studio/catalog/fromModel'
import { furnishHome, furnishRoom } from '../../../src/features/studio/catalog/furnish'
import { Room } from '../../../src/features/studio/catalog/planner'
import { catalog } from '../../../src/features/studio/catalog/registry'
import { verify } from './verify'

// Two rooms side by side, 4 x 3.5 m each, as a model level has them: walls as centre lines
// (interior 0.1 thick, exterior 0.3), one wall per straight run, room outlines on the inner faces.
const level: ModelLevelLike = {
  ceilingHeight: 2.4,
  walls: [
    { id: 'south', a: [-0.15, -0.15], b: [8.25, -0.15], thickness: 0.3 },
    { id: 'east', a: [8.25, -0.15], b: [8.25, 3.65], thickness: 0.3 },
    { id: 'north', a: [8.25, 3.65], b: [-0.15, 3.65], thickness: 0.3 },
    { id: 'west', a: [-0.15, 3.65], b: [-0.15, -0.15], thickness: 0.3 },
    { id: 'mid', a: [4.05, -0.15], b: [4.05, 3.65], thickness: 0.1 },
  ],
  openings: [
    // a door in the middle wall, hinged near a, swinging to the left of a→b (a→b points +y, so left is −x: room A)
    { kind: 'door', wallId: 'mid', offset: 1.0, width: 0.9, sill: 0, head: 2.1, swing: { hinge: 'a', side: 'left' } },
    // the long south wall runs past both rooms: a window in each
    { kind: 'window', wallId: 'south', offset: 2.15, width: 1.2, sill: 0.9, head: 2.1 },
    { kind: 'window', wallId: 'south', offset: 6.25, width: 1.6, sill: 0.4, head: 2.1 },
    { kind: 'sliding_door', wallId: 'east', offset: 1.9, width: 1.0, sill: 0, head: 2.1 },
    { kind: 'door', wallId: 'west', offset: 1.5, width: 0.9, sill: 0, head: 2.1 },
  ],
  rooms: [
    { id: 'A', type: 'bedroom', polygon: [[0, 0], [4, 0], [4, 3.5], [0, 3.5]] },
    { id: 'B', type: 'kitchen', polygon: [[4.1, 0], [8.1, 0], [8.1, 3.5], [4.1, 3.5]] },
    { id: 'zone', type: 'dining' },
  ],
  fixtures: [
    { catalogId: 'bänkskåp', pose: { at: [6.1, 3.19], rotationDeg: 0, elevation: 0 }, size: [2.4, 0.6], height: 0.9 },
    { catalogId: 'kyl', pose: { at: [7.76, 3.165], rotationDeg: 0, elevation: 0 }, size: [0.6, 0.65], height: 1.85 },
    { catalogId: 'något-eget', pose: { at: [4.5, 3.2], rotationDeg: 0, elevation: 0 }, size: [0.5, 0.5], height: 1.0 },
  ],
}

describe('from the house model', () => {
  test('a room gets the openings that face it, counted from the wall start to the opening edge', () => {
    const a = roomInputFromLevel(level, level.rooms[0])!
    expect(a.roomId).toBe('A')
    expect(a.roomType).toBe('bedroom')
    expect(a.ceilingHeight).toBe(2.4)
    const byWall = Object.fromEntries(a.walls!.map(w => [w.id, w.openings!]))
    expect(Object.keys(byWall).sort()).toEqual(['mid', 'south', 'west'])
    // the model's offset is the centre; ours is the near edge
    expect(byWall.mid[0]).toMatchObject({ kind: 'door', width: 0.9, swing: 'in' })
    expect(byWall.mid[0].offset).toBeCloseTo(0.55)
    expect(byWall.south.length).toBe(1)
    expect(byWall.south[0]).toMatchObject({ kind: 'window', sill: 0.9 })
    expect(byWall.south[0].offset).toBeCloseTo(1.55)
    // no swing in the model: left open, which the furnisher treats as swinging in
    expect(byWall.west[0].swing).toBeUndefined()
    expect(a.existing).toEqual([])
  })

  test('the room on the other side of a door sees it swing out, and a sliding door does not swing', () => {
    const b = roomInputFromLevel(level, level.rooms[1])!
    const byWall = Object.fromEntries(b.walls!.map(w => [w.id, w.openings!]))
    expect(byWall.mid[0].swing).toBe('out')
    expect(byWall.east[0]).toMatchObject({ kind: 'door', swing: 'none' })
    expect(byWall.south.length).toBe(1)
    expect(byWall.south[0].sill).toBe(0.4)
    expect(byWall.west).toBeUndefined()
  })

  test('openings land on the room outline where the model put them', () => {
    const a = roomInputFromLevel(level, level.rooms[0])!
    const room = new Room({ polygon: a.polygon, walls: a.walls, ceilingHeight: 2.4 })
    expect(room.doors.length).toBe(2)
    expect(room.windows.length).toBe(1)
    const mid = room.doors.find(d => Math.abs(d.centre[0] - 4) < 1e-6)!
    // wall "mid" starts at y = −0.15, so 1.0 m along it is y = 0.85 in the room
    expect(mid.centre[1]).toBeCloseTo(0.85)
    expect(mid.swing).toBe('in')
    expect(room.windows[0].centre[0]).toBeCloseTo(2.0)
    expect(room.windows[0].centre[1]).toBeCloseTo(0)
    // the other room's window on the same long wall is not ours
    expect(room.windows[0].width).toBeCloseTo(1.2)
  })

  test('fixtures in the room are passed on, with the engine names mapped to catalogue rows', () => {
    const b = roomInputFromLevel(level, level.rooms[1], { furniture: [{ catalogId: 'matbord-4', roomId: 'B', pose: { at: [6, 1.5], rotationDeg: 0, elevation: 0 }, size: [1.2, 0.8], height: 0.74 }, { catalogId: 'soffa-3', roomId: 'A', pose: { at: [2, 2], rotationDeg: 0, elevation: 0 }, size: [2.2, 0.9], height: 0.8 }] })!
    expect(b.existing!.map(e => e.catalogId)).toEqual(['bankskap-60', 'kyl', undefined, 'matbord-4'])
    expect(b.existing![0].size).toEqual({ w: 2.4, d: 0.6, h: 0.9 })
    // the kitchen already has a table, so it gets no second one, and the fittings keep their free depth
    const res = furnishRoom(b)
    expect(res.items.some(i => i.role === 'dining-table')).toBe(false)
    expect(verify(b, res)).toEqual([])
  })

  test('a room without an outline is skipped, and the level furnishes as a home', () => {
    expect(roomInputFromLevel(level, level.rooms[2])).toBeNull()
    const rooms = roomInputsFromLevel(level)
    expect(rooms.map(r => r.roomId)).toEqual(['A', 'B'])
    const home = furnishHome({ rooms, style: 'modernt' })
    home.rooms.forEach((res, i) => expect(verify(rooms[i], res), res.roomId).toEqual([]))
    expect(home.rooms[0].items.some(i => i.role === 'bed')).toBe(true)
  })

  test('the result goes back as furniture items: pose, size, look, and what stands on what', () => {
    const a = roomInputFromLevel(level, level.rooms[0])!
    const res = furnishRoom(a)
    let n = 0
    const out = toFurniture(res, 'plan-1', () => `f${++n}`)
    expect(out.length).toBe(res.items.length)
    expect(new Set(out.map(o => o.id)).size).toBe(out.length)
    const bed = out.find(o => o.params.role === 'bed')!
    const src = res.items.find(i => i.role === 'bed')!
    expect(bed).toMatchObject({ catalogId: src.catalogId, levelId: 'plan-1', roomId: 'A', placedBy: 'ai', shape: 'rect' })
    expect(bed.pose).toEqual({ at: src.at, rotationDeg: src.rotation_deg, elevation: 0 })
    expect(bed.size).toEqual([src.size.w, src.size.d])
    expect(bed.look).toEqual({ color: src.colour, finish: src.finish })
    expect(bed.params).toMatchObject({ source: 'moblera-at-mig', status: 'assumed' })
    const lamp = out.find(o => o.params.role === 'bedside-lamp')!
    const host = out.find(o => o.id === lamp.params.on)!
    expect(host.params.role).toBe('nightstand')
    expect(out.find(o => o.catalogId === 'plafond')!.shape).toBe('round')
    for (const o of out) expect(catalog.has(o.catalogId)).toBe(true)
  })
})

// The model lane's hand-made samples, when this checkout has them (or SAMPLES_DIR points at them).
describe('the sample homes', () => {
  const dirs = [process.env.SAMPLES_DIR, fileURLToPath(new URL('../../../src/samples', import.meta.url))].filter((d): d is string => !!d)
  for (const name of ['lagenhet-3rok', 'enplansvilla', 'exempelhus']) {
    const file = dirs.map(d => `${d}/${name}/project.json`).find(existsSync)
    test.skipIf(!file)(`${name}: every room is furnished without breaking a rule`, () => {
      const project = JSON.parse(readFileSync(file!, 'utf8'))
      let rooms = 0, items = 0
      for (const lvl of project.model.house.levels as ModelLevelLike[]) {
        const inputs = roomInputsFromLevel(lvl)
        const home = furnishHome({ rooms: inputs, seed: 1 })
        home.rooms.forEach((res, i) => {
          expect(verify(inputs[i], res), `${name} ${res.roomId} (${res.roomType})`).toEqual([])
          rooms++
          items += res.items.length
        })
      }
      expect(rooms).toBeGreaterThan(3)
      expect(items).toBeGreaterThan(10)
    }, 120_000)
  }
})
