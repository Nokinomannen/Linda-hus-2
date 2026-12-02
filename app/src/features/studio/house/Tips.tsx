// The tips, each shown once: in Hela huset, in the first room, at the first piece she selects, and
// on the first walk (shown by WalkChrome).
// A tip goes when she does what it says, or on "Jag förstår". The words follow the device at the
// moment the tip shows: a finger on a touch screen, the mouse on a laptop.
import type { TipId } from './prefs'
import hs from './house.module.css'

const coarse = () => { try { return !!window.matchMedia?.('(pointer: coarse)').matches } catch { return false } }

export function tipText(id: TipId, piece?: string, pron: 'den' | 'det' = 'den'): string {
  const touch = coarse()
  if (id === 'hus') return touch ? 'Tryck på ett rum för att gå in i det.' : 'Klicka på ett rum för att gå in i det.'
  if (id === 'ga') return touch ? 'Tryck på golvet för att gå dit. Dra med fingret för att titta runt.' : 'Klicka på golvet för att gå dit. Dra med musen för att titta runt.'
  if (id === 'rum') return touch ? 'Dra med fingret för att snurra rummet. Tryck på en möbel för att ändra den.' : 'Dra med musen för att snurra rummet. Klicka på en möbel för att ändra den.'
  // "Dra fåtöljen …"; a piece whose definite form is not known is "den"
  const it = piece || pron
  return touch ? `Dra ${it} med fingret dit du vill ha ${pron}.` : `Dra ${it} med musen dit du vill ha ${pron}.`
}

export function Tip({ id, piece, pron, onDone }: { id: TipId; piece?: string; pron?: 'den' | 'det'; onDone: () => void }) {
  return (
    <div className={`${hs.tip} ${hs.plateBox}${id === 'hus' ? ` ${hs.tipHus}` : ''}`} role="status" id={`tip-${id}`}>
      {id === 'rum' && <span className={hs.finger} aria-hidden="true" />}
      <p>{tipText(id, piece, pron)}</p>
      <button type="button" className={hs.btn} onClick={onDone}>Jag förstår</button>
    </div>
  )
}
