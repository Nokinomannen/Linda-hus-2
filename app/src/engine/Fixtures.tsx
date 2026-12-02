/**
 * Fast inredning och möbler: the house's fittings and furniture as low-poly parametric models,
 * driven by the items in data/fixtures.json.
 *
 * Every item is modelled in its own frame: origin at the centre of its footprint at its bottom,
 * x across its width (size[0]), y up, and +z towards its front (door fronts, the side you sit or
 * lie on), depth size[1]. The item's group sits at `at` (three.js x = plot x, z = −plot y), at
 * floor level + elevation, turned by rotation_deg counter-clockwise seen from above. So with
 * rotation 0 the front faces plot −y.
 *
 * Cost: each item is merged into one geometry per material, so it is 2–7 draw calls, and items
 * with the same shape share one geometry through a ref-counted cache. Materials are shared by
 * every item; the selected item swaps to tinted twins and gets an outline box.
 *
 * Items that touch cooperate, so drawing-derived data looks right without hand-tuning:
 * - a diskho, spishäll, diskmaskin, under-counter ugn/kyl/frys or tvättmaskin standing inside a
 *   bänkskåp, köksö or tvättbänk aligns to that bench's worktop and front line; the bench cuts the
 *   sink hole in its worktop and leaves its own fronts out where the appliance sits;
 * - a köksö draws its own sink, hob and integrated dishwasher only when no such item is on it;
 * - a torktumlare overlapping a tvättmaskin (or two machines in the same spot) is stacked;
 * - a braskamin gets a flue to the ceiling unless a separate rökrör item runs from it;
 * - kyl, frys and ugn named "i högskåp"/"integrerad" (or a tall ugn) become tall cabinets.
 *
 * Appearance chosen in a variant (item color and finish, the kitchen's fronts and benchtop) swaps
 * materials when drawing, so the cached geometry is reused. Pantry shelving (type skafferi) is cut
 * back under a sloping ceiling: shelves stop where less than 0.15 m is left above them.
 */
import type { RoomType } from '../core/model/types'
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type JSX } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { shadowCasters } from './lighting'
import { Line } from '@react-three/drei'
import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { markOutdoor, surfaceMaterial, type Surface } from './textures'
import { catalog, fadesAsTree, NEW_BUILDERS } from '../features/studio/catalog'
import { anchorWhole, fadeTrees, TREE_ANCHOR } from './treeFade'

type P2 = [number, number]
type V3 = [number, number, number]
type Range = readonly [number, number]

// ---------------------------------------------------------------------------------------------
// Data shape
// ---------------------------------------------------------------------------------------------

export type FixtureType =
  | 'bänkskåp' | 'högskåp' | 'väggskåp' | 'köksö' | 'diskho' | 'spishäll' | 'ugn' | 'kyl' | 'frys'
  | 'diskmaskin' | 'fläkt' | 'wc' | 'tvättställ' | 'dusch' | 'badkar' | 'tvättmaskin' | 'torktumlare'
  | 'värmepump' | 'tvättbänk' | 'garderob' | 'hylla' | 'braskamin' | 'säng' | 'soffa' | 'fåtölj'
  | 'bord' | 'stol' | 'matta' | 'övrigt'
  | 'hörnsoffa' | 'puff' | 'soffbord' | 'tv-bänk' | 'tv' | 'sideboard' | 'golvlampa' | 'krukväxt'
  | 'matbord-runt' | 'barstol' | 'pendellampa' | 'dubbelsäng' | 'enkelsäng' | 'nattduksbord' | 'byrå'
  | 'skrivbord' | 'kontorsstol' | 'spegel' | 'bordslampa' | 'skohylla' | 'klädkrokar' | 'hallbänk'
  | 'spegelskåp' | 'handdukstork' | 'tavla' | 'gardin' | 'matta-rund' | 'skafferi' | 'lampa'
  // outdoors (engine/garden.ts places them on the plot)
  | 'förråd-stort' | 'förråd-litet' | 'cykelställ' | 'sophus-2' | 'sophus-3' | 'sophus-4' | 'trädäck' | 'plattor'
  | 'plank' | 'buske' | 'träd-litet' | 'träd-stort' | 'planteringslåda' | 'loungesoffa' | 'matgrupp-ute' | 'solstolar'
  | 'parasoll' | 'grill' | 'bil'

export interface FixtureItem {
  id: string
  floor: string
  /** one of FixtureType; unknown strings are drawn as 'övrigt' */
  type: FixtureType | (string & {})
  name: string
  room: string
  /** what the room it stands in is for (a RoomType of the model), when known: decides the kitchen look and wet-room details */
  roomType?: RoomType
  /** centre of the footprint, plot metres */
  at: [number, number]
  /** [width along local x, depth along local front–back] */
  size: [number, number]
  rotation_deg: number
  height: number
  /** bottom above the floor's finished floor level */
  elevation: number
  furniture: boolean
  status: string
  note?: string
  /** 'rund' for round items (tables); size is then [diameter, diameter] */
  shape?: string
  /** appearance chosen in a variant: fabric or paint colour (#rrggbb) and wood finish (WOOD_FINISHES) */
  color?: string
  finish?: string
  /** type skafferi: shelf tops above the floor, spans in local x, board thickness */
  shelves?: number[]
  shelf_spans?: [number, number][]
  board_thickness?: number
  /** type lampa: light output, as data; the 3D lamp glows but casts no light */
  light?: { lumen: number; kelvin: number }
  addition?: boolean
  /** product page the item was taken from (Lägg till från länk) */
  link?: string
  /** outdoor fences and screens: 'spjäl', 'plank' or 'nät'; ivy: covered in murgröna */
  style?: string
  ivy?: boolean
  /** the catalogue row the item came from (features/studio/catalog); `type` is then that row's builder */
  catalogId?: string
  /** who placed it, and the free data kept with it in the design (FurnitureItem.placedBy and params) */
  placedBy?: 'user' | 'ai' | 'link' | 'drawing'
  params?: Record<string, unknown>
}

export type Category = 'Vardagsrum' | 'Kök och matplats' | 'Sovrum' | 'Hall' | 'Badrum' | 'Övrigt' | 'Fast inredning' | 'Trädgård'
export type Look = 'fabric' | 'wood' | 'paint'

export interface FixtureDefault {
  label: string
  size: [number, number]
  height: number
  elevation: number
  furniture: boolean
  category: Category
  /** which appearance choices the item offers: fabric colour, wood finish, paint colour */
  look?: Look[]
  shape?: string
}

/** Typical Swedish dimensions per type, for the "add item" palette. */
export const FIXTURE_DEFAULTS: Record<FixtureType, FixtureDefault> = {
  bänkskåp: { label: 'Bänkskåp', size: [0.6, 0.6], height: 0.9, elevation: 0, furniture: false, category: 'Fast inredning' },
  högskåp: { label: 'Högskåp', size: [0.6, 0.6], height: 2.1, elevation: 0, furniture: false, category: 'Fast inredning' },
  väggskåp: { label: 'Väggskåp', size: [0.6, 0.35], height: 0.7, elevation: 1.4, furniture: false, category: 'Fast inredning' },
  köksö: { label: 'Köksö', size: [3.0, 1.2], height: 0.9, elevation: 0, furniture: false, category: 'Fast inredning' },
  diskho: { label: 'Diskho', size: [0.6, 0.6], height: 0.9, elevation: 0, furniture: false, category: 'Fast inredning' },
  spishäll: { label: 'Spishäll (induktion)', size: [0.6, 0.6], height: 0.9, elevation: 0, furniture: false, category: 'Fast inredning' },
  ugn: { label: 'Ugn', size: [0.6, 0.6], height: 0.595, elevation: 0.25, furniture: false, category: 'Fast inredning' },
  kyl: { label: 'Kylskåp', size: [0.6, 0.65], height: 1.85, elevation: 0, furniture: false, category: 'Fast inredning' },
  frys: { label: 'Frysskåp', size: [0.6, 0.65], height: 1.85, elevation: 0, furniture: false, category: 'Fast inredning' },
  diskmaskin: { label: 'Diskmaskin', size: [0.6, 0.6], height: 0.9, elevation: 0, furniture: false, category: 'Fast inredning' },
  fläkt: { label: 'Köksfläkt', size: [0.6, 0.5], height: 0.5, elevation: 1.55, furniture: false, category: 'Fast inredning' },
  wc: { label: 'WC-stol', size: [0.37, 0.62], height: 0.8, elevation: 0, furniture: false, category: 'Fast inredning' },
  tvättställ: { label: 'Tvättställ', size: [0.6, 0.45], height: 0.85, elevation: 0, furniture: false, category: 'Fast inredning' },
  dusch: { label: 'Dusch', size: [0.9, 0.9], height: 2.0, elevation: 0, furniture: false, category: 'Fast inredning' },
  badkar: { label: 'Badkar', size: [1.7, 0.75], height: 0.56, elevation: 0, furniture: false, category: 'Fast inredning' },
  tvättmaskin: { label: 'Tvättmaskin', size: [0.6, 0.6], height: 0.85, elevation: 0, furniture: false, category: 'Fast inredning' },
  torktumlare: { label: 'Torktumlare', size: [0.6, 0.6], height: 0.85, elevation: 0, furniture: false, category: 'Fast inredning' },
  värmepump: { label: 'Värmepump', size: [0.6, 0.62], height: 1.8, elevation: 0, furniture: false, category: 'Fast inredning' },
  tvättbänk: { label: 'Tvättbänk', size: [1.2, 0.6], height: 0.9, elevation: 0, furniture: false, category: 'Fast inredning' },
  garderob: { label: 'Garderob', size: [1.0, 0.6], height: 2.1, elevation: 0, furniture: false, category: 'Fast inredning' },
  braskamin: { label: 'Braskamin', size: [0.5, 0.45], height: 1.1, elevation: 0, furniture: false, category: 'Fast inredning' },
  skafferi: { label: 'Skafferihyllor', size: [0.9, 0.3], height: 1.7, elevation: 0, furniture: false, category: 'Fast inredning' },
  lampa: { label: 'Vägglampa', size: [0.25, 0.08], height: 0.08, elevation: 2.1, furniture: false, category: 'Fast inredning' },
  övrigt: { label: 'Låda (övrigt)', size: [0.5, 0.5], height: 0.5, elevation: 0, furniture: false, category: 'Fast inredning' },

  soffa: { label: 'Soffa', size: [2.2, 0.9], height: 0.8, elevation: 0, furniture: true, category: 'Vardagsrum', look: ['fabric', 'wood'] },
  hörnsoffa: { label: 'Hörnsoffa', size: [2.7, 1.6], height: 0.8, elevation: 0, furniture: true, category: 'Vardagsrum', look: ['fabric', 'wood'] },
  fåtölj: { label: 'Fåtölj', size: [0.8, 0.82], height: 0.8, elevation: 0, furniture: true, category: 'Vardagsrum', look: ['fabric', 'wood'] },
  puff: { label: 'Puff', size: [0.5, 0.5], height: 0.42, elevation: 0, furniture: true, category: 'Vardagsrum', look: ['fabric'], shape: 'rund' },
  soffbord: { label: 'Soffbord', size: [1.2, 0.6], height: 0.42, elevation: 0, furniture: true, category: 'Vardagsrum', look: ['wood'] },
  'tv-bänk': { label: 'Tv-bänk', size: [1.8, 0.42], height: 0.45, elevation: 0, furniture: true, category: 'Vardagsrum', look: ['wood'] },
  tv: { label: 'Tv 55 tum', size: [1.24, 0.24], height: 0.78, elevation: 0.45, furniture: true, category: 'Vardagsrum' },
  sideboard: { label: 'Sideboard', size: [1.6, 0.45], height: 0.75, elevation: 0, furniture: true, category: 'Vardagsrum', look: ['wood'] },
  hylla: { label: 'Bokhylla', size: [0.8, 0.3], height: 1.8, elevation: 0, furniture: true, category: 'Vardagsrum', look: ['wood'] },
  golvlampa: { label: 'Golvlampa', size: [0.4, 0.4], height: 1.6, elevation: 0, furniture: true, category: 'Vardagsrum', look: ['fabric'] },
  krukväxt: { label: 'Krukväxt', size: [0.5, 0.5], height: 1.2, elevation: 0, furniture: true, category: 'Vardagsrum', look: ['paint'] },
  matta: { label: 'Matta', size: [2.0, 3.0], height: 0.012, elevation: 0, furniture: true, category: 'Vardagsrum', look: ['fabric'] },

  bord: { label: 'Matbord', size: [1.8, 0.9], height: 0.74, elevation: 0, furniture: true, category: 'Kök och matplats', look: ['wood'] },
  'matbord-runt': { label: 'Runt matbord', size: [1.2, 1.2], height: 0.74, elevation: 0, furniture: true, category: 'Kök och matplats', look: ['wood'], shape: 'rund' },
  stol: { label: 'Stol', size: [0.45, 0.5], height: 0.82, elevation: 0, furniture: true, category: 'Kök och matplats', look: ['wood'] },
  barstol: { label: 'Barstol', size: [0.42, 0.42], height: 0.66, elevation: 0, furniture: true, category: 'Kök och matplats', look: ['wood'] },
  pendellampa: { label: 'Pendellampa', size: [0.38, 0.38], height: 0.3, elevation: 1.55, furniture: true, category: 'Kök och matplats', look: ['paint'], shape: 'rund' },

  dubbelsäng: { label: 'Dubbelsäng 180', size: [1.8, 2.05], height: 0.5, elevation: 0, furniture: true, category: 'Sovrum', look: ['fabric', 'wood'] },
  säng: { label: 'Säng 160', size: [1.6, 2.05], height: 0.5, elevation: 0, furniture: true, category: 'Sovrum', look: ['fabric', 'wood'] },
  enkelsäng: { label: 'Enkelsäng 90', size: [0.9, 2.05], height: 0.5, elevation: 0, furniture: true, category: 'Sovrum', look: ['fabric', 'wood'] },
  nattduksbord: { label: 'Nattduksbord', size: [0.45, 0.4], height: 0.5, elevation: 0, furniture: true, category: 'Sovrum', look: ['wood'] },
  byrå: { label: 'Byrå', size: [0.8, 0.45], height: 0.8, elevation: 0, furniture: true, category: 'Sovrum', look: ['wood'] },
  skrivbord: { label: 'Skrivbord', size: [1.4, 0.7], height: 0.74, elevation: 0, furniture: true, category: 'Sovrum', look: ['wood'] },
  kontorsstol: { label: 'Kontorsstol', size: [0.62, 0.62], height: 1.05, elevation: 0, furniture: true, category: 'Sovrum', look: ['fabric'] },
  spegel: { label: 'Golvspegel', size: [0.6, 0.12], height: 1.7, elevation: 0, furniture: true, category: 'Sovrum', look: ['wood'] },
  bordslampa: { label: 'Bordslampa', size: [0.3, 0.3], height: 0.48, elevation: 0.5, furniture: true, category: 'Sovrum', look: ['fabric'] },

  skohylla: { label: 'Skohylla', size: [0.8, 0.3], height: 0.5, elevation: 0, furniture: true, category: 'Hall', look: ['wood'] },
  klädkrokar: { label: 'Hatthylla med krokar', size: [0.8, 0.25], height: 0.3, elevation: 1.55, furniture: true, category: 'Hall', look: ['wood'] },
  hallbänk: { label: 'Bänk', size: [1.0, 0.38], height: 0.46, elevation: 0, furniture: true, category: 'Hall', look: ['wood', 'fabric'] },

  spegelskåp: { label: 'Spegelskåp', size: [0.6, 0.15], height: 0.7, elevation: 1.15, furniture: true, category: 'Badrum' },
  handdukstork: { label: 'Handdukstork', size: [0.5, 0.1], height: 0.9, elevation: 0.3, furniture: true, category: 'Badrum', look: ['fabric'] },

  tavla: { label: 'Tavla', size: [0.7, 0.03], height: 0.5, elevation: 1.3, furniture: true, category: 'Övrigt', look: ['wood', 'paint'] },
  gardin: { label: 'Gardin för fönster', size: [1.6, 0.12], height: 2.4, elevation: 0.04, furniture: true, category: 'Övrigt', look: ['fabric'] },
  'matta-rund': { label: 'Rund matta', size: [2.0, 2.0], height: 0.012, elevation: 0, furniture: true, category: 'Övrigt', look: ['fabric'], shape: 'rund' },

  // the garden's own catalogue (labels, groups and rules) is in garden.ts; these are for drawing
  'förråd-stort': { label: 'Förråd 3 × 2 m', size: [3.0, 2.0], height: 2.4, elevation: 0, furniture: true, category: 'Trädgård', look: ['paint'] },
  'förråd-litet': { label: 'Förråd 2 × 1,5 m', size: [2.0, 1.5], height: 2.2, elevation: 0, furniture: true, category: 'Trädgård', look: ['paint'] },
  cykelställ: { label: 'Cykelställ med tak', size: [2.4, 1.8], height: 2.1, elevation: 0, furniture: true, category: 'Trädgård', look: ['paint'] },
  'sophus-2': { label: 'Soptunnetak, 2 kärl', size: [1.6, 0.95], height: 1.35, elevation: 0, furniture: true, category: 'Trädgård', look: ['paint'] },
  'sophus-3': { label: 'Soptunnetak, 3 kärl', size: [2.35, 0.95], height: 1.35, elevation: 0, furniture: true, category: 'Trädgård', look: ['paint'] },
  'sophus-4': { label: 'Soptunnetak, 4 kärl', size: [3.1, 0.95], height: 1.35, elevation: 0, furniture: true, category: 'Trädgård', look: ['paint'] },
  trädäck: { label: 'Trädäck', size: [4.0, 3.0], height: 0.2, elevation: 0, furniture: true, category: 'Trädgård', look: ['wood'] },
  plattor: { label: 'Plattor', size: [4.0, 3.0], height: 0.05, elevation: 0, furniture: true, category: 'Trädgård' },
  plank: { label: 'Plank', size: [1.8, 0.08], height: 1.8, elevation: 0, furniture: true, category: 'Trädgård', look: ['paint'] },
  buske: { label: 'Buske', size: [1.0, 1.0], height: 1.0, elevation: 0, furniture: true, category: 'Trädgård' },
  'träd-litet': { label: 'Träd, litet', size: [2.5, 2.5], height: 4.0, elevation: 0, furniture: true, category: 'Trädgård' },
  'träd-stort': { label: 'Träd, stort', size: [5.0, 5.0], height: 8.0, elevation: 0, furniture: true, category: 'Trädgård' },
  planteringslåda: { label: 'Planteringslåda', size: [1.2, 0.5], height: 0.5, elevation: 0, furniture: true, category: 'Trädgård', look: ['wood'] },
  loungesoffa: { label: 'Loungesoffa', size: [2.0, 0.85], height: 0.72, elevation: 0, furniture: true, category: 'Trädgård', look: ['fabric'] },
  'matgrupp-ute': { label: 'Matgrupp ute', size: [2.0, 1.9], height: 0.75, elevation: 0, furniture: true, category: 'Trädgård', look: ['wood'] },
  solstolar: { label: 'Solstolar', size: [1.7, 1.95], height: 0.45, elevation: 0, furniture: true, category: 'Trädgård', look: ['fabric'] },
  parasoll: { label: 'Parasoll', size: [3.0, 3.0], height: 2.5, elevation: 0, furniture: true, category: 'Trädgård', look: ['fabric'] },
  grill: { label: 'Grill', size: [1.25, 0.6], height: 1.15, elevation: 0, furniture: true, category: 'Trädgård' },
  bil: { label: 'Bil', size: [4.7, 1.85], height: 1.5, elevation: 0, furniture: true, category: 'Trädgård', look: ['paint'] },
}

// The builders written for the catalogue (features/studio/catalog/builders) are item types too:
// each gets its defaults from the first catalogue row that draws with it.
const CATALOGUE_CATEGORY: Record<string, Category> = { vardagsrum: 'Vardagsrum', kok: 'Kök och matplats', sovrum: 'Sovrum', hall: 'Hall', badrum: 'Badrum', ute: 'Trädgård' }
for (const name of Object.keys(NEW_BUILDERS)) {
  const row = catalog.items.find(it => it.model.kind === 'procedural' && it.model.builder === name)
  if (!row || name in FIXTURE_DEFAULTS) continue
  const look = row.looks.filter((l): l is Look => l === 'fabric' || l === 'wood' || l === 'paint')
  ;(FIXTURE_DEFAULTS as Record<string, FixtureDefault>)[name] = {
    label: row.name, size: [row.size.w, row.size.d], height: row.size.h, elevation: row.elevation, furniture: !row.fixed,
    category: row.fixed ? 'Fast inredning' : CATALOGUE_CATEGORY[row.category] ?? 'Övrigt',
    ...(look.length ? { look } : {}), ...(row.shape === 'round' ? { shape: 'rund' } : {}),
  }
}

/** Palette order. */
export const CATEGORIES: Category[] = ['Vardagsrum', 'Kök och matplats', 'Sovrum', 'Hall', 'Badrum', 'Övrigt', 'Fast inredning']

/** Wood finishes offered in the panel, by the name stored in an item's finish. */
export const WOOD_FINISHES: { v: string; label: string; swatch: string }[] = [
  { v: 'ek', label: 'Ek', swatch: '#c9a27a' },
  { v: 'valnöt', label: 'Valnöt', swatch: '#6e4c34' },
  { v: 'vitlack', label: 'Vitlack', swatch: '#f1efe9' },
  { v: 'svart', label: 'Svart', swatch: '#262626' },
  { v: 'körsbär', label: 'Körsbär', swatch: '#8e4f33' },
]
const FINISH_MAT: Record<string, string> = { ek: 'oak', valnöt: 'walnut', vitlack: 'whiteLacq', svart: 'blackLacq', körsbär: 'cherry' }

/** Fabric colours offered in the panel. */
export const FABRICS: { c: string; label: string }[] = [
  { c: '#b3ab9e', label: 'Ljusgrå' }, { c: '#d6cbb8', label: 'Sand' }, { c: '#7f8b84', label: 'Grågrön' },
  { c: '#5f6973', label: 'Blågrå' }, { c: '#3e4a5a', label: 'Mörkblå' }, { c: '#a8644a', label: 'Terrakotta' },
  { c: '#c4a24c', label: 'Senap' }, { c: '#c9a3a0', label: 'Gammelrosa' }, { c: '#4a4d50', label: 'Grafit' },
]

/** Kitchen fronts and benchtop: hex colours, or 'ek' for oak. */
export const KITCHEN_FRONTS: { v: string; label: string }[] = [
  { v: '#f3f2ee', label: 'Vit' }, { v: '#d9d8d2', label: 'Ljusgrå' }, { v: '#a9b3a0', label: 'Salvia' },
  { v: '#3f5466', label: 'Mörkblå' }, { v: '#2a2a2a', label: 'Svart' }, { v: 'ek', label: 'Ek' },
]
export const KITCHEN_BENCHTOPS: { v: string; label: string }[] = [
  { v: '#ffffff', label: 'Ljus sten' }, { v: '#a7a49d', label: 'Betonggrå' }, { v: '#4b4b4b', label: 'Mörk sten' },
  { v: '#e9e4d8', label: 'Kalksten' }, { v: 'ek', label: 'Ek' },
]
const KITCHEN_TYPES = new Set(['bänkskåp', 'högskåp', 'väggskåp', 'köksö', 'diskho', 'spishäll', 'diskmaskin', 'kyl', 'frys', 'ugn'])

/** Rooms whose cabinets are not kitchen cabinets: wet rooms and stores. */
const NOT_KITCHEN = new Set(['bathroom', 'wc', 'laundry', 'storage', 'closet', 'garage'])
/**
 * Whether an item takes the kitchen's fronts and benchtop: a kitchen fitting, unless it stands in
 * a wet room or a store. By what the room is, never by its name; an open plan's kitchen is often
 * labelled as living room or dining area.
 */
export const isKitchen = (it: { type: string; roomType?: string }) => KITCHEN_TYPES.has(it.type) && !NOT_KITCHEN.has(it.roomType ?? '')

const DEFAULT_ROOM_HEIGHT = 2.5

// ---------------------------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------------------------

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

function hash(s: string) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) }
  return h >>> 0
}

/** Deterministic pseudo-random numbers (mulberry32). */
function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const rect = (x0: number, x1: number, z0: number, z1: number): P2[] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]

/** Rounded rectangle outline in (x, z), counter-clockwise, `seg` points per corner arc. */
function roundRect(cx: number, cz: number, w: number, d: number, r: number, seg = 6): P2[] {
  const rr = Math.max(0.001, Math.min(r, w / 2 - 0.001, d / 2 - 0.001))
  const corners: [number, number, number][] = [
    [cx + w / 2 - rr, cz + d / 2 - rr, 0], [cx - w / 2 + rr, cz + d / 2 - rr, 90],
    [cx - w / 2 + rr, cz - d / 2 + rr, 180], [cx + w / 2 - rr, cz - d / 2 + rr, 270],
  ]
  const out: P2[] = []
  for (const [x, z, a0] of corners) {
    for (let i = 0; i <= seg; i++) {
      const a = ((a0 + (90 * i) / seg) * Math.PI) / 180
      out.push([x + rr * Math.cos(a), z + rr * Math.sin(a)])
    }
  }
  return out
}

function ellipse(cx: number, cz: number, a: number, b: number, n = 32): P2[] {
  return Array.from({ length: n }, (_, i) => {
    const t = (i / n) * Math.PI * 2
    return [cx + a * Math.cos(t), cz + b * Math.sin(t)] as P2
  })
}

