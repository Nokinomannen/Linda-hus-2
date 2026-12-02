// The engine's working copy of the ideas: the locked base, "Ny idé" as a copy, undo per idea,
// suggestions in an idea of their own, and the list of changes in words.
import { beforeEach, describe, expect, it } from 'vitest'
import { changesSince, emptyState, type FixtureItem, type VariantState } from '../../../src/engine/building'
import { buildBuilding } from '../../../src/engine/buildBuilding'
import {
  activeVariant, baseVariant, canRedo, canUndo, createVariant, deleteVariant, edit, editInSuggestion, openVariants,
  keepMergeOpen, redo, renameVariant, selectVariant, undo, variantsSnapshot, type Variant,
} from '../../../src/engine/store'
import { diffDesign, frameOf, variantsFromDesign } from '../../../src/features/studio/design/bridge'
import { houseTest, readSample } from '../model/helpers'

const item = (id: string, over: Partial<FixtureItem> = {}): FixtureItem => ({
  id, floor: 'Bottenvåning', type: 'soffa', name: 'Soffa 3-sits', room: 'Vardagsrum', at: [1, 2], size: [2, 0.9], rotation_deg: 0,
  height: 0.8, elevation: 0, furniture: true, status: 'assumption', added: true, placedBy: 'user', ...over,
})

/** "Som det ser ut i dag" as the gift house has it: floors, the kitchen and a garden, no loose furniture. */
function today(): Variant {
  const state: VariantState = {
    ...emptyState(),
    materials: { 'floor:Bottenvåning:Kök': 'cement-tile', 'floor-colour:Bottenvåning:Kök': '#E9E0C8', fronts: 'körsbär' },
    garden: [{ id: 'g1', type: 'kruka', name: 'Kruka', at: [3, 4], size: [0.5, 0.5], rotation_deg: 0, height: 0.6, status: 'assumption', added: '2026-11-11' }],
  }
  return { id: 'idea_today', name: 'Som det ser ut i dag', created: '2026-11-11', state, base: true }
}

const NOW = '2026-01-01T00:00:00Z'
const addSofa = (id = 'furn_1') => (s: VariantState) => { s.addedItems.push(item(id)) }

describe('the locked base', () => {
  let base: Variant
  beforeEach(() => {
    base = today()
    openVariants('p', { variants: [base], activeId: base.id })
  })

  it('an edit on the base makes "Min idé", a full copy, and leaves the base byte for byte as it was', () => {
    const before = JSON.stringify(variantsSnapshot().variants[0])
    const name = edit(addSofa())
    expect(name).toBe('Min idé')
    const s = variantsSnapshot()
    expect(s.variants).toHaveLength(2)
    expect(JSON.stringify(s.variants[0])).toBe(before)
    const mine = activeVariant()!
    expect(mine.id).not.toBe(base.id)
    expect(mine.base).toBeUndefined()
    expect(mine.state.addedItems.map(i => i.id)).toEqual(['furn_1'])
    // the copy has everything the base has: floors, the kitchen and the garden
    expect(mine.state.materials).toEqual(base.state.materials)
    expect(mine.state.garden).toEqual(base.state.garden)
    expect(baseVariant()!.state.addedItems).toEqual([])
  })

  it('one undo shows the base again, and redo brings the copy back', () => {
    edit(addSofa())
    const mine = activeVariant()!
    expect(canUndo()).toBe(true)
    undo()
    expect(variantsSnapshot().activeId).toBe(base.id)
    expect(variantsSnapshot().variants.map(v => v.id)).toEqual([base.id])
    expect(canRedo()).toBe(true)
    expect(canUndo()).toBe(false)
    redo()
    expect(variantsSnapshot().activeId).toBe(mine.id)
    expect(activeVariant()!.state.addedItems.map(i => i.id)).toEqual(['furn_1'])
    // and the copy's own steps go on from there
    edit(addSofa('furn_2'))
    undo()
    expect(activeVariant()!.id).toBe(mine.id)
    expect(activeVariant()!.state.addedItems.map(i => i.id)).toEqual(['furn_1'])
  })

  it('a second copy is "Min idé 2", and a new edit on the base keeps the undone copy for redo', () => {
    edit(addSofa())
    selectVariant(base.id)
    expect(edit(addSofa())).toBe('Min idé 2')
    undo()
    expect(canRedo()).toBe(true)
    edit(addSofa('furn_3'))
    selectVariant(base.id)
    // the base itself never changed, so the copy undone there can still come back
    expect(canRedo()).toBe(true)
  })

  it('the base cannot be renamed or removed, and removing the idea shown shows the base', () => {
    renameVariant(base.id, 'Annat')
    deleteVariant(base.id)
    expect(baseVariant()!.name).toBe('Som det ser ut i dag')
    const v = createVariant('Bibliotek')
    deleteVariant(v.id)
    expect(variantsSnapshot().activeId).toBe(base.id)
  })

  it('the copy is reported as a new idea, the base not at all', () => {
    const project = readSample('lagenhet-3rok')
    const frame = frameOf(project)
    const s0 = variantsSnapshot()
    const d0 = diffDesign(frame, { variants: [], activeId: null }, s0, { activeIdeaId: null, ideas: [] }, 1, NOW).design
    expect(d0.ideas[0].base).toBe(true)
    edit(addSofa())
    const { design, changes } = diffDesign(frame, s0, variantsSnapshot(), d0, 1, NOW)
    expect(changes).toEqual([{ kind: 'idea_added', ideaId: activeVariant()!.id }, { kind: 'active_idea', ideaId: activeVariant()!.id }])
    expect(design.ideas[0]).toBe(d0.ideas[0])
    expect(design.ideas[1].base).toBeUndefined()
  })
})

