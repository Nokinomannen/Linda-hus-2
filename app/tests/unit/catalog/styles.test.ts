// Style presets are data: complete for every room type, with our own named colours.
import { describe, expect, test } from 'vitest'
import { catalog } from '../../../src/features/studio/catalog/registry'
import { COLOUR_DISCLAIMER, FLOORS, getStyle, lookFor, PALETTE, PALETTE_LIST, STYLE_IDS, STYLE_LIST, STYLES, surfacesFor } from '../../../src/features/studio/catalog/styles'
import { ROOM_TYPES, type StyleRole } from '../../../src/features/studio/catalog/types'

const HEX = /^#[0-9a-f]{6}$/
const ROLES: StyleRole[] = ['seating', 'bed', 'rug', 'curtain', 'accent', 'shade', 'lamp', 'pot', 'art', 'towel', 'outdoor']
/** The engine's floor surfaces and four wood finishes: a style must be drawable today. */
const ENGINE_FLOORS = ['parquet-oak', 'tile-floor', 'concrete', 'deck-wood', 'stone-floor', 'cement-tile', 'terrazzo', 'tile-checker', 'palladiana']
const ENGINE_WOODS = ['ek', 'valnöt', 'vitlack', 'svart']
const ENGINE_METALS = ['brass', 'blackSteel', 'chrome', 'steel']

describe('the palette', () => {
  test('own Swedish names, valid hex, no two colours alike, no colour-system codes', () => {
    expect(PALETTE_LIST.length).toBeGreaterThanOrEqual(36)
    expect(new Set(PALETTE_LIST.map(c => c.name)).size).toBe(PALETTE_LIST.length)
    expect(new Set(PALETTE_LIST.map(c => c.hex)).size).toBe(PALETTE_LIST.length)
    for (const [key, c] of Object.entries(PALETTE)) {
      expect(c.hex, key).toMatch(HEX)
      expect(key).toMatch(/^[a-z]+$/)
      // a name, not a code: no digits, nothing that looks like NCS (S 0502-Y) or RAL
      expect(c.name, key).toMatch(/^[A-ZÅÄÖ][a-zåäöé]+$/)
      expect(c.name).not.toMatch(/NCS|RAL|\d/)
    }
    expect(COLOUR_DISCLAIMER).toMatch(/skärmen/)
    expect(COLOUR_DISCLAIMER).not.toMatch(/[—–]/)
  })
})

