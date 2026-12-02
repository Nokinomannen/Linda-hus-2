// Trädgård: the side panel for the plot. A catalogue of outdoor things (sheds, bins, decks, fences,
// plants, furniture, cars), the selected item's size, look and warnings, drawing fences and
// surfaces point by point, "Föreslå med AI" (Claude places items from a sentence, into a new
// variant) and "Lägg till från länk". Every change goes into the active variant with edit().
import { useMemo, useState } from 'react'
import { emptyState, wallDir, type Building, type P2, type VariantState } from './building'
import { activeVariant, createVariant, edit, useVariants } from './store'
import { area, boundaryDistances, mid } from '../core/geometry/geometry'
import { FABRICS } from './Fixtures'
import { getDraft, setDraft, useDraft, gardenMeasure } from './Garden'
import { LinkImport, useSample, type LinkResult } from './LinkImport'
import { CatalogueItem } from './ui'
import { GARDEN_DEFAULTS, GARDEN_GROUPS, centroidOf, checkItem, coversAny, gardenDefault, movedItem, newGardenItem, pointIn, polylineLength, type GardenItem, type GardenType } from './garden'

const PAINTS = [
  { c: '#262626', label: 'Svart' }, { c: '#6d7174', label: 'Grå' }, { c: '#e9e7e1', label: 'Vit' },
  { c: '#7a2a20', label: 'Falu rödfärg' }, { c: '#7d8a83', label: 'Grågrön' }, { c: '#a88b62', label: 'Natur trä' },
]
const CAR_COLOURS = [
  { c: '#2f3439', label: 'Mörkgrå' }, { c: '#d8d9d6', label: 'Vit' }, { c: '#8a9196', label: 'Silver' },
  { c: '#5b2a2a', label: 'Vinröd' }, { c: '#25384d', label: 'Mörkblå' }, { c: '#111111', label: 'Svart' },
]
const PAINTED = new Set(['förråd-stort', 'förråd-litet', 'cykelställ', 'sophus-2', 'sophus-3', 'sophus-4', 'plank', 'staket'])
const FABRIC = new Set(['loungesoffa', 'solstolar', 'parasoll'])
const FURNITURE = new Set(['loungesoffa', 'matgrupp-ute', 'solstolar', 'parasoll', 'grill', 'planteringslåda', 'egen', 'buske'])

const round3 = (v: number) => Math.round(v * 1000) / 1000
const metres = (m: number) => `${m.toFixed(2).replace('.', ',')} m`

/** Somewhere free for a new item: near `want`, inside the plot and clear of the house and other items. */
export function freeSpot(b: Building, g: GardenItem, want: P2): P2 {
  // first clear of everything (a new deck not under the shed), then anywhere it may stand
  for (const clear of [true, false]) {
    for (let r = 0; r <= 14; r += 0.5) {
      const n = r === 0 ? 1 : Math.max(8, Math.round(r * 6))
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2
        const at: P2 = [round3(want[0] + Math.cos(a) * r), round3(want[1] + Math.sin(a) * r)]
        const m = movedItem(g, at)
        if (!checkItem(b, m, b.garden).bad && (!clear || !coversAny(m, b.garden))) return at
      }
    }
  }
  return want
}

/** The lawn south of the house, where a new item lands unless the view says otherwise. */
/** Free ground to start on: three metres out from the middle of the house's lower side, or the middle of the plot when that is outside it. */
const southLawn = (b: Building): P2 => {
  const p: P2 = [(b.bbox.minX + b.bbox.maxX) / 2, b.bbox.minY - 3]
  if (b.plot.length < 3 || pointIn(p, b.plot)) return p
  return [b.plot.reduce((t, q) => t + q[0], 0) / b.plot.length, b.plot.reduce((t, q) => t + q[1], 0) / b.plot.length]
}

/**
 * Adds a garden thing near `want` (the middle of the view, or where it was dropped), on free ground
 * inside the plot; one to draw (fence, hedge, surface) starts a drawing instead. Returns the new
 * item's id, or null when a drawing was started.
 */
