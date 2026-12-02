// The builder registry as the catalogue sees it: the names of the builders the engine already
// has, and the builders written here. The engine registers NEW_BUILDERS in its own table
// (see ../README.md); the catalogue only refers to builders by name.
import { badkarFristaende } from './badkar-fristaende'
import { barnbord } from './barnbord'
import { barnstol } from './barnstol'
import { carport } from './carport'
import { duschvagg } from './duschvagg'
import { egenBord, egenHylla, egenMobel, egenSkap } from './egen'
import { kladhangare } from './kladhangare'
import { kladstallning } from './kladstallning'
import { lopband } from './lopband'
import { motionscykel } from './motionscykel'
import { oronlappsfatolj } from './oronlappsfatolj'
import { paraplystall } from './paraplystall'
import { piano } from './piano'
import { plafond } from './plafond'
import { radiator } from './radiator'
import { rullgardin } from './rullgardin'
import { serveringsvagn } from './serveringsvagn'
import { sideBySide } from './side-by-side'
import { skotbord } from './skotbord'
import { spegelRund } from './spegel-rund'
import { spis } from './spis'
import { spjalsang } from './spjalsang'
import { studsmatta } from './studsmatta'
import { vagghylla } from './vagghylla'
import { vaggspegel } from './vaggspegel'
import { loftsang, vaningssang } from './vaningssang'
import { vaxthus } from './vaxthus'
import { vitrinskap } from './vitrinskap'
import { bankJarn, bordMosaik, grindJarn, krukaTerrakotta, lovtradOppet, lyktstolpe, statyPelare, stolJarn } from './terrass'
import { oppenSpis } from './oppen-spis'
import { valvbage } from './valvbage'
import { adventsljusstake } from './adventsljusstake'
import { julgran } from './julgran'
import { julkrans } from './julkrans'
import { ljusslinga } from './ljusslinga'
import type { Builder } from './parts'

export type { Builder, BuilderSpec, Built, PartsLike } from './parts'
export { buildWith, CatalogParts, fadesAsTree, isKnownMaterial } from './parts'

/**
 * Builders the engine has today, by their type name (the FixtureType union in the fixtures
 * file). Catalogue items marked 'existing' or 'variant' point at one of these.
 */
export const ENGINE_BUILDERS = [
  'bänkskåp', 'högskåp', 'väggskåp', 'köksö', 'diskho', 'spishäll', 'ugn', 'kyl', 'frys', 'diskmaskin', 'fläkt', 'wc',
  'tvättställ', 'dusch', 'badkar', 'tvättmaskin', 'torktumlare', 'värmepump', 'tvättbänk', 'garderob', 'hylla', 'braskamin',
  'säng', 'soffa', 'fåtölj', 'bord', 'stol', 'matta', 'övrigt', 'hörnsoffa', 'puff', 'soffbord', 'tv-bänk', 'tv', 'sideboard',
  'golvlampa', 'krukväxt', 'matbord-runt', 'barstol', 'pendellampa', 'dubbelsäng', 'enkelsäng', 'nattduksbord', 'byrå',
  'skrivbord', 'kontorsstol', 'spegel', 'bordslampa', 'skohylla', 'klädkrokar', 'hallbänk', 'spegelskåp', 'handdukstork',
  'tavla', 'gardin', 'matta-rund', 'skafferi', 'lampa',
  'förråd-stort', 'förråd-litet', 'cykelställ', 'sophus-2', 'sophus-3', 'sophus-4', 'trädäck', 'plattor', 'plank', 'buske',
  'träd-litet', 'träd-stort', 'planteringslåda', 'loungesoffa', 'matgrupp-ute', 'solstolar', 'parasoll', 'grill', 'bil',
] as const
export type EngineBuilder = (typeof ENGINE_BUILDERS)[number]

export interface NewBuilder {
  build: Builder
  /**
   * Colours the engine picks from when the customer has chosen none: [main, accent], indexed by
   * a hash of the item's id (the engine's AUTO table). Absent: the builder uses no colour.
   */
  auto?: [string[], string[]]
  /** the model varies with the spec's seed (the engine's SEEDED set) */
  seeded?: boolean
  /** the builder reads the ceiling height above it (spec.ctx.ceil) */
  usesCeiling?: boolean
}

const CALM = ['#c7a46b', '#8e9a8a', '#b07a63', '#5e6b74', '#d9d2c4']

