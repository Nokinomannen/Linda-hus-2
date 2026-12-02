// The furniture catalogue in the Möblera panel: a Swedish search first ("sang" finds "säng"), then
// what suits the room you work in, then the other sections, with sizes in centimetres. Tap to add,
// or drag into the picture. The rows and their behaviour come from catalog/ as data.
import { useMemo, useState } from 'react'
import { CatalogueItem } from '../../engine/ui'
import { catalog, SIZE_DISCLAIMER, type CatalogCategory, type CatalogItem, type RoomType } from './catalog'
import { useRoomNaming } from '../../engine/roomNaming'

/** The catalogue section that is the same room as a room type: not shown again under "Passar i". */
const SECTION_OF: Partial<Record<RoomType, CatalogCategory>> = {
  living: 'vardagsrum', kitchen: 'kok', dining: 'kok', bedroom: 'sovrum', hall: 'hall', bathroom: 'badrum', wc: 'badrum',
  laundry: 'tvatt-forvaring', storage: 'tvatt-forvaring', closet: 'tvatt-forvaring', office: 'arbetsrum',
}

/** what the engine's drop handler reads from a drag */
export const FURNITURE_MIME = 'application/x-nya-mobel'

const cm = (m: number) => Math.round(m * 100)
/** "200 × 90 cm, 80 cm hög": width, depth and height as people say them */
export const sizeText = (it: Pick<CatalogItem, 'size' | 'shape'>) =>
  it.shape === 'round' ? `${cm(it.size.w)} cm i diameter, ${cm(it.size.h)} cm hög` : `${cm(it.size.w)} × ${cm(it.size.d)} cm, ${cm(it.size.h)} cm hög`

function Items({ items, onAdd, onDropAt }: { items: CatalogItem[]; onAdd: (id: string) => void; onDropAt?: (id: string, x: number, y: number) => void }) {
  return (
    <div className="palette grid2">
      {items.map(it => (
        <CatalogueItem key={it.id} type={it.id} label={it.name} size={[it.size.w, it.size.d]} shape={it.shape === 'round' ? 'round' : 'box'} mime={FURNITURE_MIME}
          title={`${it.name}: ${sizeText(it)}`} onAdd={() => onAdd(it.id)} onDropAt={onDropAt} />
      ))}
    </div>
  )
}

export function CatalogPanel({ room, onAdd, onDropAt }: {
  /** the room being furnished: its things come first */
  room: { name: string; type: RoomType } | null
  onAdd: (catalogId: string) => void
  onDropAt?: (catalogId: string, x: number, y: number) => void
}) {
  const [q, setQ] = useState('')
  // with no room to suggest for, the first section is open, so there is something to pick at once
  const [open, setOpen] = useState<string | null>(room ? null : 'vardagsrum')
  const nm = useRoomNaming()
  const query = q.trim()
  // loose furniture indoors; fixed fittings belong to the plan and the garden has its own list
  const hits = useMemo(() => (query ? catalog.search(query, { roomType: room?.type, furnitureOnly: true, outdoor: false, limit: 24 }) : []), [query, room?.type])
  const forRoom = useMemo(() => (room ? catalog.forRoom(room.type, { furnitureOnly: true }).filter(it => !it.outdoor).slice(0, 12) : []), [room])
  // the room's own section is already above, as "Passar i"
  const same = room && forRoom.length > 0 ? SECTION_OF[room.type] : undefined
  const sections = useMemo(() => catalog.sections().map(s => ({ ...s, items: s.items.filter(it => !it.fixed && !it.outdoor) })).filter(s => s.items.length > 0 && s.id !== same), [same])
  return (
    <div className="catalogue" data-testid="catalogue">
      <input id="catalog-search" className="search" type="search" placeholder="Sök, till exempel soffa eller säng" aria-label="Sök möbel" value={q} onChange={e => setQ(e.target.value)} />
      {query ? (
        hits.length ? <Items items={hits} onAdd={onAdd} onDropAt={onDropAt} /> : <p className="muted">Vi hittar inget som heter så. Prova ett annat ord.</p>
      ) : (
        <>
          {room && forRoom.length > 0 && (
            <div className="cat">
              <h4 id="catalog-for-room">Passar i {nm.inSentence(room.name)}</h4>
              <Items items={forRoom} onAdd={onAdd} onDropAt={onDropAt} />
            </div>
          )}
          {room && forRoom.length > 0 && <h4>Mer att välja bland</h4>}
          {sections.map(s => (
            <details key={s.id} className="cat catsec" open={open === s.id} onToggle={e => { const on = (e.currentTarget as HTMLDetailsElement).open; setOpen(o => (on ? s.id : o === s.id ? null : o)) }}>
              <summary>{s.name} <span className="muted">({s.items.length})</span></summary>
              {open === s.id && <Items items={s.items} onAdd={onAdd} onDropAt={onDropAt} />}
            </details>
          ))}
        </>
      )}
      <p className="muted hint">{SIZE_DISCLAIMER}</p>
    </div>
  )
}