export function placeGarden(b: Building, type: GardenType, want: P2 | null, extra: Partial<GardenItem> = {}): string | null {
  const d = GARDEN_DEFAULTS[type]
  if (d.shape !== 'box') { setDraft({ type, points: [], hover: null }); return null }
  const at = want && (b.plot.length < 3 || pointIn(want, b.plot)) && !pointIn(want, b.footprint) ? want : southLawn(b)
  const g0 = newGardenItem(type, at, extra)
  const g = movedItem(g0, freeSpot(b, g0, at))
  edit(s => { s.garden = [...(s.garden ?? []), g] })
  return g.id
}

/** Ends the drawing in progress: a fence or hedge needs two points, a surface three. */
export function finishDraft(): GardenItem | null {
  const d = getDraft()
  if (!d) return null
  const def = GARDEN_DEFAULTS[d.type]
  const need = def.shape === 'area' ? 3 : 2
  if (d.points.length < need) return null
  const g = newGardenItem(d.type, centroidOf(d.points), { points: d.points, size: def.shape === 'line' ? [round3(polylineLength(d.points)), def.size[1]] : [0, 0] })
  edit(s => { s.garden = [...(s.garden ?? []), g] })
  setDraft(null)
  return g
}

// ---------- Föreslå med AI ----------
interface Suggestion { type?: string; at?: P2; size?: [number, number]; rotation_deg?: number; points?: P2[]; height?: number; note?: string; style?: string; ivy?: boolean }

const isP2 = (p: unknown): p is P2 => Array.isArray(p) && p.length === 2 && p.every(x => typeof x === 'number' && Number.isFinite(x))

const WINDS = ['norr', 'nordost', 'öster', 'sydost', 'söder', 'sydväst', 'väster', 'nordväst']
/** The compass side a plan direction points to, given where north is. */
function wind(b: Building, d: P2) {
  const bearing = (Math.atan2(d[0], d[1]) * 180) / Math.PI - b.northDeg
  return WINDS[((Math.round(bearing / 45) % 8) + 8) % 8]
}

/** What Claude needs to know about the plot, as JSON with Swedish keys. Everything is read from the building. */
function plotContext(b: Building) {
  const centre: P2 = [(b.bbox.minX + b.bbox.maxX) / 2, (b.bbox.minY + b.bbox.maxY) / 2]
  const from = (p: P2): P2 => [p[0] - centre[0], p[1] - centre[1]]
  const dist = b.plot.length > 2 ? boundaryDistances(b.plot, b.footprint) : []
  const trees = (b.site?.trees ?? []).filter(t => pointIn(t.at, b.plot))
  const f = b.floors[b.entry] ?? b.floors[0]
  // the side of the house an opening is on: out of its wall
  const sideOf = (o: { at: P2 }) => wind(b, from(o.at))
  const outer = f.openings.filter(o => !o.optional && f.walls.find(w => w.id === o.wallId)?.kind === 'yttervägg')
  const door = outer.find(o => o.id === b.entrance?.id) ?? outer.find(o => o.kind === 'dörr' || o.kind === 'pardörr')
  const glass = outer.filter(o => o.kind === 'skjutdörr' || o.kind === 'glasparti')
  const n = (b.northDeg * Math.PI) / 180
  const south: P2 = [-Math.sin(n), -Math.cos(n)]
  // the nearest street, from the map
  let street: { d: number; p: P2 } | null = null
  for (const r of b.site?.roads ?? []) {
    if (!r.street) continue
    for (const p of [...(r.polygon ?? []), ...(r.edges ?? []).flat()]) {
      const d = Math.hypot(p[0] - centre[0], p[1] - centre[1])
      if (!street || d < street.d) street = { d, p }
    }
  }
  const streetSide = street ? wind(b, from((street as { p: P2 }).p)) : null
  const r1 = (v: number) => Math.round(v * 10) / 10
  return {
    koordinater: `Meter i tomtens eget system: x åt höger och y uppåt på kartan. Norr ligger ${r1(b.northDeg)}° medurs från +y${b.northAssumed ? ' (antaget)' : ''}. Söder är riktningen [${r1(south[0])}, ${r1(south[1])}].`,
    tomt: { hörn: b.plot, yta_m2: Math.round(area(b.plot)) },
    hus: {
      fotavtryck: b.footprint,
      avstånd_till_gräns: dist.map(d => ({ sida: wind(b, from(mid(d.edge[0], d.edge[1]))), meter: round3(d.d) })),
      entré: door ? { läge: door.at, sida: sideOf(door) } : 'okänd',
      glaspartier: glass.map(o => ({ läge: o.at, bredd: o.width, sida: sideOf(o), riktning: wallDir(f.walls.find(w => w.id === o.wallId)!) })),
      balkong: b.balcony ? { hörn: b.balcony.polygon, höjd_m: b.balcony.floorLevel, not: 'Utemöbler kan stå här (onBalcony: true)' } : null,
    },
    prickmark: b.noBuild ? { hörn: b.noBuild, regel: 'Får inte bebyggas: inga förråd, cykelställ eller soptak här. Mark, uppfart, växter, staket och möbler går bra.' } : null,
    sol: 'Söder är soligast: sydsidan av huset och tomten söder om huset. Kvällssol kommer från väster och sydväst.',
    gata: streetSide ? `Gatan ligger ${streetSide} om huset. Insynsskydd mot gatan behövs för en privat uteplats.` : 'Kartan visar ingen gata.',
    uppfart: b.garden.filter(g => g.type === 'uppfart').map(g => ({ hörn: g.points })).at(0) ?? 'Saknas i kartan. Den går troligen från gatan in mot entrén.',
    befintliga_träd_på_tomten: trees.map(t => ({ läge: t.at, typ: t.bush ? 'buske' : t.conifer ? 'barrträd' : 'lövträd', krona_m: t.crown })),
    redan_utplacerat: b.garden.map(g => ({ type: g.type, namn: g.name, at: g.at, size: g.size, rotation_deg: g.rotation_deg, points: g.points })),
    katalog: Object.entries(GARDEN_DEFAULTS).filter(([t]) => t !== 'egen').map(([t, d]) => ({ type: t, namn: d.label, form: d.shape === 'box' ? 'låda (at + size + rotation_deg)' : d.shape === 'line' ? 'linje (points)' : 'yta (points, minst 3 hörn)', size: d.shape === 'box' ? d.size : undefined, höjd: d.height, byggnad: !!d.building })),
  }
}

