// The view pod, bottom right: "Snurra" left and right (45° each), "Zooma" closer and further, and
// in a room "Ovanifrån", a toggle that says its state. Every gesture has its button here.
import { Icon } from '../../../engine/ui'
import hs from './house.module.css'

const Minus = () => <svg className="icon" width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true"><path d="M5 12h14" /></svg>

export function ViewPod({ onTurn, onZoom, top, onTop }: {
  onTurn: (deg: number) => void
  /** a factor of the distance: under 1 is closer */
  onZoom: (factor: number) => void
  /** Ovanifrån, in a room only (undefined: not offered) */
  top?: boolean
  onTop?: () => void
}) {
  return (
    <div className={hs.pod} role="group" aria-label="Bilden">
      {onTop && <button type="button" id="top-view" className={hs.btn} aria-pressed={!!top} onClick={onTop}>Ovanifrån</button>}
      <div className={hs.podRow} role="group" aria-label="Snurra">
        <span className={hs.podLabel} aria-hidden="true">Snurra</span>
        <button type="button" id="turn-left" className={`${hs.btn} ${hs.icon}`} aria-label="Snurra åt vänster" onClick={() => onTurn(45)}><Icon name="vridV" size={24} /></button>
        <button type="button" id="turn-right" className={`${hs.btn} ${hs.icon}`} aria-label="Snurra åt höger" onClick={() => onTurn(-45)}><Icon name="vridH" size={24} /></button>
      </div>
      <div className={hs.podRow} role="group" aria-label="Zooma">
        <span className={hs.podLabel} aria-hidden="true">Zooma</span>
        <button type="button" id="zoom-in" className={`${hs.btn} ${hs.icon}`} aria-label="Närmare" onClick={() => onZoom(0.85)}><Icon name="plus" size={24} /></button>
        <button type="button" id="zoom-out" className={`${hs.btn} ${hs.icon}`} aria-label="Längre bort" onClick={() => onZoom(1 / 0.85)}><Minus /></button>
      </div>
    </div>
  )
}
