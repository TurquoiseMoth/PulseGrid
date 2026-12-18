import test from "node:test";
import assert from "node:assert/strict";
import {
  SIGNAL_RUN_BASE_POINTS,
  SIGNAL_RUN_CHAIN_MS,
  SIGNAL_RUN_FEVER_MS,
  SIGNAL_RUN_HEAT_MAX,
  SIGNAL_RUN_TILE_COUNT,
  advanceRound,
  bankRound,
  comboGlyphStage,
  comboMultiplier,
  createPausedRound,
  createRoundState,
  expireTarget,
  isRoundActive,
  isValidPausedRound,
  normalizePausedRound,
  PAUSED_ROUND_FIELDS,
  pickTargetIndex,
  pointsForCombo,
  resolveTap,
  resumePausedRound,
  runSummary,
  targetDurationMs,
  waveForHits,
  waveKind,
} from "../../src/domain/signal-run.js";
import {
  applyRunToProgress,
  calculateCredits,
  createDailySeed,
  createEmptyProfile,
  createEmptyStats,
  createGhostPace,
  equipUnlock,
  ghostProgress,
  goalForStreak,
  normalizeProfile,
  normalizeStats,
  purchaseUnlock,
  recordRunResult,
} from "../../src/domain/progression.js";
import { buildIcs, dailyIcsDate } from "../../src/services/reminder-service.js";
import { HAPTIC_PATTERNS } from "../../src/services/haptics-service.js";

const NOW = 1_800_000_000_000;

function fixedRandom(value = 0.5) {
  return () => value;
}

function hitAt(round, now, random = fixedRandom()) {
  const result = resolveTap(round, round.targetIndex, now, random);
  assert.equal(result.outcome, "hit");
  return result;
}

function playHits(round, count, startNow, random = fixedRandom(), reactionMs = 0) {
  let current = round;
  let now = startNow;
  for (let index = 0; index < count; index += 1) {
    const tapTime = now + reactionMs;
    const first = resolveTap(current, current.targetIndex, tapTime, random);
    assert.equal(first.outcome, "hit");
    current = first.round;
    if (current.chainStage === 1) {
      const second = resolveTap(current, current.targetIndex, tapTime + 50, random);
      assert.equal(second.outcome, "chain");
      current = second.round;
    }
    now = tapTime + 100;
  }
  return { round: current, now };
}

test("difficulty shortens windows to the touch floor then the redline floor", () => {
  assert.equal(targetDurationMs(0), 1200);
  assert.equal(targetDurationMs(10), 1000);
  assert.equal(targetDurationMs(30), 850);
  assert.equal(targetDurationMs(100), 600);
  assert.equal(targetDurationMs("x"), 1200);
  assert.equal(waveForHits(0), 1);
  assert.equal(waveForHits(10), 2);
  assert.equal(waveForHits(25), 3);
  assert.equal(waveForHits(40), 4);
  assert.equal(waveForHits(60), 5);
  assert.equal(waveKind(5), "redline");
});

test("combo multiplier caps at ten and base points reach the score target", () => {
  assert.equal(SIGNAL_RUN_BASE_POINTS, 25);
  assert.equal(comboMultiplier(0), 1);
  assert.equal(comboMultiplier(4), 1);
  assert.equal(comboMultiplier(5), 2);
  assert.equal(comboMultiplier(9), 2);
  assert.equal(comboMultiplier(10), 3);
  assert.equal(comboMultiplier(100), 10);
  assert.equal(pointsForCombo(0), 25);
  assert.equal(pointsForCombo(5), 50);
  assert.equal(pointsForCombo(100), 250);
  assert.deepEqual([0, 5, 6, 10, 35, 200].map(comboGlyphStage), [0, 1, 1, 2, 7, 7].map((value) => Math.min(6, value)));
});

