# Pulse Grid

An offline reflex game. Tap the lit tile, build a combo, and bank before three strikes.

## Play

- Hit the lit tile before it fades. A short "Get ready" beat precedes each tile.
- Perfect taps land in the first 40% of a tile's window and pay 1.5×; good taps pay 1×; late taps pay 0.75×.
- Windows shorten from 1200ms toward 600ms by hit 60, with small swings so pressure and relief alternate.
- Every five combo steps raise the score multiplier, capped at ×10.
- Lime tiles pay 3×. Trap tiles cost a strike instantly. Wrong taps and misses build faults; three faults cost a strike.
- From wave 4, tiles ask for a second tap on the same tile within 400ms.
- Heat fills with good hits and opens an eight-second window with 2× points and wider windows. A small WebGL gauge animates as it fills.
- Bank at any point in live play. Banking adds a combo bonus; death pays about a third.
- Pause preserves the run. Resume continues it; Start over replaces it without recording or paying out the paused run.
- Endless, Daily, and Practice modes. Daily uses a seeded 30-tile sequence, a visible ghost tile, and a four-character key that reproduces it.
- Add reminder downloads a recurring `.ics` file for the next daily run. Nothing is scheduled in the browser.
- The first run starts in Endless with a gentle 3-tile warm-up. Practice mode is an explicit toggle that clears strikes instead of ending.
- Hits can drop bonus credits at a variable rate. Late taps near the edge read as near misses.
- Hitstop, tile sparks, score pops, shake, and layered cues make each tap physical.
- The combo track loops during live runs, fades out on pause or finish, and ducks under cue sounds. Sound controls music and effects together.
- Upgrades change the game: Halo rings the live tile, Metronome adds a timing cue, Prism restyles the 2× highlight, and Ledger shows projected bank credits.
- Records, credits, and the current best wave stay in this browser. Export saves a JSON copy; Delete removes it.

## Run locally

```sh
npm start
```

Open `http://127.0.0.1:8081/`.

## Check

```sh
npm test
npm run test:e2e
```

Unit tests cover rules, scoring, pause-snapshot migration, progression, and static design guards. Browser checks cover play, pause and resume, keyboard and touch input, centered phone/tablet layouts, computed colors, offline caching, and records.

## Design

The interface uses three type sizes only: Big for the title, screen score, and live score; Medium for headings, body copy, values, and primary buttons; Small for labels, notes, hints, captions, and secondary buttons. Color is functional: lime marks the live target and primary action, red marks traps and lost strikes, and everything else is neutral ink, paper, and line. Surfaces are flat, borders are consistent, and motion is short and tied to game events. Reduced motion disables shake and decorative animation while keeping every state label. Instrument Sans is bundled locally under its SIL Open Font License.

## Layout

- `src/domain/signal-run.js` contains pure run rules.
- `src/domain/progression.js` contains credits, upgrades, daily seeds, and streak logic.
- `src/data/game-repository.js` handles local storage and old-data migration.
- `src/features/signal-run/signal-run-controller.js` owns phases and input.
- `src/features/signal-run/fire-shader.js` renders the heat gauge.
- `src/services/` contains audio, haptics, and reminder helpers.
