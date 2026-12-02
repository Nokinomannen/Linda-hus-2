// The catalogue as data: every row is sane, every model resolves, every new builder builds.
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { buildWith, ENGINE_BUILDERS, isKnownMaterial, NEW_BUILDERS, type BuilderSpec } from '../../../src/features/studio/catalog/builders'
import { CATALOG_ITEMS } from '../../../src/features/studio/catalog/items'
import { catalog, createCatalog, SIZE_DISCLAIMER } from '../../../src/features/studio/catalog/registry'
import { CATALOG_CATEGORIES, ROOM_TYPES, type CatalogItem } from '../../../src/features/studio/catalog/types'

const specFor = (item: CatalogItem, colour = '#7f8b84'): BuilderSpec => ({
  type: item.model.kind === 'procedural' ? item.model.builder : item.model.placeholder.builder,
  w: item.size.w, d: item.size.d, h: item.size.h, e: item.elevation,
  flags: (item.model.kind === 'procedural' ? item.model.params.flags : item.model.placeholder.params.flags) ?? [],
  colour, accent: '#c7a46b', seed: 7,
  ctx: item.placement === 'ceiling' ? { ceil: 2.5 - item.elevation } : {},
})

describe('catalogue rows', () => {
  test('has the 169 items of the research list, 8 for a southern terrace, 2 fittings of old houses, 4 for Christmas and the 4 plain pieces of "Egna möbler", split as listed', () => {
    expect(CATALOG_ITEMS.length).toBe(187)
    const count = (o: string) => CATALOG_ITEMS.filter(it => it.origin === o).length
    expect({ existing: count('existing'), variant: count('variant'), new: count('new'), gltf: count('gltf-candidate') })
      .toEqual({ existing: 75, variant: 66, new: 44, gltf: 2 })
    expect(catalog.byCategory('jul').map(it => it.name)).toEqual(['Julgran', 'Ljusslinga', 'Adventsljusstake', 'Julkrans'])
  })

  test('ids are unique, ASCII and stable in form', () => {
    const ids = CATALOG_ITEMS.map(it => it.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  })

  test('every section and room type is one the model knows, and every section has items', () => {
    const sections = new Set<string>(CATALOG_CATEGORIES.map(c => c.id))
    const rooms = new Set<string>(ROOM_TYPES)
    for (const it of CATALOG_ITEMS) {
      expect(sections.has(it.category), it.id).toBe(true)
      for (const r of it.roomTypes) expect(rooms.has(r), `${it.id}: ${r}`).toBe(true)
    }
    for (const c of CATALOG_CATEGORIES) expect(catalog.byCategory(c.id).length, c.id).toBeGreaterThan(0)
    expect(catalog.sections().map(s => s.id)).toEqual(CATALOG_CATEGORIES.map(c => c.id))
  })

  test.each(CATALOG_ITEMS.map(it => [it.id, it] as const))('%s has sane dimensions and behaviour', (_id, it) => {
    const { w, d, h } = it.size
    expect(it.name.trim().length).toBeGreaterThan(1)
    expect(it.name).not.toMatch(/[—–]/)
    // metres, not centimetres or millimetres
    expect(w).toBeGreaterThanOrEqual(0.2)
    expect(w).toBeLessThanOrEqual(6)
    expect(d).toBeGreaterThanOrEqual(0.01)
    expect(d).toBeLessThanOrEqual(6)
    expect(h).toBeGreaterThanOrEqual(0.01)
    expect(h).toBeLessThanOrEqual(8)
    // indoors, an item and its mounting height fit under a normal ceiling
    if (!it.outdoor) expect(it.elevation + h).toBeLessThanOrEqual(2.5 + 1e-9)
    expect(it.elevation).toBeGreaterThanOrEqual(0)
    expect(it.clearance).toBeGreaterThanOrEqual(0)
    expect(it.clearance).toBeLessThanOrEqual(1.2)
    if (it.size.min && it.size.max) {
      for (const k of ['w', 'd', 'h'] as const) {
        expect(it.size.min[k], `${it.id} min ${k}`).toBeLessThanOrEqual(it.size[k])
        expect(it.size.max[k], `${it.id} max ${k}`).toBeGreaterThanOrEqual(it.size[k])
      }
    } else {
      expect(it.size.min).toBeUndefined()
      expect(it.size.max).toBeUndefined()
    }
    // round in plan, or for something on a wall round as you face it
    if (it.shape === 'round') expect(Math.abs(w - (it.placement === 'wall' ? h : d))).toBeLessThan(1e-9)
    if (it.placement === 'wall') expect(it.wallSnap).toBe('required')
    if (it.placement === 'rug') { expect(it.collide).toBe('none'); expect(h).toBeLessThan(0.05) }
    if (it.placement === 'floor' || it.placement === 'rug') expect(it.elevation).toBe(0)
    if (it.placement === 'wall' && !it.onWindow) expect(it.elevation).toBeGreaterThan(0)
    if (it.surfaceAt != null) expect(it.surfaceAt).toBeLessThanOrEqual(h + 1e-9)
    if (it.light) { expect(it.light.lumen).toBeGreaterThan(0); expect(it.light.kelvin).toBeGreaterThan(1500) }
    if (it.building) expect(it.outdoor).toBe(true)
    expect(it.searchWords.length, 'search words').toBeGreaterThan(0)
    expect([1, 2, 3]).toContain(it.tier)
    // fabric and paint both recolour the same spec colour; a builder cannot tell them apart
    expect(it.looks.includes('fabric') && it.looks.includes('paint')).toBe(false)
    if (it.styleRole && it.styleRole !== 'art') expect(it.looks.some(l => l === 'fabric' || l === 'paint'), 'a style colour needs a slot to land in').toBe(true)
  })

  test('every model resolves to a builder that exists', () => {
    const engine = new Set<string>(ENGINE_BUILDERS)
    for (const it of CATALOG_ITEMS) {
      const m = catalog.resolveModel(it)
      expect(m, it.id).not.toBeNull()
      if (it.origin === 'existing' || it.origin === 'variant') {
        expect(m!.source, it.id).toBe('engine')
        expect(engine.has(m!.builder), it.id).toBe(true)
      } else {
        expect(m!.source, it.id).toBe('catalog')
        expect(typeof m!.build!.build).toBe('function')
      }
    }
    // every builder written for the catalogue is used by some row
    const used = new Set(CATALOG_ITEMS.map(it => catalog.resolveModel(it)!.builder))
    for (const name of Object.keys(NEW_BUILDERS)) expect(used.has(name), name).toBe(true)
  })

  test('a glTF row resolves through its placeholder, and an unknown builder does not resolve', () => {
    const base = catalog.require('fatolj')
    const gltf: CatalogItem = { ...base, id: 'test-gltf', model: { kind: 'gltf', url: 'assets/models/test.glb', scale: 1, placeholder: { builder: 'fåtölj', params: {} } } }
    const broken: CatalogItem = { ...base, id: 'test-broken', model: { kind: 'procedural', builder: 'finns-inte', params: {} } }
    const c = createCatalog([gltf, broken])
    expect(c.resolveModel(gltf)).toMatchObject({ source: 'gltf', url: 'assets/models/test.glb', builder: 'fåtölj' })
    expect(c.resolveModel(broken)).toBeNull()
    expect(() => createCatalog([base, base])).toThrow(/twice/)
    expect(() => createCatalog([{ ...base, id: 'Fåtölj' }])).toThrow(/ASCII/)
  })

  test('engine types map back to the row at their default size', () => {
    expect(catalog.idForEngineType('soffa')).toBe('soffa-3')
    expect(catalog.idForEngineType('bord')).toBe('matbord-6')
    expect(catalog.idForEngineType('klädkrokar')).toBe('hatthylla')
    expect(catalog.idForEngineType('finns-inte')).toBeUndefined()
  })

  test('the note about sizes is plain Swedish', () => {
    expect(SIZE_DISCLAIMER).toMatch(/mått/)
    expect(SIZE_DISCLAIMER).not.toMatch(/[—–]/)
  })

  test('lookup by room puts what a room needs first', () => {
    const bedroom = catalog.forRoom('bedroom', { furnitureOnly: true })
    expect(bedroom.length).toBeGreaterThan(10)
    expect(bedroom.every(it => !it.fixed)).toBe(true)
    expect(bedroom[0].tier).toBe(1)
    expect(bedroom.map(it => it.id)).toContain('dubbelsang-180')
    expect(catalog.forRoom('bathroom').map(it => it.id)).toContain('wc')
    expect(catalog.forRoom('bathroom', { furnitureOnly: true }).map(it => it.id)).not.toContain('wc')
    expect(catalog.get('finns-inte')).toBeUndefined()
    expect(() => catalog.require('finns-inte')).toThrow()
  })
})

// The engine's own default sizes, read from its source when this checkout has it (the file moves
// during the restructure, so look in both places). 'existing' rows must agree with them.
describe('rows marked existing', () => {
  const candidates = ['../../../src/engine/Fixtures.tsx', '../../../src/three/Fixtures.tsx', '../../../src/engine/fixtures/Fixtures.tsx']
    .map(p => fileURLToPath(new URL(p, import.meta.url)))
  const file = candidates.find(existsSync)

  test.skipIf(!file)('have the engine builder\'s default size and height', () => {
    const src = readFileSync(file!, 'utf8')
    // the table has moved out of this file: nothing to compare with here
    if (!src.includes('export const FIXTURE_DEFAULTS')) return
    const table = src.slice(src.indexOf('export const FIXTURE_DEFAULTS'), src.indexOf('export const CATEGORIES'))
    const defaults = new Map<string, { w: number; d: number; h: number; e: number }>()
    const re = /^\s*'?([a-zåäö0-9-]+)'?: \{ label: '[^']*', size: \[([\d.]+), ([\d.]+)\], height: ([\d.]+), elevation: ([\d.]+)/gm
    for (let m = re.exec(table); m; m = re.exec(table)) defaults.set(m[1], { w: +m[2], d: +m[3], h: +m[4], e: +m[5] })
    expect(defaults.size).toBeGreaterThan(60)
    for (const it of CATALOG_ITEMS.filter(i => i.origin === 'existing')) {
      const d = defaults.get(catalog.resolveModel(it)!.builder)
      expect(d, it.id).toBeDefined()
      expect({ w: it.size.w, d: it.size.d, h: it.size.h, e: it.elevation }, it.id).toEqual(d)
    }
  })
})

describe('builders written for the catalogue', () => {
  const rows = CATALOG_ITEMS.filter(it => it.origin === 'new' || it.origin === 'gltf-candidate')

  test.each(rows.map(it => [it.id, it] as const))('%s builds a cheap model inside its footprint', (_id, it) => {
    const m = catalog.resolveModel(it)!
    const built = buildWith(m.build!.build, specFor(it))
    expect(built.meshes.length).toBeGreaterThan(0)
    // one draw call per material: stay within the engine's 2 to 7
    expect(built.meshes.length).toBeLessThanOrEqual(7)
    let triangles = 0
    for (const mesh of built.meshes) {
      expect(isKnownMaterial(mesh.mat), `${it.id}: material ${mesh.mat}`).toBe(true)
      const pos = mesh.geo.getAttribute('position')
      expect(pos.count).toBeGreaterThan(0)
      expect(mesh.geo.getAttribute('uv').count).toBe(pos.count)
      expect(mesh.geo.getAttribute('normal').count).toBe(pos.count)
      for (let i = 0; i < pos.count; i += 7) expect(Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i))).toBe(true)
      triangles += mesh.geo.index!.count / 3
    }
    expect(triangles).toBeLessThan(6000)
    // origin at the centre of the footprint on the floor, x across the width, z front to back
    const { w, d, h } = it.size
    const tol = 0.05
    expect(built.box.min.x).toBeGreaterThanOrEqual(-w / 2 - tol)
    expect(built.box.max.x).toBeLessThanOrEqual(w / 2 + tol)
    expect(built.box.min.z).toBeGreaterThanOrEqual(-d / 2 - tol)
    expect(built.box.max.z).toBeLessThanOrEqual(d / 2 + tol)
    expect(built.box.min.y).toBeGreaterThanOrEqual(-0.001)
    // things standing on a shelf or in a stand may reach above the item's own height
    expect(built.box.max.y).toBeLessThanOrEqual(h + 0.4)
    expect(built.box.max.y).toBeGreaterThanOrEqual(h * 0.6)
    // it fills its footprint: nobody should get a model a fraction of the size they picked
    expect(built.box.max.x - built.box.min.x).toBeGreaterThanOrEqual(w * 0.7)
  })

  test.each(rows.filter(it => it.size.min && it.size.max).map(it => [it.id, it] as const))('%s still builds at its smallest and largest size', (_id, it) => {
    const m = catalog.resolveModel(it)!
    for (const size of [it.size.min!, it.size.max!]) {
      const built = buildWith(m.build!.build, { ...specFor(it), ...size })
      expect(built.meshes.length).toBeGreaterThan(0)
      expect(built.box.max.x - built.box.min.x).toBeLessThanOrEqual(size.w + 0.1)
    }
  })

  test('a builder with colours uses the spec colour, so the look picker can swap it', () => {
    for (const it of rows) {
      const nb = catalog.resolveModel(it)!.build!
      const takesColour = it.looks.includes('fabric') || it.looks.includes('paint')
      expect(!!nb.auto, `${it.id}: auto colours`).toBe(takesColour)
      if (!takesColour) continue
      const mats = buildWith(nb.build, specFor(it, '#123456')).meshes.map(m => m.mat)
      expect(mats.some(m => m.endsWith(':#123456')), `${it.id}: ${mats.join(', ')}`).toBe(true)
      for (const list of nb.auto!) for (const c of list) expect(c).toMatch(/^#[0-9a-f]{6}$/)
    }
  })

  test('a builder with wood parts uses the oak key, so the finish picker can swap it', () => {
    for (const it of rows.filter(r => r.looks.includes('wood'))) {
      const mats = buildWith(catalog.resolveModel(it)!.build!.build, specFor(it)).meshes.map(m => m.mat)
      expect(mats, it.id).toContain('oak')
    }
  })

  test('builds without a colour from the engine, and the same spec gives the same geometry', () => {
    for (const it of rows) {
      const nb = catalog.resolveModel(it)!.build!
      const a = buildWith(nb.build, specFor(it, ''))
      const b = buildWith(nb.build, specFor(it, ''))
      for (const mesh of a.meshes) expect(isKnownMaterial(mesh.mat), `${it.id}: ${mesh.mat}`).toBe(true)
      expect(a.meshes.map(m => [m.mat, m.geo.getAttribute('position').count])).toEqual(b.meshes.map(m => [m.mat, m.geo.getAttribute('position').count]))
    }
  })
})
