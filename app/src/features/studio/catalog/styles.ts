// Style presets: six ready-made looks as pure data. A style says which wall paint each kind of
// room gets, which floor, which wood tone, which textile colours and which metal. Applying one
// costs nothing and cannot go wrong: it only picks from the lists below.
//
// The palette is our own: plain hex values with our own Swedish names. No NCS or paint-brand
// codes (those are licensed). The customer can note the paint shop's code separately.
import type { CatalogItem, RoomType, StyleRole } from './types'

export interface NamedColour { name: string; hex: string }

/** Shown wherever colours are picked. */
export const COLOUR_DISCLAIMER = 'Färger på skärmen stämmer inte exakt med målad yta. Ta med ett färgprov hem innan du bestämmer dig.'

const c = (name: string, hex: string): NamedColour => ({ name, hex })

/** Our own named colours. Add freely; never rename a key that a saved design may hold. */
export const PALETTE = {
  kritvit: c('Kritvit', '#f4f2ec'),
  varmvit: c('Varmvit', '#eee8dc'),
  gradde: c('Grädde', '#f1e9d6'),
  aggskal: c('Äggskal', '#ebe3d2'),
  linne: c('Linne', '#e3ddd0'),
  havre: c('Havre', '#d5c8b0'),
  sand: c('Sand', '#d6cbb8'),
  grabeige: c('Gråbeige', '#bdb3a4'),
  lera: c('Lera', '#b39a84'),
  parlgra: c('Pärlgrå', '#e2e2de'),
  ljusgra: c('Ljusgrå', '#d8d6cf'),
  dimgra: c('Dimgrå', '#b3ab9e'),
  stengra: c('Stengrå', '#8f9190'),
  grafit: c('Grafit', '#4a4d50'),
  kolsvart: c('Kolsvart', '#262626'),
  salvia: c('Salvia', '#b9c2b0'),
  mossa: c('Mossa', '#7f8b6f'),
  gragron: c('Grågrön', '#7f8b84'),
  skogsgron: c('Skogsgrön', '#3f5a48'),
  smaragd: c('Smaragd', '#2f7a63'),
  duvbla: c('Duvblå', '#a9b8bf'),
  dimbla: c('Dimblå', '#8a9bab'),
  blagra: c('Blågrå', '#5f6973'),
  havsbla: c('Havsblå', '#3e6f8e'),
  petrol: c('Petrol', '#2f5d66'),
  midnattsbla: c('Midnattsblå', '#2f3b52'),
  lavendel: c('Lavendel', '#b7b0cf'),
  plommon: c('Plommon', '#6d4760'),
  dimrosa: c('Dimrosa', '#d6c0b5'),
  gammelrosa: c('Gammelrosa', '#c9a3a0'),
  korall: c('Korall', '#e07a5f'),
  terrakotta: c('Terrakotta', '#c58b6e'),
  tegel: c('Tegel', '#a8644a'),
  rost: c('Rost', '#9a5b3c'),
  vinrod: c('Vinröd', '#7a2f3a'),
  smorgul: c('Smörgul', '#efe0a8'),
  solgul: c('Solgul', '#e8b93f'),
  senap: c('Senap', '#c4a24c'),
  honung: c('Honung', '#c99a55'),
  kakao: c('Kakao', '#6b5244'),
  kalkputs: c('Kalkputs', '#efe8da'),
  travertin: c('Travertin', '#d8c6a5'),
  ockra: c('Ockra', '#d6ad6a'),
  oliv: c('Oliv', '#7d7a4f'),
} as const satisfies Record<string, NamedColour>

export type PaletteKey = keyof typeof PALETTE

/** Every palette colour, for a swatch grid. */
export const PALETTE_LIST: NamedColour[] = Object.values(PALETTE)