/** Builders written for the catalogue, by the name catalogue items use. */
export const NEW_BUILDERS: Record<string, NewBuilder> = {
  vitrinskap: { build: vitrinskap },
  vagghylla: { build: vagghylla },
  rullgardin: { build: rullgardin, auto: [['#ece7dc', '#d6cbb8', '#d8d6cf'], CALM] },
  'spegel-rund': { build: spegelRund },
  piano: { build: piano, auto: [['#1c1c1c', '#4a3324', '#f1efe9'], CALM] },
  barnstol: { build: barnstol },
  serveringsvagn: { build: serveringsvagn },
  spis: { build: spis },
  'side-by-side': { build: sideBySide },
  vaningssang: { build: vaningssang, auto: [['#8d877d', '#a4a9a6', '#6f7a80', '#b0a089'], ['#7d8a82', '#b59a7a', '#8a94a3', '#a77f6c']] },
  loftsang: { build: loftsang, auto: [['#8d877d', '#a4a9a6', '#6f7a80', '#b0a089'], CALM] },
  spjalsang: { build: spjalsang, auto: [['#c9a3a0', '#a9b8bf', '#d6cbb8', '#b9c2b0'], CALM] },
  kladstallning: { build: kladstallning, auto: [['#b3ab9e', '#7f8b84', '#d6cbb8'], ['#5f6973', '#a8644a', '#c4a24c']], seeded: true },
  vaggspegel: { build: vaggspegel },
  plafond: { build: plafond },
  skotbord: { build: skotbord, auto: [['#d6cbb8', '#b9c2b0', '#a9b8bf', '#c9a3a0'], ['#c2b49a', '#d9d2c4']] },
  barnbord: { build: barnbord, auto: [['#7f8b84', '#c9a3a0', '#a9b8bf', '#f1efe9'], ['#c4a24c', '#a8644a', '#3e4a5a']] },
  kladhangare: { build: kladhangare, auto: [['#5f6973', '#4a4d50', '#9a8a76'], ['#c4a24c', '#a8644a', '#8e9a8a']] },
  paraplystall: { build: paraplystall, auto: [['#3b3d3f', '#ece8df', '#b8693f'], ['#3e4a5a', '#7f8b84', '#4a4d50']] },
  duschvagg: { build: duschvagg },
  'badkar-fristaende': { build: badkarFristaende },
  radiator: { build: radiator },
  lopband: { build: lopband },
  vaxthus: { build: vaxthus },
  carport: { build: carport, auto: [['#262626'], ['#d9d4c8']] },
  studsmatta: { build: studsmatta, auto: [['#3e5a6e', '#3f6b3a', '#4a4d50'], CALM] },
  oronlappsfatolj: { build: oronlappsfatolj, auto: [['#7f8b84', '#9c6b56', '#66727e', '#b7a58a'], CALM] },
  motionscykel: { build: motionscykel },
  'lovtrad-oppet': { build: lovtradOppet, auto: [['#93b34a', '#8aab42', '#9cbb52'], ['#6e9038', '#668834', '#76983e']], seeded: true },
  'bord-mosaik': { build: bordMosaik, auto: [['#3f7f8c', '#2f6f9a', '#4f8a7a'], ['#5e9a6a', '#6aa39a', '#4e8a6e']], seeded: true },
  'stol-jarn': { build: stolJarn, auto: [['#efe9dc', '#e4dccb'], CALM] },
  'bank-jarn': { build: bankJarn, auto: [['#7a5236', '#6b5a48', '#4e6a5a'], CALM] },
  'kruka-terrakotta': { build: krukaTerrakotta, auto: [['#b8683f', '#c07a4e', '#a85f3a'], ['#d2508c', '#e07a9a', '#f2f0ea']], seeded: true },
  'grind-jarn': { build: grindJarn, auto: [['#4e7a5e', '#3f6b52', '#2f3a34'], CALM] },
  lyktstolpe: { build: lyktstolpe, auto: [['#3f6e55', '#2f3a34', '#4a4d50'], CALM] },
  'oppen-spis': { build: oppenSpis, auto: [['#f1eee6', '#ece6da'], ['#a4553a', '#9a4e36', '#b06a4a']] },
  valvbage: { build: valvbage, auto: [['#f2efe8', '#efe9de'], CALM] },
  'staty-pelare': { build: statyPelare, auto: [['#a55c3d', '#b07a5a', '#9a8f80'], CALM] },
  // Jul: for the season, drawn with the engine's own materials and no light of their own
  julgran: { build: julgran, auto: [['#b3262e', '#c9a227', '#f2efe8', '#2f5d66'], CALM], seeded: true },
  ljusslinga: { build: ljusslinga },
  adventsljusstake: { build: adventsljusstake },
  julkrans: { build: julkrans, auto: [['#b3262e', '#c9a227', '#f2efe8'], CALM], seeded: true },
  // Egna möbler: plain pieces at any measure, in any colour (features/studio/own)
  'egen-bord': { build: egenBord, auto: [['#b08a5e', '#8e6f4e', '#ece8df'], CALM] },
  'egen-hylla': { build: egenHylla, auto: [['#ece8df', '#d9cfbf', '#b08a5e'], CALM] },
  'egen-skap': { build: egenSkap, auto: [['#ece8df', '#d9cfbf', '#7f8b84'], CALM] },
  'egen-mobel': { build: egenMobel, auto: [['#b3ab9e', '#d6cbb8', '#7f8b84'], CALM] },
}

const ENGINE_SET: ReadonlySet<string> = new Set(ENGINE_BUILDERS)

/** Where a builder name leads: the engine's table, the catalogue's own builders, or nowhere. */
export function resolveBuilder(name: string): { source: 'engine' } | { source: 'catalog'; builder: NewBuilder } | null {
  if (ENGINE_SET.has(name)) return { source: 'engine' }
  const b = NEW_BUILDERS[name]
  return b ? { source: 'catalog', builder: b } : null
}