test("targets never repeat and pick deterministically", () => {
  assert.equal(pickTargetIndex(-1, fixedRandom(0)), 0);
  assert.equal(pickTargetIndex(-1, fixedRandom(0.999999)), 8);
  assert.equal(pickTargetIndex(0, fixedRandom(0)), 1);
  assert.equal(pickTargetIndex(8, fixedRandom(0.999999)), 7);
  for (let previous = 0; previous < SIGNAL_RUN_TILE_COUNT; previous += 1) {
    for (const value of [0, 0.125, 0.5, 0.875, 0.999]) {
      const picked = pickTargetIndex(previous, fixedRandom(value), [previous]);
      assert.notEqual(picked, previous);
      assert.ok(picked >= 0 && picked < SIGNAL_RUN_TILE_COUNT);
    }
  }
});

test("a run starts live with one target and no round deadline", () => {
  const round = createRoundState({ now: NOW, random: fixedRandom() });
  assert.equal(round.targetIndex, 4);
  assert.equal(round.wave, 1);
  assert.equal(round.score, 0);
  assert.equal(round.targetEndsAt, NOW + 1200);
  assert.equal(round.chargedIndex, null);
  assert.equal(round.trapIndex, null);
  assert.equal("endsAt" in round, false);
  assert.equal(isRoundActive(round), true);
});

test("grades award distinct points and heat", () => {
  const perfect = hitAt(createRoundState({ now: NOW, random: fixedRandom() }), NOW + 100);
  assert.equal(perfect.points, 38);
  assert.equal(perfect.grade, "perfect");
  assert.equal(perfect.round.heat, 10);

  const good = hitAt(createRoundState({ now: NOW, random: fixedRandom() }), NOW + 500);
  assert.equal(good.points, 25);
  assert.equal(good.grade, "good");
  assert.equal(good.round.heat, 6);

  const late = hitAt(createRoundState({ now: NOW, random: fixedRandom() }), NOW + 700);
  assert.equal(late.points, 19);
  assert.equal(late.grade, "late");
  assert.equal(late.round.heat, 3);
});

test("charged tiles pay triple and missed charged tiles cost no strike", () => {
  const { round: chargedRound, now } = playHits(
    createRoundState({ now: NOW, random: fixedRandom() }),
    10,
    NOW,
    fixedRandom(),
    700,
  );
  assert.equal(chargedRound.hits, 10);
  assert.equal(chargedRound.chargedIndex, chargedRound.targetIndex);
  assert.equal(chargedRound.feverRemainingMs, 0);
  const charged = resolveTap(chargedRound, chargedRound.targetIndex, now, fixedRandom());
  const expectedPoints = Math.round(pointsForCombo(chargedRound.combo + 1) * 1.5 * 3);
  assert.equal(charged.charged, true);
  assert.equal(charged.points, expectedPoints);
  assert.equal(charged.round.chargedHits, 1);

  const missed = expireTarget(chargedRound, chargedRound.targetEndsAt + 1, fixedRandom());
  assert.equal(missed.cause, "charged");
  assert.equal(missed.round.strikes, 0);
  assert.equal(missed.round.combo, 0);
});

test("wrong taps build faults, and three faults become one strike", () => {
  let round = playHits(createRoundState({ now: NOW, random: fixedRandom() }), 3, NOW).round;
  const wrongIndex = (round.targetIndex + 1) % SIGNAL_RUN_TILE_COUNT;
  for (let fault = 1; fault <= 3; fault += 1) {
    const wrong = resolveTap(round, wrongIndex, NOW + 1000 + fault, fixedRandom());
    round = wrong.round;
    assert.equal(wrong.outcome, fault < 3 ? "fault" : "strike");
    assert.equal(round.faults, fault < 3 ? fault : 0);
    assert.equal(round.strikes, fault < 3 ? 0 : 1);
    assert.equal(round.combo, 0);
  }
});

test("misses and trap taps take strikes and end the run at three", () => {
  let round = createRoundState({ now: NOW, random: fixedRandom() });
  for (let index = 0; index < 3; index += 1) {
    const expired = expireTarget(round, round.targetEndsAt + 1, fixedRandom());
    round = expired.round;
    assert.equal(expired.outcome, "strike");
    assert.equal(round.strikes, index + 1);
  }
  assert.equal(round.ended, true);
  assert.equal(round.endReason, "strikes");
  assert.equal(isRoundActive(round), false);

  const { round: trappedRound, now } = playHits(
    createRoundState({ now: NOW, random: fixedRandom() }),
    25,
    NOW,
  );
  assert.equal(trappedRound.wave, 3);
  assert.notEqual(trappedRound.trapIndex, null);
  const trap = resolveTap(trappedRound, trappedRound.trapIndex, now, fixedRandom());
  assert.equal(trap.outcome, "strike");
  assert.equal(trap.cause, "trap");
  assert.equal(trap.round.strikes, 1);
});