// ---------------------------------------------------------------------------------------------
// Procedural textures (canvas). UVs are in metres, so `repeat` = 1 / tile size in metres.
// ---------------------------------------------------------------------------------------------

type TexKind = 'oak' | 'stone' | 'fabric' | 'flame' | 'leaves'
const TEX_TILE: Record<TexKind, number> = { oak: 1, stone: 0.6, fabric: 0.2, flame: 1, leaves: 0.6 }
const texCache = new Map<TexKind, THREE.Texture | null>()

const DRAW: Record<TexKind, (c: HTMLCanvasElement, g: CanvasRenderingContext2D) => void> = {
  oak(c, g) {
    c.width = c.height = 512
    g.fillStyle = '#c99f6f'
    g.fillRect(0, 0, 512, 512)
    const r = rng(7)
    // broad colour bands along the grain
    for (let i = 0; i < 46; i++) {
      const y = r() * 512, h = 3 + r() * 26
      g.fillStyle = `rgba(${(140 + r() * 50) | 0},${(92 + r() * 34) | 0},${(50 + r() * 22) | 0},${0.06 + r() * 0.14})`
      g.fillRect(0, y, 512, h)
      if (y + h > 512) g.fillRect(0, y - 512, 512, h)
    }
    // fine wavy grain lines, periodic in x so the tile repeats seamlessly
    for (let i = 0; i < 280; i++) {
      const y0 = r() * 512, amp = 0.6 + r() * 4, k = 1 + ((r() * 3) | 0), ph = r() * 6.283
      g.strokeStyle = `rgba(92,58,28,${0.05 + r() * 0.17})`
      g.lineWidth = 0.5 + r() * 1.3
      for (const off of [-512, 0, 512]) {
        g.beginPath()
        for (let x = 0; x <= 512; x += 16) {
          const y = y0 + off + amp * Math.sin(ph + (x / 512) * Math.PI * 2 * k)
          if (x === 0) g.moveTo(x, y)
          else g.lineTo(x, y)
        }
        g.stroke()
      }
    }
    // pores
    for (let i = 0; i < 1800; i++) {
      g.fillStyle = `rgba(78,48,22,${0.08 + r() * 0.2})`
      g.fillRect(r() * 512, r() * 512, 2 + r() * 6, 1)
    }
  },
  stone(c, g) {
    c.width = c.height = 512
    g.fillStyle = '#dedcd7'
    g.fillRect(0, 0, 512, 512)
    const r = rng(11)
    for (let i = 0; i < 9000; i++) {
      const v = (150 + r() * 90) | 0, s = 0.6 + r() * 1.8
      g.fillStyle = `rgba(${v},${v - 2},${v - 6},${0.18 + r() * 0.45})`
      g.fillRect(r() * 512, r() * 512, s, s)
    }
    for (let i = 0; i < 500; i++) {
      g.fillStyle = `rgba(255,255,255,${0.4 + r() * 0.5})`
      const s = 1 + r() * 2
      g.fillRect(r() * 512, r() * 512, s, s)
    }
    for (let i = 0; i < 90; i++) {
      g.fillStyle = `rgba(105,103,99,${0.35 + r() * 0.3})`
      const s = 1.5 + r() * 2.2
      g.fillRect(r() * 512, r() * 512, s, s)
    }
  },
  fabric(c, g) {
    c.width = c.height = 128
    const img = g.createImageData(128, 128)
    const r = rng(3)
    for (let y = 0; y < 128; y++) {
      for (let x = 0; x < 128; x++) {
        const weave = (x + y) % 2 === 0 ? 1 : 0.955
        const v = Math.min(255, (228 + r() * 27) * weave)
        const i = (y * 128 + x) * 4
        img.data[i] = img.data[i + 1] = img.data[i + 2] = v
        img.data[i + 3] = 255
      }
    }
    g.putImageData(img, 0, 0)
  },
  leaves(c, g) {
    // ivy and foliage seen up close: overlapping leaves in dark and fresh greens, tiling
    c.width = c.height = 256
    g.fillStyle = '#24401f'
    g.fillRect(0, 0, 256, 256)
    const r = rng(17)
    for (let i = 0; i < 900; i++) {
      const x = r() * 256, y = r() * 256, s = 4 + r() * 9, a = r() * Math.PI
      const v = r()
      g.fillStyle = `rgb(${(38 + v * 50) | 0},${(70 + v * 70) | 0},${(32 + v * 30) | 0})`
      for (const ox of [-256, 0, 256]) for (const oy of [-256, 0, 256]) {
        if (x + ox < -s || x + ox > 256 + s || y + oy < -s || y + oy > 256 + s) continue
        g.beginPath(); g.ellipse(x + ox, y + oy, s, s * 0.62, a, 0, Math.PI * 2); g.fill()
      }
    }
  },
  flame(c, g) {
    c.width = c.height = 256
    g.fillStyle = '#000'
    g.fillRect(0, 0, 256, 256)
    const r = rng(5)
    g.globalCompositeOperation = 'lighter'
    const glow = g.createRadialGradient(128, 236, 8, 128, 225, 170)
    glow.addColorStop(0, 'rgba(255,196,96,0.95)')
    glow.addColorStop(0.35, 'rgba(232,98,24,0.55)')
    glow.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = glow
    g.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 11; i++) {
      const x = 40 + r() * 176, h = 80 + r() * 130, w = 16 + r() * 34
      const lg = g.createLinearGradient(0, 228, 0, 228 - h)
      lg.addColorStop(0, 'rgba(255,236,150,0.85)')
      lg.addColorStop(0.45, 'rgba(255,140,40,0.55)')
      lg.addColorStop(1, 'rgba(190,40,10,0)')
      g.fillStyle = lg
      g.beginPath()
      g.moveTo(x - w / 2, 228)
      g.quadraticCurveTo(x - w * 0.65, 228 - h * 0.5, x + (r() - 0.5) * 24, 228 - h)
      g.quadraticCurveTo(x + w * 0.65, 228 - h * 0.5, x + w / 2, 228)
      g.closePath()
      g.fill()
    }
    g.globalCompositeOperation = 'source-over'
    // logs with glowing edges
    for (const [x, y, rx, ry, a] of [[96, 232, 70, 13, -0.12], [160, 236, 72, 12, 0.15], [128, 222, 58, 10, 0.02]] as const) {
      g.fillStyle = '#1b100a'
      g.beginPath(); g.ellipse(x, y, rx, ry, a, 0, Math.PI * 2); g.fill()
      g.strokeStyle = 'rgba(255,120,30,0.85)'
      g.lineWidth = 2
      g.beginPath(); g.ellipse(x, y, rx, ry, a, Math.PI * 1.05, Math.PI * 1.95); g.stroke()
    }
    // ember bed
    for (let i = 0; i < 260; i++) {
      g.fillStyle = `rgba(255,${(80 + r() * 120) | 0},20,${0.4 + r() * 0.5})`
      g.fillRect(20 + r() * 216, 238 + r() * 16, 2, 2)
    }
  },
}

function texture(kind: TexKind): THREE.Texture | null {
  if (texCache.has(kind)) return texCache.get(kind) ?? null
  let t: THREE.Texture | null = null
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas')
    const g = c.getContext('2d')
    if (g) {
      DRAW[kind](c, g)
      t = new THREE.CanvasTexture(c)
      t.colorSpace = THREE.SRGBColorSpace
      t.anisotropy = 4
      if (kind !== 'flame') {
        t.wrapS = t.wrapT = THREE.RepeatWrapping
        t.repeat.set(1 / TEX_TILE[kind], 1 / TEX_TILE[kind])
      }
    }
  }
  texCache.set(kind, t)
  return t
}

// ---------------------------------------------------------------------------------------------
// Materials, shared by every item. Dynamic keys: 'fab:#rrggbb' (fabric) and 'paint:#rrggbb'.
// ---------------------------------------------------------------------------------------------

interface MatDef {
  color: string
  rough: number
  metal?: number
  map?: TexKind
  opacity?: number
  emissive?: string
  glow?: number
  emissiveMap?: TexKind
  double?: boolean
  /** false: never casts a shadow (glass, light strips) */
  shadow?: boolean
}

const MATS: Record<string, MatDef> = {
  front: { color: '#f3f2ee', rough: 0.42 },
  carcass: { color: '#c7c4bd', rough: 0.75 },
  appliance: { color: '#f5f5f3', rough: 0.3 },
  inox: { color: '#c9ccce', rough: 0.34, metal: 0.45 },
  steel: { color: '#b9bdc1', rough: 0.3, metal: 0.55 },
  basin: { color: '#b4b8bc', rough: 0.35, metal: 0.5, shadow: false },
  chrome: { color: '#e4e8ea', rough: 0.14, metal: 0.6 },
  stone: { color: '#ffffff', rough: 0.32, map: 'stone' },
  laminate: { color: '#8f8c86', rough: 0.55 },
  oak: { color: '#ffffff', rough: 0.62, map: 'oak' },
  blackGlass: { color: '#0b0c0e', rough: 0.08, metal: 0.2 },
  darkGlass: { color: '#2b3540', rough: 0.05, metal: 0.3 },
  hobMark: { color: '#666a6f', rough: 0.4 },
  blackSteel: { color: '#1e1e20', rough: 0.6, metal: 0.3 },
  iron: { color: '#3d3d40', rough: 0.5, metal: 0.35 },
  porcelain: { color: '#fbfbf9', rough: 0.14, double: true },
  tray: { color: '#e8e7e3', rough: 0.4 },
  glass: { color: '#d4ebf2', rough: 0.03, opacity: 0.2, shadow: false },
  stoveGlass: { color: '#2a1a10', rough: 0.03, opacity: 0.26, shadow: false },
  mirror: { color: '#e3eaee', rough: 0.06, metal: 0.25 },
  screen: { color: '#081420', rough: 0.25, emissive: '#3b9fd6', glow: 0.45 },
  light: { color: '#fff7e6', rough: 0.5, emissive: '#fff0d2', glow: 1.3, shadow: false },
  fire: { color: '#000000', rough: 1, emissive: '#ffffff', glow: 2.2, emissiveMap: 'flame', shadow: false },
  linen: { color: '#f4f2ed', rough: 0.95, map: 'fabric' },
  walnut: { color: '#8a6448', rough: 0.55, map: 'oak' },
  cherry: { color: '#8e4f33', rough: 0.5, map: 'oak' },
  whiteLacq: { color: '#f1efe9', rough: 0.45 },
  blackLacq: { color: '#262626', rough: 0.5 },
  leaf: { color: '#3f6b3a', rough: 0.6, double: true },
  leafLight: { color: '#5b8a45', rough: 0.6, double: true },
  stem: { color: '#5b4a35', rough: 0.8 },
  soil: { color: '#3a2c22', rough: 1 },
  shade: { color: '#f3eee4', rough: 0.9, map: 'fabric', emissive: '#ffe7c4', glow: 0.35, double: true, shadow: false },
  jar: { color: '#dfe7e4', rough: 0.08, metal: 0.1 },
  tin: { color: '#c9ccce', rough: 0.3, metal: 0.6 },
  cardboard: { color: '#b89a72', rough: 0.85 },
  brass: { color: '#c8a35a', rough: 0.3, metal: 0.7 },
  rubber: { color: '#1b1b1b', rough: 0.8 },
  // outdoors
  tryck: { color: '#c4ab84', rough: 0.78, map: 'oak' },
  teak: { color: '#b49a7c', rough: 0.68, map: 'oak' },
  bark: { color: '#4d3d2e', rough: 0.95 },
  // a tree's trunk and limbs: bark that fades with the crown (treeFade.tsx)
  trunk: { color: '#4d3d2e', rough: 0.95 },
  ivy: { color: '#ffffff', rough: 0.85, map: 'leaves' },
  alu: { color: '#a3a8ab', rough: 0.4, metal: 0.5 },
  roofSheet: { color: '#2a2b2c', rough: 0.55, metal: 0.3 },
  polycarb: { color: '#dfe6e8', rough: 0.2, opacity: 0.45 },
  mesh: { color: '#3a3d3f', rough: 0.5, metal: 0.4, opacity: 0.55 },
  bin: { color: '#2e4d33', rough: 0.6 },
}

function matDef(key: string): MatDef {
  if (MATS[key]) return MATS[key]
  if (key.startsWith('fab:')) return { color: key.slice(4), rough: 0.95, map: 'fabric' }
  if (key.startsWith('drape:')) return { color: key.slice(6), rough: 0.95, map: 'fabric', double: true }
  if (key.startsWith('paint:')) return { color: key.slice(6), rough: 0.7 }
  if (key.startsWith('front:')) return { color: key.slice(6), rough: 0.42 }
  if (key.startsWith('stone:')) return { color: key.slice(6), rough: 0.32, map: 'stone' }
  if (key.startsWith('glow:')) return { color: key.slice(5), rough: 0.5, emissive: key.slice(5), glow: 1.1, shadow: false }
  if (key.startsWith('crown:')) return { color: key.slice(6), rough: 0.85, map: 'leaves' }
  // a tree's crown: leaves like crown:, and it gives way near the eye with its trunk (treeFade.tsx)
  if (key.startsWith('canopy:')) return { color: key.slice(7), rough: 0.85, map: 'leaves' }
  return { color: '#c0c0c0', rough: 0.6 }
}

/** A shared fixture material by key (also used by the stair). */
export const fixtureMaterial = (key: string) => material(key, false)

const matCache = new Map<string, THREE.MeshStandardMaterial>()
const HIGHLIGHT = new THREE.Color('#ff7a1a')
// colour keys ('fab:#…', 'paint:#…', 'front:#…') come and go with every colour tried in a variant:
// keep the most recently used ones and dispose the rest, so trying colours does not leak materials
const DYNAMIC_MAX = 256

function material(key: string, selected: boolean, outdoor = false): THREE.MeshStandardMaterial {
  const k = (selected ? `${key}|sel` : key) + (outdoor ? '|out' : '')
  const hit = matCache.get(k)
  if (hit) {
    if (k.includes('#')) { matCache.delete(k); matCache.set(k, hit) }
    return hit
  }
  const m = makeMaterial(key, selected, outdoor)
  matCache.set(k, m)
  if (k.includes('#')) {
    const dyn = [...matCache.keys()].filter(x => x.includes('#'))
    for (const old of dyn.slice(0, Math.max(0, dyn.length - DYNAMIC_MAX))) { matCache.get(old)?.dispose(); matCache.delete(old) }
  }
  return m
}

function makeMaterial(key: string, selected: boolean, outdoor: boolean): THREE.MeshStandardMaterial {
  let m: THREE.MeshStandardMaterial
  if (selected) {
    m = material(key, false, outdoor).clone()
    if (key !== 'fire') {
      m.emissive = HIGHLIGHT.clone()
      m.emissiveIntensity = 0.4
      m.emissiveMap = null
    }
  } else if (key.startsWith('surf:')) {
    // the house's and the site's own surfaces (paving, deck boards), so the garden matches them
    const [surface, color] = key.slice(5).split('|')
    m = surfaceMaterial(surface as Surface, color ? { color } : {}).clone()
  } else {
    const d = matDef(key)
    m = new THREE.MeshStandardMaterial({ color: d.color, roughness: d.rough, metalness: d.metal ?? 0 })
    if (d.map) m.map = texture(d.map)
    if (d.opacity != null) { m.transparent = true; m.opacity = d.opacity; m.depthWrite = false }
    if (d.emissive) { m.emissive.set(d.emissive); m.emissiveIntensity = d.glow ?? 1 }
    if (d.emissiveMap) m.emissiveMap = texture(d.emissiveMap)
    if (d.double) m.side = THREE.DoubleSide
  }
  // garden items: lit by the whole sky like the facade and the lawn (textures.ts markOutdoor)
  if (outdoor) markOutdoor(m)
  if (!selected && fadesAsTree(key)) fadeTrees(m)
  return m
}

const castsShadow = (key: string) => matDef(key).shadow !== false

// ---------------------------------------------------------------------------------------------
// Geometry collector: parts are added in item-local coordinates and merged per material.
// ---------------------------------------------------------------------------------------------

/** UVs in metres by planar projection on the dominant normal axis, running along the part's
 *  longer extent (so wood grain follows boards, legs and table tops). */
export function metreUV(g: THREE.BufferGeometry) {
  if (!g.getAttribute('normal')) g.computeVertexNormals()
  const pos = g.getAttribute('position'), nor = g.getAttribute('normal')
  g.computeBoundingBox()
  const s = g.boundingBox!.getSize(new THREE.Vector3())
  const uv = new Float32Array(pos.count * 2)
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i)), nz = Math.abs(nor.getZ(i))
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
    let u: number, v: number, eu: number, ev: number
    if (ny >= nx && ny >= nz) { u = x; v = z; eu = s.x; ev = s.z }
    else if (nx >= nz) { u = z; v = y; eu = s.z; ev = s.y }
    else { u = x; v = y; eu = s.x; ev = s.y }
    if (ev > eu * 1.05) [u, v] = [v, u]
    uv[i * 2] = u
    uv[i * 2 + 1] = v
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
}

const AXIS_ROT: Record<'x' | 'y' | 'z', V3> = { x: [0, 0, -Math.PI / 2], y: [0, 0, 0], z: [Math.PI / 2, 0, 0] }

interface Built {
  meshes: { mat: string; geo: THREE.BufferGeometry }[]
  box: THREE.Box3
  light: V3 | null
  cast: boolean
}

class Parts {
  private readonly byMat = new Map<string, THREE.BufferGeometry[]>()
  light: V3 | null = null
  cast = true

  add(mat: string, g: THREE.BufferGeometry, keepUV = false) {
    if (!keepUV || !g.getAttribute('uv')) metreUV(g)
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name)
    if (!g.index) g.setIndex(Array.from({ length: g.getAttribute('position').count }, (_, i) => i))
    g.clearGroups()
    const list = this.byMat.get(mat)
    if (list) list.push(g)
    else this.byMat.set(mat, [g])
  }

  /** Geometry placed at `pos` with Euler rotation `rot` and scale `scale`. */
  put(mat: string, g: THREE.BufferGeometry, pos: V3, rot: V3 = [0, 0, 0], scale: V3 = [1, 1, 1], keepUV = false) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(...scale))
    g.applyMatrix4(m)
    this.add(mat, g, keepUV)
  }

  /** Axis-aligned box given by its ranges on x, y and z. */
  box(mat: string, x: Range, y: Range, z: Range) {
    const sx = x[1] - x[0], sy = y[1] - y[0], sz = z[1] - z[0]
    if (sx <= 1e-4 || sy <= 1e-4 || sz <= 1e-4) return
    const g = new THREE.BoxGeometry(sx, sy, sz)
    g.translate((x[0] + x[1]) / 2, (y[0] + y[1]) / 2, (z[0] + z[1]) / 2)
    this.add(mat, g)
  }

  /** Box with rounded edges. */
  rbox(mat: string, x: Range, y: Range, z: Range, r: number, seg = 2) {
    const sx = x[1] - x[0], sy = y[1] - y[0], sz = z[1] - z[0]
    const rr = Math.min(r, sx / 2 - 1e-4, sy / 2 - 1e-4, sz / 2 - 1e-4)
    if (rr < 0.003) { this.box(mat, x, y, z); return }
    const g = new RoundedBoxGeometry(sx, sy, sz, seg, rr)
    g.translate((x[0] + x[1]) / 2, (y[0] + y[1]) / 2, (z[0] + z[1]) / 2)
    this.add(mat, g)
  }

  /** Box of the given size centred at `c`, rotated by `rot`. */
  obox(mat: string, size: V3, c: V3, rot: V3, r = 0, seg = 2) {
    const rr = Math.min(r, size[0] / 2 - 1e-4, size[1] / 2 - 1e-4, size[2] / 2 - 1e-4)
    const g = rr >= 0.003 ? new RoundedBoxGeometry(size[0], size[1], size[2], seg, rr) : new THREE.BoxGeometry(...size)
    this.put(mat, g, c, rot)
  }

  /** Cylinder centred at `c` along `axis`; r2 is the radius at the −axis end. */
  cyl(mat: string, c: V3, r: number, h: number, axis: 'x' | 'y' | 'z' = 'y', r2 = r, seg = 18, scale: V3 = [1, 1, 1]) {
    if (h <= 1e-4) return
    this.put(mat, new THREE.CylinderGeometry(r, r2, h, seg), c, AXIS_ROT[axis], scale)
  }

  sphere(mat: string, c: V3, r: number) {
    this.put(mat, new THREE.SphereGeometry(r, 10, 8), c)
  }

  /** Flat ring lying in the xz plane, facing up. */
  ring(mat: string, c: V3, r0: number, r1: number) {
    this.put(mat, new THREE.RingGeometry(r0, r1, 40), c, [-Math.PI / 2, 0, 0])
  }

  torus(mat: string, c: V3, r: number, tube: number, axis: 'y' | 'z' = 'z') {
    this.put(mat, new THREE.TorusGeometry(r, tube, 10, 40), c, axis === 'z' ? [0, 0, 0] : [Math.PI / 2, 0, 0])
  }

  /** Surface of revolution from [radius, y] points, scaled (to make ovals) and placed. */
  lathe(mat: string, pts: [number, number][], c: V3, scale: V3, seg = 28) {
    this.put(mat, new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg), c, [0, 0, 0], scale)
  }

  /** Horizontal slab with an outline and holes in (x, z), from y0 to y1. */
  slab(mat: string, outline: P2[], y0: number, y1: number, holes: P2[][] = []) {
    const shape = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, -z)))
    for (const h of holes) shape.holes.push(new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, -z))))
    const g = new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false, curveSegments: 4 })
    g.rotateX(-Math.PI / 2)
    g.translate(0, y0, 0)
    this.add(mat, g)
  }

  /** Sloped surface between two outlines with the same point count, closed at the bottom. */
  loft(mat: string, top: P2[], yTop: number, bottom: P2[], yBottom: number) {
    const n = top.length
    const pos: number[] = []
    const idx: number[] = []
    for (const [x, z] of top) pos.push(x, yTop, z)
    for (const [x, z] of bottom) pos.push(x, yBottom, z)
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      idx.push(i, n + i, j, j, n + i, n + j)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setIndex(idx)
    g.computeVertexNormals()
    this.add(mat, g)
    const cap = new THREE.ShapeGeometry(new THREE.Shape(bottom.map(([x, z]) => new THREE.Vector2(x, -z))))
    cap.rotateX(-Math.PI / 2)
    cap.translate(0, yBottom, 0)
    this.add(mat, cap)
  }

  build(): Built {
    const meshes: Built['meshes'] = []
    const box = new THREE.Box3()
    for (const [mat, list] of this.byMat) {
      const geo = list.length === 1 ? list[0] : mergeGeometries(list, false)
      if (list.length > 1) list.forEach(g => g.dispose())
      if (!geo) continue
      geo.computeBoundingBox()
      geo.computeBoundingSphere()
      box.union(geo.boundingBox!)
      meshes.push({ mat, geo })
    }
    if (box.isEmpty()) box.set(new THREE.Vector3(-0.1, 0, -0.1), new THREE.Vector3(0.1, 0.1, 0.1))
    return { meshes, box, light: this.light, cast: this.cast }
  }
}

// ---------------------------------------------------------------------------------------------
// Kitchen building blocks
// ---------------------------------------------------------------------------------------------

/** gap between fronts, front thickness, plinth height and set-back, worktop overhang/thickness */
const GAP = 0.004, FT = 0.019, PL = 0.1, PL_SET = 0.05, OH = 0.02, TOP_T = 0.03

/** Bar handle on a front whose face is at z = zf. */
function handle(p: Parts, cx: number, cy: number, zf: number, len: number, dir: 'h' | 'v') {
  const so = 0.03, t = 0.012, post = 0.009
  if (dir === 'h') {
    p.box('steel', [cx - len / 2, cx + len / 2], [cy - t / 2, cy + t / 2], [zf + so - t, zf + so])
    for (const s of [-1, 1]) {
      const x = cx + s * (len / 2 - 0.018)
      p.box('steel', [x - post / 2, x + post / 2], [cy - post / 2, cy + post / 2], [zf, zf + so - t])
    }
  } else {
    p.box('steel', [cx - t / 2, cx + t / 2], [cy - len / 2, cy + len / 2], [zf + so - t, zf + so])
    for (const s of [-1, 1]) {
      const y = cy + s * (len / 2 - 0.018)
      p.box('steel', [cx - post / 2, cx + post / 2], [y - post / 2, y + post / 2], [zf, zf + so - t])
    }
  }
}

type Front = 'door' | 'doorL' | 'doors2' | 'drawers3' | 'drawers2' | 'drawer'

/**
 * Fronts filling x0..x1 × y0..y1 with their face at zf. Door handles sit near the top ('top',
 * base cabinets), near the bottom ('bottom', wall cabinets) or at a given height.
 */
