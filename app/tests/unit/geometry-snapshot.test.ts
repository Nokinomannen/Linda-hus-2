// Regression net for the reference house.
//
// The old engine read one house from hand-made data files. Before it was rebuilt, everything its
// pure building model said about that house was frozen as JSON (testdata/privat/, never shipped).
// The engine now builds the same house from the anonymised sample project
// (src/samples/exempelhus/project.json) through buildBuilding. This test shows that the two agree
// within 0.1 mm, and names every place where they differ on purpose.
//
// It runs only where the private snapshot is present. The frozen files are never regenerated:
// they are what the old engine produced.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { buildBuilding } from '../../src/engine/buildBuilding'
import { ceilingAt, obstacles, pointInPolygon, roomAt, surfaceHeight, wallPieces, type Building, type Obstacle } from '../../src/engine/building'
import { REPO, readSample } from './model/helpers'

const SNAP = join(REPO, 'testdata/privat/referenshus/snapshots')
const have = existsSync(join(SNAP, 'geometry.json'))
const EPS = 1e-4

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any

/** Deep equality with numbers compared to within EPS. */
function near(a: unknown, b: unknown): boolean {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= EPS
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => near(x, b[i]))
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a).filter(k => (a as Any)[k] !== undefined), kb = Object.keys(b).filter(k => (b as Any)[k] !== undefined)
    return ka.length === kb.length && ka.every(k => near((a as Any)[k], (b as Any)[k]))
  }
  return a === b
}
const pick = (o: Any, keys: string[]) => Object.fromEntries(keys.filter(k => o?.[k] !== undefined).map(k => [k, o[k]]))
const brief = (v: unknown) => JSON.stringify(v)?.slice(0, 160)