async function askClaude(sample: NonNullable<ReturnType<typeof useSample>>, b: Building, wish: string) {
  const prompt = [
    'Du hjälper en husägare att planera trädgården på sin tomt. Placera saker ur katalogen så att önskemålet uppfylls.',
    `Önskemål: "${wish}"`,
    `Tomten och huset (JSON):\n${JSON.stringify(plotContext(b))}`,
    'Regler: allt ska ligga helt inne på tomten, inget får stå i huset, byggnader (förråd, cykelställ, soptak) får inte stå på prickmarken, och saker får inte överlappa varandra (möbler får stå på trädäck och plattor). Lämna minst 1 m fritt framför dörrar och glaspartier. En bil är 4,7 × 1,85 m.',
    'rotation_deg: 0 betyder att framsidan (dörren, sittsidan) vetter mot −y, 90 mot +x, 180 mot +y, −90 mot −x. size är [bredd längs framsidan, djup].',
    'Svara bara med JSON: {"items": [{"type": "en typ ur katalogen", "at": [x, y], "size": [bredd, djup], "rotation_deg": 0, "points": [[x, y], ...] (bara för staket, häck, uppfart, grus, gräsyta), "style": "spjäl|plank|nät (staket och plank)", "ivy": true/false, "note": "varför här, kort"}], "explanation": "kort förklaring på svenska, 2–4 meningar"}',
  ].join('\n\n')
  return (await sample.json(prompt, { modelTier: 'default' })) as { items?: Suggestion[]; explanation?: string }
}

