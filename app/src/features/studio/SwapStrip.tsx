// The strip of swap candidates for the selected piece of furniture ("Byt ut"): large tiles to
// scroll sideways, one tap swaps at once, and Stäng. The list is fixed while the strip is open for
// one piece, so the tiles do not jump while she flips through them like a carousel; the tile of
// the piece standing there now is marked.
import { useEffect, useMemo, useRef, type KeyboardEvent } from 'react'
import type { FixtureItem } from '../../engine/building'
import { entryOf, swapCandidates, type CatalogEntry } from './catalog/swap'
import s from './SwapStrip.module.css'

export interface SwapStripProps {
  /** the selected piece of furniture */
  item: FixtureItem
  /** a candidate was tapped */
  onPick: (entry: CatalogEntry) => void
  onClose: () => void
  /** the house build: no head of its own (the dock has its Klar), and the piece standing there marked with these words */
  bare?: boolean
  hereLabel?: string
  /** the house build's words for a tile: its name ("Skänk") and its size ("2,20 m bred, 0,90 m djup") */
  nameText?: (name: string) => string
  sizeText?: (e: CatalogEntry) => string
}

/** Size in whole centimetres, width by depth. */
export const sizeLabel = (e: CatalogEntry) => `${Math.round(e.size.w * 100)} × ${Math.round(e.size.d * 100)} cm`

/** The piece seen from above, its back at the top: a rectangle, a round, or an L for a corner sofa. */
function Shape({ e, scale }: { e: CatalogEntry; scale: number }) {
  const W = 100, H = 60
  const w = e.size.w * scale, d = e.size.d * scale
  const x = (W - w) / 2, y = (H - d) / 2
  const back = Math.min(d * 0.3, 10)
  const builder = e.model.kind === 'procedural' ? e.model.builder : e.model.placeholder.builder
  const props = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, vectorEffect: 'non-scaling-stroke' as const }
  let body
  if (e.shape === 'round') body = <ellipse cx={W / 2} cy={H / 2} rx={w / 2} ry={d / 2} {...props} />
  else if (builder === 'hörnsoffa') {
    // a seat run along the back and a chaise on the right
    const arm = Math.min(w * 0.4, d)
    const seat = Math.min(d, Math.max(back * 2.2, d * 0.55))
    body = <polygon points={`${x},${y} ${x + w},${y} ${x + w},${y + d} ${x + w - arm},${y + d} ${x + w - arm},${y + seat} ${x},${y + seat}`} {...props} strokeLinejoin="round" />
  } else body = <rect x={x} y={y} width={w} height={d} rx={Math.min(4, d / 4)} {...props} />
  return (
    <svg className={s.shape} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      {body}
      {e.shape !== 'round' && <line x1={x + 2} y1={y + 1.5} x2={x + w - 2} y2={y + 1.5} stroke="currentColor" strokeWidth={3} strokeLinecap="round" opacity={0.55} />}
    </svg>
  )
}

export function SwapStrip({ item, onPick, onClose, bare = false, hereLabel, nameText, sizeText }: SwapStripProps) {
  // one list per piece: a swap changes the piece's row but not the strip
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const list = useMemo(() => swapCandidates(item), [item.id])
  const now = entryOf(item)?.id
  const row = useRef<HTMLDivElement>(null)
  // one scale for the whole strip, so a wide sofa looks wider than a small one
  const scale = useMemo(() => Math.min(...list.map(e => Math.min(92 / e.size.w, 54 / e.size.d)), 60), [list])
  useEffect(() => {
    const el = row.current?.querySelector<HTMLElement>('[aria-pressed="true"]')
    el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [now])
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }

  return (
    <div className={s.strip} id="swap-strip" data-testid="swap-strip" role="group" aria-label="Byt ut" onKeyDown={onKey}>
      {!bare && (
        <div className={s.head}>
          <p className={s.title}>Byt ut mot</p>
          <button type="button" id="swap-close" className={s.close} onClick={onClose}>Stäng</button>
        </div>
      )}
      {list.length ? (
        <div className={s.row} ref={row}>
          {list.map(e => (
            <button key={e.id} type="button" className={s.tile} data-swap={e.id} aria-pressed={e.id === now}
              onClick={() => { if (e.id !== now) onPick(e) }}>
              <Shape e={e} scale={scale} />
              <span className={s.name}>{nameText ? nameText(e.name) : e.name}</span>
              <span className={s.size}>{hereLabel && e.id === now ? hereLabel : (sizeText ?? sizeLabel)(e)}</span>
            </button>
          ))}
        </div>
      ) : (
        <p className={s.empty}>Den här saken finns inte att byta i katalogen.</p>
      )}
    </div>
  )
}

export default SwapStrip
