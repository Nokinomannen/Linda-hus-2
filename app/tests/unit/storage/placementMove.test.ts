// The house was moved on the map (model.site.placement.moves). Garden items of an idea saved against
// an earlier model revision are in site coordinates, so they follow the house when the idea is opened.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect } from 'vitest'
import type { HouseProject, Idea } from '../../../src/core/model'
import { reconcileIdea } from '../../../src/core/storage'

import { APP, houseTest } from '../model/helpers'
const gift = () => JSON.parse(readFileSync(join(APP, 'src/samples/exempelhus/project.json'), 'utf8')) as HouseProject

describe('an idea made before the house was moved', () => {
  const project = gift()
  const model = project.model!
  const moves = model.site!.placement.moves ?? []
  const base = project.design.ideas.find(i => i.base)!

  houseTest('the sample records the move at its current revision, and its own ideas are at that revision', () => {
    expect(moves.length).toBeGreaterThan(0)
    expect(moves[moves.length - 1].rev).toBe(model.rev)
    for (const i of project.design.ideas) expect(i.modelRev).toBe(model.rev)
  })

  houseTest('has its garden items moved by the same shift, and a terrace item left in the house frame', () => {
    const [dx, dy] = moves.filter(m => m.rev <= model.rev).reduce<[number, number]>((s, m) => [s[0] + m.by[0], s[1] + m.by[1]], [0, 0])
    const old: Idea = structuredClone(base)
    old.modelRev = 1
    old.garden = old.garden.map(g => ({ ...g, at: [g.at[0] - dx, g.at[1] - dy] }))
    old.garden.push({ ...base.garden[0], id: 'gard_on_balcony', at: [1, 2], onPlatformId: model.house.exterior.platforms[0].id })
    old.garden.push({ ...base.garden[0], id: 'gard_line', shape: 'line', at: [0, 0], points: [[0, 0], [1, 1]] })
    const { idea, dropped } = reconcileIdea(model, old)
    expect(dropped).toEqual([])
    expect(idea.modelRev).toBe(model.rev)
    base.garden.forEach((g, k) => {
      expect(idea.garden[k].at[0]).toBeCloseTo(g.at[0], 6)
      expect(idea.garden[k].at[1]).toBeCloseTo(g.at[1], 6)
    })
    expect(idea.garden.find(g => g.id === 'gard_on_balcony')!.at).toEqual([1, 2])
    const line = idea.garden.find(g => g.id === 'gard_line')!
    expect(line.points![1][0]).toBeCloseTo(1 + dx, 6)
    expect(line.points![1][1]).toBeCloseTo(1 + dy, 6)
  })

  houseTest('an idea already at the current revision is left where it is', () => {
    const { idea } = reconcileIdea(model, structuredClone(base))
    expect(idea.garden).toEqual(base.garden)
  })
})