function fronts(p: Parts, kind: Front, x0: number, x1: number, y0: number, y1: number, zf: number, at: 'top' | 'bottom' | number = 'top', mat = 'front') {
  const panel = (a: number, b: number, c: number, d: number) => p.box(mat, [a + GAP / 2, b - GAP / 2], [c + GAP / 2, d - GAP / 2], [zf - FT, zf])
  const door = (a: number, b: number, side: 1 | -1) => {
    panel(a, b, y0, y1)
    const len = Math.min(at === 'top' || at === 'bottom' ? 0.2 : 0.4, (y1 - y0) * 0.45)
    const hy = at === 'top' ? y1 - 0.07 - len / 2 : at === 'bottom' ? y0 + 0.07 + len / 2 : clamp(at, y0 + len / 2 + 0.05, y1 - len / 2 - 0.05)
    handle(p, side > 0 ? b - 0.04 : a + 0.04, hy, zf, len, 'v')
  }
  const drawer = (c: number, d: number) => {
    panel(x0, x1, c, d)
    handle(p, (x0 + x1) / 2, d - c > 0.2 ? d - 0.06 : (c + d) / 2, zf, Math.min(0.32, (x1 - x0) * 0.55), 'h')
  }
  switch (kind) {
    case 'door': door(x0, x1, 1); break
    case 'doorL': door(x0, x1, -1); break
    case 'doors2': { const m = (x0 + x1) / 2; door(x0, m, 1); door(m, x1, -1); break }
    case 'drawer': drawer(y0, y1); break
    case 'drawers2': { const m = (y0 + y1) / 2; drawer(m, y1); drawer(y0, m); break }
    case 'drawers3': {
      const h = y1 - y0, a = y1 - h * 0.25, b = y1 - h * 0.6
      drawer(a, y1); drawer(b, a); drawer(y0, b)
      break
    }
  }
}

/** A slot along a bench where an appliance stands: x range in bench coordinates, heights above
 *  the bench bottom; `floor` when the appliance stands on the floor (no plinth there). */
interface Cut { x0: number; x1: number; y0: number; y1: number; floor: boolean }

function subtract(a: number, b: number, cuts: Cut[]): [number, number][] {
  let segs: [number, number][] = [[a, b]]
  for (const c of cuts) {
    segs = segs.flatMap(([s, e]): [number, number][] => {
      if (c.x1 <= s || c.x0 >= e) return [[s, e]]
      const out: [number, number][] = []
      if (c.x0 - s > 0.05) out.push([s, c.x0])
      if (e - c.x1 > 0.05) out.push([c.x1, e])
      return out
    })
  }
  return segs
}

interface BenchFrame { w: number; d: number; h: number; island: boolean; il: number; ir: number; zf: number; zb: number; under: number; cuts: Cut[]; mods: { x0: number; x1: number }[] }

/** Layout of a bench (base cabinet run): inner span, front line and ~600 mm modules. */
function benchFrame(w: number, d: number, h: number, island: boolean, cuts: Cut[] = []): BenchFrame {
  const xl = island ? -w / 2 + OH : -w / 2
  const il = xl + FT, ir = -xl - FT
  const mods: BenchFrame['mods'] = []
  for (const [a, b] of subtract(il, ir, cuts)) {
    const n = Math.max(1, Math.round((b - a) / 0.6))
    for (let i = 0; i < n; i++) mods.push({ x0: a + ((b - a) * i) / n, x1: a + ((b - a) * (i + 1)) / n })
  }
  return { w, d, h, island, il, ir, zf: d / 2 - OH, zb: island ? -d / 2 + OH : -d / 2, under: h - TOP_T, cuts, mods }
}

/**
 * Base cabinets with worktop: end panels, a hollow carcass (so a sink basin can sit inside),
 * recessed plinth, fronts per module chosen by `pick`, and drawers above/below appliances.
 */
function benchRun(p: Parts, f: BenchFrame, top: 'stone' | 'laminate', pick: (i: number, n: number, mw: number) => Front | null, holes: P2[][] = []) {
  const { w, d, under, zf, zb, il, ir, island } = f
  const ok = holes.filter(h => h.every(([x, z]) => Math.abs(x) < w / 2 - 0.008 && Math.abs(z) < d / 2 - 0.008))
  p.slab(top, rect(-w / 2, w / 2, -d / 2, d / 2), under, f.h, ok)
  // täcksidor at both ends, floor to worktop
  p.box('front', [il - FT, il], [0, under], [zb, zf])
  p.box('front', [ir, ir + FT], [0, under], [zb, zf])
  // hollow carcass (bottom and back only), so sink basins fit and the gaps between fronts read dark
  const back = island ? zb + FT : zb
  p.box('carcass', [il, ir], [PL, PL + 0.018], [back, zf - FT])
  p.box('carcass', [il, ir], [PL, under], [back, back + 0.016])
  if (island) p.box('front', [il, ir], [PL, under], [zb, zb + FT])
  for (const [a, b] of subtract(il, ir, f.cuts.filter(c => c.floor))) p.box('carcass', [a, b], [0, PL], [zb + (island ? PL_SET : 0.03), zf - PL_SET])
  f.mods.forEach((m, i) => {
    const k = pick(i, f.mods.length, m.x1 - m.x0)
    if (k) fronts(p, k, m.x0, m.x1, PL, under, zf)
  })
  for (const c of f.cuts) {
    const a = Math.max(il, c.x0), b = Math.min(ir, c.x1)
    if (b - a < 0.1) continue
    if (c.y0 - PL > 0.07) fronts(p, 'drawer', a, b, PL, c.y0, zf)
    if (under - c.y1 > 0.07) fronts(p, 'drawer', a, b, c.y1, under, zf)
  }
}

/**
 * Sink basin layout. 'cabinet': the item is a sink cabinet (size = module footprint, basin
 * inset); 'basin': the item is the sink itself (size = its outline on the worktop).
 */
function sinkDims(w: number, d: number, mode: 'cabinet' | 'basin' | 'deep', depth?: number) {
  if (mode === 'basin') {
    const bw = Math.max(0.2, w - 0.03), bd = Math.max(0.2, d - 0.03)
    return { bw, bd, cz: 0, depth: clamp(depth ?? 0.19, 0.08, 0.25), tapZ: -bd / 2 - 0.055 }
  }
  const bw = clamp(w - 0.14, 0.3, mode === 'deep' ? 0.5 : 0.76), bd = clamp(d - 0.2, 0.28, 0.42)
  const cz = d / 2 - 0.08 - bd / 2
  return { bw, bd, cz, depth: mode === 'deep' ? 0.26 : 0.19, tapZ: cz - bd / 2 - 0.055 }
}

function sinkHole(cx: number, zc: number, s: ReturnType<typeof sinkDims>): P2[] {
  return rect(cx - s.bw / 2, cx + s.bw / 2, zc + s.cz - s.bd / 2, zc + s.cz + s.bd / 2)
}

function tap(p: Parts, x: number, z: number, top: number, tall: number, reach: number) {
  const y = top + 0.03 + tall
  p.cyl('chrome', [x, top + 0.015, z], 0.026, 0.03)
  p.cyl('chrome', [x, top + 0.03 + tall / 2, z], 0.014, tall)
  p.sphere('chrome', [x, y, z], 0.016)
  p.cyl('chrome', [x, y, z + reach / 2], 0.012, reach, 'z')
  p.cyl('chrome', [x, y - 0.025, z + reach], 0.013, 0.05)
  p.box('chrome', [x + 0.013, x + 0.023], [top + 0.05, top + 0.13], [z - 0.006, z + 0.006])
}

/** Steel basin hanging in a worktop hole, tap behind it; inset sinks get a steel rim. */
function sink(p: Parts, cx: number, zc: number, s: ReturnType<typeof sinkDims>, top: number, rim: boolean) {
  const z = zc + s.cz, t = 0.006
  const x0 = cx - s.bw / 2, x1 = cx + s.bw / 2, z0 = z - s.bd / 2, z1 = z + s.bd / 2, yb = top - s.depth
  p.box('basin', [x0, x1], [yb - t, yb], [z0, z1])
  p.box('basin', [x0, x0 + t], [yb, top - 0.0008], [z0, z1])
  p.box('basin', [x1 - t, x1], [yb, top - 0.0008], [z0, z1])
  p.box('basin', [x0 + t, x1 - t], [yb, top - 0.0008], [z0, z0 + t])
  p.box('basin', [x0 + t, x1 - t], [yb, top - 0.0008], [z1 - t, z1])
  p.cyl('blackSteel', [cx, yb + 0.0015, z], 0.035, 0.003)
  if (rim) {
    const r = 0.022, y: Range = [top, top + 0.004]
    p.box('steel', [x0 - r, x1 + r], y, [z0 - r, z0])
    p.box('steel', [x0 - r, x1 + r], y, [z1, z1 + r])
    p.box('steel', [x0 - r, x0], y, [z0, z1])
    p.box('steel', [x1, x1 + r], y, [z0, z1])
  }
  tap(p, cx, zc + s.tapZ, top + (rim ? 0.004 : 0), s.depth > 0.22 ? 0.3 : 0.28, Math.min(0.24, s.bd * 0.5 + 0.06))
}

/** Induction hob: black glass with printed zones and a touch slider. */
function hob(p: Parts, cx: number, cz: number, gw: number, gd: number, top: number, four = false) {
  const y = top + 0.006
  p.box('blackGlass', [cx - gw / 2, cx + gw / 2], [top, y], [cz - gd / 2, cz + gd / 2])
  const wide = gw >= 0.7
  const zones: V3[] = wide
    ? [[-0.27, -0.1, 0.1], [-0.27, 0.12, 0.08], ...(four ? [] : [[0, -0.02, 0.13] as V3]), [0.27, -0.1, 0.1], [0.27, 0.12, 0.08]]
    : [[-0.14, -0.11, 0.1], [-0.14, 0.12, 0.08], [0.14, -0.1, 0.11], [0.14, 0.13, 0.075]]
  const sx = gw / (wide ? 0.78 : 0.58), sz = gd / 0.52, k = Math.min(1, Math.min(sx, sz))
  for (const [zx, zz, r] of zones) {
    const c: V3 = [cx + zx * sx, y + 0.0004, cz + zz * sz]
    p.ring('hobMark', c, r * k - 0.004, r * k)
    p.ring('hobMark', c, r * k * 0.55 - 0.003, r * k * 0.55)
  }
  p.box('hobMark', [cx - gw * 0.22, cx + gw * 0.22], [y, y + 0.0006], [cz + gd / 2 - 0.045, cz + gd / 2 - 0.035])
}

/** Built-in oven (or microwave) front: black glass, steel control strip, window, bar handle. */
function ovenFront(p: Parts, x0: number, x1: number, y0: number, y1: number, zf: number, micro = false) {
  const a = x0 + GAP / 2, b = x1 - GAP / 2, c = y0 + GAP / 2, d = y1 - GAP / 2, cx = (a + b) / 2
  p.box('blackGlass', [a, b], [c, d], [zf - 0.02, zf + 0.002])
  if (micro) {
    p.box('darkGlass', [a + 0.04, a + (b - a) * 0.68], [c + 0.05, d - 0.05], [zf + 0.002, zf + 0.003])
    p.box('screen', [b - 0.14, b - 0.05], [d - 0.09, d - 0.06], [zf + 0.002, zf + 0.003])
    p.cyl('chrome', [b - 0.095, c + 0.12, zf + 0.01], 0.02, 0.016, 'z')
    return
  }
  const strip = Math.min(0.085, (d - c) * 0.15)
  p.box('steel', [a, b], [d - strip, d], [zf + 0.002, zf + 0.005])
  p.box('screen', [cx - 0.05, cx + 0.05], [d - strip / 2 - 0.014, d - strip / 2 + 0.014], [zf + 0.005, zf + 0.006])
  for (const s of [-1, 1]) p.cyl('chrome', [cx + s * (b - a) * 0.32, d - strip / 2, zf + 0.013], 0.018, 0.016, 'z')
  p.box('darkGlass', [a + 0.08, b - 0.08], [c + 0.07, d - strip - 0.09], [zf + 0.002, zf + 0.0028])
  handle(p, cx, d - strip - 0.045, zf + 0.002, b - a - 0.1, 'h')
}

type Tall = 'doors' | 'kyl' | 'frys' | 'kylfrys' | 'ugn' | 'ugnmikro' | 'mikro'

/** One module of a tall cabinet: plinth to top at x0..x1. */
function tallModule(p: Parts, kind: Tall, x0: number, x1: number, h: number, zf: number, side: 1 | -1) {
  const door: Front = side > 0 ? 'door' : 'doorL'
  switch (kind) {
    case 'kyl':
    case 'frys':
      fronts(p, door, x0, x1, PL, h, zf, 1.05)
      // ventilation grille in the plinth
      p.box('blackSteel', [x0 + 0.06, x1 - 0.06], [0.025, 0.07], [zf - PL_SET, zf - PL_SET + 0.003])
      break
    case 'kylfrys': {
      const m = PL + 0.75
      fronts(p, door, x0, x1, PL, m, zf, 'top')
      fronts(p, door, x0, x1, m, h, zf, 'bottom')
      p.box('blackSteel', [x0 + 0.06, x1 - 0.06], [0.025, 0.07], [zf - PL_SET, zf - PL_SET + 0.003])
      break
    }
    case 'ugn':
    case 'ugnmikro': {
      const oy = clamp(h - 0.6 - (kind === 'ugnmikro' ? 0.38 : 0) - 0.45, PL + 0.15, 0.8)
      fronts(p, 'drawers2', x0, x1, PL, oy, zf)
      ovenFront(p, x0, x1, oy, oy + 0.595, zf)
      let y = oy + 0.595
      if (kind === 'ugnmikro') { ovenFront(p, x0, x1, y, y + 0.38, zf, true); y += 0.38 }
      if (h - y > 0.1) fronts(p, door, x0, x1, y, h, zf, 'bottom')
      break
    }
    case 'mikro': {
      const my = clamp(h - 0.85, PL + 0.3, 1.25)
      fronts(p, door, x0, x1, PL, my, zf, 'top')
      ovenFront(p, x0, x1, my, my + 0.38, zf, true)
      if (h - my - 0.38 > 0.1) fronts(p, door, x0, x1, my + 0.38, h, zf, 'bottom')
      break
    }
    default:
      if (h - PL > 1.6) {
        const split = PL + (h - PL) * 0.62
        fronts(p, door, x0, x1, PL, split, zf, 'top')
        fronts(p, door, x0, x1, split, h, zf, 'bottom')
      } else fronts(p, door, x0, x1, PL, h, zf, 'top')
  }
}

function tallCabinet(p: Parts, s: Spec, kinds: Tall[]) {
  const { w, d, h } = s
  const zf = d / 2
  p.box('carcass', [-w / 2, w / 2], [PL, h], [-d / 2, zf - FT])
  p.box('carcass', [-w / 2 + 0.02, w / 2 - 0.02], [0, PL], [-d / 2 + 0.03, zf - PL_SET])
  const n = Math.max(1, kinds.length), mw = w / n
  kinds.forEach((k, i) => tallModule(p, k, -w / 2 + i * mw, -w / 2 + (i + 1) * mw, h, zf, n > 1 && i % 2 === 1 ? -1 : 1))
}

// ---------------------------------------------------------------------------------------------
// Item specs: everything a model depends on, so equal specs share one geometry.
// ---------------------------------------------------------------------------------------------

interface Ctx {
  /** bench: appliance slots and worktop holes in bench coordinates */
  cuts?: Cut[]
  holes?: P2[][]
  /** köksö/tvättbänk: separate items supply these */
  noSink?: boolean
  noHob?: boolean
  noDw?: boolean
  /** appliance standing in a bench: worktop top above this item's bottom, front line in its z */
  support?: { top: number; frontZ: number | null; laminate: boolean }
  stacked?: boolean
  island?: boolean
  /** ceiling above this item's bottom */
  ceil?: number
  noFlue?: boolean
  /** hob: a downdraft vent (bänkfläkt) sits in its middle */
  vent?: boolean
  /** pantry shelving: shelf tops, spans from the data (when no ceiling is known), board thickness,
   *  and the ceiling above the shelving along its local x (lowest over its depth) */
  shelves?: number[]
  spans?: ([number, number] | null)[]
  board?: number
  ceilX?: [number, number][]
}

interface Spec {
  type: FixtureType
  w: number
  d: number
  h: number
  /** elevation above the floor (kept only where it changes the model) */
  e: number
  flags: string[]
  tall: Tall[]
  colour: string
  accent: string
  seed: number
  ctx: Ctx
}

const TYPES = new Set(Object.keys(FIXTURE_DEFAULTS))
const typeOf = (t: string): FixtureType => (TYPES.has(t) ? (t as FixtureType) : 'övrigt')

const SOFA = ['#b3ab9e', '#7f8b84', '#5f6973', '#9a8a76', '#a5a29a']
const CHAIR = ['#a98a62', '#7e8e80', '#9c6b56', '#66727e', '#b7a58a']
const BED = ['#8d877d', '#a4a9a6', '#6f7a80', '#b0a089']
const THROW = ['#7d8a82', '#b59a7a', '#8a94a3', '#a77f6c', '#c2b49a']
const RUG = ['#cbc2b2', '#a8afa6', '#b9a48e', '#8f979c', '#d2cdc3']
const BORDER = ['#a59c8b', '#858c84', '#957f69', '#6d757a', '#b3ad9f']
const PILLOW = ['#c7a46b', '#8e9a8a', '#b07a63', '#5e6b74', '#d9d2c4']

/** Splits a tall cabinet's name ("Högskåp K/UGN/F", "med ugn och mikro") into module kinds. */
function tallKinds(name: string, w: number): Tall[] {
  const n = Math.max(1, Math.round(w / 0.6))
  const toks: Tall[] = []
  for (const word of name.toLowerCase().split(/[\s/,+&()–-]+/)) {
    if (!word) continue
    if (word === 'k' || word.startsWith('kyl')) toks.push('kyl')
    else if (word === 'f' || word.startsWith('frys')) toks.push('frys')
    else if (word.startsWith('ugn') || word === 'u') toks.push('ugn')
    else if (word.startsWith('mikro') || word === 'mvo' || word === 'micro') toks.push('mikro')
    else if (word.startsWith('kombi')) toks.push('kylfrys')
    else if (word.startsWith('städ')) toks.push('doors')
  }
  const merged: Tall[] = []
  for (const t of toks) {
    const last = merged[merged.length - 1]
    const crowded = toks.length > n || n === 1
    if (crowded && last === 'ugn' && t === 'mikro') merged[merged.length - 1] = 'ugnmikro'
    else if (crowded && last === 'kyl' && t === 'frys') merged[merged.length - 1] = 'kylfrys'
    else if (crowded && last === 'frys' && t === 'kyl') merged[merged.length - 1] = 'kylfrys'
    else merged.push(t)
  }
  const out = merged.slice(0, n)
  while (out.length < n) out.push('doors')
  return out
}

function flagsOf(it: FixtureItem): string[] {
  const n = (it.name ?? '').toLowerCase(), r = it.roomType ?? ''
  const f: string[] = []
  const test = (re: RegExp, flag: string, s = n) => { if (re.test(s)) f.push(flag) }
  // a utility room's bench is laminate; the room's type says where the item stands
  if (it.type === 'tvättbänk' || ((r === 'laundry' || r === 'storage' || r === 'garage' || /laminat|grovkök/.test(n)) && !/sten|kvarts|granit|komposit/.test(n))) f.push('lam')
  if (r === 'bathroom' || r === 'wc') f.push('bath')
  test(/låd/, 'drawers')
  test(/nisch/, 'nisch')
  test(/vänster/, 'left')
  test(/walk.?in|öppen dusch/, 'walkin')
  if ((it.shape ?? '').toLowerCase().startsWith('rund') || /\brund|\brunt|oval|ø/.test(n)) f.push('round')
  test(/skjut/, 'sliding')
  test(/bänkfläkt|i hällen|downdraft|häll med fläkt/, 'downdraft')
  test(/integrerad|utdrag|inbyggd|i skåp|i högskåp/, 'integrated')
  test(/kombi|kyl.*frys|frys.*kyl/, 'combi')
  test(/\bvit/, 'white')
  test(/mikro|micro/, 'micro')
  test(/klädstång/, 'rail')
  test(/sängbord|nattduksbord|nattygsbord/, 'nightstand')
  test(/soffbord|sidobord|kaffebord/, 'coffee')
  test(/rör|skorsten|kanal/, 'pipe')
  test(/4\s*zon|fyra zon/, 'zones4')
  test(/utan diskho|utan häll|arbetsö|arbetsbänk/, 'plain')
  if (it.style) f.push(`style:${it.style}`)
  if (it.ivy) f.push('ivy')
  const seats = /(\d)\s*-?\s*sits/.exec(n)
  if (seats) f.push(`seats${seats[1]}`)
  return f
}

/** Auto colours per type (main, accent), picked by the item's id so a room does not look uniform. */
const AUTO: Partial<Record<FixtureType, [string[], string[]]>> = {
  soffa: [SOFA, PILLOW], hörnsoffa: [SOFA, PILLOW], fåtölj: [CHAIR, PILLOW], puff: [CHAIR, PILLOW],
  säng: [BED, THROW], dubbelsäng: [BED, THROW], enkelsäng: [BED, THROW],
  matta: [RUG, BORDER], 'matta-rund': [RUG, BORDER], kontorsstol: [['#4a4d50', '#5f6973', '#7f8b84'], PILLOW],
  hallbänk: [SOFA, PILLOW], handdukstork: [['#f2efe8', '#c9b79c', '#7f8b84', '#5f6973'], PILLOW],
  golvlampa: [['#f1ece2', '#d9cfbf'], PILLOW], bordslampa: [['#f1ece2', '#d9cfbf'], ['#e9e4da', '#8a9a8c', '#2e3236']],
  pendellampa: [['#1f1f1f', '#e9e6df', '#7f8b84', '#c8a35a'], PILLOW], krukväxt: [['#ece8df', '#b8693f', '#3b3d3f', '#9aa59a'], PILLOW],
  gardin: [['#ece7dc', '#d6cbb8', '#a9b3a0', '#8a94a3'], PILLOW], tavla: [['#d8cdb9', '#9fb0b3', '#c9a28a', '#e7e1d5'], ['#c75b3a', '#e0b64a', '#3e5a6e']],
  klädkrokar: [PILLOW, ['#3e4a5a', '#a8644a', '#c4a24c']],
  // outdoors: black like the house, unless a colour is picked; cushions in calm outdoor fabrics
  'förråd-stort': [['#262626'], ['#d9d4c8']], 'förråd-litet': [['#262626'], ['#d9d4c8']], cykelställ: [['#262626'], ['#d9d4c8']],
  'sophus-2': [['#262626'], ['#d9d4c8']], 'sophus-3': [['#262626'], ['#d9d4c8']], 'sophus-4': [['#262626'], ['#d9d4c8']],
  plank: [['#2a2a2a'], ['#2a2a2a']], loungesoffa: [['#d6cfc2', '#a9ada3', '#5d6466'], PILLOW], solstolar: [['#d6cfc2', '#8c9a90', '#5d6466'], PILLOW],
  parasoll: [['#e9e4d8', '#b9b3a6', '#4d5457'], PILLOW], bil: [['#2f3439', '#d8d9d6', '#8a9196', '#5b2a2a', '#25384d'], PILLOW],
}
const SEEDED = new Set<FixtureType>(['hylla', 'krukväxt', 'skohylla', 'skafferi', 'tavla', 'buske', 'träd-litet', 'träd-stort', 'planteringslåda'])
for (const [name, nb] of Object.entries(NEW_BUILDERS)) {
  if (nb.auto) (AUTO as Record<string, [string[], string[]]>)[name] = nb.auto
  if (nb.seeded) SEEDED.add(name as FixtureType)
}

/** Flags that follow from where and how an item stands, not from what it is. */
function placeFlags(it: FixtureItem): string[] {
  const r = it.roomType ?? '', f: string[] = []
  if (it.type === 'tvättbänk' || r === 'laundry' || r === 'storage' || r === 'garage') f.push('lam')
  if (r === 'bathroom' || r === 'wc') f.push('bath')
  if ((it.shape ?? '').toLowerCase().startsWith('rund')) f.push('round')
  if (it.style) f.push(`style:${it.style}`)
  if (it.ivy) f.push('ivy')
  return f
}

function specOf(it: FixtureItem, ctx: Ctx): Spec {
  const type = typeOf(it.type)
  const w = Math.max(0.05, Number(it.size?.[0]) || FIXTURE_DEFAULTS[type].size[0])
  const d = Math.max(0.05, Number(it.size?.[1]) || FIXTURE_DEFAULTS[type].size[1])
  const h = Math.max(0.005, Number(it.height) || FIXTURE_DEFAULTS[type].height)
  // an item from the catalogue is what its row says it is; only older data is read from its name
  const row = it.catalogId ? catalog.get(it.catalogId) : undefined
  const params = row ? (row.model.kind === 'procedural' ? row.model.params : row.model.placeholder.params) : null
  const flags = params ? [...new Set([...placeFlags(it), ...(params.flags ?? [])])] : flagsOf(it)
  // a copy made as "En till likadan" looks like the piece it was copied from (params.lookOf: that piece's id)
  const k = hash(typeof it.params?.lookOf === 'string' ? it.params.lookOf : it.id)
  const auto = AUTO[type]
  const e = type === 'diskho' || type === 'spishäll' || type === 'fläkt' || type === 'ugn' ? Number(it.elevation) || 0 : 0
  return {
    type, w, d, h, e, flags,
    tall: type === 'högskåp' ? (params?.tall?.length ? (params.tall as Tall[]) : tallKinds(it.name ?? '', w)) : [],
    colour: auto ? auto[0][k % auto[0].length] : '',
    accent: auto ? auto[1][(k >>> 8) % auto[1].length] : '',
    seed: type === 'hylla' ? Math.round(w * 100) * 7 + Math.round(h * 100) : SEEDED.has(type) ? k % 997 : 0,
    ctx,
  }
}

const specKey = (s: Spec) => JSON.stringify(s, (_, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v))

// ---------------------------------------------------------------------------------------------
// Models per type
// ---------------------------------------------------------------------------------------------