/** Wood tones by the finish names the engine's furniture already understands. */
export const WOOD_TONES = {
  ek: { finish: 'ek', name: 'Ek', hex: '#c9a27a' },
  valnöt: { finish: 'valnöt', name: 'Valnöt', hex: '#6e4c34' },
  vitlack: { finish: 'vitlack', name: 'Vitlack', hex: '#f1efe9' },
  svart: { finish: 'svart', name: 'Svart', hex: '#262626' },
} as const
export type WoodFinish = keyof typeof WOOD_TONES

/** Metal finishes by the engine's material keys. */
export const METALS = {
  massing: { material: 'brass', name: 'Borstad mässing', hex: '#c8a35a' },
  svart: { material: 'blackSteel', name: 'Svart stål', hex: '#1e1e20' },
  krom: { material: 'chrome', name: 'Krom', hex: '#e4e8ea' },
  stal: { material: 'steel', name: 'Borstat stål', hex: '#b9bdc1' },
} as const
export type MetalFinish = (typeof METALS)[keyof typeof METALS]

/**
 * Floors. `surface` is the engine surface that draws it today and `tint` the colour to draw it
 * in; a floor the engine has no pattern for yet (fiskben, schackrutigt, cotto) falls back to the
 * nearest surface and keeps its own id, so the pattern can be added without touching saved designs.
 * `tone`: the tint is laid with the floor (as the engine's floor colour), because the surface's
 * own colour is far from it: cotto is drawn as tiles in burnt clay, not in grey.
 */
export const FLOORS = {
  'ek-ljus': { id: 'ek-ljus', name: 'Ljus ek, vitpigmenterad', surface: 'parquet-oak', tint: '#dccdb4' },
  'ek-natur': { id: 'ek-natur', name: 'Ekparkett', surface: 'parquet-oak', tint: '#c9a27a' },
  'ek-fiskben': { id: 'ek-fiskben', name: 'Ek i fiskbensmönster', surface: 'parquet-oak', tint: '#bf9a70' },
  'ek-mork': { id: 'ek-mork', name: 'Mörk ek', surface: 'parquet-oak', tint: '#7b5a41' },
  furu: { id: 'furu', name: 'Furugolv', surface: 'deck-wood', tint: '#d9b98a' },
  'klinker-ljus': { id: 'klinker-ljus', name: 'Ljust klinker', surface: 'tile-floor', tint: '#dedad2' },
  'klinker-gra': { id: 'klinker-gra', name: 'Grått klinker', surface: 'tile-floor', tint: '#9c9d9b' },
  'klinker-mork': { id: 'klinker-mork', name: 'Mörkt klinker', surface: 'tile-floor', tint: '#4f5254' },
  'klinker-terrakotta': { id: 'klinker-terrakotta', name: 'Terrakottaklinker', surface: 'tile-floor', tint: '#b97a5c' },
  schackrutigt: { id: 'schackrutigt', name: 'Schackrutigt klinker', surface: 'tile-floor', tint: '#cfcbc2' },
  betong: { id: 'betong', name: 'Slipad betong', surface: 'concrete', tint: '#a7a49d' },
  trall: { id: 'trall', name: 'Trall', surface: 'deck-wood', tint: '#c4ab84' },
  cotto: { id: 'cotto', name: 'Cotto', surface: 'tile-floor', tint: '#b8724f', tone: true },
  kalksten: { id: 'kalksten', name: 'Kalksten', surface: 'stone-floor', tint: '#d9ccb1', tone: true },
} as const
export type FloorId = keyof typeof FLOORS
export type FloorChoice = (typeof FLOORS)[FloorId] & { tone?: boolean }

export const STYLE_IDS = ['skandinaviskt-ljust', 'modernt', 'klassiskt', 'lantligt', 'fargstarkt', 'italienskt-lantligt'] as const
export type StyleId = (typeof STYLE_IDS)[number]

/** Colours a style offers for each kind of thing; "Möblera åt mig" picks among them by seed. */
export type StyleColours = Record<StyleRole, NamedColour[]>

