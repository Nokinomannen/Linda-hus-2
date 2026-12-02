// Keeps the engine's working copy (engine/store) and the host's design in step.
//
// In: the design the host gives is loaded into the working copy when the studio opens, and again
// whenever the host hands over a design the studio did not make itself (a reconcile, a reload).
// Out: after every change of the working copy the changed ideas are rebuilt and the host is told,
// once per change, through onDesignChange. A read-only studio never reports anything.
// Undo: with an UndoKeeper each changed idea's steps are kept too, and handed back on load.
import { useEffect, useLayoutEffect, useRef } from 'react'
import type { Design, HouseProject } from '../../../core/model'
import { openVariants, useVariants, variantsSnapshot, type History, type VariantStore } from '../../../engine/store'
import type { DesignChange } from '../contract'
import { diffDesign, variantsFromDesign, type Frame } from './bridge'
import { historiesFor, recordOf, type UndoKeeper } from './undoSave'

export function useDesignSync(o: {
  project: HouseProject
  frame: Frame
  design: Design
  readOnly: boolean
  onDesignChange: (next: Design, change: DesignChange) => void
  /** where each idea's undo steps are kept between visits (the gift build); without it they are not */
  undo?: UndoKeeper | null
}): VariantStore {
  const { project, frame, design, undo } = o
  const modelRev = project.model?.rev ?? 0
  // the working copy and the design it stands for
  const synced = useRef<{ snap: VariantStore; design: Design } | null>(null)
  // designs this studio made: the host hands them back, a little later than they were made
  const mine = useRef(new WeakSet<Design>())
  const load = (notify: boolean) => {
    const opened = variantsFromDesign(project, frame, design)
    // the steps kept from an earlier visit, for the ideas that are still as they were left
    let history: Record<string, History> | undefined
    if (undo) {
      history = historiesFor(undo.read(), design, opened.variants, modelRev)
      undo.keepOnly(Object.keys(history))
    }
    openVariants(project.meta.id, { ...opened, history }, { notify })
    synced.current = { snap: variantsSnapshot(), design }
  }
  // before the first render reads the working copy; a studio that is on its way out is not told
  if (synced.current === null) load(false)
  // a design from outside replaces the working copy (and what there was to undo)
  useLayoutEffect(() => { if (synced.current && design !== synced.current.design && !mine.current.has(design)) load(true) }, [design]) // eslint-disable-line react-hooks/exhaustive-deps

  const vs = useVariants()
  const out = useRef(o)
  out.current = o
  useEffect(() => {
    const s = synced.current
    if (!s || vs === s.snap) return
    if (out.current.readOnly) { synced.current = { ...s, snap: vs }; return }
    const { design: next, changes } = diffDesign(frame, s.snap, vs, s.design, modelRev, new Date().toISOString())
    synced.current = { snap: vs, design: next }
    mine.current.add(next)
    const keep = out.current.undo
    if (keep) {
      for (const c of changes) {
        if (c.kind === 'idea_removed') keep.put(c.ideaId, null)
        else if (c.kind === 'idea_changed' || c.kind === 'idea_added') {
          const idea = next.ideas.find(i => i.id === c.ideaId)
          if (idea && !idea.base) keep.put(c.ideaId, recordOf(vs.history[c.ideaId], idea, modelRev))
        }
      }
    }
    for (const c of changes) out.current.onDesignChange(next, c)
  }, [vs]) // eslint-disable-line react-hooks/exhaustive-deps
  return vs
}