/** under-counter integrated appliance front (dishwasher, fridge drawer) when it stands in a bench */
function counterFront(p: Parts, s: Spec, kind: Front) {
  const sup = s.ctx.support!
  const zf = sup.frontZ ?? s.d / 2 - OH
  fronts(p, kind, -s.w / 2, s.w / 2, PL, sup.top - TOP_T, zf)
}

function laundry(p: Parts, s: Spec, dryer: boolean) {
  const { w, d, h } = s
  const zf = s.ctx.support?.frontZ ?? d / 2
  const y0 = s.ctx.stacked ? 0.025 : 0
  if (s.ctx.stacked) p.box('carcass', [-w / 2, w / 2], [0, y0], [-d / 2, zf])
  const face = zf - 0.006
  p.rbox('appliance', [-w / 2, w / 2], [y0, h], [-d / 2, face], 0.015)
  const cp = 0.12
  p.box('carcass', [-w / 2 + 0.004, w / 2 - 0.004], [h - cp - 0.003, h - cp], [face, face + 0.0012])
  // detergent / condensate drawer, display and program knob
  p.box('appliance', [-w / 2 + 0.025, -w / 2 + 0.2], [h - cp + 0.015, h - 0.015], [face, face + 0.005])
  p.box('carcass', [-w / 2 + 0.08, -w / 2 + 0.145], [h - cp + 0.022, h - cp + 0.034], [face + 0.005, face + 0.006])
  p.box('screen', [-0.03, 0.11], [h - cp / 2 - 0.02, h - cp / 2 + 0.02], [face, face + 0.003])
  p.cyl('chrome', [w / 2 - 0.1, h - cp / 2, face + 0.012], 0.03, 0.024, 'z')
  // round door
  const r = Math.min(w * 0.3, (h - y0 - cp) * 0.4), cy = y0 + (h - y0 - cp) * 0.48 + 0.01
  p.cyl(dryer ? 'carcass' : 'appliance', [0, cy, face + 0.008], r + 0.028, 0.016, 'z', r + 0.028, 40)
  p.torus(dryer ? 'iron' : 'chrome', [0, cy, face + 0.018], r, 0.018)
  p.cyl('darkGlass', [0, cy, face + 0.018], r - 0.008, 0.012, 'z', r - 0.008, 40)
  p.box(dryer ? 'iron' : 'chrome', [r + 0.006, r + 0.03], [cy - 0.05, cy + 0.05], [face + 0.004, face + 0.026])
  // kick line and service hatch
  p.box('carcass', [-w / 2 + 0.01, w / 2 - 0.01], [y0 + 0.06, y0 + 0.063], [face, face + 0.0012])
  p.box('carcass', [w / 2 - 0.17, w / 2 - 0.04], [y0 + 0.015, y0 + 0.05], [face, face + 0.0012])
}

function sofa(p: Parts, s: Spec, armchair: boolean) {
  const { w, d, h } = s
  const f = `fab:${s.colour}`
  const legH = armchair ? 0.16 : 0.1
  const arm = Math.min(armchair ? 0.11 : 0.17, w * 0.14)
  const seatH = Math.min(h - 0.2, 0.44)
  const armH = Math.min(h - 0.12, seatH + (armchair ? 0.2 : 0.18))
  const backD = Math.min(0.2, d * 0.25)
  for (const lx of [-w / 2 + 0.06, w / 2 - 0.06]) {
    for (const lz of [-d / 2 + 0.06, d / 2 - 0.06]) p.cyl('oak', [lx, legH / 2, lz], 0.018, legH, 'y', armchair ? 0.012 : 0.018, 10)
  }
  p.rbox(f, [-w / 2, w / 2], [legH, seatH - 0.14], [-d / 2, d / 2], 0.02)
  for (const sx of [-1, 1]) p.rbox(f, sx < 0 ? [-w / 2, -w / 2 + arm] : [w / 2 - arm, w / 2], [legH, armH], [-d / 2, d / 2], 0.045, 3)
  p.rbox(f, [-w / 2 + arm, w / 2 - arm], [seatH - 0.14, h - 0.1], [-d / 2, -d / 2 + 0.12], 0.03)
  const named = Number(s.flags.find(f => f.startsWith('seats'))?.slice(5))
  const n = armchair ? 1 : named > 0 && named < 7 ? named : Math.max(1, Math.round((w - 2 * arm) / 0.65))
  const cw = (w - 2 * arm) / n
  const backH = h - seatH - 0.01
  for (let i = 0; i < n; i++) {
    const x0 = -w / 2 + arm + i * cw
    p.rbox(f, [x0 + 0.004, x0 + cw - 0.004], [seatH - 0.15, seatH], [-d / 2 + backD, d / 2 - 0.005], 0.05, 3)
    p.obox(f, [cw - 0.012, backH, 0.17], [x0 + cw / 2, seatH + backH / 2 - 0.005, -d / 2 + backD - 0.065], [-0.17, 0, 0], 0.06, 3)
  }
  if (!armchair && w > 1.4) {
    for (const sx of [-1, 1]) {
      p.obox(`fab:${s.accent}`, [0.42, 0.4, 0.13], [sx * (w / 2 - arm - 0.26), seatH + 0.18, -d / 2 + backD + 0.06], [-0.3, -sx * 0.22, sx * 0.05], 0.06, 3)
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Outdoors: the garden catalogue (engine/garden.ts). Same frame as everything else: x across the
// width, y up, +z the front (a shed's door, the seat side of a sofa). Shapes and colours are
// illustration; sizes come from the item.
// ---------------------------------------------------------------------------------------------

/** A prism along x from x0 to x1 with a profile given as [z, y] points (counter-clockwise seen from +x). */
function prism(p: Parts, mat: string, profile: P2[], x0: number, x1: number) {
  // the shape lies in (u, v) = (−z, y) and is extruded along +x, which keeps the winding outward
  const shape = new THREE.Shape(profile.map(([z, y]) => new THREE.Vector2(-z, y)))
  const g = new THREE.ExtrudeGeometry(shape, { depth: x1 - x0, bevelEnabled: false })
  g.applyMatrix4(new THREE.Matrix4().set(0, 0, 1, x0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1))
  p.add(mat, g)
}

/** A lumpy ball (shrub, tree crown), centred at c with radii r, from a seeded icosahedron. */
function lump(p: Parts, mat: string, c: V3, r: V3, seed: number) {
  const g = new THREE.IcosahedronGeometry(1, 2)
  const pos = g.attributes.position
  const rr = rng(seed)
  const bumps = Array.from({ length: 6 }, () => [rr() * 2 - 1, rr() * 2 - 1, rr() * 2 - 1, 0.08 + rr() * 0.12] as const)
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
    let k = 1
    for (const [bx, by, bz, a] of bumps) k += a * Math.max(0, x * bx + y * by + z * bz) ** 2
    pos.setXYZ(i, x * k * r[0] + c[0], y * k * r[1] * (y < 0 ? 0.8 : 1) + c[1], z * k * r[2] + c[2])
  }
  g.deleteAttribute('normal')
  g.deleteAttribute('uv')
  const merged = mergeVertices(g)
  g.dispose()
  merged.computeVertexNormals()
  p.add(mat, merged)
}

/** Vertical battens on the walls of a box-shaped building, so the paint reads as board cladding. */
function battens(p: Parts, mat: string, w: number, d: number, y0: number, y1: number, inset: number) {
  const step = 0.24
  for (let x = -w / 2 + inset + step / 2; x < w / 2 - inset; x += step) {
    p.box(mat, [x - 0.018, x + 0.018], [y0, y1], [d / 2 - inset, d / 2 - inset + 0.018])
    p.box(mat, [x - 0.018, x + 0.018], [y0, y1], [-d / 2 + inset - 0.018, -d / 2 + inset])
  }
  for (let z = -d / 2 + inset + step / 2; z < d / 2 - inset; z += step) {
    p.box(mat, [w / 2 - inset, w / 2 - inset + 0.018], [y0, y1], [z - 0.018, z + 0.018])
    p.box(mat, [-w / 2 + inset - 0.018, -w / 2 + inset], [y0, y1], [z - 0.018, z + 0.018])
  }
}

/** Pent roof (pulpettak) over a box, high at the front, with 0.1 m eaves. */
function pentRoof(p: Parts, mat: string, w: number, d: number, front: number, back: number) {
  const a = Math.atan2(front - back, d)
  const L = Math.hypot(d, front - back) + 0.24
  p.obox(mat, [w + 0.2, 0.05, L], [0, (front + back) / 2 + 0.025, 0], [-a, 0, 0])
}

function shed(p: Parts, s: Spec) {
  const { w, d, h } = s
  const wall = `paint:${s.colour}`, trim = `paint:${s.accent}`
  const t = 0.03, back = h - Math.min(0.35, d * 0.15)
  p.box('stone:#9a9890', [-w / 2, w / 2], [0, 0.06], [-d / 2, d / 2])
  prism(p, wall, [[-d / 2 + t, 0.06], [d / 2 - t, 0.06], [d / 2 - t, h - 0.08], [-d / 2 + t, back - 0.08]], -w / 2 + t, w / 2 - t)
  battens(p, wall, w, d, 0.06, back - 0.1, t)
  pentRoof(p, 'roofSheet', w, d, h - 0.04, back - 0.04)
  // door (double on the bigger shed) in a light frame, with a handle
  const dw = w >= 2.6 ? 1.4 : 0.9, dh = Math.min(1.95, h - 0.3), zf = d / 2 - t
  p.box(trim, [-dw / 2 - 0.05, dw / 2 + 0.05], [0.06, dh + 0.11], [zf, zf + 0.025])
  p.box(wall, [-dw / 2, dw / 2], [0.08, dh + 0.06], [zf + 0.025, zf + 0.045])
  if (dw > 1) p.box(trim, [-0.006, 0.006], [0.08, dh + 0.06], [zf + 0.045, zf + 0.05])
  p.box('steel', [dw > 1 ? 0.04 : dw / 2 - 0.12, dw > 1 ? 0.06 : dw / 2 - 0.1], [0.95, 1.12], [zf + 0.045, zf + 0.075])
  // a small window on the right side
  if (d >= 1.4) p.box('darkGlass', [w / 2 - t, w / 2 - t + 0.025], [1.3, 1.7], [-0.3, 0.3])
}

function bike(p: Parts, x: number, z0: number, z1: number) {
  const r = 0.33, y = r + 0.02
  for (const z of [z0, z1]) {
    p.put('rubber', new THREE.TorusGeometry(r, 0.022, 8, 32), [x, y, z], [0, Math.PI / 2, 0])
    p.put('alu', new THREE.CylinderGeometry(0.02, 0.02, 0.06, 10), [x, y, z], [0, 0, Math.PI / 2])
  }
  const zm = (z0 + z1) / 2
  stick(p, 'alu', [x, y, z0], [x, 0.45, zm - 0.05], 0.016)
  stick(p, 'alu', [x, 0.45, zm - 0.05], [x, y, z1], 0.016)
  stick(p, 'alu', [x, 0.45, zm - 0.05], [x, 0.82, zm - 0.12], 0.016)
  stick(p, 'alu', [x, 0.82, zm - 0.12], [x, 0.78, z1 - 0.12], 0.016)
  stick(p, 'alu', [x, 0.78, z1 - 0.12], [x, y, z1], 0.016)
  p.box('rubber', [x - 0.08, x + 0.08], [0.83, 0.87], [zm - 0.24, zm - 0.02])
  p.box('alu', [x - 0.25, x + 0.25], [0.95, 0.97], [z1 - 0.08, z1 - 0.06])
}

function bikeShelter(p: Parts, s: Spec) {
  const { w, d, h } = s
  const post = `paint:${s.colour}`, back = h - 0.25
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * (w / 2 - 0.08), z = sz * (d / 2 - 0.08)
    p.box(post, [x - 0.035, x + 0.035], [0, sz > 0 ? h - 0.05 : back - 0.05], [z - 0.035, z + 0.035])
  }
  pentRoof(p, 'polycarb', w - 0.05, d - 0.05, h - 0.03, back - 0.03)
  p.box(post, [-w / 2 + 0.05, w / 2 - 0.05], [h - 0.12, h - 0.05], [d / 2 - 0.115, d / 2 - 0.045])
  // a slatted back wall against the weather
  for (let x = -w / 2 + 0.15; x < w / 2 - 0.1; x += 0.1) p.box('tryck', [x - 0.03, x + 0.03], [0.1, back - 0.1], [-d / 2 + 0.05, -d / 2 + 0.075])
  const n = Math.max(1, Math.min(4, Math.floor(w / 0.75)))
  for (let i = 0; i < n; i++) bike(p, -w / 2 + (w * (i + 0.5)) / n, -d / 2 + 0.35, Math.min(d / 2 - 0.2, -d / 2 + 1.45))
}

function binShelter(p: Parts, s: Spec, n: number) {
  const { w, d, h } = s
  const frame = `paint:${s.colour}`
  const bay = (w - 0.06) / n
  for (let i = 0; i <= n; i++) {
    const x = -w / 2 + 0.03 + i * bay
    p.box(frame, [x - 0.03, x + 0.03], [0, h - 0.06], [-d / 2, d / 2])
  }
  p.box(frame, [-w / 2, w / 2], [0, h - 0.06], [-d / 2, -d / 2 + 0.03])
  // sedum on the lid (common on soptunnetak; illustration)
  p.box(frame, [-w / 2 - 0.03, w / 2 + 0.03], [h - 0.08, h - 0.03], [-d / 2 - 0.03, d / 2 + 0.05])
  p.box('crown:#7f8f4a', [-w / 2, w / 2], [h - 0.03, h], [-d / 2, d / 2 + 0.02])
  for (let i = 0; i < n; i++) {
    const x0 = -w / 2 + 0.06 + i * bay, x1 = x0 + bay - 0.06
    // a wheelie bin behind each slatted door
    const bx = (x0 + x1) / 2
    p.rbox('bin', [bx - 0.29, bx + 0.29], [0, 1.0], [-d / 2 + 0.08, -d / 2 + 0.8], 0.03)
    p.box('bin', [bx - 0.3, bx + 0.3], [1.0, 1.06], [-d / 2 + 0.06, -d / 2 + 0.84])
    for (let x = x0 + 0.02; x < x1 - 0.03; x += 0.075) p.box(frame, [x, x + 0.055], [0.06, h - 0.14], [d / 2 - 0.03, d / 2])
    p.box('steel', [x1 - 0.08, x1 - 0.06], [h * 0.55, h * 0.55 + 0.14], [d / 2, d / 2 + 0.03])
  }
}

/** Plank or screen: posts at the ends, boards by style (plank, spjäl, nät), and ivy on both faces. */
function screen(p: Parts, s: Spec) {
  const { w, d, h } = s
  const wood = `paint:${s.colour}`
  const style = s.flags.find(f => f.startsWith('style:'))?.slice(6) ?? 'plank'
  const t = Math.min(0.045, d)
  for (const sx of [-1, 1]) p.box(wood, [sx * (w / 2 - 0.045) - 0.045, sx * (w / 2 - 0.045) + 0.045], [0, h + 0.03], [-0.045, 0.045])
  const x0 = -w / 2 + 0.09, x1 = w / 2 - 0.09
  if (style === 'spjäl') {
    for (let x = x0 + 0.01; x < x1 - 0.03; x += 0.075) p.box(wood, [x, x + 0.045], [0.05, h - 0.02], [-t / 2, t / 2])
    for (const y of [0.25, h - 0.25]) p.box(wood, [x0, x1], [y - 0.035, y + 0.035], [-t / 2 - 0.02, -t / 2])
  } else if (style === 'nät') {
    p.box('mesh', [x0, x1], [0.05, h - 0.02], [-0.004, 0.004])
    for (const y of [0.05, h - 0.04]) p.box('alu', [x0, x1], [y - 0.015, y + 0.015], [-0.012, 0.012])
  } else {
    for (let y = 0.05; y < h - 0.05; y += 0.125) p.box(wood, [x0, x1], [y, Math.min(h - 0.02, y + 0.12)], [-t / 2, t / 2])
  }
  if (s.flags.includes('ivy')) ivy(p, w, h, t, s.seed)
}

/** Murgröna covering a screen or fence on both faces: a leafy layer with lumps. */
function ivy(p: Parts, w: number, h: number, t: number, seed: number) {
  const z = t / 2 + 0.035
  p.box('ivy', [-w / 2, w / 2], [0.02, h], [-z, z])
  const r = rng(seed + 5)
  const n = Math.max(3, Math.round(w * h * 1.6))
  for (let i = 0; i < n; i++) {
    const side = i % 2 ? 1 : -1
    lump(p, 'ivy', [(r() - 0.5) * (w - 0.3), 0.2 + r() * (h - 0.35), side * z], [0.12 + r() * 0.12, 0.1 + r() * 0.1, 0.05 + r() * 0.03], seed + i * 7)
  }
}

function tree(p: Parts, s: Spec, big: boolean) {
  const { w, d, h } = s
  const r = rng(s.seed + 3)
  const trunkTop = h * (big ? 0.42 : 0.38)
  p.cyl('trunk', [0, trunkTop / 2, 0], big ? 0.12 : 0.06, trunkTop, 'y', big ? 0.16 : 0.08, 12)
  const greens = ['#56763a', '#62823f', '#4c6b34', '#6c8744']
  const cy = trunkTop + (h - trunkTop) * 0.5, ry = (h - trunkTop) / 2
  const n = big ? 7 : 5
  lump(p, `canopy:${greens[s.seed % greens.length]}`, [0, cy, 0], [w * 0.36, ry * 0.85, d * 0.36], s.seed)
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + r()
    const k = 0.22 + r() * 0.1
    lump(p, `canopy:${greens[(s.seed + i) % greens.length]}`, [Math.cos(a) * w * k, cy + (r() - 0.4) * ry * 0.6, Math.sin(a) * d * k], [w * (0.18 + r() * 0.08), ry * (0.45 + r() * 0.2), d * (0.18 + r() * 0.08)], s.seed + i * 13)
  }
}

const GARDEN_B: Record<'förråd-stort' | 'förråd-litet' | 'cykelställ' | 'sophus-2' | 'sophus-3' | 'sophus-4' | 'trädäck' | 'plattor' | 'plank' | 'buske' | 'träd-litet' | 'träd-stort' | 'planteringslåda' | 'loungesoffa' | 'matgrupp-ute' | 'solstolar' | 'parasoll' | 'grill' | 'bil', (p: Parts, s: Spec) => void> = {
  'förråd-stort': shed,
  'förråd-litet': shed,
  cykelställ: bikeShelter,
  'sophus-2': (p, s) => binShelter(p, s, 2),
  'sophus-3': (p, s) => binShelter(p, s, 3),
  'sophus-4': (p, s) => binShelter(p, s, 4),
  trädäck(p, s) {
    const { w, d, h } = s
    // pressure-treated skirt boards round a frame, deck boards on top as on the balcony
    p.box('tryck', [-w / 2, w / 2], [0, h - 0.028], [-d / 2, d / 2])
    p.box('surf:deck-wood', [-w / 2, w / 2], [h - 0.028, h], [-d / 2, d / 2])
  },
  plattor(p, s) {
    p.box('surf:paving', [-s.w / 2, s.w / 2], [0, s.h], [-s.d / 2, s.d / 2])
  },
  plank: screen,
  buske(p, s) {
    const { w, d, h } = s
    const r = rng(s.seed + 9)
    const greens = ['#4f6e36', '#5a7a3c', '#66853f', '#47652f']
    lump(p, `crown:${greens[s.seed % greens.length]}`, [0, h * 0.5, 0], [w * 0.45, h * 0.5, d * 0.45], s.seed)
    for (let i = 0; i < 3; i++) {
      const a = r() * Math.PI * 2
      lump(p, `crown:${greens[(s.seed + i + 1) % greens.length]}`, [Math.cos(a) * w * 0.18, h * (0.4 + r() * 0.2), Math.sin(a) * d * 0.18], [w * 0.3, h * 0.35, d * 0.3], s.seed + i * 11)
    }
  },
  'träd-litet': (p, s) => tree(p, s, false),
  'träd-stort': (p, s) => tree(p, s, true),
  planteringslåda(p, s) {
    const { w, d, h } = s
    const t = 0.035
    p.box('tryck', [-w / 2, w / 2], [0, h], [d / 2 - t, d / 2])
    p.box('tryck', [-w / 2, w / 2], [0, h], [-d / 2, -d / 2 + t])
    p.box('tryck', [-w / 2, -w / 2 + t], [0, h], [-d / 2 + t, d / 2 - t])
    p.box('tryck', [w / 2 - t, w / 2], [0, h], [-d / 2 + t, d / 2 - t])
    p.box('soil', [-w / 2 + t, w / 2 - t], [0, h - 0.05], [-d / 2 + t, d / 2 - t])
    const r = rng(s.seed + 2)
    const n = Math.max(2, Math.round(w / 0.3))
    for (let i = 0; i < n; i++) lump(p, i % 2 ? 'crown:#6f8a44' : 'crown:#56763a', [-w / 2 + t + ((w - 2 * t) * (i + 0.5)) / n, h + 0.06, (r() - 0.5) * (d - 0.15)], [0.13, 0.14 + r() * 0.08, 0.12], s.seed + i)
  },
  loungesoffa(p, s) {
    const { w, d, h } = s
    const frame = 'blackSteel', fab = `fab:${s.colour}`
    const seat = 0.4
    p.rbox(frame, [-w / 2, w / 2], [0.06, seat - 0.12], [-d / 2, d / 2], 0.02)
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.box(frame, [sx * (w / 2 - 0.04) - 0.025, sx * (w / 2 - 0.04) + 0.025], [0, 0.07], [sz * (d / 2 - 0.04) - 0.025, sz * (d / 2 - 0.04) + 0.025])
    p.rbox(frame, [-w / 2, w / 2], [seat - 0.12, h - 0.05], [-d / 2, -d / 2 + 0.08], 0.02)
    for (const sx of [-1, 1]) p.rbox(frame, [sx > 0 ? w / 2 - 0.08 : -w / 2, sx > 0 ? w / 2 : -w / 2 + 0.08], [seat - 0.12, seat + 0.18], [-d / 2, d / 2], 0.02)
    const n = Math.max(2, Math.round((w - 0.16) / 0.7))
    const cw = (w - 0.16) / n
    for (let i = 0; i < n; i++) {
      const x0 = -w / 2 + 0.08 + i * cw
      p.rbox(fab, [x0 + 0.005, x0 + cw - 0.005], [seat - 0.12, seat], [-d / 2 + 0.08, d / 2 - 0.01], 0.04, 3)
      p.rbox(fab, [x0 + 0.01, x0 + cw - 0.01], [seat, h + 0.02], [-d / 2 + 0.08, -d / 2 + 0.24], 0.05, 3)
    }
    p.rbox(`fab:${s.accent}`, [w / 2 - 0.5, w / 2 - 0.12], [seat, seat + 0.36], [-d / 2 + 0.24, -d / 2 + 0.36], 0.06, 3)
  },
  'matgrupp-ute'(p, s) {
    const { w, d, h } = s
    const tw = Math.max(0.9, w - 0.3), td = Math.min(0.95, d - 0.9)
    p.rbox('teak', [-tw / 2, tw / 2], [h - 0.035, h], [-td / 2, td / 2], 0.006)
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.box('teak', [sx * (tw / 2 - 0.08) - 0.03, sx * (tw / 2 - 0.08) + 0.03], [0, h - 0.035], [sz * (td / 2 - 0.08) - 0.03, sz * (td / 2 - 0.08) + 0.03])
    const per = Math.max(1, Math.floor(tw / 0.6))
    for (const side of [-1, 1]) {
      for (let i = 0; i < per; i++) {
        const x = -tw / 2 + (tw * (i + 0.5)) / per
        const zc = side * (td / 2 + 0.22)
        const z0 = zc - 0.24, z1 = zc + 0.24
        const back = side > 0 ? z1 : z0
        for (const lx of [-0.2, 0.2]) for (const lz of [z0 + 0.03, z1 - 0.03]) p.box('alu', [x + lx - 0.015, x + lx + 0.015], [0, 0.44], [lz - 0.015, lz + 0.015])
        p.rbox('teak', [x - 0.22, x + 0.22], [0.42, 0.45], [z0, z1], 0.005)
        p.rbox('teak', [x - 0.22, x + 0.22], [0.62, 0.86], [back - 0.02 * side - 0.015, back - 0.02 * side + 0.015], 0.005)
        for (const lx of [-0.2, 0.2]) p.box('alu', [x + lx - 0.012, x + lx + 0.012], [0.44, 0.86], [back - 0.012, back + 0.012])
      }
    }
  },
  solstolar(p, s) {
    const { w, d } = s
    const n = w > 1.2 ? 2 : 1
    const lw = Math.min(0.68, (w - 0.1 * (n - 1)) / n)
    for (let i = 0; i < n; i++) {
      const x = n === 1 ? 0 : (i ? 1 : -1) * (lw / 2 + 0.05)
      for (const sx of [-1, 1]) p.box('alu', [x + sx * (lw / 2 - 0.02) - 0.015, x + sx * (lw / 2 - 0.02) + 0.015], [0.25, 0.28], [-d / 2 + 0.05, d / 2 - 0.05])
      for (const sx of [-1, 1]) for (const z of [-d / 2 + 0.1, d / 2 - 0.1]) p.box('alu', [x + sx * (lw / 2 - 0.02) - 0.015, x + sx * (lw / 2 - 0.02) + 0.015], [0, 0.26], [z - 0.015, z + 0.015])
      // seat towards the front, the back raised at the rear
      p.rbox(`fab:${s.colour}`, [x - lw / 2 + 0.03, x + lw / 2 - 0.03], [0.28, 0.33], [-d / 2 + 0.6, d / 2 - 0.04], 0.025, 2)
      p.obox(`fab:${s.colour}`, [lw - 0.06, 0.05, 0.66], [x, 0.5, -d / 2 + 0.33], [-0.75, 0, 0], 0.025)
    }
  },
  parasoll(p, s) {
    const { w, h } = s
    const r = w / 2
    p.cyl('iron', [0, 0.04, 0], 0.25, 0.08, 'y', 0.27, 24)
    p.cyl('alu', [0, h / 2, 0], 0.022, h, 'y', 0.022, 12)
    const top = h - 0.05, drop = Math.min(0.55, r * 0.35)
    const g = new THREE.LatheGeometry([new THREE.Vector2(0.001, top), new THREE.Vector2(r * 0.5, top - drop * 0.4), new THREE.Vector2(r, top - drop), new THREE.Vector2(r - 0.01, top - drop - 0.12)], 8)
    p.add(`fab:${s.colour}`, g)
    // the underside of the canopy, so it is not see-through from below
    const u = new THREE.LatheGeometry([new THREE.Vector2(r - 0.01, top - drop - 0.005), new THREE.Vector2(r * 0.5, top - drop * 0.4 - 0.005), new THREE.Vector2(0.001, top - 0.005)], 8)
    p.add(`fab:${s.colour}`, u)
    p.cyl('alu', [0, top + 0.06, 0], 0.03, 0.12, 'y', 0.03, 10)
  },
  grill(p, s) {
    const { w, d, h } = s
    const cw = Math.min(0.75, w * 0.6), body = 0.82
    p.box('blackSteel', [-cw / 2, cw / 2], [0.12, body], [-d / 2 + 0.04, d / 2 - 0.04])
    p.box('inox', [-cw / 2 + 0.02, cw / 2 - 0.02], [0.18, body - 0.06], [d / 2 - 0.04, d / 2 - 0.035])
    p.box('steel', [-cw / 2 + 0.06, cw / 2 - 0.06], [body - 0.14, body - 0.12], [d / 2 - 0.035, d / 2 - 0.005])
    for (const sx of [-1, 1]) p.box('inox', [sx > 0 ? cw / 2 : -w / 2, sx > 0 ? w / 2 : -cw / 2], [body - 0.03, body], [-d / 2 + 0.06, d / 2 - 0.06])
    const lid = new THREE.CylinderGeometry((d - 0.1) / 2, (d - 0.1) / 2, cw, 24, 1, false, 0, Math.PI)
    p.put('blackSteel', lid, [0, body, 0], [Math.PI / 2, 0, Math.PI / 2])
    p.box('steel', [-cw / 2 + 0.1, cw / 2 - 0.1], [body + (d - 0.1) / 2 - 0.02, body + (d - 0.1) / 2], [d / 2 - 0.02, d / 2 + 0.03])
    for (const sx of [-1, 1]) p.cyl('rubber', [sx * (cw / 2 - 0.06), 0.07, 0], 0.07, 0.04, 'x', 0.07, 16)
    p.box('blackSteel', [-cw / 2 + 0.02, cw / 2 - 0.02], [0.02, 0.12], [-d / 2 + 0.08, d / 2 - 0.08])
    void h
  },
  bil(p, s) {
    const { w, d } = s
    const paint = `paint:${s.colour}`
    const L = w, W = d
    // body along x, the front at +x
    p.rbox(paint, [-L / 2, L / 2], [0.24, 0.82], [-W / 2, W / 2], 0.12, 3)
    const cab = (x0: number, x1: number, z: number): P2[] => [[x0, -z], [x1, -z], [x1, z], [x0, z]]
    p.loft('darkGlass', cab(-L * 0.27, L * 0.08, W / 2 - 0.16), s.h - 0.05, cab(-L * 0.36, L * 0.2, W / 2 - 0.04), 0.82)
    p.rbox(paint, [-L * 0.28, L * 0.09], [s.h - 0.06, s.h], [-W / 2 + 0.15, W / 2 - 0.15], 0.03)
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const x = sx * (L / 2 - 0.82), z = sz * (W / 2 - 0.12)
      p.cyl('rubber', [x, 0.32, z], 0.32, 0.22, 'z', 0.32, 24)
      p.cyl('alu', [x, 0.32, z + sz * 0.112], 0.2, 0.01, 'z', 0.2, 18)
    }
    for (const sz of [-1, 1]) {
      p.box('glow:#fff6e0', [L / 2 - 0.02, L / 2 + 0.005], [0.62, 0.7], [sz * (W / 2 - 0.3) - 0.15, sz * (W / 2 - 0.3) + 0.15])
      p.box('glow:#c0201a', [-L / 2 - 0.005, -L / 2 + 0.02], [0.66, 0.74], [sz * (W / 2 - 0.25) - 0.14, sz * (W / 2 - 0.25) + 0.14])
      p.box(paint, [L * 0.05, L * 0.12], [0.9, 0.96], [sz * (W / 2 + 0.05) - 0.04, sz * (W / 2 + 0.05) + 0.04])
    }
    p.box('rubber', [-L / 2 - 0.01, L / 2 + 0.01], [0.24, 0.36], [-W / 2 - 0.005, W / 2 + 0.005])
  },
}

