// "Måla huset utanpå" (Hela huset › Ute, spec 2.6): the paint dock with the outside's tabs,
// Fasaden, Taket, Fönster och dörrar, Hängrännor och stuprör and, where the house has a choice of
// front door, Ytterdörren. Every swatch changes the whole of what its tab names at once, with
// Ångra in the message: there is no question first (the old "Ja, ändra / Avbryt" is gone). Once
// she has tapped a window or a door of the house, "Bara det här fönstret" (or "Bara den här
// dörren") comes up: pressed, the swatches paint only that one. "Som förut" is the first swatch.
import type { ReactNode } from 'react'
import type { Building } from '../../../engine/building'
import { colourWord, FACADE_COLOURS, FRAME_COLOURS, GUTTER_COLOURS, nameOf, ROOF_COLOURS, type Agree, type Named } from './colourNames'
import { BEFORE, PaintDock } from './PaintDock'
import hs from './house.module.css'

export type OutsideTab = 'facade' | 'roof' | 'frames' | 'gutters' | 'door'

/** The material each tab paints, its row of colours and how the message says it. */
const ROWS: Record<Exclude<OutsideTab, 'door'>, { key: string; label: string; list: Named[]; agree: Agree; said: (c: string) => string; back: string }> = {
  facade: { key: 'facade', label: 'Fasaden', list: FACADE_COLOURS, agree: 'en', said: c => `Fasaden är nu ${c}.`, back: 'Fasaden är som förut.' },
  roof: { key: 'roof', label: 'Taket', list: ROOF_COLOURS, agree: 'ett', said: c => `Taket är nu ${c}.`, back: 'Taket är som förut.' },
  frames: { key: 'frames', label: 'Fönster och dörrar', list: FRAME_COLOURS, agree: 'plural', said: c => `Alla fönster och dörrar är nu ${c}.`, back: 'Fönstren och dörrarna är som förut.' },
  gutters: { key: 'gutters', label: 'Hängrännor och stuprör', list: GUTTER_COLOURS, agree: 'plural', said: c => `Hängrännorna och stuprören är nu ${c}.`, back: 'Hängrännorna och stuprören är som förut.' },
}

/** A window or a door she tapped: which, its colour now and today, and whether only it is painted. */
export interface PickedOpening { door: boolean; colour: string; today: string; only: boolean; setOnly: (v: boolean) => void }

export function OutsidePaint({ b, tab, onTab, onPaint, onBefore, today, onDone, portrait, onHeight, door, picked }: {
  b: Building
  tab: OutsideTab
  onTab: (t: OutsideTab) => void
  /** paints one material of the outside, or the picked opening (key 'opening'), one undo step, and says what changed */
  onPaint: (key: string, colour: string, said: string) => void
  /** "Som förut": the material (or the picked opening) as it is today */
  onBefore: (key: string, said: string) => void
  /** the outside's colours today, by material key, and whether each is as today now */
  today: (key: string) => { colour: string; pattern?: string; now: boolean }
  onDone: () => void
  portrait: boolean
  onHeight?: (px: number) => void
  /** Ytterdörren's choice (one door or two), when the house has one */
  door?: ReactNode
  picked?: PickedOpening | null
}) {
  const tabs = [
    ...(Object.keys(ROWS) as (keyof typeof ROWS)[]).map(id => ({ id, label: ROWS[id].label })),
    ...(door ? [{ id: 'door', label: 'Ytterdörren' }] : []),
  ]
  const row = tab === 'door' ? null : ROWS[tab]
  const one = row?.key === 'frames' && picked?.only ? picked : null
  const now = one ? one.colour : row ? (b.materials[row.key] as string | undefined) : undefined
  const named = row ? nameOf(row.list, now) : null
  const t: { colour: string; pattern?: string; now: boolean } | null = row ? (one ? { colour: one.today, now: one.colour.toLowerCase() === one.today.toLowerCase() } : today(row.key)) : null
  const thing = picked?.door ? 'Dörren' : 'Fönstret'
  const extra = row?.key === 'frames' && picked ? (
    <button type="button" id="paint-one" className={`${hs.btn} ${hs.quiet}`} aria-pressed={picked.only} onClick={() => picked.setOnly(!picked.only)}>
      {picked.door ? 'Bara den här dörren' : 'Bara det här fönstret'}
    </button>
  ) : null
  return (
    <PaintDock id="outside-dock" title="Måla huset" tabs={tabs} tab={tab} onTab={x => onTab(x as OutsideTab)} portrait={portrait} onHeight={onHeight} onDone={onDone}
      options={row ? row.list.map(x => ({ key: x.name, name: x.name, swatch: x.c })) : []} value={named} extra={extra}
      before={t ? { swatch: t.colour, pattern: t.pattern, now: t.now } : undefined}
      onPick={name => {
        if (!row) return
        if (name === BEFORE) { onBefore(one ? 'opening' : row.key, one ? `${thing} är som förut.` : row.back); return }
        const x = row.list.find(y => y.name === name)
        if (!x) return
        if (one) onPaint('opening', x.c, `${thing} är nu ${colourWord(x.name, picked?.door ? 'en' : 'ett')}.`)
        else onPaint(row.key, x.c, row.said(colourWord(x.name, row.agree)))
      }}
      body={tab === 'door' ? door : undefined} />
  )
}
