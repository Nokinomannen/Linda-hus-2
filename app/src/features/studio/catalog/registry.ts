// Lookup and search over the catalogue: by id, by section, by room type, and by what a person
// types in Swedish ("soffa", "tv bänk", "bokhyla", "sang"). Pure data in, pure data out.
import { resolveBuilder, type NewBuilder } from './builders'
import { CATALOG_ITEMS } from './items'
import { CATALOG_CATEGORIES, type BuilderParams, type CatalogCategory, type CatalogItem, type RoomType } from './types'

/** Shown wherever a size could be taken for a product's: in the item's details and in a shopping list. */
export const SIZE_DISCLAIMER = 'Måtten är vanliga mått för den här sortens möbel, inte en viss produkt. Mät eller läs produktens mått innan du köper.'

// ---------- text ----------

/** Lower case, Swedish letters folded to a, a, o so "sang" finds "säng", separators to spaces. */
export function fold(text: string): string {
  return text
    .toLowerCase()
    .replace(/[åä]/g, 'a')
    .replace(/ö/g, 'o')
    .replace(/[éè]/g, 'e')
    .replace(/ü/g, 'u')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

const SUFFIXES = ['arna', 'erna', 'orna', 'ar', 'er', 'or', 'en', 'et', 'an', 'na', 'a', 'e', 'n', 'r', 's']

/** A light Swedish stem: "soffor", "soffan" and "soffa" all become "soff". */
export function stem(word: string): string {
  // a single letter is only an ending on a longer word: "barn" is not "bar" with an n
  for (const s of SUFFIXES) if (word.length - s.length >= (s.length === 1 ? 4 : 3) && word.endsWith(s)) return word.slice(0, -s.length)
  return word
}

/** Edit distance with transpositions, stopping early above `max`. */
export function editDistance(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1
  let prev2: number[] = []
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    let best = i
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1)
      cur.push(v)
      if (v < best) best = v
    }
    if (best > max) return max + 1
    prev2 = prev
    prev = cur
  }
  return prev[b.length]
}

/** How well one typed word matches one word of an item, 0 (not at all) to 100 (the same word). */
function wordScore(q: string, w: string): number {
  if (q === w) return 100
  // two letters are a start, not yet a word: "tv" is a tv before it is a tvättmaskin
  if (w.startsWith(q)) return q.length >= 3 ? 85 : q.length === 2 ? 40 : 0
  if (q.length >= 3 && stem(q) === stem(w)) return stem(q) === w ? 92 : 80
  if (q.length >= 3 && w.includes(q)) return 65
  if (q.length >= 4 && stem(q).length >= 4 && w.includes(stem(q))) return 55
  if (q.length >= 4) {
    const allow = q.length >= 8 ? 2 : 1
    const whole = editDistance(q, w, allow)
    if (whole <= allow) return 50 - whole * 8
    // a typo while the word is still being typed: compare with the start of the item's word
    if (q.length >= 6 && w.length > q.length) {
      const head = editDistance(q, w.slice(0, q.length), 1)
      if (head <= 1) return 38
    }
    // a typo inside a compound: "tvbenk" in "tvbank", "bokhyla" in "bokhyllor"
    if (q.length >= 6 && w.length > q.length + 1) {
      for (let i = 1; i + q.length <= w.length; i++) if (editDistance(q, w.slice(i, i + q.length), 1) <= 1) return 30
    }
  }
  return 0
}

// ---------- synonyms ----------

/**
 * Words that also mean their family: someone who types "bäddsoffa" may as well be shown the other
 * sofas, "byrå" the other storage, "matbord" the other tables. Keys and values are folded words;
 * a family word scores a little below the word itself, so the piece that was named comes first.
 * Only families: a word that already finds exactly what it means ("matta", "spegel") has none.
 */
export const SYNONYMS: Readonly<Record<string, readonly string[]>> = {
  baddsoffa: ['soffa'], sovsoffa: ['soffa'], divansoffa: ['soffa'], hornsoffa: ['soffa'], tresitssoffa: ['soffa'], tvasitssoffa: ['soffa'], soffgrupp: ['soffa'],
  byra: ['forvaring'], garderob: ['forvaring'], kladskap: ['forvaring'], skank: ['forvaring'], sideboard: ['forvaring'], hurts: ['forvaring'], skap: ['forvaring'],
  matbord: ['bord'], koksbord: ['bord'], soffbord: ['bord'], kaffebord: ['bord'], sidobord: ['bord'], skrivbord: ['bord'], lampbord: ['bord'],
  dubbelsang: ['sang'], enkelsang: ['sang'], gastsang: ['sang'], kontinentalsang: ['sang'],
  fatolj: ['sittmobel'], lanstol: ['sittmobel'], pall: ['sittmobel'],
  bokhylla: ['hylla'], kubhylla: ['hylla'], vagghylla: ['hylla'],
  taklampa: ['lampa'], golvlampa: ['lampa'], bordslampa: ['lampa'], vagglampa: ['lampa'], belysning: ['lampa'],
  blomma: ['vaxt'], kruka: ['vaxt'], krukvaxt: ['vaxt'],
}

