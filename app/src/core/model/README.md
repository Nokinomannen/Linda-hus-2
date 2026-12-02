# core/model: the HouseProject contract

One JSON document describes one home: what was uploaded, what the pipeline read, what the customer
confirmed, and what they are playing with. Every part of the app reads and writes this shape.
Pure TypeScript: no React, no three.js. Import from the folder: `import { type HouseProject, validateProject } from '../core/model'`.

## Three layers

| Layer | What | Who writes | Rule |
|---|---|---|---|
| `analysis[]` | The pipeline's drafts, newest last. Each element has a confidence and the page it came from. | The pipeline | Never edited afterwards. |
| `model` | The confirmed, corrected house and site. `null` until a draft is accepted. | The 2D check | The only thing 3D reads. `rev` goes up by one on every saved correction. |
| `design` | Ideas: loose furniture, colours and materials, garden. | The studio | Refers to model elements by id. Never writes to the model. |

Beside them: `meta` (name, audience, address, share settings, feature flags), `documents` (the
uploads, their pages, which level each drawing shows and its scale) and `schemaVersion`.

Fixed fittings that belong to the building (kitchen, bathroom, built-in wardrobes) are
`model.house.levels[].fixtures`. Loose furniture is `design.ideas[].furniture`, also when a
drawing shows it (`placedBy: 'drawing'`).

## A small example

```json
{
  "schemaVersion": 1,
  "meta": { "id": "…", "name": "Trea med balkong", "audience": "maklare", "createdAt": "…", "updatedAt": "…",
            "locale": "sv-SE", "features": {}, "share": { "enabled": false, "shareId": null, "mode": "view" } },
  "documents": [],
  "analysis": [],
  "model": {
    "rev": 1, "basedOnAnalysisId": null, "updatedAt": "…", "scaleConfirmed": true, "site": null,
    "house": {
      "frame": { "unit": "m", "axes": "x_right_y_up_z_up", "origin": "footprint_min_corner", "zero": "entry_floor", "northDeg": null },
      "footprint": null, "stairs": [], "roofBodies": [], "skylights": [],
      "exterior": { "platforms": [], "chimneys": [], "materials": {} },
      "levels": [{
        "id": "lvl_1", "name": "Lägenheten", "kind": "storey", "elevation": 0, "ceilingHeight": 2.5, "slabThickness": 0.3,
        "prov": { "source": { "kind": "user" }, "status": "user", "confidence": 1,
                  "fields": { "ceilingHeight": { "source": { "kind": "default", "rule": "level.ceilingHeight" }, "status": "assumed", "confidence": 0.5 } } },
        "walls": [{ "id": "wall_1", "a": [0, 0], "b": [6, 0], "thickness": 0.3, "kind": "exterior", "prov": { "…": "…" } }],
        "openings": [{ "id": "open_1", "kind": "door", "wallId": "wall_1", "offset": 1.5, "width": 0.9, "sill": 0, "head": 2.1, "prov": { "…": "…" } }],
        "rooms": [{ "id": "room_1", "name": "Sovrum", "type": "bedroom", "labelAt": [1.5, 2], "polygon": [[0.15, 0.15], [2.95, 0.15], [2.95, 3.85], [0.15, 3.85]], "prov": { "…": "…" } }],
        "dividers": [], "columns": [], "fixtures": []
      }]
    }
  },
  "design": { "activeIdeaId": null, "ideas": [] }
}
```

Three full projects are in `src/samples/` (`SAMPLES` in `samples/index.ts` loads them).

## Rules of the shape

