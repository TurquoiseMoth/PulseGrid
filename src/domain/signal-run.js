export const SIGNAL_RUN_TILE_COUNT = 9;
export const SIGNAL_RUN_BASE_POINTS = 25;
export const SIGNAL_RUN_MAX_MULTIPLIER = 10;
export const SIGNAL_RUN_START_TARGET_MS = 1200;
export const SIGNAL_RUN_TOUCH_FLOOR_MS = 850;
export const SIGNAL_RUN_REDLINE_FLOOR_MS = 600;
export const SIGNAL_RUN_PERFECT_MS = 400;
export const SIGNAL_RUN_GOOD_MS = 650;
export const SIGNAL_RUN_CHAIN_MS = 400;
export const SIGNAL_RUN_HEAT_MAX = 100;
export const SIGNAL_RUN_FEVER_MS = 8000;
export const SIGNAL_RUN_FEVER_BONUS_MS = 200;
export const SIGNAL_RUN_MAX_STRIKES = 3;
export const SIGNAL_RUN_FAULT_LIMIT = 3;
export const SIGNAL_RUN_SNAPSHOT_VERSION = 3;

export const PAUSED_ROUND_FIELDS = [
  "version",
  "startedAt",
  "pausedAt",
  "wave",
  "score",
  "combo",
  "bestCombo",
  "hits",
  "faults",
  "strikes",
  "heat",
  "feverRemainingMs",
  "targetIndex",
  "chargedIndex",
  "trapIndex",
  "chainStage",
  "chainRemainingMs",
  "remainingTargetMs",
  "perfectCount",
  "goodCount",
  "lateCount",
  "feverTriggers",
  "deepestWave",
];

const WAVE_RANGES = [
  { wave: 1, until: 10, kind: "warmup" },
  { wave: 2, until: 25, kind: "charge" },
  { wave: 3, until: 40, kind: "overload" },
  { wave: 4, until: 60, kind: "chain" },
  { wave: 5, until: Infinity, kind: "redline" },
];

function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function nonNegativeInt(value, fallback = 0) {
  return isFiniteNumber(value) ? Math.max(0, Math.floor(value)) : fallback;
}

function chance(random) {
  const value = typeof random === "function" ? random() : 0.5;
  if (!isFiniteNumber(value)) return 0.5;
  return Math.min(0.999999, Math.max(0, value));
}

function withExactKeys(value, fields) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const keys = Object.keys(value).sort();
  const expected = [...fields].sort();
  return keys.length === expected.length && keys.every((key, index) => key === expected[index]);
}

function clampHeat(value) {
  return Math.min(SIGNAL_RUN_HEAT_MAX, Math.max(0, Math.floor(value)));
}

export function comboMultiplier(combo) {
  const safeCombo = nonNegativeInt(combo);
  return Math.min(SIGNAL_RUN_MAX_MULTIPLIER, 1 + Math.floor(safeCombo / 5));
}

export function pointsForCombo(combo) {
  return SIGNAL_RUN_BASE_POINTS * comboMultiplier(combo);
}

export function comboGlyphStage(combo) {
  return Math.min(6, Math.floor(nonNegativeInt(combo) / 5));
}

export function waveForHits(hits) {
  const safeHits = nonNegativeInt(hits);
  return WAVE_RANGES.find((range) => safeHits < range.until).wave;
}

export function waveKind(wave) {
  return WAVE_RANGES.find((range) => range.wave === wave)?.kind || "warmup";
}

export function targetDurationMs(hits) {
  const safeHits = nonNegativeInt(hits);
  const floor = safeHits >= 60 ? SIGNAL_RUN_REDLINE_FLOOR_MS : SIGNAL_RUN_TOUCH_FLOOR_MS;
  return Math.max(floor, SIGNAL_RUN_START_TARGET_MS - 20 * safeHits);
}

export function pickTargetIndex(previousIndex, random, excluded = []) {
  const blocked = new Set([previousIndex, ...(Array.isArray(excluded) ? excluded : [])]);
  const candidates = [];
  for (let index = 0; index < SIGNAL_RUN_TILE_COUNT; index += 1) {
    if (!blocked.has(index)) candidates.push(index);
  }
  if (!candidates.length) return 0;
  const picked = Math.floor(chance(random) * candidates.length);
  return candidates[Math.min(candidates.length - 1, picked)];
}