const SYNONYM_WEIGHT = 0.8

/** The family words of one typed word, by the word or its stem ("byrån" is "byrå"). */
function synonymsOf(q: string): readonly string[] {
  const st = stem(q)
  return SYNONYMS[q] ?? SYNONYMS_BY_STEM.get(st) ?? SYNONYMS[st] ?? SYNONYMS[`${st}a`] ?? []
}
const SYNONYMS_BY_STEM = new Map(Object.entries(SYNONYMS).map(([k, v]) => [stem(k), v] as const))

interface Indexed {
  item: CatalogItem
  order: number
  /** words by weight: name, search words, tags */
  name: string[]
  words: string[]
  loose: string[]
  /** the name and each search phrase with nothing between the letters, so "tvbank" finds "tv-bänk" */
  compact: string[]
}

export interface SearchOptions {
  /** items offered in this room first */
  roomType?: RoomType
  limit?: number
  /** leave out fast inredning (kitchen and bathroom fittings) */
  furnitureOnly?: boolean
  /** true: only things for outdoors, false: only indoors, absent: both */
  outdoor?: boolean
  /** leave out matches weaker than this (a loose word, a far spelling); absent: every match */
  minScore?: number
}

export interface ResolvedModel {
  /** 'engine': a builder the engine has. 'catalog': a builder from catalog/builders. 'gltf': a file, with a procedural placeholder. */
  source: 'engine' | 'catalog' | 'gltf'
  builder: string
  params: BuilderParams
  /** present for source 'catalog' */
  build?: NewBuilder
  url?: string
  scale?: number
}

export interface Catalog {
  readonly items: readonly CatalogItem[]
  /** the item with this id, or undefined */
  get(id: string): CatalogItem | undefined
  /** the item with this id; throws when there is none (a bug in the caller's data) */
  require(id: string): CatalogItem
  has(id: string): boolean
  byCategory(category: CatalogCategory): CatalogItem[]
  /** sections that have items, in panel order, each with its items */
  sections(): { id: CatalogCategory; name: string; items: CatalogItem[] }[]
  /** items offered for a room type, the ones needed first (tier 1) at the top */
  forRoom(roomType: RoomType, options?: { furnitureOnly?: boolean }): CatalogItem[]
  /** best matches first; an empty query returns nothing */
  search(query: string, options?: SearchOptions): CatalogItem[]
  /** where the item's model comes from, or null when its builder is not registered anywhere */
  resolveModel(item: CatalogItem): ResolvedModel | null
  /** the catalogue row that stands for one of the engine's own item types at its default size ('soffa' gives 'soffa-3') */
  idForEngineType(type: string): string | undefined
}

const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/

