# Catalogue, styles and "Möblera åt mig"

Everything in this folder is data and pure functions. Nothing here touches React, the canvas, the
store or the network. It is wired in three places:

- `engine/Fixtures.tsx` registers `NEW_BUILDERS` in its builder table, with their defaults, automatic
  colours and seeds, and reads a placed item's flags from its catalogue row (`FixtureItem.catalogId`).
- `engine/buildBuilding.ts` (`engineTypeOf`) turns a catalogue id in the project's data into the
  engine's item type, so saved furniture and fixed fittings draw with the row's model.
- `features/studio/CatalogPanel.tsx` is the list in the Möblera panel, `features/studio/AutoFurnish.tsx`
  the "Möblera åt mig" panel, and `features/studio/design/furnish.ts` the step from `furnishHome`
  to one edit of the design (one undo step).

```
catalog/
  types.ts        CatalogItem and the room type ids
  items/*.ts      the catalogue, one file per section (187 rows, Jul and the four plain pieces of "Egna möbler" among them)
  builders/*.ts   procedural models written for the catalogue, plus the collector they draw into
  registry.ts     lookup by id, section and room type; Swedish search with family words (SYNONYMS)
  styles.ts       six style presets and our own colour palette
  geometry.ts     plan geometry (points, polygons, turned rectangles)
  planner.ts      the hard rules: one question, "may this piece stand here?"
  furnish.ts      furnishRoom and furnishHome
  fromModel.ts    from a house model level to furnishing input, and from the result to furniture items
  placeNew.ts     where a piece added from the list lands: a free wall of the room, away from its label
  swap.ts         "Byt ut": the pieces of the same family, and the swap that keeps place, turn and wall
  index.ts        the public surface: import from here
```

Tests are in `app/tests/unit/catalog/`. Run them with
`npx vitest run tests/unit/catalog` from `app/`.

## What is true and what is assumed

- Sizes of rows marked `existing` are the engine's own defaults (a test compares them with the
  engine source). All other sizes are typical Nordic retail dimensions written from memory, not
  taken from a product. Show `SIZE_DISCLAIMER` (registry.ts) where sizes matter to a purchase.
- Everything `furnishRoom` places carries `status: 'assumed'` and `source: 'moblera-at-mig'`. It is
  a suggestion made by rules, never a fact about the home. Keep that marking when you store it.
- Colours are our own hex values with our own names. There are no NCS or paint-brand codes here,
  and none may be added without a licence. Show `COLOUR_DISCLAIMER` (styles.ts) next to swatches.

## How to add an item

Add one `row(...)` to the right file in `items/`:

```ts
row('soffa-2', 'Soffa 2-sits', [160, 90, 80], 'V:soffa', { ...sofa, flags: ['seats2'], rooms: ['living'], searchWords: ['tvåsitssoffa', 'soffa'] })
```

- The id is ASCII, lower case, hyphenated, and permanent: saved designs refer to it. Never rename
  or reuse one. To retire an item, keep the row and take it out of the panel.
- Size is `[width, depth, height]` in centimetres in the row and metres in the resulting data.
  Width is the side facing the room, depth is front to back.
- `impl` is `E:<builder>` (an engine builder at its own default size), `V:<builder>` (an engine
  builder at another size or with other flags), `N:<builder>` (a builder from `builders/`) or
  `G:<builder>` (as N, and a candidate for a glTF model later).
- Behaviour is data. Say where it lives (`placement`), whether it wants a wall (`wallSnap`), what
  it collides with (`collide`: a table is `top-only` so low things fit under it, rugs and pictures
  are `none`), how much free depth it wants in front (`clearance`), whether it is a fixed fitting
  (`fixed`), which colour slots it has (`looks`) and which style colour it takes (`styleRole`).
  Never test an item's name or id in code to decide behaviour.
- Give `searchWords`: what a person would type besides the name. A test checks that every item
  is found by its name and by each search word.
- `stretch` gives the range the customer may resize it within, in centimetres per axis.

The catalogue tests check every row for sane metres, a resolvable model and consistent flags, so
run them after adding one.

## How to add a builder

A builder is `(p, s) => void` (type `Builder` in `builders/parts.ts`). It adds boxes, cylinders
and lathes to the collector `p` in the item's own frame and returns nothing; the collector merges
them into one geometry per material.