/** Claude's items as garden items, each checked; the ones that may not stand where proposed are left out with the reason. */
function validate(b: Building, raw: Suggestion[]): { ok: GardenItem[]; rejected: string[] } {
  const ok: GardenItem[] = []
  const rejected: string[] = []
  const today = new Date().toISOString().slice(0, 10)
  for (const r of raw.slice(0, 40)) {
    const type = r.type as GardenType
    const d = GARDEN_DEFAULTS[type]
    if (!d || type === 'egen') { rejected.push(`${r.type ?? 'okänd sak'}: finns inte i katalogen`); continue }
    let g: GardenItem
    if (d.shape === 'box') {
      if (!isP2(r.at)) { rejected.push(`${d.label}: saknar läge`); continue }
      const size: [number, number] = isP2(r.size) ? [Math.min(12, Math.max(0.2, r.size[0])), Math.min(12, Math.max(0.05, r.size[1]))] : [...d.size]
      g = newGardenItem(type, r.at, { size, rotation_deg: Math.round(Number(r.rotation_deg) || 0), by: 'förslag', note: r.note, added: today })
    } else {
      const pts = (r.points ?? []).filter(isP2).map(p => [round3(p[0]), round3(p[1])] as P2)
      if (pts.length < (d.shape === 'area' ? 3 : 2)) { rejected.push(`${d.label}: för få punkter`); continue }
      g = newGardenItem(type, centroidOf(pts), { points: pts, size: d.shape === 'line' ? [round3(polylineLength(pts)), d.size[1]] : [0, 0], by: 'förslag', note: r.note, added: today })
    }
    if (d.heightRange && typeof r.height === 'number') g.height = Math.min(d.heightRange[1], Math.max(d.heightRange[0], r.height))
    if (d.styles && r.style && d.styles.some(s => s.v === r.style)) g.style = r.style
    if (d.ivy && r.ivy) g.ivy = true
    const c = checkItem(b, g, [...b.garden, ...ok])
    if (c.bad) { rejected.push(`${g.name}: ${c.reasons.join(', ')}`); continue }
    ok.push(g)
  }
  return { ok, rejected }
}

function Suggest({ b }: { b: Building }) {
  const sample = useSample()
  const [wish, setWish] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ explanation: string; placed: string[]; rejected: string[]; variant: string } | null>(null)
  const [err, setErr] = useState('')
  if (!sample) return null
  const go = async () => {
    const w = wish.trim()
    if (!w) return
    setBusy(true); setErr(''); setResult(null)
    try {
      const r = await askClaude(sample, b, w)
      const { ok, rejected } = validate(b, Array.isArray(r.items) ? r.items : [])
      if (!ok.length) { setErr(`Claude föreslog inget som får plats.${rejected.length ? ` ${rejected.join('. ')}.` : ''}`); return }
      // a new variant on top of what is shown, so the drawing and their own variants stay as they are
      const from: VariantState = structuredClone(activeVariant()?.state ?? emptyState())
      from.garden = [...(from.garden ?? []), ...ok]
      const name = `Förslag: ${w.length > 34 ? `${w.slice(0, 32).trim()}…` : w}`
      createVariant(name, from)
      setResult({ explanation: (r.explanation ?? '').trim(), placed: ok.map(g => g.name), rejected, variant: name })
    } catch (e) {
      setErr(`Det gick inte att få ett förslag: ${(e as Error).message}`)
    } finally { setBusy(false) }
  }
  return (
    <section>
      <h3>Föreslå med AI</h3>
      <p className="muted hint">Skriv vad du vill ha, så placerar Claude det på tomten i en ny idé. Dina andra idéer ändras inte.</p>
      <textarea id="ai-wish" rows={3} value={wish} onChange={e => setWish(e.target.value)} placeholder="Jag vill ha trädäck i söderläge, ett förråd vid uppfarten och sopor under tak nära gatan" />
      <button className="primary" disabled={busy || !wish.trim()} onClick={go}>{busy ? 'Claude tänker…' : 'Föreslå'}</button>
      {err && <p className="warn">{err}</p>}
      {result && (
        <div className="suggestion">
          <p><strong>{result.variant}</strong> är skapad och visas nu.</p>
          {result.explanation && <p>{result.explanation}</p>}
          <p className="muted">Placerat: {result.placed.join(', ')}.</p>
          {result.rejected.length > 0 && <p className="muted">Inte med (fick inte plats eller bröt mot en regel): {result.rejected.join('. ')}.</p>}
        </div>
      )}
    </section>
  )
}

// ---------- the panel ----------
function Swatches({ label, options, value, onPick }: { label: string; options: { c: string; label: string }[]; value?: string; onPick: (c: string) => void }) {
  return (
    <div className="field">
      <span>{label}</span>
      <span className="swatches">{options.map(p => <button key={p.c} className={`swatch${value === p.c ? ' on' : ''}`} style={{ background: p.c }} title={p.label} aria-label={`${label}: ${p.label}`} onClick={() => onPick(p.c)} />)}</span>
    </div>
  )
}

