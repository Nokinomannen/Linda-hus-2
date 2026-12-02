# Exempelhuset

A villa on one and a half floors (entréplan and an upper floor under a 45 degree gable roof with a
dormer and an inset balcony), with its plot and surroundings. It is the regression house of the
product: the old engine's geometry snapshot was made from the same source.

`project.json` is generated. Do not edit it by hand:

```sh
cd app && npx tsx ../tools/convert-referenshus.ts            # writes project.json
cd app && npx tsx ../tools/convert-referenshus.ts --check    # exit 1 when the file is stale
```

The converter reads private reference data (`--data <dir>`) that is not in this repository, so
here the file cannot be regenerated: it is kept as it was made. The sample itself holds no names, no address, no cadastral
references, no street name and no free text from the source; the converter refuses to write if it
finds any. The three documents in `documents` are records only (`storageKey` is empty): the
drawings are not part of the sample. `--site plot` keeps only the plot, `--site none` drops the site.

## How the source maps to the three layers

| Source | In the project |
|---|---|
| walls (split at doors in the source) | `model.house.levels[].walls`, one wall per straight run, ids as the old engine made them (`Ew0`, `Ow9`) |
| doors and windows | `levels[].openings`, hosted by `wallId` + `offset`; sill and head from the facade drawing where it shows them, else the old defaults marked as assumed |
| roof windows (3) | `model.house.skylights`, ids `Oo6` to `Oo8` |
| the printed passage where no wall is drawn (`Eo16`) | a `divider` on the entry level, same id |
| the sliding wardrobe doors drawn with no wall in the line (`Oo14`) | a sliding door on a wall `Oo14-vagg` tagged `host_only`, 10 cm thick and as high as the doors |
| rooms and their measured areas | `levels[].rooms` with `type`, `statedAreaM2`, `statedDimensions`; ids from the room list (`rum-4`) |
| fixed fittings (44) | `levels[].fixtures`, ids kept (`gk-bs-1`) |
| drawn loose furniture (20) | `design.ideas[0]` ("Som på ritningen"), `placedBy: 'drawing'` |
| levels, eave, ridge, collar ties, knee walls | `levels[].elevation` and `ceilingHeight`; the main roof body's `eaveHeight`, `pitchDeg`, `ceilingCapZ`; `height` on the knee walls |
| the south slope missing over the balcony | `roofBodies[0].cutouts` |
| dormer | a second roof body, `role: 'dormer'`, `shape: 'shed'` |
| balcony, chimney, gutters, facade lamps, colours | `model.house.exterior` |
| things decided but not drawn (pantry under the stair) | same element types, tagged `not_drawn`, provenance `user` source and `assumed` status |
| the plot, no-build land, neighbours, roads, hedges, trees, ground heights | `model.site` in the site frame |
| the decided move of the house | `model.site.placement.position`, with the drawn position in `asDrawn` |

For the engine adapter: the old `Building` is recovered like this. `floors[i]` is `levels[i]`;
`levels.ff` are the level elevations; `levels.roomHeight` is `ceilingHeight`; `levels.eave`,
`roof.pitch_deg`, `roof.thickness`, `roof.eaveOverhang`, `roof.gableOverhang`, `roof.soffit` and
`levels.collar` are on the main roof body (`eaveHeight`, `pitchDeg`, `thickness`, `overhang`,
`soffitZ`, `ceilingCapZ`); `levels.ridge` is `ridgeHeight(body)`; `levels.kneeHeight` is the knee
walls' `height`; `roof.southCuts` is the body's `cutouts`; an opening's `at` is
`pointOnWall(wall, offset)`; site coordinates are `houseToSite(site.placement, p)`. Walls tagged
`host_only` were openings with `wallId: null` in the old model, as were dividers and skylights.
The wall `skafferi-front` is stored as drawn; the old loader turned it round so that the hinge
came at its `a` end, and the opening's `swing.hinge` is `'b'` instead.

## What has no generic home in the schema

Left out on purpose. None of it is needed to draw the house.

- Free text: every `note` and `ref` of the source (how a value was measured, page-point ranges,
  quotes). It would fit `prov.note`, but it names documents and people, so it stays behind.
- The version audit (`currency`, `previous_value`) and who decided what and when (`decided`).
  They belong to a build-project module, not to the house.
- Six rooms of the room list that have an area but no outline in the plan (passage, stair, landing,
  stairwell, attic, covered entrance).
- The room an item stands in (`room` on fittings): it follows from the pose.
- Roof construction detail that only the old renderer used: edge thickness, barge boards, roof
  length, the material text, the dormer's eave edge and cheek flashing.
- Balcony railing detail (slat spacing, size and count): only `railing.style: 'slats'` is kept.
- The chimney's wall connection.
- Per-opening facade evidence: which facade view it was found in, how far the drawn position was
  from the plan (cross-document QA), the outline shape's name, where in the leaf a glass sits.
- Positions of the seven facade lamps: only their number is known, so they are seven entries
  without `at`.
- Product choices for parts that exist (front door make, colour and lock; gutter metal). Only the
  door's `style` key is kept, on the opening.
- Cadastral references, neighbour labels, road names, map layer names and map symbols.
- Printed distances from the house to the plot boundary: they follow from the placement.
- The stair's total rise and riser height (they follow from the levels and the steps), and the
  pantry's standing area and its ceiling's distance below the stair nosings.

One element was added that the source does not have: the divider `skafferi-mittvang`. The pantry
under the stair is closed towards the lower flight by the stair's centre post, which is not a
wall; the divider says so, so the room is a closed loop.
