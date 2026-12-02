// A floor choice carries its colour and its pattern to the building, per level and per room.
import { describe, expect, test } from 'vitest'
import type { HouseProject } from '../../../src/core/model'
import { buildBuilding } from '../../../src/engine/buildBuilding'
import { readSample } from '../model/helpers'

const quiet = { warn: () => {} }

describe('floor colour and pattern', () => {
  test('a level floor and a room floor keep their colour; a known pattern is kept as it is', () => {
    const p = JSON.parse(JSON.stringify(readSample('exempelhus'))) as HouseProject
    const level = p.model!.house.levels[0]
    const room = level.rooms[0]
    const base = p.design.ideas.find(i => i.id === p.design.activeIdeaId) ?? p.design.ideas[0]
    const idea = { ...base, surfaces: [] as typeof base.surfaces }
    idea.surfaces = [
      { target: { kind: 'level_floor', levelId: level.id }, material: { surface: 'stone-floor', color: '#e3d7bf' } },
      { target: { kind: 'room_floor', roomId: room.id }, material: { surface: 'palladiana', color: '#c68a77' } },
    ]
    const b = buildBuilding(p, idea, quiet)
    const f = b.floors[0]
    expect(b.materials[`floor:${f.name}`]).toBe('stone-floor')
    expect(b.materials[`floor-colour:${f.name}`]).toBe('#e3d7bf')
    const r = f.rooms.find(x => x.id === room.id)!
    expect(b.materials[`floor:${f.name}:${r.name}`]).toBe('palladiana')
    expect(b.materials[`floor-colour:${f.name}:${r.name}`]).toBe('#c68a77')
  })

  test('without a colour nothing new appears', () => {
    const b = buildBuilding(readSample('exempelhus'), undefined, quiet)
    expect(Object.keys(b.materials).some(k => k.startsWith('floor-colour:'))).toBe(false)
  })
})