- Frame: origin at the centre of the footprint on the floor, x across the width, y up, +z the
  front. Metres. Stay inside `[-w/2, w/2] x [0, h] x [-d/2, d/2]`; small things standing on a
  shelf may reach above `h`.
- Read every measure from the spec (`s.w`, `s.d`, `s.h`) so the model stretches without distortion.
- Use only the engine's material keys (`KNOWN_MATERIALS` and the `fab:`, `paint:`, `drape:` ...
  prefixes). Wood parts use `'oak'` so the finish picker can swap them. Coloured parts use
  `` `fab:${s.colour}` `` or `` `paint:${s.colour}` `` so the look picker can swap them; go through
  `col(s.colour, fallback)` because the engine may hand you an empty colour.
- Keep it cheap: at most 7 materials (one draw call each) and a few thousand triangles.
- Variation goes through `s.flags` (strings), because that is what the engine's spec carries.
- Register it in `builders/index.ts` under the name catalogue rows use, with its `auto` colours
  when it takes a colour and `seeded: true` when it reads `s.seed`.

The builder tests build every new builder at its catalogue size and at its smallest and largest
size, and check the bounding box, the materials, the triangle count and that the colour swap works.

## Wiring: registering the builders in the engine

`PartsLike` and `BuilderSpec` in `builders/parts.ts` are structural copies of the engine's
collector class and spec, so a `Builder` is assignable to the engine's `(p: Parts, s: Spec) => void`
as it is. In the engine's fixtures module:

1. Add the keys of `NEW_BUILDERS` to the builder type union and to the builder table:
   `for (const [name, b] of Object.entries(NEW_BUILDERS)) B[name] = b.build`.
2. Add `b.auto` to the engine's automatic colour table and `b.seeded` to its seeded set, so the
   look picker and the per-item variation work for the new types.
3. Build the engine's per-type defaults (label, size, height, elevation) from the catalogue
   instead of keeping a second table: `catalog.items` has everything, and
   `catalog.idForEngineType('soffa')` maps today's type names to rows for old data.
4. When making a spec for a placed item, take `flags` and `tall` from the row's
   `model.params` and let them win over the engine's name parsing.
5. `CatalogParts` is a second implementation of the collector, there so the builders can be
   tested without React. Once the engine exports its own collector, use that and delete the copy.

`catalog.resolveModel(item)` tells you where a model comes from: `source: 'engine'` (a builder
the engine has), `'catalog'` (with `build` attached) or `'gltf'` (a file, with a procedural
placeholder to show while it loads). No row uses glTF today; the two rows marked
`origin: 'gltf-candidate'` are drawn by simple builders.

Flags in the catalogue that the engine's builders do not act on yet (the item still draws, as
the plain variant): `wall` on the wall-hung tvs (should leave out the foot), `wallhung` on the
wall-hung WC, `vanity` and `double` on the kommod rows, `pillar` on the stacked laundry pillar,
`island` on the free-hanging hood, `seats4`.

Placement, for the editor: `floor` stands on the floor; `wall` hangs at `elevation` with its back
on a wall and should be dragged along wall faces; `ceiling` hangs from the ceiling (for the
plafond, elevation is ceiling height minus the item's height; the pendant keeps its own height
and draws its cord up); `surface` stands on another item's `surfaceAt`; `rug` lies flat under
everything.

## Wiring: styles

`STYLES[id]` is one preset. `surfacesFor(style, rooms)` gives the wall paint and floor for every
room by its type plus the kitchen's fronts and worktop; `lookFor(style, item, pick)` gives the
colour and wood finish for one catalogue item. Each floor names the engine surface that draws it
today (`surface`) and the tint to draw it in; `ek-fiskben` and `schackrutigt` fall back to the
plain surface until those patterns exist. Apply a style as one edit so it is one undo step.

## Wiring: calling furnish

