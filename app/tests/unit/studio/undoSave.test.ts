// Ångra after a reload (features/studio/design/undoSave.ts): the gift house keeps each idea's undo
// and redo steps in this browser, bounded, next to the saved ideas, and drops an idea's steps when
// the idea that comes back is not the one they were made on.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Design, HouseProject } from '../../../src/core/model'
import { emptyState, type VariantState } from '../../../src/engine/building'
import { activeVariant, canRedo, canUndo, edit, openVariants, redo, undo, variantsSnapshot, type History } from '../../../src/engine/store'
import { diffDesign, frameOf, variantsFromDesign, type Frame } from '../../../src/features/studio/design/bridge'
import { loadHouseDesign, type KeyValue } from '../../../src/features/studio/design/houseSave'
import { createDesignSaveQueue } from '../../../src/features/studio/design/saveQueue'
import { fitUndo, historiesFor, ideaPrint, recordOf, UNDO_STEPS, undoKeeper, undoKey, type UndoRecord } from '../../../src/features/studio/design/undoSave'
import { houseTest, readSample } from '../model/helpers'

function memoryStorage(): KeyValue & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return { data, getItem: k => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v) }, removeItem: k => { data.delete(k) } }
}

const project: HouseProject = readSample('exempelhus')
const frame: Frame = frameOf(project)
const rev = project.model!.rev
const PID = project.meta.id
// a kitchen fitting to move about: the steps are its places
const fixture = frame.base.items.find(i => !i.furniture)!
const moveTo = (x: number) => (s: VariantState) => { s.items[fixture.id] = { ...(s.items[fixture.id] ?? {}), at: [fixture.at[0] + x, fixture.at[1]] } }
const placeIn = () => {
  const v = activeVariant()!
  return (v.state.items[fixture.id]?.at?.[0] ?? fixture.at[0]) - fixture.at[0]
}

/**
 * One visit of the page, as the studio does it: the design from houseSave, the steps kept by
 * undoKeeper, every change saved to both the way useDesignSync and the save queue do.
 */
async function visit(storage: KeyValue, opts: { modelRev?: number } = {}) {
  const r = opts.modelRev ?? rev
  const loaded = await loadHouseDesign('exempelhus', project.design, { db: async () => null, storage: () => storage, model: { rev: r } })
  let design: Design = loaded.design
  const keep = undoKeeper(PID, () => storage)
  const opened = variantsFromDesign(project, frame, design)
  const history = historiesFor(keep.read(), design, opened.variants, r)
  keep.keepOnly(Object.keys(history))
  keep.flush()
  openVariants(PID, { ...opened, history })
  const queue = createDesignSaveQueue({ store: loaded.store!, projectId: PID })
  /** one action of hers, saved */
  const act = async (f: () => void) => {
    const before = variantsSnapshot()
    f()
    const after = variantsSnapshot()
    const { design: next, changes } = diffDesign(frame, before, after, design, r, new Date().toISOString())
    design = next
    for (const c of changes) {
      if (c.kind === 'idea_removed') { keep.put(c.ideaId, null); queue.remove(c.ideaId) }
      else if (c.kind === 'idea_changed' || c.kind === 'idea_added') {
        const idea = next.ideas.find(i => i.id === c.ideaId)!
        if (!idea.base) keep.put(c.ideaId, recordOf(after.history[c.ideaId], idea, r))
        queue.put(idea)
      } else queue.setActive(c.ideaId)
    }
    await queue.idle()
    // the steps are written a moment after the idea, as in the studio
    keep.flush()
  }
  return { act, design: () => design, history, queue }
}

