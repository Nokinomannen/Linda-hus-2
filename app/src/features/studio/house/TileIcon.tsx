// A small line drawing for a tile of the Lägg till sheet, seen from the side: a sofa looks like a
// sofa and a lamp like a lamp, so she does not have to read every name. The kind is found from the
// catalogue name's words; a piece none of them fits keeps its outline from above (Footprint).
import type { ReactNode } from 'react'
import { Footprint } from '../../../engine/ui'

export type TileKind = 'sofa' | 'armchair' | 'chair' | 'stool' | 'bench' | 'bed' | 'table' | 'desk' | 'floorlamp' | 'tablelamp' | 'pendant'
  | 'shelf' | 'cabinet' | 'wardrobe' | 'tv' | 'rug' | 'plant' | 'tree' | 'frame' | 'candles'
  | 'parasol' | 'grill' | 'lamppost' | 'lounger' | 'planter' | 'diningset'

/** The drawing for a catalogue name ("Soffa 3-sits" is a sofa), or null for one it does not know. */
export function tileKind(name: string): TileKind | null {
  const n = name.toLowerCase().replace(/\u00ad/g, '')
  const has = (...w: string[]) => w.some(x => n.includes(x))
  // the terrace's own things first ("Lyktstolpe" is no chair, "Planteringslåda" no chest of drawers)
  if (has('parasoll')) return 'parasol'
  if (has('grill')) return 'grill'
  if (has('lyktstolpe', 'stolpe')) return 'lamppost'
  if (has('solstol', 'solsäng', 'vilstol')) return 'lounger'
  if (has('planteringslåda', 'odlingslåda', 'pallkrage')) return 'planter'
  if (has('matgrupp')) return 'diningset'
  if (has('kruka')) return 'plant'
  if (has('lampa', 'plafond')) return has('golv') ? 'floorlamp' : has('bord', 'säng') ? 'tablelamp' : 'pendant'
  if (has('gran')) return 'tree'
  if (has('ljus', 'krans')) return 'candles'
  if (has('soffa')) return 'sofa'
  if (has('fåtölj')) return 'armchair'
  if (has('säng', 'bädd')) return 'bed'
  if (has('tv')) return 'tv'
  if (has('pall', 'puff')) return 'stool'
  if (has('bänk') && !has('bänkskåp')) return 'bench'
  if (has('stol')) return 'chair'
  if (has('skrivbord')) return 'desk'
  if (has('bord', 'vagn')) return 'table'
  if (has('garderob', 'klädställ', 'klädhängare')) return 'wardrobe'
  if (has('hylla')) return 'shelf'
  if (has('byrå', 'skåp', 'sideboard', 'skänk', 'kommod', 'vitrin', 'låda', 'kista')) return 'cabinet'
  if (has('matta')) return 'rug'
  if (has('växt', 'blomma')) return 'plant'
  if (has('tavla', 'spegel')) return 'frame'
  return null
}

