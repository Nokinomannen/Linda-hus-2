// The studio's places and words (features/studio/places.ts): where a walk starts and what the
// pointer rests on, for the product samples and the gift house.
import { describe, expect, test } from 'vitest'
import * as THREE from 'three'
import { buildBuilding } from '../../../src/engine/buildBuilding'
import { applyVariant, emptyState, inStairwell, obstacles, pointInPolygon, roomAt, wallDir, type Building, type EOpening, type EWall, type Obstacle, type P2 } from '../../../src/engine/building'
import { frameOf } from '../../../src/features/studio/design/bridge'
import { applyFurnish, planFurnish } from '../../../src/features/studio/design/furnish'
import { rayToWalls } from '../../../src/engine/placement'
import { terracePose } from '../../../src/engine/Camera'
import { definite, describeHover, floorInView, roomsInSight, sightOf, viewsOf, walkSpot, walkStarts } from '../../../src/features/studio/places'
import type { Hit } from '../../../src/engine/Walk'
import { SAMPLE_NAMES, houseTest, readSample } from '../model/helpers'

const quiet = { warn: () => undefined }
const NAMES = [...SAMPLE_NAMES, 'exempelhus'] as const
const built = new Map<string, Building>()
const house = (name: string) => {
  let b = built.get(name)
  if (!b) { b = buildBuilding(readSample(name), undefined, quiet); built.set(name, b) }
  return b
}
const hit = (data: Record<string, unknown>, normal?: THREE.Vector3): Hit => ({ data, point: new THREE.Vector3(), distance: 2.34, normal })

describe('describeHover', () => {
  test.each(NAMES)('%s: words and metres, never an id or millimetres', name => {
    const b = house(name)
    const hits = [
      ...b.floors.flatMap(f => f.walls.map(w => hit({ kind: 'wall', id: w.id }))),
      ...b.floors.flatMap(f => f.openings.flatMap(o => [hit({ kind: 'opening', id: o.id }), hit({ kind: 'opening', id: o.id }, new THREE.Vector3(1, 0, 0))])),
      ...b.items.map(i => hit({ kind: 'item', id: i.id })),
      ...b.garden.map(g => hit({ kind: 'garden', id: `${g.id}#0` })),
      hit({ kind: 'floor', floor: b.floors[0].name, room: b.floors[0].rooms[0]?.name }),
      ...['ground', 'roof', 'ceiling', 'stair', 'tree', 'neighbour', 'garden', 'village', 'focus'].map(kind => hit({ kind })),
    ]
    // names from the data (an item called "Avsats 200 mm ...") are theirs; the rest is ours
    const names = [...b.items.map(i => i.name), ...b.garden.map(g => g.name), ...b.floors.flatMap(f => f.rooms.map(r => r.name))].filter(Boolean).sort((x, y) => y.length - x.length)
    for (const h of hits) for (const dims of [true, false]) {
      let text = describeHover(h, b, { dims })
      for (const n of names) text = text.split(n).join('X').split(n.toLowerCase()).join('X')
      expect(text).not.toMatch(/wall_|room_|lvl_|op_|fx_|gard_|\bmm\b|undefined|null/)
      if (!dims) expect(text).not.toMatch(/\d/)
    }
  })

  test('an outer wall in words and metres', () => {
    const b = house('exempelhus')
    const w = b.floors[0].walls.find(x => x.kind === 'yttervägg' && !x.party)!
    expect(describeHover(hit({ kind: 'wall', id: w.id }), b, { dims: true })).toMatch(/^Ytterväggen, \d+,\d\d m lång, \d+ cm tjock/)
    expect(describeHover(hit({ kind: 'wall', id: w.id }), b, { dims: false })).toBe('Ytterväggen')
    expect(describeHover(hit({ kind: 'ceiling' }), b, { dims: false })).toBe('Innertak')
    expect(describeHover(hit({ kind: 'tree' }), b, { dims: false })).toBe('Träd')
    expect(describeHover(hit({ kind: 'focus' }), b, { dims: true })).toBe('')
  })

  test('a door says where it leads', () => {
    const b = house('exempelhus')
    const texts = b.floors[0].openings.filter(o => o.kind === 'dörr' && o.id !== b.entrance?.id).map(o => describeHover(hit({ kind: 'opening', id: o.id }), b, { dims: false }))
    expect(texts.length).toBeGreaterThan(0)
    for (const t of texts) expect(t).toMatch(/^Dörr (till \S|ut$)/)
  })

  test('a door leads away from the eye, whatever face the pointer is on', () => {
    const b = house('exempelhus')
    const f = b.floors[0]
    let checked = 0
    for (const o of f.openings.filter(x => x.kind === 'dörr' && x.wallId)) {
      const w = f.walls.find(x => x.id === o.wallId)!
      const u = wallDir(w), n = [u[1], -u[0]]
      const side = (k: number) => [o.at[0] + n[0] * k, o.at[1] + n[1] * k] as [number, number]
      const a = roomAt(b, side(w.thickness / 2 + 0.4), 0), c = roomAt(b, side(-(w.thickness / 2 + 0.4)), 0)
      if (!a || !c) continue
      // an open leaf faces sideways: its normal says nothing about the side
      const sideways = new THREE.Vector3(u[0], 0, -u[1])
      const from = (k: number) => new THREE.Vector3(side(k)[0], 1.65, -side(k)[1])
      const seen = (k: number) => describeHover({ ...hit({ kind: 'opening', id: o.id }, sideways), from: from(k) }, b, { dims: false })
      expect(seen(1.2), o.id).toBe(`Dörr till ${definite(c.name)}`)
      expect(seen(-1.2), o.id).toBe(`Dörr till ${definite(a.name)}`)
      checked++
    }
    expect(checked).toBeGreaterThan(0)
  })
})