function isChainWave(hits, kind) {
  return kind === "chain" || (kind === "redline" && hits % 2 === 0);
}

function spawnTarget(round, now, random) {
  const hits = nonNegativeInt(round.hits);
  const wave = waveForHits(hits);
  const kind = waveKind(wave);
  const chain = isChainWave(hits, kind);
  const charged =
    !chain &&
    (hits === 10 || (kind === "charge" && chance(random) < 0.28) || (kind === "redline" && chance(random) < 0.25));
  const targetIndex = pickTargetIndex(round.targetIndex, random);
  const wantsTrap = !chain && (hits === 25 || kind === "overload" || kind === "redline");
  const trapIndex = wantsTrap ? pickTargetIndex(targetIndex, random, [targetIndex]) : null;
  const feverBonus = round.feverRemainingMs > 0 ? SIGNAL_RUN_FEVER_BONUS_MS : 0;
  const duration = targetDurationMs(hits) + feverBonus;
  return {
    ...round,
    wave,
    deepestWave: Math.max(nonNegativeInt(round.deepestWave), wave),
    targetIndex,
    chargedIndex: charged ? targetIndex : null,
    trapIndex,
    chainStage: 0,
    chainRemainingMs: 0,
    targetShownAt: now,
    targetEndsAt: now + duration,
  };
}

export function createRoundState({ now = 0, random = Math.random } = {}) {
  const base = {
    version: SIGNAL_RUN_SNAPSHOT_VERSION,
    startedAt: nonNegativeInt(now),
    wave: 1,
    deepestWave: 1,
    score: 0,
    combo: 0,
    bestCombo: 0,
    hits: 0,
    faults: 0,
    strikes: 0,
    heat: 0,
    feverRemainingMs: 0,
    feverEndsAt: 0,
    targetIndex: -1,
    chargedIndex: null,
    trapIndex: null,
    chainStage: 0,
    chainRemainingMs: 0,
    targetShownAt: nonNegativeInt(now),
    targetEndsAt: nonNegativeInt(now) + SIGNAL_RUN_START_TARGET_MS,
    perfectCount: 0,
    goodCount: 0,
    lateCount: 0,
    chargedHits: 0,
    feverTriggers: 0,
    ended: false,
    endReason: null,
  };
  return spawnTarget(base, nonNegativeInt(now), random);
}

export function isRoundActive(round) {
  return Boolean(
    round &&
      !round.ended &&
      nonNegativeInt(round.strikes) < SIGNAL_RUN_MAX_STRIKES,
  );
}

function changeHeat(round, delta) {
  if (round.feverRemainingMs > 0) return round.heat;
  return clampHeat(round.heat + delta);
}

function startFever(round, now) {
  if (round.feverRemainingMs > 0 || round.heat < SIGNAL_RUN_HEAT_MAX) return round;
  const feverEndsAt = now + SIGNAL_RUN_FEVER_MS;
  const chainRemainingMs =
    round.chainStage === 1
      ? round.chainRemainingMs + SIGNAL_RUN_FEVER_BONUS_MS
      : round.chainRemainingMs;
  return {
    ...round,
    heat: 0,
    feverRemainingMs: SIGNAL_RUN_FEVER_MS,
    feverEndsAt,
    feverTriggers: round.feverTriggers + 1,
    targetEndsAt: round.targetEndsAt + SIGNAL_RUN_FEVER_BONUS_MS,
    chainRemainingMs,
  };
}

function finishIfNeeded(round, now, reason) {
  if (reason !== "bank" && reason !== "quit" && round.strikes < SIGNAL_RUN_MAX_STRIKES) {
    return round;
  }
  return { ...round, ended: true, endReason: reason || "strikes", endedAt: now };
}