describe('Ångra after a reload', () => {
  beforeEach(() => openVariants('none'))

  houseTest('undoes and redoes what was done before the reload, back to the house as it is', async () => {
    const storage = memoryStorage()
    const one = await visit(storage)
    expect(activeVariant()?.base).toBe(true)
    await one.act(() => edit(moveTo(0.1)))
    await one.act(() => edit(moveTo(0.2)))
    await one.act(() => edit(moveTo(0.3)))
    const mine = activeVariant()!
    expect(mine.base).toBeFalsy()
    expect(placeIn()).toBeCloseTo(0.3, 6)

    // the reload: a fresh working copy from what was saved
    openVariants('none')
    const two = await visit(storage)
    expect(activeVariant()?.id).toBe(mine.id)
    expect(Object.keys(two.history)).toEqual([mine.id])
    expect(canUndo()).toBe(true)
    await two.act(() => undo())
    expect(placeIn()).toBeCloseTo(0.2, 6)
    await two.act(() => undo())
    expect(placeIn()).toBeCloseTo(0.1, 6)
    // the first step made the copy: undoing it shows the house as it is again
    await two.act(() => undo())
    expect(activeVariant()?.base).toBe(true)
    expect(variantsSnapshot().variants.some(v => v.id === mine.id)).toBe(false)
    // the steps of the removed idea are not kept
    expect(JSON.parse(storage.data.get(undoKey(PID)) ?? '{}')[mine.id]).toBeUndefined()
  })

  it('redo works after a reload too', async () => {
    const storage = memoryStorage()
    const one = await visit(storage)
    await one.act(() => edit(moveTo(0.1)))
    await one.act(() => edit(moveTo(0.2)))
    await one.act(() => undo())
    expect(placeIn()).toBeCloseTo(0.1, 6)
    openVariants('none')
    await visit(storage)
    expect(canRedo()).toBe(true)
    redo()
    expect(placeIn()).toBeCloseTo(0.2, 6)
  })

  it('drops the steps of an idea that was changed elsewhere since', async () => {
    const storage = memoryStorage()
    const one = await visit(storage)
    await one.act(() => edit(moveTo(0.1)))
    await one.act(() => edit(moveTo(0.2)))
    const id = activeVariant()!.id
    // another device renames the idea in the shared store (here: the saved copy changes under us)
    const key = 'planvy.hus.exempelhus.v1'
    const saved = JSON.parse(storage.data.get(key)!)
    saved.ideas[id].state.name = 'Mammas idé'
    saved.ideas[id].name = 'Mammas idé'
    storage.data.set(key, JSON.stringify(saved))
    openVariants('none')
    const two = await visit(storage)
    expect(activeVariant()?.id).toBe(id)
    expect(two.history[id]).toBeUndefined()
    expect(canUndo()).toBe(false)
    // and they are gone from the device, not waiting to be applied later
    expect(JSON.parse(storage.data.get(undoKey(PID)) ?? '{}')[id]).toBeUndefined()
  })

  it('drops the steps made against another version of the plan', async () => {
    const storage = memoryStorage()
    const one = await visit(storage)
    await one.act(() => edit(moveTo(0.1)))
    const id = activeVariant()!.id
    const records = undoKeeper(PID, () => storage).read()
    expect(records[id]).toBeDefined()
    const design = one.design()
    expect(historiesFor(records, design, [{ id }], rev)[id]).toBeDefined()
    expect(historiesFor(records, design, [{ id }], rev + 1)[id]).toBeUndefined()
  })
})

describe('the steps kept', () => {
  const idea = project.design.ideas[0]
  const st = (n: number): VariantState => ({ ...emptyState(), materials: { facade: `#00000${n % 10}` } })

  it('at most the last 50 steps each way', () => {
    const h: History = { past: Array.from({ length: 80 }, (_, i) => st(i)), future: Array.from({ length: 70 }, (_, i) => st(i)), from: { id: 'idea_today' } }
    const r = recordOf(h, { ...idea, base: undefined }, rev)!
    expect(r.past.length).toBe(UNDO_STEPS)
    expect(r.future.length).toBe(UNDO_STEPS)
    expect(r.past.at(-1)).toBe(h.past.at(-1))
    expect(r.future[0]).toBe(h.future[0])
    // the copy's making is no longer among them: undo will not remove the idea
    expect(r.from).toBeUndefined()
    expect(recordOf({ past: [], future: [] }, idea, rev)).toBeNull()
  })

  it('a copy undone and waiting for redo is not kept', () => {
    const copy = st(1)
    const h: History = { past: [st(2)], future: [copy, st(3)], undone: [{ variant: { id: 'x', name: 'x', created: '', state: copy }, history: { past: [], future: [] }, index: 0 }] }
    expect(recordOf(h, idea, rev)!.future).toEqual([st(3)])
  })

  it('the print of an idea does not depend on the order of its keys or on base', () => {
    const a = { ...idea, base: undefined }
    const b = JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(idea).reverse())))
    expect(ideaPrint(a)).toBe(ideaPrint(b))
    expect(ideaPrint({ ...idea, name: 'Annat' })).not.toBe(ideaPrint(idea))
  })

  it('a storage that throws or is full never breaks the page', () => {
    const broken: KeyValue = { getItem: () => { throw new Error('blocked') }, setItem: () => { throw new Error('blocked') }, removeItem: () => { throw new Error('blocked') } }
    const k = undoKeeper(PID, () => broken)
    expect(k.read()).toEqual({})
    expect(() => k.put('a', recordOf({ past: [st(1)], future: [] }, idea, rev))).not.toThrow()
    expect(() => k.keepOnly([])).not.toThrow()
    expect(undoKeeper(PID, () => null).read()).toEqual({})
    // full: the record is shortened until it fits
    const mem = memoryStorage()
    const small: KeyValue = { ...mem, setItem: (key, v) => { if (v.length > 4000) throw new Error('QuotaExceededError'); mem.setItem(key, v) } }
    const big = { past: Array.from({ length: 50 }, (_, i) => ({ ...st(i), materials: { facade: 'x'.repeat(200) + i } })), future: [] }
    undoKeeper(PID, () => small, { delayMs: 0 }).put('a', recordOf(big, idea, rev))
    const kept = undoKeeper(PID, () => small).read().a
    expect(kept.past.length).toBeGreaterThan(0)
    expect(kept.past.length).toBeLessThan(50)
    expect(kept.past.at(-1)).toEqual(big.past.at(-1))
  })
})