test("chain taps score a bonus without taking a strike on the second miss", () => {
  const { round: rawChainRound, now } = playHits(
    createRoundState({ now: NOW, random: fixedRandom() }),
    40,
    NOW,
  );
  const chainRound = { ...rawChainRound, feverRemainingMs: 0, feverEndsAt: 0 };
  assert.equal(chainRound.wave, 4);
  assert.equal(chainRound.chainStage, 0);
  assert.equal(chainRound.trapIndex, null);

  const first = resolveTap(chainRound, chainRound.targetIndex, now, fixedRandom());
  assert.equal(first.outcome, "hit");
  assert.equal(first.round.chainStage, 1);
  assert.equal(first.round.chainRemainingMs, SIGNAL_RUN_CHAIN_MS);
  assert.equal(first.round.trapIndex, null);

  const second = resolveTap(first.round, first.round.targetIndex, now + 100, fixedRandom());
  assert.equal(second.outcome, "chain");
  assert.ok(second.points > 0);
  assert.equal(second.round.chainStage, 0);
  assert.equal(second.round.strikes, 0);

  const missedSecond = expireTarget(first.round, first.round.targetEndsAt + 1, fixedRandom());
  assert.equal(missedSecond.outcome, "fault");
  assert.equal(missedSecond.round.strikes, 0);
});

test("fever doubles points, extends windows, and gives no heat", () => {
  const base = createRoundState({ now: NOW, random: fixedRandom() });
  const hot = { ...base, heat: SIGNAL_RUN_HEAT_MAX - 5 };
  const triggered = hitAt(hot, NOW + 100);
  assert.equal(triggered.feverStarted, true);
  assert.equal(triggered.round.feverRemainingMs, SIGNAL_RUN_FEVER_MS);
  assert.equal(triggered.round.heat, 0);
  assert.equal(triggered.round.feverTriggers, 1);

  const during = hitAt(triggered.round, NOW + 200);
  assert.equal(during.points, 75);
  assert.equal(during.round.heat, 0);

  const ended = advanceRound(
    { ...during.round, feverRemainingMs: 100, feverEndsAt: NOW + 300, targetEndsAt: NOW + 2000 },
    NOW + 400,
    fixedRandom(),
  );
  assert.equal(ended.round.feverRemainingMs, 0);
  assert.equal(ended.outcome, "ignored");
});

test("banking ends the run and halves unbanked credits on death", () => {
  const base = createRoundState({ now: NOW, random: fixedRandom() });
  const scored = hitAt(base, NOW + 100).round;
  const banked = bankRound(scored, NOW + 200);
  assert.equal(banked.round.ended, true);
  assert.equal(banked.round.endReason, "bank");
  assert.equal(runSummary(banked.round).banked, true);

  const summary = { ...runSummary(banked.round), banked: false };
  const bankedProgress = applyRunToProgress(
    { stats: createEmptyStats(), profile: createEmptyProfile() },
    { ...summary, banked: true },
    NOW,
  );
  const deadProgress = applyRunToProgress(
    { stats: createEmptyStats(), profile: createEmptyProfile() },
    summary,
    NOW,
  );
  assert.equal(bankedProgress.credits, calculateCredits(summary));
  assert.equal(deadProgress.credits, Math.floor(bankedProgress.credits / 2));
});

