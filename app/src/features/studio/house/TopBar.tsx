// The top band: the way back ("‹ Hela huset", or "Sluta gå runt" while walking) with Ångra under
// it, the name of the room in the middle, and "Byt rum" and "Inställningar" on the right. Ångra is
// always in the same corner; Gör om only shows when there is something to bring back.
import { useLayoutEffect, useRef } from 'react'
import { Icon } from '../../../engine/ui'
import hs from './house.module.css'

/** The smallest the room's name is made to fit its box, against its own size. */
const MIN_FIT = 0.7

/**
 * Keeps a name whole in its box: when a word is wider than the box (a long name in portrait with
 * Större text), the name is made a step smaller until it fits, rather than broken in the middle.
 */
function useFitName(text: string | undefined) {
  const ref = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const fit = () => {
      let f = 1
      el.style.setProperty('--fit', '1')
      while (el.scrollWidth > el.clientWidth + 1 && f > MIN_FIT) {
        f = Math.round((f - 0.05) * 100) / 100
        el.style.setProperty('--fit', String(f))
      }
      el.dataset.fit = String(f)
    }
    fit()
    // the box changes with the window, a sheet beside it and Större text
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit)
    if (el.parentElement) ro?.observe(el.parentElement)
    window.addEventListener('resize', fit)
    return () => { ro?.disconnect(); window.removeEventListener('resize', fit) }
  }, [text])
  return ref
}

export function TopBar({ back, onBack, title, sub, canUndo, canRedo, onUndo, onRedo, onRooms, onSettings, touch }: {
  /** the button back: Hela huset from a room, Sluta gå runt while walking; null in Hela huset */
  back: 'hus' | 'walk' | null
  onBack: () => void
  /** the heading: the room's name, and its second line */
  title?: string
  sub?: string
  canUndo: boolean
  canRedo: boolean
  onUndo: () => void
  onRedo: () => void
  /** "Byt rum", in a room */
  onRooms?: () => void
  onSettings: () => void
  touch: boolean
}) {
  const name = useFitName(title)
  return (
    <>
      <div className={hs.topLeft}>
        {back === 'hus' && <button type="button" id="room-back" className={hs.btn} onClick={onBack}><span aria-hidden="true">‹</span><span>Hela huset</span></button>}
        {back === 'walk' && <button type="button" id="walk-exit" className={hs.btn} onClick={onBack}><Icon name="ut" /><span>Sluta gå runt</span></button>}
        <div className={hs.row} role="group" aria-label="Ångra">
          <button type="button" id="canvas-undo" className={hs.btn} onClick={onUndo} disabled={!canUndo} title={touch ? 'Ångra' : 'Ångra (Ctrl+Z)'}><Icon name="undo" /><span>Ångra</span></button>
          {canRedo && <button type="button" id="canvas-redo" className={hs.btn} onClick={onRedo} title={touch ? 'Gör om' : 'Gör om (Ctrl+Shift+Z)'}><Icon name="redo" /><span>Gör om</span></button>}
        </div>
      </div>
      {title && (
        <div id="room-title" className={`${hs.title} ${hs.plateBox}`} aria-live="polite">
          <strong ref={name}>{title}</strong>
          {sub && <span>{sub}</span>}
        </div>
      )}
      <div className={hs.topRight}>
        {onRooms && <button type="button" id="room-switch" className={hs.btn} onClick={onRooms}><Icon name="rum" /><span>Byt rum</span></button>}
        <button type="button" id="settings-open" className={hs.btn} onClick={onSettings} aria-label="Inställningar"><Icon name="fler" /><span>Inställningar</span></button>
      </div>
    </>
  )
}
