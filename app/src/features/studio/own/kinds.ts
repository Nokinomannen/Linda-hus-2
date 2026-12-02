// From a custom piece (core/import: a kind, three measures in cm, a colour) to what the studio
// places: the catalogue row that draws it and the fields of the item. A sofa, an armchair and a bed
// draw with the catalogue's own models at her measures; a table, a shelf, a cabinet and anything
// else draw with the four plain pieces of catalog/builders/egen.ts, which take any measure and any
// colour. Pure data and small functions: no React.
import { clampCm, KIND_DEFAULTS, type Dim, type PieceKind, type ProductReading } from '../../../core/import'
import type { FixtureItem } from '../../../engine/building'

/** The catalogue row a kind is drawn as. A bed up to 105 cm wide is a single bed. */
export function rowOf(kind: PieceKind, widthCm = 0): string {
  switch (kind) {
    case 'soffa': return 'soffa-3'
    case 'fatolj': return 'fatolj'
    case 'sang': return widthCm > 0 && widthCm <= 105 ? 'enkelsang-90' : 'sang-160'
    case 'bord': return 'egen-bord'
    case 'hylla': return 'egen-hylla'
    case 'skap': return 'egen-skap'
    case 'annat': return 'egen-mobel'
  }
}

/** The kinds in the order "Egna mått" offers them, with the word on each button. */
export const KIND_CHOICES: { kind: PieceKind; label: string }[] = [
  { kind: 'soffa', label: 'Soffa' }, { kind: 'fatolj', label: 'Fåtölj' }, { kind: 'bord', label: 'Bord' }, { kind: 'sang', label: 'Säng' },
  { kind: 'hylla', label: 'Hylla' }, { kind: 'skap', label: 'Skåp' }, { kind: 'annat', label: 'Annat' },
]

export interface NamedColour { name: string; c: string }

/** Fabrics, for what is upholstered or made up. */
const FABRIC: NamedColour[] = [
  { name: 'Ljusgrå', c: '#b3ab9e' }, { name: 'Sand', c: '#d6cbb8' }, { name: 'Grågrön', c: '#7f8b84' }, { name: 'Blågrå', c: '#5f6973' },
  { name: 'Mörkblå', c: '#3e4a5a' }, { name: 'Terrakotta', c: '#a8644a' }, { name: 'Senap', c: '#c4a24c' }, { name: 'Gammelrosa', c: '#c9a3a0' }, { name: 'Grafit', c: '#4a4d50' },
]
/** Paint and wood tones, for tables, shelves and cabinets. */
const SOLID: NamedColour[] = [
  { name: 'Vit', c: '#ece8df' }, { name: 'Sand', c: '#d9cfbf' }, { name: 'Ek', c: '#c9a27a' }, { name: 'Brunt trä', c: '#b08a5e' }, { name: 'Valnöt', c: '#6e4c34' },
  { name: 'Grågrön', c: '#7f8b84' }, { name: 'Mörkblå', c: '#3e4a5a' }, { name: 'Terrakotta', c: '#b8693f' }, { name: 'Svart', c: '#1f1f1f' },
]

/** The colours a kind is offered in, each by name. */
export const coloursFor = (kind: PieceKind): NamedColour[] => (kind === 'soffa' || kind === 'fatolj' || kind === 'sang' ? FABRIC : SOLID)

/** A custom piece as she has confirmed it. Measures in whole centimetres. */
export interface OwnPiece {
  kind: PieceKind
  name: string
  width: number
  depth: number
  height: number
  /** '#rrggbb' */
  colour: string
  material?: string
  /** 'ai': read by Claude. 'egen': her own measures. */
  origin: 'ai' | 'egen'
  /** true while the measures are a reading she has not corrected */
  guess: boolean
  /** what it was read from */
  source: 'bild' | 'lank' | 'matt'
  link?: string
}

/** A reading, with her corrections, as the piece to place. A corrected measure makes it hers, not a guess. */
export function pieceFrom(r: ProductReading, o: { origin: 'ai' | 'egen'; source: OwnPiece['source']; corrected: boolean; link?: string }): OwnPiece {
  return {
    kind: r.kind, name: r.name.trim() || KIND_DEFAULTS[r.kind].label,
    width: clampCm(r.width), depth: clampCm(r.depth), height: clampCm(r.height), colour: r.colour,
    ...(r.material ? { material: r.material } : {}),
    origin: o.origin, guess: o.origin === 'ai' && !o.corrected, source: o.source,
    ...(o.link ? { link: o.link } : {}),
  }
}

/** The catalogue row and the item's own fields for a custom piece: its name, measures in metres, colour and where it came from. */
export function itemOf(p: OwnPiece): { catalogId: string; fields: Partial<FixtureItem> } {
  return {
    catalogId: rowOf(p.kind, p.width),
    fields: {
      name: p.name,
      size: [p.width / 100, p.depth / 100],
      height: p.height / 100,
      elevation: 0,
      color: p.colour,
      placedBy: p.origin === 'ai' ? 'ai' : 'user',
      ...(p.link ? { link: p.link } : {}),
      note: p.origin === 'ai' ? (p.source === 'bild' ? 'Avläst från en bild' : 'Avläst från en länk') : 'Egna mått',
      params: { origin: p.origin, guess: p.guess, source: p.source, kind: p.kind, ...(p.material ? { material: p.material } : {}) },
    },
  }
}

/** The kind of a placed piece, when it is a custom one ("Ändra måtten" then knows how to draw it). */
export function kindOfItem(it: Pick<FixtureItem, 'params' | 'catalogId' | 'type'>): PieceKind {
  const k = it.params?.kind
  if (typeof k === 'string' && k in KIND_DEFAULTS) return k as PieceKind
  const id = it.catalogId ?? it.type
  if (/soffa/.test(id)) return 'soffa'
  if (/fatolj|fåtölj/.test(id)) return 'fatolj'
  if (/sang|säng|badd/.test(id)) return 'sang'
  if (/bord/.test(id)) return 'bord'
  if (/hylla/.test(id)) return 'hylla'
  if (/skap|skåp|garderob|byra|byrå|sideboard|bank|bänk/.test(id)) return 'skap'
  return 'annat'
}

export const DIM_LABEL: Record<Dim, string> = { width: 'Bredd', depth: 'Djup', height: 'Höjd' }
