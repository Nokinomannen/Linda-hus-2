// The palettes of the colour and floor choices: wall paint, facade, the house's colours and the
// floor surfaces. Pure data and two small helpers, no React.
//
// palettesFor picks the palettes for a region of the site: the calm Nordic ones by default, and
// Umbrian lime plaster, travertine, terracotta and shutter green south of the Alps.
// setFloorSurface is the one place a floor's surface is written.
import type { VariantState } from './building'
import type { Surface } from './textures'

/** A named colour in a row of swatches. */
export interface Swatch { c: string; label: string }

export const FLOOR_SURFACES: { v: Surface; label: string }[] = [
  { v: 'parquet-oak', label: 'Ekparkett' },
  { v: 'tile-floor', label: 'Klinker 300 × 300' },
  { v: 'concrete', label: 'Slipad betong' },
  { v: 'deck-wood', label: 'Trall/brädor' },
  { v: 'stone-floor', label: 'Kalksten 600 × 400' },
  { v: 'cement-tile', label: 'Cementplattor 200 × 200' },
  { v: 'terrazzo', label: 'Terrazzo' },
  { v: 'tile-checker', label: 'Schackrutigt klinker' },
  { v: 'palladiana', label: 'Marmorbitar (palladiana)' },
]

export const FACADE_PRESETS: Swatch[] = [
  { c: '#1d1d1d', label: 'Svart' }, { c: '#e9e7e1', label: 'Vit' }, { c: '#7d8a83', label: 'Grågrön' },
  { c: '#7a2a20', label: 'Falu rödfärg' }, { c: '#c9b48a', label: 'Ockra' }, { c: '#3d4a57', label: 'Mörkblå' },
]

/** Calm Scandinavian wall colours. */
export const WALL_PAINTS: Swatch[] = [
  { c: '#f4f2ec', label: 'Kritvit' }, { c: '#eee8dc', label: 'Varmvit' }, { c: '#e3ddd0', label: 'Linne' },
  { c: '#d8d6cf', label: 'Ljusgrå' }, { c: '#d5c8b0', label: 'Havre' }, { c: '#b9c2b0', label: 'Salvia' },
  { c: '#a9b8bf', label: 'Duvblå' }, { c: '#d6c0b5', label: 'Dimrosa' }, { c: '#c58b6e', label: 'Terrakotta' },
  { c: '#5d6163', label: 'Grafit' },
]

export const HOUSE_COLOURS: Swatch[] = [{ c: '#151515', label: 'Svart' }, { c: '#6d7174', label: 'Grå' }, { c: '#e9e7e1', label: 'Vit' }, { c: '#5a3a24', label: 'Brun' }]

/**
 * The floor surfaces as swatch colours: every surface a floor can have, in the colour its texture
 * is drawn in by default (textures.ts), so no chip shows white.
 */
export const FLOOR_SWATCH: Record<string, string> = {
  'parquet-oak': '#c39c6b', 'tile-floor': '#8f8c87', concrete: '#9e9c98', 'deck-wood': '#94714f',
  'stone-floor': '#d6c9ae', 'cement-tile': '#e8dfc8', terrazzo: '#d9ccb4', 'tile-checker': '#d8c6a2', palladiana: '#c58c79',
}

// ---------- south of the Alps ----------

/** Umbrian walls: lime plaster, travertine, ochre, terracotta and sage. */
const WALL_PAINTS_SOUTH: Swatch[] = [
  { c: '#efe8da', label: 'Kalkputs' }, { c: '#f4f0e6', label: 'Varmvit' }, { c: '#e2dacb', label: 'Ljus sten' },
  { c: '#d8c6a5', label: 'Travertin' }, { c: '#b9c2b0', label: 'Salvia' }, { c: '#d6ad6a', label: 'Ockra' },
  { c: '#c9876a', label: 'Terrakotta' }, { c: '#dcc3b2', label: 'Rosa puts' },
]

/** Plaster facades as in the village. */
const FACADE_SOUTH: Swatch[] = [
  { c: '#ece4d3', label: 'Ljus puts' }, { c: '#d8c6a5', label: 'Travertin' }, { c: '#d2a564', label: 'Ockra' },
  { c: '#c27a58', label: 'Terrakotta' }, { c: '#e0cbb8', label: 'Rosa puts' },
]

/** Roof, shutters, window frames and doors: shutter green and brown wood, no Falu red. */
const HOUSE_COLOURS_SOUTH: Swatch[] = [
  { c: '#4b5e48', label: 'Fönsterluckegrönt' }, { c: '#5a3a24', label: 'Brun' }, { c: '#a9573b', label: 'Tegel' },
  { c: '#6d7174', label: 'Grå' }, { c: '#e9e7e1', label: 'Vit' }, { c: '#151515', label: 'Svart' },
]

/** The floors with the names people use for them; decking is for outdoors and is not offered inside. */
const FLOORS_SOUTH: { v: Surface; label: string }[] = [
  { v: 'stone-floor', label: 'Stenplattor' },
  { v: 'cement-tile', label: 'Cementplattor' },
  { v: 'terrazzo', label: 'Terrazzo' },
  { v: 'tile-checker', label: 'Rutigt golv' },
  { v: 'palladiana', label: 'Marmorbitar' },
  { v: 'tile-floor', label: 'Klinker' },
  { v: 'parquet-oak', label: 'Träplank' },
  { v: 'concrete', label: 'Slipad betong' },
]

/** The palettes the colour choices show. */
export interface Palettes {
  walls: Swatch[]
  facade: Swatch[]
  /** roof, window frames and doors */
  house: Swatch[]
  floors: { v: Surface; label: string }[]
  floorSwatch: Record<string, string>
}

const NORDIC: Palettes = { walls: WALL_PAINTS, facade: FACADE_PRESETS, house: HOUSE_COLOURS, floors: FLOOR_SURFACES, floorSwatch: FLOOR_SWATCH }
const SOUTH: Palettes = { walls: WALL_PAINTS_SOUTH, facade: FACADE_SOUTH, house: HOUSE_COLOURS_SOUTH, floors: FLOORS_SOUTH, floorSwatch: FLOOR_SWATCH }

/**
 * The palettes for a region of the site (`SiteScene.region`, so `b.site?.region`): 'south' gets
 * the Umbrian ones, every other region the Nordic ones it always had.
 */
export function palettesFor(region?: string): Palettes {
  return region === 'south' ? SOUTH : NORDIC
}

/** Every named colour and surface of every region, for telling a stored value by its name. */
export const ALL_SWATCHES: Swatch[] = [
  ...[NORDIC, SOUTH].flatMap(p => [...p.walls, ...p.facade, ...p.house]),
  ...FLOORS_SOUTH.map(f => ({ c: f.v, label: f.label })),
]

/**
 * Give a floor a new surface. `key` is the materials key of the floor ('floor:<floor>' or
 * 'floor:<floor>:<room>'). The floor takes the surface in the colour its swatch shows: the tone of
 * the old surface (a stone floor's beige, the hall's cream) would otherwise tint the new one, and
 * Träplank she tapped as tan would come out grey-beige.
 */
export function setFloorSurface(state: VariantState, key: string, surface: string): void {
  const [kind, ...rest] = key.split(':')
  if (kind === 'floor' && rest.length) {
    const own = `floor-colour:${rest.join(':')}`
    const tone = FLOOR_SWATCH[surface]
    if (tone) state.materials[own] = tone
    else delete state.materials[own]
  }
  state.materials[key] = surface
}