export function createCatalog(items: readonly CatalogItem[]): Catalog {
  const byId = new Map<string, CatalogItem>()
  for (const it of items) {
    if (!ID.test(it.id)) throw new Error(`catalogue id "${it.id}" must be lower case ASCII letters, digits and hyphens`)
    if (byId.has(it.id)) throw new Error(`catalogue id "${it.id}" is used twice`)
    byId.set(it.id, it)
  }
  const index: Indexed[] = items.map((item, order) => ({
    item,
    order,
    name: fold(item.name).split(' ').filter(Boolean),
    words: [...new Set(item.searchWords.flatMap(w => fold(w).split(' ')).filter(Boolean))],
    loose: [...new Set(item.tags.flatMap(w => fold(w).split(' ')).filter(Boolean))],
    compact: [...new Set([item.name, ...item.searchWords].map(w => fold(w).replace(/ /g, '')))],
  }))
  const engineType = new Map<string, string>()
  for (const it of items) {
    if (it.origin === 'existing' && it.model.kind === 'procedural' && !engineType.has(it.model.builder)) engineType.set(it.model.builder, it.id)
  }

  const tokenScore = (ix: Indexed, q: string): number => {
    let best = 0
    for (const w of ix.name) best = Math.max(best, wordScore(q, w) * 1.0)
    for (const w of ix.words) best = Math.max(best, wordScore(q, w) * 0.9)
    for (const w of ix.loose) best = Math.max(best, wordScore(q, w) * 0.5)
    if (q.length >= 4) {
      for (const c of ix.compact) {
        if (c.startsWith(q)) best = Math.max(best, 70)
        else if (c.includes(q)) best = Math.max(best, 45)
      }
    }
    return best
  }

  const scoreItem = (ix: Indexed, tokens: string[], whole: string): number => {
    let total = 0
    for (const q of tokens) {
      let best = tokenScore(ix, q)
      for (const syn of synonymsOf(q)) best = Math.max(best, tokenScore(ix, syn) * SYNONYM_WEIGHT)
      if (best === 0) return 0
      total += best
    }
    let score = total / tokens.length
    // several words typed that are one word in the catalogue, or the other way round
    if (tokens.length > 1) for (const c of ix.compact) if (c === whole) score = Math.max(score, 95)
    // the query is the item's whole name, or its plural: "stolar" means the chair, not the table that comes with two
    if (ix.compact[0] === whole || (tokens.length === 1 && stem(whole) === stem(ix.compact[0]))) score += 10
    return score
  }

  return {
    items,
    get: id => byId.get(id),
    require(id) {
      const it = byId.get(id)
      if (!it) throw new Error(`no catalogue item "${id}"`)
      return it
    },
    has: id => byId.has(id),
    byCategory: category => items.filter(it => it.category === category),
    sections() {
      return CATALOG_CATEGORIES
        .map(c => ({ id: c.id, name: c.name, items: items.filter(it => it.category === c.id) }))
        .filter(s => s.items.length > 0)
    },
    forRoom(roomType, options = {}) {
      return items
        .filter(it => it.roomTypes.includes(roomType) && !(options.furnitureOnly && it.fixed))
        .map((it, i) => ({ it, i }))
        .sort((a, b) => a.it.tier - b.it.tier || a.i - b.i)
        .map(x => x.it)
    },
    search(query, options = {}) {
      const folded = fold(query)
      const tokens = folded.split(' ').filter(Boolean)
      if (tokens.length === 0) return []
      const whole = tokens.join('')
      const hits: { ix: Indexed; score: number }[] = []
      for (const ix of index) {
        if (options.furnitureOnly && ix.item.fixed) continue
        if (options.outdoor != null && ix.item.outdoor !== options.outdoor) continue
        let score = scoreItem(ix, tokens, whole)
        // typed without a space or hyphen: "tvbänk", "bokhylla hög" as "bokhyllahög"
        if (score === 0 && tokens.length === 1 && whole.length >= 5) {
          for (const c of ix.compact) {
            const allow = whole.length >= 8 ? 2 : 1
            if (editDistance(whole, c, allow) <= allow) score = Math.max(score, 40)
            else if (whole.length >= 6 && c.length > whole.length && editDistance(whole, c.slice(0, whole.length), 1) <= 1) score = Math.max(score, 32)
          }
        }
        if (score <= 0 || (options.minScore != null && score < options.minScore)) continue
        if (options.roomType && ix.item.roomTypes.includes(options.roomType)) score += 6
        score -= (ix.item.tier - 1) * 1.5
        // furniture before fittings when both match: people furnish more often than they rebuild
        if (ix.item.fixed && !options.roomType) score -= 6
        hits.push({ ix, score })
      }
      hits.sort((a, b) => b.score - a.score || a.ix.item.tier - b.ix.item.tier || a.ix.order - b.ix.order)
      return hits.slice(0, options.limit ?? 30).map(h => h.ix.item)
    },
    resolveModel(item) {
      const m = item.model
      const proc = m.kind === 'procedural' ? m : m.placeholder
      const r = resolveBuilder(proc.builder)
      if (!r) return null
      const base = { builder: proc.builder, params: proc.params, ...(r.source === 'catalog' ? { build: r.builder } : {}) }
      if (m.kind === 'gltf') return m.url ? { ...base, source: 'gltf', url: m.url, scale: m.scale } : null
      return { ...base, source: r.source }
    },
    idForEngineType: type => engineType.get(type),
  }
}

/** The product's catalogue. */
export const catalog: Catalog = createCatalog(CATALOG_ITEMS)

export const getItem = (id: string) => catalog.get(id)
export const requireItem = (id: string) => catalog.require(id)
export const itemsByCategory = (category: CatalogCategory) => catalog.byCategory(category)
export const itemsForRoom = (roomType: RoomType, options?: { furnitureOnly?: boolean }) => catalog.forRoom(roomType, options)
export const searchCatalog = (query: string, options?: SearchOptions) => catalog.search(query, options)
