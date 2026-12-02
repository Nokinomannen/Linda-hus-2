// Regenerates the anonymised sample house from the private reference data.
//
//   cd app && npx tsx ../tools/convert-referenshus.ts [--data <dir>] [--out <file>] [--site full|plot|none] [--check]
//
// --data   folder with model.json, walls.json, rooms.json, fixtures.json, exterior.json, site.json,
//          tillagg.json. Default: the first of data/ and testdata/privat/referenshus/data/ that exists.
// --out    default app/src/samples/exempelhus/project.json
// --site   full (default): plot and surroundings. plot: the plot only. none: no site.
// --check  do not write; exit 1 when the file on disk differs from what would be written.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { validateProject } from '../app/src/core/model/index'
import { serializeProject } from './lib/serialize'
import { convertReferenshus, type ConvertOptions, type ReferenshusSource } from './referenshus/convert'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export const DATA_DIR_CANDIDATES = ['data', 'testdata/privat/referenshus/data']

export function findDataDir(root = repo): string | null {
  for (const c of DATA_DIR_CANDIDATES) if (existsSync(join(root, c, 'walls.json'))) return join(root, c)
  return null
}

export function readSource(dir: string): ReferenshusSource {
  const read = <T>(name: string, optional = false): T | null => {
    const file = join(dir, `${name}.json`)
    if (!existsSync(file)) {
      if (optional) return null
      throw new Error(`Missing ${file}`)
    }
    return JSON.parse(readFileSync(file, 'utf8')) as T
  }
  return {
    model: read('model')!,
    walls: read('walls')!,
    rooms: read('rooms')!,
    exterior: read('exterior')!,
    fixtures: read('fixtures', true),
    site: read('site', true),
    tillagg: read('tillagg', true),
  } as ReferenshusSource
}

function main(argv: string[]) {
  const arg = (name: string) => {
    const i = argv.indexOf(`--${name}`)
    return i >= 0 ? argv[i + 1] : undefined
  }
  const dataDir = arg('data') ? resolve(arg('data')!) : findDataDir()
  if (!dataDir) throw new Error(`No data folder found. Looked in ${DATA_DIR_CANDIDATES.join(', ')}. Pass --data <dir>.`)
  const out = resolve(arg('out') ?? join(repo, 'app/src/samples/exempelhus/project.json'))
  const site = (arg('site') ?? 'full') as ConvertOptions['site']

  const project = convertReferenshus(readSource(dataDir), { site })
  const result = validateProject(project)
  for (const f of result.findings) if (f.severity !== 'info') console.log(`${f.severity}: ${f.code}: ${f.message}`)
  if (!result.ok) throw new Error(`The converted project has ${result.errors.length} errors; nothing written.`)

  const text = serializeProject(project)
  if (argv.includes('--check')) {
    const same = existsSync(out) && readFileSync(out, 'utf8') === text
    console.log(same ? `${out} is up to date` : `${out} differs from the converter's output`)
    process.exit(same ? 0 : 1)
  }
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, text)
  const house = project.model!.house
  console.log(`Wrote ${out}`)
  console.log(house.levels.map(l => `${l.name}: ${l.walls.length} walls, ${l.openings.length} openings, ${l.rooms.length} rooms, ${l.fixtures.length} fittings`).join('\n'))
  console.log(`${result.warnings.length} warnings, ${result.infos.length} notes`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2))
