// The "Lägg till" sheet (spec 2.5.2): on the right in landscape and on a laptop, from the bottom in
// portrait, the room still in sight beside it. Tab "Lägg till": "Sök möbel", the card "Möblera
// {köket} åt mig", what suits the room ("Passar i köket") and "Alla möbler" in seven big rows, never
// more than two levels deep. Tab "I rummet nu": the room's own pieces by friendly names, a tap
// selects one in place, and "Töm rummet" at the bottom. Tapping a tile adds the piece (Studio
// places it in sight in the room, selected, and closes the sheet). The catalogue is data
// (catalog/); this sheet only shows it. Two more ways lead to a piece of her own: "Från nätet" (a
// screenshot or a link read by Claude, where the page can ask it) and "Egna mått" (features/studio/own).
import { useMemo, useState, type ReactNode } from 'react'
import type { FixtureItem } from '../../../engine/building'
import { Icon } from '../../../engine/ui'
import { TileIcon } from './TileIcon'
import { catalog, type CatalogItem, type RoomType } from '../catalog'
import { FURNITURE_MIME } from '../CatalogPanel'
import { GROUPS, groupItems, offered, type GroupId } from './groups'
import { friendlyName, houseLabel } from './names'
import { Sheet, type Cover } from './Sheet'
import { searchFurniture } from './synonyms'
import { OwnFlow, usePieceReader, type OwnWay } from '../own/OwnFlow'
import type { OwnPiece } from '../own/kinds'
import os from '../own/own.module.css'
import hs from './house.module.css'

export type AddTab = 'new' | 'room'

export { friendlyName }

function Tile({ it, onAdd }: { it: CatalogItem; onAdd: (id: string) => void }) {
  return (
    <button type="button" className={hs.tile} data-tile={it.id} onClick={() => onAdd(it.id)} title={houseLabel(it.name)}
      draggable onDragStart={e => { e.dataTransfer.setData(FURNITURE_MIME, it.id); e.dataTransfer.effectAllowed = 'copy' }}>
      <span className={hs.tilePic}><TileIcon name={it.name} size={[it.size.w, it.size.d]} round={it.shape === 'round'} /></span>
      <span className={hs.tileName}>{houseLabel(it.name)}</span>
    </button>
  )
}
const Tiles = ({ items, onAdd }: { items: CatalogItem[]; onAdd: (id: string) => void }) => <div className={hs.tiles}>{items.map(it => <Tile key={it.id} it={it} onAdd={onAdd} />)}</div>

/** A tile of the terrace's own list (garden things: they stand on the ground, not in a room). */
export interface OutdoorTile { id: string; name: string; size: [number, number] }