describe('without a base everything is as before', () => {
  beforeEach(() => openVariants('p'))

  it('a first edit on the drawing makes an empty idea and changes it in one step', () => {
    edit(addSofa())
    const v = activeVariant()!
    expect(v.name).toBe('Idé 1')
    undo()
    expect(activeVariant()!.id).toBe(v.id)
    expect(activeVariant()!.state.addedItems).toEqual([])
    redo()
    expect(activeVariant()!.state.addedItems).toHaveLength(1)
  })

  it('edits on an idea change it in place', () => {
    const v = createVariant('Idé 1')
    edit(addSofa())
    expect(variantsSnapshot().variants).toHaveLength(1)
    expect(activeVariant()!.id).toBe(v.id)
  })
})

describe('"Ny idé" copies', () => {
  it('from the idea that is shown, else from the base, else empty', () => {
    const base = today()
    openVariants('p', { variants: [base], activeId: base.id })
    const a = createVariant('A')
    expect(a.state).toEqual(base.state)
    expect(a.state).not.toBe(base.state)
    edit(addSofa())
    const b = createVariant('B')
    expect(b.state.addedItems.map(i => i.id)).toEqual(['furn_1'])
    selectVariant(null)
    expect(createVariant('C').state).toEqual(base.state)
    openVariants('q')
    expect(createVariant('D').state).toEqual(emptyState())
  })
})

describe('undo per idea', () => {
  it('survives switching ideas', () => {
    const base = today()
    openVariants('p', { variants: [base], activeId: base.id })
    const one = createVariant('Idé 1')
    edit(addSofa())
    selectVariant(base.id)
    expect(canUndo()).toBe(false)
    selectVariant(one.id)
    expect(canUndo()).toBe(true)
    undo()
    expect(activeVariant()!.state.addedItems).toEqual([])
    expect(canRedo()).toBe(true)
  })

  it('removing an idea drops only its own steps', () => {
    openVariants('p')
    const one = createVariant('Idé 1')
    edit(addSofa())
    const two = createVariant('Idé 2')
    edit(addSofa('furn_2'))
    deleteVariant(two.id)
    expect(variantsSnapshot().history[two.id]).toBeUndefined()
    selectVariant(one.id)
    undo()
    expect(activeVariant()!.state.addedItems).toEqual([])
  })

  it('keeps at most 100 steps per idea', () => {
    openVariants('p')
    createVariant('Idé 1')
    for (let i = 0; i < 120; i++) edit(s => { s.materials.fronts = `#0000${String(i).padStart(2, '0')}` })
    expect(variantsSnapshot().past).toHaveLength(100)
  })
})

