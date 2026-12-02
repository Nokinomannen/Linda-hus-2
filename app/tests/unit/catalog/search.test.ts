// Search as a customer types: Swedish words, plurals, missing dots over letters, typos.
import { describe, expect, test } from 'vitest'
import { catalog, editDistance, fold, searchCatalog, stem } from '../../../src/features/studio/catalog/registry'

const top = (q: string, n = 5, opts?: Parameters<typeof searchCatalog>[1]) => searchCatalog(q, opts).slice(0, n).map(i => i.id)
const first = (q: string, opts?: Parameters<typeof searchCatalog>[1]) => searchCatalog(q, opts)[0]?.id

describe('catalogue search', () => {
  test.each([
    ['soffa', 'soffa-3'],
    ['säng', 'sang-160'],
    ['bokhylla', 'bokhylla'],
    ['tv-bänk', 'tv-bank'],
    ['matbord', 'matbord-4'],
    ['garderob', 'garderob-100'],
    ['skrivbord', 'skrivbord'],
    ['fåtölj', 'fatolj'],
    ['matta', 'matta-200x300'],
    ['nattduksbord', 'nattduksbord'],
    ['byrå', 'byra'],
    ['hatthylla', 'hatthylla'],
    ['kylskåp', 'kyl'],
    ['diskmaskin', 'diskmaskin'],
    ['toalett', 'wc'],
    ['spegel', 'golvspegel'],
    ['gardin', 'gardin'],
    ['piano', 'piano'],
    ['studsmatta', 'studsmatta'],
  ])('"%s" finds %s among the first five', (q, id) => {
    expect(top(q)).toContain(id)
  })

  test('the plain word gives the plain thing first', () => {
    expect(first('soffa')).toMatch(/^soffa-/)
    expect(first('stol')).toBe('stol')
    expect(first('tv')).toMatch(/^tv-/)
    expect(first('lampa')).toMatch(/lampa|plafond/)
    expect(first('bord')).toBeDefined()
    expect(first('hörnsoffa')).toBe('hornsoffa')
    expect(first('golvlampa')).toBe('golvlampa')
    expect(first('dubbelsäng')).toBe('dubbelsang-180')
  })

  test('synonyms people use', () => {
    expect(top('sängbord')).toContain('nattduksbord')
    expect(top('skänk')).toContain('sideboard')
    expect(top('handfat')).toContain('tvattstall')
    expect(top('sovsoffa')).toContain('baddsoffa')
    expect(top('köksbord')).toContain('matbord-4')
    expect(top('klädskåp')).toContain('garderob-100')
    expect(top('trampolin')).toContain('studsmatta')
    expect(top('friggebod')).toContain('forrad-litet')
    expect(top('altan')).toContain('tradack')
    expect(top('teve')).toContain('tv-55')
    expect(top('blomma')).toContain('krukvaxt-stor')
    expect(top('element')).toContain('radiator')
  })

  test('written without å, ä and ö, in capitals, or with spaces and hyphens moved', () => {
    expect(top('sang')).toContain('sang-160')
    expect(top('fatolj')).toContain('fatolj')
    expect(top('BOKHYLLA')).toContain('bokhylla')
    expect(top('tv bänk')).toContain('tv-bank')
    expect(top('tvbänk')).toContain('tv-bank')
    expect(top('tv bank')).toContain('tv-bank')
    expect(top('bok hylla')).toContain('bokhylla')
    expect(top('koksö')).toContain('kokso')
    expect(top('  soffa  ')).toContain('soffa-3')
  })

  test('plural and definite forms', () => {
    expect(top('soffor')).toContain('soffa-3')
    expect(top('soffan')).toContain('soffa-3')
    expect(top('sängar')).toContain('sang-160')
    expect(first('stolar')).toBe('stol')
    expect(top('lampor')).toContain('golvlampa')
    expect(top('mattor')).toContain('matta-200x300')
    expect(top('bokhyllor')).toContain('bokhylla')
    expect(top('bordet').length).toBeGreaterThan(0)
  })

  test('typos: a letter missing, doubled, swapped or wrong', () => {
    expect(top('sofa')).toContain('soffa-3')
    expect(top('bokhyla')).toContain('bokhylla')
    expect(top('gaderob')).toContain('garderob-100')
    expect(top('skirvbord')).toContain('skrivbord')
    expect(top('fotölj')).toContain('fatolj')
    expect(top('tv-benk')).toContain('tv-bank')
    expect(top('nattduksbrod')).toContain('nattduksbord')
    expect(top('matbrod')).toContain('matbord-4')
    expect(top('diskmasin')).toContain('diskmaskin')
  })

  test('while still typing', () => {
    expect(top('sof')).toContain('soffa-3')
    expect(top('bokh')).toContain('bokhylla')
    expect(top('gard').some(id => id.startsWith('garderob') || id === 'gardin')).toBe(true)
    expect(searchCatalog('')).toEqual([])
    expect(searchCatalog('   ')).toEqual([])
    expect(searchCatalog('xyzzyq')).toEqual([])
    // two letters are a start: tvs come before everything that merely begins with tv
    expect(top('tv', 5).every(id => id.startsWith('tv-'))).toBe(true)
  })

  test('a word finds what it means and not its neighbours in the alphabet', () => {
    expect(searchCatalog('matta').every(i => i.tags.includes('matta') || i.id === 'studsmatta')).toBe(true)
    expect(searchCatalog('barn').every(i => i.tags.includes('barn') || i.searchWords.some(w => w.includes('barn')))).toBe(true)
    expect(searchCatalog('spegel').length).toBe(5)
    expect(searchCatalog('sofa').every(i => i.tags.includes('soffa') || i.id.includes('soffa'))).toBe(true)
  })

  test('several words narrow the result', () => {
    expect(first('runt matbord')).toMatch(/^matbord-runt/)
    expect(first('soffa 2-sits')).toBe('soffa-2')
    expect(first('tv vägg')).toMatch(/^tv-\d+-vagg$/)
    expect(top('rund matta')).toContain('matta-rund')
    expect(first('säng 140')).toBe('sang-140')
    expect(searchCatalog('soffa badkar')).toEqual([])
  })

  test('filters: the room first, furniture only, indoors or outdoors', () => {
    expect(first('bord', { roomType: 'office' })).toMatch(/skrivbord/)
    expect(searchCatalog('skåp', { furnitureOnly: true }).every(i => !i.fixed)).toBe(true)
    expect(searchCatalog('skåp').some(i => i.fixed)).toBe(true)
    expect(searchCatalog('soffa', { outdoor: true }).map(i => i.id)).toEqual(['loungesoffa'])
    expect(searchCatalog('soffa', { outdoor: false }).map(i => i.id)).not.toContain('loungesoffa')
    expect(searchCatalog('bord', { limit: 3 }).length).toBe(3)
  })

  test('results are stable: the same query twice gives the same order', () => {
    for (const q of ['soffa', 'bord', 'lampa', 'skåp', 'säng']) expect(top(q, 20)).toEqual(top(q, 20))
  })

  test('every item is found by its own name and by each of its search words', () => {
    for (const it of catalog.items) {
      expect(searchCatalog(it.name, { limit: 12 }).map(i => i.id), it.name).toContain(it.id)
      for (const w of it.searchWords) expect(searchCatalog(w, { limit: 200 }).map(i => i.id), `${it.id}: ${w}`).toContain(it.id)
    }
  })
})

describe('text helpers', () => {
  test('fold, stem and edit distance', () => {
    expect(fold('Tv-bänk  Liten')).toBe('tv bank liten')
    expect(fold('Öronlappsfåtölj')).toBe('oronlappsfatolj')
    expect(stem('soffor')).toBe(stem('soffa'))
    expect(stem('sangar')).toBe(stem('sang'))
    expect(stem('bord')).toBe('bord')
    expect(editDistance('soffa', 'sofa')).toBe(1)
    expect(editDistance('skirvbord', 'skrivbord')).toBe(1)
    expect(editDistance('soffa', 'badkar')).toBeGreaterThan(2)
  })
})
