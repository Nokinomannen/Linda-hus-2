// The card she always sees before a custom piece is placed: the piece drawn in its proportions,
// its name, and width, depth and height with plus and minus (5 cm a press) and a field to type in.
// "Egna mått" is the same card with the kinds to choose from and nothing read by anyone; "Ändra
// måtten" is the same card again for a piece that already stands in the room.
//
// Everything a reading holds is shown as text (React escapes it); nothing is ever set as HTML.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { clampCm, DIMS, KIND_DEFAULTS, MAX_CM, MIN_CM, STEP_CM, type Dim, type PieceKind, type ProductReading } from '../../../core/import'
import hs from '../house/house.module.css'
import { coloursFor, DIM_LABEL, KIND_CHOICES } from './kinds'
import { PieceSketch } from './PieceSketch'
import os from './own.module.css'

/** One measure: minus, the number to type, plus. A typed number takes effect when she leaves the field or presses Enter. */
function Measure({ dim, value, check, onChange }: { dim: Dim; value: number; check: boolean; onChange: (cm: number) => void }) {
  const [text, setText] = useState(String(value))
  const typing = useRef(false)
  useEffect(() => { if (!typing.current) setText(String(value)) }, [value])
  const commit = () => {
    typing.current = false
    const n = Number(text.replace(',', '.').replace(/[^\d.]/g, ''))
    if (!Number.isFinite(n) || n <= 0) { setText(String(value)); return }
    const cm = clampCm(n)
    setText(String(cm))
    if (cm !== value) onChange(cm)
  }
  const label = DIM_LABEL[dim]
  return (
    <div className={os.measure} data-dim={dim} data-check={check || undefined}>
      <span className={os.measureName} id={`own-${dim}-label`}>{label}</span>
      <div className={os.stepper} role="group" aria-labelledby={`own-${dim}-label`}>
        <button type="button" id={`own-${dim}-minus`} className={`${hs.btn} ${os.step}`} aria-label={`${label}: ${STEP_CM} cm mindre`} disabled={value <= MIN_CM} onClick={() => onChange(clampCm(value - STEP_CM))}>−</button>
        <label className={os.number}>
          <input id={`own-${dim}`} type="text" inputMode="numeric" autoComplete="off" value={text} aria-label={`${label} i centimeter`}
            onChange={e => { typing.current = true; setText(e.target.value) }} onBlur={commit}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }} onFocus={e => e.currentTarget.select()} />
          <span aria-hidden="true">cm</span>
        </label>
        <button type="button" id={`own-${dim}-plus`} className={`${hs.btn} ${os.step}`} aria-label={`${label}: ${STEP_CM} cm mer`} disabled={value >= MAX_CM} onClick={() => onChange(clampCm(value + STEP_CM))}>+</button>
      </div>
      {check && <p className={os.check} id={`own-${dim}-check`}>Kontrollera det här måttet</p>}
    </div>
  )
}

export interface PieceCardProps {
  /** the piece as it stands now */
  value: ProductReading
  onChange: (next: ProductReading, what: 'measure' | 'other') => void
  /** "Egna mått": the kinds to choose from */
  chooseKind?: boolean
  /** a line above the measures (what the reading was made from) */
  lead?: ReactNode
  /** hide the name and the colours ("Ändra måtten") */
  measuresOnly?: boolean
  /** the colour the reading found, kept as a choice of its own beside the named ones */
  readColour?: { c: string; name: string } | null
  children?: ReactNode
}

export function PieceCard({ value, onChange, chooseKind, lead, measuresOnly, readColour, children }: PieceCardProps) {
  const v = value
  const setKind = (kind: PieceKind) => {
    if (kind === v.kind) return
    const d = KIND_DEFAULTS[kind], was = KIND_DEFAULTS[v.kind]
    // a name and measures she has not touched follow the kind; her own stay
    const untouched = v.width === was.width && v.depth === was.depth && v.height === was.height
    const offered = coloursFor(kind)
    onChange({
      ...v, kind,
      name: !v.name.trim() || v.name === was.label ? d.label : v.name,
      ...(untouched ? { width: d.width, depth: d.depth, height: d.height } : {}),
      colour: offered.some(c => c.c === v.colour) ? v.colour : d.colour,
    }, 'other')
  }
  const colours = coloursFor(v.kind)
  const extra = readColour && !colours.some(c => c.c.toLowerCase() === readColour.c.toLowerCase()) ? readColour : null
  return (
    <div className={os.card} id="own-card" data-kind={v.kind}>
      {chooseKind && (
        <div className={os.kinds} role="group" aria-label="Vad är det för möbel?">
          {KIND_CHOICES.map(k => <button key={k.kind} type="button" className={hs.btn} data-kind-choice={k.kind} aria-pressed={v.kind === k.kind} onClick={() => setKind(k.kind)}>{k.label}</button>)}
        </div>
      )}
      <div className={os.picture}><PieceSketch kind={v.kind} width={v.width} depth={v.depth} height={v.height} colour={v.colour} /></div>
      {lead}
      {!measuresOnly && (
        <label className={os.nameRow}>
          <span>Namn</span>
          <input id="own-name" type="text" maxLength={60} autoComplete="off" value={v.name} onChange={e => onChange({ ...v, name: e.target.value }, 'other')} />
        </label>
      )}
      <div className={os.measures}>
        {DIMS.map(dim => (
          <Measure key={dim} dim={dim} value={v[dim]} check={v.check[dim]}
            onChange={cm => onChange({ ...v, [dim]: cm, check: { ...v.check, [dim]: false } }, 'measure')} />
        ))}
      </div>
      {!measuresOnly && (
        <div className={os.colours}>
          <span className={os.measureName} id="own-colour-label">Färg</span>
          <div className={os.swatches} role="group" aria-labelledby="own-colour-label">
            {extra && (
              <button type="button" className={hs.swatch} data-swatch="read" aria-pressed={v.colour.toLowerCase() === extra.c.toLowerCase()} onClick={() => onChange({ ...v, colour: extra.c }, 'other')}>
                <span className={hs.chip} style={{ background: extra.c }} /><span>{extra.name || 'Som på bilden'}</span>
              </button>
            )}
            {colours.map(c => (
              <button key={c.c} type="button" className={hs.swatch} data-swatch={c.name} aria-pressed={v.colour.toLowerCase() === c.c.toLowerCase()} onClick={() => onChange({ ...v, colour: c.c }, 'other')}>
                <span className={hs.chip} style={{ background: c.c }} /><span>{c.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {children}
    </div>
  )
}
