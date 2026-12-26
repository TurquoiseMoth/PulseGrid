export const DAILY_FIRST_BANK_BONUS = 25;

export const UNLOCKS = [
  { id: "grid", name: "Grid", price: 0, kind: "skin", role: "Base", effect: "Standard tile style" },
  { id: "halo", name: "Halo", price: 250, kind: "skin", role: "Visual", effect: "Golden target ring that makes every live signal pop" },
  { id: "metronome", name: "Metronome", price: 450, kind: "audio", role: "Audio", effect: "Satisfying beat cue on every clean hit" },
  { id: "prism", name: "Prism", price: 650, kind: "effect", role: "Visual", effect: "Fever mode erupts in prismatic color" },
  { id: "ledger", name: "Ledger", price: 900, kind: "effect", role: "Economy", effect: "+25% banked credits on clean runs (0 strikes) or 10+ combo" },
  { id: "surge", name: "Surge", price: 1200, kind: "effect", role: "Visual", effect: "Perfect hits explode with extra sparks and shockwave" },
  { id: "magnet", name: "Magnet", price: 1500, kind: "effect", role: "Economy", effect: "Doubles bonus credit drop chance on hits" },
  { id: "overdrive", name: "Overdrive", price: 1800, kind: "effect", role: "Shader", effect: "Fever shifts into overdrive plasma with harmonic energy" },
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
  ledgerActive = false,
  synergyActive = false,
  dailyFirstBank = false,
  loadoutModCount = 0,
} = {}) {
  const waveBonus = 8 * nonNegativeInt(deepestWave);
  const feverBonus = 5 * nonNegativeInt(feverTriggers);
  const dropBonus = 4 * nonNegativeInt(bonusDrops);
  const bankBonus = banked === false ? 0 : Math.min(80, 2 * nonNegativeInt(bestCombo));
  const base = Math.min(
    400,
    Math.floor(nonNegativeInt(score) / 150) + waveBonus + feverBonus + dropBonus + bankBonus,
  );
  if (banked === false) return base;
  const ledgerBonus = ledgerActive ? Math.round(base * 0.25) : 0;
  const modCount = Math.max(0, nonNegativeInt(loadoutModCount));
  const synergyBonus =
    modCount > 0 ? Math.round(base * 0.04 * modCount) : synergyActive ? Math.round(base * 0.05) : 0;
  const dailyBonus = dailyFirstBank ? DAILY_FIRST_BANK_BONUS : 0;
  return base + ledgerBonus + synergyBonus + dailyBonus;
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
    lastBankedDate: null,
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
    ? [...new Set(value.equipped.filter((id) => unlocks.includes(id)))]
    : [];
  return {
    credits: nonNegativeInt(value.credits),
    unlocks,
    equipped: equipped.length ? equipped : ["grid"],
    streak: nonNegativeInt(value.streak),
    streakFreezes: Math.min(1, nonNegativeInt(value.streakFreezes)),
    lastPlayedDate: typeof value.lastPlayedDate === "string" ? value.lastPlayedDate : null,
    lastBankedDate: typeof value.lastBankedDate === "string" ? value.lastBankedDate : null,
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
  const previousRank = masteryRank(stats);
  const result = recordRunResult(stats, summary, now);
  const newRank = masteryRank(result.stats);
  const safeProfile = normalizeProfile(profile);
  const banked = summary?.banked !== false;
  const today = utcDateKey(now);
  const loadoutMods = safeProfile.equipped.filter((id) => id !== "grid");
  const loadoutModCount = loadoutMods.length;
  const ledgerActive =
    banked &&
    safeProfile.equipped.includes("ledger") &&
    (nonNegativeInt(summary?.strikes) === 0 || nonNegativeInt(summary?.bestCombo) >= 10);
  const synergyActive = banked && loadoutModCount >= 2;
  const dailyFirstBank = banked && safeProfile.lastBankedDate !== today;

  const baseCredits = calculateCredits({ ...summary, banked: true });
  const potentialCredits = calculateCredits({
    ...summary,
    banked: true,
    ledgerActive,
    synergyActive,
    dailyFirstBank,
    loadoutModCount,
  });
  const credits = banked ? potentialCredits : Math.floor(baseCredits / 3);
  const bonusBreakdown = {
    ledgerBonus: ledgerActive ? Math.round(baseCredits * 0.25) : 0,
    synergyBonus: loadoutModCount > 0 ? Math.round(baseCredits * 0.04 * loadoutModCount) : 0,
    dailyBonus: dailyFirstBank ? DAILY_FIRST_BANK_BONUS : 0,
    loadoutModCount,
  };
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
    rankedUp: newRank !== previousRank,
    newRank,
    credits,
    potentialCredits,
    bonusBreakdown,
    streak,
    stats: result.stats,
    profile: {
      ...safeProfile,
      credits: safeProfile.credits + credits,
      streak: Math.min(999, streak),
      streakFreezes,
      lastPlayedDate: today,
      lastBankedDate: banked ? today : safeProfile.lastBankedDate,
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
  const equipped = safeProfile.equipped.includes(id) ? safeProfile.equipped : [...safeProfile.equipped, id];
  return {
    ok: true,
    reason: "purchased",
    profile: { ...safeProfile, credits: safeProfile.credits - unlock.price, unlocks, equipped },
  };
}

export function equipUnlock(profile, id) {
  const safeProfile = normalizeProfile(profile);
  if (!safeProfile.unlocks.includes(id)) return { ok: false, profile: safeProfile };
  const mods = safeProfile.equipped.filter((entry) => entry !== "grid");
  const has = mods.includes(id);
  const nextMods = has ? mods.filter((entry) => entry !== id) : [...mods, id];
  return { ok: true, profile: { ...safeProfile, equipped: ["grid", ...nextMods] } };
}

const MASTERY_STEPS = [
  { name: "New player", score: 0 },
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
  if (days === 0) return "No active streak yet.";
  if (days === 1) return "Bank again tomorrow.";
  if (days === 2) return "Two banked days in a row.";
  return `${days} days in a row.`;
}

export function formatNumber(value) {
  return nonNegativeInt(value).toLocaleString("en-US");
}
