// The first open: the house from outside, and one card. "Öppna huset" lifts the roof and the
// upper floor away and glides into Hela huset.
import hs from './house.module.css'

export function Welcome({ onOpen }: { onOpen: () => void }) {
  return (
    <div className={`${hs.welcome} ${hs.plateBox}`} role="dialog" aria-label="Välkommen hem" id="welcome">
      <h2>Välkommen hem</h2>
      <p>Här kan du möblera huset och pröva färger. Inget du gör går sönder, allt kan ångras.</p>
      <button type="button" id="welcome-open" className={`${hs.btn} ${hs.primary}`} onClick={onOpen}>Öppna huset</button>
    </div>
  )
}
