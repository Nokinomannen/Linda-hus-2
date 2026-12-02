// "Lägg till från länk": a piece of furniture or a garden item from a product page. Claude cannot
// open the link (the published page has no network access), so it reads the size and colour from
// what is pasted with it: the product text and, where the viewer allows images, a screenshot.
// Outside the published artifact there is no Claude, and the sizes are typed in by hand.
import { useEffect, useState } from 'react'
import { capability, type Sample } from '../shared'

/** The sample capability: undefined while asking, null where there is none (local dev, a saved copy). */
export function useSample() {
  const [s, setS] = useState<Sample | null | undefined>(undefined)
  useEffect(() => {
    let alive = true
    // the capability is itself a function, so it is stored through an updater, not called as one
    capability<Sample>('sample').then(x => { if (alive) setS(() => x) }).catch(() => { if (alive) setS(null) })
    return () => { alive = false }
  }, [])
  return s
}

export interface LinkResult { type: string; name: string; size: [number, number]; height: number; color?: string; link: string; note?: string }

interface Read { name?: string; width_mm?: number; depth_mm?: number; height_mm?: number; colour?: string; colour_hex?: string; type?: string; note?: string }

const num = (t: string) => { const n = Number(t.replace(',', '.').replace(/\s/g, '')); return Number.isFinite(n) && n > 0 ? n : null }

/**
 * Link, optional product text and screenshot, then name, type and size in mm (filled in by Claude
 * or by hand) and a button that adds the item. `types` is the catalogue to pick the closest type from.
 */
