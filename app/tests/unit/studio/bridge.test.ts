// The bridge between the project's design and the engine's working copy: an idea survives the
// trip to a variant and back, for every sample, and a change of the working copy is reported as
// the right DesignChange.
import { beforeEach, describe, expect, it } from 'vitest'
import type { HouseProject, Idea } from '../../../src/core/model'
import { validateProject } from '../../../src/core/model'
import { applyVariant } from '../../../src/engine/building'
import { buildBuilding } from '../../../src/engine/buildBuilding'
import { edit, openVariants, redo, undo, variantsSnapshot, createVariant, selectVariant, deleteVariant } from '../../../src/engine/store'
import { diffDesign, frameOf, ideaFromVariant, projectFor, variantFromIdea, variantsFromDesign } from '../../../src/features/studio/design/bridge'
import { SAMPLE_NAMES, readSample } from '../model/helpers'

const quiet = { warn: () => {} }
const NOW = '2026-03-03T10:00:00.000Z'
const near = (a: number, b: number) => Math.abs(a - b) < 1e-3

describe.each(SAMPLE_NAMES)('sample %s', name => {
  const project = readSample(name)
  const frame = frameOf(project)
  const idea = project.design.ideas.find(i => i.id === project.design.activeIdeaId) ?? project.design.ideas[0]

  it.skipIf(!idea)('an idea drawn through a variant is the idea drawn directly', () => {
    const v = variantFromIdea(project, frame, idea)
    const viaVariant = applyVariant(frame.base, v.state)
    const direct = buildBuilding(project, idea, quiet)
    expect(viaVariant.items.map(i => i.id).sort()).toEqual(direct.items.map(i => i.id).sort())
    for (const it of direct.items) {
      const o = viaVariant.items.find(x => x.id === it.id)!
      expect([o.type, o.size, o.height, o.elevation, o.color, o.finish]).toEqual([it.type, it.size, it.height, it.elevation, it.color, it.finish])
      expect(near(o.at[0], it.at[0]) && near(o.at[1], it.at[1]) && near(o.rotation_deg, it.rotation_deg)).toBe(true)
    }
    expect(viaVariant.materials).toEqual(direct.materials)
    expect(viaVariant.garden.map(g => g.id)).toEqual(direct.garden.map(g => g.id))
  })

  it.skipIf(!idea)('variant back to idea: the same furniture, overrides, colours and garden, and still a valid project', () => {
    const back = ideaFromVariant(frame, variantFromIdea(project, frame, idea), idea, project.model!.rev, NOW)
    expect(back.id).toBe(idea.id)
    expect(back.createdAt).toBe(idea.createdAt)
    expect(back.updatedAt).toBe(NOW)
    expect(back.furniture.map(f => [f.id, f.catalogId, f.levelId, f.placedBy])).toEqual(idea.furniture.map(f => [f.id, f.catalogId, f.levelId, f.placedBy]))
    idea.furniture.forEach((f, i) => {
      const g = back.furniture[i]
      expect(near(g.pose.at[0], f.pose.at[0]) && near(g.pose.at[1], f.pose.at[1])).toBe(true)
      expect(near(((g.pose.rotationDeg - f.pose.rotationDeg) % 360 + 540) % 360 - 180, 0)).toBe(true)
      expect([g.size, g.height, g.look, g.link]).toEqual([f.size, f.height, f.look, f.link])
    })
    expect(Object.keys(back.fixtureOverrides).sort()).toEqual(Object.keys(idea.fixtureOverrides).sort())
    expect(back.garden.map(g => [g.id, g.catalogId, g.shape, g.onPlatformId])).toEqual(idea.garden.map(g => [g.id, g.catalogId, g.shape, g.onPlatformId]))
    // what the engine draws from the idea that came back is what it drew from the original
    const a = buildBuilding(project, idea, quiet), b = buildBuilding(project, back, quiet)
    expect(b.materials).toEqual(a.materials)
    expect(b.garden.map(g => [g.id, g.type, g.size, g.height])).toEqual(a.garden.map(g => [g.id, g.type, g.size, g.height]))
    const saved: HouseProject = { ...project, design: { activeIdeaId: back.id, ideas: [back] } }
    expect(validateProject(saved).errors).toEqual([])
  })

  it('the studio project (meta, model, site) builds the same home as the whole project', () => {
    const p = projectFor(project.meta, project.model!, project.model!.site)
    const a = buildBuilding(project, null, quiet), b = buildBuilding(p, null, quiet)
    expect(b.floors.map(f => [f.id, f.walls.length, f.rooms.length])).toEqual(a.floors.map(f => [f.id, f.walls.length, f.rooms.length]))
    expect(b.items.length).toBe(a.items.length)
    // a share link passes no site: the home stands alone
    expect(buildBuilding(projectFor(project.meta, project.model!, null), null, quiet).site).toBeNull()
  })
})

