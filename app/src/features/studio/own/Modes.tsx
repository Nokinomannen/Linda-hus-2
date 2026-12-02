// "Som på bilderna" and "Tomt hus": the two furnishings that come with the house, as two buttons
// side by side. The one her furniture is right now is marked; when she has made it her own, neither
// is. In Hela huset they sit at the foot of the list, in Inställningar under "Dina möbler".
import type { Furnishing } from '../design/modes'
import hs from '../house/house.module.css'
import os from './own.module.css'

export function Modes({ id, furnishing, onListing, onEmpty, label = 'Möbleringen' }: { id: string; furnishing: Furnishing; onListing: () => void; onEmpty: () => void; label?: string }) {
  return (
    <div className={os.modesRow} id={id} data-furnishing={furnishing}>
      <span className={os.modesLabel} id={`${id}-label`}>{label}</span>
      <div className={os.modes} role="group" aria-labelledby={`${id}-label`}>
        <button type="button" id={`${id}-listing`} className={hs.btn} aria-pressed={furnishing === 'bilderna'} onClick={onListing}>Som på bilderna</button>
        <button type="button" id={`${id}-empty`} className={hs.btn} aria-pressed={furnishing === 'tomt'} onClick={onEmpty}>Tomt hus</button>
      </div>
    </div>
  )
}