From the house model, the short way (fromModel.ts does the conversions that are easy to get
wrong: a model opening's `offset` is its centre while the furnisher counts to its near edge, a
door's swing side has to be turned into "into this room or out of it", a long wall's openings
have to be dealt out to the rooms they face, and fixtures may carry the engine's type names):

```ts
import { furnishHome, roomInputsFromLevel, toFurniture } from './catalog'

const rooms = roomInputsFromLevel(level, { furniture: idea.furniture.filter(f => f.levelId === level.id) })
const home = furnishHome({ rooms, style: 'skandinaviskt-ljust', seed })
const added = home.rooms.flatMap(r => toFurniture(r, level.id, newId))   // push onto idea.furniture as one edit
```

`fromModel.ts` reads the model's shapes structurally (it does not import `core/model`), so a
model `Level`, `Room`, `Opening`, `Fixture` and `FurnitureItem` can be passed as they are. Fixture
overrides of the active idea (moved or hidden fittings) are not applied there: apply them to the
fixtures before the call. A test furnishes the three sample homes through this bridge when
`app/src/samples/` exists in the checkout (or `SAMPLES_DIR` points at it).

By hand, for anything that is not a model level:

```ts
import { furnishRoom, furnishHome } from './catalog/furnish'

const result = furnishRoom({
  roomId, roomType,               // the model's room type id
  polygon,                        // the room's floor outline, metres, any winding
  walls: [{ id, a, b, openings: [{ kind: 'door', offset: 0.4, width: 0.9, swing: 'in' }, { kind: 'window', offset: 2.0, width: 1.2, sill: 0.9, head: 2.1 }] }],
  ceilingHeight: 2.5,
  style: 'skandinaviskt-ljust',
  seed: 0,                        // "Nästa förslag" is seed + 1
  existing: [{ catalogId: 'bankskap-60', at, rotation_deg, size: { w, d, h } }],
})
```

- Coordinates are whatever frame the polygon is in; the result uses the same one. Rotation is in
  degrees counter-clockwise with the front facing −y at 0, as in the engine.
- `walls` may be centre lines or inner faces; each is matched to the polygon edge it runs along
  (within half its `thickness` plus 8 cm when a thickness is given, otherwise within 0.45 m). An opening's `offset` counts from the wall's `a`. `swing` is seen from this
  room: `'in'` when the leaf opens into it. Leave it out when unknown and the careful choice
  (`'in'`) is made. Without `walls` every edge is a solid wall.
- Pass everything that already stands in the room as `existing`: fixed fittings and furniture.
  With a `catalogId` the piece keeps its catalogue behaviour (a kitchen run keeps 0.9 m free in
  front), and a room that already has a bed, sofa, dining table, desk or wardrobe gets no second.
- For a room under a sloping roof pass the lowest ceiling height where furniture may stand.
- The result's `items` map straight to placed items: `catalogId`, `at`, `rotation_deg`,
  `elevation`, `size` (store it only where it differs from the catalogue size: curtains are cut
  to their window), `colour` for the fabric or paint slot, `finish` for the wood slot, and `on`
  (the index of the piece it stands on, for a host id). Keep `status: 'assumed'`.
- `explanation` is a short Swedish text for the customer. Show it as it is.
- `furnishHome({ rooms, style, seed })` runs every room, lets the living room take the dining
  table when the home has no dining room and no kitchen of 12 m² or more, and varies colours
  between rooms of the same type.
- Bathroom, WC and laundry are left to their fixed fittings on purpose and say so.
- Insert the result as one edit, so "Ångra" removes the whole suggestion.

The hard rules (planner.ts) hold for every piece placed: inside the room polygon, no overlap at
shared height, clear of every door's swing or landing, nothing taller than the sill in front of
a window, the free depth in front of each piece kept, a walk of 0.8 m between every pair of doors
(where the empty room is wide enough to have one; a narrower room is never made narrower), no
floor walled in behind furniture, and every piece that must be reached reachable. The walk rules
are tested on a 5 cm grid, so widths are true to within a few centimetres. Round items are
treated as their bounding square.

`Planner.fits(body)` is usable on its own, for example to mark a dragged item red with a reason
or to validate an AI-planned layout before it is shown.

## Known gaps

- The corner sofa and divan sofa are in the catalogue but not used by "Möblera åt mig": their
  footprint is treated as a full rectangle, which leaves no good place for the table.
- A kitchen island gets no bar stools, and no kitchen fittings are ever placed.
- A hall gets no doormat: the rules do not know which door is the front door.
- Rooms that are open to each other are furnished one polygon at a time.
- There are no thumbnails yet; the builders can render them (`buildWith`).
