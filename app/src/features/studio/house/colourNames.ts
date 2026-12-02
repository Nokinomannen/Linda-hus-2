// The colours and floors the house build paints with, each with the name she reads under its
// swatch (spec 2.6). The wall colours map onto the house's own palette (engine/palettes, the
// Umbrian one); the names that palette lacks (Olivgrön, Himmelsblå, Lavendel) are added here, and
// Grafit comes from the Nordic palette. "Fler färger" is every other named wall colour, never a
// colour code. A floor is a surface in a tone. The outside's rows are the palette's own, named.
// Pure data and small helpers, no React.
import { FLOOR_SWATCH, palettesFor, WALL_PAINTS, type Swatch } from '../../../engine/palettes'
import type { Surface } from '../../../engine/textures'

/** A colour by its name, as a swatch shows it. */
export interface Named { name: string; c: string }

const south = palettesFor('south')
const fromPalette = (label: string, list: Swatch[] = south.walls) => list.find(s => s.label === label)?.c

/** The nine wall colours of the paint dock, in this order. */
export const WALL_COLOURS: Named[] = [
  { name: 'Kalkvit', c: fromPalette('Kalkputs') ?? '#efe8da' },
  { name: 'Travertin', c: fromPalette('Travertin') ?? '#d8c6a5' },
  { name: 'Ockra', c: fromPalette('Ockra') ?? '#d6ad6a' },
  { name: 'Terrakotta', c: fromPalette('Terrakotta') ?? '#c9876a' },
  { name: 'Salvia', c: fromPalette('Salvia') ?? '#b9c2b0' },
  { name: 'Olivgrön', c: '#9a9a6e' },
  { name: 'Himmelsblå', c: '#aac3d3' },
  { name: 'Lavendel', c: '#bdb3cf' },
  { name: 'Grafit', c: fromPalette('Grafit', WALL_PAINTS) ?? '#5d6163' },
]

/** "Fler färger": every other named wall colour of the palettes, each once (by name and by colour). */
export const MORE_WALL_COLOURS: Named[] = (() => {
  const names = new Set(WALL_COLOURS.map(x => x.name)), codes = new Set(WALL_COLOURS.map(x => x.c.toLowerCase()))
  const out: Named[] = []
  for (const s of [...south.walls, ...WALL_PAINTS]) {
    if (names.has(s.label) || codes.has(s.c.toLowerCase())) continue
    names.add(s.label); codes.add(s.c.toLowerCase())
    out.push({ name: s.label, c: s.c })
  }
  return out
})()

/** A floor she can choose: a surface, and the tone it is drawn in. */
export interface FloorChoice { name: string; surface: Surface; tone: string }
const tone = (s: Surface) => FLOOR_SWATCH[s] ?? '#d9d4ca'

/** The floors of the paint dock: the six the spec names first, then the rest of the palette's surfaces, always named. */
export const FLOOR_COLOURS: FloorChoice[] = [
  { name: 'Terrakottaplattor', surface: 'tile-floor', tone: '#b0663f' },
  { name: 'Kalksten', surface: 'stone-floor', tone: tone('stone-floor') },
  { name: 'Ek', surface: 'parquet-oak', tone: tone('parquet-oak') },
  { name: 'Terrazzo', surface: 'terrazzo', tone: tone('terrazzo') },
  { name: 'Cementplattor', surface: 'cement-tile', tone: tone('cement-tile') },
  { name: 'Ljust trägolv', surface: 'parquet-oak', tone: '#dcc39b' },
]
export const MORE_FLOORS: FloorChoice[] = [
  { name: 'Rutigt golv', surface: 'tile-checker', tone: tone('tile-checker') },
  { name: 'Marmorbitar', surface: 'palladiana', tone: tone('palladiana') },
  { name: 'Grått klinker', surface: 'tile-floor', tone: tone('tile-floor') },
  { name: 'Slipad betong', surface: 'concrete', tone: tone('concrete') },
]

/** The floor choice a floor's surface and tone are, if it is one of them. */
export function floorChoiceOf(surface: string | undefined, colour: string | undefined): FloorChoice | null {
  if (!surface) return null
  const all = [...FLOOR_COLOURS, ...MORE_FLOORS].filter(f => f.surface === surface)
  return all.find(f => colour && f.tone.toLowerCase() === colour.toLowerCase()) ?? (all.length === 1 ? all[0] : null)
}

/** The outside's rows: the house palette's own names ("Fönsterluckegrönt" is said "Mörkgrön"). */
const plainName = (label: string) => (label === 'Fönsterluckegrönt' ? 'Mörkgrön' : label)
export const FACADE_COLOURS: Named[] = south.facade.map(s => ({ name: s.label, c: s.c }))
/** The roof: tiles in their tones, and the plain roof colours. */
export const ROOF_COLOURS: Named[] = [
  { name: 'Tegelröd', c: '#a9573b' }, { name: 'Ljust tegel', c: '#c27a58' }, { name: 'Mörkt tegel', c: '#7c3f2b' },
  { name: 'Gammalt tegel', c: '#94654c' }, { name: 'Grå', c: '#6d7174' }, { name: 'Svart', c: '#2b2b2b' },
]
// (black is a very dark grey: a black door leaf keeps its panels' shading and never reads as a hole)
export const FRAME_COLOURS: Named[] = south.house.map(s => ({ name: plainName(s.label), c: s.label === 'Svart' ? '#2b2a28' : s.c }))
export const GUTTER_COLOURS: Named[] = [{ name: 'Zink', c: '#8f989c' }, { name: 'Koppar', c: '#a8673f' }, { name: 'Svart', c: '#1c1c1c' }, { name: 'Brun', c: '#5a3a24' }, { name: 'Aluminium', c: '#c3c7cb' }]

