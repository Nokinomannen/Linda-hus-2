// Side panel for the 3D view, in two tools. Möblera: the room to work in, the catalogue, the items
// in that room, the selected item (turn, swap, colours) and the kitchen's colours. Färger: which
// room to paint, with its walls and floor, then the colour or surface of what was tapped, the
// house's colours, the front door and the kitchen.
// IdeasBar holds the ideas (variants: named sets of edits). Every edit goes into the active idea;
// the drawing data itself is never changed.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { changesSince, paintSpaceAt, roomOfItem, type Building, type FixtureItem } from './building'
import { activeVariant, createVariant, deleteVariant, edit, exportVariant, importVariant, renameVariant, selectVariant, useVariants, type Variant } from './store'
import { CatalogueItem, Icon, useCoarsePointer } from './ui'
import { saveFile } from '../shared'
import { CATEGORIES, FABRICS, FIXTURE_DEFAULTS, KITCHEN_BENCHTOPS, KITCHEN_FRONTS, WOOD_FINISHES, type Category, type FixtureType } from './Fixtures'
import { copyItem, normDeg } from './placement'
import type { Surface } from './textures'
import { LinkImport, useSample, type LinkResult } from './LinkImport'
import { PLAIN_NAMING, roomsPhrase, useRoomNaming } from './roomNaming'
import { ALL_SWATCHES, FACADE_PRESETS, FLOOR_SURFACES, HOUSE_COLOURS, WALL_PAINTS, palettesFor, setFloorSurface, type Palettes } from './palettes'
import type { StudioSaveState } from '../features/studio/contract'
import { SwapStrip } from '../features/studio/SwapStrip'
import { applySwap, swapCandidates } from '../features/studio/catalog/swap'
// moved to palettes.ts; re-exported here for now
export { FACADE_PRESETS, FLOOR_SURFACES, FLOOR_SWATCH, HOUSE_COLOURS, WALL_PAINTS } from './palettes'

/** room: the room the selection is in, for a wall the room on the clicked side; paint: the rooms
 *  whose wall paint that side sets (several for an open plan, none in the stairwell); point: where it was tapped */
export interface Selection { kind: string; id?: string; floor?: string; room?: string; paint?: string[]; point?: [number, number, number] }

/** The room the Möblera list and "add" work in. */
export interface RoomCtx { floorIdx: number; name: string }

/** Number field that commits on Enter or blur; shown in `unit`, stored in metres (mm, cm) or as-is. */
function Num({ label, value, unit, onCommit, step = 10, disabled }: { label: string; value: number; unit: 'mm' | 'cm' | 'm' | '°'; onCommit: (v: number) => void; step?: number; disabled?: boolean }) {
  const shown = unit === 'mm' ? Math.round(value * 1000) : unit === 'cm' ? Math.round(value * 100) : unit === 'm' ? Number(value.toFixed(3)) : Math.round(value)
  const [text, setText] = useState(String(shown))
  useEffect(() => setText(String(shown)), [shown])
  const commit = () => {
    const n = Number(text.replace(',', '.'))
    if (!Number.isFinite(n)) { setText(String(shown)); return }
    if (n === shown) return
    onCommit(unit === 'mm' ? n / 1000 : unit === 'cm' ? n / 100 : n)
  }
  return (
    <label className="field">
      <span>{label}</span>
      <span className="inp">
        <input id={`f-${label}`} inputMode="decimal" value={text} disabled={disabled} step={step}
          onChange={e => setText(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit() }} />
        <em>{unit}</em>
      </span>
    </label>
  )
}

export const PAINTS = [
  { c: '#ece8df', label: 'Vit' }, { c: '#1f1f1f', label: 'Svart' }, { c: '#b8693f', label: 'Terrakotta' },
  { c: '#7f8b84', label: 'Grågrön' }, { c: '#c8a35a', label: 'Mässing' }, { c: '#3e4a5a', label: 'Mörkblå' }, { c: '#d9cfbf', label: 'Sand' },
]
export const OAK_SWATCH = '#c9a27a'
/** Gutters and downpipes */
export const GUTTERS = [{ c: '#8f989c', label: 'Zink' }, { c: '#1c1c1c', label: 'Svart' }, { c: '#c3c7cb', label: 'Aluminium, silver' }]

/** A colour or surface by its name in the palettes above, for the list of changes; any other colour by its code. */
export function valueName(v: string) {
  const named = [
    ...WALL_PAINTS, ...FACADE_PRESETS, ...PAINTS, ...HOUSE_COLOURS, ...GUTTERS, ...FABRICS, ...ALL_SWATCHES,
    ...[...KITCHEN_FRONTS, ...KITCHEN_BENCHTOPS, ...WOOD_FINISHES, ...FLOOR_SURFACES].map(x => ({ c: x.v, label: x.label })),
  ].find(x => x.c.toLowerCase() === v.toLowerCase())
  return named ? named.label.toLowerCase() : v.startsWith('#') ? `egen färg ${v}` : v
}

function NameField({ name, onCommit }: { name: string; onCommit: (n: string) => void }) {
  const [v, setV] = useState(name)
  const commit = () => { const t = v.trim(); if (t && t !== name) onCommit(t); else setV(name) }
  return <input id="variant-name" className="name" aria-label="Idéns namn" value={v} onChange={e => setV(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit() }} />
}

/** A small drop-down that closes when you click elsewhere or press Esc. */
export function Menu({ label, children, className = '' }: { label: string; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const close = (e: PointerEvent) => { const d = ref.current; if (d?.open && !d.contains(e.target as Node)) d.open = false }
    // Esc closes only the menu; the 3D view's own Esc (deselect) listens on window, after this
    const esc = (e: KeyboardEvent) => {
      const d = ref.current
      if (e.key !== 'Escape' || !d?.open) return
      d.open = false
      d.querySelector('summary')?.focus()
      e.stopPropagation()
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc) }
  }, [])
  return (
    <details ref={ref} className={`viewmenu ${className}`}>
      <summary>{label}</summary>
      <div className="menu">{children}</div>
    </details>
  )
}

