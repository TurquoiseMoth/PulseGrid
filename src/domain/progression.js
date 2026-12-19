export const UNLOCKS = [
  { id: "grid", name: "Grid", price: 0, kind: "skin", effect: "Base tile treatment" },
  { id: "halo", name: "Halo", price: 250, kind: "skin", effect: "Ring on the live signal" },
  { id: "metronome", name: "Metronome", price: 450, kind: "audio", effect: "Audible timing cue" },
  { id: "prism", name: "Prism", price: 650, kind: "effect", effect: "Layered fever highlight" },
  { id: "ledger", name: "Ledger", price: 900, kind: "effect", effect: "Live bank projection" },
];

const DAY_MS = 86_400_000;

const KNOWN_IDS = new Set(UNLOCKS.map((unlock) => unlock.id));

function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function nonNegativeInt(value, fallback = 0) {
  return isFiniteNumber(value) ? Math.max(0, Math.floor(value)) : fallback;
}

function isRecord(value) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function utcDateKey(now) {
  return new Date(nonNegativeInt(now)).toISOString().slice(0, 10);
}

function previousDateKey(now) {
  return new Date(nonNegativeInt(now) - DAY_MS).toISOString().slice(0, 10);
}

function hashString(value) {
  let hash = 2_166_136_261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }
  return hash >>> 0;
}

function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export function createSeededRandom(seed) {
  let state = (nonNegativeInt(seed) >>> 0) || 1;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
  next.getState = () => state;
  next.setState = (value) => {
    state = (nonNegativeInt(value) >>> 0) || 1;
  };
  return next;
}

export function createGhostPath(seed, count = 30) {
  const random = mulberry32((nonNegativeInt(seed) ^ 0x3c6ef372) >>> 0);
  return Array.from({ length: Math.max(0, Math.min(count, 120)) }, (_, index) => ({
    atMs: (index + 1) * 1000,
    index: Math.floor(random() * 9),
  }));
}

export function createDailySeed(now) {
  const dateKey = utcDateKey(now);
  const seed = hashString(dateKey);
  return {
    dateKey,
    seed,
    key: (seed & 0xffff).toString(16).toUpperCase().padStart(4, "0"),
  };
}

export function createGhostPace(seed) {
  const random = mulberry32((nonNegativeInt(seed) ^ 0x5f3759df) >>> 0);
  let hits = 0;
  return Array.from({ length: 120 }, (_, index) => {
    hits += 0.55 + random() * 0.85;
    return { atMs: (index + 1) * 1000, hits: Math.floor(hits) };
  });
}

export function ghostProgress(ghostPace, elapsedMs) {
  if (!Array.isArray(ghostPace) || ghostPace.length === 0) return 0;
  const elapsed = Math.max(0, nonNegativeInt(elapsedMs));
  const index = Math.floor(elapsed / 1000);
  if (index >= ghostPace.length) {
    return nonNegativeInt(ghostPace[ghostPace.length - 1].hits);
  }
  const current = ghostPace[index];
  const previousHits = index === 0 ? 0 : nonNegativeInt(ghostPace[index - 1].hits);
  const currentHits = nonNegativeInt(current.hits);
  const fraction = (elapsed % 1000) / 1000;
  return previousHits + (currentHits - previousHits) * fraction;
}

export function calculateCredits({
  score,
  deepestWave,
  feverTriggers,
  bestCombo,
  bonusDrops,
  banked = true,
} = {}) {
  const waveBonus = 8 * nonNegativeInt(deepestWave);
  const feverBonus = 5 * nonNegativeInt(feverTriggers);
  const dropBonus = 4 * nonNegativeInt(bonusDrops);
  const bankBonus = banked === false ? 0 : Math.min(80, 2 * nonNegativeInt(bestCombo));
  return Math.min(
    400,
    Math.floor(nonNegativeInt(score) / 150) + waveBonus + feverBonus + dropBonus + bankBonus,
  );
}

export function createEmptyStats() {
  return {
    bestScore: null,
    lastScore: null,
    lastPlayedAt: null,
    roundsPlayed: 0,
    runsPlayed: 0,
    deepestWave: 0,
    bestCombo: 0,
    perfectAccuracy: null,
  };
}