export function AddSheet({ room, roomType, pieces, onAdd, onFurnish, onPick, onEmpty, onRestore, onClose, onCover, tab: tab0 = 'new', outdoor, own }: {
  /** the room in focus, in a sentence: "köket" */
  room: string
  roomType: RoomType
  /** the loose furniture standing in the room now */
  pieces: Pick<FixtureItem, 'id' | 'name'>[]
  onAdd: (catalogId: string) => void
  onFurnish?: () => void
  onPick: (itemId: string) => void
  onEmpty: () => void
  /** "Som på bilderna" for this room: the listing's furniture back in it; none when the room has it already (or never had any) */
  onRestore?: () => void
  onClose: () => void
  onCover?: (c: Cover | null) => void
  tab?: AddTab
  /** the terrace: "Lägg till på terrassen" with what suits it ("Passar på terrassen"), no search and no catalogue of rooms */
  outdoor?: { tiles: OutdoorTile[] }
  /** "Från nätet" and "Egna mått": places a piece of her own; a sentence back means it could not be placed */
  own?: { onPlace: (p: OwnPiece) => string | null }
}) {
  const [tab, setTab] = useState<AddTab>(tab0)
  const [q, setQ] = useState('')
  // where "Alla möbler" is: closed, its rows, or one row's tiles
  const [level, setLevel] = useState<'start' | 'groups' | GroupId | OwnWay>('start')
  // Claude, where the page can ask it (the published page); without it only "Egna mått" is offered
  const reader = usePieceReader()
  const ownWay = own && tab === 'new' && (level === 'net' || level === 'own') ? level : null
  const query = q.trim()
  const hits = useMemo(() => (query ? searchFurniture(query, { roomType }) : []), [query, roomType])
  const forRoom = useMemo(() => catalog.forRoom(roomType, { furnitureOnly: true }).filter(offered).slice(0, 12), [roomType])
  const group = level !== 'start' && level !== 'groups' && level !== 'net' && level !== 'own' ? GROUPS.find(g => g.id === level) : undefined
  const back = (to: 'start' | 'groups') => <button type="button" id="add-back" className={`${hs.btn} ${hs.backBtn}`} onClick={() => setLevel(to)}>‹ Tillbaka</button>

  // a piece of her own: one she has found in a shop, or one she sets the measures of
  const waysEl = own && (
    <div className={os.ways} id="add-ways" data-reader={reader === undefined ? 'wait' : reader ? 'yes' : 'no'}>
      {reader && (
        <button type="button" id="add-net" className={`${hs.card} ${hs.groupRow}`} onClick={() => setLevel('net')}>
          <span className={hs.what}><strong>Från nätet</strong><span>En möbel du har sett i en butik</span></span>
        </button>
      )}
      <button type="button" id="add-own" className={`${hs.card} ${hs.groupRow}`} onClick={() => setLevel('own')}>
        <span className={hs.what}><strong>Egna mått</strong><span>Du sätter måtten själv</span></span>
      </button>
    </div>
  )
  let body: ReactNode
  if (ownWay && own) {
    body = <OwnFlow way={ownWay} reader={reader ?? null} onPlace={own.onPlace} onBack={() => setLevel('start')} onOwn={() => setLevel('own')} />
  } else if (outdoor && tab !== 'room') {
    body = (
      <div className={hs.stack}>
        <h3 className={hs.group} id="catalog-for-room">Passar på {room}</h3>
        <div className={hs.tiles}>
          {outdoor.tiles.map(t => (
            <button key={t.id} type="button" className={hs.tile} data-tile={t.id} onClick={() => onAdd(t.id)} title={t.name}>
              <span className={hs.tilePic}><TileIcon name={t.name} size={[t.size[0] * 100, t.size[1] * 100]} /></span>
              <span className={hs.tileName}>{t.name}</span>
            </button>
          ))}
        </div>
        {waysEl}
      </div>
    )
  } else if (tab === 'room') {
    body = (
      <div className={hs.stack}>
        {pieces.length === 0 ? <p className={hs.note}>Det står inga möbler här ännu.</p> : (
          <ul className={hs.pieceList} id="room-pieces">
            {pieces.map(it => (
              <li key={it.id}><button type="button" className={`${hs.btn} ${hs.pieceRow}`} data-piece={it.id} onClick={() => onPick(it.id)}>{friendlyName(it.name)}</button></li>
            ))}
          </ul>
        )}
        {/* away from the list, behind a line: a near miss on the last piece never empties the room */}
        {pieces.length > 0 && <>
          <hr className={hs.rule} aria-hidden="true" />
          <button type="button" id="room-empty" className={`${hs.btn} ${hs.danger} ${hs.emptyBtn}`} onClick={onEmpty}><Icon name="bort" /><span>{outdoor ? `Töm ${room}` : 'Töm rummet'}</span></button>
        </>}
        {onRestore && <button type="button" id="room-restore" className={hs.btn} onClick={onRestore}>Möblera rummet som på bilderna</button>}
      </div>
    )
  } else if (query) {
    body = hits.length ? <Tiles items={hits} onAdd={onAdd} /> : <p className={hs.note} id="search-none">Inget heter så. Prova ett annat ord, till exempel stol eller lampa.</p>
  } else if (level === 'groups') {
    body = (
      <div className={hs.stack}>
        {back('start')}
        {GROUPS.map(g => (
          <button key={g.id} type="button" className={`${hs.card} ${hs.groupRow}`} data-group={g.id} onClick={() => setLevel(g.id)}>
            <span className={hs.what}><strong>{g.name}</strong><span>{g.hint}</span></span>
          </button>
        ))}
      </div>
    )
  } else if (group) {
    body = (
      <div className={hs.stack}>
        {back('groups')}
        <h3 className={hs.group}>{group.name}</h3>
        <Tiles items={groupItems(group.id)} onAdd={onAdd} />
      </div>
    )
  } else {
    body = (
      <div className={hs.stack}>
        {onFurnish && (
          <button type="button" id="add-furnish" className={`${hs.card} ${hs.furnishCard}`} onClick={onFurnish}>
            <span className={hs.what}><strong>Möblera {room} åt mig</strong><span>Ett förslag som du sedan kan ändra.</span></span>
          </button>
        )}
        {/* the whole catalogue first, where she sees it without scrolling; then what suits the room */}
        <button type="button" id="add-all" className={`${hs.btn} ${hs.allBtn}`} onClick={() => setLevel('groups')}><span>Alla möbler</span><span className={hs.chev} aria-hidden="true" /></button>
        {/* a piece of her own: one she has found in a shop, or one she sets the measures of */}
        {waysEl}
        {forRoom.length > 0 && <>
          <h3 className={hs.group} id="catalog-for-room">Passar i {room}</h3>
          <Tiles items={forRoom} onAdd={onAdd} />
        </>}
      </div>
    )
  }

  const head = (
    <div className={hs.sheetTabs} role="tablist" aria-label="Lägg till eller se vad som står här">
      <button type="button" role="tab" id="add-tab-new" className={hs.btn} aria-selected={tab === 'new'} onClick={() => setTab('new')}>Lägg till</button>
      <button type="button" role="tab" id="add-tab-room" className={hs.btn} aria-selected={tab === 'room'} onClick={() => setTab('room')}>{outdoor ? `På ${room} nu` : 'I rummet nu'} ({pieces.length})</button>
    </div>
  )
  return (
    <Sheet id="add-sheet" title={outdoor ? `Lägg till på ${room}` : `Lägg till i ${room}`} onClose={onClose} onCover={onCover} width={400} height={0.55} head={<>
      {head}
      {tab === 'new' && !outdoor && !ownWay && (
        <div className={hs.searchRow}>
          <input id="catalog-search" type="search" className={hs.search} placeholder="Sök möbel" aria-label="Sök möbel" value={q} onChange={e => setQ(e.target.value)} />
        </div>
      )}
    </>}>
      {body}
    </Sheet>
  )
}
