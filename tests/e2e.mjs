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
  ".mjs": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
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
    throw new Error(
      "Playwright was not found. Make it available in the environment to run the browser test.",
    );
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
        MIME_TYPES[path.extname(filePath).toLowerCase()] ||
          "application/octet-stream",
      );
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
    window.__pulseGridTestNow = null;
    Date.now = () => window.__pulseGridTestNow ?? realNow();
  });

  await page.goto(origin, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#signal-run-ready:not([hidden])");
  assert.equal(await page.title(), "Pulse Grid");
  assert.equal(await page.locator("#signal-run-grid .signal-tile").count(), 9);
  assert.equal(await page.locator("#signal-run-sound").isChecked(), false);
  assert.doesNotMatch(await page.locator("body").innerText(), /NextMove/i);

  await page.click("#signal-run-play");
  await page.waitForFunction(
    () => document.querySelector("#signal-run-grid .signal-tile:not(:disabled)"),
    null,
    { timeout: 8_000 },
  );
  await page.locator("#signal-run-grid .signal-tile.is-target").click();
  await page.waitForFunction(
    () => document.querySelector("#signal-run-score")?.textContent === "10",
    null,
    { timeout: 2_000 },
  );
  await page.click("#signal-run-pause");
  await page.waitForSelector("#signal-run-paused:not([hidden])");
  const pausedTime = await page.locator("#signal-run-paused-time").innerText();
  assert.ok(
    await page.evaluate(() =>
      Boolean(window.localStorage.getItem("pulseGrid.pausedRound")),
    ),
  );

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("#signal-run-paused:not([hidden])");
  assert.equal(await page.locator("#signal-run-paused-time").innerText(), pausedTime);
  await page.click("#signal-run-resume");
  await page.waitForSelector("#signal-run-live:not([hidden])");
  await page.waitForFunction(
    () => document.querySelector("#signal-run-grid .signal-tile:not(:disabled)"),
    null,
    { timeout: 2_000 },
  );
  await page.setViewportSize({ width: 390, height: 844 });
  const mobileOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  assert.ok(mobileOverflow <= 1, `Mobile overflows horizontally by ${mobileOverflow}px`);
  assert.equal(
    await page.locator("#signal-run-grid").evaluate((grid) =>
      [...grid.querySelectorAll(".signal-tile")].every((tile) => {
        const bounds = tile.getBoundingClientRect();
        return bounds.width >= 44 && bounds.height >= 44;
      }),
    ),
    true,
  );

  await page.evaluate(() => {
    window.__pulseGridStart = Date.now();
    window.__pulseGridTestNow = window.__pulseGridStart + 46_000;
  });
  await page.waitForSelector("#signal-run-result:not([hidden])", {
    timeout: 2_000,
  });
  assert.equal(await page.locator("#signal-run-final-score").innerText(), "10");
  await page.waitForFunction(
    () => document.querySelector("#signal-run-side-rounds")?.textContent === "1",
    null,
    { timeout: 5_000 },
  );

  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), null, {
    timeout: 10_000,
  });
  await context.setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("#signal-run-ready:not([hidden])");
  assert.equal(await page.locator("#game-ready-best").innerText(), "10");
  assert.equal(await page.locator("#game-ready-last").innerText(), "10");
  assert.deepEqual(issues, []);

  await context.close();
  process.stdout.write("Pulse Grid end-to-end checks passed.\n");
} finally {
  if (browser) await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