function addFault(round, now, random, cause, respawn) {
  let next = {
    ...round,
    combo: 0,
    heat: changeHeat(round, -10),
    faults: nonNegativeInt(round.faults) + 1,
  };
  if (next.faults >= SIGNAL_RUN_FAULT_LIMIT) {
    next = { ...next, strikes: nonNegativeInt(next.strikes) + 1, faults: 0 };
    next = spawnTarget(next, now, random);
    next = finishIfNeeded(next, now, "strikes");
    return { outcome: "strike", cause, points: 0, round: next, feverStarted: false, charged: false };
  }
  if (respawn) next = spawnTarget(next, now, random);
  return { outcome: "fault", cause, points: 0, round: next, feverStarted: false, charged: false };
}

function addStrike(round, now, random, cause, heatDelta) {
  let next = {
    ...round,
    combo: 0,
    faults: 0,
    heat: changeHeat(round, heatDelta),
    strikes: nonNegativeInt(round.strikes) + 1,
  };
  next = spawnTarget(next, now, random);
  next = finishIfNeeded(next, now, "strikes");
  return { outcome: "strike", cause, points: 0, round: next, feverStarted: false, charged: false };
}

function ignored(round) {
  return { outcome: "ignored", cause: null, points: 0, round, feverStarted: false, charged: false };
}

function gradeForReaction(reactionMs) {
  if (reactionMs <= SIGNAL_RUN_PERFECT_MS) return "perfect";
  if (reactionMs <= SIGNAL_RUN_GOOD_MS) return "good";
  return "late";
}

function gradePoints(grade) {
  if (grade === "perfect") return 1.5;
  if (grade === "good") return 1;
  return 0.75;
}

export function resolveTap(round, index, now, random = Math.random) {
  if (!isRoundActive(round)) return ignored(round);
  if (!isFiniteNumber(now) || now < round.targetShownAt) return ignored(round);
  if (now >= round.targetEndsAt) return ignored(round);

  if (index === -1 || !Number.isInteger(index) || index < 0 || index >= SIGNAL_RUN_TILE_COUNT) {
    return addFault(round, now, random, "empty", false);
  }

  if (round.chainStage === 1) {
    if (index !== round.targetIndex) {
      return addFault(round, now, random, "wrong", true);
    }
    const chargedFactor = round.chargedIndex === round.targetIndex ? 3 : 1;
    const feverFactor = round.feverRemainingMs > 0 ? 2 : 1;
    const points = Math.round(
      pointsForCombo(round.combo) * 0.5 * chargedFactor * feverFactor,
    );
    let next = {
      ...round,
      score: nonNegativeInt(round.score) + points,
      chainStage: 0,
      chainRemainingMs: 0,
      heat: changeHeat(round, 10),
    };
    const feverStarted = next.heat >= SIGNAL_RUN_HEAT_MAX && next.feverRemainingMs === 0;
    if (feverStarted) next = startFever(next, now);
    next = spawnTarget(next, now, random);
    return { outcome: "chain", cause: "chain", points, round: next, feverStarted, charged: chargedFactor === 3 };
  }

  if (index === round.trapIndex) {
    return addStrike(round, now, random, "trap", -30);
  }

  if (index !== round.targetIndex) {
    return addFault(round, now, random, "wrong", false);
  }

  const reactionMs = Math.max(0, now - round.targetShownAt);
  const grade = gradeForReaction(reactionMs);
  const chargedFactor = round.chargedIndex === round.targetIndex ? 3 : 1;
  const feverFactor = round.feverRemainingMs > 0 ? 2 : 1;
  const points = Math.round(
    pointsForCombo(nonNegativeInt(round.combo) + 1) *
      gradePoints(grade) *
      chargedFactor *
      feverFactor,
  );
  const heatGain = grade === "perfect" ? 10 : grade === "good" ? 6 : 3;
  let next = {
    ...round,
    score: nonNegativeInt(round.score) + points,
    combo: nonNegativeInt(round.combo) + 1,
    bestCombo: Math.max(nonNegativeInt(round.bestCombo), nonNegativeInt(round.combo) + 1),
    hits: nonNegativeInt(round.hits) + 1,
    heat: changeHeat(round, heatGain),
    perfectCount: nonNegativeInt(round.perfectCount) + (grade === "perfect" ? 1 : 0),
    goodCount: nonNegativeInt(round.goodCount) + (grade === "good" ? 1 : 0),
    lateCount: nonNegativeInt(round.lateCount) + (grade === "late" ? 1 : 0),
    chargedHits: nonNegativeInt(round.chargedHits) + (chargedFactor === 3 ? 1 : 0),
  };
  const feverStarted = next.heat >= SIGNAL_RUN_HEAT_MAX && next.feverRemainingMs === 0;
  if (feverStarted) next = startFever(next, now);

  const kind = waveKind(waveForHits(next.hits));
  if (isChainWave(next.hits, kind)) {
    const chainRemainingMs = SIGNAL_RUN_CHAIN_MS + (next.feverRemainingMs > 0 ? SIGNAL_RUN_FEVER_BONUS_MS : 0);
    next = {
      ...next,
      chainStage: 1,
      chainRemainingMs,
      trapIndex: null,
      targetShownAt: now,
      targetEndsAt: now + chainRemainingMs,
    };
  } else {
    next = spawnTarget(next, now, random);
  }
  return {
    outcome: "hit",
    cause: grade,
    points,
    round: next,
    feverStarted,
    grade,
    charged: chargedFactor === 3,
  };
}

