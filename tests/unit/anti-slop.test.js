import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");
const APP_FILES = [
  "index.html",
  "styles.css",
  "app.js",
  "server.mjs",
  "package.json",
  "manifest.webmanifest",
  "sw.js",
  "README.md",
  "src/domain/signal-run.js",
  "src/domain/progression.js",
  "src/data/game-repository.js",
  "src/features/signal-run/signal-run-controller.js",
  "src/features/signal-run/fire-shader.js",
  "src/services/audio-service.js",
  "src/services/haptics-service.js",
  "src/services/reminder-service.js",
];

const BANNED = [
  { label: "radial gradient", pattern: /radial-gradient/i },
  { label: "color-mix", pattern: /color-mix/i },
  { label: "Inter font", pattern: /\bInter\b/i },
  { label: "Lucide", pattern: /Lucide/i },
  { label: "emoji", pattern: /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u },
  { label: "stock praise", pattern: /Amazing|Nice run|Great job|Off by default/i },
  { label: "timer copy", pattern: /45[- ]second|Play 45|NextMove|Time left|countdown/i },
  { label: "Atkinson", pattern: /Atkinson/i },
  { label: "round timer constant", pattern: /SIGNAL_RUN_ROUND_MS|remainingRoundMs|signal-run-countdown|signal-run-time\b/i },
  { label: "old brand", pattern: /Pulse Grid|pulse-grid/i },
];

test("app files contain no slop tokens or timer remnants", () => {
  for (const relativePath of APP_FILES) {
    const filePath = path.join(ROOT, relativePath);
    assert.equal(existsSync(filePath), true, `${relativePath} is missing`);
    const source = readFileSync(filePath, "utf8");
    for (const rule of BANNED) {
      assert.equal(rule.pattern.test(source), false, `${relativePath} contains ${rule.label}`);
    }
  }
});

test("visuals stay flat and use exactly three type tiers", () => {
  const css = readFileSync(path.join(ROOT, "styles.css"), "utf8");
  assert.equal(/linear-gradient\(|radial-gradient\(/i.test(css), false);
  for (const token of ["--font-big", "--font-medium", "--font-small"]) {
    assert.ok(css.includes(`${token}:`), `${token} is missing`);
  }
  assert.equal(css.includes("text-shadow"), false);
  assert.ok(css.includes('font-family: "Instrument Sans"'));
  assert.ok(css.includes("@media (prefers-reduced-motion: reduce)"));
});

test("visible brand is Tap Dance", () => {
  const html = readFileSync(path.join(ROOT, "index.html"), "utf8");
  assert.ok(html.includes("<title>Tap Dance</title>"));
  assert.ok(html.includes('href="assets/tap-dance.svg"'));
  assert.equal(html.includes("Pulse Grid"), false);
});

test("CSP allows local font and blob downloads without inline code", () => {
  const html = readFileSync(path.join(ROOT, "index.html"), "utf8");
  assert.ok(html.includes("default-src 'self' blob:"));
  assert.ok(html.includes("font-src 'self'"));
  assert.equal(html.includes("unsafe-inline"), false);
  assert.equal(html.includes("unsafe-eval"), false);
});

test("font and license are vendored locally", () => {
  assert.equal(existsSync(path.join(ROOT, "assets/fonts/InstrumentSans[wdth,wght].woff2")), true);
  assert.equal(existsSync(path.join(ROOT, "assets/fonts/OFL.txt")), true);
});