- **Ids** are opaque strings, made once (`newId('wall')`) and stored. Never parse one, never build one from an index or a name. A draft copied into the model keeps its ids.
- **Walls** are centre lines with a thickness, one wall per straight run. A wall is not split at doors and windows. Walls may meet at their centre lines or stop at each other's faces; both are valid.
- **Openings** are always on a wall: `wallId` + `offset` (centre, metres from the wall's `a`) + `width`, with `sill` and `head` above the level's floor. `pointOnWall(wall, offset)` gives the plan point. A roof window is a `Skylight`. A boundary between rooms where no wall stands is a `Divider`, which draws nothing.
- **Rooms** have a display `name` and a `type` from a fixed list (`ROOM_TYPES`). Code looks at `type`, never at the Swedish name. `guessRoomType('Sov 2')` gives `'bedroom'`. A room without `polygon` is a zone of an open plan that only has a label.
- **Provenance** is on every element: `prov.source` (document + page, ai, user, default, external map data), `prov.status` (`verified`, `ai_draft`, `assumed`, `user`) and `prov.confidence` 0 to 1. One field can differ from its element through `prov.fields.<name>`: a wall read from the drawing whose thickness was guessed has `prov.fields.thickness` pointing at a default.
- **Defaults** are all in `defaults.ts`, each with the Swedish sentence the customer sees (`explainDefault`, `explainProvenance`). When a builder fills a value from a default it marks the field as assumed.
- **Roofs** are `roofBodies`: gable, hip, shed, flat or mansard, with pitch, ridge direction and eave height. An empty list means no roof. Sloped ceilings are not stored: `ceilingHeightAt(house, level, point)` derives them.
- **Dormers** are small roof bodies with `role: 'main'`: a gable (or shed) body whose outline starts on the main roof's facade line and reaches in past the point where its ridge meets the main slope (`dormerDepth`). The 3D view trims the bodies against each other, cuts the main eave where a dormer stands on the facade and gives the dormer its cheeks. The dormer's front is the level's own outer wall; no wall is modelled for its sides. `role: 'dormer'` is the older form, drawn only by the first roof renderer (one shed dormer on the south slope).
- **Levels** are 1 to 4, sorted by `elevation`, each with a flat `ceilingHeight`. `kind: 'basement'` puts a level in the ground: the lowest level that is not a basement is the entry floor (front door, plinth, where a walk starts), and the ground is opened over every basement's outline. Every level whose walls reach above the roof's eave is cut by the roof, not only the top one: an upper floor inside a steep roof keeps its flat ceiling where the attic over it is, and slopes outside that. Give such an attic an `outline` (the strip between the slopes).
- **A lining under the roof** (`Level.roofLining`): knee walls and insulated slopes built in front of the roof, so the room's sloping ceiling lies well under the roof itself. The level names a roof body and how far under its outer surface the lining lies; knee walls without a `height` stand up to it, a dormer cuts a niche into it with its own ceiling, and over a stair's hole it is left out. `ceilingAt`, the cut of inner walls and the walker's low strips all read it through `floorRoof` (engine/building.ts).
- **Stairs** with `geometry.kind: 'explicit'` are drawn: steps in order from the bottom, each sharing an edge with the next, `top` above the floor the stair starts on, the last step one riser below the floor it reaches; a corner of `well` is an end of the first nosing. `form: 'spiral'` draws wedge steps round a round pole with a balustrade on the rim; its upper steps are walked under. Walking forward on any stair follows it (`stairGuide`). `core/geometry/stairs.ts` makes the polygons for a straight flight, a U stair with winders and a spiral.
- **Outdoors**: `exterior.steps` are straight flights from the ground up to a porch, a terrace or a door (the flight runs down to the right of `top[0]` to `top[1]`). A chimney may have a `color` and `surface: 'brick'`. A building on the site keeps its own `color` and `roofColor`, and may have a garage `door`.

## Two frames

Metres, right-handed, z up, in both. three.js position is `(x, z, -y)`.

- **House frame**: +x to the right on the plan sheet, +y up the sheet. The origin is the min corner of the entry level's bounding box when the house was first read, and it never moves afterwards. z = 0 is the ground at the facade (`frame.zero: 'ground_at_facade'`) or, for an apartment, the entry floor. Level `elevation` is the finished floor in z. Sill, head, fixture elevation, wall height and room ceiling meshes are above their level's floor.
- **Site frame**: the plot and its surroundings. Compass north is `site.frame.northDeg` clockwise from +y.
- **`site.placement`** joins them: rotate a house point counter-clockwise by `rotationDeg` about the house origin, then add `position`. `houseToSite` and `siteToHouse` do it. Moving the house on the plot changes this one object and nothing else.
- A project may have **no site**: `model.site` is `null` for an apartment or when no address was given. North then comes from `house.frame.northDeg` (`houseNorthDeg(model)` picks the right one).
- Furniture and everything else indoors is in the house frame. Garden items are in the site frame.

## What the folder gives you

| File | Use |
|---|---|
| `types.ts` | The shapes. `SCHEMA_VERSION`. |
| `build.ts` | `emptyProject`, `ensureModel`, `acceptAnalysis`, `bumpModel`, `addLevel`, `addWall`, `addOpening`, `addRoom`, `addDivider`, `addFixture`, `addDocument`, `addIdea`, `roomPolygonArea`, `totalFloorArea`, `roomAt`, `wallAt`, `recomputeRooms`, `applyWallJoins`. The `add*` functions change the object they are given; clone first when it is React state. |
| `topology.ts` | `deriveRooms` (rooms as the closed loops of the walls), `matchRooms`, `normalizeWallJoins` (snap ends, merge collinear pieces, split at junctions), `overlappingWalls`. |
| `validate.ts` | `validateProject`, `validateHouse`, `validateLevel`, `checkHouseShape`. Findings have a code, a severity, the element ids, a place and a Swedish message. Errors block 3D; warnings and infos are for the 2D check. |
| `roof.ts` | `roofPlanes`, `roofSurfaceZ`, `ridgeHeight`, `roofCeilingZ`, `ceilingHeightAt`. |
| `migrate.ts` | `migrateProject` on every load, before `validateProject`. |
| `documents.ts` | `documentKindOf`, `DOCUMENT_KIND_SV`, `allViews`, `viewsOfLevel`, `scaleFromTwoPoints`, `confirmScale`, `allPlanScalesConfirmed`. |
| `defaults.ts`, `ids.ts`, `units.ts`, `geometry.ts`, `roomTypes.ts` | Defaults with explanations, id factories, Swedish number parsing and formatting, 2D helpers, the room type table. |

Loading a stored project:

```ts
const project = migrateProject(JSON.parse(text))   // throws SchemaVersionError for a newer or broken file
const result = validateProject(project)            // never throws
if (!result.ok) showErrors(result.errors)          // each has a Swedish message
```

After the walls of a level change (pipeline or 2D editor):

```ts
applyWallJoins(level)      // tidy the joins; openings follow their walls
recomputeRooms(level)      // rooms keep id, name and type and get their new outline
validateLevel(level)       // what to show in the 2D check
```

## How to add a field

1. **A new optional field** (the usual case): add it to the interface in `types.ts` with a comment that says the unit and what it is measured from. No version bump. Readers must cope with it being absent, and writers must keep fields they do not know.
2. If the value can be guessed, add the default to `defaults.ts` with its Swedish sentence, and let the builder in `build.ts` fill it and mark `prov.fields.<name>`.
3. If the field can be wrong in a way worth telling the customer, add a rule to `validate.ts` (a new `FindingCode`, a Swedish message) and a test in `tests/unit/model/validate.test.ts`. If its type matters for reading files, add it to the shape description at the top of `validate.ts`.
4. Regenerate the samples that should carry it (`tools/build-samples.ts`, `tools/convert-referenshus.ts`) and run `npx vitest run tests/unit/model`.
5. **A rename, a removal or a change of meaning** (unit, frame, what zero is): raise `SCHEMA_VERSION`, write `migrations[oldVersion]` in `migrate.ts` as a pure function from the old shape to the new, and add a test with an old file and the expected result. Stored analysis runs are migrated when read, never rewritten.
