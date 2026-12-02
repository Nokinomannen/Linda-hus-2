// The walk's own chrome in the house build (spec 2.8): the four buttons at the bottom right
// (Framåt, Bakåt, Vänd vänster, Vänd höger), the first walk's tip, and the plate "Vill du ändra
// soffan?" where she tapped a piece. Furniture is never changed while walking: "Ja, visa den"
// ends the walk in the piece's room with the piece selected. The top bar ("Sluta gå runt", "Du går
// i köket") and the plan are HouseChrome's.
import { useLayoutEffect, useRef } from 'react'
import { MovePad, type Move } from '../../../engine/Walk'
import { tipText } from './Tips'
import hs from './house.module.css'

/** `name` the piece in a sentence ("soffan"), `it` den or det */
export interface WalkEdit { x: number; y: number; name: string; it: 'den' | 'det'; onYes: () => void; top?: number; foot?: number }

export function WalkChrome({ move, tip, onTipDone, edit, onEditClose }: {
  move: { current: Move }
  /** the first walk's tip is still to be seen */
  tip: boolean
  onTipDone: () => void
  /** a piece she tapped: where (page px) and what */
  edit: WalkEdit | null
  onEditClose: () => void
}) {
  const plate = useRef<HTMLDivElement>(null)
  // the plate is kept inside the picture: above the tap, or under it when there is no room above
  useLayoutEffect(() => {
    const el = plate.current, host = el?.offsetParent as HTMLElement | null
    if (!el || !host || !edit) return
    const hr = host.getBoundingClientRect()
    const W = host.clientWidth, H = host.clientHeight, w = el.offsetWidth, h = el.offsetHeight, m = 12
    // above the piece (its top on screen), so the plate never lies over what she tapped; under its foot when there is no room above
    const x = edit.x - hr.left, y = (edit.top ?? edit.y) - hr.top
    let top = y - h - 16
    if (top < 96) top = (edit.foot ?? edit.y) - hr.top + 16
    el.style.left = `${Math.round(Math.max(m, Math.min(W - w - m, x - w / 2)))}px`
    el.style.top = `${Math.round(Math.max(m, Math.min(H - h - m, top)))}px`
    el.style.visibility = 'visible'
  }, [edit])
  return (
    <>
      <MovePad move={move} buttons={4} classes={{ pad: `${hs.walkPad} ${hs.plateBox}`, btn: hs.btn, arrow: hs.arrow }} />
      {tip && !edit && (
        <div className={`${hs.walkTip} ${hs.plateBox}`} role="note" id="walk-tip">
          <p>{tipText('ga')}</p>
          <button type="button" className={hs.btn} onClick={onTipDone}>Jag förstår</button>
        </div>
      )}
      {edit && (
        <div ref={plate} key={`${edit.x}|${edit.y}`} className={`${hs.walkEdit} ${hs.plateBox}`} style={{ visibility: 'hidden', left: 0, top: 0 }} role="dialog" aria-label={`Vill du ändra ${edit.name}?`}>
          <p>Vill du ändra {edit.name}?</p>
          <button type="button" id="walk-edit" className={`${hs.btn} ${hs.primary}`} onClick={edit.onYes}>Ja, visa {edit.it}</button>
          <button type="button" id="walk-edit-no" className={hs.btn} onClick={onEditClose}>Nej</button>
        </div>
      )}
    </>
  )
}
