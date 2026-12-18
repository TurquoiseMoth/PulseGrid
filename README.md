# Pulse Grid

Pulse Grid is a standalone, offline-friendly 45-second tapping game. It no longer depends
on NextMove, its navigation, services, database, or styling.

## Run locally

```powershell
npm start
```

Open <http://127.0.0.1:8081/>. Set `$env:PORT` before `npm start` to use another port.

The static server needs Node.js and does not install dependencies. The service worker caches
the app shell for offline use. Best scores, sound preference, and a paused round are saved in
this browser's local storage; the previous NextMove scores are not imported.

## Tests

```powershell
npm test
npm run test:e2e
```

The end-to-end test uses Playwright if it is available in the environment.

## Deployment

Serve this folder over HTTPS and preserve its relative file paths. Open it online once to
install the service worker before testing offline use.