export interface StylePreset {
  id: StyleId
  name: string
  /** one warm sentence for the picker */
  description: string
  /** wall paint per room type */
  walls: Record<RoomType, NamedColour>
  floors: Record<RoomType, FloorChoice>
  wood: (typeof WOOD_TONES)[WoodFinish]
  metal: MetalFinish
  /** textile and paint colours by what they are for */
  colours: StyleColours
  kitchen: { fronts: NamedColour | 'ek'; benchtop: NamedColour | 'ek' }
  /**
   * The walls, floors and kitchen are only laid when asked for ("Bara färger och golv"), never
   * with the furniture: a house with floors of its own keeps them when it is furnished.
   */
  surfacesOnRequest?: boolean
}

const P = PALETTE, F = FLOORS

/** One paint and one floor for the dry rooms, with the rooms that differ spelled out. */
function rooms<T>(base: T, wet: T, other: Partial<Record<RoomType, T>> = {}): Record<RoomType, T> {
  return {
    kitchen: base, living: base, bedroom: base, hall: base, office: base, dining: base, closet: base, other: base,
    bathroom: wet, wc: wet, laundry: wet,
    storage: base, balcony: base, garage: base,
    ...other,
  }
}

export const STYLES: Record<StyleId, StylePreset> = {
  'skandinaviskt-ljust': {
    id: 'skandinaviskt-ljust',
    name: 'Skandinaviskt ljust',
    description: 'Vita väggar, ljus ek och lugna naturfärger. Luftigt och lätt att tycka om.',
    walls: rooms(P.kritvit, P.kritvit, { bedroom: P.varmvit, office: P.varmvit, garage: P.ljusgra, storage: P.ljusgra }),
    floors: rooms<FloorChoice>(F['ek-ljus'], F['klinker-ljus'], { hall: F['klinker-ljus'], balcony: F.trall, garage: F.betong, storage: F.betong }),
    wood: WOOD_TONES.ek,
    metal: METALS.massing,
    colours: {
      seating: [P.dimgra, P.sand, P.linne],
      accent: [P.gragron, P.dimbla, P.senap, P.dimrosa],
      bed: [P.linne, P.dimgra, P.salvia],
      rug: [P.linne, P.havre, P.ljusgra],
      curtain: [P.kritvit, P.linne],
      shade: [P.kritvit, P.varmvit],
      lamp: [P.kritvit, P.kolsvart, P.honung],
      pot: [P.kritvit, P.terrakotta, P.salvia],
      art: [P.sand, P.duvbla, P.dimrosa],
      towel: [P.kritvit, P.sand, P.gragron],
      outdoor: [P.linne, P.dimgra],
    },
    kitchen: { fronts: P.kritvit, benchtop: 'ek' },
  },
  modernt: {
    id: 'modernt',
    name: 'Modernt',
    description: 'Grått, svart och rena linjer, med en varm färg som bryter av.',
    walls: rooms(P.parlgra, P.parlgra, { bedroom: P.ljusgra, hall: P.kritvit, kitchen: P.kritvit, garage: P.ljusgra, storage: P.ljusgra }),
    floors: rooms<FloorChoice>(F['ek-natur'], F['klinker-mork'], { hall: F['klinker-gra'], kitchen: F['klinker-gra'], balcony: F.betong, garage: F.betong, storage: F.betong }),
    wood: WOOD_TONES.svart,
    metal: METALS.svart,
    colours: {
      seating: [P.grafit, P.stengra, P.blagra],
      accent: [P.rost, P.petrol, P.senap],
      bed: [P.stengra, P.grafit, P.parlgra],
      rug: [P.ljusgra, P.stengra, P.parlgra],
      curtain: [P.ljusgra, P.stengra],
      shade: [P.kritvit, P.ljusgra],
      lamp: [P.kolsvart, P.grafit],
      pot: [P.kolsvart, P.stengra, P.kritvit],
      art: [P.ljusgra, P.grabeige, P.rost],
      towel: [P.grafit, P.kritvit, P.stengra],
      outdoor: [P.grafit, P.ljusgra],
    },
    kitchen: { fronts: P.kolsvart, benchtop: c('Ljus sten', '#f2f1ed') },
  },
  klassiskt: {
    id: 'klassiskt',
    name: 'Klassiskt',
    description: 'Varma vita och dova blå toner, valnöt och mässing. Tidlöst och ombonat.',
    walls: rooms(P.aggskal, P.kritvit, { bedroom: P.duvbla, dining: P.grabeige, office: P.grabeige, hall: P.linne, garage: P.ljusgra, storage: P.ljusgra }),
    floors: rooms<FloorChoice>(F['ek-fiskben'], F.schackrutigt, { hall: F.schackrutigt, bedroom: F['ek-natur'], balcony: F['klinker-gra'], garage: F.betong, storage: F.betong }),
    wood: WOOD_TONES['valnöt'],
    metal: METALS.massing,
    colours: {
      seating: [P.midnattsbla, P.grabeige, P.blagra],
      accent: [P.vinrod, P.honung, P.skogsgron],
      bed: [P.linne, P.duvbla, P.grabeige],
      rug: [P.grabeige, P.dimbla, P.lera],
      curtain: [P.linne, P.aggskal],
      shade: [P.aggskal, P.varmvit],
      lamp: [P.honung, P.kolsvart],
      pot: [P.kritvit, P.midnattsbla, P.lera],
      art: [P.havre, P.dimbla, P.vinrod],
      towel: [P.kritvit, P.dimbla, P.grabeige],
      outdoor: [P.linne, P.midnattsbla],
    },
    kitchen: { fronts: P.grabeige, benchtop: c('Ljus sten', '#f2f1ed') },
  },
  lantligt: {
    id: 'lantligt',
    name: 'Lantligt',
    description: 'Gräddvitt, vitmålat trä och mjuka gröna och rosa toner. Som ett hus på landet.',
    walls: rooms(P.gradde, P.kritvit, { kitchen: P.salvia, bedroom: P.dimrosa, hall: P.varmvit, garage: P.ljusgra, storage: P.varmvit }),
    floors: rooms<FloorChoice>(F.furu, F['klinker-ljus'], { hall: F['klinker-terrakotta'], balcony: F.trall, garage: F.betong, storage: F.furu }),
    wood: WOOD_TONES.vitlack,
    metal: METALS.svart,
    colours: {
      seating: [P.linne, P.havre, P.sand],
      accent: [P.gammelrosa, P.mossa, P.duvbla, P.smorgul],
      bed: [P.kritvit, P.gammelrosa, P.salvia],
      rug: [P.havre, P.gammelrosa, P.salvia],
      curtain: [P.kritvit, P.gradde],
      shade: [P.gradde, P.kritvit],
      lamp: [P.gradde, P.mossa],
      pot: [P.terrakotta, P.kritvit, P.gradde],
      art: [P.gradde, P.salvia, P.gammelrosa],
      towel: [P.kritvit, P.gammelrosa, P.salvia],
      outdoor: [P.linne, P.mossa],
    },
    kitchen: { fronts: P.salvia, benchtop: 'ek' },
  },
  fargstarkt: {
    id: 'fargstarkt',
    name: 'Färgstarkt',
    description: 'Djupa väggfärger och glada textilier. För dig som vill att hemmet ska synas.',
    walls: rooms(P.varmvit, P.kritvit, { living: P.petrol, bedroom: P.plommon, kitchen: P.smorgul, dining: P.tegel, office: P.havsbla, hall: P.salvia, garage: P.ljusgra, storage: P.ljusgra }),
    floors: rooms<FloorChoice>(F['ek-natur'], F.schackrutigt, { hall: F['klinker-terrakotta'], balcony: F.trall, garage: F.betong, storage: F.betong }),
    wood: WOOD_TONES.ek,
    metal: METALS.massing,
    colours: {
      seating: [P.senap, P.smaragd, P.korall, P.havsbla],
      accent: [P.korall, P.solgul, P.havsbla, P.lavendel],
      bed: [P.dimrosa, P.solgul, P.lavendel],
      rug: [P.terrakotta, P.dimbla, P.senap],
      curtain: [P.varmvit, P.smorgul],
      shade: [P.varmvit, P.smorgul],
      lamp: [P.solgul, P.korall, P.smaragd],
      pot: [P.korall, P.havsbla, P.solgul],
      art: [P.smorgul, P.korall, P.lavendel],
      towel: [P.korall, P.havsbla, P.solgul],
      outdoor: [P.korall, P.havsbla],
    },
    kitchen: { fronts: P.havsbla, benchtop: 'ek' },
  },
  'italienskt-lantligt': {
    id: 'italienskt-lantligt',
    name: 'Italienskt lantligt',
    description: 'Varmt trä, linne och terrakotta, som i ett gammalt hus i Umbrien. Bara färger och golv ger kalkputs på väggarna och cotto eller kalksten på golven.',
    walls: rooms(P.kalkputs, P.kalkputs, { kitchen: P.ockra, dining: P.travertin, bedroom: P.dimrosa, office: P.salvia }),
    floors: rooms<FloorChoice>(F.cotto, F.cotto, { bedroom: F.kalksten, office: F.kalksten, closet: F.kalksten, garage: F.betong, storage: F.betong }),
    wood: WOOD_TONES['valnöt'],
    metal: METALS.svart,
    colours: {
      seating: [P.linne, P.havre, P.terrakotta],
      accent: [P.terrakotta, P.oliv, P.ockra, P.salvia],
      bed: [P.linne, P.kritvit, P.havre],
      rug: [P.terrakotta, P.havre, P.lera],
      curtain: [P.linne, P.gradde],
      shade: [P.linne, P.gradde],
      lamp: [P.kolsvart, P.terrakotta],
      pot: [P.terrakotta, P.lera],
      art: [P.ockra, P.salvia, P.terrakotta],
      towel: [P.linne, P.terrakotta, P.kritvit],
      outdoor: [P.linne, P.terrakotta],
    },
    kitchen: { fronts: 'ek', benchtop: P.travertin },
    surfacesOnRequest: true,
  },
}

