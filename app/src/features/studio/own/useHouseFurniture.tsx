// The house build's own furniture steps, kept out of Studio.tsx: placing a custom piece ("Från
// nätet", "Egna mått"), changing its measures later, the two furnishings that come with the house
// ("Som på bilderna", "Tomt hus", for the house and for one room), and saving and reading a copy of
// her furnishing. Studio hands in what it knows (the building as shown, the room in focus, its own
// placing helpers) and gets back what the sheets and docks need.
//
// Every step is one `edit` of the working copy, so one press of Ångra takes it back; a step that
// would discard something of hers asks first, in a card over whatever is open.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { MAX_CM, MIN_CM, type ProductReading } from '../../../core/import'
import type { ConfirmedModel, Design, HouseProject, Idea } from '../../../core/model'
import { newId } from '../../../core/model/ids'
import { reconcileIdea } from '../../../core/storage'
import { COPY_FILENAME, copyText, makeCopy, readCopy, refusalText } from '../../../core/storage/houseCopy'
import { engineTypeOf } from '../../../engine/buildBuilding'
import { emptyState, itemFloor, migrateState, roomOfItem, type Building, type FixtureItem, type P2, type VariantState } from '../../../engine/building'
import { fitsIn, pushInside } from '../../../engine/dragLimit'
import { centroidOf } from '../../../engine/garden'
import type { Pose } from '../../../engine/placement'
import { activeVariant, edit } from '../../../engine/store'
import { capability } from '../../../shared'
import { catalog } from '../catalog'
import { ideaFromVariant, variantFromIdea, type Frame } from '../design/bridge'
import { readIdea } from '../design/houseSave'
import { emptyFurniture, furnishingOf, herPieces, looseFurniture, restoreListing, type Furnishing } from '../design/modes'
import hs from '../house/house.module.css'
import { readPref, writePref } from '../house/prefs'
import { Sheet, type Cover } from '../house/Sheet'
import { itemOf, kindOfItem, type OwnPiece } from './kinds'
import { PieceCard } from './PieceCard'
import os from './own.module.css'

interface Focus { floor: number; room: string }

export interface HouseFurnitureCtx {
  /** the house chrome is on and she may furnish */
  on: boolean
  /** the building as shown (her idea applied) and the building alone */
  b: Building
  base: Building
  /** the locked base idea's working copy ("Som på bilderna"), and the building with it applied */
  listing: VariantState | null
  listingB: Building
  /** her idea's working copy as it is now (null before the first change) */
  state: VariantState | null
  focus: Focus | null
  selectedId: string | null
  project: HouseProject
  frame: Frame
  design: Design
  /** the catalogue's own placing for a new piece: a free place in sight in the room */
  placeInSight: (row: string, room: Building['floors'][number]['rooms'][number], floor: number, o: { size: [number, number]; height: number; elevation: number }) => { at: P2; rot: number; inView?: boolean } | null
  /** the nearest free place to a piece inside an outline */
  freeSpot: (it: FixtureItem, poly: P2[] | null, first?: P2[]) => Pose | null
  /** the outline a piece in a room stays inside */
  limitOf: (floor: number, room: string) => P2[] | null
  say: (text: string) => void
  sayUndo: (text: string) => void
  select: (it: { id: string; floor: string } | null) => void
  pulse: (id: string) => void
  closeSheet: () => void
  /** runs once a closed sheet has given the picture back */
  afterSheet: (fn: () => void) => void
  onCover: (c: Cover | null) => void
  /** the room in a sentence ("köket"), and the adjective's ending for it */
  roomWord: (room: string) => string
  roomAgree: (room: string, common: string, neuter: string) => string
  friendly: (name: string) => string
  /** a touch screen (an iPad) */
  touch: boolean
  /** she has changed something on this visit (and it was saved) */
  changed: boolean
  /** nothing else is asking for her eyes: no sheet, no other tip, no flight */
  quiet: boolean
  /** the tips are on (off in test mode unless asked for) */
  tips: boolean
}