describe('reporting changes of the working copy', () => {
  const project = readSample('lagenhet-3rok')
  const frame = frameOf(project)
  const design = project.design
  const rev = project.model!.rev
  beforeEach(() => openVariants(project.meta.id, variantsFromDesign(project, frame, design)))

  it('nothing changed: the same design object and no changes', () => {
    const s = variantsSnapshot()
    expect(diffDesign(frame, s, s, design, rev, NOW)).toEqual({ design, changes: [] })
  })

  it('an edit changes one idea and leaves the others the same objects', () => {
    const before = variantsSnapshot()
    const floor = frame.base.floors[0].name
    edit(s => { s.materials[`wall:${floor}`] = '#aabbcc' })
    const { design: next, changes } = diffDesign(frame, before, variantsSnapshot(), design, rev, NOW)
    expect(changes).toEqual([{ kind: 'idea_changed', ideaId: design.activeIdeaId, what: 'surfaces', by: 'user' }])
    const changed = next.ideas.find(i => i.id === design.activeIdeaId)!
    expect(changed.surfaces).toContainEqual({ target: { kind: 'level_walls', levelId: frame.base.floors[0].id }, material: { color: '#aabbcc' } })
    expect(changed.modelRev).toBe(rev)
    for (const i of next.ideas) if (i.id !== design.activeIdeaId) expect(i).toBe(design.ideas.find(x => x.id === i.id))
  })

  it('undo and redo are reported as such', () => {
    const floor = frame.base.floors[0].name
    edit(s => { s.materials[`wall:${floor}`] = '#aabbcc' })
    const s1 = variantsSnapshot()
    const d1 = diffDesign(frame, { variants: variantsFromDesign(project, frame, design).variants, activeId: design.activeIdeaId }, s1, design, rev, NOW).design
    undo()
    const s2 = variantsSnapshot()
    const u = diffDesign(frame, s1, s2, d1, rev, NOW)
    expect(u.changes).toMatchObject([{ kind: 'idea_changed', by: 'undo' }])
    redo()
    expect(diffDesign(frame, s2, variantsSnapshot(), u.design, rev, NOW).changes).toMatchObject([{ kind: 'idea_changed', by: 'redo' }])
  })

  it('a first edit on the drawing makes the idea and fills it in one change', () => {
    openVariants(project.meta.id)
    const empty = { activeIdeaId: null, ideas: [] as Idea[] }
    const before = variantsSnapshot()
    edit(s => { s.materials.fronts = '#112233' })
    const { design: next, changes } = diffDesign(frame, before, variantsSnapshot(), empty, rev, NOW)
    expect(changes.map(c => c.kind)).toEqual(['idea_added', 'active_idea'])
    expect(next.ideas).toHaveLength(1)
    expect(next.ideas[0].id).toMatch(/^idea_/)
    expect(next.activeIdeaId).toBe(next.ideas[0].id)
    expect(next.ideas[0].surfaces).toEqual([{ target: { kind: 'kitchen', part: 'fronts' }, material: { color: '#112233' } }])
    // and one undo takes the change back, leaving the empty idea
    undo()
    expect(variantsSnapshot().variants[0].state.materials).toEqual({})
  })

  it('new, chosen and removed ideas', () => {
    let s0 = variantsSnapshot(), d = design
    const v = createVariant('Ny idé')
    let r = diffDesign(frame, s0, variantsSnapshot(), d, rev, NOW)
    expect(r.changes).toEqual([{ kind: 'idea_added', ideaId: v.id }, { kind: 'active_idea', ideaId: v.id }])
    s0 = variantsSnapshot(); d = r.design
    selectVariant(null)
    r = diffDesign(frame, s0, variantsSnapshot(), d, rev, NOW)
    expect(r.changes).toEqual([{ kind: 'active_idea', ideaId: null }])
    s0 = variantsSnapshot(); d = r.design
    deleteVariant(v.id)
    r = diffDesign(frame, s0, variantsSnapshot(), d, rev, NOW)
    expect(r.changes).toEqual([{ kind: 'idea_removed', ideaId: v.id }])
    expect(r.design.ideas.map(i => i.id)).toEqual(design.ideas.map(i => i.id))
  })
})