describe.skipIf(!have)('the example house from the sample project against the old engine', () => {
  const old = have ? JSON.parse(readFileSync(join(SNAP, 'geometry.json'), 'utf8')) : null
  const warnings: string[] = []
  const b: Building = buildBuilding(readSample('exempelhus'), undefined, { warn: m => warnings.push(m) })
  const ob = old?.building

  test('it is drawn by the old roof renderer, and nothing in the data had to be skipped', () => {
    expect(b.roofKind).toBe('legacy')
    expect(warnings).toEqual([])
  })

  test('outline, heights, roof, dormer, stair, balcony, chimney and plot are the same', () => {
    const diffs: string[] = []
    const cmp = (label: string, a: unknown, c: unknown) => { if (!near(a, c)) diffs.push(`${label}: old ${brief(a)} new ${brief(c)}`) }
    cmp('footprint', ob.footprint, b.footprint)
    cmp('bbox', ob.bbox, b.bbox)
    cmp('levels', ob.levels, b.levels)
    cmp('roof', ob.roof, b.roof)
    cmp('dormers', ob.dormers, b.dormers)
    cmp('plot', ob.plot, b.plot)
    cmp('north', ob.northDeg, b.northDeg)
    expect(b.stairs).toHaveLength(1)
    cmp('stairwell', ob.stairwell, b.stairs[0].well)
    cmp('stair steps', ob.stair, b.stairs[0].steps)
    cmp('stair post', ob.stairPost, b.stairs[0].post)
    cmp('railings', ob.railings, b.stairs[0].railings)
    cmp('balcony', ob.balcony, pick(b.balcony, ['polygon', 'floorLevel', 'railingHeight', 'railingEdges']))
    expect(b.chimneys).toHaveLength(1)
    cmp('chimney', pick(ob.chimney, ['at', 'size', 'bottom', 'top']), pick(b.chimneys[0], ['at', 'size', 'bottom', 'top']))
    cmp('entrance', ob.entrance, b.entrance)
    // intended: the colours of outer doors, flashing and railings are now part of the building
    // (the old renderer read them from a data file of its own)
    cmp('materials', ob.materials, pick(b.materials, Object.keys(ob.materials)))
    expect(Object.keys(b.materials).sort()).toEqual([...Object.keys(ob.materials), 'door', 'flashing', 'railing'].sort())
    expect(diffs).toEqual([])
  })

  test('walls, openings, rooms and columns are the same, floor by floor', () => {
    const diffs: string[] = []
    const cmp = (label: string, a: unknown, c: unknown) => { if (!near(a, c)) diffs.push(`${label}: old ${brief(a)} new ${brief(c)}`) }
    expect(b.floors.map(f => [f.name, f.level])).toEqual(ob.floors.map((f: Any) => [f.name, f.level]))
    ob.floors.forEach((of: Any, fi: number) => {
      const f = b.floors[fi]
      const top = b.floors[fi + 1]?.level ?? b.levels.ridge
      for (const w of of.walls) {
        const n = f.walls.find(x => x.id === w.id)
        if (!n) { diffs.push(`wall ${w.id} is missing`); continue }
        const pieces = old.wallPieces[fi].walls.find((x: Any) => x.id === w.id).pieces
        const now = wallPieces(n, f.openings, f.level, top)
        if (w.id === 'Ew7') {
          // intended: its east end stopped 49.5 mm short of the face of the wall it meets; the join
          // pass (core/geometry/joins.ts) closes the gap. Everything else about it is unchanged.
          cmp('Ew7', { ...w, b: [10.1895, w.b[1]] }, n)
          cmp('Ew7 pieces', pieces, now.slice(0, pieces.length))
          expect(now).toHaveLength(pieces.length + 1)
        } else if (w.id === 'skafferi-front') {
          // intended: the project stores the wall as drawn; the old loader turned it round to get the
          // door's hinge at its start. The opening's swing now says where the hinge is.
          cmp('skafferi-front', { ...w, a: w.b, b: w.a }, n)
          cmp('skafferi-front pieces', pieces.map((p: Any) => ({ ...p, a: p.b, b: p.a })), now)
          expect(f.openings.find(o => o.id === 'skafferi-dorr')?.swing).toEqual({ hinge: 'b', side: 'right' })
        } else if (w.kind === 'fotvägg') {
          // intended: knee walls carry their height (0.9 m). The old model made them full height
          // and let the roof cut them, which gives the same picture.
          cmp(`knee wall ${w.id}`, { ...w, height: 0.9 }, n)
          cmp(`knee wall ${w.id} pieces`, pieces.map((p: Any) => ({ ...p, y1: f.level + 0.9 })), now)
        } else {
          cmp(`wall ${w.id}`, w, n)
          cmp(`pieces of ${w.id}`, pieces, now)
        }
      }
      // intended: the wardrobe's sliding doors upstairs stand between two wall ends with no wall in
      // the line. The old engine could not draw them; the project gives them a wall of their own.
      expect(f.walls.filter(x => !of.walls.some((w: Any) => w.id === x.id)).map(x => x.id)).toEqual(fi === 1 ? ['Oo14-vagg'] : [])

      for (const o of of.openings) {
        const n = f.openings.find(x => x.id === o.id)
        const keys = ['id', 'floor', 'wallId', 'kind', 'at', 'width', 'sill', 'head', 'optional', 'addition', 'defaultOpen', 'look']
        if (o.kind === 'takfönster') {
          // intended: roof windows are skylights, not openings without a wall
          cmp(`roof window ${o.id}`, pick(o, ['id', 'floor', 'at', 'width']), pick(b.skylights.find(s => s.id === o.id), ['id', 'floor', 'at', 'width']))
          expect(n).toBeUndefined()
        } else if (o.id === 'Eo16') {
          // intended: a printed passage where no wall stands is a divider in the project and draws nothing
          expect(n).toBeUndefined()
        } else if (o.id === 'Oo14') {
          cmp('Oo14', { ...pick(o, keys), wallId: 'Oo14-vagg' }, pick(n, keys))
        } else cmp(`opening ${o.id}`, pick(o, keys), pick(n, keys))
      }
      expect(f.openings.filter(x => !of.openings.some((o: Any) => o.id === x.id))).toEqual([])

      expect(f.rooms.map(r => r.name)).toEqual(of.rooms.map((r: Any) => r.name))
      for (const r of of.rooms) {
        const n = f.rooms.find(x => x.name === r.name)!
        cmp(`room ${r.name}`, pick(r, ['floor', 'name', 'at', 'polygon', 'area', 'dims', 'addition']), pick(n, ['floor', 'name', 'at', 'polygon', 'area', 'dims', 'addition']))
        cmp(`ceiling of ${r.name}`, r.ceiling && pick(r.ceiling, ['vertices', 'triangles']), n.ceiling && pick(n.ceiling, ['vertices', 'triangles']))
      }
      cmp(`columns of floor ${fi}`, of.columns.map((c: Any) => [c.at, c.size]), f.columns.map(c => [c.at, c.size]))
    })
    expect(diffs).toEqual([])
  })

  test('fittings and furniture are the same', () => {
    const diffs: string[] = []
    const keys = ['id', 'floor', 'type', 'name', 'at', 'size', 'rotation_deg', 'height', 'elevation', 'furniture', 'shelves', 'shelf_spans', 'board_thickness', 'light', 'addition']
    expect(b.items.map(i => i.id).sort()).toEqual(ob.items.map((i: Any) => i.id).sort())
    for (const it of ob.items) {
      const n = b.items.find(x => x.id === it.id)!
      if (!near(pick(it, keys), pick(n, keys))) diffs.push(`item ${it.id}: old ${brief(pick(it, keys))} new ${brief(pick(n, keys))}`)
      // round items: the source says 'rund ...' in words
      expect(!!n.shape, it.id).toBe(typeof it.shape === 'string' && it.shape.startsWith('rund'))
    }
    expect(diffs).toEqual([])
    // intended: the room an item stands in is found from where it stands. The source named rooms
    // in its own words ('Vardagsrum + Matplats'), which 18 items had differently from the plan.
    expect(b.items.filter(n => n.room !== ob.items.find((i: Any) => i.id === n.id).room)).toHaveLength(18)
  })

  test('what a walker bumps into is the same, plus what the old model lacked', () => {
    const key = (o: Obstacle) => [o.c[0], o.c[1], o.hx, o.hy, ((o.angle % Math.PI) + Math.PI + 1e-9) % Math.PI, o.y0, o.y1, o.exit?.[0] ?? 9, o.exit?.[1] ?? 9, o.wall ? 1 : 0]
    for (const [name, isOpen] of [['doorsClosed', () => false], ['doorsOpen', () => true]] as const) {
      const was: Obstacle[] = old.obstacles[name]
      const now = obstacles(b, isOpen)
      const left = [...now]
      const gone: Obstacle[] = []
      for (const o of was) {
        const k = key(o)
        const i = left.findIndex(n => key(n).every((v, j) => Math.abs(v - k[j]) <= EPS))
        if (i >= 0) left.splice(i, 1)
        else gone.push(o)
      }
      // intended, gone: the three knee walls (now 0.9 m high instead of to the ceiling) and the
      // column under the balcony (now from the ground to the balcony's underside)
      expect(gone, name).toHaveLength(4)
      expect(gone.filter(o => Math.abs(o.y1 - 5.4) < EPS && o.hy < 0.05)).toHaveLength(3)
      // intended, new: those four again, the piece that closes the gap at Ew7, the balcony's two
      // railings, and with doors closed the wardrobe doors
      const railings = left.filter(o => Math.abs(o.y0 - 3) < EPS && Math.abs(o.y1 - 4.1) < EPS)
      expect(railings, name).toHaveLength(2)
      expect(left, name).toHaveLength(4 + 1 + 2 + (name === 'doorsClosed' ? 1 : 0))
    }
  })

  test('floor heights, rooms and ceilings on a half-metre grid are the same', () => {
    const balcony = b.balcony!.polygon
    old.grid.floors.forEach((gf: Any, fi: number) => {
      const diffs: string[] = []
      let i = 0, onBalcony = 0
      for (let y = b.bbox.minY - 1; y <= b.bbox.maxY + 1 + 1e-9; y += 0.5) {
        for (let x = b.bbox.minX - 1; x <= b.bbox.maxX + 1 + 1e-9; x += 0.5) {
          const [surface, room, ceiling] = gf.samples[i++]
          const now = [surfaceHeight(b, [x, y], b.floors[fi].level + 0.1), roomAt(b, [x, y], fi)?.name ?? null, ceilingAt(b, fi, [x, y])]
          // intended: a point on the balcony is in the room 'Balkong'. The old model answered "no room"
          // for everything outside the footprint, also where a room is drawn there.
          if (fi === 1 && room === null && now[1] === 'Balkong' && pointInPolygon([x, y], balcony)) { onBalcony++; now[1] = null }
          if (!near([surface, room, ceiling], now)) diffs.push(`(${x.toFixed(2)}, ${y.toFixed(2)}): old ${brief([surface, room, ceiling])} new ${brief(now)}`)
        }
      }
      expect(i).toBe(gf.samples.length)
      expect(diffs, gf.floor).toEqual([])
      expect(onBalcony).toBe(fi === 1 ? 40 : 0)
    })
  })

  test('ceiling and facade lamps are where they were', async () => {
    // House.tsx is a React and three.js module; it imports fine in node, and the two lamp helpers are pure
    const { ceilingLamps, facadeLamps } = await import('../../src/engine/House')
    const lamps = JSON.parse(readFileSync(join(SNAP, 'lamps.json'), 'utf8'))
    expect(near(lamps.ceiling, ceilingLamps(b))).toBe(true)
    expect(near(lamps.facade, facadeLamps(b))).toBe(true)
  })
})
