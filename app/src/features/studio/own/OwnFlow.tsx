// "Från nätet" and "Egna mått" inside the Lägg till sheet.
//
// Från nätet: she picks a screenshot or a photo of the shop's page (the way that reads the real
// measures) or pastes the link (Claude then sees only the link's own text and may recognise a
// well-known product: every measure is marked for checking). One question goes to Claude; while it
// reads she sees "Jag läser av möbeln..." and Avbryt. The answer always lands in the card
// (PieceCard) first; nothing is placed until she presses "Lägg in i rummet".
//
// Every failure has its own sentence and leads to "Egna mått" with what she had so far; a no to
// Claude leads there without a word. The page never asks twice by itself.
import { useEffect, useRef, useState } from 'react'
import { blankReading, failureOf, failureText, linkText, type ProductReading } from '../../../core/import'
import hs from '../house/house.module.css'
import { pieceFrom, type OwnPiece } from './kinds'
import { PieceCard } from './PieceCard'
import { markTurnedDown, pieceReader, readerTurnedDown, type PieceReader } from './reader'
import os from './own.module.css'

export type OwnWay = 'net' | 'own'

/** The reader of this view: undefined while asking, null where there is none (then "Från nätet" is not offered). */
export function usePieceReader(): PieceReader | null | undefined {
  const [r, setR] = useState<PieceReader | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    pieceReader().then(x => { if (live) setR(x) }, () => { if (live) setR(null) })
    return () => { live = false }
  }, [])
  return r && readerTurnedDown() ? null : r
}

interface Props {
  way: OwnWay
  reader: PieceReader | null
  /** places the piece; a sentence back means it could not be placed (it is shown, the card stays) */
  onPlace: (p: OwnPiece) => string | null
  onBack: () => void
  /** "Från nätet" gave up: go on in "Egna mått" */
  onOwn: () => void
}

type Stage =
  | { at: 'ask' }
  | { at: 'reading' }
  | { at: 'card'; origin: 'ai' | 'egen'; source: OwnPiece['source']; read: ProductReading | null; link?: string }