export function createEmptyProfile() {
  return {
    credits: 0,
    unlocks: ["grid"],
    equipped: ["grid"],
    streak: 0,
    streakFreezes: 0,
    lastPlayedDate: null,
    onboardingDone: false,
    soundEnabled: true,
    hapticsEnabled: true,
    shakeEnabled: true,
    callsign: "",
  };
}

export function normalizeStats(value) {
  if (!isRecord(value)) return createEmptyStats();
  const bestScore = isFiniteNumber(value.bestScore) && value.bestScore >= 0 ? Math.floor(value.bestScore) : null;
  const lastScore = isFiniteNumber(value.lastScore) && value.lastScore >= 0 ? Math.floor(value.lastScore) : null;
  const lastPlayedAt = isFiniteNumber(value.lastPlayedAt) && value.lastPlayedAt >= 0 ? Math.floor(value.lastPlayedAt) : null;
  const played = Math.max(nonNegativeInt(value.roundsPlayed), nonNegativeInt(value.runsPlayed));
  const accuracy = isFiniteNumber(value.perfectAccuracy) && value.perfectAccuracy >= 0 && value.perfectAccuracy <= 1
    ? value.perfectAccuracy
    : null;
  return {
    bestScore,
    lastScore,
    lastPlayedAt,
    roundsPlayed: played,
    runsPlayed: played,
    deepestWave: nonNegativeInt(value.deepestWave),
    bestCombo: nonNegativeInt(value.bestCombo),
    perfectAccuracy: accuracy,
  };
}

export function normalizeProfile(value) {
  if (!isRecord(value)) return createEmptyProfile();
  const unlocks = Array.isArray(value.unlocks)
    ? [...new Set(["grid", ...value.unlocks.filter((id) => KNOWN_IDS.has(id))])]
    : ["grid"];
  const equipped = Array.isArray(value.equipped)
    ? [...new Set(value.equipped.filter((id) => unlocks.includes(id)))].slice(0, 2)
    : [];
  return {
    credits: nonNegativeInt(value.credits),
    unlocks,
    equipped: equipped.length ? equipped : ["grid"],
    streak: nonNegativeInt(value.streak),
    streakFreezes: Math.min(1, nonNegativeInt(value.streakFreezes)),
    lastPlayedDate: typeof value.lastPlayedDate === "string" ? value.lastPlayedDate : null,
    onboardingDone: value.onboardingDone === true,
    soundEnabled: value.soundEnabled !== false,
    hapticsEnabled: value.hapticsEnabled !== false,
    shakeEnabled: value.shakeEnabled !== false,
    callsign: typeof value.callsign === "string" ? value.callsign.trim().slice(0, 14) : "",
  };
}

export function recordRunResult(stats, summary, now) {
  const safeStats = normalizeStats(stats);
  const score = nonNegativeInt(summary?.score);
  const accuracy = isFiniteNumber(summary?.accuracy)
    ? Math.min(1, Math.max(0, summary.accuracy))
    : 0;
  const isRecord = score > 0 && (safeStats.bestScore === null || score > safeStats.bestScore);
  const bestScore = safeStats.bestScore === null
    ? score > 0 ? score : null
    : Math.max(safeStats.bestScore, score);
  return {
    isRecord,
    stats: {
      ...safeStats,
      bestScore,
      lastScore: score,
      lastPlayedAt: nonNegativeInt(now),
      roundsPlayed: safeStats.roundsPlayed + 1,
      runsPlayed: safeStats.runsPlayed + 1,
      deepestWave: Math.max(safeStats.deepestWave, nonNegativeInt(summary?.deepestWave)),
      bestCombo: Math.max(safeStats.bestCombo, nonNegativeInt(summary?.bestCombo)),
      perfectAccuracy: safeStats.perfectAccuracy === null
        ? accuracy
        : Math.max(safeStats.perfectAccuracy, accuracy),
    },
  };
}

