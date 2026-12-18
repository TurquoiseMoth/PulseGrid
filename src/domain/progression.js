export const UNLOCKS = [
  { id: "grid", name: "Grid", price: 0, kind: "skin" },
  { id: "halo", name: "Halo", price: 250, kind: "skin" },
  { id: "metronome", name: "Metronome", price: 450, kind: "audio" },
  { id: "prism", name: "Prism", price: 650, kind: "effect" },
  { id: "ledger", name: "Ledger", price: 900, kind: "effect" },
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

export function calculateCredits({ score, deepestWave, feverTriggers } = {}) {
  const waveBonus = 5 * nonNegativeInt(deepestWave);
  const feverBonus = 3 * nonNegativeInt(feverTriggers);
  return Math.min(250, Math.floor(nonNegativeInt(score) / 300) + waveBonus + feverBonus);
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
    reminderOptIn: false,
    ghostPace: [],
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

function normalizePace(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry) => isRecord(entry) && isFiniteNumber(entry.atMs) && isFiniteNumber(entry.hits))
    .slice(0, 120)
    .map((entry) => ({ atMs: nonNegativeInt(entry.atMs), hits: nonNegativeInt(entry.hits) }));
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
    reminderOptIn: value.reminderOptIn === true,
    ghostPace: normalizePace(value.ghostPace),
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
  const rawCredits = calculateCredits(summary);
  const credits = summary?.banked === false ? Math.floor(rawCredits / 2) : rawCredits;
  const today = utcDateKey(now);
  let streak = safeProfile.streak;
  let streakFreezes = safeProfile.streakFreezes;

  if (safeProfile.lastPlayedDate !== today) {
    if (safeProfile.lastPlayedDate === previousDateKey(now)) {
      streak += 1;
    } else if (streakFreezes > 0) {
      streakFreezes -= 1;
    } else {
      streak = 1;
    }
  }
  if (summary?.banked && streak > 0 && streak % 3 === 0) {
    streakFreezes = 1;
  }

  const hitTimes = Array.isArray(summary?.hitTimes)
    ? summary.hitTimes.filter(isFiniteNumber).slice(0, 120)
    : [];
  const ghostPace = hitTimes.length
    ? hitTimes.map((atMs, index) => ({ atMs: nonNegativeInt(atMs), hits: index + 1 }))
    : safeProfile.ghostPace;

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
      ghostPace,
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

export function goalForStreak(streak) {
  const days = nonNegativeInt(streak);
  if (days === 0) return "Bank before three.";
  if (days === 1) return "Return tomorrow.";
  if (days === 2) return "Two in a row.";
  return `${days} days. Keep the line.`;
}

export function formatNumber(value) {
  return nonNegativeInt(value).toLocaleString("en-US");
}
