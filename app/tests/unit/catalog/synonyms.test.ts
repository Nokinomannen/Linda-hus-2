// Family words in the search (E5): a word for one piece also shows the rest of its family, after
// the piece that was named.
import { describe, expect, test } from 'vitest'
import { fold, searchCatalog, SYNONYMS } from '../../../src/features/studio/catalog/registry'

const ids = (q: string) => searchCatalog(q).map(i => i.id)

describe('family words', () => {
  test('bäddsoffa: the sofa bed first, then the other sofas', () => {
    const list = searchCatalog('bäddsoffa')
    expect(list[0].id).toBe('baddsoffa')
    for (const id of ['soffa-2', 'soffa-3', 'hornsoffa']) expect(ids('bäddsoffa')).toContain(id)
    // the family comes after everything that is the word itself
    expect(list.findIndex(i => i.id === 'soffa-3')).toBeGreaterThan(0)
  })

  test('byrå: the chests of drawers first, then other storage', () => {
    const list = ids('byrå')
    expect(list.slice(0, 3).sort()).toEqual(['byra', 'byra-bred', 'byra-hog'])
    for (const id of ['garderob-100', 'sideboard', 'bokhylla']) expect(list).toContain(id)
    expect(ids('byrån')).toContain('sideboard')
  })

  test('matbord: the dining tables first, then other tables', () => {
    const list = ids('matbord')
    expect(list[0]).toMatch(/^matbord-/)
    for (const id of ['soffbord', 'skrivbord']) expect(list).toContain(id)
    expect(list.indexOf('soffbord')).toBeGreaterThan(list.indexOf('matbord-6'))
  })

  test('taklampa finds the ceiling lamps, blomma the plants', () => {
    expect(ids('taklampa')).toEqual(expect.arrayContaining(['pendellampa', 'plafond']))
    expect(ids('blomma')).toContain('krukvaxt-liten')
  })

  test('the table is folded words that lead to words the catalogue has', () => {
    for (const [k, v] of Object.entries(SYNONYMS)) {
      expect(fold(k), k).toBe(k)
      for (const w of v) {
        expect(fold(w), w).toBe(w)
        expect(searchCatalog(w).length, `${k} -> ${w}`).toBeGreaterThan(0)
      }
    }
  })
})