export function applyRunToProgress({ stats, profile }, summary, now) {
  const result = recordRunResult(stats, summary, now);
  const safeProfile = normalizeProfile(profile);
  const banked = summary?.banked !== false;
  const potentialCredits = calculateCredits({ ...summary, banked: true });
  const credits = banked ? potentialCredits : Math.floor(potentialCredits / 3);
  const today = utcDateKey(now);
  let streak = safeProfile.streak;
  let streakFreezes = safeProfile.streakFreezes;
  let streakAdvanced = false;

  if (!banked) {
    if (streakFreezes > 0 && safeProfile.streak > 0) {
      streakFreezes -= 1;
    } else {
      streak = 1;
    }
  } else if (safeProfile.lastPlayedDate !== today) {
    if (safeProfile.lastPlayedDate === previousDateKey(now)) {
      streak += 1;
      streakAdvanced = true;
    } else if (streakFreezes > 0 && safeProfile.streak > 0) {
      streakFreezes -= 1;
    } else {
      streak = 1;
    }
  }
  if (banked && streakAdvanced && streak > 0 && streak % 3 === 0) {
    streakFreezes = 1;
  }

  return {
    isRecord: result.isRecord,
    credits,
    streak,
    stats: result.stats,
    profile: {
      ...safeProfile,
      credits: safeProfile.credits + credits,
      streak: Math.min(999, streak),
      streakFreezes,
      lastPlayedDate: today,
    },
  };
}

export function purchaseUnlock(profile, id) {
  const safeProfile = normalizeProfile(profile);
  const unlock = UNLOCKS.find((entry) => entry.id === id);
  if (!unlock) return { ok: false, reason: "unknown", profile: safeProfile };
  if (safeProfile.unlocks.includes(id)) return { ok: true, reason: "owned", profile: safeProfile };
  if (safeProfile.credits < unlock.price) return { ok: false, reason: "credits", profile: safeProfile };
  const unlocks = [...safeProfile.unlocks, id];
  const equipped = safeProfile.equipped.length < 2 ? [...safeProfile.equipped, id] : safeProfile.equipped;
  return {
    ok: true,
    reason: "purchased",
    profile: { ...safeProfile, credits: safeProfile.credits - unlock.price, unlocks, equipped },
  };
}

export function equipUnlock(profile, id, slot) {
  const safeProfile = normalizeProfile(profile);
  if (!safeProfile.unlocks.includes(id)) return { ok: false, profile: safeProfile };
  if (slot !== 0 && slot !== 1) return { ok: false, profile: safeProfile };
  const equipped = [...safeProfile.equipped];
  while (equipped.length < 2) equipped.push("grid");
  const otherSlot = slot === 0 ? 1 : 0;
  if (equipped[otherSlot] === id) equipped[otherSlot] = equipped[slot];
  equipped[slot] = id;
  return { ok: true, profile: { ...safeProfile, equipped: [...new Set(equipped)].slice(0, 2) } };
}

const MASTERY_STEPS = [
  { name: "New signal", score: 0 },
  { name: "Steady", score: 250 },
  { name: "Reader", score: 700 },
  { name: "Pacer", score: 1500 },
  { name: "Redline", score: 3000 },
  { name: "Operator", score: 6000 },
];

export function masteryRank(stats) {
  const safe = normalizeStats(stats);
  const score = safe.bestScore ?? 0;
  let name = MASTERY_STEPS[0].name;
  for (const step of MASTERY_STEPS) {
    if (score >= step.score) name = step.name;
  }
  return name;
}

export function nextMasteryHint(stats) {
  const safe = normalizeStats(stats);
  const score = safe.bestScore ?? 0;
  const next = MASTERY_STEPS.find((step) => step.score > score);
  return next ? `Next rank at ${formatNumber(next.score)} points.` : "All ranks reached.";
}

export function goalForStreak(streak) {
  const days = nonNegativeInt(streak);
  if (days === 0) return "Bank before three.";
  if (days === 1) return "Bank, then return tomorrow.";
  if (days === 2) return "Two banked days in a row.";
  return `${days} banked days. At your pace.`;
}

export function formatNumber(value) {
  return nonNegativeInt(value).toLocaleString("en-US");
}