function MmField({ label, value, onCommit, unit = 'mm' }: { label: string; value: number; onCommit: (v: number) => void; unit?: 'mm' | '°' }) {
  const shown = unit === 'mm' ? Math.round(value * 1000) : Math.round(value)
  const [t, setT] = useState(String(shown))
  const [last, setLast] = useState(shown)
  if (last !== shown) { setLast(shown); setT(String(shown)) }
  const commit = () => { const n = Number(t.replace(',', '.')); if (Number.isFinite(n) && n !== shown) onCommit(unit === 'mm' ? n / 1000 : n); else setT(String(shown)) }
  return (
    <label className="field">
      <span>{label}</span>
      <span className="inp"><input id={`g-${label}`} inputMode="decimal" value={t} onChange={e => setT(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit() }} /><em>{unit}</em></span>
    </label>
  )
}

function ItemEditor({ b, g, run, setSel }: { b: Building; g: GardenItem; run: (fn: (s: VariantState) => void) => void; setSel: (id: string | null) => void }) {
  const d = gardenDefault(g.type)
  const set = (p: Partial<GardenItem>) => run(s => { s.garden = (s.garden ?? []).map(x => (x.id === g.id ? { ...x, ...p } : x)) })
  const check = checkItem(b, g, b.garden)
  const turn = (deg: number) => set({ rotation_deg: Math.round((((Number(g.rotation_deg) || 0) + deg + 540) % 360) - 180) })
  const redraw = () => { run(s => { s.garden = (s.garden ?? []).filter(x => x.id !== g.id) }); setSel(null); setDraft({ type: g.type as GardenType, points: [], hover: null }) }
  const copy = () => {
    const c = movedItem({ ...g, id: newGardenItem(g.type as GardenType, g.at).id, by: 'hand' }, [g.at[0] + 0.6, g.at[1] - 0.6])
    run(s => { s.garden = [...(s.garden ?? []), c] })
    setSel(c.id)
  }
  return (
    <section className="gardenitem">
      <h3>{g.name} <span className="muted">{gardenMeasure(g)}{g.onBalcony ? ', på balkongen' : ''}</span></h3>
      {check.bad ? <p className="warn">Får inte stå här: {check.reasons.join(', ')}.</p> : <p className="ok">Står fritt på tomten.</p>}
      {d.hint && <p className="muted hint">{d.hint}</p>}
      {d.shape === 'box' && (
        <div className="row big"><span>Vrid</span>{[-90, -15, 15, 90].map(x => <button key={x} onClick={() => turn(x)}>{x > 0 ? '+' : ''}{x}°</button>)}</div>
      )}
      {PAINTED.has(g.type) && <Swatches label="Färg" options={PAINTS} value={g.color ?? '#262626'} onPick={c => set({ color: c })} />}
      {FABRIC.has(g.type) && <Swatches label="Tyg" options={FABRICS.map(f => ({ c: f.c, label: f.label }))} value={g.color} onPick={c => set({ color: c })} />}
      {g.type === 'bil' && <Swatches label="Färg" options={CAR_COLOURS} value={g.color} onPick={c => set({ color: c })} />}
      {d.styles && (
        <div className="field"><span>Typ</span>
          <span className="seg small">{d.styles.map(st => <button key={st.v} className={(g.style ?? d.styles![0].v) === st.v ? 'on' : ''} onClick={() => set({ style: st.v })}>{st.label}</button>)}</span>
        </div>
      )}
      {d.ivy && <label className="check"><input id="g-ivy" type="checkbox" checked={!!g.ivy} onChange={e => set({ ivy: e.target.checked })} /> Murgröna som täcker helt</label>}
      {FURNITURE.has(g.type) && b.balcony && (
        <label className="check">
          <input id="g-balcony" type="checkbox" checked={!!g.onBalcony} onChange={e => {
            const on = e.target.checked
            const bal = b.balcony!.polygon
            run(s => { s.garden = (s.garden ?? []).map(x => (x.id === g.id ? { ...movedItem(x, on ? centroidOf(bal) : freeSpot(b, { ...x, onBalcony: false }, [b.bbox.minX - 1.2, centroidOf(bal)[1]])), onBalcony: on } : x)) })
          }} /> Står på balkongen
        </label>
      )}
      {d.shape === 'box' && (
        <details className="more-fields" open={g.type === 'trädäck' || g.type === 'plattor' || g.type === 'egen'}>
          <summary>Mått</summary>
          <div className="pair">
            <MmField label="Bredd" value={g.size[0]} onCommit={v => set({ size: [Math.max(0.1, v), g.size[1]] })} />
            <MmField label="Djup" value={g.size[1]} onCommit={v => set({ size: [g.size[0], Math.max(0.05, v)] })} />
          </div>
          <MmField label="Höjd" value={g.height} onCommit={v => set({ height: d.heightRange ? Math.min(d.heightRange[1], Math.max(d.heightRange[0], v)) : Math.max(0.01, v) })} />
          {d.heightRange && <p className="muted hint">Höjd {metres(d.heightRange[0])} till {metres(d.heightRange[1])}.</p>}
        </details>
      )}
      {d.shape === 'line' && <MmField label="Höjd" value={g.height} onCommit={v => set({ height: d.heightRange ? Math.min(d.heightRange[1], Math.max(d.heightRange[0], v)) : v })} />}
      {g.link && <p><a href={g.link} target="_blank" rel="noreferrer">Produktsidan</a></p>}
      {g.note && <p className="muted">{g.note}</p>}
      <div className="row big">
        {d.shape !== 'box' ? <button onClick={redraw}>Rita om</button> : <button onClick={copy} title="Ctrl+D">Duplicera</button>}
        <button className="danger" onClick={() => { run(s => { s.garden = (s.garden ?? []).filter(x => x.id !== g.id) }); setSel(null) }}>Ta bort</button>
      </div>
      <p className="muted hint">{d.shape === 'box' ? 'Dra i bilden för att flytta. R och Q vrider 15°, med Shift 90°. Håll Shift för att slippa fästet mot gräns och hus.' : 'Dra i bilden för att flytta hela. Rita om för att ändra formen.'}</p>
    </section>
  )
}

