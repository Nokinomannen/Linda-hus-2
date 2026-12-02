// "Byt ut": the pieces offered for a swap, and the swap itself, which keeps the place, the turn,
// the wall the back stands against and the colours, and is one step to undo.
import { beforeEach, describe, expect, test } from 'vitest'
import { applyVariant, emptyState, obstacles, type Building, type FixtureItem } from '../../../src/engine/building'
import { buildBuilding, engineTypeOf } from '../../../src/engine/buildBuilding'
import { axes, overlapWhat } from '../../../src/engine/placement'
import { activeVariant, edit, openVariants, undo } from '../../../src/engine/store'
import { placeNewItem } from '../../../src/features/studio/catalog/placeNew'
import { catalog } from '../../../src/features/studio/catalog/registry'
import { applySwap, entryOf, swapCandidates } from '../../../src/features/studio/catalog/swap'
import type { P2 } from '../../../src/features/studio/catalog/types'
import { houseTest, readSample } from '../model/helpers'

const base = buildBuilding(readSample('exempelhus'), undefined, { warn: () => {} })
const living = base.floors[0].rooms.find(r => r.name === 'Vardagsrum')!

function piece(id: string, over: Partial<FixtureItem> = {}): FixtureItem {
  const row = catalog.require(id)
  return {
    id: 'furn_test', floor: base.floors[0].name, type: engineTypeOf(id), catalogId: id, name: row.name, room: living.name, at: living.at, size: [row.size.w, row.size.d],
    rotation_deg: 0, height: row.size.h, elevation: row.elevation, furniture: true, status: 'assumption', added: true, placedBy: 'user', ...over,
  }
}

/** The distance from the item's back edge to the line of the room edge it stood on. */
const backLine = (it: FixtureItem, a: P2, n: P2) => {
  const { front } = axes(it.rotation_deg)
  const back: P2 = [it.at[0] - front[0] * it.size[1] / 2, it.at[1] - front[1] * it.size[1] / 2]
  return (back[0] - a[0]) * n[0] + (back[1] - a[1]) * n[1]
}

describe('swapCandidates', () => {
  test('a sofa is offered sofas, itself first', () => {
    const list = swapCandidates(piece('soffa-3'))
    expect(list[0].id).toBe('soffa-3')
    expect(list.length).toBeGreaterThanOrEqual(4)
    expect(list.length).toBeLessThanOrEqual(10)
    expect(list.every(e => e.tags.includes('soffa'))).toBe(true)
    expect(list.map(e => e.id)).toContain('hornsoffa')
    expect(new Set(list.map(e => e.id)).size).toBe(list.length)
  })

  test('a chest of drawers is offered other storage, the closest in size first after the other chests', () => {
    const list = swapCandidates(piece('byra'))
    expect(list[0].id).toBe('byra')
    expect(list.slice(1, 3).map(e => e.id).sort()).toEqual(['byra-bred', 'byra-hog'])
    expect(list.length).toBeGreaterThanOrEqual(4)
    expect(list.every(e => e.tags.includes('förvaring') && e.placement === 'floor' && !e.fixed)).toBe(true)
  })

  test('beds, armchairs and tables stay in their family; a limit is kept between 4 and 10', () => {
    expect(swapCandidates(piece('dubbelsang-180')).every(e => e.tags.includes('säng'))).toBe(true)
    expect(swapCandidates(piece('fatolj')).every(e => e.tags.includes('sittmöbel'))).toBe(true)
    expect(swapCandidates(piece('matbord-6')).every(e => e.tags.includes('bord'))).toBe(true)
    expect(swapCandidates(piece('soffa-3'), 4)).toHaveLength(4)
    expect(swapCandidates(piece('soffa-3'), 2)).toHaveLength(4)
  })

  test('an engine type without a catalogue id is found by its type; fixed fittings and unknown things get none', () => {
    const old = piece('soffa-3', { catalogId: undefined, type: 'soffa' })
    expect(entryOf(old)?.id).toBe('soffa-3')
    expect(swapCandidates(old)[0].id).toBe('soffa-3')
    expect(swapCandidates(piece('oppen-spis', { furniture: false }))).toEqual([])
    expect(swapCandidates(piece('soffa-3', { catalogId: 'finns-inte', type: 'finns-inte' }))).toEqual([])
  })
})