/** What the line beside the ideas says about keeping them, true to where they are kept. */
function keptText(saveState: StudioSaveState | undefined, persistence: 'shared' | 'device' | null | undefined) {
  if (saveState === 'not_kept' || persistence === null) return 'Det du ändrar sparas inte när du stänger sidan.'
  if (saveState === 'failed') return 'Det gick inte att spara just nu.'
  if (saveState === 'unsaved') return 'Ändringarna väntar på att sparas.'
  if (saveState === 'local_only' || persistence === 'device') return 'Allt du ändrar sparas i idén, på den här enheten.'
  return 'Allt du ändrar sparas i idén.'
}

/** A name for a new idea that no idea has yet: "Min idé", "Min idé 2", ... in the gift build. */
function freshName(variants: Variant[], house: boolean) {
  const taken = new Set(variants.map(v => v.name))
  const stem = house ? 'Min idé' : 'Idé'
  let n = house ? variants.filter(v => !v.base).length + 1 : variants.length + 1
  const name = (k: number) => (house && k === 1 ? stem : `${stem} ${k}`)
  while (taken.has(name(n))) n++
  return name(n)
}

/** "Pröva en ny idé" opens a field in the row: the idea gets her own name, then Klar. */
function NewIdea({ suggest, onCreate }: { suggest: string; onCreate: (name: string) => void }) {
  const [open, setOpen] = useState(false)
  const [v, setV] = useState('')
  if (!open) return <button id="idea-new" onClick={() => { setV(suggest); setOpen(true) }} title="En ny idé som börjar som den du tittar på"><Icon name="plus" size={16} /> Pröva en ny idé</button>
  const done = () => { const t = v.trim() || suggest; setOpen(false); onCreate(t) }
  return (
    <form className="idea-new" onSubmit={e => { e.preventDefault(); done() }} style={{ display: 'inline-flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
      <label htmlFor="idea-new-name">Vad vill du pröva?</label>
      <input id="idea-new-name" className="name" value={v} autoFocus onFocus={e => e.currentTarget.select()} onChange={e => setV(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setOpen(false) }} />
      <button id="idea-new-ok" type="submit" className="primary">Klar</button>
      <button type="button" onClick={() => setOpen(false)}>Avbryt</button>
    </form>
  )
}

/**
 * "Dina idéer": what is shown (the house as it is today, or one of her ideas), the comparison with
 * today, the list of changes and, under Mer, rename, copy and delete. An idea is a variant: a named
 * set of changes on top of the drawing, which itself never changes. With `house` the locked base
 * "Som det ser ut i dag" stands for the drawing, and the words are the gift build's.
 */
/** An idea's name short enough for the switch: "Förslag: Italienskt lantligt" reads "Italienskt lantligt". */
export const shortName = (name: string) => {
  const n = name.replace(/^Förslag:\s*/, '')
  return n.length > 20 ? `${n.slice(0, 19).trimEnd()}…` : n
}

export function IdeasBar({ base, before, setBefore, house = false, persistence, saveState }: {
  /** the home without any variant: what the changes are told against */
  base: Building
  before: boolean
  setBefore: (v: boolean) => void
  /** the gift build (StudioFeatures.house) */
  house?: boolean
  /** where the ideas are kept (StudioProps.persistence); kept somewhere: no file buttons */
  persistence?: 'shared' | 'device' | null
  /** how the last change fared (StudioProps.saveState): the line below says it */
  saveState?: StudioSaveState
}) {
  const s = useVariants()
  const active = s.variants.find(v => v.id === s.activeId) ?? null
  const baseIdea = s.variants.find(v => v.base) ?? null
  const own = active && !active.base ? active : null
  const [showChanges, setShowChanges] = useState(false)
  const [msg, setMsg] = useState('')
  const [sure, setSure] = useState<string | null>(null)
  // told against today's idea, in words: only what she changed, not the drawing's own state
  const changes = own ? changesSince(base, baseIdea?.state ?? null, own.state, valueName) : []
  // kept by the studio's host: copying and files are not needed to keep an idea
  const kept = persistence === 'shared' || persistence === 'device'
  // the gift build shows today and her ideas only; without a base the drawing stays a choice
  const showBare = !(house && baseIdea) || !active
  const copy = async () => {
    if (!own) return
    const json = exportVariant(own)
    try { await navigator.clipboard.writeText(json); setMsg('Idén är kopierad som text.') }
    catch { setMsg('Kopieringen nekades. Markera texten nedan och kopiera den.'); setShowChanges(true) }
  }
  const download = () => {
    if (!own) return
    const blob = new Blob([exportVariant(own)], { type: 'application/json' })
    void saveFile(blob, `ide-${own.name.replace(/\s+/g, '-').toLowerCase()}.json`)
  }
  const onImport = (file: File | undefined) => {
    if (!file) return
    file.text().then(t => { try { importVariant(t); setMsg('Idén är hämtad.') } catch (e) { setMsg((e as Error).message) } })
  }
  // a new idea starts as the one she is looking at, or as today: nothing she had disappears
  const create = (name: string) => {
    setBefore(false)
    setMsg('')
    createVariant(name, (active ?? baseIdea)?.state)
  }
  // the switch names the idea it goes back to, so "Min idé" never stands for another idea
  const mineLabel = own ? shortName(own.name) : 'Min idé'
  const line = msg || (!active ? 'Det första du ändrar blir en ny idé.'
    : before ? (house ? `Du ser huset som det ser ut i dag. Tryck på ${mineLabel} för att se din idé igen.` : 'Du ser bostaden utan dina ändringar. Tryck Efter för att se din idé igen.')
      : active.base ? 'Det här är huset som det ser ut i dag. Ändrar du något blir det en egen idé.'
        : keptText(saveState, persistence))
  const menu = !!own || !kept
  return (
    <div className="variantbar ideas">
      <span className="ideas-label" title="Varje idé är en egen uppsättning ändringar. Planlösningen ändras aldrig härifrån.">
        <Icon name="ide" size={18} /> Dina idéer
      </span>
      <select id="idea-select" aria-label="Visa huset som det är eller en idé" value={s.activeId ?? ''} onChange={e => { setBefore(false); setMsg(''); selectVariant(e.target.value || null) }}>
        {showBare && <option value="">Utan ändringar</option>}
        {baseIdea && <option value={baseIdea.id}>{baseIdea.name}</option>}
        {s.variants.filter(v => v !== baseIdea).map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
      </select>
      <NewIdea key={s.variants.length} suggest={freshName(s.variants, house)} onCreate={create} />
      {own && (house ? baseIdea : true) && (
        <div className="seg small beforeafter" role="group" aria-label={house ? 'Jämför med i dag' : 'Före och efter'}>
          <button id="show-before" className={before ? 'on' : ''} onClick={() => setBefore(true)} title={house ? 'Visa huset som det ser ut i dag' : 'Visa bostaden utan dina ändringar'}>{house ? 'Som i dag' : 'Före'}</button>
          <button id="show-after" className={before ? '' : 'on'} onClick={() => setBefore(false)} title={own ? `Visa ${own.name}` : 'Visa din idé'}>{house ? mineLabel : 'Efter'}</button>
        </div>
      )}
      {own && <button id="idea-changes" onClick={() => setShowChanges(x => !x)}>{changes.length === 1 ? '1 ändring' : `${changes.length} ändringar`}</button>}
      {menu && (
        <Menu label="Mer" className="more">
          {own && <label className="field"><span>Namn</span><NameField key={own.id} name={own.name} onCommit={n => renameVariant(own.id, n)} /></label>}
          {own && <button onClick={() => createVariant(`${own.name} (kopia)`, own.state)}>Gör en kopia av idén</button>}
          {own && !kept && <button onClick={copy}>Kopiera som text</button>}
          {own && !kept && <button onClick={download}>Ladda ner som fil</button>}
          {!kept && <label className="filebtn">Hämta idé från fil<input type="file" accept="application/json" onChange={e => onImport(e.target.files?.[0])} /></label>}
          {own && <button className="danger" onClick={() => {
            // asked here rather than with confirm(), which the published page's frame may not allow
            if (sure === own.id) { deleteVariant(own.id); setSure(null); setMsg('Idén är borttagen.') }
            else { setSure(own.id); setTimeout(() => setSure(null), 5000) }
          }}>{sure === own.id ? 'Tryck igen för att ta bort' : 'Ta bort idén'}</button>}
        </Menu>
      )}
      <span className="muted ideas-note" id="idea-note">{line}</span>
      {showChanges && own && (
        <div className="changes">
          {changes.length === 0 ? <p className="muted">Inga ändringar än. Tryck på något i bilden och ändra det.</p> : <ul>{changes.map((c, i) => <li key={i}>{c}</li>)}</ul>}
          {!kept && <textarea readOnly value={exportVariant(own)} rows={6} onFocus={e => e.currentTarget.select()} />}
        </div>
      )}
    </div>
  )
}

function findWall(b: Building, id: string) { for (const f of b.floors) { const w = f.walls.find(x => x.id === id); if (w) return { w, f } } return null }
function findOpening(b: Building, id: string) { for (const f of b.floors) { const o = f.openings.find(x => x.id === id); if (o) return { o, f } } return null }

const note = (name: string) => `Ändrat i idén ${name}.`

type Edit = Parameters<typeof edit>[0]
/** Shows a provisional edit in the view without storing it; null ends the preview. */
export type Preview = (fn: Edit | null) => void
type Colour = (fn: (c: string) => Edit) => { onPick: (c: string) => void; onPreview: (c: string | null) => void }

/** Run an edit and report where it went. `colour` gives a row of swatches its pick and its live preview. */
function useRun(preview: Preview) {
  const [msg, setMsg] = useState('')
  useVariants()
  const run = (fn: Edit) => setMsg(note(edit(fn)))
  const colour: Colour = fn => ({ onPick: c => run(fn(c)), onPreview: c => preview(c == null ? null : fn(c)) })
  return { msg, run, colour, isVariant: !!activeVariant() }
}

/**
 * The browser's colour picker. While it is dragged the colour is only previewed; it is stored once,
 * as one undo step, when the picker is closed (the native change event; React's onChange fires on
 * every input event).
 */
function ColourInput({ value, label, onPick, onPreview }: { value: string; label: string; onPick: (c: string) => void; onPreview?: (c: string | null) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  const [shown, setShown] = useState(value)
  useEffect(() => setShown(value), [value])
  const cb = useRef({ onPick, onPreview, value })
  cb.current = { onPick, onPreview, value }
  // while picking, `value` shows the preview, so the stored colour is kept from the first input event
  const live = useRef<{ timer: ReturnType<typeof setTimeout> | null; dirty: boolean; stored: string | null }>({ timer: null, dirty: false, stored: null })
  const stop = () => {
    const l = live.current
    if (l.timer) { clearTimeout(l.timer); l.timer = null }
    if (l.dirty) { l.dirty = false; cb.current.onPreview?.(null) }
    const stored = l.stored ?? cb.current.value
    l.stored = null
    return stored
  }
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const change = () => { const stored = stop(); if (el.value !== stored) cb.current.onPick(el.value) }
    // closed without a change (e.g. Esc): back to the stored colour
    const blur = () => { if (live.current.dirty) setShown(stop()) }
    el.addEventListener('change', change)
    el.addEventListener('blur', blur)
    return () => { el.removeEventListener('change', change); el.removeEventListener('blur', blur); stop() }
  }, [])
  const input = (c: string) => {
    setShown(c)
    const l = live.current
    l.stored ??= cb.current.value
    if (!cb.current.onPreview || l.timer) return
    l.timer = setTimeout(() => { l.timer = null; l.dirty = true; cb.current.onPreview?.(ref.current?.value ?? c) }, 80)
  }
  return <input ref={ref} type="color" value={shown} onChange={e => input(e.target.value)} aria-label={`${label}: egen färg`} />
}

function Swatches({ label, options, value, onPick, onPreview, onReset, input }: { label: string; options: { c: string; label: string }[]; value?: string; onPick: (c: string) => void; onPreview?: (c: string | null) => void; onReset?: () => void; input?: boolean }) {
  return (
    <div className="field">
      <span>{label}</span>
      <span className="swatches">
        {options.map(p => <button key={p.c} className={`swatch${value === p.c ? ' on' : ''}`} style={{ background: p.c }} title={p.label} aria-label={`${label}: ${p.label}`} onClick={() => onPick(p.c)} />)}
        {input && <ColourInput value={value && value.startsWith('#') ? value : '#cccccc'} label={label} onPick={onPick} onPreview={onPreview} />}
        {onReset && value && <button className="linkish" onClick={onReset}>Standard</button>}
      </span>
    </div>
  )
}

const typeLabel = (t: string) => FIXTURE_DEFAULTS[t as FixtureType]?.label ?? t

/**
 * Properties and appearance of the selected item: turn it a quarter, swap it for another of its
 * kind, its colours, and under Finjustera the small turns and its size. With `house` the sizes are
 * in centimetres and the item's coordinates are not shown.
 */
function ItemEditor({ b, it, run, colour, setSel, house = false }: { b: Building; it: FixtureItem; run: (fn: Edit) => void; colour: Colour; setSel: (s: Selection | null) => void; house?: boolean }) {
  const touch = useCoarsePointer()
  const [swapping, setSwapping] = useState(false)
  const look = FIXTURE_DEFAULTS[it.type as FixtureType]?.look ?? []
  const setItem = (p: Partial<FixtureItem>) => run(s => { s.items[it.id] = { ...(s.items[it.id] ?? {}), ...p } })
  const turn = (d: number) => setItem({ rotation_deg: normDeg((Number(it.rotation_deg) || 0) + d) })
  const itemColour = colour(c => s => { s.items[it.id] = { ...(s.items[it.id] ?? {}), color: c } })
  const unset = (k: 'color' | 'finish') => run(s => {
    const e = { ...(s.items[it.id] ?? {}) }
    delete e[k]
    s.items[it.id] = e
    const added = s.addedItems.find(x => x.id === it.id)
    if (added) delete added[k]
  })
  const room = roomOfItem(b, it)
  const nm = useRoomNaming()
  // only what can be swapped offers it: a press always does something
  const canSwap = useMemo(() => it.furniture && swapCandidates(it, 10).length > 1, [it])
  const unit = house ? 'cm' : 'mm'
  return (
    <section className="item-editor">
      <h3>{it.name} <span className="muted">{room ? nm.room(room) : nm.floor(it.floor)}{it.furniture ? ', möbel' : ', fast inredning'}{it.addition ? ', tillägg' : ''}{it.params?.source === 'moblera-at-mig' ? ', exempel' : ''}</span></h3>
      <p className="muted hint">{Math.round(it.size[0] * 100)} × {Math.round(it.size[1] * 100)} cm, {Math.round(it.height * 100)} cm hög</p>
      <div className="row big">
        <button id="item-turn" onClick={() => turn(90)} title={touch ? undefined : 'Shift+R'}><Icon name="vridH" size={18} /> Vrid 90°</button>
        {canSwap && <button id="item-swap" className={swapping ? 'on' : ''} aria-expanded={swapping} onClick={() => setSwapping(x => !x)}>Byt ut</button>}
      </div>
      {swapping && canSwap && (
        <SwapStrip item={it} onClose={() => setSwapping(false)} onPick={entry => run(s => applySwap(s, it.id, entry, b))} />
      )}
      {look.includes('fabric') && <Swatches label="Tyg" options={FABRICS} value={it.color} {...itemColour} onReset={() => unset('color')} input />}
      {look.includes('paint') && <Swatches label="Färg" options={PAINTS} value={it.color} {...itemColour} onReset={() => unset('color')} input />}
      {look.includes('wood') && (
        <div className="field">
          <span>Trä</span>
          <span className="swatches">
            {WOOD_FINISHES.map(f => <button key={f.v} className={`swatch${(it.finish ?? 'ek') === f.v ? ' on' : ''}`} style={{ background: f.swatch }} title={f.label} aria-label={`Trä: ${f.label}`} onClick={() => setItem({ finish: f.v })} />)}
            <em>{WOOD_FINISHES.find(f => f.v === (it.finish ?? 'ek'))?.label}</em>
          </span>
        </div>
      )}
      {it.link && <p><a href={it.link} target="_blank" rel="noreferrer">Produktsidan</a> <span className="muted">(länken öppnas i en ny flik)</span></p>}
      <details className="more-fields">
        <summary>Finjustera</summary>
        <div className="row"><span>Vrid</span>{[-90, -15, 15].map(dd => <button key={dd} onClick={() => turn(dd)}>{dd > 0 ? '+' : ''}{dd}°</button>)}</div>
        {!house && (
          <div className="pair">
            <Num label="X" unit="m" value={it.at[0]} onCommit={v => setItem({ at: [v, it.at[1]] })} />
            <Num label="Y" unit="m" value={it.at[1]} onCommit={v => setItem({ at: [it.at[0], v] })} />
          </div>
        )}
        <Num label="Vridning" unit="°" value={Number(it.rotation_deg) || 0} onCommit={v => setItem({ rotation_deg: normDeg(v) })} />
        <Num label="Bredd" unit={unit} value={it.size[0]} onCommit={v => setItem({ size: [v, it.size[1]] })} />
        <Num label="Djup" unit={unit} value={it.size[1]} onCommit={v => setItem({ size: [it.size[0], v] })} />
        <Num label="Höjd" unit={unit} value={it.height} onCommit={v => setItem({ height: v })} />
        <Num label="Över golv" unit={unit} value={Number(it.elevation) || 0} onCommit={v => setItem({ elevation: v })} />
      </details>
      <div className="row">
        <button onClick={() => { const copy = copyItem(b, it); run(s => { s.addedItems.push(copy) }); setSel({ kind: 'item', id: copy.id, floor: copy.floor }) }} title={touch ? undefined : 'Ctrl+D'}>Kopiera</button>
        <button className="danger" onClick={() => { run(s => { s.items[it.id] = null }); setSel(null) }} title={touch ? undefined : 'Delete'}>Ta bort</button>
      </div>
      <p className="muted hint">{touch ? 'Dra i bilden för att flytta.' : 'Dra i bilden för att flytta. R vrider 15°, Shift+R 90°, piltangenterna flyttar 1 cm. Håll Shift när du drar för att slippa fästet mot väggar och rutnät.'}</p>
    </section>
  )
}

/** The catalogue: search, then each thing with its footprint and size; tap to add, or drag into the view. */
function Palette({ categories, onAdd, onDropAt }: { categories: Category[]; onAdd: (type: string) => void; onDropAt?: (type: string, x: number, y: number) => void }) {
  const [q, setQ] = useState('')
  const all = Object.entries(FIXTURE_DEFAULTS) as [FixtureType, (typeof FIXTURE_DEFAULTS)[FixtureType]][]
  const ql = q.trim().toLowerCase()
  return (
    <div className="catalogue">
      {categories.length > 1 && <input className="search" type="search" placeholder="Sök, till exempel soffa eller säng" aria-label="Sök möbel" value={q} onChange={e => setQ(e.target.value)} />}
      {categories.map(cat => {
        const list = all.filter(([t, d]) => d.category === cat && (!ql || d.label.toLowerCase().includes(ql) || t.includes(ql)))
        if (!list.length) return null
        return (
          <div key={cat} className="cat">
            {categories.length > 1 && <h4>{cat}</h4>}
            <div className="palette grid2">
              {list.map(([type, d]) => <CatalogueItem key={type} type={type} label={d.label} size={d.size} shape={d.shape === 'rund' ? 'round' : 'box'} mime="application/x-nya-mobel" onAdd={() => onAdd(type)} onDropAt={onDropAt} />)}
            </div>
          </div>
        )
      })}
      {ql && !all.some(([t, d]) => categories.includes(d.category) && (d.label.toLowerCase().includes(ql) || t.includes(ql))) && <p className="muted">Inget heter så. Prova ett annat ord.</p>}
    </div>
  )
}

export const LINK_TYPES = (Object.entries(FIXTURE_DEFAULTS) as [FixtureType, (typeof FIXTURE_DEFAULTS)[FixtureType]][])
  .filter(([, d]) => d.furniture && CATEGORIES.includes(d.category) && d.category !== 'Fast inredning')
  .map(([v, d]) => ({ v, label: d.label, size: d.size, height: d.height }))

/** The room choice of a panel: every room of every floor, by floor. `''` is `empty`. */
function RoomSelect({ b, id, value, onChange, empty }: { b: Building; id: string; value: RoomCtx | null; onChange: (c: RoomCtx | null) => void; empty: string }) {
  const nm = useRoomNaming()
  return (
    <select id={id} value={value ? `${value.floorIdx}|${value.name}` : ''} onChange={e => { const [fi, ...n] = e.target.value.split('|'); onChange(e.target.value ? { floorIdx: Number(fi), name: n.join('|') } : null) }}>
      <option value="">{empty}</option>
      {b.floors.map((f, fi) => (
        <optgroup key={f.name} label={nm.floor(f.name)}>
          {[...new Set(f.rooms.map(r => r.name))].map(name => <option key={name} value={`${fi}|${name}`}>{nm.room(name)}</option>)}
        </optgroup>
      ))}
    </select>
  )
}

/** A remove button a finger can hit: at least 40 px square. */
const DEL_STYLE = { minWidth: 40, minHeight: 40 } as const

/**
 * Möblera: first the room to furnish, then the catalogue (search and what suits the room), the
 * items in the room with the furniture first and the fixed fittings folded away without a remove
 * button, the selected item, the kitchen's colours, and under Mer adding from a link.
 */
export function FurniturePanel({ b, sel, setSel, ctx, setCtx, onAdd, onDropAt, onAddCustom, onPreview, palette, house = false }: {
  b: Building
  sel: Selection | null
  setSel: (s: Selection | null) => void
  /** the room the panel works in: chosen at the top, where a new piece goes */
  ctx: RoomCtx | null
  setCtx: (c: RoomCtx | null) => void
  /** add a piece of the given type, in `room` when one is chosen */
  onAdd: (type: string, room?: RoomCtx | null) => void
  /** a catalogue entry let go over the view at this screen point */
  onDropAt?: (type: string, x: number, y: number) => void
  /** a piece read from a product page: its type with its own name, size, colour and link */
  onAddCustom?: (type: string, extra: Partial<FixtureItem>) => void
  onPreview: Preview
  /** the catalogue to add from; without it the engine's own short list is shown */
  palette?: ReactNode
  /** the gift build (StudioFeatures.house): sizes in cm */
  house?: boolean
}) {
  const { msg, run, colour } = useRun(onPreview)
  // reading a product page needs Claude; without it the section is not offered at all
  const sample = useSample()
  const touch = useCoarsePointer()
  const nm = useRoomNaming()
  const [q, setQ] = useState('')
  const itemSel = sel?.kind === 'item' && sel.id ? b.items.find(i => i.id === sel.id) ?? null : null
  const inRoom = useMemo(() => {
    if (!ctx) return []
    const fname = b.floors[ctx.floorIdx]?.name
    return b.items.filter(it => it.floor === fname && roomOfItem(b, it) === ctx.name)
  }, [b, ctx])
  const ql = q.trim().toLowerCase()
  const matches = (it: FixtureItem) => !ql || it.name.toLowerCase().includes(ql) || typeLabel(it.type).toLowerCase().includes(ql)
  const furniture = inRoom.filter(it => it.furniture)
  const fixed = inRoom.filter(it => !it.furniture)
  const listed = furniture.filter(matches)
  const fixedListed = fixed.filter(matches)
  const row = (it: FixtureItem, removable: boolean) => (
    <li key={it.id} className={sel?.id === it.id ? 'on' : ''}>
      <button className="name" onClick={() => setSel({ kind: 'item', id: it.id, floor: it.floor })}>{it.name}</button>
      {it.params?.source === 'moblera-at-mig' && <span className="tagx">exempel</span>}
      {it.addition && <span className="tagx">tillägg</span>}
      {removable && <button className="del" style={DEL_STYLE} aria-label={`Ta bort ${it.name}`} title="Ta bort" onClick={() => { run(s => { s.items[it.id] = null }); if (sel?.id === it.id) setSel(null) }}>×</button>}
    </li>
  )
  return (
    <div className="editpanel">
      {itemSel && <ItemEditor key={itemSel.id} b={b} it={itemSel} run={run} colour={colour} setSel={setSel} house={house} />}

      <section>
        <h3>Lägg till möbel</h3>
        <label className="field">
          <span>Rum</span>
          <RoomSelect b={b} id="room-ctx" value={ctx} onChange={setCtx} empty="Mitt i bilden" />
        </label>
        <p className="muted hint">{touch ? 'Tryck på en möbel' : 'Klicka på en möbel'} så hamnar den {ctx ? `i ${nm.inSentence(ctx.name)}` : 'mitt i bilden'}, eller dra in den i bilden dit du vill ha den.</p>
        {palette ?? <Palette categories={CATEGORIES.filter(c => c !== 'Fast inredning')} onAdd={t => onAdd(t, ctx)} onDropAt={onDropAt} />}
      </section>

      {ctx && (
        <section>
          <h3>I {nm.inSentence(ctx.name)}</h3>
          {inRoom.length > 8 && <input className="search" type="search" placeholder="Sök i rummet" aria-label="Sök i rummet" value={q} onChange={e => setQ(e.target.value)} />}
          {listed.length === 0 ? <p className="muted">{furniture.length ? 'Inget här heter så.' : 'Inga möbler här ännu.'}</p> : <ul className="roomlist" id="room-furniture">{listed.map(it => row(it, true))}</ul>}
          {fixed.length > 0 && (
            <details className="more-fields" id="room-fixed">
              <summary>Fast inredning ({fixed.length})</summary>
              <ul className="roomlist">{fixedListed.map(it => row(it, false))}</ul>
              <p className="muted hint">Det som hör till huset, som kök och öppen spis, står kvar. Tryck på det för att ändra färg.</p>
            </details>
          )}
          {furniture.length > 1 && (
            <div className="row">
              <button className="danger" onClick={() => { run(s => { for (const it of furniture) s.items[it.id] = null }); if (itemSel && furniture.some(f => f.id === itemSel.id)) setSel(null) }}>
                Ta bort alla möbler i rummet ({furniture.length})
              </button>
            </div>
          )}
        </section>
      )}

      <section>
        <h3>Köket</h3>
        <Swatches label="Luckor" options={KITCHEN_FRONTS.map(f => ({ c: f.v === 'ek' ? OAK_SWATCH : f.v, label: f.label }))} value={b.materials.fronts === 'ek' ? OAK_SWATCH : b.materials.fronts}
          {...colour(c => s => { s.materials.fronts = c === OAK_SWATCH ? 'ek' : c })} onReset={() => run(s => { delete s.materials.fronts })} input />
        <Swatches label="Bänkskiva" options={KITCHEN_BENCHTOPS.map(f => ({ c: f.v === 'ek' ? OAK_SWATCH : f.v, label: f.label }))} value={b.materials.benchtop === 'ek' ? OAK_SWATCH : b.materials.benchtop}
          onPick={c => run(s => { s.materials.benchtop = c === OAK_SWATCH ? 'ek' : c })} onReset={() => run(s => { delete s.materials.benchtop })} />
      </section>

      {onAddCustom && sample && (
        <details className="more-fields" id="furniture-more">
          <summary>Mer</summary>
          <section>
            <h3>Lägg till från länk</h3>
            <LinkImport what="möbel" types={LINK_TYPES} onCreate={(r: LinkResult) => onAddCustom(r.type, { name: r.name, size: r.size, height: r.height, ...(r.color ? { color: r.color } : {}), ...(r.link ? { link: r.link } : {}), note: r.note })} />
          </section>
        </details>
      )}
      {msg && <p className="muted">{msg}</p>}
    </div>
  )
}

/** Swatch-like buttons for the floor surfaces, from the region's palette. */
function FloorChoice({ value, onPick, pal, label }: { value?: string; onPick: (v: Surface) => void; pal: Palettes; label?: string }) {
  return (
    <div className="field" style={{ gridTemplateColumns: '1fr', gap: 4 }}>
      {label && <span>{label}</span>}
      <div className="chips" role="group" aria-label={label ?? 'Golv'}>
        {pal.floors.map(f => (
          <button key={f.v} className={`chip${value === f.v ? ' on' : ''}`} aria-pressed={value === f.v} onClick={() => onPick(f.v)}>
            <span className="swatch inline" style={{ background: pal.floorSwatch[f.v] }} /> {f.label}
          </button>
        ))}
      </div>
    </div>
  )
}

/** The front door's two choices, as big buttons. */
export function EntranceChoice({ b, run }: { b: Building; run: (fn: Edit) => void }) {
  if (!b.entrance) return null
  const now = b.materials.entrance ?? b.entrance.drawn
  return (
    <div className="seg big" role="group" aria-label="Enkeldörr eller dubbeldörr">
      {b.entrance.leaves.map(v => (
        <button key={v} id={`entrance-${v}`} className={now === v ? 'on' : ''} onClick={() => run(s => { s.materials.entrance = v })}>{v === 'enkeldörr' ? 'Enkeldörr' : 'Dubbeldörr'}</button>
      ))}
    </div>
  )
}

/** The rooms a room's wall paint covers: the room, or every label of the open space it is part of. */
function paintRoomsOf(b: Building, c: RoomCtx): { label: string; rooms: string[]; ownFloor: boolean } | null {
  const f = b.floors[c.floorIdx]
  const r = f?.rooms.find(x => x.name === c.name)
  if (!f || !r) return null
  if (r.polygon) return { label: r.name, rooms: [r.name], ownFloor: true }
  const space = paintSpaceAt(b, c.floorIdx, r.at)
  return { label: space?.rooms.length ? space.label : r.name, rooms: space?.rooms.length ? space.rooms : [r.name], ownFloor: false }
}

/** The room a selection is in, as a room of the list: the side of a wall that was tapped, or a floor's room. */
function roomOfSel(b: Building, sel: Selection | null): RoomCtx | null {
  if (!sel?.floor) return null
  const fi = b.floors.findIndex(f => f.name === sel.floor)
  if (fi < 0) return null
  const name = sel.kind === 'wall' ? sel.paint?.[0] : sel.kind === 'floor' ? sel.room : undefined
  return name && b.floors[fi].rooms.some(r => r.name === name) ? { floorIdx: fi, name } : null
}

/**
 * Färger och material. At the top: which room to paint, with the walls and the floor of just that
 * room (or of the whole floor), so a thin wall never has to be hit. Then what was tapped in the
 * view: the facade, the roof, a window, a piece of furniture or the front door. The house's
 * colours, the front door and the kitchen are always below. The colours are the region's
 * (palettesFor): Umbrian in the south.
 */
export function ColourPanel({ b, sel, setSel, onPreview, room = null, house = false }: {
  b: Building
  sel: Selection | null
  setSel: (s: Selection | null) => void
  onPreview: Preview
  /** the room in view, chosen when nothing else says which room */
  room?: RoomCtx | null
  /** the gift build (StudioFeatures.house) */
  house?: boolean
}) {
  const { msg, run, colour } = useRun(onPreview)
  const nm = useRoomNaming()
  const pal = palettesFor(b.site?.region)
  const [scope, setScope] = useState<'rum' | 'plan'>('rum')
  const [pick, setPick] = useState<RoomCtx | null>(() => roomOfSel(b, sel) ?? room)
  // a tap on a wall or a floor in a room chooses that room here
  const selRoom = roomOfSel(b, sel)
  useEffect(() => { if (selRoom) { setPick(selRoom); setScope('rum') } }, [selRoom?.floorIdx, selRoom?.name]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (room && !pick) setPick(room) }, [room?.floorIdx, room?.name]) // eslint-disable-line react-hooks/exhaustive-deps
  const wallSel = sel?.kind === 'wall' && sel.id ? findWall(b, sel.id) : null
  const openSel = sel?.kind === 'opening' && sel.id ? findOpening(b, sel.id) : null
  const itemSel = sel?.kind === 'item' && sel.id ? b.items.find(i => i.id === sel.id) ?? null : null
  const outside = wallSel && wallSel.w.kind === 'yttervägg' && !(sel?.paint?.length)
  const front = openSel && b.entrance?.id === openSel.o.id
  const facadeRow = <Swatches label="Fasad" value={b.materials.facade} input options={pal.facade} {...colour(c => s => { s.materials.facade = c })} />
  const roofRow = <Swatches label="Tak" value={b.materials.roof} input options={pal.house} {...colour(c => s => { s.materials.roof = c })} />
  const framesRow = <Swatches label="Fönster och dörrar" value={b.materials.frames} input options={pal.house} {...colour(c => s => { s.materials.frames = c })} />

  // ---------- the room to paint ----------
  const f = pick ? b.floors[pick.floorIdx] : undefined
  const space = pick ? paintRoomsOf(b, pick) : null
  const whole = scope === 'plan'
  const wallKeys = f && space ? (whole ? [`wall:${f.name}`] : space.rooms.map(r => `wall:${f.name}:${r}`)) : []
  const floorKey = f && space ? (whole || !space.ownFloor ? `floor:${f.name}` : `floor:${f.name}:${pick!.name}`) : ''
  const wallNow = wallKeys.length ? b.materials[wallKeys[0]] ?? (f ? b.materials[`wall:${f.name}`] : undefined) : undefined
  const floorNow = floorKey ? b.materials[floorKey] ?? (f ? b.materials[`floor:${f.name}`] : undefined) : undefined
  const roomSection = (
    <section className="focus paint-room" id="paint-room-section">
      <h3>Vilket rum vill du måla?</h3>
      <label className="field">
        <span>Rum</span>
        <RoomSelect b={b} id="paint-room" value={pick} onChange={c => { setPick(c); setScope('rum') }} empty="Välj rum" />
      </label>
      {f && space && (
        <>
          <div className="seg small" role="group" aria-label="Vad som målas">
            <button id="paint-scope-room" className={whole ? '' : 'on'} onClick={() => setScope('rum')}>Bara {nm === PLAIN_NAMING ? space.label : roomsPhrase(space.rooms, nm.inSentence)}</button>
            <button id="paint-scope-floor" className={whole ? 'on' : ''} onClick={() => setScope('plan')}>Hela våningen</button>
          </div>
          <Swatches label="Väggar" options={pal.walls} value={wallNow} {...colour(c => s => { for (const k of wallKeys) s.materials[k] = c })} onReset={() => run(s => { for (const k of wallKeys) delete s.materials[k] })} input />
          <FloorChoice label="Golv" pal={pal} value={floorNow} onPick={v => run(s => setFloorSurface(s, floorKey, v))} />
          {!whole && !space.ownFloor && <p className="muted hint">Golvet här hör ihop med resten av våningen.</p>}
        </>
      )}
      {!sel && <p className="muted hint">Du kan också trycka direkt i bilden på det du vill ändra: en vägg, fasaden, taket, ett golv, en möbel eller ytterdörren.</p>}
    </section>
  )
  // the room comes first unless something else was tapped: then that thing does
  const otherFocus = !!(itemSel || openSel || outside || sel?.kind === 'roof')

  return (
    <div className="editpanel colours">
      {!otherFocus && roomSection}

      {wallSel && !outside && !(sel?.paint?.length) && (
        <section className="focus">
          <h3>Väggfärg på hela {nm.floor(wallSel.f.name)}</h3>
          <p className="muted hint">{sel?.room === 'Trappan' ? 'Väggen står i trapphuset, som inte är ett eget rum. Tryck på väggens andra sida för att måla rummet där, eller välj rummet ovanför.' : 'Tryck på väggen från rummets sida, eller välj rummet ovanför, för att måla bara det rummet.'}</p>
          <Swatches label="Kulör" options={pal.walls} value={b.materials[`wall:${wallSel.f.name}`]} {...colour(c => s => { s.materials[`wall:${wallSel.f.name}`] = c })} onReset={() => run(s => { delete s.materials[`wall:${wallSel.f.name}`] })} input />
        </section>
      )}
      {outside && <section className="focus"><h3>Fasadens färg</h3>{facadeRow}</section>}
      {sel?.kind === 'roof' && <section className="focus"><h3>Takets färg</h3>{roofRow}</section>}
      {sel?.kind === 'floor' && sel.floor && !sel.room && (
        <section className="focus">
          <h3>Golv <span className="muted">{sel.floor}</span></h3>
          <FloorChoice pal={pal} value={b.materials[`floor:${sel.floor}`]} onPick={v => run(s => setFloorSurface(s, `floor:${sel.floor}`, v))} />
          <p className="muted hint">Gäller hela våningen utom rum med eget golv.</p>
        </section>
      )}
      {front && (
        <section className="focus">
          <h3>Ytterdörren</h3>
          <p className="muted">Pröva hur entrén ser ut med en dörr eller två.</p>
          <EntranceChoice b={b} run={run} />
        </section>
      )}
      {openSel && !front && <section className="focus"><h3>{openSel.o.kind === 'fönster' ? 'Fönstrets' : 'Dörrens'} färg <span className="muted">gäller alla fönster och dörrar</span></h3>{framesRow}</section>}
      {itemSel && <ItemEditor key={itemSel.id} b={b} it={itemSel} run={run} colour={colour} setSel={setSel} house={house} />}

      {otherFocus && roomSection}

      <section>
        <h3>Husets färger</h3>
        {!outside && facadeRow}
        {sel?.kind !== 'roof' && roofRow}
        {!(openSel && !front) && framesRow}
        <Swatches label="Hängrännor och stuprör" value={b.materials.gutters} options={GUTTERS} {...colour(c => s => { s.materials.gutters = c })} onReset={() => run(s => { delete s.materials.gutters })} />
      </section>
      {b.entrance && !front && (
        <section>
          <h3>Ytterdörren</h3>
          <p className="muted hint">Pröva enkeldörr med sidoparti eller dubbeldörr. Planlösningen ändras inte.</p>
          <EntranceChoice b={b} run={run} />
        </section>
      )}
      <section>
        <h3>Köket</h3>
        <Swatches label="Luckor" options={KITCHEN_FRONTS.map(f => ({ c: f.v === 'ek' ? OAK_SWATCH : f.v, label: f.label }))} value={b.materials.fronts === 'ek' ? OAK_SWATCH : b.materials.fronts}
          {...colour(c => s => { s.materials.fronts = c === OAK_SWATCH ? 'ek' : c })} onReset={() => run(s => { delete s.materials.fronts })} input />
        <Swatches label="Bänkskiva" options={KITCHEN_BENCHTOPS.map(f => ({ c: f.v === 'ek' ? OAK_SWATCH : f.v, label: f.label }))} value={b.materials.benchtop === 'ek' ? OAK_SWATCH : b.materials.benchtop}
          onPick={c => run(s => { s.materials.benchtop = c === OAK_SWATCH ? 'ek' : c })} onReset={() => run(s => { delete s.materials.benchtop })} />
      </section>
      {msg && <p className="muted">{msg}</p>}
    </div>
  )
}
