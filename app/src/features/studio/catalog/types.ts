// The furniture catalogue as data. One CatalogItem is one row a customer can pick ("Soffa 3-sits");
// several rows may share one model builder. Everything that decides how an item behaves (where it
// may stand, what it collides with, which colours it takes) is a field here, never a regex over
// its Swedish name.
//
// Units are metres. An item's own frame is the engine's: origin at the centre of its footprint at
// its bottom, x across its width (size.w), y up, +z towards its front (the side you sit on or
// open), depth size.d.

/** Room types as the house model names them. Behaviour never depends on a room's display name. */
export const ROOM_TYPES = [
  'kitchen', 'living', 'bedroom', 'bathroom', 'wc', 'hall', 'laundry', 'storage', 'closet', 'office',
  'dining', 'balcony', 'garage', 'other',
] as const
export type RoomType = (typeof ROOM_TYPES)[number]

/** Catalogue sections, in the order the catalogue panel shows them. */
export const CATALOG_CATEGORIES = [
  { id: 'vardagsrum', name: 'Vardagsrum' },
  { id: 'kok', name: 'Kök och matplats' },
  { id: 'sovrum', name: 'Sovrum' },
  { id: 'hall', name: 'Hall' },
  { id: 'badrum', name: 'Badrum' },
  { id: 'tvatt-forvaring', name: 'Tvätt och förvaring' },
  { id: 'arbetsrum', name: 'Arbetsrum' },
  { id: 'barnrum', name: 'Barnrum' },
  { id: 'belysning', name: 'Belysning' },
  { id: 'mattor-dekor', name: 'Mattor och dekor' },
  { id: 'vaxter', name: 'Växter' },
  { id: 'jul', name: 'Jul' },
  { id: 'ute', name: 'Ute' },
] as const
export type CatalogCategory = (typeof CATALOG_CATEGORIES)[number]['id']

export interface Size3 { w: number; d: number; h: number }

export interface ItemSize extends Size3 {
  /** present when the customer may resize the item; the model stretches without distortion */
  min?: Size3
  max?: Size3
}

/**
 * Where an item lives:
 * - floor: stands on the floor
 * - wall: hangs on a wall at `elevation`, its back flush against the wall
 * - ceiling: hangs from the ceiling; `elevation` is the default bottom height in a 2.5 m room
 * - surface: stands on another item (a lamp on a table); `elevation` is the fallback when no host is known
 * - rug: lies flat on the floor under other things
 */
export type Placement = 'floor' | 'wall' | 'ceiling' | 'surface' | 'rug'

/** required: must have its back on a wall. preferred: looks right against a wall but may stand free. */
export type WallSnap = 'required' | 'preferred' | 'none'

/** solid: fills its whole height. top-only: a table, only its top blocks. none: rugs, pictures, curtains. */
export type Collide = 'solid' | 'top-only' | 'none'

/** Appearance slots an item accepts. fabric and paint take a hex colour, wood a finish name. */
export type LookSlot = 'fabric' | 'wood' | 'paint' | 'front' | 'top'

/** Which colour of a style preset an item takes when a style is applied. */
export type StyleRole = 'seating' | 'bed' | 'rug' | 'curtain' | 'accent' | 'shade' | 'lamp' | 'pot' | 'art' | 'towel' | 'outdoor'

/** Parameters handed to a procedural builder. `flags` are the builder's own switches ('round', 'drawers', 'sliding' ...). */
export interface BuilderParams {
  flags?: string[]
  /** tall kitchen cabinets: the module kinds, left to right */
  tall?: string[]
}

export type ModelRef =
  | {
    kind: 'procedural'
    /** a key in the builder registry: an engine builder ('soffa') or one of catalog/builders ('piano') */
    builder: string
    params: BuilderParams
  }
  | {
    kind: 'gltf'
    /** served from our own origin */
    url: string
    /** uniform scale from the file's units to metres */
    scale: number
    /** shown at once while the file loads, and kept when it fails */
    placeholder: { builder: string; params: BuilderParams }
  }

/** How an item came to be in this catalogue, from docs/produkt/underlag/research-sims-och-assets.md section 6. */
export type Origin =
  /** an engine builder at its own default size */
  | 'existing'
  /** an engine builder at another size or with other flags */
  | 'variant'
  /** a builder written for the catalogue (catalog/builders) */
  | 'new'
  /** drawn by a simple builder today; an organic shape that would look better as a glTF model */
  | 'gltf-candidate'

export interface CatalogItem {
  /** stable, ASCII, never reused, never renamed: saved designs refer to it */
  id: string
  /** Swedish, as the customer reads it */
  name: string
  category: CatalogCategory
  /** rooms where the item is offered first and where "Möblera åt mig" may use it */
  roomTypes: RoomType[]
  size: ItemSize
  shape: 'box' | 'round'
  placement: Placement
  /** bottom above the floor, metres (see Placement) */
  elevation: number
  /** free depth wanted in front of the item, metres */
  clearance: number
  wallSnap: WallSnap
  collide: Collide
  model: ModelRef
  /** appearance slots the item accepts */
  looks: LookSlot[]
  /** which style colour it takes; absent: only wood and metal follow the style */
  styleRole?: StyleRole
  /** fast inredning: belongs to the house, is not cleared with the furniture and not placed by "Möblera åt mig" */
  fixed: boolean
  /** stands outdoors, on the plot or a balcony */
  outdoor: boolean
  /** a building or a roof on posts: the plot's rules apply (prickmark, distance to the boundary) */
  building?: boolean
  /** belongs on a window (curtains, blinds), so it may cover one */
  onWindow?: boolean
  /** a top that other things can stand on, metres above the item's bottom */
  surfaceAt?: number
  /** you sit on it at a table */
  seat?: boolean
  /** gives light: output as data (the model glows; the renderer decides what casts light) */
  light?: { lumen: number; kelvin: number }
  /** 1 needed at launch, 2 soon, 3 later */
  tier: 1 | 2 | 3
  origin: Origin
  tags: string[]
  /** Swedish words people type when they look for it, besides the name */
  searchWords: string[]
}

/** Plan point in metres: [x, y]. */
export type P2 = [number, number]
