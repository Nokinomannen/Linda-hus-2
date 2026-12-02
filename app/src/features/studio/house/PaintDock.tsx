// The paint dock (spec 2.6): "Måla rummet", or a tap on a wall of the room, turns the dock into
// this. Row 1: "Måla köket", the tabs (Väggarna, Golvet, and in the kitchen Köksluckor and
// Bänkskivan; outside Fasaden, Taket, ...) and Klar. Row 2: the swatches, each with its name under
// it, and "Fler färger" with the rest of the named colours. A tap paints at once (one undo step);
// after a wall colour the quiet "Samma färg i hela huset" comes up. Studio.tsx owns the edits.
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Icon } from '../../../engine/ui'
import { Popover } from './SelectionDock'
import hs from './house.module.css'

export interface PaintTab { id: string; label: string }
/** `pattern`: a small picture of the surface (a floor's planks or tiles), as a CSS background, over the colour */
export interface PaintOption { key: string; name: string; swatch: string; pattern?: string }
/** The key of the first swatch, "Som förut": what the surface was before her changes. */
export const BEFORE = '__before'

export interface PaintDockProps {
  id?: string
  /** "Måla köket", "Måla huset" */
  title: string
  tabs: PaintTab[]
  tab: string
  onTab: (id: string) => void
  options: PaintOption[]
  /** the key of what the surface has now, if it is one of the options */
  value: string | null
  onPick: (key: string) => void
  /** "Fler färger": more named choices, in a list that opens upward */
  more?: PaintOption[]
  /** a quiet link after a change: "Samma färg i hela huset" */
  extra?: ReactNode
  /** instead of swatches (Ytterdörren: Enkeldörr or Dubbeldörr) */
  body?: ReactNode
  /**
   * "Som förut", the first swatch: the surface as it was before her changes (its colour, and its
   * picture for a floor); pressed when that is what it is now and no named swatch is. A tap
   * gives key BEFORE to onPick.
   */
  before?: { swatch: string; pattern?: string; now: boolean }
  onDone: () => void
  portrait: boolean
  onHeight?: (px: number) => void
}

export function PaintDock(p: PaintDockProps) {
  const el = useRef<HTMLDivElement>(null)
  const [moreOpen, setMoreOpen] = useState(false)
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
  useLayoutEffect(() => { setMoreOpen(false) }, [p.tab])
  const tabs = p.tabs.length > 1 ? (
    <span className={`${hs.seg} ${hs.paintTabs}`} role="tablist" aria-label="Vad vill du måla?">
      {p.tabs.map(t => <button key={t.id} type="button" role="tab" id={`paint-tab-${t.id}`} className={hs.btn} aria-selected={t.id === p.tab} onClick={() => p.onTab(t.id)}>{t.label}</button>)}
    </span>
  ) : null
  const done = <button type="button" id="paint-done" className={`${hs.btn} ${hs.olive} ${hs.done}`} onClick={p.onDone}><Icon name="klar" /><span>Klar</span></button>
  const swatch = (o: PaintOption, inList = false) => (
    <button key={o.key} type="button" className={inList ? `${hs.btn} ${hs.namedRow}` : hs.swatch} data-swatch={o.name} aria-pressed={p.value === o.key}
      onClick={() => { if (inList) setMoreOpen(false); p.onPick(o.key) }}>
      <span className={hs.chip} style={{ background: o.pattern ?? o.swatch }} /><span>{o.name}</span>
    </button>
  )
  return (
    <div ref={el} id={p.id ?? 'paint-dock'} className={`${hs.selDock} ${hs.plateBox}`} role="toolbar" aria-label={p.title} data-tab={p.tab}>
      <div className={hs.selHead}>
        <strong className={hs.selName}>{p.title}</strong>
        {!p.portrait && tabs}
        {!p.portrait && p.extra}
        <span className={hs.gap} aria-hidden="true" />
        {done}
      </div>
      {p.portrait && (tabs || p.extra) && <div className={`${hs.selHintRow} ${hs.paintTabsRow}`}>{tabs}{p.extra}</div>}
      <div className={`${hs.selRow} ${hs.colourRow}`}>
        {p.body ?? (
          <>
            <div className={hs.swatches} role="group" aria-label="Färger">
              {p.before && (
                <button type="button" className={hs.swatch} data-swatch="Som förut" id="paint-before" aria-pressed={p.value == null && p.before.now} onClick={() => p.onPick(BEFORE)}>
                  <span className={`${hs.chip} ${hs.beforeChip}`} style={{ background: p.before.pattern ?? p.before.swatch }} /><span>Som förut</span>
                </button>
              )}
              {p.options.map(o => swatch(o))}
            </div>
            {p.more && p.more.length > 0 && (
              <button type="button" id="paint-more" className={`${hs.btn} ${hs.quietBtn}`} aria-expanded={moreOpen} aria-haspopup="menu" onClick={() => setMoreOpen(o => !o)}>Fler färger</button>
            )}
          </>
        )}
      </div>
      {/* above the whole dock, at its right end, so it never lies over Klar or the swatches */}
      {moreOpen && p.more && (
        <Popover id="paint-more-list" label="Fler färger" className={`${hs.namedList} ${hs.dockPop}`} onClose={() => setMoreOpen(false)} toggle="#paint-more">
          {p.more.map(o => swatch(o, true))}
        </Popover>
      )}
    </div>
  )
}
