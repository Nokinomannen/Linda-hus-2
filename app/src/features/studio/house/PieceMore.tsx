// The selected piece's "Mer" (spec 2.5.4): a short list that opens upward from the button. The only
// "Mer" in the house build. A tap outside it, or Esc, closes it.
import { useEffect, useRef } from 'react'
import { Icon } from '../../../engine/ui'
import hs from './house.module.css'

export function PieceMore({ onCopy, onNudge, onTurn, onMoveToRoom, onResize, onClose }: { onCopy: () => void; onNudge: () => void; onTurn: () => void; onMoveToRoom?: () => void; /** "Ändra måtten": a piece of her own measures only */ onResize?: () => void; onClose: () => void }) {
  const el = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    el.current?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close.current() } }
    // a press anywhere else closes it (the Mer button toggles it itself)
    const down = (e: PointerEvent) => { const t = e.target as Element | null; if (!el.current?.contains(t) && !t?.closest?.('#sel-more')) close.current() }
    window.addEventListener('keydown', key, true)
    window.addEventListener('pointerdown', down, true)
    return () => { window.removeEventListener('keydown', key, true); window.removeEventListener('pointerdown', down, true) }
  }, [])
  return (
    <div ref={el} id="piece-more" className={`${hs.pieceMore} ${hs.plateBox}`} role="menu" aria-label="Mer">
      <button type="button" role="menuitem" id="sel-copy" className={hs.btn} onClick={onCopy}><Icon name="kopia" /><span>En till likadan</span></button>
      <button type="button" role="menuitem" id="sel-nudge" className={hs.btn} onClick={onNudge}><Icon name="flytta" /><span>Flytta lite</span></button>
      <button type="button" role="menuitem" id="sel-fine-turn" className={hs.btn} onClick={onTurn}><Icon name="vridV" /><span>Vrid lite</span></button>
      {onResize && <button type="button" role="menuitem" id="sel-resize" className={hs.btn} onClick={onResize}><Icon name="mat" /><span>Ändra måtten</span></button>}
      {onMoveToRoom && <button type="button" role="menuitem" id="sel-move-to-room" className={hs.btn} onClick={onMoveToRoom}><Icon name="rum" /><span>Flytta till ett annat rum</span></button>}
    </div>
  )
}
