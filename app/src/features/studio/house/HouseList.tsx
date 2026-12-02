// Hela huset's list of rooms: the tabs Nere, Uppe and Ute, a card for every room (name, area, how
// furnished), a calm banner after them while the house is empty, and the walk. The cards of a floor
// fit without scrolling on an iPad; when something is below, a fade and "Fler rum" (or "Mer") say so. Ute lists
// the views of the house from outside, the terrace among them. On the left in landscape, a bottom
// sheet in portrait (with the cards in two columns).
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { env } from '../../../app/env'
import type { Building } from '../../../engine/building'
import { Icon } from '../../../engine/ui'
import { RoomOutline, localPoly } from './PlanInset'
import { areaText, displayName, floorTab, listedRooms, roomKey, roomStatus, slug } from './names'
import hs from './house.module.css'

export type HouseTab = number | 'ute'

export function HouseList({ b, title, tab, onTab, lit, count, empty, onRoom, onHover, views, onView, outside, onUte, onFurnishAll, canFurnish, moreToFurnish, onWalk, onPaintOutside, modes }: {
  b: Building
  title: string
  tab: HouseTab
  onTab: (t: HouseTab) => void
  /** the card of the room she just left, highlighted */
  lit: { floor: number; room: string } | null
  count: (floor: number, room: string) => number
  /** no room has any furniture yet */
  empty: boolean
  onRoom: (floor: number, room: string) => void
  /** a card under the mouse (the plate of its room lights up) */
  onHover?: (key: string | null) => void
  views: { id: string; label: string; title?: string }[]
  onView: (id: string) => void
  outside: string[]
  onUte: (name: string) => void
  onFurnishAll?: () => void
  canFurnish: boolean
  /** a room the suggestions could still fill is empty (the footer's "Möblera alla tomma rum åt mig") */
  moreToFurnish: boolean
  onWalk?: () => void
  onPaintOutside?: () => void
  /** "Som på bilderna" and "Tomt hus": the two furnishings that come with the house */
  modes?: ReactNode
}) {
  const word = (fi: number) => floorTab(b, fi).toLowerCase()
  // the card of the room she came back from is in sight
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => { body.current?.querySelector<HTMLElement>('[data-lit]')?.scrollIntoView({ block: 'nearest' }) }, [lit, tab])
  // more below: a fade and "Fler rum" say so (the cards of a floor fit on an iPad, Större text may not)
  const [more, setMore] = useState<'rooms' | 'more' | null>(null)
  useEffect(() => {
    const el = body.current
    if (!el) return
    const check = () => {
      if (el.scrollHeight - el.scrollTop - el.clientHeight <= 6) { setMore(null); return }
      const bottom = el.getBoundingClientRect().bottom
      setMore([...el.querySelectorAll('[data-room-card]')].some(c => c.getBoundingClientRect().bottom > bottom + 1) ? 'rooms' : 'more')
    }
    check()
    el.addEventListener('scroll', check, { passive: true })
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(check)
    ro?.observe(el)
    for (const c of el.children) ro?.observe(c)
    return () => { el.removeEventListener('scroll', check); ro?.disconnect() }
  }, [tab, empty, canFurnish])
  const scrollOn = () => { const el = body.current; if (el) el.scrollBy({ top: el.clientHeight * 0.8, behavior: 'smooth' }) }
  const anyFurnished = !empty
  return (
    <section className={`${hs.list} ${hs.plateBox}`} aria-label="Hela huset" id="house-list">
      <div className={hs.listHead}>
        <h2>{title}</h2>
        <div className={hs.tabs} role="tablist" aria-label="Var i huset" data-many={b.floors.length > 2 ? '' : undefined}>
          {b.floors.map((_, fi) => (
            <button key={fi} type="button" role="tab" id={`home-tab-${slug(word(fi)) || fi}`} aria-selected={tab === fi} className={hs.btn} onClick={() => onTab(fi)}>{floorTab(b, fi)}</button>
          ))}
          {b.site && <button type="button" role="tab" id="home-tab-ute" aria-selected={tab === 'ute'} className={hs.btn} onClick={() => onTab('ute')}>Ute</button>}
        </div>
      </div>
      <div className={hs.listScroll}>
      <div className={hs.listBody} ref={body}>
        {tab === 'ute' ? (
          <>
            {/* the terrace is a place of its own, furnished like a room */}
            {outside.length > 0 && <h3 className={hs.group}>Platser ute</h3>}
            {outside.map(n => (
              <button key={n} type="button" className={`${hs.card} ${hs.short}`} data-room-card={`ute|${n}`} onClick={() => onUte(n)}>
                <span className={hs.what}><strong>{n}</strong><span>Möblera {n.toLowerCase()}</span></span>
              </button>
            ))}
            <h3 className={hs.group}>Titta på huset</h3>
            {views.map(v => (
              <button key={v.id} type="button" className={`${hs.card} ${hs.short}`} id={`home-view-${v.id}`} onClick={() => onView(v.id)}>
                <span className={hs.what}><strong>{v.label}</strong>{v.title && <span>{v.title}</span>}</span>
              </button>
            ))}
          </>
        ) : (
          <>
            {listedRooms(b, tab).map(r => {
              const n = count(tab, r.name)
              const isLit = !!lit && lit.floor === tab && lit.room === r.name
              return (
                <button key={r.name} type="button" id={`home-room-${tab}-${slug(r.name)}`} className={`${hs.card}${isLit ? ` ${hs.lit}` : ''}`} data-room-card={roomKey(tab, r.name)} data-lit={isLit || undefined}
                  onClick={() => onRoom(tab, r.name)} onPointerEnter={e => { if (e.pointerType === 'mouse') onHover?.(roomKey(tab, r.name)) }} onPointerLeave={() => onHover?.(null)}>
                  <RoomOutline poly={localPoly(b, r.polygon!)} />
                  <span className={hs.what}><strong>{displayName(b, tab, r.name)}</strong><span>{[areaText(r.area), roomStatus(r, n)].filter(Boolean).join('   ')}</span></span>
                </button>
              )
            })}
            {/* after the cards, so every room of the floor is in sight without scrolling */}
            {empty && canFurnish && (
              <div className={hs.calm} role="note">
                <p>Huset är tomt än. Välj ett rum att börja i, eller låt mig möblera alla rum.</p>
                {onFurnishAll && <button type="button" id="home-furnish-all" className={hs.btn} onClick={onFurnishAll}>Möblera alla tomma rum åt mig</button>}
              </div>
            )}
          </>
        )}
      </div>
      {more && <div className={hs.moreFade} aria-hidden="true" />}
      </div>
      <div className={hs.listFoot}>
        {tab !== 'ute' && modes}
        {/* "Fler rum" beside the footer's button, so it never lies over a card */}
        <div className={hs.footRow}>
          {tab === 'ute'
            ? onPaintOutside && <button type="button" id="outside-paint" className={hs.btn} onClick={onPaintOutside}><Icon name="farg" /><span>Måla huset utanpå</span></button>
            : onWalk && <button type="button" id="walk-go" className={hs.btn} onClick={onWalk}><Icon name="ga" /><span>Gå runt i huset</span></button>}
          {more && <button type="button" id="house-list-more" className={`${hs.btn} ${hs.moreBtn}`} onClick={scrollOn}><span>{more === 'rooms' ? 'Fler rum' : 'Mer'}</span><span aria-hidden="true" className={hs.down} /></button>}
        </div>
        <BuildingSwitch />
        {tab !== 'ute' && anyFurnished && canFurnish && moreToFurnish && onFurnishAll && <button type="button" id="home-furnish-rest" className={`${hs.btn} ${hs.quiet}`} onClick={onFurnishAll}>Möblera alla tomma rum åt mig</button>}
      </div>
    </section>
  )
}

/** Tomten har två hus att gå in i: huvudhuset och flygeln. En knapp byter mellan dem. */
const BUILDINGS: Record<string, { other: string; label: string }> = {
  huset: { other: 'flygeln', label: 'Gå över till flygeln' },
  flygeln: { other: 'huset', label: 'Gå över till huset' },
}
function BuildingSwitch() {
  const [query, setQuery] = useSearchParams()
  const current = query.get('hus') ?? env.house
  const sw = BUILDINGS[current]
  if (!sw) return null
  return <button type="button" id="building-switch" className={`${hs.btn} ${hs.quiet}`} onClick={() => setQuery({ hus: sw.other })}>{sw.label}</button>
}