const B: Record<FixtureType, (p: Parts, s: Spec) => void> = {
  ...GARDEN_B,
  bänkskåp(p, s) {
    const drawers = s.flags.includes('drawers')
    benchRun(p, benchFrame(s.w, s.d, s.h, false, s.ctx.cuts), s.flags.includes('lam') ? 'laminate' : 'stone',
      (i, n, mw) => (drawers || (n > 1 && i % 3 === 0) ? 'drawers3' : mw > 0.75 ? 'doors2' : 'door'), s.ctx.holes)
  },

  köksö(p, s) {
    const { w, d, h, ctx } = s
    const f = benchFrame(w, d, h, true, ctx.cuts)
    const n = f.mods.length
    const zone = d / 2 - 0.3 // centre line of the 600 mm work zone along the front
    // 'plain': a work island only, without the sink, dishwasher and hob it otherwise gets
    const plain = s.flags.includes('plain')
    const sinkI = ctx.noSink || plain ? -1 : n >= 4 ? 1 : 0
    const dwI = !ctx.noDw && !plain && n >= 3 ? (sinkI >= 0 ? sinkI + 1 : 1) : -1
    let hobI = ctx.noHob || plain || n < 2 ? -1 : n - 2
    if (hobI >= 0 && (hobI === sinkI || hobI === dwI)) hobI = n - 1
    if (hobI >= 0 && (hobI === sinkI || hobI === dwI)) hobI = -1
    const mid = (i: number) => (f.mods[i].x0 + f.mods[i].x1) / 2
    const mw = (i: number) => f.mods[i].x1 - f.mods[i].x0
    const sd = sinkI >= 0 ? sinkDims(mw(sinkI), 0.6, 'cabinet') : null
    const holes = [...(ctx.holes ?? []), ...(sd ? [sinkHole(mid(sinkI), zone, sd)] : [])]
    benchRun(p, f, 'stone', (i, _n, m) => (i === sinkI ? (m > 0.75 ? 'doors2' : 'door') : i === dwI ? 'drawer' : 'drawers3'), holes)
    if (sd) sink(p, mid(sinkI), zone, sd, h, false)
    if (hobI >= 0) hob(p, mid(hobI), zone, Math.min(mw(hobI) >= 0.75 ? 0.78 : 0.58, w), 0.52, h)
  },

  tvättbänk(p, s) {
    const f = benchFrame(s.w, s.d, s.h, false, s.ctx.cuts)
    const sinkI = s.ctx.noSink || !f.mods.length ? -1 : 0
    const m = sinkI >= 0 ? f.mods[sinkI] : null
    const sd = m ? sinkDims(m.x1 - m.x0, s.d, 'deep') : null
    const cx = m ? (m.x0 + m.x1) / 2 : 0
    benchRun(p, f, 'laminate', (i, _n, mw) => (i === sinkI ? (mw > 0.75 ? 'doors2' : 'door') : 'drawers3'), [...(s.ctx.holes ?? []), ...(sd ? [sinkHole(cx, 0, sd)] : [])])
    if (sd) sink(p, cx, 0, sd, s.h, true)
  },

  diskho(p, s) {
    const sup = s.ctx.support
    const lam = sup ? sup.laminate : s.flags.includes('lam')
    const onCounter = s.e >= 0.3
    const top = sup ? sup.top : s.h
    const sd = sinkDims(s.w, s.d, onCounter ? 'basin' : 'cabinet', onCounter ? top : undefined)
    if (!sup && !onCounter) benchRun(p, benchFrame(s.w, s.d, top, false), lam ? 'laminate' : 'stone', (_i, _n, mw) => (mw > 0.75 ? 'doors2' : 'door'), [sinkHole(0, 0, sd)])
    sink(p, 0, 0, sd, top, lam || (!sup && onCounter))
  },

  spishäll(p, s) {
    const sup = s.ctx.support
    const onCounter = s.e >= 0.3
    const top = sup ? sup.top : onCounter ? 0 : s.h
    if (!sup && !onCounter) benchRun(p, benchFrame(s.w, s.d, top, false), s.flags.includes('lam') ? 'laminate' : 'stone', () => 'drawers3')
    const gw = onCounter ? s.w : Math.min(s.w - 0.02, s.w >= 0.75 ? 0.78 : 0.58)
    const gd = onCounter ? s.d : Math.min(s.d - 0.06, 0.52)
    hob(p, 0, 0, gw, gd, top, !!s.ctx.vent || s.flags.includes('zones4'))
  },

  diskmaskin(p, s) {
    if (s.ctx.support) { counterFront(p, s, 'drawer'); return }
    benchRun(p, benchFrame(s.w, s.d, s.h, false), s.flags.includes('lam') ? 'laminate' : 'stone', () => 'drawer')
  },

  ugn(p, s) {
    if (s.h > 1.0) { tallCabinet(p, s, [s.flags.includes('micro') ? 'ugnmikro' : 'ugn']); return }
    const zf = s.ctx.support?.frontZ ?? s.d / 2
    if (!s.ctx.support) p.box('carcass', [-s.w / 2 + 0.005, s.w / 2 - 0.005], [0.005, s.h - 0.005], [-s.d / 2, zf - 0.02])
    ovenFront(p, -s.w / 2, s.w / 2, 0, s.h, zf, s.flags.includes('micro') && s.h < 0.5)
  },

  kyl(p, s) { fridge(p, s, false) },
  frys(p, s) { fridge(p, s, true) },

  högskåp(p, s) { tallCabinet(p, s, s.tall) },

  väggskåp(p, s) {
    const { w, d, h } = s
    const zf = d / 2
    p.box('carcass', [-w / 2, w / 2], [0, h], [-d / 2, zf - FT])
    const n = Math.max(1, Math.round(w / 0.6)), mw = w / n
    for (let i = 0; i < n; i++) fronts(p, mw > 0.7 ? 'doors2' : i % 2 ? 'doorL' : 'door', -w / 2 + i * mw, -w / 2 + (i + 1) * mw, 0, h, zf, 'bottom')
    p.box('light', [-w / 2 + 0.03, w / 2 - 0.03], [-0.003, 0], [zf - FT - 0.07, zf - FT - 0.05])
  },

  fläkt(p, s) {
    const { w, d, h } = s
    if (s.flags.includes('downdraft')) {
      // bänkfläkt: a steel-framed grille lying on the hob glass (or the worktop)
      const y = s.e >= 0.3 ? 0.006 : h, t = 0.012
      p.box('steel', [-w / 2, w / 2], [y, y + 0.003], [-d / 2, -d / 2 + t])
      p.box('steel', [-w / 2, w / 2], [y, y + 0.003], [d / 2 - t, d / 2])
      p.box('steel', [-w / 2, -w / 2 + t], [y, y + 0.003], [-d / 2 + t, d / 2 - t])
      p.box('steel', [w / 2 - t, w / 2], [y, y + 0.003], [-d / 2 + t, d / 2 - t])
      p.box('blackSteel', [-w / 2 + t, w / 2 - t], [y, y + 0.001], [-d / 2 + t, d / 2 - t])
      const n = Math.max(3, Math.round((d - 2 * t) / 0.02))
      for (let i = 0; i < n; i++) {
        const z = -d / 2 + t + ((d - 2 * t) * (i + 0.5)) / n
        p.box('steel', [-w / 2 + t, w / 2 - t], [y + 0.001, y + 0.0028], [z - 0.0045, z + 0.0045])
      }
      return
    }
    if (s.flags.includes('integrated')) {
      p.box('steel', [-w / 2, w / 2], [0, Math.min(h, 0.05)], [-d / 2, d / 2])
      p.box('blackSteel', [-w / 2 + 0.02, w / 2 - 0.02], [-0.002, 0], [-d / 2 + 0.02, d / 2 - 0.04])
      return
    }
    const ch = 0.07
    p.box('steel', [-w / 2, w / 2], [0, ch], [-d / 2, d / 2])
    p.box('blackSteel', [-w / 2 + 0.03, w / 2 - 0.03], [-0.002, 0.001], [-d / 2 + 0.03, d / 2 - 0.03])
    for (const sx of [-1, 1]) p.cyl('light', [sx * w * 0.28, -0.0025, d * 0.22], 0.025, 0.003)
    p.box('blackSteel', [-0.08, 0.08], [0.02, 0.05], [d / 2, d / 2 + 0.002])
    const top = Math.max(h, s.ctx.ceil ?? h)
    const cz = s.ctx.island ? 0 : -d / 2 + 0.13
    p.box('steel', [-0.14, 0.14], [ch, top], [cz - 0.12, cz + 0.12])
  },

  wc(p, s) {
    const { w, d, h } = s
    const rz = Math.min(0.25, d * 0.38), zs = rz / 0.18, xs = Math.min(w / 2, 0.2) / 0.18
    const bowlZ = d / 2 - rz
    p.lathe('porcelain', [[0.11, 0], [0.114, 0.12], [0.132, 0.24], [0.162, 0.33], [0.18, 0.385], [0.179, 0.4], [0.15, 0.4]], [0, 0, bowlZ], [xs, 1, zs])
    // seat and lid
    p.cyl('front', [0, 0.41, bowlZ], 0.182, 0.02, 'y', 0.182, 32, [xs, 1, zs])
    p.cyl('front', [0, 0.427, bowlZ + 0.006], 0.176, 0.014, 'y', 0.178, 32, [xs, 1, zs])
    // neck and close-coupled cistern
    const tb = -d / 2, tk = Math.min(0.18, d * 0.3)
    p.rbox('porcelain', [-0.11, 0.11], [0.12, 0.42], [tb + 0.05, bowlZ - rz + 0.08], 0.03)
    p.rbox('porcelain', [-w / 2 + 0.01, w / 2 - 0.01], [0.4, h - 0.02], [tb, tb + tk], 0.025, 3)
    p.rbox('porcelain', [-w / 2, w / 2], [h - 0.025, h], [tb, tb + tk + 0.008], 0.01)
    p.cyl('chrome', [0, h + 0.003, tb + tk / 2], 0.022, 0.006, 'y', 0.022, 24)
  },

  tvättställ(p, s) {
    const { w, d, h } = s
    const bath = s.flags.includes('bath')
    const slabT = bath ? 0.045 : 0.14
    const a = Math.min(w - 0.14, 0.52) / 2, b = Math.min(d - 0.17, 0.34) / 2
    const cz = d / 2 - 0.06 - b
    p.slab('porcelain', roundRect(0, 0, w, d, 0.02, 3), h - slabT, h, [ellipse(0, cz, a, b, 36)])
    p.lathe('porcelain', [[1, 0], [0.98, -0.3], [0.88, -0.65], [0.62, -0.9], [0, -1]], [0, h, cz], [a, 0.13, b], 36)
    p.cyl('chrome', [0, h - 0.128, cz], 0.02, 0.003)
    tap(p, 0, cz - b - 0.045, h, 0.12, 0.11)
    if (bath) {
      // wall-hung vanity: hollow at the top so the bowl has room, oak drawer fronts
      const y0 = Math.max(0.15, h - 0.5), zf = d / 2 - 0.025
      p.box('carcass', [-w / 2 + 0.005, w / 2 - 0.005], [y0, h - 0.16], [-d / 2, zf - FT])
      for (const sx of [-1, 1]) p.box('carcass', sx < 0 ? [-w / 2 + 0.005, -w / 2 + 0.021] : [w / 2 - 0.021, w / 2 - 0.005], [y0, h - slabT], [-d / 2, zf - FT])
      p.box('carcass', [-w / 2 + 0.005, w / 2 - 0.005], [y0, h - slabT], [-d / 2, -d / 2 + 0.016])
      fronts(p, 'drawers2', -w / 2 + 0.005, w / 2 - 0.005, y0, h - slabT, zf, 'top', 'oak')
      // mirror cabinet with light underneath
      const mw = Math.min(w, 1.2), my0 = h + 0.33, my1 = my0 + 0.68, mz = -d / 2, md = 0.14
      p.box('front', [-mw / 2, mw / 2], [my0, my1], [mz, mz + md - 0.008])
      const nd = mw > 0.7 ? 2 : 1
      for (let i = 0; i < nd; i++) {
        const x0 = -mw / 2 + (i * mw) / nd, x1 = x0 + mw / nd
        p.box('mirror', [x0 + GAP / 2, x1 - GAP / 2], [my0 + GAP / 2, my1 - GAP / 2], [mz + md - 0.008, mz + md])
      }
      p.box('light', [-mw / 2 + 0.05, mw / 2 - 0.05], [my0 - 0.004, my0], [mz + 0.06, mz + 0.1])
    } else {
      // wall-hung basin with a bottle trap
      p.cyl('chrome', [0, h - slabT - 0.12, cz - 0.02], 0.02, 0.24)
      const zw = -d / 2
      p.cyl('chrome', [0, h - slabT - 0.22, (cz - 0.02 + zw) / 2], 0.016, cz - 0.02 - zw, 'z')
    }
  },

  dusch(p, s) {
    const { w, d, h } = s
    const tH = 0.03, gt = 0.008, ins = 0.025
    p.rbox('tray', [-w / 2, w / 2], [0, tH], [-d / 2, d / 2], 0.008)
    p.box('steel', [-0.05, 0.05], [tH, tH + 0.002], [-0.05, 0.05])
    const y: Range = [tH, Math.max(tH + 0.5, h)]
    const nisch = s.flags.includes('nisch'), walkin = s.flags.includes('walkin')
    const side = s.flags.includes('left') ? -1 : 1
    const fz = d / 2 - ins
    if (!walkin) {
      const doorW = Math.min(w - 0.06, w > 1.1 ? 0.7 : 0.6)
      const door: Range = nisch ? [-doorW / 2, doorW / 2] : side > 0 ? [w / 2 - ins - doorW, w / 2 - ins] : [-w / 2 + ins, -w / 2 + ins + doorW]
      const fixed: Range[] = nisch ? [[-w / 2, door[0] - 0.006], [door[1] + 0.006, w / 2]] : side > 0 ? [[-w / 2, door[0] - 0.006]] : [[door[1] + 0.006, w / 2]]
      for (const f of fixed) {
        if (f[1] - f[0] < 0.05) continue
        p.box('glass', f, y, [fz - gt / 2, fz + gt / 2])
        const wx = Math.abs(f[0]) > Math.abs(f[1]) ? f[0] : f[1]
        p.box('chrome', [wx - 0.01, wx + 0.01], y, [fz - 0.012, fz + 0.012])
      }
      p.box('glass', door, [tH + 0.01, y[1]], [fz + 0.006, fz + 0.006 + gt])
      // hinges on the fixed side, pull handle at the free edge
      const hingeX = nisch || side > 0 ? door[0] : door[1]
      const freeX = nisch || side > 0 ? door[1] - 0.06 : door[0] + 0.06
      for (const hy of [tH + 0.3, y[1] - 0.3]) p.box('chrome', [hingeX - 0.025, hingeX + 0.025], [hy - 0.03, hy + 0.03], [fz - 0.004, fz + 0.02])
      p.cyl('chrome', [freeX, 1.05, fz + 0.045], 0.01, 0.3)
      for (const hy of [0.92, 1.18]) p.cyl('chrome', [freeX, hy, fz + 0.026], 0.006, 0.04, 'z')
    }
    if (!nisch) {
      const sx = side * (w / 2 - ins)
      const z1 = walkin ? d / 2 - 0.3 : fz - gt / 2
      p.box('glass', [sx - gt / 2, sx + gt / 2], y, [-d / 2, z1])
      p.box('chrome', [sx - 0.012, sx + 0.012], y, [-d / 2, -d / 2 + 0.02])
      p.box('chrome', [sx - 0.012, sx + 0.012], [y[1] - 0.04, y[1]], [z1 - 0.03, z1])
    }
    // shower set on the back wall: riser rail, rain head on an arm, thermostat mixer, hand shower
    const rx = 0, wz = -d / 2
    p.cyl('chrome', [rx, 1.5, wz + 0.045], 0.011, 1.1)
    for (const by of [0.97, 2.03]) p.cyl('chrome', [rx, by, wz + 0.022], 0.012, 0.045, 'z')
    p.cyl('chrome', [rx, 2.08, wz + 0.17], 0.01, 0.3, 'z')
    p.cyl('chrome', [rx, 2.064, wz + 0.32], 0.12, 0.012, 'y', 0.12, 32)
    p.cyl('chrome', [rx, 1.0, wz + 0.06], 0.028, 0.3, 'x')
    for (const kx of [-0.165, 0.165]) p.cyl('chrome', [rx + kx, 1.0, wz + 0.06], 0.034, 0.03, 'x', 0.034, 20)
    p.put('chrome', new THREE.CylinderGeometry(0.024, 0.013, 0.24, 14), [rx, 1.5, wz + 0.085], [-0.35, 0, 0])
  },

  badkar(p, s) {
    const { w, d, h } = s
    const rimS = Math.min(0.09, d * 0.12), rimE = Math.min(0.12, w * 0.08)
    const iw = w - 2 * rimE, id = d - 2 * rimS
    const depth = Math.min(h - 0.1, 0.42)
    const top = roundRect(0, 0, iw, id, Math.min(0.22, id / 2 - 0.02), 6)
    const bw = Math.max(0.2, iw - 0.34), bd = Math.max(0.15, id - 0.16)
    const bottom = roundRect(0.03, 0, bw, bd, Math.min(0.16, bd / 2 - 0.02), 6)
    p.slab('porcelain', roundRect(0, 0, w, d, 0.03, 4), 0, h, [top])
    p.loft('porcelain', top, h, bottom, h - depth)
    p.cyl('chrome', [-bw / 2 + 0.1, h - depth + 0.002, 0], 0.03, 0.004)
    // mixer on the back rim
    const tx = -w / 2 + rimE + 0.22, tz = -d / 2 + rimS / 2
    p.cyl('chrome', [tx, h + 0.03, tz], 0.02, 0.06)
    p.cyl('chrome', [tx, h + 0.058, tz + 0.07], 0.012, 0.14, 'z')
    for (const kx of [-0.08, 0.08]) p.cyl('chrome', [tx + kx, h + 0.02, tz], 0.022, 0.04)
  },

  tvättmaskin(p, s) { laundry(p, s, false) },
  torktumlare(p, s) { laundry(p, s, true) },

  värmepump(p, s) {
    const { w, d, h } = s
    p.rbox('appliance', [-w / 2, w / 2], [0, h], [-d / 2, d / 2 - 0.012], 0.012)
    p.rbox('appliance', [-w / 2 + 0.004, w / 2 - 0.004], [0.12, h - 0.004], [d / 2 - 0.016, d / 2], 0.006)
    p.box('carcass', [-w / 2 + 0.004, w / 2 - 0.004], [h - 0.45, h - 0.446], [d / 2 - 0.0005, d / 2 + 0.0008])
    p.rbox('blackGlass', [-0.11, 0.11], [h - 0.3, h - 0.2], [d / 2, d / 2 + 0.006], 0.008)
    p.box('screen', [-0.085, 0.02], [h - 0.285, h - 0.215], [d / 2 + 0.006, d / 2 + 0.007])
    p.cyl('chrome', [0.06, h - 0.25, d / 2 + 0.01], 0.018, 0.01, 'z', 0.018, 20)
    for (let i = 0; i < 5; i++) p.box('carcass', [-w / 2 + 0.06, w / 2 - 0.06], [0.03 + i * 0.016, 0.036 + i * 0.016], [d / 2 - 0.012, d / 2 - 0.006])
  },

  garderob(p, s) {
    const { w, d, h } = s
    if (s.flags.includes('sliding')) {
      p.box('carcass', [-w / 2, w / 2], [PL, h], [-d / 2, d / 2 - 0.075])
      p.box('front', [-w / 2 + 0.01, w / 2 - 0.01], [0, PL], [-d / 2 + 0.03, d / 2 - 0.08])
      p.box('front', [-w / 2 + 0.002, 0.03], [PL + 0.004, h - 0.05], [d / 2 - 2 * FT - 0.012, d / 2 - FT - 0.012])
      p.box('front', [-0.03, w / 2 - 0.002], [PL + 0.004, h - 0.05], [d / 2 - FT, d / 2])
      p.box('steel', [-w / 2, w / 2], [h - 0.05, h], [d / 2 - 0.075, d / 2])
      p.box('steel', [-w / 2, w / 2], [PL - 0.012, PL + 0.004], [d / 2 - 0.075, d / 2])
      p.box('steel', [-w / 2 + 0.002, -w / 2 + 0.022], [PL + 0.004, h - 0.05], [d / 2 - FT - 0.012, d / 2 - FT - 0.007])
      p.box('steel', [w / 2 - 0.022, w / 2 - 0.002], [PL + 0.004, h - 0.05], [d / 2, d / 2 + 0.005])
      return
    }
    p.box('carcass', [-w / 2, w / 2], [PL, h], [-d / 2, d / 2 - FT])
    p.box('front', [-w / 2 + 0.01, w / 2 - 0.01], [0, PL], [-d / 2 + 0.03, d / 2 - FT - 0.01])
    const n = Math.max(1, Math.round(w / 0.5)), dw = w / n
    for (let i = 0; i < n; i++) {
      const x0 = -w / 2 + i * dw
      p.box('front', [x0 + GAP / 2, x0 + dw - GAP / 2], [PL + GAP / 2, h - GAP / 2], [d / 2 - FT, d / 2])
      const side = n > 1 && i % 2 === 1 ? -1 : 1
      handle(p, side > 0 ? x0 + dw - 0.04 : x0 + 0.04, clamp(1.1, PL + 0.3, h - 0.3), d / 2, 0.4, 'v')
    }
  },

  hylla(p, s) {
    const { w, d, h } = s
    if (h < 0.4) {
      // wall shelf on brackets, optionally with a clothes rail under it
      const t = Math.min(0.025, h)
      p.box('oak', [-w / 2, w / 2], [h - t, h], [-d / 2, d / 2])
      const nb = Math.max(2, Math.round(w / 0.8) + 1)
      for (let i = 0; i < nb; i++) {
        const x = -w / 2 + 0.08 + ((w - 0.16) * i) / (nb - 1)
        p.box('blackSteel', [x - 0.01, x + 0.01], [h - t - 0.16, h - t], [-d / 2, -d / 2 + 0.012])
        p.box('blackSteel', [x - 0.01, x + 0.01], [h - t - 0.006, h - t], [-d / 2, d / 2 - 0.05])
        if (s.flags.includes('rail')) p.box('chrome', [x - 0.004, x + 0.004], [h - t - 0.07, h - t], [d * 0.05 - 0.004, d * 0.05 + 0.004])
      }
      if (s.flags.includes('rail')) p.cyl('chrome', [0, h - t - 0.07, d * 0.05], 0.0125, w - 0.04, 'x')
      return
    }
    const t = 0.018
    for (const sx of [-1, 1]) p.box('oak', sx < 0 ? [-w / 2, -w / 2 + t] : [w / 2 - t, w / 2], [0, h], [-d / 2, d / 2])
    p.box('oak', [-w / 2 + t, w / 2 - t], [h - t, h], [-d / 2, d / 2])
    p.box('oak', [-w / 2 + t, w / 2 - t], [0, 0.06], [d / 2 - 0.03, d / 2 - 0.01])
    p.box('oak', [-w / 2 + t, w / 2 - t], [0.06, 0.06 + t], [-d / 2, d / 2])
    p.box('oak', [-w / 2 + t, w / 2 - t], [0.06, h - t], [-d / 2, -d / 2 + 0.008])
    const n = Math.max(2, Math.round((h - 0.08) / 0.36))
    const step = (h - 0.06 - t - t) / n
    const r = rng(s.seed + 1)
    const BOOKS = ['paint:#7d6b5d', 'paint:#4f5d63', 'paint:#b8a98f', 'paint:#8c4f3f', 'paint:#e4ddd0']
    for (let i = 0; i < n; i++) {
      const y0 = 0.06 + t + i * step
      if (i > 0) p.box('oak', [-w / 2 + t, w / 2 - t], [y0 - t, y0], [-d / 2 + 0.008, d / 2])
      // books on most shelves, a gap here and there
      let x = -w / 2 + t + 0.01
      const end = w / 2 - t - (0.05 + r() * (w * 0.4))
      while (x < end) {
        const bw = 0.018 + r() * 0.035, bh = Math.min(step - 0.03, 0.17 + r() * 0.12), bd = Math.min(d - 0.03, 0.14 + r() * 0.08)
        if (x + bw > end) break
        p.box(BOOKS[Math.floor(r() * BOOKS.length)], [x, x + bw], [y0, y0 + bh], [-d / 2 + 0.012, -d / 2 + 0.012 + bd])
        x += bw + (r() < 0.12 ? 0.04 : 0.001)
      }
    }
  },

  braskamin(p, s) {
    const { w, d, h } = s
    const z1 = d / 2
    p.box('blackGlass', [-w / 2 - 0.15, w / 2 + 0.15], [0, 0.006], [-d / 2, z1 + 0.4])
    p.box('blackSteel', [-w / 2 + 0.05, w / 2 - 0.05], [0.006, 0.1], [-d / 2 + 0.05, z1 - 0.05])
    p.rbox('blackSteel', [-w / 2, w / 2], [0.1, h - 0.012], [-d / 2, z1], 0.025)
    p.box('blackSteel', [-w / 2 - 0.008, w / 2 + 0.008], [h - 0.012, h], [-d / 2 - 0.008, z1 + 0.008])
    // firebox door: glowing fire behind tinted glass, steel frame, handle
    const gy0 = Math.min(0.42, h * 0.38), gy1 = h - 0.13, gx = w / 2 - 0.07
    p.put('fire', new THREE.PlaneGeometry(gx * 2, gy1 - gy0), [0, (gy0 + gy1) / 2, z1 + 0.0015], [0, 0, 0], [1, 1, 1], true)
    p.box('stoveGlass', [-gx, gx], [gy0, gy1], [z1 + 0.003, z1 + 0.008])
    const fr = 0.035
    p.box('iron', [-gx - fr, gx + fr], [gy1, gy1 + fr], [z1, z1 + 0.012])
    p.box('iron', [-gx - fr, gx + fr], [gy0 - fr, gy0], [z1, z1 + 0.012])
    p.box('iron', [-gx - fr, -gx], [gy0, gy1], [z1, z1 + 0.012])
    p.box('iron', [gx, gx + fr], [gy0, gy1], [z1, z1 + 0.012])
    p.box('iron', [gx - 0.01, gx + 0.02], [(gy0 + gy1) / 2 - 0.08, (gy0 + gy1) / 2 + 0.08], [z1 + 0.012, z1 + 0.035])
    p.box('iron', [-w / 2 + 0.04, w / 2 - 0.04], [gy0 - fr - 0.05, gy0 - fr - 0.046], [z1, z1 + 0.002])
    p.light = [0, (gy0 + gy1) / 2 - 0.05, z1 + 0.25]
    const ceil = s.ctx.ceil ?? DEFAULT_ROOM_HEIGHT
    if (!s.ctx.noFlue && ceil > h + 0.1) {
      p.cyl('blackSteel', [0, (h + ceil) / 2, -0.03], 0.075, ceil - h, 'y', 0.075, 24)
      p.cyl('blackSteel', [0, ceil - 0.012, -0.03], 0.12, 0.024, 'y', 0.12, 24)
    }
  },

  säng(p, s) {
    const { w, d, h } = s
    const f = `fab:${s.colour}`
    const top = h > 0.8 ? 0.52 : h
    const head = h > 0.8 ? h : top + 0.5
    const hb = 0.08, z0 = -d / 2 + hb, z1 = d / 2
    const frameTop = top - 0.2
    for (const lx of [-w / 2 + 0.07, w / 2 - 0.07]) for (const lz of [z0 + 0.07, z1 - 0.07]) p.box('oak', [lx - 0.025, lx + 0.025], [0, 0.1], [lz - 0.025, lz + 0.025])
    p.rbox(f, [-w / 2 + 0.03, w / 2 - 0.03], [0.1, frameTop], [z0, z1 - 0.01], 0.015)
    p.rbox('linen', [-w / 2 + 0.04, w / 2 - 0.04], [frameTop, top - 0.04], [z0 + 0.01, z1 - 0.02], 0.04)
    const dz0 = z1 - (z1 - z0) * 0.7
    p.rbox('fab:#e4e1da', [-w / 2, w / 2], [frameTop + 0.06, top + 0.02], [dz0, z1], 0.05, 3)
    p.rbox(`fab:${s.accent}`, [-w / 2 - 0.004, w / 2 + 0.004], [frameTop + 0.07, top + 0.028], [z1 - 0.48, z1 + 0.004], 0.045, 3)
    const np = w >= 1.2 ? 2 : 1, pw = Math.min(0.66, w / np - 0.08)
    for (let i = 0; i < np; i++) {
      const cx = -w / 2 + ((i + 0.5) * w) / np
      p.obox('linen', [pw, 0.13, 0.42], [cx, top + 0.03, z0 + 0.25], [0.22, 0, 0], 0.06, 3)
    }
    p.rbox(f, [-w / 2, w / 2], [0.1, head], [-d / 2, z0], 0.03)
  },

  soffa(p, s) { sofa(p, s, false) },
  fåtölj(p, s) { sofa(p, s, true) },

  bord(p, s) {
    const { w, d, h } = s
    if (s.flags.includes('nightstand')) {
      p.box('oak', [-w / 2, w / 2], [h - 0.025, h], [-d / 2, d / 2])
      p.box('oak', [-w / 2 + 0.01, w / 2 - 0.01], [h - 0.2, h - 0.025], [-d / 2 + 0.01, d / 2 - 0.02])
      p.box('oak', [-w / 2 + 0.012, w / 2 - 0.012], [h - 0.198, h - 0.03], [d / 2 - 0.02, d / 2 - 0.004])
      p.box('blackSteel', [-0.04, 0.04], [h - 0.12, h - 0.108], [d / 2 - 0.004, d / 2 + 0.01])
      for (const lx of [-w / 2 + 0.03, w / 2 - 0.03]) for (const lz of [-d / 2 + 0.03, d / 2 - 0.03]) p.cyl('oak', [lx, (h - 0.2) / 2, lz], 0.014, h - 0.2, 'y', 0.01, 10)
      return
    }
    const low = h < 0.6 || s.flags.includes('coffee')
    const tt = low ? 0.025 : 0.03
    if (s.flags.includes('round')) {
      p.cyl('oak', [0, h - tt / 2, 0], 0.5, tt, 'y', 0.5, 48, [w, 1, d])
      if (low && Math.min(w, d) > 0.6) {
        for (let i = 0; i < 3; i++) {
          const a = (i / 3) * Math.PI * 2 + 0.5
          p.cyl('oak', [Math.cos(a) * w * 0.32, (h - tt) / 2, Math.sin(a) * d * 0.32], 0.02, h - tt, 'y', 0.015, 10)
        }
      } else {
        p.cyl('oak', [0, (h - tt) / 2, 0], 0.045, h - tt, 'y', 0.045, 16)
        p.cyl('oak', [0, 0.012, 0], 0.5, 0.024, 'y', 0.5, 32, [Math.min(w, d) * 0.55, 1, Math.min(w, d) * 0.55])
      }
      return
    }
    p.box('oak', [-w / 2, w / 2], [h - tt, h], [-d / 2, d / 2])
    const li = low ? 0.04 : Math.min(0.07, w * 0.08), lt = low ? 0.04 : 0.05
    const lx = w / 2 - li - lt / 2, lz = d / 2 - li - lt / 2
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.box('oak', [sx * lx - lt / 2, sx * lx + lt / 2], [0, h - tt], [sz * lz - lt / 2, sz * lz + lt / 2])
    if (!low) {
      const ay: Range = [h - tt - 0.07, h - tt]
      for (const sz of [-1, 1]) p.box('oak', [-lx + lt / 2, lx - lt / 2], ay, [sz * lz - 0.01, sz * lz + 0.01])
      for (const sx of [-1, 1]) p.box('oak', [sx * lx - 0.01, sx * lx + 0.01], ay, [-lz + lt / 2, lz - lt / 2])
    } else p.box('oak', [-lx, lx], [0.08, 0.098], [-lz, lz])
  },

  stol(p, s) {
    const { w, d, h } = s
    const seat = Math.min(0.46, h * 0.56), lt = 0.032
    const lx = w / 2 - 0.03, lzf = d / 2 - 0.03, lzb = -d / 2 + 0.03
    for (const sx of [-1, 1]) {
      p.box('oak', [sx * lx - lt / 2, sx * lx + lt / 2], [0, seat - 0.02], [lzf - lt / 2, lzf + lt / 2])
      p.box('oak', [sx * lx - lt / 2, sx * lx + lt / 2], [0, h], [lzb - lt / 2, lzb + lt / 2])
      p.box('oak', [sx * lx - 0.01, sx * lx + 0.01], [seat - 0.1, seat - 0.06], [lzb, lzf])
    }
    p.box('oak', [-lx, lx], [seat - 0.1, seat - 0.06], [lzf - 0.01, lzf + 0.01])
    p.rbox('oak', [-w / 2, w / 2], [seat - 0.02, seat], [-d / 2 + 0.01, d / 2], 0.008)
    p.rbox('oak', [-lx, lx], [h - 0.11, h - 0.02], [lzb - 0.012, lzb + 0.012], 0.008)
    p.box('oak', [-lx, lx], [seat + 0.14, seat + 0.17], [lzb - 0.008, lzb + 0.008])
  },

  matta(p, s) {
    const { w, d } = s
    const h = clamp(s.h, 0.006, 0.03), b = Math.min(0.07, Math.min(w, d) * 0.05)
    p.cast = false
    p.box(`fab:${s.colour}`, [-w / 2 + b, w / 2 - b], [0, h], [-d / 2 + b, d / 2 - b])
    const bm = `fab:${s.accent}`
    p.box(bm, [-w / 2, w / 2], [0, h], [-d / 2, -d / 2 + b])
    p.box(bm, [-w / 2, w / 2], [0, h], [d / 2 - b, d / 2])
    p.box(bm, [-w / 2, -w / 2 + b], [0, h], [-d / 2 + b, d / 2 - b])
    p.box(bm, [w / 2 - b, w / 2], [0, h], [-d / 2 + b, d / 2 - b])
  },

  övrigt(p, s) {
    const { w, d, h } = s
    if (s.flags.includes('pipe')) {
      // pipes and flues: a black steel tube along the longest dimension
      if (h >= Math.max(w, d)) p.cyl('blackSteel', [0, h / 2, 0], Math.min(w, d) / 2, h, 'y', Math.min(w, d) / 2, 24)
      else if (w >= d) p.cyl('blackSteel', [0, h / 2, 0], Math.min(d, h) / 2, w, 'x', Math.min(d, h) / 2, 24)
      else p.cyl('blackSteel', [0, h / 2, 0], Math.min(w, h) / 2, d, 'z', Math.min(w, h) / 2, 24)
      return
    }
    p.rbox('front', [-w / 2, w / 2], [0, h], [-d / 2, d / 2], 0.008)
  },

  // ------------------------------------------------------------------------------------------
  // Furniture catalogue (Möblera). Wood parts use 'oak' and fabric the item's colour; both are
  // swapped for the item's chosen finish and colour when drawn.
  // ------------------------------------------------------------------------------------------

  hörnsoffa(p, s) {
    const { w, d, h } = s
    const f = `fab:${s.colour}`
    const arm = 0.16, legH = 0.1, seatH = 0.44, sd = Math.min(0.95, d - 0.3), cw = Math.min(0.95, w * 0.4)
    const armH = seatH + 0.17
    const z0 = -d / 2, zs = z0 + sd
    for (const [lx, lz] of [[-w / 2 + 0.06, z0 + 0.06], [-w / 2 + 0.06, zs - 0.06], [w / 2 - 0.06, z0 + 0.06], [w / 2 - 0.06, d / 2 - 0.06], [w / 2 - cw + 0.06, d / 2 - 0.06], [w / 2 - cw + 0.06, zs + 0.06]] as P2[]) {
      p.cyl('oak', [lx, legH / 2, lz], 0.018, legH, 'y', 0.014, 10)
    }
    p.rbox(f, [-w / 2, w / 2], [legH, seatH - 0.14], [z0, zs], 0.02)
    p.rbox(f, [w / 2 - cw, w / 2], [legH, seatH - 0.14], [zs - 0.02, d / 2], 0.02)
    p.rbox(f, [-w / 2, -w / 2 + arm], [legH, armH], [z0, zs], 0.045, 3)
    p.rbox(f, [w / 2 - arm, w / 2], [legH, armH - 0.06], [z0, d / 2], 0.045, 3)
    p.rbox(f, [-w / 2 + arm, w / 2 - arm], [seatH - 0.14, h - 0.1], [z0, z0 + 0.12], 0.03)
    const runL = w - arm - cw
    const n = Math.max(1, Math.round(runL / 0.65)), cwid = runL / n
    for (let i = 0; i < n; i++) {
      const x0 = -w / 2 + arm + i * cwid
      p.rbox(f, [x0 + 0.004, x0 + cwid - 0.004], [seatH - 0.15, seatH], [z0 + 0.2, zs - 0.005], 0.05, 3)
    }
    p.rbox(f, [w / 2 - cw + 0.004, w / 2 - arm - 0.004], [seatH - 0.15, seatH], [z0 + 0.2, d / 2 - 0.005], 0.05, 3)
    const backL = w - 2 * arm
    const nb = Math.max(2, Math.round(backL / 0.7)), bw = backL / nb
    for (let i = 0; i < nb; i++) {
      const x0 = -w / 2 + arm + i * bw
      p.obox(f, [bw - 0.012, h - seatH - 0.01, 0.17], [x0 + bw / 2, seatH + (h - seatH) / 2 - 0.005, z0 + 0.135], [-0.17, 0, 0], 0.06, 3)
    }
    for (const x of [-w / 2 + arm + 0.3, w / 2 - cw - 0.1]) p.obox(`fab:${s.accent}`, [0.42, 0.4, 0.13], [x, seatH + 0.18, z0 + 0.26], [-0.3, 0.12, 0.05], 0.06, 3)
  },

  puff(p, s) {
    const { w, d, h } = s
    const f = `fab:${s.colour}`
    p.lathe(f, [[0, 0], [0.44, 0], [0.49, 0.02], [0.5, 0.06], [0.5, h - 0.06], [0.48, h - 0.015], [0.43, h], [0, h]], [0, 0, 0], [w, 1, d], 32)
    p.put(f, new THREE.TorusGeometry(0.5, 0.012 / Math.min(w, d), 8, 40), [0, h - 0.04, 0], [Math.PI / 2, 0, 0], [w, d, 1])
    p.cyl(f, [0, h - 0.004, 0], 0.03, 0.01, 'y', 0.03, 12)
  },

  soffbord(p, s) {
    const { w, d, h } = s
    const tt = 0.03
    if (s.flags.includes('round')) {
      p.cyl('oak', [0, h - tt / 2, 0], 0.5, tt, 'y', 0.5, 48, [w, 1, d])
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + 0.5
        p.cyl('oak', [Math.cos(a) * w * 0.32, (h - tt) / 2, Math.sin(a) * d * 0.32], 0.022, h - tt, 'y', 0.014, 12)
      }
      return
    }
    p.rbox('oak', [-w / 2, w / 2], [h - tt, h], [-d / 2, d / 2], 0.012, 3)
    p.rbox('oak', [-w / 2 + 0.07, w / 2 - 0.07], [0.1, 0.118], [-d / 2 + 0.07, d / 2 - 0.07], 0.006)
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.cyl('oak', [sx * (w / 2 - 0.07), (h - tt) / 2, sz * (d / 2 - 0.07)], 0.022, h - tt, 'y', 0.014, 12)
    // a few things on it
    p.rbox('paint:#e9e4da', [-w * 0.3, -w * 0.3 + 0.22], [h, h + 0.035], [-0.08, 0.08], 0.004)
    p.cyl('porcelain', [w * 0.22, h + 0.05, 0.02], 0.05, 0.1, 'y', 0.035, 20)
  },

  'tv-bänk'(p, s) {
    const { w, d, h } = s
    const legH = 0.12, zf = d / 2
    p.rbox('oak', [-w / 2, w / 2], [legH, h], [-d / 2, zf - 0.02], 0.006)
    p.box('carcass', [-w / 2 + 0.02, w / 2 - 0.02], [legH + 0.02, h - 0.02], [zf - 0.021, zf - 0.019])
    const n = Math.max(2, Math.round(w / 0.6)), mw = (w - 0.04) / n
    for (let i = 0; i < n; i++) {
      const x0 = -w / 2 + 0.02 + i * mw
      p.rbox('oak', [x0 + GAP, x0 + mw - GAP], [legH + 0.02 + GAP, h - 0.02 - GAP], [zf - 0.02, zf], 0.003)
      p.box('blackSteel', [x0 + mw / 2 - 0.06, x0 + mw / 2 + 0.06], [h - 0.06, h - 0.052], [zf, zf + 0.004])
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.cyl('oak', [sx * (w / 2 - 0.06), legH / 2, sz * (d / 2 - 0.06)], 0.02, legH, 'y', 0.014, 10)
  },

  tv(p, s) {
    const { w, h } = s
    const st = 0.075, z0 = -0.02, z1 = 0.012
    p.rbox('blackSteel', [-w / 2, w / 2], [st, h], [z0, z1], 0.006)
    p.box('blackGlass', [-w / 2 + 0.008, w / 2 - 0.008], [st + 0.008, h - 0.008], [z1, z1 + 0.0015])
    p.rbox('blackSteel', [-w * 0.32, w * 0.32], [st + 0.08, h * 0.72], [z0 - 0.035, z0 + 0.002], 0.012)
    p.rbox('iron', [-0.2, 0.2], [0, 0.012], [-0.1, 0.1], 0.005)
    p.box('iron', [-0.03, 0.03], [0.012, st + 0.06], [-0.035, -0.015])
  },

  sideboard(p, s) {
    const { w, d, h } = s
    const legH = 0.17, zf = d / 2
    p.rbox('oak', [-w / 2, w / 2], [h - 0.022, h], [-d / 2, zf], 0.006)
    p.box('oak', [-w / 2, w / 2], [legH, h - 0.022], [-d / 2, zf - 0.02])
    p.box('carcass', [-w / 2 + 0.018, w / 2 - 0.018], [legH + 0.018, h - 0.022], [zf - 0.021, zf - 0.019])
    const n = Math.max(2, Math.round(w / 0.4)), mw = (w - 0.036) / n
    for (let i = 0; i < n; i++) {
      const x0 = -w / 2 + 0.018 + i * mw
      p.box('oak', [x0 + GAP, x0 + mw - GAP], [legH + 0.018 + GAP, h - 0.022 - GAP], [zf - 0.02, zf - 0.001])
      const kx = i % 2 === 0 ? x0 + mw - 0.05 : x0 + 0.05
      p.cyl('brass', [kx, (legH + h) / 2 + 0.05, zf + 0.012], 0.011, 0.024, 'z', 0.011, 14)
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      p.cyl('oak', [sx * (w / 2 - 0.05), legH / 2, sz * (d / 2 - 0.05)], 0.02, legH, 'y', 0.013, 10)
    }
  },

  golvlampa(p, s) {
    const { h } = s
    p.cyl('blackSteel', [0, 0.012, 0], 0.15, 0.024, 'y', 0.16, 32)
    p.cyl('blackSteel', [0, (h - 0.2) / 2, 0], 0.011, h - 0.2, 'y', 0.011, 10)
    p.lathe(`drape:${s.colour}`, [[0.19, h - 0.36], [0.15, h - 0.02]], [0, 0, 0], [1, 1, 1], 32)
    p.lathe('shade', [[0.186, h - 0.357], [0.146, h - 0.023]], [0, 0, 0], [1, 1, 1], 32)
    for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; stick(p, 'blackSteel', [0, h - 0.24, 0], [Math.cos(a) * 0.15, h - 0.03, Math.sin(a) * 0.15], 0.003) }
    p.sphere('light', [0, h - 0.2, 0], 0.045)
  },

  krukväxt(p, s) {
    const { w, d, h } = s
    const pr = Math.min(w, d) * 0.38, ph = Math.min(0.42, h * 0.32)
    const pot = `paint:${s.colour}`
    p.lathe(pot, [[0, 0], [pr * 0.78, 0], [pr * 0.95, ph * 0.7], [pr, ph], [pr * 0.92, ph], [pr * 0.9, ph - 0.03], [0, ph - 0.03]], [0, 0, 0], [1, 1, 1], 28)
    p.cyl('soil', [0, ph - 0.035, 0], pr * 0.9, 0.01, 'y', pr * 0.9, 24)
    const r = rng(s.seed + 13)
    const stems = 3 + Math.floor(r() * 2)
    const top = h - 0.05
    for (let k = 0; k < stems; k++) {
      const a = (k / stems) * Math.PI * 2 + r() * 0.8
      const lean = 0.05 + r() * 0.1
      const sh = top * (0.7 + r() * 0.3)
      const tipX = Math.cos(a) * lean, tipZ = Math.sin(a) * lean
      stick(p, 'stem', [0, ph - 0.04, 0], [tipX, sh, tipZ], 0.008)
      const nl = 6 + Math.floor(r() * 5)
      for (let i = 0; i < nl; i++) {
        const t = 0.25 + (0.75 * i) / nl
        const y = ph + (sh - ph) * t
        const la = a + i * 2.4 + r() * 0.6
        const size = 0.06 + 0.08 * (1 - Math.abs(t - 0.6)) * Math.min(1, w / 0.5)
        const g = new THREE.SphereGeometry(1, 8, 5)
        g.scale(size * 0.55, 0.006, size)
        g.translate(0, 0, size * 0.9)
        g.rotateX(-0.25 - r() * 0.45)
        g.rotateY(la)
        g.translate(tipX * t, y, tipZ * t)
        p.add(r() < 0.5 ? 'leaf' : 'leafLight', g)
      }
    }
  },

  'matbord-runt'(p, s) {
    const { w, d, h } = s
    p.lathe('oak', [[0, h], [0.49, h], [0.5, h - 0.008], [0.5, h - 0.024], [0.488, h - 0.032], [0, h - 0.032]], [0, 0, 0], [w, 1, d], 48)
    p.cyl('oak', [0, (h - 0.03) / 2 + 0.03, 0], 0.055, h - 0.06, 'y', 0.075, 20)
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4
      const L = Math.min(w, d) * 0.32
      p.obox('oak', [L, 0.045, 0.06], [Math.cos(a) * L / 2, 0.025, Math.sin(a) * L / 2], [0, -a, 0], 0.01)
    }
    p.cyl('oak', [0, h - 0.05, 0], 0.16, 0.02, 'y', 0.16, 24)
  },

  barstol(p, s) {
    const { w, d, h } = s
    const seat = h - 0.03, r = Math.min(w, d) / 2
    p.lathe('oak', [[0, seat], [r * 0.85, seat + 0.006], [r * 0.95, seat + 0.012], [r * 0.98, seat + 0.03], [r * 0.9, seat + 0.034], [0, seat + 0.02]], [0, 0, 0], [1, 1, 1], 32)
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4
      stick(p, 'oak', [Math.cos(a) * r * 0.95, 0, Math.sin(a) * r * 0.95], [Math.cos(a) * r * 0.6, seat, Math.sin(a) * r * 0.6], 0.016)
    }
    const fy = Math.min(0.3, seat * 0.42)
    p.torus('blackSteel', [0, fy, 0], r * (0.95 - 0.35 * (fy / seat)), 0.009, 'y')
  },

  pendellampa(p, s) {
    const { w, h } = s
    const r = w / 2
    const shade = `paint:${s.colour}`
    p.lathe(shade, [[r, 0], [r * 0.97, h * 0.25], [r * 0.82, h * 0.6], [r * 0.5, h * 0.88], [r * 0.18, h * 0.98], [0.02, h]], [0, 0, 0], [1, 1, 1], 36)
    p.lathe('paint:#f5f3ee', [[r - 0.004, 0.002], [r * 0.95, h * 0.25], [r * 0.8, h * 0.58], [0.03, h * 0.95]], [0, 0, 0], [1, 1, 1], 36)
    p.sphere('light', [0, h * 0.35, 0], 0.045)
    p.cyl(shade, [0, h + 0.02, 0], 0.025, 0.04, 'y', 0.025, 14)
    const ceil = s.ctx.ceil ?? h + 0.8
    if (ceil > h + 0.05) {
      p.cyl('blackSteel', [0, (h + ceil) / 2, 0], 0.003, ceil - h - 0.02, 'y', 0.003, 6)
      p.cyl(shade, [0, ceil - 0.015, 0], 0.055, 0.03, 'y', 0.055, 20)
    }
  },

  dubbelsäng(p, s) { B.säng(p, s) },
  enkelsäng(p, s) { B.säng(p, s) },

  nattduksbord(p, s) {
    const { w, d, h } = s
    const legH = 0.15, t = 0.016, zf = d / 2
    p.rbox('oak', [-w / 2, w / 2], [h - 0.022, h], [-d / 2, zf], 0.006)
    for (const sx of [-1, 1]) p.box('oak', sx < 0 ? [-w / 2 + 0.01, -w / 2 + 0.01 + t] : [w / 2 - 0.01 - t, w / 2 - 0.01], [legH, h - 0.022], [-d / 2 + 0.01, zf - 0.005])
    p.box('oak', [-w / 2 + 0.01, w / 2 - 0.01], [legH, legH + t], [-d / 2 + 0.01, zf - 0.005])
    p.box('oak', [-w / 2 + 0.01, w / 2 - 0.01], [legH, h - 0.022], [-d / 2 + 0.01, -d / 2 + 0.018])
    p.box('carcass', [-w / 2 + 0.03, w / 2 - 0.03], [h - 0.18, h - 0.164], [-d / 2 + 0.02, zf - 0.02])
    p.box('oak', [-w / 2 + 0.027, w / 2 - 0.027], [h - 0.162, h - 0.026], [zf - 0.02, zf - 0.002])
    p.cyl('brass', [0, h - 0.094, zf + 0.008], 0.012, 0.02, 'z', 0.012, 14)
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.cyl('oak', [sx * (w / 2 - 0.035), legH / 2, sz * (d / 2 - 0.035)], 0.016, legH, 'y', 0.011, 10)
    p.rbox('paint:#7a8a96', [-0.06, 0.08], [h, h + 0.025], [-0.08, 0.06], 0.004)
  },

  byrå(p, s) {
    const { w, d, h } = s
    const legH = 0.1, zf = d / 2
    p.rbox('oak', [-w / 2, w / 2], [h - 0.022, h], [-d / 2, zf], 0.006)
    p.box('oak', [-w / 2, w / 2], [legH, h - 0.022], [-d / 2, zf - 0.02])
    p.box('carcass', [-w / 2 + 0.018, w / 2 - 0.018], [legH + 0.015, h - 0.022], [zf - 0.021, zf - 0.019])
    const n = Math.max(2, Math.round((h - legH) / 0.22)), dh = (h - 0.022 - legH - 0.015) / n
    for (let i = 0; i < n; i++) {
      const y0 = legH + 0.015 + i * dh
      p.box('oak', [-w / 2 + 0.018 + GAP, w / 2 - 0.018 - GAP], [y0 + GAP, y0 + dh - GAP], [zf - 0.02, zf - 0.001])
      for (const sx of w > 0.6 ? [-1, 1] : [0]) p.cyl('brass', [sx * w * 0.25, y0 + dh / 2, zf + 0.008], 0.012, 0.02, 'z', 0.012, 14)
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.box('oak', [sx * (w / 2 - 0.03) - 0.02, sx * (w / 2 - 0.03) + 0.02], [0, legH], [sz * (d / 2 - 0.03) - 0.02, sz * (d / 2 - 0.03) + 0.02])
  },

  skrivbord(p, s) {
    const { w, d, h } = s
    const tt = 0.025
    p.rbox('oak', [-w / 2, w / 2], [h - tt, h], [-d / 2, d / 2], 0.006)
    const fx = w / 2 - 0.06
    for (const sx of [-1, 1]) {
      const x = sx * fx
      p.box('blackSteel', [x - 0.015, x + 0.015], [0, h - tt], [-d / 2 + 0.05, -d / 2 + 0.08])
      p.box('blackSteel', [x - 0.015, x + 0.015], [0, h - tt], [d / 2 - 0.08, d / 2 - 0.05])
      p.box('blackSteel', [x - 0.015, x + 0.015], [0, 0.025], [-d / 2 + 0.05, d / 2 - 0.05])
      p.box('blackSteel', [x - 0.015, x + 0.015], [h - tt - 0.03, h - tt], [-d / 2 + 0.05, d / 2 - 0.05])
    }
    p.box('blackSteel', [-fx, fx], [h - tt - 0.12, h - tt - 0.09], [-d / 2 + 0.05, -d / 2 + 0.07])
    // a laptop and a mug
    p.rbox('iron', [-0.17, 0.17], [h, h + 0.012], [-0.05, 0.18], 0.004)
    p.obox('iron', [0.34, 0.22, 0.008], [0, h + 0.11, -0.06], [-0.25, 0, 0], 0.004)
    p.cyl('porcelain', [w / 2 - 0.2, h + 0.045, 0.05], 0.04, 0.09, 'y', 0.036, 18)
  },

  kontorsstol(p, s) {
    const { h } = s
    const f = `fab:${s.colour}`
    const seat = Math.min(0.5, h * 0.47)
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2
      const L = 0.3
      p.obox('blackSteel', [L, 0.03, 0.045], [Math.cos(a) * L / 2, 0.075, Math.sin(a) * L / 2], [0, -a, 0], 0.01)
      p.cyl('rubber', [Math.cos(a) * L, 0.028, Math.sin(a) * L], 0.028, 0.03, 'x', 0.028, 12)
      p.cyl('blackSteel', [Math.cos(a) * L, 0.06, Math.sin(a) * L], 0.008, 0.03, 'y', 0.008, 8)
    }
    p.cyl('blackSteel', [0, 0.11, 0], 0.035, 0.08, 'y', 0.04, 16)
    p.cyl('chrome', [0, (0.15 + seat - 0.06) / 2, 0], 0.016, seat - 0.21, 'y', 0.016, 12)
    p.rbox('blackSteel', [-0.15, 0.15], [seat - 0.08, seat - 0.05], [-0.12, 0.14], 0.01)
    p.rbox(f, [-0.25, 0.25], [seat - 0.06, seat + 0.03], [-0.22, 0.25], 0.035, 3)
    p.box('blackSteel', [-0.02, 0.02], [seat - 0.04, seat + 0.18], [-0.25, -0.22])
    p.obox(f, [0.45, h - seat - 0.2, 0.07], [0, (seat + h) / 2 + 0.08, -0.27], [0.12, 0, 0], 0.03, 3)
    for (const sx of [-1, 1]) {
      p.box('blackSteel', [sx * 0.26 - 0.012, sx * 0.26 + 0.012], [seat - 0.04, seat + 0.18], [-0.04, -0.01])
      p.rbox('blackSteel', [sx * 0.26 - 0.03, sx * 0.26 + 0.03], [seat + 0.18, seat + 0.21], [-0.14, 0.12], 0.01)
    }
  },

  spegel(p, s) {
    const { w, h } = s
    const tilt = 0.09, fr = 0.035, t = 0.025
    const at = (y: number, z: number): V3 => [0, y * Math.cos(tilt) + z * Math.sin(tilt), -y * Math.sin(tilt) + z * Math.cos(tilt) + s.d / 2 - 0.03]
    const part = (mat: string, size: V3, y: number, z: number, x = 0) => { const c = at(y, z); p.obox(mat, size, [x, c[1], c[2]], [-tilt, 0, 0], 0.003) }
    part('oak', [fr, h - 0.01, t], h / 2, 0, -w / 2 + fr / 2)
    part('oak', [fr, h - 0.01, t], h / 2, 0, w / 2 - fr / 2)
    part('oak', [w, fr, t], h - fr / 2 - 0.005, 0)
    part('oak', [w, fr, t], fr / 2 + 0.005, 0)
    part('mirror', [w - 2 * fr + 0.004, h - 2 * fr - 0.01, 0.006], h / 2, 0.004)
  },

  bordslampa(p, s) {
    const { w, h } = s
    const r = w / 2
    p.lathe(`paint:${s.accent}`, [[0, 0], [r * 0.45, 0], [r * 0.62, h * 0.2], [r * 0.55, h * 0.42], [r * 0.2, h * 0.52], [0, h * 0.53]], [0, 0, 0], [1, 1, 1], 28)
    p.cyl('brass', [0, h * 0.58, 0], 0.008, h * 0.12, 'y', 0.008, 8)
    p.lathe(`drape:${s.colour}`, [[r, h * 0.55], [r * 0.62, h]], [0, 0, 0], [1, 1, 1], 28)
    p.lathe('shade', [[r - 0.003, h * 0.552], [r * 0.62 - 0.003, h * 0.995]], [0, 0, 0], [1, 1, 1], 28)
    p.sphere('light', [0, h * 0.68, 0], 0.03)
  },

  skohylla(p, s) {
    const { w, d, h } = s
    const levels = Math.max(2, Math.round(h / 0.2))
    for (const sx of [-1, 1]) {
      const x = sx * (w / 2 - 0.015)
      for (const sz of [-1, 1]) p.box('oak', [x - 0.015, x + 0.015], [0, h], [sz * (d / 2 - 0.015) - 0.015, sz * (d / 2 - 0.015) + 0.015])
    }
    const r = rng(s.seed + 5)
    for (let i = 0; i < levels; i++) {
      const y = 0.06 + ((h - 0.08) * i) / (levels - 1)
      const ns = 4
      for (let k = 0; k < ns; k++) {
        const z = -d / 2 + 0.02 + ((d - 0.04) * (k + 0.5)) / ns
        p.box('oak', [-w / 2 + 0.03, w / 2 - 0.03], [y - 0.018, y], [z - 0.022, z + 0.022])
      }
      if (i === levels - 1) continue
      // a few pairs of shoes
      let x = -w / 2 + 0.06
      while (x < w / 2 - 0.25) {
        const col = ['paint:#2d2d2d', 'paint:#6b4a32', 'paint:#e8e6e1', 'paint:#3e4a5a'][Math.floor(r() * 4)]
        for (const dx of [0, 0.11]) p.rbox(col, [x + dx, x + dx + 0.095], [y, y + 0.07 + r() * 0.03], [-d / 2 + 0.02, Math.min(d / 2, -d / 2 + 0.27)], 0.03, 3)
        x += 0.26 + r() * 0.1
      }
    }
  },

  klädkrokar(p, s) {
    const { w, d, h } = s
    p.rbox('oak', [-w / 2, w / 2], [h - 0.022, h], [-d / 2, d / 2], 0.005)
    p.box('oak', [-w / 2, w / 2], [0, 0.11], [-d / 2, -d / 2 + 0.022])
    for (const sx of [-1, 1]) p.obox('oak', [0.02, 0.15, d * 0.6], [sx * (w / 2 - 0.08), h - 0.1, -d / 2 + d * 0.3], [0.6, 0, 0])
    const n = Math.max(3, Math.round(w / 0.16))
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + 0.08 + ((w - 0.16) * i) / (n - 1)
      stick(p, 'blackSteel', [x, 0.055, -d / 2 + 0.02], [x, 0.075, -d / 2 + 0.085], 0.007)
      p.sphere('blackSteel', [x, 0.077, -d / 2 + 0.088], 0.011)
    }
    // a cap on the shelf
    p.lathe(`fab:${s.accent}`, [[0, h + 0.09], [0.06, h + 0.085], [0.1, h + 0.04], [0.1, h], [0, h]], [-w / 4, 0, 0], [1, 1, 1.1], 18)
  },

  hallbänk(p, s) {
    const { w, d, h } = s
    const tt = 0.03
    p.rbox('oak', [-w / 2, w / 2], [h - tt, h], [-d / 2, d / 2], 0.008)
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.box('oak', [sx * (w / 2 - 0.04) - 0.02, sx * (w / 2 - 0.04) + 0.02], [0, h - tt], [sz * (d / 2 - 0.04) - 0.02, sz * (d / 2 - 0.04) + 0.02])
    for (let k = 0; k < 4; k++) {
      const z = -d / 2 + 0.05 + ((d - 0.1) * (k + 0.5)) / 4
      p.box('oak', [-w / 2 + 0.06, w / 2 - 0.06], [0.12, 0.135], [z - 0.025, z + 0.025])
    }
    p.rbox(`fab:${s.colour}`, [-w / 2 + 0.03, w * 0.15], [h, h + 0.045], [-d / 2 + 0.02, d / 2 - 0.02], 0.02, 3)
  },

  spegelskåp(p, s) {
    const { w, d, h } = s
    p.box('front', [-w / 2, w / 2], [0, h], [-d / 2, d / 2 - 0.008])
    const n = w > 0.7 ? 2 : 1
    for (let i = 0; i < n; i++) {
      const x0 = -w / 2 + (i * w) / n, x1 = x0 + w / n
      p.box('mirror', [x0 + GAP / 2, x1 - GAP / 2], [GAP / 2, h - GAP / 2], [d / 2 - 0.008, d / 2])
    }
    p.box('light', [-w / 2 + 0.04, w / 2 - 0.04], [-0.004, 0], [d / 2 - 0.06, d / 2 - 0.02])
  },

  handdukstork(p, s) {
    const { w, h } = s
    const r = 0.012, x = w / 2 - 0.02
    for (const sx of [-1, 1]) {
      p.cyl('chrome', [sx * x, h / 2, 0.01], r, h, 'y', r, 12)
      for (const y of [0.08, h - 0.08]) p.cyl('chrome', [sx * x, y, -0.03], 0.009, 0.06, 'z', 0.009, 10)
    }
    const n = Math.max(3, Math.round(h / 0.13))
    for (let i = 0; i < n; i++) p.cyl('chrome', [0, 0.05 + ((h - 0.1) * i) / (n - 1), 0.01], 0.009, w - 0.04, 'x', 0.009, 10)
    const ty = 0.05 + ((h - 0.1) * (n - 2)) / (n - 1)
    const tw = Math.min(w - 0.12, 0.36)
    p.rbox(`fab:${s.colour}`, [-tw / 2, tw / 2], [ty - 0.42, ty + 0.012], [0.024, 0.036], 0.006)
    p.rbox(`fab:${s.colour}`, [-tw / 2, tw / 2], [ty - 0.26, ty + 0.012], [-0.016, -0.004], 0.006)
  },

  tavla(p, s) {
    const { w, d, h } = s
    const fr = Math.min(0.03, w * 0.06), z0 = -d / 2, z1 = d / 2
    p.box('oak', [-w / 2, w / 2], [h - fr, h], [z0, z1])
    p.box('oak', [-w / 2, w / 2], [0, fr], [z0, z1])
    p.box('oak', [-w / 2, -w / 2 + fr], [fr, h - fr], [z0, z1])
    p.box('oak', [w / 2 - fr, w / 2], [fr, h - fr], [z0, z1])
    p.box('paint:#f6f4ee', [-w / 2 + fr, w / 2 - fr], [fr, h - fr], [z0, z1 - 0.008])
    const m = Math.min(w, h) * 0.12
    const ax0 = -w / 2 + fr + m, ax1 = w / 2 - fr - m, ay0 = fr + m, ay1 = h - fr - m
    p.box(`paint:${s.colour}`, [ax0, ax1], [ay0, ay1], [z1 - 0.008, z1 - 0.006])
    // a calm abstract: a sun, a horizon, a block of colour
    const r = rng(s.seed + 3)
    const cx = ax0 + (ax1 - ax0) * (0.3 + r() * 0.4), cy = ay0 + (ay1 - ay0) * (0.55 + r() * 0.2)
    p.cyl(`paint:${s.accent}`, [cx, cy, z1 - 0.005], Math.min(ax1 - ax0, ay1 - ay0) * 0.18, 0.002, 'z', Math.min(ax1 - ax0, ay1 - ay0) * 0.18, 32)
    p.box('paint:#2f3a3f', [ax0, ax1], [ay0, ay0 + (ay1 - ay0) * 0.32], [z1 - 0.006, z1 - 0.0045])
    p.box('paint:#c9b79c', [ax0 + (ax1 - ax0) * 0.1, ax0 + (ax1 - ax0) * 0.45], [ay0 + (ay1 - ay0) * 0.18, ay0 + (ay1 - ay0) * 0.42], [z1 - 0.0045, z1 - 0.003])
  },

  gardin(p, s) {
    const { w, d, h } = s
    const rodY = h - 0.03
    p.cyl('blackSteel', [0, rodY, 0], 0.011, w + 0.16, 'x', 0.011, 10)
    for (const sx of [-1, 1]) {
      p.sphere('blackSteel', [sx * (w / 2 + 0.09), rodY, 0], 0.022)
      p.cyl('blackSteel', [sx * (w / 2 + 0.02), rodY + 0.02, -d / 2 + 0.02], 0.006, Math.max(0.04, d / 2), 'z', 0.006, 8)
    }
    // two gathered panels at the sides, falling in folds
    const pw = Math.min(0.55, w * 0.32), ph = rodY - 0.02
    for (const sx of [-1, 1]) {
      const g = new THREE.PlaneGeometry(pw, ph, 28, 1)
      const pos = g.getAttribute('position')
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i)
        pos.setZ(i, Math.sin(((x + pw / 2) / pw) * Math.PI * 7) * 0.028)
      }
      g.computeVertexNormals()
      g.translate(sx * (w / 2 - pw / 2 + 0.03), ph / 2, 0)
      p.add(`drape:${s.colour}`, g)
      for (let i = 0; i < 7; i++) p.cyl('blackSteel', [sx * (w / 2 - pw + 0.03) + sx * ((pw * i) / 6), rodY - 0.012, 0], 0.016, 0.008, 'x', 0.016, 10)
    }
  },

  'matta-rund'(p, s) {
    const { w, d } = s
    const h = clamp(s.h, 0.006, 0.03)
    p.cast = false
    p.cyl(`fab:${s.accent}`, [0, h / 2, 0], 0.5, h, 'y', 0.5, 48, [w, 1, d])
    p.cyl(`fab:${s.colour}`, [0, h / 2 + 0.0008, 0], 0.46, h, 'y', 0.46, 48, [w, 1, d])
    p.ring(`fab:${s.accent}`, [0, h + 0.0012, 0], 0.3 * Math.min(w, d), 0.315 * Math.min(w, d))
  },

  skafferi(p, s) {
    const { w, d } = s
    // enclosed under the stair: the sun never reaches it, so it need not cast shadows
    p.cast = false
    const bt = s.ctx.board ?? 0.02
    const shelves = s.ctx.shelves ?? [0.1, 0.5, 0.9, 1.3]
    const ceilX = s.ctx.ceilX
    const ceil = (x: number) => (ceilX ? interp1(ceilX, x) : s.h + 0.6)
    const spans = shelves.map((y, i) => s.ctx.spans?.[i] ?? clearSpan(ceilX, y, -w / 2, w / 2, 0.15))
    const paint = 'paint:#f3f2ee'
    // wall rails (väggskenor) at the back, up to the highest shelf they carry, under the ceiling
    const nr = Math.max(2, Math.round(w / 0.6) + 1)
    const rails = Array.from({ length: nr }, (_, i) => -w / 2 + 0.06 + ((w - 0.12) * i) / (nr - 1))
    for (const x of rails) {
      const carried = shelves.filter((_y, i) => spans[i] && x >= spans[i]![0] && x <= spans[i]![1])
      if (!carried.length) continue
      const top = Math.min(Math.max(...carried) + 0.04, ceil(x) - 0.03)
      p.box('paint:#dcdcd8', [x - 0.008, x + 0.008], [0.04, top], [-d / 2, -d / 2 + 0.012])
      shelves.forEach((y, i) => {
        const sp = spans[i]
        if (!sp || x < sp[0] || x > sp[1]) return
        p.box('paint:#dcdcd8', [x - 0.005, x + 0.005], [y - bt - 0.022, y - bt], [-d / 2 + 0.012, d / 2 - 0.05])
      })
    }
    const r = rng(s.seed + 21)
    // few colours, so the shelving stays a handful of draw calls
    const JARS = ['paint:#b5523b', 'paint:#d4b25a', 'paint:#4a6b5d']
    const BOXES = ['paint:#d8c99f', 'paint:#b5523b', 'cardboard', 'paint:#4a6b5d']
    shelves.forEach((y, i) => {
      const sp = spans[i]
      if (!sp || sp[1] - sp[0] < 0.05) return
      p.box(paint, [sp[0], sp[1]], [y - bt, y], [-d / 2, d / 2])
      // jars, tins and boxes, kept under the next shelf and the ceiling
      const above = shelves.find(o => o > y + 0.05)
      let x = sp[0] + 0.02
      while (x < sp[1] - 0.06) {
        const room = Math.min(above != null ? above - bt - y : 9, ceil(x) - y, ceil(Math.min(sp[1], x + 0.12)) - y) - 0.03
        const k = r()
        if (k < 0.4) {
          const jr = 0.035 + r() * 0.02, jh = Math.min(room, 0.1 + r() * 0.1)
          if (jh < 0.07) { x += 0.08; continue }
          const z = d / 2 - 0.05 - r() * (d - 0.14)
          p.cyl('jar', [x + jr, y + jh / 2 - 0.006, z], jr, jh - 0.012, 'y', jr, 10)
          p.cyl(JARS[Math.floor(r() * JARS.length)], [x + jr, y + jh - 0.006, z], jr * 0.9, 0.014, 'y', jr * 0.9, 10)
          x += jr * 2 + 0.012
        } else if (k < 0.62) {
          const tr = 0.035, th = Math.min(room, 0.11)
          if (th < 0.08) { x += 0.08; continue }
          for (const dz of [-0.06, 0.04]) {
            if (Math.abs(dz) > d / 2 - 0.05) continue
            p.cyl('tin', [x + tr, y + th / 2, dz], tr, th, 'y', tr, 10)
            p.cyl(JARS[Math.floor(r() * JARS.length)], [x + tr, y + th / 2, dz], tr + 0.001, th * 0.6, 'y', tr + 0.001, 10)
          }
          x += tr * 2 + 0.014
        } else {
          const bw = 0.05 + r() * 0.04, bh = Math.min(room, 0.15 + r() * 0.09), bd = Math.min(d - 0.08, 0.14 + r() * 0.05)
          if (bh < 0.1) { x += 0.08; continue }
          p.box(BOXES[Math.floor(r() * BOXES.length)], [x, x + bw], [y, y + bh], [-d / 2 + 0.03, -d / 2 + 0.03 + bd])
          x += bw + 0.01
        }
        if (r() < 0.12) x += 0.05
      }
    })
  },

  lampa(p, s) {
    const { w, d, h } = s
    p.rbox('paint:#f3f2ee', [-w / 2, w / 2], [0, h], [-d / 2, -d / 2 + 0.012], 0.004)
    const r = Math.min(h, d) * 0.48
    // the shade glows but casts no light: a point light here would cost every lit surface in the
    // scene, and the room lights next to the pantry already reach it (point lights cast no shadows)
    p.put('light', new THREE.CylinderGeometry(r, r, w - 0.02, 20, 1, false, 0, Math.PI), [0, h / 2, -d / 2 + 0.012], [0, 0, Math.PI / 2])
  },
}

