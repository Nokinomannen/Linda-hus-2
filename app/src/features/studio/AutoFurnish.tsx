// "Möblera åt mig": folded to one button until it is wanted. Open, it has a style to choose, the
// whole house or one room, a button that says "Möblerar…" while it works, and "Nästa förslag" for
// another layout. What the last suggestion said stays in the panel. The panel only asks; the
// studio page plans and applies it.
import { useEffect, useRef, useState } from 'react'
import { COLOUR_DISCLAIMER, STYLE_LIST, type StyleId } from './catalog'
import { useRoomNaming } from '../../engine/roomNaming'

export interface AutoFurnishProps {
  /** the room the panel follows, when there is one */
  room: { id?: string; name: string } | null
  /** the rooms that can be furnished one at a time; without it only `room` is offered */
  rooms?: { id: string; name: string }[]
  style: StyleId
  setStyle: (s: StyleId) => void
  /** what the last suggestion said, Swedish */
  explanation: string
  /** there is a suggestion to replace: "Nästa förslag" is offered */
  hasSuggestion: boolean
  /** furnish the whole home, or one room: `roomId` when another room than `room` was chosen */
  onFurnish: (scope: 'room' | 'home', roomId?: string) => void
  onNext: () => void
  onStyleOnly: () => void
  /** the gift build of one house: "Hela huset" rather than "Hela bostaden" */
  house?: boolean
  /** start on "Ett rum" (the house build, in a room: a suggestion is for the room she is in) */
  roomFirst?: boolean
}

// open or folded, kept while the panel is away (a selection hides it) and back
let wasOpen = false

/** Runs `fn` after the button has had a chance to show that it is working. */
function useBusy() {
  const [busy, setBusy] = useState<string | null>(null)
  const alive = useRef(true)
  useEffect(() => () => { alive.current = false }, [])
  const run = (what: string, fn: () => void) => {
    if (busy) return
    setBusy(what)
    // two frames: the label is painted before the planning holds the page
    requestAnimationFrame(() => requestAnimationFrame(() => {
      try { fn() } finally { if (alive.current) setBusy(null) }
    }))
  }
  return { busy, run }
}

export function AutoFurnish({ room, rooms, style, setStyle, explanation, hasSuggestion, onFurnish, onNext, onStyleOnly, house = false, roomFirst = false }: AutoFurnishProps) {
  const nm = useRoomNaming()
  const all = house ? 'huset' : 'bostaden'
  const chosen = STYLE_LIST.find(s => s.id === style) ?? STYLE_LIST[0]
  const [open, setOpen] = useState(() => wasOpen || !!explanation)
  useEffect(() => { wasOpen = open }, [open])
  const list = rooms?.length ? rooms : room?.id ? [{ id: room.id, name: room.name }] : []
  const [scope, setScope] = useState<'home' | 'room'>(() => (roomFirst && room ? 'room' : 'home'))
  const [roomId, setRoomId] = useState<string>('')
  // the room in view is the one offered, until another is picked
  const pickedId = list.some(r => r.id === roomId) ? roomId : list.find(r => r.name === room?.name)?.id ?? list[0]?.id ?? ''
  const picked = list.find(r => r.id === pickedId) ?? null
  const { busy, run } = useBusy()
  const go = () => {
    if (scope === 'room' && picked) run('furnish', () => onFurnish('room', picked.id))
    else run('furnish', () => onFurnish('home'))
  }

  if (!open) {
    return (
      <section className="autofurnish folded" data-testid="autofurnish">
        <button id="furnish-open" className="primary" aria-expanded={false} onClick={() => setOpen(true)} style={{ width: '100%', minHeight: 44 }}>Möblera åt mig</button>
      </section>
    )
  }
  return (
    <section className="autofurnish" data-testid="autofurnish">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <h3 style={{ margin: 0 }}>Möblera åt mig</h3>
        <button id="furnish-close" className="linkish" aria-expanded={true} onClick={() => setOpen(false)}>Stäng</button>
      </div>
      <p className="muted hint">Vi ställer in möbler som passar rummen. Allt är exempel som du kan flytta, byta ut eller ta bort.</p>
      <div className="stylepick" role="radiogroup" aria-label="Stil">
        {STYLE_LIST.map(s => (
          <button key={s.id} role="radio" aria-checked={s.id === style} className={`stylechip${s.id === style ? ' on' : ''}`} onClick={() => setStyle(s.id)} title={s.description}>
            <span className="dots" aria-hidden="true">
              <i style={{ background: s.walls.living.hex }} /><i style={{ background: s.floors.living.tint }} /><i style={{ background: s.colours.seating[0].hex }} /><i style={{ background: s.colours.accent[0].hex }} />
            </span>
            {s.name}
          </button>
        ))}
      </div>
      <p className="muted hint">{chosen.description}</p>
      {list.length > 0 && (
        <div className="seg small" role="radiogroup" aria-label="Var">
          <button id="furnish-scope-home" role="radio" aria-checked={scope === 'home'} className={scope === 'home' ? 'on' : ''} onClick={() => setScope('home')}>Hela {all}</button>
          <button id="furnish-scope-room" role="radio" aria-checked={scope === 'room'} className={scope === 'room' ? 'on' : ''} onClick={() => setScope('room')}>Ett rum</button>
        </div>
      )}
      {scope === 'room' && list.length > 0 && (
        <label className="field">
          <span>Rum</span>
          <select id="furnish-room-pick" value={pickedId} onChange={e => setRoomId(e.target.value)}>
            {list.map(r => <option key={r.id} value={r.id}>{nm.room(r.name)}</option>)}
          </select>
        </label>
      )}
      <div className="row big">
        <button id="furnish-go" className="primary" disabled={!!busy} aria-busy={busy === 'furnish'} onClick={go}>
          {busy === 'furnish' ? 'Möblerar…' : scope === 'room' && picked ? `Möblera ${nm.inSentence(picked.name)}` : `Möblera hela ${all}`}
        </button>
      </div>
      {hasSuggestion && (
        <div className="row">
          <button id="furnish-next" disabled={!!busy} onClick={() => run('next', onNext)}>{busy === 'next' ? 'Möblerar…' : 'Nästa förslag'}</button>
          <button id="style-only" disabled={!!busy} onClick={() => run('style', onStyleOnly)} title="Byter väggfärger och golv, möblerna står kvar">Bara färger och golv</button>
        </div>
      )}
      {explanation && <p className="furnish-said" role="status" id="furnish-said">{explanation}</p>}
      <p className="muted hint">{COLOUR_DISCLAIMER}</p>
    </section>
  )
}