describe('definite', () => {
  test('room names in their definite form', () => {
    expect(definite('Kök')).toBe('köket')
    expect(definite('Hall uppe')).toBe('hallen uppe')
    expect(definite('Sovrum 2')).toBe('sovrum 2')
    expect(definite('Förråd under trappan')).toBe('förrådet under trappan')
    expect(definite('Mammas ateljé')).toBe('Mammas ateljé')
  })
})

describe('the gift build', () => {
  const b = house('exempelhus')
  const obs = obstacles(b, () => true)

  houseTest('the walk starts in the entrance hall, and outside is its own choice', () => {
    const starts = walkStarts(b, obs, { house: true })
    expect(starts[0].key).toBe('plan-0')
    expect(starts.find(s => s.key === 'ute')?.label).toBe('Gå runt ute')
    const hall = b.floors[0].rooms.find(r => r.type === 'hall')!
    expect(pointInPolygon(starts[0].p, hall.polygon!)).toBe(true)
    // without the flag nothing changes
    expect(walkStarts(b, obs).map(s => s.key)[0]).toBe('ute')
  })

  // the look ahead as the task puts it, measured on its own: walls (a window's sill counts) and
  // what stands at eye height of the furniture and the fittings, every 5 cm along the look
  const ahead = (bb: Building, ob: Obstacle[], fi: number, p: P2, heading: number) => {
    const feet = bb.floors[fi].level, h = (heading * Math.PI) / 180, dir: P2 = [Math.sin(h), Math.cos(h)]
    const walls = rayToWalls(bb, fi, p, dir, 20) ?? 20
    for (let t = 0.05; t < walls; t += 0.05) {
      const q: P2 = [p[0] + dir[0] * t, p[1] + dir[1] * t]
      if (ob.some(o => o.y1 > feet + 1.3 && o.y0 < feet + 1.65 && within(o, q, 0))) return t
    }
    return walls
  }
  const within = (o: Obstacle, q: P2, margin: number) => {
    const ca = Math.cos(o.angle), sa = Math.sin(o.angle), dx = q[0] - o.c[0], dy = q[1] - o.c[1]
    return Math.abs(dx * ca + dy * sa) <= o.hx + margin && Math.abs(-dx * sa + dy * ca) <= o.hy + margin
  }
  // the house as it is today, and with a whole-home "Möblera åt mig" suggestion
  const furnished = (() => {
    const project = readSample('exempelhus')
    let n = 0
    const plan = planFurnish({ project, frame: frameOf(project, b), idea: null, scope: { kind: 'home' }, style: 'skandinaviskt-ljust', seed: 0, surfaces: false, newId: () => `ex${n++}` })
    const v = emptyState()
    applyFurnish(v, plan)
    return applyVariant(b, v)
  })()
  const open = (o: EOpening, w: EWall) => o.defaultOpen ?? !(w.kind === 'yttervägg' && (o.kind === 'dörr' || o.kind === 'pardörr' || o.kind === 'skjutdörr'))

  houseTest.each([['today', b], ['furnished', furnished]] as const)('every room starts with about 2 m of free look ahead (%s)', (_, bb) => {
    expect(bb.items.length).toBeGreaterThan(0)
    const ob = obstacles(bb, open)
    const looks: string[] = []
    bb.floors.forEach((f, fi) => {
      for (const r of f.rooms.filter(x => x.polygon && !x.outdoor)) {
        const s = walkSpot(bb, ob, fi, r, { house: true })
        const feet = f.level
        // free to stand: nothing at body height under the walker
        expect(ob.some(o => o.y1 >= feet + 0.3 && o.y0 <= feet + 1.7 && within(o, s.p, 0.2)), r.name).toBe(false)
        // inside the room, or (a cupboard of a square metre) a step outside its door, looking in
        const inRoom = pointInPolygon(s.p, r.polygon!)
        if (!inRoom) {
          expect(r.polygon!.length, r.name).toBeGreaterThan(2)
          const door = f.openings.some(o => o.kind !== 'fönster' && Math.hypot(o.at[0] - s.p[0], o.at[1] - s.p[1]) < 1.6 && roomAt(bb, [o.at[0] + Math.sin((s.heading * Math.PI) / 180) * 0.5, o.at[1] + Math.cos((s.heading * Math.PI) / 180) * 0.5], fi)?.name === r.name)
          expect(door, `${r.name}: outside, but not at its door looking in`).toBe(true)
        }
        const d = ahead(bb, ob, fi, s.p, s.heading)
        looks.push(`${r.name} ${d.toFixed(2)}`)
        expect(d, r.name).toBeGreaterThanOrEqual(1.8)
      }
    })
    expect(looks.length).toBe(bb.floors.reduce((n, f) => n + f.rooms.filter(x => x.polygon && !x.outdoor).length, 0))
  })

  test.each([['today', b], ['furnished', furnished]] as const)('every walk starts with floor to tap in the picture, nothing low under her nose (%s)', (_, bb) => {
    const ob = obstacles(bb, open)
    const seen: string[] = []
    bb.floors.forEach((f, fi) => {
      for (const r of f.rooms.filter(x => x.polygon && !x.outdoor)) {
        const s = walkSpot(bb, ob, fi, r, { house: true })
        if (!pointInPolygon(s.p, r.polygon!)) continue
        const share = floorInView(bb, ob, fi, r.polygon!, s.p, s.heading)
        seen.push(`${r.name} ${share.toFixed(2)}`)
        // a room large enough to walk in shows bare floor 2 to 5 m out (the reviewer's kitchen had 1%; the
        // upper hall, a landing round the stair's opening, has least, about 10%)
        const xs = r.polygon!.map(p => p[0]), ys = r.polygon!.map(p => p[1])
        if (Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) >= 3) expect(share, `${r.name}: ${seen.join(', ')}`).toBeGreaterThanOrEqual(0.08)
      }
    })
    expect(seen.length).toBeGreaterThan(5)
  })

  houseTest('the upper hall is never started in the stairwell, and outside is kept clear of the door', () => {
    const ob = obstacles(b, open)
    const up = b.floors.findIndex((_, i) => b.stairs.some(st => st.to === i))
    const hall = b.floors[up].rooms.find(r => r.type === 'hall')!
    const s = walkSpot(b, ob, up, hall, { house: true })
    expect(inStairwell(b, up, s.p)).toBe(false)
    const ute = walkStarts(b, ob, { house: true }).find(x => x.key === 'ute')!
    // a few steps out on the plot, not at the door
    expect(pointInPolygon(ute.p, b.floors[0].outline)).toBe(false)
    const doors = b.floors[0].openings.filter(o => o.kind === 'dörr' || o.kind === 'pardörr')
    expect(Math.min(...doors.map(o => Math.hypot(ute.p[0] - o.at[0], ute.p[1] - o.at[1])))).toBeGreaterThanOrEqual(3)
  })

  // the walk outside and the terrace view: on the house's side of the hedge, and no tree trunk
  // right in front of the camera
  const hedgeCrossed = (p: P2, q: P2) => (b.site?.hedges ?? []).some(h => h.points.some((a, i) => {
    const c = h.points[i + 1]
    if (!c) return false
    const side = (u: P2, v: P2, w: P2) => (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0])
    return side(p, q, a) * side(p, q, c) < 0 && side(a, c, p) * side(a, c, q) < 0
  }))
  const trunks = b.garden.filter(g => g.height > 2.5 && Math.max(...g.size) > 2).map(g => g.at)

  houseTest('outside, the walk starts on the terrace with no trunk filling the picture', () => {
    const ute = walkStarts(b, obstacles(b, open), { house: true }).find(x => x.key === 'ute')!
    const h = (ute.heading * Math.PI) / 180
    const look: P2 = [Math.sin(h), Math.cos(h)]
    const door = b.floors[0].openings.find(o => o.id === b.entrance?.id) ?? b.floors[0].openings.filter(o => o.kind === 'dörr').sort((x, y) => Math.hypot(ute.p[0] - x.at[0], ute.p[1] - x.at[1]) - Math.hypot(ute.p[0] - y.at[0], ute.p[1] - y.at[1]))[0]
    expect(hedgeCrossed(ute.p, door.at)).toBe(false)
    expect(trunks.length).toBeGreaterThan(0)
    for (const t of trunks) {
      const v: P2 = [t[0] - ute.p[0], t[1] - ute.p[1]]
      const d = Math.hypot(v[0], v[1])
      expect(d).toBeGreaterThan(1.5)
      // nothing within 3 m in the middle half of the picture
      const along = v[0] * look[0] + v[1] * look[1]
      if (along > 0 && d < 3) expect(Math.abs(v[0] * look[1] - v[1] * look[0]) / along).toBeGreaterThan(Math.tan((25 * Math.PI) / 180))
    }
  })

  houseTest('the terrace is seen from its own side of the hedge', () => {
    const pose = terracePose(b)!
    const p: P2 = [pose.pos.x, -pose.pos.z]
    const t: P2 = [pose.target.x, -pose.target.z]
    expect(hedgeCrossed(p, t)).toBe(false)
    expect(pose.pos.y - pose.target.y).toBeLessThan(1.5)
  })

  houseTest('short names for the inside views, and the terrace', () => {
    const views = viewsOf(b, { house: true })
    expect(views.filter(v => v.id.startsWith('plan')).map(v => v.label)).toEqual(['Inne nere', 'Inne uppe'])
    expect(views.find(v => v.id === 'terrass')?.label).toBe('Terrassen')
    expect(viewsOf(b).some(v => v.id === 'terrass')).toBe(false)
  })
})

