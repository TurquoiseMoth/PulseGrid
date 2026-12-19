# Pulse Grid

An offline, installable reflex game. Tap the lit tile, build a combo, and bank before three strikes.

## Play

- Hit the lit tile before it disappears. A short "Get ready" beat precedes each tile.
- Perfect taps land in the first 40% of a tile's window and pay 1.5×; good taps pay 1× and late taps pay 0.75×.
- Windows shorten from 1200ms toward 600ms by hit 60, with small swings so pressure and relief alternate.
- Every five combo steps raise the score multiplier, capped at ×10.
- Lime tiles pay 3×. Black X tiles cost a strike instantly. Wrong taps, misses, charged misses, and chain misses cost a fault; three faults cost a strike.
- From wave 4, tiles ask for a second tap on the same tile within 400ms.
- Heat fills with good hits and opens an eight-second Prism window: ×2 points and wider windows. A procedural WebGL flame animates the heat gauge as it fills.
- Bank at any point in live play. Banking adds a combo bonus; death pays about a third.
- Pause preserves the run. Resume continues it; Start over replaces it without recording or paying out the paused run.
- Endless, Daily sprint, and Practice modes. The Daily sprint uses a seeded 30-tile sequence and a visible ghost tile; the four-character key reproduces it.
- Add calendar reminder downloads a recurring `.ics` file for the next daily grid; import it into a calendar to receive reminders. The app does not schedule browser notifications.
- The first run opens in Practice with short how-to-play notes; Practice clears every strike instead of ending.
- Hits can drop bonus credits at a variable rate. Late taps near the edge read as near misses.
- Hitstop, tile sparks, score pops, shake, and layered cues make each tap physical.
- The supplied combo track loops during live runs, fades out on pause or finish, and ducks under cue sounds. The Sound toggle controls music and effects together.
- Open loops track wave depth, banked days, and the next unlock. Mastery ranks reward a long-term best score.
- A callsign and Copy card give the run a local identity; result screens tease the next rule or rank.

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

Unit tests cover rules, scoring, pause-snapshot migration, progression, and static anti-slop guards. Browser checks cover play, pause and resume, keyboard and touch input, centered phone/tablet layouts, computed arcade colors, offline caching, and records.

## Data

Records, credits, unlocks, settings, and a paused run are stored in this browser with `localStorage`. Use Export to save a JSON copy and Delete to remove local data. Nothing is sent to a server.

## Design

The visual system is a bright arcade stage: pale-blue surfaces, a lime-framed light grid, and dark ink for readable contrast. Lime marks the live target, coral signals danger, violet highlights charged hits and Prism, cyan marks the ghost and heat, and gold celebrates rewards and records. Small inline SVG icons and heart-shaped life markers support text labels so state is never color-only. Instrument Sans is bundled locally under its SIL Open Font License. The active board centers at every viewport size; motion is short and functional, and reduced-motion preferences disable shake and decorative animation while keeping all state labels.

## Layout

- `src/domain/signal-run.js` contains pure run rules.
- `src/domain/progression.js` contains credits, unlocks, daily seeds, and streak logic.
- `src/data/game-repository.js` handles local storage and old-data migration.
- `src/features/signal-run/signal-run-controller.js` owns phases and input.
- `src/features/signal-run/fire-shader.js` renders the procedural lime-to-coral heat flame and cyan-violet Prism surge.
- `src/services/` contains audio, haptics, and reminder helpers.
- Unlocks change the game: Halo rings the live tile, Metronome adds a timing cue, Prism layers the fever highlight, and Ledger shows projected bank credits.
