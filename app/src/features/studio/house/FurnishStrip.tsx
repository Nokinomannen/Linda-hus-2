// After "Möblera åt mig" (spec 2.5.5): the dock asks "Gillar du förslaget?" with Behåll, Visa ett
// annat (the next suggestion in place of this one), Annan stil (the six styles) and Ångra, which
// takes the whole suggestion back in one step.
import { useState } from 'react'
import { STYLE_LIST, type StyleId } from '../catalog'
import hs from './house.module.css'

export function FurnishStrip({ style, onKeep, onNext, onStyle, onUndo, onHeight }: {
  style: StyleId
  onKeep: () => void
  onNext: () => void
  onStyle: (s: StyleId) => void
  onUndo: () => void
  onHeight?: (px: number) => void
}) {
  const [styles, setStyles] = useState(false)
  return (
    <div id="furnish-strip" className={`${hs.furnishStrip} ${hs.plateBox}`} role="toolbar" aria-label="Gillar du förslaget?"
      ref={e => { if (e) onHeight?.(e.offsetHeight) }}>
      {styles && (
        <div id="style-pick" className={`${hs.stylePick} ${hs.plateBox}`} role="group" aria-label="Annan stil">
          {STYLE_LIST.map(s => (
            <button key={s.id} type="button" data-style={s.id} className={hs.btn} aria-pressed={s.id === style} onClick={() => { setStyles(false); onStyle(s.id) }}>{s.name}</button>
          ))}
        </div>
      )}
      <strong className={hs.stripQ}>Gillar du förslaget?</strong>
      <button type="button" id="furnish-keep" className={`${hs.btn} ${hs.olive}`} onClick={onKeep}>Behåll</button>
      <button type="button" id="furnish-next" className={hs.btn} onClick={onNext}>Visa ett annat</button>
      <button type="button" id="furnish-other-style" className={hs.btn} aria-expanded={styles} onClick={() => setStyles(x => !x)}>Annan stil</button>
      <button type="button" id="furnish-undo" className={hs.btn} onClick={onUndo}>Ångra</button>
    </div>
  )
}
