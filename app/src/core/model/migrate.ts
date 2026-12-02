// Schema versions. A stored project is upgraded step by step when it is read; it is always
// written in the current version. A project from a newer app is refused, never downgraded.
//
// Bump SCHEMA_VERSION only for renames, removals and changes of meaning (units, frames).
// A new optional field needs no bump: readers ignore fields they do not know and writers keep them.
import { SCHEMA_VERSION, type HouseProject } from './types'

/** Upgrades a project from the version it is keyed under to the next one. Must not mutate its input. */
export type Migration = (project: Record<string, unknown>) => Record<string, unknown>

/**
 * migrations[n] turns version n into version n + 1.
 *
 * Version 0 is the draft format from before the first release: the same shape as version 1 but
 * without the schemaVersion field. Its migration is the identity, and it is here so the
 * machinery is exercised from day one. To add version 2: write migrations[1] and raise
 * SCHEMA_VERSION in types.ts (see README.md, "How to add a field").
 */
export const migrations: Record<number, Migration> = {
  0: project => ({ ...project }),
}

export class SchemaVersionError extends Error {
  constructor(
    message: string,
    /** the version found in the data */
    public readonly found: number,
    /** the version this app writes */
    public readonly supported: number,
  ) {
    super(message)
    this.name = 'SchemaVersionError'
  }
}

/** The version a stored project claims. A project without the field is version 0. */
export function schemaVersionOf(data: unknown): number {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new SchemaVersionError('Projektet går inte att läsa: filen innehåller inget projekt.', NaN, SCHEMA_VERSION)
  }
  const v = (data as { schemaVersion?: unknown }).schemaVersion
  if (v === undefined) return 0
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) {
    throw new SchemaVersionError('Projektet går inte att läsa: versionsnumret är trasigt.', NaN, SCHEMA_VERSION)
  }
  return v
}

export const needsMigration = (data: unknown): boolean => schemaVersionOf(data) < SCHEMA_VERSION

/**
 * Bring stored data up to the current schema version. Returns a new object; the input is left
 * as it was. Throws SchemaVersionError (with a Swedish message) for data from a newer app or
 * for a version with no migration. Run validateProject on the result before using it.
 */
export function migrateProject(data: unknown): HouseProject {
  let version = schemaVersionOf(data)
  if (version > SCHEMA_VERSION) {
    throw new SchemaVersionError(
      'Projektet är sparat med en nyare version av appen. Ladda om sidan för att få den senaste versionen.',
      version,
      SCHEMA_VERSION,
    )
  }
  let project = data as Record<string, unknown>
  while (version < SCHEMA_VERSION) {
    const step = migrations[version]
    if (!step) {
      throw new SchemaVersionError(`Projektet är sparat i ett format (version ${version}) som inte längre går att öppna.`, version, SCHEMA_VERSION)
    }
    project = step(project)
    version += 1
    project = { ...project, schemaVersion: version }
  }
  return project as unknown as HouseProject
}
