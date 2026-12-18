import { normalizePausedRound } from "../domain/signal-run.js";
import {
  createEmptyProfile,
  createEmptyStats,
  normalizeProfile,
  normalizeStats,
} from "../domain/progression.js";

const STATS_KEY = "pulseGrid.stats";
const PROFILE_KEY = "pulseGrid.profile";
const SESSION_KEY = "pulseGrid.pausedRound";
const LEGACY_SOUND_KEY = "pulseGrid.soundEnabled";

function readStoredValue(key) {
  let serialized;
  try {
    serialized = window.localStorage.getItem(key);
  } catch (error) {
    throw new Error("Pulse Grid could not read this browser's local storage.", {
      cause: error,
    });
  }
  if (serialized === null) return null;
  try {
    return JSON.parse(serialized);
  } catch (error) {
    throw new Error(`Saved Pulse Grid data for "${key}" is unreadable.`, {
      cause: error,
    });
  }
}

function writeStoredValue(key, value) {
  try {
    if (value === undefined) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, JSON.stringify(value));
    }
  } catch (error) {
    throw new Error("Pulse Grid could not save data in this browser.", {
      cause: error,
    });
  }
}

function loadProfile() {
  const stored = readStoredValue(PROFILE_KEY);
  const profile = normalizeProfile(stored);
  const legacySound = readStoredValue(LEGACY_SOUND_KEY);
  if (stored === null && legacySound === false) profile.soundEnabled = false;
  return profile;
}

export async function loadSignalRunGame() {
  const storedStats = readStoredValue(STATS_KEY);
  return {
    stats: storedStats === null ? createEmptyStats() : normalizeStats(storedStats),
    profile: loadProfile(),
    pausedRound: normalizePausedRound(readStoredValue(SESSION_KEY)),
  };
}

export async function saveSignalRunStats(stats) {
  const normalized = normalizeStats(stats);
  writeStoredValue(STATS_KEY, normalized);
  return normalized;
}

export async function saveSignalRunProfile(profile) {
  const normalized = normalizeProfile(profile);
  writeStoredValue(PROFILE_KEY, normalized);
  return normalized;
}

export async function saveSignalRunSession(snapshot) {
  if (!normalizePausedRound(snapshot)) {
    throw new Error("The paused Pulse Grid session is invalid and was not saved.");
  }
  writeStoredValue(SESSION_KEY, snapshot);
}

export async function clearSignalRunSession() {
  writeStoredValue(SESSION_KEY, undefined);
}

export async function clearAllSignalRunData() {
  for (const key of [STATS_KEY, PROFILE_KEY, SESSION_KEY, LEGACY_SOUND_KEY]) {
    writeStoredValue(key, undefined);
  }
}
