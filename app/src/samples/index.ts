// The sample projects that ship with the app. Each is loaded on demand. All are invented or
// anonymised: see the README in exempelhus/.
//
// lagenhet-3rok/ and enplansvilla/ next to this file are regression input for the unit tests
// (tools/build-samples.ts makes them). They are not listed here, so no build carries them.
//
// fyraplan/ is the synthetic four-level test house (tools/build-fyraplan.ts): basement, raised
// ground floor, an upper floor inside a steep roof with dormers, an attic and three stairs. It is
// listed so that it can be opened with "?hus=fyraplan", but it is never the house the app opens.
import type { HouseProject } from '../core/model'

export interface SampleInfo {
  id: 'huset' | 'flygeln' | 'exempelhus' | 'fyraplan'
  /** shown to the customer */
  name: string
  description: string
  load: () => Promise<HouseProject>
}

const asProject = (m: { default: unknown }) => structuredClone(m.default) as HouseProject

export const SAMPLES: SampleInfo[] = [
  {
    // huvudhuset, byggt från annonsens planritningar och foton (tools/build-hus.ts)
    id: 'huset',
    name: 'Huset',
    description: 'Kalkstenshuset i ett och ett halvt plan med frontespis, sex rum och kök.',
    load: () => import('./huset/project.json').then(asProject),
  },
  {
    // flygeln på samma tomt, med sovloft (tools/build-hus.ts)
    id: 'flygeln',
    name: 'Flygeln',
    description: 'Flygeln med kök, allrum, badrum och sovloft.',
    load: () => import('./flygeln/project.json').then(asProject),
  },
  {
    id: 'exempelhus',
    name: 'Exempelhuset',
    description: 'Villa i ett och ett halvt plan med takkupa, balkong och tomt.',
    load: () => import('./exempelhus/project.json').then(asProject),
  },
  {
    id: 'fyraplan',
    name: 'Fyraplanshuset',
    description: 'Påhittat testhus i fyra plan: källare, två våningar under ett brant tak med kupor och en vind.',
    load: () => import('./fyraplan/project.json').then(asProject),
  },
]

export const sampleById = (id: string): SampleInfo | undefined => SAMPLES.find(s => s.id === id)
