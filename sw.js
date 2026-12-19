const CACHE_VERSION = "pulse-grid-v4";
const APP_SHELL = [
  "./",
  "./index.html",
  "./styles.css",
  "./Final_Combo_Run.mp3",
  "./app.js",
  "./manifest.webmanifest",
  "./assets/pulse-grid.svg",
  "./assets/fonts/InstrumentSans[wdth,wght].woff2",
  "./src/data/game-repository.js",
  "./src/domain/signal-run.js",
  "./src/domain/progression.js",
  "./src/features/signal-run/signal-run-controller.js",
  "./src/features/signal-run/fire-shader.js",
  "./src/services/audio-service.js",
  "./src/services/haptics-service.js",
  "./src/services/reminder-service.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_VERSION)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const cached = await caches.match("./index.html");
        return cached || Response.error();
      }),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.ok && response.type === "basic") {
          const copy = response.clone();
          void caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    }),
  );
});
