// "Spara en kopia" and "Hämta en kopia": her furnishing as one file she can keep anywhere, and
// read back into the same house.
//
// The file is JSON with a version number (`schema`). An older file is read and lifted to the
// newest shape, step by step (MIGRATIONS); a file from a newer version of the app, a file of
// another house and a file that is not one of ours are refused, each with its own reason, so the
// page can say what was wrong.
//
//   schema 1   what the app wrote before this module: the studio's own working copy,
//              { name, created, project, state }. `project` is the house. It holds no Idea, so the
//              caller hands in `fromState`, which turns that working copy into one.
//   schema 2   { format: 'huset-moblering', schema: 2, house, modelRev, savedAt, idea }
//              `idea` is the Idea of core/model: furniture, colours and the garden by stable ids.
//
// Pure TypeScript.
import type { Idea, ISOTime } from '../model'

export const COPY_FORMAT = 'huset-moblering'
export const COPY_SCHEMA = 2
/** The name the file is offered under. */
export const COPY_FILENAME = 'min-moblering.json'

export interface HouseCopy {
  format: typeof COPY_FORMAT
  schema: typeof COPY_SCHEMA
  /** the house it was made in (the sample's id) */
  house: string
  /** the revision of the house's model it was made against */
  modelRev: number
  savedAt: ISOTime
  idea: Idea
}

/** Why a file was not taken. */
export type CopyRefusal =
  /** not JSON, or not a file of ours */
  | 'unreadable'
  /** a furnishing of another house */
  | 'other_house'
  /** written by a newer version of the app than this one */
  | 'newer'

export type ReadCopy = { ok: true; copy: HouseCopy; /** the schema the file had */ from: number } | { ok: false; reason: CopyRefusal }

export interface ReadCopyOptions {
  /** the house the file must belong to */
  house: string
  /** checks and completes an idea (features/studio/design/houseSave `readIdea`); null refuses it */
  readIdea: (raw: unknown) => Idea | null
  /** schema 1 only: the studio's working copy as an Idea; absent or null refuses the file */
  fromState?: (state: unknown, name: string) => Idea | null
  /** the model revision to write into a file that has none */
  modelRev?: number
  now?: () => ISOTime
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const isStr = (v: unknown): v is string => typeof v === 'string'

/** The copy of an idea, ready to be written to a file. The locked base is never a copy of hers: its mark is dropped. */
export function makeCopy(house: string, idea: Idea, modelRev: number, now: ISOTime = new Date().toISOString()): HouseCopy {
  const clean = JSON.parse(JSON.stringify(idea)) as Idea
  delete clean.base
  return { format: COPY_FORMAT, schema: COPY_SCHEMA, house, modelRev, savedAt: now, idea: clean }
}

export const copyText = (c: HouseCopy) => JSON.stringify(c, null, 1)

/** The schema of a parsed file: its own number, 1 for the shape without one, 0 for anything else. */
function schemaOf(v: Record<string, unknown>): number {
  if (typeof v.schema === 'number' && Number.isInteger(v.schema) && v.schema >= 1) return v.schema
  if (isObj(v.state) && isStr(v.project)) return 1
  return 0
}

/** One step up, per schema: from the file as it was to the next shape. A step that cannot be taken gives null. */
const MIGRATIONS: Record<number, (v: Record<string, unknown>, o: ReadCopyOptions) => Record<string, unknown> | null> = {
  1: (v, o) => {
    const idea = o.fromState?.(v.state, isStr(v.name) ? v.name : 'Mitt hus') ?? null
    if (!idea) return null
    return { format: COPY_FORMAT, schema: 2, house: v.project, modelRev: o.modelRev ?? idea.modelRev ?? 0, savedAt: (o.now ?? (() => new Date().toISOString()))(), idea }
  },
}

/** A file's text as a copy of this house's furnishing, lifted to the newest schema; or why it is not one. */
export function readCopy(text: string, o: ReadCopyOptions): ReadCopy {
  let v: unknown
  try { v = JSON.parse(text) } catch { return { ok: false, reason: 'unreadable' } }
  if (!isObj(v)) return { ok: false, reason: 'unreadable' }
  const from = schemaOf(v)
  if (from === 0) return { ok: false, reason: 'unreadable' }
  if (from > COPY_SCHEMA) return { ok: false, reason: 'newer' }
  // the house first: a file of another house is said to be that, whatever else is wrong with it
  const house = from === 1 ? v.project : v.house
  if (isStr(house) && house !== o.house) return { ok: false, reason: 'other_house' }
  let cur: Record<string, unknown> | null = v
  for (let s = from; s < COPY_SCHEMA && cur; s++) cur = MIGRATIONS[s]?.(cur, o) ?? null
  if (!cur || cur.format !== COPY_FORMAT || !isStr(cur.house)) return { ok: false, reason: 'unreadable' }
  if (cur.house !== o.house) return { ok: false, reason: 'other_house' }
  const idea = o.readIdea(cur.idea)
  if (!idea) return { ok: false, reason: 'unreadable' }
  return {
    ok: true, from,
    copy: { format: COPY_FORMAT, schema: COPY_SCHEMA, house: cur.house, modelRev: typeof cur.modelRev === 'number' ? cur.modelRev : idea.modelRev ?? 0, savedAt: isStr(cur.savedAt) ? cur.savedAt : idea.updatedAt, idea },
  }
}

/** What she reads when a file was not taken. */
export function refusalText(r: CopyRefusal): string {
  if (r === 'other_house') return 'Den här kopian hör till ett annat hus, så den går inte att hämta här.'
  if (r === 'newer') return 'Den här kopian är sparad med en nyare version av huset. Öppna huset på nytt och försök igen.'
  return 'Det gick inte att läsa kopian. Välj en kopia som du har sparat härifrån.'
}