test("paused snapshots use the exact v3 field set and restore live state", () => {
  const round = hitAt(createRoundState({ now: NOW, random: fixedRandom() }), NOW + 100).round;
  const paused = createPausedRound(round, NOW + 150);
  assert.ok(paused);
  assert.deepEqual(Object.keys(paused).sort(), [...PAUSED_ROUND_FIELDS].sort());
  assert.equal(isValidPausedRound(paused), true);
  assert.equal(isValidPausedRound({ ...paused, version: 2 }), false);
  assert.equal(isValidPausedRound({ ...paused, extra: true }), false);
  assert.equal(isValidPausedRound({ ...paused, score: -1 }), false);
  assert.equal(isValidPausedRound({ ...paused, targetIndex: 9 }), false);
  assert.equal(isValidPausedRound({ ...paused, chainStage: 1, chainRemainingMs: 0 }), false);
  assert.equal(normalizePausedRound({ bogus: true }), null);

  const resumedAt = NOW + 60_000;
  const resumed = resumePausedRound(paused, resumedAt);
  assert.ok(resumed);
  assert.equal(resumed.score, round.score);
  assert.equal(resumed.combo, round.combo);
  assert.equal(resumed.targetEndsAt, resumedAt + paused.remainingTargetMs);
});

test("stats migrate old fields and record one result per call", () => {
  assert.deepEqual(normalizeStats(null), createEmptyStats());
  const migrated = normalizeStats({ bestScore: 480, roundsPlayed: 3, mistakes: 9 });
  assert.equal(migrated.runsPlayed, 3);
  assert.equal(migrated.bestScore, 480);

  const first = recordRunResult(createEmptyStats(), { score: 300, deepestWave: 3, bestCombo: 8, accuracy: 0.6 }, NOW);
  assert.equal(first.isRecord, true);
  assert.equal(first.stats.bestScore, 300);
  assert.equal(first.stats.runsPlayed, 1);
  const second = recordRunResult(first.stats, { score: 100, deepestWave: 2, bestCombo: 4, accuracy: 0.3 }, NOW + 1);
  assert.equal(second.isRecord, false);
  assert.equal(second.stats.bestScore, 300);
  assert.equal(second.stats.runsPlayed, 2);
});

test("daily seed, ghost pace, and streak freezes are deterministic", () => {
  const first = createDailySeed(Date.UTC(2026, 0, 1));
  const again = createDailySeed(Date.UTC(2026, 0, 1));
  const next = createDailySeed(Date.UTC(2026, 0, 2));
  assert.equal(first.key, again.key);
  assert.notEqual(first.key, next.key);
  const pace = createGhostPace(first.seed);
  assert.equal(pace.length, 120);
  assert.ok(ghostProgress(pace, 60_000) > 0);

  const profile = {
    ...createEmptyProfile(),
    streak: 5,
    streakFreezes: 1,
    lastPlayedDate: "2025-12-30",
  };
  const progress = applyRunToProgress(
    { stats: createEmptyStats(), profile },
    { score: 100, deepestWave: 2, bestCombo: 4, accuracy: 0.5, banked: true },
    Date.UTC(2026, 0, 1),
  );
  assert.equal(progress.streak, 5);
  assert.equal(progress.profile.streakFreezes, 0);
  assert.equal(progress.profile.credits > 0, true);
  assert.equal(goalForStreak(2), "Two in a row.");
});

test("unlocks can be bought and equipped into two slots", () => {
  const bought = purchaseUnlock({ ...createEmptyProfile(), credits: 250 }, "halo");
  assert.equal(bought.ok, true);
  assert.equal(bought.profile.credits, 0);
  assert.ok(bought.profile.unlocks.includes("halo"));
  assert.ok(bought.profile.equipped.includes("halo"));
  const equipped = equipUnlock(bought.profile, "halo", 1);
  assert.equal(equipped.ok, true);
  assert.equal(equipped.profile.equipped[1], "halo");
  assert.equal(normalizeProfile({ soundEnabled: false }).soundEnabled, false);
});

test("reminder file and haptics patterns use terse local content", () => {
  const ics = buildIcs({ seedKey: "7F2A", now: Date.UTC(2026, 0, 1) });
  assert.equal(dailyIcsDate(Date.UTC(2026, 0, 1)), "20260102");
  assert.ok(ics.includes("Grid 7F2A"));
  assert.ok(ics.includes("RRULE:FREQ=DAILY"));
  assert.deepEqual(HAPTIC_PATTERNS.hit, 12);
  assert.deepEqual(HAPTIC_PATTERNS.fever, [30, 40, 30, 40, 90]);
});
