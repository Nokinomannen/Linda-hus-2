// The names the panels show for rooms and floors. The product shows the names in the data; the
// house build gives its rooms names of its own (features/studio/house/roomNames) and provides them
// here, so every panel shows the same name for the same room. Data names stay the keys everywhere.
import { createContext, useContext } from 'react'

export interface RoomNaming {
  /** a room's name as a heading or an option ("Köket") */
  room: (name: string) => string
  /** the same inside a sentence ("hamnar den i köket") */
  inSentence: (name: string) => string
  /** a floor's name as a group heading */
  floor: (name: string) => string
}

const same = (n: string) => n
/** The data's own names: what the product shows. */
export const PLAIN_NAMING: RoomNaming = { room: same, inSentence: same, floor: same }

export const RoomNamingContext = createContext<RoomNaming>(PLAIN_NAMING)
export const useRoomNaming = () => useContext(RoomNamingContext)

/** Several rooms in one phrase, as paintSpaceAt words it: "köket, matsalen och vardagsrummet". */
export function roomsPhrase(names: readonly string[], one: (n: string) => string): string {
  const shown = names.map(one)
  return shown.length > 1 ? `${shown.slice(0, -1).join(', ')} och ${shown[shown.length - 1]}` : shown[0] ?? ''
}