describe('suggestions in an idea of their own', () => {
  const furnish = (n: number) => (s: VariantState) => {
    s.addedItems = s.addedItems.filter(i => i.placedBy !== 'ai')
    for (let i = 0; i < n; i++) s.addedItems.push(item(`ai_${n}_${i}`, { placedBy: 'ai' }))
  }

  it('a suggestion copies the idea that is shown and leaves it as it was', () => {
    const base = today()
    openVariants('p', { variants: [base], activeId: base.id })
    expect(editInSuggestion('Förslag: Skandinaviskt ljust', furnish(3), 'auto_furnish')).toBe('Förslag: Skandinaviskt ljust')
    const sug = activeVariant()!
    expect(sug.suggestion).toBe(true)
    expect(sug.state.materials).toEqual(base.state.materials)
    expect(baseVariant()!.state).toEqual(today().state)
    // one undo: back to the base
    undo()
    expect(activeVariant()!.id).toBe(base.id)
  })

  it('the next suggestion replaces it in the same idea, so the list does not fill up', () => {
    const base = today()
    openVariants('p', { variants: [base], activeId: base.id })
    editInSuggestion('Förslag: Skandinaviskt ljust', furnish(3), 'auto_furnish')
    const id = activeVariant()!.id
    editInSuggestion('Förslag: Italienskt lantligt', furnish(2), 'auto_furnish')
    expect(variantsSnapshot().variants).toHaveLength(2)
    expect(activeVariant()!.id).toBe(id)
    expect(activeVariant()!.name).toBe('Förslag: Italienskt lantligt')
    expect(activeVariant()!.state.addedItems).toHaveLength(2)
    undo()
    expect(activeVariant()!.state.addedItems).toHaveLength(3)
    expect(activeVariant()!.name).toBe('Förslag: Italienskt lantligt')
  })

  it('with no idea and no base, undo empties the suggestion and redo brings it back', () => {
    openVariants('p')
    editInSuggestion('Förslag: Skandinaviskt ljust', furnish(3), 'auto_furnish')
    expect(activeVariant()!.state.addedItems).toHaveLength(3)
    undo()
    expect(activeVariant()!.state.addedItems).toHaveLength(0)
    expect(canRedo()).toBe(true)
    redo()
    expect(activeVariant()!.state.addedItems).toHaveLength(3)
  })

  it('her own edit makes the suggestion hers: the next suggestion makes a new copy', () => {
    openVariants('p')
    createVariant('Idé 1')
    editInSuggestion('Förslag', furnish(3), 'auto_furnish')
    edit(addSofa('mine'))
    expect(activeVariant()!.suggestion).toBeUndefined()
    const mine = activeVariant()!.id
    editInSuggestion('Förslag', furnish(1), 'auto_furnish')
    expect(activeVariant()!.id).not.toBe(mine)
    expect(activeVariant()!.name).toBe('Förslag 2')
    expect(activeVariant()!.state.addedItems.map(i => i.id)).toContain('mine')
  })
})

describe('an item added and removed again is gone', () => {
  it('leaves the added list instead of being marked removed', () => {
    openVariants('p')
    createVariant('Idé 1')
    edit(addSofa())
    edit(s => { s.items.furn_1 = null })
    expect(activeVariant()!.state.addedItems).toEqual([])
    expect(activeVariant()!.state.items).toEqual({})
    undo()
    expect(activeVariant()!.state.addedItems.map(i => i.id)).toEqual(['furn_1'])
  })
})

