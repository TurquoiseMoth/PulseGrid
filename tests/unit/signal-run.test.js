import test from "node:test";
import assert from "node:assert/strict";
import {
  SIGNAL_RUN_BASE_POINTS,
  SIGNAL_RUN_CHAIN_MS,
  SIGNAL_RUN_DROP_CHANCE,
  SIGNAL_RUN_DROP_POINTS,
  SIGNAL_RUN_FEVER_MS,
  SIGNAL_RUN_HEAT_MAX,
  SIGNAL_RUN_LEAD_IN_MS,
  SIGNAL_RUN_START_TARGET_MS,
  SIGNAL_RUN_TILE_COUNT,
  advanceRound,
  bankRound,
  comboGlyphStage,
  comboMultiplier,
  createPausedRound,
  createRoundState,
  expireTarget,
  flowSwingMs,
  isRoundActive,
  isUpcomingChainTarget,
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
  DAILY_FIRST_BANK_BONUS,
  UNLOCKS,
  applyRunToProgress,
  calculateCredits,
  createDailySeed,
  createEmptyProfile,
  createEmptyStats,
  createGhostPath,
  createGhostPace,
  createSeededRandom,
  equipUnlock,
  ghostProgress,
  goalForStreak,
  masteryRank,
  nextMasteryHint,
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

function startRound(now = NOW, random = fixedRandom(), randomState = 0) {
  const created = createRoundState({ now, random, randomState });
  return advanceRound(created, now + SIGNAL_RUN_LEAD_IN_MS, random).round;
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

test("difficulty shortens with small flow swings to the redline floor", () => {
  assert.equal(flowSwingMs(0), 0);
  assert.ok(flowSwingMs(10) > 0);
  assert.ok(flowSwingMs(16) < 0);
  const samples = Array.from({ length: 61 }, (_, hits) => targetDurationMs(hits));
  assert.equal(samples[0], 1200);
  assert.equal(targetDurationMs(64), 600);
  assert.equal(targetDurationMs(100), 600);
  assert.ok(samples.every((value) => value >= 600 && value <= 1200));
  assert.ok(samples.some((value, hits) => hits > 0 && value > samples[hits - 1]));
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

test("a run waits through the lead-in before showing one target", () => {
  const created = createRoundState({ now: NOW, random: fixedRandom() });
  assert.equal(created.targetIndex, -1);
  assert.equal(created.pendingSpawnAt, NOW + SIGNAL_RUN_LEAD_IN_MS);
  assert.equal(created.targetEndsAt, NOW + SIGNAL_RUN_LEAD_IN_MS + 1200);
  const spawned = advanceRound(created, NOW + SIGNAL_RUN_LEAD_IN_MS, fixedRandom()).round;
  assert.equal(spawned.targetIndex, 4);
  assert.equal(spawned.pendingSpawnAt, 0);
  assert.equal(spawned.wave, 1);
  assert.equal(spawned.score, 0);
  assert.equal(spawned.chargedIndex, null);
  assert.equal(spawned.trapIndex, null);
  assert.equal(isRoundActive(spawned), true);
});

test("grades use the current window so perfect stays attainable", () => {
  const perfect = hitAt(startRound(), NOW + SIGNAL_RUN_LEAD_IN_MS + 100);
  assert.equal(perfect.points, 38);
  assert.equal(perfect.grade, "perfect");
  assert.equal(perfect.round.heat, 10);

  const good = hitAt(startRound(), NOW + SIGNAL_RUN_LEAD_IN_MS + 500);
  assert.equal(good.points, 25);
  assert.equal(good.grade, "good");
  assert.equal(good.round.heat, 6);

  const late = hitAt(startRound(), NOW + SIGNAL_RUN_LEAD_IN_MS + 1000);
  assert.equal(late.points, 19);
  assert.equal(late.grade, "late");
  assert.equal(late.round.heat, 3);

  const fast = startRound();
  const shortWindow = { ...fast, targetShownAt: NOW, targetEndsAt: NOW + 600 };
  assert.equal(hitAt(shortWindow, NOW + 200).grade, "perfect");
});

test("late taps near the edge read as near misses and drops pay credits", () => {
  const near = hitAt(startRound(), NOW + SIGNAL_RUN_LEAD_IN_MS + 1150);
  assert.equal(near.nearMiss, true);
  assert.equal(near.bonus, false);

  const dropped = hitAt(startRound(), NOW + SIGNAL_RUN_LEAD_IN_MS + 100, fixedRandom(0));
  assert.equal(dropped.bonus, true);
  assert.equal(dropped.points, 38 + SIGNAL_RUN_DROP_POINTS);
  assert.equal(dropped.round.bonusDrops, 1);
  assert.equal(SIGNAL_RUN_DROP_CHANCE > 0, true);
});

test("charged tiles pay triple and missed charged tiles cost a fault", () => {
  const { round: chargedRound, now } = playHits(
    startRound(),
    10,
    NOW + SIGNAL_RUN_LEAD_IN_MS,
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
  assert.equal(missed.cause, "miss");
  assert.equal(missed.outcome, "fault");
  assert.equal(missed.round.strikes, 0);
  assert.equal(missed.round.combo, 0);
});

test("wrong taps and misses build faults, and three faults become one strike", () => {
  let round = playHits(startRound(), 3, NOW + SIGNAL_RUN_LEAD_IN_MS).round;
  const wrongIndex = (round.targetIndex + 1) % SIGNAL_RUN_TILE_COUNT;
  for (let fault = 1; fault <= 3; fault += 1) {
    const wrong = resolveTap(round, wrongIndex, NOW + 700 + fault, fixedRandom());
    round = wrong.round;
    assert.equal(wrong.outcome, fault < 3 ? "fault" : "strike");
    assert.equal(round.faults, fault < 3 ? fault : 0);
    assert.equal(round.strikes, fault < 3 ? 0 : 1);
    assert.equal(round.combo, 0);
  }

  let missedRound = startRound();
  for (let fault = 1; fault <= 3; fault += 1) {
    const missed = expireTarget(missedRound, missedRound.targetEndsAt + 1, fixedRandom());
    missedRound = missed.round;
    assert.equal(missed.outcome, fault < 3 ? "fault" : "strike");
    assert.equal(missedRound.strikes, fault < 3 ? 0 : 1);
  }
});

test("trap taps take an instant strike and nine faults end the run", () => {
  let round = startRound();
  for (let strike = 1; strike <= 3; strike += 1) {
    for (let fault = 1; fault <= 3; fault += 1) {
      const expired = expireTarget(round, round.targetEndsAt + 1, fixedRandom());
      round = expired.round;
      assert.equal(expired.outcome, fault < 3 ? "fault" : "strike");
    }
    assert.equal(round.strikes, strike);
  }
  assert.equal(round.ended, true);
  assert.equal(round.endReason, "strikes");
  assert.equal(isRoundActive(round), false);

  const { round: trappedRound, now } = playHits(
    startRound(),
    25,
    NOW + SIGNAL_RUN_LEAD_IN_MS,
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
    startRound(),
    40,
    NOW + SIGNAL_RUN_LEAD_IN_MS,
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
  const base = startRound();
  const hot = { ...base, heat: SIGNAL_RUN_HEAT_MAX - 5 };
  const triggered = hitAt(hot, NOW + SIGNAL_RUN_LEAD_IN_MS + 100);
  assert.equal(triggered.feverStarted, true);
  assert.equal(triggered.round.feverRemainingMs, SIGNAL_RUN_FEVER_MS);
  assert.equal(triggered.round.heat, 0);
  assert.equal(triggered.round.feverTriggers, 1);

  const during = hitAt(triggered.round, NOW + SIGNAL_RUN_LEAD_IN_MS + 200);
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

test("banking ends the run and death pays a third of the credits", () => {
  const base = startRound();
  const scored = hitAt(base, NOW + SIGNAL_RUN_LEAD_IN_MS + 100).round;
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
  const potential = calculateCredits({ ...summary, banked: true });
  assert.equal(bankedProgress.credits, potential + DAILY_FIRST_BANK_BONUS);
  assert.equal(deadProgress.credits, Math.floor(potential / 3));
  assert.ok(calculateCredits({ ...summary, score: 1000, banked: true }) > potential);
});

test("drops add credits and mastery steps stay reachable", () => {
  const base = {
    score: 300,
    deepestWave: 3,
    feverTriggers: 1,
    bestCombo: 5,
    banked: true,
  };
  assert.equal(calculateCredits({ ...base, bonusDrops: 2 }) - calculateCredits(base), 8);
  assert.equal(masteryRank(createEmptyStats()), "New player");
  assert.equal(masteryRank({ ...createEmptyStats(), bestScore: 800 }), "Reader");
  assert.match(nextMasteryHint({ ...createEmptyStats(), bestScore: 800 }), /1,500/);
  assert.equal(normalizeProfile({ ...createEmptyProfile(), callsign: "  NOVA  " }).callsign, "NOVA");
});

test("paused snapshots preserve mode, scoring counters, and active elapsed time", () => {
  const { round: chargedRound, now } = playHits(
    startRound(),
    10,
    NOW + SIGNAL_RUN_LEAD_IN_MS,
    fixedRandom(0),
    700,
  );
  const round = resolveTap(chargedRound, chargedRound.targetIndex, now, fixedRandom(0)).round;
  const pausedAt = now + 150;
  const paused = createPausedRound(round, pausedAt, "practice");
  assert.ok(paused);
  assert.deepEqual(Object.keys(paused).sort(), [...PAUSED_ROUND_FIELDS].sort());
  assert.equal(isValidPausedRound(paused), true);
  assert.equal(isValidPausedRound({ ...paused, version: 3 }), false);
  assert.equal(isValidPausedRound({ ...paused, version: 4 }), false);
  assert.equal(isValidPausedRound({ ...paused, version: 5 }), false);
  assert.equal(isValidPausedRound({ ...paused, mode: "unknown" }), false);
  assert.equal(isValidPausedRound({ ...paused, chargedHits: round.hits + 1 }), false);
  assert.equal(isValidPausedRound({ ...paused, extra: true }), false);
  assert.equal(isValidPausedRound({ ...paused, score: -1 }), false);
  assert.equal(isValidPausedRound({ ...paused, targetIndex: 9 }), false);
  assert.equal(isValidPausedRound({ ...paused, chainStage: 1, chainRemainingMs: 0 }), false);
  assert.equal(normalizePausedRound({ bogus: true }), null);

  const { mode, chargedHits, ...legacySnapshot } = paused;
  legacySnapshot.version = 5;
  legacySnapshot.rngState = 123;
  const migrated = normalizePausedRound(legacySnapshot);
  assert.equal(migrated.version, 6);
  assert.equal(migrated.mode, "daily");
  assert.equal(migrated.chargedHits, 0);

  const resumedAt = NOW + 60_000;
  const resumed = resumePausedRound(paused, resumedAt);
  assert.ok(resumed);
  assert.equal(resumed.score, round.score);
  assert.equal(resumed.combo, round.combo);
  assert.equal(resumed.rngState, paused.rngState);
  assert.equal(resumed.bonusDrops, paused.bonusDrops);
  assert.equal(resumed.chargedHits, chargedHits);
  assert.equal(resumed.mode, mode);
  assert.equal(resumedAt - resumed.startedAt, pausedAt - round.startedAt);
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

test("daily seed, ghost path, and seeded random are deterministic", () => {
  const first = createDailySeed(Date.UTC(2026, 0, 1));
  const again = createDailySeed(Date.UTC(2026, 0, 1));
  const next = createDailySeed(Date.UTC(2026, 0, 2));
  assert.equal(first.key, again.key);
  assert.notEqual(first.key, next.key);
  const pace = createGhostPace(first.seed);
  assert.equal(pace.length, 120);
  assert.ok(ghostProgress(pace, 60_000) > 0);
  const pathA = createGhostPath(first.seed);
  const pathB = createGhostPath(first.seed);
  assert.deepEqual(pathA, pathB);
  assert.equal(pathA.length, 30);
  assert.ok(pathA.every((step) => step.index >= 0 && step.index < 9));
  const randomA = createSeededRandom(first.seed);
  const randomB = createSeededRandom(first.seed);
  const valuesA = Array.from({ length: 5 }, () => randomA());
  const valuesB = Array.from({ length: 5 }, () => randomB());
  assert.deepEqual(valuesA, valuesB);
  const state = randomA.getState();
  const later = randomA();
  randomA.setState(state);
  assert.equal(randomA(), later);
});

test("streak freezes only survive banked days", () => {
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

  const death = applyRunToProgress(
    { stats: createEmptyStats(), profile: { ...profile, lastPlayedDate: "2026-01-01", streakFreezes: 0 } },
    { score: 100, deepestWave: 2, bestCombo: 4, accuracy: 0.5, banked: false },
    Date.UTC(2026, 0, 2),
  );
  assert.equal(death.streak, 1);
  assert.equal(goalForStreak(2), "Two banked days in a row.");
});

test("streak freezes are not re-awarded by same-day repeat banks", () => {
  const state = {
    stats: createEmptyStats(),
    profile: {
      ...createEmptyProfile(),
      streak: 2,
      lastPlayedDate: "2026-01-01",
    },
  };
  const today = Date.UTC(2026, 0, 2);
  const thirdDay = applyRunToProgress(
    state,
    { score: 100, deepestWave: 2, bestCombo: 4, accuracy: 0.5, banked: true },
    today,
  );
  assert.equal(thirdDay.streak, 3);
  assert.equal(thirdDay.profile.streakFreezes, 1);

  const death = applyRunToProgress(
    thirdDay,
    { score: 100, deepestWave: 2, bestCombo: 4, accuracy: 0.5, banked: false },
    today,
  );
  assert.equal(death.streak, 3);
  assert.equal(death.profile.streakFreezes, 0);

  const repeatBank = applyRunToProgress(
    death,
    { score: 100, deepestWave: 2, bestCombo: 4, accuracy: 0.5, banked: true },
    today,
  );
  assert.equal(repeatBank.streak, 3);
  assert.equal(repeatBank.profile.streakFreezes, 0);
});

test("unlocks can be bought and equipped freely with no slot cap", () => {
  const bought = purchaseUnlock({ ...createEmptyProfile(), credits: 250 }, "halo");
  assert.equal(bought.ok, true);
  assert.equal(bought.profile.credits, 0);
  assert.ok(bought.profile.unlocks.includes("halo"));
  assert.ok(bought.profile.equipped.includes("halo"));
  const unequipped = equipUnlock(bought.profile, "halo");
  assert.equal(unequipped.ok, true);
  assert.equal(unequipped.profile.equipped.includes("halo"), false);
  const reequipped = equipUnlock(unequipped.profile, "halo");
  assert.equal(reequipped.ok, true);
  assert.ok(reequipped.profile.equipped.includes("halo"));

  const allModIds = UNLOCKS.filter((u) => u.id !== "grid").map((u) => u.id);
  const stocked = {
    ...createEmptyProfile(),
    credits: 10_000,
    unlocks: UNLOCKS.map((u) => u.id),
    equipped: ["grid"],
  };
  let loadout = stocked;
  for (const id of allModIds) loadout = equipUnlock(loadout, id).profile;
  assert.equal(loadout.equipped.length, UNLOCKS.length);
  assert.deepEqual(normalizeProfile(loadout).equipped.length, UNLOCKS.length);
  assert.equal(equipUnlock(loadout, "overdrive").profile.equipped.includes("overdrive"), false);
});

test("reminder file and haptics patterns use terse local content", () => {
  const ics = buildIcs({ seedKey: "7F2A", now: Date.UTC(2026, 0, 1) });
  assert.equal(dailyIcsDate(Date.UTC(2026, 0, 1)), "20260102");
  assert.ok(ics.includes("Daily 7F2A"));
  assert.ok(ics.includes("RRULE:FREQ=DAILY"));
  assert.deepEqual(HAPTIC_PATTERNS.hit, 12);
  assert.deepEqual(HAPTIC_PATTERNS.fever, [30, 40, 30, 40, 90]);
});

test("wave 4 double-tap targets are telegraphed before first tap and warmup extends initial window", () => {
  const warmup = createRoundState({ now: NOW, random: fixedRandom(), warmupHits: 3 });
  const spawnedWarmup = advanceRound(warmup, NOW + SIGNAL_RUN_LEAD_IN_MS, fixedRandom()).round;
  assert.equal(
    spawnedWarmup.targetEndsAt - spawnedWarmup.targetShownAt,
    SIGNAL_RUN_START_TARGET_MS + 250,
  );
  assert.equal(isUpcomingChainTarget(spawnedWarmup), false);

  const { round: wave4Round } = playHits(
    startRound(),
    40,
    NOW + SIGNAL_RUN_LEAD_IN_MS,
  );
  assert.equal(wave4Round.wave, 4);
  assert.equal(wave4Round.chainStage, 0);
  assert.equal(isUpcomingChainTarget(wave4Round), true);
});

test("ledger, synergy, daily first-bank, and magnet drop chance reward banking", () => {
  const magnetRound = startRound();
  const guaranteedDrop = resolveTap(
    magnetRound,
    magnetRound.targetIndex,
    NOW + SIGNAL_RUN_LEAD_IN_MS,
    () => 0.2,
    { dropChance: 0.24 },
  );
  assert.equal(guaranteedDrop.bonus, true);

  const richProfile = {
    ...createEmptyProfile(),
    unlocks: ["grid", "ledger", "magnet"],
    equipped: ["ledger", "magnet"],
  };
  const summary = {
    score: 1500,
    deepestWave: 2,
    feverTriggers: 1,
    bestCombo: 10,
    bonusDrops: 2,
    strikes: 0,
    banked: true,
    accuracy: 0.8,
  };
  const firstBank = applyRunToProgress({ stats: createEmptyStats(), profile: richProfile }, summary, NOW);
  assert.equal(firstBank.bonusBreakdown.dailyBonus, DAILY_FIRST_BANK_BONUS);
  assert.ok(firstBank.bonusBreakdown.ledgerBonus > 0);
  assert.ok(firstBank.bonusBreakdown.synergyBonus > 0);

  const secondBank = applyRunToProgress(
    { stats: firstBank.stats, profile: firstBank.profile },
    summary,
    NOW + 60_000,
  );
  assert.equal(secondBank.bonusBreakdown.dailyBonus, 0);
  assert.ok(UNLOCKS.some((u) => u.id === "overdrive"));

  const singleMod = applyRunToProgress(
    { stats: createEmptyStats(), profile: { ...createEmptyProfile(), equipped: ["grid", "halo"], unlocks: ["grid", "halo"] } },
    summary,
    NOW,
  );
  assert.ok(singleMod.bonusBreakdown.synergyBonus > 0);
  assert.ok(firstBank.bonusBreakdown.synergyBonus > singleMod.bonusBreakdown.synergyBonus);
});
