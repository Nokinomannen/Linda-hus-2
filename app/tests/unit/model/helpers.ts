// Shared by the model tests: a small valid project to break on purpose, and file helpers.
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'vitest'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  addDivider, addLevel, addOpening, addRoom, addWall, emptyHouse, emptyProject, sequentialIds,
  type BuildContext, type HouseProject, type Level,
} from '../../../src/core/model'

const here = dirname(fileURLToPath(import.meta.url))
export const APP = resolve(here, '../../..')
export const REPO = resolve(APP, '..')

/**
 * Tests written against the rooms, the stair, the terrace and the locked base idea of the house
 * this studio was first made for. That house is not in this repository, and the example house
 * that stands in for it has other rooms, so these tests are skipped. When our own house is a
 * sample: point them at it, rewrite the room names they ask for, and make this `test` again.
 */
export const houseTest = test.skip

export const SAMPLE_NAMES = ['exempelhus', 'lagenhet-3rok', 'enplansvilla'] as const

export const samplePath = (name: string) => join(APP, 'src/samples', name, 'project.json')
export const readSampleText = (name: string) => readFileSync(samplePath(name), 'utf8')
export const readSample = (name: string) => JSON.parse(readSampleText(name)) as HouseProject

/** The private source files of the reference house, when this checkout has them. */
export function privateDataDir(): string | null {
  for (const c of ['data', 'testdata/privat/referenshus/data']) if (existsSync(join(REPO, c, 'walls.json'))) return join(REPO, c)
  return null
}

export const NOW = '2026-01-01T00:00:00Z'

/**
 * A 6 x 4 m box with one inner wall, a door in it, a front door and a window:
 *
 *   (0,4) +-----------+---------+ (6,4)
 *         |  Sovrum   |   Kök   |
 *         |           d         |
 *   (0,0) +----D------+---W-----+ (6,0)
 *
 * Walls meet at their centre lines. Valid with no findings at all.
 */
export function tinyProject(): { project: HouseProject; level: Level; ctx: BuildContext } {
  const ids = sequentialIds('t')
  const ctx: BuildContext = { ids, prov: { source: { kind: 'user', at: NOW }, status: 'user', confidence: 1 } }
  const project = emptyProject({ id: 'tiny', name: 'Litet hus', audience: 'privat', now: NOW })
  const house = emptyHouse('house')
  const level = addLevel(house, { name: 'Entréplan', elevation: 0.2, ceilingHeight: 2.5, slabThickness: 0.3 }, ctx)
  const south = addWall(level, { a: [0, 0], b: [6, 0], kind: 'exterior', thickness: 0.3 }, ctx)
  addWall(level, { a: [6, 0], b: [6, 4], kind: 'exterior', thickness: 0.3 }, ctx)
  addWall(level, { a: [6, 4], b: [0, 4], kind: 'exterior', thickness: 0.3 }, ctx)
  addWall(level, { a: [0, 4], b: [0, 0], kind: 'exterior', thickness: 0.3 }, ctx)
  const inner = addWall(level, { a: [3, 0], b: [3, 4], kind: 'interior', thickness: 0.1 }, ctx)
  addOpening(level, { kind: 'door', wallId: south.id, offset: 1.5, width: 0.9, sill: 0, head: 2.1 }, ctx)
  addOpening(level, { kind: 'window', wallId: south.id, offset: 4.5, width: 1.2, sill: 0.9, head: 2.1 }, ctx)
  addOpening(level, { kind: 'door', wallId: inner.id, offset: 2, width: 0.8, sill: 0, head: 2.1 }, ctx)
  addRoom(level, { name: 'Sovrum', polygon: [[0.15, 0.15], [2.95, 0.15], [2.95, 3.85], [0.15, 3.85]] }, ctx)
  addRoom(level, { name: 'Kök', polygon: [[3.05, 0.15], [5.85, 0.15], [5.85, 3.85], [3.05, 3.85]] }, ctx)
  project.model = { rev: 1, basedOnAnalysisId: null, updatedAt: NOW, scaleConfirmed: true, house, site: null }
  return { project, level, ctx }
}

export { addDivider }
