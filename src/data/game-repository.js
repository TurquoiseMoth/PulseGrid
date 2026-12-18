import {
  createEmptyGameStats,
  normalizeGameStats,
  normalizePausedRound,
} from "../domain/signal-run.js";

const GAME_STATS_KEY = "pulseGrid.stats";
const GAME_SESSION_KEY = "pulseGrid.pausedRound";
const GAME_SOUND_KEY = "pulseGrid.soundEnabled";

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

export async function loadSignalRunGame() {
  const storedStats = readStoredValue(GAME_STATS_KEY);
  const storedSession = readStoredValue(GAME_SESSION_KEY);
  const storedSound = readStoredValue(GAME_SOUND_KEY);
  return {
    stats: storedStats === null ? createEmptyGameStats() : normalizeGameStats(storedStats),
    pausedRound: normalizePausedRound(storedSession),
    soundEnabled: storedSound === true,
  };
}

export async function saveSignalRunStats(stats) {
  const normalized = normalizeGameStats(stats);
  writeStoredValue(GAME_STATS_KEY, normalized);
  return normalized;
}

export async function saveSignalRunSession(snapshot) {
  if (!normalizePausedRound(snapshot)) {
    throw new Error("The paused Pulse Grid session is invalid and was not saved.");
  }
  writeStoredValue(GAME_SESSION_KEY, snapshot);
}

export async function clearSignalRunSession() {
  writeStoredValue(GAME_SESSION_KEY, undefined);
}

export async function saveSignalRunSoundEnabled(enabled) {
  const next = enabled === true;
  writeStoredValue(GAME_SOUND_KEY, next);
  return next;
}
