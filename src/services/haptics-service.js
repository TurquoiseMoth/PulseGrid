export const HAPTIC_PATTERNS = {
  hit: 12,
  charged: [20, 25, 20],
  chain: [10, 10, 10],
  fault: [40, 30, 40],
  strike: 120,
  fever: [30, 40, 30, 40, 90],
};

export function vibrate(patternName, enabled = true) {
  if (enabled !== true) return false;
  const pattern = HAPTIC_PATTERNS[patternName];
  if (pattern === undefined) return false;
  const vibrateFn = globalThis.navigator?.vibrate?.bind(globalThis.navigator);
  if (typeof vibrateFn !== "function") return false;
  try {
    return vibrateFn(pattern);
  } catch {
    return false;
  }
}