describe('the room labels she sees while walking (roomsInSight)', () => {
  const b = house('exempelhus')
  const obs = obstacles(b, () => false)
  const names = (fi: number, ids: Set<string>) => b.floors[fi].rooms.filter(r => ids.has(r.id)).map(r => r.name).sort()

  houseTest('her own room, and no room behind a wall', () => {
    for (const [name, hidden] of [['Kök', ['Badrum', 'Förråd under trappan']], ['Sovrum 1', ['Hall uppe', 'Badrum uppe', 'Sovrum 3']], ['Vardagsrum', ['Entréhall', 'Förråd under trappan', 'Badrum']]] as const) {
      const fi = b.floors.findIndex(f => f.rooms.some(r => r.name === name))
      const r = b.floors[fi].rooms.find(x => x.name === name)!
      const at = walkSpot(b, obs, fi, r, { house: true })
      const seen = names(fi, roomsInSight(b, sightOf(b, obs, fi), fi, at.p))
      expect(seen, name).toContain(name)
      for (const h of hidden) expect(seen, `${name}: ${h}`).not.toContain(h)
    }
  })

  houseTest('her own room is labelled wherever she stands in it', () => {
    const fi = 0
    const kok = b.floors[fi].rooms.find(r => r.name === 'Kök')!
    const s = sightOf(b, obs, fi)
    for (const p of kok.polygon!) {
      // a little inside each corner
      const q: P2 = [p[0] + (kok.at[0] - p[0]) * 0.1, p[1] + (kok.at[1] - p[1]) * 0.1]
      if (roomAt(b, q, fi)?.id === kok.id) expect(roomsInSight(b, s, fi, q).has(kok.id)).toBe(true)
    }
  })
})
