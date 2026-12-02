// The selection dock (spec 2.5.4): when she selects a piece the room's dock turns into that piece's
// actions. Row 1 names the piece ("Fåtöljen"), says its size in words, gives one hint and has Klar
// at the right. Row 2 has Vrid, Byt, Färg and Mer, then a gap and Ta bort. Byt, Färg, "Flytta lite"
// and "Vrid lite" turn row 2 into their own row, with Klar to come back. Mer opens a small list
// upward (PieceMore). Studio.tsx owns the piece and the edits; this lays them out. The buttons' ids
// follow the WP3 criteria (#sel-turn ...); the old context bar's ids (spec section 3) are kept as
// `data-ctx`, so either names the same button.
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react'
import { Icon } from '../../../engine/ui'
import { PieceMore } from './PieceMore'
import hs from './house.module.css'

export type SelRow = 'main' | 'swap' | 'colour' | 'nudge' | 'turn'
export type NudgeDir = 'left' | 'far' | 'near' | 'right'
export interface ColourSet { id: 'fabric' | 'paint' | 'wood'; label: string; options: { v: string; label: string; swatch: string }[]; value?: string }

export interface SelectionDockProps {
  title: string
  /** the piece in a sentence: "fåtöljen" (or "den") */
  it: string
  size: string
  hint: string
  portrait: boolean
  row: SelRow
  setRow: (r: SelRow) => void
  onDone: () => void
  onTurn: () => void
  onRemove: () => void
  /** the Byt row's tiles (SwapStrip); none: the piece has nothing to swap for */
  swap?: ReactNode
  /** the colours the piece takes, by kind (Tyg, Färg, Trä); empty: no Färg */
  colours: ColourSet[]
  onColour: (kind: ColourSet['id'], value: string) => void
  onColourReset: () => void
  /** "Samma färg på alla stolar i köket", when the room has more of the same piece */
  colourAll?: { label: string; run: () => void }
  onCopy: () => void
  /** "Flytta till ett annat rum"; none on the terrace (a garden thing stays outside) */
  onMoveToRoom?: () => void
  /** "Ändra måtten", for a piece of her own measures */
  onResize?: () => void
  onNudge: (d: NudgeDir) => void
  onTurnBy: (deg: number) => void
  /** the dock's height, for the lens shift and the plan and pod above it */
  onHeight?: (px: number) => void
  /** Mer is open */
  more: boolean
  setMore: (v: boolean | ((v: boolean) => boolean)) => void
}

/**
 * A button that acts once on press, and again every 150 ms while it is held (Flytta lite, Vrid
 * lite). One tap is always exactly one step, however slow the picture is: the next step waits
 * until the picture has shown the last one, and a timer that comes late (the page was busy
 * drawing) first lets a lift that may be waiting through before it checks that the finger is
 * still down.
 */
function Hold({ id, label, aria, icon, run }: { id: string; label: string; aria?: string; icon?: Parameters<typeof Icon>[0]['name']; run: () => void }) {
  const st = useRef<{ down: boolean; t: ReturnType<typeof setTimeout> | null; raf: number }>({ down: false, t: null, raf: 0 })
  const fn = useRef(run)
  fn.current = run
  const stop = () => { const s = st.current; s.down = false; if (s.t) clearTimeout(s.t); if (s.raf) cancelAnimationFrame(s.raf); s.t = null; s.raf = 0 }
  useEffect(() => {
    // a lift anywhere ends the hold (a finger that slid off the button too)
    const up = () => stop()
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', up, true)
    window.addEventListener('blur', up)
    return () => { stop(); window.removeEventListener('pointerup', up, true); window.removeEventListener('pointercancel', up, true); window.removeEventListener('blur', up) }
  }, [])
  /** The next step, `ms` after the picture has shown this one, if the button is still held then. */
  const next = (ms: number) => {
    const s = st.current
    s.raf = requestAnimationFrame(() => {
      s.raf = requestAnimationFrame(() => {
        s.raf = 0
        let due = performance.now() + ms
        const check = () => {
          s.t = null
          if (!s.down) return
          // late: the page was busy, and the lift may still be waiting its turn
          if (performance.now() - due > 60) { due = performance.now() + 16; s.t = setTimeout(check, 16); return }
          fn.current()
          next(150)
        }
        s.t = setTimeout(check, ms)
      })
    })
  }
  const down = (e: RPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return
    stop()
    st.current.down = true
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* not offered */ }
    fn.current()
    next(400)
  }
  return (
    <button type="button" id={id} className={`${hs.btn} ${hs.big}`} aria-label={aria} onPointerDown={down} onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}
      onClick={e => { if (e.detail === 0) fn.current() }} onContextMenu={e => e.preventDefault()}>
      {icon && <Icon name={icon} />}<span>{label}</span>
    </button>
  )
}