interface Ask { title: string; text: string; yes: string; no: string; run: () => void }

const cmOf = (m: number) => Math.round(m * 100)
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const round3 = (p: P2): P2 => [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000]

/** The room's extents along its longest wall and across it, in metres, and that wall's turn in degrees. */
function roomBox(poly: P2[]): { along: number; across: number; rot: number } {
  let best = 0, ex = 1, ey = 0
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], c = poly[(i + 1) % poly.length], L = Math.hypot(c[0] - a[0], c[1] - a[1])
    if (L > best) { best = L; ex = (c[0] - a[0]) / L; ey = (c[1] - a[1]) / L }
  }
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity
  for (const p of poly) {
    const u = p[0] * ex + p[1] * ey, v = -p[0] * ey + p[1] * ex
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v)
  }
  return { along: u1 - u0, across: v1 - v0, rot: (Math.atan2(ey, ex) * 180) / Math.PI }
}

/** A place inside the outline, nearest `from`, whatever it stands in there; null when the footprint fits nowhere. */
function insideSpot(poly: P2[], size: [number, number], from: P2, rots: number[]): Pose | null {
  for (const rot of rots) {
    const p = pushInside(poly, size, from, rot)
    if (p && fitsIn(poly, size, p, rot)) return { at: p, rot }
  }
  for (let rad = 0.1; rad <= 8; rad += 0.1) {
    const n = Math.max(8, Math.round((2 * Math.PI * rad) / 0.2))
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2, at: P2 = [from[0] + Math.cos(a) * rad, from[1] + Math.sin(a) * rad]
      for (const rot of rots) if (fitsIn(poly, size, at, rot)) return { at, rot }
    }
  }
  return null
}

/** The one-time tip on a touch screen: why the home screen, and how. */
export const HOME_TIP = 'Safari kan ta bort det du har sparat om du inte öppnar huset på sju dagar. Lägg huset på hemskärmen, så finns det kvar: tryck på dela-knappen och välj Lägg till på hemskärmen.'

/** Whether the page runs from the home screen already. */
function standalone(): boolean {
  try { return (navigator as unknown as { standalone?: boolean }).standalone === true || !!window.matchMedia?.('(display-mode: standalone)').matches } catch { return false }
}

/** Offers a file through the viewer (the `downloads` capability), else as a plain download link. */
async function offerFile(filename: string, text: string): Promise<'saved' | 'declined' | 'failed'> {
  const plainLink = (): 'saved' | 'failed' => {
    try {
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      a.style.display = 'none'
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => { try { URL.revokeObjectURL(url) } catch { /* gone already */ } }, 5000)
      return 'saved'
    } catch { return 'failed' }
  }
  let dl: { save(f: { filename: string; data: string }): Promise<unknown> } | null = null
  try { dl = await capability<{ save(f: { filename: string; data: string }): Promise<unknown> }>('downloads') } catch { dl = null }
  if (!dl) return plainLink()
  try { await dl.save({ filename, data: text }); return 'saved' } catch (e) {
    const code = (e as { code?: string } | null)?.code
    if (code === 'declined') return 'declined'
    // the viewer cannot save here at all: the plain way is the last one left
    if (code === 'unavailable' || code === 'not_granted' || code === 'capability_disabled' || code === 'capability_removed') return plainLink()
    return 'failed'
  }
}

export interface HouseFurniture {
  /** the Lägg till sheet's "Från nätet" and "Egna mått" */
  own: { onPlace: (p: OwnPiece) => string | null } | undefined
  /** what the furniture of the house is now, and the two switches */
  furnishing: Furnishing
  onListing: () => void
  onEmptyHouse: () => void
  /** "Töm rummet" and "Möblera rummet som på bilderna" for the room in focus (the second only when it would change something) */
  onEmptyRoom: () => void
  onRestoreRoom: (() => void) | undefined
  saveCopy: () => Promise<string>
  loadCopy: (file: File) => Promise<string>
  /** "Ändra måtten" for the selected piece, when it is one of her own */
  onResize: (() => void) | undefined
  /** the question that waits, and the measures sheet: laid over the chrome */
  overlay: ReactNode
  /** something of this hook is open over the chrome (for the tests' probe) */
  open: 'confirm' | 'size' | null
}