describe('the six styles', () => {
  test('are the six that were asked for', () => {
    expect(STYLE_LIST.map(s => s.name)).toEqual(['Skandinaviskt ljust', 'Modernt', 'Klassiskt', 'Lantligt', 'Färgstarkt', 'Italienskt lantligt'])
    expect(STYLE_IDS.length).toBe(6)
    expect(getStyle('lantligt')).toBe(STYLES.lantligt)
    expect(getStyle('finns-inte')).toBeUndefined()
  })

  test.each(STYLE_LIST.map(s => [s.id, s] as const))('%s is complete', (_id, s) => {
    expect(s.description.length).toBeGreaterThan(20)
    expect(s.description).not.toMatch(/[—–]/)
    expect(s.description.trim()).toMatch(/\.$/)
    for (const t of ROOM_TYPES) {
      expect(s.walls[t].hex, `${t} wall`).toMatch(HEX)
      expect(s.walls[t].name.length).toBeGreaterThan(2)
      expect(ENGINE_FLOORS, `${t} floor`).toContain(s.floors[t].surface)
      expect(s.floors[t].tint).toMatch(HEX)
      expect(FLOORS[s.floors[t].id]).toBe(s.floors[t])
    }
    // wet rooms get a floor that takes water
    for (const t of ['bathroom', 'wc', 'laundry'] as const) expect(s.floors[t].surface).toBe('tile-floor')
    expect(ENGINE_WOODS).toContain(s.wood.finish)
    expect(ENGINE_METALS).toContain(s.metal.material)
    expect(s.metal.hex).toMatch(HEX)
    for (const role of ROLES) {
      expect(s.colours[role].length, role).toBeGreaterThanOrEqual(2)
      for (const c of s.colours[role]) expect(c.hex, `${role} ${c.name}`).toMatch(HEX)
    }
    for (const part of [s.kitchen.fronts, s.kitchen.benchtop]) expect(part === 'ek' || HEX.test(part.hex)).toBe(true)
  })

  test('the styles really differ from each other', () => {
    const signature = (id: (typeof STYLE_IDS)[number]) => {
      const s = STYLES[id]
      return [s.walls.living.hex, s.walls.bedroom.hex, s.floors.living.id, s.wood.finish, s.colours.seating[0].hex, s.metal.material].join('|')
    }
    expect(new Set(STYLE_IDS.map(signature)).size).toBe(6)
    // light means light: the Scandinavian walls are near white, the colourful living room is not
    const lum = (hex: string) => (parseInt(hex.slice(1, 3), 16) * 299 + parseInt(hex.slice(3, 5), 16) * 587 + parseInt(hex.slice(5, 7), 16) * 114) / 1000
    for (const t of ROOM_TYPES) expect(lum(STYLES['skandinaviskt-ljust'].walls[t].hex), t).toBeGreaterThan(200)
    expect(lum(STYLES.fargstarkt.walls.living.hex)).toBeLessThan(140)
    expect(STYLES.modernt.wood.finish).toBe('svart')
    expect(STYLES.klassiskt.wood.finish).toBe('valnöt')
    expect(STYLES.lantligt.wood.finish).toBe('vitlack')
  })

  test('Italienskt lantligt: warm wood, linen and terracotta, lime plaster and cotto, laid only on request', () => {
    const s = STYLES['italienskt-lantligt']
    expect(s.wood.finish).toBe('valnöt')
    expect(s.colours.seating.map(c => c.name)).toContain('Linne')
    expect(s.colours.accent.map(c => c.name)).toContain('Terrakotta')
    expect(s.walls.living).toBe(PALETTE.kalkputs)
    expect(s.floors.living).toBe(FLOORS.cotto)
    expect(s.floors.kitchen.name).toBe('Cotto')
    expect(s.floors.bedroom).toBe(FLOORS.kalksten)
    // cotto is drawn in its own burnt clay, not in the grey of the tile surface
    expect(FLOORS.cotto.tone).toBe(true)
    expect(s.surfacesOnRequest).toBe(true)
    // the other styles lay their surfaces with the furniture, as before
    for (const id of STYLE_IDS) if (id !== 'italienskt-lantligt') expect(STYLES[id].surfacesOnRequest, id).toBeFalsy()
    expect(s.description).toMatch(/Umbrien/)
  })
})

describe('a style applied', () => {
  test('to a catalogue item: fabric or paint from the style, wood where the item has wood', () => {
    const s = STYLES.klassiskt
    const sofa = lookFor(s, catalog.require('soffa-3'))
    expect(sofa).toEqual({ colour: s.colours.seating[0].hex, colourName: s.colours.seating[0].name, finish: 'valnöt' })
    expect(lookFor(s, catalog.require('soffa-3'), 1).colour).toBe(s.colours.seating[1].hex)
    expect(lookFor(s, catalog.require('soffa-3'), -1).colour).toBe(s.colours.seating[s.colours.seating.length - 1].hex)
    expect(lookFor(s, catalog.require('bokhylla'))).toEqual({ finish: 'valnöt' })
    expect(lookFor(s, catalog.require('tv-55'))).toEqual({})
    expect(lookFor(s, catalog.require('krukvaxt-stor')).colour).toBe(s.colours.pot[0].hex)
    // every item with a style role has a colour slot for it, in every style
    for (const st of STYLE_LIST) for (const it of catalog.items) {
      const look = lookFor(st, it, 3)
      if (it.styleRole && (it.looks.includes('fabric') || it.looks.includes('paint'))) expect(look.colour, `${st.id} ${it.id}`).toMatch(HEX)
      else expect(look.colour).toBeUndefined()
    }
  })

  test('to a home: paint and floor per room, and the kitchen fronts', () => {
    const out = surfacesFor(STYLES.lantligt, [{ id: 'a', type: 'kitchen' }, { id: 'b', type: 'bathroom' }, { id: 'c', type: 'bedroom' }])
    expect(out.styleId).toBe('lantligt')
    expect(out.rooms.map(r => r.roomId)).toEqual(['a', 'b', 'c'])
    expect(out.rooms[0].wall.name).toBe('Salvia')
    expect(out.rooms[1].floor.surface).toBe('tile-floor')
    expect(out.kitchen).toEqual({ fronts: PALETTE.salvia.hex, benchtop: 'ek' })
    expect(out.wood).toBe('vitlack')
    expect(out.metal).toBe('blackSteel')
  })
})
