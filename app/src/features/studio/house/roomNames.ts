// The names the house build shows for its rooms, in the definite form she would use herself
// ("Köket", "Stora sovrummet"). Keyed by the room's name in the data, which stays as it is: paint,
// floors and furniture refer to rooms by that name. Correct a name here and it changes everywhere
// in the house build. A room missing here is shown by its data name.
import type { RoomNaming } from '../../../engine/roomNaming'

// These are the names of the house this studio was first made for: replace them with our rooms.
const NAMES: Record<string, string> = {
  'Entréhall': 'Hallen',
  'Förråd under trappan': 'Förrådet under trappan',
  'Vardagsrum': 'Vardagsrummet',
  'Kök': 'Köket',
  'Badrum': 'Badrummet',
  'Matsal': 'Matsalen',
  'Sovrum 2': 'Stora sovrummet',
  'Sovrum 1': 'Sovrummet mot sjön',
  'Sovrum 3': 'Lilla sovrummet',
  'Sovrum 4 (flygeln)': 'Sovrummet i flygeln',
  'Klädkammare': 'Klädkammaren',
  'Hall uppe': 'Hallen uppe',
  'Badrum uppe': 'Badrummet uppe',
  'Badrum flygeln': 'Badrummet i flygeln',
  // not a room of the drawing: the place outside the house build focuses like one (engine/terrace)
  'Terrassen': 'Terrassen',
}

/** The name she sees for a room. */
export const roomDisplayName = (name: string) => NAMES[name] ?? name

/**
 * The same inside a sentence ("Gå till köket"): lower case first, unless it starts with a name of
 * its own. A name the house itself gives in the definite form ("Vardagsrummet", "Hallen vid
 * verandan", "Tv-rummet") is a common noun too; "Annas rum" keeps its capital.
 */
export function roomInSentence(name: string) {
  const d = roomDisplayName(name)
  const first = d.split(/\s+/)[0] ?? ''
  const definite = /^[A-ZÅÄÖ][a-zåäö-]*(et|en|an|rna)$/.test(first)
  return NAMES[name] || definite ? d.charAt(0).toLowerCase() + d.slice(1) : d
}

/** Words before a room's own noun that are not it: "Stora sovrummet", "Lilla sovrummet". */
const LEADING = new Set(['stora', 'lilla', 'övre', 'nedre', 'gamla', 'nya'])
/**
 * Whether a room's name is an ett-word: "Köket är tomt", where "Hallen är tom". Read from the
 * definite form she sees: its noun ending in -et ("köket", "förrådet under trappan") is neuter, one
 * in -en or -n ("hallen", "matsalen") is not. A name with no definite ending ("Kök", "Rum") counts
 * as neuter, as most Swedish room words are.
 */
export function roomNeuter(name: string): boolean {
  const words = roomDisplayName(name).trim().toLowerCase().split(/\s+/).filter(Boolean)
  const noun = words.find(w => !LEADING.has(w)) ?? words[0] ?? ''
  if (/et$/.test(noun)) return true
  if (/(en|n)$/.test(noun)) return false
  return true
}
/** An adjective agreeing with a room: `roomAgree('Entréhall', 'tom', 'tomt')` is "tom". */
export const roomAgree = (name: string, common: string, neuter: string) => (roomNeuter(name) ? neuter : common)

/** A floor's name without the words in brackets after it ("Bottenvåning (piano terra)" is "Bottenvåning"). */
export const floorDisplayName = (name: string) => name.replace(/\s*\([^)]*\)\s*$/, '') || name

/** The house build's names for every panel (engine/roomNaming). */
export const HOUSE_NAMING: RoomNaming = { room: roomDisplayName, inSentence: roomInSentence, floor: floorDisplayName }
