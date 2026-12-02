// Facade finish per wall, shutters and roof surfaces: an optional extension of the schema.
// A project that does not use it must build exactly as before; one that does changes only the
// parts it names.
import { describe, expect, test } from 'vitest'
import { validateProject, type HouseProject } from '../../../src/core/model'
import { applyVariant, emptyState, type Building } from '../../../src/engine/building'
import { buildBuilding } from '../../../src/engine/buildBuilding'
import { SAMPLE_NAMES, readSample } from '../model/helpers'

const quiet = { warn: () => {} }
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T

/** The building with every trace of the extension taken out. */
function withoutFinish(b: Building): Building {
  const c = clone(b)
  for (const f of c.floors) {
    for (const w of f.walls) delete w.facade
    for (const o of f.openings) delete o.shutters
  }
  for (const pl of c.platforms) { delete pl.deck; delete pl.slabColor }
  if (c.balcony) { delete (c.balcony as { deck?: unknown }).deck; delete (c.balcony as { slabColor?: unknown }).slabColor }
  delete c.materials.facadeSurface
  delete c.materials.roofSurface
  return c
}

function finished(project: HouseProject): HouseProject {
  const p = clone(project)
  const house = p.model!.house
  const level = house.levels[0]
  const outer = level.walls.filter(w => w.kind === 'exterior')
  outer[0].facade = { color: '#e9c48f', surface: 'render', quoins: { width: 0.45, color: '#c98d55', surface: 'brick' } }
  outer[1].facade = { color: '#8c8f8a', surface: 'render-scored' }
  const win = level.openings.find(o => o.kind === 'window')
  if (win) win.shutters = { style: 'louvred', color: '#3e8f7f' }
  for (const pl of house.exterior.platforms) { pl.deck = { surface: 'tile-floor', color: '#d8c8a8' }; pl.slab = { color: '#ede3cf' } }
  house.exterior.materials.facade = { ...house.exterior.materials.facade, surface: 'render' }
  house.exterior.materials.roof = { ...house.exterior.materials.roof, surface: 'roof-tiles' }
  return p
}

describe('facade finish per wall', () => {
  test.each(SAMPLE_NAMES)('%s: without the new fields nothing of the extension appears', name => {
    const b = buildBuilding(readSample(name), undefined, quiet)
    expect(b.floors.flatMap(f => f.walls).some(w => 'facade' in w)).toBe(false)
    expect(b.floors.flatMap(f => f.openings).some(o => 'shutters' in o)).toBe(false)
    expect('facadeSurface' in b.materials).toBe(false)
    expect('roofSurface' in b.materials).toBe(false)
    expect(b.platforms.some(pl => 'deck' in pl || 'slabColor' in pl)).toBe(false)
    // and the building is the same as the one built from the extended project with the extension taken out
    expect(withoutFinish(buildBuilding(finished(readSample(name)), undefined, quiet))).toEqual(clone(b))
  })

  test('the named parts reach the building', () => {
    const p = finished(readSample('exempelhus'))
    const b = buildBuilding(p, undefined, quiet)
    const walls = b.floors[0].walls.filter(w => w.facade)
    expect(walls).toHaveLength(2)
    expect(walls[0].facade).toEqual({ color: '#e9c48f', surface: 'render', quoins: { width: 0.45, color: '#c98d55', surface: 'brick' } })
    expect(b.floors[0].openings.find(o => o.shutters)?.shutters).toEqual({ style: 'louvred', color: '#3e8f7f' })
    expect(b.materials.facadeSurface).toBe('render')
    expect(b.materials.roofSurface).toBe('roof-tiles')
  })

  test('the validator accepts the extension and rejects a malformed one', () => {
    expect(validateProject(finished(readSample('exempelhus'))).errors).toEqual([])
    const bad = finished(readSample('exempelhus'))
    ;(bad.model!.house.levels[0].walls[0].facade as unknown as { quoins: unknown }).quoins = { color: '#ffffff' }
    expect(validateProject(bad).errors.map(e => e.code)).toContain('malformed')
  })

  test('a facade colour chosen for the whole house reaches every wall, the surfaces stay', () => {
    const b = buildBuilding(finished(readSample('exempelhus')), undefined, quiet)
    const v = { ...emptyState(), materials: { facade: '#ffffff' } }
    const after = applyVariant(b, v)
    const walls = after.floors[0].walls.filter(w => w.facade)
    expect(walls.every(w => w.facade!.color === undefined)).toBe(true)
    expect(walls[0].facade!.surface).toBe('render')
    expect(after.materials.facade).toBe('#ffffff')
  })
})

describe('panels, plinth, open eaves and opening colours', () => {
  function more(project: HouseProject): HouseProject {
    const p = clone(project)
    const house = p.model!.house
    const outer = house.levels[0].walls.filter(w => w.kind === 'exterior')
    outer[0].facade = { color: '#d9b677', surface: 'brick', panels: { width: 0.28, above: 0.6, color: '#efe6d3' }, plinth: { height: 0.55 } }
    const door = house.levels[0].openings.find(o => o.kind === 'door' || o.kind === 'double_door')
    if (door) door.color = '#f3f1eb'
    if (house.roofBodies[0]) house.roofBodies[0].eaves = { style: 'rafters', color: '#7b3e28' }
    return p
  }

  test('they reach the building, with the defaults filled in', () => {
    const p = more(readSample('exempelhus'))
    expect(validateProject(p).errors).toEqual([])
    const b = buildBuilding(p, undefined, quiet)
    const w = b.floors[0].walls.find(x => x.facade?.panels)!
    expect(w.facade).toEqual({ color: '#d9b677', surface: 'brick', panels: { width: 0.28, above: 0.6, color: '#efe6d3' }, plinth: { height: 0.55 } })
    expect(b.floors[0].openings.some(o => o.color === '#f3f1eb')).toBe(true)
    if (b.roofBodies.length) expect(b.roofBodies[0].rafters).toEqual({ color: '#7b3e28', spacing: 0.6 })
  })

  test('the samples have none of them', () => {
    for (const name of SAMPLE_NAMES) {
      const b = buildBuilding(readSample(name), undefined, quiet)
      expect(b.floors.flatMap(f => f.openings).some(o => 'color' in o)).toBe(false)
      expect(b.roofBodies.some(s => 'rafters' in s)).toBe(false)
    }
  })

  test('the validator rejects an eaves style it does not know', () => {
    const p = more(readSample('exempelhus'))
    ;(p.model!.house.roofBodies[0].eaves as unknown as { style: string }).style = 'carved'
    expect(validateProject(p).errors.map(e => e.code)).toContain('malformed')
  })
})
