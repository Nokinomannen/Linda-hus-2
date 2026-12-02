// "Sök möbel" in the house build: the catalogue's own search (which already folds å, ä, ö and
// knows the families of a word), plus the everyday words she might use for a kind of piece:
// "bädd" or "sovplats" for a bed, "sittplats" for a chair, "belysning" for a lamp. The family the
// word stands for comes first, then whatever the word itself finds. Only loose indoor furniture.
import { catalog, type CatalogItem, type RoomType } from '../catalog'
import { fold, stem } from '../catalog/registry'
import { offered } from './groups'

/** Folded words and the catalogue words they stand for, in the order she is shown them. */
export const HOUSE_SYNONYMS: Readonly<Record<string, readonly string[]>> = {
  sang: ['säng'], badd: ['säng'], sovplats: ['säng'], sangplats: ['säng'],
  soffa: ['soffa'], soffan: ['soffa'], soffor: ['soffa'], sittsoffa: ['soffa'],
  lampa: ['lampa'], lampor: ['lampa'], belysning: ['lampa'], ljus: ['lampa'],
  bord: ['bord'], matbord: ['matbord', 'bord'],
  stol: ['stol'], stolar: ['stol'], sittplats: ['stol', 'fåtölj', 'soffa'], sitta: ['stol', 'fåtölj', 'soffa'],
  hylla: ['hylla'], forvaring: ['byrå', 'hylla', 'skåp'], blomma: ['växt'], blommor: ['växt'],
}

/** The least score (catalog search) of a match shown when there are good ones: the word in the name, or a word the piece is known by. */
const GOOD_MATCH = 50

/** The words a typed word stands for, by the word or its light stem ("bäddar" is "bädd"). */
export function synonymsOf(word: string): readonly string[] {
  const w = fold(word)
  return HOUSE_SYNONYMS[w] ?? HOUSE_SYNONYMS[stem(w)] ?? []
}

/** What "Sök möbel" shows for a query: the family first, then the word's own finds, each once. */
export function searchFurniture(query: string, opts: { roomType?: RoomType; limit?: number } = {}): CatalogItem[] {
  const q = query.trim()
  if (!q) return []
  const limit = opts.limit ?? 24
  // only good matches (the word in the name, or a word the piece is known by): a loose word or a
  // far spelling ("pall" for a sofa) is left out, unless nothing better is found
  const run = (text: string, minScore: number) => catalog.search(text, { roomType: opts.roomType, furnitureOnly: true, outdoor: false, limit: 40, minScore }).filter(offered)
  const words = fold(q).split(' ').filter(Boolean)
  // one word she typed that stands for a family: that family first
  const family = words.length === 1 ? synonymsOf(words[0]) : []
  const collect = (minScore: number) => {
    const out: CatalogItem[] = []
    const seen = new Set<string>()
    for (const list of [...family.map(f => run(f, minScore)), run(q, minScore)]) for (const it of list) if (!seen.has(it.id)) { seen.add(it.id); out.push(it) }
    return out
  }
  const good = collect(GOOD_MATCH)
  return (good.length ? good : collect(0)).slice(0, limit)
}