/** A small list that opens upward from its button (Fler färger); a press elsewhere, or Esc, closes it. */
export function Popover({ id, label, className, onClose, toggle, children }: { id: string; label: string; className?: string; onClose: () => void; toggle: string; children: ReactNode }) {
  const el = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close.current() } }
    const down = (e: PointerEvent) => { const t = e.target as Element | null; if (!el.current?.contains(t) && !t?.closest?.(toggle)) close.current() }
    window.addEventListener('keydown', key, true)
    window.addEventListener('pointerdown', down, true)
    return () => { window.removeEventListener('keydown', key, true); window.removeEventListener('pointerdown', down, true) }
  }, [toggle])
  return <div ref={el} id={id} className={`${hs.pieceMore} ${hs.plateBox} ${className ?? ''}`} role="menu" aria-label={label}>{children}</div>
}

export function SelectionDock(p: SelectionDockProps) {
  const el = useRef<HTMLDivElement>(null)
  const { more, setMore } = p
  const [kind, setKind] = useState<ColourSet['id'] | null>(null)
  const [extra, setExtra] = useState(false)
  useEffect(() => { if (p.row !== 'main') setMore(false); if (p.row !== 'colour') setExtra(false) }, [p.row]) // eslint-disable-line react-hooks/exhaustive-deps
  const height = useRef(p.onHeight)
  height.current = p.onHeight
  useLayoutEffect(() => {
    const e = el.current
    if (!e) return
    const report = () => height.current?.(Math.round(e.offsetHeight))
    report()
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(report)
    ro?.observe(e)
    return () => { ro?.disconnect(); height.current?.(0) }
  }, [])
  const set = p.colours.find(c => c.id === kind) ?? p.colours[0]
  const remove = <button type="button" id="sel-remove" data-ctx="ctx-remove" className={`${hs.btn} ${hs.danger}`} onClick={p.onRemove}><Icon name="bort" /><span>Ta bort</span></button>
  // one Klar, always in the same place: it lets go of the piece, or in Byt, Färg, Flytta lite and Vrid lite brings the piece's actions back
  const done = p.row === 'main'
    ? <button type="button" id="sel-done" data-ctx="ctx-done" className={`${hs.btn} ${hs.olive} ${hs.done}`} onClick={p.onDone}><Icon name="klar" /><span>Klar</span></button>
    : <button type="button" id="row-done" className={`${hs.btn} ${hs.olive} ${hs.done}`} onClick={() => p.setRow('main')}><Icon name="klar" /><span>Klar</span></button>

  // Färg: Tyg │ Trä and "Fler färger" never scroll away; in portrait they sit in row 1, where Ta bort is otherwise
  const colourRow = p.row === 'colour' && !!set
  const kinds = colourRow && p.colours.length > 1 ? (
    <span className={hs.seg} role="group" aria-label="Vad ska få färg">
      {p.colours.map(c => <button key={c.id} type="button" id={`colour-kind-${c.id}`} className={hs.btn} aria-pressed={c.id === set.id} onClick={() => setKind(c.id)}>{c.label}</button>)}
    </span>
  ) : null
  // Egen färg and Standard open above the button, as Mer does, so nothing turns up out of sight
  const moreColours = colourRow ? (
    <span className={hs.moreAt}>
      <button type="button" id="colour-more" className={`${hs.btn} ${hs.quietBtn}`} aria-expanded={extra} aria-haspopup="menu" onClick={() => setExtra(x => !x)}>Fler färger</button>
      {extra && (
        <Popover id="colour-extra" label="Fler färger" className={hs.colourMore} onClose={() => setExtra(false)} toggle="#colour-more">
          {set.id !== 'wood' && (
            <label className={`${hs.btn} ${hs.own}`}>
              <span>Egen färg</span>
              <input type="color" aria-label="Egen färg" value={/^#[0-9a-f]{6}$/i.test(set.value ?? '') ? set.value : '#b3ab9e'} onChange={e => p.onColour(set.id, e.target.value)} />
            </label>
          )}
          <button type="button" id="colour-default" className={hs.btn} onClick={() => { setExtra(false); p.onColourReset() }}>Standard</button>
        </Popover>
      )}
    </span>
  ) : null
  const colourAll = colourRow && p.colourAll ? <button type="button" id="colour-all" className={`${hs.btn} ${hs.quiet}`} onClick={p.colourAll.run}>{p.colourAll.label}</button> : null

  return (
    <div ref={el} id="sel-dock" className={`${hs.selDock} ${hs.plateBox}`} role="toolbar" aria-label={`${p.title}: vad vill du göra?`} data-row={p.row}>
      <div className={hs.selHead}>
        <strong className={hs.selName}>{p.title}</strong>
        {!(p.portrait && colourRow) && <span className={hs.selSize}>{p.size}</span>}
        {!p.portrait && <span className={hs.selHint} id="sel-hint" role="status">{p.hint}</span>}
        {!p.portrait && colourRow && colourAll}
        {p.portrait && p.row === 'main' && <>{remove}<span className={hs.divider} aria-hidden="true" /></>}
        {p.portrait && colourRow && <><span className={hs.gap} aria-hidden="true" />{kinds}{moreColours}</>}
        {done}
      </div>
      {p.portrait && (colourRow && colourAll
        ? <div className={hs.selHintRow}><p className={hs.selHint} id="sel-hint" role="status">{p.hint}</p>{colourAll}</div>
        : <p className={hs.selHint} id="sel-hint" role="status">{p.hint}</p>)}
      {p.row === 'main' && (
        <div className={hs.selRow}>
          <button type="button" id="sel-turn" data-ctx="ctx-turn" className={`${hs.btn} ${hs.big}`} onClick={() => p.onTurn()}><Icon name="vridH" /><span>Vrid</span></button>
          {p.swap && <button type="button" id="sel-swap" data-ctx="ctx-swap" className={`${hs.btn} ${hs.big}`} onClick={() => p.setRow('swap')}><Icon name="mobel" /><span>Byt</span></button>}
          {p.colours.length > 0 && <button type="button" id="sel-colour" className={`${hs.btn} ${hs.big}`} onClick={() => p.setRow('colour')}><Icon name="farg" /><span>Färg</span></button>}
          <span className={hs.moreAt}>
            <button type="button" id="sel-more" className={`${hs.btn} ${hs.big}`} aria-expanded={more} aria-haspopup="menu" onClick={() => setMore(m => !m)}><Icon name="fler" /><span>Mer</span></button>
            {more && (
              <PieceMore onClose={() => setMore(false)}
                onCopy={() => { setMore(false); p.onCopy() }}
                onNudge={() => { setMore(false); p.setRow('nudge') }}
                onTurn={() => { setMore(false); p.setRow('turn') }}
                onMoveToRoom={p.onMoveToRoom ? () => { setMore(false); p.onMoveToRoom?.() } : undefined}
                onResize={p.onResize ? () => { setMore(false); p.onResize?.() } : undefined} />
            )}
          </span>
          {!p.portrait && <><span className={hs.gap} aria-hidden="true" /><span className={hs.divider} aria-hidden="true" />{remove}</>}
        </div>
      )}
      {p.row === 'swap' && (
        <div className={`${hs.selRow} ${hs.scroll} ${hs.swapRow}`}>
          <div className={hs.swapTiles}>{p.swap}</div>
        </div>
      )}
      {p.row === 'colour' && set && (
        <div className={`${hs.selRow} ${hs.colourRow}`}>
          {!p.portrait && kinds}
          {/* only the swatches would ever scroll; nine fit on an iPad either way round */}
          <div className={hs.swatches} role="group" aria-label={set.label}>
            {set.options.map(o => (
              <button key={o.v} type="button" className={hs.swatch} data-swatch={o.label} aria-pressed={!!set.value && set.value.toLowerCase() === o.v.toLowerCase()} onClick={() => p.onColour(set.id, o.v)}>
                <span className={hs.chip} style={{ background: o.swatch }} /><span>{o.label}</span>
              </button>
            ))}
          </div>
          {!p.portrait && moreColours}
        </div>
      )}
      {p.row === 'nudge' && (
        <div className={`${hs.selRow} ${hs.scroll}`}>
          {/* one name per thing (D20): the zoom buttons are "Närmare" and "Längre bort" too, so these say what moves */}
          <Hold id="nudge-left" label="Åt vänster" aria={`Flytta ${p.it} åt vänster`} run={() => p.onNudge('left')} />
          <Hold id="nudge-far" label="Längre bort" aria={`Flytta ${p.it} längre bort`} run={() => p.onNudge('far')} />
          <Hold id="nudge-near" label="Närmare" aria={`Flytta ${p.it} närmare`} run={() => p.onNudge('near')} />
          <Hold id="nudge-right" label="Åt höger" aria={`Flytta ${p.it} åt höger`} run={() => p.onNudge('right')} />
        </div>
      )}
      {p.row === 'turn' && (
        <div className={`${hs.selRow} ${hs.scroll}`}>
          <Hold id="turn-fine-left" label="Lite åt vänster" aria={`Vrid ${p.it} lite åt vänster`} icon="vridV" run={() => p.onTurnBy(15)} />
          <Hold id="turn-fine-right" label="Lite åt höger" aria={`Vrid ${p.it} lite åt höger`} icon="vridH" run={() => p.onTurnBy(-15)} />
        </div>
      )}
    </div>
  )
}
