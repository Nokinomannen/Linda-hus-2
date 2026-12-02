// An empty room (spec 2.5.1): a calm card low in the picture, above the dock, with the two ways to
// begin: a suggestion for the whole room, or one piece at a time.
import hs from './house.module.css'

export function EmptyRoom({ name, empty = 'tomt', onFurnish, onAdd }: { name: string; /** "tom" or "tomt", as the room's name takes it ("Hallen är tom") */ empty?: string; onFurnish?: () => void; onAdd?: () => void }) {
  const cap = name.charAt(0).toUpperCase() + name.slice(1)
  return (
    <div id="empty-room" className={`${hs.emptyRoom} ${hs.plateBox}`} role="group" aria-label={`${cap} är ${empty}`}>
      <p>{cap} är {empty}.</p>
      <span className={hs.emptyBtns}>
        {onFurnish && <button type="button" id="empty-furnish" className={`${hs.btn} ${hs.primary}`} onClick={onFurnish}>Möblera {name} åt mig</button>}
        {onAdd && <button type="button" id="empty-add" className={hs.btn} onClick={onAdd}>Lägg till en möbel</button>}
      </span>
    </div>
  )
}
