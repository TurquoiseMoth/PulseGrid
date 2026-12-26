import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createReadStream, existsSync, readdirSync, statSync } from "node:fs";
import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = path.resolve(import.meta.dirname, "..");
const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mp3": "audio/mpeg",
  ".mjs": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
};

async function loadPlaywright() {
  try {
    return await import("playwright");
  } catch {
    const cacheRoots = [
      path.join(homedir(), "AppData", "Local", "npm-cache", "_npx"),
      path.join(homedir(), ".npm", "_npx"),
    ];
    for (const cacheRoot of cacheRoots) {
      if (!existsSync(cacheRoot)) continue;
      const candidates = readdirSync(cacheRoot)
        .map((entry) =>
          path.join(cacheRoot, entry, "node_modules", "playwright", "index.mjs"),
        )
        .filter((candidate) => existsSync(candidate))
        .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
      if (candidates.length) return await import(pathToFileURL(candidates[0]).href);
    }
    throw new Error("Playwright was not found. Make it available to run the browser test.");
  }
}

function startStaticServer() {
  const server = createServer(async (request, response) => {
    try {
      let pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
      if (pathname === "/") pathname = "/index.html";
      const filePath = path.resolve(ROOT, `.${pathname}`);
      if (!filePath.startsWith(`${ROOT}${path.sep}`)) {
        response.writeHead(403).end("Forbidden");
        return;
      }
      const fileInfo = await stat(filePath).catch(() => null);
      if (!fileInfo?.isFile()) {
        response.writeHead(404).end("Not found");
        return;
      }
      response.setHeader(
        "Content-Type",
        MIME_TYPES[path.extname(filePath).toLowerCase()] || "application/octet-stream",
      );
      response.setHeader("Content-Length", fileInfo.size);
      response.writeHead(200);
      createReadStream(filePath).pipe(response);
    } catch {
      response.writeHead(500).end("Server error");
    }
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({ server, origin: `http://127.0.0.1:${port}` });
    });
  });
}