/** A cylinder from a to b. */
function stick(p: Parts, mat: string, a: V3, b: V3, r: number) {
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b)
  const g = new THREE.CylinderGeometry(r, r, va.distanceTo(vb), 10)
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize()))
  const m = va.add(vb).multiplyScalar(0.5)
  g.translate(m.x, m.y, m.z)
  p.add(mat, g)
}

/** Linear interpolation in a sampled profile [[x, value], ...]. */
function interp1(prof: [number, number][], x: number) {
  if (x <= prof[0][0]) return prof[0][1]
  for (let i = 1; i < prof.length; i++) if (x <= prof[i][0]) return prof[i - 1][1] + ((prof[i][1] - prof[i - 1][1]) * (x - prof[i - 1][0])) / (prof[i][0] - prof[i - 1][0] || 1)
  return prof[prof.length - 1][1]
}

/** The longest part of [x0, x1] where a shelf top at y has at least `clear` below the ceiling. */
function clearSpan(ceilX: [number, number][] | undefined, y: number, x0: number, x1: number, clear: number): [number, number] | null {
  if (!ceilX || ceilX.length < 2) return [x0, x1]
  const ok = (h: number) => h - y >= clear
  let best: [number, number] | null = null, start: number | null = null
  const close = (end: number) => { if (start != null && (!best || end - start > best[1] - best[0])) best = [start, end]; start = null }
  for (let i = 0; i < ceilX.length; i++) {
    const [x, h] = ceilX[i]
    if (i > 0) {
      const [px, ph] = ceilX[i - 1]
      if (ok(ph) !== ok(h)) {
        const xc = px + ((x - px) * (y + clear - ph)) / (h - ph)
        if (ok(h)) start = xc
        else close(xc)
      }
    } else if (ok(h)) start = x
  }
  close(ceilX[ceilX.length - 1][0])
  const b = best as [number, number] | null
  return b && b[1] - b[0] > 0.02 ? [Math.max(x0, b[0]), Math.min(x1, b[1])] : null
}