describe('the list of changes in words', () => {
  const project = readSample('lagenhet-3rok')
  const b = buildBuilding(project, null, { warn: () => {} })
  const floor = b.floors[0].name
  const room = b.floors[0].rooms.find(r => r.name)!.name
  const names: Record<string, string> = { terrazzo: 'Terrazzo', '#b9c2b0': 'Salvia' }
  // as the panel names them: lower case, and a colour it does not know as "egen färg #..."
  const valueName = (v: string) => names[v]?.toLowerCase() ?? (v.startsWith('#') ? `egen färg ${v}` : v)

  it('a copy of the base with nothing done has no lines', () => {
    const base = today().state
    expect(changesSince(b, base, structuredClone(base), valueName)).toEqual([])
  })

  it('a floor reads as words, its colour in the same line', () => {
    const s = emptyState()
    s.materials[`floor:${floor}:${room}`] = 'terrazzo'
    s.materials[`floor-colour:${floor}:${room}`] = '#E3D7BF'
    const lines = changesSince(b, null, s, valueName)
    expect(lines).toEqual([`Golvet i ${room}: Terrazzo`])
    expect(lines.join(' ')).not.toMatch(/floor-colour|#/)
  })

  it('a floor colour on its own reads as a colour', () => {
    const s = emptyState()
    s.materials[`floor-colour:${floor}:${room}`] = '#E3D7BF'
    expect(changesSince(b, null, s, valueName)).toEqual([`Golvets färg i ${room}: ny färg`])
  })

  it('lists furniture, paint and the garden against the base, not what the base already has', () => {
    const base = today().state
    const s = structuredClone(base)
    s.addedItems.push(item('furn_9', { floor, room }))
    s.materials[`wall:${floor}:${room}`] = '#b9c2b0'
    s.garden = []
    const lines = changesSince(b, base, s, valueName)
    expect(lines).toContain(`Soffa 3-sits i ${room}: läggs till`)
    expect(lines).toContain(`Väggfärg i ${room}: Salvia`)
    expect(lines).toContain('Trädgård: Kruka tas bort')
    expect(lines.some(l => l.startsWith('Golvet'))).toBe(false)
  })

  it('an item added and then removed is not listed', () => {
    openVariants('p')
    createVariant('Idé 1')
    edit(s => { s.addedItems.push(item('furn_1', { floor, room })) })
    edit(s => { s.items.furn_1 = null })
    expect(changesSince(b, null, activeVariant()!.state, valueName)).toEqual([])
  })
})

describe('the gift house sample', () => {
  houseTest('has "Som det ser ut i dag" as its locked base, and an edit there leaves it untouched', () => {
    const project = readSample('exempelhus')
    const frame = frameOf(project)
    const initial = variantsFromDesign(project, frame, project.design)
    openVariants(project.meta.id, initial)
    const base = baseVariant()!
    expect(base.id).toBe('idea_today')
    const before = JSON.stringify(base.state)
    const room = frame.base.floors[0].rooms[0]
    edit(s => { s.addedItems.push(item('furn_x', { floor: frame.base.floors[0].name, room: room.name, at: room.at ?? [0, 0] })) })
    expect(activeVariant()!.name).toBe('Min idé')
    expect(JSON.stringify(baseVariant()!.state)).toBe(before)
    expect(activeVariant()!.state.garden).toHaveLength(base.state.garden!.length)
    expect(baseVariant()!.state.addedItems).toHaveLength(0)
  })
})

describe('an idea after a save and a reload', () => {
  houseTest('lists only her own changes, not the garden turned into the stored form', () => {
    const project = readSample('exempelhus')
    const frame = frameOf(project)
    openVariants(project.meta.id, variantsFromDesign(project, frame, project.design))
    const base = baseVariant()!
    const f = frame.base.floors[0], room = f.rooms.find(r => r.name)!
    const before = variantsSnapshot()
    edit(s => { s.materials[`wall:${f.name}:${room.name}`] = '#b9c2b0' })
    const after = variantsSnapshot()
    const { design } = diffDesign(frame, before, after, project.design, 1, NOW)
    // the saved design read back, as a reload does
    const stored = JSON.parse(JSON.stringify(design))
    const again = variantsFromDesign(project, frame, stored)
    const mine = again.variants.find(v => v.id === after.activeId)!
    const reBase = again.variants.find(v => v.base)!
    expect(changesSince(frame.base, reBase.state, mine.state)).toEqual(changesSince(frame.base, base.state, activeVariant()!.state))
    expect(changesSince(frame.base, reBase.state, mine.state)).toHaveLength(1)
  })
})

describe('undo and redo of copies from the base', () => {
  let base: Variant
  beforeEach(() => {
    base = today()
    openVariants('p', { variants: [base], activeId: base.id })
  })

  it('redo on the base brings back each undone copy and never writes one into the base', () => {
    edit(s => { s.materials.wall = 'A' })
    const a = activeVariant()!.id
    selectVariant(base.id)
    edit(s => { s.materials.wall = 'B' })
    const b = activeVariant()!.id
    selectVariant(a); undo()
    selectVariant(b); undo()
    expect(variantsSnapshot().variants.map(v => v.id)).toEqual([base.id])
    redo()
    expect(activeVariant()!.id).toBe(b)
    selectVariant(base.id)
    expect(canRedo()).toBe(true)
    redo()
    expect(activeVariant()!.id).toBe(a)
    expect(activeVariant()!.state.materials.wall).toBe('A')
    expect(baseVariant()!.state.materials.wall).toBeUndefined()
    expect(variantsSnapshot().variants.map(v => v.id).sort()).toEqual([base.id, a, b].sort())
  })

  it('a copy undone from the base can still come back after a new edit on the base', () => {
    edit(addSofa())
    const a = activeVariant()!.id
    undo()
    edit(addSofa('furn_2'))
    selectVariant(base.id)
    expect(canRedo()).toBe(true)
    redo()
    expect(activeVariant()!.id).toBe(a)
  })

  it('an idea she has named stays when its first step is undone, as a copy of today', () => {
    edit(addSofa())
    const mine = activeVariant()!
    renameVariant(mine.id, 'Mammas rum')
    undo()
    const s = variantsSnapshot()
    expect(s.activeId).toBe(mine.id)
    expect(activeVariant()!.name).toBe('Mammas rum')
    expect(activeVariant()!.state.addedItems).toEqual([])
    expect(activeVariant()!.state.garden).toEqual(base.state.garden)
    redo()
    expect(activeVariant()!.state.addedItems.map(i => i.id)).toEqual(['furn_1'])
  })

  it('a renamed suggestion is hers: the next suggestion makes a new idea', () => {
    editInSuggestion('Förslag: Ljust', addSofa(), 'auto_furnish')
    const sug = activeVariant()!
    renameVariant(sug.id, 'Bibliotek')
    expect(activeVariant()!.suggestion).toBeUndefined()
    editInSuggestion('Förslag: Ljust', addSofa('furn_2'), 'auto_furnish')
    expect(activeVariant()!.id).not.toBe(sug.id)
    expect(variantsSnapshot().variants.find(v => v.id === sug.id)!.name).toBe('Bibliotek')
  })

  it('a copy brought back by redo keeps its creation time', () => {
    edit(addSofa())
    const t = activeVariant()!.createdAt
    expect(t).toBeTruthy()
    undo(); redo()
    expect(activeVariant()!.createdAt).toBe(t)
  })
})

describe('a run of key presses on one piece', () => {
  it('is one undo step, and another change ends the run', () => {
    openVariants('p', { variants: [today()], activeId: 'idea_today' })
    edit(addSofa())
    const nudge = (dx: number) => edit(s => { const it = s.addedItems[0]; it.at = [it.at[0] + dx, it.at[1]] }, 'user', { merge: 'keys:furn_1' })
    for (let i = 0; i < 30; i++) nudge(0.01)
    expect(activeVariant()!.state.addedItems[0].at[0]).toBeCloseTo(1.3)
    expect(variantsSnapshot().past).toHaveLength(2)
    edit(s => { s.materials.wall = 'x' })
    nudge(0.01)
    expect(variantsSnapshot().past).toHaveLength(4)
    undo(); undo(); undo()
    expect(activeVariant()!.state.addedItems[0].at[0]).toBe(1)
  })
})

describe('a run of taps that waits for slow frames (the house build)', () => {
  it('stays one step for as long as asked, counted from when the run was last kept open', async () => {
    openVariants('p', { variants: [today()], activeId: 'idea_today' })
    edit(addSofa())
    const turn = (ms?: number) => edit(s => { const it = s.addedItems[0]; it.rotation_deg = (Number(it.rotation_deg) || 0) + 45 }, 'user', { merge: 'turn:furn_1', ...(ms ? { mergeMs: ms } : {}) })
    turn(3000)
    await new Promise(r => setTimeout(r, 60))
    keepMergeOpen()
    await new Promise(r => setTimeout(r, 60))
    turn(100)
    expect(variantsSnapshot().past).toHaveLength(2)
    await new Promise(r => setTimeout(r, 150))
    turn(100)
    expect(variantsSnapshot().past).toHaveLength(3)
    undo()
    expect(activeVariant()!.state.addedItems[0].rotation_deg).toBe(90)
  })
})
