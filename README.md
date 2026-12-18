# Pulse Grid

An offline, installable reflex game. Tap the lit tile, build a combo, and bank before three strikes.

## Play

- Hit the lit tile before it disappears.
- Perfect taps are 400ms or faster and pay 1.5×.
- Every five combo steps raise the score multiplier, capped at ×10.
- Lime tiles pay 3×. Black X tiles cost a strike.
- From wave 4, tiles ask for a second tap within 400ms.
- Heat fills with good hits and opens an eight-second Prism window: ×2 points and wider windows.
- Bank at any point in live play. Death pays half the credits a bank would earn.
- The daily grid is derived from the UTC date and can be shared as a four-character key.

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

Unit tests cover rules, scoring, snapshots, progression, and static anti-slop guards. Browser checks cover play, pause and resume, mobile layout, offline caching, and records.

## Data

Records, credits, unlocks, settings, and a paused run are stored in this browser with `localStorage`. Use Export to save a JSON copy and Delete to remove local data. Nothing is sent to a server.

## Design

The visual system is mint, white, lime, blue-gray, and near-black. Instrument Sans is bundled locally under its SIL Open Font License. Motion is short and functional, and reduced-motion preferences disable shake.

## Layout

- `src/domain/signal-run.js` contains pure run rules.
- `src/domain/progression.js` contains credits, unlocks, daily seeds, and streak logic.
- `src/data/game-repository.js` handles local storage and old-data migration.
- `src/features/signal-run/signal-run-controller.js` owns phases and input.
- `src/services/` contains audio, haptics, and reminder helpers.
