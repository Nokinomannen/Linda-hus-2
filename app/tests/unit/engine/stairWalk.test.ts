// Walking the stair: a walker can go up and down the U stair with the walk's own
// collision and floor heights, because the walls of the cupboard drawn under the turn stop at the
// stair's underside (fitWallsUnderStairs) instead of standing up through the winders. The example
// house's stair, whose walls under it already have sloping tops in the data, is left as it was.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { activeIdea, buildBuilding } from '../../../src/engine/buildBuilding'
import { collide, obstacles, surfaceHeight, type Building, type P2 } from '../../../src/engine/building'
import { isOpenByDefault } from '../../../src/engine/House'
import { gardenObstacles } from '../../../src/engine/garden'
import type { HouseProject } from '../../../src/core/model'
import { APP, houseTest, readSample } from '../model/helpers'

const gift = () => JSON.parse(readFileSync(join(APP, 'src/samples/exempelhus/project.json'), 'utf8')) as HouseProject

/** The walking line: the middle of the straight steps, 0.6 m from the point the winders turn round. */
function walkingLine(b: Building): P2[] {
  const st = b.stairs[0]
  const mid = (poly: P2[]): P2 => [poly.reduce((s, q) => s + q[0], 0) / poly.length, poly.reduce((s, q) => s + q[1], 0) / poly.length]
  // the winders are the triangles and quadrilaterals that share one corner
  const counts = new Map<string, number>()
  for (const s of st.steps) for (const q of s.polygon) counts.set(q.join(), (counts.get(q.join()) ?? 0) + 1)
  const [pivotKey] = [...counts.entries()].sort((a, c) => c[1] - a[1])[0]
  const pivot = pivotKey.split(',').map(Number) as unknown as P2
  const pts = st.steps.map(s => {
    const c = mid(s.polygon)
    if (!s.polygon.some(q => q.join() === pivotKey)) return c
    const d = Math.hypot(c[0] - pivot[0], c[1] - pivot[1])
    return [pivot[0] + ((c[0] - pivot[0]) / d) * 0.6, pivot[1] + ((c[1] - pivot[1]) / d) * 0.6] as P2
  })
  const away = (p: P2, q: P2): P2 => { const d = Math.hypot(p[0] - q[0], p[1] - q[1]); return [p[0] + ((p[0] - q[0]) / d) * 0.8, p[1] + ((p[1] - q[1]) / d) * 0.8] }
  return [away(pts[0], pts[1]), ...pts, away(pts[pts.length - 1], pts[pts.length - 2])]
}

/**
 * Walk the path as Walk.tsx does (1.6 m/s, 0.22 m radius, steps up at 2.2 m/s), point by point;
 * `missed` counts the points the walker could not reach.
 */
function walk(b: Building, path: P2[], feet0: number) {
  const obs = [...obstacles(b, isOpenByDefault), ...gardenObstacles(b)]
  let pos = path[0], feet = feet0, vy = 0, missed = 0
  const dt = 0.05
  for (const tgt of path.slice(1)) {
    for (let i = 0; i < 200; i++) {
      const dx = tgt[0] - pos[0], dy = tgt[1] - pos[1], d = Math.hypot(dx, dy)
      if (d < 0.05) break
      const sp = Math.min(1.6 * dt, d)
      pos = collide([pos[0] + (dx / d) * sp, pos[1] + (dy / d) * sp], 0.22, feet, obs)
      const h = surfaceHeight(b, pos, feet)
      if (h > feet) { feet = Math.min(h, feet + dt * 2.2); vy = 0 } else if (h < feet) { vy -= 9.8 * dt; feet = Math.max(h, feet + vy * dt) } else vy = 0
    }
    if (Math.hypot(tgt[0] - pos[0], tgt[1] - pos[1]) >= 0.05) missed++
  }
  return { pos, feet, missed }
}

describe('walking the stair', () => {
  test('the U stair can be walked up and down, as the house is today', () => {
    const p = gift()
    const b = buildBuilding(p, activeIdea(p), { warn: () => {} })
    const st = b.stairs[0]
    const lo = b.floors[st.from].level, hi = b.floors[st.to].level
    const line = walkingLine(b)
    const up = walk(b, line, lo)
    expect(up.missed).toBe(0)
    expect(Math.hypot(up.pos[0] - line[line.length - 1][0], up.pos[1] - line[line.length - 1][1])).toBeLessThan(0.1)
    expect(up.feet).toBeCloseTo(hi, 3)
    const back = [...line].reverse()
    const down = walk(b, back, hi)
    expect(down.missed).toBe(0)
    expect(Math.hypot(down.pos[0] - line[0][0], down.pos[1] - line[0][1])).toBeLessThan(0.1)
    expect(down.feet).toBeCloseTo(lo, 3)
  })

  houseTest('the cupboard walls under the turn stop under the steps, and so does its door', () => {
    const p = gift()
    const b = buildBuilding(p, null, { warn: () => {} })
    const st = b.stairs[0]
    const f = b.floors[st.from]
    const fitted = f.walls.filter(w => w.topProfile)
    expect(fitted.map(w => w.id).sort()).toEqual(['wall_pt_storage', 'wall_pt_storage_side'])
    // never higher than the highest step underside over them (the top step's, 0.3 m under its nosing)
    const highest = Math.max(...st.steps.map(s => s.top)) - 0.3
    for (const w of fitted) for (const [, h] of w.topProfile!) expect(h).toBeLessThanOrEqual(highest + 1e-9)
    const door = f.openings.find(o => o.wallId === 'wall_pt_storage')!
    expect(door.head).toBeLessThan(1.8)
    expect(door.head).toBeGreaterThan(1.2)
    // the walls beside the stair keep their full height
    expect(f.walls.find(w => w.id === 'wall_pt_left_stair')?.topProfile).toBeUndefined()
    expect(f.walls.find(w => w.id === 'wall_pt_hall_bath')?.topProfile).toBeUndefined()
  })

  test('the example house: no wall gets a new top under its stair', () => {
    const p = readSample('exempelhus')
    const b = buildBuilding(p, null, { warn: () => {} })
    const st = b.stairs[0]
    const withTop = b.floors[st.from].walls.filter(w => w.topProfile).map(w => w.id)
    const inData = p.model!.house.levels.flatMap(l => l.walls).filter(w => w.topProfile).map(w => w.id)
    expect(withTop.sort()).toEqual(inData.sort())
  })
})