/**
 * How a colour's name agrees with the noun it is said of: "Fasaden är nu vit" (common), "Taket
 * är nu vitt" (neuter), "Väggarna är nu vita" (plural). Only the names that are adjectives change
 * ("kalkvit", "olivgrön", "ljusgrå"); nouns ("ockra", "salvia", "grafit", "tegelröd" excepted) stay.
 */
export type Agree = 'en' | 'ett' | 'plural'
const ADJECTIVES: [string, string, string][] = [
  // the base form's ending, then its neuter and its plural
  ['vit', 'vitt', 'vita'], ['grön', 'grönt', 'gröna'], ['blå', 'blått', 'blå'], ['grå', 'grått', 'grå'],
  ['brun', 'brunt', 'bruna'], ['svart', 'svart', 'svarta'], ['röd', 'rött', 'röda'], ['gul', 'gult', 'gula'],
]
/** A colour's name inside a sentence, agreeing with its noun: "Väggarna i köket är nu kalkvita." */
export function colourWord(name: string, agree: Agree = 'en'): string {
  const low = name.charAt(0).toLowerCase() + name.slice(1)
  // "Ljust tegel", "Mörk sten": an adjective before a noun stays as it is
  if (agree === 'en' || low.includes(' ')) return low
  const a = ADJECTIVES.find(([end]) => low.endsWith(end))
  return a ? low.slice(0, low.length - a[0].length) + (agree === 'ett' ? a[1] : a[2]) : low
}
/** The name of a colour code in a list, when it is one of them. */
export const nameOf = (list: Named[], c: string | undefined) => (c ? list.find(x => x.c.toLowerCase() === c.toLowerCase())?.name ?? null : null)

/**
 * A small picture of a floor for its swatch, as a CSS background: oak planks with their grain, a
 * grid of tiles, terrazzo's speckle, a chequer, broken marble, so the floors are told apart at a
 * glance and not only by their tone.
 */
export function floorPattern(surface: string, tone: string): string {
  const line = 'rgb(60 40 25 / 0.28)', light = 'rgb(255 255 255 / 0.28)'
  switch (surface) {
    case 'parquet-oak':
    case 'deck-wood':
      return `repeating-linear-gradient(90deg, transparent 0 9px, ${line} 9px 10px), repeating-linear-gradient(0deg, transparent 0 3px, rgb(90 60 30 / 0.12) 3px 4px), ${tone}`
    case 'tile-floor':
      return `repeating-linear-gradient(0deg, transparent 0 12px, ${light} 12px 14px), repeating-linear-gradient(90deg, transparent 0 12px, ${light} 12px 14px), ${tone}`
    case 'stone-floor':
      return `repeating-linear-gradient(0deg, transparent 0 13px, ${line} 13px 14px), repeating-linear-gradient(90deg, transparent 0 19px, ${line} 19px 20px), ${tone}`
    case 'cement-tile':
      return `radial-gradient(circle at 50% 50%, rgb(120 90 60 / 0.35) 0 2px, transparent 3px) 0 0 / 10px 10px, repeating-linear-gradient(0deg, transparent 0 9px, ${line} 9px 10px), repeating-linear-gradient(90deg, transparent 0 9px, ${line} 9px 10px), ${tone}`
    case 'terrazzo':
      return `radial-gradient(circle at 20% 30%, rgb(90 70 60 / 0.55) 0 1.5px, transparent 2px) 0 0 / 9px 9px, radial-gradient(circle at 70% 60%, rgb(255 255 255 / 0.7) 0 1.5px, transparent 2px) 0 0 / 7px 7px, radial-gradient(circle at 40% 80%, rgb(150 110 80 / 0.5) 0 1px, transparent 1.5px) 0 0 / 5px 5px, ${tone}`
    case 'tile-checker':
      return `repeating-conic-gradient(rgb(110 80 50 / 0.55) 0 25%, transparent 0 50%) 0 0 / 14px 14px, ${tone}`
    case 'palladiana':
      return `linear-gradient(35deg, transparent 0 30%, ${light} 30% 34%, transparent 34% 62%, rgb(255 255 255 / 0.45) 62% 66%, transparent 66%), linear-gradient(-50deg, transparent 0 45%, rgb(255 255 255 / 0.4) 45% 49%, transparent 49%), ${tone}`
    case 'concrete':
      return `radial-gradient(circle at 30% 40%, rgb(255 255 255 / 0.18) 0 6px, transparent 10px), radial-gradient(circle at 70% 70%, rgb(0 0 0 / 0.08) 0 6px, transparent 10px), ${tone}`
    default:
      return tone
  }
}