export const STYLE_LIST: StylePreset[] = STYLE_IDS.map(id => STYLES[id])

export const getStyle = (id: string): StylePreset | undefined => (STYLES as Record<string, StylePreset | undefined>)[id]

/** What a catalogue item looks like in a style. `pick` chooses among the style's alternatives. */
export function lookFor(style: StylePreset, item: CatalogItem, pick = 0): { colour?: string; colourName?: string; finish?: WoodFinish } {
  const out: { colour?: string; colourName?: string; finish?: WoodFinish } = {}
  if (item.looks.includes('wood')) out.finish = style.wood.finish
  if (item.styleRole && (item.looks.includes('fabric') || item.looks.includes('paint'))) {
    const list = style.colours[item.styleRole]
    const col = list[((pick % list.length) + list.length) % list.length]
    out.colour = col.hex
    out.colourName = col.name
  }
  return out
}

/** The surfaces of a home in a style: paint and floor per room, and the kitchen's fronts and worktop. */
export function surfacesFor(style: StylePreset, roomList: { id: string; type: RoomType }[]) {
  return {
    styleId: style.id,
    rooms: roomList.map(r => ({ roomId: r.id, wall: style.walls[r.type], floor: style.floors[r.type] })),
    kitchen: {
      fronts: style.kitchen.fronts === 'ek' ? 'ek' : style.kitchen.fronts.hex,
      benchtop: style.kitchen.benchtop === 'ek' ? 'ek' : style.kitchen.benchtop.hex,
    },
    wood: style.wood.finish,
    metal: style.metal.material,
  }
}