export function useHouseFurniture(c: HouseFurnitureCtx): HouseFurniture {
  const [ask, setAsk] = useState<Ask | null>(null)
  const [sizing, setSizing] = useState<string | null>(null)
  const ctx = useRef(c)
  ctx.current = c
  const { b, base, listing, focus } = c
  const state = c.state ?? listing ?? emptyState()
  const modelRev = c.project.model?.rev ?? 0

  // the measures sheet follows the selection: another piece, or none, closes it
  useEffect(() => { if (sizing && c.selectedId !== sizing) setSizing(null) }, [sizing, c.selectedId])
  useEffect(() => { if (!c.on) { setAsk(null); setSizing(null) } }, [c.on])

  // Esc answers no
  useEffect(() => {
    if (!ask) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); setAsk(null) } }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [ask])
  // the tip about the home screen: once, on a touch screen, a moment after her first change of the
  // visit was saved (never when the page already runs from the home screen)
  const [homeTip, setHomeTip] = useState(false)
  useEffect(() => {
    if (!c.on || !c.touch || !c.changed || !c.tips || standalone() || readPref<boolean>('homeTip')) return
    const t = setTimeout(() => setHomeTip(true), 2500)
    return () => clearTimeout(t)
  }, [c.on, c.touch, c.changed, c.tips])
  const homeTipDone = () => { setHomeTip(false); writePref('homeTip', true) }
  const confirm = (a: Ask) => { c.closeSheet(); setAsk(a) }
  const inRoom = (bb: Building, f: Focus) => (it: FixtureItem) => it.furniture && itemFloor(bb, it) === f.floor && roomOfItem(bb, it) === f.room

  // ---- a piece of her own ----
  const place = (p: OwnPiece): string | null => {
    const f = c.focus
    const fl = f ? b.floors[f.floor] : undefined, r = fl?.rooms.find(x => x.name === f!.room)
    if (!f || !fl || !r) return 'Gå in i ett rum först, så lägger jag möbeln där.'
    const { catalogId, fields } = itemOf(p)
    const row = catalog.get(catalogId)
    if (!row) return 'Den möbeln går inte att lägga in just nu.'
    const size: [number, number] = [p.width / 100, p.depth / 100], height = p.height / 100
    if (fl.ceilingHeight && height > fl.ceilingHeight + 0.001) return `Den får inte plats i det här rummet. Den är ${p.height} cm hög och taket är ${cmOf(fl.ceilingHeight)} cm.`
    const poly = c.limitOf(f.floor, f.room)
    const box = poly ? roomBox(poly) : null
    const rots = box ? [box.rot, box.rot + 90] : [0, 90]
    const mid: P2 = poly ? centroidOf(poly) : r.at ?? [0, 0]
    const it: FixtureItem = {
      id: newId('furn'), floor: fl.name, type: engineTypeOf(row.id), name: p.name, room: r.name, at: mid, size, rotation_deg: rots[0], height, elevation: 0,
      furniture: true, status: 'assumption', added: true, catalogId: row.id, ...fields,
    }
    // as every new piece lands: a free place in sight; else the nearest free place to the middle of
    // the room; else inside the room where it stands in something (she is told); else not at all
    let pose: Pose | null = null, inTheWay = false
    const seen = c.placeInSight(row.id, r, f.floor, { size, height, elevation: 0 })
    if (seen && (!poly || fitsIn(poly, size, seen.at, seen.rot))) pose = { at: seen.at, rot: seen.rot }
    if (!pose) for (const rot of rots) { pose = c.freeSpot({ ...it, rotation_deg: rot }, poly); if (pose) break }
    if (!pose && poly) { pose = insideSpot(poly, size, mid, rots); inTheWay = !!pose }
    if (!pose) {
      if (!box) return 'Den får inte plats i det här rummet.'
      const long = Math.max(box.along, box.across), big = Math.max(p.width, p.depth)
      return big > cmOf(long)
        ? `Den får inte plats i det här rummet. Den är ${big} cm ${p.width >= p.depth ? 'bred' : 'djup'} och rummet är ${cmOf(long)} cm.`
        : `Den får inte plats i det här rummet. Den är ${p.width} cm bred och ${p.depth} cm djup, och rummet är ${cmOf(box.along)} gånger ${cmOf(box.across)} cm.`
    }
    it.at = round3(pose.at)
    it.rotation_deg = Math.round(pose.rot * 100) / 100
    c.closeSheet()
    // one step: the piece is added, selected, and Ångra takes it away again
    edit(s => { s.addedItems.push(it) }, p.origin === 'ai' ? 'link_import' : 'user')
    c.select({ id: it.id, floor: it.floor })
    c.pulse(it.id)
    const where = c.roomWord(r.name)
    c.sayUndo(inTheWay ? `${c.friendly(it.name)} står i ${where}, men det är trångt där. Dra den dit du vill ha den.` : `${c.friendly(it.name)} står i ${where}. Dra den dit du vill ha den.`)
    return null
  }

  // ---- her measures, later ----
  const sized = sizing ? b.items.find(x => x.id === sizing) ?? null : null
  const custom = (it: FixtureItem | undefined | null) => !!it && it.furniture && (it.params?.origin === 'ai' || it.params?.origin === 'egen')
  const selected = c.selectedId ? b.items.find(x => x.id === c.selectedId) : undefined
  const resize = (it: FixtureItem, next: ProductReading): string | null => {
    const size: [number, number] = [next.width / 100, next.depth / 100], height = next.height / 100
    const fi = itemFloor(b, it), fl = b.floors[fi]
    if (fl?.ceilingHeight && height > fl.ceilingHeight + 0.001) return `Så hög får den inte plats. Taket är ${cmOf(fl.ceilingHeight)} cm.`
    const poly = c.limitOf(fi, roomOfItem(b, it))
    const rot = Number(it.rotation_deg) || 0
    // it grows where it stands, and moves the least it must to stay inside its room
    const at = poly ? pushInside(poly, size, it.at, rot) : it.at
    if (!at || (poly && !fitsIn(poly, size, at, rot))) return 'Så stor får den inte plats i det här rummet.'
    edit(s => {
      const e = { ...(s.items[it.id] ?? {}) }
      e.size = size
      e.height = height
      e.at = round3(at)
      // a measure she has set herself is no longer a guess
      if (it.params && it.params.guess) e.params = { ...it.params, guess: false }
      s.items[it.id] = e
    }, 'user', { merge: `size:${it.id}`, mergeMs: 10 * 60 * 1000 })
    return null
  }

  // ---- the two furnishings ----
  const hers = herPieces(base, state, listing)
  const furnishing = furnishingOf(base, state, listing)
  const emptyHouse = () => {
    const run = () => {
      if (!looseFurniture(base, activeVariant()?.state ?? state).length) { c.say('Huset är redan tomt.'); return }
      edit(s => { emptyFurniture(base, s) })
      c.select(null)
      c.sayUndo('Huset är tomt nu.')
    }
    if (!hers.length) { c.closeSheet(); run(); return }
    confirm({ title: 'Vill du tömma huset?', text: 'Alla lösa möbler tas bort, även dina egna. Köket, badrummen och annat som sitter fast står kvar. Du kan ångra.', yes: 'Ja, töm huset', no: 'Nej, behåll möblerna', run })
  }
  const toListing = () => {
    if (!listing) return
    const run = () => {
      edit(s => { restoreListing(base, s, listing) })
      c.select(null)
      c.sayUndo('Möblerna står som på bilderna igen.')
    }
    if (furnishing === 'bilderna') { c.closeSheet(); c.say('Möblerna står redan som på bilderna.'); return }
    if (!hers.length) { c.closeSheet(); run(); return }
    confirm({ title: 'Som på bilderna?', text: 'Vill du ställa tillbaka möblerna som på bilderna? Dina egna möbler i huset tas bort. Du kan ångra.', yes: 'Ja, ställ tillbaka', no: 'Nej, behåll mina', run })
  }
  const hereNow = focus ? b.items.filter(inRoom(b, focus)) : []
  const hereThen = focus && listing ? c.listingB.items.filter(inRoom(c.listingB, focus)) : []
  const hersIds = new Set(hers.map(it => it.id))
  const hersHere = hereNow.filter(it => hersIds.has(it.id))
  const emptyRoom = () => {
    const f = c.focus
    if (!f || !hereNow.length) { c.closeSheet(); return }
    const ids = hereNow.map(it => it.id)
    const name = c.roomWord(f.room)
    const run = () => {
      edit(s => { emptyFurniture(base, s, ids) })
      c.select(null)
      c.sayUndo(`${cap(name)} är ${c.roomAgree(f.room, 'tom', 'tomt')} nu.`)
    }
    if (!hersHere.length) { c.closeSheet(); run(); return }
    confirm({ title: `Vill du tömma ${name}?`, text: 'Dina egna möbler i rummet tas bort. Du kan ångra.', yes: 'Ja, töm rummet', no: 'Nej, behåll möblerna', run })
  }
  // offered when the room is not as on the pictures: something of the listing is gone from it, or something there is hers
  const roomDiffers = !!focus && !!listing && hereThen.length > 0 && (hersHere.length > 0 || hereThen.some(t => !hereNow.some(n => n.id === t.id)) || hereNow.some(n => !hereThen.some(t => t.id === n.id)))
  const restoreRoom = () => {
    const f = c.focus
    if (!f || !listing) return
    const remove = hereNow.map(it => it.id), restore = hereThen.map(it => it.id)
    const name = c.roomWord(f.room)
    const run = () => {
      edit(s => { restoreListing(base, s, listing, { remove, restore }) })
      c.select(null)
      c.sayUndo(`${cap(name)} är ${c.roomAgree(f.room, 'möblerad', 'möblerat')} som på bilderna.`)
    }
    if (!hersHere.length) { c.closeSheet(); run(); return }
    confirm({ title: `Möblera ${name} som på bilderna?`, text: 'Dina egna möbler i rummet tas bort. Du kan ångra.', yes: 'Ja, ställ tillbaka', no: 'Nej, behåll mina', run })
  }

  // ---- a copy to keep, and a copy read back ----
  const ideaNow = (): Idea | null => {
    const v = activeVariant()
    if (!v) return null
    return ideaFromVariant(c.frame, v, c.design.ideas.find(i => i.id === v.id), modelRev, new Date().toISOString())
  }
  const saveCopy = async (): Promise<string> => {
    try {
      const idea = ideaNow()
      if (!idea) return 'Det finns inget att spara än.'
      const how = await offerFile(COPY_FILENAME, copyText(makeCopy(c.project.meta.id, idea, modelRev)))
      return how === 'saved' ? 'Kopian är sparad.' : how === 'declined' ? 'Ingen kopia sparades.' : 'Det gick inte att spara en kopia här.'
    } catch { return 'Det gick inte att spara en kopia här.' }
  }
  const loadCopy = async (file: File): Promise<string> => {
    try {
      const text = await file.text()
      const now = ideaNow()
      const r = readCopy(text, {
        house: c.project.meta.id, readIdea, modelRev,
        // a copy from before the file had a version: the studio's own working copy, lifted to an idea
        fromState: (st, name) => {
          if (!st || typeof st !== 'object') return null
          try { return ideaFromVariant(c.frame, { id: now?.id ?? newId('idea'), name, created: '', state: migrateState(st as VariantState) }, undefined, modelRev, new Date().toISOString()) } catch { return null }
        },
      })
      if (!r.ok) return refusalText(r.reason)
      let idea = r.copy.idea
      const model = c.project.model
      // made against another version of the house: what no longer exists there is dropped
      if (model && r.copy.modelRev !== modelRev) idea = reconcileIdea(model as ConfirmedModel, idea).idea
      const next = variantFromIdea(c.project, c.frame, idea).state
      c.closeSheet()
      // one step: her furnishing is the copy's, and Ångra brings back what was there
      edit(s => { Object.assign(s, JSON.parse(JSON.stringify(next)) as VariantState) })
      c.select(null)
      c.sayUndo('Kopian är hämtad. Så här såg det ut när du sparade den.')
      return 'Kopian är hämtad.'
    } catch { return refusalText('unreadable') }
  }

  const overlay = !c.on ? null : (
    <>
      {homeTip && c.quiet && !ask && !sized && (
        <div className={`${hs.tip} ${hs.plateBox}`} role="status" id="tip-home">
          <p>{HOME_TIP}</p>
          <button type="button" className={hs.btn} onClick={homeTipDone}>Jag förstår</button>
        </div>
      )}
      {sized && (
        <Sheet id="size-sheet" title="Ändra måtten" onClose={() => setSizing(null)} onCover={c.onCover} width={400} height={0.6}>
          <SizeCard key={sized.id} it={sized} onResize={next => resize(sized, next)} onDone={() => setSizing(null)} />
        </Sheet>
      )}
      {ask && (
        <div className={os.confirmVeil} id="confirm-veil" onPointerDown={e => { if (e.target === e.currentTarget) setAsk(null) }}>
          <div className={`${os.confirm} ${hs.plateBox}`} role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-text" id="confirm">
            <h2 id="confirm-title">{ask.title}</h2>
            <p id="confirm-text">{ask.text}</p>
            <div className={os.confirmBtns}>
              <button type="button" id="confirm-no" className={`${hs.btn} ${hs.olive}`} autoFocus onClick={() => setAsk(null)}>{ask.no}</button>
              <button type="button" id="confirm-yes" className={hs.btn} onClick={() => { const a = ask; setAsk(null); a.run() }}>{ask.yes}</button>
            </div>
          </div>
        </div>
      )}
    </>
  )

  return {
    own: c.on && focus ? { onPlace: place } : undefined,
    furnishing,
    onListing: toListing,
    onEmptyHouse: emptyHouse,
    onEmptyRoom: emptyRoom,
    onRestoreRoom: roomDiffers ? restoreRoom : undefined,
    saveCopy, loadCopy,
    onResize: c.on && custom(selected) ? () => { c.closeSheet(); setSizing(selected!.id) } : undefined,
    overlay,
    open: ask ? 'confirm' : sized ? 'size' : null,
  }
}