function fridge(p: Parts, s: Spec, freezer: boolean) {
  const { w, d, h } = s
  if (s.ctx.support) { counterFront(p, s, freezer ? 'drawers2' : 'drawer'); return }
  if (h > 1.2 && s.flags.includes('integrated')) { tallCabinet(p, s, [s.flags.includes('combi') ? 'kylfrys' : freezer ? 'frys' : 'kyl']); return }
  if (h <= 0.95) {
    // under-counter, integrated look with its own top
    p.box('carcass', [-w / 2, w / 2], [PL, h], [-d / 2, d / 2 - FT])
    p.box('carcass', [-w / 2 + 0.02, w / 2 - 0.02], [0, PL], [-d / 2 + 0.03, d / 2 - PL_SET])
    fronts(p, freezer ? 'drawers2' : 'drawer', -w / 2, w / 2, PL, h, d / 2)
    return
  }
  // free-standing, stainless (or white when the name says so)
  const mat = s.flags.includes('white') ? 'appliance' : 'inox'
  const zf = d / 2, dt = 0.05
  p.rbox(mat, [-w / 2, w / 2], [0.03, h], [-d / 2, zf - dt - 0.004], 0.012)
  p.box('blackSteel', [-w / 2 + 0.03, w / 2 - 0.03], [0, 0.03], [-d / 2 + 0.05, zf - 0.05])
  const split = 0.03 + (h - 0.03) * 0.38
  const doors: Range[] = s.flags.includes('combi') ? [[0.03, split], [split, h]] : [[0.03, h]]
  doors.forEach(([a, b], i) => {
    p.rbox(mat, [-w / 2, w / 2], [a + GAP / 2, b - GAP / 2], [zf - dt, zf], 0.01)
    const len = Math.min(0.75, (b - a) * 0.55)
    const hy = doors.length === 1 ? clamp(1.05, a + len / 2 + 0.1, b - len / 2 - 0.1) : i === 0 ? b - 0.06 - len / 2 : a + 0.1 + len / 2
    handle(p, -w / 2 + 0.045, hy, zf, len, 'v')
  })
  if (freezer || s.flags.includes('combi')) p.box('screen', [0.05, 0.17], [h - 0.17, h - 0.13], [zf, zf + 0.002])
}

