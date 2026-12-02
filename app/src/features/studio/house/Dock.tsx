// The dock: one plate at the bottom centre with the room's actions. "Lägg till möbel" is the one
// primary button. WP3 and WP4 add the dock's other faces (the selected piece, painting, walking);
// until then the selected piece keeps its bar and the dock steps aside for it.
import { Icon } from '../../../engine/ui'
import hs from './house.module.css'

export function Dock({ onAdd, onPaint, onWalk }: { onAdd?: () => void; onPaint?: () => void; onWalk?: () => void }) {
  return (
    <div className={`${hs.dock} ${hs.plateBox}`} role="toolbar" aria-label="Rummet" id="room-dock">
      {onAdd && <button type="button" id="add-furniture" className={`${hs.btn} ${hs.primary}`} onClick={onAdd}><Icon name="plus" size={22} /><span>Lägg till möbel</span></button>}
      {onPaint && <button type="button" id="paint-room-open" className={hs.btn} onClick={onPaint}><Icon name="farg" /><span>Måla rummet</span></button>}
      {onWalk && <button type="button" id="walk-here" className={hs.btn} onClick={onWalk}><Icon name="ga" /><span>Gå runt här</span></button>}
    </div>
  )
}
