// The catalogue's public surface. Import from here; the files behind it may be split further.
export * from './types'
export { CATALOG_ITEMS } from './items'
export { catalog, createCatalog, getItem, itemsByCategory, itemsForRoom, requireItem, searchCatalog, SIZE_DISCLAIMER, type Catalog, type ResolvedModel, type SearchOptions } from './registry'
export { buildWith, ENGINE_BUILDERS, fadesAsTree, NEW_BUILDERS, resolveBuilder, type Builder, type BuilderSpec, type Built, type NewBuilder, type PartsLike } from './builders'
export {
  COLOUR_DISCLAIMER, FLOORS, getStyle, lookFor, METALS, PALETTE, PALETTE_LIST, STYLE_IDS, STYLE_LIST, STYLES, surfacesFor, WOOD_TONES,
  type FloorChoice, type FloorId, type NamedColour, type StyleId, type StylePreset, type WoodFinish,
} from './styles'
export {
  furnishHome, furnishRoom,
  type ExistingItem, type FurnishedItem, type FurnishHomeInput, type FurnishHomeResult, type FurnishResult, type FurnishRoomInput, type WallOpening, type WallSegment,
} from './furnish'
export { bodyOf, existingBody, Planner, Room, type Body } from './planner'
export {
  roomInputFromLevel, roomInputsFromLevel, toFurniture,
  type FurnitureOut, type ModelItemLike, type ModelLevelLike, type ModelOpeningLike, type ModelRoomLike, type ModelWallLike, type RoomInput,
} from './fromModel'
