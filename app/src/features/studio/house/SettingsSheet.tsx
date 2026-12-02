// "Inställningar": every setting of the house build in one sheet, top right. Ljuset, Visa, Dina
// möbler (the two furnishings, a copy to keep and where her work is saved), Mina idéer, Skicka en bild, Hjälp, and what few will need folded under "För den som vill mer". It
// opens over any place and closes back to exactly where she was.
import { useState, type ReactNode } from 'react'
import type { DayPart } from '../../../core/geometry/sun'
import { changesSince, type Building } from '../../../engine/building'
import { valueName } from '../../../engine/EditPanel'
import { chooseQuality, useQuality, type Setting } from '../../../engine/Render'
import { createVariant, deleteVariant, renameVariant, selectVariant, useVariants } from '../../../engine/store'
import { STYLE_LIST, type StyleId } from '../catalog'
import type { Furnishing } from '../design/modes'
import { Modes } from '../own/Modes'
import { Sheet, type Cover } from './Sheet'
import { WALK_FOV, WALK_FOV_MAX, WALK_FOV_MIN } from './prefs'
import hs from './house.module.css'

const PARTS: { id: DayPart; label: string }[] = [{ id: 'morgon', label: 'Morgon' }, { id: 'dag', label: 'Dag' }, { id: 'kvall', label: 'Kväll' }, { id: 'natt', label: 'Natt' }]
const QUALITY: { v: Setting; label: string }[] = [{ v: 'auto', label: 'Automatiskt' }, { v: 'lag', label: 'Snabbare' }, { v: 'mellan', label: 'Lagom' }, { v: 'hog', label: 'Vackrare' }]
/** 14.5 is "14:30". */
export const clockText = (h: number) => { const m = Math.round(h * 60); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}` }

function Switch({ id, label, checked, onChange }: { id: string; label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className={hs.setRow} htmlFor={id}>
      <span>{label}</span>
      <input id={id} type="checkbox" role="switch" className={hs.switch} checked={checked} onChange={e => onChange(e.target.checked)} />
    </label>
  )
}

export interface SettingsProps {
  onClose: () => void
  onCover?: (c: Cover | null) => void
  /** her furniture: the two furnishings that come with the house, and a copy of hers to keep and to read back; null when she cannot change anything */
  furniture: { furnishing: Furnishing; onListing: () => void; onEmpty: () => void; saveCopy: () => Promise<string>; loadCopy: (file: File) => Promise<string> } | null
  /** a touch screen (an iPad): the words about saving are about Safari and the home screen */
  touch: boolean
  /** where her work is kept: her account and this browser, this browser only, or nowhere */
  kept: 'account' | 'device' | null
  light: { parts: Record<DayPart, number>; part: DayPart | null; hour: number; onPart: (p: DayPart) => void; onHour: (h: number) => void } | null
  rooms: boolean; setRooms: (v: boolean) => void
  dims: boolean; setDims: (v: boolean) => void
  /** the neighbours and the trees; undefined when the house has no surroundings */
  site?: boolean; setSite: (v: boolean) => void
  large: boolean; setLarge: (v: boolean) => void
  /** the ideas; null when she cannot change anything */
  ideas: { base: Building; comparing: boolean; setComparing: (v: boolean) => void } | null
  onSnapshot?: () => void
  snapshotBusy?: boolean
  onTips: () => void
  onMeasure?: () => void
  style: StyleId; setStyle: (s: StyleId) => void
  /** how wide she sees while walking, in degrees */
  walkFov?: { value: number; set: (v: number) => void }
  /** the laptop only: the mouse captured while walking */
  lockMouse?: { on: boolean; set: (v: boolean) => void }
  onReset: () => void
  /** what the footer says about saving */
  saved: ReactNode
  credits?: ReactNode
}

export function SettingsSheet(p: SettingsProps) {
  const [exact, setExact] = useState(false)
  return (
    <Sheet id="settings-sheet" title="Inställningar" onClose={p.onClose} onCover={p.onCover} width={420} height={1} outsideCloses>
      {p.light && (
        <section className={hs.sec} aria-labelledby="set-light">
          <h3 id="set-light">Ljuset</h3>
          <div className={hs.light} role="group" aria-label="Tid på dagen">
            {PARTS.map(x => (
              <button key={x.id} type="button" id={`light-${x.id}`} className={hs.btn} aria-pressed={p.light!.part === x.id} onClick={() => p.light!.onPart(x.id)}>
                <span>{x.label}</span><small>{clockText(p.light!.parts[x.id])}</small>
              </button>
            ))}
          </div>
          <div className={hs.stack} style={{ marginTop: 8 }}>
            <button type="button" id="light-exact" className={`${hs.btn} ${hs.quiet}`} aria-expanded={exact} onClick={() => setExact(x => !x)}>Välj en exakt tid</button>
            {exact && (
              <label className={hs.stack}>
                <span>Klockan {clockText(p.light.hour)}</span>
                <input id="sun-hour" className={hs.slider} type="range" min={5} max={23} step={0.25} value={p.light.hour} onChange={e => p.light!.onHour(Number(e.target.value))} aria-label="Klockslag" />
              </label>
            )}
          </div>
        </section>
      )}
      <section className={hs.sec} aria-labelledby="set-show">
        <h3 id="set-show">Visa</h3>
        <Switch id="chk-rooms" label="Rummens namn" checked={p.rooms} onChange={p.setRooms} />
        <Switch id="chk-dims" label="Mått på väggarna" checked={p.dims} onChange={p.setDims} />
        {p.site !== undefined && <Switch id="chk-site" label="Grannhusen och träden" checked={p.site} onChange={p.setSite} />}
        <Switch id="chk-large" label="Större text" checked={p.large} onChange={p.setLarge} />
      </section>
      {p.furniture && <Furniture {...p.furniture} touch={p.touch} kept={p.kept} />}
      {p.ideas && <Ideas {...p.ideas} />}
      {p.onSnapshot && (
        <section className={hs.sec}>
          <button type="button" id="snapshot" className={hs.btn} style={{ width: '100%', justifyContent: 'flex-start' }} disabled={p.snapshotBusy} onClick={p.onSnapshot}>Skicka en bild</button>
        </section>
      )}
      <section className={hs.sec} aria-labelledby="set-help">
        <h3 id="set-help">Hjälp</h3>
        <div className={hs.stack}>
          <button type="button" id="tips-again" className={hs.btn} onClick={p.onTips}>Visa tipsen igen</button>
          <details className={hs.more}>
            <summary>Så fungerar det</summary>
            <ol className={hs.howto}>
              <li>{p.touch ? 'Tryck' : 'Klicka'} på ett rum för att gå dit.</li>
              <li>{p.touch ? 'Dra med fingret för att snurra rummet. Nyp eller tryck på plus för att komma närmare.' : 'Dra med musen för att snurra rummet. Rulla med mushjulet eller klicka på plus för att komma närmare.'}</li>
              <li>{p.touch ? 'Tryck' : 'Klicka'} på en möbel för att flytta, vrida eller byta den.</li>
              {!p.touch && <li>När du går runt: pil upp eller W går framåt, pil vänster och höger vänder dig. I en trappa räcker det att gå framåt.</li>}
              <li>Ångra finns alltid uppe till vänster.</li>
              <li>Allt sparas av sig självt.</li>
            </ol>
          </details>
        </div>
      </section>
      {p.walkFov && (
        <section className={hs.sec}>
          <label className={hs.stack} htmlFor="walk-fov">
            <span>Hur mycket du ser när du går runt</span>
            <input id="walk-fov" type="range" min={WALK_FOV_MIN} max={WALK_FOV_MAX} step={5} value={p.walkFov.value} onChange={e => p.walkFov!.set(Number(e.target.value))} aria-valuetext={p.walkFov.value <= 50 ? 'Smalt' : p.walkFov.value >= 80 ? 'Mycket brett' : p.walkFov.value >= 65 ? 'Brett' : 'Lagom'} />
            <span className={hs.setRow} aria-hidden="true"><small>Smalare</small><small>Bredare</small></span>
          </label>
        </section>
      )}
      <details className={`${hs.sec} ${hs.more}`}>
        <summary>För den som vill mer</summary>
        <div className={hs.stack}>
          {p.onMeasure && <button type="button" id="tool-measure" className={hs.btn} onClick={p.onMeasure}>Mät avstånd</button>}
          <Quality />
          <label className={hs.setRow}>
            <span>Stil för förslag</span>
            <select id="furnish-style" value={p.style} onChange={e => p.setStyle(e.target.value as StyleId)}>
              {STYLE_LIST.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          {p.lockMouse && <Switch id="chk-lock" label="Fånga musen när jag går runt" checked={p.lockMouse.on} onChange={p.lockMouse.set} />}
          <button type="button" id="settings-reset" className={hs.btn} onClick={() => { chooseQuality('auto'); p.walkFov?.set(WALK_FOV); p.onReset() }}>Som från början</button>
        </div>
      </details>
      <footer className={hs.foot}>
        {p.saved}
        {p.credits}
      </footer>
    </Sheet>
  )
}

function Quality() {
  const { setting } = useQuality()
  return (
    <label className={hs.setRow}>
      <span>Bildkvalitet</span>
      <select id="quality" value={setting} onChange={e => chooseQuality(e.target.value as Setting)}>
        {QUALITY.map(q => <option key={q.v} value={q.v}>{q.label}</option>)}
      </select>
    </label>
  )
}

/** The share symbol of Safari, as it looks in its bar. */
const ShareMark = () => (
  <svg width={28} height={34} viewBox="0 0 36 44" aria-hidden="true" style={{ flex: 'none' }}>
    <rect x={4} y={14} width={28} height={28} rx={4} fill="none" stroke="currentColor" strokeWidth={2} />
    <path d="M18 4v24M11 11l7-7 7 7" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

/** Where her work is kept, in a sentence or two: on an iPad about Safari and the home screen, on a computer about this browser. */
export function keptText(touch: boolean, kept: 'account' | 'device' | null): string {
  if (kept === null) return 'Den här webbläsaren kan inte spara det du gör. Spara en kopia om du vill ha kvar det.'
  if (touch) return 'Safari på iPad kan ta bort det som är sparat om du inte öppnar huset på sju dagar. Lägg huset på hemskärmen, så finns det kvar: tryck på dela-knappen och välj Lägg till på hemskärmen.'
  return kept === 'account'
    ? 'Huset sparas på ditt konto och i den här webbläsaren. Spara en kopia gör en säkerhetskopia som du kan hämta igen.'
    : 'Huset sparas i den här webbläsaren. Spara en kopia gör en säkerhetskopia som du kan hämta igen.'
}

/** "Dina möbler": the two furnishings that come with the house, a copy of hers to keep and to read back, and where her work is saved. */
function Furniture({ furnishing, onListing, onEmpty, saveCopy, loadCopy, touch, kept }: NonNullable<SettingsProps['furniture']> & { touch: boolean; kept: 'account' | 'device' | null }) {
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const run = (work: Promise<string>) => { setBusy(true); setMsg(''); work.then(setMsg, () => setMsg('Det gick inte den här gången.')).finally(() => setBusy(false)) }
  return (
    <section className={hs.sec} aria-labelledby="set-furniture">
      <h3 id="set-furniture">Dina möbler</h3>
      <div className={hs.stack}>
        <Modes id="set-modes" furnishing={furnishing} onListing={onListing} onEmpty={onEmpty} />
        <button type="button" id="copy-save" className={hs.btn} disabled={busy} onClick={() => run(saveCopy())}>Spara en kopia</button>
        <label className={hs.btn} id="copy-load" aria-disabled={busy || undefined}>Hämta en kopia<input type="file" accept="application/json,.json" style={{ display: 'none' }} disabled={busy} onChange={e => { const f = e.target.files?.[0]; e.currentTarget.value = ''; if (f) run(loadCopy(f)) }} /></label>
        {msg && <p className={hs.note} role="status" id="copy-msg">{msg}</p>}
        <p className={hs.note} id="storage-note" data-kept={kept ?? 'none'} style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          {touch && kept !== null && <ShareMark />}
          <span>{keptText(touch, kept)}</span>
        </p>
      </div>
    </section>
  )
}

/** "Mina idéer": the idea she looks at, comparing with today, and the few things to do with ideas. */
function Ideas({ base, comparing, setComparing }: { base: Building; comparing: boolean; setComparing: (v: boolean) => void }) {
  const s = useVariants()
  const active = s.variants.find(v => v.id === s.activeId) ?? null
  const baseIdea = s.variants.find(v => v.base) ?? null
  const own = active && !active.base ? active : null
  const [naming, setNaming] = useState<null | 'rename' | 'new'>(null)
  const [text, setText] = useState('')
  const [sure, setSure] = useState(false)
  const [list, setList] = useState(false)
  const [changes, setChanges] = useState(false)
  const [msg, setMsg] = useState('')
  // her one house is "Mitt hus" from the start: the first change makes it (store: setFirstIdeaName)
  const shownName = own?.name ?? 'Mitt hus'
  const all = own ? changesSince(base, baseIdea?.state ?? null, own.state, valueName) : []
  const others = s.variants.filter(v => v.id !== s.activeId)
  const commit = () => {
    const n = text.trim()
    if (naming === 'rename' && own && n) renameVariant(own.id, n)
    if (naming === 'new' && n) { setComparing(false); createVariant(n, (active ?? baseIdea)?.state) }
    setNaming(null)
  }
  return (
    <section className={hs.sec} aria-labelledby="set-ideas" data-ideas={s.variants.length}>
      <h3 id="set-ideas">Mina idéer</h3>
      <div className={hs.setRow}>
        <span>Du tittar på: <strong id="idea-current">{shownName}</strong></span>
        {own && <button type="button" id="idea-rename" className={hs.btn} onClick={() => { setText(own.name); setNaming('rename') }}>Byt namn</button>}
      </div>
      {naming && (
        <form className={hs.field} onSubmit={e => { e.preventDefault(); commit() }}>
          <input type="text" aria-label={naming === 'new' ? 'Vad vill du pröva?' : 'Idéns namn'} placeholder={naming === 'new' ? 'Vad vill du pröva?' : ''} value={text} onChange={e => setText(e.target.value)} autoFocus />
          <button type="submit" className={`${hs.btn} ${hs.olive}`}>Klar</button>
        </form>
      )}
      {own && baseIdea && <Switch id="idea-compare" label="Jämför med hur huset ser ut i dag" checked={comparing} onChange={setComparing} />}
      <div className={hs.stack} style={{ marginTop: 8 }}>
        <button type="button" id="idea-new" className={hs.btn} onClick={() => { setText(''); setNaming('new') }}>Pröva en ny idé</button>
        {own && <button type="button" id="idea-copy" className={hs.btn} onClick={() => createVariant(`${own.name} (kopia)`, own.state)}>Gör en kopia av idén</button>}
        {others.length > 0 && <button type="button" id="idea-switch" className={hs.btn} aria-expanded={list} onClick={() => setList(x => !x)}>Byt till en annan idé</button>}
        {list && others.map(v => <button key={v.id} type="button" className={`${hs.btn} ${hs.quiet}`} data-idea={v.id} onClick={() => { setComparing(false); selectVariant(v.id); setList(false) }}>{v.base ? 'Huset som det är i dag' : v.name}</button>)}
        {own && <button type="button" id="idea-changes" className={hs.btn} aria-expanded={changes} onClick={() => setChanges(x => !x)}>Visa alla ändringar</button>}
        {changes && own && (all.length ? <ul className={hs.changes}>{all.map((c, i) => <li key={i}>{c}</li>)}</ul> : <p className={hs.note}>Inga ändringar än.</p>)}
        {own && !sure && <button type="button" id="idea-delete" className={hs.btn} onClick={() => setSure(true)}>Ta bort idén</button>}
        {own && sure && (
          <div className={hs.ask} role="alertdialog" aria-label="Ta bort idén">
            <p style={{ margin: 0 }}>Vill du ta bort idén {own.name}? Det går inte att ångra.</p>
            <button type="button" id="idea-delete-yes" className={hs.btn} onClick={() => { deleteVariant(own.id); setSure(false); setComparing(false); setMsg('Idén är borttagen.') }}>Ta bort idén</button>
            <button type="button" className={`${hs.btn} ${hs.olive}`} onClick={() => setSure(false)}>Behåll den</button>
          </div>
        )}
        {msg && <p className={hs.note} role="status">{msg}</p>}
      </div>
    </section>
  )
}