export function expireTarget(round, now, random = Math.random) {
  if (!isRoundActive(round)) return ignored(round);
  if (!isFiniteNumber(now) || now < round.targetEndsAt) return ignored(round);

  if (round.chainStage === 1) {
    return addFault(round, now, random, "chain", true);
  }
  if (round.chargedIndex === round.targetIndex) {
    let next = { ...round, combo: 0 };
    next = spawnTarget(next, now, random);
    return { outcome: "expired", cause: "charged", points: 0, round: next, feverStarted: false, charged: true };
  }
  return addStrike(round, now, random, "miss", -20);
}

export function advanceRound(round, now, random = Math.random) {
  if (!isRoundActive(round)) return ignored(round);
  if (round.feverRemainingMs > 0 && isFiniteNumber(now) && now >= round.feverEndsAt) {
    round = { ...round, feverRemainingMs: 0, feverEndsAt: 0 };
  }
  if (isFiniteNumber(now) && now >= round.targetEndsAt) {
    return expireTarget(round, now, random);
  }
  return { outcome: "ignored", cause: null, points: 0, round, feverStarted: false, charged: false };
}

export function bankRound(round, now) {
  if (!isRoundActive(round)) return ignored(round);
  return {
    outcome: "bank",
    cause: "bank",
    points: 0,
    feverStarted: false,
    charged: false,
    round: finishIfNeeded(round, now, "bank"),
  };
}

export function createPausedRound(round, now) {
  if (!isRoundActive(round) || !isFiniteNumber(now) || now >= round.targetEndsAt || now < round.startedAt) {
    return null;
  }
  const remainingTargetMs = Math.max(1, Math.floor(round.targetEndsAt - now));
  return {
    version: SIGNAL_RUN_SNAPSHOT_VERSION,
    startedAt: round.startedAt,
    pausedAt: now,
    wave: nonNegativeInt(round.wave),
    score: nonNegativeInt(round.score),
    combo: nonNegativeInt(round.combo),
    bestCombo: nonNegativeInt(round.bestCombo),
    hits: nonNegativeInt(round.hits),
    faults: nonNegativeInt(round.faults),
    strikes: nonNegativeInt(round.strikes),
    heat: clampHeat(round.heat),
    feverRemainingMs: Math.max(0, Math.min(SIGNAL_RUN_FEVER_MS, Math.floor(round.feverRemainingMs))),
    targetIndex: round.targetIndex,
    chargedIndex: round.chargedIndex,
    trapIndex: round.trapIndex,
    chainStage: round.chainStage === 1 ? 1 : 0,
    chainRemainingMs: round.chainStage === 1 ? remainingTargetMs : 0,
    remainingTargetMs,
    perfectCount: nonNegativeInt(round.perfectCount),
    goodCount: nonNegativeInt(round.goodCount),
    lateCount: nonNegativeInt(round.lateCount),
    feverTriggers: nonNegativeInt(round.feverTriggers),
    deepestWave: nonNegativeInt(round.deepestWave),
  };
}

