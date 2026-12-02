// The colour and floor palettes: every floor has a swatch, the south gets its own colours, and a
// new floor surface keeps the tone the floor has today.
import { describe, expect, test } from 'vitest'
import { emptyState } from '../../../src/engine/building'
import { FACADE_PRESETS, FLOOR_SURFACES, FLOOR_SWATCH, HOUSE_COLOURS, palettesFor, setFloorSurface, WALL_PAINTS } from '../../../src/engine/palettes'

const hex = /^#[0-9a-f]{6}$/i

describe('palettes', () => {
  test('every floor surface has a colour of its own, in both regions', () => {
    for (const f of FLOOR_SURFACES) expect(FLOOR_SWATCH[f.v], f.v).toMatch(hex)
    for (const p of [palettesFor(), palettesFor('south')]) for (const f of p.floors) expect(p.floorSwatch[f.v], f.v).toMatch(hex)
  })

  test('other regions keep the old palettes, so the product samples do not change', () => {
    const p = palettesFor()
    expect(p.walls).toBe(WALL_PAINTS)
    expect(p.facade).toBe(FACADE_PRESETS)
    expect(p.house).toBe(HOUSE_COLOURS)
    expect(p.floors).toBe(FLOOR_SURFACES)
  })

  test('the south has Umbrian walls and facades, shutter green and no Falu red or decking inside', () => {
    const p = palettesFor('south')
    const names = (xs: { label: string }[]) => xs.map(x => x.label)
    expect(names(p.walls)).toEqual(expect.arrayContaining(['Kalkputs', 'Travertin', 'Terrakotta', 'Ockra', 'Salvia', 'Ljus sten']))
    expect(names(p.facade)).toEqual(expect.arrayContaining(['Ljus puts', 'Terrakotta', 'Ockra', 'Travertin']))
    expect(names(p.house)).toContain('Fönsterluckegrönt')
    expect([...names(p.walls), ...names(p.facade), ...names(p.house)]).not.toContain('Falu rödfärg')
    expect(p.floors.map(f => f.v)).not.toContain('deck-wood')
    expect(names(p.floors)).toEqual(expect.arrayContaining(['Stenplattor', 'Cementplattor', 'Terrazzo', 'Rutigt golv', 'Marmorbitar']))
  })

  test('setFloorSurface gives a room floor the colour of the swatch she tapped', () => {
    const s = emptyState()
    s.materials['floor:Bottenvåning:Matsal'] = 'palladiana'
    s.materials['floor-colour:Bottenvåning:Matsal'] = '#C68A77'
    setFloorSurface(s, 'floor:Bottenvåning:Matsal', 'terrazzo')
    expect(s.materials['floor:Bottenvåning:Matsal']).toBe('terrazzo')
    expect(s.materials['floor-colour:Bottenvåning:Matsal']).toBe(FLOOR_SWATCH.terrazzo)
  })

  test('a room that showed the floor of its level does not take the level\'s tone onto its new surface', () => {
    const s = emptyState()
    s.materials['floor:Bottenvåning'] = 'stone-floor'
    s.materials['floor-colour:Bottenvåning'] = '#E3D7BF'
    setFloorSurface(s, 'floor:Bottenvåning:Vardagsrum', 'parquet-oak')
    expect(s.materials['floor:Bottenvåning:Vardagsrum']).toBe('parquet-oak')
    expect(s.materials['floor-colour:Bottenvåning:Vardagsrum']).toBe(FLOOR_SWATCH['parquet-oak'])
    // the level keeps its own surface and tone
    expect(s.materials['floor-colour:Bottenvåning']).toBe('#E3D7BF')
    setFloorSurface(s, 'floor:Bottenvåning', 'terrazzo')
    expect(s.materials['floor:Bottenvåning']).toBe('terrazzo')
    expect(s.materials['floor-colour:Bottenvåning']).toBe(FLOOR_SWATCH.terrazzo)
  })
})