describe('applySwap', () => {
  beforeEach(() => openVariants('swap-test'))

  /** A 3-seat sofa placed in Vardagsrum as the studio places it, in a fresh idea. */
  function withSofa(over: Partial<FixtureItem> = {}) {
    const pose = placeNewItem(base, obstacles(base, () => true), 'soffa-3', living.id, 0)!
    const sofa = piece('soffa-3', { at: pose.at, rotation_deg: pose.rot, color: '#7f8b6f', finish: 'valnöt', ...over })
    edit(s => { s.addedItems.push(sofa) })
    return sofa
  }
  const shown = (): Building => applyVariant(base, activeVariant()!.state)

  houseTest('a 3-seat sofa becomes a corner sofa: same wall, same turn, same colour, one step to undo', () => {
    const sofa = withSofa()
    const { front } = axes(sofa.rotation_deg)
    // the room edge the back stands on: through the back's middle, facing the front
    const a: P2 = [sofa.at[0] - front[0] * sofa.size[1] / 2, sofa.at[1] - front[1] * sofa.size[1] / 2]
    const corner = catalog.require('hornsoffa')
    edit(s => applySwap(s, sofa.id, corner, shown()))
    const now = shown().items.find(i => i.id === sofa.id)!
    expect(now.catalogId).toBe('hornsoffa')
    expect(now.type).toBe(engineTypeOf('hornsoffa'))
    expect(now.name).toBe(corner.name)
    expect(now.size).toEqual([corner.size.w, corner.size.d])
    expect(now.height).toBe(corner.size.h)
    expect(now.rotation_deg).toBe(sofa.rotation_deg)
    expect(Math.abs(backLine(now, a, front))).toBeLessThan(0.002)
    expect(now.color).toBe('#7f8b6f')
    expect(now.finish).toBe('valnöt')
    expect(overlapWhat(shown(), now, { at: now.at, rot: now.rotation_deg })).not.toBe('en vägg')
    expect(shown().items.filter(i => i.furniture && i.added)).toHaveLength(1)
    undo()
    expect(shown().items.find(i => i.id === sofa.id)!.catalogId).toBe('soffa-3')
  })

  test('a colour the new piece cannot take goes; a free-standing piece keeps its middle', () => {
    const table = piece('soffbord', { at: [living.at[0] + 0.5, living.at[1]], color: '#123456', finish: 'ek' })
    edit(s => { s.addedItems.push(table) })
    edit(s => applySwap(s, table.id, catalog.require('soffbord-runt'), shown()))
    const now = shown().items.find(i => i.id === table.id)!
    expect(now.at[0]).toBeCloseTo(table.at[0], 3)
    expect(now.at[1]).toBeCloseTo(table.at[1], 3)
    expect(now.shape).toBe('rund')
    expect(now.finish).toBe('ek')
    expect(now.color).toBeUndefined()
    expect('color' in activeVariant()!.state.addedItems[0]).toBe(false)
  })

  houseTest('an example from Möblera åt mig becomes the customer\'s own', () => {
    const sofa = withSofa({ placedBy: 'ai', params: { source: 'moblera-at-mig', status: 'assumed', role: 'sofa' }, note: 'Exempel från Möblera åt mig' })
    edit(s => applySwap(s, sofa.id, catalog.require('soffa-2'), shown()))
    const now = activeVariant()!.state.addedItems[0]
    expect(now.placedBy).toBe('user')
    expect(now.params).toBeUndefined()
  })

  test('a piece of the drawing is swapped through the variant, and the drawing is untouched', () => {
    const drawn = piece('fatolj', { id: 'fx_chair', added: undefined, placedBy: 'drawing' })
    const b: Building = { ...base, items: [...base.items, drawn] }
    const s = emptyState()
    applySwap(s, 'fx_chair', catalog.require('oronlappsfatolj'), b)
    expect(s.items.fx_chair).toMatchObject({ catalogId: 'oronlappsfatolj', type: engineTypeOf('oronlappsfatolj') })
    expect(applyVariant(b, s).items.find(i => i.id === 'fx_chair')!.catalogId).toBe('oronlappsfatolj')
    expect(drawn.catalogId).toBe('fatolj')
    // a removed piece and an unknown id change nothing
    const gone = emptyState()
    gone.items.fx_chair = null
    applySwap(gone, 'fx_chair', catalog.require('oronlappsfatolj'), b)
    expect(gone.items.fx_chair).toBeNull()
    const none = emptyState()
    applySwap(none, 'finns-inte', catalog.require('oronlappsfatolj'), b)
    expect(none).toEqual(emptyState())
  })
})
