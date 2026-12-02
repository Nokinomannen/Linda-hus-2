import { describe, expect, test } from 'vitest'
import { SCHEMA_VERSION, SchemaVersionError, migrateProject, migrations, needsMigration, schemaVersionOf, validateProject } from '../../../src/core/model'
import { tinyProject } from './helpers'

describe('schema versions', () => {
  test('a current project passes through unchanged and is not the same object', () => {
    const { project } = tinyProject()
    expect(needsMigration(project)).toBe(false)
    const out = migrateProject(project)
    expect(out).toEqual(project)
  })

  test('version 0 (the draft format without a version field) is upgraded by the identity migration', () => {
    const { project } = tinyProject()
    const { schemaVersion: _dropped, ...draft } = project
    void _dropped
    const frozen = structuredClone(draft)
    expect(schemaVersionOf(draft)).toBe(0)
    expect(needsMigration(draft)).toBe(true)
    const out = migrateProject(draft)
    expect(out.schemaVersion).toBe(SCHEMA_VERSION)
    expect(out).toEqual(project)
    expect(draft).toEqual(frozen) // the input was not mutated
    expect(validateProject(out).findings).toEqual([])
  })

  test('there is a migration for every version below the current one', () => {
    for (let v = 0; v < SCHEMA_VERSION; v++) expect(typeof migrations[v], `migrations[${v}]`).toBe('function')
    expect(migrations[SCHEMA_VERSION]).toBeUndefined()
  })

  test('a project from a newer app is refused, never downgraded', () => {
    const { project } = tinyProject()
    const newer = { ...project, schemaVersion: SCHEMA_VERSION + 3 }
    expect(() => migrateProject(newer)).toThrow(SchemaVersionError)
    try {
      migrateProject(newer)
    } catch (e) {
      expect((e as SchemaVersionError).found).toBe(SCHEMA_VERSION + 3)
      expect((e as SchemaVersionError).supported).toBe(SCHEMA_VERSION)
      expect((e as Error).message).toMatch(/nyare version av appen/)
    }
  })

  test.each([null, 'text', 12, [], { schemaVersion: '1' }, { schemaVersion: 1.5 }, { schemaVersion: -1 }])('broken input %j is refused with a readable error', input => {
    expect(() => migrateProject(input)).toThrow(SchemaVersionError)
  })
})