const { chromium } = await loadPlaywright();
const { server, origin } = await startStaticServer();
let browser;
try {
  try {
    browser = await chromium.launch({ headless: true, channel: "chrome" });
  } catch {
    browser = await chromium.launch({ headless: true });
  }

  const context = await browser.newContext();
  const page = await context.newPage();
  const issues = [];
  page.on("pageerror", (error) => issues.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") issues.push(message.text());
  });
  await page.addInitScript(() => {
    const realNow = Date.now.bind(Date);
    const realPerfNow = performance.now.bind(performance);
    window.__pulseGridTestNow = null;
    window.__pulseGridAudioCalls = [];
    HTMLMediaElement.prototype.play = function () {
      window.__pulseGridAudioCalls.push({
        method: "play",
        path: new URL(this.src).pathname,
      });
      return Promise.resolve();
    };
    const nativePause = HTMLMediaElement.prototype.pause;
    HTMLMediaElement.prototype.pause = function () {
      window.__pulseGridAudioCalls.push({
        method: "pause",
        path: new URL(this.src).pathname,
      });
      nativePause.call(this);
    };
    Date.now = () => window.__pulseGridTestNow ?? realNow();
    performance.now = () => window.__pulseGridTestNow ?? realPerfNow();
  });

  await page.goto(origin, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#signal-run-ready:not([hidden])");
  assert.equal(await page.title(), "Pulse Grid");
  assert.equal(await page.locator("#signal-run-grid .signal-tile").count(), 9);
  assert.equal(await page.locator("#signal-run-sound").isChecked(), true);
  assert.doesNotMatch(await page.locator("body").innerText(), /45-second|NextMove|Nice run|Tap Dance/i);
  assert.equal(await page.locator("#signal-run-countdown").count(), 0);
  assert.equal(await page.locator("#signal-run-time").count(), 0);
  assert.equal(await page.locator("#signal-run-heat-fire").count(), 1);
  assert.equal(await page.locator("#signal-run-mode-daily").count(), 1);
  assert.equal(await page.locator("#signal-run-practice").count(), 1);
  assert.equal(await page.locator("#signal-run-help").count(), 1);
  assert.equal(await page.locator("#signal-run-help-panel").isVisible(), false);
  assert.equal(await page.locator("#signal-run-mode-endless").getAttribute("aria-pressed"), "true");
  assert.equal(await page.locator("#signal-run-practice").getAttribute("aria-pressed"), "false");
  assert.equal(await page.locator("#profile-callsign").count(), 1);
  assert.equal(await page.locator("#goal-run-bar").count(), 1);
  await page.click("#signal-run-help");
  assert.equal(await page.locator("#signal-run-help-panel").isVisible(), true);
  await page.click("#signal-run-help");
  assert.equal(await page.locator("#signal-run-help-panel").isVisible(), false);
  await page.click("#signal-run-mode-endless");
  await page.click("#signal-run-play");
  await page.waitForSelector("#signal-run-live:not([hidden])");
  await page.waitForFunction(
    () => window.__pulseGridAudioCalls.some((call) => call.method === "play"),
  );
  assert.deepEqual(
    await page.evaluate(() => window.__pulseGridAudioCalls[0]),
    { method: "play", path: "/Final_Combo_Run.mp3" },
  );
  assert.equal(await page.locator("#signal-run-grid .signal-tile:focus").count(), 1);
  await page.keyboard.press("ArrowRight");
  assert.equal(
    await page.locator("#signal-run-grid .signal-tile:focus").getAttribute("data-tile-index"),
    "1",
  );
  assert.equal(
    await page.locator("#signal-run-grid .signal-tile[tabindex='0']").getAttribute("data-tile-index"),
    "1",
  );
  await page.keyboard.press("ArrowLeft");
  assert.equal(
    await page.locator("#game-main").evaluate((main) => main.classList.contains("is-stage")),
    true,
  );
  assert.equal(await page.locator("#signal-run-strike-pips .life-heart").count(), 3);
  assert.equal(await page.locator("#signal-run-live .hud-icon").count(), 5);
  await page.waitForFunction(
    () => document.querySelector("#signal-run-grid .signal-tile.is-target"),
    null,
    { timeout: 8_000 },
  );
  await page.mouse.move(0, 0);
  await page.waitForFunction(
    () => {
      const target = document.querySelector("#signal-run-grid .signal-tile.is-target");
      return target && getComputedStyle(target).backgroundColor === "rgb(216, 240, 1)";
    },
    null,
    { timeout: 2_000 },
  );
  const arcadeStyles = await page.locator("#signal-run-grid").evaluate((grid) => {
    const target = grid.querySelector(".signal-tile.is-target");
    const idle = grid.querySelector(".signal-tile:not(.is-target)");
    const bounds = grid.getBoundingClientRect();
    const targetBounds = target.getBoundingClientRect();
    const idleBounds = idle.getBoundingClientRect();
    const targetStyle = getComputedStyle(target);
    const gridStyle = getComputedStyle(grid);
    return {
      gridSurface: gridStyle.backgroundColor,
      gridFrame: gridStyle.borderTopColor,
      targetSurface: targetStyle.backgroundColor,
      targetTransform: targetStyle.transform,
      tileSizeDelta: Math.max(
        Math.abs(targetBounds.width - idleBounds.width),
        Math.abs(targetBounds.height - idleBounds.height),
      ),
      centerOffset: Math.abs(bounds.left + bounds.width / 2 - window.innerWidth / 2),
    };
  });
  assert.equal(arcadeStyles.gridSurface, "rgb(240, 247, 255)");
  assert.equal(arcadeStyles.gridFrame, "rgb(216, 240, 1)");
  assert.equal(arcadeStyles.targetSurface, "rgb(216, 240, 1)");
  assert.equal(arcadeStyles.targetTransform, "none");
  assert.ok(arcadeStyles.tileSizeDelta <= 1, "Target tile keeps the same size as idle tiles");
  assert.ok(arcadeStyles.centerOffset <= 1, "Live grid is centered in the viewport");
  await page.locator("#signal-run-grid .signal-tile.is-target").click();
  const hitEffects = await page.waitForFunction(
    () => {
      const grid = document.querySelector("#signal-run-grid");
      const tile = grid.querySelector(".signal-tile.is-hit");
      const value = document.querySelector("#signal-run-score")?.textContent;
      if (!tile || !value || Number(value.replace(/,/g, "")) <= 0) return false;
      return {
        pops: grid.querySelectorAll(".score-pop").length,
        sparks: grid.querySelectorAll(".spark").length,
        transform: getComputedStyle(tile).transform,
      };
    },
    null,
    { timeout: 2_000 },
  );
  const effects = await hitEffects.jsonValue();
  assert.ok(effects.pops > 0);
  assert.ok(effects.sparks >= 6);
  assert.equal(effects.transform, "none");
  const pointerScore = Number(
    (await page.locator("#signal-run-score").innerText()).replace(/,/g, ""),
  );
  await page.waitForFunction(
    () => document.querySelector("#signal-run-grid .signal-tile.is-target"),
    null,
    { timeout: 8_000 },
  );
  await page.locator("#signal-run-grid .signal-tile.is-target").focus();
  await page.keyboard.press("Enter");
  await page.waitForFunction(
    (previousScore) => {
      const value = document.querySelector("#signal-run-score")?.textContent;
      return value && Number(value.replace(/,/g, "")) > previousScore;
    },
    pointerScore,
    { timeout: 2_000 },
  );

  await page.click("#signal-run-pause");
  await page.waitForSelector("#signal-run-paused:not([hidden])");
  await page.waitForFunction(
    () => window.__pulseGridAudioCalls.some((call) => call.method === "pause"),
  );
  assert.equal(await page.locator("#signal-run-resume").evaluate((button) => button === document.activeElement), true);
  const pausedScore = await page.locator("#signal-run-paused-score").innerText();
  assert.equal(
    await page.evaluate(() => Boolean(localStorage.getItem("pulseGrid.pausedRound"))),
    true,
  );

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("#signal-run-paused:not([hidden])");
  assert.equal(await page.locator("#signal-run-paused-score").innerText(), pausedScore);
  assert.equal(await page.locator("#signal-run-resume").evaluate((button) => button === document.activeElement), true);
  await page.click("#signal-run-resume");
  await page.waitForSelector("#signal-run-live:not([hidden])");
  await page.waitForFunction(
    () => window.__pulseGridAudioCalls.some((call) => call.method === "play"),
  );
  assert.equal(await page.locator("#signal-run-grid .signal-tile:focus").count(), 1);

  await page.setViewportSize({ width: 768, height: 1024 });
  const tabletLayout = await page.locator("#signal-run-grid").evaluate((grid) => {
    const bounds = grid.getBoundingClientRect();
    return {
      centerOffset: Math.abs(bounds.left + bounds.width / 2 - window.innerWidth / 2),
      width: bounds.width,
    };
  });
  assert.ok(tabletLayout.centerOffset <= 1, "Tablet grid remains centered");
  assert.ok(tabletLayout.width >= 300, "Tablet grid uses the available space");

  await page.setViewportSize({ width: 390, height: 844 });
  const mobileOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  assert.ok(mobileOverflow <= 1, `Mobile overflows horizontally by ${mobileOverflow}px`);
  const mobileLayout = await page.locator("#signal-run-grid").evaluate((grid) => {
    const bounds = grid.getBoundingClientRect();
    return {
      centerOffset: Math.abs(bounds.left + bounds.width / 2 - window.innerWidth / 2),
      tilesMeetTargetSize: [...grid.querySelectorAll(".signal-tile")].every((tile) => {
        const tileBounds = tile.getBoundingClientRect();
        return tileBounds.width >= 44 && tileBounds.height >= 44;
      }),
    };
  });
  assert.ok(mobileLayout.centerOffset <= 1, "Phone grid remains centered");
  assert.equal(mobileLayout.tilesMeetTargetSize, true);
  await page.setViewportSize({ width: 320, height: 740 });
  const narrowOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  assert.ok(narrowOverflow <= 1, `Narrow phone overflows horizontally by ${narrowOverflow}px`);

  await page.click("#signal-run-bank");
  await page.waitForSelector("#signal-run-result:not([hidden])");
  const bankedScore = await page.locator("#signal-run-final-score").innerText();
  assert.equal(
    await page.locator("#signal-run-result").evaluate((result) => result.classList.contains("is-bank")),
    true,
  );
  assert.equal(await page.locator("#signal-run-result-title").innerText(), "Banked");
  assert.ok(Number(bankedScore.replace(/,/g, "")) > 0);
  assert.match(await page.locator("#signal-run-grade-breakdown").innerText(), /Perfect/);
  assert.match(await page.locator("#signal-run-credit-breakdown").innerText(), /Banked/);
  assert.match(await page.locator("#signal-run-callsign").innerText(), /Anonymous/i);
  assert.match(await page.locator("#signal-run-next-hook").innerText(), /Next:/i);
  await page.click("#game-side-drawer summary");
  await page.fill("#profile-callsign", "NOVA");
  await page.locator("#profile-callsign").dispatchEvent("change");
  await page.waitForFunction(
    () => {
      const raw = JSON.parse(localStorage.getItem("pulseGrid.profile"));
      return (raw?.data ?? raw)?.callsign === "NOVA";
    },
    null,
    { timeout: 2_000 },
  );
  assert.equal(
    await page.evaluate(() => {
      const raw = JSON.parse(localStorage.getItem("pulseGrid.stats"));
      return (raw?.data ?? raw).runsPlayed;
    }),
    1,
  );
  assert.ok(
    await page.evaluate(() => {
      const raw = JSON.parse(localStorage.getItem("pulseGrid.profile"));
      return (raw?.data ?? raw).credits > 0;
    }),
  );

  await page.click("#signal-run-again");
  await page.waitForSelector("#signal-run-live:not([hidden])");
  await page.waitForFunction(
    () => document.querySelector("#signal-run-grid .signal-tile.is-target"),
    null,
    { timeout: 8_000 },
  );
  await page.locator("#signal-run-grid .signal-tile.is-target").click();
  await page.waitForFunction(
    () => Number((document.querySelector("#signal-run-score")?.textContent || "0").replace(/,/g, "")) > 0,
    null,
    { timeout: 2_000 },
  );
  await page.click("#signal-run-pause");
  await page.waitForSelector("#signal-run-paused:not([hidden])");
  const runsBeforeRestart = await page.evaluate(
    () => {
      const raw = JSON.parse(localStorage.getItem("pulseGrid.stats"));
      return (raw?.data ?? raw).runsPlayed;
    },
  );
  await page.click("#signal-run-restart");
  await page.waitForSelector("#signal-run-live:not([hidden])");
  await page.waitForFunction(
    () => document.querySelector("#signal-run-score")?.textContent === "0",
  );
  assert.equal(
    await page.evaluate(() => {
      const raw = JSON.parse(localStorage.getItem("pulseGrid.stats"));
      return (raw?.data ?? raw).runsPlayed;
    }),
    runsBeforeRestart,
    "starting over does not record an abandoned run",
  );
  for (let step = 0; step < 14; step += 1) {
    if (!(await page.locator("#signal-run-result").isHidden())) break;
    await page.evaluate(() => {
      window.__pulseGridTestNow = (window.__pulseGridTestNow ?? Date.now()) + 3000;
    });
    await page.waitForTimeout(120);
  }
  await page.waitForSelector("#signal-run-result:not([hidden])");
  assert.ok(
    await page.evaluate(() => {
      const raw = JSON.parse(localStorage.getItem("pulseGrid.stats"));
      return (raw?.data ?? raw).runsPlayed;
    }),
    "death run was recorded",
  );
  assert.equal(
    await page.evaluate(() => {
      const raw = JSON.parse(localStorage.getItem("pulseGrid.stats"));
      return (raw?.data ?? raw).runsPlayed;
    }),
    2,
  );

  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), null, {
    timeout: 10_000,
  });
  assert.deepEqual(
    await page.evaluate(async () => {
      const cache = await caches.open("pulse-grid-v1");
      return {
        font: Boolean(await cache.match("./assets/fonts/InstrumentSans[wdth,wght].woff2")),
        fireShader: Boolean(await cache.match("./src/features/signal-run/fire-shader.js")),
        music: Boolean(await cache.match("./Final_Combo_Run.mp3")),
      };
    }),
    { font: true, fireShader: true, music: true },
  );

  await context.setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("#signal-run-ready:not([hidden])");
  assert.equal(await page.locator("#game-ready-best").innerText(), bankedScore);
  assert.deepEqual(issues, []);

  await page.evaluate(() => {
    localStorage.setItem(
      "pulseGrid.profile",
      JSON.stringify({
        credits: 0,
        unlocks: ["grid", "halo", "prism", "metronome", "ledger"],
        equipped: ["halo", "prism"],
        streak: 0,
        streakFreezes: 0,
        lastPlayedDate: null,
        onboardingDone: true,
        soundEnabled: false,
        hapticsEnabled: false,
        shakeEnabled: false,
        callsign: "NOVA",
      }),
    );
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("#signal-run-ready:not([hidden])");
  assert.equal(await page.locator("#game-main.is-halo").count(), 1);
  assert.equal(await page.locator("#game-main.is-prism").count(), 1);

  await page.click("#signal-run-practice");
  await page.click("#signal-run-play");
  await page.waitForSelector("#signal-run-live:not([hidden])");
  assert.deepEqual(await page.evaluate(() => window.__pulseGridAudioCalls), []);
  await page.click("#signal-run-pause");
  await page.waitForSelector("#signal-run-paused:not([hidden])");
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("#signal-run-paused:not([hidden])");
  await page.click("#signal-run-resume");
  await page.waitForSelector("#signal-run-live:not([hidden])");
  assert.equal(await page.locator("#signal-run-grid .signal-tile:focus").count(), 1);
  for (let step = 0; step < 4; step += 1) {
    await page.evaluate(() => {
      window.__pulseGridTestNow = (window.__pulseGridTestNow ?? Date.now()) + 3000;
    });
    await page.waitForTimeout(120);
  }
  assert.match(await page.locator("#signal-run-strikes").innerText(), /^0 \/ 3$/);
  await page.click("#signal-run-bank");
  await page.waitForSelector("#signal-run-result:not([hidden])");
  assert.match(await page.locator("#signal-run-result-kicker").innerText(), /practice/i);

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("#signal-run-ready:not([hidden])");
  await page.click("#signal-run-mode-daily");
  assert.equal(await page.locator("#signal-run-mode-daily").getAttribute("aria-pressed"), "true");
  await page.click("#signal-run-play");
  await page.waitForSelector("#signal-run-live:not([hidden])");
  await page.waitForFunction(
    () => document.querySelector("#signal-run-grid .signal-tile.is-target"),
    null,
    { timeout: 8_000 },
  );
  await page.click("#signal-run-grid .signal-tile.is-target");
  await page.waitForFunction(
    () => Number((document.querySelector("#signal-run-score")?.textContent || "0").replace(/,/g, "")) > 0,
    null,
    { timeout: 2_000 },
  );
  await page.click("#signal-run-bank");
  await page.waitForSelector("#signal-run-result:not([hidden])");
  assert.match(await page.locator("#signal-run-result-kicker").innerText(), /daily complete/i);
  assert.match(await page.locator("#signal-run-callsign").innerText(), /NOVA/i);
  await page.keyboard.press("r");
  await page.waitForSelector("#signal-run-live:not([hidden])");
  await page.click("#signal-run-bank");
  await page.waitForSelector("#signal-run-result:not([hidden])");
  assert.deepEqual(issues, []);

  await context.close();
  process.stdout.write("Pulse Grid end-to-end checks passed.\n");
} finally {
  if (browser) await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