// the catalogue's builders draw into the same collector (their PartsLike is a structural copy of Parts)
for (const [name, nb] of Object.entries(NEW_BUILDERS)) {
  if (!(name in B)) (B as Record<string, (p: Parts, s: Spec) => void>)[name] = nb.build as unknown as (p: Parts, s: Spec) => void
}

function build(s: Spec): Built {
  const p = new Parts()
  B[s.type](p, s)
  return p.build()
}

/**
 * A tree's parts (trunk and crown, fadesAsTree) carry one anchor, the item's origin, its height and
 * how far its crown reaches, so the whole tree dissolves as one near the eye (treeFade.tsx). Other
 * items are left as they are.
 */
export function anchorTrees(built: Built): Built {
  const { min, max } = built.box
  const reach = Math.max(-min.x, max.x, -min.z, max.z)
  for (const m of built.meshes) if (fadesAsTree(m.mat) && !m.geo.getAttribute(TREE_ANCHOR)) anchorWhole(m.geo, max.y, reach)
  return built
}

/** The parts one item is drawn with, by material key, as the studio draws them (for tests). */
export function fixtureParts(it: FixtureItem): Built['meshes'] {
  return anchorTrees(build(planFixtures([it], () => DEFAULT_ROOM_HEIGHT)[0].spec)).meshes
}

// ---------------------------------------------------------------------------------------------
// How items relate: benches and what stands in them, stacked laundry, island hoods, flues.
// ---------------------------------------------------------------------------------------------

interface Placed { it: FixtureItem; type: FixtureType; w: number; d: number; h: number; elev: number; th: number; c: number; s: number }

function placed(it: FixtureItem): Placed {
  const type = typeOf(it.type)
  const th = ((Number(it.rotation_deg) || 0) * Math.PI) / 180
  return {
    it, type,
    w: Math.max(0.05, Number(it.size?.[0]) || FIXTURE_DEFAULTS[type].size[0]),
    d: Math.max(0.05, Number(it.size?.[1]) || FIXTURE_DEFAULTS[type].size[1]),
    h: Math.max(0.005, Number(it.height) || FIXTURE_DEFAULTS[type].height),
    elev: Number(it.elevation) || 0,
    th, c: Math.cos(th), s: Math.sin(th),
  }
}

/** plot point → item-local (x, z) with +z towards the front */
const toLocal = (q: Placed, [X, Y]: P2): P2 => {
  const dx = X - q.it.at[0], dy = Y - q.it.at[1]
  return [dx * q.c + dy * q.s, dx * q.s - dy * q.c]
}
const toPlot = (q: Placed, [x, z]: P2): P2 => [q.it.at[0] + x * q.c + z * q.s, q.it.at[1] + x * q.s - z * q.c]
const angleDiff = (a: number, b: number) => Math.abs(((((a - b) * 180) / Math.PI) % 360 + 540) % 360 - 180)

const BENCHES = new Set<FixtureType>(['bänkskåp', 'köksö', 'tvättbänk'])

interface Planned { item: FixtureItem; spec: Spec; key: string; lift: number }

function planFixtures(items: FixtureItem[], ceilingAbove: (it: FixtureItem) => number, ceilingAt?: (floor: string, p: P2) => number): Planned[] {
  const P = items.filter(it => it && Array.isArray(it.at)).map(placed)
  const ctx = new Map<string, Ctx>(P.map(q => [q.it.id, {}]))
  const lift = new Map<string, number>()
  const C = (q: Placed) => ctx.get(q.it.id)!

  for (const b of P) {
    if (!BENCHES.has(b.type)) continue
    const bc = C(b)
    const benchTop = b.elev + b.h
    for (const a of P) {
      if (a === b || a.it.floor !== b.it.floor || BENCHES.has(a.type)) continue
      const [lx, lz] = toLocal(b, a.it.at)
      if (Math.abs(lx) > b.w / 2 + 0.01 || Math.abs(lz) > b.d / 2 + 0.01 || a.elev > benchTop + 0.05) continue
      const ac = C(a)
      if (ac.support) continue
      const aligned = angleDiff(a.th, b.th) < 5
      const lam = b.type === 'tvättbänk' || flagsOf(b.it).includes('lam')
      const frontZ = aligned ? b.d / 2 - OH - lz : null
      const cut = (y0: number, y1: number, floor: boolean) => {
        if (!aligned) return
        ;(bc.cuts ??= []).push({ x0: lx - a.w / 2, x1: lx + a.w / 2, y0, y1, floor })
      }
      switch (a.type) {
        case 'diskho': {
          const onCounter = a.elev >= 0.3
          const top = benchTop - a.elev
          const sd = sinkDims(a.w, a.d, onCounter ? 'basin' : 'cabinet', onCounter ? top : undefined)
          ac.support = { top, frontZ, laminate: lam }
          ;(bc.holes ??= []).push(sinkHole(0, 0, sd).map(pt => toLocal(b, toPlot(a, pt))))
          bc.noSink = true
          break
        }
        case 'spishäll':
          ac.support = { top: benchTop - a.elev, frontZ, laminate: lam }
          bc.noHob = true
          break
        case 'diskmaskin':
          if (!aligned) break
          ac.support = { top: benchTop - a.elev, frontZ, laminate: lam }
          cut(PL, 99, false)
          bc.noDw = true
          break
        case 'ugn':
          if (!aligned || a.elev + a.h > benchTop - TOP_T + 0.01) break
          ac.support = { top: benchTop - a.elev, frontZ, laminate: lam }
          cut(a.elev - b.elev, a.elev - b.elev + a.h, false)
          break
        case 'kyl':
        case 'frys':
          if (!aligned || a.h > benchTop - a.elev + 0.01) break
          ac.support = { top: benchTop - a.elev, frontZ, laminate: lam }
          cut(PL, 99, false)
          break
        case 'tvättmaskin':
        case 'torktumlare':
          if (!aligned || a.elev + a.h > benchTop - TOP_T + 0.01) break
          ac.support = { top: benchTop - a.elev, frontZ, laminate: lam }
          cut(0, 99, true)
          break
        default:
          break
      }
    }
  }

  // stacked laundry: the dryer goes on top, otherwise the later of two machines in one spot
  const laundry = P.filter(q => q.type === 'tvättmaskin' || q.type === 'torktumlare')
  for (let i = 0; i < laundry.length; i++) {
    for (let j = i + 1; j < laundry.length; j++) {
      const a = laundry[i], b = laundry[j]
      if (a.it.floor !== b.it.floor || Math.hypot(a.it.at[0] - b.it.at[0], a.it.at[1] - b.it.at[1]) > 0.3 || Math.abs(a.elev - b.elev) > 0.05) continue
      const [lower, upper] = a.type === 'torktumlare' && b.type === 'tvättmaskin' ? [b, a] : [a, b]
      if (lift.has(upper.it.id) || lift.has(lower.it.id)) continue
      lift.set(upper.it.id, lower.h + 0.025)
      C(upper).stacked = true
    }
  }

  for (const q of P) {
    if (q.type === 'fläkt') {
      C(q).island = P.some(o => o.type === 'köksö' && o.it.floor === q.it.floor && (([x, z]) => Math.abs(x) <= o.w / 2 && Math.abs(z) <= o.d / 2)(toLocal(o, q.it.at)))
    }
    if (q.type === 'spishäll') {
      C(q).vent = P.some(o => o.type === 'fläkt' && o.it.floor === q.it.floor && flagsOf(o.it).includes('downdraft') && (([x, z]) => Math.abs(x) <= q.w / 2 && Math.abs(z) <= q.d / 2)(toLocal(q, o.it.at)))
    }
    if (q.type === 'braskamin') {
      C(q).noFlue = P.some(o => o.type === 'övrigt' && o.it.floor === q.it.floor && /rök|rör|kanal/i.test(o.it.name ?? '') && Math.hypot(o.it.at[0] - q.it.at[0], o.it.at[1] - q.it.at[1]) < Math.max(o.w, o.d) / 2 + 0.6)
    }
    if (q.type === 'braskamin' || q.type === 'fläkt') C(q).ceil = ceilingAbove(q.it) - q.elev - (lift.get(q.it.id) ?? 0)
    if (q.type === 'pendellampa') C(q).ceil = (ceilingAt ? ceilingAt(q.it.floor, q.it.at) : ceilingAbove(q.it)) - q.elev
    if (q.type === 'skafferi') {
      const c = C(q)
      c.shelves = q.it.shelves ?? [0.1, 0.5, 0.9, 1.3].filter(y => y <= q.h + 0.01)
      c.board = q.it.board_thickness ?? 0.02
      if (ceilingAt) {
        // ceiling over the shelving along its length, the lowest of its front and back edge
        const n = Math.max(2, Math.ceil(q.w / 0.04))
        c.ceilX = Array.from({ length: n + 1 }, (_, i) => {
          const x = -q.w / 2 + (q.w * i) / n
          const z = q.d / 2 - 0.002
          const hh = Math.min(ceilingAt(q.it.floor, toPlot(q, [x, -z])), ceilingAt(q.it.floor, toPlot(q, [x, z])))
          return [Math.round(x * 1000) / 1000, Math.round((hh - q.elev) * 1000) / 1000] as [number, number]
        })
      } else c.spans = q.it.shelf_spans
    }
  }

  return P.map(q => {
    const spec = specOf(q.it, C(q))
    return { item: q.it, spec, key: specKey(spec), lift: lift.get(q.it.id) ?? 0 }
  })
}

// ---------------------------------------------------------------------------------------------
// Shared, ref-counted geometry cache
// ---------------------------------------------------------------------------------------------

interface Entry { built: Built; refs: number; timer: ReturnType<typeof setTimeout> | null }
const cache = new Map<string, Entry>()

function useBuilt(key: string, spec: Spec): Built {
  const entry = useMemo(() => {
    let e = cache.get(key)
    if (!e) {
      e = { built: anchorTrees(build(spec)), refs: 0, timer: null }
      cache.set(key, e)
    }
    return e
    // the key covers everything in spec
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  useEffect(() => {
    entry.refs++
    if (entry.timer) { clearTimeout(entry.timer); entry.timer = null }
    return () => {
      entry.refs--
      if (entry.refs > 0) return
      entry.timer = setTimeout(() => {
        if (entry.refs > 0 || cache.get(key) !== entry) return
        cache.delete(key)
        entry.built.meshes.forEach(m => m.geo.dispose())
      }, 4000)
    }
  }, [entry, key])
  return entry.built
}

// ---------------------------------------------------------------------------------------------
// Components
// ---------------------------------------------------------------------------------------------

const EDGES: [number, number][] = [[0, 1], [1, 3], [3, 2], [2, 0], [4, 5], [5, 7], [7, 6], [6, 4], [0, 4], [1, 5], [2, 6], [3, 7]]
const noRaycast = () => {}

function SelectionBox({ box }: { box: THREE.Box3 }) {
  const pts = useMemo(() => {
    const a = box.min.clone().subScalar(0.015), b = box.max.clone().addScalar(0.015)
    const corner = (i: number) => new THREE.Vector3(i & 1 ? b.x : a.x, i & 2 ? b.y : a.y, i & 4 ? b.z : a.z)
    return EDGES.flatMap(([i, j]) => [corner(i), corner(j)])
  }, [box])
  return <Line points={pts} segments color="#ff7a1a" lineWidth={2.5} depthTest={false} transparent opacity={0.95} renderOrder={20} raycast={noRaycast} />
}

/** Material swaps for an item's chosen look: wood finish, fabric or paint colour, kitchen fronts and top. */
interface Swap { wood?: string; colour?: [string, string]; front?: string; top?: string }

function lookOf(plan: Planned, kitchen: KitchenLook | undefined): Swap {
  const it = plan.item
  const out: Swap = {}
  if (it.finish && FINISH_MAT[it.finish]) out.wood = FINISH_MAT[it.finish]
  if (it.color && plan.spec.colour && /^#[0-9a-f]{6}$/i.test(it.color)) out.colour = [plan.spec.colour, it.color]
  if (kitchen && isKitchen(it)) {
    // a wood finish by name (ek, körsbär ...), else a painted colour
    if (kitchen.fronts) out.front = FINISH_MAT[kitchen.fronts] ?? `front:${kitchen.fronts}`
    if (kitchen.benchtop) out.top = kitchen.benchtop === 'ek' ? 'oak' : `stone:${kitchen.benchtop}`
  }
  return out
}

function swap(key: string, look: Swap) {
  if (look.wood && key === 'oak') return look.wood
  if (look.front && key === 'front') return look.front
  if (look.top && key === 'stone') return look.top
  if (look.colour) {
    const [from, to] = look.colour
    const i = key.indexOf(':')
    if (i > 0 && key.slice(i + 1) === from) return key.slice(0, i + 1) + to
    if (key.endsWith(`|${from}`)) return key.slice(0, key.length - from.length) + to
  }
  return key
}

const lookKey = (l: Swap) => `${l.wood ?? ''}|${l.colour?.[1] ?? ''}|${l.front ?? ''}|${l.top ?? ''}`

interface ModelProps { plan: Planned; base: number; selected: boolean; look: Swap; kind: string; outdoor: boolean; box?: boolean; /** just added (or put back): it settles in */ fresh?: boolean; /** just taken away: it shrinks out, and is gone when its parent drops it */ leaving?: boolean }

const sameModel = (a: ModelProps, b: ModelProps) =>
  a.base === b.base && a.selected === b.selected && a.box === b.box && a.fresh === b.fresh && a.leaving === b.leaving && a.kind === b.kind && a.outdoor === b.outdoor && a.plan.key === b.plan.key && a.plan.lift === b.plan.lift &&
  a.plan.item.id === b.plan.item.id && a.plan.item.at[0] === b.plan.item.at[0] && a.plan.item.at[1] === b.plan.item.at[1] &&
  a.plan.item.elevation === b.plan.item.elevation && a.plan.item.rotation_deg === b.plan.item.rotation_deg && lookKey(a.look) === lookKey(b.look)

/** how small a new piece starts (of its size) */
const SETTLE_FROM = 0.82
/** A new piece settles in over this long, and a turn on the spot takes this long (ms). */
const SETTLE_MS = 220, TURN_MS = 240
const calm = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

const FixtureModel = memo(function FixtureModel({ plan, base, selected, look, kind, outdoor, box = true, fresh = false, leaving = false }: ModelProps) {
  const { item, spec, key, lift } = plan
  const built = useBuilt(key, spec)
  const y = base + (Number(item.elevation) || 0) + lift
  const turn = ((Number(item.rotation_deg) || 0) * Math.PI) / 180
  const outer = useRef<THREE.Group>(null), inner = useRef<THREE.Group>(null)
  const invalidate = useThree(st => st.invalidate)
  // a piece she has just added grows the last bit to its size, eased, and one she takes away
  // shrinks that bit before it is gone; nothing else about it moves
  const settle = useRef<{ t0: number; from: number; to: number } | null>(null)
  useLayoutEffect(() => {
    if (!inner.current || calm()) return
    if (leaving) settle.current = { t0: performance.now(), from: inner.current.scale.x, to: SETTLE_FROM }
    else if (fresh) { settle.current = { t0: performance.now(), from: SETTLE_FROM, to: 1 }; inner.current.scale.setScalar(SETTLE_FROM) }
    else return
    invalidate()
  }, [fresh, leaving, invalidate])
  // a turn where it stands (Vrid, the turn buttons, the keys) is eased from where it was; a piece
  // that is carried or dragged is turned by the hand that holds it, at once
  const was = useRef({ turn, x: item.at[0], y: item.at[1] })
  const turning = useRef<{ from: number; to: number; t0: number } | null>(null)
  useLayoutEffect(() => {
    const w = was.current, g = outer.current
    if (g && w.turn !== turn && w.x === item.at[0] && w.y === item.at[1] && !calm()) {
      let d = turn - w.turn
      d = ((d + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI
      // only what a button does: a step of at most a quarter turn
      if (Math.abs(d) <= Math.PI / 2 + 1e-6) { turning.current = { from: turn - d, to: turn, t0: performance.now() }; g.rotation.y = turn - d; invalidate() }
    } else turning.current = null
    was.current = { turn, x: item.at[0], y: item.at[1] }
  }, [turn, item.at[0], item.at[1], invalidate]) // eslint-disable-line react-hooks/exhaustive-deps
  useFrame(() => {
    const now = performance.now()
    const sc = settle.current
    if (sc && inner.current) {
      const t = Math.min(1, (now - sc.t0) / SETTLE_MS), e = 1 - (1 - t) ** 3
      inner.current.scale.setScalar(sc.from + (sc.to - sc.from) * e)
      if (t >= 1) settle.current = null
      shadowCasters.version++
      invalidate()
    }
    const tn = turning.current
    if (tn && outer.current) {
      const t = Math.min(1, (now - tn.t0) / TURN_MS), e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2
      outer.current.rotation.y = t >= 1 ? tn.to : tn.from + (tn.to - tn.from) * e
      if (t >= 1) turning.current = null
      shadowCasters.version++
      invalidate()
    }
  })
  return (
    <group ref={outer} name={item.id} userData={{ kind, id: item.id }} position={[item.at[0], y, -item.at[1]]} rotation={[0, turn, 0]}>
      <group ref={inner}>
        {built.meshes.map(m => (
          <mesh key={m.mat} geometry={m.geo} material={material(swap(m.mat, look), selected, outdoor)} castShadow={built.cast && castsShadow(m.mat)} receiveShadow />
        ))}
      </group>
      {built.light && spec.type === 'braskamin' && <pointLight position={built.light} color="#ff9447" intensity={1.4} distance={4} decay={2} />}
      {selected && box && <SelectionBox box={built.box} />}
    </group>
  )
}, sameModel)

export interface KitchenLook { fronts?: string; benchtop?: string }

export interface FixturesProps {
  items: FixtureItem[]
  /** finished floor level of a floor by name, metres above ground */
  floorLevel: (floor: string) => number
  selectedId?: string | null
  /** false: the selected item gets no outline box (the house build marks it on the floor instead) */
  selectionBox?: boolean
  hidden?: (item: FixtureItem) => boolean
  /** absolute ceiling height above an item (for hood chimneys and stove flues);
   *  defaults to its floor level + 2.5 m */
  ceiling?: (item: FixtureItem) => number
  /** ceiling height above a floor at a point (sloping ceilings: pantry shelves, pendant cords) */
  ceilingAt?: (floor: string, p: P2) => number
  /** the kitchen's fronts and benchtop: '#rrggbb' or 'ek' */
  kitchen?: KitchenLook
  /** the group's name and what a click on an item picks (userData.kind): the garden uses its own */
  name?: string
  kind?: string
  /** lit by the whole sky (garden items) */
  outdoor?: boolean
}

/** Every fitting and piece of furniture, one group per item with userData { kind: 'item', id }. */
export function Fixtures({ items, floorLevel, selectedId = null, hidden, ceiling, ceilingAt, kitchen, name = 'fixtures', kind = 'item', outdoor = false, selectionBox = true }: FixturesProps): JSX.Element {
  const plans = useMemo(() => {
    const shown = hidden ? items.filter(it => !hidden(it)) : items
    return planFixtures(shown, it => (ceiling ? ceiling(it) - floorLevel(it.floor) : DEFAULT_ROOM_HEIGHT), ceilingAt)
  }, [items, hidden, floorLevel, ceiling, ceilingAt])
  // What comes and goes while this is shown: a piece added (or put back: an undo, "Som på
  // bilderna") settles in, and one taken away ("Ta bort", "Tomt hus") stays a moment to shrink out.
  // What was there when this was first drawn, and what is only hidden, does neither.
  const seen = useRef<Set<string> | null>(null)
  const before = useRef(new Map<string, { pl: Planned; base: number; look: Swap }>())
  const [gone, setGone] = useState<{ pl: Planned; base: number; look: Swap; until: number }[]>([])
  const ids = useMemo(() => new Set(items.map(it => it.id)), [items])
  const fresh = useMemo(() => { const was = seen.current; return was ? new Set([...ids].filter(id => !was.has(id))) : new Set<string>() }, [ids])
  useEffect(() => {
    const was = seen.current
    seen.current = ids
    if (was && !calm()) {
      const left = [...before.current].filter(([id]) => was.has(id) && !ids.has(id)).map(([, v]) => ({ ...v, until: performance.now() + SETTLE_MS }))
      if (left.length) {
        setGone(g => [...g.filter(x => ids.has(x.pl.item.id) === false), ...left])
        const timer = setTimeout(() => setGone(g => g.filter(x => x.until > performance.now())), SETTLE_MS + 30)
        return () => clearTimeout(timer)
      }
    }
  }, [ids])
  useEffect(() => { before.current = new Map(plans.map(pl => [pl.item.id, { pl, base: floorLevel(pl.item.floor), look: lookOf(pl, kitchen) }])) }, [plans, floorLevel, kitchen])
  return (
    <group name={name}>
      {plans.map(pl => <FixtureModel key={pl.item.id} plan={pl} base={floorLevel(pl.item.floor)} selected={pl.item.id === selectedId} look={lookOf(pl, kitchen)} kind={kind} outdoor={outdoor} box={selectionBox} fresh={fresh.has(pl.item.id)} />)}
      {gone.filter(x => !ids.has(x.pl.item.id)).map(x => <FixtureModel key={`gone-${x.pl.item.id}`} plan={x.pl} base={x.base} selected={false} look={x.look} kind="gone" outdoor={outdoor} box={false} leaving />)}
    </group>
  )
}