const DRAW: Record<TileKind, ReactNode> = {
  sofa: <><path d="M10 38 V26 a4 4 0 0 1 4-4 h48 a4 4 0 0 1 4 4 V38" /><path d="M6 30 h8 v12 H6 z M62 30 h8 v12 h-8 z" /><path d="M14 34 h48 v8 H14 z" /><path d="M10 42 v4 M66 42 v4" /></>,
  armchair: <><path d="M22 34 V18 a4 4 0 0 1 4-4 h24 a4 4 0 0 1 4 4 V34" /><path d="M16 28 h8 v14 h-8 z M52 28 h8 v14 h-8 z" /><path d="M24 34 h28 v8 H24 z" /><path d="M18 42 v5 M58 42 v5" /></>,
  chair: <><path d="M28 8 V30 h22" /><path d="M28 30 V47 M50 30 V47" /><path d="M28 8 h4" /></>,
  stool: <><path d="M24 22 h28" /><path d="M28 22 L24 46 M48 22 L52 46 M27 36 h22" /></>,
  bench: <><path d="M10 26 h56 v5 H10 z" /><path d="M14 31 V46 M62 31 V46" /></>,
  bed: <><path d="M8 18 V46 M68 30 V46" /><path d="M8 32 h60" /><path d="M8 32 V30 a4 4 0 0 1 4-4 h56 v6" /><path d="M12 26 q6-6 14 0" /><path d="M8 40 h60" /></>,
  table: <><path d="M8 20 h60 v4 H8 z" /><path d="M14 24 V47 M62 24 V47" /></>,
  desk: <><path d="M8 20 h60 v4 H8 z" /><path d="M12 24 V47 M50 24 h14 v23 H50 z M50 34 h14" /></>,
  floorlamp: <><path d="M28 6 h20 l5 14 H23 z" /><path d="M38 20 V45 M30 47 h16" /></>,
  tablelamp: <><path d="M28 10 h20 l5 14 H23 z" /><path d="M38 24 V38 M30 38 h16 v8 H30 z" /></>,
  pendant: <><path d="M38 2 V16" /><path d="M24 30 a14 14 0 0 1 28 0 z" /><path d="M34 34 h8" /></>,
  shelf: <><path d="M20 4 h36 v44 H20 z" /><path d="M20 15 h36 M20 26 h36 M20 37 h36" /><path d="M25 15 v-7 M29 15 v-6 M44 26 v-8 M48 26 v-6" /></>,
  cabinet: <><path d="M10 14 h56 v30 H10 z" /><path d="M10 24 h56 M10 34 h56" /><path d="M34 19 h8 M34 29 h8 M34 39 h8" /><path d="M14 44 v4 M62 44 v4" /></>,
  wardrobe: <><path d="M20 4 h36 v44 H20 z" /><path d="M38 4 v44" /><path d="M34 24 v6 M42 24 v6" /></>,
  tv: <><path d="M14 6 h48 v28 H14 z" /><path d="M38 34 v4 M12 38 h52 v8 H12 z" /></>,
  rug: <><path d="M12 30 L24 18 h40 L52 30 z" /><path d="M16 34 h36 M20 26 h32" /><path d="M10 34 L4 40 M54 34 l-4 6" /></>,
  plant: <><path d="M28 32 h20 l-3 14 H31 z" /><path d="M38 32 C38 22 30 16 24 14 M38 32 C38 20 46 14 52 12 M38 32 V12" /></>,
  tree: <><path d="M38 4 L24 22 h8 L20 36 h36 L44 22 h8 z" /><path d="M34 36 h8 v8 h-8 z" /></>,
  frame: <><path d="M20 6 h36 v40 H20 z" /><path d="M25 11 h26 v30 H25 z" /><path d="M27 37 l8-10 6 6 4-4 6 8" /></>,
  parasol: <><path d="M10 20 Q38 0 66 20 z" /><path d="M38 6 V47 M30 47 h16" /></>,
  grill: <><path d="M20 18 h36 a2 2 0 0 1 0 0 q0 12 -18 12 q-18 0 -18 -12 z" /><path d="M20 18 q18 -12 36 0" /><path d="M28 30 L22 47 M48 30 L54 47 M38 30 V47" /></>,
  lamppost: <><path d="M32 6 h12 l3 10 H29 z" /><path d="M38 16 V45 M30 47 h16" /></>,
  lounger: <><path d="M8 34 h40 L62 18" /><path d="M8 34 v10 M44 34 v10 M60 22 v4" /><path d="M10 30 h36" /></>,
  planter: <><path d="M12 30 h52 l-4 16 H16 z" /><path d="M20 30 q2-12 8-16 M32 30 q0-14 6-20 M46 30 q2-12 10-16" /></>,
  diningset: <><path d="M22 22 h32 v3 H22 z M28 25 V44 M48 25 V44" /><path d="M10 12 V44 M10 30 h8 V44 M66 12 V44 M66 30 h-8 V44" /></>,
  candles: <><path d="M12 40 h52 v6 H12 z" /><path d="M18 40 V28 M30 40 V24 M46 40 V24 M58 40 V28" /><path d="M18 24 v-3 M30 20 v-3 M46 20 v-3 M58 24 v-3" /></>,
}

/** The tile's picture: the drawing for its kind, or its outline from above. */
export function TileIcon({ name, size, round }: { name: string; size: [number, number]; round?: boolean }) {
  const k = tileKind(name)
  if (!k) return <Footprint size={size} shape={round ? 'round' : 'box'} />
  return (
    <svg viewBox="0 0 76 54" width={76} height={54} aria-hidden="true" data-icon={k}
      fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      {DRAW[k]}
    </svg>
  )
}
