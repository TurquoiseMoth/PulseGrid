import { normalizePausedRound } from "../domain/signal-run.js";
import {
  createEmptyStats,
  normalizeProfile,
  normalizeStats,
} from "../domain/progression.js";

const STATS_KEY = "pulseGrid.stats";
const PROFILE_KEY = "pulseGrid.profile";
const SESSION_KEY = "pulseGrid.pausedRound";
const LEGACY_SOUND_KEY = "pulseGrid.soundEnabled";
const STORAGE_SCHEMA_VERSION = 2;

const DANGEROUS_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/**
 * Strips prototype-pollution keys from parsed JSON values recursively.
 */
function sanitizeParsed(value) {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(sanitizeParsed);
  const clean = {};
  for (const [key, entry] of Object.entries(value)) {
    if (DANGEROUS_KEYS.has(key)) continue;
    clean[key] = sanitizeParsed(entry);
  }
  return clean;
}

/**
 * Deterministic FNV-1a 32-bit checksum for local save integrity verification.
 */
function computeChecksum(payload) {
  const serialized = JSON.stringify(payload);
  let hash = 2_166_136_261;
  for (let index = 0; index < serialized.length; index += 1) {
    hash ^= serialized.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function unwrapEnvelope(raw, key) {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  if (raw.schemaVersion === STORAGE_SCHEMA_VERSION && "data" in raw) {
    if (typeof raw.checksum !== "string" || computeChecksum(raw.data) !== raw.checksum) {
      throw new Error(`Saved Pulse Grid data for "${key}" failed integrity check and was reset.`);
    }
    return raw.data;
  }
  // Legacy un-enveloped v1 format: migrate transparently on next save.
  return raw;
}

function readStoredValue(key, { onCorrupt } = {}) {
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
    const parsed = sanitizeParsed(JSON.parse(serialized));
    return unwrapEnvelope(parsed, key);
  } catch (error) {
    if (onCorrupt) {
      onCorrupt(error?.message || `Saved Pulse Grid data for "${key}" was unreadable and reset.`);
      return null;
    }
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
      const envelope = {
        schemaVersion: STORAGE_SCHEMA_VERSION,
        checksum: computeChecksum(value),
        data: value,
      };
      window.localStorage.setItem(key, JSON.stringify(envelope));
    }
  } catch (error) {
    throw new Error("Pulse Grid could not save data in this browser.", {
      cause: error,
    });
  }
}

function loadProfile(options) {
  const stored = readStoredValue(PROFILE_KEY, options);
  const profile = normalizeProfile(stored);
  const legacySound = readStoredValue(LEGACY_SOUND_KEY, options);
  if (stored === null && legacySound === false) profile.soundEnabled = false;
  return profile;
}

export async function loadSignalRunGame({ onCorrupt } = {}) {
  const warnings = [];
  const collectWarning = (msg) => {
    warnings.push(msg);
    if (onCorrupt) onCorrupt(msg);
  };
  const storedStats = readStoredValue(STATS_KEY, { onCorrupt: collectWarning });
  return {
    stats: storedStats === null ? createEmptyStats() : normalizeStats(storedStats),
    profile: loadProfile({ onCorrupt: collectWarning }),
    pausedRound: normalizePausedRound(readStoredValue(SESSION_KEY, { onCorrupt: collectWarning })),
    warnings,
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