export function isValidPausedRound(value) {
  if (!withExactKeys(value, PAUSED_ROUND_FIELDS)) return false;
  if (value.version !== SIGNAL_RUN_SNAPSHOT_VERSION) return false;
  const numericFields = PAUSED_ROUND_FIELDS.filter(
    (field) => field !== "version" && !["chargedIndex", "trapIndex"].includes(field),
  );
  if (numericFields.some((field) => !isFiniteNumber(value[field]) || value[field] < 0)) return false;
  if (!Number.isInteger(value.targetIndex) || value.targetIndex < 0 || value.targetIndex >= SIGNAL_RUN_TILE_COUNT) return false;
  if (value.chargedIndex !== null && value.chargedIndex !== value.targetIndex) return false;
  if (value.trapIndex !== null && (value.trapIndex === value.targetIndex || value.trapIndex < 0 || value.trapIndex >= SIGNAL_RUN_TILE_COUNT)) return false;
  if (value.wave < 1 || value.wave > 5 || value.deepestWave < value.wave || value.deepestWave > 5) return false;
  if (value.strikes >= SIGNAL_RUN_MAX_STRIKES || value.faults >= SIGNAL_RUN_FAULT_LIMIT) return false;
  if (value.heat > SIGNAL_RUN_HEAT_MAX || value.feverRemainingMs > SIGNAL_RUN_FEVER_MS) return false;
  if (value.chainStage !== 0 && value.chainStage !== 1) return false;
  if (value.chainStage === 1 && (value.chainRemainingMs <= 0 || value.trapIndex !== null)) return false;
  if (value.chainStage === 0 && value.chainRemainingMs !== 0) return false;
  if (value.remainingTargetMs <= 0 || value.combo > value.hits || value.bestCombo < value.combo) return false;
  if (value.pausedAt < value.startedAt) return false;
  return true;
}

export function normalizePausedRound(value) {
  return isValidPausedRound(value) ? { ...value } : null;
}

export function resumePausedRound(value, now) {
  const snapshot = normalizePausedRound(value);
  if (!snapshot || !isFiniteNumber(now)) return null;
  const windowMs =
    snapshot.chainStage === 1
      ? snapshot.chainRemainingMs
      : targetDurationMs(snapshot.hits) + (snapshot.feverRemainingMs > 0 ? SIGNAL_RUN_FEVER_BONUS_MS : 0);
  const shownElapsed = Math.max(0, windowMs - snapshot.remainingTargetMs);
  return {
    version: SIGNAL_RUN_SNAPSHOT_VERSION,
    startedAt: snapshot.startedAt,
    wave: snapshot.wave,
    deepestWave: snapshot.deepestWave,
    score: snapshot.score,
    combo: snapshot.combo,
    bestCombo: snapshot.bestCombo,
    hits: snapshot.hits,
    faults: snapshot.faults,
    strikes: snapshot.strikes,
    heat: snapshot.heat,
    feverRemainingMs: snapshot.feverRemainingMs,
    feverEndsAt: snapshot.feverRemainingMs > 0 ? now + snapshot.feverRemainingMs : 0,
    targetIndex: snapshot.targetIndex,
    chargedIndex: snapshot.chargedIndex,
    trapIndex: snapshot.trapIndex,
    chainStage: snapshot.chainStage,
    chainRemainingMs: snapshot.chainRemainingMs,
    targetShownAt: now - shownElapsed,
    targetEndsAt: now + snapshot.remainingTargetMs,
    perfectCount: snapshot.perfectCount,
    goodCount: snapshot.goodCount,
    lateCount: snapshot.lateCount,
    chargedHits: 0,
    feverTriggers: snapshot.feverTriggers,
    ended: false,
    endReason: null,
  };
}

export function runSummary(round) {
  const hits = nonNegativeInt(round.hits);
  return {
    score: nonNegativeInt(round.score),
    deepestWave: nonNegativeInt(round.deepestWave),
    bestCombo: nonNegativeInt(round.bestCombo),
    hits,
    perfectCount: nonNegativeInt(round.perfectCount),
    goodCount: nonNegativeInt(round.goodCount),
    lateCount: nonNegativeInt(round.lateCount),
    feverTriggers: nonNegativeInt(round.feverTriggers),
    accuracy: hits > 0 ? nonNegativeInt(round.perfectCount) / hits : 0,
    endReason: round.endReason || "bank",
    banked: round.endReason === "bank",
  };
}