export function GardenPanel({ b, selId, setSel, centre, pointAt }: { b: Building; selId: string | null; setSel: (id: string | null) => void; centre: () => P2 | null; pointAt: (x: number, y: number) => P2 | null }) {
  useVariants()
  const [msg, setMsg] = useState('')
  const draft = useDraft()
  const run = (fn: (s: VariantState) => void) => { const name = edit(fn); setMsg(`Ändrat i idén ${name}.`) }
  const sel = selId ? b.garden.find(g => g.id === selId) ?? null : null
  const hasDrive = b.garden.some(g => g.type === 'uppfart')
  // the balcony's size from its own outline, "2,0 × 4,8 m"
  const balconySize = useMemo(() => {
    const pts = b.balcony?.polygon
    if (!pts || pts.length < 3) return ''
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1])
    const m = (v: number) => v.toLocaleString('sv-SE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
    const [w, d] = [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)].sort((x, y) => x - y)
    return `${m(w)} × ${m(d)} m`
  }, [b.balcony])

  // on a phone the panel lies under the view: bring the view up to draw in or to see what was added
  const showView = () => { if (window.matchMedia?.('(max-width: 900px)').matches) document.querySelector('.viewer .canvas')?.scrollIntoView({ behavior: 'smooth', block: 'center' }) }
  const add = (type: GardenType, extra: Partial<GardenItem> = {}, at?: P2 | null) => {
    showView()
    const id = placeGarden(b, type, at ?? centre(), extra)
    setSel(id)
    const v = activeVariant()
    if (id && v) setMsg(`Ändrat i idén ${v.name}.`)
  }
  const fromLink = (r: LinkResult) => add(r.type as GardenType, { name: r.name, size: r.size, height: r.height, ...(r.color ? { color: r.color } : {}), ...(r.link ? { link: r.link } : {}), note: r.note, by: 'länk' })
  const linkTypes = useMemo(() => Object.entries(GARDEN_DEFAULTS).filter(([, d]) => d.shape === 'box').map(([v, d]) => ({ v, label: d.label, size: d.size, height: d.height })), [])

  return (
    <div className="editpanel garden">
      {draft ? (
        <section className="drawing">
          <h3>Rita {GARDEN_DEFAULTS[draft.type].label.replace(/ \(rita\)$/, '').toLowerCase()}</h3>
          <p className="hint">{GARDEN_DEFAULTS[draft.type].shape === 'area' ? 'Tryck i bilden hörn för hörn runt ytan.' : 'Tryck i bilden punkt för punkt längs linjen.'} Punkterna fäster mot tomtgränsen. Tryck Klar när du är färdig.</p>
          <p className="muted">{draft.points.length} punkter{draft.points.length > 1 ? `, ${metres(polylineLength(draft.points))}` : ''}</p>
          <div className="row big">
            <button className="primary" disabled={draft.points.length < (GARDEN_DEFAULTS[draft.type].shape === 'area' ? 3 : 2)} onClick={() => { const g = finishDraft(); if (g) setSel(g.id) }}>Klar</button>
            <button disabled={!draft.points.length} onClick={() => setDraft({ ...draft, points: draft.points.slice(0, -1) })}>Ångra punkt</button>
            <button onClick={() => setDraft(null)}>Avbryt</button>
          </div>
        </section>
      ) : sel ? <ItemEditor key={sel.id} b={b} g={sel} run={run} setSel={setSel} /> : (
        <p className="hint big">Tryck på något i listan för att lägga till det, eller dra in det i bilden. Tryck på något på tomten för att flytta det. Röd kant betyder att det inte får stå där.</p>
      )}

      <section>
        <h3>Lägg till</h3>
        {GARDEN_GROUPS.map(gr => (
          <div key={gr} className="cat">
            <h4>{gr}</h4>
            <div className="palette grid2">
              {(Object.entries(GARDEN_DEFAULTS) as [GardenType, (typeof GARDEN_DEFAULTS)[GardenType]][]).filter(([t, d]) => d.group === gr && t !== 'egen').map(([t, d]) => (
                <CatalogueItem key={t} type={t} label={d.label.replace(/ \(rita\)$/, '')} size={d.size} shape={d.shape} mime="application/x-nya-tradgard" active={draft?.type === t}
                  onAdd={() => add(t)} onDropAt={d.shape === 'box' ? (type, x, y) => add(type as GardenType, {}, pointAt(x, y)) : undefined}
                  title={d.shape === 'box' ? 'Tryck för att lägga till på tomten, eller dra in i bilden' : 'Tryck och rita sedan i bilden, punkt för punkt'} />
              ))}
            </div>
          </div>
        ))}
        {/* in a village the street is the way in; a plot of its own may have a drive that the map lacks */}
        {!hasDrive && !b.site?.village && <p className="muted hint">Uppfarten finns inte i kartan. Rita in den med Uppfart där den ligger, så kan bilarna prövas på den.</p>}
        {balconySize && <p className="muted hint">Uppe finns balkongen ({balconySize}). Där kan utemöbler stå.</p>}
      </section>

      <Suggest b={b} />

      <section>
        <h3>Lägg till från länk</h3>
        <LinkImport what="utemöbel eller trädgårdssak" types={linkTypes} onCreate={fromLink} />
      </section>

      <section>
        <h3>På tomten</h3>
        {b.garden.length === 0 ? <p className="muted">Inget utplacerat än.</p> : (
          <ul className="roomlist">
            {b.garden.map(g => {
              const bad = checkItem(b, g, b.garden).bad
              return (
                <li key={g.id} className={selId === g.id ? 'on' : ''}>
                  <button className="name" onClick={() => setSel(g.id)}>{g.name}</button>
                  {bad && <span className="tagx bad">fel plats</span>}
                  {g.by === 'förslag' && <span className="tagx">förslag</span>}
                  <button className="del" aria-label={`Ta bort ${g.name}`} title="Ta bort" onClick={() => { run(s => { s.garden = (s.garden ?? []).filter(x => x.id !== g.id) }); if (selId === g.id) setSel(null) }}>×</button>
                </li>
              )
            })}
          </ul>
        )}
      </section>
      {msg && <p className="muted">{msg}</p>}
    </div>
  )
}
