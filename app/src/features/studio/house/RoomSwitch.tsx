// "Byt rum": the sheet "Vilket rum vill du till?" with a card for every room of both floors, and the
// places outside. The room she is in says "Du är här" and offers "Visa hela {rummet}". Tiny rooms
// get cards of full size: here they are as easy to reach as the others.
import { useEffect } from 'react'
import type { Building } from '../../../engine/building'
import { RoomOutline, localPoly } from './PlanInset'
import { Sheet, type Cover } from './Sheet'
import { areaText, displayName, floorTab, listedRooms, roomInSentence, roomKey, roomStatus } from './names'
import hs from './house.module.css'

export function RoomSwitch({ b, focus, count, onGo, outside, onUte, onWhole, onClose, onCover, title = 'Vilket rum vill du till?', carrying = false }: {
  b: Building
  focus: { floor: number; room: string } | null
  /** how many pieces of furniture a room has */
  count: (floor: number, room: string) => number
  onGo: (floor: number, room: string) => void
  /** the places outside listed under Ute */
  outside: string[]
  onUte: (name: string) => void
  /** the room she is in, framed again */
  onWhole: () => void
  onClose: () => void
  onCover?: (c: Cover | null) => void
  title?: string
  /** a piece is carried to another room: the room it is in is only marked, the others take it */
  carrying?: boolean
}) {
  // the card of the room she is in is in sight when the sheet opens (upstairs, it is far down)
  useEffect(() => {
    const el = document.querySelector<HTMLElement>('#rooms-sheet [aria-current="location"]')
    const body = el?.closest<HTMLElement>('[data-sheet-body]')
    if (el && body) body.scrollTop = Math.max(0, el.offsetTop - body.offsetTop - body.clientHeight / 2 + el.offsetHeight / 2)
  }, [])
  return (
    <Sheet id="rooms-sheet" title={title} onClose={onClose} onCover={onCover} width={420} height={0.7}>
      {b.floors.map((_, fi) => {
        const rooms = listedRooms(b, fi)
        if (!rooms.length) return null
        return (
          <section key={fi} aria-label={floorTab(b, fi)}>
            <h3 className={hs.group}>{floorTab(b, fi)}</h3>
            <div className={hs.stack}>
              {rooms.map(r => {
                const here = !!focus && focus.floor === fi && focus.room === r.name
                const name = displayName(b, fi, r.name)
                return (
                  <div key={r.name} className={hs.stack}>
                    <button type="button" className={`${hs.card} ${hs.short}${here ? ` ${hs.here}` : ''}`} data-room-card={roomKey(fi, r.name)} aria-current={here ? 'location' : undefined}
                      onClick={() => (here ? onWhole() : onGo(fi, r.name))}>
                      <RoomOutline poly={localPoly(b, r.polygon!)} />
                      <span className={hs.what}><strong>{name}</strong><span>{[areaText(r.area), roomStatus(r, count(fi, r.name))].filter(Boolean).join(', ')}</span></span>
                      {here && <span className={hs.tag}>{carrying ? 'Den står här nu' : 'Du är här'}</span>}
                    </button>
                    {here && !carrying && <button type="button" id="room-whole" className={`${hs.btn} ${hs.quiet}`} onClick={onWhole}>Visa hela {roomInSentence(r.name)}</button>}
                  </div>
                )
              })}
            </div>
          </section>
        )
      })}
      {outside.length > 0 && (
        <section aria-label="Ute">
          <h3 className={hs.group}>Ute</h3>
          <div className={hs.stack}>
            {outside.map(n => (
              <button key={n} type="button" className={`${hs.card} ${hs.short}`} data-room-card={`ute|${n}`} onClick={() => onUte(n)}>
                <span className={hs.what}><strong>{n}</strong><span>Möblera {n.toLowerCase()}</span></span>
              </button>
            ))}
          </div>
        </section>
      )}
    </Sheet>
  )
}