/** "Ändra måtten": the card's measures for a piece that stands in the room; every press shows at once and the whole visit to the sheet is one step for Ångra. */
function SizeCard({ it, onResize, onDone }: { it: FixtureItem; onResize: (next: ProductReading) => string | null; onDone: () => void }) {
  const clamp = (cm: number) => Math.min(MAX_CM, Math.max(MIN_CM, Math.round(cm)))
  const now: ProductReading = {
    kind: kindOfItem(it), name: it.name, width: clamp(it.size[0] * 100), depth: clamp(it.size[1] * 100), height: clamp(it.height * 100),
    colour: it.color && /^#[0-9a-f]{6}$/i.test(it.color) ? it.color : '#b3ab9e', colourName: '', material: '',
    check: { width: false, depth: false, height: false }, kindReplaced: false, colourReplaced: false,
  }
  const [said, setSaid] = useState<string | null>(null)
  return (
    <div className={hs.stack} id="size-form">
      {said && <p className={os.said} id="size-said" role="status">{said}</p>}
      <PieceCard value={now} measuresOnly onChange={next => setSaid(onResize(next))}
        lead={<p className={os.lead}>Plus och minus ändrar 5 cm i taget. Du ser ändringen i rummet direkt.</p>}>
        <button type="button" id="size-done" className={`${hs.btn} ${hs.olive} ${os.place}`} onClick={onDone}>Klar</button>
      </PieceCard>
    </div>
  )
}