describe('the steps never crowd out the ideas', () => {
  // a furnished state: about 30 K characters, as after one whole-home Möblera åt mig
  const fat = (n: number): VariantState => ({ ...emptyState(), materials: { facade: `#${n}`, pad: 'x'.repeat(30_000) } })
  const rec = (n: number, steps: number): UndoRecord => ({ v: 1, rev, print: `p${n}`, past: Array.from({ length: steps }, (_, i) => fat(i)), future: [] })

  it('keeps all records within a fixed budget, trimming the idea changed longest ago first', () => {
    const all: Record<string, UndoRecord> = { old: { ...rec(1, 20), t: 1 }, mid: { ...rec(2, 20), t: 2 }, now: { ...rec(3, 20), t: 3 } }
    const text = fitUndo(all, 1_300_000)!
    expect(text.length).toBeLessThanOrEqual(1_300_000)
    const kept = JSON.parse(text) as Record<string, UndoRecord>
    expect(kept.now.past.length).toBe(20)
    expect(kept.old?.past.length ?? 0).toBeLessThan(20)
    // the newest steps of a trimmed idea are the ones left
    if (kept.old) expect(kept.old.past.at(-1)).toEqual(all.old.past.at(-1))
  })

  it('a held arrow key does not read or write the storage on every step', () => {
    vi.useFakeTimers()
    try {
      const mem = memoryStorage()
      let gets = 0, sets = 0
      const counted: KeyValue = { getItem: k => { gets++; return mem.getItem(k) }, setItem: (k, v) => { sets++; mem.setItem(k, v) }, removeItem: k => mem.removeItem(k) }
      const k = undoKeeper(PID, () => counted)
      for (let i = 0; i < 30; i++) k.put('a', rec(i, 3))
      expect(gets).toBe(1)
      expect(sets).toBe(0)
      vi.advanceTimersByTime(1000)
      expect(sets).toBe(1)
      expect(JSON.parse(mem.data.get(undoKey(PID))!).a.print).toBe('p29')
      k.dispose()
    } finally { vi.useRealTimers() }
  })

  // last in the file: after this the steps keep to a quarter of their budget for the rest of the "visit"
  it('when an idea does not fit, the steps give way and the idea is saved', async () => {
    // a storage of 2.5 M characters in all, already full of steps of ideas of another house, kept without a budget
    const mem = memoryStorage()
    const used = () => [...mem.data.values()].reduce((n, v) => n + v.length, 0)
    const full: KeyValue & { data: Map<string, string> } = {
      data: mem.data,
      getItem: k => mem.getItem(k),
      setItem: (k, v) => { if (used() - (mem.data.get(k)?.length ?? 0) + v.length > 2_500_000) throw new Error('QuotaExceededError'); mem.setItem(k, v) },
      removeItem: k => mem.removeItem(k),
    }
    const greedy = undoKeeper('another', () => full, { delayMs: 0, budget: Infinity })
    greedy.put('other_a', rec(1, 40))
    greedy.put('other_b', rec(2, 40))
    expect(used()).toBeGreaterThan(2_400_000)
    // and something else of the page's fills the rest but for a little
    mem.setItem('something.else', 'x'.repeat(2_499_000 - used()))

    const one = await visit(full)
    await one.act(() => edit(moveTo(0.4)))
    const id = activeVariant()!.id
    expect(one.queue.state()).toBe('saved')
    expect(JSON.parse(mem.data.get('planvy.hus.exempelhus.v1')!).ideas[id]).toBeDefined()
    expect(used()).toBeLessThanOrEqual(2_500_000)
    greedy.dispose()
  })
})