export function OwnFlow({ way, reader, onPlace, onBack, onOwn }: Props) {
  const [stage, setStage] = useState<Stage>(way === 'own' ? { at: 'card', origin: 'egen', source: 'matt', read: null } : { at: 'ask' })
  const [piece, setPiece] = useState<ProductReading>(() => blankReading('soffa'))
  const [corrected, setCorrected] = useState(false)
  const [link, setLink] = useState('')
  const [said, setSaid] = useState<string | null>(null)
  const ctl = useRef<AbortController | null>(null)
  // the sheet closes, or she goes back: a question still out is called off
  useEffect(() => () => { ctl.current?.abort() }, [])
  // the way changes under the same card (Från nätet gave up and Egna mått takes over)
  useEffect(() => { if (way === 'own') setStage(s => (s.at === 'card' ? s : { at: 'card', origin: 'egen', source: 'matt', read: null })) }, [way])

  const giveUp = (text: string | null) => {
    setSaid(text)
    setStage({ at: 'card', origin: 'egen', source: 'matt', read: null })
    onOwn()
  }
  const ask = async (input: { image?: Blob; link?: string }) => {
    if (!reader) { giveUp(null); return }
    // a new controller for every question: one that was stopped stays stopped
    const c = new AbortController()
    ctl.current = c
    setSaid(null)
    setStage({ at: 'reading' })
    try {
      const r = await reader.read(input, c.signal)
      if (c.signal.aborted) return
      setPiece(r)
      setCorrected(false)
      setStage({ at: 'card', origin: 'ai', source: input.image ? 'bild' : 'lank', read: r, ...(input.link ? { link: linkText(input.link) } : {}) })
    } catch (e) {
      if (ctl.current !== c) return
      const why = failureOf(e)
      if (why === 'cancelled') { setStage({ at: 'ask' }); return }
      if (why === 'declined') markTurnedDown()
      giveUp(failureText(why))
    } finally {
      if (ctl.current === c) ctl.current = null
    }
  }
  const place = () => {
    if (stage.at !== 'card') return
    const no = onPlace(pieceFrom(piece, { origin: stage.origin, source: stage.source, corrected, link: stage.link }))
    if (no) setSaid(no)
  }
  const back = <button type="button" id="own-back" className={`${hs.btn} ${hs.backBtn}`} onClick={() => { ctl.current?.abort(); onBack() }}>‹ Tillbaka</button>

  if (stage.at === 'ask') {
    const url = link.trim()
    return (
      <div className={hs.stack} id="net-ask">
        {back}
        <h3 className={os.heading}>Från nätet</h3>
        <p className={os.lead}>Ta en skärmbild av sidan där möbelns mått står, och välj den här. Eller klistra in länken, så gör jag ett försök.</p>
        {reader?.images && (
          <label className={`${hs.btn} ${hs.olive} ${os.pick}`} id="net-picture">
            <span>Välj en skärmbild</span>
            <input type="file" accept={reader.images.mediaTypes.join(',')} onChange={e => { const f = e.target.files?.[0]; e.currentTarget.value = ''; if (f) void ask({ image: f }) }} />
          </label>
        )}
        <form className={os.linkRow} onSubmit={e => { e.preventDefault(); if (url) void ask({ link: url }) }}>
          <label className={os.nameRow}>
            <span>Länk till möbeln</span>
            <input id="net-link" type="url" inputMode="url" autoComplete="off" autoCapitalize="off" spellCheck={false} placeholder="https://" value={link} onChange={e => setLink(e.target.value)} />
          </label>
          <button type="submit" id="net-read-link" className={hs.btn} disabled={!url}>Läs av länken</button>
        </form>
        <p className={hs.note}>Med bara en länk blir måtten en gissning. En skärmbild där måtten syns ger bäst svar.</p>
      </div>
    )
  }
  if (stage.at === 'reading') {
    return (
      <div className={`${hs.stack} ${os.reading}`} id="net-reading" role="status" aria-live="polite">
        <span className={os.spinner} aria-hidden="true" />
        <p className={os.readingText}>Jag läser av möbeln...</p>
        <p className={hs.note}>Det brukar ta en liten stund.</p>
        <button type="button" id="net-cancel" className={hs.btn} onClick={() => ctl.current?.abort()}>Avbryt</button>
      </div>
    )
  }
  const ai = stage.origin === 'ai'
  const anyCheck = piece.check.width || piece.check.depth || piece.check.height
  return (
    <div className={hs.stack} id={ai ? 'net-review' : 'own-form'}>
      {back}
      <h3 className={os.heading}>{ai ? 'Stämmer det här?' : 'Egna mått'}</h3>
      {said && <p className={os.said} id="own-said" role="status">{said}</p>}
      <PieceCard value={piece} chooseKind={!ai} readColour={ai && stage.read && !stage.read.colourReplaced ? { c: stage.read.colour, name: capital(stage.read.colourName) } : null}
        onChange={(next, what) => { setPiece(next); if (what === 'measure') setCorrected(true); if (said && what === 'measure') setSaid(null) }}
        lead={ai ? (
          <p className={os.lead} id="net-lead">
            {stage.source === 'lank'
              ? 'Jag har bara sett länken, så måtten är en gissning. Kontrollera dem mot sidan i butiken.'
              : anyCheck ? 'Så här läste jag av bilden. Kontrollera måtten som är markerade.' : 'Så här läste jag av bilden. Ändra om något inte stämmer.'}
            {stage.read?.material ? ` Material: ${stage.read.material}.` : ''}
          </p>
        ) : <p className={os.lead}>Välj vad det är och sätt måtten. Plus och minus ändrar 5 cm i taget.</p>}>
        <button type="button" id="own-place" className={`${hs.btn} ${hs.primary} ${os.place}`} onClick={place}>Lägg in i rummet</button>
      </PieceCard>
    </div>
  )
}

const capital = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)