export function LinkImport({ types, onCreate, what }: { types: { v: string; label: string; size: [number, number]; height: number }[]; onCreate: (r: LinkResult) => void; what: string }) {
  const sample = useSample()
  const [url, setUrl] = useState('')
  const [text, setText] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [imageInfo, setImageInfo] = useState<{ maxCount: number; maxBytes: number; mediaTypes: string[] } | null>(null)
  const [name, setName] = useState('')
  const [type, setType] = useState(types[0]?.v ?? '')
  const [w, setW] = useState(''), [d, setD] = useState(''), [h, setH] = useState('')
  const [color, setColor] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  useEffect(() => { if (sample) sample.limits().then(l => setImageInfo(l.images ?? null)).catch(() => setImageInfo(null)) }, [sample])
  // the catalogue's size for a type, until something else is known
  const pickType = (t: string) => {
    setType(t)
    const c = types.find(x => x.v === t)
    if (c && !w && !d && !h) { setW(String(Math.round(c.size[0] * 1000))); setD(String(Math.round(c.size[1] * 1000))); setH(String(Math.round(c.height * 1000))) }
  }

  const ask = async () => {
    if (!sample) return
    if (!text.trim() && !file) { setMsg('Klistra in produkttexten eller lägg till en skärmbild, så har Claude något att läsa.'); return }
    setBusy(true); setMsg('')
    const prompt = [
      `Läs av en produkt (${what}) för en 3D-modell av ett hus. Du kan inte öppna länken; använd bara texten och bilden nedan.`,
      `Länk (bara som referens): ${url || 'ingen'}`,
      `Produkttext från sidan:\n${text.trim() || '(ingen text, se bilden)'}`,
      `Välj den typ som passar bäst bland: ${types.map(t => `${t.v} (${t.label})`).join(', ')}.`,
      'Bredd är det längsta måttet framifrån, djup är framifrån och bakåt, höjd är totalhöjden. Om ett mått saknas: lämna det tomt hellre än att gissa.',
      'Svara bara med JSON: {"name": "produktens namn på svenska", "width_mm": 0, "depth_mm": 0, "height_mm": 0, "colour": "färgens namn", "colour_hex": "#rrggbb", "type": "en av typerna", "note": "kort, t.ex. vilket mått som var osäkert"}',
    ].join('\n\n')
    try {
      const images = file && imageInfo && imageInfo.mediaTypes.includes(file.type) && file.size <= imageInfo.maxBytes ? [file] : undefined
      if (file && !images) setMsg('Bilden kunde inte skickas (fel format eller för stor). Claude läser bara texten.')
      const r = (await sample.json(prompt, images ? { images } : undefined)) as Read
      if (r.name) setName(r.name)
      if (r.type && types.some(t => t.v === r.type)) setType(r.type)
      if (r.width_mm) setW(String(Math.round(r.width_mm)))
      if (r.depth_mm) setD(String(Math.round(r.depth_mm)))
      if (r.height_mm) setH(String(Math.round(r.height_mm)))
      if (r.colour_hex && /^#[0-9a-f]{6}$/i.test(r.colour_hex)) setColor(r.colour_hex)
      setMsg(`Claude läste av: ${[r.name, r.colour, r.note].filter(Boolean).join('. ')}. Kontrollera måtten och tryck Lägg till.`)
    } catch (e) {
      setMsg(`Det gick inte att läsa av: ${(e as Error).message}`)
    } finally { setBusy(false) }
  }

  const create = () => {
    const W = num(w), D = num(d), H = num(h)
    if (!W || !D || !H) { setMsg('Fyll i bredd, djup och höjd i millimeter.'); return }
    const c = types.find(x => x.v === type)
    onCreate({ type, name: name.trim() || c?.label || 'Produkt', size: [W / 1000, D / 1000], height: H / 1000, color, link: url.trim(), note: url.trim() ? `Från länk: ${url.trim()}` : 'Mått inskrivna för hand' })
    setMsg('Tillagd. Dra den dit du vill ha den.')
    setName(''); setW(''); setD(''); setH(''); setColor(undefined); setText(''); setFile(null); setUrl('')
  }

  return (
    <div className="linkimport">
      <label className="field"><span>Länk</span><input id="link-url" type="url" inputMode="url" placeholder="https://…" value={url} onChange={e => setUrl(e.target.value)} /></label>
      {sample && (
        <>
          <p className="muted hint">Claude kan inte öppna länken själv. Klistra in produkttexten med måtten{imageInfo ? ', eller lägg till en skärmbild,' : ''} och tryck Läs av.</p>
          <textarea id="link-text" rows={3} placeholder="Klistra in text från produktsidan (namn, mått, färg)" value={text} onChange={e => setText(e.target.value)} />
          {imageInfo && <label className="filebtn">{file ? `Bild: ${file.name}` : 'Lägg till skärmbild'}<input type="file" accept={imageInfo.mediaTypes.join(',')} onChange={e => setFile(e.target.files?.[0] ?? null)} /></label>}
          <button className="primary" disabled={busy} onClick={ask}>{busy ? 'Läser av…' : 'Läs av med Claude'}</button>
        </>
      )}
      <label className="field"><span>Namn</span><input id="link-name" value={name} placeholder="t.ex. Loungesoffa Kungsö" onChange={e => setName(e.target.value)} /></label>
      <label className="field"><span>Typ</span>
        <select id="link-type" value={type} onChange={e => pickType(e.target.value)}>{types.map(t => <option key={t.v} value={t.v}>{t.label}</option>)}</select>
      </label>
      <div className="pair three">
        <label className="field"><span>Bredd</span><span className="inp"><input id="link-w" inputMode="numeric" value={w} onChange={e => setW(e.target.value)} /><em>mm</em></span></label>
        <label className="field"><span>Djup</span><span className="inp"><input id="link-d" inputMode="numeric" value={d} onChange={e => setD(e.target.value)} /><em>mm</em></span></label>
        <label className="field"><span>Höjd</span><span className="inp"><input id="link-h" inputMode="numeric" value={h} onChange={e => setH(e.target.value)} /><em>mm</em></span></label>
      </div>
      {color && <p className="muted">Färg: <span className="swatch inline" style={{ background: color }} /> {color}</p>}
      <button className="primary" onClick={create}>Lägg till</button>
      {msg && <p className="muted">{msg}</p>}
    </div>
  )
}
