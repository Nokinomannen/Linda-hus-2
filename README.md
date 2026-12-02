# Huset

Ett kalkstenshus i ett och ett halvt plan med frontespis, och dess flygel, som 3D-modell att ga runt
i och moblera. Motorn ar samma som i systerprojektet; bara husdatan ar ny.

- `app/` ar appen: Vite, React, TypeScript och React Three Fiber. Den visar huset
  (`app/src/samples/huset/`) och flygeln (`app/src/samples/flygeln/`, `?hus=flygeln`). Knappen
  "Ga over till flygeln" byter mellan dem.
  - `app/src/core/` ar den rena karnan: datamodell, geometri, tomt. Ingen React, ingen three.js.
  - `app/src/engine/` ritar huset. `app/src/features/studio/` ar det anvandaren ser och trycker pa.
  - `app/src/app/env.ts` ar den enda fil som laser `import.meta.env`.
- `tools/build-hus.ts` ritar huset och flygeln fran annonsens planritningar (skala uppskattad,
  ca 55 px/m, inga mattsatta ritningar). Kors med `cd app && npx tsx ../tools/build-hus.ts`.
- `tools/` gor ocksa exempelhusen (`build-samples.ts`) och det pahittade testhuset i fyra plan
  (`build-fyraplan.ts`, `app/src/samples/fyraplan/`): kallare, tva vaningar under ett brant tak med
  kupor, vind och tre trappor. Det oppnas med `?hus=fyraplan` och ar aldrig huset appen visar.

Kors i `app/`:

    npm ci
    npm run check            typkontroll och enhetstester
    npm run build            bygger till dist/
    npm run build:artifact   bygger sidan som publiceras, till dist-artifact/
    npm run test:e2e         bildjamforelser i Playwright (bygger dist-e2e/ forst)

Det som mobleras sparas i artefaktens databas, annars i webblasarens egen lagring.

`scripts/artefakt.mjs` hor till den gamla appen (en skriptfil, en stilfil) och maste goras om for
det nya bygget, som har flera filer, innan sidan kan publiceras.
